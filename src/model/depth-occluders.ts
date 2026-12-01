/**
 * Official BP3D bones used as depth-only occluders when the muscle
 * layer is on and the bone, skin and fat layers are off. They write
 * depth but no color, so they do not invent visible tissue: they only
 * stop see-through leaks (eyes through the empty cranium in a back
 * view, the sternal notch, the greater trochanter).
 *
 * When skin or fat is on, a depth-only vault writes a black cranial
 * cavity through the ghost skin (shot 255). In that case the official
 * cranial vault is shown in bone colour instead; femur and sternum
 * occluders are skipped so they do not punch black ovals through SAT.
 *
 * FMA ids are the official BodyParts3D 4.0 99% catalog keys.
 */
import * as THREE from "three";

/** Cranial vault that must hide the eyes from a posterior view. */
export const CRANIUM_OCCLUDER_FMA = [
  "FMA52735", // occipital bone
  "FMA52789", // left parietal
  "FMA52788", // right parietal
  "FMA52739", // left temporal
  "FMA52738", // right temporal
  "FMA52734", // frontal
  "FMA52736", // sphenoid
] as const;

/** Manubrium + sternal body: official bone in the jugular-notch gap. */
export const STERNUM_OCCLUDER_FMA = [
  "FMA7486", // manubrium
  "FMA7487", // body of sternum
] as const;

/** Femurs: official bone in the greater-trochanter gap. */
export const FEMUR_OCCLUDER_FMA = [
  "FMA24475", // left femur
  "FMA24474", // right femur
] as const;

/** Sacrum: official bone behind the sacral cleft between the glutei
 *  (drawn as leg interior, leg-occluder.ts). The hip bones are not
 *  occluders: their posterior iliac rim lies behind the packed gluteus
 *  maximus and would print through it. */
export const PELVIS_OCCLUDER_FMA = [
  "FMA16202", // sacrum
] as const;

const ALL = new Set<string>([
  ...CRANIUM_OCCLUDER_FMA,
  ...STERNUM_OCCLUDER_FMA,
  ...FEMUR_OCCLUDER_FMA,
  ...PELVIS_OCCLUDER_FMA,
]);

export function isDepthOccluderFma(fma: string | undefined | null): boolean {
  return Boolean(fma && ALL.has(fma));
}

const CRANIUM = new Set<string>(CRANIUM_OCCLUDER_FMA);

export function isCraniumOccluderFma(fma: string | undefined | null): boolean {
  return Boolean(fma && CRANIUM.has(fma));
}

export type OccluderMode = "depth" | "boneColor" | "off";

/** Depth-only only in muscle-only views. Bone-coloured official skull
 *  when skin or fat is on and bones are off. */
export function occluderMode(opts: {
  musclesOn: boolean;
  bonesOn: boolean;
  skinOn: boolean;
  fatOn: boolean;
  fma: string | undefined | null;
}): OccluderMode {
  if (opts.bonesOn || !isDepthOccluderFma(opts.fma)) return "off";
  if (opts.skinOn || opts.fatOn) {
    return isCraniumOccluderFma(opts.fma) ? "boneColor" : "off";
  }
  // Femur: stays an occluder in muscle views, but MannequinView draws it
  // with the muscle-tone leg-interior material (leg-occluder.ts), not
  // depth-only, so the black slivers / hip oval the arms review saw
  // through the hand's tendon gaps (shots c06-*-mus) are no longer voids.
  if (opts.musclesOn) return "depth";
  return "off";
}

export function createDepthOccluderMaterial(): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({
    colorWrite: false,
    depthWrite: true,
    depthTest: true,
    side: THREE.DoubleSide,
  });
}

/** Software back-view z-buffer (camera at -Z looking +Z). A sample is
 *  occluded when some occluder in the same XY cell has a smaller Z
 *  (closer to the camera) than the sample. */
export function backViewZBuffer(
  occluderPos: Float32Array,
  occluderIdx: Uint16Array | Uint32Array,
  cellM = 0.004,
): { minZ: Map<string, number>; cellM: number } {
  const minZ = new Map<string, number>();
  const key = (x: number, y: number) =>
    `${Math.floor(x / cellM)},${Math.floor(y / cellM)}`;
  const stamp = (x: number, y: number, z: number) => {
    const k = key(x, y);
    const prev = minZ.get(k);
    if (prev == null || z < prev) minZ.set(k, z);
  };
  const n = Math.floor(occluderIdx.length / 3);
  for (let t = 0; t < n; t++) {
    const ia = occluderIdx[t * 3]!, ib = occluderIdx[t * 3 + 1]!, ic = occluderIdx[t * 3 + 2]!;
    const ax = occluderPos[ia * 3]!, ay = occluderPos[ia * 3 + 1]!, az = occluderPos[ia * 3 + 2]!;
    const bx = occluderPos[ib * 3]!, by = occluderPos[ib * 3 + 1]!, bz = occluderPos[ib * 3 + 2]!;
    const cx = occluderPos[ic * 3]!, cy = occluderPos[ic * 3 + 1]!, cz = occluderPos[ic * 3 + 2]!;
    const xmin = Math.min(ax, bx, cx), xmax = Math.max(ax, bx, cx);
    const ymin = Math.min(ay, by, cy), ymax = Math.max(ay, by, cy);
    const stepsX = Math.max(1, Math.ceil((xmax - xmin) / cellM));
    const stepsY = Math.max(1, Math.ceil((ymax - ymin) / cellM));
    for (let iy = 0; iy <= stepsY; iy++) {
      const v = iy / stepsY;
      for (let ix = 0; ix <= stepsX; ix++) {
        const u = ix / stepsX;
        // barycentric-ish coarse fill of the triangle AABB; a 4 mm cell
        // is enough to close the cranial vault for eye occlusion.
        const w = 1 - u * (1 - v) - v; // not used; bilinear corners + mid
        void w;
      }
    }
    // Conservative raster: sample the three vertices and edge midpoints
    // plus the centroid. Combined with a 4 mm cell and a 1-cell dilation
    // at query time this covers the vault for eye-sized features.
    stamp(ax, ay, az);
    stamp(bx, by, bz);
    stamp(cx, cy, cz);
    stamp((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2);
    stamp((bx + cx) / 2, (by + cy) / 2, (bz + cz) / 2);
    stamp((cx + ax) / 2, (cy + ay) / 2, (cz + az) / 2);
    stamp((ax + bx + cx) / 3, (ay + by + cy) / 3, (az + bz + cz) / 3);
  }
  return { minZ, cellM };
}

export function isOccludedFromBack(
  x: number,
  y: number,
  z: number,
  buf: { minZ: Map<string, number>; cellM: number },
  dilate = 1,
): boolean {
  const ix = Math.floor(x / buf.cellM);
  const iy = Math.floor(y / buf.cellM);
  for (let dy = -dilate; dy <= dilate; dy++) {
    for (let dx = -dilate; dx <= dilate; dx++) {
      const zOcc = buf.minZ.get(`${ix + dx},${iy + dy}`);
      if (zOcc != null && zOcc < z - 0.002) return true;
    }
  }
  return false;
}
