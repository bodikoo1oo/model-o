/**
 * Trunk stage 2 (int-trunk): fat-layer coverage and display-look guards.
 * Sources as in derived-sat.ts / leg-skin-backing.ts; no new tissue.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it, before } from "node:test";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as THREE from "three";
import { parseMakeHumanSkin } from "./mh-skin.ts";
import { decodeBodyPartsMuscles, type MusclesMeta } from "./bp3d-muscles.ts";
import { parseHraOrgans, type OrgansMeta } from "./hra-organs.ts";
import { parseBodyPartsSkeleton, type SkeletonMeta } from "./bp3d-bones.ts";
import { followHeadMuscles, type HeadFollow } from "./head-follow.ts";
import { seatMusclesInsideEnvelope } from "./muscle-envelope.ts";
import { buildDerivedSat, type DerivedSatMesh } from "./derived-sat.ts";
import { buildLegSkinBacking } from "./leg-skin-backing.ts";
import { SKIN_BODY_TEXTURE_DETAIL, SKIN_TEXTURE_DETAIL } from "./mh-skin-texture.ts";
import { GHOST } from "./view-look.ts";
import { HIP_FAIR_ITERATIONS } from "./hip-fairing.ts";

const pub = join(dirname(fileURLToPath(import.meta.url)), "../../public");
const ab = (p: string) => { const r = readFileSync(join(pub, p)); return r.buffer.slice(r.byteOffset, r.byteOffset + r.byteLength); };

describe("trunk stage 2: derived SAT outer sheet", () => {
  let skin: ReturnType<typeof parseMakeHumanSkin>;
  let d: DerivedSatMesh;
  before(async () => {
    skin = parseMakeHumanSkin(ab("skin/female-ansur.bin"));
    const raw = await decodeBodyPartsMuscles(ab("muscles/muscles.bin"), JSON.parse(readFileSync(join(pub, "muscles/muscles.meta.json"), "utf8")) as MusclesMeta);
    const followed = followHeadMuscles(raw, JSON.parse(readFileSync(join(pub, "bones/head-follow.json"), "utf8")) as HeadFollow);
    const fat = parseHraOrgans(ab("fat/fat.bin"), JSON.parse(readFileSync(join(pub, "fat/fat.meta.json"), "utf8")) as OrgansMeta);
    const { muscles } = seatMusclesInsideEnvelope(followed, skin, fat);
    const bones = parseBodyPartsSkeleton(ab("bones/skeleton.bin"), JSON.parse(readFileSync(join(pub, "bones/skeleton.meta.json"), "utf8")) as SkeletonMeta);
    d = buildDerivedSat({ skin, muscles, bones, officialFat: fat });
  });

  it("closes the surface where SAT is 0 (sternum, spine, scapula, sacrum): every covered triangle is drawn except under the official breast", () => {
    const n = d.skinVerts;
    const drawn = new Set<string>();
    for (let t = 0; t < d.indices.length; t += 3) {
      const a = d.indices[t]!, b = d.indices[t + 1]!, c = d.indices[t + 2]!;
      if (a < n && b < n && c < n) drawn.add([a, b, c].sort((x, y) => x - y).join(","));
    }
    let covered = 0, hit = 0, zeroCovered = 0, zeroHit = 0, outside = 0;
    for (let t = 0; t < skin.indices.length; t += 3) {
      const v = [skin.indices[t]!, skin.indices[t + 1]!, skin.indices[t + 2]!];
      if (!v.every((i) => d.cover[i]! >= 0.5)) continue;
      covered++;
      const k = [...v].sort((x, y) => x - y).join(",");
      const on = drawn.has(k);
      if (on) hit++;
      else {
        // Columns owned by the official HRA breast shell are left to it.
        const P = skin.positions;
        const inBreast = v.every((i) => P[i * 3 + 1]! > 1.0 && P[i * 3 + 1]! < 1.42 && Math.abs(P[i * 3]!) < 0.2 && P[i * 3 + 2]! > 0.03);
        if (!inBreast) outside++;
      }
      if (v.every((i) => d.thickness[i]! <= 0)) { zeroCovered++; if (on) zeroHit++; }
    }
    console.log(`covered ${hit}/${covered}; zero-thickness covered ${zeroHit}/${zeroCovered}; missing outside breast ${outside}`);
    assert.ok(zeroHit > 300, `zero-thickness triangles drawn ${zeroHit}`);
    assert.equal(outside, 0, `${outside} covered triangles missing outside the breast`);
  });

  it("clips the sheet edge on the coverage iso-line (cut vertices between their edge ends)", () => {
    const n = d.skinVerts;
    const extra = d.positions.length / 3 - 2 * n;
    assert.ok(extra > 0 && extra % 2 === 0, `extra ${extra}`);
    const m = extra / 2;
    for (let c = 0; c < m; c++) {
      const s = (2 * n + c) * 3;
      assert.ok([0, 1, 2].every((k) => Number.isFinite(d.positions[s + k]!)));
    }
    for (let i = 0; i < n; i++) assert.ok(d.cover[i]! >= 0 && d.cover[i]! <= 1);
  });

  it("draws the leg skin backing only where the sheet is absent (no z-fight with fat)", () => {
    const cov = d.cover.map((c) => (c >= 0.5 ? 1 : 0));
    const back = buildLegSkinBacking(skin, cov);
    assert.ok(back.triangles > 0);
    assert.ok(back.triangles < buildLegSkinBacking(skin, d.thickness).triangles, "fewer backing triangles than the old thickness rule");
  });
});

describe("trunk stage 2: look parameters", () => {
  it("evens the body skin texture below the neck, face keeps its detail", () => {
    assert.ok(SKIN_BODY_TEXTURE_DETAIL > 0.3 && SKIN_BODY_TEXTURE_DETAIL < SKIN_TEXTURE_DETAIL);
  });
  it("draws the x-ray skin ghost as a light rim, not a brown halo", () => {
    assert.ok(GHOST.skin.lightMix >= 0.3 && GHOST.skin.lightMix <= 0.7);
    assert.ok(new THREE.Color(GHOST.skin.rimColor).getHSL({ h: 0, s: 0, l: 0 }, THREE.SRGBColorSpace).l > 0.75);
  });
  it("does not fair the rebuilt asset at display time (the step is fixed in the build)", () => {
    assert.equal(HIP_FAIR_ITERATIONS, 0);
  });
});
