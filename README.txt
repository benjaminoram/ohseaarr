OhSeaArr: scan to searchable PDF (installable web app)

Run it from a local address (a service worker, and so installing and offline use, needs http://localhost or https):

  1. Unzip this folder.
  2. In the folder, run:   python3 -m http.server 8000
  3. Open http://localhost:8000 in Chrome or Edge.
  4. Use the Install app button (or the install icon in the address bar).

Or upload the whole folder to any static host over https and open it there.

First run downloads the libraries and models; after that the app shell and libraries open offline and the models load from the browser cache.
Settings are remembered in the browser. Opening index.html straight from disk still works, but cannot be installed or cached offline.
