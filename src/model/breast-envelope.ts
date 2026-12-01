/**
 * Breast skin envelope: the MakeHuman bust is lifted along its normals
 * just enough to cover the official HuBMAP HRA breast tissue (Visible
 * Human Female interlobar fat, mammary glands and Cooper ligaments,
 * CC BY 4.0) with a cited skin thickness.
 *
 * Before this, 22 % of the official breast-fat vertices sat outside the
 * skin (up to 13.6 mm, upper pole), which is why the breasts looked
 * pasted on through the skin and fat layers. No tissue is invented: the
 * volume is the official one, the skin only wraps it.
 *
 * Skin thickness: Huang, Boone, Yang, Kwan & Packard 2008, Med Phys
 * 35(4):1199–1206 (dedicated breast CT, mean breast skin 1.45 mm; range
 * 0.9–2.3 mm). Consistent with Willson, Adam & Tucker 1982, Clin Radiol
 * 33:691–693 (mammography, n=150, 0.8–3.0 mm).
 */
import type { MakeHumanSkinData } from "./mh-skin.ts";
import type { OrgansData } from "./hra-organs.ts";

export const HUANG_BREAST_SKIN_M = 0.00145;
export const BREAST_TISSUE_ID_RE = /^(breast_fat_[lr]|mammary_[lr]|suspensory_ligament_breast_[lr])$/;
/** Lateral radius in which a tissue vertex counts as "under" a skin vertex (≈ MH vertex spacing on the chest). */
const LATERAL_M = 0.007;
const CELL = 0.01;
const LIFT_FLOOR_M = 0.0001;
/** How far the lift may taper out beyond the tissue footprint. */
const MAX_SPREAD_M = 0.045;
const TAPER_START_M = 0.015;
const RIPPLE_SLACK_M = 0.0003;

export type BreastEnvelopeStats = {
  movedVerts: number;
  maxLiftMm: number;
  tissueVerts: number;
  /** Largest need (protrusion + Huang skin) measured in each pass, mm. */
  passNeedMm: number[];
};

export function breastTissuePoints(fat: OrgansData): Float32Array {
  const out: number[] = [];
  for (const organ of fat.catalog) {
    if (!BREAST_TISSUE_ID_RE.test(organ.id)) continue;
    for (let i = 0; i < organ.verts; i++) {
      const s = (organ.v0 + i) * 3;
      out.push(fat.positions[s]!, fat.positions[s + 1]!, fat.positions[s + 2]!);
    }
  }
  return new Float32Array(out);
}

function hash(points: Float32Array, skip?: Uint8Array) {
  const grid = new Map<string, number[]>();
  for (let i = 0; i < points.length / 3; i++) {
    if (skip?.[i]) continue;
    const k = `${Math.floor(points[i * 3]! / CELL)},${Math.floor(points[i * 3 + 1]! / CELL)},${Math.floor(points[i * 3 + 2]! / CELL)}`;
    let list = grid.get(k);
    if (!list) grid.set(k, (list = []));
    list.push(i);
  }
  return grid;
}

function neighbours(n: number, indices: ArrayLike<number>): number[][] {
  const nb: Set<number>[] = Array.from({ length: n }, () => new Set<number>());
  for (let t = 0; t < indices.length; t += 3) {
    const a = indices[t]!, b = indices[t + 1]!, c = indices[t + 2]!;
    nb[a]!.add(b).add(c);
    nb[b]!.add(a).add(c);
    nb[c]!.add(a).add(b);
  }
  return nb.map((s) => [...s]);
}

/**
 * Outward lift each skin vertex needs so tissue under it is ≥ margin
 * inside. Tissue-side search: each official vertex charges its nearest
 * skin vertex (and that vertex's one-ring), so a far surface whose normal
 * happens to face the breast (inner arm) is never pulled out.
 */
export function breastLiftNeed(
  skin: MakeHumanSkinData,
  tissue: Float32Array,
  margin = HUANG_BREAST_SKIN_M,
  pinned?: Uint8Array,
): Float32Array {
  const n = skin.positions.length / 3;
  const need = new Float32Array(n);
  const grid = hash(skin.positions, pinned);
  const nb = neighbours(n, skin.indices);
  for (let j = 0; j < tissue.length / 3; j++) {
    const px = tissue[j * 3]!, py = tissue[j * 3 + 1]!, pz = tissue[j * 3 + 2]!;
    const cx = Math.floor(px / CELL), cy = Math.floor(py / CELL), cz = Math.floor(pz / CELL);
    let bestI = -1, bestD = Infinity;
    for (let r = 1; r <= 3 && bestI < 0; r++) {
      for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) for (let c = -r; c <= r; c++) {
        const list = grid.get(`${cx + a},${cy + b},${cz + c}`);
        if (!list) continue;
        for (const i of list) {
          const d = (skin.positions[i * 3]! - px) ** 2 + (skin.positions[i * 3 + 1]! - py) ** 2 + (skin.positions[i * 3 + 2]! - pz) ** 2;
          if (d < bestD) { bestD = d; bestI = i; }
        }
      }
    }
    if (bestI < 0) continue;
    for (const i of [bestI, ...nb[bestI]!]) {
      if (pinned?.[i]) continue;
      const h =
        (px - skin.positions[i * 3]!) * skin.normals[i * 3]! +
        (py - skin.positions[i * 3 + 1]!) * skin.normals[i * 3 + 1]! +
        (pz - skin.positions[i * 3 + 2]!) * skin.normals[i * 3 + 2]!;
      const lx = px - skin.positions[i * 3]! - h * skin.normals[i * 3]!;
      const ly = py - skin.positions[i * 3 + 1]! - h * skin.normals[i * 3 + 1]!;
      const lz = pz - skin.positions[i * 3 + 2]! - h * skin.normals[i * 3 + 2]!;
      if (lx * lx + ly * ly + lz * lz > LATERAL_M * LATERAL_M) continue;
      if (h + margin > need[i]!) need[i] = h + margin;
    }
  }
  return need;
}

/** Edge-path (≈ geodesic) distance from any vertex that needs lift; the
 *  field is confined to MAX_SPREAD_M so it cannot creep down the belly
 *  (MH belly edges are 15–20 mm, so a ring count was too coarse). */
function spreadFrom(need: Float32Array, nb: number[][], pos: Float32Array): Float64Array {
  const n = need.length;
  const dist = new Float64Array(n).fill(Infinity);
  const heap: [number, number][] = [];
  const push = (d: number, i: number) => {
    heap.push([d, i]);
    let k = heap.length - 1;
    while (k > 0) {
      const p = (k - 1) >> 1;
      if (heap[p]![0] <= heap[k]![0]) break;
      [heap[p], heap[k]] = [heap[k]!, heap[p]!];
      k = p;
    }
  };
  const pop = () => {
    const top = heap[0]!;
    const last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      let k = 0;
      for (;;) {
        const l = 2 * k + 1, r = l + 1;
        let m = k;
        if (l < heap.length && heap[l]![0] < heap[m]![0]) m = l;
        if (r < heap.length && heap[r]![0] < heap[m]![0]) m = r;
        if (m === k) break;
        [heap[m], heap[k]] = [heap[k]!, heap[m]!];
        k = m;
      }
    }
    return top;
  };
  for (let i = 0; i < n; i++) if (need[i]! > 0) { dist[i] = 0; push(0, i); }
  while (heap.length) {
    const [d, i] = pop();
    if (d > dist[i]! || d > MAX_SPREAD_M) continue;
    for (const j of nb[i]!) {
      const e = Math.hypot(pos[i * 3]! - pos[j * 3]!, pos[i * 3 + 1]! - pos[j * 3 + 1]!, pos[i * 3 + 2]! - pos[j * 3 + 2]!);
      if (d + e < dist[j]!) { dist[j] = d + e; push(d + e, j); }
    }
  }
  return dist;
}

/** Max lift slope (mm of lift per mm along the skin) before relaxation. */
export const MAX_SLOPE = 0.3;

/** Cone dilation: d_i = max_j (need_j − slope·|e_ij|) to a fixed point, so
 *  the field is ≥ need and its steepness is bounded (no pinched peaks). */
export function coneDilate(need: Float32Array, pos: Float32Array, indices: ArrayLike<number>, slope: number, pinned?: Uint8Array): Float32Array {
  const n = need.length;
  const nb = neighbours(n, indices);
  const spread = spreadFrom(need, nb, pos);
  const d = Float32Array.from(need);
  for (let it = 0; it < 200; it++) {
    let changed = false;
    for (let i = 0; i < n; i++) {
      if (pinned?.[i] || !(spread[i]! <= MAX_SPREAD_M)) continue;
      let best = d[i]!;
      for (const j of nb[i]!) {
        const e = Math.hypot(pos[i * 3]! - pos[j * 3]!, pos[i * 3 + 1]! - pos[j * 3 + 1]!, pos[i * 3 + 2]! - pos[j * 3 + 2]!);
        const v = d[j]! - slope * e;
        if (v > best) best = v;
      }
      if (best > d[i]! + 1e-7) { d[i] = best; changed = true; }
    }
    if (!changed) break;
  }
  return d;
}

/**
 * Smooth lift field that never drops below the need: repeated
 * neighbour-mean relaxation clamped from below, then a light fairing.
 */
export function smoothLift(need: Float32Array, indices: ArrayLike<number>, pos: Float32Array, iterations = 60, pinned?: Uint8Array): Float32Array {
  const n = need.length;
  const nb = neighbours(n, indices);
  const spread = spreadFrom(need, nb, pos);
  let d = Float32Array.from(need);
  const next = new Float32Array(n);
  for (let it = 0; it < iterations; it++) {
    for (let i = 0; i < n; i++) {
      const list = nb[i]!;
      if (!list.length) { next[i] = d[i]!; continue; }
      let sum = 0;
      for (const j of list) sum += d[j]!;
      next[i] = pinned?.[i] || !(spread[i]! <= MAX_SPREAD_M) ? 0 : Math.max(need[i]!, 0.5 * d[i]! + 0.5 * (sum / list.length));
    }
    d = Float32Array.from(next);
  }
  // A few free passes may dip ≤ 0.3 mm under the need: removes the 1–2 mm
  // sampling ripple on the dense areola (official tissue is sampled at 3 mm).
  for (let it = 0; it < 4; it++) {
    for (let i = 0; i < n; i++) {
      const list = nb[i]!;
      if (pinned?.[i] || !list.length) { next[i] = d[i]!; continue; }
      let sum = 0;
      for (const j of list) sum += d[j]!;
      next[i] = Math.max(need[i]! - RIPPLE_SLACK_M, 0.5 * d[i]! + 0.5 * (sum / list.length));
    }
    d = Float32Array.from(next);
  }
  // Smooth taper to zero at the spread limit (a hard cut had left a 2 mm cliff).
  for (let i = 0; i < n; i++) {
    const t = Math.min(1, Math.max(0, (spread[i]! - TAPER_START_M) / (MAX_SPREAD_M - TAPER_START_M)));
    const k = 1 - t * t * (3 - 2 * t);
    d[i] = Math.max(need[i]! - RIPPLE_SLACK_M, d[i]! * (Number.isFinite(spread[i]!) ? k : 0), 0);
  }
  return d;
}

function vertexNormals(pos: Float32Array, indices: ArrayLike<number>): Float32Array {
  const nrm = new Float32Array(pos.length);
  for (let t = 0; t < indices.length; t += 3) {
    const a = indices[t]! * 3, b = indices[t + 1]! * 3, c = indices[t + 2]! * 3;
    const ux = pos[b]! - pos[a]!, uy = pos[b + 1]! - pos[a + 1]!, uz = pos[b + 2]! - pos[a + 2]!;
    const vx = pos[c]! - pos[a]!, vy = pos[c + 1]! - pos[a + 1]!, vz = pos[c + 2]! - pos[a + 2]!;
    const fx = uy * vz - uz * vy, fy = uz * vx - ux * vz, fz = ux * vy - uy * vx;
    for (const k of [a, b, c]) {
      nrm[k] += fx;
      nrm[k + 1] += fy;
      nrm[k + 2] += fz;
    }
  }
  for (let i = 0; i < nrm.length; i += 3) {
    const l = Math.hypot(nrm[i]!, nrm[i + 1]!, nrm[i + 2]!) || 1;
    nrm[i] /= l;
    nrm[i + 1] /= l;
    nrm[i + 2] /= l;
  }
  return nrm;
}

/** SKIN_BONES indices of shoulder, elbow, wrist (both sides). */
export const ARM_SKIN_BONES = [5, 6, 7, 8, 9, 10];
/** Arm skin (weight > 0.3 on an arm bone, lateral of the chest wall) never
 *  wraps the breast: the axillary tail under a hanging arm had pulled the
 *  inner arm out by 8 mm. The shoulder bone also drives the upper
 *  pectoral skin, so a weight test alone would pin the breast's top. */
export const ARM_PIN_MIN_X_M = 0.17;
export function armPinMask(skin: MakeHumanSkinData, threshold = 0.3): Uint8Array {
  const n = skin.positions.length / 3;
  const mask = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    let w = 0;
    for (let k = 0; k < 4; k++) if (ARM_SKIN_BONES.includes(skin.skinIndex[i * 4 + k]!)) w += skin.skinWeight[i * 4 + k]!;
    if (w > threshold && Math.abs(skin.positions[i * 3]!) > ARM_PIN_MIN_X_M) mask[i] = 1;
  }
  return mask;
}

function liftBy(skin: MakeHumanSkinData, need: Float32Array, pinned: Uint8Array, slope = MAX_SLOPE): { skin: MakeHumanSkinData; lift: Float32Array } {
  const lift = smoothLift(coneDilate(need, skin.positions, skin.indices, slope, pinned), skin.indices, skin.positions, 60, pinned);
  // Relaxation leaks hundredths of a millimetre round the whole torso;
  // drop that tail so the back keeps the fitted surface exactly.
  for (let i = 0; i < lift.length; i++) if (lift[i]! < LIFT_FLOOR_M) lift[i] = 0;
  const positions = skin.positions.slice();
  for (let i = 0; i < lift.length; i++) {
    const d = lift[i]!;
    if (d < 1e-5) continue;
    positions[i * 3] += skin.normals[i * 3]! * d;
    positions[i * 3 + 1] += skin.normals[i * 3 + 1]! * d;
    positions[i * 3 + 2] += skin.normals[i * 3 + 2]! * d;
  }
  // Re-derive normals only where the surface moved (and one ring round
  // it); elsewhere keep the baked MakeHuman normals byte-for-byte.
  const fresh = vertexNormals(positions, skin.indices);
  const normals = skin.normals.slice();
  const touched = new Uint8Array(lift.length);
  for (let i = 0; i < lift.length; i++) if (lift[i]! >= 1e-5) touched[i] = 1;
  for (let t = 0; t < skin.indices.length; t += 3) {
    const a = skin.indices[t]!, b = skin.indices[t + 1]!, c = skin.indices[t + 2]!;
    if (touched[a] === 1 || touched[b] === 1 || touched[c] === 1) {
      for (const k of [a, b, c]) if (!touched[k]) touched[k] = 2;
    }
  }
  for (let i = 0; i < lift.length; i++) {
    if (!touched[i]) continue;
    normals[i * 3] = fresh[i * 3]!;
    normals[i * 3 + 1] = fresh[i * 3 + 1]!;
    normals[i * 3 + 2] = fresh[i * 3 + 2]!;
  }
  return { skin: { ...skin, positions, normals }, lift };
}

/** Lift passes. The first need is measured on the MakeHuman surface; once
 *  it lifts, the apex tissue (x ±100 mm, y 1.15 m) falls to other, 8–12 mm
 *  distant vertices whose lifted tangent planes it still crosses by up to
 *  4.6 mm (0.50 % of the tissue outside). The second pass measures that
 *  residual on the lifted surface and lifts by it, with a shallower cone
 *  (CORRECTION_SLOPE) so the summed lift stays smooth. */
export const BREAST_LIFT_PASSES = 2;
/** Cone slope of the correction pass (summed slope stays under the 0.4 test limit). */
export const CORRECTION_SLOPE = 0.15;

/** New skin data with the bust wrapped over the official breast tissue. Input is not modified. */
export function wrapSkinOverOfficialBreast(
  skin: MakeHumanSkinData,
  fat: OrgansData,
): { skin: MakeHumanSkinData; lift: Float32Array; stats: BreastEnvelopeStats } {
  const tissue = breastTissuePoints(fat);
  const pinned = armPinMask(skin);
  const passNeedMm: number[] = [];
  const measure = (sk: MakeHumanSkinData) => {
    const need = breastLiftNeed(sk, tissue, HUANG_BREAST_SKIN_M, pinned);
    passNeedMm.push(need.reduce((m, v) => Math.max(m, v), 0) * 1000);
    return need;
  };
  let r = liftBy(skin, measure(skin), pinned);
  const lift = r.lift.slice();
  for (let p = 1; p < BREAST_LIFT_PASSES; p++) {
    r = liftBy(r.skin, measure(r.skin), pinned, CORRECTION_SLOPE);
    for (let i = 0; i < lift.length; i++) lift[i] += r.lift[i]!;
  }
  const cur = r.skin;
  let moved = 0, maxLift = 0;
  for (let i = 0; i < lift.length; i++) {
    if (lift[i]! < 1e-5) continue;
    moved++;
    maxLift = Math.max(maxLift, lift[i]!);
  }
  return {
    skin: cur,
    lift,
    stats: { movedVerts: moved, maxLiftMm: maxLift * 1000, tissueVerts: tissue.length / 3, passNeedMm },
  };
}
