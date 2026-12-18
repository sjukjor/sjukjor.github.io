# sjur.me

Personal site, served by GitHub Pages from `main` (custom domain in `CNAME`).

- `index.html`: page and text. The header is a real photo, "mountain with fogs" by Paul Pastourmatzis on Unsplash (https://unsplash.com/photos/r0J9sGBWFOc, Unsplash License), graded grey with `tools/grade_photo.py <photo.jpg> assets`: `assets/header-landscape.webp`, plus `assets/header-portrait.webp` for phones (recut so the cliff edge climbs from lower left to upper right; the phone fog edge in `index.html` follows it at 126deg). AVIF copies are served first (needs ffmpeg with libsvtav1), WebP is the fallback. Live fog with a breeze on top (`veil.js`). Local preview: `python3 tools/dev_server.py 4560 .` (no caching). Earlier AI version: `tools/colab_mountains.py`.
- Earlier 3D version (not in use): `tools/render.js` (three.js; eroded heightmap `assets/height.bin` from `tools/terrain.py`, Polyhaven CC0 rock/snow textures). Run `python3 tools/render_server.py 4561 <outdir>`, open `/tools/render.html?name=landscape&w=2560&h=1440` and `?name=portrait&w=1290&h=2796`, then convert the PNGs to WebP.
