/**
 * From a posterior view the HRA eyes must be hidden by official cranial
 * vault bones (shot 164 leaked sclera through the empty cranium).
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseBodyPartsSkeleton, type SkeletonMeta } from "./bp3d-bones.ts";
import { isLegInteriorOccluderFma } from "./leg-occluder.ts";
import { parseHraOrgans, type OrgansMeta } from "./hra-organs.ts";
import { applyEyeTranslation, computeEyeSeats } from "./hra-eye-seat.ts";
import {
  backViewZBuffer,
  isOccludedFromBack,
  CRANIUM_OCCLUDER_FMA,
  isDepthOccluderFma,
  occluderMode,
} from "./depth-occluders.ts";

const here = dirname(fileURLToPath(import.meta.url));
const publicDir = join(here, "../../public");

describe("back-view head occlusion", () => {
  it("marks official cranial, sternal and femoral FMA ids as occluders", () => {
    assert.ok(isDepthOccluderFma("FMA52735"));
    assert.ok(isDepthOccluderFma("FMA7486"));
    assert.ok(isDepthOccluderFma("FMA24475"));
    assert.equal(isDepthOccluderFma("FMA24478"), false); // tibia is not an occluder
  });

  it("uses depth-only occluders only in muscle-only views, and bone colour for the skull when skin or fat is on", () => {
    const base = { musclesOn: true, bonesOn: false, skinOn: false, fatOn: false, fma: "FMA52735" };
    assert.equal(occluderMode(base), "depth");
    // Femur keeps its occluder in muscle views; it is drawn in muscle tone
    // (leg-occluder.ts), so the hand's tendon gaps show no black slivers.
    assert.equal(occluderMode({ ...base, fma: "FMA24475" }), "depth");
    assert.equal(isLegInteriorOccluderFma("FMA24475"), true);
    assert.equal(isLegInteriorOccluderFma("FMA52735"), false);
    assert.equal(occluderMode({ ...base, skinOn: true }), "boneColor");
    assert.equal(occluderMode({ ...base, fatOn: true }), "boneColor");
    assert.equal(occluderMode({ ...base, skinOn: true, fma: "FMA24475" }), "off");
    assert.equal(occluderMode({ ...base, skinOn: true, fma: "FMA7486" }), "off");
    assert.equal(occluderMode({ ...base, bonesOn: true, skinOn: true }), "off");
    assert.equal(occluderMode({ ...base, musclesOn: false }), "off");
  });

  it("hides every seated HRA eye vertex behind the official cranial vault from the back", () => {
    const bRaw = readFileSync(join(publicDir, "bones/skeleton.bin"));
    const bMeta = JSON.parse(readFileSync(join(publicDir, "bones/skeleton.meta.json"), "utf8")) as SkeletonMeta;
    const bones = parseBodyPartsSkeleton(
      bRaw.buffer.slice(bRaw.byteOffset, bRaw.byteOffset + bRaw.byteLength),
      bMeta,
    );
    const oRaw = readFileSync(join(publicDir, "organs/organs.bin"));
    const oMeta = JSON.parse(readFileSync(join(publicDir, "organs/organs.meta.json"), "utf8")) as OrgansMeta;
    const organs = parseHraOrgans(
      oRaw.buffer.slice(oRaw.byteOffset, oRaw.byteOffset + oRaw.byteLength),
      oMeta,
    );
    const { seats } = computeEyeSeats(organs, bones);
    const seatedPos = new Float32Array(organs.positions);
    for (const s of seats) {
      const organ = organs.catalog.find((c) => c.id === s.id)!;
      applyEyeTranslation(seatedPos, organ, s.translation);
    }

    const cranium = bones.catalog.filter((b) => (CRANIUM_OCCLUDER_FMA as readonly string[]).includes(b.fma));
    assert.ok(cranium.length >= 7, `expected the official vault bones, got ${cranium.length}`);

    // Pack selected triangles into a compact index/position pair.
    let nIdx = 0;
    for (const b of cranium) nIdx += b.indices;
    const idx = new Uint32Array(nIdx);
    const pos = bones.positions;
    // Indices in the skeleton pack are local to each bone (offset v0).
    let w = 0;
    const packedPos: number[] = [];
    const packedIdx: number[] = [];
    let vBase = 0;
    for (const b of cranium) {
      for (let i = 0; i < b.verts; i++) {
        const s = (b.v0 + i) * 3;
        packedPos.push(pos[s]!, pos[s + 1]!, pos[s + 2]!);
      }
      for (let i = 0; i < b.indices; i++) {
        packedIdx.push(vBase + bones.indices[b.i0 + i]!);
      }
      vBase += b.verts;
      w += b.indices;
    }
    void w;
    const buf = backViewZBuffer(new Float32Array(packedPos), new Uint32Array(packedIdx), 0.004);

    let seen = 0, hidden = 0, leaked = 0;
    const leaks: string[] = [];
    for (const id of ["eye_l", "eye_r"] as const) {
      const eye = organs.catalog.find((o) => o.id === id);
      assert.ok(eye, id);
      for (let i = 0; i < eye!.verts; i++) {
        const s = (eye!.v0 + i) * 3;
        const x = seatedPos[s]!, y = seatedPos[s + 1]!, z = seatedPos[s + 2]!;
        seen += 1;
        if (isOccludedFromBack(x, y, z, buf, 2)) hidden += 1;
        else {
          leaked += 1;
          if (leaks.length < 8) leaks.push(`${id} x=${(x * 1000).toFixed(1)} y=${(y * 1000).toFixed(1)} z=${(z * 1000).toFixed(1)}`);
        }
      }
    }
    console.log(`back-view eyes: ${hidden}/${seen} occluded, leaked ${leaked}`);
    assert.ok(
      leaked === 0,
      `eye vertices visible from the back (${leaked}/${seen}):\n${leaks.join("\n")}`,
    );
  });
});
