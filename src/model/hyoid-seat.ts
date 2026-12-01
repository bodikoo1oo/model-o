/**
 * Hyoid bone on the seated larynx.
 *
 * The BodyParts3D hyoid stayed where the pack put it while the thyroid
 * cartilage was carried 36 mm back under the MakeHuman throat skin
 * (followLaryngealCartilage + capLarynxInsideSkin, a pure translation):
 * the hyoid body stood 32 mm in front of the thyroid notch and its greater
 * horns 22 mm from the superior thyroid horns. Here the hyoid takes the
 * thyroid translation rigidly, i.e. the BodyParts3D hyoid–thyroid relation
 * (lower hyoid margin 12.6 mm above the notch, hyoid body front 3.8 mm
 * behind it). Sources for that relation:
 *  - hyoid bone → thyroid cartilage, parasagittal ultrasound, n = 102
 *    (53 % women), easy-laryngoscopy group 12.9 ± 4.7 mm (Front Med 2024,
 *    doi:10.3389/fmed.2024.1334595, Table 1);
 *  - lower hyoid margin → thyroid notch, cadavers, women 10.92 mm, men
 *    12.83 mm (Park et al., Korean J Otorhinolaryngol 1983;26(1):98-102),
 *    no SD;
 *  - superior thyroid horn → hyoid, CT, women n = 100: 8.65 ± 4.47 mm
 *    (Shiozawa, as cited by Saratziotis et al., Auris Nasus Larynx
 *    2021;48(6), doi:10.1016/j.anl.2020.08.006, and PMC10382800). The male
 *    BodyParts3D superior horns reach up beside the greater horns (1.5 /
 *    2.4 mm); a lift does not open that gap (+12 mm lift → 7 mm) without
 *    pushing the midline gap far past the other two, so none is applied.
 * No CT/MRI source with SD was found for the AP offset; it is the
 * BodyParts3D one.
 *
 * Muscles on the hyoid follow with a smooth field: a vertex moves by
 * w · (hyoid shift − the shift its hyoid end already had), w linear along
 * the muscle's own axis (centroid of its band within 2 mm of the mandible /
 * skull attachment → centroid of its band within 2 mm of its closest
 * approach to the hyoid), clamped to [0, 1], so the bone attachment stays
 * and the hyoid end moves fully. The thyrohyoid's ends already moved with
 * the larynx (shift − larynx shift = 0); its edges torn past 2× by the
 * infrahyoid wrap (up to 16×) get a harmonic relaxation of the
 * displacement field.
 *
 * Limitation: hyoid → menton goes from 29 to 65 mm, so geniohyoid and
 * mylohyoid lengthen 2–3× along their axis; the chin / larynx AP relation
 * of the MakeHuman throat is not changed here.
 */
import type { SkeletonData } from "./bp3d-bones.ts";
import type { MusclesData } from "./bp3d-muscles.ts";
import type { OrgansData } from "./hra-organs.ts";

/** Superior thyroid horn → hyoid, CT women (mean, SD), m (reported). */
export const HYOID_HORN_GAP_F_M: readonly [number, number] = [0.00865, 0.00447];
/** Hyoid → thyroid cartilage, ultrasound (mean, SD), m. */
export const HYOID_THYROID_US_M: readonly [number, number] = [0.0129, 0.0047];
/** Lower hyoid margin → thyroid notch, cadaver women, m (no SD). */
export const HYOID_NOTCH_PARK_F_M = 0.01092;

type V3 = [number, number, number];

/** Muscle → its non-hyoid attachment bones / cartilage, and whether its
 *  hyoid end already moved with the larynx (infrahyoid wrap). */
export const HYOID_MUSCLES: Record<string, { anchor: RegExp; onLarynx: boolean; cart?: boolean }> = {
  digastric: { anchor: /^(mandible|left temporal bone|right temporal bone)$/, onLarynx: false },
  mylohyoid: { anchor: /^mandible$/, onLarynx: false },
  geniohyoid: { anchor: /^mandible$/, onLarynx: false },
  stylohyoid: { anchor: /^(left temporal bone|right temporal bone)$/, onLarynx: false },
  thyrohyoid: { anchor: /^thyroid_cartilage/, onLarynx: true, cart: true },
};
export const HYOID_MUSCLE_RE = /^(digastric|mylohyoid|geniohyoid|stylohyoid|thyrohyoid)_[lr]$/;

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

/** Rigid hyoid shift: the thyroid translation, pack → seated. */
export function hyoidSeatShift(packedCart: OrgansData, seatedCart: OrgansData): V3 {
  const t0 = thyroidPts(packedCart), t1 = thyroidPts(seatedCart);
  const T: V3 = [0, 0, 0];
  t0.forEach((p, i) => { for (let k = 0; k < 3; k++) T[k] += (t1[i][k] - p[k]) / t0.length; });
  return T;
}

export function seatHyoidOnLarynx(bones: SkeletonData, shift: V3): SkeletonData {
  const positions = bones.positions.slice();
  for (const c of bones.catalog) {
    if (c.english !== "hyoid bone") continue;
    for (let i = 0; i < c.verts; i++) for (let k = 0; k < 3; k++) positions[(c.v0 + i) * 3 + k] += shift[k];
  }
  return { ...bones, positions };
}

/** Attachment end band of the follow field. */
const END_M = 0.002;
const ANCHOR_REACH_M = 0.005;

function nearest(p: V3, cloud: V3[]): number {
  let m = Infinity;
  for (const q of cloud) { const d = (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2; if (d < m) m = d; }
  return Math.sqrt(m);
}

/**
 * Suprahyoids and thyrohyoid after the hyoid (see the header).
 * `bones`: skeleton with the hyoid still at its old place; `shift` the
 * hyoid shift; `larynxShift` what the infrahyoid wrap already gave the
 * larynx muscles (the thyroid translation).
 */
export function followHyoidMuscles(
  muscles: MusclesData,
  bones: SkeletonData,
  seatedCart: OrgansData,
  shift: V3,
  larynxShift: V3,
  raw?: MusclesData,
): MusclesData {
  const hy0 = hyoidPts(bones);
  const hyL = hy0.map((p) => [p[0] + larynxShift[0], p[1] + larynxShift[1], p[2] + larynxShift[2]] as V3);
  const positions = muscles.positions.slice();
  for (const m of muscles.catalog) {
    if (!HYOID_MUSCLE_RE.test(m.id)) continue;
    const spec = HYOID_MUSCLES[m.id.replace(/_[lr]$/, "")];
    // Anchor groups: each attachment bone apart (the digastric's two
    // bellies run to the mandible and to the mastoid).
    const groups: V3[][] = spec.cart
      ? [thyroidPts(seatedCart)]
      : bones.catalog
          .filter((c) => spec.anchor.test((c as unknown as { english: string }).english))
          .map((c) => pts(bones, (q) => q === c));
    const hyoid = spec.onLarynx ? hyL : hy0;
    const D: V3 = spec.onLarynx ? [shift[0] - larynxShift[0], shift[1] - larynxShift[1], shift[2] - larynxShift[2]] : shift;
    const n = m.verts;
    const P = (i: number): V3 => [muscles.positions[(m.v0 + i) * 3], muscles.positions[(m.v0 + i) * 3 + 1], muscles.positions[(m.v0 + i) * 3 + 2]];
    // dH is measured from the muscle's own closest approach to the hyoid
    // (the BodyParts3D digastric tendon is ~1 cm off the bone), so that end
    // moves fully.
    const dHs = new Float64Array(n);
    let dMin = Infinity;
    for (let i = 0; i < n; i++) { dHs[i] = nearest(P(i), hyoid); dMin = Math.min(dMin, dHs[i]); }
    const cH: V3 = [0, 0, 0];
    let nH = 0;
    for (let i = 0; i < n; i++) if (dHs[i] - dMin <= END_M) { const p = P(i); for (let k = 0; k < 3; k++) cH[k] += p[k]; nH++; }
    for (let k = 0; k < 3; k++) cH[k] /= Math.max(1, nH);
    // Per anchor group: distances (subsampled cloud), band centroid; groups
    // the muscle never comes within ANCHOR_REACH_M of are dropped.
    const G: { d: Float64Array; c: V3 }[] = [];
    for (const g of groups) {
      const A = g.filter((_, i) => i % 2 === 0);
      const d = new Float64Array(n);
      let lo = Infinity;
      for (let i = 0; i < n; i++) { d[i] = nearest(P(i), A); lo = Math.min(lo, d[i]); }
      if (lo > ANCHOR_REACH_M) continue;
      const c: V3 = [0, 0, 0];
      let k0 = 0;
      for (let i = 0; i < n; i++) if (d[i] - lo <= END_M && dHs[i] - dMin > END_M) { const p = P(i); for (let k = 0; k < 3; k++) c[k] += p[k]; k0++; }
      if (!k0) continue;
      for (let k = 0; k < 3; k++) c[k] /= k0;
      G.push({ d, c });
    }
    // w linear along the axis from the nearest anchor group's band to the
    // hyoid band, clamped to [0, 1]; the shift is spread evenly along the
    // fibres.
    const w = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      if (dHs[i] - dMin <= END_M || !G.length) { w[i] = 1; continue; }
      let g = G[0];
      for (const q of G) if (q.d[i] < g.d[i]) g = q;
      const ax: V3 = [cH[0] - g.c[0], cH[1] - g.c[1], cH[2] - g.c[2]];
      const L2 = ax[0] ** 2 + ax[1] ** 2 + ax[2] ** 2 || 1;
      const p = P(i);
      const t = ((p[0] - g.c[0]) * ax[0] + (p[1] - g.c[1]) * ax[1] + (p[2] - g.c[2]) * ax[2]) / L2;
      w[i] = Math.min(1, Math.max(0, t));
    }
    for (let i = 0; i < n; i++) {
      const s = (m.v0 + i) * 3;
      for (let k = 0; k < 3; k++) positions[s + k] += w[i] * D[k];
    }
    // Only the thyrohyoid (torn by the earlier infrahyoid wrap; it lies on
    // the thyroid along its whole length, so no pinned ends) is relaxed;
    // the linear field alone keeps the suprahyoids smooth.
    if (raw && spec.onLarynx) relaxStretch(positions, muscles, m, raw);
  }
  return { ...muscles, positions };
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
 * the rest of the muscle is the boundary, so attachments stay.
 */
function relaxStretch(positions: Float32Array, muscles: MusclesData, m: MusclesData["catalog"][number], raw: MusclesData): void {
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
        if (!mark[i] || !nb[i].length) continue;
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
