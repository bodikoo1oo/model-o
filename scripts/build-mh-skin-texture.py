#!/usr/bin/env python3
"""MakeHuman CC0 skin texture for the shipped MANN-K skin (hm08 order).

Source: MakeHuman system asset pack `makehuman_system_assets_cc0.zip`
(skins/young_caucasian_female/young_lightskinned_female_diffuse.png, header
"This asset was explicitly released as CC0 in september 2020", Data
Collection AB, Joel Palmius, Jonas Hauquier) and the hm08 UV layout of
makehuman/data/3dobjs/base.obj (CC0, same release).

The shipped skin has one vertex per hm08 body vertex (13380, no UV seams),
so UVs cannot be stored on it. This sidecar lists the hm08 body faces
split by unique (vertex, uv) pair: `vmap` (overlay vertex → skin vertex),
`uv`, `index`. A display overlay copies position / normal / skin weights
from the skin through `vmap` (mh-skin-texture.ts). Nothing is fitted or
invented; the texture is only downsampled (Lanczos) and WebP-encoded.

`tone_ref_linear` is the mean linear RGB of the texture over the neck
band (skin y 1.36–1.40 m), used to scale the map so the textured neck
matches the plain skin material colour at the overlay fade.
`tone_ref_body_linear` is the area-weighted mean linear RGB below the neck
(all three vertices at skin y < 1.335 m), sampled at triangle centroids: the
whole-body overlay (mask = null) divides by it so the textured body keeps the
plain skin material's mean colour and brightness.

Usage: python3 scripts/build-mh-skin-texture.py [/tmp/mhsys] [base.obj]
"""
from __future__ import annotations

import base64
import io
import json
import struct
import sys
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
BODY_N = 13380
SRC = Path(sys.argv[1] if len(sys.argv) > 1 else "/tmp/mhsys")
BASE_OBJ = Path(sys.argv[2] if len(sys.argv) > 2 else "/tmp/makehuman-src/makehuman/data/3dobjs/base.obj")
TEX = "skins/young_caucasian_female/young_lightskinned_female_diffuse.png"
PX = 2048
OUT = ROOT / "public/skin/mh-skin-texture.json"


def load_skin_pos():
    b = (ROOT / "public/skin/female-ansur.bin").read_bytes()
    assert b[:4] == b"MHS1"
    n, _, _ = struct.unpack_from("<3I", b, 4)
    return np.frombuffer(b, "<f4", n * 3, 36).reshape(-1, 3)


def srgb_to_linear(c):
    c = c / 255.0
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def main():
    vt, faces, group = [], [], None
    for line in BASE_OBJ.open():
        if line.startswith("vt "):
            vt.append(list(map(float, line.split()[1:3])))
        elif line.startswith("g "):
            group = line.split()[1]
        elif line.startswith("f ") and group == "body":
            toks = [t.split("/") for t in line.split()[1:]]
            faces.append([(int(t[0]) - 1, int(t[1]) - 1) for t in toks])
    vt = np.asarray(vt)
    key, vmap, uv, tris = {}, [], [], []
    for f in faces:
        assert all(v < BODY_N for v, _ in f)
        ids = []
        for v, t in f:
            if (v, t) not in key:
                key[(v, t)] = len(vmap)
                vmap.append(v)
                uv.append(vt[t])
            ids.append(key[(v, t)])
        for j in range(1, len(ids) - 1):
            tris.append([ids[0], ids[j], ids[j + 1]])
    vmap = np.asarray(vmap, "<u2")
    uv = np.asarray(uv, "<f4")
    tris = np.asarray(tris, "<u2")
    img = Image.open(SRC / TEX).convert("RGB")
    small = img.resize((PX, PX), Image.LANCZOS)
    # Tone reference over the neck band, sampled at the overlay UVs.
    pos = load_skin_pos()
    arr = np.asarray(img, dtype=np.float64)
    sel = [(i) for i in range(len(vmap)) if 1.36 <= pos[vmap[i], 1] <= 1.40]
    W, H = img.size
    samples = np.array([arr[min(H - 1, int((1 - uv[i, 1]) * H)), min(W - 1, int(uv[i, 0] * W))] for i in sel])
    tone = srgb_to_linear(samples).mean(0)
    # Whole-body reference: area-weighted, below the neck.
    acc, wsum = np.zeros(3), 0.0
    for t in tris:
        vs = vmap[t]
        if (pos[vs, 1] >= 1.335).any():
            continue
        p0, p1, p2 = pos[vs]
        area = 0.5 * np.linalg.norm(np.cross(p1 - p0, p2 - p0))
        c = uv[t].mean(0)
        px = arr[min(H - 1, int((1 - c[1]) * H)), min(W - 1, int(c[0] * W))]
        acc += area * srgb_to_linear(px)
        wsum += area
    tone_body = acc / wsum
    bio = io.BytesIO()
    small.save(bio, "WEBP", quality=86, method=6)
    enc = lambda a: base64.b64encode(np.ascontiguousarray(a).tobytes()).decode()
    out = {
        "source": "MakeHuman system assets (CC0 1.0): " + TEX + " + hm08 base.obj UVs",
        "source_url": "https://mirror1.makehuman.net/asset_packs/makehuman_system_assets/makehuman_system_assets_cc0.zip",
        "license": "CC0-1.0",
        "license_note": "LICENSES/MAKEHUMAN-ASSETS.md",
        "texture_px": PX,
        "tone_ref_linear": [round(float(v), 5) for v in tone],
        "tone_ref_samples": len(sel),
        "tone_ref_body_linear": [round(float(v), 5) for v in tone_body],
        "verts": int(len(vmap)),
        "tris": int(len(tris)),
        "textureData": "data:image/webp;base64," + base64.b64encode(bio.getvalue()).decode(),
        "vmap": enc(vmap),
        "uv": enc(uv),
        "index": enc(tris),
    }
    OUT.write_text(json.dumps(out))
    print("verts", len(vmap), "tris", len(tris), "tone", out["tone_ref_linear"], "body", out["tone_ref_body_linear"], "bytes", OUT.stat().st_size)


if __name__ == "__main__":
    main()
