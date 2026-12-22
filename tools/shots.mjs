// Same angles every time, for before and after: node tools/chrome.mjs tools/shots.mjs
// OUT = folder for the pictures. MEASURE=1 also writes measure.json (run that one alone, or the numbers are wrong).
import { mkdirSync, writeFileSync } from 'node:fs';
const OUT = process.env.OUT || 'compare/now', URL = process.env.URL || 'http://localhost:4560/'; mkdirSync(OUT, { recursive: true });
const ready = async (p) => { for (let i = 0; i < 200; i++) { if (await p.js('!!window.harbour')) return; await p.wait(50); } throw Error('the scene never started'); };
export default async (p) => {
  const shot = async (name) => { await p.wait(700); const m = await p.send('Page.captureScreenshot', { format: 'jpeg', quality: 88 }); writeFileSync(`${OUT}/${name}.jpg`, Buffer.from(m.result.data, 'base64')); };
  const out = { gpu: '', load: {}, scenes: {} };
  for (const [size, w, h, dpr, mobile] of [['desktop', 1440, 860, 2, false], ['phone', 390, 844, 3, true]]) {
    await p.size(w, h, dpr, mobile); await p.go(URL); await ready(p);
    if (process.env.MEASURE) {
      await p.wait(3500); out.gpu = await p.js(`(()=>{const g=harbour.cam.gl,e=g.getExtension('WEBGL_debug_renderer_info');return g.getParameter(e.UNMASKED_RENDERER_WEBGL)})()`);
      out.load[size] = JSON.parse(await p.js(`JSON.stringify({readyMs:Math.round(performance.getEntriesByName('harbour')[0].startTime),files:performance.getEntriesByType('navigation').concat(performance.getEntriesByType('resource')).map(e=>[e.name.split('/').pop()||'index.html',e.decodedBodySize])})`));
      for (const s of ['home', 'livedeck', 'dictation', 'translator']) {
        await p.js(`harbour.go('${s}')`); await p.wait(3200);
        out.scenes[`${size} ${s}`] = JSON.parse(await p.js(`await new Promise(done=>{const a=[];let l=performance.now(),s=l;const f=()=>{const n=performance.now();a.push(n-l);l=n;if(n-s<2000)return requestAnimationFrame(f);a.sort((x,y)=>x-y);harbour.held=true;const g=harbour.cam.gl,px=new Uint8Array(4),b=[];for(let i=0;i<20;i++){const t=performance.now();harbour.cam.draw(harbour.view);g.readPixels(0,0,1,1,g.RGBA,g.UNSIGNED_BYTE,px);b.push(performance.now()-t)}b.sort((x,y)=>x-y);harbour.held=false;done(JSON.stringify({fps:Math.round(1000*a.length/(l-s)),p95ms:Math.round(a[a.length*.95|0]),drawMs:+b[10].toFixed(1),scale:harbour.scale}))};requestAnimationFrame(f)})`));
      }
      continue;
    }
    await p.js('harbour.held=true;harbour.run(12);1'); await shot(`${size}-home`);
    for (const s of ['livedeck', 'dictation', 'translator']) { await p.js(`harbour.go('${s}');harbour.run(4);1`); await p.wait(size === 'desktop' ? 5200 : 4600); await p.js('harbour.run(.1);1'); await shot(`${size}-${s}`); }
    if (size === 'desktop') { await p.js(`harbour.go('home');harbour.run(3);harbour.go('follow',harbour.me);harbour.run(4);1`); await shot('desktop-me'); await p.js(`harbour.go('home');harbour.run(3);harbour.go('follow',harbour.agents.find(a=>a.kind==='car'&&a.x>-60&&a.x<20));harbour.run(3);1`); await shot('desktop-car'); }
  }
  if (process.env.MEASURE) { writeFileSync(`${OUT}/measure.json`, JSON.stringify(out, null, 1)); console.log(JSON.stringify(out)); }
};
