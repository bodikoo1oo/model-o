/**
 * Kidneys on the seated posterior abdominal wall (kidney-seat.ts):
 * poles between T12 and L3 (Garza & Leslie, StatPearls NBK482385; OpenStax
 * A&P 2e §25.1), the right one 0.1 vertebral level lower (Glodny et al. 2009), resting on psoas major / quadratus
 * lumborum, nothing of the bed, ribs, back muscles, liver or spleen inside
 * them, and the HRA shape carried unchanged (one translation per kidney).
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { parseMakeHumanSkin } from "./mh-skin.ts";
import { decodeBodyPartsMuscles, type MusclesData, type MusclesMeta } from "./bp3d-muscles.ts";
import { parseBodyPartsSkeleton, type SkeletonData, type SkeletonMeta } from "./bp3d-bones.ts";
import { followLegPipelineOrgans, reseatLegMuscles, seatLegSkeleton } from "./leg-seat-pipeline.ts";
import { applySpineSeatToMuscles, applySpineSeatToSkeleton, computeSpineSeat } from "./spine-seat.ts";
import { parseHraOrgans, type OrgansData, type OrgansMeta } from "./hra-organs.ts";
import { seatIliopsoasOnSpine, windingNumber } from "./psoas-seat.ts";
import { makeMeshSdf } from "./mesh-sdf.ts";
import { BED_IDS, BLOCK_BONES, BLOCK_MUSCLES, BLOCK_ORGANS, KIDNEY_IDS, LINE_STEP_M, RIGHT_KIDNEY_DROP_LEVELS, rightKidneyDropM, seatKidneys, type KidneySeatReport } from "./kidney-seat.ts";
import { applyDisplayVerticalRemap } from "./vertical-remap.ts";

const here = dirname(fileURLToPath(import.meta.url));
const pub = join(here, "../../public");
const ab = (b: Buffer) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
const json = <T>(rel: string) => JSON.parse(readFileSync(join(pub, rel), "utf8")) as T;
const mm = (m: number) => (m * 1000).toFixed(1);
type Mesh = { pos: Float32Array; idx: ArrayLike<number> };
const sub = (d: { positions: Float32Array; indices: Uint16Array }, e: { v0: number; verts: number; i0: number; indices: number }): Mesh =>
  ({ pos: d.positions.slice(e.v0 * 3, (e.v0 + e.verts) * 3), idx: d.indices.subarray(e.i0, e.i0 + e.indices) });
const yRange = (s: SkeletonData, n: string) => { const e = s.catalog.find((b) => b.english === n)!; let a = Infinity, b = -Infinity; for (let i = e.v0; i < e.v0 + e.verts; i++) { a = Math.min(a, s.positions[i * 3 + 1]!); b = Math.max(b, s.positions[i * 3 + 1]!); } return [a, b] as const; };

let bones: SkeletonData, muscles: MusclesData, organs: OrgansData, seated: OrgansData, ms = 0;
let organsUnmapped: Float32Array, seatedUnmapped: Float32Array, musclesUnmapped: Float32Array, bonesUnmapped: Float32Array;
const report: KidneySeatReport = {};
before(async () => {
  const skin = parseMakeHumanSkin(readFileSync(join(pub, "skin/female-ansur.bin")).buffer);
  const raw = parseBodyPartsSkeleton(ab(readFileSync(join(pub, "bones/skeleton.bin"))), json<SkeletonMeta>("bones/skeleton.meta.json"));
  const packed = await decodeBodyPartsMuscles(ab(readFileSync(join(pub, "muscles/muscles.bin"))), json<MusclesMeta>("muscles/muscles.meta.json"));
  const leg = seatLegSkeleton(skin, raw, json("bones/fibula-seat.json"), json("muscles/leg-reseat.json"), json("muscles/calf-chain-seat.json"), json("bones/hip-joint-seat.json"));
  const seat = computeSpineSeat(skin, leg.skeleton);
  bones = applySpineSeatToSkeleton(leg.skeleton, seat);
  muscles = seatIliopsoasOnSpine(packed, applySpineSeatToMuscles(reseatLegMuscles(packed, leg.legs), seat), raw, bones);
  organs = followLegPipelineOrgans(parseHraOrgans(ab(readFileSync(join(pub, "organs/organs.bin"))), json<OrgansMeta>("organs/organs.meta.json")), leg.legs);
  const t0 = performance.now();
  seated = seatKidneys(organs, muscles, bones, report);
  ms = performance.now() - t0;
  // Seat-algorithm checks (rigidity, re-seat without the liver) use the
  // unmapped copies; displayed pole/containment checks use the mapped meshes.
  organsUnmapped = organs.positions.slice();
  seatedUnmapped = seated.positions.slice();
  musclesUnmapped = muscles.positions.slice();
  bonesUnmapped = bones.positions.slice();
  applyDisplayVerticalRemap({
    skin,
    skeleton: { positions: bones.positions, catalog: bones.catalog, ymin: bones.ymin, ymax: bones.ymax, kind: "skeleton" },
    meshes: [
      { positions: packed.positions, catalog: packed.catalog, ymin: packed.ymin, ymax: packed.ymax, kind: "muscles", indices: packed.indices },
      { positions: muscles.positions, catalog: muscles.catalog, ymin: muscles.ymin, ymax: muscles.ymax, kind: "muscles", indices: muscles.indices, keepInside: true },
      { positions: organs.positions, catalog: organs.catalog, ymin: organs.ymin, ymax: organs.ymax },
      { positions: seated.positions, catalog: seated.catalog, ymin: seated.ymin, ymax: seated.ymax },
    ],
  });
});

describe("kidneys on the seated psoas / quadratus lumborum bed", () => {
  it("seats both, once, in under 3 s", () => {
    for (const id of KIDNEY_IDS) assert.ok(report[id], id);
    assert.ok(ms < 3000, `${ms.toFixed(0)} ms`);
  });

  it("upper pole at T12, lower pole at L3 (± 5 mm of the vertebral bodies); the right one lower", () => {
    const t12 = yRange(bones, "twelfth thoracic vertebra"), l1 = yRange(bones, "first lumbar vertebra"), l3 = yRange(bones, "third lumbar vertebra");
    // Poles measured on the displayed (map-last) kidney, against displayed vertebrae.
    const polesOf = (id: string) => {
      const e = seated.catalog.find((o) => o.id === id)!;
      let lo = Infinity, hi = -Infinity;
      for (let i = e.v0; i < e.v0 + e.verts; i++) {
        const y = seated.positions[i * 3 + 1]!;
        lo = Math.min(lo, y); hi = Math.max(hi, y);
      }
      return { lowerPole: lo, upperPole: hi };
    };
    for (const id of KIDNEY_IDS) {
      const r = polesOf(id);
      // The right kidney "between the 12th rib and L3": its upper pole may reach down to mid L1.
      const upLo = id === "kidney_r" ? (l1[0] + l1[1]) / 2 : t12[0];
      assert.ok(r.upperPole >= upLo - 0.005 && r.upperPole <= t12[1] + 0.005, `${id} upper pole ${r.upperPole.toFixed(3)} vs T12 ${t12.map((v) => v.toFixed(3))}`);
      assert.ok(r.lowerPole >= l3[0] - 0.005 && r.lowerPole <= l3[1] + 0.005, `${id} lower pole ${r.lowerPole.toFixed(3)} vs L3 ${l3.map((v) => v.toFixed(3))}`);
    }
    // Right below left by Glodny et al. 2009 (BMC Urol 9:19, MDCT n = 1,040): renal pelvis at
    // L-level 2.2 ± 0.7 right vs 2.1 ± 0.6 left = 0.1 level of this skeleton's L1→L2 pitch.
    const c = (id: string) => { const p = polesOf(id); return (p.upperPole + p.lowerPole) / 2; };
    const drop = rightKidneyDropM(bones), d = c("kidney_l") - c("kidney_r");
    console.log(`right kidney drop ${mm(d)} mm (cited ${mm(drop)} mm = ${RIGHT_KIDNEY_DROP_LEVELS} level); height shift r ${mm(report.kidney_r!.heightShiftM)} l ${mm(report.kidney_l!.heightShiftM)} mm`);
    assert.equal(report.kidney_l!.heightShiftM, 0, "left kidney at its cited level");
    // Any extra drop of the right kidney is a COLLISION CONSTRAINT, not anatomy: the least
    // shift (2 mm lines, height searched before the medial shift) that clears the HRA liver.
    assert.ok(d > 0 && d - drop >= -LINE_STEP_M - 1e-6 && d - drop <= -report.kidney_r!.heightShiftM + LINE_STEP_M + 1e-6, `drop ${mm(d)} vs ${mm(drop)} mm`);
  });

  it("the right kidney's extra drop is the liver's doing: without the liver it sits at the cited level", () => {
    const r2: KidneySeatReport = {};
    seatKidneys(
      { ...organs, positions: organsUnmapped.slice() },
      { ...muscles, positions: musclesUnmapped.slice() },
      { ...bones, positions: bonesUnmapped.slice() },
      r2,
      { blockOrgans: BLOCK_ORGANS.filter((o) => o !== "liver") },
    );
    console.log(`without liver: height shift r ${mm(r2.kidney_r!.heightShiftM)} mm; with liver ${mm(report.kidney_r!.heightShiftM)} mm`);
    assert.equal(r2.kidney_r!.heightShiftM, 0);
  });

  it("rigid: every vertex moved by the same translation (HRA shape kept)", () => {
    for (const id of KIDNEY_IDS) {
      const e = organs.catalog.find((o) => o.id === id)!, r = report[id]!;
      let worst = 0;
      // Rigidity is a property of the seat (one translation) in the unmapped
      // frame. mapY is not a translation, so this check uses the pre-map copies.
      for (let i = e.v0; i < e.v0 + e.verts; i++) for (const [c, d] of [[0, r.dx], [1, r.dy], [2, r.dz]] as const) worst = Math.max(worst, Math.abs(seatedUnmapped[i * 3 + c]! - organsUnmapped[i * 3 + c]! - d));
      assert.ok(worst < 1e-6, `${id}: ${worst}`);
    }
  });

  it("rests on psoas major or quadratus lumborum (≤ 3 mm)", () => {
    for (const id of KIDNEY_IDS) {
      const k = sub(seated, seated.catalog.find((o) => o.id === id)!);
      let best = Infinity, on = "";
      for (const b of BED_IDS) {
        const m = sub(muscles, muscles.catalog.find((c) => c.id === b)!), f = makeMeshSdf(m.pos, m.idx, new Float32Array(m.pos.length), 0.005);
        for (let i = 0; i < k.pos.length; i += 3) { const d = Math.abs(f(k.pos[i]!, k.pos[i + 1]!, k.pos[i + 2]!, 4).d); if (d < best) { best = d; on = b; } }
      }
      assert.ok(best <= 0.003, `${id}: nearest bed ${on} ${mm(best)} mm`);
    }
  });

  it("no kidney vertex inside the bed, back muscles, ribs 10–12, T11–L4, liver or spleen (winding number)", () => {
    const meshes: [string, Mesh][] = [
      ...BLOCK_MUSCLES.map((id) => [id, sub(muscles, muscles.catalog.find((c) => c.id === id)!)] as [string, Mesh]),
      ...BLOCK_BONES.map((n) => [n, sub(bones, bones.catalog.find((b) => b.english === n)!)] as [string, Mesh]),
      ...BLOCK_ORGANS.map((id) => [id, sub(organs, organs.catalog.find((o) => o.id === id)!)] as [string, Mesh]),
    ];
    const bad: string[] = [];
    for (const id of KIDNEY_IDS) {
      const k = sub(seated, seated.catalog.find((o) => o.id === id)!);
      const lo = [9, 9, 9], hi = [-9, -9, -9];
      for (let i = 0; i < k.pos.length; i += 3) for (let c = 0; c < 3; c++) { lo[c] = Math.min(lo[c]!, k.pos[i + c]!); hi[c] = Math.max(hi[c]!, k.pos[i + c]!); }
      for (const [n, m] of meshes) {
        const mlo = [9, 9, 9], mhi = [-9, -9, -9];
        for (let i = 0; i < m.pos.length; i += 3) for (let c = 0; c < 3; c++) { mlo[c] = Math.min(mlo[c]!, m.pos[i + c]!); mhi[c] = Math.max(mhi[c]!, m.pos[i + c]!); }
        if ([0, 1, 2].some((c) => mhi[c]! < lo[c]! || mlo[c]! > hi[c]!)) continue;
        let inside = 0;
        for (let i = 0; i < k.pos.length; i += 3 * 3) {
          const p: [number, number, number] = [k.pos[i]!, k.pos[i + 1]!, k.pos[i + 2]!];
          if ([0, 1, 2].some((c) => p[c]! < mlo[c]! || p[c]! > mhi[c]!)) continue;
          if (windingNumber(m.pos, m.idx, p) > 0.5) inside++;
        }
        if (inside) bad.push(`${id} in ${n}: ${inside}`);
      }
    }
    assert.deepEqual(bad, []);
  });
});
