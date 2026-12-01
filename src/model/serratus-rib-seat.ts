/**
 * Serratus anterior onto the seated ribs (display only, no tissue invented).
 *
 * The serratus anterior arises from the outer surfaces of ribs 1–8/9 and
 * lies directly on the rib cage (Gray's Anatomy 42nd ed., ch. "Pectoral
 * girdle and upper limb"; Standring 2020). After the spine seat moved the
 * ribs, the official BodyParts3D sheet (CC BY-SA 2.1 JP, unchanged
 * topology) floated 19–40 mm off them at the posterior digitations.
 *
 * Here each serratus vertex finds its nearest seated rib point. On a
 * 10 mm voxel grid the vertex closest to the ribs (the deep face of the
 * sheet) sets that cell's move: along its rib direction until the deep
 * face is SERRATUS_RIB_GAP_M off the bone. The cell moves are blurred
 * (normalized Gaussian, σ SERRATUS_SMOOTH_SIGMA_M) and read back at every
 * vertex, so the sheet keeps its own thickness and shape and is only
 * translated locally (no spikes, no torn digitations). The pass runs
 * SERRATUS_PASSES times so the blur's residual is closed as well.
 */
import type { MusclesData } from "./bp3d-muscles.ts";
import type { SkeletonData } from "./bp3d-bones.ts";

/** Target deep-face gap to the rib surface (m); target ≤ 5 mm. */
export const SERRATUS_RIB_GAP_M = 0.002;
export const SERRATUS_PASSES = 3;
export const SERRATUS_CELL_M = 0.01;
export const SERRATUS_SMOOTH_SIGMA_M = 0.02;
/** Deep-face search: farther than this from any rib point is left alone (m). */
export const SERRATUS_REACH_M = 0.06;

type Near = { d: number; q: [number, number, number] };

function ribGrid(pts: Float32Array, cell = 0.01) {
  const g = new Map<string, number[]>();
  const K = (a: number, b: number, c: number) => `${a},${b},${c}`;
  for (let i = 0; i < pts.length; i += 3) {
    const k = K(Math.floor(pts[i]! / cell), Math.floor(pts[i + 1]! / cell), Math.floor(pts[i + 2]! / cell));
    let l = g.get(k);
    if (!l) g.set(k, (l = []));
    l.push(i);
  }
  return (x: number, y: number, z: number, maxR: number): Near | null => {
    const ix = Math.floor(x / cell), iy = Math.floor(y / cell), iz = Math.floor(z / cell);
    const R = Math.ceil(maxR / cell);
    let m2 = maxR * maxR, best = -1;
    for (let a = -R; a <= R; a++) for (let b = -R; b <= R; b++) for (let c = -R; c <= R; c++) {
      const l = g.get(K(ix + a, iy + b, iz + c));
      if (!l) continue;
      for (const i of l) {
        const d = (pts[i]! - x) ** 2 + (pts[i + 1]! - y) ** 2 + (pts[i + 2]! - z) ** 2;
        if (d < m2) { m2 = d; best = i; }
      }
    }
    return best < 0 ? null : { d: Math.sqrt(m2), q: [pts[best]!, pts[best + 1]!, pts[best + 2]!] };
  };
}

export function ribPoints(bones: SkeletonData, side: "left" | "right"): Float32Array {
  const re = new RegExp(`^${side} .* rib$`);
  const out: number[] = [];
  for (const b of bones.catalog) {
    if (!re.test(b.english)) continue;
    for (let i = 0; i < b.verts; i++) {
      const k = (b.v0 + i) * 3;
      out.push(bones.positions[k]!, bones.positions[k + 1]!, bones.positions[k + 2]!);
    }
  }
  return new Float32Array(out);
}

function blur(src: Float32Array, dims: number[], axis: number, kernel: number[], comps: number) {
  const [nx, ny, nz] = dims as [number, number, number];
  const out = new Float32Array(src.length);
  const r = (kernel.length - 1) / 2;
  const stride = axis === 0 ? 1 : axis === 1 ? nx : nx * ny;
  const n = dims[axis]!;
  for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
    const c = x + nx * (y + ny * z);
    const pos = axis === 0 ? x : axis === 1 ? y : z;
    for (let k = -r; k <= r; k++) {
      const p = pos + k;
      if (p < 0 || p >= n) continue;
      const w = kernel[k + r]!, s = (c + k * stride) * comps;
      for (let j = 0; j < comps; j++) out[c * comps + j]! += w * src[s + j]!;
    }
  }
  return out;
}

function seatPass(
  muscles: MusclesData,
  bones: SkeletonData,
  gap = SERRATUS_RIB_GAP_M,
  sigma = SERRATUS_SMOOTH_SIGMA_M,
  cell = SERRATUS_CELL_M,
): MusclesData {
  const P = muscles.positions;
  const out = new Float32Array(P);
  const r = Math.ceil((2.5 * sigma) / cell);
  const kernel: number[] = [];
  for (let k = -r; k <= r; k++) kernel.push(Math.exp(-0.5 * ((k * cell) / sigma) ** 2));
  for (const side of ["left", "right"] as const) {
    const e = muscles.catalog.find((m) => m.id === `serratus_anterior_${side === "left" ? "l" : "r"}`);
    if (!e) continue;
    const ribs = ribPoints(bones, side);
    if (!ribs.length) continue;
    const near = ribGrid(ribs);
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < e.verts; i++) {
      const o = (e.v0 + i) * 3;
      for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k]!, P[o + k]!); hi[k] = Math.max(hi[k]!, P[o + k]!); }
    }
    const pad = r + 1;
    const dims = [0, 1, 2].map((k) => Math.ceil((hi[k]! - lo[k]!) / cell) + 2 * pad + 1);
    const org = lo.map((v) => v - pad * cell);
    const nCell = dims[0]! * dims[1]! * dims[2]!;
    // Deep face per cell: the vertex nearest the ribs sets the move.
    const cellD = new Float32Array(nCell).fill(Infinity);
    const cellM = new Float32Array(nCell * 3);
    const vn: (Near | null)[] = new Array(e.verts);
    const cidx = (o: number) => {
      const i = [0, 1, 2].map((k) => Math.floor((P[o + k]! - org[k]!) / cell));
      return i[0]! + dims[0]! * (i[1]! + dims[1]! * i[2]!);
    };
    for (let v = 0; v < e.verts; v++) {
      const o = (e.v0 + v) * 3;
      const n = near(P[o]!, P[o + 1]!, P[o + 2]!, SERRATUS_REACH_M);
      vn[v] = n;
      if (!n) continue;
      const c = cidx(o);
      if (n.d >= cellD[c]!) continue;
      cellD[c] = n.d;
      const s = n.d > gap ? (n.d - gap) / n.d : 0;
      for (let k = 0; k < 3; k++) cellM[c * 3 + k] = (n.q[k]! - P[o + k]!) * s;
    }
    let acc = new Float32Array(nCell * 4);
    for (let c = 0; c < nCell; c++) {
      if (!Number.isFinite(cellD[c]!)) continue;
      acc[c * 4] = cellM[c * 3]!; acc[c * 4 + 1] = cellM[c * 3 + 1]!; acc[c * 4 + 2] = cellM[c * 3 + 2]!; acc[c * 4 + 3] = 1;
    }
    for (const axis of [0, 1, 2]) acc = blur(acc, dims, axis, kernel, 4);
    for (let v = 0; v < e.verts; v++) {
      const o = (e.v0 + v) * 3;
      const f = [0, 1, 2].map((k) => (P[o + k]! - org[k]!) / cell - 0.5);
      const i = f.map((x) => Math.floor(x));
      const t = f.map((x, k) => x - i[k]!);
      const s = [0, 0, 0, 0];
      for (let c = 0; c < 8; c++) {
        const dx = c & 1, dy = (c >> 1) & 1, dz = (c >> 2) & 1;
        const w = (dx ? t[0]! : 1 - t[0]!) * (dy ? t[1]! : 1 - t[1]!) * (dz ? t[2]! : 1 - t[2]!);
        const idx = (i[0]! + dx + dims[0]! * (i[1]! + dy + dims[1]! * (i[2]! + dz))) * 4;
        if (idx < 0 || idx >= acc.length) continue;
        for (let j = 0; j < 4; j++) s[j]! += w * acc[idx + j]!;
      }
      if (s[3]! < 1e-9) continue;
      const m = [s[0]! / s[3]!, s[1]! / s[3]!, s[2]! / s[3]!];
      for (let k = 0; k < 3; k++) out[o + k] = P[o + k]! + m[k]!;
    }
  }
  return { ...muscles, positions: out };
}

export function seatSerratusOnRibs(
  muscles: MusclesData,
  bones: SkeletonData,
  gap = SERRATUS_RIB_GAP_M,
  sigma = SERRATUS_SMOOTH_SIGMA_M,
  passes = SERRATUS_PASSES,
): MusclesData {
  let m = muscles;
  for (let i = 0; i < passes; i++) m = seatPass(m, bones, gap, sigma);
  return m;
}
