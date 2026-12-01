/**
 * Pharynx and prevertebral muscles in front of the seated cervical spine.
 *
 * The BodyParts3D constrictors stood 13 mm inside the C4–C6 bodies already
 * in the pack and, carried by the spine field, 16–26 mm behind the seated
 * body fronts (shot neck3); longus colli / capitis lay inside the bodies
 * too. In the neck the posterior pharyngeal wall lies in front of the
 * prevertebral fascia, longus colli / capitis and the bodies, with only the
 * prevertebral soft tissue between the body cortex and the air column:
 * female CT means C2 3.9, C3 4.6, C4 8.9, C5 12.8, C6 13.3, C7 10.9 mm
 * (JAAOS Glob Res Rev 2020;4(4):e19.00093, Table 3, PMC7188264).
 *
 *  1. Longus colli / capitis: a smooth z field (per 1 mm height, Gaussian
 *     over 5 mm plus the smoothed upper envelope of the residual) puts each
 *     muscle's posterior face on the anterior bone surface under it, faded
 *     to 0 above the atlas (capitis insertion on the basiocciput).
 *  2. Pharyngeal muscles (constrictors, palato-, salpingo-, stylopharyngeus):
 *     the posterior wall moves with its midline outer face onto the body
 *     front + 0.5 mm fascia (forward or back); in 4 mm x bins it is lifted
 *     further where that would leave it behind the bone or the longus
 *     there (drape: upper envelope of parabolas, 2 mm sag over 4 mm). The
 *     wall is scaled (≥ 0.3) so its midline inner face lands on the body
 *     front + the cited mean thickness (kept as thick as the pack where the
 *     band allows), never closer than 0.5 mm mucosa to the larynx behind
 *     which it runs. Material ahead of the wall (palatopharyngeus, lateral
 *     walls around the piriform recesses) is compressed per (x, y) column
 *     between the wall and the larynx posterior surface. Faded to 0 above
 *     the atlas (skull base attachments).
 *  3. Cervical oesophagus (C6 down): see seatCervicalEsophagus.
 *
 * C4/C5: the larynx (BodyParts3D male, 29 mm AP at C5, capped under the
 * MakeHuman female throat skin) stands only 2–4 mm in front of the bodies
 * (spine-seat PHARYNX_WALL_ROOM_M); there the wall fills that room and the
 * cited thickness is not reached.
 */
import type { SkeletonData } from "./bp3d-bones.ts";
import type { MusclesData } from "./bp3d-muscles.ts";
import type { OrgansData } from "./hra-organs.ts";
import { PREVERTEBRAL_F_M } from "./cervical-fairing.ts";

export const PHARYNX_RE = /^(superior|middle|inferior)_pharyngeal_constrictor_[lr]$|^(palatopharyngeus|salpingopharyngeus|stylopharyngeus)_[lr]$/;
export const CONSTRICTOR_RE = /^(superior|middle|inferior)_pharyngeal_constrictor_[lr]$/;
export const LONGUS_RE = /^(longus_capitis|longus_colli|vertical_intermediate_part_of_longus_colli|superior_oblique_part_of_longus_colli|inferior_oblique_part_of_longus_colli)_[lr]$/;
export const PREVERTEBRAL_LEVELS = [
  "axis", "third cervical vertebra", "fourth cervical vertebra", "fifth cervical vertebra",
  "sixth cervical vertebra", "seventh cervical vertebra",
] as const;
const VERT_RE = /^(atlas|axis|(third|fourth|fifth|sixth|seventh) cervical vertebra|first thoracic vertebra)$/;
/** Gap kept in front of bone / longus (prevertebral fascia), m. */
export const PREVERTEBRAL_FASCIA_M = 0.0005;
/** Mucosa between the posterior wall and the larynx behind it, m. */
export const PHARYNX_MUCOSA_M = 0.0005;
/** Thinnest the posterior wall may be squeezed to (fraction). */
const MIN_SCALE = 0.3;
const FIELD_SIGMA_M = 0.005;
const FADE_M = 0.015;
/** Height smoothing of the wall thickness (follows the larynx steps), mm. */
const INNER_SIGMA_MM = 2.5;
/** Depth behind a vertebra's most anterior point still taken as its front. */
const BODY_DEPTH_M = 0.018;
/** Upper-envelope radius (rows, mm) of the smoothing residual added back:
 *  the smoothed shift never falls below a row's requirement. */
const ENVELOPE_MM = 3;
const BIN_M = 0.004;
const HALF_WIDTH_M = 0.024;
/** Midline band of the posterior wall, and the wider fallback band where
 *  the BP3D superior constrictor leaves a raphe gap, m. */
export const MID_M = 0.002;
export const MID_WIDE_M = 0.008;
/** Lateral sag of the draped wall between x bins, 1/m (2 mm over 4 mm):
 *  the shift is the upper envelope of parabolas through the bin needs. */
const DRAPE_K = 125;
/** Rise of the larynx limit outside its footprint, 1/m (2 mm over 2 mm). */
const LIMIT_K = 500;
/** Thinnest the material in front of the wall may be squeezed to. */
const COLUMN_MIN_SCALE = 0.15;

type Bin = Map<number, number>;
const key = (y: number) => Math.round(y * 1000);

/** Dense 1 mm profile over [k0, k1]: linear between known rows, clamped
 *  to the end values outside them. */
function dense(map: Map<number, number>, k0: number, k1: number): Float64Array {
  const ks = [...map.keys()].sort((a, b) => a - b);
  const out = new Float64Array(k1 - k0 + 1);
  let j = 0;
  for (let k = k0; k <= k1; k++) {
    while (j < ks.length - 1 && ks[j + 1] <= k) j++;
    const a = ks[j], b = ks[Math.min(j + 1, ks.length - 1)];
    if (k <= ks[0]) out[k - k0] = map.get(ks[0])!;
    else if (k >= ks[ks.length - 1]) out[k - k0] = map.get(ks[ks.length - 1])!;
    else out[k - k0] = b === a ? map.get(a)! : map.get(a)! + ((k - a) / (b - a)) * (map.get(b)! - map.get(a)!);
  }
  return out;
}
/** Depth of the first (posterior) z cluster: the wall thickness. */
function clusterDepth(zs: number[]): number {
  zs.sort((a, b) => a - b);
  let iz = zs[0];
  for (let i = 1; i < zs.length && zs[i] - zs[i - 1] < 0.002; i++) iz = zs[i];
  return Math.max(iz - zs[0], 0.0005);
}
function maxFilter(v: Float64Array, r: number): Float64Array {
  const o = new Float64Array(v.length);
  for (let i = 0; i < v.length; i++) { let m = -Infinity; for (let d = -r; d <= r; d++) m = Math.max(m, v[Math.min(Math.max(i + d, 0), v.length - 1)]); o[i] = m; }
  return o;
}
function minFilter(v: Float64Array, r: number): Float64Array {
  return maxFilter(v.map((x) => -x), r).map((x) => -x);
}
function gauss(v: Float64Array, sigma: number): Float64Array {
  const r = Math.ceil(3 * sigma), o = new Float64Array(v.length);
  for (let i = 0; i < v.length; i++) {
    let s = 0, w = 0;
    for (let d = -r; d <= r; d++) { const wt = Math.exp(-(d * d) / (2 * sigma * sigma)); s += wt * v[Math.min(Math.max(i + d, 0), v.length - 1)]; w += wt; }
    o[i] = s / w;
  }
  return o;
}
/** Map → smoothed dense profile, looked up with end clamping. */
function profile(map: Map<number, number>, sigma: number, envelope = 0): (k: number) => number {
  const ks = [...map.keys()];
  const k0 = Math.min(...ks) - 30, k1 = Math.max(...ks) + 30;
  const raw = dense(map, k0, k1);
  let v = gauss(raw, sigma);
  if (envelope) {
    // Lift by the smoothed upper envelope of what the smoothing cut off, so
    // no row ends below its requirement (overshoot = local residual only).
    const cut = gauss(maxFilter(raw.map((x, i) => Math.max(x - v[i], 0)), envelope), sigma);
    v = v.map((x, i) => x + cut[i]);
  }
  return (k) => v[Math.min(Math.max(k, k0), k1) - k0];
}

/** Rasterised anterior surface of the seated cervical bodies: max z per
 *  1 mm × 1 mm (x, y) cell over the triangles of C1–T1, keeping only the
 *  body / anterior arch region (≤ 18 mm behind the bone's most anterior
 *  point, so laminae and spinous processes never stand in for the front). */
type Raster = Map<string, number> & { label?: Map<string, string> };
const rasterCache = new WeakMap<Float32Array, Raster>();
function anteriorRaster(bones: SkeletonData): Raster {
  const hit = rasterCache.get(bones.positions);
  if (hit) return hit;
  const cell: Raster = new Map();
  const label = new Map<string, string>();
  cell.label = label;
  const P = bones.positions;
  for (const b of bones.catalog) {
    if (!VERT_RE.test(b.english)) continue;
    let zmax = -Infinity;
    for (let i = 0; i < b.verts; i++) zmax = Math.max(zmax, P[(b.v0 + i) * 3 + 2]);
    const keep = zmax - BODY_DEPTH_M;
    for (let t = 0; t < b.indices; t += 3) {
      const ia = (b.v0 + bones.indices[b.i0 + t]) * 3, ib = (b.v0 + bones.indices[b.i0 + t + 1]) * 3, ic = (b.v0 + bones.indices[b.i0 + t + 2]) * 3;
      if (P[ia + 2] < keep && P[ib + 2] < keep && P[ic + 2] < keep) continue;
      const e = Math.max(Math.hypot(P[ia] - P[ib], P[ia + 1] - P[ib + 1]), Math.hypot(P[ib] - P[ic], P[ib + 1] - P[ic + 1]), Math.hypot(P[ic] - P[ia], P[ic + 1] - P[ia + 1]));
      const n = Math.max(1, Math.ceil(e / 0.0005));
      for (let u = 0; u <= n; u++) for (let v = 0; v <= n - u; v++) {
        const a = u / n, c = v / n, w = 1 - a - c;
        const z = w * P[ia + 2] + a * P[ib + 2] + c * P[ic + 2];
        if (z < keep) continue;
        const x = w * P[ia] + a * P[ib] + c * P[ic], y = w * P[ia + 1] + a * P[ib + 1] + c * P[ic + 1];
        const k = `${Math.round(x * 1000)},${key(y)}`;
        if (z > (cell.get(k) ?? -Infinity)) { cell.set(k, z); label.set(k, b.english); }
      }
    }
  }
  rasterCache.set(bones.positions, cell);
  return cell;
}

/** Anterior bone surface under (x, y) (max over the 3 × 3 mm neighbourhood). */
export function boneFrontSampler(bones: SkeletonData): (x: number, y: number) => number | null {
  const cell = anteriorRaster(bones);
  return (x, y) => {
    let z = -Infinity;
    const cx = Math.round(x * 1000), cy = key(y);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) z = Math.max(z, cell.get(`${cx + a},${cy + b}`) ?? -Infinity);
    return Number.isFinite(z) ? z : null;
  };
}

/** Height span of each cervical body's anterior face: midline (|x| < 4 mm)
 *  rows where the vertebra's own raster cells form the column front; the
 *  axis is cut at the atlas (dens behind the anterior arch). The level
 *  heights of the PVST measurement ("mid-anterior vertebral body",
 *  PMC7188264 Methods) are the span midpoints. */
export type BodySpan = { name: string; y0: number; y1: number; mid: number };
export function bodySpans(bones: SkeletonData): BodySpan[] {
  const out: BodySpan[] = [];
  const cell = anteriorRaster(bones);
  // Owner of the column front per row: the vertebra of the most anterior
  // midline raster cell.
  const front = new Map<number, { z: number; who: string }>();
  for (const [k, z] of cell) {
    const [cx, cy] = k.split(",").map(Number);
    if (Math.abs(cx) > 4) continue;
    if (z > (front.get(cy)?.z ?? -Infinity)) front.set(cy, { z, who: cell.label!.get(k)! });
  }
  let atlasBottom = Infinity;
  const P = bones.positions;
  for (const b of bones.catalog) {
    if (b.english !== "atlas") continue;
    for (let i = 0; i < b.verts; i++) atlasBottom = Math.min(atlasBottom, P[(b.v0 + i) * 3 + 1]);
  }
  for (const b of bones.catalog) {
    if (!VERT_RE.test(b.english)) continue;
    let y0 = Infinity, y1 = -Infinity;
    for (const [k, f] of front) {
      if (f.who !== b.english) continue;
      y0 = Math.min(y0, k / 1000); y1 = Math.max(y1, k / 1000);
    }
    if (b.english === "axis") y1 = Math.min(y1, atlasBottom);
    if (Number.isFinite(y0) && y1 > y0) out.push({ name: b.english, y0, y1, mid: (y0 + y1) / 2 });
  }
  return out;
}

/** Midline body front (|x| ≤ 4 mm) per 1 mm height, interpolated over the
 *  discs (the front line of the column). */
export function midlineFront(bones: SkeletonData): { at: (y: number) => number | null; level: (y: number) => string | null; y0: number; y1: number } {
  const cell = anteriorRaster(bones);
  const m = new Map<number, number>();
  for (const [k, z] of cell) {
    const [cx, cy] = k.split(",").map(Number);
    if (Math.abs(cx) > 4) continue;
    m.set(cy, Math.max(m.get(cy) ?? -Infinity, z));
  }
  const lv = bodySpans(bones);
  // Morphological closing (3 mm) bridges the disc rows and sparse rows
  // where only the lateral lips of a body reach the midline band.
  const ks = [...m.keys()].sort((a, b) => a - b);
  const k0 = ks[0], k1 = ks[ks.length - 1];
  const raw = dense(m, k0, k1);
  const closed = minFilter(maxFilter(raw, 3), 3);
  return {
    at: (y) => {
      const k = key(y);
      if (k < k0 || k > k1) return null;
      return closed[k - k0];
    },
    level: (y) => {
      // Mid-body heights get their own level; between bodies the nearer one.
      let best: string | null = null, d = Infinity;
      for (const l of lv) {
        const e = y >= l.y0 && y <= l.y1 ? 0 : Math.abs(y - l.mid);
        if (e < d) { d = e; best = l.name; }
      }
      return best;
    },
    y0: ks.length ? ks[0] / 1000 : 0,
    y1: ks.length ? ks[ks.length - 1] / 1000 : 0,
  };
}

function atlasTop(bones: SkeletonData): number {
  const a = bones.catalog.find((b) => b.english === "atlas");
  if (!a) return Infinity;
  let y = -Infinity;
  for (let i = 0; i < a.verts; i++) y = Math.max(y, bones.positions[(a.v0 + i) * 3 + 1]);
  return y;
}

const fade = (y: number, top: number) => (y <= top ? 1 : y >= top + FADE_M ? 0 : 0.5 + 0.5 * Math.cos((Math.PI * (y - top)) / FADE_M));

/** Longus colli / capitis: posterior face onto the anterior bone surface. */
export function seatLongusOnSpine(muscles: MusclesData, bones: SkeletonData): MusclesData {
  const front = boneFrontSampler(bones);
  const top = atlasTop(bones);
  const positions = muscles.positions.slice();
  for (const m of muscles.catalog) {
    if (!LONGUS_RE.test(m.id)) continue;
    const need: Bin = new Map();
    let k0 = Infinity, k1 = -Infinity;
    for (let i = 0; i < m.verts; i++) {
      const s = (m.v0 + i) * 3, x = positions[s], y = positions[s + 1], z = positions[s + 2];
      const f = front(x, y);
      const k = key(y);
      k0 = Math.min(k0, k); k1 = Math.max(k1, k);
      if (f == null) continue;
      // Shift that puts this vertex on the bone surface (+ fascia); the
      // posterior face is the vertex needing the largest shift.
      const d = f + PREVERTEBRAL_FASCIA_M - z;
      need.set(k, Math.max(need.get(k) ?? -Infinity, d));
    }
    if (!need.size) continue;
    const dz = profile(need, FIELD_SIGMA_M * 1000, ENVELOPE_MM);
    for (let i = 0; i < m.verts; i++) {
      const s = (m.v0 + i) * 3;
      positions[s + 2] += dz(key(positions[s + 1])) * fade(positions[s + 1], top);
    }
  }
  return { ...muscles, positions };
}

export type PharynxSeatReport = { maxShiftM: number; minScale: number };

/**
 * Posterior pharyngeal wall onto the prevertebral seat (see the header).
 * `larynxBack(y)`: posterior face of the seated larynx (null where none).
 */
export function seatPharynxOnSpine(
  muscles: MusclesData,
  bones: SkeletonData,
  larynxBack: (y: number) => number | null,
  cart?: OrgansData | null,
): { data: MusclesData; report: PharynxSeatReport } {
  const F = midlineFront(bones);
  const bf = boneFrontSampler(bones);
  const top = atlasTop(bones);
  const P = muscles.positions;
  // Per 1 mm row: constrictor outer face per 4 mm x bin, midline wall z's
  // (|x| < 8 mm; the BP3D superior constrictor leaves a ~7 mm raphe gap),
  // longus anterior face per x bin.
  type Row = { wo: Map<number, number>; zs: Map<number, number[]>; lo: Map<number, number>; mid: number[]; mid2: number[] };
  const rows = new Map<number, Row>();
  const row = (k: number) => { let r = rows.get(k); if (!r) rows.set(k, (r = { wo: new Map(), zs: new Map(), lo: new Map(), mid: [], mid2: [] })); return r; };
  for (const m of muscles.catalog) {
    const ph = CONSTRICTOR_RE.test(m.id), lg = LONGUS_RE.test(m.id);
    if (!ph && !lg) continue;
    for (let i = 0; i < m.verts; i++) {
      const s = (m.v0 + i) * 3, x = P[s], z = P[s + 2];
      if (Math.abs(x) > HALF_WIDTH_M) continue;
      const r = row(key(P[s + 1])), b = Math.round(x / BIN_M);
      if (ph) { r.wo.set(b, Math.min(r.wo.get(b) ?? Infinity, z)); const l = r.zs.get(b); if (l) l.push(z); else r.zs.set(b, [z]); if (Math.abs(x) < MID_WIDE_M) r.mid.push(z); if (Math.abs(x) < MID_M) r.mid2.push(z); }
      else r.lo.set(b, Math.max(r.lo.get(b) ?? -Infinity, z));
    }
  }
  const NB = Math.round(HALF_WIDTH_M / BIN_M);
  const needB: Map<number, number>[] = [], outB: Map<number, number>[] = [], thB: Map<number, number>[] = [];
  for (let b = -NB; b <= NB; b++) { needB.push(new Map()); outB.push(new Map()); thB.push(new Map()); }
  const inner = new Map<number, number>(), midNeed = new Map<number, number>();
  for (const [k, r] of rows) {
    const y = k / 1000;
    if (y > top || r.mid.length < 2) continue;
    const f = F.at(y);
    if (f == null) continue;
    // Thickness over the 3 neighbouring rows (single 1 mm rows are sparse).
    const near = (g: (q: Row) => number[] | undefined) => [-1, 0, 1].flatMap((d) => { const q = rows.get(k + d); return (q && g(q)) ?? []; });
    // Midline band |x| < 2 mm; ±8 mm where the raphe leaves it empty.
    const m2 = near((q) => q.mid2), band = m2.length >= 4 ? m2 : near((q) => q.mid);
    const o = Math.min(...(r.mid2.length ? r.mid2 : r.mid)), t = clusterDepth(band);
    // The wall moves with its midline outer face onto the body front +
    // fascia (forward or back); x bins where that leaves it behind the bone
    // or the longus there (neighbouring rows too) get the extra shift, so
    // the wall drapes over the longus bellies beside the midline.
    const dm = f + PREVERTEBRAL_FASCIA_M - o;
    for (let b = -NB; b <= NB; b++) {
      const w = r.wo.get(b);
      if (w == null) continue;
      let l = bf(b * BIN_M, y) ?? -Infinity;
      if (Math.abs(b * BIN_M) < 0.006) l = Math.max(l, f);
      for (let dk = -2; dk <= 2; dk++) l = Math.max(l, rows.get(k + dk)?.lo.get(b) ?? -Infinity);
      needB[b + NB].set(k, Number.isFinite(l) ? Math.max(l + PREVERTEBRAL_FASCIA_M - w, dm) : dm);
      outB[b + NB].set(k, w);
      thB[b + NB].set(k, clusterDepth(near((q) => q.zs.get(b))));
    }
    const lvl = F.level(y);
    const lit = lvl ? PREVERTEBRAL_F_M[lvl] : undefined;
    const o2 = o + dm;
    let i2 = lit ? f + lit[0] : o2 + t;
    if (i2 < o2 + t) i2 = Math.min(o2 + t, lit ? f + lit[0] + lit[1] : o2 + t);
    const lb = larynxBack(y);
    if (lb != null) i2 = Math.min(i2, lb - PHARYNX_MUCOSA_M);
    i2 = Math.max(i2, o2 + t * MIN_SCALE);
    midNeed.set(k, dm); inner.set(k, i2);
  }
  if (!midNeed.size) return { data: muscles, report: { maxShiftM: 0, minScale: 1 } };
  const sigma = FIELD_SIGMA_M * 1000;
  // Per x bin: shift (upper envelope then smoothed in y), then smoothed
  // across bins; bins without wall take the nearest bin's profile.
  const fill = (arr: Map<number, number>[]) => arr.map((m, i) => {
    if (m.size) return m;
    for (let d = 1; d <= NB * 2; d++) for (const j of [i - d, i + d]) if (arr[j]?.size) return arr[j];
    return midNeed;
  });
  const needF = fill(needB), outF = fill(outB), thF = fill(thB);
  const offY = needF.map((m) => profile(m, sigma, ENVELOPE_MM));
  const outY = outF.map((m) => profile(m, sigma));
  const thY = thF.map((m) => profile(m, sigma));
  const across = (fs: ((k: number) => number)[], bx: number, k: number) => {
    // Gaussian across bins (σ = 1 bin), clamped at the ends.
    let s = 0, w = 0;
    const b0 = Math.round(bx);
    for (let d = -3; d <= 3; d++) {
      const b = Math.min(Math.max(b0 + d, -NB), NB);
      const wt = Math.exp(-((b0 + d - bx) ** 2) / 2);
      s += wt * fs[b + NB](k); w += wt;
    }
    return s / w;
  };
  const drape = (x0: number, k: number) => {
    // Beyond the sampled band the outermost bins' shift holds.
    const x = Math.min(Math.max(x0, -NB * BIN_M), NB * BIN_M);
    let a = -Infinity;
    for (let b = -NB; b <= NB; b++) a = Math.max(a, offY[b + NB](k) - DRAPE_K * (x - b * BIN_M) ** 2);
    return a;
  };
  // Wall thickness that puts the midline inner face on its target, from
  // the midline outer face as actually shifted (draped over the longus).
  const innerT = new Map<number, number>();
  for (const [k, i2] of inner) innerT.set(k, Math.max(i2 - (across(outY, 0, k) + drape(0, k)), across(thY, 0, k) * MIN_SCALE));
  const inS = profile(innerT, INNER_SIGMA_MM);
  const positions = P.slice();
  let maxShift = 0, minScale = Infinity;
  // Pass 1: wall shift / scale (free map) and the shifted outer face.
  const idx: number[] = [], zFree: number[] = [], zOut: number[] = [];
  for (const m of muscles.catalog) {
    if (!PHARYNX_RE.test(m.id)) continue;
    for (let i = 0; i < m.verts; i++) {
      const s = (m.v0 + i) * 3, x = P[s], y = P[s + 1], z = P[s + 2];
      const w = fade(y, top);
      if (!w) continue;
      const k = key(y), bx = Math.min(Math.max(x / BIN_M, -NB), NB);
      const a = drape(x, k), o = across(outY, bx, k);
      // Wall scale from the midline target; the local wall [o, o + t] is
      // scaled by it, everything in front moves with the inner face.
      const c = Math.max(MIN_SCALE, inS(k) / across(thY, 0, k)), t = across(thY, bx, k);
      const u = Math.min(Math.max(z - o, 0), t);
      idx.push(s);
      zFree.push(z + (a + u * (c - 1)) * w);
      zOut.push(Math.min(z, o) + a * w);
      minScale = Math.min(minScale, c);
    }
  }
  // Pass 2: in front of the larynx the material ahead of the wall
  // (palatopharyngeus, the lateral wall around the piriform recesses) is
  // compressed per (x, y) column between the shifted outer face and the
  // larynx posterior surface instead of being carried into the cartilage.
  const lim = cart ? larynxColumnLimit(cart) : null;
  let col: ((x: number, y: number) => number) | null = null;
  if (lim) {
    const zmax = new Map<string, number>(), zo = new Map<string, number>();
    idx.forEach((s, j) => {
      const ck = `${Math.round(P[s] * 500)},${Math.round(P[s + 1] * 500)}`;
      zmax.set(ck, Math.max(zmax.get(ck) ?? -Infinity, zFree[j]));
      zo.set(ck, Math.min(zo.get(ck) ?? Infinity, zOut[j]));
    });
    const sc = new Map<string, number>();
    for (const [ck, zm] of zmax) {
      const [cx, cy] = ck.split(",").map(Number);
      const L = lim(cx / 500, cy / 500) - PHARYNX_MUCOSA_M;
      if (zm <= L) continue;
      const o = zo.get(ck)!;
      sc.set(ck, Math.min(1, Math.max(COLUMN_MIN_SCALE, (L - o) / Math.max(zm - o, 1e-4))));
    }
    // Smooth: lower envelope over 2 cells (4 mm), then Gaussian σ 1 cell.
    const env = (cx: number, cy: number) => {
      let v = 1;
      for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) v = Math.min(v, sc.get(`${cx + a},${cy + b}`) ?? 1);
      return v;
    };
    const cache = new Map<string, number>();
    col = (x, y) => {
      const cx = Math.round(x * 500), cy = Math.round(y * 500), ck = `${cx},${cy}`;
      const hit = cache.get(ck);
      if (hit != null) return hit;
      let sw = 0, ws = 0;
      for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) { const wt = Math.exp(-(a * a + b * b) / 2); sw += wt * env(cx + a, cy + b); ws += wt; }
      const v = sw / ws;
      cache.set(ck, v);
      return v;
    };
  }
  idx.forEach((s, j) => {
    let z2 = zFree[j];
    if (col) {
      const c2 = col(P[s], P[s + 1]);
      if (c2 < 1) z2 = zOut[j] + (z2 - zOut[j]) * c2;
    }
    positions[s + 2] = z2;
    maxShift = Math.max(maxShift, Math.abs(z2 - P[s + 2]));
  });
  return { data: { ...muscles, positions }, report: { maxShiftM: maxShift, minScale } };
}

/** Posterior surface of the seated larynx (thyroid, cricoid, arytenoids)
 *  per 1 mm (x, y) column, rasterised from the triangles; outside the
 *  footprint the limit rises smoothly (lower envelope of parabolas,
 *  2 mm over 2 mm) so the compression fades out instead of stopping. */
export function larynxColumnLimit(cart: OrgansData): (x: number, y: number) => number {
  const back = new Map<string, number>();
  const P = cart.positions;
  for (const o of cart.catalog) {
    if (!/^(thyroid_cartilage|cricoid_cartilage|arytenoid_cartilage)/.test(o.id)) continue;
    for (let t = 0; t < o.indices; t += 3) {
      const ia = (o.v0 + cart.indices[o.i0 + t]) * 3, ib = (o.v0 + cart.indices[o.i0 + t + 1]) * 3, ic = (o.v0 + cart.indices[o.i0 + t + 2]) * 3;
      const e = Math.max(Math.hypot(P[ia] - P[ib], P[ia + 1] - P[ib + 1]), Math.hypot(P[ib] - P[ic], P[ib + 1] - P[ic + 1]), Math.hypot(P[ic] - P[ia], P[ic + 1] - P[ia + 1]));
      const n = Math.max(1, Math.ceil(e / 0.0005));
      for (let u = 0; u <= n; u++) for (let v = 0; v <= n - u; v++) {
        const a = u / n, c = v / n, w = 1 - a - c;
        const k = `${Math.round((w * P[ia] + a * P[ib] + c * P[ic]) * 1000)},${Math.round((w * P[ia + 1] + a * P[ib + 1] + c * P[ic + 1]) * 1000)}`;
        const z = w * P[ia + 2] + a * P[ib + 2] + c * P[ic + 2];
        if (z < (back.get(k) ?? Infinity)) back.set(k, z);
      }
    }
  }
  const R = 6;
  const cache = new Map<string, number>();
  return (x, y) => {
    const cx = Math.round(x * 1000), cy = Math.round(y * 1000), ck = `${cx},${cy}`;
    const hit = cache.get(ck);
    if (hit != null) return hit;
    let L = back.get(ck) ?? Infinity;
    if (!Number.isFinite(L)) for (let a = -R; a <= R; a++) for (let b = -R; b <= R; b++) {
      const z = back.get(`${cx + a},${cy + b}`);
      if (z != null) L = Math.min(L, z + LIMIT_K * ((a * a + b * b) * 1e-6));
    }
    cache.set(ck, L);
    return L;
  };
}

/** Seated larynx posterior face (|x| < 8 mm, min z) per 1 mm height. */
export function larynxBackSampler(cart: OrgansData): (y: number) => number | null {
  const m = new Map<number, number>();
  for (const o of cart.catalog) {
    if (!/^(thyroid_cartilage|cricoid_cartilage|arytenoid_cartilage)/.test(o.id)) continue;
    for (let i = 0; i < o.verts; i++) {
      const s = (o.v0 + i) * 3;
      if (Math.abs(cart.positions[s]) >= 0.008) continue;
      const k = key(cart.positions[s + 1]);
      m.set(k, Math.min(m.get(k) ?? Infinity, cart.positions[s + 2]));
    }
  }
  return (y) => {
    const k = key(y);
    let z = Infinity;
    for (let d = -1; d <= 1; d++) z = Math.min(z, m.get(k + d) ?? Infinity);
    return Number.isFinite(z) ? z : null;
  };
}

/** Longus first (the wall goes in front of it), then the pharynx. */
export function seatPrevertebralNeck(muscles: MusclesData, bones: SkeletonData, cart: OrgansData): MusclesData {
  return seatPharynxOnSpine(seatLongusOnSpine(muscles, bones), bones, larynxBackSampler(cart), cart).data;
}

/* ------------------------------------------------------------ oesophagus */

/** Fade length of the oesophagus seat below the first thoracic body, m
 *  (the thoracic oesophagus belongs to the trunk seat). */
const ESOPHAGUS_FADE_M = 0.025;

export type EsophagusSeatReport = { maxShiftM: number; rows: number };

/**
 * Cervical oesophagus (BodyParts3D, C6 down) in front of the seated bodies:
 * per height a z shift (smoothed, 3 mm) that puts its anterior face at the
 * body front + the cited female prevertebral thickness (C6 13.3, C7 10.9
 * mm, PMC7188264 Table 3; the collapsed oesophagus lies between the body
 * and the tracheal air column) with its posterior face never behind the
 * body front / longus + fascia; faded to 0 over 25 mm below the first
 * thoracic body (thoracic oesophagus untouched); behind the cricoid where
 * the larynx reaches down.
 */
export function seatCervicalEsophagus(
  viscera: OrgansData,
  bones: SkeletonData,
  muscles: MusclesData,
  larynxBack?: (y: number) => number | null,
): { data: OrgansData; report: EsophagusSeatReport } {
  const e = viscera.catalog.find((c) => c.id === "esophagus");
  const spans = bodySpans(bones);
  const t1 = spans.find((s) => s.name === "first thoracic vertebra");
  if (!e || !t1) return { data: viscera, report: { maxShiftM: 0, rows: 0 } };
  const F = midlineFront(bones);
  const P = viscera.positions;
  const lon = new Map<number, number>();
  for (const m of muscles.catalog) {
    if (!LONGUS_RE.test(m.id)) continue;
    for (let i = 0; i < m.verts; i++) {
      const s = (m.v0 + i) * 3;
      if (Math.abs(muscles.positions[s]) > 0.012) continue;
      const k = key(muscles.positions[s + 1]);
      lon.set(k, Math.max(lon.get(k) ?? -Infinity, muscles.positions[s + 2]));
    }
  }
  // Coarse mesh: back / front faces per 3 mm band (|x| < 12 mm).
  const back = new Map<number, number>(), front = new Map<number, number>();
  const yLo = t1.mid - ESOPHAGUS_FADE_M;
  for (let i = 0; i < e.verts; i++) {
    const s = (e.v0 + i) * 3;
    if (Math.abs(P[s]) > 0.012 || P[s + 1] < yLo - 0.01) continue;
    const k = Math.round(P[s + 1] * 333.3333) * 3;
    back.set(k, Math.min(back.get(k) ?? Infinity, P[s + 2]));
    front.set(k, Math.max(front.get(k) ?? -Infinity, P[s + 2]));
  }
  const need = new Map<number, number>();
  for (const [k, b] of back) {
    const y = k / 1000, f = F.at(y);
    if (f == null) continue;
    const lvl = F.level(y);
    const lit = lvl ? PREVERTEBRAL_F_M[lvl] : undefined;
    let l = f;
    for (let d = -3; d <= 3; d++) l = Math.max(l, lon.get(k + d) ?? -Infinity);
    const minDz = l + PREVERTEBRAL_FASCIA_M - b;
    let ant = lit ? f + lit[0] : -Infinity;
    // Behind the cricoid where the larynx still reaches down.
    let lb: number | null = null;
    for (let d = -2; d <= 2; d++) { const v = larynxBack?.(y + d / 1000); if (v != null) lb = Math.min(lb ?? Infinity, v); }
    if (lb != null) ant = Math.min(ant, lb - PHARYNX_MUCOSA_M);
    need.set(k, Math.max(minDz, Number.isFinite(ant) ? ant - front.get(k)! : minDz));
  }
  if (!need.size) return { data: viscera, report: { maxShiftM: 0, rows: 0 } };
  const dz = profile(need, 3);
  const positions = P.slice();
  let maxShift = 0;
  for (let i = 0; i < e.verts; i++) {
    const s = (e.v0 + i) * 3, y = P[s + 1];
    const w = y >= t1.mid ? 1 : y <= yLo ? 0 : 0.5 - 0.5 * Math.cos((Math.PI * (y - yLo)) / ESOPHAGUS_FADE_M);
    if (!w) continue;
    const d = dz(key(y)) * w;
    positions[s + 2] += d;
    maxShift = Math.max(maxShift, Math.abs(d));
  }
  return { data: { ...viscera, positions }, report: { maxShiftM: maxShift, rows: need.size } };
}

/**
 * Prevertebral soft-tissue thickness at height y as the source measures it
 * (mid-anterior body → closest point of the air column, PMC7188264
 * Methods): the closest lumen side of the posterior constrictor wall over
 * the 1 mm columns |x| ≤ 4 mm (rows y ± 1.5 mm) minus the body front.
 */
export function prevertebralThickness(muscles: MusclesData, bones: SkeletonData, y: number): number | null {
  const f = midlineFront(bones).at(y);
  if (f == null) return null;
  const cols = new Map<number, number[]>();
  for (const m of muscles.catalog) {
    if (!CONSTRICTOR_RE.test(m.id)) continue;
    for (let i = 0; i < m.verts; i++) {
      const s = (m.v0 + i) * 3, x = muscles.positions[s];
      if (Math.abs(x) > 0.0045 || Math.abs(muscles.positions[s + 1] - y) > 0.0015) continue;
      const c = Math.round(x * 1000), l = cols.get(c);
      if (l) l.push(muscles.positions[s + 2]); else cols.set(c, [muscles.positions[s + 2]]);
    }
  }
  let best = Infinity;
  for (const zs of cols.values()) {
    if (zs.length < 2) continue;
    zs.sort((a, b) => a - b);
    best = Math.min(best, zs[0] + clusterDepth(zs));
  }
  return Number.isFinite(best) ? best - f : null;
}
