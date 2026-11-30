import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { parseMakeHumanSkin, type MakeHumanSkinData } from "./mh-skin.ts";
import { decodeBodyPartsMuscles, type MusclesData, type MusclesMeta } from "./bp3d-muscles.ts";
import { parseBodyPartsSkeleton, type SkeletonData, type SkeletonMeta } from "./bp3d-bones.ts";
import { AKYER_CALF_SAT_M, AKYER_THIGH_SAT_M } from "./derived-sat.ts";
import { applyFibulaSeatToSkeleton, applyLegReseatToMuscles, type FibulaSeat, type LegReseat } from "./fibula-seat.ts";
import {
  FOREFOOT_PLANTAR_PAD_WOMEN_M,
  KNEE_Y_M,
  CROTCH_Y_M,
  LEG_RENDER_CLEARANCE_M,
  NASS_HEEL_PAD_LOADED_M,
  isLegSeatMuscle,
  legSatTarget,
  shankWeight,
  KNEE_BLEND_M,
  type LegSeatLog,
} from "./leg-pose-seat.ts";
import { finishLegMuscles, reseatLegMuscles, seatLegSkeleton, type LegPipeline } from "./leg-seat-pipeline.ts";

const here = dirname(fileURLToPath(import.meta.url));
const publicDir = join(here, "../../public");
const json = <T>(rel: string) => JSON.parse(readFileSync(join(publicDir, rel), "utf8")) as T;
const ab = (b: Buffer) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;

type Box = { min: number[]; max: number[]; c: number[]; n: number };
function bbox(pos: Float32Array, v0: number, verts: number, keep?: (y: number) => boolean): Box {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity], s = [0, 0, 0];
  let n = 0;
  for (let i = 0; i < verts; i++) {
    const o = (v0 + i) * 3;
    if (keep && !keep(pos[o + 1]!)) continue;
    for (let a = 0; a < 3; a++) {
      const v = pos[o + a]!;
      if (v < min[a]!) min[a] = v;
      if (v > max[a]!) max[a] = v;
      s[a] += v;
    }
    n++;
  }
  return { min, max, c: s.map((v) => v / Math.max(1, n)), n };
}
function bone(skel: SkeletonData, english: string) {
  const b = skel.catalog.find((e) => e.english === english);
  assert.ok(b, english);
  return b;
}

let skin: MakeHumanSkinData;
let raw: SkeletonData;
let fibula: FibulaSeat;
let reseat: LegReseat;
let packed: MusclesData;
let seatedSkel: SkeletonData;
let legs: LegPipeline;
let reseated: MusclesData;
let out: MusclesData;
let log: LegSeatLog;
let seatMs = 0;

before(async () => {
  skin = parseMakeHumanSkin(readFileSync(join(publicDir, "skin/female-ansur.bin")).buffer);
  raw = parseBodyPartsSkeleton(ab(readFileSync(join(publicDir, "bones/skeleton.bin"))), json<SkeletonMeta>("bones/skeleton.meta.json"));
  packed = await decodeBodyPartsMuscles(ab(readFileSync(join(publicDir, "muscles/muscles.bin"))), json<MusclesMeta>("muscles/muscles.meta.json"));
  fibula = json<FibulaSeat>("bones/fibula-seat.json");
  reseat = json<LegReseat>("muscles/leg-reseat.json");
  const s = seatLegSkeleton(skin, raw, fibula, reseat);
  seatedSkel = s.skeleton;
  legs = s.legs;
  reseated = reseatLegMuscles(packed, legs);
  out = { ...reseated, positions: new Float32Array(reseated.positions) };
  const t0 = performance.now();
  const l = finishLegMuscles(reseated, out, skin, legs);
  seatMs = performance.now() - t0;
  assert.ok(l);
  log = l;
});

describe("fibula seat (official BP3D tibia–fibula relation)", () => {
  for (const [side, name] of [["L", "left"], ["R", "right"]] as const) {
    it(`${name} fibula is lateral of the tibia, head 10–20 mm below the tibial top`, () => {
      const fixed = applyFibulaSeatToSkeleton(raw, fibula);
      const tb = bone(fixed, `${name} tibia`), fb = bone(fixed, `${name} fibula`);
      const t = bbox(fixed.positions, tb.v0, tb.verts), f = bbox(fixed.positions, fb.v0, fb.verts);
      assert.ok(Math.abs(f.c[0]!) > Math.abs(t.c[0]!) + 0.015, `fibula |x| ${f.c[0]} vs tibia ${t.c[0]}`);
      const below = (t.max[1]! - f.max[1]!) * 1000;
      assert.ok(below > 10 && below < 20, `fibula head ${below.toFixed(1)} mm below tibial top`);
      assert.ok(Math.abs(below - fibula.sides[side].fibula_head_below_tibial_top_mm) < 0.5);
    });
  }

  it("fibula seat moves only the fibulae", () => {
    const fixed = applyFibulaSeatToSkeleton(raw, fibula);
    for (const b of raw.catalog) {
      if (/fibula/i.test(b.english)) continue;
      const o = b.v0 * 3;
      assert.equal(fixed.positions[o], raw.positions[o], b.english);
    }
  });
});

describe("leg muscle reseat sidecar", () => {
  it("every correction is a proper rotation and is applied rigidly", () => {
    const ids = Object.keys(reseat.muscles);
    assert.ok(ids.length > 10);
    for (const id of ids) {
      const R = reseat.muscles[id]!.R;
      const det = R[0]![0]! * (R[1]![1]! * R[2]![2]! - R[1]![2]! * R[2]![1]!)
        - R[0]![1]! * (R[1]![0]! * R[2]![2]! - R[1]![2]! * R[2]![0]!)
        + R[0]![2]! * (R[1]![0]! * R[2]![1]! - R[1]![1]! * R[2]![0]!);
      assert.ok(Math.abs(det - 1) < 1e-4, `${id} det ${det}`);
      for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) {
        let dot = 0;
        for (let k = 0; k < 3; k++) dot += R[k]![a]! * R[k]![b]!;
        assert.ok(Math.abs(dot - (a === b ? 1 : 0)) < 1e-4, `${id} RᵀR`);
      }
      assert.ok(reseat.muscles[id]!.centroid_shift_mm < 40, `${id} shift`);
    }
    const moved = applyLegReseatToMuscles(packed, reseat);
    const m = packed.catalog.find((e) => reseat.muscles[e.id]);
    assert.ok(m && m.verts > 2);
    const d = (P: Float32Array, i: number, j: number) => Math.hypot(
      P[i * 3]! - P[j * 3]!, P[i * 3 + 1]! - P[j * 3 + 1]!, P[i * 3 + 2]! - P[j * 3 + 2]!);
    const i = m.v0, j = m.v0 + m.verts - 1;
    assert.ok(Math.abs(d(moved.positions, i, j) - d(packed.positions, i, j)) < 1e-5);
  });
});

describe("leg pose seat + clearance", () => {
  it("almost no leg-muscle vertex is left at/through the skin", () => {
    let n = 0;
    for (const m of packed.catalog) if (isLegSeatMuscle(m, "L") || isLegSeatMuscle(m, "R")) n += m.verts;
    const bad = log.outside_after.L + log.outside_after.R;
    assert.ok(bad <= 60, `outside after: L ${log.outside_after.L} R ${log.outside_after.R} of ${n}`);
    assert.ok(bad / n < 0.001);
  });

  it("no single push exceeds 80 mm (smooth field, not a collapse)", () => {
    assert.ok(log.max_push_mm.L < 80 && log.max_push_mm.R < 80, JSON.stringify(log.max_push_mm));
  });

  it("non-leg muscles are untouched", () => {
    for (const m of reseated.catalog) {
      if (isLegSeatMuscle(m, "L") || isLegSeatMuscle(m, "R")) continue;
      const o = m.v0 * 3;
      assert.equal(out.positions[o], reseated.positions[o], m.id);
    }
  });

  for (const name of ["left", "right"] as const) {
    it(`${name} femur shaft lies inside the mid-thigh muscle mass`, () => {
      const side = name === "left" ? "L" : "R";
      const y0 = KNEE_Y_M + 0.12, y1 = CROTCH_Y_M - 0.1;
      const band = (y: number) => y > y0 && y < y1;
      const fb = bone(seatedSkel, `${name} femur`);
      const femur = bbox(seatedSkel.positions, fb.v0, fb.verts, band);
      const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
      for (const m of out.catalog) {
        if (!/^(hip|knee)/.test(m.joint) || !isLegSeatMuscle(m, side)) continue;
        const b = bbox(out.positions, m.v0, m.verts, band);
        if (!b.n) continue;
        for (let a = 0; a < 3; a++) { min[a] = Math.min(min[a]!, b.min[a]!); max[a] = Math.max(max[a]!, b.max[a]!); }
      }
      for (const a of [0, 2]) {
        assert.ok(femur.c[a]! > min[a]! + 0.01 && femur.c[a]! < max[a]! - 0.01,
          `axis ${a}: femur ${femur.c[a]} muscles [${min[a]}, ${max[a]}]`);
      }
    });
  }

  it("seated feet stay on the floor", () => {
    let minY = Infinity;
    for (const b of seatedSkel.catalog) {
      if (!/^(left|right) /.test(b.english)) continue;
      const bb = bbox(seatedSkel.positions, b.v0, b.verts);
      if (bb.min[1]! < minY) minY = bb.min[1]!;
    }
    assert.ok(minY > -0.003 && minY < 0.03, `min bone y ${minY}`);
    const foot = legs.seat.L.foot;
    assert.ok(foot.sz > 0.85 && foot.sz <= 1.0, `foot z-scale ${foot.sz}`);
  });

  it("muscle seat is fast enough for page load", () => {
    assert.ok(seatMs < 15000, `${seatMs.toFixed(0)} ms`);
  });
});

describe("leg clearance constants match their citations", () => {
  it("Akyer 2014 thigh/calf SAT, Nass 1999 heel pad, 2025 forefoot pad", () => {
    assert.equal(NASS_HEEL_PAD_LOADED_M, 0.0091);
    assert.ok(Math.abs(FOREFOOT_PLANTAR_PAD_WOMEN_M - 0.00632) < 1e-9);
    assert.equal(LEG_RENDER_CLEARANCE_M, 0.002);
    const midThigh = (KNEE_Y_M + CROTCH_Y_M) / 2;
    assert.ok(Math.abs(legSatTarget(midThigh) - AKYER_THIGH_SAT_M) < 1e-9);
    assert.ok(Math.abs(legSatTarget(KNEE_Y_M - 0.15) - AKYER_CALF_SAT_M) < 1e-9);
    assert.equal(legSatTarget(KNEE_Y_M), LEG_RENDER_CLEARANCE_M);
  });
  it("knee blend is a monotone smoothstep from 1 to 0", () => {
    const p = 0.5;
    assert.equal(shankWeight(p + 0.01, p), 0);
    assert.equal(shankWeight(p - KNEE_BLEND_M - 0.01, p), 1);
    let last = -1;
    for (let k = 0; k <= 20; k++) {
      const w = shankWeight(p - (KNEE_BLEND_M * k) / 20, p);
      assert.ok(w >= last - 1e-12);
      last = w;
    }
  });
});
