#!/usr/bin/env python3
"""Pack official BodyParts3D (CC BY 4.0) laryngeal cartilages and the
hand lumbricals / interossei that were missed by the muscle catalog.

Source: BodyParts3D / Anatomography version 4.0, 99% polygon-reduced
IS-A set, Database Center for Life Science (DBCLS). License: CC BY 4.0.
Required attribution: "BodyParts3D, © The Database Center for Life Science
licensed under CC Attribution 4.0 International".

These meshes exist in the 4.0 99% zip but were not in the packed MUS2
catalog (the hand groups are 'set of …' concepts; laryngeal cartilages
are not muscle organs). They are packed as sidecars so official-density
MUS2 is not rebuilt. Placement is the same crown-to-toe scale and
regional female bone-field rigid Kabsch used for the muscles, viscera
and linea alba. Vertices that still sit outside the MakeHuman skin are
capped (2 mm numerical clearance on the neck; Serup 1984 1.7 mm on the
dorsal finger for the laterality tip cap). Official vertices are not
replaced with invented tissue; a thyroid *gland* is still absent in
both BodyParts3D and HuBMAP HRA v1.10 and is not invented here.
"""
from __future__ import annotations

import argparse
import base64
import gzip
import importlib.util
import json
import struct
import sys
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
NECK_SLACK_M = 0.002
# Serup 1984, Acta Derm. Venereol. 64: 35–40. 15 MHz ultrasound,
# dorsal middle phalanx, 22 women. Already cited in muscle-envelope.ts.
SERUP_FINGER_DORSAL_M = 0.0017
SKIN_BONES = vis.SKIN_BONES
ATTRIBUTION = vis.ATTRIBUTION
CACHE = vis.CACHE
ZIP_PREFIX = "isa_BP3D_4.0_obj_99/"

# id -> (uk, latin, english, joint, fma, [fj, ...])
CARTILAGE = {
    "thyroid_cartilage": (
        "щитоподібний хрящ", "cartilago thyroidea", "thyroid cartilage",
        "neck", "FMA55099", ["FJ2808"],
    ),
    "cricoid_cartilage": (
        "перснеподібний хрящ", "cartilago cricoidea", "cricoid cartilage",
        "neck", "FMA9615", ["FJ2440", "FJ2769"],
    ),
    "arytenoid_cartilage": (
        "черпакуватий хрящ", "cartilago arytenoidea", "arytenoid cartilage",
        "neck", "FMA55109", ["FJ2775", "FJ2792"],
    ),
    "epiglottis": (
        "надгортанник", "epiglottis", "epiglottis",
        "neck", "FMA55130", ["FJ2770"],
    ),
}

# Official 'set of' hand intrinsic groups (present as element meshes,
# missed by the muscle pack because they sit outside the simple muscle-organ
# descendant walk used for MUS2).
HANDS = {
    "lumbricals_of_hand_r": (
        "праві червоподібні кисті", "musculi lumbricales manus",
        "right lumbricals of hand", "wristR", "FMA42398", ["FJ1510"],
    ),
    "lumbricals_of_hand_l": (
        "ліві червоподібні кисті", "musculi lumbricales manus",
        "left lumbricals of hand", "wristL", "FMA42399", ["FJ1510M"],
    ),
    "palmar_interossei_of_hand_r": (
        "праві долонні міжкісткові", "musculi interossei palmares",
        "right palmar interossei of hand", "wristR", "FMA42402", ["FJ1511"],
    ),
    "palmar_interossei_of_hand_l": (
        "ліві долонні міжкісткові", "musculi interossei palmares",
        "left palmar interossei of hand", "wristL", "FMA42403", ["FJ1511M"],
    ),
    "dorsal_interossei_of_hand_r": (
        "праві тильні міжкісткові", "musculi interossei dorsales",
        "right dorsal interossei of hand", "wristR", "FMA42404", ["FJ1509"],
    ),
    "dorsal_interossei_of_hand_l": (
        "ліві тильні міжкісткові", "musculi interossei dorsales",
        "left dorsal interossei of hand", "wristL", "FMA42405", ["FJ1509M"],
    ),
}


def load_and_seat(zf, fjs, mins, scale, grid, weight, gmin, cell):
    """Load one or more official FJ meshes, stature-scale, Kabsch to the bone field."""
    chunks_v = []
    chunks_f = []
    voff = 0
    for fj in fjs:
        name = ZIP_PREFIX + fj + ".obj"
        v, faces = mus.load_obj_bytes(zf.read(name))
        chunks_v.append(v)
        chunks_f.append(faces + voff)
        voff += len(v)
    raw = np.vstack(chunks_v)
    faces = np.vstack(chunks_f)
    v0 = vis.xform(raw, mins, scale)
    target = v0 + mus.sample_delta(grid, weight, gmin, cell, v0)
    _, _, seated = kabsch_rigid(v0, target)
    return seated.astype(np.float64), faces.astype(np.int64)


def cap_hand_tip(verts, skin, side: str, slack=SERUP_FINGER_DORSAL_M):
    """No hand vertex past the MH hand extremity minus Serup 1.7 mm."""
    # Hand skin: distal |x| and around typical wrist–finger Y of the seated figure.
    # Use verts with |x| past mid-forearm; take that side's extreme X.
    if side == "L":
        skin_h = skin[skin[:, 0] > 0.15]
        if len(skin_h) < 20:
            return 0, 0.0
        tip_cap = float(skin_h[:, 0].max() - slack)
        mask = verts[:, 0] > tip_cap
        pull = float((verts[mask, 0] - tip_cap).max()) if np.any(mask) else 0.0
        verts[mask, 0] = tip_cap
        return int(mask.sum()), pull
    skin_h = skin[skin[:, 0] < -0.15]
    if len(skin_h) < 20:
        return 0, 0.0
    tip_cap = float(skin_h[:, 0].min() + slack)
    mask = verts[:, 0] < tip_cap
    pull = float((tip_cap - verts[mask, 0]).max()) if np.any(mask) else 0.0
    verts[mask, 0] = tip_cap
    return int(mask.sum()), pull


def pack(catalog, all_v, all_i, out: Path, meta: dict):
    vis.pack_org1(catalog, all_v, all_i, out, meta)
    # pack_org1 writes viscera.meta.json by a fixed name when out is viscera;
    # for other paths it should write beside the bin. Confirm.
    # Rewrite sidecar b64/gz/meta ourselves if pack_org1 already did.
    # Read what pack_org1 does at the end.
    return out


def write_pack(catalog, all_v, all_i, out: Path, meta: dict):
    V = np.vstack(all_v).astype(np.float32)
    local_i = []
    for row in catalog:
        sl = all_i[catalog.index(row)]
        # sl is already local 0-based faces*3
        I = sl.reshape(-1)
        if I.min() < 0 or I.max() > 65534:
            raise SystemExit(f"index overflow in {row['id']}")
        local_i.append(I.astype("<u2"))
    I16 = np.concatenate(local_i)
    header = struct.pack(
        "<4sIIIfffff",
        b"ORG1",
        len(V),
        int(I16.size),
        len(catalog),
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
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_bytes(buf)
    Path(str(out) + ".gz").write_bytes(gz)
    b64 = Path(str(out) + ".b64")
    payload = base64.b64encode(gz).decode("ascii")
    wrapped = "\n".join(payload[i : i + 76] for i in range(0, len(payload), 76))
    b64.write_text(wrapped + "\n")
    meta.update({
        "verts": int(len(V)),
        "tris": int(len(I16) // 3),
        "organs": len(catalog),
        "index_format": "uint16-local",
        "bytes": len(buf),
        "gzip_bytes": len(gz),
        "bbox": {"miny": float(V[:, 1].min()), "maxy": float(V[:, 1].max())},
        "catalog": catalog,
        "joints": SKIN_BONES,
        "ansur_stature_m": ANSUR_STATURE,
    })
    meta_path = out.with_suffix(".meta.json") if out.suffix == ".bin" else out.parent / (out.stem + ".meta.json")
    # public/muscles/hand-intrinsics.bin -> hand-intrinsics.meta.json
    meta_path = out.parent / (out.stem + ".meta.json")
    meta_path.write_text(json.dumps(meta, indent=2, ensure_ascii=False) + "\n")
    print(f"  wrote {out} ({len(buf)} bytes), {b64.name}, {meta_path.name}")


def add_entry(catalog, all_v, all_i, oid, info, verts, faces, seat_log):
    uk, latin, english, joint, fma, fjs = info
    v0 = sum(len(v) for v in all_v)
    i0 = sum(len(i) for i in all_i)
    idx = faces.reshape(-1)
    catalog.append({
        "id": oid,
        "uk": uk,
        "latin": latin,
        "english": english,
        "ontology": "FMA:" + fma.replace("FMA", ""),
        "fma": fma,
        "parts": fjs,
        "joint": joint,
        "jointIndex": SKIN_BONES.index(joint),
        "v0": int(v0),
        "verts": int(len(verts)),
        "i0": int(i0),
        "indices": int(len(idx)),
        "centroid": [float(x) for x in verts.mean(0)],
        "bbox": {
            "min": [float(x) for x in verts.min(0)],
            "max": [float(x) for x in verts.max(0)],
        },
        "seat": seat_log,
    })
    all_v.append(verts.astype(np.float32))
    all_i.append(idx.astype(np.int64))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--zip", type=Path, default=Path("/tmp/bp3d/isa_BP3D_4.0_obj_99.zip"))
    ap.add_argument("--parts", type=Path, default=Path("/tmp/bp3d/isa_parts_list_e.txt"))
    ap.add_argument("--elements", type=Path, default=Path("/tmp/bp3d/isa_element_parts.txt"))
    ap.add_argument("--inclusion", type=Path, default=Path("/tmp/bp3d/isa_inclusion_relation_list.txt"))
    ap.add_argument("--skin", type=Path, default=ROOT / "public/skin/female-ansur.bin")
    ap.add_argument("--cartilage-out", type=Path, default=ROOT / "public/cartilage/laryngeal.bin")
    ap.add_argument("--hands-out", type=Path, default=ROOT / "public/muscles/hand-intrinsics.bin")
    ap.add_argument("--cache", type=Path, default=CACHE)
    args = ap.parse_args()

    parts, children, elem = mus.load_tables(args.parts, args.inclusion, args.elements)
    import zipfile
    with zipfile.ZipFile(args.zip) as zf:
        mins, maxs = mus.bone_aabb_from_source(zf, parts, children, elem)
        extent = float(maxs[2] - mins[2])
        scale = ANSUR_STATURE / (extent / 1000.0)
        print(f"  bone AABB z {mins[2]:.3f}..{maxs[2]:.3f} mm, extent {extent:.2f}, scale {scale:.6f}")
        grid, weight, gmin, cell = vis.load_or_build_bone_field(
            zf, parts, children, elem, mins, scale, args.cache
        )
        skin, _ = mus.load_skin(args.skin)
        sgrid = vis.skin_grid(skin)

        # --- cartilage ---
        cat, vs, ids = [], [], []
        for oid, info in CARTILAGE.items():
            fjs = info[5]
            for fj in fjs:
                if f"{ZIP_PREFIX}{fj}.obj" not in zf.namelist():
                    raise SystemExit(f"missing {fj}.obj")
            verts, faces = load_and_seat(zf, fjs, mins, scale, grid, weight, gmin, cell)
            sl_min, n_poke = vis.anterior_slack(verts, sgrid, slack=NECK_SLACK_M)
            n_ant, p_ant = vis.cap_anterior(verts, sgrid, slack=NECK_SLACK_M)
            n_post, p_post = vis.cap_posterior(verts, sgrid, slack=NECK_SLACK_M)
            c = verts.mean(0)
            print(
                f"  {oid}: n={len(verts)} c=({c[0]:+.4f},{c[1]:.3f},{c[2]:+.3f}) "
                f"poke {n_poke} cap ant {n_ant}/{p_ant*1000:.2f} mm post {n_post}/{p_post*1000:.2f} mm"
            )
            add_entry(cat, vs, ids, oid, info, verts, faces, {
                "kind": "bone_field_kabsch_then_skin_cap",
                "slack_m": NECK_SLACK_M,
                "slack_note": "2 mm numerical clearance versus local MakeHuman skin, not a published cartilage-to-skin depth",
                "clamped_verts_ant": int(n_ant),
                "clamped_verts_post": int(n_post),
                "max_overshoot_mm": round(max(p_ant, p_post) * 1000, 2),
            })
        meta_c = {
            "source": "BodyParts3D / Anatomography version 4.0, 99% polygon-reduced IS-A set, Database Center for Life Science (DBCLS)",
            "license": "CC-BY-4.0",
            "attribution": ATTRIBUTION,
            "license_note": "LICENSES/BODYPARTS3D.md",
            "source_url": "https://dbarchive.biosciencedbc.jp/data/bodyparts3d/LATEST/isa_BP3D_4.0_obj_99.zip",
            "license_url": "https://dbarchive.biosciencedbc.jp/en/bodyparts3d/lic.html",
            "scale": float(scale),
            "missing_in_source": ["thyroid_gland"],
            "missing_in_source_note": (
                "A thyroid gland mesh is not present in the BodyParts3D 4.0 or 3.0 "
                "99% sets or in HuBMAP HRA v1.10. This pack is the official laryngeal "
                "cartilages (thyroid, cricoid, arytenoid, epiglottis) only. The gland "
                "is not invented."
            ),
            "hyoid_note": (
                "The hyoid bone (FMA 52749 / FJ2772, FJ3201) is a bone, not cartilage, "
                "and is not in this pack. It is not yet on the packed skeleton."
            ),
        }
        write_pack(cat, vs, ids, args.cartilage_out, meta_c)

        # --- hand intrinsics ---
        cat, vs, ids = [], [], []
        for oid, info in HANDS.items():
            fjs = info[5]
            for fj in fjs:
                if f"{ZIP_PREFIX}{fj}.obj" not in zf.namelist():
                    raise SystemExit(f"missing {fj}.obj")
            verts, faces = load_and_seat(zf, fjs, mins, scale, grid, weight, gmin, cell)
            # The hanging hand shares XY with the hip, so a torso-style
            # (x,y)→z cap would pull finger muscles onto the thigh
            # (observed ~60 mm). Keep official AP placement; only cap
            # the fingertip laterality with the already-cited Serup 1.7 mm.
            side = "L" if oid.endswith("_l") else "R"
            n_ant = n_post = 0
            p_ant = p_post = 0.0
            n_tip, p_tip = cap_hand_tip(verts, skin, side)
            c = verts.mean(0)
            print(
                f"  {oid}: n={len(verts)} c=({c[0]:+.4f},{c[1]:.3f},{c[2]:+.3f}) "
                f"cap ant {n_ant}/{p_ant*1000:.2f} post {n_post}/{p_post*1000:.2f} "
                f"tip {n_tip}/{p_tip*1000:.2f} mm"
            )
            add_entry(cat, vs, ids, oid, info, verts, faces, {
                "kind": "bone_field_kabsch_then_skin_cap",
                "slack_m": SERUP_FINGER_DORSAL_M,
                "slack_note": (
                    "Serup 1984, Acta Derm. Venereol. 64: 35–40, 1.7 mm dorsal "
                    "middle-phalanx skin thickness (22 women), already cited for the "
                    "finger envelope. Used as an engineering cap versus MakeHuman "
                    "skin, not a new measurement."
                ),
                "clamped_verts_ant": int(n_ant),
                "clamped_verts_post": int(n_post),
                "clamped_verts_tip": int(n_tip),
                "max_overshoot_mm": round(max(p_ant, p_post, p_tip) * 1000, 2),
            })
        meta_h = {
            "source": "BodyParts3D / Anatomography version 4.0, 99% polygon-reduced IS-A set, Database Center for Life Science (DBCLS)",
            "license": "CC-BY-4.0",
            "attribution": ATTRIBUTION,
            "license_note": "LICENSES/BODYPARTS3D.md",
            "source_url": "https://dbarchive.biosciencedbc.jp/data/bodyparts3d/LATEST/isa_BP3D_4.0_obj_99.zip",
            "license_url": "https://dbarchive.biosciencedbc.jp/en/bodyparts3d/lic.html",
            "scale": float(scale),
            "mus2_note": (
                "Official-density MUS2 is not rebuilt. These six official 'set of' "
                "hand intrinsic meshes were missing from that catalog and are packed "
                "here as a sidecar."
            ),
        }
        write_pack(cat, vs, ids, args.hands_out, meta_h)


if __name__ == "__main__":
    main()
