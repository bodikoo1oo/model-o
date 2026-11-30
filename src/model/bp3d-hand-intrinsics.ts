/**
 * Official BodyParts3D (CC BY 4.0) hand lumbricals and palmar/dorsal
 * interossei. These 'set of' meshes exist in the 4.0 99% zip but were
 * not in the packed MUS2 catalog; they are a sidecar so official-density
 * MUS2 is not rebuilt. See LICENSES/BODYPARTS3D.md.
 */
import * as THREE from "three";
import { SKIN_BONES, type SkinJoints } from "./body-skin.ts";
import { parseHraOrgans, type OrgansData, type OrgansMeta, type RealOrganHandle } from "./hra-organs.ts";
import { createMuscleMaterial, setFiberAttributes } from "./bp3d-muscles.ts";

export const BP3D_HAND_INTRINSICS_URL = "/muscles/hand-intrinsics.bin";
export const BP3D_HAND_INTRINSICS_META_URL = "/muscles/hand-intrinsics.meta.json";

export const HAND_INTRINSIC_STEMS = [
  "lumbricals_of_hand",
  "palmar_interossei_of_hand",
  "dorsal_interossei_of_hand",
] as const;

let cached: Promise<OrgansData> | null = null;

export function parseBp3dHandIntrinsics(buffer: ArrayBuffer, meta: OrgansMeta): OrgansData {
  return parseHraOrgans(buffer, meta);
}

export function loadBp3dHandIntrinsics(
  binUrl = BP3D_HAND_INTRINSICS_URL,
  metaUrl = BP3D_HAND_INTRINSICS_META_URL,
): Promise<OrgansData> {
  if (!cached) {
    cached = Promise.all([fetch(binUrl), fetch(metaUrl)]).then(async ([binRes, metaRes]) => {
      if (!binRes.ok) throw new Error(`hand intrinsics fetch ${binRes.status}`);
      if (!metaRes.ok) throw new Error(`hand intrinsics meta fetch ${metaRes.status}`);
      const meta = (await metaRes.json()) as OrgansMeta;
      return parseBp3dHandIntrinsics(await binRes.arrayBuffer(), meta);
    });
  }
  return cached;
}

export function attachBp3dHandIntrinsics(
  joints: SkinJoints,
  data: OrgansData,
  highlight: THREE.Material,
): RealOrganHandle {
  const group = new THREE.Group();
  group.name = "bp3d-hand-intrinsics";
  group.userData.layer = "muscles";
  const meshes: THREE.Mesh[] = [];
  const inv = new THREE.Matrix4();
  const v = new THREE.Vector3();
  const materials = new Map<string, THREE.MeshPhysicalMaterial>();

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
    // Same fiber UVs + tangents as the other muscles: the shared muscle
    // material is anisotropic and shades black without a tangent frame.
    setFiberAttributes(geo);
    geo.computeBoundingBox();
    geo.computeBoundingSphere();
    let mat = materials.get(organ.id);
    if (!mat) {
      mat = createMuscleMaterial(organ.id, organ.id);
      materials.set(organ.id, mat);
    }
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = organ.id;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    const stem = organ.id.replace(/_[lr]$/, "");
    mesh.userData.layer = "muscles";
    mesh.userData.realMuscle = true;
    mesh.userData.muscle = {
      id: organ.id,
      stem,
      catalogId: organ.id,
      uk: organ.uk,
      latin: organ.latin,
      english: organ.english,
      joint: organ.joint,
    };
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
