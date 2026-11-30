/**
 * Derived SAT layer: cited caps, inner surface stays outside muscle,
 * thickness never exceeds the regional cap, the side SAT band has no
 * holes, and seated leg muscle depths sit within a stated band of
 * skin minus SAT.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseMakeHumanSkin } from "./mh-skin.ts";
import { decodeBodyPartsMuscles, type MusclesData, type MusclesMeta } from "./bp3d-muscles.ts";
import { parseHraOrgans, type OrgansMeta } from "./hra-organs.ts";
import { parseBodyPartsSkeleton, type SkeletonMeta } from "./bp3d-bones.ts";
import { followHeadMuscles, type HeadFollow } from "./head-follow.ts";
import { seatMusclesInsideEnvelope } from "./muscle-envelope.ts";
import { SKIN_BONES } from "./body-skin.ts";
import {
  CROTCH_HEIGHT_MM,
  KNEE_HEIGHT_MIDPATELLA_MM,
} from "./body.ts";
import {
  buildDerivedSat,
  satObstacleHash,
  buildObstacleHash,
  officialBreastFatPositions,
  partMaskForSkinJoint,
  inwardHitDistance,
  nearestObstacleDistance,
  satBandGaps,
  satCapForRegion,
  SAT_CAP_M,
  SAT_CLEARANCE_M,
  OFFICIAL_FAT_SKIP_M,
  OFFICIAL_FAT_BLEND_M,
  officialBlendCap,
  DERIVED_SAT_OPACITY,
  BURBRIDGE_GLUTEAL_SAT_M,
  TUGRUL_VENTROGLUTEAL_SAT_M,
  KIM_ABDOMEN_UMBILICUS_SAT_M,
  AKYER_THIGH_SAT_M,
  AKYER_CALF_SAT_M,
  AKYER_TRICEPS_SAT_M,
  AKYER_BICEPS_SAT_M,
  AKYER_SUBSCAPULAR_SAT_M,
  type SatRegion,
} from "./derived-sat.ts";

const here = dirname(fileURLToPath(import.meta.url));
const publicDir = join(here, "../../public");

const MID_THIGH_Y = (CROTCH_HEIGHT_MM + KNEE_HEIGHT_MIDPATELLA_MM) / 2 / 1000;
/** Midpoint of mid-patella and malleolus height is close to max-calf; the
 *  test also scans for the skin AP peak in the shank. */
const MALLEOLUS_Y = 62.75 / 1000;
const KNEE_Y = KNEE_HEIGHT_MIDPATELLA_MM / 1000;
const MID_ARM_Y = (1335.10 - 334.30 / 2) / 1000;

/** Muscle AP/ML must reach at least this fraction of skin minus the
 *  cited SAT on both sides, and must not exceed 115% (a residual poke
 *  cap leftover, not a grown muscle). */
const LIMB_DEPTH_MIN = 0.80;
const LIMB_DEPTH_MAX = 1.15;

function primaryOf(skin: ReturnType<typeof parseMakeHumanSkin>, i: number): number {
  const b = i * 4;
  let best = 0, w = skin.skinWeight[b]!;
  for (let k = 1; k < 4; k++) {
    const ww = skin.skinWeight[b + k]!;
    if (ww > w) { w = ww; best = k; }
  }
  return skin.skinIndex[b + best]!;
}

function extents(
  pos: Float32Array,
  y: number,
  band: number,
  keep: (i: number, x: number) => boolean,
) {
  let xmin = Infinity, xmax = -Infinity, zmin = Infinity, zmax = -Infinity, n = 0;
  for (let i = 0; i < pos.length / 3; i++) {
    const x = pos[i * 3]!, yy = pos[i * 3 + 1]!, z = pos[i * 3 + 2]!;
    if (Math.abs(yy - y) > band) continue;
    if (!keep(i, x)) continue;
    n++;
    if (x < xmin) xmin = x;
    if (x > xmax) xmax = x;
    if (z < zmin) zmin = z;
    if (z > zmax) zmax = z;
  }
  if (!n) return null;
  return { n, xmin, xmax, zmin, zmax, ml: xmax - xmin, ap: zmax - zmin };
}

async function loadAll() {
  const skin = parseMakeHumanSkin(readFileSync(join(publicDir, "skin/female-ansur.bin")).buffer);
  const mRaw = readFileSync(join(publicDir, "muscles/muscles.bin"));
  const mMeta = JSON.parse(readFileSync(join(publicDir, "muscles/muscles.meta.json"), "utf8")) as MusclesMeta;
  const raw = await decodeBodyPartsMuscles(
    mRaw.buffer.slice(mRaw.byteOffset, mRaw.byteOffset + mRaw.byteLength),
    mMeta,
  );
  const follow = JSON.parse(readFileSync(join(publicDir, "bones/head-follow.json"), "utf8")) as HeadFollow;
  const followed = followHeadMuscles(raw, follow);
  const fRaw = readFileSync(join(publicDir, "fat/fat.bin"));
  const fMeta = JSON.parse(readFileSync(join(publicDir, "fat/fat.meta.json"), "utf8")) as OrgansMeta;
  const fat = parseHraOrgans(fRaw.buffer.slice(fRaw.byteOffset, fRaw.byteOffset + fRaw.byteLength), fMeta);
  const { muscles } = seatMusclesInsideEnvelope(followed, skin, fat);
  const bRaw = readFileSync(join(publicDir, "bones/skeleton.bin"));
  const bMeta = JSON.parse(readFileSync(join(publicDir, "bones/skeleton.meta.json"), "utf8")) as SkeletonMeta;
  const bones = parseBodyPartsSkeleton(
    bRaw.buffer.slice(bRaw.byteOffset, bRaw.byteOffset + bRaw.byteLength),
    bMeta,
  );
  const derived = buildDerivedSat({ skin, muscles, bones, officialFat: fat });
  return { skin, muscles, bones, fat, derived };
}

const loaded = loadAll();

describe("derived SAT citations", () => {
  it("uses the published female means as caps", () => {
    assert.equal(BURBRIDGE_GLUTEAL_SAT_M, 0.0332);
    assert.equal(TUGRUL_VENTROGLUTEAL_SAT_M, 0.01704);
    assert.equal(KIM_ABDOMEN_UMBILICUS_SAT_M, 0.02431);
    assert.equal(AKYER_THIGH_SAT_M, 0.0150);
    assert.equal(AKYER_CALF_SAT_M, 0.0111);
    assert.equal(AKYER_TRICEPS_SAT_M, 0.0136);
    assert.equal(AKYER_BICEPS_SAT_M, 0.0066);
    assert.equal(AKYER_SUBSCAPULAR_SAT_M, 0.0075);
    assert.equal(satCapForRegion("none"), 0);
    assert.equal(SAT_CAP_M.abdomen, KIM_ABDOMEN_UMBILICUS_SAT_M);
  });
});

describe("derived SAT mesh", () => {
  it("never exceeds the cited cap and stays outside muscle by 2 mm", async () => {
    const { skin, muscles, bones, fat, derived } = await loaded;
    const overCap: string[] = [];
    for (let i = 0; i < derived.skinVerts; i++) {
      const cap = derived.caps[i]!;
      const th = derived.thickness[i]!;
      if (th > cap + 1e-6) {
        overCap.push(`${derived.regions[i]} th=${(th * 1000).toFixed(2)} cap=${(cap * 1000).toFixed(2)}`);
        if (overCap.length > 8) break;
      }
    }
    assert.equal(overCap.length, 0, `thickness above cap:\n${overCap.join("\n")}`);

    const hash = satObstacleHash(muscles, bones, fat);
    let worst = 0;
    let worstI = -1;
    const nrm = new Float32Array(skin.normals);
    // Use the same outward normals the builder recomputed, recovered
    // from the offset: outer = skin - n * 0.0006.
    for (let i = 0; i < derived.skinVerts; i++) {
      const th = derived.thickness[i]!;
      if (th <= 0) continue;
      const s = i * 3;
      const ox = derived.positions[s]!, oy = derived.positions[s + 1]!, oz = derived.positions[s + 2]!;
      const sx = skin.positions[s]!, sy = skin.positions[s + 1]!, sz = skin.positions[s + 2]!;
      let nx = sx - ox, ny = sy - oy, nz = sz - oz;
      const nl = Math.hypot(nx, ny, nz) || 1;
      nx /= nl; ny /= nl; nz /= nl;
      const hit = inwardHitDistance(sx, sy, sz, nx, ny, nz, hash, th + 0.04, partMaskForSkinJoint(SKIN_BONES[primaryOf(skin, i)]!));
      if (!Number.isFinite(hit)) continue;
      const innerOff = 0.0006 + th;
      const overshoot = innerOff - hit;
      if (overshoot > worst) {
        worst = overshoot;
        worstI = i;
      }
    }
    assert.ok(
      worst <= SAT_CLEARANCE_M + 0.0006,
      `inner surface inside muscle/bone by ${(worst * 1000).toFixed(2)} mm at skin vert ${worstI} (limit ${SAT_CLEARANCE_M * 1000} mm)`,
    );
  });

  it("covers the side-view SAT band without holes > 8 mm", async () => {
    const { skin, muscles, derived } = await loaded;
    const ys = [1.172, 0.980, 0.834, MID_THIGH_Y, 0.363];
    const bad: string[] = [];
    for (const y of ys) {
      const g = satBandGaps(skin.positions, derived.thickness, derived.regions as SatRegion[], muscles.positions, y, 0.01, 1);
      if (!g) {
        bad.push(`Y=${(y * 1000).toFixed(0)}: no skin samples`);
        continue;
      }
      if (g.gapMaxM > 0.008) {
        bad.push(`Y=${(y * 1000).toFixed(0)} gap ${(g.gapMaxM * 1000).toFixed(1)} mm (n=${g.nSkin})`);
      }
    }
    assert.equal(bad.length, 0, bad.join("\n"));
  });

  it("has fat at the gluteal pole, lateral hip and sternal notch", async () => {
    const { skin, derived } = await loaded;
    const n = derived.skinVerts;
    const primary = (i: number) => SKIN_BONES[primaryOf(skin, i)]!;
    let glute = 0, hip = 0, jugular = 0;
    for (let i = 0; i < n; i++) {
      const y = skin.positions[i * 3 + 1]!, x = skin.positions[i * 3]!, z = skin.positions[i * 3 + 2]!;
      const th = derived.thickness[i]!;
      if (Math.abs(y - 0.83374) < 0.03 && z < -0.06 && Math.abs(x) < 0.08 && th > 0.01) glute++;
      if (Math.abs(y - 0.83374) < 0.03 && Math.abs(x) > 0.12 && z > -0.08 && z < 0.06 && th > 0.005) hip++;
      // Jugular / sternal notch: high anterior chest, near mid-sagittal.
      if (y > 1.22 && y < 1.32 && Math.abs(x) < 0.04 && z > 0.04 && th > 0.002) jugular++;
    }
    assert.ok(glute >= 3, `gluteal pole fat verts ${glute}`);
    assert.ok(hip >= 2, `lateral-hip fat verts ${hip}`);
    assert.ok(jugular >= 1, `sternal-notch fat verts ${jugular}`);
    void primary;
  });
});

describe("limb muscle depth vs skin minus SAT", () => {
  function muscleMask(muscles: MusclesData, joints: string[]) {
    const js = new Set(joints);
    const keep = new Uint8Array(muscles.positions.length / 3);
    for (const m of muscles.catalog) {
      if (!js.has(m.joint)) continue;
      for (let i = 0; i < m.verts; i++) keep[m.v0 + i] = 1;
    }
    return keep;
  }

  it("thigh and calf AP sit within 80–115% of skin minus Akyer SAT", async () => {
    const { skin, muscles } = await loaded;
    const nSkin = skin.positions.length / 3;
    const primary = new Uint8Array(nSkin);
    for (let i = 0; i < nSkin; i++) primary[i] = primaryOf(skin, i);
    const name = (i: number) => SKIN_BONES[primary[i]]!;
    const arm = new Set(["shoulderL", "elbowL", "wristL", "shoulderR", "elbowR", "wristR"].map((n) => SKIN_BONES.indexOf(n as typeof SKIN_BONES[number])));

    const rows: string[] = [];
    const check = (
      label: string,
      y: number,
      satEach: number,
      skinKeep: (i: number, x: number) => boolean,
      musKeep: (i: number, x: number) => boolean,
    ) => {
      const sk = extents(skin.positions, y, 0.02, skinKeep);
      const mu = extents(muscles.positions, y, 0.02, musKeep);
      assert.ok(sk && mu, `${label}: missing skin or muscle samples`);
      const target = sk!.ap - 2 * satEach;
      const ratio = mu!.ap / target;
      rows.push(
        `${label} Y=${(y * 1000).toFixed(0)} skinAP=${(sk!.ap * 1000).toFixed(1)} target=${(target * 1000).toFixed(1)} musAP=${(mu!.ap * 1000).toFixed(1)} ratio=${(ratio * 100).toFixed(0)}% frontSlack=${((sk!.zmax - mu!.zmax) * 1000).toFixed(1)} backSlack=${((mu!.zmin - sk!.zmin) * 1000).toFixed(1)}`,
      );
      assert.ok(
        ratio >= LIMB_DEPTH_MIN && ratio <= LIMB_DEPTH_MAX,
        `${label} AP ratio ${ratio.toFixed(3)} outside ${LIMB_DEPTH_MIN}-${LIMB_DEPTH_MAX}: ${rows[rows.length - 1]}`,
      );
    };

    const thighMask = muscleMask(muscles, ["hipL"]);
    check(
      "thigh_L",
      MID_THIGH_Y,
      AKYER_THIGH_SAT_M,
      (i, x) => x > 0.02 && (name(i) === "hipL" || name(i) === "pelvis") && !arm.has(primary[i]!),
      (i, x) => thighMask[i] === 1 && x > 0.02,
    );

    // Max-AP skin Y on the left shank.
    let calfY = 0.36, best = 0;
    for (let y = MALLEOLUS_Y + 0.05; y < KNEE_Y - 0.04; y += 0.01) {
      const e = extents(skin.positions, y, 0.01, (i, x) => x > 0.05 && (name(i) === "kneeL" || name(i) === "ankleL"));
      if (e && e.ap > best) { best = e.ap; calfY = y; }
    }
    const calfMask = muscleMask(muscles, ["kneeL"]);
    check(
      "calf_L",
      calfY,
      AKYER_CALF_SAT_M,
      (i, x) => x > 0.05 && (name(i) === "kneeL" || name(i) === "ankleL"),
      (i, x) => calfMask[i] === 1 && x > 0.05,
    );
    console.log(rows.join("\n"));
  });

  it("mid-upper-arm AP is not squashed below 80% of skin minus SAT", async () => {
    const { skin, muscles } = await loaded;
    const nSkin = skin.positions.length / 3;
    const primary = new Uint8Array(nSkin);
    for (let i = 0; i < nSkin; i++) primary[i] = primaryOf(skin, i);
    const name = (i: number) => SKIN_BONES[primary[i]]!;
    const y = MID_ARM_Y;
    const trunk = extents(skin.positions, y, 0.02, (i, x) => x > 0 && name(i) !== "shoulderL" && name(i) !== "elbowL" && !name(i).startsWith("wrist"));
    const split = (trunk?.xmax ?? 0.15) + 0.005;
    const sk = extents(skin.positions, y, 0.02, (i, x) => (name(i) === "shoulderL" || name(i) === "elbowL") && x > split);
    const mask = muscleMask(muscles, ["shoulderL", "elbowL"]);
    const mu = extents(muscles.positions, y, 0.02, (i, x) => mask[i] === 1 && x > split);
    assert.ok(sk && mu, "mid-arm skin or muscle missing");
    const sat = AKYER_BICEPS_SAT_M + AKYER_TRICEPS_SAT_M;
    const target = sk!.ap - sat;
    const ratio = mu!.ap / target;
    console.log(
      `arm_L Y=${(y * 1000).toFixed(0)} skinAP=${(sk!.ap * 1000).toFixed(1)} target=${(target * 1000).toFixed(1)} musAP=${(mu!.ap * 1000).toFixed(1)} ratio=${(ratio * 100).toFixed(0)}%`,
    );
    assert.ok(
      ratio >= LIMB_DEPTH_MIN,
      `arm AP ratio ${ratio.toFixed(3)} below ${LIMB_DEPTH_MIN}`,
    );
  });
});

describe("derived SAT continuity and official overlap", () => {
  it("closes fillable zero-thickness islands in the ventrogluteal / trochanter band", async () => {
    const { skin, muscles, bones, fat, derived } = await loaded;
    const n = derived.skinVerts;
    const hash = satObstacleHash(muscles, bones, fat);
    const first = new Int32Array(n).fill(-1);
    const next: number[] = [];
    const to: number[] = [];
    const idx = skin.indices;
    const tris = Math.floor(idx.length / 3);
    const link = (a: number, b: number) => {
      next.push(first[a]!);
      to.push(b);
      first[a] = next.length - 1;
    };
    for (let t = 0; t < tris; t++) {
      const a = idx[t * 3]!, b = idx[t * 3 + 1]!, c = idx[t * 3 + 2]!;
      link(a, b); link(b, a);
      link(b, c); link(c, b);
      link(c, a); link(a, c);
    }
    let islands = 0;
    let worst = "";
    const seen = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      if (derived.regions[i] !== "ventrogluteal" && derived.regions[i] !== "gluteal") continue;
      const s = i * 3;
      const x = skin.positions[s]!, y = skin.positions[s + 1]!, z = skin.positions[s + 2]!;
      // Trochanter / lateral hip band (shot 257 / 310).
      if (y < 0.78 || y > 0.88 || Math.abs(x) < 0.12 || z < -0.08 || z > 0.06) continue;
      if (derived.thickness[i]! >= 0.0008) continue;
      if (derived.caps[i]! < 0.005) continue;
      // A 2–4 mm skin-to-trochanter / minimus gap cannot take SAT
      // without going through official bone or muscle.
      const hit = inwardHitDistance(
        x, y, z,
        skin.normals[s]!, skin.normals[s + 1]!, skin.normals[s + 2]!,
        hash, derived.caps[i]!, partMaskForSkinJoint(
          SKIN_BONES[primaryOf(skin, i)]!,
        ),
      );
      const local = Number.isFinite(hit) ? Math.max(0, hit - SAT_CLEARANCE_M - 0.0006) : derived.caps[i]!;
      if (local < 0.0008) continue;
      seen.fill(0);
      let posN = 0, neigh = 0;
      for (let e = first[i]!; e !== -1; e = next[e]!) {
        const j = to[e]!;
        if (seen[j]) continue;
        seen[j] = 1;
        neigh++;
        if (derived.thickness[j]! >= 0.0008) posN++;
      }
      if (posN >= 2 && posN * 2 >= neigh) {
        islands++;
        if (islands <= 6) {
          worst += `  (${(x * 1000).toFixed(0)},${(y * 1000).toFixed(0)},${(z * 1000).toFixed(0)}) th=${(derived.thickness[i]! * 1000).toFixed(2)} local=${(local * 1000).toFixed(2)} neigh=${posN}/${neigh}\n`;
        }
      }
    }
    assert.equal(islands, 0, `fillable zero-thickness islands in the trochanter band:\n${worst}`);
  });

  it("leaves official HRA breast fat columns to the official mesh and blends beside them", async () => {
    const { skin, derived, fat } = await loaded;
    const officialHash = buildObstacleHash([
      { pos: officialBreastFatPositions(fat), partAt: () => 1 as const },
    ]);
    const n = derived.skinVerts;
    const nrm = new Float32Array(skin.normals);
    let covered = 0, coveredThick = 0, ring = 0, ringThick = 0, overBlend = 0;
    const near = new Float32Array(n).fill(Infinity);
    const isCovered = new Uint8Array(n);
    const samples: string[] = [];
    for (let i = 0; i < n; i++) {
      const s = i * 3;
      const d = nearestObstacleDistance(
        skin.positions[s]!, skin.positions[s + 1]!, skin.positions[s + 2]!,
        officialHash, OFFICIAL_FAT_BLEND_M, 0x7fffffff,
      );
      if (!Number.isFinite(d) || d >= OFFICIAL_FAT_BLEND_M) continue;
      near[i] = d;
      const hit = inwardHitDistance(
        skin.positions[s]!, skin.positions[s + 1]!, skin.positions[s + 2]!,
        nrm[s]!, nrm[s + 1]!, nrm[s + 2]!, officialHash, OFFICIAL_FAT_SKIP_M, 0x7fffffff,
      );
      const th = derived.thickness[i]!;
      if (Number.isFinite(hit) && hit <= OFFICIAL_FAT_SKIP_M) {
        covered++;
        isCovered[i] = 1;
        if (th > 0) coveredThick++;
        continue;
      }
      ring++;
      if (th > 0) ringThick++;
      // Same normals as the builder are recomputed there; allow 0.5 mm for that.
      if (th > officialBlendCap(SAT_CAP_M.abdomen, d) + 0.0005) {
        overBlend++;
        if (samples.length < 6) samples.push(`th=${(th * 1000).toFixed(1)} near=${(d * 1000).toFixed(1)}`);
      }
    }
    console.log(`official breast: ${covered} covered columns (${coveredThick} with derived SAT), ${ring} blend-ring columns (${ringThick} with derived SAT)`);
    assert.ok(covered >= 20 && ring >= 20, `covered ${covered}, ring ${ring}`);
    assert.equal(coveredThick, 0, "a column owned by official breast tissue carries derived SAT");
    assert.equal(overBlend, 0, `derived SAT above the contact taper: ${samples.join("; ")}`);
    assert.ok(ringThick > ring * 0.3, `blend ring mostly bare: ${ringThick}/${ring}`);

    // No bare ring: every skin triangle in the blend ring that is not wholly
    // owned by official tissue has a derived outer face (outer = vertex i).
    const faces = new Set<string>();
    for (let t = 0; t < derived.indices.length; t += 3) {
      const a = derived.indices[t]!, b = derived.indices[t + 1]!, c = derived.indices[t + 2]!;
      if (a < n && b < n && c < n) faces.add([a, b, c].sort((x, y) => x - y).join(","));
    }
    let bare = 0;
    for (let t = 0; t < skin.indices.length; t += 3) {
      const v = [skin.indices[t]!, skin.indices[t + 1]!, skin.indices[t + 2]!];
      if (!v.every((q) => Number.isFinite(near[q]!))) continue;
      if (v.every((q) => isCovered[q])) continue;
      if (v.some((q) => derived.regions[q] === "none")) continue;
      if (!faces.has([...v].sort((x, y) => x - y).join(","))) bare++;
    }
    assert.equal(bare, 0, `${bare} bare skin triangles round the official breast`);
  });
});
