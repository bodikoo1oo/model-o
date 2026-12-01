/**
 * Gluteus maximus' upper border on the seated posterior iliac crest
 * (gluteal-crest-seat.ts, Gray 1918 origin): in the default muscle view seen
 * from behind (orthographic z-lines, default-visible muscles only), the psoas
 * major is the back-most surface on far fewer lines; only the two glutei move,
 * only upward, by at most EDGE_MAX_M, and the border ends at or below the crest.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { loadMakeHumanSkin } from "./mh-skin.ts";
import { loadHraFat } from "./hra-fat.ts";
import { wrapSkinOverOfficialBreast } from "./breast-envelope.ts";
import { fairHipStep } from "./hip-fairing.ts";
import { softenPelvicNormals } from "./skin-shading.ts";
import { loadBodyPartsSkeleton, type SkeletonData } from "./bp3d-bones.ts";
import { loadOfficialHandBones, withOfficialHandBones } from "./official-hand-bones.ts";
import { seatLegSkeleton, loadLegSidecars, reseatLegMuscles, finishLegMuscles } from "./leg-seat-pipeline.ts";
import { computeArmChainSeat, applyArmChainSeatToSkeleton, applyArmChainSeatToMuscles, applyArmSleeveToMuscles, reattachHumeralInsertions } from "./arm-chain-seat.ts";
import { computeFingerSeat, applyFingerSeatToSkeleton, applyFingerSeatToMuscles } from "./finger-seat.ts";
import { computeSpineSeat, applySpineSeatToSkeleton, applySpineSeatToMuscles, capLarynxInsideSkin } from "./spine-seat.ts";
import { loadHeadFollow, followHeadMuscles, followLaryngealCartilage, wrapLarynxWithInfrahyoids } from "./head-follow.ts";
import { loadBp3dCartilage } from "./bp3d-cartilage.ts";
import { loadBodyPartsMuscles, type MusclesData } from "./bp3d-muscles.ts";
import { seatMusclesInsideEnvelope } from "./muscle-envelope.ts";
import { applyShoulderCapToMuscles } from "./shoulder-cap.ts";
import { smoothGirdleEnvelope } from "./girdle-envelope-smooth.ts";
import { seatSerratusOnRibs } from "./serratus-rib-seat.ts";
import { computeScapulaSeat, applyScapulaSeatToSkeleton, applyScapulaSeatToMuscles } from "./scapula-seat.ts";
import { seatIliopsoasOnSpine } from "./psoas-seat.ts";
import { smoothLumbarSheet } from "./lumbar-sheet-smooth.ts";
import { lineCrossings, meshOf } from "./kidney-seat.ts";
import { seatLatissimusBehindCrest } from "./lat-crest-seat.ts";
import { isDefaultMuscleVisible } from "./muscle-layers.ts";
import { CREST_BACK_Z_M, EDGE_MAX_M, GLUTE_IDS, seatGluteusOnCrest, type GluteCrestReport } from "./gluteal-crest-seat.ts";

const PUB = join(dirname(fileURLToPath(import.meta.url)), "../../public");
const realFetch = globalThis.fetch;

let bones: SkeletonData, before0: MusclesData, after: MusclesData;
const report: GluteCrestReport = {};
// The runtime muscle chain (MannequinView), as in chest-wall-seat.test.ts, without the chest wall.
before(async () => {
  globalThis.fetch = (async (u: string | URL) => {
    const b = readFileSync(PUB + String(u).split("?")[0]);
    return { ok: true, status: 200, arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), json: async () => JSON.parse(b.toString("utf8")), text: async () => b.toString("utf8") };
  }) as unknown as typeof fetch;
  try {
    const fat = await loadHraFat();
    const skin = softenPelvicNormals(fairHipStep(wrapSkinOverOfficialBreast(await loadMakeHumanSkin(), fat).skin).skin);
    const side = await loadLegSidecars();
    const raw = await loadBodyPartsSkeleton();
    const legSeated = seatLegSkeleton(skin, raw, side.fibula, side.reseat, side.chain, side.hip);
    const withHands = withOfficialHandBones(legSeated.skeleton, await loadOfficialHandBones());
    const arm = computeArmChainSeat(skin, withHands);
    const fingerSeat = computeFingerSeat(skin, applyArmChainSeatToSkeleton(withHands, arm), arm);
    const fingeredBones = applyFingerSeatToSkeleton(applyArmChainSeatToSkeleton(withHands, arm), fingerSeat);
    const spineSeat = computeSpineSeat(skin, fingeredBones);
    const spine = applySpineSeatToSkeleton(fingeredBones, spineSeat);
    const seat = computeScapulaSeat(skin, spine, arm);
    bones = applyScapulaSeatToSkeleton(spine, seat);
    const headFollow = await loadHeadFollow();
    const rawM = await loadBodyPartsMuscles();
    const pre = followHeadMuscles(reseatLegMuscles(rawM, legSeated.legs), headFollow);
    const followed = applySpineSeatToMuscles(pre, spineSeat);
    const earlyCart = await loadBp3dCartilage();
    const cart = capLarynxInsideSkin(followLaryngealCartilage(earlyCart, bones, headFollow, skin), skin, spineSeat).data;
    const wrapped = wrapLarynxWithInfrahyoids(followed, cart, rawM, earlyCart, skin);
    const sleeved = applyArmSleeveToMuscles(applyShoulderCapToMuscles(applyArmChainSeatToMuscles(wrapped, arm), skin, arm), skin, arm);
    const handSeated = applyScapulaSeatToMuscles(applyFingerSeatToMuscles(sleeved, fingerSeat, arm), seat);
    const enveloped = seatMusclesInsideEnvelope(handSeated, skin, fat).muscles;
    finishLegMuscles(handSeated, enveloped, skin, legSeated.legs);
    const sacralBase = spineSeat.chain ? spineSeat.stations.find((s) => s.name === "sacral base")?.y ?? NaN : NaN;
    const sheet = smoothLumbarSheet(pre, seatSerratusOnRibs(smoothGirdleEnvelope(handSeated, reattachHumeralInsertions(enveloped, wrapped, arm)), bones), sacralBase, skin);
    before0 = seatLatissimusBehindCrest(seatIliopsoasOnSpine(rawM, sheet, raw, bones), bones, skin);
    after = seatGluteusOnCrest(before0, bones, report);
  } finally {
    globalThis.fetch = realFetch;
  }
});

/** z-lines (2 mm) whose back-most default-visible muscle surface is a psoas. */
function psoasFromBehind(m: MusclesData): number {
  const back = new Map<number, [number, string]>();
  for (const e of m.catalog) {
    if (!isDefaultMuscleVisible(e.id, e.stem)) continue;
    for (const [k, z] of lineCrossings(meshOf(e.id, m, e))) { const b = back.get(k); if (!b || z[0]! < b[0]) back.set(k, [z[0]!, e.id]); }
  }
  let n = 0;
  for (const [, [, id]] of back) if (id.startsWith("psoas_major")) n++;
  return n;
}

describe("gluteus maximus up to the posterior iliac crest", () => {
  it("psoas seen from behind on far fewer lines", () => {
    const a = psoasFromBehind(before0), b = psoasFromBehind(after);
    console.log(`  psoas back-most lines ${a} -> ${b}`, JSON.stringify(report));
    assert.ok(a > 40);
    assert.ok(b <= 20);
  });
  it("only the glutei move, only up, at most EDGE_MAX_M; the border stays at or below the crest", () => {
    const moved = new Set<string>();
    for (const e of after.catalog) for (let i = e.v0 * 3; i < (e.v0 + e.verts) * 3; i++) if (after.positions[i] !== before0.positions[i]) { moved.add(e.id); break; }
    assert.deepEqual([...moved].sort(), Object.values(GLUTE_IDS).sort());
    for (const side of ["l", "r"] as const) {
      const e = after.catalog.find((c) => c.id === GLUTE_IDS[side])!, hip = bones.catalog.find((b) => b.english === (side === "l" ? "left hip bone" : "right hip bone"))!;
      let crest = -Infinity, top0 = -Infinity, top1 = -Infinity;
      for (let i = hip.v0; i < hip.v0 + hip.verts; i++) if (bones.positions[i * 3 + 2]! < CREST_BACK_Z_M) crest = Math.max(crest, bones.positions[i * 3 + 1]!);
      for (let i = e.v0; i < e.v0 + e.verts; i++) {
        const d = [0, 1, 2].map((c) => after.positions[i * 3 + c]! - before0.positions[i * 3 + c]!);
        assert.equal(d[0], 0); assert.equal(d[2], 0);
        assert.ok(d[1]! >= 0 && d[1]! <= EDGE_MAX_M + 1e-6);
        if (after.positions[i * 3 + 2]! < 0) { top0 = Math.max(top0, before0.positions[i * 3 + 1]!); top1 = Math.max(top1, after.positions[i * 3 + 1]!); }
      }
      console.log(`  ${GLUTE_IDS[side]}: back top ${(top0 * 1000).toFixed(1)} -> ${(top1 * 1000).toFixed(1)} mm, crest ${(crest * 1000).toFixed(1)} mm`);
      assert.ok(top1 <= crest + 1e-6);
    }
  });
});
