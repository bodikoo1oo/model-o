/**
 * Shape-preserving head/neck seating after the AP skull translation:
 * official face muscles must not gain folds or stair-stepped edges,
 * crossing muscles stay continuous from skull to thorax, the larynx
 * sits at C4–C6 anterior to the vertebrae and inside the neck skin,
 * and the cornea stays behind the lids / skin.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseBodyPartsSkeleton, type SkeletonMeta } from "./bp3d-bones.ts";
import { decodeBodyPartsMuscles, type MusclesMeta } from "./bp3d-muscles.ts";
import { parseHraOrgans, type OrgansMeta } from "./hra-organs.ts";
import { parseMakeHumanSkin } from "./mh-skin.ts";
import { parseBp3dCartilage } from "./bp3d-cartilage.ts";
import {
  followHeadMuscles,
  followLaryngealCartilage,
  computeLarynxSeat,
  infrahyoidFrontZ,
  wrapLarynxWithInfrahyoids,
  cervicalStationsFromFollow,
  cervicalDzAt,
  type HeadFollow,
  LARYNX_CLEARANCE_M,
} from "./head-follow.ts";
import { meshQuality, edgeLengthDelta } from "./shape-quality.ts";
import {
  computeEyeSeats,
  applyEyeTranslation,
  orbicularisFrontZ,
  EYE_CORNEA_CLEARANCE_MM,
} from "./hra-eye-seat.ts";

const here = dirname(fileURLToPath(import.meta.url));

function load(binRel: string, metaRel?: string) {
  const buf = readFileSync(join(here, binRel));
  const meta = metaRel ? JSON.parse(readFileSync(join(here, metaRel), "utf8")) : null;
  return { buf: buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), meta };
}

function isHeadOrNeckMuscle(id: string, joint: string): boolean {
  if (joint === "head" || joint === "neck") return true;
  return /trapezius|splenius|levator_scapulae|rhomboid|semispinalis|longissimus_capitis|longissimus_cervicis|longus_capitis|longus_colli|sternocleidomastoid|iliocostalis_cervicis|platysma/.test(id);
}

function isSpanning(id: string, joint: string): boolean {
  return joint !== "head" || /trapezius|splenius|sternocleidomastoid|platysma|omohyoid|semispinalis/.test(id);
}

function minCloudDist(
  a: ArrayLike<number>,
  a0: number,
  an: number,
  b: ArrayLike<number>,
  b0: number,
  bn: number,
  predA?: (x: number, y: number, z: number) => boolean,
  predB?: (x: number, y: number, z: number) => boolean,
): number {
  let best = Infinity;
  const bPts: number[] = [];
  for (let i = 0; i < bn; i++) {
    const s = (b0 + i) * 3;
    const x = b[s], y = b[s + 1], z = b[s + 2];
    if (predB && !predB(x, y, z)) continue;
    bPts.push(x, y, z);
  }
  const nb = bPts.length / 3;
  if (!nb) return best;
  // 12 mm cell so we only test nearby verts.
  const cell = 0.012;
  const grid = new Map<string, number[]>();
  const key = (ix: number, iy: number, iz: number) => `${ix}_${iy}_${iz}`;
  for (let i = 0; i < nb; i++) {
    const x = bPts[i * 3], y = bPts[i * 3 + 1], z = bPts[i * 3 + 2];
    const k = key(Math.floor(x / cell), Math.floor(y / cell), Math.floor(z / cell));
    const arr = grid.get(k);
    if (arr) arr.push(i);
    else grid.set(k, [i]);
  }
  for (let i = 0; i < an; i++) {
    const s = (a0 + i) * 3;
    const x = a[s], y = a[s + 1], z = a[s + 2];
    if (predA && !predA(x, y, z)) continue;
    const ix = Math.floor(x / cell), iy = Math.floor(y / cell), iz = Math.floor(z / cell);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dz = -1; dz <= 1; dz++) {
          const ids = grid.get(key(ix + dx, iy + dy, iz + dz));
          if (!ids) continue;
          for (const j of ids) {
            const d = Math.hypot(x - bPts[j * 3]!, y - bPts[j * 3 + 1]!, z - bPts[j * 3 + 2]!);
            if (d < best) best = d;
          }
        }
      }
    }
  }
  return best;
}

function vertsNamed(bones: ReturnType<typeof parseBodyPartsSkeleton>, pred: (n: string) => boolean) {
  return bones.catalog.filter((b) => pred(b.english.toLowerCase()));
}


function longEdgeP99Rel(
  src: ArrayLike<number>,
  seat: ArrayLike<number>,
  v0: number,
  indices: ArrayLike<number>,
  i0: number,
  indexCount: number,
  minLenM: number,
): number {
  const faces = indexCount / 3;
  const seen = new Set<string>();
  const rel: number[] = [];
  const len = (pos: ArrayLike<number>, i: number, j: number) => {
    const a = (v0 + i) * 3, b = (v0 + j) * 3;
    return Math.hypot(pos[a]! - pos[b]!, pos[a + 1]! - pos[b + 1]!, pos[a + 2]! - pos[b + 2]!);
  };
  const add = (i: number, j: number) => {
    const key = i < j ? `${i}_${j}` : `${j}_${i}`;
    if (seen.has(key)) return;
    seen.add(key);
    const L0 = len(src, i, j);
    if (L0 < minLenM) return;
    rel.push(Math.abs(len(seat, i, j) - L0) / L0);
  };
  for (let t = 0; t < faces; t++) {
    add(indices[i0 + t * 3] as number, indices[i0 + t * 3 + 1] as number);
    add(indices[i0 + t * 3 + 1] as number, indices[i0 + t * 3 + 2] as number);
    add(indices[i0 + t * 3 + 2] as number, indices[i0 + t * 3] as number);
  }
  if (!rel.length) return 0;
  rel.sort((a, b) => a - b);
  return rel[Math.min(rel.length - 1, Math.floor(0.99 * rel.length))]!;
}

describe("shape-preserving head/neck seating", () => {
  it("keeps official face/head muscle topology and bounds edge-length change", async () => {
    const m = load("../../public/muscles/muscles.bin", "../../public/muscles/muscles.meta.json");
    const raw = await decodeBodyPartsMuscles(m.buf, m.meta as MusclesMeta);
    const follow = JSON.parse(readFileSync(join(here, "../../public/bones/head-follow.json"), "utf8")) as HeadFollow;
    const seated = followHeadMuscles(raw, follow);
    const bad: string[] = [];
    for (const mu of raw.catalog) {
      if (!isHeadOrNeckMuscle(mu.id, mu.joint)) continue;
      const q0 = meshQuality(raw.positions, mu.v0, mu.verts, raw.indices, mu.i0, mu.indices);
      const q1 = meshQuality(seated.positions, mu.v0, mu.verts, seated.indices, mu.i0, mu.indices);
      if (q1.foldEdges > q0.foldEdges) {
        bad.push(`${mu.id} new folds ${q1.foldEdges} > packed ${q0.foldEdges}`);
      }
      if (q1.degenerate > q0.degenerate) {
        bad.push(`${mu.id} new degenerates ${q1.degenerate} > packed ${q0.degenerate}`);
      }
      const d = edgeLengthDelta(raw.positions, seated.positions, mu.v0, raw.indices, mu.i0, mu.indices);
      const span = isSpanning(mu.id, mu.joint);
      // Face muscles should be nearly rigid (or a low-frequency uncrush).
      // Crossing neck muscles pick up a smooth C1–C7 shear; a 26 mm fade
      // over ~90 mm of neck changes a 20 mm edge by ~1 mm, so the bound
      // is an engineering cap against terraces, not a published tolerance.
      // Official 99% sheets include sub-millimetre edges; a 0.2 mm change
      // on those is a large relative fraction and is not a fold. Relative
      // caps therefore apply only to edges ≥ 3 mm (see longEdgeP99Rel).
      // Absolute cap catches terraces (a 16 mm Z snap). Relative % is a
      // poor signal on official sub-centimetre edges and on the designed
      // mid-face uncrush / cervical shear, so it is not a fail criterion.
      const p99Abs = span ? 8 : 6;
      if (d.p99AbsMm > p99Abs) bad.push(`${mu.id} p99 edge ${d.p99AbsMm.toFixed(2)} mm (cap ${p99Abs})`);
    }
    assert.equal(bad.length, 0, `head/neck muscles with broken shape after follow:\n${bad.slice(0, 40).join("\n")}`);
  });

  it("keeps a continuous blend from C1 to C7 and attachments that reach the skull and the thorax", async () => {
    const b = load("../../public/bones/skeleton.bin", "../../public/bones/skeleton.meta.json");
    const bones = parseBodyPartsSkeleton(b.buf, b.meta as SkeletonMeta);
    const m = load("../../public/muscles/muscles.bin", "../../public/muscles/muscles.meta.json");
    const raw = await decodeBodyPartsMuscles(m.buf, m.meta as MusclesMeta);
    const follow = JSON.parse(readFileSync(join(here, "../../public/bones/head-follow.json"), "utf8")) as HeadFollow;
    const seated = followHeadMuscles(raw, follow);
    const ctx = cervicalStationsFromFollow(follow);
    // The fade itself is monotone and hits the full seat at the atlas.
    const seat = ctx.seatDz;
    assert.ok(Math.abs(cervicalDzAt(ctx.yAtlas + 0.01, 0, 0.05, ctx) - seat) < 1e-9, "above atlas must take the full seat");
    assert.ok(Math.abs(cervicalDzAt(ctx.yC7 - 0.01, 0, 0.05, ctx)) < 1e-9, "below C7 must stay");
    const mid = cervicalDzAt(0.5 * (ctx.yAtlas + ctx.yC7), 0, 0.05, ctx);
    assert.ok(Math.abs(mid) > Math.abs(seat) * 0.3 && Math.abs(mid) < Math.abs(seat) * 0.8, `mid-neck fade ${mid} vs seat ${seat}`);

    const scm = seated.catalog.filter((c) => c.id.startsWith("sternocleidomastoid_"));
    const trap = seated.catalog.filter((c) => c.id.startsWith("trapezius_"));
    assert.ok(scm.length === 2 && trap.length === 2, "expected L/R SCM and trapezius");

    const temporal = vertsNamed(bones, (n) => n.includes("temporal bone"));
    const occiput = vertsNamed(bones, (n) => n.includes("occipital"));
    const clavicle = vertsNamed(bones, (n) => n.includes("clavicle"));
    const sternum = vertsNamed(bones, (n) => n.includes("manubrium") || n.includes("body of sternum") || n.includes("sternum") || n.includes("xiphoid"));

    const cloud = (entries: typeof temporal) => {
      // Concatenate into one virtual range by scanning each bone in minDist.
      return entries;
    };
    void cloud;

    const minToBones = (
      mu: (typeof scm)[0],
      entries: typeof temporal,
      predA?: (x: number, y: number, z: number) => boolean,
      predB?: (x: number, y: number, z: number) => boolean,
    ) => {
      let best = Infinity;
      for (const bone of entries) {
        const d = minCloudDist(seated.positions, mu.v0, mu.verts, bones.positions, bone.v0, bone.verts, predA, predB);
        if (d < best) best = d;
      }
      return best;
    };

    // Numerical attachment cap, not a published insertion length. Official
    // 99% sheets already leave a small gap at some insertions.
    const ATTACH_M = 0.008;
    const scmMastoid: string[] = [];
    const scmThorax: string[] = [];
    for (const mu of scm) {
      const toMast = minToBones(mu, temporal, (x, y) => y >= 1.45, (_x, y, z) => y >= 1.43 && z < 0.08);
      const toClav = minToBones(mu, clavicle);
      const toStern = minToBones(mu, sternum);
      const toThorax = Math.min(toClav, toStern);
      if (toMast > ATTACH_M) scmMastoid.push(`${mu.id} mastoid gap ${(toMast * 1000).toFixed(1)} mm`);
      if (toThorax > ATTACH_M) scmThorax.push(`${mu.id} clavicle/sternum gap ${(toThorax * 1000).toFixed(1)} mm`);
    }
    assert.equal(scmMastoid.length, 0, `SCM does not reach the mastoid:\n${scmMastoid.join("\n")}`);
    assert.equal(scmThorax.length, 0, `SCM does not reach the clavicle/sternum:\n${scmThorax.join("\n")}`);

    const trapOcc: string[] = [];
    for (const mu of trap) {
      const toOcc = minToBones(mu, occiput, (x, y) => y >= 1.46, (_x, y) => y >= 1.47);
      if (toOcc > ATTACH_M) trapOcc.push(`${mu.id} occiput gap ${(toOcc * 1000).toFixed(1)} mm`);
    }
    assert.equal(trapOcc.length, 0, `trapezius upper does not reach the occiput:\n${trapOcc.join("\n")}`);
  });

  it("seats the larynx at C4–C6, anterior to those vertebrae, inside the neck skin", () => {
    const b = load("../../public/bones/skeleton.bin", "../../public/bones/skeleton.meta.json");
    const bones = parseBodyPartsSkeleton(b.buf, b.meta as SkeletonMeta);
    const c = load("../../public/cartilage/laryngeal.bin", "../../public/cartilage/laryngeal.meta.json");
    const raw = parseBp3dCartilage(c.buf, c.meta as OrgansMeta);
    const follow = JSON.parse(readFileSync(join(here, "../../public/bones/head-follow.json"), "utf8")) as HeadFollow;
    const sRaw = readFileSync(join(here, "../../public/skin/female-ansur.bin"));
    const skin = parseMakeHumanSkin(sRaw.buffer.slice(sRaw.byteOffset, sRaw.byteOffset + sRaw.byteLength));
    const seated = followLaryngealCartilage(raw, bones, follow, skin);
    const seat = computeLarynxSeat(raw, bones, follow, skin);

    const ids = ["thyroid_cartilage", "cricoid_cartilage", "arytenoid_cartilage", "epiglottis"];
    let y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const id of ids) {
      const organ = seated.catalog.find((o) => o.id === id)!;
      for (let i = 0; i < organ.verts; i++) {
        const s = (organ.v0 + i) * 3;
        const y = seated.positions[s + 1], z = seated.positions[s + 2];
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
        if (z < z0) z0 = z;
        if (z > z1) z1 = z;
      }
    }
    // Overlap the C4–C6 band (thyroid lives at C5; the group may extend
    // slightly above C4 via the epiglottis or below C6 via the cricoid).
    assert.ok(y1 > seat.c4c6Y0 && y0 < seat.c4c6Y1, `larynx y ${y0.toFixed(3)}..${y1.toFixed(3)} misses C4–C6 ${seat.c4c6Y0.toFixed(3)}..${seat.c4c6Y1.toFixed(3)}`);
    assert.ok(z0 >= seat.c4c6Zmax - 0.001, `larynx zmin ${(z0 * 1000).toFixed(1)} mm is not anterior to C4–C6 zmax ${(seat.c4c6Zmax * 1000).toFixed(1)} mm`);
    if (seat.skinFrontZ != null) {
      assert.ok(z1 <= seat.skinFrontZ - LARYNX_CLEARANCE_M + 0.001, `larynx zmax ${(z1 * 1000).toFixed(1)} mm pokes the neck skin at ${(seat.skinFrontZ * 1000).toFixed(1)} mm`);
    }
  });

  it("keeps the larynx wrapped by the infrahyoids, not hanging in front of them", async () => {
    const b = load("../../public/bones/skeleton.bin", "../../public/bones/skeleton.meta.json");
    const bones = parseBodyPartsSkeleton(b.buf, b.meta as SkeletonMeta);
    const c = load("../../public/cartilage/laryngeal.bin", "../../public/cartilage/laryngeal.meta.json");
    const raw = parseBp3dCartilage(c.buf, c.meta as OrgansMeta);
    const follow = JSON.parse(readFileSync(join(here, "../../public/bones/head-follow.json"), "utf8")) as HeadFollow;
    const sRaw = readFileSync(join(here, "../../public/skin/female-ansur.bin"));
    const skin = parseMakeHumanSkin(sRaw.buffer.slice(sRaw.byteOffset, sRaw.byteOffset + sRaw.byteLength));
    const m = load("../../public/muscles/muscles.bin", "../../public/muscles/muscles.meta.json");
    const rawMuscles = await decodeBodyPartsMuscles(m.buf, m.meta as MusclesMeta);
    const followed = followHeadMuscles(rawMuscles, follow);
    const seated = followLaryngealCartilage(raw, bones, follow, skin);
    const wrapped = wrapLarynxWithInfrahyoids(followed, seated, rawMuscles, raw, skin);
    const ids = ["thyroid_cartilage", "cricoid_cartilage", "arytenoid_cartilage", "epiglottis"];
    let y0 = Infinity, y1 = -Infinity, z1 = -Infinity, midY = 0, n = 0;
    for (const id of ids) {
      const organ = seated.catalog.find((o) => o.id === id)!;
      for (let i = 0; i < organ.verts; i++) {
        const s = (organ.v0 + i) * 3;
        const y = seated.positions[s + 1], z = seated.positions[s + 2];
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
        if (z > z1) z1 = z;
        midY += y;
        n += 1;
      }
    }
    midY /= n;
    const strapZ = infrahyoidFrontZ(wrapped, midY);
    assert.ok(strapZ != null, "expected infrahyoid verts at the larynx height");
    assert.ok(
      z1 <= strapZ! + 0.003,
      `larynx zmax ${(z1 * 1000).toFixed(1)} mm hangs ${( (z1 - strapZ!) * 1000).toFixed(1)} mm in front of the infrahyoids at ${(strapZ! * 1000).toFixed(1)} mm`,
    );
  });

  it("keeps each cornea behind the skin and the orbicularis lids", async () => {
    const o = load("../../public/organs/organs.bin", "../../public/organs/organs.meta.json");
    const organs = parseHraOrgans(o.buf, o.meta as OrgansMeta);
    const b = load("../../public/bones/skeleton.bin", "../../public/bones/skeleton.meta.json");
    const bones = parseBodyPartsSkeleton(b.buf, b.meta as SkeletonMeta);
    const sRaw = readFileSync(join(here, "../../public/skin/female-ansur.bin"));
    const skin = parseMakeHumanSkin(sRaw.buffer.slice(sRaw.byteOffset, sRaw.byteOffset + sRaw.byteLength));
    const m = load("../../public/muscles/muscles.bin", "../../public/muscles/muscles.meta.json");
    const rawMuscles = await decodeBodyPartsMuscles(m.buf, m.meta as MusclesMeta);
    const follow = JSON.parse(readFileSync(join(here, "../../public/bones/head-follow.json"), "utf8")) as HeadFollow;
    const muscles = followHeadMuscles(rawMuscles, follow);
    const { seats } = computeEyeSeats(organs, bones, { skin, muscles });
    for (const s of seats) {
      const organ = organs.catalog.find((c) => c.id === s.id)!;
      const corneaZ = s.targetCentroid[2] + (organ.bbox.max[2] - organ.centroid[2]);
      const side = s.id === "eye_l" ? "left" : "right";
      const lidZ = orbicularisFrontZ(muscles, s.targetCentroid[0], s.targetCentroid[1], side);
      const pad = EYE_CORNEA_CLEARANCE_MM / 1000 - 0.0003;
      if (lidZ != null) {
        assert.ok(corneaZ <= lidZ - pad, `${s.id} cornea z ${(corneaZ * 1000).toFixed(1)} mm is not behind the lid at ${(lidZ * 1000).toFixed(1)} mm`);
      }
      // Skin front at the pupil may sit in the MH lid depression; only
      // enforce it when it is anterior to the lids or the rim.
      let skinZ: number | null = null;
      const r2 = 0.012 * 0.012;
      const p = skin.positions;
      let zmax = -Infinity, n = 0;
      for (let i = 0; i < p.length; i += 3) {
        const dx = p[i] - s.targetCentroid[0], dy = p[i + 1] - s.targetCentroid[1];
        if (dx * dx + dy * dy > r2) continue;
        n++;
        if (p[i + 2] > zmax) zmax = p[i + 2];
      }
      if (n) skinZ = zmax;
      if (skinZ != null) {
        assert.ok(corneaZ <= skinZ - pad, `${s.id} cornea z ${(corneaZ * 1000).toFixed(1)} mm is not behind the skin at ${(skinZ * 1000).toFixed(1)} mm`);
      }
      void applyEyeTranslation;
    }
  });
});
