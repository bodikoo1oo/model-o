/**
 * Hyoid bone on the seated larynx, and everything attached to it after it.
 *
 * The BodyParts3D hyoid stayed where the pack put it while the thyroid
 * cartilage was carried 36 mm back under the MakeHuman throat skin
 * (followLaryngealCartilage + capLarynxInsideSkin, a pure translation that
 * stops at the skin clearance, so the larynx cannot come forward again).
 *
 * Position, three source constraints:
 *  - hyoid → thyroid cartilage, parasagittal ultrasound, n = 102
 *    (53 % women), easy-laryngoscopy group 12.9 ± 4.7 mm (Front Med 2024,
 *    doi:10.3389/fmed.2024.1334595, Table 1); lower hyoid margin → notch,
 *    cadaver women 10.92 mm, no SD (Park et al. 1983);
 *  - H–Me (hyoidale, the anterosuperior point of the hyoid body → menton),
 *    lateral cephalograms, adult women n = 69: 49.64 ± 5.72 mm (J Contemp
 *    Dent Pract 2018, doi:10.5005/jp-journals-10024-2289, Table 2);
 *  - C3–H (anteroinferior point of C3 → hyoid), lateral cephalograms,
 *    women n = 60: 32.95 ± 3.97 mm (Diagnostics 2026;16(6):947, PMC13025588,
 *    Table 3).
 * Taking only the thyroid translation (the BodyParts3D relation, hyoid
 * front 3.8 mm behind the notch) gives H–Me 60.9 mm (+1.9 SD) and C3–H
 * 22.3 mm (−2.7 SD): the hyoid sits too far back. The hyoid therefore gets
 * the thyroid translation plus a forward (z) offset: the most forward one
 * with H–Me and C3–H both within ±0.9 SD (forward shortens the hyoid's
 * move against the fixed mandible, i.e. the suprahyoid stretch); a pure z
 * offset keeps the midline gap. What gives way is the hyoid–thyroid AP offset (BodyParts3D
 * −3.8 mm, no CT/MRI source with SD found).
 * Superior thyroid horn → hyoid, CT women n = 100: 8.65 ± 4.47 mm (Shiozawa,
 * as cited by Saratziotis et al., Auris Nasus Larynx 2021;48(6),
 * doi:10.1016/j.anl.2020.08.006, and PMC10382800) is reported, not fitted.
 *
 * Muscles on the hyoid follow with a smooth field (followHyoidMuscles).
 */
import type { SkeletonData } from "./bp3d-bones.ts";
import type { MusclesData } from "./bp3d-muscles.ts";
import type { OrgansData } from "./hra-organs.ts";
import { skinFrontBehind, skinRayIndex } from "./spine-seat.ts";
import { larynxColumnLimit } from "./pharynx-seat.ts";
import type { MakeHumanSkinData } from "./mh-skin.ts";

/** Superior thyroid horn → hyoid, CT women (mean, SD), m (reported). */
export const HYOID_HORN_GAP_F_M: readonly [number, number] = [0.00865, 0.00447];
/** Hyoid → thyroid cartilage, ultrasound (mean, SD), m. */
export const HYOID_THYROID_US_M: readonly [number, number] = [0.0129, 0.0047];
/** Lower hyoid margin → thyroid notch, cadaver women, m (no SD). */
export const HYOID_NOTCH_PARK_F_M = 0.01092;
/** H–Me, cephalometric, adult women (mean, SD), m. */
export const HYOID_H_ME_F_M: readonly [number, number] = [0.04964, 0.00572];
/** C3–H, cephalometric, adult women (mean, SD), m. */
export const HYOID_C3_H_F_M: readonly [number, number] = [0.03295, 0.00397];

/** Fitted hyoid landmarks stay within this many SD of the source means. */
export const HYOID_Z_MAX = 0.9;

type V3 = [number, number, number];

/** Muscle → its non-hyoid attachment(s). `bone`: attachment bones; `cart`:
 *  on the thyroid cartilage; `far`: also held at its own far end (soft
 *  attachment: tongue, pharyngeal raphe); `belly`: only the superior belly
 *  follows (omohyoid, intermediate tendon held by its fascial sling);
 *  `attach`: the BodyParts3D mesh does not reach the hyoid (omohyoid ends
 *  38 mm short in the pack), its end is carried onto it; `sling`: the
 *  intermediate tendon slides in its fibrous sling (digastric, Gray 1918),
 *  it only comes back to its pack distance from the hyoid; `larynx`: its
 *  contact with the laryngeal cartilages is held too (straps under the
 *  pretracheal fascia on the thyroid lamina, constrictor wall behind the
 *  larynx), so the forward part of the hyoid shift does not carry them
 *  out of the throat skin or into the larynx. */
export const HYOID_MUSCLES: Record<string, { bone?: RegExp; cart?: boolean; far?: boolean; belly?: boolean; attach?: boolean; sling?: boolean; larynx?: boolean }> = {
  digastric: { bone: /^(mandible|left temporal bone|right temporal bone)$/, sling: true },
  mylohyoid: { bone: /^mandible$/ },
  geniohyoid: { bone: /^mandible$/ },
  stylohyoid: { bone: /^(left temporal bone|right temporal bone)$/ },
  genioglossus: { bone: /^mandible$/, far: true },
  hyoglossus: { far: true },
  middle_pharyngeal_constrictor: { far: true, larynx: true },
  thyrohyoid: { cart: true },
  sternohyoid: { bone: /^(manubrium|left clavicle|right clavicle)$/, larynx: true },
  omohyoid: { bone: /^(left scapula|right scapula)$/, belly: true, attach: true, larynx: true },
};
export const HYOID_MUSCLE_RE = new RegExp(`^(${Object.keys(HYOID_MUSCLES).join("|")})_[lr]$`);

function pts(d: { positions: Float32Array; catalog: { v0: number; verts: number }[] }, pick: (c: { v0: number; verts: number }) => boolean): V3[] {
  const o: V3[] = [];
  for (const c of d.catalog) {
    if (!pick(c)) continue;
    for (let i = 0; i < c.verts; i++) { const s = (c.v0 + i) * 3; o.push([d.positions[s], d.positions[s + 1], d.positions[s + 2]]); }
  }
  return o;
}
export const hyoidPts = (b: SkeletonData) => pts(b, (c) => (c as unknown as { english: string }).english === "hyoid bone");
export const thyroidPts = (c: OrgansData) => pts(c, (o) => /^thyroid_cartilage/.test((o as unknown as { id: string }).id));

/** Landmarks of the hyoid–thyroid relation (m): midline gap lower hyoid
 *  margin → thyroid notch, AP hyoid body front − notch, horn gaps L / R. */
export function hyoidThyroidRelation(hy: V3[], th: V3[]): { gap: number; ap: number; horn: [number, number] } {
  const mid = th.filter((p) => Math.abs(p[0]) < 0.0015);
  const notch = mid.reduce((a, p) => (p[1] > a[1] ? p : a), mid[0]);
  const body = hy.filter((p) => Math.abs(p[0]) < 0.006);
  const lo = Math.min(...body.map((p) => p[1])), front = Math.max(...body.map((p) => p[2]));
  const hornGap = (sg: number) => {
    const tip = th.filter((p) => sg * p[0] > 0.01).reduce((a, p) => (p[1] > a[1] ? p : a), [0, -Infinity, 0] as V3);
    let m = Infinity;
    for (const q of hy) if (sg * q[0] > 0.005) m = Math.min(m, Math.hypot(q[0] - tip[0], q[1] - tip[1], q[2] - tip[2]));
    return m;
  };
  return { gap: lo - notch[1], ap: front - notch[2], horn: [hornGap(1), hornGap(-1)] };
}

/** Cephalometric landmarks (m): hyoidale (anterosuperior point of the
 *  midline hyoid body), menton (lowest midline symphysis point), C3
 *  anteroinferior point; H–Me and C3–H in the sagittal plane. */
export function hyoidCephalometry(bones: SkeletonData): { hMe: number; c3H: number; H: V3; Me: V3; C3: V3 } {
  const named = (re: RegExp) => pts(bones, (c) => re.test((c as unknown as { english: string }).english)).filter((p) => Math.abs(p[0]) < 0.004);
  const body = named(/^hyoid bone$/);
  const H = body.reduce((a, p) => (p[1] + p[2] > a[1] + a[2] ? p : a));
  const Me = named(/^mandible$/).reduce((a, p) => (p[1] < a[1] ? p : a));
  const c3 = named(/^third cervical vertebra$/);
  const zMax = Math.max(...c3.map((p) => p[2]));
  const C3 = c3.filter((p) => p[2] > zMax - 0.006).reduce((a, p) => (p[2] - p[1] > a[2] - a[1] ? p : a));
  return { hMe: Math.hypot(H[1] - Me[1], H[2] - Me[2]), c3H: Math.hypot(H[1] - C3[1], H[2] - C3[2]), H, Me, C3 };
}

/** Hyoid seat: thyroid translation (pack → seated, `larynx`) plus the
 *  forward offset fitted to H–Me and C3–H (see the header). */
export function hyoidSeat(packedCart: OrgansData, seatedCart: OrgansData, bones: SkeletonData): { shift: V3; larynx: V3; forward: number } {
  const t0 = thyroidPts(packedCart), t1 = thyroidPts(seatedCart);
  const T: V3 = [0, 0, 0];
  t0.forEach((p, i) => { for (let k = 0; k < 3; k++) T[k] += (t1[i][k] - p[k]) / t0.length; });
  // Forward offsets (0–30 mm, 0.1 mm steps) with H–Me and C3–H both within
  // ±HYOID_Z_MAX SD; of those the most forward one, since every millimetre
  // forward shortens the hyoid's move against the fixed mandible (the
  // suprahyoid stretch). None: least sum of squared z-scores.
  let forward = 0, best = Infinity, feasible = false;
  for (let fz = 0; fz <= 0.03 + 1e-9; fz += 0.0001) {
    const c = hyoidCephalometry(seatHyoidOnLarynx(bones, [T[0], T[1], T[2] + fz]));
    const z1 = (c.hMe - HYOID_H_ME_F_M[0]) / HYOID_H_ME_F_M[1], z2 = (c.c3H - HYOID_C3_H_F_M[0]) / HYOID_C3_H_F_M[1];
    if (Math.abs(z1) <= HYOID_Z_MAX && Math.abs(z2) <= HYOID_Z_MAX) { forward = fz; feasible = true; }
    else if (!feasible && z1 * z1 + z2 * z2 < best) { best = z1 * z1 + z2 * z2; forward = fz; }
  }
  return { shift: [T[0], T[1], T[2] + forward], larynx: T, forward };
}

export function seatHyoidOnLarynx(bones: SkeletonData, shift: V3): SkeletonData {
  const positions = bones.positions.slice();
  for (const c of bones.catalog) {
    if (c.english !== "hyoid bone") continue;
    for (let i = 0; i < c.verts; i++) for (let k = 0; k < 3; k++) positions[(c.v0 + i) * 3 + k] += shift[k];
  }
  return { ...bones, positions };
}

function nearest(p: V3, cloud: V3[]): number {
  let m = Infinity;
  for (const q of cloud) { const d = (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2; if (d < m) m = d; }
  return Math.sqrt(m);
}

/** Hyoid / anchor band width and bone reach (m), held bone contact and
 *  far band (fractions of the geodesic length from the hyoid band),
 *  attachment gap (m). */
const END_M = 0.002;
const ANCHOR_REACH_M = 0.012;
const ANCHOR_FAR_FRAC = 0.5;
const HOLD_K = 1.1;
const FAR_FRAC = 0.85;
const ATTACH_GAP_M = 0.001;
/** Straps kept this far behind the throat skin (m). */
const STRAP_SKIN_M = 0.0005;
/** Constrictor verts this close behind the larynx are its wall (m). */
const WALL_PIN_M = 0.003;
/** …and may press into the larynx surface by this much (pharynx-seat test). */
const WALL_SLACK_M = 0.0005;
const CONSTRICTOR_RELAX_ROUNDS = 8;

function neighbours(muscles: MusclesData, m: MusclesData["catalog"][number], P: (i: number) => V3): [number, number][][] {
  const nb: [number, number][][] = Array.from({ length: m.verts }, () => []);
  for (let t = 0; t < m.indices; t += 3) for (let e = 0; e < 3; e++) {
    const a = muscles.indices[m.i0 + t + e], b = muscles.indices[m.i0 + t + ((e + 1) % 3)];
    if (nb[a].some(([j]) => j === b)) continue;
    const pa = P(a), pb = P(b), l = Math.hypot(pa[0] - pb[0], pa[1] - pb[1], pa[2] - pb[2]);
    nb[a].push([b, l]); nb[b].push([a, l]);
  }
  return nb;
}

/** Geodesic (mesh-edge Dijkstra) distance from a vertex set. */
function geodesic(nb: [number, number][][], src: number[]): Float64Array {
  const n = nb.length, d = new Float64Array(n).fill(Infinity);
  const heap: [number, number][] = [];
  const push = (x: [number, number]) => { heap.push(x); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
  const pop = () => { const top = heap[0], last = heap.pop()!; if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
  for (const s of src) { d[s] = 0; push([0, s]); }
  while (heap.length) {
    const [dist, i] = pop();
    if (dist > d[i]) continue;
    for (const [j, l] of nb[i]) if (dist + l < d[j]) { d[j] = dist + l; push([d[j], j]); }
  }
  return d;
}

/**
 * Everything attached to the hyoid after it: suprahyoids, genioglossus,
 * hyoglossus, middle constrictor (greater horns), thyrohyoid, sternohyoid,
 * omohyoid. A muscle's hyoid end is wherever it already was: at the pack
 * hyoid (`bones`) or carried with the larynx (that + `larynxShift`); it
 * moves by the rest of the hyoid shift. Field: w = gA / (gA + gH), gA / gH
 * the geodesic distances over the muscle mesh to its anchor band (within
 * 2 mm of its attachment bone / cartilage, plus its far end for soft
 * attachments) and to its hyoid band (within 2 mm of its own closest
 * approach to the hyoid), so the shift is spread along the fibres and both
 * attachments stay. The omohyoid (pack mesh 38 mm short of the hyoid) has
 * its end carried onto the hyoid's lower border (1 mm gap) over its
 * superior belly only. Edges torn past 2× by the earlier infrahyoid wrap
 * (thyrohyoid) get a harmonic relaxation (relaxStretch).
 */
export function followHyoidMuscles(
  muscles: MusclesData,
  bones: SkeletonData,
  seatedCart: OrgansData,
  shift: V3,
  larynxShift: V3,
  raw?: MusclesData,
  report?: Map<string, { forced: number; d: number; w?: Float64Array; pin?: Uint8Array; band?: number[]; anchor?: Set<number> }>,
  skin?: MakeHumanSkinData,
): MusclesData {
  const skinIx = skin ? skinRayIndex(skin, 0.06, 1.3, 1.52) : null;
  let larynxLimit: ((x: number, y: number) => number) | null = null;
  const hy0 = hyoidPts(bones);
  const hyL = hy0.map((p) => [p[0] + larynxShift[0], p[1] + larynxShift[1], p[2] + larynxShift[2]] as V3);
  const hyN = hy0.map((p) => [p[0] + shift[0], p[1] + shift[1], p[2] + shift[2]] as V3);
  const sub = (c: V3[]) => c.filter((_, i) => i % 2 === 0);
  const positions = muscles.positions.slice();
  for (const m of muscles.catalog) {
    if (!HYOID_MUSCLE_RE.test(m.id)) continue;
    const spec = HYOID_MUSCLES[m.id.replace(/_[lr]$/, "")];
    const n = m.verts;
    const P = (i: number): V3 => [muscles.positions[(m.v0 + i) * 3], muscles.positions[(m.v0 + i) * 3 + 1], muscles.positions[(m.v0 + i) * 3 + 2]];
    // Where this muscle's hyoid end is now.
    const dO = new Float64Array(n), dL = new Float64Array(n);
    let mO = Infinity, mL = Infinity;
    const s0 = sub(hy0), sL = sub(hyL);
    for (let i = 0; i < n; i++) { dO[i] = nearest(P(i), s0); dL[i] = nearest(P(i), sL); mO = Math.min(mO, dO[i]); mL = Math.min(mL, dL[i]); }
    const onLarynx = mL < mO;
    const dH = onLarynx ? dL : dO, dMin = Math.min(mO, mL);
    const hyoidBand: number[] = [];
    for (let i = 0; i < n; i++) if (dH[i] - dMin <= END_M) hyoidBand.push(i);
    let D: V3 = onLarynx ? [shift[0] - larynxShift[0], shift[1] - larynxShift[1], shift[2] - larynxShift[2]] : [...shift];
    if (spec.attach) {
      // End centroid → closest point of the seated hyoid, minus the gap.
      const c: V3 = [0, 0, 0];
      for (const i of hyoidBand) { const p = P(i); for (let k = 0; k < 3; k++) c[k] += p[k] / hyoidBand.length; }
      let q = hyN[0], best = Infinity;
      for (const h of hyN) { const e = Math.hypot(h[0] - c[0], h[1] - c[1], h[2] - c[2]); if (e < best) { best = e; q = h; } }
      const k = Math.max(0, best - ATTACH_GAP_M) / (best || 1);
      D = [(q[0] - c[0]) * k, (q[1] - c[1]) * k, (q[2] - c[2]) * k];
    }
    if (spec.sling && raw) {
      // Intermediate tendon through its fibrous sling on the hyoid: it
      // slides, so it only has to come back to its pack distance from the
      // hyoid, not onto the bone.
      const rm0 = raw.catalog.find((c) => c.id === m.id);
      if (rm0 && rm0.verts === n) {
        let packGap = Infinity;
        for (let i = 0; i < n; i += 2) packGap = Math.min(packGap, nearest([raw.positions[(rm0.v0 + i) * 3], raw.positions[(rm0.v0 + i) * 3 + 1], raw.positions[(rm0.v0 + i) * 3 + 2]], s0));
        const sN = sub(hyN), bandP = hyoidBand.map(P);
        for (let f = 0; f <= 1.0001; f += 0.02) {
          let g = Infinity;
          for (const p of bandP) g = Math.min(g, nearest([p[0] + f * D[0], p[1] + f * D[1], p[2] + f * D[2]], sN));
          if (g <= packGap || f > 0.999) { D = [D[0] * f, D[1] * f, D[2] * f]; break; }
        }
      }
    }
    const nb = neighbours(muscles, m, P);
    const gH = geodesic(nb, hyoidBand);
    // Anchor band: within reach of the attachment bones / cartilage, plus
    // the far end (soft attachments) or as the fallback.
    const anchorSet = new Set<number>();
    const clouds: V3[][] = spec.cart
      ? [thyroidPts(seatedCart)]
      : spec.bone
        ? bones.catalog.filter((c) => spec.bone!.test((c as unknown as { english: string }).english)).map((c) => pts(bones, (q) => q === c))
        : [];
    if (spec.larynx) clouds.push(pts(seatedCart, () => true));
    let gHmax = 0;
    for (let i = 0; i < n; i++) if (Number.isFinite(gH[i])) gHmax = Math.max(gHmax, gH[i]);
    for (const [ci, cl] of clouds.entries()) {
      const onCart = spec.larynx === true && ci === clouds.length - 1;
      const A = sub(cl);
      const d = new Float64Array(n);
      let lo = Infinity;
      for (let i = 0; i < n; i++) { d[i] = nearest(P(i), A); lo = Math.min(lo, d[i]); }
      if (lo > ANCHOR_REACH_M) continue;
      // Bone contact near the hyoid end slides over the bone; only the
      // contact in the far half (geodesic from the hyoid band) and at least
      // HOLD_K·|shift| from it is held: a fibre of length L whose ends part
      // by |D| stretches by about 1 + |D|/L, so L ≥ |D| keeps it ≤ 2×
      // (not for the thyrohyoid, which lies on the cartilage throughout).
      const contact: number[] = [];
      for (let i = 0; i < n; i++) if (d[i] - lo <= END_M && dH[i] - dMin > END_M) contact.push(i);
      // Cartilage contact is held all along (no room in front of the larynx:
      // it sits at its skin clearance).
      if (spec.cart || onCart) { for (const i of contact) anchorSet.add(i); continue; }
      const hold = Math.max(ANCHOR_FAR_FRAC * gHmax, HOLD_K * Math.hypot(...D));
      const held = contact.filter((i) => Number.isFinite(gH[i]) && gH[i] >= hold);
      if (held.length) { for (const i of held) anchorSet.add(i); continue; }
      // Attachment shorter than that: still held, at its far end (the
      // stretch is then forced by the geometry, see the report).
      let cMax = 0;
      for (const i of contact) if (Number.isFinite(gH[i])) cMax = Math.max(cMax, gH[i]);
      for (const i of contact) if (Number.isFinite(gH[i]) && gH[i] >= cMax - END_M) anchorSet.add(i);
    }
    if (spec.far || !anchorSet.size) {
      for (let i = 0; i < n; i++) if (Number.isFinite(gH[i]) && gH[i] >= FAR_FRAC * gHmax) anchorSet.add(i);
    }
    const gA = geodesic(nb, [...anchorSet]);
    let gAend = 0;
    if (spec.belly) { for (const i of hyoidBand) if (Number.isFinite(gA[i])) gAend = Math.max(gAend, gA[i]); }
    const w = new Float64Array(n), pin = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      let a = gA[i];
      const h = gH[i];
      if (spec.belly && Number.isFinite(a)) a = Math.max(0, a - 0.5 * gAend);
      if (dH[i] - dMin <= END_M) { w[i] = 1; pin[i] = 1; }
      else if (anchorSet.has(i)) { w[i] = 0; pin[i] = 1; }
      else if (!Number.isFinite(a) && !Number.isFinite(h)) w[i] = 0;
      else if (!Number.isFinite(a)) w[i] = 1;
      else if (!Number.isFinite(h)) w[i] = 0;
      else w[i] = a / (a + h + 1e-12);
    }
    if (report) {
      // Forced stretch: straight hyoid-band → nearest anchor-band vertex,
      // before vs after the shift (a lower bound on the fibre stretch).
      const A = [...anchorSet].map(P);
      let forced = 1;
      for (const i of hyoidBand) {
        const p = P(i);
        let best = Infinity, q: V3 = p;
        for (const a of A) { const e = Math.hypot(a[0] - p[0], a[1] - p[1], a[2] - p[2]); if (e < best) { best = e; q = a; } }
        if (!Number.isFinite(best) || best < 1e-4) continue;
        forced = Math.max(forced, Math.hypot(p[0] + D[0] - q[0], p[1] + D[1] - q[1], p[2] + D[2] - q[2]) / best);
      }
      report.set(m.id, { forced, d: Math.hypot(...D) });
    }
    const rm = raw?.catalog.find((c) => c.id === m.id);
    if (report?.has(m.id)) Object.assign(report.get(m.id)!, { w, pin, band: hyoidBand, anchor: anchorSet });
    for (let i = 0; i < n; i++) {
      const s = (m.v0 + i) * 3;
      for (let k = 0; k < 3; k++) positions[s + k] += w[i] * D[k];
    }
    // Edges the earlier seats already tore past 2× (infrahyoid wrap):
    // harmonic relaxation of the whole displacement (no pinned ends; the
    // thyrohyoid lies on the thyroid along its whole length). Not the
    // constrictor: the pharynx seat's wall shape behind the larynx would be
    // undone (it then runs into the larynx).
    if (raw && rm && rm.verts === n && !spec.far && worstStretch(muscles.positions, m, raw, rm, nb) > 2) relaxStretch(positions, muscles, m, raw, new Uint8Array(n));
    if (raw && rm && rm.verts === n && spec.far && spec.larynx && worstStretch(positions, m, raw, rm, nb) > 3) {
      // Constrictor: the wall the pharynx seat laid on the larynx's back
      // (≤ WALL_PIN_M behind it) and the hyoid/larynx bands stay; the rest
      // relaxes.
      larynxLimit ??= larynxColumnLimit(seatedCart);
      const hold = pin.slice(), reach = HOLD_K * Math.hypot(...D);
      for (let i = 0; i < n; i++) {
        const s = (m.v0 + i) * 3;
        const lim = larynxLimit(muscles.positions[s], muscles.positions[s + 1]);
        if (Number.isFinite(lim) && lim - muscles.positions[s + 2] <= WALL_PIN_M) hold[i] = 1;
        // Hyoid band and larynx wall closer than |D| apart: neither is held
        // there (a fibre shorter than its ends' parting tears).
        if (w[i] === 1 ? gA[i] < reach : hold[i] && gH[i] < reach) hold[i] = 0;
      }
      // Edges torn past 2× (by the pharynx seat, or still after a pass)
      // free their ends and those ends' neighbours; up to
      // CONSTRICTOR_RELAX_ROUNDS passes.
      const R0 = raw.positions;
      for (let k = 0; k < CONSTRICTOR_RELAX_ROUNDS; k++) {
        let torn = 0;
        for (let t = 0; t < m.indices; t += 3) for (let e = 0; e < 3; e++) {
          const a = muscles.indices[m.i0 + t + e], b = muscles.indices[m.i0 + t + ((e + 1) % 3)];
          const sa = (m.v0 + a) * 3, sb = (m.v0 + b) * 3, ra = (rm.v0 + a) * 3, rb = (rm.v0 + b) * 3;
          const l0 = Math.hypot(R0[ra] - R0[rb], R0[ra + 1] - R0[rb + 1], R0[ra + 2] - R0[rb + 2]);
          if (l0 > 1e-5 && Math.hypot(positions[sa] - positions[sb], positions[sa + 1] - positions[sb + 1], positions[sa + 2] - positions[sb + 2]) > 2 * l0) {
            torn++;
            for (const v of [a, b]) { hold[v] = 0; if (k) for (const [j] of nb[v]) hold[j] = 0; }
          }
        }
        if (!torn) break;
        relaxStretch(positions, muscles, m, raw, hold);
      }
      // What was behind the larynx in the posterior wall (|x| < 8 mm, the
      // pharynx seat's column) stays behind its back surface.
      for (let i = 0; i < n; i++) {
        const s = (m.v0 + i) * 3;
        if (Math.abs(positions[s]) >= 0.008) continue;
        const lim0 = larynxLimit(muscles.positions[s], muscles.positions[s + 1]);
        if (!Number.isFinite(lim0) || muscles.positions[s + 2] > lim0 + WALL_SLACK_M) continue;
        const lim = larynxLimit(positions[s], positions[s + 1]);
        if (Number.isFinite(lim) && positions[s + 2] > lim + WALL_SLACK_M) positions[s + 2] = lim + WALL_SLACK_M;
      }

    }
    if (skinIx && spec.larynx && !spec.far) {
      // Straps the hyoid seat moved stay behind the throat skin.
      for (let i = 0; i < n; i++) {
        const s = (m.v0 + i) * 3;
        if (Math.hypot(positions[s] - muscles.positions[s], positions[s + 1] - muscles.positions[s + 1], positions[s + 2] - muscles.positions[s + 2]) < 1e-5) continue;
        const h = skinFrontBehind(skinIx, positions[s] + 0.0003, positions[s + 1]);
        if (h.front == null || h.back == null || h.front - h.back < 0.005) continue;
        if (positions[s + 2] > h.front - STRAP_SKIN_M) positions[s + 2] = Math.max(Math.min(muscles.positions[s + 2], positions[s + 2]), h.front - STRAP_SKIN_M);
      }
    }
  }
  return { ...muscles, positions };
}

/** Worst edge stretch (edges ≥ 1 mm in the pack) of `P` vs the pack. */
function worstStretch(P: Float32Array, m: MusclesData["catalog"][number], raw: MusclesData, rm: MusclesData["catalog"][number], nb: [number, number][][]): number {
  const R = raw.positions;
  let worst = 0;
  for (let i = 0; i < m.verts; i++) for (const [j] of nb[i]) {
    if (j < i) continue;
    const l0 = Math.hypot(R[(rm.v0 + i) * 3] - R[(rm.v0 + j) * 3], R[(rm.v0 + i) * 3 + 1] - R[(rm.v0 + j) * 3 + 1], R[(rm.v0 + i) * 3 + 2] - R[(rm.v0 + j) * 3 + 2]);
    if (l0 < 0.001) continue;
    worst = Math.max(worst, Math.hypot(P[(m.v0 + i) * 3] - P[(m.v0 + j) * 3], P[(m.v0 + i) * 3 + 1] - P[(m.v0 + j) * 3 + 1], P[(m.v0 + i) * 3 + 2] - P[(m.v0 + j) * 3 + 2]) / l0);
  }
  return worst;
}

/** Edge stretch vs the official pack above which the displacement field is
 *  relaxed (the infrahyoid wrap tore the thyrohyoid's medial edge up to
 *  16×, the hyoid shift stretches the suprahyoid edges locally). */
export const HYOID_STRETCH_RELAX = 1.6;

/**
 * Harmonic relaxation of a muscle's displacement field (pack → seated)
 * where its edges stretch more than HYOID_STRETCH_RELAX: those vertices
 * and 3 rings around them take the mean displacement of their neighbours
 * (Jacobi, 150 passes × up to 6 rounds, only while some edge is > 2×);
 * the rest of the muscle and the pinned attachment bands are the
 * boundary, so attachments stay.
 */
function relaxStretch(positions: Float32Array, muscles: MusclesData, m: MusclesData["catalog"][number], raw: MusclesData, pin: Uint8Array): void {
  const rm = raw.catalog.find((c) => c.id === m.id);
  if (!rm || rm.verts !== m.verts) return;
  const n = m.verts, idx = muscles.indices, R = raw.positions;
  const nb: number[][] = Array.from({ length: n }, () => []);
  const edges: [number, number][] = [];
  for (let t = 0; t < m.indices; t += 3) for (let e = 0; e < 3; e++) {
    const a = idx[m.i0 + t + e], b = idx[m.i0 + t + ((e + 1) % 3)];
    if (a < b) edges.push([a, b]);
    if (!nb[a].includes(b)) { nb[a].push(b); nb[b].push(a); }
  }
  const d = new Float64Array(n * 3);
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) d[i * 3 + k] = positions[(m.v0 + i) * 3 + k] - R[(rm.v0 + i) * 3 + k];
  const len = (i: number, j: number, cur: boolean) => {
    let s = 0;
    for (let k = 0; k < 3; k++) {
      const a = R[(rm.v0 + i) * 3 + k] + (cur ? d[i * 3 + k] : 0), b = R[(rm.v0 + j) * 3 + k] + (cur ? d[j * 3 + k] : 0);
      s += (a - b) ** 2;
    }
    return Math.sqrt(s);
  };
  for (let round = 0; round < 6; round++) {
    let mark = new Uint8Array(n), worst = 0;
    for (const [a, b] of edges) {
      const l0 = len(a, b, false);
      if (l0 <= 1e-5) continue;
      const q = len(a, b, true) / l0;
      worst = Math.max(worst, q);
      if (q > HYOID_STRETCH_RELAX) mark[a] = mark[b] = 1;
    }
    // Only muscles torn past 2× are relaxed.
    if (worst <= 2) break;
    for (let r = 0; r < 3; r++) {
      const nx = mark.slice();
      for (let i = 0; i < n; i++) if (mark[i]) for (const j of nb[i]) nx[j] = 1;
      mark = nx;
    }
    for (let it = 0; it < 150; it++) {
      for (let i = 0; i < n; i++) {
        if (!mark[i] || pin[i] || !nb[i].length) continue;
        for (let k = 0; k < 3; k++) {
          let s = 0;
          for (const j of nb[i]) s += d[j * 3 + k];
          d[i * 3 + k] = s / nb[i].length;
        }
      }
    }
  }
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) positions[(m.v0 + i) * 3 + k] = R[(rm.v0 + i) * 3 + k] + d[i * 3 + k];
}
