/**
 * HuBMAP HRA female reference organs (Visible Human Female, CC BY 4.0),
 * stature- and trunk-fitted to the MANN-K figure and parented to the
 * 19-bone graph. See LICENSES/HUBMAP-HRA.md.
 */
import * as THREE from "three";
import { SKIN_BONES, type SkinBoneName, type SkinJoints } from "./body-skin.ts";
import { applyEyeTranslation, computeEyeSeats, type EyeSeatOpts } from "./hra-eye-seat.ts";
import { brainFollowTranslation } from "./head-follow.ts";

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
 * millimetres apart; ~30–50% of faces wind toward the centroid).
 * DoubleSide + depth write + a slight polygonOffset keeps a flipped
 * outer patch from vanishing, but that alone does not remove the
 * black speckle: GTAO's default 1 m thickness self-occludes the
 * 2–6 mm walls, its G-buffer is FrontSide (holes on inward patches),
 * and the inner wall of a 1–3 mm shell reads as a shredded second
 * surface. Display-time winding repair and dropping the inner wall
 * (index filter only; official vertices are unchanged) leave a single
 * outer shell. Official openings stay open — they are not filled.
 * The same DoubleSide flags are used for every organ material so a
 * flipped patch on a thicker organ (liver, spleen) also cannot drop
 * out of the beauty pass.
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
  "eye_l",
  "eye_r",
] as const;

/** Official HRA breast fat, mammary glands and suspensory ligaments are thin or zero-thickness shells (shot 144 speckles). */
export const FAT_THIN_SHELL_IDS = [
  "breast_fat_l",
  "breast_fat_r",
  "mammary_l",
  "mammary_r",
  "suspensory_ligament_breast_l",
  "suspensory_ligament_breast_r",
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

/**
 * Re-orient manifold patches so neighbouring faces share a consistent
 * winding, then flip a whole patch only when a seed face on the
 * outside of the organ (largest (mid − centre) · n) disagrees with
 * that seed's official winding. Non-manifold edges are not used as
 * bridges. Vertices are not moved; only index triples are swapped.
 */
export function orientShellFacesOutward(
  positions: ArrayLike<number>,
  indices: Uint16Array | Uint32Array,
): { components: number; flipped: number } {
  const nfaces = (indices.length / 3) | 0;
  if (nfaces === 0) return { components: 0, flipped: 0 };

  let cx = 0, cy = 0, cz = 0, nv = positions.length / 3;
  for (let i = 0; i < nv; i++) {
    cx += positions[i * 3];
    cy += positions[i * 3 + 1];
    cz += positions[i * 3 + 2];
  }
  cx /= nv; cy /= nv; cz /= nv;

  const midX = new Float32Array(nfaces);
  const midY = new Float32Array(nfaces);
  const midZ = new Float32Array(nfaces);
  const nX = new Float32Array(nfaces);
  const nY = new Float32Array(nfaces);
  const nZ = new Float32Array(nfaces);
  const faceScore = (f: number) => {
    const nx = nX[f], ny = nY[f], nz = nZ[f];
    const L = Math.hypot(nx, ny, nz) || 1;
    return ((midX[f] - cx) * nx + (midY[f] - cy) * ny + (midZ[f] - cz) * nz) / L;
  };
  const refreshFace = (f: number) => {
    const ia = indices[f * 3], ib = indices[f * 3 + 1], ic = indices[f * 3 + 2];
    const ax = positions[ia * 3], ay = positions[ia * 3 + 1], az = positions[ia * 3 + 2];
    const bx = positions[ib * 3], by = positions[ib * 3 + 1], bz = positions[ib * 3 + 2];
    const cx2 = positions[ic * 3], cy2 = positions[ic * 3 + 1], cz2 = positions[ic * 3 + 2];
    midX[f] = (ax + bx + cx2) / 3;
    midY[f] = (ay + by + cy2) / 3;
    midZ[f] = (az + bz + cz2) / 3;
    nX[f] = (by - ay) * (cz2 - az) - (bz - az) * (cy2 - ay);
    nY[f] = (bz - az) * (cx2 - ax) - (bx - ax) * (cz2 - az);
    nZ[f] = (bx - ax) * (cy2 - ay) - (by - ay) * (cx2 - ax);
  };
  for (let f = 0; f < nfaces; f++) refreshFace(f);

  const edgeKey = (u: number, v: number) => (u < v ? u * 65536 + v : v * 65536 + u);
  const edgeFaces = new Map<number, number[]>();
  for (let f = 0; f < nfaces; f++) {
    const a = indices[f * 3], b = indices[f * 3 + 1], c = indices[f * 3 + 2];
    for (const [u, v] of [[a, b], [b, c], [c, a]] as const) {
      const k = edgeKey(u, v);
      let list = edgeFaces.get(k);
      if (!list) { list = []; edgeFaces.set(k, list); }
      list.push(f);
    }
  }
  const neighbors: number[][] = Array.from({ length: nfaces }, () => []);
  for (const list of edgeFaces.values()) {
    if (list.length !== 2) continue;
    neighbors[list[0]].push(list[1]);
    neighbors[list[1]].push(list[0]);
  }

  const sharesSameDirection = (f: number, g: number): boolean => {
    const fa = indices[f * 3], fb = indices[f * 3 + 1], fc = indices[f * 3 + 2];
    const ga = indices[g * 3], gb = indices[g * 3 + 1], gc = indices[g * 3 + 2];
    const fEdges: Array<[number, number]> = [[fa, fb], [fb, fc], [fc, fa]];
    const gEdges: Array<[number, number]> = [[ga, gb], [gb, gc], [gc, ga]];
    for (const [u, v] of fEdges) {
      const kf = edgeKey(u, v);
      for (const [s, t] of gEdges) {
        if (edgeKey(s, t) === kf) return u === s && v === t;
      }
    }
    return false;
  };

  const flipFace = (f: number) => {
    const t = indices[f * 3 + 1];
    indices[f * 3 + 1] = indices[f * 3 + 2];
    indices[f * 3 + 2] = t;
    refreshFace(f);
  };

  const visited = new Uint8Array(nfaces);
  let components = 0;
  let flipped = 0;
  const queue: number[] = [];
  for (let seed0 = 0; seed0 < nfaces; seed0++) {
    if (visited[seed0]) continue;
    const members: number[] = [];
    queue.length = 0;
    queue.push(seed0);
    visited[seed0] = 1;
    while (queue.length) {
      const f = queue.pop()!;
      members.push(f);
      for (const g of neighbors[f]) {
        if (visited[g]) continue;
        visited[g] = 1;
        queue.push(g);
      }
    }
    components++;
    let seed = members[0];
    let best = faceScore(seed);
    for (const f of members) {
      const s = faceScore(f);
      if (s > best) { best = s; seed = f; }
    }
    // Re-walk from the outward seed, flipping neighbours that disagree.
    const seen = new Uint8Array(nfaces);
    queue.length = 0;
    queue.push(seed);
    seen[seed] = 1;
    while (queue.length) {
      const f = queue.pop()!;
      for (const g of neighbors[f]) {
        if (seen[g]) continue;
        seen[g] = 1;
        if (sharesSameDirection(f, g)) {
          flipFace(g);
          flipped++;
        }
        queue.push(g);
      }
    }
  }
  return { components, flipped };
}

const GLOBAL_CENTROID_DIAGONAL = 0.20;
const LOCAL_CENTROID_RADIUS = 0.03;
const DROP_INWARD_MIN_KEEP = 0.35;

/**
 * Keep only faces whose geometric normal points away from a local
 * (or, for compact organs, global) centroid — the outer wall of a
 * thin official shell. Inner-wall faces are dropped from the index
 * list; vertices are not moved, and official openings are not filled.
 * If the filter would keep fewer than 35% of faces it is skipped.
 */
export function dropInwardShellFaces(
  positions: ArrayLike<number>,
  indices: Uint16Array | Uint32Array,
  localRadius = LOCAL_CENTROID_RADIUS,
): Uint16Array | Uint32Array {
  const nfaces = (indices.length / 3) | 0;
  if (nfaces === 0) return indices;

  const nv = (positions.length / 3) | 0;
  let minx = Infinity, miny = Infinity, minz = Infinity;
  let maxx = -Infinity, maxy = -Infinity, maxz = -Infinity;
  let gx = 0, gy = 0, gz = 0;
  for (let i = 0; i < nv; i++) {
    const x = positions[i * 3], y = positions[i * 3 + 1], z = positions[i * 3 + 2];
    gx += x; gy += y; gz += z;
    if (x < minx) minx = x; if (y < miny) miny = y; if (z < minz) minz = z;
    if (x > maxx) maxx = x; if (y > maxy) maxy = y; if (z > maxz) maxz = z;
  }
  gx /= nv; gy /= nv; gz /= nv;
  const diag = Math.hypot(maxx - minx, maxy - miny, maxz - minz);
  const useLocal = diag >= GLOBAL_CENTROID_DIAGONAL;

  const cell = localRadius;
  const invCell = 1 / cell;
  const grid = new Map<number, number[]>();
  const pack = (ix: number, iy: number, iz: number) => ((ix + 512) << 20) | ((iy + 512) << 10) | (iz + 512);
  if (useLocal) {
    for (let i = 0; i < nv; i++) {
      const ix = Math.floor(positions[i * 3] * invCell);
      const iy = Math.floor(positions[i * 3 + 1] * invCell);
      const iz = Math.floor(positions[i * 3 + 2] * invCell);
      const k = pack(ix, iy, iz);
      let list = grid.get(k);
      if (!list) { list = []; grid.set(k, list); }
      list.push(i);
    }
  }

  const r2 = localRadius * localRadius;
  const kept: number[] = [];
  for (let f = 0; f < nfaces; f++) {
    const ia = indices[f * 3], ib = indices[f * 3 + 1], ic = indices[f * 3 + 2];
    const ax = positions[ia * 3], ay = positions[ia * 3 + 1], az = positions[ia * 3 + 2];
    const bx = positions[ib * 3], by = positions[ib * 3 + 1], bz = positions[ib * 3 + 2];
    const cx2 = positions[ic * 3], cy2 = positions[ic * 3 + 1], cz2 = positions[ic * 3 + 2];
    const nx = (by - ay) * (cz2 - az) - (bz - az) * (cy2 - ay);
    const ny = (bz - az) * (cx2 - ax) - (bx - ax) * (cz2 - az);
    const nz = (bx - ax) * (cy2 - ay) - (by - ay) * (cx2 - ax);
    const mx = (ax + bx + cx2) / 3;
    const my = (ay + by + cy2) / 3;
    const mz = (az + bz + cz2) / 3;
    let cx = gx, cy = gy, cz = gz;
    if (useLocal) {
      const ix = Math.floor(mx * invCell);
      const iy = Math.floor(my * invCell);
      const iz = Math.floor(mz * invCell);
      let sx = 0, sy = 0, sz = 0, n = 0;
      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          for (let dz = -1; dz <= 1; dz++) {
            const list = grid.get(pack(ix + dx, iy + dy, iz + dz));
            if (!list) continue;
            for (const i of list) {
              const x = positions[i * 3], y = positions[i * 3 + 1], z = positions[i * 3 + 2];
              const ddx = x - mx, ddy = y - my, ddz = z - mz;
              if (ddx * ddx + ddy * ddy + ddz * ddz <= r2) {
                sx += x; sy += y; sz += z; n++;
              }
            }
          }
        }
      }
      if (n >= 4) { cx = sx / n; cy = sy / n; cz = sz / n; }
    }
    if (nx * (mx - cx) + ny * (my - cy) + nz * (mz - cz) >= 0) {
      kept.push(ia, ib, ic);
    }
  }
  if (kept.length / 3 < nfaces * DROP_INWARD_MIN_KEEP) return indices;
  const out = indices instanceof Uint32Array ? new Uint32Array(kept) : new Uint16Array(kept);
  return out;
}

export function createOrganMaterial(id: string): THREE.MeshPhysicalMaterial {
  const isEye = id === "eye_l" || id === "eye_r";
  return new THREE.MeshPhysicalMaterial({
    color: ORGAN_COLORS[id] ?? 0xc8b8a8,
    roughness: isEye ? 0.7 : 0.5,
    metalness: 0,
    sheen: isEye ? 0.08 : 0.22,
    sheenColor: new THREE.Color(0xf0d8d0),
    sheenRoughness: 0.65,
    clearcoat: isEye ? 0 : 0.05,
    clearcoatRoughness: 0.7,
    // Official HRA eyes are a ~2 cm double-walled shell (inward ~35–40%).
    // After the inner wall is dropped, FrontSide is the closed outer sclera
    // and avoids the checkerboard z-fight of the two walls (shot 150).
    side: isEye ? THREE.FrontSide : THREE.DoubleSide,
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
  /** Bones (and optional skin/muscles) used to rigidly seat HRA eyes in the BP3D orbits. */
  eyeSeat?: EyeSeatOpts & { bones: import("./bp3d-bones.ts").SkeletonData };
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

  const eyeTrans = new Map<string, [number, number, number]>();
  if (layer !== "fat" && opts.eyeSeat?.bones) {
    const { seats } = computeEyeSeats(data, opts.eyeSeat.bones, opts.eyeSeat);
    for (const s of seats) eyeTrans.set(s.id, s.translation);
    const brain = data.catalog.find((c) => c.id === "brain");
    if (brain) {
      eyeTrans.set("brain", brainFollowTranslation(opts.eyeSeat.bones, brain.centroid));
    }
  }

  for (const organ of data.catalog) {
    const joint = joints[organ.joint];
    if (!joint) continue;
    inv.copy(joint.matrixWorld).invert();
    const pos = new Float32Array(organ.verts * 3);
    const trans = eyeTrans.get(organ.id);
    for (let i = 0; i < organ.verts; i++) {
      const s = (organ.v0 + i) * 3;
      // Rigid world-space translation (eye orbit seat) before the joint bind.
      v.set(
        data.positions[s] + (trans?.[0] ?? 0),
        data.positions[s + 1] + (trans?.[1] ?? 0),
        data.positions[s + 2] + (trans?.[2] ?? 0),
      ).applyMatrix4(inv);
      pos[i * 3] = v.x;
      pos[i * 3 + 1] = v.y;
      pos[i * 3 + 2] = v.z;
    }
    const idx = new Uint16Array(data.indices.buffer, data.indices.byteOffset + organ.i0 * 2, organ.indices).slice();
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    // Official thin shells keep both walls in the packed mesh. The
    // inner wall of a 1–3 mm shell reads as black speckle against
    // the outer (A/B 17 vs 35). Re-orient then drop inward faces
    // (index-only; vertices and official openings are unchanged).
    if (layer !== "fat") {
      orientShellFacesOutward(pos, idx);
      // Only drop the inner wall of measured thin shells. A concave
      // fossa on the liver (inward ~6%) is official surface, not a
      // second wall — filtering it punched a hole in shot 141.
      const dropInner = (THIN_SHELL_ORGAN_IDS as readonly string[]).includes(organ.id);
      geo.setIndex(new THREE.BufferAttribute(dropInner ? dropInwardShellFaces(pos, idx) : idx, 1));
    } else {
      // Breast fat / mammary / suspensory ligaments are official thin
      // shells (inward ~20–50%, many walls < 2 mm). The same inner-wall
      // drop used for HRA viscera removes the dark speckle on the mound
      // (shot 144) without inventing volume. Abdominal fat keeps its
      // existing anterior-only path below.
      const dropFatInner = (FAT_THIN_SHELL_IDS as readonly string[]).includes(organ.id);
      if (dropFatInner) orientShellFacesOutward(pos, idx);
      geo.setIndex(new THREE.BufferAttribute(
        dropFatInner ? dropInwardShellFaces(pos, idx) : idx,
        1,
      ));
    }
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
            // Breast fat / mammary / suspensory: after the inner-wall drop,
            // FrontSide hides any leftover back face that DoubleSide + 0.92
            // opacity would still paint as dark speckle (shot 144 / 146).
            side: (layer === "fat" && !(FAT_THIN_SHELL_IDS as readonly string[]).includes(organ.id))
              ? THREE.DoubleSide
              : THREE.FrontSide,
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
