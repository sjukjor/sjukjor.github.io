# sjur.me

Personal site, served by GitHub Pages from `main` (custom domain in `CNAME`). No build step, no external requests.

Local preview: `python3 tools/dev_server.py 4560 .` (no caching).

## Files

- `index.html`: text and styles.
- `app/world.js`: the harbour as geometry, built in code when the page loads. No model files or photos.
- `app/life.js`: who is there and what they do. Cars keep their distance and stop for people, and the captions say what the simulation will do next.
- `app/camera.js`: the WebGL2 renderer, without libraries: shadows, wet ground, water, depth of field. People close to the camera are ray-marched instead of made of polygons.
- `app/main.js`: camera flights, marks and captions, the three project demos, and input. Add a place in `places`, its behaviour in `acts` and its text as a `.panel` in `index.html`.
- `assets/geist*.woff2`: Geist (SIL Open Font License), cut with fontTools to the characters the page uses. New characters need a new cut.
- `assets/harbour.webp`: still picture for browsers without WebGL2 or JavaScript. `assets/share.jpg`: preview for shared links. Both are screenshots of the page, so retake them when the scene changes.

Links: `#livedeck`, `#dictation` and `#translator` open a project directly.

The page lowers its resolution when frames are late, pauses in hidden tabs and stands still with reduced motion.

For testing, `harbour` in the console has `go(place)`, `run(seconds)`, `held` (stops the clock) and `cam.info()`. Use `run` in a hidden window, where the browser stops animation.

## Not in use

- Photo version (live until this one is published): `veil.js`, `assets/header-*`, graded with `tools/grade_photo.py`. The photo is "mountain with fogs" by Paul Pastourmatzis on Unsplash (https://unsplash.com/photos/r0J9sGBWFOc, Unsplash License).
- AI version: `tools/colab_mountains.py`.
- 3D version: `tools/render.js` (three.js; heightmap `assets/height.bin` from `tools/terrain.py`, Polyhaven CC0 textures). Run `python3 tools/render_server.py 4561 <outdir>` and open `/tools/render.html?name=landscape&w=2560&h=1440` or `?name=portrait&w=1290&h=2796`.
