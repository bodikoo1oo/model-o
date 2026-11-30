/**
 * Display-time rigid seating of the official HRA eyes into the BodyParts3D
 * bony orbits. The packed eyes had followed the brain's neurocranium
 * translation (+137 mm anterior), which left them in front of and lateral
 * to the sockets (shot 150). Vertices are only translated, never reshaped.
 *
 * The globe centre is the midpoint of the medial (lacrimal) and lateral
 * (zygomatic) anterior orbital rims in the palpebral height band; the
 * cornea apex is placed just behind the orbital rim line (and behind the
 * MakeHuman skin front when that is provided). The stature-scaled official
 * BP3D rim midpoint is ~60.7 mm, matching ANSUR II female IPD 61.71 mm
 * (n=1986). A previous face-only radial skin clamp had crushed the sockets
 * to ~34 mm; that clamp is no longer applied.
 */
import { ANSUR_IPD_MM } from "./body.ts";
import type { SkeletonData } from "./bp3d-bones.ts";
import type { MusclesData } from "./bp3d-muscles.ts";
import type { MakeHumanSkinData } from "./mh-skin.ts";
import type { OrganCatalogEntry, OrgansData } from "./hra-organs.ts";

/** Numerical clearance, not a published corneal depth. */
export const EYE_CORNEA_CLEARANCE_MM = 1.5;

/** Extraocular_l in MUS2 also contains stray longus-colli verts; drop them. */
const CONE_Y_MIN = 1.48;

const ORBIT_BONE = /lacrimal|zygomatic|frontal bone|maxilla|ethmoid|sphenoid/;
const RIM_BONE = /zygomatic|frontal bone|maxilla/;

export type EyeId = "eye_l" | "eye_r";
export type Vec3 = [number, number, number];

export type EyeSeat = {
  id: EyeId;
  translation: Vec3;
  packedCentroid: Vec3;
  targetCentroid: Vec3;
  /** Resulting interpupillary distance after seating, millimetres. */
  ipdMm: number;
  ansurIpdMm: number;
  corneaClearanceMm: number;
};

export type EyeSeatOpts = {
  muscles?: MusclesData;
  skin?: MakeHumanSkinData;
};

function sideOf(id: EyeId): "left" | "right" {
  return id === "eye_l" ? "left" : "right";
}

function pushVert(out: number[], x: number, y: number, z: number) {
  out.push(x, y, z);
}

function mean(p: number[]): Vec3 {
  let cx = 0, cy = 0, cz = 0;
  const n = p.length / 3;
  for (let i = 0; i < p.length; i += 3) {
    cx += p[i];
    cy += p[i + 1];
    cz += p[i + 2];
  }
  return [cx / n, cy / n, cz / n];
}

export type Aabb = { min: Vec3; max: Vec3 };

export function aabbOf(p: ArrayLike<number>): Aabb {
  let minx = Infinity, miny = Infinity, minz = Infinity;
  let maxx = -Infinity, maxy = -Infinity, maxz = -Infinity;
  for (let i = 0; i < p.length; i += 3) {
    const x = p[i], y = p[i + 1], z = p[i + 2];
    if (x < minx) minx = x; if (y < miny) miny = y; if (z < minz) minz = z;
    if (x > maxx) maxx = x; if (y > maxy) maxy = y; if (z > maxz) maxz = z;
  }
  return { min: [minx, miny, minz], max: [maxx, maxy, maxz] };
}

export function pointInAabb(c: ArrayLike<number>, box: Aabb, pad = 0): boolean {
  return (
    c[0] >= box.min[0] - pad && c[0] <= box.max[0] + pad &&
    c[1] >= box.min[1] - pad && c[1] <= box.max[1] + pad &&
    c[2] >= box.min[2] - pad && c[2] <= box.max[2] + pad
  );
}

/** Official orbit-forming bone verts in the orbital cavity window, one side. */
export function orbitCavityVerts(bones: SkeletonData, side: "left" | "right"): Float32Array {
  const acc: number[] = [];
  for (const bone of bones.catalog) {
    const n = bone.english.toLowerCase();
    if (!ORBIT_BONE.test(n)) continue;
    if (n.includes("left ") && side === "right") continue;
    if (n.includes("right ") && side === "left") continue;
    for (let i = 0; i < bone.verts; i++) {
      const s = (bone.v0 + i) * 3;
      const x = bones.positions[s], y = bones.positions[s + 1], z = bones.positions[s + 2];
      if (n.includes("frontal") || n.includes("ethmoid") || n.includes("sphenoid")) {
        if (side === "left" && x < -0.002) continue;
        if (side === "right" && x > 0.002) continue;
        if (n.includes("frontal") && (y > 1.555 || z < 0.10)) continue;
        if (n.includes("sphenoid") && (y < 1.49 || z < 0.09)) continue;
      }
      if (n.includes("zygomatic") && y < 1.49) continue;
      if (n.includes("maxilla") && y < 1.495) continue;
      if (y < 1.495 || y > 1.555 || z < 0.09) continue;
      pushVert(acc, x, y, z);
    }
  }
  return new Float32Array(acc);
}

/** Extraocular muscle cone, dropping the packed longus-colli contamination on the left. */
export function extraocularConeVerts(muscles: MusclesData, side: "left" | "right"): Float32Array {
  const id = side === "left" ? "extraocular_l" : "extraocular_r";
  const mu = muscles.catalog.find((m) => m.id === id);
  if (!mu) return new Float32Array(0);
  const acc: number[] = [];
  for (let i = 0; i < mu.verts; i++) {
    const s = (mu.v0 + i) * 3;
    const y = muscles.positions[s + 1];
    if (y < CONE_Y_MIN) continue;
    pushVert(acc, muscles.positions[s], y, muscles.positions[s + 2]);
  }
  return new Float32Array(acc);
}

function orbicularisVerts(muscles: MusclesData, side: "left" | "right"): number[] {
  const id = side === "left" ? "orbicularis_oculi_l" : "orbicularis_oculi_r";
  const mu = muscles.catalog.find((m) => m.id === id);
  if (!mu) return [];
  const acc: number[] = [];
  for (let i = 0; i < mu.verts; i++) {
    const s = (mu.v0 + i) * 3;
    pushVert(acc, muscles.positions[s], muscles.positions[s + 1], muscles.positions[s + 2]);
  }
  return acc;
}

/** Approximate palpebral opening: empty cells in an XY bin of the lid ring. */
export function palpebralOpeningXY(muscles: MusclesData, side: "left" | "right"): { x: number; y: number } | null {
  const p = orbicularisVerts(muscles, side);
  if (p.length < 30) return null;
  const box = aabbOf(p);
  const nx = 24, ny = 20;
  const count = new Int32Array(nx * ny);
  const dx = box.max[0] - box.min[0] + 1e-9;
  const dy = box.max[1] - box.min[1] + 1e-9;
  for (let i = 0; i < p.length; i += 3) {
    const ix = Math.min(nx - 1, Math.max(0, Math.floor((p[i] - box.min[0]) / dx * nx)));
    const iy = Math.min(ny - 1, Math.max(0, Math.floor((p[i + 1] - box.min[1]) / dy * ny)));
    count[iy * nx + ix]++;
  }
  let sx = 0, sy = 0, sn = 0;
  for (let iy = 2; iy < ny - 2; iy++) {
    for (let ix = 2; ix < nx - 2; ix++) {
      if (count[iy * nx + ix] !== 0) continue;
      let neigh = 0;
      for (let ddy = -2; ddy <= 2; ddy++) {
        for (let ddx = -2; ddx <= 2; ddx++) {
          if (count[(iy + ddy) * nx + ix + ddx] > 0) neigh++;
        }
      }
      if (neigh >= 8) {
        sx += box.min[0] + (ix + 0.5) / nx * dx;
        sy += box.min[1] + (iy + 0.5) / ny * dy;
        sn++;
      }
    }
  }
  if (!sn) return { x: (box.min[0] + box.max[0]) / 2, y: (box.min[1] + box.max[1]) / 2 };
  return { x: sx / sn, y: sy / sn };
}

function skinFrontZ(skin: MakeHumanSkinData, x: number, y: number, radius = 0.012): number | null {
  let zmax = -Infinity;
  let n = 0;
  const r2 = radius * radius;
  const p = skin.positions;
  for (let i = 0; i < p.length; i += 3) {
    const dx = p[i] - x, dy = p[i + 1] - y;
    if (dx * dx + dy * dy > r2) continue;
    n++;
    if (p[i + 2] > zmax) zmax = p[i + 2];
  }
  return n ? zmax : null;
}

/** Most-anterior orbicularis (lid) vertex near the pupil XY. */
export function orbicularisFrontZ(muscles: MusclesData, x: number, y: number, side: "left" | "right", radius = 0.014): number | null {
  const p = orbicularisVerts(muscles, side);
  if (p.length < 9) return null;
  const r2 = radius * radius;
  let zmax = -Infinity;
  let n = 0;
  for (let i = 0; i < p.length; i += 3) {
    const dx = p[i] - x, dy = p[i + 1] - y;
    if (dx * dx + dy * dy > r2) continue;
    n++;
    if (p[i + 2] > zmax) zmax = p[i + 2];
  }
  return n ? zmax : null;
}

/** Anterior orbital rim (zygomatic / frontal margin / maxilla), not the deeper lacrimal peak. */
function orbitalRimZ(bones: SkeletonData, x: number, y: number, side: "left" | "right", radius = 0.012): number | null {
  let zmax = -Infinity;
  let n = 0;
  const r2 = radius * radius;
  for (const bone of bones.catalog) {
    const name = bone.english.toLowerCase();
    if (!RIM_BONE.test(name)) continue;
    if (name.includes("left ") && side === "right") continue;
    if (name.includes("right ") && side === "left") continue;
    for (let i = 0; i < bone.verts; i++) {
      const s = (bone.v0 + i) * 3;
      const bx = bones.positions[s], by = bones.positions[s + 1], bz = bones.positions[s + 2];
      const dx = bx - x, dy = by - y;
      if (dx * dx + dy * dy > r2) continue;
      n++;
      if (bz > zmax) zmax = bz;
    }
  }
  return n ? zmax : null;
}

function organPositions(organs: OrgansData, id: string): Float32Array {
  const o = organs.catalog.find((c) => c.id === id);
  if (!o) return new Float32Array(0);
  return organs.positions.subarray(o.v0 * 3, (o.v0 + o.verts) * 3);
}

/**
 * Midpoint of the anterior lacrimal (medial) and zygomatic (lateral)
 * orbital rims in the palpebral height band. This is the bony IPD
 * landmark; a cavity vertex-mean is pulled medially by the dense
 * medial wall and is not used for laterality.
 */
export function orbitRimMidX(bones: SkeletonData, side: "left" | "right"): number | null {
  const sign = side === "left" ? 1 : -1;
  const y0 = 1.510, y1 = 1.540;
  const lac: number[] = [];
  const zyg: number[] = [];
  for (const bone of bones.catalog) {
    const n = bone.english.toLowerCase();
    const isLac = n.includes("lacrimal");
    const isZyg = n.includes("zygomatic");
    if (!isLac && !isZyg) continue;
    if (n.includes("left ") && side === "right") continue;
    if (n.includes("right ") && side === "left") continue;
    for (let i = 0; i < bone.verts; i++) {
      const s = (bone.v0 + i) * 3;
      const x = bones.positions[s], y = bones.positions[s + 1], z = bones.positions[s + 2];
      if (y < y0 || y > y1) continue;
      if (isLac) lac.push(x, y, z);
      else zyg.push(x, y, z);
    }
  }
  if (zyg.length < 9 || lac.length < 9) return null;
  const anterior = (arr: number[], q: number) => {
    const zs: number[] = [];
    for (let i = 2; i < arr.length; i += 3) zs.push(arr[i]);
    zs.sort((a, b) => a - b);
    const cut = zs[Math.max(0, Math.floor(zs.length * q))];
    const out: number[] = [];
    for (let i = 0; i < arr.length; i += 3) if (arr[i + 2] >= cut) out.push(arr[i], arr[i + 1], arr[i + 2]);
    return out.length >= 9 ? out : arr;
  };
  const zAnt = anterior(zyg, 0.3);
  const lAnt = anterior(lac, 0.3);
  let lat = zAnt[0], med = lAnt[0];
  for (let i = 0; i < zAnt.length; i += 3) if (zAnt[i] * sign > lat * sign) lat = zAnt[i];
  for (let i = 0; i < lAnt.length; i += 3) if (lAnt[i] * sign < med * sign) med = lAnt[i];
  return 0.5 * (lat + med);
}

export function computeEyeSeats(
  organs: OrgansData,
  bones: SkeletonData,
  opts: EyeSeatOpts = {},
): { seats: EyeSeat[]; ipdMm: number } {
  const seats: EyeSeat[] = [];
  for (const id of ["eye_l", "eye_r"] as const) {
    const organ = organs.catalog.find((c) => c.id === id);
    if (!organ) continue;
    const side = sideOf(id);
    const cavity = orbitCavityVerts(bones, side);
    if (cavity.length < 30) throw new Error(`orbit cavity too small for ${id}`);
    const cavityC = mean([...cavity]);
    // Laterality: midpoint of the anterior lacrimal and zygomatic rims
    // (official unclamped IPD ~60.7 mm). Height: verts in the palpebral
    // band, so the orbital floor does not pull the globe down.
    const band: number[] = [];
    for (let i = 0; i < cavity.length; i += 3) {
      const y = cavity[i + 1];
      if (y >= 1.515 && y <= 1.545) band.push(cavity[i], y, cavity[i + 2]);
    }
    const bandC = band.length >= 30 ? mean(band) : cavityC;
    const rimX = orbitRimMidX(bones, side);
    const tx = rimX ?? cavityC[0];
    const ty = bandC[1];
    const rimZ = orbitalRimZ(bones, tx, ty, side);
    const skinZ = opts.skin ? skinFrontZ(opts.skin, tx, ty) : null;
    const lidZ = opts.muscles ? orbicularisFrontZ(opts.muscles, tx, ty, side) : null;
    // Cornea stays behind the most-anterior of the bony rim, the MH lids
    // and the packed (followed) orbicularis. 1.5 mm is numerical clearance.
    const candidates = [rimZ, skinZ, lidZ].filter((z): z is number => z != null);
    if (!candidates.length) throw new Error(`no rim/skin/lid front for ${id}`);
    const corneaZ = Math.min(...candidates) - EYE_CORNEA_CLEARANCE_MM / 1000;
    const antRadius = organ.bbox.max[2] - organ.centroid[2];
    const tz = corneaZ - antRadius;
    const packed: Vec3 = [organ.centroid[0], organ.centroid[1], organ.centroid[2]];
    const target: Vec3 = [tx, ty, tz];
    seats.push({
      id,
      translation: [target[0] - packed[0], target[1] - packed[1], target[2] - packed[2]],
      packedCentroid: packed,
      targetCentroid: target,
      ipdMm: 0,
      ansurIpdMm: ANSUR_IPD_MM,
      corneaClearanceMm: EYE_CORNEA_CLEARANCE_MM,
    });
  }
  if (seats.length === 2) {
    const a = seats[0].targetCentroid, b = seats[1].targetCentroid;
    const ipd = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) * 1000;
    for (const s of seats) s.ipdMm = ipd;
  }
  return { seats, ipdMm: seats[0]?.ipdMm ?? 0 };
}

/** Translate one organ's vertices in a positions buffer (rigid, in place). */
export function applyEyeTranslation(
  positions: Float32Array,
  organ: OrganCatalogEntry,
  translation: Vec3,
): void {
  for (let i = 0; i < organ.verts; i++) {
    const s = (organ.v0 + i) * 3;
    positions[s] += translation[0];
    positions[s + 1] += translation[1];
    positions[s + 2] += translation[2];
  }
}

export function seatedEyeCentroid(organ: OrganCatalogEntry, translation: Vec3): Vec3 {
  return [
    organ.centroid[0] + translation[0],
    organ.centroid[1] + translation[1],
    organ.centroid[2] + translation[2],
  ];
}
