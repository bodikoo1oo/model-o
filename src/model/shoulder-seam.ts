/**
 * Local fairing of the trapezius / deltoid seam and the wrinkles on the
 * front of the deltoid cap (display only; official meshes, only moved).
 *
 * After the pack-to-bone seat and the shoulder contour, a crease still
 * shows where the trapezius sheet meets the deltoid, and the anterior
 * cap still has short-wavelength wrinkles. This post-step (1) pulls the
 * seam-band vertices of both muscles a little toward a shared, smooth
 * mid-surface (a joint Gaussian of their positions) so the crease
 * rounds off, and (2) removes only the high-frequency residual of the
 * anterior cap's skin depth (the cap's overall belly is kept). Inner
 * and outer faces of a column share the move; the field is Jacobi-
 * relaxed on the local band with a Neumann edge; the depth below the
 * outer face is then scaled to keep the volume. A quality clamp keeps
 * the volume change within 1 %, flipped faces and stretch in range,
 * and every vertex inside the skin. No tissue is added.
 */
import type { MusclesData } from "./bp3d-muscles.ts";
import type { MakeHumanSkinData } from "./mh-skin.ts";
import { makeMeshSdf } from "./mesh-sdf.ts";
import { makePointGrid } from "./point-grid.ts";
import { keepInsideSkin, meshGraph } from "./arm-flexor-seat.ts";
import { CONTOUR_MAX_SCALE, meshVolume, shoulderRegion, flippedFaces } from "./shoulder-contour.ts";

export const SEAM_REACH_M = 0.022;
export const SEAM_SIGMA_M = 0.016;
export const SEAM_MAX_M = 0.004;
export const CAP_SIGMA_M = 0.016;
export const CAP_MAX_M = 0.003;
export const SEAM_SPREAD_M = 0.01;
export const SEAM_RELAX_ITERS = 12;

const smooth01 = (t: number) => { const x = Math.max(0, Math.min(1, t)); return x * x * (3 - 2 * x); };

/** Front of the deltoid cap: anterior, around the acromion. */
function anteriorCap(x: number, y: number, z: number, nz: number) {
  return shoulderRegion(x, y) * smooth01((z - 0.00) / 0.02) * smooth01((nz - 0.05) / 0.25) * smooth01((y - 1.25) / 0.03);
}


type Grid = { add: (i: number, x: number, y: number, z: number) => void; each: (x: number, y: number, z: number, r: number, f: (i: number) => void) => void };
function grid(cell: number): Grid {
  const m = new Map<string, number[]>();
  const K = (a: number, b: number, c: number) => `${a},${b},${c}`;
  return {
    add(i, x, y, z) { const k = K(Math.floor(x / cell), Math.floor(y / cell), Math.floor(z / cell)); let l = m.get(k); if (!l) m.set(k, (l = [])); l.push(i); },
    each(x, y, z, r, f) {
      const n = Math.ceil(r / cell), a = Math.floor(x / cell), b = Math.floor(y / cell), c = Math.floor(z / cell);
      for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) for (let k = -n; k <= n; k++) { const l = m.get(K(a + i, b + j, c + k)); if (l) for (const q of l) f(q); }
    },
  };
}

type Graph = ReturnType<typeof meshGraph>;
type Sdf = ReturnType<typeof makeMeshSdf>;

function over2Frac(data: MusclesData, e: MusclesData["catalog"][number], a: ArrayLike<number>, b: ArrayLike<number>) {
  let n = 0, k = 0;
  for (let t = e.i0; t < e.i0 + e.indices; t += 3) {
    for (const [p, q] of [[0, 1], [1, 2], [2, 0]] as const) {
      const i = (e.v0 + data.indices[t + p]!) * 3, j = (e.v0 + data.indices[t + q]!) * 3;
      const l0 = Math.hypot(a[i]! - a[j]!, a[i + 1]! - a[j + 1]!, a[i + 2]! - a[j + 2]!);
      if (l0 < 1e-5) continue;
      n++;
      if (Math.hypot(b[i]! - b[j]!, b[i + 1]! - b[j + 1]!, b[i + 2]! - b[j + 2]!) / l0 > 2) k++;
    }
  }
  return n ? k / n : 0;
}

function flippedFrac(data: MusclesData, e: MusclesData["catalog"][number], ref: ArrayLike<number>, pos: ArrayLike<number>) {
  return flippedFaces(data, e, ref, pos).length / (e.indices / 3);
}

type Sample = { i: number; x: number; y: number; z: number; qx: number; qy: number; qz: number; depth: number; w: number; nx: number; ny: number; nz: number };

function samplesOf(e: MusclesData["catalog"][number], g: Graph, pos: Float32Array, sdf: Sdf, weight: Float32Array): Sample[] {
  const out: Sample[] = [];
  for (let i = 0; i < e.verts; i++) {
    if (g.rep[i] !== i || weight[i]! <= 0) continue;
    const k = (e.v0 + i) * 3;
    const h = sdf(pos[k]!, pos[k + 1]!, pos[k + 2]!);
    if (!Number.isFinite(h.d)) continue;
    out.push({ i, x: pos[k]!, y: pos[k + 1]!, z: pos[k + 2]!, qx: h.qx, qy: h.qy, qz: h.qz, depth: -h.d, w: weight[i]!, nx: h.nx, ny: h.ny, nz: h.nz });
  }
  return out;
}

/**
 * Depth displacement that evens the outer face: a vertex deeper than its
 * neighbourhood moves outward (positive, along the skin normal), a ridge
 * moves inward. The same sign as smoothShoulderContour. No net push.
 */
function depthMoves(samples: Sample[], sigma: number, maxM: number, into: Float32Array) {
  const s2 = 2 * sigma * sigma, reach = 2.5 * sigma;
  const raw = new Float32Array(samples.length);
  for (let a = 0; a < samples.length; a++) {
    const s = samples[a]!;
    let ws = 0, sm = 0;
    for (const q of samples) {
      const r2 = (q.x - s.x) ** 2 + (q.y - s.y) ** 2 + (q.z - s.z) ** 2;
      if (r2 > reach * reach) continue;
      const w = Math.exp(-r2 / s2) * q.w; ws += w; sm += w * q.depth;
    }
    if (ws < 1e-9) continue;
    raw[a] = Math.max(-maxM, Math.min(maxM, s.depth - sm / ws));
  }
  let sw = 0, smm = 0;
  for (let a = 0; a < samples.length; a++) { sw += samples[a]!.w; smm += samples[a]!.w * raw[a]!; }
  const mean = sw > 0 ? smm / sw : 0;
  for (let a = 0; a < samples.length; a++) {
    const s = samples[a]!, m = (raw[a]! - mean) * s.w, o = s.i * 3;
    into[o] += m * s.nx; into[o + 1] += m * s.ny; into[o + 2] += m * s.nz;
  }
}

/** Joint mid-surface: pull each sample toward the neighbourhood mean position. */
function positionMoves(samples: Sample[], sigma: number, maxM: number, into: Float32Array) {
  const s2 = 2 * sigma * sigma, reach = 2.5 * sigma;
  for (const s of samples) {
    let ws = 0, mx = 0, my = 0, mz = 0;
    for (const q of samples) {
      const r2 = (q.x - s.x) ** 2 + (q.y - s.y) ** 2 + (q.z - s.z) ** 2;
      if (r2 > reach * reach) continue;
      const w = Math.exp(-r2 / s2) * q.w; ws += w; mx += w * q.x; my += w * q.y; mz += w * q.z;
    }
    if (ws < 1e-9) continue;
    let dx = mx / ws - s.x, dy = my / ws - s.y, dz = mz / ws - s.z;
    const L = Math.hypot(dx, dy, dz);
    if (L > maxM && L > 1e-12) { const t = maxM / L; dx *= t; dy *= t; dz *= t; }
    const o = s.i * 3;
    into[o] += dx * s.w; into[o + 1] += dy * s.w; into[o + 2] += dz * s.w;
  }
}

function applyMove(
  data: MusclesData, e: MusclesData["catalog"][number], g: Graph, pos: Float32Array, sdf: Sdf, skin: MakeHumanSkinData,
  packed: ArrayLike<number>, src: Float32Array, sigma: number, v0: number,
) {
  const n = e.verts;
  const start = pos.slice(e.v0 * 3, (e.v0 + n) * 3);
  const packFlip0 = flippedFrac(data, e, packed, pos);
  const u = new Float32Array(n * 3);
  const s2 = 2 * sigma * sigma, reach = 2.5 * sigma;
  const srcHits: { j: number; qx: number; qy: number; qz: number }[] = [];
  const Gs = grid(sigma);
  for (let j = 0; j < n; j++) {
    if (g.rep[j] !== j) continue;
    if (Math.hypot(src[j * 3]!, src[j * 3 + 1]!, src[j * 3 + 2]!) < 1e-8) continue;
    const jk = (e.v0 + j) * 3;
    const hj = sdf(pos[jk]!, pos[jk + 1]!, pos[jk + 2]!);
    if (!Number.isFinite(hj.d)) continue;
    Gs.add(srcHits.length, hj.qx, hj.qy, hj.qz);
    srcHits.push({ j, qx: hj.qx, qy: hj.qy, qz: hj.qz });
  }
  for (let i = 0; i < n; i++) {
    if (g.rep[i] !== i) continue;
    const k = (e.v0 + i) * 3;
    const h = sdf(pos[k]!, pos[k + 1]!, pos[k + 2]!);
    if (!Number.isFinite(h.d)) continue;
    let ws = 0, mx = 0, my = 0, mz = 0;
    Gs.each(h.qx, h.qy, h.qz, reach, (t) => {
      const s = srcHits[t]!;
      const r2 = (s.qx - h.qx) ** 2 + (s.qy - h.qy) ** 2 + (s.qz - h.qz) ** 2;
      if (r2 > reach * reach) return;
      const w = Math.exp(-r2 / s2); ws += w; mx += w * src[s.j * 3]!; my += w * src[s.j * 3 + 1]!; mz += w * src[s.j * 3 + 2]!;
    });
    if (ws < 1e-9) continue;
    u[i * 3] = mx / ws; u[i * 3 + 1] = my / ws; u[i * 3 + 2] = mz / ws;
  }
  const band = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (g.rep[i] === i && Math.hypot(u[i * 3]!, u[i * 3 + 1]!, u[i * 3 + 2]!) > 1e-8) band[i] = 1;
  }
  for (let r = 0; r < 2; r++) {
    const nxt = band.slice();
    for (let i = 0; i < n; i++) {
      if (g.rep[i] !== i || !band[i]) continue;
      for (const j of g.nb[i]!) nxt[g.rep[j]!] = 1;
    }
    band.set(nxt);
  }
  for (let it = 0; it < SEAM_RELAX_ITERS; it++) {
    const nu = u.slice();
    for (let i = 0; i < n; i++) {
      if (g.rep[i] !== i || !band[i]) continue;
      const nb = g.nb[i]!.filter((j) => band[g.rep[j]!]);
      if (!nb.length) continue;
      for (let d = 0; d < 3; d++) {
        let s = 0;
        for (const j of nb) s += u[j * 3 + d]!;
        nu[i * 3 + d] = 0.5 * u[i * 3 + d]! + 0.5 * (s / nb.length);
      }
    }
    u.set(nu);
  }
  const wv = new Float32Array(n), nv = new Float32Array(n * 3);
  const refreshDepth = () => {
    wv.fill(0);
    for (let i = 0; i < n; i++) {
      if (g.rep[i] !== i || !band[i]) continue;
      const k = (e.v0 + i) * 3;
      const h = sdf(pos[k]!, pos[k + 1]!, pos[k + 2]!);
      if (!Number.isFinite(h.d)) continue;
      wv[i] = Math.max(0, -h.d);
      nv[i * 3] = h.nx; nv[i * 3 + 1] = h.ny; nv[i * 3 + 2] = h.nz;
    }
  };
  const keepVolume = (du: Float32Array) => {
    const base = pos.slice(e.v0 * 3, (e.v0 + n) * 3);
    const apply = (kk: number) => {
      for (let i = 0; i < n; i++) {
        const r = g.rep[i]!, o = (e.v0 + i) * 3, c = kk * wv[r]!;
        for (let d = 0; d < 3; d++) pos[o + d] = base[i * 3 + d]! + du[r * 3 + d]! - c * nv[r * 3 + d]!;
      }
    };
    let kk = 0;
    apply(0);
    for (let it = 0; it < 4; it++) {
      const f0 = meshVolume(data, e, pos) - v0;
      if (Math.abs(f0) < 0.002 * Math.abs(v0)) break;
      apply(kk + 0.02);
      const slope = (meshVolume(data, e, pos) - v0 - f0) / 0.02;
      if (Math.abs(slope) < 1e-12) { apply(kk); break; }
      kk = Math.max(-CONTOUR_MAX_SCALE, Math.min(CONTOUR_MAX_SCALE, kk - f0 / slope));
      apply(kk);
    }
  };
  refreshDepth();
  keepVolume(u);
  keepInsideSkin(data, pos, e, skin, sdf);
  refreshDepth();
  keepVolume(new Float32Array(n * 3));
  const startRef = () => {
    const t = new Float32Array(pos.length);
    t.set(pos);
    t.set(start, e.v0 * 3);
    return t;
  };
  const ok = () => {
    const dv = Math.abs(meshVolume(data, e, pos) / v0 - 1);
    const stepFl = flippedFrac(data, e, startRef(), pos);
    const packFl = flippedFrac(data, e, packed, pos);
    const st = over2Frac(data, e, packed, pos);
    const packCap = e.id.startsWith("deltoid") ? 0.015 : 0.003;
    return dv <= 0.01 && stepFl <= 0.003 && packFl <= Math.max(packFlip0, packCap) + 1e-12 && st <= 0.01;
  };
  if (ok()) return;
  const target = pos.slice(e.v0 * 3, (e.v0 + n) * 3);
  const blend = (s: number) => {
    for (let i = 0; i < n; i++) {
      const o = (e.v0 + i) * 3, b = i * 3;
      for (let d = 0; d < 3; d++) pos[o + d] = start[b + d]! + s * (target[b + d]! - start[b + d]!);
    }
  };
  let lo = 0, hi = 1;
  for (let it = 0; it < 8; it++) {
    const mid = (lo + hi) / 2;
    blend(mid);
    if (ok()) lo = mid; else hi = mid;
  }
  blend(lo);
}

export type SeamReport = Record<string, { volBefore: number; volAfter: number; seam: number; cap: number }>;

export function fairShoulderSeam(data: MusclesData, skin: MakeHumanSkinData, report?: SeamReport, packedPos?: ArrayLike<number>): MusclesData {
  const pos = new Float32Array(data.positions);
  const packed = packedPos ?? data.positions;
  const sdf = makeMeshSdf(skin.positions, skin.indices, skin.normals, 0.01);
  for (const side of ["l", "r"] as const) {
    const dE = data.catalog.find((m) => m.id === `deltoid_${side}`);
    const tE = data.catalog.find((m) => m.id === `trapezius_${side}`);
    if (!dE || !tE) continue;
    const dG = meshGraph(data, dE, pos), tG = meshGraph(data, tE, pos);
    const trapPts: number[] = [], delPts: number[] = [];
    for (let i = 0; i < tE.verts; i++) {
      if (tG.rep[i] !== i) continue;
      const k = (tE.v0 + i) * 3;
      trapPts.push(pos[k]!, pos[k + 1]!, pos[k + 2]!);
    }
    for (let i = 0; i < dE.verts; i++) {
      if (dG.rep[i] !== i) continue;
      const k = (dE.v0 + i) * 3;
      delPts.push(pos[k]!, pos[k + 1]!, pos[k + 2]!);
    }
    const gTrap = makePointGrid(trapPts, 0.01), gDel = makePointGrid(delPts, 0.01);
    const wSeamD = new Float32Array(dE.verts), wSeamT = new Float32Array(tE.verts), wCap = new Float32Array(dE.verts);
    let nSeamD = 0, nCap = 0, nSeamT = 0;
    for (let i = 0; i < dE.verts; i++) {
      if (dG.rep[i] !== i) continue;
      const k = (dE.v0 + i) * 3, x = pos[k]!, y = pos[k + 1]!, z = pos[k + 2]!;
      const h = sdf(x, y, z);
      if (!Number.isFinite(h.d)) continue;
      const dSeam = gTrap.nearest(x, y, z, SEAM_REACH_M);
      const seam = dSeam < SEAM_REACH_M ? (1 - dSeam / SEAM_REACH_M) ** 2 : 0;
      const cap = anteriorCap(x, y, z, h.nz);
      wSeamD[i] = seam; wCap[i] = cap;
      if (seam > 0.2) nSeamD++;
      if (cap > 0.2) nCap++;
    }
    for (let i = 0; i < tE.verts; i++) {
      if (tG.rep[i] !== i) continue;
      const k = (tE.v0 + i) * 3, x = pos[k]!, y = pos[k + 1]!, z = pos[k + 2]!;
      const dSeam = gDel.nearest(x, y, z, SEAM_REACH_M);
      const seam = dSeam < SEAM_REACH_M ? (1 - dSeam / SEAM_REACH_M) ** 2 : 0;
      wSeamT[i] = seam;
      if (seam > 0.2) nSeamT++;
    }
    const vD = meshVolume(data, dE, pos), vT = meshVolume(data, tE, pos);
    const seamD = samplesOf(dE, dG, pos, sdf, wSeamD);
    const seamT = samplesOf(tE, tG, pos, sdf, wSeamT);
    const capS = samplesOf(dE, dG, pos, sdf, wCap);
    const joint: Sample[] = [];
    // Re-index a copy so positionMoves can write into a compact joint buffer, then scatter.
    for (const s of seamD) joint.push({ ...s });
    for (const s of seamT) joint.push({ ...s });
    // Temporary indices 0..joint.length-1 for the joint mid-surface, then scatter by original i.
    const jointIdx = joint.map((s, k) => ({ ...s, i: k }));
    const compact = new Float32Array(jointIdx.length * 3);
    positionMoves(jointIdx, SEAM_SIGMA_M, SEAM_MAX_M, compact);
    const srcD = new Float32Array(dE.verts * 3), srcT = new Float32Array(tE.verts * 3);
    for (let k = 0; k < seamD.length; k++) {
      const i = seamD[k]!.i, o = k * 3;
      srcD[i * 3] += compact[o]!; srcD[i * 3 + 1] += compact[o + 1]!; srcD[i * 3 + 2] += compact[o + 2]!;
    }
    for (let k = 0; k < seamT.length; k++) {
      const i = seamT[k]!.i, o = (seamD.length + k) * 3;
      srcT[i * 3] += compact[o]!; srcT[i * 3 + 1] += compact[o + 1]!; srcT[i * 3 + 2] += compact[o + 2]!;
    }
    depthMoves(capS, CAP_SIGMA_M, CAP_MAX_M, srcD);
    applyMove(data, dE, dG, pos, sdf, skin, packed, srcD, SEAM_SPREAD_M, vD);
    applyMove(data, tE, tG, pos, sdf, skin, packed, srcT, SEAM_SPREAD_M, vT);
    if (report) {
      report[dE.id] = { volBefore: vD, volAfter: meshVolume(data, dE, pos), seam: nSeamD, cap: nCap };
      report[tE.id] = { volBefore: vT, volAfter: meshVolume(data, tE, pos), seam: nSeamT, cap: 0 };
    }
  }
  return { ...data, positions: pos };
}
