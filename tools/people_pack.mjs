// Step 2 of 2: adds two coarser index lists per body, compresses with meshopt, and writes the textures as WebP in two sizes.
//   npm i @gltf-transform/core @gltf-transform/extensions @gltf-transform/functions meshoptimizer sharp
//   node tools/people_pack.mjs <folder from people_export.py> assets/people
import { NodeIO } from '@gltf-transform/core'; import { ALL_EXTENSIONS } from '@gltf-transform/extensions'; import { meshopt, resample, prune } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder, MeshoptSimplifier } from 'meshoptimizer'; import sharp from 'sharp'; import { readdirSync, mkdirSync, writeFileSync, statSync } from 'node:fs';
const [src, out] = process.argv.slice(2); mkdirSync(out, { recursive: true }); await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
for (const f of readdirSync(src).filter((f) => f.endsWith('.glb'))) {
  const name = f.slice(0, -4), doc = await io.read(`${src}/${f}`), root = doc.getRoot(), note = [];
  if (name === 'moves') await doc.transform(resample({ tolerance: 2e-4 }));
  else {
    const mesh = root.listMeshes()[0], [solid, hair] = mesh.listPrimitives(), pos = solid.getAttribute('POSITION').getArray(), nm = solid.getAttribute('NORMAL').getArray(), uv = solid.getAttribute('TEXCOORD_0').getArray(), n = pos.length / 3, extra = new Float32Array(n * 5);
    for (let i = 0; i < n; i++) extra.set([nm[i * 3], nm[i * 3 + 1], nm[i * 3 + 2], uv[i * 2], uv[i * 2 + 1]], i * 5);
    const idx = new Uint32Array(solid.getIndices().getArray()); note.push(idx.length / 3 + (hair ? hair.getIndices().getCount() / 3 : 0));
    for (const [k, tris] of [[1, 2200], [2, 650]]) {
      const [small, err] = MeshoptSimplifier.simplifyWithAttributes(idx, pos, 3, extra, 5, k === 1 ? [.25, .25, .25, .6, .6] : [.05, .05, .05, .15, .15], null, tris * 3, 1, k === 1 ? [] : ['Permissive']);
      const acc = doc.createAccessor(`lod${k}`).setType('SCALAR').setArray(new Uint32Array(small)).setBuffer(root.listBuffers()[0]), p = doc.createPrimitive().setIndices(acc).setMaterial(solid.getMaterial()); for (const s of solid.listSemantics()) p.setAttribute(s, solid.getAttribute(s));
      root.listScenes()[0].addChild(doc.createNode(`lod${k}`).setMesh(doc.createMesh(`lod${k}`).addPrimitive(p)).setSkin(root.listSkins()[0])); note.push(small.length / 3 + ` (${(err * 100).toFixed(1)}%)`);
    }
    for (const t of root.listTextures()) {
      const kind = t.getName() || (root.listTextures().indexOf(t) ? 'normal' : 'base'), [w] = t.getSize();
      for (const [s, k] of [['', 1], ['-s', .5]]) writeFileSync(`${out}/${name}-${kind}${s}.webp`, await sharp(t.getImage()).resize(Math.round(w * k)).webp({ quality: kind === 'base' ? 76 : 70, alphaQuality: 60, effort: 6, smartSubsample: kind !== 'base' }).toBuffer());
      t.dispose();                                             // the page picks the size, so the pictures stay beside the model
    }
  }
  await doc.transform(prune({ keepAttributes: true, keepLeaves: true }), meshopt({ encoder: MeshoptEncoder, level: 'high' }));
  const b = await io.writeBinary(doc); writeFileSync(`${out}/${name}.glb`, b); console.log(name, note.join(' / '), Math.round(b.length / 1000) + ' kB');
}
let t = 0, s = 0; for (const f of readdirSync(out)) { const z = statSync(`${out}/${f}`).size; if (!f.endsWith('-s.webp')) t += z; if (!/(base|normal)\.webp$/.test(f)) s += z; } console.log('total', Math.round(t / 1000), 'kB, on phones', Math.round(s / 1000), 'kB');
