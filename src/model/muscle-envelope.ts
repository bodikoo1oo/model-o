/**
 * Seat packed BodyParts3D muscles inside the female skin-minus-fat envelope.
 *
 * The official TARO meshes stay in the MUS2 pack. This pass is a
 * containment seat applied at attach time (and in tests): vertices that
 * poke through the MakeHuman skin, or through official HRA breast /
 * abdominal fat, are capped back to that envelope. Axis-aligned caps
 * (Z front/back, X laterality) as a rigid median plus a low-frequency
 * (σ ≈ 45 mm) residual, not a per-vertex clamp or a position Laplacian
 * — those smeared tendinous intersections on rectus and the obliques,
 * and a nearest-normal clamp crushed official sheet topology.
 *
 * A first, thickness-preserving sagittal slide moves posterior trunk
 * muscles that sit short of the skin's back surface (gluteus, lats,
 * erectors) onto that surface before any anterior cap runs. Capping
 * only the front, leaving the back short, had flattened the torso
 * muscle layer into a thin sagittal board (shot 162). No volume is
 * invented: official meshes are translated, not grown.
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
import {
  BURBRIDGE_GLUTEAL_SAT_M,
  TUGRUL_VENTROGLUTEAL_SAT_M,
  AKYER_THIGH_SAT_M,
  AKYER_CALF_SAT_M,
} from "./derived-sat.ts";
import { CROTCH_HEIGHT_MM, KNEE_HEIGHT_MIDPATELLA_MM } from "./body.ts";

export { BURBRIDGE_GLUTEAL_SAT_M, TUGRUL_VENTROGLUTEAL_SAT_M, AKYER_THIGH_SAT_M, AKYER_CALF_SAT_M };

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
  return /pectoralis_major|pectoralis_minor|rectus_abdominis|external_oblique|internal_oblique|transversus_abdominis|pyramidalis/.test(id);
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

/** Official abdominal HRA patches are ~2 mm pancakes (measured on the
 *  packed mesh, three closed components, local thickness median 1.7–2.4 mm).
 *  Capping muscle to their posterior face puts the wall through the
 *  patch and z-fights. Only a pad at least this thick is used as a
 *  muscle cap; official breast fat is ~80 mm and still qualifies. */
export const FAT_PAD_THICKNESS_M = 0.010;

function capToFat(z: number, x: number, y: number, fatGrid: Map<number, Cell>): { z: number; d: number } | null {
  const fC = gather(fatGrid, x, y, 1);
  if (fC.n < 4) return null;
  // The vertex must actually sit in this fat column, not merely in a
  // neighbouring 20 mm cell 5–6 cm away (axillary tail, groin).
  if (x < fC.xmin - 0.01 || x > fC.xmax + 0.01) return null;
  if (fC.zmax - fC.zmin < FAT_PAD_THICKNESS_M) return null;
  if (z <= fC.zmin) return null;
  return { z: fC.zmin, d: z - fC.zmin };
}

/** Taper slope of the low-frequency envelope (metre of offset per metre
 *  of XY). A plateau of required caps is preserved at its peak; the
 *  field falls to zero over (peak / slope). 0.4 keeps official
 *  inscriptions (~50–80 mm apart) moving together without the 20 mm
 *  cap-grid stairstep, and without averaging a muscle's front and back
 *  surfaces that share an XY cell (a Gaussian mean would do that and
 *  crush the sheet). */
const OFFSET_CELL = 0.020;
const OFFSET_SLOPE = 0.40;

function taperedEnvelopeField(
  xs: Float32Array,
  ys: Float32Array,
  dx: Float32Array,
  dz: Float32Array,
  n: number,
): { dx: Float32Array; dz: Float32Array } {
  type OffCell = { minX: number; maxX: number; minZ: number; maxZ: number; cx: number; cy: number };
  const g = new Map<number, OffCell>();
  const key = (ix: number, iy: number) => iy * 1024 + ix;
  const ixOf = (x: number) => Math.floor((x + 0.5) / OFFSET_CELL);
  const iyOf = (y: number) => Math.floor(y / OFFSET_CELL);
  let peak = 0;
  for (let i = 0; i < n; i++) {
    const ox = dx[i]!, oz = dz[i]!;
    if (Math.hypot(ox, oz) < 1e-6) continue;
    peak = Math.max(peak, Math.abs(ox), Math.abs(oz));
    const ix = ixOf(xs[i]!), iy = iyOf(ys[i]!);
    const k = key(ix, iy);
    let c = g.get(k);
    if (!c) {
      c = {
        minX: ox, maxX: ox, minZ: oz, maxZ: oz,
        cx: (ix + 0.5) * OFFSET_CELL - 0.5,
        cy: (iy + 0.5) * OFFSET_CELL,
      };
      g.set(k, c);
    } else {
      if (ox < c.minX) c.minX = ox;
      if (ox > c.maxX) c.maxX = ox;
      if (oz < c.minZ) c.minZ = oz;
      if (oz > c.maxZ) c.maxZ = oz;
    }
  }
  const outX = new Float32Array(n);
  const outZ = new Float32Array(n);
  if (g.size === 0) return { dx: outX, dz: outZ };
  const ring = Math.min(16, Math.ceil(peak / OFFSET_SLOPE / OFFSET_CELL) + 1);
  for (let i = 0; i < n; i++) {
    const x = xs[i]!, y = ys[i]!;
    const ix = ixOf(x), iy = iyOf(y);
    let minX = 0, maxX = 0, minZ = 0, maxZ = 0;
    for (let dy = -ring; dy <= ring; dy++) {
      for (let dcx = -ring; dcx <= ring; dcx++) {
        const c = g.get(key(ix + dcx, iy + dy));
        if (!c) continue;
        // Treat the 20 mm cell as a plateau so a vertex at the cell
        // edge does not lose peak * (cell/2) * slope ≈ 4–6 mm.
        const dist = Math.max(0, Math.hypot(x - c.cx, y - c.cy) - OFFSET_CELL * 0.75);
        const t = OFFSET_SLOPE * dist;
        if (c.minX < 0) minX = Math.min(minX, c.minX + t);
        if (c.maxX > 0) maxX = Math.max(maxX, c.maxX - t);
        if (c.minZ < 0) minZ = Math.min(minZ, c.minZ + t);
        if (c.maxZ > 0) maxZ = Math.max(maxZ, c.maxZ - t);
      }
    }
    // minX/maxX were initialized at 0 and only grow toward the cap;
    // clamp so a taper cannot reverse sign past zero.
    // Front and back surfaces of a thin sheet share an XY cell: the
    // most-negative and most-positive caps are both applied so the
    // whole thickness translates together (a mean would crush it).
    outX[i] = (minX < 0 ? minX : 0) + (maxX > 0 ? maxX : 0);
    outZ[i] = (minZ < 0 ? minZ : 0) + (maxZ > 0 ? maxZ : 0);
  }
  return { dx: outX, dz: outZ };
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
  margin_gluteal_sat_mm: number;
  margin_source: string;
  moved_verts: number;
  considered_verts: number;
  max_pull_mm: number;
  by_muscle: Record<string, { moved: number; max_pull_mm: number }>;
};

/** Pelvic floor (levator ani parts, coccygeus) and the external anal
 *  sphincter lie inside the bony pelvic outlet, on the pubis, the
 *  arcus tendineus, the ischial spine and the coccyx (Gray's Anatomy
 *  42e, pelvic floor), never under the back skin. They follow the pelvis
 *  through the hip-joint seat field; the envelope's posterior slide
 *  auto-classified them as back muscles and slid them 25–75 mm behind
 *  the coccyx (anal sphincter z −19…16 → −88…−55 mm, coccygeus to the
 *  buttock skin at −103 mm), so the envelope leaves them alone. */
export const PELVIC_FLOOR_RE = /^(coccygeus|iliococcygeus|pubococcygeus|puborectalis|external_anal_sphincter)(_[lr])?$/;

function marginFor(joint: string, id = ""): number | null {
  if (joint === "head" || joint === "neck") return null;
  if (PELVIC_FLOOR_RE.test(id)) return null;
  if (joint.startsWith("ball") || joint.startsWith("ankle")) return null;
  if (/gluteus_maximus/.test(id)) return BURBRIDGE_GLUTEAL_SAT_M;
  if (/gluteus_medius|gluteus_minimus/.test(id)) return TUGRUL_VENTROGLUTEAL_SAT_M;
  if (joint.startsWith("wrist")) return MUSCLE_ENVELOPE_MARGIN_M.hand;
  // Arms: poke-only later. Official TARO nearly fills the MH arm, and a
  // Lemon 13 mm both-sides cap had squashed mid-arm AP (packed 87 mm
  // to seated 66 mm at Y=1100).
  if (joint.startsWith("shoulder") || joint.startsWith("elbow")) return 0.002;
  if (joint.startsWith("hip")) return AKYER_THIGH_SAT_M;
  if (joint.startsWith("knee")) return AKYER_CALF_SAT_M;
  return MUSCLE_ENVELOPE_MARGIN_M.trunk;
}

function sideSign(joint: string, id: string): number {
  if (joint.endsWith("L") || id.endsWith("_l")) return 1;
  if (joint.endsWith("R") || id.endsWith("_r")) return -1;
  return 0;
}

/** Named posterior trunk/hip muscles. Also auto-classified when a
 *  muscle's mid-Z at a Y-band is behind the skin mid-Z. */
// gluteus_maximus only: medius/minimus are lateral hip muscles and must
// not be slammed onto the mid-sagittal buttock back (that put them
// several cm behind the skin, shot 169).
const POSTERIOR_SLIDE_RE =
  /trapezius|latissimus|gluteus_maximus|iliocostalis|longissimus|spinalis|multifidus|rhomboid|splenius|semispinalis|quadratus_lumborum/;

const POSTERIOR_MID_BIAS_M = 0.015;
const POSTERIOR_SLIDE_MIN_M = 0.002;
const Y_BAND_M = 0.020;

const KNEE_Y_M = KNEE_HEIGHT_MIDPATELLA_MM / 1000;
/** Half-width of the attachment / SAT-clamp blend BELOW mid-patella.
 *  Mid-calf sits ~86 mm below the knee, so the mid-belly SAT fill is
 *  left intact. */
export const KNEE_BLEND_HALF_M = 0.080;
/** Wider half-width ABOVE mid-patella. An 80 mm thigh blend still
 *  applied the full SAT clamp from ~529 mm up, which pulled the distal
 *  hamstrings ~16–24 mm anterior of packed and opened a C-shaped
 *  popliteal hole in the side silhouette (shots 249 / 327). Mid-thigh
 *  sits ~167 mm above the knee, just outside this 160 mm blend, so the
 *  mid-belly 15 mm SAT cap stays. */
export const KNEE_BLEND_THIGH_HALF_M = 0.160;
/** Engineering residual, not a published insertion length: knee-crossing
 *  official meshes must stay this close to their packed bone/neighbor
 *  contact after the tapered sagittal fill (packed contacts are ~1 mm). */
export const KNEE_ATTACHMENT_MAX_M = 0.012;
/** Only the proximal hamstring / TFL / VL, near the gluteal fold, may
 *  inherit gluteus maximus's posterior slide. A 100 mm 3-D taper alone
 *  had dragged the mid-thigh belly past the SAT cap (0.7 mm back slack)
 *  and was not the cause of the knee gap, but it left no room for SAT. */
const GLUTEAL_FOLLOW_MIN_Y = CROTCH_HEIGHT_MM / 1000 - 0.080;

/** 1 at mid-limb, 0 at mid-patella, smoothstep in between. The thigh
 *  side uses a wider half-width so the popliteal silhouette is not
 *  eaten by the SAT clamp. */
export function kneeAttachmentTaper(y: number): number {
  const half = y >= KNEE_Y_M ? KNEE_BLEND_THIGH_HALF_M : KNEE_BLEND_HALF_M;
  const d = Math.abs(y - KNEE_Y_M);
  if (d >= half) return 1;
  const u = d / half;
  return u * u * (3 - 2 * u);
}

/** Shrink-only slope limit so a deep pole band and a shallow fold band
 *  cannot share a vertical edge that stretches by the full slide (that
 *  had produced 50 mm edge jumps on gluteus maximus). Never increases a
 *  band's |dz|, so the fold is not pulled through the skin. */
function limitBandSlope(bandDz: Map<number, number>, maxSlope = OFFSET_SLOPE, bandM = Y_BAND_M) {
  const maxStep = maxSlope * bandM;
  const keys = [...bandDz.keys()].sort((a, b) => a - b);
  for (let iter = 0; iter < 8; iter++) {
    for (let i = 1; i < keys.length; i++) {
      const k0 = keys[i - 1]!, k1 = keys[i]!;
      const d0 = bandDz.get(k0)!, d1 = bandDz.get(k1)!;
      const gap = Math.abs(k1 - k0) * maxStep;
      if (Math.abs(d1) > Math.abs(d0) + gap) {
        const sign = Math.sign(d1) || -1;
        bandDz.set(k1, sign * (Math.abs(d0) + gap));
      }
    }
    for (let i = keys.length - 2; i >= 0; i--) {
      const k0 = keys[i + 1]!, k1 = keys[i]!;
      const d0 = bandDz.get(k0)!, d1 = bandDz.get(k1)!;
      const gap = Math.abs(k1 - k0) * maxStep;
      if (Math.abs(d1) > Math.abs(d0) + gap) {
        const sign = Math.sign(d1) || -1;
        bandDz.set(k1, sign * (Math.abs(d0) + gap));
      }
    }
  }
}

type ZBand = { zmin: number; zmax: number; xmin: number; xmax: number; sz: number; n: number };

function muscleYBands(pos: Float32Array, muscle: MuscleCatalogEntry): Map<number, ZBand> {
  const bands = new Map<number, ZBand>();
  for (let i = 0; i < muscle.verts; i++) {
    const s = (muscle.v0 + i) * 3;
    const x = pos[s]!, y = pos[s + 1]!, z = pos[s + 2]!;
    const k = Math.floor(y / Y_BAND_M);
    let b = bands.get(k);
    if (!b) {
      b = { zmin: Infinity, zmax: -Infinity, xmin: Infinity, xmax: -Infinity, sz: 0, n: 0 };
      bands.set(k, b);
    }
    if (z < b.zmin) b.zmin = z;
    if (z > b.zmax) b.zmax = z;
    if (x < b.xmin) b.xmin = x;
    if (x > b.xmax) b.xmax = x;
    b.sz += z;
    b.n += 1;
  }
  return bands;
}

const ANTERIOR_LEG_RE =
  /rectus_femoris|vastus_|sartorius|tibialis_anterior|extensor_digitorum_longus|extensor_hallucis_longus/;
const POSTERIOR_LEG_RE = /biceps_femoris|semitendinosus|semimembranosus|gastrocnemius|soleus/;

function isLegSlideJoint(joint: string) {
  return joint === "hipL" || joint === "hipR" || joint === "kneeL" || joint === "kneeR";
}

function applyBandShift(
  pos: Float32Array,
  muscle: MuscleCatalogEntry,
  bandDx: Map<number, number>,
  bandDz: Map<number, number>,
) {
  const keys = new Set([...bandDx.keys(), ...bandDz.keys()]);
  if (!keys.size) return;
  const dxs = new Map(bandDx);
  const dzs = new Map(bandDz);
  for (const k of keys) {
    if (!dxs.has(k)) dxs.set(k, 0);
    if (!dzs.has(k)) dzs.set(k, 0);
  }
  limitBandSlope(dxs);
  limitBandSlope(dzs);
  for (let i = 0; i < muscle.verts; i++) {
    const s = (muscle.v0 + i) * 3;
    const k = Math.floor(pos[s + 1]! / Y_BAND_M);
    const dx = dxs.get(k) ?? 0;
    const dz = dzs.get(k) ?? 0;
    if (dx) pos[s] += dx;
    if (dz) pos[s + 2] += dz;
  }
}

/** Thickness-preserving lateral translation of a same-side thigh or
 *  shank group: if the group's medial edge pokes through the skin,
 *  shift the whole Y-band out (clamped so the lateral edge stays 2 mm
 *  inside). Does not shrink a group that only pokes laterally — that
 *  leftover is a poke cap, not a translation. */
function limbGroupLateralAlign(
  pos: Float32Array,
  catalog: MuscleCatalogEntry[],
  joint: string,
  useGrid: Map<number, Cell>,
  torso: Map<number, Cell>,
) {
  const members = catalog.filter((m) => m.joint === joint);
  if (!members.length) return;
  const sign = sideSign(joint, members[0]!.id);
  if (sign === 0) return;
  const union = new Map<number, ZBand>();
  for (const m of members) {
    const bands = muscleYBands(pos, m);
    for (const [k, b] of bands) {
      let u = union.get(k);
      if (!u) {
        u = { ...b };
        union.set(k, u);
      } else {
        if (b.zmin < u.zmin) u.zmin = b.zmin;
        if (b.zmax > u.zmax) u.zmax = b.zmax;
        if (b.xmin < u.xmin) u.xmin = b.xmin;
        if (b.xmax > u.xmax) u.xmax = b.xmax;
        u.n += b.n;
      }
    }
  }
  const bandDx = new Map<number, number>();
  const POKE = 0.002;
  for (const [k, b] of union) {
    if (b.n < 16) continue;
    const y = (k + 0.5) * Y_BAND_M;
    const xMid = (b.xmin + b.xmax) / 2;
    const skinFb = columnFor(useGrid, torso, xMid, y, joint);
    if (!skinFb || skinFb.zmax - skinFb.zmin < minSlabM(joint)) continue;
    let dx = 0;
    if (sign > 0) {
      if (b.xmin < skinFb.xmin + POKE) dx = skinFb.xmin + POKE - b.xmin;
      if (b.xmax + dx > skinFb.xmax - POKE) dx = Math.min(dx, (skinFb.xmax - POKE) - b.xmax);
    } else {
      if (b.xmax > skinFb.xmax - POKE) dx = (skinFb.xmax - POKE) - b.xmax;
      if (b.xmin + dx < skinFb.xmin + POKE) dx = Math.max(dx, (skinFb.xmin + POKE) - b.xmin);
    }
    if (Math.abs(dx) > 0.001) bandDx.set(k, dx);
  }
  if (!bandDx.size) return;
  for (const k of union.keys()) if (!bandDx.has(k)) bandDx.set(k, 0);
  limitBandSlope(bandDx);
  for (const m of members) {
    for (let i = 0; i < m.verts; i++) {
      const s = (m.v0 + i) * 3;
      const d = bandDx.get(Math.floor(pos[s + 1]! / Y_BAND_M));
      if (d) pos[s] += d;
    }
  }
}

/** Y-band sagittal fill for named anterior / posterior leg muscles,
 *  toward skin ± the cited SAT cap. The shift is tapered to 0 at
 *  mid-patella (and slope-limited) so the quad tendon stays on the
 *  patella, the hamstring tendons on the tibia/fibula, and the
 *  gastrocnemius heads on the femoral condyles. Official meshes are
 *  translated per band, not grown. */
function limbSagittalFill(
  pos: Float32Array,
  muscle: MuscleCatalogEntry,
  margin: number,
  useGrid: Map<number, Cell>,
  torso: Map<number, Cell>,
) {
  const anterior = ANTERIOR_LEG_RE.test(muscle.id);
  const posterior = POSTERIOR_LEG_RE.test(muscle.id);
  if (!anterior && !posterior) return;
  const bands = muscleYBands(pos, muscle);
  const bandDz = new Map<number, number>();
  for (const [k, b] of bands) {
    if (b.n < 8) continue;
    const y = (k + 0.5) * Y_BAND_M;
    const xMid = (b.xmin + b.xmax) / 2;
    const skinFb = columnFor(useGrid, torso, xMid, y, muscle.joint);
    if (!skinFb || skinFb.zmax - skinFb.zmin < minSlabM(muscle.joint)) continue;
    if (skinFb.zmax - margin <= skinFb.zmin + margin) continue;
    let dz = 0;
    if (anterior) {
      const t = skinFb.zmax - margin;
      if (b.zmax < t) dz = t - b.zmax;
    } else {
      const t = skinFb.zmin + margin;
      if (b.zmin > t) dz = t - b.zmin;
    }
    dz *= kneeAttachmentTaper(y);
    if (Math.abs(dz) > 0.001) bandDz.set(k, dz);
  }
  if (!bandDz.size) return;
  for (const [k, b] of bands) if (b.n >= 8 && !bandDz.has(k)) bandDz.set(k, 0);
  applyBandShift(pos, muscle, new Map(), bandDz);
}

/**
 * Thickness-preserving posterior slide: if a posterior muscle's back
 * surface sits short of skin.zmin + margin, translate that Y-band
 * backward up to the cap, without pushing its front past skin.zmax −
 * margin. Applied as a low-frequency field so official inscriptions
 * move together.
 */
function torsoYProfile(torso: Map<number, Cell>): Map<number, { zmin: number; zmax: number; n: number }> {
  const out = new Map<number, { zmin: number; zmax: number; n: number }>();
  for (const [k, c] of torso) {
    const iy = Math.floor(k / 1024);
    if (k - iy * 1024 < 0) continue; // defensive; keys are iy*1024+ix with ix possibly small
    let b = out.get(iy);
    if (!b) {
      b = { zmin: Infinity, zmax: -Infinity, n: 0 };
      out.set(iy, b);
    }
    if (c.zmin < b.zmin) b.zmin = c.zmin;
    if (c.zmax > b.zmax) b.zmax = c.zmax;
    b.n += c.n;
  }
  return out;
}

function yProfileAt(profile: Map<number, { zmin: number; zmax: number; n: number }>, y: number) {
  const iy = iyOf(y);
  let zmin = Infinity, zmax = -Infinity, n = 0;
  for (let d = -1; d <= 1; d++) {
    const b = profile.get(iy + d);
    if (!b) continue;
    if (b.zmin < zmin) zmin = b.zmin;
    if (b.zmax > zmax) zmax = b.zmax;
    n += b.n;
  }
  return n ? { zmin, zmax, n } : null;
}

function posteriorSlideRequired(
  muscle: MuscleCatalogEntry,
  margin: number,
  x: number,
  y: number,
  _z: number,
  bands: Map<number, ZBand>,
  useGrid: Map<number, Cell>,
  torso: Map<number, Cell>,
  yProfile: Map<number, { zmin: number; zmax: number; n: number }>,
): number {
  const b = bands.get(Math.floor(y / Y_BAND_M));
  if (!b || b.n < 8) return 0;
  const named = POSTERIOR_SLIDE_RE.test(muscle.id);
  const skinFb = columnFor(useGrid, torso, x, y, muscle.joint);
  const ySkin = yProfileAt(yProfile, y);
  const isMaximus = /gluteus_maximus/.test(muscle.id);
  // Full-width back only at a deep, complete buttock column. Using it
  // on the inferior gluteal fold (shallower local skin) slid the lobe
  // through the crease (shot 169) and tore it off the hamstrings.
  const deepButtock = Boolean(
    isMaximus &&
      ySkin &&
      skinFb &&
      skinFb.zmax - skinFb.zmin >= 0.120 &&
      skinFb.zmin < -0.080,
  );
  const back = deepButtock ? ySkin : named && !isMaximus && ySkin ? ySkin : skinFb;
  const front = skinFb ?? ySkin;
  if (!back || !front) return 0;
  const skinMid = (back.zmin + front.zmax) / 2;
  const musMid = b.sz / b.n;
  if (!named && musMid >= skinMid + POSTERIOR_MID_BIAS_M) return 0;
  const zMin = back.zmin + margin;
  const zMax = front.zmax - margin;
  if (zMax <= zMin) return 0;
  let d = zMin - b.zmin;
  if (d >= -POSTERIOR_SLIDE_MIN_M) return 0;
  if (b.zmax + d > zMax) d = zMax - b.zmax;
  if (d >= -POSTERIOR_SLIDE_MIN_M) return 0;
  return d;
}


/** After the SAT fill and any neighbor follow, pull a mid-limb Y-band
 *  back to skin ± the cited SAT cap if a later pass overshot (gluteus
 *  follow had left mid-thigh hamstrings 0.7 mm from the skin). Tapered
 *  to poke-only at the knee so attachments can stay on bone. */
function limbSatClearanceClamp(
  pos: Float32Array,
  muscle: MuscleCatalogEntry,
  margin: number,
  useGrid: Map<number, Cell>,
  torso: Map<number, Cell>,
) {
  const anterior = ANTERIOR_LEG_RE.test(muscle.id);
  const posterior = POSTERIOR_LEG_RE.test(muscle.id);
  if (!anterior && !posterior) return;
  const POKE = 0.002;
  const bands = muscleYBands(pos, muscle);
  const bandDz = new Map<number, number>();
  // Per-vertex local columns, not the band's x-mid vs zmin/zmax: a
  // lateral hamstring can sit 0.7 mm from the posterior skin while the
  // mid-X column still looks capped.
  for (let i = 0; i < muscle.verts; i++) {
    const s = (muscle.v0 + i) * 3;
    const x = pos[s]!, y = pos[s + 1]!, z = pos[s + 2]!;
    const k = Math.floor(y / Y_BAND_M);
    const b = bands.get(k);
    if (!b || b.n < 8) continue;
    const skinFb = columnFor(useGrid, torso, x, y, muscle.joint);
    if (!skinFb || skinFb.zmax - skinFb.zmin < minSlabM(muscle.joint)) continue;
    const clear = POKE + (margin - POKE) * kneeAttachmentTaper(y);
    let dz = 0;
    if (anterior) {
      const t = skinFb.zmax - clear;
      if (z > t) dz = t - z;
    } else {
      const t = skinFb.zmin + clear;
      if (z < t) dz = t - z;
    }
    if (Math.abs(dz) <= 0.0005) continue;
    const prev = bandDz.get(k);
    // For a rigid band, take the strongest pull that still seats the
    // closest vert; slope-limited later.
    if (prev == null || Math.abs(dz) > Math.abs(prev)) bandDz.set(k, dz);
  }
  if (!bandDz.size) return;
  for (const [k, b] of bands) if (b.n >= 8 && !bandDz.has(k)) bandDz.set(k, 0);
  applyBandShift(pos, muscle, new Map(), bandDz);
}

function followPackedNeighbors(
  src: Float32Array,
  pos: Float32Array,
  catalog: MuscleCatalogEntry[],
  leaderRe: RegExp,
  followerRe: RegExp,
  taperM: number,
  followerMinY = -Infinity,
) {
  const leaders = catalog.filter((m) => leaderRe.test(m.id));
  if (!leaders.length) return;
  type L = { x: number; y: number; z: number; dx: number; dz: number; side: number };
  const pts: L[] = [];
  for (const m of leaders) {
    const side = m.id.endsWith("_l") ? 1 : m.id.endsWith("_r") ? -1 : 0;
    for (let i = 0; i < m.verts; i++) {
      const s = (m.v0 + i) * 3;
      pts.push({
        x: src[s]!,
        y: src[s + 1]!,
        z: src[s + 2]!,
        dx: pos[s]! - src[s]!,
        dz: pos[s + 2]! - src[s + 2]!,
        side,
      });
    }
  }
  const step = Math.max(1, Math.floor(pts.length / 4000));
  for (const m of catalog) {
    if (!followerRe.test(m.id)) continue;
    const side = m.id.endsWith("_l") ? 1 : m.id.endsWith("_r") ? -1 : 0;
    for (let i = 0; i < m.verts; i++) {
      const s = (m.v0 + i) * 3;
      const x = src[s]!, y = src[s + 1]!, z = src[s + 2]!;
      if (y < followerMinY) continue;
      let best = Infinity, dx = 0, dz = 0;
      for (let k = 0; k < pts.length; k += step) {
        const p = pts[k]!;
        if (side && p.side && side !== p.side) continue;
        const d = Math.hypot(x - p.x, y - p.y, z - p.z);
        if (d < best) {
          best = d;
          dx = p.dx;
          dz = p.dz;
        }
      }
      if (best >= taperM) continue;
      const w = 1 - best / taperM;
      pos[s] += dx * w;
      pos[s + 2] += dz * w;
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
  const yProfile = torsoYProfile(torso);

  const pos = new Float32Array(muscles.positions);
  const moved = new Uint8Array(pos.length / 3);
  const byMuscle: Record<string, { moved: number; max_pull_mm: number }> = {};
  let movedN = 0;
  let considered = 0;
  let maxPull = 0;

  const requiredAt = (
    muscle: MuscleCatalogEntry,
    margin: number,
    x: number,
    y: number,
    z: number,
  ): { dx: number; dz: number } => {
    const sign = sideSign(muscle.joint, muscle.id);
    const useGrid = skinGridFor(muscle.joint, torso, armL, armR, legL, legR);
    const fatOk = usesFatCap(muscle.id, muscle.joint);
    let nx = x, nz = z;
    const skinFb = columnFor(useGrid, torso, x, y, muscle.joint);
    if (skinFb) {
      const zMax = skinFb.zmax - margin;
      const zMin = skinFb.zmin + margin;
      const posterior = POSTERIOR_SLIDE_RE.test(muscle.id);
      const complete = skinFb.zmax - skinFb.zmin >= 0.080;
      // Do not slam a posterior muscle onto a shallow / back-only cell
      // (that had flattened gluteus into a thin anterior wedge).
      if (z > zMax && (!posterior || (complete && z > (skinFb.zmin + skinFb.zmax) / 2))) nz = zMax;
      else if (posterior) {
        // Back containment is a final per-vertex clamp after the
        // Y-band slide. A low-frequency field here dragged the gluteal
        // pole forward from a more anterior lateral cell.
      } else if (z < zMin && zMin < zMax) {
        // Limbs: poke-only (2 mm inside the local back skin). A SAT or
        // Lemon fill here had bunched official bellies or, on the arm,
        // squashed AP. Y-band slides handle the SAT-target fill.
        if (isLimbJoint(muscle.joint)) {
          const pokeMin = skinFb.zmin + 0.002;
          if (z < pokeMin) nz = pokeMin;
        } else {
          nz = zMin;
        }
      }
      if (sign !== 0) {
        const lat = sign > 0 ? skinFb.xmax : -skinFb.xmin;
        const cap = lat - margin;
        if (x * sign > cap && cap > 0.02) nx = sign * cap;
      }
    }
    if (fatOk && fatGrid) {
      const hit = capToFat(nz, nx, y, fatGrid);
      if (hit) nz = hit.z;
    }
    const dx = nx - x, dz = nz - z;
    if (isLimbJoint(muscle.joint) && Math.hypot(dx, dz) > LIMB_POSE_MISMATCH_M) {
      return { dx: 0, dz: 0 };
    }
    return { dx, dz };
  };

  const applyLowFrequencySeat = (muscle: MuscleCatalogEntry, margin: number, residualOnly: boolean) => {
    const n = muscle.verts;
    const xs = new Float32Array(n);
    const ys = new Float32Array(n);
    const dx = new Float32Array(n);
    const dz = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const s = (muscle.v0 + i) * 3;
      const x = pos[s], y = pos[s + 1], z = pos[s + 2];
      xs[i] = x;
      ys[i] = y;
      if (!residualOnly) considered += 1;
      const req = requiredAt(muscle, margin, x, y, z);
      dx[i] = req.dx;
      dz[i] = req.dz;
    }
    const sm = taperedEnvelopeField(xs, ys, dx, dz, n);
    let nMoved = 0;
    let pull = 0;
    for (let i = 0; i < n; i++) {
      const ox = sm.dx[i]!;
      const oz = sm.dz[i]!;
      const d = Math.hypot(ox, oz);
      if (d <= 1e-6) continue;
      const s = (muscle.v0 + i) * 3;
      pos[s] += ox;
      pos[s + 2] += oz;
      moved[muscle.v0 + i] = 1;
      nMoved += 1;
      if (d > pull) pull = d;
      if (d > maxPull) maxPull = d;
    }
    if (nMoved && !residualOnly) {
      movedN += nMoved;
      byMuscle[muscle.id] = { moved: nMoved, max_pull_mm: pull * 1000 };
    } else if (nMoved && byMuscle[muscle.id]) {
      byMuscle[muscle.id]!.moved += nMoved;
    }
    return nMoved;
  };

  for (const muscle of muscles.catalog) {
    const margin = marginFor(muscle.joint, muscle.id);
    if (margin === null) continue;
    // Sagittal slide first, so later anterior caps cannot flatten a
    // muscle that still had unused slack on the back of the skin.
    if (!isLimbJoint(muscle.joint)) {
      const bands = muscleYBands(pos, muscle);
      const useGrid = skinGridFor(muscle.joint, torso, armL, armR, legL, legR);
      // One Z translation per Y-band (thickness-preserving). A low-frequency
      // XY taper diluted the slide at the gluteal pole and left the
      // buttock 6 cm short of the skin (shot 162).
      const bandDz = new Map<number, number>();
      for (const [k, b] of bands) {
        if (b.n < 8) continue;
        const y = (k + 0.5) * Y_BAND_M;
        const xMid = 0; // column/profile lookup is Y-driven for named posterior muscles
        const d = posteriorSlideRequired(muscle, margin, xMid, y, b.sz / b.n, bands, useGrid, torso, yProfile);
        if (d < 0) bandDz.set(k, d);
      }
      if (bandDz.size) {
        for (const [k, b] of bands) {
          if (b.n >= 8 && !bandDz.has(k)) bandDz.set(k, 0);
        }
        // Smooth adjacent bands so a 20 mm step does not shear the sheet.
        const smoothed = new Map<number, number>();
        for (const [k, d] of bandDz) {
          let s = d, w = 1;
          const prev = bandDz.get(k - 1), next = bandDz.get(k + 1);
          if (prev != null) { s += prev; w += 1; }
          if (next != null) { s += next; w += 1; }
          smoothed.set(k, s / w);
        }
        limitBandSlope(smoothed);
        for (let i = 0; i < muscle.verts; i++) {
          const s = (muscle.v0 + i) * 3;
          const k = Math.floor(pos[s + 1]! / Y_BAND_M);
          const d = smoothed.get(k) ?? bandDz.get(k);
          if (d) pos[s + 2] += d;
        }
      }
    }
    applyLowFrequencySeat(muscle, margin, false);
    // Second pass: leftover cap only, also low-frequency, so a tapered
    // residual cannot leave a shelf and is not a per-vertex clamp.
    applyLowFrequencySeat(muscle, margin, true);
    // Tiny leftover (cell-edge / raster) is applied directly. Anything
    // larger stays on the low-frequency field so inscriptions are not
    // stairstepped again.
    const CLEANUP_M = 0.016;
    for (let i = 0; i < muscle.verts; i++) {
      const s = (muscle.v0 + i) * 3;
      const req = requiredAt(muscle, margin, pos[s], pos[s + 1], pos[s + 2]);
      const d = Math.hypot(req.dx, req.dz);
      if (d > 1e-6 && d <= CLEANUP_M) {
        pos[s] += req.dx;
        pos[s + 2] += req.dz;
      }
    }
    if (!isLimbJoint(muscle.joint) && POSTERIOR_SLIDE_RE.test(muscle.id)) {
      const bands = muscleYBands(pos, muscle);
      const useGrid = skinGridFor(muscle.joint, torso, armL, armR, legL, legR);
      const bandDz = new Map<number, number>();
      for (const [k, b] of bands) {
        if (b.n < 8) continue;
        const y = (k + 0.5) * Y_BAND_M;
        const d = posteriorSlideRequired(muscle, margin, 0, y, b.sz / b.n, bands, useGrid, torso, yProfile);
        if (d < 0) bandDz.set(k, d);
      }
      if (bandDz.size) {
        for (const [k, b] of bands) {
          if (b.n >= 8 && !bandDz.has(k)) bandDz.set(k, 0);
        }
      }
      limitBandSlope(bandDz);
      for (let i = 0; i < muscle.verts; i++) {
        const s = (muscle.v0 + i) * 3;
        const k = Math.floor(pos[s + 1]! / Y_BAND_M);
        const d = bandDz.get(k);
        if (d) pos[s + 2] += d;
      }
      // Gluteus maximus: poke-only (2 mm inside the local skin). A
      // Lemon/SAT clamp here would pull the pole forward and undo the
      // Burbridge 33.2 mm target. Other posterior muscles (lats,
      // trapezius, erectors) still cap to the Lemon trunk margin, but
      // as a constant per Y-band so a local cell does not wrinkle the
      // sheet into spikes.
      const POKE_CLEARANCE_M = 0.002;
      const isMaximus = /gluteus_maximus/.test(muscle.id);
      if (isMaximus) {
        for (let i = 0; i < muscle.verts; i++) {
          const s = (muscle.v0 + i) * 3;
          const x = pos[s]!, y = pos[s + 1]!, z = pos[s + 2]!;
          const skinFb = columnFor(useGrid, torso, x, y, muscle.joint);
          if (!skinFb) continue;
          if (skinFb.zmax - skinFb.zmin < minSlabM(muscle.joint)) continue;
          const zMin = skinFb.zmin + POKE_CLEARANCE_M;
          if (z < zMin) pos[s + 2] = zMin;
        }
      } else {
        for (let i = 0; i < muscle.verts; i++) {
          const s = (muscle.v0 + i) * 3;
          const x = pos[s]!, y = pos[s + 1]!, z = pos[s + 2]!;
          const skinFb = columnFor(useGrid, torso, x, y, muscle.joint);
          if (!skinFb) continue;
          const zMin = skinFb.zmin + margin;
          if (skinFb.zmax - skinFb.zmin >= minSlabM(muscle.joint) && z < zMin) {
            pos[s + 2] = zMin;
          }
        }
      }
    }
  }

  // Keep official packed contacts: sliding only gluteus maximus (pelvis
  // joint) left a 60 mm gap to the hamstrings, which are hip-parented
  // and skipped by the Y-band slide (shot 162/201 hanging lobe). Each
  // follower vertex takes a tapered share of its nearest same-side
  // leader's packed-to-seated delta. Distal insertions (far from the
  // packed contact) stay put. No volume is invented.
  // Legs: official TARO thigh/calf bulk is not squashed in AP, but it
  // sits bunched in the middle of the wider MH limb (shot 213). A
  // medial group shift (calf was ~20 mm through the medial skin) plus
  // a SAT-capped sagittal fill of quads / hamstrings / tibialis /
  // gastroc seats the official meshes toward skin minus Akyer SAT
  // without inventing volume. Arms stay poke-only (pose mismatch).
  for (const joint of ["hipL", "hipR", "kneeL", "kneeR"] as const) {
    const useGrid = skinGridFor(joint, torso, armL, armR, legL, legR);
    limbGroupLateralAlign(pos, muscles.catalog, joint, useGrid, torso);
  }
  for (const muscle of muscles.catalog) {
    if (!isLegSlideJoint(muscle.joint)) continue;
    const margin = marginFor(muscle.joint, muscle.id);
    if (margin == null) continue;
    const useGrid = skinGridFor(muscle.joint, torso, armL, armR, legL, legR);
    limbSagittalFill(pos, muscle, margin, useGrid, torso);
  }

  followPackedNeighbors(
    muscles.positions,
    pos,
    muscles.catalog,
    /gluteus_maximus/,
    /biceps_femoris_lh|semitendinosus|semimembranosus|tensor_fasciae_latae|vastus_lateralis/,
    0.100,
    GLUTEAL_FOLLOW_MIN_Y,
  );
  for (const muscle of muscles.catalog) {
    if (!isLegSlideJoint(muscle.joint)) continue;
    const margin = marginFor(muscle.joint, muscle.id);
    if (margin == null) continue;
    const useGrid = skinGridFor(muscle.joint, torso, armL, armR, legL, legR);
    limbSatClearanceClamp(pos, muscle, margin, useGrid, torso);
  }

  const log: MuscleEnvelopeLog = {
    margin_trunk_mm: MUSCLE_ENVELOPE_MARGIN_M.trunk * 1000,
    margin_hand_mm: MUSCLE_ENVELOPE_MARGIN_M.hand * 1000,
    margin_gluteal_sat_mm: BURBRIDGE_GLUTEAL_SAT_M * 1000,
    margin_source:
      "Lemon et al. 2021, 12.98 mm skin-to-anterior-sternal-cortex (women n=21), already cited as SOFT_TISSUE_M.sternum; Serup 1984, 1.7 mm, already cited for the dorsal fingers; Burbridge 2007, 33.2 mm female gluteal SAT (CT, n=148) for gluteus maximus; Tuğrul et al. 2020, 17.04 mm female ventrogluteal SAT (ultrasound, n=75) for gluteus medius/minimus; Akyer et al. 2014, ultrasound, 50 women 20–70 y, mid-thigh SAT 15.0 mm and calf SAT 11.1 mm for the leg envelope. Arms use a 2 mm poke-only cap (official bulk already fills the MH arm; a Lemon both-sides cap had squashed mid-arm AP). Official HRA fat posterior surface is the cap where that mesh is present (abdomen and breast only; no gluteal fat sheet).",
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
    const margin = marginFor(muscle.joint, muscle.id);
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
