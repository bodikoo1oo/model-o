/**
 * Display-time posterior seat of the lower cervical / upper thoracic
 * column (C3–T10, strongest at C6–T6) inside the MakeHuman skin.
 *
 * Problem (probe b1, head-neck-display todo): the seated BodyParts3D
 * column sits 30–50 mm too far anterior from C5 to T6. The C6–T2
 * vertebral bodies pierce the throat skin (C7 body front +16 mm in front
 * of the skin), while 41–49 mm of soft tissue is left behind the spinous
 * tips.
 *
 * Cited soft-tissue depths used:
 *  - Posterior: spinous-process-to-skin profile offset 13.5 mm in 10
 *    healthy young women (MRI + surface scan, oil-capsule centre 4 mm
 *    above the skin), i.e. 9.5 mm of skin/fat/ligament over the tips:
 *    Little et al., PLOS ONE 14(9):e0222453, 2019 (thoracolumbar; earlier
 *    mis-cited here as "Hackett").
 *    Used for C6–T6 (vertebra prominens and thoracic tips are the
 *    superficial ones).
 *  - Anterior (reported only, see SPINE_SEAT_ANTERIOR_*): pretracheal
 *    soft tissue 9.1 mm at the thyroid isthmus (JCMA 85(5), 2022, median),
 *    female tracheal sagittal air column 15.6 mm age 20–29 (Breatnach et
 *    al., AJR 142:903, 1984) + 2 × 1.2 mm female tracheal wall
 *    (J Clin Med 11:6327, 2022 review).
 * The MakeHuman neck (94 mm AP at C7) cannot hold the official 66 mm
 * vertebra plus both cited depths; the posterior one is applied and the
 * anterior room left over is reported by the tests, not padded.
 *
 * Method: a monotone, piecewise-linear AP remap per height, so nothing
 * folds:
 *    skin back … spinous tip      → squeezed toward the new tip
 *    spinous tip … body front     → rigid shift by dz(y)
 *    body front … throat skin     → stretched to the old skin
 *    beyond the skin              → unchanged
 * dz(y) is interpolated between vertebra stations and faded laterally
 * (|x| 60 → 160 mm), so arms, scapulae and the skull are untouched.
 * Vertebrae and the sternum move rigidly; ribs, muscles and the
 * esophagus follow the field. Official meshes are not rebuilt.
 */
import type { SkeletonData } from "./bp3d-bones.ts";
import type { MusclesData } from "./bp3d-muscles.ts";
import type { OrgansData } from "./hra-organs.ts";
import type { MakeHumanSkinData } from "./mh-skin.ts";
import { pitchNeckAirway, seatNeckAirway, type NeckAirwayData } from "./neck-airway.ts";
import { midSlice, rigid, s1Endplate, solveSpineChain, SPINE_CHAIN_NAMES, type ChainPose, type SpineChain } from "./spine-chain.ts";
import { seatNeckMusclesUnderSkin, seatPlatysmaUnderSkin } from "./neck-girth-field.ts";
import { CERVICAL_FAIR_NAMES, fairCervicalChain, type CervicalFairing } from "./cervical-fairing.ts";

/** Skin/fat/ligament over the spinous tips (Little 2019: 13.5 − 4 mm). */
export const SPINE_SEAT_POSTERIOR_M = 0.0095;
/** Pretracheal soft tissue at the thyroid isthmus (JCMA 2022 median). */
export const SPINE_SEAT_PRETRACHEAL_M = 0.0091;
/** Female trachea outer sagittal: 15.6 mm air column + 2 × 1.2 mm wall. */
export const SPINE_SEAT_TRACHEA_M = 0.018;

/** Vertebrae (top → bottom) that carry a station. */
export const SPINE_STATIONS = [
  "atlas", "axis",
  "third cervical vertebra", "fourth cervical vertebra", "fifth cervical vertebra",
  "sixth cervical vertebra", "seventh cervical vertebra",
  "first thoracic vertebra", "second thoracic vertebra", "third thoracic vertebra",
  "fourth thoracic vertebra", "fifth thoracic vertebra", "sixth thoracic vertebra",
  "seventh thoracic vertebra", "eighth thoracic vertebra", "ninth thoracic vertebra",
  "tenth thoracic vertebra", "eleventh thoracic vertebra", "twelfth thoracic vertebra",
  "first lumbar vertebra", "second lumbar vertebra", "third lumbar vertebra", "fourth lumbar vertebra", "fifth lumbar vertebra",
] as const;

/** Stations whose dz is set by the cited posterior depth. */
const RULE = new Set<string>([
  "fifth cervical vertebra", "sixth cervical vertebra", "seventh cervical vertebra", "first thoracic vertebra",
  "second thoracic vertebra", "third thoracic vertebra", "fourth thoracic vertebra",
  "fifth thoracic vertebra", "sixth thoracic vertebra",
]);
/** Taper toward the skull (fraction of C6) and the lumbar spine (of T6).
 *  Atlas/axis ride with the already-seated skull (head-follow) except for
 *  the C2–C3 step fade (fadeCraniocervicalStep). */
const TAPER_UP: Record<string, number> = {
  atlas: 0, axis: 0,
  "third cervical vertebra": 0.35, "fourth cervical vertebra": 0.7,
};
const TAPER_DOWN: Record<string, number> = {
  "seventh thoracic vertebra": 0.8, "eighth thoracic vertebra": 0.55, "ninth thoracic vertebra": 0.32,
  "tenth thoracic vertebra": 0.12, "eleventh thoracic vertebra": 0, "twelfth thoracic vertebra": 0,
  "first lumbar vertebra": 0,
};

/** Lateral fade of the field (m). */
export const SPINE_SEAT_FADE_X0 = 0.06;
export const SPINE_SEAT_FADE_X1 = 0.16;

export type SpineStation = {
  name: string;
  y: number;
  zc: number;
  /** Midline spinous tip / body front (pre-seat), m. */
  spin: number;
  front: number;
  /** Midline skin back / throat front at this height, m. */
  skinBack: number;
  skinFront: number;
  dz: number;
  /** Chain stations (T6–L5, spine-chain.ts): z shift of the midline
   *  spinous tip and body front, y shift of the body centre. */
  dzTip: number;
  dzFront: number;
  dy: number;
  /** Depth of the muscle anchor in front of the tip off the midline (m). */
  anchor: number;
};

export type SpineSeat = {
  stations: SpineStation[];
  /** Skin the seat was measured on: the neck muscle shell seat runs on it. */
  neckSkin?: MakeHumanSkinData;
  y0: number;
  step: number;
  /** Per-height tables (1 mm). */
  dz: Float32Array;
  spin: Float32Array;
  front: Float32Array;
  back: Float32Array;
  throat: Float32Array;
  dzTip: Float32Array;
  dzFront: Float32Array;
  dy: Float32Array;
  anchor: Float32Array;
  /** T6–L5 rigid poses on the curve down to the sacrum (null: not solved). */
  /** Iliac crest narrowing of the lateral fade (null: no hip bones). */
  pin: PelvisPin | null;
  chain: SpineChain | null;
  /** C3–C7 rigid poses of the cervical fairing (cervical-fairing.ts). */
  cervical?: CervicalFairing | null;
};

/* ---------------------------------------------------------- skin rays */

export type SkinRayIndex = { p: Float32Array; tris: number[] };

/** Triangles of the skin that straddle |x| ≤ xMax inside a height band. */
export function skinRayIndex(skin: MakeHumanSkinData, xMax = 0.06, y0 = 1.0, y1 = 1.56): SkinRayIndex {
  const p = skin.positions, I = skin.indices, tris: number[] = [];
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
    const xmn = Math.min(p[a], p[b], p[c]), xmx = Math.max(p[a], p[b], p[c]);
    const ymn = Math.min(p[a + 1], p[b + 1], p[c + 1]), ymx = Math.max(p[a + 1], p[b + 1], p[c + 1]);
    if (xmx < -xMax || xmn > xMax || ymx < y0 || ymn > y1) continue;
    tris.push(a, b, c);
  }
  return { p, tris };
}

/** All z where the line (x, y, ·) meets the skin. */
export function skinHitsZ(ix: SkinRayIndex, x: number, y: number): number[] {
  const { p, tris } = ix, out: number[] = [];
  for (let t = 0; t < tris.length; t += 3) {
    const a = tris[t], b = tris[t + 1], c = tris[t + 2];
    const ax = p[a], ay = p[a + 1], bx = p[b], by = p[b + 1], cx = p[c], cy = p[c + 1];
    const d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
    if (Math.abs(d) < 1e-14) continue;
    const w0 = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / d;
    const w1 = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / d;
    const w2 = 1 - w0 - w1;
    if (w0 < 0 || w1 < 0 || w2 < 0) continue;
    out.push(w0 * p[a + 2] + w1 * p[b + 2] + w2 * p[c + 2]);
  }
  return out;
}

/** Outer skin along z at (x, y): the last surface in front and the last
 *  behind. MakeHuman's closed mouth interior (tongue / oral cavity) gives
 *  inner hits under the chin; those are skipped, so a point in the
 *  submandibular region measures against the chin / throat outer skin. */
export function skinFrontBehind(ix: SkinRayIndex, x: number, y: number): { front: number | null; back: number | null } {
  let front: number | null = null, back: number | null = null;
  for (const z of skinHitsZ(ix, x, y)) {
    if (front === null || z > front) front = z;
    if (back === null || z < back) back = z;
  }
  return { front, back };
}

/* ------------------------------------------------------------ stations */

function canalBackAt(bones: SkeletonData, name: string): number | null {
  try {
    const S = midSlice(bones, name).sort((a, b) => a[1] - b[1]);
    let g = 0, split = 0;
    for (let i = 1; i < S.length; i++) if (S[i][1] - S[i - 1][1] > g) { g = S[i][1] - S[i - 1][1]; split = S[i - 1][1]; }
    return split;
  } catch { return null; }
}

/** Fraction of the tip → canal depth that off-midline muscle keeps in
 *  front of the posterior squeeze (the erector gutter beside the
 *  spinous processes), used below T6 where the chain moves the column. */
export const SPINE_SEAT_GUTTER_FRACTION = 0.8;

/** Easing of the y shift between the sacral base and L5 (0 = linear). */
export const SPINE_SEAT_SACRAL_EASE = 0.5;

function vertebraStats(bones: SkeletonData, name: string) {
  const b = bones.catalog.find((c) => c.english === name);
  if (!b) return null;
  let sy = 0, sz = 0, spin = Infinity, front = -Infinity;
  for (let i = 0; i < b.verts; i++) {
    const s = (b.v0 + i) * 3;
    sy += bones.positions[s + 1];
    sz += bones.positions[s + 2];
    if (Math.abs(bones.positions[s]) < 0.012) {
      spin = Math.min(spin, bones.positions[s + 2]);
      front = Math.max(front, bones.positions[s + 2]);
    }
  }
  return { y: sy / b.verts, zc: sz / b.verts, spin, front };
}

/** Posterior body wall (min z of the midline body section) within 4 mm of
 *  the body's lower or upper end plate, packed frame. */
export function bodyBackAtEnd(bones: SkeletonData, name: string, end: "top" | "bottom"): number | null {
  let S: [number, number][];
  try { S = midSlice(bones, name) as [number, number][]; } catch { return null; }
  if (S.length < 8) return null;
  const Z = S.map((p) => p[1]).sort((a, b) => a - b);
  let g = 0, hi = 0;
  for (let i = 1; i < Z.length; i++) if (Z[i] - Z[i - 1] > g) { g = Z[i] - Z[i - 1]; hi = Z[i]; }
  const body = S.filter((p) => p[1] >= hi);
  if (!body.length) return null;
  const ys = body.map((p) => p[0]);
  const y0 = Math.min(...ys), y1 = Math.max(...ys);
  const band = body.filter((p) => (end === "top" ? p[0] >= y1 - 0.004 : p[0] <= y0 + 0.004));
  return band.length ? Math.min(...band.map((p) => p[1])) : null;
}

/** Height (m) above the atlas over which the C1 offset returns to 0. */
export const CRANIO_FADE_M = 0.012;

/**
 * C1 and C2 ride with the skull (dz 0) while C3 takes the cervical taper,
 * so any posterior offset of C3 against C2 stood as one step in the
 * posterior vertebral body line (George's line), which is continuous in
 * the normal spine; > 3.5 mm sagittal translation between adjacent
 * vertebrae is the White & Panjabi instability limit (Clin Orthop 1975).
 * The step s (C3 top − C2 bottom posterior wall, after the taper) is spread
 * as thirds over occiput–C1, C1–C2 and C2–C3: atlas s/3, axis 2s/3; C3 and
 * everything below keep their dz (tissue depths at C3/C5/C7 unchanged).
 */
export function fadeCraniocervicalStep(raw: SpineStation[], bones: SkeletonData): number {
  const at = (n: string) => raw.find((s) => s.name === n);
  const c1 = at("atlas"), c2 = at("axis"), c3 = at("third cervical vertebra");
  if (!c1 || !c2 || !c3) return 0;
  const b2 = bodyBackAtEnd(bones, "axis", "bottom"), b3 = bodyBackAtEnd(bones, "third cervical vertebra", "top");
  if (b2 == null || b3 == null) return 0;
  const s = b3 + c3.dz - (b2 + c2.dz);
  if (s >= 0) return 0;
  c1.dz += s / 3;
  c2.dz += (2 * s) / 3;
  return s;
}

/** Midline rays run 1.3 mm off x = 0: exactly on the hm08 symmetry seam
 *  the barycentric test can miss both neighbouring triangles. */
const RAY_X = 0.0013;

/** Room kept behind the larynx at every height of its posterior face for
 *  the posterior pharyngeal wall (constrictor sheet + mucosa), m. */
export const PHARYNX_WALL_ROOM_M = 0.0025;

/**
 * Larynx where the throat-skin cap will put it (the cap is a pure z shift
 * that leaves the most protruding cartilage vertex LARYNX_SKIN_CLEARANCE_M
 * behind the skin, capLarynxInsideSkin): per 1 mm height on the midline
 * (|x| < 3 mm) the posterior face (min z) and the lumen side of that
 * posterior cartilage (cricoid lamina / arytenoids: end of the first z
 * cluster), which bounds the air column the prevertebral soft tissue is
 * measured to.
 */
export function cappedLarynxBack(cartilage: OrgansData, skin: MakeHumanSkinData): { back: (y: number) => number | null; lumen: (y: number) => number | null } | null {
  const organs = cartilage.catalog.filter((c) => LARYNX_IDS.includes(c.id) && c.id !== "epiglottis");
  if (!organs.length) return null;
  const ix = skinRayIndex(skin, 0.05, 1.3, 1.5);
  const all = cartilage.catalog.filter((c) => LARYNX_IDS.includes(c.id));
  const prot = throatProtrusion(ix, cartilage.positions, all, 2);
  const dz = prot > -LARYNX_SKIN_CLEARANCE_M ? -(prot + LARYNX_SKIN_CLEARANCE_M) : 0;
  const bins = new Map<number, number[]>();
  for (const o of organs) for (let i = 0; i < o.verts; i++) {
    const s = (o.v0 + i) * 3;
    if (Math.abs(cartilage.positions[s]) >= 0.003) continue;
    const k = Math.round(cartilage.positions[s + 1] * 1000);
    const v = bins.get(k);
    if (v) v.push(cartilage.positions[s + 2] + dz); else bins.set(k, [cartilage.positions[s + 2] + dz]);
  }
  const at = (y: number) => {
    const k = Math.round(y * 1000), z: number[] = [];
    for (let d = -1; d <= 1; d++) z.push(...(bins.get(k + d) ?? []));
    return z.sort((a, b) => a - b);
  };
  return {
    back: (y) => { const z = at(y); return z.length ? z[0] : null; },
    lumen: (y) => {
      const z = at(y);
      if (!z.length) return null;
      let e = z[0];
      for (let i = 1; i < z.length && z[i] - z[i - 1] < 0.002; i++) e = z[i];
      return e;
    },
  };
}

export function computeSpineSeat(skin: MakeHumanSkinData, bones: SkeletonData, cartilage?: OrgansData | null): SpineSeat {
  const ix = skinRayIndex(skin, 0.004, 0.8, 1.56);
  const raw: SpineStation[] = [];
  for (const name of SPINE_STATIONS) {
    const st = vertebraStats(bones, name);
    if (!st) continue;
    const hit = skinFrontBehind(ix, RAY_X, st.y);
    raw.push({
      name, y: st.y, zc: st.zc, spin: st.spin, front: st.front,
      skinBack: hit.back ?? st.spin - 0.03, skinFront: hit.front ?? st.front + 0.03, dz: 0,
      dzTip: 0, dzFront: 0, dy: 0, anchor: 0,
    });
  }
  for (const s of raw) if (RULE.has(s.name)) s.dz = Math.min(0, s.skinBack + SPINE_SEAT_POSTERIOR_M - s.spin);
  const c6 = raw.find((s) => s.name === "sixth cervical vertebra")?.dz ?? 0;
  const t6 = raw.find((s) => s.name === "sixth thoracic vertebra")?.dz ?? 0;
  for (const s of raw) {
    if (s.name in TAPER_UP) s.dz = TAPER_UP[s.name] * c6 + 0;
    if (s.name in TAPER_DOWN) s.dz = TAPER_DOWN[s.name] * t6 + 0;
  }
  // Spinous tips slant caudally, so single-station rules jitter (T6);
  // a [¼ ½ ¼] pass over C5–T8 keeps the column a smooth curve.
  const sm = raw.map((s) => s.dz);
  for (let k = 1; k < raw.length - 1; k++) {
    if (raw[k].name in TAPER_UP) continue;
    // C5 keeps its cited tip depth: smoothing it toward the C4 taper left
    // it 1.7 mm shallow, and the thyroid cartilage (floored on the C5/C6
    // body fronts) then stood 0.9 mm out of the throat skin.
    if (raw[k].name === "fifth cervical vertebra") continue;
    if (raw[k].name in TAPER_DOWN && !/^(seventh|eighth) thoracic/.test(raw[k].name)) continue;
    sm[k] = 0.25 * raw[k - 1].dz + 0.5 * raw[k].dz + 0.25 * raw[k + 1].dz;
  }
  raw.forEach((s, k) => (s.dz = sm[k] + 0));
  fadeCraniocervicalStep(raw, bones);
  // C3–C7: continuous posterior body line, lordosis in the cited range.
  // With the packed larynx given, the bodies leave room for the
  // posterior pharyngeal wall behind the capped larynx (it stood inside
  // the C4–C6 bodies). The cited prevertebral thickness at C5 (12.8 ±
  // 3.6 mm, female CT) does not fit as well: the BodyParts3D larynx is a
  // male one (29 mm AP at C5) under the MakeHuman female throat skin, and
  // the bodies cannot go further back without > 3.5 mm steps or spinous
  // tips < 7 mm under the skin.
  const larBack = cartilage ? cappedLarynxBack(cartilage, skin) : null;
  const dzFair = CERVICAL_FAIR_NAMES.map((n) => raw.find((r) => r.name === n)?.dz ?? 0);
  const cervical = fairCervicalChain(
    bones,
    dzFair,
    (y) => skinFrontBehind(ix, RAY_X, y).back,
    larBack
      ? (y) => {
          const b = larBack.back(y);
          if (b == null) return null;
          return b - PHARYNX_WALL_ROOM_M;
        }
      : undefined,
  );
  // Soft-tissue field keeps the faired dz (stations untouched): the poses
  // only re-align the bones inside the prevertebral space.
  for (const s of raw) { s.dzTip = s.dz; s.dzFront = s.dz; }
  // T6–L5: rigid chain from the seated T6 down to the sacrum.
  let chain: SpineChain | null = null;
  const t6St = raw.find((s) => s.name === "sixth thoracic vertebra");
  if (t6St && bones.catalog.some((c) => c.english === "sacrum")) {
    const cache = new Map<number, number | null>();
    const skinBack = (y: number) => {
      const q = Math.round(y * 1000);
      if (!cache.has(q)) cache.set(q, skinFrontBehind(ix, RAY_X, q / 1000).back);
      return cache.get(q)!;
    };
    try {
      chain = solveSpineChain(bones, t6St.dz, skinBack);
    } catch (err) {
      console.warn("spine chain failed, T7–L5 stay packed", err);
    }
  }
  if (chain) {
    const pose = new Map<string, ChainPose>(chain.poses.map((q) => [q.name, q]));
    for (const s of raw) {
      const q = pose.get(s.name);
      if (!q) continue;
      const b = bones.catalog.find((c) => c.english === s.name)!;
      let tip: [number, number] = [0, Infinity], fr: [number, number] = [0, -Infinity];
      for (let i = 0; i < b.verts; i++) {
        const o = (b.v0 + i) * 3;
        if (Math.abs(bones.positions[o]) >= 0.012) continue;
        const z = bones.positions[o + 2];
        if (z < tip[1]) tip = [bones.positions[o + 1], z];
        if (z > fr[1]) fr = [bones.positions[o + 1], z];
      }
      s.dzTip = rigid(q, tip)[1] - tip[1];
      s.dzFront = rigid(q, fr)[1] - fr[1];
      s.dy = q.to[0] - q.from[0];
      s.dz = q.to[1] - q.from[1];
      const k = SPINE_CHAIN_NAMES.indexOf(s.name as (typeof SPINE_CHAIN_NAMES)[number]);
      const canal = canalBackAt(bones, s.name);
      if (k >= 1 && canal !== null) s.anchor = SPINE_SEAT_GUTTER_FRACTION * (canal - s.spin) * Math.min(1, k / 2);
    }
    // Pseudo-station on the (packed) sacral base: the field fades to zero there.
    const s1 = s1Endplate(midSlice(bones, "sacrum"));
    const l5 = raw.find((s) => s.name === "fifth lumbar vertebra")!;
    const hit = skinFrontBehind(ix, RAY_X, s1.centre[0]);
    raw.push({
      name: "sacral base", y: s1.centre[0], zc: l5.zc, spin: l5.spin, front: l5.front,
      skinBack: hit.back ?? l5.skinBack, skinFront: hit.front ?? l5.skinFront, dz: 0, dzTip: 0, dzFront: 0, dy: 0, anchor: l5.anchor,
    });
  }
  // Tables, 1 mm, bottom → top; one zero station above the atlas so the
  // C1–C2 fade ramps back to the skull frame instead of stopping at C1.
  const stations = raw.slice().sort((a, b) => a.y - b.y);
  const top = stations[stations.length - 1];
  if (top.name === "atlas" && Math.abs(top.dz) > 1e-6) {
    stations.push({ ...top, name: "occiput (fade)", y: top.y + CRANIO_FADE_M, dz: 0, dzTip: 0, dzFront: 0, dy: 0 });
  }
  const y0 = stations[0].y, y1 = stations[stations.length - 1].y, step = 0.001;
  const n = Math.ceil((y1 - y0) / step) + 1;
  const T = {
    dz: new Float32Array(n), spin: new Float32Array(n), front: new Float32Array(n), back: new Float32Array(n), throat: new Float32Array(n),
    dzTip: new Float32Array(n), dzFront: new Float32Array(n), dy: new Float32Array(n), anchor: new Float32Array(n),
  };
  for (let i = 0; i < n; i++) {
    const y = y0 + i * step;
    let k = 1;
    while (k < stations.length - 1 && stations[k].y < y) k++;
    const a = stations[k - 1], b = stations[k];
    const t = Math.min(1, Math.max(0, (y - a.y) / Math.max(b.y - a.y, 1e-6)));
    const lerp = (u: number, v: number) => u + t * (v - u);
    T.dz[i] = lerp(a.dz, b.dz);
    T.dzTip[i] = lerp(a.dzTip, b.dzTip);
    T.dzFront[i] = lerp(a.dzFront, b.dzFront);
    // Sacral base → L5: the drop is eased so most of the vertical squeeze
    // falls near the sacrum, where the AP squeeze is mild, and little of it
    // near L5, where the posterior layer is already squeezed to the tip
    // depth (keeps the (y, z) Jacobian positive behind L5).
    const te = a.name === "sacral base" ? t + SPINE_SEAT_SACRAL_EASE * t * (1 - t) : t;
    T.dy[i] = a.dy + te * (b.dy - a.dy);
    T.anchor[i] = lerp(a.anchor, b.anchor);
    T.spin[i] = lerp(a.spin, b.spin);
    T.front[i] = lerp(a.front, b.front);
    const hit = skinFrontBehind(ix, RAY_X, y);
    T.back[i] = hit.back ?? lerp(a.skinBack, b.skinBack);
    T.throat[i] = hit.front ?? lerp(a.skinFront, b.skinFront);
  }
  return { stations: raw, y0, step, ...T, chain, cervical, pin: chain ? pelvisPin(bones) : null, neckSkin: skin };
}


/* ---------------------------------------------------------- pelvis pin */

/** Below the iliac crest the field narrows to the column between the
 *  iliac wings: the lateral fade blends from FADE_X0/X1 (≥ CREST_RAMP
 *  above the crest top) to PIN_X0/X1 at the crest top, so the gluteal,
 *  oblique, latissimus and quadratus attachments on the (unmoved) crest
 *  stay while the lumbar column and the muscles beside it follow the
 *  chain. A lateral fade keeps x, so it cannot fold the (y, z) map; the
 *  slow height ramp keeps its y gradient small. Ilium medial edge at the
 *  crest top: |x| ≈ 57–73 mm on the packed MakeHuman pelvis. */
export const SPINE_SEAT_PIN_X0 = 0.03;
export const SPINE_SEAT_PIN_X1 = 0.075;
export const SPINE_SEAT_CREST_RAMP = 0.1;

export interface PelvisPin { crestY: number }

/** Iliac crest top (max y of the hip bones), null without hip bones. */
export function pelvisPin(bones: SkeletonData): PelvisPin | null {
  const hips = bones.catalog.filter((c) => /^(left|right) hip bone$/.test(c.english));
  if (!hips.length) return null;
  let crestY = -Infinity;
  for (const b of hips) for (let i = 0; i < b.verts; i++) crestY = Math.max(crestY, bones.positions[(b.v0 + i) * 3 + 1]);
  return { crestY };
}

/** Lateral field weight at (x, y) with the crest narrowing. */
export function pinnedLateralWeight(pin: PelvisPin | null, x: number, y: number): number {
  if (!pin) return lateralWeight(x);
  const b = smooth((y - pin.crestY) / SPINE_SEAT_CREST_RAMP);
  const x0 = SPINE_SEAT_PIN_X0 + b * (SPINE_SEAT_FADE_X0 - SPINE_SEAT_PIN_X0);
  const x1 = SPINE_SEAT_PIN_X1 + b * (SPINE_SEAT_FADE_X1 - SPINE_SEAT_PIN_X1);
  return 1 - smooth((Math.abs(x) - x0) / (x1 - x0));
}

/* ---------------------------------------------------------------- field */

function smooth(t: number): number {
  const u = Math.min(1, Math.max(0, t));
  return u * u * (3 - 2 * u);
}

export function lateralWeight(x: number): number {
  return 1 - smooth((Math.abs(x) - SPINE_SEAT_FADE_X0) / (SPINE_SEAT_FADE_X1 - SPINE_SEAT_FADE_X0));
}

/** Column shift dz at a height (midline, m; ≤ 0). */
export function spineDzAt(seat: SpineSeat, y: number): number {
  const f = (y - seat.y0) / seat.step;
  if (f <= 0 || f >= seat.dz.length - 1) return 0;
  const i = Math.floor(f), t = f - i;
  return seat.dz[i] + t * (seat.dz[i + 1] - seat.dz[i]);
}

/** New (y, z) of a rest-frame point under the monotone AP remap:
 *    skin back … anchor  → squeezed toward the new anchor
 *    anchor … body front → linear between the new anchor and front
 *    body front … skin front → stretched to the old skin
 *  The anchor is the spinous tip on the midline and, below T6, the
 *  erector gutter in front of it off the midline. The y shift (chain
 *  stations) is full from the back skin to the body front and fades to
 *  zero toward the front skin (the abdominal wall stays). */
export function spineSeatYZ(seat: SpineSeat, x: number, y: number, z: number): [number, number] {
  const f = (y - seat.y0) / seat.step;
  if (f <= 0 || f >= seat.dz.length - 1) return [y, z];
  const i = Math.floor(f), t = f - i;
  const L = (a: Float32Array) => a[i] + t * (a[i + 1] - a[i]);
  const w = pinnedLateralWeight(seat.pin, x, y);
  const dT = L(seat.dzTip) * w, dF = L(seat.dzFront) * w, dY = L(seat.dy) * w;
  if (Math.abs(dT) < 1e-5 && Math.abs(dF) < 1e-5 && Math.abs(dY) < 1e-5) return [y, z];
  const back = L(seat.back), front = L(seat.front);
  const throat = Math.max(L(seat.throat), front + 0.003);
  // Behind the midline back skin (the paraspinal skin bulges further back
  // than the spinal furrow) tissue still slides down with the column.
  if (z <= back) return [y + dY, z];
  if (z >= throat) return [y, z];
  const A = L(seat.anchor) * smooth((Math.abs(x) - 0.005) / 0.02);
  const spin = Math.min(L(seat.spin) + A, front - 0.002);
  const spinNew = Math.max(spin + dT, back + 0.004);
  const frontNew = Math.min(front + dF + (spinNew - (spin + dT)), throat - 0.001);
  let z2: number, a: number;
  if (z < spin) {
    z2 = back + ((z - back) * (spinNew - back)) / Math.max(spin - back, 1e-6);
    // Behind the column the whole layer slides with it (a ramp to the
    // back skin would shear against the AP squeeze and fold below L5).
    a = 1;
  } else if (z <= front) {
    z2 = spinNew + ((z - spin) * (frontNew - spinNew)) / Math.max(front - spin, 1e-6);
    a = 1;
  } else {
    z2 = frontNew + ((z - front) * (throat - frontNew)) / Math.max(throat - front, 1e-6);
    a = (throat - z) / Math.max(throat - front, 1e-6);
  }
  return [y + dY * a, z2];
}

/** New z of a rest-frame point (see spineSeatYZ). */
export function spineSeatZ(seat: SpineSeat, x: number, y: number, z: number): number {
  return spineSeatYZ(seat, x, y, z)[1];
}

/* -------------------------------------------------------------- appliers */

const VERTEBRA_RE = /vertebra$|^atlas$|^axis$/;
const RIGID_FIELD_RE = /^(manubrium|body of sternum|xiphoid process)$/;
const FIELD_BONE_RE = /\brib$/;

/** Vertebrae rigid by their station shift, sternum rigid by the field at
 *  its anterior surface (it lies against the skin, so it barely moves),
 *  ribs per vertex; skull, hyoid, girdles, limbs untouched. */
export function applySpineSeatToSkeleton(bones: SkeletonData, seat: SpineSeat): SkeletonData {
  const positions = bones.positions.slice();
  const pose = new Map<string, ChainPose>([...(seat.chain?.poses ?? []), ...(seat.cervical?.poses ?? []).filter((q) => q.rot !== 0)].map((q) => [q.name, q]));
  for (const b of bones.catalog) {
    const n = b.english;
    const q = pose.get(n);
    if (q) {
      for (let i = 0; i < b.verts; i++) {
        const s = (b.v0 + i) * 3;
        const r = rigid(q, [positions[s + 1], positions[s + 2]]);
        positions[s + 1] = r[0];
        positions[s + 2] = r[1];
      }
    } else if (VERTEBRA_RE.test(n) || RIGID_FIELD_RE.test(n)) {
      let sy = 0, fx = 0, fy = 0, fz = -Infinity;
      for (let i = 0; i < b.verts; i++) {
        const s = (b.v0 + i) * 3;
        sy += positions[s + 1];
        if (positions[s + 2] > fz) { fx = positions[s]; fy = positions[s + 1]; fz = positions[s + 2]; }
      }
      sy /= b.verts;
      const dz = VERTEBRA_RE.test(n) ? spineDzAt(seat, sy) : spineSeatZ(seat, fx, fy, fz) - fz;
      if (Math.abs(dz) < 1e-6) continue;
      for (let i = 0; i < b.verts; i++) positions[(b.v0 + i) * 3 + 2] += dz;
    } else if (FIELD_BONE_RE.test(n)) {
      for (let i = 0; i < b.verts; i++) {
        const s = (b.v0 + i) * 3;
        const r = spineSeatYZ(seat, positions[s], positions[s + 1], positions[s + 2]);
        positions[s + 1] = r[0];
        positions[s + 2] = r[1];
      }
    }
  }
  return { ...bones, positions };
}

/** Neck and trunk muscles follow the field (head-joint muscles stay with
 *  the skull; the field is zero above the axis and in the limbs). */
export function applySpineSeatToMuscles(muscles: MusclesData, seat: SpineSeat, pack?: MusclesData): MusclesData {
  const positions = muscles.positions.slice();
  for (const mu of muscles.catalog) {
    if (mu.joint === "head") continue;
    for (let i = 0; i < mu.verts; i++) {
      const s = (mu.v0 + i) * 3;
      const r = spineSeatYZ(seat, positions[s], positions[s + 1], positions[s + 2]);
      positions[s + 1] = r[0];
      positions[s + 2] = r[1];
    }
  }
  const out = { ...muscles, positions };
  return seat.neckSkin ? seatPlatysmaUnderSkin(seatNeckMusclesUnderSkin(out, seat.neckSkin), seat.neckSkin, pack) : out;
}

export function applySpineSeatToOrgans(data: OrgansData, seat: SpineSeat, pred: (id: string) => boolean): OrgansData {
  const positions = data.positions.slice();
  for (const o of data.catalog) {
    if (!pred(o.id)) continue;
    for (let i = 0; i < o.verts; i++) {
      const s = (o.v0 + i) * 3;
      const r = spineSeatYZ(seat, positions[s], positions[s + 1], positions[s + 2]);
      positions[s + 1] = r[0];
      positions[s + 2] = r[1];
    }
  }
  return { ...data, positions };
}

/* ---------------------------------------------------------------- larynx */

export const LARYNX_IDS = ["thyroid_cartilage", "cricoid_cartilage", "arytenoid_cartilage", "epiglottis"];
/** Numerical clearance, as head-follow LARYNX_CLEARANCE_M (not a tissue depth). */
export const LARYNX_SKIN_CLEARANCE_M = 0.002;
/** Midline gap kept between larynx and the seated vertebral bodies (m). */
export const LARYNX_BODY_GAP_M = 0.0005;

/** Worst (largest) protrusion of a vertex set past the throat skin, m,
 *  measured per vertex along its own (x, y) line. */
export function throatProtrusion(
  ix: SkinRayIndex,
  positions: Float32Array,
  ranges: { v0: number; verts: number }[],
  stride = 1,
): number {
  let worst = -Infinity;
  for (const r of ranges) {
    for (let i = 0; i < r.verts; i += stride) {
      const s = (r.v0 + i) * 3;
      const x = positions[s], y = positions[s + 1], z = positions[s + 2];
      const { front } = skinFrontBehind(ix, x, y);
      if (front === null) continue;
      worst = Math.max(worst, z - front);
    }
  }
  return worst;
}

/** Rigid posterior shift of the seated larynx so every cartilage vertex
 *  sits behind the throat skin (own x/y line, not a ±12 mm band that
 *  caught the chin), never behind the C4–C6 body fronts. */
export function capLarynxInsideSkin(
  cartilage: OrgansData,
  skin: MakeHumanSkinData,
  seat: SpineSeat,
): { data: OrgansData; dz: number; protrusion: number } {
  const ix = skinRayIndex(skin, 0.05, 1.3, 1.5);
  const organs = cartilage.catalog.filter((c) => LARYNX_IDS.includes(c.id));
  const prot = throatProtrusion(ix, cartilage.positions, organs, 2);
  let dz = 0;
  if (prot > -LARYNX_SKIN_CLEARANCE_M) dz = -(prot + LARYNX_SKIN_CLEARANCE_M);
  // Floor: every midline cartilage vertex stays 0.5 mm in front of the
  // seated vertebral body front at its own height (official topology).
  let floorDz = -Infinity;
  for (const o of organs) {
    for (let i = 0; i < o.verts; i++) {
      const s = (o.v0 + i) * 3;
      if (Math.abs(cartilage.positions[s]) > 0.012) continue;
      const y = cartilage.positions[s + 1];
      const f = (y - seat.y0) / seat.step;
      if (f <= 0 || f >= seat.front.length - 1) continue;
      const k = Math.floor(f), t = f - k;
      const bodyFront = seat.front[k] + t * (seat.front[k + 1] - seat.front[k]) + spineDzAt(seat, y);
      floorDz = Math.max(floorDz, bodyFront + LARYNX_BODY_GAP_M - cartilage.positions[s + 2]);
    }
  }
  if (dz < floorDz) dz = Math.min(0, floorDz);
  if (dz === 0) return { data: cartilage, dz, protrusion: prot };
  const positions = cartilage.positions.slice();
  for (const o of organs) for (let i = 0; i < o.verts; i++) positions[(o.v0 + i) * 3 + 2] += dz;
  return { data: { ...cartilage, positions }, dz, protrusion: prot + dz };
}

/** Outer skin front at (x, y), cached on a 1 mm grid. */
export function skinFrontLookup(ix: SkinRayIndex): (x: number, y: number) => number | null {
  const cache = new Map<number, number | null>();
  return (x, y) => {
    const qx = Math.round(x * 1000), qy = Math.round(y * 1000);
    const key = qx * 100000 + qy;
    if (!cache.has(key)) cache.set(key, skinFrontBehind(ix, qx / 1000 + 0.0003, qy / 1000).front);
    return cache.get(key)!;
  };
}

/** Seated vertebral body front (midline) at a height. */
export function seatedBodyFrontAt(seat: SpineSeat, y: number): number | null {
  const f = (y - seat.y0) / seat.step;
  if (f <= 0 || f >= seat.front.length - 1) return null;
  const k = Math.floor(f), t = f - k;
  return seat.front[k] + t * (seat.front[k + 1] - seat.front[k]) + spineDzAt(seat, y);
}

/** Rest-frame trachea: top ring on the seated cricoid's bottom ring, then
 *  pitched about that joint into the throat (pitchNeckAirway). */
export function seatTracheaOnSpine(
  airway: NeckAirwayData,
  cartilage: OrgansData,
  skin: MakeHumanSkinData,
  seat: SpineSeat,
): { data: NeckAirwayData; pitchDeg: number; worstFrontM: number; worstBackGapM: number } {
  const cr = cartilage.catalog.find((o) => o.id === "cricoid_cartilage");
  const crPos = cr ? cartilage.positions.slice(cr.v0 * 3, (cr.v0 + cr.verts) * 3) : null;
  const onCricoid = seatNeckAirway(airway.positions, crPos, null).positions;
  const front = skinFrontLookup(skinRayIndex(skin, 0.05, 1.2, 1.5));
  const p = pitchNeckAirway(onCricoid, front, (y) => seatedBodyFrontAt(seat, y));
  return { data: { ...airway, positions: p.positions }, pitchDeg: p.pitchDeg, worstFrontM: p.worstFrontM, worstBackGapM: p.worstBackGapM };
}
