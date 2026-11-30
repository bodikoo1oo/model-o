/**
 * HuBMAP HRA female reference organs (Visible Human Female, CC BY 4.0),
 * stature- and trunk-fitted to the MANN-K figure and parented to the
 * 19-bone graph. See LICENSES/HUBMAP-HRA.md.
 */
import * as THREE from "three";
import { SKIN_BONES, type SkinBoneName, type SkinJoints } from "./body-skin.ts";

export const HRA_ORGANS_URL = "/organs/organs.bin";
export const HRA_ORGANS_META_URL = "/organs/organs.meta.json";

export type OrganCatalogEntry = {
  id: string;
  uk: string;
  latin: string;
  english: string;
  ontology: string;
  joint: SkinBoneName;
  jointIndex: number;
  v0: number;
  verts: number;
  i0: number;
  indices: number;
  parts: string[];
  centroid: [number, number, number];
  bbox: { min: number[]; max: number[] };
};

export type OrgansMeta = {
  license: string;
  attribution: string;
  ansur_stature_m: number;
  source_stature_m: number;
  scale: number;
  verts: number;
  tris: number;
  organs: number;
  catalog: OrganCatalogEntry[];
  joints: string[];
  volume_fit?: Record<string, { target_ml: number; result_ml: number; applied: boolean }>;
  seat?: Record<string, { kind?: string; dz?: number; scale?: number; translation?: number[]; clamped_verts?: number; max_overshoot_mm?: number }>;
};

export type OrgansData = {
  positions: Float32Array;
  indices: Uint16Array;
  stature: number;
  ymin: number;
  ymax: number;
  catalog: OrganCatalogEntry[];
  meta: OrgansMeta;
};

const HEADER_BYTES = 4 + 12 + 20;

export function parseHraOrgans(buffer: ArrayBuffer, meta: OrgansMeta): OrgansData {
  const view = new DataView(buffer);
  const magic = String.fromCharCode(view.getUint8(0), view.getUint8(1), view.getUint8(2), view.getUint8(3));
  if (magic !== "ORG1") throw new Error(`bad organs magic: ${magic}`);
  const n = view.getUint32(4, true);
  const ni = view.getUint32(8, true);
  const no = view.getUint32(12, true);
  const stature = view.getFloat32(16, true);
  const ymin = view.getFloat32(20, true);
  const ymax = view.getFloat32(24, true);
  let off = HEADER_BYTES;
  const positions = new Float32Array(buffer.slice(off, off + n * 3 * 4));
  off += n * 3 * 4;
  const indices = new Uint16Array(buffer.slice(off, off + ni * 2));
  if (positions.length !== n * 3) throw new Error(`position count ${positions.length} != ${n * 3}`);
  if (indices.length !== ni) throw new Error(`index count ${indices.length} != ${ni}`);
  if (meta.catalog.length !== no) throw new Error(`catalog ${meta.catalog.length} != header ${no}`);
  return { positions, indices, stature, ymin, ymax, catalog: meta.catalog, meta };
}

let cached: Promise<OrgansData> | null = null;

export function loadHraOrgans(binUrl = HRA_ORGANS_URL, metaUrl = HRA_ORGANS_META_URL): Promise<OrgansData> {
  if (!cached) {
    cached = Promise.all([fetch(binUrl), fetch(metaUrl)]).then(async ([binRes, metaRes]) => {
      if (!binRes.ok) throw new Error(`organs fetch ${binRes.status}`);
      if (!metaRes.ok) throw new Error(`organs meta fetch ${metaRes.status}`);
      const meta = (await metaRes.json()) as OrgansMeta;
      return parseHraOrgans(await binRes.arrayBuffer(), meta);
    });
  }
  return cached;
}

/** Muted anatomical colours, one per selectable organ. */
export const ORGAN_COLORS: Record<string, number> = {
  brain: 0xc4b394,
  eye_l: 0xf0ebe3,
  eye_r: 0xf0ebe3,
  heart: 0xb13b3b,
  lung_l: 0xd07a8a,
  lung_r: 0xd07a8a,
  trachea: 0xe2d0a8,
  thymus: 0xe8d4e0,
  liver: 0x8a3d2b,
  gallbladder: 0x6a8f4e,
  spleen: 0x8a2e48,
  pancreas: 0xe6d3a4,
  kidney_l: 0xb45a4c,
  kidney_r: 0xb45a4c,
  ureter_l: 0xd4bba4,
  ureter_r: 0xd4bba4,
  bladder: 0xd9cba8,
  small_intestine: 0xd4a07a,
  large_intestine: 0xc48a62,
  uterus: 0xc5707a,
  ovary_l: 0xd4a0a8,
  ovary_r: 0xd4a0a8,
  uterine_tube_l: 0xe0b8b8,
  uterine_tube_r: 0xe0b8b8,
  vagina: 0xc99090,
};

const HIGHLIGHT = 0xf4e27a;

export function createOrganMaterial(id: string): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: ORGAN_COLORS[id] ?? 0xc8b8a8,
    roughness: 0.52,
    metalness: 0.04,
    side: THREE.DoubleSide,
    transparent: false,
    opacity: 1,
  });
}

export function createOrganHighlightMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: HIGHLIGHT,
    emissive: 0x6a4a10,
    emissiveIntensity: 0.55,
    roughness: 0.4,
    metalness: 0.08,
    side: THREE.DoubleSide,
    transparent: false,
    opacity: 1,
  });
}

export type RealOrganHandle = {
  group: THREE.Group;
  meshes: THREE.Mesh[];
  dispose: () => void;
};

export function attachHraOrgans(
  joints: SkinJoints,
  data: OrgansData,
  highlight: THREE.Material,
): RealOrganHandle {
  const group = new THREE.Group();
  group.name = "hra-organs";
  group.userData.layer = "organs";
  const meshes: THREE.Mesh[] = [];
  const inv = new THREE.Matrix4();
  const v = new THREE.Vector3();
  const materials = new Map<string, THREE.MeshStandardMaterial>();

  for (const name of SKIN_BONES) joints[name].updateMatrixWorld(true);

  for (const organ of data.catalog) {
    const joint = joints[organ.joint];
    if (!joint) continue;
    inv.copy(joint.matrixWorld).invert();
    const pos = new Float32Array(organ.verts * 3);
    for (let i = 0; i < organ.verts; i++) {
      const s = (organ.v0 + i) * 3;
      v.set(data.positions[s], data.positions[s + 1], data.positions[s + 2]).applyMatrix4(inv);
      pos[i * 3] = v.x;
      pos[i * 3 + 1] = v.y;
      pos[i * 3 + 2] = v.z;
    }
    const idx = new Uint16Array(data.indices.buffer, data.indices.byteOffset + organ.i0 * 2, organ.indices);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setIndex(new THREE.BufferAttribute(idx.slice(), 1));
    geo.computeVertexNormals();
    geo.computeBoundingBox();
    geo.computeBoundingSphere();
    let mat = materials.get(organ.id);
    if (!mat) {
      mat = createOrganMaterial(organ.id);
      materials.set(organ.id, mat);
    }
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = organ.id;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData.layer = "organs";
    mesh.userData.realOrgan = true;
    mesh.userData.organ = organ;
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

export function setHighlightedOrgan(meshes: THREE.Mesh[], id: string | null) {
  for (const mesh of meshes) {
    const on = id !== null && mesh.userData.organ?.id === id;
    mesh.material = on ? mesh.userData.highlight : mesh.userData.baseMaterial;
  }
}
