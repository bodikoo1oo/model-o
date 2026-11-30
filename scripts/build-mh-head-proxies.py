#!/usr/bin/env python3
"""Fit MakeHuman CC0 head proxies (hair ponytail01, eyebrows, eyelashes, eyes) to the
MANN-K MakeHuman skin.

Source: MakeHuman system asset pack `makehuman_system_assets_cc0.zip`
(https://mirror1.makehuman.net/asset_packs/makehuman_system_assets/), the
pack MakeHuman II lists as its standard hm08 system assets. Every file used
carries the header "This asset was explicitly released as CC0 in september
2020" (Data Collection AB, Joel Palmius, Jonas Hauquier). See
LICENSES/MAKEHUMAN-ASSETS.md.

Binding is MakeHuman's own `.mhclo` rule, no new geometry is invented:

    p = w0*V[r0] + w1*V[r1] + w2*V[r2] + (dx*sx, dy*sy, dz*sz)
    s_axis = |V[a].axis - V[b].axis| / ref_axis   (x_scale / y_scale / z_scale)

where V are the vertices of the shipped fitted skin (hm08 order, metres).
The fitted skin keeps hm08 body vertex order (13380 body verts). Eye
proxies reference hm08 eye *helper* vertices, which are not part of the
shipped body; those helpers are carried into the fitted frame by a
least-squares affine fitted on the body vertices around each orbit
(base hm08 → fitted skin). That is a geometric transfer of the official
helper, not a new eye size.

Output: public/skin/head/head-proxies.json with the downsampled textures
embedded as WebP data URIs.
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
HEAD_BONE = 4  # SKIN_BONES / skin meta "bones" order: pelvis, lumbar, thoracic, neck, head
SRC = Path(sys.argv[1] if len(sys.argv) > 1 else "/tmp/mhsys")
BASE_OBJ = Path(sys.argv[2] if len(sys.argv) > 2 else "/tmp/makehuman-src/makehuman/data/3dobjs/base.obj")
OUT = ROOT / "public/skin/head"

PROXIES = [
    # id, mhclo, texture, texture px
    ("hair", "hair/ponytail01/ponytail01.mhclo", "hair/ponytail01/ponytail01_diffuse.png", 1024),
    ("eyebrows", "eyebrows/eyebrow001/eyebrow001.mhclo", "eyebrows/eyebrow001/eyebrow001.png", 256),
    ("eyelashes", "eyelashes/eyelashes01/eyelashes01.mhclo", "eyelashes/eyelashes01/eyelashes01.png", 256),
    ("eyes", "eyes/low-poly/low-poly.mhclo", "eyes/materials/brownlight_eye.png", 512),
]


def load_skin():
    b = (ROOT / "public/skin/female-ansur.bin").read_bytes()
    assert b[:4] == b"MHS1"
    n, ni, nb = struct.unpack_from("<3I", b, 4)
    off = 36
    pos = np.frombuffer(b, "<f4", n * 3, off).reshape(-1, 3).astype(np.float64)
    off += n * 12 * 2
    sidx = np.frombuffer(b, "u1", n * 4, off).reshape(-1, 4)
    off += n * 4
    sw = np.frombuffer(b, "<u2", n * 4, off).reshape(-1, 4) / 65535.0
    return pos, sidx, sw


def load_base():
    verts, groups, cur = [], {}, None
    for line in BASE_OBJ.open():
        if line.startswith("v "):
            verts.append(list(map(float, line.split()[1:4])))
        elif line.startswith("g "):
            cur = line.split()[1]
        elif line.startswith("f ") and cur:
            ids = [int(t.split("/")[0]) - 1 for t in line.split()[1:]]
            groups.setdefault(cur, set()).update(ids)
    return np.asarray(verts), groups


def parse_mhclo(path: Path):
    hdr, refs, in_verts = {}, [], False
    for raw in path.open():
        s = raw.strip()
        if not s or s.startswith("#"):
            continue
        t = s.split()
        if t[0] == "verts":
            in_verts = True
            continue
        try:
            nums = [float(x) for x in t]
        except ValueError:
            hdr[t[0]] = t[1:]
            in_verts = in_verts and False if t[0] in ("delete_verts",) else in_verts
            continue
        if in_verts and len(nums) == 9:
            refs.append(([int(nums[0]), int(nums[1]), int(nums[2])], nums[3:6], nums[6:9]))
        elif in_verts and len(nums) == 1:
            refs.append(([int(nums[0])] * 3, [1.0, 0.0, 0.0], [0.0, 0.0, 0.0]))
    return hdr, refs


def parse_obj(path: Path):
    v, vt, faces = [], [], []
    for line in path.open():
        if line.startswith("v "):
            v.append(list(map(float, line.split()[1:4])))
        elif line.startswith("vt "):
            vt.append(list(map(float, line.split()[1:3])))
        elif line.startswith("f "):
            faces.append([tuple(int(x) - 1 if x else -1 for x in (tok.split("/") + [""])[:2]) for tok in line.split()[1:]])
    return np.asarray(v), np.asarray(vt), faces


# Display grading of the official brownlight iris (documented in
# LICENSES/MAKEHUMAN-ASSETS.md): under the ACES studio light its hazel
# read amber / yellow (shot int-body-face). Saturated iris texels keep
# their hue but get saturation x0.78 and value x0.66, which is a darker
# neutral brown; sclera and pupil texels (saturation < 0.22) are untouched.
IRIS_SAT, IRIS_VAL, IRIS_MIN_SAT = 0.78, 0.66, 0.22


def grade_iris(img):
    rgba = np.asarray(img).astype(np.float64)
    hsv = np.asarray(img.convert("RGB").convert("HSV")).astype(np.float64)
    sat = hsv[..., 1] / 255.0
    w = np.clip((sat - IRIS_MIN_SAT) / 0.12, 0, 1)
    hsv[..., 1] *= 1 - w * (1 - IRIS_SAT)
    hsv[..., 2] *= 1 - w * (1 - IRIS_VAL)
    rgb = np.asarray(Image.fromarray(hsv.clip(0, 255).astype(np.uint8), "HSV").convert("RGB")).astype(np.float64)
    rgba[..., :3] = rgb
    return Image.fromarray(rgba.clip(0, 255).astype(np.uint8), "RGBA")


def affine_fit(src, dst):
    A = np.hstack([src, np.ones((len(src), 1))])
    M, *_ = np.linalg.lstsq(A, dst, rcond=None)
    return M


def main():
    skin, sidx, sw = load_skin()
    base, groups = load_base()
    # Helper verts → fitted frame via local affine around each helper group.
    full = np.zeros_like(base)
    full[:BODY_N] = skin
    helper_report = {}
    for g, ids in groups.items():
        ids = np.array(sorted(i for i in ids if i >= BODY_N))
        if not len(ids) or not g.startswith("helper-"):
            continue
        if g == "helper-hair":
            # The hair helper is a shell around the scalp plus the ponytail
            # guide; it is carried rigidly with the head: one affine fitted
            # on every fitted body vertex above the chin (y > 1.44 m).
            near = np.where(skin[:, 1] > 1.44)[0]
            M = affine_fit(base[near], skin[near])
            full[ids] = np.hstack([base[ids], np.ones((len(ids), 1))]) @ M
            res = np.hstack([base[near], np.ones((len(near), 1))]) @ M - skin[near]
            helper_report[g] = {"verts": int(len(ids)), "anchor_body_verts": int(len(near)),
                                "affine_rms_mm": float(np.sqrt((res ** 2).sum(1).mean()) * 1000)}
            continue
        if "eye" not in g:
            continue
        c = base[ids].mean(0)
        d = np.linalg.norm(base[:BODY_N] - c, axis=1)
        near = np.argsort(d)[:120]
        M = affine_fit(base[near], skin[near])
        full[ids] = np.hstack([base[ids], np.ones((len(ids), 1))]) @ M
        res = np.hstack([base[near], np.ones((len(near), 1))]) @ M - skin[near]
        helper_report[g] = {
            "verts": int(len(ids)),
            "anchor_body_verts": int(len(near)),
            "affine_rms_mm": float(np.sqrt((res ** 2).sum(1).mean()) * 1000),
        }
    OUT.mkdir(parents=True, exist_ok=True)
    out = {
        "source": "MakeHuman system assets (CC0 1.0), makehuman_system_assets_cc0.zip",
        "source_url": "https://mirror1.makehuman.net/asset_packs/makehuman_system_assets/makehuman_system_assets_cc0.zip",
        "license": "CC0-1.0",
        "license_note": "LICENSES/MAKEHUMAN-ASSETS.md",
        "binding": "MakeHuman .mhclo barycentric + scaled offset on the shipped fitted hm08 skin",
        "helpers": helper_report,
        "proxies": [],
    }
    for pid, clo, tex, px in PROXIES:
        hdr, refs = parse_mhclo(SRC / clo)
        objv, objvt, faces = parse_obj((SRC / clo).parent / hdr["obj_file"][0])
        assert len(refs) == len(objv), (pid, len(refs), len(objv))
        scl = []
        for key, axis in (("x_scale", 0), ("y_scale", 1), ("z_scale", 2)):
            a, b, ref = int(hdr[key][0]), int(hdr[key][1]), float(hdr[key][2])
            scl.append(abs(full[a, axis] - full[b, axis]) / ref)
        scl = np.array(scl)
        P = np.zeros((len(refs), 3))
        J = np.zeros((len(refs), 4), dtype=np.uint8)
        W = np.zeros((len(refs), 4))
        for i, (r, w, o) in enumerate(refs):
            P[i] = w[0] * full[r[0]] + w[1] * full[r[1]] + w[2] * full[r[2]] + np.array(o) * scl
            # Rigid on the skin "head" bone (SKIN_BONES index 4), as the
            # face/scalp skin under every proxy is head-weighted.
            J[i], W[i] = (HEAD_BONE, 0, 0, 0), (1.0, 0.0, 0.0, 0.0)
        # Split by unique (v, vt) pairs → flat vertex buffer with UVs.
        key_to_i, pos, uv, joints, weights, tris = {}, [], [], [], [], []
        for f in faces:
            ids = []
            for vi, ti in f:
                k = (vi, ti)
                if k not in key_to_i:
                    key_to_i[k] = len(pos)
                    pos.append(P[vi])
                    uv.append(objvt[ti] if ti >= 0 else [0, 0])
                    joints.append(J[vi])
                    weights.append(W[vi])
                ids.append(key_to_i[k])
            for j in range(1, len(ids) - 1):
                tris.append([ids[0], ids[j], ids[j + 1]])
        pos = np.asarray(pos, "<f4")
        img = Image.open(SRC / tex).convert("RGBA").resize((px, px), Image.LANCZOS)
        if pid == "eyes":
            img = grade_iris(img)
        tex_name = f"{pid}.webp"
        # Embedded as a data URI so the sidecar stays one text file.
        bio = io.BytesIO()
        img.save(bio, "WEBP", quality=88, method=6)
        tex_data = "data:image/webp;base64," + base64.b64encode(bio.getvalue()).decode()
        enc = lambda a, dt: base64.b64encode(np.ascontiguousarray(a, dt).tobytes()).decode()
        out["proxies"].append({
            "id": pid,
            "asset": clo,
            "texture": tex_name,
            "textureData": tex_data,
            "verts": int(len(pos)),
            "tris": int(len(tris)),
            "bbox": {"min": pos.min(0).round(4).tolist(), "max": pos.max(0).round(4).tolist()},
            "position": enc(pos, "<f4"),
            "uv": enc(np.asarray(uv), "<f4"),
            "skinIndex": enc(np.asarray(joints), "u1"),
            "skinWeight": enc(np.asarray(weights), "<f4"),
            "index": enc(np.asarray(tris), "<u2"),
        })
        print(pid, len(pos), "verts", len(tris), "tris", "bbox", pos.min(0).round(3), pos.max(0).round(3))
    (OUT / "head-proxies.json").write_text(json.dumps(out, indent=1))
    print("helpers", json.dumps(helper_report))


if __name__ == "__main__":
    main()
