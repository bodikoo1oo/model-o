/**
 * Psoas major and quadratus lumborum back onto the seated lumbar spine.
 *
 * The spine chain seats each vertebra rigidly (raw BodyParts3D → seated
 * T12–L5 moved 61–75 mm back and 9–35 mm down), while the muscles only got
 * the smooth spine-seat field plus the envelope: the upper psoas ended up
 * 20–32 mm off its T12–L4 attachments, behind the transverse processes
 * (z −0.03…−0.05 m), and the quadratus lumborum 22–26 mm behind the
 * transverse processes and the twelfth rib.
 *
 * Both are rebuilt here from the official BodyParts3D meshes (raw, before
 * any seat), in the frame in which they touch their bones: the raw psoas
 * touches T12–L5 (the vertebral bodies and transverse processes, Gray's
 * Anatomy 20th ed., "The Iliopsoas") and the lesser trochanter; the raw
 * quadratus lumborum touches L1. Each raw vertex is carried with its bones:
 *   - along the spine, by the rigid raw→seated fit of each vertebra
 *     (Horn's quaternion method; the spine chain moves vertebrae rigidly),
 *     weighted 1/(d² + ε²)² by its distance d to each raw vertebra, so a
 *     vertex on a vertebra moves with that vertebra;
 *   - in the pelvis and thigh, by the seated−raw displacement of the
 *     nearest vertices of the sacrum, the hip bone and the femur (the leg
 *     and hip seats are not rigid), same weights;
 *   - the two are blended by a smoothstep in raw y between the lower L5
 *     attachment and the pelvic brim, so there is no step where the merged
 *     chain meets the hip seat.
 * Far from a bone the nearest vertex is taken from a coarse subset, blended
 * continuously into the full mesh near it (a hard cut-off tore the sheet).
 * The quadratus lumborum, which crosses the lumbar transverse processes
 * once its lower half is carried with the pelvis, is moved straight back
 * behind their posterior faces (the raw mesh lies behind them at every
 * level). Where a vertex still ends in the hip bone or sacrum (the psoas
 * over the brim) or in L4/L5, it is pushed out to 0.5 mm outside, with the
 * push spread smoothly in space so no dent is left; inside is confirmed by
 * the generalised winding number.
 * Topology and shape are official; vertices are only moved. No tissue is
 * invented. Runs after the spine chain, the hip seat and every other muscle
 * pass (the input meshes for these four muscles are replaced).
 */
import { makeMeshSdf } from "./mesh-sdf.ts";
import type { MusclesData } from "./bp3d-muscles.ts";
import type { SkeletonData } from "./bp3d-bones.ts";

export const ILIOPSOAS_SEAT_VERTEBRAE = [
  "twelfth thoracic vertebra",
  "first lumbar vertebra",
  "second lumbar vertebra",
  "third lumbar vertebra",
  "fourth lumbar vertebra",
  "fifth lumbar vertebra",
] as const;
/** Weight softening for the per-bone carry (m). */
export const PSOAS_SEAT_EPS_SPINE_M = 0.003;
export const PSOAS_SEAT_EPS_PELVIS_M = 0.005;
/**
 * Raw-y blend spine → pelvis (m). Psoas: from its lowest L5 contact to the
 * brim. Quadratus lumborum: over its whole height, because the raw mesh
 * already slopes 70 mm in z from the pelvis frame at its lower end (y 0.90,
 * by the sacrum) to the spine frame at L1 (y 1.08); a short blend low down
 * carried its lower half 20–40 mm behind the erector spinae.
 */
export const PSOAS_SEAT_BLEND_Y_M: [number, number] = [0.96, 0.9];
export const QL_SEAT_BLEND_Y_M: [number, number] = [1.08, 0.9];
/** Clearance outside a bone after a push (m). */
export const PSOAS_SEAT_CLEAR_M = 0.0005;
/** Spatial spread of a push-out (m): geometric, keeps the surface smooth. */
export const PUSH_SIGMA_M = 0.008;

type V3 = [number, number, number];
type Bone = { pos: Float32Array; idx: Uint16Array | Uint32Array; verts: number };

function boneOf(data: SkeletonData, name: string): Bone | null {
  const e = data.catalog.find((b) => b.english === name);
  if (!e) return null;
  return { pos: data.positions.subarray(e.v0 * 3, (e.v0 + e.verts) * 3), idx: data.indices.subarray(e.i0, e.i0 + e.indices), verts: e.verts };
}

/** Uniform grid of points for nearest / k-nearest queries. */
class PointGrid {
  private cells = new Map<number, number[]>();
  private P: ArrayLike<number>;
  private cell: number;
  constructor(P: ArrayLike<number>, n: number, cell = 0.01) {
    this.P = P; this.cell = cell;
    for (let i = 0; i < n; i++) {
      const k = this.key(Math.floor(P[i * 3]! / cell), Math.floor(P[i * 3 + 1]! / cell), Math.floor(P[i * 3 + 2]! / cell));
      let l = this.cells.get(k);
      if (!l) this.cells.set(k, (l = []));
      l.push(i);
    }
  }
  private key(i: number, j: number, k: number) { return ((i + 512) * 1024 + (j + 512)) * 1024 + (k + 512); }
  /** k nearest (index, distance²), searching shells of cells up to maxR. */
  knn(x: number, y: number, z: number, k: number, maxR = 0.2): { i: number[]; d2: number[] } {
    const c = this.cell, ci = Math.floor(x / c), cj = Math.floor(y / c), ck = Math.floor(z / c);
    const bi: number[] = [], bd: number[] = [];
    const P = this.P;
    const rMax = Math.ceil(maxR / c);
    for (let r = 0; r <= rMax; r++) {
      for (const [a, b, d] of shell(r)) {
        const l = this.cells.get(this.key(ci + a, cj + b, ck + d));
        if (!l) continue;
        for (let t = 0; t < l.length; t++) {
          const i = l[t]!, dx = P[i * 3]! - x, dy = P[i * 3 + 1]! - y, dz = P[i * 3 + 2]! - z, q = dx * dx + dy * dy + dz * dz;
          if (bd.length === k && q >= bd[k - 1]!) continue;
          let j = bd.length < k ? bd.length : k - 1;
          while (j > 0 && bd[j - 1]! > q) { if (j < k) { bd[j] = bd[j - 1]!; bi[j] = bi[j - 1]!; } j--; }
          bd[j] = q; bi[j] = i;
        }
      }
      // every point closer than r·cell has been seen
      if (bd.length === k && bd[k - 1]! <= (r * c) * (r * c)) break;
    }
    return { i: bi, d2: bd };
  }
}

const SHELLS: [number, number, number][][] = [];
function shell(r: number): [number, number, number][] {
  while (SHELLS.length <= r) {
    const q = SHELLS.length, l: [number, number, number][] = [];
    for (let a = -q; a <= q; a++) for (let b = -q; b <= q; b++) for (let d = -q; d <= q; d++) if (Math.max(Math.abs(a), Math.abs(b), Math.abs(d)) === q) l.push([a, b, d]);
    SHELLS.push(l);
  }
  return SHELLS[r]!;
}

/** Horn (1987) rigid fit A→B: returns apply(p) for corresponding point sets. */
export function rigidFit(A: ArrayLike<number>, B: ArrayLike<number>, n: number): (p: V3) => V3 {
  const ca = [0, 0, 0], cb = [0, 0, 0];
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) { ca[k] += A[i * 3 + k]! / n; cb[k] += B[i * 3 + k]! / n; }
  const S = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (let i = 0; i < n; i++) for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) S[r]![c]! += (A[i * 3 + r]! - ca[r]!) * (B[i * 3 + c]! - cb[c]!);
  const [[xx, xy, xz], [yx, yy, yz], [zx, zy, zz]] = S as [V3, V3, V3];
  const N = [
    [xx + yy + zz, yz - zy, zx - xz, xy - yx],
    [yz - zy, xx - yy - zz, xy + yx, zx + xz],
    [zx - xz, xy + yx, -xx + yy - zz, yz + zy],
    [xy - yx, zx + xz, yz + zy, -xx - yy + zz],
  ];
  // Jacobi eigen-decomposition of the symmetric 4×4 N.
  const Vm = [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]];
  for (let sweep = 0; sweep < 60; sweep++) {
    let off = 0;
    for (let p = 0; p < 4; p++) for (let q = p + 1; q < 4; q++) off += N[p]![q]! * N[p]![q]!;
    if (off < 1e-30) break;
    for (let p = 0; p < 4; p++) for (let q = p + 1; q < 4; q++) {
      const apq = N[p]![q]!;
      if (Math.abs(apq) < 1e-300) continue;
      const th = (N[q]![q]! - N[p]![p]!) / (2 * apq);
      const t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1));
      const cs = 1 / Math.sqrt(t * t + 1), sn = t * cs;
      for (let k = 0; k < 4; k++) { const akp = N[k]![p]!, akq = N[k]![q]!; N[k]![p] = cs * akp - sn * akq; N[k]![q] = sn * akp + cs * akq; }
      for (let k = 0; k < 4; k++) { const apk = N[p]![k]!, aqk = N[q]![k]!; N[p]![k] = cs * apk - sn * aqk; N[q]![k] = sn * apk + cs * aqk; }
      for (let k = 0; k < 4; k++) { const vkp = Vm[k]![p]!, vkq = Vm[k]![q]!; Vm[k]![p] = cs * vkp - sn * vkq; Vm[k]![q] = sn * vkp + cs * vkq; }
    }
  }
  let best = 0;
  for (let k = 1; k < 4; k++) if (N[k]![k]! > N[best]![best]!) best = k;
  const [w, x, y, z] = [Vm[0]![best]!, Vm[1]![best]!, Vm[2]![best]!, Vm[3]![best]!];
  const R = [
    [w * w + x * x - y * y - z * z, 2 * (x * y - w * z), 2 * (x * z + w * y)],
    [2 * (x * y + w * z), w * w - x * x + y * y - z * z, 2 * (y * z - w * x)],
    [2 * (x * z - w * y), 2 * (y * z + w * x), w * w - x * x - y * y + z * z],
  ];
  return (p: V3): V3 => {
    const d = [p[0] - ca[0]!, p[1] - ca[1]!, p[2] - ca[2]!];
    return [0, 1, 2].map((r) => R[r]![0]! * d[0]! + R[r]![1]! * d[1]! + R[r]![2]! * d[2]! + cb[r]!) as V3;
  };
}

const smooth = (t: number) => { const s = Math.min(1, Math.max(0, t)); return s * s * (3 - 2 * s); };

/**
 * Signed distance to a bone (mesh-sdf.ts, the same measure as the tests):
 * interpolated outward vertex normals at the closest point, which keeps the
 * sign right at edges and corners of thin processes where a face normal
 * flips it.
 */
function boneSdf(b: Bone): ReturnType<typeof makeMeshSdf> {
  const pos = b.pos instanceof Float32Array ? b.pos : Float32Array.from(b.pos), idx = b.idx;
  const nrm = new Float32Array(pos.length);
  let vol = 0;
  for (let t = 0; t < idx.length; t += 3) {
    const ia = idx[t]! * 3, ib = idx[t + 1]! * 3, ic = idx[t + 2]! * 3;
    const ux = pos[ib]! - pos[ia]!, uy = pos[ib + 1]! - pos[ia + 1]!, uz = pos[ib + 2]! - pos[ia + 2]!;
    const vx = pos[ic]! - pos[ia]!, vy = pos[ic + 1]! - pos[ia + 1]!, vz = pos[ic + 2]! - pos[ia + 2]!;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const k of [ia, ib, ic]) { nrm[k] += nx; nrm[k + 1] += ny; nrm[k + 2] += nz; }
    vol += pos[ia]! * (pos[ib + 1]! * pos[ic + 2]! - pos[ib + 2]! * pos[ic + 1]!) - pos[ia + 1]! * (pos[ib]! * pos[ic + 2]! - pos[ib + 2]! * pos[ic]!) + pos[ia + 2]! * (pos[ib]! * pos[ic + 1]! - pos[ib + 1]! * pos[ic]!);
  }
  if (vol < 0) for (let i = 0; i < nrm.length; i++) nrm[i] = -nrm[i]!;
  return makeMeshSdf(pos, idx, nrm, 0.005);
}

type Level = { raw: ArrayLike<number>; seated: ArrayLike<number>; grid: PointGrid | null; n: number };
/** A bone carrying the muscle: full-resolution level near it, a ~4 mm subset far from it. */
type Carry = { fine: Level; coarse: Level; lo: V3; hi: V3; fit?: (p: V3) => V3 };

function bbox(P: ArrayLike<number>, n: number): [V3, V3] {
  const lo: V3 = [Infinity, Infinity, Infinity], hi: V3 = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) { lo[c] = Math.min(lo[c], P[i * 3 + c]!); hi[c] = Math.max(hi[c], P[i * 3 + c]!); }
  return [lo, hi];
}
/**
 * Far from a bone its nearest vertex comes from a coarse subset (search stays
 * cheap); between NEAR_M and FAR_M the two levels are blended linearly, so
 * weight and displacement stay continuous (a hard cut-off tore the mesh).
 */
const NEAR_M = 0.025, FAR_M = 0.035, COARSE_TARGET = 400;

/** cell 0: brute force (the ~400-point coarse subset is cheaper scanned than hashed). */
function level(raw: ArrayLike<number>, seated: ArrayLike<number>, n: number, cell: number): Level {
  return { raw, seated, grid: cell > 0 ? new PointGrid(raw, n, cell) : null, n };
}

function bruteKnn(P: ArrayLike<number>, n: number, p: V3, k: number): { i: number[]; d2: number[] } {
  const bi: number[] = [], bd: number[] = [];
  for (let i = 0; i < n; i++) {
    const dx = P[i * 3]! - p[0], dy = P[i * 3 + 1]! - p[1], dz = P[i * 3 + 2]! - p[2], q = dx * dx + dy * dy + dz * dz;
    if (bd.length === k && q >= bd[k - 1]!) continue;
    let j = bd.length < k ? bd.length : k - 1;
    while (j > 0 && bd[j - 1]! > q) { if (j < k) { bd[j] = bd[j - 1]!; bi[j] = bi[j - 1]!; } j--; }
    bd[j] = q; bi[j] = i;
  }
  return { i: bi, d2: bd };
}

function carries(rawBones: SkeletonData, bones: SkeletonData, names: readonly string[], rigid: boolean): Carry[] {
  const out: Carry[] = [];
  for (const n of names) {
    const raw = boneOf(rawBones, n), seated = boneOf(bones, n);
    if (!raw || !seated || raw.verts !== seated.verts) continue;
    const [lo, hi] = bbox(raw.pos, raw.verts);
    const stride = Math.max(1, Math.floor(raw.verts / COARSE_TARGET)), m = Math.ceil(raw.verts / stride);
    const cr = new Float64Array(m * 3), cs = new Float64Array(m * 3);
    for (let j = 0; j < m; j++) for (let c = 0; c < 3; c++) { cr[j * 3 + c] = raw.pos[j * stride * 3 + c]!; cs[j * 3 + c] = seated.pos[j * stride * 3 + c]!; }
    out.push({
      fine: level(raw.pos, seated.pos, raw.verts, rigid ? 0.02 : 0.015),
      coarse: level(cr, cs, m, 0),
      lo, hi, fit: rigid ? rigidFit(raw.pos, seated.pos, raw.verts) : undefined,
    });
  }
  return out;
}

/** Nearest distance² and (non-rigid) Shepard displacement of the 8 nearest vertices of one level. */
function near(L: Level, p: V3, rigid: boolean, maxR: number): { d2: number; d: V3 } | null {
  const nn = L.grid ? L.grid.knn(p[0], p[1], p[2], rigid ? 1 : 8, maxR) : bruteKnn(L.raw, L.n, p, rigid ? 1 : 8);
  if (!nn.i.length) return null;
  const d: V3 = [0, 0, 0];
  if (!rigid) {
    let ws = 0;
    for (let k = 0; k < nn.i.length; k++) {
      const wk = 1 / (nn.d2[k]! + 4e-6) ** 2, i = nn.i[k]! * 3; ws += wk;
      for (let c = 0; c < 3; c++) d[c] += wk * (L.seated[i + c]! - L.raw[i + c]!);
    }
    for (let c = 0; c < 3; c++) d[c] /= ws;
  }
  return { d2: nn.d2[0]!, d };
}

/** Displacement of raw point p carried by a bone group (weights 1/(d²+ε²)² on the nearest raw vertex distance). */
function groupDisp(p: V3, group: Carry[], eps: number): V3 | null {
  let W = 0; const D: V3 = [0, 0, 0];
  for (const g of group) {
    const rigid = !!g.fit;
    const co = near(g.coarse, p, rigid, 0.4);
    if (!co) continue;
    let w = 1 / (co.d2 + eps * eps) ** 2, d = co.d;
    const dc = Math.sqrt(co.d2);
    if (dc < FAR_M) {
      const fi = near(g.fine, p, rigid, FAR_M + 0.01);
      if (fi) {
        const t = Math.min(1, Math.max(0, (dc - NEAR_M) / (FAR_M - NEAR_M)));
        w = (1 - t) / (fi.d2 + eps * eps) ** 2 + t * w;
        d = [0, 1, 2].map((c) => (1 - t) * fi.d[c]! + t * d[c]!) as V3;
      }
    }
    if (rigid) { const q = g.fit!(p); d = [q[0] - p[0], q[1] - p[1], q[2] - p[2]]; }
    W += w; for (let c = 0; c < 3; c++) D[c] += w * d[c]!;
  }
  return W > 0 ? [D[0] / W, D[1] / W, D[2] / W] : null;
}

export type PsoasSeatReport = Record<string, { pushed: number; maxPushMm: number; behindMm: number }>;

/**
 * Replace the psoas major and quadratus lumborum of `seated` with the
 * official meshes of `raw` carried onto the seated bones (see above).
 */
export function seatIliopsoasOnSpine(raw: MusclesData, seated: MusclesData, rawBones: SkeletonData, bones: SkeletonData, report?: PsoasSeatReport): MusclesData {
  const spine = carries(rawBones, bones, ILIOPSOAS_SEAT_VERTEBRAE, true);
  if (spine.length < ILIOPSOAS_SEAT_VERTEBRAE.length) return seated;
  const out = seated.positions.slice();
  for (const side of ["l", "r"] as const) {
    const sn = side === "l" ? "left" : "right";
    const pelvis = carries(rawBones, bones, ["sacrum", `${sn} hip bone`, `${sn} femur`], false);
    const crest = carries(rawBones, bones, ["sacrum", `${sn} hip bone`], false);
    const jobs: [string, [number, number], Carry[], string[]][] = [
      [`psoas_major_${side}`, PSOAS_SEAT_BLEND_Y_M, pelvis, ["sacrum", `${sn} hip bone`]],
      [`quadratus_lumborum_${side}`, QL_SEAT_BLEND_Y_M, crest, ["fifth lumbar vertebra", "fourth lumbar vertebra"]],
    ];
    for (const [id, [yA, yB], low, avoid] of jobs) {
      const er = raw.catalog.find((e) => e.id === id), es = seated.catalog.find((e) => e.id === id);
      if (!er || !es || er.verts !== es.verts) continue;
      const n = er.verts, P = new Float64Array(n * 3);
      for (let i = 0; i < n; i++) {
        const o = (er.v0 + i) * 3, p: V3 = [raw.positions[o]!, raw.positions[o + 1]!, raw.positions[o + 2]!];
        const s = smooth((yA - p[1]) / (yA - yB));
        const du = s < 1 ? groupDisp(p, spine, PSOAS_SEAT_EPS_SPINE_M) : null;
        const dl = s > 0 ? groupDisp(p, low, PSOAS_SEAT_EPS_PELVIS_M) : null;
        for (let c = 0; c < 3; c++) P[i * 3 + c] = p[c] + (1 - s) * (du?.[c] ?? dl?.[c] ?? 0) + s * (dl?.[c] ?? du?.[c] ?? 0);
      }
      // The QL sheet runs behind the lumbar transverse processes (as in the
      // raw mesh at every level): where the blend lays it across a process,
      // it goes back behind the process's posterior face.
      const behind = id.startsWith("quadratus") ? pushBehind(P, n, QL_BEHIND_VERTEBRAE.map((b) => boneOf(bones, b)).filter((b): b is Bone => !!b)) : 0;
      const r = pushOut(P, n, raw.indices.subarray(er.i0, er.i0 + er.indices), avoid.map((b) => boneOf(bones, b)).filter((b): b is Bone => !!b), raw, er, rawBones, avoid);
      if (report) report[id] = { ...r, behindMm: behind * 1000 };
      for (let i = 0; i < n * 3; i++) out[es.v0 * 3 + i] = P[i]!;
    }
  }
  return { ...seated, positions: out };
}

/**
 * Generalised winding number (Jacobson et al. 2013) of a closed-ish mesh at
 * p: ≈1 inside, ≈0 outside, robust where a closest-point normal is not (at
 * the tips of thin processes a point outside can see the normal turned away).
 */
export function windingNumber(pos: ArrayLike<number>, idx: ArrayLike<number>, p: V3): number {
  let w = 0;
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t]! * 3, b = idx[t + 1]! * 3, c = idx[t + 2]! * 3;
    const ax = pos[a]! - p[0], ay = pos[a + 1]! - p[1], az = pos[a + 2]! - p[2];
    const bx = pos[b]! - p[0], by = pos[b + 1]! - p[1], bz = pos[b + 2]! - p[2];
    const cx = pos[c]! - p[0], cy = pos[c + 1]! - p[1], cz = pos[c + 2]! - p[2];
    const la = Math.hypot(ax, ay, az), lb = Math.hypot(bx, by, bz), lc = Math.hypot(cx, cy, cz);
    const det = ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx);
    const den = la * lb * lc + (ax * bx + ay * by + az * bz) * lc + (bx * cx + by * cy + bz * cz) * la + (cx * ax + cy * ay + cz * az) * lb;
    w += 2 * Math.atan2(det, den);
  }
  return Math.abs(w / (4 * Math.PI));
}

/** Vertebrae whose transverse processes the quadratus lumborum passes behind. */
export const QL_BEHIND_VERTEBRAE = ["second lumbar vertebra", "third lumbar vertebra", "fourth lumbar vertebra", "fifth lumbar vertebra"] as const;
const BEHIND_CELL_M = 0.002, BEHIND_MIN_X_M = 0.015, BEHIND_CLEAR_M = 0.001;

/**
 * Move sheet vertices lying over a transverse process (within its x–y
 * footprint, in front of its posterior face) straight back (−z) to just
 * behind that face. Spread: D_i = min_j need_j·exp(−d²/2σ²) (one direction,
 * so the sheet stays smooth). Returns the largest shift (m).
 */
function pushBehind(P: Float64Array, n: number, bonesIn: Bone[]): number {
  const zmin = new Map<number, number>(), zmax = new Map<number, number>();
  const key = (i: number, j: number) => (i + 4096) * 8192 + (j + 4096);
  for (const b of bonesIn) for (let v = 0; v < b.verts; v++) {
    const x = b.pos[v * 3]!, y = b.pos[v * 3 + 1]!, z = b.pos[v * 3 + 2]!;
    if (Math.abs(x) < BEHIND_MIN_X_M) continue;
    const k = key(Math.floor(x / BEHIND_CELL_M), Math.floor(y / BEHIND_CELL_M));
    zmin.set(k, Math.min(zmin.get(k) ?? Infinity, z)); zmax.set(k, Math.max(zmax.get(k) ?? -Infinity, z));
  }
  let worst = 0;
  const k2 = 1 / (2 * PUSH_SIGMA_M * PUSH_SIGMA_M), cut = (3 * PUSH_SIGMA_M) ** 2;
  for (let pass = 0; pass < 4; pass++) {
    const need = new Float64Array(n), hs: number[] = [];
    for (let i = 0; i < n; i++) {
      const ci = Math.floor(P[i * 3]! / BEHIND_CELL_M), cj = Math.floor(P[i * 3 + 1]! / BEHIND_CELL_M), z = P[i * 3 + 2]!;
      let lo = Infinity, hi = -Infinity;
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const k = key(ci + a, cj + b); const l = zmin.get(k); if (l !== undefined) { lo = Math.min(lo, l); hi = Math.max(hi, zmax.get(k)!); } }
      if (!Number.isFinite(lo) || z <= lo - BEHIND_CLEAR_M || z > hi + 0.01) continue;
      need[i] = lo - BEHIND_CLEAR_M - z; hs.push(i);
    }
    if (!hs.length) break;
    const D = new Float64Array(n);
    for (let i = 0; i < n; i++) for (const j of hs) {
      const dx = P[i * 3]! - P[j * 3]!, dy = P[i * 3 + 1]! - P[j * 3 + 1]!, dz = P[i * 3 + 2]! - P[j * 3 + 2]!, d2 = dx * dx + dy * dy + dz * dz;
      if (d2 > cut) continue;
      D[i] = Math.min(D[i]!, need[j]! * Math.exp(-d2 * k2));
    }
    for (let i = 0; i < n; i++) { P[i * 3 + 2] += D[i]!; worst = Math.max(worst, -D[i]!); }
  }
  return worst;
}

/** Push vertices that went into a bone (and were not in it raw) to just outside, spread over neighbours. */
function pushOut(P: Float64Array, n: number, idx: ArrayLike<number>, avoid: Bone[], raw: MusclesData, er: { v0: number }, rawBones: SkeletonData, names: string[]): { pushed: number; maxPushMm: number } {
  // Inside is trusted within R of the surface (a far point can see a back face).
  const R = 0.012, RING = 3;
  const rawIn = new Uint8Array(n);
  const grids = avoid.map(boneSdf), boxes = avoid.map((b) => bbox(b.pos, b.verts));
  const near = (gi: number, p: V3) => { const [lo, hi] = boxes[gi]!; for (let c = 0; c < 3; c++) if (p[c]! < lo[c]! - R || p[c]! > hi[c]! + R) return false; return true; };
  names.forEach((nm) => {
    const rb = boneOf(rawBones, nm); if (!rb) return;
    const g = boneSdf(rb), [lo, hi] = bbox(rb.pos, rb.verts);
    for (let i = 0; i < n; i++) { const o = (er.v0 + i) * 3; if ([0, 1, 2].some((c) => raw.positions[o + c]! < lo[c]! - R || raw.positions[o + c]! > hi[c]! + R)) continue; const s = g(raw.positions[o]!, raw.positions[o + 1]!, raw.positions[o + 2]!, RING); if (s.d < 0 && s.d > -R && windingNumber(rb.pos, rb.idx, [raw.positions[o]!, raw.positions[o + 1]!, raw.positions[o + 2]!]) > 0.5) rawIn[i] = 1; }
  });
  let pushed = 0, maxPush = 0;
  for (let pass = 0; pass < 8; pass++) {
    const need = new Float64Array(n * 3), hard = new Uint8Array(n);
    let any = false;
    for (let i = 0; i < n; i++) {
      if (rawIn[i]) continue;
      for (let gi = 0; gi < grids.length; gi++) {
        const g = grids[gi]!;
        const p: V3 = [P[i * 3]!, P[i * 3 + 1]!, P[i * 3 + 2]!];
        if (!near(gi, p)) continue;
        const s = g(p[0], p[1], p[2], RING);
        if (s.d >= PSOAS_SEAT_CLEAR_M || s.d < -R) continue;
        if (s.d < 0 && windingNumber(avoid[gi]!.pos, avoid[gi]!.idx, p) < 0.5) continue; // closest-normal sign wrong at a tip
        // To the closest surface point plus the clearance along its normal.
        const L = Math.hypot(s.nx, s.ny, s.nz) || 1, q: V3 = [s.qx + (s.nx / L) * PSOAS_SEAT_CLEAR_M, s.qy + (s.ny / L) * PSOAS_SEAT_CLEAR_M, s.qz + (s.nz / L) * PSOAS_SEAT_CLEAR_M];
        for (let c = 0; c < 3; c++) need[i * 3 + c] += q[c]! - p[c]!;
        hard[i] = 1; any = true;
      }
    }
    if (!any) break;
    // Spread in space (Gaussian, PUSH_SIGMA_M): a vertex next to pushed ones
    // goes with them, the push fades out smoothly (a mesh-graph spread tore
    // the short edges). Normalised by max(1, Σw), so a pushed vertex among
    // pushed ones moves about the mean of their pushes; the passes repeat
    // until nothing is inside.
    const hs: number[] = [];
    for (let i = 0; i < n; i++) if (hard[i]) hs.push(i);
    const D = new Float64Array(n * 3), k2 = 1 / (2 * PUSH_SIGMA_M * PUSH_SIGMA_M), cut = (3 * PUSH_SIGMA_M) ** 2;
    for (let i = 0; i < n; i++) {
      let ws = 0; const acc = [0, 0, 0];
      for (const j of hs) {
        const dx = P[i * 3]! - P[j * 3]!, dy = P[i * 3 + 1]! - P[j * 3 + 1]!, dz = P[i * 3 + 2]! - P[j * 3 + 2]!, d2 = dx * dx + dy * dy + dz * dz;
        if (d2 > cut) continue;
        const w = Math.exp(-d2 * k2); ws += w;
        for (let c = 0; c < 3; c++) acc[c] += w * need[j * 3 + c]!;
      }
      const nrm = Math.max(1, ws);
      for (let c = 0; c < 3; c++) D[i * 3 + c] = acc[c]! / nrm;
    }
    for (let i = 0; i < n; i++) {
      const m = Math.hypot(D[i * 3]!, D[i * 3 + 1]!, D[i * 3 + 2]!);
      if (hard[i]) pushed++;
      maxPush = Math.max(maxPush, m);
      for (let c = 0; c < 3; c++) P[i * 3 + c] += D[i * 3 + c]!;
    }
  }
  return { pushed, maxPushMm: maxPush * 1000 };
}
