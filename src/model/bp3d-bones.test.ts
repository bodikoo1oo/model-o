import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { ANSUR_STATURE_MM } from "./body.ts";
import { SKIN_BONES } from "./body-skin.ts";
import { parseBodyPartsSkeleton, type SkeletonMeta } from "./bp3d-bones.ts";

const here = dirname(fileURLToPath(import.meta.url));
const binPath = join(here, "../../public/bones/skeleton.bin");
const metaPath = join(here, "../../public/bones/skeleton.meta.json");

describe("BodyParts3D skeleton asset", () => {
  const raw = readFileSync(binPath);
  const meta = JSON.parse(readFileSync(metaPath, "utf8")) as SkeletonMeta;
  const parsed = parseBodyPartsSkeleton(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength), meta);

  it("is a BPS1 mesh at ANSUR stature with a full catalog", () => {
    assert.equal(meta.license, "CC-BY-4.0");
    assert.match(meta.attribution, /BodyParts3D/);
    assert.ok(parsed.catalog.length >= 200 && parsed.catalog.length <= 220, `bones ${parsed.catalog.length}`);
    assert.equal(parsed.catalog.length, meta.bones);
    const height = parsed.ymax - parsed.ymin;
    const stature = ANSUR_STATURE_MM / 1000;
    assert.ok(Math.abs(height - stature) < 0.015, `height ${height} vs ${stature}`);
    assert.ok(parsed.ymin > -0.02 && parsed.ymin < 0.02, `sole ${parsed.ymin}`);
    assert.ok(parsed.positions.length / 3 > 20000, `verts ${parsed.positions.length / 3}`);
    assert.equal(parsed.indices.length % 3, 0);
    let finite = true;
    for (let i = 0; i < parsed.positions.length; i++) if (!Number.isFinite(parsed.positions[i])) finite = false;
    assert.ok(finite, "positions finite");
  });

  it("maps every bone to a valid MANN-K joint and covers the 19-bone graph", () => {
    const covered = new Set<string>();
    for (const bone of parsed.catalog) {
      assert.ok(bone.uk.trim().length > 0, `missing uk for ${bone.english}`);
      assert.ok(bone.latin.trim().length > 0, `missing latin for ${bone.english}`);
      assert.ok(Number.isInteger(bone.jointIndex) && bone.jointIndex >= 0 && bone.jointIndex < SKIN_BONES.length);
      assert.equal(SKIN_BONES[bone.jointIndex], bone.joint, `${bone.english} joint mismatch`);
      assert.ok(bone.verts >= 3 && bone.indices >= 3, `${bone.english} empty`);
      assert.ok(bone.v0 + bone.verts <= parsed.positions.length / 3);
      assert.ok(bone.i0 + bone.indices <= parsed.indices.length);
      let maxI = 0;
      for (let i = 0; i < bone.indices; i++) {
        const idx = parsed.indices[bone.i0 + i];
        if (idx > maxI) maxI = idx;
      }
      assert.ok(maxI < bone.verts, `${bone.english} local index ${maxI} >= ${bone.verts}`);
      covered.add(bone.joint);
    }
    for (const name of SKIN_BONES) {
      assert.ok(covered.has(name), `no meshes parented to ${name}`);
    }
  });

  it("includes the landmark bones under the expected joints", () => {
    const byEn = new Map(parsed.catalog.map((b) => [b.english, b]));
    const expect: Array<[string, string]> = [
      ["left femur", "hipL"],
      ["right femur", "hipR"],
      ["left humerus", "shoulderL"],
      ["right humerus", "shoulderR"],
      ["left ulna", "elbowL"],
      ["right radius", "elbowR"],
      ["left tibia", "kneeL"],
      ["right patella", "kneeR"],
      ["left talus", "ankleL"],
      ["sacrum", "pelvis"],
      ["left hip bone", "pelvis"],
      ["mandible", "head"],
      ["atlas", "neck"],
      ["axis", "neck"],
      ["body of sternum", "thoracic"],
      ["manubrium", "thoracic"],
      ["xiphoid process", "thoracic"],
      ["fifth lumbar vertebra", "lumbar"],
      ["left scaphoid", "wristL"],
      ["right first metatarsal bone", "ballR"],
    ];
    for (const [english, joint] of expect) {
      const bone = byEn.get(english);
      assert.ok(bone, `missing ${english}`);
      assert.equal(bone!.joint, joint, `${english} -> ${bone!.joint}, expected ${joint}`);
    }
  });

  it("records a measured (not invented) source stature and the ANSUR scale", () => {
    assert.ok(Math.abs(meta.source_stature_m - 1.70675) < 1e-4, `source ${meta.source_stature_m}`);
    const expected = (ANSUR_STATURE_MM / 1000) / meta.source_stature_m;
    assert.ok(Math.abs(meta.scale - expected) < 1e-6, `scale ${meta.scale} vs ${expected}`);
    assert.ok(Math.abs(meta.ansur_stature_m - ANSUR_STATURE_MM / 1000) < 1e-6);
  });
});
