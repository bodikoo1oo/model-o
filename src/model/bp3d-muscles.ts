/**
 * BodyParts3D (CC BY 4.0) skeletal muscles, stature-scaled and displaced
 * with the regional female skeleton fit, parented to the 19-bone graph.
 * See LICENSES/BODYPARTS3D.md.
 */
import * as THREE from "three";
import { MeshoptDecoder } from "meshoptimizer/decoder";
import { SKIN_BONES, type SkinBoneName, type SkinJoints } from "./body-skin.ts";
import { perryActivation } from "./muscle-activation.ts";
import { isSuperficialDissection } from "./muscle-layers.ts";
import { refineMuscleSurface } from "./muscle-refine.ts";
import { fasciaEdgeColors } from "./fascia-edge.ts";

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

export type MuscleLoadStats = {
  fetchMs: number;
  decodeMs: number;
  bytes: number;
  verts: number;
  tris: number;
  encoding: "MUS1" | "MUS2";
};

export type MusclesData = {
  positions: Float32Array;
  indices: Uint16Array;
  stature: number;
  ymin: number;
  ymax: number;
  catalog: MuscleCatalogEntry[];
  meta: MusclesMeta;
  loadStats?: MuscleLoadStats;
  /** Per-vertex attachment hold (0 on bone .. 1 free) for muscles drawn
   *  with a display-only refined surface (muscle-refine.ts). */
  displayHold?: Record<string, Float32Array>;
  /** [Loop levels, Taubin iterations] for a refined muscle (default REFINE_LEVELS / TAUBIN_ITERS). */
  displayRefine?: Record<string, readonly [number, number]>;
};

const HEADER_BYTES = 4 + 12 + 20;

function readMagic(buffer: ArrayBuffer): string {
  const b = new Uint8Array(buffer, 0, 4);
  return String.fromCharCode(b[0], b[1], b[2], b[3]);
}

export function parseBodyPartsMuscles(buffer: ArrayBuffer, meta: MusclesMeta): MusclesData {
  const view = new DataView(buffer);
  const magic = readMagic(buffer);
  if (magic !== "MUS1") throw new Error(`bad muscles magic: ${magic} (use decodeBodyPartsMuscles for MUS2)`);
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

/** Decode a MUS1 (raw floats) or MUS2 (meshoptimizer + 16-bit unorm) pack. */
export async function decodeBodyPartsMuscles(buffer: ArrayBuffer, meta: MusclesMeta): Promise<MusclesData> {
  const magic = readMagic(buffer);
  if (magic === "MUS1") return parseBodyPartsMuscles(buffer, meta);
  if (magic !== "MUS2") throw new Error(`bad muscles magic: ${magic}`);
  await MeshoptDecoder.ready;
  const view = new DataView(buffer);
  const n = view.getUint32(4, true);
  const ni = view.getUint32(8, true);
  const nm = view.getUint32(12, true);
  const stature = view.getFloat32(16, true);
  const posMode = view.getUint8(20);
  const idxMode = view.getUint8(21);
  const bits = view.getUint8(22);
  const ymin = view.getFloat32(24, true);
  const ymax = view.getFloat32(28, true);
  const posEncLen = view.getUint32(32, true);
  const idxEncLen = view.getUint32(36, true);
  const minx = view.getFloat32(40, true);
  const miny = view.getFloat32(44, true);
  const minz = view.getFloat32(48, true);
  const maxx = view.getFloat32(52, true);
  const maxyH = view.getFloat32(56, true);
  const maxz = view.getFloat32(60, true);
  if (posMode !== 1 || idxMode !== 1 || bits !== 16) {
    throw new Error(`unsupported MUS2 modes pos=${posMode} idx=${idxMode} bits=${bits}`);
  }
  if (meta.catalog.length !== nm) throw new Error(`catalog ${meta.catalog.length} != header ${nm}`);
  const bytes = new Uint8Array(buffer);
  const posEnc = bytes.subarray(64, 64 + posEncLen);
  const idxEnc = bytes.subarray(64 + posEncLen, 64 + posEncLen + idxEncLen);
  const qBack = new Uint8Array(n * 8);
  MeshoptDecoder.decodeVertexBuffer(qBack, n, 8, posEnc);
  const q16 = new Uint16Array(qBack.buffer, qBack.byteOffset, n * 4);
  const sx = maxx - minx || 1;
  const sy = maxyH - miny || 1;
  const sz = maxz - minz || 1;
  const positions = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    positions[i * 3] = (q16[i * 4] / 65535) * sx + minx;
    positions[i * 3 + 1] = (q16[i * 4 + 1] / 65535) * sy + miny;
    positions[i * 3 + 2] = (q16[i * 4 + 2] / 65535) * sz + minz;
  }
  const iBack = new Uint8Array(ni * 4);
  MeshoptDecoder.decodeIndexBuffer(iBack, ni, 4, idxEnc);
  const global = new Uint32Array(iBack.buffer, iBack.byteOffset, ni);
  const indices = new Uint16Array(ni);
  for (const muscle of meta.catalog) {
    for (let k = 0; k < muscle.indices; k++) {
      const v = global[muscle.i0 + k] - muscle.v0;
      if (v < 0 || v > 65534) throw new Error(`MUS2 local index out of range in ${muscle.id}`);
      indices[muscle.i0 + k] = v;
    }
  }
  return { positions, indices, stature, ymin: Math.min(ymin, miny), ymax: Math.max(ymax, maxyH), catalog: meta.catalog, meta };
}

let cached: Promise<MusclesData> | null = null;

export function loadBodyPartsMuscles(binUrl = BP3D_MUSCLES_URL, metaUrl = BP3D_MUSCLES_META_URL): Promise<MusclesData> {
  if (!cached) {
    cached = Promise.all([fetch(binUrl), fetch(metaUrl)]).then(async ([binRes, metaRes]) => {
      if (!binRes.ok) throw new Error(`muscles fetch ${binRes.status}`);
      if (!metaRes.ok) throw new Error(`muscles meta fetch ${metaRes.status}`);
      const t0 = performance.now();
      const buffer = await binRes.arrayBuffer();
      const fetched = performance.now();
      const meta = (await metaRes.json()) as MusclesMeta;
      const data = await decodeBodyPartsMuscles(buffer, meta);
      const done = performance.now();
      data.loadStats = {
        fetchMs: fetched - t0,
        decodeMs: done - fetched,
        bytes: buffer.byteLength,
        verts: data.positions.length / 3,
        tris: data.indices.length / 3,
        encoding: readMagic(buffer) === "MUS2" ? "MUS2" : "MUS1",
      };
      console.info(
        `[muscles] ${data.loadStats.encoding} ${(data.loadStats.bytes / 1e6).toFixed(2)} MB  ` +
          `fetch ${data.loadStats.fetchMs.toFixed(0)} ms  decode ${data.loadStats.decodeMs.toFixed(0)} ms  ` +
          `${data.loadStats.verts} verts  ${data.loadStats.tris} tris`,
      );
      return data;
    });
  }
  return cached;
}

/** Resting skeletal muscle: red-brown, not the old sage clay. */
const REST = 0x8c4a42;
const ACTIVE = 0xc46a4a;
const HIGHLIGHT = 0xe8c070;
/** Calcaneal tendon / aponeuroses: pale, slightly shiny collagen. */
const TENDON = 0xe8e0d4;
const TENDON_ACTIVE = 0xf2e6c8;

export function isTendonOrAponeurosis(catalogId: string, id = ""): boolean {
  const s = `${catalogId} ${id}`.toLowerCase();
  return s.includes("tendon") || s.includes("aponeuros") || s.includes("tendo");
}

/** Fascial sheets (official BP3D iliotibial tract): the linea alba's muted
 *  tone (0x9c766c, trunk commit 1723457) taken a step toward the muscle so
 *  it reads as fascia over muscle, not a pale strip. */
const FASCIA = 0x8f675e;
const FASCIA_ACTIVE = 0x9c766c;
export const FASCIA_OPACITY = 0.92;
export function isFascialSheet(catalogId: string, id = ""): boolean {
  return `${catalogId} ${id}`.includes("iliotibial");
}

function hash32(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Subtle per-muscle hue/lightness shift (±8°, ±3% L) so neighbouring bellies separate. */
export function muscleRestHex(catalogId: string, id: string): { rest: number; active: number } {
  if (isFascialSheet(catalogId, id)) return { rest: FASCIA, active: FASCIA_ACTIVE };
  if (isTendonOrAponeurosis(catalogId, id)) return { rest: TENDON, active: TENDON_ACTIVE };
  const u = hash32(id || catalogId);
  const dHue = ((u % 2101) / 2100 - 0.5) * (8 / 360);
  const dLit = (((u >> 11) % 1001) / 1000 - 0.5) * 0.06;
  const rest = new THREE.Color(REST);
  const hsl = { h: 0, s: 0, l: 0 };
  rest.getHSL(hsl);
  rest.setHSL((hsl.h + dHue + 1) % 1, hsl.s, Math.min(0.55, Math.max(0.18, hsl.l + dLit)));
  const active = new THREE.Color(ACTIVE);
  active.getHSL(hsl);
  active.setHSL((hsl.h + dHue + 1) % 1, hsl.s, Math.min(0.7, Math.max(0.25, hsl.l + dLit)));
  return { rest: rest.getHex(), active: active.getHex() };
}

export function createMuscleMaterial(catalogId = "", id = ""): THREE.MeshPhysicalMaterial {
  const tendon = isTendonOrAponeurosis(catalogId, id);
  const { rest, active } = muscleRestHex(catalogId, id);
  const superficial = isSuperficialDissection(id, undefined);
  // the iliotibial tract lies on vastus lateralis / TFL (3 mm official
  // gap): its own offset unit, so near-ties never flicker against them
  const fascia = isFascialSheet(catalogId, id);
  const unit = fascia ? 0 : 1 + (hash32(id) % 3);
  const mat = new THREE.MeshPhysicalMaterial({
    color: rest,
    roughness: tendon ? 0.35 : 0.5,
    metalness: 0,
    sheen: tendon ? 0.2 : 0.35,
    sheenColor: new THREE.Color(tendon ? 0xf4efe6 : 0xc07060),
    sheenRoughness: tendon ? 0.4 : 0.55,
    clearcoat: tendon ? 0.18 : 0.06,
    clearcoatRoughness: tendon ? 0.35 : 0.65,
    specularIntensity: 0.2,
    // Official 99% muscles are open sheets, not closed volumes. FrontSide
    // hides the far side of a curved sheet and reads as holes. DoubleSide
    // plus a slight polygonOffset lets overlapping sheets coexist.
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: superficial ? 1 : 2,
    polygonOffsetUnits: superficial ? unit : unit + 2,
    anisotropy: tendon ? 0.15 : 0.45,
    anisotropyRotation: 0,
  });
  if (fascia) {
    // matte, translucent fascia like the linea alba (roughness 0.7,
    // opacity 0.92 — at 0.8 the muscle showed through as speckle, no clearcoat); rim faded to muscle via vertex colours
    mat.roughness = 0.7; mat.sheen = 0.12; mat.sheenColor.setHex(0xb49a90); mat.sheenRoughness = 0.7;
    mat.clearcoat = 0; mat.specularIntensity = 0.1; mat.anisotropy = 0;
    mat.transparent = true; mat.opacity = FASCIA_OPACITY; mat.depthWrite = true;
    mat.vertexColors = true;
  }
  mat.userData.restHex = rest;
  mat.userData.activeHex = active;
  return mat;
}

export function createMuscleHighlightMaterial(): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({
    color: HIGHLIGHT,
    emissive: 0x6a4a10,
    emissiveIntensity: 0.45,
    roughness: 0.38,
    metalness: 0,
    sheen: 0.3,
    sheenColor: new THREE.Color(0xf0d78a),
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: 0,
    polygonOffsetUnits: 0,
  });
}

/**
 * computeTangents divides by the UV area of each triangle; where the
 * planar fiber UVs collapse (thin tendons, the hand intrinsics seen
 * end-on) it leaves NaN tangents, which shade as pure black pixels under
 * anisotropy (arms review, c06/c07 hand close-ups). Replace each
 * non-finite or zero tangent by the fiber axis projected onto the
 * vertex tangent plane (or any perpendicular), w = 1.
 */
export function sanitizeFiberTangents(geo: THREE.BufferGeometry, axis: THREE.Vector3): number {
  const t = geo.getAttribute("tangent") as THREE.BufferAttribute | undefined;
  const nrm = geo.getAttribute("normal") as THREE.BufferAttribute | undefined;
  if (!t || !nrm) return 0;
  let fixed = 0;
  const n = new THREE.Vector3(), v = new THREE.Vector3();
  for (let i = 0; i < t.count; i++) {
    const x = t.getX(i), y = t.getY(i), z = t.getZ(i), w = t.getW(i);
    const len = Math.hypot(x, y, z);
    if (Number.isFinite(len) && len > 1e-6 && Number.isFinite(w) && w !== 0) continue;
    n.set(nrm.getX(i), nrm.getY(i), nrm.getZ(i));
    if (!(n.lengthSq() > 1e-12)) n.set(0, 0, 1);
    n.normalize();
    v.copy(axis).addScaledVector(n, -axis.dot(n));
    if (v.lengthSq() < 1e-8) {
      if (Math.abs(n.x) < 0.9) v.set(1, 0, 0);
      else v.set(0, 1, 0);
      v.addScaledVector(n, -v.dot(n));
    }
    v.normalize();
    t.setXYZW(i, v.x, v.y, v.z, 1);
    fixed++;
  }
  if (fixed) t.needsUpdate = true;
  return fixed;
}

/** Project UVs along the muscle long axis (PCA) so anisotropy runs origin→insertion. */
export function setFiberAttributes(geo: THREE.BufferGeometry) {
  const pos = geo.getAttribute("position") as THREE.BufferAttribute;
  const n = pos.count;
  if (n < 3) return;
  const c = new THREE.Vector3();
  for (let i = 0; i < n; i++) c.x += pos.getX(i), c.y += pos.getY(i), c.z += pos.getZ(i);
  c.multiplyScalar(1 / n);
  const cov = [0, 0, 0, 0, 0, 0]; // xx xy xz yy yz zz
  for (let i = 0; i < n; i++) {
    const x = pos.getX(i) - c.x, y = pos.getY(i) - c.y, z = pos.getZ(i) - c.z;
    cov[0] += x * x; cov[1] += x * y; cov[2] += x * z;
    cov[3] += y * y; cov[4] += y * z; cov[5] += z * z;
  }
  let ax = 1, ay = 0, az = 0;
  if (cov[3] > cov[0] && cov[3] > cov[5]) { ax = 0; ay = 1; }
  else if (cov[5] > cov[0]) { ax = 0; az = 1; }
  for (let k = 0; k < 8; k++) {
    const nx = cov[0] * ax + cov[1] * ay + cov[2] * az;
    const ny = cov[1] * ax + cov[3] * ay + cov[4] * az;
    const nz = cov[2] * ax + cov[4] * ay + cov[5] * az;
    const inv = 1 / (Math.hypot(nx, ny, nz) || 1);
    ax = nx * inv; ay = ny * inv; az = nz * inv;
  }
  // second axis: pick a stable perpendicular
  const bx = Math.abs(ay) < 0.9 ? ay * 0 - 1 * az : 0;
  const by = Math.abs(ay) < 0.9 ? az * 0 - 0 * ax : az * 0 - 1 * ax;
  const bz = Math.abs(ay) < 0.9 ? 0 * ax - 0 * ay : 1 * ax - 0 * ay;
  // redo perpendicular properly
  const ref = Math.abs(ay) < 0.85 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
  const a = new THREE.Vector3(ax, ay, az);
  const b = new THREE.Vector3().crossVectors(a, ref).normalize();
  const uv = new Float32Array(n * 2);
  let umin = Infinity, umax = -Infinity, vmin = Infinity, vmax = -Infinity;
  const uArr = new Float32Array(n), vArr = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const px = pos.getX(i) - c.x, py = pos.getY(i) - c.y, pz = pos.getZ(i) - c.z;
    const u = px * a.x + py * a.y + pz * a.z;
    const v = px * b.x + py * b.y + pz * b.z;
    uArr[i] = u; vArr[i] = v;
    if (u < umin) umin = u; if (u > umax) umax = u;
    if (v < vmin) vmin = v; if (v > vmax) vmax = v;
  }
  const us = umax - umin > 1e-8 ? 1 / (umax - umin) : 1;
  const vs = vmax - vmin > 1e-8 ? 1 / (vmax - vmin) : 1;
  for (let i = 0; i < n; i++) {
    uv[i * 2] = (uArr[i] - umin) * us;
    uv[i * 2 + 1] = (vArr[i] - vmin) * vs;
  }
  geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  try {
    geo.computeTangents();
  } catch {
    // Degenerate sheets may not yield tangents; anisotropy then no-ops.
  }
  sanitizeFiberTangents(geo, a);
  void bx; void by; void bz;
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
  const materials = new Map<string, THREE.MeshPhysicalMaterial>();

  for (const name of SKIN_BONES) joints[name].updateMatrixWorld(true);

  for (const muscle of data.catalog) {
    const joint = joints[muscle.joint];
    if (!joint) continue;
    inv.copy(joint.matrixWorld).invert();
    const idx = new Uint16Array(data.indices.buffer, data.indices.byteOffset + muscle.i0 * 2, muscle.indices);
    const hold = data.displayHold?.[muscle.id];
    // display-only refinement (same surface, finer): world space, then joint space
    const src = hold
      ? refineMuscleSurface(data.positions.subarray(muscle.v0 * 3, (muscle.v0 + muscle.verts) * 3), idx, hold, ...(data.displayRefine?.[muscle.id] ?? []))
      : null;
    const nv = src ? src.positions.length / 3 : muscle.verts;
    const pos = new Float32Array(nv * 3);
    for (let i = 0; i < nv; i++) {
      if (src) v.set(src.positions[i * 3]!, src.positions[i * 3 + 1]!, src.positions[i * 3 + 2]!);
      else {
        const s = (muscle.v0 + i) * 3;
        v.set(data.positions[s], data.positions[s + 1], data.positions[s + 2]);
      }
      v.applyMatrix4(inv);
      pos[i * 3] = v.x;
      pos[i * 3 + 1] = v.y;
      pos[i * 3 + 2] = v.z;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setIndex(new THREE.BufferAttribute(src ? src.indices : idx.slice(), 1));
    geo.computeVertexNormals();
    if (isFascialSheet(muscle.catalogId, muscle.id)) {
      const { colors } = fasciaEdgeColors(pos, geo.index!.array, FASCIA, REST);
      geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    }
    setFiberAttributes(geo);
    geo.computeBoundingBox();
    geo.computeBoundingSphere();
    let mat = materials.get(muscle.id);
    if (!mat) {
      mat = createMuscleMaterial(muscle.catalogId, muscle.id);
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

/** Tint unselected muscles by Perry on-window activation. Selected stays on the highlight material. */
export function tintMusclesByActivation(meshes: THREE.Mesh[], leftPhase: number | null, selectedId: string | null) {
  for (const mesh of meshes) {
    const muscle = mesh.userData.muscle as MuscleCatalogEntry | undefined;
    if (!muscle) continue;
    const selected = selectedId !== null && muscle.id === selectedId;
    mesh.material = selected ? mesh.userData.highlight : mesh.userData.baseMaterial;
    if (selected) continue;
    const mat = mesh.userData.baseMaterial as THREE.MeshPhysicalMaterial;
    const a = leftPhase === null ? 0 : perryActivation(muscle.catalogId, muscle.side, leftPhase);
    const restHex = (mat.userData.restHex as number | undefined) ?? (isTendonOrAponeurosis(muscle.catalogId, muscle.id) ? TENDON : REST);
    const activeHex = (mat.userData.activeHex as number | undefined) ?? (isTendonOrAponeurosis(muscle.catalogId, muscle.id) ? TENDON_ACTIVE : ACTIVE);
    mat.color.setHex(restHex).lerp(new THREE.Color(activeHex), a);
    mat.emissive.setHex(a > 0.15 ? 0x3a2a08 : 0x000000);
    mat.emissiveIntensity = a * 0.35;
  }
}
