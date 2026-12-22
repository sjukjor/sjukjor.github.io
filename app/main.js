// Ties it together: where the camera is, what is marked, and what happens when you go closer.
import { camera } from './camera.js';
import { STAGE, STREET } from './world.js';
import { agents, audience, me, talker, speaker, listeners, host, step, track, say, weight, ahead } from './life.js';

const $ = (s) => document.querySelector(s), root = document.documentElement;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), mix = (a, b, t) => a + (b - a) * t, ease = (t) => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const MARK = '#ffc21a', scene = $('#scene'), marks = $('#marks'), ink = marks.getContext('2d'), tags = $('#tags');
let cam = null;
try { cam = camera(scene, [1, .76, .1]); cam?.ready(); } catch (e) { console.error(e); cam = null; }
if (!cam) root.classList.remove('live'); else start();

function start() {
  /* ---- places the camera knows ---- */
  let W, H, narrow, low; const tall = {};                      // narrow: a phone upright; low: a phone on its side
  // on a phone the panel covers the lower half: fit so many metres between two heights on the screen
  const fit = (id, high, wide, top, bottom = 0) => { const b = H - (tall[id] || H / 2) - bottom, d = Math.max(high * H / Math.max(60, b - top), wide * H / W) / .64; return { dist: d, shift: [0, 1 - (top + b) / H] }; };
  const places = {
    home: () => narrow ? { target: [11, 0, -24], yaw: -.86, pitch: .5, ...fit('home', 70, 43, 0) } : low ? { target: [10, 0, -20], dist: 150, yaw: .2, pitch: .47, shift: [0, .3] } : { target: [10, 0, -9], dist: 146, yaw: .2, pitch: .47, shift: [0, .04] },
    livedeck: () => ({ target: [STAGE.x, 4.3, STAGE.z + 8], dist: 40, yaw: .4, pitch: .27, close: 1, ...narrow && { target: [STAGE.x, 5, STAGE.z + 2], yaw: .22, ...fit('livedeck', 15, 19.5, 64) } }),
    dictation: () => ({ target: [talker.x, 1.12, talker.z], dist: 6.4, yaw: .62, pitch: .17, close: 1, ...narrow && { ...fit('dictation', 2.1, 1, H < 640 ? 170 : 146), target: [talker.x, .92, talker.z] } }),
    translator: () => ({ target: [speaker.x + 2.1, 1.15, speaker.z], dist: 8, yaw: .26, pitch: .16, close: 1, ...narrow && { ...fit('translator', 1.5, 4.3, H < 640 ? 66 : 142, 112), target: [speaker.x + 1.75, 1.2, speaker.z] } }),
    follow: () => { const a = followed, tent = a.kind === 'person' && a.x > 41 && a.x < 79 && a.z > -8.4 && a.z < -2, s = { car: 11, van: 13, bus: 22, gull: 5, bike: 7 }[a.kind] || 6.5; return { target: [a.x, (a.y || 0) + (a.kind === 'gull' ? .1 : Math.min(a.h, 4) * .55), a.z], dist: s, yaw: tent ? -.25 : -.5, pitch: tent ? .07 : .26, close: 1, shift: [0, 0] }; },
  };
  const aside = (p) => p.shift || (narrow ? [0, .5] : [Math.min(480, Math.max(368, W * .33)) / W, 0]);
  let at = 'home', followed = null, from = null, t = 1, long = 2.2;
  const user = { yaw: 0, pitch: 0, zoom: 1, vy: 0, vp: 0 }, view = { target: [0, 0, 0], dist: 1, yaw: 0, pitch: 0, shift: [0, 0], blur: 0, fov: .5, glow: (a) => glow.get(a) || 0, crowd: 0, scan: [0, 0, 0, 0], fade: 0, time: 0 };
  const glow = new Map(), wave = { x: me.x, z: me.z, r: 0, on: !calm }; let first = !calm, seen = calm ? 1e3 : 0;

  const go = (place, agent, push = true) => {
    if (place === at && agent === followed) return;
    from = { target: [...view.target], dist: view.dist, yaw: view.yaw, pitch: view.pitch, shift: [...view.shift], blur: view.blur };
    at = place; followed = agent || null; user.yaw = user.pitch = user.vy = user.vp = 0; user.zoom = 1;
    const p = places[at](); long = clamp(1.5 + Math.abs(Math.log(p.dist / from.dist)) * .42, 1.5, 2.9); t = calm ? 1 : 0;
    document.body.dataset.at = at; hot = null; attention.length = 0;
    if (at !== 'home' && at !== 'follow') { const h = $(`#${at} h2`), here = at; const grab = (n) => setTimeout(() => { if (at !== here || document.activeElement === h) return; h.focus({ preventScroll: true }); if (n) grab(n - 1); }, 120); grab(12); $(`#${at}`).scrollTop = 0; }
    if (push) history.pushState(null, '', at === 'home' || at === 'follow' ? location.pathname + location.search : '#' + at);
    if (!calm && at !== 'home') Object.assign(wave, { x: p.target[0], z: p.target[2], r: 0, on: true, close: 1 });
    acts[at]?.();
  };

  const place = (dt) => {
    if (at === 'follow' && (followed.x < -100 || followed.x > 118)) go('home');   // it drove out of the harbour
    const p = places[at](), s = aside(p), fine = at === 'home' ? [.5, .32] : [9, .75];
    if (!drag) { user.yaw += user.vy * dt; user.pitch += user.vp * dt; const k = Math.exp(-dt * 4); user.vy *= k; user.vp *= k; }
    user.yaw = clamp(user.yaw, -fine[0], fine[0]);
    const pitch = clamp(p.pitch + user.pitch, at === 'home' ? .34 : .05, at === 'home' ? 1.05 : 1.2); user.pitch = pitch - p.pitch;
    const drift = calm ? 0 : Math.sin(view.time * .07) * (at === 'home' ? .05 : .09), to = { target: p.target, dist: p.dist * user.zoom, yaw: p.yaw + user.yaw + drift, pitch, shift: s, blur: p.close ? (at === 'livedeck' ? .35 : 1) : 0 };
    if (t < 1) {
      t = Math.min(1, t + dt / long); const near = to.dist < from.dist, e = ease(t), a = near ? ease(Math.min(1, t * 1.25)) : ease(Math.max(0, (t - .2) / .8));
      for (let i = 0; i < 3; i++) view.target[i] = mix(from.target[i], to.target[i], a);
      view.dist = Math.exp(mix(Math.log(from.dist), Math.log(to.dist), e)); view.yaw = mix(from.yaw, to.yaw, e); view.pitch = mix(from.pitch, to.pitch, e) + Math.sin(Math.PI * e) * (near ? .1 : .04);
      view.shift = [mix(from.shift[0], to.shift[0], e), mix(from.shift[1], to.shift[1], e)]; view.blur = mix(from.blur, to.blur, e * e);
    } else { view.target = [...to.target]; view.dist = to.dist; view.yaw = to.yaw; view.pitch = to.pitch; view.shift = to.shift; view.blur = to.blur; }
    const c = Math.cos(view.pitch), T = view.target; view.eye = [T[0] + view.dist * Math.sin(view.yaw) * c, Math.max(.35, T[1] + view.dist * Math.sin(view.pitch)), T[2] + view.dist * Math.cos(view.yaw) * c];
    view.fov = narrow ? .62 : .5; view.expose = mix(1.05, 1.5, clamp((Math.log(view.dist) - 2) / 3, 0, 1)); view.vp = cam.matrix(view);
  };
  const project = (x, y, z) => { const m = view.vp; if (!m) return null; const w = m[3] * x + m[7] * y + m[11] * z + m[15]; return w < .1 ? null : [((m[0] * x + m[4] * y + m[8] * z + m[12]) / w * .5 + .5) * W, (.5 - (m[1] * x + m[5] * y + m[9] * z + m[13]) / w * .5) * H]; };
  const box = (a) => {
    const y = a.y || 0;
    if (a.kind === 'person') { const lo = project(a.x, y, a.z), hi = project(a.x, y + (a.pose === 'sit' ? 1 : a.h + .06), a.z); if (!lo || !hi) return null; const h = lo[1] - hi[1], w = Math.max(h * .5, 6), cx = (lo[0] + hi[0]) / 2; return [cx - w / 2, hi[1] - h * .06, w, h * 1.14]; }
    const c = Math.cos(a.yaw), s = Math.sin(a.yaw); let b = [1e9, 1e9, -1e9, -1e9];
    for (const u of [-.5, .5]) for (const v of [-.5, .5]) for (const h of [0, 1]) { const q = project(a.x + u * a.len * c + v * a.wide * s, y + h * a.h, a.z - u * a.len * s + v * a.wide * c); if (!q) return null; b = [Math.min(b[0], q[0]), Math.min(b[1], q[1]), Math.max(b[2], q[0]), Math.max(b[3], q[1])]; }
    return [b[0] - 2, b[1] - 2, b[2] - b[0] + 4, b[3] - b[1] + 4];
  };

  /* ---- marks ---- */
  const corners = (b, k) => { const [x, y, w, h] = b; ink.moveTo(x, y + k); ink.lineTo(x, y); ink.lineTo(x + k, y); ink.moveTo(x + w - k, y); ink.lineTo(x + w, y); ink.lineTo(x + w, y + k); ink.moveTo(x + w, y + h - k); ink.lineTo(x + w, y + h); ink.lineTo(x + w - k, y + h); ink.moveTo(x + k, y + h); ink.lineTo(x, y + h); ink.lineTo(x, y + h - k); };
  const attention = []; let hot = null, lastPick = -9; const shown = new Map();
  const blocks = () => blocked; let blocked = [];
  const measure = () => { for (const p of document.querySelectorAll('.panel, .home')) tall[p.id || 'home'] = p.offsetHeight; blocked = [...document.querySelectorAll('.home > *, .index')].map((e) => e.getBoundingClientRect()).filter((r) => r.width).map((r) => [r.left - 14, r.top - 12, r.width + 28, r.height + 24]); };
  const over = (a, b) => a[0] < b[0] + b[2] && a[0] + a[2] > b[0] && a[1] < b[1] + b[3] && a[1] + a[3] > b[1];

  const wrap = (s, max) => { const out = ['']; for (const w of s.split(' ')) { const n = out.at(-1) + (out.at(-1) ? ' ' : '') + w; if (ink.measureText(n).width > max && out.at(-1)) out.push(w); else out[out.length - 1] = n; } return out; };
  const caption = (b, text, taken, strong) => {
    const size = narrow ? 13 : 13.5; ink.font = `${strong ? 500 : 400} ${size}px Geist, sans-serif`; const L = wrap(text, 190), w = Math.max(...L.map((l) => ink.measureText(l).width)) + 18, h = L.length * 18 + 11;
    const spots = [[b[0] + b[2] + 16, b[1] - h - 14], [b[0] - w - 16, b[1] - h - 14], [b[0] + b[2] + 16, b[1] + b[3] + 12], [b[0] - w - 16, b[1] + b[3] + 12]];
    for (const [i, [x, y]] of spots.entries()) {
      const r = [x, y, w, h]; if (x < 8 || y < 8 || x + w > W - 8 || y + h > H - 8 || taken.some((q) => over(r, q))) continue;
      taken.push([x - 6, y - 6, w + 12, h + 12]);
      const right = i % 2 === 0, up = i < 2, ax = right ? b[0] + b[2] : b[0], ay = up ? b[1] : b[1] + b[3], bx = right ? x : x + w, by = up ? y + h : y;
      ink.strokeStyle = 'rgba(255,255,255,.9)'; ink.lineWidth = 1; ink.beginPath(); ink.moveTo(ax, ay); ink.lineTo(bx, by); ink.stroke();
      ink.fillStyle = 'rgba(12,14,16,.86)'; ink.fillRect(x, y, w, h); ink.fillStyle = '#f5f6f7'; ink.textBaseline = 'middle'; L.forEach((l, k) => ink.fillText(l, x + 9, y + 15 + k * 18)); return true;
    }
    return false;
  };

  const projects = [['livedeck', 'LiveDeck', () => project(STAGE.x, STAGE.y + STAGE.h, STAGE.z)], ['dictation', 'Norwegian dictation', () => project(talker.x, talker.h + .1, talker.z)], ['translator', 'Live Translator', () => project(speaker.x + 1.2, 1.9, speaker.z)]].map(([id, name, spot]) => {
    const e = document.createElement('button'); e.type = 'button'; e.className = 'tag'; e.textContent = name; e.tabIndex = -1; e.onclick = () => go(id); e.onpointerenter = () => (hotTag = id); e.onpointerleave = () => (hotTag = null); tags.append(e); return { id, e, spot };
  });
  let hotTag = null;
  const parts = { dictation: [talker], translator: [speaker, ...listeners], livedeck: [host] };

  const draw = (dt) => {
    const D = marks.width / W; ink.setTransform(D, 0, 0, D, 0, 0); ink.clearRect(0, 0, W, H);
    const home = at === 'home', dim = home ? 1 : clamp(1 - t * 2.2, 0, 1) , taken = home ? [...blocks()] : [];
    if (at === 'follow' && t > .6) { const b = box(followed); if (b) { ink.strokeStyle = MARK; ink.lineWidth = 2; ink.beginPath(); corners([b[0] - 8, b[1] - 8, b[2] + 16, b[3] + 16], 18); ink.stroke(); } }
    // project labels
    for (const p of projects) {
      const q = p.spot(), on = home && t > .55 && q && dist2(p) < seen, w = p.e.offsetWidth, h = p.e.offsetHeight, inside = q && q[0] > 0 && q[0] < W && q[1] > 0, x = clamp(q ? q[0] + 22 : 0, 8, W - w - 8), y = clamp(q ? q[1] - h - 24 : 0, 8, H - h);
      p.e.classList.toggle('on', !!on); p.e.tabIndex = on ? 0 : -1; p.e.classList.toggle('hot', hotTag === p.id);
      if (!q) continue; p.e.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`;
      if (on) taken.push([x - 8, y - 8, w + 16, h + 16]); if (on && inside) { ink.strokeStyle = hotTag === p.id ? MARK : '#fff'; ink.lineWidth = 1.5; ink.beginPath(); ink.moveTo(q[0], q[1]); ink.lineTo(x, y + h); ink.stroke(); }
    }
    if (dim <= 0) return;
    ink.globalAlpha = dim;
    // the audience: one thin mark per head
    ink.lineWidth = 1; ink.strokeStyle = 'rgba(255,255,255,.36)'; ink.beginPath();
    for (const a of audience) if (Math.hypot(a.x - me.x, a.z - me.z) < seen) { const b = box(a); if (b) corners(b, Math.max(2, b[2] * .24)); } ink.stroke();
    // paths: where things have been, and where they are going
    for (const a of agents) {
      if (a.silent || !seenYet(a)) continue; const strong = a === hot || attention.some((q) => q.a === a) || a === talker;
      if (a.trail.length > 1 && a.kind !== 'gull') { ink.strokeStyle = strong ? 'rgba(255,255,255,.55)' : 'rgba(255,255,255,.2)'; ink.lineWidth = 1; ink.beginPath(); a.trail.forEach((p, i) => { const q = project(p[0], .04, p[1]); if (q) i ? ink.lineTo(...q) : ink.moveTo(...q); }); ink.stroke(); }
      const path = strong && ahead(a);
      if (path) { const pts = path.map((p) => project(p[0], .04, p[1])).filter(Boolean); if (pts.length > 1) { ink.strokeStyle = MARK; ink.lineWidth = 1.75; ink.beginPath(); pts.forEach((q, i) => i ? ink.lineTo(...q) : ink.moveTo(...q)); ink.stroke(); const e = pts.at(-1); ink.fillStyle = MARK; ink.beginPath(); ink.arc(e[0], e[1], 3, 0, 7); ink.fill(); } }
    }
    ink.strokeStyle = 'rgba(255,255,255,.85)'; ink.lineWidth = 1; ink.beginPath(); const boxes = [];
    for (const a of agents) { if (a.silent || a.project || !seenYet(a)) continue; const b = box(a); if (!b || b[0] > W || b[1] > H || b[0] + b[2] < 0 || b[1] + b[3] < 0) continue; boxes.push([a, b]); corners(b, clamp(b[2] * .22, 2.5, 9)); } ink.stroke();
    api.boxes = boxes;
    // my own box, with my name as its label
    const mb = box(me), h1 = $('h1').getBoundingClientRect();
    if (mb && home) { const b = [mb[0] - 5, mb[1] - 5, mb[2] + 10, mb[3] + 10]; ink.strokeStyle = MARK; ink.lineWidth = 2; ink.strokeRect(...b); ink.lineWidth = 1.5; const x = clamp(b[0] + b[2] / 2, h1.left + 6, h1.right - 6); ink.beginPath(); ink.moveTo(b[0] + b[2] / 2, b[1] + b[3]); ink.lineTo(x, h1.top - 6); ink.stroke(); taken.push([b[0] - 6, b[1] - 6, b[2] + 12, b[3] + 12]); }
    // a few things at a time get a full sentence
    if (home) {
      if (view.time - lastPick > .6 && seen > 60) { lastPick = view.time; choose(boxes); }
      if (hot) { const b = boxes.find((q) => q[0] === hot)?.[1]; if (b) { ink.strokeStyle = MARK; ink.lineWidth = 2; ink.beginPath(); corners([b[0] - 3, b[1] - 3, b[2] + 6, b[3] + 6], 10); ink.stroke(); caption(b, say(hot), taken, true); } }
      for (const q of attention) if (q.a !== hot) { const b = boxes.find((x) => x[0] === q.a)?.[1]; q.miss = b ? 0 : 9; if (!b) continue; ink.globalAlpha = dim * clamp((view.time - q.t) * 4, 0, 1); if (!caption(b, say(q.a), taken)) q.miss = 9; }
      ink.globalAlpha = 1;
    }
  };
  const dist2 = (p) => { const a = parts[p.id][0]; return Math.hypot(a.x - me.x, a.z - me.z); };
  const seenYet = (a) => Math.hypot(a.x - me.x, a.z - me.z) < seen;
  const choose = (boxes) => {
    const max = narrow ? 2 : W > 1300 ? 5 : 3;
    for (let i = attention.length - 1; i >= 0; i--) { const q = attention[i], age = view.time - q.t; if (q.miss || age > 7 || (age > 3.4 && weight(q.a) < 3)) { shown.set(q.a, view.time); attention.splice(i, 1); } }
    const pool = boxes.filter(([a, b]) => weight(a) > 0 && !attention.some((q) => q.a === a) && b[0] > 30 && b[0] + b[2] < W - 30 && b[1] > 40 && !blocks().some((r) => over(b, r)) && attention.every((q) => Math.hypot(q.a.x - a.x, q.a.z - a.z) > 13)).map(([a]) => [weight(a) - (shown.has(a) ? 3.2 * Math.exp((shown.get(a) - view.time) / 14) : 0) + Math.random() * .5, a]).sort((a, b) => b[0] - a[0]);
    if (attention.length < max && pool.length) attention.push({ a: pool[0][1], t: view.time, miss: 0 });
  };

  /* ---- what each project does when you are there ---- */
  const wait = (ms) => new Promise((r) => setTimeout(r, calm ? 0 : ms)); let turn = 0;
  // the demos carry on by themselves, unless the visitor leaves, picks something, or prefers less motion
  const then = async (mine, ms, f) => { if (calm) return; do await wait(ms); while (document.hidden && mine === turn); if (mine === turn) f(); };
  const bubble = (cls) => { const e = document.createElement('div'); e.className = 'speech ' + cls; tags.append(e); return e; };
  const talk = bubble(''), heard = listeners.map(() => bubble('heard')), said = bubble(''), hostSays = bubble('');
  const words = (s, cls = '') => s.split(' ').map((w) => `<span class="w ${cls}">${w} </span>`).join('');
  const reveal = async (e, mine, ms) => { view.voice = { dictation: talker, translator: speaker, livedeck: host }[at]; try { for (const w of e.querySelectorAll('.w')) { if (mine !== turn) return false; w.classList.add('said'); await wait(/[.,]/.test(w.textContent) ? ms * 2 : ms); } return mine === turn; } finally { if (mine === turn) view.voice = null; } };
  const hush = () => { for (const e of [talk, said, hostSays, ...heard]) e.classList.remove('on'); };
  const lines = [...document.querySelectorAll('#lines button')], tongues = [...document.querySelectorAll('#tongues button')];
  const TEXT = { no: 'God morgen, og velkommen til konferansen.', en: 'Good morning, and welcome to the conference.', 'zh-Hans': '早上好，欢迎参加本次会议。', lt: 'Labas rytas ir sveiki atvykę į konferenciją.' }, NAMES = { no: 'Norwegian', en: 'English', 'zh-Hans': 'Mandarin', lt: 'Lithuanian' };
  const acts = {
    home: () => { turn++; hush(); }, follow: () => { turn++; hush(); },
    async dictation() {
      const mine = ++turn; hush(); await wait(t < 1 ? 1900 : 150); if (mine !== turn) return;
      talk.lang = 'no'; talk.innerHTML = `<small>What it hears</small>${words('Send det til')}<span class="x">${words('Kari. Nei, sorry, til')}</span>${words('Per. Han har ansvaret nå.')}`; talk.classList.add('on');
      if (!await reveal(talk, mine, 210)) return; await wait(500); if (mine !== turn) return;
      for (const w of talk.querySelectorAll('.x .w')) w.classList.add('cut'); await wait(1300); if (mine !== turn) return;
      talk.innerHTML = '<small>What it types</small>Send det til Per. Han har ansvaret nå.'; then(mine, 5000, acts.dictation);
    },
    async livedeck() { const mine = ++turn; hush(); await wait(t < 1 ? 2100 : 0); if (mine === turn) lineUp(lines.findIndex((b) => b.ariaPressed === 'true')); },
    async translator() { const mine = ++turn; hush(); await wait(t < 1 ? 1900 : 0); if (mine === turn) speak(tongues.find((b) => b.ariaPressed === 'true').dataset.lang); },
  };
  $('#again').onclick = () => acts.dictation();
  const press = (list, b) => list.forEach((o) => o.setAttribute('aria-pressed', o === b));
  const lineUp = async (i, stay = 4500) => { const mine = ++turn; press(lines, lines[i]); hostSays.innerHTML = words(lines[i].textContent); hostSays.classList.add('on'); await reveal(hostSays, mine, 85); if (mine !== turn) return; slide(i); then(mine, stay, () => lineUp((i + 1) % lines.length)); };
  lines.forEach((b, i) => (b.onclick = () => lineUp(i, 8000)));
  const speak = async (lang, stay = 4500) => {
    const mine = ++turn, rest = Object.keys(TEXT).filter((k) => k !== lang); press(tongues, tongues.find((b) => b.dataset.lang === lang)); for (const h of heard) h.classList.remove('on');
    said.lang = lang; said.innerHTML = `<small>${NAMES[lang]}</small>` + (lang === 'zh-Hans' ? [...TEXT[lang]].map((c) => `<span class="w">${c}</span>`).join('') : words(TEXT[lang])); said.classList.add('on'); if (!await reveal(said, mine, lang === 'zh-Hans' ? 90 : 170)) return;
    for (const [i, h] of heard.entries()) { if (mine !== turn) return; h.lang = rest[i]; h.innerHTML = `<small>${NAMES[rest[i]]}</small>${TEXT[rest[i]]}`; h.classList.add('on'); await wait(260); }
    then(mine, stay, () => speak(tongues[(tongues.findIndex((b) => b.dataset.lang === lang) + 1) % tongues.length].dataset.lang));
  };
  tongues.forEach((b) => (b.onclick = () => speak(b.dataset.lang, 8000)));
  // hang a bubble over someone's head, kept inside the free part of the picture
  let hung = []; const strip = (e, i) => { e.style.transform = `translate(8px,${(H - tall.translator - (3 - i) * 36 - 2).toFixed(1)}px)`; };   // on a phone: one line per language
  const hang = (e, a, dx, dy, side = 0, below) => { if (!e.classList.contains('on')) return; const q = project(a.x, (a.y || 0) + a.h + .08, a.z), foot = below && project(a.x, a.y || 0, a.z); if (!q) return; if (foot) q[1] = foot[1] + e.offsetHeight; const w = e.offsetWidth, h = e.offsetHeight, l = narrow ? 8 : view.shift[0] * W + 16, x = clamp(q[0] + dx - (side ? w : 0), l, W - w - 8), top = clamp(q[1] - h + dy, narrow ? 70 : 12, H - h - (narrow ? tall[at] + 6 : 12)); let y = top; for (const r of hung) if (over(r, [x - 4, y - 5, w + 8, h + 10])) y = r[1] + r[3] + 6; hung.push([x, y, w, h]); e.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`; if (q[0] < l || y + h > q[1] && !foot) return; ink.globalAlpha = 1; ink.strokeStyle = '#fff'; ink.lineWidth = 1.5; ink.beginPath(); ink.moveTo(q[0], foot ? foot[1] + 4 : q[1] + 3); ink.lineTo(clamp(q[0], x + 1, x + w - 1), foot ? y + 1 : y + h - 1); ink.stroke(); };

  /* ---- the big screen ---- */
  const slides = $c(1024, 576), board = $c(1024, 576), sx = slides.getContext('2d'), bx = board.getContext('2d'); let slideT = 1;
  function $c(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
  const paintSlide = (g, i) => {
    g.save(); g.fillStyle = '#e9e9e9'; g.fillRect(0, 0, 1024, 576); g.scale(.64, .64); g.strokeStyle = g.fillStyle = '#141414'; g.lineWidth = 7; const P = (d) => new Path2D(d);
    if (i === 0) { g.stroke(P('M0 640H1600M0 664H1600')); g.stroke(P('M380 250V760M400 250V760M1200 250V760M1220 250V760')); g.stroke(P('M0 470Q210 420 390 256Q800 860 1210 256Q1390 420 1600 470')); g.lineWidth = 3; for (let x = 440; x < 1200; x += 40) { const u = (x - 390) / 820, y = (1 - u) * (1 - u) * 256 + 2 * u * (1 - u) * 860 + u * u * 256; g.stroke(P(`M${x} ${y}V640`)); } g.stroke(P('M0 790H290M470 790H760M840 800H1130M1290 790H1600M140 830H560M700 846H1010M1120 836H1480')); g.font = '500 84px Geist, sans-serif'; g.fillText('1998', 90, 150); }
    if (i === 1) { g.font = '600 400px Geist, sans-serif'; g.letterSpacing = '-18px'; g.fillText('42%', 120, 470); g.letterSpacing = '0px'; g.font = '500 66px Geist, sans-serif'; g.fillText('ran more than half a year late', 136, 590); for (let k = 0; k < 50; k++) { g.globalAlpha = k < 21 ? 1 : .2; g.fillRect(136 + k * 26.6, 680, 18, 90); } g.globalAlpha = 1; }
    if (i === 2) { g.lineWidth = 4; g.stroke(P('M250 900C230 640 420 560 520 420S800 130 1010 230 1330 470 1390 900M350 900C340 700 500 610 600 480S820 240 980 320 1220 540 1270 900M460 900C460 760 590 680 680 560S850 370 950 420 1110 640 1140 900M580 900C590 810 680 760 750 660S870 510 920 540 1000 740 1010 900')); g.lineCap = 'round'; g.lineWidth = 20; g.stroke(P('M-20 610C240 520 420 760 700 700S1160 500 1620 640')); g.fill(P('M846 672c-46-62-70-98-70-134a70 70 0 1 1 140 0c0 36-24 72-70 134Zm0-108a27 27 0 1 0 0-54 27 27 0 0 0 0 54Z')); }
    g.restore();
  };
  const slide = (i) => { paintSlide(sx, i); slideT = calm ? 1 : 0; if (calm) { bx.drawImage(slides, 0, 0); cam.screen(board); } };
  document.fonts.load('600 40px Geist').finally(() => { paintSlide(bx, 0); paintSlide(sx, 0); cam.screen(board); measure(); });

  /* ---- hands on the camera ---- */
  let drag = null; const touches = new Map(); let pinch = 0, moved = 0;
  // the closest thing to the pointer: a stranger, a person from a project, me, or the big screen
  const big = { project: 'livedeck' }, own = [me, talker, speaker, ...listeners];
  const screenBox = () => { const a = project(STAGE.x - STAGE.w / 2, STAGE.y + STAGE.h, STAGE.z), b = project(STAGE.x + STAGE.w / 2, 0, STAGE.z + 26); return a && b && [a[0], a[1], b[0] - a[0], b[1] - a[1]]; };
  const enter = (a) => !a.project || a === me ? go('follow', a) : go(a.project);
  const under = (x, y) => { let best = null, d = 26; for (const [a, b] of [...own.map((a) => [a, box(a)]), ...api.boxes || [], [big, screenBox()]]) { if (!b || a.x < -96 || a.x > 114) continue; const dx = Math.max(b[0] - x, 0, x - b[0] - b[2]), dy = Math.max(b[1] - y, 0, y - b[1] - b[3]), q = Math.hypot(dx, dy); if (q < d) { d = q; best = a; } } return best; };
  scene.addEventListener('pointerdown', (e) => { scene.setPointerCapture(e.pointerId); touches.set(e.pointerId, [e.clientX, e.clientY]); if (touches.size === 1) { drag = [e.clientX, e.clientY, performance.now()]; moved = 0; user.vy = user.vp = 0; } else pinch = gap(); });
  const gap = () => { const [a, b] = [...touches.values()]; return Math.hypot(a[0] - b[0], a[1] - b[1]); };
  scene.addEventListener('pointermove', (e) => {
    if (touches.has(e.pointerId)) touches.set(e.pointerId, [e.clientX, e.clientY]);
    if (touches.size === 2) { const g = gap(); zoom(pinch / g); pinch = g; moved = 99; return; }
    if (!drag) { if (at === 'home' && e.pointerType === 'mouse') { const a = under(e.clientX, e.clientY); hot = a && !a.project ? a : null; hotTag = a?.project && a !== me ? a.project : null; scene.classList.toggle('hit', !!a); } return; }
    const now = performance.now(), dx = e.clientX - drag[0], dy = e.clientY - drag[1], k = 3.4 / Math.min(W, 1100), dt = Math.max(.008, (now - drag[2]) / 1000); moved += Math.abs(dx) + Math.abs(dy);
    if (moved > 5) { scene.classList.add('hold'); user.yaw -= dx * k; user.pitch += dy * k * .7; user.vy = mix(user.vy, -dx * k / dt, .4); user.vp = mix(user.vp, dy * k * .7 / dt, .4); } drag = [e.clientX, e.clientY, now]; dirty = true;
  });
  const up = (e) => { if (!touches.delete(e.pointerId)) return; if (touches.size) return; scene.classList.remove('hold'); if (e.type === 'pointerup' && moved <= 5 && at === 'home') { const a = under(e.clientX, e.clientY); if (a) enter(a); } if (drag && performance.now() - drag[2] > 80) user.vy = user.vp = 0; drag = null; };
  scene.addEventListener('pointerup', up); scene.addEventListener('pointercancel', up); scene.addEventListener('pointerleave', () => { if (!drag) hot = hotTag = null; });
  // zoom out far enough from a project and you are back over the harbour
  const zoom = (k) => { if (t < .8) return; const z = user.zoom * k; dirty = true; if (at !== 'home' && z > 2.4) return go('home'); user.zoom = clamp(z, at === 'home' ? .55 : .62, at === 'home' ? 1.12 : 2.4); };
  addEventListener('wheel', (e) => { if (e.target.closest?.('.panel')) return; e.preventDefault(); zoom(Math.exp(clamp(e.deltaY, -60, 60) * .0022)); }, { passive: false });
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && at !== 'home') go('home'); });
  $('.back').onclick = () => go('home'); for (const b of document.querySelectorAll('[data-go]')) { b.onclick = () => go(b.dataset.go); b.onpointerenter = () => (hotTag = b.dataset.go); b.onpointerleave = () => (hotTag = null); }
  const fromHash = () => { const h = location.hash.slice(1); go(acts[h] && h !== 'follow' ? h : 'home', null, false); }; addEventListener('popstate', fromHash);

  /* ---- size and pace ---- */
  let scale = 1, dirty = true; const pace = { n: 0, sum: 0, base: 0 };
  const size = () => {
    W = innerWidth; H = innerHeight; narrow = W <= 760 && W < H * 1.1 || W / H <= 1; low = !narrow && H <= 520; const d = Math.min(devicePixelRatio || 1, 2), most = narrow ? 1.7e6 : 3.4e6, k = Math.min(1, Math.sqrt(most / (W * H * d * d))) * d * scale;
    cam.resize(Math.round(W * k), Math.round(H * k)); const m = Math.min(devicePixelRatio || 1, 2.5); marks.width = Math.round(W * m); marks.height = Math.round(H * m); measure(); dirty = true;
  };
  addEventListener('resize', size);
  // lower the resolution when frames are late, but put it back if that did not help (a 30 Hz screen, say)
  const watch = (gap) => {
    if (gap > .2 || view.time < 1.5) return; pace.sum += gap; if (++pace.n < 50) return; const avg = pace.sum / pace.n; pace.n = pace.sum = 0;
    if (pace.base) { if (avg > pace.base * .88) { scale = pace.was; pace.stop = true; size(); } pace.base = 0; return; }
    if (avg > .0235 && scale > .5 && !pace.stop) { pace.base = avg; pace.was = scale; scale = Math.max(.5, scale * clamp(Math.sqrt(.0155 / avg), .6, .85)); size(); }
  };

  let last = 0, trackT = 0; const api = window.harbour = { cam, view, user, agents, go, pace, boxes: [], me, get at() { return at; }, get t() { return t; }, get scale() { return scale; } };
  const frame = (now) => {
    requestAnimationFrame(frame); if (document.hidden || api.held) { last = 0; return; }
    const raw = last ? (now - last) / 1000 : 0; last = now; const dt = Math.min(.05, raw);
    if (calm && !dirty && !drag && Math.abs(user.vy) + Math.abs(user.vp) < .01 && !hush.busy && now - calmT > 900) { if (now - calmT < 1e9) { calmT = now; } else return; }
    dirty = false; watch(raw); tick(dt);
  };
  const tick = (dt) => {
    view.time += dt; if (!calm) { step(dt); if ((trackT += dt) > .22) { trackT = 0; track(); } }
    if (first) { seen += dt * mix(20, 90, clamp(seen / 90, 0, 1)); if (seen > 260) { first = false; seen = 1e3; } Object.assign(wave, { x: me.x, z: me.z, r: seen, close: 0 }); view.scan = [wave.x, wave.z, seen, clamp((230 - seen) / 60, 0, 1)]; }
    else if (wave.on) { wave.r += dt * (3 + wave.r * 1.1); const m = at === 'livedeck' ? 70 : 22; view.scan = [wave.x, wave.z, wave.r, clamp((m - wave.r) / m * 1.4, 0, 1) * (at === 'livedeck' ? .7 : .3)]; if (wave.r > m) { wave.on = false; view.scan = [0, 0, 0, 0]; } }
    view.fade = Math.min(1, view.fade + (calm ? 1 : dt / .9));
    for (const [id, list] of Object.entries(parts)) { const on = at === 'home' ? (hotTag === id ? 1 : id === 'livedeck' ? 0 : .75) : 0; for (const a of list) glow.set(a, mix(glow.get(a) || 0, on * (dist2({ id }) < seen ? 1 : 0), Math.min(1, dt * 7))); }
    glow.set(me, at === 'home' ? 1 : 0); view.crowd = mix(view.crowd, hotTag === 'livedeck' ? .8 : 0, Math.min(1, dt * 7));
    if (slideT < 1) { slideT = Math.min(1, slideT + dt / .45); bx.globalAlpha = Math.min(1, slideT * .5 + .1); if (slideT === 1) bx.globalAlpha = 1; bx.drawImage(slides, 0, 0); bx.globalAlpha = 1; cam.screen(board); }
    place(dt); cam.draw(view); draw(dt);
    hung = []; if (at !== 'home') { if (at === 'dictation') hang(talk, talker, 26, -34); if (narrow && H < 640) hostSays.classList.remove('on'); if (at === 'livedeck') hang(hostSays, host, -40, 34, 0, true); if (at === 'translator') { if (H < 640 && narrow) said.classList.remove('on'); hang(said, speaker, 40, narrow ? -20 : -96, 1); heard.forEach((h, i) => narrow ? strip(h, i) : hang(h, listeners[i], [-4, -4, -4][i], [-196, -106, -16][i])); } if (at === 'follow') { const s = say(followed); if (box.last !== s) $('.follow').textContent = box.last = s; } }
  };
  let calmT = 0;
  api.run = (s) => { for (let i = 0; i < s * 30; i++) tick(1 / 30); };   // for tests: run without waiting for the screen
  if (calm) for (let i = 0; i < 600; i++) { step(.033); if (i % 8 === 0) track(); }
  size(); fromHash(); if (at !== 'home') { t = 1; first = false; seen = 1e3; } requestAnimationFrame(frame); performance.mark('harbour');
  // real people come after the first picture
  cam.people.onload = () => (dirty = true); api.people = new Promise((r) => setTimeout(r, 60)).then(cam.load).catch((e) => console.warn('Simpler figures:', e));
}
