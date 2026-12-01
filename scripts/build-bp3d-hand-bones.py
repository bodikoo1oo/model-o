#!/usr/bin/env python3
"""Official BodyParts3D 4.0 hand bones, placed RIGIDLY in the packed frame.

The packed skeleton (public/bones/skeleton.bin) carries the hand bones
after bp3d_regional_fit.py: an axial hand-length squash (hand_L/R_scale
≈ 0.85) and a per-vertex skin clamp (max_pull 30 mm) that tore the
metacarpals, phalanges and the thumb distal phalanx into sheets.

This sidecar reloads each hand bone from the official 99% OBJ (same
mesh density as BodyParts3D publishes it, no decimation, no clamp),
applies only the global stature scale of the packed skeleton (meta.scale)
and the axis swap, then ONE rigid transform per hand: a trimmed ICP of
the official carpals onto the packed carpals (the carpals were never
clamped). Every bone therefore keeps its official shape and its official
position relative to the other hand bones. The display chain/finger seat
then moves each bone rigidly. One uniform scale per hand (about the
carpal centroid) matches the packed hand's reach to the MH skin hand.

The hand intrinsics sidecar (public/muscles/hand-intrinsics.bin) was
placed per group by its own bone-field Kabsch, 19-41 deg off the official
frame and off each other. Each group is an exact rigid image of its OBJ,
so we recover that transform and store, per group, the affine that sends
the packed intrinsics to the same placement as these hand bones
("intrinsics" in the meta; applied at load, no vertex data changed).

Usage: python3 scripts/build-bp3d-hand-bones.py --zip /tmp/bp3d/isa_BP3D_4.0_obj_99.zip
License: BodyParts3D © DBCLS, CC BY 4.0 (LICENSES/BODYPARTS3D.md).
"""
import argparse, base64, gzip, json, struct, zipfile
from pathlib import Path
import numpy as np

ROOT = Path(__file__).resolve().parent.parent
INTRINSICS = {
    "lumbricals_of_hand_r": "FJ1510", "lumbricals_of_hand_l": "FJ1510M",
    "palmar_interossei_of_hand_r": "FJ1511", "palmar_interossei_of_hand_l": "FJ1511M",
    "dorsal_interossei_of_hand_r": "FJ1509", "dorsal_interossei_of_hand_l": "FJ1509M",
}
CARPAL = ("scaphoid", "lunate", "triquetr", "pisiform", "hamate", "capitate", "trapez")


def obj_xyz(data: bytes):
    """Raw OBJ vertex list (no weld), in file order."""
    return np.asarray([tuple(map(float, l.split()[1:4])) for l in data.decode("latin1").splitlines() if l.startswith("v ")], float)


def load_obj(data: bytes):
    vs, fs = [], []
    for line in data.decode("latin1").splitlines():
        if line.startswith("v "):
            vs.append(tuple(map(float, line.split()[1:4])))
        elif line.startswith("f "):
            ids = [int(t.split("/")[0]) - 1 for t in line.split()[1:]]
            for k in range(1, len(ids) - 1):
                fs.append((ids[0], ids[k], ids[k + 1]))
    v, f = np.asarray(vs, float), np.asarray(fs, np.int64)
    # The OBJs repeat coincident vertices along part seams; weld exact
    # duplicates so each bone is one connected, smoothly shaded surface.
    v, inv = np.unique(v, axis=0, return_inverse=True)
    f = inv.reshape(-1)[f]
    f = f[(f[:, 0] != f[:, 1]) & (f[:, 1] != f[:, 2]) & (f[:, 2] != f[:, 0])]
    # Three bones (L thumb distal, R thumb proximal, R little distal) carry
    # one stray triangle floating <1.4 mm off the surface; drop such tiny
    # islands (<= 4 verts) so every bone is a single shell.
    par = np.arange(len(v))
    def find(i):
        while par[i] != i:
            par[i] = par[par[i]]; i = par[i]
        return i
    for a, b, c in f:
        par[find(a)] = find(b); par[find(b)] = find(c)
    root = np.array([find(i) for i in range(len(v))])
    ids, cnt = np.unique(root, return_counts=True)
    keep_v = np.isin(root, ids[cnt > 4])
    f = f[keep_v[f[:, 0]]]
    used = np.unique(f)
    remap = -np.ones(len(v), np.int64); remap[used] = np.arange(len(used))
    return v[used], remap[f]


def read_packed():
    meta = json.loads((ROOT / "public/bones/skeleton.meta.json").read_text())
    buf = (ROOT / "public/bones/skeleton.bin").read_bytes()
    n, ni, nb = struct.unpack_from("<III", buf, 4)
    off = 36
    V = np.frombuffer(buf, "<f4", n * 3, off).reshape(-1, 3).astype(float)
    return meta, V


def nn(src, dst):
    """Nearest dst index and distance for each src point (brute force, chunked)."""
    idx = np.empty(len(src), np.int64); dist = np.empty(len(src))
    for a in range(0, len(src), 512):
        d = ((src[a:a + 512, None, :] - dst[None, :, :]) ** 2).sum(-1)
        idx[a:a + 512] = d.argmin(1); dist[a:a + 512] = np.sqrt(d.min(1))
    return idx, dist


def kabsch(a, b):
    ca, cb = a.mean(0), b.mean(0)
    H = (a - ca).T @ (b - cb)
    U, _, Vt = np.linalg.svd(H)
    D = np.diag([1, 1, np.sign(np.linalg.det(Vt.T @ U.T))])
    R = Vt.T @ D @ U.T
    return R, cb - R @ ca


def max_edge(v, f):
    e = np.concatenate([f[:, [0, 1]], f[:, [1, 2]], f[:, [2, 0]]])
    return float(np.linalg.norm(v[e[:, 0]] - v[e[:, 1]], axis=1).max())


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--zip", default="/tmp/bp3d/isa_BP3D_4.0_obj_99.zip")
    ap.add_argument("--out", default=str(ROOT / "public/bones/hand-bones.bin"))
    args = ap.parse_args()
    meta, PV = read_packed()
    s = float(meta["scale"])
    zf = zipfile.ZipFile(args.zip)
    entries, Vall, Iall, fit, intrinsics = [], [], [], {}, {}
    imeta = json.loads((ROOT / "public/muscles/hand-intrinsics.meta.json").read_text())
    ibuf = (ROOT / "public/muscles/hand-intrinsics.bin").read_bytes()
    IP = np.frombuffer(ibuf, "<f4", struct.unpack_from("<I", ibuf, 4)[0] * 3, 36).reshape(-1, 3).astype(float)
    nv = ni = 0
    for side in ("L", "R"):
        bones = [b for b in meta["catalog"] if b["joint"] == f"wrist{side}"]
        off = {}
        for b in bones:
            v, f = load_obj(zf.read(f"isa_BP3D_4.0_obj_99/{b['fj']}.obj"))
            w = np.stack([v[:, 0], v[:, 2], -v[:, 1]], 1) * s / 1000.0
            off[b["english"]] = (w, f)
        carp = [b for b in bones if any(k in b["english"] for k in CARPAL)]
        src = np.concatenate([off[b["english"]][0] for b in carp])
        dst = np.concatenate([PV[b["v0"]:b["v0"] + b["verts"]] for b in carp])
        R, t = np.eye(3), dst.mean(0) - src.mean(0)
        for it in range(40):
            cur = src @ R.T + t
            j, d = nn(cur, dst)
            keep = d <= np.quantile(d, 0.8)
            R, t = kabsch(src[keep], dst[j[keep]])
        cur = src @ R.T + t
        _, d = nn(cur, dst)
        fit[side] = {"carpal_icp_median_mm": float(np.median(d) * 1000), "carpal_icp_p90_mm": float(np.quantile(d, 0.9) * 1000),
                     "rotation_deg": float(np.degrees(np.arccos(np.clip((np.trace(R) - 1) / 2, -1, 1))))}
        print(side, fit[side])
        # One uniform scale per hand (shape kept, every edge shrinks by the
        # same factor): at stature scale the BodyParts3D hand is longer than
        # the MH skin hand that the packed hand was fitted to (skin tip minus
        # Serup 1.7 mm, bp3d_regional_fit.fit_hand_length). Match the carpal
        # centroid -> middle fingertip reach of the packed hand.
        tip = f"distal phalanx of {'left' if side == 'L' else 'right'} middle finger"
        tb = next(b for b in bones if b["english"] == tip)
        origin = dst.mean(0)
        def reach(a):
            return float(np.linalg.norm(a - origin, axis=1).max())
        packed_len = reach(PV[tb["v0"]:tb["v0"] + tb["verts"]])
        official_len = reach(off[tip][0] @ R.T + t)
        ks = min(1.0, packed_len / official_len)
        fit[side].update(packed_hand_len_mm=round(packed_len * 1000, 2), official_hand_len_mm=round(official_len * 1000, 2),
                         uniform_scale=round(ks, 5))
        print(side, "uniform scale", ks)
        for oid, fj in INTRINSICS.items():
            ie = next(e for e in imeta["catalog"] if e["id"] == oid)
            if ie["joint"] != f"wrist{side}":
                continue
            w = obj_xyz(zf.read(f"isa_BP3D_4.0_obj_99/{fj}.obj"))
            w = np.stack([w[:, 0], w[:, 2], -w[:, 1]], 1) * s / 1000.0
            pk = IP[ie["v0"]:ie["v0"] + ie["verts"]]
            if len(w) != len(pk):
                raise SystemExit(f"{oid}: vertex count {len(w)} != packed {len(pk)}")
            Ri, ti = kabsch(w, pk)
            resid = float(np.linalg.norm(w @ Ri.T + ti - pk, axis=1).max())
            # packed -> official (Ri^T (x - ti)) -> hand placement (R, t, ks about origin)
            M = ks * R @ Ri.T
            c = origin + ks * (t - R @ Ri.T @ ti - origin)
            intrinsics[oid] = {"m": [float(x) for x in M.reshape(-1)], "t": [float(x) for x in c],
                               "packed_rot_deg": round(float(np.degrees(np.arccos(np.clip((np.trace(Ri) - 1) / 2, -1, 1)))), 2),
                               "rigid_resid_mm": round(resid * 1000, 4)}
            print(" ", oid, intrinsics[oid]["packed_rot_deg"], "deg, resid", intrinsics[oid]["rigid_resid_mm"], "mm")
        for b in bones:
            w, f = off[b["english"]]
            p = origin + (w @ R.T + t - origin) * ks
            e = {k: b[k] for k in ("fma", "fj", "english", "latin", "uk", "joint", "jointIndex")}
            e.update(v0=nv, verts=len(p), i0=ni, indices=int(f.size), official_max_edge_mm=round(max_edge(w, f) * 1000, 3))
            if len(p) > 65535:
                raise SystemExit(f"too many verts in {b['english']}")
            entries.append(e)
            Vall.append(p); Iall.append(f.reshape(-1).astype("<u2"))
            nv += len(p); ni += f.size
    V = np.concatenate(Vall); I16 = np.concatenate(Iall)
    header = struct.pack("<4sIIIfffff", b"BPS1", len(V), len(I16), len(entries), float(meta["ansur_stature_m"]),
                         float(V[:, 1].min()), float(V[:, 1].max()), float(V[:, 0].min()), float(V[:, 0].max()))
    buf = bytes(header) + V.astype("<f4").tobytes() + I16.tobytes()
    out = Path(args.out)
    out.write_bytes(buf)
    payload = base64.b64encode(gzip.compress(buf, 9, mtime=0)).decode("ascii")
    Path(str(out) + ".b64").write_text("\n".join(payload[i:i + 76] for i in range(0, len(payload), 76)) + "\n")
    m = {
        "source": "BodyParts3D 4.0, 99% reduced IS-A OBJ meshes at official density (hand bones only), no decimation, no per-vertex clamp; exact-duplicate vertices welded, stray <=4-vertex islands dropped; one rigid carpal ICP and one uniform scale per hand (see fit)",
        "license": "CC-BY-4.0",
        "attribution": "BodyParts3D, © The Database Center for Life Science licensed under CC Attribution 4.0 International",
        "license_note": "LICENSES/BODYPARTS3D.md",
        "source_url": "https://dbarchive.biosciencedbc.jp/data/bodyparts3d/LATEST/isa_BP3D_4.0_obj_99.zip",
        "license_url": "https://dbarchive.biosciencedbc.jp/en/bodyparts3d/lic.html",
        "scale": s,
        "placement": "stature scale + axis swap as skeleton.bin, then one rigid transform per hand (trimmed ICP of official carpals onto packed carpals)",
        "fit": fit,
        "intrinsics": intrinsics,
        "verts": int(len(V)), "tris": int(len(I16) // 3), "bones": len(entries),
        "index_format": "uint16-local", "normals": "computed-at-load",
        "catalog": entries,
    }
    out.with_suffix(".meta.json").write_text(json.dumps(m, ensure_ascii=False, indent=2) + "\n")
    print(f"wrote {out} ({len(buf)} bytes), {len(entries)} bones, {len(V)} verts")


if __name__ == "__main__":
    main()
