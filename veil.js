// Drifting fog over the header photo: the same veils as the 3D version, with
// nothing else drawn, so the photo shows through where the fog is thin.
const canvas = document.getElementById('sky');
const gl = canvas.getContext('webgl', { premultipliedAlpha: true, alpha: true });
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

if (gl) {
  const vs = 'attribute vec2 p; void main(){ gl_Position = vec4(p, 0., 1.); }';
  const fs = `
precision highp float;
uniform vec2 R; uniform float T;
float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float n2(vec2 p){
  vec2 i = floor(p), f = fract(p); vec2 u = f*f*(3.-2.*f);
  return mix(mix(h21(i), h21(i+vec2(1,0)), u.x), mix(h21(i+vec2(0,1)), h21(i+vec2(1,1)), u.x), u.y);
}
float fbm(vec2 p){ float s = 0., a = .5; for (int i = 0; i < 5; i++){ s += a*n2(p); p = p*2.02 + vec2(1.7, 9.2); a *= .5; } return s; }
const vec3 FOG = vec3(.827, .827, .816);
void main(){
  vec2 uv = gl_FragCoord.xy / R.y;
  float sp = 4.;   // a breeze: faster drift
  float v = fbm(vec2(uv.x*1.3 + T*.01*sp, uv.y*2.4 - T*.003*sp) + fbm(uv*2. + T*.005*sp));
  float veil = smoothstep(.45, .85, v) * mix(.55, .15, smoothstep(0., .8, uv.y));
  // denser patches carried along by the breeze, so the movement shows
  float br = fbm(vec2(uv.x*1.1 - T*.09, uv.y*2.6 + T*.01) + .7*fbm(uv*1.7 + T*.03));
  veil = max(veil, smoothstep(.48, .78, br) * .62);
  float low = (1. - smoothstep(0., .24, gl_FragCoord.y / R.y)) * .65;
  float sx = gl_FragCoord.x / R.x;
  float bank = (1. - smoothstep(.1, .48, sx + (v - .5)*.18)) * mix(.45, .7, smoothstep(.3, .7, uv.y));
  float a = max(max(veil, low), bank);
  a += (h21(gl_FragCoord.xy + fract(T)) - .5) / 255.;
  a = clamp(a, 0., 1.);
  // premultiplied output: iOS Safari composites the canvas as premultiplied either way
  gl_FragColor = vec4(FOG * a, a);
}`;
  const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); return o; };
  const prog = gl.createProgram();
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(prog); gl.useProgram(prog);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const uR = gl.getUniformLocation(prog, 'R'), uT = gl.getUniformLocation(prog, 'T');

  const resize = () => {
    const d = Math.min(devicePixelRatio || 1, 1.5);
    canvas.width = Math.round(canvas.clientWidth * d); canvas.height = Math.round(canvas.clientHeight * d);
    gl.viewport(0, 0, canvas.width, canvas.height);
  };
  const draw = (t) => { gl.uniform2f(uR, canvas.width, canvas.height); gl.uniform1f(uT, t); gl.drawArrays(gl.TRIANGLES, 0, 3); };
  resize(); draw(40);
  addEventListener('resize', () => { resize(); draw(40); });
  canvas.classList.add('ready');
  if (!still) {
    const t0 = performance.now() - 40000; let last = 0;
    const loop = (now) => {
      if (!document.hidden && now - last > 33) { draw((now - t0) / 1000); last = now; }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }
}
