/**
 * Gluteus maximus posterior fill (display-time, inside the leg muscle
 * seat). The leg seat restarts the leg/gluteal muscles from packed +
 * pose and only pushes them in (cited SAT clearance), so under the new
 * ANSUR / MakeHuman buttock skin (df8dabd; ANSUR II female buttock depth
 * 232.9 mm) the official gluteus maximus sat ~48 mm under the buttock
 * pole: a flat plate with a fat-only shell behind it.
 *
 * Per 20 x 20 mm (height x width) cell the sheet is slid back (z only, never forward)
 * until its most posterior point sits BURBRIDGE_GLUTEAL_SAT_M (33.2 mm,
 * Burbridge 2007 female pelvic CT) under the same-side back skin over
 * the cell's own x column. Cells are smoothed and slope-limited so the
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
/** Max change of the slide between neighbouring 20 mm cells (m). */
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
  // cells: 20 mm height band x 20 mm column, so the medial (sacral /
  // cleft-side) belly is filled to its own skin, not to the band's
  // lateral pole (a band-wide slide left the medial third ~50-65 mm
  // under the skin and the coccyx showing).
  const key = (by: number, bx: number) => `${by},${bx}`;
  type Cell = { zmin: number; n: number; by: number; bx: number };
  const cells = new Map<string, Cell>();
  for (const k of verts) {
    const by = Math.floor(py[k]! / B), bx = Math.floor(px[k]! / B);
    const kk = key(by, bx);
    let e = cells.get(kk);
    if (!e) cells.set(kk, (e = { zmin: Infinity, n: 0, by, bx }));
    e.zmin = Math.min(e.zmin, pz[k]!);
    e.n++;
  }
  const raw = new Map<string, number>();
  for (const [kk, e] of cells) {
    const back = skinBack((e.by + 0.5) * B, e.bx * B, (e.bx + 1) * B);
    if (back == null) { raw.set(kk, 0); continue; }
    const d = back + sat - e.zmin; // negative: muscle is in front of the cap
    raw.set(kk, Math.max(-MAX_SLIDE_M, Math.min(0, d)));
  }
  // 3x3 smoothing, then slope limit along y and x (both directions)
  const sm = new Map<string, number>();
  for (const [kk, e] of cells) {
    let s = 0, w = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const v = raw.get(key(e.by + dy, e.bx + dx));
      if (v != null) { const ww = dy === 0 && dx === 0 ? 2 : 1; s += v * ww; w += ww; }
    }
    sm.set(kk, s / w);
  }
  for (let pass = 0; pass < 4; pass++) {
    for (const e of cells.values()) {
      const kk = key(e.by, e.bx);
      for (const [dy, dx] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const nb = sm.get(key(e.by + dy, e.bx + dx));
        if (nb == null) continue;
        if (sm.get(kk)! < nb - MAX_BAND_STEP_M) sm.set(kk, nb - MAX_BAND_STEP_M);
      }
    }
  }
  let maxSlide = 0;
  const get = (by: number, bx: number): number | null => sm.get(key(by, bx)) ?? null;
  const at = (x: number, y: number) => {
    const fy = y / B - 0.5, fx = x / B - 0.5;
    const y0 = Math.floor(fy), x0 = Math.floor(fx), ty = fy - y0, tx = fx - x0;
    let s = 0, w = 0;
    for (const [dy, dx, ww] of [[0, 0, (1 - ty) * (1 - tx)], [0, 1, (1 - ty) * tx], [1, 0, ty * (1 - tx)], [1, 1, ty * tx]] as const) {
      const v = get(y0 + dy, x0 + dx);
      if (v != null && ww > 0) { s += v * ww; w += ww; }
    }
    return w > 0 ? s / w : 0;
  };
  for (const k of verts) {
    const d = at(px[k]!, py[k]!);
    if (d >= 0) continue;
    const dist = bones ? bones.nearest(px[k]!, py[k]!, pz[k]!, GLUTEAL_FILL_ANCHOR_M + 0.01) : Infinity;
    const w = smooth01((dist - GLUTEAL_FILL_ATTACH_M) / (GLUTEAL_FILL_ANCHOR_M - GLUTEAL_FILL_ATTACH_M));
    pz[k] = pz[k]! + d * w;
    maxSlide = Math.max(maxSlide, -d * w);
  }
  return { bands: cells.size, maxSlideMm: maxSlide * 1000 };
}
