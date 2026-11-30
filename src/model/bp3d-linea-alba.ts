/**
 * BodyParts3D linea alba (FMA 11336 / FJ1448, CC BY 4.0), seated into
 * the MANN-K abdominal wall and shown with the muscles layer.
 * See LICENSES/BODYPARTS3D.md.
 */
import * as THREE from "three";
import { SKIN_BONES, type SkinJoints } from "./body-skin.ts";
import { parseHraOrgans, type OrgansData, type OrgansMeta, type RealOrganHandle } from "./hra-organs.ts";

export const BP3D_LINEA_ALBA_URL = "/muscles/linea-alba.bin";
export const BP3D_LINEA_ALBA_META_URL = "/muscles/linea-alba.meta.json";

/**
 * Fascia, not a bright tendon tape. Darker, less saturated off-white
 * closer to the muscle sheen than the calcaneal-tendon pale (0xe8e0d4).
 * Official mesh is unchanged; this is paint only.
 */
export const LINEA_ALBA_COLOR = 0xb4a394;
export const LINEA_ALBA_PREVIOUS_TENDON_COLOR = 0xe8e0d4;
export const LINEA_ALBA_ROUGHNESS = 0.55;
export const LINEA_ALBA_OPACITY = 0.88;

export type LineaAlbaMeta = OrgansMeta & {
  missing_in_source?: string[];
  mh_umbilicus_y?: number;
  width_check?: {
    citation: string;
    stations: Record<string, { y: number; width_mm: number | null; beer_p90_mm: number }>;
  };
};

let cached: Promise<OrgansData> | null = null;

export function parseBp3dLineaAlba(buffer: ArrayBuffer, meta: OrgansMeta): OrgansData {
  return parseHraOrgans(buffer, meta);
}

export function loadBp3dLineaAlba(
  binUrl = BP3D_LINEA_ALBA_URL,
  metaUrl = BP3D_LINEA_ALBA_META_URL,
): Promise<OrgansData> {
  if (!cached) {
    cached = Promise.all([fetch(binUrl), fetch(metaUrl)]).then(async ([binRes, metaRes]) => {
      if (!binRes.ok) throw new Error(`linea alba fetch ${binRes.status}`);
      if (!metaRes.ok) throw new Error(`linea alba meta fetch ${metaRes.status}`);
      const meta = (await metaRes.json()) as OrgansMeta;
      return parseBp3dLineaAlba(await binRes.arrayBuffer(), meta);
    });
  }
  return cached;
}

export function attachBp3dLineaAlba(
  joints: SkinJoints,
  data: OrgansData,
  highlight: THREE.Material,
): RealOrganHandle {
  const group = new THREE.Group();
  group.name = "bp3d-linea-alba";
  group.userData.layer = "muscles";
  const meshes: THREE.Mesh[] = [];
  const inv = new THREE.Matrix4();
  const v = new THREE.Vector3();
  const mat = new THREE.MeshPhysicalMaterial({
    color: LINEA_ALBA_COLOR,
    roughness: LINEA_ALBA_ROUGHNESS,
    metalness: 0,
    sheen: 0.28,
    sheenColor: new THREE.Color(0xc4b0a4),
    sheenRoughness: 0.6,
    clearcoat: 0.06,
    clearcoatRoughness: 0.65,
    specularIntensity: 0.18,
    // Slightly translucent so the strip does not read as a hard tape
    // and the official rectus inscriptions remain faintly visible at
    // the edges. depthWrite keeps the inter-rectus gap filled.
    transparent: true,
    opacity: LINEA_ALBA_OPACITY,
    side: THREE.DoubleSide,
    depthWrite: true,
  });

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
    // Official abdominal fat is subcutaneous, so it must draw in front of
    // the linea (fat already uses renderOrder 1). Do not invent volume;
    // this is paint order only.
    mesh.renderOrder = 0;
    mesh.userData.layer = "muscles";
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
