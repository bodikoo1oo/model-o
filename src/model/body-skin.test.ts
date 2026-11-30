import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ANSUR_STATURE_MM,
  BREADTH,
  CALCANEUS,
  DORSAL_ARCH_MM,
  ELBOW_BREADTH_MM,
  FEMUR_CONDYLE_MM,
  FOOT_LENGTH_MM,
  BALL_FOOT_MM,
  GIRTH,
  HALLUX_ABD_DEG,
  HEAD_NECK_MM,
  INTERNIPPLE_MM,
  MALLEOLUS_MM,
  NAC,
  PALM_MM,
  circRadiusM,
  ellipseDepthMm,
  sphereRadiusM,
  statureScale,
} from "./body.ts";
import { buildBodySkinGeometry, restLandmarks, type BodySkinMeasures } from "./body-skin.ts";

function ansurMeasures(): BodySkinMeasures {
  const scale = statureScale(ANSUR_STATURE_MM);
  const seg = (mm: number) => (mm * scale) / 1000;
  const len = {
    head: seg(200.2),
    up: seg(142.5),
    mid: seg(205.3),
    pelvis: seg(181.5),
    uarm: seg(275.1),
    farm: seg(264.3),
    hand: seg(78),
    thigh: seg(368.5),
    shank: seg(432.3),
    foot: seg(228.3),
  };
  const rHead = circRadiusM(GIRTH.headMm);
  const hipBreadth = BREADTH.hipMm / 1000;
  const footH = MALLEOLUS_MM / 1000;
  const hipY = footH + len.shank + len.thigh;
  return {
    hipY,
    len,
    rHead,
    rNeck: circRadiusM(GIRTH.neckMm),
    rChest: circRadiusM(GIRTH.chestMm),
    rWaist: circRadiusM(GIRTH.waistMm),
    rThigh: circRadiusM(GIRTH.thighMm),
    rThighLow: circRadiusM(GIRTH.thighDistalMm),
    rCalf: circRadiusM(GIRTH.calfMm),
    rAnkle: circRadiusM(GIRTH.ankleMm),
    rBiceps: circRadiusM(GIRTH.bicepsMm),
    rFore: circRadiusM(GIRTH.forearmMm),
    rWrist: circRadiusM(GIRTH.wristMm),
    hipBreadth,
    hipDepth: ellipseDepthMm(BREADTH.hipMm, GIRTH.buttockMm) / 1000,
    shoulderX: BREADTH.biacromialMm / 2000,
    hipX: BREADTH.bicristalMm / 2000,
    handW: BREADTH.handMm / 1000,
    footW: BREADTH.footMm / 1000,
    heelW: BREADTH.heelMm / 1000,
    palm: PALM_MM / 1000,
    footH,
    neckLen: Math.max(HEAD_NECK_MM / 1000 - rHead * 2, 0.04),
    rShoulder: BREADTH.bideltoidMm / 2000,
    bustR: sphereRadiusM(561),
    breastRightR: sphereRadiusM(567),
    nipX: INTERNIPPLE_MM / 2000,
    areolaR: NAC.areolaMm / 2000,
    heelBack: CALCANEUS.lengthMm / 1000,
    calcH: CALCANEUS.heightMm / 1000,
    archH: DORSAL_ARCH_MM / 1000,
    footLen: FOOT_LENGTH_MM / 1000,
    ballAt: Math.min(BALL_FOOT_MM / 1000, FOOT_LENGTH_MM / 1000 - 0.02),
    elbowBreadth: ELBOW_BREADTH_MM / 1000,
    kneeR: FEMUR_CONDYLE_MM / 2000,
    halluxAbdDeg: HALLUX_ABD_DEG,
  };
}

describe("procedural body skin", () => {
  const m = ansurMeasures();

  it("rest landmarks follow the ANSUR / de Leva segment chain", () => {
    const lm = restLandmarks(m);
    const stature = ANSUR_STATURE_MM / 1000;
    assert.ok(lm.head.y < stature + 0.05, `head ${lm.head.y} above stature ${stature}`);
    assert.ok(lm.head.y > stature * 0.75);
    assert.ok(Math.abs(lm.shoulderL.x + lm.shoulderR.x) < 1e-9);
    assert.ok(lm.ankleL.y > -0.02 && lm.ankleL.y < 0.12);
  });

  it("builds a watertight-looking mesh with unit skin weights and a human-sized bbox", () => {
    const data = buildBodySkinGeometry(m, 0.016);
    const n = data.positions.length / 3;
    assert.ok(n > 2000, `too few verts ${n}`);
    assert.equal(data.indices.length % 3, 0);
    assert.ok(data.indices.length / 3 > 4000);
    const box = data.bbox;
    const height = box.max.y - box.min.y;
    const stature = ANSUR_STATURE_MM / 1000;
    assert.ok(height > stature * 0.88 && height < stature * 1.12, `height ${height} vs stature ${stature}`);
    assert.ok(box.min.y > -0.05 && box.min.y < 0.05, `sole y ${box.min.y}`);
    // Should be wider at the shoulders/hips than a stick, and shallower than it is tall.
    assert.ok(box.max.x - box.min.x > 0.35);
    assert.ok(box.max.z - box.min.z > 0.18);
    assert.ok(box.max.z - box.min.z < 0.7);
    for (let i = 0; i < n; i++) {
      const sum = data.skinWeight[i * 4] + data.skinWeight[i * 4 + 1] + data.skinWeight[i * 4 + 2] + data.skinWeight[i * 4 + 3];
      assert.ok(Math.abs(sum - 1) < 0.02, `weights ${sum} at ${i}`);
      for (let k = 0; k < 4; k++) {
        const id = data.skinIndex[i * 4 + k];
        assert.ok(id >= 0 && id < 19);
        const nx = data.normals[i * 3];
        const ny = data.normals[i * 3 + 1];
        const nz = data.normals[i * 3 + 2];
        const L = Math.hypot(nx, ny, nz);
        if (k === 0) assert.ok(L > 0.2 && Number.isFinite(L));
      }
    }
  });
});
