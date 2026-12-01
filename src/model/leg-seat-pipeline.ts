/**
 * Display-time leg pipeline (one call site per stage in MannequinView):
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
import { fitLegHips, legSkinIndices, seatLegBonesUnderSkin, type LegBoneSeatLog } from "./leg-bone-seat.ts";

export type LegPipeline = { seat: LegPoseSeat; fibula: FibulaSeat; reseat: LegReseat; bones: LegBoneSeatLog; chain: CalfChainSeat | null };

export function seatLegSkeleton(
  skin: MakeHumanSkinData,
  skel: SkeletonData,
  fibula: FibulaSeat,
  reseat: LegReseat,
  chain: CalfChainSeat | null = null,
): { skeleton: SkeletonData; legs: LegPipeline } {
  const fixed = applyFibulaSeatToSkeleton(skel, fibula);
  const seat = computeLegPoseSeat(skin, fixed);
  const indices = legSkinIndices(skin);
  const hipDeg = fitLegHips(fixed, seat, indices);
  const posed = applyLegPoseSeatToSkeleton(fixed, seat);
  const seated = seatLegBonesUnderSkin(posed, skin, indices, hipDeg);
  return { skeleton: seated.skeleton, legs: { seat, fibula, reseat, bones: seated.log, chain } };
}

export async function loadLegSidecars(): Promise<{ fibula: FibulaSeat; reseat: LegReseat; chain: CalfChainSeat | null }> {
  const [fibula, reseat, chain] = await Promise.all([
    loadFibulaSeat(),
    loadLegReseat(),
    loadCalfChainSeat().catch((err) => {
      console.warn("calf chain seat failed, calf muscles stay on the rigid reseat", err);
      return null;
    }),
  ]);
  return { fibula, reseat, chain };
}

export function reseatLegMuscles(muscles: MusclesData, legs: LegPipeline | null): MusclesData {
  if (!legs) return muscles;
  const rigid = applyLegReseatToMuscles(muscles, legs.reseat);
  return legs.chain ? applyCalfChainSeat(rigid, legs.chain).muscles : rigid;
}

/** Overwrites leg-joint muscle verts of `seated` in place. */
export function finishLegMuscles(
  packed: MusclesData,
  seated: MusclesData,
  skin: MakeHumanSkinData,
  legs: LegPipeline | null,
): LegSeatLog | null {
  if (!legs) return null;
  return seatLegMusclesUnderSkin(packed, seated.positions, skin, legs.seat);
}
