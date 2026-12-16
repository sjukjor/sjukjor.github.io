// Mountain header for sjur.me: eroded heightmap (tools/terrain.py) rendered with
// three.js, Polyhaven rock/snow textures, baked soft shadows and AO, height fog
// and drifting veils. The scene is static apart from the fog.
import * as THREE from 'three';

const canvas = document.getElementById('sky');
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const small = Math.min(innerWidth, innerHeight) < 600;

const N = 1024;          // heightmap size
const S = small ? 384 : 512; // mesh resolution
const W = 9000;          // terrain width in metres
const H = 3400;          // relief in metres
const VIEW = { px: -1500, py: 1200, pz: 2600, tx: 400, ty: 1800, tz: -2400, fov: 30 };
const SUN = new THREE.Vector3(-0.62, 0.46, 0.42).normalize();

const fbmGLSL = `
float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float n2(vec2 p){
  vec2 i = floor(p), f = fract(p); vec2 u = f*f*(3.-2.*f);
  return mix(mix(h21(i), h21(i+vec2(1,0)), u.x), mix(h21(i+vec2(0,1)), h21(i+vec2(1,1)), u.x), u.y);
}
float fbm(vec2 p){ float s = 0., a = .5; for (int i = 0; i < 5; i++){ s += a*n2(p); p = p*2.02 + vec2(1.7, 9.2); a *= .5; } return s; }
const vec3 FOG = vec3(.827, .827, .816);
`;

async function load() {
  const [buf, rock, rockN, snow] = await Promise.all([
    fetch('assets/height.bin').then(r => { if (!r.ok) throw new Error('height'); return r.arrayBuffer(); }),
    tex('assets/rock.jpg', true), tex('assets/rock_nor.jpg', false), tex('assets/snow.jpg', true),
  ]);
  const h16 = new Uint16Array(buf);
  const hm = new Float32Array(N * N);
  for (let i = 0; i < N * N; i++) hm[i] = (h16[i] / 65535) * H;
  return { hm, rock, rockN, snow };
}

function tex(url, srgb) {
  return new THREE.TextureLoader().loadAsync(url).then(t => {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    return t;
  });
}

function sample(hm, u, v) {
  const x = Math.min(Math.max(u, 0), 1) * (N - 1), y = Math.min(Math.max(v, 0), 1) * (N - 1);
  const xi = Math.min(Math.floor(x), N - 2), yi = Math.min(Math.floor(y), N - 2);
  const fx = x - xi, fy = y - yi, i = yi * N + xi;
  return (hm[i] * (1 - fx) + hm[i + 1] * fx) * (1 - fy) + (hm[i + N] * (1 - fx) + hm[i + N + 1] * fx) * fy;
}

function terrainGeometry(hm) {
  const pos = new Float32Array(S * S * 3), uv = new Float32Array(S * S * 2);
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
    const k = j * S + i, u = i / (S - 1), v = j / (S - 1);
    pos[k * 3] = (u - 0.5) * W; pos[k * 3 + 1] = sample(hm, u, v); pos[k * 3 + 2] = (v - 0.5) * W;
    uv[k * 2] = u; uv[k * 2 + 1] = v;
  }
  const idx = new Uint32Array((S - 1) * (S - 1) * 6);
  let p = 0;
  for (let j = 0; j < S - 1; j++) for (let i = 0; i < S - 1; i++) {
    const a = j * S + i, b = a + 1, c = a + S, d = c + 1;
    idx[p++] = a; idx[p++] = c; idx[p++] = b; idx[p++] = b; idx[p++] = c; idx[p++] = d;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeBoundingSphere();
  return g;
}

function dataTex(data, n) {
  const t = new THREE.DataTexture(data, n, n, THREE.RGBAFormat);
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.needsUpdate = true;
  return t;
}

// per-texel normals from the full-resolution heightmap
function normalMap(hm) {
  const c = W / (N - 1), out = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const xl = Math.max(x - 1, 0), xr = Math.min(x + 1, N - 1), yu = Math.max(y - 1, 0), yd = Math.min(y + 1, N - 1);
    const dx = (hm[y * N + xr] - hm[y * N + xl]) / ((xr - xl) * c);
    const dz = (hm[yd * N + x] - hm[yu * N + x]) / ((yd - yu) * c);
    const l = Math.hypot(dx, 1, dz), k = (y * N + x) * 4;
    out[k] = (-dx / l * 0.5 + 0.5) * 255; out[k + 1] = (1 / l * 0.5 + 0.5) * 255;
    out[k + 2] = (-dz / l * 0.5 + 0.5) * 255; out[k + 3] = 255;
  }
  return dataTex(out, N);
}

// soft sun shadows (heightfield ray march) and two-scale AO, baked at half resolution
function lightMap(hm) {
  const M = N / 2, c = W / (M - 1), h = new Float32Array(M * M);
  for (let y = 0; y < M; y++) for (let x = 0; x < M; x++) {
    const i = y * 2 * N + x * 2;
    h[y * M + x] = (hm[i] + hm[i + 1] + hm[i + N] + hm[i + N + 1]) * 0.25;
  }
  let maxH = 0; for (const v of h) maxH = Math.max(maxH, v);
  const lxz = Math.hypot(SUN.x, SUN.z), sx = SUN.x / lxz, sz = SUN.z / lxz, rise = c * SUN.y / lxz;
  // summed-area table for AO blurs
  const sat = new Float64Array((M + 1) * (M + 1));
  for (let y = 0; y < M; y++) { let row = 0; for (let x = 0; x < M; x++) { row += h[y * M + x]; sat[(y + 1) * (M + 1) + x + 1] = sat[y * (M + 1) + x + 1] + row; } }
  const box = (x, y, r) => {
    const x0 = Math.max(x - r, 0), y0 = Math.max(y - r, 0), x1 = Math.min(x + r + 1, M), y1 = Math.min(y + r + 1, M);
    const s = sat[y1 * (M + 1) + x1] - sat[y0 * (M + 1) + x1] - sat[y1 * (M + 1) + x0] + sat[y0 * (M + 1) + x0];
    return s / ((x1 - x0) * (y1 - y0));
  };
  const out = new Uint8Array(M * M * 4);
  for (let y = 0; y < M; y++) for (let x = 0; x < M; x++) {
    const h0 = h[y * M + x];
    let s = 1, px = x, pz = y, ray = h0 + 4;
    for (let k = 1; k < 220; k++) {
      px += sx; pz += sz; ray += rise;
      if (ray > maxH || px < 0 || pz < 0 || px > M - 1 || pz > M - 1) break;
      const t = h[(pz | 0) * M + (px | 0)];
      s = Math.min(s, (ray - t) / (k * c) * 9);
      if (s <= 0) { s = 0; break; }
    }
    const ao1 = 1 - Math.min(Math.max(box(x, y, 4) - h0, 0) / 140, 0.6);
    const ao2 = 1 - Math.min(Math.max(box(x, y, 24) - h0, 0) / 700, 0.5);
    const k = (y * M + x) * 4;
    out[k] = Math.max(s, 0) * 255; out[k + 1] = ao1 * ao2 * 255; out[k + 3] = 255;
  }
  return dataTex(out, M);
}

const terrainVS = `
varying vec2 vUv; varying vec3 vW;
void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;

const terrainFS = `
uniform sampler2D nMap, lMap, rockT, rockN, snowT;
uniform vec3 sun, cam; uniform float T, H;
varying vec2 vUv; varying vec3 vW;
${fbmGLSL}
vec3 tri(sampler2D t, vec3 p, vec3 b, float s){
  return texture2D(t, p.zy*s).rgb*b.x + texture2D(t, p.xz*s).rgb*b.y + texture2D(t, p.xy*s).rgb*b.z;
}
// whiteout-blended triplanar normal mapping
vec3 triN(vec3 p, vec3 n, vec3 b, float s, float k){
  vec3 tx = texture2D(rockN, p.zy*s).xyz*2.-1., ty = texture2D(rockN, p.xz*s).xyz*2.-1., tz = texture2D(rockN, p.xy*s).xyz*2.-1.;
  tx.xy *= k; ty.xy *= k; tz.xy *= k;
  tx = vec3(tx.xy + n.zy, abs(tx.z)*n.x);
  ty = vec3(ty.xy + n.xz, abs(ty.z)*n.y);
  tz = vec3(tz.xy + n.xy, abs(tz.z)*n.z);
  return normalize(tx.zyx*b.x + ty.xzy*b.y + tz.xyz*b.z);
}
vec3 aces(vec3 x){ return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14), 0., 1.); }
void main(){
  vec3 Ng = normalize(texture2D(nMap, vUv).xyz*2.-1.);
  vec3 b = pow(abs(Ng), vec3(4.)); b /= b.x + b.y + b.z;
  // rock relief at two scales: big blocks first, then fine cracks on top
  vec3 Nb = triN(vW, Ng, b, 1./240., 1.4);
  vec3 N = triN(vW, Nb, b, 1./60., 1.1);
  vec2 L = texture2D(lMap, vUv).rg;
  float alt = vW.y / H;

  vec3 rock = tri(rockT, vW, b, 1./60.) * (tri(rockT, vW, b, 1./240.)*1.2 + .15);
  float lum = dot(rock, vec3(.3,.59,.11));
  rock = vec3(lum) * vec3(.80, .86, .95) * .95;

  // hoarfrost: powder settles on every upward-facing ledge of the rock,
  // thinner on steep walls and low down, heavier in sheltered gullies
  float nz = fbm(vW.xz/300.);
  float up = N.y*.6 + Nb.y*.4;
  float frost = smoothstep(.62, .97, up + (nz-.5)*.25);
  frost *= smoothstep(.05, .35, alt + (nz-.5)*.15) * mix(.35, 1., smoothstep(.55, .9, Ng.y));
  frost = clamp(frost + smoothstep(.85, .55, L.g)*.2*smoothstep(.15,.4,alt), 0., 1.) * .85;
  vec3 snowC = vec3(.83, .86, .9) * (.92 + .1*tri(snowT, vW, b, 1./25.).r);
  vec3 alb = mix(rock, snowC, frost);
  vec3 n = normalize(mix(N, Nb, frost*.5));

  vec3 sunC = vec3(1.0, .96, .9) * 2.3, skyC = vec3(.78, .83, .92) * .42;
  float dif = max(dot(n, sun), 0.) * L.r;
  vec3 col = alb * (sunC*dif + skyC*(.55 + .45*n.y)*L.g);
  col = aces(col * 1.15);
  col = pow(col, vec3(1./2.2));

  // aerial perspective with height falloff
  float d = length(vW - cam);
  float hAvg = max((vW.y + cam.y)*.5, 0.);
  float f = 1. - exp(-d * (1./8500.) * exp(-hAvg/1400.));
  // mist sitting in the valleys and drifting slowly
  float m = 1. - smoothstep(80., 900., vW.y);
  m *= .45 + .8*fbm(vW.xz/1800. + vec2(T*.012, T*.004));
  col = mix(col, FOG, clamp(max(f, m*.9), 0., 1.));
  gl_FragColor = vec4(col, 1.);
}`;

const quadVS = `void main(){ gl_Position = vec4(position.xy, 0., 1.); }`;

const skyFS = `
uniform vec2 R; uniform float T;
${fbmGLSL}
void main(){
  vec2 uv = gl_FragCoord.xy / R.y;
  vec3 c = mix(vec3(.85, .85, .83), vec3(.79, .79, .78), smoothstep(.3, 1., uv.y));
  float cl = fbm(vec2(uv.x*1.6 - T*.006, uv.y*3.2 + T*.002));
  c = mix(c, vec3(.88, .88, .865), smoothstep(.45, .8, cl)*.6);
  gl_FragColor = vec4(c, 1.);
}`;

// the veils from the first version, kept for the mood
const veilFS = `
uniform vec2 R; uniform float T;
${fbmGLSL}
void main(){
  vec2 uv = gl_FragCoord.xy / R.y;
  float v = fbm(vec2(uv.x*1.3 + T*.01, uv.y*2.4 - T*.003) + fbm(uv*2. + T*.005));
  float veil = smoothstep(.42, .82, v) * mix(.7, .2, smoothstep(0., .8, uv.y));
  float low = (1. - smoothstep(0., .26, gl_FragCoord.y / R.y)) * .7;
  // a bank of mist on the left keeps the text calm and readable
  float sx = gl_FragCoord.x / R.x;
  float bank = (1. - smoothstep(.12, .5, sx + (v - .5)*.18)) * mix(.55, .8, smoothstep(.3, .7, uv.y));
  bank *= mix(.75, 1., smoothstep(.8, 1.4, R.x / R.y));
  float a = max(max(veil, low), bank);
  a += (h21(gl_FragCoord.xy + fract(T)) - .5) / 255.;
  gl_FragColor = vec4(FOG, a);
}`;

function quad(fs, uniforms, order, blend) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  const m = new THREE.ShaderMaterial({ vertexShader: quadVS, fragmentShader: fs, uniforms, depthTest: false, depthWrite: false, transparent: blend });
  const mesh = new THREE.Mesh(g, m);
  mesh.frustumCulled = false; mesh.renderOrder = order;
  return mesh;
}

async function main() {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, small ? 1.5 : 1.75));
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace; // shaders write display values themselves
  renderer.autoClear = true;

  const { hm, rock, rockN, snow } = await load();
  rock.anisotropy = rockN.anisotropy = snow.anisotropy = renderer.capabilities.getMaxAnisotropy();

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 1, 50, 40000);
  const uT = { value: 0 }, uR = { value: new THREE.Vector2(1, 1) };

  const terrain = new THREE.Mesh(terrainGeometry(hm), new THREE.ShaderMaterial({
    vertexShader: terrainVS, fragmentShader: terrainFS,
    uniforms: {
      nMap: { value: normalMap(hm) }, lMap: { value: lightMap(hm) },
      rockT: { value: rock }, rockN: { value: rockN }, snowT: { value: snow },
      sun: { value: SUN }, cam: { value: camera.position }, T: uT, H: { value: H },
    },
  }));
  terrain.renderOrder = 1;
  scene.add(quad(skyFS, { R: uR, T: uT }, 0, false));
  scene.add(terrain);
  scene.add(quad(veilFS, { R: uR, T: uT }, 2, true));

  const frame = () => {
    const w = innerWidth, h = innerHeight, asp = w / h;
    renderer.setSize(w, h, false);
    uR.value.set(w * renderer.getPixelRatio(), h * renderer.getPixelRatio());
    // keep the horizontal view roughly constant; portrait screens look further right
    const hfov = 46 * Math.PI / 180;
    camera.fov = Math.min(Math.max(2 * Math.atan(Math.tan(hfov / 2) / asp) * 180 / Math.PI, 26), 62);
    camera.aspect = asp;
    const v = VIEW;
    camera.position.set(v.px, v.py, v.pz);
    camera.lookAt(v.tx, v.ty, v.tz);
    if (v.fov) camera.fov = v.fov;
    camera.updateProjectionMatrix();
  };
  frame();
  addEventListener('resize', () => { frame(); if (still) renderer.render(scene, camera); });

  const t0 = performance.now() - 40000;
  uT.value = 40;
  renderer.render(scene, camera);
  requestAnimationFrame(() => canvas.classList.add('ready'));

  if (!still) {
    let last = 0;
    renderer.setAnimationLoop((now) => {
      if (document.hidden || now - last < 33) return; // the fog moves slowly; 30 fps is plenty
      last = now; uT.value = (now - t0) / 1000;
      renderer.render(scene, camera);
    });
  }
}

main().catch(e => console.error('mountains:', e));
