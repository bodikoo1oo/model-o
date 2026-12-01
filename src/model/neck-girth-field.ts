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
export const NECK_SHELL_RE = /^(sternocleidomastoid|trapezius|levator_scapulae|platysma|splenius_capitis|splenius_cervicis|omohyoid)_/;
/** Not moved by the shell field: the infrahyoid straps ride with the larynx
 *  (wrapLarynxWithInfrahyoids) and the intrinsic laryngeal muscles with
 *  their cartilages (carryIntrinsicLarynx, head-follow.ts). */
export const NECK_SHELL_SKIP_RE = /^(sternohyoid|sternothyroid|thyrohyoid|thyro_arytenoid|vocalis|lateral_crico_arytenoid|posterior_crico_arytenoid|oblique_arytenoid|transverse_arytenoid|aryepiglotticus|oblique_part_of_cricothyroid|straight_part_of_cricothyroid)(_|$)/;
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
