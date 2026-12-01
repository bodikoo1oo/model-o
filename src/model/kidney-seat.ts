/**
 * Kidneys onto the seated posterior abdominal wall.
 *
 * The HuBMAP HRA kidneys (CC BY 4.0) were placed at build time against the
 * raw BodyParts3D trunk; the spine seat then moves the lumbar column,
 * ribs and psoas / quadratus lumborum ~6 cm back and ~1.5 cm down, so the
 * kidneys were left in front of their bed (and, after it, against the
 * lateral rib cage). Each kidney is moved rigidly (shape and orientation
 * kept, only a translation):
 *
 *  - height: the midpoint of its poles at the midpoint of the T12 and L3
 *    vertebral bodies ("located between the T12 and L3 vertebrae", Garza &
 *    Leslie, Anatomy, Abdomen and Pelvis: Kidneys, StatPearls 2025,
 *    NBK482385; OpenStax Anatomy & Physiology 2e §25.1, CC BY 4.0: "The left
 *    kidney is located at about the T12 to L3 vertebrae, whereas the right is
 *    lower due to slight displacement by the liver"); the right kidney
 *    RIGHT_KIDNEY_DROP_LEVELS vertebral levels lower: Glodny et al. 2009
 *    (BMC Urol 9:19, CC BY 2.0; 64-slice MDCT, 1,040 adults, Table 1),
 *    midpoint of the renal pelvis at L-level 2.2 ± 0.7 right vs 2.1 ± 0.6
 *    left (L1 = 1, L2 = 2), i.e. 0.1 level, converted with this skeleton's
 *    own L1→L2 vertebra-centre (bounding-box mid) pitch. Where that height
 *    collides (the right kidney with the HRA liver), the search takes the
 *    least height shift that fits (≤ HEIGHT_SLACK_M): a collision
 *    constraint, not anatomy;
 *  - depth: slid straight back until it rests on psoas major or quadratus
 *    lumborum with BED_CLEARANCE_M ("the lower pole ... anterior to the
 *    psoas muscle and the lateral aspect of the quadratus lumborum", Garza &
 *    Leslie); if the ribs / back muscles / liver block that, the kidney is
 *    also moved medially (≤ MEDIAL_MAX_M), the least shift that lets it rest
 *    on the bed winning.
 *
 * Collision is exact along z: on a LINE_STEP_M grid of lines parallel to z
 * every closed obstacle's solid z-intervals are found by rasterising its
 * triangles onto the lines, and a shift dz is forbidden where the kidney's
 * extent on a line would overlap one. Thin open sheets (diaphragm, the
 * abdominal wall, intercostals) do not pair their crossings into solids and
 * are left out of the search; the tests check them separately.
 */
import type { OrgansData } from "./hra-organs.ts";
import type { MusclesData } from "./bp3d-muscles.ts";
import type { SkeletonData } from "./bp3d-bones.ts";

export const KIDNEY_IDS = ["kidney_l", "kidney_r"] as const;
/** Gap kept to the bed (m): numerical, not a fat thickness. */
export const BED_CLEARANCE_M = 0.001;
/** Right kidney below the left, in vertebral levels (Glodny et al. 2009: renal pelvis L 2.2 ± 0.7 right, 2.1 ± 0.6 left). */
export const RIGHT_KIDNEY_DROP_LEVELS = 0.1;
export const LINE_STEP_M = 0.002;
export const MEDIAL_MAX_M = 0.03;
/** Largest height shift from the cited level the search may use (collision constraint only). */
export const HEIGHT_SLACK_M = 0.03;
/** The bed: a kidney resting on one of these within BED_CLEARANCE_M + LINE_STEP_M. */
export const BED_IDS = ["psoas_major_l", "psoas_major_r", "quadratus_lumborum_l", "quadratus_lumborum_r"];
/** Closed obstacles behind / beside the kidneys. */
export const BLOCK_MUSCLES = [
  ...BED_IDS, "latissimus_dorsi_l", "latissimus_dorsi_r", "iliocostalis_lumborum_l", "iliocostalis_lumborum_r",
  "iliocostalis_thoracis_l", "iliocostalis_thoracis_r", "longissimus_thoracis_l", "longissimus_thoracis_r",
  "serratus_posterior_inferior_l", "serratus_posterior_inferior_r",
];
export const BLOCK_BONES = [
  "eleventh thoracic vertebra", "twelfth thoracic vertebra", "first lumbar vertebra", "second lumbar vertebra",
  "third lumbar vertebra", "fourth lumbar vertebra", "left tenth rib", "right tenth rib", "left eleventh rib", "right eleventh rib",
  "left twelfth rib", "right twelfth rib",
];
export const BLOCK_ORGANS = ["liver", "spleen"];

export type Mesh = { name: string; pos: ArrayLike<number>; idx: ArrayLike<number>; v0: number; verts: number };
export type KidneySeat = { dx: number; dy: number; dz: number; upperPole: number; lowerPole: number; restsOn: string; bedGapM: number; heightShiftM: number };
export type KidneySeatReport = Record<string, KidneySeat>;

const key = (i: number, j: number) => i * 65536 + j;
/** Sorted z crossings of a mesh with every grid line (x = i·s, y = j·s). */
export function lineCrossings(m: Mesh, s = LINE_STEP_M): Map<number, number[]> {
  const out = new Map<number, number[]>(), P = m.pos, I = m.idx;
  for (let t = 0; t < I.length; t += 3) {
    const a = (m.v0 + I[t]!) * 3, b = (m.v0 + I[t + 1]!) * 3, c = (m.v0 + I[t + 2]!) * 3;
    const ax = P[a]!, ay = P[a + 1]!, bx = P[b]!, by = P[b + 1]!, cx = P[c]!, cy = P[c + 1]!;
    const det = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
    if (Math.abs(det) < 1e-14) continue;
    for (let i = Math.ceil(Math.min(ax, bx, cx) / s); i * s <= Math.max(ax, bx, cx); i++) for (let j = Math.ceil(Math.min(ay, by, cy) / s); j * s <= Math.max(ay, by, cy); j++) {
      const x = i * s, y = j * s;
      const l1 = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / det, l2 = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / det, l3 = 1 - l1 - l2;
      if (l1 < 0 || l2 < 0 || l3 < 0) continue;
      const k = key(i, j);
      let arr = out.get(k);
      if (!arr) out.set(k, (arr = []));
      arr.push(l1 * P[a + 2]! + l2 * P[b + 2]! + l3 * P[c + 2]!);
    }
  }
  for (const v of out.values()) v.sort((p, q) => p - q);
  return out;
}
/** Solid z-intervals per line: crossings paired in order. */
export function lineSolids(m: Mesh, s = LINE_STEP_M): Map<number, [number, number][]> {
  const out = new Map<number, [number, number][]>();
  for (const [k, z] of lineCrossings(m, s)) { const iv: [number, number][] = []; for (let n = 0; n + 1 < z.length; n += 2) iv.push([z[n]!, z[n + 1]!]); if (iv.length) out.set(k, iv); }
  return out;
}

/** Free dz slots for a kidney (outer z extent per line) shifted by (di, dj) lines. */
function freeSlots(kid: Map<number, [number, number]>, obs: { name: string; solids: Map<number, [number, number][]> }[], di: number, dj: number, clearance: number, range: [number, number]) {
  const bad: { a: number; b: number; name: string }[] = [];
  for (const [k, [k0, k1]] of kid) {
    const kk = k + di * 65536 + dj;
    for (const o of obs) { const iv = o.solids.get(kk); if (iv) for (const [o0, o1] of iv) bad.push({ a: o0 - k1 - clearance, b: o1 - k0 + clearance, name: o.name }); }
  }
  bad.sort((p, q) => p.a - q.a);
  const free: { lo: number; hi: number; loBy: string }[] = [];
  let cur = range[0], by = "range";
  for (const f of bad) { if (f.a > cur) free.push({ lo: cur, hi: Math.min(f.a, range[1]), loBy: by }); if (f.b > cur) { cur = f.b; by = f.name; } if (cur >= range[1]) break; }
  if (cur < range[1]) free.push({ lo: cur, hi: range[1], loBy: by });
  return free.filter((f) => f.hi > f.lo);
}

export const meshOf = (name: string, d: { positions: ArrayLike<number>; indices: ArrayLike<number> }, e: { v0: number; verts: number; i0: number; indices: number }): Mesh => ({ name, pos: d.positions, idx: (d.indices as Uint16Array).subarray(e.i0, e.i0 + e.indices), v0: e.v0, verts: e.verts });
const yMidOf = (s: SkeletonData, n: string) => { const e = s.catalog.find((b) => b.english === n)!; let a = Infinity, b = -Infinity; for (let i = e.v0; i < e.v0 + e.verts; i++) { a = Math.min(a, s.positions[i * 3 + 1]!); b = Math.max(b, s.positions[i * 3 + 1]!); } return (a + b) / 2; };

/** RIGHT_KIDNEY_DROP_LEVELS in metres: that share of the L1→L2 vertebra-centre pitch. */
export function rightKidneyDropM(bones: SkeletonData): number {
  return RIGHT_KIDNEY_DROP_LEVELS * (yMidOf(bones, "first lumbar vertebra") - yMidOf(bones, "second lumbar vertebra"));
}

export function seatKidneys(organs: OrgansData, muscles: MusclesData, bones: SkeletonData, report?: KidneySeatReport, opts: { blockOrgans?: readonly string[] } = {}): OrgansData {
  const s = LINE_STEP_M, positions = organs.positions.slice();
  const obstacles = [
    ...BLOCK_MUSCLES.map((id) => { const e = muscles.catalog.find((m) => m.id === id); return e ? meshOf(id, muscles, e) : null; }),
    ...BLOCK_BONES.map((n) => { const e = bones.catalog.find((b) => b.english === n); return e ? meshOf(n, bones, e) : null; }),
    ...(opts.blockOrgans ?? BLOCK_ORGANS).map((id) => { const e = organs.catalog.find((o) => o.id === id); return e ? meshOf(id, organs, e) : null; }),
  ].filter((m): m is Mesh => !!m).map((m) => ({ name: m.name, solids: lineSolids(m) }));
  const yMid = (yMidOf(bones, "twelfth thoracic vertebra") + yMidOf(bones, "third lumbar vertebra")) / 2;
  const drop = rightKidneyDropM(bones);
  for (const id of KIDNEY_IDS) {
    const e = organs.catalog.find((o) => o.id === id);
    if (!e) continue;
    let ylo = Infinity, yhi = -Infinity;
    for (let i = e.v0; i < e.v0 + e.verts; i++) { ylo = Math.min(ylo, positions[i * 3 + 1]!); yhi = Math.max(yhi, positions[i * 3 + 1]!); }
    // Height target, rounded to the line grid so the kidney's lines stay on it.
    const dj0 = Math.round((yMid - (id === "kidney_r" ? drop : 0) - (ylo + yhi) / 2) / s);
    const kc = lineCrossings(meshOf(id, organs, e));
    const kid = new Map<number, [number, number]>();
    for (const [k, z] of kc) if (z.length >= 2) kid.set(k, [z[0]!, z[z.length - 1]!]);
    const medial = id === "kidney_l" ? -1 : 1, own = obstacles.filter((o) => o.name !== id);
    let best: { cost: number; di: number; dj: number; dz: number; by: string } | null = null;
    for (let h = 0; h * s <= HEIGHT_SLACK_M + 1e-9 && !best; h++) for (const sg of h ? [1, -1] : [1]) for (let m = 0; m * s <= MEDIAL_MAX_M + 1e-9; m++) {
      const di = medial * m, dj = dj0 + sg * h;
      const slots = freeSlots(kid, own, di, dj, BED_CLEARANCE_M, [-0.12, 0.06]);
      // The slot the kidney can slide back in from in front of everything, resting on the bed.
      for (const f of slots) {
        if (!BED_IDS.includes(f.loBy) || f.lo > 0.02) continue;
        // Height first: the least shift from the cited level that fits (a collision
        // constraint, e.g. the right kidney under the liver), then the least medial shift.
        const cost = 1000 * h * s + m * s + Math.max(0, -f.lo - 0.08);
        if (!best || cost < best.cost) best = { cost, di, dj, dz: f.lo, by: f.loBy };
      }
    }
    if (!best) continue; // nothing found: leave it (the tests flag it)
    const heightShiftM = (best.dj - dj0) * s;
    const dx = best.di * s, dy = best.dj * s;
    for (let i = e.v0; i < e.v0 + e.verts; i++) { positions[i * 3] += dx; positions[i * 3 + 1] += dy; positions[i * 3 + 2] += best.dz; }
    if (report) report[id] = { dx, dy, dz: best.dz, upperPole: yhi + dy, lowerPole: ylo + dy, restsOn: best.by, bedGapM: BED_CLEARANCE_M, heightShiftM };
  }
  return { ...organs, positions };
}
