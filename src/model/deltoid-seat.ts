/**
 * Deltoid seated from the official pack onto the seated girdle (display only;
 * the official BodyParts3D deltoid, only moved).
 *
 * The older chain carried the deltoid through the arm chain's cap fade
 * (232 -> 168 cm³), the shoulder-cap radial squeeze (-> 100) and the scapula
 * follow (-> 58): origin and insertion were moved by different amounts, so
 * the muscle was crushed by 75 %. Here it is taken straight from the pack
 * (the official BP3D male deltoid, 232 cm³, inside the female MRI range:
 * Vidt et al. 2012, J Biomech 45:334, MRI, women ≥ 65 y: 243.2 ± 47.2 cm³;
 * young adults carry 16.5 % more upper-limb muscle) and follows
 * its bones the way the pack attaches it:
 *  - every vertex follows the rigid pack -> seated motion of the humerus and
 *    of the scapula (least-squares fits of the bone meshes, exact here),
 *    blended by soft-min of its pack distance to each (λ DELTOID_BLEND_M);
 *  - the clavicular origin (pack verts within DELTOID_CLAV_BAND_M of the pack
 *    clavicle; Gray 1918: "anterior border and upper surface of the lateral
 *    third of the clavicle") is put back on the seated clavicle at its pack
 *    distance; that shift (Gaussian-smoothed over the band) is carried by the
 *    clavicle's own soft-min weight, so the clavicular part slides with it;
 *  - the 1 mm skin push of arm-flexor-seat (the pack deltoid rises 10-20 mm
 *    through the MH skin over the acromion);
 *  - volume back where the skin leaves room: each skin column is thickened
 *    outward (outer face toward the skin, inner face kept), by at most
 *    DELTOID_ROOM_SHARE of the room above DELTOID_ROOM_MARGIN_M, one factor
 *    per muscle solved for the pack volume; then the skin push again.
 */
import type { MusclesData } from "./bp3d-muscles.ts";
import type { SkeletonData } from "./bp3d-bones.ts";
import type { MakeHumanSkinData } from "./mh-skin.ts";
import { makeMeshSdf } from "./mesh-sdf.ts";
import { makePointGrid } from "./point-grid.ts";
import { keepInsideSkin, meshGraph } from "./arm-flexor-seat.ts";
import { meshVolume } from "./shoulder-contour.ts";

type V3 = [number, number, number];
export const DELTOID_BLEND_M = 0.02;
export const DELTOID_CLAV_BAND_M = 0.006;
export const DELTOID_CLAV_SMOOTH_M = 0.012;

export type BoneMotion = { m: number[]; t: V3; c: V3; err: number };

/** Least-squares affine fit of a bone's pack vertices onto its seated vertices (same mesh). */
export function boneMotion(packed: SkeletonData, seated: SkeletonData, english: string): BoneMotion | null {
  const a = packed.catalog.find((x) => x.english === english), b = seated.catalog.find((x) => x.english === english);
  if (!a || !b || a.verts !== b.verts || a.verts < 4) return null;
  const P = packed.positions, Q = seated.positions, n = a.verts;
  const mp: V3 = [0, 0, 0], mq: V3 = [0, 0, 0];
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) { mp[k] += P[(a.v0 + i) * 3 + k]! / n; mq[k] += Q[(b.v0 + i) * 3 + k]! / n; }
  const S = new Array(9).fill(0), T = new Array(9).fill(0);
  for (let i = 0; i < n; i++) {
    const p = [0, 1, 2].map((k) => P[(a.v0 + i) * 3 + k]! - mp[k]!), q = [0, 1, 2].map((k) => Q[(b.v0 + i) * 3 + k]! - mq[k]!);
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) { S[r * 3 + c] += p[r]! * p[c]!; T[r * 3 + c] += q[r]! * p[c]!; }
  }
  const [a0, a1, a2, a3, a4, a5, a6, a7, a8] = S as number[];
  const d = a0! * (a4! * a8! - a5! * a7!) - a1! * (a3! * a8! - a5! * a6!) + a2! * (a3! * a7! - a4! * a6!);
  if (Math.abs(d) < 1e-18) return null;
  const Si = [(a4! * a8! - a5! * a7!) / d, (a2! * a7! - a1! * a8!) / d, (a1! * a5! - a2! * a4!) / d, (a5! * a6! - a3! * a8!) / d, (a0! * a8! - a2! * a6!) / d, (a2! * a3! - a0! * a5!) / d, (a3! * a7! - a4! * a6!) / d, (a1! * a6! - a0! * a7!) / d, (a0! * a4! - a1! * a3!) / d];
  const m = new Array(9).fill(0);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) for (let k = 0; k < 3; k++) m[r * 3 + c] += T[r * 3 + k] * Si[k * 3 + c]!;
  const mo: BoneMotion = { m, t: mq, c: mp, err: 0 };
  for (let i = 0; i < n; i++) {
    const q = moveBy(mo, P[(a.v0 + i) * 3]!, P[(a.v0 + i) * 3 + 1]!, P[(a.v0 + i) * 3 + 2]!);
    for (let k = 0; k < 3; k++) mo.err = Math.max(mo.err, Math.abs(q[k]! - Q[(b.v0 + i) * 3 + k]!));
  }
  return mo;
}
export function moveBy(b: BoneMotion, x: number, y: number, z: number): V3 {
  const u = x - b.c[0], v = y - b.c[1], w = z - b.c[2], m = b.m;
  return [m[0]! * u + m[1]! * v + m[2]! * w + b.t[0], m[3]! * u + m[4]! * v + m[5]! * w + b.t[1], m[6]! * u + m[7]! * v + m[8]! * w + b.t[2]];
}
function bonePts(S: SkeletonData, english: string, step = 1) {
  const b = S.catalog.find((x) => x.english === english);
  const o: number[] = [];
  if (!b) return o;
  for (let i = 0; i < b.verts; i += step) o.push(S.positions[(b.v0 + i) * 3]!, S.positions[(b.v0 + i) * 3 + 1]!, S.positions[(b.v0 + i) * 3 + 2]!);
  return o;
}

export type DeltoidReport = Record<string, { volPack: number; volFollow: number; volPushed: number; volAfter: number; clavGap: number; clavBand: number }>;

export function seatDeltoid(data: MusclesData, packed: MusclesData, bonesPacked: SkeletonData, bones: SkeletonData, skin: MakeHumanSkinData, report?: DeltoidReport): MusclesData {
  const pos = new Float32Array(data.positions);
  const sdf = makeMeshSdf(skin.positions, skin.indices, skin.normals, 0.01);
  for (const [s, side] of [["l", "left"], ["r", "right"]] as const) {
    const e = packed.catalog.find((m) => m.id === `deltoid_${s}`);
    const H = boneMotion(bonesPacked, bones, `${side} humerus`), Sc = boneMotion(bonesPacked, bones, `${side} scapula`);
    if (!e || !H || !Sc) continue;
    const gH = makePointGrid(bonePts(bonesPacked, `${side} humerus`), 0.01), gS = makePointGrid(bonePts(bonesPacked, `${side} scapula`), 0.01);
    const clavP = bonePts(bonesPacked, `${side} clavicle`), clavF = bonePts(bones, `${side} clavicle`, 2);
    const gC = makePointGrid(clavP, 0.01);
    const W = packed.positions;
    const g = meshGraph(packed, e, W as Float32Array);
    const q = new Float32Array(e.verts * 3);
    const dClav = new Float32Array(e.verts), wClav = new Float32Array(e.verts);
    for (let i = 0; i < e.verts; i++) {
      const k = (e.v0 + i) * 3, x = W[k]!, y = W[k + 1]!, z = W[k + 2]!;
      const dh = gH.nearest(x, y, z, 0.5), ds = gS.nearest(x, y, z, 0.5), dm = Math.min(dh, ds);
      const wh = Math.exp(-(dh - dm) / DELTOID_BLEND_M), ws = Math.exp(-(ds - dm) / DELTOID_BLEND_M);
      const a = moveBy(H, x, y, z), b = moveBy(Sc, x, y, z);
      for (let j = 0; j < 3; j++) q[i * 3 + j] = (wh * a[j]! + ws * b[j]!) / (wh + ws);
      dClav[i] = gC.nearest(x, y, z, 0.3);
      const m3 = Math.min(dm, dClav[i]!), wc = Math.exp(-(dClav[i]! - m3) / DELTOID_BLEND_M);
      wClav[i] = wc / (wc + Math.exp(-(dh - m3) / DELTOID_BLEND_M) + Math.exp(-(ds - m3) / DELTOID_BLEND_M));
    }
    // Clavicular origin back on the seated clavicle at its pack distance.
    const fixed = new Map<number, V3>();
    let gap = 0, band = 0;
    for (let i = 0; i < e.verts; i++) {
      if (g.rep[i] !== i) continue;
      if (dClav[i]! > DELTOID_CLAV_BAND_M) continue;
      const x = q[i * 3]!, y = q[i * 3 + 1]!, z = q[i * 3 + 2]!;
      let best = Infinity, c: V3 = [x, y, z];
      for (let j = 0; j < clavF.length; j += 3) {
        const d2 = (clavF[j]! - x) ** 2 + (clavF[j + 1]! - y) ** 2 + (clavF[j + 2]! - z) ** 2;
        if (d2 < best) { best = d2; c = [clavF[j]!, clavF[j + 1]!, clavF[j + 2]!]; }
      }
      const d = Math.sqrt(best), f = d > 1e-6 ? Math.min(1, dClav[i]! / d) : 0;
      const t: V3 = [c[0] + (x - c[0]) * f, c[1] + (y - c[1]) * f, c[2] + (z - c[2]) * f];
      fixed.set(i, [t[0] - x, t[1] - y, t[2] - z]);
      gap += Math.max(0, d - dClav[i]!); band++;
    }
    // The clavicular part follows the band's shift with a soft-min weight on
    // its pack distance to the clavicle against humerus / scapula (smooth, so
    // no tear where the weight changes); the shift itself is the band's
    // Gaussian average (σ DELTOID_CLAV_SMOOTH_M in the pack): nearest-point
    // targets jump between faces of the bone.
    const ids = [...fixed.keys()].filter((i) => dClav[i]! <= DELTOID_CLAV_BAND_M);
    const u = new Float32Array(e.verts * 3);
    if (ids.length) {
      const s2 = 2 * DELTOID_CLAV_SMOOTH_M ** 2;
      for (let i = 0; i < e.verts; i++) {
        if (g.rep[i] !== i) continue;
        const ki = (e.v0 + i) * 3, x = W[ki]!, y = W[ki + 1]!, z = W[ki + 2]!;
        const wc = wClav[i]!;
        if (wc < 1e-4) continue;
        let ws = 0, best = Infinity, nearest = ids[0]!; const acc: V3 = [0, 0, 0];
        for (const j of ids) {
          const kj = (e.v0 + j) * 3;
          const r2 = (x - W[kj]!) ** 2 + (y - W[kj + 1]!) ** 2 + (z - W[kj + 2]!) ** 2;
          if (r2 < best) { best = r2; nearest = j; }
          const w = Math.exp(-r2 / s2);
          const d = fixed.get(j)!; ws += w; acc[0] += w * d[0]; acc[1] += w * d[1]; acc[2] += w * d[2];
        }
        const d = ws > 1e-9 ? [acc[0] / ws, acc[1] / ws, acc[2] / ws] : fixed.get(nearest)!;
        u[i * 3] = wc * d[0]!; u[i * 3 + 1] = wc * d[1]!; u[i * 3 + 2] = wc * d[2]!;
      }
    }
    for (let i = 0; i < e.verts; i++) {
      const r = g.rep[i]!, k = (e.v0 + i) * 3;
      for (let j = 0; j < 3; j++) pos[k + j] = q[r * 3 + j]! + u[r * 3 + j]!;
    }
    const volFollow = meshVolume(packed, e, pos);
    keepInsideSkin(data, pos, e, skin, sdf);
    const volPushed = meshVolume(packed, e, pos);
    const volPack = meshVolume(packed, e, W as Float32Array);
    for (let round = 0; round < 2; round++) {
      regrowDeltoid(packed, e, g, pos, sdf, volPack);
      keepInsideSkin(data, pos, e, skin, sdf);
    }
    const volAfter = meshVolume(packed, e, pos);
    if (report) report[e.id] = { volPack, volFollow, volPushed, volAfter, clavGap: band ? gap / band : 0, clavBand: band };
  }
  return { ...data, positions: pos };
}

/** Outward room kept free under the skin (skin + a minimal fat layer). */
export const DELTOID_ROOM_MARGIN_M = 0.002;
/** Share of the room under the skin the deltoid may take back. */
export const DELTOID_ROOM_SHARE = 0.5;
const COLUMN_CELL_M = 0.006;
const COLUMN_SIGMA_M = 0.008;

/**
 * Volume back where the skin leaves room: every column (verts sharing a skin
 * point cell) is thickened outward, its outer face moving toward the skin by
 * k · room and its inner face staying (linear in depth), with one k per
 * muscle (≤ DELTOID_ROOM_SHARE) solved for the pack volume.
 */
function regrowDeltoid(data: MusclesData, e: MusclesData["catalog"][number], g: ReturnType<typeof meshGraph>, pos: Float32Array, sdf: ReturnType<typeof makeMeshSdf>, target: number): number {
  const n = e.verts;
  const dep = new Float32Array(n), nrm = new Float32Array(n * 3), qs = new Float32Array(n * 3);
  const ok = new Uint8Array(n);
  const cells = new Map<string, { out: number; inn: number; x: number; y: number; z: number; c: number }>();
  const key = (x: number, y: number, z: number) => `${Math.floor(x / COLUMN_CELL_M)},${Math.floor(y / COLUMN_CELL_M)},${Math.floor(z / COLUMN_CELL_M)}`;
  for (let i = 0; i < n; i++) {
    if (g.rep[i] !== i) continue;
    const k = (e.v0 + i) * 3;
    const h = sdf(pos[k]!, pos[k + 1]!, pos[k + 2]!);
    if (!Number.isFinite(h.d) || h.d > 0) continue;
    ok[i] = 1; dep[i] = -h.d;
    nrm[i * 3] = h.nx; nrm[i * 3 + 1] = h.ny; nrm[i * 3 + 2] = h.nz;
    qs[i * 3] = h.qx; qs[i * 3 + 1] = h.qy; qs[i * 3 + 2] = h.qz;
    const kk = key(h.qx, h.qy, h.qz);
    const c = cells.get(kk);
    if (!c) cells.set(kk, { out: -h.d, inn: -h.d, x: h.qx, y: h.qy, z: h.qz, c: 1 });
    else { c.out = Math.min(c.out, -h.d); c.inn = Math.max(c.inn, -h.d); }
  }
  const list = [...cells.values()];
  const room = new Float32Array(n), phi = new Float32Array(n);
  const s2 = 2 * COLUMN_SIGMA_M ** 2;
  for (let i = 0; i < n; i++) {
    if (!ok[i]) continue;
    const qx = qs[i * 3]!, qy = qs[i * 3 + 1]!, qz = qs[i * 3 + 2]!;
    let ws = 0, o = 0, inn = 0;
    for (const c of list) {
      const r2 = (c.x - qx) ** 2 + (c.y - qy) ** 2 + (c.z - qz) ** 2;
      if (r2 > 9 * s2) continue;
      const w = Math.exp(-r2 / s2); ws += w; o += w * c.out; inn += w * c.inn;
    }
    if (ws < 1e-9) continue;
    o /= ws; inn /= ws;
    room[i] = Math.max(0, o - DELTOID_ROOM_MARGIN_M);
    phi[i] = inn - o > 1e-4 ? Math.max(0, Math.min(1, (inn - dep[i]!) / (inn - o))) : 1;
  }
  const base = pos.slice(e.v0 * 3, (e.v0 + n) * 3);
  const apply = (k: number) => {
    for (let i = 0; i < n; i++) {
      const r = g.rep[i]!, o = (e.v0 + i) * 3, m = k * room[r]! * phi[r]!;
      for (let d = 0; d < 3; d++) pos[o + d] = base[i * 3 + d]! + m * nrm[r * 3 + d]!;
    }
  };
  const vol = (k: number) => { apply(k); return meshVolume(data, e, pos); };
  const v0 = meshVolume(data, e, pos);
  if (v0 >= target) { apply(0); return v0; }
  const vMax = vol(DELTOID_ROOM_SHARE);
  if (vMax <= target) return vMax;
  let lo = 0, hi = DELTOID_ROOM_SHARE;
  for (let it = 0; it < 12; it++) { const mid = (lo + hi) / 2; if (vol(mid) < target) lo = mid; else hi = mid; }
  return vol(hi);
}
