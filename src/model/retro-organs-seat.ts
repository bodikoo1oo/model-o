/**
 * After the kidneys are seated (kidney-seat.ts): the HRA pancreas and colon
 * (CC BY 4.0) moved off them rigidly, and the HRA ureters re-routed from the
 * moved kidneys down to the bladder.
 *
 *  - Pancreas, large intestine: one translation each (shape and orientation
 *    kept), the least one (Euclidean) after which no z-line through them
 *    meets a kidney's solid within CLEAR_M. Exact along z on the
 *    LINE_STEP_M grid like the kidney seat; x / y in grid steps.
 *  - Ureters: "The ureter ... descends on the anterior surface of the psoas
 *    major ... crosses the pelvic brim ... to the posterolateral aspect of the
 *    bladder" (OpenStax Anatomy & Physiology 2e §25.5, CC BY 4.0; Gray 1918
 *    "the ureter ... descends ... upon the Psoas major"). Each official tube
 *    keeps its own cross-section and length share; only its centre line is
 *    replaced: hilum of the moved kidney → front of the seated psoas major
 *    (URETER_CLEARANCE_M in front of it) down to the pelvic brim (the
 *    sacral promontory's height) → its own official end at the bladder.
 */
import type { OrgansData } from "./hra-organs.ts";
import type { MusclesData } from "./bp3d-muscles.ts";
import type { SkeletonData } from "./bp3d-bones.ts";
import { KIDNEY_IDS, LINE_STEP_M, lineSolids, meshOf, type Mesh } from "./kidney-seat.ts";
import { windingNumber } from "./psoas-seat.ts";
import { makeMeshSdf } from "./mesh-sdf.ts";
const winding = (m: Mesh, p: V3) => windingNumber((m.pos as Float32Array).subarray(m.v0 * 3, (m.v0 + m.verts) * 3), m.idx as Uint32Array, p);

/** Rigidly shifted off the kidneys. The colon is not: a rigid shift that clears it moves it 5.3 cm (over the ilium, into psoas); it is pressed locally instead (pressColonOffKidneys). */
export const CLEAR_IDS = ["pancreas"] as const;
export const CLEAR_M = 0.001;
export const CLEAR_SEARCH_M = 0.04;
export const URETER_IDS = { l: "ureter_l", r: "ureter_r" } as const;
export const URETER_CLEARANCE_M = 0.001;
export const URETER_STEP_M = 0.004;

type V3 = [number, number, number];
const s = LINE_STEP_M;

export type RetroReport = { shifts: Record<string, V3>; soft: Record<string, string[]>; colonPress: { iterations: number; sources: number[]; maxMm: number; moved: number }; colonRounds: { kidney: string; dir: V3; mm: number; overlap: number }[]; colonShift: { kidney: string; dir: V3; mm: number; overlap: [number, number]; stretch: number }[]; ureters: Record<string, { hilum: V3; brim: V3; end: V3; lengthBefore: number; lengthAfter: number }> };

type Solids = Map<number, [number, number][]>;
function solidsOf(list: { pos: ArrayLike<number>; idx: ArrayLike<number>; v0: number; verts: number; name: string }[]): Solids {
  const out: Solids = new Map();
  for (const m of list) for (const [k, iv] of lineSolids(m)) out.set(k, [...(out.get(k) ?? []), ...iv]);
  return out;
}
/** Per line, the union of its intervals (sorted, disjoint). */
function union(a: Solids): Solids {
  for (const [k, iv] of a) {
    iv.sort((p, q) => p[0] - q[0]);
    const m: [number, number][] = [];
    for (const [p, q] of iv) { const l = m.at(-1); if (l && p <= l[1]) l[1] = Math.max(l[1], q); else m.push([p, q]); }
    a.set(k, m);
  }
  return a;
}
/** Grow solids by one line in x and y so contacts between lines count too. */
function dilate(a: Solids): Solids {
  const out: Solids = new Map();
  for (const [k, iv] of a) for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) { const kk = k + di * 65536 + dj; const o = out.get(kk); if (o) o.push(...iv.map((x) => [x[0], x[1]] as [number, number])); else out.set(kk, iv.map((x) => [x[0], x[1]] as [number, number])); }
  return union(out);
}
/** Summed z-length of a ∩ b with a shifted by (di, dj, dz). */
function overlapLen(a: Solids, b: Solids, di: number, dj: number, dz: number): number {
  let n = 0;
  for (const [k, iv] of a) { const bb = b.get(k + di * 65536 + dj); if (bb) for (const [a0, a1] of iv) for (const [b0, b1] of bb) n += Math.max(0, Math.min(a1 + dz, b1) - Math.max(a0 + dz, b0)); }
  return n;
}
/**
 * The least translation of solid `a` after which it is CLEAR_M clear of every
 * `hard` solid (exact along z, on the grid in x / y), with each metre of
 * `soft` overlap it adds over its start counted as SOFT_WEIGHT metres of travel.
 */
export const SOFT_WEIGHT = 0.1;
export function freeShift(a: Solids, hard: Solids, soft: Solids | null, searchM = CLEAR_SEARCH_M, accept: (v: V3) => boolean = () => true): V3 | null {
  const R = Math.round(searchM / s), cands: { c: number; v: V3 }[] = [];
  for (let di = -R; di <= R; di++) for (let dj = -R; dj <= R; dj++) {
    const bad: [number, number][] = [];
    for (const [k, iv] of a) { const kk = hard.get(k + di * 65536 + dj); if (kk) for (const [o0, o1] of iv) for (const [k0, k1] of kk) bad.push([k0 - o1 - CLEAR_M, k1 - o0 + CLEAR_M]); }
    bad.sort((p, q) => p[0] - q[0]);
    const merged: [number, number][] = [];
    for (const b of bad) { const m = merged.at(-1); if (m && b[0] <= m[1]) m[1] = Math.max(m[1], b[1]); else merged.push([b[0], b[1]]); }
    const hit = merged.find(([p, q]) => p < 0 && q > 0);
    for (const dz of hit ? [hit[0], hit[1]] : [0]) { const v: V3 = [di * s, dj * s, dz]; if (Math.abs(dz) <= searchM && accept(v)) cands.push({ c: len(v), v }); }
  }
  if (!cands.length) return null;
  cands.sort((p, q) => p.c - q.c);
  if (!soft) return cands[0]!.v;
  const base = overlapLen(a, soft, 0, 0, 0);
  let best = cands[0]!, bc = Infinity;
  for (const c of cands.slice(0, 200)) {
    if (c.c >= bc) break;
    const cost = c.c + SOFT_WEIGHT * Math.max(0, overlapLen(a, soft, Math.round(c.v[0] / s), Math.round(c.v[1] / s), c.v[2]) - base);
    if (cost < bc) { bc = cost; best = c; }
  }
  return best.v;
}
const organMesh = (organs: OrgansData, id: string) => { const e = organs.catalog.find((o) => o.id === id); return e ? meshOf(id, organs, e) : null; };
const boneMesh = (bones: SkeletonData, n: string) => { const e = bones.catalog.find((b) => b.english === n); return e ? meshOf(n, bones, e) : null; };
const musMesh = (m: MusclesData, id: string) => { const e = m.catalog.find((o) => o.id === id); return e ? meshOf(id, m, e) : null; };
const present = <T,>(a: (T | null)[]) => a.filter((x): x is T => !!x);
type Box = [number, number, number, number, number, number];
function boxOf(m: Mesh): Box {
  const b: Box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (let i = m.v0; i < m.v0 + m.verts; i++) for (let c = 0; c < 3; c++) { const v = m.pos[i * 3 + c]!; b[c] = Math.min(b[c]!, v); b[c + 3] = Math.max(b[c + 3]!, v); }
  return b;
}
/** Boxes within `pad` of each other: only those obstacles can matter to a shift search. */
const near = (a: Box, b: Box, pad: number) => [0, 1, 2].every((c) => a[c]! - pad <= b[c + 3]! && b[c]! - pad <= a[c + 3]!);
function translate(positions: Float32Array, organs: OrgansData, ids: readonly string[], v: V3) {
  for (const id of ids) { const e = organs.catalog.find((o) => o.id === id); if (e) for (let i = e.v0; i < e.v0 + e.verts; i++) for (let c = 0; c < 3; c++) positions[i * 3 + c] += v[c]!; }
}

/**
 * The HRA bladder, moved the least (forward only) out of the seated sacrum, so
 * it sits "in the pelvic cavity ... behind the pubic symphysis" (OpenStax A&P
 * 2e §25.4, CC BY 4.0); then the uterus with tubes, ovaries and vagina as one
 * piece off the bones and the moved bladder, if a forward shift within
 * CLEAR_SEARCH_M does it (else left where it is).
 */
export const PELVIC_BONES = ["sacrum", "left hip bone", "right hip bone", "fifth lumbar vertebra"] as const;
export const PELVIC_WALL_MUSCLES = ["piriformis", "obturator_internus", "coccygeus", "iliococcygeus", "pubococcygeus", "iliacus", "psoas_major"] as const;
const bilateral = (ids: readonly string[]) => ids.flatMap((i) => [`${i}_l`, `${i}_r`]);

/** The pubic symphysis' back: the hip bones' rearmost vertex within 1 cm of the midline. */
export function symphysisBackZ(bones: SkeletonData): number {
  let z = Infinity;
  for (const n of ["left hip bone", "right hip bone"]) { const e = bones.catalog.find((b) => b.english === n); if (e) for (let i = e.v0; i < e.v0 + e.verts; i++) if (Math.abs(bones.positions[i * 3]!) < 0.01) z = Math.min(z, bones.positions[i * 3 + 2]!); }
  return z;
}
export const UTERINE_GROUP = ["uterus", "vagina", "ovary_l", "ovary_r", "uterine_tube_l", "uterine_tube_r"] as const;

export function seatPelvicOrgans(organs: OrgansData, muscles: MusclesData, bones: SkeletonData, report?: Partial<RetroReport>): OrgansData {
  const positions = organs.positions.slice();
  const cur = (): OrgansData => ({ ...organs, positions });
  const walls = dilate(solidsOf(present(PELVIC_BONES.map((n) => boneMesh(bones, n)))));
  const soft = union(solidsOf([...present(bilateral(PELVIC_WALL_MUSCLES).map((id) => musMesh(muscles, id))), ...present(["large_intestine", "small_intestine"].map((id) => organMesh(organs, id)))]));
  // Bladder: forward only, and its front kept CLEAR_M behind the symphysis' back.
  const bl = organMesh(organs, "bladder");
  if (bl) {
    let front = -Infinity;
    for (let i = bl.v0; i < bl.v0 + bl.verts; i++) front = Math.max(front, positions[i * 3 + 2]!);
    const room = symphysisBackZ(bones) - CLEAR_M - front;
    const v = freeShift(lineSolids(bl), walls, soft, CLEAR_SEARCH_M, (u) => u[2] >= 0 && u[2] <= Math.max(0, room));
    if (v) { translate(positions, organs, ["bladder"], v); if (report) (report.shifts ??= {}).bladder = v; }
  }
  // Uterus with its tubes, ovaries and vagina as one piece, off the walls and the moved bladder.
  const ug = solidsOf(present(UTERINE_GROUP.map((id) => organMesh(cur(), id))));
  const hard = new Map(walls);
  const nb = organMesh(cur(), "bladder");
  if (nb) for (const [k, iv] of dilate(lineSolids(nb))) hard.set(k, [...(hard.get(k) ?? []), ...iv]);
  union(hard);
  const v = freeShift(ug, hard, soft, CLEAR_SEARCH_M, (u) => u[2] >= 0);
  if (v) { translate(positions, organs, UTERINE_GROUP, v); if (report) (report.shifts ??= {}).uterus = v; }
  return cur();
}

/** The least rigid shift of each organ in `ids` that clears both kidneys along z. */
export function clearOrgansOffKidneys(organs: OrgansData, muscles: MusclesData, bones: SkeletonData, ids: readonly string[] = CLEAR_IDS, report?: Partial<RetroReport>): OrgansData {
  const positions = organs.positions.slice();
  const cur = (): OrgansData => ({ ...organs, positions });
  const kidneys = present(KIDNEY_IDS.map((id) => organMesh(organs, id)));
  for (const id of ids) {
    const m = organMesh(cur(), id);
    if (!m) continue;
    const own = lineSolids(m);
    // Kidneys are hard; so is everything it does not already overlap (no new
    // overlaps); what it already overlaps is soft (it may not get deeper).
    const obstacles = [
      ...present(organs.catalog.filter((o) => o.id !== id && !(KIDNEY_IDS as readonly string[]).includes(o.id) && !o.id.startsWith("ureter")).map((o) => organMesh(cur(), o.id))),
      ...present(bones.catalog.filter((b) => /lumbar|twelfth thoracic|eleventh thoracic|hip bone|sacrum|tenth rib|eleventh rib|twelfth rib/.test(b.english)).map((b) => boneMesh(bones, b.english))),
      ...present(bilateral(["psoas_major", "quadratus_lumborum", "iliacus"]).map((x) => musMesh(muscles, x))),
    ].filter((o) => near(boxOf(m), boxOf(o), CLEAR_SEARCH_M + CLEAR_M)).map((o) => ({ o, sol: lineSolids(o) }));
    const isSoft = (sol: Solids) => overlapLen(own, sol, 0, 0, 0) > 0;
    // The colon is one mesh across the whole abdomen: no rigid shift clears it of
    // everything, so for it only the kidneys are hard.
    const strict = id !== "large_intestine";
    const hardList = [...kidneys.map((o) => ({ o, sol: lineSolids(o) })), ...(strict ? obstacles.filter((x) => !isSoft(x.sol)) : [])];
    const merge = (l: { sol: Solids }[]) => { const out: Solids = new Map(); for (const x of l) for (const [k, iv] of x.sol) out.set(k, [...(out.get(k) ?? []), ...iv]); return out; };
    const hard = dilate(merge(hardList)), soft = union(merge(strict ? obstacles.filter((x) => isSoft(x.sol)) : obstacles));
    const v = freeShift(own, hard, soft, CLEAR_SEARCH_M);
    if (report) (report.soft ??= {})[id] = obstacles.filter((x) => !strict || isSoft(x.sol)).map((x) => x.o.name);
    if (!v) continue;
    translate(positions, organs, [id], v);
    if (report) (report.shifts ??= {})[id] = v;
  }
  return cur();
}

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const len = (a: V3) => Math.hypot(a[0], a[1], a[2]);
const norm = (a: V3): V3 => mul(a, 1 / (len(a) || 1));
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/** Rotate v by the rotation taking unit a to unit b (Rodrigues). */
function rotTo(a: V3, b: V3, v: V3): V3 {
  const k = cross(a, b), sn = len(k), cs = dot(a, b);
  if (sn < 1e-9) return v;
  const u = mul(k, 1 / sn);
  return add(add(mul(v, cs), mul(cross(u, v), sn)), mul(u, dot(u, v) * (1 - cs)));
}
/** Polyline resampled to n points by arc length, with cumulative lengths. */
function resample(P: V3[], n: number): V3[] {
  const L = [0];
  for (let i = 1; i < P.length; i++) L.push(L[i - 1]! + len(sub(P[i]!, P[i - 1]!)));
  const out: V3[] = [];
  for (let k = 0; k < n; k++) {
    const t = (L.at(-1)! * k) / (n - 1);
    let i = 1;
    while (i < P.length - 1 && L[i]! < t) i++;
    const f = (t - L[i - 1]!) / (L[i]! - L[i - 1]! || 1);
    out.push(add(P[i - 1]!, mul(sub(P[i]!, P[i - 1]!), Math.min(1, Math.max(0, f)))));
  }
  return out;
}
const pathLen = (P: V3[]) => P.slice(1).reduce((a, p, i) => a + len(sub(p, P[i]!)), 0);

/** Ureters from the moved kidneys' hila along the psoas front to their official bladder ends. */
export function seatUreters(organs: OrgansData, muscles: MusclesData, bones: SkeletonData, report?: Partial<RetroReport>, endShift: V3 = [0, 0, 0]): OrgansData {
  const positions = organs.positions.slice();
  const P = (i: number): V3 => [positions[i * 3]!, positions[i * 3 + 1]!, positions[i * 3 + 2]!];
  const sac = bones.catalog.find((b) => b.english === "sacrum");
  // Pelvic brim height: the sacral promontory, the sacrum's front-most midline point.
  let brimY = NaN, pz = -Infinity;
  if (sac) for (let i = sac.v0; i < sac.v0 + sac.verts; i++) if (Math.abs(bones.positions[i * 3]!) < 0.02 && bones.positions[i * 3 + 2]! > pz) { pz = bones.positions[i * 3 + 2]!; brimY = bones.positions[i * 3 + 1]!; }
  for (const side of ["l", "r"] as const) {
    const u = organs.catalog.find((o) => o.id === URETER_IDS[side]), k = organs.catalog.find((o) => o.id === `kidney_${side}`), ps = muscles.catalog.find((m) => m.id === `psoas_major_${side}`);
    if (!u || !k || !ps || !Number.isFinite(brimY)) continue;
    const sg = side === "l" ? 1 : -1;
    // Official centre line: 2 mm slices in y, top to bottom.
    const bins = new Map<number, V3 & { n?: number }>();
    const cnt = new Map<number, number>();
    for (let i = u.v0; i < u.v0 + u.verts; i++) { const p = P(i), b = Math.round(p[1] / s); const c = bins.get(b) ?? [0, 0, 0]; bins.set(b, add(c, p)); cnt.set(b, (cnt.get(b) ?? 0) + 1); }
    const keys = [...bins.keys()].sort((a, b) => b - a);
    const C0 = keys.map((b) => mul(bins.get(b)!, 1 / cnt.get(b)!));
    const end = add(C0.at(-1)!, endShift);
    // Hilum: the kidney's most medial vertices in the middle third of its height.
    let y0 = Infinity, y1 = -Infinity;
    for (let i = k.v0; i < k.v0 + k.verts; i++) { y0 = Math.min(y0, positions[i * 3 + 1]!); y1 = Math.max(y1, positions[i * 3 + 1]!); }
    let mx = Infinity;
    for (let i = k.v0; i < k.v0 + k.verts; i++) { const p = P(i); if (Math.abs(p[1] - (y0 + y1) / 2) < (y1 - y0) / 6) mx = Math.min(mx, sg * p[0]); }
    let hil: V3 = [0, 0, 0], nh = 0;
    for (let i = k.v0; i < k.v0 + k.verts; i++) { const p = P(i); if (Math.abs(p[1] - (y0 + y1) / 2) < (y1 - y0) / 6 && sg * p[0] < mx + 0.003) { hil = add(hil, p); nh++; } }
    hil = mul(hil, 1 / nh);
    // Tube radius: mean distance of its vertices from their slice centre.
    let rad = 0;
    for (let i = u.v0; i < u.v0 + u.verts; i++) { const p = P(i), b = Math.round(p[1] / s); rad += len(sub(p, mul(bins.get(b)!, 1 / cnt.get(b)!))); }
    rad /= u.verts;
    // Psoas front per 4 mm band: its front-most z, at the most medial point within 5 mm of it.
    const path: V3[] = [hil];
    let brim: V3 = hil;
    for (let y = hil[1] - 0.02; y >= brimY; y -= URETER_STEP_M) {
      let zf = -Infinity;
      for (let i = ps.v0; i < ps.v0 + ps.verts; i++) if (Math.abs(muscles.positions[i * 3 + 1]! - y) < URETER_STEP_M / 2) zf = Math.max(zf, muscles.positions[i * 3 + 2]!);
      if (!Number.isFinite(zf)) continue;
      // Past the brim the muscle turns forward to the thigh: stop where its front jumps.
      if (path.length > 1 && Math.abs(zf + rad + URETER_CLEARANCE_M - brim[2]) > 0.01) break;
      let xm = Infinity;
      for (let i = ps.v0; i < ps.v0 + ps.verts; i++) if (Math.abs(muscles.positions[i * 3 + 1]! - y) < URETER_STEP_M / 2 && muscles.positions[i * 3 + 2]! > zf - 0.005) xm = Math.min(xm, sg * muscles.positions[i * 3]!);
      if (path.length > 1 && Math.abs(sg * xm - brim[0]) > 0.015) break;
      brim = [sg * xm, y, zf + rad + URETER_CLEARANCE_M];
      path.push(brim);
    }
    // Pelvic part: quadratic curve from the brim to the official bladder end, bowing back along the pelvic wall.
    const ctrl: V3 = [0.6 * brim[0] + 0.4 * end[0], (brim[1] + end[1]) / 2, Math.min(brim[2], end[2])];
    for (let t = 0.1; t < 1; t += 0.1) path.push(add(add(mul(brim, (1 - t) ** 2), mul(ctrl, 2 * t * (1 - t))), mul(end, t * t)));
    path.push(end);
    // Smooth (ends fixed), then one point per official slice.
    let Q = resample(path, 64);
    for (let it = 0; it < 6; it++) Q = Q.map((q, i) => (i === 0 || i === Q.length - 1 ? q : mul(add(add(Q[i - 1]!, Q[i + 1]!), mul(q, 2)), 0.25)));
    const C1 = resample(Q, C0.length);
    // Keep the tube off the bony and muscular walls it runs along: step any
    // centre point within rad of them medially (hip bone) or forward (others).
    const walls = present([boneMesh(bones, side === "l" ? "left hip bone" : "right hip bone"), boneMesh(bones, "sacrum"), boneMesh(bones, "fifth lumbar vertebra"), musMesh(muscles, `psoas_major_${side}`), musMesh(muscles, `iliacus_${side}`)]);
    const hits = (q: V3) => walls.find((w) => { for (const o of [[0, 0, 0], [rad, 0, 0], [-rad, 0, 0], [0, 0, rad], [0, 0, -rad], [0, rad, 0], [0, -rad, 0]] as V3[]) if (Math.abs(winding(w, add(q, o))) > 0.5) return true; return false; });
    for (let i = 1; i < C1.length - 1; i++) for (let it = 0; it < 40; it++) { const w = hits(C1[i]!); if (!w) break; C1[i] = add(C1[i]!, w.name.includes("hip") ? [-sg * 0.001, 0, 0] : [0, 0, 0.001]); }
    const tan = (C: V3[], i: number) => norm(sub(C[Math.min(C.length - 1, i + 1)]!, C[Math.max(0, i - 1)]!));
    const idxOf = new Map(keys.map((b, i) => [b, i]));
    const orig = Array.from({ length: u.verts }, (_, j) => P(u.v0 + j));
    for (let j = 0; j < u.verts; j++) {
      const p = orig[j]!, i = idxOf.get(Math.round(p[1] / s))!;
      const off = rotTo(tan(C0, i), tan(C1, i), sub(p, C0[i]!));
      const q = add(C1[i]!, off);
      for (let c = 0; c < 3; c++) positions[(u.v0 + j) * 3 + c] = q[c]!;
    }
    if (report) (report.ureters ??= {})[URETER_IDS[side]] = { hilum: hil, brim, end, lengthBefore: pathLen(C0), lengthAfter: pathLen(C1) };
  }
  return { ...organs, positions };
}

export function seatRetroperitoneum(organs: OrgansData, muscles: MusclesData, bones: SkeletonData, report?: Partial<RetroReport>): OrgansData {
  const pelvis = seatPelvicOrgans(organs, muscles, bones, report);
  const off = clearOrgansOffKidneys(pelvis, muscles, bones, CLEAR_IDS, report);
  const cleared = shiftAscendingColon(pressColonOffKidneys(off, muscles, bones, report), off, muscles, bones, report);
  // The ureters' bladder ends go with the bladder.
  return seatUreters(cleared, muscles, bones, report, report?.shifts?.bladder);
}

/**
 * The colon pressed off the seated kidneys by a local smooth field (a soft
 * hollow organ; the ascending / descending colon lie on the front of the
 * kidneys' lower poles, OpenStax A&P 2e §23.5, CC BY 4.0). Per kidney: the
 * contact patch (colon vertices inside the kidney, and those within
 * PRESS_NEAR_M of kidney vertices inside the colon) is moved along the
 * direction from the kidney's centre to the patch's centre by the least
 * distance (bisection) after which no vertex of either is inside the other;
 * the rest of the colon follows with a Gaussian falloff (PRESS_SIGMA_M) of
 * its distance to the patch, so the colon is pressed locally, not moved.
 */
export const PRESS_SIGMA_M = 0.06;
/** Wall vertices the press may add per wall (z-line point tests). */
export const PRESS_WALL_SLACK = 0;
export const PRESS_NEAR_M = 0.01;
export const PRESS_MAX_M = 0.06;
export const PRESS_STEP_M = 0.002;
/** Press rounds: each re-measures the contact patch and its direction on the pressed colon. */
export const PRESS_ROUNDS = 4;
/** Edge stretch limit against the HRA colon (here, after the pancreas shift). */
export const PRESS_MAX_STRETCH = 1.5;
const inSolid = (sol: Solids, p: V3) => { const iv = sol.get(Math.round(p[0] / s) * 65536 + Math.round(p[1] / s)); return !!iv && iv.some(([a, b]) => p[2] > a && p[2] < b); };
export function pressColonOffKidneys(organs: OrgansData, muscles: MusclesData, bones: SkeletonData, report?: Partial<RetroReport>, id = "large_intestine"): OrgansData {
  const e = organs.catalog.find((o) => o.id === id);
  if (!e) return organs;
  let positions = organs.positions.slice();
  const colonMesh = (P: Float32Array): Mesh => ({ name: id, pos: P, idx: organs.indices.subarray(e.i0, e.i0 + e.indices), v0: e.v0, verts: e.verts });
  const sources: number[] = [];
  let maxT = 0;
  const total = new Float32Array(e.verts * 3);
  // Walls the press must not push it into any deeper than it already is (z-line solids, point tests).
  const walls = [...present(bilateral(["psoas_major", "quadratus_lumborum", "iliacus"]).map((x) => musMesh(muscles, x))), ...present(["left hip bone", "right hip bone"].map((n) => boneMesh(bones, n))), ...present(["small_intestine", "liver"].map((x) => organMesh(organs, x)))].map((m) => lineSolids(m));
  const cv = (P: Float32Array, j: number): V3 => [P[(e.v0 + j) * 3]!, P[(e.v0 + j) * 3 + 1]!, P[(e.v0 + j) * 3 + 2]!];
  for (let round = 0; round < PRESS_ROUNDS; round++) for (const kidId of KIDNEY_IDS) {
    const km = organMesh(organs, kidId);
    if (!km) continue;
    const kSol = lineSolids(km);
    const kv: V3[] = [];
    for (let i = km.v0; i < km.v0 + km.verts; i++) kv.push([organs.positions[i * 3]!, organs.positions[i * 3 + 1]!, organs.positions[i * 3 + 2]!]);
    const overlap = (P: Float32Array, js: number[]) => { const cs = lineSolids(colonMesh(P)); let n = 0; for (const j of js) if (inSolid(kSol, cv(P, j))) n++; for (const q of kv) if (inSolid(cs, q)) n++; return n; };
    const all = Array.from({ length: e.verts }, (_, j) => j);
    const cs0 = lineSolids(colonMesh(positions));
    const patch = all.filter((j) => inSolid(kSol, cv(positions, j)));
    const kIn = kv.filter((q) => inSolid(cs0, q));
    for (const j of all) if (!patch.includes(j) && kIn.some((q) => len(sub(cv(positions, j), q)) < PRESS_NEAR_M)) patch.push(j);
    sources.push(patch.length);
    if (!patch.length) continue;
    const kc = mul(kv.reduce((a, q) => add(a, q), [0, 0, 0] as V3), 1 / kv.length);
    const pc = mul(patch.reduce((a, j) => add(a, cv(positions, j)), [0, 0, 0] as V3), 1 / patch.length);
    const u0 = norm(sub(pc, kc)), fwd: V3 = [0, 0, 1], lat: V3 = [Math.sign(pc[0]) || 1, 0, 0];
    // Falloff weight per colon vertex: 1 on the patch, Gaussian of its distance to the patch outside.
    const w = new Float32Array(e.verts);
    const pts = patch.map((j) => cv(positions, j));
    for (const j of all) {
      let d2 = Infinity;
      const p = cv(positions, j);
      for (const q of pts) { const dx = p[0] - q[0], dy = p[1] - q[1], dz = p[2] - q[2]; d2 = Math.min(d2, dx * dx + dy * dy + dz * dz); }
      w[j] = Math.exp(-d2 / (2 * PRESS_SIGMA_M * PRESS_SIGMA_M));
    }
    const live = all.filter((j) => w[j]! > 0.01);
    const moved = (u: V3, tt: number) => { const P = positions.slice(); for (const j of live) for (let c = 0; c < 3; c++) P[(e.v0 + j) * 3 + c] += u[c]! * tt * w[j]!; return P; };
    const wallHits = (P: Float32Array) => walls.map((ws) => live.filter((j) => inSolid(ws, cv(P, j))).length);
    const base = wallHits(positions);
    // Edges touching the press, for the stretch limit.
    const liveSet = new Uint8Array(e.verts);
    for (const j of live) liveSet[j] = 1;
    const I = organs.indices.subarray(e.i0, e.i0 + e.indices), edges: [number, number, number][] = [];
    for (let f = 0; f < I.length; f += 3) for (let k = 0; k < 3; k++) { const a = I[f + k]!, b = I[f + (k + 1) % 3]!; if (a < b && (liveSet[a] || liveSet[b])) { const l = len(sub(cv(organs.positions, a), cv(organs.positions, b))); if (l > 1e-6) edges.push([a, b, l]); } }
    const stretchOk = (P: Float32Array) => edges.every(([a, b, l]) => len(sub(cv(P, a), cv(P, b))) <= PRESS_MAX_STRETCH * l);
    const ok = (P: Float32Array) => stretchOk(P) && wallHits(P).every((n, k) => n <= base[k]! + PRESS_WALL_SLACK);
    // Least overlap first, then least press, over directions x steps (z-line point tests).
    const cands: { u: V3; tt: number; n: number }[] = [];
    const n0 = overlap(positions, live);
    for (const u of [u0, norm(add(u0, fwd)), fwd, norm(add(lat, fwd)), lat, norm(add(u0, lat)), norm(add(fwd, [0, -1, 0])), norm(add(fwd, [0, 1, 0]))]) {
      for (let tt = PRESS_STEP_M; tt <= PRESS_MAX_M + 1e-9; tt += PRESS_STEP_M) {
        const P = moved(u, tt);
        if (!ok(P)) continue;
        const n = overlap(P, live);
        if (n < n0) cands.push({ u, tt, n });
        if (n === 0) break;
      }
    }
    cands.sort((a, b) => a.n - b.n || a.tt - b.tt);
    const best = cands[0] ?? { u: u0, tt: 0, n: n0 };
    if (best.tt === 0) continue;
    positions = moved(best.u, best.tt);
    for (const j of live) for (let c = 0; c < 3; c++) total[j * 3 + c] += best.u[c]! * best.tt * w[j]!;
    maxT = Math.max(maxT, best.tt);
    if (report) (report.colonRounds ??= []).push({ kidney: kidId, dir: best.u, mm: best.tt * 1000, overlap: best.n });
  }
  let movedN = 0;
  maxT = 0;
  for (let j = 0; j < e.verts; j++) { const m = Math.hypot(total[j * 3]!, total[j * 3 + 1]!, total[j * 3 + 2]!); if (m > 1e-4) movedN++; maxT = Math.max(maxT, m); }
  if (report) report.colonPress = { iterations: KIDNEY_IDS.length, sources, maxMm: maxT * 1000, moved: movedN };
  return { ...organs, positions };
}
function vertexNormalsOf(pos: Float32Array, idx: ArrayLike<number>): Float32Array {
  const n = new Float32Array(pos.length);
  for (let t = 0; t < idx.length; t += 3) {
    const f = faceNormalRaw(pos, idx, t);
    for (let k = 0; k < 3; k++) for (let c = 0; c < 3; c++) n[idx[t + k]! * 3 + c] += f[c]!;
  }
  for (let i = 0; i < n.length; i += 3) { const l = Math.hypot(n[i]!, n[i + 1]!, n[i + 2]!) || 1; n[i] /= l; n[i + 1] /= l; n[i + 2] /= l; }
  return n;
}
function faceNormalRaw(P: ArrayLike<number>, I: ArrayLike<number>, t: number): V3 {
  const a = I[t]! * 3, b = I[t + 1]! * 3, c = I[t + 2]! * 3;
  const u: V3 = [P[b]! - P[a]!, P[b + 1]! - P[a + 1]!, P[b + 2]! - P[a + 2]!], v: V3 = [P[c]! - P[a]!, P[c + 1]! - P[a + 1]!, P[c + 2]! - P[a + 2]!];
  return cross(u, v);
}

/**
 * Where the press leaves the colon in a kidney (the right one: the press stops at the stretch
 * limit), the ascending colon and hepatic flexure are moved as one piece. They lie in front of and
 * lateral to the right kidney (OpenStax A&P 2e §23.5, CC BY 4.0; Gray 1918: the ascending colon
 * "in front of the lower and lateral part of the right kidney"), so the move is anterolateral.
 * Weight 1 over the contact box (x / y extent of the press patch) and everything lateral of it,
 * smoothstep fades of ASC_FADE_MEDIAL_M into the transverse colon, ASC_FADE_UP_M up the flexure and
 * ASC_FADE_DOWN_M down to the caecum. Direction: ASC_ANGLES (degrees from lateral toward forward) ×
 * ASC_UP (upward component), distance ASC_STEP_M .. ASC_MAX_M; least overlap, then least distance,
 * with edges ≤ ASC_MAX_STRETCH (1.6, the user-allowed local translation of the
 * ascending segment + hepatic flexure; the transition into the transverse colon takes the stretch) × the HRA colon and no colon vertex newly inside psoas, QL,
 * iliacus, the hip bones, small intestine, liver or the other kidney (z-line point tests).
 */
export const ASC_FADE_MEDIAL_M = 0.14;
export const ASC_FADE_UP_M = 0.14;
export const ASC_FADE_DOWN_M = 0.06;
export const ASC_ANGLES = [30, 35, 40, 45, 50, 55, 60, 65, 70] as const;
export const ASC_UP = [0, 0.1, 0.2, 0.3, 0.4] as const;
export const ASC_STEP_M = 0.002;
export const ASC_MAX_M = 0.06;
export const ASC_MAX_STRETCH = 1.6;
export function shiftAscendingColon(organs: OrgansData, reference: OrgansData, muscles: MusclesData, bones: SkeletonData, report?: Partial<RetroReport>, id = "large_intestine"): OrgansData {
  const e = organs.catalog.find((o) => o.id === id);
  if (!e) return organs;
  let positions = organs.positions;
  const smooth = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
  const cv = (P: Float32Array, j: number): V3 => [P[(e.v0 + j) * 3]!, P[(e.v0 + j) * 3 + 1]!, P[(e.v0 + j) * 3 + 2]!];
  const colonMesh = (P: Float32Array): Mesh => ({ name: id, pos: P, idx: organs.indices.subarray(e.i0, e.i0 + e.indices), v0: e.v0, verts: e.verts });
  const I = organs.indices.subarray(e.i0, e.i0 + e.indices), edges: [number, number, number][] = [];
  for (let f = 0; f < I.length; f += 3) for (let k = 0; k < 3; k++) { const a = I[f + k]!, b = I[f + (k + 1) % 3]!; if (a < b) { const l = len(sub(cv(reference.positions, a), cv(reference.positions, b))); if (l > 1e-6) edges.push([a, b, l]); } }
  const stretch = (P: Float32Array) => { let w = 0; for (const [a, b, l] of edges) w = Math.max(w, len(sub(cv(P, a), cv(P, b))) / l); return w; };
  for (const kidId of KIDNEY_IDS) {
    const km = organMesh(organs, kidId);
    if (!km) continue;
    const kSol = lineSolids(km), kv: V3[] = [];
    for (let i = km.v0; i < km.v0 + km.verts; i++) kv.push([organs.positions[i * 3]!, organs.positions[i * 3 + 1]!, organs.positions[i * 3 + 2]!]);
    const overlap = (P: Float32Array): [number, number] => { const cs = lineSolids(colonMesh(P)); let a = 0, b = 0; for (let j = 0; j < e.verts; j++) if (inSolid(kSol, cv(P, j))) a++; for (const q of kv) if (inSolid(cs, q)) b++; return [a, b]; };
    const o0 = overlap(positions);
    if (o0[0] + o0[1] === 0) continue;
    const cs0 = lineSolids(colonMesh(positions)), kIn = kv.filter((q) => inSolid(cs0, q));
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (let j = 0; j < e.verts; j++) {
      const p = cv(positions, j);
      if (!inSolid(kSol, p) && !kIn.some((q) => len(sub(p, q)) < PRESS_NEAR_M)) continue;
      x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]);
    }
    const side = Math.sign((x0 + x1) / 2) || 1, medial = side > 0 ? x0 : x1;
    const w = new Float32Array(e.verts);
    for (let j = 0; j < e.verts; j++) {
      const [x, y] = cv(positions, j);
      w[j] = smooth(1 + (side * (x - medial)) / ASC_FADE_MEDIAL_M) * smooth(1 + (y - y0) / ASC_FADE_DOWN_M) * smooth(1 + (y1 - y) / ASC_FADE_UP_M);
    }
    const others = [...present(bilateral(["psoas_major", "quadratus_lumborum", "iliacus"]).map((x) => musMesh(muscles, x))), ...present(["left hip bone", "right hip bone"].map((n) => boneMesh(bones, n))), ...present(["small_intestine", "liver", ...KIDNEY_IDS.filter((k) => k !== kidId)].map((x) => organMesh(organs, x)))].map((m) => lineSolids(m));
    const was = others.map((ws) => Uint8Array.from({ length: e.verts }, (_, j) => (inSolid(ws, cv(positions, j)) ? 1 : 0)));
    const moved = (u: V3, tt: number) => { const P = positions.slice(); for (let j = 0; j < e.verts; j++) if (w[j]! > 0) for (let c = 0; c < 3; c++) P[(e.v0 + j) * 3 + c] += u[c]! * tt * w[j]!; return P; };
    const newHits = (P: Float32Array, tt: number) => others.some((ws, k) => { for (let j = 0; j < e.verts; j++) if (w[j]! * tt > 5e-4 && !was[k]![j] && inSolid(ws, cv(P, j))) return true; return false; });
    let best: { u: V3; tt: number; o: [number, number]; st: number } | null = null;
    for (const ang of ASC_ANGLES) for (const up of ASC_UP) {
      const a = (ang * Math.PI) / 180, u = norm([side * Math.cos(a), up, Math.sin(a)]);
      for (let tt = ASC_STEP_M; tt <= ASC_MAX_M + 1e-9; tt += ASC_STEP_M) {
        const P = moved(u, tt), st = stretch(P);
        if (st > ASC_MAX_STRETCH) break;
        if (newHits(P, tt)) continue;
        const o = overlap(P);
        if (!best || o[0] + o[1] < best.o[0] + best.o[1] || (o[0] + o[1] === best.o[0] + best.o[1] && tt < best.tt)) best = { u, tt, o, st };
        if (o[0] + o[1] === 0) break;
      }
    }
    if (!best || best.o[0] + best.o[1] >= o0[0] + o0[1]) continue;
    positions = moved(best.u, best.tt);
    if (report) (report.colonShift ??= []).push({ kidney: kidId, dir: best.u, mm: best.tt * 1000, overlap: best.o, stretch: best.st });
  }
  return positions === organs.positions ? organs : { ...organs, positions };
}

