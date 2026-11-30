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
 *    Hackett et al., PLOS ONE 14(9):e0222453, 2019 (thoracolumbar).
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

/** Skin/fat/ligament over the spinous tips (Hackett 2019: 13.5 − 4 mm). */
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
  "first lumbar vertebra",
] as const;

/** Stations whose dz is set by the cited posterior depth. */
const RULE = new Set<string>([
  "fifth cervical vertebra", "sixth cervical vertebra", "seventh cervical vertebra", "first thoracic vertebra",
  "second thoracic vertebra", "third thoracic vertebra", "fourth thoracic vertebra",
  "fifth thoracic vertebra", "sixth thoracic vertebra",
]);
/** Taper toward the skull (fraction of C6) and the lumbar spine (of T6).
 *  Atlas/axis stay with the already-seated skull (head-follow). */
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
};

export type SpineSeat = {
  stations: SpineStation[];
  y0: number;
  step: number;
  /** Per-height tables (1 mm). */
  dz: Float32Array;
  spin: Float32Array;
  front: Float32Array;
  back: Float32Array;
  throat: Float32Array;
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

/** Midline rays run 1.3 mm off x = 0: exactly on the hm08 symmetry seam
 *  the barycentric test can miss both neighbouring triangles. */
const RAY_X = 0.0013;

export function computeSpineSeat(skin: MakeHumanSkinData, bones: SkeletonData): SpineSeat {
  const ix = skinRayIndex(skin, 0.004);
  const raw: SpineStation[] = [];
  for (const name of SPINE_STATIONS) {
    const st = vertebraStats(bones, name);
    if (!st) continue;
    const hit = skinFrontBehind(ix, RAY_X, st.y);
    raw.push({
      name, y: st.y, zc: st.zc, spin: st.spin, front: st.front,
      skinBack: hit.back ?? st.spin - 0.03, skinFront: hit.front ?? st.front + 0.03, dz: 0,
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
    if (raw[k].name in TAPER_DOWN && !/^(seventh|eighth) thoracic/.test(raw[k].name)) continue;
    sm[k] = 0.25 * raw[k - 1].dz + 0.5 * raw[k].dz + 0.25 * raw[k + 1].dz;
  }
  raw.forEach((s, k) => (s.dz = sm[k] + 0));
  // Tables, 1 mm, bottom → top.
  const stations = raw.slice().sort((a, b) => a.y - b.y);
  const y0 = stations[0].y, y1 = stations[stations.length - 1].y, step = 0.001;
  const n = Math.ceil((y1 - y0) / step) + 1;
  const T = { dz: new Float32Array(n), spin: new Float32Array(n), front: new Float32Array(n), back: new Float32Array(n), throat: new Float32Array(n) };
  for (let i = 0; i < n; i++) {
    const y = y0 + i * step;
    let k = 1;
    while (k < stations.length - 1 && stations[k].y < y) k++;
    const a = stations[k - 1], b = stations[k];
    const t = Math.min(1, Math.max(0, (y - a.y) / Math.max(b.y - a.y, 1e-6)));
    const lerp = (u: number, v: number) => u + t * (v - u);
    T.dz[i] = lerp(a.dz, b.dz);
    T.spin[i] = lerp(a.spin, b.spin);
    T.front[i] = lerp(a.front, b.front);
    const hit = skinFrontBehind(ix, RAY_X, y);
    T.back[i] = hit.back ?? lerp(a.skinBack, b.skinBack);
    T.throat[i] = hit.front ?? lerp(a.skinFront, b.skinFront);
  }
  return { stations: raw, y0, step, ...T };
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

/** New z of a rest-frame point under the monotone AP remap. */
export function spineSeatZ(seat: SpineSeat, x: number, y: number, z: number): number {
  const f = (y - seat.y0) / seat.step;
  if (f <= 0 || f >= seat.dz.length - 1) return z;
  const i = Math.floor(f), t = f - i;
  const L = (a: Float32Array) => a[i] + t * (a[i + 1] - a[i]);
  const d = L(seat.dz) * lateralWeight(x);
  if (d > -1e-5) return z;
  const back = L(seat.back), spin = L(seat.spin), front = L(seat.front);
  const throat = Math.max(L(seat.throat), front + 0.003);
  const spinNew = Math.max(spin + d, back + 0.004);
  if (z <= back || z >= throat) return z;
  if (z < spin) return back + ((z - back) * (spinNew - back)) / Math.max(spin - back, 1e-6);
  if (z <= front) return z + (spinNew - spin);
  const frontNew = front + (spinNew - spin);
  return frontNew + ((z - front) * (throat - frontNew)) / Math.max(throat - front, 1e-6);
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
  for (const b of bones.catalog) {
    const n = b.english;
    if (VERTEBRA_RE.test(n) || RIGID_FIELD_RE.test(n)) {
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
        positions[s + 2] = spineSeatZ(seat, positions[s], positions[s + 1], positions[s + 2]);
      }
    }
  }
  return { ...bones, positions };
}

/** Neck and trunk muscles follow the field (head-joint muscles stay with
 *  the skull; the field is zero above the axis and in the limbs). */
export function applySpineSeatToMuscles(muscles: MusclesData, seat: SpineSeat): MusclesData {
  const positions = muscles.positions.slice();
  for (const mu of muscles.catalog) {
    if (mu.joint === "head") continue;
    for (let i = 0; i < mu.verts; i++) {
      const s = (mu.v0 + i) * 3;
      positions[s + 2] = spineSeatZ(seat, positions[s], positions[s + 1], positions[s + 2]);
    }
  }
  return { ...muscles, positions };
}

export function applySpineSeatToOrgans(data: OrgansData, seat: SpineSeat, pred: (id: string) => boolean): OrgansData {
  const positions = data.positions.slice();
  for (const o of data.catalog) {
    if (!pred(o.id)) continue;
    for (let i = 0; i < o.verts; i++) {
      const s = (o.v0 + i) * 3;
      positions[s + 2] = spineSeatZ(seat, positions[s], positions[s + 1], positions[s + 2]);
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
