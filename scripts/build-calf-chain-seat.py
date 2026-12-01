#!/usr/bin/env python3
"""Calf chain seat: gastrocnemius, soleus, plantaris, popliteus and the
calcaneal tendon follow their bones (display-time sidecar).

build-bp3d-muscles.py seated each official muscle with one rigid Kabsch
fit, then (a) scaled it along its principal axis about its CENTROID to a
Charles 2019 length (gastrocnemius medial 297 -> 240 mm, x0.81; lateral
x0.80; popliteus x0.75) and (b) translated it by the shape-preserving
skin fit (gastrocnemius medial 19 mm, soleus 28 mm, plantaris 38 mm,
calcaneal tendon 50 mm). Both steps are per muscle and ignore the bones,
so the gastrocnemius heads came off the posterior femoral condyles and
the calf split into separate strips.

Here every official BodyParts3D 4.0 (CC BY 4.0) vertex of those muscles
is re-seated from the official source with the bones' own maps:
  A_b = least-squares affine official -> packed (fibula-fixed) bone
        b, from the same regional bone fit the packer used
        (load_fitted_bones; fibula rows moved by fibula-seat.json);
  T_b = the rigid part of A_b anchored at the muscle's attachment a:
        T_b(p) = R_b (p - a) + a + d_b(a), R_b the polar rotation of A_b,
        d_b(a) the bone's own displacement there (mean of its 40 official
        vertices nearest to a),
        a = mean of the muscle's own end vertices (first / last 5 % of
        its length), so the attachment moves exactly with the bone and
        the bone's regional scale is not extrapolated along the muscle;
  p'  = (1 - w) T_origin(p) + w T_insertion(p),
  w   = smoothstep of the official vertex's position along the muscle's
        principal axis, 0 at the origin end, 1 at the insertion end.
Origin / insertion bones (standard anatomy):
  gastrocnemius medial/lateral, plantaris: femur -> calcaneus
  soleus, calcaneal tendon:                tibia -> calcaneus
  popliteus:                                femur -> tibia
No geometry is added; the official vertex set and order are kept (the
packed meshes of these muscles are the full official meshes, same vertex
count), only their placement changes. The Charles length scale is
superseded for these muscles: the bones set the span.

The packed vertex order differs from the OBJ order; each official vertex
is matched to its packed vertex by an affine ICP + nearest neighbour
(seeded by a replay of the packer's rigid seat and Charles axial scale;
every packed vertex within 0.05 mm of its official match, else the
muscle is skipped). Packed positions come
from scripts/dump-packed-muscles.ts (meshopt decode).

Output: public/muscles/calf-chain-seat.json, per muscle the seated
positions (uint16 in the muscle's bbox, base64) in packed (pre-pose)
coordinates; the display leg pose seat and skin clearance run after it.
"""
from __future__ import annotations

import base64
import importlib.util
import json
import sys
import zipfile
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(HERE))
spec = importlib.util.spec_from_file_location("bm", HERE / "build-bp3d-muscles.py")
bm = importlib.util.module_from_spec(spec)
spec.loader.exec_module(bm)  # type: ignore[union-attr]

ZIP = Path("/tmp/bp3d/isa_BP3D_4.0_obj_99.zip")
CHAIN = {
    "gastrocnemius_medial": ("femur", "calcaneus"),
    "gastrocnemius_lateral": ("femur", "calcaneus"),
    "plantaris": ("femur", "calcaneus"),
    "soleus": ("tibia", "calcaneus"),
    "calcaneal_tendon": ("tibia", "calcaneus"),
    "popliteus": ("femur", "tibia"),
}
# An end takes its attachment bone's map only if the official end really
# sits on that bone; a belly that ends in the calcaneal tendon mid-calf
# (gastrocnemius) takes the shank (tibia) map there instead, so the
# calcaneus' regional scale is not extrapolated 20 cm up the leg.
ATTACH_MAX_M = 0.03


def rigid(P, Q):
    from shape_preserving import kabsch_rigid
    R, t, _ = kabsch_rigid(P, Q)
    return np.asarray(R), np.asarray(t).reshape(3)


def affine_fit(P, Q):
    A = np.hstack([P, np.ones((len(P), 1))])
    X, *_ = np.linalg.lstsq(A, Q, rcond=None)  # 4x3
    M = X.T  # 3x4
    rms = float(np.sqrt(((A @ X - Q) ** 2).sum(1).mean()))
    return M, rms


def apply(M, P):
    return P @ M[:, :3].T + M[:, 3]


def nearest(A, B):
    """Index of the nearest row of B for every row of A (chunked brute force)."""
    idx = np.empty(len(A), dtype=int)
    dist = np.empty(len(A))
    bb = (B ** 2).sum(1)
    for k in range(0, len(A), 512):
        a = A[k:k + 512]
        d2 = (a ** 2).sum(1)[:, None] - 2 * a @ B.T + bb[None, :]
        j = d2.argmin(1)
        idx[k:k + 512] = j
        dist[k:k + 512] = np.sqrt(np.maximum(d2[np.arange(len(a)), j], 0))
    return idx, dist


def packed_order(V, Pk, A0):
    """Permutation perm with Pk[i] ~ affine(V[perm[i]]): the packer kept the
    official vertices but not their order, and moved them by a rigid seat,
    an axial scale about the centroid and a translation (all affine).
    A0: the replayed rigid seat + axial scale; ICP refines it."""
    A = A0.copy()
    A[:, 3] += Pk.mean(0) - apply(A, V).mean(0)
    for _ in range(30):
        W = apply(A, V)
        j, d = nearest(Pk, W)
        A, _ = affine_fit(V[j], Pk)
    W = apply(A, V)
    j, d = nearest(Pk, W)
    return j, d, A


def polar_rotation(A):
    U, _, Vt = np.linalg.svd(A[:, :3])
    R = U @ Vt
    if np.linalg.det(R) < 0:
        U[:, -1] *= -1
        R = U @ Vt
    return R


def anchored(A, a, P_b, Q_b, k=40):
    """Rigid part of A, translated so the attachment a moves with the bone's
    LOCAL displacement (mean of its k official rows nearest to a)."""
    R = polar_rotation(A)
    near = np.argsort(np.linalg.norm(P_b - a, axis=1))[:k]
    b = a + (Q_b[near] - P_b[near]).mean(0)
    return lambda P: (P - a) @ R.T + b


def smoothstep(t):
    t = np.clip(t, 0.0, 1.0)
    return t * t * (3 - 2 * t)


def main() -> None:
    import argparse
    ap = argparse.ArgumentParser()
    ap.add_argument("--packed", default="/tmp/legs-calf-packed.json",
                    help="decoded packed positions (scripts/dump-packed-muscles.ts)")
    args = ap.parse_args()
    packed = json.loads(Path(args.packed).read_text())
    parts, children, elem = bm.load_tables(
        Path("/tmp/bp3d/isa_parts_list_e.txt"),
        Path("/tmp/bp3d/isa_inclusion_relation_list.txt"),
        Path("/tmp/bp3d/isa_element_parts.txt"),
    )
    mmeta = json.loads((ROOT / "public/muscles/muscles.meta.json").read_text())
    bmeta = json.loads((ROOT / "public/bones/skeleton.meta.json").read_text())
    seat = json.loads((ROOT / "public/bones/fibula-seat.json").read_text())
    out = {
        "source": "BodyParts3D 4.0 (CC BY 4.0) muscle and bone OBJs; bone maps from the packer's regional bone fit (build-bp3d-muscles.py load_fitted_bones)",
        "method": "p' = (1-w) T_origin(p) + w T_insertion(p); T_b least-squares affine official->packed fibula-fixed bone; w = smoothstep along the official principal axis (0 origin end, 1 insertion end)",
        "chain": {k: list(v) for k, v in CHAIN.items()},
        "bones": {},
        "muscles": {},
    }
    with zipfile.ZipFile(ZIP) as zf:
        mins, maxs = bm.bone_aabb_from_source(zf, parts, children, elem)
        s = bm.ANSUR_STATURE / (float(maxs[2] - mins[2]) / 1000.0)

        def xform(v):
            o = np.empty_like(v)
            o[:, 0] = v[:, 0] * s / 1000.0
            o[:, 1] = (v[:, 2] - mins[2]) * s / 1000.0
            o[:, 2] = -v[:, 1] * s / 1000.0
            return o

        pre, post = bm.load_fitted_bones(zf, parts, children, elem, mins, s)
        g_bad = bm.build_delta_grid(pre, post)
        keyrow = {}
        for i, r in enumerate(np.round(pre, 9)):
            keyrow.setdefault(tuple(r), []).append(i)

        def rows_of(fj):
            fv = xform(bm.load_obj_bytes(zf.read(f"isa_BP3D_4.0_obj_99/{fj}.obj"))[0])
            idx = sorted({i for r in np.round(fv, 9) for i in keyrow.get(tuple(r), [])})
            return np.array(idx, dtype=int)

        T = {}
        BR = {}
        for b in bmeta["catalog"]:
            eng = b["english"]
            side = "L" if eng.startswith("left ") else "R" if eng.startswith("right ") else None
            kind = next((k for k in ("femur", "tibia", "fibula", "calcaneus") if eng.endswith(" " + k)), None)
            if not side or not kind:
                continue
            idx = rows_of(b["fj"])
            P, Q = pre[idx], post[idx].copy()
            if kind == "fibula":
                M = np.asarray(seat["sides"][side]["affine_rows"])
                Q = Q @ M[:, :3].T + M[:, 3]
            A, rms = affine_fit(P, Q)
            T[(side, kind)] = A
            BR[(side, kind)] = (P, Q)
            sv = np.linalg.svd(A[:, :3], compute_uv=False)
            out["bones"][f"{kind}_{side}"] = {"rows": len(idx), "rms_mm": round(rms * 1000, 3),
                                             "singular_values": [round(float(x), 4) for x in sv]}
            print(f"bone {kind:9s} {side}: {len(idx)} rows, affine rms {rms*1000:.2f} mm, sv {np.round(sv, 3)}")

        for m in mmeta["catalog"]:
            cid = m.get("catalogId") or m["id"]
            if cid not in CHAIN or m["joint"] not in ("kneeL", "kneeR", "ankleL", "ankleR"):
                continue
            side = "L" if m["id"].endswith("_l") else "R"
            org, ins = CHAIN[cid]
            V = np.vstack([xform(bm.load_obj_bytes(zf.read(f"isa_BP3D_4.0_obj_99/{fj}.obj"))[0]) for fj in m["fjs"]])
            if len(V) != m["verts"] or m["id"] not in packed:
                print(f"skip {m['id']}: official {len(V)} verts vs packed {m['verts']}")
                continue
            Pk = np.asarray(packed[m["id"]], dtype=float).reshape(-1, 3)
            # replay of the packer: rigid seat on the shipped bone field, then
            # the Charles axial scale about the centroid (length_fit in meta)
            Rb, tb = rigid(V, V + bm.sample_delta(*g_bad, V))
            A0 = np.hstack([Rb, tb[:, None]])
            lf = mmeta.get("length_fit", {}).get(m["id"], {})
            if lf.get("applied"):
                W0 = apply(A0, V)
                _, cc, ax = bm.principal_length(W0)
                S = np.eye(3) + (float(lf["scale"]) - 1) * np.outer(ax, ax)
                A0 = np.hstack([S @ A0[:, :3], (S @ (A0[:, 3] - cc) + cc)[:, None]])
            perm, dres, _ = packed_order(V, Pk, A0)
            # duplicate official vertices (seams) may share a packed match
            uniq = len(np.unique(np.round(V[perm], 9), axis=0)) == len(np.unique(np.round(V, 9), axis=0))
            print(f"  {m['id']}: packed<-official match max {dres.max()*1000:.2f} mm, median {np.median(dres)*1000:.3f} mm, covers all official positions {uniq}")
            # meshopt quantisation is ~0.01 mm; near-coincident official
            # seam vertices may share a match (positions equal to < 0.05 mm)
            if dres.max() > 0.00005:
                print(f"skip {m['id']}: no clean vertex correspondence")
                continue
            c = V.mean(0)
            _, _, vt = np.linalg.svd(V - c, full_matrices=False)
            u = vt[0]
            sp = (V - c) @ u
            # origin end = the axis end nearer the origin bone (official)
            ob = T[(side, org)]
            o_rows = rows_of(next(b["fj"] for b in bmeta["catalog"]
                                  if b["english"] == ("left " if side == "L" else "right ") + org))
            oc = pre[o_rows].mean(0)
            ic = pre[rows_of(next(b["fj"] for b in bmeta["catalog"]
                                  if b["english"] == ("left " if side == "L" else "right ") + ins))].mean(0)
            if (oc - ic) @ u > 0:
                u, sp = -u, -sp  # s grows from origin to insertion
            t = (sp - sp.min()) / max(sp.max() - sp.min(), 1e-9)
            w = smoothstep(t)[:, None]
            a_o = V[t <= 0.05].mean(0)
            a_i = V[t >= 0.95].mean(0)

            def near(bone, a):
                r = rows_of(next(b["fj"] for b in bmeta["catalog"]
                                 if b["english"] == ("left " if side == "L" else "right ") + bone))
                return float(np.linalg.norm(pre[r] - a, axis=1).min())
            d_o, d_i = near(org, a_o), near(ins, a_i)
            if d_o > ATTACH_MAX_M:
                org = "tibia"
            if d_i > ATTACH_MAX_M:
                ins = "tibia"
            ob = T[(side, org)]
            To = anchored(ob, a_o, *BR[(side, org)])
            Ti = anchored(T[(side, ins)], a_i, *BR[(side, ins)])
            Pn = (1 - w) * To(V) + w * Ti(V)
            span0 = float(np.linalg.norm(a_i - a_o))
            span1 = float(np.linalg.norm(Ti(a_i[None])[0] - To(a_o[None])[0]))
            Pn = Pn[perm]  # packed vertex order
            lo, hi = Pn.min(0), Pn.max(0)
            q = np.round((Pn - lo) / np.maximum(hi - lo, 1e-9) * 65535).astype("<u2")
            out["muscles"][m["id"]] = {
                "verts": int(len(V)),
                "origin": org,
                "official_end_to_bone_mm": [round(d_o * 1000, 1), round(d_i * 1000, 1)],
                "insertion": ins,
                "official_length_mm": round(float(sp.max() - sp.min()) * 1000, 1),
                "end_span_mm": [round(span0 * 1000, 1), round(span1 * 1000, 1)],
                "min": lo.tolist(),
                "max": hi.tolist(),
                "positions_u16_b64": base64.b64encode(q.tobytes()).decode(),
            }
            print(f"{m['id']:28s} {org}->{ins} (ends {d_o*1000:.0f}/{d_i*1000:.0f} mm off bone) official length {float(sp.max()-sp.min())*1000:.0f} mm, end span {span0*1000:.0f} -> {span1*1000:.0f} mm")
    (ROOT / "public/muscles/calf-chain-seat.json").write_text(json.dumps(out) + "\n")


if __name__ == "__main__":
    main()
