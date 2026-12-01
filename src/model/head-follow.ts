/**
 * Display-time follow of official-density MUS2 (and of laryngeal cartilage
 * / the cervical esophagus) onto the regional head AP seat.
 *
 * Official MUS2 is not rebuilt. A previous nearest-centroid, per-FJ
 * translation sheared official face sheets into horizontal terraces
 * (shot 155) and left a gap at the occiput–neck junction (shot 157):
 * neighbouring verts snapped to bones whose leftover AP clamps differed
 * by 16 mm (frontal vs parietal), and crossing muscles jumped from the
 * full skull translation to an unmoved thorax.
 *
 * This pass is shape-preserving:
 *  - Z is a continuous fade along the cervical spine (C1 = full skull
 *    seat, C7/T1 = 0), not a nearest-bone assignment.
 *  - Lateral uncrush (the zygomatic/maxilla centroids that recovered
 *    IPD after the face-only radial clamp was removed) is interpolated
 *    with a large-σ IDW, then tapered by the same cervical weight.
 *  - A muscle whose displacement field is nearly uniform is moved as a
 *    single rigid translation so edge lengths are unchanged.
 *  - Otherwise the low-frequency field is applied directly.
 */
import type { MusclesData, MuscleCatalogEntry } from "./bp3d-muscles.ts";
import type { SkeletonData, SkeletonMeta } from "./bp3d-bones.ts";
import type { OrgansData } from "./hra-organs.ts";
import type { MakeHumanSkinData } from "./mh-skin.ts";
import { INTRINSIC_LARYNX_SEAT } from "./larynx-intrinsic-seat.ts";
import { skinFrontBehind, skinRayIndex } from "./spine-seat.ts";

export const HEAD_FOLLOW_URL = "/bones/head-follow.json";

export type HeadFollowBone = {
  fj: string;
  english: string;
  joint: string;
  old_c: [number, number, number];
  new_c: [number, number, number];
  scale: [number, number, number];
  changed: boolean;
  delta_mm?: [number, number, number];
};

export type CervicalStation = {
  name: string;
  y: number;
  /** Arc length from C7/T1 toward the atlas, metres. */
  s: number;
  /** Posterior translation applied to this vertebra, metres (typically ≤ 0). */
  dz: number;
};

export type HeadFollow = {
  bones: HeadFollowBone[];
  head_ap_seat_dz_m: number | null;
  n_changed?: number;
  cervical?: {
    y_atlas: number;
    y_c7: number;
    seat_dz_m: number;
    stations: CervicalStation[];
  };
};

/** Skip verts well below T1; they get a zero cervical weight anyway. */
const Y_MIN = 1.22;

/** IDW length scale for the residual-Z field, metres. */
const UNCRUSH_SIGMA_M = 0.055;

/**
 * Half-breadth of the packed palpebral opening (~35.6 mm IPD / 2).
 * Lateral uncrush fades from 0 at the midline to the measured zygomatic
 * centroid dx at this station so the lids recover the bony / ANSUR IPD
 * (~59–62 mm) without a contralateral IDW cancellation or a midline split.
 */
const PACKED_PALPEBRAL_HALF_M = 0.016;

/** If every vertex displacement is within this of the mean, use a rigid translation. */
const RIGID_UNIFORM_M = 0.0015;

function maybeFollows(mu: MuscleCatalogEntry): boolean {
  const j = mu.joint ?? "";
  if (j === "head" || j === "neck") return true;
  const id = (mu.id ?? "").toLowerCase();
  return (
    id.includes("trapezius") ||
    id.includes("splenius") ||
    id.includes("levator_scapulae") ||
    id.includes("rhomboid") ||
    id.includes("semispinalis") ||
    id.includes("longissimus_capitis") ||
    id.includes("longissimus_cervicis") ||
    id.includes("longus_capitis") ||
    id.includes("longus_colli") ||
    id.includes("sternocleidomastoid") ||
    id.includes("iliocostalis_cervicis") ||
    id.includes("platysma")
  );
}

function boneName(b: HeadFollowBone): string {
  return (b.english ?? "").toLowerCase();
}

function findBone(bones: HeadFollowBone[], pred: (n: string) => boolean): HeadFollowBone | undefined {
  return bones.find((b) => pred(boneName(b)));
}

/** Build C7→C1 stations from the post-seat bone centroids (and the recorded seat dz). */
export function cervicalStationsFromFollow(follow: HeadFollow): {
  yAtlas: number;
  yC7: number;
  seatDz: number;
  stations: CervicalStation[];
} {
  if (follow.cervical?.stations?.length) {
    return {
      yAtlas: follow.cervical.y_atlas,
      yC7: follow.cervical.y_c7,
      seatDz: follow.cervical.seat_dz_m,
      stations: follow.cervical.stations,
    };
  }
  const bones = follow.bones;
  const seatDz = follow.head_ap_seat_dz_m ?? 0;
  const order: { key: string; pred: (n: string) => boolean }[] = [
    { key: "seventh cervical vertebra", pred: (n) => n.includes("seventh cervical") },
    { key: "sixth cervical vertebra", pred: (n) => n.includes("sixth cervical") },
    { key: "fifth cervical vertebra", pred: (n) => n.includes("fifth cervical") },
    { key: "fourth cervical vertebra", pred: (n) => n.includes("fourth cervical") },
    { key: "third cervical vertebra", pred: (n) => n.includes("third cervical") },
    { key: "axis", pred: (n) => n.trim() === "axis" || n.startsWith("axis") },
    { key: "atlas", pred: (n) => n.includes("atlas") },
  ];
  const pts: { name: string; c: [number, number, number] }[] = [];
  for (const o of order) {
    const b = findBone(bones, o.pred);
    if (!b) continue;
    // Prefer the post-seat centroid; fall back to the pre-seat one.
    pts.push({ name: o.key, c: b.new_c ?? b.old_c });
  }
  let s = 0;
  const stations: CervicalStation[] = [];
  const yC7 = pts[0]?.c[1] ?? 1.382;
  const yAtlas = pts[pts.length - 1]?.c[1] ?? 1.472;
  const span = Math.max(yAtlas - yC7, 1e-4);
  for (let i = 0; i < pts.length; i++) {
    if (i > 0) {
      const a = pts[i - 1].c, b = pts[i].c;
      s += Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    }
    const t = (pts[i].c[1] - yC7) / span;
    const dz = seatDz * Math.min(1, Math.max(0, t));
    stations.push({ name: pts[i].name, y: pts[i].c[1], s, dz });
  }
  if (!stations.length) {
    stations.push({ name: "c7", y: yC7, s: 0, dz: 0 });
    stations.push({ name: "atlas", y: yAtlas, s: Math.max(yAtlas - yC7, 1e-4), dz: seatDz });
  }
  return { yAtlas, yC7, seatDz, stations };
}

/**
 * Posterior translation at a world point, from arc length along the
 * cervical polyline (0 at C7/T1, full skull seat at and above the atlas).
 */
export function cervicalDzAt(y: number, x: number, z: number, ctx: ReturnType<typeof cervicalStationsFromFollow>): number {
  const { stations, seatDz, yAtlas, yC7 } = ctx;
  if (y >= yAtlas - 1e-6) return seatDz;
  if (y <= yC7 + 1e-6) return 0;
  if (stations.length < 2) {
    const t = (y - yC7) / Math.max(yAtlas - yC7, 1e-4);
    return seatDz * Math.min(1, Math.max(0, t));
  }
  // Project (x,y,z) onto the polyline in Y (the column is nearly vertical);
  // interpolate dz by arc length between the bracketing vertebrae.
  for (let i = 1; i < stations.length; i++) {
    const a = stations[i - 1], b = stations[i];
    if (y <= b.y || i === stations.length - 1) {
      const denom = Math.max(b.y - a.y, 1e-6);
      const t = Math.min(1, Math.max(0, (y - a.y) / denom));
      return a.dz + t * (b.dz - a.dz);
    }
  }
  return 0;
}

export function cervicalWeight(y: number, ctx: ReturnType<typeof cervicalStationsFromFollow>): number {
  const dz = cervicalDzAt(y, 0, 0, ctx);
  if (!ctx.seatDz) return y >= ctx.yAtlas ? 1 : y <= ctx.yC7 ? 0 : (y - ctx.yC7) / Math.max(ctx.yAtlas - ctx.yC7, 1e-4);
  return Math.min(1, Math.max(0, dz / ctx.seatDz));
}

type UncrushCtrl = { c: [number, number, number]; dx: number; dy: number; rz: number };

function uncrushControls(
  bones: HeadFollowBone[],
  ctx: ReturnType<typeof cervicalStationsFromFollow>,
): UncrushCtrl[] {
  const out: UncrushCtrl[] = [];
  for (const b of bones) {
    const dx = b.new_c[0] - b.old_c[0];
    const dy = b.new_c[1] - b.old_c[1];
    const rawZ = b.new_c[2] - b.old_c[2];
    // Residual vs the cervical-fade model: face bones that were packed
    // after the old radial crush need a smaller posterior move than the
    // vault (frontalis is already ~32 mm back in MUS2). A nearest-bone
    // snap of that residual was the 155 terrace; a large-σ IDW is not.
    const modelZ = cervicalDzAt(b.old_c[1], b.old_c[0], b.old_c[2], ctx);
    const rz = rawZ - modelZ;
    // Independent grid-decimation makes cervical centroids jitter by a
    // few millimetres; those must not enter the muscle field. Only the
    // skull / jaw / hyoid residuals (uncrush and packed-face AP) are used.
    const j = (b.joint ?? "").toLowerCase();
    const n = (b.english ?? "").toLowerCase();
    const headish = j === "head" || n.includes("hyoid") || n.includes("mandible");
    if (!headish) continue;
    if (Math.hypot(dx, dy, rz) < 0.0005) continue;
    out.push({ c: b.old_c, dx, dy, rz });
  }
  return out;
}

function idwUncrush(x: number, y: number, z: number, ctrls: UncrushCtrl[]): [number, number, number] {
  if (!ctrls.length) return [0, 0, 0];
  const s2 = UNCRUSH_SIGMA_M * UNCRUSH_SIGMA_M;
  let wx = 0, wy = 0, wz = 0, wsumX = 0, wsumZ = 0;
  for (const c of ctrls) {
    const d2 = (x - c.c[0]) ** 2 + (y - c.c[1]) ** 2 + (z - c.c[2]) ** 2;
    const w = Math.exp(-d2 / (2 * s2));
    // Contralateral zygomatic/maxilla deltas would cancel a same-side
    // uncrush (left +13 mm vs right −13 mm). Keep X laterality ipsilateral
    // once the query is off the midline; AP residual stays bilateral.
    const ipsilateral = Math.abs(x) < 0.008 || c.c[0] * x >= -1e-8 || Math.abs(c.dx) < 0.002;
    if (ipsilateral) {
      wx += w * c.dx;
      wy += w * c.dy;
      wsumX += w;
    }
    wz += w * c.rz;
    wsumZ += w;
  }
  return [
    wsumX > 1e-18 ? wx / wsumX : 0,
    wsumX > 1e-18 ? wy / wsumX : 0,
    wsumZ > 1e-18 ? wz / wsumZ : 0,
  ];
}


/** Ipsilateral AP-face uncrush: measured zygomatic centroid dx, faded from the midline. */
export function lateralUncrushDx(x: number, follow: HeadFollow): number {
  let left = 0, right = 0, nL = 0, nR = 0;
  for (const b of follow.bones) {
    const n = (b.english ?? "").toLowerCase();
    if (!n.includes("zygomatic")) continue;
    const dx = b.new_c[0] - b.old_c[0];
    if (n.includes("left")) { left += dx; nL++; }
    else if (n.includes("right")) { right += dx; nR++; }
  }
  const zdx = nL && nR ? 0.5 * (left / nL - right / nR) : nL ? left / nL : nR ? -(right / nR) : 0;
  if (Math.abs(zdx) < 1e-6 || Math.abs(x) < 1e-8) return 0;
  return Math.sign(x) * zdx * Math.min(1, Math.abs(x) / PACKED_PALPEBRAL_HALF_M);
}

export type Displacement = { dx: number; dy: number; dz: number };

export function displacementAt(
  x: number,
  y: number,
  z: number,
  follow: HeadFollow,
  ctx?: ReturnType<typeof cervicalStationsFromFollow>,
  ctrls?: UncrushCtrl[],
): Displacement {
  const c = ctx ?? cervicalStationsFromFollow(follow);
  const u = ctrls ?? uncrushControls(follow.bones, c);
  const w = cervicalWeight(y, c);
  const [, uy, uz] = w > 1e-6 ? idwUncrush(x, y, z, u) : [0, 0, 0];
  const ux = w > 1e-6 ? lateralUncrushDx(x, follow) : 0;
  return { dx: ux * w, dy: uy * w, dz: cervicalDzAt(y, x, z, c) + uz * w };
}

function applyRigidOrField(
  positions: Float32Array,
  v0: number,
  verts: number,
  follow: HeadFollow,
  ctx: ReturnType<typeof cervicalStationsFromFollow>,
  ctrls: UncrushCtrl[],
  yMin = Y_MIN,
): number {
  const dx = new Float32Array(verts);
  const dy = new Float32Array(verts);
  const dz = new Float32Array(verts);
  let nField = 0;
  let mx = 0, my = 0, mz = 0;
  for (let i = 0; i < verts; i++) {
    const s = (v0 + i) * 3;
    const y = positions[s + 1];
    if (y < yMin) continue;
    const d = displacementAt(positions[s], y, positions[s + 2], follow, ctx, ctrls);
    dx[i] = d.dx;
    dy[i] = d.dy;
    dz[i] = d.dz;
    mx += d.dx;
    my += d.dy;
    mz += d.dz;
    nField++;
  }
  if (!nField) return 0;
  mx /= nField;
  my /= nField;
  mz /= nField;
  let uniform = true;
  for (let i = 0; i < verts; i++) {
    const s = (v0 + i) * 3;
    if (positions[s + 1] < yMin) continue;
    if (Math.hypot(dx[i]! - mx, dy[i]! - my, dz[i]! - mz) > RIGID_UNIFORM_M) {
      uniform = false;
      break;
    }
  }
  let moved = 0;
  for (let i = 0; i < verts; i++) {
    const s = (v0 + i) * 3;
    if (positions[s + 1] < yMin) continue;
    if (uniform) {
      positions[s] += mx;
      positions[s + 1] += my;
      positions[s + 2] += mz;
    } else {
      positions[s] += dx[i]!;
      positions[s + 1] += dy[i]!;
      positions[s + 2] += dz[i]!;
    }
    moved++;
  }
  return moved;
}

/** Apply the follow in place to a positions buffer (muscle catalog). */
export function applyHeadFollowPositions(
  positions: Float32Array,
  catalog: MuscleCatalogEntry[],
  follow: HeadFollow,
): number {
  if (!follow.bones.length && follow.head_ap_seat_dz_m == null) return 0;
  const ctx = cervicalStationsFromFollow(follow);
  const ctrls = uncrushControls(follow.bones, ctx);
  let moved = 0;
  for (const mu of catalog) {
    if (!maybeFollows(mu)) continue;
    moved += applyRigidOrField(positions, mu.v0, mu.verts, follow, ctx, ctrls);
  }
  return moved;
}

/** Apply the cervical blend (and lateral uncrush) to an arbitrary packed organ / cartilage mesh. */
export function applyCervicalBlendToOrgan(
  positions: Float32Array,
  organ: { v0: number; verts: number },
  follow: HeadFollow,
  opts: { rigid?: boolean; yMin?: number } = {},
): number {
  const ctx = cervicalStationsFromFollow(follow);
  const ctrls = uncrushControls(follow.bones, ctx);
  if (opts.rigid) {
    // One translation at the vertex-mean, so official cartilage topology is untouched.
    let cx = 0, cy = 0, cz = 0;
    for (let i = 0; i < organ.verts; i++) {
      const s = (organ.v0 + i) * 3;
      cx += positions[s];
      cy += positions[s + 1];
      cz += positions[s + 2];
    }
    const n = Math.max(1, organ.verts);
    const d = displacementAt(cx / n, cy / n, cz / n, follow, ctx, ctrls);
    for (let i = 0; i < organ.verts; i++) {
      const s = (organ.v0 + i) * 3;
      positions[s] += d.dx;
      positions[s + 1] += d.dy;
      positions[s + 2] += d.dz;
    }
    return organ.verts;
  }
  return applyRigidOrField(positions, organ.v0, organ.verts, follow, ctx, ctrls, opts.yMin);
}

/** Clone muscle positions and apply the follow (cached packs stay untouched). */
export function followHeadMuscles(data: MusclesData, follow: HeadFollow): MusclesData {
  const positions = data.positions.slice();
  applyHeadFollowPositions(positions, data.catalog, follow);
  return { ...data, positions };
}

export function followCervicalOrgans(
  data: OrgansData,
  follow: HeadFollow,
  pred: (id: string) => boolean,
  opts: { rigid?: boolean } = {},
): OrgansData {
  const positions = data.positions.slice();
  for (const organ of data.catalog) {
    if (!pred(organ.id)) continue;
    applyCervicalBlendToOrgan(positions, organ, follow, opts);
  }
  return { ...data, positions };
}

/**
 * Rigid seat of the packed laryngeal cartilages: keep official relative
 * topology, place the group at C4–C6 level, anterior to those vertebral
 * bodies, and inside the neck skin. Clearances are numerical (2 mm), not
 * a published cartilage-to-skin or cartilage-to-vertebra depth.
 */
export const LARYNX_CLEARANCE_M = 0.002;

export type LarynxSeat = {
  translation: [number, number, number];
  c4c6Y0: number;
  c4c6Y1: number;
  c4c6Zmax: number;
  skinFrontZ: number | null;
};


function organBBox(positions: Float32Array, organs: { v0: number; verts: number }[]): {
  min: [number, number, number];
  max: [number, number, number];
} {
  let minx = Infinity, miny = Infinity, minz = Infinity;
  let maxx = -Infinity, maxy = -Infinity, maxz = -Infinity;
  for (const organ of organs) {
    for (let i = 0; i < organ.verts; i++) {
      const s = (organ.v0 + i) * 3;
      const x = positions[s], y = positions[s + 1], z = positions[s + 2];
      if (x < minx) minx = x; if (y < miny) miny = y; if (z < minz) minz = z;
      if (x > maxx) maxx = x; if (y > maxy) maxy = y; if (z > maxz) maxz = z;
    }
  }
  return { min: [minx, miny, minz], max: [maxx, maxy, maxz] };
}

function cervicalBodyStats(bones: SkeletonData): { y0: number; y1: number; zmax: number; midY: number } | null {
  let y0 = Infinity, y1 = -Infinity, zmax = -Infinity, n = 0, sy = 0;
  for (const b of bones.catalog) {
    const nme = b.english.toLowerCase();
    if (!nme.includes("fourth cervical") && !nme.includes("fifth cervical") && !nme.includes("sixth cervical")) {
      continue;
    }
    for (let i = 0; i < b.verts; i++) {
      const s = (b.v0 + i) * 3;
      const y = bones.positions[s + 1], z = bones.positions[s + 2];
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      if (z > zmax) zmax = z;
      sy += y;
      n++;
    }
  }
  if (!n) return null;
  return { y0, y1, zmax, midY: sy / n };
}

function neckSkinFrontZ(skin: MakeHumanSkinData | undefined, y: number, half = 0.012): number | null {
  if (!skin) return null;
  let zmax = -Infinity, n = 0;
  const p = skin.positions;
  for (let i = 0; i < p.length; i += 3) {
    if (Math.abs(p[i]) > half) continue;
    if (Math.abs(p[i + 1] - y) > 0.012) continue;
    n++;
    if (p[i + 2] > zmax) zmax = p[i + 2];
  }
  return n ? zmax : null;
}

/** Anterior surface of the strap muscles that wrap the larynx
 *  (sternohyoid, sternothyroid, thyrohyoid). Omohyoid is more
 *  lateral and is not used as an anterior cap. */
const LARYNX_STRAP_RE = /^(sternohyoid|sternothyroid|thyrohyoid)_/;

export function infrahyoidFrontZ(muscles: MusclesData, midY: number, bandM = 0.025): number | null {
  let zmax = -Infinity, n = 0;
  for (const mu of muscles.catalog) {
    if (!LARYNX_STRAP_RE.test(mu.id)) continue;
    for (let i = 0; i < mu.verts; i++) {
      const s = (mu.v0 + i) * 3;
      if (Math.abs(muscles.positions[s + 1]! - midY) > bandM) continue;
      const z = muscles.positions[s + 2]!;
      if (z > zmax) zmax = z;
      n += 1;
    }
  }
  return n ? zmax : null;
}

export function computeLarynxSeat(
  cartilage: OrgansData,
  bones: SkeletonData,
  follow?: HeadFollow | null,
  skin?: MakeHumanSkinData,
  muscles?: MusclesData,
): LarynxSeat {

  const ids = new Set(["thyroid_cartilage", "cricoid_cartilage", "arytenoid_cartilage", "epiglottis"]);
  const organs = cartilage.catalog.filter((c) => ids.has(c.id));
  const pos = cartilage.positions.slice();
  // Start from the cervical blend at the group centroid so the larynx
  // rides with C4–C6 rather than staying in the pre-seat frame.
  if (follow) {
    const ctx = cervicalStationsFromFollow(follow);
    const box0 = organBBox(pos, organs);
    const mid: [number, number, number] = [
      (box0.min[0] + box0.max[0]) / 2,
      (box0.min[1] + box0.max[1]) / 2,
      (box0.min[2] + box0.max[2]) / 2,
    ];
    const d = displacementAt(mid[0], mid[1], mid[2], follow, ctx, []);
    for (const organ of organs) {
      for (let i = 0; i < organ.verts; i++) {
        const s = (organ.v0 + i) * 3;
        pos[s] += d.dx;
        pos[s + 1] += d.dy;
        pos[s + 2] += d.dz;
      }
    }
  }
  const box = organBBox(pos, organs);
  const midY = (box.min[1] + box.max[1]) / 2;
  const body = cervicalBodyStats(bones);
  let dy = 0, dz = 0;
  let c4c6Y0 = midY, c4c6Y1 = midY, c4c6Zmax = box.min[2] - 0.004;
  if (body) {
    c4c6Y0 = body.y0;
    c4c6Y1 = body.y1;
    c4c6Zmax = body.zmax;
    // Only shift Y if the group has left the C4–C6 band.
    if (box.max[1] < body.y0 || box.min[1] > body.y1) {
      dy = body.midY - midY;
    }
    const zmin = box.min[2] + dy;
    const need = body.zmax + LARYNX_CLEARANCE_M;
    if (zmin < need) dz += need - zmin;
  }
  const skinZ = neckSkinFrontZ(skin, midY + dy);
  const applyFrontCap = (cap: number | null) => {
    if (cap == null) return;
    const zmax = box.max[2] + dy + dz;
    if (zmax > cap) dz -= zmax - cap;
    if (body) {
      const zmin = box.min[2] + dy + dz;
      const floor = body.zmax + 0.0005;
      if (zmin < floor) dz += floor - zmin;
    }
  };
  // Skin first, then the strap-muscle anterior surface, so the larynx
  // stays wrapped by the infrahyoids instead of hanging in front of
  // them (shot 161). Prefer staying anterior to C4–C6 if the caps fight.
  applyFrontCap(skinZ != null ? skinZ - LARYNX_CLEARANCE_M : null);
  const blended = follow
    ? (() => {
        const ctx = cervicalStationsFromFollow(follow);
        const box0 = organBBox(cartilage.positions, organs);
        const mid: [number, number, number] = [
          (box0.min[0] + box0.max[0]) / 2,
          (box0.min[1] + box0.max[1]) / 2,
          (box0.min[2] + box0.max[2]) / 2,
        ];
        return displacementAt(mid[0], mid[1], mid[2], follow, ctx, []);
      })()
    : { dx: 0, dy: 0, dz: 0 };
  return {
    translation: [blended.dx, blended.dy + dy, blended.dz + dz],
    c4c6Y0,
    c4c6Y1,
    c4c6Zmax,
    skinFrontZ: skinZ,
  };
}

export function followLaryngealCartilage(
  data: OrgansData,
  bones: SkeletonData,
  follow?: HeadFollow | null,
  skin?: MakeHumanSkinData,
  muscles?: MusclesData,
): OrgansData {
  const ids = new Set(["thyroid_cartilage", "cricoid_cartilage", "arytenoid_cartilage", "epiglottis"]);
  const seat = computeLarynxSeat(data, bones, follow, skin, muscles);
  const positions = data.positions.slice();
  for (const organ of data.catalog) {
    if (!ids.has(organ.id)) continue;
    for (let i = 0; i < organ.verts; i++) {
      const s = (organ.v0 + i) * 3;
      positions[s] += seat.translation[0];
      positions[s + 1] += seat.translation[1];
      positions[s + 2] += seat.translation[2];
    }
  }
  return { ...data, positions };
}

/**
 * Official packed strap muscles sit a few millimetres in front of the
 * thyroid cartilage and wrap it. Cervical follow moves the infrahyoids
 * back with the neck while the larynx is then pushed forward to stay
 * anterior to C4–C6, leaving a gap (shot 161). Restore the official
 * relative AP by a single rigid Z translation of the strap muscles
 * (sternohyoid, sternothyroid, thyrohyoid). Official mesh shape is
 * unchanged. The translation is clamped to stay inside the neck skin.
 */
const STRAP_ID_RE = /^(sternohyoid|sternothyroid|thyrohyoid)_/;

function organZmaxAt(data: OrgansData, ids: Set<string>, midY: number, bandM = 0.04): number | null {
  let zmax = -Infinity, n = 0, y0 = Infinity, y1 = -Infinity;
  for (const o of data.catalog) {
    if (!ids.has(o.id)) continue;
    for (let i = 0; i < o.verts; i++) {
      const s = (o.v0 + i) * 3;
      const y = data.positions[s + 1]!, z = data.positions[s + 2]!;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      if (Math.abs(y - midY) > bandM) continue;
      if (z > zmax) zmax = z;
      n++;
    }
  }
  if (n) return zmax;
  // Fall back to the whole organ if the band was empty.
  return y1 > y0 ? zmax : null;
}

function strapZmaxAt(data: MusclesData, midY: number, bandM = 0.04): number | null {
  let zmax = -Infinity, n = 0;
  for (const mu of data.catalog) {
    if (!STRAP_ID_RE.test(mu.id)) continue;
    for (let i = 0; i < mu.verts; i++) {
      const s = (mu.v0 + i) * 3;
      if (Math.abs(data.positions[s + 1]! - midY) > bandM) continue;
      const z = data.positions[s + 2]!;
      if (z > zmax) zmax = z;
      n++;
    }
  }
  return n ? zmax : null;
}

function larynxMidY(data: OrgansData, ids: Set<string>): number | null {
  let y0 = Infinity, y1 = -Infinity, n = 0;
  for (const o of data.catalog) {
    if (!ids.has(o.id)) continue;
    for (let i = 0; i < o.verts; i++) {
      const y = data.positions[(o.v0 + i) * 3 + 1]!;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      n++;
    }
  }
  return n ? (y0 + y1) / 2 : null;
}

/** Intrinsic muscles of the larynx (FMA46570 group: FMA46577-46593 crico-
 *  and thyro-arytenoids, vocalis, arytenoids; FMA46604-46605 aryepiglottic;
 *  FMA46611-46614 cricothyroid parts). They sit on and inside the thyroid /
 *  cricoid / arytenoid cartilages and are carried with them. */
export const INTRINSIC_LARYNX_RE = /^(thyro_arytenoid|vocalis|lateral_crico_arytenoid|posterior_crico_arytenoid|oblique_arytenoid|transverse_arytenoid|aryepiglotticus|oblique_part_of_cricothyroid|straight_part_of_cricothyroid)(_|$)/;

/** Translation that carried a cartilage from the packed to the seated pack
 *  (followLaryngealCartilage + capLarynxInsideSkin are pure translations). */
export function cartilageTranslation(seated: OrgansData, packed: OrgansData, id: string): [number, number, number] | null {
  const a = seated.catalog.find((o) => o.id === id), b = packed.catalog.find((o) => o.id === id);
  if (!a || !b || !a.verts || a.verts !== b.verts) return null;
  let dx = 0, dy = 0, dz = 0;
  for (let i = 0; i < a.verts; i++) {
    const s = (a.v0 + i) * 3, t = (b.v0 + i) * 3;
    dx += seated.positions[s] - packed.positions[t];
    dy += seated.positions[s + 1] - packed.positions[t + 1];
    dz += seated.positions[s + 2] - packed.positions[t + 2];
  }
  return [dx / a.verts, dy / a.verts, dz / a.verts];
}

/** Intrinsic laryngeal muscles = packed mesh + the thyroid cartilage's
 *  packed → seated translation (the four cartilages move as one group). */
export function carryIntrinsicLarynx(
  muscles: MusclesData,
  seatedCartilage: OrgansData,
  packedMuscles: MusclesData,
  packedCartilage: OrgansData,
): MusclesData {
  const T = cartilageTranslation(seatedCartilage, packedCartilage, "thyroid_cartilage");
  if (!T) return muscles;
  const positions = muscles.positions.slice();
  for (const mu of muscles.catalog) {
    if (!INTRINSIC_LARYNX_RE.test(mu.id)) continue;
    const pk = packedMuscles.catalog.find((m) => m.id === mu.id);
    if (!pk || pk.verts !== mu.verts) continue;
    // Official BodyParts3D relation to the thyroid (the packs Kabsch-seated
    // each small mesh on its own; larynx-intrinsic-seat.ts restores it).
    const fit = INTRINSIC_LARYNX_SEAT[mu.id];
    const R = fit?.R ?? [[1, 0, 0], [0, 1, 0], [0, 0, 1]], t0 = fit?.t ?? [0, 0, 0];
    const P = packedMuscles.positions;
    for (let i = 0; i < mu.verts; i++) {
      const s = (mu.v0 + i) * 3, t = (pk.v0 + i) * 3;
      const x = P[t], y = P[t + 1], z = P[t + 2];
      positions[s] = R[0][0] * x + R[0][1] * y + R[0][2] * z + t0[0] + T[0];
      positions[s + 1] = R[1][0] * x + R[1][1] * y + R[1][2] * z + t0[1] + T[1];
      positions[s + 2] = R[2][0] * x + R[2][1] * y + R[2][2] * z + t0[2] + T[2];
    }
  }
  return { ...muscles, positions };
}

/**
 * Infrahyoid straps keep their official mediolateral place on the larynx:
 * x = packed x + the thyroid's packed → seated x shift. The head-follow
 * lateral uncrush (lateralUncrushDx) widened them by 1.6-4 mm at the
 * thyroid cartilage while the cartilages, carried as pure translations,
 * stayed put, so more thyroid lamina showed between the straps. The
 * sternohyoids' medial borders meet at the cervical linea alba and the
 * thyrohyoid covers the lamina beside them (Sapin, Anatomy text); the
 * pack gives 0.1 / 5.1 / 10.2 mm (sternohyoid / thyrohyoid / sternothyroid
 * medial edge from the thyroid midline at mid-cartilage).
 */
export function holdStrapsOnLarynxX(
  muscles: MusclesData,
  seatedCartilage: OrgansData,
  packedMuscles: MusclesData,
  packedCartilage: OrgansData,
): MusclesData {
  const T = cartilageTranslation(seatedCartilage, packedCartilage, "thyroid_cartilage");
  if (!T) return muscles;
  const positions = muscles.positions.slice();
  for (const mu of muscles.catalog) {
    if (!STRAP_ID_RE.test(mu.id)) continue;
    const pk = packedMuscles.catalog.find((m) => m.id === mu.id);
    if (!pk || pk.verts !== mu.verts) continue;
    for (let i = 0; i < mu.verts; i++) positions[(mu.v0 + i) * 3] = packedMuscles.positions[(pk.v0 + i) * 3] + T[0];
  }
  return { ...muscles, positions };
}

export function wrapLarynxWithInfrahyoids(
  musclesIn: MusclesData,
  seatedCartilage: OrgansData,
  packedMuscles: MusclesData,
  packedCartilage: OrgansData,
  skin?: MakeHumanSkinData,
): MusclesData {
  const muscles = holdStrapsOnLarynxX(
    carryIntrinsicLarynx(musclesIn, seatedCartilage, packedMuscles, packedCartilage),
    seatedCartilage, packedMuscles, packedCartilage,
  );
  const ids = new Set(["thyroid_cartilage", "cricoid_cartilage", "arytenoid_cartilage", "epiglottis"]);
  const packedMid = larynxMidY(packedCartilage, ids);
  const seatedMid = larynxMidY(seatedCartilage, ids);
  if (packedMid == null || seatedMid == null) return muscles;
  const packedLarynx = organZmaxAt(packedCartilage, ids, packedMid);
  const seatedLarynx = organZmaxAt(seatedCartilage, ids, seatedMid);
  const packedStrap = strapZmaxAt(packedMuscles, packedMid);
  const seatedStrap = strapZmaxAt(muscles, seatedMid);
  if (packedLarynx == null || seatedLarynx == null || packedStrap == null || seatedStrap == null) return muscles;
  const officialLead = packedStrap - packedLarynx;
  let dz = seatedLarynx + officialLead - seatedStrap;
  if (Math.abs(dz) < 0.001) return muscles;
  if (skin) {
    const skinZ = neckSkinFrontZ(skin, seatedMid);
    if (skinZ != null) {
      const cap = skinZ - LARYNX_CLEARANCE_M;
      if (seatedStrap + dz > cap) dz = cap - seatedStrap;
    }
  }
  if (Math.abs(dz) < 0.001) return skin ? holdStrapsUnderThroatSkin(muscles, skin) : muscles;
  const positions = muscles.positions.slice();
  for (const mu of muscles.catalog) {
    if (!STRAP_ID_RE.test(mu.id)) continue;
    for (let i = 0; i < mu.verts; i++) {
      positions[(mu.v0 + i) * 3 + 2] += dz;
    }
  }
  const out = { ...muscles, positions };
  return skin ? holdStrapsUnderThroatSkin(out, skin) : out;
}

/**
 * Straps behind the throat skin: a z-only shift per 2 mm height bin (the
 * worst protrusion in the bin + LARYNX_CLEARANCE_M, max-filtered over the
 * neighbours and [1 2 1] smoothed), so x (the medial edge beside the
 * laryngeal prominence) and the strap shape are kept.
 */
export function holdStrapsUnderThroatSkin(muscles: MusclesData, skin: MakeHumanSkinData): MusclesData {
  const ix = skinRayIndex(skin, 0.05, 1.28, 1.47);
  const cache = new Map<number, number | null>();
  const front = (x: number, y: number) => {
    const k = Math.round(x * 1000) * 4096 + Math.round(y * 1000);
    if (!cache.has(k)) cache.set(k, skinFrontBehind(ix, Math.round(x * 1000) / 1000 + 0.0003, Math.round(y * 1000) / 1000).front);
    return cache.get(k)!;
  };
  const Y0 = 1.28, DY = 0.002, NB = 95;
  const need = new Float32Array(NB);
  for (const mu of muscles.catalog) {
    if (!STRAP_ID_RE.test(mu.id)) continue;
    for (let i = 0; i < mu.verts; i++) {
      const s = (mu.v0 + i) * 3, x = muscles.positions[s], y = muscles.positions[s + 1], z = muscles.positions[s + 2];
      const b = Math.round((y - Y0) / DY);
      if (b < 0 || b >= NB) continue;
      const f = front(x, y);
      if (f == null || f - z > 0.03) continue;
      const over = z - (f - LARYNX_CLEARANCE_M);
      if (over > need[b]) need[b] = over;
    }
  }
  if (!need.some((v) => v > 0)) return muscles;
  const mx = need.map((_, b) => Math.max(need[Math.max(0, b - 1)], need[b], need[Math.min(NB - 1, b + 1)]));
  let d = mx;
  for (let it = 0; it < 2; it++) d = d.map((_, b) => 0.25 * d[Math.max(0, b - 1)] + 0.5 * d[b] + 0.25 * d[Math.min(NB - 1, b + 1)]);
  const positions = muscles.positions.slice();
  for (const mu of muscles.catalog) {
    if (!STRAP_ID_RE.test(mu.id)) continue;
    for (let i = 0; i < mu.verts; i++) {
      const s = (mu.v0 + i) * 3;
      const fb = (positions[s + 1] - Y0) / DY;
      if (fb <= 0 || fb >= NB - 1) continue;
      const b = Math.floor(fb), t = fb - b;
      positions[s + 2] -= d[b] + t * (d[b + 1] - d[b]);
    }
  }
  return { ...muscles, positions };
}

export function followCervicalEsophagus(data: OrgansData, follow: HeadFollow): OrgansData {
  return followCervicalOrgans(data, follow, (id) => id === "esophagus", { rigid: false });
}

export async function loadHeadFollow(url = HEAD_FOLLOW_URL): Promise<HeadFollow> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`head-follow fetch ${res.status}`);
  return res.json() as Promise<HeadFollow>;
}

/** Posterior translation of the skull from skeleton.meta.json, metres. */
export function headApSeatDzM(meta: SkeletonMeta | null | undefined): number {
  const dz = meta?.regional_fit?.head_ap_seat?.dz_mm;
  return typeof dz === "number" ? dz / 1000 : 0;
}

/** Rigid copy of one organ's verts, translated in Z (brain follows the vault). */
export function translateOrganZ(
  src: Float32Array,
  organ: { v0: number; verts: number },
  dz: number,
): Float32Array {
  const out = src.slice(organ.v0 * 3, (organ.v0 + organ.verts) * 3);
  if (!dz) return out;
  for (let i = 0; i < organ.verts; i++) out[i * 3 + 2] += dz;
  return out;
}

function isNeurocranium(english: string): boolean {
  const n = english.toLowerCase();
  return (
    n.includes("frontal bone") ||
    n.includes("parietal") ||
    n.includes("occipital") ||
    n.includes("temporal bone") ||
    n.includes("sphenoid") ||
    n.includes("ethmoid")
  );
}

/** Translation that re-centres a packed organ on the current neurocranium AABB mid. */
export function brainFollowTranslation(
  bones: SkeletonData,
  packedCentroid: [number, number, number] | number[],
): [number, number, number] {
  let min: [number, number, number] | null = null;
  let max: [number, number, number] | null = null;
  for (const b of bones.catalog) {
    if (!isNeurocranium(b.english)) continue;
    for (let i = 0; i < b.verts; i++) {
      const s = (b.v0 + i) * 3;
      const x = bones.positions[s], y = bones.positions[s + 1], z = bones.positions[s + 2];
      if (!min || !max) {
        min = [x, y, z];
        max = [x, y, z];
      } else {
        if (x < min[0]) min[0] = x;
        if (y < min[1]) min[1] = y;
        if (z < min[2]) min[2] = z;
        if (x > max[0]) max[0] = x;
        if (y > max[1]) max[1] = y;
        if (z > max[2]) max[2] = z;
      }
    }
  }
  if (!min || !max) return [0, 0, headApSeatDzM(bones.meta)];
  return [
    (min[0] + max[0]) / 2 - packedCentroid[0],
    (min[1] + max[1]) / 2 - packedCentroid[1],
    (min[2] + max[2]) / 2 - packedCentroid[2],
  ];
}

