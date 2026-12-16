# sjur.me

Personal site, served by GitHub Pages from `main` (custom domain in `CNAME`).

- `index.html`: page and text. The header is a pre-rendered image (`assets/header-landscape.webp`, `assets/header-portrait.webp` for phones) with live fog on top (`veil.js`).
- Re-rendering the header: `tools/render.js` (three.js; eroded heightmap `assets/height.bin` from `tools/terrain.py`, Polyhaven CC0 rock/snow textures). Run `python3 tools/render_server.py 4561 <outdir>`, open `/tools/render.html?name=landscape&w=2560&h=1440` and `?name=portrait&w=1290&h=2796`, then convert the PNGs to WebP.
- `tools/colab_mountains.py`: experiment with Z-Image-Turbo photos as the header, not in use.
