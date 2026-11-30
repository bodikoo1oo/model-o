/**
 * Seat packed BodyParts3D muscles inside the female skin-minus-fat envelope.
 *
 * The official TARO meshes stay in the MUS2 pack. This pass is a
 * containment seat applied at attach time (and in tests): vertices that
 * poke through the MakeHuman skin, or through official HRA breast /
 * abdominal fat, are capped back to that envelope. Axis-aligned caps
 * (Z front/back, X laterality) plus a short Laplacian fair, not a
 * nearest-normal clamp — the latter crushed official sheet topology.
 *
 * Margin where no official fat mesh is present: Lemon et al. 2021,
 * already used as SOFT_TISSUE_M.sternum in scripts/bp3d_regional_fit.py,
 * 12.98 mm skin-surface to anterior sternal cortex in women (n=21,
 * BMI 18.5–25). At the sternum there is no muscle, so that depth is
 * skin + subcutaneous fat; it is applied here as the muscle-to-skin
 * clearance on the trunk, shoulder and upper limb. Hands use Serup 1984
 * (1.7 mm, already cited for the dorsal fingers). Head, neck and feet
 * are not forced in this pass (stringy attachments / leftover poke
 * remain documented there).
 *
 * Where official HRA fat exists, the posterior surface of that fat is
 * the cap — muscles sit behind the breast and abdominal fat rather
 * than through them. No volume is invented.
 */
import type { MakeHumanSkinData } from "./mh-skin.ts";
import type { MusclesData, MuscleCatalogEntry } from "./bp3d-muscles.ts";
import type { OrgansData } from "./hra-organs.ts";
import { SKIN_BONES } from "./body-skin.ts";

/** Lemon, Kelly, Gappy, Meram & Paxton 2021. Skin surface to anterior sternal cortex, women n=21, 12.98 ± 5.96 mm. */
export const LEMON_STERNUM_SKIN_TO_CORTEX_M = 0.01298;
/** Serup 1984, Acta Derm. Venereol. 64: 35–40. Dorsal middle phalanx, 22 women, 1.7 mm. */
export const SERUP_FINGER_DORSAL_M = 0.0017;

export const MUSCLE_ENVELOPE_MARGIN_M = {
  trunk: LEMON_STERNUM_SKIN_TO_CORTEX_M,
  shoulder: LEMON_STERNUM_SKIN_TO_CORTEX_M,
  upper_limb: LEMON_STERNUM_SKIN_TO_CORTEX_M,
  hand: SERUP_FINGER_DORSAL_M,
} as const;

const CELL = 0.020;
const ORIGIN_Y = 0;

type Cell = { zmin: number; zmax: number; xmin: number; xmax: number; n: number };

function emptyCell(): Cell {
  return { zmin: Infinity, zmax: -Infinity, xmin: Infinity, xmax: -Infinity, n: 0 };
}

function addPoint(c: Cell, x: number, z: number) {
  if (x < c.xmin) c.xmin = x;
  if (x > c.xmax) c.xmax = x;
  if (z < c.zmin) c.zmin = z;
  if (z > c.zmax) c.zmax = z;
  c.n += 1;
}

function ixOf(x: number) {
  return Math.floor((x + 0.5) / CELL);
}
function iyOf(y: number) {
  return Math.floor((y - ORIGIN_Y) / CELL);
}
function kOf(ix: number, iy: number) {
  return iy * 1024 + ix;
}

function buildGrid(pos: Float32Array, n: number, keep: (i: number) => boolean): Map<number, Cell> {
  const g = new Map<number, Cell>();
  for (let i = 0; i < n; i++) {
    if (!keep(i)) continue;
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
    const k = kOf(ixOf(x), iyOf(y));
    let c = g.get(k);
    if (!c) {
      c = emptyCell();
      g.set(k, c);
    }
    addPoint(c, x, z);
  }
  return g;
}

function gather(g: Map<number, Cell>, x: number, y: number, ring = 1): Cell {
  const acc = emptyCell();
  const ix = ixOf(x);
  const iy = iyOf(y);
  for (let dy = -ring; dy <= ring; dy++) {
    for (let dx = -ring; dx <= ring; dx++) {
      const c = g.get(kOf(ix + dx, iy + dy));
      if (!c || c.n === 0) continue;
      if (c.zmin < acc.zmin) acc.zmin = c.zmin;
      if (c.zmax > acc.zmax) acc.zmax = c.zmax;
      if (c.xmin < acc.xmin) acc.xmin = c.xmin;
      if (c.xmax > acc.xmax) acc.xmax = c.xmax;
      acc.n += c.n;
    }
  }
  return acc;
}

function primaryJoint(skin: MakeHumanSkinData, i: number): number {
  const b = i * 4;
  let best = 0;
  let w = skin.skinWeight[b];
  for (let k = 1; k < 4; k++) {
    const ww = skin.skinWeight[b + k];
    if (ww > w) {
      w = ww;
      best = k;
    }
  }
  return skin.skinIndex[b + best];
}

const ARM_L = new Set([SKIN_BONES.indexOf("shoulderL"), SKIN_BONES.indexOf("elbowL"), SKIN_BONES.indexOf("wristL")]);
const ARM_R = new Set([SKIN_BONES.indexOf("shoulderR"), SKIN_BONES.indexOf("elbowR"), SKIN_BONES.indexOf("wristR")]);
const LEG_L = new Set((["hipL", "kneeL", "ankleL", "ballL"] as const).map((n) => SKIN_BONES.indexOf(n)));
const LEG_R = new Set((["hipR", "kneeR", "ankleR", "ballR"] as const).map((n) => SKIN_BONES.indexOf(n)));
const LEG = new Set([...LEG_L, ...LEG_R]);
const DISTAL_LEG = new Set(
  (["kneeL", "ankleL", "ballL", "kneeR", "ankleR", "ballR"] as const).map((n) => SKIN_BONES.indexOf(n)),
);
const HEAD = new Set([SKIN_BONES.indexOf("head"), SKIN_BONES.indexOf("neck")]);

function isArmLJoint(j: string) {
  return j === "shoulderL" || j === "elbowL" || j === "wristL";
}
function isArmRJoint(j: string) {
  return j === "shoulderR" || j === "elbowR" || j === "wristR";
}
function isLegLJoint(j: string) {
  return j === "hipL" || j === "kneeL" || j === "ankleL" || j === "ballL";
}
function isLegRJoint(j: string) {
  return j === "hipR" || j === "kneeR" || j === "ankleR" || j === "ballR";
}

/** Official HRA fat is anterior abdominal + breast only. Only the
 *  anterior wall muscles that sit behind those sheets are capped to it
 *  — not every thoracic muscle (trapezius, erector, etc.). */
function usesFatCap(id: string, _joint: string): boolean {
  return /pectoralis_major|pectoralis_minor|rectus_abdominis|external_oblique|internal_oblique|transversus_abdominis|pyramidalis|serratus_anterior/.test(id);
}

/** A 20 mm XY cell can contain only the front or only the back of the
 *  body (axilla, groin, hanging-arm y overlapping the hip). Caps on an
 *  incomplete slab slam posterior muscle onto the anterior skin, or
 *  the reverse. Require a plausible front-to-back depth, widening the
 *  gather if needed. Limb muscles never fall back to the torso grid
 *  (those Y bands overlap). */
function minSlabM(joint: string): number {
  if (joint.startsWith("wrist")) return 0.008;
  if (
    joint.startsWith("shoulder") ||
    joint.startsWith("elbow") ||
    joint.startsWith("hip") ||
    joint.startsWith("knee")
  ) {
    return 0.020;
  }
  return 0.040;
}

function isLimbJoint(joint: string) {
  return isArmLJoint(joint) || isArmRJoint(joint) || isLegLJoint(joint) || isLegRJoint(joint);
}

function unionCells(a: Cell, b: Cell): Cell {
  if (a.n === 0) return b;
  if (b.n === 0) return a;
  return {
    zmin: Math.min(a.zmin, b.zmin),
    zmax: Math.max(a.zmax, b.zmax),
    xmin: Math.min(a.xmin, b.xmin),
    xmax: Math.max(a.xmax, b.xmax),
    n: a.n + b.n,
  };
}

function columnFor(
  useGrid: Map<number, Cell>,
  torso: Map<number, Cell>,
  x: number,
  y: number,
  joint: string,
): Cell | null {
  const need = minSlabM(joint);
  let c = gather(useGrid, x, y, 1);
  // Shoulder-girdle skin is mostly thoracic-weighted, so the arm grid
  // alone at the medial deltoid is just the axillary crease (too
  // anterior a zmin). Union with the torso column.
  if (joint.startsWith("shoulder")) {
    c = unionCells(c, gather(torso, x, y, 1));
  }
  if (c.n >= 3 && c.zmax - c.zmin >= need) return c;
  if (!isLimbJoint(joint)) {
    const t = gather(torso, x, y, 1);
    if (t.n >= 3 && t.zmax - t.zmin >= need) return t;
  }
  return null;
}

/** Hanging TARO arms/legs are not the same pose as the MH limbs
 *  (especially the hands, which hang in front of the thighs). A
 *  "poke" larger than this on a limb is treated as that pose
 *  mismatch, not muscle bulk, and is left for a later rig pass. */
const LIMB_POSE_MISMATCH_M = 0.040;

function capToFat(z: number, x: number, y: number, fatGrid: Map<number, Cell>): { z: number; d: number } | null {
  const fC = gather(fatGrid, x, y, 1);
  if (fC.n < 4) return null;
  // The vertex must actually sit in this fat column, not merely in a
  // neighbouring 20 mm cell 5–6 cm away (axillary tail, groin).
  if (x < fC.xmin - 0.01 || x > fC.xmax + 0.01) return null;
  if (z <= fC.zmin) return null;
  return { z: fC.zmin, d: z - fC.zmin };
}

function skinGridFor(
  joint: string,
  torso: Map<number, Cell>,
  armL: Map<number, Cell>,
  armR: Map<number, Cell>,
  legL: Map<number, Cell>,
  legR: Map<number, Cell>,
) {
  if (isArmLJoint(joint)) return armL;
  if (isArmRJoint(joint)) return armR;
  if (isLegLJoint(joint)) return legL;
  if (isLegRJoint(joint)) return legR;
  return torso;
}

export type MuscleEnvelopeLog = {
  margin_trunk_mm: number;
  margin_hand_mm: number;
  margin_source: string;
  moved_verts: number;
  considered_verts: number;
  max_pull_mm: number;
  by_muscle: Record<string, { moved: number; max_pull_mm: number }>;
};

function marginFor(joint: string): number | null {
  if (joint === "head" || joint === "neck") return null;
  if (joint.startsWith("ball") || joint.startsWith("ankle")) return null;
  if (joint.startsWith("wrist")) return MUSCLE_ENVELOPE_MARGIN_M.hand;
  if (joint.startsWith("shoulder") || joint.startsWith("elbow")) return MUSCLE_ENVELOPE_MARGIN_M.upper_limb;
  return MUSCLE_ENVELOPE_MARGIN_M.trunk;
}

function sideSign(joint: string, id: string): number {
  if (joint.endsWith("L") || id.endsWith("_l")) return 1;
  if (joint.endsWith("R") || id.endsWith("_r")) return -1;
  return 0;
}

function laplacianFair(
  pos: Float32Array,
  muscle: MuscleCatalogEntry,
  indices: Uint16Array,
  moved: Uint8Array,
  iters: number,
) {
  const n = muscle.verts;
  const adj: number[][] = Array.from({ length: n }, () => []);
  const seen = new Set<number>();
  const i0 = muscle.i0;
  for (let t = 0; t < muscle.indices; t += 3) {
    const a = indices[i0 + t], b = indices[i0 + t + 1], c = indices[i0 + t + 2];
    const e: [number, number][] = [[a, b], [b, c], [c, a]];
    for (const [u, v] of e) {
      const key = u < v ? u * 65536 + v : v * 65536 + u;
      if (seen.has(key)) continue;
      seen.add(key);
      adj[u].push(v);
      adj[v].push(u);
    }
  }
  const v0 = muscle.v0;
  const mark = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (moved[v0 + i]) {
      mark[i] = 1;
      for (const j of adj[i]) mark[j] = 1;
    }
  }
  const tmp = new Float32Array(n * 3);
  for (let iter = 0; iter < iters; iter++) {
    for (let i = 0; i < n; i++) {
      const s = (v0 + i) * 3;
      tmp[i * 3] = pos[s];
      tmp[i * 3 + 1] = pos[s + 1];
      tmp[i * 3 + 2] = pos[s + 2];
      if (!mark[i] || adj[i].length === 0) continue;
      let sx = 0, sy = 0, sz = 0;
      for (const j of adj[i]) {
        const t = (v0 + j) * 3;
        sx += pos[t]; sy += pos[t + 1]; sz += pos[t + 2];
      }
      const inv = 1 / adj[i].length;
      // 50% toward the 1-ring mean. Y is free to move a little so a Z cap does not leave a shelf.
      tmp[i * 3] = 0.5 * pos[s] + 0.5 * sx * inv;
      tmp[i * 3 + 1] = 0.5 * pos[s + 1] + 0.5 * sy * inv;
      tmp[i * 3 + 2] = 0.5 * pos[s + 2] + 0.5 * sz * inv;
    }
    for (let i = 0; i < n; i++) {
      if (!mark[i]) continue;
      const s = (v0 + i) * 3;
      pos[s] = tmp[i * 3];
      pos[s + 1] = tmp[i * 3 + 1];
      pos[s + 2] = tmp[i * 3 + 2];
    }
  }
}

export function seatMusclesInsideEnvelope(
  muscles: MusclesData,
  skin: MakeHumanSkinData,
  fat: OrgansData | null = null,
): { muscles: MusclesData; log: MuscleEnvelopeLog } {
  const nSkin = skin.positions.length / 3;
  const primary = new Uint8Array(nSkin);
  for (let i = 0; i < nSkin; i++) primary[i] = primaryJoint(skin, i);

  const torso = buildGrid(skin.positions, nSkin, (i) => !ARM_L.has(primary[i]) && !ARM_R.has(primary[i]) && !DISTAL_LEG.has(primary[i]) && !HEAD.has(primary[i]));
  const armL = buildGrid(skin.positions, nSkin, (i) => ARM_L.has(primary[i]));
  const armR = buildGrid(skin.positions, nSkin, (i) => ARM_R.has(primary[i]));
  const legL = buildGrid(skin.positions, nSkin, (i) => LEG_L.has(primary[i]));
  const legR = buildGrid(skin.positions, nSkin, (i) => LEG_R.has(primary[i]));
  const fatGrid = fat
    ? buildGrid(fat.positions, fat.positions.length / 3, () => true)
    : null;

  const pos = new Float32Array(muscles.positions);
  const moved = new Uint8Array(pos.length / 3);
  const byMuscle: Record<string, { moved: number; max_pull_mm: number }> = {};
  let movedN = 0;
  let considered = 0;
  let maxPull = 0;

  const capMuscle = (muscle: MuscleCatalogEntry, margin: number) => {
    const sign = sideSign(muscle.joint, muscle.id);
    const useGrid = skinGridFor(muscle.joint, torso, armL, armR, legL, legR);
    const fatOk = usesFatCap(muscle.id, muscle.joint);
    let nMoved = 0;
    let pull = 0;
    for (let i = 0; i < muscle.verts; i++) {
      const s = (muscle.v0 + i) * 3;
      let x = pos[s], y = pos[s + 1], z = pos[s + 2];
      considered += 1;
      const skinFb = columnFor(useGrid, torso, x, y, muscle.joint);
      let dx = 0, dz = 0;
      if (skinFb) {
        const zMax = skinFb.zmax - margin;
        const zMin = skinFb.zmin + margin;
        if (z > zMax) {
          dz = z - zMax;
          z = zMax;
        } else if (z < zMin && zMin < zMax) {
          dz = zMin - z;
          z = zMin;
        }
        if (sign !== 0) {
          const lat = sign > 0 ? skinFb.xmax : -skinFb.xmin;
          const cap = lat - margin;
          if (x * sign > cap && cap > 0.02) {
            const nx = sign * cap;
            dx = Math.abs(x - nx);
            x = nx;
          }
        }
      }
      if (fatOk && fatGrid) {
        const hit = capToFat(z, x, y, fatGrid);
        if (hit) {
          if (hit.d > dz) dz = hit.d;
          z = hit.z;
        }
      }
      if (isLimbJoint(muscle.joint) && Math.hypot(dx, dz) > LIMB_POSE_MISMATCH_M) {
        // Leave official limb topology in place; do not drag a forearm
        // muscle onto the MH hand, or a heel muscle onto the shin.
        continue;
      }
      const d = Math.hypot(dx, dz);
      if (d > 1e-6) {
        pos[s] = x;
        pos[s + 1] = y;
        pos[s + 2] = z;
        moved[muscle.v0 + i] = 1;
        nMoved += 1;
        if (d > pull) pull = d;
        if (d > maxPull) maxPull = d;
      }
    }
    if (nMoved) {
      movedN += nMoved;
      byMuscle[muscle.id] = { moved: nMoved, max_pull_mm: pull * 1000 };
      laplacianFair(pos, muscle, muscles.indices, moved, 2);
    }
  };

  for (const muscle of muscles.catalog) {
    const margin = marginFor(muscle.joint);
    if (margin === null) continue;
    capMuscle(muscle, margin);
  }
  // Re-cap after the fair so a smoothed vert cannot re-enter the fat / skin.
  for (const muscle of muscles.catalog) {
    const margin = marginFor(muscle.joint);
    if (margin === null) continue;
    const sign = sideSign(muscle.joint, muscle.id);
    const useGrid = skinGridFor(muscle.joint, torso, armL, armR, legL, legR);
    const fatOk = usesFatCap(muscle.id, muscle.joint);
    for (let i = 0; i < muscle.verts; i++) {
      const s = (muscle.v0 + i) * 3;
      let x = pos[s], y = pos[s + 1], z = pos[s + 2];
      const skinFb = columnFor(useGrid, torso, x, y, muscle.joint);
      let changed = false;
      if (skinFb) {
        const zMax = skinFb.zmax - margin;
        const zMin = skinFb.zmin + margin;
        if (z > zMax) { z = zMax; changed = true; }
        else if (z < zMin && zMin < zMax) { z = zMin; changed = true; }
        if (sign !== 0) {
          const lat = sign > 0 ? skinFb.xmax : -skinFb.xmin;
          const cap = lat - margin;
          if (x * sign > cap && cap > 0.02) { x = sign * cap; changed = true; }
        }
      }
      if (fatOk && fatGrid) {
        const hit = capToFat(z, x, y, fatGrid);
        if (hit) { z = hit.z; changed = true; }
      }
      if (changed && isLimbJoint(muscle.joint)) {
        const dx = Math.abs(x - pos[s]);
        const dz = Math.abs(z - pos[s + 2]);
        if (Math.hypot(dx, dz) > LIMB_POSE_MISMATCH_M) changed = false;
      }
      if (changed) {
        pos[s] = x;
        pos[s + 2] = z;
      }
    }
  }

  const log: MuscleEnvelopeLog = {
    margin_trunk_mm: MUSCLE_ENVELOPE_MARGIN_M.trunk * 1000,
    margin_hand_mm: MUSCLE_ENVELOPE_MARGIN_M.hand * 1000,
    margin_source:
      "Lemon et al. 2021, 12.98 mm skin-to-anterior-sternal-cortex (women n=21), already cited as SOFT_TISSUE_M.sternum; Serup 1984, 1.7 mm, already cited for the dorsal fingers. Official HRA fat posterior surface is the cap where that mesh is present.",
    moved_verts: movedN,
    considered_verts: considered,
    max_pull_mm: maxPull * 1000,
    by_muscle: byMuscle,
  };

  return {
    muscles: {
      ...muscles,
      positions: pos,
    },
    log,
  };
}

export type EnvelopePokeRow = {
  id: string;
  joint: string;
  kind: "anterior" | "posterior" | "lateral" | "through_fat";
  maxMm: number;
  n: number;
};

/** Measure leftover poke of already-seated (or raw) muscles against the same envelope. */
export function envelopePokeReport(
  muscles: MusclesData,
  skin: MakeHumanSkinData,
  fat: OrgansData | null,
  joints?: (id: string, joint: string) => boolean,
): EnvelopePokeRow[] {
  const nSkin = skin.positions.length / 3;
  const primary = new Uint8Array(nSkin);
  for (let i = 0; i < nSkin; i++) primary[i] = primaryJoint(skin, i);
  const torso = buildGrid(skin.positions, nSkin, (i) => !ARM_L.has(primary[i]) && !ARM_R.has(primary[i]) && !DISTAL_LEG.has(primary[i]) && !HEAD.has(primary[i]));
  const armL = buildGrid(skin.positions, nSkin, (i) => ARM_L.has(primary[i]));
  const armR = buildGrid(skin.positions, nSkin, (i) => ARM_R.has(primary[i]));
  const legL = buildGrid(skin.positions, nSkin, (i) => LEG_L.has(primary[i]));
  const legR = buildGrid(skin.positions, nSkin, (i) => LEG_R.has(primary[i]));
  const fatGrid = fat ? buildGrid(fat.positions, fat.positions.length / 3, () => true) : null;
  const rows: EnvelopePokeRow[] = [];
  const pad = 0.001; // 1 mm raster / cap leftover, not a published margin
  for (const muscle of muscles.catalog) {
    if (joints && !joints(muscle.id, muscle.joint)) continue;
    const margin = marginFor(muscle.joint);
    if (margin === null) continue;
    const sign = sideSign(muscle.joint, muscle.id);
    const useGrid = skinGridFor(muscle.joint, torso, armL, armR, legL, legR);
    const fatOk = usesFatCap(muscle.id, muscle.joint);
    let ant = 0, post = 0, lat = 0, fatN = 0;
    let maxA = 0, maxP = 0, maxL = 0, maxF = 0;
    for (let i = 0; i < muscle.verts; i++) {
      const s = (muscle.v0 + i) * 3;
      const x = muscles.positions[s], y = muscles.positions[s + 1], z = muscles.positions[s + 2];
      const skinFb = columnFor(useGrid, torso, x, y, muscle.joint);
      if (skinFb) {
        const zMax = skinFb.zmax - margin;
        const zMin = skinFb.zmin + margin;
        const pa = z - zMax;
        if (pa > pad) { ant += 1; if (pa > maxA) maxA = pa; }
        if (zMin < zMax) {
          const pp = zMin - z;
          if (pp > pad) { post += 1; if (pp > maxP) maxP = pp; }
        }
        if (sign !== 0) {
          const latE = sign > 0 ? skinFb.xmax : -skinFb.xmin;
          const cap = latE - margin;
          if (cap > 0.02) {
            const pl = x * sign - cap;
            if (pl > pad) { lat += 1; if (pl > maxL) maxL = pl; }
          }
        }
      }
      if (fatOk && fatGrid) {
        const hit = capToFat(z, x, y, fatGrid);
        if (hit && hit.d > pad) { fatN += 1; if (hit.d > maxF) maxF = hit.d; }
      }
    }
    if (ant) rows.push({ id: muscle.id, joint: muscle.joint, kind: "anterior", maxMm: maxA * 1000, n: ant });
    if (post) rows.push({ id: muscle.id, joint: muscle.joint, kind: "posterior", maxMm: maxP * 1000, n: post });
    if (lat) rows.push({ id: muscle.id, joint: muscle.joint, kind: "lateral", maxMm: maxL * 1000, n: lat });
    if (fatN) rows.push({ id: muscle.id, joint: muscle.joint, kind: "through_fat", maxMm: maxF * 1000, n: fatN });
  }
  return rows;
}
