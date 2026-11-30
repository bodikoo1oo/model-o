import { describe, it, before } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as THREE from "three";
import { parseMakeHumanSkin, type MakeHumanSkinData } from "./mh-skin.ts";
import { SOFT_BAND, softBandWeight, softenPelvicNormals } from "./skin-shading.ts";
import { DIRECT_DIFFUSE, DIRECT_IRR, FAT_COLOR, createFatMaterial, createGhostPair, createSkinMaterial } from "../components/render-look.ts";

const here = dirname(fileURLToPath(import.meta.url));

describe("skin and fat look (rendering only)", () => {
  let skin: MakeHumanSkinData;
  before(() => {
    const b = readFileSync(join(here, "../../public/skin/female-ansur.bin"));
    skin = parseMakeHumanSkin(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
  });

  it("the wrap-lighting patch still finds its anchors in this three.js build", () => {
    const chunk = THREE.ShaderChunk.lights_physical_pars_fragment;
    assert.ok(chunk.includes(DIRECT_IRR), "RE_Direct_Physical irradiance line moved");
    assert.ok(chunk.includes(DIRECT_DIFFUSE), "RE_Direct_Physical diffuse line moved");
    assert.ok(THREE.ShaderChunk.opaque_fragment !== undefined);
  });

  it("skin is matte warm and opaque; fat is one opaque cream material; ghosts are single-surface", () => {
    const s = createSkinMaterial();
    assert.equal(s.transparent, false);
    assert.equal(s.clearcoat, 0, "clear coat read as plastic");
    assert.ok(s.roughness >= 0.55);
    const hsl = { h: 0, s: 0, l: 0 };
    s.color.getHSL(hsl);
    assert.ok(hsl.h > 0.02 && hsl.h < 0.1, `skin hue ${hsl.h}`);
    const f = createFatMaterial();
    assert.equal(f.transparent, false, "0.88 opacity SAT painted its own back wall as a mosaic (shot b01)");
    assert.equal(f.side, THREE.FrontSide);
    new THREE.Color(FAT_COLOR).getHSL(hsl);
    assert.ok(hsl.s < 0.65, `fat saturation ${hsl.s} (the old 0xe6c07a read as plastic yellow)`);
    for (const kind of ["skin", "fat"] as const) {
      const [pre, col] = createGhostPair(kind);
      assert.equal(pre.colorWrite, false);
      assert.equal(pre.depthWrite, true);
      assert.equal(pre.transparent, true, "pre-pass must run in the transparent list, after opaque inner layers");
      assert.equal(col.depthWrite, false);
      assert.equal(col.depthFunc, THREE.LessEqualDepth);
    }
  });

  it("pelvic softening changes normals only, inside the band, and keeps them unit", () => {
    const out = softenPelvicNormals(skin);
    assert.equal(out.positions, skin.positions, "positions must be the same array (shading only)");
    let changed = 0;
    for (let i = 0; i < skin.positions.length / 3; i++) {
      const y = skin.positions[i * 3 + 1]!;
      const d = Math.hypot(out.normals[i * 3]! - skin.normals[i * 3]!, out.normals[i * 3 + 1]! - skin.normals[i * 3 + 1]!, out.normals[i * 3 + 2]! - skin.normals[i * 3 + 2]!);
      if (softBandWeight(y) === 0) assert.equal(d, 0, `normal changed outside the band at y=${y}`);
      if (d > 1e-4) changed++;
      const l = Math.hypot(out.normals[i * 3]!, out.normals[i * 3 + 1]!, out.normals[i * 3 + 2]!);
      assert.ok(Math.abs(l - 1) < 1e-3);
    }
    assert.ok(changed > 500, `changed ${changed}`);
    assert.ok(SOFT_BAND.y0 < 0.834 && SOFT_BAND.y1 > 0.98, "band spans ANSUR buttock (834 mm) to omphalion waist (980 mm)");
  });

  it("softening lowers the normal jump across edges in the band (the crease reads softer)", () => {
    const out = softenPelvicNormals(skin);
    const jump = (nrm: Float32Array) => {
      let sum = 0, cnt = 0;
      for (let t = 0; t < skin.indices.length; t += 3) {
        const a = skin.indices[t]!, b = skin.indices[t + 1]!;
        const y = skin.positions[a * 3 + 1]!;
        if (softBandWeight(y) < 0.99) continue;
        sum += 1 - (nrm[a * 3]! * nrm[b * 3]! + nrm[a * 3 + 1]! * nrm[b * 3 + 1]! + nrm[a * 3 + 2]! * nrm[b * 3 + 2]!);
        cnt++;
      }
      return sum / cnt;
    };
    const before = jump(skin.normals), after = jump(out.normals);
    console.log(`mean 1−cos between edge normals in band: ${before.toFixed(4)} → ${after.toFixed(4)}`);
    assert.ok(after < before * 0.6);
  });
});
