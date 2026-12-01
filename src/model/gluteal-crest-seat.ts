/**
 * Gluteus maximus' upper border carried up to the posterior iliac crest.
 *
 * Gray 1918 (§ The Muscles of the Iliac Region / Gluteal Region): gluteus
 * maximus "arises from the posterior gluteal line of the ilium, and the
 * rough portion of bone including the crest, immediately above and behind
 * it". The seated BP3D (CC BY-SA 2.1 JP) sheet stops up to ~2 cm below the
 * seated crest beside the sacrum, so in the muscle-only back view (bones
 * hidden) the psoas major showed through between it and the latissimus,
 * which inserts on the same crest. Per 2 mm x-column behind the bone, the
 * vertices of the sheet's top EDGE_FADE_M are raised by a smoothstep share of
 * the shortfall (at most EDGE_MAX_M), the border landing on the crest; the
 * rest of the sheet is unchanged.
 */
import type { MusclesData } from "./bp3d-muscles.ts";
import type { SkeletonData } from "./bp3d-bones.ts";

export const GLUTE_IDS = { l: "gluteus_maximus_l", r: "gluteus_maximus_r" } as const;
export const COLUMN_M = 0.002;
export const EDGE_FADE_M = 0.04;
export const EDGE_MAX_M = 0.025;
/** Only the crest's back part, behind the iliac fossa (where the psoas runs in front). */
export const CREST_BACK_Z_M = -0.02;

const smooth = (t: number) => { const u = Math.min(1, Math.max(0, t)); return u * u * (3 - 2 * u); };
export type GluteCrestReport = Record<string, { columns: number; moved: number; maxLiftM: number }>;

export function seatGluteusOnCrest(muscles: MusclesData, bones: SkeletonData, report?: GluteCrestReport): MusclesData {
  const out = muscles.positions.slice();
  for (const side of ["l", "r"] as const) {
    const gm = muscles.catalog.find((m) => m.id === GLUTE_IDS[side]);
    const hip = bones.catalog.find((b) => b.english === (side === "l" ? "left hip bone" : "right hip bone"));
    if (!gm || !hip) continue;
    // Crest height per column, from the bone's back part.
    const crest = new Map<number, number>();
    for (let i = hip.v0; i < hip.v0 + hip.verts; i++) {
      if (bones.positions[i * 3 + 2]! > CREST_BACK_Z_M) continue;
      const c = Math.round(bones.positions[i * 3]! / COLUMN_M);
      crest.set(c, Math.max(crest.get(c) ?? -Infinity, bones.positions[i * 3 + 1]!));
    }
    // The sheet's top per column (back half only).
    const top = new Map<number, number>();
    for (let i = gm.v0; i < gm.v0 + gm.verts; i++) {
      if (out[i * 3 + 2]! > 0) continue;
      const c = Math.round(out[i * 3]! / COLUMN_M);
      top.set(c, Math.max(top.get(c) ?? -Infinity, out[i * 3 + 1]!));
    }
    // Shortfall per column, spread as a tent max over ±3 columns so the border stays a curve.
    const short = new Map<number, number>();
    for (const [c, t] of top) { const k = crest.get(c); if (k !== undefined && k > t) short.set(c, Math.min(EDGE_MAX_M, k - t)); }
    const sm = new Map<number, number>();
    for (const c of top.keys()) { let a = 0; for (let d = -3; d <= 3; d++) a = Math.max(a, (short.get(c + d) ?? 0) * (1 - Math.abs(d) / 4)); if (a > 0) sm.set(c, a); }
    let moved = 0, maxLift = 0;
    for (let i = gm.v0; i < gm.v0 + gm.verts; i++) {
      if (out[i * 3 + 2]! > 0) continue;
      const c = Math.round(out[i * 3]! / COLUMN_M), d = sm.get(c), t = top.get(c);
      if (!d || t === undefined) continue;
      const w = smooth((out[i * 3 + 1]! - (t - EDGE_FADE_M)) / EDGE_FADE_M);
      if (w <= 0) continue;
      // Never past the crest of its own column (the tent spreads into neighbours).
      const y = out[i * 3 + 1]!, k = crest.get(c) ?? -Infinity, ny = Math.max(y, Math.min(y + d * w, k));
      if (ny === y) continue;
      out[i * 3 + 1] = ny;
      moved++; maxLift = Math.max(maxLift, ny - y);
    }
    if (report) report[GLUTE_IDS[side]] = { columns: sm.size, moved, maxLiftM: maxLift };
  }
  return { ...muscles, positions: out };
}
