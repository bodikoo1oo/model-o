/**
 * Display-time per-finger seat of the official BodyParts3D phalanx
 * chains into the MakeHuman finger sleeves.
 *
 * The TARO hand is packed with flexed fingers; the MH hand skin is an
 * open, relaxed hand. After the rigid hand seat (arm-chain-seat) the
 * phalanges still poke out of the MH finger sleeves. Each finger is
 * re-posed as a rigid-bone chain: one rotation at the MCP (CMC for the
 * thumb: flexion + abduction), then one flexion rotation at the PIP and
 * one at the DIP (IP for the thumb), each searched against the MH hand
 * skin signed distance with a 1.7 mm dorsal clearance (Serup 1984,
 * already cited for the finger envelope). Bones stay rigid, joint
 * centres stay connected. Tendons, lumbricals and interossei follow the
 * bones they lie on by inverse-distance weights over the hand bones, so
 * they bend with the fingers instead of hanging as strings.
 */
import type { MakeHumanSkinData } from "./mh-skin.ts";
import type { SkeletonData } from "./bp3d-bones.ts";
import type { MusclesData } from "./bp3d-muscles.ts";
import type { OrgansData } from "./hra-organs.ts";
import { SKIN_BONES, type SkinBoneName } from "./body-skin.ts";
import { makeMeshSdf } from "./mesh-sdf.ts";
import { applyAffine, axisAngle, compose, type Affine, type V3, type ArmChainSeat } from "./arm-chain-seat.ts";

/** Serup 1984, Acta Derm. Venereol. 64:35–40: dorsal middle-phalanx skin 1.7 mm (22 women). */
export const FINGER_SKIN_CLEARANCE_M = 0.0017;
/** Tendons/intrinsics farther than this from every hand bone keep the hand transform. */
/** Outer radius of the finger follow field (packed tendon offsets reach ~25 mm). */
export const FOLLOW_FADE_M = 0.05;
/** Softening length so weights stay smooth for points on a bone. */
const FOLLOW_SOFT_M = 0.003;
/** Allowed loss of tip reach per stage (search-step tolerance, not tissue). */
const CURL_SLACK_M = 0.002;

const FINGERS = ["thumb", "index finger", "middle finger", "ring finger", "little finger"] as const;
export type FingerName = (typeof FINGERS)[number];

const ID: Affine = { m: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [0, 0, 0] };

function about(m: number[], c: V3): Affine {
  const mc = applyAffine({ m, t: [0, 0, 0] }, c[0], c[1], c[2]);
  return { m, t: [c[0] - mc[0], c[1] - mc[1], c[2] - mc[2]] };
}
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const norm = (v: V3): V3 => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dist = (a: V3, b: V3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

function primaryJoint(skin: MakeHumanSkinData, i: number): SkinBoneName {
  let best = 0, w = -1;
  for (let k = 0; k < 4; k++) {
    const wk = skin.skinWeight[i * 4 + k]!;
    if (wk > w) { w = wk; best = k; }
  }
  return SKIN_BONES[skin.skinIndex[i * 4 + best]!]!;
}

type BoneInfo = { english: string; v0: number; verts: number; prox: V3; dist: V3 };

function boneEnds(pos: Float32Array, v0: number, verts: number, wrist: V3): { prox: V3; dist: V3 } {
  const c: V3 = [0, 0, 0];
  for (let i = 0; i < verts; i++) for (let k = 0; k < 3; k++) c[k] += pos[(v0 + i) * 3 + k]! / verts;
  const C = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  for (let i = 0; i < verts; i++) {
    const d = [0, 1, 2].map((k) => pos[(v0 + i) * 3 + k]! - c[k]!);
    for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) C[a * 3 + b] += d[a]! * d[b]!;
  }
  let v: V3 = [0.3, 0.9, 0.3];
  for (let it = 0; it < 60; it++) {
    const w: V3 = [C[0]! * v[0] + C[1]! * v[1] + C[2]! * v[2], C[3]! * v[0] + C[4]! * v[1] + C[5]! * v[2], C[6]! * v[0] + C[7]! * v[1] + C[8]! * v[2]];
    v = norm(w);
  }
  // Robust ends: 5th / 95th percentile of the axial coordinate.
  const a: number[] = [];
  for (let i = 0; i < verts; i++) a.push([0, 1, 2].reduce((s, k) => s + (pos[(v0 + i) * 3 + k]! - c[k]!) * v[k]!, 0));
  a.sort((p, q) => p - q);
  const lo = a[Math.floor(a.length * 0.05)]!, hi = a[Math.floor(a.length * 0.95)]!;
  const e1: V3 = [c[0] + lo * v[0], c[1] + lo * v[1], c[2] + lo * v[2]];
  const e2: V3 = [c[0] + hi * v[0], c[1] + hi * v[1], c[2] + hi * v[2]];
  return dist(e1, wrist) < dist(e2, wrist) ? { prox: e1, dist: e2 } : { prox: e2, dist: e1 };
}

export type FingerSeat = {
  finger: FingerName;
  /** Per bone in the chain (proximal → distal), post-hand-seat → seated. */
  bones: { english: string; T: Affine }[];
  /** Per stage: flexion, abduction (degrees). */
  angles: number[];
  cost: { before: number; after: number };
};

export type HandFingerSeat = {
  side: "L" | "R";
  fingers: FingerSeat[];
  /** Sampled post-hand-seat bone points with their segment transform index (-1 = identity). */
  samples: Float32Array;
  sampleSeg: Int16Array;
  segT: Affine[];
};

export type FingerSeatAll = { left: HandFingerSeat; right: HandFingerSeat };

function chainNames(side: "L" | "R", f: FingerName): string[] {
  const s = side === "L" ? "left" : "right";
  if (f === "thumb") return [`${s} first metacarpal bone`, `proximal phalanx of ${s} thumb`, `distal phalanx of ${s} thumb`];
  const mc = { "index finger": "second", "middle finger": "third", "ring finger": "fourth", "little finger": "fifth" }[f];
  return [`${s} ${mc} metacarpal bone`, `proximal phalanx of ${s} ${f}`, `middle phalanx of ${s} ${f}`, `distal phalanx of ${s} ${f}`];
}

function handSide(skin: MakeHumanSkinData, bones: SkeletonData, chain: ArmChainSeat, side: "L" | "R"): HandFingerSeat {
  const wr = `wrist${side}` as SkinBoneName;
  const seat = side === "L" ? chain.left : chain.right;
  const W = seat.wristTarget;
  const pos = bones.positions;
  const byName = new Map(bones.catalog.map((b) => [b.english, b]));
  const sdf = makeMeshSdf(skin.positions, skin.indices, skin.normals, 0.008, (t) => {
    for (let k = 0; k < 3; k++) if (primaryJoint(skin, skin.indices[t * 3 + k]!) !== wr) return false;
    return true;
  });
  const s = side === "L" ? "left" : "right";
  const mc2 = byName.get(`${s} second metacarpal bone`), mc5 = byName.get(`${s} fifth metacarpal bone`);
  const segT: Affine[] = [];
  const fingers: FingerSeat[] = [];
  const segOf = new Map<string, number>();
  if (mc2 && mc5) {
    const e2 = boneEnds(pos, mc2.v0, mc2.verts, W), e5 = boneEnds(pos, mc5.v0, mc5.verts, W);
    const lateral = norm(sub(e2.dist, e5.dist));
    for (const f of FINGERS) {
      const names = chainNames(side, f);
      const info: BoneInfo[] = [];
      for (const n of names) {
        const b = byName.get(n);
        if (!b) break;
        info.push({ english: n, v0: b.v0, verts: b.verts, ...boneEnds(pos, b.v0, b.verts, W) });
      }
      if (info.length !== names.length) continue;
      const N = info.length;
      const joints: V3[] = [info[0]!.prox];
      for (let k = 1; k < N; k++) joints.push(info[k - 1]!.dist.map((v, i) => (v + info[k]!.prox[i]!) / 2) as V3);
      // Sample points per bone (≤ 24 each).
      const pts: V3[][] = info.map((b) => {
        const step = Math.max(1, Math.floor(b.verts / 24));
        const o: V3[] = [];
        for (let i = 0; i < b.verts; i += step) o.push([pos[(b.v0 + i) * 3]!, pos[(b.v0 + i) * 3 + 1]!, pos[(b.v0 + i) * 3 + 2]!]);
        return o;
      });
      const costOf = (Ts: Affine[], from: number) => {
        let c = 0;
        for (let k = from; k < N; k++) for (const p of pts[k]!) {
          const q = applyAffine(Ts[k]!, p[0], p[1], p[2]);
          const r = sdf(q[0], q[1], q[2]).d + FINGER_SKIN_CLEARANCE_M;
          if (r > 0) c += r * r;
        }
        return c;
      };
      const idT = info.map(() => ID);
      const before = costOf(idT, 0);
      // Fingers must not curl into the palm to hide from the skin: the
      // tip may not come closer to the wrist (base stages) or to the
      // previous joint (distal stages) than it was before that stage.
      const tip = info[N - 1]!.dist;
      const deg = Math.PI / 180;
      const thumb = f === "thumb";
      let Ts = idT.slice();
      const angles: number[] = [];
      for (let k = 0; k < N - 1; k++) {
        const prev = Ts[k]!;
        const Jk = applyAffine(prev, joints[k]![0], joints[k]![1], joints[k]![2]);
        const dirK = applyRot(prev, norm(sub(info[k]!.dist, info[k]!.prox)));
        const flexAxis = thumb ? norm(cross(dirK, cross(lateral, dirK))) : applyRot(prev, lateral);
        const abdAxis = norm(cross(dirK, flexAxis));
        const ref = k <= (thumb ? 0 : 1) ? W : applyAffine(prev, joints[k - 1]![0], joints[k - 1]![1], joints[k - 1]![2]);
        const reach0 = dist(applyAffine(prev, tip[0], tip[1], tip[2]), ref);
        const isMc = !thumb && k === 0;
        const flexR: [number, number] = isMc ? [-12, 12] : thumb && k === 0 ? [-40, 40] : k <= 1 ? [-80, 50] : [-100, 30];
        const abdR: [number, number] = isMc ? [-12, 12] : (thumb && k === 0) || (!thumb && k === 1) ? [-24, 24] : [0, 0];
        let best = { c: Infinity, T: Ts, fl: 0, ab: 0 };
        const tryK = (fl: number, ab: number) => {
          if (fl < flexR[0] - 8 || fl > flexR[1] + 8 || ab < abdR[0] - 8 || ab > abdR[1] + 8) return;
          const R = about(mulM(axisAngle(abdAxis, ab * deg), axisAngle(flexAxis, fl * deg)), Jk);
          const nT = Ts.map((t, i) => (i >= k ? compose(R, t) : t));
          if (dist(applyAffine(nT[N - 1]!, tip[0], tip[1], tip[2]), ref) < reach0 - CURL_SLACK_M) return;
          const c = costOf(nT, k);
          if (c < best.c) best = { c, T: nT, fl, ab };
        };
        tryK(0, 0);
        const sF = isMc ? 4 : 10, sA = isMc ? 4 : 8;
        for (let fl = flexR[0]; fl <= flexR[1]; fl += sF) for (let ab = abdR[0]; ab <= abdR[1]; ab += sA) tryK(fl, ab);
        const f0 = best.fl, a0 = best.ab;
        for (let fl = f0 - sF; fl <= f0 + sF; fl += sF / 4) for (let ab = a0 - (abdR[1] ? sA : 0); ab <= a0 + (abdR[1] ? sA : 0); ab += sA / 4) tryK(fl, ab);
        Ts = best.T;
        angles.push(best.fl, best.ab);
      }
      const after = costOf(Ts, 0);
      // Never make a finger worse than the packed pose.
      const use = after < before ? Ts : idT;
      fingers.push({
        finger: f,
        bones: info.map((b, k) => ({ english: b.english, T: use[k]! })),
        angles,
        cost: { before, after: Math.min(before, after) },
      });
      info.forEach((b, k) => { segOf.set(b.english, segT.length); segT.push(use[k]!); });
    }
  }
  // Samples for the soft-tissue follow field: every hand bone plus the
  // distal radius/ulna (identity) so forearm tendons stay anchored.
  const samp: number[] = [];
  const seg: number[] = [];
  for (const b of bones.catalog) {
    const isHand = b.joint === wr;
    const isFore = b.joint === `elbow${side}` && /radius|ulna/.test(b.english);
    if (!isHand && !isFore) continue;
    const id = segOf.get(b.english) ?? -1;
    const step = Math.max(1, Math.floor(b.verts / 60));
    for (let i = 0; i < b.verts; i += step) {
      const y = pos[(b.v0 + i) * 3 + 1]!;
      if (isFore && y > W[1] + 0.06) continue;
      samp.push(pos[(b.v0 + i) * 3]!, y, pos[(b.v0 + i) * 3 + 2]!);
      seg.push(id);
    }
  }
  return { side, fingers, samples: new Float32Array(samp), sampleSeg: Int16Array.from(seg), segT };
}

function mulM(a: number[], b: number[]): number[] {
  const o = new Array(9).fill(0);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) o[i * 3 + j] += a[i * 3 + k]! * b[k * 3 + j]!;
  return o;
}
function applyRot(a: Affine, v: V3): V3 {
  return norm(applyAffine({ m: a.m, t: [0, 0, 0] }, v[0], v[1], v[2]));
}

export function computeFingerSeat(skin: MakeHumanSkinData, bones: SkeletonData, chain: ArmChainSeat): FingerSeatAll {
  return { left: handSide(skin, bones, chain, "L"), right: handSide(skin, bones, chain, "R") };
}

export function applyFingerSeatToSkeleton(data: SkeletonData, seat: FingerSeatAll): SkeletonData {
  const dest = new Float32Array(data.positions);
  const byName = new Map(data.catalog.map((b) => [b.english, b]));
  for (const h of [seat.left, seat.right]) for (const f of h.fingers) for (const b of f.bones) {
    const e = byName.get(b.english);
    if (!e) continue;
    for (let i = 0; i < e.verts; i++) {
      const o = (e.v0 + i) * 3;
      const q = applyAffine(b.T, dest[o]!, dest[o + 1]!, dest[o + 2]!);
      dest[o] = q[0]; dest[o + 1] = q[1]; dest[o + 2] = q[2];
    }
  }
  return { ...data, positions: dest };
}

/**
 * Blend of the finger-segment transforms at p (post hand seat). Weights are
 * relative to the nearest segment, w = (d_min / d_k)^4, so a tendon vertex
 * follows its nearest segment however far the packed tendon sits from the
 * bone (packed tendons lie up to ~25 mm off the packed phalanges), and the
 * field stays smooth between fingers. Beyond FOLLOW_FADE_M from every
 * segment the point keeps the hand-seat pose.
 */
export function followPoint(h: HandFingerSeat, x: number, y: number, z: number): V3 {
  const R = FOLLOW_FADE_M;
  const nSeg = h.segT.length;
  const best = new Float64Array(nSeg + 1).fill(Infinity); // last slot = identity
  const S = h.samples;
  for (let i = 0; i < S.length / 3; i++) {
    const dx = S[i * 3]! - x;
    if (dx > R || dx < -R) continue;
    const dy = S[i * 3 + 1]! - y;
    if (dy > R || dy < -R) continue;
    const dz = S[i * 3 + 2]! - z;
    if (dz > R || dz < -R) continue;
    const d = dx * dx + dy * dy + dz * dz;
    const s = h.sampleSeg[i]!;
    const k = s < 0 ? nSeg : s;
    if (d < best[k]!) best[k] = d;
  }
  let dmin2 = Infinity;
  for (let k = 0; k <= nSeg; k++) if (best[k]! < dmin2) dmin2 = best[k]!;
  if (!Number.isFinite(dmin2)) return [x, y, z];
  const dmin = Math.sqrt(dmin2) + FOLLOW_SOFT_M;
  // Fade to the hand-seat pose (identity) near the outer radius.
  const fade = Math.max(0, Math.min(1, (R - Math.sqrt(dmin2)) / (0.5 * R)));
  let sw = 0;
  const o: V3 = [0, 0, 0];
  for (let k = 0; k <= nSeg; k++) {
    const d2 = best[k]!;
    if (!Number.isFinite(d2)) continue;
    const r = dmin / (Math.sqrt(d2) + FOLLOW_SOFT_M);
    const w = r * r * r * r;
    const q = k === nSeg ? ([x, y, z] as V3) : applyAffine(h.segT[k]!, x, y, z);
    o[0] += w * q[0]; o[1] += w * q[1]; o[2] += w * q[2];
    sw += w;
  }
  const f: V3 = [o[0] / sw, o[1] / sw, o[2] / sw];
  return [x + fade * (f[0] - x), y + fade * (f[1] - y), z + fade * (f[2] - z)];
}

function applySoft(
  src: Float32Array,
  catalog: ReadonlyArray<{ joint: SkinBoneName; v0: number; verts: number }>,
  seat: FingerSeatAll,
  chain: ArmChainSeat,
): Float32Array {
  const dest = new Float32Array(src);
  for (const h of [seat.left, seat.right]) {
    const wY = (h.side === "L" ? chain.left : chain.right).wristTarget[1] + 0.03;
    for (const e of catalog) {
      if (e.joint !== `wrist${h.side}` && e.joint !== `elbow${h.side}`) continue;
      for (let i = 0; i < e.verts; i++) {
        const o = (e.v0 + i) * 3;
        if (src[o + 1]! > wY) continue;
        const q = followPoint(h, src[o]!, src[o + 1]!, src[o + 2]!);
        dest[o] = q[0]; dest[o + 1] = q[1]; dest[o + 2] = q[2];
      }
    }
  }
  return dest;
}

export function applyFingerSeatToMuscles(data: MusclesData, seat: FingerSeatAll, chain: ArmChainSeat): MusclesData {
  return { ...data, positions: applySoft(data.positions, data.catalog, seat, chain) };
}

export function applyFingerSeatToOrgans(data: OrgansData, seat: FingerSeatAll, chain: ArmChainSeat): OrgansData {
  return { ...data, positions: applySoft(data.positions, data.catalog, seat, chain) };
}
