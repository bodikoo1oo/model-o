/**
 * Display-time seat of the official TARO hand/forearm unit into the
 * MakeHuman hand/wrist skin envelope.
 *
 * Official TARO hands hang in a different pose than the MH A-pose
 * limbs, so the packed bones, intrinsic muscles/tendons and distal
 * forearm punch through the anterior thigh (the groin artifact in
 * shots 340/353/354). The muscle envelope leaves limb pokes larger
 * than LIMB_POSE_MISMATCH_M (40 mm) alone, which is exactly this
 * pose mismatch.
 *
 * This pass does not reshape official topology. One rigid translation
 * is computed per side so the official wrist-joint bone AABB centres
 * on the MH wrist-primary skin AABB; a small additional anterior
 * translation, if needed, slides any leftover official hand verts
 * out of the thigh skin interior. The same translation is applied
 * fully to the hand unit (wrist-joint bones, wrist-parented muscles,
 * sidecar lumbricals/interossei, and any forearm-muscle verts at or
 * distal to the radiocarpal joint). Along the forearm it is tapered
 * from 1 at the distal radius/ulna to 0 at the elbow, the same kind
 * of display-time blend used at the knee and the cervical spine, so
 * the wrist does not tear.
 *
 * Residual poke outside the MH hand AABB is the official TARO hand
 * being slightly broader than the MH hand skin (split to each side
 * by the AABB-centre fit). That leftover is tolerated, not scaled
 * or per-vertex clamped.
 */
import type { MakeHumanSkinData } from "./mh-skin.ts";
import type { SkeletonData } from "./bp3d-bones.ts";
import type { MusclesData } from "./bp3d-muscles.ts";
import type { OrgansData } from "./hra-organs.ts";
import { SKIN_BONES, type SkinBoneName } from "./body-skin.ts";

/** Official TARO hand breadth exceeds the MH hand skin by about 18 mm;
 *  an AABB-centre fit splits that to ~9 mm per side. 12 mm covers the
 *  bones plus a little intrinsic-muscle bulk. Not a cited soft-tissue
 *  thickness: it is a pose/width residual of two source envelopes. */
export const HAND_SKIN_TOLERANCE_M = 0.012;

/** Column-test slack when deciding that a hand vert is inside the thigh. */
export const THIGH_PENETRATION_MAX_M = 0.002;

/** Radiocarpal gap may grow by at most this after the wrist-unity seat
 *  (hand unit and distal radius/ulna share the full translation). */
export const WRIST_CONTINUITY_MAX_M = 0.005;

/** Extra anterior clearance past the local thigh z-max for leftover
 *  pierces after the AABB-centre fit. */
const THIGH_CLEAR_MARGIN_M = 0.003;

const XY_BAND_M = 0.018;
const Y_BAND_M = 0.015;

export type HandSideSeat = {
  t: [number, number, number];
  yWrist: number;
  yElbow: number;
};

export type HandPoseSeat = {
  left: HandSideSeat;
  right: HandSideSeat;
};

function primaryJoint(skin: MakeHumanSkinData, i: number): SkinBoneName {
  const b = i * 4;
  let best = 0;
  let w = skin.skinWeight[b]!;
  for (let k = 1; k < 4; k++) {
    const wk = skin.skinWeight[b + k]!;
    if (wk > w) {
      w = wk;
      best = k;
    }
  }
  return SKIN_BONES[skin.skinIndex[b + best]!]!;
}

function aabbOf(
  positions: Float32Array,
  pick: (i: number, x: number, y: number, z: number) => boolean,
): { xmin: number; xmax: number; ymin: number; ymax: number; zmin: number; zmax: number; n: number } | null {
  let xmin = Infinity, xmax = -Infinity, ymin = Infinity, ymax = -Infinity, zmin = Infinity, zmax = -Infinity;
  let n = 0;
  for (let i = 0; i < positions.length / 3; i++) {
    const x = positions[i * 3]!, y = positions[i * 3 + 1]!, z = positions[i * 3 + 2]!;
    if (!pick(i, x, y, z)) continue;
    n++;
    if (x < xmin) xmin = x;
    if (x > xmax) xmax = x;
    if (y < ymin) ymin = y;
    if (y > ymax) ymax = y;
    if (z < zmin) zmin = z;
    if (z > zmax) zmax = z;
  }
  return n ? { xmin, xmax, ymin, ymax, zmin, zmax, n } : null;
}

/** Smoothstep taper: 1 at or distal to the wrist, 0 at or proximal to the elbow. */
export function forearmTaperWeight(y: number, yWrist: number, yElbow: number): number {
  if (y <= yWrist) return 1;
  if (y >= yElbow) return 0;
  const span = yElbow - yWrist;
  if (!(span > 0)) return 1;
  const t = (y - yWrist) / span;
  const s = t * t * (3 - 2 * t);
  return 1 - s;
}

function isRadiusOrUlna(english: string): boolean {
  return /radius|ulna/i.test(english);
}

function radiusUlnaRange(bones: SkeletonData, elbow: "elbowL" | "elbowR"): { yWrist: number; yElbow: number } {
  let yWrist = Infinity;
  let yElbow = -Infinity;
  for (const b of bones.catalog) {
    if (b.joint !== elbow || !isRadiusOrUlna(b.english)) continue;
    for (let i = 0; i < b.verts; i++) {
      const y = bones.positions[(b.v0 + i) * 3 + 1]!;
      if (y < yWrist) yWrist = y;
      if (y > yElbow) yElbow = y;
    }
  }
  return { yWrist, yElbow };
}

type Grid = { cell: number; map: Map<string, number[]>; pts: Float32Array };

function buildGrid(pts: Float32Array, cell = 0.02): Grid {
  const map = new Map<string, number[]>();
  for (let i = 0; i < pts.length / 3; i++) {
    const x = pts[i * 3]!, y = pts[i * 3 + 1]!, z = pts[i * 3 + 2]!;
    const key = `${Math.floor(x / cell)},${Math.floor(y / cell)},${Math.floor(z / cell)}`;
    let bin = map.get(key);
    if (!bin) {
      bin = [];
      map.set(key, bin);
    }
    bin.push(i);
  }
  return { cell, map, pts };
}

function collectSkin(skin: MakeHumanSkinData, pred: (j: SkinBoneName) => boolean): Float32Array {
  const acc: number[] = [];
  for (let i = 0; i < skin.positions.length / 3; i++) {
    if (!pred(primaryJoint(skin, i))) continue;
    acc.push(skin.positions[i * 3]!, skin.positions[i * 3 + 1]!, skin.positions[i * 3 + 2]!);
  }
  return new Float32Array(acc);
}

function minDist2(x: number, y: number, z: number, grid: Grid): number {
  const c = grid.cell;
  const ix = Math.floor(x / c), iy = Math.floor(y / c), iz = Math.floor(z / c);
  let best = Infinity;
  for (let dx = -1; dx <= 1; dx++) {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dz = -1; dz <= 1; dz++) {
        const bin = grid.map.get(`${ix + dx},${iy + dy},${iz + dz}`);
        if (!bin) continue;
        for (const i of bin) {
          const px = grid.pts[i * 3]!, py = grid.pts[i * 3 + 1]!, pz = grid.pts[i * 3 + 2]!;
          const d = (px - x) ** 2 + (py - y) ** 2 + (pz - z) ** 2;
          if (d < best) best = d;
        }
      }
    }
  }
  if (best !== Infinity) return best;
  // Fall back to a full scan if the 3×3 neighbourhood is empty.
  for (let i = 0; i < grid.pts.length / 3; i++) {
    const px = grid.pts[i * 3]!, py = grid.pts[i * 3 + 1]!, pz = grid.pts[i * 3 + 2]!;
    const d = (px - x) ** 2 + (py - y) ** 2 + (pz - z) ** 2;
    if (d < best) best = d;
  }
  return best;
}

/**
 * True when (x,y,z) sits in the interior of the thigh skin column and
 * is closer to thigh skin than to the same-side hand skin.
 */
export function pointPenetratesThigh(
  x: number,
  y: number,
  z: number,
  thigh: Float32Array,
  hand: Float32Array,
  thighGrid?: Grid,
  handGrid?: Grid,
): { inside: boolean; depth: number } {
  let zmin = Infinity, zmax = -Infinity, n = 0;
  for (let i = 0; i < thigh.length / 3; i++) {
    const qx = thigh[i * 3]!, qy = thigh[i * 3 + 1]!, qz = thigh[i * 3 + 2]!;
    if (Math.abs(qy - y) < Y_BAND_M && Math.abs(qx - x) < XY_BAND_M) {
      n++;
      if (qz < zmin) zmin = qz;
      if (qz > zmax) zmax = qz;
    }
  }
  if (n < 3 || z <= zmin + THIGH_PENETRATION_MAX_M || z >= zmax - THIGH_PENETRATION_MAX_M) {
    return { inside: false, depth: 0 };
  }
  const dT = Math.sqrt(thighGrid ? minDist2(x, y, z, thighGrid) : (() => {
    let b = Infinity;
    for (let i = 0; i < thigh.length / 3; i++) {
      const d = (thigh[i * 3]! - x) ** 2 + (thigh[i * 3 + 1]! - y) ** 2 + (thigh[i * 3 + 2]! - z) ** 2;
      if (d < b) b = d;
    }
    return b;
  })());
  const dH = Math.sqrt(handGrid ? minDist2(x, y, z, handGrid) : (() => {
    let b = Infinity;
    for (let i = 0; i < hand.length / 3; i++) {
      const d = (hand[i * 3]! - x) ** 2 + (hand[i * 3 + 1]! - y) ** 2 + (hand[i * 3 + 2]! - z) ** 2;
      if (d < b) b = d;
    }
    return b;
  })());
  if (!(dT + 0.005 < dH)) return { inside: false, depth: 0 };
  return { inside: true, depth: Math.min(z - zmin, zmax - z) };
}

function extraAnteriorClearance(
  bonePositions: Float32Array,
  catalog: SkeletonData["catalog"],
  wrist: "wristL" | "wristR",
  t: [number, number, number],
  thigh: Float32Array,
  hand: Float32Array,
): number {
  const thighGrid = buildGrid(thigh);
  const handGrid = buildGrid(hand);
  let extra = 0;
  for (const b of catalog) {
    if (b.joint !== wrist) continue;
    for (let i = 0; i < b.verts; i++) {
      const s = (b.v0 + i) * 3;
      const x = bonePositions[s]! + t[0];
      const y = bonePositions[s + 1]! + t[1];
      const z = bonePositions[s + 2]! + t[2];
      const hit = pointPenetratesThigh(x, y, z, thigh, hand, thighGrid, handGrid);
      if (!hit.inside) continue;
      let zmax = -Infinity, n = 0;
      for (let j = 0; j < thigh.length / 3; j++) {
        const qx = thigh[j * 3]!, qy = thigh[j * 3 + 1]!, qz = thigh[j * 3 + 2]!;
        if (Math.abs(qy - y) < Y_BAND_M && Math.abs(qx - x) < XY_BAND_M) {
          n++;
          if (qz > zmax) zmax = qz;
        }
      }
      if (n >= 3) extra = Math.max(extra, zmax + THIGH_CLEAR_MARGIN_M - z);
    }
  }
  return extra;
}

function sideFrom(
  skin: MakeHumanSkinData,
  bones: SkeletonData,
  side: "L" | "R",
): HandSideSeat {
  const wrist = side === "L" ? "wristL" : "wristR";
  const elbow = side === "L" ? "elbowL" : "elbowR";
  const hip = side === "L" ? "hipL" : "hipR";
  const knee = side === "L" ? "kneeL" : "kneeR";
  const skinBox = aabbOf(skin.positions, (_i, _x, _y, _z) => {
    void _x; void _y; void _z;
    return primaryJoint(skin, _i) === wrist;
  });
  const boneBox = aabbOf(bones.positions, (i) => {
    const b = bones.catalog.find((c) => i >= c.v0 && i < c.v0 + c.verts);
    return b?.joint === wrist;
  });
  if (!skinBox || !boneBox) {
    const ru = radiusUlnaRange(bones, elbow);
    return { t: [0, 0, 0], yWrist: ru.yWrist, yElbow: ru.yElbow };
  }
  const t: [number, number, number] = [
    (skinBox.xmin + skinBox.xmax) / 2 - (boneBox.xmin + boneBox.xmax) / 2,
    (skinBox.ymin + skinBox.ymax) / 2 - (boneBox.ymin + boneBox.ymax) / 2,
    (skinBox.zmin + skinBox.zmax) / 2 - (boneBox.zmin + boneBox.zmax) / 2,
  ];
  const hand = collectSkin(skin, (j) => j === wrist);
  const thigh = collectSkin(skin, (j) => j === hip || j === "pelvis" || j === knee);
  t[2] += extraAnteriorClearance(bones.positions, bones.catalog, wrist, t, thigh, hand);
  const ru = radiusUlnaRange(bones, elbow);
  return { t, yWrist: ru.yWrist, yElbow: ru.yElbow };
}

export function computeHandPoseSeat(skin: MakeHumanSkinData, bones: SkeletonData): HandPoseSeat {
  return {
    left: sideFrom(skin, bones, "L"),
    right: sideFrom(skin, bones, "R"),
  };
}

function weightForBone(english: string, joint: SkinBoneName, y: number, seat: HandPoseSeat): number {
  if (joint === "wristL") return 1;
  if (joint === "wristR") return 1;
  if (joint === "elbowL" && isRadiusOrUlna(english)) return forearmTaperWeight(y, seat.left.yWrist, seat.left.yElbow);
  if (joint === "elbowR" && isRadiusOrUlna(english)) return forearmTaperWeight(y, seat.right.yWrist, seat.right.yElbow);
  return 0;
}

function weightForMuscle(joint: SkinBoneName, y: number, seat: HandPoseSeat): number {
  if (joint === "wristL") return 1;
  if (joint === "wristR") return 1;
  if (joint === "elbowL") return forearmTaperWeight(y, seat.left.yWrist, seat.left.yElbow);
  if (joint === "elbowR") return forearmTaperWeight(y, seat.right.yWrist, seat.right.yElbow);
  return 0;
}

function sideOfJoint(joint: SkinBoneName, seat: HandPoseSeat): HandSideSeat | null {
  if (joint === "wristL" || joint === "elbowL") return seat.left;
  if (joint === "wristR" || joint === "elbowR") return seat.right;
  return null;
}

function applyCatalog(
  src: Float32Array,
  catalog: ReadonlyArray<{ joint: SkinBoneName; english?: string; v0: number; verts: number }>,
  seat: HandPoseSeat,
  kind: "bone" | "muscle",
): Float32Array {
  const dest = new Float32Array(src);
  for (const e of catalog) {
    const side = sideOfJoint(e.joint, seat);
    if (!side) continue;
    for (let i = 0; i < e.verts; i++) {
      const s = (e.v0 + i) * 3;
      const y = src[s + 1]!;
      const w = kind === "bone"
        ? weightForBone(e.english ?? "", e.joint, y, seat)
        : weightForMuscle(e.joint, y, seat);
      if (w === 0) continue;
      dest[s] = src[s]! + w * side.t[0];
      dest[s + 1] = src[s + 1]! + w * side.t[1];
      dest[s + 2] = src[s + 2]! + w * side.t[2];
    }
  }
  return dest;
}

export function applyHandPoseSeatToSkeleton(data: SkeletonData, seat: HandPoseSeat): SkeletonData {
  return { ...data, positions: applyCatalog(data.positions, data.catalog, seat, "bone") };
}

export function applyHandPoseSeatToMuscles(data: MusclesData, seat: HandPoseSeat): MusclesData {
  return { ...data, positions: applyCatalog(data.positions, data.catalog, seat, "muscle") };
}

export function applyHandPoseSeatToOrgans(data: OrgansData, seat: HandPoseSeat): OrgansData {
  return { ...data, positions: applyCatalog(data.positions, data.catalog, seat, "muscle") };
}

/** Packed Y-span of official wrist-joint bones vs MH wrist-primary skin, plus the applied T. Used by tests. */
export function handSkinAabb(skin: MakeHumanSkinData, side: "L" | "R") {
  return aabbOf(skin.positions, (i) => primaryJoint(skin, i) === (side === "L" ? "wristL" : "wristR"));
}

export function officialHandAabb(
  positions: Float32Array,
  catalog: ReadonlyArray<{ joint: SkinBoneName; v0: number; verts: number }>,
  side: "L" | "R",
) {
  const wrist = side === "L" ? "wristL" : "wristR";
  return aabbOf(positions, (i) => {
    const b = catalog.find((c) => i >= c.v0 && i < c.v0 + c.verts);
    return b?.joint === wrist;
  });
}

export function collectSkinByJoints(skin: MakeHumanSkinData, joints: Iterable<SkinBoneName>): Float32Array {
  const set = new Set(joints);
  return collectSkin(skin, (j) => set.has(j));
}

export function primarySkinJoint(skin: MakeHumanSkinData, i: number): SkinBoneName {
  return primaryJoint(skin, i);
}
