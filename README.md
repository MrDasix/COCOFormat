# COCO Format

The source of [cocoformat.com](https://cocoformat.com/), a viewer and editor for COCO annotation files that runs in the browser.

![The editor, with JSON on the left and a labelled photo on the right](og.png)

- See boxes, polygons, RLE masks and keypoints on the image
- Edit on the picture or in the JSON; each follows the other
- Find common mistakes, and fix many of them in one click
- Convert COCO to YOLO, Pascal VOC or CSV, and YOLO to COCO

Files you open are not uploaded.

## Files

| File | What it does |
| --- | --- |
| `index.html`, `style.css`, `app.js` | The page |
| `coco.js` | Reading, checking, fixing and converting. No page code, so it can be used elsewhere |
| `yolo-format/`, `coco-classes/` | Guides, written by `tools/build-pages.ps1` |
| `samples/` | The example dataset |
| `vendor/`, `fonts/` | CodeMirror, Figtree and JetBrains Mono |
| `tools/` | Tests and helpers. Not deployed |

There is no build step. Serve the folder with any web server, such as `python3 -m http.server`.

## Tests

Open `tools/test.html` and `tools/ui-test.html` through the web server. Each one lists its results on the page. On Windows, `tools/chrome.ps1 dom tools/test.html` runs them in headless Chrome.

## Deploying

A push to `main` copies the site to the server.

## Credits

- Sample labels: [COCO Consortium](https://cocodataset.org/#termsofuse), CC BY 4.0. Two mistakes were added on purpose.
- Sample photo 458755: [Flickr](https://www.flickr.com/photo.gne?id=5878453277), [CC BY-NC-SA 2.0](https://creativecommons.org/licenses/by-nc-sa/2.0/). Not for commercial use.
- Sample photo 242287: Flickr, through COCO, [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/).
- [CodeMirror 5](https://codemirror.net/5/), MIT. [Figtree](https://github.com/erikdkennedy/figtree) and [JetBrains Mono](https://github.com/JetBrains/JetBrainsMono), SIL Open Font License.
