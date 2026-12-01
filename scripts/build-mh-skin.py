#!/usr/bin/env python3
"""Build a CC0 MakeHuman female body fitted to MANN-K ANSUR II means.

Girths are matched with a smooth Y-RBF radial scale (no per-station
rings) and a light Taubin fairing. Arms are then reposed from the MH
A-pose to a hanging rest with dual-quaternion skinning of the full
default MakeHuman rig (Kavan et al. 2008), following the ANSUR II
standing protocol (Gordon et al. 2014, NATICK/TR-15/007).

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
# ANSUR II women, public working data, n=1986 (Gordon et al. 2014,
# NATICK/TR-15/007): floor to the posterior buttock prominence, where the
# buttock tape is taken. Same constant as BUTTOCK_HEIGHT_MM in src/model/body.ts.
BUTTOCK_HEIGHT = 0.83374
# Tape heights (ANSUR II women, public working data, n=1986; Gordon et al. 2014,
# NATICK/TR-15/007; same constants as src/model/body.ts): chestcircumference is
# taped at the bustpoint level (chestheight 1171.6 +- 55.5 mm) and
# waistcircumference at the omphalion (waistheightomphalion 980.1 +- 50.0 mm).
# Until 2026-12 the chest tape was put at HIP_Y + pelvis + 0.55 * mid (de Leva
# segments, y 1.091 m), i.e. on the lower rib cage 8 cm below the bust, so the
# fit blew the lower thorax up to the bust girth (the "barrel" torso).
CHEST_HEIGHT = 1.17164
WAIST_HEIGHT_OMPHALION = 0.98015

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


def slice_girth(verts: np.ndarray, faces, y: float, *, x_sign=None, band=0.01, vert_mask=None, x_min=0.11) -> float:
    """Tape girth: convex hull of a horizontal slice (and a thin vertex band).

    `x_sign` keeps one side with |x| > `x_min`. 0.11 m suits the calf, ankle and
    hanging arm; the thigh tape (taken just below the gluteal furrow, where the
    thighs touch) needs `x_min=0` or the inner thigh is cut off.
    """
    pts = []
    # vertices in a band
    mask = np.abs(verts[:BODY_N, 1] - y) <= band
    if vert_mask is not None:
        mask &= vert_mask[:BODY_N]
    if x_sign is not None:
        mask &= (verts[:BODY_N, 0] * x_sign) > x_min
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
            if x_sign is not None and p[0] * x_sign <= x_min:
                continue
            pts.append(np.array([[p[0], p[2]]]))
    if not pts:
        return 0.0
    arr = np.vstack(pts)
    return convex_perimeter(arr)


def plane_girth(verts: np.ndarray, faces, origin, normal, *, vert_mask=None, radius=0.09) -> float:
    """Tape girth in an arbitrary plane: convex hull of the face-edge crossings
    of the plane through `origin` with `normal`, within `radius` of `origin`."""
    n = np.asarray(normal, float)
    n /= np.linalg.norm(n)
    o = np.asarray(origin, float)
    u = np.cross(n, [1.0, 0.0, 0.0])
    u /= np.linalg.norm(u)
    w = np.cross(n, u)
    d = (verts - o) @ n
    pts = []
    for face in faces:
        for i0, i1 in zip(face, face[1:] + face[:1]):
            if vert_mask is not None and not (vert_mask[i0] and vert_mask[i1]):
                continue
            da, db = d[i0], d[i1]
            if (da < 0) == (db < 0) or da == db:
                continue
            q = verts[i0] + da / (da - db) * (verts[i1] - verts[i0])
            if np.linalg.norm(q - o) <= radius:
                pts.append(((q - o) @ u, (q - o) @ w))
    return convex_perimeter(np.array(pts)) if len(pts) > 2 else 0.0


# ANSUR II neck circumference (Gordon et al. 2014, NATICK/TR-15/007): tape
# just below the laryngeal prominence, perpendicular to the long axis of the
# neck. Landmarks are from the runtime seat (not this script): most anterior
# point of the seated BP3D thyroid cartilage at y 1.408 m, z 0.078 m; neck
# axis through the C7 and C3 vertebral body centroids (1.3818, 0.0239) ->
# (1.4354, 0.0360), i.e. 12.7 deg forward of vertical. Re-measure if the head
# or neck seat changes.
NECK_TAPE_ORIGIN = (0.0, 1.403, 0.03)
NECK_TAPE_AXIS = (0.0, 1.4354 - 1.3818, 0.0360 - 0.0239)
# ANSUR II has only the flexed biceps circumference (elbow 90 deg, biceps
# contracted, tape at the maximum); a relaxed hanging-arm mesh cannot be taped
# to that protocol, so the meta reports the relaxed arm girth at the
# mid-acromiale-radiale level (the ISAK relaxed arm girth site), horizontal
# because the arm hangs vertically. Heights from the ANSUR II women means
# (acromialheight 1335.1, acromionradialelength 311.2 mm). Above ~30 % of the
# span the horizontal slice runs into the axilla and deltoid.
ARM_ACROMION_Y = 1.3351
ARM_ACROMION_RADIALE = 0.3112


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


# --- inserted helpers: smooth girth fit, Taubin, DQ arm repose ---

def taubin_smooth(verts, faces, *, iters=6, lam=0.33, mu=-0.34, mask=None, n=BODY_N):
    """Volume-preserving mesh fairing (Taubin 1995, SIGGRAPH).

    Taubin, G. (1995). A signal processing approach to fair surface design.
    Proc. SIGGRAPH '95, 351–358. https://doi.org/10.1145/218380.218473
    """
    adj = [set() for _ in range(n)]
    for f in faces:
        f = [i for i in f if i < n]
        m = len(f)
        for i in range(m):
            a, b = f[i], f[(i + 1) % m]
            adj[a].add(b)
            adj[b].add(a)
    nbrs = [np.fromiter(s, dtype=np.int32) for s in adj]
    v = verts[:n]
    active = np.ones(n, dtype=bool) if mask is None else np.asarray(mask[:n], dtype=bool)
    for step in (lam, mu) * iters:
        lap = np.zeros_like(v)
        for i in range(n):
            if not active[i] or len(nbrs[i]) == 0:
                continue
            lap[i] = v[nbrs[i]].mean(axis=0) - v[i]
        v[active] = v[active] + step * lap[active]
    verts[:n] = v


def _rbf_weights(ys, scales, sigma):
    ys = np.asarray(ys, dtype=np.float64)
    scales = np.asarray(scales, dtype=np.float64)
    K = np.exp(-((ys[:, None] - ys[None, :]) / sigma) ** 2)
    K = K + np.eye(len(ys)) * 1e-8
    return np.linalg.solve(K, scales - 1.0), ys, sigma


def _rbf_eval(y, coef, ys, sigma):
    y = np.asarray(y, dtype=np.float64)
    d = (y.reshape(-1, 1) - ys.reshape(1, -1)) / sigma
    return 1.0 + np.exp(-(d ** 2)) @ coef


def smooth_radial_fit(verts, faces, stations, *, iterations=3, sigma=0.09, strength=0.85, anchor_pad=None, cz_field=None, z_gain=1.0):
    """Low-frequency radial scale field s(y) fitted to tape girths.

    Each station is (y, target, vert_mask, x_sign_or_None, name) with two
    optional extras: `weight`, a continuous per-vertex weight in [0, 1] used to
    apply the field (instead of the 0/1 `vert_mask`, whose edge leaves a radial
    step), and `x_min` for the tape (see `slice_girth`). Stations that share a
    weight array (or a mask, when no weight is given) share one RBF. A Gaussian
    RBF on Y is solved so s(y_i) ≈ target/current, then xz is scaled once
    per iteration around a per-vertex centre. No per-station bump, so no
    horizontal banding.

    `anchor_pad` (m) puts the two s=1 end anchors that far beyond the outer
    stations (default 0.6 x the station span). `cz_field` is an optional
    per-vertex z centre (e.g. the back line, so the back stays put) and
    `z_gain` scales the depth part of the move (x keeps the full scale).
    """
    for it in range(iterations):
        ys, scales, masks, signs, names = [], [], [], [], []
        for st in stations:
            y, target, vm, sign, name = st[:5]
            wgt = st[5] if len(st) > 5 else None
            x_min = st[6] if len(st) > 6 else 0.11
            cx_field = st[7] if len(st) > 7 else None
            g = slice_girth(verts, faces, y, x_sign=sign, vert_mask=vm, x_min=x_min)
            if g < 1e-4 or target <= 0:
                print(f"    skip {name}: girth {g*1000:.1f} mm")
                continue
            s = 1.0 + (target / g - 1.0) * strength
            s = float(np.clip(s, 0.82, 1.22))
            ys.append(y)
            scales.append(s)
            masks.append((vm, wgt, cx_field))
            signs.append(sign)
            names.append(name)
            print(f"    {name}: {g*1000:.1f} mm  want {target*1000:.1f}  s={s:.3f}")
        if len(ys) < 2:
            return
        # group stations that share a mask kind (torso / left-leg / ...)
        # Apply one RBF per unique (mask id, sign)
        groups = {}
        for y, s, (vm, wgt, cxf), sign, name in zip(ys, scales, masks, signs, names):
            key = (id(wgt), None) if wgt is not None else (id(vm), sign)
            groups.setdefault(key, {"y": [], "s": [], "vm": vm, "w": wgt, "cxf": cxf, "sign": sign, "names": []})
            groups[key]["y"].append(y)
            groups[key]["s"].append(s)
            groups[key]["names"].append(name)
        yv = verts[:BODY_N, 1]
        for g in groups.values():
            # Anchor the ends so the field goes to 1 away from the stations.
            yy = list(g["y"])
            ss = list(g["s"])
            y_lo, y_hi = min(yy), max(yy)
            span = max(y_hi - y_lo, 0.08)
            pad = 0.6 * span if anchor_pad is None else anchor_pad
            yy = [y_lo - pad, *yy, y_hi + pad]
            ss = [1.0, *ss, 1.0]
            coef, ys_a, sig = _rbf_weights(yy, ss, sigma)
            scale = _rbf_eval(yv, coef, ys_a, sig)
            t = np.ones(BODY_N)
            if g["w"] is not None:
                t = np.clip(np.asarray(g["w"][:BODY_N], dtype=np.float64), 0.0, 1.0)
            else:
                if g["vm"] is not None:
                    t = np.where(g["vm"][:BODY_N], 1.0, 0.0)
                if g["sign"] is not None:
                    t = np.where(verts[:BODY_N, 0] * g["sign"] > 0.11, t, 0.0)
            # Neck-only masks are already narrow in x; keep as-is.
            # Blend the scale: xz' = c + (xz-c)* (1 + t*(s-1))
            live = t > 0.5 if g["w"] is not None else t > 0
            if not np.any(live):
                continue
            cx = 0.0
            if g["sign"] is not None or (g["w"] is not None and abs(float(np.median(verts[:BODY_N][live, 0]))) > 0.03):
                cx = float(np.median(verts[:BODY_N][live, 0]))
            cz = float(np.median(verts[:BODY_N][live, 2]))
            if g.get("cxf") is not None:
                # Per-vertex x centre (continuous): leg-weighted verts scale
                # about their own thigh axis, so the buttock / thigh grow in
                # girth without the legs being pushed apart.
                cx = np.asarray(g["cxf"][:BODY_N], dtype=np.float64)
            if cz_field is not None:
                cz = np.asarray(cz_field[:BODY_N], dtype=np.float64)
            s_v = 1.0 + t * (scale - 1.0)
            verts[:BODY_N, 0] = cx + (verts[:BODY_N, 0] - cx) * s_v
            verts[:BODY_N, 2] = cz + (verts[:BODY_N, 2] - cz) * (1.0 + z_gain * (s_v - 1.0))
        print(f"  smooth-fit iteration {it+1} applied")


# ----- Dual-quaternion skinning (Kavan et al. 2008) -----

def _rot_to_quat(R):
    """Unit quaternion (w, x, y, z) from a 3x3 rotation. Shepperd's method."""
    t = float(np.trace(R))
    if t > 0:
        s = math.sqrt(t + 1.0) * 2.0
        w = 0.25 * s
        x = (R[2, 1] - R[1, 2]) / s
        y = (R[0, 2] - R[2, 0]) / s
        z = (R[1, 0] - R[0, 1]) / s
    elif R[0, 0] > R[1, 1] and R[0, 0] > R[2, 2]:
        s = math.sqrt(1.0 + R[0, 0] - R[1, 1] - R[2, 2]) * 2.0
        w = (R[2, 1] - R[1, 2]) / s
        x = 0.25 * s
        y = (R[0, 1] + R[1, 0]) / s
        z = (R[0, 2] + R[2, 0]) / s
    elif R[1, 1] > R[2, 2]:
        s = math.sqrt(1.0 + R[1, 1] - R[0, 0] - R[2, 2]) * 2.0
        w = (R[0, 2] - R[2, 0]) / s
        x = (R[0, 1] + R[1, 0]) / s
        y = 0.25 * s
        z = (R[1, 2] + R[2, 1]) / s
    else:
        s = math.sqrt(1.0 + R[2, 2] - R[0, 0] - R[1, 1]) * 2.0
        w = (R[1, 0] - R[0, 1]) / s
        x = (R[0, 2] + R[2, 0]) / s
        y = (R[1, 2] + R[2, 1]) / s
        z = 0.25 * s
    q = np.array([w, x, y, z], dtype=np.float64)
    return q / (np.linalg.norm(q) + 1e-16)


def _mat_to_dq(M):
    q = _rot_to_quat(M[:3, :3])
    t = M[:3, 3]
    # dual = 0.5 * t_quat ⊗ q
    tw, tx, ty, tz = 0.0, t[0], t[1], t[2]
    qw, qx, qy, qz = q
    d = 0.5 * np.array([
        tw * qw - tx * qx - ty * qy - tz * qz,
        tw * qx + tx * qw + ty * qz - tz * qy,
        tw * qy - tx * qz + ty * qw + tz * qx,
        tw * qz + tx * qy - ty * qx + tz * qw,
    ])
    return q, d


def _dq_transform_points(q, d, pts):
    """Apply a unit dual quaternion to an (N,3) point array (Kavan 2008)."""
    # translation from dual: t = 2 * (qr.w * qd.xyz - qd.w * qr.xyz + cross(qr.xyz, qd.xyz))
    t = 2.0 * (
        q[0] * d[1:4] - d[0] * q[1:4] + np.cross(q[1:4], d[1:4])
    )
    # rotate by q: p' = p + 2 w (u × p) + 2 u × (u × p)
    u = q[1:4]
    w = q[0]
    cross1 = np.cross(u, pts)
    rot = pts + 2.0 * w * cross1 + 2.0 * np.cross(u, cross1)
    return rot + t


def dual_quaternion_skin(verts, bone_mats, influences):
    """Linear blend of dual quaternions, then normalize (Kavan et al. 2008).

    Kavan, L., Collins, S., Žára, J., & O'Sullivan, C. (2008). Geometric
    skinning with approximate dual quaternion blending. ACM ToG 27(4), 105.
    https://doi.org/10.1145/1409060.1409107

    influences: list of (bone_index, weight) arrays per vertex, or a pair
    of (idx NxK, w NxK).
    bone_mats: list of 4x4 skin matrices (posed * inv(rest)).
    """
    idx, wgt = influences
    n, k = idx.shape
    dqs = [_mat_to_dq(M) for M in bone_mats]
    qr = np.vstack([q for q, _ in dqs])
    qd = np.vstack([d for _, d in dqs])
    out = np.zeros((n, 3), dtype=np.float64)
    # process in chunks of unique weight patterns would be faster; loop bones
    # Per-vertex blend (vectorised over a batch of vertices).
    batch = 1024
    for start in range(0, n, batch):
        sl = slice(start, min(start + batch, n))
        I = idx[sl]
        W = wgt[sl]
        # hemisphere: match sign to the first non-zero influence
        q0 = qr[I[:, 0]]
        acc_r = np.zeros((len(W), 4))
        acc_d = np.zeros((len(W), 4))
        for c in range(k):
            qi = qr[I[:, c]]
            di = qd[I[:, c]]
            wc = W[:, c][:, None]
            flip = np.sum(qi * q0, axis=1) < 0
            qi = qi.copy()
            di = di.copy()
            qi[flip] *= -1
            di[flip] *= -1
            acc_r += wc * qi
            acc_d += wc * di
        nrm = np.linalg.norm(acc_r, axis=1, keepdims=True)
        nrm = np.clip(nrm, 1e-16, None)
        acc_r /= nrm
        acc_d /= nrm
        out[sl] = _dq_transform_points_batch(acc_r, acc_d, verts[sl])
    return out


def _dq_transform_points_batch(q, d, pts):
    t = 2.0 * (
        q[:, 0:1] * d[:, 1:4] - d[:, 0:1] * q[:, 1:4] + np.cross(q[:, 1:4], d[:, 1:4])
    )
    u = q[:, 1:4]
    w = q[:, 0:1]
    cross1 = np.cross(u, pts)
    rot = pts + 2.0 * w * cross1 + 2.0 * np.cross(u, cross1)
    return rot + t


def load_mhskel(path: Path):
    return json.loads(path.read_text())


def mh_joint_pos(skel, verts, joint_name):
    ids = skel["joints"][joint_name]
    return verts[list(ids)].mean(axis=0)


def mh_bone_tree(skel):
    children = {n: [] for n in skel["bones"]}
    roots = []
    for name, b in skel["bones"].items():
        p = b["parent"]
        if p and p in skel["bones"]:
            children[p].append(name)
        else:
            roots.append(name)
    return children, roots


def mh_descendants(children, name):
    out = [name]
    stack = list(children.get(name, []))
    while stack:
        c = stack.pop()
        out.append(c)
        stack.extend(children.get(c, []))
    return out


def _bone_frame(head, tail):
    y = tail - head
    ln = np.linalg.norm(y)
    y = y / (ln + 1e-16)
    hint = np.array([0.0, 0.0, 1.0])
    x = np.cross(hint, y)
    if np.linalg.norm(x) < 1e-8:
        hint = np.array([1.0, 0.0, 0.0])
        x = np.cross(hint, y)
    x = x / (np.linalg.norm(x) + 1e-16)
    z = np.cross(x, y)
    M = np.eye(4)
    M[:3, 0] = x
    M[:3, 1] = y
    M[:3, 2] = z
    M[:3, 3] = head
    return M



def fair_posterior_profile(verts, faces, *, y0=0.84, y1=1.02, n=BODY_N):
    """Remove isolated posterior spikes / a waist peplum at the iliac lip.

    1. Snap verts in the upper-gluteal / waist band whose z is much more
       posterior than their 1-ring mean (typical leftover of arm-weight
       bake or a two-vertex flap).
    2. Gaussian-fair the back silhouette and push only remaining outliers
       in to that envelope. Main gluteal volume below y0 is left alone.
    This is a geometric fairing of this mesh, not an ANSUR tape.
    """
    body = verts[:n]
    from collections import defaultdict
    adj = defaultdict(set)
    for f in faces:
        for k in range(len(f)):
            a, b = int(f[k]), int(f[(k + 1) % len(f)])
            if a < n and b < n:
                adj[a].add(b)
                adj[b].add(a)
    snapped = 0
    for _pass in range(3):
        for i in range(n):
            y, z = body[i, 1], body[i, 2]
            if y < y0 or y > y1 or abs(body[i, 0]) > 0.20:
                continue
            nbs = [j for j in adj[i] if y0 - 0.04 <= body[j, 1] <= y1 + 0.04]
            if len(nbs) < 3:
                continue
            z_mean = float(np.mean(body[nbs, 2]))
            # 15 mm more posterior than the ring = isolated spike / flap.
            if z < z_mean - 0.015:
                body[i, 2] = z_mean
                snapped += 1
    # Envelope fair on the remaining silhouette.
    ys = np.linspace(y0, y1, 36)
    env = np.zeros_like(ys)
    for i, y in enumerate(ys):
        m = (np.abs(body[:, 1] - y) < 0.015) & (np.abs(body[:, 0]) < 0.18)
        env[i] = (np.percentile(body[m, 2], 2) if m.sum() >= 8 else np.nan)
    ok = np.isfinite(env)
    if ok.sum() < 8:
        print(f"snapped posterior spike verts: {snapped}; envelope skipped")
        return snapped
    env = np.interp(ys, ys[ok], env[ok])
    sigma, slack = 0.025, 0.004
    dy = ys[1] - ys[0]
    rad = max(int(round(3 * sigma / dy)), 1)
    k = np.arange(-rad, rad + 1)
    kern = np.exp(-0.5 * (k * dy / sigma) ** 2)
    kern /= kern.sum()
    faired = np.convolve(np.pad(env, rad, mode="edge"), kern, mode="valid")
    pushed = 0
    for i in range(n):
        y, z = body[i, 1], body[i, 2]
        if y < y0 or y > y1 or abs(body[i, 0]) > 0.20:
            continue
        target = float(np.interp(y, ys, faired)) + slack
        if z < target:
            body[i, 2] = target
            pushed += 1
    print(f"snapped posterior spike verts: {snapped}; faired shelf verts: {pushed}")
    return snapped + pushed


# Soft tissue over the sacrum, skin to bone: 13.8 ± 5.0 mm by B-mode
# ultrasound (Tam, Cheung et al., RESNA 2003, "Relationship between body
# weight and tissue thickness over the ischial tuberosity and the sacrum",
# 10 healthy adults). The MakeHuman natal cleft is cut so deep over the
# lower sacrum that the display-seated sacrum (scripts/sacrum-seated.json,
# dumped by scripts/dump-seated-sacrum.ts) lay at or through its floor.
SACRAL_COVER_M = 0.0138
SACRAL_COVER_SIGMA_M = 0.010
SACRAL_COVER_SD_M = 0.005
SACRAL_APEX_TAPER_M = 0.035
# Geometric (not tissue): fall-off of the cleft field across the midline.
SACRAL_COVER_XFALL_M = 0.006


# Soft tissue over the lumbar spinous processes, skin to tip, at the
# L3/4, L4/5 and L5/S1 interspaces: 18.6, 25.4, 29.5 mm (Kaydu et al.,
# Anesth Essays Res 15(1):38, 2021, MRI, 203 adults, SD 9-15 mm), the same
# values spine-chain.ts targets. After the buttock rebuild the midline
# lumbar furrow sat only ~15 mm behind the spine-seated L4/L5 tips
# (scripts/lumbar-seated.json, dumped by scripts/dump-seated-lumbar.ts).
LUMBAR_COVER_M = {"L3": 0.0186, "L4": 0.0254, "L5": 0.0295}
# The cover is only raised to the lower end of the study's spread (mean - 1
# SD; SD 9 mm at L3/L4, 15 mm at L5 as in spine-chain.test.ts) plus a 2 mm
# margin for the seat: raising it to the means moved the whole lower back
# 15 mm back and flattened the skin lordosis from 50.9 to 42.5 deg
# (flexicurve T12-S2, Youdas, Hollman & Krause, Physiother Theory Pract
# 22(5):229, 2006: women 49.5 +- 10.7 deg).
LUMBAR_COVER_SD_M = {"L3": 0.009, "L4": 0.009, "L5": 0.015}
LUMBAR_COVER_MARGIN_M = 0.002
# Geometric (not tissue): smoothing of the field along the spine and its
# fall-off across the back (about the width of the furrow between the
# erector spinae columns), so the waist silhouette and lordosis stay smooth.
LUMBAR_COVER_SIGMA_Y_M = 0.015
LUMBAR_COVER_XFALL_M = 0.06
# Geometric (not tissue): the median furrow. Over the lumbar spine the
# spinous processes lie in a median furrow between the erector spinae
# columns (Gray's Anatomy 20th ed., "Surface Anatomy of the Back"). A field
# that only pushes the midline back leaves the back flat there, so the
# profile across is dipped at the midline by this fraction (width sigma) and
# scaled so the midline still gets exactly the cover it needs; the columns
# beside it go back a little further.
LUMBAR_FURROW_FRAC = 0.5
LUMBAR_FURROW_SIGMA_M = 0.012


def cover_lumbar(verts, lumbar_path: Path, *, n=BODY_N):
    """Move the midline lower-back skin back over L3-L5 to the cited cover.

    Need per spinous-process point = how far the skin in front of it lies
    forward of (tip z - cover). The needs are binned along y (2 mm), their
    upper envelope is blurred (Gaussian, LUMBAR_COVER_SIGMA_Y_M) until it is
    above every bin, and the posterior skin is translated back by that
    profile times a Gaussian across the midline: one smooth field."""
    if not lumbar_path.is_file():
        print(f"lumbar cover skipped: {lumbar_path} missing")
        return 0
    levels = json.loads(lumbar_path.read_text())["levels"]
    body = verts[:n]
    back = (body[:, 2] < -0.01) & (np.abs(body[:, 0]) < 0.12) & (body[:, 1] > 0.8) & (body[:, 1] < 1.1)
    g = 0.002
    ys_all = [p[1] for v in levels.values() for p in v]
    gy = np.arange(min(ys_all) - 0.06, max(ys_all) + 0.06 + g / 2, g)
    N = np.zeros(len(gy))
    for key, pts in levels.items():
        cover = LUMBAR_COVER_M[key] - LUMBAR_COVER_SD_M[key] + LUMBAR_COVER_MARGIN_M
        for x, y, z in pts:
            m = back & (np.abs(body[:, 0] - x) < 0.008) & (np.abs(body[:, 1] - y) < 0.006)
            if not m.any():
                continue
            skin_z = float(body[m, 2].mean())
            need = skin_z - (z - cover)
            if need > 0:
                iy = int(round((y - gy[0]) / g))
                N[iy] = max(N[iy], need)
    if N.max() <= 0:
        print("lumbar cover: already covered")
        return 0
    r = int(round(3 * LUMBAR_COVER_SIGMA_Y_M / g))
    kern = np.exp(-0.5 * (np.arange(-r, r + 1) * g / LUMBAR_COVER_SIGMA_Y_M) ** 2)
    kern /= kern.sum()
    # Upper envelope: running max over +-sigma, blurred, then scaled so it
    # meets every bin's need (scaling keeps it one smooth bump).
    M = np.array([N[max(0, j - r // 3):j + r // 3 + 1].max() for j in range(len(N))])
    A = np.convolve(np.pad(M, r), kern, mode="valid")
    sel = N > 1e-5
    A *= max(1.0, float(np.max(N[sel] / np.maximum(A[sel], 1e-9))))
    moved = 0
    for i in np.nonzero(back)[0]:
        x, y, z = body[i]
        a = float(np.interp(y, gy, A, left=0.0, right=0.0))
        if a < 1e-5:
            continue
        # Fade in over 10 mm behind the coronal plane (sides of the waist stay).
        wz = min(1.0, (-0.01 - z) / 0.01)
        across = math.exp(-0.5 * (x / LUMBAR_COVER_XFALL_M) ** 2) * (1.0 - LUMBAR_FURROW_FRAC * math.exp(-0.5 * (x / LUMBAR_FURROW_SIGMA_M) ** 2))
        body[i, 2] -= a * across / (1.0 - LUMBAR_FURROW_FRAC) * wz
        moved += 1
    print(f"lumbar cover: moved {moved} verts, max {A.max() * 1000:.1f} mm (need {N.max() * 1000:.1f})")
    return moved


# The acromion and the spine of the scapula are subcutaneous (Gray's
# Anatomy 20th ed., sec. 4b), covered by little more than skin: total skin
# thickness over the shoulder blade 2.47 mm in women (Hoffmann et al., J Eur
# Acad Dermatol Venereol 3(3):302, 1994, 20 MHz B-scan, 40 adults). After
# the display seat (scripts/scapula-seated.json, dumped by
# scripts/dump-seated-scapula.ts) the right acromion's posterior angle lay
# up to 3.9 mm through the skin.
SCAPULA_SKIN_M = 0.00247
# Geometric (not tissue): lateral reach of one bone point and the
# smoothing radius of the outward field.
SCAPULA_LATERAL_M = 0.015
SCAPULA_SIGMA_M = 0.012


def _vertex_normals(verts, faces, n):
    N = np.zeros((n, 3))
    for f in faces:
        f = [int(i) for i in f if int(i) < n]
        for k in range(1, len(f) - 1):
            a, b, c = verts[f[0]], verts[f[k]], verts[f[k + 1]]
            fn = np.cross(b - a, c - a)
            for i in (f[0], f[k], f[k + 1]):
                N[i] += fn
    return N / np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-12)


def cover_scapula(verts, faces, scap_path: Path, *, cover=SCAPULA_SKIN_M, n=BODY_N):
    """Push the skin out along its normals just over the seated acromion /
    scapular spine so every bone point lies >= one skin thickness inside:
    per-vertex need from the bone points in front of it (within
    SCAPULA_LATERAL_M of its normal line), spread as a max of Gaussians
    (SCAPULA_SIGMA_M) and Laplacian-faired, never below the need."""
    if not scap_path.is_file():
        print(f"scapula cover skipped: {scap_path} missing")
        return 0
    d = json.loads(scap_path.read_text())
    P = np.asarray(d["left"] + d["right"], dtype=np.float64)
    body = verts[:n]
    nrm = _vertex_normals(body, faces, n)
    lo, hi = P.min(axis=0) - 0.05, P.max(axis=0) + 0.05
    cand = np.nonzero(np.all((body > lo) & (body < hi), axis=1))[0]
    need = np.zeros(n)
    for i in cand:
        v, nv = body[i], nrm[i]
        q = P - v
        h = q @ nv
        lat = np.linalg.norm(q - h[:, None] * nv, axis=1)
        m = (lat < SCAPULA_LATERAL_M) & (h > -cover) & (h < 0.01)
        if m.any():
            need[i] = max(0.0, float((h[m] + cover).max()))
    seeds = np.nonzero(need > 0)[0]
    if not len(seeds):
        print("scapula cover: already covered")
        return 0
    F = np.zeros(n)
    for i in cand:
        dd = np.linalg.norm(body[seeds] - body[i], axis=1)
        F[i] = float((need[seeds] * np.exp(-0.5 * (dd / SCAPULA_SIGMA_M) ** 2)).max())
    adj = [set() for _ in range(n)]
    for f in faces:
        f = [int(i) for i in f if int(i) < n]
        for a_ in f:
            adj[a_].update(b_ for b_ in f if b_ != a_)
    act = [i for i in cand if F[i] > 1e-6]
    for _ in range(10):
        G = F.copy()
        for i in act:
            nb = list(adj[i])
            G[i] = 0.5 * F[i] + 0.5 * float(F[nb].mean())
        F = np.maximum(G, need)
    F[F < 1e-5] = 0.0
    body += F[:, None] * nrm
    print(f"scapula cover: {len(seeds)} seed verts, moved {int((F > 0).sum())}, max {F.max() * 1000:.1f} mm")
    return int((F > 0).sum())


def cover_sacrum(verts, faces, sacrum_path: Path, *, cover=SACRAL_COVER_M, n=BODY_N):
    """Make the natal cleft shallower only over the seated sacrum.

    A smooth ceiling S(x, y) = (dorsal sacral surface) - cover is built on a
    2 mm (x, y) grid (Gaussian, SACRAL_COVER_SIGMA_M). The posterior skin
    in front of the ceiling is translated back per (x, y) column by one
    smooth field (the slit keeps its shape, no triangle folds), falling off
    across the midline so the buttock cheeks keep their shape and depth; towards the sacral apex the cover tapers to
    the study's mean - 1 SD and the field fades out below it, so the cleft
    keeps its depth over the coccyx and perineum."""
    if not sacrum_path.is_file():
        print(f"sacral cover skipped: {sacrum_path} missing")
        return 0
    P = np.asarray(json.loads(sacrum_path.read_text())["points"], dtype=np.float64)
    body = verts[:n]
    lo, hi = P.min(axis=0), P.max(axis=0)
    cz = 0.5 * (lo[2] + hi[2])
    g = 0.002
    gx = np.arange(-0.07, 0.07 + g / 2, g)
    gy = np.arange(lo[1] - 0.02, hi[1] + 0.02 + g / 2, g)
    dors = np.full((len(gy), len(gx)), np.nan)
    post = P[P[:, 2] < cz]
    for iy, y in enumerate(gy):
        sel = post[np.abs(post[:, 1] - y) < 0.004]
        for ix, x in enumerate(gx):
            m = sel[np.abs(sel[:, 0] - x) < 0.004]
            if len(m):
                dors[iy, ix] = m[:, 2].min()
    have = np.isfinite(dors)
    # Taper towards the apex (y) and a smooth normalized Gaussian over the grid.
    ta = np.clip((gy - lo[1]) / SACRAL_APEX_TAPER_M, 0.0, 1.0)[:, None]
    ceil = np.where(have, dors - (cover - SACRAL_COVER_SD_M * (1.0 - ta)), 0.0)
    r = int(round(2.5 * SACRAL_COVER_SIGMA_M / g))
    kern = np.exp(-0.5 * (np.arange(-r, r + 1) * g / SACRAL_COVER_SIGMA_M) ** 2)
    def blur(a):
        a = np.apply_along_axis(lambda v: np.convolve(v, kern, mode="same"), 0, a)
        return np.apply_along_axis(lambda v: np.convolve(v, kern, mode="same"), 1, a)
    wsum = blur(have.astype(float))
    S = np.where(wsum > 1e-6, blur(ceil) / np.maximum(wsum, 1e-9), np.nan)
    # Field weight: where the bone is (smoothed coverage), faded out below the apex.
    fy = np.clip((gy - (lo[1] - 0.012)) / 0.012, 0.0, 1.0)[:, None]
    W = np.clip(wsum / wsum.max() * 3.0, 0.0, 1.0) * (fy * fy * (3 - 2 * fy))
    def at(F, x, y):
        fx, fyy = (x - gx[0]) / g, (y - gy[0]) / g
        jx, jy = int(np.clip(fx, 0, len(gx) - 2)), int(np.clip(fyy, 0, len(gy) - 2))
        tx, ty = fx - jx, fyy - jy
        return (F[jy, jx] * (1 - tx) + F[jy, jx + 1] * tx) * (1 - ty) + (F[jy + 1, jx] * (1 - tx) + F[jy + 1, jx + 1] * tx) * ty
    # Only the cleft moves: Gaussian fall-off across the midline (the
    # buttock cheeks keep their shape and depth).
    def mxw(x):
        return math.exp(-0.5 * (x / SACRAL_COVER_XFALL_M) ** 2)
    idx = [i for i in range(n) if body[i, 2] < cz and gx[0] <= body[i, 0] <= gx[-1] and gy[0] <= body[i, 1] <= gy[-1]]
    idx = [i for i in idx if np.isfinite(at(S, body[i, 0], body[i, 1]))]
    orig = body[idx].copy()
    total = np.zeros(len(idx))
    # The slit (its floor and the walls right beside it) is translated back
    # per (x, y) column by one smooth field until no skin lies in front of S:
    # the slit keeps its own shape (no fold, no doubled surface), and the
    # field falls off across the midline (mxw) so the inner cheeks do not
    # bulge past the outer ones. Iterated, as the blur spreads each need.
    pos_of = {i: q for q, i in enumerate(idx)}
    ring = [[] for _ in idx]
    for f in faces:
        f = [int(i) for i in f if int(i) < n]
        for a_ in f:
            if a_ in pos_of:
                ring[pos_of[a_]].extend(b_ for b_ in f if b_ != a_)
    ring = [sorted(set(r)) for r in ring]

    def fair_total(t, iters=10):
        # Laplacian fairing of the z move over the mesh (outside the region
        # the move is 0), so neighbours never tilt a triangle over.
        for _ in range(iters):
            t2 = t.copy()
            for q in range(len(idx)):
                if ring[q]:
                    nb = [t[pos_of[j]] if j in pos_of else 0.0 for j in ring[q]]
                    t2[q] = t[q] + 0.5 * (float(np.mean(nb)) - t[q])
            t = np.maximum(t2, 0.0)
        return t

    for it in range(16):
        if it == 8:
            total = fair_total(total)
        need = np.zeros((len(gy), len(gx)))
        cnt = np.zeros((len(gy), len(gx)))
        worst_need = 0.0
        for q, i in enumerate(idx):
            x, y = orig[q, 0], orig[q, 1]
            z = orig[q, 2] - total[q]
            e = max(0.0, z - at(S, x, y)) * at(W, x, y)
            worst_need = max(worst_need, e)
            jx, jy = int(round((x - gx[0]) / g)), int(round((y - gy[0]) / g))
            need[jy, jx] = max(need[jy, jx], e)
            cnt[jy, jx] = 1.0
        if worst_need < 3e-4:
            break
        bc = blur(cnt)
        f = np.where(bc > 1e-6, blur(need) / np.maximum(bc, 1e-9), 0.0)
        for q, i in enumerate(idx):
            total[q] += 1.6 * at(f, orig[q, 0], orig[q, 1]) * mxw(orig[q, 0])
    for q, i in enumerate(idx):
        body[i, 2] = orig[q, 2] - total[q]
    moved = int((total > 1e-4).sum())
    worst = float(total.max()) if len(total) else 0.0
    print(f"sacral cover: moved {moved} verts, max {worst*1000:.1f} mm")
    return moved


def repose_arms_hanging(verts, skel, raw_weights, faces, *, n_body=BODY_N):
    """Bake A-pose → hanging arms with the full default MH rig and DQ skinning.

    Standing protocol (arms hanging naturally at the sides): Gordon et al.
    2014, 2012 Anthropometric Survey of U.S. Army Personnel (ANSUR II),
    NATICK/TR-15/007, standing posture for stature and most girths.

    Swing is split between clavicle (~25%) and shoulder (~75%) so no single
    joint carries the full ~42° abduction. Dual-quaternion blending (Kavan
    2008) of the full 163-bone default weights avoids the candy-wrap that
    3-bone LBS produced on this mesh. A small clearance offset is applied
    only if a hand would otherwise intersect the hip — that offset is a
    geometric clearance, not an ANSUR measurement.
    """
    children, _ = mh_bone_tree(skel)
    rest_ht = {}
    for name, b in skel["bones"].items():
        h = mh_joint_pos(skel, verts, b["head"])
        t = mh_joint_pos(skel, verts, b["tail"])
        rest_ht[name] = (h, t)

    posed_ht = {k: (h.copy(), t.copy()) for k, (h, t) in rest_ht.items()}

    def apply_hinge(bone, R):
        head, _ = posed_ht[bone]
        for name in mh_descendants(children, bone):
            h, t = posed_ht[name]
            posed_ht[name] = ((h - head) @ R.T + head, (t - head) @ R.T + head)

    def hinge_align(bone, src_head, src_tail, dst_dir):
        """Rotate `bone` and its descendants so src_tail-src_head maps to dst_dir."""
        R = rot_between(src_tail - src_head, dst_dir)
        apply_hinge(bone, R)

    for side in ("L", "R"):
        sgn = 1.0 if side == "L" else -1.0
        sh = f"upperarm01.{side}"
        el_name = f"lowerarm01.{side}"
        wr_name = f"wrist.{side}"
        sh_h, _ = posed_ht[sh]
        el_h, _ = posed_ht[el_name]
        # Hang from the glenohumeral joint (upperarm01 head, same as
        # joint-l/r-shoulder). shoulder01 is a more medial girdle bone;
        # rotating it dragged the chest wall into a waist peplum. mostly down, a
        # little lateral so the hand clears the greater trochanter, and a
        # little forward of the thigh. The 8° of abduction and 5° of
        # flexion are a geometric clearance on this mesh, not an ANSUR
        # measurement (ANSUR II only specifies "arms hanging naturally").
        length = np.linalg.norm(el_h - sh_h)
        abd = math.radians(8.0)
        flex = math.radians(5.0)
        dst = np.array([
            sgn * length * math.sin(abd) * math.cos(flex),
            -length * math.cos(abd) * math.cos(flex),
            length * math.sin(flex),
        ])
        hinge_align(sh, sh_h, el_h, dst)
        # Straighten the elbow: the A-pose forearm points forward, and
        # leaving that local bend put the hands in front of the pelvis.
        el_h2, _ = posed_ht[el_name]
        wr_h2, _ = posed_ht[wr_name]
        flen = np.linalg.norm(wr_h2 - el_h2)
        sh_h2, _ = posed_ht[sh]
        hum = el_h2 - sh_h2
        hum = hum / (np.linalg.norm(hum) + 1e-16)
        hinge_align(el_name, el_h2, wr_h2, hum * flen)
        el_h3, _ = posed_ht[el_name]
        sh_h3, _ = posed_ht[sh]
        wr_h3, _ = posed_ht[wr_name]
        d = el_h3 - sh_h3
        abd_d = math.degrees(math.atan2(abs(d[0]), max(-d[1], 1e-9)))
        print(f"  {side} arm after repose: abd={abd_d:.2f} deg  sh={sh_h3} el={el_h3} wr={wr_h3}")

    # Skin matrices
    names = list(skel["bones"].keys())
    name_i = {n: i for i, n in enumerate(names)}
    mats = []
    for name in names:
        rest = _bone_frame(*rest_ht[name])
        pose = _bone_frame(*posed_ht[name])
        mats.append(pose @ np.linalg.inv(rest))

    # Full (un-truncated) influences for the bake, top-8 is plenty
    n = n_body
    acc = np.zeros((n, len(names)), dtype=np.float64)
    for bname, entries in raw_weights.items():
        if bname not in name_i:
            continue
        bi = name_i[bname]
        for vi, w in entries:
            if vi < n:
                acc[vi, bi] += float(w)
    # normalize and keep top 8
    K = 8
    idx = np.zeros((n, K), dtype=np.int32)
    wgt = np.zeros((n, K), dtype=np.float64)
    for i in range(n):
        row = acc[i]
        order = np.argsort(row)[::-1][:K]
        vals = row[order]
        s = vals.sum()
        if s <= 1e-8:
            idx[i, 0] = 0
            wgt[i, 0] = 1.0
        else:
            idx[i] = order
            wgt[i] = vals / s

    body = verts[:n].copy()
    posed = dual_quaternion_skin(body, mats, (idx, wgt))
    # Only move verts that actually have arm/clavicle/shoulder weight, so a
    # numerical drift cannot walk the torso.
    arm_bones = []
    for side in ("L", "R"):
        for root in (f"clavicle.{side}", f"shoulder01.{side}"):
            if root in children or root in skel["bones"]:
                arm_bones.extend(mh_descendants(children, root))
    arm_idx = {name_i[b] for b in arm_bones if b in name_i}
    w_arm = np.zeros(n)
    for c in range(K):
        for bi in arm_idx:
            w_arm += wgt[:, c] * (idx[:, c] == bi)
    def dist_to_chain(pts, joints):
        dmin = np.full(len(pts), 1e9)
        for a, b in zip(joints[:-1], joints[1:]):
            ab = b - a
            l2 = float(np.dot(ab, ab)) + 1e-16
            tpar = np.clip(((pts - a) @ ab) / l2, 0, 1)
            closest = a + tpar[:, None] * ab
            dmin = np.minimum(dmin, np.linalg.norm(pts - closest, axis=1))
        return dmin
    # Classify the torso wall in the *rest* (A-pose) configuration. The hanging
    # arm sits next to the waist, so a posed-chain distance test would leave
    # shoulder-weighted waist verts unrestored and form a peplum / back shelf.
    d_rest = np.full(n, 1e9)
    for side in ("L", "R"):
        joints = np.vstack([
            rest_ht[f"upperarm01.{side}"][0],
            rest_ht[f"lowerarm01.{side}"][0],
            rest_ht[f"wrist.{side}"][0],
            rest_ht[f"wrist.{side}"][1],
        ])
        d_rest = np.minimum(d_rest, dist_to_chain(body, joints))
    torso_wall = (
        (d_rest > 0.07)
        & (w_arm < 0.35)
        & (body[:, 1] > 0.62)
        & (body[:, 1] < 1.30)
        & (np.abs(body[:, 0]) < 0.22)
    )
    # Smoothstep on arm weight, but never mix the rest-pose torso wall.
    w = np.clip((w_arm - 0.10) / 0.45, 0, 1)
    w = np.where(torso_wall, 0.0, w)
    mix = (w * w * (3 - 2 * w))[:, None]
    verts[:n] = body * (1 - mix) + posed * mix
    verts[:n][torso_wall] = body[torso_wall]
    # Any leftover posterior displacement of the lumbar / waist wall (a shelf
    # or "peplum") is restored to the pre-hang surface.
    flap = (
        (body[:, 1] > 0.70)
        & (body[:, 1] < 1.22)
        & (d_rest > 0.05)
        & (w_arm < 0.35)
        & (
            (verts[:n, 2] < body[:, 2] - 0.004)
            | (verts[:n, 2] < -0.03)
        )
    )
    verts[:n][flap] = body[flap]
    print(f"  torso-wall held: {int(torso_wall.sum())}  posterior flap restored: {int(flap.sum())}")

    seam = (w_arm > 0.08) & (w_arm < 0.85)
    if np.any(seam):
        taubin_smooth(verts, faces, iters=4, lam=0.33, mu=-0.34, mask=seam, n=n)
    return {
        "arm_weight_max": float(w_arm.max()),
        "n_arm_verts": int((w_arm > 0.1).sum()),
        "n_seam": int(seam.sum()),
    }


# DQ self-check: rigid translation+rotation must be exact for weight=1
def _check_dq():
    R = rot_between(np.array([0.0, 1.0, 0.0]), np.array([1.0, 0.0, 0.0]))
    M = np.eye(4)
    M[:3, :3] = R
    M[:3, 3] = [0.1, 0.2, -0.3]
    pts = np.array([[0.0, 0.0, 0.0], [1.0, 0.0, 0.0], [0.0, 0.5, 0.2]])
    idx = np.zeros((len(pts), 2), dtype=np.int32)
    w = np.zeros((len(pts), 2))
    w[:, 0] = 1
    got = dual_quaternion_skin(pts, [M], (idx, w))
    want = pts @ R.T + M[:3, 3]
    err = np.max(np.abs(got - want))
    if err > 1e-8:
        raise SystemExit(f"DQ self-check failed, max err {err}")
    print(f"DQ self-check ok (max err {err:.2e})")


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


def side_weight(skin_i, skin_w, ids):
    """Summed skin weight of body verts on the bones `ids` (continuous, 0..1)."""
    w = np.zeros(BODY_N)
    for k in range(skin_i.shape[1]):
        for b in ids:
            w += skin_w[:BODY_N, k] * (skin_i[:BODY_N, k] == b)
    return np.clip(w, 0.0, 1.0)


def buttock_station_y(verts, non_arm, *, y0=0.80, y1=0.95, step=0.002, band=0.006):
    """Height of maximum posterior protrusion of the buttocks.

    ANSUR II buttock circumference is taped "at the level of the maximum
    protrusion of the right buttock" (Gordon et al. 2014, NATICK/TR-15/007,
    measurement 23). Searched on the mesh in y0..y1 m: the most posterior
    (min z) non-arm vertex within |x| < 0.16 m.
    """
    body = verts[:BODY_N]
    best_y, best_z = None, 1e9
    for y in np.arange(y0, y1 + 1e-9, step):
        m = non_arm[:BODY_N] & (np.abs(body[:, 1] - y) <= band) & (np.abs(body[:, 0]) < 0.16)
        if m.sum() < 4:
            continue
        z = float(np.percentile(body[m, 2], 1))
        if z < best_z:
            best_y, best_z = float(y), z
    return best_y if best_y is not None else HIP_Y + LEN["pelvis"] * 0.18


def measure_report(verts, faces, *, torso_mask=None, arm_mask=None, leg_mask=None, neck_mask=None, hip_y=None, thigh_mask=None):
    body = verts[:BODY_N]
    ymin, ymax = float(body[:, 1].min()), float(body[:, 1].max())
    height = ymax - ymin
    # Y stations as fractions of height, refined by known skeleton
    waist_y = WAIST_HEIGHT_OMPHALION
    chest_y = CHEST_HEIGHT
    non_arm = ~arm_mask if arm_mask is not None else None
    if hip_y is None:
        hip_y = BUTTOCK_HEIGHT
    thigh_y = HIP_Y - LEN["thigh"] * 0.15
    calf_y = HIP_Y - LEN["thigh"] - LEN["shank"] * 0.32
    ankle_y = FOOT_H + 0.02
    out = {
        "height": height,
        "ymin": ymin,
        "ymax": ymax,
        "width": float(body[:, 0].max() - body[:, 0].min()),
        "depth": float(body[:, 2].max() - body[:, 2].min()),
        "chest": slice_girth(verts, faces, chest_y, vert_mask=torso_mask),
        "waist": slice_girth(verts, faces, waist_y, vert_mask=torso_mask),
        # Full tape round both buttocks (torso + legs), not the torso-only arc.
        "hips": slice_girth(verts, faces, hip_y, vert_mask=non_arm),
        "neck": plane_girth(verts, faces, NECK_TAPE_ORIGIN, NECK_TAPE_AXIS, vert_mask=neck_mask if neck_mask is not None else torso_mask, radius=0.08),
        "thigh": slice_girth(verts, faces, thigh_y, x_sign=1, vert_mask=thigh_mask if thigh_mask is not None else leg_mask, x_min=0.0),
        "calf": slice_girth(verts, faces, calf_y, x_sign=1, vert_mask=leg_mask),
        "biceps": slice_girth(verts, faces, ARM_ACROMION_Y - ARM_ACROMION_RADIALE * 0.5, x_sign=1, vert_mask=arm_mask, band=0.003),
        "ankle": slice_girth(verts, faces, ankle_y, x_sign=1, vert_mask=leg_mask),
        "hip_breadth": float(2 * np.abs(body[(non_arm if non_arm is not None else np.ones(BODY_N, bool))[:BODY_N] & (body[:, 1] > 0.70) & (body[:, 1] < 0.95), 0]).max()),
        "stations": dict(chest=chest_y, waist=waist_y, hips=hip_y, neck=NECK_TAPE_ORIGIN[1],
                         thigh=thigh_y, calf=calf_y, biceps=ARM_ACROMION_Y - ARM_ACROMION_RADIALE * 0.5, ankle=ankle_y),
    }
    return out


# Natural-waist girth for the ANSUR II mean woman. ANSUR II has no natural-
# indentation tape, ANSUR 1988 does: women n=2208 (Gordon et al. 1989,
# NATICK/TR-89/044; public file ansur_women.txt), WAIST_CIRC_NATURAL 725.5 +- 63.0
# mm at WAIST_HT_NATURAL 1056.5 +- 51.7 mm. A least-squares fit in those women of
# the natural waist on waist (omphalion), chest and buttock circumference and
# stature (resid. SD 23.4 mm; natural waist height on the same: resid. SD 22.3
# mm), evaluated at the ANSUR II female means (860.9, 946.9, 1021.2, 1628.5 mm)
# gives 773.1 mm at 1058.7 mm. The same 1988 fit predicts the ANSUR II waist and
# hip breadths within 12 and 7 mm, so the transfer is close.
NATURAL_WAIST = 0.7731
NATURAL_WAIST_HEIGHT = 1.0587
# Underbust (ANSUR 1988 CHEST_CIRC-BELOW_BUST_, women 769.7 +- 51.0 mm), same
# regression at the ANSUR II means: 800.6 mm (resid. SD 23.8 mm). Taped just
# below the breasts: the inframammary fold of this skin is at y 1.134-1.146 m
# (commit 1ca0c32), so the tape is at 1.130 m. A later narrow, x-only field
# (weight 0 above 1.126 m and for |x| < 12 cm (the fold band), so the official-breast lift and the
# 7th costal cartilage stay) pulls the flanks toward 800.6 until the rib
# floor. 801 mm is not reachable: at the current AP (235 mm, z_gain 0 so
# the front linea alba / rectus and the back spine chain stay) the floor
# (rib 260 mm at y 1.130 + 2 * 20.9 mm) caps the tape at ~892 mm. The
# seated cage is already at the female outer width (Weaver / Robinson et al.
# 2024, Front Bioeng Biotechnol 12:1432911, women 25-45 y, n large: bounding-
# box width 275.43 +- 19.82 mm; this cage max 269 mm, -0.32 SD) and was
# scaled to ANSUR II chestbreadth (269.33 mm) in bp3d_regional_fit.py, so the
# lower ribs are not widened further here. 801 would need a narrower cage or
# a flatter front, which is not justified by those sources.
UNDERBUST = 0.8006
UNDERBUST_HEIGHT = 1.130
UNDERBUST_LO_Y = 1.108
UNDERBUST_WEIGHT_Y0 = 1.100
UNDERBUST_WEIGHT_Y1 = 1.126
# Depth share of the correction pass: z is left alone (z_gain 0). The back
# belongs to the spine chain, the front to the official linea alba / rectus
# (static BP3D meshes), so the natural waist comes off the flanks only.
TRUNK_CORR_Z_GAIN = 0.0
# Lateral floor over the seated rib cage (scripts/rib-profile-seated.json):
# the official BP3D external oblique over the lower ribs (FMA13335, packed
# mesh, lateral thickness 4.8-7.9 mm at y 1.04-1.14 m; the thickest, 7.9 mm,
# so the whole official slab fits: with the median 6.5 mm the envelope seat
# crushed one more internal-oblique triangle to zero area) plus the
# project's skin + subcutaneous clearance (Lemon et al. 2021, 12.98 mm skin to
# anterior sternal cortex in women; MUSCLE_ENVELOPE_MARGIN_M.trunk). Consistent
# with the ultrasound skin-to-liver-capsule distance through the right lower
# intercostal window, 16.4 +- 3.0 mm at BMI 22.5 (Qin et al. 2025, QIMS, n=238),
# which also includes the intercostal layer.
EXT_OBLIQUE_LATERAL_M = 0.0079
LEMON_SKIN_SUBCUT_M = 0.01298
RIB_LATERAL_FLOOR_M = EXT_OBLIQUE_LATERAL_M + LEMON_SKIN_SUBCUT_M


def _trunk_edges(faces, torso_mask):
    e = set()
    for f in faces:
        for i0, i1 in zip(f, f[1:] + f[:1]):
            if i0 < BODY_N and i1 < BODY_N and torso_mask[i0] and torso_mask[i1]:
                e.add((min(i0, i1), max(i0, i1)))
    return np.array(sorted(e), dtype=np.int64)


def _half_breadths(verts, edges, rib):
    """Per band and side, the most lateral point of the trunk section (edge
    crossings of the plane y, so sparse vertex rows do not read as dents)."""
    a, b = verts[edges[:, 0]], verts[edges[:, 1]]
    out = {"left": [], "right": []}
    for y in rib["y"]:
        da, db = a[:, 1] - y, b[:, 1] - y
        cross = (da * db <= 0) & (da != db)
        t = da[cross] / (da[cross] - db[cross])
        x = a[cross, 0] + t * (b[cross, 0] - a[cross, 0])
        out["left"].append(float(x.max()) if np.any(x > 0) else 0.0)
        out["right"].append(float((-x).max()) if np.any(x < 0) else 0.0)
    return out


def _rib_floor_violation(verts, edges, rib, ref_half):
    """Worst shortfall (m) of the trunk half-breadth below the rib floor.

    Per 5 mm band with ribs, each side's trunk section must reach
    rib + RIB_LATERAL_FLOOR_M or, where the legacy skin was already closer,
    its legacy half-breadth (never asks for more than before).
    """
    half = _half_breadths(verts, edges, rib)
    worst = 0.0
    for side in ("left", "right"):
        for r, h, h0 in zip(rib[side], half[side], ref_half[side]):
            if r <= 0:
                continue
            worst = max(worst, min(r + RIB_LATERAL_FLOOR_M, h0) - h)
    return worst


def trunk_tape_correction(verts, faces, torso_mask, non_arm, w_trunk, rib_path: Path):
    """Re-tape the trunk at the ANSUR heights after the legacy pass.

    Stations: the natural waist (ANSUR 1988 regression above) between three
    pins (plus the underbust at its legacy girth, see UNDERBUST) that keep
    what already matches ANSUR II: the
    omphalion waist (ANSUR II value), the chest tape at the bustpoint height
    (ANSUR II chestheight; legacy girth kept, +0.3 SD after the breast wrap, so
    the official breast tissue needs no more lift) and the buttock tape
    (legacy girth kept). Same smooth radial field as the girth fit, band-limited
    (anchors 8 cm beyond the outer stations), x only about the midline, so the
    back (spine chain) and the front (linea alba / rectus) stay where they are.
    The natural-waist tape goes toward NATURAL_WAIST only as far as the flanks
    keep RIB_LATERAL_FLOOR_M over the seated rib cage (bisection on the tape
    target). A second, narrow x-only field then pulls the underbust (see
    UNDERBUST) the same way, with vertex weight 0 above the inframammary
    fold. Reached values are printed and go into the meta.
    """
    body = verts[:BODY_N]
    rj = json.loads(rib_path.read_text())
    n = len(rj["left"])
    rib = {"y": [rj["y0"] + k * rj["dy"] for k in range(n)], "left": rj["left"], "right": rj["right"]}
    keep = [k for k, y in enumerate(rib["y"]) if 1.0 <= y <= 1.16]
    rib = {key: [v[k] for k in keep] for key, v in rib.items()}
    edges = _trunk_edges(faces, torso_mask)
    ref_half = _half_breadths(verts, edges, rib)
    cz = np.zeros(BODY_N)
    cx0 = np.zeros(BODY_N)
    legacy_nw = slice_girth(verts, faces, NATURAL_WAIST_HEIGHT, vert_mask=torso_mask)
    legacy_ub = slice_girth(verts, faces, UNDERBUST_HEIGHT, vert_mask=torso_mask)
    legacy_chest = slice_girth(verts, faces, CHEST_HEIGHT, vert_mask=torso_mask)
    legacy_butt = slice_girth(verts, faces, BUTTOCK_HEIGHT, vert_mask=non_arm, x_min=0.0)

    def run(nw, v):
        smooth_radial_fit(
            v, faces,
            [
                (BUTTOCK_HEIGHT, legacy_butt, non_arm, None, "buttock (pin)", w_trunk, 0.0, cx0),
                (WAIST_HEIGHT_OMPHALION, GIRTH["waist"], torso_mask, None, "waist@omphalion", w_trunk, 0.11, cx0),
                (NATURAL_WAIST_HEIGHT, nw, torso_mask, None, "natural waist", w_trunk, 0.11, cx0),
                (UNDERBUST_HEIGHT, legacy_ub, torso_mask, None, "underbust (pin)", w_trunk, 0.11, cx0),
                (CHEST_HEIGHT, legacy_chest, torso_mask, None, "chest@bustpoint (pin)", w_trunk, 0.11, cx0),
            ],
            iterations=6, sigma=0.06, strength=0.8, anchor_pad=0.08, cz_field=cz, z_gain=TRUNK_CORR_Z_GAIN,
        )

    import contextlib
    import io

    def ok(nw):
        v = verts.copy()
        with contextlib.redirect_stdout(io.StringIO()):
            run(nw, v)
        return _rib_floor_violation(v, edges, rib, ref_half) <= 0.0005

    def bisect(want, legacy, fn):
        if fn(want):
            return want
        lo, hi = want, legacy
        for _ in range(9):
            mid = 0.5 * (lo + hi)
            if fn(mid):
                hi = mid
            else:
                lo = mid
        return hi

    print(f"trunk tape correction (ANSUR heights, x only); legacy natural waist {legacy_nw * 1000:.1f}, underbust {legacy_ub * 1000:.1f} mm")
    nw = bisect(NATURAL_WAIST, legacy_nw, ok)
    run(nw, verts)
    print(f"  natural-waist tape target {nw * 1000:.1f} mm (ANSUR-derived {NATURAL_WAIST * 1000:.1f}; rib floor {RIB_LATERAL_FLOOR_M * 1000:.1f} mm)")
    ub = _underbust_lateral_cinch(verts, faces, torso_mask, w_trunk, edges, rib, ref_half, cz, cx0)
    return nw, ub



def _underbust_weight(verts, w_trunk):
    """1 on the underbust flanks, 0 at and above the inframammary fold
    and on the front (so the official-breast lift and the fold stay)."""
    y = verts[:BODY_N, 1]
    t = np.zeros(BODY_N)
    y0, mid, y1 = UNDERBUST_WEIGHT_Y0, UNDERBUST_LO_Y, UNDERBUST_WEIGHT_Y1
    # rise y0 -> mid, hold mid -> 1.125, fall to 0 at y1 (1.132, below the fold).
    hold = 1.120
    m = (y >= y0) & (y <= mid)
    u = (y[m] - y0) / (mid - y0)
    t[m] = u * u * (3 - 2 * u)
    t[(y > mid) & (y < hold)] = 1.0
    m = (y >= hold) & (y <= y1)
    u = (y[m] - hold) / (y1 - hold)
    t[m] = 1.0 - u * u * (3 - 2 * u)
    # Sides only: the inframammary fold is at |x| 0.08-0.125 m, y 1.134-1.146
    # (commit 1ca0c32). |x| < 12 cm stays; full at |x| > 14 cm (the flank bulge).
    ax = np.abs(verts[:BODY_N, 0])
    tx = np.clip((ax - 0.12) / 0.02, 0.0, 1.0)
    tx = tx * tx * (3.0 - 2.0 * tx)
    return np.clip(np.asarray(w_trunk[:BODY_N], dtype=np.float64), 0.0, 1.0) * t * tx


def _underbust_lateral_cinch(verts, faces, torso_mask, w_trunk, edges, rib, ref_half, cz, cx0):
    """Cinch the underbust flanks toward UNDERBUST, stopped by the rib floor.

    Isolated from the main trunk RBF (sigma 3 cm, weight 0 above the fold)
    so the official-breast lift and costal cartilages 6-7 are not dragged.
    """
    import contextlib
    import io
    w_ub = _underbust_weight(verts, w_trunk)
    before = slice_girth(verts, faces, UNDERBUST_HEIGHT, vert_mask=torso_mask)
    g_lo = slice_girth(verts, faces, UNDERBUST_LO_Y, vert_mask=torso_mask)

    def run(target, v):
        smooth_radial_fit(
            v, faces,
            [
                (UNDERBUST_LO_Y, g_lo, torso_mask, None, "underbust-lo (pin)", w_ub, 0.11, cx0),
                (UNDERBUST_HEIGHT, target, torso_mask, None, "underbust", w_ub, 0.11, cx0),
            ],
            iterations=6, sigma=0.03, strength=0.8, anchor_pad=0.04, cz_field=cz, z_gain=TRUNK_CORR_Z_GAIN,
        )

    def ok(target):
        v = verts.copy()
        with contextlib.redirect_stdout(io.StringIO()):
            run(target, v)
        return _rib_floor_violation(v, edges, rib, ref_half) <= 0.0005

    if ok(UNDERBUST):
        target = UNDERBUST
    else:
        lo, hi = UNDERBUST, before
        for _ in range(9):
            mid = 0.5 * (lo + hi)
            if ok(mid):
                hi = mid
            else:
                lo = mid
        target = hi
    print(f"  underbust field (x only, fold pinned): {before * 1000:.1f} toward {UNDERBUST * 1000:.1f}, target {target * 1000:.1f} mm")
    run(target, verts)
    after = slice_girth(verts, faces, UNDERBUST_HEIGHT, vert_mask=torso_mask)
    print(f"  underbust tape {before * 1000:.1f} -> {after * 1000:.1f} mm (ANSUR-derived {UNDERBUST * 1000:.1f}; rib floor {RIB_LATERAL_FLOOR_M * 1000:.1f} mm)")
    return after


# ANSUR II women (public working data, n=1986; Gordon et al. 2014): breadth
# and depth at the two trunk tapes, mean and SD in m. waistbreadth /
# waistdepth are taken at the omphalion, hipbreadth at the lateral buttock
# landmarks (buttock level), buttockdepth at the posterior buttock point.
TAPE_SHAPE = {
    "omphalion": dict(y=WAIST_HEIGHT_OMPHALION, girth=(0.86094, 0.0999), breadth=(0.2999, 0.0330), depth=(0.2130, 0.0314)),
    "buttock": dict(y=BUTTOCK_HEIGHT, girth=(1.02122, 0.0759), breadth=(0.3538, 0.0267), depth=(0.2329, 0.0243)),
}


def _section_pts(verts, edges, y):
    a, b = verts[edges[:, 0]], verts[edges[:, 1]]
    da, db = a[:, 1] - y, b[:, 1] - y
    cross = (da * db <= 0) & (da != db)
    t = (da[cross] / (da[cross] - db[cross]))[:, None]
    p = a[cross] + t * (b[cross] - a[cross])
    return p[:, [0, 2]]


def trunk_shape_balance(verts, faces, non_arm, w_trunk):
    """Breadth / depth of the omphalion and buttock sections toward ANSUR II.

    The girth fit scales x and z together, so a section keeps the MakeHuman
    aspect: at the omphalion 323 x 206 mm and at the buttock 374 x 233 mm vs
    ANSUR II 300 x 213 and 354 x 233 (breadths +0.7 SD). Per station, one x
    scale (about the midline) and one z scale are chosen on a grid to minimise
    the summed squared z-scores of breadth and depth against the ANSUR
    II mean / SD (TAPE_SHAPE) with the fitted girth held within 0.4 %, then spread over y with the same Gaussian RBF as
    the girth fit (anchors 7 cm beyond the stations, so the natural waist above
    and the thighs below stay). z scales about the back line at the omphalion
    (the lumbar back belongs to the spine chain) and about the section's own
    middle at the buttock.
    """
    body = verts[:BODY_N]
    edges = _trunk_edges(faces, non_arm)
    names = ["buttock", "omphalion"]
    best = {}
    for name in names:
        st = TAPE_SHAPE[name]
        P = _section_pts(verts, edges, st["y"])
        zc = P[:, 1].min() if name == "omphalion" else 0.5 * (P[:, 1].min() + P[:, 1].max())
        g0 = convex_perimeter(P)
        scores = []
        for sx in np.arange(0.90, 1.0001, 0.005):
            for sz in np.arange(0.97, 1.12, 0.005):
                Q = np.c_[P[:, 0] * sx, zc + (P[:, 1] - zc) * sz]
                g = convex_perimeter(Q)
                br = float(np.ptp(Q[:, 0]))
                dp = float(np.ptp(Q[:, 1]))
                z2 = ((br - st["breadth"][0]) / st["breadth"][1]) ** 2 + ((dp - st["depth"][0]) / st["depth"][1]) ** 2
                if abs(g - g0) > 0.004 * g0 and not (abs(sx - 1.0) < 1e-9 and abs(sz - 1.0) < 1e-9):
                    continue
                scores.append((z2, sx, sz, g, br, dp))
        z0 = [sc for sc in scores if abs(sc[1] - 1.0) < 1e-9 and abs(sc[2] - 1.0) < 1e-9][0]
        bst = min(scores)
        best[name] = (bst[1], bst[2], zc)
        print(f"  {name}: girth/breadth/depth {z0[3]*1000:.0f}/{z0[4]*1000:.0f}/{z0[5]*1000:.0f} -> {bst[3]*1000:.0f}/{bst[4]*1000:.0f}/{bst[5]*1000:.0f} mm (sx {bst[1]:.3f}, sz {bst[2]:.3f}; sum z^2 {z0[0]:.2f} -> {bst[0]:.2f})")
    # Only the omphalion is applied: at the buttock the best girth-preserving
    # pair (sx 0.985, sz 1.015: breadth 374 -> 369 mm, depth +3 mm) buys
    # 0.2 SD and costs the ANSUR buttock girth 0.4 % (hip-fairing keeps it
    # within 1 %), so the buttock section stays as fitted.
    ys = [TAPE_SHAPE["omphalion"]["y"]]
    pad, sigma = 0.07, 0.05
    yy = [ys[0] - pad, ys[0], ys[0] + pad]
    y = body[:, 1]
    t = np.clip(np.asarray(w_trunk[:BODY_N], dtype=np.float64), 0.0, 1.0)
    fields = []
    for k in (0, 1):
        coef, ys_a, sig = _rbf_weights(yy, [1.0, best["omphalion"][k], 1.0], sigma)
        f = _rbf_eval(y, coef, ys_a, sig)
        f = np.where((y < yy[0]) | (y > yy[-1]), 1.0, f)
        fields.append(1.0 + t * (f - 1.0))
    sx_v, sz_v = fields
    cz = best["omphalion"][2]
    verts[:BODY_N, 0] = body[:, 0] * sx_v
    verts[:BODY_N, 2] = cz + (body[:, 2] - cz) * sz_v


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--mh-root", type=Path, default=Path("/tmp/makehuman-src"))
    ap.add_argument("--out", type=Path, default=Path(__file__).resolve().parent.parent / "public/skin/female-ansur.bin")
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

    # Low-frequency girth fit (no per-station rings), then a light Taubin
    # pass so residual loop-spacing from the hm08 grid is not exaggerated.
    print("smooth low-frequency girth fit")
    # Legacy pass: the de Leva station heights this skin was fitted with up to
    # 2026-12 (chest tape on the lower rib cage at 1.091 m, waist 0.985 m). Kept
    # as the first pass so the back contour (lumbar / sacral / scapular covers,
    # spine chain and every seat validated on it) does not move; the correction
    # pass below re-tapes the trunk at the ANSUR II heights.
    chest_y = HIP_Y + LEN["pelvis"] + LEN["mid"] * 0.55
    waist_y = HIP_Y + LEN["pelvis"]
    non_arm = ~arm_mask
    hips_y = BUTTOCK_HEIGHT
    print(f"buttock tape at the ANSUR buttock height y = {hips_y:.3f} m (mesh max posterior protrusion: {buttock_station_y(verts, non_arm):.3f} m)")
    neck_y = HIP_Y + LEN["pelvis"] + LEN["mid"] + LEN["up"] + 0.04
    thigh_y = HIP_Y - LEN["thigh"] * 0.15
    calf_y = HIP_Y - LEN["thigh"] - LEN["shank"] * 0.32
    biceps_y = HIP_Y + LEN["pelvis"] + LEN["mid"] + LEN["up"] * 0.42 - LEN["uarm"] * 0.4
    ankle_y = FOOT_H + 0.02
    # Continuous apply weights (no 0/1 mask edge, so no radial step at the
    # torso/leg weight boundary). Trunk field: torso and legs together (the
    # buttock is mostly leg-weighted), arms excluded with the same w_arm < 0.25
    # edge as before so the shoulder, arm and hand skin do not move.
    # Leg fields: the summed skin weight on that side's leg bones.
    w_trunk = np.where(w_arm < 0.25, 1.0, 0.0)
    w_leg_l = side_weight(skin_i, skin_w, [SKIN_BONES.index(n) for n in ("hipL", "kneeL", "ankleL", "ballL")])
    w_leg_r = side_weight(skin_i, skin_w, [SKIN_BONES.index(n) for n in ("hipR", "kneeR", "ankleR", "ballR")])
    # Thigh axes (median x of each thigh at 0.70–0.85 m) and a continuous
    # per-vertex centre for the trunk field: 0 on the torso, the thigh axis
    # on leg-weighted skin, blended by the skin weights.
    body_y = verts[:BODY_N, 1]
    band = (body_y > 0.70) & (body_y < 0.85)
    ax_l = float(np.median(verts[:BODY_N][band & (w_leg_l > 0.5), 0]))
    ax_r = float(np.median(verts[:BODY_N][band & (w_leg_r > 0.5), 0]))
    cx_trunk = w_leg_l * ax_l + w_leg_r * ax_r
    print(f"thigh axes x: L {ax_l:.3f}  R {ax_r:.3f} m")
    stations = [
        (chest_y, GIRTH["chest"], torso_mask, None, "chest", w_trunk, 0.11, cx_trunk),
        (waist_y, GIRTH["waist"], torso_mask, None, "waist", w_trunk, 0.11, cx_trunk),
        # ANSUR buttock tape: round both buttocks (full non-arm section).
        (hips_y, GIRTH["buttock"], non_arm, None, "hips", w_trunk, 0.0, cx_trunk),
        # Thigh tape per leg, medial side included (x_min=0); only verts that
        # belong mostly to that leg, so the perineum does not pin the hull.
        (thigh_y, GIRTH["thigh"], w_leg_l > 0.5, 1, "thighL", w_leg_l, 0.0),
        (thigh_y, GIRTH["thigh"], w_leg_r > 0.5, -1, "thighR", w_leg_r, 0.0),
        (calf_y, GIRTH["calf"], leg_mask, 1, "calfL", w_leg_l),
        (calf_y, GIRTH["calf"], leg_mask, -1, "calfR", w_leg_r),
        (biceps_y, GIRTH["biceps"], arm_mask, 1, "bicepsL"),
        (biceps_y, GIRTH["biceps"], arm_mask, -1, "bicepsR"),
        (ankle_y, GIRTH["ankle"], leg_mask, 1, "ankleL", w_leg_l),
        (ankle_y, GIRTH["ankle"], leg_mask, -1, "ankleR", w_leg_r),
    ]
    # Neck is handled separately with a narrower sigma so shoulders stay put.
    smooth_radial_fit(verts, body_faces, stations, iterations=4, sigma=0.10, strength=0.80)
    nw_target, ub_target = trunk_tape_correction(verts, body_faces, torso_mask, non_arm, w_trunk, Path(__file__).with_name("rib-profile-seated.json"))
    print("trunk section shape (breadth / depth toward ANSUR II)")
    trunk_shape_balance(verts, body_faces, non_arm, w_trunk)
    print("neck (narrow field)")
    smooth_radial_fit(
        verts, body_faces,
        [(neck_y, GIRTH["neck"], neck_mask, None, "neck")],
        iterations=2, sigma=0.04, strength=0.55,
    )
    print("Taubin fairing (volume-preserving)")
    taubin_smooth(verts, body_faces, iters=5, lam=0.32, mu=-0.33, mask=None)

    place_on_ground(verts)
    h = stature_of(verts)
    verts[:, 1] *= ANSUR_STATURE / h
    place_on_ground(verts)

    # (The old fixed "posterior fin" clip, z < -0.125 squashed by 0.2 for |x| < 0.12
    # near HIP_Y, is gone: it made the flat gluteal shelf and the notch where the
    # clamp ended. The fin came from the torso-only buttock tape over-scaling the
    # torso arc; the full-section tape and continuous weights above remove it.)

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
        # The flattening leaves a sunken plate with steep walls (a dark pit at the
        # mons in every view). Fair the pubic patch and its rim so it blends.
        mons = (
            (np.abs(verts[:BODY_N, 0]) < 0.075)
            & (verts[:BODY_N, 1] > HIP_Y - 0.10)
            & (verts[:BODY_N, 1] < HIP_Y + 0.09)
            & (verts[:BODY_N, 2] > -0.01)
        )
        taubin_smooth(verts, body_faces, iters=12, lam=0.5, mu=-0.52, mask=mons)
        print(f"faired mons patch verts: {int(mons.sum())}")

    # Bake a natural hanging-arm rest with the full MH default skeleton.
    print("repose arms to hanging rest (DQ, full default weights)")
    _check_dq()
    skel = load_mhskel(root / "makehuman/data/rigs/default.mhskel")
    info = repose_arms_hanging(verts, skel, raw, body_faces)
    print("  arm verts moved:", info)
    place_on_ground(verts)
    h = stature_of(verts)
    verts[:, 1] *= ANSUR_STATURE / h
    place_on_ground(verts)
    fair_posterior_profile(verts, body_faces, n=BODY_N)
    cover_lumbar(verts, Path(__file__).with_name("lumbar-seated.json"))
    cover_sacrum(verts, body_faces, Path(__file__).with_name("sacrum-seated.json"))
    cover_scapula(verts, body_faces, Path(__file__).with_name("scapula-seated.json"))
    # Neck girth to ANSUR II (scripts/mh_neck_girth.py): smooth radial field
    # on the neck band, more at the sides/back, face and jaw fixed.
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    from mh_neck_girth import fit_neck_girth
    neck_before = plane_girth(verts, body_faces, NECK_TAPE_ORIGIN, NECK_TAPE_AXIS, vert_mask=neck_mask, radius=0.08)
    neck_scale, neck_after = fit_neck_girth(
        verts, body_faces, weight_on([SKIN_BONES.index("head")]), torso_mask,
        lambda V: plane_girth(V, body_faces, NECK_TAPE_ORIGIN, NECK_TAPE_AXIS, vert_mask=neck_mask, radius=0.08),
        GIRTH["neck"], n=BODY_N,
    )
    print(f"neck field: scale {neck_scale * 1000:.2f} mm, tape {neck_before * 1000:.1f} -> {neck_after * 1000:.1f} mm")
    # Recompute A-pose marker: should now be near 0 (hanging).
    sh = J("joint-l-shoulder")
    el = J("joint-l-elbow")
    # Helper cubes were not DQ-skinned (they sit after BODY_N and have no
    # body weights). Use the skinned mesh: mean of shoulder-weighted verts
    # is messy, so estimate from the already-posed arm bbox later.
    d = el - sh
    # Keep the constant for logs; runtime rest is hanging (0°).
    hanging_abd_deg = 0.0
    print(f"runtime rest abduction: {hanging_abd_deg:.2f} deg (helpers unsinned; mesh is hanging)")

    report = measure_report(verts, body_faces, torso_mask=torso_mask, arm_mask=arm_mask, leg_mask=leg_mask, neck_mask=neck_mask, thigh_mask=w_leg_l > 0.5)
    print(f"final measures (m), buttock tape at y = {report['stations']['hips']:.3f} (max posterior protrusion {buttock_station_y(verts, ~arm_mask):.3f}), hip breadth {report['hip_breadth']*1000:.1f} mm (ANSUR {BREADTH['hip']*1000:.1f}):")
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
    # Same vertex band as before the tape-height fix (centre 1.091 m), so the
    # runtime bust morph keeps its vertex set semantics.
    chest_y = HIP_Y + LEN["pelvis"] + LEN["mid"] * 0.55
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
        "girth_notes": {
            "neck": "plane perpendicular to the neck axis (C7-C3 bodies) just below the laryngeal prominence, as ANSUR II neckcircumference",
            "biceps": "relaxed hanging arm at mid acromion-radiale (y 1.180); ANSUR II value is bicepscircumferenceflexed (elbow 90 deg, contracted), so not like-for-like",
        },
        "bbox": {"miny": report["ymin"], "maxy": report["ymax"], "width": report["width"], "depth": report["depth"]},
        "verts": BODY_N,
        "tris": int(len(faces_idx) / 3),
        "bytes": size,
        "bones": SKIN_BONES,
        "apose_abd_deg": hanging_abd_deg,
        "neck_field": {"scale_m": neck_scale, "tape_before_m": neck_before, "tape_after_m": neck_after, "module": "scripts/mh_neck_girth.py"},
        "bind_pose": "relaxed-standing-arms-hanging",
        "bind_pose_note": "ANSUR II standing protocol, Gordon et al. 2014 NATICK/TR-15/007; DQ bake of the default MH rig (Kavan 2008).",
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
