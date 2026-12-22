# sjur.me

Personal site, served by GitHub Pages from `main` (custom domain in `CNAME`). No build step, no external requests.

Local preview: `python3 tools/dev_server.py 4560 .` (no caching).

## Files

- `index.html`: text and styles.
- `app/world.js`: the harbour as geometry, built in code when the page loads. No model files.
- `app/life.js`: who is there and what they do. Cars keep their distance and stop for people, and the captions say what the simulation will do next.
- `app/camera.js`: the WebGL2 renderer, without libraries: shadows, wet ground, water, depth of field. Up close it adds contact shadows, ambient occlusion, a mirrored picture of the street for the wet ground, and light from the shop windows. Those shaders are built after the first picture.
- `app/people.js`: rigged people for the close-ups: casting, motion, hands and feet, and a small glTF reader. Loaded after the first picture (about 2.9 MB, 2 MB on phones). Until then, if loading fails, or with data saver on, `camera.js` draws simpler ray-marched figures.
- `app/meshopt_decoder.mjs`: unpacks the models. From npm `meshoptimizer`, unchanged.
- `app/main.js`: camera flights, marks and captions, the three project demos, and input. Add a place in `places`, its behaviour in `acts` and its text as a `.panel` in `index.html`.
- `assets/geist*.woff2`: Geist (SIL Open Font License), cut with fontTools to the characters the page uses. New characters need a new cut.
- `assets/harbour.webp`: still picture for browsers without WebGL2 or JavaScript. `assets/share.jpg`: preview for shared links. Both are screenshots of the page, so retake them when the scene changes.

Links: `#livedeck`, `#dictation` and `#translator` open a project directly.

The page lowers its resolution when frames are late, pauses in hidden tabs and stands still with reduced motion.

For testing, `harbour` in the console has `go(place)`, `run(seconds)`, `held` (stops the clock) and `cam.info()`. Use `run` in a hidden window, where the browser stops animation.

## Models and light: sources and licences

- `assets/people/`: bodies, clothes and motion from the Microsoft Rocketbox avatar library (https://github.com/microsoft/Microsoft-Rocketbox), MIT licence, changed: fewer polygons, grey textures, shortened motion. Licence text in `assets/people/LICENSE.txt`. Made with `tools/people_export.py` (Blender) and `tools/people_pack.mjs` (gltf-transform). Files ending in `-s` are for phones.
- `app/meshopt_decoder.mjs`: meshoptimizer by Arseny Kapoulkine, MIT licence, text in `app/meshopt_decoder.LICENSE.txt`.
- `assets/sky.webp` and the numbers in `around()` in `app/camera.js`: made with `tools/sky_pack.py` from the HDR panorama `sunset` in npm `@pmndrs/assets`, CC0.

## Not in use

- Photo version (live until 22 December 2026, kept whole in the branch `backup-mountain-2026-12-22`): `veil.js`, `assets/header-*`, graded with `tools/grade_photo.py`. The photo is "mountain with fogs" by Paul Pastourmatzis on Unsplash (https://unsplash.com/photos/r0J9sGBWFOc, Unsplash License).
- AI version: `tools/colab_mountains.py`.
- 3D version: `tools/render.js` (three.js; heightmap `assets/height.bin` from `tools/terrain.py`, Polyhaven CC0 textures). Run `python3 tools/render_server.py 4561 <outdir>` and open `/tools/render.html?name=landscape&w=2560&h=1440` or `?name=portrait&w=1290&h=2796`.
