/**
 * Restore the official tibia–fibula relation (BodyParts3D 4.0, CC BY 4.0).
 *
 * The regional bone fit snapped the fibula with its OWN long ends onto
 * the knee→ankle line, the same line as the tibia, so in the packed
 * skeleton the fibula sat inside/medial of the tibia and level with the
 * tibial plateau. scripts/build-fibula-seat.py replays the fit on the
 * official OBJs and stores, per side, the affine that maps the packed
 * fibula to where the tibia's own map puts it (head ~15 mm below the
 * tibial top, ~29 mm lateral and ~16 mm posterior of the tibial
 * centroid — the official relation, not a new measurement).
 *
 * The muscle build seated every muscle rigidly (Kabsch) on a bone
 * displacement field, so lateral shank muscles near the misplaced
 * fibula were dragged with it (fibularis 20–28 mm, FHL ~19 mm, soleus
 * ~11 mm). scripts/build-leg-muscle-reseat.py replays that exact rigid
 * seat with the fibula fixed and stores one rigid correction per muscle
 * (public/muscles/leg-reseat.json), applied here. Rigid only: official
 * shapes are not reshaped.
 */
import type { SkeletonData } from "./bp3d-bones.ts";
import type { MusclesData } from "./bp3d-muscles.ts";

export const FIBULA_SEAT_URL = "/bones/fibula-seat.json";

export type FibulaSeat = {
  source: string;
  method: string;
  sides: Record<"L" | "R", { affine_rows: number[][]; fibula_head_below_tibial_top_mm: number }>;
};

let cached: Promise<FibulaSeat> | null = null;
export function loadFibulaSeat(url = FIBULA_SEAT_URL): Promise<FibulaSeat> {
  if (!cached) {
    cached = fetch(url).then((r) => {
      if (!r.ok) throw new Error(`fibula seat ${r.status}`);
      return r.json() as Promise<FibulaSeat>;
    });
  }
  return cached;
}

function sideOfName(english: string): "L" | "R" | null {
  if (/^left /i.test(english)) return "L";
  if (/^right /i.test(english)) return "R";
  return null;
}

function applyRows(m: number[][], x: number, y: number, z: number): [number, number, number] {
  return [
    m[0]![0]! * x + m[0]![1]! * y + m[0]![2]! * z + m[0]![3]!,
    m[1]![0]! * x + m[1]![1]! * y + m[1]![2]! * z + m[1]![3]!,
    m[2]![0]! * x + m[2]![1]! * y + m[2]![2]! * z + m[2]![3]!,
  ];
}

export function isFibula(english: string) {
  return /\bfibula\b/i.test(english);
}

export function applyFibulaSeatToSkeleton(skel: SkeletonData, seat: FibulaSeat): SkeletonData {
  const pos = new Float32Array(skel.positions);
  for (const b of skel.catalog) {
    if (!isFibula(b.english)) continue;
    const side = sideOfName(b.english);
    if (!side) continue;
    const m = seat.sides[side].affine_rows;
    for (let i = 0; i < b.verts; i++) {
      const o = (b.v0 + i) * 3;
      const r = applyRows(m, pos[o]!, pos[o + 1]!, pos[o + 2]!);
      pos[o] = r[0]; pos[o + 1] = r[1]; pos[o + 2] = r[2];
    }
  }
  return { ...skel, positions: pos };
}

export const LEG_RESEAT_URL = "/muscles/leg-reseat.json";

export type LegReseat = {
  source: string;
  method: string;
  muscles: Record<string, { R: number[][]; t: number[]; centroid_shift_mm: number }>;
};

let cachedReseat: Promise<LegReseat> | null = null;
export function loadLegReseat(url = LEG_RESEAT_URL): Promise<LegReseat> {
  if (!cachedReseat) {
    cachedReseat = fetch(url).then((r) => {
      if (!r.ok) throw new Error(`leg reseat ${r.status}`);
      return r.json() as Promise<LegReseat>;
    });
  }
  return cachedReseat;
}

/** One rigid correction per packed muscle (scripts/build-leg-muscle-reseat.py). */
export function applyLegReseatToMuscles(muscles: MusclesData, reseat: LegReseat): MusclesData {
  const pos = new Float32Array(muscles.positions);
  for (const m of muscles.catalog) {
    const c = reseat.muscles[m.id];
    if (!c) continue;
    const R = c.R, t = c.t;
    for (let i = 0; i < m.verts; i++) {
      const o = (m.v0 + i) * 3;
      const x = pos[o]!, y = pos[o + 1]!, z = pos[o + 2]!;
      pos[o] = R[0]![0]! * x + R[0]![1]! * y + R[0]![2]! * z + t[0]!;
      pos[o + 1] = R[1]![0]! * x + R[1]![1]! * y + R[1]![2]! * z + t[1]!;
      pos[o + 2] = R[2]![0]! * x + R[2]![1]! * y + R[2]![2]! * z + t[2]!;
    }
  }
  return { ...muscles, positions: pos };
}
