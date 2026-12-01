/**
 * BodyParts3D linea alba (FMA 11336 / FJ1448, CC BY 4.0), seated into
 * the MANN-K abdominal wall and shown with the muscles layer.
 * See LICENSES/BODYPARTS3D.md.
 */
import * as THREE from "three";
import { SKIN_BONES, type SkinJoints } from "./body-skin.ts";
import { parseHraOrgans, type OrgansData, type OrgansMeta, type RealOrganHandle } from "./hra-organs.ts";
import type { MusclesData } from "./bp3d-muscles.ts";

export const BP3D_LINEA_ALBA_URL = "/muscles/linea-alba.bin";
export const BP3D_LINEA_ALBA_META_URL = "/muscles/linea-alba.meta.json";

/**
 * Fascia, not a bright tendon tape. Darker, less saturated off-white
 * closer to the muscle sheen than the calcaneal-tendon pale (0xe8e0d4).
 * Official mesh is unchanged; this is paint only.
 * Width is the official mesh's own, 13–16 mm at y 0.95–1.18 — inside
 * Beer et al. 2009 (Clin Anat 22:706) "normal up to" widths of 15 mm at
 * the xiphoid, 22 mm above and 16 mm below the umbilicus, so it is not
 * narrowed. It rendered near white (0xb4a394 + clearcoat under the key
 * light) and read as a seam; now a muted pink-grey a little lighter
 * than the rectus, matte, more translucent.
 */
export const LINEA_ALBA_COLOR = 0x9c766c;
export const LINEA_ALBA_PREVIOUS_TENDON_COLOR = 0xe8e0d4;
export const LINEA_ALBA_ROUGHNESS = 0.7;
export const LINEA_ALBA_OPACITY = 0.8;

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


/** Display-time seat: the packed linea was capped to the skin, but the
 *  rectus then move under the muscle envelope, leaving the official
 *  strip as a detached arc in front of the abdomen (shot 162). Pull
 *  each linea vertex onto the anterior rectus surface. Official
 *  topology is unchanged; this is a Z translation only. */
export const LINEA_ON_RECTUS_MAX_GAP_M = 0.003;
const LINEA_OFFSET_M = 0.0005; // sit just on the rectus, not through it
const LINEA_Y_BAND_M = 0.008;
const LINEA_X_WINDOW_M = 0.035;

export type LineaRectusGap = { maxGapM: number; meanGapM: number; n: number };

export function lineaAlbaRectusGaps(linea: OrgansData, muscles: MusclesData): LineaRectusGap {
  const entry = linea.catalog.find((o) => o.id === "linea_alba") ?? linea.catalog[0];
  if (!entry) return { maxGapM: 0, meanGapM: 0, n: 0 };
  const bands = rectusAnteriorBands(muscles);
  let maxGap = 0, sum = 0, n = 0;
  for (let i = 0; i < entry.verts; i++) {
    const s = (entry.v0 + i) * 3;
    const y = linea.positions[s + 1]!;
    const z = linea.positions[s + 2]!;
    const rz = rectusAnteriorZ(bands, y);
    if (rz == null) continue;
    const gap = z - rz; // positive: linea in front of the rectus
    const abs = Math.abs(gap);
    if (abs > maxGap) maxGap = abs;
    sum += abs;
    n += 1;
  }
  return { maxGapM: maxGap, meanGapM: n ? sum / n : 0, n };
}

type RectusBand = { zmax: number; n: number };

function rectusAnteriorBands(muscles: MusclesData): Map<number, RectusBand> {
  const bands = new Map<number, RectusBand>();
  for (const mu of muscles.catalog) {
    if (mu.stem !== "rectus_abdominis" && !mu.id.startsWith("rectus_abdominis")) continue;
    for (let i = 0; i < mu.verts; i++) {
      const s = (mu.v0 + i) * 3;
      const x = muscles.positions[s]!, y = muscles.positions[s + 1]!, z = muscles.positions[s + 2]!;
      if (Math.abs(x) > LINEA_X_WINDOW_M) continue;
      const k = Math.floor(y / LINEA_Y_BAND_M);
      let b = bands.get(k);
      if (!b) {
        b = { zmax: -Infinity, n: 0 };
        bands.set(k, b);
      }
      if (z > b.zmax) b.zmax = z;
      b.n += 1;
    }
  }
  return bands;
}

function rectusAnteriorZ(bands: Map<number, RectusBand>, y: number): number | null {
  const k0 = Math.floor(y / LINEA_Y_BAND_M);
  let zmax = -Infinity, n = 0;
  for (let dk = -2; dk <= 2; dk++) {
    const b = bands.get(k0 + dk);
    if (!b || b.n === 0) continue;
    if (b.zmax > zmax) zmax = b.zmax;
    n += b.n;
  }
  return n ? zmax : null;
}

export function seatLineaAlbaOnRectus(linea: OrgansData, muscles: MusclesData): OrgansData {
  const entry = linea.catalog.find((o) => o.id === "linea_alba") ?? linea.catalog[0];
  if (!entry) return linea;
  const bands = rectusAnteriorBands(muscles);
  if (bands.size === 0) return linea;
  const positions = linea.positions.slice();
  for (let i = 0; i < entry.verts; i++) {
    const s = (entry.v0 + i) * 3;
    const y = positions[s + 1]!;
    const rz = rectusAnteriorZ(bands, y);
    if (rz == null) continue;
    positions[s + 2] = rz + LINEA_OFFSET_M;
  }
  return { ...linea, positions };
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
    sheen: 0.12,
    sheenColor: new THREE.Color(0xb49a90),
    sheenRoughness: 0.7,
    specularIntensity: 0.1,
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
