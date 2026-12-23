/* COCO Format: the page. The JSON in the editor is the source of truth; the picture and panels follow it. */
{
  const $ = id => document.getElementById(id);
  const C = Coco;
  const LARGE = 400000; // characters; above this the editor shows one image at a time
  const PALETTE = ['#2f7bff', '#ff6a2b', '#ffb21a', '#12b37a', '#e6399b', '#8b5cf6', '#00b2d6', '#f0384f', '#7fb800', '#c86bfa', '#b87333', '#00a08a'];

  const st = {
    data: { images: [], annotations: [], categories: [] }, large: false, map: [], ranges: null, broken: false,
    image: 0, sel: -1, hover: -1, hidden: new Set(), hiddenIds: new Set(), show: { box: true, mask: true, label: true, points: true },
    drawing: false, lastClass: null, sample: false, files: new Map(), view: { s: 1, x: 0, y: 0, fit: true }, name: 'annotations.json',
  };

  /* ---------- small helpers ---------- */
  const el = (tag, props, ...kids) => {
    const e = document.createElement(tag);
    for (const k in props || {}) { if (k in e && k !== 'style') e[k] = props[k]; else e.setAttribute(k, props[k]); }
    e.append(...kids.filter(x => x != null)); return e;
  };
  const plain = t => t.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n'); // the editor counts a line break as one character
  const count = (n, one, many = one + 's') => n.toLocaleString('en') + ' ' + (n === 1 ? one : many);
  const images = () => C.list(st.data.images), anns = () => C.list(st.data.annotations), cats = () => C.list(st.data.categories);
  const current = () => images()[st.image];
  const colourOf = id => {
    const i = Math.max(0, cats().findIndex(c => C.isObj(c) && c.id === id));
    return i < PALETTE.length ? PALETTE[i] : 'hsl(' + Math.round(i * 137.5) % 360 + ' 68% 45%)';
  };
  const catName = id => { const c = cats().find(c => C.isObj(c) && c.id === id); return c ? String(c.name) : 'class ' + id; };
  const mine = () => { const im = current(), out = []; if (C.isObj(im)) anns().forEach((a, i) => { if (C.isObj(a) && a.image_id === im.id) out.push(i); }); return out; };

  let toastTimer;
  function toast(text, action, run) {
    const t = $('toast'); t.replaceChildren(el('span', { textContent: text }));
    if (action) t.append(el('button', { type: 'button', textContent: action, onclick: () => { t.hidden = true; run(); } }));
    t.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, action ? 9000 : 5000);
  }

  /* ---------- editor ---------- */
  const ed = CodeMirror($('code'), {
    mode: { name: 'javascript', json: true }, lineNumbers: true, lineWrapping: true, foldGutter: true, tabSize: 2,
    gutters: ['CodeMirror-linenumbers', 'CodeMirror-foldgutter'], extraKeys: { Tab: false, 'Shift-Tab': false },
  });
  ed.getInputField().setAttribute('aria-label', 'COCO JSON');
  let quiet = false, marks = [], timer;

  const slice = () => { const im = current(); st.map = mine(); return { images: im ? [im] : [], annotations: st.map.map(i => anns()[i]), categories: cats() }; };
  const localOf = i => st.large ? st.map.indexOf(i) : i;
  const globalOf = i => st.large ? st.map[i] : i;

  function setText(text, keepUndo) {
    quiet = true; ed.setValue(text); quiet = false;
    if (!keepUndo) ed.clearHistory();
    st.ranges = C.recordRanges(text);
  }

  // Loads a dataset. Pass its text when there is one, so the user's own formatting survives.
  function load(data, text, opts = {}) {
    const before = opts.undo ? { data: st.data, text: st.large ? null : ed.getValue(), sample: st.sample, name: st.name, image: st.image } : null;
    st.data = data; st.sample = !!opts.sample; st.name = opts.name || st.name;
    st.image = Math.min(opts.image || 0, Math.max(0, images().length - 1)); st.sel = st.hover = -1; st.broken = false;
    if (!opts.keep) { st.hidden.clear(); st.hiddenIds.clear(); st.view.fit = true; }
    const full = text != null ? plain(text) : C.pretty(data);
    st.large = full.length > LARGE;
    setText(st.large ? C.pretty(slice()) : full, opts.keep);
    refresh();
    if (before) toast(opts.undo, 'Undo', () => load(before.data, before.text, { sample: before.sample, name: before.name, image: before.image, keep: true }));
  }

  function parse() {
    clearTimeout(timer);
    const text = ed.getValue();
    let d;
    try { d = JSON.parse(text); } catch (e) { st.broken = true; status(C.findSyntaxError(text)); return false; }
    st.broken = false;
    st.ranges = C.recordRanges(text);
    if (st.large) {
      const gone = new Set(st.map), extra = C.list(d.annotations);
      const at = st.map.length ? st.map[0] : anns().length;
      const kept = anns().filter((_, i) => !gone.has(i));
      kept.splice(at, 0, ...extra);
      const imgs = images().slice(); if (C.list(d.images).length) imgs.splice(st.image, 1, ...d.images);
      st.data = { ...st.data, images: imgs, annotations: kept, categories: C.list(d.categories) };
      st.map = extra.map((_, i) => at + i);
    } else st.data = d;
    st.image = Math.min(st.image, Math.max(0, images().length - 1));
    if (st.sel >= anns().length) st.sel = -1;
    refresh();
    return true;
  }

  ed.on('change', (_, c) => { if (quiet) return; st.ranges = null; clearTimeout(timer); timer = setTimeout(parse, 220); });

  function status(err) {
    const s = $('say'); highlight(null); s.hidden = !err;
    $('fileName').textContent = st.name; $('valid').textContent = err ? 'JSON error' : 'Valid JSON'; $('valid').classList.toggle('bad', !!err);
    if (err) {
      const p = ed.posFromIndex(err.pos), end = ed.posFromIndex(err.pos + 1);
      marks.push(ed.markText(p, end, { className: 'oops' }));
      s.replaceChildren('Line ' + (p.line + 1) + ': ' + err.msg + ' ', button({ textContent: 'Go there', onclick: () => { pane('json'); ed.focus(); ed.setCursor(p); ed.scrollIntoView(p, 120); } }));
      return;
    }
    $('totals').textContent = count(images().length, 'image') + ', ' + count(anns().length, 'object') + ', ' + count(cats().length, 'class', 'classes') + (st.large ? '. Large file: the editor shows one image at a time' : '');
    mark();
  }

  // Tints one record in the text. Whole lines when it has its own, otherwise just its characters.
  let tinted = [];
  function highlight(r, colour, scroll) {
    marks.forEach(m => m.clear()); marks = []; st.marked = r || null;
    tinted.forEach(l => { ed.removeLineClass(l, 'background', 'hot'); ed.removeLineClass(l, 'background', 'hotg'); }); tinted = [];
    if (!r) return;
    const a = ed.posFromIndex(r[0]), b = ed.posFromIndex(r[1]);
    ed.getWrapperElement().style.setProperty('--pick', colour || '#2f6bff');
    ed.operation(() => {
      if (a.line === b.line) marks.push(ed.markText(a, b, { className: 'hot' }));
      else for (let n = a.line; n <= b.line; n++) { const l = ed.addLineClass(n, 'background', 'hot'); ed.addLineClass(l, 'background', 'hotg'); tinted.push(l); }
    });
    if (scroll) reveal(a);
  }
  function mark(scroll) { const a = anns()[st.sel]; highlight(st.sel >= 0 && C.isObj(a) && st.ranges && st.ranges.annotations[localOf(st.sel)], C.isObj(a) && colourOf(a.category_id), scroll); }
  const reveal = pos => ed.scrollTo(null, Math.max(0, ed.charCoords(pos, 'local').top - 60));

  ed.on('cursorActivity', () => {
    if (quiet || !st.ranges || !ed.hasFocus()) return;
    const at = ed.indexFromPos(ed.getCursor());
    let i = st.ranges.annotations.findIndex(([a, b]) => at >= a && at <= b);
    if (i >= 0) return select(globalOf(i), false);
    i = st.ranges.images.findIndex(([a, b]) => at >= a && at <= b);
    if (i >= 0 && !st.large && i !== st.image) showImage(i);
  });

  /* Changes made on the picture are written into the text, so Undo covers both. */
  const padAt = pos => /^\s*/.exec(ed.getLine(pos.line))[0];
  function edit(from, to, text) { quiet = true; ed.replaceRange(text, from, to); quiet = false; parse(); }

  function writeAnn(i, a) {
    const r = ready() && st.ranges.annotations[localOf(i)];
    if (!r) return;
    const p = ed.posFromIndex(r[0]);
    edit(p, ed.posFromIndex(r[1]), C.pretty(a, padAt(p)));
  }
  function addRecord(key, rec) {
    if (!ready()) return;
    const last = st.ranges[key][st.ranges[key].length - 1];
    if (last) { const pad = padAt(ed.posFromIndex(last[0])), p = ed.posFromIndex(last[1]); edit(p, p, ',\n' + pad + C.pretty(rec, pad)); return; }
    const d = JSON.parse(ed.getValue()); d[key] = C.list(d[key]).concat([rec]);
    quiet = true; ed.setValue(C.pretty(d)); quiet = false; parse();
  }
  function removeAnn(i) {
    if (!ready()) return;
    const all = st.ranges.annotations, k = localOf(i); if (!all[k]) return;
    const from = k > 0 ? all[k - 1][1] : all[k][0], to = k > 0 ? all[k][1] : all[k + 1] ? all[k + 1][0] : all[k][1];
    st.sel = -1; edit(ed.posFromIndex(from), ed.posFromIndex(to), '');
  }
  // Pending typing must be read first, or offsets would be out of date.
  function ready() { if (!st.ranges) parse(); if (st.broken) { toast('Fix the JSON error first, then edit on the picture.'); return false; } return !!st.ranges; }

  /* ---------- panels ---------- */
  let checkTimer;
  const icon = name => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), u = document.createElementNS('http://www.w3.org/2000/svg', 'use'); s.setAttribute('class', 'i'); s.setAttribute('aria-hidden', 'true'); u.setAttribute('href', '#i-' + name); s.append(u); return s; };
  const swatch = id => { const s = el('span', { className: 'sw' }); s.style.background = colourOf(id); return s; };
  const button = (props, ...kids) => el('button', { type: 'button', ...props }, ...kids);
  const shown = a => !st.hidden.has(a.category_id) && !st.hiddenIds.has(a.id);

  function refresh() {
    status(); imagePicker(); objectPanel(); classPanel(); imagePanel(); inspector(); loadPicture();
    clearTimeout(checkTimer); checkTimer = setTimeout(checkPanel, st.large ? 300 : 0);
  }

  const TABS = { objects: 'objects', classes: 'classTab', images: 'imageTab', issues: 'issues' };
  function tab(name, focus) {
    for (const k in TABS) { const on = k === name, t = $('t-' + k); $(TABS[k]).hidden = !on; t.setAttribute('aria-selected', on); t.tabIndex = on ? 0 : -1; if (on && focus) t.focus(); }
    pane('side');
  }
  function pane(name) { $('app').dataset.pane = name; document.querySelectorAll('.seg button').forEach(b => b.setAttribute('aria-pressed', b.dataset.pane === name)); if (name === 'json') ed.refresh(); }

  function imagePicker() {
    const s = $('pick'), all = images(), im = current();
    const opts = all.slice(0, 1500).map((im, i) => [i, im]);
    if (st.image >= 1500) opts.unshift([st.image, im]);
    s.replaceChildren(...opts.map(([i, im]) => el('option', { value: i, textContent: C.isObj(im) ? C.baseName(im.file_name) || 'Image ' + im.id : 'Image ' + (i + 1) })));
    s.value = st.image; s.hidden = !all.length;
    $('meta').textContent = C.isObj(im) ? (st.image + 1).toLocaleString('en') + ' of ' + all.length.toLocaleString('en') + (im.width > 0 && im.height > 0 ? ', ' + im.width + ' × ' + im.height : '') : 'No image';
    $('prev').disabled = st.image <= 0; $('next').disabled = st.image >= all.length - 1;
  }

  function objectPanel() {
    const all = mine(), rows = all.slice(0, 500).map(i => {
      const a = anns()[i], on = shown(a);
      const r = el('div', { className: 'row' + (i === st.sel ? ' cur' : '') + (on ? '' : ' off') },
        button({ onclick: () => select(i, true), onmouseenter: () => { st.hover = i; draw(); }, onmouseleave: () => { st.hover = -1; draw(); } }, swatch(a.category_id), el('b', { textContent: catName(a.category_id) + (a.iscrowd ? ' (crowd)' : '') }), el('small', { textContent: a.id })),
        button({ className: 'ib eye', 'aria-label': (on ? 'Hide ' : 'Show ') + catName(a.category_id) + ' ' + a.id, onclick: () => { if (st.hiddenIds.has(a.id)) st.hiddenIds.delete(a.id); else if (on) st.hiddenIds.add(a.id); else st.hidden.delete(a.category_id); objectPanel(); classPanel(); draw(); } }, icon(on ? 'eye' : 'off')));
      r.dataset.i = i; return r;
    });
    if (all.length > 500) rows.push(el('p', { className: 'empty', textContent: 'Showing 500 of ' + all.length.toLocaleString('en') + ' objects.' }));
    if (!all.length) rows.push(el('p', { className: 'empty', textContent: images().length ? 'Nothing is labelled in this image. Press B and drag on it to draw a box.' : 'Open a file to see its objects.' }));
    $('objects').replaceChildren(...rows);
  }

  function checkPanel() {
    const found = C.validate(st.data), box = $('issues'), errors = found.filter(g => g.level !== 'info').reduce((n, g) => n + g.items.length, 0);
    $('issueCount').textContent = errors ? count(errors, 'problem') : 'No problems'; $('issueCount').classList.toggle('bad', errors > 0);
    $('badge').textContent = errors ? errors.toLocaleString('en') : '';
    box.replaceChildren();
    if (!found.some(g => g.level !== 'info')) box.append(el('div', { className: 'fine' }, icon('ok'), 'No problems found'));
    found.forEach(g => {
      const tags = el('div');
      if (g.fix) tags.append(button({ className: 'tag go', textContent: g.fix, onclick: () => repair(g) }));
      g.items.slice(0, 4).forEach(it => { if (it.kind !== 'file') tags.append(button({ className: 'tag', textContent: it.note, onclick: () => goTo(it) })); });
      if (g.items.length > 4) tags.append(el('span', { className: 'tag', textContent: (g.items.length - 4).toLocaleString('en') + ' more' }));
      box.append(el('section', { className: 'issue ' + g.level }, el('h3', {}, icon(g.level === 'info' ? 'info' : 'warn'), g.title), el('p', { textContent: g.help }), tags));
    });
  }

  function repair(g) {
    if (!ready()) return;
    const r = C.fix(st.data, g.code), keep = st.image;
    if (!r.count) return toast('Nothing could be changed automatically.');
    load(r.data, null, { keep: true, image: keep, sample: st.sample, undo: g.fix + ': ' + count(r.count, 'record') + ' changed.' });
  }

  function goTo(it) {
    if (it.kind === 'annotation') return select(it.index, true);
    if (it.kind === 'image') showImage(it.index);
    highlight(st.ranges && st.ranges[it.kind === 'image' ? 'images' : 'categories'][it.kind === 'image' && st.large ? 0 : it.index], null, true);
  }

  function classPanel() {
    const n = new Map(); anns().forEach(a => { if (C.isObj(a)) n.set(a.category_id, (n.get(a.category_id) || 0) + 1); });
    const rows = cats().filter(C.isObj).map(c => [c, n.get(c.id) || 0]).sort((a, b) => b[1] - a[1]);
    $('classes').replaceChildren(...rows.slice(0, 400).map(([c, k]) => {
      const on = !st.hidden.has(c.id), next = () => { const at = anns().findIndex((a, i) => i > st.sel && C.isObj(a) && a.category_id === c.id), i = at >= 0 ? at : anns().findIndex(a => C.isObj(a) && a.category_id === c.id); if (i >= 0) select(i, true); };
      return el('div', { className: 'row' + (on ? '' : ' off') }, button({ title: 'Go to the next one', onclick: next }, swatch(c.id), el('b', { textContent: String(c.name) }), el('small', { textContent: k.toLocaleString('en') })),
        button({ className: 'ib eye', 'aria-label': (on ? 'Hide ' : 'Show ') + c.name, onclick: () => { on ? st.hidden.add(c.id) : st.hidden.delete(c.id); classPanel(); objectPanel(); draw(); } }, icon(on ? 'eye' : 'off')));
    }));
  }

  function thumb(im) {
    const src = source(im); if (!src || (src.web && !src.cors)) return el('span', { className: 'th' });
    const t = el('img', { alt: '', loading: 'lazy', decoding: 'async', src: src.cors ? src.url + '&w=88&h=68&fit=cover' : src.url }); t.onerror = () => t.replaceWith(el('span', { className: 'th' })); return t;
  }
  function imagePanel() {
    const q = $('find').value.trim().toLowerCase(), n = new Map();
    anns().forEach(a => { if (C.isObj(a)) n.set(a.image_id, (n.get(a.image_id) || 0) + 1); });
    const rows = []; let hits = 0;
    images().forEach((im, i) => {
      if (!C.isObj(im) || (q && !(String(im.file_name) + ' ' + im.id).toLowerCase().includes(q))) return;
      if (++hits > 200) return;
      const b = button({ onclick: () => showImage(i) }, thumb(im), el('b', { textContent: C.baseName(im.file_name) || 'Image ' + im.id }), el('small', { textContent: (n.get(im.id) || 0).toLocaleString('en') }));
      if (i === st.image) b.setAttribute('aria-current', 'true');
      rows.push(el('div', { className: 'row' + (i === st.image ? ' cur' : '') }, b));
    });
    if (hits > 200) rows.push(el('p', { className: 'empty', textContent: 'Showing 200 of ' + hits.toLocaleString('en') + '. Search to narrow the list.' }));
    if (!hits) rows.push(el('p', { className: 'empty', textContent: q ? 'No image matches that.' : 'No images yet.' }));
    $('imageList').replaceChildren(...rows);
  }

  const FIELDS = ['bx', 'by', 'bw', 'bh'];
  function inspector() {
    const a = anns()[st.sel], box = $('object'); box.hidden = !C.isObj(a);
    document.querySelectorAll('#objects .row').forEach(r => r.classList.toggle('cur', +r.dataset.i === st.sel));
    if (box.hidden) return;
    $('objDot').style.background = colourOf(a.category_id);
    const s = $('objClass'), known = cats().filter(C.isObj);
    s.replaceChildren(...known.map((c, i) => el('option', { value: i, textContent: String(c.name) })));
    s.value = known.findIndex(c => c.id === a.category_id);
    FIELDS.forEach((f, i) => { $(f).value = C.goodBox(a.bbox) ? C.round(a.bbox[i], 2) : ''; $(f).disabled = !canReshape(a) || !C.goodBox(a.bbox); });
    const polys = C.polygonsOf(a), pts = polys.reduce((n, p) => n + p.length / 2, 0);
    $('objMeta').textContent = [typeof a.area === 'number' ? 'Area ' + Math.round(a.area).toLocaleString('en') + ' px' : 'No area', C.isRle(a.segmentation) ? 'RLE mask' : pts ? pts + ' points' : 'Box only', 'ID ' + a.id].join(', ');
  }
  function setBox() {
    const a = anns()[st.sel], v = FIELDS.map(f => $(f).valueAsNumber); if (!C.isObj(a) || !C.goodBox(a.bbox)) return;
    if (!v.every(Number.isFinite) || v[2] <= 0 || v[3] <= 0) { toast('Width and height must be above 0.'); return inspector(); }
    const [x, y, w, h] = a.bbox, kx = w ? v[2] / w : 1, ky = h ? v[3] / h : 1;
    writeAnn(st.sel, { ...remap(a, (px, py) => [v[0] + (px - x) * kx, v[1] + (py - y) * ky]), bbox: v });
  }

  function showImage(i) {
    if (!images().length) return;
    if (st.large && !st.ranges) parse();
    st.image = Math.max(0, Math.min(images().length - 1, i)); st.sel = st.hover = -1; st.view.fit = true;
    if (st.large) setText(C.pretty(slice()));
    imagePicker(); objectPanel(); imagePanel(); inspector(); mark(); loadPicture();
  }

  function select(i, scroll) {
    const a = anns()[i];
    if (C.isObj(a)) { const k = images().findIndex(im => C.isObj(im) && im.id === a.image_id); if (k >= 0 && k !== st.image) showImage(k); }
    if (st.sel === i && !scroll) return;
    st.sel = i; inspector(); mark(scroll); draw();
    const row = document.querySelector('#objects .row.cur'); if (row && scroll && !$('objects').hidden) { const p = $('objects'); if (row.offsetTop < p.scrollTop + p.offsetTop || row.offsetTop + row.offsetHeight > p.scrollTop + p.offsetTop + p.clientHeight) p.scrollTop = row.offsetTop - p.offsetTop - 40; }
  }

  /* ---------- picture ---------- */
  const cv = $('canvas'), ctx = cv.getContext('2d');
  let pic = null, picKey = '', size = { w: 1, h: 1 };
  const shapes = new WeakMap();

  function note(text, action, run) {
    const n = $('note'); n.hidden = !text; if (!text) return;
    n.replaceChildren(el('div', { textContent: text }), action ? el('button', { type: 'button', className: 'btn main', textContent: action, onclick: run }) : null);
  }
  const proxied = u => 'https://wsrv.nl/?url=' + encodeURIComponent(u);

  function source(im) {
    const f = st.files.get(C.baseName(im.file_name).toLowerCase());
    if (f) return { url: f.url || (f.url = URL.createObjectURL(f.file)) };
    if (st.sample && /^000000(242287|458755)\.jpg$/.test(im.file_name)) return { url: 'samples/' + im.file_name };
    const web = [im.coco_url, im.flickr_url, im.file_name].find(u => typeof u === 'string' && /^https?:\/\//i.test(u));
    if (!web) return null;
    // The COCO image server has no working HTTPS, so its public pictures come through an image proxy.
    if (/^https?:\/\/images\.cocodataset\.org\//i.test(web)) return { url: proxied(web), cors: true };
    return { url: web.replace(/^http:/i, 'https:'), web };
  }

  function loadPicture(viaProxy) {
    const im = current();
    if (!C.isObj(im)) { pic = null; picKey = ''; note('Drop a COCO JSON, a YOLO dataset or some images here.', 'Open files', () => $('file').click()); return draw(); }
    const src = source(im), key = im.id + '|' + (src ? src.url : '') + (viaProxy ? '|p' : '');
    if (key === picKey) return draw();
    picKey = key; pic = null; note('');
    if (!src) { note('This JSON has no link to its image. Drop your image folder here.', 'Choose folder', () => $('folder').click()); return draw(); }
    const img = new Image(); if (src.cors || viaProxy) img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (picKey !== key) return;
      pic = img; if (st.view.fit) fit(); draw();
      const w = img.naturalWidth, h = img.naturalHeight;
      if (im.width > 0 && im.height > 0 && w && (w !== im.width || h !== im.height)) note('This picture is ' + w + ' × ' + h + ', but the file says ' + im.width + ' × ' + im.height + '. Boxes may be in the wrong place.');
    };
    img.onerror = () => {
      if (picKey !== key) return;
      if (src.web && !viaProxy) note('This image did not load from its web address.', 'Try the wsrv.nl proxy', () => loadPicture(true));
      else note('The picture could not be loaded. Drop the image file on the page instead.');
    };
    img.src = viaProxy ? proxied(src.web) : src.url;
    draw();
  }

  const dims = () => { const im = current() || {}; return { w: im.width > 0 ? im.width : pic ? pic.naturalWidth : 640, h: im.height > 0 ? im.height : pic ? pic.naturalHeight : 480 }; };
  // Leaves room at the bottom for the toolbar.
  function fit() { const d = dims(), m = size.w < 520 ? 10 : 24, H = size.h - m - 68, s = Math.max(.01, Math.min((size.w - 2 * m) / d.w, H / d.h)); st.view = { s, x: (size.w - d.w * s) / 2, y: m + (H - d.h * s) / 2, fit: true }; }
  function zoom(k, cx = size.w / 2, cy = size.h / 2) { const v = st.view, s = Math.max(.02, Math.min(40, v.s * k)); v.x = cx - (cx - v.x) * s / v.s; v.y = cy - (cy - v.y) * s / v.s; v.s = s; v.fit = false; draw(); }

  function shapeFor(a) {
    let s = shapes.get(a); if (s) return s;
    s = { path: null, mask: null, tint: null, size: C.goodBox(a.bbox) ? Math.abs(a.bbox[2] * a.bbox[3]) : Infinity };
    const polys = C.polygonsOf(a);
    if (polys.length) { s.path = new Path2D(); polys.forEach(p => { s.path.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) s.path.lineTo(p[i], p[i + 1]); s.path.closePath(); }); }
    else if (C.isRle(a.segmentation)) { try { s.mask = C.rleToMask(a.segmentation); } catch (e) { /* reported by the checker */ } }
    shapes.set(a, s); return s;
  }
  function tint(s, colour) {
    if (s.tint && s.tint.colour === colour) return s.tint.canvas;
    const { w, h, data } = s.mask, c = el('canvas', { width: w, height: h }), x = c.getContext('2d'), px = x.createImageData(w, h);
    x.fillStyle = colour; x.fillRect(0, 0, 1, 1); const [r, g, b] = x.getImageData(0, 0, 1, 1).data;
    for (let i = 0; i < data.length; i++) if (data[i]) { px.data[i * 4] = r; px.data[i * 4 + 1] = g; px.data[i * 4 + 2] = b; px.data[i * 4 + 3] = 255; }
    x.putImageData(px, 0, 0); s.tint = { colour, canvas: c }; return c;
  }

  let frame = 0;
  function draw() { if (!frame) frame = requestAnimationFrame(() => { frame = 0; const r = devicePixelRatio || 1; paint(ctx, r * st.view.s, r * st.view.x, r * st.view.y, r, true); $('zoomFit').textContent = Math.round(st.view.s * 100) + '%'; }); }

  // unit: how many canvas pixels make one screen pixel, so lines and text keep their size at any zoom.
  function paint(g, s, x, y, unit, live) {
    const d = dims(), px = n => n * unit / s;
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, g.canvas.width, g.canvas.height); g.setTransform(s, 0, 0, s, x, y);
    if (!C.isObj(current())) return;
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, d.w, d.h);
    if (pic) { g.imageSmoothingEnabled = s / unit < 3; g.drawImage(pic, 0, 0, d.w, d.h); } else { g.strokeStyle = '#dcdcd8'; g.lineWidth = px(1); g.beginPath(); for (let i = 1; i < 8; i++) { g.moveTo(d.w * i / 8, 0); g.lineTo(d.w * i / 8, d.h); g.moveTo(0, d.h * i / 8); g.lineTo(d.w, d.h * i / 8); } g.stroke(); }
    const visible = mine().filter(i => shown(anns()[i])).sort((a, b) => shapeFor(anns()[b]).size - shapeFor(anns()[a]).size);
    const active = i => live && (i === st.sel || i === st.hover);
    g.lineJoin = 'round';
    for (const i of visible) {
      const a = drag && drag.i === i ? drag.now : anns()[i], c = colourOf(a.category_id), sh = shapeFor(a);
      if (st.show.mask) {
        g.globalAlpha = active(i) ? .38 : .2;
        if (sh.path) { g.fillStyle = c; g.fill(sh.path); g.globalAlpha = 1; g.strokeStyle = c; g.lineWidth = px(active(i) ? 2.25 : 1.5); g.stroke(sh.path); }
        else if (sh.mask) g.drawImage(tint(sh, c), 0, 0);
        g.globalAlpha = 1;
      }
      if (st.show.box && C.goodBox(a.bbox)) { const b = a.bbox; g.strokeStyle = '#0000004d'; g.lineWidth = px(active(i) ? 4 : 3); g.strokeRect(...b); g.strokeStyle = c; g.lineWidth = px(active(i) ? 2.25 : 1.5); g.strokeRect(...b); }
    }
    if (st.show.points) for (const i of visible) points(g, drag && drag.i === i ? drag.now : anns()[i], px);
    if (st.show.label) {
      const small = live && size.w < 480 ? .82 : 1; g.font = '600 ' + px(13 * small) + 'px Figtree, sans-serif'; g.textBaseline = 'middle'; const placed = [];
      for (const i of visible) {
        const a = drag && drag.i === i ? drag.now : anns()[i]; if (!C.goodBox(a.bbox)) continue;
        const t = catName(a.category_id) + (a.iscrowd ? ' (crowd)' : ''), w = g.measureText(t).width + px(12 * small), h = px(20 * small), by = Math.max(0, a.bbox[1] >= h ? a.bbox[1] - h : a.bbox[1]); let bx = Math.max(0, Math.min(a.bbox[0], d.w - w));
        // Slide along the box when another name is already there.
        for (let n = 0, q; n < 20 && (q = placed.find(q => bx < q.x + q.w && q.x < bx + w && by < q.y + h && q.y < by + h)) && q.x + q.w + px(2) + w <= d.w; n++) bx = q.x + q.w + px(2);
        placed.push({ x: bx, y: by, w });
        g.fillStyle = colourOf(a.category_id); g.fillRect(bx, by, w, h); g.fillStyle = '#fff'; if (luma(g, colourOf(a.category_id)) > 150) g.fillStyle = '#161615'; g.fillText(t, bx + px(6 * small), by + h / 2 + px(.5));
      }
    }
    if (!live) return;
    const a = drag && drag.now ? drag.now : anns()[st.sel];
    if (C.isObj(a) && C.goodBox(a.bbox) && canReshape(a) && a.image_id === current().id) {
      const vs = vertices(a); g.lineWidth = px(1.5); g.strokeStyle = colourOf(a.category_id); g.fillStyle = '#fff';
      if (vs) for (const v of vs) { g.beginPath(); g.arc(v.x, v.y, px(3), 0, 7); g.fill(); g.stroke(); }
      g.lineWidth = px(1.5); for (const [hx, hy] of corners(a.bbox)) { g.beginPath(); g.rect(hx - px(4), hy - px(4), px(8), px(8)); g.fill(); g.stroke(); }
    }
  }
  const lumas = {};
  const luma = (g, c) => { if (c in lumas) return lumas[c]; const k = el('canvas', { width: 1, height: 1 }).getContext('2d'); k.fillStyle = c; k.fillRect(0, 0, 1, 1); const p = k.getImageData(0, 0, 1, 1).data; return lumas[c] = .299 * p[0] + .587 * p[1] + .114 * p[2]; };

  function points(g, a, px) {
    const k = a.keypoints; if (!Array.isArray(k) || k.length < 3) return;
    const cat = cats().find(c => C.isObj(c) && c.id === a.category_id) || {}, at = i => ({ x: k[i * 3], y: k[i * 3 + 1], v: k[i * 3 + 2] });
    const b = C.goodBox(a.bbox) ? Math.sqrt(a.bbox[2] * a.bbox[3]) / px(1) : 200, z = Math.max(.3, Math.min(1, b / 110));
    g.strokeStyle = '#fff'; g.lineCap = 'round'; g.lineWidth = px(3 * z); g.beginPath();
    C.list(cat.skeleton).forEach(e => { if (!Array.isArray(e)) return; const p = at(e[0] - 1), q = at(e[1] - 1); if (p.v > 0 && q.v > 0) { g.moveTo(p.x, p.y); g.lineTo(q.x, q.y); } });
    g.stroke();
    for (let i = 0; i * 3 + 2 < k.length; i++) { const p = at(i); if (!(p.v > 0)) continue; g.beginPath(); g.arc(p.x, p.y, px(4 * z), 0, 7); g.fillStyle = p.v === 2 ? '#ffd43b' : '#fff'; g.fill(); g.lineWidth = px(1.5 * z); g.strokeStyle = '#161615'; g.stroke(); }
  }

  /* ---------- editing on the picture ---------- */
  let drag = null;
  const pointers = new Map();
  const canReshape = a => !C.isRle(a.segmentation);
  const corners = ([x, y, w, h]) => [[x, y], [x + w / 2, y], [x + w, y], [x + w, y + h / 2], [x + w, y + h], [x + w / 2, y + h], [x, y + h], [x, y + h / 2]];
  const vertices = a => { const ps = C.polygonsOf(a), n = ps.reduce((s, p) => s + p.length / 2, 0); if (!n || !st.show.mask) return null; const edge = ps.reduce((s, p) => { for (let i = 0; i < p.length; i += 2) s += Math.hypot(p[(i + 2) % p.length] - p[i], p[(i + 3) % p.length] - p[i + 1]); return s; }, 0); if (edge * st.view.s / n < 11) return null;  const out = []; C.list(a.segmentation).forEach((p, pi) => { if (ps.includes(p)) for (let i = 0; i < p.length; i += 2) out.push({ x: p[i], y: p[i + 1], pi, i }); }); return out; };
  const spot = e => { const r = cv.getBoundingClientRect(), sx = e.clientX - r.left, sy = e.clientY - r.top; return { sx, sy, x: (sx - st.view.x) / st.view.s, y: (sy - st.view.y) / st.view.s }; };

  function hit(p) {
    const near = 5 / st.view.s;
    return mine().filter(i => shown(anns()[i])).filter(i => {
      const a = anns()[i], s = shapeFor(a), b = a.bbox;
      if (st.show.mask) {
        if (s.path) { ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); const ok = ctx.isPointInPath(s.path, p.x, p.y); ctx.restore(); if (ok) return true; }
        if (s.mask && p.x >= 0 && p.y >= 0 && p.x < s.mask.w && p.y < s.mask.h && s.mask.data[(p.y | 0) * s.mask.w + (p.x | 0)]) return true;
      }
      if (!C.goodBox(b)) return false;
      const inside = p.x >= b[0] - near && p.y >= b[1] - near && p.x <= b[0] + b[2] + near && p.y <= b[1] + b[3] + near;
      if (!inside) return false;
      return !((s.path || s.mask) && st.show.mask) || p.x < b[0] + near || p.y < b[1] + near || p.x > b[0] + b[2] - near || p.y > b[1] + b[3] - near;
    }).sort((a, b) => shapeFor(anns()[a]).size - shapeFor(anns()[b]).size)[0];
  }

  function grab(p) {
    const a = anns()[st.sel]; if (!C.isObj(a) || !C.goodBox(a.bbox) || !canReshape(a) || a.image_id !== (current() || {}).id) return null;
    const r = 9 / st.view.s;
    const c = corners(a.bbox).findIndex(([x, y]) => Math.abs(p.x - x) < r && Math.abs(p.y - y) < r); if (c >= 0) return { kind: 'size', c };
    const v = (vertices(a) || []).find(v => Math.hypot(p.x - v.x, p.y - v.y) < r * .8); if (v) return { kind: 'vertex', v };
    return null;
  }

  const remap = (a, f) => {
    const b = JSON.parse(JSON.stringify(a));
    if (Array.isArray(b.segmentation)) b.segmentation = b.segmentation.map(p => Array.isArray(p) ? p.map((v, i) => i % 2 ? C.round(f(0, v)[1], 1) : C.round(f(v, 0)[0], 1)) : p);
    if (Array.isArray(b.keypoints)) b.keypoints = b.keypoints.map((v, i, k) => i % 3 === 2 || !(k[i - i % 3 + 2] > 0) ? v : C.round(f(i % 3 ? 0 : v, i % 3 ? v : 0)[i % 3], 1));
    const [x, y, w, h] = a.bbox, p = f(x, y), q = f(x + w, y + h);
    b.bbox = [Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.abs(q[0] - p[0]), Math.abs(q[1] - p[1])].map(v => C.round(v, 1));
    const s = C.shapeOf(b); b.area = C.round(s ? s.area : b.bbox[2] * b.bbox[3]);
    return b;
  };
  const clampTo = p => { const d = dims(); return { x: Math.max(0, Math.min(d.w, p.x)), y: Math.max(0, Math.min(d.h, p.y)) }; };

  cv.addEventListener('pointerdown', e => {
    if (e.button > 1) return;
    cv.focus({ preventScroll: true }); pointers.set(e.pointerId, e); cv.setPointerCapture(e.pointerId);
    if (pointers.size === 2) { drag = null; return; }
    const p = spot(e);
    if (st.drawing && C.isObj(current()) && e.button === 0) { drag = { kind: 'new', from: clampTo(p), i: -2, now: null }; return; }
    const g = e.button === 0 && grab(p);
    if (g) { drag = { ...g, i: st.sel, from: p, start: anns()[st.sel], now: null }; return; }
    const i = e.button === 0 ? hit(p) : undefined;
    if (i !== undefined) { const was = st.sel === i; select(i, true); drag = canReshape(anns()[i]) && C.goodBox(anns()[i].bbox) ? { kind: 'move', i, from: p, start: anns()[i], now: null, was } : null; }
    else { drag = { kind: 'pan', i: -2, from: p, vx: st.view.x, vy: st.view.y, now: null }; }
  });

  cv.addEventListener('pointermove', e => {
    if (pointers.has(e.pointerId)) {
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()], d0 = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
        pointers.set(e.pointerId, e);
        const [c, d] = [...pointers.values()], r = cv.getBoundingClientRect();
        zoom(Math.hypot(c.clientX - d.clientX, c.clientY - d.clientY) / (d0 || 1), (c.clientX + d.clientX) / 2 - r.left, (c.clientY + d.clientY) / 2 - r.top); return;
      }
      pointers.set(e.pointerId, e);
    }
    const p = spot(e);
    if (!drag) {
      const g = !st.drawing && grab(p), i = st.drawing ? undefined : hit(p);
      cv.style.cursor = st.drawing ? 'crosshair' : g ? (g.kind === 'vertex' ? 'pointer' : ['nwse', 'ns', 'nesw', 'ew'][g.c % 4] + '-resize') : i !== undefined ? 'move' : 'grab';
      if ((i === undefined ? -1 : i) !== st.hover) { st.hover = i === undefined ? -1 : i; draw(); }
      return;
    }
    const dx = p.x - drag.from.x, dy = p.y - drag.from.y;
    if (drag.kind === 'pan') { st.view.x = drag.vx + p.sx - drag.from.sx; st.view.y = drag.vy + p.sy - drag.from.sy; st.view.fit = false; return draw(); }
    if (!drag.now && Math.hypot(dx, dy) * st.view.s < 4) return;
    if (drag.kind === 'new') {
      const q = clampTo(p), f = drag.from, c = st.lastClass != null && cats().some(k => C.isObj(k) && k.id === st.lastClass) ? st.lastClass : (cats().find(C.isObj) || { id: 1 }).id;
      const w = C.round(Math.abs(q.x - f.x), 1), h = C.round(Math.abs(q.y - f.y), 1);
      drag.now = { id: 0, image_id: current().id, category_id: c, bbox: [C.round(Math.min(q.x, f.x), 1), C.round(Math.min(q.y, f.y), 1), w, h], area: C.round(w * h), segmentation: [], iscrowd: 0 };
    } else if (drag.kind === 'move') {
      const b = drag.start.bbox, d = dims(), mx = Math.max(Math.min(0, -b[0]), Math.min(Math.max(0, d.w - b[0] - b[2]), dx)), my = Math.max(Math.min(0, -b[1]), Math.min(Math.max(0, d.h - b[1] - b[3]), dy));
      drag.now = remap(drag.start, (x, y) => [x + mx, y + my]);
    } else if (drag.kind === 'size') {
      const [x, y, w, h] = drag.start.bbox, q = clampTo(p), c = drag.c; let x0 = x, y0 = y, x1 = x + w, y1 = y + h;
      if ([0, 6, 7].includes(c)) x0 = Math.min(q.x, x1 - 1); if ([2, 3, 4].includes(c)) x1 = Math.max(q.x, x0 + 1);
      if ([0, 1, 2].includes(c)) y0 = Math.min(q.y, y1 - 1); if ([4, 5, 6].includes(c)) y1 = Math.max(q.y, y0 + 1);
      const kx = w ? (x1 - x0) / w : 1, ky = h ? (y1 - y0) / h : 1;
      drag.now = remap(drag.start, (px, py) => [x0 + (px - x) * kx, y0 + (py - y) * ky]);
    } else if (drag.kind === 'vertex') {
      const b = JSON.parse(JSON.stringify(drag.start)), q = clampTo(p); b.segmentation[drag.v.pi][drag.v.i] = C.round(q.x, 1); b.segmentation[drag.v.pi][drag.v.i + 1] = C.round(q.y, 1);
      const s = C.shapeOf(b); if (s) { b.bbox = s.box; b.area = C.round(s.area); } drag.now = b;
    }
    if (drag.kind === 'new') { draw(); requestAnimationFrame(preview); } else draw();
  });
  function preview() { if (!drag || drag.kind !== 'new' || !drag.now) return; const r = devicePixelRatio || 1, v = st.view, b = drag.now.bbox; ctx.setTransform(r * v.s, 0, 0, r * v.s, r * v.x, r * v.y); ctx.strokeStyle = colourOf(drag.now.category_id); ctx.lineWidth = 3 / v.s; ctx.strokeRect(...b); }

  const drop = e => {
    pointers.delete(e.pointerId); const d = drag; drag = null; if (!d) return;
    if (e.type === 'pointercancel') return draw();
    if (d.kind === 'pan') { if (!st.view.fit && Math.hypot(st.view.x - d.vx, st.view.y - d.vy) < 3 && st.sel >= 0) { st.sel = -1; inspector(); mark(); draw(); } return; }
    if (!d.now) return draw();
    if (d.kind === 'new') {
      if (d.now.bbox[2] < 2 || d.now.bbox[3] < 2) return draw();
      if (!ready()) return;
      d.now.id = anns().reduce((m, a) => C.isObj(a) && typeof a.id === 'number' ? Math.max(m, a.id) : m, 0) + 1;
      if (!cats().some(C.isObj)) addRecord('categories', { id: 1, name: 'object', supercategory: '' });
      addRecord('annotations', d.now); const at = anns().findIndex(a => C.isObj(a) && a.id === d.now.id); select(at, true); setDrawing(false); return;
    }
    writeAnn(d.i, d.now); mark(true);
  };
  cv.addEventListener('pointerup', drop); cv.addEventListener('pointercancel', drop);
  cv.addEventListener('pointerleave', () => { if (!drag && st.hover >= 0) { st.hover = -1; draw(); } });
  cv.addEventListener('wheel', e => { if (!e.ctrlKey && !e.metaKey) return; e.preventDefault(); const p = spot(e); zoom(Math.exp(-e.deltaY * .008), p.sx, p.sy); }, { passive: false });
  cv.addEventListener('dblclick', e => { if (hit(spot(e)) === undefined) { const p = spot(e); zoom(1.8, p.sx, p.sy); } });
  cv.addEventListener('keydown', e => {
    const a = anns()[st.sel], step = e.shiftKey ? 10 : 1, move = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (move && C.isObj(a) && C.goodBox(a.bbox) && canReshape(a)) { e.preventDefault(); const i = st.sel; writeAnn(i, remap(a, (x, y) => [x + move[0], y + move[1]])); }
    else if ((e.key === 'Delete' || e.key === 'Backspace') && C.isObj(a)) { e.preventDefault(); del(); }
    else if (e.key === 'Escape') { setDrawing(false); st.sel = -1; inspector(); mark(); draw(); }
    else if (e.key === 'b' || e.key === 'B') setDrawing(true); else if (e.key === 'v' || e.key === 'V') setDrawing(false);
    else if (e.key === '+' || e.key === '=') zoom(1.25); else if (e.key === '-') zoom(.8); else if (e.key === '0') { fit(); draw(); }
    else if (e.key === 'PageDown') { e.preventDefault(); showImage(st.image + 1); } else if (e.key === 'PageUp') { e.preventDefault(); showImage(st.image - 1); }
  });
  addEventListener('keydown', e => {
    if (!(e.ctrlKey || e.metaKey) || /^(INPUT|TEXTAREA|SELECT)$/.test((document.activeElement || {}).tagName || '')) return;
    const k = e.key.toLowerCase(); if (k === 'z' && !e.shiftKey) { e.preventDefault(); undo(); } else if (k === 'y' || (k === 'z' && e.shiftKey)) { e.preventDefault(); ed.redo(); parse(); }
  });
  function undo() { if (!ed.historySize().undo) return toast('Nothing to undo.'); ed.undo(); parse(); }
  function del() { const a = anns()[st.sel]; if (!C.isObj(a)) return; const n = catName(a.category_id); removeAnn(st.sel); toast('Deleted ' + n + '.', 'Undo', undo); }
  function setDrawing(on) { st.drawing = on; $('draw').setAttribute('aria-pressed', on); $('pointer').setAttribute('aria-pressed', !on); cv.style.cursor = on ? 'crosshair' : 'grab'; }

  /* ---------- opening files ---------- */
  const IMG = /\.(jpe?g|png|webp|gif|bmp|avif|svg)$/i;
  async function walk(items) {
    const out = [], entries = [...items].map(i => i.webkitGetAsEntry && i.webkitGetAsEntry()).filter(Boolean);
    const visit = async en => {
      if (en.isFile) out.push(await new Promise((ok, no) => en.file(ok, no)));
      else { const rd = en.createReader(); for (;;) { const part = await new Promise((ok, no) => rd.readEntries(ok, no)); if (!part.length) break; for (const x of part) await visit(x); } }
    };
    for (const en of entries) await visit(en); return out;
  }

  const measure = file => new Promise((ok, no) => {
    const img = new Image(), url = URL.createObjectURL(file), end = () => URL.revokeObjectURL(url);
    img.onload = () => { end(); img.naturalWidth ? ok({ w: img.naturalWidth, h: img.naturalHeight }) : no(new Error('no size')); };
    img.onerror = () => { end(); no(new Error('unreadable')); };
    img.src = url;
  });

  async function open(files) {
    files = [...files].filter(f => !/^\._|^\.DS_Store$|^Thumbs\.db$/i.test(f.name)); if (!files.length) return;
    const pics = files.filter(f => IMG.test(f.name)), jsons = files.filter(f => /\.json$/i.test(f.name));
    const classes = files.find(f => /\.ya?ml$/i.test(f.name)) || files.find(f => /^(classes|labels|obj)\.(txt|names)$/i.test(f.name));
    const labels = files.filter(f => /\.txt$/i.test(f.name) && f !== classes && !/^(classes|readme.*|train|val|test|license.*)\.txt$/i.test(f.name));
    pics.forEach(f => { const k = f.name.toLowerCase(), old = st.files.get(k); if (old && old.url) URL.revokeObjectURL(old.url); st.files.set(k, { file: f }); });
    try {
      if (jsons.length) {
        const f = jsons.sort((a, b) => b.size - a.size)[0], text = plain(await f.text());
        let d; try { d = JSON.parse(text); } catch (e) {
          if (text.length > LARGE) { const err = C.findSyntaxError(text); return toast(f.name + ' has an error on line ' + text.slice(0, err ? err.pos : 0).split('\n').length + ': ' + (err ? err.msg : e.message)); }
          st.large = false; st.sample = false; st.name = f.name; setText0(text); parse(); return toast(f.name + ' has an error. See the message under the editor.');
        }
        if (Array.isArray(d) && d.length && C.isObj(d[0]) && 'image_id' in d[0] && 'bbox' in d[0]) return toast('This looks like a results file from a model. Open the dataset file that has the images list.');
        return load(d, text, { name: f.name, undo: 'Opened ' + f.name + '.' });
      }
      if (labels.length) {
        const have = pics.length ? pics : [...st.files.values()].map(v => v.file);
        if (!have.length) return toast('YOLO files do not store image sizes. Drop the images together with the labels.');
        toast('Reading ' + count(have.length, 'image') + '…');
        const sizes = []; let bad = 0;
        for (const f of have) { try { sizes.push({ name: f.name, ...await measure(f) }); } catch (e) { bad++; } }
        const texts = await Promise.all(labels.map(async f => ({ name: f.name, text: await f.text() })));
        const r = C.fromYolo(texts, sizes.sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true })), classes ? C.readClasses(classes.name, await classes.text()) : []);
        const left = [bad && count(bad, 'image') + ' could not be read', r.bad && count(r.bad, 'line') + ' skipped', r.unmatched && count(r.unmatched, 'label file') + ' had no image', !classes && 'no class names found'].filter(Boolean);
        return load(r.data, null, { name: 'annotations.json', undo: 'Converted ' + count(r.data.annotations.length, 'object') + ' from YOLO.' + (left.length ? ' ' + left.join(', ') + '.' : '') });
      }
      if (pics.length) {
        const known = new Set(images().filter(C.isObj).map(im => C.baseName(im.file_name).toLowerCase())), match = pics.filter(f => known.has(f.name.toLowerCase())).length;
        if (match) { picKey = ''; loadPicture(); return toast('Matched ' + match.toLocaleString('en') + ' of ' + count(known.size, 'image') + '.'); }
        if (!st.sample && images().length) return toast('None of these file names are in your dataset.');
        const list = []; for (const f of pics) { try { const m = await measure(f); list.push({ id: list.length + 1, file_name: f.name, width: m.w, height: m.h }); } catch (e) { /* unreadable picture */ } }
        if (!list.length) return toast('These pictures could not be read.');
        load({ images: list, annotations: [], categories: [{ id: 1, name: 'object', supercategory: '' }] }, null, { name: 'annotations.json', undo: 'New dataset with ' + count(list.length, 'image') + '. Add your classes, then draw boxes.' });
        return setDrawing(true);
      }
      toast('Open a COCO .json file, YOLO .txt labels with their images, or pictures.');
    } catch (e) { toast('That could not be opened: ' + e.message); }
  }
  function setText0(text) { quiet = true; ed.setValue(plain(text)); quiet = false; ed.clearHistory(); }

  /* ---------- saving ---------- */
  function save(name, data, type) {
    const url = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type })); const a = el('a', { href: url, download: name });
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 10000);
  }
  const left = (r, why) => count(r.written, 'object') + ' saved.' + (r.skipped ? ' ' + r.skipped.toLocaleString('en') + ' left out: ' + why : '');
  const exporters = {
    coco: () => { save(st.name, st.large ? JSON.stringify(st.data) : ed.getValue(), 'application/json'); toast('Saved ' + st.name + '.'); },
    yolo: () => { const r = C.toYolo(st.data); save('yolo-boxes.zip', C.zip(r.files), 'application/zip'); toast(left(r, 'crowds, or records without a usable box or class.')); },
    seg: () => { const r = C.toYolo(st.data, true); if (!r.written) return toast('No masks to export. This file only has boxes.'); save('yolo-segments.zip', C.zip(r.files), 'application/zip'); toast(left(r, 'crowds, or objects without a mask.')); },
    voc: () => { const r = C.toVoc(st.data); save('pascal-voc.zip', C.zip(r.files), 'application/zip'); toast(left(r, 'records without a usable box or class.')); },
    csv: () => { const r = C.toCsv(st.data); save('annotations.csv', r.text, 'text/csv'); toast(left(r, 'records without a usable box or image.')); },
    png: () => {
      if (!C.isObj(current())) return toast('There is no image to save.');
      const d = dims(), c = el('canvas', { width: d.w, height: d.h }); paint(c.getContext('2d'), 1, 0, 0, Math.max(1, d.w / 900), false);
      try { c.toBlob(b => b ? save(C.stem(C.baseName(current().file_name)) + '-labelled.png', b) : toast('The picture is too large to save.')); } catch (e) { toast('This picture comes from another website that does not allow saving. Drop the image file here first.'); }
    },
  };

  /* ---------- controls ---------- */
  const menus = [['open', 'openMenu'], ['export', 'menu'], ['view', 'viewMenu']].map(([b, m]) => ({ b: $(b), m: $(m) }));
  const openMenu = (k, on) => { k.m.hidden = !on; k.b.setAttribute('aria-expanded', on); if (on) k.m.querySelector('button,input').focus(); };
  menus.forEach(k => {
    k.b.onclick = () => openMenu(k, k.m.hidden);
    k.m.addEventListener('click', e => { if (e.target.closest('button')) { openMenu(k, false); k.b.focus(); } });
    k.m.addEventListener('keydown', e => {
      if (e.key === 'Escape') { openMenu(k, false); k.b.focus(); }
      const all = [...k.m.querySelectorAll('button,input')], step = { ArrowDown: 1, ArrowUp: -1 }[e.key]; if (step) { e.preventDefault(); all[(all.indexOf(document.activeElement) + step + all.length) % all.length].focus(); }
    });
  });
  addEventListener('pointerdown', e => menus.forEach(k => { if (!k.m.hidden && !k.m.contains(e.target) && !k.b.contains(e.target)) openMenu(k, false); }));
  $('menu').addEventListener('click', e => { const b = e.target.closest('[data-as]'); if (b && ready()) exporters[b.dataset.as](); });
  $('openFiles').onclick = () => $('file').click(); $('openFolder').onclick = () => $('folder').click();

  for (const k in TABS) $('t-' + k).onclick = () => tab(k);
  document.querySelector('.tabs').addEventListener('keydown', e => { const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key], all = Object.keys(TABS); if (step) { const at = all.findIndex(k => $('t-' + k).tabIndex === 0); tab(all[(at + step + all.length) % all.length], true); } });
  $('issueCount').onclick = () => tab('issues');
  document.querySelectorAll('.seg button').forEach(b => { b.onclick = () => pane(b.dataset.pane); });
  FIELDS.forEach(f => { $(f).onchange = setBox; });

  // Editor width, by mouse or arrow keys.
  const split = $('split'), work = $('work'), widen = px => { const w = work.clientWidth; work.style.setProperty('--left', Math.max(220, Math.min(w - 300 - 340, px)) + 'px'); ed.refresh(); };
  split.onpointerdown = e => { e.preventDefault(); split.setPointerCapture(e.pointerId); split.onpointermove = m => widen(m.clientX - work.getBoundingClientRect().left); split.onpointerup = split.onpointercancel = () => { split.onpointermove = null; }; };
  split.onkeydown = e => { const step = { ArrowLeft: -24, ArrowRight: 24 }[e.key]; if (step) { e.preventDefault(); widen(split.offsetLeft + step); } };
  for (const id of ['file', 'folder']) $(id).onchange = e => { open(e.target.files); e.target.value = ''; };
  $('format').onclick = () => { if (!ready()) return; const d = JSON.parse(ed.getValue()); quiet = true; ed.setValue(C.pretty(d)); quiet = false; parse(); };
  $('copy').onclick = async () => { try { await navigator.clipboard.writeText(ed.getValue()); toast('Copied.'); } catch (e) { toast('Your browser blocked copying. Select the text and copy it instead.'); } };
  $('undo').onclick = undo; $('redo').onclick = () => { if (!ed.historySize().redo) return toast('Nothing to redo.'); ed.redo(); parse(); };
  $('prev').onclick = () => showImage(st.image - 1); $('next').onclick = () => showImage(st.image + 1);
  $('pick').onchange = e => showImage(+e.target.value);
  $('find').oninput = imagePanel;
  $('zoomIn').onclick = () => zoom(1.3); $('zoomOut').onclick = () => zoom(1 / 1.3); $('zoomFit').onclick = () => { fit(); draw(); };
  $('draw').onclick = () => { setDrawing(true); cv.focus({ preventScroll: true }); }; $('pointer').onclick = () => setDrawing(false);
  document.querySelectorAll('[data-show]').forEach(b => { b.checked = true; b.onchange = () => { st.show[b.dataset.show] = b.checked; draw(); }; });
  $('objClass').onchange = e => { const c = cats().filter(C.isObj)[+e.target.value], a = anns()[st.sel]; if (!c || !C.isObj(a)) return; st.lastClass = c.id; writeAnn(st.sel, { ...a, category_id: c.id }); };
  $('objDelete').onclick = del;
  $('addClass').onsubmit = e => {
    e.preventDefault(); const name = $('className').value.trim(); if (!name || !ready()) return;
    if (cats().some(c => C.isObj(c) && c.name === name)) return toast('There is already a class called ' + name + '.');
    const id = cats().reduce((m, c) => C.isObj(c) && typeof c.id === 'number' ? Math.max(m, c.id) : m, 0) + 1;
    addRecord('categories', { id, name, supercategory: '' }); st.lastClass = id; $('className').value = ''; toast('Added ' + name + '. New boxes will use it.');
  };

  let depth = 0;
  const hasFiles = e => e.dataTransfer && [...e.dataTransfer.types].includes('Files');
  addEventListener('dragenter', e => { if (hasFiles(e)) { depth++; document.body.classList.add('dropping'); } }, true);
  addEventListener('dragleave', e => { if (hasFiles(e) && --depth <= 0) { depth = 0; document.body.classList.remove('dropping'); } }, true);
  addEventListener('dragover', e => { if (hasFiles(e)) e.preventDefault(); }, true);
  addEventListener('drop', async e => { if (!hasFiles(e)) return; e.preventDefault(); e.stopPropagation(); depth = 0; document.body.classList.remove('dropping'); const plain = [...e.dataTransfer.files]; const deep = await walk(e.dataTransfer.items).catch(() => []); open(deep.length ? deep : plain); }, true);

  const ro = new ResizeObserver(() => {
    const r = devicePixelRatio || 1; size = { w: cv.clientWidth, h: cv.clientHeight }; cv.width = Math.round(size.w * r); cv.height = Math.round(size.h * r);
    if (st.view.fit) fit(); draw();
  });
  ro.observe(cv.parentElement);

  /* ---------- start with the sample ---------- */
  const openSample = async undo => {
    try {
      const r = await fetch('samples/sample.json'), d = await r.json(); if (!undo && (images().length || ed.getValue())) return;
      load(d, null, { sample: true, name: 'sample.json', undo }); select(0, true);
    } catch (e) { refresh(); }
  };
  $('sample').onclick = () => openSample('Opened the sample.');
  openSample();
  if (document.fonts) document.fonts.ready.then(() => { ed.refresh(); draw(); });
  window.cocoPage = { st, open, load, select, showImage, ed, writeAnn, parse, exporters, mine }; // for tools/ui-test.html
}
