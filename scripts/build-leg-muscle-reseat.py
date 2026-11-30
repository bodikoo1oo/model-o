#!/usr/bin/env python3
"""Per-muscle rigid corrections for the fibula mis-seat (display-time sidecar).

build-bp3d-muscles.py seats every official muscle file with ONE rigid
Kabsch fit onto (pre + bone displacement field). That field came from
the regional bone fit, which snapped the fibula onto the tibial
knee->ankle line (see build-fibula-seat.py), so muscles that sat near
the fibula in the official source were dragged with it (~33 mm medial,
~20 mm down, ~19 mm anterior).

This script replays exactly that step twice, with the same functions:
  K_bad  = kabsch(pre, pre + field(pre, post))            (what shipped)
  K_good = kabsch(pre, pre + field(pre, post_fibula_fixed))
where post_fibula_fixed applies the official tibia map to the fibula
(public/bones/fibula-seat.json). The correction K_good o K_bad^-1 per
packed muscle is written to public/muscles/leg-reseat.json and applied
at display time. Official shapes are untouched (rigid only).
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
from shape_preserving import kabsch_rigid  # noqa: E402

ZIP = Path("/tmp/bp3d/isa_BP3D_4.0_obj_99.zip")
LEG_JOINT = ("hipL", "hipR", "kneeL", "kneeR", "ankleL", "ankleR", "ballL", "ballR")


def rigid(P, Q):
    R, t, _ = kabsch_rigid(P, Q)
    return np.asarray(R), np.asarray(t).reshape(3)


def main() -> None:
    parts, children, elem = bm.load_tables(
        Path("/tmp/bp3d/isa_parts_list_e.txt"),
        Path("/tmp/bp3d/isa_inclusion_relation_list.txt"),
        Path("/tmp/bp3d/isa_element_parts.txt"),
    )
    mmeta = json.loads((ROOT / "public/muscles/muscles.meta.json").read_text())
    bmeta = json.loads((ROOT / "public/bones/skeleton.meta.json").read_text())
    seat = json.loads((ROOT / "public/bones/fibula-seat.json").read_text())
    fib_fj = {b["fj"]: ("L" if b["english"].startswith("left") else "R")
              for b in bmeta["catalog"] if "fibula" in b["english"]}
    out = {
        "source": "BodyParts3D 4.0 (CC BY 4.0) muscle OBJs; replay of build-bp3d-muscles.py rigid bone-field seat",
        "method": "per packed muscle: K_good o K_bad^-1, K = kabsch(pre, pre + field(pre, post)); post fibula rows moved by fibula-seat.json",
        "muscles": {},
    }
    with zipfile.ZipFile(ZIP) as zf:
        mins, maxs = bm.bone_aabb_from_source(zf, parts, children, elem)
        s = bm.ANSUR_STATURE / (float(maxs[2] - mins[2]) / 1000.0)

        def xform(v):
            o = np.empty_like(v)
            o[:, 0] = v[:, 0] * s / 1000.0
            o[:, 1] = (v[:, 2] - mins[2]) * s / 1000.0
            o[:, 2] = -v[:, 1] * s / 1000.0
            return o

        pre, post = bm.load_fitted_bones(zf, parts, children, elem, mins, s)
        post_good = post.copy()
        # Tag fibula rows by matching their pre (scaled source) coordinates.
        for fj, side in fib_fj.items():
            fv = xform(bm.load_obj_bytes(zf.read(f"isa_BP3D_4.0_obj_99/{fj}.obj"))[0])
            keys = {tuple(np.round(r, 9)) for r in fv}
            mask = np.array([tuple(np.round(r, 9)) in keys for r in pre])
            M = np.asarray(seat["sides"][side]["affine_rows"])
            rows = post[mask]
            post_good[mask] = rows @ M[:, :3].T + M[:, 3]
            print(f"fibula {side}: {mask.sum()} rows tagged")
        g_bad = bm.build_delta_grid(pre, post)
        g_good = bm.build_delta_grid(pre, post_good)
        for m in mmeta["catalog"]:
            if m["joint"] not in LEG_JOINT:
                continue
            vs = []
            for fj in m["fjs"]:
                try:
                    v, _ = bm.load_obj_bytes(zf.read(f"isa_BP3D_4.0_obj_99/{fj}.obj"))
                except KeyError:
                    continue
                if len(v):
                    vs.append(xform(v))
            if not vs:
                continue
            P = np.vstack(vs)
            Rb, tb = rigid(P, P + bm.sample_delta(*g_bad, P))
            Rg, tg = rigid(P, P + bm.sample_delta(*g_good, P))
            # C = K_good o K_bad^-1 : x -> Rg Rb^T (x - tb) + tg
            Rc = Rg @ Rb.T
            tc = tg - Rc @ tb
            cen = (P @ Rb.T + tb).mean(0)
            shift = float(np.linalg.norm(Rc @ cen + tc - cen) * 1000)
            if shift < 0.5:
                continue
            out["muscles"][m["id"]] = {
                "R": Rc.tolist(),
                "t": tc.tolist(),
                "centroid_shift_mm": round(shift, 2),
            }
            print(f"{m['id']:40s} {shift:6.1f} mm")
    (ROOT / "public/muscles/leg-reseat.json").write_text(json.dumps(out, indent=1) + "\n")


if __name__ == "__main__":
    main()
