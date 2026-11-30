#!/usr/bin/env python3
"""Fit BodyParts3D (CC BY 4.0) skeleton meshes to the MANN-K stature.

Source: BodyParts3D / Anatomography version 4.0, 99% polygon-reduced IS-A
set, Database Center for Life Science (DBCLS). License (updated 2025-02-27):
Creative Commons Attribution 4.0 International. Required attribution:
"BodyParts3D, © The Database Center for Life Science licensed under CC
Attribution 4.0 International".
https://dbarchive.biosciencedbc.jp/en/bodyparts3d/lic.html

The reference is an adult male (TARO MRI). We measure this mesh's own
crown-to-toe height and apply a uniform scale so that height equals the
project's ANSUR II female mean stature (1628.43 mm, same constant as
src/model/body.ts). No other measurements are invented. Male proportions
are retained and documented as a limitation.

Coordinate mapping (BP3D is millimetres, Z-up, +X left, −Y anterior):
  three.x =  x_mm * scale
  three.y = (z_mm - z_min) * scale
  three.z = -y_mm * scale
This matches MANN-K / Three.js (Y-up, +X person's left, +Z toes).
"""
from __future__ import annotations

import argparse
import base64
import json
import math
import re
import struct
import zipfile
from collections import defaultdict
from pathlib import Path

import numpy as np

import sys
sys.path.insert(0, str(Path(__file__).resolve().parent))
from bp3d_regional_fit import (
    fit as regional_female_fit, fit_inside_skin, load_mhs1,
    build_skin_queries, safety_clamp_after_decimate,
)

ANSUR_STATURE = 1.62843  # m, ANSUR II women, same as body.ts
SKIN_BONES = [
    "pelvis", "lumbar", "thoracic", "neck", "head",
    "shoulderL", "elbowL", "wristL",
    "shoulderR", "elbowR", "wristR",
    "hipL", "kneeL", "ankleL", "ballL",
    "hipR", "kneeR", "ankleR", "ballR",
]

# Ukrainian anatomical terms (standard textbook names). Latin is given
# where the FMA English is not already a Latin lemma.
UK_NOUN = {
    "femur": "стегнова кістка",
    "tibia": "великогомілкова кістка",
    "fibula": "малогомілкова кістка",
    "humerus": "плечова кістка",
    "radius": "променева кістка",
    "ulna": "ліктьова кістка",
    "scapula": "лопатка",
    "clavicle": "ключиця",
    "patella": "надколінок",
    "sacrum": "крижова кістка",
    "coccyx": "куприк",
    "hip bone": "тазова кістка",
    "ilium": "клубова кістка",
    "ischium": "сіднична кістка",
    "pubis": "лобкова кістка",
    "sternum": "груднина",
    "manubrium": "ручка груднини",
    "xiphoid": "мечоподібний відросток",
    "rib": "ребро",
    "vertebra": "хребець",
    "cervical vertebra": "шийний хребець",
    "thoracic vertebra": "грудний хребець",
    "lumbar vertebra": "поперековий хребець",
    "atlas": "атлант",
    "axis": "осьовий хребець",
    "mandible": "нижня щелепа",
    "maxilla": "верхня щелепа",
    "frontal bone": "лобова кістка",
    "occipital bone": "потилична кістка",
    "parietal bone": "тім'яна кістка",
    "temporal bone": "скронева кістка",
    "sphenoid": "клиноподібна кістка",
    "ethmoid": "решітчаста кістка",
    "zygomatic bone": "вилична кістка",
    "nasal bone": "носова кістка",
    "lacrimal bone": "сльозова кістка",
    "vomer": "леміш",
    "palatine bone": "піднебінна кістка",
    "hyoid": "під'язикова кістка",
    "calcaneus": "п'яткова кістка",
    "talus": "надп'яткова кістка",
    "navicular": "човноподібна кістка",
    "cuboid": "кубоподібна кістка",
    "cuneiform": "клиноподібна кістка стопи",
    "patella": "надколінок",
    "carpal": "зап'ясткова кістка",
    "metacarpal": "п'ясткова кістка",
    "metatarsal": "плюснова кістка",
    "phalanx": "фаланга",
    "scaphoid": "човноподібна кістка",
    "lunate": "півмісяцева кістка",
    "triquetrum": "тригранна кістка",
    "pisiform": "горохоподібна кістка",
    "hamate": "гачкувата кістка",
    "capitate": "головчаста кістка",
    "trapezoid": "трапецієподібна кістка",
    "trapezium": "кістка-трапеція",
    "triquetral": "тригранна кістка",
    "hamate": "гачкувата кістка",
    "hyoid bone": "під'язикова кістка",
    "sphenoid bone": "клиноподібна кістка",
    "ethmoid": "решітчаста кістка",
    "inferior nasal concha": "нижня носова раковина",
    "maxilla": "верхня щелепа",
}

# (substring in lowercased English name, joint). First match wins.
JOINT_RULES = [
    (r"distal phalanx of (left|right) .*toe|(left|right) .*toe", None),  # refined below
    (r"phalanx of left .*toe|left .*metatarsal|left .*phalanx of .*toe", "ballL"),
    (r"phalanx of right .*toe|right .*metatarsal|right .*phalanx of .*toe", "ballR"),
    (r"left (calcaneus|talus|navicular|cuboid|cuneiform|tarsal)", "ankleL"),
    (r"right (calcaneus|talus|navicular|cuboid|cuneiform|tarsal)", "ankleR"),
    (r"left (tibia|fibula|patella)", "kneeL"),
    (r"right (tibia|fibula|patella)", "kneeR"),
    (r"left femur", "hipL"),
    (r"right femur", "hipR"),
    (r"phalanx of left (finger|thumb)|left (metacarpal|carpal|scaphoid|lunate|triquetrum|pisiform|hamate|capitate|trapez)", "wristL"),
    (r"phalanx of right (finger|thumb)|right (metacarpal|carpal|scaphoid|lunate|triquetrum|pisiform|hamate|capitate|trapez)", "wristR"),
    (r"left (radius|ulna)", "elbowL"),
    (r"right (radius|ulna)", "elbowR"),
    (r"left humerus", "shoulderL"),
    (r"right humerus", "shoulderR"),
    (r"cervical vertebra|atlas|axis|hyoid", "neck"),
    (r"lumbar vertebra", "lumbar"),
    (r"thoracic vertebra|rib|sternum|manubrium|xiphoid|scapula|clavicle", "thoracic"),
    (r"hip bone|ilium|ischium|pubis|sacrum|coccyx", "pelvis"),
    (r"mandible|maxilla|frontal|occipital|parietal|temporal|sphenoid|ethmoid|zygomatic|nasal|lacrimal|vomer|palatine|skull|cranium|concha|incus|malleus|stapes", "head"),
]


def assign_joint(name: str) -> str:
    n = name.lower()
    # Toes and foot rays before generic "phalanx" / "sesamoid".
    if re.search(r"left .*(toe|metatarsal)|phalanx of left .*toe|sesamoid bone of left foot", n):
        return "ballL"
    if re.search(r"right .*(toe|metatarsal)|phalanx of right .*toe|sesamoid bone of right foot", n):
        return "ballR"
    if re.search(r"left .*(calcaneus|talus|navicular|cuboid|cuneiform)|navicular bone of left foot", n):
        return "ankleL"
    if re.search(r"right .*(calcaneus|talus|navicular|cuboid|cuneiform)|navicular bone of right foot", n):
        return "ankleR"
    if re.search(r"left (tibia|fibula|patella)", n):
        return "kneeL"
    if re.search(r"right (tibia|fibula|patella)", n):
        return "kneeR"
    if "left femur" in n:
        return "hipL"
    if "right femur" in n:
        return "hipR"
    if re.search(r"(phalanx of left|left .*(metacarpal|finger|thumb|carpal|scaphoid|lunate|triquetr|pisiform|hamate|capitate|trapez))", n):
        return "wristL"
    if re.search(r"(phalanx of right|right .*(metacarpal|finger|thumb|carpal|scaphoid|lunate|triquetr|pisiform|hamate|capitate|trapez))", n):
        return "wristR"
    if re.search(r"left (radius|ulna)", n):
        return "elbowL"
    if re.search(r"right (radius|ulna)", n):
        return "elbowR"
    if "left humerus" in n:
        return "shoulderL"
    if "right humerus" in n:
        return "shoulderR"
    if re.search(r"cervical vertebra|atlas|axis|hyoid", n):
        return "neck"
    if "lumbar vertebra" in n:
        return "lumbar"
    if re.search(r"thoracic vertebra|rib|sternum|manubrium|xiphoid|scapula|clavicle", n):
        return "thoracic"
    if re.search(r"hip bone|ilium|ischium|pubis|sacrum|coccyx", n):
        return "pelvis"
    if re.search(r"mandible|maxilla|frontal|occipital|parietal|temporal|sphenoid|ethmoid|zygomatic|nasal|lacrimal|vomer|palatine|skull|cranium|concha|incus|malleus|stapes", n):
        return "head"
    return "thoracic"


def uk_name(english: str) -> str:
    n = english.strip()
    side = ""
    low = n.lower()
    if low.startswith("left "):
        side = "Ліва "
        n = n[5:]
    elif low.startswith("right "):
        side = "Права "
        n = n[6:]
    low = n.lower()
    # numbered ribs / vertebrae
    m = re.match(r"(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh|twelfth) (rib|cervical vertebra|thoracic vertebra|lumbar vertebra)$", low)
    # Ordinals agree with the noun: ребро is neuter, хребець is masculine.
    ORD_N = {
        "first": "1-ше", "second": "2-ге", "third": "3-тє", "fourth": "4-те",
        "fifth": "5-те", "sixth": "6-те", "seventh": "7-ме", "eighth": "8-ме",
        "ninth": "9-те", "tenth": "10-те", "eleventh": "11-те", "twelfth": "12-те",
    }
    ORD_M = {
        "first": "1-й", "second": "2-й", "third": "3-й", "fourth": "4-й",
        "fifth": "5-й", "sixth": "6-й", "seventh": "7-й", "eighth": "8-й",
        "ninth": "9-й", "tenth": "10-й", "eleventh": "11-й", "twelfth": "12-й",
    }
    if m:
        noun = {"rib": "ребро", "cervical vertebra": "шийний хребець",
                "thoracic vertebra": "грудний хребець", "lumbar vertebra": "поперековий хребець"}[m.group(2)]
        ords = ORD_N if noun == "ребро" else ORD_M
        return agree_side(side, f"{ords[m.group(1)]} {noun}")
    # longest-key match
    best = None
    for k, uk in UK_NOUN.items():
        if k in low and (best is None or len(k) > len(best)):
            best = k
    if best:
        noun = UK_NOUN[best]
    else:
        noun = n
    return agree_side(side, noun)


def agree_side(side: str, noun: str) -> str:
    """Ліва/Права agree with the head noun."""
    if not side:
        return noun
    head = noun.split()[-1]
    if head in {"надколінок", "хребець", "атлант", "куприк", "леміш", "відросток"}:
        side = "Лівий " if side.startswith("Ліва") else "Правий "
    elif head in {"ребро"}:
        side = "Ліве " if side.startswith("Ліва") else "Праве "
    return f"{side}{noun}".strip()


def latin_name(english: str) -> str:
    # Keep the FMA English; it is already the usual Latin/English lemma.
    return english


def cluster_decimate(verts, faces, cell):
    """Vertex-cluster decimation on a single mesh. `cell` in the same units as verts."""
    if len(verts) <= 200 or cell <= 0:
        return verts, faces
    keys = np.floor(verts / cell).astype(np.int64)
    # hash
    acc = {}
    cnt = {}
    for i, k in enumerate(map(tuple, keys)):
        if k not in acc:
            acc[k] = verts[i].copy()
            cnt[k] = 1
        else:
            acc[k] += verts[i]
            cnt[k] += 1
    new_ids = {}
    new_v = []
    for k, s in acc.items():
        new_ids[k] = len(new_v)
        new_v.append(s / cnt[k])
    new_v = np.asarray(new_v)
    new_f = []
    seen = set()
    for a, b, c in faces:
        ia, ib, ic = new_ids[tuple(keys[a])], new_ids[tuple(keys[b])], new_ids[tuple(keys[c])]
        if ia == ib or ib == ic or ia == ic:
            continue
        t = tuple(sorted((ia, ib, ic)))
        if t in seen:
            continue
        seen.add(t)
        new_f.append((ia, ib, ic))
    return new_v, np.asarray(new_f, dtype=np.int32) if new_f else np.zeros((0, 3), dtype=np.int32)


def compute_normals(verts, faces):
    nrm = np.zeros_like(verts)
    for a, b, c in faces:
        n = np.cross(verts[b] - verts[a], verts[c] - verts[a])
        nrm[a] += n; nrm[b] += n; nrm[c] += n
    lens = np.linalg.norm(nrm, axis=1, keepdims=True)
    lens[lens < 1e-12] = 1
    nrm = nrm / lens
    # outward vs centroid
    c = verts.mean(axis=0)
    flip = np.sum(nrm * (verts - c), axis=1) < 0
    # per-mesh flip of vertex normals is OK for separate bones
    nrm[flip] *= -1
    return nrm


def load_obj_bytes(data: bytes):
    vs, fs = [], []
    for line in data.decode("latin1").splitlines():
        if line.startswith("v "):
            vs.append(tuple(map(float, line.split()[1:4])))
        elif line.startswith("f "):
            ids = [int(t.split("/")[0]) - 1 for t in line.split()[1:]]
            if len(ids) == 3:
                fs.append(tuple(ids))
            elif len(ids) == 4:
                fs.append((ids[0], ids[1], ids[2]))
                fs.append((ids[0], ids[2], ids[3]))
    return np.asarray(vs, dtype=np.float64), np.asarray(fs, dtype=np.int32) if fs else np.zeros((0, 3), dtype=np.int32)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--zip", type=Path, default=Path("/tmp/bp3d/isa_BP3D_4.0_obj_99.zip"))
    ap.add_argument("--parts", type=Path, default=Path("/tmp/bp3d/isa_parts_list_e.txt"))
    ap.add_argument("--elements", type=Path, default=Path("/tmp/bp3d/isa_element_parts.txt"))
    ap.add_argument("--inclusion", type=Path, default=Path("/tmp/bp3d/isa_inclusion_relation_list.txt"))
    ap.add_argument("--out", type=Path, default=Path("/workspace/model-o/public/bones/skeleton.bin"))
    ap.add_argument("--cell", type=float, default=0.0035, help="decimation cell in metres after scale")
    ap.add_argument(
        "--skin",
        type=Path,
        default=Path(__file__).resolve().parents[1] / "public/skin/female-ansur.bin",
        help="MakeHuman skin (MHS1), used to seat bones behind cited soft-tissue margins",
    )
    args = ap.parse_args()

    parts = {}
    for line in args.parts.read_text().splitlines()[1:]:
        cols = line.split("\t")
        if len(cols) >= 3:
            parts[cols[0]] = cols[2]
    children = defaultdict(list)
    for line in args.inclusion.read_text().splitlines()[1:]:
        cols = line.split("\t")
        if len(cols) >= 4:
            children[cols[0]].append(cols[2])

    def descendants(root):
        out = set()
        stack = [root]
        while stack:
            n = stack.pop()
            if n in out:
                continue
            out.add(n)
            stack.extend(children.get(n, []))
        return out

    bone_set = descendants("FMA5018")
    # Sternum parts are bones but are missing from the FMA5018 IS-A walk in
    # this release of the inclusion table. Add them explicitly (FMA7486–7488).
    EXTRA_BONES = {
        "FMA7486": "manubrium",
        "FMA7487": "body of sternum",
        "FMA7488": "xiphoid process",
    }
    bone_set |= set(EXTRA_BONES)
    elem = defaultdict(list)
    for line in args.elements.read_text().splitlines()[1:]:
        cols = line.split("\t")
        if len(cols) >= 3:
            elem[cols[0]].append(cols[2])

    # Depth in the IS-A tree (from FMA5018). Extra seeds get a synthetic depth.
    depth = {"FMA5018": 0}
    stack = ["FMA5018"]
    while stack:
        n = stack.pop()
        for c in children.get(n, []):
            d = depth[n] + 1
            if c not in depth or d > depth[c]:
                depth[c] = d
                stack.append(c)
    for fma in EXTRA_BONES:
        depth[fma] = max(depth.get(fma, 0), 3)

    GENERIC_NAMES = {
        "organ with cavitated organ parts", "material anatomical entity",
        "physical anatomical entity", "anatomical structure", "anatomical entity",
        "cavitated organ", "bone organ", "irregular bone", "pneumatized bone",
        "sesamoid bone", "tarsal bone", "proximal carpal bone", "distal carpal bone",
        "carpal bone", "flat bone", "long bone", "short bone", "accessory bone",
        "sesamoid bone of foot", "vertebra",
    }
    fj_cands = defaultdict(list)
    for fma in bone_set:
        name = parts.get(fma, EXTRA_BONES.get(fma, fma))
        for fj in elem.get(fma, []):
            fj_cands[fj].append((depth.get(fma, 0), name, fma))

    fj_name = {}
    for fj, cands in fj_cands.items():
        specific = [c for c in cands if c[1].lower() not in GENERIC_NAMES]
        pool = specific or cands
        # Deepest concept; prefer a shorter leaf name at the same depth.
        best = max(pool, key=lambda t: (t[0], -len(t[1])))
        fj_name[fj] = (best[2], best[1])
    print(f"unique bone meshes: {len(fj_name)}")

    # First pass: load and find AABB in source mm
    raw = {}
    mins = np.array([1e9, 1e9, 1e9])
    maxs = np.array([-1e9, -1e9, -1e9])
    with zipfile.ZipFile(args.zip) as zf:
        for fj, (fma, name) in fj_name.items():
            try:
                data = zf.read(f"isa_BP3D_4.0_obj_99/{fj}.obj")
            except KeyError:
                print("missing", fj, name)
                continue
            v, f = load_obj_bytes(data)
            if len(v) == 0:
                continue
            raw[fj] = (fma, name, v, f)
            mins = np.minimum(mins, v.min(0))
            maxs = np.maximum(maxs, v.max(0))
    source_stature_mm = float(maxs[2] - mins[2])
    print(f"source AABB mm {mins} .. {maxs}")
    print(f"source crown-to-toe (mesh z-extent): {source_stature_mm:.2f} mm")
    # scale so z-extent becomes ANSUR_STATURE metres
    s = ANSUR_STATURE / (source_stature_mm / 1000.0)
    print(f"uniform scale {s:.6f}  (ANSUR {ANSUR_STATURE} m / source {source_stature_mm/1000:.4f} m)")

    def xform(v):
        out = np.empty_like(v)
        out[:, 0] = v[:, 0] * s / 1000.0
        out[:, 1] = (v[:, 2] - mins[2]) * s / 1000.0
        out[:, 2] = -v[:, 1] * s / 1000.0
        return out

    # Convert every mesh first, then apply the published female regional fit
    # (breadths + articular ends on the MANN-K joints) before decimation.
    scaled = {}
    for fj, (fma, name, v, fcs) in raw.items():
        scaled[fj] = (fma, name, xform(v), fcs)
    fit_log = regional_female_fit(scaled)
    print("regional female fit:")
    for k, val in fit_log.items():
        if k == "skin_fit":
            continue
        print(f"  {k}: {val}")
    skin_queries = None
    skin_regions = None
    skin_verts = None
    if args.skin.exists():
        sv, sf, sn, prim = load_mhs1(args.skin)
        skin_verts = sv
        skin_queries, skin_regions = build_skin_queries(sv, sf, sn, prim)
        fit_inside_skin(scaled, sv, sf, fit_log, skin_normals=sn,
                        skin_primary=prim, queries=skin_queries, regions=skin_regions)
        print("skin fit (cited soft-tissue margins):")
        for name, rec in sorted(fit_log.get("skin_fit", {}).items()):
            if rec.get("clamped") or rec.get("scale", 1) < 0.999:
                print(f"  {name}: {rec}")
        print("  margins mm:", {k: round(v, 2) for k, v in fit_log.get("soft_tissue_margins_mm", {}).items()})
    else:
        print(f"warning: skin {args.skin} not found; bones will not be seated inside the skin")
    raw = scaled

    all_v = []
    all_i = []
    catalog = []
    v_off = 0
    i_off = 0
    joint_counts = defaultdict(int)
    for fj, (fma, name, v, fcs) in sorted(raw.items(), key=lambda kv: kv[1][1]):
        v, fcs = cluster_decimate(v, fcs, args.cell)
        if len(v) < 3 or len(fcs) < 1:
            continue
        # Decimation can place a cell centre just outside the skin.
        # Region-aware 4 mm safety pull; long-bone ends stay frozen.
        if skin_queries is not None:
            v, _, _ = safety_clamp_after_decimate(v, name, skin_verts, skin_queries, regions=skin_regions)
        joint = assign_joint(name)
        joint_counts[joint] += 1
        all_v.append(v)
        all_i.append(fcs + v_off)
        catalog.append({
            "fma": fma,
            "fj": fj,
            "english": name,
            "latin": latin_name(name),
            "uk": uk_name(name),
            "joint": joint,
            "jointIndex": SKIN_BONES.index(joint),
            "v0": v_off,
            "verts": int(len(v)),
            "i0": i_off,
            "indices": int(len(fcs) * 3),
        })
        v_off += len(v)
        i_off += len(fcs) * 3

    V = np.vstack(all_v)
    I = np.concatenate(all_i).reshape(-1)
    print(f"packed {len(catalog)} bones, {len(V)} verts, {len(I)//3} tris")
    print("per joint:", dict(joint_counts))
    print(f"fitted y {V[:,1].min():.4f} .. {V[:,1].max():.4f} (stature {V[:,1].max()-V[:,1].min():.4f})")

    # Binary: BPS1 + counts + floats. Indices uint32.
    # Indices are uint16 and local to each bone (runtime adds catalog.v0).
    # Every baked mesh is well under 65535 vertices after decimation.
    local_i = []
    for bone in catalog:
        sl = I[bone["i0"] : bone["i0"] + bone["indices"]] - bone["v0"]
        if sl.min() < 0 or sl.max() > 65534:
            raise SystemExit(f"index overflow in {bone['english']}: {sl.min()}..{sl.max()}")
        local_i.append(sl.astype("<u2"))
    I16 = np.concatenate(local_i)

    header = struct.pack(
        "<4sIIIfffff",
        b"BPS1",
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
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_bytes(buf)
    b64 = Path(str(args.out) + ".b64")
    payload = base64.b64encode(bytes(buf)).decode("ascii")
    wrapped = "\n".join(payload[i : i + 76] for i in range(0, len(payload), 76))
    b64.write_text(wrapped + "\n")
    meta = {
        "source": "BodyParts3D 4.0, 99% reduced IS-A meshes, then grid-decimated",
        "license": "CC-BY-4.0",
        "attribution": "BodyParts3D, © The Database Center for Life Science licensed under CC Attribution 4.0 International",
        "license_note": "LICENSES/BODYPARTS3D.md",
        "source_url": "https://dbarchive.biosciencedbc.jp/data/bodyparts3d/LATEST/isa_BP3D_4.0_obj_99.zip",
        "license_url": "https://dbarchive.biosciencedbc.jp/en/bodyparts3d/lic.html",
        "reference": "male TARO MRI-based adult skeleton, uniformly scaled to ANSUR II female mean stature",
        "source_stature_m": source_stature_mm / 1000.0,
        "ansur_stature_m": ANSUR_STATURE,
        "scale": s,
        "verts": int(len(V)),
        "tris": int(len(I) // 3),
        "bones": len(catalog),
        "index_format": "uint16-local",
        "normals": "computed-at-load",
        "bytes": len(buf),
        "bbox": {"miny": float(V[:, 1].min()), "maxy": float(V[:, 1].max())},
        "catalog": catalog,
        "joints": SKIN_BONES,
        "regional_fit": fit_log,
    }
    args.out.with_suffix(".meta.json").write_text(json.dumps(meta, ensure_ascii=False, indent=2) + "\n")
    print(f"wrote {args.out} ({len(buf)} bytes) and {b64} ({b64.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
