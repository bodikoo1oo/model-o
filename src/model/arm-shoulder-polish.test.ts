/**
 * Arm / shoulder polish on the integrated display chain (same steps and order
 * as MannequinView): biceps and coracobrachialis origins on the coracoid apex /
 * supraglenoid tubercle (Gray 1918) inside the skin, the pectoralis major
 * tendon on its pack humeral relation (crest of the greater tubercle), and
 * the shoulder contour field (deltoid / trapezius / infraspinatus) volume-
 * neutral without torn edges, the trapezius / infraspinatus seated from
 * the pack onto the seated axis and girdle (Gray 1918), and a local
 * volume-preserving fairing of the trapezius / deltoid seam and the front
 * of the deltoid cap.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { loadMakeHumanSkin, type MakeHumanSkinData } from "./mh-skin.ts";
import { loadHraFat } from "./hra-fat.ts";
import { wrapSkinOverOfficialBreast } from "./breast-envelope.ts";
import { fairHipStep } from "./hip-fairing.ts";
import { softenPelvicNormals } from "./skin-shading.ts";
import { loadBodyPartsSkeleton, type SkeletonData } from "./bp3d-bones.ts";
import { loadOfficialHandBones, withOfficialHandBones } from "./official-hand-bones.ts";
import { seatLegSkeleton, loadLegSidecars, reseatLegMuscles, finishLegMuscles } from "./leg-seat-pipeline.ts";
import { computeArmChainSeat, applyArmChainSeatToSkeleton, applyArmChainSeatToMuscles, applyArmSleeveToMuscles, reattachHumeralInsertions, applyAffine, type ArmChainSeat } from "./arm-chain-seat.ts";
import { computeFingerSeat, applyFingerSeatToSkeleton, applyFingerSeatToMuscles } from "./finger-seat.ts";
import { computeSpineSeat, applySpineSeatToSkeleton, applySpineSeatToMuscles, capLarynxInsideSkin } from "./spine-seat.ts";
import { loadHeadFollow, followHeadMuscles, followLaryngealCartilage, wrapLarynxWithInfrahyoids } from "./head-follow.ts";
import { loadBp3dCartilage } from "./bp3d-cartilage.ts";
import { loadBodyPartsMuscles, type MusclesData } from "./bp3d-muscles.ts";
import { seatMusclesInsideEnvelope } from "./muscle-envelope.ts";
import { applyShoulderCapToMuscles } from "./shoulder-cap.ts";
import { loadCostalCartilage, seatCostalCartilage } from "./costal-cartilage-seat.ts";
import { alignRibEndsToSternum, fitChestWallInSkin, seatPectoralsOnChestWall, applyWallFieldsToMuscles } from "./chest-wall-seat.ts";
import { computeScapulaSeat, applyScapulaSeatToSkeleton, applyScapulaSeatToMuscles } from "./scapula-seat.ts";
import { hyoidSeat, seatHyoidOnLarynx, followHyoidMuscles } from "./hyoid-seat.ts";
import { mergeIliotibialTracts, loadBp3dIliotibial } from "./bp3d-iliotibial.ts";
import { seatPrevertebralNeck } from "./pharynx-seat.ts";
import { smoothGirdleEnvelope } from "./girdle-envelope-smooth.ts";
import { seatSerratusOnRibs } from "./serratus-rib-seat.ts";
import { smoothLumbarSheet } from "./lumbar-sheet-smooth.ts";
import { seatIliopsoasOnSpine } from "./psoas-seat.ts";
import { seatLatissimusBehindCrest } from "./lat-crest-seat.ts";
import { seatGluteusOnCrest } from "./gluteal-crest-seat.ts";
import { seatSternocleidomastoid } from "./scm-seat.ts";
import { makeMeshSdf } from "./mesh-sdf.ts";
import { seatArmFlexors, reattachPecInsertion, insideSkinByParity, PEC_BAND_M, type FlexorReport } from "./arm-flexor-seat.ts";
import { smoothShoulderContour, meshVolume, flippedFaces, CONTOUR_RE, type ContourReport } from "./shoulder-contour.ts";
import { seatDeltoid, DELTOID_CLAV_BAND_M, type DeltoidReport } from "./deltoid-seat.ts";
import { seatTrapAndInfra, type SheetReport } from "./trap-infra-seat.ts";
import { fairShoulderSeam, type SeamReport } from "./shoulder-seam.ts";
import { makePointGrid } from "./point-grid.ts";
import { applyDisplayVerticalRemap } from "./vertical-remap.ts";

const PUB = join(dirname(fileURLToPath(import.meta.url)), "../../public");
const realFetch = globalThis.fetch;

let skin: MakeHumanSkinData, raw: MusclesData, wrapped: MusclesData, scm: MusclesData, flexed: MusclesData, trapSeated: MusclesData, contoured: MusclesData, faired: MusclesData;
let arm: ArmChainSeat, bones: SkeletonData, bonesPacked: SkeletonData, deltoidSeated: MusclesData;
const flexRep: FlexorReport = {};
const contourRep: ContourReport = {};
const deltRep: DeltoidReport = {};
const sheetRep: SheetReport = {};
const seamRep: SeamReport = {};

before(async () => {
  globalThis.fetch = (async (u: string | URL) => {
    const b = readFileSync(PUB + String(u).split("?")[0]);
    return { ok: true, status: 200, arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), json: async () => JSON.parse(b.toString("utf8")), text: async () => b.toString("utf8") };
  }) as unknown as typeof fetch;
  try {
    const fat = await loadHraFat();
    skin = softenPelvicNormals(fairHipStep(wrapSkinOverOfficialBreast(await loadMakeHumanSkin(), fat).skin).skin);
    const skelRaw = await loadBodyPartsSkeleton();
    bonesPacked = skelRaw;
    const side = await loadLegSidecars();
    const legSeated = seatLegSkeleton(skin, skelRaw, side.fibula, side.reseat, side.chain, side.hip);
    const withHands = withOfficialHandBones(legSeated.skeleton, await loadOfficialHandBones());
    arm = computeArmChainSeat(skin, withHands);
    const chained = applyArmChainSeatToSkeleton(withHands, arm);
    const fingerSeat = computeFingerSeat(skin, chained, arm);
    let sk = applyFingerSeatToSkeleton(chained, fingerSeat);
    const packedCartilage = await loadBp3dCartilage();
    const spineSeat = computeSpineSeat(skin, sk, packedCartilage);
    sk = applySpineSeatToSkeleton(sk, spineSeat);
    const costalRaw = await loadCostalCartilage();
    const aligned = alignRibEndsToSternum(skelRaw, sk, costalRaw);
    const fit = fitChestWallInSkin(aligned, seatCostalCartilage(costalRaw, skelRaw, aligned), skin);
    sk = fit.bones;
    const scapSeat = computeScapulaSeat(skin, sk, arm);
    sk = applyScapulaSeatToSkeleton(sk, scapSeat);
    const capLarynx = (c: Parameters<typeof capLarynxInsideSkin>[0]) => capLarynxInsideSkin(c, skin, spineSeat).data;
    const headFollow = await loadHeadFollow();
    const hy = hyoidSeat(packedCartilage, capLarynx(followLaryngealCartilage(packedCartilage, sk, headFollow, skin)), sk);
    const bonesBeforeHyoid = sk;
    bones = seatHyoidOnLarynx(sk, hy.shift);
    raw = mergeIliotibialTracts(await loadBodyPartsMuscles(), await loadBp3dIliotibial());
    const legPacked = reseatLegMuscles(raw, legSeated.legs);
    const headFollowed = followHeadMuscles(legPacked, headFollow);
    const followed = applySpineSeatToMuscles(headFollowed, spineSeat, legPacked);
    const earlyCartilage = await loadBp3dCartilage();
    const earlySeated = capLarynx(followLaryngealCartilage(earlyCartilage, bones, headFollow, skin));
    wrapped = wrapLarynxWithInfrahyoids(followed, earlySeated, raw, earlyCartilage, skin);
    wrapped = seatPrevertebralNeck(wrapped, bones, earlySeated);
    wrapped = followHyoidMuscles(wrapped, bonesBeforeHyoid, earlySeated, hy.shift, hy.larynx, raw, undefined, skin);
    const sleeved = applyArmSleeveToMuscles(applyShoulderCapToMuscles(applyArmChainSeatToMuscles(wrapped, arm), skin, arm), skin, arm);
    const fingered = applyFingerSeatToMuscles(sleeved, fingerSeat, arm);
    const handSeated = applyScapulaSeatToMuscles(fingered, scapSeat);
    const enveloped = seatMusclesInsideEnvelope(handSeated, skin, fat).muscles;
    finishLegMuscles(handSeated, enveloped, skin, legSeated.legs);
    const girdled = smoothGirdleEnvelope(handSeated, reattachHumeralInsertions(enveloped, wrapped, arm));
    const sacralBase = spineSeat?.chain ? spineSeat.stations.find((s) => s.name === "sacral base")?.y ?? NaN : NaN;
    const sheeted = smoothLumbarSheet(headFollowed, seatSerratusOnRibs(girdled, bones), sacralBase, skin);
    const latSeated = seatGluteusOnCrest(seatLatissimusBehindCrest(seatIliopsoasOnSpine(raw, sheeted, skelRaw, bones), bones, skin), bones);
    const chestSeated = seatPectoralsOnChestWall(applyWallFieldsToMuscles(latSeated, fit.fields), bones, fit.costal, skin);
    scm = seatSternocleidomastoid(chestSeated, bones, skin);
    deltoidSeated = seatDeltoid(scm, wrapped, skelRaw, bones, skin, deltRep);
    flexed = reattachPecInsertion(seatArmFlexors(deltoidSeated, wrapped, bones, arm, skin, flexRep), wrapped, arm);
    trapSeated = seatTrapAndInfra(flexed, raw, bonesPacked, bones, skin, sheetRep);
    contoured = smoothShoulderContour(trapSeated, skin, contourRep);
    faired = fairShoulderSeam(contoured, skin, seamRep, raw.positions);
    applyDisplayVerticalRemap({
      skin,
      skeleton: { positions: bones.positions, catalog: bones.catalog, ymin: bones.ymin, ymax: bones.ymax, kind: "skeleton" },
      meshes: [
        { positions: raw.positions, catalog: raw.catalog, ymin: raw.ymin, ymax: raw.ymax, kind: "muscles", indices: raw.indices },
        { positions: scm.positions, catalog: scm.catalog, ymin: scm.ymin, ymax: scm.ymax, kind: "muscles", indices: scm.indices },
        { positions: deltoidSeated.positions, catalog: deltoidSeated.catalog, ymin: deltoidSeated.ymin, ymax: deltoidSeated.ymax, kind: "muscles", indices: deltoidSeated.indices },
        { positions: flexed.positions, catalog: flexed.catalog, ymin: flexed.ymin, ymax: flexed.ymax, kind: "muscles", indices: flexed.indices },
        { positions: trapSeated.positions, catalog: trapSeated.catalog, ymin: trapSeated.ymin, ymax: trapSeated.ymax, kind: "muscles", indices: trapSeated.indices },
        { positions: contoured.positions, catalog: contoured.catalog, ymin: contoured.ymin, ymax: contoured.ymax, kind: "muscles", indices: contoured.indices, keepInside: true },
        { positions: faired.positions, catalog: faired.catalog, ymin: faired.ymin, ymax: faired.ymax, kind: "muscles", indices: faired.indices, keepInside: true },
      ],
    });
  } finally {
    globalThis.fetch = realFetch;
  }
});

const entry = (id: string) => raw.catalog.find((m) => m.id === id)!;
function over2(id: string, A: ArrayLike<number>, B: ArrayLike<number>) {
  const e = entry(id);
  let n = 0, k = 0;
  for (let t = e.i0; t < e.i0 + e.indices; t += 3) for (const [p, q] of [[0, 1], [1, 2], [2, 0]] as const) {
    const a = (e.v0 + raw.indices[t + p]!) * 3, b = (e.v0 + raw.indices[t + q]!) * 3;
    const l0 = Math.hypot(A[a]! - A[b]!, A[a + 1]! - A[b + 1]!, A[a + 2]! - A[b + 2]!);
    if (l0 < 1e-5) continue;
    n++;
    if (Math.hypot(B[a]! - B[b]!, B[a + 1]! - B[b + 1]!, B[a + 2]! - B[b + 2]!) / l0 > 2) k++;
  }
  return k / n;
}
function outsideSkin(id: string, P: ArrayLike<number>) {
  const sdf = makeMeshSdf(skin.positions, skin.indices, skin.normals, 0.01);
  const e = entry(id);
  let n = 0;
  for (let i = 0; i < e.verts; i++) {
    const k = (e.v0 + i) * 3;
    const d = sdf(P[k]!, P[k + 1]!, P[k + 2]!).d;
    if (Number.isFinite(d) && d > 0 && !insideSkinByParity(skin, P[k]!, P[k + 1]!, P[k + 2]!)) n++;
  }
  return n;
}

describe("arm and shoulder polish on the integrated chain", () => {
  it("deltoid keeps >= 85 % of the official volume (female MRI 243.2 ± 47.2 cm³, Vidt 2012), inside the skin, no torn edges", () => {
    for (const s of ["l", "r"] as const) {
      const id = `deltoid_${s}`, e = entry(id);
      const v0 = meshVolume(raw, e, wrapped.positions), v = meshVolume(raw, e, contoured.positions);
      assert.ok(v >= 0.85 * v0, `${id} ${(v * 1e6).toFixed(1)} of ${(v0 * 1e6).toFixed(1)} cm³`);
      assert.ok(v * 1e6 >= 243.2 - 47.2 && v * 1e6 <= 243.2 + 47.2, `${id} ${(v * 1e6).toFixed(1)} cm³ vs female 243.2 ± 47.2`);
      assert.equal(outsideSkin(id, contoured.positions), 0, `${id} outside the skin`);
      const f = over2(id, raw.positions, contoured.positions);
      assert.ok(f <= 0.01, `${id} >2x vs pack ${(f * 100).toFixed(2)} %`);
      const fl = flippedFaces(raw, e, wrapped.positions, contoured.positions).length / (e.indices / 3);
      assert.ok(fl <= 0.015, `${id} faces turned over vs the pack ${(fl * 100).toFixed(2)} %`);
    }
  });
  it("deltoid origin: clavicular band back on the seated clavicle, acromial part on the seated scapula", () => {
    for (const [s, side] of [["l", "left"], ["r", "right"]] as const) {
      const e = entry(`deltoid_${s}`);
      const pts = (S: SkeletonData, n: string) => { const b = S.catalog.find((x) => x.english === `${side} ${n}`)!; const o: number[] = []; for (let i = 0; i < b.verts; i++) o.push(S.positions[(b.v0 + i) * 3]!, S.positions[(b.v0 + i) * 3 + 1]!, S.positions[(b.v0 + i) * 3 + 2]!); return o; };
      const cP = makePointGrid(pts(bonesPacked, "clavicle")), cF = makePointGrid(pts(bones, "clavicle"));
      const sP = makePointGrid(pts(bonesPacked, "scapula")), sF = makePointGrid(pts(bones, "scapula"));
      const dc: number[] = [], ds: number[] = [];
      for (let i = 0; i < e.verts; i++) {
        const k = (e.v0 + i) * 3, W = wrapped.positions, X = deltoidSeated.positions;
        if (cP.nearest(W[k]!, W[k + 1]!, W[k + 2]!, 0.05) <= DELTOID_CLAV_BAND_M) dc.push(cF.nearest(X[k]!, X[k + 1]!, X[k + 2]!, 0.2));
        if (sP.nearest(W[k]!, W[k + 1]!, W[k + 2]!, 0.05) <= 0.004) ds.push(sF.nearest(X[k]!, X[k + 1]!, X[k + 2]!, 0.2));
      }
      dc.sort((a, b) => a - b); ds.sort((a, b) => a - b);
      assert.ok(dc.length > 50 && dc[dc.length >> 1]! < 0.008, `${side} clavicular origin median ${(dc[dc.length >> 1]! * 1e3).toFixed(1)} mm`);
      assert.ok(ds.length > 50 && ds[ds.length >> 1]! < 0.006, `${side} scapular origin median ${(ds[ds.length >> 1]! * 1e3).toFixed(1)} mm`);
    }
  });
  it("coracobrachialis within 10 % of the official volume", () => {
    for (const s of ["l", "r"]) {
      const e = entry(`coracobrachialis_${s}`);
      const dv = meshVolume(raw, e, contoured.positions) / meshVolume(raw, e, raw.positions) - 1;
      assert.ok(Math.abs(dv) <= 0.1, `coracobrachialis_${s} ${(dv * 100).toFixed(1)} %`);
    }
  });
  it("biceps / coracobrachialis origins within 5 mm of the coracoid apex / supraglenoid tubercle", () => {
    const keys = Object.keys(flexRep);
    assert.ok(keys.length >= 6, `heads seated: ${keys.join(", ")}`);
    for (const [k, v] of Object.entries(flexRep)) assert.ok(v.after < 0.005, `${k}: ${(v.before * 1e3).toFixed(1)} -> ${(v.after * 1e3).toFixed(1)} mm`);
  });
  it("biceps / coracobrachialis: 0 vertices outside the skin, ≤ 1 % of edges > 2x the official pack", () => {
    for (const id of ["biceps_brachii_l", "biceps_brachii_r", "coracobrachialis_l", "coracobrachialis_r"]) {
      assert.equal(outsideSkin(id, contoured.positions), 0, id);
      const f = over2(id, raw.positions, contoured.positions);
      assert.ok(f <= 0.01, `${id} ${(f * 100).toFixed(2)} %`);
    }
  });
  it("pectoralis major tendon on its pack humerus relation (crest of the greater tubercle), median ≤ 6 mm", () => {
    for (const s of ["l", "r"] as const) {
      const seat = s === "l" ? arm.left : arm.right;
      const e = entry(`pectoralis_major_${s}`), H = seat.humerusPts;
      const d: number[] = [];
      for (let i = 0; i < e.verts; i++) {
        const k = (e.v0 + i) * 3, P = wrapped.positions;
        let m = Infinity;
        for (let j = 0; j < H.length; j += 3) m = Math.min(m, (H[j]! - P[k]!) ** 2 + (H[j + 1]! - P[k + 1]!) ** 2 + (H[j + 2]! - P[k + 2]!) ** 2);
        if (Math.sqrt(m) > PEC_BAND_M) continue;
        const q = applyAffine(seat.U, P[k]!, P[k + 1]!, P[k + 2]!), X = contoured.positions;
        d.push(Math.hypot(X[k]! - q[0], X[k + 1]! - q[1], X[k + 2]! - q[2]));
      }
      d.sort((a, b) => a - b);
      assert.ok(d.length > 10 && d[d.length >> 1]! < 0.006, `pec ${s} median ${(d[d.length >> 1]! * 1e3).toFixed(1)} mm`);
      const f = over2(`pectoralis_major_${s}`, scm.positions, contoured.positions);
      assert.ok(f <= 0.002, `pec ${s} added >2x ${(f * 100).toFixed(2)} %`);
    }
  });
  it("shoulder contour: volume within 1 %, outer depth more even, no torn edges, inside the skin", () => {
    const ids = raw.catalog.filter((m) => CONTOUR_RE.test(m.id)).map((m) => m.id);
    assert.equal(ids.length, 6);
    for (const id of ids) {
      const r = contourRep[id]!;
      assert.ok(r, id);
      const dv = meshVolume(raw, entry(id), contoured.positions) / meshVolume(raw, entry(id), trapSeated.positions) - 1;
      assert.ok(Math.abs(dv) < 0.01, `${id} volume ${(dv * 100).toFixed(2)} %`);
      assert.ok(r.rmsAfter < r.rmsBefore * 0.95, `${id} depth residual ${(r.rmsBefore * 1e3).toFixed(2)} -> ${(r.rmsAfter * 1e3).toFixed(2)} mm`);
      const f = over2(id, trapSeated.positions, contoured.positions);
      assert.ok(f <= 0.005, `${id} added >2x ${(f * 100).toFixed(2)} %`);
      if (!/^infraspinatus/.test(id)) {
        const fl = flippedFaces(raw, entry(id), trapSeated.positions, contoured.positions).length / (entry(id).indices / 3);
        assert.ok(fl <= 0.003, `${id} faces turned over by the contour ${(fl * 100).toFixed(2)} %`);
      }
      assert.ok(over2(id, raw.positions, contoured.positions) <= 0.01, `${id} >2x vs pack`);
      assert.equal(outsideSkin(id, contoured.positions), 0, `${id} outside the skin`);
    }
  });
  it("infraspinatus keeps >= 85 % of the official volume (female MRI 80.7 ± 11.5 cm³, Vidt 2012), inside the skin, no torn edges", () => {
    for (const s of ["l", "r"] as const) {
      const id = `infraspinatus_${s}`, e = entry(id);
      const v0 = meshVolume(raw, e, raw.positions), v = meshVolume(raw, e, contoured.positions);
      assert.ok(v >= 0.85 * v0, `${id} ${(v * 1e6).toFixed(1)} of ${(v0 * 1e6).toFixed(1)} cm³`);
      assert.ok(v * 1e6 >= 80.7 - 11.5 && v * 1e6 <= 80.7 + 11.5, `${id} ${(v * 1e6).toFixed(1)} cm³ vs female 80.7 ± 11.5`);
      assert.equal(outsideSkin(id, contoured.positions), 0, `${id} outside the skin`);
      assert.ok(over2(id, raw.positions, contoured.positions) <= 0.01, `${id} >2x vs pack`);
      const fl = flippedFaces(raw, e, raw.positions, contoured.positions).length / (e.indices / 3);
      assert.ok(fl <= 0.003, `${id} flipped vs pack ${(fl * 100).toFixed(2)} %`);
    }
  });
  it("trapezius seat: 0 verts outside the skin, <= 1 % edges >2x, flipped <= 0.3 %", () => {
    for (const s of ["l", "r"] as const) {
      const id = `trapezius_${s}`, e = entry(id);
      assert.equal(outsideSkin(id, trapSeated.positions), 0, `${id} outside the skin after the seat`);
      assert.equal(outsideSkin(id, contoured.positions), 0, `${id} outside the skin after contour`);
      assert.ok(over2(id, raw.positions, trapSeated.positions) <= 0.01, `${id} >2x vs pack after the seat`);
      const fl = flippedFaces(raw, e, raw.positions, trapSeated.positions).length / (e.indices / 3);
      assert.ok(fl <= 0.003, `${id} flipped vs pack after the seat ${(fl * 100).toFixed(2)} %`);
    }
  });
  it("trapezius volume: >= 85 % of official, or the official sheet does not fit under the female skin without tearing", () => {
    // Official 222 cm3 (p50 upper-trap thickness 17.4 mm) is thicker than
    // ultrasound of the upper trapezius in women at the acromion-C7 midpoint
    // (A-mode 10.43 +- 2.59 mm muscle, 8.73 +- 2.67 mm fat). If the follow from
    // the pack already has >= 85 % volume but the inward skin fit has to drop
    // below 85 % to stay inside with flips <= 0.3 % and edges >2x <= 1 %, the
    // official volume is not forced.
    for (const s of ["l", "r"] as const) {
      const id = `trapezius_${s}`, r = sheetRep[id]!;
      assert.ok(r, id);
      if (r.volAfter >= 0.85 * r.volPack) continue;
      assert.ok(r.volFollow >= 0.85 * r.volPack, `${id} follow ${(r.volFollow * 1e6).toFixed(1)} of ${(r.volPack * 1e6).toFixed(1)} cm3`);
      assert.ok(r.volPushed < 0.85 * r.volPack, `${id} after the inward skin fit ${(r.volPushed * 1e6).toFixed(1)} cm3: official sheet did not fit under the skin`);
      assert.ok(r.volAfter + 1e-9 >= r.volPushed, `${id} thicken lost volume`);
    }
  });
  it("trapezius attachments: origin on the seated axis (occiput / C7-T12), insertion on the seated scapula / clavicle (Gray 1918)", () => {
    for (const [s, side] of [["l", "left"], ["r", "right"]] as const) {
      const e = entry(`trapezius_${s}`);
      const pts = (S: SkeletonData, n: string) => { const b = S.catalog.find((x) => x.english === n)!; const o: number[] = []; for (let i = 0; i < b.verts; i++) o.push(S.positions[(b.v0 + i) * 3]!, S.positions[(b.v0 + i) * 3 + 1]!, S.positions[(b.v0 + i) * 3 + 2]!); return o; };
      const axisP = makePointGrid([...pts(bonesPacked, "occipital bone"), ...pts(bonesPacked, "seventh cervical vertebra"), ...pts(bonesPacked, "twelfth thoracic vertebra")]);
      const axisF = makePointGrid([...pts(bones, "occipital bone"), ...pts(bones, "seventh cervical vertebra"), ...pts(bones, "twelfth thoracic vertebra")]);
      const scP = makePointGrid(pts(bonesPacked, `${side} scapula`)), scF = makePointGrid(pts(bones, `${side} scapula`));
      const clP = makePointGrid(pts(bonesPacked, `${side} clavicle`)), clF = makePointGrid(pts(bones, `${side} clavicle`));
      const dAxis: number[] = [], packIns: number[] = [], seatIns: number[] = [];
      const W = raw.positions, X = trapSeated.positions;
      const cand: { pack: number; seat: number }[] = [];
      for (let i = 0; i < e.verts; i++) {
        const k = (e.v0 + i) * 3;
        if (axisP.nearest(W[k]!, W[k + 1]!, W[k + 2]!, 0.08) <= 0.012) dAxis.push(axisF.nearest(X[k]!, X[k + 1]!, X[k + 2]!, 0.2));
        const ds = scP.nearest(W[k]!, W[k + 1]!, W[k + 2]!, 0.2), dc = clP.nearest(W[k]!, W[k + 1]!, W[k + 2]!, 0.2);
        const pack = Math.min(ds, dc);
        const seat = (ds <= dc ? scF : clF).nearest(X[k]!, X[k + 1]!, X[k + 2]!, 0.2);
        cand.push({ pack, seat });
      }
      cand.sort((a, b) => a.pack - b.pack);
      const nearest = cand.slice(0, 200);
      for (const c of nearest) { packIns.push(c.pack); seatIns.push(c.seat); }
      dAxis.sort((a, b) => a - b); packIns.sort((a, b) => a - b); seatIns.sort((a, b) => a - b);
      const mid = (a: number[]) => a[a.length >> 1]!;
      assert.ok(dAxis.length > 20 && mid(dAxis) < 0.012, `${side} axis origin median ${(mid(dAxis) * 1e3).toFixed(1)} mm (n=${dAxis.length})`);
      // The official left trapezius insertion sits off the pack scapula mesh
      // (0 verts within 8 mm). Compare the official offset to the seated one
      // for the 200 closest pack verts; the inward skin fit may add a little.
      assert.ok(nearest.length === 200, `${side} insertion sample`);
      assert.ok(mid(seatIns) <= mid(packIns) + 0.015, `${side} insertion pack ${(mid(packIns) * 1e3).toFixed(1)} -> seated ${(mid(seatIns) * 1e3).toFixed(1)} mm`);
    }
  });
  it("infraspinatus attachments: infraspinous fossa and greater tubercle (Gray 1918)", () => {
    for (const [s, side] of [["l", "left"], ["r", "right"]] as const) {
      const e = entry(`infraspinatus_${s}`);
      const pts = (S: SkeletonData, n: string) => { const b = S.catalog.find((x) => x.english === n)!; const o: number[] = []; for (let i = 0; i < b.verts; i++) o.push(S.positions[(b.v0 + i) * 3]!, S.positions[(b.v0 + i) * 3 + 1]!, S.positions[(b.v0 + i) * 3 + 2]!); return o; };
      const scP = makePointGrid(pts(bonesPacked, `${side} scapula`)), scF = makePointGrid(pts(bones, `${side} scapula`));
      const hP = makePointGrid(pts(bonesPacked, `${side} humerus`)), hF = makePointGrid(pts(bones, `${side} humerus`));
      const dSc: number[] = [], dH: number[] = [];
      const W = raw.positions, X = trapSeated.positions;
      for (let i = 0; i < e.verts; i++) {
        const k = (e.v0 + i) * 3;
        if (scP.nearest(W[k]!, W[k + 1]!, W[k + 2]!, 0.04) <= 0.006) dSc.push(scF.nearest(X[k]!, X[k + 1]!, X[k + 2]!, 0.2));
        if (hP.nearest(W[k]!, W[k + 1]!, W[k + 2]!, 0.04) <= 0.006) dH.push(hF.nearest(X[k]!, X[k + 1]!, X[k + 2]!, 0.2));
      }
      dSc.sort((a, b) => a - b); dH.sort((a, b) => a - b);
      assert.ok(dSc.length > 20 && dSc[dSc.length >> 1]! < 0.010, `${side} fossa median ${(dSc[dSc.length >> 1]! * 1e3).toFixed(1)} mm (n=${dSc.length})`);
      assert.ok(dH.length > 5 && dH[dH.length >> 1]! < 0.012, `${side} greater tubercle median ${(dH[dH.length >> 1]! * 1e3).toFixed(1)} mm (n=${dH.length})`);
    }
  });
  it("trapezius / deltoid seam and front cap: volume within 1 %, inside the skin, no torn edges", () => {
    for (const id of ["deltoid_l", "deltoid_r", "trapezius_l", "trapezius_r"] as const) {
      const e = entry(id);
      const dv = meshVolume(raw, e, faired.positions) / meshVolume(raw, e, contoured.positions) - 1;
      assert.ok(Math.abs(dv) < 0.01, `${id} volume ${(dv * 100).toFixed(2)} %`);
      assert.equal(outsideSkin(id, faired.positions), 0, `${id} outside the skin`);
      assert.ok(over2(id, contoured.positions, faired.positions) <= 0.01, `${id} >2x vs contour`);
      assert.ok(over2(id, raw.positions, faired.positions) <= 0.01, `${id} >2x vs pack`);
      const fl = flippedFaces(raw, e, contoured.positions, faired.positions).length / (e.indices / 3);
      assert.ok(fl <= 0.003, `${id} flipped vs contour ${(fl * 100).toFixed(2)} %`);
    }
    for (const s of ["l", "r"] as const) {
      const id = `deltoid_${s}`, e = entry(id);
      const v0 = meshVolume(raw, e, raw.positions), v = meshVolume(raw, e, faired.positions);
      assert.ok(v >= 0.85 * v0, `${id} ${(v * 1e6).toFixed(1)} of ${(v0 * 1e6).toFixed(1)} cm³`);
    }
  });

});
