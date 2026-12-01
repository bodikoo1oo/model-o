/**
 * Official BodyParts3D costal cartilages 1–7 (CC BY 4.0, packed in the raw
 * skeleton frame by scripts/build-bp3d-costal-cartilage.py) carried onto
 * the seated skeleton.
 *
 * The runtime seats move the ribs and the sternum non-rigidly (spine chain,
 * rib field, skin seat). Each cartilage vertex takes the seated − raw
 * motion of the bones it joins, as rigid raw→seated fits (Horn): the end
 * of its rib (rib vertices within 15 mm of the cartilage) and the sternum
 * (the three parts weighted 1/(d² + ε²)², ε 0.5 mm), mixed linearly by the
 * share of the vertex's raw surface distance to the two ends. A vertex on the rib end moves with the rib end,
 * one on the sternal facet with the sternum, so the cartilage continues
 * its rib with no gap, and lengthens evenly where the rib field moved the
 * rib end away from the sternum. Vertices are only moved.
 */
import type { OrgansData, OrgansMeta, OrganCatalogEntry } from "./hra-organs.ts";
import { parseHraOrgans } from "./hra-organs.ts";
import type { SkeletonData } from "./bp3d-bones.ts";
import { makeMeshSdf } from "./mesh-sdf.ts";
import { rigidFit } from "./psoas-seat.ts";

export const COSTAL_CARTILAGE_URL = "/cartilage/costal.bin";
export const COSTAL_CARTILAGE_META_URL = "/cartilage/costal.meta.json";
/** Blend between the three sternal parts (m): a junction vertex follows the part it is on. */
export const STERNAL_EPS_M = 0.0005;
/** Share of the cartilage at each end that moves wholly with that end. */
export const END_HOLD = 0.05;
/** Rib vertices within this of the cartilage define the rib end it moves with (m). */
export const RIB_END_M = 0.015;
/** Fade of the rib's non-rigid residual away from the rib surface (m). */
export const CONTACT_SIGMA_M = 0.003;

type V3 = [number, number, number];
export const STERNAL_PARTS = ["manubrium", "body of sternum", "xiphoid process"] as const;

export type CostalEntry = OrganCatalogEntry & { rib: string };

let cached: Promise<OrgansData> | null = null;
export function loadCostalCartilage(binUrl = COSTAL_CARTILAGE_URL, metaUrl = COSTAL_CARTILAGE_META_URL): Promise<OrgansData> {
  if (!cached) {
    cached = Promise.all([fetch(binUrl), fetch(metaUrl)]).then(async ([b, m]) => {
      if (!b.ok || !m.ok) throw new Error(`costal cartilage fetch ${b.status}/${m.status}`);
      return parseHraOrgans(await b.arrayBuffer(), (await m.json()) as OrgansMeta);
    });
  }
  return cached;
}

type BonePair = { raw: Float32Array; seated: Float32Array; n: number; dist: (x: number, y: number, z: number) => number };

function bonePair(rawBones: SkeletonData, bones: SkeletonData, name: string): BonePair | null {
  const r = rawBones.catalog.find((c) => c.english === name), s = bones.catalog.find((c) => c.english === name);
  if (!r || !s || r.verts !== s.verts) return null;
  const raw = rawBones.positions.subarray(r.v0 * 3, (r.v0 + r.verts) * 3);
  // Distance to the raw surface (not to the nearest vertex of the 3.5 mm-decimated mesh).
  const sdf = makeMeshSdf(raw, rawBones.indices.subarray(r.i0, r.i0 + r.indices), new Float32Array(raw.length), 0.005);
  return { raw, seated: bones.positions.subarray(s.v0 * 3, (s.v0 + s.verts) * 3), n: r.verts, dist: (x, y, z) => Math.min(Math.abs(sdf(x, y, z, 12).d), 1) };
}

/** Nearest distance² and Shepard displacement (8 nearest raw vertices) of one bone at p. */
function boneDisp(b: BonePair, x: number, y: number, z: number): { d2: number; d: [number, number, number] } {
  const K = 8, bi: number[] = [], bd: number[] = [];
  for (let i = 0; i < b.n; i++) {
    const dx = b.raw[i * 3]! - x, dy = b.raw[i * 3 + 1]! - y, dz = b.raw[i * 3 + 2]! - z, q = dx * dx + dy * dy + dz * dz;
    if (bd.length === K && q >= bd[K - 1]!) continue;
    let j = bd.length < K ? bd.length : K - 1;
    while (j > 0 && bd[j - 1]! > q) { if (j < K) { bd[j] = bd[j - 1]!; bi[j] = bi[j - 1]!; } j--; }
    bd[j] = q; bi[j] = i;
  }
  const d: [number, number, number] = [0, 0, 0];
  let ws = 0;
  for (let k = 0; k < bi.length; k++) {
    const w = 1 / (bd[k]! + 4e-6) ** 2, i = bi[k]! * 3; ws += w;
    for (let c = 0; c < 3; c++) d[c] += w * (b.seated[i + c]! - b.raw[i + c]!);
  }
  for (let c = 0; c < 3; c++) d[c] /= ws;
  return { d2: bd[0]!, d };
}

export function seatCostalCartilage(raw: OrgansData, rawBones: SkeletonData, bones: SkeletonData): OrgansData {
  const positions = new Float32Array(raw.positions);
  const sternum = STERNAL_PARTS.map((n) => bonePair(rawBones, bones, n)).filter((b): b is BonePair => !!b);
  const sternumFits = sternum.map((b) => rigidFit(b.raw, b.seated, b.n));
  for (const e of raw.catalog as CostalEntry[]) {
    const rib = bonePair(rawBones, bones, e.rib);
    // The rib end it continues: rigid raw→seated fit of the rib vertices within RIB_END_M of the cartilage.
    let ribFit: ((p: V3) => V3) | null = null;
    if (rib) {
      const A: number[] = [], B: number[] = [];
      for (let i = 0; i < rib.n; i++) {
        let near = false;
        for (let j = 0; j < e.verts && !near; j += 3) {
          const o = (e.v0 + j) * 3;
          near = (rib.raw[i * 3]! - raw.positions[o]!) ** 2 + (rib.raw[i * 3 + 1]! - raw.positions[o + 1]!) ** 2 + (rib.raw[i * 3 + 2]! - raw.positions[o + 2]!) ** 2 < RIB_END_M ** 2;
        }
        if (near) for (let c = 0; c < 3; c++) { A.push(rib.raw[i * 3 + c]!); B.push(rib.seated[i * 3 + c]!); }
      }
      if (A.length >= 9) ribFit = rigidFit(A, B, A.length / 3);
    }
    const T = new Float64Array(e.verts), QS: V3[] = [], QR: V3[] = [];
    for (let i = 0; i < e.verts; i++) {
      const o = (e.v0 + i) * 3, p: V3 = [raw.positions[o]!, raw.positions[o + 1]!, raw.positions[o + 2]!];
      // Sternal end: the three parts' rigid motions, each weighted by closeness (seated up to 2 mm apart).
      let W = 0, dSt = Infinity; const Qs: V3 = [0, 0, 0];
      sternum.forEach((b, k) => {
        const ds = b.dist(...p), w = 1 / (ds * ds + STERNAL_EPS_M ** 2) ** 2, q = sternumFits[k]!(p);
        dSt = Math.min(dSt, ds); W += w; for (let c = 0; c < 3; c++) Qs[c] += w * q[c]!;
      });
      for (let c = 0; c < 3; c++) Qs[c] /= W || 1;
      QS.push(Qs);
      if (!rib || !ribFit) { QR.push(Qs); T[i] = 0; continue; }
      const dRib = rib.dist(...p), qr = ribFit(p);
      // On the rib end itself follow the rib's own (non-rigid) seat, fading out over CONTACT_SIGMA_M.
      const g = Math.exp(-(dRib * dRib) / (2 * CONTACT_SIGMA_M ** 2));
      if (g > 1e-3) { const nr = boneDisp(rib, ...p).d; for (let c = 0; c < 3; c++) qr[c] = qr[c]! + g * (p[c]! + nr[c]! - qr[c]!); }
      QR.push(qr);
      T[i] = Math.min(1, Math.max(0, (dSt / (dRib + dSt + 1e-9) - END_HOLD) / (1 - 2 * END_HOLD)));
    }
    // Along the cartilage the mix is linear in the share of distance to the
    // two ends; each end's last END_HOLD moves wholly with it.
    for (let i = 0; i < e.verts; i++) {
      const o = (e.v0 + i) * 3, t = T[i]!;
      for (let c = 0; c < 3; c++) positions[o + c] = t * QR[i]![c]! + (1 - t) * QS[i]![c]!;
    }
  }
  return { ...raw, positions };
}

/** One OrgansData with b's meshes after a's (indices stay mesh-local). */
export function concatOrgans(a: OrgansData, b: OrgansData): OrgansData {
  const nv = a.positions.length / 3, ni = a.indices.length;
  const positions = new Float32Array(a.positions.length + b.positions.length);
  positions.set(a.positions); positions.set(b.positions, a.positions.length);
  const indices = new Uint16Array(ni + b.indices.length);
  indices.set(a.indices); indices.set(b.indices, ni);
  const catalog = [...a.catalog, ...b.catalog.map((e) => ({ ...e, v0: e.v0 + nv, i0: e.i0 + ni }))];
  return { ...a, positions, indices, catalog, ymin: Math.min(a.ymin, b.ymin), ymax: Math.max(a.ymax, b.ymax) };
}

/**
 * Muscle-only view (muscles on; bones, skin and fat off): the costal
 * cartilages are not drawn. Pectoralis major arises from the sternum and
 * cartilages 1–6 and covers them, the intercostals fill the spaces below;
 * but the official BodyParts3D pectoralis (after the muscle seats) ends
 * ~1 cm lateral to the sternocostal joints and the seated chest wall stands
 * in front of the sheets there (sternum front 0.124 m, pectoralis ≤ 0.100 m,
 * cartilage 6 up to 0.179 m), so white bars showed on the muscle layer. In
 * every view with bones, skin or fat on they are drawn as before.
 */
export function costalHiddenInMuscleView(opts: { musclesOn: boolean; bonesOn: boolean; skinOn: boolean; fatOn: boolean }): boolean {
  return opts.musclesOn && !opts.bonesOn && !opts.skinOn && !opts.fatOn;
}
export const isCostalCartilageId = (id: string) => /^costal_cartilage_\d+_[lr]$/.test(id);
