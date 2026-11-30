#!/usr/bin/env python3
"""Pack the official BodyParts3D 4.0 trachea (FMA 7394 / FJ2541, CC BY 4.0)
as a muscle-view neck fill.

Source: BodyParts3D / Anatomography version 4.0, 99% polygon-reduced IS-A
set, DBCLS. "BodyParts3D, © The Database Center for Life Science licensed
under CC Attribution 4.0 International".
https://dbarchive.biosciencedbc.jp/en/bodyparts3d/lic.html

Placement is exactly the one `build-bp3d-viscera.py` already computes for
its trachea reference: crown-to-toe stature scale (ANSUR II female mean
1628.43 mm, Gordon et al. 2014) + the regional bone-field rigid Kabsch
used for the muscles, cartilage and viscera. Shape is untouched.

Why: in muscle-only views the front of the neck between the infrahyoid
straps read as a black hole (shot 357). The thyroid gland is absent from
every allowed source and is not invented; the trachea is the real
structure behind the straps below the cricoid. The HRA trachea in the
organs layer sits ~70 mm more posterior (inside the BP3D vertebral AP
range, see viscera.meta.json) and cannot fill that gap.

Output: public/organs/neck-airway.json (positions/indices base64 inside;
no new decoder entry needed).
"""
from __future__ import annotations

import base64
import importlib.util
import json
import sys
import zipfile
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[0]
sys.path.insert(0, str(HERE))
spec = importlib.util.spec_from_file_location("visc", HERE / "build-bp3d-viscera.py")
visc = importlib.util.module_from_spec(spec)
spec.loader.exec_module(visc)
mus = visc.mus
from shape_preserving import kabsch_rigid  # noqa: E402

ZIP = Path("/tmp/bp3d/isa_BP3D_4.0_obj_99.zip")
FJ, FMA = "FJ2541", "FMA7394"


def main():
    parts, children, elem = mus.load_tables(
        Path("/tmp/bp3d/isa_parts_list_e.txt"),
        Path("/tmp/bp3d/isa_inclusion_relation_list.txt"),
        Path("/tmp/bp3d/isa_element_parts.txt"),
    )
    with zipfile.ZipFile(ZIP) as zf:
        mins, maxs = mus.bone_aabb_from_source(zf, parts, children, elem)
        scale = visc.ANSUR_STATURE / (float(maxs[2] - mins[2]) / 1000.0)
        grid, weight, gmin, cell = visc.load_or_build_bone_field(zf, parts, children, elem, mins, scale, visc.CACHE)
        v, faces = mus.load_obj_bytes(zf.read(f"isa_BP3D_4.0_obj_99/{FJ}.obj"))
    v0 = visc.xform(v, mins, scale)
    target = v0 + mus.sample_delta(grid, weight, gmin, cell, v0)
    _, _, v1 = kabsch_rigid(v0, target)
    tris = np.asarray(faces, dtype=np.int64).reshape(-1, 3)
    assert v1.shape[0] < 65535
    enc = lambda a, dt: base64.b64encode(np.ascontiguousarray(a, dt).tobytes()).decode()
    c = v1.mean(0)
    out = {
        "source": "BodyParts3D / Anatomography version 4.0, 99% polygon-reduced IS-A set, DBCLS",
        "license": "CC-BY-4.0",
        "attribution": visc.ATTRIBUTION,
        "license_note": "LICENSES/BODYPARTS3D.md",
        "source_url": "https://dbarchive.biosciencedbc.jp/data/bodyparts3d/LATEST/isa_BP3D_4.0_obj_99.zip",
        "seat": "stature scale + bone-field rigid Kabsch (same as viscera.meta.json bp3d_trachea_reference)",
        "scale": scale,
        "id": "trachea_bp3d",
        "uk": "трахея",
        "latin": "trachea",
        "english": "trachea",
        "fma": FMA,
        "fj": FJ,
        "joint": "neck",
        "verts": int(len(v1)),
        "tris": int(len(tris)),
        "centroid": c.round(5).tolist(),
        "bbox": {"min": v1.min(0).round(5).tolist(), "max": v1.max(0).round(5).tolist()},
        "position": enc(v1, "<f4"),
        "index": enc(tris, "<u2"),
    }
    dst = ROOT / "public/organs/neck-airway.json"
    dst.write_text(json.dumps(out, indent=1, ensure_ascii=False) + "\n")
    print(f"trachea n={len(v1)} tris={len(tris)} c={c.round(4)} bbox {v1.min(0).round(3)}..{v1.max(0).round(3)} → {dst}")


if __name__ == "__main__":
    main()
