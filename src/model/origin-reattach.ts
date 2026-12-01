/**
 * Upper ends of tensor fasciae latae and the iliotibial tract back on the
 * ilium (display-time, after the leg muscle seat).
 *
 * Gray's Anatomy 42e: tensor fasciae latae arises from the anterior iliac
 * crest / ASIS; the iliotibial tract is attached above to the iliac crest
 * (tubercle). On the official BodyParts3D 4.0 meshes (isa_BP3D_4.0_obj_99,
 * left side vs left hip bone FJ3288) the top 15 mm of each lies close to
 * the bone: vertex-to-bone median 3.7 mm (TFL, FJ1438M) and 4.7 mm (tract,
 * FJ1423M). After the pelvis/hip seats the displayed tops hung 16 mm
 * (left TFL) and 31-35 mm (tracts) off the ilium, reading as loose straps
 * at the front of the hip. As for sartorius (sartorius-origin.ts), the top
 * ORIGIN_RAMP_M of the sheet takes one smooth ramped translation (0 at the
 * bottom of the ramp, full at the top) that brings its top band back to
 * the official median distance; no vertex is added, the rest is untouched.
 */
import type { MusclesData } from "./bp3d-muscles.ts";

export const ORIGIN_RAMP_M = 0.06;
/** Top band whose distance to the bone is measured (as on the official meshes). */
const TOP_BAND_M = 0.015;
/** The ramp's top band is re-measured after each pass (nearest bone points change). */
const ITERATIONS = 3;
/** Official top-band median distance to the hip bone (BP3D 4.0). */
export const OFFICIAL_TOP_TO_ILIUM_M: Readonly<Record<string, number>> = {
  tensor_fasciae_latae: 0.0037,
  iliotibial_tract: 0.0047,
};

function nearest(bone: Float32Array, x: number, y: number, z: number): [number, number, number, number] {
  let best = Infinity, bi = 0;
  for (let k = 0; k < bone.length; k += 3) {
    const d = (bone[k]! - x) ** 2 + (bone[k + 1]! - y) ** 2 + (bone[k + 2]! - z) ** 2;
    if (d < best) { best = d; bi = k; }
  }
  return [bone[bi]!, bone[bi + 1]!, bone[bi + 2]!, Math.sqrt(best)];
}

/** Returns the top-band median distance before / after (mm) per muscle id. */
export function reattachOriginsToIlium(
  m: MusclesData, pos: Float32Array, hipBones: { L: Float32Array; R: Float32Array }, re: RegExp,
): Record<string, { beforeMm: number; afterMm: number }> {
  const log: Record<string, { beforeMm: number; afterMm: number }> = {};
  for (const e of m.catalog) {
    const target = OFFICIAL_TOP_TO_ILIUM_M[e.stem];
    if (target == null || !re.test(e.id) || (e.side !== "l" && e.side !== "r")) continue;
    const bone = e.side === "l" ? hipBones.L : hipBones.R;
    if (!bone.length) continue;
    let before = -1, after = 0;
    for (let pass = 0; pass < ITERATIONS; pass++) {
      let ytop = -Infinity;
      for (let i = 0; i < e.verts; i++) ytop = Math.max(ytop, pos[(e.v0 + i) * 3 + 1]!);
      const top: number[] = [];
      for (let i = 0; i < e.verts; i++) if (pos[(e.v0 + i) * 3 + 1]! > ytop - TOP_BAND_M) top.push(i);
      const median = () => {
        const d = top.map((i) => { const o = (e.v0 + i) * 3; return nearest(bone, pos[o]!, pos[o + 1]!, pos[o + 2]!)[3]; }).sort((a, b) => a - b);
        return d[d.length >> 1]!;
      };
      const cur = median();
      if (before < 0) before = cur;
      after = cur;
      if (cur <= target + 0.001) break;
      // mean of each top vertex's move to the official distance
      let dx = 0, dy = 0, dz = 0;
      for (const i of top) {
        const o = (e.v0 + i) * 3;
        const [qx, qy, qz, d] = nearest(bone, pos[o]!, pos[o + 1]!, pos[o + 2]!);
        if (d <= target) continue;
        const f = (d - target) / d;
        dx += (qx - pos[o]!) * f; dy += (qy - pos[o + 1]!) * f; dz += (qz - pos[o + 2]!) * f;
      }
      dx /= top.length; dy /= top.length; dz /= top.length;
      const y0 = ytop - ORIGIN_RAMP_M;
      for (let i = 0; i < e.verts; i++) {
        const o = (e.v0 + i) * 3;
        const t = Math.min(1, Math.max(0, (pos[o + 1]! - y0) / (ytop - y0)));
        const w = t * t * (3 - 2 * t);
        pos[o] = pos[o]! + dx * w; pos[o + 1] = pos[o + 1]! + dy * w; pos[o + 2] = pos[o + 2]! + dz * w;
      }
      after = median();
    }
    log[e.id] = { beforeMm: before * 1000, afterMm: after * 1000 };
  }
  return log;
}
