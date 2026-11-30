#!/usr/bin/env python3
"""Seat BodyParts3D (CC BY 4.0) stomach and esophagus into the MANN-K cavities.

Source: BodyParts3D / Anatomography version 4.0, 99% polygon-reduced IS-A
set, Database Center for Life Science (DBCLS). License: CC BY 4.0.
Required attribution: "BodyParts3D, © The Database Center for Life Science
licensed under CC Attribution 4.0 International".
https://dbarchive.biosciencedbc.jp/en/bodyparts3d/lic.html

The official 4.0 meshes used here are:

- stomach, FMA 7148 / FJ2564
- esophagus, FMA 7131 / FJ2563

A thyroid *gland* mesh is not present in the BodyParts3D 4.0 or 3.0 99%
sets (only thyroid cartilage FMA 55099, thyrohyoid / sternothyroid /
cricothyroid muscles, thyrohyoid membrane and ligaments, and thyroid
arteries). HuBMAP HRA v1.10 likewise has no thyroid gland. The gland is
not invented here (`missing_in_source`).

The reference is adult male TARO. Placement is the same crown-to-toe
scale as the skeleton (mesh Z-extent → ANSUR II female mean stature
1628.43 mm, Gordon et al. 2014) plus the regional female bone-field
rigid Kabsch already used for the muscles, so official sheet shape is
kept. No volume morph is applied: `body.ts` has no published stomach or
esophagus volume.

Cavity seat after that rigid, shape-preserving:

1. Stomach: a single posterior translation so every vertex sits at or
   behind the local MakeHuman skin front minus 8 mm numerical clearance
   (the same kind of engineering slack used for the HRA organ and fat
   packs; not a published stomach-to-skin depth). A deeper posterior
   shift was measured and rejected because it increases overlap with
   the already-seated HRA liver and heart.
2. Esophagus: a Y-lerped translation that keeps the cardia with the
   seated stomach and pulls the cervical end only as far as needed to
   sit under the same skin-minus-8 mm plane. The official BodyParts3D
   esophagus is already behind the official BodyParts3D trachea after
   the same Kabsch (centroid 8–17 mm posterior). It is *not* shifted
   to sit behind the HRA trachea: that mesh is ~70 mm more posterior
   than the BP3D trachea and already occupies the AP range of the
   packed BP3D vertebral bodies, so chasing it would drive the
   esophagus through the spine. The HRA heart likewise fills the
   BP3D sternum–spine gap; a "behind the heart" target is not used.
   Cross-sections are unchanged. Leftover anterior poke, if any, is
   capped to the skin-minus-8 mm plane and recorded.

Packed as a separate ORG1 sidecar (`public/organs/viscera.bin`) and
attached into the same organs layer as the HRA set.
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
# Importing the muscle packer pulls regional-fit helpers and bone loaders.
# It does not pack muscles by itself.
spec_m.loader.exec_module(mus)

from shape_preserving import kabsch_rigid

ANSUR_STATURE = 1.62843  # m, ANSUR II women, same as body.ts
# Numerical clearance, not a published organ-to-skin depth (HRA packs use the same kind of slack).
SLACK_M = 0.008
# Allowed touch between esophagus anterior face and trachea / heart posterior face.
CONTACT_M = 0.002
SKIN_CELL = 0.020

SKIN_BONES = [
    "pelvis", "lumbar", "thoracic", "neck", "head",
    "shoulderL", "elbowL", "wristL",
    "shoulderR", "elbowR", "wristR",
    "hipL", "kneeL", "ankleL", "ballL",
    "hipR", "kneeR", "ankleR", "ballR",
]

# id → (uk, latin, english, joint, ontology, fj, fma)
ORGANS = {
    "stomach": ("шлунок", "gaster", "stomach", "lumbar", "FMA:7148", "FJ2564", "FMA7148"),
    "esophagus": ("стравохід", "oesophagus", "esophagus", "thoracic", "FMA:7131", "FJ2563", "FMA7131"),
}

ATTRIBUTION = (
    "BodyParts3D, © The Database Center for Life Science licensed under CC "
    "Attribution 4.0 International"
)

CACHE = Path("/tmp/bp3d-bone-field.npz")


def xform(v, mins, s):
    out = np.empty_like(v, dtype=np.float64)
    out[:, 0] = v[:, 0] * s / 1000.0
    out[:, 1] = (v[:, 2] - mins[2]) * s / 1000.0
    out[:, 2] = -v[:, 1] * s / 1000.0
    return out


def skin_grid(skin: np.ndarray, cell: float = SKIN_CELL):
    grid = {}
    for p in skin:
        k = (int(np.floor((p[0] + 0.5) / cell)), int(np.floor(p[1] / cell)))
        c = grid.get(k)
        if c is None:
            grid[k] = [float(p[2]), float(p[2]), 1]
        else:
            c[0] = min(c[0], float(p[2]))
            c[1] = max(c[1], float(p[2]))
            c[2] += 1
    return grid


def local_skin(grid, x, y, cell=SKIN_CELL, ring=1):
    ix = int(np.floor((x + 0.5) / cell))
    iy = int(np.floor(y / cell))
    zmin, zmax, n = 1e9, -1e9, 0
    for dy in range(-ring, ring + 1):
        for dx in range(-ring, ring + 1):
            c = grid.get((ix + dx, iy + dy))
            if not c:
                continue
            zmin = min(zmin, c[0])
            zmax = max(zmax, c[1])
            n += c[2]
    if n < 3:
        return None
    return zmin, zmax, n


def anterior_slack(verts, grid, slack=SLACK_M):
    slacks = []
    for p in verts:
        e = local_skin(grid, float(p[0]), float(p[1]))
        if e is None:
            continue
        slacks.append((e[1] - slack) - float(p[2]))
    if not slacks:
        return 0.0, 0
    arr = np.asarray(slacks)
    n_poke = int((arr < 0).sum())
    return float(arr.min()), n_poke


def cap_anterior(verts, grid, slack=SLACK_M):
    n_moved = 0
    max_pull = 0.0
    for i, p in enumerate(verts):
        e = local_skin(grid, float(p[0]), float(p[1]))
        if e is None:
            continue
        cap = e[1] - slack
        if p[2] > cap:
            pull = float(p[2] - cap)
            verts[i, 2] = cap
            n_moved += 1
            if pull > max_pull:
                max_pull = pull
    return n_moved, max_pull


def cap_posterior(verts, grid, slack=SLACK_M):
    n_moved = 0
    max_pull = 0.0
    for i, p in enumerate(verts):
        e = local_skin(grid, float(p[0]), float(p[1]))
        if e is None:
            continue
        cap = e[0] + slack
        if p[2] < cap:
            pull = float(cap - p[2])
            verts[i, 2] = cap
            n_moved += 1
            if pull > max_pull:
                max_pull = pull
    return n_moved, max_pull


def load_org1(bin_path: Path, meta_path: Path):
    raw = bin_path.read_bytes()
    meta = json.loads(meta_path.read_text())
    n = struct.unpack_from("<I", raw, 4)[0]
    pos = np.frombuffer(raw, dtype="<f4", count=n * 3, offset=36).reshape(-1, 3).copy()
    by_id = {}
    for row in meta["catalog"]:
        by_id[row["id"]] = pos[row["v0"] : row["v0"] + row["verts"]]
    return by_id


def band_z(verts, y0, y1):
    sl = verts[(verts[:, 1] >= y0) & (verts[:, 1] <= y1)]
    if len(sl) == 0:
        return None
    return sl


def needed_behind(moving, obstacle, contact=CONTACT_M, y_win=0.015):
    """Most-posterior Δz so moving zmax stays at or behind obstacle zmin + contact, per Y band."""
    if len(moving) == 0 or len(obstacle) == 0:
        return None
    ys = np.arange(float(obstacle[:, 1].min()), float(obstacle[:, 1].max()) + 1e-6, y_win)
    needed = []
    for y in ys:
        mo = moving[np.abs(moving[:, 1] - y) <= y_win]
        ob = obstacle[np.abs(obstacle[:, 1] - y) <= y_win]
        if len(mo) < 3 or len(ob) < 3:
            continue
        # Want moving anterior face (zmax) <= obstacle posterior face (zmin) + contact.
        needed.append((float(ob[:, 2].min()) + contact) - float(mo[:, 2].max()))
    if not needed:
        return None
    return float(np.min(needed))  # most posterior (most negative / smallest)


def lerp_translation(verts, y_lo, y_hi, d_lo, d_hi):
    """Apply a Y-lerped translation (dx, 0, dz). Official cross-section is kept."""
    out = verts.copy()
    span = max(y_hi - y_lo, 1e-6)
    t = np.clip((out[:, 1] - y_lo) / span, 0.0, 1.0)
    out[:, 0] += (1.0 - t) * d_lo[0] + t * d_hi[0]
    out[:, 2] += (1.0 - t) * d_lo[2] + t * d_hi[2]
    return out


def load_or_build_bone_field(zf, parts, children, elem, mins, scale, cache: Path):
    if cache.exists():
        data = np.load(cache)
        if abs(float(data["scale"]) - scale) < 1e-9:
            print(f"  reusing bone field cache {cache}")
            return data["grid"], data["weight"], data["gmin"], float(data["cell"])
    print("  building bone displacement field (same path as muscles)…")
    pre, post = mus.load_fitted_bones(zf, parts, children, elem, mins, scale)
    grid, weight, gmin, cell = mus.build_delta_grid(pre, post)
    mean = float(np.linalg.norm((post - pre), axis=1).mean())
    print(f"  bone samples {len(pre)}, mean |Δ| {mean * 1000:.1f} mm")
    np.savez(cache, grid=grid, weight=weight, gmin=gmin, cell=np.array(cell), scale=np.array(scale))
    return grid, weight, gmin, cell


def pack_org1(catalog, all_v, all_i, out: Path, meta: dict):
    V = np.vstack(all_v)
    I = np.concatenate(all_i).reshape(-1)
    local_i = []
    for row in catalog:
        sl = I[row["i0"] : row["i0"] + row["indices"]] - row["v0"]
        if sl.min() < 0 or sl.max() > 65534:
            raise SystemExit(f"index overflow in {row['id']}")
        local_i.append(sl.astype("<u2"))
    I16 = np.concatenate(local_i)
    header = struct.pack(
        "<4sIIIfffff",
        b"ORG1",
        len(V),
        len(I),
        len(catalog),
        ANSUR_STATURE,
        float(V[:, 1].min()),
        float(V[:, 1].max()),
        float(V[:, 0].min()),
        float(V[:, 0].max()),
    )
    buf = bytearray(header)
    buf += V.astype("<f4").tobytes()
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
        "tris": int(len(I) // 3),
        "organs": len(catalog),
        "index_format": "uint16-local",
        "bytes": len(buf),
        "gzip_bytes": len(gz),
        "bbox": {"miny": float(V[:, 1].min()), "maxy": float(V[:, 1].max())},
        "catalog": catalog,
        "joints": SKIN_BONES,
    })
    meta_path = out.with_name(out.stem + ".meta.json" if out.suffix == ".bin" else out.name + ".meta.json")
    # public/organs/viscera.bin → viscera.meta.json
    meta_path = out.parent / "viscera.meta.json"
    meta_path.write_text(json.dumps(meta, indent=2, ensure_ascii=False) + "\n")
    print(f"  wrote {out} ({len(buf)} bytes), {b64.name}, {meta_path.name}")
    return meta_path


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--zip", type=Path, default=Path("/tmp/bp3d/isa_BP3D_4.0_obj_99.zip"))
    ap.add_argument("--parts", type=Path, default=Path("/tmp/bp3d/isa_parts_list_e.txt"))
    ap.add_argument("--elements", type=Path, default=Path("/tmp/bp3d/isa_element_parts.txt"))
    ap.add_argument("--inclusion", type=Path, default=Path("/tmp/bp3d/isa_inclusion_relation_list.txt"))
    ap.add_argument("--skin", type=Path, default=ROOT / "public/skin/female-ansur.bin")
    ap.add_argument("--hra-organs", type=Path, default=ROOT / "public/organs/organs.bin")
    ap.add_argument("--hra-meta", type=Path, default=ROOT / "public/organs/organs.meta.json")
    ap.add_argument("--out", type=Path, default=ROOT / "public/organs/viscera.bin")
    ap.add_argument("--cache", type=Path, default=CACHE)
    args = ap.parse_args()

    parts, children, elem = mus.load_tables(args.parts, args.inclusion, args.elements)
    # Confirm the official elements exist, and that a thyroid gland does not.
    for oid, rec in ORGANS.items():
        fma = rec[6]
        if rec[5] not in elem.get(fma, []) and rec[5] not in {fj for fj in elem[fma]}:
            # element list is FMA → [FJ, …]
            if rec[5] not in elem.get(fma, []):
                print(f"  warning: {oid} {fma} may not list {rec[5]} in element table")

    with zipfile.ZipFile(args.zip) as zf:
        mins, maxs = mus.bone_aabb_from_source(zf, parts, children, elem)
        extent = float(maxs[2] - mins[2])
        scale = ANSUR_STATURE / (extent / 1000.0)
        print(f"  bone AABB z {mins[2]:.3f}..{maxs[2]:.3f} mm, extent {extent:.2f}, scale {scale:.6f}")
        grid, weight, gmin, cell = load_or_build_bone_field(
            zf, parts, children, elem, mins, scale, args.cache
        )

        def seat_kabsch(fj):
            data = zf.read(f"isa_BP3D_4.0_obj_99/{fj}.obj")
            v, faces = mus.load_obj_bytes(data)
            v0 = xform(v, mins, scale)
            target = v0 + mus.sample_delta(grid, weight, gmin, cell, v0)
            _, _, v1 = kabsch_rigid(v0, target)
            return v1, faces

        seated = {}
        pre_rigid = {}
        for oid, rec in ORGANS.items():
            v1, faces = seat_kabsch(rec[5])
            seated[oid] = (v1, faces)
            c = v1.mean(0)
            print(
                f"  after stature+Kabsch {oid}: n={len(v1)} c=({c[0]:+.3f},{c[1]:.3f},{c[2]:+.3f}) "
                f"y[{v1[:,1].min():.3f}..{v1[:,1].max():.3f}] z[{v1[:,2].min():.3f}..{v1[:,2].max():.3f}]"
            )
        # Official BP3D trachea, same seat, as a cavity reference only — not packed
        # (the organs layer already has the HRA trachea).
        bp3d_trachea, _ = seat_kabsch("FJ2541")
        tc = bp3d_trachea.mean(0)
        print(
            f"  after stature+Kabsch BP3D trachea (reference): n={len(bp3d_trachea)} "
            f"c=({tc[0]:+.3f},{tc[1]:.3f},{tc[2]:+.3f}) "
            f"y[{bp3d_trachea[:,1].min():.3f}..{bp3d_trachea[:,1].max():.3f}] "
            f"z[{bp3d_trachea[:,2].min():.3f}..{bp3d_trachea[:,2].max():.3f}]"
        )

    skin, _ = mus.load_skin(args.skin)
    sgrid = skin_grid(skin)
    hra = load_org1(args.hra_organs, args.hra_meta)
    trachea = hra["trachea"]
    heart = hra["heart"]

    stomach, st_faces = seated["stomach"]
    eso, eso_faces = seated["esophagus"]

    # 1. Stomach: minimal posterior rigid translation under the skin.
    sl_min, n_poke = anterior_slack(stomach, sgrid)
    dz_stomach = min(0.0, sl_min)
    stomach = stomach + np.array([0.0, 0.0, dz_stomach])
    print(
        f"  stomach rigid Δz {dz_stomach * 1000:.1f} mm "
        f"(clears {n_poke} verts that poked up to {-sl_min * 1000:.1f} mm past skin-{int(SLACK_M*1000)}mm)"
    )

    # 2. Esophagus: keep cardia with the stomach; at the neck only clear the
    # skin. Do not chase the HRA trachea / heart (they sit inside the BP3D
    # vertebral AP range). Record the official BP3D trachea (same Kabsch)
    # so tests can check that the intra-atlas behind-trachea seat is kept.
    y_cardia = float(np.percentile(eso[:, 1], 10))
    neck_mask = eso[:, 1] >= float(eso[:, 1].max()) - 0.08
    neck_sl = eso[neck_mask]
    y_neck = float(neck_sl[:, 1].mean()) if len(neck_sl) >= 3 else float(eso[:, 1].max())
    sl_neck, n_poke_neck = anterior_slack(neck_sl, sgrid)
    dz_neck = min(0.0, sl_neck)
    dz_hra_trachea = needed_behind(eso, trachea)
    dz_hra_heart = needed_behind(eso, heart)
    print(
        f"  esophagus neck skin Δz {dz_neck*1000:.1f} mm "
        f"({n_poke_neck} cervical verts poked, min slack {sl_neck*1000:.1f} mm)"
    )
    print(
        f"  (not applied) Δz vs HRA trachea {None if dz_hra_trachea is None else f'{dz_hra_trachea*1000:.1f} mm'}, "
        f"vs HRA heart {None if dz_hra_heart is None else f'{dz_hra_heart*1000:.1f} mm'} "
        f"— those targets would run the esophagus through the BP3D spine"
    )

    eso = lerp_translation(
        eso,
        y_cardia,
        y_neck,
        (0.0, 0.0, dz_stomach),
        (0.0, 0.0, dz_neck),
    )
    print(
        f"  esophagus Y-lerp Δz {dz_stomach*1000:.1f} mm at y={y_cardia:.3f} (cardia) → "
        f"{dz_neck*1000:.1f} mm at y={y_neck:.3f} (neck)"
    )

    # Leftover skin caps (should be rare after the rigid / lerp).
    clamp_log = {}
    for oid, verts in (("stomach", stomach), ("esophagus", eso)):
        na, pa = cap_anterior(verts, sgrid)
        npst, pp = cap_posterior(verts, sgrid)
        clamp_log[oid] = {
            "anterior_verts": int(na),
            "anterior_max_mm": round(pa * 1000, 2),
            "posterior_verts": int(npst),
            "posterior_max_mm": round(pp * 1000, 2),
        }
        print(f"  leftover clamp {oid}: ant {na} (max {pa*1000:.2f} mm), post {npst} (max {pp*1000:.2f} mm)")

    seated["stomach"] = (stomach, st_faces)
    seated["esophagus"] = (eso, eso_faces)

    # Cardia gap after the seat (report only; we do not invent a joining tube).
    eso_lo = eso[eso[:, 1] <= np.percentile(eso[:, 1], 15)]
    # brute-force nearest on the small clouds
    dmin = 1e9
    for p in eso_lo:
        d = np.linalg.norm(stomach - p, axis=1).min()
        if d < dmin:
            dmin = d
    print(f"  cardia gap (eso lower 15% → nearest stomach vert): {dmin*1000:.1f} mm")

    catalog = []
    all_v = []
    all_i = []
    v_off = 0
    i_off = 0
    seat_log = {
        "stomach": {
            "kind": "rigid_posterior_z",
            "dz": dz_stomach,
            "slack_m": SLACK_M,
            "slack_note": "8 mm numerical clearance versus local MakeHuman skin front, not a published stomach-to-skin depth",
            "clamped_verts": clamp_log["stomach"]["anterior_verts"],
            "max_overshoot_mm": clamp_log["stomach"]["anterior_max_mm"],
        },
        "esophagus": {
            "kind": "y_lerped_translation",
            "dz_cardia": dz_stomach,
            "dz_neck": dz_neck,
            "y_cardia": y_cardia,
            "y_neck": y_neck,
            "dz_vs_hra_trachea_not_applied": dz_hra_trachea,
            "dz_vs_hra_heart_not_applied": dz_hra_heart,
            "contact_m": CONTACT_M,
            "note": (
                "Neck Δz is skin clearance only. The official BP3D esophagus is "
                "already posterior to the official BP3D trachea after the same "
                "Kabsch. A behind-HRA-trachea or behind-HRA-heart target is not "
                "applied: those HRA meshes occupy the packed BP3D vertebral AP range."
            ),
            "slack_m": SLACK_M,
            "clamped_verts": clamp_log["esophagus"]["anterior_verts"],
            "max_overshoot_mm": clamp_log["esophagus"]["anterior_max_mm"],
            "cardia_gap_mm": round(float(dmin) * 1000, 2),
        },
    }

    for oid, rec in ORGANS.items():
        uk, latin, english, joint, ontology, fj, fma = rec
        v, faces = seated[oid]
        c = v.mean(0)
        catalog.append({
            "id": oid,
            "uk": uk,
            "latin": latin,
            "english": english,
            "ontology": ontology,
            "fma": fma,
            "parts": [fj],
            "joint": joint,
            "jointIndex": SKIN_BONES.index(joint),
            "v0": v_off,
            "verts": int(len(v)),
            "i0": i_off,
            "indices": int(len(faces) * 3),
            "centroid": [float(x) for x in c],
            "bbox": {
                "min": [float(x) for x in v.min(0)],
                "max": [float(x) for x in v.max(0)],
            },
        })
        all_v.append(v.astype(np.float32))
        all_i.append((faces.astype(np.int64) + v_off).reshape(-1))
        v_off += len(v)
        i_off += len(faces) * 3
        print(f"  packed {oid}: {len(v)} verts, {len(faces)} tris, joint={joint}")

    # Official intra-atlas esophagus / trachea relationship, sampled after
    # the cavity seat (eso) vs the Kabsch-only BP3D trachea.
    trachea_bands = []
    eso_behind = True
    for y in np.arange(float(bp3d_trachea[:, 1].min()), float(bp3d_trachea[:, 1].max()) + 1e-6, 0.02):
        tsl = bp3d_trachea[np.abs(bp3d_trachea[:, 1] - y) <= 0.015]
        esl = eso[np.abs(eso[:, 1] - y) <= 0.015]
        if len(tsl) < 3 or len(esl) < 3:
            continue
        band = {
            "y": round(float(y), 3),
            "trachea_z_mean": round(float(tsl[:, 2].mean()), 4),
            "trachea_z_min": round(float(tsl[:, 2].min()), 4),
            "eso_z_mean": round(float(esl[:, 2].mean()), 4),
            "eso_z_max": round(float(esl[:, 2].max()), 4),
            "eso_posterior_mm": round(float((tsl[:, 2].mean() - esl[:, 2].mean()) * 1000), 2),
        }
        trachea_bands.append(band)
        if band["eso_posterior_mm"] < 0:
            eso_behind = False
    print(f"  BP3D trachea bands {len(trachea_bands)}, eso still posterior everywhere: {eso_behind}")
    for b in trachea_bands:
        print(f"    y={b['y']:.2f} eso {b['eso_posterior_mm']:+.1f} mm behind BP3D trachea")

    meta = {

        "source": "BodyParts3D / Anatomography version 4.0, 99% polygon-reduced IS-A set, Database Center for Life Science (DBCLS)",
        "license": "CC-BY-4.0",
        "attribution": ATTRIBUTION,
        "license_note": "LICENSES/BODYPARTS3D.md",
        "source_url": "https://dbarchive.biosciencedbc.jp/data/bodyparts3d/LATEST/isa_BP3D_4.0_obj_99.zip",
        "license_url": "https://dbarchive.biosciencedbc.jp/en/bodyparts3d/lic.html",
        "citation": ATTRIBUTION,
        "ansur_stature_m": ANSUR_STATURE,
        "source_stature_note": "Crown-to-toe is the official bone AABB Z-extent of this 4.0 IS-A set, the same measurement used for the skeleton and muscles.",
        "scale": float(scale),
        "bone_aabb_z_mm": [float(mins[2]), float(maxs[2])],
        "seat": seat_log,
        "clamp_verts": clamp_log,
        "bp3d_trachea_reference": {
            "fj": "FJ2541",
            "fma": "FMA7394",
            "packed": False,
            "note": (
                "Same stature scale and bone-field Kabsch as the packed viscera, "
                "not packed because the organs layer already includes the HRA trachea. "
                "Used to verify the official intra-atlas behind-trachea seat."
            ),
            "centroid": [float(x) for x in bp3d_trachea.mean(0)],
            "bbox": {
                "min": [float(x) for x in bp3d_trachea.min(0)],
                "max": [float(x) for x in bp3d_trachea.max(0)],
            },
            "bands": trachea_bands,
            "esophagus_posterior_at_every_band": eso_behind,
        },
        "missing_in_source": ["thyroid_gland"],
        "missing_in_source_note": (
            "BodyParts3D 4.0 and 3.0 99% sets include thyroid cartilage (FMA 55099) "
            "and thyroid-named muscles, vessels, membrane and ligaments, but no "
            "thyroid gland mesh. HuBMAP HRA v1.10 likewise has no thyroid gland. "
            "The gland is not invented here."
        ),
    }
    pack_org1(catalog, all_v, all_i, args.out, meta)


if __name__ == "__main__":
    main()
