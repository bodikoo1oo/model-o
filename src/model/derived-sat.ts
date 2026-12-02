/**
 * Derived whole-body subcutaneous fat (SAT) layer.
 *
 * This is not atlas tissue. HuBMAP HRA v1.10 has official breast and
 * anterior-abdominal fat only (LICENSES/HUBMAP-HRA.md). The mesh built
 * here is the volume between the MakeHuman skin and the outer
 * muscle/bone (or official HRA fat) surface, offset inward by
 * min(cited female SAT for the region, local skin-to-obstacle
 * distance − 2 mm clearance). It is marked derived in the UI
 * («Підшкірний жир (розрахунковий)») and in LICENSES/DERIVED-SAT.md.
 *
 * Caps are published means, used as maxima: a vertex never thicker
 * than its region's citation, and never through muscle or bone.
 */
import * as THREE from "three";
import type { MakeHumanSkinData } from "./mh-skin.ts";
import type { MusclesData } from "./bp3d-muscles.ts";
import type { OrgansData } from "./hra-organs.ts";
import type { SkeletonData } from "./bp3d-bones.ts";
import { SKIN_BONES, type SkinJoints } from "./body-skin.ts";
import {
  CHEST_HEIGHT_MM,
  WAIST_HEIGHT_OMPHALION_MM,
  BUTTOCK_HEIGHT_MM,
  CROTCH_HEIGHT_MM,
  KNEE_HEIGHT_MIDPATELLA_MM,
} from "./body.ts";

/** Burbridge 2007, Can Assoc Radiol J 58(2):72–75. Pelvic CT, women n=148, mean gluteal-region SAT 33.2 mm. */
export const BURBRIDGE_GLUTEAL_SAT_M = 0.0332;
/** Tuğrul, Khorshid & Tunçyürek 2020, J. Human Sciences 17:900–910. Ultrasound, ventrogluteal site, 75 women, 17.04 ± 8.20 mm. */
export const TUGRUL_VENTROGLUTEAL_SAT_M = 0.01704;
/** Kim, Lim, Lee & Kim 2012, Arch Plast Surg 39(5):528–533. doi:10.5999/aps.2012.39.5.528. Abdominopelvic CT, 545 adult women, subcutaneous fat at the umbilicus (right) 24.31 ± 8.04 mm. */
export const KIM_ABDOMEN_UMBILICUS_SAT_M = 0.02431;
/**
 * Akyer, Adıgüzel, Sabir, Akdoğan, Yılmaz & Yonguç 2014, Anatomy 8:2–6.
 * doi:10.2399/ana.14.037. Ultrasound, 50 women aged 20–70. Means (mm):
 * triceps 13.6, biceps 6.6, subscapular 7.5, suprailiac 14.0, thigh 15.0,
 * calf 11.1, submandibular 4.6.
 */
export const AKYER_TRICEPS_SAT_M = 0.0136;
export const AKYER_BICEPS_SAT_M = 0.0066;
export const AKYER_SUBSCAPULAR_SAT_M = 0.0075;
export const AKYER_SUPRAILIAC_SAT_M = 0.0140;
export const AKYER_THIGH_SAT_M = 0.0150;
export const AKYER_CALF_SAT_M = 0.0111;
export const AKYER_SUBMANDIBULAR_SAT_M = 0.0046;
/**
 * Lewandowski, Dychała, Pisula-Lewandowska & Danel 2022, Int J Environ Res
 * Public Health 19(23):16230. doi:10.3390/ijerph192316230. Ultrasound, 58
 * normative-weight women aged 19–24, BMI 21.3. Used only for chest sites
 * Akyer did not report: pectoral 7.5 mm, mid-axillary 8.5 mm. Young
 * lean sample — a conservative cap, not an ANSUR-matched mean.
 */
export const LEWANDOWSKI_PECTORAL_SAT_M = 0.0075;
export const LEWANDOWSKI_MIDAXILLARY_SAT_M = 0.0085;

export const SAT_CLEARANCE_M = 0.002;
/** Relaxation passes of the coverage field whose 0.5 iso-line clips the sheet edge. */
export const SAT_EDGE_RELAX_PASSES = 2;
const OUTER_INSET_M = 0.0006;
const MIN_THICK_M = 0.0008;
const HASH_CELL = 0.008;
/** If the inward ray from a skin vertex meets official HRA breast /
 *  mammary tissue within this depth, the column belongs to the official
 *  mesh and derived SAT leaves it empty (overlapping shells had z-fought
 *  as dark speckles on the breast, shot 255). Official abdominal patches
 *  are thin and incomplete, so they stay in the obstacle hash as a cap
 *  only (blanking them had opened red windows on the midriff).
 *
 *  Columns the official tissue merely sits *beside* used to be blanked
 *  too (any official vertex within 20 mm), which left a bare ring round
 *  the breast in the fat-only view (polish-trunk, shot final-fat-torso).
 *  They now keep derived SAT, tapered to zero thickness at contact over
 *  OFFICIAL_FAT_BLEND_M (see officialBlendCap), and their outer sheet is
 *  drawn even at zero thickness so it meets the official shell's outline. */
export const OFFICIAL_FAT_SKIP_M = 0.020;
export const OFFICIAL_FAT_BLEND_M = 0.020;
/** Where the blend sheet meets the official shell it stops this far above it (no coplanar faces). */
export const OFFICIAL_TUCK_M = 0.0008;
/** Deepest the sheet dives; deeper official surfaces get a short lip, not a wall of long facets. */
export const OFFICIAL_TUCK_MAX_M = 0.006;

/** Outer inset (m under skin) of the derived sheet beside official breast
 *  tissue `depthM` under skin, `nearM` away: dives from the usual 0.6 mm
 *  to just above the official surface as it reaches it, so the sheet
 *  tucks onto the official outline instead of ending in a lip above it. */
export function officialTuckInset(depthM: number, nearM: number): number {
  const t = Math.min(1, Math.max(0, nearM / OFFICIAL_FAT_BLEND_M));
  const s = t * t * (3 - 2 * t);
  const tuck = Math.min(OFFICIAL_TUCK_MAX_M, Math.max(OUTER_INSET_M, depthM - OFFICIAL_TUCK_M));
  return tuck + (OUTER_INSET_M - tuck) * s;
}

/** Thickness ceiling for a column whose nearest official breast vertex is
 *  `nearM` away (ray misses it): never closer to the official shell than
 *  the SAT clearance, and a smoothstep from 0 at contact to the regional
 *  cap at OFFICIAL_FAT_BLEND_M, so the two layers meet without a step. */
export function officialBlendCap(cap: number, nearM: number): number {
  if (!Number.isFinite(nearM) || nearM >= OFFICIAL_FAT_BLEND_M) return cap;
  const t = Math.min(1, Math.max(0, nearM / OFFICIAL_FAT_BLEND_M));
  const s = t * t * (3 - 2 * t);
  return Math.max(0, Math.min(cap * s, nearM - SAT_CLEARANCE_M));
}
export const OFFICIAL_BREAST_FAT_ID_RE = /breast_fat_|mammary_|suspensory_ligament_breast_/;
/** Derived SAT opacity. 0.62 read as a window onto muscle (shot 255)
 *  and into the trochanter void (shots 257, 310). Official non-abdominal
 *  HRA fat uses 0.92; this stays slightly more open so the layer still
 *  reads as subcutis, not as opaque skin. */
export const DERIVED_SAT_OPACITY = 0.88;

export type SatRegion =
  | "gluteal"
  | "ventrogluteal"
  | "abdomen"
  | "thigh"
  | "calf"
  | "triceps"
  | "biceps"
  | "subscapular"
  | "suprailiac"
  | "submandibular"
  | "pectoral"
  | "midaxillary"
  | "none";

export const SAT_CAP_M: Record<Exclude<SatRegion, "none">, number> = {
  gluteal: BURBRIDGE_GLUTEAL_SAT_M,
  ventrogluteal: TUGRUL_VENTROGLUTEAL_SAT_M,
  abdomen: KIM_ABDOMEN_UMBILICUS_SAT_M,
  thigh: AKYER_THIGH_SAT_M,
  calf: AKYER_CALF_SAT_M,
  triceps: AKYER_TRICEPS_SAT_M,
  biceps: AKYER_BICEPS_SAT_M,
  subscapular: AKYER_SUBSCAPULAR_SAT_M,
  suprailiac: AKYER_SUPRAILIAC_SAT_M,
  submandibular: AKYER_SUBMANDIBULAR_SAT_M,
  pectoral: LEWANDOWSKI_PECTORAL_SAT_M,
  midaxillary: LEWANDOWSKI_MIDAXILLARY_SAT_M,
};

export const SAT_CAP_SOURCE: Record<Exclude<SatRegion, "none">, string> = {
  gluteal: "Burbridge 2007, Can Assoc Radiol J 58(2):72–75, female pelvic CT n=148, gluteal SAT 33.2 mm",
  ventrogluteal: "Tuğrul et al. 2020, J. Human Sciences 17:900–910, ultrasound, 75 women, ventrogluteal SAT 17.04 mm",
  abdomen: "Kim et al. 2012, Arch Plast Surg 39(5):528–533, CT, 545 women, umbilicus SAT 24.31 mm",
  thigh: "Akyer et al. 2014, Anatomy 8:2–6, ultrasound, 50 women 20–70 y, mid-thigh SAT 15.0 mm",
  calf: "Akyer et al. 2014, Anatomy 8:2–6, ultrasound, 50 women 20–70 y, calf SAT 11.1 mm",
  triceps: "Akyer et al. 2014, Anatomy 8:2–6, ultrasound, 50 women 20–70 y, triceps SAT 13.6 mm",
  biceps: "Akyer et al. 2014, Anatomy 8:2–6, ultrasound, 50 women 20–70 y, biceps SAT 6.6 mm",
  subscapular: "Akyer et al. 2014, Anatomy 8:2–6, ultrasound, 50 women 20–70 y, subscapular SAT 7.5 mm",
  suprailiac: "Akyer et al. 2014, Anatomy 8:2–6, ultrasound, 50 women 20–70 y, suprailiac SAT 14.0 mm",
  submandibular: "Akyer et al. 2014, Anatomy 8:2–6, ultrasound, 50 women 20–70 y, submandibular SAT 4.6 mm",
  pectoral: "Lewandowski et al. 2022, Int J Environ Res Public Health 19(23):16230, ultrasound, 58 women 19–24 y BMI 21.3, pectoral SAT 7.5 mm",
  midaxillary: "Lewandowski et al. 2022, Int J Environ Res Public Health 19(23):16230, ultrasound, 58 women 19–24 y BMI 21.3, mid-axillary SAT 8.5 mm",
};

export const DERIVED_SAT_ID = "derived_subcutaneous_fat";
export const DERIVED_SAT_LABEL = {
  id: DERIVED_SAT_ID,
  uk: "Підшкірний жир (розрахунковий)",
  latin: "panniculus adiposus subcutaneus (derived)",
  english: "subcutaneous fat (derived)",
  ontology: "derived · not atlas tissue",
  joint: "pelvis",
} as const;

const CHEST_Y = CHEST_HEIGHT_MM / 1000;
const WAIST_Y = WAIST_HEIGHT_OMPHALION_MM / 1000;
const BUTTOCK_Y = BUTTOCK_HEIGHT_MM / 1000;
const CROTCH_Y = CROTCH_HEIGHT_MM / 1000;
const KNEE_Y = KNEE_HEIGHT_MIDPATELLA_MM / 1000;

function primaryJoint(skin: MakeHumanSkinData, i: number): number {
  const b = i * 4;
  let best = 0;
  let w = skin.skinWeight[b]!;
  for (let k = 1; k < 4; k++) {
    const ww = skin.skinWeight[b + k]!;
    if (ww > w) {
      w = ww;
      best = k;
    }
  }
  return skin.skinIndex[b + best]!;
}

function jointName(skin: MakeHumanSkinData, i: number): (typeof SKIN_BONES)[number] {
  return SKIN_BONES[primaryJoint(skin, i)]!;
}

export function satRegionFor(
  y: number,
  x: number,
  z: number,
  nx: number,
  ny: number,
  nz: number,
  joint: string,
): SatRegion {
  void ny;
  if (joint === "head") return "none";
  if (joint.startsWith("ball") || joint.startsWith("ankle") || joint.startsWith("wrist")) return "none";
  if (joint.startsWith("elbow")) return "none";
  if (joint === "neck") return "submandibular";
  if (joint.startsWith("shoulder")) return nz < 0 || z < 0.02 ? "triceps" : "biceps";
  if (joint.startsWith("knee")) return "calf";
  if (joint.startsWith("hip")) {
    // Upper posterior hip blends into the gluteal mass.
    if (y > (CROTCH_Y + BUTTOCK_Y) / 2 && z < -0.02 && nz < -0.1) return "gluteal";
    if (y > CROTCH_Y - 0.02 && Math.abs(x) > 0.10 && z > -0.08 && z < 0.05) return "ventrogluteal";
    return "thigh";
  }

  const lateral = Math.abs(nx) > 0.55 || (Math.abs(x) > 0.12 && Math.abs(nz) < 0.4);
  const posterior = nz < -0.2 || (z < -0.02 && nz < 0);
  const anterior = nz > 0.2 || (z > 0.03 && nz > 0);

  if (y >= CHEST_Y - 0.06) {
    if (posterior) return "subscapular";
    if (lateral) return "midaxillary";
    return "pectoral";
  }
  if (y >= WAIST_Y) {
    if (posterior) return "subscapular";
    if (lateral) return "midaxillary";
    return "abdomen";
  }
  // Waist down to the gluteal fold / crotch: abdomen, flanks, gluteal mass.
  if (y >= CROTCH_Y - 0.04) {
    if (y > BUTTOCK_Y - 0.12 && y < BUTTOCK_Y + 0.14 && posterior && Math.abs(x) < 0.13 && z < -0.04) {
      return "gluteal";
    }
    if (y > BUTTOCK_Y - 0.10 && y < BUTTOCK_Y + 0.16 && Math.abs(x) >= 0.10 && z > -0.08 && z < 0.06) {
      return "ventrogluteal";
    }
    if (posterior && z < -0.02) return "gluteal";
    if (lateral) return "suprailiac";
    if (anterior) return "abdomen";
    return "suprailiac";
  }
  if (y >= KNEE_Y) return "thigh";
  return "calf";
}

export function satCapForRegion(region: SatRegion): number {
  if (region === "none") return 0;
  return SAT_CAP_M[region];
}

/** 1=torso, 2=armL, 3=armR, 4=legL, 5=legR. Hanging-arm verts sit a
 *  few millimetres lateral to the trochanter; they must not cap hip
 *  SAT (that had punched a hole in shot 310). */
export type SatPart = 1 | 2 | 3 | 4 | 5;

export function satPartForJoint(joint: string): SatPart {
  if (joint === "shoulderL" || joint === "elbowL" || joint === "wristL") return 2;
  if (joint === "shoulderR" || joint === "elbowR" || joint === "wristR") return 3;
  if (joint === "hipL" || joint === "kneeL" || joint === "ankleL" || joint === "ballL") return 4;
  if (joint === "hipR" || joint === "kneeR" || joint === "ankleR" || joint === "ballR") return 5;
  return 1;
}

type Hash = { cell: number; buckets: Map<number, number[]> };

function hashKey(x: number, y: number, z: number, cell: number) {
  const ix = Math.floor(x / cell);
  const iy = Math.floor(y / cell);
  const iz = Math.floor(z / cell);
  return (iy + 512) * 1_048_576 + (ix + 512) * 1024 + (iz + 512);
}

export function buildObstacleHash(
  chunks: { pos: Float32Array; partAt: (i: number) => SatPart }[],
): Hash {
  const cell = HASH_CELL;
  const buckets = new Map<number, number[]>();
  const push = (x: number, y: number, z: number, part: SatPart) => {
    const k = hashKey(x, y, z, cell);
    let b = buckets.get(k);
    if (!b) {
      b = [];
      buckets.set(k, b);
    }
    b.push(x, y, z, part);
  };
  for (const ch of chunks) {
    const n = Math.floor(ch.pos.length / 3);
    for (let i = 0; i < n; i++) {
      push(ch.pos[i * 3]!, ch.pos[i * 3 + 1]!, ch.pos[i * 3 + 2]!, ch.partAt(i));
    }
  }
  return { cell, buckets };
}

export function partMaskForSkinJoint(joint: string): number {
  const p = satPartForJoint(joint);
  // Shoulder girdle also sees the thorax; the hip also sees the pelvis.
  if (p === 2 || p === 3) return (1 << p) | (1 << 1);
  if (p === 4 || p === 5) return (1 << p) | (1 << 1);
  return 1 << 1;
}

/** First obstacle distance along the inward normal, or +Infinity if none in range. */
export function inwardHitDistance(
  x: number,
  y: number,
  z: number,
  nx: number,
  ny: number,
  nz: number,
  hash: Hash,
  maxM: number,
  partMask = 0x7fffffff,
): number {
  const nl = Math.hypot(nx, ny, nz) || 1;
  const ux = -nx / nl, uy = -ny / nl, uz = -nz / nl;
  let best = Infinity;
  const reach = maxM + 0.012;
  const perpMax = 0.005;
  const perpMax2 = perpMax * perpMax;
  const cell = hash.cell;
  const x1 = x + ux * reach, y1 = y + uy * reach, z1 = z + uz * reach;
  const minix = Math.min(Math.floor(x / cell), Math.floor(x1 / cell)) - 1;
  const maxix = Math.max(Math.floor(x / cell), Math.floor(x1 / cell)) + 1;
  const miniy = Math.min(Math.floor(y / cell), Math.floor(y1 / cell)) - 1;
  const maxiy = Math.max(Math.floor(y / cell), Math.floor(y1 / cell)) + 1;
  const miniz = Math.min(Math.floor(z / cell), Math.floor(z1 / cell)) - 1;
  const maxiz = Math.max(Math.floor(z / cell), Math.floor(z1 / cell)) + 1;
  for (let iy = miniy; iy <= maxiy; iy++) {
    for (let ix = minix; ix <= maxix; ix++) {
      for (let iz = miniz; iz <= maxiz; iz++) {
        const b = hash.buckets.get((iy + 512) * 1_048_576 + (ix + 512) * 1024 + (iz + 512));
        if (!b) continue;
        for (let i = 0; i < b.length; i += 4) {
          const part = b[i + 3]!;
          if (((1 << part) & partMask) === 0) continue;
          const vx = b[i]! - x, vy = b[i + 1]! - y, vz = b[i + 2]! - z;
          const along = vx * ux + vy * uy + vz * uz;
          if (along < 0.002 || along >= best || along > reach) continue;
          const perp2 = vx * vx + vy * vy + vz * vz - along * along;
          if (perp2 <= perpMax2) best = along;
        }
      }
    }
  }
  return best;
}

/** Minimum Euclidean distance to a hashed obstacle within maxM, or +Infinity. */
export function nearestObstacleDistance(
  x: number,
  y: number,
  z: number,
  hash: Hash,
  maxM: number,
  partMask = 0x7fffffff,
): number {
  const cell = hash.cell;
  const r = maxM;
  const r2 = r * r;
  let best = Infinity;
  const minix = Math.floor((x - r) / cell) - 1;
  const maxix = Math.floor((x + r) / cell) + 1;
  const miniy = Math.floor((y - r) / cell) - 1;
  const maxiy = Math.floor((y + r) / cell) + 1;
  const miniz = Math.floor((z - r) / cell) - 1;
  const maxiz = Math.floor((z + r) / cell) + 1;
  for (let iy = miniy; iy <= maxiy; iy++) {
    for (let ix = minix; ix <= maxix; ix++) {
      for (let iz = miniz; iz <= maxiz; iz++) {
        const b = hash.buckets.get((iy + 512) * 1_048_576 + (ix + 512) * 1024 + (iz + 512));
        if (!b) continue;
        for (let i = 0; i < b.length; i += 4) {
          const part = b[i + 3]!;
          if (((1 << part) & partMask) === 0) continue;
          const dx = b[i]! - x, dy = b[i + 1]! - y, dz = b[i + 2]! - z;
          const d2 = dx * dx + dy * dy + dz * dz;
          if (d2 < best && d2 <= r2) best = d2;
        }
      }
    }
  }
  return Number.isFinite(best) ? Math.sqrt(best) : Infinity;
}

function smoothScalar(values: Float32Array, indices: Uint16Array, iters: number) {
  const n = values.length;
  const acc = new Float32Array(n);
  const w = new Uint16Array(n);
  const next = new Float32Array(n);
  const tris = Math.floor(indices.length / 3);
  for (let iter = 0; iter < iters; iter++) {
    acc.fill(0);
    w.fill(0);
    for (let t = 0; t < tris; t++) {
      const a = indices[t * 3]!, b = indices[t * 3 + 1]!, c = indices[t * 3 + 2]!;
      const sa = values[a]!, sb = values[b]!, sc = values[c]!;
      acc[a] += sb + sc; w[a] += 2;
      acc[b] += sa + sc; w[b] += 2;
      acc[c] += sa + sb; w[c] += 2;
    }
    for (let i = 0; i < n; i++) {
      const ww = w[i]!;
      next[i] = ww ? 0.4 * values[i]! + 0.6 * (acc[i]! / ww) : values[i]!;
    }
    values.set(next);
  }
}

function recomputeOutwardNormals(
  pos: Float32Array,
  indices: Uint16Array,
  nrm: Float32Array,
) {
  nrm.fill(0);
  const tris = Math.floor(indices.length / 3);
  for (let t = 0; t < tris; t++) {
    const a = indices[t * 3]!, b = indices[t * 3 + 1]!, c = indices[t * 3 + 2]!;
    const ax = pos[a * 3]!, ay = pos[a * 3 + 1]!, az = pos[a * 3 + 2]!;
    const bx = pos[b * 3]!, by = pos[b * 3 + 1]!, bz = pos[b * 3 + 2]!;
    const cx = pos[c * 3]!, cy = pos[c * 3 + 1]!, cz = pos[c * 3 + 2]!;
    const nx = (by - ay) * (cz - az) - (bz - az) * (cy - ay);
    const ny = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
    const nz = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    nrm[a * 3] += nx; nrm[a * 3 + 1] += ny; nrm[a * 3 + 2] += nz;
    nrm[b * 3] += nx; nrm[b * 3 + 1] += ny; nrm[b * 3 + 2] += nz;
    nrm[c * 3] += nx; nrm[c * 3 + 1] += ny; nrm[c * 3 + 2] += nz;
  }
  const n = nrm.length / 3;
  for (let i = 0; i < n; i++) {
    const s = i * 3;
    const l = Math.hypot(nrm[s]!, nrm[s + 1]!, nrm[s + 2]!) || 1;
    nrm[s]! /= l; nrm[s + 1]! /= l; nrm[s + 2]! /= l;
  }
}

export type DerivedSatMesh = {
  positions: Float32Array;
  normals: Float32Array;
  indices: Uint32Array;
  skinIndex: Uint8Array;
  skinWeight: Float32Array;
  /** Per source-skin-vertex region (length = skin vert count). */
  regions: SatRegion[];
  /** Per source-skin-vertex cited cap (metres). */
  caps: Float32Array;
  /** Per source-skin-vertex realized thickness (metres). */
  thickness: Float32Array;
  /** Per source-skin-vertex relaxed coverage (≥ 0.5: under the drawn outer sheet). */
  cover: Float32Array;
  /** Source skin vertex count. */
  skinVerts: number;
};

export type DerivedSatBuildOpts = {
  skin: MakeHumanSkinData;
  muscles: MusclesData;
  bones?: SkeletonData | null;
  officialFat?: OrgansData | null;
  /**
   * Map each skin vertex's current y into the frame satRegionFor expects.
   * After map-last the skin is in the display frame; pass invMapY so the
   * hard chest / waist / crotch cuts stay on the same anatomical vertices
   * as the unmapped wrap (abe8ffb). Default is identity (unmapped skin).
   */
  regionY?: (y: number) => number;
};


export function satObstacleHash(
  muscles: MusclesData,
  bones?: SkeletonData | null,
  officialFat?: OrgansData | null,
): Hash {
  const musPart = new Uint8Array(muscles.positions.length / 3);
  for (const m of muscles.catalog) {
    const p = satPartForJoint(m.joint);
    for (let i = 0; i < m.verts; i++) musPart[m.v0 + i] = p;
  }
  const chunks: { pos: Float32Array; partAt: (i: number) => SatPart }[] = [
    { pos: muscles.positions, partAt: (i) => (musPart[i] || 1) as SatPart },
  ];
  if (bones) {
    const bonePart = new Uint8Array(bones.positions.length / 3);
    for (const b of bones.catalog) {
      const p = satPartForJoint(b.joint);
      for (let i = 0; i < b.verts; i++) bonePart[b.v0 + i] = p;
    }
    chunks.push({ pos: bones.positions, partAt: (i) => (bonePart[i] || 1) as SatPart });
  }
  if (officialFat) {
    chunks.push({ pos: officialFat.positions, partAt: () => 1 });
  }
  return buildObstacleHash(chunks);
}

/** Fill zero-thickness verts that are surrounded by positive SAT and
 *  still have local room under the cited cap. Isolated zeros punched
 *  windows in the trochanter band (shots 257, 310). Never exceeds
 *  local clearance, so the inner surface stays outside muscle. */
export function closeZeroThicknessIslands(
  thickness: Float32Array,
  caps: Float32Array,
  local: Float32Array,
  blocked: Uint8Array,
  indices: Uint16Array,
  passes = 8,
) {
  const n = thickness.length;
  const first = new Int32Array(n).fill(-1);
  const next: number[] = [];
  const to: number[] = [];
  const tris = Math.floor(indices.length / 3);
  const link = (a: number, b: number) => {
    next.push(first[a]!);
    to.push(b);
    first[a] = next.length - 1;
  };
  for (let t = 0; t < tris; t++) {
    const a = indices[t * 3]!, b = indices[t * 3 + 1]!, c = indices[t * 3 + 2]!;
    link(a, b); link(b, a);
    link(b, c); link(c, b);
    link(c, a); link(a, c);
  }
  const seen = new Uint32Array(n);
  let stamp = 1;
  for (let pass = 0; pass < passes; pass++) {
    const nextTh = new Float32Array(thickness);
    for (let i = 0; i < n; i++) {
      if (blocked[i] || caps[i]! < MIN_THICK_M || local[i]! < MIN_THICK_M) continue;
      if (thickness[i]! >= MIN_THICK_M) continue;
      stamp += 1;
      if (stamp > 0xfffffff0) { seen.fill(0); stamp = 1; }
      let posN = 0, posSum = 0, neigh = 0;
      for (let e = first[i]!; e !== -1; e = next[e]!) {
        const j = to[e]!;
        if (j === i || seen[j] === stamp) continue;
        seen[j] = stamp;
        neigh++;
        if (thickness[j]! >= MIN_THICK_M) {
          posN++;
          posSum += thickness[j]!;
        }
      }
      if (posN >= 2 && posN * 2 >= neigh) {
        nextTh[i] = Math.min(caps[i]!, local[i]!, posSum / posN);
      }
    }
    thickness.set(nextTh);
  }
}

export function officialBreastFatPositions(officialFat: OrgansData): Float32Array {
  const chunks: number[] = [];
  for (const o of officialFat.catalog) {
    if (!OFFICIAL_BREAST_FAT_ID_RE.test(o.id)) continue;
    for (let i = 0; i < o.verts; i++) {
      const s = (o.v0 + i) * 3;
      chunks.push(officialFat.positions[s]!, officialFat.positions[s + 1]!, officialFat.positions[s + 2]!);
    }
  }
  return new Float32Array(chunks);
}

export function buildDerivedSat(opts: DerivedSatBuildOpts): DerivedSatMesh {
  const { skin, muscles, bones, officialFat, regionY } = opts;
  const classY = regionY ?? ((y: number) => y);
  const n = skin.positions.length / 3;
  const nrm = new Float32Array(skin.normals);
  recomputeOutwardNormals(skin.positions, skin.indices, nrm);

  const hash = satObstacleHash(muscles, bones, officialFat);

  const regions: SatRegion[] = new Array(n);
  const caps = new Float32Array(n);
  const thickness = new Float32Array(n);
  const maxSearch = BURBRIDGE_GLUTEAL_SAT_M + 0.02;

  for (let i = 0; i < n; i++) {
    const s = i * 3;
    const x = skin.positions[s]!, y = skin.positions[s + 1]!, z = skin.positions[s + 2]!;
    const nx = nrm[s]!, ny = nrm[s + 1]!, nz = nrm[s + 2]!;
    const region = satRegionFor(classY(y), x, z, nx, ny, nz, jointName(skin, i));
    regions[i] = region;
    caps[i] = satCapForRegion(region);
  }
  smoothScalar(caps, skin.indices, 3);
  // A region marked "none" must stay zero after smoothing so we do not
  // invent a cap for the scalp, hands, feet or forearm.
  for (let i = 0; i < n; i++) {
    if (regions[i] === "none") caps[i] = 0;
  }

  const local = new Float32Array(n);
  const blocked = new Uint8Array(n);
  const veneer = new Uint8Array(n);
  const inset = new Float32Array(n).fill(OUTER_INSET_M);
  const officialDepth = new Float32Array(n);
  const breastPos = officialFat ? officialBreastFatPositions(officialFat) : new Float32Array(0);
  const officialHash = breastPos.length
    ? buildObstacleHash([{ pos: breastPos, partAt: () => 1 }])
    : null;

  for (let i = 0; i < n; i++) {
    const cap = caps[i]!;
    if (cap <= 0) {
      thickness[i] = 0;
      local[i] = 0;
      blocked[i] = 1;
      continue;
    }
    const s = i * 3;
    const mask = partMaskForSkinJoint(jointName(skin, i));
    if (officialHash) {
      const officialHit = inwardHitDistance(
        skin.positions[s]!,
        skin.positions[s + 1]!,
        skin.positions[s + 2]!,
        nrm[s]!,
        nrm[s + 1]!,
        nrm[s + 2]!,
        officialHash,
        OFFICIAL_FAT_SKIP_M,
        mask,
      );
      if (Number.isFinite(officialHit) && officialHit <= OFFICIAL_FAT_SKIP_M) {
        thickness[i] = 0;
        local[i] = 0;
        blocked[i] = 1;
        veneer[i] = 2;
        officialDepth[i] = officialHit;
        continue;
      }
      const officialNear = nearestObstacleDistance(
        skin.positions[s]!,
        skin.positions[s + 1]!,
        skin.positions[s + 2]!,
        officialHash,
        OFFICIAL_FAT_BLEND_M,
        mask,
      );
      if (Number.isFinite(officialNear) && officialNear < OFFICIAL_FAT_BLEND_M) {
        caps[i] = officialBlendCap(cap, officialNear);
        veneer[i] = 1;
        officialDepth[i] = officialNear;
        inset[i] = officialTuckInset(officialNear, officialNear);
      }
    }
    const hit = inwardHitDistance(
      skin.positions[s]!,
      skin.positions[s + 1]!,
      skin.positions[s + 2]!,
      nrm[s]!,
      nrm[s + 1]!,
      nrm[s + 2]!,
      hash,
      Math.max(cap, maxSearch),
      mask,
    );
    local[i] = Number.isFinite(hit) ? Math.max(0, hit - SAT_CLEARANCE_M - OUTER_INSET_M) : cap;
    thickness[i] = Math.min(caps[i]!, local[i]!);
  }
  smoothScalar(thickness, skin.indices, 4);
  for (let i = 0; i < n; i++) {
    if (blocked[i] || regions[i] === "none") {
      thickness[i] = 0;
      blocked[i] = 1;
      continue;
    }
    thickness[i] = Math.min(thickness[i]!, caps[i]!, local[i]!);
    if (thickness[i]! < MIN_THICK_M) thickness[i] = 0;
  }
  closeZeroThicknessIslands(thickness, caps, local, blocked, skin.indices, 8);
  for (let i = 0; i < n; i++) {
    if (blocked[i] || regions[i] === "none") {
      thickness[i] = 0;
      continue;
    }
    thickness[i] = Math.min(thickness[i]!, caps[i]!, local[i]!);
    if (thickness[i]! < MIN_THICK_M) thickness[i] = 0;
  }

  // Covered columns on the edge of the blend ring carry the sheet's last
  // ring: tuck it down to just above the official surface there.
  for (let t = 0; t < skin.indices.length; t += 3) {
    const v = [skin.indices[t]!, skin.indices[t + 1]!, skin.indices[t + 2]!];
    if (!v.some((q) => veneer[q] === 1)) continue;
    for (const q of v) if (veneer[q] === 2) inset[q] = officialTuckInset(officialDepth[q]!, 0);
  }
  // A dived sheet keeps its inner face where it was (never deeper).
  for (let i = 0; i < n; i++) {
    if (inset[i]! > OUTER_INSET_M) thickness[i] = Math.max(0, thickness[i]! - (inset[i]! - OUTER_INSET_M));
    if (thickness[i]! < MIN_THICK_M) thickness[i] = 0;
  }

  return buildShell(skin, nrm, regions, caps, thickness, veneer, inset);
}

function buildShell(
  skin: MakeHumanSkinData,
  nrm: Float32Array,
  regions: SatRegion[],
  caps: Float32Array,
  thickness: Float32Array,
  veneer: Uint8Array = new Uint8Array(thickness.length),
  insets: Float32Array = new Float32Array(thickness.length).fill(OUTER_INSET_M),
): DerivedSatMesh {
  const n = thickness.length;
  const outer = new Float32Array(n * 3);
  const inner = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const s = i * 3;
    const th = thickness[i]!;
    const inset = insets[i]!;
    const inn = inset + th;
    const nx = nrm[s]!, ny = nrm[s + 1]!, nz = nrm[s + 2]!;
    const x = skin.positions[s]!, y = skin.positions[s + 1]!, z = skin.positions[s + 2]!;
    outer[s] = x - nx * inset;
    outer[s + 1] = y - ny * inset;
    outer[s + 2] = z - nz * inset;
    inner[s] = x - nx * inn;
    inner[s + 1] = y - ny * inn;
    inner[s + 2] = z - nz * inn;
  }

  const tris = Math.floor(skin.indices.length / 3);
  // Coverage: the outer sheet is drawn wherever the skin has a SAT region,
  // also where the realized thickness is 0 (muscle or bone at the 2 mm
  // clearance: sternum, clavicles, spinous processes, scapular spine,
  // iliac crest). It has no thickness there; it only closes the fat
  // surface, which had shown those spots as black holes into the body.
  // Where the region ends (head, forearm, hand, foot: no cited SAT), the
  // sheet is clipped on the 0.5 iso-line of a relaxed coverage field, so
  // its edge is a smooth curve instead of the ragged triangle fringe.
  const cov = new Float32Array(n);
  for (let i = 0; i < n; i++) cov[i] = regions[i] === "none" ? 0 : 1;
  smoothScalar(cov, skin.indices as Uint16Array, SAT_EDGE_RELAX_PASSES);
  const inside = (i: number) => cov[i]! >= 0.5;
  const ownedOnly = (a: number, b: number, c: number) =>
    thickness[a]! <= 0 && thickness[b]! <= 0 && thickness[c]! <= 0 &&
    veneer[a] === 2 && veneer[b] === 2 && veneer[c] === 2;

  // Cut points on edges that cross the iso-line (extra vertices after 2n).
  const cutOf = new Map<string, number>();
  const cutA: number[] = [], cutB: number[] = [], cutT: number[] = [];
  const cutKey = (u: number, v: number) => (u < v ? `${u},${v}` : `${v},${u}`);
  const cut = (u: number, v: number) => {
    const k = cutKey(u, v);
    let id = cutOf.get(k);
    if (id === undefined) {
      const lo = u < v ? u : v, hi = u < v ? v : u;
      const cl = cov[lo]!, ch = cov[hi]!;
      const t = Math.min(1, Math.max(0, (0.5 - cl) / ((ch - cl) || 1e-9)));
      id = cutA.length;
      cutA.push(lo); cutB.push(hi); cutT.push(t);
      cutOf.set(k, id);
    }
    return id;
  };
  for (let t = 0; t < tris; t++) {
    const v = [skin.indices[t * 3]!, skin.indices[t * 3 + 1]!, skin.indices[t * 3 + 2]!];
    const inn = v.map(inside);
    const k = inn.filter(Boolean).length;
    if (k === 0 || k === 3) continue;
    for (let e = 0; e < 3; e++) if (inn[e] !== inn[(e + 1) % 3]) cut(v[e]!, v[(e + 1) % 3]!);
  }
  const m = cutA.length;
  const O = (i: number) => i; // outer skin vert
  const I = (i: number) => i + n; // inner skin vert
  const CO = (c: number) => 2 * n + c; // outer cut vert
  const CI = (c: number) => 2 * n + m + c; // inner cut vert

  const faces: number[] = [];
  const edgeUse = new Map<string, number>();
  const mark = (a: number, b: number) => {
    const k = cutKey(a, b);
    edgeUse.set(k, (edgeUse.get(k) ?? 0) + 1);
  };
  const rims: [number, number, number, number][] = [];
  const pushRim = (ao: number, bo: number, ai: number, bi: number) => {
    faces.push(ao, bo, bi);
    faces.push(ao, bi, ai);
  };

  for (let t = 0; t < tris; t++) {
    const a = skin.indices[t * 3]!, b = skin.indices[t * 3 + 1]!, c = skin.indices[t * 3 + 2]!;
    const v = [a, b, c];
    const inn = v.map(inside);
    const k = inn.filter(Boolean).length;
    if (k === 0) continue;
    if (k === 3) {
      if (ownedOnly(a, b, c)) continue;
      // Outer (same winding as skin), inner (flipped).
      faces.push(O(a), O(b), O(c));
      faces.push(I(a), I(c), I(b));
      mark(a, b); mark(b, c); mark(c, a);
      continue;
    }
    // Clipped triangle: walk the corners in order, keep the inside part.
    const outerPoly: number[] = [], innerPoly: number[] = [];
    let cutPair: number[] = [];
    for (let e = 0; e < 3; e++) {
      const u = v[e]!, w = v[(e + 1) % 3]!;
      if (inn[e]) { outerPoly.push(O(u)); innerPoly.push(I(u)); }
      if (inn[e] !== inn[(e + 1) % 3]) {
        const cId = cutOf.get(cutKey(u, w))!;
        outerPoly.push(CO(cId)); innerPoly.push(CI(cId));
        cutPair.push(cId);
      }
      if (inn[e] && inn[(e + 1) % 3]) mark(u, w);
    }
    for (let q = 1; q + 1 < outerPoly.length; q++) {
      faces.push(outerPoly[0]!, outerPoly[q]!, outerPoly[q + 1]!);
      faces.push(innerPoly[0]!, innerPoly[q + 1]!, innerPoly[q]!);
    }
    // Rim along the cut, wound like the polygon's boundary (p → q).
    const pIdx = outerPoly.indexOf(CO(cutPair[0]!)), qIdx = outerPoly.indexOf(CO(cutPair[1]!));
    const [p0, q0] = (qIdx === (pIdx + 1) % outerPoly.length) ? [cutPair[0]!, cutPair[1]!] : [cutPair[1]!, cutPair[0]!];
    rims.push([CO(p0), CO(q0), CI(p0), CI(q0)]);
    cutPair = [];
  }

  // Rim: original mesh boundary (eyes, mouth) and the zero-thickness
  // frontier, so the shell is watertight-ish.
  for (let t = 0; t < tris; t++) {
    const a = skin.indices[t * 3]!, b = skin.indices[t * 3 + 1]!, c = skin.indices[t * 3 + 2]!;
    if (!(inside(a) && inside(b) && inside(c)) || ownedOnly(a, b, c)) continue;
    const e = [
      [a, b],
      [b, c],
      [c, a],
    ] as const;
    for (const [u, v] of e) {
      const boundary = (edgeUse.get(cutKey(u, v)) ?? 0) === 1;
      // Thickness-0 ↔ >0 edges need no wall now: the outer sheet is
      // continuous over them (a wall there drew dark slivers on the sternum).
      if (boundary) pushRim(O(u), O(v), I(u), I(v));
    }
  }
  for (const [ao, bo, ai, bi] of rims) pushRim(ao, bo, ai, bi);

  const total = 2 * n + 2 * m;
  const positions = new Float32Array(total * 3);
  positions.set(outer, 0);
  positions.set(inner, n * 3);
  const skinIndex = new Uint8Array(total * 4);
  const skinWeight = new Float32Array(total * 4);
  skinIndex.set(skin.skinIndex, 0);
  skinIndex.set(skin.skinIndex, n * 4);
  skinWeight.set(skin.skinWeight, 0);
  skinWeight.set(skin.skinWeight, n * 4);
  for (let c = 0; c < m; c++) {
    const lo = cutA[c]!, hi = cutB[c]!, t = cutT[c]!;
    for (let k = 0; k < 3; k++) {
      positions[CO(c) * 3 + k] = outer[lo * 3 + k]! + (outer[hi * 3 + k]! - outer[lo * 3 + k]!) * t;
      positions[CI(c) * 3 + k] = inner[lo * 3 + k]! + (inner[hi * 3 + k]! - inner[lo * 3 + k]!) * t;
    }
    // Skin weights of the covered end (no 4-influence merge needed).
    const src = inside(lo) ? lo : hi;
    for (const dst of [CO(c), CI(c)]) {
      for (let k = 0; k < 4; k++) {
        skinIndex[dst * 4 + k] = skin.skinIndex[src * 4 + k]!;
        skinWeight[dst * 4 + k] = skin.skinWeight[src * 4 + k]!;
      }
    }
  }
  const normals = new Float32Array(positions.length);
  const indices = Uint32Array.from(faces);
  const acc = normals;
  for (let t = 0; t < faces.length; t += 3) {
    const a = faces[t]!, b = faces[t + 1]!, c = faces[t + 2]!;
    const ax = positions[a * 3]!, ay = positions[a * 3 + 1]!, az = positions[a * 3 + 2]!;
    const bx = positions[b * 3]!, by = positions[b * 3 + 1]!, bz = positions[b * 3 + 2]!;
    const cx = positions[c * 3]!, cy = positions[c * 3 + 1]!, cz = positions[c * 3 + 2]!;
    const nx = (by - ay) * (cz - az) - (bz - az) * (cy - ay);
    const ny = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
    const nz = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    acc[a * 3] += nx; acc[a * 3 + 1] += ny; acc[a * 3 + 2] += nz;
    acc[b * 3] += nx; acc[b * 3 + 1] += ny; acc[b * 3 + 2] += nz;
    acc[c * 3] += nx; acc[c * 3 + 1] += ny; acc[c * 3 + 2] += nz;
  }
  // Outer and cut verts take the skin's own outward normal direction
  // (smooth shading over the zero-thickness parts, no rim-wall bleed).
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < 3; k++) acc[i * 3 + k] = nrm[i * 3 + k]!;
  }
  for (let c = 0; c < m; c++) {
    const lo = cutA[c]!, hi = cutB[c]!, t = cutT[c]!;
    for (let k = 0; k < 3; k++) acc[CO(c) * 3 + k] = nrm[lo * 3 + k]! + (nrm[hi * 3 + k]! - nrm[lo * 3 + k]!) * t;
  }
  const vn = acc.length / 3;
  for (let i = 0; i < vn; i++) {
    const s = i * 3;
    const l = Math.hypot(acc[s]!, acc[s + 1]!, acc[s + 2]!) || 1;
    acc[s]! /= l; acc[s + 1]! /= l; acc[s + 2]! /= l;
  }

  return {
    positions,
    normals,
    indices,
    skinIndex,
    skinWeight,
    regions,
    caps,
    thickness,
    cover: cov,
    skinVerts: n,
  };
}

export function createDerivedSatMaterial(): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({
    color: 0xe6c07a,
    roughness: 0.6,
    metalness: 0,
    sheen: 0.4,
    sheenColor: new THREE.Color(0xf3e0c8),
    sheenRoughness: 0.7,
    transparent: true,
    opacity: DERIVED_SAT_OPACITY,
    depthWrite: true,
    // FrontSide: the shell already has an inward-wound inner wall.
    // DoubleSide drew both walls twice and read as a window onto muscle.
    side: THREE.FrontSide,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
}

export type DerivedSatHandle = {
  mesh: THREE.SkinnedMesh;
  meshes: THREE.Mesh[];
  dispose: () => void;
};

export function attachDerivedSat(
  scene: THREE.Scene,
  joints: SkinJoints,
  data: DerivedSatMesh,
  highlight: THREE.Material,
): DerivedSatHandle {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(data.positions, 3));
  geo.setAttribute("normal", new THREE.BufferAttribute(data.normals, 3));
  const skinIndex = new Uint16Array(data.skinIndex.length);
  skinIndex.set(data.skinIndex);
  geo.setAttribute("skinIndex", new THREE.BufferAttribute(skinIndex, 4));
  geo.setAttribute("skinWeight", new THREE.BufferAttribute(data.skinWeight.slice(), 4));
  geo.setIndex(new THREE.BufferAttribute(data.indices, 1));
  geo.computeBoundingBox();
  geo.computeBoundingSphere();

  const bones: THREE.Bone[] = [];
  for (const name of SKIN_BONES) {
    const bone = new THREE.Bone();
    bone.name = name;
    joints[name].add(bone);
    bones.push(bone);
  }
  const mat = createDerivedSatMaterial();
  const mesh = new THREE.SkinnedMesh(geo, mat);
  mesh.name = DERIVED_SAT_ID;
  mesh.frustumCulled = false;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.renderOrder = 1;
  mesh.userData.layer = "fat";
  mesh.userData.derivedSat = true;
  mesh.userData.organ = { ...DERIVED_SAT_LABEL };
  mesh.userData.highlight = highlight;
  mesh.userData.baseMaterial = mat;
  mesh.normalizeSkinWeights();
  const skeleton = new THREE.Skeleton(bones);
  scene.add(mesh);
  joints.pelvis.updateMatrixWorld(true);
  mesh.updateMatrixWorld(true);
  mesh.bind(skeleton);

  const dispose = () => {
    scene.remove(mesh);
    geo.dispose();
    mat.dispose();
    for (const bone of bones) bone.parent?.remove(bone);
  };
  return { mesh, meshes: [mesh], dispose };
}

/** Side-view (ignore X) occupancy of the SAT band: gaps in the outer
 *  cited-cap shell along Z at a given Y. Used by the hole test. */
export function satBandGaps(
  skinPos: Float32Array,
  fatThickness: Float32Array,
  fatRegions: SatRegion[],
  musclePos: Float32Array,
  y: number,
  band = 0.008,
  side: 1 | -1 = 1,
): { skinZmin: number; skinZmax: number; gapMaxM: number; nSkin: number } | null {
  const skin: { z: number; cap: number; th: number }[] = [];
  const nSkin = skinPos.length / 3;
  const nFat = fatThickness.length;
  const count = Math.min(nSkin, nFat);
  for (let i = 0; i < count; i++) {
    const x = skinPos[i * 3]!, yy = skinPos[i * 3 + 1]!, z = skinPos[i * 3 + 2]!;
    if (Math.abs(yy - y) > band) continue;
    if (x * side < 0.01) continue;
    if (fatRegions[i] === "none") continue;
    skin.push({ z, cap: satCapForRegion(fatRegions[i]!), th: fatThickness[i]! });
  }
  if (skin.length < 4) return null;
  let zmin = Infinity, zmax = -Infinity;
  for (const s of skin) {
    if (s.z < zmin) zmin = s.z;
    if (s.z > zmax) zmax = s.z;
  }
  // Sample the anterior and posterior SAT bands only (not the visceral cavity).
  const samples: { z0: number; z1: number }[] = [];
  let capBack = 0, capFront = 0, thBack = 0, thFront = 0, nb = 0, nf = 0;
  for (const s of skin) {
    if (s.z < (zmin + zmax) / 2) {
      capBack = Math.max(capBack, s.cap);
      thBack = Math.max(thBack, s.th);
      nb++;
    } else {
      capFront = Math.max(capFront, s.cap);
      thFront = Math.max(thFront, s.th);
      nf++;
    }
  }
  if (nb) samples.push({ z0: zmin, z1: zmin + Math.max(thBack, 0.003) });
  if (nf) samples.push({ z0: zmax - Math.max(thFront, 0.003), z1: zmax });

  const musZ: number[] = [];
  for (let i = 0; i < musclePos.length / 3; i++) {
    const x = musclePos[i * 3]!, yy = musclePos[i * 3 + 1]!, z = musclePos[i * 3 + 2]!;
    if (Math.abs(yy - y) > band) continue;
    if (x * side < 0.01) continue;
    musZ.push(z);
  }

  let gapMax = 0;
  const step = 0.002;
  for (const seg of samples) {
    for (let z = seg.z0; z <= seg.z1; z += step) {
      let hit = false;
      // Fat covers [skin, skin-thickness] at each pole.
      if (z <= zmin + thBack + 0.001 || z >= zmax - thFront - 0.001) hit = thBack > 0 || thFront > 0;
      if (!hit) {
        for (const mz of musZ) {
          if (Math.abs(mz - z) <= 0.006) {
            hit = true;
            break;
          }
        }
      }
      if (!hit) {
        // Empty sample in the SAT band. Accumulate run length.
        let z2 = z + step;
        while (z2 <= seg.z1) {
          let h2 = z2 <= zmin + thBack + 0.001 || z2 >= zmax - thFront - 0.001;
          if (!h2) {
            for (const mz of musZ) {
              if (Math.abs(mz - z2) <= 0.006) {
                h2 = true;
                break;
              }
            }
          }
          if (h2) break;
          z2 += step;
        }
        gapMax = Math.max(gapMax, z2 - z);
        z = z2;
      }
    }
  }
  return { skinZmin: zmin, skinZmax: zmax, gapMaxM: gapMax, nSkin: skin.length };
}

/** Signed inward penetration of an inner-surface vertex into the
 *  muscle/bone hash: positive means the inner vertex is past the
 *  obstacle (inside muscle). */
export function innerPenetration(
  data: DerivedSatMesh,
  hash: ReturnType<typeof buildObstacleHash>,
): number {
  const n = data.skinVerts;
  let maxP = 0;
  for (let i = 0; i < n; i++) {
    if (data.thickness[i]! <= 0) continue;
    const s = (n + i) * 3;
    const x = data.positions[s]!, y = data.positions[s + 1]!, z = data.positions[s + 2]!;
    // Outward normal at the source vertex, stored on the outer shell.
    const nx = data.normals[i * 3]!, ny = data.normals[i * 3 + 1]!, nz = data.normals[i * 3 + 2]!;
    const hit = inwardHitDistance(x, y, z, -nx, -ny, -nz, hash, 0.03);
    // From the inner surface, "inward" (deeper) hits should be close;
    // a hit in the opposite direction (toward the skin) at a negative
    // along? inwardHitDistance from inner with flipped normal searches
    // toward the muscle. If the inner point is already inside, the
    // nearest obstacle may be behind us (toward the skin). Check a
    // small sphere instead.
    void hit;
    const cell = hash.cell;
    const ix = Math.floor(x / cell), iy = Math.floor(y / cell), iz = Math.floor(z / cell);
    let nearest = Infinity;
    let alongN = 0;
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        for (let dz = -2; dz <= 2; dz++) {
          const b = hash.buckets.get(
            (iy + dy + 512) * 1_048_576 + (ix + dx + 512) * 1024 + (iz + dz + 512),
          );
          if (!b) continue;
          for (let k = 0; k < b.length; k += 4) {
            const ddx = x - b[k]!, ddy = y - b[k + 1]!, ddz = z - b[k + 2]!;
            const d = Math.hypot(ddx, ddy, ddz);
            if (d < nearest) {
              nearest = d;
              // Positive along outward normal from the obstacle to the
              // inner vert would mean the inner vert is outside. Negative
              // (inner vert is further inward than the obstacle) is a
              // penetration. We only have the skin outward normal, so
              // penetration ≈ the inner vert is on the inward side of an
              // obstacle that is closer than clearance and along +inward.
              alongN = ddx * nx + ddy * ny + ddz * nz;
            }
          }
        }
      }
    }
    // If the nearest obstacle is on the outward side of the inner
    // vertex (alongN < 0: obstacle is more outward than the inner
    // point), the inner surface has crossed into the muscle by `nearest`
    // approximately when the obstacle is almost along the normal.
    if (nearest < 0.03 && alongN < 0) {
      const p = Math.min(nearest, -alongN);
      if (p > maxP) maxP = p;
    }
  }
  return maxP;
}

