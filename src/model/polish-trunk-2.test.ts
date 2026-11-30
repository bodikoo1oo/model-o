/**
 * polish-trunk round 2: floor grid anti-aliasing, the derived-SAT blend
 * beside official breast tissue, and the faint bare-skin ghost rim.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { FLOOR_GRID, gridFade, lineCoverage } from "../components/floor-grid.ts";
import { OFFICIAL_FAT_BLEND_M, OFFICIAL_TUCK_M, OFFICIAL_TUCK_MAX_M, SAT_CLEARANCE_M, officialBlendCap, officialTuckInset } from "./derived-sat.ts";
import { createGhostPair } from "../components/render-look.ts";
import { GHOST, GHOST_BARE, bareSkinWeights, fresnelAlpha, presetLayers, viewLook } from "./view-look.ts";
import type { Layers } from "./store.ts";

const L = (on: Partial<Layers>): Layers => ({ ...presetLayers("body"), skin: false, ...on });

describe("floor grid", () => {
  it("draws ~1 px anti-aliased lines and fades before they can alias", () => {
    // On a line, full coverage; half a cell away, none.
    assert.equal(lineCoverage(3, 0.01), 1);
    assert.equal(lineCoverage(3.5, 0.01), 0);
    // Coverage falls off over about one pixel (du = cells per pixel).
    assert.ok(lineCoverage(3 + 0.01, 0.01) > 0.4 && lineCoverage(3 + 0.03, 0.01) === 0);
    // Near the feet, lines show; at the horizon (a pixel spans many cells) they are gone.
    assert.equal(gridFade(0.5, 0.005), 1);
    assert.equal(gridFade(0.5, FLOOR_GRID.aliasEnd), 0);
    assert.equal(gridFade(FLOOR_GRID.fadeEnd, 0.005), 0);
    assert.ok(FLOOR_GRID.opacity <= 0.6);
  });
});

describe("derived SAT beside official breast tissue", () => {
  it("tapers to zero at contact and keeps the SAT clearance from the official shell", () => {
    const cap = 0.0075;
    assert.equal(officialBlendCap(cap, 0), 0);
    assert.equal(officialBlendCap(cap, SAT_CLEARANCE_M), 0);
    assert.equal(officialBlendCap(cap, OFFICIAL_FAT_BLEND_M), cap);
    assert.equal(officialBlendCap(cap, Infinity), cap);
    let prev = -1;
    for (let d = 0; d <= OFFICIAL_FAT_BLEND_M; d += 0.0005) {
      const c = officialBlendCap(cap, d);
      assert.ok(c >= prev - 1e-12, "monotone");
      assert.ok(c <= Math.max(0, d - SAT_CLEARANCE_M) + 1e-12, "never closer than the clearance");
      prev = c;
    }
  });

  it("dives onto the official surface at contact, 0.6 mm under skin at the blend edge, never a deep wall", () => {
    assert.ok(Math.abs(officialTuckInset(0.004, 0) - (0.004 - OFFICIAL_TUCK_M)) < 1e-9);
    assert.ok(Math.abs(officialTuckInset(0.004, OFFICIAL_FAT_BLEND_M) - 0.0006) < 1e-9);
    assert.equal(officialTuckInset(0.03, 0), OFFICIAL_TUCK_MAX_M);
    assert.ok(officialTuckInset(0.0001, 0) >= 0.0006, "never above the usual inset");
  });
});

describe("bare-skin ghost rim", () => {
  it("is on only for skin ghosted over fat alone", () => {
    assert.equal(viewLook(L({ skin: true, fat: true })).bareSkinGhost, true);
    assert.equal(viewLook(L({ skin: true })).bareSkinGhost, false);
    assert.equal(viewLook(L({ skin: true, fat: true, muscles: true })).bareSkinGhost, false);
    assert.equal(viewLook(L({ skin: true, bones: true })).bareSkinGhost, false);
    assert.equal(viewLook(L({ fat: true })).bareSkinGhost, false);
  });

  it("is fainter than the full ghost and clear face-on", () => {
    for (const ndv of [0, 0.2, 0.5, 1]) assert.ok(fresnelAlpha(ndv, GHOST_BARE) <= fresnelAlpha(ndv, GHOST.skin));
    assert.equal(fresnelAlpha(1, GHOST_BARE), 0);
    assert.ok(fresnelAlpha(0, GHOST_BARE) <= 0.2);
    assert.ok(new THREE.Color(GHOST_BARE.color).getHSL({ h: 0, s: 0, l: 0 }, THREE.SRGBColorSpace).l > 0.75, "light rim, not a dark fill");
  });

  it("weights bare regions 1, covered ones 0, with a soft edge between", () => {
    // A strip of 6 triangles: verts 0..7, first two columns bare.
    const regions = ["none", "none", "none", "none", "abdomen", "abdomen", "abdomen", "abdomen"];
    const idx = [0, 1, 2, 1, 3, 2, 2, 3, 4, 3, 5, 4, 4, 5, 6, 5, 7, 6];
    const w = bareSkinWeights(regions, idx, 1);
    assert.ok(w[0]! > 0.9 && w[7]! < 0.1);
    assert.ok(w[3]! > w[4]! && w[4]! > 0 && w[4]! < 1);
    for (const v of w) assert.ok(v >= 0 && v <= 1);
  });

  it("patches the skin ghost shader (and only the skin one) in this three.js build", () => {
    for (const kind of ["skin", "fat"] as const) {
      const [, color] = createGhostPair(kind);
      const shader = {
        uniforms: {} as Record<string, unknown>,
        vertexShader: THREE.ShaderLib.physical.vertexShader,
        fragmentShader: THREE.ShaderLib.physical.fragmentShader,
      };
      color.onBeforeCompile(shader as never, undefined as never);
      assert.ok(shader.fragmentShader.includes("float ghostF"), "opaque_fragment anchor moved");
      assert.equal(shader.vertexShader.includes("vBare = aBare"), kind === "skin");
      assert.equal(shader.fragmentShader.includes("bareW"), kind === "skin");
    }
  });
});
