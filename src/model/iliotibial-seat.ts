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

export type ItbSeatLog = Record<string, { maxShiftMm: number; backedOffBands: number; localMaxMm: number }>;

export function seatIliotibialTracts(
  m: MusclesData,
  pos: Float32Array,
  skin: MakeHumanSkinData,
  femurs: { L: Float32Array; R: Float32Array },
  seat: LegPoseSeat,
): ItbSeatLog {
  const log: ItbSeatLog = {};
  for (const itb of m.catalog) {
    if (itb.stem !== "iliotibial_tract" || (itb.side !== "l" && itb.side !== "r")) continue;
    const side = itb.side === "l" ? "L" : "R";
    const sgn = side === "L" ? 1 : -1;
    const fem = side === "L" ? femurs.L : femurs.R;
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
    log[itb.id] = { maxShiftMm: maxShift * 1000, backedOffBands: backed, localMaxMm: local * 1000 };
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
