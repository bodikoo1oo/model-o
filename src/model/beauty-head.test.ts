/**
 * Beauty pass on the head (int-head): face detail and tone, cornea glint,
 * uneven hairline from the hair texture's own coarse variation, sideburn dip.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as THREE from "three";
import {
  SKIN_FACE_DETAIL,
  SKIN_LID_DETAIL,
  SKIN_LID_EYES,
  skinLidWeight,
  SKIN_FACE_DETAIL_Y,
  SKIN_TEXTURE_DETAIL,
  faceToneRatio,
  skinFaceWeight,
} from "./mh-skin-texture.ts";
import { EYE_CLEARCOAT, EYE_CLEARCOAT_ROUGHNESS, materialFor } from "./mh-head-proxies.ts";
import {
  HAIRLINE_IRREG_LOD,
  HAIRLINE_IRREG_LUM,
  HAIRLINE_IRREG_M,
  HAIRLINE_IRREG_UV,
  HAIRLINE_SIDEBURN_MAX,
  HAIRLINE_SIDEBURN_SIGMA,
  HAIRLINE_SIDEBURN_THETA,
  HAIRLINE_SOFT_M,
  HAIRLINE_THETA_MAX,
  patchHairlineFade,
} from "./hairline.ts";

const here = dirname(fileURLToPath(import.meta.url));
const tex = JSON.parse(readFileSync(join(here, "../../public/skin/mh-skin-texture.json"), "utf8")) as { tone_ref_linear: number[]; tone_ref_body_linear: number[] };

describe("beauty: face skin", () => {
  it("the face keeps 85–100 % of the texture's painted variation, the body stays at its own detail", () => {
    assert.ok(SKIN_FACE_DETAIL >= 0.85 && SKIN_FACE_DETAIL <= 1, `face ${SKIN_FACE_DETAIL}`);
    assert.ok(SKIN_FACE_DETAIL > SKIN_TEXTURE_DETAIL);
  });
  it("detail and tone change smoothly over the neck (no seam): 0 below, 1 above, gentle slope", () => {
    const [y0, y1] = SKIN_FACE_DETAIL_Y;
    assert.ok(y1 - y0 >= 0.05, "spread over ≥ 5 cm");
    assert.equal(skinFaceWeight(y0 - 0.01), 0);
    assert.equal(skinFaceWeight(y1 + 0.01), 1);
    let prev = 0, maxStep = 0;
    for (let y = y0; y <= y1 + 1e-9; y += 0.001) { const w = skinFaceWeight(y); maxStep = Math.max(maxStep, w - prev); assert.ok(w >= prev - 1e-12); prev = w; }
    assert.ok(maxStep < 0.035, `max change per mm ${maxStep}`);
  });
  it("the face is re-normalized by the painted neck mean, so its average equals the trunk's base colour", () => {
    const data = { toneRef: tex.tone_ref_linear as [number, number, number], toneRefBody: tex.tone_ref_body_linear as [number, number, number] };
    const r = faceToneRatio(data, "body");
    for (let c = 0; c < 3; c++) {
      assert.ok(Math.abs(r[c] * data.toneRef[c] - data.toneRefBody[c]) < 1e-9);
      assert.ok(r[c] > 0.8 && r[c] < 1.0, `ratio ${r[c]} (the painted neck is lighter than the body mean)`);
    }
    // Warmer, not paler: green and blue come down more than red.
    assert.ok(r[0] > r[1] && r[0] > r[2]);
    assert.deepEqual(faceToneRatio(data, "neck"), [1, 1, 1]);
  });
});

describe("beauty: eyes", () => {
  it("the eyeball's outer surface carries a clear coat for a cornea glint (no new textures)", () => {
    const m = materialFor("eyes", new THREE.Texture());
    assert.ok(m instanceof THREE.MeshPhysicalMaterial);
    assert.equal((m as THREE.MeshPhysicalMaterial).clearcoat, EYE_CLEARCOAT);
    assert.equal((m as THREE.MeshPhysicalMaterial).clearcoatRoughness, EYE_CLEARCOAT_ROUGHNESS);
    // a small, soft glint: not a glassy streak across the whites
    assert.ok(EYE_CLEARCOAT >= 0.4 && EYE_CLEARCOAT <= 0.6, `clearcoat ${EYE_CLEARCOAT}`);
    assert.ok(EYE_CLEARCOAT_ROUGHNESS >= 0.15 && EYE_CLEARCOAT_ROUGHNESS <= 0.25, `roughness ${EYE_CLEARCOAT_ROUGHNESS}`);
    assert.ok(m.roughness >= 0.3, "the eyeball under the coat stays soft");
  });
});

describe("beauty: hairline", () => {
  const shaderOf = () => {
    const mat = new THREE.MeshStandardMaterial();
    patchHairlineFade(mat, { centre: [0, 1.56, 0.05], phi: new Float32Array(73), thetaMax: HAIRLINE_THETA_MAX });
    const shader = { uniforms: {} as Record<string, { value: unknown }>, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader };
    mat.onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer);
    return shader.fragmentShader;
  };
  it("the edge moves by a few mm (well inside the fade), driven by a coarse mip of the same hair texture", () => {
    assert.ok(HAIRLINE_IRREG_M >= 0.002 && HAIRLINE_IRREG_M <= 0.005, `±${HAIRLINE_IRREG_M}`);
    assert.ok(HAIRLINE_IRREG_M < HAIRLINE_SOFT_M / 4);
    assert.ok(HAIRLINE_IRREG_LOD >= 3 && HAIRLINE_IRREG_LOD <= 5);
    assert.ok(HAIRLINE_IRREG_LUM[0] < HAIRLINE_IRREG_LUM[1]);
    const fs = shaderOf();
    assert.match(fs, /textureLod\(map,/);
    assert.match(fs, new RegExp(`${HAIRLINE_IRREG_LOD.toFixed(1)}\\)`));
  });
  it("the sample row stays inside the opaque cap wing of the official texture over the whole loop", () => {
    const [u0, du, v] = HAIRLINE_IRREG_UV;
    const uLo = u0 - du * HAIRLINE_THETA_MAX, uHi = u0 + du * HAIRLINE_THETA_MAX;
    // ponytail01 diffuse: the left cap wing spans u ≈ 0.06–0.46 at image row 0.4 (v 0.6).
    assert.ok(uLo >= 0.06 && uHi <= 0.4, `u ${uLo}–${uHi}`);
    assert.ok(Math.abs(v - 0.6) < 1e-9);
  });
  it("the sideburn dip is in front of the ear, smooth (≥ 10° wide) and at most a few mm deep", () => {
    assert.ok(HAIRLINE_SIDEBURN_THETA > (70 * Math.PI) / 180 && HAIRLINE_SIDEBURN_THETA < (88 * Math.PI) / 180);
    assert.ok(HAIRLINE_SIDEBURN_SIGMA >= (10 * Math.PI) / 180);
    assert.ok(0.1 * HAIRLINE_SIDEBURN_MAX <= 0.01, "≤ 10 mm at r 0.1 m");
  });
});

describe("eyelid zone detail", () => {
  it("lids sit at ~70–75% detail while the face keeps 95%", () => {
    assert.ok(SKIN_LID_DETAIL >= 0.7 && SKIN_LID_DETAIL <= 0.75, `lid ${SKIN_LID_DETAIL}`);
    assert.ok(SKIN_LID_DETAIL < SKIN_FACE_DETAIL);
  });
  it("mask is full on the lids, zero on cheeks, lips and brow-free skin behind", () => {
    for (const [x, y, z] of SKIN_LID_EYES) {
      assert.equal(skinLidWeight(x, y + 0.008, z + 0.005), 1);
      assert.equal(skinLidWeight(x, y - 0.008, z + 0.005), 1);
      assert.equal(skinLidWeight(x, y - 0.035, z), 0); // cheek
    }
    assert.equal(skinLidWeight(0, 1.445, 0.11), 0); // lips
    assert.equal(skinLidWeight(0.0285, 1.5217, 0.0), 0); // back of head
  });
  it("mask has no edge: smooth, small steps along a line through the eye", () => {
    const [x0, y0, z0] = SKIN_LID_EYES[0];
    let prev = skinLidWeight(x0, y0, z0 + 0.01);
    for (let i = 1; i <= 200; i++) {
      const w = skinLidWeight(x0, y0 - i * 0.0002, z0 + 0.01);
      assert.ok(Math.abs(w - prev) < 0.03, `step ${(w - prev).toFixed(3)} at ${i}`);
      assert.ok(w <= prev + 1e-9);
      prev = w;
    }
    assert.equal(prev, 0);
  });
});
