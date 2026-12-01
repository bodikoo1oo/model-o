/**
 * Cervical chain fairing: C3–C7 as rigid bodies (rotation about the
 * lamina point on the midline at the body's mid height + a z shift)
 * between the axis (on the skull, C1–C2 fade) and T1 (spine seat), so the
 * posterior body line is continuous (George's line; White & Panjabi 1975:
 * > 3.5 mm sagittal translation between adjacent vertebrae is abnormal).
 *
 * The station shifts alone (C3 0.35·C6, C4 0.7·C6, C5 by the tip rule)
 * left −11 mm at C3–C4 and +4/+5 mm at C5–C7. Keeping C3/C5/C7 rigidly at
 * their station shift with no rotation cannot remove that (it needs ~40°
 * tilts), so the solve trades, in a least-squares sense (m):
 *  - joint steps (posterior wall bottom of the upper vs top of the lower
 *    body), weight 1;
 *  - skin → lamina at C3/C5/C7 vs MRI 38.6 / 44.3 / 48.2 ± 7.6 mm
 *    (Medicine 2023, PMC10662907), 1 SD ≈ 7.6 mm of step;
 *  - spinous tip depth at C6/C7 vs 9.5 mm (Little et al. 2019);
 *  - segmental angles vs the BodyParts3D pack (0.01 m per rad);
 *  - C2–C7 posterior-tangent lordosis vs 18.55° (meta-analysis of 21
 *    asymptomatic cohorts, 95 % CI 14.5–22.6°, J Orthop Surg Res 2018,
 *    PMC6003173; women 22.4 ± 9.5°, J Turk Spinal Surg 2019).
 */
import type { SkeletonData } from "./bp3d-bones.ts";
import { midSlice, type ChainPose } from "./spine-chain.ts";

export const CERVICAL_FAIR_NAMES = [
  "axis", "third cervical vertebra", "fourth cervical vertebra", "fifth cervical vertebra",
  "sixth cervical vertebra", "seventh cervical vertebra", "first thoracic vertebra",
] as const;
/** Free vertebrae: C3..C7 (indices into CERVICAL_FAIR_NAMES). */
const FREE = [1, 2, 3, 4, 5];
export const CERVICAL_LAMINA_MRI_M: Record<string, readonly [number, number]> = {
  "third cervical vertebra": [0.0386, 0.0076],
  "fifth cervical vertebra": [0.0443, 0.0076],
  "seventh cervical vertebra": [0.0482, 0.0076],
};
export const CERVICAL_LORDOSIS_TARGET_DEG = 18.55;
/**
 * Prevertebral soft tissue (anterior body cortex at mid-body → posterior
 * wall of the air column), female control patients, CT (n = 46): mean, SD
 * (m). JAAOS Glob Res Rev 2020;4(4):e19.00093, Table 3 (PMC7188264).
 */
export const PREVERTEBRAL_F_M: Record<string, readonly [number, number]> = {
  axis: [0.0039, 0.0018],
  "third cervical vertebra": [0.0046, 0.002],
  "fourth cervical vertebra": [0.0089, 0.004],
  "fifth cervical vertebra": [0.0128, 0.0036],
  "sixth cervical vertebra": [0.0133, 0.0029],
  "seventh cervical vertebra": [0.0109, 0.0033],
};
const TIP_DEPTH_M = 0.0095;
const W_ANGLE = 0.01, W_LORD = 0.03, W_TIP = 1;
/** One-sided limits (prevertebral room, 7 mm tip floor): stiff hinges. */
const W_ROOM = 30;
const TIP_FLOOR_M = 0.0075;
/** C2–C3 hinge tighter: the body-back step measured on the seated mesh
 *  (bodyBackAtEnd) reads up to 0.3 mm more than the frame step here. */
const STEP_C2C3_M = 0.001;
const STEP_UPPER_M = 0.0012, STEP_MAX_M = 0.0032, ROT_MAX = (14.3 * Math.PI) / 180;

type V2 = [number, number];
export type CervicalFrame = { name: string; top: V2; bottom: V2; pivot: V2; tip: V2; front: V2[] };

/** Midline frame of a vertebra in the pack: posterior body wall at the
 *  top / bottom end plate, lamina (canal back) at the slice mid height,
 *  spinous tip. */
export function cervicalFrame(bones: SkeletonData, name: string): CervicalFrame | null {
  let S: V2[];
  try { S = midSlice(bones, name) as V2[]; } catch { return null; }
  if (S.length < 8) return null;
  const Z = S.map((p) => p[1]).sort((a, b) => a - b);
  let g = 0, hi = 0, lo = 0;
  for (let i = 1; i < Z.length; i++) if (Z[i] - Z[i - 1] > g) { g = Z[i] - Z[i - 1]; hi = Z[i]; lo = Z[i - 1]; }
  const body = S.filter((p) => p[1] >= hi);
  if (body.length < 4) return null;
  const ys = body.map((p) => p[0]), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const wall = (a: number, b: number): V2 => {
    const q = body.filter((p) => p[0] >= a && p[0] <= b);
    const z = Math.min(...q.map((p) => p[1]));
    const yy = q.filter((p) => p[1] < z + 0.001).map((p) => p[0]);
    return [yy.reduce((s, v) => s + v, 0) / yy.length, z];
  };
  const yc = S.reduce((s, p) => s + p[0], 0) / S.length;
  const tip = S.reduce((a, p) => (p[1] < a[1] ? p : a), S[0]);
  // Anterior body wall, 2 mm bands from end plate to end plate.
  const front: V2[] = [];
  for (let a = y0; a < y1; a += 0.002) {
    const q = body.filter((p) => p[0] >= a && p[0] < a + 0.002);
    if (q.length) front.push(q.reduce((m, p) => (p[1] > m[1] ? p : m), q[0]));
  }
  return { name, top: wall(y1 - 0.004, y1), bottom: wall(y0, y0 + 0.004), pivot: [yc, lo], tip: [tip[0], tip[1]], front };
}

export function poseOf(f: CervicalFrame, rot: number, dz: number): ChainPose {
  return { name: f.name, rot, from: [f.pivot[0], f.pivot[1]], to: [f.pivot[0], f.pivot[1] + dz] };
}

function apply(q: ChainPose, p: V2): V2 {
  const c = Math.cos(q.rot), s = Math.sin(q.rot), dy = p[0] - q.from[0], dz = p[1] - q.from[1];
  return [q.to[0] + dy * c - dz * s, q.to[1] + dy * s + dz * c];
}

/** Posterior-wall angle (deg, from +y toward +z) of a posed frame. */
export function wallAngleDeg(f: CervicalFrame, q: ChainPose): number {
  const t = apply(q, f.top), b = apply(q, f.bottom);
  return (Math.atan2(t[1] - b[1], t[0] - b[0]) * 180) / Math.PI;
}

/** Joint steps (m): lower body's top wall z − upper body's bottom wall z. */
export function cervicalSteps(F: CervicalFrame[], P: ChainPose[]): number[] {
  const out: number[] = [];
  for (let k = 0; k < F.length - 1; k++) out.push(apply(P[k + 1], F[k + 1].top)[1] - apply(P[k], F[k].bottom)[1]);
  return out;
}

export type CervicalFairing = {
  poses: ChainPose[];
  frames: CervicalFrame[];
  stepsBefore: number[];
  stepsAfter: number[];
  lordosisDeg: number;
  lordosisPackDeg: number;
};

/**
 * @param dz0 station z shifts of axis … T1 (axis and T1 stay)
 * @param skinBack midline back-skin z at a height
 */
export function fairCervicalChain(
  bones: SkeletonData,
  dz0: number[],
  skinBack: (y: number) => number | null,
  room?: (y: number) => number | null,
): CervicalFairing | null {
  const F = CERVICAL_FAIR_NAMES.map((n) => cervicalFrame(bones, n));
  if (F.some((f) => !f) || dz0.length !== F.length) return null;
  const fr = F as CervicalFrame[];
  const poses0 = fr.map((f, k) => poseOf(f, 0, dz0[k]));
  const seg0 = fr.slice(0, -1).map((f, k) => wallAngleDeg(f, poseOf(f, 0, 0)) - wallAngleDeg(fr[k + 1], poseOf(fr[k + 1], 0, 0)));
  const sb = fr.map((f) => skinBack(f.pivot[0]));
  const tipSb = (y: number) => skinBack(y);
  const unpack = (x: number[]) => fr.map((f, k) => {
    const j = FREE.indexOf(k);
    return j < 0 ? poses0[k] : poseOf(f, x[j], x[FREE.length + j]);
  });
  const resid = (x: number[]) => {
    const P = unpack(x);
    const r = cervicalSteps(fr, P);
    const wa = fr.map((f, k) => wallAngleDeg(f, P[k]));
    for (let k = 0; k < fr.length - 1; k++) r.push((W_ANGLE * ((wa[k] - wa[k + 1]) - seg0[k]) * Math.PI) / 180);
    r.push((W_LORD * ((wa[5] - wa[0]) - CERVICAL_LORDOSIS_TARGET_DEG) * Math.PI) / 180);
    fr.forEach((f, k) => {
      const lit = CERVICAL_LAMINA_MRI_M[f.name];
      if (lit && sb[k] != null) r.push(((P[k].to[1] - sb[k]!) - lit[0]) * (0.0076 / lit[1]));
    });
    for (const k of [4, 5]) {
      const t = apply(P[k], fr[k].tip), b = tipSb(t[0]);
      if (b != null) r.push(W_TIP * (t[1] - b - TIP_DEPTH_M));
      // Never shallower than the 7 mm floor (one-sided).
      if (b != null) r.push(W_ROOM * Math.min(0, t[1] - b - TIP_FLOOR_M));
    }
    // Prevertebral room (one-sided): the anterior body wall stays behind
    // the limit the larynx / pharynx leave at its height.
    if (room) for (const k of FREE) for (const p of fr[k].front) {
      const q = apply(P[k], p);
      const lim = room(q[0]);
      if (lim != null) r.push(W_ROOM * Math.max(0, q[1] - lim));
    }
    // Hard-ish limits of the tests' cited bounds (one-sided): steps (White
    // & Panjabi 3.5 mm; 1.5 mm through C2–C5), tilts ≤ 15°.
    cervicalSteps(fr, P).forEach((s, k) => r.push(W_ROOM * Math.max(0, Math.abs(s) - (k === 0 ? STEP_C2C3_M : k <= 2 ? STEP_UPPER_M : STEP_MAX_M))));
    for (const k of FREE) r.push(W_ROOM * 0.1 * Math.max(0, Math.abs(P[k].rot) - ROT_MAX));
    return r;
  };
  let x = [...FREE.map(() => 0), ...FREE.map((k) => dz0[k])];
  for (let it = 0; it < 80; it++) {
    const r = resid(x), n = x.length;
    const J = r.map(() => new Array(n).fill(0));
    for (let j = 0; j < n; j++) {
      const xp = x.slice(); xp[j] += 1e-6;
      const rp = resid(xp);
      for (let i = 0; i < r.length; i++) J[i][j] = (rp[i] - r[i]) / 1e-6;
    }
    const A = Array.from({ length: n }, () => new Array(n).fill(0)), b = new Array(n).fill(0);
    for (let i = 0; i < r.length; i++) for (let a = 0; a < n; a++) {
      b[a] -= J[i][a] * r[i];
      for (let c = 0; c < n; c++) A[a][c] += J[i][a] * J[i][c];
    }
    for (let a = 0; a < n; a++) A[a][a] += 1e-10;
    for (let c = 0; c < n; c++) {
      let p = c;
      for (let q = c + 1; q < n; q++) if (Math.abs(A[q][c]) > Math.abs(A[p][c])) p = q;
      [A[c], A[p]] = [A[p], A[c]]; [b[c], b[p]] = [b[p], b[c]];
      for (let q = c + 1; q < n; q++) { const f = A[q][c] / A[c][c]; for (let k = c; k < n; k++) A[q][k] -= f * A[c][k]; b[q] -= f * b[c]; }
    }
    const d = new Array(n).fill(0);
    for (let c = n - 1; c >= 0; c--) { let s = b[c]; for (let k = c + 1; k < n; k++) s -= A[c][k] * d[k]; d[c] = s / A[c][c]; }
    // Backtracking: the one-sided hinges make the cost piecewise.
    const cost = (v: number[]) => resid(v).reduce((a, e) => a + e * e, 0);
    const c0 = cost(x);
    let t = 1, xn = x.map((v, i) => v + d[i]);
    while (t > 1 / 64 && cost(xn) > c0) { t /= 2; xn = x.map((v, i) => v + t * d[i]); }
    if (cost(xn) > c0) break;
    x = xn;
    if (Math.max(...d.map(Math.abs)) * t < 1e-8) break;
  }
  const poses = unpack(x);
  const wa = fr.map((f, k) => wallAngleDeg(f, poses[k]));
  return {
    poses, frames: fr,
    stepsBefore: cervicalSteps(fr, poses0), stepsAfter: cervicalSteps(fr, poses),
    lordosisDeg: wa[5] - wa[0],
    lordosisPackDeg: wallAngleDeg(fr[5], poseOf(fr[5], 0, 0)) - wallAngleDeg(fr[0], poseOf(fr[0], 0, 0)),
  };
}
