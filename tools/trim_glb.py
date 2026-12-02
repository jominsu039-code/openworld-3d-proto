#!/usr/bin/env python3
"""GLB animation trimmer — keep only the named clips and repack the binary chunk.

Drops unused animation accessors and their buffer views, remaps every index
(meshes, skins, images, animations) and writes a smaller, still-valid GLB.
"""
import json
import struct
import sys
import os


def read_glb(path):
    raw = open(path, 'rb').read()
    magic, ver, length = struct.unpack('<III', raw[:12])
    assert magic == 0x46546C67, 'not a glb'
    off, js, binary = 12, None, b''
    while off < len(raw):
        clen, ctype = struct.unpack('<II', raw[off:off + 8])
        off += 8
        chunk = raw[off:off + clen]
        off += clen
        if ctype == 0x4E4F534A:
            js = json.loads(chunk.decode('utf-8').rstrip('\x00'))
        elif ctype == 0x004E4942:
            binary = chunk
    return js, binary


def write_glb(path, js, binary):
    jsb = json.dumps(js, separators=(',', ':')).encode('utf-8')
    jsb += b' ' * ((4 - len(jsb) % 4) % 4)
    binb = binary + b'\x00' * ((4 - len(binary) % 4) % 4)
    total = 12 + 8 + len(jsb) + (8 + len(binb) if binb else 0)
    out = bytearray()
    out += struct.pack('<III', 0x46546C67, 2, total)
    out += struct.pack('<II', len(jsb), 0x4E4F534A) + jsb
    if binb:
        out += struct.pack('<II', len(binb), 0x004E4942) + binb
    open(path, 'wb').write(out)
    return total


def trim(js, binary, keep_names):
    acc = js['accessors']
    bvs = js['bufferViews']
    used_acc = set()
    used_bv = set()

    def use_acc(i):
        used_acc.add(i)
        a = acc[i]
        if 'bufferView' in a:
            used_bv.add(a['bufferView'])
        sp = a.get('sparse')
        if sp:
            used_bv.add(sp['indices']['bufferView'])
            used_bv.add(sp['values']['bufferView'])

    for mesh in js.get('meshes', []):
        for prim in mesh['primitives']:
            for a in prim.get('attributes', {}).values():
                use_acc(a)
            if 'indices' in prim:
                use_acc(prim['indices'])
            for tgt in prim.get('targets', []) or []:
                for a in tgt.values():
                    use_acc(a)
    for skin in js.get('skins', []):
        if 'inverseBindMatrices' in skin:
            use_acc(skin['inverseBindMatrices'])

    kept = [a for a in js.get('animations', []) if a.get('name') in keep_names]
    for anim in kept:
        for s in anim['samplers']:
            use_acc(s['input'])
            use_acc(s['output'])
    for img in js.get('images', []):
        if 'bufferView' in img:
            used_bv.add(img['bufferView'])

    # ---- repack buffer views ----
    new_bvs, bv_map, out = [], {}, bytearray()
    for i, bv in enumerate(bvs):
        if i not in used_bv:
            continue
        off = bv.get('byteOffset', 0)
        ln = bv['byteLength']
        while len(out) % 4:
            out.append(0)
        nb = dict(bv)
        nb['byteOffset'] = len(out)
        bv_map[i] = len(new_bvs)
        new_bvs.append(nb)
        out += binary[off:off + ln]

    # ---- repack accessors ----
    new_acc, acc_map = [], {}
    for i, a in enumerate(acc):
        if i not in used_acc:
            continue
        na = dict(a)
        if 'bufferView' in na:
            na['bufferView'] = bv_map[na['bufferView']]
        sp = na.get('sparse')
        if sp:
            sp = json.loads(json.dumps(sp))
            sp['indices']['bufferView'] = bv_map[sp['indices']['bufferView']]
            sp['values']['bufferView'] = bv_map[sp['values']['bufferView']]
            na['sparse'] = sp
        acc_map[i] = len(new_acc)
        new_acc.append(na)

    # ---- remap references ----
    for mesh in js.get('meshes', []):
        for prim in mesh['primitives']:
            prim['attributes'] = {k: acc_map[v] for k, v in prim['attributes'].items()}
            if 'indices' in prim:
                prim['indices'] = acc_map[prim['indices']]
            if prim.get('targets'):
                prim['targets'] = [{k: acc_map[v] for k, v in t.items()} for t in prim['targets']]
    for skin in js.get('skins', []):
        if 'inverseBindMatrices' in skin:
            skin['inverseBindMatrices'] = acc_map[skin['inverseBindMatrices']]
    kept2 = []
    for anim in kept:
        for s in anim['samplers']:
            s['input'] = acc_map[s['input']]
            s['output'] = acc_map[s['output']]
        kept2.append(anim)
    for img in js.get('images', []):
        if 'bufferView' in img:
            img['bufferView'] = bv_map[img['bufferView']]

    js['accessors'] = new_acc
    js['bufferViews'] = new_bvs
    js['animations'] = kept2
    js['buffers'] = [{'byteLength': len(out)}]
    return js, bytes(out)


if __name__ == '__main__':
    import argparse
    ap = argparse.ArgumentParser()
    ap.add_argument('src')
    ap.add_argument('dst')
    ap.add_argument('clips', nargs='+')
    a = ap.parse_args()
    js, binary = read_glb(a.src)
    before = os.path.getsize(a.src)
    js, binary = trim(js, binary, set(a.clips))
    size = write_glb(a.dst, js, binary)
    print(f'{os.path.basename(a.dst):28s} {before/1e6:5.2f}MB -> {size/1e6:5.2f}MB  clips {len(js["animations"])}  meshes {len(js["meshes"])}')
