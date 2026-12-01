/**
 * Coccyx flexion at the sacrococcygeal joint (display skeleton).
 *
 * The BP3D sacrum mesh (FJ3393, FMA16202) includes the coccyx. Seated
 * under the MakeHuman / ANSUR buttock skin its tip (y 780 mm, z -67 mm)
 * reached into the natal-cleft funnel (parity depth -4.6 mm), while the
 * pelvis itself is placed correctly: the anterior pelvic plane is
 * vertical (ASIS and pubic symphysis front within 1 mm in z, i.e. the
 * anatomical-position relation) and the coccyx tip is level with the
 * pubic symphysis (768-802 mm), 40 mm above the MH skin crotch (740 mm).
 * Moving or tilting the whole pelvis breaks the spine chain (S1).
 *
 * The BP3D coccyx is nearly straight (posterior surface -80 -> -68 mm
 * over its 40 mm: ~17 deg off the sacral line, an angle of ~163 deg).
 * Woon et al. 2013 (Eur Spine J 22:863, CT of 112 adults): female angle
 * between the first and last coccygeal segments 147 +- 25 deg, coccygeal
 * curved length 4.0 +- 0.8 cm. Flexing the coccyx COCCYX_FLEX_DEG
 * forward at the joint brings it to that female mean; only vertices
 * below the joint move, with a short smooth blend across it.
 */
import type { SkeletonData } from "./bp3d-bones.ts";

/** Woon 2013 female mean coccygeal curved length (m): joint above the tip. */
export const COCCYX_LENGTH_M = 0.040;
/** Anterior flexion added at the sacrococcygeal joint (deg): ~163 -> ~148 deg, Woon 2013 female mean 147. */
export const COCCYX_FLEX_DEG = 15;
const BLEND_M = 0.008;

export function flexCoccyx(skel: SkeletonData, deg = COCCYX_FLEX_DEG): { skeleton: SkeletonData; tipMovedMm: number } {
  const b = skel.catalog.find((e) => e.english === "sacrum");
  if (!b) return { skeleton: skel, tipMovedMm: 0 };
  const P = skel.positions;
  let ymin = Infinity;
  for (let i = 0; i < b.verts; i++) ymin = Math.min(ymin, P[(b.v0 + i) * 3 + 1]!);
  const py = ymin + COCCYX_LENGTH_M;
  let zs = 0, n = 0;
  for (let i = 0; i < b.verts; i++) {
    const o = (b.v0 + i) * 3;
    if (Math.abs(P[o + 1]! - py) < 0.0025 && Math.abs(P[o]!) < 0.015) { zs += P[o + 2]!; n++; }
  }
  if (!n) return { skeleton: skel, tipMovedMm: 0 };
  const pz = zs / n;
  const out = new Float32Array(P);
  let tip = 0;
  for (let i = 0; i < b.verts; i++) {
    const o = (b.v0 + i) * 3;
    const dy = P[o + 1]! - py, dz = P[o + 2]! - pz;
    const t = Math.min(1, Math.max(0, -dy / BLEND_M));
    const w = t * t * (3 - 2 * t);
    if (w <= 0) continue;
    const th = (deg * Math.PI / 180) * w, c = Math.cos(th), s = Math.sin(th);
    out[o + 1] = py + dy * c + dz * s;
    out[o + 2] = pz + dz * c - dy * s;
    tip = Math.max(tip, Math.hypot(out[o + 1]! - P[o + 1]!, out[o + 2]! - P[o + 2]!));
  }
  return { skeleton: { ...skel, positions: out }, tipMovedMm: tip * 1000 };
}
