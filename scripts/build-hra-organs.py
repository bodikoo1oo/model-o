#!/usr/bin/env python3
"""Fit HuBMAP HRA female reference organs (VHF, CC BY 4.0) to the MANN-K figure.

Source: 3D Reference Organ Set for Female, v1.10, Browne & Schlehlein 2026,
DOI 10.48539/HBM637.DWBM.744, modelled on the Visible Human Female
(Spitzer & Whitlock 2002). License: CC BY 4.0.
https://humanatlas.io/3d-reference-library
https://cdn.humanatlas.io/digital-objects/ref-organ/united-female/v1.10/

The official united GLB is not vendored (≈357 MB). This script reads a local
copy, keeps only internal organs (not skin, bones, placenta, or vasculature),
places the mesh in the MANN-K frame (Y-up, +X person's left, +Z anterior),
scales stature to the measured HRA skin height → ANSUR II female mean
(1628.43 mm), and warps trunk breadth/depth at each height to the project's
MakeHuman skin (arm-excluded). Organs that have a published female volume
in src/model/body.ts are then uniformly scaled about their centroid to that
volume. Thoracic organs are translated in z into the already-fitted
BodyParts3D ribcage (behind the sternum, in front of the posterior costal
margin). The brain (and the eyes, with the same rigid transform) are
seated in the BodyParts3D neurocranium — the inner vault surface, not the
MakeHuman scalp. A final envelope clamp keeps trunk vertices inside the
skin torso; the brain is not clamped toward the mid-coronal skin plane.

No measurement is invented: stature comes from the HRA skin mesh, the
target stature and body envelope from ANSUR / the already-fitted skin,
and organ volumes from the existing measured catalog in body.ts.
"""
from __future__ import annotations

import argparse
import base64
import gzip
import json
import struct
import sys
from collections import defaultdict
from pathlib import Path

import numpy as np

ANSUR_STATURE = 1.62843  # m, ANSUR II women, same as body.ts

# Published / already-catalogued female organ volumes (ml). See body.ts ORGANS
# and the cycle helpers. Lungs are TotalSegmentator lobe sums; uterus and
# ovary are the project's cycle CSV, women 20–29 y; bladder 45 ml is the
# catalog rest value (not a cystometric capacity).
VOLUME_ML = {
    "brain": 1281.3,
    "lung_l": 939.8,
    "lung_r": 1197.1,
    "heart": 591.4,
    "liver": 2171.1,
    "spleen": 171.7,
    "kidney_l": 204.7,
    "kidney_r": 154.6,
    "pancreas": 68.9,
    "uterus": 31.4,  # follicular; cycle scale is applied at runtime
    "ovary_l": 6.43,
    "ovary_r": 6.43,
}

# Organ id → (uk, latin, default joint, uberon/FMA if known from the crosswalk)
ORGANS = {
    "brain": ("мозок", "encephalon", "head", "UBERON:0000955"),
    "eye_l": ("ліве око", "oculus sinister", "head", "UBERON:0004548"),
    "eye_r": ("праве око", "oculus dexter", "head", "UBERON:0004549"),
    "heart": ("серце", "cor", "thoracic", "UBERON:0000948"),
    "lung_l": ("ліва легеня", "pulmo sinister", "thoracic", "UBERON:0001004"),
    "lung_r": ("права легеня", "pulmo dexter", "thoracic", "UBERON:0001003"),
    "trachea": ("трахея", "trachea", "neck", "UBERON:0003126"),
    "thymus": ("вилочкова залоза", "thymus", "thoracic", "UBERON:0002370"),
    "liver": ("печінка", "hepar", "lumbar", "UBERON:0002107"),
    "gallbladder": ("жовчний міхур", "vesica biliaris", "lumbar", "UBERON:0002110"),
    "spleen": ("селезінка", "splen", "lumbar", "UBERON:0002106"),
    "pancreas": ("підшлункова залоза", "pancreas", "lumbar", "UBERON:0001264"),
    "kidney_l": ("ліва нирка", "ren sinister", "lumbar", "UBERON:0004538"),
    "kidney_r": ("права нирка", "ren dexter", "lumbar", "UBERON:0004539"),
    "ureter_l": ("лівий сечовід", "ureter sinister", "lumbar", "UBERON:0000056"),
    "ureter_r": ("правий сечовід", "ureter dexter", "lumbar", "UBERON:0000056"),
    "bladder": ("сечовий міхур", "vesica urinaria", "pelvis", "UBERON:0001255"),
    "small_intestine": ("тонка кишка", "intestinum tenue", "lumbar", "UBERON:0002108"),
    "large_intestine": ("товста кишка", "intestinum crassum", "lumbar", "UBERON:0000059"),
    "uterus": ("матка", "uterus", "pelvis", "UBERON:0000995"),
    "ovary_l": ("лівий яєчник", "ovarium sinistrum", "pelvis", "UBERON:0002119"),
    "ovary_r": ("правий яєчник", "ovarium dextrum", "pelvis", "UBERON:0002118"),
    "uterine_tube_l": ("ліва маткова труба", "tuba uterina sinistra", "pelvis", "UBERON:0003889"),
    "uterine_tube_r": ("права маткова труба", "tuba uterina dextra", "pelvis", "UBERON:0003889"),
    "vagina": ("піхва", "vagina", "pelvis", "UBERON:0000996"),
}

# Scene-graph roots whose *geometry* descendants are collected, minus SKIP.
# Roots not present in a given release are simply ignored.
ROOTS = {
    "brain": ["Allen_brain"],
    "eye_l": ["VH_F_eye_L"],
    "eye_r": ["VH_F_eye_R"],
    "heart": ["VH_F_cardiac_chamber", "VH_F_papillary_muscle_of_heart"],
    "lung_l": ["VH_F_left_lungs_L", "VH_F_L_lung_lower_lobe", "VH_F_L_lung_upper_lobe"],
    "lung_r": ["VH_F_lungs_R", "VH_F_R_lung_lower_lobe", "VH_F_R_lung_middle_lobe", "VH_F_R_lung_upper_lobe"],
    "trachea": ["VH_F_trachea", "VH_F_tracheal_cartilage"],
    "thymus": ["VH_F_thymus_lobe_L", "VH_F_thymus_lobe_R"],
    "liver": ["VH_F_liver"],
    "gallbladder": ["VH_F_gallbladder", "VH_F_gallbladder_"],
    "spleen": ["VH_F_spleen"],
    "pancreas": ["VH_F_pancreas"],
    "kidney_l": ["VH_F_left_kidney"],
    "kidney_r": ["VH_F_right_kidney"],
    "ureter_l": ["VH_F_left_ureter"],
    "ureter_r": ["VH_F_right_ureter"],
    "bladder": ["VH_F_urinary_bladder"],
    "small_intestine": ["VH_F_small_intestine"],
    "large_intestine": ["VH_F_colon"],
    "uterus": ["VH_F_uterus"],
    "ovary_l": ["VH_F_left_ovary"],
    "ovary_r": ["VH_F_right_ovary"],
    "uterine_tube_l": [
        "VH_F_isthmus_of_fallopian_tube_L",
        "VH_F_ampulla_of_fallopian_tube_L",
        "VH_F_fibria_of_fallopian_tube_L",
        "VH_F_fallopian_tube_L",
    ],
    "uterine_tube_r": [
        "VH_F_isthmus_of_fallopian_tube_R",
        "VH_F_ampulla_of_fallopian_tube_R",
        "VH_F_fibria_of_fallopian_tube_R",
        "VH_F_fallopian_tube_R",
    ],
    "vagina": ["VH_F_vagina", "VH_F_cervicovaginal_junction"],
}

SKIP_SUBSTR = (
    "artery", "vein", "vasculature", "duct", "ligament", "adipose",
    "nerve", "arteries", "veins", "omentum", "mesenter",
    "cartilage_of_lobar_bronchus", "cartilage_of_main_bronchus",
    "cartilage_of_tertiary_bronchus", "impression_of_liver",  # tiny surface decals
    "placenta", "amnion", "chorionic", "umbilical",
)

# Extra exact geometry names to include when the graph walk misses a typo'd node.
EXTRA = {
    "small_intestine": ["VH_F_jejenum", "VH_F_ileum", "VH_F_ileum_terminal"],
}

SKIN_BONES = [
    "pelvis", "lumbar", "thoracic", "neck", "head",
    "shoulderL", "elbowL", "wristL",
    "shoulderR", "elbowR", "wristR",
    "hipL", "kneeL", "ankleL", "ballL",
    "hipR", "kneeR", "ankleR", "ballR",
]

JOINT_OF = {
    "head": "head",
    "neck": "neck",
    "thoracic": "thoracic",
    "lumbar": "lumbar",
    "pelvis": "pelvis",
}


def cluster_decimate(verts, faces, cell):
    if len(verts) <= 200 or cell <= 0:
        return verts, faces
    keys = np.floor(verts / cell).astype(np.int64)
    acc, cnt = {}, {}
    for i, k in enumerate(map(tuple, keys)):
        if k not in acc:
            acc[k] = verts[i].copy()
            cnt[k] = 1
        else:
            acc[k] += verts[i]
            cnt[k] += 1
    new_ids, new_v = {}, []
    for k, s in acc.items():
        new_ids[k] = len(new_v)
        new_v.append(s / cnt[k])
    new_v = np.asarray(new_v)
    new_f, seen = [], set()
    for a, b, c in faces:
        ia, ib, ic = new_ids[tuple(keys[a])], new_ids[tuple(keys[b])], new_ids[tuple(keys[c])]
        if ia == ib or ib == ic or ia == ic:
            continue
        t = tuple(sorted((ia, ib, ic)))
        if t in seen:
            continue
        seen.add(t)
        new_f.append((ia, ib, ic))
    return new_v, np.asarray(new_f, dtype=np.int32) if new_f else np.zeros((0, 3), dtype=np.int32)


def load_our_skin(path: Path):
    raw = path.read_bytes()
    if raw[:4] != b"MHS1":
        raise SystemExit(f"not an MHS1 skin: {path}")
    n = struct.unpack_from("<I", raw, 4)[0]
    off = 4 + 12 + 20
    v = np.frombuffer(raw, dtype="<f4", count=n * 3, offset=off).reshape(-1, 3).copy()
    return v


def torso_span(verts, y, axis, half=0.03, xcap=0.17):
    """Half-width/depth of the trunk at height y, excluding hanging arms.

    Only vertices with |x| < xcap (inside a bideltoid-ish slab) are used, so
    hanging arms do not inflate the envelope. Returns half of (max-min)
    along `axis` (0 = X, 2 = Z), or None if the slice is too sparse.
    """
    sl = verts[np.abs(verts[:, 1] - y) < half]
    sl = sl[np.abs(sl[:, 0]) < xcap]
    if len(sl) < 12:
        return None
    return 0.5 * float(sl[:, axis].max() - sl[:, axis].min())


def descendants(root, children):
    out, stack, seen = [], [root], set()
    while stack:
        n = stack.pop()
        if n in seen:
            continue
        seen.add(n)
        out.append(n)
        stack.extend(children.get(n, ()))
    return out


def skip_name(name: str) -> bool:
    nl = name.lower()
    return any(s in nl for s in SKIP_SUBSTR)


def mesh_volume(verts, faces):
    if len(faces) < 4:
        return 0.0
    v0 = verts[faces[:, 0]]
    v1 = verts[faces[:, 1]]
    v2 = verts[faces[:, 2]]
    return float(np.abs(np.einsum("ij,ij->i", v0, np.cross(v1 - v0, v2 - v0)).sum()) / 6.0)


def read_glb(path: Path):
    import trimesh

    scene = trimesh.load(str(path), force="scene")
    edges = list(scene.graph.to_edgelist())
    children = defaultdict(list)
    for e in edges:
        children[e[0]].append(e[1])
    world = {}
    for name, geom in scene.geometry.items():
        nodes = scene.graph.geometry_nodes.get(name, [])
        T = scene.graph.get(nodes[0])[0] if nodes else np.eye(4)
        m = geom.copy()
        m.apply_transform(T)
        v = np.asarray(m.vertices, dtype=np.float64)
        f = np.asarray(m.faces, dtype=np.int32) if m.faces is not None else np.zeros((0, 3), dtype=np.int32)
        world[name] = (v, f)
    return world, children


def collect(world, children):
    groups = {}
    used = set()
    for oid, roots in ROOTS.items():
        names = []
        for root in roots:
            for n in descendants(root, children):
                if n in world and not skip_name(n):
                    names.append(n)
        for extra in EXTRA.get(oid, ()):
            if extra in world:
                names.append(extra)
        # unique, preserve order
        seen, uniq = set(), []
        for n in names:
            if n not in seen:
                seen.add(n)
                uniq.append(n)
        if not uniq:
            print(f"  missing organ {oid}")
            continue
        vs, fs, v0 = [], [], 0
        parts = []
        for n in uniq:
            v, f = world[n]
            vs.append(v)
            fs.append(f + v0)
            parts.append(n)
            v0 += len(v)
            used.add(n)
        groups[oid] = {
            "verts": np.vstack(vs),
            "faces": np.vstack(fs) if fs else np.zeros((0, 3), dtype=np.int32),
            "parts": parts,
        }
    return groups, used


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--glb", type=Path, default=Path("/tmp/hubmap/3d-vh-f-united.glb"))
    ap.add_argument("--skin", type=Path, default=Path("/workspace/model-o/public/skin/female-ansur.bin"))
    ap.add_argument("--out", type=Path, default=Path("/workspace/model-o/public/organs/organs.bin"))
    ap.add_argument("--cell", type=float, default=0.0045, help="decimation cell, metres")
    ap.add_argument(
        "--skeleton",
        type=Path,
        default=Path(__file__).resolve().parents[1] / "public/bones/skeleton.bin",
        help="fitted BodyParts3D skeleton (BPS1), used to seat lungs/heart in the ribcage",
    )
    ap.add_argument(
        "--skeleton-meta",
        type=Path,
        default=Path(__file__).resolve().parents[1] / "public/bones/skeleton.meta.json",
    )
    args = ap.parse_args()
    if not args.glb.exists():
        raise SystemExit(f"GLB not found: {args.glb}")

    print("loading", args.glb, f"({args.glb.stat().st_size / 1e6:.1f} MB)")
    world, children = read_glb(args.glb)
    if "VH_F_skin" not in world:
        raise SystemExit("united GLB has no VH_F_skin; cannot measure stature")
    skin_v = world["VH_F_skin"][0]
    ymin = float(skin_v[:, 1].min())
    ymax = float(skin_v[:, 1].max())
    source_stature = ymax - ymin
    xmid = 0.5 * (float(skin_v[:, 0].min()) + float(skin_v[:, 0].max()))
    print(f"HRA skin y {ymin:.4f} .. {ymax:.4f}  stature {source_stature:.4f} m  xmid {xmid:.4f}")
    print(f"  (Visible Human Female published height is 1.712 m; we use the measured skin)")

    groups, used = collect(world, children)
    print("organs with meshes:", ", ".join(f"{k}({len(g['parts'])})" for k, g in groups.items()))

    sy = ANSUR_STATURE / source_stature
    print(f"stature scale {sy:.6f}  (ANSUR {ANSUR_STATURE} / measured {source_stature:.4f})")

    # Place: feet at y=0, mid-sagittal x=0. HRA is already Y-up, +X left, +Z anterior.
    def place(v):
        out = v.copy()
        out[:, 0] -= xmid
        out[:, 1] = (out[:, 1] - ymin) * sy
        out[:, 2] = out[:, 2]  # same facing
        # X,Z also get the uniform stature scale first, then the trunk warp.
        out[:, 0] *= sy
        out[:, 2] *= sy
        return out

    our = load_our_skin(args.skin)
    hra_skin = place(skin_v)

    # Trunk warp: sx(y), sz(y) so the HRA skin torso matches our skin torso.
    ys = np.linspace(0.55, 1.58, 36)  # pelvis to head; legs barely host viscera
    sx_s, sz_s, y_ok = [], [], []
    for y in ys:
        hx = torso_span(hra_skin, y, 0)
        hz = torso_span(hra_skin, y, 2)
        ox = torso_span(our, y, 0)
        oz = torso_span(our, y, 2)
        if not all(v and v > 1e-3 for v in (hx, hz, ox, oz)):
            continue
        # Don't inflate organs past the skin; clamp shrink/grow.
        sx_s.append(float(np.clip(ox / hx, 0.70, 1.30)))
        sz_s.append(float(np.clip(oz / hz, 0.70, 1.30)))
        y_ok.append(y)
    if len(y_ok) < 6:
        raise SystemExit("not enough torso stations for the skin warp")
    y_ok = np.asarray(y_ok)
    sx_s = np.asarray(sx_s)
    sz_s = np.asarray(sz_s)
    print("trunk warp stations:")
    for y, sx, sz in zip(y_ok, sx_s, sz_s):
        print(f"  y={y:.3f}  sx={sx:.3f}  sz={sz:.3f}")

    def warp(v):
        out = v.copy()
        sx = np.interp(out[:, 1], y_ok, sx_s, left=sx_s[0], right=sx_s[-1])
        sz = np.interp(out[:, 1], y_ok, sz_s, left=sz_s[0], right=sz_s[-1])
        # Below the pelvic band, ease the warp to 1 so nothing wild happens.
        w = np.clip((out[:, 1] - 0.45) / 0.15, 0.0, 1.0)
        out[:, 0] *= 1 + (sx - 1) * w
        out[:, 2] *= 1 + (sz - 1) * w
        return out

    # Envelope of our skin (for the final clamp), arm-excluded half-widths.
    env_y = np.linspace(0.05, 1.62, 80)
    env_x, env_z = [], []
    for y in env_y:
        hx = torso_span(our, y, 0, half=0.025) or torso_span(our, y, 0, half=0.04)
        hz = torso_span(our, y, 2, half=0.025) or torso_span(our, y, 2, half=0.04)
        env_x.append(hx if hx else np.nan)
        env_z.append(hz if hz else np.nan)
    env_x = np.interp(env_y, env_y[np.isfinite(env_x)], np.array(env_x)[np.isfinite(env_x)])
    env_z = np.interp(env_y, env_y[np.isfinite(env_z)], np.array(env_z)[np.isfinite(env_z)])

    def clamp_inside(v, margin=0.008):
        out = v.copy()
        hx = np.interp(out[:, 1], env_y, env_x) + margin
        hz = np.interp(out[:, 1], env_y, env_z) + margin
        # Keep a small floor so we don't collapse mid-line viscera.
        hx = np.maximum(hx, 0.03)
        hz = np.maximum(hz, 0.03)
        sx = np.minimum(1.0, hx / np.maximum(np.abs(out[:, 0]), 1e-6))
        sz = np.minimum(1.0, hz / np.maximum(np.abs(out[:, 2]), 1e-6))
        s = np.minimum(sx, sz)
        out[:, 0] *= s
        out[:, 2] *= s
        return out, int(np.sum(s < 0.999))

    def load_bps1(bin_path: Path, meta_path: Path):
        raw = bin_path.read_bytes()
        if raw[:4] != b"BPS1":
            raise SystemExit(f"bad skeleton magic in {bin_path}")
        n, ni, nb = struct.unpack_from("<III", raw, 4)
        pos = np.frombuffer(raw, dtype="<f4", count=n * 3, offset=36).reshape(n, 3).copy()
        indices = np.frombuffer(raw, dtype="<u2", count=ni, offset=36 + n * 3 * 4)
        meta = json.loads(meta_path.read_text())
        if len(meta["catalog"]) != nb:
            raise SystemExit("skeleton catalog count does not match BPS1 header")
        return pos, indices, meta["catalog"]

    def bone_verts(pos, catalog, pred):
        chunks = [pos[b["v0"] : b["v0"] + b["verts"]] for b in catalog if pred(b["english"])]
        return np.vstack(chunks) if chunks else np.zeros((0, 3))

    def bone_mesh(pos, indices, catalog, pred):
        verts, faces, off = [], [], 0
        for b in catalog:
            if not pred(b["english"]):
                continue
            v = pos[b["v0"] : b["v0"] + b["verts"]]
            loc = indices[b["i0"] : b["i0"] + b["indices"]].astype(np.int64)
            if len(loc) < 3:
                continue
            faces.append(loc.reshape(-1, 3) + off)
            verts.append(v)
            off += len(v)
        if not verts:
            return np.zeros((0, 3)), np.zeros((0, 3), dtype=np.int64)
        return np.vstack(verts), np.vstack(faces)

    def is_cage(english: str) -> bool:
        n = english.lower()
        return any(s in n for s in ("rib", "sternum", "xiphoid", "manubrium", "costal"))

    def is_sternum(english: str) -> bool:
        n = english.lower()
        return any(s in n for s in ("sternum", "xiphoid", "manubrium"))

    def is_neuro(english: str) -> bool:
        n = english.lower()
        return any(
            s in n
            for s in ("frontal bone", "parietal", "occipital", "temporal bone", "sphenoid", "ethmoid")
        )

    def is_orbit(english: str) -> bool:
        n = english.lower()
        return any(
            s in n
            for s in (
                "frontal bone", "zygomatic", "maxilla", "lacrimal",
                "sphenoid", "ethmoid", "palatine",
            )
        )

    def first_hit_from_center(mid, points, verts, faces, tri_chunk=400, ray_chunk=800):
        """First intersection of mid→point rays with the neurocranium mesh.

        That hit is the inner vault (or the cranial-floor / fossa wall) in
        that direction — taken from the BodyParts3D triangles themselves,
        not from a published calvarial thickness or from every vertex in
        an angular bin (base-bone vertices near the mid-point would crush
        the cavity). Rays and triangles are chunked so the (R, C, 3)
        temporaries stay bounded.
        """
        dirs = points - mid
        r = np.linalg.norm(dirs, axis=1)
        nd = dirs / np.maximum(r[:, None], 1e-9)
        hit = np.full(len(points), np.inf, dtype=np.float64)
        tri = verts[faces]
        eps = 1e-7
        for r0 in range(0, len(points), ray_chunk):
            r1 = min(r0 + ray_chunk, len(points))
            ndc = nd[r0:r1]
            sub = np.full(r1 - r0, np.inf, dtype=np.float64)
            for i0 in range(0, len(faces), tri_chunk):
                T = tri[i0 : i0 + tri_chunk]
                v0 = T[:, 0]
                e1 = T[:, 1] - v0
                e2 = T[:, 2] - v0
                h = np.cross(ndc[:, None, :], e2[None, :, :])
                a = np.einsum("rci,ci->rc", h, e1)
                valid = np.abs(a) > eps
                f = np.zeros_like(a)
                np.divide(1.0, a, out=f, where=valid)
                s = mid[None, :] - v0
                u = f * np.einsum("rci,ci->rc", h, s)
                valid &= (u >= 0.0) & (u <= 1.0)
                q = np.cross(s[None, :, :], e1[None, :, :])
                vcoord = f * np.einsum("ri,ci->rc", ndc, q[0])
                valid &= (vcoord >= 0.0) & (u + vcoord <= 1.0)
                t = f * np.einsum("ci,ci->c", e2, q[0])[None, :]
                valid &= t > 1e-6
                sub = np.minimum(sub, np.where(valid, t, np.inf).min(axis=1))
            hit[r0:r1] = sub
        hit[np.isinf(hit)] = np.nan
        return r, hit, nd

    def clamp_to_inner_surface(mesh, mid, verts, faces, margin=0.001):
        """Pull only vertices that have crossed the inner vault back onto it.

        A uniform shrink to the worst overshoot would crush the whole brain
        against a single cranial-floor or clinoid hit. Open directions
        (foramen magnum, no hit) are left alone; the AABB is already a
        hard box after the rigid translation.
        """
        r, hit, nd = first_hit_from_center(mid, mesh, verts, faces)
        out = mesh.copy()
        ok = np.isfinite(hit)
        limit = np.maximum(hit - margin, 0.0)
        over = ok & (r > limit)
        if over.any():
            out[over] = mid + nd[over] * limit[over][:, None]
        return out, int(over.sum()), int(ok.sum()), r, hit

    cage = np.zeros((0, 3))
    stern = np.zeros((0, 3))
    cran = np.zeros((0, 3))
    cran_f = np.zeros((0, 3), dtype=np.int64)
    if args.skeleton.exists() and args.skeleton_meta.exists():
        skel_pos, skel_idx, skel_cat = load_bps1(args.skeleton, args.skeleton_meta)
        cage = bone_verts(skel_pos, skel_cat, is_cage)
        stern = bone_verts(skel_pos, skel_cat, is_sternum)
        cran, cran_f = bone_mesh(skel_pos, skel_idx, skel_cat, is_neuro)
        print(
            f"ribcage z {cage[:,2].min():.3f} .. {cage[:,2].max():.3f}  "
            f"sternum z {stern[:,2].min():.3f} .. {stern[:,2].max():.3f}"
        )
        if len(cran):
            print(
                f"neurocranium y {cran[:,1].min():.3f} .. {cran[:,1].max():.3f}  "
                f"z {cran[:,2].min():.3f} .. {cran[:,2].max():.3f}  "
                f"{len(cran)} verts, {len(cran_f)} tris"
            )
    else:
        print("warning: fitted skeleton not found; thoracic organs will not be seated in the ribcage")

    def slice_y(pts, y0, y1):
        sl = pts[(pts[:, 1] >= y0) & (pts[:, 1] <= y1)]
        return sl if len(sl) >= 8 else pts

    vol_log = {}
    clamp_log = {}
    seat_log = {}
    head_xf = None
    catalog = []
    all_v, all_i = [], []
    v_off = i_off = 0

    for oid in ORGANS:
        if oid not in groups:
            continue
        uk, latin, joint, onto = ORGANS[oid]
        v = warp(place(groups[oid]["verts"]))
        f = groups[oid]["faces"]
        # Volume match to a published female volume, about the centroid.
        if oid in VOLUME_ML and len(f) >= 4:
            vol = mesh_volume(v, f)
            target = VOLUME_ML[oid] * 1e-6  # m^3
            if vol > 1e-9 and target > 0:
                ratio = vol / target
                s_vol = float((target / vol) ** (1 / 3))
                s_vol = float(np.clip(s_vol, 0.7, 1.35))
                c = v.mean(0)
                trial = c + (v - c) * s_vol
                vol_after = mesh_volume(trial, f)
                # Skip the morph if the mesh is not a closed volume (s³
                # does not predict the change) or the warped volume is
                # far from the published figure.
                consistent = (vol_after > 1e-9 and
                              abs((vol_after / vol) - s_vol ** 3) / max(s_vol ** 3, 1e-6) < 0.15)
                plausible = 0.5 <= ratio <= 2.0
                if consistent and plausible:
                    v = trial
                    if v[:, 1].max() > ANSUR_STATURE + 0.002:
                        v[:, 1] -= (v[:, 1].max() - ANSUR_STATURE)
                    vol_log[oid] = {
                        "source_ml_after_warp": vol * 1e6,
                        "target_ml": VOLUME_ML[oid],
                        "scale": s_vol,
                        "result_ml": mesh_volume(v, f) * 1e6,
                        "applied": True,
                    }
                else:
                    vol_log[oid] = {
                        "source_ml_after_warp": vol * 1e6,
                        "target_ml": VOLUME_ML[oid],
                        "scale": 1.0,
                        "result_ml": vol * 1e6,
                        "applied": False,
                        "reason": "open-mesh or implausible volume; left at the trunk-warp size",
                    }
        # Seat the viscera on the mid-coronal centre of our trunk cavity.
        # The VHF organ set sits behind the mid-coronal plane (large posterior
        # mass); a pure envelope warp leaves the anterior abdomen/chest empty
        # and leaves the Allen brain behind the BodyParts3D vault (the skin
        # clamp scales toward z=0, which is not the cranial mid-coronal).
        # Abdominal viscera that occupy the anterior peritoneal cavity are
        # mid-coronal seated against the skin. Thoracic organs are translated
        # in z into the already-fitted BodyParts3D ribcage, staying behind
        # the sternum at the organ's height. Kidneys and spleen stay in the
        # posterior third of the cage (retroperitoneal / subcostal). The
        # brain is translated (and, only if needed, uniformly shrunk) into
        # the BP3D neurocranium; the eyes follow the same rigid transform
        # so the HRA head set stays internally consistent.
        dz_applied = 0.0
        seat_kind = None
        cy = float(v[:, 1].mean())
        sl = our[(np.abs(our[:, 1] - cy) < 0.03) & (np.abs(our[:, 0]) < 0.17)]
        z_front = z_back = None
        if len(sl) >= 12:
            z_front = float(sl[:, 2].max()) - 0.012
            z_back = float(sl[:, 2].min()) + 0.012
        if oid == "brain" and len(cran) >= 32 and len(cran_f) >= 16:
            mid = 0.5 * (cran.min(0) + cran.max(0))
            c = v.mean(0)
            trans = mid - c
            v = v + trans
            # AABB inset is a hard box; translate-only already lands the
            # HRA brain inside it. The inner-surface clamp runs after
            # decimation so we do not ray-cast hundreds of thousands of
            # source vertices.
            lo, hi = cran.min(0) + 0.002, cran.max(0) - 0.002
            v = np.minimum(np.maximum(v, lo), hi)
            head_xf = {
                "mid": mid.tolist(),
                "translation": trans.tolist(),
                "scale": 1.0,
                "clamped_verts": 0,
                "hit_verts": 0,
                "max_overshoot_mm": 0.0,
            }
            dz_applied = float(trans[2])
            seat_kind = "neurocranium"
            print(
                f"  brain neurocranium seat  Δ=({trans[0]:+.3f},{trans[1]:+.3f},{trans[2]:+.3f})  "
                f"(inner-surface clamp after decimation)"
            )
        elif oid in ("eye_l", "eye_r") and head_xf is not None:
            trans = np.asarray(head_xf["translation"], dtype=float)
            # Same rigid translation as the brain; do not inherit a shrink
            # (there is none) and do not clamp globes to the vault.
            v = v + trans
            dz_applied = float(trans[2])
            seat_kind = "neurocranium_follow"
        elif oid in ("liver", "gallbladder", "small_intestine", "large_intestine") and z_front is not None:
            cavity_z = 0.5 * (float(sl[:, 2].min()) + float(sl[:, 2].max()))
            dz = cavity_z - float(v[:, 2].mean())
            max_dz = z_front - float(v[:, 2].max())
            min_dz = z_back - float(v[:, 2].min())
            dz = float(np.clip(dz, min_dz, max_dz))
            v[:, 2] += dz
            dz_applied = dz
            seat_kind = "abdominal_midcoronal"
        elif oid in ("heart", "lung_l", "lung_r", "thymus", "trachea") and len(cage) and z_front is not None:
            y0, y1 = float(v[:, 1].min()) - 0.01, float(v[:, 1].max()) + 0.01
            cage_sl = slice_y(cage, y0, y1)
            stern_sl = slice_y(stern, y0, y1) if len(stern) else cage_sl
            cage_mid = 0.5 * (float(cage_sl[:, 2].min()) + float(cage_sl[:, 2].max()))
            stern_back = float(stern_sl[:, 2].min()) - 0.004
            cage_back = float(cage_sl[:, 2].min()) + 0.004
            dz = cage_mid - float(v[:, 2].mean())
            # Anterior clip is the sternum (and skin). Do not also require
            # the posterior tip to clear cage_back: this ribcage is shallower
            # than the HRA lungs, and that constraint made min_dz > max_dz
            # so the lungs were left behind the whole cage.
            max_dz = min(z_front, stern_back) - float(v[:, 2].max())
            min_dz = z_back - float(v[:, 2].min())
            # Always translate as far forward as the sternum allows. If the
            # organ is deeper than the sternum-to-skin-back window (the
            # shallower MH/BP3D cage vs the HRA lung), scale Z about the
            # new anterior face so the posterior stays inside the skin back.
            dz = float(np.clip(dz, min(min_dz, max_dz), max_dz))
            v[:, 2] += dz
            dz_applied = dz
            seat_kind = "ribcage"
            zmax = float(v[:, 2].max())
            zmin = float(v[:, 2].min())
            if zmin < z_back - 1e-4 and (zmax - zmin) > 1e-4:
                s = float(np.clip((zmax - z_back) / (zmax - zmin), 0.5, 1.0))
                v[:, 2] = zmax + (v[:, 2] - zmax) * s
                seat_log[oid] = {
                    "kind": "ribcage",
                    "dz": dz_applied,
                    "ap_scale": s,
                    "note": "Z-scaled about the anterior face to fit the sternum-to-skin-back window; not a published compression",
                }
        elif oid in ("spleen", "kidney_l", "kidney_r", "pancreas") and len(cage) and z_back is not None:
            y0, y1 = float(v[:, 1].min()) - 0.01, float(v[:, 1].max()) + 0.01
            cage_sl = slice_y(cage, y0, y1)
            # Posterior third of the costal/vertebral depth at this height,
            # but never behind the skin back.
            cage_min, cage_max = float(cage_sl[:, 2].min()), float(cage_sl[:, 2].max())
            target = cage_min + 0.28 * (cage_max - cage_min)
            dz = target - float(v[:, 2].mean())
            max_dz = (z_front if z_front is not None else target) - float(v[:, 2].max())
            min_dz = z_back - float(v[:, 2].min())
            if min_dz <= max_dz:
                dz = float(np.clip(dz, min_dz, max_dz))
                v[:, 2] += dz
                dz_applied = dz
                seat_kind = "posterior_cavity"
        if seat_kind:
            rec = seat_log.get(oid, {})
            rec["kind"] = rec.get("kind", seat_kind)
            rec["dz"] = dz_applied
            seat_log[oid] = rec
            if oid == "brain" and head_xf is not None:
                seat_log[oid]["translation"] = head_xf["translation"]
                seat_log[oid]["scale"] = head_xf["scale"]
                seat_log[oid]["clamped_verts"] = head_xf["clamped_verts"]
                seat_log[oid]["max_overshoot_mm"] = head_xf["max_overshoot_mm"]
        # Do not clamp the brain or eyes toward the skin mid-coronal (z=0):
        # that plane is behind the BP3D vault and was leaving the brain
        # outside the skull.
        if oid in ("brain", "eye_l", "eye_r"):
            nclamp = 0
        else:
            v, nclamp = clamp_inside(v)
        clamp_log[oid] = nclamp
        cell = args.cell
        if oid in ("ovary_l", "ovary_r", "gallbladder", "eye_l", "eye_r", "uterine_tube_l", "uterine_tube_r"):
            cell = min(cell, 0.0025)
        if oid in ("small_intestine", "large_intestine", "brain"):
            cell = max(cell, 0.0055)
        v, f = cluster_decimate(v, f, cell)
        if oid == "brain" and head_xf is not None and len(cran_f) >= 16:
            mid = np.asarray(head_xf["mid"], dtype=float)
            v, n_clamp, n_hit, r, hit = clamp_to_inner_surface(
                v, mid, cran, cran_f, margin=0.001
            )
            over_mm = 0.0
            ok = np.isfinite(hit)
            if ok.any():
                over_mm = float(np.nanmax(np.maximum((r - hit)[ok], 0.0)) * 1000)
            head_xf["clamped_verts"] = n_clamp
            head_xf["hit_verts"] = n_hit
            head_xf["max_overshoot_mm"] = over_mm
            if seat_kind == "neurocranium":
                seat_log.setdefault(oid, {"kind": seat_kind, "dz": dz_applied})
                seat_log[oid]["clamped_verts"] = n_clamp
                seat_log[oid]["max_overshoot_mm"] = over_mm
                seat_log[oid]["translation"] = head_xf["translation"]
                seat_log[oid]["scale"] = 1.0
            print(
                f"  brain inner-surface clamp  {n_clamp} verts "
                f"(max overshoot {over_mm:.1f} mm), no uniform shrink"
            )
        if len(v) < 3 or len(f) < 1:
            print(f"  drop {oid}: too small after decimation")
            continue
        if len(v) > 65534:
            # one more pass
            v, f = cluster_decimate(v, f, cell * 1.6)
        if len(v) > 65534:
            raise SystemExit(f"{oid} still has {len(v)} verts")
        all_v.append(v)
        all_i.append(f + v_off)
        catalog.append({
            "id": oid,
            "uk": uk,
            "latin": latin,
            "english": oid,
            "ontology": onto,
            "joint": JOINT_OF[joint],
            "jointIndex": SKIN_BONES.index(JOINT_OF[joint]),
            "v0": v_off,
            "verts": int(len(v)),
            "i0": i_off,
            "indices": int(len(f) * 3),
            "parts": groups[oid]["parts"],
            "centroid": [float(x) for x in v.mean(0)],
            "bbox": {
                "min": [float(x) for x in v.min(0)],
                "max": [float(x) for x in v.max(0)],
            },
        })
        v_off += len(v)
        i_off += len(f) * 3
        print(f"  packed {oid}: {len(v)} verts, {len(f)} tris, joint={JOINT_OF[joint]}, clamped={nclamp}")

    if not catalog:
        raise SystemExit("no organs packed")

    V = np.vstack(all_v)
    I = np.concatenate(all_i).reshape(-1)
    local_i = []
    for row in catalog:
        sl = I[row["i0"] : row["i0"] + row["indices"]] - row["v0"]
        if sl.min() < 0 or sl.max() > 65534:
            raise SystemExit(f"index overflow in {row['id']}")
        local_i.append(sl.astype("<u2"))
    I16 = np.concatenate(local_i)

    header = struct.pack(
        "<4sIIIfffff",
        b"ORG1",
        len(V),
        len(I),
        len(catalog),
        ANSUR_STATURE,
        float(V[:, 1].min()),
        float(V[:, 1].max()),
        float(V[:, 0].min()),
        float(V[:, 0].max()),
    )
    buf = bytearray(header)
    buf += V.astype("<f4").tobytes()
    buf += I16.tobytes()
    gz = gzip.compress(bytes(buf), compresslevel=9)

    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_bytes(buf)
    gz_path = Path(str(args.out) + ".gz")
    gz_path.write_bytes(gz)
    b64 = Path(str(args.out) + ".b64")
    payload = base64.b64encode(gz).decode("ascii")
    wrapped = "\n".join(payload[i : i + 76] for i in range(0, len(payload), 76))
    b64.write_text(wrapped + "\n")

    meta = {
        "source": "HuBMAP HRA 3D Reference Organ Set for Female, v1.10, modelled on the Visible Human Female",
        "license": "CC-BY-4.0",
        "attribution": "Browne, Kristen, and Heidi Schlehlein. 2026. 3D Reference Organ Set for Female, v1.10. https://doi.org/10.48539/HBM637.DWBM.744. HuBMAP CCF 3D Reference Object Library, https://humanatlas.io/3d-reference-library. Licensed under CC BY 4.0. Source imagery: Visible Human Dataset, U.S. National Library of Medicine (Spitzer and Whitlock 2002).",
        "license_note": "LICENSES/HUBMAP-HRA.md",
        "source_url": "https://cdn.humanatlas.io/digital-objects/ref-organ/united-female/v1.10/assets/3d-vh-f-united.glb",
        "metadata_url": "https://cdn.humanatlas.io/digital-objects/ref-organ/united-female/v1.10/metadata.json",
        "doi": "https://doi.org/10.48539/HBM637.DWBM.744",
        "citation": "Browne, Kristen, and Heidi Schlehlein. 2026. 3D Reference Organ Set for Female, v1.10. https://doi.org/10.48539/HBM637.DWBM.744.",
        "vhf_published_stature_m": 1.712,
        "source_stature_m": source_stature,
        "source_stature_note": "Measured crown-to-toe of VH_F_skin in the v1.10 united GLB (the organ set is not a complete body; published VHF stature is 1.712 m).",
        "ansur_stature_m": ANSUR_STATURE,
        "scale": sy,
        "verts": int(len(V)),
        "tris": int(len(I) // 3),
        "organs": len(catalog),
        "index_format": "uint16-local",
        "bytes": len(buf),
        "gzip_bytes": len(gz),
        "bbox": {"miny": float(V[:, 1].min()), "maxy": float(V[:, 1].max())},
        "catalog": catalog,
        "joints": SKIN_BONES,
        "volume_fit": vol_log,
        "clamp_verts": clamp_log,
        "seat": seat_log,
        "missing_in_source": [
            "stomach",
            "esophagus",
            "thyroid_gland",
        ],
        "excluded": [
            "skin",
            "subcutaneous_fat",
            "mammary_gland",
            "placenta",
            "blood_vasculature",
            "bones_and_knees",
            "bronchial_cartilage_tree",
        ],
    }
    args.out.with_suffix(".meta.json").write_text(json.dumps(meta, ensure_ascii=False, indent=2) + "\n")
    print(f"packed {len(catalog)} organs, {len(V)} verts, {len(I)//3} tris")
    print(f"y {V[:,1].min():.4f} .. {V[:,1].max():.4f}")
    print(f"wrote {args.out} ({len(buf)} bytes), {gz_path} ({len(gz)} bytes), {b64} ({b64.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
