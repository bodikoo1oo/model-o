/**
 * Shoulder contour from behind (display only; official meshes, only moved).
 *
 * After the arm chain, the shoulder cap, the envelope and the girdle seats
 * the outer faces of deltoid, trapezius and infraspinatus lie at very
 * uneven depths under the MakeHuman skin (deltoid 2–48 mm, p5–p95), so the
 * muscle view from behind reads as angular steps where the skin itself is
 * round. Here each muscle's outer face is evened out against the skin:
 * the depth of every outward-facing vertex is compared with the
 * Gaussian-smoothed depth of its neighbourhood (σ CONTOUR_SIGMA_M) and the
 * difference becomes a move along the skin normal (|move| ≤ CONTOUR_MAX_M).
 * Only exposed samples count (not the underside of a fold), and the moves
 * are re-centred so the sheet is not pushed in or out on the whole.
 * Every vertex then takes the move of the skin point above it (normalised
 * Gaussian over the samples' skin points, σ CONTOUR_SPREAD_M), so the inner
 * and outer faces of a column move together. The remaining volume change
 * (skin-normal fields diverge on a round shoulder) is undone by scaling the
 * depth below the new outer face with one factor per muscle (≤
 * CONTOUR_MAX_SCALE), a smooth function of position, so edges are not torn;
 * then the skin push of arm-flexor-seat and one more scale pass. Volume
 * changes stay below 1 % (tested). No tissue is added; the deltoid's
 * outer face ends up closer to parallel with the skin over the humeral head.
 */
import type { MusclesData } from "./bp3d-muscles.ts";
import type { MakeHumanSkinData } from "./mh-skin.ts";
import { makeMeshSdf } from "./mesh-sdf.ts";
import { insideSkinByParity, keepInsideSkin, meshGraph } from "./arm-flexor-seat.ts";

export const CONTOUR_RE = /^(deltoid|trapezius|infraspinatus)_[lr]$/;
export const CONTOUR_SIGMA_M = 0.025;
export const CONTOUR_SPREAD_M = 0.01;
/** Inner-face reach: deltoid thickness over the head is ~20–30 mm in the pack. */
export const CONTOUR_REACH_M = 0.04;
export const CONTOUR_MAX_M = 0.008;
/** Jacobi rounds relaxing the trapezius move field over the mesh graph (skin points jump across the neck crease). */
export const CONTOUR_RELAX_ITERS = 30;
export const CONTOUR_RELAX_RE = /^trapezius_/;
/** Largest relative change of the depth below the outer face used to keep the volume. */
export const CONTOUR_MAX_SCALE = 0.35;
export const CONTOUR_MIN_DEPTH_M = 0.0015;

const smooth01 = (t: number) => { const x = Math.max(0, Math.min(1, t)); return x * x * (3 - 2 * x); };
/** Shoulder region (both sides): lateral of the neck, above mid-chest; smooth borders. */
export function shoulderRegion(x: number, y: number) {
  return smooth01((Math.abs(x) - 0.05) / 0.03) * smooth01((y - 1.16) / 0.04);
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

export type ContourReport = Record<string, { outer: number; rmsBefore: number; rmsAfter: number; maxMove: number; volBefore: number; volAfter: number }>;

/**
 * Enclosed volume by the divergence theorem about the mesh's own centroid
 * (the official meshes are not perfectly closed, so the origin is taken
 * with the mesh to keep the measure translation-invariant).
 */
export function meshVolume(data: MusclesData, e: { v0: number; verts: number; i0: number; indices: number }, P: ArrayLike<number>) {
  let cx = 0, cy = 0, cz = 0;
  for (let i = 0; i < e.verts; i++) { const k = (e.v0 + i) * 3; cx += P[k]!; cy += P[k + 1]!; cz += P[k + 2]!; }
  cx /= e.verts; cy /= e.verts; cz /= e.verts;
  let v = 0;
  for (let t = e.i0; t < e.i0 + e.indices; t += 3) {
    const a = (e.v0 + data.indices[t]!) * 3, b = (e.v0 + data.indices[t + 1]!) * 3, c = (e.v0 + data.indices[t + 2]!) * 3;
    const ax = P[a]! - cx, ay = P[a + 1]! - cy, az = P[a + 2]! - cz, bx = P[b]! - cx, by = P[b + 1]! - cy, bz = P[b + 2]! - cz, qx = P[c]! - cx, qy = P[c + 1]! - cy, qz = P[c + 2]! - cz;
    v += ax * (by * qz - bz * qy) - ay * (bx * qz - bz * qx) + az * (bx * qy - by * qx);
  }
  return v / 6;
}

function vertexNormals(data: MusclesData, e: { v0: number; verts: number; i0: number; indices: number }, P: Float32Array, rep: Int32Array) {
  const n = new Float32Array(e.verts * 3);
  for (let t = e.i0; t < e.i0 + e.indices; t += 3) {
    const ia = data.indices[t]!, ib = data.indices[t + 1]!, ic = data.indices[t + 2]!;
    const a = (e.v0 + ia) * 3, b = (e.v0 + ib) * 3, c = (e.v0 + ic) * 3;
    const ux = P[b]! - P[a]!, uy = P[b + 1]! - P[a + 1]!, uz = P[b + 2]! - P[a + 2]!, vx = P[c]! - P[a]!, vy = P[c + 1]! - P[a + 1]!, vz = P[c + 2]! - P[a + 2]!;
    const fx = uy * vz - uz * vy, fy = uz * vx - ux * vz, fz = ux * vy - uy * vx;
    for (const q of [ia, ib, ic]) { const r = rep[q]!; n[r * 3] += fx; n[r * 3 + 1] += fy; n[r * 3 + 2] += fz; }
  }
  return n;
}

export function smoothShoulderContour(data: MusclesData, skin: MakeHumanSkinData, report?: ContourReport): MusclesData {
  const pos = new Float32Array(data.positions);
  const sdf = makeMeshSdf(skin.positions, skin.indices, skin.normals, 0.01);
  for (const e of data.catalog) {
    if (!CONTOUR_RE.test(e.id)) continue;
    const g = meshGraph(data, e, pos);
    const vn = vertexNormals(data, e, pos, g.rep);
    const P = (i: number) => { const k = (e.v0 + i) * 3; return [pos[k]!, pos[k + 1]!, pos[k + 2]!] as const; };
    // Outer samples: rep verts in the region whose face normal points out through the skin.
    const S: { i: number; depth: number; n: [number, number, number]; q: [number, number, number]; r: number }[] = [];
    for (let i = 0; i < e.verts; i++) {
      if (g.rep[i] !== i) continue;
      const [x, y, z] = P(i);
      const r = shoulderRegion(x, y);
      if (r <= 0) continue;
      const h = sdf(x, y, z);
      if (!Number.isFinite(h.d)) continue;
      const l = Math.hypot(vn[i * 3]!, vn[i * 3 + 1]!, vn[i * 3 + 2]!) || 1;
      if ((vn[i * 3]! * h.nx + vn[i * 3 + 1]! * h.ny + vn[i * 3 + 2]! * h.nz) / l < 0.5) continue;
      if (h.d > 0 && insideSkinByParity(skin, x, y, z)) continue; // armpit: flipped sign
      S.push({ i, depth: -h.d, n: [h.nx, h.ny, h.nz], q: [h.qx, h.qy, h.qz], r });
    }
    // Only the exposed face counts: a sample with another outer sample of the
    // same muscle above it (within 4 mm of its skin normal line) is the
    // underside of a fold, not the contour.
    {
      const Gx = grid(0.01);
      S.forEach((q, j) => { const [x, y, z] = P(q.i); Gx.add(j, x, y, z); });
      const keep = S.filter((q) => {
        const [x, y, z] = P(q.i);
        let covered = false;
        Gx.each(x, y, z, 0.03, (j) => {
          if (covered) return;
          const [a, b, c] = P(S[j]!.i);
          const dx = a - x, dy = b - y, dz = c - z, t = dx * q.n[0] + dy * q.n[1] + dz * q.n[2];
          if (t < 0.001) return;
          if (dx * dx + dy * dy + dz * dz - t * t < 0.004 ** 2) covered = true;
        });
        return !covered;
      });
      S.length = 0; S.push(...keep);
    }
    if (S.length < 20) continue;
    const G = grid(CONTOUR_SIGMA_M);
    S.forEach((s, j) => { const [x, y, z] = P(s.i); G.add(j, x, y, z); });
    const s2 = 2 * CONTOUR_SIGMA_M ** 2;
    const move = S.map((s) => {
      const [x, y, z] = P(s.i);
      let ws = 0, dm = 0;
      G.each(x, y, z, 2.5 * CONTOUR_SIGMA_M, (j) => {
        const [a, b, c] = P(S[j]!.i);
        const w = Math.exp(-((a - x) ** 2 + (b - y) ** 2 + (c - z) ** 2) / s2);
        ws += w; dm += w * S[j]!.depth;
      });
      const target = Math.max(CONTOUR_MIN_DEPTH_M, dm / ws);
      // positive = outward (the vertex is deeper than its neighbourhood)
      let m = (s.depth - target) * s.r;
      m = Math.max(-CONTOUR_MAX_M, Math.min(CONTOUR_MAX_M, m));
      if (s.depth - m < CONTOUR_MIN_DEPTH_M) m = s.depth - CONTOUR_MIN_DEPTH_M;
      return { m, res: s.depth - target };
    });
    // No net push in or out: the move only redistributes depth.
    {
      let sw = 0, sm = 0;
      S.forEach((s, j) => { sw += s.r; sm += s.r * move[j]!.m; });
      const mean = sw > 0 ? sm / sw : 0;
      S.forEach((s, j) => { move[j]!.m = Math.min(move[j]!.m - mean * s.r, s.depth - CONTOUR_MIN_DEPTH_M); });
    }
    // Every vertex takes the move of the skin point above it (normalised
    // Gaussian over the samples' skin points): inner and outer faces of a
    // column share one closest skin point, so thickness is kept.
    const u = new Float32Array(e.verts * 3);
    const t2 = 2 * CONTOUR_SPREAD_M ** 2;
    const Gs = grid(CONTOUR_SPREAD_M * 2);
    S.forEach((s, j) => Gs.add(j, s.q[0], s.q[1], s.q[2]));
    let maxMove = 0;
    const wv = new Float32Array(e.verts), nv = new Float32Array(e.verts * 3);
    for (let i = 0; i < e.verts; i++) {
      if (g.rep[i] !== i) continue;
      const [x, y, z] = P(i);
      const r = shoulderRegion(x, y);
      if (r <= 0) continue;
      const h = sdf(x, y, z);
      if (!Number.isFinite(h.d)) continue;
      let ws = 0, m = 0, dt = 0;
      Gs.each(h.qx, h.qy, h.qz, 3 * CONTOUR_SPREAD_M, (j) => {
        const q = S[j]!.q;
        const w = Math.exp(-((q[0] - h.qx) ** 2 + (q[1] - h.qy) ** 2 + (q[2] - h.qz) ** 2) / t2);
        ws += w; m += w * move[j]!.m; dt += w * (S[j]!.depth - move[j]!.m);
      });
      if (ws < 1e-6) continue;
      const mm = (r * m * Math.min(1, ws)) / ws;
      // below the new outer face: depth beyond it, scaled later for volume
      const below = Math.max(0, -h.d + mm - dt / ws);
      wv[i] = r * Math.min(1, ws) * below;
      nv[i * 3] = h.nx; nv[i * 3 + 1] = h.ny; nv[i * 3 + 2] = h.nz;
      u[i * 3] = mm * h.nx; u[i * 3 + 1] = mm * h.ny; u[i * 3 + 2] = mm * h.nz;
      maxMove = Math.max(maxMove, Math.abs(mm));
    }
    // Volume kept: scale the depth below the new outer face (a smooth field of
    // position, so edges are not torn) until the enclosed volume matches.
    const v0 = meshVolume(data, e, data.positions);
    const keepVolume = (du: Float32Array) => {
      const base = pos.slice(e.v0 * 3, (e.v0 + e.verts) * 3);
      const apply = (k: number) => {
        for (let i = 0; i < e.verts; i++) {
          const r = g.rep[i]!, o = (e.v0 + i) * 3, c = k * wv[r]!;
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
    // The move is a function of the skin point above each vertex, which jumps
    // where the skin folds (neck / shoulder crease): relax it over the mesh
    // (displacement only, CONTOUR_RELAX_ITERS Jacobi rounds) so no face turns over.
    for (let it = 0; CONTOUR_RELAX_RE.test(e.id) && it < CONTOUR_RELAX_ITERS; it++) {
      const nu = u.slice();
      for (let i = 0; i < e.verts; i++) {
        if (g.rep[i] !== i) continue;
        const nb = g.nb[i]!;
        if (!nb.length) continue;
        for (let d = 0; d < 3; d++) { let m = 0; for (const j of nb) m += u[j * 3 + d]!; nu[i * 3 + d] = 0.5 * u[i * 3 + d]! + 0.5 * (m / nb.length); }
      }
      u.set(nu);
    }
    keepVolume(u);
    keepInsideSkin(data, pos, e, skin, sdf);
    // the skin push can thin the sheet again: scale the depth once more (inward only)
    keepVolume(new Float32Array(e.verts * 3));
    if (report) {
      const rms = (a: number[]) => Math.sqrt(a.reduce((s, v) => s + v * v, 0) / a.length);
      // residual after: recompute depths of the same samples against their new neighbourhood mean
      const after = S.map((s) => { const [x, y, z] = P(s.i); return -sdf(x, y, z).d; });
      const res2 = S.map((s, j) => {
        const [x, y, z] = P(s.i); let ws = 0, dm = 0;
        G.each(x, y, z, 2.5 * CONTOUR_SIGMA_M, (q) => { const [a, b, c] = P(S[q]!.i); const w = Math.exp(-((a - x) ** 2 + (b - y) ** 2 + (c - z) ** 2) / s2); ws += w; dm += w * after[q]!; });
        return Number.isFinite(after[j]!) ? (after[j]! - dm / ws) * s.r : 0;
      });
      report[e.id] = { outer: S.length, rmsBefore: rms(move.map((m, j) => m.res * S[j]!.r)), rmsAfter: rms(res2), maxMove, volBefore: meshVolume(data, e, data.positions), volAfter: meshVolume(data, e, pos) };
    }
  }
  return { ...data, positions: pos };
}

/** Faces whose normal turned over against `ref` (degenerate faces skipped). */
export function flippedFaces(data: MusclesData, e: MusclesData["catalog"][number], ref: ArrayLike<number>, pos: ArrayLike<number>): number[] {
  const I = data.indices, out: number[] = [];
  const nrm = (P: ArrayLike<number>, t: number) => {
    const a = (e.v0 + I[t]!) * 3, b = (e.v0 + I[t + 1]!) * 3, c = (e.v0 + I[t + 2]!) * 3;
    const u = [P[b]! - P[a]!, P[b + 1]! - P[a + 1]!, P[b + 2]! - P[a + 2]!], v = [P[c]! - P[a]!, P[c + 1]! - P[a + 1]!, P[c + 2]! - P[a + 2]!];
    return [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
  };
  for (let t = e.i0; t < e.i0 + e.indices; t += 3) {
    const p = nrm(ref, t), q = nrm(pos, t);
    const lp = Math.hypot(p[0]!, p[1]!, p[2]!), lq = Math.hypot(q[0]!, q[1]!, q[2]!);
    if (lp < 1e-12 || lq < 1e-12) continue;
    if (p[0]! * q[0]! + p[1]! * q[1]! + p[2]! * q[2]! < 0) out.push(t);
  }
  return out;
}
