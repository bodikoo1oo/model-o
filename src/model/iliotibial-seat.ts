/**
 * Display seat of the official BP3D iliotibial tract over the thigh.
 *
 * The tract is packed with the bone-field rigid seat, but the packed
 * thigh muscles were fitted further (and the hip seat then swings the
 * femur), so after the leg pipeline the tract lay 8 mm medial of the
 * greater trochanter and inside vastus lateralis. On BodyParts3D 4.0
 * (isa_BP3D_4.0_obj_99, left side, mm beyond the femoral head centre)
 * the tract is 3-4 mm lateral of vastus lateralis down the whole thigh
 * (70.3 vs 62.6 at -80 mm ... 73.8 vs 70.7 at -200 mm, measured on the
 * official meshes) and >= 8 mm lateral of the greater trochanter (70-72
 * vs 58-62 at -10..-40 mm).
 *
 * Here the tract takes a smooth, height-dependent lateral shift (x only,
 * so the official sheet keeps its shape): per 10 mm band, the shift that
 * puts its lateral edge those official gaps beyond the displayed lateral
 * thigh muscles and the femur; never inward, and backed off per band
 * where a vertex would come closer to the skin than the cited SAT (the
 * SAT is measured skin-to-fascia, so the fascia lata is its floor).
 */
import type { MusclesData } from "./bp3d-muscles.ts";
import type { MakeHumanSkinData } from "./mh-skin.ts";
import { legClearance, legSkinDistance, sideSkinIndex, type LegPoseSeat } from "./leg-pose-seat.ts";

/** Official tract-over-muscle gap (vastus lateralis, TFL; BP3D 4.0). */
export const ITB_MUSCLE_GAP_M = 0.003;
/** Official tract-over-greater-trochanter gap (BP3D 4.0). */
export const ITB_TROCHANTER_GAP_M = 0.008;

const UNDER_RE = /^(vastus_lateralis|gluteus_medius|tensor_fasciae_latae)_[lr]$/;
const DY = 0.01;
/** Gaussian sigma of the shift profile along the thigh. */
const SIGMA_M = 0.02;

export type ItbSeatLog = Record<string, { maxShiftMm: number; backedOffBands: number; localMaxMm: number; apShiftMm: number; apMinSigma: number }>;

export function seatIliotibialTracts(
  m: MusclesData,
  pos: Float32Array,
  skin: MakeHumanSkinData,
  femurs: { L: Float32Array; R: Float32Array },
  seat: LegPoseSeat,
  heads?: { L: readonly number[]; R: readonly number[] } | null,
): ItbSeatLog {
  const log: ItbSeatLog = {};
  for (const itb of m.catalog) {
    if (itb.stem !== "iliotibial_tract" || (itb.side !== "l" && itb.side !== "r")) continue;
    const side = itb.side === "l" ? "L" : "R";
    const sgn = side === "L" ? 1 : -1;
    const fem = side === "L" ? femurs.L : femurs.R;
    const head = heads ? (side === "L" ? heads.L : heads.R) : null;
    const ap = head
      ? trochanterApField(itb, pos, sgn, fem, head, m.indices.subarray(itb.i0, itb.i0 + itb.indices))
      : { amp: 0, minSigma: 1, fieldSigma: 1 };
    let y0 = Infinity, y1 = -Infinity;
    for (let i = 0; i < itb.verts; i++) { const y = pos[(itb.v0 + i) * 3 + 1]!; y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    const nb = Math.max(1, Math.ceil((y1 - y0) / DY) + 1);
    const band = (y: number) => Math.min(nb - 1, Math.max(0, Math.floor((y - y0) / DY)));
    const itbX = new Float64Array(nb).fill(-Infinity), needX = new Float64Array(nb).fill(-Infinity);
    for (let i = 0; i < itb.verts; i++) {
      const o = (itb.v0 + i) * 3, b = band(pos[o + 1]!);
      itbX[b] = Math.max(itbX[b]!, pos[o]! * sgn);
    }
    const addNeed = (x: number, y: number, gap: number) => {
      if (y < y0 || y > y1) return;
      const b = band(y); needX[b] = Math.max(needX[b]!, x * sgn + gap);
    };
    for (const e of m.catalog) {
      if (e.side !== itb.side || !UNDER_RE.test(e.id)) continue;
      for (let i = 0; i < e.verts; i++) { const o = (e.v0 + i) * 3; addNeed(pos[o]!, pos[o + 1]!, ITB_MUSCLE_GAP_M); }
    }
    for (let k = 0; k < fem.length; k += 3) addNeed(fem[k]!, fem[k + 1]!, ITB_TROCHANTER_GAP_M);
    const raw = new Float64Array(nb);
    for (let b = 0; b < nb; b++) if (Number.isFinite(itbX[b]!) && Number.isFinite(needX[b]!)) raw[b] = Math.max(0, needX[b]! - itbX[b]!);
    // smooth profile, never below a band's own need (max of the two)
    const sm = new Float64Array(nb);
    const R = Math.ceil((3 * SIGMA_M) / DY);
    for (let b = 0; b < nb; b++) {
      let s = 0, w = 0, mx = 0;
      for (let d = -R; d <= R; d++) {
        const j = b + d; if (j < 0 || j >= nb) continue;
        const g = Math.exp(-0.5 * ((d * DY) / SIGMA_M) ** 2);
        s += g * raw[j]!; w += g;
        if (Math.abs(d) <= 1) mx = Math.max(mx, raw[j]!);
      }
      sm[b] = Math.max(s / w, mx * 0.999);
    }
    const shiftAt = (y: number) => {
      const f = (y - y0) / DY - 0.5;
      const b = Math.floor(f), t = f - b;
      const a = sm[Math.min(nb - 1, Math.max(0, b))]!, c = sm[Math.min(nb - 1, Math.max(0, b + 1))]!;
      return a + (c - a) * t;
    };
    // back off per band where the shifted sheet would cross the SAT floor
    const idx = sideSkinIndex(skin, side);
    const scale = new Float64Array(nb).fill(1);
    const members: number[][] = Array.from({ length: nb }, () => []);
    for (let i = 0; i < itb.verts; i++) members[band(pos[(itb.v0 + i) * 3 + 1]!)]!.push(i);
    const ok = (b: number, f: number) => {
      for (const i of members[b]!) {
        const o = (itb.v0 + i) * 3;
        const s = shiftAt(pos[o + 1]!) * f;
        if (s <= 0) continue;
        const x = pos[o]! + sgn * s, y = pos[o + 1]!, z = pos[o + 2]!;
        const h = legSkinDistance(idx, x, y, z, 3, 0.02);
        if (!h) continue;
        const before = legSkinDistance(idx, pos[o]!, y, z, 3, 0.02);
        const lim = -legClearance(y, z, h.ny, seat[side], h.nz);
        // never make an already-too-close vertex worse
        if (h.d > Math.max(lim, before ? before.d : lim) + 1e-4) return false;
      }
      return true;
    };
    let backed = 0;
    for (let b = 0; b < nb; b++) {
      if (sm[b]! <= 0 || ok(b, 1)) continue;
      backed++;
      let lo = 0, hi = 1;
      for (let k = 0; k < 6; k++) { const mid = (lo + hi) / 2; if (ok(b, mid)) lo = mid; else hi = mid; }
      scale[b] = lo;
    }
    // smooth the back-off too (min-preserving)
    const sc = new Float64Array(nb);
    for (let b = 0; b < nb; b++) {
      let mn = 1;
      for (let d = -R; d <= R; d++) { const j = b + d; if (j >= 0 && j < nb) mn = Math.min(mn, scale[j]! + (1 - scale[j]!) * Math.min(1, Math.abs(d) / R)); }
      sc[b] = mn;
    }
    let maxShift = 0;
    for (let i = 0; i < itb.verts; i++) {
      const o = (itb.v0 + i) * 3;
      const y = pos[o + 1]!;
      const f = (y - y0) / DY - 0.5, b0 = Math.min(nb - 1, Math.max(0, Math.floor(f))), b1 = Math.min(nb - 1, b0 + 1), t = Math.min(1, Math.max(0, f - Math.floor(f)));
      const s = shiftAt(y) * (sc[b0]! + (sc[b1]! - sc[b0]!) * t);
      pos[o] = pos[o]! + sgn * s;
      maxShift = Math.max(maxShift, s);
    }
    const local = localLift(m, itb, pos, sgn, fem, (i, sx) => {
      const o = (itb.v0 + i) * 3;
      const x = pos[o]! + sgn * sx, y = pos[o + 1]!, z = pos[o + 2]!;
      const h = legSkinDistance(idx, x, y, z, 3, 0.02);
      if (!h) return true;
      const before = legSkinDistance(idx, pos[o]!, y, z, 3, 0.02);
      const lim = -legClearance(y, z, h.ny, seat[side], h.nz);
      return h.d <= Math.max(lim, before ? before.d : lim) + 1e-4;
    });
    log[itb.id] = { maxShiftMm: maxShift * 1000, backedOffBands: backed, localMaxMm: local * 1000, apShiftMm: ap.amp * 1000, apMinSigma: ap.minSigma };
  }
  return log;
}

/** Local (height x front-back) cells for the second, local pass. */
const CELL_M = 0.005;
/** Only the laterally facing part of the sheet: cells within this of the band's lateral edge. */
const LATERAL_FACE_M = 0.015;

/**
 * Second pass: the band shift only guarantees the gap at each band's
 * lateral extreme, so vastus lateralis could still touch the sheet a few
 * centimetres in front of / behind it (z-fighting). On (y, z) cells of
 * CELL_M the tract's lateral face is lifted (x only, both faces of the
 * sheet by the same amount) to the same official gap over the lateral
 * muscles / femur in that cell; smoothed, faded out away from the
 * lateral face, backed off per cell at the SAT floor.
 */
function localLift(
  m: MusclesData, itb: MusclesData["catalog"][number], pos: Float32Array, sgn: number, fem: Float32Array,
  skinOk: (i: number, shift: number) => boolean,
): number {
  const key = (y: number, z: number) => `${Math.floor(y / CELL_M)},${Math.floor(z / CELL_M)}`;
  const need = new Map<string, number>();
  const put = (x: number, y: number, z: number, gap: number) => {
    const k = key(y, z); const v = x * sgn + gap;
    if (v > (need.get(k) ?? -Infinity)) need.set(k, v);
  };
  for (const e of m.catalog) {
    if (e.side !== itb.side || !UNDER_RE.test(e.id)) continue;
    for (let i = 0; i < e.verts; i++) { const o = (e.v0 + i) * 3; put(pos[o]!, pos[o + 1]!, pos[o + 2]!, ITB_MUSCLE_GAP_M); }
  }
  // the femur also on its own: no part of the sheet (lateral face or not)
  // may stay inside or on the greater trochanter
  const bone = new Map<string, number>();
  for (let k = 0; k < fem.length; k += 3) {
    const kk = key(fem[k + 1]!, fem[k + 2]!), v = fem[k]! * sgn + ITB_TROCHANTER_GAP_M;
    if (v > (bone.get(kk) ?? -Infinity)) bone.set(kk, v);
    put(fem[k]!, fem[k + 1]!, fem[k + 2]!, ITB_TROCHANTER_GAP_M);
  }
  // the tract's own lateral extreme per cell and per 10 mm band
  const own = new Map<string, number>(), band = new Map<number, number>();
  for (let i = 0; i < itb.verts; i++) {
    const o = (itb.v0 + i) * 3, x = pos[o]! * sgn, y = pos[o + 1]!, z = pos[o + 2]!;
    const k = key(y, z); if (x > (own.get(k) ?? -Infinity)) own.set(k, x);
    const b = Math.floor(y / 0.01); if (x > (band.get(b) ?? -Infinity)) band.set(b, x);
  }
  const lift = new Map<string, number>();
  for (const [k, x] of own) {
    const [cy, cz] = k.split(",").map(Number) as [number, number];
    let n = -Infinity;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) n = Math.max(n, need.get(`${cy + a},${cz + b}`) ?? -Infinity);
    const edge = band.get(Math.floor(((cy + 0.5) * CELL_M) / 0.01)) ?? x;
    const w = 1 - Math.min(1, Math.max(0, (edge - x) / LATERAL_FACE_M));
    let nb = -Infinity;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) nb = Math.max(nb, bone.get(`${cy + a},${cz + b}`) ?? -Infinity);
    const l = Math.max(n > x ? (n - x) * w : 0, nb > x ? nb - x : 0);
    if (l > 0) lift.set(k, l);
  }
  // two 3x3 box passes, never below a cell's own lift
  let cur = lift;
  for (let pass = 0; pass < 2; pass++) {
    const nx = new Map<string, number>();
    for (const k of own.keys()) {
      const [cy, cz] = k.split(",").map(Number) as [number, number];
      let s = 0, c = 0;
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const kk = `${cy + a},${cz + b}`; if (own.has(kk)) { s += cur.get(kk) ?? 0; c++; } }
      const v = Math.max(cur.get(k) ?? 0, s / c);
      if (v > 0) nx.set(k, v);
    }
    cur = nx;
  }
  // per-cell back-off at the SAT floor
  const members = new Map<string, number[]>();
  for (let i = 0; i < itb.verts; i++) {
    const o = (itb.v0 + i) * 3, k = key(pos[o + 1]!, pos[o + 2]!);
    if (!cur.has(k)) continue;
    let l = members.get(k); if (!l) members.set(k, (l = [])); l.push(i);
  }
  let maxLift = 0;
  for (const [k, list] of members) {
    let s = cur.get(k)!;
    const ok = (f: number) => list.every((i) => skinOk(i, s * f));
    if (!ok(1)) { let lo = 0, hi = 1; for (let t = 0; t < 6; t++) { const mid = (lo + hi) / 2; if (ok(mid)) lo = mid; else hi = mid; } s *= lo; }
    for (const i of list) pos[(itb.v0 + i) * 3] = pos[(itb.v0 + i) * 3]! + sgn * s;
    maxLift = Math.max(maxLift, s);
  }
  return maxLift;
}

/** Official posterior overhang of the tract's lateral face beyond the
 *  greater trochanter (BP3D 4.0, 5-35 mm below the head: 17, 10, 9.5,
 *  3.2 mm; median ~10 mm). */
export const ITB_TROCHANTER_POSTERIOR_M = 0.010;
/** Trochanter band below the head centre (BP3D 4.0: 10-40 mm). */
const TROCH_TOP_M = 0.005, TROCH_BOT_M = 0.045;
/** Gaussian profile of the front-back field along the tract's height. */
export const AP_SIGMA_M = 0.06;
/** Ends held: crest attachment above, Gerdy's tubercle below. */
const END_HOLD_M = 0.03;

function smooth01(t: number) { const u = Math.min(1, Math.max(0, t)); return u * u * (3 - 2 * u); }

/**
 * First pass, front-back. On the official meshes the tract's lateral face
 * spans the greater trochanter front to back (FJ1423M covers every FJ3259
 * trochanter vertex), but after the hip seat it lay 35-40 mm in front of
 * it and the trochanter's posterior face showed. A rigid shift of the
 * upper sheet kinked it (r2 review). Here the posterior shift is a smooth
 * field along the height: a Gaussian (sigma AP_SIGMA_M) centred on the
 * trochanter band, times a hold that is exactly zero at the crest end and
 * at the knee end (Gerdy's tubercle) and rises over END_HOLD_M. It is a
 * pure shear in (y, z), so the volume Jacobian is 1 everywhere; the
 * per-triangle stretch is checked by the tests.
 */
function trochanterApField(
  itb: MusclesData["catalog"][number], pos: Float32Array, sgn: number, fem: Float32Array, head: readonly number[],
  idx: ArrayLike<number>,
): { amp: number; minSigma: number; fieldSigma: number } {
  let ylo = Infinity, yhi = -Infinity;
  for (let i = 0; i < itb.verts; i++) { const y = pos[(itb.v0 + i) * 3 + 1]!; ylo = Math.min(ylo, y); yhi = Math.max(yhi, y); }
  const yc = head[1]! - (TROCH_TOP_M + TROCH_BOT_M) / 2;
  const prof = (y: number) =>
    Math.exp(-0.5 * ((y - yc) / AP_SIGMA_M) ** 2) * smooth01((y - ylo) / END_HOLD_M) * smooth01((yhi - y) / END_HOLD_M);
  // amplitude: the largest per-band posterior need (profile-normalised),
  // but no more than keeps the sheet's front edge over the trochanter's
  // front; if the two conflict (sheet narrower than the trochanter plus
  // overhang) split the difference
  let amp = 0, lim = Infinity;
  for (let dy = TROCH_TOP_M; dy <= TROCH_BOT_M + 1e-9; dy += 0.01) {
    const y = head[1]! - dy;
    let tPost = -Infinity, tAnt = -Infinity, iPost = -Infinity, iAnt = -Infinity, iLat = -Infinity;
    for (let i = 0; i < itb.verts; i++) {
      const o = (itb.v0 + i) * 3;
      if (Math.abs(pos[o + 1]! - y) < 0.005) iLat = Math.max(iLat, pos[o]! * sgn);
    }
    for (let k = 0; k < fem.length; k += 3) {
      if (Math.abs(fem[k + 1]! - y) < 0.005 && (fem[k]! - head[0]!) * sgn > 0.04) {
        tPost = Math.max(tPost, -fem[k + 2]!); tAnt = Math.max(tAnt, fem[k + 2]!);
      }
    }
    for (let i = 0; i < itb.verts; i++) {
      const o = (itb.v0 + i) * 3;
      if (Math.abs(pos[o + 1]! - y) < 0.005 && pos[o]! * sgn > iLat - 0.015) {
        iPost = Math.max(iPost, -pos[o + 2]!); iAnt = Math.max(iAnt, pos[o + 2]!);
      }
    }
    if (!Number.isFinite(tPost) || !Number.isFinite(iPost)) continue;
    const p = Math.max(0.2, prof(y));
    amp = Math.max(amp, (tPost + ITB_TROCHANTER_POSTERIOR_M - iPost) / p);
    lim = Math.min(lim, (iAnt - tAnt) / p);
  }
  if (amp > lim) amp = Math.max(0, (amp + lim) / 2);
  if (amp <= 0) return { amp: 0, minSigma: 1, fieldSigma: 1 };
  const before = pos.slice(itb.v0 * 3, (itb.v0 + itb.verts) * 3);
  for (let i = 0; i < itb.verts; i++) {
    const o = (itb.v0 + i) * 3;
    pos[o + 2] = pos[o + 2]! - amp * prof(pos[o + 1]!);
  }
  // the field's own Jacobian: a shear dz = -amp * prof'(y) dy; smallest
  // singular value of [[1, 0], [g, 1]] is (sqrt(g^2 + 4) - |g|) / 2
  let g = 0;
  for (let i = 0; i < itb.verts; i++) {
    const y = before[i * 3 + 1]!, h = 5e-4;
    g = Math.max(g, Math.abs(amp * (prof(y + h) - prof(y - h)) / (2 * h)));
  }
  const fieldSigma = (Math.sqrt(g * g + 4) - g) / 2;
  return { amp, minSigma: Math.min(fieldSigma, minTriangleSigma(before, pos.subarray(itb.v0 * 3, (itb.v0 + itb.verts) * 3), idx)), fieldSigma };
}

/** Triangles thinner than this are slivers of the 99% reduction. */
const SLIVER_ALTITUDE_M = 0.002;

/** Smallest in-plane singular value of the per-triangle map a -> b (1 = rigid, 0 = collapsed). */
export function minTriangleSigma(a: ArrayLike<number>, b: ArrayLike<number>, idx: ArrayLike<number>): number {
  let min = Infinity;
  const d = (p: ArrayLike<number>, i: number, j: number) => [p[j * 3]! - p[i * 3]!, p[j * 3 + 1]! - p[i * 3 + 1]!, p[j * 3 + 2]! - p[i * 3 + 2]!];
  const dot = (u: number[], v: number[]) => u[0]! * v[0]! + u[1]! * v[1]! + u[2]! * v[2]!;
  for (let t = 0; t < idx.length; t += 3) {
    const i = idx[t]!, j = idx[t + 1]!, k = idx[t + 2]!;
    const u1 = d(a, i, j), v1 = d(a, i, k), u2 = d(b, i, j), v2 = d(b, i, k);
    const g1 = [dot(u1, u1), dot(u1, v1), dot(v1, v1)], g2 = [dot(u2, u2), dot(u2, v2), dot(v2, v2)];
    const det = g1[0]! * g1[2]! - g1[1]! ** 2;
    // official slivers (altitude < SLIVER_ALTITUDE_M, up to 40 mm long)
    // carry no visible shape; the field's own Jacobian is reported apart
    const w = d(a, j, k), longest = Math.max(g1[0]!, g1[2]!, dot(w, w));
    if (det <= 0 || Math.sqrt(det / longest) < SLIVER_ALTITUDE_M) continue;
    const q = [g1[2]! / det, -g1[1]! / det, g1[0]! / det];
    const m = [q[0]! * g2[0]! + q[1]! * g2[1]!, q[0]! * g2[1]! + q[1]! * g2[2]!, q[1]! * g2[0]! + q[2]! * g2[1]!, q[1]! * g2[1]! + q[2]! * g2[2]!];
    const tr = m[0]! + m[3]!, de = m[0]! * m[3]! - m[1]! * m[2]!;
    const disc = Math.sqrt(Math.max(0, tr * tr / 4 - de));
    const sg = Math.sqrt(Math.max(0, tr / 2 - disc));
    min = Math.min(min, sg);
  }
  return min;
}
