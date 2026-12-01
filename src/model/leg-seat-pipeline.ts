/**
 * Display-time leg pipeline (one call site per stage in MannequinView):
 *  0. hip joint seat (hip-joint-seat.ts): the pelvis shifts inside the
 *     skin and each femoral head swings into its acetabulum; pelvic /
 *     thigh muscles and pelvic organs follow by the same bone field;
 *  1. skeleton: restore the official fibula (fibula-seat.json), fit the
 *     foot, thigh (about the femoral head) and shank seat to the MH skin,
 *     apply it to the leg bones, then seat toe rays and the tapered
 *     residual so no leg bone is within 1 mm of the skin (leg-bone-seat.ts);
 *  2. packed muscles: rigid per-muscle fibula reseat (leg-reseat.json),
 *     then the calf chain seat (calf-chain-seat.json): gastrocnemius,
 *     soleus, plantaris, popliteus and calcaneal tendon follow their
 *     bones (calf-chain-seat.ts);
 *  3. after the generic envelope: leg muscles restart from packed +
 *     seat and get the cited-SAT clearance field.
 */
import type { MakeHumanSkinData } from "./mh-skin.ts";
import type { SkeletonData } from "./bp3d-bones.ts";
import type { MusclesData } from "./bp3d-muscles.ts";
import {
  applyFibulaSeatToSkeleton,
  applyLegReseatToMuscles,
  loadFibulaSeat,
  loadLegReseat,
  type FibulaSeat,
  type LegReseat,
} from "./fibula-seat.ts";
import {
  applyLegPoseSeatToSkeleton,
  computeLegPoseSeat,
  seatLegMusclesUnderSkin,
  type LegPoseSeat,
  type LegSeatLog,
} from "./leg-pose-seat.ts";
import { applyCalfChainSeat, loadCalfChainSeat, type CalfChainSeat } from "./calf-chain-seat.ts";
import {
  applyHipJointSeatToMuscles,
  applyHipJointSeatToOrgans,
  applyHipJointSeatToSkeleton,
  buildHipTissueField,
  computeHipJointSeat,
  loadHipJointSeat,
  type HipJointSeat,
  type HipJointSeatFile,
  type HipTissueField,
} from "./hip-joint-seat.ts";
import type { OrgansData } from "./hra-organs.ts";
import { makePointGrid, type PointGrid } from "./point-grid.ts";
import { reattachGlutealLateral } from "./gluteal-reattach.ts";
import { flexCoccyx } from "./coccyx-flex.ts";
import { seatIliotibialTracts } from "./iliotibial-seat.ts";
import { reattachOriginsToIlium } from "./origin-reattach.ts";
import { findAsis } from "./sartorius-origin.ts";
import { fitLegHips, legSkinIndices, seatLegBonesUnderSkin, type LegBoneSeatLog } from "./leg-bone-seat.ts";

export type LegPipeline = {
  seat: LegPoseSeat;
  fibula: FibulaSeat;
  reseat: LegReseat;
  bones: LegBoneSeatLog;
  chain: CalfChainSeat | null;
  hip: { seat: HipJointSeat; field: HipTissueField } | null;
  /** Seated pelvis + femur vertices: gluteal fill keeps attachments on bone. */
  anchors: PointGrid | null;
  /** Seated femur vertices per side (iliotibial tract over the trochanter). */
  femurs?: { L: Float32Array; R: Float32Array };
  /** Seated vertebrae + sacrum + hip bones (multifidus refinement holds). */
  spineAnchors?: PointGrid;
  /** Seated hip bones per side (TFL / iliotibial tract origins). */
  hipBones?: { L: Float32Array; R: Float32Array };
  /** Seated ASIS per side (sartorius origin). */
  asis?: { L: [number, number, number] | null; R: [number, number, number] | null };
};

const ANCHOR_BONES = new Set(["left hip bone", "right hip bone", "sacrum", "left femur", "right femur"]);
function spineAnchors(skel: SkeletonData): PointGrid {
  const pts: number[] = [];
  for (const b of skel.catalog) {
    if (!/vertebra|sacrum|coccy|hip bone/.test(b.english)) continue;
    for (let i = 0; i < b.verts; i++) {
      const o = (b.v0 + i) * 3;
      pts.push(skel.positions[o]!, skel.positions[o + 1]!, skel.positions[o + 2]!);
    }
  }
  return makePointGrid(pts, 0.01);
}
function boneAnchors(skel: SkeletonData): PointGrid {
  const pts: number[] = [];
  for (const b of skel.catalog) {
    if (!ANCHOR_BONES.has(b.english)) continue;
    for (let i = 0; i < b.verts; i++) {
      const o = (b.v0 + i) * 3;
      pts.push(skel.positions[o]!, skel.positions[o + 1]!, skel.positions[o + 2]!);
    }
  }
  return makePointGrid(pts, 0.01);
}

export function seatLegSkeleton(
  skin: MakeHumanSkinData,
  skel: SkeletonData,
  fibula: FibulaSeat,
  reseat: LegReseat,
  chain: CalfChainSeat | null = null,
  hipFile: HipJointSeatFile | null = null,
): { skeleton: SkeletonData; legs: LegPipeline } {
  const unhipped = applyFibulaSeatToSkeleton(skel, fibula);
  const hipSeat = hipFile ? computeHipJointSeat(unhipped, hipFile) : null;
  const hip = hipSeat ? { seat: hipSeat, field: buildHipTissueField(unhipped, hipSeat) } : null;
  const fixed = hipSeat ? applyHipJointSeatToSkeleton(unhipped, hipSeat) : unhipped;
  const seat = computeLegPoseSeat(skin, fixed);
  const indices = legSkinIndices(skin);
  const hipDeg = fitLegHips(fixed, seat, indices);
  const posed = applyLegPoseSeatToSkeleton(fixed, seat);
  const seated = seatLegBonesUnderSkin(posed, skin, indices, hipDeg);
  // coccyx to the Woon 2013 female curvature (coccyx-flex.ts); below S1 only
  const skeleton = flexCoccyx(seated.skeleton).skeleton;
  const hipBone = (name: string) => {
    const b = skeleton.catalog.find((e) => e.english === name);
    return b ? findAsis(skeleton.positions, b.v0, b.verts) : null;
  };
  const asis = { L: hipBone("left hip bone"), R: hipBone("right hip bone") };
  const femur = (name: string) => {
    const b = skeleton.catalog.find((e) => e.english === name);
    return b ? skeleton.positions.slice(b.v0 * 3, (b.v0 + b.verts) * 3) : new Float32Array(0);
  };
  const femurs = { L: femur("left femur"), R: femur("right femur") };
  const hipBones = { L: femur("left hip bone"), R: femur("right hip bone") };
  return { skeleton, legs: { seat, fibula, reseat, bones: seated.log, chain, hip, anchors: boneAnchors(skeleton), asis, femurs, hipBones, spineAnchors: spineAnchors(skeleton) } };
}

export async function loadLegSidecars(): Promise<{
  fibula: FibulaSeat;
  reseat: LegReseat;
  chain: CalfChainSeat | null;
  hip: HipJointSeatFile | null;
}> {
  const [fibula, reseat, chain, hip] = await Promise.all([
    loadFibulaSeat(),
    loadLegReseat(),
    loadCalfChainSeat().catch((err) => {
      console.warn("calf chain seat failed, calf muscles stay on the rigid reseat", err);
      return null;
    }),
    loadHipJointSeat().catch((err) => {
      console.warn("hip joint seat failed, femoral heads stay packed", err);
      return null;
    }),
  ]);
  return { fibula, reseat, chain, hip };
}

export function reseatLegMuscles(muscles: MusclesData, legs: LegPipeline | null): MusclesData {
  if (!legs) return muscles;
  const rigid = applyLegReseatToMuscles(muscles, legs.reseat);
  const chained = legs.chain ? applyCalfChainSeat(rigid, legs.chain).muscles : rigid;
  // last: the calf chain writes packed-frame positions, so its femoral
  // origins must take the femur's hip-seat swing too
  if (!legs.hip) return chained;
  const hipped = applyHipJointSeatToMuscles(chained, legs.hip.field);
  // gluteals / short rotators back to their official trochanteric reach
  return reattachGlutealLateral(hipped, { L: legs.hip.seat.L.target, R: legs.hip.seat.R.target }).muscles;
}

/** Muscles drawn with a display-only refined surface (muscle-refine.ts). */
export const DISPLAY_REFINE_RE = /^(gluteus_maximus|multifidus)_[lr]$/;
/**
 * [Loop levels, Taubin iterations] per muscle (default 2 / 6). Multifidus spans C2-S4
 * (15-17k verts, thin fascicles): one level and one Taubin pass keep volume within 3 %
 * (measured -2.5 / -0.4 %; 6 passes on the thin fascicles drift 4-13 %).
 */
export const DISPLAY_REFINE_PARAMS: Readonly<Record<string, readonly [number, number]>> = { multifidus_l: [1, 1], multifidus_r: [1, 1] };
/** Multifidus attaches on the vertebrae and sacrum, not only the pelvis/femur anchors. */
const SPINE_REFINE_RE = /^multifidus_[lr]$/;
/** Refinement is held within ATTACH_HOLD_M of bone and free beyond ATTACH_FREE_M. */
const REFINE_HOLD_M = 0.002, REFINE_FREE_M = 0.010;

function refineHolds(m: MusclesData, pelvis: PointGrid, spine: PointGrid | null): Record<string, Float32Array> {
  const out: Record<string, Float32Array> = {};
  for (const e of m.catalog) {
    if (!DISPLAY_REFINE_RE.test(e.id)) continue;
    const bones = SPINE_REFINE_RE.test(e.id) ? spine : pelvis;
    if (!bones) continue;
    const h = new Float32Array(e.verts);
    for (let i = 0; i < e.verts; i++) {
      const o = (e.v0 + i) * 3;
      const d = bones.nearest(m.positions[o]!, m.positions[o + 1]!, m.positions[o + 2]!, REFINE_FREE_M + 0.005);
      const t = Math.min(1, Math.max(0, (d - REFINE_HOLD_M) / (REFINE_FREE_M - REFINE_HOLD_M)));
      h[i] = t * t * (3 - 2 * t);
    }
    out[e.id] = h;
  }
  return out;
}

/** Overwrites leg-joint muscle verts of `seated` in place. */
export function finishLegMuscles(
  packed: MusclesData,
  seated: MusclesData,
  skin: MakeHumanSkinData,
  legs: LegPipeline | null,
): LegSeatLog | null {
  if (!legs) return null;
  const log = seatLegMusclesUnderSkin(packed, seated.positions, skin, legs.seat, legs.anchors ?? null, legs.asis ?? null,
    legs.hip ? { L: legs.hip.seat.L.target, R: legs.hip.seat.R.target } : null);
  if (legs.hipBones) log.origins = reattachOriginsToIlium(seated, seated.positions, legs.hipBones, /^tensor_fasciae_latae_[lr]$/);
  if (legs.femurs) {
    log.itb = seatIliotibialTracts(seated, seated.positions, skin, legs.femurs, legs.seat,
      legs.hip ? { L: legs.hip.seat.L.target, R: legs.hip.seat.R.target } : null);
  }
  if (legs.hipBones) log.origins = { ...log.origins, ...reattachOriginsToIlium(seated, seated.positions, legs.hipBones, /^iliotibial_tract_[lr]$/) };
  if (legs.anchors) {
    seated.displayHold = { ...(seated.displayHold ?? {}), ...refineHolds(seated, legs.anchors, legs.spineAnchors ?? null) };
    seated.displayRefine = { ...(seated.displayRefine ?? {}), ...DISPLAY_REFINE_PARAMS };
  }
  return log;
}

/** Pelvic organs follow the hip joint seat's bone field (pelvis shift). */
export function followLegPipelineOrgans(organs: OrgansData, legs: LegPipeline | null): OrgansData {
  return legs?.hip ? applyHipJointSeatToOrgans(organs, legs.hip.field) : organs;
}
