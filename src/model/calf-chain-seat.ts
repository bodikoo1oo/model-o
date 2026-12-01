/**
 * Calf chain seat (display-time sidecar, scripts/build-calf-chain-seat.py).
 *
 * The packer shortened the calf muscles about their centroids to Charles
 * 2019 lengths and translated each by its own skin fit, ignoring the
 * bones, so the gastrocnemius heads came off the posterior femoral
 * condyles and the calf read as separate strips. The sidecar re-seats the
 * official BodyParts3D 4.0 (CC BY 4.0) vertices of gastrocnemius
 * (medial/lateral), soleus, plantaris, popliteus and the calcaneal tendon
 * with the bones' own official→packed maps: the origin end rides on its
 * bone (femur, or tibia for soleus and the tendon), the insertion end on
 * the calcaneus where the official end sits on it (plantaris, calcaneal
 * tendon) and otherwise on the tibia, with a smoothstep taper along each
 * muscle between the two rigid, attachment-anchored transforms. Same
 * vertex set and order as the packed mesh; nothing is added. The leg pose
 * seat and the cited skin clearance run after this, as for every leg
 * muscle.
 */
import type { MusclesData } from "./bp3d-muscles.ts";

export const CALF_CHAIN_SEAT_URL = "/muscles/calf-chain-seat.json";

export type CalfChainMuscle = {
  verts: number;
  origin: string;
  insertion: string;
  official_end_to_bone_mm: [number, number];
  official_length_mm: number;
  end_span_mm: [number, number];
  min: [number, number, number];
  max: [number, number, number];
  positions_u16_b64: string;
};

export type CalfChainSeat = {
  source: string;
  method: string;
  bones: Record<string, { rows: number; rms_mm: number; singular_values: number[] }>;
  muscles: Record<string, CalfChainMuscle>;
};

let cached: Promise<CalfChainSeat> | null = null;
export function loadCalfChainSeat(url = CALF_CHAIN_SEAT_URL): Promise<CalfChainSeat> {
  if (!cached) {
    cached = fetch(url).then((r) => {
      if (!r.ok) throw new Error(`calf chain seat ${r.status}`);
      return r.json() as Promise<CalfChainSeat>;
    });
  }
  return cached;
}

export function decodeCalfChainPositions(m: CalfChainMuscle): Float32Array {
  const bin = atob(m.positions_u16_b64);
  const n = bin.length >> 1;
  const out = new Float32Array(n);
  for (let k = 0; k < n; k++) {
    const q = bin.charCodeAt(2 * k) | (bin.charCodeAt(2 * k + 1) << 8);
    const a = k % 3;
    out[k] = m.min[a]! + (q / 65535) * (m.max[a]! - m.min[a]!);
  }
  return out;
}

/** Replaces the packed positions of the chain-seated calf muscles (same vertex count only). */
export function applyCalfChainSeat(muscles: MusclesData, seat: CalfChainSeat): { muscles: MusclesData; applied: string[] } {
  const pos = new Float32Array(muscles.positions);
  const applied: string[] = [];
  for (const m of muscles.catalog) {
    const c = seat.muscles[m.id];
    if (!c || c.verts !== m.verts) continue;
    pos.set(decodeCalfChainPositions(c), m.v0 * 3);
    applied.push(m.id);
  }
  return { muscles: { ...muscles, positions: pos }, applied };
}
