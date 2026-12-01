#!/usr/bin/env python3
"""Pixel check for see-through voids in leg muscle-view screenshots.

Render the muscle-only shots with a magenta scene background and the
floor hidden (legs shot script: BG=0xff00ff), then run:

    python3 scripts/check-leg-voids.py SHOT.png[:x0,y0,x1,y1] ...

For each shot (optionally cropped to a leg box in image pixels; the
crop edge counts as the outside) it reports
  * enclosed background: magenta pixels not connected to the image
    border, i.e. holes you can see through inside the silhouette;
  * near-black pixels inside the silhouette (max channel < 28), the
    old depth-only occluder look.
Exit status 1 if any hole >= --min-hole px or near-black > --max-black.
"""
import argparse
from collections import deque

import numpy as np
from PIL import Image

EDGE = 4


def analyse(path, box, min_hole, mask_path=None):
    img = Image.open(path).convert("RGB")
    if box:
        img = img.crop(box)
    im = np.asarray(img).astype(np.int16)
    r, g, b = im[..., 0], im[..., 1], im[..., 2]
    bg = (r > 190) & (g < 90) & (b > 190)
    h, w = bg.shape
    outside = np.zeros_like(bg)
    q = deque()
    # Seed from every background pixel within EDGE px of the crop edge, so
    # a 1-px UI frame or anti-aliased border does not cut the background off.
    edge = np.zeros_like(bg)
    edge[:EDGE, :] = edge[-EDGE:, :] = edge[:, :EDGE] = edge[:, -EDGE:] = True
    for y, x in zip(*np.nonzero(bg & edge)):
        outside[y, x] = True; q.append((y, x))
    while q:
        y, x = q.popleft()
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            yy, xx = y + dy, x + dx
            if 0 <= yy < h and 0 <= xx < w and bg[yy, xx] and not outside[yy, xx]:
                outside[yy, xx] = True; q.append((yy, xx))
    sel = np.ones_like(bg)
    enclosed = bg & ~outside & sel
    # group enclosed pixels into components
    seen = np.zeros_like(bg); holes = []
    ys, xs = np.nonzero(enclosed)
    for y, x in zip(ys, xs):
        if seen[y, x]:
            continue
        comp = 0; bx0, by0, bx1, by1 = x, y, x, y
        q = deque([(y, x)]); seen[y, x] = True
        while q:
            cy, cx = q.popleft(); comp += 1
            bx0, by0, bx1, by1 = min(bx0, cx), min(by0, cy), max(bx1, cx), max(by1, cy)
            for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                yy, xx = cy + dy, cx + dx
                if 0 <= yy < h and 0 <= xx < w and enclosed[yy, xx] and not seen[yy, xx]:
                    seen[yy, xx] = True; q.append((yy, xx))
        if comp >= min_hole:
            holes.append((comp, (bx0, by0, bx1, by1)))
    body = ~bg & sel
    black = body & (im.max(axis=2) < 28)
    if mask_path:
        vis = np.asarray(img).copy()
        vis[enclosed] = (0, 255, 0)
        vis[black] = (255, 255, 0)
        Image.fromarray(vis).save(mask_path)
    return holes, int(black.sum()), int(body.sum())


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("shots", nargs="+")
    ap.add_argument("--min-hole", type=int, default=40)
    ap.add_argument("--max-black", type=int, default=200)
    ap.add_argument("--mask-dir", help="write <name>.mask.png: green = enclosed hole, yellow = near-black")
    a = ap.parse_args()
    bad = False
    for spec in a.shots:
        path, _, b = spec.partition(":")
        box = tuple(int(v) for v in b.split(",")) if b else None
        mask = None
        if a.mask_dir:
            import os
            mask = os.path.join(a.mask_dir, os.path.basename(path).rsplit(".", 1)[0] + ".mask.png")
        holes, black, body = analyse(path, box, a.min_hole, mask)
        holes = [(n, tuple(int(v) for v in bb)) for n, bb in holes]
        ok = not holes and black <= a.max_black
        bad |= not ok
        print(f"{'OK  ' if ok else 'FAIL'} {path} body={body}px near-black={black}px holes={holes}")
    raise SystemExit(1 if bad else 0)


if __name__ == "__main__":
    main()
