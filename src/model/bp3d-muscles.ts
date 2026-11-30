/**
 * BodyParts3D (CC BY 4.0) skeletal muscles, stature-scaled and displaced
 * with the regional female skeleton fit, parented to the 19-bone graph.
 * See LICENSES/BODYPARTS3D.md.
 */
import * as THREE from "three";
import { SKIN_BONES, type SkinBoneName, type SkinJoints } from "./body-skin.ts";
import { perryActivation } from "./muscle-activation.ts";

export const BP3D_MUSCLES_URL = "/muscles/muscles.bin";
export const BP3D_MUSCLES_META_URL = "/muscles/muscles.meta.json";

export type MuscleCatalogEntry = {
  id: string;
  stem: string;
  catalogId: string;
  uk: string;
  latin: string;
  english: string;
  fma: string;
  fjs: string[];
  side: string | null;
  joint: SkinBoneName;
  jointIndex: number;
  v0: number;
  verts: number;
  i0: number;
  indices: number;
};

export type MusclesMeta = {
  license: string;
  attribution: string;
  ansur_stature_m: number;
  source_stature_m: number;
  scale: number;
  verts: number;
  tris: number;
  muscles: number;
  catalog: MuscleCatalogEntry[];
  joints: string[];
  missing_in_source?: string[];
};

export type MusclesData = {
  positions: Float32Array;
  indices: Uint16Array;
  stature: number;
  ymin: number;
  ymax: number;
  catalog: MuscleCatalogEntry[];
  meta: MusclesMeta;
};

const HEADER_BYTES = 4 + 12 + 20;

export function parseBodyPartsMuscles(buffer: ArrayBuffer, meta: MusclesMeta): MusclesData {
  const view = new DataView(buffer);
  const magic = String.fromCharCode(view.getUint8(0), view.getUint8(1), view.getUint8(2), view.getUint8(3));
  if (magic !== "MUS1") throw new Error(`bad muscles magic: ${magic}`);
  const n = view.getUint32(4, true);
  const ni = view.getUint32(8, true);
  const nm = view.getUint32(12, true);
  const stature = view.getFloat32(16, true);
  const ymin = view.getFloat32(20, true);
  const ymax = view.getFloat32(24, true);
  let off = HEADER_BYTES;
  const positions = new Float32Array(buffer.slice(off, off + n * 3 * 4));
  off += n * 3 * 4;
  const indices = new Uint16Array(buffer.slice(off, off + ni * 2));
  if (positions.length !== n * 3) throw new Error(`position count ${positions.length} != ${n * 3}`);
  if (indices.length !== ni) throw new Error(`index count ${indices.length} != ${ni}`);
  if (meta.catalog.length !== nm) throw new Error(`catalog ${meta.catalog.length} != header ${nm}`);
  return { positions, indices, stature, ymin, ymax, catalog: meta.catalog, meta };
}

let cached: Promise<MusclesData> | null = null;

export function loadBodyPartsMuscles(binUrl = BP3D_MUSCLES_URL, metaUrl = BP3D_MUSCLES_META_URL): Promise<MusclesData> {
  if (!cached) {
    cached = Promise.all([fetch(binUrl), fetch(metaUrl)]).then(async ([binRes, metaRes]) => {
      if (!binRes.ok) throw new Error(`muscles fetch ${binRes.status}`);
      if (!metaRes.ok) throw new Error(`muscles meta fetch ${metaRes.status}`);
      const meta = (await metaRes.json()) as MusclesMeta;
      return parseBodyPartsMuscles(await binRes.arrayBuffer(), meta);
    });
  }
  return cached;
}

const REST = 0x8a9a84;
const ACTIVE = 0xe8c070;
const HIGHLIGHT = 0xf4e27a;

export function createMuscleMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: REST,
    roughness: 0.62,
    metalness: 0.04,
    side: THREE.DoubleSide,
  });
}

export function createMuscleHighlightMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: HIGHLIGHT,
    emissive: 0x6a4a10,
    emissiveIntensity: 0.55,
    roughness: 0.4,
    metalness: 0.08,
    side: THREE.DoubleSide,
  });
}

export type RealMuscleHandle = {
  group: THREE.Group;
  meshes: THREE.Mesh[];
  dispose: () => void;
};

export function attachBodyPartsMuscles(
  joints: SkinJoints,
  data: MusclesData,
  highlight: THREE.Material,
): RealMuscleHandle {
  const group = new THREE.Group();
  group.name = "bp3d-muscles";
  group.userData.layer = "muscles";
  const meshes: THREE.Mesh[] = [];
  const inv = new THREE.Matrix4();
  const v = new THREE.Vector3();
  const materials = new Map<string, THREE.MeshStandardMaterial>();

  for (const name of SKIN_BONES) joints[name].updateMatrixWorld(true);

  for (const muscle of data.catalog) {
    const joint = joints[muscle.joint];
    if (!joint) continue;
    inv.copy(joint.matrixWorld).invert();
    const pos = new Float32Array(muscle.verts * 3);
    for (let i = 0; i < muscle.verts; i++) {
      const s = (muscle.v0 + i) * 3;
      v.set(data.positions[s], data.positions[s + 1], data.positions[s + 2]).applyMatrix4(inv);
      pos[i * 3] = v.x;
      pos[i * 3 + 1] = v.y;
      pos[i * 3 + 2] = v.z;
    }
    const idx = new Uint16Array(data.indices.buffer, data.indices.byteOffset + muscle.i0 * 2, muscle.indices);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setIndex(new THREE.BufferAttribute(idx.slice(), 1));
    geo.computeVertexNormals();
    geo.computeBoundingBox();
    geo.computeBoundingSphere();
    let mat = materials.get(muscle.id);
    if (!mat) {
      mat = createMuscleMaterial();
      materials.set(muscle.id, mat);
    }
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = muscle.id;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData.layer = "muscles";
    mesh.userData.realMuscle = true;
    mesh.userData.muscle = muscle;
    mesh.userData.highlight = highlight;
    mesh.userData.baseMaterial = mat;
    joint.add(mesh);
    meshes.push(mesh);
  }

  const dispose = () => {
    for (const mesh of meshes) {
      mesh.parent?.remove(mesh);
      mesh.geometry.dispose();
    }
    for (const mat of materials.values()) mat.dispose();
  };
  return { group, meshes, dispose };
}

export function setHighlightedMuscle(meshes: THREE.Mesh[], id: string | null) {
  for (const mesh of meshes) {
    const on = id !== null && mesh.userData.muscle?.id === id;
    mesh.material = on ? mesh.userData.highlight : mesh.userData.baseMaterial;
  }
}

const restColor = new THREE.Color(REST);
const activeColor = new THREE.Color(ACTIVE);

/** Tint unselected muscles by Perry on-window activation. Selected stays on the highlight material. */
export function tintMusclesByActivation(meshes: THREE.Mesh[], leftPhase: number | null, selectedId: string | null) {
  for (const mesh of meshes) {
    const muscle = mesh.userData.muscle as MuscleCatalogEntry | undefined;
    if (!muscle) continue;
    const selected = selectedId !== null && muscle.id === selectedId;
    mesh.material = selected ? mesh.userData.highlight : mesh.userData.baseMaterial;
    if (selected) continue;
    const mat = mesh.userData.baseMaterial as THREE.MeshStandardMaterial;
    const a = leftPhase === null ? 0 : perryActivation(muscle.catalogId, muscle.side, leftPhase);
    mat.color.copy(restColor).lerp(activeColor, a);
    mat.emissive.setHex(a > 0.15 ? 0x3a2a08 : 0x000000);
    mat.emissiveIntensity = a * 0.35;
  }
}
