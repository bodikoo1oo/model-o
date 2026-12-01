/**
 * Official BodyParts3D 4.0 hand bones (CC BY 4.0) at official 99% OBJ
 * density, built by scripts/build-bp3d-hand-bones.py: stature scale and
 * one rigid transform per hand only, so no build-time per-vertex clamp or
 * hand-length squash survives. They replace the packed hand bones in the
 * skeleton before the display seat, which then moves each bone rigidly.
 * One uniform scale per hand (shape kept) matches the packed hand reach.
 * The meta also carries, per hand-intrinsic group, the affine that puts
 * the packed intrinsics in the same official placement as these bones.
 */
import { parseBodyPartsSkeleton, type BoneCatalogEntry, type SkeletonData, type SkeletonMeta } from "./bp3d-bones.ts";

export const OFFICIAL_HAND_BONES_URL = "/bones/hand-bones.bin";
export const OFFICIAL_HAND_BONES_META_URL = "/bones/hand-bones.meta.json";

export type OfficialHandBoneEntry = BoneCatalogEntry & { official_max_edge_mm: number };

/** Row-major 3×3 m and translation t: x ↦ m·x + t. */
export type IntrinsicPlacement = { m: number[]; t: number[] };
export type OfficialHandBones = SkeletonData & { intrinsics: Record<string, IntrinsicPlacement> };

export function parseOfficialHandBones(buffer: ArrayBuffer, meta: unknown): OfficialHandBones {
  const intrinsics = ((meta as { intrinsics?: Record<string, IntrinsicPlacement> }).intrinsics ?? {});
  return { ...parseBodyPartsSkeleton(buffer, meta as SkeletonMeta), intrinsics };
}

let cached: Promise<OfficialHandBones> | null = null;
export function loadOfficialHandBones(): Promise<OfficialHandBones> {
  if (!cached) {
    cached = Promise.all([fetch(OFFICIAL_HAND_BONES_URL), fetch(OFFICIAL_HAND_BONES_META_URL)]).then(async ([b, m]) => {
      if (!b.ok) throw new Error(`hand bones fetch ${b.status}`);
      if (!m.ok) throw new Error(`hand bones meta fetch ${m.status}`);
      return parseOfficialHandBones(await b.arrayBuffer(), await m.json());
    });
  }
  return cached;
}

/**
 * Skeleton whose hand-bone catalog entries point at the official meshes
 * (appended after the packed arrays; the packed hand vertices stay in the
 * buffer but are no longer referenced by any catalog entry).
 */
export function withOfficialHandBones(skel: SkeletonData, hands: SkeletonData): SkeletonData {
  const byName = new Map(hands.catalog.map((e) => [e.english, e]));
  const nv = skel.positions.length / 3;
  const ni = skel.indices.length;
  const positions = new Float32Array(skel.positions.length + hands.positions.length);
  positions.set(skel.positions);
  positions.set(hands.positions, skel.positions.length);
  const indices = new Uint16Array(ni + hands.indices.length);
  indices.set(skel.indices);
  indices.set(hands.indices, ni);
  const catalog = skel.catalog.map((e) => {
    const h = byName.get(e.english);
    if (!h || h.joint !== e.joint) return e;
    return { ...h, v0: h.v0 + nv, i0: h.i0 + ni };
  });
  return { ...skel, positions, indices, catalog };
}

/**
 * Hand intrinsics (lumbricals, interossei) moved into the official hand
 * placement: the packed groups were each seated by their own Kabsch,
 * 19–41° off the hand bones. Rigid × the hand's uniform scale per group.
 */
export function withOfficialHandIntrinsics<T extends { positions: Float32Array; catalog: { id: string; v0: number; verts: number }[] }>(
  organs: T,
  hands: Pick<OfficialHandBones, "intrinsics">,
): T {
  const positions = organs.positions.slice();
  for (const e of organs.catalog) {
    const a = hands.intrinsics[e.id];
    if (!a) continue;
    const m = a.m, t = a.t;
    for (let i = e.v0; i < e.v0 + e.verts; i++) {
      const x = organs.positions[i * 3]!, y = organs.positions[i * 3 + 1]!, z = organs.positions[i * 3 + 2]!;
      positions[i * 3] = m[0]! * x + m[1]! * y + m[2]! * z + t[0]!;
      positions[i * 3 + 1] = m[3]! * x + m[4]! * y + m[5]! * z + t[1]!;
      positions[i * 3 + 2] = m[6]! * x + m[7]! * y + m[8]! * z + t[2]!;
    }
  }
  return { ...organs, positions };
}
