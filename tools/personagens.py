#!/usr/bin/env python3
"""Converte os personagens KayKit Adventurers (.glb, CC0) para src/personagens.js.
Uso: python3 tools/personagens.py <pasta .../Characters/gltf>"""
import base64, io, json, struct, sys
from PIL import Image

QUEM = ['Knight', 'Mage', 'Rogue', 'Rogue_Hooded', 'Barbarian']
ANIMS = [('parado', 'Idle', 8), ('andando', 'Walking_A', 12), ('golpe', '1H_Melee_Attack_Chop', 10)]
# (parte, coluna, linha) do atlas -> 1 pele, 2 cabelo, 3 roupa, 4 olhos
CORES = {
    'Knight': {('Head', 0, 0): 1, ('Head', 1, 0): 2, ('Body', 7, 0): 3, ('Arm', 7, 0): 3, ('Cape', None, None): 3},
    'Mage': {('Head', 0, 0): 1, ('Head', 1, 0): 2, ('Arm', 7, 2): 1, (None, 0, 1): 3},
    'Rogue': {(None, 0, 0): 1, ('Head', 1, 0): 2, (None, 0, 1): 3, (None, 1, 1): 3},
    'Barbarian': {(None, 0, 0): 1, ('Head', 1, 0): 2, (None, 0, 1): 3, (None, 1, 1): 3},
}
CORES['Rogue_Hooded'] = CORES['Rogue']
for c in CORES.values(): c[('Head', 2, 0)] = 4
EXTRAS = {'Knight_Helmet': 'elmo', 'Knight_Cape': 'capa', 'Mage_Hat': 'elmo', 'Mage_Cape': 'capa', 'Rogue_Cape': 'capa', 'Barbarian_Hat': 'elmo', 'Barbarian_Cape': 'capa'}

def mm(a, b): return [sum(a[r + 4 * k] * b[k + 4 * c] for k in range(4)) for c in range(4) for r in range(4)]
def trs(t, q, s):
    x, y, z, w = q
    return [(1 - 2 * (y * y + z * z)) * s[0], 2 * (x * y + z * w) * s[0], 2 * (x * z - y * w) * s[0], 0,
            2 * (x * y - z * w) * s[1], (1 - 2 * (x * x + z * z)) * s[1], 2 * (y * z + x * w) * s[1], 0,
            2 * (x * z + y * w) * s[2], 2 * (y * z - x * w) * s[2], (1 - 2 * (x * x + y * y)) * s[2], 0, t[0], t[1], t[2], 1]
def inv_afim(m):
    a, b, c, d, e, f, g, h, i = m[0], m[4], m[8], m[1], m[5], m[9], m[2], m[6], m[10]
    A, B, C = e * i - f * h, f * g - d * i, d * h - e * g
    det = a * A + b * B + c * C
    r = [[A / det, (c * h - b * i) / det, (b * f - c * e) / det], [B / det, (a * i - c * g) / det, (c * d - a * f) / det], [C / det, (b * g - a * h) / det, (a * e - b * d) / det]]
    t = [-(r[k][0] * m[12] + r[k][1] * m[13] + r[k][2] * m[14]) for k in range(3)]
    return [r[0][0], r[1][0], r[2][0], 0, r[0][1], r[1][1], r[2][1], 0, r[0][2], r[1][2], r[2][2], 0, t[0], t[1], t[2], 1]
def pt(m, v): return [m[0] * v[0] + m[4] * v[1] + m[8] * v[2] + m[12], m[1] * v[0] + m[5] * v[1] + m[9] * v[2] + m[13], m[2] * v[0] + m[6] * v[1] + m[10] * v[2] + m[14]]
def dr(m, v):
    r = [m[0] * v[0] + m[4] * v[1] + m[8] * v[2], m[1] * v[0] + m[5] * v[1] + m[9] * v[2], m[2] * v[0] + m[6] * v[1] + m[10] * v[2]]
    L = sum(x * x for x in r) ** .5 or 1
    return [x / L for x in r]

def converter(pasta, nome):
    raw = open('%s/%s.glb' % (pasta, nome), 'rb').read()
    n = struct.unpack('<I', raw[12:16])[0]
    j = json.loads(raw[20:20 + n]); bin_ = raw[28 + n:]
    nodes = j['nodes']
    def acc(i):
        a = j['accessors'][i]; bv = j['bufferViews'][a['bufferView']]
        fmt = {5120: 'b', 5121: 'B', 5122: 'h', 5123: 'H', 5125: 'I', 5126: 'f'}[a['componentType']]
        k = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}[a['type']]
        tam = struct.calcsize(fmt) * k; passo = bv.get('byteStride', tam); ini = bv.get('byteOffset', 0) + a.get('byteOffset', 0)
        out = [list(struct.unpack_from('<%d%s' % (k, fmt), bin_, ini + x * passo)) for x in range(a['count'])]
        if a.get('normalized'):
            d = {'B': 255., 'H': 65535., 'b': 127., 'h': 32767.}[fmt]
            out = [[v / d for v in o] for o in out]
        return out
    bv = j['bufferViews'][j['images'][0]['bufferView']]
    atlas = Image.open(io.BytesIO(bin_[bv.get('byteOffset', 0):bv.get('byteOffset', 0) + bv['byteLength']])).convert('RGB')
    W, H = atlas.size
    pai = {c: i for i, x in enumerate(nodes) for c in x.get('children', [])}
    def globais(pose):
        G = {}
        def g(i):
            if i not in G:
                x = nodes[i]
                t, q, s = [pose.get((i, p), x.get(p, d)) for p, d in (('translation', [0, 0, 0]), ('rotation', [0, 0, 0, 1]), ('scale', [1, 1, 1]))]
                m = x.get('matrix') or trs(t, q, s)
                G[i] = mm(g(pai[i]), m) if i in pai else m
            return G[i]
        for i in range(len(nodes)): g(i)
        return G
    repouso = globais({})
    skin = j['skins'][0]; juntas = skin['joints']
    ibm = acc(skin['inverseBindMatrices'])
    usadas = []      # nós das juntas usadas
    def indice(no):
        if no not in usadas: usadas.append(no)
        return usadas.index(no)
    grupos = {}      # (junta, grupo) -> {verts: {bytes: idx}, tris: []}
    lums = {}
    for i, x in enumerate(nodes):
        if 'mesh' not in x: continue
        nm = x['name']
        skinned = 'skin' in x
        if not skinned and nm not in EXTRAS: continue
        grupo = 'corpo' if skinned else EXTRAS[nm]
        parte = 'Cape' if grupo == 'capa' else next((p for p in ('Arm', 'Body', 'Head', 'Leg') if p in nm), '')
        for pr in j['meshes'][x['mesh']]['primitives']:
            A = pr['attributes']
            P, N, U = acc(A['POSITION']), acc(A['NORMAL']), acc(A['TEXCOORD_0'])
            I = [v[0] for v in acc(pr['indices'])]
            if skinned: JN, WT = acc(A['JOINTS_0']), acc(A['WEIGHTS_0'])
            else: P, N = [pt(repouso[i], v) for v in P], [dr(repouso[i], v) for v in N]
            for t in range(0, len(I), 3):
                tri = I[t:t + 3]
                if skinned:
                    peso = {}
                    for v in tri:
                        for k in range(4): peso[JN[v][k]] = peso.get(JN[v][k], 0) + WT[v][k]
                    jj = juntas[max(peso, key=peso.get)]
                else: jj = pai[i]
                u = sum(U[v][0] for v in tri) / 3 % 1; w = sum(U[v][1] for v in tri) / 3 % 1
                rgb = atlas.getpixel((min(W - 1, int(u * W)), min(H - 1, int(w * H))))
                col, lin = int(u * 8), int(w * 4)
                cl = 0
                for chave in ((parte, col, lin), (None, col, lin), (parte, None, None)):
                    if chave in CORES[nome]: cl = CORES[nome][chave]; break
                if cl: lums.setdefault(cl, []).append(.3 * rgb[0] + .6 * rgb[1] + .1 * rgb[2])
                g = grupos.setdefault((indice(jj), grupo), {'v': {}, 't': []})
                for v in tri:
                    b = struct.pack('<3h3b4B', *[int(round(c * 10000)) for c in P[v]], *[int(round(max(-1, min(1, c)) * 127)) for c in N[v]], *rgb, cl)
                    g['t'].append(g['v'].setdefault(b, len(g['v'])))
    # matrizes das animações: posição de ligação -> posição animada, por junta
    def ligacao(no): return ibm[juntas.index(no)] if no in juntas else inv_afim(repouso[no])
    mao = next(i for i, x in enumerate(nodes) if x['name'] == 'handslot.r')
    cab = next(i for i, x in enumerate(nodes) if x['name'] == 'head')
    indice(mao); indice(cab)
    anims = {}
    for chave, anim, quadros in ANIMS:
        a = next(a for a in j['animations'] if a['name'] == anim)
        canais = [(c['target']['node'], c['target']['path'], [v[0] for v in acc(a['samplers'][c['sampler']]['input'])], acc(a['samplers'][c['sampler']]['output'])) for c in a['channels']]
        dur = max(c[2][-1] for c in canais)
        dados = []
        for f in range(quadros):
            t = dur * f / (quadros if chave != 'golpe' else quadros - 1)
            pose = {}
            for no, path, T, V in canais:
                k = 0
                while k < len(T) - 1 and T[k + 1] <= t: k += 1
                v = V[k]
                if k < len(T) - 1 and t > T[k]:
                    r = (t - T[k]) / (T[k + 1] - T[k]); v2 = V[k + 1]
                    if path == 'rotation' and sum(p * q for p, q in zip(v, v2)) < 0: v2 = [-q for q in v2]
                    v = [p + (q - p) * r for p, q in zip(v, v2)]
                    if path == 'rotation':
                        L = sum(p * p for p in v) ** .5; v = [p / L for p in v]
                pose[(no, path)] = v
            G = globais(pose)
            for no in usadas:
                M = mm(G[no], ligacao(no))
                dados += [M[c * 4 + r] for c in range(4) for r in range(3)]
        anims[chave] = base64.b64encode(struct.pack('<%dh' % len(dados), *[int(round(max(-4, min(4, v)) * 8000)) for v in dados])).decode()
    partes = []
    alto = 0
    for (jt, grupo), g in sorted(grupos.items()):
        vs = list(g['v'])
        if grupo == 'corpo': alto = max(alto, max(struct.unpack_from('<h', b, 2)[0] for b in vs) / 10000)
        assert len(vs) < 65536
        partes.append([jt, grupo, len(vs), base64.b64encode(b''.join(vs) + struct.pack('<%dH' % len(g['t']), *g['t'])).decode()])
    hb = pt(inv_afim(ligacao(cab)), [0, 0, 0])
    mb = pt(inv_afim(ligacao(mao)), [0, 0, 0])
    print(nome, 'altura %.2f' % alto, 'cabeça', [round(v, 2) for v in hb], 'mão', [round(v, 2) for v in mb], 'juntas', len(usadas), {k: len(v) for k, v in lums.items()})
    return {'alto': round(alto, 3), 'n': len(usadas), 'mao': usadas.index(mao), 'cab': usadas.index(cab), 'maoP': [round(v, 4) for v in mb], 'cabP': [round(v, 4) for v in hb],
            'lum': {str(k): round(sum(v) / len(v)) for k, v in lums.items()}, 'partes': partes, 'anim': anims}

dados = {n: converter(sys.argv[1], n) for n in QUEM}
js = '/* Gerado por tools/personagens.py — personagens KayKit Adventurers (CC0). Não editar. */\nwindow.G = window.G || {};\nG.personagens = ' + json.dumps(dados, separators=(',', ':')) + ';\n'
open('src/personagens.js', 'w').write(js)
print(len(js) // 1024, 'KB')
