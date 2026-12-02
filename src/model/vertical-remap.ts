/**
 * Shared vertical field for the pelvis raise: longer femurs, raised
 * iliocristale, compressed abdomen, fixed knees / feet / suprasternale /
 * crown. Keep in sync with src/model/vertical-remap.json and
 * scripts/vertical_remap.py (ANSUR II women, n=1986, Gordon et al. 2014).
 *
 * Seats, the breast wrap and every other display step run in the original
 * (unmapped) frame, exactly as on abe8ffb. This field is applied ONCE, as
 * the last deformation, to every displayed mesh so attachments move
 * together. Hanging-arm / scapula / clavicle verts use the same arm-weight
 * fade as the skin. Pelvic bones take a rigid raise so innominate height
 * is preserved.
 */
import type { MakeHumanSkinData } from "./mh-skin.ts";
import type { MusclesData } from "./bp3d-muscles.ts";
import { insideSkinByParity, keepInsideSkin, SKIN_MARGIN_M } from "./arm-flexor-seat.ts";
import { makeMeshSdf } from "./mesh-sdf.ts";
import { BURBRIDGE_GLUTEAL_SAT_M } from "./derived-sat.ts";
import { isGlutealSkin } from "./leg-pose-seat.ts";
import { buildSkinSurfaceIndex, signedSkinDistance } from "./skin-surface-distance.ts";

/** Distal femoral condyles, unmapped displayed skeleton (abe8ffb). */
export const KNEE_Y = 0.4608;
/** Approximate femoral head y, unmapped displayed skeleton. */
export const HIP_JOINT_Y = 0.80224;
/** Highest point of the seated hip bones, unmapped. */
export const ILIOCRISTALE_Y = 0.94912;
/** Manubrium jugular (stays). */
export const SUPRASTERNALE_Y = 1.31651;
/** ANSUR II women, n=1986, chestheight mean (bustpoint). Not a field knot. */
export const CHESTHEIGHT_Y = 1.17164;
/** ANSUR II women, n=1986, iliocristaleheight mean (m). */
export const ILIOCRISTALE_TARGET_Y = 0.99573;
/** ILIOCRISTALE_TARGET_Y − ILIOCRISTALE_Y. */
export const HIP_RAISE_M = 0.04661;

const SHAFT0 = HIP_JOINT_Y - KNEE_Y;
const SHAFT1 = HIP_JOINT_Y + HIP_RAISE_M - KNEE_Y;
const SHAFT_SLOPE = SHAFT1 / SHAFT0;

/**
 * Half-width of the C1 Hermite blends at the knee (right-sided, so feet
 * stay identity) and hip (right-sided, so the shaft — and the gluteal SAT
 * band — stay on the old linear stretch up to the joint, and mapY(hip) stays hip+Δ).
 */
export const BLEND_H = 0.025;
/**
 * Unmapped bust band: official breast-fat lower extent is ~1.130 m
 * (HRA v1.10, after the abe8ffb wrap). Identity / rigid Δ = 0 here so the
 * crest→jugular shortening does not pancake the breast or break the
 * Huang 1.45 mm skin clearance. Upper end sits below the axillary tail
 * (mammary ymax ~1.249 m) so the jugular can stay fixed with slope 1.
 */
export const BREAST_Y0 = 1.135;
export const BREAST_Y1 = 1.245;
export const BREAST_DELTA = 0;
/** Uniform slope of the abdomen piece between the C1 end-blends (crest → IMF). */
const ABDO_SLOPE = (BREAST_Y0 + BREAST_DELTA - ILIOCRISTALE_TARGET_Y) / (BREAST_Y0 - ILIOCRISTALE_Y);
function abdoLinear(y: number): number {
  return ILIOCRISTALE_TARGET_Y + (y - ILIOCRISTALE_Y) * ABDO_SLOPE;
}

function hermite(y: number, y0: number, f0: number, s0: number, y1: number, f1: number, s1: number): number {
  const dx = y1 - y0;
  const t = (y - y0) / dx;
  const t2 = t * t, t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * f0 + (t3 - 2 * t2 + t) * dx * s0 + (-2 * t3 + 3 * t2) * f1 + (t3 - t2) * dx * s1;
}

function hermiteDeriv(y: number, y0: number, f0: number, s0: number, y1: number, f1: number, s1: number): number {
  const dx = y1 - y0;
  const t = (y - y0) / dx;
  const dh00 = 6 * t * t - 6 * t;
  const dh10 = 3 * t * t - 4 * t + 1;
  const dh01 = -6 * t * t + 6 * t;
  const dh11 = 3 * t * t - 2 * t;
  return (dh00 * f0 + dh10 * dx * s0 + dh01 * f1 + dh11 * dx * s1) / dx;
}

function shaftLinear(y: number): number {
  return KNEE_Y + (y - KNEE_Y) * SHAFT_SLOPE;
}

function invHermite(target: number, y0: number, f0: number, s0: number, y1: number, f1: number, s1: number): number {
  let y = y0 + (y1 - y0) * 0.5;
  for (let i = 0; i < 40; i++) {
    const f = hermite(y, y0, f0, s0, y1, f1, s1) - target;
    const d = hermiteDeriv(y, y0, f0, s0, y1, f1, s1);
    if (Math.abs(f) < 1e-15) break;
    const step = f / (d === 0 ? 1 : d);
    y -= step;
    if (y < y0) y = y0;
    if (y > y1) y = y1;
    if (Math.abs(step) < 1e-15) break;
  }
  return y;
}

/** Body-axis y after the raise. Identity below the knee, through the bust band, and at/above the jugular. C1 everywhere. */
export function mapY(y: number): number {
  if (y <= KNEE_Y) return y;
  const kneeBlend = KNEE_Y + BLEND_H;
  if (y <= kneeBlend) {
    return hermite(y, KNEE_Y, KNEE_Y, 1, kneeBlend, shaftLinear(kneeBlend), SHAFT_SLOPE);
  }
  if (y <= HIP_JOINT_Y) return shaftLinear(y);
  const hipBlend = HIP_JOINT_Y + BLEND_H;
  if (y <= hipBlend) {
    return hermite(y, HIP_JOINT_Y, HIP_JOINT_Y + HIP_RAISE_M, SHAFT_SLOPE, hipBlend, hipBlend + HIP_RAISE_M, 1);
  }
  if (y <= ILIOCRISTALE_Y) return y + HIP_RAISE_M;
  const abdoLo = ILIOCRISTALE_Y + BLEND_H;
  const abdoHi = BREAST_Y0 - BLEND_H;
  if (y <= abdoLo) {
    return hermite(y, ILIOCRISTALE_Y, ILIOCRISTALE_TARGET_Y, 1, abdoLo, abdoLinear(abdoLo), ABDO_SLOPE);
  }
  if (y <= abdoHi) return abdoLinear(y);
  if (y <= BREAST_Y0) {
    return hermite(y, abdoHi, abdoLinear(abdoHi), ABDO_SLOPE, BREAST_Y0, BREAST_Y0 + BREAST_DELTA, 1);
  }
  if (y <= BREAST_Y1) return y + BREAST_DELTA;
  if (y <= SUPRASTERNALE_Y) return y; // BREAST_DELTA is 0; slope 1 to the jugular
  return y;
}

/** d(mapY)/dy. Continuous (C1 field). */
export function dMapY(y: number): number {
  if (y <= KNEE_Y) return 1;
  const kneeBlend = KNEE_Y + BLEND_H;
  if (y <= kneeBlend) return hermiteDeriv(y, KNEE_Y, KNEE_Y, 1, kneeBlend, shaftLinear(kneeBlend), SHAFT_SLOPE);
  if (y <= HIP_JOINT_Y) return SHAFT_SLOPE;
  const hipBlend = HIP_JOINT_Y + BLEND_H;
  if (y <= hipBlend) return hermiteDeriv(y, HIP_JOINT_Y, HIP_JOINT_Y + HIP_RAISE_M, SHAFT_SLOPE, hipBlend, hipBlend + HIP_RAISE_M, 1);
  if (y <= ILIOCRISTALE_Y) return 1;
  const abdoLo = ILIOCRISTALE_Y + BLEND_H;
  const abdoHi = BREAST_Y0 - BLEND_H;
  if (y <= abdoLo) return hermiteDeriv(y, ILIOCRISTALE_Y, ILIOCRISTALE_TARGET_Y, 1, abdoLo, abdoLinear(abdoLo), ABDO_SLOPE);
  if (y <= abdoHi) return ABDO_SLOPE;
  if (y <= BREAST_Y0) return hermiteDeriv(y, abdoHi, abdoLinear(abdoHi), ABDO_SLOPE, BREAST_Y0, BREAST_Y0 + BREAST_DELTA, 1);
  return 1;
}

/** Inverse of mapY (world y back to the unmapped packed frame). */
export function invMapY(y: number): number {
  if (y <= KNEE_Y) return y;
  const kneeBlend = KNEE_Y + BLEND_H;
  const kneeBlendOut = shaftLinear(kneeBlend);
  if (y <= kneeBlendOut) {
    return invHermite(y, KNEE_Y, KNEE_Y, 1, kneeBlend, kneeBlendOut, SHAFT_SLOPE);
  }
  if (y <= HIP_JOINT_Y + HIP_RAISE_M) return KNEE_Y + (y - KNEE_Y) * (SHAFT0 / SHAFT1);
  const hipBlend = HIP_JOINT_Y + BLEND_H;
  const hipBlendOut = hipBlend + HIP_RAISE_M;
  if (y <= hipBlendOut) {
    return invHermite(y, HIP_JOINT_Y, HIP_JOINT_Y + HIP_RAISE_M, SHAFT_SLOPE, hipBlend, hipBlendOut, 1);
  }
  if (y <= ILIOCRISTALE_TARGET_Y) return y - HIP_RAISE_M;
  const abdoLo = ILIOCRISTALE_Y + BLEND_H;
  const abdoHi = BREAST_Y0 - BLEND_H;
  const abdoLoOut = abdoLinear(abdoLo);
  const abdoHiOut = abdoLinear(abdoHi);
  const breast0Out = BREAST_Y0 + BREAST_DELTA;
  if (y <= abdoLoOut) {
    return invHermite(y, ILIOCRISTALE_Y, ILIOCRISTALE_TARGET_Y, 1, abdoLo, abdoLoOut, ABDO_SLOPE);
  }
  if (y <= abdoHiOut) return ILIOCRISTALE_Y + (y - ILIOCRISTALE_TARGET_Y) / ABDO_SLOPE;
  if (y <= breast0Out) {
    return invHermite(y, abdoHi, abdoHiOut, ABDO_SLOPE, BREAST_Y0, breast0Out, 1);
  }
  if (y <= SUPRASTERNALE_Y) return y - BREAST_DELTA;
  return y;
}

/** Hip bones, sacrum and coccyx rise rigidly so innominate height is preserved. */
export function isPelvisBone(english: string): boolean {
  return /(^| )((left|right) hip bone|sacrum|coccyx)$/i.test(english.trim());
}

/** In-place y-map of a packed xyz buffer. Optional per-vertex weight in [0,1]. */
export function mapPositions(positions: Float32Array, weight?: ArrayLike<number>): void {
  const n = positions.length / 3;
  for (let i = 0; i < n; i++) {
    const w = weight ? weight[i]! : 1;
    if (w <= 0) continue;
    const y = positions[i * 3 + 1]!;
    const y2 = mapY(y);
    if (w >= 1) positions[i * 3 + 1] = y2;
    else positions[i * 3 + 1] = y + w * (y2 - y);
  }
}

/** Rigid +HIP_RAISE_M (pelvis bones). Optional per-vertex weight in [0,1]. */
export function raisePositions(positions: Float32Array, weight?: ArrayLike<number>): void {
  const n = positions.length / 3;
  for (let i = 0; i < n; i++) {
    const w = weight ? weight[i]! : 1;
    if (w <= 0) continue;
    positions[i * 3 + 1] = positions[i * 3 + 1]! + w * HIP_RAISE_M;
  }
}

export function remapYBounds(positions: Float32Array): { ymin: number; ymax: number } {
  let ymin = Infinity, ymax = -Infinity;
  for (let i = 1; i < positions.length; i += 3) {
    const y = positions[i]!;
    if (y < ymin) ymin = y;
    if (y > ymax) ymax = y;
  }
  return { ymin, ymax };
}

/**
 * Hanging arm + hand. Scapula and clavicle are NOT skipped: they follow
 * the skin's arm-weight fade so attachment points move together.
 */
export const ARM_BONE_RE =
  /humerus|radius|ulna|metacarpal|\bcapitate\b|\bhamate\b|\blunate\b|\bpisiform\b|\bscaphoid\b|\btrapezium\b|\btrapezoid\b|\btriquetral\b|phalanx of (left|right) (thumb|index|middle|ring|little)/i;

/** Upper-limb muscles (not biceps femoris or extensor digitorum longus of the leg). */
export const ARM_MUSCLE_RE =
  /(^|_)(deltoid|supraspinatus|infraspinatus|subscapularis|teres_major|teres_minor|biceps_brachii|triceps_brachii|brachialis|brachioradialis|coracobrachialis|anconeus|supinator|pronator_teres|pronator_quadratus|palmaris_longus|flexor_carpi|extensor_carpi|flexor_digitorum_superficialis|flexor_digitorum_profundus|flexor_digiti_minimi_of_hand|extensor_digitorum_[lr]|extensor_digiti_minimi|extensor_indicis|abductor_pollicis|extensor_pollicis|flexor_pollicis|opponens_pollicis|opponens_digiti|abductor_digiti_minimi_of_hand|lumbrical_of_hand|palmar_interosse|dorsal_interosseous_of_hand)(_|$)/i;

/** Scapula / clavicle: follow the skin fade (not a hard skip). */
export const GIRDLE_BONE_RE = /\bscapula\b|\bclavicle\b/i;

export function isArmBone(english: string): boolean {
  return ARM_BONE_RE.test(english);
}

export function isGirdleBone(english: string): boolean {
  return GIRDLE_BONE_RE.test(english);
}

export function isArmMuscle(id: string): boolean {
  return ARM_MUSCLE_RE.test(id);
}

export function mapCatalogMeshes(
  positions: Float32Array,
  catalog: readonly { v0: number; verts: number; english?: string; id?: string }[],
  skip: (name: string) => boolean,
): void {
  for (const c of catalog) {
    const name = c.english ?? c.id ?? "";
    if (skip(name)) continue;
    const end = c.v0 + c.verts;
    for (let i = c.v0; i < end; i++) positions[i * 3 + 1] = mapY(positions[i * 3 + 1]!);
  }
}

export function applyRemapToIndexed(
  data: { positions: Float32Array; ymin: number; ymax: number; catalog: readonly { v0: number; verts: number; english?: string; id?: string }[] },
  skip: (name: string) => boolean,
): void {
  mapCatalogMeshes(data.positions, data.catalog, skip);
  const b = remapYBounds(data.positions);
  data.ymin = b.ymin;
  data.ymax = b.ymax;
}

/** MANN-K skin bones 5–10 are the hanging arms (shoulder/elbow/wrist L/R). */
const ARM_JOINT_LO = 5;
const ARM_JOINT_HI = 10;

/**
 * Per-vertex map weight for the skin: 1 on the torso/legs, 0 on the
 * hanging arm, a smoothstep across the shoulder (arm weight 0.10–0.55).
 */
export function skinArmFade(skin: { skinIndex: ArrayLike<number>; skinWeight: ArrayLike<number> }): Float32Array {
  const n = skin.skinIndex.length / 4;
  const fade = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let wArm = 0;
    for (let k = 0; k < 4; k++) {
      const idx = skin.skinIndex[i * 4 + k]!;
      if (idx >= ARM_JOINT_LO && idx <= ARM_JOINT_HI) wArm += skin.skinWeight[i * 4 + k]!;
    }
    const t = Math.min(1, Math.max(0, (wArm - 0.10) / 0.45));
    fade[i] = 1 - t;
  }
  return fade;
}

const FADE_CELL = 0.02;

/** Nearest-skin fade sampled onto another mesh, so attachments move with the skin. */
export function weightsFromSkinFade(
  positions: Float32Array,
  skinPos: Float32Array,
  fade: ArrayLike<number>,
): Float32Array {
  const grid = new Map<string, number[]>();
  const ns = skinPos.length / 3;
  const key = (x: number, y: number, z: number) => `${x},${y},${z}`;
  for (let i = 0; i < ns; i++) {
    const k = key(
      Math.floor(skinPos[i * 3]! / FADE_CELL),
      Math.floor(skinPos[i * 3 + 1]! / FADE_CELL),
      Math.floor(skinPos[i * 3 + 2]! / FADE_CELL),
    );
    let list = grid.get(k);
    if (!list) grid.set(k, (list = []));
    list.push(i);
  }
  const n = positions.length / 3;
  const out = new Float32Array(n);
  out.fill(1);
  for (let i = 0; i < n; i++) {
    const px = positions[i * 3]!, py = positions[i * 3 + 1]!, pz = positions[i * 3 + 2]!;
    const cx = Math.floor(px / FADE_CELL), cy = Math.floor(py / FADE_CELL), cz = Math.floor(pz / FADE_CELL);
    let bestI = -1, bestD = Infinity;
    for (let r = 0; r <= 3 && bestI < 0; r++) {
      for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) for (let c = -r; c <= r; c++) {
        const list = grid.get(key(cx + a, cy + b, cz + c));
        if (!list) continue;
        for (const j of list) {
          const d = (skinPos[j * 3]! - px) ** 2 + (skinPos[j * 3 + 1]! - py) ** 2 + (skinPos[j * 3 + 2]! - pz) ** 2;
          if (d < bestD) { bestD = d; bestI = j; }
        }
      }
    }
    if (bestI >= 0) out[i] = fade[bestI]!;
  }
  return out;
}

export function recomputeNormals(positions: Float32Array, indices: ArrayLike<number>, normals: Float32Array): void {
  normals.fill(0);
  for (let t = 0; t < indices.length; t += 3) {
    const a = indices[t]! * 3, b = indices[t + 1]! * 3, c = indices[t + 2]! * 3;
    const e1x = positions[b]! - positions[a]!, e1y = positions[b + 1]! - positions[a + 1]!, e1z = positions[b + 2]! - positions[a + 2]!;
    const e2x = positions[c]! - positions[a]!, e2y = positions[c + 1]! - positions[a + 1]!, e2z = positions[c + 2]! - positions[a + 2]!;
    const nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
    normals[a] += nx; normals[a + 1] += ny; normals[a + 2] += nz;
    normals[b] += nx; normals[b + 1] += ny; normals[b + 2] += nz;
    normals[c] += nx; normals[c + 1] += ny; normals[c + 2] += nz;
  }
  for (let i = 0; i < normals.length; i += 3) {
    const l = Math.hypot(normals[i]!, normals[i + 1]!, normals[i + 2]!) || 1;
    normals[i]! /= l; normals[i + 1]! /= l; normals[i + 2]! /= l;
  }
}

export type CatalogEntry = { v0: number; verts: number; english?: string; id?: string; i0?: number; indices?: number };
export type RemapMesh = {
  positions: Float32Array;
  ymin?: number;
  ymax?: number;
  catalog?: readonly CatalogEntry[];
  /** "skeleton" uses rigid pelvis raise + skin fade on arm/girdle bones. */
  kind?: "skeleton" | "muscles" | "generic";
  /** Post-map omphalion x-cinch (fat / abdominal skin envelope). Never on bones or viscera. */
  cinch?: boolean;
  /** Muscle index buffer, required for post-map keepInsideSkin. */
  indices?: ArrayLike<number>;
  /** Vertex normals, if present, are recomputed after map-last (and after the cinch). */
  normals?: Float32Array;
  /** After the y-map (and waist cinch), push this muscle mesh 1 mm inside the skin. Not on pack references. */
  keepInside?: boolean;
};

export type DisplayRemapTargets = {
  skin?: {
    positions: Float32Array;
    normals?: Float32Array;
    indices?: ArrayLike<number>;
    skinIndex: ArrayLike<number>;
    skinWeight: ArrayLike<number>;
    ymin?: number;
    ymax?: number;
  };
  skeleton?: RemapMesh;
  meshes?: RemapMesh[];
};

const applied = new WeakSet<Float32Array>();

function stampBounds(mesh: RemapMesh): void {
  if (mesh.ymin != null || mesh.ymax != null) {
    const b = remapYBounds(mesh.positions);
    mesh.ymin = b.ymin;
    mesh.ymax = b.ymax;
  }
}

/** Topology key so every copy of the same pack shares one fade-by-index array. */
function topologyKey(mesh: RemapMesh): string | null {
  if (!mesh.catalog?.length) return null;
  const a = mesh.catalog[0]!, b = mesh.catalog[mesh.catalog.length - 1]!;
  return `${mesh.positions.length}:${mesh.catalog.length}:${a.v0}:${a.verts}:${a.id ?? a.english ?? ""}:${b.v0}:${b.verts}:${b.id ?? b.english ?? ""}`;
}

function fadeWeightsForMesh(
  mesh: RemapMesh,
  fade: Float32Array,
  skinPos: Float32Array,
  cache?: Map<string, Float32Array>,
): Float32Array {
  const k = topologyKey(mesh);
  if (k && cache) {
    let w = cache.get(k);
    if (!w) {
      w = weightsFromSkinFade(mesh.positions, skinPos, fade);
      cache.set(k, w);
    }
    return w;
  }
  return weightsFromSkinFade(mesh.positions, skinPos, fade);
}

function mapMesh(mesh: RemapMesh, fade: Float32Array | null, skinPos: Float32Array | null, fadeCache?: Map<string, Float32Array>): void {
  if (applied.has(mesh.positions)) return;
  const kind = mesh.kind ?? (mesh.catalog ? "generic" : "generic");
  if (kind === "skeleton" && mesh.catalog) {
    for (const c of mesh.catalog) {
      const name = c.english ?? c.id ?? "";
      const end = c.v0 + c.verts;
      if (isPelvisBone(name)) {
        for (let i = c.v0; i < end; i++) mesh.positions[i * 3 + 1] = mesh.positions[i * 3 + 1]! + HIP_RAISE_M;
        continue;
      }
      const needsFade = isArmBone(name) || isGirdleBone(name);
      if (needsFade && fade && skinPos) {
        const w = fadeWeightsForMesh(mesh, fade, skinPos, fadeCache);
        for (let i = 0; i < c.verts; i++) {
          const o = (c.v0 + i) * 3 + 1;
          const y = mesh.positions[o]!;
          mesh.positions[o] = y + w[c.v0 + i]! * (mapY(y) - y);
        }
      } else if (!isArmBone(name)) {
        for (let i = c.v0; i < end; i++) mesh.positions[i * 3 + 1] = mapY(mesh.positions[i * 3 + 1]!);
      }
      // pure arm bones with no skin fade available: leave unmapped
    }
  } else if (mesh.catalog && (kind === "muscles" || kind === "generic")) {
    for (const c of mesh.catalog) {
      const name = c.english ?? c.id ?? "";
      const end = c.v0 + c.verts;
      // Prefer catalog id: english is "right deltoid", which the id-shaped
      // ARM_MUSCLE_RE does not match. Using english alone skipped the fade
      // and left pack vs seated stretch sampling a full mapY.
      const idName = `${c.id ?? ""} ${name}`;
      // Rotator cuff sits on the scapula and is mapY'd in full, like the
      // torso; a skin-fade gradient sheared infraspinatus faces vs mapY(pack).
      const rotator = /infraspinatus|supraspinatus|subscapularis|teres_major|teres_minor|biceps_brachii|coracobrachialis/i.test(idName);
      const armish = !rotator && (isArmMuscle(c.id ?? "") || isArmMuscle(name) || isArmBone(name) || isGirdleBone(name));
      if (armish && fade && skinPos) {
        const w = fadeWeightsForMesh(mesh, fade, skinPos, fadeCache);
        for (let i = 0; i < c.verts; i++) {
          const o = (c.v0 + i) * 3 + 1;
          const y = mesh.positions[o]!;
          mesh.positions[o] = y + w[c.v0 + i]! * (mapY(y) - y);
        }
      } else if (!armish) {
        for (let i = c.v0; i < end; i++) mesh.positions[i * 3 + 1] = mapY(mesh.positions[i * 3 + 1]!);
      }
    }
  } else if (fade && skinPos) {
    mapPositions(mesh.positions, weightsFromSkinFade(mesh.positions, skinPos, fade));
  } else {
    mapPositions(mesh.positions);
  }
  applied.add(mesh.positions);
  stampBounds(mesh);
}

/**
 * Final display pass: apply the shared field in place to already-seated
 * meshes. Safe to call twice on the same buffers (no-op the second time).
 * Compare official-pack stretch/volume tests to a copy run through this
 * same function (mapY(pack)), not the unmapped pack. Arm-weight fade is one
 * scalar per vertex index, computed once from the first mesh of a given
 * topology (the pack, if it is listed first) and applied identically to
 * every copy, so the reference and the displayed mesh share the same map.
 * mapY itself is still evaluated at each mesh's own y, so seated muscles
 * stay in the mapped skin / bone frame.
 */
export type DisplayRemapOpts = {
  /**
   * After the y-map, an x-only cinch of the omphalion station toward the
   * ANSUR II female waist (860.94 mm, n=1986). The y-map moves a lower,
   * wider section onto that floor height; this restores the tape without
   * touching y or the breast band (weight 0 above 1.05 m). Default on
   * for a full skin (n > 1000), off for the tiny unit-test meshes.
   * Applied to the skin and to meshes flagged `cinch: true` (fat);
   * not to bones or viscera.
   */
  cinchWaist?: boolean;
};

/**
 * Display-path gate. Off by default: the mannequin stays in the unmapped
 * (abe8ffb) frame, which is visually clean. The remap field, C1 mapY, rigid
 * bust band, shared cinch, surface tests and SAT/texture sync stay in tree
 * and are still exercised by tests that call applyDisplayVerticalRemap
 * directly. Flip this to true to show the mapped figure.
 */
export const DISPLAY_MAP_LAST = false;

/** Unmapped-y band in which the map+cinch displacement is Taubin-smoothed. */
export const D_SMOOTH_Y0 = 0.80;
export const D_SMOOTH_Y1 = 1.15;
export const D_SMOOTH_FADE = 0.03;
/** Tight pin around the unmapped iliocristale ring so the ANSUR raise stays. */
export const D_SMOOTH_ANCHOR_R = 0.010;
export const D_SMOOTH_ITERS = 12;
export const D_SMOOTH_LAMBDA = 0.5;
export const D_SMOOTH_MU = -0.53;

function smoothstep(a: number, b: number, x: number): number {
  if (a === b) return x >= b ? 1 : 0;
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/** 1 inside the open band, 0 outside, smoothstep fade at each edge. */
export function dSmoothBandWeight(yUnmapped: number): number {
  return smoothstep(D_SMOOTH_Y0, D_SMOOTH_Y0 + D_SMOOTH_FADE, yUnmapped)
    * (1 - smoothstep(D_SMOOTH_Y1 - D_SMOOTH_FADE, D_SMOOTH_Y1, yUnmapped));
}

/** 1 at an anchor (hold the original d), 0 away from it. */
export function dSmoothPinWeight(yUnmapped: number): number {
  // Suprasternale and stature already sit outside the band. Iliocristale
  // is inside it and must keep the ANSUR II raise (0.94912 → 0.99573).
  const d = Math.abs(yUnmapped - ILIOCRISTALE_Y);
  if (d >= D_SMOOTH_ANCHOR_R) return 0;
  return 1 - smoothstep(0, D_SMOOTH_ANCHOR_R, d);
}

export function applyDisplayVerticalRemap(targets: DisplayRemapTargets, opts?: DisplayRemapOpts): void {
  let fade: Float32Array | null = null;
  // Sample nearest-skin fade from UNMAPPED skin so attachments share the skin's
  // pre-map neighbourhood. Mapping the skin first would look up faded weights
  // in the wrong frame.
  let skinPosUnmapped: Float32Array | null = null;
  const skin = targets.skin;
  if (skin) {
    fade = skinArmFade(skin);
    if (!applied.has(skin.positions)) {
      skinPosUnmapped = skin.positions.slice();
      mapPositions(skin.positions, fade);
      if (skin.normals && skin.indices) recomputeNormals(skin.positions, skin.indices, skin.normals);
      const b = remapYBounds(skin.positions);
      if (skin.ymin != null) skin.ymin = b.ymin;
      if (skin.ymax != null) skin.ymax = b.ymax;
      applied.add(skin.positions);
    }
  }
  const fadeCache = new Map<string, Float32Array>();
  // Sample fade from the last mesh of each topology (the displayed / seated
  // copy, still unmapped) and reuse those per-index weights on the pack, so
  // the reference and the display share the same map and the display is
  // sampled in its own unmapped pose.
  if (fade && skinPosUnmapped && targets.meshes) {
    for (const m of targets.meshes) {
      const k = topologyKey(m);
      if (k) fadeCache.set(k, weightsFromSkinFade(m.positions, skinPosUnmapped, fade));
    }
  }
  // Unmapped copies for sampling the smoothed field at the same pre-map
  // position the fade already uses (nearest skin vertex).
  const skelUnmapped = targets.skeleton && !applied.has(targets.skeleton.positions)
    ? targets.skeleton.positions.slice() : null;
  const meshUnmapped = (targets.meshes ?? []).map((m) => applied.has(m.positions) ? null : m.positions.slice());
  if (targets.skeleton) mapMesh(targets.skeleton, fade, skinPosUnmapped, fadeCache);
  if (targets.meshes) for (const m of targets.meshes) mapMesh(m, fade, skinPosUnmapped, fadeCache);
  const nSkin = skin ? skin.positions.length / 3 : 0;
  const wantCinch = opts?.cinchWaist ?? nSkin > 1000;
  if (wantCinch && skin) cinchOmphalion(targets, fade);
  if (skin && skinPosUnmapped && skin.indices && nSkin > 1000) {
    smoothDisplacementField(targets, skinPosUnmapped, skelUnmapped, meshUnmapped);
  }
  recomputeMappedNormals(targets);
  if (skin) keepDisplayMusclesInsideSkin(targets, skin);
}

/**
 * Smooth d = mapped − unmapped on the skin graph (Taubin λ|μ, Taubin 1995)
 * inside the unmapped band [0.80, 1.15], fade at the edges, hold d at the
 * iliocristale ring. The residual (smooth − raw) is the same spatial field
 * for every remapped layer, sampled at the unmapped position.
 */
function smoothDisplacementField(
  targets: DisplayRemapTargets,
  skinUnmapped: Float32Array,
  skelUnmapped: Float32Array | null,
  meshUnmapped: (Float32Array | null)[],
): void {
  const skin = targets.skin!;
  const idx = skin.indices!;
  const n = skin.positions.length / 3;
  const raw = new Float32Array(n * 3);
  const hold = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const y0 = skinUnmapped[i * 3 + 1]!;
    const w = dSmoothBandWeight(y0) * (1 - dSmoothPinWeight(y0));
    hold[i] = w;
    raw[i * 3] = skin.positions[i * 3]! - skinUnmapped[i * 3]!;
    raw[i * 3 + 1] = skin.positions[i * 3 + 1]! - skinUnmapped[i * 3 + 1]!;
    raw[i * 3 + 2] = skin.positions[i * 3 + 2]! - skinUnmapped[i * 3 + 2]!;
  }
  const d = raw.slice();
  taubinOnField(d, idx, hold, D_SMOOTH_ITERS, D_SMOOTH_LAMBDA, D_SMOOTH_MU);
  // Residual r = smooth − raw; add r (not replace d) so fade/rigid map
  // outside the band is untouched.
  const residual = new Float32Array(n * 3);
  for (let i = 0; i < n * 3; i++) residual[i] = d[i]! - raw[i]!;
  for (let i = 0; i < n; i++) {
    skin.positions[i * 3] = skin.positions[i * 3]! + residual[i * 3]!;
    skin.positions[i * 3 + 1] = skin.positions[i * 3 + 1]! + residual[i * 3 + 1]!;
    skin.positions[i * 3 + 2] = skin.positions[i * 3 + 2]! + residual[i * 3 + 2]!;
  }
  // The residual is for the displayed skin envelope and the fat that
  // sits on it (cinch: true). Applying it to bones / muscles / viscera
  // by nearest-skin samples shears official-pack attachments (psoas,
  // lats, costal cartilage, ureters). Those layers already share mapY
  // and the x-only cinch does not touch them.
  const apply = (positions: Float32Array, unmapped: Float32Array) => {
    const hit = nearestSkinIndex(unmapped, skinUnmapped);
    const m = positions.length / 3;
    for (let i = 0; i < m; i++) {
      const j = hit[i]!;
      if (j < 0) continue;
      positions[i * 3] = positions[i * 3]! + residual[j * 3]!;
      positions[i * 3 + 1] = positions[i * 3 + 1]! + residual[j * 3 + 1]!;
      positions[i * 3 + 2] = positions[i * 3 + 2]! + residual[j * 3 + 2]!;
    }
  };
  void skelUnmapped;
  if (targets.meshes) {
    for (let k = 0; k < targets.meshes.length; k++) {
      const mesh = targets.meshes[k]!;
      const u = meshUnmapped[k];
      if (!u || !mesh.cinch) continue;
      apply(mesh.positions, u);
      stampBounds(mesh);
    }
  }
  if (skin.ymin != null || skin.ymax != null) {
    const b = remapYBounds(skin.positions);
    if (skin.ymin != null) skin.ymin = b.ymin;
    if (skin.ymax != null) skin.ymax = b.ymax;
  }
}

function taubinOnField(
  d: Float32Array,
  idx: ArrayLike<number>,
  weight: Float32Array,
  iters: number,
  lambda: number,
  mu: number,
): void {
  const n = d.length / 3;
  const nb: number[][] = Array.from({ length: n }, () => []);
  const seen = new Set<number>();
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t]!, b = idx[t + 1]!, c = idx[t + 2]!;
    for (const [i, j] of [[a, b], [b, c], [c, a]] as [number, number][]) {
      const k = i < j ? i * n + j : j * n + i;
      if (seen.has(k)) continue;
      seen.add(k);
      nb[i]!.push(j);
      nb[j]!.push(i);
    }
  }
  const tmp = new Float32Array(d.length);
  for (let it = 0; it < iters * 2; it++) {
    const f = it % 2 === 0 ? lambda : mu;
    for (let v = 0; v < n; v++) {
      const L = nb[v]!;
      const w = f * weight[v]!;
      if (!L.length || w === 0) {
        tmp[v * 3] = d[v * 3]!;
        tmp[v * 3 + 1] = d[v * 3 + 1]!;
        tmp[v * 3 + 2] = d[v * 3 + 2]!;
        continue;
      }
      let sx = 0, sy = 0, sz = 0;
      for (const u of L) { sx += d[u * 3]!; sy += d[u * 3 + 1]!; sz += d[u * 3 + 2]!; }
      const k = L.length;
      tmp[v * 3] = d[v * 3]! + w * (sx / k - d[v * 3]!);
      tmp[v * 3 + 1] = d[v * 3 + 1]! + w * (sy / k - d[v * 3 + 1]!);
      tmp[v * 3 + 2] = d[v * 3 + 2]! + w * (sz / k - d[v * 3 + 2]!);
    }
    d.set(tmp);
  }
}

const SAMPLE_CELL = 0.04;

/** Nearest skin-vertex index in the unmapped frame, same grid as the arm fade. */
export function nearestSkinIndex(positions: Float32Array, skinPos: Float32Array): Int32Array {
  const grid = new Map<string, number[]>();
  const ns = skinPos.length / 3;
  const key = (x: number, y: number, z: number) => `${x},${y},${z}`;
  for (let i = 0; i < ns; i++) {
    const k = key(
      Math.floor(skinPos[i * 3]! / SAMPLE_CELL),
      Math.floor(skinPos[i * 3 + 1]! / SAMPLE_CELL),
      Math.floor(skinPos[i * 3 + 2]! / SAMPLE_CELL),
    );
    let list = grid.get(k);
    if (!list) grid.set(k, (list = []));
    list.push(i);
  }
  const n = positions.length / 3;
  const out = new Int32Array(n);
  out.fill(-1);
  for (let i = 0; i < n; i++) {
    const px = positions[i * 3]!, py = positions[i * 3 + 1]!, pz = positions[i * 3 + 2]!;
    const cx = Math.floor(px / SAMPLE_CELL), cy = Math.floor(py / SAMPLE_CELL), cz = Math.floor(pz / SAMPLE_CELL);
    let bestI = -1, bestD = Infinity;
    for (let r = 0; r <= 3; r++) {
      for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) for (let c = -r; c <= r; c++) {
        const list = grid.get(key(cx + a, cy + b, cz + c));
        if (!list) continue;
        for (const j of list) {
          const dd = (skinPos[j * 3]! - px) ** 2 + (skinPos[j * 3 + 1]! - py) ** 2 + (skinPos[j * 3 + 2]! - pz) ** 2;
          if (dd < bestD) { bestD = dd; bestI = j; }
        }
      }
      if (bestI >= 0 && r >= 1) break;
    }
    out[i] = bestI;
  }
  return out;
}

function recomputeMappedNormals(targets: DisplayRemapTargets): void {
  const one = (m?: RemapMesh) => {
    if (m?.normals && m.indices) recomputeNormals(m.positions, m.indices, m.normals);
  };
  one(targets.skeleton);
  if (targets.meshes) for (const m of targets.meshes) one(m);
}

/** Convenience: remap one seated/packed mesh the same way the display pass does. */
export function applyDisplayVerticalRemapToMesh(mesh: RemapMesh, skin?: DisplayRemapTargets["skin"]): void {
  applyDisplayVerticalRemap({ skin, skeleton: mesh.kind === "skeleton" ? mesh : undefined, meshes: mesh.kind === "skeleton" ? undefined : [mesh] });
}

/** ANSUR II women, n=1986, waistcircumference mean (m) at waistheightomphalion. */
const OMPHALION_Y = 0.98015;
const ANSUR_WAIST_M = 0.86094;
const CINCH_Y0 = 0.90;
const CINCH_Y1 = 1.05;

function armWeight25(skin: { skinIndex: ArrayLike<number>; skinWeight: ArrayLike<number> }, i: number): boolean {
  let w = 0;
  for (let k = 0; k < 4; k++) {
    const idx = skin.skinIndex[i * 4 + k]!;
    if (idx >= ARM_JOINT_LO && idx <= ARM_JOINT_HI) w += skin.skinWeight[i * 4 + k]!;
  }
  return w >= 0.25;
}

function sectionPts(positions: Float32Array, indices: ArrayLike<number> | undefined, arm: (i: number) => boolean, y: number): [number, number][] {
  const out: [number, number][] = [];
  if (!indices) return out;
  for (let t = 0; t < indices.length; t += 3) {
    for (let k = 0; k < 3; k++) {
      const a = indices[t + k]!, b = indices[t + (k + 1) % 3]!;
      if (arm(a) || arm(b)) continue;
      const da = positions[a * 3 + 1]! - y, db = positions[b * 3 + 1]! - y;
      if (da * db > 0 || da === db) continue;
      const u = da / (da - db);
      out.push([
        positions[a * 3]! + u * (positions[b * 3]! - positions[a * 3]!),
        positions[a * 3 + 2]! + u * (positions[b * 3 + 2]! - positions[a * 3 + 2]!),
      ]);
    }
  }
  return out;
}

function hullPerimeter(pts: [number, number][]): number {
  if (pts.length < 3) return 0;
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cr = (o: number[], a: number[], b: number[]) => (a[0]! - o[0]!) * (b[1]! - o[1]!) - (a[1]! - o[1]!) * (b[0]! - o[0]!);
  const lo: [number, number][] = [], up: [number, number][] = [];
  for (const q of p) { while (lo.length >= 2 && cr(lo[lo.length - 2]!, lo[lo.length - 1]!, q) <= 0) lo.pop(); lo.push(q); }
  for (const q of [...p].reverse()) { while (up.length >= 2 && cr(up[up.length - 2]!, up[up.length - 1]!, q) <= 0) up.pop(); up.push(q); }
  const h = lo.slice(0, -1).concat(up.slice(0, -1));
  let L = 0;
  for (let i = 0; i < h.length; i++) {
    const a = h[i]!, b = h[(i + 1) % h.length]!;
    L += Math.hypot(a[0] - b[0], a[1] - b[1]);
  }
  return L;
}

function cinchWeight(y: number): number {
  if (y <= CINCH_Y0 || y >= CINCH_Y1) return 0;
  if (y <= OMPHALION_Y) {
    const t = (y - CINCH_Y0) / (OMPHALION_Y - CINCH_Y0);
    return t * t * (3 - 2 * t);
  }
  const t = (CINCH_Y1 - y) / (CINCH_Y1 - OMPHALION_Y);
  return t * t * (3 - 2 * t);
}

function collectGluteMaximusPoints(targets: DisplayRemapTargets): Float32Array | null {
  let chosen: RemapMesh | null = null;
  for (const m of targets.meshes ?? []) {
    if (!m.catalog) continue;
    if (m.catalog.some((c) => /gluteus[ _]?maximus/i.test(c.id ?? c.english ?? ""))) chosen = m;
  }
  if (!chosen?.catalog) return null;
  const pts: number[] = [];
  for (const c of chosen.catalog) {
    if (!/gluteus[ _]?maximus/i.test(c.id ?? c.english ?? "")) continue;
    for (let i = c.v0; i < c.v0 + c.verts; i++) {
      pts.push(chosen.positions[i * 3]!, chosen.positions[i * 3 + 1]!, chosen.positions[i * 3 + 2]!);
    }
  }
  return pts.length ? new Float32Array(pts) : null;
}

/**
 * Per posterior-band skin vertex, how far inward in x the omphalion cinch
 * may still go without the skin-to-gluteus-maximus depth falling below
 * Burbridge 2007 SAT 33.2 mm (female pelvic CT, n=148). Lateral / anterior
 * verts are unlimited, so the waist tape can still meet ANSUR. This is the
 * same idea as the rib-floor clamp: hold the floor, don't drop the cinch
 * elsewhere, and don't drag the gluteal sheets.
 */
function burbridgeCinchMaxInward(
  skin: NonNullable<DisplayRemapTargets["skin"]>,
  glutePts: Float32Array,
  arm: (i: number) => boolean,
): Float32Array {
  const n = skin.positions.length / 3;
  const maxInward = new Float32Array(n);
  maxInward.fill(1e9);
  if (!skin.indices || !skin.normals) return maxInward;
  const nrm = skin.normals;
  // A triangle that reaches the flank or the front must cinch as a unit.
  // Holding only its posterior verts scoops the side wall inward and can
  // put the official IT tract outside the skin.
  const wrap = new Uint8Array(n);
  const idx = skin.indices;
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i]!, b = idx[i + 1]!, c = idx[i + 2]!;
    const wrapish = (v: number) => nrm[v * 3 + 2]! >= -0.3 || skin.positions[v * 3 + 2]! > 0;
    if (wrapish(a) || wrapish(b) || wrapish(c)) { wrap[a] = 1; wrap[b] = 1; wrap[c] = 1; }
  }
  const index = buildSkinSurfaceIndex(skin as MakeHumanSkinData, (i) => !arm(i));
  const floor = BURBRIDGE_GLUTEAL_SAT_M;
  for (let i = 0; i < glutePts.length; i += 3) {
    const h = signedSkinDistance(index, glutePts[i]!, glutePts[i + 1]!, glutePts[i + 2]!, 4);
    if (!h) continue;
    if (!isGlutealSkin(invMapY(h.qy), h.nz)) continue;
    // Slack along the outward normal; convert to an x-inward allowance.
    const slack = -h.d - floor;
    const allow = Math.max(0, slack / Math.max(Math.abs(h.nx), 0.25));
    for (let v = 0; v < n; v++) {
      if (wrap[v]) continue;
      if (skin.normals[v * 3 + 2]! >= -0.3) continue;
      if (skin.positions[v * 3 + 2]! > -0.02) continue;
      const d2 = (skin.positions[v * 3]! - h.qx) ** 2 + (skin.positions[v * 3 + 1]! - h.qy) ** 2 + (skin.positions[v * 3 + 2]! - h.qz) ** 2;
      if (d2 > 0.02 * 0.02) continue;
      if (skin.positions[v * 3]! * h.qx < 0) continue;
      if (allow < maxInward[v]!) maxInward[v] = allow;
    }
  }
  return maxInward;
}


/**
 * Tiny posterior-only top-up after the floor-limited cinch: remaining
 * gluteus-max hits still shy of Burbridge 33.2 mm get a short x-outward
 * push, confined to z < -15 mm so the official IT tract (anterior-lateral
 * hip) keeps its > 1 mm inside clearance.
 */
function burbridgePosteriorTopUp(
  skin: NonNullable<DisplayRemapTargets["skin"]>,
  glutePts: Float32Array,
  arm: (i: number) => boolean,
): void {
  if (!skin.indices || !skin.normals) return;
  const nrm = skin.normals;
  const index = buildSkinSurfaceIndex(skin as MakeHumanSkinData, (i) => !arm(i));
  const n = skin.positions.length / 3;
  const wrap = new Uint8Array(n);
  const idx = skin.indices;
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i]!, b = idx[i + 1]!, c = idx[i + 2]!;
    const wrapish = (v: number) => nrm[v * 3 + 2]! >= -0.3 || skin.positions[v * 3 + 2]! > 0;
    if (wrapish(a) || wrapish(b) || wrapish(c)) { wrap[a] = 1; wrap[b] = 1; wrap[c] = 1; }
  }
  const dX = new Float32Array(n);
  const floor = BURBRIDGE_GLUTEAL_SAT_M;
  for (let i = 0; i < glutePts.length; i += 3) {
    const h = signedSkinDistance(index, glutePts[i]!, glutePts[i + 1]!, glutePts[i + 2]!, 4);
    if (!h || h.d <= -floor) continue;
    if (!isGlutealSkin(invMapY(h.qy), h.nz)) continue;
    const shortfall = floor + h.d;
    const dx = Math.sign(h.qx === 0 ? (h.nx || 1) : h.qx) * Math.min(shortfall / Math.max(Math.abs(h.nx), 0.25), 0.005);
    for (let v = 0; v < n; v++) {
      if (wrap[v]) continue;
      const d2 = (skin.positions[v * 3]! - h.qx) ** 2 + (skin.positions[v * 3 + 1]! - h.qy) ** 2 + (skin.positions[v * 3 + 2]! - h.qz) ** 2;
      if (d2 > 0.02 * 0.02) continue;
      const x = skin.positions[v * 3]!;
      if (x * dx <= 0) continue;
      const w = 1 - Math.sqrt(d2) / 0.02;
      const ww = w * w * (3 - 2 * w);
      if (Math.abs(dx * ww) > Math.abs(dX[v]!)) dX[v] = dx * ww;
    }
  }
  for (let v = 0; v < n; v++) {
    if (dX[v]) skin.positions[v * 3] = skin.positions[v * 3]! + dX[v]!;
  }
}

/**
 * Residual 1–2 mm x-outward SAT top-up on fully posterior columns only,
 * for gluteus-max hits still shy of Burbridge 33.2 mm after the wrap-excluded
 * 5 mm pass. Limited to z < -15 mm and nz < -0.5 so the IT tract is untouched.
 */
function burbridgeColumnTopUp(
  skin: NonNullable<DisplayRemapTargets["skin"]>,
  glutePts: Float32Array,
  arm: (i: number) => boolean,
): void {
  if (!skin.indices || !skin.normals) return;
  const index = buildSkinSurfaceIndex(skin as MakeHumanSkinData, (i) => !arm(i));
  const n = skin.positions.length / 3;
  const dX = new Float32Array(n);
  const floor = BURBRIDGE_GLUTEAL_SAT_M;
  const cap = 0.002;
  for (let i = 0; i < glutePts.length; i += 3) {
    const h = signedSkinDistance(index, glutePts[i]!, glutePts[i + 1]!, glutePts[i + 2]!, 4);
    if (!h || h.d <= -floor) continue;
    if (!isGlutealSkin(invMapY(h.qy), h.nz)) continue;
    // Only the near-miss columns (already within 0.5 mm of 31.2). A 2 mm
    // push on the 3–4 mm-short lateral-hip cluster (x ~ 137 mm) scooped a
    // trough that put the official IT tract 3.6 mm outside the skin.
    if (h.qz > -0.010 || h.nz > -0.25) continue;
    const shortfall = floor + h.d;
    if (shortfall > 0.0005) continue;
    const dx = Math.sign(h.qx === 0 ? (h.nx || 1) : h.qx) * Math.min(shortfall / Math.max(Math.abs(h.nx), 0.25), cap);
    for (let v = 0; v < n; v++) {
      const z = skin.positions[v * 3 + 2]!;
      if (z > -0.010) continue;
      if (skin.normals[v * 3 + 2]! >= -0.25) continue;
      const d2 = (skin.positions[v * 3]! - h.qx) ** 2 + (skin.positions[v * 3 + 1]! - h.qy) ** 2 + (z - h.qz) ** 2;
      if (d2 > 0.02 * 0.02) continue;
      const x = skin.positions[v * 3]!;
      if (x * dx <= 0) continue;
      const w = 1 - Math.sqrt(d2) / 0.02;
      const ww = w * w * (3 - 2 * w);
      if (Math.abs(dx * ww) > Math.abs(dX[v]!)) dX[v] = dx * ww;
    }
  }
  for (let v = 0; v < n; v++) {
    if (dX[v]) skin.positions[v * 3] = skin.positions[v * 3]! + dX[v]!;
  }
}

function cinchOmphalion(targets: DisplayRemapTargets, fade: Float32Array | null): void {
  const skin = targets.skin!;
  const arm = (i: number) => armWeight25(skin, i);
  const glutePts = collectGluteMaximusPoints(targets);
  // The cinch is one spatial field F(x,y,z), not a per-mesh fit:
  // dx = x * cinchWeight(y) * (scale-1) * armFade, then the Burbridge
  // posterior floor is sampled from the skin and applied at the same
  // world position so fat / breast tissue take the identical step.
  const applyAll = (scale: number, maxInward: Float32Array | null) => {
    const nSkin = skin.positions.length / 3;
    // Sparse spatial index of floor-limited posterior skin verts.
    const floorPts: { x: number; y: number; z: number; allow: number }[] = [];
    if (maxInward) {
      for (let i = 0; i < nSkin; i++) {
        if (maxInward[i]! < 1e8) {
          floorPts.push({
            x: skin.positions[i * 3]!,
            y: skin.positions[i * 3 + 1]!,
            z: skin.positions[i * 3 + 2]!,
            allow: maxInward[i]!,
          });
        }
      }
    }
    const sampleFloor = (x: number, y: number, z: number): number => {
      if (!floorPts.length || z > -0.02) return 1e9;
      let best = 1e9, allow = 1e9;
      for (const q of floorPts) {
        if (q.x * x < 0) continue;
        const d2 = (q.x - x) ** 2 + (q.y - y) ** 2 + (q.z - z) ** 2;
        if (d2 < best) { best = d2; allow = q.allow; }
      }
      return best < 0.025 * 0.025 ? allow : 1e9;
    };
    const applyField = (positions: Float32Array, wVert?: ArrayLike<number>, limitByIndex?: Float32Array | null) => {
      const n = positions.length / 3;
      for (let i = 0; i < n; i++) {
        const x = positions[i * 3]!;
        const y = positions[i * 3 + 1]!;
        const z = positions[i * 3 + 2]!;
        const yw = cinchWeight(y);
        const w = yw * (wVert ? wVert[i]! : 1);
        if (w <= 0) continue;
        let nx = x * (1 + w * (scale - 1));
        const allow = limitByIndex ? (limitByIndex[i]! < 1e8 ? limitByIndex[i]! : 1e9) : sampleFloor(x, y, z);
        if (allow < 1e8) {
          const inward = Math.abs(x) - Math.abs(nx);
          if (inward > allow) nx = Math.sign(x) * (Math.abs(x) - allow);
        }
        positions[i * 3] = nx;
      }
    };
    applyField(skin.positions, fade ?? undefined, maxInward);
    const skinPos = skin.positions;
    if (targets.meshes) {
      for (const m of targets.meshes) {
        if (!m.cinch) continue;
        const w = fade ? weightsFromSkinFade(m.positions, skinPos, fade) : undefined;
        applyField(m.positions, w, null);
      }
    }
  };
  // x-only, so girth does not scale 1:1; iterate like the skin-build tape.
  // Posterior-band verts are floor-limited to Burbridge 33.2 mm each pass.
  for (let it = 0; it < 6; it++) {
    const girth = hullPerimeter(sectionPts(skin.positions, skin.indices, arm, OMPHALION_Y));
    if (girth < 0.5) return;
    const scale = ANSUR_WAIST_M / girth;
    if (Math.abs(scale - 1) < 0.002) break;
    if (glutePts && skin.normals && skin.indices) {
      recomputeNormals(skin.positions, skin.indices, skin.normals);
    }
    const maxInward = glutePts && skin.normals && skin.indices
      ? burbridgeCinchMaxInward(skin, glutePts, arm)
      : null;
    applyAll(scale, maxInward);
  }
  if (skin.normals && skin.indices) recomputeNormals(skin.positions, skin.indices, skin.normals);
  if (glutePts && skin.normals && skin.indices) {
    burbridgePosteriorTopUp(skin, glutePts, arm);
    recomputeNormals(skin.positions, skin.indices, skin.normals);
    burbridgeColumnTopUp(skin, glutePts, arm);
    recomputeNormals(skin.positions, skin.indices, skin.normals);
  }
  if (targets.skeleton) stampBounds(targets.skeleton);
  if (targets.meshes) for (const m of targets.meshes) stampBounds(m);
}

/** Standard 1 mm keepInsideSkin push, after the final map, on opted-in displayed muscle meshes (not official pack copies). */
function keepDisplayMusclesInsideSkin(targets: DisplayRemapTargets, skin: NonNullable<DisplayRemapTargets["skin"]>): void {
  if (!skin.indices || !skin.normals) return;
  const meshes = (targets.meshes ?? []).filter((m) => m.keepInside && m.catalog && m.indices);
  if (!meshes.length) return;
  const sdf = makeMeshSdf(skin.positions, skin.indices, skin.normals, 0.01);
  const skinData = skin as MakeHumanSkinData;
  const margin = SKIN_MARGIN_M;
  for (const m of meshes) {
    const data = { positions: m.positions, indices: m.indices } as MusclesData;
    for (const c of m.catalog!) {
      if (c.i0 == null || c.indices == null) continue;
      // The y-map's arm-weight fade can leave biceps_brachii 0.08 mm
      // outside; the standard 1 mm keepInsideSkin push puts it back, as
      // every seat already does. Running it on every arm muscle (deltoid,
      // infraspinatus, coracobrachialis) stretched or flipped edges vs
      // mapY(pack). Scanning the whole 1.6 M-vert catalog would also make
      // the display pass minutes-long.
      if (!/biceps_brachii|coracobrachialis/i.test(c.id ?? c.english ?? "")) continue;
      let need = false;
      for (let i = 0; i < c.verts; i++) {
        const k = (c.v0 + i) * 3;
        const h = sdf(m.positions[k]!, m.positions[k + 1]!, m.positions[k + 2]!);
        if (!Number.isFinite(h.d) || h.d <= -margin) continue;
        if (insideSkinByParity(skinData, m.positions[k]!, m.positions[k + 1]!, m.positions[k + 2]!) && h.d > 0) continue;
        need = true;
        break;
      }
      if (!need) continue;
      // Tight reach: the leftover is 0.08 mm on one biceps vertex. The
      // seat default (30 mm) smeared the harmonic push and stretched > 1 % of edges vs mapY(pack).
      keepInsideSkin(data, m.positions, { v0: c.v0, verts: c.verts, i0: c.i0, indices: c.indices }, skinData, sdf);
    }
  }
}
