/**
 * Display-time scapulothoracic + acromioclavicular seat (runs after the
 * spine seat, which pushes the posterior ribs back but leaves the girdle).
 *
 * Problem (int f441ede, skel-left): after the arm chain lift and the spine
 * seat the scapula stood 19–22 mm off the ribs at its closest point and
 * 230–280 of ~620 vertices (every 2nd) were behind the MH back skin
 * (up to 22 mm); the clavicle, which the arm chain does not move, ended
 * 45–56 mm short of the acromion.
 *
 * Scapula: one rigid rotation about the glenoid centre (the vertices that
 * face the seated humeral head) plus a ≤ 4 mm anterior shift,
 * chosen per side by a coarse-to-fine search that keeps the closest
 * scapula–rib distance inside the normal CT range and then minimises how
 * far the blade reaches the back skin:
 *   Dietrich, Agten, Fürnstahl, Vlachopoulos & Pfirrmann, AJR 209(1):
 *   2017, control group minimum scapula–rib-cage distance 14.0 ± 9.0 mm
 *   (observer 1) / 12.8 ± 7.5 mm (observer 2); band used 10–15 mm.
 * Clavicle: rotated about its sternal end so its acromial end meets the
 * acromion's clavicular facet (3 mm joint space), with one uniform scale
 * about the sternal end when the TARO clavicle (124.5 mm) is too short to
 * reach, capped at the female CT mean + 1 SD of King, Scheepers & Ikram,
 * Surg Radiol Anat 36:2014, 145.79 ± 7.95 mm (n = 216 clavicles).
 * Muscles: measured on the integrated chain, the trunk and cuff muscles
 * already lie on the re-seated bones; only the deltoid (acromion + lateral
 * clavicle) and the clavicular head of pectoralis major follow, with long
 * distance tapers (120 / 160 mm) so no sheet stretches past 2×. Nothing is
 * grown or invented.
 */
import type { SkeletonData } from "./bp3d-bones.ts";
import type { MusclesData } from "./bp3d-muscles.ts";
import type { MakeHumanSkinData } from "./mh-skin.ts";
import type { ArmChainSeat } from "./arm-chain-seat.ts";
import { seatedHead } from "./shoulder-cap.ts";
import { makeMeshSdf } from "./mesh-sdf.ts";
import { makeDistanceField, makePointGrid } from "./point-grid.ts";

export const SCAP_RIB_GAP_MIN_M = 0.010;
export const SCAP_RIB_GAP_MAX_M = 0.015;
/** Dietrich 2017 control means (two observers), reported with the seat. */
export const DIETRICH_SCAP_RIB_MM = [14.0, 12.8] as const;
export const SCAP_GLENOID_SHIFT_MAX_M = 0.004;
export const AC_JOINT_SPACE_M = 0.003;
/** Acromion and scapular spine are subcutaneous (Gray's 20th ed. §4b):
 *  total skin thickness over the shoulder blade, women, 2.47 mm (Hoffmann
 *  et al., J Eur Acad Dermatol Venereol 3(3):302, 1994, 20 MHz B-scan). */
export const SCAP_SKIN_M = 0.00247;
/** King 2014 female clavicle length mean + 1 SD (mm → m). */
export const CLAVICLE_MAX_LEN_M = 0.14579 + 0.00795;
export const FOLLOW_NEAR_M = 0.005;
/** Blade points this far behind the glenoid centre are checked against the back skin. */
export const DORSAL_Z_M = 0.01;
/** Follow taper lengths (full within FOLLOW_NEAR_M, gone FADE beyond it). */
export const FOLLOW_FADE_DELTOID_M = 0.12;
export const FOLLOW_FADE_PEC_M = 0.16;
/** The pose search aims this far inside the band (rib field error ≤ 0.32 mm). */
const GAP_SEARCH_MARGIN_M = 0.0005;

type V3 = [number, number, number];
type M3 = number[];

export type ScapulaSideSeat = {
  /** p' = R (p − G) + G + t */
  G: V3; R: M3; t: V3;
  /** p' = SC + s Rc (p − SC) */
  SC: V3; Rc: M3; s: number;
  gapBefore: number; gapAfter: number;
  pokeBefore: number; pokeAfter: number;
  acBefore: number; acAfter: number;
  clavLen: number;
  angles: V3;
  pokeAt: V3;
  scapPts: number[]; clavPts: number[];
};
export type ScapulaSeat = { left: ScapulaSideSeat; right: ScapulaSideSeat };

const D = (a: ArrayLike<number>, b: ArrayLike<number>) => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!);
function mul(A: M3, B: M3): M3 {
  const o = new Array(9).fill(0);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) o[i * 3 + j] += A[i * 3 + k]! * B[k * 3 + j]!;
  return o;
}
function euler(rx: number, ry: number, rz: number): M3 {
  const [ca, sa, cb, sb, cc, sc] = [Math.cos(rx), Math.sin(rx), Math.cos(ry), Math.sin(ry), Math.cos(rz), Math.sin(rz)];
  return mul([cc, -sc, 0, sc, cc, 0, 0, 0, 1], mul([cb, 0, sb, 0, 1, 0, -sb, 0, cb], [1, 0, 0, 0, ca, -sa, 0, sa, ca]));
}
const ap = (m: M3, v: ArrayLike<number>): V3 => [
  m[0]! * v[0]! + m[1]! * v[1]! + m[2]! * v[2]!,
  m[3]! * v[0]! + m[4]! * v[1]! + m[5]! * v[2]!,
  m[6]! * v[0]! + m[7]! * v[1]! + m[8]! * v[2]!,
];
/** Minimal rotation taking unit a to unit b. */
function alignRot(a: V3, b: V3): M3 {
  const v: V3 = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const c = a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const K = [0, -v[2], v[1], v[2], 0, -v[0], -v[1], v[0], 0];
  const K2 = mul(K, K);
  const f = 1 / (1 + c);
  return [0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => (i % 4 === 0 ? 1 : 0) + K[i]! + K2[i]! * f);
}

export function scapulaPoint(s: ScapulaSideSeat, p: ArrayLike<number>): V3 {
  const v = ap(s.R, [p[0]! - s.G[0], p[1]! - s.G[1], p[2]! - s.G[2]]);
  return [v[0] + s.G[0] + s.t[0], v[1] + s.G[1] + s.t[1], v[2] + s.G[2] + s.t[2]];
}
export function claviclePoint(s: ScapulaSideSeat, p: ArrayLike<number>): V3 {
  const v = ap(s.Rc, [p[0]! - s.SC[0], p[1]! - s.SC[1], p[2]! - s.SC[2]]);
  return [s.SC[0] + s.s * v[0], s.SC[1] + s.s * v[1], s.SC[2] + s.s * v[2]];
}

function bonePts(bones: SkeletonData, re: RegExp, step = 1): number[][] {
  const o: number[][] = [];
  for (const b of bones.catalog) {
    if (!re.test(b.english)) continue;
    for (let i = 0; i < b.verts; i += step) {
      const k = (b.v0 + i) * 3;
      o.push([bones.positions[k]!, bones.positions[k + 1]!, bones.positions[k + 2]!]);
    }
  }
  return o;
}

type SideGeo = {
  sg: number; scap: number[][]; dorsal: number[][]; sample: number[][]; lateral: number[][]; upper: number[][]; clav: number[][];
  ribs: ReturnType<typeof makePointGrid>; ribField: (x: number, y: number, z: number) => number; G: V3; SC: V3; CL: V3; F: number[]; L: number;
};

function sideGeo(bones: SkeletonData, arm: ArmChainSeat, side: "left" | "right"): SideGeo {
  const sg = side === "left" ? 1 : -1;
  const scap = bonePts(bones, new RegExp(`^${side} scapula$`));
  const clav = bonePts(bones, new RegExp(`^${side} clavicle$`));
  const ribPts = bonePts(bones, new RegExp(`^${side} (first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth) rib$`)).flat();
  const ribs = makePointGrid(ribPts);
  const hs = seatedHead(side === "left" ? arm.left : arm.right);
  const gl = scap.filter((p) => D(p, hs.c) < hs.rh + 0.008);
  const G = [0, 1, 2].map((k) => gl.reduce((s, p) => s + p[k]!, 0) / Math.max(1, gl.length)) as V3;
  let L = 0, a = clav[0]!, b = clav[0]!;
  for (let i = 0; i < clav.length; i += 2) for (let j = i + 1; j < clav.length; j += 2) {
    const v = D(clav[i]!, clav[j]!);
    if (v > L) { L = v; a = clav[i]!; b = clav[j]!; }
  }
  const SC = (Math.abs(a[0]!) < Math.abs(b[0]!) ? a : b) as V3, CL = (SC === a ? b : a) as V3;
  const top = Math.max(...scap.map((p) => p[1]!));
  const acr = scap.filter((p) => p[1]! > top - 0.015 && sg * p[0]! > sg * G[0] - 0.03);
  let F = acr[0] ?? G;
  for (const p of acr) if (D(p, CL) < D(F, CL)) F = p;
  // Coarse rib distance field over the blade's reach, for the pose search.
  const box = (p: number[]) => p[1]! > G[1] - 0.26 && p[1]! < G[1] + 0.06 && sg * p[0]! > 0.02;
  const near: number[] = [];
  for (let i = 0; i < ribPts.length; i += 3) { const p = [ribPts[i]!, ribPts[i + 1]!, ribPts[i + 2]!]; if (box(p)) near.push(...p); }
  const ribField = makeDistanceField(near, 0.04, 0.003);
  // Back-skin check on the dorsal blade only (behind the glenoid): lateral
  // points next to the armpit read a flipped whole-body sign.
  const dorsal = scap.filter((p) => p[2]! < G[2] - DORSAL_Z_M);
  // Blade below the spine, also beside the armpit where the closest-point
  // sign flips: checked by ray parity (as the shoulder test does), with a
  // 1 mm margin behind each point.
  const lateral = scap.filter((p, i) => i % 3 === 0 && p[1]! < G[1] - 0.03);
  const upper = scap.filter((p, i) => i % 3 === 0 && p[1]! >= G[1] - 0.03);
  return { sg, scap, dorsal, sample: dorsal.filter((_, i) => i % 6 === 0), lateral, upper, clav, ribs, ribField, G, SC, CL, F, L };
}

type Eval = { gap: number; poke: number };
export type PokeAt = V3;
function evalPose(g: SideGeo, sdf: ReturnType<typeof makeMeshSdf>, R: M3, t: V3, pts = g.sample, stopAt = Infinity, exact = false): Eval & { at: V3 } {
  const T = (p: ArrayLike<number>): V3 => {
    const v = ap(R, [p[0]! - g.G[0], p[1]! - g.G[1], p[2]! - g.G[2]]);
    return [v[0] + g.G[0] + t[0], v[1] + g.G[1] + t[1], v[2] + g.G[2] + t[2]];
  };
  let gap = Infinity, poke = -Infinity, at: V3 = [0, 0, 0];
  // Gap over every blade vertex (field lookups are cheap), poke over `pts`.
  for (let i = 0; i < g.scap.length; i += exact ? 1 : 3) {
    const q = T(g.scap[i]!);
    gap = Math.min(gap, exact ? g.ribs.nearest(q[0], q[1], q[2], 0.06) : g.ribField(q[0], q[1], q[2]));
  }
  for (const p of pts) {
    const q = T(p);
    const d = sdf(q[0], q[1], q[2], exact ? undefined : 3).d;
    if (Number.isFinite(d) && d > poke) { poke = d; at = q; }
    if (poke > stopAt) break;
  }
  return { gap, poke, at };
}

/** Exact ray-parity poke (the shoulder test's rule: outside when an even
 *  number of skin crossings lie both in +z and in −z), on the skin
 *  triangles whose (x, y) box overlaps `box`; poke = z distance to the
 *  nearest crossing, 0 inside. */
export function skinParityPoke(skin: MakeHumanSkinData, box: [number, number, number, number]) {
  const X = skin.positions, T = skin.indices, tris: number[] = [];
  for (let t = 0; t < T.length; t += 3) {
    const a = T[t]! * 3, b = T[t + 1]! * 3, c = T[t + 2]! * 3;
    if (Math.max(X[a]!, X[b]!, X[c]!) < box[0] || Math.min(X[a]!, X[b]!, X[c]!) > box[1]) continue;
    if (Math.max(X[a + 1]!, X[b + 1]!, X[c + 1]!) < box[2] || Math.min(X[a + 1]!, X[b + 1]!, X[c + 1]!) > box[3]) continue;
    tris.push(a, b, c);
  }
  return (x: number, y: number, z: number): number => {
    let above = 0, below = 0, best = Infinity;
    for (let t = 0; t < tris.length; t += 3) {
      const i = tris[t]!, j = tris[t + 1]!, k = tris[t + 2]!;
      if (x < Math.min(X[i]!, X[j]!, X[k]!) || x > Math.max(X[i]!, X[j]!, X[k]!) || y < Math.min(X[i + 1]!, X[j + 1]!, X[k + 1]!) || y > Math.max(X[i + 1]!, X[j + 1]!, X[k + 1]!)) continue;
      const d = (X[j + 1]! - X[k + 1]!) * (X[i]! - X[k]!) + (X[k]! - X[j]!) * (X[i + 1]! - X[k + 1]!);
      if (Math.abs(d) < 1e-14) continue;
      const l0 = ((X[j + 1]! - X[k + 1]!) * (x - X[k]!) + (X[k]! - X[j]!) * (y - X[k + 1]!)) / d;
      const l1 = ((X[k + 1]! - X[i + 1]!) * (x - X[k]!) + (X[i]! - X[k]!) * (y - X[k + 1]!)) / d;
      const l2 = 1 - l0 - l1;
      if (l0 < 0 || l1 < 0 || l2 < 0) continue;
      const zz = l0 * X[i + 2]! + l1 * X[j + 2]! + l2 * X[k + 2]!;
      if (zz > z) above++; else below++;
      best = Math.min(best, Math.abs(zz - z));
    }
    return above % 2 === 1 || below % 2 === 1 || !Number.isFinite(best) ? 0 : best;
  };
}

export function computeScapulaSeat(skin: MakeHumanSkinData, bones: SkeletonData, arm: ArmChainSeat): ScapulaSeat {
  const sdf = makeMeshSdf(skin.positions, skin.indices, skin.normals, 0.01);
  const parity = { left: skinParityPoke(skin, [0.04, 0.26, 0.98, 1.42]), right: skinParityPoke(skin, [-0.26, -0.04, 0.98, 1.42]) };
  const geo = { left: sideGeo(bones, arm, "left"), right: sideGeo(bones, arm, "right") };
  const deg = Math.PI / 180;
  const pose = (g: SideGeo, rx: number, ry: number, rz: number) => euler(rx * deg, g.sg * ry * deg, g.sg * rz * deg);
  // Score: the gap band (hard), then how far the blade reaches the back skin.
  // Pattern search from a few seeds, steps 2.5° → 1.25°.
  type Pose = { rx: number; ry: number; rz: number; tz: number; v: number };

  const inRange = (p: Pose) => Math.abs(p.rx) <= 15 && p.ry >= -10 && p.ry <= 30 && Math.abs(p.rz) <= 25 && p.tz >= 0 && p.tz <= SCAP_GLENOID_SHIFT_MAX_M;
  const search = (f: (rx: number, ry: number, rz: number, tz: number) => number, start: Omit<Pose, "v">[], steps: number[]) => {
    let best: Pose | null = null;
    for (const s0 of start) {
      let cur: Pose = { ...s0, v: f(s0.rx, s0.ry, s0.rz, s0.tz) };
      for (const st of steps) {
        for (let it = 0; it < 24; it++) {
          let moved = false;
          for (const [k, d] of [["rx", st], ["rx", -st], ["ry", st], ["ry", -st], ["rz", st], ["rz", -st], ["tz", SCAP_GLENOID_SHIFT_MAX_M / 2], ["tz", -SCAP_GLENOID_SHIFT_MAX_M / 2]] as const) {
            const c = { ...cur, [k]: cur[k] + d } as Pose;
            if (!inRange(c)) continue;
            c.v = f(c.rx, c.ry, c.rz, c.tz);
            if (c.v < cur.v - 1e-6) { cur = c; moved = true; }
          }
          if (!moved) break;
        }
      }
      if (!best || cur.v < best.v) best = cur;
    }
    return best!;
  };
  // Per side (the TARO girdle is not exactly symmetric to the MH back): a
  // coarse grid, then a pattern search from its three best poses.
  const refine = (g: SideGeo) => {
    const one = (rx: number, ry: number, rz: number, tz: number) => {
      const R = pose(g, rx, ry, rz);
      const e = evalPose(g, sdf, R, [0, 0, tz], g.sample, 0.03);
      // Lower lateral blade (beside the armpit) outside by ray parity.
      let lat = 0;
      for (const p of g.lateral) {
        const v = ap(R, [p[0]! - g.G[0], p[1]! - g.G[1], p[2]! - g.G[2]]);
        lat = Math.max(lat, (g.sg > 0 ? parity.left : parity.right)(v[0] + g.G[0], v[1] + g.G[1], v[2] + g.G[2] + tz - 0.001));
      }
      // Spine / acromion: subcutaneous, so kept one skin thickness inside
      // (SCAP_SKIN_M, checked as if the point sat that much further back).
      for (const p of g.upper) {
        const v = ap(R, [p[0]! - g.G[0], p[1]! - g.G[1], p[2]! - g.G[2]]);
        lat = Math.max(lat, (g.sg > 0 ? parity.left : parity.right)(v[0] + g.G[0], v[1] + g.G[1], v[2] + g.G[2] + tz - SCAP_SKIN_M));
      }
      return Math.max(e.poke, lat) + 10 * (Math.max(0, SCAP_RIB_GAP_MIN_M + GAP_SEARCH_MARGIN_M - e.gap) + Math.max(0, e.gap - SCAP_RIB_GAP_MAX_M + GAP_SEARCH_MARGIN_M));
    };
    const grid: Pose[] = [];
    for (let rx = -10; rx <= 5; rx += 5) for (let ry = -5; ry <= 25; ry += 5) for (let rz = -20; rz <= 20; rz += 5) for (const tz of [SCAP_GLENOID_SHIFT_MAX_M])
      grid.push({ rx, ry, rz, tz, v: one(rx, ry, rz, tz) });
    grid.sort((p, q) => p.v - q.v);
    return search(one, grid.slice(0, 3), [2.5, 1.25]);
  };
  const side = (g: SideGeo): ScapulaSideSeat => {
    const bs = refine(g);
    const R = pose(g, bs.rx, bs.ry, bs.rz);
    const t: V3 = [0, 0, bs.tz];
    const before = evalPose(g, sdf, [1, 0, 0, 0, 1, 0, 0, 0, 1], [0, 0, 0], g.dorsal, Infinity, true);
    const after = evalPose(g, sdf, R, t, g.dorsal, Infinity, true);
    const Fv = ap(R, [g.F[0]! - g.G[0], g.F[1]! - g.G[1], g.F[2]! - g.G[2]]);
    const F2: V3 = [Fv[0] + g.G[0] + t[0], Fv[1] + g.G[1] + t[1], Fv[2] + g.G[2] + t[2]];
    const u: V3 = [g.CL[0] - g.SC[0], g.CL[1] - g.SC[1], g.CL[2] - g.SC[2]];
    const v: V3 = [F2[0] - g.SC[0], F2[1] - g.SC[1], F2[2] - g.SC[2]];
    const lu = Math.hypot(...u), lv = Math.hypot(...v);
    const Rc = alignRot([u[0] / lu, u[1] / lu, u[2] / lu], [v[0] / lv, v[1] / lv, v[2] / lv]);
    const want = (lv - AC_JOINT_SPACE_M) / lu;
    const s = Math.max(1, Math.min(CLAVICLE_MAX_LEN_M / g.L, want));
    const tip: V3 = [g.SC[0] + s * (v[0] / lv) * lu, g.SC[1] + s * (v[1] / lv) * lu, g.SC[2] + s * (v[2] / lv) * lu];
    return {
      G: g.G, R, t, SC: g.SC, Rc, s,
      gapBefore: before.gap, gapAfter: after.gap, pokeBefore: before.poke, pokeAfter: after.poke,
      acBefore: D(g.CL, g.F), acAfter: D(tip, F2), clavLen: g.L * s,
      angles: [bs.rx, bs.ry * g.sg, bs.rz * g.sg],
      pokeAt: after.at,
      scapPts: g.scap.filter((_, i) => i % 2 === 0).flat(), clavPts: g.clav.flat(),
    };
  };
  return { left: side(geo.left), right: side(geo.right) };
}

export function applyScapulaSeatToSkeleton(bones: SkeletonData, seat: ScapulaSeat): SkeletonData {
  const out = new Float32Array(bones.positions);
  for (const b of bones.catalog) {
    const m = /^(left|right) (scapula|clavicle)$/.exec(b.english);
    if (!m) continue;
    const s = m[1] === "left" ? seat.left : seat.right;
    for (let i = 0; i < b.verts; i++) {
      const k = (b.v0 + i) * 3;
      const q = m[2] === "scapula" ? scapulaPoint(s, out.subarray(k, k + 3)) : claviclePoint(s, out.subarray(k, k + 3));
      out[k] = q[0]; out[k + 1] = q[1]; out[k + 2] = q[2];
    }
  }
  return { ...bones, positions: out };
}

/**
 * Muscles that follow the re-seated bones. Measured on the integrated chain,
 * the trunk and rotator-cuff muscles already lie on the re-seated scapula
 * and clavicle (serratus, rhomboids, levator, trapezius, subclavius, SCM all
 * gain contact), so dragging them along would tear them. Only the deltoid
 * (acromion + lateral clavicle origin) and the clavicular head of pectoralis
 * major are left behind by the clavicle move, so only they follow.
 */
export const GIRDLE_FOLLOW: Record<string, { scap: boolean; clav: boolean; fade: number }> = {
  deltoid: { scap: true, clav: true, fade: FOLLOW_FADE_DELTOID_M },
  pectoralis_major: { scap: false, clav: true, fade: FOLLOW_FADE_PEC_M },
};
export const GIRDLE_FOLLOW_RE = /^(deltoid|pectoralis_major)_([lr])$/;

function smooth01(t: number) {
  const x = Math.max(0, Math.min(1, t));
  return x * x * (3 - 2 * x);
}
export function followWeight(d: number, fade: number) {
  return 1 - smooth01((d - FOLLOW_NEAR_M) / fade);
}

export function applyScapulaSeatToMuscles(data: MusclesData, seat: ScapulaSeat): MusclesData {
  const out = new Float32Array(data.positions);
  const reach = FOLLOW_NEAR_M + Math.max(...Object.values(GIRDLE_FOLLOW).map((f) => f.fade));
  const field = (p: number[]) => makeDistanceField(p, reach, 0.008);
  const grids = {
    l: { s: field(seat.left.scapPts), c: field(seat.left.clavPts) },
    r: { s: field(seat.right.scapPts), c: field(seat.right.clavPts) },
  };
  for (const e of data.catalog) {
    const m = GIRDLE_FOLLOW_RE.exec(e.id);
    if (!m) continue;
    const s = m[2] === "l" ? seat.left : seat.right, g = grids[m[2] as "l" | "r"];
    for (let i = 0; i < e.verts; i++) {
      const k = (e.v0 + i) * 3;
      const p = [data.positions[k]!, data.positions[k + 1]!, data.positions[k + 2]!];
      const f = GIRDLE_FOLLOW[m[1]!]!;
      const ws = f.scap ? followWeight(g.s(p[0]!, p[1]!, p[2]!), f.fade) : 0;
      const wc = f.clav ? followWeight(g.c(p[0]!, p[1]!, p[2]!), f.fade) : 0;
      if (ws <= 0 && wc <= 0) continue;
      const qs = scapulaPoint(s, p), qc = claviclePoint(s, p);
      const n = Math.max(1, ws + wc);
      for (let j = 0; j < 3; j++) out[k + j] = p[j]! + (ws * (qs[j]! - p[j]!) + wc * (qc[j]! - p[j]!)) / n;
    }
  }
  return { ...data, positions: out };
}
