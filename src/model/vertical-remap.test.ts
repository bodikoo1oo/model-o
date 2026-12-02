import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";
import {
  HIP_RAISE_M, ILIOCRISTALE_TARGET_Y, ILIOCRISTALE_Y, KNEE_Y, SUPRASTERNALE_Y,
  CHESTHEIGHT_Y, HIP_JOINT_Y, BLEND_H, BREAST_Y0, BREAST_Y1, BREAST_DELTA, dMapY,
  isArmBone, isArmMuscle, isGirdleBone, isPelvisBone, invMapY, mapY,
  applyDisplayVerticalRemap, dSmoothBandWeight, dSmoothPinWeight, D_SMOOTH_Y0, D_SMOOTH_Y1,
} from "./vertical-remap.ts";

const json = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "vertical-remap.json"), "utf8"));

describe("vertical remap field", () => {
  it("matches vertical-remap.json (the shared constants file)", () => {
    assert.equal(KNEE_Y, json.knee);
    assert.equal(HIP_JOINT_Y, json.hip_joint);
    assert.equal(ILIOCRISTALE_Y, json.iliocristale);
    assert.equal(SUPRASTERNALE_Y, json.suprasternale);
    assert.equal(CHESTHEIGHT_Y, json.chestheight);
    assert.equal(ILIOCRISTALE_TARGET_Y, json.iliocristale_target);
    assert.equal(HIP_RAISE_M, json.delta);
    assert.equal(BLEND_H, json.blend_h);
    assert.equal(BREAST_Y0, json.breast_lo);
    assert.equal(BREAST_Y1, json.breast_hi);
    assert.equal(BREAST_DELTA, json.breast_delta);
  });

  it("holds the feet, knees, suprasternale and crown; raises iliocristale to the ANSUR II mean", () => {
    assert.equal(mapY(0), 0);
    assert.equal(mapY(KNEE_Y), KNEE_Y);
    assert.ok(Math.abs(mapY(HIP_JOINT_Y) - (HIP_JOINT_Y + HIP_RAISE_M)) < 1e-12);
    assert.ok(Math.abs(mapY(ILIOCRISTALE_Y) - ILIOCRISTALE_TARGET_Y) < 1e-12);
    assert.equal(mapY(SUPRASTERNALE_Y), SUPRASTERNALE_Y);
    assert.equal(mapY(1.62843), 1.62843);
  });

  it("is monotone and continuous at the knots", () => {
    let prev = mapY(0);
    for (let y = 0; y <= 1.63; y += 0.0005) {
      const m = mapY(y);
      assert.ok(m + 1e-12 >= prev, `not monotone at ${y}`);
      prev = m;
    }
    for (const y of [KNEE_Y, HIP_JOINT_Y, ILIOCRISTALE_Y, SUPRASTERNALE_Y, BREAST_Y0, BREAST_Y1]) {
      assert.ok(Math.abs(mapY(y - 1e-9) - mapY(y + 1e-9)) < 1e-8, `jump at ${y}`);
    }
  });

  it("is C1: d(mapY)/dy is continuous at the knots and throughout the bust band", () => {
    const h = 1e-5;
    for (const y of [KNEE_Y, KNEE_Y + BLEND_H, HIP_JOINT_Y + BLEND_H, HIP_JOINT_Y, ILIOCRISTALE_Y, BREAST_Y0, BREAST_Y1, SUPRASTERNALE_Y]) {
      const sl = dMapY(y - h), sr = dMapY(y + h);
      assert.ok(Math.abs(sl - sr) < 0.02, `slope jump ${sl.toFixed(4)} vs ${sr.toFixed(4)} at y=${y}`);
    }
    // Rigid / identity on the bust band: slope 1, same Δ for every vertex.
    for (let y = BREAST_Y0; y <= BREAST_Y1; y += 0.002) {
      assert.ok(Math.abs(dMapY(y) - 1) < 1e-9, `breast slope ${dMapY(y)} at ${y}`);
      assert.ok(Math.abs(mapY(y) - (y + BREAST_DELTA)) < 1e-12);
    }
  });


  it("agrees with scripts/vertical_remap.py on a dense grid", () => {
    const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
    const py = execFileSync(
      "python3",
      ["-c", "import json,sys; sys.path.insert(0,'scripts'); from vertical_remap import map_y; print(json.dumps([map_y(i/2000) for i in range(0,3301)]))"],
      { cwd: root, encoding: "utf8" },
    );
    const theirs: number[] = JSON.parse(py);
    for (let i = 0; i < theirs.length; i++) {
      const y = i / 2000;
      const d = Math.abs(mapY(y) - theirs[i]!);
      assert.ok(d < 1e-12, `py/ts diverge at y=${y}: ${d}`);
    }
  });
  it("invMapY is the inverse of mapY, including at the knots", () => {
    for (const y of [0, KNEE_Y, KNEE_Y + BLEND_H, (KNEE_Y + HIP_JOINT_Y) / 2, HIP_JOINT_Y + BLEND_H, HIP_JOINT_Y, 0.9, ILIOCRISTALE_Y, 1.05, BREAST_Y0, CHESTHEIGHT_Y, BREAST_Y1, SUPRASTERNALE_Y, 1.62843]) {
      assert.ok(Math.abs(invMapY(mapY(y)) - y) < 1e-10, `inv(map(${y})) got ${invMapY(mapY(y))}`);
    }
    assert.ok(isPelvisBone("left hip bone") && isPelvisBone("sacrum") && isPelvisBone("coccyx"));
    assert.ok(!isPelvisBone("left femur") && !isPelvisBone("fifth lumbar vertebra"));
  });

  it("skips hanging-arm bones and muscles, not the thigh or trapezius", () => {
    assert.ok(isArmBone("left humerus"));
    assert.ok(isArmBone("right scaphoid"));
    assert.ok(!isArmBone("left scapula"));
    assert.ok(!isArmBone("right clavicle"));
    assert.ok(isGirdleBone("left scapula") && isGirdleBone("right clavicle"));
    assert.ok(!isArmBone("left femur"));
    assert.ok(!isArmBone("left hip bone"));
    assert.ok(!isArmBone("eighth thoracic vertebra"));
    assert.ok(isArmMuscle("deltoid_l"));
    assert.ok(isArmMuscle("biceps_brachii_r"));
    assert.ok(!isArmMuscle("biceps_femoris_lh_l"));
    assert.ok(!isArmMuscle("extensor_digitorum_longus_l"));
    assert.ok(!isArmMuscle("trapezius_l"));
    assert.ok(!isArmMuscle("gluteus_maximus_l"));
  });
});

describe("applyDisplayVerticalRemap (map-last)", () => {
  function skinAt(points: Array<[number, number, number, number]>) {
    // points: x,y,z, armWeight
    const n = points.length;
    const positions = new Float32Array(n * 3);
    const normals = new Float32Array(n * 3);
    const indices = new Uint16Array(0);
    const skinIndex = new Uint8Array(n * 4);
    const skinWeight = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      const [x, y, z, w] = points[i]!;
      positions[i * 3] = x; positions[i * 3 + 1] = y; positions[i * 3 + 2] = z;
      skinIndex[i * 4] = w > 0 ? 5 : 0;
      skinWeight[i * 4] = w > 0 ? w : 1;
    }
    return { positions, normals, indices, skinIndex, skinWeight, ymin: 0, ymax: 2 };
  }

  it("raises a torso vertex at iliocristale and holds the sole, leaving a hanging-arm vertex", () => {
    const skin = skinAt([
      [0, 0, 0, 0],
      [0, ILIOCRISTALE_Y, 0, 0],
      [0.2, 1.2, 0, 1],
    ]);
    applyDisplayVerticalRemap({ skin });
    assert.ok(Math.abs(skin.positions[1]!) < 1e-7);
    assert.ok(Math.abs(skin.positions[4]! - ILIOCRISTALE_TARGET_Y) < 1e-6);
    assert.ok(Math.abs(skin.positions[7]! - 1.2) < 1e-6);
  });

  it("rigid-raises the hip bone (ischium included) and mapYs the femur; is a no-op the second time", () => {
    const yIsch = 0.75, yHead = HIP_JOINT_Y;
    const positions = new Float32Array([0, yIsch, 0, 0, yHead, 0, 0, yIsch, 0, 0, yHead, 0]);
    const catalog = [
      { v0: 0, verts: 2, english: "left hip bone" },
      { v0: 2, verts: 2, english: "left femur" },
    ];
    const skeleton = { positions, catalog, ymin: 0, ymax: 1, kind: "skeleton" as const };
    applyDisplayVerticalRemap({ skeleton });
    assert.ok(Math.abs(positions[1]! - (yIsch + HIP_RAISE_M)) < 1e-6, "ischium rigid");
    assert.ok(Math.abs(positions[4]! - (yHead + HIP_RAISE_M)) < 1e-6, "acetabulum rigid");
    assert.ok(Math.abs(positions[7]! - mapY(yIsch)) < 1e-6, "femur shaft mapped");
    assert.ok(Math.abs(positions[10]! - mapY(yHead)) < 1e-6, "femur head mapped");
    const snapshot = Float32Array.from(positions);
    applyDisplayVerticalRemap({ skeleton });
    assert.deepEqual(Array.from(positions), Array.from(snapshot));
  });

  it("applies one fade weight per vertex index to pack and seated copies of the same topology", () => {
    // Two arm-muscle meshes share a catalog; seated verts are shifted so a
    // spatial sample would give a different fade. The display pass must use
    // one scalar per index (from the first mesh — the pack) for both.
    const skin = skinAt([
      [0, 1.2, 0, 0],
      [0.15, 1.2, 0, 0.3],
      [0.25, 1.2, 0, 1],
    ]);
    const catalog = [{ v0: 0, verts: 2, id: "deltoid_r", english: "right deltoid" }];
    const pack = new Float32Array([0.15, 1.2, 0, 0.25, 1.2, 0]);
    const seated = new Float32Array([0.16, 1.2, 0, 0.26, 1.2, 0]);
    applyDisplayVerticalRemap({
      skin,
      meshes: [
        { positions: pack, catalog, kind: "muscles" },
        { positions: seated, catalog, kind: "muscles" },
      ],
    });
    // Same fade at each index: the y-shift from 1.2 must match pack vs seated.
    const d0 = pack[1]! - 1.2, e0 = seated[1]! - 1.2;
    const d1 = pack[4]! - 1.2, e1 = seated[4]! - 1.2;
    assert.ok(Math.abs(d0 - e0) < 1e-6, `index 0 fade y-shift pack ${d0} seated ${e0}`);
    assert.ok(Math.abs(d1 - e1) < 1e-6, `index 1 fade y-shift pack ${d1} seated ${e1}`);
  });
});

describe("displacement-field smooth weights", () => {
  it("is 0 outside [0.80, 1.15], 1 in the open band, and pins iliocristale", () => {
    assert.equal(dSmoothBandWeight(0.79), 0);
    assert.equal(dSmoothBandWeight(1.16), 0);
    assert.ok(dSmoothBandWeight(0.90) > 0.99);
    assert.ok(dSmoothBandWeight(1.00) > 0.99);
    assert.ok(dSmoothBandWeight(D_SMOOTH_Y0 + 0.01) > 0 && dSmoothBandWeight(D_SMOOTH_Y0 + 0.01) < 1);
    assert.ok(dSmoothBandWeight(D_SMOOTH_Y1 - 0.01) > 0 && dSmoothBandWeight(D_SMOOTH_Y1 - 0.01) < 1);
    assert.equal(dSmoothPinWeight(ILIOCRISTALE_Y), 1);
    assert.equal(dSmoothPinWeight(ILIOCRISTALE_Y + 0.02), 0);
    assert.equal(dSmoothPinWeight(SUPRASTERNALE_Y), 0);
  });
});
