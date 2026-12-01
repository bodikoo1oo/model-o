/**
 * Display-only surface refinement of one official muscle mesh: Loop
 * subdivision (Loop 1987) followed by Taubin lambda|mu smoothing (Taubin
 * 1995). It renders the same closed surface finer; no tissue is added.
 *
 * The official BP3D gluteus maximus is coarse (1198 welded vertices,
 * mean edge 7 mm), so the seated lower / medial border read as faceted.
 * Attachment vertices are held: `hold` is 0 on bone (kept where they are,
 * new edge points between held vertices stay on the straight edge) and
 * 1 away from it; refinement moves blend by that weight.
 *
 * Input vertices may be duplicated at seams (split normals); they are
 * welded by position first, so the output is one smooth shell.
 */
export type RefinedSurface = {
  positions: Float32Array; indices: Uint32Array; hold: Float32Array;
  /** welded official volume and after subdivision + smoothing (m^3) */
  volume: { official: number; refined: number };
};

const WELD_M = 1e-6;

function weld(pos: ArrayLike<number>, idx: ArrayLike<number>, hold: ArrayLike<number> | null) {
  const n = pos.length / 3;
  const map = new Map<string, number>();
  const rep = new Int32Array(n);
  const P: number[] = [], H: number[] = [];
  for (let i = 0; i < n; i++) {
    const k = `${Math.round(pos[i * 3]! / WELD_M)},${Math.round(pos[i * 3 + 1]! / WELD_M)},${Math.round(pos[i * 3 + 2]! / WELD_M)}`;
    let r = map.get(k);
    if (r == null) {
      r = map.size; map.set(k, r);
      P.push(pos[i * 3]!, pos[i * 3 + 1]!, pos[i * 3 + 2]!);
      H.push(hold ? hold[i]! : 1);
    } else if (hold) H[r] = Math.min(H[r]!, hold[i]!);
    rep[i] = r;
  }
  const T: number[] = [];
  for (let t = 0; t < idx.length; t += 3) {
    const a = rep[idx[t]!]!, b = rep[idx[t + 1]!]!, c = rep[idx[t + 2]!]!;
    if (a === b || b === c || a === c) continue;
    T.push(a, b, c);
  }
  return { P: Float64Array.from(P), H: Float64Array.from(H), T: Uint32Array.from(T) };
}

const ekey = (a: number, b: number) => (a < b ? a * 4294967296 + b : b * 4294967296 + a);

function loop(P: Float64Array, H: Float64Array, T: Uint32Array) {
  const n = P.length / 3;
  // edges -> opposite vertices
  const opp = new Map<number, number[]>();
  const nbr: Set<number>[] = Array.from({ length: n }, () => new Set<number>());
  for (let t = 0; t < T.length; t += 3) {
    for (let e = 0; e < 3; e++) {
      const a = T[t + e]!, b = T[t + ((e + 1) % 3)]!, c = T[t + ((e + 2) % 3)]!;
      const k = ekey(a, b);
      let l = opp.get(k);
      if (!l) opp.set(k, (l = []));
      l.push(c);
      nbr[a]!.add(b); nbr[b]!.add(a);
    }
  }
  const boundary = new Uint8Array(n);
  for (const [k, l] of opp) if (l.length !== 2) { boundary[Math.floor(k / 4294967296)] = 1; boundary[k % 4294967296] = 1; }
  const out: number[] = new Array(n * 3);
  const outH: number[] = new Array(n);
  // even (original) vertices
  for (let v = 0; v < n; v++) {
    const N = [...nbr[v]!];
    const k = N.length;
    let sx = 0, sy = 0, sz = 0;
    for (const u of N) { sx += P[u * 3]!; sy += P[u * 3 + 1]!; sz += P[u * 3 + 2]!; }
    let x: number, y: number, z: number;
    if (boundary[v] || k < 3) { x = P[v * 3]!; y = P[v * 3 + 1]!; z = P[v * 3 + 2]!; }
    else {
      const c = 3 / 8 + Math.cos((2 * Math.PI) / k) / 4;
      const beta = (5 / 8 - c * c) / k;
      x = (1 - k * beta) * P[v * 3]! + beta * sx;
      y = (1 - k * beta) * P[v * 3 + 1]! + beta * sy;
      z = (1 - k * beta) * P[v * 3 + 2]! + beta * sz;
    }
    const w = H[v]!;
    out[v * 3] = P[v * 3]! + (x - P[v * 3]!) * w;
    out[v * 3 + 1] = P[v * 3 + 1]! + (y - P[v * 3 + 1]!) * w;
    out[v * 3 + 2] = P[v * 3 + 2]! + (z - P[v * 3 + 2]!) * w;
    outH[v] = w;
  }
  // odd (edge) vertices
  const mid = new Map<number, number>();
  for (const [k, l] of opp) {
    const a = Math.floor(k / 4294967296), b = k % 4294967296;
    const id = out.length / 3;
    mid.set(k, id);
    const lin = [0, 1, 2].map((j) => (P[a * 3 + j]! + P[b * 3 + j]!) / 2);
    let q = lin;
    if (l.length === 2) {
      const c = l[0]!, d = l[1]!;
      q = [0, 1, 2].map((j) => (3 / 8) * (P[a * 3 + j]! + P[b * 3 + j]!) + (1 / 8) * (P[c * 3 + j]! + P[d * 3 + j]!));
    }
    const w = Math.min(H[a]!, H[b]!);
    for (let j = 0; j < 3; j++) out.push(lin[j]! + (q[j]! - lin[j]!) * w);
    outH.push(w);
  }
  const NT: number[] = [];
  for (let t = 0; t < T.length; t += 3) {
    const a = T[t]!, b = T[t + 1]!, c = T[t + 2]!;
    const ab = mid.get(ekey(a, b))!, bc = mid.get(ekey(b, c))!, ca = mid.get(ekey(c, a))!;
    NT.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
  }
  return { P: Float64Array.from(out), H: Float64Array.from(outH), T: Uint32Array.from(NT) };
}

function taubin(P: Float64Array, H: Float64Array, T: Uint32Array, iters: number, lambda = 0.5, mu = -0.53) {
  const n = P.length / 3;
  const nb: Set<number>[] = Array.from({ length: n }, () => new Set<number>());
  for (let t = 0; t < T.length; t += 3) {
    for (let e = 0; e < 3; e++) { const a = T[t + e]!, b = T[t + ((e + 1) % 3)]!; nb[a]!.add(b); nb[b]!.add(a); }
  }
  const lists = nb.map((s) => [...s]);
  const tmp = new Float64Array(P.length);
  for (let it = 0; it < iters * 2; it++) {
    const f = it % 2 === 0 ? lambda : mu;
    for (let v = 0; v < n; v++) {
      const L = lists[v]!;
      if (!L.length || H[v]! <= 0) { tmp[v * 3] = P[v * 3]!; tmp[v * 3 + 1] = P[v * 3 + 1]!; tmp[v * 3 + 2] = P[v * 3 + 2]!; continue; }
      let sx = 0, sy = 0, sz = 0;
      for (const u of L) { sx += P[u * 3]!; sy += P[u * 3 + 1]!; sz += P[u * 3 + 2]!; }
      const k = L.length, w = f * H[v]!;
      tmp[v * 3] = P[v * 3]! + w * (sx / k - P[v * 3]!);
      tmp[v * 3 + 1] = P[v * 3 + 1]! + w * (sy / k - P[v * 3 + 1]!);
      tmp[v * 3 + 2] = P[v * 3 + 2]! + w * (sz / k - P[v * 3 + 2]!);
    }
    P.set(tmp);
  }
}

/** Signed volume of a closed triangle mesh (m^3). */
export function meshVolume(P: ArrayLike<number>, T: ArrayLike<number>): number {
  let v = 0;
  for (let t = 0; t < T.length; t += 3) {
    const a = T[t]! * 3, b = T[t + 1]! * 3, c = T[t + 2]! * 3;
    v += P[a]! * (P[b + 1]! * P[c + 2]! - P[b + 2]! * P[c + 1]!)
      - P[a + 1]! * (P[b]! * P[c + 2]! - P[b + 2]! * P[c]!)
      + P[a + 2]! * (P[b]! * P[c + 1]! - P[b + 1]! * P[c]!);
  }
  return v / 6;
}

export const REFINE_LEVELS = 2;
export const TAUBIN_ITERS = 6;

export function refineMuscleSurface(
  positions: ArrayLike<number>,
  indices: ArrayLike<number>,
  hold: ArrayLike<number> | null,
  levels = REFINE_LEVELS,
  iters = TAUBIN_ITERS,
): RefinedSurface {
  let { P, H, T } = weld(positions, indices, hold);
  const v0 = meshVolume(P, T);
  for (let l = 0; l < levels; l++) ({ P, H, T } = loop(P, H, T));
  taubin(P, H, T, iters);
  // Loop is approximating: a coarse shell loses ~1-1.6 % volume (reported, not rescaled).
  const v1 = meshVolume(P, T);
  return { positions: Float32Array.from(P), indices: T, hold: Float32Array.from(H), volume: { official: v0, refined: v1 } };
}
