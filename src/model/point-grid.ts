/** Uniform-grid nearest-point lookup and a coarse distance field (display-time seats). */
export type PointGrid = { nearest: (x: number, y: number, z: number, maxR?: number) => number };

const OFF = 512;
const key = (a: number, b: number, c: number) => ((a + OFF) * 1024 + (b + OFF)) * 1024 + (c + OFF);

export function makePointGrid(pts: ArrayLike<number>, cell = 0.01): PointGrid {
  const g = new Map<number, number[]>();
  for (let i = 0; i < pts.length; i += 3) {
    const k = key(Math.floor(pts[i]! / cell), Math.floor(pts[i + 1]! / cell), Math.floor(pts[i + 2]! / cell));
    let l = g.get(k);
    if (!l) g.set(k, (l = []));
    l.push(i);
  }
  return {
    /** Distance to the nearest point, or Infinity beyond maxR. */
    nearest(x, y, z, maxR = 0.3) {
      const ix = Math.floor(x / cell), iy = Math.floor(y / cell), iz = Math.floor(z / cell);
      let m2 = Infinity;
      const rMax = Math.ceil(maxR / cell);
      for (let r = 0; r <= rMax; r++) {
        if (m2 < ((r - 1) * cell) ** 2) break;
        for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) {
          const edge = Math.abs(a) === r || Math.abs(b) === r;
          const step = edge ? 1 : 2 * r || 1;
          for (let c = -r; c <= r; c += step) {
            const l = g.get(key(ix + a, iy + b, iz + c));
            if (!l) continue;
            for (const i of l) {
              const d = (pts[i]! - x) ** 2 + (pts[i + 1]! - y) ** 2 + (pts[i + 2]! - z) ** 2;
              if (d < m2) m2 = d;
            }
          }
        }
      }
      const m = Math.sqrt(m2);
      return m <= maxR ? m : Infinity;
    },
  };
}

/**
 * Distance (m) to a point set, sampled on a voxel grid around it out to
 * `reach` and read back trilinearly; Infinity outside the box. Each voxel
 * carries its nearest point (seeded at the voxels around every point, then
 * propagated in two raster passes), and the distance to that point is
 * exact, so the field error stays well under a cell for smooth sets.
 */
export function makeDistanceField(pts: ArrayLike<number>, reach: number, cell = 0.004): (x: number, y: number, z: number) => number {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pts.length; i += 3) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k]!, pts[i + k]!); hi[k] = Math.max(hi[k]!, pts[i + k]!); }
  if (!(lo[0]! < Infinity)) return () => Infinity;
  const org = lo.map((v) => v - reach - cell);
  const n = [0, 1, 2].map((k) => Math.ceil((hi[k]! - lo[k]! + 2 * reach + 2 * cell) / cell) + 1);
  const [nx, ny, nz] = n as [number, number, number];
  const near = new Int32Array(nx * ny * nz).fill(-1);
  const f = new Float32Array(nx * ny * nz).fill(Infinity);
  const at = (x: number, y: number, z: number) => x + nx * (y + ny * z);
  const dist = (j: number, x: number, y: number, z: number) =>
    Math.hypot(org[0]! + x * cell - pts[j]!, org[1]! + y * cell - pts[j + 1]!, org[2]! + z * cell - pts[j + 2]!);
  for (let i = 0; i < pts.length; i += 3) {
    const x0 = Math.floor((pts[i]! - org[0]!) / cell), y0 = Math.floor((pts[i + 1]! - org[1]!) / cell), z0 = Math.floor((pts[i + 2]! - org[2]!) / cell);
    for (let c = 0; c < 8; c++) {
      const x = x0 + (c & 1), y = y0 + ((c >> 1) & 1), z = z0 + ((c >> 2) & 1);
      const d = dist(i, x, y, z), j = at(x, y, z);
      if (d < f[j]!) { f[j] = d; near[j] = i; }
    }
  }
  const nb: [number, number, number][] = [];
  for (let c = -1; c <= 1; c++) for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) if (a + nx * (b + ny * c) < 0) nb.push([a, b, c]);
  for (const fwd of [true, false, true, false]) {
    for (let z = fwd ? 0 : nz - 1; fwd ? z < nz : z >= 0; z += fwd ? 1 : -1)
      for (let y = fwd ? 0 : ny - 1; fwd ? y < ny : y >= 0; y += fwd ? 1 : -1)
        for (let x = fwd ? 0 : nx - 1; fwd ? x < nx : x >= 0; x += fwd ? 1 : -1) {
          const j = at(x, y, z);
          for (const [a0, b0, c0] of nb) {
            const X = x + (fwd ? a0 : -a0), Y = y + (fwd ? b0 : -b0), Z = z + (fwd ? c0 : -c0);
            if (X < 0 || Y < 0 || Z < 0 || X >= nx || Y >= ny || Z >= nz) continue;
            const q = near[at(X, Y, Z)]!;
            if (q < 0 || q === near[j]) continue;
            const d = dist(q, x, y, z);
            if (d < f[j]!) { f[j] = d; near[j] = q; }
          }
        }
  }
  for (let j = 0; j < f.length; j++) if (f[j]! > reach + 2 * cell) f[j] = Infinity;
  return (x, y, z) => {
    const fx = (x - org[0]!) / cell, fy = (y - org[1]!) / cell, fz = (z - org[2]!) / cell;
    const x0 = Math.floor(fx), y0 = Math.floor(fy), z0 = Math.floor(fz);
    if (x0 < 0 || y0 < 0 || z0 < 0 || x0 >= nx - 1 || y0 >= ny - 1 || z0 >= nz - 1) return Infinity;
    const tx = fx - x0, ty = fy - y0, tz = fz - z0;
    let s = 0;
    for (let c = 0; c < 8; c++) {
      const dx = c & 1, dy = (c >> 1) & 1, dz = (c >> 2) & 1;
      const v = f[at(x0 + dx, y0 + dy, z0 + dz)]!;
      if (!Number.isFinite(v)) return Infinity;
      s += (dx ? tx : 1 - tx) * (dy ? ty : 1 - ty) * (dz ? tz : 1 - tz) * v;
    }
    return s;
  };
}
