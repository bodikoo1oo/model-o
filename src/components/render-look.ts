/**
 * Global surface look: studio lighting, skin and fat materials, and the
 * single-surface fresnel ghost used when an outer layer sits over a
 * visible inner one (see src/model/view-look.ts for the rules).
 *
 * Rendering only — no geometry or tissue is created here.
 */
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { GHOST, GHOST_BARE, isFatInnerId, type SurfaceLook } from "../model/view-look.ts";

/** Light wrap for a soft, skin-like terminator (cheap SSS stand-in). */
export const SKIN_WRAP = 0.32;
const SKIN_SSS_TINT = new THREE.Color(0x7a3428);

export const DIRECT_IRR = "vec3 irradiance = dotNL * directLight.color;";
export const DIRECT_DIFFUSE = "reflectedLight.directDiffuse += irradiance * diffuseBRDF * ( 1.0 - F );";

function patchWrap(shader: THREE.WebGLProgramParametersWithUniforms, wrap: number, tint: THREE.Color) {
  shader.uniforms.uWrap = { value: wrap };
  shader.uniforms.uSssTint = { value: tint };
  const chunk = THREE.ShaderChunk.lights_physical_pars_fragment;
  if (!chunk.includes(DIRECT_IRR) || !chunk.includes(DIRECT_DIFFUSE)) return; // three changed: keep stock lighting
  const patched = chunk
    .replace(
      DIRECT_IRR,
      `${DIRECT_IRR}
	float wrapNL = saturate( ( dot( geometryNormal, directLight.direction ) + uWrap ) / ( 1.0 + uWrap ) );
	vec3 sssIrradiance = max( wrapNL - dotNL, 0.0 ) * directLight.color * uSssTint;`,
    )
    .replace(DIRECT_DIFFUSE, `${DIRECT_DIFFUSE}
	reflectedLight.directDiffuse += sssIrradiance * diffuseBRDF;`);
  shader.fragmentShader = shader.fragmentShader
    .replace("#include <lights_physical_pars_fragment>", `uniform float uWrap;\nuniform vec3 uSssTint;\n${patched}`);
}

/** Opaque skin: warm, soft, low specular, no clear coat (the old coat read as plastic). */
export function createSkinMaterial(): THREE.MeshPhysicalMaterial {
  const mat = new THREE.MeshPhysicalMaterial({
    color: 0xc7a08f,
    roughness: 0.62,
    metalness: 0,
    sheen: 0.35,
    sheenColor: new THREE.Color(0xf0b8a4),
    sheenRoughness: 0.6,
    specularIntensity: 0.32,
    specularColor: new THREE.Color(0xffe8de),
    vertexColors: true,
  });
  mat.onBeforeCompile = (shader) => patchWrap(shader, SKIN_WRAP, SKIN_SSS_TINT);
  mat.customProgramCacheKey = () => "mannk-skin-wrap";
  mat.userData.look = "skin";
  return mat;
}

/** Subcutaneous fat: pale yellow-cream adipose, matte, slight wrap. Same
 *  colour for the official HRA abdominal/breast fat and the derived SAT,
 *  so the layer reads as one tissue (the mixed shades read as patches). */
export const FAT_COLOR = 0xe4c890;
export function createFatMaterial(): THREE.MeshPhysicalMaterial {
  const mat = new THREE.MeshPhysicalMaterial({
    color: FAT_COLOR,
    roughness: 0.72,
    metalness: 0,
    sheen: 0.4,
    sheenColor: new THREE.Color(0xfff0d0),
    sheenRoughness: 0.7,
    specularIntensity: 0.22,
    side: THREE.FrontSide,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  mat.onBeforeCompile = (shader) => patchWrap(shader, 0.25, new THREE.Color(0xd8a060));
  mat.customProgramCacheKey = () => "mannk-fat-wrap";
  mat.userData.look = "fat";
  return mat;
}

/** Ghost = depth pre-pass (nearest surface only) + fresnel colour pass. */
export type GhostPair = [THREE.MeshBasicMaterial, THREE.MeshStandardMaterial];

export function createGhostPair(kind: keyof typeof GHOST): GhostPair {
  const g = GHOST[kind];
  const prepass = new THREE.MeshBasicMaterial({
    colorWrite: false,
    depthWrite: true,
    transparent: true,
    side: THREE.FrontSide,
  });
  const color = new THREE.MeshStandardMaterial({
    color: g.color,
    roughness: 0.6,
    metalness: 0,
    transparent: true,
    depthWrite: false,
    depthFunc: THREE.LessEqualDepth,
    side: THREE.FrontSide,
  });
  const bare = kind === "skin";
  color.userData.bareOn = { value: 0 };
  color.onBeforeCompile = (shader) => {
    shader.uniforms.uGhost = { value: new THREE.Vector3(g.min, g.max, g.power) };
    shader.uniforms.uGhostRim = { value: new THREE.Vector4(...new THREE.Color(g.rimColor).toArray(), g.lightMix) };
    shader.uniforms.uGhostBare = { value: new THREE.Vector4(GHOST_BARE.min, GHOST_BARE.max, GHOST_BARE.power, GHOST_BARE.lightMix) };
    shader.uniforms.uGhostBareColor = { value: new THREE.Color(GHOST_BARE.color) };
    shader.uniforms.uGhostBareOn = color.userData.bareOn;
    if (bare) {
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nattribute float aBare;\nvarying float vBare;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\n\tvBare = aBare;");
    }
    shader.fragmentShader = shader.fragmentShader
      .replace("void main() {", `uniform vec3 uGhost;\nuniform vec4 uGhostRim;\nuniform vec4 uGhostBare;\nuniform vec3 uGhostBareColor;\nuniform float uGhostBareOn;\n${bare ? "varying float vBare;\n" : ""}void main() {`)
      .replace(
        "#include <opaque_fragment>",
        `float ghostF = pow( 1.0 - min( 1.0, abs( dot( normalize( normal ), normalize( vViewPosition ) ) ) ), uGhost.z );
	diffuseColor.a = mix( uGhost.x, uGhost.y, ghostF );
	outgoingLight = mix( outgoingLight, uGhostRim.rgb, uGhostRim.w );
	${bare ? `float bareF = pow( 1.0 - min( 1.0, abs( dot( normalize( normal ), normalize( vViewPosition ) ) ) ), uGhostBare.z );
	float bareW = vBare * uGhostBareOn;
	diffuseColor.a = mix( diffuseColor.a, mix( uGhostBare.x, uGhostBare.y, bareF ), bareW );
	outgoingLight = mix( outgoingLight, uGhostBareColor, bareW * uGhostBare.w );` : ""}
	#include <opaque_fragment>`,
      );
  };
  color.customProgramCacheKey = () => `mannk-ghost-${kind}`;
  return [prepass, color];
}

/** Switch the faint bare-skin rim on (skin ghost over fat alone) or off. */
export function setGhostBare(ghost: GhostPair, on: boolean) {
  (ghost[1].userData.bareOn as { value: number }).value = on ? 1 : 0;
}

/** Mark which skin vertices have no subcutis under them (see GHOST_BARE). */
export function setBareSkin(geo: THREE.BufferGeometry, weights: Float32Array) {
  if (geo.getAttribute("position").count !== weights.length) return false;
  geo.setAttribute("aBare", new THREE.BufferAttribute(weights, 1));
  return true;
}

function ensureGhostGroups(geo: THREE.BufferGeometry) {
  if (geo.userData.ghostGroups) return;
  const count = geo.index ? geo.index.count : geo.getAttribute("position").count;
  // Skin ghost reads aBare; 0 (full ghost) until the SAT regions are known.
  if (!geo.getAttribute("aBare")) {
    geo.setAttribute("aBare", new THREE.BufferAttribute(new Float32Array(geo.getAttribute("position").count), 1));
  }
  geo.clearGroups();
  geo.addGroup(0, count, 0);
  geo.addGroup(0, count, 1);
  geo.userData.ghostGroups = true;
}

/**
 * Apply a surface look to a mesh each frame. `base` is the opaque
 * material; a highlighted (selected) mesh keeps its highlight.
 */
export function applySurfaceLook(
  mesh: THREE.Mesh,
  look: SurfaceLook,
  base: THREE.Material,
  ghost: GhostPair,
  renderOrder: number,
) {
  if (look === "hidden") return;
  const hi = mesh.userData.highlight as THREE.Material | undefined;
  if (hi && mesh.material === hi) return;
  if (look === "ghost") {
    ensureGhostGroups(mesh.geometry);
    if (mesh.material !== (ghost as unknown as THREE.Material)) mesh.material = ghost;
    mesh.renderOrder = renderOrder;
    mesh.castShadow = false;
    mesh.userData.ghosted = true;
  } else {
    mesh.userData.ghosted = false;
    if (mesh.material !== base) mesh.material = base;
    mesh.renderOrder = 0;
    mesh.castShadow = true;
  }
}

/**
 * Soft studio image-based light so physical materials have something to
 * reflect (with direct lights only the skin read as flat plastic).
 * Affects every material in the scene — bones, muscles and organs too.
 */
export function setupStudioLook(renderer: THREE.WebGLRenderer, scene: THREE.Scene): () => void {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  const env = pmrem.fromScene(room, 0.04).texture;
  scene.environment = env;
  scene.environmentIntensity = 0.28;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.0;
  room.dispose();
  return () => {
    env.dispose();
    pmrem.dispose();
  };
}

/** GTAO renders every visible mesh into its depth/normal buffer; a ghost
 *  shell there would cast its AO onto the organs and muscles under it.
 *  Hide ghosted meshes for that pass (same hook three uses for lines). */
export function excludeGhostsFromGtao(gtao: unknown, scene: THREE.Scene) {
  const pass = gtao as { _overrideVisibility?: () => void; _restoreVisibility?: () => void; _visibilityCache?: THREE.Object3D[] };
  const base = pass._overrideVisibility?.bind(pass);
  if (!base || !pass._visibilityCache) return;
  pass._overrideVisibility = () => {
    base();
    scene.traverse((obj) => {
      if (obj.visible && obj.userData.ghosted) {
        obj.visible = false;
        pass._visibilityCache!.push(obj);
      }
    });
  };
}

/** One opaque fat material for the official breast / abdominal fat and the
 *  derived SAT (the glands and ligaments inside keep their own colours). */
export function assignFatMaterial(meshes: THREE.Mesh[], fat: THREE.Material) {
  for (const mesh of meshes) {
    const id = (mesh.userData.organ as { id?: string } | undefined)?.id ?? "";
    if (isFatInnerId(id)) continue;
    mesh.userData.baseMaterial = fat;
    if (mesh.material !== mesh.userData.highlight) mesh.material = fat;
  }
}
