/**
 * Official BodyParts3D 4.0 trachea (FMA 7394 / FJ2541, CC BY 4.0) as the
 * muscle-view fill behind the infrahyoid straps. Packed by
 * scripts/build-bp3d-trachea.py with the same stature scale + bone-field
 * Kabsch as the viscera and cartilage; shape is the official mesh.
 * "BodyParts3D, © The Database Center for Life Science licensed under CC
 * Attribution 4.0 International".
 */
import * as THREE from "three";
import { CARTILAGE_COLOR } from "./bp3d-cartilage.ts";
import type { HeadLayers } from "./head-neck-display.ts";

export const NECK_AIRWAY_URL = "/organs/neck-airway.json";

export type NeckAirwayFile = {
  license: string;
  attribution: string;
  id: string;
  uk: string;
  latin: string;
  english: string;
  fma: string;
  joint: string;
  verts: number;
  tris: number;
  centroid: number[];
  bbox: { min: number[]; max: number[] };
  position: string;
  index: string;
};

export type NeckAirwayData = { meta: NeckAirwayFile; positions: Float32Array; indices: Uint16Array };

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

export function parseNeckAirway(file: NeckAirwayFile): NeckAirwayData {
  if (file.license !== "CC-BY-4.0") throw new Error(`neck airway: unexpected license ${file.license}`);
  return { meta: file, positions: new Float32Array(b64(file.position)), indices: new Uint16Array(b64(file.index)) };
}

export async function loadNeckAirway(url = NECK_AIRWAY_URL): Promise<NeckAirwayData> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`neck airway fetch ${res.status}`);
  return parseNeckAirway((await res.json()) as NeckAirwayFile);
}

/** Muscle-only views: no organs layer (that has the HRA trachea) and no
 *  skin. The displayed BP3D larynx and lower cervical column sit in front
 *  of the MakeHuman throat surface (C7 body front z 0.086 m vs skin 0.068 m,
 *  probe b1), so a trachea seated on the cricoid would show through a
 *  ghost skin; it is not drawn there until the spine AP seat is fixed. */
export function neckAirwayVisible(l: HeadLayers, coat: boolean): boolean {
  return l.muscles && !l.organs && !l.skin && !coat;
}

export type NeckAirwaySeat = {
  /** Rigid translation applied to the official mesh (m). */
  delta: [number, number, number];
  /** Extra posterior shift from the skin cap (m, ≤ 0). */
  capDz: number;
  /** Worst vertex depth vs the local skin front after the seat (m, < 0 = inside). */
  worstFrontM: number;
};

/** Numerical clearance behind the skin front, the same 2 mm slack the
 *  laryngeal cartilage cap uses (laryngeal.meta.json); not a published
 *  skin-to-trachea depth. */
export const AIRWAY_SKIN_SLACK_M = 0.002;

/** Skin front (max z) near x at height y. The MakeHuman neck is coarse
 *  (~10 mm rows), so the Y window widens until skin vertices are found. */
export function skinFrontAt(skin: ArrayLike<number>, y: number, x: number): number {
  for (const half of [0.006, 0.012, 0.024]) {
    let best = -Infinity;
    for (let i = 0; i < skin.length; i += 3) {
      if (Math.abs(skin[i + 1] - y) <= half && Math.abs(skin[i] - x) <= 0.02 && skin[i + 2] > best) best = skin[i + 2];
    }
    if (best > -Infinity) return best;
  }
  return Infinity;
}

/**
 * Seat the official trachea under the displayed cricoid. Anatomically the
 * trachea begins at the lower border of the cricoid (cricotracheal
 * ligament), so the mesh is translated rigidly to put its top-ring centroid
 * on the displayed cricoid's bottom-ring centroid (both 3 mm rings). The
 * official tilt and calibre are unchanged. If any vertex is then in front
 * of the local skin front minus AIRWAY_SKIN_SLACK_M, one more rigid
 * posterior shift is applied.
 */
export function seatNeckAirway(
  positions: Float32Array,
  cricoid: ArrayLike<number> | null,
  skin: ArrayLike<number> | null,
): { positions: Float32Array; seat: NeckAirwaySeat } {
  const out = positions.slice();
  const ring = (arr: ArrayLike<number>, top: boolean) => {
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 1; i < arr.length; i += 3) {
      lo = Math.min(lo, arr[i]);
      hi = Math.max(hi, arr[i]);
    }
    const c = [0, 0, 0];
    let n = 0;
    for (let i = 0; i < arr.length; i += 3) {
      const y = arr[i + 1];
      if (top ? y >= hi - 0.003 : y <= lo + 0.003) {
        c[0] += arr[i];
        c[1] += arr[i + 1];
        c[2] += arr[i + 2];
        n++;
      }
    }
    return c.map((v) => v / Math.max(n, 1)) as [number, number, number];
  };
  const delta: [number, number, number] = [0, 0, 0];
  if (cricoid && cricoid.length >= 9) {
    const cb = ring(cricoid, false);
    const tt = ring(positions, true);
    delta[0] = cb[0] - tt[0];
    delta[1] = cb[1] - tt[1];
    delta[2] = cb[2] - tt[2];
  }
  for (let i = 0; i < out.length; i += 3) {
    out[i] += delta[0];
    out[i + 1] += delta[1];
    out[i + 2] += delta[2];
  }
  let capDz = 0;
  let worst = -Infinity;
  if (skin) {
    const front = new Map<number, number>();
    const frontOf = (y: number, x: number) => {
      const key = Math.round(y / 0.004);
      if (!front.has(key)) front.set(key, skinFrontAt(skin, key * 0.004, x));
      return front.get(key)!;
    };
    for (let i = 0; i < out.length; i += 3) {
      const over = out[i + 2] - (frontOf(out[i + 1], out[i]) - AIRWAY_SKIN_SLACK_M);
      if (over > -capDz) capDz = -over;
    }
    for (let i = 2; i < out.length; i += 3) out[i] += capDz;
    for (let i = 0; i < out.length; i += 3) worst = Math.max(worst, out[i + 2] - frontOf(out[i + 1], out[i]));
  }
  return { positions: out, seat: { delta, capDz, worstFrontM: worst } };
}

export type NeckAirwayHandle = { mesh: THREE.Mesh; seat: NeckAirwaySeat | null; dispose: () => void };

/** Attach under the neck joint; positions are rest-frame world metres. */
export function attachNeckAirway(
  joint: THREE.Object3D,
  data: NeckAirwayData,
  opts: { cricoid?: THREE.Mesh | null; skin?: ArrayLike<number> | null } = {},
): NeckAirwayHandle {
  let cricoidWorld: Float32Array | null = null;
  if (opts.cricoid) {
    const m = opts.cricoid;
    m.updateWorldMatrix(true, false);
    const p = m.geometry.getAttribute("position") as THREE.BufferAttribute;
    cricoidWorld = new Float32Array(p.count * 3);
    const w = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      w.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld);
      cricoidWorld[i * 3] = w.x;
      cricoidWorld[i * 3 + 1] = w.y;
      cricoidWorld[i * 3 + 2] = w.z;
    }
  }
  const seated = seatNeckAirway(data.positions, cricoidWorld, opts.skin ?? null);
  joint.updateWorldMatrix(true, false);
  const inv = joint.matrixWorld.clone().invert();
  const pos = seated.positions;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.length; i += 3) {
    v.set(pos[i], pos[i + 1], pos[i + 2]).applyMatrix4(inv);
    pos[i] = v.x;
    pos[i + 1] = v.y;
    pos[i + 2] = v.z;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setIndex(new THREE.BufferAttribute(data.indices, 1));
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ color: CARTILAGE_COLOR, roughness: 0.6, metalness: 0, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = data.meta.id;
  mesh.userData.organ = { id: data.meta.id, uk: data.meta.uk, latin: data.meta.latin, fma: data.meta.fma };
  mesh.visible = false;
  joint.add(mesh);
  mesh.userData.airwaySeat = seated.seat;
  return {
    mesh,
    seat: seated.seat,
    dispose: () => {
      joint.remove(mesh);
      geo.dispose();
      mat.dispose();
    },
  };
}
