/**
 * Trapezius and infraspinatus seated from the official pack onto the
 * seated axial skeleton and girdle (display only; official BodyParts3D
 * meshes, only moved).
 *
 * The spine seat's AP remap squeezes everything between the back skin and
 * the spinous tips toward the new (more anterior) female anchor, so the
 * trapezius sheet is crushed 222 → 110 cm³ (−50 %). The infraspinatus
 * (official 80.7 cm³ = the female MRI mean, Vidt et al. 2012, J Biomech
 * 45:334, women ≥ 65 y: 80.7 ± 11.5 cm³) is thinned by the same spine
 * seat (80.7 → 64.5) and then by the shoulder-cap radial squeeze (71.6 →
 * 62.2). This post-step, like seatDeltoid, does not rewrite those
 * shared steps: each muscle is taken from the pack and follows its bones.
 *
 * Trapezius (Gray 1918: origin on the medial third of the superior nuchal
 * line, the nuchal ligament and the C7–T12 spinous processes; insertion
 * on the lateral third of the clavicle, the acromion and the spine of the
 * scapula): the belly follows the pack → seated rigid motion of the
 * occipital bone and of the C/T vertebrae, interpolated along packed
 * height. The insertions are put on the seated scapula and clavicle
 * (Horn 1987 rigid fit — the chest-wall step scales the clavicle, det
 * ≈ 1.43, which would tear the sheet) by a harmonic correction so the
 * mid-sheet is not a blend of two different motions. The official sheet
 * then sits up to ~33 mm outside the female back skin; a Gaussian-smoothed
 * inward field along the skin normal tucks it under, and a smooth column
 * thicken restores volume into the remaining room (leaving a fat margin).
 *
 * Infraspinatus (Gray 1918: infraspinous fossa; insertion on the middle
 * facet of the greater tubercle of the humerus): a soft-min blend of the
 * scapula and the humerus, then the same skin push and thicken.
 *
 * Upper-trapezius thickness is compared with ultrasound in women at the
 * midpoint of the acromion–C7 line (A-mode / B-mode: muscle 10.43 ± 2.59 /
 * 10.56 ± 2.64 mm, subcutaneous fat 8.73 ± 2.67 / 8.84 ± 2.71 mm). The
 * official 222 cm³ is not forced past that fat layer if the skin leaves
 * no room.
 */
import type { MusclesData } from "./bp3d-muscles.ts";
import type { SkeletonData } from "./bp3d-bones.ts";
import type { MakeHumanSkinData } from "./mh-skin.ts";
import { makeMeshSdf } from "./mesh-sdf.ts";
import { makePointGrid } from "./point-grid.ts";
import { harmonicField, keepInsideSkin, meshGraph } from "./arm-flexor-seat.ts";
import { boneMotion, moveBy, type BoneMotion } from "./deltoid-seat.ts";
import { rigidFit } from "./psoas-seat.ts";
import { flippedFaces, meshVolume } from "./shoulder-contour.ts";

type V3 = [number, number, number];
export const SHEET_BLEND_M = 0.02;
/** Trapezius insertions follow the scapula / clavicle fully within this distance, faded out by TRAP_INSERTION_FADE_M (Gray 1918). */
export const TRAP_INSERTION_NEAR_M = 0.008;
export const TRAP_INSERTION_FADE_M = 0.10;
/** Outward room kept free under the skin (a minimal fat layer). */
export const SHEET_ROOM_MARGIN_M = 0.002;
/** Share of the room under the skin a sheet may take back. */
export const SHEET_ROOM_SHARE = 1;
/** Spatial width of the inward skin-fit field (keeps the sheet from tearing). */
export const SHEET_FIT_SIGMA_M = 0.04;
/** Target fraction of the official pack volume when the skin has room. */
export const SHEET_VOL_TARGET = 0.85;

const AXIS_NAMES = [
  "occipital bone", "atlas", "axis",
  "third cervical vertebra", "fourth cervical vertebra", "fifth cervical vertebra",
  "sixth cervical vertebra", "seventh cervical vertebra",
  "first thoracic vertebra", "second thoracic vertebra", "third thoracic vertebra",
  "fourth thoracic vertebra", "fifth thoracic vertebra", "sixth thoracic vertebra",
  "seventh thoracic vertebra", "eighth thoracic vertebra", "ninth thoracic vertebra",
  "tenth thoracic vertebra", "eleventh thoracic vertebra", "twelfth thoracic vertebra",
] as const;

function bonePts(S: SkeletonData, english: string, step = 1) {
  const b = S.catalog.find((x) => x.english === english);
  const o: number[] = [];
  if (!b) return o;
  for (let i = 0; i < b.verts; i += step) o.push(S.positions[(b.v0 + i) * 3]!, S.positions[(b.v0 + i) * 3 + 1]!, S.positions[(b.v0 + i) * 3 + 2]!);
  return o;
}
function centroidY(pts: number[]) {
  let s = 0, n = 0;
  for (let i = 1; i < pts.length; i += 3) { s += pts[i]!; n++; }
  return n ? s / n : NaN;
}
/** Horn rigid pack→seated motion of one bone, as a BoneMotion (linear part is a rotation). */
function rigidBoneMotion(packed: SkeletonData, seated: SkeletonData, english: string): BoneMotion | null {
  const a = packed.catalog.find((x) => x.english === english), b = seated.catalog.find((x) => x.english === english);
  if (!a || !b || a.verts !== b.verts || a.verts < 3) return null;
  const A = new Float32Array(a.verts * 3), B = new Float32Array(b.verts * 3);
  for (let i = 0; i < a.verts; i++) {
    for (let k = 0; k < 3; k++) {
      A[i * 3 + k] = packed.positions[(a.v0 + i) * 3 + k]!;
      B[i * 3 + k] = seated.positions[(b.v0 + i) * 3 + k]!;
    }
  }
  const apply = rigidFit(A, B, a.verts);
  const c: V3 = [0, 0, 0], t: V3 = [0, 0, 0];
  for (let i = 0; i < a.verts; i++) for (let k = 0; k < 3; k++) { c[k] += A[i * 3 + k]! / a.verts; t[k] += B[i * 3 + k]! / a.verts; }
  const e0 = apply([c[0] + 1, c[1], c[2]]), e1 = apply([c[0], c[1] + 1, c[2]]), e2 = apply([c[0], c[1], c[2] + 1]);
  const m = [e0[0] - t[0], e1[0] - t[0], e2[0] - t[0], e0[1] - t[1], e1[1] - t[1], e2[1] - t[1], e0[2] - t[2], e1[2] - t[2], e2[2] - t[2]];
  return { m, t, c, err: 0 };
}

type AxisNode = { y: number; m: BoneMotion };
function axisChain(bonesPacked: SkeletonData, bones: SkeletonData): { nodes: AxisNode[]; grid: ReturnType<typeof makePointGrid> } {
  const nodes: AxisNode[] = [];
  const all: number[] = [];
  for (const n of AXIS_NAMES) {
    const m = boneMotion(bonesPacked, bones, n);
    const pts = bonePts(bonesPacked, n, 2);
    if (!m || pts.length < 6) continue;
    nodes.push({ y: centroidY(pts), m });
    for (const v of pts) all.push(v);
  }
  nodes.sort((a, b) => a.y - b.y);
  return { nodes, grid: makePointGrid(all, 0.01) };
}
function moveAlongAxis(nodes: AxisNode[], x: number, y: number, z: number): V3 {
  if (!nodes.length) return [x, y, z];
  if (y <= nodes[0]!.y) return moveBy(nodes[0]!.m, x, y, z);
  const last = nodes[nodes.length - 1]!;
  if (y >= last.y) return moveBy(last.m, x, y, z);
  let i = 0;
  while (i + 1 < nodes.length && nodes[i + 1]!.y < y) i++;
  const a = nodes[i]!, b = nodes[i + 1]!;
  const t = (y - a.y) / Math.max(1e-9, b.y - a.y);
  const pa = moveBy(a.m, x, y, z), pb = moveBy(b.m, x, y, z);
  return [pa[0] + t * (pb[0] - pa[0]), pa[1] + t * (pb[1] - pa[1]), pa[2] + t * (pb[2] - pa[2])];
}

type Graph = ReturnType<typeof meshGraph>;
type Sdf = ReturnType<typeof makeMeshSdf>;

/** Pull vertices that sit outside the skin inward along the skin normal, with a Gaussian-smoothed magnitude so neighbouring columns do not tear. */
function fitSheetPass(e: MusclesData["catalog"][number], g: Graph, pos: Float32Array, sdf: Sdf, margin: number, sigma: number, close = 0.4) {
  const n = e.verts;
  const mag0 = new Float32Array(n), nrm = new Float32Array(n * 3);
  const cell = 0.01;
  const cells = new Map<string, { x: number; y: number; z: number; mag: number; w: number }>();
  const key = (x: number, y: number, z: number) => `${Math.floor(x / cell)},${Math.floor(y / cell)},${Math.floor(z / cell)}`;
  for (let i = 0; i < n; i++) {
    if (g.rep[i] !== i) continue;
    const k = (e.v0 + i) * 3;
    const h = sdf(pos[k]!, pos[k + 1]!, pos[k + 2]!);
    if (!Number.isFinite(h.d)) continue;
    mag0[i] = Math.max(0, h.d + margin);
    nrm[i * 3] = h.nx; nrm[i * 3 + 1] = h.ny; nrm[i * 3 + 2] = h.nz;
    const kk = key(pos[k]!, pos[k + 1]!, pos[k + 2]!);
    const c = cells.get(kk);
    if (!c) cells.set(kk, { x: pos[k]!, y: pos[k + 1]!, z: pos[k + 2]!, mag: mag0[i]!, w: 1 });
    else { c.x += pos[k]!; c.y += pos[k + 1]!; c.z += pos[k + 2]!; c.mag += mag0[i]!; c.w += 1; }
  }
  const list = [...cells.values()].map((c) => ({ x: c.x / c.w, y: c.y / c.w, z: c.z / c.w, mag: c.mag / c.w }));
  const mag = new Float32Array(n);
  const s2 = 2 * sigma * sigma, reach = 3 * sigma, r2max = reach * reach;
  for (let i = 0; i < n; i++) {
    if (g.rep[i] !== i) continue;
    const k = (e.v0 + i) * 3, x = pos[k]!, y = pos[k + 1]!, z = pos[k + 2]!;
    let ws = 0, sm = 0;
    for (const c of list) {
      const r2 = (c.x - x) ** 2 + (c.y - y) ** 2 + (c.z - z) ** 2;
      if (r2 > r2max) continue;
      const w = Math.exp(-r2 / s2); ws += w; sm += w * c.mag;
    }
    const smth = ws > 1e-12 ? sm / ws : mag0[i]!;
    mag[i] = smth + close * Math.max(0, mag0[i]! - smth);
  }
  for (let i = 0; i < n; i++) {
    const r = g.rep[i]!, o = (e.v0 + i) * 3, m = mag[r]!;
    if (m <= 0) continue;
    pos[o] -= m * nrm[r * 3]!; pos[o + 1] -= m * nrm[r * 3 + 1]!; pos[o + 2] -= m * nrm[r * 3 + 2]!;
  }
}
function maxOutside(e: MusclesData["catalog"][number], g: Graph, pos: Float32Array, sdf: Sdf, margin: number) {
  let mx = 0;
  for (let i = 0; i < e.verts; i++) {
    if (g.rep[i] !== i) continue;
    const k = (e.v0 + i) * 3;
    const h = sdf(pos[k]!, pos[k + 1]!, pos[k + 2]!);
    if (Number.isFinite(h.d) && h.d + margin > mx) mx = h.d + margin;
  }
  return mx;
}
function fitSheetUnderSkin(e: MusclesData["catalog"][number], g: Graph, pos: Float32Array, sdf: Sdf, margin = SHEET_ROOM_MARGIN_M, sigma = SHEET_FIT_SIGMA_M) {
  for (let p = 0; p < 6; p++) {
    if (maxOutside(e, g, pos, sdf, margin) < 0.0015) break;
    fitSheetPass(e, g, pos, sdf, margin, sigma, 0.4);
  }
}

const COLUMN_CELL_M = 0.01;
const COLUMN_SIGMA_M = 0.04;
const REGROW_MARGIN_M = 0.0035;
function regrowSheet(data: MusclesData, e: MusclesData["catalog"][number], g: Graph, pos: Float32Array, sdf: Sdf, target: number, share = SHEET_ROOM_SHARE): number {
  const n = e.verts;
  const dep = new Float32Array(n), nrm = new Float32Array(n * 3), qs = new Float32Array(n * 3);
  const ok = new Uint8Array(n);
  const cells = new Map<string, { out: number; inn: number; x: number; y: number; z: number }>();
  const key = (x: number, y: number, z: number) => `${Math.floor(x / COLUMN_CELL_M)},${Math.floor(y / COLUMN_CELL_M)},${Math.floor(z / COLUMN_CELL_M)}`;
  for (let i = 0; i < n; i++) {
    if (g.rep[i] !== i) continue;
    const k = (e.v0 + i) * 3;
    const h = sdf(pos[k]!, pos[k + 1]!, pos[k + 2]!);
    if (!Number.isFinite(h.d) || h.d > 0) continue;
    ok[i] = 1; dep[i] = -h.d;
    nrm[i * 3] = h.nx; nrm[i * 3 + 1] = h.ny; nrm[i * 3 + 2] = h.nz;
    qs[i * 3] = h.qx; qs[i * 3 + 1] = h.qy; qs[i * 3 + 2] = h.qz;
    const kk = key(h.qx, h.qy, h.qz);
    const c = cells.get(kk);
    if (!c) cells.set(kk, { out: -h.d, inn: -h.d, x: h.qx, y: h.qy, z: h.qz });
    else { c.out = Math.min(c.out, -h.d); c.inn = Math.max(c.inn, -h.d); }
  }
  const list = [...cells.values()];
  const room = new Float32Array(n), phi = new Float32Array(n);
  const s2 = 2 * COLUMN_SIGMA_M ** 2;
  for (let i = 0; i < n; i++) {
    if (!ok[i]) continue;
    const qx = qs[i * 3]!, qy = qs[i * 3 + 1]!, qz = qs[i * 3 + 2]!;
    let ws = 0, o = 0, inn = 0;
    for (const c of list) {
      const r2 = (c.x - qx) ** 2 + (c.y - qy) ** 2 + (c.z - qz) ** 2;
      if (r2 > 9 * s2) continue;
      const w = Math.exp(-r2 / s2); ws += w; o += w * c.out; inn += w * c.inn;
    }
    if (ws < 1e-9) continue;
    o /= ws; inn /= ws;
    room[i] = Math.max(0, o - REGROW_MARGIN_M);
    phi[i] = inn - o > 1e-4 ? Math.max(0, Math.min(1, (inn - dep[i]!) / (inn - o))) : 1;
  }
  const safe = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    if (!ok[i]) continue;
    safe[i] = Math.max(0, dep[i]! - REGROW_MARGIN_M);
  }
  const base = pos.slice(e.v0 * 3, (e.v0 + n) * 3);
  const apply = (k: number) => {
    for (let i = 0; i < n; i++) {
      const r = g.rep[i]!, o = (e.v0 + i) * 3;
      const m = Math.min(k * room[r]! * phi[r]!, safe[r]!);
      for (let d = 0; d < 3; d++) pos[o + d] = base[i * 3 + d]! + m * nrm[r * 3 + d]!;
    }
  };
  const vol = (k: number) => { apply(k); return meshVolume(data, e, pos); };
  const v0 = meshVolume(data, e, pos);
  if (v0 >= target) { apply(0); return v0; }
  const vMax = vol(share);
  if (vMax <= target) return vMax;
  let lo = 0, hi = share;
  for (let it = 0; it < 12; it++) { const mid = (lo + hi) / 2; if (vol(mid) < target) lo = mid; else hi = mid; }
  return vol(hi);
}

function softmin(ds: number[]): number[] {
  const m = Math.min(...ds);
  const w = ds.map((d) => Math.exp(-(d - m) / SHEET_BLEND_M));
  const s = w.reduce((a, b) => a + b, 0);
  return w.map((v) => v / s);
}


function edgeOver2(data: MusclesData, e: MusclesData["catalog"][number], A: ArrayLike<number>, B: ArrayLike<number>) {
  const I = data.indices;
  let n = 0, k = 0;
  for (let t = e.i0; t < e.i0 + e.indices; t += 3) {
    for (const [p, q] of [[0, 1], [1, 2], [2, 0]] as const) {
      const a = (e.v0 + I[t + p]!) * 3, b = (e.v0 + I[t + q]!) * 3;
      const l0 = Math.hypot(A[a]! - A[b]!, A[a + 1]! - A[b + 1]!, A[a + 2]! - A[b + 2]!);
      if (l0 < 1e-5) continue;
      n++;
      if (Math.hypot(B[a]! - B[b]!, B[a + 1]! - B[b + 1]!, B[a + 2]! - B[b + 2]!) / l0 > 2) k++;
    }
  }
  return n ? k / n : 0;
}
const FLIP_LIMIT = 0.003;
const STRETCH_LIMIT = 0.01;
function sheetQualityOk(data: MusclesData, e: MusclesData["catalog"][number], packPos: ArrayLike<number>, pos: Float32Array) {
  if (edgeOver2(data, e, packPos, pos) > STRETCH_LIMIT) return false;
  return flippedFaces(data, e, packPos, pos).length / (e.indices / 3) <= FLIP_LIMIT;
}


/** Nudge only flipped-face vertices toward their neighbours, keeping a step only when the flipped count falls and stretch stays in range. */
function unflipGreedy(data: MusclesData, e: MusclesData["catalog"][number], g: Graph, pos: Float32Array, ref: ArrayLike<number>, limit = FLIP_LIMIT, rounds = 8) {
  const I = data.indices, n = e.verts;
  for (let r = 0; r < rounds; r++) {
    const fl = flippedFaces(data, e, ref, pos);
    if (fl.length / (e.indices / 3) <= limit) return;
    const n0 = fl.length;
    const mark = new Uint8Array(n);
    for (const t of fl) for (const k of [I[t]!, I[t + 1]!, I[t + 2]!]) mark[g.rep[k]!] = 1;
    const before = pos.slice(e.v0 * 3, (e.v0 + n) * 3);
    for (let i = 0; i < n; i++) {
      if (g.rep[i] !== i || !mark[i]) continue;
      const nb = g.nb[i]!;
      if (!nb.length) continue;
      let x = 0, y = 0, z = 0;
      for (const j of nb) { const o = (e.v0 + j) * 3; x += pos[o]!; y += pos[o + 1]!; z += pos[o + 2]!; }
      const o = (e.v0 + i) * 3, a = 0.2, inv = 1 / nb.length;
      pos[o] = (1 - a) * pos[o]! + a * x * inv;
      pos[o + 1] = (1 - a) * pos[o + 1]! + a * y * inv;
      pos[o + 2] = (1 - a) * pos[o + 2]! + a * z * inv;
    }
    for (let i = 0; i < n; i++) if (g.rep[i] !== i) {
      const r0 = g.rep[i]!, o = (e.v0 + i) * 3, q = (e.v0 + r0) * 3;
      pos[o] = pos[q]!; pos[o + 1] = pos[q + 1]!; pos[o + 2] = pos[q + 2]!;
    }
    const n1 = flippedFaces(data, e, ref, pos).length;
    if (n1 >= n0 || !sheetQualityOk(data, e, ref, pos) && n1 / (e.indices / 3) > limit) {
      pos.set(before, e.v0 * 3);
      return;
    }
  }
}

export type SheetSnap = { follow: Float32Array; pushed: Float32Array; after: Float32Array };
export type SheetReport = Record<string, { volPack: number; volFollow: number; volPushed: number; volAfter: number; snap?: SheetSnap }>;

function finishSheet(data: MusclesData, packed: MusclesData, e: MusclesData["catalog"][number], g: Graph, pos: Float32Array, W: ArrayLike<number>, skin: MakeHumanSkinData, sdf: Sdf, report?: SheetReport, opts?: { fit?: boolean; targetFrac?: number }) {
  const volFollow = meshVolume(packed, e, pos);
  const snapFollow = pos.slice(e.v0 * 3, (e.v0 + e.verts) * 3);
  const steps: Record<string, Float32Array> = { follow: snapFollow };
  if (opts?.fit) { fitSheetUnderSkin(e, g, pos, sdf); steps.fit = pos.slice(e.v0 * 3, (e.v0 + e.verts) * 3); }
  unflipGreedy(packed, e, g, pos, W); steps.unflip = pos.slice(e.v0 * 3, (e.v0 + e.verts) * 3);
  if (maxOutside(e, g, pos, sdf, 0) > 0) keepInsideSkin(data, pos, e, skin, sdf);
  steps.push1 = pos.slice(e.v0 * 3, (e.v0 + e.verts) * 3);
  const volPushed = meshVolume(packed, e, pos);
  const snapPushed = pos.slice(e.v0 * 3, (e.v0 + e.verts) * 3);
  const volPack = meshVolume(packed, e, W as Float32Array);
  const target = volPack * (opts?.targetFrac ?? 1);
  if (meshVolume(packed, e, pos) < target) {
    // Take the largest outward thicken that still keeps stretch and flips
    // in range. Forcing the official 222 cm³ under the female back skin
    // tears the official tessellation (the official upper trapezius is
    // thicker than ultrasound of the same site in women).
    const before = pos.slice(e.v0 * 3, (e.v0 + e.verts) * 3);
    const tryK = (share: number) => {
      pos.set(before, e.v0 * 3);
      regrowSheet(packed, e, g, pos, sdf, target, share);
      return sheetQualityOk(packed, e, W, pos);
    };
    if (!tryK(SHEET_ROOM_SHARE)) {
      let lo = 0, hi = SHEET_ROOM_SHARE;
      for (let it = 0; it < 10; it++) {
        const mid = (lo + hi) / 2;
        if (tryK(mid)) lo = mid; else hi = mid;
      }
      tryK(lo);
    }
    steps.regrow0 = pos.slice(e.v0 * 3, (e.v0 + e.verts) * 3);
    if (maxOutside(e, g, pos, sdf, 0) > 0) keepInsideSkin(data, pos, e, skin, sdf);
  }
  if (report) {
    report[e.id] = { volPack, volFollow, volPushed, volAfter: meshVolume(packed, e, pos), snap: { follow: snapFollow, pushed: snapPushed, after: pos.slice(e.v0 * 3, (e.v0 + e.verts) * 3) } };
    (report[e.id] as SheetReport[string] & { steps?: Record<string, Float32Array> }).steps = steps;
  }
}

export function seatTrapezius(data: MusclesData, packed: MusclesData, bonesPacked: SkeletonData, bones: SkeletonData, skin: MakeHumanSkinData, report?: SheetReport): MusclesData {
  const pos = new Float32Array(data.positions);
  const sdf = makeMeshSdf(skin.positions, skin.indices, skin.normals, 0.01);
  const axis = axisChain(bonesPacked, bones);
  for (const [s, side] of [["l", "left"], ["r", "right"]] as const) {
    const e = packed.catalog.find((m) => m.id === `trapezius_${s}`);
    const Sc = boneMotion(bonesPacked, bones, `${side} scapula`);
    const Cl = rigidBoneMotion(bonesPacked, bones, `${side} clavicle`);
    if (!e || !Sc || !Cl || !axis.nodes.length) continue;
    const gS = makePointGrid(bonePts(bonesPacked, `${side} scapula`), 0.01);
    const gC = makePointGrid(bonePts(bonesPacked, `${side} clavicle`), 0.01);
    const W = packed.positions;
    const g = meshGraph(packed, e, W as Float32Array);
    // The belly follows the axial skeleton (piecewise-rigid along packed
    // height, volume kept). The insertions are put on the seated scapula
    // and clavicle; that correction is a harmonic field so the sheet is
    // not torn between two different rigid motions.
    const q = new Float32Array(e.verts * 3);
    const fixed = new Map<number, V3>();
    const reach = TRAP_INSERTION_NEAR_M + TRAP_INSERTION_FADE_M;
    for (let i = 0; i < e.verts; i++) {
      const k = (e.v0 + i) * 3, x = W[k]!, y = W[k + 1]!, z = W[k + 2]!;
      const pa = moveAlongAxis(axis.nodes, x, y, z);
      q[i * 3] = pa[0]; q[i * 3 + 1] = pa[1]; q[i * 3 + 2] = pa[2];
      if (g.rep[i] !== i) continue;
      const ds = gS.nearest(x, y, z, 0.2), dc = gC.nearest(x, y, z, 0.2);
      if (ds <= TRAP_INSERTION_NEAR_M || dc <= TRAP_INSERTION_NEAR_M) {
        const ps = moveBy(Sc, x, y, z), pc = moveBy(Cl, x, y, z);
        const wr = dc + 1e-9, wl = ds + 1e-9;
        const t: V3 = ds <= dc
          ? (dc < reach ? [(wl * ps[0] + wr * pc[0]) / (wl + wr), (wl * ps[1] + wr * pc[1]) / (wl + wr), (wl * ps[2] + wr * pc[2]) / (wl + wr)] : ps)
          : (ds < reach ? [(wl * ps[0] + wr * pc[0]) / (wl + wr), (wl * ps[1] + wr * pc[1]) / (wl + wr), (wl * ps[2] + wr * pc[2]) / (wl + wr)] : pc);
        fixed.set(i, [t[0] - pa[0], t[1] - pa[1], t[2] - pa[2]]);
      } else if (ds > reach && dc > reach) {
        fixed.set(i, [0, 0, 0]);
      }
    }
    const u = fixed.size ? harmonicField(g.nb, fixed, 1200) : new Float32Array(e.verts * 3);
    for (let i = 0; i < e.verts; i++) {
      const r = g.rep[i]!, o = (e.v0 + i) * 3;
      for (let j = 0; j < 3; j++) pos[o + j] = q[i * 3 + j]! + u[r * 3 + j]!;
    }
    finishSheet(data, packed, e, g, pos, W, skin, sdf, report, { fit: true, targetFrac: SHEET_VOL_TARGET });
  }
  return { ...data, positions: pos };
}

export function seatInfraspinatus(data: MusclesData, packed: MusclesData, bonesPacked: SkeletonData, bones: SkeletonData, skin: MakeHumanSkinData, report?: SheetReport): MusclesData {
  const pos = new Float32Array(data.positions);
  const sdf = makeMeshSdf(skin.positions, skin.indices, skin.normals, 0.01);
  for (const [s, side] of [["l", "left"], ["r", "right"]] as const) {
    const e = packed.catalog.find((m) => m.id === `infraspinatus_${s}`);
    const H = boneMotion(bonesPacked, bones, `${side} humerus`);
    const Sc = boneMotion(bonesPacked, bones, `${side} scapula`);
    if (!e || !H || !Sc) continue;
    const gH = makePointGrid(bonePts(bonesPacked, `${side} humerus`), 0.01);
    const gS = makePointGrid(bonePts(bonesPacked, `${side} scapula`), 0.01);
    const W = packed.positions;
    const g = meshGraph(packed, e, W as Float32Array);
    for (let i = 0; i < e.verts; i++) {
      const k = (e.v0 + i) * 3, x = W[k]!, y = W[k + 1]!, z = W[k + 2]!;
      const dh = gH.nearest(x, y, z, 0.2), ds = gS.nearest(x, y, z, 0.2);
      const w = softmin([dh, ds]);
      const ph = moveBy(H, x, y, z), ps = moveBy(Sc, x, y, z);
      const o = (e.v0 + i) * 3;
      for (let j = 0; j < 3; j++) pos[o + j] = w[0]! * ph[j]! + w[1]! * ps[j]!;
    }
    // Already fits under the skin with official volume; do not run the wide
    // trapezius inward field (it would thin a muscle that is not a back sheet).
    finishSheet(data, packed, e, g, pos, W, skin, sdf, report, { fit: false, targetFrac: 1 });
  }
  return { ...data, positions: pos };
}

/** Infraspinatus first (it lies under the posterior deltoid), then the trapezius sheet. */
export function seatTrapAndInfra(data: MusclesData, packed: MusclesData, bonesPacked: SkeletonData, bones: SkeletonData, skin: MakeHumanSkinData, report?: SheetReport): MusclesData {
  return seatTrapezius(seatInfraspinatus(data, packed, bonesPacked, bones, skin, report), packed, bonesPacked, bones, skin, report);
}
