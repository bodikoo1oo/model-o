/**
 * Packed-mesh shape quality: slivers, degenerate faces, long spike edges,
 * and inconsistently wound (folded) shared edges. Used for bones, organs
 * and muscles. Distance-to-source (Hausdorff after rigid+scale) is recorded
 * at pack time in public/muscles/shape-quality.json because the official
 * BodyParts3D zips are not vendored.
 */
export type MeshQuality = {
  verts: number;
  faces: number;
  degenerate: number;
  sliversLt5deg: number;
  spikeEdges: number;
  foldEdges: number;
  medianEdgeMm: number;
  minAngleDeg: number;
};

export type QualityThresholds = {
  /** Fraction of faces allowed to be slivers (min angle < 5°). */
  sliverFrac: number;
  /** Fraction of edges allowed to be spikes (> 12× median). */
  spikeFrac: number;
  /** Absolute cap on same-direction interior edges (folded). */
  foldEdges: number;
  /** Degenerate (zero-area) faces. */
  degenerate: number;
};

/** Engineering thresholds, not published anatomical tolerances. */
export const DEFAULT_QUALITY: QualityThresholds = {
  // Official 99% BodyParts3D sheets already contain many sub-5° corners.
  sliverFrac: 0.35,
  spikeFrac: 0.01,
  foldEdges: 24,
  degenerate: 0,
};

/**
 * Official 99% BodyParts3D muscle sheets include long tendinous edges
 * ("spikes") and, on intercostal sandwiches, co-wound shared edges
 * ("folds"). Packed muscles inherit that topology unchanged. Muscle tests
 * therefore fail only on degenerates and a high sliver fraction, not on
 * official spikes/folds. hyoglossus_l official sliver fraction is ~37%.
 */
export const MUSCLE_QUALITY: QualityThresholds = {
  sliverFrac: 0.40,
  spikeFrac: 1,
  foldEdges: 2500,
  // Official 99% BodyParts3D sheets include zero-area corners; the
  // worst official case in this pack is extensor carpi ulnaris (~223).
  // Decimated sidecars had dropped many of those slivers; official-density
  // MUS2 keeps them. Tests also reject any increase vs the sidecar snapshot.
  degenerate: 250,
};

/**
 * Official 99% bone sheets: a few scapulae/frontals have ~30 co-wound
 * edges; distal thumb and little-finger phalanges have long edges relative
 * to a small median (spike fraction ~0.09).
 */
export const BONE_QUALITY: QualityThresholds = {
  sliverFrac: 0.35,
  spikeFrac: 0.12,
  foldEdges: 40,
  degenerate: 0,
};

/**
 * HRA organ sheets are open or multi-part (brain folds ~600, kidneys,
 * heart, eyes). Fail on degenerates and slivers, not official folds.
 */
export const ORGAN_QUALITY: QualityThresholds = {
  sliverFrac: 0.35,
  spikeFrac: 0.05,
  foldEdges: 700,
  degenerate: 0,
};

function minAngleDeg(ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number): number {
  const abx = bx - ax, aby = by - ay, abz = bz - az;
  const acx = cx - ax, acy = cy - ay, acz = cz - az;
  const bax = ax - bx, bay = ay - by, baz = az - bz;
  const bcx = cx - bx, bcy = cy - by, bcz = cz - bz;
  const cax = ax - cx, cay = ay - cy, caz = az - cz;
  const cbx = bx - cx, cby = by - cy, cbz = bz - cz;
  const ang = (ux: number, uy: number, uz: number, vx: number, vy: number, vz: number) => {
    const nu = Math.hypot(ux, uy, uz);
    const nv = Math.hypot(vx, vy, vz);
    if (nu < 1e-16 || nv < 1e-16) return 0;
    const c = Math.min(1, Math.max(-1, (ux * vx + uy * vy + uz * vz) / (nu * nv)));
    return (Math.acos(c) * 180) / Math.PI;
  };
  return Math.min(ang(abx, aby, abz, acx, acy, acz), ang(bax, bay, baz, bcx, bcy, bcz), ang(cax, cay, caz, cbx, cby, cbz));
}

function area(ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number): number {
  const abx = bx - ax, aby = by - ay, abz = bz - az;
  const acx = cx - ax, acy = cy - ay, acz = cz - az;
  const nx = aby * acz - abz * acy;
  const ny = abz * acx - abx * acz;
  const nz = abx * acy - aby * acx;
  return 0.5 * Math.hypot(nx, ny, nz);
}

export function meshQuality(positions: ArrayLike<number>, v0: number, verts: number, indices: ArrayLike<number>, i0: number, indexCount: number): MeshQuality {
  const faces = indexCount / 3;
  let degenerate = 0;
  let slivers = 0;
  let minA = Infinity;
  const edgeLen = new Map<string, number>();
  const directed = new Map<string, number>();
  const key = (i: number, j: number) => (i < j ? `${i}_${j}` : `${j}_${i}`);
  const dir = (i: number, j: number) => `${i}_${j}`;

  for (let t = 0; t < faces; t++) {
    const ia = indices[i0 + t * 3];
    const ib = indices[i0 + t * 3 + 1];
    const ic = indices[i0 + t * 3 + 2];
    const ax = positions[(v0 + ia) * 3], ay = positions[(v0 + ia) * 3 + 1], az = positions[(v0 + ia) * 3 + 2];
    const bx = positions[(v0 + ib) * 3], by = positions[(v0 + ib) * 3 + 1], bz = positions[(v0 + ib) * 3 + 2];
    const cx = positions[(v0 + ic) * 3], cy = positions[(v0 + ic) * 3 + 1], cz = positions[(v0 + ic) * 3 + 2];
    const ar = area(ax, ay, az, bx, by, bz, cx, cy, cz);
    const ang = minAngleDeg(ax, ay, az, bx, by, bz, cx, cy, cz);
    if (ang < minA) minA = ang;
    if (ar < 1e-14) degenerate += 1;
    else if (ang < 5) slivers += 1;
    const eab = Math.hypot(bx - ax, by - ay, bz - az);
    const ebc = Math.hypot(cx - bx, cy - by, cz - bz);
    const eca = Math.hypot(ax - cx, ay - cy, az - cz);
    edgeLen.set(key(ia, ib), eab);
    edgeLen.set(key(ib, ic), ebc);
    edgeLen.set(key(ic, ia), eca);
    directed.set(dir(ia, ib), (directed.get(dir(ia, ib)) ?? 0) + 1);
    directed.set(dir(ib, ic), (directed.get(dir(ib, ic)) ?? 0) + 1);
    directed.set(dir(ic, ia), (directed.get(dir(ic, ia)) ?? 0) + 1);
  }

  const lengths = [...edgeLen.values()].sort((a, b) => a - b);
  const med = lengths.length ? lengths[Math.floor(lengths.length / 2)] : 0;
  const spikeCut = med > 1e-8 ? 12 * med : Infinity;
  let spikeEdges = 0;
  for (const L of lengths) if (L > spikeCut) spikeEdges += 1;

  let foldEdges = 0;
  const seen = new Set<string>();
  for (const [d, a] of directed) {
    const [is, js] = d.split("_");
    const i = Number(is), j = Number(js);
    const rev = dir(j, i);
    const tag = i < j ? key(i, j) : key(j, i);
    if (seen.has(tag)) continue;
    seen.add(tag);
    const b = directed.get(rev) ?? 0;
    if (a + b >= 2 && (a === 0 || b === 0)) foldEdges += 1;
  }

  return {
    verts,
    faces,
    degenerate,
    sliversLt5deg: slivers,
    spikeEdges,
    foldEdges,
    medianEdgeMm: med * 1000,
    minAngleDeg: Number.isFinite(minA) ? minA : 0,
  };
}

export function qualityFails(q: MeshQuality, t: QualityThresholds = DEFAULT_QUALITY): string[] {
  const fails: string[] = [];
  if (q.degenerate > t.degenerate) fails.push(`degenerate ${q.degenerate}`);
  const sFrac = q.faces ? q.sliversLt5deg / q.faces : 0;
  if (sFrac > t.sliverFrac) fails.push(`slivers ${(sFrac * 100).toFixed(1)}%`);
  const nEdges = Math.max(1, q.faces * 3);
  // spikeEdges is unique undirected; compare to ~unique edge count ≈ faces*3/2
  const eEst = Math.max(1, (q.faces * 3) / 2);
  if (q.spikeEdges / eEst > t.spikeFrac) fails.push(`spikes ${q.spikeEdges}`);
  if (q.foldEdges > t.foldEdges) fails.push(`folds ${q.foldEdges}`);
  void nEdges;
  return fails;
}

export type SourceAlignment = {
  meanMm: number | null;
  hausdorffMm: number | null;
};

/**
 * Corresponding-vertex residual after Kabsch similarity to the
 * stature-scaled official mesh (before the bone field). The allowance
 * covers cited Charles length / McArdle volume morphs (biceps ~12 mm
 * mean / 25 mm max, pectoralis max ~30 mm), not crumpling. Do not use
 * these numbers with the unmatched 48-sample cloud diagnostic still
 * stored as mean_to_source_mm on older sidecar rows.
 */
export const SOURCE_ALIGN = { meanMm: 15, hausdorffMm: 35 };

export function sourceAlignFails(row: SourceAlignment, t = SOURCE_ALIGN): string[] {
  const fails: string[] = [];
  if (row.meanMm == null || row.hausdorffMm == null) fails.push("missing source alignment");
  else {
    if (row.meanMm > t.meanMm) fails.push(`mean ${row.meanMm.toFixed(2)} mm`);
    if (row.hausdorffMm > t.hausdorffMm) fails.push(`hausdorff ${row.hausdorffMm.toFixed(2)} mm`);
  }
  return fails;
}


export type EdgeLengthDelta = {
  edges: number;
  meanAbsMm: number;
  p99AbsMm: number;
  meanRel: number;
  p99Rel: number;
};

/** Corresponding-edge length change between two embeddings of the same mesh.
 *  A rigid (or low-frequency) offset should leave this small; a per-vertex
 *  clamp that smears inscriptions will not. */
export function edgeLengthDelta(
  src: ArrayLike<number>,
  seat: ArrayLike<number>,
  v0: number,
  indices: ArrayLike<number>,
  i0: number,
  indexCount: number,
): EdgeLengthDelta {
  const faces = indexCount / 3;
  const seen = new Set<string>();
  const abs: number[] = [];
  const rel: number[] = [];
  const len = (pos: ArrayLike<number>, i: number, j: number) => {
    const a = (v0 + i) * 3, b = (v0 + j) * 3;
    return Math.hypot(pos[a]! - pos[b]!, pos[a + 1]! - pos[b + 1]!, pos[a + 2]! - pos[b + 2]!);
  };
  const add = (i: number, j: number) => {
    const key = i < j ? `${i}_${j}` : `${j}_${i}`;
    if (seen.has(key)) return;
    seen.add(key);
    const L0 = len(src, i, j);
    const L1 = len(seat, i, j);
    const d = Math.abs(L1 - L0);
    abs.push(d);
    rel.push(L0 > 1e-8 ? d / L0 : 0);
  };
  for (let t = 0; t < faces; t++) {
    const ia = indices[i0 + t * 3] as number;
    const ib = indices[i0 + t * 3 + 1] as number;
    const ic = indices[i0 + t * 3 + 2] as number;
    add(ia, ib);
    add(ib, ic);
    add(ic, ia);
  }
  abs.sort((a, b) => a - b);
  rel.sort((a, b) => a - b);
  const mean = (arr: number[]) => (arr.length ? arr.reduce((s, x) => s + x, 0) / arr.length : 0);
  const p99 = (arr: number[]) => (arr.length ? arr[Math.min(arr.length - 1, Math.floor(0.99 * arr.length))]! : 0);
  return {
    edges: abs.length,
    meanAbsMm: mean(abs) * 1000,
    p99AbsMm: p99(abs) * 1000,
    meanRel: mean(rel),
    p99Rel: p99(rel),
  };
}
