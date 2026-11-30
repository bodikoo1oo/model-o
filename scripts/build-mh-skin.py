#!/usr/bin/env python3
"""Build a CC0 MakeHuman female body fitted to MANN-K ANSUR II means.

See LICENSES/MAKEHUMAN-ASSETS.md for provenance and hashes.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import math
import struct
import sys
from pathlib import Path

import numpy as np

EXPECTED = {
    "base.obj": "8e761e6624b8f54536409135d1636da63b32486a90d4897f84e121d144f6fb4c",
    "default_weights.mhw": "0f3641d651ae3d00ad6b4ccee43142edb109d3bd909d27d9e4139ef1beed8625",
}

BODY_N = 13380
MH_UNIT = 0.1  # decimetres → metres
# ANSUR II women, n=1985, same constants as src/model/body.ts
ANSUR_STATURE = 1.62843
DELEVA_STATURE = 1.735
GIRTH = dict(
    head=0.56109,
    neck=0.32979,
    chest=0.94689,
    waist=0.86094,
    buttock=0.102122e1,
    thigh=0.61612,
    thigh_distal=0.40067,
    calf=0.37325,
    ankle=0.21573,
    biceps=0.30558,
    forearm=0.26408,
    wrist=0.15479,
)
BREADTH = dict(biacromial=0.36534, bideltoid=0.45034, hip=0.35383, bicristal=0.27331)
HEAD_NECK = 0.23279
MALLEOLUS = 0.06275
PALM = 0.10869
FOOT_LENGTH = 0.24628
BALL_FOOT = 0.18204
CALCANEUS_LEN = 0.0662
INTERNIPPLE = 0.222
GIRTH["buttock"] = 1.02122

SCALE = ANSUR_STATURE / DELEVA_STATURE

def seg(mm: float) -> float:
    return mm * SCALE / 1000.0

LEN = dict(
    head=seg(200.2),
    up=seg(142.5),
    mid=seg(205.3),
    pelvis=seg(181.5),
    uarm=seg(275.1),
    farm=seg(264.3),
    hand=seg(78),
    thigh=seg(368.5),
    shank=seg(432.3),
    foot=seg(228.3),
)
R_HEAD = GIRTH["head"] / (2 * math.pi)
NECK_LEN = max(HEAD_NECK - R_HEAD * 2, 0.04)
FOOT_H = MALLEOLUS
HIP_Y = FOOT_H + LEN["shank"] + LEN["thigh"]
HIP_X = BREADTH["bicristal"] / 2
SHOULDER_X = BREADTH["biacromial"] / 2
HEEL_BACK = CALCANEUS_LEN
BALL_AT = min(BALL_FOOT, FOOT_LENGTH - 0.02)

SKIN_BONES = [
    "pelvis", "lumbar", "thoracic", "neck", "head",
    "shoulderL", "elbowL", "wristL",
    "shoulderR", "elbowR", "wristR",
    "hipL", "kneeL", "ankleL", "ballL",
    "hipR", "kneeR", "ankleR", "ballR",
]

# MakeHuman default-rig groups → MANN-K 19 bones.
WEIGHT_MAP = {
    "pelvis": ["root", "pelvis.L", "pelvis.R", "spine05"],
    "lumbar": ["spine04", "spine03"],
    "thoracic": ["spine02", "spine01", "breast.L", "breast.R", "clavicle.L", "clavicle.R"],
    "neck": ["neck01", "neck02", "neck03"],
    "head": [
        "head", "jaw", "special04", "special05.L", "special05.R",
        "eye.L", "eye.R", "levator05.L", "levator05.R", "levator06.L", "levator06.R",
        "oculi01.L", "oculi01.R", "orbicularis03.L", "orbicularis03.R",
        "orbicularis04.L", "orbicularis04.R", "oris01", "oris03.L", "oris03.R",
        "oris05", "oris07.L", "oris07.R", "risorius03.L", "risorius03.R",
        "tongue00", "tongue01", "tongue02", "tongue03", "tongue04",
        "tongue05.L", "tongue05.R", "tongue06.L", "tongue06.R", "tongue07.L", "tongue07.R",
    ],
    "shoulderL": ["shoulder01.L", "upperarm01.L", "upperarm02.L"],
    "elbowL": ["lowerarm01.L", "lowerarm02.L"],
    "wristL": [
        "wrist.L", "metacarpal1.L", "metacarpal2.L", "metacarpal3.L", "metacarpal4.L",
        "finger1-1.L", "finger1-2.L", "finger1-3.L",
        "finger2-1.L", "finger2-2.L", "finger2-3.L",
        "finger3-1.L", "finger3-2.L", "finger3-3.L",
        "finger4-1.L", "finger4-2.L", "finger4-3.L",
        "finger5-1.L", "finger5-2.L", "finger5-3.L",
    ],
    "shoulderR": ["shoulder01.R", "upperarm01.R", "upperarm02.R"],
    "elbowR": ["lowerarm01.R", "lowerarm02.R"],
    "wristR": [
        "wrist.R", "metacarpal1.R", "metacarpal2.R", "metacarpal3.R", "metacarpal4.R",
        "finger1-1.R", "finger1-2.R", "finger1-3.R",
        "finger2-1.R", "finger2-2.R", "finger2-3.R",
        "finger3-1.R", "finger3-2.R", "finger3-3.R",
        "finger4-1.R", "finger4-2.R", "finger4-3.R",
        "finger5-1.R", "finger5-2.R", "finger5-3.R",
    ],
    "hipL": ["upperleg01.L", "upperleg02.L"],
    "kneeL": ["lowerleg01.L", "lowerleg02.L"],
    "ankleL": ["foot.L"],
    "ballL": ["toe1-1.L", "toe1-2.L", "toe2-1.L", "toe2-2.L", "toe2-3.L",
              "toe3-1.L", "toe3-2.L", "toe3-3.L", "toe4-1.L", "toe4-2.L", "toe4-3.L",
              "toe5-1.L", "toe5-2.L", "toe5-3.L"],
    "hipR": ["upperleg01.R", "upperleg02.R"],
    "kneeR": ["lowerleg01.R", "lowerleg02.R"],
    "ankleR": ["foot.R"],
    "ballR": ["toe1-1.R", "toe1-2.R", "toe2-1.R", "toe2-2.R", "toe2-3.R",
              "toe3-1.R", "toe3-2.R", "toe3-3.R", "toe4-1.R", "toe4-2.R", "toe4-3.R",
              "toe5-1.R", "toe5-2.R", "toe5-3.R"],
}

MACRO_TARGETS = [
    ("macrodetails/african-female-young.target", 1 / 3),
    ("macrodetails/asian-female-young.target", 1 / 3),
    ("macrodetails/caucasian-female-young.target", 1 / 3),
]


def sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def load_obj(path: Path):
    verts = []
    body_faces = []  # list of 4-tuples (obj index 0-based)
    groups = {}
    current = "none"
    for line in path.open():
        if line.startswith("v "):
            x, y, z = map(float, line.split()[1:4])
            verts.append((x, y, z))
        elif line.startswith("g "):
            current = line.split()[1]
            groups.setdefault(current, [])
        elif line.startswith("f "):
            ids = [int(tok.split("/")[0]) - 1 for tok in line.split()[1:]]
            groups.setdefault(current, []).append(ids)
            if current == "body":
                body_faces.append(tuple(ids))
    verts = np.asarray(verts, dtype=np.float64)
    return verts, body_faces, groups


def load_target(path: Path, n: int) -> np.ndarray:
    d = np.zeros((n, 3), dtype=np.float64)
    with path.open() as f:
        for line in f:
            if not line or line[0] in "# \t\n":
                continue
            parts = line.split()
            if len(parts) < 4:
                continue
            i = int(parts[0])
            if 0 <= i < n:
                d[i] = (float(parts[1]), float(parts[2]), float(parts[3]))
    return d


def apply_target(verts: np.ndarray, delta: np.ndarray, w: float) -> None:
    if w == 0:
        return
    verts += w * delta


def joint_mean(verts: np.ndarray, groups: dict, name: str) -> np.ndarray:
    ids = {i for face in groups[name] for i in face}
    return verts[list(ids)].mean(axis=0)


def convex_perimeter(pts: np.ndarray) -> float:
    """2-D convex hull perimeter of points (N, 2). Andrew's monotone chain."""
    pts = np.unique(pts, axis=0)
    if len(pts) < 2:
        return 0.0
    if len(pts) == 2:
        return 2 * float(np.linalg.norm(pts[1] - pts[0]))
    pts = pts[np.lexsort((pts[:, 1], pts[:, 0]))]

    def cross(o, a, b):
        return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])

    lower = []
    for p in pts:
        while len(lower) >= 2 and cross(lower[-2], lower[-1], p) <= 0:
            lower.pop()
        lower.append(p)
    upper = []
    for p in pts[::-1]:
        while len(upper) >= 2 and cross(upper[-2], upper[-1], p) <= 0:
            upper.pop()
        upper.append(p)
    hull = np.asarray(lower[:-1] + upper[:-1])
    if len(hull) < 2:
        return 0.0
    d = np.linalg.norm(np.roll(hull, -1, axis=0) - hull, axis=1)
    return float(d.sum())


def slice_girth(verts: np.ndarray, faces, y: float, *, x_sign=None, band=0.01, vert_mask=None) -> float:
    """Tape girth: convex hull of a horizontal slice (and a thin vertex band)."""
    pts = []
    # vertices in a band
    mask = np.abs(verts[:BODY_N, 1] - y) <= band
    if vert_mask is not None:
        mask &= vert_mask[:BODY_N]
    if x_sign is not None:
        mask &= (verts[:BODY_N, 0] * x_sign) > 0.11
    sel = verts[:BODY_N][mask]
    if len(sel):
        pts.append(sel[:, [0, 2]])
    # edge intersections with plane y
    for face in faces:
        for i0, i1 in zip(face, face[1:] + face[:1]):
            if vert_mask is not None and not (vert_mask[i0] and vert_mask[i1]):
                continue
            a, b = verts[i0], verts[i1]
            ya, yb = a[1], b[1]
            if (ya - y) * (yb - y) > 0:
                continue
            if ya == yb:
                continue
            tt = (y - ya) / (yb - ya)
            if tt < -1e-6 or tt > 1 + 1e-6:
                continue
            p = a + tt * (b - a)
            if x_sign is not None and p[0] * x_sign <= 0.11:
                continue
            pts.append(np.array([[p[0], p[2]]]))
    if not pts:
        return 0.0
    arr = np.vstack(pts)
    return convex_perimeter(arr)


def stature_of(verts: np.ndarray) -> float:
    body = verts[:BODY_N]
    return float(body[:, 1].max() - body[:, 1].min())


def place_on_ground(verts: np.ndarray) -> None:
    verts[:, 1] -= verts[:BODY_N, 1].min()


def mannk_rest():
    """World-space rest landmarks of the 19 MANN-K bones (head, tail)."""
    y_p = HIP_Y
    y_l = y_p + LEN["pelvis"]
    y_t = y_l + LEN["mid"]
    y_n = y_t + LEN["up"]
    y_h = y_n + NECK_LEN
    sh_y = y_t + LEN["up"] * 0.42
    heel_z = 0.0  # ankle at z=0 in restLandmarks
    ball_z = BALL_AT - HEEL_BACK
    ankle_y = y_p - LEN["thigh"] - LEN["shank"]
    ball_y = ankle_y - FOOT_H * 0.35

    def v(x, y, z):
        return np.array([x, y, z], dtype=np.float64)

    bones = {}
    bones["pelvis"] = (v(0, y_p, 0), v(0, y_l, 0))
    bones["lumbar"] = (v(0, y_l, 0), v(0, y_t, 0))
    bones["thoracic"] = (v(0, y_t, 0), v(0, y_n, 0))
    bones["neck"] = (v(0, y_n, 0), v(0, y_h, 0))
    bones["head"] = (v(0, y_h, 0.008), v(0, ANSUR_STATURE, 0.01))
    for side, L, R in ((1, "L", "R"), (-1, "R", "L")):
        tag = "L" if side == 1 else "R"
        sx = side * SHOULDER_X
        hx = side * HIP_X
        bones[f"shoulder{tag}"] = (v(sx, sh_y, 0), v(sx, sh_y - LEN["uarm"], 0))
        bones[f"elbow{tag}"] = (v(sx, sh_y - LEN["uarm"], 0), v(sx, sh_y - LEN["uarm"] - LEN["farm"], 0))
        bones[f"wrist{tag}"] = (
            v(sx, sh_y - LEN["uarm"] - LEN["farm"], 0.08),
            v(sx, sh_y - LEN["uarm"] - LEN["farm"] - LEN["hand"], 0.10),
        )
        # A little forward of the thigh so the hands do not pierce the hip.
        bones[f"hip{tag}"] = (v(hx, y_p, 0), v(hx, y_p - LEN["thigh"], 0))
        bones[f"knee{tag}"] = (v(hx, y_p - LEN["thigh"], 0), v(hx, ankle_y, 0))
        bones[f"ankle{tag}"] = (v(hx, ankle_y, -HEEL_BACK * 0.2), v(hx, ball_y, ball_z))
        bones[f"ball{tag}"] = (v(hx, ball_y, ball_z), v(hx, ball_y, ball_z + 0.07))
    return bones


def rot_between(a: np.ndarray, b: np.ndarray) -> np.ndarray:
    """3x3 rotation mapping unit vector a to unit vector b."""
    a = a / (np.linalg.norm(a) + 1e-12)
    b = b / (np.linalg.norm(b) + 1e-12)
    v = np.cross(a, b)
    c = float(np.dot(a, b))
    if c > 0.999999:
        return np.eye(3)
    if c < -0.999999:
        # opposite: rotate 180 around a perpendicular axis
        axis = np.array([1.0, 0.0, 0.0])
        if abs(a[0]) > 0.9:
            axis = np.array([0.0, 1.0, 0.0])
        axis = axis - a * np.dot(axis, a)
        axis /= np.linalg.norm(axis)
        K = np.array([[0, -axis[2], axis[1]], [axis[2], 0, -axis[0]], [-axis[1], axis[0], 0]])
        return np.eye(3) + 2 * K @ K  # 180 deg: I + 2 K^2 for unit axis? Rodrigues with sin=0 cos=-1: I + 2K^2
    s = np.linalg.norm(v)
    K = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]])
    return np.eye(3) + K + K @ K * ((1 - c) / (s * s))


def bone_matrix(src_h, src_t, dst_h, dst_t) -> np.ndarray:
    """4x4 taking a point in world from src bone frame to dst bone frame."""
    sd = src_t - src_h
    dd = dst_t - dst_h
    ls = np.linalg.norm(sd)
    ld = np.linalg.norm(dd)
    scale = (ld / ls) if ls > 1e-8 else 1.0
    R = rot_between(sd, dd)
    # scale along source direction, then rotate, then translate
    u = sd / (ls + 1e-12)
    S = np.eye(3) + np.outer(u, u) * (scale - 1.0)
    A = R @ S
    M = np.eye(4)
    M[:3, :3] = A
    M[:3, 3] = dst_h - A @ src_h
    return M



def hinged_repose(verts, weights_idx, weights_w, bone_ids, src_joints, dst_joints):
    """Rotate a limb chain as hinges, blended by the vertex's limb weight.

    Avoids LBS candy-wrapping when unfolding an A-pose with few bones.
    src_joints / dst_joints are lists of world positions [root, joint1, ..., end].
    bone_ids are the SKIN_BONES indices that belong to this limb.
    """
    w_limb = np.zeros(len(verts))
    for k in range(4):
        for b in bone_ids:
            w_limb += weights_w[:, k] * (weights_idx[:, k] == b)
    # smoothstep so the shoulder cap blends
    w = np.clip(w_limb, 0, 1)
    w = w * w * (3 - 2 * w)
    if w.max() < 1e-6:
        return
    p = verts.copy()
    # Walk the chain: for each bone, rotate the current positions of
    # everything downstream around the current src joint, toward dst.
    # We apply in order from root to tip, each time on the already-rotated points.
    cur = p.copy()
    # Map each src joint through the same rotations so later hinges are in the new place.
    src = [s.copy() for s in src_joints]
    for i in range(len(src_joints) - 1):
        a = src[i]
        b = src[i + 1]
        da = dst_joints[i]
        db = dst_joints[i + 1]
        src_dir = b - a
        dst_dir = db - da
        R = rot_between(src_dir, dst_dir)
        # rotate all current limb-ish points around *current* a, then translate a to da?
        # After previous steps, `a` should already sit near da if we also translated.
        rel = cur - a
        rotated = rel @ R.T + a
        # translation that takes the rotated joint a to da (a should already be at da after step 0 translation)
        offset = da - a
        rotated = rotated + offset
        # update remaining src joints
        for j in range(i, len(src)):
            src[j] = (src[j] - a) @ R.T + a + offset
        cur = rotated
    # blend
    verts += (w[:, None]) * (cur - verts)


def apply_lbs(verts: np.ndarray, weights_idx, weights_w, matrices):
    out = np.zeros_like(verts)
    ones = np.ones((len(verts), 1))
    hp = np.hstack([verts, ones])
    for k in range(4):
        ids = weights_idx[:, k]
        w = weights_w[:, k][:, None]
        # group by bone for speed
        for b in range(len(matrices)):
            mask = ids == b
            if not np.any(mask):
                continue
            p = hp[mask] @ matrices[b].T
            out[mask] += w[mask] * p[:, :3]
    return out


def remap_weights(raw: dict, n: int):
    acc = np.zeros((n, len(SKIN_BONES)), dtype=np.float64)
    name_to_i = {n_: i for i, n_ in enumerate(SKIN_BONES)}
    used = set()
    for bone, mh_names in WEIGHT_MAP.items():
        bi = name_to_i[bone]
        for name in mh_names:
            used.add(name)
            entries = raw.get(name)
            if not entries:
                continue
            for idx, w in entries:
                if idx < n:
                    acc[idx, bi] += float(w)
    skipped = [k for k in raw if k not in used]
    if skipped:
        print("unmapped MH bones (ignored):", ", ".join(sorted(skipped)))
    # top-4 normalize
    idx = np.zeros((n, 4), dtype=np.int32)
    wgt = np.zeros((n, 4), dtype=np.float64)
    for i in range(n):
        row = acc[i]
        order = np.argsort(row)[::-1][:4]
        vals = row[order]
        s = vals.sum()
        if s <= 1e-8:
            idx[i, 0] = 0
            wgt[i, 0] = 1.0
        else:
            idx[i] = order
            wgt[i] = vals / s
    return idx, wgt


def radial_polish(verts, faces, y, target, *, x_sign=None, half=0.06, strength=1.0, vert_mask=None):
    """Scale XZ of vertices in a Y band so the tape girth approaches target."""
    g0 = slice_girth(verts, faces, y, x_sign=x_sign, vert_mask=vert_mask)
    if g0 < 1e-4 or target <= 0:
        return g0, g0
    factor = 1.0 + (target / g0 - 1.0) * strength
    # smooth falloff in Y
    yv = verts[:BODY_N, 1]
    t = np.clip(1.0 - np.abs(yv - y) / half, 0, 1)
    t = t * t * (3 - 2 * t)
    if vert_mask is not None:
        t = np.where(vert_mask[:BODY_N], t, 0.0)
    if x_sign is not None:
        # Keep the limb, not the torso: |x| must be past the body wall.
        xmin = 0.11 if abs(y) > HIP_Y - 0.05 else 0.08
        t = np.where(verts[:BODY_N, 0] * x_sign > xmin, t, 0.0)
    elif y > HIP_Y + LEN["pelvis"] + LEN["mid"] + LEN["up"] * 0.6:
        # Neck column only — do not pull the shoulders in.
        t = np.where(np.abs(verts[:BODY_N, 0]) < 0.07, t, 0.0)
    cx = 0.0 if x_sign is None else float(np.median(verts[:BODY_N][t > 0.05, 0])) if np.any(t > 0.05) else 0.0
    cz = float(np.median(verts[:BODY_N][np.abs(yv - y) < half, 2])) if np.any(np.abs(yv - y) < half) else 0.0
    scale = 1.0 + t * (factor - 1.0)
    verts[:BODY_N, 0] = cx + (verts[:BODY_N, 0] - cx) * scale
    verts[:BODY_N, 2] = cz + (verts[:BODY_N, 2] - cz) * scale
    g1 = slice_girth(verts, faces, y, x_sign=x_sign)
    return g0, g1


def fix_winding(verts, indices):
    """Make every triangle CCW outward. The mesh is manifold, so one
    outward seed plus edge flooding is enough; a per-face centroid test
    would flip armpit and groin faces the wrong way."""
    tris = indices.reshape(-1, 3).copy()
    v = np.asarray(verts)
    nF = len(tris)
    from collections import defaultdict
    edge_faces = defaultdict(list)
    for fi, (a, b, c) in enumerate(tris):
        a, b, c = int(a), int(b), int(c)
        for e in ((a, b), (b, c), (c, a)):
            edge_faces[tuple(sorted(e))].append((fi, e))
    # Seed: highest face centroid — the crown — should face +Y / outward.
    fc = (v[tris[:, 0]] + v[tris[:, 1]] + v[tris[:, 2]]) / 3.0
    seed = int(np.argmax(fc[:, 1]))
    a, b, c = (int(x) for x in tris[seed])
    fn = np.cross(v[b] - v[a], v[c] - v[a])
    body_c = v.mean(axis=0)
    flip = np.zeros(nF, dtype=bool)
    if np.dot(fn, fc[seed] - body_c) < 0:
        flip[seed] = True
    seen = np.zeros(nF, dtype=bool)
    seen[seed] = True
    stack = [seed]
    while stack:
        i = stack.pop()
        a, b, c = (int(x) for x in tris[i])
        oriented = ((a, c), (c, b), (b, a)) if flip[i] else ((a, b), (b, c), (c, a))
        for e in oriented:
            for j, their in edge_faces[tuple(sorted(e))]:
                if seen[j]:
                    continue
                # Neighbor is consistent when it traverses this edge the other way.
                # If it already has `e` (same direction) it must be flipped.
                ja, jb, jc = (int(x) for x in tris[j])
                their_edges = ((ja, jb), (jb, jc), (jc, ja))
                same_dir = e in their_edges
                flip[j] = same_dir
                seen[j] = True
                stack.append(j)
    if not np.all(seen):
        missing = int(np.sum(~seen))
        print(f"warning: winding flood missed {missing} faces; leaving them as-is")
    # apply
    if np.any(flip):
        tmp = tris[flip, 1].copy()
        tris[flip, 1] = tris[flip, 2]
        tris[flip, 2] = tmp
        print(f"reversed winding on {int(flip.sum())} / {nF} faces")
    else:
        print("winding already consistent")
    return tris.ravel()


def compute_normals(verts, indices):
    n = BODY_N if verts.shape[0] >= BODY_N else verts.shape[0]
    nrm = np.zeros((n, 3), dtype=np.float64)
    v = verts[:n]
    for a, b, c in indices.reshape(-1, 3):
        e1 = v[b] - v[a]
        e2 = v[c] - v[a]
        nrm_f = np.cross(e1, e2)
        nrm[a] += nrm_f
        nrm[b] += nrm_f
        nrm[c] += nrm_f
    lens = np.linalg.norm(nrm, axis=1, keepdims=True)
    lens[lens < 1e-12] = 1
    return nrm / lens


def write_bin(path: Path, positions, normals, indices, skin_i, skin_w, bust, meta: dict):
    n = len(positions)
    ni = len(indices)
    nb = len(bust)
    # uint16 indices ok
    header = struct.pack(
        "<4sIIIfffff",
        b"MHS1",
        n,
        ni,
        nb,
        float(meta["stature"]),
        float(positions[:, 1].min()),
        float(positions[:, 1].max()),
        float(positions[:, 0].min()),
        float(positions[:, 0].max()),
    )
    buf = bytearray(header)
    buf += positions.astype("<f4").tobytes()
    buf += normals.astype("<f4").tobytes()
    buf += skin_i.astype("<u1").tobytes()
    # weights as u16
    w16 = np.clip(np.rint(skin_w * 65535), 0, 65535).astype("<u2")
    buf += w16.tobytes()
    buf += indices.astype("<u2").tobytes()
    buf += bust.astype("<u2").tobytes() if nb else b""
    path.write_bytes(buf)
    # Text sidecar so the asset can be committed through APIs that
    # only accept UTF-8. scripts/decode-mh-skin.mjs restores the .bin.
    import base64
    b64 = Path(str(path) + ".b64")
    payload = base64.b64encode(bytes(buf)).decode("ascii")
    wrapped = "\n".join(payload[i : i + 76] for i in range(0, len(payload), 76))
    b64.write_text(wrapped + "\n")
    return len(buf)


def body_faces_to_indices(faces):
    tris = []
    for f in faces:
        if len(f) == 4:
            tris.extend([f[0], f[1], f[2], f[0], f[2], f[3]])
        elif len(f) == 3:
            tris.extend(f)
    return np.asarray(tris, dtype=np.int32)


def measure_report(verts, faces, *, torso_mask=None, arm_mask=None, leg_mask=None, neck_mask=None):
    body = verts[:BODY_N]
    ymin, ymax = float(body[:, 1].min()), float(body[:, 1].max())
    height = ymax - ymin
    # Y stations as fractions of height, refined by known skeleton
    waist_y = HIP_Y + LEN["pelvis"]
    chest_y = HIP_Y + LEN["pelvis"] + LEN["mid"] * 0.55
    hip_y = HIP_Y + LEN["pelvis"] * 0.18
    neck_y = HIP_Y + LEN["pelvis"] + LEN["mid"] + LEN["up"] + NECK_LEN * 0.4
    thigh_y = HIP_Y - LEN["thigh"] * 0.15
    calf_y = HIP_Y - LEN["thigh"] - LEN["shank"] * 0.32
    biceps_y = (HIP_Y + LEN["pelvis"] + LEN["mid"] + LEN["up"] * 0.42) - LEN["uarm"] * 0.4
    ankle_y = FOOT_H + 0.02
    out = {
        "height": height,
        "ymin": ymin,
        "ymax": ymax,
        "width": float(body[:, 0].max() - body[:, 0].min()),
        "depth": float(body[:, 2].max() - body[:, 2].min()),
        "chest": slice_girth(verts, faces, chest_y, vert_mask=torso_mask),
        "waist": slice_girth(verts, faces, waist_y, vert_mask=torso_mask),
        "hips": slice_girth(verts, faces, hip_y, vert_mask=torso_mask),
        "neck": slice_girth(verts, faces, neck_y, vert_mask=neck_mask if neck_mask is not None else torso_mask),
        "thigh": slice_girth(verts, faces, thigh_y, x_sign=1, vert_mask=leg_mask),
        "calf": slice_girth(verts, faces, calf_y, x_sign=1, vert_mask=leg_mask),
        "biceps": slice_girth(verts, faces, biceps_y, x_sign=1, vert_mask=arm_mask),
        "ankle": slice_girth(verts, faces, ankle_y, x_sign=1, vert_mask=leg_mask),
        "stations": dict(chest=chest_y, waist=waist_y, hips=hip_y, neck=neck_y,
                         thigh=thigh_y, calf=calf_y, biceps=biceps_y, ankle=ankle_y),
    }
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--mh-root", type=Path, default=Path("/tmp/makehuman-src"))
    ap.add_argument("--out", type=Path, default=Path("/workspace/model-o/public/skin/female-ansur.bin"))
    args = ap.parse_args()
    root = args.mh_root
    obj_path = root / "makehuman/data/3dobjs/base.obj"
    w_path = root / "makehuman/data/rigs/default_weights.mhw"
    tdir = root / "makehuman/data/targets"
    for path, key in ((obj_path, "base.obj"), (w_path, "default_weights.mhw")):
        if not path.is_file():
            sys.exit(f"missing {path}")
        got = sha256(path)
        if got != EXPECTED[key]:
            sys.exit(f"hash mismatch for {key}: {got} (expected {EXPECTED[key]})")

    print("loading base mesh")
    verts, body_faces, groups = load_obj(obj_path)
    if len(verts) < BODY_N:
        sys.exit(f"unexpected vertex count {len(verts)}")
    faces_idx = body_faces_to_indices(body_faces)

    print("applying universal young female macros (1/3 + 1/3 + 1/3)")
    for rel, w in MACRO_TARGETS:
        p = tdir / rel
        d = load_target(p, len(verts))
        apply_target(verts, d, w)
        print(f"  {rel} w={w:.3f} nz={int(np.count_nonzero(np.linalg.norm(d, axis=1)))}")

    # Measure targets in official MH space (dm). Pre-compensate for later stature scale.
    h_dm = stature_of(verts)
    s_guess = (ANSUR_STATURE / MH_UNIT) / h_dm
    print(f"height after macros: {h_dm * MH_UNIT:.4f} m  (scale guess {s_guess:.4f})")

    # Convert to metres, stand on the ground, then exact stature scale.
    verts *= MH_UNIT
    place_on_ground(verts)
    h = stature_of(verts)
    verts *= ANSUR_STATURE / h
    place_on_ground(verts)
    print(f"after stature scale: {stature_of(verts):.4f} m")

    # Official measure targets are authored in the MH A-pose and need
    # MH's own landmark set to place the tape. A naive height-fraction
    # slice includes the arms in the waist/chest tape and over-drives
    # the decr targets, so we skip them. Girth matching is done after
    # the bind-pose bake, on isolated torso and limb stations.

    # Restature after macros + uniform scale already applied above.

    # Joint cubes after shaping (metres, feet on ground).
    def J(name):
        return joint_mean(verts, groups, name)

    src = {
        "pelvis": (J("joint-pelvis"), J("joint-spine-4")),
        "lumbar": (J("joint-spine-4"), J("joint-spine-2")),
        "thoracic": (J("joint-spine-2"), J("joint-neck")),
        "neck": (J("joint-neck"), J("joint-head")),
        "head": (J("joint-head"), J("joint-head-2")),
        "shoulderL": (J("joint-l-shoulder"), J("joint-l-elbow")),
        "elbowL": (J("joint-l-elbow"), J("joint-l-hand")),
        "wristL": (J("joint-l-hand"), J("joint-l-hand") + np.array([0, -0.08, 0])),
        "shoulderR": (J("joint-r-shoulder"), J("joint-r-elbow")),
        "elbowR": (J("joint-r-elbow"), J("joint-r-hand")),
        "wristR": (J("joint-r-hand"), J("joint-r-hand") + np.array([0, -0.08, 0])),
        "hipL": (J("joint-l-upper-leg"), J("joint-l-knee")),
        "kneeL": (J("joint-l-knee"), J("joint-l-ankle")),
        "ankleL": (J("joint-l-ankle"), J("joint-l-foot-2")),
        "ballL": (J("joint-l-foot-2"), J("joint-l-foot-2") + np.array([0, 0, 0.07])),
        "hipR": (J("joint-r-upper-leg"), J("joint-r-knee")),
        "kneeR": (J("joint-r-knee"), J("joint-r-ankle")),
        "ankleR": (J("joint-r-ankle"), J("joint-r-foot-2")),
        "ballR": (J("joint-r-foot-2"), J("joint-r-foot-2") + np.array([0, 0, 0.07])),
    }
    print("MH joints after fit (m):")
    for k, (h_, t_) in src.items():
        print(f"  {k:10s} {h_} -> {t_}")

    dst = mannk_rest()

    print("loading and remapping weights")
    raw = json.loads(w_path.read_text())["weights"]
    skin_i, skin_w = remap_weights(raw, len(verts))

    # Torso, neck and head stay where the macros left them. Limbs are
    # unfolded with hinged rotations (not LBS) so the A-pose does not
    # candy-wrap. Clavicles stay on the thorax so the sternal notch
    # does not tear.
    # The mesh stays in the MakeHuman A-pose. Bind-time shoulder abduction
    # on the MANN-K rig (see female-ansur.meta.json apose_abd_deg) matches
    # that pose so we do not unfold the arms in this bake (LBS unfolding
    # with 3 bones candy-wrapped the deltoid).
    import math as _math
    sh = J("joint-l-shoulder")
    el = J("joint-l-elbow")
    d = el - sh
    apose_abd_deg = float(_math.degrees(_math.atan2(abs(d[0]), max(-d[1], 1e-6))))
    print(f"MH A-pose abduction: {apose_abd_deg:.2f} deg")
    arm_ids = [SKIN_BONES.index(n) for n in (
        "shoulderL","elbowL","wristL","shoulderR","elbowR","wristR")]
    leg_ids = [SKIN_BONES.index(n) for n in (
        "hipL","kneeL","ankleL","ballL","hipR","kneeR","ankleR","ballR")]
    def weight_on(ids):
        w = np.zeros(BODY_N)
        for k in range(4):
            for b in ids:
                w += skin_w[:BODY_N, k] * (skin_i[:BODY_N, k] == b)
        return w
    w_arm = weight_on(arm_ids)
    w_leg = weight_on(leg_ids)
    torso_mask = (w_arm < 0.25) & (w_leg < 0.25)
    arm_mask = w_arm >= 0.25
    leg_mask = w_leg >= 0.25
    neck_mask = torso_mask & (np.abs(verts[:BODY_N, 0]) < 0.08)

    place_on_ground(verts)
    h = stature_of(verts)
    if h > 0:
        verts[:, 1] *= ANSUR_STATURE / h
        place_on_ground(verts)
    print(f"height after bake: {stature_of(verts):.4f} m")

    # Post-bake radial polish in the bind pose, using skeleton Y stations.
    print("radial girth polish in bind pose")
    polish = [
        (HIP_Y + LEN["pelvis"] + LEN["mid"] * 0.55, GIRTH["chest"], None, 0.07, "chest"),
        (HIP_Y + LEN["pelvis"], GIRTH["waist"], None, 0.05, "waist"),
        (HIP_Y + LEN["pelvis"] * 0.18, GIRTH["buttock"], None, 0.07, "hips"),
        (HIP_Y + LEN["pelvis"] + LEN["mid"] + LEN["up"] + 0.04, GIRTH["neck"], None, 0.03, "neck"),
        (HIP_Y - LEN["thigh"] * 0.15, GIRTH["thigh"], 1, 0.08, "thighL"),
        (HIP_Y - LEN["thigh"] * 0.15, GIRTH["thigh"], -1, 0.08, "thighR"),
        (HIP_Y - LEN["thigh"] - LEN["shank"] * 0.32, GIRTH["calf"], 1, 0.07, "calfL"),
        (HIP_Y - LEN["thigh"] - LEN["shank"] * 0.32, GIRTH["calf"], -1, 0.07, "calfR"),
        (HIP_Y + LEN["pelvis"] + LEN["mid"] + LEN["up"] * 0.42 - LEN["uarm"] * 0.4, GIRTH["biceps"], 1, 0.07, "bicepsL"),
        (HIP_Y + LEN["pelvis"] + LEN["mid"] + LEN["up"] * 0.42 - LEN["uarm"] * 0.4, GIRTH["biceps"], -1, 0.07, "bicepsR"),
        (FOOT_H + 0.02, GIRTH["ankle"], 1, 0.04, "ankleL"),
        (FOOT_H + 0.02, GIRTH["ankle"], -1, 0.04, "ankleR"),
    ]
    for pass_i, strength in enumerate((0.55, 0.35)):
        print(f"  pass {pass_i+1}")
        for y, target, sign, half, name in polish:
            if name.startswith("chest") or name.startswith("waist") or name.startswith("hips"):
                vm = torso_mask
            elif name.startswith("neck"):
                vm = neck_mask
            elif name.startswith(("thigh", "calf", "ankle")):
                vm = leg_mask
            elif name.startswith("biceps"):
                vm = arm_mask
            else:
                vm = None
            g0, g1 = radial_polish(verts, body_faces, y, target, x_sign=sign, half=half, strength=strength, vert_mask=vm)
            print(f"    {name}: {g0*1000:.1f} → {g1*1000:.1f} mm  want {target*1000:.1f}")

    place_on_ground(verts)
    h = stature_of(verts)
    verts[:, 1] *= ANSUR_STATURE / h
    place_on_ground(verts)

    # Clip the mid-line posterior fin that sometimes sticks out of the buttocks.
    spike = (
        (np.abs(verts[:BODY_N, 0]) < 0.12)
        & (verts[:BODY_N, 1] > HIP_Y - 0.06)
        & (verts[:BODY_N, 1] < HIP_Y + 0.12)
        & (verts[:BODY_N, 2] < -0.125)
    )
    if np.any(spike):
        verts[:BODY_N, 2] = np.where(spike, -0.11 + 0.2 * (verts[:BODY_N, 2] + 0.11), verts[:BODY_N, 2])
        print(f"clipped posterior fin verts: {int(spike.sum())}")

    # Smooth a mid-line genital pouch, if any, to a neutral mons. Heuristic.
    groin = (
        (np.abs(verts[:BODY_N, 0]) < 0.035)
        & (verts[:BODY_N, 1] > HIP_Y - 0.08)
        & (verts[:BODY_N, 1] < HIP_Y + 0.06)
        & (verts[:BODY_N, 2] > 0.02)
    )
    if np.any(groin):
        z_ref = np.percentile(verts[:BODY_N][
            (np.abs(verts[:BODY_N, 0]) < 0.06)
            & (verts[:BODY_N, 1] > HIP_Y - 0.1)
            & (verts[:BODY_N, 1] < HIP_Y + 0.02)
            & (verts[:BODY_N, 2] > 0)
        , 2], 40) if np.any((np.abs(verts[:BODY_N, 0]) < 0.06) & (verts[:BODY_N, 1] > HIP_Y - 0.1)) else 0.02
        over = verts[:BODY_N, 2] > z_ref + 0.015
        sel = groin & over
        verts[:BODY_N, 2] = np.where(sel, z_ref + 0.15 * (verts[:BODY_N, 2] - z_ref), verts[:BODY_N, 2])
        print(f"neutralised groin verts: {int(sel.sum())}")

    report = measure_report(verts, body_faces, torso_mask=torso_mask, arm_mask=arm_mask, leg_mask=leg_mask, neck_mask=neck_mask)
    print("final measures (m):")
    for k, want in [
        ("height", ANSUR_STATURE),
        ("chest", GIRTH["chest"]),
        ("waist", GIRTH["waist"]),
        ("hips", GIRTH["buttock"]),
        ("neck", GIRTH["neck"]),
        ("thigh", GIRTH["thigh"]),
        ("calf", GIRTH["calf"]),
        ("biceps", GIRTH["biceps"]),
        ("ankle", GIRTH["ankle"]),
    ]:
        got = report[k]
        err = (got - want) / want * 100 if want else 0
        print(f"  {k:8s} {got*1000:7.1f} mm  want {want*1000:7.1f}  ({err:+.1f}%)")

    # Bust vertices: chest front, above the waist, off the midline.
    chest_y = report["stations"]["chest"]
    bust = []
    for i in range(BODY_N):
        x, y, z = verts[i]
        if abs(x) > 0.03 and abs(x) < 0.16 and abs(y - chest_y) < 0.09 and z > 0.02:
            bust.append(i)
    bust = np.asarray(bust, dtype=np.int32)
    print(f"bust verts {len(bust)}")

    # Export body only
    pos = verts[:BODY_N].astype(np.float64)
    faces_idx = fix_winding(pos, faces_idx)
    nrm = compute_normals(pos, faces_idx)
    # skin weights for body verts — already first BODY_N
    args.out.parent.mkdir(parents=True, exist_ok=True)
    size = write_bin(
        args.out,
        pos,
        nrm,
        faces_idx,
        skin_i[:BODY_N],
        skin_w[:BODY_N],
        bust,
        {"stature": ANSUR_STATURE},
    )
    meta_path = args.out.with_suffix(".meta.json")
    meta = {
        "source": "MakeHuman hm08 + universal young female macros + measure targets",
        "license": "CC0-1.0",
        "license_note": "LICENSES/MAKEHUMAN-ASSETS.md",
        "upstream_commit": "a8bc2d54ff0ac92e78ff71431b1023eda42bf482",
        "stature_m": report["height"],
        "ansur_stature_m": ANSUR_STATURE,
        "girths_m": {k: report[k] for k in ("chest", "waist", "hips", "neck", "thigh", "calf", "biceps", "ankle")},
        "ansur_girths_m": {k: GIRTH[k] for k in ("chest", "waist", "buttock", "neck", "thigh", "calf", "biceps", "ankle")},
        "bbox": {"miny": report["ymin"], "maxy": report["ymax"], "width": report["width"], "depth": report["depth"]},
        "verts": BODY_N,
        "tris": int(len(faces_idx) / 3),
        "bytes": size,
        "bones": SKIN_BONES,
        "apose_abd_deg": apose_abd_deg,
    }
    meta_path.write_text(json.dumps(meta, indent=2) + "\n")
    # debug OBJ is kept out of the repo; write beside the script's /tmp if asked
    dbg = Path("/tmp/female-ansur.obj")
    with dbg.open("w") as f:
        f.write("# fitted MANN-K rest-pose body, CC0 (MakeHuman hm08 derived)\n")
        for x, y, z in pos:
            f.write(f"v {x:.6f} {y:.6f} {z:.6f}\n")
        for a, b, c in faces_idx.reshape(-1, 3):
            f.write(f"f {a+1} {b+1} {c+1}\n")
    print(f"wrote {args.out} ({size} bytes) and {meta_path} (debug obj {dbg})")


if __name__ == "__main__":
    main()
