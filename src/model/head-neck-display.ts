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
import { createSkinTextureOverlay, type SkinTextureData } from "./mh-skin-texture.ts";
import { STERNUM_OCCLUDER_FMA } from "./depth-occluders.ts";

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

/** The textured head/neck skin overlay (MakeHuman CC0 diffuse) shows on
 *  every opaque head: the plain skin view and the coat view. */
export function headSkinOverlayVisible(l: HeadLayers): boolean {
  return headProxiesVisible(l);
}

/** The whole-body MakeHuman skin texture (mask = null) is the opaque skin:
 *  shown whenever the trunk's look draws the skin opaque. */
export function bodySkinTextureVisible(skinLook: string): boolean {
  return skinLook === "opaque";
}

/** The head/neck coat overlay: only where the whole-body texture is not
 *  already drawn (the coat view, or before the body texture is loaded). */
export function headCoatOverlayVisible(l: HeadLayers, bodyTextured: boolean): boolean {
  return headSkinOverlayVisible(l) && !(bodyTextured && !l.internals);
}

/** The textured coat is blended after the trunk's fat ghost (renderOrder 2)
 *  and skin ghost (3): drawn before them, its fade band wrote depth over a
 *  not-yet-drawn fat, so the fat vanished under the whole drawn area and its
 *  triangle outline read as a jagged star at the root of the neck
 *  (int3-def-hfront). Eyebrows / lashes (3.6) and the hair fringe (4) stay on top. */
export const HEAD_COAT_RENDER_ORDER = 3.5;

/** Fade band of the overlay edge (m): soft instead of the stair-stepped
 *  face outline at the neck / shoulders (shot int-def-h34). */
export const COAT_FADE_M = 0.05;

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

/** Hide the bone-coloured cranium behind any opaque head skin (the coat
 *  view and the plain skin view) unless the bone layer is on. The head-
 *  follow seated vault sits up to a few mm proud of the forehead skin and
 *  printed through it (shot r3-body-face); the trunk's view look hides
 *  every bone there too (hideBonesUnderOpaqueSkin). */
export function headCraniumHiddenByCoat(l: HeadLayers, joint: string | undefined | null): boolean {
  return headProxiesVisible(l) && joint === "head" && !l.bones;
}

/** Deep muscle tone of the backdrop (int-head: the grey skull read through
 *  the gaps of the face muscles as a bare skull). Same tone and emissive
 *  floor as the legs' femur interior (leg-occluder.ts: the muscle rest colour
 *  0x8c4a42 darkened), so the gaps read as depth inside the head, not bone. */
export const HEAD_BACKDROP_COLOR = 0x6b2b23;
export const HEAD_BACKDROP_EMISSIVE = 0x3a1712;

export function createHeadBackdropMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: HEAD_BACKDROP_COLOR,
    emissive: HEAD_BACKDROP_EMISSIVE,
    roughness: 0.95,
    metalness: 0,
    side: THREE.DoubleSide,
    // Behind the face / neck muscle sheets that lie on the bone.
    polygonOffset: true,
    polygonOffsetFactor: 3,
    polygonOffsetUnits: 6,
  });
}

const STERNUM = new Set<string>(STERNUM_OCCLUDER_FMA);
/** The sternum occluder (depth-only, depth-occluders.ts) left a black hole
 *  at the throat / upper sternum in muscle views wherever no muscle covers
 *  it (int muscle-front, shoulder-front-muscle). Drawn in the same deep
 *  muscle tone as the femur interior instead: still the official bone
 *  surface, no new tissue. */
export function isSternumInteriorFma(fma: string | undefined | null): boolean {
  return Boolean(fma && STERNUM.has(fma));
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

/**
 * Hairline shade (display only, documented in LICENSES/MAKEHUMAN-ASSETS.md):
 * MakeHuman ships no separate CC0 scalp texture, and the stubble painted in
 * the skin texture sits under the ponytail cap. Skin vertices within
 * HAIR_COVER_M of a hair vertex (above HAIR_SHADE_MIN_Y) count as covered;
 * uncovered skin is tinted toward the hair-root colour by
 * HAIR_SHADE_MAX × (1 − smoothstep(0, HAIR_SHADE_BAND_M, distance to the
 * nearest covered vertex)), so the forehead, temples and nape grade into
 * the hair instead of meeting it at a cut edge.
 */
export const HAIR_COVER_M = 0.01;
export const HAIR_SHADE_BAND_M = 0.022;
export const HAIR_SHADE_MAX = 0.42;
export const HAIR_SHADE_MIN_Y = 1.46;

export function hairlineShade(skinPositions: ArrayLike<number>, hairPositions: ArrayLike<number>): Float32Array {
  const n = skinPositions.length / 3;
  const shade = new Float32Array(n);
  const hair: number[] = [];
  for (let i = 0; i < hairPositions.length; i += 3) {
    if (hairPositions[i + 1] >= HAIR_SHADE_MIN_Y - 0.02) hair.push(hairPositions[i], hairPositions[i + 1], hairPositions[i + 2]);
  }
  const covered: number[] = [];
  const head: number[] = [];
  for (let v = 0; v < n; v++) {
    const x = skinPositions[v * 3], y = skinPositions[v * 3 + 1], z = skinPositions[v * 3 + 2];
    if (y < HAIR_SHADE_MIN_Y) continue;
    head.push(v);
    let d = Infinity;
    for (let k = 0; k < hair.length && d > HAIR_COVER_M; k += 3) d = Math.min(d, Math.hypot(x - hair[k], y - hair[k + 1], z - hair[k + 2]));
    if (d <= HAIR_COVER_M) covered.push(v);
  }
  const cov = new Set(covered);
  for (const v of covered) shade[v] = HAIR_SHADE_MAX;
  for (const v of head) {
    if (cov.has(v)) continue;
    const x = skinPositions[v * 3], y = skinPositions[v * 3 + 1], z = skinPositions[v * 3 + 2];
    let d = Infinity;
    for (const c of covered) d = Math.min(d, Math.hypot(x - skinPositions[c * 3], y - skinPositions[c * 3 + 1], z - skinPositions[c * 3 + 2]));
    const u = Math.min(1, d / HAIR_SHADE_BAND_M);
    shade[v] = HAIR_SHADE_MAX * (1 - u * u * (3 - 2 * u));
  }
  return shade;
}

/** Hair-root tint: the official ponytail01 diffuse's darkest third, as linear RGB. */
export const HAIR_ROOT_SRGB = 0x3b2a20;

export type HeadCoatHandle = {
  mesh: THREE.SkinnedMesh;
  material: THREE.MeshPhysicalMaterial;
  triangles: number;
  axis: { x: number; z: number };
  /** Tint skin under / along the hair (textured coat only). */
  setShade?: (perSkinVertex: Float32Array, color?: THREE.Color) => void;
  /** Re-copy positions/normals from the body skin after a shape change. */
  sync?: () => void;
  /** True for a mesh (rest-frame bbox centre) that lies under the coat. */
  covers: (mesh: THREE.Mesh) => boolean;
  dispose: () => void;
};

/** Second draw of the head/neck faces of the body skin (same skinned
 *  vertices, skeleton and bind). With the MakeHuman skin texture it is the
 *  textured overlay (mh-skin-texture.ts) whose edge fades out over
 *  COAT_FADE_M; without it, an opaque clone sharing the skin attributes. */
export function createHeadCoat(
  body: THREE.SkinnedMesh,
  skinMat: THREE.MeshPhysicalMaterial,
  texture?: SkinTextureData | null,
): HeadCoatHandle {
  const src = body.geometry;
  const pos = src.getAttribute("position") as THREE.BufferAttribute;
  const axis = neckAxis(pos.array as ArrayLike<number>);
  const mask = headCoatMask(pos.array as ArrayLike<number>);
  if (texture) {
    const ov = createSkinTextureOverlay(body, texture, skinMat, { mask, fadeM: COAT_FADE_M, name: "head-coat" });
    ov.mesh.renderOrder = HEAD_COAT_RENDER_ORDER;
    return {
      mesh: ov.mesh,
      material: ov.material,
      triangles: ov.triangles,
      setShade: ov.setShade,
      sync: ov.sync,
      axis,
      covers: (m) => meshUnderCoat(m, axis, body.skeleton),
      dispose: ov.dispose,
    };
  }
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

/** Apply the hairline shade once both the textured coat and the hair exist. */
export function shadeCoatHairline(coat: Pick<HeadCoatHandle, "setShade"> | null, body: THREE.SkinnedMesh | null, hair: THREE.Mesh | null | undefined): boolean {
  if (!coat?.setShade || !body || !hair) return false;
  const skin = (body.geometry.getAttribute("position") as THREE.BufferAttribute).array as ArrayLike<number>;
  const hp = (hair.geometry.getAttribute("position") as THREE.BufferAttribute).array as ArrayLike<number>;
  coat.setShade(hairlineShade(skin, hp), new THREE.Color(HAIR_ROOT_SRGB));
  return true;
}
