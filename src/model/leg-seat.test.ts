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
  isGlutealSkin,
  legClearance,
  BUTTOCK_Y_M,
} from "./leg-pose-seat.ts";
import { BURBRIDGE_GLUTEAL_SAT_M } from "./derived-sat.ts";
import { CRANIUM_OCCLUDER_FMA, FEMUR_OCCLUDER_FMA, STERNUM_OCCLUDER_FMA } from "./depth-occluders.ts";
import { createLegInteriorOccluderMaterial, isLegInteriorOccluderFma } from "./leg-occluder.ts";
import { decodeCalfChainPositions, type CalfChainSeat } from "./calf-chain-seat.ts";
import { finishLegMuscles, reseatLegMuscles, seatLegSkeleton, type LegPipeline } from "./leg-seat-pipeline.ts";
import { AMATO_PRETIBIAL_M, AMATO_SUPRAMALLEOLAR_M, BONE_MIN_CLEARANCE_M } from "./leg-bone-seat.ts";
import { legBonePiece, poseLegPoint, sideSkinIndex, HIP_BLEND_M } from "./leg-pose-seat.ts";
import { signedSkinDistance } from "./skin-surface-distance.ts";
import { buildLegSkinBacking, biasLegTendons, LEG_TENDON_RE } from "./leg-skin-backing.ts";
import { createMuscleMaterial } from "./bp3d-muscles.ts";
import * as THREE from "three";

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
let chain: CalfChainSeat;

before(async () => {
  skin = parseMakeHumanSkin(readFileSync(join(publicDir, "skin/female-ansur.bin")).buffer);
  raw = parseBodyPartsSkeleton(ab(readFileSync(join(publicDir, "bones/skeleton.bin"))), json<SkeletonMeta>("bones/skeleton.meta.json"));
  packed = await decodeBodyPartsMuscles(ab(readFileSync(join(publicDir, "muscles/muscles.bin"))), json<MusclesMeta>("muscles/muscles.meta.json"));
  fibula = json<FibulaSeat>("bones/fibula-seat.json");
  reseat = json<LegReseat>("muscles/leg-reseat.json");
  chain = json<CalfChainSeat>("muscles/calf-chain-seat.json");
  const s = seatLegSkeleton(skin, raw, fibula, reseat, chain);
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
  it("no leg-muscle vertex is left at/through the skin; few need the per-vertex fallback", () => {
    let n = 0;
    for (const m of packed.catalog) if (isLegSeatMuscle(m, "L") || isLegSeatMuscle(m, "R")) n += m.verts;
    assert.equal(log.outside_after.L + log.outside_after.R, 0, JSON.stringify(log.outside_after));
    const snapped = log.snapped.L + log.snapped.R;
    assert.ok(snapped <= 60 && snapped / n < 0.001, `snapped ${snapped} of ${n}`);
  });

  it("gluteals are not collapsed by a flipped deep-point sign (was 75 mm)", () => {
    for (const side of ["L", "R"] as const) {
      const m = reseated.catalog.find((e) => e.id === `gluteus_maximus_${side.toLowerCase()}`)!;
      let mx = 0;
      for (let i = 0; i < m.verts; i++) {
        const o = (m.v0 + i) * 3;
        const p = poseLegPoint(legs.seat[side], reseated.positions[o]!, reseated.positions[o + 1]!, reseated.positions[o + 2]!);
        mx = Math.max(mx, Math.hypot(out.positions[o]! - p[0], out.positions[o + 1]! - p[1], out.positions[o + 2]! - p[2]));
      }
      assert.ok(mx < 0.03, `${m.id} moved ${(mx * 1000).toFixed(1)} mm`);
    }
  });

  it("no single muscle push exceeds 60 mm (smooth field, not a collapse)", () => {
    assert.ok(log.max_push_mm.L < 60 && log.max_push_mm.R < 60, JSON.stringify(log.max_push_mm));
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

describe("leg bone seat", () => {
  it("every leg bone vertex is at least 1 mm inside the skin (exact distance)", () => {
    for (const side of ["L", "R"] as const) {
      const index = sideSkinIndex(skin, side);
      let bad = 0, worst = -Infinity;
      for (const b of seatedSkel.catalog) {
        const pc = legBonePiece(b.joint, b.english);
        if (!pc || pc.side !== side) continue;
        for (let i = 0; i < b.verts; i++) {
          const o = (b.v0 + i) * 3;
          const h = signedSkinDistance(index, seatedSkel.positions[o]!, seatedSkel.positions[o + 1]!, seatedSkel.positions[o + 2]!, 4);
          if (!h) continue;
          if (h.d > -BONE_MIN_CLEARANCE_M + 1e-5) bad++;
          worst = Math.max(worst, h.d);
        }
      }
      assert.equal(bad, 0, `${side}: ${bad} bone verts within 1 mm, worst ${(worst * 1000).toFixed(2)} mm`);
    }
    assert.equal(legs.bones.inside_floor_violations.L + legs.bones.inside_floor_violations.R, 0);
  });

  it("thigh rotation is small, about the femoral head, and the head stays put", () => {
    for (const side of ["L", "R"] as const) {
      const d = legs.bones.hip_deg[side];
      assert.ok(Math.abs(d.flexion) <= 15 && Math.abs(d.abduction) <= 15, JSON.stringify(d));
      const name = side === "L" ? "left femur" : "right femur";
      const b0 = bone(raw, name), b1 = bone(seatedSkel, name);
      let top = -Infinity, k = -1;
      for (let i = 0; i < b0.verts; i++) if (raw.positions[(b0.v0 + i) * 3 + 1]! > top) { top = raw.positions[(b0.v0 + i) * 3 + 1]!; k = i; }
      const o0 = (b0.v0 + k) * 3, o1 = (b1.v0 + k) * 3;
      const moved = Math.hypot(raw.positions[o0]! - seatedSkel.positions[o1]!, raw.positions[o0 + 1]! - seatedSkel.positions[o1 + 1]!, raw.positions[o0 + 2]! - seatedSkel.positions[o1 + 2]!);
      assert.ok(moved < 0.006, `${name} head top moved ${(moved * 1000).toFixed(1)} mm`);
    }
    assert.ok(HIP_BLEND_M > 0);
  });

  it("residual bone shape change is bounded and the toe rays were fitted", () => {
    assert.ok(legs.bones.max_push_mm.L < 15 && legs.bones.max_push_mm.R < 15, JSON.stringify(legs.bones.max_push_mm));
    assert.ok(legs.bones.toe_rays >= 8);
  });

  it("most anterior-tibia / supramalleolar verts reach the cited soft-tissue depth", () => {
    for (const side of ["L", "R"] as const) {
      const c = legs.bones.cited_met[side];
      assert.ok(c.of > 50 && c.met / c.of >= 0.7, `${side}: ${c.met}/${c.of}`);
    }
    assert.ok(Math.abs(AMATO_PRETIBIAL_M - 0.008375) < 1e-9);
    assert.ok(Math.abs(AMATO_SUPRAMALLEOLAR_M - 0.006345) < 1e-9);
  });
});

describe("leg skin backing and tendon bias", () => {
  it("covers exactly the leg triangles the derived SAT leaves open or ends on", () => {
    const n = skin.positions.length / 3;
    const none = buildLegSkinBacking(skin, new Float32Array(n));
    const full = buildLegSkinBacking(skin, new Float32Array(n).fill(0.005));
    assert.ok(none.triangles > 1000, `${none.triangles}`);
    assert.equal(full.triangles, 0);
    // one zero corner is enough to be backed
    const t = new Float32Array(n).fill(0.005);
    const a = skin.indices[0]!;
    t[a] = 0;
    const one = buildLegSkinBacking(skin, t);
    assert.ok(one.triangles >= 0 && one.triangles <= 12);
    // legs only: nothing above the iliac crest region, nothing in the arms
    let ymax = -Infinity;
    for (let k = 0; k < none.positions.length / 3; k++) ymax = Math.max(ymax, none.positions[k * 3 + 1]!);
    assert.ok(ymax < CROTCH_Y_M + 0.3, `backing reaches y ${ymax}`);
  });

  it("calcaneal tendon is depth-biased behind the triceps surae sheets", () => {
    const tendon = new THREE.Mesh(new THREE.BufferGeometry(), createMuscleMaterial("calcaneal_tendon", "calcaneal_tendon_l"));
    tendon.userData.muscle = { id: "calcaneal_tendon_l" };
    const soleus = new THREE.Mesh(new THREE.BufferGeometry(), createMuscleMaterial("soleus", "soleus_l"));
    soleus.userData.muscle = { id: "soleus_l" };
    assert.equal(biasLegTendons([tendon, soleus]), 1);
    const tm = tendon.material as THREE.MeshPhysicalMaterial, sm = soleus.material as THREE.MeshPhysicalMaterial;
    assert.ok(tm.polygonOffsetFactor > sm.polygonOffsetFactor && tm.polygonOffsetUnits > sm.polygonOffsetUnits);
    assert.ok(LEG_TENDON_RE.test("calcaneal_tendon_r") && !LEG_TENDON_RE.test("soleus_r"));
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

describe("gluteal seat (Burbridge 2007 gluteal SAT)", () => {
  it("posterior buttock skin gets the 33.2 mm gluteal clearance, the front of the thigh does not", () => {
    const y = BUTTOCK_Y_M;
    assert.equal(isGlutealSkin(y, -0.9), true);
    assert.equal(isGlutealSkin(y, 0.9), false);
    assert.equal(isGlutealSkin(KNEE_Y_M, -0.9), false);
    assert.equal(legClearance(y, -0.1, 0, legs.seat.L, -0.9), BURBRIDGE_GLUTEAL_SAT_M);
    assert.equal(legClearance(y, 0.1, 0, legs.seat.L, 0.9), legSatTarget(y));
  });

  it("gluteus maximus sits under the buttock skin, mostly at Burbridge depth, never through it", () => {
    for (const side of ["L", "R"] as const) {
      const index = sideSkinIndex(skin, side);
      const m = out.catalog.find((e) => e.id === `gluteus_maximus_${side.toLowerCase()}`)!;
      let n = 0, deep = 0, outside = 0;
      for (let i = 0; i < m.verts; i++) {
        const o = (m.v0 + i) * 3;
        const h = signedSkinDistance(index, out.positions[o]!, out.positions[o + 1]!, out.positions[o + 2]!, 4);
        if (!h || !isGlutealSkin(h.qy, h.nz)) continue;
        n++;
        if (h.d > -0.001) outside++;
        if (h.d <= -(BURBRIDGE_GLUTEAL_SAT_M - 0.002)) deep++;
      }
      assert.ok(n > 200, `${m.id}: ${n} verts under buttock skin`);
      assert.equal(outside, 0, `${m.id}: ${outside} verts at the skin`);
      assert.ok(deep / n >= 0.98, `${m.id}: ${deep}/${n} at >= 31.2 mm`);
    }
  });
});

describe("leg muscle-view interior (no see-through femur windows)", () => {
  it("only the femurs get the coloured interior occluder", () => {
    for (const f of FEMUR_OCCLUDER_FMA) assert.equal(isLegInteriorOccluderFma(f), true, f);
    for (const f of [...CRANIUM_OCCLUDER_FMA, ...STERNUM_OCCLUDER_FMA]) assert.equal(isLegInteriorOccluderFma(f), false, f);
    assert.equal(isLegInteriorOccluderFma(undefined), false);
  });

  it("the interior occluder writes colour and depth and is never near-black", () => {
    const m = createLegInteriorOccluderMaterial();
    assert.equal(m.colorWrite, true);
    assert.equal(m.depthWrite, true);
    assert.equal(m.transparent, false);
    assert.equal(m.side, THREE.DoubleSide);
    // sRGB channel maximum, 0..255
    const peak = (c: THREE.Color) => { const h = c.getHex(); return Math.max(h >> 16, (h >> 8) & 255, h & 255); };
    assert.ok(peak(m.emissive) >= 40, `emissive ${m.emissive.getHexString()}`);
    assert.ok(peak(m.color) >= 80, `colour ${m.color.getHexString()}`);
  });
});

/** Unsigned distance from p to a bone's triangle surface. */
function boneSurfaceDistance(skel: SkeletonData, english: string, p: readonly number[]): number {
  const b = bone(skel, english);
  const P = skel.positions, I = skel.indices;
  const v = (k: number) => { const o = (b.v0 + I[b.i0 + k]!) * 3; return new THREE.Vector3(P[o]!, P[o + 1]!, P[o + 2]!); };
  const tri = new THREE.Triangle(), q = new THREE.Vector3(), pt = new THREE.Vector3(p[0], p[1], p[2]);
  let best = Infinity;
  for (let k = 0; k < b.indices; k += 3) {
    tri.set(v(k), v(k + 1), v(k + 2));
    tri.closestPointToPoint(pt, q);
    best = Math.min(best, q.distanceTo(pt));
  }
  return best;
}
function musclePoints(m: MusclesData, id: string): number[][] {
  const e = m.catalog.find((c) => c.id === id);
  assert.ok(e, id);
  const r: number[][] = [];
  for (let i = 0; i < e.verts; i++) { const o = (e.v0 + i) * 3; r.push([m.positions[o]!, m.positions[o + 1]!, m.positions[o + 2]!]); }
  return r;
}
const pct = (a: number[], q: number) => [...a].sort((x, y) => x - y)[Math.floor((a.length - 1) * q)]!;

describe("calf chain seat (gastrocnemius / soleus / calcaneal tendon follow the bones)", () => {
  const CALF = ["gastrocnemius_medial", "gastrocnemius_lateral", "soleus", "plantaris", "popliteus", "calcaneal_tendon"];

  it("sidecar covers every calf muscle with the packed vertex count, positions decode inside their bbox", () => {
    for (const side of ["l", "r"]) for (const stem of CALF) {
      const id = `${stem}_${side}`;
      const c = chain.muscles[id];
      assert.ok(c, id);
      assert.equal(c.verts, packed.catalog.find((e) => e.id === id)!.verts, id);
      const p = decodeCalfChainPositions(c);
      assert.equal(p.length, c.verts * 3);
      for (let k = 0; k < p.length; k++) assert.ok(p[k]! >= c.min[k % 3]! - 1e-6 && p[k]! <= c.max[k % 3]! + 1e-6);
    }
  });

  for (const [name, side] of [["left", "l"], ["right", "r"]] as const) {
    it(`${name} gastrocnemius heads originate on the femoral condyles (origin end ≤ 3 mm)`, () => {
      for (const head of ["medial", "lateral"]) {
        const v = musclePoints(out, `gastrocnemius_${head}_${side}`);
        const ymax = Math.max(...v.map((p) => p[1]!));
        const top = v.filter((p) => p[1]! > ymax - 0.012);
        const d = top.map((p) => boneSurfaceDistance(seatedSkel, `${name} femur`, p));
        // the bone-facing side of the origin end: closest quarter of the top 12 mm
        assert.ok(pct(d, 0.25) <= 0.003, `${head}: p25 ${(pct(d, 0.25) * 1000).toFixed(1)} mm`);
        assert.ok(Math.min(...d) <= 0.001, `${head}: min ${(Math.min(...d) * 1000).toFixed(1)} mm`);
        // the heads reach up over the condyles, not below the joint line
        const femurBottom = bbox(seatedSkel.positions, bone(seatedSkel, `${name} femur`).v0, bone(seatedSkel, `${name} femur`).verts).min[1]!;
        assert.ok(ymax > femurBottom + 0.03, `${head}: top ${(ymax * 1000).toFixed(0)} vs femur bottom ${(femurBottom * 1000).toFixed(0)} mm`);
      }
    });

    it(`${name} calcaneal tendon inserts on the calcaneus (≤ 3 mm)`, () => {
      const v = musclePoints(out, `calcaneal_tendon_${side}`);
      const ymin = Math.min(...v.map((p) => p[1]!));
      const bot = v.filter((p) => p[1]! < ymin + 0.01);
      const d = bot.map((p) => boneSurfaceDistance(seatedSkel, `${name} calcaneus`, p));
      assert.ok(pct(d, 0.5) <= 0.003, `median ${(pct(d, 0.5) * 1000).toFixed(1)} mm`);
    });

    it(`${name} soleus origin end lies on the tibia / fibula (≤ 3 mm)`, () => {
      const v = musclePoints(out, `soleus_${side}`);
      const ymax = Math.max(...v.map((p) => p[1]!));
      const top = v.filter((p) => p[1]! > ymax - 0.03);
      const d = top.map((p) => Math.min(boneSurfaceDistance(seatedSkel, `${name} tibia`, p), boneSurfaceDistance(seatedSkel, `${name} fibula`, p)));
      assert.ok(pct(d, 0.5) <= 0.003, `median ${(pct(d, 0.5) * 1000).toFixed(1)} mm`);
    });

    it(`${name} calf muscles stay ≥ 1 mm inside the leg skin`, () => {
      const index = sideSkinIndex(skin, side === "l" ? "L" : "R");
      for (const stem of CALF) {
        let worst = -Infinity;
        for (const p of musclePoints(out, `${stem}_${side}`)) {
          const h = signedSkinDistance(index, p[0]!, p[1]!, p[2]!, 4);
          if (h) worst = Math.max(worst, h.d);
        }
        assert.ok(worst <= -0.001, `${stem}_${side}: ${(worst * 1000).toFixed(1)} mm`);
      }
    });
  }
});
