/**
 * retro-organs-seat.ts after the kidney seat: pancreas and colon moved off the
 * kidneys by one translation each; the bladder in the pelvic cavity behind the
 * pubic symphysis, out of the sacrum (OpenStax A&P 2e §25.4, CC BY 4.0); each
 * ureter from its kidney's hilum down the front of psoas major to the bladder
 * (OpenStax §25.5; Gray 1918: 25-30 cm long).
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
import { seatKidneys } from "./kidney-seat.ts";
import { CLEAR_IDS, seatRetroperitoneum, symphysisBackZ, type RetroReport } from "./retro-organs-seat.ts";
import { applyDisplayVerticalRemap, mapY } from "./vertical-remap.ts";

const here = dirname(fileURLToPath(import.meta.url));
const pub = join(here, "../../public");
const ab = (b: Buffer) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
const json = <T>(rel: string) => JSON.parse(readFileSync(join(pub, rel), "utf8")) as T;
const mm = (m: number) => (m * 1000).toFixed(1);
type Mesh = { pos: Float32Array; idx: ArrayLike<number> };
const sub = (d: { positions: Float32Array; indices: ArrayLike<number> & { subarray(a: number, b: number): ArrayLike<number> } }, e: { v0: number; verts: number; i0: number; indices: number }): Mesh =>
  ({ pos: d.positions.slice(e.v0 * 3, (e.v0 + e.verts) * 3), idx: d.indices.subarray(e.i0, e.i0 + e.indices) });
const inside = (a: Mesh, b: Mesh) => { let n = 0; for (let i = 0; i < a.pos.length; i += 3) if (Math.abs(windingNumber(b.pos, b.idx, [a.pos[i]!, a.pos[i + 1]!, a.pos[i + 2]!])) > 0.5) n++; return n; };

let bones: SkeletonData, muscles: MusclesData, kid: OrgansData, out: OrgansData, ms = 0;
let kidUnmapped: Float32Array, outUnmapped: Float32Array;
const report: Partial<RetroReport> = {};
const O = (d: OrgansData, id: string) => sub(d, d.catalog.find((e) => e.id === id)!);
const B = (n: string) => sub(bones, bones.catalog.find((e) => e.english === n)!);
const M = (id: string) => sub(muscles, muscles.catalog.find((e) => e.id === id)!);
before(async () => {
  const skin = parseMakeHumanSkin(readFileSync(join(pub, "skin/female-ansur.bin")).buffer);
  const raw = parseBodyPartsSkeleton(ab(readFileSync(join(pub, "bones/skeleton.bin"))), json<SkeletonMeta>("bones/skeleton.meta.json"));
  const packed = await decodeBodyPartsMuscles(ab(readFileSync(join(pub, "muscles/muscles.bin"))), json<MusclesMeta>("muscles/muscles.meta.json"));
  const leg = seatLegSkeleton(skin, raw, json("bones/fibula-seat.json"), json("muscles/leg-reseat.json"), json("muscles/calf-chain-seat.json"), json("bones/hip-joint-seat.json"));
  const seat = computeSpineSeat(skin, leg.skeleton);
  bones = applySpineSeatToSkeleton(leg.skeleton, seat);
  muscles = seatIliopsoasOnSpine(packed, applySpineSeatToMuscles(reseatLegMuscles(packed, leg.legs), seat), raw, bones);
  kid = seatKidneys(followLegPipelineOrgans(parseHraOrgans(ab(readFileSync(join(pub, "organs/organs.bin"))), json<OrgansMeta>("organs/organs.meta.json")), leg.legs), muscles, bones);
  const t0 = performance.now();
  out = seatRetroperitoneum(kid, muscles, bones, report);
  ms = performance.now() - t0;
  console.log(`  retro seat ${ms.toFixed(0)} ms`, JSON.stringify(report.shifts, (_, v) => (typeof v === "number" ? +mm(v) : v)), "(mm)");
  kidUnmapped = kid.positions.slice();
  outUnmapped = out.positions.slice();
  applyDisplayVerticalRemap({
    skin,
    skeleton: { positions: bones.positions, catalog: bones.catalog, ymin: bones.ymin, ymax: bones.ymax, kind: "skeleton" },
    meshes: [
      { positions: packed.positions, catalog: packed.catalog, ymin: packed.ymin, ymax: packed.ymax, kind: "muscles", indices: packed.indices },
      { positions: muscles.positions, catalog: muscles.catalog, ymin: muscles.ymin, ymax: muscles.ymax, kind: "muscles", indices: muscles.indices, keepInside: true },
      { positions: kid.positions, catalog: kid.catalog, ymin: kid.ymin, ymax: kid.ymax },
      { positions: out.positions, catalog: out.catalog, ymin: out.ymin, ymax: out.ymax },
    ],
  });
});

describe("pancreas off the moved kidneys, rigidly", () => {
  for (const id of CLEAR_IDS) it(`${id}: 0 verts overlapping either kidney, one translation`, () => {
    for (const k of ["kidney_l", "kidney_r"]) {
      const a = inside(O(out, k), O(out, id)), b = inside(O(out, id), O(out, k));
      console.log(`  ${k} | ${id}: ${inside(O(kid, k), O(kid, id))} | ${inside(O(kid, id), O(kid, k))} -> ${a} | ${b}`);
      assert.equal(a + b, 0);
    }
    // Overlap is checked on the displayed (mapped) meshes; rigidity is the
    // seat's one translation, measured on the unmapped copies.
    const p0 = O({ ...kid, positions: kidUnmapped }, id).pos, p1 = O({ ...out, positions: outUnmapped }, id).pos;
    for (let i = 0; i < p0.length; i += 3) for (let c = 0; c < 3; c++) assert.ok(Math.abs(p1[i + c]! - p0[i + c]! - (p1[c]! - p0[c]!)) < 1e-6);
  });
});

describe("colon pressed off the kidneys by a local smooth field (not moved)", () => {
  it("left kidney 0, right kidney <= 10% of the press-only 303; no deeper into psoas (grid tolerance 3), iliacus, small intestine, hip bones or liver; edges <= 1.6x", () => {
    const C0 = O(kid, "large_intestine"), C1 = O(out, "large_intestine");
    const k = (d: OrgansData, C: Mesh, s: "l" | "r") => [inside(O(d, `kidney_${s}`), C), inside(C, O(d, `kidney_${s}`))];
    const l0 = k(kid, C0, "l"), l1 = k(out, C1, "l"), r0 = k(kid, C0, "r"), r1 = k(out, C1, "r");
    console.log(`  colon | kidney_l ${l0.join("|")} -> ${l1.join("|")}, kidney_r ${r0.join("|")} -> ${r1.join("|")}`, JSON.stringify(report.colonPress));
    assert.equal(l1[0]! + l1[1]!, 0);
    assert.ok(r1[0]! + r1[1]! <= 30);
    for (const [n, X, tol] of [["psoas_major_l", M("psoas_major_l"), 3], ["psoas_major_r", M("psoas_major_r"), 3], ["iliacus_l", M("iliacus_l"), 0], ["iliacus_r", M("iliacus_r"), 0], ["small_intestine", O(out, "small_intestine"), 0], ["left hip bone", B("left hip bone"), 0], ["right hip bone", B("right hip bone"), 0], ["liver", O(out, "liver"), 0]] as const) {
      const a = inside(C0, X), b = inside(C1, X);
      console.log(`  colon verts in ${n}: ${a} -> ${b}`);
      assert.ok(b <= a + tol, n);
    }
    // The 1.6× cap is on the retro press field itself, not the display map.
    // Measuring C1/C0 after map-last compounds the already-legal unmapped
    // press (~1.576) with the non-uniform mapY slope (abdomen ~0.75 vs
    // pelvis 1) and pushed the same edges to 1.634. Pancreas rigidity in
    // this file already uses the unmapped copies. Other official-pack
    // comparisons use mapY(pack) because they judge the seat against the
    // pack; this test judges the press against the pre-press colon, so
    // the unmapped copies are the matching reference. Overlaps above stay
    // on the displayed (mapped) meshes.
    const C0u = O({ ...kid, positions: kidUnmapped }, "large_intestine");
    const C1u = O({ ...out, positions: outUnmapped }, "large_intestine");
    let worst = 0;
    const I = C0u.idx;
    for (let f = 0; f < I.length; f += 3) for (let e = 0; e < 3; e++) {
      const a = I[f + e]! * 3, b = I[f + (e + 1) % 3]! * 3;
      const l = Math.hypot(C0u.pos[a]! - C0u.pos[b]!, C0u.pos[a + 1]! - C0u.pos[b + 1]!, C0u.pos[a + 2]! - C0u.pos[b + 2]!);
      if (l > 1e-6) worst = Math.max(worst, Math.hypot(C1u.pos[a]! - C1u.pos[b]!, C1u.pos[a + 1]! - C1u.pos[b + 1]!, C1u.pos[a + 2]! - C1u.pos[b + 2]!) / l);
    }
    console.log(`  colon edge stretch worst x${worst.toFixed(3)} (unmapped press; mapped was ~1.634)`, JSON.stringify(report.colonShift));
    assert.ok(worst <= 1.6 + 1e-3);
  });
});

describe("bladder in the pelvic cavity behind the pubic symphysis", () => {
  it("front behind the symphysis' back, nothing in the sacrum or hip bones, at the symphysis' height", () => {
    const bl = O(out, "bladder").pos;
    let front = -Infinity, y0 = Infinity;
    for (let i = 0; i < bl.length; i += 3) { front = Math.max(front, bl[i + 2]!); y0 = Math.min(y0, bl[i + 1]!); }
    const sb = symphysisBackZ(bones);
    let symTop = -Infinity;
    for (const n of ["left hip bone", "right hip bone"]) { const p = B(n).pos; for (let i = 0; i < p.length; i += 3) if (Math.abs(p[i]!) < 0.01) symTop = Math.max(symTop, p[i + 1]!); }
    const inBone = ["sacrum", "left hip bone", "right hip bone"].map((n) => [inside(O(kid, "bladder"), B(n)), inside(O(out, "bladder"), B(n))]);
    console.log(`  bladder front ${mm(sb - front)} mm behind the symphysis' back; bottom ${mm(y0)} below symphysis top ${mm(symTop)}; in sacrum/hips ${JSON.stringify(inBone)}`);
    assert.ok(front <= sb);
    assert.ok(y0 < symTop);
    for (const [, n] of inBone) assert.equal(n, 0);
  });
});

describe("ureters: hilum -> front of psoas major -> bladder", () => {
  for (const s of ["l", "r"] as const) it(`ureter_${s}`, () => {
    const u = O(out, `ureter_${s}`), r = report.ureters![`ureter_${s}`]!;
    const walls: [string, Mesh][] = [[`psoas_major_${s}`, M(`psoas_major_${s}`)], [`iliacus_${s}`, M(`iliacus_${s}`)], [s === "l" ? "left hip bone" : "right hip bone", B(s === "l" ? "left hip bone" : "right hip bone")], ["sacrum", B("sacrum")], ["fifth lumbar vertebra", B("fifth lumbar vertebra")]];
    const hits = walls.map(([n, m]) => [n, inside(u, m)] as const);
    // Top within 1 cm of the hilum; bottom within 5 mm of the bladder.
    let top = 0, dTop = Infinity, dBl = Infinity;
    for (let i = 3; i < u.pos.length; i += 3) if (u.pos[i + 1]! > u.pos[top + 1]!) top = i;
    const hilum = [r.hilum[0], mapY(r.hilum[1]), r.hilum[2]] as const;
    for (let i = 0; i < u.pos.length; i += 3) dTop = Math.min(dTop, Math.hypot(u.pos[i]! - hilum[0], u.pos[i + 1]! - hilum[1], u.pos[i + 2]! - hilum[2]));
    const bl = O(out, "bladder").pos;
    let bot = 0;
    for (let i = 3; i < u.pos.length; i += 3) if (u.pos[i + 1]! < u.pos[bot + 1]!) bot = i;
    for (let j = 0; j < bl.length; j += 3) dBl = Math.min(dBl, Math.hypot(u.pos[bot]! - bl[j]!, u.pos[bot + 1]! - bl[j + 1]!, u.pos[bot + 2]! - bl[j + 2]!));
    console.log(`  ureter_${s}: length ${mm(r.lengthBefore)} -> ${mm(r.lengthAfter)} mm, hilum ${mm(dTop)} mm, bladder ${mm(dBl)} mm, in walls ${JSON.stringify(hits)}`);
    for (const [, n] of hits) assert.equal(n, 0);
    assert.ok(dTop < 0.01);
    assert.ok(dBl < 0.005);
    assert.ok(r.lengthAfter >= 0.24 && r.lengthAfter <= 0.3);
    // Down the psoas, the tube lies in front of it.
    assert.ok(r.brim[2] > -0.01);
  });
  it("in under 30 s", () => assert.ok(ms < 30000, `${ms.toFixed(0)} ms`));
});
