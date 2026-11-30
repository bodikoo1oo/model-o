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

/** Display materials per proxy. Hair colour is the official MakeHuman
 *  diffuse texture; only alpha handling and roughness are set here. */
function materialFor(id: HeadProxyId, map: THREE.Texture): THREE.MeshStandardMaterial {
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const common = { map, metalness: 0 };
  switch (id) {
    case "hair":
      return new THREE.MeshStandardMaterial({ ...common, roughness: 0.62, alphaTest: 0.42, side: THREE.DoubleSide });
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
      return new THREE.MeshStandardMaterial({ ...common, roughness: 0.18 });
  }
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
    mesh.renderOrder = p.id === "eyebrows" || p.id === "eyelashes" ? 3 : 0;
    mesh.normalizeSkinWeights();
    mesh.bind(body.skeleton, body.bindMatrix);
    body.parent?.add(mesh);
    mesh.visible = false;
    meshes.push(mesh);
    disposables.push(geo, mat, map);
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
