/**
 * Anterior chest wall (chest-wall-seat.ts) on the full runtime chain (as in
 * shoulder-integration.test.ts): rib ends 1–7 with the sternum (cartilage 1
 * no longer stretched ×1.6), sternum / ribs 1–10 / costal cartilages inside
 * the skin (Lemon et al. 2021 cover), cartilage–rib ≤ 1 mm and
 * cartilage–sternum ≤ 1.5 mm, pectoralis major's deep face ≥ 1 mm in front of
 * cartilages and sternum wherever it lies over them, no sheet outside the skin.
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
import { loadCostalCartilage, seatCostalCartilage, STERNAL_PARTS, type CostalEntry } from "./costal-cartilage-seat.ts";
import type { OrgansData } from "./hra-organs.ts";
import { makeMeshSdf } from "./mesh-sdf.ts";
import { lineCrossings, meshOf } from "./kidney-seat.ts";
import { applyDisplayVerticalRemap } from "./vertical-remap.ts";
import {
  alignRibEndsToSternum, applyWallFieldsToMuscles, fitChestWallInSkin, frontLines, invertedFaces, seatPectoralsOnChestWall, skinFront,
  MARGIN_SHEETS, PEC_CLEARANCE_M, PEC_MAJOR, WALL_RIBS, type ChestWallReport, type RibAlign,
} from "./chest-wall-seat.ts";

const PUB = join(dirname(fileURLToPath(import.meta.url)), "../../public");
const realFetch = globalThis.fetch;
const mm = (m: number) => (m * 1000).toFixed(1);

let skin: MakeHumanSkinData, raw: SkeletonData, spine: SkeletonData, bones: SkeletonData, costalRaw: OrgansData, costalSpine: OrgansData, costal: OrgansData;
let before0: MusclesData, muscles: MusclesData, ms = 0;
const align: RibAlign = {}, report: Partial<ChestWallReport> = {};

before(async () => {
  globalThis.fetch = (async (u: string | URL) => {
    const b = readFileSync(PUB + String(u).split("?")[0]);
    return { ok: true, status: 200, arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), json: async () => JSON.parse(b.toString("utf8")), text: async () => b.toString("utf8") };
  }) as unknown as typeof fetch;
  try {
    const fat = await loadHraFat();
    skin = softenPelvicNormals(fairHipStep(wrapSkinOverOfficialBreast(await loadMakeHumanSkin(), fat).skin).skin);
    const side = await loadLegSidecars();
    raw = await loadBodyPartsSkeleton();
    const legSeated = seatLegSkeleton(skin, raw, side.fibula, side.reseat, side.chain, side.hip);
    const withHands = withOfficialHandBones(legSeated.skeleton, await loadOfficialHandBones());
    const arm = computeArmChainSeat(skin, withHands);
    const fingerSeat = computeFingerSeat(skin, applyArmChainSeatToSkeleton(withHands, arm), arm);
    const fingeredBones = applyFingerSeatToSkeleton(applyArmChainSeatToSkeleton(withHands, arm), fingerSeat);
    const spineSeat = computeSpineSeat(skin, fingeredBones);
    spine = applySpineSeatToSkeleton(fingeredBones, spineSeat);
    costalRaw = await loadCostalCartilage();
    costalSpine = seatCostalCartilage(costalRaw, raw, spine);
    const t0 = performance.now();
    const aligned = alignRibEndsToSternum(raw, spine, costalRaw, align);
    ms += performance.now() - t0;
    const onAligned = seatCostalCartilage(costalRaw, raw, aligned); // (the costal seat itself, ~13 s, is timed in its own test file)
    const t2 = performance.now();
    const fit = fitChestWallInSkin(aligned, onAligned, skin, report);
    ms += performance.now() - t2;
    costal = fit.costal;
    const seat = computeScapulaSeat(skin, fit.bones, arm);
    bones = applyScapulaSeatToSkeleton(fit.bones, seat);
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
    before0 = seatSerratusOnRibs(smoothGirdleEnvelope(handSeated, reattachHumeralInsertions(enveloped, wrapped, arm)), bones);
    const t1 = performance.now();
    muscles = seatPectoralsOnChestWall(applyWallFieldsToMuscles(before0, fit.fields), bones, costal, skin, report);
    ms += performance.now() - t1;
    applyDisplayVerticalRemap({
      skin,
      skeleton: { positions: bones.positions, catalog: bones.catalog, ymin: bones.ymin, ymax: bones.ymax, kind: "skeleton" },
      meshes: [
        { positions: muscles.positions, catalog: muscles.catalog, ymin: muscles.ymin, ymax: muscles.ymax, kind: "muscles", indices: muscles.indices, keepInside: true },
        { positions: before0.positions, catalog: before0.catalog, ymin: before0.ymin, ymax: before0.ymax, kind: "muscles", indices: before0.indices },
        { positions: costal.positions, catalog: costal.catalog, ymin: costal.ymin, ymax: costal.ymax },
      ],
    });
  } finally {
    globalThis.fetch = realFetch;
  }
});

const sdf = (s: SkeletonData, name: string) => {
  const e = s.catalog.find((b) => b.english === name)!;
  const pos = s.positions.slice(e.v0 * 3, (e.v0 + e.verts) * 3);
  return makeMeshSdf(pos, s.indices.subarray(e.i0, e.i0 + e.indices), new Float32Array(pos.length), 0.004);
};
const wallParts = () => [...STERNAL_PARTS, ...WALL_RIBS];

describe("anterior chest wall inside the skin, pectorals in front of it", () => {
  it("rib alignment, wall fit and sheet seat run in under 5 s", () => {
    console.log(`chest wall ${ms.toFixed(0)} ms; ${JSON.stringify(report, (_k, v) => (typeof v === "number" ? +mm(v) : v))}`);
    assert.ok(ms < 5000, `${ms.toFixed(0)} ms`);
  });

  it("rib ends 1–7 take the sternum's displacement (rib 1 +26.9 mm forward, rib 6 −7 mm back)", () => {
    for (const s of ["left", "right"]) {
      assert.ok(Math.abs(align[`${s} first rib`]!.dz - 0.0269) < 0.002, `${s} rib 1 ${mm(align[`${s} first rib`]!.dz)} mm`);
      assert.ok(align[`${s} sixth rib`]!.dz < 0, `${s} rib 6 ${mm(align[`${s} sixth rib`]!.dz)} mm`);
    }
  });

  it("0 sternum / rib 1–10 / costal cartilage vertices outside the skin (were up to 10 mm out at cartilages 6–7)", () => {
    const front = skinFront(skin);
    const out = (P: ArrayLike<number>, v0: number, n: number) => { let c = 0, w = 0; for (let i = v0; i < v0 + n; i++) { const f = front(P[i * 3]!, P[i * 3 + 1]!); if (Number.isFinite(f) && P[i * 3 + 2]! > f) { c++; w = Math.max(w, P[i * 3 + 2]! - f); } } return [c, w] as const; };
    const count = (B: SkeletonData, C: OrgansData) => {
      let c = 0, w = 0;
      for (const n of wallParts()) { const e = B.catalog.find((b) => b.english === n)!; const [a, b] = out(B.positions, e.v0, e.verts); c += a; w = Math.max(w, b); }
      for (const e of C.catalog) { const [a, b] = out(C.positions, e.v0, e.verts); c += a; w = Math.max(w, b); }
      return [c, w] as const;
    };
    const [c0, w0] = count(spine, costalSpine), [c1, w1] = count(bones, costal);
    console.log(`wall outside skin: before ${c0} verts (worst ${mm(w0)} mm), after ${c1} (worst ${mm(w1)} mm)`);
    assert.ok(c0 > 0);
    assert.equal(c1, 0, `${c1} verts, worst ${mm(w1)} mm`);
  });

  it("cartilages stay on their rib end (≤ 1 mm) and the sternum (≤ 1.5 mm); cartilage 1 no longer stretched", () => {
    const stR = STERNAL_PARTS.map((n) => sdf(raw, n)), stS = STERNAL_PARTS.map((n) => sdf(bones, n));
    const lines: string[] = [];
    for (const e of costalRaw.catalog as CostalEntry[]) {
      const R = costalRaw.positions, S = costal.positions, ribR = sdf(raw, e.rib), ribS = sdf(bones, e.rib);
      let wr = 0, ws = 0;
      const cR = [[0, 0, 0, 0], [0, 0, 0, 0]], cS = [[0, 0, 0], [0, 0, 0]];
      for (let i = e.v0; i < e.v0 + e.verts; i++) {
        const r: [number, number, number] = [R[i * 3]!, R[i * 3 + 1]!, R[i * 3 + 2]!], s: [number, number, number] = [S[i * 3]!, S[i * 3 + 1]!, S[i * 3 + 2]!];
        let g = -1;
        if (Math.abs(ribR(...r, 6).d) <= 0.0005) { g = 0; wr = Math.max(wr, Math.abs(ribS(...s, 8).d)); }
        else if (stR.some((f) => Math.abs(f(...r, 6).d) <= 0.0005)) { g = 1; ws = Math.max(ws, Math.min(...stS.map((f) => Math.abs(f(...s, 8).d)))); }
        if (g >= 0) { for (let c = 0; c < 3; c++) { cR[g]![c] += r[c]!; cS[g]![c] += s[c]!; } cR[g]![3]++; }
      }
      const span = (c: number[][]) => Math.hypot(...[0, 1, 2].map((k) => c[0]![k]! / cR[0]![3]! - c[1]![k]! / cR[1]![3]!));
      const k = span(cS) / span(cR);
      lines.push(`${e.id}: rib ${mm(wr)} sternum ${mm(ws)} mm, span ×${k.toFixed(2)}`);
      assert.ok(wr <= 0.001 && ws <= 0.0015, lines.at(-1));
      if (/_1_/.test(e.id)) assert.ok(k < 1.15, `cartilage 1 span ×${k.toFixed(2)} (was ×1.61)`);
    }
    console.log(lines.join("\n"));
  });

  it("pectoralis major's deep face ≥ 1 mm in front of the cartilages and sternum wherever it lies over them; inside the skin", () => {
    const W = frontLines([...STERNAL_PARTS.map((n) => meshOf(n, bones, bones.catalog.find((b) => b.english === n)!)), ...costal.catalog.map((e) => meshOf(e.id, costal, e))]);
    const front = skinFront(skin);
    for (const [tag, M] of [["before", before0], ["after", muscles]] as const) {
      for (const id of PEC_MAJOR) {
        const e = M.catalog.find((m) => m.id === id)!;
        let n = 0, bad = 0, worst = Infinity, out = 0;
        for (const [k, z] of lineCrossings(meshOf(id, M, e))) {
          const w = W.get(k);
          if (z.length < 2 || w === undefined) continue;
          n++;
          const g = z[0]! - w;
          worst = Math.min(worst, g);
          if (g < PEC_CLEARANCE_M) bad++;
        }
        for (let i = e.v0; i < e.v0 + e.verts; i++) { const f = front(M.positions[i * 3]!, M.positions[i * 3 + 1]!); if (Number.isFinite(f) && M.positions[i * 3 + 2]! > f) out++; }
        console.log(`${tag} ${id}: over cartilage/sternum ${n} lines, < 1 mm in front ${bad}, worst ${mm(worst)} mm, outside skin ${out}`);
        if (tag === "after") { assert.ok(n > 1000); assert.equal(bad, 0, `${id}: ${bad} lines, worst ${mm(worst)} mm`); assert.equal(out, 0); }
      }
    }
  });

  it("no fold-overs: pectoralis major / rectus / external oblique have ≤ 0.5 % inverted faces and no more than before the seat (5ae6424 left 455/479 in pec major)", () => {
    const flips = (A: MusclesData, B: MusclesData, e: MusclesData["catalog"][number]) => {
      let n = 0;
      const nrm = (P: Float32Array, f: number) => { const a = (e.v0 + A.indices[e.i0 + f * 3]!) * 3, b = (e.v0 + A.indices[e.i0 + f * 3 + 1]!) * 3, c = (e.v0 + A.indices[e.i0 + f * 3 + 2]!) * 3; const u = [P[b]! - P[a]!, P[b + 1]! - P[a + 1]!, P[b + 2]! - P[a + 2]!], v = [P[c]! - P[a]!, P[c + 1]! - P[a + 1]!, P[c + 2]! - P[a + 2]!]; return [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!]; };
      for (let f = 0; f < e.indices / 3; f++) { const p = nrm(A.positions, f), q = nrm(B.positions, f); if (p[0]! * q[0]! + p[1]! * q[1]! + p[2]! * q[2]! < 0) n++; }
      return n;
    };
    console.log(`fold relaxation (seeds before -> after): ${JSON.stringify(report.foldFaces)}`);
    for (const id of [...PEC_MAJOR, ...MARGIN_SHEETS]) {
      const e = muscles.catalog.find((m) => m.id === id)!, nf = e.indices / 3;
      const a = invertedFaces(before0, e).length, b = invertedFaces(muscles, e).length;
      console.log(`${id}: inverted faces ${a} -> ${b} of ${nf} (${(100 * b / nf).toFixed(2)} %); faces turned > 90° vs the seat's input ${flips(before0, muscles, e)}`);
      assert.ok(b <= 0.005 * nf, `${id}: ${b} inverted`);
      assert.ok(b <= a, `${id}: ${a} -> ${b}`);
    }
  });
});
