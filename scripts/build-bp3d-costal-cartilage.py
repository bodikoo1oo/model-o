#!/usr/bin/env python3
"""Pack the official BodyParts3D (CC BY 4.0) costal cartilages 1–7, both sides.

Source: BodyParts3D / Anatomography version 4.0, 99% polygon-reduced IS-A
set, Database Center for Life Science (DBCLS). License: CC BY 4.0.
Required attribution: "BodyParts3D, © The Database Center for Life Science
licensed under CC Attribution 4.0 International".
FMA 7603/7703/7741/7768/7795/7822/7849 (first … seventh costal cartilage),
right FJ3333/3335/3337/3339/3341/3343/3345, left FJ3239/3242/3245/3248/
3251/3254/3255. BodyParts3D has no separate meshes for cartilages 8–10
(they join the seventh at the costal margin); none are invented.

The packed skeleton (public/bones/skeleton.bin) is the official bones after
the crown-to-toe scale, the published female regional fit, the skin seat
and grid decimation, so its build cannot be replayed for extra meshes.
Each cartilage is carried into that frame by the bones it touches in the
source (every one touches its rib and the sternum within 0.3 mm):
  1. the source rib N and the sternum parts (manubrium, body, xiphoid) are
     mapped to the packed ones by an affine ICP fit each (residual logged);
  2. each cartilage vertex takes the fits of those bones, weighted
     1/(d² + ε²)² by its source distance d to each (ε 5 mm);
  3. the vertices that touch a bone in the source (≤ 1 mm) are put back on
     the packed bone surface, and that correction is spread smoothly
     (Gaussian, σ 6 mm) so the cartilage meets its rib and the sternum
     with no gap.
Full official resolution is kept (no decimation). The runtime carries the
cartilages from this raw frame onto the seated ribs (costal-cartilage-seat.ts).
"""
from __future__ import annotations

import base64
import gzip
import json
import struct
import zipfile
from pathlib import Path

import numpy as np
from scipy.spatial import cKDTree

ROOT = Path(__file__).resolve().parents[1]
ZIP = Path("/tmp/bp3d/isa_BP3D_4.0_obj_99.zip")
OUT = ROOT / "public/cartilage/costal.bin"
EPS_M = 0.005
CONTACT_M = 0.001
SIGMA_M = 0.006
ORD = ["first", "second", "third", "fourth", "fifth", "sixth", "seventh"]
UK_ORD = ["1-й", "2-й", "3-й", "4-й", "5-й", "6-й", "7-й"]
LAT_ORD = ["primae", "secundae", "tertiae", "quartae", "quintae", "sextae", "septimae"]
FMA = ["FMA7603", "FMA7703", "FMA7741", "FMA7768", "FMA7795", "FMA7822", "FMA7849"]
FJ = {"right": ["FJ3333", "FJ3335", "FJ3337", "FJ3339", "FJ3341", "FJ3343", "FJ3345"],
      "left": ["FJ3239", "FJ3242", "FJ3245", "FJ3248", "FJ3251", "FJ3254", "FJ3255"]}
STERNUM = ["manubrium", "body of sternum", "xiphoid process"]
SKIN_BONES = ["pelvis", "lumbar", "thoracic", "neck", "head", "shoulderL", "elbowL", "wristL",
              "shoulderR", "elbowR", "wristR", "hipL", "kneeL", "ankleL", "ballL",
              "hipR", "kneeR", "ankleR", "ballR"]


def load_obj(zf, fj):
    vs, fs = [], []
    for line in zf.read(f"isa_BP3D_4.0_obj_99/{fj}.obj").decode("latin1").splitlines():
        if line.startswith("v "):
            vs.append(tuple(map(float, line.split()[1:4])))
        elif line.startswith("f "):
            ids = [int(t.split("/")[0]) - 1 for t in line.split()[1:]]
            fs.append(ids[:3])
            if len(ids) == 4:
                fs.append([ids[0], ids[2], ids[3]])
    return np.asarray(vs, float), np.asarray(fs, np.int64)


def load_skeleton():
    meta = json.loads((ROOT / "public/bones/skeleton.meta.json").read_text())
    buf = (ROOT / "public/bones/skeleton.bin").read_bytes()
    n, ni = struct.unpack_from("<II", buf, 4)
    V = np.frombuffer(buf, "<f4", n * 3, 36).reshape(-1, 3).astype(float)
    I = np.frombuffer(buf, "<u2", ni, 36 + n * 12).astype(np.int64)
    bones = {}
    for e in meta["catalog"]:
        bones[e["english"]] = (V[e["v0"]:e["v0"] + e["verts"]], I[e["i0"]:e["i0"] + e["indices"]].reshape(-1, 3), e)
    return meta, bones


def affine_icp(src, dst, iters=40):
    """Affine A (3×4) with A·[src,1] ≈ dst surface (symmetric nearest points)."""
    A = np.hstack([np.eye(3), (dst.mean(0) - src.mean(0))[:, None]])
    td, H = cKDTree(dst), np.hstack([src, np.ones((len(src), 1))])
    for _ in range(iters):
        X = H @ A.T
        _, j = td.query(X)
        _, k = cKDTree(X).query(dst)
        Hs = np.vstack([H, H[k]])
        Ys = np.vstack([dst[j], dst])
        A = np.linalg.lstsq(Hs, Ys, rcond=None)[0].T
    X = H @ A.T
    res = cKDTree(X).query(dst)[0]
    return A, float(np.mean(res)), float(np.percentile(res, 95))


def closest_on_mesh(P, V, F):
    """Closest point on triangles (brute over candidate triangles near the nearest vertex)."""
    tv = cKDTree(V)
    vt = [[] for _ in range(len(V))]
    for t, f in enumerate(F):
        for v in f:
            vt[v].append(t)
    out = np.empty_like(P)
    for i, p in enumerate(P):
        _, near = tv.query(p, k=min(8, len(V)))
        cand = {t for v in np.atleast_1d(near) for t in vt[v]}
        best, bq = np.inf, p
        for t in cand:
            q = closest_tri(p, *V[F[t]])
            d = np.sum((p - q) ** 2)
            if d < best:
                best, bq = d, q
        out[i] = bq
    return out


def closest_tri(p, a, b, c):
    ab, ac, ap = b - a, c - a, p - a
    d1, d2 = ab @ ap, ac @ ap
    if d1 <= 0 and d2 <= 0:
        return a
    bp = p - b
    d3, d4 = ab @ bp, ac @ bp
    if d3 >= 0 and d4 <= d3:
        return b
    vc = d1 * d4 - d3 * d2
    if vc <= 0 and d1 >= 0 and d3 <= 0:
        return a + ab * (d1 / (d1 - d3))
    cp = p - c
    d5, d6 = ab @ cp, ac @ cp
    if d6 >= 0 and d5 <= d6:
        return c
    vb = d5 * d2 - d1 * d6
    if vb <= 0 and d2 >= 0 and d6 <= 0:
        return a + ac * (d2 / (d2 - d6))
    va = d3 * d6 - d5 * d4
    if va <= 0 and d4 - d3 >= 0 and d5 - d6 >= 0:
        return b + (c - b) * ((d4 - d3) / ((d4 - d3) + (d5 - d6)))
    den = 1 / (va + vb + vc)
    return a + ab * vb * den + ac * vc * den


def main():
    meta, bones = load_skeleton()
    s = meta["scale"]
    x0 = lambda v: np.c_[v[:, 0] * s / 1000, v[:, 2] * s / 1000, -v[:, 1] * s / 1000]
    zf = zipfile.ZipFile(ZIP)
    fj_of = {e["english"]: e["fj"] for e in meta["catalog"]}
    fits, src = {}, {}
    for name in STERNUM + [f"{sd} {o} rib" for sd in ("right", "left") for o in ORD]:
        v, _ = load_obj(zf, fj_of[name])
        src[name] = x0(v)
        A, mean_r, p95 = affine_icp(src[name], bones[name][0])
        fits[name] = A
        print(f"  fit {name:24s} residual mean {mean_r*1000:.2f} p95 {p95*1000:.2f} mm")
    st_src = np.vstack([src[n] for n in STERNUM])
    catalog, all_v, all_i, log = [], [], [], {}
    for side in ("right", "left"):
        for k in range(7):
            fj = FJ[side][k]
            v, f = load_obj(zf, fj)
            c = x0(v)
            rib = f"{side} {ORD[k]} rib"
            groups = [(rib, [rib])] + [(n, [n]) for n in STERNUM]
            W, X, dsrc = [], [], {}
            H = np.hstack([c, np.ones((len(c), 1))])
            for g, names in groups:
                d = cKDTree(src[names[0]]).query(c)[0]
                dsrc[g] = d
                W.append(1 / (d ** 2 + EPS_M ** 2) ** 2)
                X.append(H @ fits[names[0]].T)
            W = np.array(W)
            W /= W.sum(0)
            P = sum(W[i][:, None] * X[i] for i in range(len(groups)))
            # contact correction onto the packed bone surfaces
            offs, at = [], []
            for g, _ in groups:
                m = dsrc[g] <= CONTACT_M
                if not m.any():
                    continue
                bv, bf, _ = bones[g]
                q = closest_on_mesh(P[m], bv, bf)
                offs.append(q - P[m])
                at.append(P[m])
            gaps_before = {g: float(cKDTree(bones[g][0]).query(P[dsrc[g] <= CONTACT_M])[0].min() * 1000) if (dsrc[g] <= CONTACT_M).any() else None for g, _ in groups}
            if offs:
                O, A_ = np.vstack(offs), np.vstack(at)
                d2 = ((P[:, None, :] - A_[None, :, :]) ** 2).sum(-1)
                G = np.exp(-d2 / (2 * SIGMA_M ** 2))
                P = P + (G @ O) / np.maximum(G.sum(1), 1.0)[:, None]
            oid = f"costal_cartilage_{k + 1}_{'r' if side == 'right' else 'l'}"
            entry_log = {"kind": "source_contact_affine_blend_then_surface_snap", "eps_m": EPS_M, "contact_m": CONTACT_M,
                         "sigma_m": SIGMA_M, "contacts": {g: int((dsrc[g] <= CONTACT_M).sum()) for g, _ in groups}}
            log[oid] = entry_log
            v0 = sum(len(a) for a in all_v)
            i0 = sum(len(a) for a in all_i)
            idx = f.reshape(-1)
            catalog.append({
                "id": oid,
                "uk": f"{'Правий' if side == 'right' else 'Лівий'} {UK_ORD[k]} реберний хрящ",
                "latin": f"cartilago costalis costae {LAT_ORD[k]} {'dextra' if side == 'right' else 'sinistra'}",
                "english": f"{side} {ORD[k]} costal cartilage",
                "ontology": "FMA:" + FMA[k][3:], "fma": FMA[k], "parts": [fj],
                "rib": rib, "joint": "thoracic", "jointIndex": SKIN_BONES.index("thoracic"),
                "v0": int(v0), "verts": int(len(P)), "i0": int(i0), "indices": int(len(idx)),
                "centroid": [float(x) for x in P.mean(0)],
                "bbox": {"min": [float(x) for x in P.min(0)], "max": [float(x) for x in P.max(0)]},
                "seat": entry_log,
            })
            all_v.append(P.astype(np.float32))
            all_i.append(idx)
            print(f"  {oid}: {len(P)} verts, contacts {entry_log['contacts']}")
    V = np.vstack(all_v).astype("<f4")
    I16 = np.concatenate(all_i)
    if I16.max() > 65534:
        raise SystemExit("index overflow")
    I16 = I16.astype("<u2")
    header = struct.pack("<4sIIIfffff", b"ORG1", len(V), int(I16.size), len(catalog), meta["ansur_stature_m"],
                         float(V[:, 1].min()), float(V[:, 1].max()), float(V[:, 0].min()), float(V[:, 0].max()))
    buf = bytes(header) + V.tobytes() + I16.tobytes()
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_bytes(buf)
    gz = gzip.compress(buf, compresslevel=9)
    payload = base64.b64encode(gz).decode("ascii")
    Path(str(OUT) + ".b64").write_text("\n".join(payload[i:i + 76] for i in range(0, len(payload), 76)) + "\n")
    out_meta = {
        "source": "BodyParts3D / Anatomography version 4.0, 99% polygon-reduced IS-A set, Database Center for Life Science (DBCLS)",
        "license": "CC-BY-4.0",
        "attribution": "BodyParts3D, © The Database Center for Life Science licensed under CC Attribution 4.0 International",
        "license_note": "LICENSES/BODYPARTS3D.md",
        "source_url": "https://dbarchive.biosciencedbc.jp/data/bodyparts3d/LATEST/isa_BP3D_4.0_obj_99.zip",
        "license_url": "https://dbarchive.biosciencedbc.jp/en/bodyparts3d/lic.html",
        "frame": "raw packed skeleton (public/bones/skeleton.bin), before the runtime seats",
        "missing_in_source_note": "BodyParts3D 4.0 has costal cartilage meshes for ribs 1–7 only; cartilages 8–10 (joined to the 7th at the costal margin) are not present and are not invented.",
        "scale": s, "source_stature_m": meta["source_stature_m"], "ansur_stature_m": meta["ansur_stature_m"],
        "verts": int(len(V)), "tris": int(I16.size // 3), "organs": len(catalog), "index_format": "uint16-local",
        "bytes": len(buf), "gzip_bytes": len(gz),
        "bbox": {"miny": float(V[:, 1].min()), "maxy": float(V[:, 1].max())},
        "catalog": catalog, "joints": SKIN_BONES,
    }
    (OUT.parent / "costal.meta.json").write_text(json.dumps(out_meta, indent=2, ensure_ascii=False) + "\n")
    print(f"wrote {OUT} ({len(buf)} bytes)")


if __name__ == "__main__":
    main()
