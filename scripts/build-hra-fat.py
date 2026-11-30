#!/usr/bin/env python3
"""Pack official HuBMAP HRA female subcutaneous abdominal fat, mammary
glands, interlobar breast fat, and breast suspensory ligaments (CC BY 4.0)
into the MANN-K figure.

These meshes live in the same v1.10 united-female GLB as the already-packed
viscera (Browne & Schlehlein 2026, DOI 10.48539/HBM637.DWBM.744). They were
previously listed as excluded from public/organs because that pack is the
internal-organ catalog; they are the official source for a fat / breast
envelope and are not invented offset geometry.

Seating reuses the organ packer's measured-stature scale and trunk warp
onto the project's MakeHuman skin (hanging arms excluded), then a skin
envelope clamp. No organ-cavity Δz is applied: these tissues follow the
skin, not a visceral cavity. No measurement is invented.

The official GLB has no full-body subcutaneous fat — only abdominal
subcutaneous adipose plus mammary gland, interlobar breast fat, and
Cooper's ligaments. Limb and back fat remain a later gap unless another
CC BY / CC0 source is packed under the same license set.

HRA Y-up, +X person's left, +Z anterior, same as MANN-K / Three.js.
"""
from __future__ import annotations

import argparse
import base64
import gzip
import json
import struct
from collections import defaultdict
from pathlib import Path

import numpy as np

ANSUR_STATURE = 1.62843  # m, ANSUR II women, Gordon et al. 2014, NATICK/TR-15/007
# ANSUR II women, public working data, n=1986, same file as chest breadth/depth
# (Gordon et al. 2014, NATICK/TR-15/007). Chest height = standing-surface to
# the right chest (bust) point.
CHEST_HEIGHT_M = 1.17164
# Straight internipple distance, already in src/model/body.ts (n=50). Used
# only as a mid-sagittal check; the landing target is the MH bust surface
# at this height (corresponding surfaces), not a new invented nipple site.
INTERNIPPLE_M = 0.222
# 4 mm of slack under the MH mound so official fat meets the inner skin
# without poking. Containment, not a published breast-skin thickness.
BUST_SKIN_SLACK_M = 0.004

SKIN_BONES = [
    "pelvis", "lumbar", "thoracic", "neck", "head",
    "shoulderL", "elbowL", "wristL",
    "shoulderR", "elbowR", "wristR",
    "hipL", "kneeL", "ankleL", "ballL",
    "hipR", "kneeR", "ankleR", "ballR",
]

# id → (uk, latin, joint, ontology, english)
# Ontology and English names from the official HRA crosswalk
# (/tmp/hubmap/crosswalk.csv), not invented identifiers.
TISSUES = {
    "subcutaneous_abdominal_fat": (
        "підшкірна жирова тканина живота",
        "textus adiposus subcutaneus abdominis",
        "lumbar",
        "UBERON:0014455",
        "subcutaneous abdominal adipose tissue",
    ),
    "mammary_l": (
        "ліва молочна залоза",
        "glandula mammaria sinistra",
        "thoracic",
        "FMA:57991",
        "left mammary gland",
    ),
    "mammary_r": (
        "права молочна залоза",
        "glandula mammaria dextra",
        "thoracic",
        "FMA:57987",
        "right mammary gland",
    ),
    "breast_fat_l": (
        "міжчастковий жир лівої молочної залози",
        "textus adiposus interlobaris glandulae mammariae sinistrae",
        "thoracic",
        "FMA:73166",
        "interlobar adipose tissue of left mammary gland",
    ),
    "breast_fat_r": (
        "міжчастковий жир правої молочної залози",
        "textus adiposus interlobaris glandulae mammariae dextrae",
        "thoracic",
        "FMA:73165",
        "interlobar adipose tissue of right mammary gland",
    ),
    "suspensory_ligament_breast_l": (
        "підвішувальна зв'язка лівої молочної залози",
        "ligamentum suspensorium mammae sinistrae",
        "thoracic",
        "FMA:73119",
        "suspensory ligament of left breast",
    ),
    "suspensory_ligament_breast_r": (
        "підвішувальна зв'язка правої молочної залози",
        "ligamentum suspensorium mammae dextrae",
        "thoracic",
        "FMA:73118",
        "suspensory ligament of right breast",
    ),
}

# Exact official mesh names (do not walk SKIP_SUBSTR — the organ packer
# skips "adipose" and "ligament"). Regional abdominal patches are parts
# of UBERON:0014455 in the same GLB; they have no separate crosswalk id.
ROOTS = {
    # Parent group nodes (VH_F_subcutaneous_abdominal_adipose_tissue,
    # VH_F_mammary_gland_L/R) have no geometry in the v1.10 GLB; the
    # official tissue is the named regional / lobe meshes below.
    "subcutaneous_abdominal_fat": [
        "VH_F_subcutaneous_abdominal_adipose_tissue_umbilicus_area",
        "VH_F_subcutaneous_abdominal_adipose_tissue_RUQ_area",
        "VH_F_subcutaneous_abdominal_adipose_tissue_LUQ_area",
    ],
    "mammary_l": [
        "VH_F_mammary_lobes_L",
    ],
    "mammary_r": [
        "VH_F_mammary_lobes_R",
    ],
    "breast_fat_l": ["VH_F_fat_L"],
    "breast_fat_r": ["VH_F_fat_R"],
    "suspensory_ligament_breast_l": ["VH_F_suspensory_ligaments_L"],
    "suspensory_ligament_breast_r": ["VH_F_suspensory_ligaments_R"],
}

# Finer cell on the breast so the official gland/fat silhouette survives.
CELL_M = {
    "subcutaneous_abdominal_fat": 0.0045,
    "mammary_l": 0.0030,
    "mammary_r": 0.0030,
    "breast_fat_l": 0.0030,
    "breast_fat_r": 0.0030,
    "suspensory_ligament_breast_l": 0.0025,
    "suspensory_ligament_breast_r": 0.0025,
}


def cluster_decimate(verts, faces, cell):
    if len(verts) <= 200 or cell <= 0:
        return verts, faces
    keys = np.floor(verts / cell).astype(np.int64)
    acc, cnt = {}, {}
    for i, k in enumerate(map(tuple, keys)):
        if k not in acc:
            acc[k] = verts[i].copy()
            cnt[k] = 1
        else:
            acc[k] += verts[i]
            cnt[k] += 1
    uniq, old_to_new = [], np.full(len(verts), -1, dtype=np.int64)
    index = {}
    for i, k in enumerate(map(tuple, keys)):
        if k not in index:
            index[k] = len(uniq)
            uniq.append(acc[k] / cnt[k])
        old_to_new[i] = index[k]
    uniq = np.asarray(uniq, dtype=np.float64)
    new_faces, seen = [], set()
    for a, b, c in old_to_new[faces]:
        if a == b or b == c or a == c:
            continue
        key = (a, b, c)
        if key in seen:
            continue
        seen.add(key)
        new_faces.append((a, b, c))
    if not new_faces:
        return verts, faces
    return uniq, np.asarray(new_faces, dtype=np.int32)


def load_our_skin(path: Path):
    raw = path.read_bytes()
    if raw[:4] != b"MHS1":
        raise SystemExit(f"not an MHS1 skin: {path}")
    n = struct.unpack_from("<I", raw, 4)[0]
    off = 4 + 12 + 20
    v = np.frombuffer(raw, dtype="<f4", count=n * 3, offset=off).reshape(-1, 3).copy()
    return v


def torso_span(verts, y, axis, half=0.03, xcap=0.17):
    sl = verts[np.abs(verts[:, 1] - y) < half]
    sl = sl[np.abs(sl[:, 0]) < xcap]
    if len(sl) < 12:
        return None
    return 0.5 * float(sl[:, axis].max() - sl[:, axis].min())


def read_glb(path: Path):
    import trimesh

    scene = trimesh.load(str(path), force="scene")
    edges = list(scene.graph.to_edgelist())
    children = defaultdict(list)
    for e in edges:
        children[e[0]].append(e[1])
    world = {}
    for name, geom in scene.geometry.items():
        nodes = scene.graph.geometry_nodes.get(name, [])
        T = scene.graph.get(nodes[0])[0] if nodes else np.eye(4)
        m = geom.copy()
        m.apply_transform(T)
        v = np.asarray(m.vertices, dtype=np.float64)
        f = np.asarray(m.faces, dtype=np.int32) if m.faces is not None else np.zeros((0, 3), dtype=np.int32)
        world[name] = (v, f)
    return world, children


def collect(world):
    groups = {}
    for oid, names in ROOTS.items():
        vs, fs, parts, v0 = [], [], [], 0
        for n in names:
            if n not in world:
                print(f"  missing mesh {n} for {oid}")
                continue
            v, f = world[n]
            vs.append(v)
            fs.append(f + v0)
            parts.append(n)
            v0 += len(v)
        if not vs:
            print(f"  missing tissue {oid}")
            continue
        groups[oid] = {
            "verts": np.vstack(vs),
            "faces": np.vstack(fs) if fs else np.zeros((0, 3), dtype=np.int32),
            "parts": parts,
        }
    return groups


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--glb", type=Path, default=Path("/tmp/hubmap/3d-vh-f-united.glb"))
    ap.add_argument("--skin", type=Path, default=Path("/workspace/model-o/public/skin/female-ansur.bin"))
    ap.add_argument("--out", type=Path, default=Path("/workspace/model-o/public/fat/fat.bin"))
    args = ap.parse_args()
    if not args.glb.exists():
        raise SystemExit(f"GLB not found: {args.glb}")
    if not args.skin.exists():
        raise SystemExit(f"skin not found: {args.skin}")

    print("loading", args.glb, f"({args.glb.stat().st_size / 1e6:.1f} MB)")
    world, _children = read_glb(args.glb)
    if "VH_F_skin" not in world:
        raise SystemExit("united GLB has no VH_F_skin; cannot measure stature")
    skin_v = world["VH_F_skin"][0]
    ymin = float(skin_v[:, 1].min())
    ymax = float(skin_v[:, 1].max())
    source_stature = ymax - ymin
    xmid = 0.5 * (float(skin_v[:, 0].min()) + float(skin_v[:, 0].max()))
    print(f"HRA skin y {ymin:.4f} .. {ymax:.4f}  stature {source_stature:.4f} m  xmid {xmid:.4f}")

    groups = collect(world)
    for oid, g in groups.items():
        print(f"  source {oid}: {len(g['verts'])} verts, {len(g['faces'])} faces, parts={g['parts']}")

    sy = ANSUR_STATURE / source_stature
    print(f"stature scale {sy:.6f}  (ANSUR {ANSUR_STATURE} / measured {source_stature:.4f})")

    def place(v):
        out = v.copy()
        out[:, 0] -= xmid
        out[:, 1] = (out[:, 1] - ymin) * sy
        out[:, 0] *= sy
        out[:, 2] *= sy
        return out

    our = load_our_skin(args.skin)
    hra_skin = place(skin_v)

    ys = np.linspace(0.55, 1.58, 36)
    sx_s, sz_s, y_ok = [], [], []
    for y in ys:
        hx = torso_span(hra_skin, y, 0)
        hz = torso_span(hra_skin, y, 2)
        ox = torso_span(our, y, 0)
        oz = torso_span(our, y, 2)
        if not all(v and v > 1e-3 for v in (hx, hz, ox, oz)):
            continue
        sx_s.append(float(np.clip(ox / hx, 0.70, 1.30)))
        sz_s.append(float(np.clip(oz / hz, 0.70, 1.30)))
        y_ok.append(y)
    if len(y_ok) < 6:
        raise SystemExit("not enough torso stations for the skin warp")
    y_ok = np.asarray(y_ok)
    sx_s = np.asarray(sx_s)
    sz_s = np.asarray(sz_s)
    print("trunk warp stations:")
    for y, sx, sz in zip(y_ok, sx_s, sz_s):
        print(f"  y={y:.3f}  sx={sx:.3f}  sz={sz:.3f}")

    def warp(v):
        out = v.copy()
        sx = np.interp(out[:, 1], y_ok, sx_s, left=sx_s[0], right=sx_s[-1])
        sz = np.interp(out[:, 1], y_ok, sz_s, left=sz_s[0], right=sz_s[-1])
        w = np.clip((out[:, 1] - 0.45) / 0.15, 0.0, 1.0)
        out[:, 0] *= 1 + (sx - 1) * w
        out[:, 2] *= 1 + (sz - 1) * w
        return out

    env_y = np.linspace(0.05, 1.62, 80)
    env_x, env_zfront = [], []
    for y in env_y:
        hx = torso_span(our, y, 0, half=0.025) or torso_span(our, y, 0, half=0.04)
        sl = our[(np.abs(our[:, 1] - y) < 0.025) & (np.abs(our[:, 0]) < 0.17)]
        if len(sl) < 12:
            sl = our[(np.abs(our[:, 1] - y) < 0.04) & (np.abs(our[:, 0]) < 0.20)]
        zf = float(sl[:, 2].max()) if len(sl) >= 12 else np.nan
        env_x.append(hx if hx else np.nan)
        env_zfront.append(zf)
    env_x = np.interp(env_y, env_y[np.isfinite(env_x)], np.array(env_x)[np.isfinite(env_x)])
    env_zfront = np.interp(env_y, env_y[np.isfinite(env_zfront)], np.array(env_zfront)[np.isfinite(env_zfront)])

    def clamp_inside(v, margin=0.004):
        """One-sided skin envelope clamp for superficial anterior tissues.

        The viscera packer's scale-about-origin AABB clamp is wrong here:
        after the forward Δz, breast and abdominal fat sit in the front
        half of the trunk, so scaling Z toward z=0 crushes them back
        through the ribcage. Instead we cap each vertex against the
        arm-excluded skin front and the lateral half-width, with `margin`
        metres of slack (containment, not a published fat thickness).
        """
        out = v.copy()
        z_cap = np.interp(out[:, 1], env_y, env_zfront) - margin
        x_cap = np.interp(out[:, 1], env_y, env_x) + margin
        x_cap = np.maximum(x_cap, 0.03)
        z_poke = out[:, 2] > z_cap
        x_poke = np.abs(out[:, 0]) > x_cap
        out[:, 2] = np.minimum(out[:, 2], z_cap)
        out[:, 0] = np.clip(out[:, 0], -x_cap, x_cap)
        n = int(np.sum(z_poke | x_poke))
        over_mm = 0.0
        if np.any(z_poke):
            over_mm = float(np.max(v[z_poke, 2] - z_cap[z_poke]) * 1000)
        return out, n, over_mm

    # Corresponding-surface bust landmarks: anterior-most MakeHuman *bust*
    # vertex (the packed bustIndex band) on each side. That peak already
    # sits at ANSUR chest height on this mesh (y≈1.173 vs 1.172). The
    # official HRA breast complex is then rigidly translated so its
    # anterior pole meets that standing mound, minus BUST_SKIN_SLACK_M.
    # No scale, no invented volume.
    raw_skin = args.skin.read_bytes()
    n_skin, ni_skin, nb_skin = struct.unpack_from("<III", raw_skin, 4)
    bust_off = 36 + n_skin * 3 * 4 + n_skin * 3 * 4 + n_skin * 4 + n_skin * 4 * 2 + ni_skin * 2
    bust_idx = np.frombuffer(raw_skin, dtype="<u2", count=nb_skin, offset=bust_off)
    bust_v = our[bust_idx]
    bust_target = {}
    for sign in (1.0, -1.0):
        sel = bust_v[((sign > 0) & (bust_v[:, 0] > 0.03)) | ((sign < 0) & (bust_v[:, 0] < -0.03))]
        if len(sel) < 8:
            raise SystemExit(f"no MH bustIndex verts on side {sign}")
        ant = sel[int(np.argmax(sel[:, 2]))]
        target = ant.copy()
        target[2] -= BUST_SKIN_SLACK_M
        bust_target[sign] = target
        print(
            f"  MH bust landmark side={'L' if sign>0 else 'R'}: "
            f"({ant[0]:+.4f},{ant[1]:.4f},{ant[2]:.4f})  "
            f"target z {target[2]:.4f} (ANSUR chest height {CHEST_HEIGHT_M:.4f} m, "
            f"internipple half {INTERNIPPLE_M/2:.4f} m, bustIndex n={len(sel)})"
        )

    breast_delta = {}
    for sign, oid in ((1.0, "breast_fat_l"), (-1.0, "breast_fat_r")):
        if oid not in groups:
            continue
        # Replay place + anterior dz (same as the pack loop) to find the pole.
        v = warp(place(groups[oid]["verts"]))
        y0, y1 = float(v[:, 1].min()) - 0.01, float(v[:, 1].max()) + 0.01
        sl = our[(our[:, 1] >= y0) & (our[:, 1] <= y1) & (np.abs(our[:, 0]) < 0.17)]
        if len(sl) >= 12:
            z_front = float(sl[:, 2].max()) - 0.008
            dz = z_front - float(v[:, 2].max())
            if dz > 0:
                v[:, 2] += dz
        ant = v[int(np.argmax(v[:, 2]))]
        dlt = bust_target[sign] - ant
        breast_delta[sign] = dlt
        print(
            f"  breast land {oid}: anterior ({ant[0]:+.4f},{ant[1]:.4f},{ant[2]:.4f}) "
            f"Δ=({dlt[0]:+.4f},{dlt[1]:+.4f},{dlt[2]:+.4f}) m"
        )

    all_v, all_i, catalog = [], [], []
    v_off = i_off = 0
    seat_log = {}
    clamp_log = {}

    for oid, (uk, latin, joint, onto, english) in TISSUES.items():
        if oid not in groups:
            continue
        v = warp(place(groups[oid]["verts"]))
        f = groups[oid]["faces"]
        pre = {
            "miny": float(v[:, 1].min()),
            "maxy": float(v[:, 1].max()),
            "minx": float(v[:, 0].min()),
            "maxx": float(v[:, 0].max()),
            "minz": float(v[:, 2].min()),
            "maxz": float(v[:, 2].max()),
            "cx": float(v[:, 0].mean()),
        }
        # Anterior seat. After the shared trunk warp, HRA trunk tissues sit
        # ~8–11 cm behind the standing MakeHuman skin — the viscera pack
        # (scripts/build-hra-organs.py) translates heart/lungs forward into
        # the ribcage by a similar Δz. Fat and mammary have to stay anterior
        # to that ribcage, just inside the skin. We translate each tissue
        # so its anterior-most vertex meets the arm-excluded skin front
        # minus an 8 mm containment margin (same kind of margin as the
        # organ packer's 12 mm z_front inset; not a published fat thickness).
        # Only a forward move is applied; leftover poke is clamped below.
        dz = 0.0
        z_front = None
        y0, y1 = float(v[:, 1].min()) - 0.01, float(v[:, 1].max()) + 0.01
        sl = our[(our[:, 1] >= y0) & (our[:, 1] <= y1) & (np.abs(our[:, 0]) < 0.17)]
        if len(sl) >= 12:
            z_front = float(sl[:, 2].max()) - 0.008
            dz = z_front - float(v[:, 2].max())
            if dz > 0:
                v[:, 2] += dz
            else:
                dz = 0.0
        land = None
        if oid.endswith("_l") and 1.0 in breast_delta and oid != "subcutaneous_abdominal_fat":
            land = breast_delta[1.0]
        elif oid.endswith("_r") and -1.0 in breast_delta:
            land = breast_delta[-1.0]
        if land is not None and oid != "subcutaneous_abdominal_fat":
            v = v + land
        v, nclamp, over_mm = clamp_inside(v, margin=0.004)
        cell = CELL_M.get(oid, 0.0045)
        v, f = cluster_decimate(v, f, cell)
        if len(v) > 65534:
            v, f = cluster_decimate(v, f, cell * 1.6)
        if len(v) > 65534:
            raise SystemExit(f"{oid} still has {len(v)} verts")
        if len(v) < 3 or len(f) < 1:
            print(f"  drop {oid}: too small after decimation")
            continue
        all_v.append(v)
        all_i.append(f + v_off)
        catalog.append({
            "id": oid,
            "uk": uk,
            "latin": latin,
            "english": english,
            "ontology": onto,
            "joint": joint,
            "jointIndex": SKIN_BONES.index(joint),
            "v0": v_off,
            "verts": int(len(v)),
            "i0": i_off,
            "indices": int(len(f) * 3),
            "parts": groups[oid]["parts"],
            "centroid": [float(x) for x in v.mean(0)],
            "bbox": {
                "min": [float(x) for x in v.min(0)],
                "max": [float(x) for x in v.max(0)],
            },
        })
        v_off += len(v)
        i_off += len(f) * 3
        seat_log[oid] = {
            "kind": "skin_trunk_warp_plus_anterior",
            "note": "Same measured-stature scale and arm-excluded trunk warp as scripts/build-hra-organs.py, then a forward Δz so the tissue's anterior face meets the MH skin front minus 8 mm (containment margin, not a published thickness). No visceral-cavity seat.",
            "pre_centroid_x": pre["cx"],
            "post_centroid_x": float(v[:, 0].mean()),
            "pre_zmax": pre["maxz"],
            "post_zmax": float(v[:, 2].max()),
            "z_front": z_front,
            "dz": dz,
            "anterior_margin_m": 0.008,
            "bust_land_m": (land.tolist() if land is not None else None),
            "bust_target": (
                bust_target[1.0 if oid.endswith("_l") else -1.0].tolist()
                if land is not None else None
            ),
        }
        clamp_log[oid] = {
            "clamped_verts": nclamp,
            "max_overshoot_mm": over_mm,
            "margin_m": 0.004,
        }
        print(
            f"  packed {oid}: {len(v)} verts, {len(f)} tris, joint={joint}, "
            f"clamped={nclamp}, overshoot={over_mm:.1f} mm, "
            f"cx={v[:,0].mean():+.4f}, z={v[:,2].min():.3f}..{v[:,2].max():.3f}"
        )

    if not catalog:
        raise SystemExit("no fat/mammary tissues packed")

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

    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_bytes(buf)
    gz_path = Path(str(args.out) + ".gz")
    gz_path.write_bytes(gz)
    b64 = Path(str(args.out) + ".b64")
    payload = base64.b64encode(gz).decode("ascii")
    wrapped = "\n".join(payload[i : i + 76] for i in range(0, len(payload), 76))
    b64.write_text(wrapped + "\n")

    meta = {
        "source": "HuBMAP HRA 3D Reference Organ Set for Female, v1.10, modelled on the Visible Human Female",
        "license": "CC-BY-4.0",
        "attribution": "Browne, Kristen, and Heidi Schlehlein. 2026. 3D Reference Organ Set for Female, v1.10. https://doi.org/10.48539/HBM637.DWBM.744. HuBMAP CCF 3D Reference Object Library, https://humanatlas.io/3d-reference-library. Licensed under CC BY 4.0. Source imagery: Visible Human Dataset, U.S. National Library of Medicine (Spitzer and Whitlock 2002).",
        "license_note": "LICENSES/HUBMAP-HRA.md",
        "source_url": "https://cdn.humanatlas.io/digital-objects/ref-organ/united-female/v1.10/assets/3d-vh-f-united.glb",
        "metadata_url": "https://cdn.humanatlas.io/digital-objects/ref-organ/united-female/v1.10/metadata.json",
        "doi": "https://doi.org/10.48539/HBM637.DWBM.744",
        "citation": "Browne, Kristen, and Heidi Schlehlein. 2026. 3D Reference Organ Set for Female, v1.10. https://doi.org/10.48539/HBM637.DWBM.744.",
        "crosswalk_note": "English names and FMA/UBERON ids are taken from the official HRA v1.10 crosswalk (subcutaneous abdominal adipose tissue UBERON:0014455; mammary glands FMA:57991/57987; interlobar breast fat FMA:73166/73165; suspensory ligaments of the breast FMA:73119/73118).",
        "vhf_published_stature_m": 1.712,
        "source_stature_m": source_stature,
        "source_stature_note": "Measured crown-to-toe of VH_F_skin in the v1.10 united GLB (same method as public/organs/organs.meta.json).",
        "ansur_stature_m": ANSUR_STATURE,
        "scale": sy,
        "verts": int(len(V)),
        "tris": int(len(I) // 3),
        "organs": len(catalog),
        "index_format": "uint16-local",
        "bytes": len(buf),
        "gzip_bytes": len(gz),
        "bbox": {
            "min": [float(x) for x in V.min(0)],
            "max": [float(x) for x in V.max(0)],
        },
        "catalog": catalog,
        "joints": SKIN_BONES,
        "seat": seat_log,
        "clamp_verts": clamp_log,
        "missing_in_source": [
            "full_body_subcutaneous_fat",
            "limb_subcutaneous_fat",
            "dorsal_subcutaneous_fat",
        ],
        "excluded": [
            "visceral_adipose",
        ],
        "excluded_note": "VH_F_visceral_adipose is official in the same GLB but is visceral, not a subcutaneous envelope; it is reserved for a later viscera milestone. The united GLB does not contain a whole-body subcutaneous fat mesh.",
    }
    args.out.with_suffix(".meta.json").write_text(json.dumps(meta, ensure_ascii=False, indent=2) + "\n")
    print(f"packed {len(catalog)} tissues, {len(V)} verts, {len(I)//3} tris")
    print(f"bbox {V.min(0)} .. {V.max(0)}")
    print(f"wrote {args.out} ({len(buf)} bytes), {gz_path} ({len(gz)} bytes), {b64} ({b64.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
