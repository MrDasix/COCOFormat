/* COCO Format: reading, checking, fixing and converting annotation files.
   Plain functions with no page access, so tools/test.html can test them. */
(function (root) {
  'use strict';

  const isNum = v => typeof v === 'number' && Number.isFinite(v);
  const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
  const round = (v, d = 2) => { const p = 10 ** d; return Math.round(v * p) / p; };
  const list = v => Array.isArray(v) ? v : [];
  const baseName = p => String(p == null ? '' : p).split(/[\\/]/).pop();
  const stem = p => String(p == null ? '' : p).replace(/\.[^./\\]+$/, '');

  /* ---------- JSON text ---------- */

  // Finds the first syntax error and explains it. Returns null for valid JSON.
  function findSyntaxError(text) {
    let i = 0;
    const fail = (msg, pos = i) => { throw { pos: Math.min(pos, text.length), msg }; };
    const ws = () => {
      while (i < text.length && ' \t\n\r'.includes(text[i])) i++;
      if (text[i] === '/' && (text[i + 1] === '/' || text[i + 1] === '*')) fail('JSON does not allow comments.');
    };
    const str = () => {
      const from = i++;
      while (i < text.length) {
        const c = text[i];
        if (c === '"') { i++; return; }
        if (c === '\n') fail('This text is missing its closing quote.', from);
        if (c < ' ') fail('A tab or control character inside text must be escaped.');
        if (c === '\\') {
          const n = text[i + 1];
          if (n === 'u') {
            if (!/^[0-9a-fA-F]{4}$/.test(text.substr(i + 2, 4))) fail('\\u needs four hex digits.');
            i += 6; continue;
          }
          if (!n || !'"\\/bfnrt'.includes(n)) fail('Write a backslash as \\\\ inside text, for example in Windows paths.');
          i += 2; continue;
        }
        i++;
      }
      fail('This text is missing its closing quote.', from);
    };
    const value = depth => {
      if (depth > 500) fail('This file is nested too deeply.');
      ws();
      const c = text[i];
      if (c === undefined) fail('The file ends too early. A closing bracket is probably missing.');
      if (c === '"') return str();
      if (c === "'") fail('Use double quotes, not single quotes.');
      if (c === '{') {
        i++; ws();
        if (text[i] === '}') { i++; return; }
        for (;;) {
          ws();
          if (text[i] === '}') fail('Remove the comma before this closing bracket.');
          if (text[i] === undefined) fail('The file ends too early. A closing } is missing.');
          if (text[i] !== '"') fail('A name in double quotes should go here.');
          str(); ws();
          if (text[i] !== ':') fail('A colon is missing after the name.');
          i++; value(depth + 1); ws();
          if (text[i] === ',') { i++; continue; }
          if (text[i] === '}') { i++; return; }
          if (text[i] === undefined) fail('The file ends too early. A closing } is missing.');
          fail('A comma or a closing } is missing before this.');
        }
      }
      if (c === '[') {
        i++; ws();
        if (text[i] === ']') { i++; return; }
        for (;;) {
          ws();
          if (text[i] === ']') fail('Remove the comma before this closing bracket.');
          value(depth + 1); ws();
          if (text[i] === ',') { i++; continue; }
          if (text[i] === ']') { i++; return; }
          if (text[i] === undefined) fail('The file ends too early. A closing ] is missing.');
          fail('A comma or a closing ] is missing before this.');
        }
      }
      const word = /[^\s,\]}:]*/y; word.lastIndex = i;
      const w = word.exec(text)[0];
      if (/^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?$/.test(w) || w === 'true' || w === 'false' || w === 'null') { i += w.length; return; }
      if (/^-?(NaN|Infinity)$/i.test(w)) fail(w + ' is not valid in JSON. Use a number or null.');
      if (/^(True|False|None)$/.test(w)) fail(w + ' is Python. JSON uses true, false and null.');
      if (/^-?0\d/.test(w)) fail('Numbers cannot start with an extra zero.');
      fail(w ? '"' + w.slice(0, 24) + '" is not a valid value.' : 'A value is missing here.');
    };
    try {
      ws();
      if (i >= text.length) fail('The file is empty.');
      value(0); ws();
      if (i < text.length) fail('There is extra text after the end of the file.');
      return null;
    } catch (e) {
      if (e && e.msg) return e;
      throw e;
    }
  }

  // Start and end offsets of every record in the main lists. The text must be valid JSON.
  function recordRanges(text) {
    const out = { images: [], annotations: [], categories: [] };
    let i = 0;
    const ws = () => { while (i < text.length && ' \t\n\r'.includes(text[i])) i++; };
    const skipStr = () => { i++; while (text[i] !== '"') i += text[i] === '\\' ? 2 : 1; i++; };
    const skip = () => {
      if (text[i] === '"') return skipStr();
      if (text[i] === '{' || text[i] === '[') {
        let depth = 0;
        do {
          const c = text[i];
          if (c === '"') { skipStr(); continue; }
          if (c === '{' || c === '[') depth++;
          if (c === '}' || c === ']') depth--;
          i++;
        } while (depth > 0);
        return;
      }
      while (i < text.length && !' \t\n\r,]}'.includes(text[i])) i++;
    };
    ws();
    if (text[i] !== '{') return out;
    i++;
    for (;;) {
      ws();
      if (text[i] !== '"') return out;
      const k0 = i; skipStr();
      const key = JSON.parse(text.slice(k0, i));
      ws(); i++; ws();
      if (Object.prototype.hasOwnProperty.call(out, key) && text[i] === '[') {
        const found = [];
        i++; ws();
        while (text[i] !== ']') {
          const from = i; skip(); found.push([from, i]);
          ws(); if (text[i] === ',') { i++; ws(); }
        }
        i++;
        out[key] = found;
      } else skip();
      ws();
      if (text[i] === ',') i++; else return out;
    }
  }

  // Indented JSON that keeps lists of numbers on one line.
  function pretty(v, pad = '') {
    if (Array.isArray(v)) {
      if (!v.length) return '[]';
      if (v.every(x => typeof x !== 'object' || x === null)) return '[' + v.map(x => JSON.stringify(x)).join(', ') + ']';
      const inner = pad + '  ';
      return '[\n' + v.map(x => inner + pretty(x, inner)).join(',\n') + '\n' + pad + ']';
    }
    if (isObj(v)) {
      const keys = Object.keys(v).filter(k => v[k] !== undefined);
      if (!keys.length) return '{}';
      const inner = pad + '  ';
      return '{\n' + keys.map(k => inner + JSON.stringify(k) + ': ' + pretty(v[k], inner)).join(',\n') + '\n' + pad + '}';
    }
    return JSON.stringify(v === undefined ? null : v);
  }

  /* ---------- masks ---------- */

  function decodeCounts(s) {
    const counts = [];
    let p = 0;
    while (p < s.length) {
      let x = 0, k = 0, more = true;
      while (more) {
        const c = s.charCodeAt(p++) - 48;
        if (!(c >= 0 && c < 64)) throw new Error('Bad RLE text');
        x |= (c & 0x1f) << (5 * k);
        more = !!(c & 0x20);
        k++;
        if (!more && (c & 0x10)) x |= -1 << (5 * k);
      }
      if (counts.length > 2) x += counts[counts.length - 2];
      counts.push(x);
    }
    return counts;
  }

  function encodeCounts(counts) {
    let s = '';
    counts.forEach((n, i) => {
      let x = i > 2 ? n - counts[i - 2] : n, more = true;
      while (more) {
        let c = x & 0x1f;
        x >>= 5;
        more = (c & 0x10) ? x !== -1 : x !== 0;
        if (more) c |= 0x20;
        s += String.fromCharCode(c + 48);
      }
    });
    return s;
  }

  const isRle = seg => isObj(seg) && Array.isArray(seg.size) && (Array.isArray(seg.counts) || typeof seg.counts === 'string');

  // COCO stores runs column by column, starting with background. Result is row by row.
  function rleToMask(seg) {
    const [h, w] = seg.size;
    const counts = typeof seg.counts === 'string' ? decodeCounts(seg.counts) : seg.counts;
    if (!(h > 0 && w > 0) || h * w > 2e8) throw new Error('Bad RLE size');
    const data = new Uint8Array(w * h);
    let at = 0, on = 0, area = 0;
    for (const n of counts) {
      if (!(n >= 0) || at + n > w * h) throw new Error('RLE does not match its size');
      if (on) { area += n; for (let k = at; k < at + n; k++) data[(k % h) * w + ((k / h) | 0)] = 1; }
      at += n; on ^= 1;
    }
    return { w, h, data, area };
  }

  function maskToRle(m, compressed) {
    const counts = [];
    let last = 0, run = 0;
    for (let x = 0; x < m.w; x++) for (let y = 0; y < m.h; y++) {
      const v = m.data[y * m.w + x] ? 1 : 0;
      if (v !== last) { counts.push(run); run = 0; last = v; }
      run++;
    }
    counts.push(run);
    return { size: [m.h, m.w], counts: compressed ? encodeCounts(counts) : counts };
  }

  function maskBox(m) {
    let x0 = m.w, y0 = m.h, x1 = -1, y1 = -1;
    for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) if (m.data[y * m.w + x]) {
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    return x1 < 0 ? null : [x0, y0, x1 - x0 + 1, y1 - y0 + 1];
  }

  // Outer outlines of a mask, following pixel edges and then simplified. Holes are filled.
  function maskToPolygons(m, tolerance = 1, minArea = 12) {
    const { w, h, data } = m;
    const at = (x, y) => x >= 0 && y >= 0 && x < w && y < h && data[y * w + x] ? 1 : 0;
    const seen = new Uint8Array(w * h);
    const DX = [1, 0, -1, 0], DY = [0, 1, 0, -1];
    const polys = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (!at(x, y) || at(x, y - 1) || seen[y * w + x]) continue;
      const pts = [];
      let px = x, py = y, d = 0;
      do {
        if (d === 0) seen[py * w + px] = 1;
        pts.push([px, py]);
        px += DX[d]; py += DY[d];
        // The two pixels ahead of this corner, to the left and right of the direction of travel.
        const left = d === 0 ? at(px, py - 1) : d === 1 ? at(px, py) : d === 2 ? at(px - 1, py) : at(px - 1, py - 1);
        const right = d === 0 ? at(px, py) : d === 1 ? at(px - 1, py) : d === 2 ? at(px - 1, py - 1) : at(px, py - 1);
        if (!right) d = (d + 1) % 4; else if (left) d = (d + 3) % 4;
      } while (px !== x || py !== y || d !== 0);
      let signed = 0;
      for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) signed += pts[j][0] * pts[i][1] - pts[i][0] * pts[j][1];
      if (signed / 2 < minArea) continue; // small specks, and holes, which run the other way
      const slim = simplify(pts, tolerance);
      if (slim.length >= 3) polys.push(slim.flat().map(v => round(v, 1)));
    }
    return polys;
  }

  function simplify(pts, tol) {
    if (pts.length < 4) return pts;
    let far = 0, best = -1;
    pts.forEach((p, i) => { const d = (p[0] - pts[0][0]) ** 2 + (p[1] - pts[0][1]) ** 2; if (d > best) { best = d; far = i; } });
    const run = part => {
      const keep = new Uint8Array(part.length); keep[0] = keep[part.length - 1] = 1;
      const stack = [[0, part.length - 1]];
      while (stack.length) {
        const [a, b] = stack.pop();
        const [ax, ay] = part[a], [bx, by] = part[b];
        const dx = bx - ax, dy = by - ay, len = dx * dx + dy * dy;
        let mi = -1, md = tol * tol;
        for (let i = a + 1; i < b; i++) {
          const t = len ? Math.max(0, Math.min(1, ((part[i][0] - ax) * dx + (part[i][1] - ay) * dy) / len)) : 0;
          const d = (part[i][0] - ax - t * dx) ** 2 + (part[i][1] - ay - t * dy) ** 2;
          if (d > md) { md = d; mi = i; }
        }
        if (mi > 0) { keep[mi] = 1; stack.push([a, mi], [mi, b]); }
      }
      return part.filter((_, i) => keep[i]);
    };
    const one = run(pts.slice(0, far + 1)), two = run(pts.slice(far).concat([pts[0]]));
    return one.slice(0, -1).concat(two.slice(0, -1));
  }

  const goodPoly = p => Array.isArray(p) && p.length >= 6 && p.length % 2 === 0 && p.every(isNum);
  const polygonsOf = a => Array.isArray(a.segmentation) ? a.segmentation.filter(goodPoly) : [];

  function polyArea(p) {
    let s = 0;
    for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) s += p[j] * p[i + 1] - p[i] * p[j + 1];
    return Math.abs(s) / 2;
  }

  function polyBox(polys) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of polys) for (let i = 0; i < p.length; i += 2) {
      x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]); y0 = Math.min(y0, p[i + 1]); y1 = Math.max(y1, p[i + 1]);
    }
    return x1 === -Infinity ? null : [round(x0), round(y0), round(x1 - x0), round(y1 - y0)];
  }

  function shapeOf(a) {
    const polys = polygonsOf(a);
    if (polys.length) return { area: polys.reduce((s, p) => s + polyArea(p), 0), box: polyBox(polys) };
    if (isRle(a.segmentation)) {
      try { const m = rleToMask(a.segmentation); return { area: m.area, box: maskBox(m) }; } catch (e) { return null; }
    }
    return null;
  }

  const goodBox = b => Array.isArray(b) && b.length === 4 && b.every(isNum);

  /* ---------- checking ---------- */

  const RULES = {
    'no-lists': ['error', 'A main list is missing', 'A COCO file needs images, annotations and categories.', 'Add empty lists'],
    'image-fields': ['error', 'Images with missing details', 'Each image needs id, file_name, width and height.'],
    'image-id': ['error', 'Images sharing an id', 'Annotations point at images by id, so each id must be unique.'],
    'image-name': ['warn', 'Images listed twice', 'The same file_name appears more than once.'],
    'cat-fields': ['error', 'Classes with missing details', 'Each category needs an id and a name.'],
    'cat-id': ['error', 'Classes sharing an id', 'Each category id must be unique.'],
    'cat-name': ['warn', 'Classes sharing a name', 'Two categories have the same name but different ids.'],
    'ann-id': ['error', 'Annotations sharing an id', 'pycocotools keeps only the last one, so the others silently disappear.', 'Renumber'],
    'ann-image': ['error', 'Annotations for a missing image', 'Their image_id is not in the images list.', 'Remove them'],
    'ann-cat': ['error', 'Annotations with an unknown class', 'Their category_id is not in the categories list.'],
    'box-missing': ['error', 'Boxes missing or malformed', 'bbox must be four numbers: [x, y, width, height].', 'Rebuild from masks'],
    'box-normal': ['error', 'Boxes stored as fractions', 'Values between 0 and 1 are YOLO style. COCO uses pixels.', 'Convert to pixels'],
    'box-corner': ['error', 'Boxes that look like corners', 'These fit the image as [x1, y1, x2, y2], but COCO needs [x, y, width, height].', 'Convert to width and height'],
    'box-empty': ['error', 'Boxes with no size', 'The width or height is zero or negative. Training often fails on these.', 'Remove them'],
    'box-outside': ['warn', 'Boxes outside the image', 'Part of the box is past the edge of the image.', 'Trim to the edge'],
    'box-mask': ['warn', 'Boxes that do not match their mask', 'The box should fit tightly around the segmentation.', 'Refit boxes'],
    'poly-bad': ['error', 'Broken polygons', 'A polygon needs at least 3 points, as x, y pairs.', 'Remove broken polygons'],
    'rle-bad': ['error', 'Broken RLE masks', 'The run lengths do not match the mask size.'],
    'rle-size': ['error', 'RLE masks of the wrong size', 'size must be [height, width] of the image.'],
    'area-missing': ['error', 'Annotations without an area', 'COCO scoring needs area to sort objects into small, medium and large.', 'Calculate it'],
    'area-wrong': ['warn', 'Areas that look wrong', 'area should be the number of pixels in the mask.', 'Recalculate'],
    'crowd-missing': ['warn', 'Annotations without iscrowd', 'pycocotools expects iscrowd to be 0 or 1.', 'Set to 0'],
    'points-bad': ['error', 'Broken keypoints', 'keypoints must hold x, y, visibility for every point in the class.'],
    'image-empty': ['info', 'Images with no annotations', 'Fine if they are meant as background examples.'],
    'cat-unused': ['info', 'Classes that are never used', 'No annotation has these classes.'],
  };

  function validate(d) {
    const groups = new Map();
    const add = (code, kind, index, note, fixable = !!RULES[code][3]) => {
      if (!groups.has(code)) {
        const [level, title, help, fix] = RULES[code];
        groups.set(code, { code, level, title, help, fix: null, fixLabel: fix || null, items: [] });
      }
      const g = groups.get(code);
      g.items.push({ kind, index, note });
      if (fixable) g.fix = g.fixLabel;
    };
    if (!isObj(d)) return [{ code: 'not-coco', level: 'error', title: 'This is not a COCO dataset', help: 'The file should be one object with images, annotations and categories.', fix: null, items: [] }];
    for (const k of ['images', 'annotations', 'categories']) if (!Array.isArray(d[k])) add('no-lists', 'file', 0, k);

    const images = new Map(), names = new Map(), cats = new Map(), catNames = new Map();
    list(d.images).forEach((im, i) => {
      if (!isObj(im)) return add('image-fields', 'image', i, 'not an object');
      const miss = [];
      if (im.id == null) miss.push('id');
      if (typeof im.file_name !== 'string' || !im.file_name) miss.push('file_name');
      if (!(im.width > 0)) miss.push('width');
      if (!(im.height > 0)) miss.push('height');
      if (miss.length) add('image-fields', 'image', i, 'missing ' + miss.join(', '));
      if (im.id != null) { if (images.has(im.id)) add('image-id', 'image', i, 'id ' + im.id); else images.set(im.id, im); }
      if (im.file_name) { if (names.has(im.file_name)) add('image-name', 'image', i, im.file_name); else names.set(im.file_name, 1); }
    });
    list(d.categories).forEach((c, i) => {
      if (!isObj(c) || c.id == null || typeof c.name !== 'string' || !c.name) return add('cat-fields', 'category', i, 'entry ' + (i + 1));
      if (cats.has(c.id)) add('cat-id', 'category', i, 'id ' + c.id); else cats.set(c.id, c);
      if (catNames.has(c.name)) add('cat-name', 'category', i, c.name); else catNames.set(c.name, 1);
    });

    const ids = new Set(), used = new Set(), withAnn = new Set();
    list(d.annotations).forEach((a, i) => {
      const say = (code, note, fixable) => add(code, 'annotation', i, note, fixable);
      if (!isObj(a)) return say('box-missing', 'not an object', false);
      const tag = 'id ' + (a.id == null ? 'missing' : a.id);
      if (a.id == null || ids.has(a.id)) say('ann-id', tag); else ids.add(a.id);
      const im = images.get(a.image_id);
      if (!im) say('ann-image', tag + ', image ' + a.image_id); else withAnn.add(a.image_id);
      if (!cats.has(a.category_id)) say('ann-cat', tag + ', class ' + a.category_id); else used.add(a.category_id);

      const seg = a.segmentation;
      if (Array.isArray(seg) && seg.some(p => !goodPoly(p))) say('poly-bad', tag);
      if (isRle(seg)) {
        if (im && im.width > 0 && (seg.size[0] !== im.height || seg.size[1] !== im.width)) say('rle-size', tag + ', ' + seg.size.join(' × '));
        else if (!shapeOf(a)) say('rle-bad', tag);
      }
      const shape = shapeOf(a);

      if (!goodBox(a.bbox)) say('box-missing', tag, !!(shape && shape.box));
      else {
        const [x, y, w, h] = a.bbox, W = im && im.width, H = im && im.height;
        if (w <= 0 || h <= 0) say('box-empty', tag);
        else if (W > 2 && H > 2 && a.bbox.every(v => v >= 0 && v <= 1)) say('box-normal', tag);
        else if (W && H && (x + w > W + 1 || y + h > H + 1) && x >= 0 && y >= 0 && w > x && h > y && w <= W + 1 && h <= H + 1) say('box-corner', tag);
        else if (W && H && (x < -1 || y < -1 || x + w > W + 1 || y + h > H + 1)) say('box-outside', tag);
        else if (shape && shape.box && !a.iscrowd) {
          const s = shape.box, slack = Math.max(3, 0.03 * Math.max(w, h));
          const off = Math.max(Math.abs(x - s[0]), Math.abs(y - s[1]), Math.abs(x + w - s[0] - s[2]), Math.abs(y + h - s[1] - s[3]));
          if (off > slack) say('box-mask', tag + ', off by ' + Math.round(off) + ' px');
        }
      }
      if (!isNum(a.area)) say('area-missing', tag, !!shape || goodBox(a.bbox));
      else if (shape && Math.abs(a.area - shape.area) > Math.max(20, 0.15 * shape.area)) say('area-wrong', tag);
      else if (!shape && goodBox(a.bbox) && a.area > a.bbox[2] * a.bbox[3] * 1.05 + 1) say('area-wrong', tag);
      if (a.iscrowd !== 0 && a.iscrowd !== 1) say('crowd-missing', tag);
      if (a.keypoints !== undefined) {
        const want = cats.get(a.category_id) && list(cats.get(a.category_id).keypoints).length * 3;
        if (!Array.isArray(a.keypoints) || a.keypoints.length % 3 || !a.keypoints.every(isNum) || (want && a.keypoints.length !== want)) say('points-bad', tag);
      }
    });
    list(d.images).forEach((im, i) => { if (isObj(im) && im.id != null && !withAnn.has(im.id)) add('image-empty', 'image', i, String(im.file_name || im.id)); });
    list(d.categories).forEach((c, i) => { if (isObj(c) && c.id != null && !used.has(c.id)) add('cat-unused', 'category', i, String(c.name)); });

    const rank = { error: 0, warn: 1, info: 2 };
    return [...groups.values()].sort((a, b) => rank[a.level] - rank[b.level] || b.items.length - a.items.length);
  }

  // Repairs one kind of problem on a copy. Returns { data, count }.
  function fix(d, code) {
    const group = validate(d).find(g => g.code === code);
    const data = JSON.parse(JSON.stringify(d));
    if (!group || !group.fix) return { data, count: 0 };
    if (code === 'no-lists') {
      group.items.forEach(it => { data[it.note] = []; });
      return { data, count: group.items.length };
    }
    const hit = new Set(group.items.filter(it => it.kind === 'annotation').map(it => it.index));
    const sizes = new Map(list(data.images).filter(isObj).map(im => [im.id, im]));
    const areaOf = a => { const s = shapeOf(a); return s ? round(s.area) : goodBox(a.bbox) ? round(a.bbox[2] * a.bbox[3]) : null; };
    let count = 0;
    if (code === 'ann-image' || code === 'box-empty') {
      data.annotations = data.annotations.filter((a, i) => !hit.has(i));
      return { data, count: hit.size };
    }
    let next = data.annotations.reduce((m, a) => isObj(a) && isNum(a.id) ? Math.max(m, a.id) : m, 0);
    data.annotations.forEach((a, i) => {
      if (!hit.has(i)) return;
      const im = sizes.get(a.image_id), s = shapeOf(a), b = a.bbox;
      if (code === 'ann-id') a.id = ++next;
      else if (code === 'box-missing' || code === 'box-mask') { if (!s || !s.box) return; a.bbox = s.box; }
      else if (code === 'box-normal') { a.bbox = [b[0] * im.width, b[1] * im.height, b[2] * im.width, b[3] * im.height].map(v => round(v)); if (!s) a.area = areaOf(a); }
      else if (code === 'box-corner') { a.bbox = [b[0], b[1], round(b[2] - b[0]), round(b[3] - b[1])]; if (!s) a.area = areaOf(a); }
      else if (code === 'box-outside') {
        const x0 = Math.min(im.width, Math.max(0, b[0])), y0 = Math.min(im.height, Math.max(0, b[1]));
        const x1 = Math.max(0, Math.min(im.width, b[0] + b[2])), y1 = Math.max(0, Math.min(im.height, b[1] + b[3]));
        a.bbox = [round(x0), round(y0), round(Math.max(0, x1 - x0)), round(Math.max(0, y1 - y0))];
        if (!s) a.area = areaOf(a);
      }
      else if (code === 'poly-bad') a.segmentation = a.segmentation.filter(goodPoly);
      else if (code === 'area-missing' || code === 'area-wrong') { const v = areaOf(a); if (v == null) return; a.area = v; }
      else if (code === 'crowd-missing') a.iscrowd = 0;
      count++;
    });
    return { data, count };
  }

  /* ---------- converting ---------- */

  // YOLO needs classes numbered from 0 with no gaps, so COCO ids are renumbered in id order.
  function classIndex(d) {
    const cats = list(d.categories).filter(c => isObj(c) && c.id != null).slice()
      .sort((a, b) => isNum(a.id) && isNum(b.id) ? a.id - b.id : String(a.id).localeCompare(String(b.id)));
    return { names: cats.map(c => String(c.name)), index: new Map(cats.map((c, i) => [c.id, i])) };
  }

  function perImage(d) {
    const by = new Map();
    list(d.annotations).forEach(a => { if (isObj(a)) { if (!by.has(a.image_id)) by.set(a.image_id, []); by.get(a.image_id).push(a); } });
    return by;
  }

  // Joins the parts of one object into a single outline at their nearest points.
  function joinPolygons(polys) {
    const parts = polys.map(p => { const o = []; for (let i = 0; i < p.length; i += 2) o.push([p[i], p[i + 1]]); return o; });
    let out = parts.shift();
    while (parts.length) {
      let best = null;
      parts.forEach((q, k) => out.forEach((a, i) => q.forEach((b, j) => {
        const dist = (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2;
        if (!best || dist < best.dist) best = { dist, k, i, j };
      })));
      const q = parts.splice(best.k, 1)[0];
      const turned = q.slice(best.j).concat(q.slice(0, best.j + 1));
      out = out.slice(0, best.i + 1).concat(turned, out.slice(best.i));
    }
    return out;
  }

  const yamlText = s => /^[A-Za-z][\w .-]*$/.test(s) && !/^(yes|no|true|false|null|on|off|y|n)$/i.test(s) && !/[ .]$/.test(s) ? s : JSON.stringify(s);
  const safePath = p => String(p).replace(/\\/g, '/').split('/').filter(s => s && s !== '.' && s !== '..').join('/');
  const unit = v => String(round(Math.min(1, Math.max(0, v)), 6));

  function toYolo(d, masks) {
    const { names, index } = classIndex(d), by = perImage(d), files = [];
    let written = 0, skipped = 0;
    list(d.images).forEach(im => {
      if (!isObj(im) || !(im.width > 0 && im.height > 0) || !im.file_name) { skipped += (by.get(im && im.id) || []).length; return; }
      const W = im.width, H = im.height, lines = [];
      (by.get(im.id) || []).forEach(a => {
        const c = index.get(a.category_id);
        if (c === undefined || a.iscrowd === 1) { skipped++; return; }
        if (masks) {
          let polys = polygonsOf(a);
          if (!polys.length && isRle(a.segmentation)) { try { polys = maskToPolygons(rleToMask(a.segmentation)); } catch (e) { polys = []; } }
          if (!polys.length) { skipped++; return; }
          lines.push(c + ' ' + joinPolygons(polys).map(p => unit(p[0] / W) + ' ' + unit(p[1] / H)).join(' '));
        } else {
          if (!goodBox(a.bbox)) { skipped++; return; }
          const x0 = Math.max(0, a.bbox[0]), y0 = Math.max(0, a.bbox[1]);
          const x1 = Math.min(W, a.bbox[0] + a.bbox[2]), y1 = Math.min(H, a.bbox[1] + a.bbox[3]);
          if (x1 <= x0 || y1 <= y0) { skipped++; return; }
          lines.push([c, unit((x0 + x1) / 2 / W), unit((y0 + y1) / 2 / H), unit((x1 - x0) / W), unit((y1 - y0) / H)].join(' '));
        }
        written++;
      });
      files.push({ name: 'labels/' + stem(safePath(im.file_name)) + '.txt', text: lines.join('\n') + (lines.length ? '\n' : '') });
    });
    const yaml = '# Put your images in images/, next to labels/.\npath: .\ntrain: images\nval: images\n\nnames:\n' + names.map((n, i) => '  ' + i + ': ' + yamlText(n)).join('\n') + '\n';
    files.push({ name: 'data.yaml', text: yaml }, { name: 'classes.txt', text: names.join('\n') + '\n' });
    return { files, written, skipped };
  }

  const xml = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));

  function toVoc(d) {
    const names = new Map(list(d.categories).filter(isObj).map(c => [c.id, c.name])), by = perImage(d), files = [];
    let written = 0, skipped = 0;
    list(d.images).filter(im => isObj(im) && im.file_name).forEach(im => {
      const objects = (by.get(im.id) || []).map(a => {
        if (!goodBox(a.bbox) || !names.has(a.category_id)) { skipped++; return ''; }
        written++;
        const [x, y, w, h] = a.bbox;
        return '  <object>\n    <name>' + xml(names.get(a.category_id)) + '</name>\n    <pose>Unspecified</pose>\n    <truncated>0</truncated>\n    <difficult>' + (a.iscrowd ? 1 : 0) +
          '</difficult>\n    <bndbox>\n      <xmin>' + Math.round(x) + '</xmin>\n      <ymin>' + Math.round(y) + '</ymin>\n      <xmax>' + Math.round(x + w) + '</xmax>\n      <ymax>' + Math.round(y + h) + '</ymax>\n    </bndbox>\n  </object>\n';
      }).join('');
      files.push({
        name: 'Annotations/' + stem(safePath(im.file_name)) + '.xml',
        text: '<annotation>\n  <filename>' + xml(baseName(im.file_name)) + '</filename>\n  <size>\n    <width>' + (im.width || 0) + '</width>\n    <height>' + (im.height || 0) + '</height>\n    <depth>3</depth>\n  </size>\n  <segmented>0</segmented>\n' + objects + '</annotation>\n',
      });
    });
    return { files, written, skipped };
  }

  function toCsv(d) {
    const names = new Map(list(d.categories).filter(isObj).map(c => [c.id, c.name])), images = new Map(list(d.images).filter(isObj).map(im => [im.id, im]));
    // A leading =, +, - or @ would run as a formula in a spreadsheet.
    const cell = v => { let s = String(v == null ? '' : v); if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    const rows = [['filename', 'width', 'height', 'class', 'xmin', 'ymin', 'xmax', 'ymax']];
    let skipped = 0;
    list(d.annotations).forEach(a => {
      const im = isObj(a) && images.get(a.image_id);
      if (!im || !goodBox(a.bbox)) { skipped++; return; }
      const [x, y, w, h] = a.bbox;
      rows.push([im.file_name, im.width, im.height, names.get(a.category_id), round(x), round(y), round(x + w), round(y + h)]);
    });
    return { text: rows.map(r => r.map(cell).join(',')).join('\r\n') + '\r\n', written: rows.length - 1, skipped };
  }

  // Class names from classes.txt, or from the names in a data.yaml.
  function readClasses(name, text) {
    if (!/\.ya?ml$/i.test(name)) return text.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    const clean = s => { s = s.trim(); const q = /^(["'])(.*)\1/.exec(s); return q ? q[2] : s.replace(/\s+#.*$/, ''); };
    const inline = /^names:\s*\[([\s\S]*?)\]/m.exec(text);
    if (inline) return (inline[1].match(/"[^"]*"|'[^']*'|[^,\n]+/g) || []).map(clean).filter(Boolean);
    const lines = text.split(/\r?\n/), from = lines.findIndex(l => /^names:\s*(#.*)?$/.test(l)), out = [];
    if (from < 0) return [];
    for (const l of lines.slice(from + 1)) {
      if (!l.trim() || /^\s*#/.test(l)) continue;
      const keyed = /^\s+["']?(\d+)["']?\s*:\s*(.+)$/.exec(l), dash = /^\s*-\s+(.+)$/.exec(l);
      if (keyed) out[+keyed[1]] = clean(keyed[2]); else if (dash) out.push(clean(dash[1])); else break;
    }
    return Array.from(out, (n, i) => n || 'class ' + i);
  }

  // labels: [{ name, text }], sizes: [{ name, w, h }]
  function fromYolo(labels, sizes, classes) {
    const byStem = new Map(labels.map(l => [stem(baseName(l.name)), l]));
    const d = { info: { description: 'Converted from YOLO with cocoformat.com' }, images: [], annotations: [], categories: [] };
    let top = classes.length - 1, bad = 0;
    sizes.forEach((s, i) => {
      const im = { id: i + 1, file_name: baseName(s.name), width: s.w, height: s.h };
      d.images.push(im);
      const label = byStem.get(stem(baseName(s.name)));
      if (!label) return;
      byStem.delete(stem(baseName(s.name)));
      label.text.split(/\r?\n/).forEach(line => {
        if (!line.trim()) return;
        const v = line.trim().split(/\s+/).map(Number), c = v[0];
        if (!v.every(isNum) || !Number.isInteger(c) || c < 0 || v.length < 5 || (v.length > 6 && v.length % 2 === 0)) { bad++; return; }
        top = Math.max(top, c);
        const a = { id: d.annotations.length + 1, image_id: im.id, category_id: c + 1, bbox: null, area: 0, segmentation: [], iscrowd: 0 };
        if (v.length <= 6) {
          a.bbox = [round((v[1] - v[3] / 2) * s.w), round((v[2] - v[4] / 2) * s.h), round(v[3] * s.w), round(v[4] * s.h)];
          a.area = round(a.bbox[2] * a.bbox[3]);
        } else {
          const p = v.slice(1).map((n, k) => round(n * (k % 2 ? s.h : s.w)));
          a.segmentation = [p]; a.bbox = polyBox([p]); a.area = round(polyArea(p));
        }
        d.annotations.push(a);
      });
    });
    for (let c = 0; c <= top; c++) d.categories.push({ id: c + 1, name: classes[c] || 'class ' + c, supercategory: '' });
    return { data: d, bad, unmatched: byStem.size };
  }

  /* ---------- ZIP (stored, no compression) ---------- */

  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc32 = b => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

  function zip(files, when = new Date()) {
    const enc = new TextEncoder(), body = [], central = [];
    const time = (when.getHours() << 11) | (when.getMinutes() << 5) | (when.getSeconds() >> 1);
    const date = ((when.getFullYear() - 1980) << 9) | ((when.getMonth() + 1) << 5) | when.getDate();
    let at = 0, cSize = 0;
    files.forEach(f => {
      const name = enc.encode(f.name), data = enc.encode(f.text), crc = crc32(data);
      const h = new DataView(new ArrayBuffer(30));
      [[0, 0x04034b50, 4], [4, 20, 2], [6, 0x0800, 2], [8, 0, 2], [10, time, 2], [12, date, 2], [14, crc, 4], [18, data.length, 4], [22, data.length, 4], [26, name.length, 2], [28, 0, 2]]
        .forEach(([o, v, n]) => n === 4 ? h.setUint32(o, v, true) : h.setUint16(o, v, true));
      const c = new DataView(new ArrayBuffer(46));
      [[0, 0x02014b50, 4], [4, 20, 2], [6, 20, 2], [8, 0x0800, 2], [10, 0, 2], [12, time, 2], [14, date, 2], [16, crc, 4], [20, data.length, 4], [24, data.length, 4], [28, name.length, 2], [42, at, 4]]
        .forEach(([o, v, n]) => n === 4 ? c.setUint32(o, v, true) : c.setUint16(o, v, true));
      body.push(new Uint8Array(h.buffer), name, data);
      central.push(new Uint8Array(c.buffer), name);
      at += 30 + name.length + data.length; cSize += 46 + name.length;
    });
    const e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true);
    e.setUint32(12, cSize, true); e.setUint32(16, at, true);
    const all = body.concat(central, [new Uint8Array(e.buffer)]);
    const out = new Uint8Array(all.reduce((n, p) => n + p.length, 0));
    let o = 0; all.forEach(p => { out.set(p, o); o += p.length; });
    return out;
  }

  root.Coco = {
    findSyntaxError, recordRanges, pretty, decodeCounts, encodeCounts, isRle, rleToMask, maskToRle, maskBox, maskToPolygons,
    polygonsOf, polyArea, polyBox, shapeOf, goodBox, validate, fix, classIndex, perImage, toYolo, toVoc, toCsv, readClasses, fromYolo, zip, crc32,
    round, baseName, stem, isObj, list,
  };
})(typeof window === 'undefined' ? globalThis : window);
