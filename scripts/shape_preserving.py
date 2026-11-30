"""Shape-preserving skin fit and mesh-quality metrics.

Per-vertex clamps crumple BodyParts3D sheets into shards. This module
moves a muscle as a whole (rigid offset, then uniform shrink) and, if a
few vertices still poke, solves a smooth Laplacian deformation. It
never independently slams vertices onto the skin. If a mesh cannot fit
without crushing, leftover poke is recorded and the source shape is kept.
"""
from __future__ import annotations

import math
from pathlib import Path

import numpy as np

# Numerical clearance under the skin, not a cited muscle-to-skin depth.
MARGIN_M = 0.002
# Refuse to shrink a muscle below this fraction of its post-warp size.
MIN_SHRINK = 0.88
# Soft Laplacian weight on skin-target constraints.
LAPLACE_WEIGHT = 8.0
LAPLACE_ITERS = 80


def triangle_normals(v: np.ndarray, f: np.ndarray) -> np.ndarray:
    if len(f) == 0:
        return np.zeros((0, 3))
    a, b, c = v[f[:, 0]], v[f[:, 1]], v[f[:, 2]]
    n = np.cross(b - a, c - a)
    lens = np.linalg.norm(n, axis=1, keepdims=True)
    lens[lens < 1e-16] = 1
    return n / lens


def triangle_areas(v: np.ndarray, f: np.ndarray) -> np.ndarray:
    if len(f) == 0:
        return np.zeros(0)
    a, b, c = v[f[:, 0]], v[f[:, 1]], v[f[:, 2]]
    return 0.5 * np.linalg.norm(np.cross(b - a, c - a), axis=1)


def min_angles_deg(v: np.ndarray, f: np.ndarray) -> np.ndarray:
    if len(f) == 0:
        return np.zeros(0)
    a, b, c = v[f[:, 0]], v[f[:, 1]], v[f[:, 2]]

    def ang(u, w):
        nu = np.linalg.norm(u, axis=1)
        nw = np.linalg.norm(w, axis=1)
        den = np.clip(nu * nw, 1e-16, None)
        cos = np.clip(np.einsum("ij,ij->i", u, w) / den, -1.0, 1.0)
        return np.degrees(np.arccos(cos))

    a0 = ang(b - a, c - a)
    a1 = ang(a - b, c - b)
    a2 = ang(a - c, b - c)
    return np.minimum(np.minimum(a0, a1), a2)


def kabsch_similarity(P: np.ndarray, Q: np.ndarray):
    """Uniform-scale Kabsch mapping rows of P onto Q. Returns (scale, R, t, P_aligned)."""
    if len(P) < 3 or len(Q) < 3 or len(P) != len(Q):
        raise ValueError("kabsch_similarity needs matching point sets of size >= 3")
    p = P - P.mean(0)
    q = Q - Q.mean(0)
    var = float(np.sum(p * p))
    if var < 1e-16:
        return 1.0, np.eye(3), (Q.mean(0) - P.mean(0)), P + (Q.mean(0) - P.mean(0))
    H = p.T @ q
    U, S, Vt = np.linalg.svd(H)
    R = Vt.T @ U.T
    if np.linalg.det(R) < 0:
        Vt[-1] *= -1
        R = Vt.T @ U.T
    scale = float(np.sum(S) / var)
    t = Q.mean(0) - scale * (R @ P.mean(0))
    aligned = (scale * (P @ R.T)) + t
    return scale, R, t, aligned



def kabsch_rigid(P: np.ndarray, Q: np.ndarray):
    """Rotation + translation (scale fixed at 1) mapping rows of P onto Q."""
    if len(P) < 3 or len(Q) < 3 or len(P) != len(Q):
        raise ValueError("kabsch_rigid needs matching point sets of size >= 3")
    p = P - P.mean(0)
    q = Q - Q.mean(0)
    H = p.T @ q
    U, S, Vt = np.linalg.svd(H)
    R = Vt.T @ U.T
    if np.linalg.det(R) < 0:
        Vt = Vt.copy()
        Vt[-1] *= -1
        R = Vt.T @ U.T
    t = Q.mean(0) - R @ P.mean(0)
    aligned = (P @ R.T) + t
    return R, t, aligned


def kabsch_align_clouds(src: np.ndarray, dst: np.ndarray, k=64):
    """Align src onto dst with rigid+scale using k farthest-then-nearest pairs of centroids.

    When topologies differ (decimated vs source) we match each sampled src
    point to its nearest dst point, iterate a few times, and return the
    transformed src plus residual distances both ways.
    """
    if len(src) < 3 or len(dst) < 3:
        return src.copy(), {"mean": math.inf, "hausdorff": math.inf, "mean_rev": math.inf}

    def sample(v, n):
        if len(v) <= n:
            return np.arange(len(v))
        # Farthest-point sample from the centroid for coverage.
        c = v.mean(0)
        d = np.linalg.norm(v - c, axis=1)
        idx = [int(np.argmax(d))]
        mind = d.copy()
        for _ in range(n - 1):
            last = v[idx[-1]]
            mind = np.minimum(mind, np.linalg.norm(v - last, axis=1))
            idx.append(int(np.argmax(mind)))
        return np.asarray(idx, dtype=int)

    P = src[sample(src, min(k, len(src)))].copy()
    Q = np.empty_like(P)
    aligned = src.copy()
    for _ in range(6):
        # nearest dst for each sample
        for i, p in enumerate(P):
            Q[i] = dst[int(np.argmin(np.sum((dst - p) ** 2, axis=1)))]
        try:
            _, _, _, P2 = kabsch_similarity(P, Q)
        except ValueError:
            break
        # apply the same transform to all src via the last Kabsch on samples
        scale, R, t, _ = kabsch_similarity(P, Q)
        aligned = (scale * (src @ R.T)) + t
        P = aligned[sample(src, min(k, len(src)))]
    # residuals
    def nn_max_mean(a, b):
        # batch by chunks to keep memory bounded
        chunk = 1024
        dmin = np.empty(len(a))
        for i in range(0, len(a), chunk):
            sl = a[i : i + chunk]
            # (n,1,3)-(m,3) too big if both large; sub-chunk b too
            best = np.full(len(sl), np.inf)
            for j in range(0, len(b), 2048):
                bp = b[j : j + 2048]
                # (ns, nb)
                d2 = ((sl[:, None, :] - bp[None, :, :]) ** 2).sum(axis=2)
                best = np.minimum(best, d2.min(axis=1))
            dmin[i : i + len(sl)] = np.sqrt(best)
        return float(dmin.mean()), float(dmin.max())

    mean_ab, max_ab = nn_max_mean(aligned, dst)
    mean_ba, max_ba = nn_max_mean(dst, aligned)
    return aligned, {
        "mean": mean_ab,
        "hausdorff": max(max_ab, max_ba),
        "mean_rev": mean_ba,
        "max_fwd": max_ab,
        "max_rev": max_ba,
    }


def mesh_quality(v: np.ndarray, f: np.ndarray) -> dict:
    """Packed-mesh quality: slivers, degenerate faces, spikes, folded edges."""
    n = len(v)
    n_f = len(f)
    areas = triangle_areas(v, f)
    angs = min_angles_deg(v, f)
    degenerate = int(np.count_nonzero(areas < 1e-14))
    slivers = int(np.count_nonzero((angs < 5.0) & (areas >= 1e-14)))
    # Spikes: a vertex whose longest incident edge is many times the median edge.
    edges = {}
    for a, b, c in f:
        for i, j in ((a, b), (b, c), (c, a)):
            key = (i, j) if i < j else (j, i)
            edges[key] = float(np.linalg.norm(v[i] - v[j]))
    elen = np.array(list(edges.values()), dtype=float) if edges else np.array([0.0])
    med = float(np.median(elen)) if len(elen) else 0.0
    spike_len = 12.0 * med if med > 1e-8 else math.inf
    spikes = int(np.count_nonzero(elen > spike_len))
    # Folded / inconsistent winding: shared edge appears twice with the same direction.
    directed = {}
    flipped = 0
    for a, b, c in f:
        for i, j in ((a, b), (b, c), (c, a)):
            directed[(i, j)] = directed.get((i, j), 0) + 1
    for (i, j), cnt in directed.items():
        if (j, i) in directed:
            continue
        if cnt >= 1 and (j, i) not in directed:
            # boundary or a same-direction duplicate
            if directed.get((i, j), 0) > 1:
                flipped += 1
        elif directed.get((i, j), 0) > 1 and directed.get((j, i), 0) == 0:
            flipped += 1
    # Same-direction pair: (i,j) and (i,j) already counted; also (i,j) without (j,i) on a non-boundary
    # More precise: an interior edge should have both (i,j) and (j,i) once.
    fold_edges = 0
    seen = set()
    for i, j in list(directed):
        if (i, j) in seen:
            continue
        a = directed.get((i, j), 0)
        b = directed.get((j, i), 0)
        seen.add((i, j))
        seen.add((j, i))
        if a + b >= 2 and (a == 0 or b == 0):
            fold_edges += 1
        elif a >= 2 and b >= 2:
            fold_edges += 1
    return {
        "verts": n,
        "faces": n_f,
        "degenerate": degenerate,
        "slivers_lt_5deg": slivers,
        "spike_edges": spikes,
        "fold_edges": fold_edges,
        "median_edge_mm": med * 1000.0,
        "min_angle_deg": float(angs.min()) if len(angs) else 0.0,
        "min_area": float(areas.min()) if len(areas) else 0.0,
    }


def signed_offsets(v: np.ndarray, query, max_dist: float):
    """Per-vertex signed distance along the outward skin normal (positive = outside)."""
    n = len(v)
    d = np.full(n, np.nan)
    nrm = np.zeros((n, 3))
    sp = np.zeros((n, 3))
    dist = np.full(n, np.inf)
    for i, p in enumerate(v):
        _, s, nn = query.nearest(p)
        delta = p - s
        dist[i] = float(np.linalg.norm(delta))
        nrm[i] = nn
        sp[i] = s
        if dist[i] > 1e-12:
            d[i] = float(np.dot(delta, nn))
        else:
            d[i] = 0.0
        if dist[i] > max_dist:
            # Too far from any skin vertex to trust a local pull.
            d[i] = np.nan
    return d, nrm, sp, dist


def _poking(d: np.ndarray, margin: float):
    return np.isfinite(d) & (d > -margin)


def shape_preserving_skin_fit(v: np.ndarray, faces: np.ndarray, query, margin: float = MARGIN_M,
                              max_dist: float = 0.080, min_shrink: float = MIN_SHRINK) -> tuple[np.ndarray, dict]:
    """Fit a muscle under the skin without crumpling its source shape."""
    out = np.asarray(v, dtype=np.float64).copy()
    log = {"translated_mm": 0.0, "shrink": 1.0, "laplace_verts": 0, "leftover": 0, "max_poke_mm": 0.0, "method": "none"}
    if len(out) < 3:
        return out, log

    d, nrm, sp, dist = signed_offsets(out, query, max_dist)
    poke = _poking(d, margin)
    if not np.any(poke):
        log["method"] = "already_inside"
        log["max_poke_mm"] = float(np.nanmax(d)) * 1000 if np.any(np.isfinite(d)) else 0.0
        return out, log

    # 1) Rigid translation along the mean needed correction of poking verts.
    corr = (d[poke] + margin)[:, None] * nrm[poke]
    t = corr.mean(0)
    trial = out - t
    d1, n1, _, _ = signed_offsets(trial, query, max_dist)
    poke1 = _poking(d1, margin)
    improved = (np.nanmax(d1) if np.any(np.isfinite(d1)) else 0) < (np.nanmax(d) if np.any(np.isfinite(d)) else 0)
    if improved or np.count_nonzero(poke1) <= np.count_nonzero(poke):
        out = trial
        d, nrm, sp, dist = d1, n1, sp, dist
        poke = poke1
        log["translated_mm"] = float(np.linalg.norm(t) * 1000)
        log["method"] = "translate"

    if not np.any(poke):
        log["max_poke_mm"] = float(np.nanmax(d)) * 1000 if np.any(np.isfinite(d)) else 0.0
        return out, log

    # 2) Uniform shrink only when it actually seats the muscle (leftover
    #    poke falls to a small fraction). Otherwise keep the official size.
    inside = np.isfinite(d) & (d <= -margin)
    c = out[inside].mean(0) if np.any(inside) else out.mean(0)
    best_s = 1.0
    best = out
    best_d, best_n, best_poke = d, nrm, poke
    n0 = max(int(np.count_nonzero(poke)), 1)
    lo, hi = min_shrink, 1.0
    for _ in range(5):
        s = 0.5 * (lo + hi)
        trial = c + (out - c) * s
        d2, n2, _, _ = signed_offsets(trial, query, max_dist)
        pk = _poking(d2, margin)
        n_pk = int(np.count_nonzero(pk))
        if n_pk == 0 or n_pk <= 0.15 * n0:
            best_s, best, best_d, best_n, best_poke = s, trial, d2, n2, pk
            lo = s
        else:
            hi = s
    # Keep the shrink only if it clearly helped.
    if best_s < 1.0 - 1e-6 and (not np.any(best_poke) or np.count_nonzero(best_poke) <= 0.25 * n0):
        out, d, nrm, poke = best, best_d, best_n, best_poke
        log["shrink"] = float(best_s)
        log["method"] = "translate+shrink" if log["translated_mm"] else "shrink"
    else:
        log["shrink"] = 1.0

    if not np.any(poke):
        log["max_poke_mm"] = float(np.nanmax(d)) * 1000 if np.any(np.isfinite(d)) else 0.0
        return out, log

    # 3) Smooth Laplacian only when a small minority still pokes. A large
    #    leftover usually means the skin query is a bad match, not a local dent.
    if len(faces) >= 1 and 0 < int(np.count_nonzero(poke)) <= max(12, 0.12 * len(out)):
        targets = out.copy()
        max_step = 0.006
        for i in np.nonzero(poke)[0]:
            step = float(d[i] + margin)
            if step > max_step:
                step = max_step
            if step > 0:
                targets[i] = out[i] - nrm[i] * step
        out = laplacian_deform(out, faces, np.nonzero(poke)[0], targets, LAPLACE_WEIGHT, LAPLACE_ITERS)
        d, nrm, _, _ = signed_offsets(out, query, max_dist)
        poke = _poking(d, margin)
        log["laplace_verts"] = int(np.count_nonzero(poke))
        log["method"] = (log["method"] + "+laplace") if log["method"] not in ("none", "already_inside") else "laplace"

    leftover = np.nonzero(poke)[0]
    log["leftover"] = int(len(leftover))
    log["max_poke_mm"] = float(np.nanmax(d)) * 1000 if np.any(np.isfinite(d)) else 0.0
    # Do not per-vertex crush the leftover: shape wins over a 2 mm pad.
    return out, log


def laplacian_deform(v: np.ndarray, faces: np.ndarray, constrained: np.ndarray,
                     targets: np.ndarray, weight: float, iters: int) -> np.ndarray:
    """Iterative Jacobi solve of (L + wC) x = L x0 + w C t, uniform Laplacian."""
    n = len(v)
    adj = [[] for _ in range(n)]
    for a, b, c in faces:
        adj[a].append(b); adj[a].append(c)
        adj[b].append(a); adj[b].append(c)
        adj[c].append(a); adj[c].append(b)
    # unique neighbors
    nbrs = [np.unique(np.asarray(a, dtype=int)) if a else np.zeros(0, dtype=int) for a in adj]
    deg = np.array([max(len(nb), 1) for nb in nbrs], dtype=np.float64)
    # L x = deg*x - sum(nbrs) ; we preserve L x0 (detail)
    x0 = v.copy()
    detail = np.zeros_like(x0)
    for i, nb in enumerate(nbrs):
        if len(nb) == 0:
            continue
        detail[i] = x0[i] - x0[nb].mean(0)
    mask = np.zeros(n, dtype=bool)
    mask[np.asarray(constrained, dtype=int)] = True
    x = v.copy()
    w = float(weight)
    for _ in range(iters):
        nxt = x.copy()
        for i, nb in enumerate(nbrs):
            if len(nb) == 0:
                continue
            # (deg+w_i) x_i = sum(nbrs) + deg*detail + w_i t_i
            wi = w if mask[i] else 0.0
            rhs = x[nb].sum(0) + deg[i] * detail[i]
            if wi:
                rhs = rhs + wi * targets[i]
            nxt[i] = rhs / (deg[i] + wi)
        # under-relax for stability
        x = 0.6 * nxt + 0.4 * x
    return x


def orient_faces(v: np.ndarray, f: np.ndarray, source_faces=None, source_verts=None) -> np.ndarray:
    """Keep winding if possible; drop collapsed faces; flip if most normals point inward."""
    if len(f) == 0:
        return f
    a, b, c = f[:, 0], f[:, 1], f[:, 2]
    keep = (a != b) & (b != c) & (a != c)
    f = f[keep]
    if len(f) == 0:
        return f
    n = triangle_normals(v, f)
    mid = (v[f[:, 0]] + v[f[:, 1]] + v[f[:, 2]]) / 3.0
    c0 = v.mean(0)
    if np.sum(np.einsum("ij,ij->i", n, mid - c0) < 0) > 0.6 * len(f):
        f = f[:, [0, 2, 1]]
    return f


def cluster_decimate_oriented(verts, faces, cell, min_angle_deg=3.0):
    """Vertex-cluster decimation that preserves winding and drops slivers.

    min_angle_deg=3 drops needle faces. Large official superficial sheets
    (abdominal wall, trapezius) lose coverage when those slivers are the
    only triangles spanning a thin region; pass a lower cut (0.5) there
    so the wall stays closed. Degenerate zero-area faces are always dropped.
    """
    if len(verts) <= 200 or cell <= 0 or len(faces) == 0:
        return verts, faces
    keys = np.floor(verts / cell).astype(np.int64)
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
    src_n = triangle_normals(verts, faces)
    for (a, b, c), n0 in zip(faces, src_n):
        ia, ib, ic = new_ids[tuple(keys[a])], new_ids[tuple(keys[b])], new_ids[tuple(keys[c])]
        if ia == ib or ib == ic or ia == ic:
            continue
        # Preserve winding: if the clustered triangle flipped relative to the
        # source normal, swap two vertices.
        n1 = np.cross(new_v[ib] - new_v[ia], new_v[ic] - new_v[ia])
        if np.dot(n1, n0) < 0:
            ib, ic = ic, ib
        key = (ia, ib, ic)
        canon = tuple(sorted(key))
        if canon in seen:
            continue
        seen.add(canon)
        new_f.append(key)
    f = np.asarray(new_f, dtype=np.int32) if new_f else np.zeros((0, 3), dtype=np.int32)
    # Drop degenerates; optionally drop needle faces.
    if len(f):
        areas = triangle_areas(new_v, f)
        keep = areas > 1e-14
        if min_angle_deg > 0:
            angs = min_angles_deg(new_v, f)
            keep &= angs >= min_angle_deg
        f = f[keep]
    return new_v, f


# Large official open sheets that form the default OpenStax-style
# superficial wall / scalp / back. Keep in sync with SUPERFICIAL_STEMS
# in src/model/muscle-layers.ts for the first set; this list is the
# density priority, not the visibility set.
SHEET_STEMS = {
    "trapezius", "latissimus_dorsi", "external_oblique", "rectus_abdominis",
    "serratus_anterior", "frontalis", "temporalis", "occipitalis",
    "pectoralis_major", "deltoid",
}


def load_superficial_stems(repo_root=None):
    """Parse the TypeScript visibility set so packer density tracks the toggle."""
    import re
    root = Path(repo_root) if repo_root else Path(__file__).resolve().parents[1]
    text = (root / "src/model/muscle-layers.ts").read_text()
    stems = set()
    in_set = False
    for line in text.splitlines():
        if "SUPERFICIAL_STEMS" in line and "new Set" in line:
            in_set = True
            continue
        if in_set and line.strip().startswith("]"):
            in_set = False
        if in_set:
            m = re.search(r'"([a-z0-9_]+)"', line)
            if m:
                stems.add(m.group(1))
    if len(stems) < 40:
        raise RuntimeError(f"failed to parse SUPERFICIAL_STEMS ({len(stems)} stems)")
    return stems


def reduce_for_sidecar(verts, faces, *, face=False, tendon=False, stem=None, oid=""):
    """Grid-decimate so the gzip+Base64 sidecar stays within the git push limit
    (~4.0–4.2 MB). Default-visible superficial sheets (OpenStax 1105 wall,
    scalp, back, face) keep much more of the official 99% mesh; default-hidden
    deep muscles are reduced more aggressively. No invented vertices.
    Typical residual vs the seated official mesh stays under the 4/16 mm caps.
    """
    import numpy as np
    if len(verts) < 3 or len(faces) < 1:
        return verts, faces
    diag = float(np.linalg.norm(verts.max(0) - verts.min(0)))
    diag_mm = diag * 1000.0
    stem = stem or ""
    if not hasattr(reduce_for_sidecar, "_super"):
        reduce_for_sidecar._super = load_superficial_stems()
    super_ = stem in reduce_for_sidecar._super
    min_ang = 3.0
    if super_ and stem in SHEET_STEMS:
        cap = int(np.clip(diag_mm * 11, 1600, 3000))
        base = 0.0019
        min_ang = 0.5
    elif super_ and face:
        cap = int(np.clip(diag_mm * 14, 800, 1800))
        base = 0.00085
        min_ang = 0.5
    elif super_:
        cap = int(np.clip(diag_mm * 6.5, 480, 1000))
        base = 0.0028
    elif tendon:
        cap = int(np.clip(diag_mm * 6, 500, 1200))
        base = 0.0020
    else:
        # Deep (default-hidden) muscles. Large official sheets still need
        # enough remaining verts that decimation stays within the 4/16 mm
        # residual caps used by shape-quality tests.
        cap = int(np.clip(diag_mm * 1.15, 100, 200))
        if len(verts) > 3500:
            cap = max(cap, 400)
        if len(verts) > 8000:
            cap = max(cap, 500)
        if len(verts) > 20000:
            cap = max(cap, 750)
        base = 0.0100
    if len(verts) <= cap:
        return verts, faces
    cell = min(base, max(diag / 70.0, 0.00035))
    cur_v, cur_f = verts, faces
    for _ in range(10):
        nv, nf = cluster_decimate_oriented(cur_v, cur_f, cell, min_angle_deg=min_ang)
        if len(nv) < 24 or len(nf) < 12:
            break
        cur_v, cur_f = nv, nf
        if len(cur_v) <= cap:
            break
        cell *= 1.22
    return cur_v, cur_f


def render_mesh_png(path: Path, meshes: list[tuple[np.ndarray, np.ndarray, tuple[int, int, int]]],
                    size=720, eye=None, look=None, up=None, light=None, bg=(16, 20, 15),
                    title: str | None = None):
    """Tiny CPU z-buffer rasterizer (Lambertian) for stage-diagnosis stills."""
    from PIL import Image, ImageDraw, ImageFont

    w = h = size
    if eye is None:
        eye = np.array([0.0, 0.9, 2.4])
    if look is None:
        look = np.array([0.0, 0.9, 0.0])
    if up is None:
        up = np.array([0.0, 1.0, 0.0])
    if light is None:
        light = np.array([0.4, 0.8, 0.6])
        light = light / np.linalg.norm(light)
    zdir = look - eye
    zdir = zdir / (np.linalg.norm(zdir) + 1e-12)
    xdir = np.cross(zdir, up)
    xdir = xdir / (np.linalg.norm(xdir) + 1e-12)
    ydir = np.cross(xdir, zdir)
    # frustum from all verts
    pts = np.vstack([m[0] for m in meshes if len(m[0])]) if meshes else np.zeros((1, 3))
    rel = pts - look
    xs = rel @ xdir
    ys = rel @ ydir
    zs = rel @ zdir
    span = max(float(np.percentile(np.abs(xs), 98) if len(xs) else 0.5),
               float(np.percentile(np.abs(ys), 98) if len(ys) else 0.5), 0.05) * 1.15
    near = 0.02

    def project(p):
        r = p - eye
        cam = np.stack([r @ xdir, r @ ydir, r @ zdir], axis=-1)
        # orthographic
        u = (cam[:, 0] / span) * 0.5 + 0.5
        vv = (-cam[:, 1] / span) * 0.5 + 0.5
        return u * (w - 1), vv * (h - 1), cam[:, 2]

    zbuf = np.full((h, w), np.inf, dtype=np.float32)
    pix = np.zeros((h, w, 3), dtype=np.uint8)
    pix[:, :] = bg

    def edge(y, x0, y0, x1, y1):
        return (y - y0) * (x1 - x0) - (0 - x0) * 0  # unused

    for verts, faces, color in meshes:
        if len(faces) == 0 or len(verts) == 0:
            continue
        px, py, pz = project(verts)
        nrms = triangle_normals(verts, faces)
        shade = np.clip(0.22 + 0.85 * np.abs(nrms @ light), 0.08, 1.0)
        col = np.array(color, dtype=np.float64)
        for ti, (a, b, c) in enumerate(faces):
            x0, y0, z0 = px[a], py[a], pz[a]
            x1, y1, z1 = px[b], py[b], pz[b]
            x2, y2, z2 = px[c], py[c], pz[c]
            minx = max(int(math.floor(min(x0, x1, x2))), 0)
            maxx = min(int(math.ceil(max(x0, x1, x2))), w - 1)
            miny = max(int(math.floor(min(y0, y1, y2))), 0)
            maxy = min(int(math.ceil(max(y0, y1, y2))), h - 1)
            if maxx < minx or maxy < miny:
                continue
            area = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0)
            if abs(area) < 1e-8:
                continue
            inv = 1.0 / area
            rgb = np.clip(col * shade[ti], 0, 255).astype(np.uint8)
            for y in range(miny, maxy + 1):
                for x in range(minx, maxx + 1):
                    w0 = ((x1 - x) * (y2 - y) - (x2 - x) * (y1 - y)) * inv
                    w1 = ((x2 - x) * (y0 - y) - (x0 - x) * (y2 - y)) * inv
                    w2 = 1.0 - w0 - w1
                    if w0 < 0 or w1 < 0 or w2 < 0:
                        continue
                    z = w0 * z0 + w1 * z1 + w2 * z2
                    if z < zbuf[y, x]:
                        zbuf[y, x] = z
                        pix[y, x] = rgb

    img = Image.fromarray(pix, "RGB")
    if title:
        draw = ImageDraw.Draw(img)
        draw.rectangle([0, 0, w, 22], fill=(8, 10, 8))
        draw.text((8, 4), title, fill=(230, 230, 220))
    path.parent.mkdir(parents=True, exist_ok=True)
    img.save(path)
    return path
