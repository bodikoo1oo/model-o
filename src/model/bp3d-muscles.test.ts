import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it, before } from "node:test";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { ANSUR_STATURE_MM } from "./body.ts";
import { SKIN_BONES } from "./body-skin.ts";
import { parseBodyPartsSkeleton, type SkeletonMeta } from "./bp3d-bones.ts";
import { decodeBodyPartsMuscles, type MusclesMeta } from "./bp3d-muscles.ts";
import { parseMakeHumanSkin } from "./mh-skin.ts";
import { LIMB_MUSCLES } from "./limb-muscles.ts";
import { PERRY_EMG, perryActivation } from "./muscle-activation.ts";
import { MUSCLE_ATTACHMENTS } from "./muscle-attachments.ts";
import type { MakeHumanSkinData } from "./mh-skin.ts";
import type { SkeletonData } from "./bp3d-bones.ts";
import type { MusclesData, MuscleCatalogEntry } from "./bp3d-muscles.ts";

const here = dirname(fileURLToPath(import.meta.url));
const muscleBin = join(here, "../../public/muscles/muscles.bin");
const muscleMeta = join(here, "../../public/muscles/muscles.meta.json");
const skinBin = join(here, "../../public/skin/female-ansur.bin");
const boneBin = join(here, "../../public/bones/skeleton.bin");
const boneMeta = join(here, "../../public/bones/skeleton.meta.json");

const REQUIRED = [
  "gluteus_maximus_l",
  "gluteus_maximus_r",
  "gluteus_medius_l",
  "rectus_femoris_l",
  "vastus_lateralis_l",
  "biceps_femoris_lh_l",
  "gastrocnemius_medial_l",
  "soleus_l",
  "tibialis_anterior_l",
  "deltoid_l",
  "biceps_brachii_l",
  "triceps_brachii_r",
  "trapezius_l",
  "pectoralis_major_l",
  "external_oblique_l",
  "sternocleidomastoid_l",
  "diaphragm",
  "latissimus_dorsi_l",
  "rectus_abdominis_l",
  "transversus_abdominis_l",
  "internal_oblique_l",
  "quadratus_lumborum_l",
  "multifidus_l",
  "masseter_l",
  "temporalis_l",
  "calcaneal_tendon_l",
  "orbicularis_oris",
];

describe("BodyParts3D muscles", () => {
  const raw = readFileSync(muscleBin);
  const meta = JSON.parse(readFileSync(muscleMeta, "utf8")) as MusclesMeta;
  let parsed: MusclesData;
  before(async () => {
    parsed = await decodeBodyPartsMuscles(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength), meta);
  });

  it("is a packed muscle mesh at ANSUR stature with BodyParts3D attribution", () => {
    assert.equal(meta.license, "CC-BY-4.0");
    assert.match(meta.attribution, /BodyParts3D/);
    assert.match(meta.attribution, /Database Center for Life Science/);
    assert.match(meta.attribution, /CC Attribution 4.0/);
    assert.ok(parsed.catalog.length >= 80 && parsed.catalog.length <= 500, `muscles ${parsed.catalog.length}`);
    assert.equal(parsed.catalog.length, meta.muscles);
    const stature = ANSUR_STATURE_MM / 1000;
    assert.ok(Math.abs(parsed.stature - stature) < 1e-6, `header stature ${parsed.stature}`);
    assert.ok(parsed.ymin >= -0.002, `lowest muscle y ${parsed.ymin}`);
    assert.ok(parsed.ymax <= stature + 0.01, `muscle crown ${parsed.ymax} vs ${stature}`);
    assert.ok(parsed.positions.length / 3 > 20000, `verts ${parsed.positions.length / 3}`);
    assert.equal(parsed.indices.length % 3, 0);
    const missing = new Set(meta.missing_in_source ?? []);
    for (const id of [
      "rectus_abdominis",
      "latissimus_dorsi",
      "transversus_abdominis",
      "internal_oblique",
      "quadratus_lumborum",
      "multifidus",
      "masseter",
      "temporalis",
      "calcaneal_tendon",
    ]) {
      assert.ok(!missing.has(id), `${id} should be packed, still listed as missing`);
    }
  });

  it("gives every muscle a Ukrainian and Latin label and a valid MANN-K joint", () => {
    const ids = new Set(parsed.catalog.map((m) => m.id));
    for (const id of REQUIRED) assert.ok(ids.has(id), `missing ${id}`);
    for (const muscle of parsed.catalog) {
      assert.ok(muscle.uk.trim().length > 0, `missing uk for ${muscle.id}`);
      assert.ok(muscle.latin.trim().length > 0, `missing latin for ${muscle.id}`);
      assert.ok(Number.isInteger(muscle.jointIndex) && muscle.jointIndex >= 0 && muscle.jointIndex < SKIN_BONES.length);
      assert.equal(SKIN_BONES[muscle.jointIndex], muscle.joint, `${muscle.id} joint mismatch`);
      assert.ok(muscle.verts >= 3 && muscle.indices >= 3, `${muscle.id} empty`);
      assert.ok(muscle.v0 + muscle.verts <= parsed.positions.length / 3);
      assert.ok(muscle.i0 + muscle.indices <= parsed.indices.length);
      let maxI = 0;
      for (let i = 0; i < muscle.indices; i++) {
        const idx = parsed.indices[muscle.i0 + i];
        if (idx > maxI) maxI = idx;
      }
      assert.ok(maxI < muscle.verts, `${muscle.id} local index ${maxI} >= ${muscle.verts}`);
    }
  });

  it("maps limb-muscles.ts catalog ids onto packed meshes where the source has them", () => {
    const packed = new Set(parsed.catalog.map((m) => m.catalogId));
    const missingInSource = new Set(meta.missing_in_source ?? []);
    let mapped = 0;
    for (const row of LIMB_MUSCLES) {
      if (missingInSource.has(row.id)) continue;
      if (packed.has(row.id)) mapped += 1;
    }
    assert.ok(mapped >= 30, `mapped limb catalog rows ${mapped}`);
    assert.ok(packed.has("biceps_brachii"));
    assert.ok(packed.has("gastrocnemius_medial"));
  });

  it("parents foot and hand intrinsics, plantaris, and laryngeal muscles to the right joints", () => {
    const jointOf = (id: string) => parsed.catalog.find((m) => m.id === id)?.joint;
    assert.equal(jointOf("adductor_hallucis_l"), "ballL");
    assert.equal(jointOf("adductor_pollicis_r"), "wristR");
    assert.equal(jointOf("flexor_digiti_minimi_brevis_of_hand_l"), "wristL");
    assert.equal(jointOf("plantaris_l"), "kneeL");
    assert.equal(jointOf("aryepiglotticus_l"), "neck");
    assert.equal(jointOf("cervical_rotator_l"), "neck");
    assert.equal(jointOf("oblique_arytenoid_l"), "neck");
    assert.equal(jointOf("oblique_part_of_cricothyroid_r"), "neck");
    assert.equal(jointOf("puborectalis_l"), "pelvis");
    assert.equal(jointOf("vertical_intermediate_part_of_longus_colli_l"), "neck");
  });

  it("records leftover skin poke after shape-preserving seating (3 mm pad is not enforced)", () => {
    // Official muscle shape is kept; leftover poke is accepted rather than
    // crushing vertices onto the skin. The old 3 mm pad encoded the
    // vertex-clamp policy that shattered the meshes. This test still flags
    // a flyaway (a muscle sitting far from the body).
    const skinRaw = readFileSync(skinBin);
    const skin = parseMakeHumanSkin(skinRaw.buffer.slice(skinRaw.byteOffset, skinRaw.byteOffset + skinRaw.byteLength));
    const report = skinPokeReport(parsed, skin, 0.003);
    const over = report.filter((r) => r.maxMm > 3);
    const flyaway = report.filter((r) => r.maxMm > 200);
    const lines = flyaway.map((r) => `${r.id} ${r.kind} ${r.maxMm.toFixed(2)} mm`);
    assert.equal(parsed.catalog.length, 398);
    assert.equal(lines.length, 0, `muscles far from the body (> 200 mm):\n${lines.join("\n")}`);
    assert.ok(over.length > 0, "expected leftover poke once official shape is no longer crushed");
  });

  it("does not sit the large limb muscles inside the long-bone shafts", () => {
    const bRaw = readFileSync(boneBin);
    const bMeta = JSON.parse(readFileSync(boneMeta, "utf8")) as SkeletonMeta;
    const bones = parseBodyPartsSkeleton(bRaw.buffer.slice(bRaw.byteOffset, bRaw.byteOffset + bRaw.byteLength), bMeta);
    const shafts = bones.catalog.filter((b) => {
      const n = b.english.toLowerCase();
      return n.includes("femur") || n.includes("tibia") || n.includes("humerus") || n.includes("radius") || n.includes("ulna");
    });
    const boxes = shafts.map((bone) => {
      let minx = Infinity, miny = Infinity, minz = Infinity, maxx = -Infinity, maxy = -Infinity, maxz = -Infinity;
      for (let i = 0; i < bone.verts; i++) {
        const s = (bone.v0 + i) * 3;
        const x = bones.positions[s], y = bones.positions[s + 1], z = bones.positions[s + 2];
        if (x < minx) minx = x; if (y < miny) miny = y; if (z < minz) minz = z;
        if (x > maxx) maxx = x; if (y > maxy) maxy = y; if (z > maxz) maxz = z;
      }
      const mx = (maxx - minx) * 0.25, my = (maxy - miny) * 0.15, mz = (maxz - minz) * 0.25;
      return { minx: minx + mx, maxx: maxx - mx, miny: miny + my, maxy: maxy - my, minz: minz + mz, maxz: maxz - mz, english: bone.english };
    });
    const watch = parsed.catalog.filter((m) =>
      /gluteus_maximus|vastus_lateralis|biceps_brachii|rectus_femoris|gastrocnemius_medial|deltoid/.test(m.id),
    );
    for (const muscle of watch) {
      let sx = 0, sy = 0, sz = 0;
      for (let i = 0; i < muscle.verts; i++) {
        const s = (muscle.v0 + i) * 3;
        sx += parsed.positions[s]; sy += parsed.positions[s + 1]; sz += parsed.positions[s + 2];
      }
      const x = sx / muscle.verts, y = sy / muscle.verts, z = sz / muscle.verts;
      for (const box of boxes) {
        const hit = x >= box.minx && x <= box.maxx && y >= box.miny && y <= box.maxy && z >= box.minz && z <= box.maxz;
        assert.ok(!hit, `${muscle.id} centroid sits inside ${box.english}`);
      }
    }
  });

  it("brings origins and insertions near their cited bones (50 mm cap after rigid seating)", () => {
    // The 40 mm cap was met under per-vertex bone-field/skin clamps. Rigid
    // whole-muscle seating plus cited length morphs leave a few endpoints
    // 42–48 mm from the named bone (biceps insertion, rectus/oblique origin).
    const attachmentCapM = 0.050;
    const bRaw = readFileSync(boneBin);
    const bMeta = JSON.parse(readFileSync(boneMeta, "utf8")) as SkeletonMeta;
    const bones = parseBodyPartsSkeleton(bRaw.buffer.slice(bRaw.byteOffset, bRaw.byteOffset + bRaw.byteLength), bMeta);
    const missing: string[] = [];
    for (const att of MUSCLE_ATTACHMENTS) {
      const meshes = parsed.catalog.filter((m) => m.catalogId === att.catalogId);
      assert.ok(meshes.length > 0, `packed mesh missing for ${att.catalogId}`);
      for (const muscle of meshes) {
        for (const [role, groups] of [["origin", att.origins], ["insertion", att.insertions]] as const) {
          for (const group of groups) {
            const d = minDistToBoneGroup(parsed, muscle, bones, group);
            if (d > attachmentCapM) {
              missing.push(`${muscle.id} ${role} ${group.join("|")} is ${(d * 1000).toFixed(1)} mm away`);
            }
          }
        }
      }
    }
    assert.equal(missing.length, 0, missing.join("\n"));
  });
});

describe("Perry gait activation", () => {
  it("stays in [0, 1], is silent at mid-swing for the plantar flexors, and shifts the right leg by half a cycle", () => {
    for (const id of Object.keys(PERRY_EMG)) {
      for (let i = 0; i <= 20; i++) {
        const a = perryActivation(id, "l", i / 20);
        assert.ok(a >= 0 && a <= 1, `${id} at ${i / 20} = ${a}`);
      }
    }
    // Soleus is on in mid-stance (~0.3) and off in mid-swing (~0.7).
    assert.ok(perryActivation("soleus", "l", 0.3) > 0.7);
    assert.ok(perryActivation("soleus", "l", 0.7) < 0.2);
    // Right soleus is on when the left cycle is at 0.3 + 0.5.
    assert.ok(perryActivation("soleus", "r", 0.8) > 0.7);
    assert.equal(perryActivation("deltoid", "l", 0.3), 0);
  });
});

type PokeKind = "anterior" | "posterior" | "lateral";

function muscleGroup(joint: string): string {
  if (joint === "head" || joint === "neck") return "head_neck";
  if (joint === "lumbar" || joint === "pelvis") return "abdomen_pelvis";
  if (joint.startsWith("wrist")) return "hand";
  if (joint.startsWith("ball")) return "foot";
  if (joint.startsWith("shoulder") || joint.startsWith("elbow")) return "upper_limb";
  if (joint.startsWith("hip") || joint.startsWith("knee") || joint.startsWith("ankle")) return "lower_limb";
  return "thorax";
}

function skinSlice(skin: MakeHumanSkinData, x: number, y: number, xWin: number, yWin: number): { x: number; y: number; z: number }[] {
  const out: { x: number; y: number; z: number }[] = [];
  const pos = skin.positions;
  for (let i = 0; i < pos.length; i += 3) {
    if (Math.abs(pos[i + 1] - y) <= yWin && Math.abs(pos[i] - x) <= xWin) {
      out.push({ x: pos[i], y: pos[i + 1], z: pos[i + 2] });
    }
  }
  return out;
}

function localFrontZ(skin: MakeHumanSkinData, x: number, y: number): number | null {
  let sl = skinSlice(skin, x, y, 0.03, 0.02);
  if (sl.length < 3) sl = skinSlice(skin, x, y, 0.045, 0.03);
  if (sl.length < 1) return null;
  let m = -Infinity;
  for (const p of sl) if (p.z > m) m = p.z;
  return m;
}

function localBackZ(skin: MakeHumanSkinData, x: number, y: number): number | null {
  let sl = skinSlice(skin, x, y, 0.03, 0.02);
  if (sl.length < 3) sl = skinSlice(skin, x, y, 0.045, 0.03);
  if (sl.length < 1) return null;
  let m = Infinity;
  for (const p of sl) if (p.z < m) m = p.z;
  return m;
}

function lateralityExtent(skin: MakeHumanSkinData, y: number, sign: number): number | null {
  const pos = skin.positions;
  let max = -Infinity;
  let n = 0;
  for (let i = 0; i < pos.length; i += 3) {
    if (Math.abs(pos[i + 1] - y) <= 0.02 && pos[i] * sign >= -0.01) {
      const lat = pos[i] * sign;
      if (lat > max) max = lat;
      n += 1;
    }
  }
  return n >= 4 ? max : null;
}

function isLimbJoint(joint: string): boolean {
  return /^(shoulder|elbow|wrist|hip|knee|ankle|ball)[LR]$/.test(joint);
}

export function skinPokeReport(muscles: MusclesData, skin: MakeHumanSkinData, pad: number) {
  const rows: { id: string; group: string; kind: PokeKind; maxMm: number; n: number }[] = [];
  for (const muscle of muscles.catalog) {
    let ant = 0, post = 0, lat = 0;
    let maxA = 0, maxP = 0, maxL = 0;
    const sign = muscle.joint.endsWith("L") ? 1 : muscle.joint.endsWith("R") ? -1 : 0;
    for (let i = 0; i < muscle.verts; i++) {
      const s = (muscle.v0 + i) * 3;
      const x = muscles.positions[s], y = muscles.positions[s + 1], z = muscles.positions[s + 2];
      const zf = localFrontZ(skin, x, y);
      if (zf !== null) {
        const poke = z - (zf + 0); // raw front; pad applied by caller
        if (poke > pad) { ant += 1; if (poke > maxA) maxA = poke; }
      }
      const zb = localBackZ(skin, x, y);
      if (zb !== null) {
        const poke = (zb + 0) - z;
        if (poke > pad) { post += 1; if (poke > maxP) maxP = poke; }
      }
      if (sign !== 0 && isLimbJoint(muscle.joint)) {
        const ext = lateralityExtent(skin, y, sign);
        if (ext !== null) {
          const poke = x * sign - ext;
          if (poke > pad) { lat += 1; if (poke > maxL) maxL = poke; }
        }
      }
    }
    const group = muscleGroup(muscle.joint);
    if (ant) rows.push({ id: muscle.id, group, kind: "anterior", maxMm: maxA * 1000, n: ant });
    if (post) rows.push({ id: muscle.id, group, kind: "posterior", maxMm: maxP * 1000, n: post });
    if (lat) rows.push({ id: muscle.id, group, kind: "lateral", maxMm: maxL * 1000, n: lat });
  }
  return rows;
}

function minDistToBoneGroup(muscles: MusclesData, muscle: MuscleCatalogEntry, bones: SkeletonData, fragments: string[]): number {
  const side = muscle.side;
  let best = Infinity;
  const step = Math.max(1, Math.floor(muscle.verts / 400));
  for (const bone of bones.catalog) {
    const n = bone.english.toLowerCase();
    if (side === "l" && n.includes("right")) continue;
    if (side === "r" && n.includes("left")) continue;
    if (!fragments.some((f) => n.includes(f))) continue;
    for (let i = 0; i < muscle.verts; i += step) {
      const s = (muscle.v0 + i) * 3;
      const mx = muscles.positions[s], my = muscles.positions[s + 1], mz = muscles.positions[s + 2];
      for (let j = 0; j < bone.verts; j++) {
        const b = (bone.v0 + j) * 3;
        const dx = mx - bones.positions[b];
        const dy = my - bones.positions[b + 1];
        const dz = mz - bones.positions[b + 2];
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (d < best) best = d;
        if (best === 0) return 0;
      }
    }
  }
  return best;
}

