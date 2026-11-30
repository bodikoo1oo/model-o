#!/usr/bin/env python3
"""Recover the official tibia–fibula relation lost in the regional fit.

bp3d_regional_fit.py snapped BOTH the tibia and the fibula with
axial_map(own long ends -> knee, ankle). That put the fibula's own
long axis onto the tibial knee->ankle line: in the packed skeleton the
fibula sits inside / medial of the tibia and spans the same height
(fibular head level with the tibial plateau). In the official
BodyParts3D 4.0 (CC BY 4.0) source, the fibula is posterolateral and
its head sits below the lateral tibial condyle.

The correct placement is the TIBIA's map applied to the fibula. This
script reproduces both maps exactly (same xform, same end_centroids /
long_ends / axial_map, same MANN-K knee/ankle joints) and writes the
affine  A_tibia o A_fibula^-1  per side. Applied at display time to the
packed fibula it restores the official relative position. No geometry
is invented; only the official relation is restored.

Output: public/bones/fibula-seat.json
"""
from __future__ import annotations

import json
import sys
import zipfile
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from bp3d_regional_fit import axial_map, end_centroids, mannk_joints  # noqa: E402

ZIP = Path("/tmp/bp3d/isa_BP3D_4.0_obj_99.zip")
META = HERE.parent / "public/bones/skeleton.meta.json"
OUT = HERE.parent / "public/bones/fibula-seat.json"


def load_obj(data: bytes) -> np.ndarray:
    vs = [tuple(map(float, l.split()[1:4])) for l in data.decode("latin1").splitlines() if l.startswith("v ")]
    return np.asarray(vs, dtype=np.float64)


def main() -> None:
    meta = json.loads(META.read_text())
    fj = {b["english"]: b["fj"] for b in meta["catalog"]}
    s = float(meta["scale"])
    J = mannk_joints()

    with zipfile.ZipFile(ZIP) as zf:
        def load(name: str) -> np.ndarray:
            v = load_obj(zf.read(f"isa_BP3D_4.0_obj_99/{fj[name]}.obj"))
            out = np.empty_like(v)
            # same axes/scale as build-bp3d-bones.py xform; the y offset
            # (mins[2]) cancels in a map that is fixed by the joints.
            out[:, 0] = v[:, 0] * s / 1000.0
            out[:, 1] = v[:, 2] * s / 1000.0
            out[:, 2] = -v[:, 1] * s / 1000.0
            return out

        result = {
            "source": "BodyParts3D 4.0 (CC BY 4.0, DBCLS) tibia/fibula OBJ, isa_BP3D_4.0_obj_99",
            "method": "affine = axial_map(tibia ends -> knee, ankle) o inverse(axial_map(fibula ends -> knee, ankle)); same functions as scripts/bp3d_regional_fit.py",
            "sides": {},
        }
        for side, tag in (("L", "left"), ("R", "right")):
            tib = load(f"{tag} tibia")
            fib = load(f"{tag} fibula")
            # The y offset of xform is unknown here; long_ends picks the
            # proximal end by distance to the knee joint, which needs the
            # absolute frame. Use the higher end as proximal instead
            # (both bones are vertical in the source).
            def ends(v):
                lo, hi, _ = end_centroids(v)
                return (hi, lo) if hi[1] > lo[1] else (lo, hi)
            knee, ankle = np.asarray(J[f"knee{side}"]), np.asarray(J[f"ankle{side}"])
            tp, td = ends(tib)
            fp, fd = ends(fib)
            # Four non-coplanar probe points in the packed (post fibula map) frame.
            probes_src = np.vstack([fp, fd, fp + [0.03, 0, 0], fp + [0, 0, 0.03], fd + [0.02, 0.01, 0.02]])
            packed = axial_map(probes_src, fp, fd, knee, ankle)
            correct = axial_map(probes_src, tp, td, knee, ankle)
            X = np.hstack([packed, np.ones((len(packed), 1))])
            M, *_ = np.linalg.lstsq(X, correct, rcond=None)  # 4x3
            resid = float(np.abs(X @ M - correct).max())
            fib_packed = axial_map(fib, fp, fd, knee, ankle)
            fib_ok = axial_map(fib, tp, td, knee, ankle)
            tib_ok = axial_map(tib, tp, td, knee, ankle)
            result["sides"][side] = {
                "affine_rows": M.T.tolist(),  # 3x4: [R|t] acting on (x,y,z,1)
                "fit_residual_mm": resid * 1000,
                "fibula_head_below_tibial_top_mm": float((tib_ok[:, 1].max() - fib_ok[:, 1].max()) * 1000),
                "fibula_centroid_shift_mm": ((fib_ok.mean(0) - fib_packed.mean(0)) * 1000).tolist(),
                "fibula_minus_tibia_centroid_mm": ((fib_ok.mean(0) - tib_ok.mean(0)) * 1000).tolist(),
            }
    OUT.write_text(json.dumps(result, indent=1) + "\n")
    print(json.dumps(result, indent=1))


if __name__ == "__main__":
    main()
