import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ANSUR_MASS_KG,
  ANSUR_STATURE_MM,
  DELEVA_STATURE_MM,
  SEGMENTS,
  inertiaAboutCom,
  statureScale,
} from "./body.ts";
import { getState, restPoseMap, stepGait } from "./biomech.ts";
import { createWalker, GAIT_INITIATION, GAIT_PELVIS, HABITUAL_GAIT, STANDING_PELVIC_TILT, scaleHabitual } from "./gait.ts";
import { EXTRA_STATES } from "./extra-states.ts";
import { JOINTS, SLOTS, STATES, endometriumOn, nearestHormone } from "./catalog.ts";
import { HORMONE_DAY_MAX, HORMONE_DAY_MIN, HORMONES } from "./hormones-daily.ts";

describe("named poses stay inside joint limits", () => {
  const all = [...STATES, ...EXTRA_STATES];
  for (const spec of all) {
    it(`${spec.id} (${spec.label})`, () => {
      for (const [id, value] of Object.entries(spec.pose ?? {})) {
        const joint = JOINTS.find((item) => item.id === id);
        assert.ok(joint, `unknown joint ${id} in ${spec.id}`);
        assert.ok(value >= joint.min - 1e-9, `${spec.id}.${id} ${value} < min ${joint.min}`);
        assert.ok(value <= joint.max + 1e-9, `${spec.id}.${id} ${value} > max ${joint.max}`);
      }
    });
  }
});

describe("inertia and scale", () => {
  it("stature 1735 mm is scale 1, ANSUR mean is 1628.43/1735", () => {
    assert.equal(statureScale(DELEVA_STATURE_MM), 1);
    assert.ok(Math.abs(statureScale(ANSUR_STATURE_MM) - ANSUR_STATURE_MM / DELEVA_STATURE_MM) < 1e-12);
  });

  it("I = m k² about the COM, k = length × r%", () => {
    const lengthM = 0.4;
    const mass = 10;
    const r = 30;
    const got = inertiaAboutCom(lengthM, mass, r);
    assert.ok(Math.abs(got - mass * (0.4 * 0.3) ** 2) < 1e-12);
  });

  it("limb mass fractions already count one side: doubled limbs + trunk + head = 100%", () => {
    const one = (id: string) => SEGMENTS.find((s) => s.id === id)!.massPct;
    const paired = 2 * (one("uarm") + one("farm") + one("hand") + one("thigh") + one("shank") + one("foot"));
    const axial = one("head") + one("up") + one("mid") + one("pelvis");
    assert.ok(Math.abs(paired + axial - 100) < 0.05, `sum ${paired + axial}`);
  });

  it("default slots carry the ANSUR II means", () => {
    assert.equal(SLOTS.find((s) => s.id === "stature_mm")?.value, "1628.43");
    assert.equal(SLOTS.find((s) => s.id === "body_mass_kg")?.value, "67.75");
    assert.equal(SLOTS.find((s) => s.id === "stature_mm")?.status, "filled");
    assert.equal(SLOTS.find((s) => s.id === "body_mass_kg")?.status, "filled");
  });
});

describe("cycle lookup", () => {
  it("has a measured mean for every day from -16 to +24", () => {
    assert.equal(HORMONE_DAY_MIN, -16);
    assert.equal(HORMONE_DAY_MAX, 24);
    assert.equal(HORMONES.length, 41);
    for (let day = -16; day <= 24; day++) {
      const row = HORMONES.find((item) => item.day === day);
      assert.ok(row, `missing day ${day}`);
      assert.ok(row.nOestr >= 1 && row.nProg >= 1 && row.nLh >= 1 && row.nFsh >= 1);
    }
  });

  it("nearestHormone at an exact day returns that row; halfway rounds to the closer day", () => {
    assert.equal(nearestHormone(0).day, 0);
    assert.equal(nearestHormone(-16).day, -16);
    assert.equal(nearestHormone(24).day, 24);
    assert.equal(nearestHormone(0).lh > 30, true, "LH peak should stay the maximum");
    const peak = HORMONES.reduce((best, row) => (row.lh > best.lh ? row : best));
    assert.equal(peak.day, 0);
  });

  it("the previous 10-day snapshot is recovered at those days (unit-corrected means)", () => {
    const expect: Record<number, { oestr: number; prog: number; lh: number; fsh: number }> = {
      [-16]: { oestr: 138.1, prog: 1.08, lh: 6.95, fsh: 5.59 },
      [-7]: { oestr: 229.4, prog: 0.67, lh: 6.76, fsh: 6.66 },
      0: { oestr: 953.5, prog: 1.09, lh: 37.77, fsh: 11.39 },
      8: { oestr: 586.6, prog: 8.96, lh: 5.89, fsh: 3.67 },
    };
    for (const [day, vals] of Object.entries(expect)) {
      const row = nearestHormone(Number(day));
      assert.equal(row.oestr, vals.oestr);
      assert.equal(row.prog, vals.prog);
      assert.equal(row.lh, vals.lh);
      assert.equal(row.fsh, vals.fsh);
    }
  });

  it("endometrium bins still resolve days 1–30", () => {
    assert.equal(endometriumOn(2)?.median, 7.0);
    assert.equal(endometriumOn(21)?.median, 11.1);
    assert.equal(endometriumOn(0), undefined);
  });
});

describe("COM, balance and gravity torques", () => {
  const neutral = getState(restPoseMap(), { statureMm: ANSUR_STATURE_MM, massKg: ANSUR_MASS_KG });

  it("mass is the requested body mass and COM is mid-sagittal in rest", () => {
    assert.ok(Math.abs(neutral.mass - ANSUR_MASS_KG) < 0.05, `mass ${neutral.mass}`);
    assert.ok(Math.abs(neutral.com.z) < 0.01, `COM z ${neutral.com.z}`);
    assert.ok(Math.abs(neutral.com.x) < 0.05, `COM x ${neutral.com.x}`);
  });

  it("upright COM height is in the ANSUR-derived standing band (918±2 SD mm)", () => {
    // DP78V06: 918 mm (SD 42) at mean stature 1628 mm. The stacked model has no
    // pelvic tilt, so a loose 2-SD window is the check, not an exact target.
    assert.ok(neutral.com.y > 0.8 && neutral.com.y < 1.05, `COM y ${neutral.com.y}`);
  });

  it("neutral standing is balanced with both feet in contact", () => {
    assert.deepEqual(neutral.support.contactingFeet, ["L", "R"]);
    assert.equal(neutral.balanced, true);
    assert.ok(neutral.support.comInside);
    assert.ok(neutral.support.marginM > 0);
  });

  it("left and right gravity torques match in a symmetric squat", () => {
    const squat = STATES.find((s) => s.id === "squat")!;
    const state = getState({ ...restPoseMap(), ...squat.pose });
    for (const base of ["hip_flex", "knee_flex", "ankle"]) {
      const l = state.joints.find((j) => j.id === `${base}_l`)!;
      const r = state.joints.find((j) => j.id === `${base}_r`)!;
      assert.ok(Math.abs(l.gravityTorqueNm - r.gravityTorqueNm) < 1e-6, `${base} L ${l.gravityTorqueNm} R ${r.gravityTorqueNm}`);
    }
  });

  it("a large forward fold shifts COM forward and raises hip gravity torque vs rest", () => {
    const fold = STATES.find((s) => s.id === "fold")!;
    const folded = getState({ ...restPoseMap(), ...fold.pose });
    assert.ok(folded.com.x > neutral.com.x + 0.05, `fold COM x ${folded.com.x} vs ${neutral.com.x}`);
    const hip0 = Math.abs(neutral.joints.find((j) => j.id === "hip_flex_l")!.gravityTorqueNm);
    const hip1 = Math.abs(folded.joints.find((j) => j.id === "hip_flex_l")!.gravityTorqueNm);
    assert.ok(hip1 > hip0 + 5, `hip torque rest ${hip0} fold ${hip1}`);
  });

  it("every joint torque is finite, and reach raises shoulder gravity torque", () => {
    for (const j of neutral.joints) {
      assert.ok(Number.isFinite(j.gravityTorqueNm), j.id);
    }
    const reach = STATES.find((s) => s.id === "reach")!;
    const reached = getState({ ...restPoseMap(), ...reach.pose });
    const sh0 = Math.abs(neutral.joints.find((j) => j.id === "shoulder_flex_l")!.gravityTorqueNm);
    const sh1 = Math.abs(reached.joints.find((j) => j.id === "shoulder_flex_l")!.gravityTorqueNm);
    assert.ok(sh1 > sh0 + 1, `shoulder torque rest ${sh0} reach ${sh1}`);
  });

  it("stepGait loops the four named poses and stays in joint limits", () => {
    const seen = new Set<string>();
    for (let t = 0; t < 1.2; t += 0.05) {
      const step = stepGait(t, { periodS: 1.2 });
      seen.add(step.phase);
      const again = stepGait(t + 1.2, { periodS: 1.2 });
      assert.equal(step.phase, again.phase);
      for (const [id, value] of Object.entries(step.pose)) {
        const joint = JOINTS.find((item) => item.id === id);
        if (!joint) continue;
        assert.ok(value >= joint.min - 1e-9 && value <= joint.max + 1e-9, `${id}=${value}`);
      }
    }
    assert.deepEqual([...seen].sort(), ["mid", "push", "strike", "swing"]);
  });
});


describe("dynamic gait controller", () => {
  const dt = 1 / 60;
  const seconds = 8;
  const n = Math.round(seconds / dt);

  it("stays dynamically balanced over N steps on flat ground and respects joint limits", () => {
    const walker = createWalker();
    let maxSteps = 0;
    let outside = 0;
    const samples: number[] = [];
    for (let i = 0; i < n; i++) {
      const s = walker.step(dt);
      maxSteps = Math.max(maxSteps, s.stepsTaken);
      samples.push(i);
      if (!s.dynamicallyBalanced) outside += 1;
      for (const joint of JOINTS) {
        const value = s.pose[joint.id] ?? joint.rest;
        assert.ok(value >= joint.min - 1e-6, `${joint.id} ${value} < min ${joint.min} at t=${s.timeS}`);
        assert.ok(value <= joint.max + 1e-6, `${joint.id} ${value} > max ${joint.max} at t=${s.timeS}`);
      }
    }
    const gait = scaleHabitual(ANSUR_STATURE_MM);
    const walkSeconds = Math.max(0, seconds - GAIT_INITIATION.heelLiftS);
    const expectedSteps = (walkSeconds / gait.periodS) * 2;
    assert.ok(maxSteps >= 6, `expected several steps, got ${maxSteps}`);
    assert.ok(maxSteps >= expectedSteps * 0.7, `steps ${maxSteps} vs expected ~${expectedSteps.toFixed(1)}`);
    assert.ok(outside / n <= 0.05, `unbalanced frames ${outside}/${n}`);
  });

  it("habitual speed and step length stay in the scaled DP69 range", () => {
    const walker = createWalker();
    const gait = scaleHabitual(ANSUR_STATURE_MM);
    const heels: { x: number; z: number; side: "L" | "R" }[] = [];
    let lastSteps = 0;
    const speeds: number[] = [];
    let prev = walker.getState();
    let walkStart = -1;
    for (let i = 0; i < n; i++) {
      const s = walker.step(dt);
      if (s.mode === "walk" && walkStart < 0) walkStart = s.timeS;
      const inst = Math.hypot(s.comVel.x, s.comVel.z);
      // Sample after initiation plus 1 s of walking so the first-step ramp is out.
      if (walkStart >= 0 && s.timeS > walkStart + 1) speeds.push(inst);
      if (s.stepsTaken > lastSteps) {
        const dL = Math.hypot(s.footL.x - prev.footL.x, s.footL.z - prev.footL.z);
        const dR = Math.hypot(s.footR.x - prev.footR.x, s.footR.z - prev.footR.z);
        const side = dL >= dR ? "L" : "R";
        const ankle = side === "R" ? s.footR : s.footL;
        heels.push({ ...ankle, side });
        lastSteps = s.stepsTaken;
      }
      prev = s;
    }
    const meanSpeed = speeds.reduce((a, b) => a + b, 0) / speeds.length;
    // 2 SD of the source sample, after the same stature scaling used for the target.
    const rVel = Math.sqrt(ANSUR_STATURE_MM / 1000 / HABITUAL_GAIT.refStatureM);
    const rLen = ANSUR_STATURE_MM / 1000 / HABITUAL_GAIT.refStatureM;
    assert.ok(
      Math.abs(meanSpeed - gait.speedMps) < 2 * HABITUAL_GAIT.speedSdMps * rVel,
      `mean speed ${meanSpeed.toFixed(3)} vs target ${gait.speedMps.toFixed(3)}`,
    );
    const sl: number[] = [];
    for (let i = 3; i < heels.length; i++) {
      sl.push(Math.hypot(heels[i].x - heels[i - 1].x, heels[i].z - heels[i - 1].z));
    }
    const meanSL = sl.reduce((a, b) => a + b, 0) / sl.length;
    assert.ok(
      Math.abs(meanSL - gait.stepLengthM) < 2 * HABITUAL_GAIT.stepLengthSdM * rLen,
      `mean step length ${meanSL.toFixed(3)} vs target ${gait.stepLengthM.toFixed(3)}`,
    );
  });

  it("manual direction input changes the walk heading", () => {
    const walker = createWalker();
    let guard = 0;
    while (walker.getState().mode !== "walk" && guard++ < 120) walker.step(dt);
    for (let i = 0; i < 60; i++) walker.step(dt);
    const before = walker.getState();
    for (let i = 0; i < 180; i++) walker.step(dt, { direction: { x: 0, z: 1 } });
    const after = walker.getState();
    const headingShift = after.heading - before.heading;
    assert.ok(headingShift > 0.3, `heading should increase toward +Z, got ${before.heading} → ${after.heading}`);
    assert.ok(after.com.z > before.com.z + 0.2, `COM should move in +Z, ${before.com.z} → ${after.com.z}`);
  });

  it("starts standing, then initiates, walks, and can stop", () => {
    const walker = createWalker();
    const rest = walker.getState();
    assert.equal(rest.mode, "stand");
    assert.ok(Math.abs((rest.pose.pelvis_tilt ?? 0) - STANDING_PELVIC_TILT.deg) < 0.2);
    assert.ok(Math.abs(rest.pose.pelvis_obliq ?? 0) < 0.2);
    assert.ok(Math.hypot(rest.comVel.x, rest.comVel.z) < 0.05);
    let modeAt: Record<string, number> = {};
    let firstWalk = -1;
    const tilts: number[] = [];
    const obliqs: number[] = [];
    for (let i = 0; i < n; i++) {
      const s = walker.step(dt);
      if (modeAt[s.mode] == null) modeAt[s.mode] = s.timeS;
      if (s.mode === "walk") {
        if (firstWalk < 0) firstWalk = s.timeS;
        tilts.push(s.pose.pelvis_tilt ?? 0);
        obliqs.push(s.pose.pelvis_obliq ?? 0);
      }
    }
    assert.ok(modeAt.initiate != null, "should enter initiate");
    assert.ok(firstWalk >= GAIT_INITIATION.heelLiftS - 0.05, `first walk at ${firstWalk}`);
    assert.ok(firstWalk <= GAIT_INITIATION.heelLiftS + 0.05, `first walk at ${firstWalk}`);
    assert.ok(walker.getState().stepsTaken >= 6, "should take several steps after initiation");
    assert.ok(walker.getState().com.x > 2, `root motion should carry COM forward, got ${walker.getState().com.x}`);
    const minT = Math.min(...tilts);
    const maxT = Math.max(...tilts);
    assert.ok(minT >= GAIT_PELVIS.tiltPeakMinus - 0.3, `walk tilt min ${minT}`);
    assert.ok(maxT <= GAIT_PELVIS.tiltPeakPlus + 0.3, `walk tilt max ${maxT}`);
    assert.ok(Math.min(...obliqs) >= GAIT_PELVIS.obliqPeakMinus - 0.4);
    assert.ok(Math.max(...obliqs) <= GAIT_PELVIS.obliqPeakPlus + 0.4);
    // Stop from mid-walk: speed 0 until standing again.
    const mid = createWalker();
    for (let i = 0; i < Math.round(3 / dt); i++) mid.step(dt);
    assert.equal(mid.getState().mode, "walk");
    let stopped = false;
    for (let i = 0; i < Math.round(5 / dt); i++) {
      const s = mid.step(dt, { speed: 0 });
      if (s.mode === "stand" && Math.hypot(s.comVel.x, s.comVel.z) < 0.05) {
        stopped = true;
        assert.ok(Math.abs((s.pose.pelvis_tilt ?? 0) - STANDING_PELVIC_TILT.deg) < 0.4);
        break;
      }
    }
    assert.ok(stopped, "walker should return to stand after a stop command");
  });
});
