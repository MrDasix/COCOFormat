# Writes yolo-format/index.html, coco-classes/index.html, robots.txt and sitemap.xml.
$root = Split-Path $PSScriptRoot -Parent
$utf8 = New-Object Text.UTF8Encoding $false

function New-Page($slug, $title, $desc, $toc, $body, $script) {
  $cur = @{ 'yolo-format' = ''; 'coco-classes' = '' }; $cur[$slug] = ' aria-current="page"'
  $brand = [regex]::Match([IO.File]::ReadAllText("$root\index.html"), '(?s)<a class="brand".*?</a>').Value.Replace('href="./"', 'href="../"')
  $links = ($toc.GetEnumerator() | ForEach-Object { "<a href=`"#$($_.Key)`">$($_.Value)</a>" }) -join ''
  $html = @"
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>$title</title>
<meta name="description" content="$desc">
<link rel="canonical" href="https://cocoformat.com/$slug/">
<link rel="icon" href="../favicon.svg" type="image/svg+xml">
<meta property="og:type" content="article">
<meta property="og:site_name" content="COCO Format">
<meta property="og:url" content="https://cocoformat.com/$slug/">
<meta property="og:title" content="$title">
<meta property="og:description" content="$desc">
<meta property="og:image" content="https://cocoformat.com/og.png">
<meta name="twitter:card" content="summary_large_image">
<link rel="preload" href="../fonts/figtree.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="../style.css">
</head>
<body class="guide">
<a class="skip" href="#main">Skip to the content</a>
<header class="bar">$brand<nav aria-label="Main"><a href="../">Editor</a><a href="../yolo-format/"$($cur['yolo-format'])>YOLO format</a><a href="../coco-classes/"$($cur['coco-classes'])>COCO classes</a><a href="https://github.com/MrDasix/COCOFormat">GitHub</a></nav></header>
<div class="doc">
<nav class="toc" aria-label="On this page">$links</nav>
<main id="main"><article>
$body
</article></main>
</div>
<footer class="end"><div><p>Not connected to the COCO Consortium.</p><a href="../">Editor</a><a href="https://github.com/MrDasix/COCOFormat">GitHub</a></div></footer>
$script
</body>
</html>
"@
  New-Item -ItemType Directory -Force "$root\$slug" | Out-Null
  [IO.File]::WriteAllText("$root\$slug\index.html", ($html -replace "`r`n", "`n"), $utf8)
}

# ---------- YOLO ----------
$toc = [ordered]@{ line = 'One line per object'; convert = 'Convert one box'; folders = 'Folders and data.yaml'; tasks = 'Masks, poses, tilted boxes'; python = 'COCO to YOLO in Python'; wrong = 'When labels look wrong' }
$body = @'
<h1>YOLO annotation format</h1>
<p class="lead">What is inside a YOLO label file, how the folders fit together, and how to get there from COCO.</p>

<h2 id="line">One line per object</h2>
<p>Every image has a text file with the same name: <code>barn.jpg</code> goes with <code>barn.txt</code>. Each line is one object, with five values split by spaces.</p>
<pre tabindex="0" aria-label="Example YOLO label file"><mark>class  x_center  y_center  width     height</mark>
<q>18</q>     <s>0.252414</s>  <s>0.376344</s>  <s>0.501609</s>  <s>0.636563</s>
<q>0</q>      <s>0.504773</s>  <s>0.532583</s>  <s>0.793828</s>  <s>0.907875</s></pre>
<figure><svg viewBox="0 0 640 400" role="img" aria-label="A photo of a sheep with a box around it. Dashed lines show that the middle of the box is at 0.252 across and 0.376 down.">
  <image href="../samples/000000458755.jpg" width="640" height="480"/>
  <g stroke="#fff" stroke-width="2" stroke-dasharray="6 5"><path d="M161.500 0V180.600M0 180.600H161.500"/></g>
  <rect x="1.500" y="27.900" width="321" height="305.500" fill="#ff9f1a22" stroke="#ffb21a" stroke-width="2.500"/>
  <circle cx="161.500" cy="180.600" r="6" fill="#ffb21a" stroke="#161615" stroke-width="2"/>
  <g font-family="Figtree,sans-serif" font-weight="600" font-size="14"><g fill="#161615"><rect x="169" y="4" width="66" height="22" rx="4"/><rect x="8" y="188" width="66" height="22" rx="4"/></g><g fill="#fff" text-anchor="middle"><text x="202" y="20">x 0.252</text><text x="41" y="204">y 0.376</text></g></g>
</svg><figcaption>The first line above. Photo from the COCO dataset, <a href="https://www.flickr.com/photo.gne?id=5878453277">on Flickr</a>, <a href="https://creativecommons.org/licenses/by-nc-sa/2.0/">CC BY-NC-SA 2.0</a>. Cropped and labelled here.</figcaption></figure>
<p style="margin-top:22px">The class is a number that starts at 0. The other four are shares of the image, from 0 to 1, so they stay right when the image is resized. The point is the centre of the box, not its corner.</p>
<p>An image with nothing in it can have an empty file, or no file.</p>

<h2 id="convert">Convert one box</h2>
<p>Type the image size, then a box in any of the three formats. The others follow. For whole datasets, use the <a href="../">editor</a>.</p>
<form id="calc" class="calc">
  <div><label for="size">Image width, height</label><input id="size" class="in" value="640, 480" inputmode="decimal"><small>Pixels</small></div>
  <div><label for="yolo">YOLO</label><input id="yolo" class="in" value="0.252414 0.376344 0.501609 0.636563" inputmode="decimal"><small>Centre x, centre y, width, height, from 0 to 1</small></div>
  <div><label for="coco">COCO</label><input id="coco" class="in" value="1.03, 27.87, 321.03, 305.55" inputmode="decimal"><small>Left, top, width, height in pixels</small></div>
  <div><label for="voc">Pascal VOC</label><input id="voc" class="in" value="1.03, 27.87, 322.06, 333.42" inputmode="decimal"><small>Left, top, right, bottom in pixels</small></div>
</form>
<p id="calcNote" role="status" style="margin-top:14px;color:var(--bad);min-height:1.65em"></p>

<h2 id="folders" style="margin-top:36px">Folders and data.yaml</h2>
<p>Images and labels live in two matching trees. The trainer finds a label by swapping <code>images</code> for <code>labels</code> in the path.</p>
<pre tabindex="0" aria-label="YOLO folder layout">dataset/
  data.yaml
  images/
    train/barn.jpg
    val/field.jpg
  labels/
    train/barn.txt
    val/field.txt</pre>
<p style="margin-top:22px"><code>data.yaml</code> says where the images are and what each class number means.</p>
<pre tabindex="0" aria-label="Example data.yaml"><u>path</u>: dataset
<u>train</u>: images/train
<u>val</u>: images/val
<u>names</u>:
  <q>0</q>: person
  <q>1</q>: sheep</pre>
<p style="margin-top:22px">If the order of the names changes, every label changes its meaning. Keep this file with the labels.</p>

<h2 id="tasks">Masks, poses and tilted boxes</h2>
<p>Newer YOLO versions use the same files with longer lines. All positions are still shares of the image.</p>
<div class="scroll"><table>
  <tr><th scope="col">Task</th><th scope="col">What a line holds</th></tr>
  <tr><td>Detection</td><td><code>class x_center y_center width height</code></td></tr>
  <tr><td>Segmentation</td><td><code>class x1 y1 x2 y2 x3 y3 …</code><br>One polygon, at least three points</td></tr>
  <tr><td>Pose</td><td><code>class x_center y_center width height px1 py1 v1 px2 py2 v2 …</code></td></tr>
  <tr><td>Tilted boxes</td><td><code>class x1 y1 x2 y2 x3 y3 x4 y4</code><br>The four corners</td></tr>
</table></div>
<p style="margin-top:22px">A YOLO mask is a single polygon. When a COCO object has several pieces, a converter has to join them with a thin line. Holes and crowds cannot be stored.</p>

<h2 id="python">COCO to YOLO in Python</h2>
<p>This converts the boxes and needs no extra packages. To skip the code, open your file in the <a href="../">editor</a> and choose Export.</p>
<pre tabindex="0" aria-label="Python script">import json
from collections import defaultdict
from pathlib import Path

coco = json.load(open("annotations.json"))
images = {i["id"]: i for i in coco["images"]}
ids = sorted(c["id"] for c in coco["categories"])
index = {cid: n for n, cid in enumerate(ids)}

lines = defaultdict(list)
for a in coco["annotations"]:
    if a.get("iscrowd"):
        continue
    im = images[a["image_id"]]
    W, H = im["width"], im["height"]
    x, y, w, h = a["bbox"]
    lines[im["file_name"]].append(
        f'{index[a["category_id"]]} '
        f"{(x + w / 2) / W:.6f} {(y + h / 2) / H:.6f} "
        f"{w / W:.6f} {h / H:.6f}")

out = Path("labels")
out.mkdir(exist_ok=True)
for name, rows in lines.items():
    label = out / (Path(name).stem + ".txt")
    label.write_text("\n".join(rows) + "\n")</pre>
<p style="margin-top:22px">COCO class IDs can have gaps, so the script sorts them and counts again from 0. That is why a sheep is 20 in COCO and 18 in YOLO. The <a href="../coco-classes/">class list</a> has both numbers.</p>

<h2 id="wrong">When labels look wrong</h2>
<h3>Boxes are shifted</h3><p>The corner was used as the centre, or the other way round. Add half the width and height to the COCO corner to get the YOLO centre.</p>
<h3>Values are larger than 1</h3><p>They are still in pixels. Divide x and width by the image width, and y and height by the image height.</p>
<h3>Objects have the wrong names</h3><p>Classes were counted from 1, or COCO IDs were copied as they are. YOLO needs 0, 1, 2 with no gaps, in the order of data.yaml.</p>
<h3>Training finds no labels</h3><p>Check that the folders are called images and labels, and that each .txt has the same name as its image.</p>
'@
$script = @'
<script>
{
  const $ = id => document.getElementById(id), r = (v, d) => String(+v.toFixed(d));
  const nums = (id, n) => { const v = ($(id).value.match(/-?\d*\.?\d+(?:e-?\d+)?/gi) || []).map(Number); return v.length === n ? v : null; };
  let last = 'coco';
  const run = () => {
    const s = nums('size', 2), v = nums(last, 4), note = $('calcNote');
    if (!s || !(s[0] > 0 && s[1] > 0)) return note.textContent = 'The image size needs two numbers above 0.';
    if (!v) return note.textContent = 'A box needs four numbers.';
    const [W, H] = s, [a, b, c, d] = v;
    const box = last === 'coco' ? v : last === 'voc' ? [a, b, c - a, d - b] : [(a - c / 2) * W, (b - d / 2) * H, c * W, d * H], [x, y, w, h] = box;
    if (last !== 'coco') $('coco').value = box.map(n => r(n, 2)).join(', ');
    if (last !== 'voc') $('voc').value = [x, y, x + w, y + h].map(n => r(n, 2)).join(', ');
    if (last !== 'yolo') $('yolo').value = [(x + w / 2) / W, (y + h / 2) / H, w / W, h / H].map(n => n.toFixed(6)).join(' ');
    note.textContent = w <= 0 || h <= 0 ? 'This box has no size. Right and bottom must be larger than left and top.' : x < -.5 || y < -.5 || x + w > W + .5 || y + h > H + .5 ? 'This box goes past the edge of the image.' : '';
  };
  $('calc').oninput = e => { if (e.target.id !== 'size') last = e.target.id; run(); };
  $('calc').onsubmit = e => e.preventDefault();
}
</script>
'@
New-Page 'yolo-format' 'YOLO format explained, with a COCO converter' 'How YOLO label files work: class numbers, normalised boxes, data.yaml, masks and poses. Convert a box between YOLO, COCO and Pascal VOC on the page.' $toc $body $script

# ---------- classes ----------
$groups = [ordered]@{
  Person = '1 person'
  Vehicle = '2 bicycle,3 car,4 motorcycle,5 airplane,6 bus,7 train,8 truck,9 boat'
  Outdoor = '10 traffic light,11 fire hydrant,13 stop sign,14 parking meter,15 bench'
  Animal = '16 bird,17 cat,18 dog,19 horse,20 sheep,21 cow,22 elephant,23 bear,24 zebra,25 giraffe'
  Accessory = '27 backpack,28 umbrella,31 handbag,32 tie,33 suitcase'
  Sports = '34 frisbee,35 skis,36 snowboard,37 sports ball,38 kite,39 baseball bat,40 baseball glove,41 skateboard,42 surfboard,43 tennis racket'
  Kitchen = '44 bottle,46 wine glass,47 cup,48 fork,49 knife,50 spoon,51 bowl'
  Food = '52 banana,53 apple,54 sandwich,55 orange,56 broccoli,57 carrot,58 hot dog,59 pizza,60 donut,61 cake'
  Furniture = '62 chair,63 couch,64 potted plant,65 bed,67 dining table,70 toilet'
  Electronic = '72 tv,73 laptop,74 mouse,75 remote,76 keyboard,77 cell phone'
  Appliance = '78 microwave,79 oven,80 toaster,81 sink,82 refrigerator'
  Indoor = '84 book,85 clock,86 vase,87 scissors,88 teddy bear,89 hair drier,90 toothbrush'
}
$n = 0
$list = foreach ($g in $groups.Keys) {
  "<section><h3>$g</h3><ol>"
  foreach ($e in $groups[$g].Split(',')) { $id, $name = $e -split ' ', 2; "<li data-id=`"$id`"><code>$id</code><span>$name</span><small>$n</small></li>"; $n++ }
  '</ol></section>'
}
if ($n -ne 80) { throw "Expected 80 classes, got $n" }
$toc = [ordered]@{ list = 'All 80 classes'; gaps = 'Why the IDs have gaps'; own = 'Your own classes' }
$body = @"
<h1>COCO dataset classes</h1>
<p class="lead">All 80 object classes, with the ID used in COCO files and the number used by YOLO models.</p>
<h2 id="list" class="vh">All 80 classes</h2>
<div class="acts"><button class="btn main" type="button" data-copy="yaml">Copy for data.yaml</button><button class="btn" type="button" data-copy="python">Copy as Python list</button><button class="btn" type="button" data-copy="json">Copy as COCO JSON</button></div>
<div style="max-width:320px;margin-top:28px"><label class="vh" for="q">Find a class</label><input id="q" class="in" type="search" placeholder="Find a class or number"></div>
<p style="margin-top:14px;font-size:14px;color:var(--soft)">Left: COCO ID. Right: YOLO number, counted from 0 without gaps.</p>
<p id="none" role="status" hidden>No class matches that.</p>
<div class="groups" id="groups">
$($list -join "`n")
</div>
<h2 id="gaps">Why the IDs have gaps</h2>
<p>The COCO team planned 91 kinds of object. Eleven never made it into the released boxes, and their numbers were left empty instead of moving the rest: 12 street sign, 26 hat, 29 shoe, 30 eye glasses, 45 plate, 66 mirror, 68 window, 69 desk, 71 door, 83 blender and 91 hair brush.</p>
<p>So a dog is 18 in a COCO file, and 16 for a YOLO model trained on COCO. Some libraries use a list of 91 names and others use 80. If your model gives every object the name of its neighbour in the list, the two have been mixed up.</p>
<h2 id="own">Your own classes</h2>
<p>COCO format does not need COCO classes. Put any list in <code>categories</code>, with any IDs you like, as long as each one is used once. Starting at 1 with no gaps is the safest choice, because some training tools keep 0 for the background.</p>
<pre tabindex="0" aria-label="Example categories list"><u>"categories"</u>: [
  { <u>"id"</u>: <q>1</q>, <u>"name"</u>: <s>"scratch"</s>, <u>"supercategory"</u>: <s>"damage"</s> },
  { <u>"id"</u>: <q>2</q>, <u>"name"</u>: <s>"dent"</s>, <u>"supercategory"</u>: <s>"damage"</s> }
]</pre>
<div class="toast" id="toast" role="status" style="bottom:20px" hidden></div>
"@
$script = @'
<script>
{
  const all = [...document.querySelectorAll('#groups li')], q = document.getElementById('q'), t = document.getElementById('toast'); let timer;
  const say = m => { t.textContent = m; t.hidden = false; clearTimeout(timer); timer = setTimeout(() => t.hidden = true, 4000); };
  q.oninput = () => { const s = q.value.trim().toLowerCase(); let hits = 0;
    all.forEach(li => { li.hidden = s && !li.textContent.toLowerCase().includes(s); if (!li.hidden) hits++; });
    document.querySelectorAll('#groups section').forEach(g => { g.hidden = !g.querySelector('li:not([hidden])'); });
    document.getElementById('none').hidden = hits > 0; };
  const rows = all.map((li, i) => ({ i, id: +li.dataset.id, name: li.children[1].textContent, supercategory: li.closest('section').firstChild.textContent.toLowerCase() }));
  const make = {
    yaml: () => 'names:\n' + rows.map(r => '  ' + r.i + ': ' + r.name).join('\n') + '\n',
    python: () => 'COCO_CLASSES = ' + JSON.stringify(rows.map(r => r.name)).replace(/","/g, '", "') + '\n',
    json: () => JSON.stringify(rows.map(({ id, name, supercategory }) => ({ id, name, supercategory })), null, 2) + '\n',
  };
  document.querySelectorAll('[data-copy]').forEach(b => { b.onclick = async () => { try { await navigator.clipboard.writeText(make[b.dataset.copy]()); say('Copied 80 classes.'); } catch (e) { say('Your browser blocked copying.'); } }; });
}
</script>
'@
New-Page 'coco-classes' 'COCO classes: all 80 names with their IDs' 'The full list of 80 COCO dataset classes with COCO IDs and YOLO numbers, grouped by type. Copy them for data.yaml, Python or JSON.' $toc $body $script

# ---------- for search engines ----------
[IO.File]::WriteAllText("$root\robots.txt", "User-agent: *`nAllow: /`n`nSitemap: https://cocoformat.com/sitemap.xml`n", $utf8)
$day = (Get-Date).ToString('yyyy-MM-dd')
$urls = '', 'yolo-format/', 'coco-classes/' | ForEach-Object { "  <url><loc>https://cocoformat.com/$_</loc><lastmod>$day</lastmod></url>" }
[IO.File]::WriteAllText("$root\sitemap.xml", "<?xml version=`"1.0`" encoding=`"UTF-8`"?>`n<urlset xmlns=`"http://www.sitemaps.org/schemas/sitemap/0.9`">`n$($urls -join "`n")`n</urlset>`n", $utf8)
'Pages written.'
