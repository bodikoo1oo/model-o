/**
 * BodyParts3D laryngeal cartilages (CC BY 4.0) as the start of a
 * cartilage layer: thyroid (FMA 55099 / FJ2808), cricoid (FMA 9615 /
 * FJ2440+FJ2769), arytenoid (FMA 55109 / FJ2775+FJ2792) and epiglottis
 * (FMA 55130 / FJ2770). A thyroid gland mesh is not in BodyParts3D or
 * HuBMAP HRA v1.10 and is not invented. See LICENSES/BODYPARTS3D.md.
 */
import * as THREE from "three";
import { SKIN_BONES, type SkinJoints } from "./body-skin.ts";
import { parseHraOrgans, type OrgansData, type OrgansMeta, type RealOrganHandle } from "./hra-organs.ts";

export const BP3D_CARTILAGE_URL = "/cartilage/laryngeal.bin";
export const BP3D_CARTILAGE_META_URL = "/cartilage/laryngeal.meta.json";

/** Hyaline cartilage: slightly warm, not a bright tape. */
export const CARTILAGE_COLOR = 0xd9cbb6;
export const CARTILAGE_ROUGHNESS = 0.42;

export const LARYNGEAL_CARTILAGE_IDS = [
  "thyroid_cartilage",
  "cricoid_cartilage",
  "arytenoid_cartilage",
  "epiglottis",
] as const;

let cached: Promise<OrgansData> | null = null;

export function parseBp3dCartilage(buffer: ArrayBuffer, meta: OrgansMeta): OrgansData {
  return parseHraOrgans(buffer, meta);
}

export function loadBp3dCartilage(
  binUrl = BP3D_CARTILAGE_URL,
  metaUrl = BP3D_CARTILAGE_META_URL,
): Promise<OrgansData> {
  if (!cached) {
    cached = Promise.all([fetch(binUrl), fetch(metaUrl)]).then(async ([binRes, metaRes]) => {
      if (!binRes.ok) throw new Error(`cartilage fetch ${binRes.status}`);
      if (!metaRes.ok) throw new Error(`cartilage meta fetch ${metaRes.status}`);
      const meta = (await metaRes.json()) as OrgansMeta;
      return parseBp3dCartilage(await binRes.arrayBuffer(), meta);
    });
  }
  return cached;
}

export function createCartilageMaterial(): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({
    color: CARTILAGE_COLOR,
    roughness: CARTILAGE_ROUGHNESS,
    metalness: 0,
    sheen: 0.18,
    sheenColor: new THREE.Color(0xf0e6d8),
    sheenRoughness: 0.55,
    clearcoat: 0.12,
    clearcoatRoughness: 0.5,
    specularIntensity: 0.22,
    side: THREE.DoubleSide,
    depthWrite: true,
  });
}

export function attachBp3dCartilage(
  joints: SkinJoints,
  data: OrgansData,
  highlight: THREE.Material,
): RealOrganHandle {
  const group = new THREE.Group();
  group.name = "bp3d-laryngeal-cartilage";
  group.userData.layer = "cartilage";
  const meshes: THREE.Mesh[] = [];
  const inv = new THREE.Matrix4();
  const v = new THREE.Vector3();
  const mat = createCartilageMaterial();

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
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = organ.id;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData.layer = "cartilage";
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
    mat.dispose();
  };
  return { group, meshes, dispose };
}
