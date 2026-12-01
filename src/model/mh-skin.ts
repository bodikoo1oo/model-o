/**
 * MakeHuman hm08 female skin, fitted to ANSUR II means and skinned to
 * the existing 19-bone MANN-K graph. Asset: public/skin/female-ansur.bin
 * (CC0; see LICENSES/MAKEHUMAN-ASSETS.md).
 */
import * as THREE from "three";
import { SKIN_BONES, type BodySkinHandle, type SkinJoints } from "./body-skin.ts";

/** The MakeHuman mesh is baked to a hanging-arm rest (ANSUR II standing protocol).
 * Runtime shoulder_abd is 0 at bind; any residual 8° of clearance is in the vertices, not the joints. */
export const MH_APOSE_ABD_DEG = 0;

export const MH_SKIN_URL = "/skin/female-ansur.bin";

export type MakeHumanSkinData = {
  positions: Float32Array;
  normals: Float32Array;
  indices: Uint16Array;
  skinIndex: Uint8Array;
  skinWeight: Float32Array;
  bustIndex: Uint16Array;
  stature: number;
  ymin: number;
  ymax: number;
};

export function parseMakeHumanSkin(buffer: ArrayBuffer): MakeHumanSkinData {
  const view = new DataView(buffer);
  const magic = String.fromCharCode(view.getUint8(0), view.getUint8(1), view.getUint8(2), view.getUint8(3));
  if (magic !== "MHS1") throw new Error(`bad skin magic: ${magic}`);
  const n = view.getUint32(4, true);
  const ni = view.getUint32(8, true);
  const nb = view.getUint32(12, true);
  const stature = view.getFloat32(16, true);
  const ymin = view.getFloat32(20, true);
  const ymax = view.getFloat32(24, true);
  let off = 4 + 12 + 20; // magic + 3 u32 + 5 f32
  const f32 = (count: number) => {
    const slice = buffer.slice(off, off + count * 4);
    off += count * 4;
    return new Float32Array(slice);
  };
  const positions = f32(n * 3);
  const normals = f32(n * 3);
  const skinIndex = new Uint8Array(buffer.slice(off, off + n * 4));
  off += n * 4;
  const w16 = new Uint16Array(buffer.slice(off, off + n * 4 * 2));
  off += n * 4 * 2;
  const skinWeight = new Float32Array(n * 4);
  for (let i = 0; i < w16.length; i++) skinWeight[i] = w16[i] / 65535;
  const indices = new Uint16Array(buffer.slice(off, off + ni * 2));
  off += ni * 2;
  const bustIndex = new Uint16Array(buffer.slice(off, off + nb * 2));
  return { positions, normals, indices, skinIndex, skinWeight, bustIndex, stature, ymin, ymax };
}

let cached: Promise<MakeHumanSkinData> | null = null;

export function loadMakeHumanSkin(url = MH_SKIN_URL): Promise<MakeHumanSkinData> {
  if (!cached) {
    cached = fetch(url).then(async (res) => {
      if (!res.ok) throw new Error(`skin fetch ${res.status}`);
      return parseMakeHumanSkin(await res.arrayBuffer());
    });
  }
  return cached;
}

export function createMakeHumanSkin(
  scene: THREE.Scene,
  joints: SkinJoints,
  data: MakeHumanSkinData,
  material: THREE.Material,
): BodySkinHandle {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(data.positions.slice(), 3));
  geo.setAttribute("normal", new THREE.BufferAttribute(data.normals.slice(), 3));
  // The shared skin material enables vertexColors (used by the procedural
  // mesh). Without a color attribute the shader reads unbound data and the
  // surface breaks into dark and pale patches.
  const colors = new Float32Array(data.positions.length);
  colors.fill(1);
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  const skinIndex = new Uint16Array(data.skinIndex.length);
  skinIndex.set(data.skinIndex);
  geo.setAttribute("skinIndex", new THREE.BufferAttribute(skinIndex, 4));
  geo.setAttribute("skinWeight", new THREE.BufferAttribute(data.skinWeight.slice(), 4));
  geo.setIndex(new THREE.BufferAttribute(data.indices, 1));
  geo.computeBoundingBox();
  geo.computeBoundingSphere();

  const bones: THREE.Bone[] = [];
  for (const name of SKIN_BONES) {
    const bone = new THREE.Bone();
    bone.name = name;
    joints[name].add(bone);
    bones.push(bone);
  }

  const mesh = new THREE.SkinnedMesh(geo, material);
  mesh.name = "body-skin";
  mesh.userData.layer = "skin";
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  mesh.normalizeSkinWeights();
  const skeleton = new THREE.Skeleton(bones);
  scene.add(mesh);
  joints.pelvis.updateMatrixWorld(true);
  mesh.updateMatrixWorld(true);
  mesh.bind(skeleton);

  const restPos = data.positions.slice();
  const restNrm = data.normals.slice();
  const bust = data.bustIndex;
  let lastBreast = 1;
  const setBreastScale = (scale: number) => {
    if (Math.abs(scale - lastBreast) < 1e-4) return;
    lastBreast = scale;
    const pos = geo.getAttribute("position") as THREE.BufferAttribute;
    const nrm = geo.getAttribute("normal") as THREE.BufferAttribute;
    const k = (scale - 1) * 0.018;
    pos.array.set(restPos);
    for (let i = 0; i < bust.length; i++) {
      const vi = bust[i] * 3;
      pos.array[vi] = restPos[vi] + nrm.array[vi] * k;
      pos.array[vi + 1] = restPos[vi + 1] + nrm.array[vi + 1] * k;
      pos.array[vi + 2] = restPos[vi + 2] + nrm.array[vi + 2] * k;
    }
    pos.needsUpdate = true;
    void restNrm;
  };

  const dispose = () => {
    scene.remove(mesh);
    geo.dispose();
    for (const bone of bones) bone.parent?.remove(bone);
  };

  const syncFromData = (data: { positions: Float32Array; normals: Float32Array }) => {
    const pos = geo.getAttribute("position") as THREE.BufferAttribute;
    const nrm = geo.getAttribute("normal") as THREE.BufferAttribute;
    pos.array.set(data.positions);
    nrm.array.set(data.normals);
    restPos.set(data.positions);
    restNrm.set(data.normals);
    pos.needsUpdate = true;
    nrm.needsUpdate = true;
    geo.computeBoundingBox();
    geo.computeBoundingSphere();
  };
  return { mesh, setBreastScale, dispose, syncFromData };
}
