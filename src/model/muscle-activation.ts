/**
 * Conventional EMG on-windows over the ipsilateral gait cycle
 * (0 = heel strike, 1 = next heel strike).
 *
 * Source: Perry J. Gait Analysis: Normal and Pathological Function.
 * Thorofare, NJ: SLACK; 1992. The windows follow the standard
 * clinical on/off charts (not measured amplitudes, and not a
 * female-only sample). A short raised-cosine fade is applied at
 * each edge so the tint does not pop; no force values are invented.
 *
 * Right-side muscles use the same windows on the contralateral
 * cycle (phase + 0.5), matching the project's gait definition
 * (left-leg cycle in WalkerSnapshot.phase).
 *
 * Only lower-limb muscles that appear on Perry's charts are listed.
 * Upper-limb muscles have no cited walking EMG here and stay at 0.
 */
export type EmgWindow = [number, number];

/** catalogId (no side) → inclusive windows in [0, 1], may wrap. */
export const PERRY_EMG: Record<string, EmgWindow[]> = {
  gluteus_maximus: [
    [0.0, 0.3],
    [0.85, 1.0],
  ],
  gluteus_medius: [
    [0.0, 0.4],
    [0.9, 1.0],
  ],
  gluteus_minimus: [
    [0.0, 0.4],
    [0.9, 1.0],
  ],
  tensor_fasciae_latae: [
    [0.0, 0.35],
    [0.55, 0.7],
  ],
  adductor_magnus: [
    [0.0, 0.2],
    [0.4, 0.6],
  ],
  adductor_longus: [
    [0.0, 0.2],
    [0.4, 0.6],
  ],
  adductor_brevis: [
    [0.0, 0.2],
    [0.4, 0.6],
  ],
  iliacus: [[0.5, 0.7]],
  psoas: [[0.5, 0.7]],
  psoas_major: [[0.5, 0.7]],
  rectus_femoris: [
    [0.0, 0.15],
    [0.55, 0.7],
  ],
  vastus_lateralis: [
    [0.85, 1.0],
    [0.0, 0.2],
  ],
  vastus_medialis: [
    [0.85, 1.0],
    [0.0, 0.2],
  ],
  vastus_intermedius: [
    [0.85, 1.0],
    [0.0, 0.2],
  ],
  sartorius: [
    [0.0, 0.1],
    [0.55, 0.7],
  ],
  gracilis: [
    [0.0, 0.15],
    [0.5, 0.65],
  ],
  semimembranosus: [
    [0.75, 1.0],
    [0.0, 0.1],
  ],
  semitendinosus: [
    [0.75, 1.0],
    [0.0, 0.1],
  ],
  biceps_femoris_lh: [
    [0.75, 1.0],
    [0.0, 0.1],
  ],
  biceps_femoris_sh: [[0.7, 0.95]],
  gastrocnemius_medial: [[0.1, 0.5]],
  gastrocnemius_lateral: [[0.1, 0.5]],
  soleus: [[0.1, 0.5]],
  tibialis_anterior: [
    [0.0, 0.15],
    [0.5, 1.0],
  ],
  extensor_digitorum_longus: [
    [0.0, 0.15],
    [0.5, 1.0],
  ],
  extensor_hallucis_longus: [
    [0.0, 0.15],
    [0.5, 1.0],
  ],
  tibialis_posterior: [[0.1, 0.5]],
  peroneus_longus: [[0.15, 0.5]],
  peroneus_brevis: [[0.15, 0.5]],
  fibularis_longus: [[0.15, 0.5]],
  fibularis_brevis: [[0.15, 0.5]],
  flexor_hallucis_longus: [[0.2, 0.5]],
  flexor_digitorum_longus: [[0.2, 0.5]],
  popliteus: [[0.8, 1.0]],
};

const FADE = 0.04;

function wrap01(t: number): number {
  return ((t % 1) + 1) % 1;
}

function inWindow(phase: number, a: number, b: number): number {
  // Windows may wrap past 1 (e.g. 0.85–1.0 plus 0.0–0.2).
  const p = wrap01(phase);
  const inside = a <= b ? p >= a && p <= b : p >= a || p <= b;
  if (!inside) {
    // distance to the nearer edge, for the fade
    const dA = Math.min(Math.abs(p - a), 1 - Math.abs(p - a));
    const dB = Math.min(Math.abs(p - b), 1 - Math.abs(p - b));
    const d = Math.min(dA, dB);
    if (d >= FADE) return 0;
    return 0.5 + 0.5 * Math.cos((d / FADE) * Math.PI);
  }
  const dA = a <= b ? p - a : p >= a ? p - a : p + (1 - a);
  const dB = a <= b ? b - p : p <= b ? b - p : b + (1 - p);
  const edge = Math.min(dA, dB);
  if (edge >= FADE) return 1;
  return 0.5 - 0.5 * Math.cos((edge / FADE) * Math.PI);
}

/**
 * Activation in [0, 1] for a packed muscle at a left-leg gait phase.
 * `side` is "l", "r", or null (midline). Unknown muscles return 0.
 */
export function perryActivation(catalogId: string, side: string | null, leftPhase: number): number {
  const windows = PERRY_EMG[catalogId];
  if (!windows) return 0;
  const phase = side === "r" ? leftPhase + 0.5 : leftPhase;
  let peak = 0;
  for (const [a, b] of windows) {
    peak = Math.max(peak, inWindow(phase, a, b));
  }
  return peak;
}
