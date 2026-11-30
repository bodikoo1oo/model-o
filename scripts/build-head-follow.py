#!/usr/bin/env python3
"""Build a per-bone old→new similarity so official MUS2 head/neck muscles
can follow the regional head AP seat at display time. Official-density
MUS2 is not rebuilt. Match is by catalog fj (same BoneParts3D mesh).
"""
from __future__ import annotations

import argparse
import json
import struct
from pathlib import Path

import numpy as np

ROOT = Path("/workspace/model-o")


def load_bps1(bin_path: Path, meta_path: Path):
    meta = json.loads(meta_path.read_text())
    raw = bin_path.read_bytes()
    n = struct.unpack_from("<I", raw, 4)[0]
    pos = np.frombuffer(raw, dtype="<f4", count=n * 3, offset=36).reshape(n, 3).copy()
    return pos, meta["catalog"], meta


def stats(v: np.ndarray):
    c = v.mean(0)
    # axis scale from 10–90 percentile span so outliers don't dominate
    p10, p90 = np.percentile(v, [10, 90], axis=0)
    span = np.maximum(p90 - p10, 1e-6)
    return c, span


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--old-bin", type=Path, default=Path("/tmp/bones-before-head-fit/skeleton.bin"))
    ap.add_argument("--old-meta", type=Path, default=Path("/tmp/bones-before-head-fit/skeleton.meta.json"))
    ap.add_argument("--new-bin", type=Path, default=ROOT / "public/bones/skeleton.bin")
    ap.add_argument("--new-meta", type=Path, default=ROOT / "public/bones/skeleton.meta.json")
    ap.add_argument("--out", type=Path, default=ROOT / "public/bones/head-follow.json")
    args = ap.parse_args()

    old_pos, old_cat, old_meta = load_bps1(args.old_bin, args.old_meta)
    new_pos, new_cat, new_meta = load_bps1(args.new_bin, args.new_meta)
    old_by = {b["fj"]: b for b in old_cat}
    bones = []
    moved = 0
    for nb in new_cat:
        ob = old_by.get(nb["fj"])
        if ob is None:
            continue
        ov = old_pos[ob["v0"]: ob["v0"] + ob["verts"]]
        nv = new_pos[nb["v0"]: nb["v0"] + nb["verts"]]
        if len(ov) < 3 or len(nv) < 3:
            continue
        oc, _ = stats(ov)
        nc, _ = stats(nv)
        # Translation only. Independent grid-decimation makes a span ratio
        # an unreliable scale (it was hitting the clamp on zygoma / frontal).
        # Lateral expansion of the uncrushed face is carried by the zygomatic
        # and maxilla centroids moving outward (~13 mm per side).
        scale = [1.0, 1.0, 1.0]
        delta = (nc - oc).tolist()
        dist = float(np.linalg.norm(nc - oc))
        changed = dist > 0.0005
        if changed:
            moved += 1
        bones.append({
            "fj": nb["fj"],
            "english": nb["english"],
            "joint": nb["joint"],
            "old_c": [round(float(x), 6) for x in oc],
            "new_c": [round(float(x), 6) for x in nc],
            "scale": scale,
            "delta_mm": [round(d * 1000, 3) for d in delta],
            "changed": changed,
        })

    dz = None
    seat = (new_meta.get("regional_fit") or {}).get("head_ap_seat") or {}
    if "dz_mm" in seat:
        dz = seat["dz_mm"] / 1000.0

    out = {
        "source": "per-FJ similarity from the pre-head-fit BPS1 pack to the current pack",
        "official_mus2": "unchanged; this sidecar is applied at display time",
        "head_ap_seat_dz_m": dz,
        "bones": bones,
        "n_bones": len(bones),
        "n_changed": moved,
    }
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(out, indent=2) + "\n")
    print(f"wrote {args.out}  {moved}/{len(bones)} bones changed")
    # show biggest deltas
    bones.sort(key=lambda b: -abs(b["delta_mm"][2]))
    for b in bones[:15]:
        print(f"  {b['english']:40s} Δmm {b['delta_mm']}  scale {b['scale']}")


if __name__ == "__main__":
    main()
