"""Per-region fit of the stature-scaled BodyParts3D skeleton to published
female lengths and breadths, and to the MANN-K 19-bone joint graph.

Sources (no invented values):
- de Leva 1996, female segment lengths, scaled by ANSUR_STATURE/DELEVA_STATURE
  so they match the joint chain in src/model/body.ts and MannequinView.tsx.
- ANSUR II women: biacromial, bicristal (project catalog, n=1985, DP76A01);
  chest breadth from the public working data, n=1986, same survey as
  Gordon et al. 2014, NATICK/TR-15/007. Chest *depth* includes the bust and
  is not used as a bony AP target.
- Pelvic osteology: the project's PELVIS_BONE table (Turkish CT, women, n=100;
  inlet AP from Yan 2026, n=27).
- Long-bone osteology in the catalog (humerus/radius/ulna n=114; femur n=140;
  tibia n=82) is recorded as reference. Animation length follows the joint
  span (stature-scaled de Leva), otherwise distal ends drift past the next
  joint. Axial scale keeps shaft girth.
- Clavicle length: Ghorpade 2026, women, n=60.
- Foot length, ball, malleolus, calcaneus: existing catalog (ANSUR II / Koh 2024).
- Soft-tissue margins used to seat bones inside the MakeHuman skin (cited,
  never invented) are in SOFT_TISSUE_M and applied by fit_inside_skin().
"""
from __future__ import annotations

import math
from collections import defaultdict

import numpy as np

ANSUR_STATURE = 1.62843
DELEVA_STATURE = 1.735
SCALE = ANSUR_STATURE / DELEVA_STATURE

DELEVA_MM = {
    "head": 200.2,
    "up": 142.5,
    "mid": 205.3,
    "pelvis": 181.5,
    "uarm": 275.1,
    "farm": 264.3,
    "hand": 78.0,
    "thigh": 368.5,
    "shank": 432.3,
    "foot": 228.3,
}

# ANSUR II women, project catalog (n=1985) unless noted.
BIACROMIAL = 0.36534
BICRISTAL = 0.27331
CHEST_BREADTH = 0.26933  # public working data, n=1986
FOOT_LENGTH = 0.24628
BALL_FOOT = 0.18204
MALLEOLUS = 0.06275
CALCANEUS_L = 0.0662
CLAVICLE_L = 0.13912
ILIAC_AP = 0.15422
INNOMINATE_H = 0.19968
INLET_ML = 0.13346
SACRUM_W = 0.11788
SACRUM_H = 0.11664

# Catalog osteology (reference only; not the animation span).
BONE_HUMERUS = 0.28275
BONE_RADIUS = 0.21944
BONE_ULNA = 0.23704
BONE_FEMUR = 0.44219
BONE_TIBIA = 0.3777


def seg(name: str) -> float:
    return DELEVA_MM[name] * SCALE / 1000.0


def mannk_joints() -> dict[str, np.ndarray]:
    """Rest-pose joint origins, same construction as MannequinView.tsx."""
    thigh, shank, pelvis, mid, up, uarm, farm = (
        seg("thigh"),
        seg("shank"),
        seg("pelvis"),
        seg("mid"),
        seg("up"),
        seg("uarm"),
        seg("farm"),
    )
    hip_y = MALLEOLUS + shank + thigh
    hip_x = BICRISTAL / 2.0
    sh_x = BIACROMIAL / 2.0
    sh_y = hip_y + pelvis + mid + up * 0.42
    knee_y = hip_y - thigh
    ankle_y = knee_y - shank
    elbow_y = sh_y - uarm
    wrist_y = elbow_y - farm
    # Forefoot group in MannequinView: ankle + (0, -footH*0.35, ball - calcaneus).
    ball_y = ankle_y - MALLEOLUS * 0.35
    ball_z = BALL_FOOT - CALCANEUS_L
    j = {
        "pelvis": (0.0, hip_y, 0.0),
        "lumbar": (0.0, hip_y + pelvis, 0.0),
        "thoracic": (0.0, hip_y + pelvis + mid, 0.0),
        "neck": (0.0, hip_y + pelvis + mid + up, 0.0),
        "shoulderL": (sh_x, sh_y, 0.0),
        "shoulderR": (-sh_x, sh_y, 0.0),
        "elbowL": (sh_x, elbow_y, 0.0),
        "elbowR": (-sh_x, elbow_y, 0.0),
        "wristL": (sh_x, wrist_y, 0.0),
        "wristR": (-sh_x, wrist_y, 0.0),
        "hipL": (hip_x, hip_y, 0.0),
        "hipR": (-hip_x, hip_y, 0.0),
        "kneeL": (hip_x, knee_y, 0.0),
        "kneeR": (-hip_x, knee_y, 0.0),
        "ankleL": (hip_x, ankle_y, 0.0),
        "ankleR": (-hip_x, ankle_y, 0.0),
        "ballL": (hip_x, ball_y, ball_z),
        "ballR": (-hip_x, ball_y, ball_z),
    }
    return {k: np.asarray(v, dtype=np.float64) for k, v in j.items()}


def rot_between(a: np.ndarray, b: np.ndarray) -> np.ndarray:
    a = a / (np.linalg.norm(a) + 1e-16)
    b = b / (np.linalg.norm(b) + 1e-16)
    v = np.cross(a, b)
    c = float(np.dot(a, b))
    if c > 0.999999:
        return np.eye(3)
    if c < -0.999999:
        # 180°: pick a perpendicular axis
        axis = np.array([1.0, 0.0, 0.0])
        if abs(a[0]) > 0.9:
            axis = np.array([0.0, 1.0, 0.0])
        axis = axis - a * np.dot(axis, a)
        axis = axis / (np.linalg.norm(axis) + 1e-16)
        K = np.array([[0, -axis[2], axis[1]], [axis[2], 0, -axis[0]], [-axis[1], axis[0], 0]])
        return np.eye(3) + 2 * K @ K
    s = np.linalg.norm(v)
    K = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]])
    return np.eye(3) + K + K @ K * ((1 - c) / (s * s + 1e-16))


def axial_map(verts: np.ndarray, src_a: np.ndarray, src_b: np.ndarray, dst_a: np.ndarray, dst_b: np.ndarray) -> np.ndarray:
    """Map src_a→dst_a and src_b→dst_b; scale only along the shaft, keep girth."""
    u = src_b - src_a
    v = dst_b - dst_a
    lu = float(np.linalg.norm(u))
    lv = float(np.linalg.norm(v))
    if lu < 1e-8 or lv < 1e-8:
        return verts + (dst_a - src_a)
    un = u / lu
    vn = v / lv
    R = rot_between(un, vn)
    rel = verts - src_a
    t = rel @ un
    radial = rel - t[:, None] * un
    return dst_a + (t * (lv / lu))[:, None] * vn + radial @ R.T


def end_centroids(verts: np.ndarray, axis: np.ndarray | None = None, frac: float = 0.12):
    """Return (centroid of low end, centroid of high end) along PCA/axis."""
    c = verts.mean(0)
    if axis is None:
        _, _, vt = np.linalg.svd(verts - c, full_matrices=False)
        axis = vt[0]
    t = (verts - c) @ axis
    lo = verts[t <= np.quantile(t, frac)].mean(0)
    hi = verts[t >= np.quantile(t, 1 - frac)].mean(0)
    return lo, hi, axis


def by_english(meshes: dict, pred) -> list:
    out = []
    for fj, (fma, name, v, fcs) in meshes.items():
        if pred(name.lower()):
            out.append((fj, fma, name, v, fcs))
    return out


def apply_group(items, fn):
    for fj, fma, name, v, fcs in items:
        fn(v)


def pelvic_inlet_ml(left: np.ndarray, right: np.ndarray) -> float:
    """Rough mediolateral inlet: distance between the most medial verts of each hip bone in the mid-height band."""
    def medial_x(v, sign):
        y0, y1 = np.quantile(v[:, 1], [0.35, 0.7])
        band = (v[:, 1] >= y0) & (v[:, 1] <= y1)
        xs = v[band, 0]
        return xs.min() if sign > 0 else xs.max()
    return float(medial_x(left, 1) - medial_x(right, -1))


def fit(meshes: dict) -> dict:
    """In-place regional fit. `meshes` values are (fma, name, verts, faces)."""
    J = mannk_joints()
    log = {}

    def verts_named(*needles, exact=False):
        def pred(n):
            if exact:
                return n in needles or any(n == s for s in needles)
            return any(s in n for s in needles)
        return by_english(meshes, pred)

    def first(name):
        hits = verts_named(name, exact=True)
        if not hits:
            hits = verts_named(name)
        return hits[0][3] if hits else None

    # ---- landmarks on the stature-scaled male mesh ----
    femur_l = first("left femur")
    femur_r = first("right femur")
    tibia_l = first("left tibia")
    tibia_r = first("right tibia")
    fib_l = first("left fibula")
    fib_r = first("right fibula")
    hum_l = first("left humerus")
    hum_r = first("right humerus")
    ulna_l = first("left ulna")
    ulna_r = first("right ulna")
    rad_l = first("left radius")
    rad_r = first("right radius")
    hip_l = first("left hip bone")
    hip_r = first("right hip bone")
    sacrum = first("sacrum")
    clav_l = first("left clavicle")
    clav_r = first("right clavicle")
    scap_l = first("left scapula")
    scap_r = first("right scapula")

    def long_ends(v, proximal_towards):
        lo, hi, axis = end_centroids(v)
        # lo/hi are along an arbitrary PCA sign; pick the end closer to a target as proximal.
        if np.linalg.norm(lo - proximal_towards) <= np.linalg.norm(hi - proximal_towards):
            return lo, hi
        return hi, lo

    head_l, dist_l = long_ends(femur_l, J["hipL"])
    head_r, dist_r = long_ends(femur_r, J["hipR"])

    # Acetabulum: hip-bone verts nearest the (current) femoral head.
    def acetabulum(hip, head):
        d = np.linalg.norm(hip - head, axis=1)
        keep = d <= np.quantile(d, 0.08)
        return hip[keep].mean(0)

    ac_l = acetabulum(hip_l, head_l)
    ac_r = acetabulum(hip_r, head_r)
    log["pre_biiliac_mm"] = float((hip_l[:, 0].max() - hip_r[:, 0].min()) * 1000)
    log["pre_iliac_ap_mm"] = float(((hip_l[:, 2].max() - hip_l[:, 2].min()) + (hip_r[:, 2].max() - hip_r[:, 2].min())) / 2 * 1000)
    log["pre_innominate_h_mm"] = float(((hip_l[:, 1].max() - hip_l[:, 1].min()) + (hip_r[:, 1].max() - hip_r[:, 1].min())) / 2 * 1000)
    log["pre_inlet_ml_mm"] = pelvic_inlet_ml(hip_l, hip_r) * 1000
    log["pre_femur_l_mm"] = float(np.linalg.norm(dist_l - head_l) * 1000)
    log["pre_acetabulum_L"] = ac_l.tolist()

    # ---- pelvis: scale to published female osteology, then seat acetabula on the hip joints ----
    pelvis_items = verts_named("hip bone", "sacrum", "coccyx")
    # Scale about the mid-acetabular point.
    mid_ac = 0.5 * (ac_l + ac_r)
    xspan = hip_l[:, 0].max() - hip_r[:, 0].min()
    ap = 0.5 * ((hip_l[:, 2].max() - hip_l[:, 2].min()) + (hip_r[:, 2].max() - hip_r[:, 2].min()))
    hgt = 0.5 * ((hip_l[:, 1].max() - hip_l[:, 1].min()) + (hip_r[:, 1].max() - hip_r[:, 1].min()))
    sx = BICRISTAL / max(xspan, 1e-6)
    sz = ILIAC_AP / max(ap, 1e-6)
    sy = INNOMINATE_H / max(hgt, 1e-6)
    # Keep scale modest; clamp so a bad AABB cannot explode a mesh.
    sx, sy, sz = (float(np.clip(s, 0.85, 1.25)) for s in (sx, sy, sz))
    S = np.array([sx, sy, sz])
    for _, _, _, v, _ in pelvis_items:
        v[:] = mid_ac + (v - mid_ac) * S
    ac_l = mid_ac + (ac_l - mid_ac) * S
    ac_r = mid_ac + (ac_r - mid_ac) * S
    # Seat the pelvis in Y and Z so the acetabula share the hip-joint height and
    # the mid-coronal plane. Do *not* spread the ilia in X: the rig places the
    # hip joints at ±bicristal/2 (stance width), which is wider than the
    # anatomical inter-acetabular distance. Spreading to those joints would
    # push bi-iliac past the ANSUR hip breadth and out of the skin.
    delta_l = J["hipL"] - ac_l
    delta_r = J["hipR"] - ac_r
    common = 0.5 * (delta_l + delta_r)
    common[0] = 0.0  # keep bicristal; only sit Y/Z
    for _, _, _, v, _ in pelvis_items:
        v[:] = v + common
    ac_l = ac_l + common
    ac_r = ac_r + common
    log["pelvis_scale"] = {"sx": sx, "sy": sy, "sz": sz}
    log["post_biiliac_mm"] = float((hip_l[:, 0].max() - hip_r[:, 0].min()) * 1000)
    log["post_iliac_ap_mm"] = float(((hip_l[:, 2].max() - hip_l[:, 2].min()) + (hip_r[:, 2].max() - hip_r[:, 2].min())) / 2 * 1000)
    log["post_innominate_h_mm"] = float(((hip_l[:, 1].max() - hip_l[:, 1].min()) + (hip_r[:, 1].max() - hip_r[:, 1].min())) / 2 * 1000)
    log["post_inlet_ml_mm"] = pelvic_inlet_ml(hip_l, hip_r) * 1000
    if sacrum is not None:
        log["post_sacrum_w_mm"] = float((sacrum[:, 0].max() - sacrum[:, 0].min()) * 1000)
        log["post_sacrum_h_mm"] = float((sacrum[:, 1].max() - sacrum[:, 1].min()) * 1000)

    # ---- femurs: head → hip joint, distal → knee joint (axial) ----
    def snap_long(v, proximal_ref, dst_a, dst_b):
        prox, dist = long_ends(v, proximal_ref)
        v[:] = axial_map(v, prox, dist, dst_a, dst_b)
        return float(np.linalg.norm(dst_b - dst_a) * 1000)

    log["femur_l_span_mm"] = snap_long(femur_l, J["hipL"], J["hipL"], J["kneeL"])
    log["femur_r_span_mm"] = snap_long(femur_r, J["hipR"], J["hipR"], J["kneeR"])
    log["deleva_thigh_mm"] = seg("thigh") * 1000
    log["catalog_femur_mm"] = BONE_FEMUR * 1000

    # Patella, tibia, fibula
    for side, tibia, fib, knee, ankle in (
        ("L", tibia_l, fib_l, J["kneeL"], J["ankleL"]),
        ("R", tibia_r, fib_r, J["kneeR"], J["ankleR"]),
    ):
        if tibia is not None:
            log[f"tibia_{side}_span_mm"] = snap_long(tibia, knee, knee, ankle)
        if fib is not None:
            snap_long(fib, knee, knee, ankle)
    for _, _, name, v, _ in verts_named("patella"):
        knee = J["kneeL"] if "left" in name.lower() else J["kneeR"]
        # Keep shape; sit the centroid just anterior to the knee axis.
        c = v.mean(0)
        target = knee + np.array([0.0, 0.01, 0.03])
        v[:] = v + (target - c)
    log["deleva_shank_mm"] = seg("shank") * 1000
    log["catalog_tibia_mm"] = BONE_TIBIA * 1000

    # ---- feet: sole on the floor, heel-to-toe toward ANSUR foot length, ankle/ball joints ----
    def fit_foot(side: str):
        tag = "left" if side == "L" else "right"
        ankle = J[f"ankle{side}"]
        ball = J[f"ball{side}"]
        def foot_pred(n, tag=tag):
            if tag not in n:
                return False
            return any(s in n for s in ("calcaneus", "talus", "navicular", "cuboid", "cuneiform",
                                        "metatarsal", "toe", "tarsal", "sesamoid"))
        items = by_english(meshes, foot_pred)
        if not items:
            return
        allv = np.vstack([v for _, _, _, v, _ in items])
        # Translate so the highest tarsal (talus/trochlea ~ ankle) is near the ankle joint,
        # then drop so the sole sits on y=0, and scale Z so heel-to-toe ≈ FOOT_LENGTH.
        # Use current ankle-neighbour verts (talus/calcaneus) to seat X/Z under the ankle.
        tarsal = verts_named(f"{tag} talus", f"{tag} calcaneus")
        if tarsal:
            tv = np.vstack([v for _, _, _, v, _ in tarsal])
            # the superior centroid of talus
            yq = np.quantile(tv[:, 1], 0.85)
            top = tv[tv[:, 1] >= yq].mean(0)
            delta = ankle - top
            delta[1] = 0  # vertical handled by sole
            for _, _, _, v, _ in items:
                v[:] = v + delta
        allv = np.vstack([v for _, _, _, v, _ in items])
        y0 = allv[:, 1].min()
        for _, _, _, v, _ in items:
            v[:, 1] -= y0
        allv = np.vstack([v for _, _, _, v, _ in items])
        zmin, zmax = allv[:, 2].min(), allv[:, 2].max()
        length = zmax - zmin
        if length > 1e-4:
            sz = float(np.clip(FOOT_LENGTH / length, 0.85, 1.2))
            # Scale Z about the ankle z so the heel/toe grow from the joint.
            zc = ankle[2]
            for _, _, _, v, _ in items:
                v[:, 2] = zc + (v[:, 2] - zc) * sz
        log[f"foot_{side}_length_mm"] = float((np.vstack([v for _, _, _, v, _ in items])[:, 2].max() - np.vstack([v for _, _, _, v, _ in items])[:, 2].min()) * 1000)

    fit_foot("L")
    fit_foot("R")

    # ---- ribcage: lateral scale to ANSUR chest breadth about the midline ----
    rib_items = verts_named("rib", "sternum", "manubrium", "xiphoid", "thoracic vertebra")
    if rib_items:
        rv = np.vstack([v for _, _, _, v, _ in rib_items])
        xspan = rv[:, 0].max() - rv[:, 0].min()
        sx = float(np.clip(CHEST_BREADTH / max(xspan, 1e-6), 0.9, 1.15))
        # Hold the posterior surface (min z) so the back stays in the skin,
        # and scale X about x=0. Do not scale Z to chest depth (that includes bust).
        for _, _, _, v, _ in rib_items:
            v[:, 0] *= sx
        log["ribcage_sx"] = sx
        log["pre_rib_x_mm"] = float(xspan * 1000)
        log["post_rib_x_mm"] = float((np.vstack([v for _, _, _, v, _ in rib_items])[:, 0].max() - np.vstack([v for _, _, _, v, _ in rib_items])[:, 0].min()) * 1000)

    # ---- shoulder girdle: clavicle length + glenoid / acromion at the shoulder joint ----
    def glenoid(scap, hum_head):
        d = np.linalg.norm(scap - hum_head, axis=1)
        keep = d <= np.quantile(d, 0.08)
        return scap[keep].mean(0)

    if hum_l is not None and scap_l is not None:
        hhead_l, _ = long_ends(hum_l, J["shoulderL"])
        g_l = glenoid(scap_l, hhead_l)
        # Move scapula so glenoid goes to the shoulder joint (slightly medial of the acromion).
        # A pure translation of each scapula/clavicle toward the joint.
        for _, _, _, v, _ in verts_named("left scapula"):
            v[:] = v + (J["shoulderL"] - g_l)
        if clav_l is not None:
            lo, hi, _ = end_centroids(clav_l)
            sternal, acrom = (lo, hi) if lo[0] < hi[0] else (hi, lo)
            manub = first("manubrium")
            if manub is not None:
                # Lateral-superior corner of the manubrium as a stand-in for the SC joint.
                sc = np.array([max(manub[:, 0].max(), 0.02), np.quantile(manub[:, 1], 0.7), manub[:, 2].mean()])
            else:
                sc = np.array([0.025, J["shoulderL"][1] + 0.02, 0.02])
            direction = J["shoulderL"] - sc
            ln = np.linalg.norm(direction)
            ac_target = J["shoulderL"] if ln < 1e-6 else sc + direction / ln * CLAVICLE_L
            clav_l[:] = axial_map(clav_l, sternal, acrom, sc, ac_target)
            log["clavicle_l_mm"] = float(np.linalg.norm(ac_target - sc) * 1000)

    if hum_r is not None and scap_r is not None:
        hhead_r, _ = long_ends(hum_r, J["shoulderR"])
        g_r = glenoid(scap_r, hhead_r)
        for _, _, _, v, _ in verts_named("right scapula"):
            v[:] = v + (J["shoulderR"] - g_r)
        if clav_r is not None:
            lo, hi, _ = end_centroids(clav_r)
            sternal, acrom = (lo, hi) if lo[0] > hi[0] else (hi, lo)
            manub = first("manubrium")
            if manub is not None:
                sc = np.array([min(manub[:, 0].min(), -0.02), np.quantile(manub[:, 1], 0.7), manub[:, 2].mean()])
            else:
                sc = np.array([-0.025, J["shoulderR"][1] + 0.02, 0.02])
            direction = J["shoulderR"] - sc
            ln = np.linalg.norm(direction)
            ac_target = J["shoulderR"] if ln < 1e-6 else sc + direction / ln * CLAVICLE_L
            clav_r[:] = axial_map(clav_r, sternal, acrom, sc, ac_target)
            log["clavicle_r_mm"] = float(np.linalg.norm(ac_target - sc) * 1000)

    # ---- arms: humerus, radius, ulna, hand ----
    if hum_l is not None:
        log["humerus_l_span_mm"] = snap_long(hum_l, J["shoulderL"], J["shoulderL"], J["elbowL"])
    if hum_r is not None:
        log["humerus_r_span_mm"] = snap_long(hum_r, J["shoulderR"], J["shoulderR"], J["elbowR"])
    log["deleva_uarm_mm"] = seg("uarm") * 1000
    log["catalog_humerus_mm"] = BONE_HUMERUS * 1000
    for bone, side, a, b in (
        (ulna_l, "L", J["elbowL"], J["wristL"]),
        (ulna_r, "R", J["elbowR"], J["wristR"]),
        (rad_l, "L", J["elbowL"], J["wristL"]),
        (rad_r, "R", J["elbowR"], J["wristR"]),
    ):
        if bone is not None:
            snap_long(bone, a, a, b)
    log["deleva_farm_mm"] = seg("farm") * 1000

    def fit_hand(side: str):
        tag = "left" if side == "L" else "right"
        wrist = J[f"wrist{side}"]
        def hand_pred(n, tag=tag):
            if tag not in n or "toe" in n:
                return False
            return any(s in n for s in ("scaphoid", "lunate", "triquetr", "pisiform", "hamate",
                                        "capitate", "trapez", "metacarpal", "phalanx", "thumb"))
        items = by_english(meshes, hand_pred)
        if not items:
            return
        allv = np.vstack([v for _, _, _, v, _ in items])
        # Proximal (low |y - wrist| among carpals) to the wrist joint.
        carpal = [v for _, _, n, v, _ in items if any(k in n.lower() for k in ("scaphoid", "lunate", "triquetr", "pisiform", "hamate", "capitate", "trapez"))]
        if carpal:
            cv = np.vstack(carpal)
            c = cv.mean(0)
            delta = wrist - c
            # Keep a slight distal offset so carpals hang off the wrist, not around it.
            delta[1] -= 0.01
            for _, _, _, v, _ in items:
                v[:] = v + delta
    fit_hand("L")
    fit_hand("R")

    # Preserve crown height. Never lift the whole skeleton (that would change
    # ANSUR stature). Only report stray verts below the sole.
    lowest = []
    for _, name, v, _ in meshes.values():
        lowest.append((float(v[:, 1].min()), name))
    lowest.sort()
    log["lowest_bones"] = [(round(y * 1000, 2), n) for y, n in lowest[:6]]
    allv = np.vstack([t[2] for t in meshes.values()])
    log["final_ymin_m"] = float(allv[:, 1].min())
    log["final_ymax_m"] = float(allv[:, 1].max())
    log["final_stature_m"] = log["final_ymax_m"] - log["final_ymin_m"]
    return log


# ---------------------------------------------------------------------------
# Soft-tissue margins (metres). All values are published means, applied as
# the distance from the MakeHuman skin surface to the bone surface.
# ---------------------------------------------------------------------------
SOFT_TISSUE_M = {
    # Lemon, Kelly, Gappy, Meram & Paxton 2021, Wayne State SOM Medical
    # Student Research Symposium. CT, sternal IO site 1.5 cm below the
    # sternal notch, women n=21, BMI 18.5–25. Measurement A (skin surface
    # to anterior sternal cortex) 12.98 ± 5.96 mm.
    # https://digitalcommons.wayne.edu/som_srs/70
    "sternum": 0.01298,
    # De Greef, Claes, Vandermeulen, Mollemans, Suetens & Willems 2006,
    # Forensic Sci. Int. 159S: S126–S146. Ultrasound, Caucasian women
    # 18–29 y, BMI 20–25, n=149 (Table 2a).
    "end_of_nasal": 0.0026,
    "frontal_eminence": 0.0039,
    "glabella": 0.0051,
    "nasion": 0.0063,
    "lateral_nasal": 0.0037,
    "suborbital": 0.0094,
    "mid_philtrum": 0.0098,
    "mental_eminence": 0.0096,
    "beneath_chin": 0.0056,
    # Nass, Hennig & van Treek 1999, "The thickness of the heel pad
    # loaded by bodyweight in obese and normal-weight adults." Ultrasound,
    # women n=18, heel pad at 100% bodyweight 9.1 ± 1.7 mm (unloaded
    # 15.2 ± 2.1 mm). The figure is in a standing rest pose, so the
    # loaded mean is the target.
    "heel_loaded": 0.0091,
    # Serup 1984, Acta Derm. Venereol. 64: 35–40. 15 MHz ultrasound,
    # 22 healthy women. Skin-to-phalanx distance on the extensor aspect
    # of the third finger: middle phalanx 1.7 mm (range 1.3–2.2),
    # proximal phalanx 1.6 mm (range 1.2–2.0). The middle-phalanx mean
    # is used for the dorsal hand and fingers.
    "finger_dorsal": 0.0017,
}


def load_mhs1(path):
    """MakeHuman skin (MHS1): positions, packed normals, joint weights, faces.

    Returns pos, faces, normals, primary_joint (uint8, index into the 19
    SKIN_BONES used by the packed asset / src/model/body-skin.ts).
    """
    import struct
    from pathlib import Path as _P
    path = _P(path)
    raw = path.read_bytes()
    if raw[:4] != b"MHS1":
        raise SystemExit(f"bad skin magic in {path}")
    n, ni, nb = struct.unpack_from("<III", raw, 4)
    off = 36
    pos = np.frombuffer(raw, dtype="<f4", count=n * 3, offset=off).reshape(n, 3).copy()
    off += n * 3 * 4
    nrm = np.frombuffer(raw, dtype="<f4", count=n * 3, offset=off).reshape(n, 3).copy()
    off += n * 3 * 4
    skin_index = np.frombuffer(raw, dtype=np.uint8, count=n * 4, offset=off).reshape(n, 4)
    off += n * 4
    skin_w = np.frombuffer(raw, dtype="<u2", count=n * 4, offset=off).reshape(n, 4).astype(np.float64)
    off += n * 4 * 2
    faces = np.frombuffer(raw, dtype="<u2", count=ni, offset=off).reshape(-1, 3).astype(np.int64)
    primary = skin_index[np.arange(n), np.argmax(skin_w, axis=1)]
    return pos, faces, nrm, primary


def _skin_normals(verts, faces):
    nrm = np.zeros_like(verts, dtype=np.float64)
    tri = verts[faces]
    fn = np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0])
    np.add.at(nrm, faces[:, 0], fn)
    np.add.at(nrm, faces[:, 1], fn)
    np.add.at(nrm, faces[:, 2], fn)
    lens = np.linalg.norm(nrm, axis=1, keepdims=True)
    nrm = nrm / np.maximum(lens, 1e-12)
    # Outward: the most anterior skin vert should have +Z normal.
    front = int(np.argmax(verts[:, 2]))
    if nrm[front, 2] < 0:
        nrm = -nrm
    return nrm


# Parallel to src/model/body-skin.ts SKIN_BONES (MHS1 skinIndex).
SKIN_JOINT = {
    "pelvis": 0, "lumbar": 1, "thoracic": 2, "neck": 3, "head": 4,
    "shoulderL": 5, "elbowL": 6, "wristL": 7,
    "shoulderR": 8, "elbowR": 9, "wristR": 10,
    "hipL": 11, "kneeL": 12, "ankleL": 13, "ballL": 14,
    "hipR": 15, "kneeR": 16, "ankleR": 17, "ballR": 18,
}


class _SkinQuery:
    """Nearest skin vertex + outward normal, hashed on a 15 mm grid."""

    def __init__(self, verts, faces, cell=0.015, normals=None, ensure_outward=True):
        self.V = verts
        self.N = normals if normals is not None else _skin_normals(verts, faces)
        if ensure_outward and len(verts):
            front = int(np.argmax(verts[:, 2]))
            if self.N[front, 2] < 0:
                self.N = -self.N
        self.cell = cell
        self.inv = 1.0 / cell
        self.grid = defaultdict(list)
        q = np.floor(verts * self.inv).astype(int)
        for i, key in enumerate(map(tuple, q)):
            self.grid[key].append(i)

    def _candidates(self, p, ring=1):
        q = np.floor(p * self.inv).astype(int)
        ids = []
        for dx in range(-ring, ring + 1):
            for dy in range(-ring, ring + 1):
                for dz in range(-ring, ring + 1):
                    ids.extend(self.grid.get((int(q[0] + dx), int(q[1] + dy), int(q[2] + dz)), ()))
        return ids

    def nearest(self, p):
        ids = self._candidates(p, 1)
        if len(ids) < 3:
            ids = self._candidates(p, 2)
        if len(ids) < 1:
            ids = self._candidates(p, 4)
        if not ids:
            d = np.linalg.norm(self.V - p, axis=1)
            i = int(np.argmin(d))
            return i, self.V[i], self.N[i]
        pts = self.V[ids]
        j = int(np.argmin(np.einsum("ij,ij->i", pts - p, pts - p)))
        i = ids[j]
        return i, self.V[i], self.N[i]


def _region_query(verts, faces, normals, mask, flip_centroid=True):
    """Skin-query on a joint-bound region; normals point away from the region centroid."""
    if mask is None or int(np.count_nonzero(mask)) < 12:
        return _SkinQuery(verts, faces, normals=normals, ensure_outward=True)
    V = verts[mask]
    N = np.asarray(normals[mask], dtype=np.float64).copy()
    if flip_centroid and len(V):
        c = V.mean(0)
        dots = np.einsum("ij,ij->i", N, V - c)
        N[dots < 0] *= -1
    return _SkinQuery(V, None, normals=N, ensure_outward=False)


def build_skin_queries(verts, faces, normals, primary):
    """Regional skin queries + vertex sets so a hanging arm cannot drag a bone.

    Returns (queries, regions) where regions[k] is the skin verts of that region
    (used by the cross-section envelope, which is the poke test that does not
    confuse the opposite side of a limb with an exit).
    """
    def mask_of(names, extra=None):
        m = np.isin(primary, [SKIN_JOINT[n] for n in names])
        if extra is not None:
            m = m & extra
        return m

    def q(names, extra=None):
        return _region_query(verts, faces, normals, mask_of(names, extra))

    def vof(names, extra=None):
        m = mask_of(names, extra)
        return verts[m] if np.any(m) else verts[:0]

    y = verts[:, 1]
    ax = np.abs(verts[:, 0])
    specs = {
        "torso": (["pelvis", "lumbar", "thoracic", "neck"], None),
        "head": (["neck", "head"], None),
        "handL": (["wristL"], None),
        "handR": (["wristR"], None),
        "armL": (["shoulderL", "elbowL", "wristL"], None),
        "armR": (["shoulderR", "elbowR", "wristR"], None),
        "legL": (["hipL", "kneeL", "ankleL"], None),
        "legR": (["hipR", "kneeR", "ankleR"], None),
        # Hindfoot-only set (no toe cloud) so the centroid stays in the ankle.
        "hindL": (["ankleL"], None),
        "hindR": (["ankleR"], None),
        "footL": (["ankleL", "ballL"], None),
        "footR": (["ankleR", "ballR"], None),
        "girdle": (["thoracic", "neck", "shoulderL", "shoulderR"], y >= 1.18),
        "neck": (["neck", "head", "thoracic"], (ax < 0.12) & (y > 1.20)),
    }
    queries = {k: q(*spec) for k, spec in specs.items()}
    regions = {k: vof(*spec) for k, spec in specs.items()}
    return queries, regions


def _midshaft_mask(verts, frac=0.18):
    """True on the middle of the bone; articular ends are frozen."""
    ext = verts.max(0) - verts.min(0)
    axis = int(np.argmax(ext))
    lo, hi = float(verts[:, axis].min()), float(verts[:, axis].max())
    span = hi - lo
    if span < 1e-4:
        return np.ones(len(verts), dtype=bool)
    return (verts[:, axis] > lo + frac * span) & (verts[:, axis] < hi - frac * span)


def _midline_front_z(skin, y, half=0.03):
    """Anterior skin at the sternal midline (not the bust peak)."""
    sl = skin[(np.abs(skin[:, 1] - y) < 0.02) & (np.abs(skin[:, 0]) < half)]
    if len(sl) < 4:
        sl = skin[(np.abs(skin[:, 1] - y) < 0.03) & (np.abs(skin[:, 0]) < 0.05)]
    if len(sl) < 1:
        return None
    return float(sl[:, 2].max())


def _cap_sternal_z(verts, skin, margin):
    """Hard anterior cap: z <= midline skin z − cited sternal soft-tissue depth."""
    n_moved = 0
    max_p = 0.0
    out = verts
    for i, p in enumerate(out):
        zf = _midline_front_z(skin, float(p[1]))
        if zf is None:
            continue
        cap = zf - margin
        if p[2] > cap:
            pull = float(p[2] - cap)
            out[i, 2] = cap
            n_moved += 1
            if pull > max_p:
                max_p = pull
    return n_moved, max_p




def _local_front_z(skin, x, y, x_win=0.03, y_win=0.02):
    sl = skin[(np.abs(skin[:, 1] - y) <= y_win) & (np.abs(skin[:, 0] - x) <= x_win)]
    if len(sl) < 3:
        sl = skin[(np.abs(skin[:, 1] - y) <= y_win * 1.5) & (np.abs(skin[:, 0] - x) <= x_win * 1.5)]
    if len(sl) < 1:
        return None
    return float(sl[:, 2].max())


def _cap_anterior_z(verts, skin, margin, mask=None):
    """Cap z to the local skin front minus margin (used for the medial clavicle)."""
    n_moved = 0
    max_p = 0.0
    sel = np.arange(len(verts)) if mask is None else np.nonzero(mask)[0]
    for i in sel:
        zf = _local_front_z(skin, float(verts[i, 0]), float(verts[i, 1]))
        if zf is None:
            continue
        cap = zf - margin
        if verts[i, 2] > cap:
            pull = float(verts[i, 2] - cap)
            verts[i, 2] = cap
            n_moved += 1
            if pull > max_p:
                max_p = pull
    return n_moved, max_p


def pull_inside_envelope(verts, skin, margin, mask=None, max_pull=0.040, y_win=0.02,
                         min_slice=6, axis="xz"):
    """Pull verts that sit past the regional skin envelope back along the slice radius.

    At each height, the skin slice in the XZ plane defines a radial envelope
    around the slice centroid. A vert with radius > r_skin − margin is pulled
    inward, up to `max_pull`. This catches large anterior pokes (the nearest-
    vertex test skips them when they are farther than max_dist) and does not
    treat the opposite side of a limb as an exit.

    `axis` is "xz" (default, radial in the slice) or "z" (anterior/posterior
    component only). "z" is used on facial bones so a leftover poke cannot
    collapse bizygomatic breadth or interpupillary distance.
    """
    out = verts.copy()
    n_moved = 0
    max_p = 0.0
    if skin is None or len(skin) < 8:
        return out, 0, 0.0
    sel = np.arange(len(verts)) if mask is None else np.nonzero(mask)[0]
    # Bin skin by 10 mm in Y for speed.
    cell = 0.01
    inv = 1.0 / cell
    bins = {}
    keys = np.floor(skin[:, 1] * inv).astype(int)
    for i, k in enumerate(keys):
        bins.setdefault(int(k), []).append(i)
    for i in sel:
        p = out[i]
        k0 = int(np.floor(p[1] * inv))
        ring = max(1, int(np.ceil(y_win / cell)))
        ids = []
        for k in range(k0 - ring, k0 + ring + 1):
            ids.extend(bins.get(k, ()))
        if len(ids) < min_slice:
            continue
        sl = skin[ids]
        sl = sl[np.abs(sl[:, 1] - p[1]) <= y_win]
        if len(sl) < min_slice:
            continue
        c = sl[:, [0, 2]].mean(axis=0)
        v = np.array([p[0] - c[0], p[2] - c[1]], dtype=np.float64)
        rn = float(np.linalg.norm(v))
        if rn < 1e-6:
            continue
        vhat = v / rn
        rel = sl[:, [0, 2]] - c
        r_s = float(np.max(rel @ vhat))
        target = r_s - margin
        if rn > target:
            pull = min(rn - target, max_pull)
            if pull <= 1e-7:
                continue
            if axis == "z":
                out[i, 2] -= vhat[1] * pull
            else:
                out[i, 0] -= vhat[0] * pull
                out[i, 2] -= vhat[1] * pull
            n_moved += 1
            if pull > max_p:
                max_p = pull
    return out, n_moved, max_p


def required_z_pull(verts, skin, margins, y_win=0.02, min_slice=6, max_pull=0.008):
    """Per-vertex AP (Z) pull needed to sit inside the skin envelope, metres.

    Same slice-envelope test as pull_inside_envelope(..., axis="z"), but the
    values are not applied. `margins` is a scalar or a per-vertex array.
    """
    req = np.zeros(len(verts), dtype=np.float64)
    if skin is None or len(skin) < 8:
        return req
    if np.isscalar(margins):
        margins = np.full(len(verts), float(margins))
    cell = 0.01
    inv = 1.0 / cell
    bins = {}
    keys = np.floor(skin[:, 1] * inv).astype(int)
    for i, k in enumerate(keys):
        bins.setdefault(int(k), []).append(i)
    ring = max(1, int(np.ceil(y_win / cell)))
    for i in range(len(verts)):
        p = verts[i]
        k0 = int(np.floor(p[1] * inv))
        ids = []
        for k in range(k0 - ring, k0 + ring + 1):
            ids.extend(bins.get(k, ()))
        if len(ids) < min_slice:
            continue
        sl = skin[ids]
        sl = sl[np.abs(sl[:, 1] - p[1]) <= y_win]
        if len(sl) < min_slice:
            continue
        c = sl[:, [0, 2]].mean(axis=0)
        v = np.array([p[0] - c[0], p[2] - c[1]], dtype=np.float64)
        rn = float(np.linalg.norm(v))
        if rn < 1e-6:
            continue
        vhat = v / rn
        rel = sl[:, [0, 2]] - c
        r_s = float(np.max(rel @ vhat))
        target = r_s - float(margins[i])
        if rn > target:
            pull = min(rn - target, max_pull)
            # axis="z": move only along the slice's Z component of the inward radial.
            req[i] = -vhat[1] * pull
    return req


def smooth_scalar_field(pts, values, sigma=0.055, cell=None):
    """Gaussian-smooth a scalar living on 3D points via a coarse grid blur."""
    if len(pts) == 0:
        return values.copy()
    if cell is None:
        cell = sigma * 0.4
    inv = 1.0 / cell
    keys = np.floor(pts * inv).astype(int)
    bins = {}
    for i, k in enumerate(keys):
        key = (int(k[0]), int(k[1]), int(k[2]))
        rec = bins.get(key)
        if rec is None:
            bins[key] = [float(values[i]), 1]
        else:
            rec[0] += float(values[i])
            rec[1] += 1
    ring = int(np.ceil(3.0 * sigma / cell))
    two_s2 = 2.0 * sigma * sigma
    kernel = []
    for dx in range(-ring, ring + 1):
        for dy in range(-ring, ring + 1):
            for dz in range(-ring, ring + 1):
                d2 = (dx * cell) ** 2 + (dy * cell) ** 2 + (dz * cell) ** 2
                kernel.append((dx, dy, dz, math.exp(-d2 / two_s2)))
    blurred = {}
    for (kx, ky, kz), (acc, cnt) in bins.items():
        mean = acc / cnt
        for dx, dy, dz, w in kernel:
            nk = (kx + dx, ky + dy, kz + dz)
            rec = blurred.get(nk)
            if rec is None:
                blurred[nk] = [w * mean, w]
            else:
                rec[0] += w * mean
                rec[1] += w
    out = np.empty(len(pts), dtype=np.float64)
    for i, k in enumerate(keys):
        rec = blurred.get((int(k[0]), int(k[1]), int(k[2])))
        out[i] = rec[0] / rec[1] if rec and rec[1] > 1e-18 else values[i]
    return out


def smooth_shared_z_pull(groups, skin, margin_list, max_pull=0.008, sigma=0.055):
    """Apply one low-frequency AP field to several meshes treated as one body.

    `groups` is a list of vertex arrays (views). `margin_list` is a matching
    list of scalars or per-vertex margin arrays. The field is built from every
    vertex together so sutures cannot stair-step independently. Returns
    (n_moved, max_abs_pull_m).
    """
    if not groups or skin is None or len(skin) < 8:
        return 0, 0.0
    chunks = []
    reqs = []
    for v, m in zip(groups, margin_list):
        reqs.append(required_z_pull(v, skin, m, max_pull=max_pull))
        chunks.append(v)
    pts = np.vstack(chunks)
    req = np.concatenate(reqs)
    if not np.any(np.abs(req) > 1e-7):
        return 0, 0.0
    field = smooth_scalar_field(pts, req, sigma=sigma)
    # Do not let the smooth overshoot the cap, and do not invent the opposite sign.
    field = np.clip(field, -max_pull, max_pull)
    field = np.where(req * field > 0, field, 0.0)
    n_moved = 0
    max_p = 0.0
    off = 0
    for v in groups:
        n = len(v)
        sl = field[off:off + n]
        hit = np.abs(sl) > 1e-7
        if np.any(hit):
            v[hit, 2] += sl[hit]
            n_moved += int(hit.sum())
            max_p = max(max_p, float(np.max(np.abs(sl))))
        off += n
    return n_moved, max_p


def _region_for_bone(name: str, regions: dict):
    n = name.lower()
    if any(s in n for s in ("sternum", "manubrium", "xiphoid")) or "rib" in n or "costal" in n:
        return regions["torso"]
    if "clavicle" in n:
        return regions["girdle"]
    if "scapula" in n:
        # Acromion lives under the deltoid, not under the chest wall alone.
        return np.vstack([regions["torso"], regions["girdle"]]) if len(regions["girdle"]) else regions["torso"]
    if any(s in n for s in ("nasal bone", "frontal bone", "maxilla", "mandible", "zygomatic")):
        return regions["head"]
    if any(s in n for s in ("atlas", "axis", "cervical")):
        return regions["neck"]
    left = "left" in n
    if any(s in n for s in ("scaphoid", "lunate", "triquetr", "pisiform", "hamate",
                            "capitate", "trapez", "metacarpal", "phalanx")) and "toe" not in n:
        return regions["handL"] if left else regions["handR"]
    if "thumb" in n:
        return regions["handL"] if left else regions["handR"]
    if any(s in n for s in ("calcaneus", "talus", "navicular", "cuboid", "cuneiform")):
        return regions["hindL"] if left else regions["hindR"]
    if any(s in n for s in ("metatarsal", "toe", "tarsal", "sesamoid")):
        return regions["footL"] if left else regions["footR"]
    if any(s in n for s in ("humerus", "radius", "ulna")):
        return regions["armL"] if left else regions["armR"]
    if any(s in n for s in ("femur", "tibia", "fibula", "patella")):
        return regions["legL"] if left else regions["legR"]
    return None


def _clamp_to_skin(verts, query: _SkinQuery, margin, mask=None,
                   max_dist=0.025, max_pull=0.020, min_align=0.4,
                   no_expand_x=False):
    """Pull verts that sit closer to the skin than `margin` (or outside).

    Only the local skin is trusted: the nearest skin vertex must be within
    `max_dist`, and (p − skin) must align with the outward normal so a
    far surface (the other leg, a hanging hand, the oral cavity) cannot
    drag a bone across the body. Pull is capped at `max_pull`.
    `no_expand_x` refuses a correction that would increase |x| (keeps the
    published thoracic breadth from being pushed into the arm).
    """
    out = verts.copy()
    n_moved = 0
    max_p = 0.0
    sel = np.arange(len(verts)) if mask is None else np.nonzero(mask)[0]
    for i in sel:
        _, sp, n = query.nearest(out[i])
        delta = out[i] - sp
        dist = float(np.linalg.norm(delta))
        if dist > max_dist or dist < 1e-9:
            continue
        d = float(np.dot(delta, n))
        align = d / dist
        if align < min_align and d <= 0:
            continue
        if d > -margin:
            pull = min(d + margin, max_pull)
            if pull <= 0:
                continue
            new = out[i] - n * pull
            if no_expand_x and abs(float(new[0])) > abs(float(out[i, 0])) + 1e-9:
                new = new.copy()
                new[0] = out[i, 0]
            if np.linalg.norm(new - out[i]) < 1e-7:
                continue
            out[i] = new
            n_moved += 1
            if pull > max_p:
                max_p = pull
    return out, n_moved, max_p


def _query_for_bone(name: str, queries: dict):
    n = name.lower()
    if any(s in n for s in ("sternum", "manubrium", "xiphoid")) or "rib" in n or "costal" in n:
        return queries["torso"]
    if "clavicle" in n:
        return queries["girdle"]
    if "scapula" in n:
        return queries["torso"]
    if any(s in n for s in ("nasal bone", "frontal bone", "maxilla", "mandible", "zygomatic")):
        return queries["head"]
    if any(s in n for s in ("atlas", "axis", "cervical")):
        return queries["neck"]
    left = "left" in n
    if any(s in n for s in ("scaphoid", "lunate", "triquetr", "pisiform", "hamate",
                            "capitate", "trapez", "metacarpal", "phalanx")) and "toe" not in n:
        return queries["handL"] if left else queries["handR"]
    if "thumb" in n:
        return queries["handL"] if left else queries["handR"]
    if any(s in n for s in ("calcaneus", "talus", "navicular", "cuboid", "cuneiform")):
        return queries["hindL"] if left else queries["hindR"]
    if any(s in n for s in ("metatarsal", "toe", "tarsal", "sesamoid")):
        return queries["footL"] if left else queries["footR"]
    if any(s in n for s in ("humerus", "radius", "ulna")):
        return queries["armL"] if left else queries["armR"]
    if any(s in n for s in ("femur", "tibia", "fibula", "patella")):
        return queries["legL"] if left else queries["legR"]
    return None


def safety_clamp_after_decimate(verts, name, skin_verts, queries, st=None, regions=None):
    """Tight, region-aware pull after decimation (cell centres can exit the skin).

    Articular ends of long bones stay frozen. The sternal group is recapped
    to the midline chest wall minus the cited Lemon depth. Envelope pull ≤ 8 mm.
    """
    if st is None:
        st = SOFT_TISSUE_M
    q = _query_for_bone(name, queries)
    n = name.lower()
    out = verts
    n_moved = 0
    max_p = 0.0
    if any(s in n for s in ("sternum", "manubrium", "xiphoid")):
        n1, p1 = _cap_sternal_z(out, skin_verts, st["sternum"])
        n_moved += n1
        max_p = max(max_p, p1)
    if "clavicle" in n and regions is not None:
        n1, p1 = _cap_anterior_z(out, regions["girdle"], st["sternum"])
        n_moved += n1
        max_p = max(max_p, p1)
    mask = None
    if any(s in n for s in ("femur", "tibia", "fibula", "humerus", "radius", "ulna")):
        mask = _midshaft_mask(out, 0.18)
    if "rib" in n or "costal" in n:
        mask = out[:, 2] >= 0.02
    margin = st["sternum"] if any(s in n for s in ("sternum", "manubrium", "xiphoid")) else 0.002
    if "calcaneus" in n:
        margin = st["heel_loaded"]
    if any(s in n for s in ("metacarpal", "phalanx", "thumb")) and "toe" not in n:
        margin = st["finger_dorsal"]
    if any(s in n for s in ("nasal bone",)):
        margin = st["end_of_nasal"]
    if "clavicle" in n:
        margin = st["sternum"]
    # The skull, hyoid and cervical column are seated by the rigid AP
    # translation plus one shared low-frequency leftover field. A
    # per-vertex post-decimate slam would terrace official sheets again.
    skip_vertex = any(s in n for s in (
        "frontal bone", "parietal", "occipital", "temporal bone", "temporal ",
        "sphenoid", "ethmoid", "zygomatic", "maxilla", "mandible", "nasal bone",
        "lacrimal", "vomer", "palatine", "concha", "incus", "malleus", "stapes",
        "inferior nasal", "atlas", "axis", "hyoid", "cervical vertebra",
    ))
    skin_reg = _region_for_bone(name, regions) if regions is not None else None
    if skin_reg is not None and len(skin_reg) and not skip_vertex:
        env_axis = "z" if any(s in n for s in ("nasal bone", "frontal bone", "maxilla", "mandible", "zygomatic")) else "xz"
        out, n2, p2 = pull_inside_envelope(out, skin_reg, margin, mask=mask, max_pull=0.008, y_win=0.02, axis=env_axis)
        n_moved += n2
        max_p = max(max_p, p2)
    if q is None or skip_vertex:
        return out, n_moved, max_p
    no_x = any(s in n for s in ("rib", "sternum", "manubrium", "xiphoid", "clavicle", "costal"))
    out, n3, p3 = _clamp_to_skin(
        out, q, margin, mask=mask, max_dist=0.012, max_pull=0.004,
        min_align=0.5, no_expand_x=no_x,
    )
    return out, n_moved + n3, max(max_p, p3)


def _is_rib_n(name: str, n: int) -> bool:
    ordinal = ("first", "second", "third", "fourth", "fifth", "sixth",
               "seventh", "eighth", "ninth", "tenth", "eleventh", "twelfth")
    if n < 1 or n > 12:
        return False
    token = ordinal[n - 1] + " rib"
    return token in name.lower()


def fit_inside_skin(meshes: dict, skin_verts, skin_faces, log: dict | None = None,
                    skin_normals=None, skin_primary=None, queries=None, regions=None) -> dict:
    """Seat poking bones inside the MakeHuman skin by the cited soft-tissue margins.

    In-place on `meshes` values (fma, name, verts, faces). The posterior
    rib/vertebral surface is held; the anterior cage is depth-fitted to the
    chest wall. The skull is rigidly seated in AP onto the MH head (De Greef
    glabella margin) with a cervical fade that holds C7; hyoid follows the
    fade at its vertebral height so it stays anterior to C3. Leftover skull
    poke is a single smooth low-frequency AP field (not a per-vertex clamp)
    so official sheets are not terraced and IPD is not crushed. Hands are first
    scaled about the wrist to the MH hand length. The standing heel uses
    the loaded plantar fat-pad thickness.
    """
    if log is None:
        log = {}
    if queries is None or regions is None:
        if skin_primary is not None:
            queries, regions = build_skin_queries(skin_verts, skin_faces, skin_normals, skin_primary)
        else:
            fallback = _SkinQuery(skin_verts, skin_faces, normals=skin_normals)
            keys = ("torso", "head", "handL", "handR", "armL", "armR",
                    "legL", "legR", "hindL", "hindR", "footL", "footR", "girdle", "neck")
            queries = {k: fallback for k in keys}
            regions = {k: skin_verts for k in keys}
    q_torso = queries["torso"]
    st = SOFT_TISSUE_M
    moved = {}

    def items_named(pred):
        return by_english(meshes, pred)

    # ---- anterior thoracic cage: height-dependent Z scale about the posterior
    # costal surface, then a per-vertex clamp. The AP target at each height is
    # the *midline* chest skin front (not the bust peak) minus the sternal IO
    # soft-tissue depth (Lemon et al. 2021). Lateral clamp uses torso-only
    # skin (arm/deltoid joints excluded) and is not allowed to widen the
    # published chest breadth.
    cage_pred = lambda n: (
        any(s in n for s in ("sternum", "manubrium", "xiphoid"))
        or any(_is_rib_n(n, k) for k in range(1, 6))
        or "costal" in n
    )
    cage_items = items_named(cage_pred)
    if cage_items:
        all_ribs = items_named(lambda n: "rib" in n or "thoracic vertebra" in n
                              or any(s in n for s in ("sternum", "manubrium", "xiphoid")))
        skin = skin_verts
        stations = []
        for y in np.arange(1.00, 1.40, 0.015):
            z_front = _midline_front_z(skin, y, half=0.03)
            if z_front is None:
                continue
            ribs_y = []
            for _, _, _, v, _ in all_ribs:
                sl = v[np.abs(v[:, 1] - y) < 0.02]
                if len(sl):
                    ribs_y.append(sl)
            if not ribs_y:
                continue
            stack = np.vstack(ribs_y)
            z_back = float(stack[:, 2].min())
            target = z_front - st["sternum"]
            z_ant = float(stack[:, 2].max())
            depth = z_ant - z_back
            s = 1.0
            if depth > 1e-4 and z_ant > target:
                s = float(np.clip((target - z_back) / depth, 0.45, 1.0))
            stations.append((y, z_back, s, z_front, target, z_ant))
        log["cage_skin_stations"] = [
            {"y": round(y, 3), "skin_front_mm": round(zf * 1000, 1), "target_mm": round(tg * 1000, 1),
             "bone_front_mm": round(za * 1000, 1), "scale": round(s, 3)}
            for y, _zb, s, zf, tg, za in stations
        ]

        def scale_z_at(y, z):
            if not stations:
                return z
            if y <= stations[0][0]:
                _y, zb, s, *_ = stations[0]
                return zb + (z - zb) * s
            if y >= stations[-1][0]:
                _y, zb, s, *_ = stations[-1]
                return zb + (z - zb) * s
            for i in range(1, len(stations)):
                if y <= stations[i][0]:
                    t = (y - stations[i - 1][0]) / max(stations[i][0] - stations[i - 1][0], 1e-9)
                    zb = stations[i - 1][1] + t * (stations[i][1] - stations[i - 1][1])
                    s = stations[i - 1][2] + t * (stations[i][2] - stations[i - 1][2])
                    return zb + (z - zb) * s
            return z

        for _, _, name, v, _ in cage_items:
            v[:, 2] = [scale_z_at(y, z) for y, z in zip(v[:, 1], v[:, 2])]
            # Anterior seating for the sternal group; ribs 1–5 only pull
            # leftovers (the Z-scale already set the cage depth).
            if any(s in name.lower() for s in ("sternum", "manubrium", "xiphoid")):
                v[:], n_moved, pull = _clamp_to_skin(
                    v, q_torso, st["sternum"], max_dist=0.030, max_pull=0.020,
                    no_expand_x=True,
                )
                n_cap, p_cap = _cap_sternal_z(v, skin_verts, st["sternum"])
                moved[name] = {"clamped": n_moved, "capped_z": n_cap,
                               "max_pull_mm": round(max(pull, p_cap) * 1000, 2), "kind": "cage"}
            else:
                # Envelope only the anterior wall; a full-slice envelope can
                # drag the posterior costal angle forward toward a breast-weighted centroid.
                ant = v[:, 2] >= 0.02
                v[:], n_env, p_env = pull_inside_envelope(
                    v, regions["torso"], 0.002, mask=ant, max_pull=0.015, y_win=0.02,
                )
                v[:], n_moved, pull = _clamp_to_skin(
                    v, q_torso, 0.002, max_dist=0.030, max_pull=0.012,
                    no_expand_x=True,
                )
                moved[name] = {"clamped": n_moved, "envelope": n_env,
                               "max_pull_mm": round(max(pull, p_env) * 1000, 2), "kind": "cage"}

    # Remaining ribs (6–12): seat to the torso envelope (2 mm numerical margin;
    # Lemon 2021 is a midline sternal depth, not a side-chest thickness).
    for _, _, name, v, _ in items_named(lambda n: any(_is_rib_n(n, k) for k in range(6, 13))):
        ant = v[:, 2] >= 0.02
        v[:], n_env, p_env = pull_inside_envelope(
            v, regions["torso"], 0.002, mask=ant, max_pull=0.015, y_win=0.02,
        )
        v[:], n_moved, pull = _clamp_to_skin(
            v, q_torso, 0.002, max_dist=0.025, max_pull=0.012, no_expand_x=True,
        )
        if n_env or n_moved:
            moved[name] = {"clamped": n_moved, "envelope": n_env,
                           "max_pull_mm": round(max(pull, p_env) * 1000, 2),
                           "kind": "cage_lower", "margin_mm": 2.0,
                           "note": "numerical; Lemon 2021 is a midline sternal depth, not used on the lateral wall"}

    # Clavicles: do not re-scale length (Ghorpade); only clamp verts that pierce.
    for _, _, name, v, _ in items_named(lambda n: "clavicle" in n):
        v[:], n_env, p_env = pull_inside_envelope(
            v, regions["girdle"], st["sternum"], max_pull=0.060, y_win=0.025,
        )
        v[:], n_moved, pull = _clamp_to_skin(
            v, queries["girdle"], st["sternum"], max_dist=0.030, max_pull=0.015,
            no_expand_x=True,
        )
        n_cap, p_cap = _cap_anterior_z(v, regions["girdle"], st["sternum"])
        moved[name] = {"clamped": n_moved, "envelope": n_env, "capped_z": n_cap,
                       "max_pull_mm": round(max(pull, p_env, p_cap) * 1000, 2), "kind": "clavicle"}

    # Scapulae: no cited scapular soft-tissue depth; pull only true outsides.
    for _, _, name, v, _ in items_named(lambda n: "scapula" in n):
        skin_sc = np.vstack([regions["torso"], regions["girdle"]]) if len(regions["girdle"]) else regions["torso"]
        v[:], n_env, p_env = pull_inside_envelope(v, skin_sc, 0.002, max_pull=0.025, y_win=0.02)
        v[:], n_moved, pull = _clamp_to_skin(
            v, queries["girdle"], 0.002, max_dist=0.025, max_pull=0.012, no_expand_x=True,
        )
        if n_env or n_moved:
            moved[name] = {"clamped": n_moved, "envelope": n_env,
                           "max_pull_mm": round(max(pull, p_env) * 1000, 2),
                           "kind": "scapula", "margin_mm": 2.0,
                           "note": "numerical; no cited scapular soft-tissue depth"}

    # ---- head AP seat: the stature-scaled TARO skull already matches
    # ANSUR II female head length (~188 vs 189.8 mm), vault breadth
    # (~144 vs 147.8 mm) and bony bizygomatic (~122 vs 133.8 mm living).
    # Its Frankfurt-plane registration sits ~25 mm anterior of the MH
    # skin (glabella z 169 mm vs skin 140 mm). A previous face-only
    # radial envelope pull (max 50 mm) shoved the outer face into the
    # skin, crushed interpupillary distance from ~61 mm to ~34 mm and
    # head length from 188 mm to 159 mm, and left the vault in place
    # (shot 153 pompadour / oversized occiput). Seat the whole skull
    # rigidly in Z to the De Greef glabella margin, fade that
    # translation down the cervical spine so C7 stays on T1, then only
    # a light leftover clamp. Lacrimal / ethmoid / vomer / conchae ride
    # with the rigid seat and are not pulled toward the face skin.
    def _midline_max_z(verts, y0, y1, half=0.006, zmin=0.05):
        sl = verts[(np.abs(verts[:, 0]) <= half) & (verts[:, 1] >= y0)
                   & (verts[:, 1] <= y1) & (verts[:, 2] >= zmin)]
        if len(sl) < 3:
            sl = verts[(np.abs(verts[:, 0]) <= half * 2) & (verts[:, 1] >= y0)
                       & (verts[:, 1] <= y1) & (verts[:, 2] >= zmin)]
        if len(sl) == 0:
            return None
        return sl[int(np.argmax(sl[:, 2]))]

    def _midline_min_z(verts, y0, y1, half=0.015):
        sl = verts[(np.abs(verts[:, 0]) <= half) & (verts[:, 1] >= y0) & (verts[:, 1] <= y1)]
        if len(sl) == 0:
            return None
        return sl[int(np.argmin(sl[:, 2]))]

    def is_skull(n: str) -> bool:
        return any(s in n for s in (
            "frontal bone", "parietal", "occipital", "temporal bone", "temporal ",
            "sphenoid", "ethmoid", "zygomatic", "maxilla", "mandible", "nasal bone",
            "lacrimal", "vomer", "palatine", "concha", "incus", "malleus", "stapes",
            "inferior nasal",
        )) or n.strip() in ("left temporal", "right temporal")

    def is_upper_neck(n: str) -> bool:
        return any(s in n for s in ("atlas", "axis", "hyoid"))

    def is_cervical_column(n: str) -> bool:
        return "cervical vertebra" in n

    skull_items = items_named(is_skull)
    if skull_items and regions.get("head") is not None and len(regions["head"]):
        frontal = [v for _, _, n, v, _ in skull_items if "frontal bone" in n]
        occipital = [v for _, _, n, v, _ in skull_items if "occipital" in n]
        skin_h = regions["head"]
        bone_g = _midline_max_z(np.vstack(frontal), 1.52, 1.58) if frontal else None
        skin_g = _midline_max_z(skin_h, 1.53, 1.58)
        bone_o = _midline_min_z(np.vstack(occipital), 1.50, 1.62) if occipital else None
        skin_o = _midline_min_z(skin_h, 1.50, 1.62)
        dz = 0.0
        if bone_g is not None and skin_g is not None:
            dz = float(skin_g[2] - bone_g[2] - st["glabella"])
        # Do not push the opisthocranion through the scalp.
        if bone_o is not None and skin_o is not None and dz < 0:
            room = float(skin_o[2] + st["frontal_eminence"] - bone_o[2])
            if dz < room:
                dz = room
        # Cervical fade: atlas/axis/hyoid take the full dz; C7 stays put
        # so the C7–T1 joint is held. Intermediate vertebrae take a linear
        # fade of the same rigid Z (a ~12° backward lean over the neck).
        atlas_items = items_named(lambda n: n.strip() == "atlas" or n.startswith("atlas"))
        c7_items = items_named(lambda n: "seventh cervical" in n)
        y_atlas = float(np.vstack([v for _, _, _, v, _ in atlas_items])[:, 1].mean()) if atlas_items else 1.472
        y_c7 = float(np.vstack([v for _, _, _, v, _ in c7_items])[:, 1].mean()) if c7_items else 1.382
        span = max(y_atlas - y_c7, 1e-4)

        def fade_dz(name, v):
            n = name.lower()
            # Atlas/axis take the full skull translation so the occiput–C1
            # joint stays put. Hyoid sits at ~C3 and must fade with that
            # vertebral level; a full-skull dz pulled it through C3.
            if is_skull(n) or ("atlas" in n or n.strip() == "axis" or n.startswith("axis")):
                return dz
            if is_cervical_column(n) or "hyoid" in n:
                t = float(np.clip((v[:, 1].mean() - y_c7) / span, 0.0, 1.0))
                return dz * t
            return 0.0

        head_move = items_named(lambda n: is_skull(n) or is_upper_neck(n) or is_cervical_column(n))
        cervical_log = {}
        for _, _, name, v, _ in head_move:
            d = fade_dz(name, v)
            if abs(d) < 1e-7:
                continue
            v[:, 2] += d
            cervical_log[name] = {"dz_mm": round(d * 1000, 2)}
        log["head_ap_seat"] = {
            "dz_mm": round(dz * 1000, 2),
            "glabella_margin_mm": round(st["glabella"] * 1000, 2),
            "glabella_margin_source": "De Greef 2006 Table 2a, Caucasian women 18–29 y, BMI 20–25, n=149",
            "bone_glabella_xyz_mm": None if bone_g is None else [round(float(x) * 1000, 2) for x in bone_g],
            "skin_glabella_xyz_mm": None if skin_g is None else [round(float(x) * 1000, 2) for x in skin_g],
            "bone_opisthocranion_xyz_mm": None if bone_o is None else [round(float(x) * 1000, 2) for x in bone_o],
            "skin_opisthocranion_xyz_mm": None if skin_o is None else [round(float(x) * 1000, 2) for x in skin_o],
            "y_atlas_m": round(y_atlas, 4),
            "y_c7_m": round(y_c7, 4),
            "moved": cervical_log,
            "note": (
                "Rigid posterior translation of the whole skull (vault + face + "
                "cavity bones) so glabella sits the cited soft-tissue depth "
                "behind the MH skin. Atlas/axis follow fully; hyoid fades "
                "at its vertebral height; C7 is held; C3–C6 fade. Not a "
                "head-scale: stature-scaled TARO already matches ANSUR head "
                "dims. Fixes the face-only radial crush."
            ),
        }

    # Leftover skull poke after the rigid AP seat: one smooth low-frequency
    # AP field on the whole skull (vault + outer face), not a per-vertex or
    # per-bone clamp. A previous AP-only ≤8 mm slam pulled the frontal
    # centroid 16 mm off the parietal and terraced official face muscles
    # that followed those bones. IPD is preserved because the field is Z-only.
    # De Greef 2006 Table 2a margins stay as the envelope targets; the 8 mm
    # cap and 55 mm Gaussian are engineering, not published depths.
    def face_margin(name: str, verts: np.ndarray) -> np.ndarray:
        n = name.lower()
        m = np.full(len(verts), st["glabella"])
        if "nasal bone" in n:
            m[:] = st["end_of_nasal"]
        elif "frontal" in n:
            y0, y1 = 1.52, 1.62
            t = np.clip((verts[:, 1] - y0) / (y1 - y0), 0, 1)
            m[:] = st["glabella"] * (1 - t) + st["frontal_eminence"] * t
        elif "maxilla" in n or "zygomatic" in n:
            m[:] = st["suborbital"]
        elif "mandible" in n:
            y_mid = 0.5 * (verts[:, 1].min() + verts[:, 1].max())
            inferior = verts[:, 1] <= y_mid
            m[:] = st["mental_eminence"]
            m[inferior] = st["beneath_chin"]
        elif any(s in n for s in ("parietal", "occipital", "temporal bone")) or n.strip() in (
            "left temporal", "right temporal",
        ):
            # Closest cited scalp-adjacent depth; De Greef has no euryon.
            m[:] = st["frontal_eminence"]
        return m

    skull_leftover_pred = lambda n: any(s in n for s in (
        "nasal bone", "frontal bone", "maxilla", "mandible", "zygomatic",
        "parietal", "occipital", "temporal bone",
    )) or n.strip() in ("left temporal", "right temporal")
    leftover_items = items_named(skull_leftover_pred)
    if leftover_items and regions.get("head") is not None and len(regions["head"]):
        groups = [v for _, _, _, v, _ in leftover_items]
        margins = [face_margin(name, v) for _, _, name, v, _ in leftover_items]
        n_sm, p_sm = smooth_shared_z_pull(
            groups, regions["head"], margins, max_pull=0.008, sigma=0.055,
        )
        log.setdefault("head_ap_seat", {})["leftover_smooth"] = {
            "moved_verts": n_sm,
            "max_pull_mm": round(p_sm * 1000, 2),
            "sigma_mm": 55,
            "max_pull_cap_mm": 8,
            "axis": "z",
            "note": (
                "Single low-frequency AP field on the whole outer skull after "
                "the rigid seat. Not a per-vertex clamp; IPD/breadth unchanged."
            ),
        }
        if n_sm:
            for _, _, name, v, _ in leftover_items:
                kind = "vault" if any(s in name.lower() for s in ("parietal", "occipital", "temporal")) else "face"
                moved[name] = {
                    "clamped": 0,
                    "envelope": 0,
                    "max_pull_mm": round(p_sm * 1000, 2),
                    "kind": kind,
                    "method": "smooth_shared_z",
                }

    # Do not per-vertex-clamp the cervical column after the fade: that
    # undoes the continuous C1–C7 translation and pulled C7 off T1.
    # A small leftover poke is left as a documented numerical remainder.

    # ---- hands: scale about the wrist so the distal tip sits inside the MH
    # hand, then clamp with the Serup 1984 skin-phalanx distance.
    def fit_hand_length(side: str):
        tag = "left" if side == "L" else "right"
        sign = 1.0 if side == "L" else -1.0
        def hand_pred(n, tag=tag):
            if tag not in n or "toe" in n:
                return False
            return any(s in n for s in ("scaphoid", "lunate", "triquetr", "pisiform", "hamate",
                                        "capitate", "trapez", "metacarpal", "phalanx", "thumb"))
        items = by_english(meshes, hand_pred)
        if not items:
            return
        allv = np.vstack([v for _, _, _, v, _ in items])
        carpals = [v for _, _, n, v, _ in items if any(k in n.lower() for k in
                    ("scaphoid", "lunate", "triquetr", "pisiform", "hamate", "capitate", "trapez"))]
        origin = np.vstack(carpals).mean(0) if carpals else allv.mean(0)
        distal = allv[int(np.argmax(sign * allv[:, 0]))]
        axis = distal - origin
        axis[1] *= 0.25  # hanging hand is mostly medio-lateral
        ln = float(np.linalg.norm(axis))
        if ln < 1e-4:
            return
        axis = axis / ln
        y0, y1 = allv[:, 1].min() - 0.02, allv[:, 1].max() + 0.02
        if side == "L":
            sl = skin_verts[(skin_verts[:, 1] >= y0) & (skin_verts[:, 1] <= y1) & (skin_verts[:, 0] > origin[0] - 0.02)]
            skin_tip = float(sl[:, 0].max()) if len(sl) else None
            bone_tip = float(allv[:, 0].max())
        else:
            sl = skin_verts[(skin_verts[:, 1] >= y0) & (skin_verts[:, 1] <= y1) & (skin_verts[:, 0] < origin[0] + 0.02)]
            skin_tip = float(sl[:, 0].min()) if len(sl) else None
            bone_tip = float(allv[:, 0].min())
        if skin_tip is None:
            return
        target_tip = skin_tip - sign * st["finger_dorsal"]
        def along(p):
            return float(np.dot(p - origin, axis))
        b_len = along(distal)
        t_pt = distal.copy()
        t_pt[0] = target_tip
        t_len = along(t_pt)
        s = 1.0
        if b_len > 1e-4 and b_len > t_len:
            s = float(np.clip(t_len / b_len, 0.7, 1.0))
            for _, _, _, v, _ in items:
                rel = v - origin
                t = rel @ axis
                radial = rel - t[:, None] * axis
                v[:] = origin + (t * s)[:, None] * axis + radial
        log[f"hand_{side}_scale"] = s
        q_hand = queries["handL"] if side == "L" else queries["handR"]
        skin_h = regions["handL"] if side == "L" else regions["handR"]
        # Hard laterality cap: no hand vert past the MH hand extremity minus Serup 1.7 mm.
        if len(skin_h):
            tip_cap = float(skin_h[:, 0].max() - st["finger_dorsal"]) if side == "L" else float(skin_h[:, 0].min() + st["finger_dorsal"])
        else:
            tip_cap = None
        for _, _, name, v, _ in items:
            n_cap = 0
            p_cap = 0.0
            if tip_cap is not None:
                if side == "L":
                    over = v[:, 0] > tip_cap
                    if np.any(over):
                        p_cap = float((v[over, 0] - tip_cap).max())
                        n_cap = int(over.sum())
                        v[over, 0] = tip_cap
                else:
                    over = v[:, 0] < tip_cap
                    if np.any(over):
                        p_cap = float((tip_cap - v[over, 0]).max())
                        n_cap = int(over.sum())
                        v[over, 0] = tip_cap
            n_env, p_env = 0, 0.0
            # Envelope only the digits / metacarpals. Carpal Y-slices are too
            # sparse for a reliable XZ envelope and would drag the wrist.
            if any(s in name.lower() for s in ("metacarpal", "phalanx", "thumb")):
                v[:], n_env, p_env = pull_inside_envelope(
                    v, skin_h, st["finger_dorsal"], max_pull=0.030, y_win=0.02,
                )
            v[:], n_moved, pull = _clamp_to_skin(
                v, q_hand, st["finger_dorsal"], max_dist=0.018, max_pull=0.008,
            )
            moved[name] = {"clamped": n_moved, "envelope": n_env, "tip_capped": n_cap,
                           "max_pull_mm": round(max(pull, p_env, p_cap) * 1000, 2),
                           "kind": "hand", "scale": s}

    fit_hand_length("L")
    fit_hand_length("R")

    # ---- heel: scale only the calcaneus in Y about its superior surface so
    # the loaded heel-pad thickness sits above the sole; toes stay on the floor.
    def fit_heel(side: str):
        tag = "left" if side == "L" else "right"
        def foot_pred(n, tag=tag):
            if tag not in n:
                return False
            return any(s in n for s in ("calcaneus", "talus", "navicular", "cuboid", "cuneiform",
                                        "metatarsal", "toe", "tarsal", "sesamoid"))
        items = by_english(meshes, foot_pred)
        if not items:
            return
        calc = None
        for _, _, n, v, _ in items:
            if "calcaneus" in n.lower():
                calc = v
        if calc is None:
            return
        sole = float(skin_verts[:, 1].min())
        target_y = sole + st["heel_loaded"]
        y_low = float(calc[:, 1].min())
        yq = np.quantile(calc[:, 1], 0.85)
        pivot_y = float(calc[calc[:, 1] >= yq][:, 1].mean())
        s = 1.0
        if y_low < target_y - 1e-4 and (pivot_y - y_low) > 1e-4:
            s = (pivot_y - target_y) / (pivot_y - y_low)
            s = float(np.clip(s, 0.7, 1.0))
            calc[:, 1] = pivot_y + (calc[:, 1] - pivot_y) * s
        log[f"heel_{side}_plantar_scale"] = s
        log[f"heel_{side}_calcaneus_ymin_mm"] = float(calc[:, 1].min() * 1000)
        q_foot = queries["hindL"] if side == "L" else queries["hindR"]
        skin_hind = regions["hindL"] if side == "L" else regions["hindR"]
        skin_foot = regions["footL"] if side == "L" else regions["footR"]
        q_toes = queries["footL"] if side == "L" else queries["footR"]
        for _, _, name, v, _ in items:
            if "calcaneus" in name.lower():
                v[:], n_moved, pull = _clamp_to_skin(
                    v, q_foot, st["heel_loaded"], max_dist=0.025, max_pull=0.012
                )
                moved[name] = {"clamped": n_moved, "max_pull_mm": round(pull * 1000, 2),
                               "kind": "heel", "plantar_scale": s}
            elif "talus" in name.lower() or any(s in name.lower() for s in ("navicular", "cuboid", "cuneiform")):
                v[:], n_moved, pull = _clamp_to_skin(
                    v, q_foot, 0.002, max_dist=0.018, max_pull=0.008
                )
                if n_moved:
                    moved[name] = {"clamped": n_moved, "max_pull_mm": round(pull * 1000, 2),
                                   "kind": "talus" if "talus" in name.lower() else "foot"}
            else:
                v[:], n_moved, pull = _clamp_to_skin(
                    v, q_toes, 0.002, max_dist=0.015, max_pull=0.008
                )
                if n_moved:
                    moved[name] = {"clamped": n_moved, "max_pull_mm": round(pull * 1000, 2), "kind": "foot"}

    fit_heel("L")
    fit_heel("R")

    for _, _, name, v, _ in items_named(lambda n: any(s in n for s in (
        "femur", "tibia", "fibula", "humerus", "radius", "ulna", "patella"
    ))):
        q = _query_for_bone(name, queries) or q_torso
        skin_reg = _region_for_bone(name, regions)
        mask = _midshaft_mask(v, 0.18) if any(s in name.lower() for s in
                                              ("femur", "tibia", "fibula", "humerus", "radius", "ulna")) else None
        n_env, p_env = 0, 0.0
        v[:], n_moved, pull = _clamp_to_skin(
            v, q, 0.002, mask=mask, max_dist=0.016, max_pull=0.008,
        )
        if n_env or n_moved:
            moved[name] = {"clamped": n_moved, "envelope": n_env,
                           "max_pull_mm": round(max(pull, p_env) * 1000, 2),
                           "kind": "shaft", "margin_mm": 2.0,
                           "note": "numerical; no cited shaft soft-tissue depth; articular ends frozen"}

    log["skin_fit"] = moved
    log["soft_tissue_margins_mm"] = {k: v * 1000 for k, v in st.items()}
    return log
