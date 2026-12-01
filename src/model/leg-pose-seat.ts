/**
 * Display-time seat of the official TARO legs into the MakeHuman
 * (ANSUR II female) leg skin.
 *
 * Two problems were visible (shots 355/357/legs/before-*):
 *  1. The MH legs stand in a slight A-stance (ankle skin centre ~40 mm
 *     lateral of the knee skin centre); the packed TARO shank and foot
 *     hang straight down. Shank muscles therefore poked 30–70 mm
 *     through the medial calf skin, while the lateral shank was empty.
 *  2. Earlier Y-band slides moved the thigh muscle mass ~38 mm medial
 *     of the packed position (off the femur, which then stood outside
 *     the thigh muscles in the bone view) and squashed it.
 *
 * Fix, without reshaping official topology or inventing tissue:
 *  - Pose: one rigid rotation per side of the shank + foot unit
 *    (tibia, fibula, tarsals, metatarsals, phalanges and the muscles
 *    below the knee) about the knee, fitted so the packed shank
 *    cross-section centres line up with the MH shank skin centres.
 *    Muscles that cross the knee take the rotation with a smoothstep
 *    weight over KNEE_BLEND_M below the pivot, the same kind of
 *    display blend used at the wrist and cervical spine.
 *    The thigh (femur + patella, and the shank after it) also takes one
 *    rigid rotation about the femoral head centre, fitted in
 *    leg-bone-seat.ts; muscles take it over HIP_BLEND_M below the head.
 *  - Leg muscles (hip/knee/ankle/ball-parented) restart from their
 *    packed positions (+ that pose), so they stay on the bones.
 *  - Clearance: a smooth inward field (cone-tapered, never a per-vertex
 *    snap) moves official verts that sit closer to the skin than the
 *    cited SAT of that level, along the local skin normal. Shrink only:
 *    nothing is grown toward the skin.
 *
 * SAT values (all already cited in derived-sat.ts): Akyer et al. 2014,
 * mid-thigh 15.0 mm and calf 11.1 mm (ultrasound, 50 women). Sole:
 * loaded heel pad 9.1 mm (Nass, Hennig & van Treek 1999) and forefoot
 * plantar fat pad 6.32 mm (mean of MTH1–5, women; Sánchez-Rodríguez,
 * Ponce-Barrero et al. 2025, PMC12732677). Knee, ankle and dorsal foot
 * have no cited female SAT in our sources, so there only a 2 mm render
 * clearance (the same poke-only cap the arms use) keeps muscle inside
 * the skin; it is a display clearance, not a tissue value. Only muscle
 * is moved; bones are only posed (rigid rotation / foot map).
 */
import type { MakeHumanSkinData } from "./mh-skin.ts";
import type { MusclesData, MuscleCatalogEntry } from "./bp3d-muscles.ts";
import type { PointGrid } from "./point-grid.ts";
import { reachSartoriusOrigin } from "./sartorius-origin.ts";
import { restoreLateralReach } from "./gluteal-reattach.ts";
import { fillGlutealPole, GLUTEAL_FILL_BAND_M } from "./gluteal-fill.ts";
import type { SkeletonData } from "./bp3d-bones.ts";
import { SKIN_BONES } from "./body-skin.ts";
import { AKYER_THIGH_SAT_M, AKYER_CALF_SAT_M, BURBRIDGE_GLUTEAL_SAT_M } from "./derived-sat.ts";
import { BUTTOCK_HEIGHT_MM, CROTCH_HEIGHT_MM, KNEE_HEIGHT_MIDPATELLA_MM, MALLEOLUS_MM } from "./body.ts";
import { buildSkinSurfaceIndex, signedSkinDistance, type SkinHit, type SkinSurfaceIndex } from "./skin-surface-distance.ts";

export const KNEE_Y_M = KNEE_HEIGHT_MIDPATELLA_MM / 1000;
export const CROTCH_Y_M = CROTCH_HEIGHT_MM / 1000;
export const MALLEOLUS_Y_M = MALLEOLUS_MM / 1000;
/** Muscles crossing the knee take the shank rotation over this span below the pivot. */
export const KNEE_BLEND_M = 0.06;
/** Display clearance where no cited SAT exists (knee, ankle, foot). */
export const LEG_RENDER_CLEARANCE_M = 0.002;
/** Nass, Hennig & van Treek 1999: loaded heel pad, women n=18, 9.1 mm (already SOFT_TISSUE_M.heel_loaded in the bone fit). */
export const NASS_HEEL_PAD_LOADED_M = 0.0091;
/** Sánchez-Rodríguez, Ponce-Barrero et al. 2025 (PMC12732677), ultrasound,
 *  women n=18: plantar fat pad under metatarsal heads 1–5 = 6.2, 6.8, 6.5,
 *  6.5, 5.6 mm; mean 6.32 mm. */
export const FOREFOOT_PLANTAR_PAD_WOMEN_M = (0.0062 + 0.0068 + 0.0065 + 0.0065 + 0.0056) / 5;
/** Below this height a downward-facing skin normal is the sole. */
const SOLE_Y_M = 0.04;
/** Cone slope of the clearance field (metres of push lost per metre away). */
export const LEG_CLEARANCE_SLOPE = 0.35;
const LEG_CLEARANCE_PASSES = 4;
/** Verts deeper than this under the skin cannot need a push. */
const ACTIVE_DEPTH_M = 0.04;
/** Exact triangle distance only near the skin; deeper verts use the nearest vertex. */
const EXACT_WITHIN_M = 0.035;

export type Side = "L" | "R";
export type FootSeat = {
  /** TARO ankle reference (talus centroid) and its seated position. */
  src: [number, number, number];
  dst: [number, number, number];
  /** Yaw about +Y (rad) that straightens the TARO toe-out onto the MH foot axis. */
  yaw: number;
  /** Scale along the foot's long (Z) axis, MH heel-to-toe / TARO heel-to-toe. */
  sz: number;
  skin_length_mm: number;
  taro_length_mm: number;
};
/** Rigid thigh rotation about the femoral head centre (leg-bone-seat.ts fits it). */
export type HipSeat = {
  pivot: [number, number, number];
  axis: [number, number, number];
  angle: number;
};
export type LegSideSeat = {
  hip: HipSeat;
  /** Tibia top after the hip rotation (shank pivot). */
  pivot: [number, number, number];
  /** Unit rotation axis and angle (rad) of the shank (tibia, fibula). */
  axis: [number, number, number];
  angle: number;
  foot: FootSeat;
  /** Ankle blend: foot transform below yA0, shank rotation above yA1. */
  yA0: number;
  yA1: number;
};
export type LegPoseSeat = Record<Side, LegSideSeat>;

const LEG_JOINT_RE = /^(hip|knee|ankle|ball)(L|R)$/;
/** Pelvis-parented hip muscles that belong to the leg seat (sided). The
 *  envelope's posterior slide had pushed gluteus maximus up to 21 mm
 *  OUT of the skin and off the pelvis (a separate lobe in the side
 *  view); packed, it sits 7–15 mm under the skin on the pelvis. */
export const GLUTEAL_RE = /gluteus_(maximus|medius|minimus)|piriformis|gemellus_(superior|inferior)|obturator_(internus|externus)|quadratus_femoris/;

export function legSideOfJoint(joint: string): Side | null {
  const m = LEG_JOINT_RE.exec(joint);
  return m ? (m[2] as Side) : null;
}

function primaryJoints(skin: MakeHumanSkinData): Uint8Array {
  const n = skin.positions.length / 3;
  const out = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const b = i * 4;
    let best = 0, w = skin.skinWeight[b]!;
    for (let k = 1; k < 4; k++) {
      const ww = skin.skinWeight[b + k]!;
      if (ww > w) { w = ww; best = k; }
    }
    out[i] = skin.skinIndex[b + best]!;
  }
  return out;
}

const J = (n: string) => SKIN_BONES.indexOf(n as (typeof SKIN_BONES)[number]);
function legJointSet(side: Side) {
  return new Set(["hip", "knee", "ankle", "ball"].map((s) => J(s + side)));
}

export function rotateAbout(
  x: number, y: number, z: number,
  pivot: readonly number[], axis: readonly number[], angle: number,
): [number, number, number] {
  if (angle === 0) return [x, y, z];
  const [kx, ky, kz] = axis as [number, number, number];
  const vx = x - pivot[0]!, vy = y - pivot[1]!, vz = z - pivot[2]!;
  const c = Math.cos(angle), s = Math.sin(angle);
  const dot = kx * vx + ky * vy + kz * vz;
  const cx = ky * vz - kz * vy, cy = kz * vx - kx * vz, cz = kx * vy - ky * vx;
  return [
    pivot[0]! + vx * c + cx * s + kx * dot * (1 - c),
    pivot[1]! + vy * c + cy * s + ky * dot * (1 - c),
    pivot[2]! + vz * c + cz * s + kz * dot * (1 - c),
  ];
}

/** Muscles take the thigh rotation over this span below the femoral head centre. */
export const HIP_BLEND_M = 0.10;

/** 1 at and below pivot − blend, 0 at and above the pivot, smoothstep in between. */
export function shankWeight(y: number, pivotY: number, blend = KNEE_BLEND_M): number {
  const t = (pivotY - y) / blend;
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  return t * t * (3 - 2 * t);
}

function smooth01(t: number) {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  return t * t * (3 - 2 * t);
}

/** Least-squares slope and intercept of x against z. */
function lineFit(zs: number[], xs: number[]): { a: number; b: number } {
  const n = zs.length;
  let mz = 0, mx = 0;
  for (let i = 0; i < n; i++) { mz += zs[i]!; mx += xs[i]!; }
  mz /= n; mx /= n;
  let szz = 0, szx = 0;
  for (let i = 0; i < n; i++) { szz += (zs[i]! - mz) ** 2; szx += (zs[i]! - mz) * (xs[i]! - mx); }
  const a = szz > 0 ? szx / szz : 0;
  return { a, b: mx - a * mz };
}

/** MH ankle neck band (above the dorsum of the foot, below the calf). */
const ANKLE_NECK_Y0 = 0.10;
const ANKLE_NECK_Y1 = 0.12;

/** Plantar band used to compare the MH foot and the TARO foot skeleton. */
const FOOT_BAND_Y = 0.05;

export function mapFoot(f: FootSeat, x: number, y: number, z: number): [number, number, number] {
  const rx = x - f.src[0], rz = (z - f.src[2]) * f.sz;
  const c = Math.cos(f.yaw), s = Math.sin(f.yaw);
  return [f.dst[0] + c * rx + s * rz, y - f.src[1] + f.dst[1], f.dst[2] - s * rx + c * rz];
}

/** Rotation about `pivot` that turns the pivot→talus direction onto pivot→dst. */
export function shankRotation(
  pivot: readonly number[], talus: readonly number[], dst: readonly number[],
): { axis: [number, number, number]; angle: number } {
  const d0 = [talus[0]! - pivot[0]!, talus[1]! - pivot[1]!, talus[2]! - pivot[2]!];
  const d1 = [dst[0]! - pivot[0]!, dst[1]! - pivot[1]!, dst[2]! - pivot[2]!];
  const l0 = Math.hypot(d0[0]!, d0[1]!, d0[2]!), l1 = Math.hypot(d1[0]!, d1[1]!, d1[2]!);
  let ax = (d0[1]! * d1[2]! - d0[2]! * d1[1]!) / (l0 * l1);
  let ay = (d0[2]! * d1[0]! - d0[0]! * d1[2]!) / (l0 * l1);
  let az = (d0[0]! * d1[1]! - d0[1]! * d1[0]!) / (l0 * l1);
  const sn = Math.hypot(ax, ay, az);
  const cs = (d0[0]! * d1[0]! + d0[1]! * d1[1]! + d0[2]! * d1[2]!) / (l0 * l1);
  const angle = Math.atan2(sn, cs);
  if (sn > 1e-12) { ax /= sn; ay /= sn; az /= sn; } else { ax = 1; ay = 0; az = 0; }
  return { axis: [ax, ay, az], angle };
}

/**
 * Fit the per-side foot seat and shank rotation from the MH skin and the
 * (fibula-restored) packed skeleton.
 */
export function computeLegPoseSeat(skin: MakeHumanSkinData, skel: SkeletonData): LegPoseSeat {
  const prim = primaryJoints(skin);
  const nSkin = skin.positions.length / 3;
  const out = {} as LegPoseSeat;
  for (const side of ["L", "R"] as const) {
    const sgn = side === "L" ? 1 : -1;
    const footJ = new Set([J("ankle" + side), J("ball" + side)]);
    // MH foot: plantar band of ankle/ball-primary skin on this side.
    const sZ: number[] = [], sX: number[] = [];
    for (let i = 0; i < nSkin; i++) {
      if (!footJ.has(prim[i]!)) continue;
      const x = skin.positions[i * 3]!, y = skin.positions[i * 3 + 1]!, z = skin.positions[i * 3 + 2]!;
      if (y > FOOT_BAND_Y || x * sgn < 0.03) continue;
      sZ.push(z); sX.push(x);
    }
    // TARO foot skeleton (ankle/ball-parented bones) in the same band.
    const bZ: number[] = [], bX: number[] = [];
    let tx = 0, ty = 0, tz = 0, tn = 0;
    let tibTop = -Infinity, tibX = 0, tibZ = 0, tibN = 0;
    for (const b of skel.catalog) {
      const m = /^(ankle|ball|knee)(L|R)$/.exec(b.joint);
      if (!m || m[2] !== side) continue;
      const isTalus = /talus/i.test(b.english);
      const isTibia = /tibia/i.test(b.english);
      for (let i = 0; i < b.verts; i++) {
        const o = (b.v0 + i) * 3;
        const x = skel.positions[o]!, y = skel.positions[o + 1]!, z = skel.positions[o + 2]!;
        if (isTalus) { tx += x; ty += y; tz += z; tn++; }
        if (isTibia && y > tibTop) tibTop = y;
        if (m[1] !== "knee" && y <= FOOT_BAND_Y) { bZ.push(z); bX.push(x); }
      }
    }
    for (const b of skel.catalog) {
      if (b.joint !== "knee" + side || !/tibia/i.test(b.english)) continue;
      for (let i = 0; i < b.verts; i++) {
        const o = (b.v0 + i) * 3;
        if (skel.positions[o + 1]! < tibTop - 0.02) continue;
        tibX += skel.positions[o]!; tibZ += skel.positions[o + 2]!; tibN++;
      }
    }
    const src: [number, number, number] = [tx / tn, ty / tn, tz / tn];
    const pivot: [number, number, number] = [tibX / tibN, tibTop, tibZ / tibN];
    const sMin = Math.min(...sZ), sMax = Math.max(...sZ);
    const bMin = Math.min(...bZ), bMax = Math.max(...bZ);
    const lineS = lineFit(sZ, sX), lineB = lineFit(bZ, bX);
    const yaw = Math.atan(lineS.a) - Math.atan(lineB.a);
    const sz = Math.min(1, (sMax - sMin - 2 * LEG_RENDER_CLEARANCE_M) / (bMax - bMin));
    // Seat: TARO heel→toe span centred in the MH heel→toe span, on the MH foot axis.
    const bMid = (bMin + bMax) / 2, sMid = (sMin + sMax) / 2;
    // talus position relative to the TARO foot centre, re-expressed on the MH axis
    const relZ = (src[2] - bMid) * sz;
    const relX = src[0] - (lineB.a * src[2] + lineB.b);
    const dstZ = sMid + relZ;
    // Mediolateral: both malleoli are subcutaneous, so the talus sits at
    // the centre of the MH ankle neck (skin band just above the dorsum).
    let ax0 = Infinity, ax1 = -Infinity;
    const legSet = legJointSet(side);
    for (let i = 0; i < nSkin; i++) {
      if (!legSet.has(prim[i]!)) continue;
      const y = skin.positions[i * 3 + 1]!;
      const x = skin.positions[i * 3]!;
      if (y < ANKLE_NECK_Y0 || y > ANKLE_NECK_Y1 || x * sgn < 0.03) continue;
      ax0 = Math.min(ax0, x); ax1 = Math.max(ax1, x);
    }
    const neckX = Number.isFinite(ax0) ? (ax0 + ax1) / 2 : lineS.a * dstZ + lineS.b + relX;
    const dst: [number, number, number] = [neckX, src[1], dstZ];
    const foot: FootSeat = {
      src, dst, yaw, sz,
      skin_length_mm: (sMax - sMin) * 1000,
      taro_length_mm: (bMax - bMin) * 1000,
    };
    const shank = shankRotation(pivot, src, dst);
    out[side] = {
      hip: { pivot: [0, 0, 0], axis: [1, 0, 0], angle: 0 },
      pivot,
      axis: shank.axis,
      angle: shank.angle,
      foot,
      yA0: src[1],
      yA1: src[1] + ANKLE_BLEND_M,
    };
  }
  return out;
}

/** Muscles crossing the ankle blend from the foot map to the shank rotation over this span. */
export const ANKLE_BLEND_M = 0.05;

/** Which rigid piece of the leg seat a bone belongs to. */
export function legBonePiece(joint: string, english: string): { side: Side; piece: "thigh" | "shank" | "foot" } | null {
  const m = /^(hip|knee|ankle|ball)(L|R)$/.exec(joint);
  if (!m) return null;
  const side = m[2] as Side;
  if (m[1] === "hip") return /femur/i.test(english) ? { side, piece: "thigh" } : null;
  if (m[1] === "knee") return { side, piece: /patella/i.test(english) ? "thigh" : "shank" };
  return { side, piece: "foot" };
}

/** Packed bone point → seated point for one rigid piece. */
export function poseLegBonePoint(s: LegSideSeat, piece: "thigh" | "shank" | "foot", x: number, y: number, z: number): [number, number, number] {
  if (piece === "foot") return mapFoot(s.foot, x, y, z);
  const h = rotateAbout(x, y, z, s.hip.pivot, s.hip.axis, s.hip.angle);
  if (piece === "thigh") return h;
  return rotateAbout(h[0], h[1], h[2], s.pivot, s.axis, s.angle);
}

/** Femur and patella take the thigh rotation, tibia and fibula the thigh
 *  then shank rotation; tarsals, metatarsals and phalanges the foot map.
 *  The hip bone (pelvis) is not moved. */
export function applyLegPoseSeatToSkeleton(skel: SkeletonData, seat: LegPoseSeat): SkeletonData {
  const pos = new Float32Array(skel.positions);
  for (const b of skel.catalog) {
    const pc = legBonePiece(b.joint, b.english);
    if (!pc) continue;
    const s = seat[pc.side];
    for (let i = 0; i < b.verts; i++) {
      const o = (b.v0 + i) * 3;
      const r = poseLegBonePoint(s, pc.piece, pos[o]!, pos[o + 1]!, pos[o + 2]!);
      pos[o] = r[0]; pos[o + 1] = r[1]; pos[o + 2] = r[2];
    }
  }
  return { ...skel, positions: pos };
}

/** Packed point → seated point for a leg-side muscle vertex. */
export function poseLegPoint(seat: LegSideSeat, x: number, y: number, z: number): [number, number, number] {
  const wh = shankWeight(y, seat.hip.pivot[1], HIP_BLEND_M);
  const h = rotateAbout(x, y, z, seat.hip.pivot, seat.hip.axis, seat.hip.angle * wh);
  const wk = shankWeight(h[1], seat.pivot[1]);
  const r = rotateAbout(h[0], h[1], h[2], seat.pivot, seat.axis, seat.angle * wk);
  const wf = 1 - smooth01((y - seat.yA0) / (seat.yA1 - seat.yA0));
  if (wf <= 0) return r;
  const f = mapFoot(seat.foot, x, y, z);
  return [r[0] + (f[0] - r[0]) * wf, r[1] + (f[1] - r[1]) * wf, r[2] + (f[2] - r[2]) * wf];
}

/** Cited SAT target under the skin at height y (thigh / calf only). */
export function legSatTarget(y: number): number {
  const kneeTop = KNEE_Y_M + 0.05, kneeBot = KNEE_Y_M - 0.06;
  if (y >= CROTCH_Y_M - 0.04) return LEG_RENDER_CLEARANCE_M;
  if (y >= kneeTop) {
    // fade the thigh SAT in below the gluteal fold / crotch
    const t = Math.min(1, (CROTCH_Y_M - 0.04 - y) / 0.06);
    return LEG_RENDER_CLEARANCE_M + (AKYER_THIGH_SAT_M - LEG_RENDER_CLEARANCE_M) * t;
  }
  if (y > kneeBot) return LEG_RENDER_CLEARANCE_M;
  const calfLo = MALLEOLUS_Y_M + 0.08;
  if (y >= calfLo) {
    const t = Math.min(1, (kneeBot - y) / 0.04);
    return LEG_RENDER_CLEARANCE_M + (AKYER_CALF_SAT_M - LEG_RENDER_CLEARANCE_M) * t;
  }
  const t = Math.max(0, (y - (calfLo - 0.04)) / 0.04);
  return LEG_RENDER_CLEARANCE_M + (AKYER_CALF_SAT_M - LEG_RENDER_CLEARANCE_M) * t;
}

export const BUTTOCK_Y_M = BUTTOCK_HEIGHT_MM / 1000;
/** Posterior buttock band (gluteal fold to above the buttock line) where the
 *  gluteal SAT applies; same band as the derived-SAT "gluteal" region. */
export function isGlutealSkin(y: number, skinNz: number): boolean {
  return skinNz < -0.3 && y > CROTCH_Y_M - 0.04 && y < BUTTOCK_Y_M + 0.14;
}

/** Clearance under the skin: sole pads on the plantar surface, gluteal SAT on
 *  the posterior buttock, cited SAT on thigh/calf. */
export function legClearance(y: number, z: number, skinNy: number, seat: LegSideSeat, skinNz = 0): number {
  if (y < SOLE_Y_M && skinNy < -0.6) {
    return z < seat.foot.dst[2] ? NASS_HEEL_PAD_LOADED_M : FOREFOOT_PLANTAR_PAD_WOMEN_M;
  }
  // Burbridge 2007 (female pelvic CT, n=148): gluteal SAT 33.2 mm.
  if (isGlutealSkin(y, skinNz)) return BURBRIDGE_GLUTEAL_SAT_M;
  return legSatTarget(y);
}

export type LegSeatLog = {
  seat: LegPoseSeat;
  /** Verts of leg muscles still outside skin − 1 mm after the seat. */
  outside_after: Record<Side, number>;
  max_push_mm: Record<Side, number>;
  /** Verts still at the skin after the smooth passes, moved individually. */
  snapped: Record<Side, number>;
  /** Iliotibial tract lift over the thigh (iliotibial-seat.ts). */
  /** TFL / tract tops back on the ilium (origin-reattach.ts). */
  origins?: Record<string, { beforeMm: number; afterMm: number }>;
  itb?: Record<string, { maxShiftMm: number; backedOffBands: number; localMaxMm: number; apShiftMm: number; apMinSigma: number }>;
};

/** Side skin index plus a whole-body (no arms, no head) index used to
 *  confirm a far "outside" reading. The nearest-vertex shortcut for deep
 *  points flipped the sign inside the pelvis (gluteus maximus at the
 *  sacrum read 72 mm "outside" and the first pass pushed the gluteals
 *  up to 75 mm); open boundaries left by excluding the other leg
 *  (natal cleft, crotch) can do the same. */
export type LegSkinIndex = SkinSurfaceIndex & { body: SkinSurfaceIndex };

const bodyIndexCache = new WeakMap<MakeHumanSkinData, SkinSurfaceIndex>();
function bodySkinIndex(skin: MakeHumanSkinData): SkinSurfaceIndex {
  let b = bodyIndexCache.get(skin);
  if (!b) {
    const prim = primaryJoints(skin);
    const excl = new Set(["shoulderL", "elbowL", "wristL", "shoulderR", "elbowR", "wristR", "head", "neck"].map(J));
    b = buildSkinSurfaceIndex(skin, (i) => !excl.has(prim[i]!));
    bodyIndexCache.set(skin, b);
  }
  return b;
}

/** Same-side skin: own leg + trunk, never the other leg, the arms or the head. */
export function sideSkinIndex(skin: MakeHumanSkinData, side: Side): LegSkinIndex {
  const prim = primaryJoints(skin);
  const other = legJointSet(side === "L" ? "R" : "L");
  const excl = new Set([...other, ...["shoulderL", "elbowL", "wristL", "shoulderR", "elbowR", "wristR", "head", "neck"].map(J)]);
  return Object.assign(buildSkinSurfaceIndex(skin, (i) => !excl.has(prim[i]!)), { body: bodySkinIndex(skin) });
}

/** Signed distance to the side skin; a reading over 10 mm outside is
 *  re-measured exactly, then against the whole-body skin, and the
 *  smaller one is kept. */
export function legSkinDistance(
  index: LegSkinIndex, x: number, y: number, z: number, maxRing = 3, exactWithin = Infinity,
): SkinHit | null {
  let h = signedSkinDistance(index, x, y, z, maxRing, exactWithin);
  if (!h || h.d <= 0.01) return h;
  // The vertex-normal shortcut (beyond exactWithin) can flip the sign for
  // deep points: re-measure exactly, then against the whole body.
  if (exactWithin !== Infinity) h = signedSkinDistance(index, x, y, z, maxRing) ?? h;
  if (h.d <= 0.01) return h;
  const b = signedSkinDistance(index.body, x, y, z, maxRing);
  return b && b.d < h.d ? b : h;
}

/**
 * Leg muscles restart from packed + pose, then get the smooth SAT /
 * render clearance field. Writes into `out` (other muscles untouched).
 */
export function isLegSeatMuscle(m: MuscleCatalogEntry, side: Side): boolean {
  const mm = LEG_JOINT_RE.exec(m.joint);
  if (mm) return mm[2] === side;
  return m.joint === "pelvis" && m.side === side.toLowerCase() && GLUTEAL_RE.test(m.id);
}

/** Muscle vertex ids of the leg seat (hip/knee/ankle/ball-parented + gluteal) for one side. */
function legMuscleVerts(catalog: MuscleCatalogEntry[], side: Side): number[] {
  const out: number[] = [];
  for (const m of catalog) {
    if (!isLegSeatMuscle(m, side)) continue;
    for (let i = 0; i < m.verts; i++) out.push(m.v0 + i);
  }
  return out;
}

/** Clearance is held off within this distance of a pelvis/femur vertex (attachment). */
export const ATTACH_HOLD_M = 0.002;
/** ...and acts fully beyond this distance. */
export const ATTACH_FREE_M = 0.008;
/** The hold covers the femoral condyles only (≤ this far above mid-patella). */
export const ATTACH_KNEE_BAND_M = 0.08;

export function seatLegMusclesUnderSkin(
  packed: MusclesData,
  out: Float32Array,
  skin: MakeHumanSkinData,
  seat: LegPoseSeat,
  anchors: PointGrid | null = null,
  asis: { L: readonly [number, number, number] | null; R: readonly [number, number, number] | null } | null = null,
  heads: { L: readonly number[]; R: readonly number[] } | null = null,
): LegSeatLog {
  const log: LegSeatLog = { seat, outside_after: { L: 0, R: 0 }, max_push_mm: { L: 0, R: 0 }, snapped: { L: 0, R: 0 } };
  for (const side of ["L", "R"] as const) {
    const s = seat[side];
    const ids = legMuscleVerts(packed.catalog, side);
    const n = ids.length;
    const px = new Float32Array(n), py = new Float32Array(n), pz = new Float32Array(n);
    for (let k = 0; k < n; k++) {
      const o = ids[k]! * 3;
      const r = poseLegPoint(s, packed.positions[o]!, packed.positions[o + 1]!, packed.positions[o + 2]!);
      px[k] = r[0]; py[k] = r[1]; pz[k] = r[2];
    }
    if (anchors) {
      // gluteus maximus: posterior fill to the Burbridge cap (gluteal-fill.ts)
      const sgn = side === "L" ? 1 : -1;
      // Most posterior skin z along +z rays at (x, y): the MH skin is
      // ~25 mm between vertices at the buttock, so a vertex window per
      // 20 mm cell misses the surface; intersect the triangles instead.
      const sp = skin.positions, si = skin.indices;
      const tris: number[] = [];
      for (let t = 0; t < si.length; t += 3) {
        const a = si[t]! * 3, b = si[t + 1]! * 3, c = si[t + 2]! * 3;
        const ymax = Math.max(sp[a + 1]!, sp[b + 1]!, sp[c + 1]!), ymin = Math.min(sp[a + 1]!, sp[b + 1]!, sp[c + 1]!);
        if (ymax < 0.6 || ymin > 1.05) continue;
        if (Math.max(sp[a + 2]!, sp[b + 2]!, sp[c + 2]!) > 0) continue;
        if (Math.max(sp[a]! * sgn, sp[b]! * sgn, sp[c]! * sgn) < 0) continue;
        tris.push(a, b, c);
      }
      const rayBack = (x: number, y: number): number | null => {
        let z = Infinity;
        for (let t = 0; t < tris.length; t += 3) {
          const a = tris[t]!, b = tris[t + 1]!, c = tris[t + 2]!;
          const x1 = sp[a]!, y1 = sp[a + 1]!, x2 = sp[b]!, y2 = sp[b + 1]!, x3 = sp[c]!, y3 = sp[c + 1]!;
          const den = (y2 - y3) * (x1 - x3) + (x3 - x2) * (y1 - y3);
          if (Math.abs(den) < 1e-12) continue;
          const l1 = ((y2 - y3) * (x - x3) + (x3 - x2) * (y - y3)) / den;
          const l2 = ((y3 - y1) * (x - x3) + (x1 - x3) * (y - y3)) / den;
          const l3 = 1 - l1 - l2;
          if (l1 < 0 || l2 < 0 || l3 < 0) continue;
          const zz = l1 * sp[a + 2]! + l2 * sp[b + 2]! + l3 * sp[c + 2]!;
          if (zz < z) z = zz;
        }
        return Number.isFinite(z) ? z : null;
      };
      const skinBack = (y: number, xLo: number, xHi: number) => {
        let z = Infinity;
        for (const f of [0.1, 0.5, 0.9]) {
          const x = xLo + (xHi - xLo) * f;
          if (x * sgn < 0.005) continue;
          const r = rayBack(x, y);
          if (r != null && r < z) z = r;
        }
        return Number.isFinite(z) ? z : null;
      };
      let k0 = 0;
      for (const m of packed.catalog) {
        if (!isLegSeatMuscle(m, side)) continue;
        if (/^sartorius_[lr]$/.test(m.id) && asis?.[side]) {
          const verts: number[] = [];
          for (let i = 0; i < m.verts; i++) verts.push(k0 + i);
          reachSartoriusOrigin(px, py, pz, verts, asis[side]!);
        }
        if (/^gluteus_maximus_[lr]$/.test(m.id)) {
          const verts: number[] = [];
          for (let i = 0; i < m.verts; i++) verts.push(k0 + i);
          fillGlutealPole(px, py, pz, verts, skinBack, BURBRIDGE_GLUTEAL_SAT_M, anchors);
        }
        k0 += m.verts;
      }
    }
    const index = sideSkinIndex(skin, side);
    // Attachment hold at the knee: verts already on the femoral condyles
    // (gastrocnemius / plantaris origins, Gray's 42e) keep their bone
    // contact against the push their neighbours spread (a vert's own
    // skin need is always met); the cone fades in over
    // ATTACH_HOLD_M..ATTACH_FREE_M from the bone. The pelvis is left to
    // the cone (iliac crest under thin skin would otherwise snap).
    const hold = new Float32Array(n).fill(1);
    if (anchors) {
      for (let k = 0; k < n; k++) {
        if (py[k]! > KNEE_Y_M + ATTACH_KNEE_BAND_M) continue;
        const d = anchors.nearest(px[k]!, py[k]!, pz[k]!, ATTACH_FREE_M + 0.005);
        const t = Math.min(1, Math.max(0, (d - ATTACH_HOLD_M) / (ATTACH_FREE_M - ATTACH_HOLD_M)));
        hold[k] = t * t * (3 - 2 * t);
      }
    }
    const need = new Float32Array(n);
    const nx = new Float32Array(n), ny = new Float32Array(n), nz = new Float32Array(n);
    // A few passes: a push along one skin normal can land a thin toe /
    // tendon vert against another face; each pass re-measures.
    // Only verts within reach of the skin are re-measured after pass 0.
    const active = new Uint8Array(n).fill(1);
    const moved = new Uint8Array(n).fill(1);
    for (let pass = 0; pass < LEG_CLEARANCE_PASSES; pass++) {
      need.fill(0);
      let any = false;
      for (let k = 0; k < n; k++) {
        if (!active[k] || !moved[k]) continue;
        const h = legSkinDistance(index, px[k]!, py[k]!, pz[k]!, 3, EXACT_WITHIN_M);
        if (!h) { nx[k] = ny[k] = nz[k] = 0; continue; }
        nx[k] = h.nx; ny[k] = h.ny; nz[k] = h.nz;
        need[k] = Math.max(0, h.d + legClearance(py[k]!, pz[k]!, h.ny, s, h.nz));
        if (need[k]! > 2e-4) any = true;
        if (pass === 0 && h.d < -ACTIVE_DEPTH_M) active[k] = 0;
      }
      if (!any) break;
      const push = coneDilate(px, py, pz, need, LEG_CLEARANCE_SLOPE);
      for (let k = 0; k < n; k++) {
        const p = Math.max(need[k]!, push[k]! * hold[k]!);
        moved[k] = p > 0 ? 1 : 0;
        if (p * 1000 > log.max_push_mm[side]) log.max_push_mm[side] = p * 1000;
        px[k] = px[k]! - nx[k]! * p;
        py[k] = py[k]! - ny[k]! * p;
        pz[k] = pz[k]! - nz[k]! * p;
      }
    }
    // gluteus maximus / medius back to their official lateral reach over
    // the trochanter (gluteal-reattach.ts restoreLateralReach)
    if (heads) {
      const sgn = side === "L" ? 1 : -1;
      let k1 = 0;
      for (const m of packed.catalog) {
        if (!isLegSeatMuscle(m, side)) continue;
        if (m.stem === "gluteus_maximus" || m.stem === "gluteus_medius") {
          const verts: number[] = [];
          for (let i = 0; i < m.verts; i++) verts.push(k1 + i);
          const x0 = verts.map((k) => px[k]!);
          restoreLateralReach(px, py, verts, m.stem, sgn, heads[side]);
          // where the skin is closer than its clearance, take back only as
          // much of the shift as needed (bisection on the shift fraction)
          verts.forEach((k, j) => {
            const dx = px[k]! - x0[j]!;
            if (Math.abs(dx) < 1e-5) return;
            const ok = (f: number) => {
              const h = legSkinDistance(index, x0[j]! + dx * f, py[k]!, pz[k]!, 3, EXACT_WITHIN_M);
              return !h || h.d + legClearance(py[k]!, pz[k]!, h.ny, s, h.nz) <= 0;
            };
            if (ok(1)) return;
            let lo = 0, hi = 1;
            for (let it = 0; it < 6; it++) { const mid = (lo + hi) / 2; if (ok(mid)) lo = mid; else hi = mid; }
            px[k] = x0[j]! + dx * lo;
          });
        }
        k1 += m.verts;
      }
    }
    // Last resort for the few thin toe / tendon tips the smooth passes
    // leave at the skin: move just those verts to the render clearance.
    for (let k = 0; k < n; k++) {
      if (!active[k]) continue;
      const h = legSkinDistance(index, px[k]!, py[k]!, pz[k]!, 3);
      if (!h || h.d <= -0.001) continue;
      const p = h.d + LEG_RENDER_CLEARANCE_M;
      px[k] = px[k]! - h.nx * p; py[k] = py[k]! - h.ny * p; pz[k] = pz[k]! - h.nz * p;
      log.snapped[side] += 1;
    }
    for (let k = 0; k < n; k++) {
      const o = ids[k]! * 3;
      out[o] = px[k]!; out[o + 1] = py[k]!; out[o + 2] = pz[k]!;
    }
    for (let k = 0; k < n; k++) {
      if (!active[k]) continue;
      const o = ids[k]! * 3;
      const h = legSkinDistance(index, out[o]!, out[o + 1]!, out[o + 2]!, 3);
      if (h && h.d > -0.001) log.outside_after[side] += 1;
    }
  }
  return log;
}

/**
 * Max-plus (cone) dilation: push_i = max_j (need_j − slope·|p_i − p_j|).
 * Keeps every required push at its peak and lets neighbours follow
 * with a bounded slope, so the official surface moves as a smooth
 * patch instead of a per-vertex snap.
 */
export function coneDilate(
  px: Float32Array, py: Float32Array, pz: Float32Array,
  need: Float32Array, slope: number, cell = 0.01,
): Float32Array {
  const n = need.length;
  const outv = new Float32Array(n);
  type C = { x: number; y: number; z: number; v: number };
  const key = (ix: number, iy: number, iz: number) => ((ix + 512) * 1024 + (iy + 512)) * 1024 + (iz + 512);
  // 1) one source per fine cell (its largest need)
  const cells = new Map<number, C>();
  for (let k = 0; k < n; k++) {
    const v = need[k]!;
    if (v <= 0) continue;
    const kk = key(Math.floor(px[k]! / cell), Math.floor(py[k]! / cell), Math.floor(pz[k]! / cell));
    const c = cells.get(kk);
    if (!c || v > c.v) cells.set(kk, { x: px[k]!, y: py[k]!, z: pz[k]!, v });
  }
  if (!cells.size) return outv;
  // 2) splat each source into the coarse cells its cone reaches
  const coarse = 0.02;
  const grid = new Map<number, C[]>();
  for (const c of cells.values()) {
    const r = c.v / slope;
    const x0 = Math.floor((c.x - r) / coarse), x1 = Math.floor((c.x + r) / coarse);
    const y0 = Math.floor((c.y - r) / coarse), y1 = Math.floor((c.y + r) / coarse);
    const z0 = Math.floor((c.z - r) / coarse), z1 = Math.floor((c.z + r) / coarse);
    for (let ix = x0; ix <= x1; ix++) for (let iy = y0; iy <= y1; iy++) for (let iz = z0; iz <= z1; iz++) {
      const kk = key(ix, iy, iz);
      let l = grid.get(kk);
      if (!l) grid.set(kk, (l = []));
      l.push(c);
    }
  }
  // 3) query
  for (let k = 0; k < n; k++) {
    const x = px[k]!, y = py[k]!, z = pz[k]!;
    const l = grid.get(key(Math.floor(x / coarse), Math.floor(y / coarse), Math.floor(z / coarse)));
    let best = need[k]! > 0 ? need[k]! : 0;
    if (l) {
      for (const c of l) {
        if (c.v <= best) continue;
        const v = c.v - slope * Math.hypot(x - c.x, y - c.y, z - c.z);
        if (v > best) best = v;
      }
    }
    outv[k] = best;
  }
  return outv;
}
