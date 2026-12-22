// People up close: rigged glTF bodies in real clothes, moved by recorded motion. Loaded after the first picture is up.
// Until then, and if anything fails, camera.js draws its own simpler figures.
import { agents, audience, me, talker, speaker, listeners, host } from './life.js';

const DIR = new URL('../assets/people/', import.meta.url).href;
/* ---- casting ---- */
const WOMEN = ['cardigan', 'wrap', 'boots'], ALL = ['jacket', 'cardigan', 'tweed', 'wrap', 'plaid', 'hoodie', 'vest', 'boots', 'bomber'], FEW = ALL.slice(0, 7);
const phone = Math.min(screen.width, screen.height) < 600, list = phone ? FEW : ALL, hash = (i) => { const x = Math.sin(i * 12.9898 + 4.1) * 43758.5453; return x - Math.floor(x); };
const fixed = new Map([[me, 'hoodie'], [talker, 'jacket'], [speaker, 'cardigan'], [listeners[0], 'tweed'], [listeners[1], 'wrap'], [listeners[2], 'plaid'], [host, 'vest']]);
[...agents, ...audience].forEach((p, i) => {
  if (p.kind !== 'person') return; const f = fixed.get(p); const pool = i < agents.length ? list.filter((n) => n !== 'tweed' && n !== 'cardigan') : list; p.who = f || pool[Math.floor(hash(i) * pool.length)]; p.woman = WOMEN.includes(p.who);
  p.tint = f ? 1 : .72 + hash(i + 500) * .7; p.off = hash(i + 900) * 20; p.pick = Math.floor(hash(i + 300) * 3); if (!f && p.woman && p.h > 1.78) p.h -= .1;
});

/* ---- small quaternion kit, on flat arrays ---- */
const qmul = (o, i, a, j, b, k) => { const ax = a[j], ay = a[j + 1], az = a[j + 2], aw = a[j + 3], bx = b[k], by = b[k + 1], bz = b[k + 2], bw = b[k + 3]; o[i] = aw * bx + ax * bw + ay * bz - az * by; o[i + 1] = aw * by - ax * bz + ay * bw + az * bx; o[i + 2] = aw * bz + ax * by - ay * bx + az * bw; o[i + 3] = aw * bw - ax * bx - ay * by - az * bz; };
const turn = (q, i, v) => { const x = q[i], y = q[i + 1], z = q[i + 2], w = q[i + 3], a = 2 * (y * v[2] - z * v[1]), b = 2 * (z * v[0] - x * v[2]), c = 2 * (x * v[1] - y * v[0]); return [v[0] + w * a + y * c - z * b, v[1] + w * b + z * a - x * c, v[2] + w * c + x * b - y * a]; };
const between = (a, b) => { const l = Math.hypot(...a) * Math.hypot(...b) || 1, q = [(a[1] * b[2] - a[2] * b[1]) / l, (a[2] * b[0] - a[0] * b[2]) / l, (a[0] * b[1] - a[1] * b[0]) / l, 1 + (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / l], n = Math.hypot(...q) || 1; return q.map((v) => v / n); };
const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), smooth = (t) => t * t * (3 - 2 * t), away = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

/* ---- glTF: just the parts these files use ---- */
const TYPE = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array }, SIZE = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
async function glb(url, dec) {
  const r = await fetch(url); if (!r.ok) throw Error(url + ' ' + r.status); const buf = await r.arrayBuffer(), h = new DataView(buf), n = h.getUint32(12, true), j = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, n))), bin = new Uint8Array(buf, 28 + n), views = [];
  const view = (i) => views[i] || (views[i] = (() => { const v = j.bufferViews[i], c = v.extensions?.EXT_meshopt_compression; if (!c) return bin.slice(v.byteOffset || 0, (v.byteOffset || 0) + v.byteLength); const o = new Uint8Array(c.count * c.byteStride); dec.decodeGltfBuffer(o, c.count, c.byteStride, bin.subarray(c.byteOffset || 0, (c.byteOffset || 0) + c.byteLength), c.mode, c.filter); return o; })());
  const read = (i) => {                                      // as plain numbers, unpacked
    const a = j.accessors[i], v = j.bufferViews[a.bufferView], T = TYPE[a.componentType], k = SIZE[a.type], d = view(a.bufferView), step = v.byteStride || k * T.BYTES_PER_ELEMENT, out = new Float32Array(a.count * k), m = a.normalized ? { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 }[a.componentType] : 1;
    for (let e = 0; e < a.count; e++) { const src = new T(d.buffer, d.byteOffset + (a.byteOffset || 0) + e * step, k); for (let c = 0; c < k; c++) out[e * k + c] = Math.max(-1e9, src[c] / m); } return out;
  };
  return { j, view, read };
}

/* ---- motion ---- */
const FPS = 15; let names, up, N, id; const moves = {};
function readMoves(f) {
  const idx = f.j.nodes.map((n) => names.indexOf(n.name));
  for (const a of f.j.animations) {
    const T = Math.max(...a.samplers.map((s) => f.j.accessors[s.input].max?.[0] ?? f.read(s.input).at(-1))), K = Math.max(1, Math.round(T * FPS)), rot = new Float32Array((K + 1) * N * 4), pos = new Float32Array((K + 1) * 3);
    for (const c of a.channels) {
      const s = a.samplers[c.sampler], t = f.read(s.input), v = f.read(s.output), b = idx[c.target.node], w = c.target.path === 'rotation' ? 4 : 3; let k = 0;
      for (let e = 0; e <= K; e++) { const x = e / K * T; while (k < t.length - 2 && x > t[k + 1]) k++; const u = t.length < 2 ? 0 : clamp((x - t[k]) / (t[k + 1] - t[k]), 0, 1), n = Math.min(k + 1, t.length - 1); let sg = 1; if (w === 4) { let d = 0; for (let q = 0; q < 4; q++) d += v[k * 4 + q] * v[n * 4 + q]; sg = d < 0 ? -1 : 1; } for (let q = 0; q < w; q++) (w === 4 ? rot : pos)[w === 4 ? (e * N + b) * 4 + q : e * 3 + q] = v[k * w + q] * (1 - u) + v[n * w + q] * u * sg; }
    }
    moves[a.name] = { T, K, rot, pos, stride: a.extras?.stride || 0 };
  }
}
const lq = [], lp = [], gp = [];                             // working memory: local turns, global turns, global places
let L, G, P; const hip = [0, 0, 0];
const blend = (m, at, w, from = 0, bones) => {               // mix a moment of a motion into the pose
  const x = ((at % 1) + 1) % 1 * m.K, e = Math.floor(x), u = x - e, a = e * N * 4, b = Math.min(e + 1, m.K) * N * 4;
  for (let i = from; i < N; i++) { if (bones && !bones[i]) continue; const o = i * 4; let d = 0, s = 0; for (let q = 0; q < 4; q++) { d += m.rot[a + o + q] * m.rot[b + o + q]; } d = d < 0 ? -1 : 1; for (let q = 0; q < 4; q++) tmp[q] = m.rot[a + o + q] * (1 - u) + m.rot[b + o + q] * u * d; for (let q = 0; q < 4; q++) s += tmp[q] * L[o + q]; s = w === 1 ? 1 : s < 0 ? -1 : 1; let l = 0; for (let q = 0; q < 4; q++) { L[o + q] = w === 1 ? tmp[q] : L[o + q] * (1 - w) + tmp[q] * w * s; l += L[o + q] ** 2; } l = Math.sqrt(l) || 1; for (let q = 0; q < 4; q++) L[o + q] /= l; }
  if (!bones) for (let q = 0; q < 3; q++) { const v = m.pos[e * 3 + q] * (1 - u) + m.pos[Math.min(e + 1, m.K) * 3 + q] * u; hip[q] = w === 1 ? v : hip[q] * (1 - w) + v * w; }
}, tmp = [0, 0, 0, 0];
const settle = (c, from = 0) => { for (let i = from; i < N; i++) { const p = up[i]; if (p < 0) { for (let q = 0; q < 4; q++) G[i * 4 + q] = L[i * 4 + q]; for (let q = 0; q < 3; q++) P[i * 3 + q] = hip[q] * c.leg; continue; } qmul(G, i * 4, G, p * 4, L, i * 4); const v = turn(G, p * 4, c.off[i]); for (let q = 0; q < 3; q++) P[i * 3 + q] = P[p * 3 + q] + v[q]; } };
const at = (i) => [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]];
const swing = (i, q) => { const o = new Float32Array(4), p = up[i] * 4, c = [-G[p], -G[p + 1], -G[p + 2], G[p + 3]]; qmul(o, 0, q, 0, G, i * 4); qmul(L, i * 4, c, 0, o, 0); };
// put the end of a limb where it has to be; the middle joint bends towards `pole`
const reach = (c, a, b, e, to, pole) => {
  const A = at(a), la = Math.hypot(...away(at(b), A)), lb = Math.hypot(...away(at(e), at(b))), v = away(to, A), d = clamp(Math.hypot(...v), .05, (la + lb) * .998), n = v.map((x) => x / Math.hypot(...v)), k = pole[0] * n[0] + pole[1] * n[1] + pole[2] * n[2], s = pole.map((x, i) => x - n[i] * k), sl = Math.hypot(...s) || 1, h = (la * la - lb * lb + d * d) / (2 * d), r = Math.sqrt(Math.max(0, la * la - h * h));
  const mid = n.map((x, i) => x * h + s[i] / sl * r); swing(a, between(away(at(b), A), mid)); settle(c, a); swing(b, between(away(at(e), at(b)), away(n.map((x, i) => A[i] + x * d), at(b)))); settle(c, b);
};
// turn a hand so that the fingers point along f and the palm faces n
const hold = (c, S, f, n) => {
  const h = id[S + ' Hand'], unit = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); }, x3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], base = (f, t) => { const a = unit(f), n = unit(x3(a, t)); return [a, x3(n, a), n]; };
  const s = S === 'R' ? 1 : -1, A = base(turn(G, h * 4, c.off[id[S + ' Finger2']]), turn(G, h * 4, c.off[id[S + ' Finger0']])), B0 = unit(f), Bn = unit(away(n, B0.map((v) => v * (n[0] * B0[0] + n[1] * B0[1] + n[2] * B0[2])))), side = s > 0 ? Bn : Bn.map((v) => -v), B = [B0, x3(side, B0), side];
  const q1 = between(A[0], B[0]), a2 = turn(q1, 0, A[2]), q2 = between(a2, B[2]), q = new Float32Array(4); qmul(q, 0, q2, 0, q1, 0); aim(c, h, q);
};
const aim = (c, i, q) => { swing(i, q); settle(c, i); };

const ROW = 128; let rows, upper, rightArm; const feet = [];
// one person's joints, written as one row of matrices
function write(p, row, time, voice) {
  const c = bodies[p.who], sex = p.woman ? 'f' : 'm', t = time + p.off, k = p.h / c.tall, clip = (n) => blend(moves[n], t / moves[n].T, 1);
  if (p.pose === 'sit' || p.pose === 'ride') clip('sit'); else if (p.pose === 'talk') clip(p.woman ? 'talk' : 'talk_m'); else clip((p.group || p.why ? 'listen_' : 'idle_') + sex);
  const go = p.pose === 'walk' || p.pose === 'phone' ? smooth(clamp(p.v / .9, 0, 1)) : 0, w = moves['walk_' + sex];
  if (go > .01) blend(w, (p.walked || 0) / (w.stride * c.leg * k) + p.off, go);
  if (p.pose === 'phone') { blend(moves.phone, t / moves.phone.T, 1, 0, rightArm); blend(moves.phone, t / moves.phone.T, .35, 0, upper); }
  settle(c);
  if (p.pose === 'phone') { const m = at(id.MJaw), a = Math.sin(time * 1.3) * .008; reach(c, id['R UpperArm'], id['R Forearm'], id['R Hand'], [m[0] + .235, m[1] - .15 + a, m[2] + .075], [-.35, -1, .5]); hold(c, 'R', [-.12, 1, -.32], [-1, .1, -.25]); }
  if (p === voice) { const o = Math.max(0, Math.sin(time * 17) * .6 + Math.sin(time * 9.3) * .5) * .11; aim(c, id.MJaw, [0, 0, -Math.sin(o), Math.cos(o)]); }
  if (p.pose === 'sit') {
    hip[1] = (.125 + .115) / k / c.leg; hip[0] = 0; settle(c); aim(c, id.Spine1, [0, 0, -Math.sin(.1), Math.cos(.1)]); const y = time * 7;   // on the edge of the quay, hands on the keys
    for (const s of [-1, 1]) { const S = s < 0 ? 'L' : 'R'; reach(c, id[S + ' UpperArm'], id[S + ' Forearm'], id[S + ' Hand'], [(.285 + Math.sin(y * (s > 0 ? 1 : 1.3)) * .004) / k, (.425 + Math.max(0, Math.sin(y * (s > 0 ? 1.1 : .9))) * .008) / k, s * .085 / k], [-.6, -.5, s * .9]); hold(c, S, [1, -.12, -s * .25], [0, -1, 0]); }
    aim(c, id.Head, [0, 0, -Math.sin(.13), Math.cos(.13)]);
  }
  if (p.pose === 'ride') {
    hip[0] = -.2 / k / c.leg; hip[1] = .97 / k / c.leg; settle(c); aim(c, id.Spine, [0, 0, -Math.sin(.2), Math.cos(.2)]); aim(c, id.Head, [0, 0, Math.sin(.16), Math.cos(.16)]);
    for (const s of [-1, 1]) { const S = s < 0 ? 'L' : 'R', a = -(p.phase * .9 + (s > 0 ? Math.PI : 0)); reach(c, id[S + ' UpperArm'], id[S + ' Forearm'], id[S + ' Hand'], [.31 / k, 1.03 / k, s * .24 / k], [-.6, -.5, s * .5]); reach(c, id[S + ' Thigh'], id[S + ' Calf'], id[S + ' Foot'], [(-.06 + Math.cos(a) * .17) / k, (.4 + Math.sin(a) * .17) / k, s * .11 / k], [1, .3, 0]); }
  }
  // the lowest shoe touches the ground, always
  feet.length = 0; let low = 9; for (const S of ['L', 'R']) { const f = at(id[S + ' Foot']), e = at(id[S + ' Toe0']), h = Math.min(f[1] - c.sole[0], e[1] - c.sole[1]); low = Math.min(low, h); feet.push([(f[0] + e[0]) / 2, h, (f[2] + e[2]) / 2, Math.atan2(e[2] - f[2], e[0] - f[0])]); }
  if (p.pose === 'sit' || p.pose === 'ride') { low = 0; feet.length = 0; } for (const f of feet) { f[1] -= low; for (let q = 0; q < 3; q++) f[q] *= k; } if (low) for (let i = 0; i < N; i++) P[i * 3 + 1] -= low;
  let o = row * N * 12; const I = c.inv;
  for (let i = 0; i < N; i++) {
    const q = i * 4, x = G[q], y = G[q + 1], z = G[q + 2], v = G[q + 3], m = i * 16, r0 = [1 - 2 * (y * y + z * z), 2 * (x * y - z * v), 2 * (x * z + y * v)], r1 = [2 * (x * y + z * v), 1 - 2 * (x * x + z * z), 2 * (y * z - x * v)], r2 = [2 * (x * z - y * v), 2 * (y * z + x * v), 1 - 2 * (x * x + y * y)];
    for (const [r, e] of [[r0, 0], [r1, 1], [r2, 2]]) { for (let u = 0; u < 4; u++) rows[o + u] = (r[0] * I[m + u * 4] + r[1] * I[m + u * 4 + 1] + r[2] * I[m + u * 4 + 2]) * k; rows[o + 3] += P[i * 3 + e] * k; o += 4; }
  }
}

/* ---- on the graphics card ---- */
const bodies = {};
export const people = { ready: false, done: false, has: (p) => !!bodies[p.who], bodies };
export async function load(gl) {
  if (navigator.connection?.saveData) return; const { MeshoptDecoder: dec } = await import('./meshopt_decoder.mjs'); await dec.ready;
  const motion = glb(DIR + 'moves.glb', dec), aniso = gl.getExtension('EXT_texture_filter_anisotropic');
  const picture = async (name) => { const r = await fetch(`${DIR}${name}${phone ? '-s' : ''}.webp`); if (!r.ok) throw Error(name); return createImageBitmap(await r.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }); };
  const texture = (img, fmt, inner) => { const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE9); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, inner, fmt, gl.UNSIGNED_BYTE, img); gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 4); img.close?.(); return t; };
  const body = async (who) => {
    const [f, base, normal] = await Promise.all([glb(`${DIR}${who}.glb`, dec), picture(who + '-base'), picture(who + '-normal')]), j = f.j, skin = j.skins[0], joint = skin.joints, c = { off: joint.map((n) => j.nodes[n].translation || [0, 0, 0]), lod: [] };
    if (!names) { names = joint.map((n) => j.nodes[n].name); N = names.length; id = Object.fromEntries(names.map((n, i) => [n, i])); up = joint.map((n) => joint.findIndex((q) => j.nodes[q].children?.includes(n))); [L, G] = [new Float32Array(N * 4), new Float32Array(N * 4)]; P = new Float32Array(N * 3); rows = new Float32Array(ROW * N * 12); rightArm = names.map((n) => /^R (Cl|U|F|H)/.test(n)); upper = names.map((n) => /^(Neck|Head|MJaw)$/.test(n)); }
    c.inv = f.read(skin.inverseBindMatrices); const len = (n) => Math.hypot(...c.off[id[n]]); c.leg = len('L Calf') + len('L Foot');
    const kept = new Map(), vbo = (view, target) => { if (!kept.has(view)) { const b = gl.createBuffer(); gl.bindBuffer(target, b); gl.bufferData(target, f.view(view), gl.STATIC_DRAW); kept.set(view, b); } return kept.get(view); };
    c.inst = [0, 1, 2].map(() => gl.createBuffer());
    for (const [k, name] of ['lod0', 'lod1', 'lod2'].entries()) c.lod.push(j.meshes.find((m) => m.name === name).primitives.map((p) => {
      const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
      ['POSITION', 'NORMAL', 'TEXCOORD_0', 'JOINTS_0', 'WEIGHTS_0', 'COLOR_0'].forEach((s, i) => { const a = j.accessors[p.attributes[s]]; gl.bindBuffer(gl.ARRAY_BUFFER, vbo(a.bufferView, gl.ARRAY_BUFFER)); gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, SIZE[a.type], a.componentType, !!a.normalized, j.bufferViews[a.bufferView].byteStride || 0, a.byteOffset || 0); });
      gl.bindBuffer(gl.ARRAY_BUFFER, c.inst[k]); for (const i of [6, 7]) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 4, gl.FLOAT, false, 32, (i - 6) * 16); gl.vertexAttribDivisor(i, 1); }
      const a = j.accessors[p.indices]; gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, vbo(a.bufferView, gl.ELEMENT_ARRAY_BUFFER)); return { vao, n: a.count, type: a.componentType, off: a.byteOffset || 0, hair: j.materials[p.material].name === 'hair' };
    }).filter((p) => !(p.hair && who === 'tweed')));         // his loose strands catch the light like scratches; the hair painted on the head is better
    gl.bindVertexArray(null); c.tall = j.nodes.find((n) => n.extras?.tall).extras.tall;
    joint.forEach((n, i) => L.set(j.nodes[n].rotation || [0, 0, 0, 1], i * 4)); hip.splice(0, 3, ...c.off[0].map((v) => v / c.leg)); settle(c); c.sole = [P[id['L Foot'] * 3 + 1], P[id['L Toe0'] * 3 + 1]];      // how high ankle and toes sit when the shoe is flat on the ground
    c.base = texture(base, gl.LUMINANCE_ALPHA, gl.LUMINANCE_ALPHA); c.normal = texture(normal, gl.RG, gl.RG8); return c;
  };
  const first = await body(list[0]); readMoves(await motion); people.N = N; bodies[list[0]] = first; people.ready = true; people.onload?.();
  await Promise.all([0, 1].map(async (o) => { for (let i = 1 + o; i < list.length; i += 2) { bodies[list[i]] = await body(list[i]); people.onload?.(); } })); people.done = true; people.onload?.();
}

// who is drawn, how finely, and in what pose. Returns the joint rows and one list of instances per body and level
const EXTRA = 30;                                            // rows kept for the audience: they share poses
export function stage(v, glow) {
  const put = (p, row, hl, size = 1) => { const c = bodies[p.who], d = Math.hypot(p.x - v.eye[0], p.z - v.eye[2]), l = d < 13 ? 0 : d < 34 ? 1 : 2; (c.list ||= [[], [], []])[l].push(p.x, p.y || 0, p.z, p.yaw, size, row, p.tint, hl); };
  const m = v.vp, seen = (p) => { const x = m[0] * p.x + m[8] * p.z + m[12] + m[4], y = m[1] * p.x + m[9] * p.z + m[13] + m[5], w = m[3] * p.x + m[11] * p.z + m[15] + m[7]; return w > -2 && Math.abs(x) < w * 1.05 + 4 && Math.abs(y) < w * 1.05 + 5; };
  for (const k in bodies) bodies[k].list = [[], [], []];
  const drawn = new Set(), prints = []; let row = 0;
  for (const p of agents) if (p.kind === 'person' && bodies[p.who] && row < ROW - EXTRA && seen(p) && Math.hypot(p.x - v.eye[0], p.z - v.eye[2]) < 95) { write(p, row, v.time, v.voice); put(p, row++, glow(p)); drawn.add(p); const c = Math.cos(p.yaw), s = Math.sin(p.yaw), d = Math.hypot(p.x - v.eye[0], p.z - v.eye[2]); if (d < 24 && !p.y) for (const f of feet) prints.push([d, p.x + f[0] * c + f[2] * s, p.z - f[0] * s + f[2] * c, f[1], p.yaw - f[3]]); }
  let prop = null;                                             // the phone follows the hand: a row with a single matrix
  if (drawn.has(talker)) { write(talker, row, v.time, v.voice); const q = id['R Hand'] * 4, k = talker.h / bodies[talker.who].tall, h = at(id['R Hand']), o = row * N * 12, ax = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map((a) => turn(G, q, a)); for (let r = 0; r < 3; r++) { for (let u = 0; u < 3; u++) rows[o + r * 4 + u] = ax[u][r] * k; rows[o + r * 4 + 3] = h[r] * k; } prop = [talker.x, talker.y || 0, talker.z, talker.yaw, 1, row++, 1, 0]; }
  const crowd = people.done && v.dist < 75 && audience.some(seen);
  if (crowd) { const share = {}; for (const p of audience) if (seen(p)) { const k = p.who + p.pick; if (share[k] === undefined) { share[k] = row; write({ ...p, h: bodies[p.who].tall, why: p.pick === 1, off: p.pick * 3.7 }, row++, v.time); } put(p, share[k], v.crowd, p.h / bodies[p.who].tall); } }
  return { rows, used: row, drawn, crowd, prop, prints: prints.sort((a, b) => a[0] - b[0]).slice(0, 16) };
}
