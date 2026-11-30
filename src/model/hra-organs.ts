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
  brain: 0xd4bfa0,
  eye_l: 0xf4f1ea,
  eye_r: 0xf4f1ea,
  heart: 0xa83232,
  lung_l: 0xd98996,
  lung_r: 0xd98996,
  trachea: 0xe8d5b0,
  thymus: 0xeedce8,
  liver: 0x8a3524,
  gallbladder: 0x6c9a4c,
  spleen: 0x8f2a44,
  pancreas: 0xedd6a6,
  kidney_l: 0xc45d4e,
  kidney_r: 0xc45d4e,
  ureter_l: 0xddc4ae,
  ureter_r: 0xddc4ae,
  bladder: 0xe4d6b0,
  small_intestine: 0xdeaa82,
  large_intestine: 0xd09068,
  uterus: 0xd06a78,
  ovary_l: 0xe0a8b0,
  ovary_r: 0xe0a8b0,
  uterine_tube_l: 0xebc4c4,
  uterine_tube_r: 0xebc4c4,
  vagina: 0xd49898,
  stomach: 0xc98970,
  esophagus: 0xe8c8b0,
};

const HIGHLIGHT = 0xf4e27a;

/**
 * Official HRA heart, intestines, bladder, kidneys and several other
 * organs are thin-walled hollow shells (inner and outer surfaces a few
 * millimetres apart; ~30–50% of faces wind toward the centroid). They
 * are not missing-face meshes. FrontSide drops flipped outer patches
 * and lets the inner wall z-fight the outer, which reads as black
 * speckle holes (shot 130). DoubleSide + depth write + a slight
 * polygonOffset fixes the holes without inventing volume or changing
 * the official vertices. The same flags are used for every organ
 * material so a flipped patch on a thicker organ (liver, spleen) also
 * cannot drop out.
 */
export const ORGAN_SHELL_MATERIAL = {
  side: "double" as const,
  depthWrite: true,
  polygonOffset: true,
  polygonOffsetFactor: -2,
  polygonOffsetUnits: -2,
};

/** Organs measured as thin-walled hollow shells in the packed HRA set. */
export const THIN_SHELL_ORGAN_IDS = [
  "heart",
  "small_intestine",
  "large_intestine",
  "bladder",
  "gallbladder",
  "kidney_l",
  "kidney_r",
  "brain",
  "pancreas",
  "vagina",
  "trachea",
] as const;

/** Fraction of faces whose geometric normal points toward the centroid. */
export function inwardFaceFraction(
  positions: ArrayLike<number>,
  v0: number,
  verts: number,
  indices: ArrayLike<number>,
  i0: number,
  indexCount: number,
): number {
  if (indexCount < 3 || verts < 3) return 0;
  let cx = 0, cy = 0, cz = 0;
  for (let i = 0; i < verts; i++) {
    const s = (v0 + i) * 3;
    cx += positions[s];
    cy += positions[s + 1];
    cz += positions[s + 2];
  }
  cx /= verts; cy /= verts; cz /= verts;
  let inward = 0;
  const faces = indexCount / 3;
  for (let t = 0; t < faces; t++) {
    const ia = v0 + indices[i0 + t * 3];
    const ib = v0 + indices[i0 + t * 3 + 1];
    const ic = v0 + indices[i0 + t * 3 + 2];
    const ax = positions[ia * 3], ay = positions[ia * 3 + 1], az = positions[ia * 3 + 2];
    const bx = positions[ib * 3], by = positions[ib * 3 + 1], bz = positions[ib * 3 + 2];
    const cx2 = positions[ic * 3], cy2 = positions[ic * 3 + 1], cz2 = positions[ic * 3 + 2];
    const nx = (by - ay) * (cz2 - az) - (bz - az) * (cy2 - ay);
    const ny = (bz - az) * (cx2 - ax) - (bx - ax) * (cz2 - az);
    const nz = (bx - ax) * (cy2 - ay) - (by - ay) * (cx2 - ax);
    const mx = (ax + bx + cx2) / 3 - cx;
    const my = (ay + by + cy2) / 3 - cy;
    const mz = (az + bz + cz2) / 3 - cz;
    if (nx * mx + ny * my + nz * mz < 0) inward++;
  }
  return inward / faces;
}

export function createOrganMaterial(id: string): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({
    color: ORGAN_COLORS[id] ?? 0xc8b8a8,
    roughness: 0.5,
    metalness: 0,
    sheen: 0.22,
    sheenColor: new THREE.Color(0xf0d8d0),
    sheenRoughness: 0.65,
    clearcoat: 0.05,
    clearcoatRoughness: 0.7,
    side: THREE.DoubleSide,
    transparent: false,
    opacity: 1,
    depthWrite: true,
    polygonOffset: true,
    polygonOffsetFactor: ORGAN_SHELL_MATERIAL.polygonOffsetFactor,
    polygonOffsetUnits: ORGAN_SHELL_MATERIAL.polygonOffsetUnits,
  });
}

export function createOrganHighlightMaterial(): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({
    color: HIGHLIGHT,
    emissive: 0x6a4a10,
    emissiveIntensity: 0.45,
    roughness: 0.38,
    metalness: 0,
    sheen: 0.25,
    side: THREE.DoubleSide,
    transparent: false,
    opacity: 1,
    depthWrite: true,
    polygonOffset: true,
    polygonOffsetFactor: ORGAN_SHELL_MATERIAL.polygonOffsetFactor,
    polygonOffsetUnits: ORGAN_SHELL_MATERIAL.polygonOffsetUnits,
  });
}

export type RealOrganHandle = {
  group: THREE.Group;
  meshes: THREE.Mesh[];
  dispose: () => void;
};

export type AttachOrgansOpts = {
  layer?: "organs" | "fat";
  colors?: Record<string, number>;
  groupName?: string;
};

export function attachHraOrgans(
  joints: SkinJoints,
  data: OrgansData,
  highlight: THREE.Material,
  opts: AttachOrgansOpts = {},
): RealOrganHandle {
  const layer = opts.layer ?? "organs";
  const colors = opts.colors ?? ORGAN_COLORS;
  const group = new THREE.Group();
  group.name = opts.groupName ?? "hra-organs";
  group.userData.layer = layer;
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
    // Official abdominal adipose is three thin "area" patches (HRA v1.10,
    // not watertight in the source). After packing they are closed shells
    // with median local thickness ~2 mm and a 10th-percentile of 0 mm —
    // the coplanar back wall z-fights the front and reads as dark holes.
    // Keep only anterior faces and a 1.5 mm display offset; this does not
    // invent volume. If a patch still has official openings they stay.
    if (layer === "fat" && organ.id === "subcutaneous_abdominal_fat") {
      const p = geo.getAttribute("position") as THREE.BufferAttribute;
      const src = geo.getIndex()!;
      const keep: number[] = [];
      for (let t = 0; t < src.count; t += 3) {
        const ia = src.getX(t), ib = src.getX(t + 1), ic = src.getX(t + 2);
        const ax = p.getX(ia), ay = p.getY(ia), az = p.getZ(ia);
        const bx = p.getX(ib), by = p.getY(ib), bz = p.getZ(ib);
        const cx = p.getX(ic), cy = p.getY(ic), cz = p.getZ(ic);
        const nz = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
        if (nz > 0) keep.push(ia, ib, ic);
      }
      geo.setIndex(keep);
      for (let i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) + 0.0015);
      p.needsUpdate = true;
    }
    geo.computeVertexNormals();
    geo.computeBoundingBox();
    geo.computeBoundingSphere();
    let mat = materials.get(organ.id);
    if (!mat) {
      mat = colors === ORGAN_COLORS
        ? createOrganMaterial(organ.id)
        : new THREE.MeshPhysicalMaterial({
            color: colors[organ.id] ?? 0xe6c07a,
            roughness: 0.55,
            metalness: 0,
            sheen: 0.35,
            sheenColor: new THREE.Color(0xf3e0c8),
            sheenRoughness: 0.7,
            // Official abdominal adipose is three thin (~2 mm) closed
            // patches, not a missing-face mesh. FrontSide + depthWrite
            // off let the back wall drop out and z-fight the abs, which
            // reads as dark holes. DoubleSide + depth write + a slight
            // pull toward the camera fixes the holes without inventing
            // volume. Breast fat stays slightly translucent so the
            // official glands remain visible on the mound.
            side: layer === "fat" ? THREE.DoubleSide : THREE.FrontSide,
            transparent: layer === "fat" && organ.id !== "subcutaneous_abdominal_fat",
            opacity: layer === "fat" && organ.id !== "subcutaneous_abdominal_fat" ? 0.92 : 1,
            depthWrite: true,
            polygonOffset: layer === "fat",
            polygonOffsetFactor: layer === "fat" ? -2 : 0,
            polygonOffsetUnits: layer === "fat" ? -2 : 0,
          });
      materials.set(organ.id, mat);
    }
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = organ.id;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData.layer = layer;
    mesh.userData.realOrgan = true;
    // Fat sits in front of the wall muscles (breast over pec major). A
    // higher renderOrder avoids z-fighting if a leftover millimetre of
    // overlap remains after the envelope seat.
    if (layer === "fat") mesh.renderOrder = 1;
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
