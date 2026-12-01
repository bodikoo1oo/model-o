/**
 * Display-time seat of the lower thoracic and lumbar column (T6 rotation,
 * T7–L5 rigid) on a smooth curve from the seated T6 down to the sacrum.
 *
 * Problem (int-legs eadde45 shots after-skel-lumbosacral-left / hip-34):
 * the packed T7–L5 sit 50–80 mm anterior of the sacrum, the L5 body is
 * ~80 mm in front of the S1 endplate, and the lumbar spinous tips lie
 * 75–85 mm under the back skin.
 *
 * Method. Every vertebra stays one rigid body (official mesh, no
 * reshaping); in the sagittal plane it gets a rotation about x and a
 * (y, z) move. They are stacked as a chain from the S1 endplate upward:
 *    S1 endplate --disc--> L5 --disc--> L4 … T7 --disc--> T6 (seated)
 * Each disc is laid along the mean of its two endplate normals with a
 * cited mid-disc height; the bodies keep their own (packed BodyParts3D)
 * height. The body orientations are solved (damped Gauss–Newton) so that
 * the chain lands on the seated T6 inferior endplate, with:
 *  - lordosis L1–S1 (Cobb, cranial endplates) near SPINE_CHAIN_LORDOSIS_DEG,
 *  - each body near its own packed orientation (the BodyParts3D curve),
 *  - a smooth curve (second differences of the endplate angles),
 *  - disc heights near the cited means (within their SD),
 *  - spinous tips under the skin near the cited depths and never closer
 *    than SPINE_CHAIN_TIP_MIN_M.
 * Orientation of a body = area-weighted normal of its endplate faces
 * (midline band), the S1 endplate a line fit along the sacral base.
 *
 * Sacrum: int-legs eadde45 hip-joint-seat.ts moves the pelvis +10 mm up
 * and scales its AP depth ×0.94 about the pelvis' AP centre (z range of
 * the hip bones and sacrum). If the sacrum handed in still sits where the
 * packer put it (S1 endplate within 2 mm of SPINE_CHAIN_PACKED_S1_Y_M),
 * that map is applied to the S1 endplate here (read-only copy of the
 * int-legs transform); a pelvis already seated by int-legs is used as is,
 * so the map is never applied twice.
 *
 * Cited data:
 *  - Thoracic mid-disc heights T6/7–T11/12: Kunkel et al., Eur Spine J
 *    2011 (PMC3171774), anatomical MDH (mixed sex, 30 spines).
 *  - Lumbar mid-disc heights L1/2–L5/S1: Al-Hadidi et al., Saudi Med J
 *    22(11):1013, 2001, MRI, women 30–39 (n = 15).
 *    T12/L1 has no value in either: the mean of T11/12 and L1/2.
 *  - Lordosis L1–S1: female standing 49.5 ± 10.7° (Youdas et al.,
 *    Physiother Theory Pract 22(5), 2006), 57° (Babol, J Babol Univ Med
 *    Sci, 46 women), 60.3 ± 1.6° SE (Bailey et al., J Anat 2016).
 *  - Spinous tip depth: thoracolumbar 9.5 mm (Little et al., PLOS ONE
 *    14(9):e0222453, 2019: 13.5 mm profile offset − 4 mm capsule, 10
 *    young women); lumbar L1–L5 at the L1/2…L5/S1 levels 13.9, 14.5, 18.6,
 *    25.4, 29.5 mm (Kaydu et al., Anesth Essays Res 15(1):38, 2021, MRI,
 *    203 adults, SD 9–15 mm).
 */
import type { SkeletonData } from "./bp3d-bones.ts";

export type V2 = [number, number]; // (y, z)

/** Vertebrae of the chain, top → bottom (T6 is the fixed top). */
export const SPINE_CHAIN_NAMES = [
  "sixth thoracic vertebra", "seventh thoracic vertebra", "eighth thoracic vertebra", "ninth thoracic vertebra",
  "tenth thoracic vertebra", "eleventh thoracic vertebra", "twelfth thoracic vertebra",
  "first lumbar vertebra", "second lumbar vertebra", "third lumbar vertebra", "fourth lumbar vertebra", "fifth lumbar vertebra",
] as const;

/** Mid-disc height below each chain vertebra (m): T6/7 … L5/S1. */
export const SPINE_DISC_M = [0.0055, 0.0053, 0.0061, 0.0055, 0.0067, 0.0065, 0.0085, 0.0105, 0.0108, 0.0126, 0.0126, 0.012] as const;
/** Their SD (m): Kunkel 2011 / Al-Hadidi 2001; T12/L1 assumed 1.5 mm. */
export const SPINE_DISC_SD_M = [0.00045, 0.00058, 0.00089, 0.0009, 0.00118, 0.00115, 0.0015, 0.0029, 0.0015, 0.0012, 0.001, 0.0015] as const;
/** Lordosis target L1–S1 (deg) and the cited female standing range used by the tests. */
export const SPINE_CHAIN_LORDOSIS_DEG = 50;
export const SPINE_CHAIN_LORDOSIS_RANGE_DEG: readonly [number, number] = [40, 60];
/** Cited spinous-tip depth under the skin for T7 … L5 (m); T11/T12 interpolated. */
export const SPINE_CHAIN_TIP_DEPTH_M = [0.0095, 0.0095, 0.0095, 0.0095, 0.011, 0.0125, 0.0139, 0.0145, 0.0186, 0.0254, 0.0295] as const;
/** Spinous tips never closer to the skin than this (m). */
export const SPINE_CHAIN_TIP_MIN_M = 0.004;
/** int-legs eadde45 pelvis map (hip-joint-seat.ts PELVIS_SHIFT_M / PELVIS_AP_SCALE). */
export const INT_LEGS_PELVIS_LIFT_M = 0.01;
export const INT_LEGS_PELVIS_AP_SCALE = 0.94;
/** S1 endplate centre height in the packed skeleton (unseated pelvis). */
export const SPINE_CHAIN_PACKED_S1_Y_M = 0.8807;

const PRIOR_ORIENT_RAD = (3 * Math.PI) / 180;
const PRIOR_T6_RAD = (3 * Math.PI) / 180;
const SMOOTH_RAD = (2 * Math.PI) / 180;
const LORDOSIS_RAD = (1 * Math.PI) / 180;
const DEPTH_TOL_M = 0.01;
const JOIN_TOL_M = 0.0005;

export type ChainPose = { name: string; rot: number; from: V2; to: V2 };
export type SpineChain = {
  poses: ChainPose[];
  /** Solved body axis angles (rad, from +y toward +z), T6 … L5, and S1's. */
  axis: number[];
  s1Axis: number;
  s1: V2;
  discs: number[];
  lordosisDeg: number;
  tipDepth: number[];
  joinResidual: V2;
  pelvisMapped: boolean;
};

/* ------------------------------------------------------------ geometry */

export function midSlice(bones: SkeletonData, name: string, x0 = 0.002): V2[] {
  const b = bones.catalog.find((c) => c.english === name);
  if (!b) throw new Error(`spine chain: no bone ${name}`);
  const P = bones.positions, I = bones.indices, out: V2[] = [];
  for (let t = b.i0; t < b.i0 + b.indices; t += 3) {
    const v = [0, 1, 2].map((k) => (b.v0 + I[t + k]) * 3);
    for (let e = 0; e < 3; e++) {
      const a = v[e], c = v[(e + 1) % 3];
      const xa = P[a] - x0, xc = P[c] - x0;
      if ((xa < 0) === (xc < 0)) continue;
      const u = xa / (xa - xc);
      out.push([P[a + 1] + u * (P[c + 1] - P[a + 1]), P[a + 2] + u * (P[c + 2] - P[a + 2])]);
    }
  }
  return out;
}

/** The vertebral body part of a midline slice: in front of the canal. */
function bodySlice(S: V2[]): { B: V2[]; split: number } {
  const P = S.slice().sort((a, b) => a[1] - b[1]);
  let g = 0, split = 0;
  for (let i = 1; i < P.length; i++) if (P[i][1] - P[i - 1][1] > g) { g = P[i][1] - P[i - 1][1]; split = (P[i][1] + P[i - 1][1]) / 2; }
  return { B: P.filter((p) => p[1] > split), split };
}

export type BodyFrame = { centre: V2; axis: number; height: number; tipSet: V2[] };

/** Body axis = area-weighted endplate-face normal (|x| < 12 mm), centre and
 *  mid height measured along it on the midline slice. */
export function bodyFrame(bones: SkeletonData, name: string): BodyFrame {
  const S = midSlice(bones, name);
  const { B, split } = bodySlice(S);
  const cy = B.reduce((t, p) => t + p[0], 0) / B.length, cz = B.reduce((t, p) => t + p[1], 0) / B.length;
  const zf = Math.max(...B.map((p) => p[1]));
  const b = bones.catalog.find((c) => c.english === name)!;
  const P = bones.positions, I = bones.indices;
  let up: V2 = [1, 0];
  for (let it = 0; it < 4; it++) {
    let sy = 0, sz = 0;
    for (let t = b.i0; t < b.i0 + b.indices; t += 3) {
      const a = (b.v0 + I[t]) * 3, c = (b.v0 + I[t + 1]) * 3, d = (b.v0 + I[t + 2]) * 3;
      const mx = (P[a] + P[c] + P[d]) / 3, my = (P[a + 1] + P[c + 1] + P[d + 1]) / 3, mz = (P[a + 2] + P[c + 2] + P[d + 2]) / 3;
      if (Math.abs(mx) > 0.012 || mz < split + 0.004 || mz > zf - 0.003 || Math.abs(my - cy) > 0.03) continue;
      const e1 = [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]], e2 = [P[d] - P[a], P[d + 1] - P[a + 1], P[d + 2] - P[a + 2]];
      const nx = e1[1] * e2[2] - e1[2] * e2[1], ny = e1[2] * e2[0] - e1[0] * e2[2], nz = e1[0] * e2[1] - e1[1] * e2[0];
      const L = Math.hypot(nx, ny, nz);
      if (L < 1e-14) continue;
      const dot = (ny * up[0] + nz * up[1]) / L;
      if (Math.abs(dot) < Math.cos(Math.PI / 6)) continue;
      const s = dot > 0 ? 1 : -1;
      sy += s * ny; sz += s * nz;
    }
    const L = Math.hypot(sy, sz);
    if (L > 0) up = [sy / L, sz / L];
  }
  const ap: V2 = [-up[1], up[0]];
  const loc = B.map((p) => [(p[0] - cy) * ap[0] + (p[1] - cz) * ap[1], (p[0] - cy) * up[0] + (p[1] - cz) * up[1]]);
  const am = (Math.min(...loc.map((p) => p[0])) + Math.max(...loc.map((p) => p[0]))) / 2;
  const core = loc.filter((p) => Math.abs(p[0] - am) < 0.006);
  const uT = Math.max(...core.filter((p) => p[1] > 0).map((p) => p[1]));
  const uB = Math.min(...core.filter((p) => p[1] < 0).map((p) => p[1]));
  const o = (uT + uB) / 2;
  const centre: V2 = [cy + am * ap[0] + o * up[0], cz + am * ap[1] + o * up[1]];
  // midline vertices (|x| < 8 mm) for the spinous tip
  const tipSet: V2[] = [];
  for (let i = 0; i < b.verts; i++) { const k = (b.v0 + i) * 3; if (Math.abs(P[k]) < 0.008) tipSet.push([P[k + 1], P[k + 2]]); }
  return { centre, axis: Math.atan2(up[1], up[0]), height: uT - uB, tipSet };
}

/** int-legs pelvis map applied to a (y, z) point. */
export function intLegsPelvisMap(apCentre: number): (p: V2) => V2 {
  return (p) => [p[0] + INT_LEGS_PELVIS_LIFT_M, apCentre + (p[1] - apCentre) * INT_LEGS_PELVIS_AP_SCALE];
}

export function pelvisApCentre(bones: SkeletonData): number {
  let z0 = Infinity, z1 = -Infinity;
  for (const n of ["left hip bone", "right hip bone", "sacrum"]) {
    const b = bones.catalog.find((c) => c.english === n);
    if (!b) continue;
    for (let i = 0; i < b.verts; i++) { const z = bones.positions[(b.v0 + i) * 3 + 2]; z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
  }
  return (z0 + z1) / 2;
}

/** S1 cranial endplate: line fit of the sacral base's top edge over the
 *  30 mm behind the promontory. */
export function s1Endplate(S: V2[]): { centre: V2; axis: number } {
  const ymax = Math.max(...S.map((p) => p[0]));
  const T = S.filter((p) => p[0] > ymax - 0.04);
  const zp = Math.max(...T.map((p) => p[1]));
  const bins: V2[] = [];
  for (let z = zp - 0.03; z < zp - 0.002; z += 0.002) {
    const B = T.filter((p) => p[1] >= z && p[1] < z + 0.002);
    if (B.length) bins.push([z + 0.001, Math.max(...B.map((p) => p[0]))]);
  }
  const n = bins.length, mz = bins.reduce((t, b) => t + b[0], 0) / n, my = bins.reduce((t, b) => t + b[1], 0) / n;
  let sxy = 0, sxx = 0;
  for (const b of bins) { sxy += (b[0] - mz) * (b[1] - my); sxx += (b[0] - mz) ** 2; }
  return { centre: [my, mz], axis: -Math.atan(sxy / sxx) };
}

export function rigid(q: ChainPose, p: V2): V2 {
  const c = Math.cos(q.rot), s = Math.sin(q.rot), dy = p[0] - q.from[0], dz = p[1] - q.from[1];
  return [q.to[0] + dy * c - dz * s, q.to[1] + dy * s + dz * c];
}

/* -------------------------------------------------------------- solver */

/**
 * @param bones skeleton with T6 not yet moved (frames are measured here)
 * @param t6Dz  the C–T6 seat's rigid z shift of T6
 * @param skinBack midline back-skin z at a height (null outside)
 */
export function solveSpineChain(bones: SkeletonData, t6Dz: number, skinBack: (y: number) => number | null): SpineChain {
  const N = SPINE_CHAIN_NAMES.length;
  const F = SPINE_CHAIN_NAMES.map((n) => bodyFrame(bones, n));
  F[0] = { ...F[0], centre: [F[0].centre[0], F[0].centre[1] + t6Dz] };
  const t5Axis = bodyFrame(bones, "fifth thoracic vertebra").axis;
  let sac = midSlice(bones, "sacrum");
  let s1 = s1Endplate(sac);
  const pelvisMapped = Math.abs(s1.centre[0] - SPINE_CHAIN_PACKED_S1_Y_M) < 0.002;
  if (pelvisMapped) { const m = intLegsPelvisMap(pelvisApCentre(bones)); sac = sac.map(m); s1 = s1Endplate(sac); }
  const th0 = F.map((f) => f.axis);
  const LLT = (SPINE_CHAIN_LORDOSIS_DEG * Math.PI) / 180;
  const L1 = SPINE_CHAIN_NAMES.indexOf("first lumbar vertebra");
  // parameters: axis[0..N-1], disc delta (m) [0..N-2] (L5/S1 fixed)
  const nP = N + N - 1;
  const unpack = (x: number[]) => ({ axis: x.slice(0, N), discs: SPINE_DISC_M.map((h, i) => (i < N - 1 ? h + x[N + i] : h)) });
  const place = (x: number[]) => {
    const { axis, discs } = unpack(x);
    const poses: ChainPose[] = new Array(N);
    let C: V2 = s1.centre, n = s1.axis;
    for (let i = N - 1; i >= 1; i--) {
      const m = (n + axis[i]) / 2, h = discs[i];
      const inf: V2 = [C[0] + h * Math.cos(m), C[1] + h * Math.sin(m)];
      const t: V2 = [Math.cos(axis[i]), Math.sin(axis[i])], half = F[i].height / 2;
      poses[i] = { name: SPINE_CHAIN_NAMES[i], rot: axis[i] - th0[i], from: [F[i].centre[0], F[i].centre[1] - (i === 0 ? t6Dz : 0)], to: [inf[0] + half * t[0], inf[1] + half * t[1]] };
      C = [inf[0] + F[i].height * t[0], inf[1] + F[i].height * t[1]];
      n = axis[i];
    }
    const t6: V2 = [Math.cos(axis[0]), Math.sin(axis[0])];
    const inf6: V2 = [F[0].centre[0] - (F[0].height / 2) * t6[0], F[0].centre[1] - (F[0].height / 2) * t6[1]];
    const m = (n + axis[0]) / 2;
    const want: V2 = [inf6[0] - discs[0] * Math.cos(m), inf6[1] - discs[0] * Math.sin(m)];
    poses[0] = { name: SPINE_CHAIN_NAMES[0], rot: axis[0] - th0[0], from: [F[0].centre[0], F[0].centre[1] - t6Dz], to: F[0].centre };
    return { poses, res: [C[0] - want[0], C[1] - want[1]] as V2, axis, discs };
  };
  const depthOf = (q: ChainPose, i: number) => {
    let tip: V2 = [0, Infinity];
    for (const p of F[i].tipSet) { const r = rigid(q, p); if (r[1] < tip[1]) tip = r; }
    const b = skinBack(tip[0]);
    return b === null ? 0.02 : tip[1] - b;
  };
  const resid = (x: number[]) => {
    const P = place(x), { axis } = P, r: number[] = [P.res[0] / JOIN_TOL_M, P.res[1] / JOIN_TOL_M];
    for (let i = 0; i < N; i++) r.push((axis[i] - th0[i]) / (i === 0 ? PRIOR_T6_RAD : PRIOR_ORIENT_RAD));
    const full = [t5Axis, ...axis, s1.axis];
    for (let i = 1; i < full.length - 1; i++) r.push((full[i + 1] - 2 * full[i] + full[i - 1]) / SMOOTH_RAD);
    r.push((s1.axis - axis[L1] - LLT) / LORDOSIS_RAD);
    for (let i = 0; i < N - 1; i++) r.push(x[N + i] / SPINE_DISC_SD_M[i]);
    for (let i = 1; i < N; i++) {
      const d = depthOf(P.poses[i], i);
      r.push((d - SPINE_CHAIN_TIP_DEPTH_M[i - 1]) / DEPTH_TOL_M);
      r.push(Math.max(0, SPINE_CHAIN_TIP_MIN_M - d) / 0.001);
    }
    return r;
  };
  const cost = (r: number[]) => r.reduce((t, v) => t + v * v, 0);
  let x = [...th0, ...new Array(N - 1).fill(0)];
  let r = resid(x), c = cost(r), lam = 1e-2;
  for (let it = 0; it < 120; it++) {
    const J: number[][] = [];
    for (let k = 0; k < nP; k++) {
      const e = k < N ? 1e-5 : 1e-6;
      const x2 = x.slice(); x2[k] += e;
      const r2 = resid(x2);
      J.push(r2.map((v, j) => (v - r[j]) / e));
    }
    const A = J.map((a, i) => J.map((b, j) => a.reduce((t, v, q) => t + v * b[q], 0) + (i === j ? lam : 0)));
    const g = J.map((a) => a.reduce((t, v, q) => t + v * r[q], 0));
    const M = A.map((row, i) => [...row, -g[i]]);
    for (let i = 0; i < nP; i++) {
      let p = i;
      for (let j = i + 1; j < nP; j++) if (Math.abs(M[j][i]) > Math.abs(M[p][i])) p = j;
      [M[i], M[p]] = [M[p], M[i]];
      for (let j = 0; j < nP; j++) if (j !== i) { const f = M[j][i] / M[i][i]; for (let q = i; q <= nP; q++) M[j][q] -= f * M[i][q]; }
    }
    const x2 = x.map((v, k) => v + M[k][nP] / M[k][k]);
    const r2 = resid(x2), c2 = cost(r2);
    if (c2 < c) { x = x2; r = r2; lam = Math.max(lam * 0.4, 1e-6); if (c - c2 < 1e-9 * c) break; c = c2; } else lam *= 4;
  }
  const P = place(x);
  return {
    poses: P.poses, axis: P.axis, s1Axis: s1.axis, s1: s1.centre, discs: P.discs,
    lordosisDeg: ((s1.axis - P.axis[L1]) * 180) / Math.PI,
    tipDepth: P.poses.map((q, i) => (i === 0 ? NaN : depthOf(q, i))),
    joinResidual: P.res, pelvisMapped,
  };
}
