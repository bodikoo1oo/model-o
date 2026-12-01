/**
 * Neck girth field (mirror of scripts/mh_neck_girth.py).
 *
 * build-mh-skin.py bakes a smooth radial field into the MakeHuman neck band
 * so the ANSUR II neck tape (plane through y 1.403 m, z 0.03 m, perpendicular
 * to the C7–C3 axis, below the laryngeal prominence) reads the ANSUR II female
 * mean 329.8 mm (Gordon et al. 2014) instead of 289.7 mm. The constants
 * here mirror the Python field (neck-girth.test.ts checks them against the
 * skin meta `neck_field`); seatNeckMusclesUnderSkin then holds the
 * superficial neck muscles (SCM, trapezius, levator scapulae, platysma,
 * splenius, infrahyoids) under the thicker neck skin with no air gap.
 */
import type { MusclesData } from "./bp3d-muscles.ts";
import type { MakeHumanSkinData } from "./mh-skin.ts";

const AX = [0, 1.4354 - 1.3818, 0.036 - 0.0239];
const AXN = Math.hypot(AX[0], AX[1], AX[2]);
export const NECK_ORIGIN: readonly [number, number, number] = [0, 1.403, 0.03];
export const NECK_AXIS: readonly [number, number, number] = [AX[0] / AXN, AX[1] / AXN, AX[2] / AXN];
/** In-plane front direction (toward +z). */
export const NECK_FRONT: readonly [number, number, number] = [0, -NECK_AXIS[2], NECK_AXIS[1]];

export const NECK_PROFILE_DEG = [0, 30, 60, 90, 120, 150, 180];
export const NECK_PROFILE_W = [0.35, 0.55, 0.85, 1.0, 1.0, 0.9, 0.8];
export const NECK_BAND_LO: readonly [number, number] = [-0.05, -0.022];
export const NECK_BAND_HI_FRONT: readonly [number, number] = [0.012, 0.03];
export const NECK_BAND_HI_BACK: readonly [number, number] = [0.045, 0.085];
export const NECK_RADIAL: readonly [number, number] = [0.065, 0.085];
/** Scale solved by build-mh-skin.py (skin meta neck_field.scale_m). */
export const NECK_FIELD_SCALE_M = 0.0096;
const smooth = (t: number) => {
  const u = Math.min(1, Math.max(0, t));
  return u * u * (3 - 2 * u);
};

export function neckFrame(x: number, y: number, z: number) {
  const dx = x - NECK_ORIGIN[0], dy = y - NECK_ORIGIN[1], dz = z - NECK_ORIGIN[2];
  const t = dx * NECK_AXIS[0] + dy * NECK_AXIS[1] + dz * NECK_AXIS[2];
  const rx = dx - t * NECK_AXIS[0], ry = dy - t * NECK_AXIS[1], rz = dz - t * NECK_AXIS[2];
  const u = rx, v = ry * NECK_FRONT[1] + rz * NECK_FRONT[2];
  const r = Math.hypot(u, v);
  return { t, r, th: Math.atan2(u, v), rad: [rx, ry, rz] as [number, number, number] };
}

export function neckProfile(th: number): number {
  const a = (Math.abs(th) * 180) / Math.PI;
  for (let i = 1; i < NECK_PROFILE_DEG.length; i++) {
    if (a <= NECK_PROFILE_DEG[i]) {
      const f = (a - NECK_PROFILE_DEG[i - 1]) / (NECK_PROFILE_DEG[i] - NECK_PROFILE_DEG[i - 1]);
      return NECK_PROFILE_W[i - 1] + f * (NECK_PROFILE_W[i] - NECK_PROFILE_W[i - 1]);
    }
  }
  return NECK_PROFILE_W[NECK_PROFILE_W.length - 1];
}

export function neckBand(t: number, th: number): number {
  const lo = smooth((t - NECK_BAND_LO[0]) / (NECK_BAND_LO[1] - NECK_BAND_LO[0]));
  const back = 0.5 * (1 - Math.cos(th));
  const h0 = NECK_BAND_HI_FRONT[0] + back * (NECK_BAND_HI_BACK[0] - NECK_BAND_HI_FRONT[0]);
  const h1 = NECK_BAND_HI_FRONT[1] + back * (NECK_BAND_HI_BACK[1] - NECK_BAND_HI_FRONT[1]);
  return lo * (1 - smooth((t - h0) / (h1 - h0)));
}

/** Radial displacement (m) of the skin field at a point, head weight 0. */
export function neckFieldDisplacement(x: number, y: number, z: number, scale = NECK_FIELD_SCALE_M): [number, number, number] {
  const { t, r, th, rad } = neckFrame(x, y, z);
  if (r < 1e-6 || Math.abs(x) >= 0.08) return [0, 0, 0];
  const w = scale * neckProfile(th) * neckBand(t, th) * (1 - smooth((r - NECK_RADIAL[0]) / (NECK_RADIAL[1] - NECK_RADIAL[0])));
  return [(w * rad[0]) / r, (w * rad[1]) / r, (w * rad[2]) / r];
}

/** ANSUR II neck tape (m): convex hull perimeter of the skin section by the
 *  plane through NECK_ORIGIN perpendicular to the C7–C3 axis. */
export function neckTapeGirth(skin: MakeHumanSkinData): number {
  const p = skin.positions, I = skin.indices, pts: [number, number][] = [];
  const sd = (k: number) => (p[k] - NECK_ORIGIN[0]) * NECK_AXIS[0] + (p[k + 1] - NECK_ORIGIN[1]) * NECK_AXIS[1] + (p[k + 2] - NECK_ORIGIN[2]) * NECK_AXIS[2];
  for (let t = 0; t < I.length; t += 3) {
    const v = [I[t] * 3, I[t + 1] * 3, I[t + 2] * 3], d = v.map(sd);
    for (let e = 0; e < 3; e++) {
      const a = v[e], b = v[(e + 1) % 3], da = d[e], db = d[(e + 1) % 3];
      if ((da < 0) === (db < 0)) continue;
      const f = da / (da - db);
      const x = p[a] + f * (p[b] - p[a]), y = p[a + 1] + f * (p[b + 1] - p[a + 1]), z = p[a + 2] + f * (p[b + 2] - p[a + 2]);
      const q = neckFrame(x, y, z);
      if (q.r > 0.08 || Math.abs(x) > 0.08) continue;
      pts.push([x, (y - NECK_ORIGIN[1]) * NECK_FRONT[1] + (z - NECK_ORIGIN[2]) * NECK_FRONT[2]]);
    }
  }
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: number[], a: number[], b: number[]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo: [number, number][] = [], hi: [number, number][] = [];
  for (const q of pts) { while (lo.length > 1 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (const q of pts.slice().reverse()) { while (hi.length > 1 && cross(hi[hi.length - 2], hi[hi.length - 1], q) <= 0) hi.pop(); hi.push(q); }
  const H = lo.slice(0, -1).concat(hi.slice(0, -1));
  let L = 0;
  for (let i = 0; i < H.length; i++) L += Math.hypot(H[(i + 1) % H.length][0] - H[i][0], H[(i + 1) % H.length][1] - H[i][1]);
  return L;
}

/* ------------------------------------------------ neck muscle shell seat */

/** Superficial neck layer whose outer face is held under the skin. */
export const NECK_SHELL_RE = /^(sternocleidomastoid|trapezius|levator_scapulae|splenius_capitis|splenius_cervicis|omohyoid)_/;
/** Not moved by the shell field: the platysma has its own subcutaneous seat
 *  (seatPlatysmaUnderSkin), the infrahyoid straps ride with the larynx
 *  (wrapLarynxWithInfrahyoids) and the intrinsic laryngeal muscles with
 *  their cartilages (carryIntrinsicLarynx, head-follow.ts). */
export const NECK_SHELL_SKIP_RE = /^(platysma|sternohyoid|sternothyroid|thyrohyoid|thyro_arytenoid|vocalis|lateral_crico_arytenoid|posterior_crico_arytenoid|oblique_arytenoid|transverse_arytenoid|aryepiglotticus|oblique_part_of_cricothyroid|straight_part_of_cricothyroid)(_|$)/;
/** Skin surface → superficial fascia, lateral neck, women: 3.71 ± 0.55 mm,
 *  range 2.0–5.0 mm (Frank, Cotofana et al., J Drugs Dermatol 19(1), 2020,
 *  US 15 MHz, 5 cm below the mandible). Front and sides keep the outer
 *  muscle face 2.0–5.0 mm under the skin. */
export const NECK_COVER_SIDE_M: readonly [number, number] = [0.002, 0.005];
/** Posterior midline subcutaneous fat (axial T2 MRI, 349 adults,
 *  Medicine 2023, PMC10662907): C3 9.40 ± 4.25, C5 13.66 ± 7.63,
 *  C7 19.37 ± 7.84 mm; the back window is mean ± SD at each level, placed
 *  at the level's height t on the neck axis. */
export const NECK_SFTT_BACK: readonly { t: number; lo: number; hi: number }[] = [
  { t: -0.023, lo: 0.01153, hi: 0.02721 }, // C7
  { t: 0.006, lo: 0.00603, hi: 0.02129 }, // C5
  { t: 0.034, lo: 0.00515, hi: 0.01365 }, // C3
];
const GRID_T0 = -0.05, GRID_DT = 0.005, GRID_NT = 29, GRID_NTH = 36;
/** Seat band on the neck axis: fade in from the neck base, out toward the
 *  jaw (front) / occiput (back); rays that meet the shoulder slope (skin
 *  radius > 70 mm) are left alone. */
const SEAT_LO: readonly [number, number] = [-0.045, -0.032];
const SEAT_HI_FRONT = 0.02, SEAT_HI_BACK = 0.08, SEAT_HI_FADE = 0.012;
const SEAT_R: readonly [number, number] = [0.07, 0.08];

function interpT(t: number, key: "lo" | "hi"): number {
  const S = NECK_SFTT_BACK;
  if (t <= S[0].t) return S[0][key];
  for (let i = 1; i < S.length; i++) if (t <= S[i].t) {
    const f = (t - S[i - 1].t) / (S[i].t - S[i - 1].t);
    return S[i - 1][key] + f * (S[i][key] - S[i - 1][key]);
  }
  return S[S.length - 1][key];
}

/** Window [lo, hi] (m) of skin → outer muscle face at (t, θ). */
export function neckCoverWindow(t: number, th: number): [number, number] {
  const b = smooth((Math.abs(th) - (2 * Math.PI) / 3) / (Math.PI / 3));
  return [
    NECK_COVER_SIDE_M[0] + b * (interpT(t, "lo") - NECK_COVER_SIDE_M[0]),
    NECK_COVER_SIDE_M[1] + b * (interpT(t, "hi") - NECK_COVER_SIDE_M[1]),
  ];
}

function rayDir(t: number, th: number): { o: [number, number, number]; d: [number, number, number] } {
  const s = Math.sin(th), c = Math.cos(th);
  return {
    o: [NECK_ORIGIN[0] + t * NECK_AXIS[0], NECK_ORIGIN[1] + t * NECK_AXIS[1], NECK_ORIGIN[2] + t * NECK_AXIS[2]],
    d: [s + c * NECK_FRONT[0], c * NECK_FRONT[1], c * NECK_FRONT[2]],
  };
}

/** Skin radius (m) from the neck axis on the (t, θ) grid: nearest crossing. */
export function neckSkinRadii(skin: MakeHumanSkinData): Float32Array {
  const p = skin.positions, I = skin.indices, tris: number[] = [];
  for (let k = 0; k < I.length; k += 3) {
    const a = I[k] * 3, b = I[k + 1] * 3, c = I[k + 2] * 3;
    const y = (p[a + 1] + p[b + 1] + p[c + 1]) / 3;
    if (y < 1.25 || y > 1.6 || Math.abs((p[a] + p[b] + p[c]) / 3) > 0.15) continue;
    tris.push(a, b, c);
  }
  const R = new Float32Array(GRID_NT * GRID_NTH).fill(-1);
  for (let i = 0; i < GRID_NT; i++) {
    for (let j = 0; j < GRID_NTH; j++) {
      const th = -Math.PI + ((j + 0.5) * 2 * Math.PI) / GRID_NTH;
      const { o, d } = rayDir(GRID_T0 + i * GRID_DT, th);
      let best = Infinity;
      for (let k = 0; k < tris.length; k += 3) {
        const a = tris[k], b = tris[k + 1], c = tris[k + 2];
        const e1x = p[b] - p[a], e1y = p[b + 1] - p[a + 1], e1z = p[b + 2] - p[a + 2];
        const e2x = p[c] - p[a], e2y = p[c + 1] - p[a + 1], e2z = p[c + 2] - p[a + 2];
        const px = d[1] * e2z - d[2] * e2y, py = d[2] * e2x - d[0] * e2z, pz = d[0] * e2y - d[1] * e2x;
        const det = e1x * px + e1y * py + e1z * pz;
        if (Math.abs(det) < 1e-14) continue;
        const inv = 1 / det;
        const tx = o[0] - p[a], ty = o[1] - p[a + 1], tz = o[2] - p[a + 2];
        const u = (tx * px + ty * py + tz * pz) * inv;
        if (u < 0 || u > 1) continue;
        const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x;
        const v = (d[0] * qx + d[1] * qy + d[2] * qz) * inv;
        if (v < 0 || u + v > 1) continue;
        const h = (e2x * qx + e2y * qy + e2z * qz) * inv;
        if (h > 1e-6 && h < best) best = h;
      }
      if (best < 0.2) R[i * GRID_NTH + j] = best;
    }
  }
  return R;
}

function gridCoord(t: number, th: number) {
  const fi = (t - GRID_T0) / GRID_DT;
  const fj = ((th + Math.PI) * GRID_NTH) / (2 * Math.PI) - 0.5;
  const i0 = Math.max(0, Math.min(GRID_NT - 2, Math.floor(fi)));
  const ti = Math.max(0, Math.min(1, fi - i0));
  const j0 = Math.floor(fj), tj = fj - j0;
  const jm = (j: number) => ((j % GRID_NTH) + GRID_NTH) % GRID_NTH;
  return { i0, ti, ja: jm(j0), jb: jm(j0 + 1), tj };
}

function sampleGrid(G: Float32Array, t: number, th: number): number {
  const { i0, ti, ja, jb, tj } = gridCoord(t, th);
  const g = (i: number, j: number) => G[i * GRID_NTH + j];
  return (1 - ti) * ((1 - tj) * g(i0, ja) + tj * g(i0, jb)) + ti * ((1 - tj) * g(i0 + 1, ja) + tj * g(i0 + 1, jb));
}

function seatFade(t: number, th: number, R: number): number {
  const back = 0.5 * (1 - Math.cos(th));
  const hi = SEAT_HI_FRONT + back * (SEAT_HI_BACK - SEAT_HI_FRONT);
  return smooth((t - SEAT_LO[0]) / (SEAT_LO[1] - SEAT_LO[0])) * (1 - smooth((t - hi) / SEAT_HI_FADE)) * (1 - smooth((R - SEAT_R[0]) / (SEAT_R[1] - SEAT_R[0])));
}

/**
 * Hold the superficial neck layer (NECK_SHELL_RE) between the cited cover
 * window under the skin: outer face too close or outside → pulled in, too
 * far (air gap) → carried out. One smooth radial shell field Δ(t, θ) on the
 * neck axis grid ([1 2 1] smoothed, three passes), applied depth-graded to
 * every non-head muscle so the layers under the shell move with it and the
 * deep neck (r < half the shell radius) stays on the column.
 */
export function seatNeckMusclesUnderSkin(data: MusclesData, skin: MakeHumanSkinData, passes = 3): MusclesData {
  const R = neckSkinRadii(skin);
  const positions = data.positions.slice();
  const N = GRID_NT * GRID_NTH;
  const idx: number[] = [];
  const shell: boolean[] = [];
  for (const mu of data.catalog) {
    if (mu.joint === "head" || NECK_SHELL_SKIP_RE.test(mu.id)) continue;
    const sh = NECK_SHELL_RE.test(mu.id);
    for (let i = 0; i < mu.verts; i++) {
      const s = (mu.v0 + i) * 3;
      const y = positions[s + 1];
      if (y < 1.28 || y > 1.52 || Math.abs(positions[s]) > 0.12) continue;
      const q = neckFrame(positions[s], y, positions[s + 2]);
      if (q.t < GRID_T0 || q.t > GRID_T0 + (GRID_NT - 1) * GRID_DT || q.r > 0.11) continue;
      idx.push(s);
      shell.push(sh);
    }
  }
  for (let pass = 0; pass < passes; pass++) {
    const M = new Float32Array(N).fill(-1);
    for (let k = 0; k < idx.length; k++) {
      if (!shell[k]) continue;
      const s = idx[k];
      const q = neckFrame(positions[s], positions[s + 1], positions[s + 2]);
      const { i0, ti, ja, jb, tj } = gridCoord(q.t, q.th);
      const cell = (ti < 0.5 ? i0 : i0 + 1) * GRID_NTH + (tj < 0.5 ? ja : jb);
      if (q.r > M[cell]) M[cell] = q.r;
    }
    let D = new Float32Array(N);
    for (let i = 0; i < GRID_NT; i++) for (let j = 0; j < GRID_NTH; j++) {
      const c = i * GRID_NTH + j;
      if (R[c] < 0 || M[c] < 0) continue;
      const t = GRID_T0 + i * GRID_DT, th = -Math.PI + ((j + 0.5) * 2 * Math.PI) / GRID_NTH;
      const [lo, hi] = neckCoverWindow(t, th);
      const gap = R[c] - M[c];
      const d = gap < lo ? gap - lo : gap > hi ? gap - hi : 0;
      D[c] = d * seatFade(t, th, R[c]);
    }
    for (let it = 0; it < 2; it++) {
      const E = new Float32Array(N);
      for (let i = 0; i < GRID_NT; i++) for (let j = 0; j < GRID_NTH; j++) {
        const g = (ii: number, jj: number) => D[Math.max(0, Math.min(GRID_NT - 1, ii)) * GRID_NTH + ((jj + GRID_NTH) % GRID_NTH)];
        const th3 = (ii: number) => 0.25 * g(ii, j - 1) + 0.5 * g(ii, j) + 0.25 * g(ii, j + 1);
        E[i * GRID_NTH + j] = 0.25 * th3(i - 1) + 0.5 * th3(i) + 0.25 * th3(i + 1);
      }
      D = E;
    }
    const Mf = M.map((v) => (v < 0 ? 0.05 : v));
    for (const s of idx) {
      const q = neckFrame(positions[s], positions[s + 1], positions[s + 2]);
      if (q.r < 1e-6) continue;
      const d = sampleGrid(D, q.t, q.th);
      if (Math.abs(d) < 1e-6) continue;
      const g = smooth((q.r / sampleGrid(Mf, q.t, q.th) - 0.5) / 0.5);
      const k = (d * g) / q.r;
      positions[s] += k * q.rad[0];
      positions[s + 1] += k * q.rad[1];
      positions[s + 2] += k * q.rad[2];
    }
  }
  return { ...data, positions };
}

/* ----------------------------------------------- platysma subcutaneous seat */

/** Skin surface → outer face of the platysma (m). The platysma lies in the
 *  superficial cervical fascia right under the dermis: neck epidermis +
 *  dermis 1.16 mm in women (Meng et al. 2022, 20 MHz US); 1.5 mm keeps the
 *  sheet just under that. (Skin + subcutaneous tissue over the platysma in
 *  young women is 2.6-3.6 mm at the neck zones, Zhang et al., Aesthetic Plast
 *  Surg 2024, so 1.5 mm is the thin end.) */
export const PLATYSMA_DEPTH_M = 0.0015;
/** Sheet thickness kept from the official mesh (its inner face). */
const PLATYSMA_MAX_THICK_M = 0.003;

export type SkinGrid = { cell: number; map: Map<string, number[]>; p: Float32Array; n: Float32Array; tris: number[] };

export function skinGrid(skin: MakeHumanSkinData, y0: number, y1: number, cell = 0.01): SkinGrid {
  const p = skin.positions, I = skin.indices, map = new Map<string, number[]>(), tris: number[] = [];
  for (let k = 0; k < I.length; k += 3) {
    const a = I[k] * 3, b = I[k + 1] * 3, c = I[k + 2] * 3;
    const ymn = Math.min(p[a + 1], p[b + 1], p[c + 1]), ymx = Math.max(p[a + 1], p[b + 1], p[c + 1]);
    if (ymx < y0 || ymn > y1) continue;
    const t = tris.length / 3;
    tris.push(a, b, c);
    const lo = [0, 1, 2].map((d) => Math.floor(Math.min(p[a + d], p[b + d], p[c + d]) / cell));
    const hi = [0, 1, 2].map((d) => Math.floor(Math.max(p[a + d], p[b + d], p[c + d]) / cell));
    for (let i = lo[0]; i <= hi[0]; i++) for (let j = lo[1]; j <= hi[1]; j++) for (let l = lo[2]; l <= hi[2]; l++) {
      const key = `${i},${j},${l}`;
      const v = map.get(key);
      if (v) v.push(t); else map.set(key, [t]);
    }
  }
  return { cell, map, p, n: skin.normals, tris };
}

/** Closest point on triangle (Ericson), barycentrics. */
function closestBary(px: number, py: number, pz: number, p: Float32Array, a: number, b: number, c: number): [number, number, number] {
  const abx = p[b] - p[a], aby = p[b + 1] - p[a + 1], abz = p[b + 2] - p[a + 2];
  const acx = p[c] - p[a], acy = p[c + 1] - p[a + 1], acz = p[c + 2] - p[a + 2];
  const apx = px - p[a], apy = py - p[a + 1], apz = pz - p[a + 2];
  const d1 = abx * apx + aby * apy + abz * apz, d2 = acx * apx + acy * apy + acz * apz;
  if (d1 <= 0 && d2 <= 0) return [1, 0, 0];
  const bpx = px - p[b], bpy = py - p[b + 1], bpz = pz - p[b + 2];
  const d3 = abx * bpx + aby * bpy + abz * bpz, d4 = acx * bpx + acy * bpy + acz * bpz;
  if (d3 >= 0 && d4 <= d3) return [0, 1, 0];
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) { const v = d1 / (d1 - d3); return [1 - v, v, 0]; }
  const cpx = px - p[c], cpy = py - p[c + 1], cpz = pz - p[c + 2];
  const d5 = abx * cpx + aby * cpy + abz * cpz, d6 = acx * cpx + acy * cpy + acz * cpz;
  if (d6 >= 0 && d5 <= d6) return [0, 0, 1];
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) { const w = d2 / (d2 - d6); return [1 - w, 0, w]; }
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { const w = (d4 - d3) / (d4 - d3 + (d5 - d6)); return [0, 1 - w, w]; }
  const den = 1 / (va + vb + vc), v = vb * den, w = vc * den;
  return [1 - v - w, v, w];
}

/** Closest skin point and its interpolated outward normal (null: none
 *  within 4 cells). */
export function closestSkin(g: SkinGrid, x: number, y: number, z: number): { q: [number, number, number]; n: [number, number, number] } | null {
  const ci = Math.floor(x / g.cell), cj = Math.floor(y / g.cell), cl = Math.floor(z / g.cell);
  const { p, n, tris } = g;
  for (let r = 1; r <= 4; r++) {
    let best = Infinity, bq: [number, number, number] | null = null, bn: [number, number, number] = [0, 0, 1];
    const seen = new Set<number>();
    for (let i = ci - r; i <= ci + r; i++) for (let j = cj - r; j <= cj + r; j++) for (let l = cl - r; l <= cl + r; l++) {
      const list = g.map.get(`${i},${j},${l}`);
      if (!list) continue;
      for (const t of list) {
        if (seen.has(t)) continue;
        seen.add(t);
        const a = tris[t * 3], b = tris[t * 3 + 1], c = tris[t * 3 + 2];
        const [u, v, w] = closestBary(x, y, z, p, a, b, c);
        const qx = u * p[a] + v * p[b] + w * p[c], qy = u * p[a + 1] + v * p[b + 1] + w * p[c + 1], qz = u * p[a + 2] + v * p[b + 2] + w * p[c + 2];
        const d = (qx - x) ** 2 + (qy - y) ** 2 + (qz - z) ** 2;
        if (d < best) {
          best = d; bq = [qx, qy, qz];
          const nx = u * n[a] + v * n[b] + w * n[c], ny = u * n[a + 1] + v * n[b + 1] + w * n[c + 1], nz = u * n[a + 2] + v * n[b + 2] + w * n[c + 2];
          const nl = Math.hypot(nx, ny, nz) || 1;
          bn = [nx / nl, ny / nl, nz / nl];
        }
      }
    }
    // Accept once the best hit is closer than the searched shell radius.
    if (bq && Math.sqrt(best) <= r * g.cell) return { q: bq, n: bn };
  }
  return null;
}

/** Neck centre (on the neck axis, mid-height of the sheet): the pack's
 *  outer face has vertex normals pointing away from it. */
export const PLATYSMA_CENTRE: readonly [number, number, number] = [0, 1.385, 0.0];
/** No vertex shallower than this after the walk-in (m). */
const PLATYSMA_MIN_DEPTH_M = 0.0008;
/** Walk-in schedule: Gaussian width (m) of the displacement field per step. */
const PLATYSMA_SIGMA_M = [0.015, 0.012, 0.01, 0.008, 0.007, 0.006, 0.005, 0.005, 0.005, 0.005, 0.005, 0.005, 0.005, 0.005, 0.005, 0.005, 0.005, 0.005];

/** Gaussian-weighted (σ) spatial average of per-vertex vectors: a smooth
 *  displacement field of space, so the sheet moves without folding. */
export function gaussField(P: Float32Array, v0: number, N: number, val: Float32Array, sigma: number): Float32Array {
  const cell = sigma, hash = new Map<string, number[]>();
  for (let i = 0; i < N; i++) {
    const s = (v0 + i) * 3;
    const key = `${Math.floor(P[s] / cell)},${Math.floor(P[s + 1] / cell)},${Math.floor(P[s + 2] / cell)}`;
    const v = hash.get(key);
    if (v) v.push(i); else hash.set(key, [i]);
  }
  const out = new Float32Array(N * 3), k2 = 1 / (2 * sigma * sigma), R = 2;
  for (let i = 0; i < N; i++) {
    const s = (v0 + i) * 3, x = P[s], y = P[s + 1], z = P[s + 2];
    const a = Math.floor(x / cell), b = Math.floor(y / cell), c = Math.floor(z / cell);
    let w = 0, ox = 0, oy = 0, oz = 0;
    for (let ii = a - R; ii <= a + R; ii++) for (let jj = b - R; jj <= b + R; jj++) for (let ll = c - R; ll <= c + R; ll++) {
      for (const j of hash.get(`${ii},${jj},${ll}`) ?? []) {
        const t = (v0 + j) * 3;
        const e = Math.exp(-((P[t] - x) ** 2 + (P[t + 1] - y) ** 2 + (P[t + 2] - z) ** 2) * k2);
        w += e; ox += e * val[j * 3]; oy += e * val[j * 3 + 1]; oz += e * val[j * 3 + 2];
      }
    }
    out[i * 3] = ox / w; out[i * 3 + 1] = oy / w; out[i * 3 + 2] = oz / w;
  }
  return out;
}

function vertexNormals(P: Float32Array, I: Uint16Array, i0: number, nIdx: number, v0: number, N: number): Float32Array {
  const vn = new Float32Array(N * 3);
  for (let k = 0; k < nIdx; k += 3) {
    const A = I[i0 + k], B = I[i0 + k + 1], C = I[i0 + k + 2];
    const pa = (v0 + A) * 3, pb = (v0 + B) * 3, pc = (v0 + C) * 3;
    const ux = P[pb] - P[pa], uy = P[pb + 1] - P[pa + 1], uz = P[pb + 2] - P[pa + 2];
    const wx = P[pc] - P[pa], wy = P[pc + 1] - P[pa + 1], wz = P[pc + 2] - P[pa + 2];
    const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
    for (const v of [A, B, C]) { vn[v * 3] += nx; vn[v * 3 + 1] += ny; vn[v * 3 + 2] += nz; }
  }
  return vn;
}

/**
 * Platysma on its own subcutaneous seat: outer-face vertices go to
 * PLATYSMA_DEPTH_M under the closest skin point (along its normal),
 * inner-face ones that much plus the official sheet thickness there
 * (distance to the nearest outer-face vertex in the pack, ≤ 3 mm). The
 * official sheet stood up to 35 mm outside under the jaw and a one-shot
 * closest-point snap from there folded it over the concave anterior
 * triangle (9 % flipped triangles), so the sheet is walked in: each step
 * moves it by a Gaussian-smoothed field of the snap displacements, σ from
 * 15 mm down to 5 mm, then a sub-mm floor at PLATYSMA_MIN_DEPTH_M.
 */
export function seatPlatysmaUnderSkin(data: MusclesData, skin: MakeHumanSkinData, pack?: MusclesData): MusclesData {
  const mus = data.catalog.filter((m) => /^platysma(_|$)/.test(m.id));
  if (!mus.length) return data;
  let y0 = Infinity, y1 = -Infinity;
  for (const m of mus) for (let i = 0; i < m.verts; i++) {
    const y = data.positions[(m.v0 + i) * 3 + 1];
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  const g = skinGrid(skin, y0 - 0.05, y1 + 0.05);
  const P0 = data.positions, positions = P0.slice();
  for (const m of mus) {
    const N = m.verts;
    // Official thickness: inner-face vertex → nearest outer-face vertex in
    // the pack (faces: pack vertex normal vs the direction from
    // PLATYSMA_CENTRE).
    const thickOf = (outer: Uint8Array) => {
      const cell = 0.003, hash = new Map<string, number[]>(), th = new Float32Array(N);
      for (let i = 0; i < N; i++) {
        if (!outer[i]) continue;
        const s = (m.v0 + i) * 3;
        const key = `${Math.floor(P0[s] / cell)},${Math.floor(P0[s + 1] / cell)},${Math.floor(P0[s + 2] / cell)}`;
        const v = hash.get(key);
        if (v) v.push(i); else hash.set(key, [i]);
      }
      for (let i = 0; i < N; i++) {
        if (outer[i]) continue;
        const s = (m.v0 + i) * 3, x = P0[s], y = P0[s + 1], z = P0[s + 2];
        const a = Math.floor(x / cell), b = Math.floor(y / cell), c = Math.floor(z / cell);
        let best = PLATYSMA_MAX_THICK_M * PLATYSMA_MAX_THICK_M;
        for (let ii = a - 1; ii <= a + 1; ii++) for (let jj = b - 1; jj <= b + 1; jj++) for (let ll = c - 1; ll <= c + 1; ll++) {
          for (const k of hash.get(`${ii},${jj},${ll}`) ?? []) {
            const t = (k + m.v0) * 3;
            const d2 = (P0[t] - x) ** 2 + (P0[t + 1] - y) ** 2 + (P0[t + 2] - z) ** 2;
            if (d2 < best) best = d2;
          }
        }
        th[i] = Math.sqrt(best);
      }
      return th;
    };
    const vn0 = vertexNormals(P0, data.indices, m.i0, m.indices, m.v0, N);
    let outer = new Uint8Array(N), thick = new Float32Array(N);
    for (let it = 0; it < PLATYSMA_SIGMA_M.length; it++) {
      const delta = new Float32Array(N * 3);
      const hits: ({ q: [number, number, number]; n: [number, number, number] } | null)[] = [];
      for (let i = 0; i < N; i++) {
        const s = (m.v0 + i) * 3;
        hits.push(closestSkin(g, positions[s], positions[s + 1], positions[s + 2]));
      }
      if (it === 0) {
        // Faces from the pack: vertex normal away from the neck centre.
        for (let i = 0; i < N; i++) {
          const s = (m.v0 + i) * 3;
          outer[i] = vn0[i * 3] * (P0[s] - PLATYSMA_CENTRE[0]) + vn0[i * 3 + 1] * (P0[s + 1] - PLATYSMA_CENTRE[1]) + vn0[i * 3 + 2] * (P0[s + 2] - PLATYSMA_CENTRE[2]) >= 0 ? 1 : 0;
        }
        thick = thickOf(outer);
      }
      for (let i = 0; i < N; i++) {
        const h = hits[i];
        if (!h) continue;
        const s = (m.v0 + i) * 3;
        const isOuter = outer[i];
        const want = PLATYSMA_DEPTH_M + (isOuter ? 0 : thick[i] || PLATYSMA_MAX_THICK_M / 3);
        for (let d = 0; d < 3; d++) delta[i * 3 + d] = h.q[d] - want * h.n[d] - positions[s + d];
      }
      const dl = gaussField(positions, m.v0, N, delta, PLATYSMA_SIGMA_M[it]);
      for (let i = 0; i < N; i++) for (let d = 0; d < 3; d++) positions[(m.v0 + i) * 3 + d] += dl[i * 3 + d];
    }
    // Floor: the smooth field leaves a sub-mm residual; nothing shallower
    // than PLATYSMA_MIN_DEPTH_M (a short move along the skin normal).
    for (let i = 0; i < N; i++) {
      const s = (m.v0 + i) * 3;
      const h = closestSkin(g, positions[s], positions[s + 1], positions[s + 2]);
      if (!h) continue;
      const dep = (h.q[0] - positions[s]) * h.n[0] + (h.q[1] - positions[s + 1]) * h.n[1] + (h.q[2] - positions[s + 2]) * h.n[2];
      if (dep < PLATYSMA_MIN_DEPTH_M) for (let d = 0; d < 3; d++) positions[s + d] -= (PLATYSMA_MIN_DEPTH_M - dep) * h.n[d];
    }
    // Fold relaxation against the official pack shape (the seat input
    // already carries the head-follow distortion under the jaw).
    const r = pack?.catalog.find((c) => c.id === m.id && c.verts === N);
    if (r) {
      const ref = new Float32Array(P0.length);
      ref.set(pack!.positions.subarray(r.v0 * 3, (r.v0 + N) * 3), m.v0 * 3);
      relaxPlatysmaFolds(positions, ref, data.indices, m.i0, m.indices, m.v0, N, g);
    }
  }
  return { ...data, positions };
}

/** Fold relaxation: rounds (re-detect folds), Jacobi passes, rings grown around them. */
export const PLATYSMA_RELAX = { rounds: 3, passes: 200, rings: 5 };

/**
 * Local untangling where the seated sheet still folds against the pack
 * (laryngeal prominence and the submental bend, y 1.38-1.43): the
 * vertices of folded triangles, grown by PLATYSMA_RELAX.rings, get a
 * harmonic displacement field (Jacobi: each moves toward its neighbours'
 * mean displacement from the pack, so the patch takes back the pack's
 * local shape and orientation, both faces together so the thickness
 * stays), stepped in the skin's tangent plane so depths are kept; the
 * sub-mm floor is re-applied afterwards.
 */
export function relaxPlatysmaFolds(
  positions: Float32Array, P0: Float32Array, indices: ArrayLike<number>, i0: number, ni: number, v0: number, N: number,
  g: SkinGrid,
): void {
  const nb: number[][] = Array.from({ length: N }, () => []);
  for (let k = 0; k < ni; k += 3) {
    const t = [indices[i0 + k], indices[i0 + k + 1], indices[i0 + k + 2]];
    for (let e = 0; e < 3; e++) {
      const a = t[e], b = t[(e + 1) % 3];
      if (!nb[a].includes(b)) nb[a].push(b);
      if (!nb[b].includes(a)) nb[b].push(a);
    }
  }
  const triN = (P: Float32Array, a: number, b: number, c: number) => {
    const A = (v0 + a) * 3, B = (v0 + b) * 3, C = (v0 + c) * 3;
    const ux = P[B] - P[A], uy = P[B + 1] - P[A + 1], uz = P[B + 2] - P[A + 2];
    const wx = P[C] - P[A], wy = P[C + 1] - P[A + 1], wz = P[C + 2] - P[A + 2];
    return [uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx];
  };
  const depth0 = new Float32Array(N), moved = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    const s = (v0 + i) * 3;
    const h = closestSkin(g, positions[s], positions[s + 1], positions[s + 2]);
    depth0[i] = h ? (h.q[0] - positions[s]) * h.n[0] + (h.q[1] - positions[s + 1]) * h.n[1] + (h.q[2] - positions[s + 2]) * h.n[2] : 0;
  }
  for (let round = 0; round < PLATYSMA_RELAX.rounds; round++) {
    let sel = new Uint8Array(N), any = false;
    for (let k = 0; k < ni; k += 3) {
      const a = indices[i0 + k], b = indices[i0 + k + 1], c = indices[i0 + k + 2];
      const n0 = triN(P0, a, b, c), n1 = triN(positions, a, b, c);
      if (n0[0] * n1[0] + n0[1] * n1[1] + n0[2] * n1[2] >= 0) continue;
      sel[a] = sel[b] = sel[c] = 1;
      any = true;
    }
    if (!any) break;
    for (let r = 0; r < PLATYSMA_RELAX.rings; r++) {
      const nx = sel.slice();
      for (let i = 0; i < N; i++) if (sel[i]) for (const j of nb[i]) nx[j] = 1;
      sel = nx;
    }
    const idx: number[] = [];
    for (let i = 0; i < N; i++) if (sel[i] && nb[i].length) { idx.push(i); moved[i] = 1; }
    const hn = idx.map((i) => {
      const s = (v0 + i) * 3;
      return closestSkin(g, positions[s], positions[s + 1], positions[s + 2])?.n ?? null;
    });
    for (let pass = 0; pass < PLATYSMA_RELAX.passes; pass++) {
      const step = new Float32Array(idx.length * 3);
      idx.forEach((i, q) => {
        const s = (v0 + i) * 3;
        let cx = 0, cy = 0, cz = 0, c = 0;
        for (const j of nb[i]) {
          const t = (v0 + j) * 3;
          cx += positions[t] - P0[t]; cy += positions[t + 1] - P0[t + 1]; cz += positions[t + 2] - P0[t + 2]; c++;
        }
        if (!c) return;
        let dx = cx / c - (positions[s] - P0[s]), dy = cy / c - (positions[s + 1] - P0[s + 1]), dz = cz / c - (positions[s + 2] - P0[s + 2]);
        const n = hn[q];
        if (n) { const dn = dx * n[0] + dy * n[1] + dz * n[2]; dx -= dn * n[0]; dy -= dn * n[1]; dz -= dn * n[2]; }
        step[q * 3] = 0.5 * dx; step[q * 3 + 1] = 0.5 * dy; step[q * 3 + 2] = 0.5 * dz;
      });
      idx.forEach((i, q) => { const s = (v0 + i) * 3; for (let d = 0; d < 3; d++) positions[s + d] += step[q * 3 + d]; });
    }
  }
  // Depth back to what each vertex had before the relaxation (the
  // tangent steps drift a little over the curved throat), floor kept.
  for (let i = 0; i < N; i++) {
    if (!moved[i]) continue;
    const s = (v0 + i) * 3;
    const h = closestSkin(g, positions[s], positions[s + 1], positions[s + 2]);
    if (!h) continue;
    const dep = (h.q[0] - positions[s]) * h.n[0] + (h.q[1] - positions[s + 1]) * h.n[1] + (h.q[2] - positions[s + 2]) * h.n[2];
    const want = Math.max(PLATYSMA_MIN_DEPTH_M, depth0[i]);
    for (let d = 0; d < 3; d++) positions[s + d] -= (want - dep) * h.n[d];
  }
}

/** Signed depth under the skin (m, + inside) along the closest skin
 *  point's normal, for y0..y1 (tests and probes). */
export function skinDepthSampler(skin: MakeHumanSkinData, y0: number, y1: number): (x: number, y: number, z: number) => number | null {
  const g = skinGrid(skin, y0, y1);
  return (x, y, z) => {
    const h = closestSkin(g, x, y, z);
    return h ? (h.q[0] - x) * h.n[0] + (h.q[1] - y) * h.n[1] + (h.q[2] - z) * h.n[2] : null;
  };
}
