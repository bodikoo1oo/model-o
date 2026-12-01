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
 * HAIRLINE_MIN_OFFSET_M), so the cap never dips into the scalp. The official
 * strand alpha is then multiplied per fragment by a smoothstep over
 * HAIRLINE_SOFT_M above the new edge (patchHairlineFade): a density gradient
 * with no triangle outlines. No strands, texels or alpha values are invented.
 */
import type * as THREE from "three";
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

/** Height over the lowered cap edge across which the front hair thins out
 *  (m): a per-fragment density gradient on the official strand alpha. */
export const HAIRLINE_SOFT_M = 0.012;
const EDGE_SAMPLES = 17;
const EDGE_X_MAX = 0.08;

/** Cap edge height sampled at |x| = 0…EDGE_X_MAX (both sides averaged). */
export function hairlineEdgeSamples(hair: ArrayLike<number>): Float32Array {
  const edge = capFrontEdge(hair);
  const out = new Float32Array(EDGE_SAMPLES);
  for (let k = 0; k < EDGE_SAMPLES; k++) {
    const x = (k / (EDGE_SAMPLES - 1)) * EDGE_X_MAX;
    out[k] = (edge(x) + edge(-x)) / 2;
  }
  return out;
}

/** Hair alpha × smoothstep(edge, edge + HAIRLINE_SOFT_M, y) on the front of
 *  the cap (rest-frame position; per fragment, so no triangle outlines). */
export function patchHairlineFade(mat: THREE.Material, edge: Float32Array): void {
  const prev = mat.onBeforeCompile;
  const uEdge = { value: Array.from(edge) };
  mat.onBeforeCompile = (shader, renderer) => {
    prev?.call(mat, shader, renderer);
    shader.uniforms.uHairEdge = uEdge;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vHairRest;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvHairRest = position;");
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>\nvarying vec3 vHairRest;\nuniform float uHairEdge[${EDGE_SAMPLES}];`,
      )
      .replace(
        "#include <map_fragment>",
        `#include <map_fragment>
{
  float fx = clamp(abs(vHairRest.x) / ${EDGE_X_MAX.toFixed(4)}, 0.0, 1.0) * ${(EDGE_SAMPLES - 1).toFixed(1)};
  int i0 = int(floor(fx));
  int i1 = min(i0 + 1, ${EDGE_SAMPLES - 1});
  float e = mix(uHairEdge[i0], uHairEdge[i1], fx - float(i0));
  float front = smoothstep(0.03, 0.07, vHairRest.z);
  diffuseColor.a *= mix(1.0, smoothstep(e, e + ${HAIRLINE_SOFT_M.toFixed(4)}, vHairRest.y), front);
}`,
      );
  };
  const key = mat.customProgramCacheKey.bind(mat);
  mat.customProgramCacheKey = () => key() + "|hairlineFade";
  mat.needsUpdate = true;
}
