/**
 * Display-time seat of the official TARO leg bones inside the MakeHuman
 * (ANSUR II female) leg skin, the bone counterpart of the muscle seat in
 * leg-pose-seat.ts.
 *
 * Measured before (legs/after-* of the first pass): ~3370 leg-bone verts
 * were at or through the skin, up to 26.6 mm — the posterior femoral
 * condyles and the tibial plateau behind the popliteal skin, the distal
 * fibula, the greater trochanter and the toe tips. The packed knee sat
 * ~30–45 mm posterior of the MH knee (anterior tibia ~36 mm under the
 * shin skin while the condyles stood out of the back of the knee).
 *
 * Steps, none of which reshapes a bone beyond the last, local one:
 *  1. Thigh: one rigid rotation per side of femur + patella (+ the
 *     shank, which follows) about the femoral head centre, so the
 *     acetabular contact is kept. Two angles (flexion, ab/adduction),
 *     fitted by coordinate descent to minimise the squared shortfall of
 *     the knee/shank bones against their clearance targets below. The
 *     shank rotation is re-fitted after it (talus → seated ankle).
 *  2. Toes: one rigid rotation per toe ray (proximal + middle + distal
 *     phalanx) about its MTP joint, pitch and yaw within ±20°, fitted
 *     the same way into the MH toe sleeve.
 *  3. Residual: per bone, a tapered (cone, slope LEG_CLEARANCE_SLOPE)
 *     inward field along the local skin normal for verts still closer
 *     than BONE_MIN_CLEARANCE_M to the skin. This is the only step that
 *     changes a bone's shape; its peak is logged (max_push_mm).
 *
 * Clearance targets (soft, used by the rigid fits; the hard floor is
 * BONE_MIN_CLEARANCE_M everywhere):
 *  - anterior tibia, mid-shin: Amato, Saleh & Benitti 2021, Phlebology
 *    36(8):651–658, doi:10.1177/02683555211002340 — ultrasound, women
 *    without lipedema (control group), pre-tibial dermis + subcutis
 *    8.30 mm (R) and 8.45 mm (L); mean 8.375 mm.
 *  - medial supramalleolar: same study, 6.09 mm (R), 6.6 mm (L); mean
 *    6.345 mm.
 *  - patella, femoral condyles, fibula, toes: no cited female value in
 *    our sources → BONE_MIN_CLEARANCE_M (a display floor, not tissue).
 */
import type { MakeHumanSkinData } from "./mh-skin.ts";
import type { SkeletonData } from "./bp3d-bones.ts";
import {
  KNEE_Y_M,
  MALLEOLUS_Y_M,
  LEG_CLEARANCE_SLOPE,
  coneDilate,
  legBonePiece,
  poseLegBonePoint,
  rotateAbout,
  shankRotation,
  sideSkinIndex,
  legSkinDistance,
  type LegSkinIndex,
  type LegPoseSeat,
  type LegSideSeat,
  type Side,
} from "./leg-pose-seat.ts";

/** Hard floor: every leg-bone vertex at least this far inside the skin. */
export const BONE_MIN_CLEARANCE_M = 0.001;
/** Target used by the residual field (floor + 0.5 mm so the floor holds after smoothing). */
const BONE_FIELD_TARGET_M = BONE_MIN_CLEARANCE_M + 0.0005;
/** Amato, Saleh & Benitti 2021 (control women): pre-tibial 8.30 / 8.45 mm. */
export const AMATO_PRETIBIAL_M = (0.0083 + 0.00845) / 2;
/** Amato, Saleh & Benitti 2021 (control women): medial supramalleolar 6.09 / 6.6 mm. */
export const AMATO_SUPRAMALLEOLAR_M = (0.00609 + 0.0066) / 2;
const TOE_MAX_RAD = (20 * Math.PI) / 180;
const HIP_MAX_RAD = (15 * Math.PI) / 180;
const BONE_FIELD_PASSES = 5;

type Piece = "thigh" | "shank" | "foot";

/** Soft clearance target for a bone vertex (see header). */
export function boneClearanceTarget(
  english: string, side: Side, y: number, nx: number, nz: number,
): number {
  if (/tibia/i.test(english)) {
    const medial = (side === "L" ? -nx : nx) > 0.5;
    if (nz > 0.5 && y > MALLEOLUS_Y_M + 0.06 && y < KNEE_Y_M - 0.06) return AMATO_PRETIBIAL_M;
    if (medial && y > MALLEOLUS_Y_M - 0.01 && y < MALLEOLUS_Y_M + 0.06) return AMATO_SUPRAMALLEOLAR_M;
  }
  return BONE_MIN_CLEARANCE_M;
}

type Sample = { x: number; y: number; z: number; piece: Piece; english: string };

function shortfall(index: LegSkinIndex, side: Side, english: string, x: number, y: number, z: number): number {
  const h = legSkinDistance(index, x, y, z, 3, 0.035);
  if (!h) return 0;
  const c = boneClearanceTarget(english, side, y, h.nx, h.nz);
  return Math.max(0, h.d + c);
}

/** Femoral head centre: centroid of the most medial cap of the proximal femur. */
function femoralHeadCentre(skel: SkeletonData, side: Side): [number, number, number] | null {
  const sgn = side === "L" ? 1 : -1;
  const b = skel.catalog.find((e) => e.joint === "hip" + side && /femur/i.test(e.english));
  if (!b) return null;
  let top = -Infinity;
  for (let i = 0; i < b.verts; i++) top = Math.max(top, skel.positions[(b.v0 + i) * 3 + 1]!);
  let minLat = Infinity;
  for (let i = 0; i < b.verts; i++) {
    const o = (b.v0 + i) * 3;
    if (skel.positions[o + 1]! < top - 0.06) continue;
    minLat = Math.min(minLat, skel.positions[o]! * sgn);
  }
  let sx = 0, sy = 0, sz = 0, n = 0;
  for (let i = 0; i < b.verts; i++) {
    const o = (b.v0 + i) * 3;
    if (skel.positions[o + 1]! < top - 0.06 || skel.positions[o]! * sgn > minLat + 0.045) continue;
    sx += skel.positions[o]!; sy += skel.positions[o + 1]!; sz += skel.positions[o + 2]!; n++;
  }
  return n ? [sx / n, sy / n, sz / n] : null;
}

/** Packed talus centroid (the shank rotation's moving point). */
function talusCentre(skel: SkeletonData, side: Side): [number, number, number] {
  let sx = 0, sy = 0, sz = 0, n = 0;
  for (const b of skel.catalog) {
    if (b.joint !== "ankle" + side || !/talus/i.test(b.english)) continue;
    for (let i = 0; i < b.verts; i++) {
      const o = (b.v0 + i) * 3;
      sx += skel.positions[o]!; sy += skel.positions[o + 1]!; sz += skel.positions[o + 2]!; n++;
    }
  }
  return [sx / n, sy / n, sz / n];
}

function tibiaTop(skel: SkeletonData, side: Side): [number, number, number] {
  let top = -Infinity;
  const b = skel.catalog.find((e) => e.joint === "knee" + side && /tibia/i.test(e.english))!;
  for (let i = 0; i < b.verts; i++) top = Math.max(top, skel.positions[(b.v0 + i) * 3 + 1]!);
  let sx = 0, sz = 0, n = 0;
  for (let i = 0; i < b.verts; i++) {
    const o = (b.v0 + i) * 3;
    if (skel.positions[o + 1]! < top - 0.02) continue;
    sx += skel.positions[o]!; sz += skel.positions[o + 2]!; n++;
  }
  return [sx / n, top, sz / n];
}

/** Rotate unit-free (axis, angle) pairs: flexion about +X, ab/adduction about +Z. */
function hipFromAngles(pivot: [number, number, number], flex: number, abd: number) {
  // Compose R = Rz(abd)·Rx(flex) and express it as one axis–angle.
  const cx = Math.cos(flex), sx = Math.sin(flex), cz = Math.cos(abd), sz = Math.sin(abd);
  const m = [
    [cz, -sz * cx, sz * sx],
    [sz, cz * cx, -cz * sx],
    [0, sx, cx],
  ];
  const tr = m[0]![0]! + m[1]![1]! + m[2]![2]!;
  const angle = Math.acos(Math.max(-1, Math.min(1, (tr - 1) / 2)));
  let ax = m[2]![1]! - m[1]![2]!, ay = m[0]![2]! - m[2]![0]!, az = m[1]![0]! - m[0]![1]!;
  const l = Math.hypot(ax, ay, az);
  if (l < 1e-12) return { pivot, axis: [1, 0, 0] as [number, number, number], angle: 0 };
  ax /= l; ay /= l; az /= l;
  return { pivot, axis: [ax, ay, az] as [number, number, number], angle };
}

/** Coordinate descent over a small parameter vector (radians), bounded. */
function descend(f: (p: number[]) => number, dims: number, bound: number): { p: number[]; e: number } {
  const p = new Array<number>(dims).fill(0);
  let e = f(p);
  for (const step of [0.07, 0.035, 0.0175, 0.0087, 0.0044]) {
    let improved = true;
    for (let it = 0; it < 8 && improved; it++) {
      improved = false;
      for (let d = 0; d < dims; d++) {
        for (const sgn of [1, -1]) {
          const q = p.slice();
          q[d] = Math.max(-bound, Math.min(bound, q[d]! + sgn * step));
          const eq = f(q);
          if (eq < e - 1e-12) { e = eq; p.splice(0, dims, ...q); improved = true; }
        }
      }
    }
  }
  return { p, e };
}

export type LegBoneSeatLog = {
  hip_deg: Record<Side, { flexion: number; abduction: number }>;
  toe_rays: number;
  /** Peak tapered push (shape change) per side, mm. */
  max_push_mm: Record<Side, number>;
  /** Leg-bone verts closer than BONE_MIN_CLEARANCE_M to (or outside) the skin. */
  inside_floor_violations: Record<Side, number>;
  /** Of the soft cited targets: verts that reach them / verts they apply to. */
  cited_met: Record<Side, { met: number; of: number }>;
};

/** Fit the thigh rotation (and re-fit the shank) in place on `seat`. */
export function fitLegHips(skel: SkeletonData, seat: LegPoseSeat, indices: Record<Side, LegSkinIndex>): Record<Side, { flexion: number; abduction: number }> {
  const out = {} as Record<Side, { flexion: number; abduction: number }>;
  for (const side of ["L", "R"] as const) {
    const s = seat[side];
    const head = femoralHeadCentre(skel, side);
    if (!head) { out[side] = { flexion: 0, abduction: 0 }; continue; }
    const pivot0 = tibiaTop(skel, side);
    const talus0 = talusCentre(skel, side);
    const samples: Sample[] = [];
    for (const b of skel.catalog) {
      const pc = legBonePiece(b.joint, b.english);
      if (!pc || pc.side !== side || pc.piece === "foot") continue;
      for (let i = 0; i < b.verts; i += 3) {
        const o = (b.v0 + i) * 3;
        const y = skel.positions[o + 1]!;
        if (pc.piece === "thigh" && y > head[1] - 0.12 && !/patella/i.test(b.english)) continue;
        samples.push({ x: skel.positions[o]!, y, z: skel.positions[o + 2]!, piece: pc.piece, english: b.english });
      }
    }
    const trial = (p: number[]): LegSideSeat => {
      const hip = hipFromAngles(head, p[0]!, p[1]!);
      const pv = rotateAbout(pivot0[0], pivot0[1], pivot0[2], hip.pivot, hip.axis, hip.angle);
      const tl = rotateAbout(talus0[0], talus0[1], talus0[2], hip.pivot, hip.axis, hip.angle);
      const sh = shankRotation(pv, tl, s.foot.dst);
      return { ...s, hip, pivot: pv, axis: sh.axis, angle: sh.angle };
    };
    const energy = (p: number[]) => {
      const t = trial(p);
      let e = 0;
      for (const q of samples) {
        const r = poseLegBonePoint(t, q.piece, q.x, q.y, q.z);
        const v = shortfall(indices[side], side, q.english, r[0], r[1], r[2]);
        e += v * v;
      }
      return e;
    };
    const best = descend(energy, 2, HIP_MAX_RAD);
    seat[side] = trial(best.p);
    out[side] = { flexion: (best.p[0]! * 180) / Math.PI, abduction: (best.p[1]! * 180) / Math.PI };
  }
  return out;
}

const TOE_RE = /(big|second|third|fourth|little) toe/i;

/** Per toe ray, rigid rotation about the MTP joint into the MH toe sleeve. Returns rays fitted. */
function seatToeRays(skel: SkeletonData, pos: Float32Array, indices: Record<Side, LegSkinIndex>): number {
  const rays = new Map<string, { side: Side; bones: { v0: number; verts: number; english: string }[] }>();
  for (const b of skel.catalog) {
    const m = /^ball(L|R)$/.exec(b.joint);
    const t = TOE_RE.exec(b.english);
    if (!m || !t || !/phalanx/i.test(b.english)) continue;
    const k = m[1] + t[1]!.toLowerCase();
    let r = rays.get(k);
    if (!r) rays.set(k, (r = { side: m[1] as Side, bones: [] }));
    r.bones.push({ v0: b.v0, verts: b.verts, english: b.english });
  }
  let n = 0;
  for (const ray of rays.values()) {
    const ids: number[] = [];
    for (const b of ray.bones) for (let i = 0; i < b.verts; i++) ids.push(b.v0 + i);
    const prox = ray.bones.find((b) => /proximal/i.test(b.english));
    const dist = ray.bones.find((b) => /distal/i.test(b.english)) ?? ray.bones[ray.bones.length - 1]!;
    if (!prox) continue;
    const cen = (b: { v0: number; verts: number }) => {
      let x = 0, y = 0, z = 0;
      for (let i = 0; i < b.verts; i++) { const o = (b.v0 + i) * 3; x += pos[o]!; y += pos[o + 1]!; z += pos[o + 2]!; }
      return [x / b.verts, y / b.verts, z / b.verts] as const;
    };
    const P = cen(prox), D = cen(dist);
    let ux = D[0] - P[0], uy = D[1] - P[1], uz = D[2] - P[2];
    const ul = Math.hypot(ux, uy, uz) || 1;
    ux /= ul; uy /= ul; uz /= ul;
    // MTP pivot: base of the proximal phalanx (its most proximal 3 mm along the ray).
    let minA = Infinity;
    for (let i = 0; i < prox.verts; i++) {
      const o = (prox.v0 + i) * 3;
      minA = Math.min(minA, (pos[o]! - P[0]) * ux + (pos[o + 1]! - P[1]) * uy + (pos[o + 2]! - P[2]) * uz);
    }
    let bx = 0, by = 0, bz = 0, bn = 0;
    for (let i = 0; i < prox.verts; i++) {
      const o = (prox.v0 + i) * 3;
      const a = (pos[o]! - P[0]) * ux + (pos[o + 1]! - P[1]) * uy + (pos[o + 2]! - P[2]) * uz;
      if (a > minA + 0.003) continue;
      bx += pos[o]!; by += pos[o + 1]!; bz += pos[o + 2]!; bn++;
    }
    const pivot: [number, number, number] = [bx / bn, by / bn, bz / bn];
    // pitch axis: horizontal, perpendicular to the ray; yaw axis: vertical.
    let px = uz, pz = -ux;
    const pl = Math.hypot(px, pz) || 1;
    px /= pl; pz /= pl;
    const pitchAxis: [number, number, number] = [px, 0, pz];
    const yawAxis: [number, number, number] = [0, 1, 0];
    const index = indices[ray.side];
    const base = ids.map((v) => [pos[v * 3]!, pos[v * 3 + 1]!, pos[v * 3 + 2]!] as const);
    const sub = base.filter((_, k) => k % 2 === 0);
    const tx = (p: number[], q: readonly [number, number, number] | readonly number[]) => {
      const a = rotateAbout(q[0]!, q[1]!, q[2]!, pivot, pitchAxis, p[0]!);
      return rotateAbout(a[0], a[1], a[2], pivot, yawAxis, p[1]!);
    };
    const energy = (p: number[]) => {
      let e = 0;
      for (const q of sub) {
        const r = tx(p, q);
        const v = shortfall(index, ray.side, "toe", r[0], r[1], r[2]);
        e += v * v;
      }
      return e;
    };
    const best = descend(energy, 2, TOE_MAX_RAD);
    if (best.p[0] === 0 && best.p[1] === 0) continue;
    for (let k = 0; k < ids.length; k++) {
      const r = tx(best.p, base[k]!);
      const o = ids[k]! * 3;
      pos[o] = r[0]; pos[o + 1] = r[1]; pos[o + 2] = r[2];
    }
    n++;
  }
  return n;
}

/** Leg bones of one side (vertex ranges) that the residual field may move. */
function legBones(skel: SkeletonData, side: Side) {
  return skel.catalog.filter((b) => {
    const pc = legBonePiece(b.joint, b.english);
    return pc && pc.side === side;
  });
}

/**
 * Toe rays, then the tapered residual field, on an already posed
 * skeleton (applyLegPoseSeatToSkeleton). Returns a new skeleton.
 */
export function seatLegBonesUnderSkin(
  posed: SkeletonData,
  skin: MakeHumanSkinData,
  indices: Record<Side, LegSkinIndex>,
  hipDeg: Record<Side, { flexion: number; abduction: number }>,
): { skeleton: SkeletonData; log: LegBoneSeatLog } {
  void skin;
  const pos = new Float32Array(posed.positions);
  const log: LegBoneSeatLog = {
    hip_deg: hipDeg,
    toe_rays: seatToeRays(posed, pos, indices),
    max_push_mm: { L: 0, R: 0 },
    inside_floor_violations: { L: 0, R: 0 },
    cited_met: { L: { met: 0, of: 0 }, R: { met: 0, of: 0 } },
  };
  for (const side of ["L", "R"] as const) {
    const index = indices[side];
    for (const b of legBones(posed, side)) {
      const n = b.verts;
      const px = new Float32Array(n), py = new Float32Array(n), pz = new Float32Array(n);
      for (let k = 0; k < n; k++) {
        const o = (b.v0 + k) * 3;
        px[k] = pos[o]!; py[k] = pos[o + 1]!; pz[k] = pos[o + 2]!;
      }
      const nx = new Float32Array(n), ny = new Float32Array(n), nz = new Float32Array(n);
      const need = new Float32Array(n);
      for (let pass = 0; pass < BONE_FIELD_PASSES; pass++) {
        let any = false;
        for (let k = 0; k < n; k++) {
          const h = legSkinDistance(index, px[k]!, py[k]!, pz[k]!, 3, 0.035);
          need[k] = 0;
          if (!h) continue;
          nx[k] = h.nx; ny[k] = h.ny; nz[k] = h.nz;
          need[k] = Math.max(0, h.d + BONE_FIELD_TARGET_M);
          if (need[k]! > 1e-4) any = true;
        }
        if (!any) break;
        const push = coneDilate(px, py, pz, need, LEG_CLEARANCE_SLOPE, 0.004);
        for (let k = 0; k < n; k++) {
          const p = push[k]!;
          if (p <= 0) continue;
          if (p * 1000 > log.max_push_mm[side]) log.max_push_mm[side] = p * 1000;
          px[k] = px[k]! - nx[k]! * p;
          py[k] = py[k]! - ny[k]! * p;
          pz[k] = pz[k]! - nz[k]! * p;
        }
      }
      for (let k = 0; k < n; k++) {
        const o = (b.v0 + k) * 3;
        pos[o] = px[k]!; pos[o + 1] = py[k]!; pos[o + 2] = pz[k]!;
        const h = legSkinDistance(index, px[k]!, py[k]!, pz[k]!, 3);
        if (!h) continue;
        if (h.d > -BONE_MIN_CLEARANCE_M) log.inside_floor_violations[side]++;
        const c = boneClearanceTarget(b.english, side, py[k]!, h.nx, h.nz);
        if (c > BONE_MIN_CLEARANCE_M) {
          log.cited_met[side].of++;
          if (h.d <= -c) log.cited_met[side].met++;
        }
      }
    }
  }
  return { skeleton: { ...posed, positions: pos }, log };
}

export function legSkinIndices(skin: MakeHumanSkinData): Record<Side, LegSkinIndex> {
  return { L: sideSkinIndex(skin, "L"), R: sideSkinIndex(skin, "R") };
}
