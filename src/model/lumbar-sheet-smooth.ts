/**
 * Latissimus dorsi lumbar sheet over the iliac crest (display only, no
 * tissue invented).
 *
 * The int-head spine chain drops L5 ~35 mm onto a sacrum that stays (the
 * hip seat already placed it). The spine-seat field carries that drop
 * through the L5–S1 gap, so the thin latissimus aponeurosis / lumbar sheet
 * just above the crest was packed vertically to 3–40 % of its length: a
 * hard dark horizontal band in the back view.
 *
 * Here, for the latissimus only, the total display displacement
 * vertical displacement uy = seated − pre-spine-seat is resampled as a smooth field in the zone
 * above the sacral base: splatted onto a 10 mm voxel grid, blurred with a
 * Gaussian that is long in y (σy) and short across (σxz), read back
 * trilinearly at the pre-seat vertex, and blended in by a smooth fade at
 * the zone ends. The crest attachment and the thoracic part keep exactly
 * where the seats put them; in between the drop is spread over the zone
 * instead of the L5–S1 gap. Topology and shape are official BodyParts3D;
 * vertices are only translated. (A mesh-umbrella Laplacian was tried
 * first: on this irregular mesh it tore short edges, p99.9 stretch 3.7×.)
 */
import type { MusclesData } from "./bp3d-muscles.ts";
import type { MakeHumanSkinData } from "./mh-skin.ts";

/** Clearance kept under the back skin where the y move would carry a vertex out (m). */
export const LUMBAR_SHEET_SKIN_CLEAR_M = 0.0015;

/** All skin crossings along the z line at (x, y), sorted; triangles bucketed by 1 cm (x, y) cells. */
function skinCrossings(skin: MakeHumanSkinData, y0: number, y1: number) {
  const P = skin.positions, I = skin.indices, cell = 0.01, g = new Map<number, number[]>();
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t]! * 3, b = I[t + 1]! * 3, c = I[t + 2]! * 3;
    const ymn = Math.min(P[a + 1]!, P[b + 1]!, P[c + 1]!), ymx = Math.max(P[a + 1]!, P[b + 1]!, P[c + 1]!);
    if (ymx < y0 || ymn > y1) continue;
    const xmn = Math.min(P[a]!, P[b]!, P[c]!), xmx = Math.max(P[a]!, P[b]!, P[c]!);
    for (let i = Math.floor(xmn / cell); i <= Math.floor(xmx / cell); i++) for (let j = Math.floor(ymn / cell); j <= Math.floor(ymx / cell); j++) {
      const k = (i + 512) * 4096 + j; let l = g.get(k); if (!l) g.set(k, (l = [])); l.push(a, b, c);
    }
  }
  return (x: number, y: number): number[] => {
    const l = g.get((Math.floor(x / cell) + 512) * 4096 + Math.floor(y / cell));
    const zs: number[] = [];
    if (!l) return zs;
    for (let t = 0; t < l.length; t += 3) {
      const a = l[t]!, b = l[t + 1]!, c = l[t + 2]!;
      const d = (P[b + 1]! - P[c + 1]!) * (P[a]! - P[c]!) + (P[c]! - P[b]!) * (P[a + 1]! - P[c + 1]!);
      if (Math.abs(d) < 1e-14) continue;
      const w0 = ((P[b + 1]! - P[c + 1]!) * (x - P[c]!) + (P[c]! - P[b]!) * (y - P[c + 1]!)) / d;
      const w1 = ((P[c + 1]! - P[a + 1]!) * (x - P[c]!) + (P[a]! - P[c]!) * (y - P[c + 1]!)) / d;
      const w2 = 1 - w0 - w1;
      if (w0 < 0 || w1 < 0 || w2 < 0) continue;
      zs.push(w0 * P[a + 2]! + w1 * P[b + 2]! + w2 * P[c + 2]!);
    }
    return zs.sort((p, q) => p - q);
  };
}

export const LUMBAR_SHEET_RE = /^latissimus_dorsi_[lr]$/;
/** Zone above the sacral base where the drop is spread (m, pre-seat y). */
export const LUMBAR_SHEET_ZONE_M: [number, number] = [-0.01, 0.13];
/** Fade at the zone ends (m). */
export const LUMBAR_SHEET_FADE_M = 0.03;
export const LUMBAR_SHEET_CELL_M = 0.01;
export const LUMBAR_SHEET_SIGMA_Y_M = 0.04;
export const LUMBAR_SHEET_SIGMA_XZ_M = 0.012;

const smooth = (t: number) => { const u = Math.min(1, Math.max(0, t)); return u * u * (3 - 2 * u); };
const gauss = (sigma: number, cell: number) => {
  const r = Math.ceil((2.5 * sigma) / cell), k: number[] = [];
  for (let i = -r; i <= r; i++) k.push(Math.exp(-0.5 * ((i * cell) / sigma) ** 2));
  return k;
};

function blurAxis(src: Float32Array, dims: number[], axis: number, kernel: number[], comps: number) {
  const [nx, ny, nz] = dims as [number, number, number];
  const out = new Float32Array(src.length);
  const r = (kernel.length - 1) / 2;
  const stride = axis === 0 ? 1 : axis === 1 ? nx : nx * ny;
  const n = dims[axis]!;
  for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
    const c = x + nx * (y + ny * z);
    const pos = axis === 0 ? x : axis === 1 ? y : z;
    for (let k = -r; k <= r; k++) {
      const p = pos + k;
      if (p < 0 || p >= n) continue;
      const w = kernel[k + r]!, s = (c + k * stride) * comps;
      for (let j = 0; j < comps; j++) out[c * comps + j]! += w * src[s + j]!;
    }
  }
  return out;
}

/** `pre` is the muscle set before the spine seat (same topology), `seated` the final one. */
export function smoothLumbarSheet(pre: MusclesData, seated: MusclesData, sacralBaseY: number, skin?: MakeHumanSkinData): MusclesData {
  if (!Number.isFinite(sacralBaseY)) return seated;
  const cross = skin ? skinCrossings(skin, sacralBaseY - 0.12, sacralBaseY + 0.25) : null;
  // Inside by parity along z (odd crossings behind the point).
  const inside = (zs: number[], z: number) => zs.filter((c) => c < z).length % 2 === 1;
  const out = new Float32Array(seated.positions);
  const B = pre.positions, A = seated.positions;
  const [z0, z1] = LUMBAR_SHEET_ZONE_M, F = LUMBAR_SHEET_FADE_M, cell = LUMBAR_SHEET_CELL_M;
  const kY = gauss(LUMBAR_SHEET_SIGMA_Y_M, cell), kXZ = gauss(LUMBAR_SHEET_SIGMA_XZ_M, cell);
  const pad = (kY.length - 1) / 2 + 1;
  for (const e of seated.catalog) {
    if (!LUMBAR_SHEET_RE.test(e.id)) continue;
    // Splat every vertex within the zone plus one blur reach (so the field
    // at the zone ends sees the fixed parts beyond them).
    const yLo = sacralBaseY + z0 - F - pad * cell, yHi = sacralBaseY + z1 + F + pad * cell;
    const lo = [Infinity, yLo, Infinity], hi = [-Infinity, yHi, -Infinity];
    for (let i = 0; i < e.verts; i++) {
      const o = (e.v0 + i) * 3;
      if (B[o + 1]! < yLo || B[o + 1]! > yHi) continue;
      for (const k of [0, 2]) { lo[k] = Math.min(lo[k]!, B[o + k]!); hi[k] = Math.max(hi[k]!, B[o + k]!); }
    }
    if (!Number.isFinite(lo[0]!)) continue;
    const dims = [0, 1, 2].map((k) => Math.ceil((hi[k]! - lo[k]!) / cell) + 2 * pad + 1);
    const org = lo.map((v) => v - pad * cell);
    let acc = new Float32Array(dims[0]! * dims[1]! * dims[2]! * 4);
    const at = (o: number, f: (idx: number, w: number) => void) => {
      const g = [0, 1, 2].map((k) => (B[o + k]! - org[k]!) / cell);
      const i = g.map(Math.floor), t = g.map((v, k) => v - i[k]!);
      for (let c = 0; c < 8; c++) {
        const dx = c & 1, dy = (c >> 1) & 1, dz = (c >> 2) & 1;
        const w = (dx ? t[0]! : 1 - t[0]!) * (dy ? t[1]! : 1 - t[1]!) * (dz ? t[2]! : 1 - t[2]!);
        const ix = i[0]! + dx, iy = i[1]! + dy, iz = i[2]! + dz;
        if (ix < 0 || iy < 0 || iz < 0 || ix >= dims[0]! || iy >= dims[1]! || iz >= dims[2]!) continue;
        f((ix + dims[0]! * (iy + dims[1]! * iz)) * 4, w);
      }
    };
    for (let i = 0; i < e.verts; i++) {
      const o = (e.v0 + i) * 3;
      if (B[o + 1]! < yLo || B[o + 1]! > yHi) continue;
      at(o, (idx, w) => {
        acc[idx]! += w * (A[o]! - B[o]!); acc[idx + 1]! += w * (A[o + 1]! - B[o + 1]!); acc[idx + 2]! += w * (A[o + 2]! - B[o + 2]!); acc[idx + 3]! += w;
      });
    }
    acc = blurAxis(acc, dims, 0, kXZ, 4);
    acc = blurAxis(acc, dims, 1, kY, 4);
    acc = blurAxis(acc, dims, 2, kXZ, 4);
    for (let i = 0; i < e.verts; i++) {
      const o = (e.v0 + i) * 3;
      const h = B[o + 1]! - sacralBaseY;
      const w = smooth((h - (z0 - F)) / F) * smooth(((z1 + F) - h) / F);
      if (w <= 0) continue;
      const s = [0, 0, 0, 0];
      at(o, (idx, ww) => { for (let j = 0; j < 4; j++) s[j]! += ww * acc[idx + j]!; });
      if (s[3]! < 1e-9) continue;
      // Only the vertical move is resampled: x/z stay as the envelope capped them
      // (smoothing z too pulled 340+ vertices up to 5.8 mm out of the skin).
      out[o + 1] = A[o + 1]! + w * (B[o + 1]! + s[1]! / s[3]! - A[o + 1]!);
      // The back curves with height (and the new skin's natal cleft starts
      // just above the sacrum): a vertex the y move carries out of the skin
      // (or already sat ≤ 2.6 mm out of it after the envelope) is set just
      // inside the next skin surface in front of it (≤ 12 mm), else keeps
      // the seated y. Only those vertices change z.
      if (cross) {
        const z = A[o + 2]!;
        const zs = cross(A[o]!, out[o + 1]!);
        if (zs.length && !inside(zs, z)) {
          const c = zs.find((q) => q > z);
          if (c !== undefined && c - z < 0.012) out[o + 2] = c + LUMBAR_SHEET_SKIN_CLEAR_M;
          else if (inside(cross(A[o]!, A[o + 1]!), z)) out[o + 1] = A[o + 1]!;
        }
      }
    }
  }
  tuckUnderLumbarSheet(seated, out, sacralBaseY);
  return { ...seated, positions: out };
}

/** Deep-muscle vertices kept this far in front of the latissimus' inner face (m). */
export const LUMBAR_SHEET_TUCK_M = 0.001;
/** Only pokes up to this depth are tucked (deeper overlaps are not this artefact). */
export const LUMBAR_SHEET_TUCK_MAX_M = 0.006;
const PSOAS_RE = /^psoas_major_[lr]$/;
/** Psoas tips are set this far in front of the sheet's inner face, from up to this deep (m). */
export const LUMBAR_SHEET_PSOAS_CLEAR_M = 0.006;
export const LUMBAR_SHEET_PSOAS_MAX_M = 0.03;
/**
 * The psoas is checked up to this far above the sacral base (its top, T12),
 * past the sheet zone: its seated upper end (y 1.05–1.06 m, ~1 mm above the
 * zone) still sat 1–3 mm behind the latissimus and showed as the mid-back
 * dots (found by rendering each mesh's id to a render target).
 */
export const LUMBAR_SHEET_PSOAS_TOP_M = 0.22;
/** Muscles that lie over the latissimus somewhere (trapezius above, gluteus maximus below the crest). */
const OVER_LATISSIMUS_RE = /^(latissimus_dorsi|trapezius|gluteus_maximus)_[lr]$/;

/**
 * Over the lumbar sheet everything but skin and fat lies deep to the
 * latissimus / thoracolumbar fascia (Gray's Anatomy 20th ed., "The Deep
 * Muscles of the Back": the lumbodorsal fascia covers the Sacrospinalis,
 * Quadratus lumborum and Psoas lie deeper still). After the seats a few tips of
 * the psoas major and multifidus sat 0.1–5 mm behind the sheet's inner
 * face and showed as pale dots in the back view (picked by raycast). Each
 * such vertex is set just in front of the inner face; nothing else moves.
 */
export function tuckUnderLumbarSheet(seated: MusclesData, out: Float32Array, sacralBaseY: number): number {
  const y0 = sacralBaseY + LUMBAR_SHEET_ZONE_M[0] - LUMBAR_SHEET_FADE_M, y1 = sacralBaseY + LUMBAR_SHEET_ZONE_M[1] + LUMBAR_SHEET_FADE_M;
  const y1p = Math.max(y1, sacralBaseY + LUMBAR_SHEET_PSOAS_TOP_M);
  const cell = 0.01, g = new Map<number, number[]>(), I = seated.indices;
  for (const e of seated.catalog) {
    if (!LUMBAR_SHEET_RE.test(e.id)) continue;
    for (let t = e.i0; t < e.i0 + e.indices; t += 3) {
      const a = (e.v0 + I[t]!) * 3, b = (e.v0 + I[t + 1]!) * 3, c = (e.v0 + I[t + 2]!) * 3;
      const ymn = Math.min(out[a + 1]!, out[b + 1]!, out[c + 1]!), ymx = Math.max(out[a + 1]!, out[b + 1]!, out[c + 1]!);
      if (ymx < y0 || ymn > y1p) continue;
      const xmn = Math.min(out[a]!, out[b]!, out[c]!), xmx = Math.max(out[a]!, out[b]!, out[c]!);
      for (let i = Math.floor(xmn / cell); i <= Math.floor(xmx / cell); i++) for (let j = Math.floor(ymn / cell); j <= Math.floor(ymx / cell); j++) {
        const k = (i + 512) * 4096 + j; let l = g.get(k); if (!l) g.set(k, (l = [])); l.push(a, b, c);
      }
    }
  }
  const crossings = (x: number, y: number) => {
    const l = g.get((Math.floor(x / cell) + 512) * 4096 + Math.floor(y / cell)), zs: number[] = [];
    if (!l) return zs;
    for (let t = 0; t < l.length; t += 3) {
      const a = l[t]!, b = l[t + 1]!, c = l[t + 2]!;
      const d = (out[b + 1]! - out[c + 1]!) * (out[a]! - out[c]!) + (out[c]! - out[b]!) * (out[a + 1]! - out[c + 1]!);
      if (Math.abs(d) < 1e-14) continue;
      const w0 = ((out[b + 1]! - out[c + 1]!) * (x - out[c]!) + (out[c]! - out[b]!) * (y - out[c + 1]!)) / d;
      const w1 = ((out[c + 1]! - out[a + 1]!) * (x - out[c]!) + (out[a]! - out[c]!) * (y - out[c + 1]!)) / d;
      const w2 = 1 - w0 - w1;
      if (w0 < 0 || w1 < 0 || w2 < 0) continue;
      zs.push(w0 * out[a + 2]! + w1 * out[b + 2]! + w2 * out[c + 2]!);
    }
    return zs.sort((p, q) => p - q);
  };
  let moved = 0;
  for (const e of seated.catalog) {
    if (OVER_LATISSIMUS_RE.test(e.id)) continue;
    const psoas = PSOAS_RE.test(e.id), top = psoas ? y1p : y1;
    for (let i = 0; i < e.verts; i++) {
      const o = (e.v0 + i) * 3, y = out[o + 1]!, z = out[o + 2]!;
      if (y < y0 || y > top || z > 0) continue;
      const zs = crossings(out[o]!, y);
      if (zs.length < 2) continue;
      // Posterior face zs[0], inner face zs[1] (the back is −z).
      const inner = zs[1]! + LUMBAR_SHEET_TUCK_M;
      // Visible only where it reaches the posterior face (between the faces it is hidden).
      // The psoas lies in front of the transverse processes; its upper
      // tips the seats left 1–20 mm under the sheet go in front of it.
      if ((psoas ? z < inner + LUMBAR_SHEET_PSOAS_CLEAR_M : z < zs[0]! + 0.0003) && inner - z <= (psoas ? LUMBAR_SHEET_PSOAS_MAX_M : LUMBAR_SHEET_TUCK_MAX_M)) { out[o + 2] = Math.max(z, inner + (psoas ? LUMBAR_SHEET_PSOAS_CLEAR_M : 0)); moved++; }
    }
  }
  return moved;
}
