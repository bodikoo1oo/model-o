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
