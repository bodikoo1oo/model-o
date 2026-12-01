/**
 * Sternocleidomastoid ends on their official attachments, the whole muscle
 * inside the skin.
 *
 * Attachments (textbook, muscle-attachments.ts; Standring, Gray's Anatomy
 * 42e): sternal head on the anterior surface of the manubrium, clavicular
 * head on the superior surface of the medial third of the clavicle,
 * insertion on the lateral surface of the mastoid process (and the lateral
 * half of the superior nuchal line). The BodyParts3D 4.0 mesh is seated by
 * the regional pack fit and the neck fields: its clavicular head stood
 * 7-11 mm above/in front of the seated clavicle and its mastoid end 8-9 mm
 * lateral of the seated temporal bone, both outside the skin by up to 14 mm.
 *
 * Each end is pulled to SCM_ATTACH_GAP_M from its bone (closest bone point
 * of the end band), spread over the muscle by a Gaussian field and faded
 * out along the belly over SCM_END_FADE_M, so the belly under the neck
 * shell keeps its place; then what is still shallower than
 * SCM_SKIN_FLOOR_M goes in along the skin normal.
 */
import type { MusclesData } from "./bp3d-muscles.ts";
import type { SkeletonData } from "./bp3d-bones.ts";
import type { MakeHumanSkinData } from "./mh-skin.ts";
import { closestSkin, skinGrid } from "./neck-girth-field.ts";

/** Muscle end → bone surface after the seat (m). */
export const SCM_ATTACH_GAP_M = 0.0015;
/** Height of the end band whose closest bone point sets the pull (m). */
export const SCM_END_BAND_M = 0.008;
/** Along-belly fade of the end pull: full within 10 mm of the end band,
 *  none beyond this distance (m). */
export const SCM_END_FADE_M = 0.045;
const SCM_PULL_PASSES = 4;
/** No SCM vertex shallower than this under the skin (m). */
export const SCM_SKIN_FLOOR_M = 0.0005;
/** Mastoid process: the part of the temporal bone below this height above
 *  its lowest point and behind its mid AP (m). */
const MASTOID_H_M = 0.03;

export const SCM_RE = /^sternocleidomastoid_(l|r)$/;

type Pts = { p: Float32Array; n: number; cell: number; map: Map<string, number[]> };

function bonePts(bones: SkeletonData, pick: (name: string) => boolean, keep?: (x: number, y: number, z: number) => boolean): Pts {
  const out: number[] = [];
  for (const b of bones.catalog) {
    if (!pick(b.english ?? "")) continue;
    for (let i = 0; i < b.verts; i++) {
      const s = (b.v0 + i) * 3, x = bones.positions[s], y = bones.positions[s + 1], z = bones.positions[s + 2];
      if (!keep || keep(x, y, z)) out.push(x, y, z);
    }
  }
  const p = new Float32Array(out), cell = 0.006, map = new Map<string, number[]>();
  for (let i = 0; i < p.length / 3; i++) {
    const key = `${Math.floor(p[i * 3] / cell)},${Math.floor(p[i * 3 + 1] / cell)},${Math.floor(p[i * 3 + 2] / cell)}`;
    const v = map.get(key);
    if (v) v.push(i); else map.set(key, [i]);
  }
  return { p, n: p.length / 3, cell, map };
}

/** Closest bone vertex (within 5 cells = 30 mm). */
export function closestBone(b: Pts, x: number, y: number, z: number): { q: [number, number, number]; d: number } | null {
  const a = Math.floor(x / b.cell), c = Math.floor(y / b.cell), e = Math.floor(z / b.cell);
  for (let r = 1; r <= 5; r++) {
    let best = Infinity, bi = -1;
    for (let i = a - r; i <= a + r; i++) for (let j = c - r; j <= c + r; j++) for (let l = e - r; l <= e + r; l++) {
      for (const k of b.map.get(`${i},${j},${l}`) ?? []) {
        const d = (b.p[k * 3] - x) ** 2 + (b.p[k * 3 + 1] - y) ** 2 + (b.p[k * 3 + 2] - z) ** 2;
        if (d < best) { best = d; bi = k; }
      }
    }
    if (bi >= 0 && Math.sqrt(best) <= r * b.cell) return { q: [b.p[bi * 3], b.p[bi * 3 + 1], b.p[bi * 3 + 2]], d: Math.sqrt(best) };
  }
  return null;
}

export function scmAttachmentBones(bones: SkeletonData, side: "l" | "r") {
  const s = side === "l" ? "left" : "right";
  const temporal = bones.catalog.find((b) => b.english === `${s} temporal bone`);
  let ymin = Infinity, zmin = Infinity, zmax = -Infinity;
  if (temporal) for (let i = 0; i < temporal.verts; i++) {
    const k = (temporal.v0 + i) * 3;
    ymin = Math.min(ymin, bones.positions[k + 1]);
    zmin = Math.min(zmin, bones.positions[k + 2]);
    zmax = Math.max(zmax, bones.positions[k + 2]);
  }
  return {
    manubrium: bonePts(bones, (n) => n === "manubrium"),
    clavicle: bonePts(bones, (n) => n === `${s} clavicle`),
    mastoid: bonePts(bones, (n) => n === `${s} temporal bone`, (_x, y, z) => y < ymin + MASTOID_H_M && z < (zmin + zmax) / 2),
  };
}

/** End bands of one SCM mesh: sternal / clavicular head (lowest band,
 *  split at the head's mid |x|) and the mastoid end (top band). */
export function scmEnds(P: Float32Array, v0: number, N: number) {
  let ylo = Infinity, yhi = -Infinity;
  for (let i = 0; i < N; i++) { const y = P[(v0 + i) * 3 + 1]; ylo = Math.min(ylo, y); yhi = Math.max(yhi, y); }
  // Clavicular head: the lowest band of the lateral part (|x| beyond the
  // manubrium's notch half-width + 4 mm).
  const SPLIT = 0.022;
  let ylc = Infinity;
  for (let i = 0; i < N; i++) { const s = (v0 + i) * 3; if (Math.abs(P[s]) > SPLIT + 0.006) ylc = Math.min(ylc, P[s + 1]); }
  const sternal: number[] = [], clavicular: number[] = [], mastoid: number[] = [];
  for (let i = 0; i < N; i++) {
    const s = (v0 + i) * 3, ax = Math.abs(P[s]), y = P[s + 1];
    if (ax <= SPLIT && y < ylo + SCM_END_BAND_M) sternal.push(i);
    else if (ax > SPLIT && y < ylc + SCM_END_BAND_M) clavicular.push(i);
    if (y > yhi - SCM_END_BAND_M) mastoid.push(i);
  }
  return { sternal, clavicular, mastoid, ylo, yhi };
}

function smooth01(t: number): number { const u = Math.min(1, Math.max(0, t)); return u * u * (3 - 2 * u); }

export function seatSternocleidomastoid(data: MusclesData, bones: SkeletonData | null | undefined, skin: MakeHumanSkinData | null | undefined): MusclesData {
  if (!bones || !skin) return data;
  const mus = data.catalog.filter((m) => SCM_RE.test(m.id));
  if (!mus.length) return data;
  const positions = data.positions.slice();
  const g = skinGrid(skin, 1.2, 1.62);
  for (const m of mus) {
    const side = m.id.endsWith("_l") ? "l" : "r";
    const B = scmAttachmentBones(bones, side);
    const N = m.verts;
    const E = scmEnds(positions, m.v0, N);
    for (let pass = 0; pass < SCM_PULL_PASSES; pass++) {
      // 1. End pull: per end-band vertex to SCM_ATTACH_GAP_M off its bone.
      const pull = new Float32Array(N * 3), has = new Uint8Array(N);
      const ends: [number[], ReturnType<typeof bonePts>][] = [[E.sternal, B.manubrium], [E.clavicular, B.clavicle], [E.mastoid, B.mastoid]];
      for (const [ids, bone] of ends) {
        if (!bone.n) continue;
        for (const i of ids) {
          const s = (m.v0 + i) * 3;
          const h = closestBone(bone, positions[s], positions[s + 1], positions[s + 2]);
          if (!h || h.d <= SCM_ATTACH_GAP_M) { has[i] = 1; continue; }
          const f = 1 - SCM_ATTACH_GAP_M / h.d;
          for (let d = 0; d < 3; d++) pull[i * 3 + d] = (h.q[d] - positions[s + d]) * f;
          has[i] = 1;
        }
      }
      // Spread: Gaussian field of the end pulls (the end bands only), faded
      // with the distance to the nearest end band.
      const anchor: number[] = [];
      for (let i = 0; i < N; i++) if (has[i]) anchor.push(i);
      if (anchor.length) {
        const cell = 0.01, hash = new Map<string, number[]>();
        for (const i of anchor) {
          const s = (m.v0 + i) * 3;
          const key = `${Math.floor(positions[s] / cell)},${Math.floor(positions[s + 1] / cell)},${Math.floor(positions[s + 2] / cell)}`;
          const v = hash.get(key);
          if (v) v.push(i); else hash.set(key, [i]);
        }
        const sig2 = 2 * 0.006 * 0.006, R = Math.ceil(SCM_END_FADE_M / cell);
        const out = new Float32Array(N * 3);
        for (let i = 0; i < N; i++) {
          const s = (m.v0 + i) * 3, x = positions[s], y = positions[s + 1], z = positions[s + 2];
          const a = Math.floor(x / cell), b = Math.floor(y / cell), c = Math.floor(z / cell);
          let w = 0, ox = 0, oy = 0, oz = 0, dmin = Infinity;
          for (let ii = a - R; ii <= a + R; ii++) for (let jj = b - R; jj <= b + R; jj++) for (let ll = c - R; ll <= c + R; ll++) {
            for (const j of hash.get(`${ii},${jj},${ll}`) ?? []) {
              const t = (m.v0 + j) * 3;
              const d2 = (positions[t] - x) ** 2 + (positions[t + 1] - y) ** 2 + (positions[t + 2] - z) ** 2;
              if (d2 < dmin) dmin = d2;
              const e = Math.exp(-d2 / sig2) + 1e-30;
              w += e; ox += e * pull[j * 3]; oy += e * pull[j * 3 + 1]; oz += e * pull[j * 3 + 2];
            }
          }
          if (!w) continue;
          // Nearest-anchor weighting falls to a plain average far away; the
          // fade then takes it to zero along the belly.
          const fade = 1 - smooth01((Math.sqrt(dmin) - 0.01) / (SCM_END_FADE_M - 0.01));
          out[i * 3] = (ox / w) * fade; out[i * 3 + 1] = (oy / w) * fade; out[i * 3 + 2] = (oz / w) * fade;
        }
        for (let i = 0; i < N; i++) for (let d = 0; d < 3; d++) positions[(m.v0 + i) * 3 + d] += out[i * 3 + d];
      }
    }
    // 2. Inside the skin: what the end pull leaves shallower than
    //    SCM_SKIN_FLOOR_M goes in along the skin normal (a sub-mm to
    //    few-mm move on the outer face; a smoothed walk-in dragged the
    //    clavicular head off the clavicle and folded the belly).
    const needAt = (floor: number) => {
      const need = new Float32Array(N * 3);
      let any = false;
      for (let i = 0; i < N; i++) {
        const s = (m.v0 + i) * 3;
        const h = closestSkin(g, positions[s], positions[s + 1], positions[s + 2]);
        if (!h) continue;
        const dep = (h.q[0] - positions[s]) * h.n[0] + (h.q[1] - positions[s + 1]) * h.n[1] + (h.q[2] - positions[s + 2]) * h.n[2];
        if (dep >= floor) continue;
        any = true;
        for (let d = 0; d < 3; d++) need[i * 3 + d] = -(floor - dep) * h.n[d];
      }
      return any ? need : null;
    };
    const rest = needAt(SCM_SKIN_FLOOR_M);
    if (rest) for (let i = 0; i < N * 3; i++) positions[m.v0 * 3 + i] += rest[i];
  }
  return { ...data, positions };
}
