/**
 * Sartorius origin on the anterior superior iliac spine (display-time,
 * inside the leg muscle seat).
 *
 * Gray's Anatomy 42e: sartorius "arises by tendinous fibres from the
 * anterior superior iliac spine". The official BP3D/TARO sartorius mesh
 * ends 25 mm below and in front of the packed ASIS (packed: top 25.1 mm
 * from the ASIS; display: 25.3 mm, the same relation), so its upper end
 * read as a loose, frayed strap hanging off the hip. The top
 * SARTORIUS_RAMP_M of the muscle is stretched toward the seated ASIS
 * with a smooth ramp (0 at the lower end of the ramp, full at the top):
 * no vertex is added, the belly below the ramp is untouched.
 */
export const SARTORIUS_RAMP_M = 0.06;
/** Leave the top this far short of the ASIS point (the tendon ends on, not in, the spine). */
const SHORT_OF_ASIS_M = 0.004;

export function reachSartoriusOrigin(
  px: Float32Array, py: Float32Array, pz: Float32Array,
  verts: number[],
  asis: readonly [number, number, number],
): number {
  if (!verts.length) return 0;
  let ytop = -Infinity;
  for (const k of verts) ytop = Math.max(ytop, py[k]!);
  // centroid of the top 8 mm: the current origin end
  let cx = 0, cy = 0, cz = 0, n = 0;
  for (const k of verts) if (py[k]! > ytop - 0.008) { cx += px[k]!; cy += py[k]!; cz += pz[k]!; n++; }
  cx /= n; cy /= n; cz /= n;
  let dx = asis[0] - cx, dy = asis[1] - cy, dz = asis[2] - cz;
  const len = Math.hypot(dx, dy, dz);
  if (len <= SHORT_OF_ASIS_M) return 0;
  const s = (len - SHORT_OF_ASIS_M) / len;
  dx *= s; dy *= s; dz *= s;
  const y0 = ytop - SARTORIUS_RAMP_M;
  for (const k of verts) {
    const t = Math.min(1, Math.max(0, (py[k]! - y0) / (ytop - y0)));
    const w = t * t * (3 - 2 * t);
    px[k] = px[k]! + dx * w; py[k] = py[k]! + dy * w; pz[k] = pz[k]! + dz * w;
  }
  return (len - SHORT_OF_ASIS_M) * 1000;
}

/** Most anterior hip-bone point above `minY` per side (the ASIS). */
export function findAsis(
  positions: Float32Array, v0: number, verts: number, minY = 0.84,
): [number, number, number] | null {
  let best: [number, number, number] | null = null;
  for (let i = 0; i < verts; i++) {
    const o = (v0 + i) * 3;
    if (positions[o + 1]! < minY) continue;
    if (!best || positions[o + 2]! > best[2]) best = [positions[o]!, positions[o + 1]!, positions[o + 2]!];
  }
  return best;
}
