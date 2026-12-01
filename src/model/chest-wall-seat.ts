/**
 * Anterior chest wall inside the MakeHuman skin, pectorals in front of it.
 *
 * After the spine seat three things were wrong at the front of the chest:
 *
 *  1. The rib field moves each rib's anterior end back by its own amount
 *     (rib 1 −34.8 mm, ribs 2–5 −12…−17 mm, rib 6 0 mm) while the sternum
 *     moves −6…−8 mm, so cartilage 1 had to span a 26.9 mm step to the
 *     manubrium (×1.61 stretch) and cartilage 6 a 5.9 mm step the other way.
 *     `alignRibEndsToSternum` gives each rib end 1–7 the displacement of the
 *     sternum where its cartilage joins it (the raw BodyParts3D rib–cartilage–
 *     sternum relation is kept), faded along the rib to zero at its head.
 *  2. BodyParts3D's lower costal margin is deeper than this skin: ribs 6–7
 *     and cartilages 6–7 stood up to 11 mm outside it under the breast.
 *     `fitChestWallInSkin` keeps the wall at least WALL_COVER_M behind the
 *     skin: Lemon et al. 2021 (skin surface to anterior sternal cortex, CT,
 *     women n = 21, 12.98 ± 5.96 mm; already SOFT_TISSUE_M.sternum in
 *     muscle-envelope.ts). The push is one smooth field (Gaussian-max of the
 *     needed push over WALL_SIGMA_M, anterior part only), applied the same to
 *     bones, cartilages and the intercostal sheets so their joints stay closed.
 *  3. The envelope capped pectoralis major / minor at the posterior surface of
 *     the HRA breast fat, which lies ~5 mm in front of the cartilages, so the
 *     sheets ended up 2–5 cm deep, inside the rib cage. `seatPectoralsOnChestWall`
 *     moves them forward (z only, one smooth field) until their deep surface
 *     is PEC_CLEARANCE_M in front of the ribs / cartilages / sternum (minor
 *     first; major also in front of minor), never past SKIN_CLEARANCE_M
 *     inside the skin. Shape in x/y is kept; no tissue is added.
 */
import type { SkeletonData } from "./bp3d-bones.ts";
import type { MusclesData } from "./bp3d-muscles.ts";
import type { OrgansData } from "./hra-organs.ts";
import { lineCrossings, LINE_STEP_M, meshOf, type Mesh } from "./kidney-seat.ts";

export const WALL_COVER_M = 0.01298;
export const WALL_SIGMA_M = 0.02;
/** Wall points deeper than this below the skin front are not moved; full move above WALL_FULL_DEPTH_M. */
export const WALL_FULL_DEPTH_M = 0.045;
export const WALL_ZERO_DEPTH_M = 0.1;
export const PEC_CLEARANCE_M = 0.001;
/** Grid margin added to the clearance so it holds between the 2 mm lines too. */
export const PEC_MARGIN_M = 0.003;
export const PEC_SIGMA_M = 0.015;
/** Rectus / external oblique: their tops step forward over the costal margin; spread along a longer reach. */
export const MARGIN_SIGMA_M = 0.04;
export const SKIN_CLEARANCE_M = 0.002;
/** Thinnest a lifted sheet is squeezed to under the skin (m). */
export const MIN_SHEET_M = 0.001;
export const ALIGN_RIBS = [1, 2, 3, 4, 5, 6, 7] as const;
export const STERNAL_PARTS = ["manubrium", "body of sternum", "xiphoid process"] as const;
const ORD = ["first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth"];
export const WALL_RIBS = ORD.flatMap((o) => [`left ${o} rib`, `right ${o} rib`]);
export const INTERCOSTAL_IDS = ["external_intercostal", "internal_intercostal", "innermost_intercostal", "transversus_thoracis"].flatMap((b) => [`${b}_l`, `${b}_r`]);
export const PEC_MINOR = ["pectoralis_minor_l", "pectoralis_minor_r"];
export const PEC_MAJOR = ["pectoralis_major_l", "pectoralis_major_r"];
/** Sheets that cover the lower costal margin (cartilages 5–7, xiphoid): lifted in front of cartilage / sternum only. */
export const MARGIN_SHEETS = ["rectus_abdominis_l", "rectus_abdominis_r", "external_oblique_l", "external_oblique_r"];
/**
 * Gray's Anatomy (1918) §pectoralis major: arises "from half the breadth of the
 * anterior surface of the sternum, as low down as the attachment of the cartilage
 * of the sixth or seventh rib; from the cartilages of all the true ribs". The
 * official sheet ends lateral to the sternocostal joints; its medial border is
 * carried to this fraction of the sternum's half-width from the midline.
 */
export const PEC_ORIGIN_FRACTION = 0.5;
/** Width (|x| beyond the medial border) over which the medial carry fades out. */
export const PEC_ORIGIN_FADE_M = 0.05;
/** Rib vertices within this of the raw cartilage are its end. */
export const CONTACT_M = 0.006;

type Skin = { positions: ArrayLike<number>; indices: ArrayLike<number> };
type Pts = { positions: Float32Array; catalog: { v0: number; verts: number }[] };
const s = LINE_STEP_M;
const key = (i: number, j: number) => i * 65536 + j;
const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
/** A per-2-mm-bin map read linearly between bins (t in bin units), so the carry has no step at bin edges. */
const lerpBins = (m: Map<number, number>, t: number): number | undefined => {
  const i = Math.floor(t), u = t - i, a = m.get(i), b = m.get(i + 1);
  if (a === undefined) return u > 0.5 ? b : undefined;
  if (b === undefined) return u <= 0.5 ? a : undefined;
  return a + (b - a) * u;
};

/** Skin lines are offset off the grid so the midline seam (x = 0 exactly) never falls on a line. */
export const SKIN_LINE_OFFSET: readonly [number, number] = [0.37 * LINE_STEP_M, 0.29 * LINE_STEP_M];

/** Front-most skin z on the nearest (offset) z-line; NaN where the line misses the body. */
export function skinFront(skin: Skin): (x: number, y: number) => number {
  const [ox, oy] = SKIN_LINE_OFFSET, pos = Float32Array.from(skin.positions);
  for (let i = 0; i < pos.length; i += 3) { pos[i] += ox; pos[i + 1] += oy; }
  const L = lineCrossings({ name: "skin", pos, idx: skin.indices, v0: 0, verts: pos.length / 3 });
  return (x, y) => {
    const z = L.get(key(Math.round((x + ox) / s), Math.round((y + oy) / s)));
    return z && z.length >= 2 ? z[z.length - 1]! : NaN;
  };
}

/** Front-most z per grid line over several meshes. */
export function frontLines(meshes: Mesh[]): Map<number, number> {
  const out = new Map<number, number>();
  for (const m of meshes) for (const [k, z] of lineCrossings(m)) out.set(k, Math.max(out.get(k) ?? -Infinity, z[z.length - 1]!));
  return out;
}

/** Dense grid around a set of line sources, padded by R lines. */
function denseGrid(src: Map<number, number>, R: number) {
  let i0 = Infinity, i1 = -Infinity, j0 = Infinity, j1 = -Infinity;
  for (const k of src.keys()) { const i = Math.floor(k / 65536), j = k - i * 65536; i0 = Math.min(i0, i); i1 = Math.max(i1, i); j0 = Math.min(j0, j); j1 = Math.max(j1, j); }
  i0 -= R; i1 += R; j0 -= R; j1 += R;
  const W = i1 - i0 + 1, H = j1 - j0 + 1;
  return { i0, j0, W, H, at: (i: number, j: number) => (i < i0 || i > i1 || j < j0 || j > j1 ? -1 : (i - i0) * H + (j - j0)) };
}
/** One separable pass along i (axis 0) or j (axis 1): out = op over |d| ≤ R of g[d]·in. */
function pass(a: Float64Array, W: number, H: number, g: Float64Array, R: number, axis: 0 | 1, max: boolean): Float64Array {
  const out = new Float64Array(a.length);
  for (let i = 0; i < W; i++) for (let j = 0; j < H; j++) {
    let acc = 0;
    for (let d = -R; d <= R; d++) {
      const ii = axis === 0 ? i + d : i, jj = axis === 1 ? j + d : j;
      if (ii < 0 || ii >= W || jj < 0 || jj >= H) continue;
      const v = a[ii * H + jj]! * g[d + R]!;
      if (max) { if (v > acc) acc = v; } else acc += v;
    }
    out[i * H + j] = acc;
  }
  return out;
}
const kernel = (sigma: number, R: number) => { const g = new Float64Array(2 * R + 1); for (let d = -R; d <= R; d++) g[d + R] = Math.exp(-(d * d * s * s) / (2 * sigma * sigma)); return g; };
/** Bilinear read of a line function, skipping lines where it is NaN. */
function bilinear(at: (i: number, j: number) => number): (x: number, y: number) => number {
  return (x, y) => {
    const fx = x / s, fy = y / s, i = Math.floor(fx), j = Math.floor(fy), u = fx - i, v = fy - j;
    const q = [at(i, j), at(i + 1, j), at(i, j + 1), at(i + 1, j + 1)], w = [(1 - u) * (1 - v), u * (1 - v), (1 - u) * v, u * v];
    let a = 0, b = 0;
    for (let n = 0; n < 4; n++) if (Number.isFinite(q[n]!)) { a += w[n]! * q[n]!; b += w[n]!; }
    return b > 0 ? a / b : NaN;
  };
}

/** Smooth field ≥ every source: max over sources of p·exp(−r²/2σ²), on the line grid, bilinear between (separable: the kernel is a product). */
export function gaussMaxField(src: Map<number, number>, sigma: number): (x: number, y: number) => number {
  const R = Math.ceil((3 * sigma) / s);
  if (!src.size) return () => 0;
  const G = denseGrid(src, R), a = new Float64Array(G.W * G.H), g = kernel(sigma, R);
  for (const [k, p] of src) { if (!(p > 0)) continue; const i = Math.floor(k / 65536), c = G.at(i, k - i * 65536); a[c] = Math.max(a[c]!, p); }
  const out = pass(pass(a, G.W, G.H, g, R, 0, true), G.W, G.H, g, R, 1, true);
  return bilinear((i, j) => { const c = G.at(i, j); const v = c < 0 ? 0 : out[c]!; return v < 1e-5 ? 0 : v; });
}

/** Thinning fields under the skin are smoothed over this (m). */
export const THIN_SIGMA_M = 0.01;
/** Normalised Gaussian average of line values, bilinear between lines; NaN away from every source. */
export function gaussAvgField(src: Map<number, number>, sigma: number): (x: number, y: number) => number {
  const R = Math.ceil((3 * sigma) / s);
  if (!src.size) return () => NaN;
  const G = denseGrid(src, R), a = new Float64Array(G.W * G.H), w = new Float64Array(G.W * G.H), g = kernel(sigma, R);
  for (const [k, p] of src) { const i = Math.floor(k / 65536), c = G.at(i, k - i * 65536); a[c] = p; w[c] = 1; }
  const A = pass(pass(a, G.W, G.H, g, R, 0, false), G.W, G.H, g, R, 1, false), Wt = pass(pass(w, G.W, G.H, g, R, 0, false), G.W, G.H, g, R, 1, false);
  return bilinear((i, j) => { const c = G.at(i, j); return c < 0 || Wt[c]! < 1e-6 ? NaN : A[c]! / Wt[c]!; });
}
/** skinFront read bilinearly between its lines (no 2 mm steps). */
export function skinFrontSmooth(skin: Skin): (x: number, y: number) => number {
  const f = skinFront(skin), [ox, oy] = SKIN_LINE_OFFSET;
  const g = bilinear((i, j) => f(i * s - ox, j * s - oy));
  return (x, y) => g(x + ox, y + oy);
}

const ribName = (side: "l" | "r", k: number) => `${side === "l" ? "left" : "right"} ${ORD[k - 1]} rib`;

export type RibAlign = Record<string, { dz: number; dy: number; dx: number }>;

/** Rib ends 1–7 take the sternum's displacement at their cartilage's sternal joint, faded to 0 at the rib head. */
export function alignRibEndsToSternum(rawBones: SkeletonData, bones: SkeletonData, costalRaw: OrgansData, report?: RibAlign): SkeletonData {
  const positions = bones.positions.slice();
  const st = STERNAL_PARTS.map((n) => [rawBones.catalog.find((b) => b.english === n), bones.catalog.find((b) => b.english === n)] as const).filter(([a, b]) => a && b && a.verts === b.verts);
  for (const side of ["l", "r"] as const) for (const k of ALIGN_RIBS) {
    const cc = costalRaw.catalog.find((c) => c.id === `costal_cartilage_${k}_${side}`);
    const r = rawBones.catalog.find((b) => b.english === ribName(side, k)), sb = bones.catalog.find((b) => b.english === ribName(side, k));
    if (!cc || !r || !sb || r.verts !== sb.verts) continue;
    const CP = costalRaw.positions;
    const nearCart = (P: ArrayLike<number>, i: number) => {
      for (let j = cc.v0; j < cc.v0 + cc.verts; j++) if ((P[i * 3]! - CP[j * 3]!) ** 2 + (P[i * 3 + 1]! - CP[j * 3 + 1]!) ** 2 + (P[i * 3 + 2]! - CP[j * 3 + 2]!) ** 2 < CONTACT_M * CONTACT_M) return true;
      return false;
    };
    const dRib = [0, 0, 0], cen = [0, 0, 0]; let nr = 0;
    for (let i = 0; i < r.verts; i++) if (nearCart(rawBones.positions, r.v0 + i)) {
      nr++;
      for (let c = 0; c < 3; c++) { dRib[c] += bones.positions[(sb.v0 + i) * 3 + c]! - rawBones.positions[(r.v0 + i) * 3 + c]!; cen[c] += rawBones.positions[(r.v0 + i) * 3 + c]!; }
    }
    const dSt = [0, 0, 0]; let ns = 0;
    for (const [a, b] of st) for (let i = 0; i < a!.verts; i++) if (nearCart(rawBones.positions, a!.v0 + i)) {
      ns++;
      for (let c = 0; c < 3; c++) dSt[c] += bones.positions[(b!.v0 + i) * 3 + c]! - rawBones.positions[(a!.v0 + i) * 3 + c]!;
    }
    if (!nr || !ns) continue;
    const corr = [0, 1, 2].map((c) => dSt[c]! / ns - dRib[c]! / nr);
    for (let c = 0; c < 3; c++) cen[c] /= nr;
    let L = 0;
    const dist = (i: number) => Math.hypot(rawBones.positions[(r.v0 + i) * 3]! - cen[0]!, rawBones.positions[(r.v0 + i) * 3 + 1]! - cen[1]!, rawBones.positions[(r.v0 + i) * 3 + 2]! - cen[2]!);
    for (let i = 0; i < r.verts; i++) L = Math.max(L, dist(i));
    // Full correction on the end (≤ CONTACT_M from it), smoothstep to 0 at 80 % of the way to the head.
    const L1 = 0.8 * L;
    for (let i = 0; i < r.verts; i++) {
      const w = 1 - smooth((dist(i) - CONTACT_M) / (L1 - CONTACT_M));
      for (let c = 0; c < 3; c++) positions[(sb.v0 + i) * 3 + c] += w * corr[c]!;
    }
    if (report) report[ribName(side, k)] = { dx: corr[0]!, dy: corr[1]!, dz: corr[2]! };
  }
  return { ...bones, positions };
}

export type WallField = { dz: (x: number, y: number, z: number) => number; maxPush: number; sources: number };

/** The backward push that keeps every wall point ≥ WALL_COVER_M behind the skin. */
export function chestWallField(bones: SkeletonData, costal: OrgansData, skin: Skin, front = skinFront(skin)): WallField {
  const need = new Map<number, number>();
  const add = (P: ArrayLike<number>, v0: number, n: number) => {
    for (let i = v0; i < v0 + n; i++) {
      const x = P[i * 3]!, y = P[i * 3 + 1]!, z = P[i * 3 + 2]!, f = front(x, y);
      if (!Number.isFinite(f)) continue;
      const p = z - (f - WALL_COVER_M);
      if (p <= 0) continue;
      const k = key(Math.round(x / s), Math.round(y / s));
      need.set(k, Math.max(need.get(k) ?? 0, p));
    }
  };
  for (const n of [...STERNAL_PARTS, ...WALL_RIBS]) { const e = bones.catalog.find((b) => b.english === n); if (e) add(bones.positions, e.v0, e.verts); }
  for (const e of costal.catalog) add(costal.positions, e.v0, e.verts);
  let maxPush = 0;
  for (const p of need.values()) maxPush = Math.max(maxPush, p);
  // Small overshoot so bilinear sampling between lines still clears the target.
  for (const [k, p] of need) need.set(k, p + 0.0005);
  const P = gaussMaxField(need, WALL_SIGMA_M);
  return {
    maxPush, sources: need.size,
    dz: (x, y, z) => {
      const p = P(x, y);
      if (p <= 0) return 0;
      const f = front(x, y);
      // Anterior wall only: full within WALL_FULL_DEPTH_M of the skin front, none below WALL_ZERO_DEPTH_M.
      const depth = Number.isFinite(f) ? f - z : 0;
      return -p * (1 - smooth((depth - WALL_FULL_DEPTH_M) / (WALL_ZERO_DEPTH_M - WALL_FULL_DEPTH_M)));
    },
  };
}

function applyDz<T extends Pts>(d: T, f: WallField["dz"], pick?: (e: T["catalog"][number]) => boolean): T {
  const positions = d.positions.slice();
  for (const e of d.catalog) {
    if (pick && !pick(e)) continue;
    for (let i = e.v0; i < e.v0 + e.verts; i++) positions[i * 3 + 2] += f(d.positions[i * 3]!, d.positions[i * 3 + 1]!, d.positions[i * 3 + 2]!);
  }
  return { ...d, positions };
}

export type ChestWallReport = { ribAlign: RibAlign; wallMaxPushM: number; wallPasses: number; pecMaxLiftM: Record<string, number>; pecSkinClampedVerts: number; pecSkinSafetyVerts: number; foldFaces: Record<string, [number, number]>; pecOriginShiftM: number; edgeCarryM: Record<string, number> };

/** Bones, then costal cartilage seated on them, both pushed inside the skin by the same field. */
export function fitChestWallInSkin(bones: SkeletonData, costal: OrgansData, skin: Skin, report?: Partial<ChestWallReport>, passes = 3): { bones: SkeletonData; costal: OrgansData; fields: WallField[] } {
  const front = skinFront(skin), wallSet = new Set<string>([...STERNAL_PARTS, ...WALL_RIBS]), fields: WallField[] = [];
  let b = bones, c = costal;
  for (let n = 0; n < passes; n++) {
    const f = chestWallField(b, c, skin, front);
    if (f.sources === 0) break;
    fields.push(f);
    b = applyDz(b, f.dz, (e) => wallSet.has((e as { english: string }).english));
    c = applyDz(c, f.dz);
    if (report) { report.wallMaxPushM = Math.max(report.wallMaxPushM ?? 0, f.maxPush); report.wallPasses = n + 1; }
  }
  return { bones: b, costal: c, fields };
}

/** The intercostal sheets follow the wall fields. */
export function applyWallFieldsToMuscles(muscles: MusclesData, fields: WallField[]): MusclesData {
  let m = muscles;
  const ids = new Set(INTERCOSTAL_IDS);
  for (const f of fields) m = applyDz(m, f.dz, (e) => ids.has((e as { id: string }).id));
  return m;
}

/** Pectoralis major's sternal border carried medially onto the lateral half of the sternum (Gray 1918), smooth in x and y. */
export function extendPectoralOrigin(muscles: MusclesData, bones: SkeletonData, report?: Partial<ChestWallReport>): MusclesData {
  const positions = muscles.positions.slice();
  const row = (y: number) => Math.round(y / s);
  // Sternal half-width per 2 mm row.
  const half = new Map<number, number>();
  for (const n of STERNAL_PARTS) {
    const e = bones.catalog.find((b) => b.english === n);
    if (!e) continue;
    for (let i = e.v0; i < e.v0 + e.verts; i++) { const r = row(bones.positions[i * 3 + 1]!); half.set(r, Math.max(half.get(r) ?? 0, Math.abs(bones.positions[i * 3]!))); }
  }
  let maxShift = 0;
  for (const id of PEC_MAJOR) {
    const e = muscles.catalog.find((m) => m.id === id);
    if (!e) continue;
    const sg = id.endsWith("_l") ? 1 : -1;
    const border = new Map<number, number>();
    for (let i = e.v0; i < e.v0 + e.verts; i++) {
      const x = sg * positions[i * 3]!, r = row(positions[i * 3 + 1]!);
      if (x > -0.01) border.set(r, Math.min(border.get(r) ?? Infinity, x));
    }
    // Needed medial carry per row, then a Gaussian (σ 10 mm) along y so it fades smoothly.
    const need = new Map<number, number>();
    for (const [r, b] of border) { const h = half.get(r); if (h !== undefined && b > PEC_ORIGIN_FRACTION * h) need.set(r, b - PEC_ORIGIN_FRACTION * h); }
    const sig = 0.01 / s, R = Math.ceil(3 * sig), shift = new Map<number, number>();
    for (const r of border.keys()) {
      let a = 0, w = 0;
      for (let d = -R; d <= R; d++) { const g = Math.exp(-(d * d) / (2 * sig * sig)); a += g * (need.get(r + d) ?? 0); w += g; }
      shift.set(r, a / w);
    }
    for (let i = e.v0; i < e.v0 + e.verts; i++) {
      const ry = positions[i * 3 + 1]! / s, sh = lerpBins(shift, ry) ?? 0, b = lerpBins(border, ry);
      if (sh <= 0 || b === undefined) continue;
      const x = sg * positions[i * 3]!, w = 1 - smooth((x - b) / PEC_ORIGIN_FADE_M);
      positions[i * 3] -= sg * sh * w;
      maxShift = Math.max(maxShift, sh);
    }
  }
  if (report) report.pecOriginShiftM = maxShift;
  return { ...muscles, positions };
}

/** Margin by which a carried border passes the cartilage it covers (m). */
export const EDGE_MARGIN_M = 0.003;
export const EDGE_FADE_M = 0.05;
/** Columns whose border is further than this from the cartilage are not that cartilage's cover (the sheet ends there). */
export const EDGE_MAX_M = 0.025;
/**
 * Carry one border of a sheet in y (dir −1: lower border down, +1: upper border
 * up) per 2 mm x-column until it passes the attached cartilages' extent there,
 * Gaussian-smoothed along x (σ 10 mm) and faded over EDGE_FADE_M into the sheet.
 * Only columns where the sheet already is are used: no tissue is added.
 */
export function carryEdgeOverCartilage(muscles: MusclesData, ids: string[], costal: OrgansData, cartilages: RegExp, dir: 1 | -1, report?: Record<string, number>): MusclesData {
  const positions = muscles.positions.slice();
  const col = (x: number) => Math.round(x / s);
  const target = new Map<number, number>();
  for (const c of costal.catalog) {
    if (!cartilages.test(c.id)) continue;
    for (let i = c.v0; i < c.v0 + c.verts; i++) {
      const k = col(costal.positions[i * 3]!), y = costal.positions[i * 3 + 1]! + dir * EDGE_MARGIN_M, t = target.get(k);
      target.set(k, t === undefined ? y : dir > 0 ? Math.max(t, y) : Math.min(t, y));
    }
  }
  for (const id of ids) {
    const e = muscles.catalog.find((m) => m.id === id);
    if (!e) continue;
    const border = new Map<number, number>();
    for (let i = e.v0; i < e.v0 + e.verts; i++) {
      const k = col(positions[i * 3]!), y = positions[i * 3 + 1]!, b = border.get(k);
      border.set(k, b === undefined ? y : dir > 0 ? Math.max(b, y) : Math.min(b, y));
    }
    const need = new Map<number, number>();
    for (const [k, b] of border) { const t = target.get(k); if (t !== undefined && dir * (t - b) > 0 && dir * (t - b) <= EDGE_MAX_M) need.set(k, dir * (t - b)); }
    const sig = 0.01 / s, R = Math.ceil(3 * sig);
    let mx = 0;
    // Gaussian-max of the need along x per column, then read linearly between columns.
    const carry = new Map<number, number>();
    for (const k of border.keys()) {
      let a = 0;
      for (let d = -R; d <= R; d++) a = Math.max(a, Math.exp(-(d * d) / (2 * sig * sig)) * (need.get(k + d) ?? 0));
      carry.set(k, a);
    }
    for (let i = e.v0; i < e.v0 + e.verts; i++) {
      const cx = positions[i * 3]! / s, b = lerpBins(border, cx), a = lerpBins(carry, cx) ?? 0;
      if (b === undefined || a <= 0) continue;
      const depth = dir * (b - positions[i * 3 + 1]!);
      positions[i * 3 + 1] += dir * a * (1 - smooth(depth / EDGE_FADE_M));
      mx = Math.max(mx, a);
    }
    if (report) report[id] = mx;
  }
  return { ...muscles, positions };
}

/**
 * Faces of one muscle turned against their own neighbourhood: the face normal points away from the
 * summed normals of the faces sharing its vertices (dot < 0). Such a face is a fold-over in the
 * sheet (a dark streak under the averaged vertex normals); the official BodyParts3D pack has 0–1
 * per sheet. Intrinsic: needs no reference shape.
 */
export function invertedFaces(d: { positions: ArrayLike<number>; indices: ArrayLike<number> }, e: { v0: number; verts: number; i0: number; indices: number }): number[] {
  const I = d.indices, P = d.positions, nf = e.indices / 3, N = new Float64Array(nf * 3), VN = new Float64Array(e.verts * 3), out: number[] = [];
  for (let f = 0; f < nf; f++) {
    const a = (e.v0 + I[e.i0 + f * 3]!) * 3, b = (e.v0 + I[e.i0 + f * 3 + 1]!) * 3, c = (e.v0 + I[e.i0 + f * 3 + 2]!) * 3;
    const ux = P[b]! - P[a]!, uy = P[b + 1]! - P[a + 1]!, uz = P[b + 2]! - P[a + 2]!, vx = P[c]! - P[a]!, vy = P[c + 1]! - P[a + 1]!, vz = P[c + 2]! - P[a + 2]!;
    N[f * 3] = uy * vz - uz * vy; N[f * 3 + 1] = uz * vx - ux * vz; N[f * 3 + 2] = ux * vy - uy * vx;
    for (let k = 0; k < 3; k++) { const v = I[e.i0 + f * 3 + k]! * 3; for (let q = 0; q < 3; q++) VN[v + q] += N[f * 3 + q]!; }
  }
  for (let f = 0; f < nf; f++) {
    let x = 0, y = 0, z = 0;
    for (let k = 0; k < 3; k++) { const v = I[e.i0 + f * 3 + k]! * 3; x += VN[v]! - N[f * 3]!; y += VN[v + 1]! - N[f * 3 + 1]!; z += VN[v + 2]! - N[f * 3 + 2]!; }
    const l = Math.hypot(N[f * 3]!, N[f * 3 + 1]!, N[f * 3 + 2]!) * Math.hypot(x, y, z);
    if (l > 1e-20 && (N[f * 3]! * x + N[f * 3 + 1]! * y + N[f * 3 + 2]! * z) / l < 0) out.push(f);
  }
  return out;
}

/** Fold relaxation: rounds of Laplacian smoothing over the vertices of inverted faces (+ UNTANGLE_RINGS). */
export const UNTANGLE_ROUNDS = 20;
export const UNTANGLE_STEPS = 4;
export const UNTANGLE_RINGS = 1;
/** Vertices the chest seat moved less than this are left alone (folds it did not make). */
export const UNTANGLE_MOVED_M = 1e-4;

/**
 * Relax the fold-overs the seat made in one sheet, as for the breast fold (1ca0c32): only faces
 * inverted now and touching a vertex the seat moved; their vertices plus one ring take the mean of
 * their neighbours (half step) a few times per round, re-checked each round; never past the skin,
 * and (with `floor`) never back behind the wall the lift cleared.
 */
export function untangleSheet(positions: Float32Array, d: MusclesData, e: MusclesData["catalog"][number], input: ArrayLike<number>, front: (x: number, y: number) => number, floor?: (x: number, y: number) => number): [number, number] {
  const I = d.indices, n = e.verts, nb: number[][] = Array.from({ length: n }, () => []);
  for (let f = 0; f < e.indices / 3; f++) for (let k = 0; k < 3; k++) {
    const a = I[e.i0 + f * 3 + k]!, b = I[e.i0 + f * 3 + (k + 1) % 3]!;
    if (!nb[a]!.includes(b)) nb[a]!.push(b);
    if (!nb[b]!.includes(a)) nb[b]!.push(a);
  }
  const moved = new Uint8Array(n);
  for (let i = 0; i < n; i++) { const g = (e.v0 + i) * 3; if (Math.hypot(positions[g]! - input[g]!, positions[g + 1]! - input[g + 1]!, positions[g + 2]! - input[g + 2]!) > UNTANGLE_MOVED_M) moved[i] = 1; }
  const cur = { positions, indices: I };
  const seeds = () => invertedFaces(cur, e).filter((f) => [0, 1, 2].some((k) => moved[I[e.i0 + f * 3 + k]!]));
  let F = seeds();
  const before = F.length;
  for (let round = 0; round < UNTANGLE_ROUNDS && F.length; round++) {
    const mark = new Uint8Array(n);
    let ring: number[] = [];
    for (const f of F) for (let k = 0; k < 3; k++) { const v = I[e.i0 + f * 3 + k]!; if (!mark[v]) { mark[v] = 1; ring.push(v); } }
    for (let q = 0; q < UNTANGLE_RINGS; q++) { const nx: number[] = []; for (const v of ring) for (const w of nb[v]!) if (!mark[w]) { mark[w] = 1; nx.push(w); } ring = nx; }
    const pv: number[] = [];
    for (let i = 0; i < n; i++) if (mark[i]) pv.push(i);
    const mean = new Float64Array(pv.length * 3);
    for (let step = 0; step < UNTANGLE_STEPS; step++) {
      pv.forEach((v, j) => { let x = 0, y = 0, z = 0; for (const w of nb[v]!) { const g = (e.v0 + w) * 3; x += positions[g]!; y += positions[g + 1]!; z += positions[g + 2]!; } const m = nb[v]!.length || 1; mean[j * 3] = x / m; mean[j * 3 + 1] = y / m; mean[j * 3 + 2] = z / m; });
      pv.forEach((v, j) => {
        const g = (e.v0 + v) * 3;
        for (let c = 0; c < 3; c++) positions[g + c] = 0.5 * positions[g + c]! + 0.5 * mean[j * 3 + c]!;
        const f = front(positions[g]!, positions[g + 1]!), w = floor ? floor(positions[g]!, positions[g + 1]!) : NaN;
        if (Number.isFinite(w) && positions[g + 2]! < w) positions[g + 2] = w;
        if (Number.isFinite(f) && positions[g + 2]! > f - SKIN_CLEARANCE_M) positions[g + 2] = f - SKIN_CLEARANCE_M;
      });
    }
    F = seeds();
  }
  return [before, F.length];
}

/** Pectoralis minor, then major, moved forward until their deep surface clears the wall (and minor). */
export function seatPectoralsOnChestWall(input: MusclesData, bones: SkeletonData, costal: OrgansData, skin: Skin, report?: Partial<ChestWallReport>): MusclesData {
  // Gray 1918: pectoralis major arises from the cartilages of all the true ribs; rectus
  // abdominis is inserted into the cartilages of the fifth, sixth and seventh ribs.
  const edges: Record<string, number> = {};
  const muscles = carryEdgeOverCartilage(
    carryEdgeOverCartilage(extendPectoralOrigin(input, bones, report), PEC_MAJOR, costal, /^costal_cartilage_[1-6]_/, -1, edges),
    ["rectus_abdominis_l", "rectus_abdominis_r"], costal, /^costal_cartilage_[5-7]_/, 1, edges);
  if (report) report.edgeCarryM = edges;
  const front = skinFront(skin);
  const wallMeshes: Mesh[] = [
    ...[...STERNAL_PARTS, ...WALL_RIBS].map((n) => { const e = bones.catalog.find((b) => b.english === n); return e ? meshOf(n, bones, e) : null; }),
    ...costal.catalog.map((e) => meshOf(e.id, costal, e)),
  ].filter((m): m is Mesh => !!m);
  const positions = muscles.positions.slice();
  const cur = { ...muscles, positions };
  let clamped = 0, safety = 0;
  const frontSmooth = skinFrontSmooth(skin);
  const cartSternum = wallMeshes.filter((m) => !WALL_RIBS.includes(m.name));
  const lift = (ids: string[], extra: Mesh[], base = wallMeshes, sigma = PEC_SIGMA_M) => {
    const W = frontLines([...base, ...extra]);
    for (const id of ids) {
      const e = muscles.catalog.find((m) => m.id === id);
      if (!e) continue;
      const need = new Map<number, number>();
      for (const [k, z] of lineCrossings(meshOf(id, cur, e))) {
        if (z.length < 2) continue;
        const w = W.get(k);
        if (w === undefined) continue;
        const d = w + PEC_CLEARANCE_M + PEC_MARGIN_M - z[0]!;
        if (d > 0) need.set(k, d);
      }
      let mx = 0;
      for (const d of need.values()) mx = Math.max(mx, d);
      if (report) { const r = (report.pecMaxLiftM ??= {}); r[id] = Math.max(r[id] ?? 0, mx); }
      const F = gaussMaxField(need, sigma);
      // Where the lifted sheet would leave the skin it is thinned toward its deep face, by
      // smooth fields (not per line or per vertex, whose steps fold the sheet's faces through
      // each other): Bs = Gaussian average of the lifted deep face, T = Gaussian-max of the
      // needed thinning 1 − k, z' = Bs + (z + d − Bs)·(1 − T).
      const span = new Map<number, [number, number]>();
      for (const [k, z] of lineCrossings(meshOf(id, cur, e))) if (z.length >= 2) span.set(k, [z[0]!, z[z.length - 1]!]);
      const deep = new Map<number, number>();
      for (const [k, sp] of span) { const i = Math.floor(k / 65536); deep.set(k, sp[0] + F(i * s, (k - i * 65536) * s)); }
      const Bs = gaussAvgField(deep, THIN_SIGMA_M);
      const thin = new Map<number, number>();
      for (const [k, sp] of span) {
        const i = Math.floor(k / 65536), x = i * s, y = (k - i * 65536) * s, f = frontSmooth(x, y), b = Bs(x, y), top = sp[1] + F(x, y), cap = f - SKIN_CLEARANCE_M;
        if (!Number.isFinite(f) || !Number.isFinite(b) || !(top > cap) || top - b < 1e-4) continue;
        const kk = Math.max(cap - b, MIN_SHEET_M) / (top - b);
        if (kk < 1) thin.set(k, 1 - Math.max(0, kk));
      }
      const T = gaussMaxField(thin, THIN_SIGMA_M);
      for (let i = e.v0; i < e.v0 + e.verts; i++) {
        const x = positions[i * 3]!, y = positions[i * 3 + 1]!, z = positions[i * 3 + 2]!, d = F(x, y);
        if (d <= 0) continue;
        let nz = z + d;
        const k = 1 - Math.min(1, T(x, y)), b = Bs(x, y), f = frontSmooth(x, y);
        if (k < 1 && Number.isFinite(b)) { nz = b + (nz - b) * k; clamped++; }
        // Safety where the line span is unknown (sheet edges): never past the skin.
        if (Number.isFinite(f) && nz > f - SKIN_CLEARANCE_M) { nz = Math.max(z, f - SKIN_CLEARANCE_M); safety++; }
        positions[i * 3 + 2] = nz;
      }
    }
  };
  lift(PEC_MINOR, []);
  const minors = PEC_MINOR.map((id) => { const e = muscles.catalog.find((m) => m.id === id); return e ? meshOf(id, cur, e) : null; }).filter((m): m is Mesh => !!m);
  // Second pass: lines the thinning under the skin left short of the clearance.
  lift(PEC_MAJOR, minors);
  lift(PEC_MAJOR, minors);
  // Rectus abdominis / external oblique over cartilages 5–7 and the xiphoid.
  lift(MARGIN_SHEETS, [], cartSternum, MARGIN_SIGMA_M);
  // Fold-overs the lift and thinning made, relaxed; then the clearance pass again (it only adds
  // where a relaxed line fell short) and a last relaxation of what that pass turned over.
  const folds: Record<string, [number, number]> = {};
  // Pec major's relaxed vertices stay in front of the wall + minors it was lifted over (front-most
  // of the nearest line and its 4 neighbours, so the faces between them clear it too).
  const pecW = frontLines([...wallMeshes, ...minors]);
  const pecFloor = (x: number, y: number) => {
    const i = Math.round(x / s), j = Math.round(y / s);
    let w = -Infinity;
    for (const [a, b] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]] as const) { const z = pecW.get(key(i + a, j + b)); if (z !== undefined) w = Math.max(w, z); }
    return Number.isFinite(w) ? w + PEC_CLEARANCE_M + PEC_MARGIN_M : NaN;
  };
  const untangle = (ids: string[]) => { for (const id of ids) { const e = muscles.catalog.find((m) => m.id === id); if (e) { const r = untangleSheet(positions, cur, e, input.positions, frontSmooth, PEC_MAJOR.includes(id) ? pecFloor : undefined); folds[id] = [folds[id]?.[0] ?? r[0], r[1]]; } } };
  untangle([...PEC_MAJOR, ...MARGIN_SHEETS]);
  lift(PEC_MAJOR, minors);
  lift(MARGIN_SHEETS, [], cartSternum, MARGIN_SIGMA_M);
  untangle([...PEC_MAJOR, ...MARGIN_SHEETS]);
  if (report) report.foldFaces = folds;
  if (report) { report.pecSkinClampedVerts = clamped; report.pecSkinSafetyVerts = safety; }
  return cur;
}
