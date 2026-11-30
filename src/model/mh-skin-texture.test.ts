/**
 * MakeHuman CC0 skin texture overlay (mh-skin-texture.ts), the hairline
 * shade and hair / eye display constants (head-neck-display.ts,
 * mh-head-proxies.ts).
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as THREE from "three";
import { parseMakeHumanSkin } from "./mh-skin.ts";
import { overlayFadeOutside, overlayIndex, parseSkinTexture, toneMatchedColor, type SkinTextureFile } from "./mh-skin-texture.ts";
import {
  COAT_FADE_M,
  HAIR_SHADE_MAX,
  hairlineShade,
  headCoatIndex,
  headCoatMask,
  headSkinOverlayVisible,
} from "./head-neck-display.ts";
import { HAIR_CORE_ALPHA, HAIR_FRINGE_ALPHA, hairFringeMaterial, parseHeadProxies, type HeadProxiesFile } from "./mh-head-proxies.ts";

const here = dirname(fileURLToPath(import.meta.url));
const pub = (rel: string) => join(here, "../../public", rel);
const b = readFileSync(pub("skin/female-ansur.bin"));
const skin = parseMakeHumanSkin(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
const file = JSON.parse(readFileSync(pub("skin/mh-skin-texture.json"), "utf8")) as SkinTextureFile;
const tex = parseSkinTexture(file);
const mask = headCoatMask(skin.positions);

describe("MakeHuman skin texture sidecar", () => {
  it("is CC0, hm08-ordered and covers every skin triangle", () => {
    assert.equal(file.license, "CC0-1.0");
    assert.match(file.source, /young_lightskinned_female_diffuse\.png/);
    assert.ok(file.textureData.startsWith("data:image/webp;base64,"));
    assert.equal(tex.index.length, skin.indices.length); // 26756 triangles, same faces split by UV
    let maxV = 0;
    for (const v of tex.vmap) maxV = Math.max(maxV, v);
    assert.ok(maxV < skin.positions.length / 3);
    for (const u of tex.uv) assert.ok(u >= 0 && u <= 1);
    // Same face set as the shipped skin: every skin vertex is referenced.
    const seen = new Uint8Array(skin.positions.length / 3);
    for (const v of tex.vmap) seen[v] = 1;
    assert.equal(seen.reduce((a, c) => a + c, 0), skin.positions.length / 3);
  });
  it("tone-matched colour maps the neck reference onto the plain skin colour", () => {
    const base = new THREE.Color(0xc7a08f);
    const c = toneMatchedColor(base, tex.toneRef);
    assert.ok(Math.abs(c.r * tex.toneRef[0] - base.r) < 1e-6);
    assert.ok(Math.abs(c.b * tex.toneRef[2] - base.b) < 1e-6);
    // The reference is a skin tone (red > green > blue), not hair or lips.
    assert.ok(tex.toneRef[0] > tex.toneRef[1] && tex.toneRef[1] > tex.toneRef[2]);
  });
});

describe("head/neck overlay region and soft edge", () => {
  const edge = overlayFadeOutside(skin.positions, skin.indices, mask, COAT_FADE_M);
  it("draws every coat face opaque plus a fade band just outside it", () => {
    const coatTris = headCoatIndex(skin.indices, mask).length;
    const drawn = overlayIndex(tex, edge.draw).length;
    assert.ok(drawn > coatTris, `${drawn / 3} drawn vs ${coatTris / 3} coat triangles`);
    assert.equal(overlayIndex(tex, null).length, tex.index.length);
    for (let v = 0; v < mask.length; v++) if (mask[v]) assert.equal(edge.fade[v], 1);
  });
  it(`fades over ${COAT_FADE_M * 1000} mm outside the region; the outermost drawn ring is transparent`, () => {
    let partial = 0, maxD = 0;
    const P = skin.positions;
    for (let v = 0; v < mask.length; v++) {
      if (!edge.draw[v] || mask[v]) continue;
      if (edge.fade[v] > 0.05 && edge.fade[v] < 0.95) partial++;
      // Never drawn far below the neck base (shoulders stay body skin).
      maxD = Math.max(maxD, 1.335 - P[v * 3 + 1]);
    }
    assert.ok(partial > 30, `soft band has ${partial} partial vertices`);
    assert.ok(maxD <= COAT_FADE_M + 0.001, `band reaches ${(maxD * 1000).toFixed(0)} mm below the neck base`);
    for (let t = 0; t < skin.indices.length; t += 3) {
      const ids = [skin.indices[t], skin.indices[t + 1], skin.indices[t + 2]];
      const k = ids.filter((v) => edge.draw[v]).length;
      if (k > 0 && k < 3) for (const v of ids) if (edge.draw[v]) assert.equal(edge.fade[v], 0, "outer ring is transparent");
    }
  });
  it("shows on every opaque head (skin view and coat view), not in the x-ray view", () => {
    const L = (o: object) => ({ skin: false, fat: false, muscles: false, bones: false, internals: false, ...o });
    assert.equal(headSkinOverlayVisible(L({ skin: true })), true);
    assert.equal(headSkinOverlayVisible(L({ skin: true, fat: true, internals: true })), true);
    assert.equal(headSkinOverlayVisible(L({ skin: true, muscles: true, internals: true })), false);
  });
});

describe("hairline and eyes", () => {
  const hair = parseHeadProxies(JSON.parse(readFileSync(pub("skin/head/head-proxies.json"), "utf8")) as HeadProxiesFile).find((p) => p.id === "hair")!;
  const shade = hairlineShade(skin.positions, hair.position);
  it("grades the forehead into the hair: none at the brows, full under the hair, partial between", () => {
    const P = skin.positions;
    let brow = 0, under = 0, between = 0;
    for (let v = 0; v < P.length / 3; v++) {
      const x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2];
      if (Math.abs(x) > 0.03 || z < 0.05) continue;
      if (y > 1.535 && y < 1.555) brow = Math.max(brow, shade[v]);
      if (y > 1.6) under = Math.max(under, shade[v]);
      if (shade[v] > 0.02 && shade[v] < HAIR_SHADE_MAX - 0.02) between++;
    }
    assert.equal(brow, 0, `brow shade ${brow}`);
    assert.ok(Math.abs(under - HAIR_SHADE_MAX) < 1e-6, `under-hair shade ${under}`);
    assert.ok(between >= 2, `${between} graded forehead vertices`);
  });
  it("hair is drawn as an opaque core plus a blended fringe of the official alpha", () => {
    assert.ok(HAIR_FRINGE_ALPHA < 0.1 && HAIR_CORE_ALPHA >= 0.5);
    const core = new THREE.MeshStandardMaterial({ alphaTest: HAIR_CORE_ALPHA });
    const fringe = hairFringeMaterial(core);
    assert.equal(fringe.transparent, true);
    assert.equal(fringe.depthWrite, false);
    assert.equal(fringe.alphaTest, HAIR_FRINGE_ALPHA);
  });
});
