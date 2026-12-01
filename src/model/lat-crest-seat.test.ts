/**
 * Latissimus dorsi behind the seated posterior ilium (lat-crest-seat.ts):
 * after it no psoas vertex shows behind the latissimus (was ~100 at the
 * sacroiliac level, y ≈ 0.92–0.94), no latissimus vertex is left in front
 * of the posterior ilium, nothing new pokes out of the back skin, the sheet
 * is bent smoothly, and only the two latissimi move.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { parseMakeHumanSkin, type MakeHumanSkinData } from "./mh-skin.ts";
import { decodeBodyPartsMuscles, type MusclesData, type MusclesMeta } from "./bp3d-muscles.ts";
import { parseBodyPartsSkeleton, type SkeletonData, type SkeletonMeta } from "./bp3d-bones.ts";
import { reseatLegMuscles, seatLegSkeleton } from "./leg-seat-pipeline.ts";
import { applySpineSeatToMuscles, applySpineSeatToSkeleton, computeSpineSeat } from "./spine-seat.ts";
import { seatIliopsoasOnSpine } from "./psoas-seat.ts";
import { smoothLumbarSheet } from "./lumbar-sheet-smooth.ts";
import { lineCrossings } from "./kidney-seat.ts";
import { CREST_CLEARANCE_M, FIX_DEPTH_M, LAT_IDS, seatLatissimusBehindCrest, type LatCrestReport } from "./lat-crest-seat.ts";

const here = dirname(fileURLToPath(import.meta.url));
const pub = join(here, "../../public");
const ab = (b: Buffer) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
const json = <T>(rel: string) => JSON.parse(readFileSync(join(pub, rel), "utf8")) as T;

let skin: MakeHumanSkinData, bones: SkeletonData, before0: MusclesData, after: MusclesData;
const report: LatCrestReport = {};
before(async () => {
  skin = parseMakeHumanSkin(readFileSync(join(pub, "skin/female-ansur.bin")).buffer);
  const raw = parseBodyPartsSkeleton(ab(readFileSync(join(pub, "bones/skeleton.bin"))), json<SkeletonMeta>("bones/skeleton.meta.json"));
  const packed = await decodeBodyPartsMuscles(ab(readFileSync(join(pub, "muscles/muscles.bin"))), json<MusclesMeta>("muscles/muscles.meta.json"));
  const leg = seatLegSkeleton(skin, raw, json("bones/fibula-seat.json"), json("muscles/leg-reseat.json"), json("muscles/calf-chain-seat.json"), json("bones/hip-joint-seat.json"));
  const seat = computeSpineSeat(skin, leg.skeleton);
  bones = applySpineSeatToSkeleton(leg.skeleton, seat);
  const pre = reseatLegMuscles(packed, leg.legs);
  const sacralBase = seat.stations.find((s) => s.name === "sacral base")?.y ?? NaN;
  before0 = seatIliopsoasOnSpine(packed, smoothLumbarSheet(pre, applySpineSeatToMuscles(pre, seat), sacralBase, skin), raw, bones);
  after = seatLatissimusBehindCrest(before0, bones, skin, report);
});

const verts = (m: MusclesData, id: string) => { const e = m.catalog.find((c) => c.id === id)!; return { e, P: m.positions.subarray(e.v0 * 3, (e.v0 + e.verts) * 3) }; };
/** Psoas vertices (y 0.85–1.0) with latissimus vertices within 4 mm in x/y only in front of them. */
function psoasBehindLat(m: MusclesData, side: "l" | "r") {
  const ps = verts(m, `psoas_major_${side}`).P, la = verts(m, LAT_IDS[side]).P;
  let n = 0;
  for (let i = 0; i < ps.length; i += 3) {
    if (ps[i + 1]! < 0.85 || ps[i + 1]! > 1.0) continue;
    let front = false, back = false;
    for (let j = 0; j < la.length; j += 3) {
      if (Math.hypot(la[j]! - ps[i]!, la[j + 1]! - ps[i + 1]!) > 0.004) continue;
      if (la[j + 2]! > ps[i + 2]! + 0.001) front = true; else if (la[j + 2]! < ps[i + 2]!) back = true;
    }
    if (front && !back) n++;
  }
  return n;
}

describe("latissimus dorsi behind the seated posterior iliac crest", () => {
  it("no psoas vertex behind the latissimus (before: tens on each side)", () => {
    for (const side of ["l", "r"] as const) {
      const was = psoasBehindLat(before0, side), now = psoasBehindLat(after, side);
      assert.ok(was > 10, `${side}: before ${was}`);
      assert.equal(now, 0, `${side}: ${now} psoas verts behind the latissimus`);
    }
  });

  it("no latissimus vertex left in front of the posterior ilium (within the fix depth)", () => {
    for (const side of ["l", "r"] as const) {
      const hip = bones.catalog.find((b) => b.english === (side === "l" ? "left hip bone" : "right hip bone"))!;
      const L = lineCrossings({ name: "hip", pos: bones.positions, idx: bones.indices.subarray(hip.i0, hip.i0 + hip.indices), v0: hip.v0, verts: hip.verts });
      const { P } = verts(after, LAT_IDS[side]);
      let bad = 0;
      for (let i = 0; i < P.length; i += 3) {
        const zs = L.get(Math.round(P[i]! / 0.002) * 65536 + Math.round(P[i + 1]! / 0.002));
        if (zs && zs.length >= 2 && P[i + 2]! > zs[0]! - CREST_CLEARANCE_M + 0.0015 && P[i + 2]! - zs[0]! < FIX_DEPTH_M) bad++;
      }
      // Pulls clamped at the skin may stay short; allow 1 %.
      assert.ok(bad <= P.length / 300, `${side}: ${bad} verts in front of the posterior ilium (fixed ${report[LAT_IDS[side]]!.fixed})`);
    }
  });

  it("nothing new outside the back skin; smooth bend (edges p99 ≤ 1.6×, ≥ 0.4×); only the latissimi move", () => {
    const sk = lineCrossings({ name: "skin", pos: skin.positions, idx: skin.indices, v0: 0, verts: skin.positions.length / 3 });
    const outside = (P: Float32Array) => { let n = 0; for (let i = 0; i < P.length; i += 3) { const zs = sk.get(Math.round(P[i]! / 0.002) * 65536 + Math.round(P[i + 1]! / 0.002)); if (zs && zs.length && zs[0]! > P[i + 2]!) n++; } return n; };
    for (const side of ["l", "r"] as const) {
      const a = verts(before0, LAT_IDS[side]), b = verts(after, LAT_IDS[side]);
      assert.ok(outside(b.P) <= outside(a.P), `${side}: outside skin ${outside(a.P)} -> ${outside(b.P)}`);
      const I = after.indices.subarray(a.e.i0, a.e.i0 + a.e.indices), r: number[] = [];
      for (let t = 0; t < I.length; t += 3) for (let q = 0; q < 3; q++) {
        const u = I[t + q]! * 3, v = I[t + ((q + 1) % 3)]! * 3;
        const l0 = Math.hypot(a.P[u]! - a.P[v]!, a.P[u + 1]! - a.P[v + 1]!, a.P[u + 2]! - a.P[v + 2]!), l1 = Math.hypot(b.P[u]! - b.P[v]!, b.P[u + 1]! - b.P[v + 1]!, b.P[u + 2]! - b.P[v + 2]!);
        if (l0 > 0.001) r.push(l1 / l0);
      }
      r.sort((x, y) => x - y);
      assert.ok(r[Math.floor(r.length * 0.99)]! <= 1.6 && r[0]! >= 0.4, `${side}: p99 ${r[Math.floor(r.length * 0.99)]!.toFixed(2)} min ${r[0]!.toFixed(2)}`);
    }
    for (const m of before0.catalog) {
      if ((Object.values(LAT_IDS) as string[]).includes(m.id)) continue;
      for (let i = m.v0 * 3; i < (m.v0 + m.verts) * 3; i++) if (after.positions[i] !== before0.positions[i]) assert.fail(`${m.id} moved`);
    }
  });
});
