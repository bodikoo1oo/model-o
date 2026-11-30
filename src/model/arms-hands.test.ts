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
import { decodeBodyPartsMuscles, setFiberAttributes, type MusclesMeta } from "./bp3d-muscles.ts";
import * as THREE from "three";
import { parseBodyPartsSkeleton, type SkeletonData, type SkeletonMeta } from "./bp3d-bones.ts";
import { parseBp3dHandIntrinsics } from "./bp3d-hand-intrinsics.ts";
import type { OrgansMeta } from "./hra-organs.ts";
import { makeMeshSdf } from "./mesh-sdf.ts";
import { parseOfficialHandBones, withOfficialHandBones, withOfficialHandIntrinsics, type OfficialHandBoneEntry } from "./official-hand-bones.ts";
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
  girdleTaper,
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
const handsPacked = parseBp3dHandIntrinsics(buf("muscles/hand-intrinsics.bin"), json("muscles/hand-intrinsics.meta.json") as OrgansMeta);

const handBones = parseOfficialHandBones(buf("bones/hand-bones.bin"), json("bones/hand-bones.meta.json"));
const relaxed = withOfficialHandBones(bones0, handBones);
const hands0 = withOfficialHandIntrinsics(handsPacked, handBones);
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

describe("official hand bones, placed rigidly", () => {
  const handEntries = bones.catalog.filter((e) => /^wrist[LR]$/.test(e.joint)) as OfficialHandBoneEntry[];
  it("replaces all 54 packed hand bones with the official meshes", () => {
    assert.equal(handEntries.length, 54);
    for (const e of handEntries) assert.ok(e.official_max_edge_mm > 0, e.english);
  });
  it("keeps every hand-bone edge within the official max edge after the chain + finger seat", () => {
    for (const e of handEntries) {
      const got = maxEdgeMm(bones, e);
      assert.ok(got <= e.official_max_edge_mm * 1.0005 + 1e-3, `${e.english}: ${got.toFixed(2)} > ${e.official_max_edge_mm} mm`);
    }
  });
  it("moves each hand bone rigidly (pairwise distances preserved)", () => {
    for (const e of handEntries) {
      const src = handBones.catalog.find((h) => h.english === e.english)!;
      for (let k = 0; k < 20; k++) {
        const i = (k * 7919) % e.verts, j = (k * 104729 + 13) % e.verts;
        const P = handBones.positions, Q = bones.positions;
        const d0 = Math.hypot(P[(src.v0 + i) * 3]! - P[(src.v0 + j) * 3]!, P[(src.v0 + i) * 3 + 1]! - P[(src.v0 + j) * 3 + 1]!, P[(src.v0 + i) * 3 + 2]! - P[(src.v0 + j) * 3 + 2]!);
        const d1 = Math.hypot(Q[(e.v0 + i) * 3]! - Q[(e.v0 + j) * 3]!, Q[(e.v0 + i) * 3 + 1]! - Q[(e.v0 + j) * 3 + 1]!, Q[(e.v0 + i) * 3 + 2]! - Q[(e.v0 + j) * 3 + 2]!);
        assert.ok(Math.abs(d1 - d0) < 1e-5, `${e.english} ${d0} → ${d1}`);
      }
    }
  });
  it("keeps the thumb distal phalanges in one piece and outward-wound", () => {
    for (const name of ["distal phalanx of left thumb", "distal phalanx of right thumb"]) {
      const e = boneBy(bones, name);
      const parent = Int32Array.from({ length: e.verts }, (_, i) => i);
      const find = (i: number): number => { while (parent[i] !== i) i = parent[i] = parent[parent[i]!]!; return i; };
      let vol = 0;
      for (let t = e.i0; t < e.i0 + e.indices; t += 3) {
        const a = bones.indices[t]!, b = bones.indices[t + 1]!, c = bones.indices[t + 2]!;
        parent[find(a)] = find(b); parent[find(b)] = find(c);
        const p = (i: number) => [bones.positions[(e.v0 + i) * 3]!, bones.positions[(e.v0 + i) * 3 + 1]!, bones.positions[(e.v0 + i) * 3 + 2]!];
        const [A, B, C] = [p(a), p(b), p(c)];
        vol += (A[0]! * (B[1]! * C[2]! - B[2]! * C[1]!) - A[1]! * (B[0]! * C[2]! - B[2]! * C[0]!) + A[2]! * (B[0]! * C[1]! - B[1]! * C[0]!)) / 6;
      }
      const roots = new Set(Array.from({ length: e.verts }, (_, i) => find(i)));
      assert.equal(roots.size, 1, `${name} components ${roots.size}`);
      assert.ok(vol > 0, `${name} signed volume ${vol}`);
    }
  });
});

describe("rigid hand placement", () => {
  const ortho = (m: number[], k: number) => {
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
      const d = m[i]! * m[j]! + m[3 + i]! * m[3 + j]! + m[6 + i]! * m[6 + j]!;
      assert.ok(Math.abs(d - (i === j ? k * k : 0)) < 1e-4, `MᵀM[${i}${j}] ${d}`);
    }
    const det = m[0]! * (m[4]! * m[8]! - m[5]! * m[7]!) - m[1]! * (m[3]! * m[8]! - m[5]! * m[6]!) + m[2]! * (m[3]! * m[7]! - m[4]! * m[6]!);
    assert.ok(det > 0);
  };
  it("moves the hand by a pure rotation about the wrist (no forearm axial scale)", () => {
    for (const s of [chain.left, chain.right]) ortho(s.H.m, 1);
  });
  it("places the hand intrinsics like the hand bones (rotation × the hand's uniform scale)", () => {
    const fit = json("bones/hand-bones.meta.json").fit as Record<string, { uniform_scale: number }>;
    for (const [id, a] of Object.entries(handBones.intrinsics)) {
      const k = fit[id.endsWith("_l") ? "L" : "R"]!.uniform_scale;
      assert.ok(k > 0.9 && k <= 1, `${id} scale ${k}`);
      ortho(a.m, k);
    }
    assert.equal(Object.keys(handBones.intrinsics).length, 6);
  });
});

describe("shoulder girdle", () => {
  it("raises no muscle vertex above the acromion by more than 3 mm (chain + sleeve + finger seat)", () => {
    const acr = Math.min(
      ...["left scapula", "right scapula"].map((n) => {
        const e = boneBy(bones0, n);
        let m = -Infinity;
        for (let i = 0; i < e.verts; i++) m = Math.max(m, bones0.positions[(e.v0 + i) * 3 + 1]!);
        return m;
      }),
    );
    let worst = 0, who = "";
    for (const e of muscles0.catalog) {
      for (let i = 0; i < e.verts; i++) {
        const o = (e.v0 + i) * 3;
        if (muscles0.positions[o + 1]! <= acr) continue;
        const rise = muscles.positions[o + 1]! - muscles0.positions[o + 1]!;
        if (rise > worst) { worst = rise; who = e.id; }
      }
    }
    assert.ok(worst <= 0.003, `${who} rises ${(worst * 1000).toFixed(1)} mm above the acromion (y > ${acr.toFixed(3)})`);
  });
  it("leaves trunk and neck muscles untouched", () => {
    for (const e of muscles0.catalog) {
      if (e.joint !== "thoracic" && e.joint !== "neck") continue;
      for (let i = 0; i < e.verts * 3; i++) assert.equal(muscles.positions[e.v0 * 3 + i], muscles0.positions[e.v0 * 3 + i], e.id);
    }
  });
  it("does not shred the deltoid (edge stretch p99.9 < 2.5×) and the taper is monotone", () => {
    for (const id of ["deltoid_l", "deltoid_r"]) {
      const e = muscles0.catalog.find((m) => m.id === id)!;
      const st: number[] = [];
      for (let t = e.i0; t < e.i0 + e.indices; t += 3) for (let k = 0; k < 3; k++) {
        const a = (e.v0 + muscles0.indices[t + k]!) * 3, b = (e.v0 + muscles0.indices[t + ((k + 1) % 3)]!) * 3;
        const P = muscles0.positions, Q = muscles.positions;
        const l0 = Math.hypot(P[a]! - P[b]!, P[a + 1]! - P[b + 1]!, P[a + 2]! - P[b + 2]!);
        if (l0 > 1e-5) st.push(Math.hypot(Q[a]! - Q[b]!, Q[a + 1]! - Q[b + 1]!, Q[a + 2]! - Q[b + 2]!) / l0);
      }
      st.sort((x, y) => x - y);
      assert.ok(q(st, 0.999) < 2.5, `${id} stretch p99.9 ${q(st, 0.999).toFixed(2)}`);
    }
    // y + taper(y)·lift must increase with y (no fold).
    const s = chain.left, lift = s.elbowTarget[1] - s.elbowRaw[1];
    let prev = -Infinity;
    for (let y = 0.9; y < 1.35; y += 0.002) {
      const yy = y + girdleTaper(s, y) * lift;
      assert.ok(yy > prev, `fold at y=${y.toFixed(3)}`);
      prev = yy;
    }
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
  it("chooses mirrored hand twists and keeps the forearm pronation physiological", () => {
    const l = chain.left.handCost.twistDeg, r = chain.right.handCost.twistDeg;
    assert.ok(Math.abs(l + r) <= 20, `twists L ${l} R ${r}`);
    // TARO is supinated; the MH hand hangs side-on (mid-prone, about 90°).
    for (const s of [chain.left, chain.right]) assert.ok(Math.abs(s.pronation.angle) < (110 * Math.PI) / 180, `pronation ${(s.pronation.angle * 180 / Math.PI).toFixed(0)}°`);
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

describe("muscle shading frame (no black hands)", () => {
  function geoOf(data: { positions: Float32Array; indices: Uint16Array }, e: { v0: number; verts: number; i0: number; indices: number }) {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(data.positions.slice(e.v0 * 3, (e.v0 + e.verts) * 3), 3));
    g.setIndex(new THREE.BufferAttribute(data.indices.slice(e.i0, e.i0 + e.indices), 1));
    g.computeVertexNormals();
    return g;
  }
  const bad = (g: THREE.BufferGeometry) => {
    const t = g.getAttribute("tangent");
    if (!t) return -1;
    let k = 0;
    for (let i = 0; i < t.count; i++) {
      const l = Math.hypot(t.getX(i), t.getY(i), t.getZ(i));
      if (!Number.isFinite(l) || l < 1e-6 || !Number.isFinite(t.getW(i))) k++;
    }
    return k;
  };
  it("gives every arm/hand muscle and hand intrinsic a finite tangent frame (NaN tangents shade black)", () => {
    const sets: [string, { positions: Float32Array; indices: Uint16Array }, { id: string; joint: string; v0: number; verts: number; i0: number; indices: number }[]][] = [
      ["muscles", muscles, muscles.catalog.filter((e) => /^(elbow|wrist)[LR]$/.test(e.joint))],
      ["hands", hands, hands.catalog as never],
    ];
    let checked = 0;
    for (const [, data, cat] of sets) for (const e of cat) {
      const g = geoOf(data, e);
      setFiberAttributes(g);
      if (!g.getAttribute("tangent")) continue;
      assert.equal(bad(g), 0, `${e.id}: non-finite tangents`);
      checked++;
    }
    assert.ok(checked > 30, `checked ${checked}`);
  });
});
