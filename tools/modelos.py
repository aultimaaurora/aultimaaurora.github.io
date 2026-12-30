# Converte modelos glTF (CC0, KayKit) para src/modelos.js: triângulos com a cor já aplicada.
# uso: python3 tools/modelos.py PASTA_COM_OS_PACOTES_KAYKIT
import sys, os, json, glob, struct, base64, numpy as np
from PIL import Image
raiz = sys.argv[1]
NOMES = ['tree_single_A', 'tree_single_B', 'tree_pine_orange_medium', 'tree_pine_yellow_large', 'tree_dead_medium', 'tree_dead_large',
         'rock_single_A', 'rock_single_B', 'rock_single_C', 'rock_single_E', 'post_lantern',
         'building_home_A_red', 'building_home_A_blue', 'building_home_A_green', 'building_home_A_yellow',
         'building_home_B_red', 'building_home_B_blue', 'building_home_B_green', 'building_home_B_yellow']

def carregar(nome):
    arq = sorted(glob.glob(raiz + '/**/gltf/**/%s.gltf' % nome, recursive=True))[0]
    g = json.load(open(arq)); pasta = os.path.dirname(arq)
    bins = [open(os.path.join(pasta, b['uri']), 'rb').read() for b in g['buffers']]
    def acc(i):
        a = g['accessors'][i]; v = g['bufferViews'][a['bufferView']]
        tipo = {5126: 'f4', 5123: 'u2', 5125: 'u4', 5121: 'u1'}[a['componentType']]
        n = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}[a['type']]
        item = np.dtype(tipo).itemsize * n; passo = v.get('byteStride', item)
        ini = v.get('byteOffset', 0) + a.get('byteOffset', 0); b = bins[v['buffer']]
        cru = b''.join(b[ini + k * passo: ini + k * passo + item] for k in range(a['count']))
        return np.frombuffer(cru, tipo).reshape(a['count'], n)
    imgs = [np.asarray(Image.open(os.path.join(pasta, im['uri'])).convert('RGB')) for im in g.get('images', [])]
    tris = []
    def matriz(n):
        if 'matrix' in n: return np.array(n['matrix']).reshape(4, 4).T
        m = np.eye(4); x, y, z, w = n.get('rotation', [0, 0, 0, 1])
        r = np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
                      [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
                      [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])
        m[:3, :3] = r * np.array(n.get('scale', [1, 1, 1])); m[:3, 3] = n.get('translation', [0, 0, 0]); return m
    def andar(i, pai):
        n = g['nodes'][i]; m = pai @ matriz(n)
        if 'mesh' in n:
            for p in g['meshes'][n['mesh']]['primitives']:
                pos = acc(p['attributes']['POSITION']) @ m[:3, :3].T + m[:3, 3]
                idx = acc(p['indices']).ravel() if 'indices' in p else np.arange(len(pos))
                pbr = g['materials'][p['material']].get('pbrMetallicRoughness', {})
                fator = np.array(pbr.get('baseColorFactor', [1, 1, 1, 1])[:3])
                uv = acc(p['attributes']['TEXCOORD_0']) if 'TEXCOORD_0' in p['attributes'] else None
                for k in range(0, len(idx), 3):
                    f = idx[k:k + 3]; cor = fator * 255
                    if uv is not None and 'baseColorTexture' in pbr:
                        img = imgs[g['textures'][pbr['baseColorTexture']['index']]['source']]
                        u, v = uv[f].mean(0) % 1
                        cor = img[int(v * (img.shape[0] - 1)), int(u * (img.shape[1] - 1))] * fator
                    tris.append((pos[f], cor))
        for c in n.get('children', []): andar(c, m)
    for i in g['scenes'][g.get('scene', 0)]['nodes']: andar(i, np.eye(4))
    return tris

saida = {}
for nome in NOMES:
    tris = carregar(nome)
    P = np.concatenate([t[0] for t in tris]); mn, mx = P.min(0), P.max(0)
    centro = np.array([(mn[0] + mx[0]) / 2, mn[1], (mn[2] + mx[2]) / 2]); tam = mx - mn
    # cabe em largura 1, altura 1 e fundo 1: o jogo escolhe o tamanho de cada lado
    b = bytearray()
    for p, c in tris:
        q = np.round((p - centro) / tam * 30000).astype('<i2')
        cor = bytes(int(v) for v in np.clip(c, 0, 255))
        for k in range(3): b += q[k].tobytes() + cor
    saida[nome] = {'t': [round(float(v), 3) for v in tam], 'd': base64.b64encode(bytes(b)).decode()}
    print(nome, len(tris), 'tri', np.round(tam, 2))
open('src/modelos.js', 'w').write('/* gerado por tools/modelos.py — modelos KayKit (Kay Lousberg), licença CC0 */\n(window.G = window.G || {}).modelos = ' + json.dumps(saida) + ';\n')
print(os.path.getsize('src/modelos.js') // 1024, 'KB')
