/**
 * MakeHuman CC0 skin texture on the shipped MANN-K skin, as a display
 * overlay (no new surface: same vertices, skeleton and bind as the skin).
 *
 * The shipped skin keeps one vertex per hm08 body vertex, without UV
 * seams, so it cannot carry the hm08 UV layout. public/skin/mh-skin-texture.json
 * (scripts/build-mh-skin-texture.py) lists the hm08 body faces split by
 * (vertex, uv): `vmap` → skin vertex, `uv`, `index`. The overlay copies
 * position / normal / colour / skin weights through vmap, draws the
 * official young_lightskinned_female diffuse (with MakeHuman's painted
 * lip and cheek tint and the scalp stubble shadow under the hair line),
 * scaled by `tone_ref_linear` so its neck matches the plain skin colour,
 * and fades to transparent just outside the chosen region.
 *
 * Whole body: pass `mask = null` (opaque, no fade, `tone: "body"`): the map is
 * then scaled by the texture's own mean colour below the neck, so the body
 * keeps the plain skin material's mean colour and the face and body are one
 * texture with no seam. `detail` (0…1) mixes the texture's local variation
 * back toward that mean (1 = the official texture as painted).
 * Source and license: LICENSES/MAKEHUMAN-ASSETS.md (CC0 1.0).
 */
import * as THREE from "three";

export const MH_SKIN_TEXTURE_URL = "/skin/mh-skin-texture.json";

export type SkinTextureFile = {
  license: string;
  source: string;
  texture_px: number;
  tone_ref_linear: [number, number, number];
  tone_ref_body_linear?: [number, number, number];
  verts: number;
  tris: number;
  textureData: string;
  vmap: string;
  uv: string;
  index: string;
};

export type SkinTextureData = {
  vmap: Uint16Array;
  uv: Float32Array;
  index: Uint16Array;
  textureUrl: string;
  toneRef: [number, number, number];
  /** Mean below the neck (whole-body overlay); falls back to toneRef. */
  toneRefBody: [number, number, number];
};

function b64(s: string): ArrayBuffer {
  if (typeof atob === "function") {
    const bin = atob(s);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out.buffer;
  }
  const buf = (globalThis as unknown as { Buffer: { from(s: string, e: string): Uint8Array } }).Buffer.from(s, "base64");
  return new Uint8Array(buf).buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
}

export function parseSkinTexture(file: SkinTextureFile): SkinTextureData {
  if (file.license !== "CC0-1.0") throw new Error(`skin texture: unexpected license ${file.license}`);
  return {
    vmap: new Uint16Array(b64(file.vmap)),
    uv: new Float32Array(b64(file.uv)),
    index: new Uint16Array(b64(file.index)),
    textureUrl: file.textureData,
    toneRef: file.tone_ref_linear,
    toneRefBody: file.tone_ref_body_linear ?? file.tone_ref_linear,
  };
}

export async function loadSkinTexture(url = MH_SKIN_TEXTURE_URL): Promise<SkinTextureData> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`skin texture fetch ${res.status}`);
  return parseSkinTexture((await res.json()) as SkinTextureFile);
}

/** Map colour that makes `texture × color` equal `base` where the texture
 *  equals its neck reference (all linear). */
export function toneMatchedColor(base: THREE.Color, toneRef: [number, number, number]): THREE.Color {
  return new THREE.Color(base.r / toneRef[0], base.g / toneRef[1], base.b / toneRef[2]);
}

/**
 * Soft edge outside a region: every skin vertex in `mask` is opaque (1);
 * vertices up to `fadeM` (rest frame) beyond it are drawn too, fading by
 * 1 − smoothstep(distance / fadeM); the outermost drawn ring is 0. So the
 * fade lies over whatever is around the region (the body skin, or the fat
 * coat in the skin + fat view) instead of eating into it, and the faces'
 * stair-stepped outline never shows.
 */
export function overlayFadeOutside(
  skinPositions: ArrayLike<number>,
  skinIndex: ArrayLike<number>,
  mask: Uint8Array,
  fadeM: number,
): { draw: Uint8Array; fade: Float32Array } {
  const n = skinPositions.length / 3;
  const inner: number[] = [];
  for (let t = 0; t < skinIndex.length; t += 3) {
    const a = skinIndex[t], b = skinIndex[t + 1], c = skinIndex[t + 2];
    const k = mask[a] + mask[b] + mask[c];
    if (k === 0 || k === 3) continue;
    for (const v of [a, b, c]) if (mask[v]) inner.push(v);
  }
  const ring = [...new Set(inner)].map((v) => [skinPositions[v * 3], skinPositions[v * 3 + 1], skinPositions[v * 3 + 2]]);
  const draw = new Uint8Array(n);
  const fade = new Float32Array(n);
  for (let v = 0; v < n; v++) {
    if (mask[v]) { draw[v] = 1; fade[v] = 1; continue; }
    const x = skinPositions[v * 3], y = skinPositions[v * 3 + 1], z = skinPositions[v * 3 + 2];
    let d = Infinity;
    for (const p of ring) {
      const dd = (x - p[0]) ** 2 + (y - p[1]) ** 2 + (z - p[2]) ** 2;
      if (dd < d) d = dd;
    }
    d = Math.sqrt(d);
    if (d > fadeM) continue;
    draw[v] = 1;
    const u = d / fadeM;
    fade[v] = 1 - u * u * (3 - 2 * u);
  }
  // Outermost drawn ring: vertices sharing a triangle with an undrawn one.
  for (let t = 0; t < skinIndex.length; t += 3) {
    const a = skinIndex[t], b = skinIndex[t + 1], c = skinIndex[t + 2];
    const k = draw[a] + draw[b] + draw[c];
    if (k === 0 || k === 3) continue;
    for (const v of [a, b, c]) if (draw[v] && !mask[v]) fade[v] = 0;
  }
  return { draw, fade };
}

/** Overlay triangles whose three skin vertices are in the mask. */
export function overlayIndex(data: SkinTextureData, mask: Uint8Array | null): Uint16Array {
  if (!mask) return data.index;
  const out: number[] = [];
  for (let t = 0; t < data.index.length; t += 3) {
    const a = data.index[t], b = data.index[t + 1], c = data.index[t + 2];
    if (mask[data.vmap[a]] && mask[data.vmap[b]] && mask[data.vmap[c]]) out.push(a, b, c);
  }
  return Uint16Array.from(out);
}

/** Share of the texture's local variation kept (1 = as painted). The full
 *  painted blotching read as mottled next to the plain trunk (int3-body-h34). */
export const SKIN_TEXTURE_DETAIL = 0.7;
/** Detail kept on the face and head (beauty pass): the texture's own painted
 *  colour on the lips, cheeks and nose was washed out to a pale, flat
 *  mannequin face at 0.7. Body stays at SKIN_TEXTURE_DETAIL. */
export const SKIN_FACE_DETAIL = 0.95;
/** Body below the neck on the whole-body overlay (int-trunk): at 0.7 the
 *  official diffuse's painted blotches and dark, stubble-like speckles on
 *  the back, lower back and posterior thighs read as patchy skin. The map
 *  is the official one; only its local variation is kept at 45 %. The
 *  face still eases to SKIN_FACE_DETAIL over SKIN_FACE_DETAIL_Y. */
export const SKIN_BODY_TEXTURE_DETAIL = 0.45;
/** Rest-height band (m) over which the detail goes from body to face: the
 *  neck, from above the jugular notch to below the mandible, so the change
 *  is spread over ~7 cm with no tone seam. */
export const SKIN_FACE_DETAIL_Y: readonly [number, number] = [1.39, 1.46];

/** Detail in the eyelid / periorbital zone: at the face's 0.95 the painted
 *  lid rims read pink and irritated, so they go back to about the body's. */
export const SKIN_LID_DETAIL = 0.72;
/** Eye centres (rest, m): the MH low-poly eye proxy's left / right halves. */
export const SKIN_LID_EYES: readonly (readonly [number, number, number])[] = [[0.0285, 1.5217, 0.1159], [-0.0285, 1.5217, 0.1159]];
/** Lid zone: an ellipse on the face (half-axes x, y in m); full inside
 *  SKIN_LID_FALLOFF[0] of it, none beyond SKIN_LID_FALLOFF[1] (smoothstep). */
export const SKIN_LID_AXES: readonly [number, number] = [0.022, 0.015];
export const SKIN_LID_FALLOFF: readonly [number, number] = [0.7, 1.4];

/** Eyelid-zone weight (0…1) of a rest-frame skin point. */
export function skinLidWeight(x: number, y: number, z: number): number {
  if (z < 0.08) return 0;
  let best = Infinity;
  for (const e of SKIN_LID_EYES) best = Math.min(best, Math.hypot((x - e[0]) / SKIN_LID_AXES[0], (y - e[1]) / SKIN_LID_AXES[1]));
  const t = Math.min(1, Math.max(0, (best - SKIN_LID_FALLOFF[0]) / (SKIN_LID_FALLOFF[1] - SKIN_LID_FALLOFF[0])));
  return 1 - t * t * (3 - 2 * t);
}

/** Per-channel factor that re-normalizes the face zone of a body-toned
 *  overlay by the neck mean (tone_ref_linear) instead of the body mean;
 *  1 for an overlay already toned by the neck mean. */
export function faceToneRatio(data: Pick<SkinTextureData, "toneRef" | "toneRefBody">, tone: "neck" | "body"): [number, number, number] {
  if (tone !== "body") return [1, 1, 1];
  return [0, 1, 2].map((c) => data.toneRefBody[c] / data.toneRef[c]) as [number, number, number];
}

/** Face weight (0…1) of a rest-frame skin height. */
export function skinFaceWeight(y: number): number {
  const t = Math.min(1, Math.max(0, (y - SKIN_FACE_DETAIL_Y[0]) / (SKIN_FACE_DETAIL_Y[1] - SKIN_FACE_DETAIL_Y[0])));
  return t * t * (3 - 2 * t);
}

export type SkinTextureOverlay = {
  mesh: THREE.SkinnedMesh;
  material: THREE.MeshPhysicalMaterial;
  texture: THREE.Texture;
  triangles: number;
  /** Re-copy positions/normals from the skin (after a shape change). */
  sync: () => void;
  /** Per-skin-vertex tint weight (0…1) toward `color` (linear). */
  setShade: (perSkinVertex: Float32Array, color?: THREE.Color) => void;
  dispose: () => void;
};

export function createSkinTextureOverlay(
  body: THREE.SkinnedMesh,
  data: SkinTextureData,
  base: THREE.MeshPhysicalMaterial | THREE.MeshStandardMaterial,
  opts: { mask?: Uint8Array | null; fadeM?: number; name?: string; tone?: "neck" | "body"; detail?: number; faceDetail?: number } = {},
): SkinTextureOverlay {
  const src = body.geometry;
  const mask = opts.mask ?? null;
  const n = data.vmap.length;
  const geo = new THREE.BufferGeometry();
  const gather = (name: string, size: number, ctor: Float32ArrayConstructor | Uint16ArrayConstructor) => {
    const a = src.getAttribute(name) as THREE.BufferAttribute | undefined;
    if (!a) return;
    const out = new ctor(n * size);
    for (let i = 0; i < n; i++) for (let k = 0; k < size; k++) out[i * size + k] = a.array[data.vmap[i] * size + k];
    geo.setAttribute(name, new THREE.BufferAttribute(out, size));
  };
  gather("position", 3, Float32Array);
  gather("normal", 3, Float32Array);
  gather("color", 3, Float32Array);
  gather("skinIndex", 4, Uint16Array);
  gather("skinWeight", 4, Float32Array);
  geo.setAttribute("uv", new THREE.BufferAttribute(data.uv, 2));
  const pos = src.getAttribute("position") as THREE.BufferAttribute;
  const edge = mask
    ? overlayFadeOutside(pos.array as ArrayLike<number>, src.getIndex()!.array as ArrayLike<number>, mask, opts.fadeM ?? 0.03)
    : null;
  const fade = new Float32Array(n).fill(1);
  if (edge) for (let i = 0; i < n; i++) fade[i] = edge.fade[data.vmap[i]];
  geo.setAttribute("aSkinFade", new THREE.BufferAttribute(fade, 1));
  geo.setAttribute("aSkinShade", new THREE.BufferAttribute(new Float32Array(n), 1));
  const face = new Float32Array(n);
  for (let i = 0; i < n; i++) face[i] = skinFaceWeight(pos.array[data.vmap[i] * 3 + 1] as number);
  geo.setAttribute("aSkinFace", new THREE.BufferAttribute(face, 1));
  const lid = new Float32Array(n);
  for (let i = 0; i < n; i++) { const v = data.vmap[i] * 3; lid[i] = skinLidWeight(pos.array[v] as number, pos.array[v + 1] as number, pos.array[v + 2] as number); }
  geo.setAttribute("aSkinLid", new THREE.BufferAttribute(lid, 1));
  const shadeColor = { value: new THREE.Color(0x3b2a20) };
  const index = overlayIndex(data, edge ? edge.draw : null);
  geo.setIndex(new THREE.BufferAttribute(index, 1));
  geo.boundingSphere = src.boundingSphere;
  geo.boundingBox = src.boundingBox;

  const texture = new THREE.TextureLoader().load(data.textureUrl);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  const material = new THREE.MeshPhysicalMaterial().copy(base as THREE.MeshPhysicalMaterial);
  material.map = texture;
  const tone = opts.tone ?? (mask ? "neck" : "body");
  material.color = toneMatchedColor(base.color, tone === "body" ? data.toneRefBody : data.toneRef);
  const detail = { value: opts.detail ?? (mask ? SKIN_TEXTURE_DETAIL : SKIN_BODY_TEXTURE_DETAIL) };
  const faceDetail = { value: opts.faceDetail ?? SKIN_FACE_DETAIL };
  const lidDetail = { value: SKIN_LID_DETAIL };
  // Face zone tone: the body overlay is normalized by the mean below the
  // neck, but the painted face/neck is lighter and less red than that mean,
  // so the face came out paler and cooler than the trunk. In the face zone
  // it is normalized by its own neck mean instead (same base colour on
  // average, its own painted variation kept).
  const faceTone = { value: new THREE.Vector3(...faceToneRatio(data, tone)) };
  const baseColor = { value: base.color.clone() };
  // Whole body: an opaque second draw over the skin; region: soft-edged.
  material.transparent = Boolean(mask);
  material.opacity = 1;
  material.depthWrite = true;
  material.polygonOffset = true;
  material.polygonOffsetFactor = -1;
  // Same vertices as the skin, so its depth is equal: a minimal offset wins,
  // and hair a millimetre over the scalp is never overdrawn.
  material.polygonOffsetUnits = -1;
  const baseCompile = base.onBeforeCompile;
  const baseKey = base.customProgramCacheKey?.bind(base);
  material.onBeforeCompile = (shader, renderer) => {
    // Keep the base skin's own shading patch (trunk: wrap light + SSS tint).
    baseCompile?.call(base, shader, renderer);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float aSkinFade;\nattribute float aSkinShade;\nattribute float aSkinFace;\nattribute float aSkinLid;\nvarying float vSkinFade;\nvarying float vSkinShade;\nvarying float vSkinFace;\nvarying float vSkinLid;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvSkinFade = aSkinFade;\nvSkinShade = aSkinShade;\nvSkinFace = aSkinFace;\nvSkinLid = aSkinLid;");
    shader.uniforms.uSkinShadeColor = shadeColor;
    shader.uniforms.uSkinDetail = detail;
    shader.uniforms.uSkinFaceDetail = faceDetail;
    shader.uniforms.uSkinFaceTone = faceTone;
    shader.uniforms.uSkinLidDetail = lidDetail;
    shader.uniforms.uSkinBase = baseColor;
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying float vSkinFade;\nvarying float vSkinShade;\nvarying float vSkinFace;\nvarying float vSkinLid;\nuniform float uSkinLidDetail;\nuniform vec3 uSkinShadeColor;\nuniform float uSkinDetail;\nuniform float uSkinFaceDetail;\nuniform vec3 uSkinFaceTone;\nuniform vec3 uSkinBase;")
      .replace("#include <map_fragment>", "#include <map_fragment>\ndiffuseColor.rgb *= mix(vec3(1.0), uSkinFaceTone, vSkinFace);\ndiffuseColor.rgb = mix(uSkinBase, diffuseColor.rgb, mix(mix(uSkinDetail, uSkinFaceDetail, vSkinFace), uSkinLidDetail, vSkinLid));")
      .replace("#include <alphamap_fragment>", "#include <alphamap_fragment>\ndiffuseColor.a *= vSkinFade;\ndiffuseColor.rgb = mix(diffuseColor.rgb, uSkinShadeColor, vSkinShade);");
  };
  material.customProgramCacheKey = () => `mh-skin-texture-overlay|${baseKey ? baseKey() : ""}`;
  const mesh = new THREE.SkinnedMesh(geo, material);
  mesh.name = opts.name ?? "mh-skin-texture";
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  mesh.renderOrder = 1;
  mesh.bind(body.skeleton, body.bindMatrix);
  body.parent?.add(mesh);
  mesh.visible = false;
  const sync = () => {
    for (const name of ["position", "normal"]) {
      const a = src.getAttribute(name) as THREE.BufferAttribute;
      const b = geo.getAttribute(name) as THREE.BufferAttribute;
      for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) (b.array as Float32Array)[i * 3 + k] = a.array[data.vmap[i] * 3 + k];
      b.needsUpdate = true;
    }
  };
  return {
    mesh,
    material,
    texture,
    triangles: index.length / 3,
    sync,
    setShade: (w, color) => {
      const a = geo.getAttribute("aSkinShade") as THREE.BufferAttribute;
      for (let i = 0; i < n; i++) (a.array as Float32Array)[i] = w[data.vmap[i]] ?? 0;
      a.needsUpdate = true;
      if (color) shadeColor.value.copy(color);
    },
    dispose: () => {
      mesh.parent?.remove(mesh);
      geo.dispose();
      material.dispose();
      texture.dispose();
    },
  };
}
