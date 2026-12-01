/**
 * Hip joint seat (display time, before the leg pose seat).
 *
 * The packer's regional female fit gave the femur and the hip bone
 * different displacement fields at the hip: in the packed skeleton the
 * femoral head centre sits ~52 mm lateral / ~9 mm high of its socket
 * (head-to-hip gap 15.8 mm L, 12.4 mm R; official BodyParts3D 4.0
 * 0.4 / 1.0 mm). hip-joint-seat.json (scripts/build-hip-joint-seat.py)
 * carries where the head belongs: the official head centre mapped by the
 * packed HIP BONE's own affine (official head -> acetabulum 1.8 mm).
 *
 * 1. Pelvis: the hip bones and the sacrum move up PELVIS_SHIFT_M (+10 mm)
 *    and their antero-posterior depth is scaled by PELVIS_AP_SCALE (0.94)
 *    about the pelvis' own AP centre. Measured against the MakeHuman
 *    skin the packed pelvis was wedged front-to-back: ischial
 *    tuberosities 2.1 / 2.0 mm and the sacral apex 3.7 mm out of the
 *    back skin while the pubic body touched the mons skin (1.9 mm inside,
 *    out once lifted). The packer's own hip-bone affine (official ->
 *    packed) stretches AP by 1.173 (singular values 1.173 / 1.016 /
 *    0.989); 0.94 takes that back to 1.10, still deeper than the official
 *    bone, and leaves the pubis >= 5 mm and the back >= 5 mm inside.
 *    The lift closes the L5-S1 vertical gap from 22 mm to a 12 mm disc
 *    space. Bone shapes are otherwise untouched (one affine map).
 * 2. Femur: swung about its knee centre onto the (shifted) socket. The
 *    distal end (condyles) keeps its seat on the tibia; the swing angle
 *    ramps in smoothly over the distal shaft (smoothstep of the height
 *    fraction T0..T1), so the condyles stay level and the shaft takes
 *    the head's obliquity (the female femoral obliquity). A uniform axial
 *    factor (<1.5 %) along the knee->socket line makes the head centre land
 *    exactly on the target.
 * 3. Soft tissue (pelvic and thigh muscles, pelvic organs) follows by the
 *    same bones: a smooth field blends the pelvis map, each femur's
 *    swing and zero (every other bone) by inverse distance to each bone
 *    group, sampled on an 8 mm grid and trilinearly interpolated, so
 *    attachments move with their bone and nothing tears.
 * No geometry is added; all bones keep their vertex sets.
 */
import type { SkeletonData } from "./bp3d-bones.ts";
import type { MusclesData } from "./bp3d-muscles.ts";
import type { OrgansData } from "./hra-organs.ts";

type V3 = [number, number, number];
export type HipJointSeatFile = {
  sides: Record<"L" | "R", { head_target_m: number[]; acetabulum_centre_m: number[] }>;
};
export type HipJointSide = {
  knee: V3; head: V3; headR: number; target: V3; acetabulum: V3;
  axis: V3; angle: number; dir: V3; scale: number; kneeY: number; headY: number;
};
export type HipJointSeat = { shift: V3; apScale: number; apCentre: number; L: HipJointSide; R: HipJointSide };

/** The pelvis map: lift + AP depth factor about the pelvis' AP centre. */
export function pelvisPoint(seat: Pick<HipJointSeat, "shift" | "apScale" | "apCentre">, x: number, y: number, z: number): V3 {
  return [x + seat.shift[0], y + seat.shift[1], seat.apCentre + (z - seat.apCentre) * seat.apScale + seat.shift[2]];
}

export const PELVIS_SHIFT_M: V3 = [0, 0.01, 0];
/** AP depth factor of the pelvis about its own AP centre (see header). */
export const PELVIS_AP_SCALE = 0.94;
export const PELVIS_BONES = ["left hip bone", "right hip bone", "sacrum"] as const;
const FEMUR = { L: "left femur", R: "right femur" } as const;
/** Swing ramp over the femur's knee->head height fraction. */
export const SWING_T0 = 0.08;
export const SWING_T1 = 0.45;

export const HIP_JOINT_SEAT_URL = "/bones/hip-joint-seat.json";
export async function loadHipJointSeat(url = HIP_JOINT_SEAT_URL): Promise<HipJointSeatFile> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`hip joint seat ${r.status}`);
  return r.json();
}

function boneVerts(skel: SkeletonData, english: string): number[][] {
  const b = skel.catalog.find((e) => e.english === english);
  if (!b) throw new Error(`hip joint seat: no bone ${english}`);
  const out: number[][] = [];
  for (let i = 0; i < b.verts; i++) {
    const o = (b.v0 + i) * 3;
    out.push([skel.positions[o]!, skel.positions[o + 1]!, skel.positions[o + 2]!]);
  }
  return out;
}

/** Algebraic least-squares sphere. */
export function fitSphere(P: number[][]): { c: V3; R: number } {
  const N = Array.from({ length: 4 }, () => [0, 0, 0, 0]);
  const r = [0, 0, 0, 0];
  for (const p of P) {
    const a = [2 * p[0]!, 2 * p[1]!, 2 * p[2]!, 1];
    const b = p[0]! ** 2 + p[1]! ** 2 + p[2]! ** 2;
    for (let j = 0; j < 4; j++) { r[j]! += a[j]! * b; for (let k = 0; k < 4; k++) N[j]![k]! += a[j]! * a[k]!; }
  }
  for (let i = 0; i < 4; i++) {
    let m = i;
    for (let j = i + 1; j < 4; j++) if (Math.abs(N[j]![i]!) > Math.abs(N[m]![i]!)) m = j;
    [N[i], N[m]] = [N[m]!, N[i]!]; [r[i], r[m]] = [r[m]!, r[i]!];
    for (let j = 0; j < 4; j++) if (j !== i) {
      const f = N[j]![i]! / N[i]![i]!;
      for (let k = 0; k < 4; k++) N[j]![k]! -= f * N[i]![k]!;
      r[j]! -= f * r[i]!;
    }
  }
  const c: V3 = [r[0]! / N[0]![0]!, r[1]! / N[1]![1]!, r[2]! / N[2]![2]!];
  return { c, R: Math.sqrt(r[3]! / N[3]![3]! + c[0] ** 2 + c[1] ** 2 + c[2] ** 2) };
}

/** Femoral head sphere: medial top 6 cm, then verts within 4 mm of the sphere. */
export function femoralHeadSphere(fem: number[][], side: "L" | "R"): { c: V3; R: number } {
  const sgn = side === "L" ? 1 : -1;
  const ymax = Math.max(...fem.map((p) => p[1]!));
  const top = fem.filter((p) => p[1]! > ymax - 0.06);
  const xs = top.map((p) => p[0]! * sgn).sort((a, b) => a - b);
  const xm = xs[Math.floor(xs.length * 0.35)]!;
  let s = fitSphere(top.filter((p) => p[0]! * sgn < xm));
  for (let it = 0; it < 3; it++) {
    const shell = fem.filter((p) => Math.abs(Math.hypot(p[0]! - s.c[0], p[1]! - s.c[1], p[2]! - s.c[2]) - s.R) < 0.004);
    s = fitSphere(shell);
  }
  return s;
}

function smooth01(t: number): number {
  const u = Math.min(1, Math.max(0, t));
  return u * u * (3 - 2 * u);
}

export function rotate(p: readonly number[], pivot: V3, k: V3, a: number): V3 {
  const vx = p[0]! - pivot[0], vy = p[1]! - pivot[1], vz = p[2]! - pivot[2];
  const c = Math.cos(a), s = Math.sin(a), d = k[0] * vx + k[1] * vy + k[2] * vz;
  return [
    pivot[0] + vx * c + (k[1] * vz - k[2] * vy) * s + k[0] * d * (1 - c),
    pivot[1] + vy * c + (k[2] * vx - k[0] * vz) * s + k[1] * d * (1 - c),
    pivot[2] + vz * c + (k[0] * vy - k[1] * vx) * s + k[2] * d * (1 - c),
  ];
}

export function computeHipJointSeat(
  skel: SkeletonData, file: HipJointSeatFile, shift: V3 = PELVIS_SHIFT_M, apScale = PELVIS_AP_SCALE,
): HipJointSeat {
  let z0 = Infinity, z1 = -Infinity;
  for (const n of PELVIS_BONES) for (const p of boneVerts(skel, n)) { z0 = Math.min(z0, p[2]!); z1 = Math.max(z1, p[2]!); }
  const pel = { shift, apScale, apCentre: (z0 + z1) / 2 };
  const side = (s: "L" | "R"): HipJointSide => {
    const fem = boneVerts(skel, FEMUR[s]);
    const ymin = Math.min(...fem.map((p) => p[1]!));
    const bot = fem.filter((p) => p[1]! < ymin + 0.035);
    const knee = [0, 1, 2].map((a) => bot.reduce((t, p) => t + p[a]!, 0) / bot.length) as V3;
    const h = femoralHeadSphere(fem, s);
    const f = file.sides[s];
    const target = pelvisPoint(pel, f.head_target_m[0]!, f.head_target_m[1]!, f.head_target_m[2]!);
    const acetabulum = pelvisPoint(pel, f.acetabulum_centre_m[0]!, f.acetabulum_centre_m[1]!, f.acetabulum_centre_m[2]!);
    const u = [0, 1, 2].map((a) => h.c[a]! - knee[a]!), v = [0, 1, 2].map((a) => target[a]! - knee[a]!);
    const lu = Math.hypot(u[0]!, u[1]!, u[2]!), lv = Math.hypot(v[0]!, v[1]!, v[2]!);
    const ax = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
    const la = Math.hypot(ax[0]!, ax[1]!, ax[2]!);
    const angle = Math.atan2(la, u[0]! * v[0]! + u[1]! * v[1]! + u[2]! * v[2]!);
    return {
      knee, head: h.c, headR: h.R, target, acetabulum,
      axis: la > 1e-12 ? (ax.map((x) => x / la) as V3) : [0, 0, 1],
      angle, dir: v.map((x) => x / lv) as V3, scale: lv / lu, kneeY: knee[1], headY: h.c[1],
    };
  };
  return { ...pel, L: side("L"), R: side("R") };
}

/** Femur map: swing about the knee ramped over the distal shaft, then the axial factor. */
export function hipFemurPoint(s: HipJointSide, x: number, y: number, z: number): V3 {
  const t = (y - s.kneeY) / (s.headY - s.kneeY);
  const a = s.angle * smooth01((t - SWING_T0) / (SWING_T1 - SWING_T0));
  const r = rotate([x, y, z], s.knee, s.axis, a);
  const along = (r[0] - s.knee[0]) * s.dir[0] + (r[1] - s.knee[1]) * s.dir[1] + (r[2] - s.knee[2]) * s.dir[2];
  const e = (s.scale - 1) * along;
  return [r[0] + e * s.dir[0], r[1] + e * s.dir[1], r[2] + e * s.dir[2]];
}

export function applyHipJointSeatToSkeleton(skel: SkeletonData, seat: HipJointSeat): SkeletonData {
  const positions = skel.positions.slice();
  for (const b of skel.catalog) {
    const pel = (PELVIS_BONES as readonly string[]).includes(b.english);
    const side = b.english === FEMUR.L ? seat.L : b.english === FEMUR.R ? seat.R : null;
    if (!pel && !side) continue;
    for (let i = 0; i < b.verts; i++) {
      const o = (b.v0 + i) * 3;
      if (pel) {
        const r = pelvisPoint(seat, positions[o]!, positions[o + 1]!, positions[o + 2]!);
        positions[o] = r[0]; positions[o + 1] = r[1]; positions[o + 2] = r[2];
      } else {
        const r = hipFemurPoint(side!, positions[o]!, positions[o + 1]!, positions[o + 2]!);
        positions[o] = r[0]; positions[o + 1] = r[1]; positions[o + 2] = r[2];
      }
    }
  }
  return { ...skel, positions };
}

/* ------------------------------------------------------- soft-tissue field */

const CELL = 0.008;
const BOX_MIN: V3 = [-0.32, 0.36, -0.24];
const BOX_MAX: V3 = [0.32, 1.12, 0.26];
const EPS = 0.004;
const ARM_JOINT_RE = /^(shoulder|elbow|wrist|neck|head)/;

export type HipTissueField = { n: [number, number, number]; delta: Float32Array };

/**
 * Displacement grid: each node blends the pelvis map, each femur's own
 * map and zero (every other bone) with weights 1 / (d_group + 4 mm)^3,
 * d_group = chamfer distance to that bone group's vertices (packed,
 * pre-seat skeleton; arm / head bones excluded: the hands hang beside
 * the thighs and must not hold the thigh muscles back).
 */
export function buildHipTissueField(skel: SkeletonData, seat: HipJointSeat): HipTissueField {
  const n: [number, number, number] = [0, 1, 2].map((a) => Math.ceil((BOX_MAX[a]! - BOX_MIN[a]!) / CELL) + 1) as [number, number, number];
  const N = n[0] * n[1] * n[2];
  const groups = 4; // 0 pelvis, 1 femur L, 2 femur R, 3 other
  const dist = Array.from({ length: groups }, () => new Float32Array(N).fill(1e3));
  const idx = (i: number, j: number, k: number) => (i * n[1] + j) * n[2] + k;
  for (const b of skel.catalog) {
    // arms hang beside the thighs: their bones are not soft-tissue anchors here
    if (ARM_JOINT_RE.test(b.joint)) continue;
    const g = (PELVIS_BONES as readonly string[]).includes(b.english) ? 0 : b.english === FEMUR.L ? 1 : b.english === FEMUR.R ? 2 : 3;
    const D = dist[g]!;
    for (let v = 0; v < b.verts; v++) {
      const o = (b.v0 + v) * 3;
      const p = [skel.positions[o]!, skel.positions[o + 1]!, skel.positions[o + 2]!];
      const i = Math.round((p[0]! - BOX_MIN[0]) / CELL), j = Math.round((p[1]! - BOX_MIN[1]) / CELL), k = Math.round((p[2]! - BOX_MIN[2]) / CELL);
      if (i < 0 || j < 0 || k < 0 || i >= n[0] || j >= n[1] || k >= n[2]) continue;
      const q = idx(i, j, k);
      const d = Math.hypot(p[0]! - (BOX_MIN[0] + i * CELL), p[1]! - (BOX_MIN[1] + j * CELL), p[2]! - (BOX_MIN[2] + k * CELL));
      if (d < D[q]!) D[q] = d;
    }
  }
  // two-pass chamfer (26-neighbour, Euclidean steps)
  const off: [number, number, number, number][] = [];
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) {
    if (a === 0 && b === 0 && c === 0) continue;
    const fwd = a < 0 || (a === 0 && (b < 0 || (b === 0 && c < 0)));
    if (fwd) off.push([a, b, c, Math.hypot(a, b, c) * CELL]);
  }
  for (const D of dist) {
    for (let pass = 0; pass < 2; pass++) {
      const sgn = pass === 0 ? 1 : -1;
      for (let ii = 0; ii < n[0]; ii++) for (let jj = 0; jj < n[1]; jj++) for (let kk = 0; kk < n[2]; kk++) {
        const i = pass === 0 ? ii : n[0] - 1 - ii, j = pass === 0 ? jj : n[1] - 1 - jj, k = pass === 0 ? kk : n[2] - 1 - kk;
        const q = idx(i, j, k);
        let best = D[q]!;
        for (const [a, b, c, w] of off) {
          const i2 = i + sgn * a, j2 = j + sgn * b, k2 = k + sgn * c;
          if (i2 < 0 || j2 < 0 || k2 < 0 || i2 >= n[0] || j2 >= n[1] || k2 >= n[2]) continue;
          const d = D[idx(i2, j2, k2)]! + w;
          if (d < best) best = d;
        }
        D[q] = best;
      }
    }
  }
  const delta = new Float32Array(N * 3);
  for (let i = 0; i < n[0]; i++) for (let j = 0; j < n[1]; j++) for (let k = 0; k < n[2]; k++) {
    const q = idx(i, j, k);
    const x = BOX_MIN[0] + i * CELL, y = BOX_MIN[1] + j * CELL, z = BOX_MIN[2] + k * CELL;
    const w = dist.map((D) => 1 / (D[q]! + EPS) ** 3);
    const fl = hipFemurPoint(seat.L, x, y, z), fr = hipFemurPoint(seat.R, x, y, z), pp = pelvisPoint(seat, x, y, z);
    const W = w[0]! + w[1]! + w[2]! + w[3]!;
    for (let a = 0; a < 3; a++) {
      const p = a === 0 ? x : a === 1 ? y : z;
      delta[q * 3 + a] = (w[0]! * (pp[a]! - p) + w[1]! * (fl[a]! - p) + w[2]! * (fr[a]! - p)) / W;
    }
  }
  return { n, delta };
}

export function sampleHipTissueField(f: HipTissueField, x: number, y: number, z: number): V3 {
  const g = [(x - BOX_MIN[0]) / CELL, (y - BOX_MIN[1]) / CELL, (z - BOX_MIN[2]) / CELL];
  for (let a = 0; a < 3; a++) {
    if (g[a]! < 0 || g[a]! > f.n[a]! - 1) return [0, 0, 0];
  }
  const i = Math.min(f.n[0] - 2, Math.floor(g[0]!)), j = Math.min(f.n[1] - 2, Math.floor(g[1]!)), k = Math.min(f.n[2] - 2, Math.floor(g[2]!));
  const u = g[0]! - i, v = g[1]! - j, w = g[2]! - k;
  const out: V3 = [0, 0, 0];
  for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) for (let c = 0; c < 2; c++) {
    const wt = (a ? u : 1 - u) * (b ? v : 1 - v) * (c ? w : 1 - w);
    if (wt === 0) continue;
    const q = (((i + a) * f.n[1] + (j + b)) * f.n[2] + (k + c)) * 3;
    out[0] += wt * f.delta[q]!; out[1] += wt * f.delta[q + 1]!; out[2] += wt * f.delta[q + 2]!;
  }
  return out;
}

/** Joints whose soft tissue lives around the pelvis / thighs. */
export const HIP_TISSUE_JOINTS = new Set(["pelvis", "lumbar", "hipL", "hipR", "kneeL", "kneeR"]);

function moveEntries<T extends { positions: Float32Array; catalog: { joint: string; v0: number; verts: number }[] }>(
  data: T, field: HipTissueField,
): T {
  const positions = data.positions.slice();
  for (const e of data.catalog) {
    if (!HIP_TISSUE_JOINTS.has(e.joint)) continue;
    for (let i = 0; i < e.verts; i++) {
      const o = (e.v0 + i) * 3;
      const d = sampleHipTissueField(field, positions[o]!, positions[o + 1]!, positions[o + 2]!);
      positions[o] += d[0]; positions[o + 1] += d[1]; positions[o + 2] += d[2];
    }
  }
  return { ...data, positions };
}

export function applyHipJointSeatToMuscles(m: MusclesData, field: HipTissueField): MusclesData {
  return moveEntries(m, field);
}

export function applyHipJointSeatToOrgans(o: OrgansData, field: HipTissueField): OrgansData {
  return moveEntries(o, field);
}
