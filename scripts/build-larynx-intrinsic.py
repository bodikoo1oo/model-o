#!/usr/bin/env python3
"""Intrinsic laryngeal muscles back on their cartilages (sidecar).

The MUS2 pack and the laryngeal cartilage pack each seat every official
BodyParts3D 4.0 mesh with its own regional bone-field rigid Kabsch. For the
big muscles that is harmless; for the small intrinsic muscles of the larynx
it rotated them 5-50 deg and moved them 5-21 mm off the cartilages they
attach to (vocalis 13 mm above the vocal process, cricothyroid 21 mm above
the cricoid arch), so they stood out of the throat skin.

This script restores the official BodyParts3D relation: for every intrinsic
muscle (FMA46570 group) it takes the source mesh in the source frame,
applies the thyroid cartilage's own packing transform (Kabsch source ->
packed thyroid, exact), and records the rigid transform packed muscle ->
that target (ICP on the identical point set; MUS2 reorders vertices). At
runtime (head-follow.ts carryIntrinsicLarynx) the muscle is p' = R p + t +
the thyroid's packed -> seated translation, i.e. it rides with the larynx.

    python3 scripts/build-larynx-intrinsic.py   # needs /tmp/bp3d (see build-bp3d-muscles.py)
"""
from __future__ import annotations

import argparse
import importlib.util
import itertools
import json
import zipfile
from pathlib import Path

import numpy as np
from scipy.spatial import cKDTree

ROOT = Path(__file__).resolve().parents[1]


def _mod(name, f):
    s = importlib.util.spec_from_file_location(name, ROOT / "scripts" / f)
    m = importlib.util.module_from_spec(s)
    s.loader.exec_module(m)
    return m


INTRINSIC = (
    "thyro_arytenoid", "vocalis", "lateral_crico_arytenoid", "posterior_crico_arytenoid",
    "oblique_arytenoid", "transverse_arytenoid", "aryepiglotticus",
    "oblique_part_of_cricothyroid", "straight_part_of_cricothyroid",
)


def kabsch(a, b):
    ca, cb = a.mean(0), b.mean(0)
    u, _, vt = np.linalg.svd((a - ca).T @ (b - cb))
    d = np.sign(np.linalg.det(vt.T @ u.T))
    r = vt.T @ np.diag([1, 1, d]) @ u.T
    return r, cb - r @ ca


def icp(p, q, iters=60):
    """Rigid (R, t) with R p + t ~ q for the same shape in another vertex order."""
    cp, cq = p.mean(0), q.mean(0)
    _, _, vp = np.linalg.svd(p - cp, full_matrices=False)
    _, _, vq = np.linalg.svd(q - cq, full_matrices=False)
    tree, best = cKDTree(q), None
    for sg in itertools.product([1, -1], repeat=3):
        r = vq.T @ np.diag(sg) @ vp
        if np.linalg.det(r) < 0:
            continue
        t = cq - r @ cp
        for _ in range(iters):
            _, ix = tree.query(p @ r.T + t)
            r, t = kabsch(p, q[ix])
        d, _ = tree.query(p @ r.T + t)
        if best is None or d.mean() < best[0]:
            best = (d.mean(), d.max(), r, t)
    return best


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--bp3d", type=Path, default=Path("/tmp/bp3d"))
    ap.add_argument("--packed", type=Path, default=Path("/tmp/larynx-packed.json"),
                    help="packed meshes, from: npx tsx scripts/dump-larynx-packed.mts /tmp/larynx-packed.json")
    ap.add_argument("--out", type=Path, default=ROOT / "src/model/larynx-intrinsic-seat.ts")
    a = ap.parse_args()
    mus = _mod("bp3d_muscles_build", "build-bp3d-muscles.py")
    vis = _mod("bp3d_viscera_build", "build-bp3d-viscera.py")
    B = a.bp3d
    parts, children, elem = mus.load_tables(B / "isa_parts_list_e.txt", B / "isa_inclusion_relation_list.txt", B / "isa_element_parts.txt")
    zf = zipfile.ZipFile(B / "isa_BP3D_4.0_obj_99.zip")
    mins, maxs = mus.bone_aabb_from_source(zf, parts, children, elem)
    scale = 1.62843 / ((maxs[2] - mins[2]) / 1000.0)

    def src(fjs):
        return np.vstack([vis.xform(mus.load_obj_bytes(zf.read(f"isa_BP3D_4.0_obj_99/{fj}.obj"))[0], mins, scale) for fj in fjs])

    packed = json.loads(a.packed.read_text())
    thy = np.array(packed["cart"]["thyroid_cartilage"]).reshape(-1, 3)
    rc, tc = kabsch(src(["FJ2808"]), thy)
    meta = json.loads((ROOT / "public/muscles/muscles.meta.json").read_text())
    out = {
        "source": "BodyParts3D 4.0 99% IS-A set (DBCLS), CC BY 4.0; see LICENSES/BODYPARTS3D.md",
        "frame": "thyroid cartilage packing transform (FJ2808 source -> packed thyroid, Kabsch, exact)",
        "apply": "p' = R p_packed + t, then + the thyroid's packed -> seated translation",
        "muscles": {},
    }
    for c in meta["catalog"]:
        if not c["id"].startswith(INTRINSIC):
            continue
        p = np.array(packed["mus"][c["id"]]).reshape(-1, 3)
        mean, mx, r, t = icp(p, src(c["fjs"]) @ rc.T + tc)
        ang = float(np.degrees(np.arccos(min(1.0, (np.trace(r) - 1) / 2))))
        out["muscles"][c["id"]] = {
            "fma": c["fma"], "fjs": c["fjs"], "R": np.round(r, 9).tolist(), "t": np.round(t, 9).tolist(),
            "rot_deg": round(ang, 2), "icp_mean_mm": round(float(mean) * 1000, 4), "icp_max_mm": round(float(mx) * 1000, 4),
        }
        print(f"{c['id']:32s} rot {ang:5.1f} deg  icp mean {mean * 1000:.3f} max {mx * 1000:.3f} mm")
    body = json.dumps(out["muscles"], indent=1)
    a.out.write_text(
        "/* Generated by scripts/build-larynx-intrinsic.py, do not edit.\n"
        f" * {out['source']}\n * Frame: {out['frame']}.\n * Apply: {out['apply']}. */\n"
        "export type IntrinsicLarynxSeat = { fma: string; fjs: string[]; R: number[][]; t: number[]; rot_deg: number; icp_mean_mm: number; icp_max_mm: number };\n"
        f"export const INTRINSIC_LARYNX_SEAT: Record<string, IntrinsicLarynxSeat> = {body};\n"
    )
    print("wrote", a.out)


if __name__ == "__main__":
    main()
