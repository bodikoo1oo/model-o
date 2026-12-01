/**
 * Leg skin backing: an opaque, zero-thickness copy of the MakeHuman leg
 * skin, 0.3 mm inside it, drawn on the leg triangles where the derived
 * SAT layer is empty or ends (derived thickness 0 at one or more
 * corners: feet, ankles, the popliteal skin where muscle sits at the
 * 2 mm render clearance).
 *
 * Why: in the default view (skin + fat + cartilage) the skin is a 0.28
 * ghost and the derived SAT is what reads as skin. Where SAT is 0 the
 * ghost showed muscle as red patches (the triangle behind the knee) and
 * the whole foot as x-ray. This is not tissue — it has no thickness and
 * no volume; it only closes the skin surface for display. It belongs to
 * the "fat" layer, like the derived SAT, so turning fat off returns the
 * x-ray view. Local to the legs; the global skin material is untouched.
 */
import * as THREE from "three";
import type { MakeHumanSkinData } from "./mh-skin.ts";
import { SKIN_BONES, type SkinJoints } from "./body-skin.ts";

/** Just outside the derived SAT outer wall (0.6 mm, OUTER_INSET_M in
 *  derived-sat.ts), so on the seam triangles the backing covers the SAT
 *  rim walls instead of z-fighting with them. */
export const LEG_BACKING_INSET_M = 0.0003;
const LEG_JOINT_RE = /^(hip|knee|ankle|ball)(L|R)$/;

export type LegBackingMesh = {
  positions: Float32Array;
  normals: Float32Array;
  indices: Uint32Array;
  skinIndex: Uint16Array;
  skinWeight: Float32Array;
  triangles: number;
};

function primaryJointName(skin: MakeHumanSkinData, i: number): string {
  const b = i * 4;
  let best = 0, w = skin.skinWeight[b]!;
  for (let k = 1; k < 4; k++) if (skin.skinWeight[b + k]! > w) { w = skin.skinWeight[b + k]!; best = k; }
  return SKIN_BONES[skin.skinIndex[b + best]!] ?? "";
}

/** Leg triangles with zero derived-SAT thickness at one or more corners. */
export function buildLegSkinBacking(skin: MakeHumanSkinData, satThickness: Float32Array): LegBackingMesh {
  const n = skin.positions.length / 3;
  const leg = new Uint8Array(n);
  for (let i = 0; i < n; i++) leg[i] = LEG_JOINT_RE.test(primaryJointName(skin, i)) ? 1 : 0;
  const tris: number[] = [];
  const idx = skin.indices;
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t]!, b = idx[t + 1]!, c = idx[t + 2]!;
    if (!leg[a] || !leg[b] || !leg[c]) continue;
    // Every triangle with a zero-SAT corner: the seam row as well, whose
    // SAT rim walls otherwise read as dark scribbles through the ghost skin.
    if (satThickness[a]! > 0 && satThickness[b]! > 0 && satThickness[c]! > 0) continue;
    tris.push(a, b, c);
  }
  // Compact to used verts.
  const remap = new Int32Array(n).fill(-1);
  const used: number[] = [];
  for (const v of tris) if (remap[v]! < 0) { remap[v] = used.length; used.push(v); }
  const m = used.length;
  const positions = new Float32Array(m * 3), normals = new Float32Array(m * 3);
  const skinIndex = new Uint16Array(m * 4), skinWeight = new Float32Array(m * 4);
  for (let k = 0; k < m; k++) {
    const v = used[k]!;
    for (let a = 0; a < 3; a++) {
      const nv = skin.normals[v * 3 + a]!;
      positions[k * 3 + a] = skin.positions[v * 3 + a]! - nv * LEG_BACKING_INSET_M;
      normals[k * 3 + a] = nv;
    }
    for (let a = 0; a < 4; a++) {
      skinIndex[k * 4 + a] = skin.skinIndex[v * 4 + a]!;
      skinWeight[k * 4 + a] = skin.skinWeight[v * 4 + a]!;
    }
  }
  const indices = Uint32Array.from(tris, (v) => remap[v]!);
  return { positions, normals, indices, skinIndex, skinWeight, triangles: tris.length / 3 };
}

export function attachLegSkinBacking(
  scene: THREE.Scene,
  joints: SkinJoints,
  data: LegBackingMesh,
): { mesh: THREE.SkinnedMesh; dispose: () => void } {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(data.positions, 3));
  geo.setAttribute("normal", new THREE.BufferAttribute(data.normals, 3));
  geo.setAttribute("skinIndex", new THREE.BufferAttribute(data.skinIndex, 4));
  geo.setAttribute("skinWeight", new THREE.BufferAttribute(data.skinWeight, 4));
  geo.setIndex(new THREE.BufferAttribute(data.indices, 1));
  geo.computeBoundingSphere();
  const bones: THREE.Bone[] = [];
  for (const name of SKIN_BONES) {
    const bone = new THREE.Bone();
    bone.name = name;
    joints[name].add(bone);
    bones.push(bone);
  }
  // Same tint as the derived SAT shell, but opaque.
  const mat = new THREE.MeshPhysicalMaterial({
    color: 0xe6c07a,
    roughness: 0.6,
    metalness: 0,
    sheen: 0.4,
    sheenColor: new THREE.Color(0xf3e0c8),
    sheenRoughness: 0.7,
    side: THREE.FrontSide,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const mesh = new THREE.SkinnedMesh(geo, mat);
  mesh.name = "leg_skin_backing";
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  mesh.renderOrder = 1;
  mesh.userData.layer = "fat";
  mesh.userData.legSkinBacking = true;
  mesh.normalizeSkinWeights();
  scene.add(mesh);
  joints.pelvis.updateMatrixWorld(true);
  mesh.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton(bones));
  return {
    mesh,
    dispose: () => {
      scene.remove(mesh);
      geo.dispose();
      mat.dispose();
      for (const bone of bones) bone.parent?.remove(bone);
    },
  };
}

/** Calcaneal tendon sits under the soleus/gastrocnemius sheets it continues;
 *  push its depth bias back so the overlap does not z-fight into white slivers. */
export const LEG_TENDON_RE = /^calcaneal_tendon_[lr]$/;
export function biasLegTendons(meshes: readonly THREE.Mesh[]): number {
  let n = 0;
  for (const mesh of meshes) {
    const id = (mesh.userData.muscle as { id?: string } | undefined)?.id ?? "";
    if (!LEG_TENDON_RE.test(id)) continue;
    const mat = mesh.material as THREE.Material;
    mat.polygonOffset = true;
    mat.polygonOffsetFactor = 4;
    mat.polygonOffsetUnits = 8;
    mat.needsUpdate = true;
    n++;
  }
  return n;
}
