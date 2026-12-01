/**
 * Shoulder cap fit (display time). After the arm chain the humeral head
 * sits HEAD_SKIN_CLEARANCE_M under the MH shoulder skin, and the packed
 * shoulder muscles (deltoid, rotator cuff, the tops of biceps / triceps /
 * coracobrachialis) ride on it, but their outer layer pokes through the
 * skin over the cap (the packed girdle is lower and narrower than the MH
 * shoulder). Each side's shoulder-joint muscles are compressed RADIALLY
 * toward the seated head centre: r' = rh + (r − rh)·K(r), K = k near the
 * head blending to 1 by CAP_OUTER_M, so the cap keeps covering the head,
 * the map is monotone in r (no folds) and nothing is added or removed.
 * k is the largest factor that brings the cap inside the skin minus the
 * same 2 mm geometry tolerance (robust 2nd percentile, clamped).
 */
import type { MakeHumanSkinData } from "./mh-skin.ts";
import type { MusclesData } from "./bp3d-muscles.ts";
import { armSkinSdf, applyAffineSeat, clavicleAnchor, HEAD_SKIN_CLEARANCE_M, type ArmChainSeat, type ArmSideSeat } from "./arm-chain-seat.ts";

export const CAP_INNER_M = 0.045;
export const CAP_OUTER_M = 0.09;
const K_MIN = 0.3;

export type ShoulderCapLog = Record<"L" | "R", { k: number; rh: number; center: [number, number, number]; n: number }>;

function smooth01(t: number) {
  const u = Math.max(0, Math.min(1, t));
  return u * u * (3 - 2 * u);
}

/** Seated head centre and head radius (max distance of seated head points). */
export function seatedHead(s: ArmSideSeat): { c: [number, number, number]; rh: number } {
  const c = applyAffineSeat(s.U, s.shoulderRaw);
  let rh = 0;
  const P = s.humerusPts;
  for (let i = 0; i < P.length; i += 3) {
    if (P[i + 1]! < s.headTopRaw - 0.03) continue;
    const q = applyAffineSeat(s.U, [P[i]!, P[i + 1]!, P[i + 2]!]);
    rh = Math.max(rh, Math.hypot(q[0] - c[0], q[1] - c[1], q[2] - c[2]));
  }
  return { c, rh };
}

export function capFactor(K0: number, r: number) {
  return K0 + (1 - K0) * smooth01((r - CAP_INNER_M) / (CAP_OUTER_M - CAP_INNER_M));
}

export function applyShoulderCapToMuscles(
  data: MusclesData,
  skin: MakeHumanSkinData,
  seat: ArmChainSeat,
  log?: Partial<ShoulderCapLog>,
): MusclesData {
  const dest = new Float32Array(data.positions);
  for (const side of ["L", "R"] as const) {
    const s = side === "L" ? seat.left : seat.right;
    const { c, rh } = seatedHead(s);
    if (!(rh > 0)) continue;
    const sdf = armSkinSdf(skin, side);
    const joint = `shoulder${side}`;
    const ents = data.catalog.filter((e) => e.joint === joint);
    // k: the largest factor that seats every (robustly) poking vertex.
    const bounds: number[] = [];
    for (const e of ents) for (let i = 0; i < e.verts; i++) {
      const o = (e.v0 + i) * 3;
      const x = dest[o]! - c[0], y = dest[o + 1]! - c[1], z = dest[o + 2]! - c[2];
      const r = Math.hypot(x, y, z);
      if (r <= rh + 1e-3 || r > CAP_OUTER_M) continue;
      const d = sdf(dest[o]!, dest[o + 1]!, dest[o + 2]!).d;
      if (!Number.isFinite(d) || d <= -HEAD_SKIN_CLEARANCE_M) continue;
      // rh + (r − rh)·(k + (1 − k)·S) ≤ r − d − clearance, S the blend.
      const S = smooth01((r - CAP_INNER_M) / (CAP_OUTER_M - CAP_INNER_M));
      if (S > 0.9) continue;
      const target = r - d - HEAD_SKIN_CLEARANCE_M;
      bounds.push(Math.max(0, (target - rh - (r - rh) * S) / ((1 - S) * (r - rh))));
    }
    bounds.sort((a, b) => a - b);
    const k = bounds.length ? Math.max(K_MIN, Math.min(1, bounds[Math.floor(0.02 * (bounds.length - 1))]!)) : 1;
    if (log) log[side] = { k, rh, center: c, n: bounds.length };
    if (k >= 1) continue;
    for (const e of ents) for (let i = 0; i < e.verts; i++) {
      const o = (e.v0 + i) * 3;
      const x = dest[o]! - c[0], y = dest[o + 1]! - c[1], z = dest[o + 2]! - c[2];
      const r = Math.hypot(x, y, z);
      if (r <= rh || r >= CAP_OUTER_M) continue;
      const r2 = rh + (r - rh) * capFactor(k, r);
      // The clavicle is not moved by the chain: its origin stays put.
      const a = clavicleAnchor(s, dest[o]!, dest[o + 1]!, dest[o + 2]!);
      const f = 1 + a * (r2 / r - 1);
      dest[o] = c[0] + x * f; dest[o + 1] = c[1] + y * f; dest[o + 2] = c[2] + z * f;
    }
  }
  return { ...data, positions: dest };
}
