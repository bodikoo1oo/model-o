#!/usr/bin/env python3
"""Seat the official BodyParts3D (CC BY 4.0) linea alba into the MANN-K wall.

Source: BodyParts3D / Anatomography version 4.0, 99% polygon-reduced IS-A
set, Database Center for Life Science (DBCLS). License: CC BY 4.0.
Required attribution: "BodyParts3D, © The Database Center for Life Science
licensed under CC Attribution 4.0 International".

The official mesh is FMA 11336 / FJ1448. A named rectus sheath or a
separate tendinous-intersection mesh is not present in the 4.0 or 3.0
99% sets (only the xiphoid process FMA 7488, already packed with the
skeleton). Those missing sheets are not invented here.

Placement is the same crown-to-toe scale and regional female bone-field
rigid Kabsch used for the muscles and viscera, so official strip shape
and width are kept. Vertices that still sit in front of the MakeHuman
skin are capped to the local front minus 2 mm numerical clearance (not
a published fascia-to-skin depth).

The official width is checked against Beer et al. 2009 (Clin. Anat.
22:706–711; ultrasound, 150 nulliparous women 20–45 y, BMI < 30 kg/m²):
mean 13 ± 7 mm at 3 cm above the umbilicus, and “normal” up to 22 mm
at that station (90th percentile). The mesh is not scaled to that mean.

The already-packed rectus pair already meets at about this official
width (~13–16 mm along most of the span). The dark midline cleft in
the wall view was the unfilled gap, not a 5 cm diastasis, so the
rectus muscles are not pulled medially.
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

# Reuse viscera helpers when present.
spec_v = importlib.util.spec_from_file_location(
    "bp3d_viscera_build", Path(__file__).resolve().parent / "build-bp3d-viscera.py"
)
vis = importlib.util.module_from_spec(spec_v)
spec_v.loader.exec_module(vis)

ANSUR_STATURE = 1.62843
SLACK_M = 0.002  # numerical clearance for a wall sheet, not a published depth
SKIN_BONES = vis.SKIN_BONES
ATTRIBUTION = vis.ATTRIBUTION
CACHE = vis.CACHE

# MH anterior midline skin depression (measured on female-ansur.bin), used
# only to locate Beer et al. 2009 stations. Not a published umbilicus height.
MH_UMBILICUS_Y = 1.00


def width_at(verts, y, win=0.015):
    sl = verts[np.abs(verts[:, 1] - y) <= win]
    if len(sl) < 3:
        return None
    return float(sl[:, 0].max() - sl[:, 0].min())


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--zip", type=Path, default=Path("/tmp/bp3d/isa_BP3D_4.0_obj_99.zip"))
    ap.add_argument("--parts", type=Path, default=Path("/tmp/bp3d/isa_parts_list_e.txt"))
    ap.add_argument("--elements", type=Path, default=Path("/tmp/bp3d/isa_element_parts.txt"))
    ap.add_argument("--inclusion", type=Path, default=Path("/tmp/bp3d/isa_inclusion_relation_list.txt"))
    ap.add_argument("--skin", type=Path, default=ROOT / "public/skin/female-ansur.bin")
    ap.add_argument("--out", type=Path, default=ROOT / "public/muscles/linea-alba.bin")
    ap.add_argument("--cache", type=Path, default=CACHE)
    args = ap.parse_args()

    parts, children, elem = mus.load_tables(args.parts, args.inclusion, args.elements)
    if "FJ1448" not in elem.get("FMA11336", []):
        print("  warning: FMA11336 may not list FJ1448")

    with zipfile.ZipFile(args.zip) as zf:
        mins, maxs = mus.bone_aabb_from_source(zf, parts, children, elem)
        extent = float(maxs[2] - mins[2])
        scale = ANSUR_STATURE / (extent / 1000.0)
        print(f"  bone AABB z {mins[2]:.3f}..{maxs[2]:.3f} mm, extent {extent:.2f}, scale {scale:.6f}")
        grid, weight, gmin, cell = vis.load_or_build_bone_field(
            zf, parts, children, elem, mins, scale, args.cache
        )
        v, faces = mus.load_obj_bytes(zf.read("isa_BP3D_4.0_obj_99/FJ1448.obj"))
        v0 = vis.xform(v, mins, scale)
        target = v0 + mus.sample_delta(grid, weight, gmin, cell, v0)
        _, _, linea = kabsch_rigid(v0, target)
        c = linea.mean(0)
        print(
            f"  after stature+Kabsch linea alba: n={len(linea)} c=({c[0]:+.4f},{c[1]:.3f},{c[2]:+.3f}) "
            f"y[{linea[:,1].min():.3f}..{linea[:,1].max():.3f}] "
            f"width {(linea[:,0].max()-linea[:,0].min())*1000:.1f} mm"
        )

    skin, _ = mus.load_skin(args.skin)
    sgrid = vis.skin_grid(skin)
    sl_min, n_poke = vis.anterior_slack(linea, sgrid, slack=SLACK_M)
    print(f"  before cap: {n_poke}/{len(linea)} verts past skin-{int(SLACK_M*1000)}mm, min slack {sl_min*1000:.1f} mm")
    n_ant, p_ant = vis.cap_anterior(linea, sgrid, slack=SLACK_M)
    n_post, p_post = vis.cap_posterior(linea, sgrid, slack=SLACK_M)
    print(f"  leftover clamp ant {n_ant} (max {p_ant*1000:.2f} mm), post {n_post} (max {p_post*1000:.2f} mm)")

    # Beer stations relative to the measured MH midline depression.
    stations = {
        "xiphoid": float(linea[:, 1].max()),
        "supraumbilical_3cm": MH_UMBILICUS_Y + 0.03,
        "infraumbilical_2cm": MH_UMBILICUS_Y - 0.02,
    }
    beer = {
        "xiphoid": {"mean_mm": 7, "sd_mm": 5, "p90_mm": 15},
        "supraumbilical_3cm": {"mean_mm": 13, "sd_mm": 7, "p90_mm": 22},
        "infraumbilical_2cm": {"mean_mm": 8, "sd_mm": 6, "p90_mm": 16},
    }
    width_log = {}
    for key, y in stations.items():
        w = width_at(linea, y)
        width_log[key] = {
            "y": y,
            "width_mm": None if w is None else round(w * 1000, 2),
            "beer_mean_mm": beer[key]["mean_mm"],
            "beer_sd_mm": beer[key]["sd_mm"],
            "beer_p90_mm": beer[key]["p90_mm"],
        }
        print(f"  width at {key} y={y:.3f}: {None if w is None else f'{w*1000:.1f} mm'} "
              f"(Beer mean {beer[key]['mean_mm']}±{beer[key]['sd_mm']}, p90 {beer[key]['p90_mm']} mm)")

    catalog = [{
        "id": "linea_alba",
        "uk": "біла лінія живота",
        "latin": "linea alba",
        "english": "linea alba",
        "ontology": "FMA:11336",
        "fma": "FMA11336",
        "parts": ["FJ1448"],
        "joint": "lumbar",
        "jointIndex": SKIN_BONES.index("lumbar"),
        "v0": 0,
        "verts": int(len(linea)),
        "i0": 0,
        "indices": int(len(faces) * 3),
        "centroid": [float(x) for x in linea.mean(0)],
        "bbox": {
            "min": [float(x) for x in linea.min(0)],
            "max": [float(x) for x in linea.max(0)],
        },
    }]
    meta = {
        "source": "BodyParts3D / Anatomography version 4.0, 99% polygon-reduced IS-A set, Database Center for Life Science (DBCLS)",
        "license": "CC-BY-4.0",
        "attribution": ATTRIBUTION,
        "license_note": "LICENSES/BODYPARTS3D.md",
        "source_url": "https://dbarchive.biosciencedbc.jp/data/bodyparts3d/LATEST/isa_BP3D_4.0_obj_99.zip",
        "license_url": "https://dbarchive.biosciencedbc.jp/en/bodyparts3d/lic.html",
        "citation": ATTRIBUTION,
        "ansur_stature_m": ANSUR_STATURE,
        "scale": float(scale),
        "seat": {
            "linea_alba": {
                "kind": "bone_field_kabsch_then_skin_cap",
                "slack_m": SLACK_M,
                "slack_note": "2 mm numerical clearance versus local MakeHuman skin front, not a published fascia-to-skin depth",
                "clamped_verts": int(n_ant),
                "max_overshoot_mm": round(p_ant * 1000, 2),
            }
        },
        "mh_umbilicus_y": MH_UMBILICUS_Y,
        "mh_umbilicus_note": (
            "Anterior midline depression of the already-fitted MakeHuman female "
            "skin, used only to place the Beer et al. 2009 measurement stations. "
            "Not a published umbilicus height."
        ),
        "width_check": {
            "citation": (
                "Beer GM, Schuster A, Seifert B, Manestar M, Mihic-Probst D, "
                "Weber SA. 2009. The normal width of the linea alba in nulliparous "
                "women. Clin Anat 22:706–711. Ultrasound, n=150 nulliparous women "
                "aged 20–45 y, BMI < 30 kg/m². Mean ± SD and 90th-percentile "
                "('normal up to') widths at the xiphoid, 3 cm above the umbilicus "
                "and 2 cm below the umbilicus. The official mesh is not scaled to "
                "those means."
            ),
            "stations": width_log,
        },
        "missing_in_source": ["rectus_sheath", "tendinous_intersections_as_separate_mesh"],
        "missing_in_source_note": (
            "BodyParts3D 4.0 and 3.0 99% sets include the linea alba (FMA 11336 / "
            "FJ1448) and the xiphoid process (FMA 7488, already packed with the "
            "skeleton), but no named rectus sheath and no separate tendinous-"
            "intersection meshes (inscriptions are already part of the official "
            "rectus abdominis sheets). Those structures are not invented here."
        ),
    }
    # pack_org1 writes viscera.meta.json by hard-coded name; write our own.
    V = linea.astype(np.float32)
    I = faces.astype(np.int64).reshape(-1)
    if I.min() < 0 or I.max() > 65534:
        raise SystemExit("index overflow")
    I16 = I.astype("<u2")
    header = struct.pack(
        "<4sIIIfffff",
        b"ORG1",
        len(V),
        len(I),
        1,
        ANSUR_STATURE,
        float(V[:, 1].min()),
        float(V[:, 1].max()),
        float(V[:, 0].min()),
        float(V[:, 0].max()),
    )
    buf = bytearray(header)
    buf += V.tobytes()
    buf += I16.tobytes()
    gz = gzip.compress(bytes(buf), compresslevel=9)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_bytes(buf)
    Path(str(args.out) + ".gz").write_bytes(gz)
    b64 = Path(str(args.out) + ".b64")
    payload = base64.b64encode(gz).decode("ascii")
    wrapped = "\n".join(payload[i : i + 76] for i in range(0, len(payload), 76))
    b64.write_text(wrapped + "\n")
    meta.update({
        "verts": int(len(V)),
        "tris": int(len(I) // 3),
        "organs": 1,
        "index_format": "uint16-local",
        "bytes": len(buf),
        "gzip_bytes": len(gz),
        "bbox": {"miny": float(V[:, 1].min()), "maxy": float(V[:, 1].max())},
        "catalog": catalog,
        "joints": SKIN_BONES,
    })
    meta_path = args.out.parent / "linea-alba.meta.json"
    meta_path.write_text(json.dumps(meta, indent=2, ensure_ascii=False) + "\n")
    print(f"  wrote {args.out} ({len(buf)} bytes), {b64.name}, {meta_path.name}")


if __name__ == "__main__":
    main()
