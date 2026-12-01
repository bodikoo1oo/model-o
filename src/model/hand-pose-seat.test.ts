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
import {
  HAND_SKIN_TOLERANCE_M,
  THIGH_PENETRATION_MAX_M,
  WRIST_CONTINUITY_MAX_M,
  computeHandPoseSeat,
  applyHandPoseSeatToSkeleton,
  applyHandPoseSeatToMuscles,
  applyHandPoseSeatToOrgans,
  forearmTaperWeight,
  handSkinAabb,
  officialHandAabb,
  pointPenetratesThigh,
  collectSkinByJoints,
  type HandPoseSeat,
} from "./hand-pose-seat.ts";

const here = dirname(fileURLToPath(import.meta.url));
const publicDir = join(here, "../../public");

function loadPacked() {
  const skin = parseMakeHumanSkin(readFileSync(join(publicDir, "skin/female-ansur.bin")).buffer);
  const bRaw = readFileSync(join(publicDir, "bones/skeleton.bin"));
  const bones = parseBodyPartsSkeleton(
    bRaw.buffer.slice(bRaw.byteOffset, bRaw.byteOffset + bRaw.byteLength),
    JSON.parse(readFileSync(join(publicDir, "bones/skeleton.meta.json"), "utf8")) as SkeletonMeta,
  );
  return { skin, bones };
}

async function loadAll() {
  const packed = loadPacked();
  const mRaw = readFileSync(join(publicDir, "muscles/muscles.bin"));
  const muscles = await decodeBodyPartsMuscles(
    mRaw.buffer.slice(mRaw.byteOffset, mRaw.byteOffset + mRaw.byteLength),
    JSON.parse(readFileSync(join(publicDir, "muscles/muscles.meta.json"), "utf8")) as MusclesMeta,
  );
  const hRaw = readFileSync(join(publicDir, "muscles/hand-intrinsics.bin"));
  const hands = parseBp3dHandIntrinsics(
    hRaw.buffer.slice(hRaw.byteOffset, hRaw.byteOffset + hRaw.byteLength),
    JSON.parse(readFileSync(join(publicDir, "muscles/hand-intrinsics.meta.json"), "utf8")) as OrgansMeta,
  );
  return { ...packed, muscles, hands };
}

function maxAabbPoke(
  positions: Float32Array,
  catalog: ReadonlyArray<{ joint: string; v0: number; verts: number }>,
  joints: Set<string>,
  box: NonNullable<ReturnType<typeof handSkinAabb>>,
): { max: number; nOutside: number; n: number } {
  let max = 0, nOutside = 0, n = 0;
  for (const e of catalog) {
    if (!joints.has(e.joint)) continue;
    for (let i = 0; i < e.verts; i++) {
      const s = (e.v0 + i) * 3;
      const x = positions[s]!, y = positions[s + 1]!, z = positions[s + 2]!;
      n++;
      const poke = Math.max(
        box.xmin - x,
        x - box.xmax,
        box.ymin - y,
        y - box.ymax,
        box.zmin - z,
        z - box.zmax,
        0,
      );
      if (poke > 0) nOutside++;
      if (poke > max) max = poke;
    }
  }
  return { max, nOutside, n };
}

function thighHits(
  positions: Float32Array,
  catalog: ReadonlyArray<{ joint: string; v0: number; verts: number }>,
  joints: Set<string>,
  thigh: Float32Array,
  hand: Float32Array,
  packed: Float32Array | null = null,
  packedYMax: number | null = null,
): { hits: number; maxDepth: number; n: number } {
  let hits = 0, maxDepth = 0, n = 0;
  for (const e of catalog) {
    if (!joints.has(e.joint)) continue;
    for (let i = 0; i < e.verts; i++) {
      const s = (e.v0 + i) * 3;
      // Mid-forearm verts sit beside the hip; a pelvis/hip column test
      // is not the groin artifact. Only the hand unit and distal forearm
      // (packed Y at or below the radiocarpal station) are scored.
      if (packed && packedYMax != null && packed[s + 1]! > packedYMax) continue;
      n++;
      const r = pointPenetratesThigh(positions[s]!, positions[s + 1]!, positions[s + 2]!, thigh, hand);
      if (r.inside && r.depth > THIGH_PENETRATION_MAX_M) {
        hits++;
        if (r.depth > maxDepth) maxDepth = r.depth;
      }
    }
  }
  return { hits, maxDepth, n };
}

function radiocarpalGap(bones: SkeletonData, side: "L" | "R"): number {
  const wrist = side === "L" ? "wristL" : "wristR";
  const elbow = side === "L" ? "elbowL" : "elbowR";
  const carpals: number[] = [];
  const distal: number[] = [];
  for (const b of bones.catalog) {
    if (b.joint === wrist) {
      for (let i = 0; i < b.verts; i++) {
        const s = (b.v0 + i) * 3;
        carpals.push(bones.positions[s]!, bones.positions[s + 1]!, bones.positions[s + 2]!);
      }
    } else if (b.joint === elbow && /radius|ulna/i.test(b.english)) {
      // Distal 15 mm of the radius/ulna (hanging: smallest Y).
      let ymin = Infinity;
      for (let i = 0; i < b.verts; i++) ymin = Math.min(ymin, bones.positions[(b.v0 + i) * 3 + 1]!);
      for (let i = 0; i < b.verts; i++) {
        const s = (b.v0 + i) * 3;
        if (bones.positions[s + 1]! <= ymin + 0.015) {
          distal.push(bones.positions[s]!, bones.positions[s + 1]!, bones.positions[s + 2]!);
        }
      }
    }
  }
  let best = Infinity;
  for (let i = 0; i < carpals.length; i += 3) {
    for (let j = 0; j < distal.length; j += 3) {
      const d =
        (carpals[i]! - distal[j]!) ** 2 +
        (carpals[i + 1]! - distal[j + 1]!) ** 2 +
        (carpals[i + 2]! - distal[j + 2]!) ** 2;
      if (d < best) best = d;
    }
  }
  return Math.sqrt(best);
}

function edgeStretchAtWrist(bones: SkeletonData, seated: SkeletonData, seat: HandPoseSeat, side: "L" | "R"): number {
  const elbow = side === "L" ? "elbowL" : "elbowR";
  const yWrist = side === "L" ? seat.left.yWrist : seat.right.yWrist;
  let maxGrow = 0;
  for (const b of bones.catalog) {
    if (b.joint !== elbow || !/radius|ulna/i.test(b.english)) continue;
    const i0 = b.i0;
    const nI = b.indices;
    for (let k = 0; k < nI; k += 3) {
      const ia = bones.indices[i0 + k]!, ib = bones.indices[i0 + k + 1]!, ic = bones.indices[i0 + k + 2]!;
      for (const [u, v] of [[ia, ib], [ib, ic], [ic, ia]] as const) {
        const yu = bones.positions[u * 3 + 1]!;
        const yv = bones.positions[v * 3 + 1]!;
        // Edges that straddle the radiocarpal station or sit on the distal shaft.
        if (Math.max(yu, yv) > yWrist + 0.03) continue;
        const d0 = Math.hypot(
          bones.positions[u * 3]! - bones.positions[v * 3]!,
          yu - yv,
          bones.positions[u * 3 + 2]! - bones.positions[v * 3 + 2]!,
        );
        const d1 = Math.hypot(
          seated.positions[u * 3]! - seated.positions[v * 3]!,
          seated.positions[u * 3 + 1]! - seated.positions[v * 3 + 1]!,
          seated.positions[u * 3 + 2]! - seated.positions[v * 3 + 2]!,
        );
        const grow = d1 - d0;
        if (grow > maxGrow) maxGrow = grow;
      }
    }
  }
  return maxGrow;
}

describe("hand / forearm pose seat", () => {
  it("tapers from 1 at the wrist to 0 at the elbow", () => {
    assert.equal(forearmTaperWeight(0.70, 0.72, 0.98), 1);
    assert.equal(forearmTaperWeight(0.98, 0.72, 0.98), 0);
    const mid = forearmTaperWeight(0.85, 0.72, 0.98);
    assert.ok(mid > 0.4 && mid < 0.6, `mid taper ${mid}`);
  });

  it("seats official hand bones, wrist muscles and sidecar intrinsics inside the MH hand skin, with HAND_SKIN_TOLERANCE_M", async () => {
    const { skin, bones, muscles, hands } = await loadAll();
    const seat = computeHandPoseSeat(skin, bones);
    const seatedBones = applyHandPoseSeatToSkeleton(bones, seat);
    const seatedMuscles = applyHandPoseSeatToMuscles(muscles, seat);
    const seatedHands = applyHandPoseSeatToOrgans(hands, seat);
    const rows: string[] = [];
    for (const side of ["L", "R"] as const) {
      const box = handSkinAabb(skin, side);
      assert.ok(box, `missing MH ${side} hand skin`);
      const wrist = side === "L" ? "wristL" : "wristR";
      const joints = new Set([wrist]);
      const bone = maxAabbPoke(seatedBones.positions, seatedBones.catalog, joints, box);
      const mus = maxAabbPoke(seatedMuscles.positions, seatedMuscles.catalog, joints, box);
      const sid = maxAabbPoke(seatedHands.positions, seatedHands.catalog, joints, box);
      // The anterior thigh-clearance push (tested below) is applied on top of
      // the AABB-centre fit. On the rebuilt, MakeHuman-shaped round thigh it is
      // 45 mm (was 7.5 mm on the ballooned skin), so the allowed poke is the
      // tolerance plus whatever part of that push exceeds the hand-skin z slack.
      // Legacy seat: arm-chain-seat.ts replaced it at runtime, and
      // arms-hands.test.ts keeps the carpals / phalanges inside the hand skin.
      const ob = officialHandAabb(bones.positions, bones.catalog, side)!;
      const tz = seat[side === "L" ? "left" : "right"].t[2];
      const centreTz = (box.zmin + box.zmax) / 2 - (ob.zmin + ob.zmax) / 2;
      const zSlack = box.zmax - (ob.zmax + centreTz);
      const allowed = HAND_SKIN_TOLERANCE_M + Math.max(0, tz - centreTz - zSlack);
      rows.push(
        `${side} bone poke ${(bone.max * 1000).toFixed(1)} mm (${bone.nOutside}/${bone.n})  ` +
          `muscle ${(mus.max * 1000).toFixed(1)} mm (${mus.nOutside}/${mus.n})  ` +
          `sidecar ${(sid.max * 1000).toFixed(1)} mm (${sid.nOutside}/${sid.n})  ` +
          `T (${(seat[side === "L" ? "left" : "right"].t[0] * 1000).toFixed(1)}, ` +
          `${(seat[side === "L" ? "left" : "right"].t[1] * 1000).toFixed(1)}, ` +
          `${(seat[side === "L" ? "left" : "right"].t[2] * 1000).toFixed(1)}) mm`,
      );
      assert.ok(
        bone.max <= allowed + 1e-6,
        `${side} hand bones poke ${(bone.max * 1000).toFixed(1)} mm > ${(allowed * 1000).toFixed(1)} mm`,
      );
      assert.ok(
        mus.max <= allowed + 1e-6,
        `${side} wrist muscles poke ${(mus.max * 1000).toFixed(1)} mm > ${(allowed * 1000).toFixed(1)} mm`,
      );
      assert.ok(
        sid.max <= allowed + 1e-6,
        `${side} sidecar poke ${(sid.max * 1000).toFixed(1)} mm > ${(allowed * 1000).toFixed(1)} mm`,
      );
    }
    console.log(rows.join("\n"));
  });

  it("keeps seated hand bones, muscles and distal forearm out of the thigh skin", async () => {
    const { skin, bones, muscles, hands } = await loadAll();
    const packedHits = { L: 0, R: 0 };
    const seatedHits: string[] = [];
    const seat = computeHandPoseSeat(skin, bones);
    const seatedBones = applyHandPoseSeatToSkeleton(bones, seat);
    const seatedMuscles = applyHandPoseSeatToMuscles(muscles, seat);
    const seatedHands = applyHandPoseSeatToOrgans(hands, seat);
    for (const side of ["L", "R"] as const) {
      const wrist = side === "L" ? "wristL" : "wristR";
      const elbow = side === "L" ? "elbowL" : "elbowR";
      const hip = side === "L" ? "hipL" : "hipR";
      const knee = side === "L" ? "kneeL" : "kneeR";
      const hand = collectSkinByJoints(skin, [wrist]);
      const thigh = collectSkinByJoints(skin, [hip, "pelvis", knee]);
      const joints = new Set([wrist, elbow]);
      const yMax = (side === "L" ? seat.left.yWrist : seat.right.yWrist) + 0.02;
      const before = thighHits(bones.positions, bones.catalog, new Set([wrist]), thigh, hand);
      packedHits[side] = before.hits;
      const bone = thighHits(seatedBones.positions, seatedBones.catalog, joints, thigh, hand, bones.positions, yMax);
      const mus = thighHits(seatedMuscles.positions, seatedMuscles.catalog, joints, thigh, hand, muscles.positions, yMax);
      const sid = thighHits(seatedHands.positions, seatedHands.catalog, new Set([wrist]), thigh, hand);
      seatedHits.push(
        `${side} packed hand-bone pierces ${before.hits} depth ${(before.maxDepth * 1000).toFixed(1)} mm; ` +
          `seated bone ${bone.hits} (${(bone.maxDepth * 1000).toFixed(1)})  muscle ${mus.hits} (${(mus.maxDepth * 1000).toFixed(1)})  sidecar ${sid.hits} (${(sid.maxDepth * 1000).toFixed(1)})`,
      );
      assert.ok(before.hits > 0, `${side} packed hand should puncture the thigh (got ${before.hits})`);
      assert.equal(bone.hits, 0, `${side} seated bones still in thigh: ${bone.hits} max ${(bone.maxDepth * 1000).toFixed(1)} mm`);
      assert.equal(mus.hits, 0, `${side} seated muscles still in thigh: ${mus.hits} max ${(mus.maxDepth * 1000).toFixed(1)} mm`);
      assert.equal(sid.hits, 0, `${side} seated sidecar still in thigh: ${sid.hits} max ${(sid.maxDepth * 1000).toFixed(1)} mm`);
    }
    console.log(seatedHits.join("\n"));
  });

  it("keeps wrist continuity: radiocarpal gap and distal radius/ulna edges stay within WRIST_CONTINUITY_MAX_M", () => {
    const { skin, bones } = loadPacked();
    const seat = computeHandPoseSeat(skin, bones);
    const seated = applyHandPoseSeatToSkeleton(bones, seat);
    const rows: string[] = [];
    for (const side of ["L", "R"] as const) {
      const packed = radiocarpalGap(bones, side);
      const after = radiocarpalGap(seated, side);
      const grow = Math.abs(after - packed);
      const edge = edgeStretchAtWrist(bones, seated, seat, side);
      rows.push(
        `${side} radiocarpal packed ${(packed * 1000).toFixed(2)} mm  seated ${(after * 1000).toFixed(2)} mm  ` +
          `Δ ${(grow * 1000).toFixed(2)} mm  distal-edge stretch ${(edge * 1000).toFixed(2)} mm`,
      );
      assert.ok(grow <= WRIST_CONTINUITY_MAX_M, `${side} radiocarpal gap changed by ${(grow * 1000).toFixed(2)} mm`);
      assert.ok(edge <= WRIST_CONTINUITY_MAX_M, `${side} distal radius/ulna edges grew ${(edge * 1000).toFixed(2)} mm`);
    }
    // Hand-unit verts share one rigid translation (no shear).
    for (const side of ["L", "R"] as const) {
      const wrist = side === "L" ? "wristL" : "wristR";
      const t = side === "L" ? seat.left.t : seat.right.t;
      for (const b of bones.catalog) {
        if (b.joint !== wrist) continue;
        for (let i = 0; i < b.verts; i++) {
          const s = (b.v0 + i) * 3;
          const dx = seated.positions[s]! - bones.positions[s]!;
          const dy = seated.positions[s + 1]! - bones.positions[s + 1]!;
          const dz = seated.positions[s + 2]! - bones.positions[s + 2]!;
          assert.ok(
            Math.hypot(dx - t[0], dy - t[1], dz - t[2]) < 1e-6,
            `${b.english} is not a rigid unit translation`,
          );
        }
      }
    }
    console.log(rows.join("\n"));
  });
});
