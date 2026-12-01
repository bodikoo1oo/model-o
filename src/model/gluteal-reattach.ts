/**
 * Gluteal / short-rotator lateral reattachment (display-time, right after
 * the hip-joint seat's soft-tissue field).
 *
 * The packed femur sat ~52 mm lateral of its socket; the hip-joint seat
 * swings it back and lets soft tissue follow by an inverse-distance bone
 * field. The muscles running from the pelvis to the greater trochanter
 * were, however, packed in the pelvis' frame (gluteus maximus' lateral
 * edge lay 55 mm lateral of the *seated* femoral head centre, official
 * BodyParts3D 4.0: 53–57 mm), so the femur's swing dragged their lateral
 * halves ~50 mm medially: gluteus maximus was squeezed from 113 to 65 mm
 * wide, the greater trochanter lay bare below it, and piriformis, the
 * gemelli, the obturators and quadratus femoris stopped 30–38 mm short
 * of the trochanter.
 *
 * Here each of those muscles gets a lateral ramp: zero at its medial
 * (pelvic) edge, rising smoothly to the shift that puts its lateral edge
 * (within ±60 mm of the head's height) at the official offset from the
 * femoral head centre, measured on BodyParts3D 4.0 (isa_BP3D_4.0_obj_99,
 * left side FJ meshes vs left femur FJ3259; CC BY-SA 2.1 JP). Only x
 * changes; a muscle already at or beyond its official reach is left
 * alone. No vertex is added.
 */
import type { MusclesData } from "./bp3d-muscles.ts";

/** Official lateral reach (m) of each muscle beyond the femoral head
 *  centre, within ±60 mm of the head's height (BP3D 4.0, left side). */
export const OFFICIAL_LATERAL_REACH_M: Readonly<Record<string, number>> = {
  gluteus_maximus: 0.057,
  gluteus_medius: 0.062,
  gluteus_minimus: 0.057,
  piriformis: 0.049,
  gemellus_superior: 0.037,
  gemellus_inferior: 0.038,
  obturator_internus: 0.031,
  obturator_externus: 0.040,
  quadratus_femoris: 0.039,
};
export const REACH_BAND_M = 0.06;
export const REACH_FADE_M = 0.015;

function smooth01(t: number) {
  const u = Math.min(1, Math.max(0, t));
  return u * u * (3 - 2 * u);
}

export type ReattachLog = Record<string, number>;

/** heads: seated femoral head centres (L = +x side). Returns shift (mm) per muscle. */
export function reattachGlutealLateral(
  muscles: MusclesData,
  heads: { L: readonly number[]; R: readonly number[] },
): { muscles: MusclesData; log: ReattachLog } {
  const pos = new Float32Array(muscles.positions);
  const log: ReattachLog = {};
  for (const m of muscles.catalog) {
    const reach = OFFICIAL_LATERAL_REACH_M[m.stem];
    if (reach == null || (m.side !== "l" && m.side !== "r")) continue;
    const sgn = m.side === "l" ? 1 : -1;
    const h = m.side === "l" ? heads.L : heads.R;
    let lo = Infinity, hi = -Infinity, near = -Infinity;
    for (let i = 0; i < m.verts; i++) {
      const o = (m.v0 + i) * 3;
      const lx = pos[o]! * sgn;
      lo = Math.min(lo, lx); hi = Math.max(hi, lx);
      if (Math.abs(pos[o + 1]! - h[1]!) < REACH_BAND_M) near = Math.max(near, lx);
    }
    if (!Number.isFinite(near) || hi - lo < 1e-3) continue;
    const s = h[0]! * sgn + reach - near;
    if (s <= 0) continue;
    for (let i = 0; i < m.verts; i++) {
      const o = (m.v0 + i) * 3;
      const t = smooth01((pos[o]! * sgn - lo) / (near - lo));
      pos[o] = pos[o]! + sgn * s * t;
    }
    log[m.id] = s * 1000;
  }
  return { muscles: { ...muscles, positions: pos }, log };
}

/**
 * Same lateral ramp on loose coordinate arrays (leg seat, after its skin
 * clearance): the clearance cone pushes each vertex along its own skin
 * normal, so lateral gluteal verts were pulled 9-10 mm medial of the
 * official reach (gluteus maximus 47 vs 57 mm, medius 53 vs 62 mm) and
 * the greater trochanter (femur reach 62.7 mm) showed through.
 */
export function restoreLateralReach(
  px: Float32Array, py: Float32Array,
  verts: readonly number[], stem: string, sgn: number, head: readonly number[],
): number {
  const reach = OFFICIAL_LATERAL_REACH_M[stem];
  if (reach == null || !verts.length) return 0;
  let lo = Infinity, near = -Infinity;
  for (const k of verts) {
    const lx = px[k]! * sgn;
    lo = Math.min(lo, lx);
    if (Math.abs(py[k]! - head[1]!) < REACH_BAND_M) near = Math.max(near, lx);
  }
  // ramp from the femoral head's x outward only: the posterior pole
  // (just lateral of the head) keeps its Burbridge depth
  lo = Math.max(lo, head[0]! * sgn);
  if (!Number.isFinite(near) || near - lo < 1e-3) return 0;
  const s = head[0]! * sgn + reach - near;
  if (s <= 0) return 0;
  // and only around the trochanter: full within the reach band, fading
  // over REACH_FADE_M above / below it (the upper lateral sheet under the
  // iliac crest keeps its seated Burbridge depth)
  for (const k of verts) {
    const wy = 1 - smooth01((Math.abs(py[k]! - head[1]!) - REACH_BAND_M) / REACH_FADE_M);
    px[k] = px[k]! + sgn * s * wy * smooth01((px[k]! * sgn - lo) / (near - lo));
  }
  return s * 1000;
}
