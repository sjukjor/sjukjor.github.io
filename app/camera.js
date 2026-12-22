// The renderer: one sun, real shadows, a grey sensor. WebGL2, no libraries.
import { town, movers, capsule, STRIDE, BOUNDS, M, STAGE, STREET, LAMPS } from './world.js';
import { agents, audience, body, pose, me } from './life.js';
import { people, load, stage } from './people.js';

/* ---- matrices ---- */
const mul = (a, b) => { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]; return o; };
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const crs = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], nrm = (a) => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l); };
const look = (e, t, up = [0, 1, 0]) => { const z = nrm(sub(e, t)), x = nrm(crs(up, z)), y = crs(z, x); return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, e), -dot(y, e), -dot(z, e), 1]); };
const ortho = (l, r, b, t, n, f) => new Float32Array([2 / (r - l), 0, 0, 0, 0, 2 / (t - b), 0, 0, 0, 0, -2 / (f - n), 0, -(r + l) / (r - l), -(t + b) / (t - b), -(f + n) / (f - n), 1]);
const PHONE = [.09, .035, 0];                                  // where the phone sits in the hand: along the fingers, off the palm
const phone = Math.min(screen.width, screen.height) < 600, TAPS = phone ? 26 : 44, RAYS = phone ? 8 : 12;      // phones take fewer samples
const SUN = nrm([-.66, .4, .5]);

/* ---- shaders ---- */
const HEAD = `#version 300 es
precision highp float; precision highp int; precision highp sampler2DShadow;
`;
const VS_MESH = HEAD + `
layout(location=0) in vec3 aP; layout(location=1) in vec3 aN; layout(location=2) in vec4 aT; layout(location=3) in vec2 aM;
layout(location=4) in vec4 iA; layout(location=5) in vec4 iB;          // x y z yaw, tone highlight phase -
uniform mat4 uVP; uniform float uInst, uFlap;
out vec3 vP; out vec3 vN; out vec4 vT; flat out float vM; out vec2 vK; invariant gl_Position;
void main() {
  vec3 p = aP, n = aN; vK = vec2(aM.y, 0.);
  if (uInst > .5) {
    if (aM.x > 14.5) { float a = iB.w, c = cos(a), s = sin(a); vec2 q = p.xy - aT.xy; p.xy = aT.xy + vec2(q.x * c - q.y * s, q.x * s + q.y * c); }
    if (uFlap > .5) p.y += abs(p.z) > .4 ? sin(iB.z) * .3 : 0.;
    float c = cos(iA.w), s = sin(iA.w);
    p = vec3(p.x * c + p.z * s, p.y, -p.x * s + p.z * c) + iA.xyz; n = vec3(n.x * c + n.z * s, n.y, -n.x * s + n.z * c);
    if (abs(aM.x - 12.) < .5) vK.x = iB.x;
    vK.y = iB.y;
  }
  vP = p; vN = n; vT = aT; vM = aM.x; gl_Position = uVP * vec4(p, 1.);
}`;
const VS_BODY = HEAD + `
layout(location=0) in vec3 aP; layout(location=1) in vec4 i0; layout(location=2) in vec4 i1; layout(location=3) in vec2 i2;
uniform mat4 uVP; uniform float uGlow;
out vec3 vP; out vec3 vN; out vec4 vT; flat out float vM; out vec2 vK;
void main() {
  vec3 d = i1.xyz - i0.xyz; float l = length(d); d = l > 1e-4 ? d / l : vec3(0., 1., 0.);
  vec3 s = normalize(cross(d, abs(d.y) > .9 ? vec3(1., 0., 0.) : vec3(0., 1., 0.))), t = cross(s, d);
  float h = clamp(aP.y, 0., 1.), e = aP.y - h, r = mix(i0.w, i1.w, h);
  vec3 q = s * aP.x + t * aP.z;
  vP = mix(i0.xyz, i1.xyz, h) + (q + d * e) * r; vN = q + d * e; vT = vec4(0.); vM = 14.; vK = vec2(i2.x, i2.y + uGlow);
  gl_Position = uVP * vec4(vP, 1.);
}`;
// rigged people: up to four joints per point, matrices read from a texture with one row per person
const VS_SKIN = HEAD + `
layout(location=0) in vec3 aP; layout(location=1) in vec3 aN; layout(location=2) in vec2 aUV; layout(location=3) in vec4 aJ; layout(location=4) in vec4 aW; layout(location=5) in vec4 aC;
layout(location=6) in vec4 iA; layout(location=7) in vec4 iB;          // x y z yaw, size row tint highlight
uniform mat4 uVP; uniform highp sampler2D uBones;
out vec3 vP; out vec3 vN; out vec4 vT; flat out float vM; out vec2 vK; invariant gl_Position;
void main() {
  vec4 r0 = vec4(0.), r1 = r0, r2 = r0; int row = int(iB.y + .5);
  for (int i = 0; i < 4; i++) { if (aW[i] <= 0.) continue; int j = int(aJ[i] + .5) * 3; r0 += texelFetch(uBones, ivec2(j, row), 0) * aW[i]; r1 += texelFetch(uBones, ivec2(j + 1, row), 0) * aW[i]; r2 += texelFetch(uBones, ivec2(j + 2, row), 0) * aW[i]; }
  vec4 q = vec4(aP, 1.); vec3 p = vec3(dot(r0, q), dot(r1, q), dot(r2, q)) * iB.x, n = vec3(dot(r0.xyz, aN), dot(r1.xyz, aN), dot(r2.xyz, aN));
  float c = cos(iA.w), s = sin(iA.w); vP = vec3(p.x * c + p.z * s, p.y, -p.x * s + p.z * c) + iA.xyz; vN = normalize(vec3(n.x * c + n.z * s, n.y, -n.x * s + n.z * c));
  vT = vec4(aUV, aC.r, p.y); vM = 16.; vK = vec2(iB.z, iB.w); gl_Position = uVP * vec4(vP, 1.);
}`;
const FS_CUT = HEAD + `in vec4 vT; uniform sampler2D uBase; out vec4 o; void main() { if (texture(uBase, vT.xy).a < .5) discard; o = vec4(1.); }`;
const FS_NONE = HEAD + `out vec4 o; void main() { o = vec4(1.); }`;

// mir: the same world as the wet ground sees it, with everything left out that nobody can make out in a puddle
const fragment = (fig, skin, mir) => HEAD + `
${fig ? 'in vec3 vQ; vec3 vP; vec3 vN; vec4 vT; float vM; vec2 vK;' : 'in vec3 vP; in vec3 vN; in vec4 vT; flat in float vM; in vec2 vK;'}
uniform vec3 uEye, uSun; uniform mat4 uSM, uDM; uniform float uT; uniform vec4 uScan; uniform vec3 uDof; uniform vec4 uTopBox;
uniform vec4 uCars[12]; uniform float uBeam, uNear, uEnvK; uniform sampler2D uEnv; uniform vec4 uFeet[16]; uniform int uFeetN; ${skin ? 'uniform sampler2D uBase, uNormal; uniform float uHair;' : ''}
uniform sampler2DShadow uShS, uShD; uniform sampler2D uTop, uNoise, uScreen; ${fig || skin || mir ? '' : 'uniform sampler2D uWet; uniform vec4 uRef; uniform mat4 uVP;'}
layout(location=0) out vec4 o;
float sat(float x) { return clamp(x, 0., 1.); }
// a repeating line that fades to its average instead of shimmering
float line(float x, float w) { float f = fwidth(x), d = abs(fract(x - .5) - .5); return mix(1. - smoothstep(w * .5 - f * .6, w * .5 + f * .6, d), w, smoothstep(.25, .7, f)); }
float rect(vec2 q, vec2 h, vec2 f) { vec2 d = smoothstep(h + f * .7, h - f * .7, abs(q)); return d.x * d.y; }
float hash(vec2 p) { uvec2 q = uvec2(ivec2(floor(p + .5))) * uvec2(1597334677u, 3812015801u); uint n = (q.x ^ q.y) * 1597334677u; n ^= n >> 15; n *= 2246822519u; return float(n >> 8) / 16777216.; }        // whole numbers, so every graphics card lights the same windows
float aa(float x) { return sat(x / max(fwidth(x), 1e-4) + .5); }
float shade(sampler2DShadow s, mat4 m, vec3 p, float px) {
  vec3 c = (m * vec4(p, 1.)).xyz * .5 + .5; if (any(lessThan(c.xy, vec2(.002))) || any(greaterThan(c.xy, vec2(.998)))) return 1.;
  float a = 0.; for (int i = 0; i < 4; i++) { vec2 k = vec2(i & 1, i >> 1) * 1.5 - .75; a += texture(s, vec3(c.xy + k * px, c.z)); } return a * .25;
}
vec4 top(vec2 p) { return texture(uTop, (p - uTopBox.xy) * uTopBox.zw); }
// one small warm light: falls off with distance, shines mostly downwards
float bulb(vec3 at, vec3 p, vec3 n, float power, float down) { vec3 d = at - p; float q = dot(d, d) + .3; d /= sqrt(q); return power / q * sat(dot(n, d) * .85 + .15) * mix(1., smoothstep(.05, .75, d.y), down); }
// soft light from all sides, and what shiny things mirror: both measured from one photographed evening on a quay
float around(vec3 n) { return max(.08, .639 - .307 * n.x + .426 * n.y + .228 * n.z - .164 * n.x * n.y + .127 * n.y * n.z - .016 * (3. * n.z * n.z - 1.) - .193 * n.x * n.z + .098 * (n.x * n.x - n.y * n.y)); }
float evening(vec3 r, float lod) { float t = textureLod(uEnv, vec2(atan(r.x, r.z) * .15915 + .5, .5 - asin(clamp(r.y, -1., 1.)) * .31831), lod).r; t = min(t * t, .97); return t / (1. - t); }
// a long lit strip along the street, from height a to b in the facades: the exact light it casts on a surface
float strip(vec3 p, vec3 n, float a, float b) { float d = max(.05, p.z + 26.); vec2 u = vec2(-d, a - p.y), v = vec2(-d, b - p.y); u /= length(u); v /= length(v); vec2 k = vec2(-(v.y - u.y), v.x - u.x); return max(0., dot(n.zy, k) * .8 + length(k) * .2) * (.5 - atan((p.x - 20.) / (d + .5)) * .31831); }
float lights(vec3 p, vec3 n) {
  float L = 0.;
  if (p.z > -44. && p.z < 6. && p.y < 9.) for (int i = -1; i < 2; i++) {
    float a = floor((p.x - ${LAMPS.x}.) / ${LAMPS.gap}. + .5) + float(i), b = floor((p.x - ${LAMPS.x}.) / ${LAMPS.gap}.) + .5 + float(i);
    L += bulb(vec3(${LAMPS.x}. + a * ${LAMPS.gap}., 6.6, -14.1), p, n, 52., 1.) + bulb(vec3(${LAMPS.x}. + b * ${LAMPS.gap}., 6.6, -21.2), p, n, 46., 1.);
  }
  if (p.x > 38. && p.x < 82. && p.z > -14. && p.y < 4.2) { float k = clamp(floor((p.x - 44.) / 6.4 + .5), 0., 5.); L += bulb(vec3(44. + k * 6.4, 2.35, -5.4), p, n, 3.6, 0.); }
  if (p.z > -26.1 && uNear > 0.) L += uNear * (strip(p, n, .55, 2.4) * ${skin ? '15.' : '5.'} + strip(p, n, 3.6, 8.) * ${skin ? '2.2' : '.7'});
  if (p.x < 20. && p.z > -26.1 && p.z < -12.) L += (1. - uNear) * .42 * exp((-26. - p.z) * .42) * exp(-max(0., p.y - 2.) * 1.2) * (.6 + .4 * sin(p.x * .77));     // shop windows spill onto the pavement
  vec3 s = vec3(${STAGE.x}., ${(STAGE.y + STAGE.h / 2).toFixed(2)}, ${STAGE.z}.) - p; float q = dot(s, s);                                                  // the big screen lights the square
  if (s.z < 0. && q < 5000.) { float l = sqrt(q); s /= l; L += uBeam * (1. + 3. * uNear) * 95. / (q + 60.) * sat(dot(n, s) * .8 + .2) * sat(-s.z * 1.3); }
  if (p.z < -11. && p.z > -25. && p.y < 3.) for (int i = 0; i < 12; i++) { vec4 c = uCars[i]; float d = (p.x - c.x) * c.z; if (d > .0 && d < 26.) { float w = (p.z - c.y) / (.9 + d * .17); L += 1.5 * exp(-w * w * 1.6) * exp(-d * .13) * smoothstep(0., 1.8, d) * smoothstep(1.9, .5, p.y) * (.35 + .65 * sat(-n.x * c.z)); } }
  return L;
}
// where shoes and cars meet the ground, hardly any light gets in
float contact(vec3 p) {
  float k = 1.;
  for (int i = 0; i < uFeetN; i++) { vec4 f = uFeet[i]; vec2 d = p.xz - f.xy; if (dot(d, d) > .3) continue; float c = cos(f.w), s = sin(f.w); d = abs(vec2(d.x * c - d.y * s, d.x * s + d.y * c)) - vec2(.1, .022); float q = length(max(d, 0.)), w = .034 + f.z * .5; k *= 1. - (.86 * exp(-q * q / (w * w)) + .3 * exp(-q * q / .03)) / (1.16 + f.z * 12.); }
  if (p.z < -12. && p.z > -23.) for (int i = 0; i < 12; i++) { vec4 c = uCars[i]; vec2 d = abs(p.xz - vec2(c.x - c.z * c.w, c.y)) - vec2(c.w - .25, .7); float q = length(max(d, 0.)); k *= 1. - .8 * exp(-q * q * 11.) - .14 * exp(-q * q * 1.6); }
  return k;
}
// what wet ground mirrors from afar: shop fronts, the big screen
float mirror(vec3 p, vec3 r, float rough) {
  float L = .1 + .06 * r.y;
  if (r.z < -.02) {
    float t = (-26. - p.z) / r.z; vec3 h = p + r * t; float b = .25 + rough * t * .5;
    if (t > 0. && h.x < 21.) { float shop = smoothstep(2.35 + b, 2.35 - b, h.y) * smoothstep(-b, b, h.y - .5) * (.62 + .38 * sin(h.x * 2.67)), up = smoothstep(9.5, 7., h.y) * smoothstep(2.6, 3.4, h.y) * (.5 + .5 * sin(h.y * 2.167 - 2.2)) * (.5 + .5 * sin(h.x * 2.67)) * (.5 + .5 * sin(h.x * .9)); L = mix(L, .03 + 1.5 * shop + .5 * up, smoothstep(60., 25., t) * smoothstep(12., 9., h.y)); }
    if (p.z < -22.) { t = (${STAGE.z}. - p.z) / r.z; h = p + r * t - vec3(${STAGE.x}., ${(STAGE.y + STAGE.h / 2).toFixed(2)}, 0.); b = 2.4 + rough * t * .8; if (t > 0.) L += .8 * uBeam * smoothstep(${(STAGE.w / 2).toFixed(1)} + b, ${(STAGE.w / 2).toFixed(1)} - b, abs(h.x)) * smoothstep(${(STAGE.h / 2).toFixed(1)} + b, ${(STAGE.h / 2).toFixed(1)} - b, abs(h.y)); }
  }
  return L;
}
// and the long streaks under the street lamps
float streaks(vec3 p, vec3 r) {
  float L = 0.; for (int i = -1; i < 2; i++) for (int k = 0; k < 2; k++) {
    float o = k == 0 ? 0. : .5; vec3 l = vec3(${LAMPS.x}. + (floor((p.x + r.x * 6. - ${LAMPS.x}.) / ${LAMPS.gap}. + .5 - o) + float(i) + o) * ${LAMPS.gap}., 6.7, k == 0 ? -14.1 : -21.2) - p; float q = length(l); l /= q;
    float la = (r.x * l.z - r.z * l.x) / (length(r.xz) * length(l.xz) + 1e-3), ve = r.y - l.y; L += 1.5 * exp(-la * la * 260. - ve * ve * 14.) * smoothstep(60., 10., q) * smoothstep(1.5, 1.05, abs(l.x * q - r.x * 6.) / ${LAMPS.gap}.);
  }
  return L;
}
${fig || skin || mir ? '' : `// up close the ground mirrors a real picture of the street, drawn upside down. What stands on the ground is sharp there, what is high up is drawn out
float wet(vec3 p, vec2 wob, float rough, float lift) {
  vec4 c = uVP * vec4(p + vec3(0., lift, 0.), 1.); vec2 q = c.xy / c.w * .5 + .5; float h = textureLod(uWet, q, 4.).a; q += wob * (.12 + h) * vec2(1., 1.6);
  float s = rough * (.004 + h * .3), l = log2(max(1., s * uRef.y * .32)), L = 0., w = 0.;
  for (int i = -4; i < 5; i++) { float x = float(i) * .25, g = exp(-x * x * 2.2), t = textureLod(uWet, q + vec2(0., x * s), l).r; L -= log(max(.004, 1. - t * t)) * g; w += g; } return L / (w * uDof.z);
}`}
// facades: windows sized in metres, evenly spread along the wall
void wall(inout float alb, inout float glass, inout float emit, inout vec3 n) {
  float W = 2. * vT.z, cnt = max(1., floor(W / 2.35)), cw = W / cnt, u = vT.x / cw + cnt * .5, v = vT.y / 2.9, fl = floor(v);
  vec2 f = fwidth(vT.xy), id = vec2(floor(u), fl), q = vec2((fract(u) - .5) * cw, (fract(v) - .55) * 2.9);
  if (vT.y < 0. || (fl + 1.) * 2.9 - .52 > vT.w || W < 3.) return;
  vec2 mid = floor((vP.xz - vec2(n.z, -n.x) * vT.x) * 2. + .5); float r = hash(id + mid); bool shop = fl < .5;
  vec2 h = shop ? vec2(cw * .5 - .42, .98) : vec2(.5, .74);
  float frame = rect(q, h + .12, f), pane = rect(q, h, f);
  pane *= 1. - rect(vec2(q.x, 0.), vec2(.035, 1.), f) * (shop ? .0 : 1.); pane *= 1. - rect(vec2(0., q.y - .22), vec2(9., .03), f);
  float sill = rect(q - vec2(0., -h.y - .16), vec2(h.x + .2, .05), f);
  alb = mix(alb, alb > .55 ? .3 : .84, frame); alb = mix(alb, .8, sill); alb = mix(alb, .035 + .05 * r, pane);
  // some rooms are lit: brighter by the ceiling, half hidden by a curtain, a little different each
  float r2 = hash(id * 3. + mid.yx + 7.), on = shop ? step(.12, r) : step(.56, r); vec2 k = q / h;
  float room = (.5 + .35 * k.y) * mix(.55, 1.25, r2) * (.72 + .5 * texture(uNoise, q * .11 + id * .37).r) * (r2 > .5 ? 1. - .45 * smoothstep(.35, .6, abs(k.x)) : 1.);
  emit += pane * on * room * (shop ? 1.5 : 1.35); glass = pane; n = normalize(mix(n, n + vec3(r - .5, 0., hash(id.yx + 3.) - .5) * .05, pane));
}
${fig ? FIG : ''}
void main() {
  ${fig ? 'trace();' : ''} ${mir ? 'if (vP.y < -.13 || vN.y > .9 && vP.y < .03) discard;' : ''}
  vec3 N = normalize(vN), V = uEye - vP; float dist = length(V); V /= dist; ${fig ? '' : 'if (!gl_FrontFacing && vM != 2.) N = -N;'}
  vec3 G = N; float m = floor(vM + .5), alb = vK.x, glass = 0., spec = 0., emit = 0., wrap = 0.;
  vec4 n1 = texture(uNoise, vP.xz * .013), n2 = texture(uNoise, vP.xz * .11), hb = top(vP.xz);
  if (m == 0.) {                                             // paving slabs
    vec2 s = vec2(vP.x * .8 + floor(vP.z * 1.6) * .5, vP.z * 1.6); float j = max(line(s.x, .035), line(s.y, .05));
    alb *= .84 + .3 * n1.r * n1.g + .22 * n2.b; alb *= 1. + (hash(floor(s)) - .5) * .13 * smoothstep(.5, .15, max(fwidth(s.x), fwidth(s.y))); alb *= 1. - j * .3;
  } else if (m == 1.) {                                      // road, with its markings
    alb *= .85 + .35 * n1.g + .25 * n2.r; float zz = vP.z, xx = vP.x;
    alb *= 1. + .16 * (exp(-pow((abs(zz + 15.3) - .8) * 2.6, 2.)) + exp(-pow((abs(zz + 19.7) - .8) * 2.6, 2.)));
    float mark = rect(vec2((fract(xx / 9.) - .5) * 9., zz + 17.5), vec2(1.6, .07), fwidth(vP.xz)), near = 1e3;
    for (int i = 0; i < 2; i++) { float c = i == 0 ? ${STREET.cross[0]}. : ${STREET.cross[1]}.; near = min(near, abs(xx - c)); }
    mark *= step(4.5, near); vec2 z = vec2(near, (fract((zz + 13.) / 1.1) - .5) * 1.1);
    mark = max(mark, rect(z, vec2(2.1, .29), fwidth(vP.xz)) * step(zz, -13.2) * step(-21.9, zz)); alb = mix(alb, .74, mark * (.75 + .25 * n2.g));
  } else if (m == 2.) {                                      // painted boards
    float b = vT.x * 5.; alb *= .9 + .2 * texture(uNoise, vec2(floor(b) * .37, vT.y * .06)).g; alb *= 1. - line(b, .1) * .28; if (vT.z > 0.) wall(alb, glass, emit, N);
  } else if (m == 3.) { alb *= .9 + .22 * texture(uNoise, vT.xy * .03).r; wall(alb, glass, emit, N); alb *= 1. - .25 * rect(vec2(0., vT.y - 3.05), vec2(99., .09), fwidth(vT.xy)); }
  else if (m == 4.) {                                        // roof tiles
    vec2 t = vec2(vT.x * 3.6, vT.y * 2.7); float f = smoothstep(.6, .2, fwidth(t.y)), h = fract(t.y); alb *= .8 + .4 * n1.b + (hash(floor(vec2(t.x + floor(t.y) * .5, t.y))) - .5) * .3 * f;
    alb *= 1. - f * .38 * smoothstep(.25, .0, h); float w = sin(t.x * 6.2832); N = normalize(N + normalize(cross(N, vec3(0., 1., 0.)) + 1e-4) * cos(t.x * 6.2832) * .22 * f);
  } else if (m == 5.) { vec2 s = vec2(vT.x * .9 + floor(vT.y * 2.) * .5, vT.y * 2.); alb *= .8 + .4 * texture(uNoise, vT.xy * .09).r; alb *= 1. - .35 * max(line(s.x, .04), line(s.y, .07)); }
  else if (m == 6.) spec = .12;
  else if (m == 8.) { vec3 q = vP * .35; vec3 e = vec3(texture(uNoise, q.xy * 1.7).r, texture(uNoise, q.yz * 1.7).g, texture(uNoise, q.zx * 1.7).b) - .5; N = normalize(N + e * 1.5); alb *= .7 + .6 * texture(uNoise, vP.xz * .9 + vP.y * .7).r; wrap = .2; if (dot(G, V) < .34 * texture(uNoise, q.xy * 2.3 + q.z).g) discard; }
  else if (m == 9.) { emit = pow(texture(uScreen, vec2(vT.x / ${STAGE.w.toFixed(2)}, 1. - vT.y / ${STAGE.h.toFixed(2)})).r, 2.) * 1.5; alb = .02; }
  else if (m == 10.) { glass = vK.x > .5 ? 0. : 1.; if (glass < .5) { emit = vK.x > .8 ? 5. : .9; alb = .1; } else alb = .04; }
  else if (m == 11.) { alb *= .55 + .7 * n1.r + .5 * n2.g; }
  else if (m == 12.) {                                       // car, van or bus: x along it, y up, z across, w below the roof line
    float kd = floor(vT.z * .1 + .5), z = abs(vT.z - kd * 10.), x = vT.x, y = vT.y, d = vT.w, win, seam, l = kd < .5 ? 2.2 : kd < 1.5 ? 2.75 : 6.1, R = kd < .5 ? .33 : kd < 1.5 ? .35 : .48, cx = kd < .5 ? 1.36 : kd < 1.5 ? 1.8 : x > 0. ? 3.9 : 3.4; vec2 f = fwidth(vT.xy); vec3 lh = kd < .5 ? vec3(.64, .6, .17) : kd < 1.5 ? vec3(.7, .82, .16) : vec3(.95, .72, .17);
    if (kd < .5) { win = aa(d - .1) * aa(y - .965) * aa(.95 - x) * aa(x + 1.6) * (1. - rect(vec2(x + .2, 0.), vec2(.035, 9.), f)); win = max(win, aa(.045 - d) * max(aa(y - 1.045) * aa(x - .36), aa(y - 1.1) * aa(-1.02 - x))); seam = max(rect(vec2(x - .86, y - .66), vec2(.006, .29), f), max(rect(vec2(x + .2, y - .66), vec2(.006, .29), f), rect(vec2(x + .17, y - .36), vec2(1.03, .005), f))); }
    else if (kd < 1.5) { win = max(aa(d - .14) * aa(y - 1.32) * aa(2. - x) * aa(x - 1.02), aa(.045 - d) * aa(y - 1.36) * aa(x - 1.32)); seam = max(rect(vec2(x - .9, y - 1.3), vec2(.007, .95), f), rect(vec2(x + .9, y - 1.3), vec2(.007, .95), f)); }
    else { win = aa(d - .52) * aa(y - 1.16) * (abs(x) > 5.7 ? 1. : 1. - line(x / 1.55, .05)); seam = rect(vec2(0., y - 1.02), vec2(99., .01), f); emit += win * (.34 + .2 * texture(uNoise, vec2(x * .13, y * .2)).r); }
    float arch = aa(R + .055 - length(vec2(abs(x) - cx, y - R))) * step(.55, z), head = aa(x - l + .34) * rect(vec2(z - lh.x, y - lh.y), vec2(lh.z, .052), f), tail = aa(-x - l + .26) * rect(vec2(z - lh.x, y - lh.y - .17), vec2(lh.z, .05), f), grille = aa(x - l + .12) * rect(vec2(z, y - .42), vec2(.46, .07), f);
    alb = mix(mix(alb * .72, .03, win), .012, max(arch, grille)); alb *= 1. - .7 * seam * step(.4, z); glass = win; spec = .5 * (1. - arch); emit += head * 5. + tail * .95;
  } else if (m == 13.) { wrap = .3; if (vP.y < 4.2 && vP.x > 38. && vP.z > -10. && vP.z < 0.) emit = .34; }
  else if (m == 14.) { wrap = .18; alb *= .93 + .14 * texture(uNoise, vec2(vP.y * .5, vP.y * .27)).r; }

  ${skin ? `{                                                  // skin, cloth and hair from the photographs on the model
    vec4 b = texture(uBase, vT.xy); if (uHair > .5 && b.a < .45) discard; bool face = vT.x > .6667 && vT.y < .5;
    vec3 e1 = dFdx(vP), e2 = dFdy(vP); vec2 d1 = dFdx(vT.xy) * vec2(1.5, -1.), d2 = dFdy(vT.xy) * vec2(1.5, -1.); vec3 t = e1 * d2.y - e2 * d1.y, bt = e2 * d1.x - e1 * d2.x; float inv = inversesqrt(max(max(dot(t, t), dot(bt, bt)), 1e-20)) * sign(d1.x * d2.y - d1.y * d2.x);
    vec2 nm = (texture(uNormal, vT.xy).rg * 2. - 1.) * 1.15; if (uHair < .5) N = normalize(N * sqrt(max(.05, 1. - dot(nm, nm))) + (t * nm.x + bt * nm.y) * inv);
    alb = .025 + 1.5 * b.r * b.r * (face ? mix(1., vK.x, .25) : vK.x); wrap = face ? .3 : .12; spec = face ? .1 : .035;
  }` : ''}
  // open sky above each point, from the blurred height map
  vec3 ho = vP + G * .5; vec4 hq = top(ho.xz); float ao = 1. - .8 * sat(sat((hq.g - vP.y) / 2.2) * .4 + sat((hq.b - vP.y) / 7.) * .5 + sat((hq.a - vP.y) / 16.) * .5);
  if (m == 14. || m == 12.) ao *= mix(.55, 1., sat((vP.y - .05) * 1.1)); ${fig ? 'ao *= vT.y;' : skin ? 'ao *= mix(.55, 1., sat(vT.w * 1.1)) * vT.z;' : ''}
  float con = ${mir ? '1.' : 'm == 0. || m == 1. || m == 5. ? contact(vP) : 1.'}; ao *= con;
  float ndl = dot(N, uSun), sh = 0.;
  if (ndl > -wrap) { vec3 p = vP + G * (.05 + .1 * (1. - sat(ndl))); sh = min(shade(uShS, uSM, p, 1. / 4096.), shade(uShD, uDM, vP + G * ${fig ? '.03 + uSun * .1' : skin ? '.02 + uSun * .03' : '.025'}, 1. / 2048.)); }
  float sun = sat((ndl + wrap) / (1. + wrap)) * sh, sky = mix(.62 + .38 * N.y, around(N) * ${skin ? '2.1' : '1.25'}, uNear) * ao, bounce = .13 * sat(-N.y * .6 + .5) * ao;
  float L = alb * (sun * .42 + sky * .2 + bounce * .2 + lights(vP, N) * (.35 + .65 * ao));
  ${fig || skin ? 'float rim = pow(1. - sat(dot(N, V)), 2.6)' + (skin ? ' * (1. - uHair)' : '') + '; L += (alb * .5 + .07) * rim * ao * (.35 + .9 * sat(-N.z * .8 + .3) + .5 * sat(N.y)) * 1.5;' : ''}
  vec3 H = normalize(uSun + V); float fr = pow(1. - sat(dot(N, V)), 5.);
  if (spec > 0.) L += spec * (pow(sat(dot(N, H)), 60.) * .8 * sh + (.03 + .34 * fr) * sat(reflect(-V, N).y * .8 + .25) * ao);
  if (m == 12. && dist < 90.) { vec3 r = reflect(-V, N); float a = mirror(vP, r, .16), b = r.y > 0. ? evening(r, 1.5) * .34 : .05; L *= mix(1., mix(.5, .85, sat(N.y * .8 + .2)), uEnvK * (1. - glass)); L += (mix(a, r.z < 0. && r.y < .35 ? max(a, b * .6) : b, uEnvK) + streaks(vP, r)) * mix(.045 + .7 * fr, .09 + .8 * fr, uEnvK) * (spec * 2.) * ao; }
  if (glass > 0.) { vec3 r = reflect(-V, N); float s = mix(.1, .85, smoothstep(-.12, .45, r.y)); s = mix(s * .42, evening(r, .5) * .3, uEnvK * smoothstep(-.1, .1, r.y)); L = mix(L, L * .5 + (.06 + .94 * fr) * s, glass); }
${mir ? '' : `  if (m == 7.) {                                             // water: small waves, and a short march to find what it mirrors
    float far = smoothstep(260., 30., dist); vec2 w = vP.xz;
    vec2 a = texture(uNoise, w * .035 + vec2(uT * .006, uT * .003)).rg + texture(uNoise, w * vec2(.09, .13) - vec2(uT * .009, -uT * .005)).gb - 1., b = texture(uNoise, w * vec2(.3, .42) + vec2(-uT * .02, uT * .016)).rg - .5;
    N = normalize(vec3((a * .05 + b * .05 * far).x, 1., (a * .11 + b * .12 * far).y)); vec3 r = reflect(-V, N); r.y = abs(r.y) + .02; float hit = 0., t = .6;
    for (int i = 0; i < 16; i++) { vec3 p = vP + r * t; if (top(p.xz).r > p.y) { hit = 1.; break; } t *= 1.32; }
    vec3 rp = vP + r * t; float lit = step(.52, hash(floor(vec2(rp.x / 2.3, rp.y / 2.9)))) * step(rp.z, -20.), seen = .035 + .55 * lit; fr = .03 + .97 * pow(1. - sat(dot(N, V)), 5.);
    float skyL = .2 + .14 * r.y + .5 * pow(sat(dot(r, uSun)), 5.), lamp = 0.; skyL = mix(.07, skyL, smoothstep(.02, .17, r.y));   // low angles mirror the hills across the water
    for (int i = -2; i < 3; i++) { vec3 l = vec3(${LAMPS.x}. + (floor((rp.x - ${LAMPS.x}.) / ${LAMPS.gap}. + .5) + float(i)) * ${LAMPS.gap}., 6.7, -14.1) - vP; l /= length(l); float la = (normalize(r.xz).x * l.z - normalize(r.xz).y * l.x) / length(l.xz), ve = r.y - l.y; lamp += exp(-la * la * 1500. - ve * ve * 34.); }
    L = .012 + .008 * a.x + mix(skyL, seen, hit * smoothstep(70., 30., t)) * (fr * 1.5 + .04) + lamp * .42;
  }
  L += emit${mir ? ' * 2.6' : ''}; L = mix(L, .075, 1. - exp(-max(0., dist - 60.) * .0016));
  if (m < 2. && N.y > .9) {                                  // it has been raining: a thin film everywhere, puddles in the low spots
    float puddle = smoothstep(.56, .66, texture(uNoise, vP.xz * .037 + .3).g * .75 + n2.a * .25) * smoothstep(95., 35., dist), gloss = mix(m == 1. ? .8 : .58, 1.1, puddle); vec3 wn = normalize(vec3((n2.r - .5) * .1, 1., (n2.g - .5) * .1) * vec3(1. - puddle * .85, 1., 1. - puddle * .85));
    float f1 = .05 + .95 * pow(1. - sat(dot(wn, V)), 3.2), rough = mix(.09, .02, puddle), R = 0.; vec3 r = reflect(-V, wn); ${fig || skin ? '' : `
    if (uRef.z > 0.) { vec2 g = texture(uNoise, vP.xz * .9).rg - .5; R = wet(vP, (g * .05 + (n2.rg - .5) * .06) * (1. - puddle * .9), mix(1., .16, puddle), m == 1. ? .24 : 0.); }`}
    ${fig || skin ? 'R = mirror(vP, r, rough);' : 'if (uRef.z < 1.) R = mix(mirror(vP, r, rough), R, uRef.z);'} R += streaks(vP, r);
    L = L * mix(m == 1. ? .6 : .7, .42, puddle) + R * f1 * gloss * mix(.6, 1., ao) * smoothstep(150., 60., dist * .8) * mix(.35, 1., con);
  }
  // the scan: a wave across the ground that lights up every surface it crosses
  float d = distance(vP.xz, uScan.xy), g = 0.;
  if (uScan.w > 0. && d < uScan.z) { float ring = exp((d - uScan.z) / (uScan.w * 16.)), e = exp((d - uScan.z) / (uScan.w * .5)); vec3 an = abs(G); float s = uDof.x > .5 ? 4. : 1.; vec3 q = vP * s; float l = max(max(line(q.y, .05) * step(an.y, .9), line(q.x, .035) * step(an.x, .9)), line(q.z, .035) * step(an.z, .9)); g = sat(ring * l * .8 + e * .55 + ring * .05); }
  `}
  float k = 1. - exp(-L * uDof.z);
  // alpha is sharpness: 1 in focus. Traced people use it for soft edges too
  o = ${mir ? 'vec4(sqrt(k), 0., 0., sat(vP.y / 12.));' : `vec4(sqrt(k), g, vK.y, ${fig ? 'vT.x' : '1. - sat(abs(1. - uDof.y / dist) * uDof.x)'});`}
}`;


/* ---- people up close: no polygons, just soft shapes that melt together, traced per pixel ---- */
const VS_FIG = HEAD + `layout(location=0) in vec3 aP; uniform mat4 uVP; uniform vec4 uPose; uniform float uK; uniform vec3 uLo, uHi; out vec3 vQ;
void main() { vQ = mix(uLo, uHi, aP); float c = cos(uPose.w), s = sin(uPose.w); vec3 p = vQ * uK; gl_Position = uVP * vec4(vec3(p.x * c + p.z * s, p.y, -p.x * s + p.z * c) + uPose.xyz, 1.); }`;
const FIG = `
uniform mat4 uVP; uniform vec4 uPose; uniform float uK, uGlow, uPxl; uniform vec3 uLo, uHi; uniform vec3 J[17]; uniform vec4 uTone, uStyle;   // tones: top legs skin hair; style: coat long phone bag
float smin(float a, float b, float k) { float h = max(k - abs(a - b), 0.) / k; return min(a, b) - h * h * k * .25; }
float smax(float a, float b, float k) { return -smin(-a, -b, k); }
float cap(vec3 p, vec3 a, vec3 b, float r0, float r1) { vec3 u = p - a, d = b - a; float h = clamp(dot(u, d) / dot(d, d), 0., 1.); return length(u - d * h) - mix(r0, r1, h); }
float egg(vec3 p, vec3 r) { float k = length(p / r); return k * (k - 1.) / length(p / (r * r)); }
int gM; float gCrease;
float map(vec3 p) {
  vec3 hd = J[14]; float sh = J[15].x, hip = J[15].y, lean = J[15].z; bool coat = uStyle.x > .5;
  // clothes: chest, shoulders, sleeves, hem
  float hem = coat ? hip - .34 : hip - .085, under = min(hem, hip - .22) - p.y, over = p.y - hip - .13, t = under, l = over, s = 1e3, f = 1e3, g = 1e3;
  if (under < .06) {
  vec3 q = p; q.z /= 1.42; vec3 up = vec3(lean, sh - .115, 0.), lo = vec3(J[16].x * .5, hip + .04, 0.);
  t = cap(q, lo, up, .117, .122) * .86; t = smin(t, cap(p, vec3(lean - .008, sh - .035, -.14), vec3(lean - .008, sh - .035, .14), .062, .062), .1);
  t = smin(t, cap(p, vec3(lean, sh, 0.), vec3(hd.x * .7, sh + .06, 0.), .075, .058), .06);

  float sk = cap(q, lo, vec3(J[16].x, hem, 0.), .117, coat ? .142 : .124) * .86; sk = smin(sk, min(cap(p, J[0], J[1], .1, .098), cap(p, J[4], J[5], .1, .098)), .09); sk = smax(sk, hem - p.y, .012);
  t = smin(t, sk, .05);
  float al = smin(cap(p, J[8], J[9], .061, .05), cap(p, J[9], J[10], .05, .041), .035), ar = smin(cap(p, J[11], J[12], .061, .05), cap(p, J[12], J[13], .05, .041), .035);
  t = smin(t, min(al, ar), .032);
  t = max(t, -(length((p - vec3(hd.x * .72 + .012, sh + .115, 0.)) * vec3(1., .55, 1.)) - .058));      // open collar
  if (uStyle.w > .5) t = min(t, egg(p - vec3(lean - .2, sh - .22, 0.), vec3(.1, .2, .15)));
  }
  if (over < .06) {
  // trousers and shoes
  l = min(smin(cap(p, J[0], J[1], .083, .066), cap(p, J[1], J[2], .066, .057), .05), smin(cap(p, J[4], J[5], .083, .066), cap(p, J[5], J[6], .066, .057), .05));
  l = smin(l, egg(p - vec3(J[16].x, hip - .01, 0.), vec3(.105, .1, .155)), .05);
  for (int i = 0; i < 2; i++) { vec3 a = J[2 + i * 4], b = J[3 + i * 4], d = normalize(b - a + vec3(0., .02, 0.)); vec3 n = normalize(vec3(-d.y, d.x, 0.)); vec3 z = p - a; float far = length(z) - .26; if (far > .06) { s = min(s, far); continue; } float along = dot(z, d), hgt = dot(z, n); float f = egg(vec3(along - .055, hgt + .03, z.z), vec3(.135, .062, .046)); f = smin(f, cap(p, a, a - n * .03, .052, .05), .05); f = smin(f, length(max(abs(vec3(along - .052, hgt + .062, z.z)) - vec3(.105, .001, .026), 0.)) - .014, .012); s = min(s, smax(f, -hgt - .072, .006)); }
  }
  if (under < .06) {
  // head: skull, jaw, nose, lips, ears, and hollows for the eyes
  vec3 h = p - hd; h.z = abs(h.z); float neck = cap(p, vec3(lean * .9, sh, 0.), hd + vec3(-.018, -.05, 0.), .054, .049); f = length(h + vec3(.02, .05, 0.)) - .28; if (f < .06) {
  f = egg(h - vec3(-.008, .032, 0.), vec3(.1, .112, .08)); f = smin(f, egg(h - vec3(.022, -.045, 0.), vec3(.068, .076, .052)), .06);
  f = smin(f, cap(h, vec3(.084, .012, 0.), vec3(.101, -.017, 0.), .008, .0115), .022); f = smin(f, egg(h - vec3(.081, -.052, 0.), vec3(.012, .008, .022)), .014);
  f = smax(f, -(length((h - vec3(.099, .018, .031)) * vec3(1., 1.35, 1.)) - .017), .026); f = smin(f, length(h - vec3(.074, .017, .031)) - .0125, .008); f = smin(f, egg(h - vec3(-.008, .002, .076), vec3(.019, .03, .01)), .008);
  f = smin(f, neck, .035);
  // hair
  vec3 r = p - hd; g = egg(r - vec3(-.017, .043, 0.), vec3(.106, .113, .087));
  g = smax(g, dot(r, vec3(.8, -.6, 0.)) - (.012 - .02 * smoothstep(.03, .08, abs(r.z))), .018);
  if (uStyle.y > .5) { vec3 b = r; b.z /= 1.15; float m = smax(cap(b, vec3(-.035, .03, 0.), vec3(-.055, -.19, 0.), .088, .062), r.x - .03, .03); g = smin(g, m, .04); }
  else g = smin(g, egg(r - vec3(.03, .118, .012), vec3(.068, .034, .066)), .035);     // some volume on top
  } else f = min(f, neck);
  // hands: palm, fingers, thumb
  for (int i = 0; i < 2; i++) { vec3 w = J[10 + i * 3], e = J[9 + i * 3], d = normalize(w - e), side = vec3(0., 0., i == 0 ? 1. : -1.); vec3 pr = p - w; float far = length(pr) - .19; if (far > .06) { f = min(f, far); continue; } float hnd = smin(cap(p, w, w + d * .075, .026, .028), cap(p, w + d * .08, w + d * .145 + side * .012, .021, .012), .025); hnd = smin(hnd, cap(p, w + d * .035, w + d * .085 + side * .03 + vec3(.02, .01, 0.), .012, .009), .014); f = min(f, hnd); }
  }
  float ph = 1e3; if (uStyle.z > .5) { vec3 w = J[13], d = normalize(w - J[12]); vec3 b = p - w - d * .1 - vec3(-.018, 0., 0.); vec3 u = d, v = normalize(cross(u, vec3(0., 0., 1.))); vec3 k = abs(vec3(dot(b, u), dot(b, v), b.z)) - vec3(.07, .001, .032); ph = length(max(k, 0.)) - .005; }
  float d = min(min(min(t, l), min(s, f)), min(g, ph));
  gM = d == t ? 0 : d == l ? 1 : d == f ? 2 : d == g ? 3 : d == s ? 4 : 5; return d;
}
void trace() {
  float c = cos(uPose.w), s = sin(uPose.w); vec3 e = (uEye - uPose.xyz) / uK; vec3 ro = vec3(e.x * c - e.z * s, e.y, e.x * s + e.z * c), rd = normalize(vQ - ro);
  vec3 a = (uLo - ro) / rd, b = (uHi - ro) / rd, lo = min(a, b); float t = max(0., max(lo.x, max(lo.y, lo.z))), end = length(vQ - ro), best = 1e3, bt = t; bool hit = false;
  for (int i = 0; i < 56; i++) { float d = map(ro + rd * t), k = d / (t * uPxl); if (k < best) { best = k; bt = t; } if (k < .35) { hit = true; break; } t += d * .88; if (t > end) break; }
  if (!hit && best > 1.) discard; if (!hit) t = bt; vT = vec4(hit ? 1. : 1. - best);
  vec3 p = ro + rd * t; vec2 h = vec2(1., -1.) * max(.0012, t * uPxl * .7); vec3 n = normalize(h.xyy * map(p + h.xyy) + h.yyx * map(p + h.yyx) + h.yxy * map(p + h.yxy) + h.xxx * map(p + h.xxx)); map(p); int m = gM;
  float alb = m == 0 ? uTone.x : m == 1 ? uTone.y : m == 2 ? uTone.z : m == 3 ? uTone.w : m == 4 ? .06 : .03; vec3 r = p - J[14];
  if (m < 2) {                                               // cloth: soft creases, tighter at elbows and knees
    vec2 u = vec2(p.y * .55 + p.z * .18, p.x * .4 + p.z * .5); vec3 w = vec3(texture(uNoise, u).r, texture(uNoise, u.yx + .3).g, texture(uNoise, u + .6).b) - .5; float j = 0.; for (int i = 0; i < 2; i++) j += exp(-26. * length(p - J[9 + i * 3])) + exp(-20. * length(p - J[1 + i * 4])); n = normalize(n + w * (.42 + j * 1.1)); alb *= .92 + .16 * texture(uNoise, u * 3.).a;
    if (m == 0 && r.x > -.05) alb *= 1. - .4 * smoothstep(.006, .002, abs(p.z)) * step(p.x, .5) * step(J[16].x, p.x);    // front seam
  }
  if (m == 2) { vec3 q = vec3(r.x, r.y, abs(r.z)); alb *= 1. - .85 * smoothstep(.0095, .0055, length((q.yz - vec2(.0165, .031)) * vec2(1.35, .8))) * step(.05, r.x); alb *= 1. - .4 * smoothstep(.007, .003, abs(q.y - .041 + (q.z - .03) * (q.z - .03) * 7.)) * smoothstep(.024, .015, abs(q.z - .032)) * step(.05, r.x); alb *= 1. - .3 * smoothstep(.007, .002, abs(q.y + .051)) * smoothstep(.028, .018, q.z) * step(.05, r.x); }
  if (m == 3) { vec3 w = vec3(texture(uNoise, vec2(p.z * 5., p.y * .7)).r - .5, 0., texture(uNoise, vec2(p.z * 5. + p.x * 3., p.y * .5)).g - .5); n = normalize(n + w * .9); }
  float ao = 1.; for (int i = 1; i < 4; i++) { float d = float(i) * .035; ao -= (d - map(p + n * d)) * 3.6 / float(i); } vT.y = clamp(ao, .25, 1.);
  p *= uK; vP = vec3(p.x * c + p.z * s, p.y, -p.x * s + p.z * c) + uPose.xyz; vN = vec3(n.x * c + n.z * s, n.y, -n.x * s + n.z * c); vM = 14.; vK = vec2(alb, uGlow);
  vec4 cp = uVP * vec4(vP, 1.); gl_FragDepth = cp.z / cp.w * .5 + .5;
}
`;

// height from above, then three widths of blur: a smooth stand-in for how much sky each spot can see
const VS_FULL = HEAD + `layout(location=0) in vec2 a; out vec2 v; void main() { v = a * .5 + .5; gl_Position = vec4(a, 1., 1.); }`;
const FS_TOP = HEAD + `in vec2 v; uniform sampler2D uD; uniform vec2 uPx; out vec4 o;
float h(vec2 p) { return 60. - texture(uD, p).r * 70.; }
float blur(float r) { float s = 0., w = 0.; for (int i = 0; i < 48; i++) { float k = sqrt((float(i) + .5) / 48.), a = float(i) * 2.39996; float q = 1. - k * k * .8; s += h(v + vec2(cos(a), sin(a)) * k * r * uPx) * q; w += q; } return s / w; }
void main() { o = vec4(h(v), blur(2.2), blur(7.), blur(17.)); }`;

// ambient occlusion up close: how much of the half sphere over each point is blocked by something near it, from depth alone
const LENS = `uniform highp sampler2D uZ; uniform vec4 uLens; uniform vec2 uAB;       // half the field of view (x, y), shift; depth to metres
float far(vec2 p) { return uAB.y / (texture(uZ, p).r * 2. - 1. + uAB.x); }
vec3 spot(vec2 p) { float d = far(p); return vec3((p * 2. - 1. - uLens.zw) * uLens.xy * d, -d); }`;
const FS_AO = HEAD + `in vec2 v; out vec4 o; ${LENS} uniform vec2 uPx; uniform float uR;
void main() {
  vec3 p = spot(v); if (-p.z > 90.) { o = vec4(1.); return; }
  vec3 r = spot(v + vec2(uPx.x, 0.)) - p, l = p - spot(v - vec2(uPx.x, 0.)), u = spot(v + vec2(0., uPx.y)) - p, d = p - spot(v - vec2(0., uPx.y)); vec3 n = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(u.z) < abs(d.z) ? u : d));
  vec2 q = gl_FragCoord.xy; float a0 = 6.2832 * fract(52.9829 * fract(dot(floor(q), vec2(.06711, .00584)))), s = 0., R = uR * mix(1., 2.2, clamp(-p.z / 60., 0., 1.)); vec2 k = R / (-p.z * uLens.xy * 2.);
  for (int i = 0; i < ${RAYS}; i++) { float f = (float(i) + .5) / ${RAYS}., a = a0 + float(i) * 2.39996; vec3 w = spot(v + vec2(cos(a), sin(a)) * f * k) - p; float q2 = dot(w, w); s += max(0., dot(w, n) - .004 * -p.z - .006) / (q2 + .012) * max(0., 1. - q2 / (R * R)) * R; }
  o = vec4(clamp(1. - s / ${RAYS}. * 1.25, 0., 1.));
}`;
// puts the occlusion into the picture: a 4 by 4 average that cancels the noise and stops at edges
const FS_MIX = HEAD + `in vec2 v; out vec4 o; ${LENS} uniform sampler2D uC, uAO; uniform vec2 uHalf;
void main() { vec4 c = texture(uC, v); float z = far(v), s = 0., w = 1e-4; for (int i = 0; i < 16; i++) { vec2 p = v + (vec2(i & 3, i >> 2) - 1.5) * uHalf; float k = max(1e-3, 1. - abs(far(p) - z) / (.02 * z + .03)); s += texture(uAO, p).r * k; w += k; } float a = pow(s / w, .75); c.r *= mix(a, 1., smoothstep(.6, .95, c.r)); o = c; }`;

// depth of field from real distances. Half size: tone, and how far out of focus (above .5 is behind the subject, below is in front)
const SOFT = `uniform vec2 uFoc; float soft(float z) { float x = 1. - uFoc.x / z; return sign(x) * clamp((abs(x) - (x < 0. ? .4 : .09)) * 1.7, 0., 1.) * uFoc.y; }`;
const FS_HALF = HEAD + `in vec2 v; out vec4 o; ${LENS} ${SOFT} uniform sampler2D uC; uniform vec2 uPx;
void main() { float s = 0., w = 0., c = 1.; for (int i = 0; i < 4; i++) { vec2 p = v + (vec2(i & 1, i >> 1) - .5) * uPx; float k = soft(far(p)); if (i == 0 || k < c) c = k; } for (int i = 0; i < 4; i++) { vec2 p = v + (vec2(i & 1, i >> 1) - .5) * uPx; float g = 1.02 - min(1., abs(soft(far(p)) - c) * 3.); s += textureLod(uC, p, 0.).r * g; w += g; } o = vec4(s / w, c * .5 + .5, 0., 1.); }`;
// what is behind the subject never picks up light from the subject, so no outline is drawn twice. What is in front spreads over it
const FS_BOKEH = HEAD + `in vec2 v; out vec4 o; uniform sampler2D uC; uniform vec2 uPx; uniform float uR;
void main() {
  vec2 m = texture(uC, v).rg; float c = m.g * 2. - 1., lim = c > .06 ? c : 1., f = 0., fw = 0., n = 0., nw = 0., cov = 0.;
  for (int i = 0; i < ${TAPS}; i++) {
    float d = sqrt((float(i) + .5) / ${TAPS}.), a = float(i) * 2.39996; vec2 q = texture(uC, v + vec2(cos(a), sin(a)) * d * uR * uPx).rg; float k = q.g * 2. - 1., g = .5 + q.r * q.r * q.r * 3.;
    float b = smoothstep(.02, .08, k) * smoothstep(d - .12, d + .04, min(k, lim)) * g; f += q.r * b; fw += b;
    float e = smoothstep(.04, .1, -k) * smoothstep(d - .12, d + .04, -k); n += q.r * e * g; nw += e * g; cov += e / max(.06, k * k);
  }
  o = vec4(fw > .01 ? f / fw : m.r, nw > .01 ? n / nw : m.r, clamp(cov / ${TAPS}. * 1.1, 0., 1.), 1.);
}`;

const FS_POST = HEAD + `in vec2 v; out vec4 o; uniform sampler2D uC, uG; uniform vec2 uPx; uniform float uT, uBlur, uFade, uDeep; uniform vec3 uAcc; ${LENS} ${SOFT} uniform sampler2D uB;
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
void main() {
  vec4 c = texture(uC, v); float t = c.r, crisp = 1. - uBlur * (1. - c.a);
  if (uDeep > 0.) {
    vec3 b = vec3(0.); for (int i = 0; i < 4; i++) b += texture(uB, v + (vec2(i & 1, i >> 1) * 2. - 1.) * uPx).rgb * .25;
    float k = soft(far(v)), back = smoothstep(.02, .16, k), front = max(b.z, smoothstep(.04, .2, -k)); t = mix(mix(t, b.x, back), b.y, front); crisp = 1. - max(back, front);
  } else if (uBlur > .01) {                                         // telephoto: only the subject is sharp
    float R = 13. * uBlur * smoothstep(0., .5, 1. - c.a), s = t, w = 1., tw = fract(52.9829 * fract(dot(gl_FragCoord.xy, vec2(.06711, .00584))));      // turned a little per pixel, so no rings show
    for (int i = 0; i < 22; i++) { float k = sqrt((float(i) + tw) / 22.), a = float(i) * 2.39996 + tw * 2.4; vec4 q = texture(uC, v + vec2(cos(a), sin(a)) * k * R * uPx); float u = smoothstep(k - .25, k + .05, max(0., .9 - q.a) * 1.6); s += q.r * u * (.6 + q.r); w += u * (.6 + q.r); }
    t = s / w;
  }
  float n = texture(uC, v + vec2(uPx.x, 0.)).r + texture(uC, v - vec2(uPx.x, 0.)).r + texture(uC, v + vec2(0., uPx.y)).r + texture(uC, v - vec2(0., uPx.y)).r;
  t += (c.r - n * .25) * .35 * crisp;
  vec2 gl = texture(uG, v).rg; t = clamp(t + gl.r * .55 * (1. - t * .6), 0., 1.); t = mix(t, t * t * (3. - 2. * t), .62);
  // blue hour: cool where only the sky reaches, faintly warm in the light
  vec3 col = t < .5 ? mix(vec3(.016, .020, .026), vec3(.445, .468, .492), t * 2.) : mix(vec3(.445, .468, .492), vec3(1., .972, .93), t * 2. - 1.);
  // the outline follows the thing itself, not a box around it
  vec2 e = uPx * 1.6; float h = c.b, g = abs(texture(uC, v + vec2(e.x, 0.)).b - texture(uC, v - vec2(e.x, 0.)).b) + abs(texture(uC, v + vec2(0., e.y)).b - texture(uC, v - vec2(0., e.y)).b);
  col = mix(col, uAcc * (.35 + .9 * t), h * .42); col = mix(col, uAcc, clamp(g * 1.1, 0., 1.));
  col += vec3(1.) * c.g * .85;
  col += (hash(gl_FragCoord.xy + fract(uT) * 71.) - .5) * .028; vec2 q = v - .5; col *= 1. - dot(q, q) * .34;
  o = vec4(col * uFade, 1.);
}`;

// what is behind everything: a dusk sky and dark hills across the water
const FS_SKY = HEAD + `in vec2 v; out vec4 o; uniform mat3 uRay; uniform vec3 uSun, uDof; uniform sampler2D uNoise;
void main() {
  vec3 r = normalize(uRay * vec3(v * 2. - 1., 1.)); float a = atan(r.x, r.z) * .159, up = r.y;
  float L = .2 + .1 * max(up, 0.) + .5 * pow(clamp(dot(r, uSun), 0., 1.), 5.); L *= .82 + .36 * texture(uNoise, vec2(a * 3., up * 2.2 + .1)).r;
  float hill = .03 + .075 * texture(uNoise, vec2(a * 2., .3)).g + .012 * texture(uNoise, vec2(a * 11., .6)).b;
  L = mix(.055 + .03 * smoothstep(0., .1, up), L, smoothstep(-.002, .002, up - hill)); o = vec4(sqrt(1. - exp(-L * uDof.z)), 0., 0., 1. - uDof.x);
}`;

const FS_GLOW = HEAD + `in vec2 v; out vec4 o; uniform sampler2D uC; uniform vec2 uDir; uniform float uCut;
void main() { float s = 0., w = 0.; for (int i = -6; i <= 6; i++) { float k = exp(-float(i * i) / 13.), c = texture(uC, v + uDir * float(i)).r; s += k * (uCut > 0. ? max(0., c - uCut) / (1. - uCut) : c); w += k; } o = vec4(s / w, 0., 0., 1.); }`;

/* ---- setup ---- */
export function camera(canvas, accent) {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, powerPreference: 'high-performance' });
  if (!gl) return null;
  const half = gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'); gl.getExtension('OES_texture_float_linear');
  const jobs = [];
  const program = (vs, fs) => {
    const p = gl.createProgram(), s = [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]].map(([t, src]) => { const o = gl.createShader(t); gl.shaderSource(o, src); gl.compileShader(o); gl.attachShader(p, o); return o; });
    gl.linkProgram(p); const o = { p, loc: {} };
    jobs.push(() => { if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw Error(s.map((x) => gl.getShaderInfoLog(x)).join('\n') + gl.getProgramInfoLog(p)); });
    return o;
  };
  const P = { mesh: program(VS_MESH, fragment(false)), body: program(VS_BODY, fragment(false)), fig: program(VS_FIG, fragment(true)), meshD: program(VS_MESH, FS_NONE), bodyD: program(VS_BODY, FS_NONE), top: program(VS_FULL, FS_TOP), post: program(VS_FULL, FS_POST), glow: program(VS_FULL, FS_GLOW), sky: program(VS_FULL, FS_SKY) };
  // what only the close-ups need is built after the first picture, and used once the graphics driver is done with it
  const later = () => { late = { n: jobs.length }; Object.assign(P, { skin: program(VS_SKIN, fragment(false, true)), skinD: program(VS_SKIN, FS_NONE), hairD: program(VS_SKIN, FS_CUT), ao: program(VS_FULL, FS_AO), mix: program(VS_FULL, FS_MIX), half: program(VS_FULL, FS_HALF), bokeh: program(VS_FULL, FS_BOKEH), meshR: program(VS_MESH, fragment(false, false, true)), skinR: program(VS_SKIN, fragment(false, true, true)) }); };
  const par = gl.getExtension('KHR_parallel_shader_compile'); let late = null;
  const built = () => { if (!late || late.bad) return false; if (late.ok) return true; if (par && Object.values(P).some((q) => !gl.getProgramParameter(q.p, par.COMPLETION_STATUS_KHR))) return false; try { for (const j of jobs.slice(late.n)) j(); return late.ok = true; } catch (e) { console.warn('Simpler close-ups:', e); late.bad = true; return false; } };
  let cur; const use = (q) => { cur = q; gl.useProgram(q.p); };
  const L = (n) => cur.loc[n] ?? (cur.loc[n] = gl.getUniformLocation(cur.p, n));
  const f = (n, ...v) => gl[`uniform${v.length}f`](L(n), ...v), mat = (n, m) => gl.uniformMatrix4fv(L(n), false, m), unit = (n, i) => gl.uniform1i(L(n), i);

  const buffer = (data, usage = gl.STATIC_DRAW) => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, usage); return b; };
  const attr = (i, n, stride, off, div = 0) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, stride * 4, off * 4); gl.vertexAttribDivisor(i, div); };
  const layout = () => { attr(0, 3, STRIDE, 0); attr(1, 3, STRIDE, 3); attr(2, 4, STRIDE, 6); attr(3, 2, STRIDE, 10); };
  const mesh = (data) => { const vao = gl.createVertexArray(); gl.bindVertexArray(vao); buffer(data); layout(); return { vao, n: data.length / STRIDE, solid: data.solid }; };
  const world = mesh(town()), parts = {};
  for (const [k, d] of Object.entries(movers())) { const o = mesh(d); o.inst = buffer(new Float32Array(8 * 24), gl.DYNAMIC_DRAW); attr(4, 4, 8, 0, 1); attr(5, 4, 8, 4, 1); o.count = 0; parts[k] = o; }
  const cap = capsule(), capB = buffer(cap), flock = (size, usage) => { const vao = gl.createVertexArray(); gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, capB); attr(0, 3, 3, 0); const inst = buffer(new Float32Array(size), usage); attr(1, 4, 10, 0, 1); attr(2, 4, 10, 4, 1); attr(3, 2, 10, 8, 1); return { vao, inst, n: cap.length / 3, count: 0 }; };
  const crowdData = []; for (const p of audience) body(p, crowdData);
  const crowd = flock(crowdData.length, gl.STATIC_DRAW); gl.bindBuffer(gl.ARRAY_BUFFER, crowd.inst); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(crowdData), gl.STATIC_DRAW); crowd.count = crowdData.length / 10;
  const walkers = flock(200 * 24 * 10, gl.DYNAMIC_DRAW), full = gl.createVertexArray(); gl.bindVertexArray(full); buffer(new Float32Array([-1, -1, 3, -1, -1, 3])); attr(0, 2, 2, 0);

  const cube = gl.createVertexArray(); gl.bindVertexArray(cube); buffer(new Float32Array([[0, 0, 0, 0, 1, 0, 1, 1, 0, 1, 0, 0], [0, 0, 1, 1, 0, 1, 1, 1, 1, 0, 1, 1], [0, 0, 0, 0, 0, 1, 0, 1, 1, 0, 1, 0], [1, 0, 0, 1, 1, 0, 1, 1, 1, 1, 0, 1], [0, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1], [0, 1, 0, 0, 1, 1, 1, 1, 1, 1, 1, 0]].flatMap((q) => [0, 1, 2, 0, 2, 3].flatMap((i) => q.slice(i * 3, i * 3 + 3))))); attr(0, 3, 3, 0);

  // rigged people: joint rows, and one instanced draw per body and level of detail
  let cast = null, bonesT, propV; const instData = (b, a) => { gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(a), gl.DYNAMIC_DRAW); };
  const ready = () => {
    if (bonesT) return; bonesT = tex(10, gl.NEAREST); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, people.N * 3, 128);
    const v = [], box = [[.0, 1, 2, 3], [5, 4, 7, 6], [4, 0, 3, 7], [1, 5, 6, 2], [3, 2, 6, 7], [4, 5, 1, 0]], K = PHONE, p = Array.from({ length: 8 }, (_, i) => [K[0] + ((i + 1) % 4 < 2 ? -1 : 1) * .073, K[1] + (i < 4 ? -.0045 : .0045), K[2] + (i % 4 < 2 ? -1 : 1) * .036]);
    for (const f of box) { const a = p[f[0]], n = nrm(crs(sub(p[f[1]], a), sub(p[f[3]], a))); for (const i of [0, 1, 2, 0, 2, 3]) v.push(...p[f[i]], ...n); }
    propV = gl.createVertexArray(); gl.bindVertexArray(propV); buffer(new Float32Array(v)); attr(0, 3, 6, 0); attr(1, 3, 6, 3); propV.inst = buffer(new Float32Array(8), gl.DYNAMIC_DRAW); attr(6, 4, 8, 0, 1); attr(7, 4, 8, 4, 1); gl.bindVertexArray(null);
    blank = tex(9); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([40, 40, 40, 255])); flatN = tex(9); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([128, 128, 255, 255]));
  }; let blank, flatN;
  const bind = (u, t) => { gl.activeTexture(gl.TEXTURE0 + u); gl.bindTexture(gl.TEXTURE_2D, t); };
  const uploadCast = () => { bind(10, bonesT); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, people.N * 3, cast.used, gl.RGBA, gl.FLOAT, cast.rows); for (const k in people.bodies) { const b = people.bodies[k]; b.list.forEach((l, i) => { if (l.length) instData(b.inst[i], l); }); } if (cast.prop) instData(propV.inst, cast.prop); };
  const drawCast = (color) => {
    for (const hair of [false, true]) {
      if (!color) { use(hair ? P.hairD : P.skinD); mat('uVP', dynM); if (hair) unit('uBase', 11); } else f('uHair', hair ? 1 : 0); unit('uBones', 10);
      for (const k in people.bodies) { const b = people.bodies[k]; b.list.forEach((l, i) => { if (!l.length) return; for (const p of b.lod[i]) if (p.hair === hair) { if (color || hair) { bind(11, b.base); if (color) bind(12, b.normal); } gl.bindVertexArray(p.vao); gl.drawElementsInstanced(gl.TRIANGLES, p.n, p.type, p.off, l.length / 8); } }); }
      if (!hair && cast.prop) { if (color) { bind(11, blank); bind(12, flatN); } gl.bindVertexArray(propV); gl.vertexAttrib4f(2, .1, .1, 0, 0); gl.vertexAttrib4f(3, 0, 0, 0, 0); gl.vertexAttrib4f(4, 1, 0, 0, 0); gl.vertexAttrib4f(5, 1, 1, 1, 1); gl.drawArraysInstanced(gl.TRIANGLES, 0, 36, 1); }
    }
  };

  /* textures */
  const tex = (u, filter = gl.LINEAR, wrap = gl.CLAMP_TO_EDGE) => { const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + u); gl.bindTexture(gl.TEXTURE_2D, t); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, filter], [gl.TEXTURE_MAG_FILTER, filter === gl.NEAREST ? filter : gl.LINEAR], [gl.TEXTURE_WRAP_S, wrap], [gl.TEXTURE_WRAP_T, wrap]]) gl.texParameteri(gl.TEXTURE_2D, k, v); return t; };
  const depthMap = (u, w, h, compare) => { const t = tex(u, compare ? gl.LINEAR : gl.NEAREST); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, w, h); if (compare) { gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL); } const b = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, b); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, t, 0); gl.drawBuffers([gl.NONE]); return { b, w, h, t }; };
  const SS = phone ? 3072 : 4096, DS = phone ? 1536 : 2048;
  const shS = depthMap(0, SS, SS, true), shD = depthMap(1, DS, DS, true);
  tex(3, gl.LINEAR_MIPMAP_LINEAR, gl.REPEAT); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 256, 0, gl.RGBA, gl.UNSIGNED_BYTE, noise(256)); gl.generateMipmap(gl.TEXTURE_2D);
  const an = gl.getExtension('EXT_texture_filter_anisotropic'); if (an) gl.texParameterf(gl.TEXTURE_2D, an.TEXTURE_MAX_ANISOTROPY_EXT, 4);
  const screenT = tex(4, gl.LINEAR_MIPMAP_LINEAR); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); gl.generateMipmap(gl.TEXTURE_2D); if (an) gl.texParameterf(gl.TEXTURE_2D, an.TEXTURE_MAX_ANISOTROPY_EXT, 4);

  const drawWorld = (n = world.n) => { gl.bindVertexArray(world.vao); f('uInst', 0); f('uFlap', 0); gl.vertexAttrib4f(4, 0, 0, 0, 0); gl.vertexAttrib4f(5, 0, 0, 0, 0); gl.drawArrays(gl.TRIANGLES, 0, n); };
  const drawParts = () => { f('uInst', 1); for (const k in parts) { const p = parts[k]; if (!p.count) continue; f('uFlap', k === 'gull' ? 1 : 0); gl.bindVertexArray(p.vao); gl.drawArraysInstanced(gl.TRIANGLES, 0, p.n, p.count); } };
  const drawPeople = (glow, all) => { for (const p of cast?.crowd ? [walkers] : [walkers, crowd]) { f('uGlow', p === crowd ? glow : 0); gl.bindVertexArray(p.vao); gl.drawArraysInstanced(gl.TRIANGLES, 0, p.n, all && p.all || p.count); } };

  /* baked once: sun shadows of everything that stands still, and the height map */
  const sunView = look(SUN.map((v) => v * 200), [0, 0, 0]);
  const fit = (pts, pad = 0) => { let b = [1e9, -1e9, 1e9, -1e9, 1e9, -1e9]; for (const p of pts) for (let i = 0; i < 3; i++) { const v = sunView[i] * p[0] + sunView[4 + i] * p[1] + sunView[8 + i] * p[2] + sunView[12 + i]; b[i * 2] = Math.min(b[i * 2], v); b[i * 2 + 1] = Math.max(b[i * 2 + 1], v); } return mul(ortho(b[0] - pad, b[1] + pad, b[2] - pad, b[3] + pad, -b[5] - 60, -b[4] + 10), sunView); };
  const corners = (x0, x1, y0, y1, z0, z1) => [x0, x1].flatMap((x) => [y0, y1].flatMap((y) => [z0, z1].map((z) => [x, y, z])));
  const sunM = fit(corners(-112, 134, -2, 26, -128, 30)); let dynM = sunM;
  let baked = false;
  const bake = () => {
    gl.enable(gl.DEPTH_TEST); gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1.6, 3); use(P.meshD);
    gl.bindFramebuffer(gl.FRAMEBUFFER, shS.b); gl.viewport(0, 0, SS, SS); gl.clear(gl.DEPTH_BUFFER_BIT); mat('uVP', sunM); drawWorld();
    gl.disable(gl.POLYGON_OFFSET_FILL);
    const B = BOUNDS, n = 1024, d = depthMap(6, n, n, false); gl.viewport(0, 0, n, n); gl.clear(gl.DEPTH_BUFFER_BIT);
    // looking straight down, x to the right and z up the texture
    const dn = new Float32Array([2 / (B.x1 - B.x0), 0, 0, 0, 0, 0, -2 / 70, 0, 0, 2 / (B.z1 - B.z0), 0, 0, -(B.x1 + B.x0) / (B.x1 - B.x0), -(B.z1 + B.z0) / (B.z1 - B.z0), 50 / 70, 1]);
    mat('uVP', dn); drawWorld();
    tex(2); gl.texImage2D(gl.TEXTURE_2D, 0, half ? gl.RGBA16F : gl.RGBA8, n, n, 0, gl.RGBA, half ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE, null);
    const b = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, b); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, gl.getParameter(gl.TEXTURE_BINDING_2D), 0);
    gl.disable(gl.DEPTH_TEST); use(P.top); unit('uD', 6); f('uPx', 1 / (B.x1 - B.x0), 1 / (B.z1 - B.z0)); gl.bindVertexArray(full); gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.deleteTexture(d.t); gl.deleteFramebuffer(d.b); baked = true;
  };

  /* the picture itself */
  let W = 0, Hh = 0, ms, rs, cT, dT; const samples = Math.min(4, gl.getParameter(gl.MAX_SAMPLES));
  const resize = (w, h) => {
    if (w === W && h === Hh) return; W = canvas.width = w; Hh = canvas.height = h;
    if (ms) { gl.deleteFramebuffer(ms.b); gl.deleteFramebuffer(rs); gl.deleteRenderbuffer(ms.c); gl.deleteRenderbuffer(ms.d); gl.deleteTexture(cT); gl.deleteTexture(dT); }
    const rb = (fmt) => { const r = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, r); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, fmt, w, h); return r; };
    ms = { b: gl.createFramebuffer(), c: rb(gl.RGBA8), d: rb(gl.DEPTH_COMPONENT24) }; gl.bindFramebuffer(gl.FRAMEBUFFER, ms.b);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, ms.c); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, ms.d);
    cT = tex(5); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null); rs = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, rs); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, cT, 0);
    dT = tex(13, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, w, h); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, dT, 0);
  };

  // bright spots bleed a little, as they do in a real lens
  const pool = {}; const target = (k, u, w, h) => { let q = pool[k]; if (!q || q.w !== w || q.h !== h) { if (q) { gl.deleteTexture(q.t); gl.deleteFramebuffer(q.b); } const t = tex(u); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null); const b = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, b); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); q = pool[k] = { t, b, w, h }; } return q; };
  const pass = (src, dst, dx, dy, cut) => { gl.bindFramebuffer(gl.FRAMEBUFFER, dst.b); gl.viewport(0, 0, dst.w, dst.h); unit('uC', src); f('uDir', dx, dy); f('uCut', cut); gl.drawArrays(gl.TRIANGLES, 0, 3); };
  const lens = (v) => { const n = Math.max(.15, v.dist * .04), fr = 620, th = Math.tan(v.fov / 2); unit('uZ', 13); f('uLens', th * W / Hh, th, ...v.shift); f('uAB', (fr + n) / (n - fr), 2 * fr * n / (n - fr)); };
  const onto = (t) => { gl.bindFramebuffer(gl.FRAMEBUFFER, t.b); gl.viewport(0, 0, t.w, t.h); };
  const occlude = (v) => {
    gl.disable(gl.DEPTH_TEST); gl.bindVertexArray(full); const w = Math.ceil(W / 2), h = Math.ceil(Hh / 2), a = target('ao', 14, w, h), m = target('mix', 15, W, Hh);
    use(P.ao); lens(v); f('uPx', 1 / W, 1 / Hh); f('uR', .42); onto(a); gl.drawArrays(gl.TRIANGLES, 0, 3);
    use(P.mix); lens(v); unit('uC', 5); unit('uAO', 14); f('uHalf', 1 / w, 1 / h); onto(m); gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
  const deep = (v) => {
    const w = Math.ceil(W / 2), h = Math.ceil(Hh / 2), a = target('half', 16, w, h), b = target('bokeh', 17, w, h);
    use(P.half); lens(v); unit('uC', 15); f('uFoc', v.dist, v.blur); f('uPx', 1 / W, 1 / Hh); onto(a); gl.drawArrays(gl.TRIANGLES, 0, 3);
    use(P.bokeh); unit('uC', 16); f('uPx', 1 / w, 1 / h); f('uR', Hh * .0075); onto(b); gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
  // the evening sky as a small picture, for things that shine
  let envK = 0; tex(19); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([90, 90, 90, 255]));
  const evening = async () => { const q = await fetch(new URL('../assets/sky.webp', import.meta.url)); if (!q.ok) return; const img = await createImageBitmap(await q.blob()), t = tex(9, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img); gl.generateMipmap(gl.TEXTURE_2D); bind(19, t); envK = 1; };
  // the street upside down, small, with height above the ground in the fourth channel
  const DIV = phone ? 4 : 3, clamp01 = (x) => Math.min(1, Math.max(0, x)); let wetT = null;
  const reflect = (VP, eye, light, sky) => {
    const w = Math.ceil(W / DIV), h = Math.ceil(Hh / DIV);
    if (wetT?.w !== w || wetT.h !== h) {
      if (wetT) { gl.deleteTexture(wetT.t); gl.deleteFramebuffer(wetT.b); gl.deleteRenderbuffer(wetT.d); } const t = tex(18, gl.LINEAR_MIPMAP_LINEAR), b = gl.createFramebuffer(), d = gl.createRenderbuffer(); gl.texStorage2D(gl.TEXTURE_2D, Math.floor(Math.log2(Math.max(w, h))) + 1, gl.RGBA8, w, h);
      gl.bindRenderbuffer(gl.RENDERBUFFER, d); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h); gl.bindFramebuffer(gl.FRAMEBUFFER, b); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, d); wetT = { t, b, d, w, h };
    }
    const M2 = VP.slice(), e = [eye[0], -eye[1], eye[2]]; for (let i = 4; i < 8; i++) M2[i] *= -1;
    gl.bindFramebuffer(gl.FRAMEBUFFER, wetT.b); gl.viewport(0, 0, w, h); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.frontFace(gl.CW); gl.depthFunc(gl.LEQUAL);
    if (cast) { light(P.skinR, M2, e); drawCast(true); } light(P.meshR, M2, e); drawParts(); drawWorld();
    gl.frontFace(gl.CCW); gl.colorMask(true, true, true, false); sky(-1); gl.colorMask(true, true, true, true); bind(18, wetT.t); gl.generateMipmap(gl.TEXTURE_2D);
  };
  const glowPass = () => {
    const w = Math.ceil(W / 5), h = Math.ceil(Hh / 5), a = target('a', 7, w, h), b = target('b', 8, w, h); gl.disable(gl.DEPTH_TEST); use(P.glow); gl.bindVertexArray(full);
    pass(5, a, 1.1 / w, 0, .74); pass(7, b, 0, 1.1 / h, 0); pass(8, a, 2.8 / w, 0, 0); gl.enable(gl.BLEND); gl.blendFunc(gl.CONSTANT_ALPHA, gl.CONSTANT_ALPHA); gl.blendColor(0, 0, 0, .55); pass(7, b, 0, 2.8 / h, 0); gl.disable(gl.BLEND);
  };

  // who is close enough to be traced properly
  let near = []; const R = [[-.74, -.03, -.42], [.68, 1.95, .42]], S = [[-.36, -.03, -.44], [.64, 1.95, .44]], REACH = { walk: R, phone: R, stand: S, talk: S, sit: [[-.36, -.5, -.42], [.8, 1.1, .42]], ride: [[-.5, 0, -.42], [.62, 1.95, .42]] };
  const figures = (v) => {
    gl.bindVertexArray(cube); gl.enable(gl.CULL_FACE); gl.cullFace(gl.FRONT); gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE); f('uPxl', 2 * Math.tan(v.fov / 2) / Hh);
    for (const p of near) {
      const o = pose(p), a = []; for (const l of o.legs) a.push(...l.flat()); for (const r of o.arms) a.push(...r.flat()); a.push(...o.head, o.sh, o.hip, o.lean, p.pose === 'ride' ? -.15 : 0, 0, 0);
      const [lo, hi] = REACH[p.pose]; f('uLo', ...lo); f('uHi', ...hi); gl.uniform3fv(L('J[0]'), a); f('uPose', p.x, p.y || 0, p.z, p.yaw); f('uK', p.h / 1.78); f('uTone', p.top, p.legs, p.skin, p.hair); f('uStyle', p.coat ? 1 : 0, p.long ? 1 : 0, p.pose === 'phone' ? 1 : 0, p.bag ? 1 : 0); f('uGlow', v.glow(p)); gl.drawArrays(gl.TRIANGLES, 0, 36);
    }
    gl.disable(gl.CULL_FACE); gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);
  };

  const upload = (glow) => {
    const groups = {}; for (const k in parts) groups[k] = [];
    const buf = [];
    for (const a of agents) {
      const h = glow(a);
      if (a.kind === 'person') { if (!cast?.drawn.has(a) && !near.includes(a)) body(a, buf, h); continue; }
      groups[a.kind].push(a.x, a.y || 0, a.z, a.yaw, a.tone ?? .5, h, a.phase || 0, a.lane === undefined ? 0 : -a.x * a.dir / (a.kind === 'bus' ? .48 : .34) % 6.28319);
    }
    const solo = buf.length / 10; for (const a of near) body(a, buf, 0);   // drawn into shadows only
    groups.car.forEach((v, i) => { if (i % 8 === 1) groups.car[i] = -.12; }); for (const k of ['van', 'bus']) groups[k].forEach((v, i) => { if (i % 8 === 1) groups[k][i] = -.12; });
    const lap = cast?.drawn.has(me) ? [.375, .345] : [.43, .235]; groups.laptop.push(me.x + Math.cos(me.yaw) * lap[0], lap[1], me.z - Math.sin(me.yaw) * lap[0], me.yaw, .5, glow(me), 0, 0);
    for (const k in parts) { const g = groups[k]; parts[k].count = g.length / 8; if (g.length) { gl.bindBuffer(gl.ARRAY_BUFFER, parts[k].inst); gl.bufferSubData(gl.ARRAY_BUFFER, 0, new Float32Array(g)); } }
    gl.bindBuffer(gl.ARRAY_BUFFER, walkers.inst); gl.bufferSubData(gl.ARRAY_BUFFER, 0, new Float32Array(buf)); walkers.count = solo; walkers.all = buf.length / 10;
  };

  const api = {
    gl, resize, size: () => [W, Hh],
    ready: () => { for (const j of jobs) j(); }, people, load: () => { later(); evening().catch(() => {}); return load(gl); },
    screen(source) { gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, screenT); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source); gl.generateMipmap(gl.TEXTURE_2D); },
    // view: eye, target, fov, shift (where on screen the target sits), blur, scan [x, z, radius, width]
    matrix(v) {
      const a = W / Hh, t = 1 / Math.tan(v.fov / 2), n = Math.max(.15, v.dist * .04), fr = 620;
      const p = new Float32Array([t / a, 0, 0, 0, 0, t, 0, 0, -v.shift[0], -v.shift[1], (fr + n) / (n - fr), -1, 0, 0, 2 * fr * n / (n - fr), 0]);
      return mul(p, look(v.eye, v.target));
    },
    draw(v) {
      if (!baked) bake(); const close = v.dist < 75 && built();
      const far = (a) => Math.hypot(a.x - v.eye[0], (a.y || 0) + 1 - v.eye[1], a.z - v.eye[2]);
      cast = people.ready && close ? (ready(), stage(v, v.glow)) : null; if (cast) uploadCast();
      near = v.dist > 34 ? [] : agents.filter((a) => a.kind === 'person' && !cast?.drawn.has(a) && far(a) < (a.fine ? 26 : 8)).sort((a, b) => far(a) - far(b)).slice(0, v.most ?? 5);
      upload(v.glow); const VP = v.vp;
      // shadows of moving things, fitted tightly around what the camera looks at
      const r = Math.min(120, v.dist * .95), t = v.target; dynM = v.dist > 90 ? sunM : fit(corners(t[0] - r, t[0] + r, -2, Math.min(24, 3 + r), t[2] - r, t[2] + r * .8));
      gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1.4, 2);
      gl.bindFramebuffer(gl.FRAMEBUFFER, shD.b); gl.viewport(0, 0, DS, DS); gl.clear(gl.DEPTH_BUFFER_BIT);
      use(P.meshD); mat('uVP', dynM); drawParts(); use(P.bodyD); mat('uVP', dynM); drawPeople(0, true); if (cast) drawCast(false); gl.disable(gl.POLYGON_OFFSET_FILL);
      const B = BOUNDS, beams = new Float32Array(48).fill(999); let bi = 0; for (const a of agents) if (a.lane !== undefined) { beams[bi++] = a.x + a.dir * a.len / 2; beams[bi++] = a.z; beams[bi++] = a.dir; beams[bi++] = a.len / 2; }
      const prints = new Float32Array(64); (cast?.prints || []).forEach((q, i) => prints.set(q.slice(1), i * 4));
      const light = (q, VP, eye) => {
        use(q); mat('uVP', VP); mat('uSM', sunM); mat('uDM', dynM); f('uEye', ...eye); f('uSun', ...SUN); f('uT', v.time); f('uBeam', v.beam ?? 1); f('uNear', wetK); f('uEnvK', envK); unit('uEnv', 19); gl.uniform4fv(L('uCars[0]'), beams); gl.uniform4fv(L('uFeet[0]'), prints); gl.uniform1i(L('uFeetN'), cast?.prints.length || 0); f('uScan', ...v.scan); f('uDof', v.blur, v.dist, v.expose); f('uTopBox', B.x0, B.z0, 1 / (B.x1 - B.x0), 1 / (B.z1 - B.z0));
        unit('uShS', 0); unit('uShD', 1); unit('uTop', 2); unit('uNoise', 3); unit('uScreen', 4); if (q === P.skin || q === P.skinR) { unit('uBase', 11); unit('uNormal', 12); }
      };
      const z = nrm(sub(v.eye, v.target)), x = nrm(crs([0, 1, 0], z)), y = crs(z, x), th = Math.tan(v.fov / 2), aw = th * W / Hh;
      const sky = (up) => { use(P.sky); gl.uniformMatrix3fv(L('uRay'), false, [...x.map((k) => k * aw), ...y.map((k) => k * th), ...x.map((k, i) => -k * aw * v.shift[0] - y[i] * th * v.shift[1] - z[i])].map((k, i) => i % 3 === 1 ? k * up : k)); f('uSun', ...SUN); f('uDof', v.blur, 0, v.expose); unit('uNoise', 3); gl.bindVertexArray(full); gl.drawArrays(gl.TRIANGLES, 0, 3); };
      const wetK = close ? clamp01((75 - v.dist) / 7) : 0; if (wetK) reflect(VP, v.eye, light, sky);
      gl.bindFramebuffer(gl.FRAMEBUFFER, ms.b); gl.viewport(0, 0, W, Hh); gl.clearColor(.1, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      // depth first, so that every pixel is only lit once
      gl.colorMask(false, false, false, false); use(P.meshD); mat('uVP', VP); drawParts(); drawWorld(world.solid); gl.colorMask(true, true, true, true); gl.depthFunc(gl.LEQUAL);
      for (const q of [near.length && P.fig, cast && P.skin, P.body, P.mesh].filter(Boolean)) {
        light(q, VP, v.eye); if (q === P.mesh || q === P.body) { unit('uWet', 18); f('uRef', 0, Hh / DIV, wetK, 0); }
        if (q === P.body) drawPeople(v.crowd); else if (q === P.fig) figures(v); else if (q === P.skin) drawCast(true); else { drawParts(); drawWorld(); }
      }
      sky(1);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, ms.b); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, rs); gl.blitFramebuffer(0, 0, W, Hh, 0, 0, W, Hh, gl.COLOR_BUFFER_BIT | (close ? gl.DEPTH_BUFFER_BIT : 0), gl.NEAREST);
      gl.invalidateFramebuffer(gl.READ_FRAMEBUFFER, [gl.COLOR_ATTACHMENT0, gl.DEPTH_ATTACHMENT]);
      const soft = close && v.blur > .02; if (close) occlude(v); if (soft) deep(v); glowPass(); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, W, Hh); use(P.post); unit('uC', close ? 15 : 5); unit('uG', 8); unit('uB', 17); lens(v); f('uFoc', v.dist, v.blur); f('uDeep', soft ? 1 : 0); f('uPx', 1 / W, 1 / Hh); f('uT', v.time); f('uBlur', v.blur * Hh / 1000); f('uFade', v.fade); f('uAcc', ...accent);
      gl.bindVertexArray(full); gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    info: () => ({ tris: Math.round((world.n + Object.values(parts).reduce((s, p) => s + p.n * p.count, 0) + cap.length / 3 * (walkers.count + crowd.count)) / 3), W, Hh }),
  };
  return api;
}

// tileable smooth noise, four channels, four octaves
function noise(n) {
  const out = new Uint8Array(n * n * 4); let s = 11; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let c = 0; c < 4; c++) {
    const sum = new Float32Array(n * n);
    for (let o = 0, g = 8, a = .5; o < 4; o++, g *= 2, a *= .55) {
      const lat = Float32Array.from({ length: g * g }, r), k = n / g;
      for (let y = 0; y < n; y++) { const fy = y / k, y0 = fy | 0, ty = fy - y0, sy = ty * ty * ty * (ty * (ty * 6 - 15) + 10), y1 = (y0 + 1) % g; for (let x = 0; x < n; x++) { const fx = x / k, x0 = fx | 0, tx = fx - x0, sx = tx * tx * tx * (tx * (tx * 6 - 15) + 10), x1 = (x0 + 1) % g; const p = lat[y0 * g + x0], q = lat[y0 * g + x1], u = lat[y1 * g + x0], v = lat[y1 * g + x1]; sum[y * n + x] += a * (p + (q - p) * sx + (u + (v - u) * sx - p - (q - p) * sx) * sy); } }
    }
    let lo = 9, hi = -9; for (const v of sum) { if (v < lo) lo = v; if (v > hi) hi = v; }
    for (let i = 0; i < sum.length; i++) out[i * 4 + c] = (sum[i] - lo) / (hi - lo) * 255;
  }
  return out;
}
