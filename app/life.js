// Everyone and everything that moves. Each agent has a real plan, so what the labels predict is what happens next.
import { rnd, pick, STREET, STAGE } from './world.js';

const TAU = Math.PI * 2, clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const LEFT = -130, SPAN = 280;
export const agents = [];
const add = (a) => { a.id = agents.length; a.trail = []; agents.push(a); return a; };

const person = (o) => add({
  kind: 'person', h: rnd(1.6, 1.88), top: rnd() < .55 ? rnd(.05, .2) : rnd(.35, .85), legs: rnd() < .8 ? rnd(.05, .16) : rnd(.2, .29),
  skin: rnd(.42, .62), hair: rnd() < .7 ? rnd(.05, .14) : rnd(.2, .29), long: rnd() < .45, phase: rnd(TAU), yaw: 0, v: 0, pace: rnd(1.05, 1.55), pose: 'walk', ...o,
});

/* ---- traffic ---- */
const cars = [];
const LEN = { car: 4.5, van: 5.6, bus: 12.2 }, NAME = { car: 'car', van: 'van', bus: 'bus' };
STREET.lanes.forEach((lane, l) => {
  const kinds = l ? ['car', 'van', 'car', 'car', 'bus'] : ['car', 'car', 'bus', 'car', 'van', 'car'];
  kinds.forEach((kind, i) => {
    const tone = kind === 'bus' ? .62 : pick([.85, .8, .06, .09, .3, .45, .16]);
    cars.push(add({ kind, lane: l, dir: lane.dir, z: lane.z, x: LEFT + SPAN * (i + rnd(.15, .75)) / kinds.length, yaw: lane.dir > 0 ? 0 : Math.PI, v: 7, want: rnd(7.2, 9.2), len: LEN[kind], tone, h: kind === 'car' ? 1.5 : kind === 'van' ? 2.4 : 3.1, wide: kind === 'bus' ? 2.5 : 1.9 }));
  });
});

/* ---- people crossing the street, people strolling ---- */
const crossers = [];
for (let i = 0; i < 7; i++) {
  const cx = STREET.cross[i % 2 ? 1 : 0] + rnd(-1.2, 1.2), a = [cx + rnd(-24, 24), rnd(-11.4, -9.5)], b = [cx + rnd(-16, 12), rnd(-24.8, -23.4)];
  crossers.push(person({ cx, route: [[cx, -12.5], [cx, -22.7, 1], b, [cx, -22.7], [cx, -12.5, 1], a], leg: i % 6, x: a[0], z: a[1] }));
}
for (let i = 0; i < 26; i++) {
  const z = rnd(-11.6, -9.4), far = rnd() < .5;
  const lo = far ? rnd(-100, -60) : rnd(-60, 0), hi = far ? rnd(-20, 34) : rnd(40, 118), lane = far ? rnd(-9, -7.6) : z;
  person({ route: [[lo, lane], [hi, lane]], leg: i % 2, x: rnd(lo, hi), z: lane, bag: rnd() < .35 });
}
for (let i = 0; i < 12; i++) { const z = rnd(-25.4, -23.2), lo = rnd(-105, -30), hi = lo + rnd(40, 110); person({ route: [[lo, z], [hi, z]], leg: i % 2, x: rnd(lo, hi), z }); }
for (let i = 0; i < 9; i++) { const p = () => [pick([rnd(30, 42), rnd(82, 90)]), rnd(-72, -26)], r = [p(), p(), [rnd(34, 88), rnd(-33, -27)], p()]; person({ route: r, leg: i % 4, x: r[0][0], z: r[0][1] }); }
// at the market stalls
for (let i = 0; i < 13; i++) { const s = i % 6, x = 44 + s * 6.4 + rnd(-1.8, 1.8), back = i % 4 === 3; person({ pose: 'stand', x, z: back ? -6.2 : -3.1 + rnd(.2, .8), yaw: back ? -Math.PI / 2 : Math.PI / 2, why: back ? 'Selling at the stall' : pick(['Choosing at the stall', 'Waiting to be served', 'Paying at the stall']) }); }

export const bike = add({ kind: 'bike', x: -60, z: -11.95, dir: 1, yaw: 0, v: 4.6, h: 1.75, wide: .6, len: 1.7 });
bike.rider = person({ pose: 'ride', carrier: bike, silent: true });

/* ---- the four that matter ---- */
export const me = person({ pose: 'sit', x: 3, z: -.36, yaw: -Math.PI / 2, h: 1.84, top: .1, legs: .3, skin: .58, hair: .15, long: false, fine: true, project: 'me' });
export const talker = person({ pose: 'phone', x: 17, z: -5.6, route: [[36, -5.6], [9, -5.6]], leg: 0, pace: 1.05, h: 1.78, top: .5, legs: .09, skin: .56, hair: .09, long: false, fine: true, coat: true, project: 'dictation' });
const G = [-19.5, -5.2];
export const speaker = person({ pose: 'talk', x: G[0] - 1.35, z: G[1], yaw: 0, h: 1.72, top: .78, legs: .08, hair: .08, long: true, fine: true, coat: true, project: 'translator' });
export const listeners = [[1.25, 1.35, .16], [1.15, -1.3, .6], [2.15, -.9, .3]].map(([x, z, top], i) => person({ pose: 'stand', x: G[0] + x, z: G[1] + z, yaw: Math.atan2(z, -(x + 1.35)) , top, h: [1.8, 1.66, 1.76][i], hair: [.12, .05, .3][i], long: i === 1, fine: true, coat: i !== 1, group: true, silent: true }));

/* ---- audience: stands still, so its geometry is built once ---- */
export const audience = [];
const small = Math.min(innerWidth, innerHeight) < 600;
for (let r = 0; r < 13; r++) for (let c = 0; c < 17; c++) {
  if (rnd() < (small ? .5 : .24) + (r > 9 ? .22 : 0)) continue;
  const x = STAGE.x + (c - 8) * 1.45 + rnd(-.42, .42), z = -62.5 + r * 1.75 + rnd(-.5, .5);
  audience.push({ kind: 'person', pose: 'stand', x, z, yaw: Math.atan2(-(STAGE.z - z), STAGE.x - x) + rnd(-.12, .12), h: rnd(1.58, 1.9), top: rnd() < .6 ? rnd(.05, .22) : rnd(.35, .85), legs: rnd(.05, .2), skin: rnd(.42, .62), hair: rnd() < .7 ? rnd(.05, .14) : rnd(.2, .29), long: rnd() < .45, phase: rnd(TAU), seen: rnd() });
}
export const host = person({ pose: 'talk', x: STAGE.x + 3.2, z: STAGE.z + 2.4, y: 1.2, yaw: -Math.PI / 2 - .2, h: 1.8, top: .75, legs: .08, fine: true, silent: true });

/* ---- water and air ---- */
export const gulls = Array.from({ length: 7 }, (_, i) => add({ kind: 'gull', cx: rnd(10, 60), cz: rnd(-14, 14), r: rnd(9, 26), y: rnd(10, 19), a: rnd(TAU), w: rnd(.18, .3) * (i % 2 ? 1 : -1), h: .3, wide: 1.3, len: .7, x: 0, z: 0, yaw: 0, v: 5, phase: rnd(TAU) }));

/* ---- one step of time ---- */
const waitingAt = (cx) => crossers.find((p) => Math.abs(p.cx - cx) < 3 && (p.state === 'wait' || p.state === 'cross'));
export function step(dt) {
  for (const c of cars) {
    // the car ahead in the lane
    let gap = 1e3, lead = null, dv = 0; c.stopFor = null;
    for (const o of cars) if (o !== c && o.lane === c.lane) { const d = ((o.x - c.x) * c.dir + SPAN * 2) % SPAN - (o.len + c.len) / 2; if (d < gap) { gap = d; lead = o; dv = c.v - o.v; } }
    c.lead = lead; c.gap = gap;
    for (const cx of STREET.cross) {
      const d = (cx - c.x) * c.dir - 3.1 - c.len / 2, p = waitingAt(cx);
      if (p && d > -.6 && d < 34 && d > c.v * c.v / 11 - .4 && d < gap) { gap = Math.max(.2, d + 1.2); dv = c.v; c.stopFor = p; }
    }
    const s = 2.2 + Math.max(0, c.v * 1.1 + c.v * dv / 5), acc = 1.9 * (1 - Math.pow(c.v / c.want, 4) - Math.pow(s / Math.max(gap, .3), 2));
    c.acc = clamp(acc, -6, 2); c.v = Math.max(0, c.v + c.acc * dt); if (c.stopFor && gap < 1.6 && c.v < .3) c.v = 0;
    c.x += c.v * c.dir * dt;
    if (c.x > LEFT + SPAN) { c.x -= SPAN; c.trail = []; } if (c.x < LEFT) { c.x += SPAN; c.trail = []; }
  }
  for (const p of agents) if (p.kind === 'person') {
    p.phase += p.v * dt * 4.1 / (p.h / 1.75); p.walked = (p.walked || 0) + p.v * dt;
    if (!p.route) continue;
    const t = p.route[p.leg], dx = t[0] - p.x, dz = t[1] - p.z, d = Math.hypot(dx, dz); let want = p.pace;
    if (p.cx !== undefined) {
      const crossing = t[2];
      if (p.state === 'wait') {
        want = 0; p.yaw += turn(p.yaw, Math.atan2(-dz, dx)) * Math.min(1, dt * 4);
        const clear = cars.every((c) => { const g = (p.cx - c.x) * c.dir; return g < -c.len / 2 - 1.5 || g > 26 || c.v < .5; });
        p.waited += dt; if (clear && p.waited > .8) p.state = 'cross';
      } else if (!crossing) p.state = null;
    }
    p.v += (want - p.v) * Math.min(1, dt * 4);
    if (d < .25) { p.leg = (p.leg + 1) % p.route.length; if (p.route[p.leg][2]) { p.state = 'wait'; p.waited = 0; } continue; }
    if (p.v > .05 && p.state !== 'wait') { p.x += dx / d * p.v * dt; p.z += dz / d * p.v * dt; p.yaw += turn(p.yaw, Math.atan2(-dz, dx)) * Math.min(1, dt * 5); }
  }
  bike.x += bike.v * bike.dir * dt; if (Math.abs(bike.x - 10) > 95) { bike.dir = bike.x > 10 ? -1 : 1; bike.trail = []; } bike.yaw = bike.dir > 0 ? 0 : Math.PI;
  Object.assign(bike.rider, { x: bike.x, z: bike.z, yaw: bike.yaw, v: 2.2 });
  for (const g of gulls) { g.a += g.w * dt; const nx = g.cx + Math.cos(g.a) * g.r, nz = g.cz + Math.sin(g.a) * g.r * .7; g.yaw = Math.atan2(-(nz - g.z), nx - g.x); g.x = nx; g.z = nz; g.phase += dt * 7; g.v = Math.abs(g.w * g.r); }
}
const turn = (a, b) => { let d = (b - a) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; };
export const track = () => { for (const a of agents) if (a.v > .2 && !a.silent) { a.trail.push([a.x, a.z]); if (a.trail.length > 14) a.trail.shift(); } };

/* ---- what the system has understood ---- */
const kmh = (v) => Math.round(v * 3.6);
export function say(a) {
  if (a === me) return 'Me, building something by the water.';
  if (a.kind === 'car' || a.kind === 'van' || a.kind === 'bus') {
    const n = a.kind[0].toUpperCase() + a.kind.slice(1);
    if (a.stopFor) return a.v < .4 ? `${n}. Waiting until the crossing is clear.` : `${n}. Will stop for the person at the crossing.`;
    if (a.gap < 9 && a.v < 1) return `${n}. Held up by the ${NAME[a.lead.kind]} in front.`;
    if (a.gap < 16) return `${n}, ${kmh(a.v)} km/h. Keeping ${Math.round(a.gap)} m to the ${NAME[a.lead.kind]} ahead.`;
    return a.acc > .5 ? `${n}, ${kmh(a.v)} km/h. Speeding up again.` : `${n}, ${kmh(a.v)} km/h. Nothing in its way.`;
  }
  if (a.kind === 'bike') return `Cyclist, ${kmh(a.v)} km/h. Staying off the road.`;
  if (a.kind === 'gull') return a.x > 40 && a.x < 80 ? 'Gull. Watching the food stalls.' : 'Gull. Circling back to the food stalls.';
  if (a.state === 'wait') { const c = cars.find((c) => c.stopFor === a && c.v > .4); return c ? `Waiting to cross. The ${NAME[c.kind]} is going to stop.` : 'Waiting to cross. Will go in a moment.'; }
  if (a.state === 'cross') { const n = cars.filter((c) => c.stopFor === a).length; return n ? `Crossing. ${['', 'One driver is', 'Two drivers are', 'Three drivers are'][Math.min(3, n)]} waiting.` : 'Crossing. The road is clear.'; }
  if (a.why) return `${a.why}.`;
  if (a.cx !== undefined) { const t = a.route[a.leg]; return Math.abs(t[0] - a.cx) < .1 ? `Heading for the crossing, ${Math.max(1, Math.round(Math.hypot(t[0] - a.x, t[1] - a.z) / a.pace))} seconds away.` : 'Done crossing. Will turn around soon.'; }
  if (a.route) { const t = a.route[a.leg]; const s = Math.hypot(t[0] - a.x, t[1] - a.z) / a.pace; return s < 12 ? `Out walking. Will turn around in ${Math.max(1, Math.round(s))} seconds.` : 'Out walking. In no hurry.'; }
  return 'Standing still.';
}
// how interesting something is right now
export const weight = (a) => a.silent || a.project ? 0 : a.state === 'wait' ? 5 : a.state === 'cross' ? 4 : a.stopFor ? 4.5 : a.kind === 'bike' ? 2.4 : a.kind === 'gull' ? 1.6 : a.kind === 'bus' ? 2 : a.kind === 'person' ? 1 + (a.id % 5) * .1 : 1.5;
// where it will be in the next few seconds
export function ahead(a) {
  if (a.kind === 'person') {
    if (!a.route || a.state === 'wait' && !a.route[a.leg][2]) return null;
    let left = 4.2, x = a.x, z = a.z, i = a.leg; const out = [[x, z]];
    for (let n = 0; n < 3 && left > 0; n++) { const t = a.route[i], d = Math.hypot(t[0] - x, t[1] - z), k = Math.min(1, left / Math.max(d, .01)); x += (t[0] - x) * k; z += (t[1] - z) * k; out.push([x, z]); left -= d; i = (i + 1) % a.route.length; }
    return out;
  }
  if (a.dir) { const d = a.stopFor ? Math.max(0, (a.stopFor.cx - a.x) * a.dir - 3 - a.len / 2) : a.v * 1.7; return d > .5 ? [[a.x + a.dir * a.len / 2, a.z], [a.x + a.dir * (a.len / 2 + d), a.z]] : null; }
  return null;
}

/* ---- bodies: a pose is fourteen joints, in the person's own frame (forward, up, right) ---- */
const mix = (a, b, t) => a + (b - a) * t, now = () => performance.now();
export function pose(p) {
  const walking = p.pose === 'walk' || p.pose === 'phone' ? clamp(p.v / 1.2, 0, 1) : 0, sit = p.pose === 'sit', ride = p.pose === 'ride';
  const sway = ride ? 0 : Math.sin(now() * .0011 + p.phase) * .012 * (1 - walking), bob = walking * Math.abs(Math.cos(p.phase)) * .035 - walking * .02;
  const hip = sit ? .13 : ride ? .96 : .93 + bob, base = sit ? .12 : 0, lean = walking * .05 + (ride ? .34 : sit ? .1 : 0) + sway, sh = hip + (ride ? .44 : .49);
  const o = { walking, hip, sh, lean, legs: [], arms: [], head: [lean * 1.25 + (sit ? .07 : .02), sh + .222, 0] };
  for (const q of [-1, 1]) {
    const ph = p.phase + (q > 0 ? Math.PI : 0); let A, B;
    if (sit) { A = [.44, base]; B = [.5 + q * .02 * Math.sin(now() * .0012 + q), base - .42]; }
    else if (ride) { const a = p.phase * .9 + (q > 0 ? Math.PI : 0); B = [Math.cos(a) * .17, .36 + Math.sin(a) * .17]; A = [mix(-.16, B[0], .5) + .24, mix(hip, B[1], .5) + .08]; }
    else { const th = Math.sin(ph) * .46 * walking, kn = Math.max(0, Math.sin(ph + 1.25)) * .85 * walking + .04; A = [Math.sin(th) * .44, hip - Math.cos(th) * .44]; B = [A[0] + Math.sin(th - kn) * .43, A[1] - Math.cos(th - kn) * .43]; B[1] = Math.max(.07, B[1]); }
    const w = q * (sit ? .1 : .095), st = sit || ride ? 0 : (1 - walking) * q * .03;
    o.legs.push([[ride ? -.16 : 0, hip, w], [A[0], A[1], w + st], [B[0], B[1], w + st * 1.6], [B[0] + .15, B[1] - (sit ? .06 : .035), w + st * 1.9]]);
    const sw = -Math.sin(ph) * .5 * walking, S = [lean, sh - .02, q * .185]; let E = [lean + Math.sin(sw) * .27, sh - .29, q * .235], N = [E[0] + Math.sin(sw + .35) * .25, E[1] - .22, q * .22];
    if (sit) { E = [lean + .08, sh - .27, q * .24]; N = [lean + .25, base + .215, q * .09 + Math.sin(now() * .009 * (q > 0 ? 1 : 1.3)) * .012]; }
    if (ride) { E = [lean + .14, sh - .2, q * .24]; N = [.34, 1.02, q * .24]; }
    if (p.pose === 'phone' && q > 0) { E = [lean + .2, sh - .235, q * .235]; N = [lean + .27, sh + .015, q * .1]; }
    if (p.pose === 'talk') { const g = now() * .0021 + q * 1.4; E = [lean + .1 + Math.sin(g) * .04, sh - .25, q * .27]; N = [lean + .33 + Math.sin(g * 1.3) * .05, sh - .2 + Math.sin(g * 1.7) * .1, q * (.2 + Math.sin(g) * .06)]; }
    if (p.pose === 'stand' && (p.id ?? p.phase * 9 | 0) % 3 === 0) { E = [lean + .03, sh - .28, q * .26]; N = [lean + .22, sh - .3, q * (q > 0 ? .02 : .07)]; }
    o.arms.push([S, E, N]);
  }
  return o;
}
// from afar, and for shadows: a handful of capsules between the joints
export function body(p, out, hl = 0) {
  const k = p.h / 1.78, c = Math.cos(p.yaw), s = Math.sin(p.yaw), oy = p.y || 0, o = pose(p), { hip, sh, lean, head } = o;
  const at = ([f, y, r]) => [p.x + f * c * k + r * s * k, oy + y * k, p.z - f * s * k + r * c * k];
  const cap = (a, b, r0, r1, tone) => { a = at(a); b = at(b); out.push(a[0], a[1], a[2], r0 * k, b[0], b[1], b[2], r1 * k, tone, hl); };
  for (const [H, K, F, T] of o.legs) { cap(H, K, .086, .062, p.legs); cap(K, F, .06, .045, p.legs); cap([F[0] - .03, F[1] - .02, F[2]], T, .046, .036, .07); }
  for (const [S, E, N] of o.arms) { cap(S, E, .058, .046, p.top); cap(E, N, .046, .036, p.top); }
  const low = p.coat ? hip - .2 : hip;
  for (const q of [-1, 1]) cap([p.pose === 'ride' ? -.14 : 0, low, q * .07], [lean, sh - .07, q * .1], p.coat ? .115 : .1, .105, p.top);
  cap([lean, sh - .015, -.13], [lean, sh - .015, .13], .072, .072, p.top); cap([lean, sh, 0], [head[0] * .9, sh + .12, 0], .056, .05, p.skin);
  cap([head[0] + .012, head[1] - .03, 0], [head[0] + .004, head[1] + .035, 0], .083, .098, p.skin);
  cap([head[0] - .024, head[1] + (p.long ? -.13 : .01), 0], [head[0] - .012, head[1] + .052, 0], p.long ? .088 : .092, .102, p.hair);
  if (p.bag) cap([-.17 + lean, sh - .34, 0], [-.17 + lean, sh - .1, 0], .13, .12, .1);
}
