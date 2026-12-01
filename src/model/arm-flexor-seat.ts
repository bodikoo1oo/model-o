/**
 * Arm flexor origins and the pectoralis major insertion on the seated
 * skeleton (display only; official BodyParts3D meshes, only displaced).
 *
 * Gray's Anatomy (1918, §IV.6.b "The Muscles of the Arm"; public domain):
 *  - biceps brachii: short head "by a thick flattened tendon from the apex
 *    of the coracoid process, in common with the Coracobrachialis"; long
 *    head "from the supraglenoid tuberosity at the upper margin of the
 *    glenoid cavity".
 *  - coracobrachialis: "from the apex of the coracoid process, in common
 *    with the short head of the Biceps brachii"; inserted on the middle of
 *    the medial surface of the humerus (left where the arm chain put it).
 *  - pectoralis major (§IV.5.c): "a flat tendon … inserted into the crest
 *    of the greater tubercle of the humerus".
 *
 * After the arm chain, scapula seat and trunk steps the proximal biceps
 * ends stood 35–46 mm from the coracoid apex and 14–34 mm from the
 * supraglenoid tubercle, and the anterior biceps belly crossed the skin
 * (153 verts, 9.6 mm). Each proximal end band is translated onto its
 * landmark, the move fading smoothly along the muscle (smoothstep over
 * FLEXOR_FADE of its length); then both muscles are kept 1 mm inside the
 * skin by a Gaussian-spread push (no clamp creases).
 *
 * Pectoralis major: the insertion band is the official pack relation
 * (pack verts within PEC_BAND_M of the pack humerus), carried by the arm
 * chain's humerus transform U — the same relation reattachHumeralInsertions
 * uses — with a short fade so the trunk-side seating is left alone.
 */
import type { MusclesData } from "./bp3d-muscles.ts";
import type { SkeletonData } from "./bp3d-bones.ts";
import type { MakeHumanSkinData } from "./mh-skin.ts";
import { applyAffine, type ArmChainSeat, type ArmSideSeat } from "./arm-chain-seat.ts";
import { seatedHead } from "./shoulder-cap.ts";
import { makeMeshSdf } from "./mesh-sdf.ts";

type V3 = [number, number, number];
export const FLEXOR_FADE = 0.5;
export const FLEXOR_END_BAND_M = 0.012;
export const SKIN_MARGIN_M = 0.001;
export const PEC_BAND_M = 0.008;
/** The move fades out within the tendon's lateral 3 cm (the rest of the pec belongs to the chest-wall seat). */
export const PEC_FADE_M = 0.03;

const smooth01 = (t: number) => { const x = Math.max(0, Math.min(1, t)); return x * x * (3 - 2 * x); };

function bonePts(b: SkeletonData, name: string): V3[] {
  const e = b.catalog.find((x) => x.english === name);
  const o: V3[] = [];
  if (!e) return o;
  for (let i = 0; i < e.verts; i++) { const k = (e.v0 + i) * 3; o.push([b.positions[k]!, b.positions[k + 1]!, b.positions[k + 2]!]); }
  return o;
}


type Entry = { v0: number; verts: number; i0: number; indices: number };

/**
 * Mesh graph of one catalog entry with coincident vertices welded (the
 * official meshes are split at seams: the biceps is 229 index-components,
 * 11 after welding — its two heads plus a few 3-vertex flakes). Only
 * representative verts carry neighbours; `rep[i]` maps every vertex to its rep.
 */
export function meshGraph(data: MusclesData, e: Entry, pos: Float32Array) {
  const key = new Map<string, number>(), rep = new Int32Array(e.verts);
  for (let i = 0; i < e.verts; i++) {
    const k = (e.v0 + i) * 3;
    const kk = `${Math.round(pos[k]! / 5e-5)},${Math.round(pos[k + 1]! / 5e-5)},${Math.round(pos[k + 2]! / 5e-5)}`;
    const r = key.get(kk);
    if (r === undefined) { key.set(kk, i); rep[i] = i; } else rep[i] = r;
  }
  const sets: Set<number>[] = Array.from({ length: e.verts }, () => new Set<number>());
  for (let t = e.i0; t < e.i0 + e.indices; t += 3) {
    const a = rep[data.indices[t]!]!, b = rep[data.indices[t + 1]!]!, c = rep[data.indices[t + 2]!]!;
    sets[a]!.add(b); sets[a]!.add(c); sets[b]!.add(a); sets[b]!.add(c); sets[c]!.add(a); sets[c]!.add(b);
  }
  for (let i = 0; i < e.verts; i++) sets[i]!.delete(i);
  const nb = sets.map((x) => [...x]);
  const comp = new Int32Array(e.verts).fill(-1), comps: number[][] = [];
  for (let s0 = 0; s0 < e.verts; s0++) {
    if (rep[s0] !== s0 || comp[s0]! >= 0) continue;
    const id = comps.length, mem = [s0], st = [s0];
    comp[s0] = id;
    while (st.length) { const v = st.pop()!; for (const w of nb[v]!) if (comp[w]! < 0) { comp[w] = id; st.push(w); mem.push(w); } }
    comps.push(mem);
  }
  for (let i = 0; i < e.verts; i++) comp[i] = comp[rep[i]!]!;
  comps.sort((x, y) => y.length - x.length);
  const order = new Map<number, number>();
  comps.forEach((m, j) => order.set(comp[m[0]!]!, j));
  for (let i = 0; i < e.verts; i++) comp[i] = order.get(comp[i]!)!;
  return { rep, nb, comp, comps };
}

/** Copy each rep's field to its duplicates; flakes with no anchor take their nearest anchored vertex's value. */
function finishField(g: ReturnType<typeof meshGraph>, u: Float32Array, anchored: Set<number>, pos: Float32Array, v0: number) {
  const ref: number[] = [];
  for (let i = 0; i < g.rep.length; i++) if (g.rep[i] === i && anchored.has(g.comp[i]!)) ref.push(i);
  for (const m of g.comps) {
    if (anchored.has(g.comp[m[0]!]!)) continue;
    for (const i of m) {
      const k = (v0 + i) * 3;
      let best = -1, bd = Infinity;
      for (const j of ref) { const kj = (v0 + j) * 3; const d = (pos[k]! - pos[kj]!) ** 2 + (pos[k + 1]! - pos[kj + 1]!) ** 2 + (pos[k + 2]! - pos[kj + 2]!) ** 2; if (d < bd) { bd = d; best = j; } }
      if (best >= 0) { u[i * 3] = u[best * 3]!; u[i * 3 + 1] = u[best * 3 + 1]!; u[i * 3 + 2] = u[best * 3 + 2]!; }
    }
  }
  for (let i = 0; i < g.rep.length; i++) { const r = g.rep[i]!; if (r !== i) { u[i * 3] = u[r * 3]!; u[i * 3 + 1] = u[r * 3 + 1]!; u[i * 3 + 2] = u[r * 3 + 2]!; } }
}

/**
 * Harmonic displacement on the mesh graph: `fixed` verts keep their vector,
 * the rest is the discrete harmonic interpolant (SOR Gauss–Seidel), i.e.
 * the smoothest field that meets the anchors — no shear band between them.
 */
export function harmonicField(nb: number[][], fixed: Map<number, V3>, iters = 1500): Float32Array {
  const n = nb.length, u = new Float32Array(n * 3);
  for (const [i, d] of fixed) { u[i * 3] = d[0]; u[i * 3 + 1] = d[1]; u[i * 3 + 2] = d[2]; }
  const free: number[] = [];
  for (let i = 0; i < n; i++) if (!fixed.has(i) && nb[i]!.length) free.push(i);
  const w = 1.85;
  for (let it = 0; it < iters; it++) {
    let ch = 0;
    for (const i of free) {
      const l = nb[i]!;
      let x = 0, y = 0, z = 0;
      for (const j of l) { x += u[j * 3]!; y += u[j * 3 + 1]!; z += u[j * 3 + 2]!; }
      const k = l.length;
      const dx = x / k - u[i * 3]!, dy = y / k - u[i * 3 + 1]!, dz = z / k - u[i * 3 + 2]!;
      u[i * 3] += w * dx; u[i * 3 + 1] += w * dy; u[i * 3 + 2] += w * dz;
      ch = Math.max(ch, Math.abs(dx), Math.abs(dy), Math.abs(dz));
    }
    if (ch < 1e-6) break;
  }
  return u;
}

/** Inside the closed skin by ray parity along ±z (both rays must agree to call it outside). */
export function insideSkinByParity(skin: MakeHumanSkinData, x: number, y: number, z: number) {
  const T = skin.indices, X = skin.positions;
  let a = 0, b = 0;
  for (let t = 0; t < T.length; t += 3) {
    const i = T[t]! * 3, j = T[t + 1]! * 3, k = T[t + 2]! * 3;
    const d = (X[j + 1]! - X[k + 1]!) * (X[i]! - X[k]!) + (X[k]! - X[j]!) * (X[i + 1]! - X[k + 1]!);
    if (Math.abs(d) < 1e-14) continue;
    const l0 = ((X[j + 1]! - X[k + 1]!) * (x - X[k]!) + (X[k]! - X[j]!) * (y - X[k + 1]!)) / d;
    const l1 = ((X[k + 1]! - X[i + 1]!) * (x - X[k]!) + (X[i]! - X[k]!) * (y - X[k + 1]!)) / d;
    const l2 = 1 - l0 - l1;
    if (l0 < 0 || l1 < 0 || l2 < 0) continue;
    if (l0 * X[i + 2]! + l1 * X[j + 2]! + l2 * X[k + 2]! > z) a++; else b++;
  }
  return a % 2 === 1 || b % 2 === 1;
}

/** Coracoid apex (the scapula's most anterior point) and supraglenoid tubercle (top of the glenoid rim, medial of the seated head centre). */
export function flexorLandmarks(bones: SkeletonData, arm: ArmSideSeat, side: "left" | "right") {
  const sc = bonePts(bones, `${side} scapula`);
  const sg = side === "left" ? 1 : -1;
  const { c, rh } = seatedHead(arm);
  let apex = sc[0]!;
  for (const p of sc) if (p[2] > apex[2]) apex = p;
  let sgt: V3 | null = null;
  for (const p of sc) {
    const d = Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2]);
    if (d < rh - 0.003 || d > rh + 0.006 || sg * (p[0] - c[0]) > 0 || p[1] > c[1] + rh) continue;
    if (!sgt || p[1] > sgt[1]) sgt = p;
  }
  return { apex, supraglenoid: sgt ?? apex, head: c, rh };
}

/**
 * Skin push: verts outside the skin (whole-body SDF, confirmed by ray
 * parity so the armpit's flipped sign is ignored) or within `margin` of it
 * go `margin` inside; the push is a harmonic field over the muscle with
 * everything farther than `reach` from a pushed vertex held still.
 */
export function keepInsideSkin(data: MusclesData, pos: Float32Array, e: Entry, skin: MakeHumanSkinData, sdf: ReturnType<typeof makeMeshSdf>, margin = SKIN_MARGIN_M, reach = 0.03) {
  const g = meshGraph(data, e, pos);
  for (let round = 0; round < 3; round++) {
    const push = new Map<number, V3>();
    for (let i = 0; i < e.verts; i++) {
      if (g.rep[i] !== i) continue;
      const k = (e.v0 + i) * 3;
      const h = sdf(pos[k]!, pos[k + 1]!, pos[k + 2]!);
      if (!Number.isFinite(h.d) || h.d <= -margin) continue;
      if (insideSkinByParity(skin, pos[k]!, pos[k + 1]!, pos[k + 2]!) && h.d > 0) continue; // armpit: flipped SDF sign
      const s = h.d + margin * (round === 2 ? 1.2 : 1);
      push.set(i, [-h.nx * s, -h.ny * s, -h.nz * s]);
    }
    if (!push.size) return;
    const fixed = new Map(push);
    const P = [...push.keys()];
    for (let i = 0; i < e.verts; i++) {
      if (fixed.has(i) || g.rep[i] !== i) continue;
      const k = (e.v0 + i) * 3;
      let far = true;
      for (const j of P) { const kj = (e.v0 + j) * 3; if ((pos[k]! - pos[kj]!) ** 2 + (pos[k + 1]! - pos[kj + 1]!) ** 2 + (pos[k + 2]! - pos[kj + 2]!) ** 2 < reach * reach) { far = false; break; } }
      if (far) fixed.set(i, [0, 0, 0]);
    }
    const u = harmonicField(g.nb, fixed, 800);
    const anchored = new Set<number>();
    for (const i of fixed.keys()) anchored.add(g.comp[i]!);
    finishField(g, u, anchored, pos, e.v0);
    for (let i = 0; i < e.verts; i++) { const k = (e.v0 + i) * 3; pos[k] += u[i * 3]!; pos[k + 1] += u[i * 3 + 1]!; pos[k + 2] += u[i * 3 + 2]!; }
  }
}

export type FlexorReport = Record<string, { before: number; after: number; target: string }>;

export function seatArmFlexors(data: MusclesData, packed: MusclesData, bones: SkeletonData, arm: ArmChainSeat, skin: MakeHumanSkinData, report?: FlexorReport): MusclesData {
  const pos = new Float32Array(data.positions);
  const sdf = makeMeshSdf(skin.positions, skin.indices, skin.normals, 0.01);
  for (const side of ["left", "right"] as const) {
    const s = side[0] as "l" | "r";
    const seat = side === "left" ? arm.left : arm.right;
    const L = flexorLandmarks(bones, seat, side);
    for (const id of [`biceps_brachii_${s}`, `coracobrachialis_${s}`]) {
      const e = data.catalog.find((m) => m.id === id);
      if (!e) continue;
      const P = (i: number): V3 => { const k = (e.v0 + i) * 3; return [pos[k]!, pos[k + 1]!, pos[k + 2]!]; };
      const g = meshGraph(data, e, pos);
      // Heads = the large welded components (biceps: 2, coracobrachialis: 1).
      const nHeads = id.startsWith("biceps") ? 2 : 1;
      const heads = g.comps.slice(0, nHeads).map((m) => {
        let y0 = Infinity, y1 = -Infinity;
        for (const i of m) { const y = P(i)[1]; y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
        const band = m.filter((i) => P(i)[1] > y1 - FLEXOR_END_BAND_M);
        const c = [0, 1, 2].map((k) => band.reduce((a, i) => a + P(i)[k]!, 0) / band.length) as V3;
        return { m, y1, len: y1 - y0, band, c };
      });
      // Biceps: the head whose end is nearer the coracoid apex is the short head.
      const D = (a: V3, b: V3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
      const targets: { t: V3; name: string }[] = nHeads === 1
        ? [{ t: L.apex, name: "coracoid apex" }]
        : D(heads[0]!.c, L.apex) + D(heads[1]!.c, L.supraglenoid) <= D(heads[1]!.c, L.apex) + D(heads[0]!.c, L.supraglenoid)
          ? [{ t: L.apex, name: "coracoid apex" }, { t: L.supraglenoid, name: "supraglenoid tubercle" }]
          : [{ t: L.supraglenoid, name: "supraglenoid tubercle" }, { t: L.apex, name: "coracoid apex" }];
      // Each head (its own welded component, so no shear between the heads)
      // takes its end's move, faded by smoothstep along the head's length.
      const u = new Float32Array(e.verts * 3);
      const anchored = new Set<number>();
      heads.forEach((h, j) => {
        const tg = targets[j]!;
        const d: V3 = [tg.t[0] - h.c[0], tg.t[1] - h.c[1], tg.t[2] - h.c[2]];
        if (report) report[`${id}:${tg.name}`] = { before: Math.hypot(...d), after: NaN, target: tg.t.map((v) => v.toFixed(3)).join(",") };
        anchored.add(g.comp[h.m[0]!]!);
        for (const i of h.m) {
          const w = 1 - smooth01((h.y1 - P(i)[1]) / (FLEXOR_FADE * h.len));
          u[i * 3] = w * d[0]; u[i * 3 + 1] = w * d[1]; u[i * 3 + 2] = w * d[2];
        }
      });
      finishField(g, u, anchored, pos, e.v0);
      for (let i = 0; i < e.verts; i++) { const k = (e.v0 + i) * 3; pos[k] += u[i * 3]!; pos[k + 1] += u[i * 3 + 1]!; pos[k + 2] += u[i * 3 + 2]!; }
      keepInsideSkin(data, pos, e, skin, sdf);
      if (report) heads.forEach((h, j) => {
        const tg = targets[j]!;
        let best = Infinity;
        for (const i of h.m) best = Math.min(best, D(P(i), tg.t));
        report[`${id}:${tg.name}`]!.after = best;
      });
    }
  }
  return { ...data, positions: pos };
}

/** Pectoralis major insertion back onto the pack's humeral relation (crest of the greater tubercle), carried by U. */
export function reattachPecInsertion(data: MusclesData, packed: MusclesData, arm: ArmChainSeat): MusclesData {
  const pos = new Float32Array(data.positions);
  for (const s of ["l", "r"] as const) {
    const seat = s === "l" ? arm.left : arm.right;
    const e = packed.catalog.find((m) => m.id === `pectoralis_major_${s}`);
    if (!e || !seat.humerusPts.length) continue;
    const H = seat.humerusPts;
    const near = (x: number, y: number, z: number) => { let m = Infinity; for (let i = 0; i < H.length; i += 3) m = Math.min(m, (H[i]! - x) ** 2 + (H[i + 1]! - y) ** 2 + (H[i + 2]! - z) ** 2); return Math.sqrt(m); };
    // Band in the pack, then its displacement to U·pack, spread over the muscle with a fade.
    const band: { i: number; d: V3 }[] = [];
    for (let i = 0; i < e.verts; i++) {
      const k = (e.v0 + i) * 3;
      const x = packed.positions[k]!, y = packed.positions[k + 1]!, z = packed.positions[k + 2]!;
      if (near(x, y, z) > PEC_BAND_M) continue;
      const q = applyAffine(seat.U, x, y, z);
      band.push({ i, d: [q[0] - pos[k]!, q[1] - pos[k + 1]!, q[2] - pos[k + 2]!] });
    }
    if (!band.length) continue;
    const s2 = 2 * 0.006 ** 2;
    for (let j = 0; j < e.verts; j++) {
      const kj = (e.v0 + j) * 3;
      let dmin = Infinity, ws = 0; const u: V3 = [0, 0, 0];
      for (const b of band) {
        const kb = (e.v0 + b.i) * 3;
        const r2 = (pos[kj]! - pos[kb]!) ** 2 + (pos[kj + 1]! - pos[kb + 1]!) ** 2 + (pos[kj + 2]! - pos[kb + 2]!) ** 2;
        dmin = Math.min(dmin, r2);
        const w = Math.exp(-r2 / s2) + 1e-12;
        ws += w; u[0] += w * b.d[0]; u[1] += w * b.d[1]; u[2] += w * b.d[2];
      }
      const f = 1 - smooth01(Math.sqrt(dmin) / PEC_FADE_M);
      if (f <= 0) continue;
      pos[kj] += (f * u[0]) / ws; pos[kj + 1] += (f * u[1]) / ws; pos[kj + 2] += (f * u[2]) / ws;
    }
  }
  return { ...data, positions: pos };
}
