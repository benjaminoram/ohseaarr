<img src="icons/logo.svg" alt="" width="96">

# OhSeaArr

Scan to searchable PDF: an installable web app that runs OCR and handwriting recognition in your browser.

## Run it

The app is made of ES modules and a service worker, so it must be served from `http://localhost` or over `https` (opening `index.html` straight from disk will not work).

1. In this folder run: `python3 -m http.server 8000`
2. Open <http://localhost:8000> in Chrome or Edge.
3. Use the *Install app* button (or the install icon in the address bar).

Or upload the whole folder to any static host over https.

The first run downloads the libraries and models; after that the app shell and libraries open offline and the models load from the browser cache. Settings are remembered in the browser. If you ticked "Remember the key on this device", your Claude API key is stored unencrypted in this browser: leave it off on a shared computer.

## Layout

| Path | Role |
| --- | --- |
| `index.html`, `css/app.css` | Page markup and styles (the view) |
| `js/app.js` | Wiring: form, file list and pipeline |
| `js/pipeline.js` | Processing one PDF; no DOM access |
| `js/ocr/` | Rendering, Tesseract, TrOCR / vision models, voting, ink-region detection |
| `js/pdf/` | Compression and the invisible text layer |
| `js/text/` | Dates, keyword summaries, local-LLM / Claude summaries |
| `js/ai/claude.js` | Anthropic API calls |
| `js/naming.js`, `js/settings.js`, `js/constants.js` | Name composition, saved settings, named constants |
| `js/ui/` | Cards, name tiles, check panel, layout |
| `js/pwa.js`, `sw.js` | Install prompt, offline caching (`npm run sw` regenerates its file list and cache version) |
| `test/` | Unit tests for the pure logic |

## Develop

```
npm install
npm test
npm run lint
```
