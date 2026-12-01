/**
 * Display-time seat of the official BodyParts3D (TARO) arm chain into the
 * MakeHuman (CC0) arm skin.
 *
 * The packed TARO arm hangs on the de Leva rig: humeral head 1.227 m,
 * elbow 0.983 m, wrist 0.732 m. The MH female skin (fitted to ANSUR II)
 * bends at its own elbow and wrist about 9–11 cm higher (shots 355–367:
 * fore-arm bones and muscles bleed out of the skin, the hand had to be
 * dragged up 10 cm by hand-pose-seat with a tearing taper). Its skin
 * weight rings give the MH joint centres directly (elbow ≈ 1.070 m,
 * wrist ≈ 0.843 m). ANSUR II women (n = 1986, Gordon et al. 2014) give
 * acromial height 1335.1 mm, acromion–radiale 311.2 mm, radiale–stylion
 * 241.3 mm, wrist height 794.2 mm, hand length 181.1 mm, palm length
 * 108.7 mm; the MH arm is shorter than that, the TARO arm is attached
 * lower than both.
 *
 * This pass does not reshape official topology. Each arm segment is a
 * rigid transform:
 *   L  shoulder girdle lift (scapula, humeral head) so the elbow height
 *      matches the MH elbow ring;
 *   U  rotation about the lifted humeral-head centre that puts the TARO
 *      elbow centre on the MH elbow ring centre;
 *   F  rotation about the elbow that points the TARO forearm at the MH
 *      wrist ring, with the radius–ulna axis scaled to ANSUR II
 *      radiale–stylion length (241.3 mm / official 254 mm);
 *   H  rotation about the wrist that best seats carpals + metacarpals in
 *      the MH hand (searched against the skin signed distance).
 * Muscles that span joints blend between neighbouring segment transforms
 * over short bands at the shoulder, elbow and wrist (the same kind of
 * display-time blend already used at the knee and the cervical spine).
 * At the shoulder, arm muscles take the full chain up to the packed
 * humeral-head top and fade to zero at the MH shoulder-skin top
 * (capWeight), so the deltoid cap rides on the lifted head; clavicle
 * vertices stay (clavicleAnchor). Trunk/neck muscles stay put except the
 * humeral insertion ends of pectoralis major and latissimus dorsi.
 * The hand transform H is rigid (no forearm scale leaks into the hand).
 * No volume is added.
 */
import type { MakeHumanSkinData } from "./mh-skin.ts";
import type { SkeletonData } from "./bp3d-bones.ts";
import type { MusclesData } from "./bp3d-muscles.ts";
import type { OrgansData } from "./hra-organs.ts";
import { SKIN_BONES, type SkinBoneName } from "./body-skin.ts";
import { makeMeshSdf } from "./mesh-sdf.ts";

/** ANSUR II women (Gordon et al. 2014, n = 1986), radiale–stylion length. */
export const ANSUR_RADIALE_STYLION_M = 0.2413;
/** ANSUR II women, palm length (used only to pick the MH palm region). */
export const ANSUR_PALM_LENGTH_M = 0.1087;

export type V3 = [number, number, number];
/** Affine map p' = m·p + t, m row-major 3×3. */
export type Affine = { m: number[]; t: V3 };

export type ArmSideSeat = {
  side: "L" | "R";
  L: Affine;
  U: Affine;
  F: Affine;
  H: Affine;
  /** Raw (packed) landmark heights used for blend bands. */
  yShoulder: number;
  yElbow: number;
  yWrist: number;
  shoulderRaw: V3;
  elbowRaw: V3;
  wristRaw: V3;
  elbowTarget: V3;
  wristTarget: V3;
  foreScale: number;
  handCost: { before: number; after: number; twistDeg: number };
  /**
   * Pronation share of H: twist (radians) about the seated forearm axis
   * through the seated wrist. Soft tissue of the forearm takes it
   * progressively from elbow (0) to wrist (full), as pronation does, so
   * tendons crossing the wrist are not wrung in a 15 mm band.
   */
  pronation: { axis: V3; origin: V3; angle: number };
  /** Max signed distance (m) of the humeral head to the MH arm skin, before/after the head fit. */
  headFit: { before: number; after: number; angleDeg: number };
  /** Packed top of the humeral head and MH shoulder-skin top (cap map). */
  headTopRaw: number;
  shoulderSkinTop: number;
  /** Packed clavicle and humerus points (xyz triples, subsampled). */
  claviclePts: number[];
  humerusPts: number[];
};

export type ArmChainSeat = {
  left: ArmSideSeat;
  right: ArmSideSeat;
};

const ID: Affine = { m: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [0, 0, 0] };

export function applyAffine(a: Affine, x: number, y: number, z: number): V3 {
  const m = a.m;
  return [
    m[0]! * x + m[1]! * y + m[2]! * z + a.t[0],
    m[3]! * x + m[4]! * y + m[5]! * z + a.t[1],
    m[6]! * x + m[7]! * y + m[8]! * z + a.t[2],
  ];
}

function mul3(a: number[], b: number[]): number[] {
  const o = new Array(9).fill(0);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
    let s = 0;
    for (let k = 0; k < 3; k++) s += a[i * 3 + k]! * b[k * 3 + j]!;
    o[i * 3 + j] = s;
  }
  return o;
}

/** a ∘ b (apply b first). */
export function compose(a: Affine, b: Affine): Affine {
  const m = mul3(a.m, b.m);
  const t = applyAffine({ m: a.m, t: [0, 0, 0] }, b.t[0], b.t[1], b.t[2]);
  return { m, t: [t[0] + a.t[0], t[1] + a.t[1], t[2] + a.t[2]] };
}

function translate(v: V3): Affine {
  return { m: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [v[0], v[1], v[2]] };
}

/** Linear map m about pivot c: p' = c + m(p - c). */
function about(m: number[], c: V3): Affine {
  const mc = applyAffine({ m, t: [0, 0, 0] }, c[0], c[1], c[2]);
  return { m, t: [c[0] - mc[0], c[1] - mc[1], c[2] - mc[2]] };
}

function norm(v: V3): V3 {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}
function sub(a: V3, b: V3): V3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}
function cross(a: V3, b: V3): V3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
function dot(a: V3, b: V3) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

/** Rodrigues rotation matrix about unit axis k by angle th. */
export function axisAngle(k: V3, th: number): number[] {
  const [x, y, z] = norm(k);
  const c = Math.cos(th), s = Math.sin(th), C = 1 - c;
  return [
    c + x * x * C, x * y * C - z * s, x * z * C + y * s,
    y * x * C + z * s, c + y * y * C, y * z * C - x * s,
    z * x * C - y * s, z * y * C + x * s, c + z * z * C,
  ];
}

/** Minimal rotation taking direction a to direction b. */
export function alignRotation(a: V3, b: V3): number[] {
  const u = norm(a), v = norm(b);
  const c = Math.max(-1, Math.min(1, dot(u, v)));
  const ax = cross(u, v);
  if (Math.hypot(ax[0], ax[1], ax[2]) < 1e-9) return ID.m.slice();
  return axisAngle(ax, Math.acos(c));
}

/** Uniform scale s along unit axis a (through the origin), identity across it. */
function axialScale(a: V3, s: number): number[] {
  const [x, y, z] = norm(a);
  const k = s - 1;
  return [
    1 + k * x * x, k * x * y, k * x * z,
    k * y * x, 1 + k * y * y, k * y * z,
    k * z * x, k * z * y, 1 + k * z * z,
  ];
}

function skinWeightOf(skin: MakeHumanSkinData, i: number, joint: SkinBoneName): number {
  const j = SKIN_BONES.indexOf(joint);
  let s = 0;
  for (let k = 0; k < 4; k++) if (skin.skinIndex[i * 4 + k] === j) s += skin.skinWeight[i * 4 + k]!;
  return s;
}

/** Centroid of the MH skin ring where two joints share the weight about equally. */
export function mhJointRing(skin: MakeHumanSkinData, a: SkinBoneName, b: SkinBoneName): V3 | null {
  let x = 0, y = 0, z = 0, n = 0;
  for (let i = 0; i < skin.positions.length / 3; i++) {
    const wa = skinWeightOf(skin, i, a), wb = skinWeightOf(skin, i, b);
    if (wa + wb < 0.6 || Math.abs(wa - wb) > 0.25) continue;
    x += skin.positions[i * 3]!;
    y += skin.positions[i * 3 + 1]!;
    z += skin.positions[i * 3 + 2]!;
    n++;
  }
  return n >= 6 ? [x / n, y / n, z / n] : null;
}

function primaryJoint(skin: MakeHumanSkinData, i: number): SkinBoneName {
  let best = 0, w = -1;
  for (let k = 0; k < 4; k++) {
    const wk = skin.skinWeight[i * 4 + k]!;
    if (wk > w) { w = wk; best = k; }
  }
  return SKIN_BONES[skin.skinIndex[i * 4 + best]!]!;
}

/** SDF over one arm's skin (shoulder/elbow/wrist-primary triangles). The
 *  whole-body skin is ambiguous where the hanging arm meets the waist. */
export function armSkinSdf(skin: MakeHumanSkinData, side: "L" | "R") {
  const sh = `shoulder${side}`, el = `elbow${side}`, wr = `wrist${side}`;
  return makeMeshSdf(skin.positions, skin.indices, skin.normals, 0.01, (t: number) => {
    for (let k = 0; k < 3; k++) {
      const j = primaryJoint(skin, skin.indices[t * 3 + k]!);
      if (j === sh || j === el || j === wr) return true;
    }
    return false;
  });
}

type BonePts = { pts: number[]; n: number };
function bonePts(bones: SkeletonData, pred: (english: string, joint: SkinBoneName) => boolean, step = 1): BonePts {
  const pts: number[] = [];
  for (const b of bones.catalog) {
    if (!pred(b.english, b.joint)) continue;
    for (let i = 0; i < b.verts; i += step) {
      const s = (b.v0 + i) * 3;
      pts.push(bones.positions[s]!, bones.positions[s + 1]!, bones.positions[s + 2]!);
    }
  }
  return { pts, n: pts.length / 3 };
}

function centroidWhere(p: BonePts, f: (x: number, y: number, z: number) => boolean): V3 {
  let x = 0, y = 0, z = 0, n = 0;
  for (let i = 0; i < p.n; i++) {
    const a = p.pts[i * 3]!, b = p.pts[i * 3 + 1]!, c = p.pts[i * 3 + 2]!;
    if (!f(a, b, c)) continue;
    x += a; y += b; z += c; n++;
  }
  return n ? [x / n, y / n, z / n] : [NaN, NaN, NaN];
}

function yRange(p: BonePts): [number, number] {
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < p.n; i++) {
    const y = p.pts[i * 3 + 1]!;
    if (y < lo) lo = y;
    if (y > hi) hi = y;
  }
  return [lo, hi];
}

const sideName = (side: "L" | "R") => (side === "L" ? "left" : "right");

export function isHumerus(english: string, side: "L" | "R") {
  return english === `${sideName(side)} humerus`;
}
export function isScapula(english: string, side: "L" | "R") {
  return english === `${sideName(side)} scapula`;
}
export function applyAffineSeat(a: Affine, p: V3 | readonly number[]): V3 {
  return applyAffine(a, p[0]!, p[1]!, p[2]!);
}

/** Geometry tolerance (not tissue): humeral head kept this far under the MH skin. */
export const HEAD_SKIN_CLEARANCE_M = 0.002;
const HEAD_FIT_MAX_DEG = 8;
const HEAD_BAND_M = 0.03;

export function isClavicle(english: string, side: "L" | "R") {
  return english === `${sideName(side)} clavicle`;
}

function sideSeat(
  skin: MakeHumanSkinData,
  bones: SkeletonData,
  side: "L" | "R",
  twistRangeDeg: [number, number] = [-90, 90],
): ArmSideSeat {
  const sh = `shoulder${side}` as SkinBoneName;
  const el = `elbow${side}` as SkinBoneName;
  const wr = `wrist${side}` as SkinBoneName;
  const hum = bonePts(bones, (e) => isHumerus(e, side));
  const ru = bonePts(bones, (_e, j) => j === el);
  const hand = bonePts(bones, (e, j) => j === wr && /carpal|capitate|hamate|lunate|pisiform|scaphoid|trapezi|triquetral|metacarpal/.test(e));
  const [hy0, hy1] = yRange(hum);
  const clav = bonePts(bones, (e) => isClavicle(e, side), 2);
  const humSub = bonePts(bones, (e) => isHumerus(e, side), 3);
  let skinTop = -Infinity;
  for (let i = 0; i < skin.positions.length / 3; i++) {
    if (primaryJoint(skin, i) !== sh) continue;
    skinTop = Math.max(skinTop, skin.positions[i * 3 + 1]!);
  }
  const [ry0, ry1] = yRange(ru);
  const S = centroidWhere(hum, (_x, y) => y > hy1 - 0.03);
  const E = centroidWhere(hum, (_x, y) => y < hy0 + 0.025);
  const W = centroidWhere(ru, (_x, y) => y < ry0 + 0.015);
  const Em = mhJointRing(skin, sh, el);
  const Wm = mhJointRing(skin, el, wr);
  const fallback: ArmSideSeat = {
    side, L: ID, U: ID, F: ID, H: ID,
    yShoulder: S[1], yElbow: E[1], yWrist: W[1],
    shoulderRaw: S, elbowRaw: E, wristRaw: W, elbowTarget: E, wristTarget: W,
    foreScale: 1, handCost: { before: 0, after: 0, twistDeg: 0 },
    pronation: { axis: [0, -1, 0], origin: W, angle: 0 },
    headFit: { before: 0, after: 0, angleDeg: 0 },
    headTopRaw: hy1, shoulderSkinTop: skinTop, claviclePts: clav.pts, humerusPts: humSub.pts,
  };
  if (!Em || !Wm || !hum.n || !ru.n) return fallback;

  const armTris = (t: number) => {
    for (let k = 0; k < 3; k++) {
      const j = primaryJoint(skin, skin.indices[t * 3 + k]!);
      if (j === sh || j === el || j === wr) return true;
    }
    return false;
  };
  const sdf = makeMeshSdf(skin.positions, skin.indices, skin.normals, 0.01, armTris);
  // L: lift so the TARO elbow height matches the MH elbow ring.
  const lift: V3 = [0, Em[1] - E[1], 0];
  const L0 = translate(lift);
  const S1: V3 = [S[0] + lift[0], S[1] + lift[1], S[2] + lift[2]];
  const E1: V3 = [E[0] + lift[0], E[1] + lift[1], E[2] + lift[2]];
  // U: rotate the humerus about the lifted head onto the MH elbow ring.
  const R1 = alignRotation(sub(E1, S1), sub(Em, S1));
  const U0 = compose(about(R1, S1), L0);
  const E2 = applyAffine(U0, E[0], E[1], E[2]);
  // Head fit: the smallest rotation of the humerus about the seated elbow
  // that keeps the humeral head HEAD_SKIN_CLEARANCE_M under the MH
  // shoulder skin (the lifted head poked 6–7 mm through it laterally).
  // The elbow does not move; L becomes the translation that carries the
  // head centre (and with it scapula and shoulder muscles) the same way.
  const head: number[] = [];
  for (let i = 0; i < hum.pts.length; i += 3) {
    if (hum.pts[i + 1]! > hy1 - HEAD_BAND_M) head.push(hum.pts[i]!, hum.pts[i + 1]!, hum.pts[i + 2]!);
  }
  const shaft: number[] = [];
  for (let i = 0; i < hum.pts.length; i += 3) {
    const y = hum.pts[i + 1]!;
    if (y <= hy1 - HEAD_BAND_M && y > hy0 + 0.05) shaft.push(hum.pts[i]!, y, hum.pts[i + 2]!);
  }
  const maxSdf = (A: Affine, pts: number[]) => {
    let m = -Infinity;
    for (let i = 0; i < pts.length; i += 3) {
      const q = applyAffine(A, pts[i]!, pts[i + 1]!, pts[i + 2]!);
      const d = sdf(q[0], q[1], q[2]).d;
      if (Number.isFinite(d)) m = Math.max(m, d);
    }
    return m;
  };
  const headMax = (A: Affine) => maxSdf(A, head);
  // The shaft may not poke out more than it did before the head fit.
  const shaftLimit = Math.max(maxSdf(U0, shaft), -HEAD_SKIN_CLEARANCE_M);
  const deg = Math.PI / 180;
  let U = U0, headFit = { before: headMax(U0), after: headMax(U0), angleDeg: 0 };
  if (headFit.before > -HEAD_SKIN_CLEARANCE_M) {
    let best = { score: Infinity, A: U0, d: headFit.before, ang: 0 };
    for (let a = -HEAD_FIT_MAX_DEG; a <= HEAD_FIT_MAX_DEG + 1e-9; a += 0.5) {
      for (let b = -HEAD_FIT_MAX_DEG; b <= HEAD_FIT_MAX_DEG + 1e-9; b += 0.5) {
        const ang = Math.hypot(a, b);
        if (ang > HEAD_FIT_MAX_DEG + 1e-9) continue;
        const R = mul3(axisAngle([1, 0, 0], b * deg), axisAngle([0, 0, 1], a * deg));
        const A = compose(about(R, E2), U0);
        const d = headMax(A);
        const ds = maxSdf(A, shaft);
        // Feasible fits are ranked by angle; otherwise by the residual poke.
        const score = ds > shaftLimit + 1e-4 ? Infinity : d <= -HEAD_SKIN_CLEARANCE_M ? ang : 1000 + d * 1000;
        if (score < best.score) best = { score, A, d, ang };
      }
    }
    U = best.A;
    headFit = { before: headFit.before, after: best.d, angleDeg: best.ang };
  }
  const Sh = applyAffine(U, S[0], S[1], S[2]);
  const L = translate(sub(Sh, S));
  const W2 = applyAffine(U, W[0], W[1], W[2]);
  // F: scale the forearm to ANSUR radiale–stylion, rotate onto the MH wrist ring.
  const radLen = ry1 - ry0;
  const foreScale = radLen > 0.15 ? ANSUR_RADIALE_STYLION_M / radLen : 1;
  const foreAxis = sub(W2, E2);
  const Sc = about(axialScale(foreAxis, foreScale), E2);
  const W3 = applyAffine(Sc, W2[0], W2[1], W2[2]);
  const R2 = alignRotation(sub(W3, E2), sub(Wm, E2));
  const F = compose(about(R2, E2), compose(Sc, U));
  const W4 = applyAffine(F, W[0], W[1], W[2]);

  // H: rotate the hand about the wrist to best seat carpals + metacarpals.
  // MH palm: wrist-primary skin within ANSUR palm length of the wrist ring.
  let px = 0, py = 0, pz = 0, pn = 0;
  for (let i = 0; i < skin.positions.length / 3; i++) {
    if (primaryJoint(skin, i) !== wr) continue;
    const x = skin.positions[i * 3]!, y = skin.positions[i * 3 + 1]!, z = skin.positions[i * 3 + 2]!;
    if (Math.hypot(x - Wm[0], y - Wm[1], z - Wm[2]) > ANSUR_PALM_LENGTH_M * 0.8) continue;
    px += x; py += y; pz += z; pn++;
  }
  const palmM: V3 = pn ? [px / pn, py / pn, pz / pn] : [Wm[0], Wm[1] - 0.05, Wm[2]];
  // Rigid pre-pose of the hand (forearm rotations only, wrist on W4).
  const R21 = mul3(R2, R1);
  const R21W = [R21[0]! * W[0] + R21[1]! * W[1] + R21[2]! * W[2], R21[3]! * W[0] + R21[4]! * W[1] + R21[5]! * W[2], R21[6]! * W[0] + R21[7]! * W[1] + R21[8]! * W[2]];
  const H0: Affine = { m: R21, t: [W4[0] - R21W[0]!, W4[1] - R21W[1]!, W4[2] - R21W[2]!] };
  const handF: number[] = [];
  for (let i = 0; i < hand.n; i += 2) {
    const q = applyAffine(H0, hand.pts[i * 3]!, hand.pts[i * 3 + 1]!, hand.pts[i * 3 + 2]!);
    handF.push(q[0], q[1], q[2]);
  }
  let cx = 0, cy = 0, cz = 0;
  for (let i = 0; i < handF.length; i += 3) { cx += handF[i]!; cy += handF[i + 1]!; cz += handF[i + 2]!; }
  const nH = handF.length / 3 || 1;
  const palmT: V3 = [cx / nH, cy / nH, cz / nH];
  const R3a = alignRotation(sub(palmT, W4), sub(palmM, W4));
  const axisM = norm(sub(palmM, W4));
  const CLEAR = 0.002;
  const cost = (m: number[]) => {
    const A = about(m, W4);
    let c = 0;
    for (let i = 0; i < handF.length; i += 3) {
      const q = applyAffine(A, handF[i]!, handF[i + 1]!, handF[i + 2]!);
      const r = sdf(q[0], q[1], q[2]).d + CLEAR;
      if (r > 0) c += r * r;
    }
    return c;
  };
  const before = cost(ID.m);
  let best = { c: cost(R3a), m: R3a, tw: 0 };
  const perp1 = norm(cross(axisM, [0, 0, 1]));
  const perp2 = norm(cross(axisM, perp1));
  const tryM = (tw: number, a1: number, a2: number) => {
    const m = mul3(axisAngle(perp2, a2), mul3(axisAngle(perp1, a1), mul3(axisAngle(axisM, tw), R3a)));
    const c = cost(m);
    if (c < best.c) best = { c, m, tw };
  };
  for (let tw = twistRangeDeg[0]; tw <= twistRangeDeg[1] + 1e-9; tw += 10) tryM(tw * deg, 0, 0);
  const tw0 = best.tw;
  for (let tw = tw0 - 8 * deg; tw <= tw0 + 8 * deg + 1e-9; tw += 4 * deg) {
    for (let a1 = -12; a1 <= 12; a1 += 6) for (let a2 = -12; a2 <= 12; a2 += 6) tryM(tw, a1 * deg, a2 * deg);
  }
  // Rigid hand: rotation R3·R2·R1 about the wrist, wrist sent to W4. F's
  // axial forearm scale must not squash the official hand bones.
  const H = compose(about(best.m, W4), H0);
  return {
    side, L, U, F, H,
    yShoulder: S[1], yElbow: E[1], yWrist: W[1],
    shoulderRaw: S, elbowRaw: E, wristRaw: W, elbowTarget: Em, wristTarget: Wm,
    foreScale,
    handCost: { before, after: best.c, twistDeg: best.tw / deg },
    pronation: { axis: norm(sub(W4, E2)), origin: W4, angle: twistAbout(best.m, norm(sub(W4, E2))) },
    headFit,
    headTopRaw: hy1, shoulderSkinTop: skinTop, claviclePts: clav.pts, humerusPts: humSub.pts,
  };
}

/** Swing–twist split: twist angle (radians) of rotation m about unit axis a. */
export function twistAbout(m: number[], a: V3): number {
  const tr = m[0]! + m[4]! + m[8]!;
  const w = Math.sqrt(Math.max(0, 1 + tr)) / 2;
  if (w < 1e-6) return Math.PI;
  const q: V3 = [(m[7]! - m[5]!) / (4 * w), (m[2]! - m[6]!) / (4 * w), (m[3]! - m[1]!) / (4 * w)];
  return 2 * Math.atan2(dot(q, a), w);
}

/** F plus the pronation share for a packed forearm point at height y. */
function forearmPoint(seat: ArmSideSeat, x: number, y: number, z: number): V3 {
  const q = applyAffine(seat.F, x, y, z);
  const pr = seat.pronation;
  if (!pr.angle) return q;
  const span = seat.yElbow - seat.yWrist;
  const t = span > 0 ? Math.max(0, Math.min(1, (seat.yElbow - y) / span)) : 1;
  if (t <= 0) return q;
  return applyAffine(about(axisAngle(pr.axis, pr.angle * t), pr.origin), q[0], q[1], q[2]);
}

function smooth01(t: number) {
  const u = Math.max(0, Math.min(1, t));
  return u * u * (3 - 2 * u);
}

/** Blend bands (metres of packed Y). */
export const SHOULDER_BAND_M = 0.08;
export const ELBOW_BAND_M = 0.03;
export const WRIST_BAND_M = 0.015;

/** Segment weights for a packed point at height y (sum to 1). */
export function segmentWeights(seat: ArmSideSeat, y: number): { L: number; U: number; F: number; H: number } {
  const wU = smooth01((seat.yShoulder - y) / SHOULDER_BAND_M);
  const wF = smooth01((seat.yElbow + ELBOW_BAND_M - y) / (2 * ELBOW_BAND_M));
  const wH = smooth01((seat.yWrist + WRIST_BAND_M - y) / (2 * WRIST_BAND_M));
  const upper = 1 - wF;
  const lower = wF;
  return { L: upper * (1 - wU), U: upper * wU, F: lower * (1 - wH), H: lower * wH };
}

export function blendedPoint(seat: ArmSideSeat, x: number, y: number, z: number): V3 {
  const w = segmentWeights(seat, y);
  const o: V3 = [0, 0, 0];
  for (const [k, a] of [["L", seat.L], ["U", seat.U], ["F", seat.F], ["H", seat.H]] as const) {
    const wk = w[k];
    if (wk <= 0) continue;
    const q = k === "F" ? forearmPoint(seat, x, y, z) : applyAffine(a, x, y, z);
    o[0] += wk * q[0]; o[1] += wk * q[1]; o[2] += wk * q[2];
  }
  return o;
}

/** Hand twist window (degrees) searched around the mirrored other side. */
const MIRROR_TWIST_WINDOW_DEG = 20;

export function computeArmChainSeat(skin: MakeHumanSkinData, bones: SkeletonData): ArmChainSeat {
  // The MH body and the TARO skeleton are near-symmetric, so the hand
  // twists should mirror. Search each side freely, then re-search the
  // other side near the mirror and keep the pair with the lower sum.
  const l0 = sideSeat(skin, bones, "L");
  const r0 = sideSeat(skin, bones, "R");
  let left = l0, right = r0;
  if (Math.abs(l0.handCost.twistDeg + r0.handCost.twistDeg) > MIRROR_TWIST_WINDOW_DEG) {
    const win = (tw: number): [number, number] => [-tw - MIRROR_TWIST_WINDOW_DEG, -tw + MIRROR_TWIST_WINDOW_DEG];
    const rM = sideSeat(skin, bones, "R", win(Math.round(l0.handCost.twistDeg / 10) * 10));
    const lM = sideSeat(skin, bones, "L", win(Math.round(r0.handCost.twistDeg / 10) * 10));
    [left, right] = l0.handCost.after + rM.handCost.after <= lM.handCost.after + r0.handCost.after ? [l0, rM] : [lM, r0];
  }
  return { left, right };
}

function sideOf(joint: SkinBoneName): "L" | "R" | null {
  if (joint === "shoulderL" || joint === "elbowL" || joint === "wristL") return "L";
  if (joint === "shoulderR" || joint === "elbowR" || joint === "wristR") return "R";
  return null;
}

export function applyArmChainSeatToSkeleton(data: SkeletonData, seat: ArmChainSeat): SkeletonData {
  const src = data.positions;
  const dest = new Float32Array(src);
  for (const b of data.catalog) {
    let side: "L" | "R" | null = sideOf(b.joint);
    let seg: "L" | "U" | "F" | "H" | null = null;
    if (isScapula(b.english, "L")) { side = "L"; seg = "L"; }
    else if (isScapula(b.english, "R")) { side = "R"; seg = "L"; }
    else if (side && /humerus/.test(b.english)) seg = "U";
    else if (side && b.joint.startsWith("elbow")) seg = "F";
    else if (side && b.joint.startsWith("wrist")) seg = "H";
    else if (side) seg = "U";
    if (!side || !seg) continue;
    const s = side === "L" ? seat.left : seat.right;
    const a = s[seg];
    for (let i = 0; i < b.verts; i++) {
      const o = (b.v0 + i) * 3;
      const q = applyAffine(a, src[o]!, src[o + 1]!, src[o + 2]!);
      dest[o] = q[0]; dest[o + 1] = q[1]; dest[o + 2] = q[2];
    }
  }
  return { ...data, positions: dest };
}

/**
 * Shoulder cap map. The packed shoulder girdle sits low: the chain lifts
 * scapula + humerus 87 mm (lifted acromion 1.327 m vs ANSUR II women
 * acromial height 1.335 m), but the packed shoulder muscles stay where
 * they were, so the humeral head stood above the deltoid cap (c07 x-ray)
 * and, when the whole cap was lifted (c06), it threw spikes above the
 * MH shoulder skin. Arm-side muscles get the full chain up to the top of
 * the packed humeral head, then a linear fade to zero at the MH shoulder
 * skin top: the cap rides on the head and is compressed into the space
 * under the skin, the map stays monotone in y (slope > 0, checked).
 * Vertices on the clavicle (which the chain does not move) keep their
 * place: the deltoid's clavicular origin stays put.
 */
export const CLAVICLE_ANCHOR_M = 0.004;
export const CLAVICLE_ANCHOR_BAND_M = 0.07;

/** Weight of the chain displacement at packed height y (1 below the head top, 0 at the skin top). */
export function capWeight(seat: ArmSideSeat, y: number): number {
  const lo = seat.headTopRaw, hi = seat.shoulderSkinTop;
  if (!(hi > lo)) return y <= lo ? 1 : 0;
  return Math.max(0, Math.min(1, (hi - y) / (hi - lo)));
}

function nearestDist(pts: number[], x: number, y: number, z: number) {
  let m = Infinity;
  for (let i = 0; i < pts.length; i += 3) {
    const d = (pts[i]! - x) ** 2 + (pts[i + 1]! - y) ** 2 + (pts[i + 2]! - z) ** 2;
    if (d < m) m = d;
  }
  return Math.sqrt(m);
}

/** 0 on the clavicle, 1 beyond the anchor band. */
export function clavicleAnchor(seat: ArmSideSeat, x: number, y: number, z: number): number {
  if (!seat.claviclePts.length) return 1;
  return smooth01((nearestDist(seat.claviclePts, x, y, z) - CLAVICLE_ANCHOR_M) / CLAVICLE_ANCHOR_BAND_M);
}

/**
 * Pectoralis major and latissimus dorsi insert on the humerus (crest of
 * the greater / floor of the intertubercular groove), which the chain
 * lifts. Their insertion ends follow the humerus transform U, fading to
 * zero over INSERTION_FADE_M from the packed humerus; the trunk origins
 * do not move. Runs AFTER the trunk envelope seat (which slides these
 * muscles 40–90 mm), blending each vertex from its enveloped position to
 * U·(packed position) by that weight.
 */
export const INSERTION_NEAR_M = 0.01;
export const INSERTION_FADE_M = 0.1;
const HUMERAL_INSERTION = /^(pectoralis_major|latissimus_dorsi)_([lr])$/;

export function insertionWeight(seat: ArmSideSeat, x: number, y: number, z: number): number {
  if (!seat.humerusPts.length) return 0;
  return 1 - smooth01((nearestDist(seat.humerusPts, x, y, z) - INSERTION_NEAR_M) / INSERTION_FADE_M);
}

function applyToCatalog(
  src: Float32Array,
  catalog: ReadonlyArray<{ joint: SkinBoneName; v0: number; verts: number }>,
  seat: ArmChainSeat,
): Float32Array {
  const dest = new Float32Array(src);
  for (const e of catalog) {
    // Trunk and neck muscles are not moved here (pectoralis major and
    // latissimus insertions are re-attached after the envelope seat).
    const side = sideOf(e.joint);
    if (!side) continue;
    const s = side === "L" ? seat.left : seat.right;
    for (let i = 0; i < e.verts; i++) {
      const o = (e.v0 + i) * 3;
      const x = src[o]!, y = src[o + 1]!, z = src[o + 2]!;
      let t = capWeight(s, y);
      if (t <= 0) continue;
      if (y > s.headTopRaw - 0.06) t *= clavicleAnchor(s, x, y, z);
      if (t <= 0) continue;
      const q = blendedPoint(s, x, y, z);
      dest[o] = x + t * (q[0] - x); dest[o + 1] = y + t * (q[1] - y); dest[o + 2] = z + t * (q[2] - z);
    }
  }
  return dest;
}

export function reattachHumeralInsertions(seated: MusclesData, packed: MusclesData, seat: ArmChainSeat): MusclesData {
  const dest = new Float32Array(seated.positions);
  for (const e of packed.catalog) {
    const ins = HUMERAL_INSERTION.exec(e.id);
    if (!ins) continue;
    const s = ins[2] === "l" ? seat.left : seat.right;
    for (let i = 0; i < e.verts; i++) {
      const o = (e.v0 + i) * 3;
      const x = packed.positions[o]!, y = packed.positions[o + 1]!, z = packed.positions[o + 2]!;
      const w = insertionWeight(s, x, y, z);
      if (w <= 0) continue;
      const q = applyAffine(s.U, x, y, z);
      dest[o] = dest[o]! + w * (q[0] - dest[o]!);
      dest[o + 1] = dest[o + 1]! + w * (q[1] - dest[o + 1]!);
      dest[o + 2] = dest[o + 2]! + w * (q[2] - dest[o + 2]!);
    }
  }
  return { ...seated, positions: dest };
}

export function applyArmChainSeatToMuscles(data: MusclesData, seat: ArmChainSeat): MusclesData {
  return { ...data, positions: applyToCatalog(data.positions, data.catalog, seat) };
}

export function applyArmChainSeatToOrgans(data: OrgansData, seat: ArmChainSeat): OrgansData {
  return { ...data, positions: applyToCatalog(data.positions, data.catalog, seat) };
}

/* ------------------------------------------------------------------ */
/* Sleeve seat of the arm muscle pack into the MH arm skin.            */
/* ------------------------------------------------------------------ */

/**
 * Akyer et al. 2014 (Anatomy 8:2–6, ultrasound, 50 women): biceps SAT
 * 6.6 mm, triceps SAT 13.6 mm — the anterior / posterior clearance on
 * the upper arm (same constants as derived-sat). Medial and lateral
 * upper-arm sides use the smaller (biceps) value. The forearm has no
 * cited female SAT in this project, so only a poke clearance is used
 * there and the derived fat layer stays empty on it.
 */
export const UPPER_ARM_ANTERIOR_SAT_M = 0.0066;
export const UPPER_ARM_POSTERIOR_SAT_M = 0.0136;
export const UPPER_ARM_SIDE_SAT_M = 0.0066;
export const FOREARM_POKE_CLEARANCE_M = 0.002;
/** ANSUR II women, hand length (wrist crease → tip of digit III). */
export const ANSUR_HAND_LENGTH_M = 0.1811;
/** Dorsal finger/hand skin, Serup 1984 (ultrasound): 1.7 mm. */
export const HAND_SKIN_CLEARANCE_M = 0.0017;
const SLICE_M = 0.005;
const SLICE_SIGMA_M = 0.015;
/** Sleeve seat runs from the wrist ring up to just under the axilla. */
const SLEEVE_TOP_ABOVE_ELBOW_M = 0.11;

export type SleeveSlice = { y: number; ax: number; bx: number; az: number; bz: number; w: number };

function quantile(sorted: number[], q: number) {
  if (!sorted.length) return NaN;
  const i = Math.min(sorted.length - 1, Math.max(0, Math.round(q * (sorted.length - 1))));
  return sorted[i]!;
}

/** Horizontal slice of the side's arm skin: percentile extents of the cut polygon. */
export function armSkinSlice(skin: MakeHumanSkinData, side: "L" | "R", y: number, armTri: Uint8Array) {
  const xs: number[] = [], zs: number[] = [];
  const P = skin.positions, I = skin.indices;
  for (let t = 0; t < I.length / 3; t++) {
    if (!armTri[t]) continue;
    let k0 = -1;
    for (let k = 0; k < 3; k++) {
      const a = I[t * 3 + k]! * 3, b = I[t * 3 + ((k + 1) % 3)]! * 3;
      const ya = P[a + 1]!, yb = P[b + 1]!;
      if ((ya - y) * (yb - y) >= 0) continue;
      const s = (y - ya) / (yb - ya);
      xs.push(P[a]! + s * (P[b]! - P[a]!));
      zs.push(P[a + 2]! + s * (P[b + 2]! - P[a + 2]!));
      k0 = k;
    }
    void k0;
  }
  if (xs.length < 12) return null;
  void side;
  xs.sort((p, q) => p - q);
  zs.sort((p, q) => p - q);
  return { xmin: quantile(xs, 0.01), xmax: quantile(xs, 0.99), zmin: quantile(zs, 0.01), zmax: quantile(zs, 0.99), n: xs.length };
}

function armTriangles(skin: MakeHumanSkinData, side: "L" | "R"): Uint8Array {
  const sh = `shoulder${side}`, el = `elbow${side}`, wr = `wrist${side}`;
  const I = skin.indices;
  const out = new Uint8Array(I.length / 3);
  for (let t = 0; t < out.length; t++) {
    let all = true;
    for (let k = 0; k < 3; k++) {
      const j = primaryJoint(skin, I[t * 3 + k]!);
      if (j !== sh && j !== el && j !== wr) { all = false; break; }
    }
    out[t] = all ? 1 : 0;
  }
  return out;
}

/** Scapular muscles and the deltoid are not part of the hanging arm sleeve. */
const SLEEVE_EXCLUDE_RE = /deltoid|supraspinatus|infraspinatus|subscapularis|teres_major|teres_minor/;

export function sleeveSlices(
  skin: MakeHumanSkinData,
  muscles: MusclesData,
  seat: ArmSideSeat,
): SleeveSlice[] {
  const side = seat.side;
  const armTri = armTriangles(skin, side);
  const yTop = seat.elbowTarget[1] + SLEEVE_TOP_ABOVE_ELBOW_M;
  // The sleeve runs on through the hand: the packed extrinsic tendons and
  // hand muscles share the forearm pack's offset from the bones, and
  // fading the map out at the wrist sheared them into sheets (shot a02).
  const yBot = seat.wristTarget[1] - ANSUR_HAND_LENGTH_M;
  const yWr = seat.wristTarget[1];
  const joints = new Set([`shoulder${side}`, `elbow${side}`, `wrist${side}`]);
  // Bucket the (already chain-seated) arm-pack verts by slice.
  const nS = Math.ceil((yTop - yBot) / SLICE_M) + 1;
  const bx: number[][] = Array.from({ length: nS }, () => []);
  const bz: number[][] = Array.from({ length: nS }, () => []);
  for (const e of muscles.catalog) {
    if (!joints.has(e.joint) || SLEEVE_EXCLUDE_RE.test(e.id)) continue;
    for (let i = 0; i < e.verts; i++) {
      const o = (e.v0 + i) * 3;
      const y = muscles.positions[o + 1]!;
      const k = Math.round((y - yBot) / SLICE_M);
      if (k < 0 || k >= nS) continue;
      bx[k]!.push(muscles.positions[o]!);
      bz[k]!.push(muscles.positions[o + 2]!);
    }
  }
  const raw: SleeveSlice[] = [];
  const midY = seat.elbowTarget[1];
  for (let k = 0; k < nS; k++) {
    const y = yBot + k * SLICE_M;
    const xs = bx[k]!.sort((p, q) => p - q), zs = bz[k]!.sort((p, q) => p - q);
    const sk = armSkinSlice(skin, side, y, armTri);
    if (!sk || xs.length < 20) { raw.push({ y, ax: 0, bx: 1, az: 0, bz: 1, w: 0 }); continue; }
    const upper = y > midY;
    const lowC = y < yWr ? HAND_SKIN_CLEARANCE_M : FOREARM_POKE_CLEARANCE_M;
    const clrA = upper ? UPPER_ARM_ANTERIOR_SAT_M : lowC;
    const clrP = upper ? UPPER_ARM_POSTERIOR_SAT_M : lowC;
    const clrS = upper ? UPPER_ARM_SIDE_SAT_M : lowC;
    const fit = (lo: number, hi: number, slo: number, shi: number) => {
      const room = shi - slo;
      const span = hi - lo;
      const b = room > 0.01 && span > 1e-4 ? Math.min(1, room / span) : 1;
      // Centre the (possibly shrunk) pack in the allowed interval.
      const cT = (lo + hi) / 2, cS = (slo + shi) / 2;
      return { a: cS - b * cT, b };
    };
    const fx = fit(quantile(xs, 0.02), quantile(xs, 0.98), sk.xmin + clrS, sk.xmax - clrS);
    const fz = fit(quantile(zs, 0.02), quantile(zs, 0.98), sk.zmin + clrP, sk.zmax - clrA);
    raw.push({ y, ax: fx.a, bx: fx.b, az: fz.a, bz: fz.b, w: 1 });
  }
  // Gaussian smoothing along Y (weights respect empty slices), and a
  // fade to identity at both ends of the sleeve.
  const out: SleeveSlice[] = [];
  const R = Math.ceil((3 * SLICE_SIGMA_M) / SLICE_M);
  for (let k = 0; k < nS; k++) {
    let sw = 0, ax = 0, bxv = 0, az = 0, bzv = 0;
    for (let j = -R; j <= R; j++) {
      const s = raw[k + j];
      if (!s || !s.w) continue;
      const g = Math.exp(-0.5 * ((j * SLICE_M) / SLICE_SIGMA_M) ** 2);
      sw += g; ax += g * s.ax; bxv += g * s.bx; az += g * s.az; bzv += g * s.bz;
    }
    const y = yBot + k * SLICE_M;
    if (!sw) { out.push({ y, ax: 0, bx: 1, az: 0, bz: 1, w: 0 }); continue; }
    out.push({ y, ax: ax / sw, bx: bxv / sw, az: az / sw, bz: bzv / sw, w: 1 });
  }
  return out;
}

/** Fade of the sleeve map: 1 inside, 0 above the top and below the wrist band. */
function sleeveFade(y: number, yBot: number, yTop: number) {
  const up = smooth01((yTop - y) / 0.03);
  const dn = smooth01((y - (yBot - 0.005)) / 0.02);
  return up * dn;
}

export function sleeveMap(slices: SleeveSlice[], x: number, y: number, z: number): V3 {
  if (!slices.length) return [x, y, z];
  const y0 = slices[0]!.y, y1 = slices[slices.length - 1]!.y;
  const f = (y - y0) / SLICE_M;
  const k = Math.max(0, Math.min(slices.length - 2, Math.floor(f)));
  const t = Math.max(0, Math.min(1, f - k));
  const a = slices[k]!, b = slices[k + 1]!;
  if (!a.w && !b.w) return [x, y, z];
  const lerp = (p: number, q: number) => p + (q - p) * t;
  const fade = sleeveFade(y, y0, y1) * (a.w && b.w ? 1 : a.w ? 1 - t : t);
  const nx = lerp(a.ax, b.ax) + lerp(a.bx, b.bx) * x;
  const nz = lerp(a.az, b.az) + lerp(a.bz, b.bz) * z;
  return [x + fade * (nx - x), y, z + fade * (nz - z)];
}

/** Apply the sleeve seat to the side's shoulder/elbow muscles (after the chain seat). */
export function applyArmSleeveToMuscles(data: MusclesData, skin: MakeHumanSkinData, seat: ArmChainSeat): MusclesData {
  const dest = new Float32Array(data.positions);
  for (const s of [seat.left, seat.right]) {
    const slices = sleeveSlices(skin, data, s);
    const joints = new Set([`shoulder${s.side}`, `elbow${s.side}`, `wrist${s.side}`]);
    for (const e of data.catalog) {
      if (!joints.has(e.joint)) continue;
      const scap = SLEEVE_EXCLUDE_RE.test(e.id);
      for (let i = 0; i < e.verts; i++) {
        const o = (e.v0 + i) * 3;
        const x = dest[o]!, y = dest[o + 1]!, z = dest[o + 2]!;
        const q = sleeveMap(slices, x, y, z);
        // Scapular muscles only follow where they reach into the sleeve.
        const w = scap ? smooth01((s.elbowTarget[1] + 0.08 - y) / 0.04) : 1;
        dest[o] = x + w * (q[0] - x);
        dest[o + 2] = z + w * (q[2] - z);
      }
    }
  }
  return { ...data, positions: dest };
}
