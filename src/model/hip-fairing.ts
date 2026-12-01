/**
 * Geometric fairing of the flank "peplum" step at the iliac level.
 *
 * Status: the cause below is fixed in the build (full-section buttock
 * tape at the ANSUR buttock height, continuous station weights, no
 * posterior fin clamp), so HIP_FAIR_ITERATIONS is 0 and this is a no-op
 * at display time; see the trunk buttock plan (model-o-shots/trunk/buttock-plan.md).
 *
 * Original cause (scripts/build-mh-skin.py, smooth_radial_fit): the ANSUR
 * buttock-girth station (y = HIP_Y + 0.18·pelvis ≈ 0.845 m) is measured
 * on torso-masked vertices only, so the torso band was scaled up to the
 * 1.22 clip while the leg-masked vertices just below kept scale 1. The
 * hard 0/1 mask edge left a 25–35 mm radial step at y ≈ 0.88–0.90 on the
 * antero- and postero-lateral flanks (shot r00-initial-hipF/hipQ).
 *
 * Fix at display time, band-limited: a Taubin λ|μ pass (Taubin 1995,
 * SIGGRAPH '95, "A signal processing approach to fair surface design")
 * with the tangential part of each step halved and a fold guard (no
 * triangle may flip or drop under 30 % of its fitted area), so the
 * sparse, stretched triangles there cannot crumple (that is what sank the
 * earlier unconstrained, wide-band attempt, shot p03; pure normal motion
 * collapsed two flank triangles, the guard alone stalled the fairing).
 * The band stays above the ANSUR buttock station so the fitted girths
 * there and at the waist / thigh stations move by < 1 % (tested).
 */
import type { MakeHumanSkinData } from "./mh-skin.ts";

/** Weight is 1 on [y0+taper, y1-taper] and fades to 0 at y0 / y1. */
export const HIP_FAIR_BAND = { y0: 0.855, y1: 0.965, taper: 0.025 } as const;
/** 0 since the rebuilt asset: scripts/build-mh-skin.py now tapes the full
 *  buttock section and fits with continuous weights, so the iliac step is
 *  gone in the asset itself (r(y) kink 3.0 mm, was 20.6). The old 80 passes
 *  then only shrank the curved lower-abdomen front by up to 9 mm, and the
 *  official HRA abdominal fat poked 11.9 mm through it at y 0.92. Kept
 *  callable (pass `iterations`) for an older asset. */
export const HIP_FAIR_ITERATIONS = 0;
export const HIP_FAIR_TANGENTIAL = 0.5;
/** A triangle may not flip against its fitted normal nor shrink below this share of its fitted area. */
const MIN_AREA_RATIO = 0.3;
const LAMBDA = 0.5;
const MU = -0.53;

function smoothstep(a: number, b: number, x: number) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

export function hipFairWeight(y: number, band: { y0: number; y1: number; taper: number } = HIP_FAIR_BAND): number {
  return smoothstep(band.y0, band.y0 + band.taper, y) * (1 - smoothstep(band.y1 - band.taper, band.y1, y));
}

const ARM_BONES = [5, 6, 7, 8, 9, 10];

function vertexNormals(pos: Float32Array, idx: Uint32Array | Uint16Array | number[], out: Float32Array) {
  out.fill(0);
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t]! * 3, b = idx[t + 1]! * 3, c = idx[t + 2]! * 3;
    const ux = pos[b]! - pos[a]!, uy = pos[b + 1]! - pos[a + 1]!, uz = pos[b + 2]! - pos[a + 2]!;
    const vx = pos[c]! - pos[a]!, vy = pos[c + 1]! - pos[a + 1]!, vz = pos[c + 2]! - pos[a + 2]!;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const k of [a, b, c]) { out[k] += nx; out[k + 1] += ny; out[k + 2] += nz; }
  }
  for (let i = 0; i < out.length; i += 3) {
    const l = Math.hypot(out[i]!, out[i + 1]!, out[i + 2]!) || 1;
    out[i] /= l; out[i + 1] /= l; out[i + 2] /= l;
  }
}

/** New skin with the flank step faired. Input is not modified. */
export function fairHipStep(
  skin: MakeHumanSkinData,
  opts: { iterations?: number; band?: { y0: number; y1: number; taper: number }; tangential?: number } = {},
): { skin: MakeHumanSkinData; moved: number; maxMoveM: number } {
  const n = skin.positions.length / 3;
  const pos = skin.positions.slice();
  const nb: number[][] = Array.from({ length: n }, () => []);
  const seen = new Set<number>();
  for (let t = 0; t < skin.indices.length; t += 3) {
    const v = [skin.indices[t]!, skin.indices[t + 1]!, skin.indices[t + 2]!];
    for (let e = 0; e < 3; e++) {
      const a = v[e]!, b = v[(e + 1) % 3]!;
      const k = a < b ? a * n + b : b * n + a;
      if (seen.has(k)) continue;
      seen.add(k);
      nb[a]!.push(b);
      nb[b]!.push(a);
    }
  }
  const w = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let arm = 0;
    for (let k = 0; k < 4; k++) if (ARM_BONES.includes(skin.skinIndex[i * 4 + k]!)) arm += skin.skinWeight[i * 4 + k]!;
    // Hanging arms and hands sit beside the hip in this band; never move them.
    w[i] = hipFairWeight(skin.positions[i * 3 + 1]!, opts.band) * Math.max(0, 1 - arm * 4);
  }
  const tan = opts.tangential ?? HIP_FAIR_TANGENTIAL;
  const nrm = new Float32Array(pos.length);
  const step = (f: number) => {
    vertexNormals(pos, skin.indices, nrm);
    const d = new Float32Array(pos.length);
    for (let i = 0; i < n; i++) {
      const wi = w[i]!;
      if (wi <= 0 || nb[i]!.length === 0) continue;
      const s = i * 3;
      let mx = 0, my = 0, mz = 0;
      for (const j of nb[i]!) { mx += pos[j * 3]!; my += pos[j * 3 + 1]!; mz += pos[j * 3 + 2]!; }
      const k = nb[i]!.length;
      const lx = mx / k - pos[s]!, ly = my / k - pos[s + 1]!, lz = mz / k - pos[s + 2]!;
      const ln = lx * nrm[s]! + ly * nrm[s + 1]! + lz * nrm[s + 2]!;
      const nx = nrm[s]! * ln, ny = nrm[s + 1]! * ln, nz = nrm[s + 2]! * ln;
      d[s] = (nx + (lx - nx) * tan) * f * wi;
      d[s + 1] = (ny + (ly - ny) * tan) * f * wi;
      d[s + 2] = (nz + (lz - nz) * tan) * f * wi;
    }
    for (let i = 0; i < pos.length; i++) pos[i] += d[i]!;
  };
  const tris = skin.indices.length / 3;
  const faceCross = (X: Float32Array, t: number): [number, number, number] => {
    const a = skin.indices[t * 3]! * 3, b = skin.indices[t * 3 + 1]! * 3, c = skin.indices[t * 3 + 2]! * 3;
    const ux = X[b]! - X[a]!, uy = X[b + 1]! - X[a + 1]!, uz = X[b + 2]! - X[a + 2]!;
    const vx = X[c]! - X[a]!, vy = X[c + 1]! - X[a + 1]!, vz = X[c + 2]! - X[a + 2]!;
    return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
  };
  const ref = new Float32Array(tris * 3);
  const refLen2 = new Float32Array(tris);
  for (let t = 0; t < tris; t++) {
    const c = faceCross(skin.positions, t);
    ref[t * 3] = c[0]; ref[t * 3 + 1] = c[1]; ref[t * 3 + 2] = c[2];
    refLen2[t] = c[0] * c[0] + c[1] * c[1] + c[2] * c[2];
  }
  const iters = opts.iterations ?? HIP_FAIR_ITERATIONS;
  for (let it = 0; it < iters; it++) {
    const prev = pos.slice();
    step(LAMBDA);
    step(MU);
    // Fold guard on the whole λ|μ pair (guarding one half alone lets μ
    // inflate unchecked): a vertex whose move would flip or collapse one
    // of its triangles (area < MIN_AREA_RATIO of the fitted one) sits this iteration out.
    for (let pass = 0; pass < 6; pass++) {
      let reverted = 0;
      for (let t = 0; t < tris; t++) {
        const c = faceCross(pos, t);
        const dot = c[0] * ref[t * 3]! + c[1] * ref[t * 3 + 1]! + c[2] * ref[t * 3 + 2]!;
        const len2 = c[0] * c[0] + c[1] * c[1] + c[2] * c[2];
        if (dot > 0 && len2 >= MIN_AREA_RATIO * MIN_AREA_RATIO * refLen2[t]!) continue;
        for (let k = 0; k < 3; k++) {
          const s = skin.indices[t * 3 + k]! * 3;
          if (pos[s] === prev[s] && pos[s + 1] === prev[s + 1] && pos[s + 2] === prev[s + 2]) continue;
          pos[s] = prev[s]!; pos[s + 1] = prev[s + 1]!; pos[s + 2] = prev[s + 2]!;
          reverted++;
        }
      }
      if (!reverted) break;
    }
  }

  let moved = 0, maxMove = 0;
  const touched = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const s = i * 3;
    const m = Math.hypot(pos[s]! - skin.positions[s]!, pos[s + 1]! - skin.positions[s + 1]!, pos[s + 2]! - skin.positions[s + 2]!);
    if (m > 1e-6) { moved++; touched[i] = 1; for (const j of nb[i]!) touched[j] = 1; }
    maxMove = Math.max(maxMove, m);
  }
  // Fresh normals only where the surface moved (plus one ring); the rest
  // keep the asset's normals bit-for-bit.
  vertexNormals(pos, skin.indices, nrm);
  const normals = skin.normals.slice();
  for (let i = 0; i < n; i++) if (touched[i]) { normals[i * 3] = nrm[i * 3]!; normals[i * 3 + 1] = nrm[i * 3 + 1]!; normals[i * 3 + 2] = nrm[i * 3 + 2]!; }
  return { skin: { ...skin, positions: pos, normals }, moved, maxMoveM: maxMove };
}
