/**
 * Shoulder-girdle envelope smoothing (display only, no tissue invented).
 *
 * `seatMusclesInsideEnvelope` caps muscles per 20 mm grid column, so its
 * displacement is piecewise constant: two vertices 1 mm apart on either
 * side of a column edge can move 6–8 mm apart. On thin official sheets
 * (serratus anterior digitations, pectoralis minor, subclavius,
 * latissimus) that step tears edges up to 28× their packed length and
 * fans the digitations out as spikes in the side muscle view.
 *
 * Here, for the shoulder-girdle and chest-wall muscles only, the
 * envelope's displacement field u = enveloped − pre-envelope is
 * resampled as a smooth field: each muscle's u is splatted onto a 10 mm
 * voxel grid, blurred with a Gaussian (normalized convolution, σ below)
 * and read back trilinearly at the pre-envelope vertex. The mean move of
 * each region is kept (so the muscle still sits where the envelope put
 * it); only the column steps are removed. Muscles keep their official
 * topology and are only translated locally.
 */
import type { MusclesData } from "./bp3d-muscles.ts";

export const GIRDLE_SMOOTH_RE =
  /^(pectoralis_major|pectoralis_minor|serratus_anterior|subclavius|latissimus_dorsi|deltoid|trapezius|rhomboid_major|rhomboid_minor|levator_scapulae|teres_major|teres_minor|supraspinatus|infraspinatus|subscapularis|coracobrachialis)_[lr]$/;
export const GIRDLE_SMOOTH_CELL_M = 0.01;
export const GIRDLE_SMOOTH_SIGMA_M = 0.02;

function blurAxis(src: Float32Array, dims: [number, number, number], axis: 0 | 1 | 2, kernel: number[], comps: number) {
  const [nx, ny, nz] = dims;
  const out = new Float32Array(src.length);
  const r = (kernel.length - 1) / 2;
  const stride = axis === 0 ? 1 : axis === 1 ? nx : nx * ny;
  const n = dims[axis];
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

/** Smooth field of `after − before` for the girdle muscles; other muscles keep `after`. */
export function smoothGirdleEnvelope(
  before: MusclesData,
  after: MusclesData,
  sigma = GIRDLE_SMOOTH_SIGMA_M,
  cell = GIRDLE_SMOOTH_CELL_M,
): MusclesData {
  const out = new Float32Array(after.positions);
  const B = before.positions, A = after.positions;
  const r = Math.ceil((2.5 * sigma) / cell);
  const kernel: number[] = [];
  for (let k = -r; k <= r; k++) kernel.push(Math.exp(-0.5 * ((k * cell) / sigma) ** 2));
  for (const e of after.catalog) {
    if (!GIRDLE_SMOOTH_RE.test(e.id)) continue;
    let moved = 0;
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < e.verts; i++) {
      const o = (e.v0 + i) * 3;
      for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k]!, B[o + k]!); hi[k] = Math.max(hi[k]!, B[o + k]!); }
      moved = Math.max(moved, Math.abs(A[o]! - B[o]!), Math.abs(A[o + 1]! - B[o + 1]!), Math.abs(A[o + 2]! - B[o + 2]!));
    }
    if (moved < 5e-4) continue;
    const pad = r + 1;
    const dims: [number, number, number] = [0, 1, 2].map((k) => Math.ceil((hi[k]! - lo[k]!) / cell) + 2 * pad + 1) as [number, number, number];
    const org = lo.map((v) => v - pad * cell);
    const nCell = dims[0] * dims[1] * dims[2];
    let acc = new Float32Array(nCell * 4); // ux uy uz w
    const coord = (o: number) => {
      const f = [0, 1, 2].map((k) => (B[o + k]! - org[k]!) / cell);
      const i = f.map((v) => Math.floor(v));
      return { i, t: f.map((v, k) => v - i[k]!) };
    };
    for (let v = 0; v < e.verts; v++) {
      const o = (e.v0 + v) * 3;
      const { i, t } = coord(o);
      const u = [A[o]! - B[o]!, A[o + 1]! - B[o + 1]!, A[o + 2]! - B[o + 2]!];
      for (let c = 0; c < 8; c++) {
        const dx = c & 1, dy = (c >> 1) & 1, dz = (c >> 2) & 1;
        const w = (dx ? t[0]! : 1 - t[0]!) * (dy ? t[1]! : 1 - t[1]!) * (dz ? t[2]! : 1 - t[2]!);
        const idx = (i[0]! + dx + dims[0] * (i[1]! + dy + dims[1] * (i[2]! + dz))) * 4;
        acc[idx]! += w * u[0]!; acc[idx + 1]! += w * u[1]!; acc[idx + 2]! += w * u[2]!; acc[idx + 3]! += w;
      }
    }
    for (const axis of [0, 1, 2] as const) acc = blurAxis(acc, dims, axis, kernel, 4);
    for (let v = 0; v < e.verts; v++) {
      const o = (e.v0 + v) * 3;
      const { i, t } = coord(o);
      const s = [0, 0, 0, 0];
      for (let c = 0; c < 8; c++) {
        const dx = c & 1, dy = (c >> 1) & 1, dz = (c >> 2) & 1;
        const w = (dx ? t[0]! : 1 - t[0]!) * (dy ? t[1]! : 1 - t[1]!) * (dz ? t[2]! : 1 - t[2]!);
        const idx = (i[0]! + dx + dims[0] * (i[1]! + dy + dims[1] * (i[2]! + dz))) * 4;
        for (let j = 0; j < 4; j++) s[j]! += w * acc[idx + j]!;
      }
      if (s[3]! < 1e-9) continue;
      for (let k = 0; k < 3; k++) out[o + k] = B[o + k]! + s[k]! / s[3]!;
    }
  }
  return { ...after, positions: out };
}
