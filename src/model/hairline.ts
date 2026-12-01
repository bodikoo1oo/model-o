/**
 * Front hairline of the MakeHuman CC0 ponytail01 cap, lowered at display
 * time. The fitted cap's dense hair started ≈ 1.600 m at the midline, an arc
 * of ≈ 73 mm up the forehead from the brow ridge (skin y ≈ 1.535 m), with a
 * soft alpha fringe only ≈ 8 mm tall, so the front read as a high, ragged,
 * bald edge (shots int3-body-face, int3-body-h34). Target (display, not a
 * measurement): dense hair ≈ 50–55 mm of forehead arc above the brow ridge
 * with a soft widow's peak, the temples on the cap's own lateral edge
 * (result 52 mm; the thinning fringe from 38 mm).
 *
 * Only front cap vertices move (z weight 30→70 mm forward of the head
 * axis), sliding down the scalp (−y projected on the skin tangent plane) by
 * a drop that is full at the cap's lowest row and zero 55 mm above it; the
 * lowest 12 mm are stretched a little more. Each moved vertex keeps its
 * height over the skin (offset along the nearest skin normal, at least
 * HAIRLINE_MIN_OFFSET_M), so the cap never dips into the scalp. The visible
 * edge is then one smooth contour with the card ends packed onto it and a
 * strand-broken alpha fade over HAIRLINE_SOFT_M (see "contour" below). No
 * strands, texels or alpha values are invented.
 */
import * as THREE from "three";
import type { MakeHumanSkinData } from "./mh-skin.ts";

/** Midline drop of the cap front (m). */
export const HAIRLINE_DROP_M = 0.02;
/** Extra drop at the midline: a soft widow's peak (m). */
export const HAIRLINE_PEAK_M = 0.003;
/** Extra stretch of the lowest fringe rows (m). */
export const HAIRLINE_FRINGE_STRETCH_M = 0.005;
export const HAIRLINE_FRINGE_BAND_M = 0.012;
/** Above this height over the cap's lowest row the cap is untouched (m). */
export const HAIRLINE_REACH_M = 0.055;
/** Least height of a moved cap vertex over the skin (m). */
export const HAIRLINE_MIN_OFFSET_M = 0.0015;

const ss = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Drop at lateral offset |x| (m): even over the forehead (the cap keeps its
 *  own arched outline), 0 at the temples. */
export function hairlineDrop(x: number): number {
  const ax = Math.abs(x);
  return HAIRLINE_DROP_M * (1 - ss(0.045, 0.066, ax)) + HAIRLINE_PEAK_M * (1 - ss(0, 0.014, ax));
}

/** Lowest front cap row per 4 mm x bin, lightly smoothed. */
export function capFrontEdge(hair: ArrayLike<number>): (x: number) => number {
  const BIN = 0.004, N = 41, X0 = -0.082;
  const lo = new Array<number>(N).fill(Infinity);
  for (let i = 0; i < hair.length; i += 3) {
    if (hair[i + 2] < 0.04 || hair[i + 1] < 1.48) continue;
    const b = Math.round((hair[i] - X0) / BIN);
    if (b >= 0 && b < N) lo[b] = Math.min(lo[b], hair[i + 1]);
  }
  const filled = lo.map((v, b) => {
    if (Number.isFinite(v)) return v;
    for (let d = 1; d < N; d++) {
      const l = lo[b - d], r = lo[b + d];
      if (Number.isFinite(l) || Number.isFinite(r)) return Math.min(l ?? Infinity, r ?? Infinity);
    }
    return 1.6;
  });
  const sm = filled.map((v, b) => (filled[Math.max(0, b - 1)] + 2 * v + filled[Math.min(N - 1, b + 1)]) / 4);
  return (x: number) => {
    const f = Math.min(N - 1, Math.max(0, (x - X0) / BIN));
    const b = Math.floor(f), t = f - b;
    return sm[b] * (1 - t) + sm[Math.min(N - 1, b + 1)] * t;
  };
}

/** Per-vertex downward shift (m) for a cap vertex. */
export function hairlineShift(x: number, y: number, z: number, edge: (x: number) => number): number {
  const front = ss(0.03, 0.07, z);
  if (front <= 0) return 0;
  const h = Math.max(0, y - edge(x));
  const drop = hairlineDrop(x) * (1 - ss(HAIRLINE_FRINGE_BAND_M, HAIRLINE_REACH_M, h));
  const stretch = HAIRLINE_FRINGE_STRETCH_M * Math.max(0, 1 - h / HAIRLINE_FRINGE_BAND_M) * (hairlineDrop(x) / (HAIRLINE_DROP_M + HAIRLINE_PEAK_M));
  return front * (drop + stretch);
}

/** Nearest head-skin vertex lookup (rest frame) for offset keeping. */
function headSkinNearest(skin: MakeHumanSkinData) {
  const S = skin.positions, CELL = 0.015, grid = new Map<string, number[]>();
  const key = (x: number, y: number, z: number) => `${Math.floor(x / CELL)},${Math.floor(y / CELL)},${Math.floor(z / CELL)}`;
  for (let v = 0; v < S.length / 3; v++) {
    if (S[v * 3 + 1] < 1.45) continue;
    const k = key(S[v * 3], S[v * 3 + 1], S[v * 3 + 2]);
    (grid.get(k) ?? grid.set(k, []).get(k)!).push(v);
  }
  /** Signed offset along the nearest skin vertex normal, and that normal. */
  return (x: number, y: number, z: number): { o: number; n: [number, number, number] } | null => {
    const cx = Math.floor(x / CELL), cy = Math.floor(y / CELL), cz = Math.floor(z / CELL);
    let best = -1, bd = Infinity;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) {
      for (const v of grid.get(`${cx + a},${cy + b},${cz + c}`) ?? []) {
        const d = (S[v * 3] - x) ** 2 + (S[v * 3 + 1] - y) ** 2 + (S[v * 3 + 2] - z) ** 2;
        if (d < bd) { bd = d; best = v; }
      }
    }
    if (best < 0) return null;
    const N = skin.normals, n: [number, number, number] = [N[best * 3], N[best * 3 + 1], N[best * 3 + 2]];
    return { o: (x - S[best * 3]) * n[0] + (y - S[best * 3 + 1]) * n[1] + (z - S[best * 3 + 2]) * n[2], n };
  };
}

/** Lowered copy of the hair proxy rest positions. Each moved vertex keeps
 *  its own height over the skin (offset along the nearest skin normal). */
export function lowerHairFront(hair: Float32Array, skin: MakeHumanSkinData): Float32Array {
  const out = new Float32Array(hair);
  const edge = capFrontEdge(hair);
  const near = headSkinNearest(skin);
  for (let i = 0; i < hair.length; i += 3) {
    const x = hair[i], y = hair[i + 1], z = hair[i + 2];
    const d = hairlineShift(x, y, z, edge);
    if (d <= 0) {
      // Unmoved cap vertex: only lifted where it sits within
      // HAIRLINE_MIN_OFFSET_M of the scalp (skin showed through at the crown).
      const q = near(x, y, z);
      if (q && q.o > -0.004 && q.o < HAIRLINE_MIN_OFFSET_M) {
        const f = HAIRLINE_MIN_OFFSET_M - q.o;
        out[i] = x + f * q.n[0]; out[i + 1] = y + f * q.n[1]; out[i + 2] = z + f * q.n[2];
      }
      continue;
    }
    // Slide down the scalp: −ŷ projected on the local skin tangent plane,
    // in a few steps (near the crown that projection is short, so the cap
    // there barely moves and never folds).
    let nx = x, ny = y, nz = z;
    const o0 = Math.max(near(x, y, z)?.o ?? 0, HAIRLINE_MIN_OFFSET_M);
    const STEPS = 4;
    for (let st = 0; st < STEPS; st++) {
      const q = near(nx, ny, nz);
      if (!q) { ny -= d / STEPS; continue; }
      const [a, b, c] = q.n;
      // −ŷ − (−ŷ·n) n
      const tx = b * a, ty = -1 + b * b, tz = b * c;
      nx += (d / STEPS) * tx; ny += (d / STEPS) * ty; nz += (d / STEPS) * tz;
    }
    // Keep the cap's own height over the skin, at least HAIRLINE_MIN_OFFSET_M
    // (the skin texture overlay is drawn with a depth offset).
    for (let it = 0; it < 3; it++) {
      const q = near(nx, ny, nz);
      if (!q) break;
      const fix = o0 - q.o;
      if (Math.abs(fix) < 1e-5) break;
      nx += fix * q.n[0]; ny += fix * q.n[1]; nz += fix * q.n[2];
    }
    out[i] = nx; out[i + 1] = ny; out[i + 2] = nz;
  }
  return out;
}

/* ------------------------------------------------------------------ contour
 * The ponytail01 cap is built from overlapping hair cards, each with its own
 * front end, so after lowering the visible edge was the zigzag of card ends
 * and triangle segments (r4after-body-h34 / -face). The visible hairline is
 * instead one smooth contour C on the scalp: elevation φ_c(θ) about the head
 * centre, θ the azimuth (0 at the midline) over ±HAIRLINE_THETA_MAX, sampled
 * at HAIRLINE_CONTOUR_N nodes. C is the lower envelope of the (lowered) front
 * hair, made symmetric, smoothed (HAIRLINE_SMOOTH_PASSES × [¼ ½ ¼]) and set
 * HAIRLINE_CONTOUR_DROP_M lower; it runs from the forehead through the
 * temples, down in front of the ear, over its top and down behind it to
 * ±120° (r6; was ±80°, which left the raw card step above the ear). On the
 * sides (past HAIRLINE_SIDE_FROM) the envelope is the cards' common edge
 * (medians drop lone sideburn tips and gaps) and is smoothed harder; max
 * kink 10.9°, tested ≤ 25° over the whole loop; past 35° it is one rounded arc (int-head: the corner at the temple read as a helmet step). Per azimuth a
 * monotone remap packs the card ends between C's raw lower and a smoothed
 * upper envelope into [C, C + HAIRLINE_PACK_M] (within HAIRLINE_SNAP_MAX_M),
 * the rows above follow over HAIRLINE_SNAP_FALLOFF_M, so no card outline sits
 * inside the fade; every vertex keeps ≥ HAIRLINE_MIN_OFFSET_M over
 * the skin. Per fragment the hair alpha is multiplied by a fade from 0 on C to
 * 1 at HAIRLINE_SOFT_M above it, broken up by the official texture's own
 * strand pattern (its luminance, p10–p90 over the front cap), so strands end
 * at different heights. Nothing is added: same texture, same cards.
 */
export const HAIRLINE_THETA_MAX = (120 * Math.PI) / 180;
export const HAIRLINE_CONTOUR_N = 73;
export const HAIRLINE_SMOOTH_PASSES = 10;
/** Extra smoothing past this azimuth (rad), weighted in over 20°. */
export const HAIRLINE_SIDE_FROM = (35 * Math.PI) / 180;
export const HAIRLINE_SIDE_PASSES = 30;
/** Sideburn dip in front of the ear: centre azimuth, width (rad), and its
 *  largest depth (rad of elevation); the actual depth is the gap down to the
 *  sideburn cards' common edge there. */
export const HAIRLINE_SIDEBURN_THETA = (78 * Math.PI) / 180;
export const HAIRLINE_SIDEBURN_SIGMA = (20 * Math.PI) / 180;
export const HAIRLINE_SIDEBURN_MAX = (5 * Math.PI) / 180;
export const HAIRLINE_CONTOUR_DROP_M = 0.002;
export const HAIRLINE_SNAP_MAX_M = 0.025;
export const HAIRLINE_SNAP_FALLOFF_M = 0.05;
/** Card ends are packed into this height just above C (m). */
export const HAIRLINE_PACK_M = 0.002;
/** Fade height above C (m). */
export const HAIRLINE_SOFT_M = 0.022;
/** Linear luminance of the official ponytail01 diffuse over the front cap: p10, p90. */
export const HAIR_STRAND_LUM = [0.019, 0.084] as const;
/** Share of the fade band over which strands end at different heights: the
 *  dark gaps (low texture luminance) start up to this far into the band, the
 *  lit strands at C; alpha then eases out to 1 at HAIRLINE_SOFT_M. */
export const HAIR_STRAND_BREAK = 0.4;
/** Uneven hairline: the line moves by up to ± this (m) along the scalp. */
export const HAIRLINE_IRREG_M = 0.0035;
/** Where the coarse sample is read in the official ponytail01 diffuse:
 *  u = U0 + θ·dU (θ in rad, so u stays in 0.07–0.37 over ±120°), v (three's
 *  flipped v; image row 40 % from the top), all inside the opaque cap wing. */
export const HAIRLINE_IRREG_UV = [0.22, 0.14 / 2.1, 0.6] as const;
/** Mip level of that sample (64 px for the 1024 px texture): a ~4 cm wave. */
export const HAIRLINE_IRREG_LOD = 4;
/** Linear luminance p10 / p90 along that row at that mip. */
export const HAIRLINE_IRREG_LUM = [0.036, 0.0822] as const;

export type HairlineContour = {
  centre: [number, number, number];
  /** φ_c at θ_k = −θmax + k·2θmax/(N−1) (rad). */
  phi: Float32Array;
  thetaMax: number;
  /** Lower envelope of the hair per node (symmetric, base smoothing only):
   *  where the card ends actually are; on the sides C may run above it. */
  env?: Float32Array;
};

/** Head centre for the scalp angles: skin bbox above y 1.50 m (x, z), y 1.56 m. */
export function headCentre(skin: MakeHumanSkinData): [number, number, number] {
  const S = skin.positions;
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let v = 0; v < S.length / 3; v++) {
    if (S[v * 3 + 1] <= 1.5) continue;
    x0 = Math.min(x0, S[v * 3]); x1 = Math.max(x1, S[v * 3]);
    z0 = Math.min(z0, S[v * 3 + 2]); z1 = Math.max(z1, S[v * 3 + 2]);
  }
  return [(x0 + x1) / 2, 1.56, (z0 + z1) / 2];
}

/** (θ, φ, r) of a rest point about the head centre. */
export function scalpAngles(c: readonly number[], x: number, y: number, z: number): [number, number, number] {
  const dx = x - c[0], dy = y - c[1], dz = z - c[2];
  const h = Math.hypot(dx, dz);
  return [Math.atan2(dx, dz), Math.atan2(dy, h), Math.hypot(dx, dy, dz)];
}

/** φ_c(θ), linear between nodes (as the shader does). */
export function contourPhi(c: HairlineContour, theta: number): number {
  const N = c.phi.length;
  const f = Math.min(N - 1, Math.max(0, ((theta + c.thetaMax) / (2 * c.thetaMax)) * (N - 1)));
  const k = Math.min(N - 2, Math.floor(f)), t = f - k;
  return c.phi[k] * (1 - t) + c.phi[k + 1] * t;
}

export function hairlineContour(hair: ArrayLike<number>, skin: MakeHumanSkinData): HairlineContour {
  const centre = headCentre(skin);
  const N = HAIRLINE_CONTOUR_N, TH = HAIRLINE_THETA_MAX, D = (2 * TH) / (N - 1);
  // Lower envelope per node: over ±1 node (forehead, as accepted in dc19926)
  // and over the node's own bin only (sides).
  const envWide = new Array<number>(N).fill(Infinity);
  const envOwn = new Array<number>(N).fill(Infinity);
  let rSum = 0, rN = 0;
  for (let i = 0; i < hair.length; i += 3) {
    const [th, ph, r] = scalpAngles(centre, hair[i], hair[i + 1], hair[i + 2]);
    if (Math.abs(th) > TH + D || r > 0.13) continue;
    const k0 = (th + TH) / D;
    for (let k = Math.floor(k0 - 1); k <= Math.ceil(k0 + 1); k++) if (k >= 0 && k < N && ph < envWide[k]) envWide[k] = ph;
    const ko = Math.round(k0);
    if (ko >= 0 && ko < N && ph < envOwn[ko]) envOwn[ko] = ph;
    rSum += r; rN++;
  }
  const fill = (a: number[]) => { for (let k = 0; k < N; k++) if (!Number.isFinite(a[k])) a[k] = a[N - 1 - k]; };
  fill(envWide); fill(envOwn);
  const wSide = (k: number) => ss(HAIRLINE_SIDE_FROM, HAIRLINE_SIDE_FROM + 0.35, Math.abs(-TH + k * D));
  // Sides: a median of 3, applied twice, drops single cards that hang lower
  // (sideburn tips) or gaps between cards, so the line runs along the cards'
  // common edge: in front of the ear, over it, behind it.
  const med = (a: number[], h: number) => a.map((_, k) => {
    const w: number[] = [];
    for (let j = k - h; j <= k + h; j++) w.push(a[Math.min(N - 1, Math.max(0, j))]);
    w.sort((x, y) => x - y);
    return w[h];
  });
  const side = med(med(envOwn, 1), 1);
  const env = envWide.map((v, k) => v + wSide(k) * (side[k] - v));
  let e = env.map((v, k) => (v + env[N - 1 - k]) / 2);
  for (let p = 0; p < HAIRLINE_SMOOTH_PASSES; p++) e = e.map((v, k) => (e[Math.max(0, k - 1)] + 2 * v + e[Math.min(N - 1, k + 1)]) / 4);
  const envOut = Float32Array.from(e);
  // Extra smoothing over the temple → ear → nape stretch; ends extrapolate.
  const at = (a: number[], k: number) => (k < 0 ? 2 * a[0] - a[-k] : k >= N ? 2 * a[N - 1] - a[2 * (N - 1) - k] : a[k]);
  for (let p = 0; p < HAIRLINE_SIDE_PASSES; p++) e = e.map((v, k) => v + wSide(k) * ((at(e, k - 1) + 2 * v + at(e, k + 1)) / 4 - v));
  // Sideburn: the rounded arc ran above the sideburn cards and left the
  // temple in front of the ear bare. Where those cards reach lower, the line
  // dips down to them (a smooth bump, HAIRLINE_SIDEBURN_SIGMA wide) — only as
  // far as the cards go, never below them.
  {
    const k0 = Math.round((TH - HAIRLINE_SIDEBURN_THETA) / D), k1 = N - 1 - k0;
    const dip = Math.max(0, Math.min(HAIRLINE_SIDEBURN_MAX, e[k0] - (side[k0] + side[k1]) / 2));
    e = e.map((v, k) => {
      const th = Math.abs(-TH + k * D);
      return v - dip * Math.exp(-(((th - HAIRLINE_SIDEBURN_THETA) / HAIRLINE_SIDEBURN_SIGMA) ** 2));
    });
  }
  const r = rN ? rSum / rN : 0.1;
  return { centre, phi: Float32Array.from(e, (v) => v - HAIRLINE_CONTOUR_DROP_M / r), thetaMax: TH, env: envOut };
}

/** Largest turning angle (deg) between adjacent contour segments, measured in
 *  the scalp tangent plane (u = r cos φ · θ, v = r · φ, r = 0.1 m). */
export function contourKinkDeg(c: HairlineContour, r = 0.1): number {
  const N = c.phi.length, D = (2 * c.thetaMax) / (N - 1);
  const pts = Array.from(c.phi, (ph, k) => [r * Math.cos(ph) * (-c.thetaMax + k * D), r * ph]);
  let worst = 0;
  for (let k = 1; k < N - 1; k++) {
    const a1 = Math.atan2(pts[k][1] - pts[k - 1][1], pts[k][0] - pts[k - 1][0]);
    const a2 = Math.atan2(pts[k + 1][1] - pts[k][1], pts[k + 1][0] - pts[k][0]);
    let d = Math.abs(a2 - a1);
    if (d > Math.PI) d = 2 * Math.PI - d;
    worst = Math.max(worst, (d * 180) / Math.PI);
  }
  return worst;
}

/** Welded connected components (hair cards) of an indexed mesh. */
export function hairCards(pos: ArrayLike<number>, index: ArrayLike<number>): Int32Array {
  const n = pos.length / 3, key = new Map<string, number>(), parent = new Int32Array(n);
  for (let v = 0; v < n; v++) parent[v] = v;
  const find = (v: number): number => { while (parent[v] !== v) { parent[v] = parent[parent[v]]; v = parent[v]; } return v; };
  const join = (a: number, b: number) => { a = find(a); b = find(b); if (a !== b) parent[a] = b; };
  for (let v = 0; v < n; v++) {
    const k = `${Math.round(pos[v * 3] * 1e5)},${Math.round(pos[v * 3 + 1] * 1e5)},${Math.round(pos[v * 3 + 2] * 1e5)}`;
    const w = key.get(k);
    if (w === undefined) key.set(k, v); else join(v, w);
  }
  for (let t = 0; t < index.length; t += 3) { join(index[t], index[t + 1]); join(index[t], index[t + 2]); }
  const out = new Int32Array(n);
  for (let v = 0; v < n; v++) out[v] = find(v);
  return out;
}

/** Bring the front ends of the hair cards onto the contour with one smooth,
 *  monotone remap of the scalp elevation per azimuth (no per-card shear, so
 *  nothing folds): ends between the lower envelope E(θ) and the smoothed
 *  upper envelope U(θ) of nearby card ends are packed into
 *  [C, C + HAIRLINE_PACK_M]; above U the hair is stretched back to its own
 *  place over HAIRLINE_SNAP_FALLOFF_M; below E it shifts down with C. */
export function snapCardsToContour(
  hair: Float32Array,
  index: ArrayLike<number>,
  skin: MakeHumanSkinData,
  c: HairlineContour,
): Float32Array {
  const out = new Float32Array(hair);
  const card = hairCards(hair, index);
  const N = c.phi.length, TH = c.thetaMax, D = (2 * TH) / (N - 1);
  const n = hair.length / 3;
  const ang = new Float32Array(n * 3);
  for (let v = 0; v < n; v++) ang.set(scalpAngles(c.centre, hair[v * 3], hair[v * 3 + 1], hair[v * 3 + 2]), v * 3);
  const R0 = 0.1;
  const E = c.env ? Float32Array.from(c.env) : Float32Array.from(c.phi, (p) => p + HAIRLINE_CONTOUR_DROP_M / R0);
  // Card ends per node.
  const bottoms = new Map<number, Float32Array>();
  for (let v = 0; v < n; v++) {
    const th = ang[v * 3];
    if (Math.abs(th) > TH + D || ang[v * 3 + 2] > 0.13) continue;
    let bb = bottoms.get(card[v]);
    if (!bb) { bb = new Float32Array(N).fill(Infinity); bottoms.set(card[v], bb); }
    const k = Math.round(Math.min(N - 1, Math.max(0, (th + TH) / D)));
    if (ang[v * 3 + 1] < bb[k]) bb[k] = ang[v * 3 + 1];
  }
  const Uraw = Float32Array.from(E);
  for (const bb of bottoms.values()) {
    for (let k = 0; k < N; k++) {
      const g = R0 * (bb[k] - E[k]);
      if (g > 0 && g <= HAIRLINE_SNAP_MAX_M && bb[k] > Uraw[k]) Uraw[k] = bb[k];
    }
  }
  let U = Array.from(Uraw, (v, k) => Math.max(v, Uraw[N - 1 - k]));
  const Usym = U.slice();
  // Upper envelope: smooth, but never below a nearby card end.
  for (let round = 0; round < 4; round++) {
    for (let p = 0; p < HAIRLINE_SMOOTH_PASSES; p++) U = U.map((v, k) => (U[Math.max(0, k - 1)] + 2 * v + U[Math.min(N - 1, k + 1)]) / 4);
    U = U.map((v, k) => Math.max(v, Usym[k]));
  }
  const lerpNode = (arr: ArrayLike<number>, th: number) => {
    const f = Math.min(N - 1, Math.max(0, (th + TH) / D));
    const k = Math.min(N - 2, Math.floor(f)), t = f - k;
    return arr[k] * (1 - t) + arr[k + 1] * t;
  };
  const near = headSkinNearest(skin);
  for (let v = 0; v < n; v++) {
    const [th, ph, r] = [ang[v * 3], ang[v * 3 + 1], ang[v * 3 + 2]];
    if (Math.abs(th) > TH || r > 0.13) continue;
    const side = 1 - ss(TH - 0.1, TH, Math.abs(th));
    const e = lerpNode(E, th), cc = contourPhi(c, th);
    const u = Math.max(lerpNode(U, th), e + 0.001 / R0);
    const top = u + HAIRLINE_SNAP_FALLOFF_M / R0;
    if (ph >= top) continue;
    const pack = HAIRLINE_PACK_M / R0;
    let ph2: number;
    if (ph < e) ph2 = ph - (e - cc);
    else if (ph < u) ph2 = cc + ((ph - e) / (u - e)) * pack;
    else ph2 = cc + pack + ((ph - u) / (top - u)) * (top - cc - pack);
    ph2 = ph + side * (ph2 - ph);
    if (Math.abs(ph2 - ph) < 1e-7) continue;
    const o0 = Math.max(near(hair[v * 3], hair[v * 3 + 1], hair[v * 3 + 2])?.o ?? 0, HAIRLINE_MIN_OFFSET_M);
    let x = c.centre[0] + r * Math.cos(ph2) * Math.sin(th);
    let y = c.centre[1] + r * Math.sin(ph2);
    let z = c.centre[2] + r * Math.cos(ph2) * Math.cos(th);
    for (let it = 0; it < 3; it++) {
      const q = near(x, y, z);
      if (!q) break;
      const fix = o0 - q.o;
      if (Math.abs(fix) < 1e-5) break;
      x += fix * q.n[0]; y += fix * q.n[1]; z += fix * q.n[2];
    }
    out[v * 3] = x; out[v * 3 + 1] = y; out[v * 3 + 2] = z;
  }
  return out;
}

/** Hair alpha × the contour fade, broken up by the strand pattern; per
 *  fragment on the rest-frame position, so no triangle outlines. */
export function patchHairlineFade(mat: THREE.Material, c: HairlineContour): void {
  const N = c.phi.length;
  const prev = mat.onBeforeCompile;
  const uniforms = {
    uHairPhi: { value: Array.from(c.phi) },
    uHairCentre: { value: c.centre },
  };
  const f = (v: number) => v.toFixed(5);
  mat.onBeforeCompile = (shader, renderer) => {
    prev?.call(mat, shader, renderer);
    shader.uniforms.uHairPhi = uniforms.uHairPhi;
    shader.uniforms.uHairCentre = uniforms.uHairCentre;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vHairRest;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvHairRest = position;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vHairRest;\nuniform float uHairPhi[${N}];\nuniform vec3 uHairCentre;`)
      .replace(
        "#include <map_fragment>",
        `#include <map_fragment>
{
  vec3 d = vHairRest - uHairCentre;
  float th = atan(d.x, d.z);
  float ph = atan(d.y, length(d.xz));
  float fk = clamp((th + ${f(c.thetaMax)}) / ${f(2 * c.thetaMax)}, 0.0, 1.0) * ${(N - 1).toFixed(1)};
  int k0 = int(min(floor(fk), ${(N - 2).toFixed(1)}));
  float phc = mix(uHairPhi[k0], uHairPhi[k0 + 1], fk - float(k0));
  #ifdef USE_MAP
    // Uneven edge: a coarse mip of the same hair texture, read along one row
    // of the cap's painted area as the azimuth runs, moves the line up and
    // down by a few mm (no new hair, no noise texture).
    float lowL = dot(textureLod(map, vec2(${f(HAIRLINE_IRREG_UV[0])} + th * ${f(HAIRLINE_IRREG_UV[1])}, ${f(HAIRLINE_IRREG_UV[2])}), ${HAIRLINE_IRREG_LOD.toFixed(1)}).rgb, vec3(0.2126, 0.7152, 0.0722));
    float irr = clamp((lowL - ${f(HAIRLINE_IRREG_LUM[0])}) / ${f(HAIRLINE_IRREG_LUM[1] - HAIRLINE_IRREG_LUM[0])}, 0.0, 1.0) * 2.0 - 1.0;
    phc -= irr * ${f(HAIRLINE_IRREG_M)} / max(length(d), 0.05);
  #endif
  float fade = clamp(length(d) * (ph - phc) / ${f(HAIRLINE_SOFT_M)}, 0.0, 1.0);
  #ifdef USE_MAP
    float lum = dot(sampledDiffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
  #else
    float lum = 0.05;
  #endif
  float strand = clamp((lum - ${f(HAIR_STRAND_LUM[0])}) / ${f(HAIR_STRAND_LUM[1] - HAIR_STRAND_LUM[0])}, 0.0, 1.0);
  // Dark gaps between strands thin out first; lit strands reach lowest.
  float lo = ${f(HAIR_STRAND_BREAK)} * (1.0 - strand);
  float kt = clamp((fade - lo) / (1.0 - lo), 0.0, 1.0);
  float keep = kt * (2.0 - kt);
  float side = 1.0 - smoothstep(${f(c.thetaMax - 0.25)}, ${f(c.thetaMax)}, abs(th));
  diffuseColor.a *= mix(1.0, keep, side);
}`,
      );
  };
  const key = mat.customProgramCacheKey.bind(mat);
  mat.customProgramCacheKey = () => key() + "|hairlineContour";
  mat.needsUpdate = true;
}

/** Shadow-map depth material for the hair with the same contour fade: three
 *  copies the hair's map, alphaTest and side onto it per draw, so the shadow
 *  thins out with the visible hair instead of keeping the cut card edges. */
export function hairlineDepthMaterial(c: HairlineContour): THREE.MeshDepthMaterial {
  const m = new THREE.MeshDepthMaterial();
  patchHairlineFade(m, c);
  return m;
}
