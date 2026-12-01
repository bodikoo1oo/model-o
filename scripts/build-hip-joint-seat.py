#!/usr/bin/env python3
"""Hip joint seat: where each femoral head belongs in the packed pelvis.

The packer's regional female fit (build-bp3d-muscles.py /
build-bp3d-bones.py, load_fitted_bones) displaces each bone by its own
regional field. Measured on the packed skeleton the femur and the hip
bone took different fields at the hip joint: the femoral head centre
sits ~52 mm lateral and ~9 mm high of its socket (head-to-hip surface
gap 15.8 mm L / 12.4 mm R; official BodyParts3D 4.0: 0.4 / 1.0 mm,
head centre -> acetabulum sphere centre 1.8 mm).

This script reads the official BodyParts3D 4.0 (CC BY 4.0) femur and hip
bone, fits
  - the official femoral head sphere (iterative algebraic sphere fit on
    the medial top 6 cm, then on the verts within 4 mm of the sphere),
  - the official acetabulum sphere (hip-bone verts within R + 12 mm of
    the head centre),
and maps both centres into the packed frame with the packed HIP BONE's
own least-squares affine (official rows matched exactly to the packer's
pre/post rows). That is where the head must go: the official head-socket
relation carried by the pelvis' own regional fit. No geometry is added.

Output: public/bones/hip-joint-seat.json (packed, pre-pose coordinates,
metres). src/model/hip-joint-seat.ts swings each packed femur about its
knee onto that target at display time.
"""
from __future__ import annotations

import importlib.util
import json
import sys
import zipfile
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(HERE))
spec = importlib.util.spec_from_file_location("bm", HERE / "build-bp3d-muscles.py")
bm = importlib.util.module_from_spec(spec)
spec.loader.exec_module(bm)  # type: ignore[union-attr]

ZIP = Path("/tmp/bp3d/isa_BP3D_4.0_obj_99.zip")
TABLES = Path("/tmp/bp3d")
OUT = ROOT / "public/bones/hip-joint-seat.json"
SIDES = {"L": ("FJ3259", "FJ3288", 1.0), "R": ("FJ3365", "FJ3152", -1.0)}  # femur, hip bone


def affine_fit(P: np.ndarray, Q: np.ndarray):
    X = np.hstack([P, np.ones((len(P), 1))])
    M, *_ = np.linalg.lstsq(X, Q, rcond=None)
    A = M.T
    rms = float(np.sqrt(((X @ M - Q) ** 2).sum(1).mean()))
    return A, rms


def apply(A: np.ndarray, P: np.ndarray) -> np.ndarray:
    return P @ A[:, :3].T + A[:, 3]


def sphere(P: np.ndarray):
    A = np.hstack([2 * P, np.ones((len(P), 1))])
    b = (P ** 2).sum(1)
    q, *_ = np.linalg.lstsq(A, b, rcond=None)
    c = q[:3]
    return c, float(np.sqrt(q[3] + c @ c))


def head_sphere(F: np.ndarray, sgn: float):
    top = F[F[:, 1] > F[:, 1].max() - 0.06]
    xm = np.quantile(top[:, 0] * sgn, 0.35)
    c, R = sphere(top[top[:, 0] * sgn < xm])
    for _ in range(3):
        d = np.linalg.norm(F - c, axis=1)
        c, R = sphere(F[np.abs(d - R) < 0.004])
    return c, R


def main() -> None:
    parts, children, elem = bm.load_tables(
        TABLES / "isa_parts_list_e.txt", TABLES / "isa_inclusion_relation_list.txt", TABLES / "isa_element_parts.txt"
    )
    zf = zipfile.ZipFile(ZIP)
    mins, maxs = bm.bone_aabb_from_source(zf, parts, children, elem)
    s = bm.ANSUR_STATURE / (float(maxs[2] - mins[2]) / 1000.0)

    def xform(v):
        o = np.empty_like(v)
        o[:, 0] = v[:, 0] * s / 1000
        o[:, 1] = (v[:, 2] - mins[2]) * s / 1000
        o[:, 2] = -v[:, 1] * s / 1000
        return o

    pre, post = bm.load_fitted_bones(zf, parts, children, elem, mins, s)
    keyrow: dict = {}
    for i, r in enumerate(np.round(pre, 9)):
        keyrow.setdefault(tuple(r), []).append(i)

    def official(fj):
        return xform(bm.load_obj_bytes(zf.read(f"isa_BP3D_4.0_obj_99/{fj}.obj"))[0])

    def rows(V):
        return np.array(sorted({i for r in np.round(V, 9) for i in keyrow.get(tuple(r), [])}))

    out = {
        "source": "BodyParts3D 4.0 (CC BY 4.0, DBCLS) femur + hip bone; packed frame of build-bp3d-bones.py",
        "method": "official femoral head / acetabulum sphere centres mapped by the packed hip bone's least-squares affine",
        "sides": {},
    }
    for side, (ffj, hfj, sgn) in SIDES.items():
        F, H = official(ffj), official(hfj)
        hc, hR = head_sphere(F, sgn)
        ac, aR = sphere(H[np.linalg.norm(H - hc, axis=1) < hR + 0.012])
        rf, rh = rows(F), rows(H)
        Af, rmsf = affine_fit(pre[rf], post[rf])
        Ah, rmsh = affine_fit(pre[rh], post[rh])
        by_hip = apply(Ah, hc[None])[0]
        by_fem = apply(Af, hc[None])[0]
        acet = apply(Ah, ac[None])[0]
        out["sides"][side] = {
            "head_target_m": [round(float(x), 6) for x in by_hip],
            "acetabulum_centre_m": [round(float(x), 6) for x in acet],
            "packed_head_centre_m": [round(float(x), 6) for x in by_fem],
            "official_head_radius_mm": round(hR * 1000, 2),
            "official_acetabulum_radius_mm": round(aR * 1000, 2),
            "official_head_to_acetabulum_mm": round(float(np.linalg.norm(ac - hc)) * 1000, 2),
            "packed_dislocation_mm": [round(float(x) * 1000, 1) for x in by_fem - by_hip],
            "affine_rms_mm": {"femur": round(rmsf * 1000, 3), "hip_bone": round(rmsh * 1000, 3)},
        }
        print(side, json.dumps(out["sides"][side]))
    OUT.write_text(json.dumps(out, indent=1) + "\n")
    print("wrote", OUT)


if __name__ == "__main__":
    main()
