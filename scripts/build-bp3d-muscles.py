#!/usr/bin/env python3
"""Fit BodyParts3D (CC BY 4.0) skeletal-muscle meshes to the MANN-K figure.

Source: BodyParts3D / Anatomography version 4.0, 99% polygon-reduced IS-A
set, Database Center for Life Science (DBCLS). License: CC BY 4.0.
Required attribution: "BodyParts3D, © The Database Center for Life Science
licensed under CC Attribution 4.0 International".
https://dbarchive.biosciencedbc.jp/en/bodyparts3d/lic.html

The reference is an adult male (TARO MRI). Muscles are placed with the
same crown-to-toe scale as the skeleton (mesh Z-extent → ANSUR II female
mean stature 1628.43 mm, Gordon et al. 2014) and then follow the regional
female bone fit by a *rigid* seat: a displacement field is sampled from
the pre/post bone verts, but each muscle is aligned to those targets with
a single rotation+translation so the official shape is not crumpled.
No new measurements are invented for that warp.

Where a published female architecture value already exists in
src/model/limb-muscles.ts it is applied after the warp, only when the
mesh supports it:

- Charles 2019 (MRI+DTI, women n=5, 23–35 y, right limb): belly length
  along the muscle's principal axis.
- Vidt 2012 (MRI, women n=8, mean age 74.4 y, stature 161.9 cm): closed
  muscle volume, isotropic about the centroid, when s³ predicts the
  change and the ratio is plausible.

Ward 2009 PCSA is mixed-sex and is not used as a morph (physiological
PCSA is not the mesh cross-section). Muscles that still sit outside the
MakeHuman skin are fitted with a shape-preserving step (rigid offset,
then uniform shrink, then a smooth Laplacian on leftover verts). Per-vertex
clamping is not used — if a muscle cannot fit without crushing, leftover
poke is recorded and the source shape is kept.

The 4.0 99% IS-A set omits several trunk, back, facial and mastication
muscles. Official BodyParts3D 3.0 99% meshes (same database, currently
licensed CC BY 4.0 — LSDB notice 26 November 2026) are used only for
those documented gaps. 3.0 vertices are rigidly aligned (Kabsch +
uniform scale on shared bone centroids) into 4.0 TARO millimetre space,
then a residual inverse-distance field, then the same 4.0 crown-to-toe
scale and regional female/skin-seated displacement field as the 4.0
muscles. Platysma and the calcaneal tendon already exist in 4.0 and are
not taken from 3.0. Nothing is invented for a structure that has no
source mesh.
"""
from __future__ import annotations

import argparse
import base64
import gzip
import importlib.util
import json
import re
import struct
import sys
import zipfile
from collections import defaultdict
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(Path(__file__).resolve().parent))
from bp3d_regional_fit import (
    fit as regional_female_fit,
    fit_inside_skin,
    load_mhs1,
    build_skin_queries,
    _SkinQuery,
    _clamp_to_skin,
    _cap_anterior_z,
    _local_front_z,
)

spec = importlib.util.spec_from_file_location(
    "bp3d_bones_build", Path(__file__).resolve().parent / "build-bp3d-bones.py"
)
bones_mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(bones_mod)

B64_PART_LIMIT = 4_000_000  # push_files JSON over ~5.3 MB is HTTP 413; 4.28 MB parts succeeded


def write_gzip_b64(path: Path, gz: bytes) -> list:
    """Write gzip+Base64 as one sidecar, or as .partNN files if it would exceed B64_PART_LIMIT."""
    payload = base64.b64encode(gz).decode("ascii")
    wrapped = "\n".join(payload[i : i + 76] for i in range(0, len(payload), 76)) + "\n"
    for stale in path.parent.glob(path.name + ".part*"):
        stale.unlink()
    written = []
    manifest = path.with_name(path.name + ".manifest")
    if len(wrapped) <= B64_PART_LIMIT:
        if manifest.exists():
            manifest.unlink()
        path.write_text(wrapped)
        return [path]
    if path.exists():
        path.unlink()
    i = 0
    n = 1
    while i < len(wrapped):
        chunk = wrapped[i : i + B64_PART_LIMIT]
        if i + B64_PART_LIMIT < len(wrapped):
            nl = chunk.rfind("\n")
            if nl > 0:
                chunk = chunk[: nl + 1]
        part = path.with_name(f"{path.name}.part{n:02d}")
        part.write_text(chunk)
        written.append(part)
        i += len(chunk)
        n += 1
    manifest.write_text(json.dumps({"parts": len(written)}) + "\n")
    return written



ANSUR_STATURE = 1.62843
SKIN_BONES = bones_mod.SKIN_BONES
cluster_decimate = bones_mod.cluster_decimate

from shape_preserving import (
    shape_preserving_skin_fit,
    kabsch_rigid,
    kabsch_similarity,
    cluster_decimate_oriented,
    reduce_for_sidecar,
    mesh_quality,
    kabsch_align_clouds,
    render_mesh_png,
    MARGIN_M,
)
load_obj_bytes = bones_mod.load_obj_bytes

# Female volumes (ml) from Vidt 2012, already catalogued in limb-muscles.ts.
VIDT_VOLUME_ML = {
    "deltoid": 243.2,
    "infraspinatus": 80.7,
    "subscapularis": 77.8,
    "supraspinatus": 29.5,
    "teres_minor": 18.1,
    "teres_major": 26.8,
    "pectoralis_major": 129.5,
    "coracobrachialis": 11.2,
    "biceps_brachii": 97.9,
    "brachialis": 78.9,
    "brachioradialis": 26.1,
    "triceps_brachii": 222.4,
    "anconeus": 4.7,
    "supinator": 14.0,
    "pronator_teres": 20.4,
    "pronator_quadratus": 4.3,
    "flexor_carpi_radialis": 34.1,
    "flexor_carpi_ulnaris": 27.8,
}

# Female belly lengths (m) from Charles 2019, limb-muscles.ts (mm / 1000).
CHARLES_LENGTH_M = {
    "adductor_magnus": 0.304,
    "adductor_longus": 0.204,
    "adductor_brevis": 0.153,
    "gracilis": 0.327,
    "semimembranosus": 0.249,
    "semitendinosus": 0.312,
    "biceps_femoris_lh": 0.255,
    "biceps_femoris_sh": 0.260,
    "popliteus": 0.092,
    "sartorius": 0.465,
    "rectus_femoris": 0.298,
    "vastus_lateralis": 0.326,
    "vastus_medialis": 0.327,
    "vastus_intermedius": 0.340,
    "tibialis_anterior": 0.268,
    "extensor_digitorum_longus": 0.329,
    "extensor_hallucis_longus": 0.230,
    "gastrocnemius_medial": 0.240,
    "gastrocnemius_lateral": 0.225,
    "soleus": 0.331,
}

# Catalog stem (no side) used for limb-muscles.ts / activation mapping.
CATALOG_STEM = {
    "flexor_carpi_radialis": "fcr",
    "flexor_carpi_ulnaris": "fcu",
    "fibularis_longus": "peroneus_longus",
    "fibularis_brevis": "peroneus_brevis",
    "psoas_major": "psoas",
    "infraspinatus": "infraspinatus",
}

GENERIC = {
    "muscle organ", "zone of muscle organ", "head of muscle organ",
    "head of organ", "organ zone", "organ region", "cardinal organ part",
    "anatomical structure", "material anatomical entity",
    "physical anatomical entity", "anatomical entity",
    "muscle of trunk", "muscle of abdomen", "muscle of anterior abdominal wall",
    "muscle of thorax", "muscle of head", "muscle of face", "muscle of neck",
    "muscle of upper limb", "muscle of lower limb", "muscle of free upper limb",
    "muscle of free lower limb", "muscle of thigh", "muscle of leg",
    "muscle of arm", "muscle of forearm", "muscle of hand", "muscle of foot",
    "muscle of shoulder", "muscle of pectoral girdle", "muscle of pelvic girdle",
    "muscle of pelvis", "extra-ocular muscle", "extrinsic muscle of tongue",
    "infrahyoid muscle", "suprahyoid muscle", "intrinsic muscle of larynx",
    "constrictor muscle of pharynx", "zone of deltoid", "zone of trapezius",
    "zone of pectoralis major", "zone of quadriceps femoris",
    "head of biceps femoris", "head of gastrocnemius", "head of muscle organ",
    "deep extrinsic muscle of shoulder", "intrinsic muscle of shoulder",
    "muscle of anterior compartment of thigh", "muscle of posterior compartment of thigh",
    "muscle of medial compartment of thigh", "muscle of anterior compartment of leg",
    "muscle of lateral compartment of leg", "muscle of posterior compartment of leg",
    "muscle of anterior compartment of arm", "muscle of posterior compartment of arm",
    "muscle of anterior compartment of forearm", "muscle of posterior compartment of forearm",
    "superficial muscle of anterior compartment of forearm",
    "deep muscle of anterior compartment of forearm",
    "superficial muscle of posterior compartment of forearm",
    "deep muscle of posterior compartment of forearm",
    "intrinsic muscle of hand", "perineal muscle", "superficial perineal muscle",
    "scalene muscle", "pectoral muscle", "intercostal muscle",
    "postvertebral muscle", "prevertebral muscle", "rotator muscle",
}

SKIP_NAME = (
    "papillary", "artery", "vein", "ligament", "raphe", "taenia", "hair",
    "check ligament",
)

KEEP_HEADS = ("biceps femoris", "gastrocnemius")

HEAD_PREFIXES = (
    "long head of ", "short head of ", "medial head of ", "lateral head of ",
    "humeral head of ", "ulnar head of ",
    "clavicular part of ", "acromial part of ", "spinal part of ",
    "sternocostal part of ", "abdominal part of ",
    "ascending part of ", "transverse part of ", "descending part of ",
    "oblique head of ", "transverse head of ",
    "superficial part of ", "deep part of ",
    "orbital part of ", "palpebral part of ",
    "upper head of ", "lower head of ",
)

UK = {
    "adductor magnus": "привідний великий",
    "adductor longus": "привідний довгий",
    "adductor brevis": "привідний короткий",
    "adductor minimus": "привідний найменший",
    "gracilis": "ніжний",
    "semimembranosus": "напівперетинчастий",
    "semitendinosus": "напівсухожилковий",
    "biceps femoris lh": "двоголовий стегна, довга головка",
    "biceps femoris sh": "двоголовий стегна, коротка головка",
    "popliteus": "підколінний",
    "sartorius": "кравецький",
    "rectus femoris": "прямий стегна",
    "vastus lateralis": "широкий бічний",
    "vastus medialis": "широкий присередній",
    "vastus intermedius": "широкий проміжний",
    "tibialis anterior": "передній великогомілковий",
    "tibialis posterior": "задній великогомілковий",
    "extensor digitorum longus": "довгий розгинач пальців",
    "extensor hallucis longus": "довгий розгинач великого пальця",
    "gastrocnemius medial": "литковий присередній",
    "gastrocnemius lateral": "литковий бічний",
    "soleus": "камбалоподібний",
    "plantaris": "підошовний",
    "psoas major": "великий поперековий",
    "iliacus": "клубовий",
    "gluteus maximus": "великий сідничний",
    "gluteus medius": "середній сідничний",
    "gluteus minimus": "малий сідничний",
    "tensor fasciae latae": "натягач широкої фасції",
    "fibularis longus": "довгий малогомілковий",
    "fibularis brevis": "короткий малогомілковий",
    "fibularis tertius": "третій малогомілковий",
    "flexor hallucis longus": "довгий згинач великого пальця",
    "flexor digitorum longus": "довгий згинач пальців",
    "deltoid": "дельтоподібний",
    "infraspinatus": "підостьовий",
    "subscapularis": "підлопатковий",
    "supraspinatus": "надостьовий",
    "teres minor": "малий круглий",
    "teres major": "великий круглий",
    "pectoralis major": "великий грудний",
    "pectoralis minor": "малий грудний",
    "coracobrachialis": "дзьобо-плечовий",
    "biceps brachii": "двоголовий плеча",
    "brachialis": "плечовий",
    "brachioradialis": "плечопроменевий",
    "triceps brachii": "триголовий плеча",
    "anconeus": "ліктьовий",
    "supinator": "супінатор",
    "pronator teres": "круглий пронатор",
    "pronator quadratus": "квадратний пронатор",
    "flexor carpi radialis": "променевий згинач зап'ястка",
    "flexor carpi ulnaris": "ліктьовий згинач зап'ястка",
    "palmaris longus": "довгий долонний",
    "flexor digitorum superficialis": "поверхневий згинач пальців",
    "flexor digitorum profundus": "глибокий згинач пальців",
    "flexor pollicis longus": "довгий згинач великого пальця кисті",
    "extensor carpi radialis longus": "довгий променевий розгинач зап'ястка",
    "extensor carpi radialis brevis": "короткий променевий розгинач зап'ястка",
    "extensor carpi ulnaris": "ліктьовий розгинач зап'ястка",
    "extensor digitorum": "розгинач пальців",
    "extensor digiti minimi": "розгинач мізинця",
    "extensor indicis": "розгинач вказівного пальця",
    "extensor pollicis longus": "довгий розгинач великого пальця кисті",
    "extensor pollicis brevis": "короткий розгинач великого пальця кисті",
    "abductor pollicis longus": "довгий відвідний великого пальця",
    "abductor pollicis brevis": "короткий відвідний великого пальця",
    "flexor pollicis brevis": "короткий згинач великого пальця кисті",
    "latissimus dorsi": "найширший м'яз спини",
    "rectus abdominis": "прямий живота",
    "transversus abdominis": "поперечний живота",
    "internal oblique": "внутрішній косий живота",
    "quadratus lumborum": "квадратний попереку",
    "multifidus": "багатороздільний",
    "masseter": "жувальний",
    "temporalis": "скроневий",
    "medial pterygoid": "присередній крилоподібний",
    "lateral pterygoid": "бічний крилоподібний",
    "orbicularis oculi": "коловий ока",
    "orbicularis oris": "коловий рота",
    "zygomaticus major": "великий виличний",
    "zygomaticus minor": "малий виличний",
    "buccinator": "щічний",
    "frontalis": "лобовий",
    "mentalis": "підборідний",
    "risorius": "сміховий",
    "procerus": "гордіїв",
    "nasalis": "носовий",
    "corrugator supercilii": "зморщувач брови",
    "occipitofrontalis": "потилично-лобовий",
    "epicranius": "надчерепний",
    "occipitalis": "потиличний",
    "levator labii superioris": "підіймач верхньої губи",
    "levator labii superioris alaeque nasi": "підіймач верхньої губи й крила носа",
    "depressor labii inferioris": "опускач нижньої губи",
    "levator anguli oris": "підіймач кута рота",
    "depressor anguli oris": "опускач кута рота",
    "depressor septi nasi": "опускач носової перегородки",
    "calcaneal tendon": "п'ятковий сухожилок",
    "opponens pollicis": "протиставний великого пальця",
    "trapezius": "трапецієподібний",
    "levator scapulae": "підіймач лопатки",
    "rhomboid major": "великий ромбоподібний",
    "rhomboid minor": "малий ромбоподібний",
    "serratus anterior": "передній зубчастий",
    "serratus posterior superior": "задній верхній зубчастий",
    "serratus posterior inferior": "задній нижній зубчастий",
    "subclavius": "підключичний",
    "external oblique": "зовнішній косий",
    "diaphragm": "діафрагма",
    "external intercostal": "зовнішній міжребровий",
    "internal intercostal": "внутрішній міжребровий",
    "innermost intercostal": "найвнутрішніший міжребровий",
    "transversus thoracis": "поперечний грудний",
    "sternocleidomastoid": "груднинно-ключично-соскоподібний",
    "platysma": "підшкірний шиї",
    "scalenus anterior": "передній драбинчастий",
    "scalenus medius": "середній драбинчастий",
    "scalenus posterior": "задній драбинчастий",
    "iliocostalis lumborum": "клубово-реберний попереку",
    "iliocostalis thoracis": "клубово-реберний грудей",
    "iliocostalis cervicis": "клубово-реберний шиї",
    "longissimus thoracis": "найдовший грудей",
    "longissimus cervicis": "найдовший шиї",
    "longissimus capitis": "найдовший голови",
    "spinalis thoracis": "остьовий грудей",
    "semispinalis thoracis": "напівостьовий грудей",
    "semispinalis cervicis": "напівостьовий шиї",
    "semispinalis capitis": "напівостьовий голови",
    "splenius capitis": "ремінний голови",
    "splenius cervicis": "ремінний шиї",
    "piriformis": "грушоподібний",
    "obturator internus": "внутрішній затульний",
    "obturator externus": "зовнішній затульний",
    "gemellus superior": "верхній близнюковий",
    "gemellus inferior": "нижній близнюковий",
    "quadratus femoris": "квадратний стегна",
    "pectineus": "гребінний",
    "coccygeus": "куприковий",
    "external anal sphincter": "зовнішній стискач відхідника",
    "extraocular": "зовнішні м'язи ока",
    "lumbricals of foot": "червоподібні стопи",
    "plantar interossei of foot": "підошовні міжкісткові",
    "abductor hallucis": "відвідний великого пальця стопи",
    "abductor digiti minimi of foot": "відвідний мізинця стопи",
    "flexor digitorum brevis": "короткий згинач пальців стопи",
    "flexor digiti minimi brevis of foot": "короткий згинач мізинця стопи",
    "extensor hallucis brevis": "короткий розгинач великого пальця стопи",
    "flexor accessorius": "квадратний підошви",
    "abductor digiti minimi of hand": "відвідний мізинця кисті",
    "flexor digiti minimi brevis of hand": "короткий згинач мізинця кисті",
    "opponens digiti minimi of hand": "протиставний мізинця кисті",
    "opponens digiti minimi of foot": "протиставний мізинця стопи",
}


def slug(stem: str) -> str:
    s = stem.lower().strip()
    s = s.replace("fibre", "fiber")
    # keep special catalog ids for heads we do not merge
    s = s.replace("biceps femoris, long head", "biceps femoris lh")
    s = s.replace("biceps femoris, short head", "biceps femoris sh")
    s = s.replace("gastrocnemius, medial head", "gastrocnemius medial")
    s = s.replace("gastrocnemius, lateral head", "gastrocnemius lateral")
    s = re.sub(r"[^a-z0-9]+", "_", s).strip("_")
    return s


def stem_from_name(name: str, fj: str) -> tuple[str, str | None]:
    """Return (display stem, side 'l'/'r'/None)."""
    n = name.lower().strip()
    if n.endswith(" muscle"):
        n = n[: -len(" muscle")]
    side = None
    m = re.match(r"^(left|right)\s+(.*)$", n)
    if m:
        side = "l" if m.group(1) == "left" else "r"
        n = m.group(2)
    else:
        m = re.search(r"\sof\s+(left|right)\s+", n)
        if m:
            side = "l" if m.group(1) == "left" else "r"
            n = n.replace(f" of {m.group(1)} ", " of ")
    if side is None and fj.endswith("M"):
        side = "l"
    # keep femoris / gastroc heads as distinct stems
    if "biceps femoris" in n:
        if "long head" in n:
            return "biceps femoris lh", side
        if "short head" in n:
            return "biceps femoris sh", side
    if "gastrocnemius" in n:
        if "medial head" in n:
            return "gastrocnemius medial", side
        if "lateral head" in n:
            return "gastrocnemius lateral", side
    for p in HEAD_PREFIXES:
        if n.startswith(p):
            n = n[len(p):]
            break
    if re.search(r"(first|second|third|fourth) lumbrical of .*foot|lumbrical of .*foot", n):
        n = "lumbricals of foot"
    if "plantar interosseous" in n:
        n = "plantar interossei of foot"
    if re.search(r"(inferior|superior|medial|lateral) rectus|(inferior|superior) oblique|levator palpebrae", n):
        n = "extraocular"
    if n in ("external intercostal", "internal intercostal", "innermost intercostal"):
        pass
    return n, side


def latin_of(stem: str) -> str:
    s = stem
    special = {
        "biceps femoris lh": "musculus biceps femoris, caput longum",
        "biceps femoris sh": "musculus biceps femoris, caput breve",
        "gastrocnemius medial": "musculus gastrocnemius, caput mediale",
        "gastrocnemius lateral": "musculus gastrocnemius, caput laterale",
        "extraocular": "musculi extraoculares",
        "lumbricals of foot": "musculi lumbricales pedis",
        "plantar interossei of foot": "musculi interossei plantares",
        "diaphragm": "diaphragma",
        "external anal sphincter": "musculus sphincter ani externus",
        "tensor fasciae latae": "musculus tensor fasciae latae",
        "flexor accessorius": "musculus quadratus plantae",
        "calcaneal tendon": "tendo calcaneus",
        "latissimus dorsi": "musculus latissimus dorsi",
        "rectus abdominis": "musculus rectus abdominis",
        "transversus abdominis": "musculus transversus abdominis",
        "internal oblique": "musculus obliquus internus abdominis",
        "quadratus lumborum": "musculus quadratus lumborum",
        "multifidus": "musculus multifidus",
    }
    if s in special:
        return special[s]
    return "musculus " + s


def uk_of(stem: str, side: str | None) -> str:
    base = UK.get(stem, stem)
    if side == "l":
        return "лівий " + base
    if side == "r":
        return "правий " + base
    return base



def geometric_side(verts, deadband_m=0.020) -> str | None:
    """Person's left is +X in MANN-K / Three.js.

    Returns 'l' or 'r' when the centroid is clearly off the midline,
    otherwise None (do not override a label on a near-midline mesh).
    The 20 mm deadband is an engineering threshold, not a published margin.
    """
    if verts is None or len(verts) == 0:
        return None
    cen_x = float(verts[:, 0].mean())
    if abs(cen_x) < deadband_m:
        return None
    return "l" if cen_x > 0 else "r"


def reassign_sides_from_geometry(groups: dict) -> list[str]:
    """Flip left/right labels when the mesh clearly sits on the other side.

    BodyParts3D 4.0 names FJ1469 'left flexor pollicis brevis' and FJ1469M
    'right …', which is the opposite of both the usual *M = left file
    convention and of the packed geometry. We trust the mesh.
    """
    flips = []
    remaps = []
    for oid, g in list(groups.items()):
        side = g.get("side")
        if side not in ("l", "r") or not g["verts"]:
            continue
        v = g["verts"][0] if len(g["verts"]) == 1 else np.vstack(g["verts"])
        geom = geometric_side(v)
        if geom and geom != side:
            new_oid = f"{slug(g['stem'])}_{geom}"
            remaps.append((oid, new_oid, geom))
            flips.append(f"{oid} -> {new_oid}")
    if not remaps:
        return flips
    extracted = {}
    for oid, new_oid, geom in remaps:
        g = groups.pop(oid)
        g["side"] = geom
        g["id"] = new_oid
        extracted[oid] = (new_oid, g)
    for oid, (new_oid, g) in extracted.items():
        if new_oid in groups:
            raise SystemExit(f"laterality reassign collision: {oid} -> {new_oid}")
        groups[new_oid] = g
    return flips


def assign_muscle_joint(stem: str, side: str | None) -> str:
    """Parent a packed muscle to the nearest MANN-K skin joint.

    More specific names (foot/hand intrinsics, laryngeal 'oblique') are
    matched before generic tokens such as 'adductor' or 'oblique'.
    """
    n = stem.lower().replace("_", " ").replace("-", " ")
    S = (side or "").upper()

    def lr(left: str, right: str, mid: str = "thoracic") -> str:
        if S == "L":
            return left
        if S == "R":
            return right
        return mid

    # Foot intrinsics — before the generic thigh 'adductor'.
    if "longus" not in n and any(k in n for k in (
        "of foot", "abductor hallucis", "adductor hallucis",
        "flexor hallucis brevis", "extensor hallucis brevis",
        "flexor digitorum brevis", "flexor accessorius",
        "quadratus plantae", "plantar inter",
        "dorsal interossei of foot", "dorsal interosseous of foot",
        "lumbricals of foot", "lumbrical of foot",
    )):
        return lr("ballL", "ballR", "pelvis")

    # Hand intrinsics — before the generic thigh 'adductor'.
    if "longus" not in n and "extensor" not in n and any(k in n for k in (
        "of hand", "adductor pollicis", "opponens pollicis",
        "abductor pollicis brevis", "flexor pollicis brevis",
        "palmar inter", "dorsal interossei of hand", "dorsal interosseous of hand",
        "lumbrical of hand", "lumbricals of hand",
    )):
        return lr("wristL", "wristR")

    if any(k in n for k in (
        "tibialis", "soleus", "gastrocnemius", "fibularis", "peroneus",
        "flexor hallucis longus", "flexor digitorum longus", "popliteus",
        "plantaris", "extensor digitorum longus", "extensor hallucis longus",
    )):
        return lr("kneeL", "kneeR", "lumbar")

    if any(k in n for k in (
        "vastus", "rectus femoris", "biceps femoris", "semimembranosus",
        "semitendinosus", "adductor", "sartorius", "gracilis",
        "tensor fasciae latae", "pectineus",
    )):
        return lr("hipL", "hipR", "pelvis")

    if "calcaneal tendon" in n or "achilles" in n:
        return lr("ankleL", "ankleR", "pelvis")
    if "latissimus" in n:
        return "thoracic"
    if any(k in n for k in (
        "rectus abdominis", "transversus abdominis", "internal oblique",
        "quadratus lumborum",
    )):
        return "lumbar"
    if "multifidus" in n:
        return "thoracic"
    if any(k in n for k in (
        "masseter", "temporalis", "pterygoid", "orbicularis", "zygomaticus",
        "buccinator", "frontalis", "occipitalis", "mentalis", "risorius",
        "procerus", "nasalis", "corrugator", "occipitofrontalis", "epicranius",
        "levator labii", "levator anguli", "depressor labii", "depressor anguli",
        "depressor septi",
    )):
        return "head"
    if any(k in n for k in (
        "gluteus", "piriformis", "obturator", "gemellus", "quadratus femoris",
        "iliacus", "coccygeus", "anal sphincter", "puborectalis",
        "pubococcygeus", "iliococcygeus",
    )):
        return "pelvis"
    if "psoas" in n:
        return "lumbar"

    # Laryngeal / hyoid / pharyngeal — before the generic 'oblique'.
    if any(k in n for k in (
        "sternocleidomastoid", "scalenus", "platysma", "hyoid", "thyroid",
        "omohyoid", "sternohyoid", "sternothyroid", "digastric", "mylohyoid",
        "stylohyoid", "longus capitis", "longus colli", "rectus capitis",
        "obliquus capitis", "pharyngeal", "crico", "arytenoid", "aryepiglottic",
        "vocalis", "thyro", "palato", "salpingo", "stylopharyngeus", "geniohyoid",
    )):
        return "neck"

    if any(k in n for k in ("oblique", "diaphragm", "intercostal", "transversus thoracis")):
        return "thoracic" if "oblique" not in n else "lumbar"

    if any(k in n for k in (
        "pectoralis", "serratus", "rhomboid", "trapezius", "levator scapulae",
        "subclavius", "iliocostalis", "longissimus", "spinalis", "semispinalis",
        "splenius", "interspinalis", "rotator", "transversus", "intertransvers",
    )):
        if "capitis" in n or "cervicis" in n or "cervical" in n or "splenius" in n:
            return "neck"
        return "thoracic"

    if any(k in n for k in (
        "extraocular", "genioglossus", "hyoglossus", "uvular",
        "levator veli", "tensor veli",
    )):
        return "head"

    if any(k in n for k in (
        "flexor carpi", "extensor carpi", "flexor digitorum superficialis",
        "flexor digitorum profundus", "flexor pollicis longus",
        "extensor digitorum", "extensor digiti", "extensor indicis",
        "extensor pollicis", "abductor pollicis longus", "pronator",
        "supinator", "brachioradialis", "anconeus", "palmaris longus",
    )):
        return lr("elbowL", "elbowR")

    if any(k in n for k in (
        "biceps brachii", "triceps brachii", "brachialis", "coracobrachialis",
        "deltoid", "infraspinatus", "supraspinatus", "subscapularis",
        "teres major", "teres minor",
    )):
        return lr("shoulderL", "shoulderR")
    return "thoracic"


def mesh_volume(v, f) -> float:
    if len(f) == 0:
        return 0.0
    a, b, c = v[f[:, 0]], v[f[:, 1]], v[f[:, 2]]
    return float(np.abs(np.einsum("ij,ij->i", a, np.cross(b, c)).sum()) / 6.0)


def principal_length(v):
    c = v.mean(0)
    x = v - c
    cov = (x.T @ x) / max(len(v), 1)
    w, vecs = np.linalg.eigh(cov)
    axis = vecs[:, int(np.argmax(w))]
    proj = x @ axis
    return float(proj.max() - proj.min()), c, axis


def load_tables(parts_p, inc_p, elem_p):
    parts = {}
    for line in parts_p.read_text().splitlines()[1:]:
        cols = line.split("\t")
        if len(cols) >= 3:
            parts[cols[0]] = cols[2]
    children = defaultdict(list)
    for line in inc_p.read_text().splitlines()[1:]:
        cols = line.split("\t")
        if len(cols) >= 3:
            children[cols[0]].append(cols[2])
    elem = defaultdict(list)
    for line in elem_p.read_text().splitlines()[1:]:
        cols = line.split("\t")
        if len(cols) >= 3:
            elem[cols[0]].append(cols[2])
    return parts, children, elem


def descendants(root, children):
    seen, stack = set(), [root]
    while stack:
        n = stack.pop()
        if n in seen:
            continue
        seen.add(n)
        stack.extend(children.get(n, ()))
    return seen


def collect_muscle_fjs(parts, children, elem):
    roots = ["FMA5022", "FMA10474", "FMA85453"]
    concepts = set()
    for r in roots:
        concepts |= descendants(r, children)
    # Also include any explicitly named muscle-like concept with a mesh.
    for fma, name in parts.items():
        nl = name.lower()
        if fma in concepts:
            continue
        if any(s in nl for s in (
            "biceps", "triceps", "deltoid", "gastrocnem", "vastus", "trapezius",
            "pectoralis", "rectus femoris", "pronator", "flexor carpi",
        )) and "artery" not in nl and "ligament" not in nl and "papillary" not in nl:
            concepts.add(fma)
    # Calcaneal (Achilles) tendon is a tendon, not a muscle-organ descendant,
    # but the 4.0 99% IS-A zip still ships FJ1405 / FJ1405M (FMA 51061 / 258847 / 264844).
    for fma in ("FMA51061", "FMA258847", "FMA264844"):
        if fma in parts or fma in elem:
            concepts.add(fma)
    fj_cands = defaultdict(list)
    depth = {}
    for root in roots:
        depth[root] = 0
        stack = [root]
        while stack:
            n = stack.pop()
            for c in children.get(n, ()):
                d = depth[n] + 1
                if c not in depth or d > depth[c]:
                    depth[c] = d
                    stack.append(c)
    for fma in concepts:
        name = parts.get(fma, fma)
        nl = name.lower()
        if any(s in nl for s in SKIP_NAME):
            continue
        for fj in elem.get(fma, ()):
            fj_cands[fj].append((depth.get(fma, 0), name, fma))
    chosen = {}
    for fj, cands in fj_cands.items():
        specific = [c for c in cands if c[1].lower() not in GENERIC]
        pool = specific or cands
        best = max(pool, key=lambda t: (t[0], "left" in t[1].lower() or "right" in t[1].lower(), -len(t[1])))
        chosen[fj] = (best[2], best[1])
    return chosen


def load_fitted_bones(zf, parts, children, elem, mins, s):
    """Same selection and regional fit as build-bp3d-bones.py, returning pre/post verts."""
    bone_set = descendants("FMA5018", children)
    EXTRA = {"FMA7486": "manubrium", "FMA7487": "body of sternum", "FMA7488": "xiphoid process"}
    bone_set |= set(EXTRA)
    depth = {"FMA5018": 0}
    stack = ["FMA5018"]
    while stack:
        n = stack.pop()
        for c in children.get(n, ()):
            d = depth[n] + 1
            if c not in depth or d > depth[c]:
                depth[c] = d
                stack.append(c)
    for fma in EXTRA:
        depth[fma] = max(depth.get(fma, 0), 3)
    fj_cands = defaultdict(list)
    for fma in bone_set:
        name = parts.get(fma, EXTRA.get(fma, fma))
        for fj in elem.get(fma, ()):
            fj_cands[fj].append((depth.get(fma, 0), name, fma))
    GENERIC_B = bones_mod.GENERIC_NAMES if hasattr(bones_mod, "GENERIC_NAMES") else set()
    # GENERIC_NAMES is a local in main(); copy the set from the source file text if needed
    GENERIC_B = {
        "organ with cavitated organ parts", "material anatomical entity",
        "physical anatomical entity", "anatomical structure", "anatomical entity",
        "cavitated organ", "bone organ", "irregular bone", "pneumatized bone",
        "sesamoid bone", "tarsal bone", "proximal carpal bone", "distal carpal bone",
        "carpal bone", "flat bone", "long bone", "short bone", "accessory bone",
        "sesamoid bone of foot", "vertebra",
    }
    fj_name = {}
    for fj, cands in fj_cands.items():
        specific = [c for c in cands if c[1].lower() not in GENERIC_B]
        pool = specific or cands
        best = max(pool, key=lambda t: (t[0], -len(t[1])))
        fj_name[fj] = (best[2], best[1])

    def xform(v):
        out = np.empty_like(v)
        out[:, 0] = v[:, 0] * s / 1000.0
        out[:, 1] = (v[:, 2] - mins[2]) * s / 1000.0
        out[:, 2] = -v[:, 1] * s / 1000.0
        return out

    pre, scaled = [], {}
    for fj, (fma, name) in fj_name.items():
        try:
            data = zf.read(f"isa_BP3D_4.0_obj_99/{fj}.obj")
        except KeyError:
            continue
        v, fcs = load_obj_bytes(data)
        if len(v) == 0:
            continue
        vt = xform(v)
        pre.append(vt.copy())
        scaled[fj] = (fma, name, vt, fcs)
    regional_female_fit(scaled)
    skin_path = ROOT / "public/skin/female-ansur.bin"
    if skin_path.exists():
        sv, sf, sn, prim = load_mhs1(skin_path)
        queries, regions = build_skin_queries(sv, sf, sn, prim)
        fit_inside_skin(
            scaled, sv, sf, {},
            skin_normals=sn, skin_primary=prim,
            queries=queries, regions=regions,
        )
    post = [scaled[fj][2] for fj in scaled]
    return np.vstack(pre), np.vstack(post)


def bone_aabb_from_source(zf, parts, children, elem):
    bone_set = descendants("FMA5018", children) | {"FMA7486", "FMA7487", "FMA7488"}
    mins = np.array([1e9, 1e9, 1e9], dtype=np.float64)
    maxs = np.array([-1e9, -1e9, -1e9], dtype=np.float64)
    n = 0
    for fma in bone_set:
        for fj in elem.get(fma, ()):
            try:
                data = zf.read(f"isa_BP3D_4.0_obj_99/{fj}.obj")
            except KeyError:
                continue
            v, _ = load_obj_bytes(data)
            if len(v) == 0:
                continue
            mins = np.minimum(mins, v.min(0))
            maxs = np.maximum(maxs, v.max(0))
            n += 1
    if n == 0:
        raise SystemExit("no bone meshes to measure stature")
    return mins, maxs


def build_delta_grid(pre, post, cell=0.016):
    pad = 0.08
    gmin = pre.min(0) - pad
    gmax = pre.max(0) + pad
    shape = np.ceil((gmax - gmin) / cell).astype(int) + 1
    acc = np.zeros((*shape, 3), dtype=np.float64)
    w = np.zeros(shape, dtype=np.float64)
    idx = np.floor((pre - gmin) / cell).astype(int)
    idx = np.clip(idx, 0, np.array(shape) - 1)
    d = post - pre
    for (i, j, k), dv in zip(idx, d):
        acc[i, j, k] += dv
        w[i, j, k] += 1
    mask = w > 0
    acc[mask] /= w[mask, None]
    # Dilate empty cells from neighbours so limb fields are dense.
    for _ in range(6):
        empty = w == 0
        if not empty.any():
            break
        new = np.zeros_like(acc)
        nw = np.zeros_like(w)
        for di, dj, dk in (
            (1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0), (0, 0, 1), (0, 0, -1)
        ):
            shifted = np.roll(acc, (di, dj, dk), axis=(0, 1, 2))
            sw = np.roll(w, (di, dj, dk), axis=(0, 1, 2))
            if di == 1:
                shifted[0] = 0; sw[0] = 0
            if di == -1:
                shifted[-1] = 0; sw[-1] = 0
            if dj == 1:
                shifted[:, 0] = 0; sw[:, 0] = 0
            if dj == -1:
                shifted[:, -1] = 0; sw[:, -1] = 0
            if dk == 1:
                shifted[:, :, 0] = 0; sw[:, :, 0] = 0
            if dk == -1:
                shifted[:, :, -1] = 0; sw[:, :, -1] = 0
            new += shifted
            nw += sw
        fill = empty & (nw > 0)
        acc[fill] = new[fill] / nw[fill, None]
        w[fill] = 1
    return acc, w, gmin, cell


def sample_delta(grid, weight, gmin, cell, pts):
    q = (pts - gmin) / cell
    ijk = np.floor(q).astype(int)
    shape = np.array(grid.shape[:3])
    ijk = np.clip(ijk, 0, shape - 1)
    return grid[ijk[:, 0], ijk[:, 1], ijk[:, 2]]


def load_skin(path: Path):
    raw = path.read_bytes()
    if raw[:4] != b"MHS1":
        raise SystemExit(f"not an MHS1 skin: {path}")
    n = struct.unpack_from("<I", raw, 4)[0]
    off = 36
    v = np.frombuffer(raw, dtype="<f4", count=n * 3, offset=off).reshape(-1, 3).copy()
    nrm = np.frombuffer(raw, dtype="<f4", count=n * 3, offset=off + n * 12).reshape(-1, 3).copy()
    return v, nrm


def _skin_keys_for_joint(joint: str) -> tuple[str, ...]:
    if joint in ("shoulderL", "elbowL", "wristL"):
        return ("armL", "handL")
    if joint in ("shoulderR", "elbowR", "wristR"):
        return ("armR", "handR")
    if joint in ("hipL", "kneeL", "ankleL", "ballL"):
        return ("legL", "footL")
    if joint in ("hipR", "kneeR", "ankleR", "ballR"):
        return ("legR", "footR")
    if joint == "head":
        return ("head", "neck")
    if joint == "neck":
        return ("neck", "girdle", "torso")
    return ("torso", "girdle", "neck")


def _local_back_z(skin, x, y, x_win=0.03, y_win=0.02):
    sl = skin[(np.abs(skin[:, 1] - y) <= y_win) & (np.abs(skin[:, 0] - x) <= x_win)]
    if len(sl) < 3:
        sl = skin[(np.abs(skin[:, 1] - y) <= y_win * 1.5) & (np.abs(skin[:, 0] - x) <= x_win * 1.5)]
    if len(sl) < 1:
        return None
    return float(sl[:, 2].min())


def _cap_posterior_z(verts, skin, margin, mask=None):
    """Raise verts that sit behind the local back skin (z too small)."""
    n_moved = 0
    max_p = 0.0
    sel = np.arange(len(verts)) if mask is None else np.nonzero(mask)[0]
    for i in sel:
        zb = _local_back_z(skin, float(verts[i, 0]), float(verts[i, 1]))
        if zb is None:
            continue
        cap = zb + margin
        if verts[i, 2] < cap:
            pull = float(cap - verts[i, 2])
            verts[i, 2] = cap
            n_moved += 1
            if pull > max_p:
                max_p = pull
    return n_moved, max_p


def _cap_laterality(verts, skin, margin, side_sign, mask=None, y_win=0.02):
    """Cap |x| so a hanging-hand tendon cannot pass the regional skin tip."""
    n_moved = 0
    max_p = 0.0
    cell = 0.01
    inv = 1.0 / cell
    bins = {}
    # Same-side skin only.
    side = skin[skin[:, 0] * side_sign >= -0.01]
    if len(side) < 8:
        side = skin
    keys = np.floor(side[:, 1] * inv).astype(int)
    for i, k in enumerate(keys):
        bins.setdefault(int(k), []).append(i)
    sel = np.arange(len(verts)) if mask is None else np.nonzero(mask)[0]
    for i in sel:
        y = float(verts[i, 1])
        k0 = int(np.floor(y * inv))
        ring = max(1, int(np.ceil(y_win / cell)))
        ids = []
        for k in range(k0 - ring, k0 + ring + 1):
            ids.extend(bins.get(k, ()))
        if len(ids) < 4:
            continue
        sl = side[ids]
        sl = sl[np.abs(sl[:, 1] - y) <= y_win]
        if len(sl) < 4:
            continue
        extent = float(np.max(sl[:, 0] * side_sign))
        cap = extent - margin
        lat = float(verts[i, 0] * side_sign)
        if lat > cap:
            pull = lat - cap
            verts[i, 0] = side_sign * cap
            n_moved += 1
            if pull > max_p:
                max_p = pull
    return n_moved, max_p


def clamp_muscle_to_skin(v, joint, all_q, queries, skin_verts, margin=0.002):
    """Pull muscle verts that sit just outside the skin back under it.

    Margin is a 2 mm numerical clearance (no cited muscle-to-skin depth is
    applied). Geometric caps (local anterior/posterior z, limb laterality)
    catch pokes farther than a nearest-normal clamp's max_dist; the
    envelope is not used, because a y-slice would drag a glute toward a
    sparse torso ring or a hanging hand toward the thigh.
    """
    n_moved = 0
    max_p = 0.0
    v = v.copy()
    limb = joint.startswith(("shoulder", "elbow", "wrist", "hip", "knee", "ankle", "ball"))
    keys = _skin_keys_for_joint(joint)
    dist = 0.070 if limb else 0.040
    pull = 0.055 if limb else 0.030
    for k in keys:
        q = queries.get(k)
        if q is None:
            continue
        v, n4, p4 = _clamp_to_skin(v, q, margin, max_dist=dist, max_pull=pull, min_align=0.35)
        n_moved += n4
        max_p = max(max_p, p4)
    v, n5, p5 = _clamp_to_skin(v, all_q, margin, max_dist=0.040, max_pull=0.030, min_align=0.45)
    n_moved += n5
    max_p = max(max_p, p5)
    # Geometric caps last so a nearest-normal correction cannot re-open a poke.
    # Laterality first: it changes x, which the anterior/posterior windows depend on.
    if limb and joint[-1] in "LR":
        sign = 1.0 if joint.endswith("L") else -1.0
        n3, p3 = _cap_laterality(v, skin_verts, margin, sign)
        n_moved += n3
        max_p = max(max_p, p3)
    n1, p1 = _cap_anterior_z(v, skin_verts, margin)
    n2, p2 = _cap_posterior_z(v, skin_verts, margin)
    n_moved += n1 + n2
    max_p = max(max_p, p1, p2)
    return v, n_moved, max_p



V3_ZIP_DEFAULT = Path("/tmp/bp3d/v3/BodyParts3D_3.0_obj_99.zip")
V3_PARTS_DEFAULT = Path("/tmp/bp3d/v3_parts_list_e.txt")
V3_SOURCE_URL = (
    "https://dbarchive.biosciencedbc.jp/data/bodyparts3d/20110915/BodyParts3D_3.0_obj_99.zip"
)

# Official 3.0 99% FMA meshes used only to fill documented gaps in the 4.0
# 99% IS-A set. Platysma (FMA45739/45740) and the calcaneal tendon
# (FMA258847/264844) already exist in 4.0 and are intentionally omitted.
V3_FILL_FMAS = (
    "FMA13358", "FMA13359",  # right / left latissimus dorsi
    "FMA13377", "FMA13378",  # right / left rectus abdominis
    "FMA13892", "FMA13893",  # right / left internal oblique
    "FMA22344", "FMA22345",  # right / left transversus abdominis
    "FMA22348", "FMA22349",  # right / left quadratus lumborum
    "FMA22878", "FMA22879",  # right / left multifidus
    "FMA49001", "FMA49002", "FMA49004", "FMA49005",  # masseter heads
    "FMA49007", "FMA49008",  # temporalis
    "FMA49012", "FMA49013",  # medial pterygoid
    "FMA49022", "FMA49023", "FMA49024", "FMA49025",  # lateral pterygoid heads
    "FMA46759", "FMA46760",  # frontalis
    "FMA46761", "FMA46762",  # occipitalis
    "FMA46782", "FMA46783", "FMA46785", "FMA46786",  # orbicularis oculi parts
    "FMA46841",  # orbicularis oris (unsided midline mesh)
    "FMA46796", "FMA46797",  # corrugator supercilii
    "FMA46803", "FMA46804",  # levator labii superioris alaeque nasi
    "FMA46806", "FMA46807",  # levator labii superioris
    "FMA46812", "FMA46813", "FMA46814", "FMA46815",  # zygomaticus major / minor
    "FMA46817", "FMA46818",  # depressor labii inferioris
    "FMA46823", "FMA46824",  # levator anguli oris
    "FMA46826", "FMA46827",  # mentalis
    "FMA46829", "FMA46830",  # depressor anguli oris
    "FMA46835", "FMA46836",  # buccinator
    "FMA46839", "FMA46840",  # risorius
    "FMA55606", "FMA55607",  # nasalis
    "FMA55608", "FMA55609",  # depressor septi nasi
    "FMA55610", "FMA55611",  # procerus
)

V3_WANTED_CATALOG = (
    "latissimus_dorsi",
    "rectus_abdominis",
    "transversus_abdominis",
    "internal_oblique",
    "quadratus_lumborum",
    "multifidus",
    "masseter",
    "temporalis",
    "medial_pterygoid",
    "lateral_pterygoid",
    "frontalis",
    "occipitalis",
    "orbicularis_oculi",
    "orbicularis_oris",
    "corrugator_supercilii",
    "levator_labii_superioris_alaeque_nasi",
    "levator_labii_superioris",
    "zygomaticus_major",
    "zygomaticus_minor",
    "depressor_labii_inferioris",
    "levator_anguli_oris",
    "mentalis",
    "depressor_anguli_oris",
    "buccinator",
    "risorius",
    "nasalis",
    "depressor_septi_nasi",
    "procerus",
    "calcaneal_tendon",
    "platysma",
)


def zip_leaf(zf: zipfile.ZipFile, leaf: str) -> bytes | None:
    """Read a zip member by file name, accepting Windows backslashes."""
    want = leaf.replace("\\", "/").split("/")[-1]
    for name in zf.namelist():
        if name.replace("\\", "/").rstrip("/").split("/")[-1] == want:
            return zf.read(name)
    return None


def load_v3_parts(path: Path) -> dict[str, str]:
    parts: dict[str, str] = {}
    for line in path.read_text().splitlines()[1:]:
        cols = line.split("\t")
        if len(cols) >= 2 and cols[0].startswith("FMA"):
            parts[cols[0]] = cols[1]
    return parts


def kabsch_similarity(P: np.ndarray, Q: np.ndarray):
    """Uniform-scale Kabsch mapping P → Q (rows are points)."""
    pc, qc = P.mean(0), Q.mean(0)
    X, Y = P - pc, Q - qc
    H = X.T @ Y
    U, S, Vt = np.linalg.svd(H)
    R = Vt.T @ U.T
    if np.linalg.det(R) < 0:
        Vt = Vt.copy()
        Vt[-1] *= -1
        R = Vt.T @ U.T
    var = float(np.sum(X ** 2))
    scale = float(np.sum(S) / var) if var > 0 else 1.0
    t = qc - scale * (R @ pc)
    return scale, R, t


def idw_delta(src: np.ndarray, delta: np.ndarray, query: np.ndarray, k=8, power=2.0):
    """Inverse-distance residual at query points, from source samples (mm)."""
    out = np.zeros_like(query)
    nsrc = len(src)
    if nsrc == 0 or len(query) == 0:
        return out
    kk = min(k, nsrc)
    for start in range(0, len(query), 4096):
        q = query[start:start + 4096]
        d2 = ((q[:, None, :] - src[None, :, :]) ** 2).sum(-1)
        if nsrc > kk:
            idx = np.argpartition(d2, kk - 1, axis=1)[:, :kk]
            d2k = np.take_along_axis(d2, idx, axis=1)
            delk = delta[idx]
        else:
            d2k = d2
            delk = np.broadcast_to(delta, (len(q), nsrc, 3))
        w = 1.0 / np.maximum(d2k, 1e-6) ** (power / 2.0)
        w /= w.sum(axis=1, keepdims=True)
        out[start:start + len(q)] = (w[..., None] * delk).sum(1)
    return out


def align_v3_to_v4_source(z3, z4, parts4, children4, elem4):
    """Map 3.0 TARO millimetres into 4.0 TARO millimetres using shared bones."""
    bone_set = descendants("FMA5018", children4) | {"FMA7486", "FMA7487", "FMA7488"}
    P, Q = [], []
    for fma in bone_set:
        fjs = elem4.get(fma)
        if not fjs:
            continue
        b3 = zip_leaf(z3, f"{fma}.obj")
        b4 = zip_leaf(z4, f"{fjs[0]}.obj")
        if not b3 or not b4:
            continue
        v3, _ = load_obj_bytes(b3)
        v4, _ = load_obj_bytes(b4)
        if len(v3) < 8 or len(v4) < 8:
            continue
        P.append(v3.mean(0))
        Q.append(v4.mean(0))
    if len(P) < 16:
        raise SystemExit(f"too few shared 3.0/4.0 bones to align ({len(P)})")
    P, Q = np.asarray(P, dtype=np.float64), np.asarray(Q, dtype=np.float64)
    scale, R, t = kabsch_similarity(P, Q)
    pal = (scale * (P @ R.T)) + t
    resid = Q - pal
    err = np.linalg.norm(resid, axis=1)
    stats = {
        "pairs": int(len(P)),
        "scale": float(scale),
        "mean_residual_mm": float(err.mean()),
        "median_residual_mm": float(np.median(err)),
        "max_residual_mm": float(err.max()),
        "method": (
            "Kabsch + uniform scale on shared bone centroids (no per-vertex residual warp), then a rigid seat on the 4.0 regional female displacement field"
        ),
    }
    return scale, R, t, pal, resid, stats


def load_v3_fills(zip_v3, parts_v3, zip_v4, parts4, children4, elem4, xform):
    v3_parts = load_v3_parts(parts_v3)
    raw = {}
    skipped = []
    with zipfile.ZipFile(zip_v3) as z3, zipfile.ZipFile(zip_v4) as z4:
        scale, R, t, pal, resid, stats = align_v3_to_v4_source(
            z3, z4, parts4, children4, elem4
        )
        print(
            f"3.0→4.0 bone align scale={stats['scale']:.6f}  "
            f"pairs={stats['pairs']}  residual mean {stats['mean_residual_mm']:.1f} mm "
            f"(med {stats['median_residual_mm']:.1f}, max {stats['max_residual_mm']:.1f})"
        )
        for fma in V3_FILL_FMAS:
            name = v3_parts.get(fma, fma)
            data = zip_leaf(z3, f"{fma}.obj")
            if data is None:
                skipped.append(f"{fma} {name} (no mesh in the 3.0 99% zip)")
                continue
            v, fcs = load_obj_bytes(data)
            if len(v) == 0:
                skipped.append(f"{fma} {name} (empty mesh)")
                continue
            val = (scale * (v @ R.T)) + t
            # The 3.0/4.0 bone residual (mean ~16 mm) is a placement
            # tolerance, not applied as a per-vertex warp — that residual
            # field folded thin facial sheets.
            raw[fma] = (fma, name, xform(val), fcs)
    return raw, stats, skipped


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--zip", type=Path, default=Path("/tmp/bp3d/isa_BP3D_4.0_obj_99.zip"))
    ap.add_argument("--parts", type=Path, default=Path("/tmp/bp3d/isa_parts_list_e.txt"))
    ap.add_argument("--elements", type=Path, default=Path("/tmp/bp3d/isa_element_parts.txt"))
    ap.add_argument("--inclusion", type=Path, default=Path("/tmp/bp3d/isa_inclusion_relation_list.txt"))
    ap.add_argument("--skin", type=Path, default=ROOT / "public/skin/female-ansur.bin")
    ap.add_argument("--out", type=Path, default=ROOT / "public/muscles/muscles.bin")
    ap.add_argument("--cell", type=float, default=0.004, help="decimation cell, metres")
    ap.add_argument("--dump-stages", type=str, default="", help="comma-separated muscle ids to dump as stage OBJs/PNGs")
    ap.add_argument("--dump-dir", type=Path, default=Path("/workspace/model-o-shots/muscle-stages"))
    ap.add_argument("--zip-v3", type=Path, default=V3_ZIP_DEFAULT)
    ap.add_argument("--parts-v3", type=Path, default=V3_PARTS_DEFAULT)
    args = ap.parse_args()

    parts, children, elem = load_tables(args.parts, args.inclusion, args.elements)
    fj_name = collect_muscle_fjs(parts, children, elem)
    print(f"unique muscle element files: {len(fj_name)}")

    with zipfile.ZipFile(args.zip) as zf:
        mins, maxs = bone_aabb_from_source(zf, parts, children, elem)
        source_stature_mm = float(maxs[2] - mins[2])
        s = ANSUR_STATURE / (source_stature_mm / 1000.0)
        print(f"source bone z-extent {source_stature_mm:.2f} mm  scale {s:.6f}")

        print("fitting skeleton to build the displacement field…")
        pre, post = load_fitted_bones(zf, parts, children, elem, mins, s)
        grid, gw, gmin, gcell = build_delta_grid(pre, post)
        print(f"  bone samples {len(pre)}  grid {grid.shape[:3]}  mean |Δ| {np.linalg.norm(post-pre, axis=1).mean()*1000:.1f} mm")

        def xform(v):
            out = np.empty_like(v)
            out[:, 0] = v[:, 0] * s / 1000.0
            out[:, 1] = (v[:, 2] - mins[2]) * s / 1000.0
            out[:, 2] = -v[:, 1] * s / 1000.0
            return out

        raw = {}
        for fj, (fma, name) in fj_name.items():
            try:
                data = zf.read(f"isa_BP3D_4.0_obj_99/{fj}.obj")
            except KeyError:
                print("missing", fj, name)
                continue
            v, fcs = load_obj_bytes(data)
            if len(v) == 0:
                continue
            raw[fj] = (fma, name, xform(v), fcs)

    v3_info = None
    if args.zip_v3.exists() and args.parts_v3.exists():
        v3_raw, v3_stats, v3_skipped = load_v3_fills(
            args.zip_v3, args.parts_v3, args.zip, parts, children, elem, xform,
        )
        raw.update(v3_raw)
        v3_info = {
            "source": (
                "BodyParts3D 3.0, 99% reduced official meshes, used only for "
                "structures absent from the 4.0 99% IS-A set"
            ),
            "source_url": V3_SOURCE_URL,
            "license": "CC-BY-4.0",
            "license_note": (
                "Official LSDB notice (26 November 2026): the currently effective "
                "license is CC BY 4.0 even where older OBJ headers or the 3.0 README "
                "still mention CC BY-SA 2.1 JP."
            ),
            "align": v3_stats,
            "meshes": len(v3_raw),
            "fmas": sorted(v3_raw.keys()),
            "skipped": v3_skipped,
            "not_taken_from_v3": [
                "platysma (already in 4.0)",
                "calcaneal tendon (4.0 FJ1405 / FJ1405M preferred)",
            ],
        }
        print(f"3.0 fills loaded: {len(v3_raw)} meshes; skipped {len(v3_skipped)}")
        for line in v3_skipped:
            print("  skip", line)
    else:
        print(f"3.0 fill zip or parts list not found ({args.zip_v3}, {args.parts_v3}); packing 4.0 only")

    dump_ids = {x.strip() for x in (args.dump_stages or "").split(",") if x.strip()}
    dump_dir = args.dump_dir

    # Apply bone displacement, then group.
    groups = {}  # id -> dict
    for fj, (fma, name, v, fcs) in raw.items():
        pre_warp = v
        target = v + sample_delta(grid, gw, gmin, gcell, v)
        if len(v) >= 3:
            # The bone displacement field includes per-vertex skin clamps
            # and would shred a muscle if applied pointwise. Keep the
            # official shape and seat it with a single rigid transform.
            _, _, v = kabsch_rigid(v, target)
        else:
            v = target
        stem, side = stem_from_name(name, fj)
        if stem.lower() in GENERIC or any(x in name.lower() for x in SKIP_NAME):
            continue
        if side is None and not fj.endswith("M"):
            # unsided file: if a pair *M exists it is right; else keep unsided
            if (fj + "M") in raw:
                side = "r"
        oid_stem = slug(stem)
        oid = f"{oid_stem}_{side}" if side else oid_stem
        g = groups.setdefault(oid, {
            "stem": stem, "side": side, "id": oid, "fmas": [], "fjs": [],
            "verts": [], "faces": [], "pre_warp": [],
        })
        off = sum(len(x) for x in g["verts"])
        g["pre_warp"].append(pre_warp)
        g["verts"].append(v)
        g["faces"].append(fcs + off)
        g["fmas"].append(fma)
        g["fjs"].append(fj)

    flips = reassign_sides_from_geometry(groups)
    if flips:
        print("laterality flips (mesh vs source label):")
        for line in flips:
            print(" ", line)
    print(f"grouped selectable muscles: {len(groups)}")

    if not args.skin.exists():
        raise SystemExit(f"skin not found: {args.skin}")
    sv, sf, sn, prim = load_mhs1(args.skin)
    queries, regions = build_skin_queries(sv, sf, sn, prim)
    all_q = _SkinQuery(sv, sf, normals=sn, ensure_outward=True)

    vol_log = {}
    len_log = {}
    clamp_log = {}
    quality_log = {}
    catalog = []
    all_v, all_i = [], []
    v_off = i_off = 0

    for oid in sorted(groups):
        g = groups[oid]
        v = np.vstack(g["verts"])
        fcs = np.vstack(g["faces"]) if g["faces"] else np.zeros((0, 3), dtype=np.int32)
        stem_slug = slug(g["stem"])
        catalog_id = CATALOG_STEM.get(stem_slug, stem_slug)

        if catalog_id in CHARLES_LENGTH_M and len(v) >= 8:
            length, c, axis = principal_length(v)
            target = CHARLES_LENGTH_M[catalog_id]
            if length > 0.02:
                ratio = length / target
                if 0.5 <= ratio <= 2.0:
                    sc = float(np.clip(target / length, 0.75, 1.30))
                    d = v - c
                    along = (d @ axis)[:, None] * axis[None, :]
                    v = c + (d - along) + along * sc
                    len_log[oid] = {
                        "source_mm": length * 1000,
                        "target_mm": target * 1000,
                        "scale": sc,
                        "applied": True,
                        "source": "Charles 2019, MRI+DTI, women n=5, 23–35 y, right limb",
                    }
                else:
                    len_log[oid] = {"source_mm": length * 1000, "target_mm": target * 1000, "applied": False, "reason": "implausible length ratio"}

        if catalog_id in VIDT_VOLUME_ML and len(fcs) >= 4:
            vol = mesh_volume(v, fcs)
            target = VIDT_VOLUME_ML[catalog_id] * 1e-6
            if vol > 1e-9 and target > 0:
                ratio = vol / target
                s_vol = float(np.clip((target / vol) ** (1 / 3), 0.7, 1.35))
                c = v.mean(0)
                trial = c + (v - c) * s_vol
                vol_after = mesh_volume(trial, fcs)
                consistent = vol_after > 1e-9 and abs((vol_after / vol) - s_vol ** 3) / max(s_vol ** 3, 1e-6) < 0.15
                if consistent and 0.5 <= ratio <= 2.0:
                    v = trial
                    vol_log[oid] = {
                        "source_ml": vol * 1e6,
                        "target_ml": VIDT_VOLUME_ML[catalog_id],
                        "scale": s_vol,
                        "result_ml": vol_after * 1e6,
                        "applied": True,
                        "source": "Vidt 2012, MRI, women n=8, mean age 74.4 y, stature 161.9 cm",
                    }
                else:
                    vol_log[oid] = {
                        "source_ml": vol * 1e6,
                        "target_ml": VIDT_VOLUME_ML[catalog_id],
                        "scale": 1.0,
                        "applied": False,
                        "reason": "open-mesh or implausible volume; left at the fitted size",
                    }

        def _dump(tag, vv, ff, color=(0x8C, 0x4A, 0x42)):
            if oid not in dump_ids or len(vv) < 3 or len(ff) < 1:
                return
            from pathlib import Path as _P
            ddir = _P(dump_dir) / oid
            ddir.mkdir(parents=True, exist_ok=True)
            obj = ddir / f"{tag}.obj"
            with obj.open("w") as fh:
                for x, y, z in vv:
                    fh.write(f"v {x:.6f} {y:.6f} {z:.6f}\n")
                for a, b, c in ff:
                    fh.write(f"f {int(a)+1} {int(b)+1} {int(c)+1}\n")
            c = vv.mean(0)
            rad = float(np.linalg.norm(vv - c, axis=1).max())
            # Front (looking toward -Z) and a slight three-quarter for faces.
            eye = c + np.array([0.0, rad * 0.1, rad * 2.6])
            render_mesh_png(
                ddir / f"{tag}.png",
                [(vv, ff, color)],
                size=800, eye=eye, look=c,
                title=f"{oid}  {tag}  {len(vv)}v {len(ff)}f",
            )

        if g.get("pre_warp"):
            pw = np.vstack(g["pre_warp"])
            _dump("0-pre-warp", pw, fcs, color=(0xA0, 0x90, 0x80))
            if oid in dump_ids:
                raw_field = pw + sample_delta(grid, gw, gmin, gcell, pw)
                _dump("1a-raw-field", raw_field, fcs, color=(0x70, 0x70, 0x68))
        _dump("1-rigid-seat", v, fcs, color=(0xA0, 0x70, 0x60))

        source_pre_fit = v.copy()
        source_faces = fcs.copy()
        source_shape = np.vstack(g["pre_warp"]) if g.get("pre_warp") else v.copy()
        joint = assign_muscle_joint(g["stem"], g["side"])
        limb = joint.startswith(("shoulder", "elbow", "wrist", "hip", "knee", "ankle", "ball"))
        max_dist = 0.080 if limb else 0.055
        v, fit_log = shape_preserving_skin_fit(v, fcs, all_q, margin=MARGIN_M, max_dist=max_dist)
        ymin = float(v[:, 1].min())
        if -0.020 < ymin < 0:
            v = v.copy()
            v[:, 1] = v[:, 1] - ymin
            fit_log["floor_lift_mm"] = round(-ymin * 1000, 2)
        elif ymin <= -0.020:
            fit_log["floor_leftover_mm"] = round(ymin * 1000, 2)
        clamp_log[oid] = fit_log
        _dump("2-shape-fit", v, fcs, color=(0x8C, 0x4A, 0x42))

        if oid in dump_ids:
            # Reference only: what the old per-vertex clamp would have done
            # to this same post-warp mesh. Not used in the packed output.
            old_v, n_old, p_old = clamp_muscle_to_skin(
                source_pre_fit.copy(), joint, all_q, queries, sv
            )
            old_v[:, 1] = np.maximum(old_v[:, 1], 0.0)
            _dump("2b-old-vertex-clamp", old_v, source_faces, color=(0x70, 0x70, 0x68))
            fit_log["old_clamp_verts"] = int(n_old)
            fit_log["old_clamp_max_pull_mm"] = round(p_old * 1000, 2)

        face = any(k in g["stem"] for k in (
            "extraocular", "lumbrical", "interosse", "pollicis brevis",
            "digiti minimi", "vocalis", "arytenoid",
            "orbicularis", "zygomaticus", "mentalis", "risorius", "procerus",
            "nasalis", "corrugator", "frontalis", "occipitalis", "buccinator",
            "pterygoid", "masseter", "temporalis", "levator labii",
            "levator anguli", "depressor",
        ))
        # Official 99% meshes stay at full density when they already fit the
        # sidecar budget; otherwise a layer-aware grid reduce keeps official
        # shape so the gzip+Base64 stays pushable (~4.0–4.2 MB). Default-
        # visible superficial sheets keep more official faces than deep layers.
        tendon = any(k in (oid + " " + g["stem"]).lower() for k in ("tendon", "aponeuros", "tendo"))
        v, fcs = reduce_for_sidecar(v, fcs, face=face, tendon=tendon, stem=stem_slug, oid=oid)
        if len(v) < 3 or len(fcs) < 1:
            print(f"  drop {oid}: too small after decimation")
            continue
        if len(v) > 65534:
            v, fcs = cluster_decimate_oriented(v, fcs, 0.004)
        if len(v) > 65534:
            raise SystemExit(f"{oid} still has {len(v)} verts")
        _dump("3-packed", v, fcs, color=(0x8C, 0x4A, 0x42))

        q = mesh_quality(v, fcs)
        resid = {}
        try:
            # Corresponding-vertex residual after Kabsch similarity to the
            # stature-scaled official mesh (before the bone field). Fall back
            # to an unmatched-cloud diagnostic only when topology changed.
            if len(v) == len(source_shape):
                scale, _R, _t, aligned = kabsch_similarity(v, source_shape)
                err = ((aligned - source_shape) ** 2).sum(axis=1) ** 0.5
                resid = {
                    "mean": float(err.mean()),
                    "hausdorff": float(err.max()),
                    "scale": float(scale),
                    "method": "corresponding",
                }
            else:
                _, resid = kabsch_align_clouds(v, source_shape, k=min(512, len(v)))
                resid["method"] = "cloud"
        except Exception as exc:
            resid = {"mean": float("inf"), "hausdorff": float("inf"), "error": str(exc)}
        mean_m = resid.get("mean", float("inf"))
        haus_m = resid.get("hausdorff", float("inf"))
        quality_log[oid] = {
            **q,
            "mean_to_source_mm": round(mean_m * 1000, 3) if mean_m < 1e8 else None,
            "hausdorff_to_source_mm": round(haus_m * 1000, 3) if haus_m < 1e8 else None,
            "corr_mean_to_source_mm": round(mean_m * 1000, 3) if resid.get("method") == "corresponding" and mean_m < 1e8 else None,
            "corr_hausdorff_to_source_mm": round(haus_m * 1000, 3) if resid.get("method") == "corresponding" and haus_m < 1e8 else None,
            "align_method": resid.get("method"),
            "align_scale": resid.get("scale"),
            "fit": fit_log,
            "joint": joint,
        }

        all_v.append(v)
        all_i.append(fcs + v_off)
        catalog.append({
            "id": oid,
            "stem": stem_slug,
            "catalogId": catalog_id,
            "uk": uk_of(g["stem"], g["side"]),
            "latin": latin_of(g["stem"]),
            "english": g["stem"] if not g["side"] else f"{'left' if g['side']=='l' else 'right'} {g['stem']}",
            "fma": g["fmas"][0],
            "fjs": g["fjs"],
            "side": g["side"],
            "joint": joint,
            "jointIndex": SKIN_BONES.index(joint),
            "v0": v_off,
            "verts": int(len(v)),
            "i0": i_off,
            "indices": int(len(fcs) * 3),
        })
        v_off += len(v)
        i_off += len(fcs) * 3
        leftover = int((fit_log or {}).get("leftover", 0))
        print(f"  packed {oid}: {len(v)} verts, {len(fcs)} tris, joint={joint}, fit={fit_log.get('method')} leftover={leftover}")

    V = np.vstack(all_v)
    I = np.concatenate(all_i).reshape(-1)
    local_i = []
    for item in catalog:
        sl = I[item["i0"] : item["i0"] + item["indices"]] - item["v0"]
        if sl.min() < 0 or sl.max() > 65534:
            raise SystemExit(f"index overflow in {item['id']}")
        local_i.append(sl.astype("<u2"))
    I16 = np.concatenate(local_i)

    header = struct.pack(
        "<4sIIIfffff",
        b"MUS1",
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
    b64_paths = write_gzip_b64(b64, gz)

    meta = {
        "source": (
            "BodyParts3D 4.0, 99% reduced IS-A muscle meshes, then grid-decimated; "
            "plus official 3.0 99% meshes for documented 4.0 gaps, aligned into the 4.0 frame"
        ),
        "license": "CC-BY-4.0",
        "attribution": "BodyParts3D, © The Database Center for Life Science licensed under CC Attribution 4.0 International",
        "license_note": "LICENSES/BODYPARTS3D.md",
        "source_url": "https://dbarchive.biosciencedbc.jp/data/bodyparts3d/LATEST/isa_BP3D_4.0_obj_99.zip",
        "source_url_v3": V3_SOURCE_URL,
        "license_url": "https://dbarchive.biosciencedbc.jp/en/bodyparts3d/lic.html",
        "reference": "male TARO MRI-based adult, stature-scaled and displaced with the regional female skeleton fit including cited soft-tissue skin seating",
        "source_stature_m": source_stature_mm / 1000.0,
        "ansur_stature_m": ANSUR_STATURE,
        "scale": s,
        "verts": int(len(V)),
        "tris": int(len(I) // 3),
        "muscles": len(catalog),
        "index_format": "uint16-local",
        "bytes": len(buf),
        "gzip_bytes": len(gz),
        "bbox": {"miny": float(V[:, 1].min()), "maxy": float(V[:, 1].max())},
        "catalog": catalog,
        "joints": SKIN_BONES,
        "volume_fit": vol_log,
        "length_fit": len_log,
        "clamp_verts": clamp_log,
        "shape_quality": quality_log,
        "fit": "shape-preserving (rigid offset, uniform shrink, Laplacian); no per-vertex skin clamp",
        "missing_in_source": [
            cid for cid in V3_WANTED_CATALOG
            if cid not in {c["catalogId"] for c in catalog}
        ],
        "v3_fill": v3_info,
    }
    args.out.with_suffix(".meta.json").write_text(json.dumps(meta, ensure_ascii=False, indent=2) + "\n")
    print(f"packed {len(catalog)} muscles, {len(V)} verts, {len(I)//3} tris")
    print(f"y {V[:,1].min():.4f} .. {V[:,1].max():.4f}")
    print(f"wrote {args.out} ({len(buf)} bytes), {gz_path} ({len(gz)} bytes), {[str(x) for x in b64_paths]} ({sum(x.stat().st_size for x in b64_paths)} bytes)")

    qpath = args.out.with_name("shape-quality.json")
    leftover = [k for k, v in quality_log.items() if (v.get("fit") or {}).get("leftover", 0) > 0]
    haus = [v.get("hausdorff_to_source_mm") for v in quality_log.values() if v.get("hausdorff_to_source_mm") is not None]
    folds = [k for k, v in quality_log.items() if v.get("fold_edges", 0) > 0 or v.get("spike_edges", 0) > 0]
    qdoc = {
        "kind": "muscle-shape-quality",
        "source_alignment": "packed vs post-warp pre-fit source after rigid+uniform-scale Kabsch",
        "thresholds_mm": {"mean": 5.0, "hausdorff": 15.0},
        "muscles": len(quality_log),
        "leftover_fit": leftover,
        "fold_or_spike": folds,
        "hausdorff_max_mm": max(haus) if haus else None,
        "hausdorff_mean_mm": (sum(haus) / len(haus)) if haus else None,
        "per_muscle": quality_log,
    }
    qpath.write_text(json.dumps(qdoc, ensure_ascii=False, indent=2) + "\n")
    print(f"shape quality: leftover poke {len(leftover)}/{len(quality_log)}  "
          f"fold/spike {len(folds)}  "
          f"hausdorff mean {qdoc['hausdorff_mean_mm']:.2f} mm max {qdoc['hausdorff_max_mm']:.2f} mm")
    print(f"wrote {qpath}")


if __name__ == "__main__":
    main()
