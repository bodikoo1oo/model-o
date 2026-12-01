/**
 * Integration fixes for the head on mannk-polish-int (int-head): hair vs the
 * whole-body skin texture's polygon offset, the head/neck muscle-view
 * backdrop tone and the sternum interior occluder.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as THREE from "three";
import { HAIR_POLYGON_OFFSET, hairFringeMaterial, materialFor } from "./mh-head-proxies.ts";
import { HEAD_BACKDROP_COLOR, HEAD_BACKDROP_EMISSIVE, createHeadBackdropMaterial, isSternumInteriorFma } from "./head-neck-display.ts";
import { LEG_INTERIOR_EMISSIVE_HEX, LEG_INTERIOR_HEX } from "./leg-occluder.ts";
import { CRANIUM_OCCLUDER_FMA, STERNUM_OCCLUDER_FMA, FEMUR_OCCLUDER_FMA } from "./depth-occluders.ts";

const here = dirname(fileURLToPath(import.meta.url));

describe("int-head: hair over the whole-body skin texture", () => {
  it("both hair passes use the skin overlay's polygon offset, so the overlay cannot win at a distance", () => {
    const src = readFileSync(join(here, "mh-skin-texture.ts"), "utf8");
    const factor = Number(/material\.polygonOffsetFactor = (-?\d+)/.exec(src)?.[1]);
    const units = Number(/material\.polygonOffsetUnits = (-?\d+)/.exec(src)?.[1]);
    const core = materialFor("hair", new THREE.Texture());
    const fringe = hairFringeMaterial(core);
    for (const m of [core, fringe]) {
      assert.equal(m.polygonOffset, true);
      assert.equal(m.polygonOffsetFactor, factor);
      assert.equal(m.polygonOffsetUnits, units);
    }
    assert.equal(HAIR_POLYGON_OFFSET, factor);
  });
});

describe("int-head: muscle view", () => {
  it("the head/neck backdrop is the femur interior's deep muscle tone, not grey bone", () => {
    assert.equal(HEAD_BACKDROP_COLOR, LEG_INTERIOR_HEX);
    assert.equal(HEAD_BACKDROP_EMISSIVE, LEG_INTERIOR_EMISSIVE_HEX);
    const m = createHeadBackdropMaterial();
    assert.equal(m.color.getHex(), LEG_INTERIOR_HEX);
    assert.equal(m.emissive.getHex(), LEG_INTERIOR_EMISSIVE_HEX);
    assert.ok(m.polygonOffsetFactor > 0 && m.polygonOffsetUnits > 0, "sits behind the muscles on it");
  });
  it("only the sternum occluder is drawn as interior instead of a depth-only black hole", () => {
    for (const f of STERNUM_OCCLUDER_FMA) assert.equal(isSternumInteriorFma(f), true);
    for (const f of [...CRANIUM_OCCLUDER_FMA, ...FEMUR_OCCLUDER_FMA, null, undefined, "FMA0"]) assert.equal(isSternumInteriorFma(f), false);
  });
});
