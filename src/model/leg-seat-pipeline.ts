/**
 * Display-time leg pipeline (one call site per stage in MannequinView):
 *  1. skeleton: restore the official fibula (fibula-seat.json), fit the
 *     shank + foot seat to the MH skin, apply it to the leg bones;
 *  2. packed muscles: rigid per-muscle fibula reseat (leg-reseat.json);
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

export type LegPipeline = { seat: LegPoseSeat; fibula: FibulaSeat; reseat: LegReseat };

export function seatLegSkeleton(
  skin: MakeHumanSkinData,
  skel: SkeletonData,
  fibula: FibulaSeat,
  reseat: LegReseat,
): { skeleton: SkeletonData; legs: LegPipeline } {
  const fixed = applyFibulaSeatToSkeleton(skel, fibula);
  const seat = computeLegPoseSeat(skin, fixed);
  return { skeleton: applyLegPoseSeatToSkeleton(fixed, seat), legs: { seat, fibula, reseat } };
}

export async function loadLegSidecars(): Promise<{ fibula: FibulaSeat; reseat: LegReseat }> {
  const [fibula, reseat] = await Promise.all([loadFibulaSeat(), loadLegReseat()]);
  return { fibula, reseat };
}

export function reseatLegMuscles(muscles: MusclesData, legs: LegPipeline | null): MusclesData {
  return legs ? applyLegReseatToMuscles(muscles, legs.reseat) : muscles;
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
