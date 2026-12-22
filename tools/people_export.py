# Microsoft Rocketbox (MIT) -> glTF for the page. Step 1 of 2: python with bpy, numpy and pillow.
#   python -I tools/people_export.py <Rocketbox folder> <out folder> [name ...]
# Writes plain .glb files; tools/people_pack.mjs then adds coarser versions and compresses them.
# Frame: +x forward, +y up, +z to the person's right, metres. One body: 2 materials (solid, hair), one 1536x1024 atlas.
import bpy, sys, json, struct, io, os, glob
import numpy as np
from PIL import Image
from mathutils.bvhtree import BVHTree
from mathutils import Vector
SRC, OUT = sys.argv[1], sys.argv[2]; only = sys.argv[3:]; os.makedirs(OUT, exist_ok=True)
CAST = {'hoodie': 'Adults/Male_Adult_20', 'jacket': 'Adults/Male_Adult_07', 'cardigan': 'Adults/Female_Adult_09', 'tweed': 'Adults/Male_Adult_03', 'wrap': 'Adults/Female_Adult_14',
        'plaid': 'Professions/Delivery_Male_01', 'vest': 'Professions/Business_Male_04', 'boots': 'Adults/Female_Adult_07', 'bomber': 'Adults/Male_Adult_04'}
S, XY = 'all_animations_max_motextr_static/', 'all_animations_max_motextr_xy/'
# name: file, first frame, frames (0 = the whole clip, which already loops), frames per second kept
MOVES = {'walk_m': (XY + 'm_walk_neutral', 0, 0, 15), 'walk_f': (XY + 'f_walk_neutral', 0, 0, 15), 'phone': (S + 'm_cell_phone_talk_01', 300, 210, 10), 'talk': (S + 'f_gestic_talk_neutral_03', 420, 300, 15), 'talk_m': (S + 'm_gestic_talk_relaxed_01', 510, 270, 15),
         'listen_m': (S + 'm_gestic_listen_neutral_01', 60, 210, 10), 'listen_f': (S + 'f_gestic_listen_neutral_01', 60, 210, 10), 'idle_m': (S + 'm_idle_neutral_01', 30, 210, 10), 'idle_f': (S + 'f_idle_neutral_01', 30, 210, 10), 'sit': (S + 'm_sit_chair_idle_neutral_01', 60, 180, 10)}
M = np.array([[0, -1, 0], [0, 0, 1], [-1, 0, 0]], float)      # Blender (z up, facing -y) -> page
FACE = ['Eye', 'Lip', 'Tongue', 'Mouth', 'Masseter', 'Caninus', 'lip', 'Cheek', 'Eyebrow', 'Nose']
short = lambda n: n.replace('Bip01 ', '')
def load(f):
    bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.import_scene.fbx(filepath=f); return next(o for o in bpy.data.objects if o.type == 'ARMATURE')
def rot(m): u, _, v = np.linalg.svd(np.array(m)[:3, :3]); return M @ (u @ v)
def quat(m):
    t = np.trace(m)
    if t > 0: s = np.sqrt(t + 1) * 2; q = [(m[2, 1] - m[1, 2]) / s, (m[0, 2] - m[2, 0]) / s, (m[1, 0] - m[0, 1]) / s, s / 4]
    else:
        i = int(np.argmax(np.diag(m))); j, k = (i + 1) % 3, (i + 2) % 3; s = np.sqrt(max(1e-12, m[i, i] - m[j, j] - m[k, k] + 1)) * 2; q = [0] * 4; q[i] = s / 4; q[3] = (m[k, j] - m[j, k]) / s; q[j] = (m[j, i] + m[i, j]) / s; q[k] = (m[k, i] + m[i, k]) / s
    return np.array(q) / np.linalg.norm(q)
class Glb:
    def __init__(s): s.j = {'asset': {'version': '2.0', 'generator': 'sjur.me tools/people_export.py', 'copyright': 'Microsoft Rocketbox, (c) 2020 Microsoft, MIT License'}, 'scene': 0, 'buffers': [{}], 'bufferViews': [], 'accessors': []}; s.b = bytearray()
    def view(s, data):
        while len(s.b) % 4: s.b.append(0)
        s.j['bufferViews'].append({'buffer': 0, 'byteOffset': len(s.b), 'byteLength': len(data)}); s.b += data; return len(s.j['bufferViews']) - 1
    def acc(s, a, kind, norm=False):
        a = np.ascontiguousarray(a); t = {'f': 5126, 'H': 5123, 'B': 5121, 'I': 5125}[a.dtype.char]; o = {'bufferView': s.view(a.tobytes()), 'componentType': t, 'count': len(a), 'type': kind}
        if norm: o['normalized'] = True
        if t == 5126 and kind in ('VEC3', 'SCALAR'): o['min'] = np.atleast_1d(a.min(0)).tolist(); o['max'] = np.atleast_1d(a.max(0)).tolist()
        s.j['accessors'].append(o); return len(s.j['accessors']) - 1
    def save(s, f):
        while len(s.b) % 4: s.b.append(0)
        s.j['buffers'][0]['byteLength'] = len(s.b); j = json.dumps(s.j).encode(); j += b' ' * (-len(j) % 4)
        open(f, 'wb').write(struct.pack('<4sII', b'glTF', 2, 28 + len(j) + len(s.b)) + struct.pack('<I4s', len(j), b'JSON') + j + struct.pack('<I4s', len(s.b), b'BIN\0') + s.b)

def bones(arm):                                               # what we keep, parents first: the face hangs on the head, the lips on the jaw
    keep = [b for b in arm.data.bones if b.name.startswith('Bip01 ') and not any(k in b.name for k in FACE)]
    up = lambda b: b if b in keep else up(b.parent)
    return keep, {b.name: up(b) for b in arm.data.bones}
def nodes(g, keep, R, P):
    names = [b.name for b in keep]; g.j['nodes'] = []
    for i, b in enumerate(keep):
        p = names.index(b.parent.name) if b.parent else -1; r = R[i] if p < 0 else R[p].T @ R[i]; t = P[i] if p < 0 else R[p].T @ (P[i] - P[p])
        g.j['nodes'].append({'name': short(b.name), 'rotation': quat(r).tolist(), 'translation': t.tolist()})
        if p >= 0: g.j['nodes'][p].setdefault('children', []).append(i)
    return names

def tga(f, size, mode):
    im = Image.open(f); return im.convert(mode).resize((size, size), Image.LANCZOS)
def grey(im):                                                  # sRGB colour -> reflectance, stored as its square root
    a = np.asarray(im.convert('RGB'), float) / 255; a = np.where(a <= .04045, a / 12.92, ((a + .055) / 1.055) ** 2.4); return np.sqrt(a @ [.2126, .7152, .0722])
def avatar(name, path):
    arm = load(glob.glob(f'{SRC}/Assets/Avatars/{path}/Export/*[0-9].fbx')[0]); ob = next(o for o in bpy.data.objects if o.type == 'MESH'); me = ob.data; g = Glb()
    keep, up = bones(arm); W = np.array(arm.matrix_world); R = [rot(W @ np.array(b.matrix_local)) for b in keep]; P = [M @ np.array(arm.matrix_world @ b.head_local) for b in keep]; names = nodes(g, keep, R, P)
    me.calc_loop_triangles(); mw = np.array(ob.matrix_world); co = np.array([v.co[:] for v in me.vertices]); co = (co @ mw[:3, :3].T + mw[:3, 3]) @ M.T
    u, _, v = np.linalg.svd(mw[:3, :3]); nm = np.array([n.vector[:] for n in me.corner_normals]) @ (u @ v).T @ M.T; uv = np.array([d.uv[:] for d in me.uv_layers[0].data]).clip(0, 1)
    gi = [names.index(up[vg.name].name) if vg.name in up else 0 for vg in ob.vertex_groups]; J = np.zeros((len(co), 4), 'B'); Wt = np.zeros((len(co), 4), 'B')
    for i, vt in enumerate(me.vertices):
        w = {}
        for q in vt.groups: w[gi[q.group]] = w.get(gi[q.group], 0) + q.weight
        top = sorted(w.items(), key=lambda k: -k[1])[:4]; s = sum(k[1] for k in top) or 1; f = [round(k[1] / s * 255) for k in top]; f[0] += 255 - sum(f)
        for k, (b, _) in enumerate(top): J[i, k] = b; Wt[i, k] = f[k]
    # how open each point is, from the shape itself (arms are out, so they do not darken the sides)
    T = [t for t in me.loop_triangles]; mats = [m.name for m in me.materials]; solid = [t for t in T if 'opacity' not in mats[t.material_index]]
    tree = BVHTree.FromPolygons([Vector(c) for c in co], [t.vertices[:] for t in solid]); rng = np.random.default_rng(1); D = rng.normal(size=(48, 3)); D /= np.linalg.norm(D, axis=1)[:, None]
    vn = np.zeros_like(co); np.add.at(vn, [l.vertex_index for l in me.loops], nm); vn /= np.linalg.norm(vn, axis=1)[:, None] + 1e-9; ao = np.zeros(len(co))
    for i, (c, n) in enumerate(zip(co, vn)):
        s = w = 0
        for d in D:
            k = d @ n
            if k < 0: d, k = -d, -k
            h = tree.ray_cast(Vector(c + n * .004), Vector(d), .35); w += k; s += k * (1 if h[0] is None else h[3] / .35 * .8)
        ao[i] = s / w if w else 1
    cell = [(0, 0, 1024), (1024, 0, 512), (1024, 512, 512)]; kind = [0 if 'body' in m else 1 if 'head' in m else 2 for m in mats]; prims = [[], []]; seen = {}; V = []
    for t in T:
        k = kind[t.material_index]
        for l in t.loops:
            vi = me.loops[l].vertex_index; key = (vi, k, *np.round(uv[l], 4), *np.round(nm[l], 1)); q = seen.get(key)
            if q is None: x, y, z = cell[k]; q = seen[key] = len(V); V.append((vi, l, (x + uv[l][0] * z) / 1536, (y + (1 - uv[l][1]) * z) / 1024))
            prims[k == 2].append(q)
    vi = np.array([v[0] for v in V]); li = np.array([v[1] for v in V])
    at = {'POSITION': g.acc(co[vi].astype('f'), 'VEC3'), 'NORMAL': g.acc(nm[li].astype('f'), 'VEC3'), 'TEXCOORD_0': g.acc(np.array([v[2:] for v in V], 'f'), 'VEC2'), 'JOINTS_0': g.acc(J[vi], 'VEC4'), 'WEIGHTS_0': g.acc(Wt[vi], 'VEC4', True)}
    a = np.round(ao[vi] * 255).clip(0, 255).astype('B'); at['COLOR_0'] = g.acc(np.stack([a, a, a, np.full_like(a, 255)], 1), 'VEC4', True)
    # textures
    tx = {k: (glob.glob(f'{SRC}/Assets/Avatars/{path}/Textures/*_{k}.tga') or [None])[0] for k in ['body_color', 'head_color', 'opacity_color', 'body_normal', 'head_normal']}
    base = np.zeros((1024, 1536, 2)); base[..., 1] = 1; nmap = np.full((1024, 1536, 3), 128, 'B'); nmap[..., 2] = 255
    for k, (x, y, z) in zip(['body', 'head', 'opacity'], cell):
        if not tx[k + '_color']: continue
        base[y:y + z, x:x + z, 0] = grey(tga(tx[k + '_color'], z, 'RGB'))
        if k == 'opacity':                                      # see-through parts are white in the source: spread the hair colour out under them
            o = np.asarray(tga(tx[k + '_color'], z, 'RGBA'), float)[..., 3] / 255; base[y:y + z, x:x + z, 1] = o; full = o > .85; q = base[y:y + z, x:x + z, 0]; out, left = q * full, ~full
            for r in (2, 5, 12, 40):
                box = np.ones(2 * r + 1) / (2 * r + 1); bl = lambda a: np.apply_along_axis(np.convolve, 0, np.apply_along_axis(np.convolve, 1, a, box, 'same'), box, 'same')
                n, d = bl(q * full), bl(full * 1.); ok = left & (d > .02); out[ok] = n[ok] / d[ok]; left &= ~ok
            out[left] = (q * full).sum() / full.sum(); base[y:y + z, x:x + z, 0] = out
        else: nmap[y:y + z, x:x + z] = np.asarray(tga(tx[k + '_normal'], z, 'RGB'))
    img = np.round(base * 255).astype('B'); png = lambda im: (lambda f: (im.save(f, 'PNG'), f.getvalue())[1])(io.BytesIO())
    g.j['images'] = [{'bufferView': g.view(png(Image.fromarray(np.stack([img[..., 0]] * 3 + [img[..., 1]], -1), 'RGBA'))), 'mimeType': 'image/png', 'name': 'base'}, {'bufferView': g.view(png(Image.fromarray(nmap).resize((1152, 768), Image.LANCZOS))), 'mimeType': 'image/png', 'name': 'normal'}]
    g.j['textures'] = [{'source': 0}, {'source': 1}]; mt = lambda n, **k: {'name': n, 'pbrMetallicRoughness': {'baseColorTexture': {'index': 0}, 'metallicFactor': 0, 'roughnessFactor': .8}, 'normalTexture': {'index': 1}, **k}
    g.j['materials'] = [mt('solid'), mt('hair', alphaMode='MASK', doubleSided=True)]
    g.j['meshes'] = [{'name': 'lod0', 'primitives': [{'attributes': at, 'indices': g.acc(np.array(p, 'I'), 'SCALAR'), 'material': i} for i, p in enumerate(prims) if p]}]
    inv = np.zeros((len(keep), 4, 4), 'f')
    for i in range(len(keep)): m = np.eye(4); m[:3, :3] = R[i].T; m[:3, 3] = -R[i].T @ P[i]; inv[i] = m.T
    g.j['skins'] = [{'joints': list(range(len(keep))), 'inverseBindMatrices': g.acc(inv, 'MAT4')}]; g.j['nodes'].append({'name': name, 'mesh': 0, 'skin': 0, 'extras': {'tall': round(float(co[:, 1].max()), 3)}}); g.j['scenes'] = [{'nodes': [0, len(keep)]}]
    g.save(f'{OUT}/{name}.glb'); print(name, len(V), 'verts', [len(p) // 3 for p in prims], 'bones', len(keep), 'height', round(co[:, 1].max(), 2), 'hair', bool(tx['opacity_color']), 'ao', round(ao.mean(), 2))
    return [b.name for b in keep]

def moves():
    ref = load(glob.glob(f'{SRC}/Assets/Avatars/{CAST["jacket"]}/Export/*[0-9].fbx')[0]); keep, _ = bones(ref); names = [b.name for b in keep]; par = [names.index(b.parent.name) if b.parent else -1 for b in keep]; W = np.array(ref.matrix_world)
    g = Glb(); nodes(g, keep, [rot(W @ np.array(b.matrix_local)) for b in keep], [M @ np.array(ref.matrix_world @ b.head_local) for b in keep]); g.j['scenes'] = [{'nodes': [0]}]; g.j['animations'] = []
    leg = lambda p: np.linalg.norm(p[names.index('Bip01 L Thigh')] - p[names.index('Bip01 L Calf')]) + np.linalg.norm(p[names.index('Bip01 L Calf')] - p[names.index('Bip01 L Foot')])
    for name, (f, a, n, fps) in MOVES.items():
        arm = load(f'{SRC}/Assets/Animations/{f}.max.fbx'); sc = bpy.context.scene; act = arm.animation_data.action; lo, hi = map(int, act.frame_range); whole = n == 0
        if whole: a, n = 0, hi - lo
        step = 30 / fps; K = int(round(n / step)); fade = 0 if whole else int(fps * .9); Q = []; T = []; H = []
        helper = bpy.data.objects.get('MotionExtractionHelper')
        for i in range(K + 1 + fade):
            x = lo + a + i * (n / K); sc.frame_set(int(x), subframe=x - int(x)); W = np.array(arm.matrix_world); pb = arm.pose.bones
            R = [rot(W @ np.array(pb[k].matrix)) if k in pb else None for k in names]; P = [M @ np.array(arm.matrix_world @ pb[k].head) if k in pb else None for k in names]
            if i == 0: miss = [k for k, r in zip(names, R) if r is None]; L = leg(P)
            for q, r in enumerate(R):
                if r is None: R[q] = R[par[q]]
            Q.append([quat(R[q] if par[q] < 0 else R[par[q]].T @ R[q]) for q in range(len(names))]); T.append(P[0]); H.append(M @ np.array(helper.matrix_world.translation))
        Q, T, H = np.array(Q), np.array(T), np.array(H); go = float((H[K] - H[0])[0])
        T0 = T.copy(); T[:, 0] -= H[:, 0] - H[0, 0]; T[:, 2] -= H[:, 2] - H[0, 2]
        if abs(T[K, 0] - T[0, 0]) > .3: T = T0; go = float(T[K, 0] - T[0, 0]) if whole else go; print('  helper does not carry the motion', go)
        for i in range(1, len(Q)): Q[i] *= np.where((Q[i] * Q[i - 1]).sum(-1, keepdims=True) < 0, -1, 1)
        for i in range(fade):                                   # the frames after the end melt into the first ones, so it loops
            k = (i + .5) / fade; k = k * k * (3 - 2 * k); q = Q[K + i] * np.where((Q[K + i] * Q[i]).sum(-1, keepdims=True) < 0, -1, 1); Q[i] = q * (1 - k) + Q[i] * k; T[i] = T[K + i] * (1 - k) + T[i] * k
        Q[K] = Q[0]; T[K] = T[0]; Q, T = Q[:K + 1], T[:K + 1]; Q /= np.linalg.norm(Q, axis=-1, keepdims=True); T = T / L                # hips in leg lengths
        for i in range(1, len(Q)): Q[i] *= np.where((Q[i] * Q[i - 1]).sum(-1, keepdims=True) < 0, -1, 1)
        t = g.acc((np.arange(K + 1) / K * n / 30).astype('f'), 'SCALAR'); an = {'name': name, 'channels': [], 'samplers': [], 'extras': {'stride': round(go / L, 4)}}
        for b in range(len(names)):
            if any(k == names[b] for k in miss): continue
            an['samplers'].append({'input': t, 'output': g.acc(Q[:, b].astype('f'), 'VEC4'), 'interpolation': 'LINEAR'}); an['channels'].append({'sampler': len(an['samplers']) - 1, 'target': {'node': b, 'path': 'rotation'}})
        an['samplers'].append({'input': t, 'output': g.acc(T.astype('f'), 'VEC3'), 'interpolation': 'LINEAR'}); an['channels'].append({'sampler': len(an['samplers']) - 1, 'target': {'node': 0, 'path': 'translation'}}); g.j['animations'].append(an)
        print(name, 'frames', K, 'of', hi - lo, 'leg', round(L, 3), 'stride m', round(go, 2), 'hip', T[0].round(2), 'missing', miss)
    g.save(f'{OUT}/moves.glb')
for k, p in CAST.items():
    if not only or k in only: avatar(k, p)
if not only or 'moves' in only: moves()
