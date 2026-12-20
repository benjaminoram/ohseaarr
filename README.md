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

## Speed

Pages are read in parallel. Several Tesseract workers (about one per two CPU cores, up to four) read the next pages while the handwriting models work on the current one, and Claude requests (up to three at a time) run in the background until the PDF is built.

The handwriting models run in background workers, so the page stays responsive. The service worker adds the headers that make the app *cross-origin isolated*, which lets one model worker use several CPU threads; the page reloads once on the first visit to pick this up (never while files are loaded). Where isolation is not available, such as Safari, the app runs a couple of single-threaded model workers instead. Ticking *Try WebGPU* moves the model work to the graphics card where the browser supports it.

## Layout

| Path | Role |
| --- | --- |
| `index.html`, `css/app.css` | Page markup and styles (the view) |
| `js/app.js` | Wiring: form, file list and pipeline |
| `js/pipeline.js` | Processing one PDF; no DOM access |
| `js/ocr/` | Rendering, Tesseract, TrOCR / vision models (run in `model-worker.js`), voting, ink-region detection |
| `js/pdf/` | Compression and the invisible text layer |
| `js/text/` | Dates, keyword summaries, local-LLM / Claude summaries |
| `js/ai/claude.js` | Anthropic API calls |
| `js/concurrency.js` | How many workers and threads to use; a small concurrency limiter |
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
