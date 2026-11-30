/**
 * Display-time follow of official-density MUS2 verts onto the regional
 * head AP seat. Official MUS2 is not rebuilt: each muscle vertex is
 * translated by the centroid shift of the nearest pre-fit bone (same
 * BodyParts3D FJ). Face laterality is recovered because the zygomatic
 * and maxilla centroids move outward; the vault just moves posteriorly.
 */
import type { MusclesData, MuscleCatalogEntry } from "./bp3d-muscles.ts";
import type { SkeletonData, SkeletonMeta } from "./bp3d-bones.ts";

export const HEAD_FOLLOW_URL = "/bones/head-follow.json";

export type HeadFollowBone = {
  fj: string;
  english: string;
  joint: string;
  old_c: [number, number, number];
  new_c: [number, number, number];
  scale: [number, number, number];
  changed: boolean;
};

export type HeadFollow = {
  bones: HeadFollowBone[];
  head_ap_seat_dz_m: number | null;
  n_changed?: number;
};

/** Skip verts well below the neck; they bind to unmoved bones anyway. */
const Y_MIN = 1.28;

function maybeFollows(mu: MuscleCatalogEntry): boolean {
  const j = mu.joint ?? "";
  if (j === "head" || j === "neck") return true;
  const id = (mu.id ?? "").toLowerCase();
  return (
    id.includes("trapezius") ||
    id.includes("splenius") ||
    id.includes("levator_scapulae") ||
    id.includes("rhomboid") ||
    id.includes("semispinalis") ||
    id.includes("longissimus_capitis") ||
    id.includes("longus_capitis") ||
    id.includes("longus_colli")
  );
}

function nearestBone(x: number, y: number, z: number, bones: HeadFollowBone[]): HeadFollowBone {
  let best = bones[0];
  let bestD = Infinity;
  for (const b of bones) {
    const dx = x - b.old_c[0], dy = y - b.old_c[1], dz = z - b.old_c[2];
    const d = dx * dx + dy * dy + dz * dz;
    if (d < bestD) {
      bestD = d;
      best = b;
    }
  }
  return best;
}

/** Apply the follow in place to a positions buffer. */
export function applyHeadFollowPositions(
  positions: Float32Array,
  catalog: MuscleCatalogEntry[],
  follow: HeadFollow,
): number {
  const bones = follow.bones;
  if (!bones.length) return 0;
  let moved = 0;
  for (const mu of catalog) {
    if (!maybeFollows(mu)) continue;
    for (let i = 0; i < mu.verts; i++) {
      const s = (mu.v0 + i) * 3;
      const y = positions[s + 1];
      if (y < Y_MIN) continue;
      const x = positions[s], z = positions[s + 2];
      const b = nearestBone(x, y, z, bones);
      if (!b.changed) continue;
      positions[s] = b.new_c[0] + (x - b.old_c[0]) * b.scale[0];
      positions[s + 1] = b.new_c[1] + (y - b.old_c[1]) * b.scale[1];
      positions[s + 2] = b.new_c[2] + (z - b.old_c[2]) * b.scale[2];
      moved++;
    }
  }
  return moved;
}

/** Clone muscle positions and apply the follow (cached packs stay untouched). */
export function followHeadMuscles(data: MusclesData, follow: HeadFollow): MusclesData {
  const positions = data.positions.slice();
  applyHeadFollowPositions(positions, data.catalog, follow);
  return { ...data, positions };
}

export async function loadHeadFollow(url = HEAD_FOLLOW_URL): Promise<HeadFollow> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`head-follow fetch ${res.status}`);
  return res.json() as Promise<HeadFollow>;
}

/** Posterior translation of the skull from skeleton.meta.json, metres. */
export function headApSeatDzM(meta: SkeletonMeta | null | undefined): number {
  const dz = meta?.regional_fit?.head_ap_seat?.dz_mm;
  return typeof dz === "number" ? dz / 1000 : 0;
}

/** Rigid copy of one organ's verts, translated in Z (brain follows the vault). */
export function translateOrganZ(
  src: Float32Array,
  organ: { v0: number; verts: number },
  dz: number,
): Float32Array {
  const out = src.slice(organ.v0 * 3, (organ.v0 + organ.verts) * 3);
  if (!dz) return out;
  for (let i = 0; i < organ.verts; i++) out[i * 3 + 2] += dz;
  return out;
}

function isNeurocranium(english: string): boolean {
  const n = english.toLowerCase();
  return (
    n.includes("frontal bone") ||
    n.includes("parietal") ||
    n.includes("occipital") ||
    n.includes("temporal bone") ||
    n.includes("sphenoid") ||
    n.includes("ethmoid")
  );
}

/** Translation that re-centres a packed organ on the current neurocranium AABB mid. */
export function brainFollowTranslation(
  bones: SkeletonData,
  packedCentroid: [number, number, number] | number[],
): [number, number, number] {
  let min: [number, number, number] | null = null;
  let max: [number, number, number] | null = null;
  for (const b of bones.catalog) {
    if (!isNeurocranium(b.english)) continue;
    for (let i = 0; i < b.verts; i++) {
      const s = (b.v0 + i) * 3;
      const x = bones.positions[s], y = bones.positions[s + 1], z = bones.positions[s + 2];
      if (!min || !max) {
        min = [x, y, z];
        max = [x, y, z];
      } else {
        if (x < min[0]) min[0] = x;
        if (y < min[1]) min[1] = y;
        if (z < min[2]) min[2] = z;
        if (x > max[0]) max[0] = x;
        if (y > max[1]) max[1] = y;
        if (z > max[2]) max[2] = z;
      }
    }
  }
  if (!min || !max) return [0, 0, headApSeatDzM(bones.meta)];
  return [
    (min[0] + max[0]) / 2 - packedCentroid[0],
    (min[1] + max[1]) / 2 - packedCentroid[1],
    (min[2] + max[2]) / 2 - packedCentroid[2],
  ];
}
