/**
 * MakeHuman CC0 head proxies (hair ponytail01, eyebrow001, eyelashes01,
 * low-poly eyes, brownlight iris), fitted to the shipped MANN-K skin by
 * scripts/build-mh-head-proxies.py with MakeHuman's own .mhclo binding.
 * Skinned to the body skeleton so they follow the head and neck.
 * Source and license: LICENSES/MAKEHUMAN-ASSETS.md (CC0 1.0).
 */
import * as THREE from "three";

export const HEAD_PROXIES_URL = "/skin/head/head-proxies.json";

export type HeadProxyId = "hair" | "eyebrows" | "eyelashes" | "eyes";

export type HeadProxyRecord = {
  id: HeadProxyId;
  asset: string;
  texture: string;
  /** Downsampled official texture as a data URI (WebP). */
  textureData?: string;
  verts: number;
  tris: number;
  bbox: { min: number[]; max: number[] };
  position: string;
  uv: string;
  skinIndex: string;
  skinWeight: string;
  index: string;
};

export type HeadProxiesFile = {
  source: string;
  license: string;
  proxies: HeadProxyRecord[];
};

export type HeadProxyData = {
  id: HeadProxyId;
  texture: string;
  textureUrl: string | null;
  position: Float32Array;
  uv: Float32Array;
  skinIndex: Uint8Array;
  skinWeight: Float32Array;
  index: Uint16Array;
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

export function parseHeadProxies(file: HeadProxiesFile): HeadProxyData[] {
  if (file.license !== "CC0-1.0") throw new Error(`head proxies: unexpected license ${file.license}`);
  return file.proxies.map((p) => ({
    id: p.id,
    texture: p.texture,
    textureUrl: p.textureData ?? null,
    position: new Float32Array(b64(p.position)),
    uv: new Float32Array(b64(p.uv)),
    skinIndex: new Uint8Array(b64(p.skinIndex)),
    skinWeight: new Float32Array(b64(p.skinWeight)),
    index: new Uint16Array(b64(p.index)),
  }));
}

export async function loadHeadProxies(url = HEAD_PROXIES_URL): Promise<HeadProxyData[]> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`head proxies fetch ${res.status}`);
  return parseHeadProxies((await res.json()) as HeadProxiesFile);
}

/** Hair alpha: MakeHuman draws ponytail01 with alphaToCoverage. The
 *  post-processed render target here has no MSAA, so coverage is done in
 *  two passes on the same geometry: an opaque core (alpha ≥ HAIR_CORE_ALPHA,
 *  depth-written) and a blended fringe (HAIR_FRINGE_ALPHA ≤ alpha, no depth
 *  write, drawn after the skin overlay). The official alpha map's soft
 *  strand ends at the hairline then fade instead of a cut helmet edge. */
export const HAIR_CORE_ALPHA = 0.55;
export const HAIR_FRINGE_ALPHA = 0.03;
/** Polygon offset of both hair passes; matches the skin texture overlay. */
export const HAIR_POLYGON_OFFSET = -1;

/** Eyes: the official sclera is near-white; under the ACES studio light it
 *  glowed (shot int-body-face). A diffuse multiplier and a rougher, dimmer
 *  specular keep the whites below the face skin's brightness. */
export const EYE_TINT = 0xd8d2cc;
/** Cornea glint: clear coat strength and roughness on the eyeball. */
export const EYE_CLEARCOAT = 0.5;
export const EYE_CLEARCOAT_ROUGHNESS = 0.2;

/** Display materials per proxy. Hair colour is the official MakeHuman
 *  diffuse texture; only alpha handling and roughness are set here. */
export function materialFor(id: HeadProxyId, map: THREE.Texture): THREE.MeshStandardMaterial {
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const common = { map, metalness: 0 };
  switch (id) {
    case "hair":
      // Same polygon offset as the whole-body skin texture pass (−1/−1): its
      // slope term grows with distance and at grazing angles (the crown seen
      // from the front) pushed the skin through the hair in blotches; equal
      // offsets keep the hair's 1.5 mm lead at any distance.
      return new THREE.MeshStandardMaterial({ ...common, roughness: 0.62, alphaTest: HAIR_CORE_ALPHA, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: HAIR_POLYGON_OFFSET, polygonOffsetUnits: HAIR_POLYGON_OFFSET });
    case "eyebrows":
    case "eyelashes":
      return new THREE.MeshStandardMaterial({
        ...common,
        roughness: 0.8,
        transparent: true,
        alphaTest: 0.08,
        depthWrite: false,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      });
    case "eyes":
      // The cornea is the eyeball's own outer surface here (MH's low-poly
      // eye proxy has no separate cornea mesh): a clear coat on it gives the
      // wet glint from the key light that the matte eyes lacked.
      return new THREE.MeshPhysicalMaterial({ ...common, color: EYE_TINT, roughness: 0.34, envMapIntensity: 0.45, clearcoat: EYE_CLEARCOAT, clearcoatRoughness: EYE_CLEARCOAT_ROUGHNESS });
  }
}

/** Blended second pass of the hair (see HAIR_CORE_ALPHA). */
export function hairFringeMaterial(core: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial {
  const m = core.clone();
  m.alphaTest = HAIR_FRINGE_ALPHA;
  m.transparent = true;
  m.depthWrite = false;
  return m;
}

export type HeadProxyHandle = {
  meshes: THREE.SkinnedMesh[];
  setVisible: (on: boolean) => void;
  dispose: () => void;
};

export function attachHeadProxies(
  body: THREE.SkinnedMesh,
  data: HeadProxyData[],
  baseUrl = "/skin/head/",
): HeadProxyHandle {
  const loader = new THREE.TextureLoader();
  const meshes: THREE.SkinnedMesh[] = [];
  const disposables: { dispose(): void }[] = [];
  for (const p of data) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(p.position, 3));
    geo.setAttribute("uv", new THREE.BufferAttribute(p.uv, 2));
    const si = new Uint16Array(p.skinIndex.length);
    si.set(p.skinIndex);
    geo.setAttribute("skinIndex", new THREE.BufferAttribute(si, 4));
    geo.setAttribute("skinWeight", new THREE.BufferAttribute(p.skinWeight, 4));
    geo.setIndex(new THREE.BufferAttribute(p.index, 1));
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    const map = loader.load(p.textureUrl ?? baseUrl + p.texture);
    const mat = materialFor(p.id, map);
    const mesh = new THREE.SkinnedMesh(geo, mat);
    mesh.name = `mh-${p.id}`;
    mesh.userData.headProxy = p.id;
    mesh.frustumCulled = false;
    mesh.castShadow = p.id === "hair";
    mesh.receiveShadow = true;
    // After the textured head coat (HEAD_COAT_RENDER_ORDER 3.5), before the hair fringe.
    mesh.renderOrder = p.id === "eyebrows" || p.id === "eyelashes" ? 3.6 : 0;
    mesh.normalizeSkinWeights();
    mesh.bind(body.skeleton, body.bindMatrix);
    body.parent?.add(mesh);
    mesh.visible = false;
    meshes.push(mesh);
    disposables.push(geo, mat, map);
    if (p.id === "hair") {
      const fm = hairFringeMaterial(mat);
      const fringe = new THREE.SkinnedMesh(geo, fm);
      fringe.name = "mh-hair-fringe";
      fringe.userData.headProxy = "hair-fringe";
      fringe.frustumCulled = false;
      fringe.castShadow = false;
      fringe.receiveShadow = true;
      fringe.renderOrder = 4;
      fringe.bind(body.skeleton, body.bindMatrix);
      body.parent?.add(fringe);
      fringe.visible = false;
      meshes.push(fringe);
      disposables.push(fm);
    }
  }
  return {
    meshes,
    setVisible: (on) => {
      for (const m of meshes) m.visible = on;
    },
    dispose: () => {
      for (const m of meshes) m.parent?.remove(m);
      for (const d of disposables) d.dispose();
    },
  };
}
