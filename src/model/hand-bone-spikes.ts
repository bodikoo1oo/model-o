/**
 * Display-time relaxation of build-time clamp spikes on the official
 * BodyParts3D hand bones.
 *
 * scripts/bp3d_regional_fit.py clamped hand-bone vertices onto the
 * MakeHuman hand skin with up to 30 mm of per-vertex pull
 * (skeleton.meta.json → regional_fit.skin_fit, kind "hand",
 * max_pull_mm 30). The TARO hand then hung ~10 cm below the MH hand, so
 * the clamp dragged single vertices of the metacarpals and phalanges
 * into long sheets and rods (second / third / fourth metacarpal 45–49 mm
 * deep, thumb distal phalanx 37 mm, little-finger proximal phalanx
 * 39 mm; shots a00/a01 hand close-ups).
 *
 * Vertices far off the bone's own long axis (robust PCA on the inlier
 * set) are treated as clamp spikes and relaxed by a selective
 * Laplacian onto their inlier neighbours. Inlier vertices never move;
 * nothing is added.
 */
import type { SkeletonData } from "./bp3d-bones.ts";

export const SPIKE_RADIAL_FACTOR = 2.0;
export const SPIKE_RADIAL_SLACK_M = 0.003;
export const SPIKE_AXIAL_SLACK_M = 0.003;
const RELAX_ITERS = 60;
const SPIKE_PASSES = 3;

type V3 = [number, number, number];

function pca(pts: number[][]): { c: V3; axis: V3 } {
  const n = pts.length;
  const c: V3 = [0, 0, 0];
  for (const p of pts) { c[0] += p[0]!; c[1] += p[1]!; c[2] += p[2]!; }
  c[0] /= n; c[1] /= n; c[2] /= n;
  const C = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  for (const p of pts) {
    const d = [p[0]! - c[0], p[1]! - c[1], p[2]! - c[2]];
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) C[i * 3 + j] += d[i]! * d[j]!;
  }
  // Power iteration for the dominant eigenvector.
  let v: V3 = [0.3, 0.9, 0.3];
  for (let it = 0; it < 50; it++) {
    const w: V3 = [
      C[0]! * v[0] + C[1]! * v[1] + C[2]! * v[2],
      C[3]! * v[0] + C[4]! * v[1] + C[5]! * v[2],
      C[6]! * v[0] + C[7]! * v[1] + C[8]! * v[2],
    ];
    const l = Math.hypot(w[0], w[1], w[2]) || 1;
    v = [w[0] / l, w[1] / l, w[2] / l];
  }
  return { c, axis: v };
}

function median(a: number[]) {
  const s = [...a].sort((p, q) => p - q);
  return s[Math.floor(s.length / 2)] ?? 0;
}

export type SpikeLog = Record<string, { spikes: number; verts: number; maxMoveMm: number }>;

/** Bones that get the relaxation: hand bones of either side. */
export function isHandBone(joint: string) {
  return joint === "wristL" || joint === "wristR";
}

export function relaxHandBoneSpikes(data: SkeletonData, log?: SpikeLog): SkeletonData {
  const pos = new Float32Array(data.positions);
  const I = data.indices;
  for (const b of data.catalog) {
    if (!isHandBone(b.joint) || b.verts < 12) continue;
    const P = (i: number): V3 => [pos[(b.v0 + i) * 3]!, pos[(b.v0 + i) * 3 + 1]!, pos[(b.v0 + i) * 3 + 2]!];
    let inl = Array.from({ length: b.verts }, (_, i) => i);
    let spike = new Uint8Array(b.verts);
    let core = { c: [0, 0, 0] as V3, axis: [0, 1, 0] as V3, aLo: 0, aHi: 0, rCap: 0 };
    for (let pass = 0; pass < SPIKE_PASSES; pass++) {
      const { c, axis } = pca(inl.map(P));
      const ax: number[] = [], rad: number[] = [];
      for (let i = 0; i < b.verts; i++) {
        const p = P(i);
        const d: V3 = [p[0] - c[0], p[1] - c[1], p[2] - c[2]];
        const a = d[0] * axis[0] + d[1] * axis[1] + d[2] * axis[2];
        const r = Math.hypot(d[0] - a * axis[0], d[1] - a * axis[1], d[2] - a * axis[2]);
        ax.push(a); rad.push(r);
      }
      const rMed = median(inl.map((i) => rad[i]!));
      const aIn = inl.map((i) => ax[i]!).sort((p, q) => p - q);
      const aLo = aIn[Math.floor(aIn.length * 0.04)]!, aHi = aIn[Math.floor(aIn.length * 0.96)]!;
      const rCap = Math.max(SPIKE_RADIAL_FACTOR * rMed, rMed + SPIKE_RADIAL_SLACK_M);
      core = { c, axis, aLo: aLo - SPIKE_AXIAL_SLACK_M - 0.5 * rMed, aHi: aHi + SPIKE_AXIAL_SLACK_M + 0.5 * rMed, rCap };
      spike = new Uint8Array(b.verts);
      for (let i = 0; i < b.verts; i++) {
        if (rad[i]! > rCap || ax[i]! < aLo - SPIKE_AXIAL_SLACK_M - 0.5 * rMed || ax[i]! > aHi + SPIKE_AXIAL_SLACK_M + 0.5 * rMed) spike[i] = 1;
      }
      const next = [];
      for (let i = 0; i < b.verts; i++) if (!spike[i]) next.push(i);
      if (next.length < 8) break;
      inl = next;
    }
    let nSpike = 0;
    for (let i = 0; i < b.verts; i++) nSpike += spike[i]!;
    if (!nSpike) continue;
    // 1-ring adjacency from the bone's local triangle list.
    const nb: Set<number>[] = Array.from({ length: b.verts }, () => new Set<number>());
    for (let t = b.i0; t < b.i0 + b.indices; t += 3) {
      const a = I[t]!, c = I[t + 1]!, d = I[t + 2]!;
      nb[a]!.add(c); nb[a]!.add(d); nb[c]!.add(a); nb[c]!.add(d); nb[d]!.add(a); nb[d]!.add(c);
    }
    const start = new Float32Array(b.verts * 3);
    for (let i = 0; i < b.verts; i++) for (let k = 0; k < 3; k++) start[i * 3 + k] = pos[(b.v0 + i) * 3 + k]!;
    // Seed spikes at the inlier centroid of their ring so the relaxation
    // starts inside the bone, then iterate the harmonic fill.
    for (let it = 0; it < RELAX_ITERS; it++) {
      for (let i = 0; i < b.verts; i++) {
        if (!spike[i] || !nb[i]!.size) continue;
        let x = 0, y = 0, z = 0;
        for (const j of nb[i]!) { x += pos[(b.v0 + j) * 3]!; y += pos[(b.v0 + j) * 3 + 1]!; z += pos[(b.v0 + j) * 3 + 2]!; }
        const n = nb[i]!.size;
        pos[(b.v0 + i) * 3] = x / n; pos[(b.v0 + i) * 3 + 1] = y / n; pos[(b.v0 + i) * 3 + 2] = z / n;
      }
    }
    // Spike clusters with no inlier neighbours stall the harmonic fill:
    // finally clamp every spike vertex into the inlier core cylinder.
    for (let i = 0; i < b.verts; i++) {
      if (!spike[i]) continue;
      const o = (b.v0 + i) * 3;
      const d: V3 = [pos[o]! - core.c[0], pos[o + 1]! - core.c[1], pos[o + 2]! - core.c[2]];
      const a = d[0] * core.axis[0] + d[1] * core.axis[1] + d[2] * core.axis[2];
      const rv: V3 = [d[0] - a * core.axis[0], d[1] - a * core.axis[1], d[2] - a * core.axis[2]];
      const r = Math.hypot(rv[0], rv[1], rv[2]);
      const ac = Math.max(core.aLo, Math.min(core.aHi, a));
      const sc = r > core.rCap ? core.rCap / r : 1;
      pos[o] = core.c[0] + ac * core.axis[0] + sc * rv[0];
      pos[o + 1] = core.c[1] + ac * core.axis[1] + sc * rv[1];
      pos[o + 2] = core.c[2] + ac * core.axis[2] + sc * rv[2];
    }
    let maxMove = 0;
    for (let i = 0; i < b.verts; i++) {
      if (!spike[i]) continue;
      const d = Math.hypot(pos[(b.v0 + i) * 3]! - start[i * 3]!, pos[(b.v0 + i) * 3 + 1]! - start[i * 3 + 1]!, pos[(b.v0 + i) * 3 + 2]! - start[i * 3 + 2]!);
      if (d > maxMove) maxMove = d;
    }
    if (log) log[b.english] = { spikes: nSpike, verts: b.verts, maxMoveMm: maxMove * 1000 };
  }
  return { ...data, positions: pos };
}
