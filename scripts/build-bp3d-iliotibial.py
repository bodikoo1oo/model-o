#!/usr/bin/env python3
"""Seat the official BodyParts3D (CC BY 4.0) iliotibial tracts next to the packed muscles.

Source: BodyParts3D / Anatomography version 4.0, 99% polygon-reduced IS-A
set, Database Center for Life Science (DBCLS). License: CC BY 4.0.
Required attribution: "BodyParts3D, © The Database Center for Life Science
licensed under CC Attribution 4.0 International".

Official meshes: left iliotibial tract FMA58777 / FJ1423M, right FMA58776 /
FJ1423 (zone of fascia lata, FMA58775). Gluteus maximus (upper fibres)
and tensor fasciae latae insert into the tract, which runs over the
greater trochanter to the lateral tibial condyle (Gray's Anatomy 42e).
Without it the muscle view showed the bare greater trochanter (BP3D
FJ3259) between gluteus maximus and the vastus lateralis.

Placement is the same crown-to-toe scale and regional female bone-field
rigid Kabsch used for the packed muscles (build-bp3d-muscles.py), so the
official sheet keeps its shape and its relation to TFL / gluteus maximus.
Display seating under the skin is done at runtime by the leg muscle seat.
"""
from __future__ import annotations

import argparse
import base64
import gzip
import importlib.util
import json
import struct
import sys
import zipfile
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(Path(__file__).resolve().parent))

spec_m = importlib.util.spec_from_file_location(
    "bp3d_muscles_build", Path(__file__).resolve().parent / "build-bp3d-muscles.py"
)
mus = importlib.util.module_from_spec(spec_m)
spec_m.loader.exec_module(mus)
from shape_preserving import kabsch_rigid

spec_v = importlib.util.spec_from_file_location(
    "bp3d_viscera_build", Path(__file__).resolve().parent / "build-bp3d-viscera.py"
)
vis = importlib.util.module_from_spec(spec_v)
spec_v.loader.exec_module(vis)

ANSUR_STATURE = 1.62843
SKIN_BONES = vis.SKIN_BONES
ATTRIBUTION = vis.ATTRIBUTION
CACHE = vis.CACHE

SIDES = [
    # id, FJ, FMA, joint, uk, english
    ("iliotibial_tract_l", "FJ1423M", "FMA58777", "hipL", "лівий клубово-гомілковий тракт", "left iliotibial tract"),
    ("iliotibial_tract_r", "FJ1423", "FMA58776", "hipR", "правий клубово-гомілковий тракт", "right iliotibial tract"),
]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--zip", type=Path, default=Path("/tmp/bp3d/isa_BP3D_4.0_obj_99.zip"))
    ap.add_argument("--parts", type=Path, default=Path("/tmp/bp3d/isa_parts_list_e.txt"))
    ap.add_argument("--elements", type=Path, default=Path("/tmp/bp3d/isa_element_parts.txt"))
    ap.add_argument("--inclusion", type=Path, default=Path("/tmp/bp3d/isa_inclusion_relation_list.txt"))
    ap.add_argument("--out", type=Path, default=ROOT / "public/muscles/iliotibial.bin")
    ap.add_argument("--cache", type=Path, default=CACHE)
    args = ap.parse_args()

    parts, children, elem = mus.load_tables(args.parts, args.inclusion, args.elements)
    Vs, Is, catalog = [], [], []
    v0 = i0 = 0
    with zipfile.ZipFile(args.zip) as zf:
        mins, maxs = mus.bone_aabb_from_source(zf, parts, children, elem)
        extent = float(maxs[2] - mins[2])
        scale = ANSUR_STATURE / (extent / 1000.0)
        grid, weight, gmin, cell = vis.load_or_build_bone_field(
            zf, parts, children, elem, mins, scale, args.cache
        )
        for mid, fj, fma, joint, uk, en in SIDES:
            v, faces = mus.load_obj_bytes(zf.read(f"isa_BP3D_4.0_obj_99/{fj}.obj"))
            p0 = vis.xform(v, mins, scale)
            target = p0 + mus.sample_delta(grid, weight, gmin, cell, p0)
            _, _, seated = kabsch_rigid(p0, target)
            c = seated.mean(0)
            print(f"  {mid}: n={len(seated)} tris={len(faces)} c=({c[0]:+.4f},{c[1]:.3f},{c[2]:+.3f}) "
                  f"y[{seated[:,1].min():.3f}..{seated[:,1].max():.3f}]")
            Vs.append(seated.astype(np.float32))
            Is.append(faces.astype(np.int64).reshape(-1))
            catalog.append({
                "id": mid, "stem": "iliotibial_tract", "catalogId": "iliotibial_tract",
                "uk": uk, "latin": "tractus iliotibialis", "english": en,
                "fma": fma, "fjs": [fj], "side": mid[-1], "joint": joint,
                "jointIndex": SKIN_BONES.index(joint),
                "v0": v0, "verts": int(len(seated)), "i0": i0, "indices": int(len(faces) * 3),
            })
            v0 += len(seated)
            i0 += len(faces) * 3
    V = np.concatenate(Vs)
    I = np.concatenate(Is)
    if I.min() < 0 or I.max() > 65534:
        raise SystemExit("index overflow")
    header = struct.pack("<4sIIIfffff", b"ORG1", len(V), len(I), len(catalog), ANSUR_STATURE,
                         float(V[:, 1].min()), float(V[:, 1].max()), float(V[:, 0].min()), float(V[:, 0].max()))
    buf = bytearray(header) + V.tobytes() + I.astype("<u2").tobytes()
    gz = gzip.compress(bytes(buf), compresslevel=9)
    args.out.write_bytes(buf)
    Path(str(args.out) + ".gz").write_bytes(gz)
    payload = base64.b64encode(gz).decode("ascii")
    Path(str(args.out) + ".b64").write_text("\n".join(payload[i:i + 76] for i in range(0, len(payload), 76)) + "\n")
    meta = {
        "source": "BodyParts3D / Anatomography version 4.0, 99% polygon-reduced IS-A set, Database Center for Life Science (DBCLS)",
        "license": "CC-BY-4.0",
        "attribution": ATTRIBUTION,
        "license_note": "LICENSES/BODYPARTS3D.md",
        "source_url": "https://dbarchive.biosciencedbc.jp/data/bodyparts3d/LATEST/isa_BP3D_4.0_obj_99.zip",
        "license_url": "https://dbarchive.biosciencedbc.jp/en/bodyparts3d/lic.html",
        "ansur_stature_m": ANSUR_STATURE,
        "scale": float(scale),
        "seat": "bone_field_kabsch (same as packed muscles); display seat at runtime by the leg muscle seat",
        "verts": int(len(V)), "tris": int(len(I) // 3), "organs": len(catalog),
        "index_format": "uint16-local", "bytes": len(buf), "gzip_bytes": len(gz),
        "bbox": {"miny": float(V[:, 1].min()), "maxy": float(V[:, 1].max())},
        "catalog": catalog, "joints": SKIN_BONES,
    }
    (args.out.parent / "iliotibial.meta.json").write_text(json.dumps(meta, indent=2, ensure_ascii=False) + "\n")
    print(f"  wrote {args.out} ({len(buf)} bytes)")


if __name__ == "__main__":
    main()
