// The harbour: geometry that never moves, plus the meshes for things that do.
// Units are metres. x runs along the quay, z points out over the water, y is up.

let seed = 7;
export const rnd = (a = 1, b) => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  const r = seed / 4294967296;
  return b === undefined ? r * a : a + r * (b - a);
};
export const pick = (list) => list[Math.floor(rnd(list.length))];

// materials, read by the fragment shader
export const M = { paving: 0, road: 1, wood: 2, plaster: 3, roof: 4, stone: 5, plain: 6, water: 7, leaf: 8, screen: 9, glass: 10, grass: 11, car: 12, cloth: 13, wheel: 15 };

export const BOUNDS = { x0: -130, x1: 150, z0: -175, z1: 65 };
export const STREET = { z0: -22, z1: -13, lanes: [{ z: -15.3, dir: 1 }, { z: -19.7, dir: -1 }], cross: [31, -46] };
export const LAMPS = { x: -98, gap: 17 };
export const STAGE = { x: 62, z: -71, w: 15, h: 8.44, y: 2.3 };

// flat town, then the hillside
export const ground = (x, z) => {
  const s = Math.max(0, -z - 84);
  return s * s / (s + 22) * .46 + Math.sin(x * .05) * Math.min(1, s / 40) * 1.6;
};

/* ---- mesh building ---- */
// per vertex: position 3, normal 3, (u, v, half width, top) 4, (material, tone) 2
export const STRIDE = 12;
export class Mesh {
  constructor() { this.d = []; }
  v(p, n, t, m, tone) { this.d.push(p[0], p[1], p[2], n[0], n[1], n[2], t[0], t[1], t[2] || 0, t[3] || 0, m, tone); }
  tri(a, b, c, m, tone, ta = [0, 0], tb = ta, tc = ta, n) {
    n ||= norm(cross(sub(b, a), sub(c, a)));
    this.v(a, n, ta, m, tone); this.v(b, n, tb, m, tone); this.v(c, n, tc, m, tone);
  }
  // corners counter-clockwise seen from outside; u, v in metres so textures keep their size
  quad(a, b, c, d, m, tone, u0 = 0, v0 = 0, hw = 0, top = 0) {
    const w = len(sub(b, a)), h = len(sub(d, a)), n = norm(cross(sub(b, a), sub(d, a)));
    const A = [u0, v0, hw, top], B = [u0 + w, v0, hw, top], C = [u0 + w, v0 + h, hw, top], D = [u0, v0 + h, hw, top];
    this.tri(a, b, c, m, tone, A, B, C, n); this.tri(a, c, d, m, tone, A, C, D, n);
  }
  // a box in a local frame T: (across, up, along) -> world
  box(T, x0, y0, z0, x1, y1, z1, m, tone, roofM = m, roofTone = tone) {
    const p = (x, y, z) => T(x, y, z), hw = (x1 - x0) / 2, hd = (z1 - z0) / 2, h = y1 - y0;
    this.quad(p(x0, y0, z1), p(x1, y0, z1), p(x1, y1, z1), p(x0, y1, z1), m, tone, -hw, 0, hw, h);
    this.quad(p(x1, y0, z0), p(x0, y0, z0), p(x0, y1, z0), p(x1, y1, z0), m, tone, -hw, 0, hw, h);
    this.quad(p(x1, y0, z1), p(x1, y0, z0), p(x1, y1, z0), p(x1, y1, z1), m, tone, -hd, 0, hd, h);
    this.quad(p(x0, y0, z0), p(x0, y0, z1), p(x0, y1, z1), p(x0, y1, z0), m, tone, -hd, 0, hd, h);
    this.quad(p(x0, y1, z1), p(x1, y1, z1), p(x1, y1, z0), p(x0, y1, z0), roofM, roofTone);
  }
  // a grid of points with smooth normals: hulls, car bodies, tree crowns
  grid(rows, m, tone, uv) {
    const R = rows.length, C = rows[0].length, N = rows.map((r) => r.map(() => [0, 0, 0]));
    for (let i = 0; i < R - 1; i++) for (let j = 0; j < C - 1; j++) {
      const n = cross(sub(rows[i][j + 1], rows[i][j]), sub(rows[i + 1][j], rows[i][j]));
      const k = cross(sub(rows[i + 1][j], rows[i + 1][j + 1]), sub(rows[i][j + 1], rows[i + 1][j + 1]));
      for (const [a, b] of [[i, j], [i, j + 1], [i + 1, j], [i + 1, j + 1]]) for (let q = 0; q < 3; q++) N[a][b][q] += n[q] + k[q];
    }
    const at = (i, j) => this.v(rows[i][j], norm(N[i][j]), uv ? uv(rows[i][j], i, j) : [0, 0], m, tone);
    for (let i = 0; i < R - 1; i++) for (let j = 0; j < C - 1; j++) { at(i, j); at(i, j + 1); at(i + 1, j + 1); at(i, j); at(i + 1, j + 1); at(i + 1, j); }
  }
  // a thin square bar between two points: masts, posts, rigging
  bar(a, b, r, m = M.plain, tone = .5, r2 = r) {
    const d = norm(sub(b, a)), s = norm(cross(d, Math.abs(d[1]) > .9 ? [1, 0, 0] : [0, 1, 0])), t = cross(s, d);
    const o = (p, i, q) => { const x = i & 1 ? 1 : -1, y = i & 2 ? 1 : -1; return [0, 1, 2].map((k) => p[k] + (s[k] * x + t[k] * y) * q); };
    for (const [i, j] of [[0, 1], [1, 3], [3, 2], [2, 0]]) this.quad(o(a, i, r), o(b, i, r2), o(b, j, r2), o(a, j, r), m, tone);
  }
  // solid triangles first, leaves (which have holes) last
  data() { const a = [], b = [], k = STRIDE * 3; for (let i = 0; i < this.d.length; i += k) { const o = this.d[i + 10] === M.leaf ? b : a; for (let j = 0; j < k; j++) o.push(this.d[i + j]); } const out = new Float32Array(a.concat(b)); out.solid = a.length / STRIDE; return out; }
}
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const norm = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const frame = (x, y, z, yaw = 0) => { const c = Math.cos(yaw), s = Math.sin(yaw); return (a, b, d) => [x + a * c + d * s, y + b, z - a * s + d * c]; };

/* ---- pieces of town ---- */
// ridge runs along local z, gables face front and back
function house(g, o) {
  const T = frame(o.x, o.y || 0, o.z, o.yaw || 0), w = o.w / 2, d = o.d / 2, e = o.eave, r = o.eave + o.rise, m = o.m, t = o.tone;
  const base = -4;                                         // foundations reach into the hillside
  const wall = (a, b, hw) => { const p = T(a[0], 0, a[1]), q = T(b[0], 0, b[1]), P = T(a[0], e, a[1]), Q = T(b[0], e, b[1]); g.quad(p, q, Q, P, m, t, -hw, 0, hw, e); if (o.y) { const p2 = [p[0], p[1] + base, p[2]], q2 = [q[0], q[1] + base, q[2]]; g.quad(p2, q2, q, p, M.stone, .4); } };
  wall([-w, d], [w, d], w); wall([w, -d], [-w, -d], w); wall([w, d], [w, -d], d); wall([-w, -d], [-w, d], d);
  for (const s of [1, -1]) {
    const L = T(-w * s, e, d * s), R = T(w * s, e, d * s), A = T(0, r, d * s);
    g.tri(L, R, A, m, t, [-w, e, w, e], [w, e, w, e], [0, r, w, e]);
    // attic window
    if (o.rise > 2.4) g.box(T, -.55, e + .5, d * s - .06, .55, e + 1.9, d * s + .06, M.glass, .1);
  }
  // roof with overhang, and pale boards along the gable edge
  const k = o.rise / w, ov = .45, x = w + ov, y = e - ov * k, D = d + .55, th = .22;
  for (const s of [1, -1]) {
    const a = T(x * s, y + th, D * s), b = T(x * s, y + th, -D * s), c = T(0, r + th, -D * s), f = T(0, r + th, D * s);
    g.quad(a, b, c, f, M.roof, o.roof, rnd(9), 0);
    for (const q of [1, -1]) {
      const p = T(x * s, y - .12, D * q), p1 = T(x * s, y + th, D * q), p2 = T(0, r + th, D * q), p3 = T(0, r - .12, D * q);
      s * q > 0 ? g.quad(p, p1, p2, p3, M.plain, o.trim) : g.quad(p3, p2, p1, p, M.plain, o.trim);
    }
    const u = T(x * s, y - .12, D * s), v = T(x * s, y - .12, -D * s);
    g.quad(u, v, b, a, M.plain, o.trim * .8);
  }
  for (let i = 0; i < (o.chimneys ?? 1); i++) {
    const cz = rnd(-d * .7, d * .7), cx = rnd(-w * .4, w * .4);
    g.box(T, cx - .45, r - 1.6, cz - .45, cx + .45, r + 1.1, cz + .45, M.stone, .5);
  }
  for (let i = 0; i < (o.dormers || 0); i++) {
    const s = i % 2 ? 1 : -1, cz = -d * .6 + (i + .5) * d * 1.2 / o.dormers;
    g.box(T, s > 0 ? w * .35 : -w * .8, e + .3, cz - .8, s > 0 ? w * .8 : -w * .35, e + o.rise * .62, cz + .8, M.plain, .72, M.roof, o.roof);
  }
}

function tree(g, x, z, h, conifer) {
  const y = ground(x, z) - .1, tone = rnd(.13, .26);
  g.bar([x, y, z], [x, y + h * .5, z], .16, M.plain, .22);
  const blob = (cx, cy, cz, rx, ry, jag) => {
    const rows = []; const a0 = rnd(6);
    for (let i = 0; i <= 5; i++) {
      const v = i / 5 * Math.PI, row = [];
      for (let j = 0; j <= 8; j++) { const u = a0 + (j % 8) / 8 * Math.PI * 2, q = 1 + jag * Math.sin(u * 3 + i * 2.1 + a0) * Math.sin(v); row.push([cx + Math.cos(u) * Math.sin(v) * rx * q, cy + Math.cos(v) * ry, cz - Math.sin(u) * Math.sin(v) * rx * q]); }
      rows.push(row);
    }
    g.grid(rows, M.leaf, tone);
  };
  if (conifer) for (let i = 0; i < 3; i++) { const f = 1 - i * .27, rows = []; for (let k = 0; k <= 1; k++) rows.push(Array.from({ length: 9 }, (_, j) => { const u = (j % 8) / 8 * Math.PI * 2 + i; const r = k ? h * .24 * f : .02; return [x + Math.cos(u) * r, y + h * (k ? .16 + i * .24 : .56 + i * .22), z - Math.sin(u) * r]; })); g.grid(rows, M.leaf, tone * .8); }
  else { blob(x, y + h * .66, z, h * .3, h * .34, .16); blob(x + rnd(-1, 1) * h * .16, y + h * .5, z + rnd(-1, 1) * h * .16, h * .24, h * .24, .2); blob(x + rnd(-1, 1) * h * .18, y + h * .78, z + rnd(-1, 1) * h * .12, h * .2, h * .2, .2); }
}

// a boat hull: L long, B wide, pointed at +x
function hull(g, T, L, B, H, tone, deck, stern = .7) {
  const rows = [];
  for (let i = 0; i <= 14; i++) {
    const s = i / 14, x = (s - .5) * L, w = B / 2 * Math.pow(Math.max(0, 1 - Math.pow(Math.max(0, s - .35) / .65, 2.4)), .8) * (stern + (1 - stern) * Math.min(1, s * 4)), sheer = H * (1 + .35 * Math.pow(Math.abs(s - .4) / .6, 2));
    rows.push([[x, sheer, w], [x * .985, H * .45, w * .93], [x * .95, -.3, w * .62], [x * .95, -.3, -w * .62], [x * .985, H * .45, -w * .93], [x, sheer, -w]].map((p) => T(...p)));
  }
  g.grid(rows, M.plain, tone);
  for (let i = 0; i < 14; i++) { const a = rows[i], b = rows[i + 1], low = (p) => [p[0], p[1] - .35, p[2]]; g.quad(low(a[0]), low(b[0]), low(b[5]), low(a[5]), M.wood, deck, 0, 0, 0, 0); }
  const e = rows[0]; g.quad(e[2], e[3], e[4], e[1], M.plain, tone); g.quad(e[1], e[4], e[5], e[0], M.plain, tone);
}

export function town() {
  const g = new Mesh(), W = frame(0, 0, 0);
  const B = BOUNDS;
  // water, quay wall, promenade, street, pavement
  g.quad([B.x0, -1.7, B.z1], [B.x1, -1.7, B.z1], [B.x1, -1.7, 0], [B.x0, -1.7, 0], M.water, .1);
  g.quad([B.x0, -3, 0], [B.x1, -3, 0], [B.x1, -.5, 0], [B.x0, -.5, 0], M.stone, .42, 0, 0);
  const flat = (x0, z0, x1, z1, y, m, t) => g.quad([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], m, t);
  flat(B.x0, -13, B.x1, -.7, 0, M.paving, .34); g.box(W, B.x0, -.5, -.7, B.x1, .12, 0, M.stone, .5);
  flat(B.x0, -22, B.x1, -13, -.12, M.road, .17);
  g.quad([B.x0, -.12, -13], [B.x0, 0, -13], [B.x1, 0, -13], [B.x1, -.12, -13], M.stone, .6);
  g.quad([B.x0, -.12, -22], [B.x1, -.12, -22], [B.x1, 0, -22], [B.x0, 0, -22], M.stone, .7);
  flat(B.x0, -84, B.x1, -22, 0, M.paving, .3);
  // hillside
  const rows = [];
  for (let i = 0; i <= 26; i++) rows.push(Array.from({ length: 41 }, (_, j) => { const x = B.x0 + (B.x1 - B.x0) * (j / 40), z = -84 + (B.z0 + 84) * (i / 26); return [x, ground(x, z), z]; }));
  g.grid(rows, M.grass, .24);

  // the old wharf: a row of narrow wooden gables, shoulder to shoulder
  let x = -101; const tones = [.72, .3, .82, .5, .24, .78, .4, .66, .28, .8, .55, .34, .74, .46, .25, .8];
  for (let i = 0; x < 20; i++) {
    const w = rnd(7.4, 9.2), eave = rnd(8.6, 10.4), tone = tones[i % tones.length];
    house(g, { x: x + w / 2, z: -38.5, w: w - .12, d: 25, eave, rise: w * .55, m: M.wood, tone, roof: rnd(.2, .34), trim: tone > .6 ? .5 : .9, chimneys: 2 });
    // hoist beam and little roof in the gable, as on the real ones
    const T = frame(x + w / 2, 0, -26); g.box(T, -.12, eave + 2.5, -.2, .12, eave + 2.75, 1.5, M.plain, .3);
    // a lower back building behind each
    house(g, { x: x + w / 2, z: -62, w: w - 1.4, d: 17, eave: eave - 2.2, rise: w * .48, m: M.wood, tone: rnd(.25, .7), roof: rnd(.2, .36), trim: .7, chimneys: 1 });
    x += w;
  }
  // around the square: taller plaster and brick
  for (const b of [[100, -33, 15, 20, 15], [101, -54, 17, 20, 17.5], [100, -75, 16, 19, 14], [119, -34, 18, 22, 17], [121, -58, 18, 24, 14.5], [138, -40, 16, 30, 16]])
    house(g, { x: b[0], z: b[1], w: b[2], d: b[3], eave: b[4], rise: 4.6, m: M.plaster, tone: rnd(.45, .85), roof: rnd(.18, .3), trim: .75, dormers: 6, chimneys: 2 });
  for (const b of [[38, -92, 14, 13], [55, -93, 17, 15.5], [74, -92, 16, 14], [90, -96, 13, 16]])
    house(g, { x: b[0], z: b[1], y: ground(b[0], b[1]) - .6, w: 13, d: b[2], eave: b[3], rise: 4.4, yaw: Math.PI / 2, m: M.plaster, tone: rnd(.45, .8), roof: rnd(.18, .3), trim: .75, dormers: 4 });

  // wooden houses climbing the hill, with gardens and trees between
  const homes = [];
  for (let r = 0; r < 6; r++) for (let hx = -122 + (r % 2) * 7; hx < 146; hx += rnd(11.5, 16)) {
    const hz = -80 - r * 15.5 + rnd(-2, 2);
    if (r === 0 && hx > 20) continue; if (r === 1 && hx > 28 && hx < 100) continue; if (rnd() < .1) continue;
    const yaw = Math.PI / 2 * Math.round(rnd()) + rnd(-.12, .12);
    homes.push([hx, hz]);
    house(g, { x: hx, z: hz, y: ground(hx, hz) + .4, w: rnd(6.6, 8), d: rnd(8, 11), eave: rnd(5, 7.4), rise: rnd(2.8, 4), yaw, m: M.wood, tone: rnd() < .6 ? rnd(.68, .86) : rnd(.28, .55), roof: rnd(.17, .36), trim: .85 });
  }
  for (let i = 0; i < 330; i++) {
    const tx = rnd(B.x0 + 4, B.x1 - 4), tz = rnd(-174, -86);
    if (homes.some((h) => Math.hypot(h[0] - tx, h[1] - tz) < 6.8) || (tx > 28 && tx < 100 && tz > -104)) continue;
    tree(g, tx, tz, rnd(5, 10), rnd() < .4 + (-tz - 90) / 160);
  }
  for (const tx of [34, 34, 34, 91, 91, 91].entries()) tree(g, tx[1], -34 - (tx[0] % 3) * 13, 7.5, false);

  // stage and screen on the square
  const S = STAGE;
  g.box(W, S.x - 10, 0, S.z - 4, S.x + 10, 1.2, S.z + 3.6, M.plain, .16);
  g.box(W, S.x - S.w / 2 - .3, S.y - .3, S.z - 1.1, S.x + S.w / 2 + .3, S.y + S.h + .3, S.z - .12, M.plain, .08);
  g.quad([S.x - S.w / 2, S.y, S.z], [S.x + S.w / 2, S.y, S.z], [S.x + S.w / 2, S.y + S.h, S.z], [S.x - S.w / 2, S.y + S.h, S.z], M.screen, 1);
  for (const s of [-1, 1]) {
    for (const z of [-3.6, 3.2]) g.bar([S.x + s * 9.6, 0, S.z + z], [S.x + s * 9.6, 12.4, S.z + z], .17, M.plain, .6);
    g.bar([S.x + s * 9.6, 12.4, S.z - 3.6], [S.x + s * 9.6, 12.4, S.z + 3.2], .2, M.plain, .6);
    for (let k = 0; k < 5; k++) g.box(W, S.x + s * 8.6 - .55, 5.6 + k * .72, S.z + 1.6, S.x + s * 8.6 + .55, 6.24 + k * .72, S.z + 2.4, M.plain, .07);
  }
  for (const z of [-3.6, 3.2]) g.bar([S.x - 9.6, 12.4, S.z + z], [S.x + 9.6, 12.4, S.z + z], .2, M.plain, .6);
  g.box(W, S.x + 4.6, 1.2, S.z + 1.8, S.x + 5.4, 2.35, S.z + 2.4, M.plain, .5);
  // mixing desk behind the audience
  g.box(W, S.x - 2.4, 0, -36.8, S.x + 2.4, 1.1, -34.8, M.plain, .14);

  // market tents
  for (let i = 0; i < 6; i++) {
    const cx = 44 + i * 6.4, cz = -5.6, r = 2.4, top = [cx, 4.1, cz];
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) g.bar([cx + a * r, 0, cz + b * r], [cx + a * r, 2.5, cz + b * r], .05, M.plain, .7);
    const c = [[-r, r], [r, r], [r, -r], [-r, -r]].map(([a, b]) => [cx + a * 1.08, 2.5, cz + b * 1.08]);
    for (let k = 0; k < 4; k++) { const p = c[k], q = c[(k + 1) % 4]; g.tri(p, q, top, M.cloth, .9); g.quad([p[0], 2.2, p[2]], [q[0], 2.2, q[2]], q, p, M.cloth, .8); }
    g.box(W, cx - 1.9, 0, cz + .5, cx + 1.9, .95, cz + 1.5, M.wood, .5, M.plain, .75);
  }
  // lamp posts, benches, bollards
  for (let lx = LAMPS.x; lx < 140; lx += LAMPS.gap) { g.bar([lx, 0, -12.2], [lx, 6.6, -12.2], .08, M.plain, .2); g.bar([lx, 6.6, -12.2], [lx, 6.8, -14], .06, M.plain, .2); g.box(W, lx - .16, 6.68, -14.5, lx + .16, 6.82, -13.7, M.glass, 1); }
  for (let lx = LAMPS.x + LAMPS.gap / 2; lx < 140; lx += LAMPS.gap) { g.bar([lx, 0, -22.9], [lx, 6.6, -22.9], .08, M.plain, .2); g.bar([lx, 6.6, -22.9], [lx, 6.8, -21.4], .06, M.plain, .2); g.box(W, lx - .16, 6.68, -21.6, lx + .16, 6.82, -20.8, M.glass, 1); }
  for (let bx = -90; bx < 34; bx += 11.5) { g.box(W, bx, .42, -10.9, bx + 2, .5, -10.35, M.wood, .5); g.box(W, bx + .1, 0, -10.8, bx + .25, .42, -10.45, M.plain, .25); g.box(W, bx + 1.75, 0, -10.8, bx + 1.9, .42, -10.45, M.plain, .25); }
  for (let bx = -100; bx < 140; bx += 8) if (Math.abs(bx - 3) > 3) g.box(W, bx - .18, 0, -.95, bx + .18, .72, -.6, M.plain, .13);

  // a three-masted ship along the quay
  const Q = frame(-96, -1.7, 7.4, 0);
  hull(g, Q, 58, 9, 4.4, .82, .52, .6);
  g.box(Q, -23, 4, -2.6, -13, 6.3, 2.6, M.plain, .85, M.wood, .5); g.box(Q, -4, 4, -1.8, 5, 5.7, 1.8, M.plain, .8, M.wood, .5); g.box(Q, 11, 4, -1.8, 15, 5.4, 1.8, M.plain, .8, M.wood, .5);
  g.bar(Q(26, 5.6, 0), Q(38, 9.2, 0), .22, M.plain, .55, .1);
  for (const [mx, h] of [[16, 34], [0, 37], [-16, 31]]) {
    g.bar(Q(mx, 3, 0), Q(mx - 1, h, 0), .3, M.plain, .6, .1);
    if (mx > -10) for (let k = 0; k < 5; k++) { const y = 11 + k * (h - 14) / 5, w = 7.6 - k * 1.05; g.bar(Q(mx - .3, y, -w), Q(mx - .3, y, w), .13, M.plain, .7, .1); g.bar(Q(mx - .3, y + .22, -w * .9), Q(mx - .3, y + .22, w * .9), .2, M.cloth, .88); }
    else g.bar(Q(mx, 8.5, 0), Q(mx - 12, 9.6, 0), .16, M.plain, .6);
    for (const s of [-1, 1]) for (const o of [-2.2, -.7, .9]) g.bar(Q(mx + o - .8, 4.6, s * 4.1), Q(mx - .5, h * .62, 0), .035, M.plain, .2);
    g.bar(Q(mx - .9, h * .95, 0), Q(mx + 17, mx > 10 ? 8.4 : h * .55, 0), .03, M.plain, .2);
  }
  // small boats at a pontoon
  g.box(W, -64, -1.4, 7.2, -12, -1.05, 9.2, M.wood, .5); g.box(W, -16, -1.4, 0, -14, -1.05, 7.2, M.wood, .5);
  for (let i = 0; i < 8; i++) {
    const L = rnd(7, 10.5), T = frame(-60 + i * 6.3, -1.7, 9.6 + L / 2, -Math.PI / 2 + rnd(-.03, .03)), sail = i % 3 !== 1;
    hull(g, T, L, L * .3, .95, rnd() < .75 ? .88 : .22, .6); g.box(T, -L * .16, .7, -L * .085, L * .16, 1.5, L * .085, M.plain, .86, M.plain, .8);
    if (sail) { g.bar(T(L * .08, .8, 0), T(L * .08, L * 1.25, 0), .07, M.plain, .8); g.bar(T(L * .06, 1.9, 0), T(-L * .36, 2, 0), .13, M.cloth, .5); for (const e of [.47, -.45]) g.bar(T(L * e, 1, 0), T(L * .08, L * 1.24, 0), .02, M.plain, .3); }
    else g.box(T, -L * .05, 1.5, -L * .1, L * .13, 2.5, L * .1, M.glass, .12, M.plain, .85);
  }
  return g.data();
}

/* ---- things that move, modelled pointing along +x ---- */
// cars: a smooth skin over a side profile and a rounded plan. Windows, seams and lamps are drawn by the shader
const CARS = {
  car: { L: 2.2, W: .92, n: 9, belt: .94, rw: .63, wheels: [-1.36, 1.36], R: .33, top: [[-2.2, .84], [-2.08, .99], [-1.72, 1.06], [-1.05, 1.38], [-.35, 1.47], [.3, 1.42], [1.05, 1.02], [1.6, .93], [2.05, .8], [2.2, .66]] },
  van: { L: 2.75, W: .99, n: 16, belt: 1.24, rw: .85, wheels: [-1.8, 1.8], R: .35, top: [[-2.75, 2.25], [-2.6, 2.36], [0, 2.4], [1.1, 2.32], [1.5, 2.08], [2.1, 1.32], [2.55, 1.1], [2.75, .9]] },
  bus: { L: 6.1, W: 1.27, n: 44, belt: 1.12, rw: 1.16, wheels: [-3.4, 3.9], R: .48, top: [[-6.1, 2.9], [-5.8, 3.04], [0, 3.08], [5.7, 3.04], [6.1, 2.84]] },
};
const curve = (pts, x) => {                                // a smooth line through the points that never overshoots
  const s = (i) => (pts[i + 1][1] - pts[i][1]) / (pts[i + 1][0] - pts[i][0]), m = (i) => { if (i === 0) return s(0); if (i === pts.length - 1) return s(i - 1); const a = s(i - 1), b = s(i); return a * b <= 0 ? 0 : 2 * a * b / (a + b); };
  let i = 0; while (i < pts.length - 2 && x > pts[i + 1][0]) i++; const h = pts[i + 1][0] - pts[i][0], t = Math.min(1, Math.max(0, (x - pts[i][0]) / h)), u = 1 - t;
  return pts[i][1] * u * u * (1 + 2 * t) + m(i) * h * t * u * u + pts[i + 1][1] * t * t * (3 - 2 * t) - m(i + 1) * h * t * t * u;
};
function carMesh(kind) {
  const g = new Mesh(), W = frame(0, 0, 0), { L, W: wide, n, belt, rw, wheels, R, top } = CARS[kind], id = Object.keys(CARS).indexOf(kind) * 10, N = 40, mix = (a, b, t) => a + (b - a) * t;
  const rows = Array.from({ length: N + 1 }, (_, i) => {
    const x = L * Math.sin((i / N - .5) * Math.PI), w = wide * Math.sqrt(Math.max(0, 1 - Math.pow(Math.abs(x / L), n))) + .001, T = curve(top, x), B = Math.min(belt, T - .02), r = Math.min(rw, w * .8), up = Math.max(B + .01, T - .07);
    const half = [[.25, .84 * w], [.29, .94 * w], ...[.12, .4, .72, .92, 1].map((f) => [mix(.29, B, f), w * [.975, 1, .99, .965, .935][[.12, .4, .72, .92, 1].indexOf(f)]]), ...[0, .5, 1].map((f) => [mix(B + .012, up, f), mix(.9 * w, r, f)]), [T - .026, r - .05 * w], [T - .006, r - .16 * w], [T + .01, r * .4]];
    const row = [...half.map(([y, z]) => [x, y, z]), [x, T + .015, 0], ...half.reverse().map(([y, z]) => [x, y, -z])]; row.T = T; return row;
  });
  g.grid(rows, M.car, 0, (p, i) => [p[0], p[1], p[2] + id, rows[i].T - p[1]]);
  g.box(W, -L * .84, .17, -wide * .74, L * .84, .32, wide * .74, M.plain, .02);
  // wheels: tyre, rim and five spokes; they roll in the vertex shader
  const K = 28, tau = Math.PI * 2;
  for (const cx of wheels) for (const s of [-1, 1]) {
    const t = [cx, R, 0, 0], at = (r, a, z) => [cx + Math.cos(a) * r, R + Math.sin(a) * r, s * (wide + z)], tri = (a, b, c, n, tone) => { for (const p of s > 0 ? [a, b, c] : [a, c, b]) g.v(p, n, t, M.wheel, tone); };
    const ring = (r0, z0, r1, z1, tone) => { for (let k = 0; k < K; k++) { const a = k / K * tau, b = (k + 1) / K * tau, nm = (q) => norm([Math.cos(q) * Math.abs(z1 - z0), Math.sin(q) * Math.abs(z1 - z0), s * Math.abs(r1 - r0)]), P = at(r0, a, z0), Q = at(r1, a, z1), U = at(r1, b, z1), V = at(r0, b, z0); if (r0 > 0) tri(P, Q, U, nm(a), tone); tri(P, U, V, nm(b), tone); } };
    ring(R, -.2, R, -.02, .035); ring(R - .025, .004, R, -.02, .045); ring(R * .7, .006, R - .025, .004, .035); ring(0, -.012, R * .7, -.012, .03); ring(R * .62, .004, R * .7, .008, .5); ring(0, .004, R * .17, .004, .42);
    for (let k = 0; k < 5; k++) { const a = k / 5 * tau, d = [s * 0, 0, s], A = at(R * .1, a - .9, .001), B = at(R * .1, a + .9, .001), C = at(R * .66, a + .13, .003), D = at(R * .66, a - .13, .003); tri(A, D, C, d, .46); tri(A, C, B, d, .46); }
  }
  return g.data();
}
function bikeMesh() {
  const g = new Mesh();
  for (const x of [-.52, .52]) for (let k = 0; k < 12; k++) { const a = k / 12 * 6.2832, b = (k + 1) / 12 * 6.2832; g.bar([x + Math.cos(a) * .33, .34 + Math.sin(a) * .33, 0], [x + Math.cos(b) * .33, .34 + Math.sin(b) * .33, 0], .025, M.plain, .07); }
  for (const [a, b] of [[[-.52, .34, 0], [-.18, .86, 0]], [[-.18, .86, 0], [.38, .82, 0]], [[.38, .82, 0], [0, .32, 0]], [[0, .32, 0], [-.18, .86, 0]], [[0, .32, 0], [-.52, .34, 0]], [[.38, .95, 0], [.52, .34, 0]], [[.36, .98, -.26], [.36, .98, .26]]]) g.bar(a, b, .028, M.plain, .3);
  return g.data();
}
function gullMesh() {
  const g = new Mesh();
  g.grid([[.02, -.32], [.1, -.1], [.09, .15], [.02, .34]].map(([r, x]) => Array.from({ length: 7 }, (_, j) => { const a = j / 6 * 6.2832; return [x, Math.cos(a) * r, Math.sin(a) * r]; })), M.plain, .92);
  // wing tips carry v = distance out, so the vertex shader can flap them
  for (const s of [-1, 1]) { const a = [.12, .04, 0], b = [-.1, .04, 0], c = [-.12, .1, s * .72], d = [.06, .1, s * .68]; const up = s > 0 ? [d, c, b, a].reverse() : [d, c, b, a]; g.tri(up[0], up[1], up[2], M.plain, .8, [0, 0]); g.tri(up[0], up[2], up[3], M.plain, .8, [0, 0]); }
  return g.data();
}
function laptopMesh() {
  const g = new Mesh(), T = frame(0, 0, 0);
  g.box(T, -.12, 0, -.17, .12, .02, .17, M.plain, .6); g.quad([.135, .01, .17], [.135, .01, -.17], [.215, .25, -.17], [.215, .25, .17], M.plain, .5); g.quad([.118, .02, -.17], [.118, .02, .17], [.2, .252, .17], [.2, .252, -.17], M.plain, .08); g.quad([.121, .03, -.16], [.121, .03, .16], [.195, .242, .16], [.195, .242, -.16], M.glass, .6);
  return g.data();
}
export const movers = () => ({ car: carMesh('car'), van: carMesh('van'), bus: carMesh('bus'), bike: bikeMesh(), gull: gullMesh(), laptop: laptopMesh() });

// a unit capsule; the vertex shader stretches it between two joints
export function capsule() {
  const d = [], S = 8, rings = [[-1, 0], [-.7, .71], [0, 1], [1, 1], [1.7, .71], [2, 0]];
  const p = (i, j) => { const [h, r] = rings[i], a = j / S * 6.2832; return [Math.cos(a) * r, h, Math.sin(a) * r]; };
  for (let i = 0; i < rings.length - 1; i++) for (let j = 0; j < S; j++) for (const [a, b] of [[i, j], [i + 1, j], [i + 1, j + 1], [i, j], [i + 1, j + 1], [i, j + 1]]) d.push(...p(a, b));
  return new Float32Array(d);
}
