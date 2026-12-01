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

/** Smooth field ≥ every source: max over sources of p·exp(−r²/2σ²), on the line grid, bilinear between. */
export function gaussMaxField(src: Map<number, number>, sigma: number): (x: number, y: number) => number {
  const R = Math.ceil((3 * sigma) / s), G = new Map<number, number>();
  for (const [k, p] of src) {
    if (!(p > 0)) continue;
    const i0 = Math.floor(k / 65536), j0 = k - i0 * 65536;
    for (let di = -R; di <= R; di++) for (let dj = -R; dj <= R; dj++) {
      const r2 = (di * di + dj * dj) * s * s, v = p * Math.exp(-r2 / (2 * sigma * sigma));
      if (v < 1e-5) continue;
      const kk = key(i0 + di, j0 + dj);
      if (v > (G.get(kk) ?? 0)) G.set(kk, v);
    }
  }
  return (x, y) => {
    const fx = x / s, fy = y / s, i = Math.floor(fx), j = Math.floor(fy), u = fx - i, v = fy - j;
    const g = (a: number, b: number) => G.get(key(a, b)) ?? 0;
    return (1 - u) * (1 - v) * g(i, j) + u * (1 - v) * g(i + 1, j) + (1 - u) * v * g(i, j + 1) + u * v * g(i + 1, j + 1);
  };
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

export type ChestWallReport = { ribAlign: RibAlign; wallMaxPushM: number; wallPasses: number; pecMaxLiftM: Record<string, number>; pecSkinClampedVerts: number; pecOriginShiftM: number; edgeCarryM: Record<string, number> };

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
      const r = row(positions[i * 3 + 1]!), sh = shift.get(r) ?? 0, b = border.get(r);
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
    for (let i = e.v0; i < e.v0 + e.verts; i++) {
      const k = col(positions[i * 3]!), b = border.get(k);
      if (b === undefined) continue;
      let a = 0, w = 0;
      for (let d = -R; d <= R; d++) { const g = Math.exp(-(d * d) / (2 * sig * sig)); a = Math.max(a, g * (need.get(k + d) ?? 0)); w = 1; }
      if (a <= 0 || !w) continue;
      const depth = dir * (b - positions[i * 3 + 1]!);
      positions[i * 3 + 1] += dir * a * (1 - smooth(depth / EDGE_FADE_M));
      mx = Math.max(mx, a);
    }
    if (report) report[id] = mx;
  }
  return { ...muscles, positions };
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
  let clamped = 0;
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
      // Where the lifted sheet would leave the skin it is thinned (not clamped per vertex,
      // which would fold its two faces through each other): z' = B + (z + d − B)·k on its
      // line, B its lifted deep face, k fitting its lifted front under the skin.
      const span = new Map<number, [number, number]>();
      for (const [k, z] of lineCrossings(meshOf(id, cur, e))) if (z.length >= 2) span.set(k, [z[0]!, z[z.length - 1]!]);
      const spanAt = (x: number, y: number) => {
        const i = Math.round(x / s), j = Math.round(y / s);
        return span.get(key(i, j)) ?? span.get(key(i + 1, j)) ?? span.get(key(i - 1, j)) ?? span.get(key(i, j + 1)) ?? span.get(key(i, j - 1));
      };
      for (let i = e.v0; i < e.v0 + e.verts; i++) {
        const x = positions[i * 3]!, y = positions[i * 3 + 1]!, z = positions[i * 3 + 2]!, d = F(x, y);
        if (d <= 0) continue;
        let nz = z + d;
        const f = front(x, y), sp = spanAt(x, y);
        if (Number.isFinite(f) && sp) {
          const cap = f - SKIN_CLEARANCE_M, B = sp[0] + d, top = sp[1] + d;
          if (top > cap && top - B > 1e-4) {
            const k = Math.max(cap - B, MIN_SHEET_M) / (top - B);
            if (k < 1) { nz = B + (nz - B) * Math.max(0, k); clamped++; }
          }
        }
        // Safety where the line span is unknown (sheet edges): never past the skin.
        if (Number.isFinite(f) && nz > f - SKIN_CLEARANCE_M) nz = Math.max(z, f - SKIN_CLEARANCE_M);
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
  if (report) report.pecSkinClampedVerts = clamped;
  return cur;
}
