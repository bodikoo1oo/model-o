/**
 * Shading-only softening of the fitted skin's pelvic band.
 *
 * The ANSUR buttock-girth fit (scripts/build-mh-skin.py) left a hard
 * gluteal shelf and a lower-abdominal crease in the MakeHuman mesh
 * (shots a05 / p04). Reshaping the vertices at display time crumpled
 * the sparse, stretched triangles there (shot p03), so positions are
 * left exactly as fitted and only the normals are relaxed: the crease
 * reads as a soft fold instead of a cut. This pass leaves the silhouette
 * unchanged; the iliac flank step itself is faired geometrically, in a
 * narrow fold-guarded band, by hip-fairing.ts before this runs.
 */
import type { MakeHumanSkinData } from "./mh-skin.ts";

/** Between the crotch (ANSUR 782 mm) and just above the omphalion waist (980 mm). */
export const SOFT_BAND = { y0: 0.76, y1: 1.06, taper: 0.04 } as const;
export const SOFT_ITERATIONS = 10;

function smoothstep(a: number, b: number, x: number) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

export function softBandWeight(y: number, band: { y0: number; y1: number; taper: number } = SOFT_BAND): number {
  return smoothstep(band.y0, band.y0 + band.taper, y) * (1 - smoothstep(band.y1 - band.taper, band.y1, y));
}

export function softenPelvicNormals(
  skin: MakeHumanSkinData,
  opts: { iterations?: number; band?: { y0: number; y1: number; taper: number } } = {},
): MakeHumanSkinData {
  const n = skin.positions.length / 3;
  const nb: Set<number>[] = Array.from({ length: n }, () => new Set<number>());
  for (let t = 0; t < skin.indices.length; t += 3) {
    const a = skin.indices[t]!, b = skin.indices[t + 1]!, c = skin.indices[t + 2]!;
    nb[a]!.add(b).add(c);
    nb[b]!.add(a).add(c);
    nb[c]!.add(a).add(b);
  }
  const w = new Float32Array(n);
  for (let i = 0; i < n; i++) w[i] = softBandWeight(skin.positions[i * 3 + 1]!, opts.band);
  let cur = skin.normals.slice();
  const next = new Float32Array(cur.length);
  for (let it = 0; it < (opts.iterations ?? SOFT_ITERATIONS); it++) {
    for (let i = 0; i < n; i++) {
      const s = i * 3;
      const wi = w[i]!;
      if (wi <= 0) { next[s] = cur[s]!; next[s + 1] = cur[s + 1]!; next[s + 2] = cur[s + 2]!; continue; }
      let x = cur[s]!, y = cur[s + 1]!, z = cur[s + 2]!;
      for (const j of nb[i]!) { x += cur[j * 3]!; y += cur[j * 3 + 1]!; z += cur[j * 3 + 2]!; }
      const l = Math.hypot(x, y, z) || 1;
      x /= l; y /= l; z /= l;
      const bx = cur[s]! + (x - cur[s]!) * wi, by = cur[s + 1]! + (y - cur[s + 1]!) * wi, bz = cur[s + 2]! + (z - cur[s + 2]!) * wi;
      const m = Math.hypot(bx, by, bz) || 1;
      next[s] = bx / m; next[s + 1] = by / m; next[s + 2] = bz / m;
    }
    cur = Float32Array.from(next);
  }
  return { ...skin, normals: cur };
}
