/**
 * Arms & hands display seat: arm chain (lift → humerus → forearm →
 * hand), sleeve seat of the arm muscles, finger seat and hand-bone spike
 * relaxation, checked on the packed official data.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { parseMakeHumanSkin } from "./mh-skin.ts";
import { decodeBodyPartsMuscles, type MusclesMeta } from "./bp3d-muscles.ts";
import { parseBodyPartsSkeleton, type SkeletonData, type SkeletonMeta } from "./bp3d-bones.ts";
import { parseBp3dHandIntrinsics } from "./bp3d-hand-intrinsics.ts";
import type { OrgansMeta } from "./hra-organs.ts";
import { makeMeshSdf } from "./mesh-sdf.ts";
import { relaxHandBoneSpikes, type SpikeLog } from "./hand-bone-spikes.ts";
import {
  computeArmChainSeat,
  applyArmChainSeatToSkeleton,
  applyArmChainSeatToMuscles,
  applyArmChainSeatToOrgans,
  applyArmSleeveToMuscles,
  segmentWeights,
  twistAbout,
  axisAngle,
  armSkinSdf,
} from "./arm-chain-seat.ts";
import {
  computeFingerSeat,
  applyFingerSeatToSkeleton,
  applyFingerSeatToMuscles,
  applyFingerSeatToOrgans,
  FINGER_SKIN_CLEARANCE_M,
} from "./finger-seat.ts";

const here = dirname(fileURLToPath(import.meta.url));
const pub = join(here, "../../public");
const buf = (f: string) => { const r = readFileSync(join(pub, f)); return r.buffer.slice(r.byteOffset, r.byteOffset + r.byteLength); };
const json = (f: string) => JSON.parse(readFileSync(join(pub, f), "utf8"));

const skin = parseMakeHumanSkin(buf("skin/female-ansur.bin"));
const bones0 = parseBodyPartsSkeleton(buf("bones/skeleton.bin"), json("bones/skeleton.meta.json") as SkeletonMeta);
const muscles0 = await decodeBodyPartsMuscles(buf("muscles/muscles.bin"), json("muscles/muscles.meta.json") as MusclesMeta);
const hands0 = parseBp3dHandIntrinsics(buf("muscles/hand-intrinsics.bin"), json("muscles/hand-intrinsics.meta.json") as OrgansMeta);

const spikeLog: SpikeLog = {};
const relaxed = relaxHandBoneSpikes(bones0, spikeLog);
const chain = computeArmChainSeat(skin, relaxed);
const b1 = applyArmChainSeatToSkeleton(relaxed, chain);
const fingers = computeFingerSeat(skin, b1, chain);
const bones = applyFingerSeatToSkeleton(b1, fingers);
const mChain = applyArmChainSeatToMuscles(muscles0, chain);
const mSleeve = applyArmSleeveToMuscles(mChain, skin, chain);
const muscles = applyFingerSeatToMuscles(mSleeve, fingers, chain);
const hands = applyFingerSeatToOrgans(applyArmChainSeatToOrgans(hands0, chain), fingers, chain);
const sdf = makeMeshSdf(skin.positions, skin.indices, skin.normals, 0.01);
// Per-arm skin: the whole-body SDF flips sign where the arm meets the waist.
const armSdf = { L: armSkinSdf(skin, "L"), R: armSkinSdf(skin, "R") };

function signedMm(
  data: { positions: Float32Array },
  e: { v0: number; verts: number },
  step = 1,
  keep: (y: number) => boolean = () => true,
): number[] {
  const out: number[] = [];
  const name = (e as { english?: string; id?: string }).english ?? (e as { id?: string }).id ?? "";
  const f = /left|_l$/.test(name) ? armSdf.L : /right|_r$/.test(name) ? armSdf.R : sdf;
  for (let i = 0; i < e.verts; i += step) {
    const o = (e.v0 + i) * 3;
    if (!keep(data.positions[o + 1]!)) continue;
    out.push(f(data.positions[o]!, data.positions[o + 1]!, data.positions[o + 2]!).d * 1000);
  }
  return out.sort((a, b) => a - b);
}
const q = (s: number[], p: number) => s[Math.min(s.length - 1, Math.floor(p * (s.length - 1)))]!;
function boneBy(data: SkeletonData, name: string) {
  const e = data.catalog.find((b) => b.english === name);
  assert.ok(e, name);
  return e;
}
function maxEdgeMm(data: { positions: Float32Array; indices: Uint16Array }, e: { v0: number; i0: number; indices: number }) {
  let m = 0;
  for (let t = e.i0; t < e.i0 + e.indices; t += 3) for (let k = 0; k < 3; k++) {
    const a = (e.v0 + data.indices[t + k]!) * 3, b = (e.v0 + data.indices[t + ((k + 1) % 3)]!) * 3;
    const P = data.positions;
    m = Math.max(m, Math.hypot(P[a]! - P[b]!, P[a + 1]! - P[b + 1]!, P[a + 2]! - P[b + 2]!));
  }
  return m * 1000;
}

describe("mesh SDF", () => {
  it("is negative inside the skin and positive outside", () => {
    // Mid-thigh centre vs a point 30 cm in front of the body.
    assert.ok(sdf(0.09, 0.6, 0.02).d < 0);
    assert.ok(sdf(0, 1.0, 0.4).d > 0.1);
  });
});

describe("hand-bone spike relaxation", () => {
  it("shortens the clamp sheets on the metacarpals and torn phalanges", () => {
    for (const name of ["left fourth metacarpal bone", "left third metacarpal bone", "proximal phalanx of left little finger", "distal phalanx of left thumb"]) {
      const before = maxEdgeMm(bones0, boneBy(bones0, name));
      const after = maxEdgeMm(relaxed, boneBy(relaxed, name));
      assert.ok(after < 0.75 * before, `${name}: ${before.toFixed(0)} → ${after.toFixed(0)} mm`);
    }
  });
  it("leaves clean bones and non-hand bones untouched", () => {
    for (const b of bones0.catalog) {
      if (spikeLog[b.english]) continue;
      for (let i = 0; i < b.verts * 3; i++) assert.equal(relaxed.positions[b.v0 * 3 + i], bones0.positions[b.v0 * 3 + i]);
    }
    assert.ok(!Object.keys(spikeLog).some((n) => /femur|humerus|radius|ulna|rib/.test(n)));
  });
});

describe("arm chain seat", () => {
  it("seats humerus (below the head), radius and ulna inside the MH arm skin", () => {
    for (const name of ["left humerus", "right humerus", "left radius", "right radius", "left ulna", "right ulna"]) {
      // The top of the humeral head sits under the MH shoulder cap, which
      // belongs to the trunk skin; it is checked separately below.
      const s = /left/.test(name) ? chain.left : chain.right;
      const yHead = s.shoulderRaw[1] + (s.elbowTarget[1] - s.elbowRaw[1]);
      const d = signedMm(bones, boneBy(bones, name), 2, (y) => y < yHead + 0.05);
      assert.ok(q(d, 0.5) < -3, `${name} p50 ${q(d, 0.5).toFixed(1)} mm`);
      assert.ok(q(d, 0.9) < 3, `${name} p90 ${q(d, 0.9).toFixed(1)} mm`);
    }
  });
  it("seats the carpals inside the hand skin", () => {
    for (const b of bones.catalog) {
      if (!/^(left|right) (capitate|hamate|lunate|scaphoid|trapezium|trapezoid|triquetral)$/.test(b.english)) continue;
      const d = signedMm(bones, b);
      // Known residual: the trapezium at the thumb base pokes ~6–7 mm.
      assert.ok(q(d, 0.9) < 8, `${b.english} p90 ${q(d, 0.9).toFixed(1)} mm`);
    }
  });
  it("lifts the humeral head no more than 10 mm through the shoulder skin", () => {
    for (const name of ["left humerus", "right humerus"]) {
      const d = signedMm(bones, boneBy(bones, name), 1);
      assert.ok(q(d, 1) < 10, `${name} max ${q(d, 1).toFixed(1)} mm`);
    }
  });
  it("chooses mirrored hand twists and keeps the forearm pronation share modest", () => {
    const l = chain.left.handCost.twistDeg, r = chain.right.handCost.twistDeg;
    assert.ok(Math.abs(l + r) <= 20, `twists L ${l} R ${r}`);
    for (const s of [chain.left, chain.right]) assert.ok(Math.abs(s.pronation.angle) < (60 * Math.PI) / 180);
  });
  it("blend weights sum to one along the arm", () => {
    for (let y = 0.6; y <= 1.3; y += 0.01) {
      const w = segmentWeights(chain.left, y);
      assert.ok(Math.abs(w.L + w.U + w.F + w.H - 1) < 1e-9);
    }
  });
  it("swing-twist split recovers a pure twist", () => {
    const a: [number, number, number] = [0, -1, 0];
    assert.ok(Math.abs(twistAbout(axisAngle(a, 0.4), a) - 0.4) < 1e-9);
  });
});

describe("arm sleeve seat", () => {
  it("does not shear the extrinsic finger tendons at the wrist (shot a02 sheets)", () => {
    for (const id of ["flexor_digitorum_profundus_l", "flexor_digitorum_profundus_r", "extensor_digitorum_l", "extensor_digitorum_r", "flexor_digitorum_superficialis_l"]) {
      const e = muscles0.catalog.find((m) => m.id === id)!;
      const st: number[] = [];
      for (let t = e.i0; t < e.i0 + e.indices; t += 3) for (let k = 0; k < 3; k++) {
        const a = (e.v0 + muscles0.indices[t + k]!) * 3, b = (e.v0 + muscles0.indices[t + ((k + 1) % 3)]!) * 3;
        const P = muscles0.positions, Q = muscles.positions;
        const l0 = Math.hypot(P[a]! - P[b]!, P[a + 1]! - P[b + 1]!, P[a + 2]! - P[b + 2]!);
        if (l0 > 1e-5) st.push(Math.hypot(Q[a]! - Q[b]!, Q[a + 1]! - Q[b + 1]!, Q[a + 2]! - Q[b + 2]!) / l0);
      }
      st.sort((x, y) => x - y);
      assert.ok(q(st, 0.999) < 3.2, `${id} stretch p99.9 ${q(st, 0.999).toFixed(2)}`);
    }
  });
  it("keeps forearm muscles mostly inside the skin before the envelope seat", () => {
    for (const id of ["brachioradialis_l", "extensor_carpi_radialis_longus_l", "flexor_carpi_ulnaris_l", "flexor_digitorum_profundus_l"]) {
      const e = muscles.catalog.find((m) => m.id === id)!;
      const d = signedMm(muscles, e, 3);
      assert.ok(q(d, 0.5) < 0, `${id} p50 ${q(d, 0.5).toFixed(1)} mm`);
    }
  });
});

describe("finger seat", () => {
  it("never makes a finger worse and keeps joint angles plausible", () => {
    for (const h of [fingers.left, fingers.right]) for (const f of h.fingers) {
      assert.ok(f.cost.after <= f.cost.before + 1e-12, `${h.side} ${f.finger}`);
      for (const a of f.angles) assert.ok(Math.abs(a) <= 60, `${h.side} ${f.finger} angle ${a}`);
    }
  });
  it("puts the finger phalanges (except the thumb tip) inside the finger skin", () => {
    for (const b of bones.catalog) {
      if (!/phalanx of (left|right) (index|middle|ring|little) finger/.test(b.english)) continue;
      const d = signedMm(bones, b);
      assert.ok(q(d, 0.5) < FINGER_SKIN_CLEARANCE_M * 1000 + 1, `${b.english} p50 ${q(d, 0.5).toFixed(1)} mm`);
      assert.ok(q(d, 0.9) < 6, `${b.english} p90 ${q(d, 0.9).toFixed(1)} mm`);
    }
  });
  it("moves the hand intrinsics with the hand (finite and near the skin)", () => {
    for (const e of hands.catalog) {
      const d = signedMm(hands, e, 2);
      assert.ok(d.every(Number.isFinite));
      assert.ok(q(d, 0.5) < 0, `${e.id} p50 ${q(d, 0.5).toFixed(1)} mm`);
    }
  });
});
