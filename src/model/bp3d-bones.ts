/**
 * BodyParts3D (CC BY 4.0) skeleton, scaled to ANSUR II female mean stature
 * and parented to the 19-bone MANN-K graph. See LICENSES/BODYPARTS3D.md.
 */
import * as THREE from "three";
import { toCreasedNormals } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { SKIN_BONES, type SkinBoneName, type SkinJoints } from "./body-skin.ts";

export const BP3D_SKELETON_URL = "/bones/skeleton.bin";
export const BP3D_META_URL = "/bones/skeleton.meta.json";

export type BoneCatalogEntry = {
  fma: string;
  fj: string;
  english: string;
  latin: string;
  uk: string;
  joint: SkinBoneName;
  jointIndex: number;
  v0: number;
  verts: number;
  i0: number;
  indices: number;
};

export type HeadApSeat = {
  dz_mm: number;
  glabella_margin_mm?: number;
  note?: string;
};

export type SkeletonMeta = {
  license: string;
  attribution: string;
  ansur_stature_m: number;
  source_stature_m: number;
  scale: number;
  verts: number;
  tris: number;
  bones: number;
  catalog: BoneCatalogEntry[];
  joints: string[];
  regional_fit?: {
    head_ap_seat?: HeadApSeat;
    [k: string]: unknown;
  };
};

export type SkeletonData = {
  positions: Float32Array;
  indices: Uint16Array;
  stature: number;
  ymin: number;
  ymax: number;
  catalog: BoneCatalogEntry[];
  meta: SkeletonMeta;
};

const HEADER_BYTES = 4 + 12 + 20; // magic + 3 u32 + 5 f32

export function parseBodyPartsSkeleton(buffer: ArrayBuffer, meta: SkeletonMeta): SkeletonData {
  const view = new DataView(buffer);
  const magic = String.fromCharCode(view.getUint8(0), view.getUint8(1), view.getUint8(2), view.getUint8(3));
  if (magic !== "BPS1") throw new Error(`bad skeleton magic: ${magic}`);
  const n = view.getUint32(4, true);
  const ni = view.getUint32(8, true);
  const nb = view.getUint32(12, true);
  const stature = view.getFloat32(16, true);
  const ymin = view.getFloat32(20, true);
  const ymax = view.getFloat32(24, true);
  let off = HEADER_BYTES;
  const positions = new Float32Array(buffer.slice(off, off + n * 3 * 4));
  off += n * 3 * 4;
  const indices = new Uint16Array(buffer.slice(off, off + ni * 2));
  if (positions.length !== n * 3) throw new Error(`position count ${positions.length} != ${n * 3}`);
  if (indices.length !== ni) throw new Error(`index count ${indices.length} != ${ni}`);
  if (meta.catalog.length !== nb) throw new Error(`catalog ${meta.catalog.length} != header ${nb}`);
  return { positions, indices, stature, ymin, ymax, catalog: meta.catalog, meta };
}

let cached: Promise<SkeletonData> | null = null;

export function loadBodyPartsSkeleton(
  binUrl = BP3D_SKELETON_URL,
  metaUrl = BP3D_META_URL,
): Promise<SkeletonData> {
  if (!cached) {
    cached = Promise.all([fetch(binUrl), fetch(metaUrl)]).then(async ([binRes, metaRes]) => {
      if (!binRes.ok) throw new Error(`skeleton fetch ${binRes.status}`);
      if (!metaRes.ok) throw new Error(`skeleton meta fetch ${metaRes.status}`);
      const meta = (await metaRes.json()) as SkeletonMeta;
      return parseBodyPartsSkeleton(await binRes.arrayBuffer(), meta);
    });
  }
  return cached;
}

export type RealBoneHandle = {
  group: THREE.Group;
  meshes: THREE.Mesh[];
  dispose: () => void;
};

const BONE_COLOR = 0xefe6d4;
/** Crease angle for bone shading normals (three.js default for toCreasedNormals). */
export const BONE_CREASE_RAD = Math.PI / 3;
const BONE_EMISSIVE = 0x3a2a10;

export function createBoneMaterial(): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({
    color: BONE_COLOR,
    roughness: 0.42,
    metalness: 0.02,
    sheen: 0.18,
    sheenColor: new THREE.Color(0xfff6e8),
    sheenRoughness: 0.7,
    clearcoat: 0.06,
    clearcoatRoughness: 0.7,
    side: THREE.FrontSide,
  });
}

export function attachBodyPartsSkeleton(
  joints: SkinJoints,
  data: SkeletonData,
  material: THREE.Material,
  highlight: THREE.Material,
): RealBoneHandle {
  const group = new THREE.Group();
  group.name = "bp3d-skeleton";
  group.userData.layer = "bones";
  const meshes: THREE.Mesh[] = [];
  const inv = new THREE.Matrix4();
  const v = new THREE.Vector3();

  for (const name of SKIN_BONES) joints[name].updateMatrixWorld(true);

  for (const bone of data.catalog) {
    const joint = joints[bone.joint];
    if (!joint) continue;
    inv.copy(joint.matrixWorld).invert();
    const pos = new Float32Array(bone.verts * 3);
    for (let i = 0; i < bone.verts; i++) {
      const s = (bone.v0 + i) * 3;
      v.set(data.positions[s], data.positions[s + 1], data.positions[s + 2]).applyMatrix4(inv);
      pos[i * 3] = v.x;
      pos[i * 3 + 1] = v.y;
      pos[i * 3 + 2] = v.z;
    }
    const idx = new Uint16Array(data.indices.buffer, data.indices.byteOffset + bone.i0 * 2, bone.indices);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setIndex(new THREE.BufferAttribute(idx.slice(), 1));
    // Creased normals: grid decimation of the official meshes collapsed both
    // cortices of thin parts (rib shafts, scapular blade, clavicle) onto shared
    // vertices; smooth vertex normals there average opposite faces to ~0 and
    // the ribs showed black flakes along their edges. Each face corner now
    // averages only faces within 60°; no vertex is moved.
    const shaded = toCreasedNormals(geo, BONE_CREASE_RAD);
    geo.dispose();
    shaded.computeBoundingBox();
    shaded.computeBoundingSphere();
    const mesh = new THREE.Mesh(shaded, material);
    mesh.name = bone.fj;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData.layer = "bones";
    mesh.userData.realBone = true;
    mesh.userData.bone = bone;
    mesh.userData.highlight = highlight;
    mesh.userData.baseMaterial = material;
    joint.add(mesh);
    meshes.push(mesh);
  }

  const dispose = () => {
    for (const mesh of meshes) {
      mesh.parent?.remove(mesh);
      mesh.geometry.dispose();
    }
  };
  return { group, meshes, dispose };
}

export function setHighlightedBone(meshes: THREE.Mesh[], fj: string | null) {
  for (const mesh of meshes) {
    const on = fj !== null && mesh.userData.bone?.fj === fj;
    mesh.material = on ? mesh.userData.highlight : mesh.userData.baseMaterial;
  }
}
