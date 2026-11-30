/**
 * Signed distance from a point to the MakeHuman skin surface, restricted
 * to a triangle subset (e.g. one leg plus the trunk, never the other leg
 * or the hanging arms). Nearest point on the nearest triangle; the sign
 * and push direction come from the barycentric blend of the skin's own
 * vertex normals at that point (positive = outside the skin).
 *
 * Pure geometry on the CC0 MakeHuman mesh, no tissue values.
 */
import type { MakeHumanSkinData } from "./mh-skin.ts";

export type SkinSurfaceIndex = {
  skin: MakeHumanSkinData;
  cell: number;
  /** Kept vertex ids per grid cell. */
  grid: Map<number, number[]>;
  /** Kept triangles (first-index offsets into skin.indices) incident to each vertex. */
  vertTris: Map<number, number[]>;
};

export type SkinHit = {
  /** Signed distance, metres; > 0 means outside the skin. */
  d: number;
  /** Outward unit normal at the nearest point. */
  nx: number;
  ny: number;
  nz: number;
  /** Nearest point on the skin. */
  qx: number;
  qy: number;
  qz: number;
};

const key = (ix: number, iy: number, iz: number) => ((ix + 512) * 1024 + (iy + 512)) * 1024 + (iz + 512);

/** Spatial index over the kept skin triangles (all three corners kept). */
export function buildSkinSurfaceIndex(
  skin: MakeHumanSkinData,
  keepVertex: (i: number) => boolean,
  cell = 0.035,
): SkinSurfaceIndex {
  const idx = skin.indices;
  const p = skin.positions;
  const vertTris = new Map<number, number[]>();
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t]!, b = idx[t + 1]!, c = idx[t + 2]!;
    if (!(keepVertex(a) && keepVertex(b) && keepVertex(c))) continue;
    for (const v of [a, b, c]) {
      let l = vertTris.get(v);
      if (!l) vertTris.set(v, (l = []));
      l.push(t);
    }
  }
  const grid = new Map<number, number[]>();
  for (const v of vertTris.keys()) {
    const k = key(Math.floor(p[v * 3]! / cell), Math.floor(p[v * 3 + 1]! / cell), Math.floor(p[v * 3 + 2]! / cell));
    let l = grid.get(k);
    if (!l) grid.set(k, (l = []));
    l.push(v);
  }
  return { skin, cell, grid, vertTris };
}

/** Closest point on triangle (Ericson, Real-Time Collision Detection 5.1.5). Returns barycentrics. */
function closestBary(
  px: number, py: number, pz: number,
  ax: number, ay: number, az: number,
  bx: number, by: number, bz: number,
  cx: number, cy: number, cz: number,
): [number, number, number] {
  const abx = bx - ax, aby = by - ay, abz = bz - az;
  const acx = cx - ax, acy = cy - ay, acz = cz - az;
  const apx = px - ax, apy = py - ay, apz = pz - az;
  const d1 = abx * apx + aby * apy + abz * apz;
  const d2 = acx * apx + acy * apy + acz * apz;
  if (d1 <= 0 && d2 <= 0) return [1, 0, 0];
  const bpx = px - bx, bpy = py - by, bpz = pz - bz;
  const d3 = abx * bpx + aby * bpy + abz * bpz;
  const d4 = acx * bpx + acy * bpy + acz * bpz;
  if (d3 >= 0 && d4 <= d3) return [0, 1, 0];
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) {
    const v = d1 / (d1 - d3);
    return [1 - v, v, 0];
  }
  const cpx = px - cx, cpy = py - cy, cpz = pz - cz;
  const d5 = abx * cpx + aby * cpy + abz * cpz;
  const d6 = acx * cpx + acy * cpy + acz * cpz;
  if (d6 >= 0 && d5 <= d6) return [0, 0, 1];
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) {
    const w = d2 / (d2 - d6);
    return [1 - w, 0, w];
  }
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    const w = (d4 - d3) / (d4 - d3 + (d5 - d6));
    return [0, 1 - w, w];
  }
  const denom = 1 / (va + vb + vc);
  const v = vb * denom, w = vc * denom;
  return [1 - v - w, v, w];
}

let seenTri = new Uint32Array(0);
let stamp = 0;

/** Nearest kept skin vertex by expanding cell rings (up to maxRing). */
function nearestVertex(index: SkinSurfaceIndex, px: number, py: number, pz: number, maxRing: number): number {
  const { grid, cell, skin } = index;
  const p = skin.positions;
  const ix = Math.floor(px / cell), iy = Math.floor(py / cell), iz = Math.floor(pz / cell);
  let best = Infinity, bv = -1;
  for (let r = 0; r <= maxRing; r++) {
    for (let dx = -r; dx <= r; dx++)
      for (let dy = -r; dy <= r; dy++)
        for (let dz = -r; dz <= r; dz++) {
          if (Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz)) !== r) continue;
          const l = grid.get(key(ix + dx, iy + dy, iz + dz));
          if (!l) continue;
          for (const v of l) {
            const d2 = (p[v * 3]! - px) ** 2 + (p[v * 3 + 1]! - py) ** 2 + (p[v * 3 + 2]! - pz) ** 2;
            if (d2 < best) { best = d2; bv = v; }
          }
        }
    // Any vertex in a farther ring is at least r * cell away.
    if (bv >= 0 && Math.sqrt(best) <= r * cell) break;
  }
  return bv;
}

/**
 * Signed distance to the kept skin: nearest kept vertex, then the
 * nearest point over the triangles of that vertex and its one-ring
 * neighbours. Null if no kept vertex lies within maxRing cells.
 */
export function signedSkinDistance(
  index: SkinSurfaceIndex,
  px: number, py: number, pz: number,
  maxRing = 4,
  /** Beyond this nearest-vertex distance the vertex normal alone gives the
   *  sign and the vertex distance the magnitude (deep / far points). */
  exactWithin = Infinity,
): SkinHit | null {
  const { skin, vertTris } = index;
  const p = skin.positions, nrm = skin.normals, idx = skin.indices;
  const v0 = nearestVertex(index, px, py, pz, maxRing);
  if (v0 < 0) return null;
  {
    const ex = px - p[v0 * 3]!, ey = py - p[v0 * 3 + 1]!, ez = pz - p[v0 * 3 + 2]!;
    const dv = Math.hypot(ex, ey, ez);
    if (dv > exactWithin) {
      const nx = nrm[v0 * 3]!, ny = nrm[v0 * 3 + 1]!, nz = nrm[v0 * 3 + 2]!;
      const sgn = ex * nx + ey * ny + ez * nz >= 0 ? 1 : -1;
      return { d: sgn * dv, nx, ny, nz, qx: p[v0 * 3]!, qy: p[v0 * 3 + 1]!, qz: p[v0 * 3 + 2]! };
    }
  }
  if (seenTri.length < idx.length / 3) { seenTri = new Uint32Array(idx.length / 3); stamp = 0; }
  if (stamp > 0xfffffff0) { seenTri.fill(0); stamp = 0; }
  stamp++;
  let best = Infinity, bt = -1, b0 = 0, b1 = 0, b2 = 0;
  const ring = vertTris.get(v0) ?? [];
  for (const t0 of ring) for (let kk = 0; kk < 3; kk++) for (const t of vertTris.get(idx[t0 + kk]!) ?? []) {
    if (seenTri[t / 3] === stamp) continue;
    seenTri[t / 3] = stamp;
    const a = idx[t]! * 3, b = idx[t + 1]! * 3, c = idx[t + 2]! * 3;
    const [u, v, w] = closestBary(px, py, pz, p[a]!, p[a + 1]!, p[a + 2]!, p[b]!, p[b + 1]!, p[b + 2]!, p[c]!, p[c + 1]!, p[c + 2]!);
    const qx = u * p[a]! + v * p[b]! + w * p[c]!;
    const qy = u * p[a + 1]! + v * p[b + 1]! + w * p[c + 1]!;
    const qz = u * p[a + 2]! + v * p[b + 2]! + w * p[c + 2]!;
    const d2 = (px - qx) ** 2 + (py - qy) ** 2 + (pz - qz) ** 2;
    if (d2 < best) { best = d2; bt = t; b0 = u; b1 = v; b2 = w; }
  }
  if (bt < 0) return null;
  const a = idx[bt]! * 3, b = idx[bt + 1]! * 3, c = idx[bt + 2]! * 3;
  let nx = b0 * nrm[a]! + b1 * nrm[b]! + b2 * nrm[c]!;
  let ny = b0 * nrm[a + 1]! + b1 * nrm[b + 1]! + b2 * nrm[c + 1]!;
  let nz = b0 * nrm[a + 2]! + b1 * nrm[b + 2]! + b2 * nrm[c + 2]!;
  const nl = Math.hypot(nx, ny, nz) || 1;
  nx /= nl; ny /= nl; nz /= nl;
  const qx = b0 * p[a]! + b1 * p[b]! + b2 * p[c]!;
  const qy = b0 * p[a + 1]! + b1 * p[b + 1]! + b2 * p[c + 1]!;
  const qz = b0 * p[a + 2]! + b1 * p[b + 2]! + b2 * p[c + 2]!;
  const dist = Math.sqrt(best);
  const s = (px - qx) * nx + (py - qy) * ny + (pz - qz) * nz;
  return { d: s >= 0 ? dist : -dist, nx, ny, nz, qx, qy, qz };
}
