/**
 * Latissimus dorsi behind the seated posterior iliac crest.
 *
 * The latissimus' lowest fibres arise from the thoracolumbar fascia and the
 * outer lip of the posterior iliac crest (Gray's Anatomy; OpenStax A&P 2e
 * §11.5, CC BY 4.0: "latissimus dorsi … originates from the thoracic and
 * lumbar vertebrae, the iliac crest"), so no part of it lies in front of
 * the posterior ilium. After the spine seat and the lumbar-sheet smoothing
 * its lumbar part (moved ~3 cm back) was still 2–4 cm in front of the seated
 * posterior ilium at the sacroiliac level (y ≈ 0.92–0.94 m), i.e. between
 * the ilium and the psoas, so ~100 psoas vertices showed behind it. The
 * psoas there matches the BodyParts3D bone relation (in front of the
 * sacroiliac joint); the latissimus is the one out of place.
 *
 * Each latissimus vertex on a z-line that crosses the hip bone, and lies in
 * front of the bone's most posterior crossing by at most FIX_DEPTH_M, needs
 * dz = (posterior crossing − CREST_CLEARANCE_M) − z. That need is spread
 * over the sheet with a Gaussian (σ SPREAD_SIGMA_M) taking, per vertex, the
 * strongest pull, so the sheet bends instead of creasing; with the skin
 * given, no vertex is pulled past SKIN_CLEARANCE_M inside the back skin.
 */
import type { MusclesData } from "./bp3d-muscles.ts";
import type { SkeletonData } from "./bp3d-bones.ts";
import type { MakeHumanSkinData } from "./mh-skin.ts";
import { lineCrossings, LINE_STEP_M } from "./kidney-seat.ts";

export const LAT_IDS = { l: "latissimus_dorsi_l", r: "latissimus_dorsi_r" } as const;
export const CREST_CLEARANCE_M = 0.002;
export const FIX_DEPTH_M = 0.05;
export const SPREAD_SIGMA_M = 0.025;

/** A pulled vertex stops this far inside the back skin (m; numerical). */
export const SKIN_CLEARANCE_M = 0.001;

export type LatCrestReport = Record<string, { fixed: number; maxPullM: number; moved: number }>;

export function seatLatissimusBehindCrest(muscles: MusclesData, bones: SkeletonData, skin?: MakeHumanSkinData, report?: LatCrestReport): MusclesData {
  const out = muscles.positions.slice(), s = LINE_STEP_M;
  const skinLines = skin ? lineCrossings({ name: "skin", pos: skin.positions, idx: skin.indices, v0: 0, verts: skin.positions.length / 3 }) : null;
  for (const side of ["l", "r"] as const) {
    const lat = muscles.catalog.find((m) => m.id === LAT_IDS[side]);
    const hip = bones.catalog.find((b) => b.english === (side === "l" ? "left hip bone" : "right hip bone"));
    if (!lat || !hip) continue;
    const lines = lineCrossings({ name: "hip", pos: bones.positions, idx: bones.indices.subarray(hip.i0, hip.i0 + hip.indices), v0: hip.v0, verts: hip.verts });
    const P = muscles.positions, need: { i: number; dz: number }[] = [];
    for (let i = lat.v0; i < lat.v0 + lat.verts; i++) {
      const x = P[i * 3]!, y = P[i * 3 + 1]!, z = P[i * 3 + 2]!;
      const zs = lines.get(Math.round(x / s) * 65536 + Math.round(y / s));
      if (!zs || zs.length < 2) continue;
      const back = zs[0]! - CREST_CLEARANCE_M;
      if (z > back && z - back <= FIX_DEPTH_M) need.push({ i, dz: back - z });
    }
    let moved = 0, maxPull = 0;
    if (need.length) {
      const r = 3 * SPREAD_SIGMA_M;
      for (let i = lat.v0; i < lat.v0 + lat.verts; i++) {
        const x = P[i * 3]!, y = P[i * 3 + 1]!, z = P[i * 3 + 2]!;
        let dz = 0;
        for (const n of need) {
          const o = n.i * 3, d2 = (P[o]! - x) ** 2 + (P[o + 1]! - y) ** 2 + (P[o + 2]! - z) ** 2;
          if (d2 > r * r) continue;
          dz = Math.min(dz, n.dz * Math.exp(-d2 / (2 * SPREAD_SIGMA_M ** 2)));
        }
        if (dz < 0 && skinLines) {
          const zs = skinLines.get(Math.round(x / s) * 65536 + Math.round(y / s));
          if (zs && zs.length) dz = Math.min(0, Math.max(dz, zs[0]! + SKIN_CLEARANCE_M - z));
        }
        if (dz < 0) { out[i * 3 + 2] = z + dz; moved++; maxPull = Math.min(maxPull, dz); }
      }
    }
    if (report) report[LAT_IDS[side]] = { fixed: need.length, maxPullM: -maxPull, moved };
  }
  return { ...muscles, positions: out };
}
