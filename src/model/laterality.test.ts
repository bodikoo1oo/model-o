/**
 * Every bilateral bone, organ and muscle must sit on the labeled side.
 * In MANN-K / Three.js, +X is the person's left.
 *
 * The 20 mm near-midline allowance is an engineering threshold for
 * axial structures whose bbox hugs the mid-sagittal plane (nasal bones,
 * some laryngeal and pharyngeal slips). It is not a published margin.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { parseBodyPartsSkeleton, type SkeletonMeta } from "./bp3d-bones.ts";
import { decodeBodyPartsMuscles, type MusclesMeta, type MuscleCatalogEntry } from "./bp3d-muscles.ts";
import { parseHraOrgans, type OrgansMeta } from "./hra-organs.ts";

const here = dirname(fileURLToPath(import.meta.url));
const publicDir = join(here, "../../public");

const MIDLINE_M = 0.020;
const LIMB_CLEAR_M = 0.008;

function sideOfEnglishOrId(english: string, id: string, explicit?: string | null): "l" | "r" | null {
  if (explicit === "l" || explicit === "r") return explicit;
  const e = `${english} ${id}`.toLowerCase();
  if (/(^|[\s_])left([\s_]|$)/.test(e) || /(?:^|_)l$/.test(id.toLowerCase())) return "l";
  if (/(^|[\s_])right([\s_]|$)/.test(e) || /(?:^|_)r$/.test(id.toLowerCase())) return "r";
  return null;
}

function centroidX(positions: Float32Array, v0: number, verts: number): number {
  let s = 0;
  for (let i = 0; i < verts; i++) s += positions[(v0 + i) * 3];
  return s / verts;
}

function xRange(positions: Float32Array, v0: number, verts: number): { min: number; max: number } {
  let min = Infinity, max = -Infinity;
  for (let i = 0; i < verts; i++) {
    const x = positions[(v0 + i) * 3];
    if (x < min) min = x;
    if (x > max) max = x;
  }
  return { min, max };
}

function isLimbJoint(joint: string | undefined): boolean {
  return !!joint && /^(shoulder|elbow|wrist|hip|knee|ankle|ball)[LR]$/.test(joint);
}

function lateralityFail(
  id: string,
  side: "l" | "r",
  cx: number,
  xr: { min: number; max: number },
  joint?: string,
): string | null {
  const expectedSign = side === "l" ? 1 : -1;
  const onCorrect = cx * expectedSign;
  const limb = isLimbJoint(joint) || Math.abs(cx) > 0.03;
  if (limb) {
    if (onCorrect >= LIMB_CLEAR_M) return null;
    return `${id} (${side}) centroid x=${(cx * 1000).toFixed(1)} mm is not on the labeled side`;
  }
  // Axial / near-midline: pass if the centroid is on the correct side or
  // within the midline band, and the mesh is not entirely contralateral.
  if (onCorrect >= 0) return null;
  if (Math.abs(cx) <= MIDLINE_M) {
    const entirelyWrong = side === "l" ? xr.max < -0.005 : xr.min > 0.005;
    if (!entirelyWrong) return null;
  }
  return `${id} (${side}) centroid x=${(cx * 1000).toFixed(1)} mm is on the contralateral side`;
}

describe("laterality of bilateral structures", () => {
  it("places every sided bone on the labeled side of the mid-sagittal plane", () => {
    const raw = readFileSync(join(publicDir, "bones/skeleton.bin"));
    const meta = JSON.parse(readFileSync(join(publicDir, "bones/skeleton.meta.json"), "utf8")) as SkeletonMeta;
    const bones = parseBodyPartsSkeleton(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength), meta);
    const fails: string[] = [];
    let n = 0;
    for (const bone of bones.catalog) {
      const side = sideOfEnglishOrId(bone.english, bone.fma);
      if (!side) continue;
      n += 1;
      const cx = centroidX(bones.positions, bone.v0, bone.verts);
      const xr = xRange(bones.positions, bone.v0, bone.verts);
      const fail = lateralityFail(bone.english, side, cx, xr);
      if (fail) fails.push(fail);
    }
    assert.ok(n >= 100, `expected many sided bones, got ${n}`);
    assert.equal(fails.length, 0, fails.join("\n"));
  });

  it("places every sided organ on the labeled side of the mid-sagittal plane", () => {
    const raw = readFileSync(join(publicDir, "organs/organs.bin"));
    const meta = JSON.parse(readFileSync(join(publicDir, "organs/organs.meta.json"), "utf8")) as OrgansMeta;
    const organs = parseHraOrgans(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength), meta);
    const fails: string[] = [];
    let n = 0;
    for (const organ of organs.catalog) {
      const side = sideOfEnglishOrId(organ.english ?? organ.id, organ.id);
      if (!side) continue;
      n += 1;
      const cx = centroidX(organs.positions, organ.v0, organ.verts);
      const xr = xRange(organs.positions, organ.v0, organ.verts);
      const fail = lateralityFail(organ.id, side, cx, xr);
      if (fail) fails.push(fail);
    }
    assert.ok(n >= 8, `expected paired organs, got ${n}`);
    assert.equal(fails.length, 0, fails.join("\n"));
  });

  it("places the BodyParts3D stomach on the person's left and the esophagus on the midline", () => {
    const raw = readFileSync(join(publicDir, "organs/viscera.bin"));
    const meta = JSON.parse(readFileSync(join(publicDir, "organs/viscera.meta.json"), "utf8")) as OrgansMeta;
    const viscera = parseHraOrgans(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength), meta);
    const stomach = viscera.catalog.find((o) => o.id === "stomach");
    const esophagus = viscera.catalog.find((o) => o.id === "esophagus");
    assert.ok(stomach && esophagus, "viscera pack should contain stomach and esophagus");
    const stCx = centroidX(viscera.positions, stomach.v0, stomach.verts);
    const esCx = centroidX(viscera.positions, esophagus.v0, esophagus.verts);
    // +X is the person's left. The pylorus may cross the midline; the centroid must not.
    assert.ok(stCx > 0.015, `stomach centroid x=${(stCx * 1000).toFixed(1)} mm is not on the person's left`);
    assert.ok(Math.abs(esCx) <= MIDLINE_M, `esophagus centroid x=${(esCx * 1000).toFixed(1)} mm is off the midline`);
  });

  it("places every sided fat and mammary tissue on the labeled side", () => {
    const raw = readFileSync(join(publicDir, "fat/fat.bin"));
    const meta = JSON.parse(readFileSync(join(publicDir, "fat/fat.meta.json"), "utf8")) as OrgansMeta;
    const fat = parseHraOrgans(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength), meta);
    const fails: string[] = [];
    let n = 0;
    for (const tissue of fat.catalog) {
      const side = sideOfEnglishOrId(tissue.english ?? tissue.id, tissue.id);
      if (!side) continue;
      n += 1;
      const cx = centroidX(fat.positions, tissue.v0, tissue.verts);
      const xr = xRange(fat.positions, tissue.v0, tissue.verts);
      const fail = lateralityFail(tissue.id, side, cx, xr);
      if (fail) fails.push(fail);
    }
    assert.ok(n >= 6, `expected paired breast tissues, got ${n}`);
    assert.equal(fails.length, 0, fails.join("\n"));
  });

  it("places every sided muscle on the labeled side and has flexor pollicis brevis unswapped", async () => {
    const raw = readFileSync(join(publicDir, "muscles/muscles.bin"));
    const meta = JSON.parse(readFileSync(join(publicDir, "muscles/muscles.meta.json"), "utf8")) as MusclesMeta;
    const muscles = await decodeBodyPartsMuscles(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength), meta);
    const fails: string[] = [];
    let n = 0;
    const byId = new Map<string, MuscleCatalogEntry>();
    for (const muscle of muscles.catalog) {
      byId.set(muscle.id, muscle);
      const side = sideOfEnglishOrId(muscle.english, muscle.id, muscle.side);
      if (!side) continue;
      n += 1;
      const cx = centroidX(muscles.positions, muscle.v0, muscle.verts);
      const xr = xRange(muscles.positions, muscle.v0, muscle.verts);
      const fail = lateralityFail(muscle.id, side, cx, xr, muscle.joint);
      if (fail) fails.push(fail);
    }
    assert.ok(n >= 200, `expected many sided muscles, got ${n}`);
    const fpbL = byId.get("flexor_pollicis_brevis_l");
    const fpbR = byId.get("flexor_pollicis_brevis_r");
    assert.ok(fpbL && fpbR, "flexor pollicis brevis pair missing");
    const cxL = centroidX(muscles.positions, fpbL.v0, fpbL.verts);
    const cxR = centroidX(muscles.positions, fpbR.v0, fpbR.verts);
    assert.ok(cxL > 0.05, `flexor_pollicis_brevis_l still on the right (x=${cxL})`);
    assert.ok(cxR < -0.05, `flexor_pollicis_brevis_r still on the left (x=${cxR})`);
    assert.equal(fails.length, 0, fails.join("\n"));
  });
});
