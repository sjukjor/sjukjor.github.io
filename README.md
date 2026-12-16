# sjur.me

Personal site, served by GitHub Pages from `main` (custom domain in `CNAME`).

- `index.html`: page and text. The header is a photo-style image made with Z-Image-Turbo on Colab (`tools/colab_mountains.py`, prompt `diag`, seed 202), upscaled 4x with Real-ESRGAN and graded grey: `assets/header-landscape.webp`, plus `assets/header-portrait.webp` for phones (right part of the image, extra fog on top). Live fog on top (`veil.js`).
- Earlier 3D version (not in use): `tools/render.js` (three.js; eroded heightmap `assets/height.bin` from `tools/terrain.py`, Polyhaven CC0 rock/snow textures). Run `python3 tools/render_server.py 4561 <outdir>`, open `/tools/render.html?name=landscape&w=2560&h=1440` and `?name=portrait&w=1290&h=2796`, then convert the PNGs to WebP.
