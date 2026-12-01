/**
 * Gluteus maximus posterior fill (display-time, inside the leg muscle
 * seat). The leg seat restarts the leg/gluteal muscles from packed +
 * pose and only pushes them in (cited SAT clearance), so under the new
 * ANSUR / MakeHuman buttock skin (df8dabd; ANSUR II female buttock depth
 * 232.9 mm) the official gluteus maximus sat ~48 mm under the buttock
 * pole: a flat plate with a fat-only shell behind it.
 *
 * Per 20 mm height band the sheet is slid back (z only, never forward)
 * until its most posterior point sits BURBRIDGE_GLUTEAL_SAT_M (33.2 mm,
 * Burbridge 2007 female pelvic CT) under the same-side back skin over
 * the muscle's own x range. Bands are smoothed and slope-limited so the
 * sheet is not sheared, and the slide fades to zero within
 * GLUTEAL_FILL_ANCHOR_M of the pelvis / femur, so the origin (ilium,
 * sacrum, coccyx) and the insertion (gluteal tuberosity) stay on bone:
 * the belly thickens toward the skin instead of the whole muscle lifting
 * off its attachments. No vertex is added; x is never changed (no
 * splay, no crossing of the midline).
 */
import type { PointGrid } from "./point-grid.ts";

export const GLUTEAL_FILL_BAND_M = 0.02;
/** Slide reaches full strength this far from the nearest pelvis/femur vertex. */
export const GLUTEAL_FILL_ANCHOR_M = 0.025;
/** Below this distance from bone the slide is zero (attachment). */
export const GLUTEAL_FILL_ATTACH_M = 0.004;
/** Max change of the slide between neighbouring 20 mm bands (m). */
const MAX_BAND_STEP_M = 0.008;
/** Never slide further than this (m). */
const MAX_SLIDE_M = 0.035;

function smooth01(t: number) {
  const u = Math.min(1, Math.max(0, t));
  return u * u * (3 - 2 * u);
}

export type GlutealFillLog = { bands: number; maxSlideMm: number };

/**
 * @param verts indices k into px/py/pz of one gluteus maximus
 * @param skinBack (y, xLo, xHi) -> most posterior same-side skin z, or null
 */
export function fillGlutealPole(
  px: Float32Array, py: Float32Array, pz: Float32Array,
  verts: number[],
  skinBack: (y: number, xLo: number, xHi: number) => number | null,
  sat: number,
  bones: PointGrid | null,
): GlutealFillLog {
  const B = GLUTEAL_FILL_BAND_M;
  type Band = { zmin: number; xLo: number; xHi: number; n: number };
  const bands = new Map<number, Band>();
  for (const k of verts) {
    const b = Math.floor(py[k]! / B);
    let e = bands.get(b);
    if (!e) bands.set(b, (e = { zmin: Infinity, xLo: Infinity, xHi: -Infinity, n: 0 }));
    e.zmin = Math.min(e.zmin, pz[k]!);
    e.xLo = Math.min(e.xLo, px[k]!);
    e.xHi = Math.max(e.xHi, px[k]!);
    e.n++;
  }
  const raw = new Map<number, number>();
  for (const [b, e] of bands) {
    if (e.n < 8) { raw.set(b, 0); continue; }
    const back = skinBack((b + 0.5) * B, e.xLo, e.xHi);
    if (back == null) { raw.set(b, 0); continue; }
    const d = back + sat - e.zmin; // negative: muscle is in front of the cap
    raw.set(b, Math.max(-MAX_SLIDE_M, Math.min(0, d)));
  }
  // 3-tap smoothing, then slope limit (both directions)
  const keys = [...raw.keys()].sort((a, b) => a - b);
  const sm = new Map<number, number>();
  for (const b of keys) {
    let s = raw.get(b)!, w = 1;
    for (const o of [b - 1, b + 1]) { const v = raw.get(o); if (v != null) { s += v; w++; } }
    sm.set(b, s / w);
  }
  for (let pass = 0; pass < 2; pass++) {
    const order = pass === 0 ? keys : [...keys].reverse();
    for (let i = 1; i < order.length; i++) {
      const a = sm.get(order[i - 1]!)!, c = sm.get(order[i]!)!;
      if (c < a - MAX_BAND_STEP_M) sm.set(order[i]!, a - MAX_BAND_STEP_M);
    }
  }
  let maxSlide = 0;
  const at = (y: number) => {
    const f = y / B - 0.5, b0 = Math.floor(f), t = f - b0;
    const a = sm.get(b0) ?? sm.get(b0 + 1) ?? 0, c = sm.get(b0 + 1) ?? a;
    return a + (c - a) * t;
  };
  for (const k of verts) {
    const d = at(py[k]!);
    if (d >= 0) continue;
    const dist = bones ? bones.nearest(px[k]!, py[k]!, pz[k]!, GLUTEAL_FILL_ANCHOR_M + 0.01) : Infinity;
    const w = smooth01((dist - GLUTEAL_FILL_ATTACH_M) / (GLUTEAL_FILL_ANCHOR_M - GLUTEAL_FILL_ATTACH_M));
    pz[k] = pz[k]! + d * w;
    maxSlide = Math.max(maxSlide, -d * w);
  }
  return { bands: bands.size, maxSlideMm: maxSlide * 1000 };
}
