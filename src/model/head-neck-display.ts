/**
 * Head & neck display layer (rendering only, no new tissue).
 *
 * 1. Head coat: in views where the fat layer is the body's outer coat
 *    (skin + fat on), the official MakeHuman skin over the head and neck
 *    is drawn opaque. Neither HRA v1.10 nor BodyParts3D has a facial or
 *    scalp fat mesh, so without this the ghost skin (opacity 0.28) shows
 *    bare face muscles and the bone-coloured cranium (shots 355, 340).
 *    The coat is a second draw of the same skinned vertices (same
 *    skeleton, same bind), not a new surface.
 * 2. Head backdrop: in muscle views (no bone / fat layer) the official BodyParts3D skull,
 *    mandible, hyoid and cervical vertebrae are drawn in a muted neutral
 *    instead of depth-only black. The scalp has no galea in either source,
 *    so a black vault made the temporalis read as two horns and the
 *    forehead / neck gaps read as holes (shot 357). Showing the real bone
 *    behind the muscles is the classic écorché presentation.
 */
import * as THREE from "three";

export type HeadLayers = {
  skin: boolean;
  fat: boolean;
  muscles: boolean;
  bones: boolean;
  organs?: boolean;
  internals: boolean;
};

/** Opaque head coat only when the skin is a ghost over a fat coat. */
export function headCoatActive(l: HeadLayers): boolean {
  return l.skin && l.fat && l.internals;
}

/** MakeHuman hair, brows, lashes and eyes show whenever the head skin is
 *  opaque: the plain skin view, or the coat view. Hidden in the
 *  see-through skin + muscle / bone view so they do not float. */
export function headProxiesVisible(l: HeadLayers): boolean {
  return l.skin && (!l.internals || headCoatActive(l));
}

/** BP3D joints whose bones form the muscle-view backdrop. */
const BACKDROP_JOINTS = new Set(["head", "neck"]);

/** Muted neutral backdrop for the official head/neck bones in muscle
 *  views without the bone or fat layer: muscle-only, and the see-through
 *  skin + muscle view (where the bright ivory vault read as a bald skull). */
export function headBackdropActive(
  l: Pick<HeadLayers, "skin" | "fat" | "muscles" | "bones">,
  joint: string | undefined | null,
): boolean {
  if (!joint || !BACKDROP_JOINTS.has(joint)) return false;
  return l.muscles && !l.bones && !l.fat;
}

/** Hide the bone-coloured cranium behind an opaque coat (it is fully
 *  inside the skin there and only showed through the ghost). */
export function headCraniumHiddenByCoat(l: HeadLayers, joint: string | undefined | null): boolean {
  return headCoatActive(l) && joint === "head" && !l.bones;
}

export const HEAD_BACKDROP_COLOR = 0x6f655c;

export function createHeadBackdropMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: HEAD_BACKDROP_COLOR,
    roughness: 0.85,
    metalness: 0,
    side: THREE.DoubleSide,
  });
}

/* ---------------------------------------------------------------- coat */

/** Neck base: ANSUR II female cervicale height is not used here; the
 *  coat boundary is a display seam chosen on the shipped skin at the
 *  jugular-notch level of the seated BP3D sternohyoid origin (y ≈ 1.31 m,
 *  shot probe) plus a small margin, so the seam sits where the neck
 *  meets the trunk. */
export const COAT_NECK_BASE_Y = 1.335;
/** Above this, every skin vertex is head (below the mandible line). */
export const COAT_HEAD_Y = 1.44;
/** Max lateral distance from the neck axis for neck vertices (m). The
 *  ANSUR II female neck girth 329.8 mm gives a 52.5 mm circle radius;
 *  0.075 m leaves the trapezius slope and shoulders to the trunk. The
 *  front is open so the submandibular skin under the chin is included. */
export const COAT_NECK_HALF_WIDTH = 0.075;
/** Max depth behind the neck axis for neck vertices (m). */
export const COAT_NECK_BACK = 0.085;

/** Neck axis (x, z): centroid of skin vertices in a mid-neck band. */
export function neckAxis(positions: ArrayLike<number>): { x: number; z: number } {
  const n = positions.length / 3;
  let cx = 0;
  let cz = 0;
  let c = 0;
  for (let i = 0; i < n; i++) {
    const y = positions[i * 3 + 1];
    if (y > 1.38 && y < 1.4 && Math.abs(positions[i * 3]) < 0.09) {
      cx += positions[i * 3];
      cz += positions[i * 3 + 2];
      c++;
    }
  }
  return { x: c ? cx / c : 0, z: c ? cz / c : 0 };
}

/** True when a rest-frame point is in the head/neck coat region. */
export function inHeadCoatRegion(x: number, y: number, z: number, axis: { x: number; z: number }): boolean {
  if (y >= COAT_HEAD_Y) return true;
  return y >= COAT_NECK_BASE_Y && Math.abs(x - axis.x) <= COAT_NECK_HALF_WIDTH && z >= axis.z - COAT_NECK_BACK;
}

/** Per-vertex head/neck membership on rest positions (0/1). */
export function headCoatMask(positions: ArrayLike<number>): Uint8Array {
  const n = positions.length / 3;
  const axis = neckAxis(positions);
  const mask = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (inHeadCoatRegion(positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2], axis)) mask[i] = 1;
  }
  return mask;
}

/** Triangles whose three vertices are all in the mask. */
export function headCoatIndex(indices: ArrayLike<number>, mask: Uint8Array): Uint32Array {
  const out: number[] = [];
  for (let t = 0; t < indices.length; t += 3) {
    const a = indices[t];
    const b = indices[t + 1];
    const c = indices[t + 2];
    if (mask[a] && mask[b] && mask[c]) out.push(a, b, c);
  }
  return Uint32Array.from(out);
}

export type HeadCoatHandle = {
  mesh: THREE.SkinnedMesh;
  material: THREE.MeshPhysicalMaterial;
  triangles: number;
  axis: { x: number; z: number };
  /** True for a mesh (rest-frame bbox centre) that lies under the coat. */
  covers: (mesh: THREE.Mesh) => boolean;
  dispose: () => void;
};

/** Second, opaque draw of the head/neck faces of the body skin. Shares
 *  the body's vertex attributes, skeleton and bind matrix. */
export function createHeadCoat(body: THREE.SkinnedMesh, skinMat: THREE.MeshPhysicalMaterial): HeadCoatHandle {
  const src = body.geometry;
  const pos = src.getAttribute("position") as THREE.BufferAttribute;
  const axis = neckAxis(pos.array as ArrayLike<number>);
  const mask = headCoatMask(pos.array as ArrayLike<number>);
  const index = headCoatIndex(src.getIndex()!.array as ArrayLike<number>, mask);
  const geo = new THREE.BufferGeometry();
  for (const name of Object.keys(src.attributes)) geo.setAttribute(name, src.getAttribute(name));
  geo.setIndex(new THREE.BufferAttribute(index, 1));
  geo.boundingSphere = src.boundingSphere;
  geo.boundingBox = src.boundingBox;
  const material = skinMat.clone();
  material.transparent = false;
  material.opacity = 1;
  material.depthWrite = true;
  const mesh = new THREE.SkinnedMesh(geo, material);
  mesh.name = "head-coat";
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  mesh.bind(body.skeleton, body.bindMatrix);
  body.parent?.add(mesh);
  mesh.visible = false;
  return {
    mesh,
    material,
    triangles: index.length / 3,
    axis,
    covers: (m) => meshUnderCoat(m, axis, body.skeleton),
    dispose: () => {
      mesh.parent?.remove(mesh);
      geo.setIndex(null);
      material.dispose();
    },
  };
}

/** Head/neck muscles and laryngeal cartilage sit under the opaque coat.
 *  Where the display seating leaves a sheet a few mm proud of the skin
 *  (cheek, temple, SCM, shot a1-sf-hfront) it would print red through
 *  an otherwise natural face, so in coat views they are not drawn. They
 *  stay selectable and visible in every see-through view. */
export function meshUnderCoat(
  mesh: THREE.Mesh,
  axis: { x: number; z: number },
  skeleton?: THREE.Skeleton,
): boolean {
  const cached = mesh.userData.underHeadCoat as boolean | undefined;
  if (cached !== undefined) return cached;
  const c = restCentre(mesh, skeleton);
  const under = inHeadCoatRegion(c.x, c.y, c.z, axis);
  mesh.userData.underHeadCoat = under;
  return under;
}

/** Bbox centre of a joint-attached mesh in the skin's rest (bind) frame.
 *  Meshes are parented under the skin joints; each skin bone is a child
 *  of its joint at identity, so the joint's rest matrix is the inverse
 *  of that bone's bind inverse. */
export function restCentre(mesh: THREE.Mesh, skeleton?: THREE.Skeleton): THREE.Vector3 {
  const geo = mesh.geometry;
  if (!geo.boundingBox) geo.computeBoundingBox();
  const c = geo.boundingBox!.getCenter(new THREE.Vector3());
  mesh.updateWorldMatrix(true, false);
  c.applyMatrix4(mesh.matrixWorld);
  if (!skeleton) return c;
  for (let o: THREE.Object3D | null = mesh.parent; o; o = o.parent) {
    const i = skeleton.bones.findIndex((b) => b.parent === o);
    if (i < 0) continue;
    o.updateWorldMatrix(true, false);
    const local = c.clone().applyMatrix4(o.matrixWorld.clone().invert());
    return local.applyMatrix4(skeleton.boneInverses[i].clone().invert());
  }
  return c;
}

/** Rest-frame per-vertex coat membership of a joint-attached mesh. */
export function restVertexCoatFlags(
  mesh: THREE.Mesh,
  axis: { x: number; z: number },
  skeleton?: THREE.Skeleton,
): Float32Array {
  const pos = mesh.geometry.getAttribute("position") as THREE.BufferAttribute;
  mesh.updateWorldMatrix(true, false);
  const toRest = mesh.matrixWorld.clone();
  if (skeleton) {
    for (let o: THREE.Object3D | null = mesh.parent; o; o = o.parent) {
      const i = skeleton.bones.findIndex((b) => b.parent === o);
      if (i < 0) continue;
      o.updateWorldMatrix(true, false);
      toRest.premultiply(o.matrixWorld.clone().invert()).premultiply(skeleton.boneInverses[i].clone().invert());
      break;
    }
  }
  const v = new THREE.Vector3();
  const flags = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).applyMatrix4(toRest);
    flags[i] = inHeadCoatRegion(v.x, v.y, v.z, axis) ? 1 : 0;
  }
  return flags;
}

/** Shared on/off uniform for the coat clip of partly-covered sheets. */
export const headCoatClipUniform = { value: 0 };

/** A sheet that is only partly under the coat (the trapezius rises to the
 *  occiput, shot a3-sf-hleft) is clipped per fragment in coat views
 *  instead of hidden, so its shoulder part still shows. Returns the
 *  number of covered vertices. */
export function prepareHeadCoatClip(
  mesh: THREE.Mesh,
  axis: { x: number; z: number },
  skeleton?: THREE.Skeleton,
): number {
  if (mesh.userData.headCoatClip !== undefined) return mesh.userData.headCoatClip as number;
  const flags = restVertexCoatFlags(mesh, axis, skeleton);
  let covered = 0;
  for (const f of flags) covered += f;
  mesh.userData.headCoatClip = covered;
  if (covered === 0 || covered === flags.length) return covered;
  mesh.geometry.setAttribute("aHeadCoat", new THREE.BufferAttribute(flags, 1));
  const mats = [mesh.userData.baseMaterial, mesh.userData.highlight, mesh.material].filter(Boolean) as THREE.Material[];
  for (const mat of new Set(mats)) patchCoatClip(mat);
  return covered;
}

function patchCoatClip(mat: THREE.Material) {
  if (mat.userData.headCoatClip) return;
  mat.userData.headCoatClip = true;
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    prev?.call(mat, shader, renderer);
    shader.uniforms.uHeadCoatClip = headCoatClipUniform;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float aHeadCoat;\nvarying float vHeadCoat;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvHeadCoat = aHeadCoat;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform float uHeadCoatClip;\nvarying float vHeadCoat;")
      .replace("#include <clipping_planes_fragment>", "#include <clipping_planes_fragment>\nif (uHeadCoatClip > 0.5 && vHeadCoat > 0.5) discard;");
  };
  const prevKey = mat.customProgramCacheKey.bind(mat);
  mat.customProgramCacheKey = () => prevKey() + "|headCoatClip";
  mat.needsUpdate = true;
}
