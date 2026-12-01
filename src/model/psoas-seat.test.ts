/**
 * Psoas major / quadratus lumborum seat (psoas-seat.ts), measured on the
 * seated meshes with an independent signed distance (mesh-sdf.ts):
 * origins on T12–L5 and the femoral insertion of the official
 * BodyParts3D psoas, belly in front of the transverse processes, no
 * break along the course, nothing pushed into the pelvis, no kidney
 * overlap, quadratus lumborum back on L1 / twelfth rib / iliac crest.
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
import { parseHraOrgans, type OrgansMeta } from "./hra-organs.ts";
import { makeMeshSdf } from "./mesh-sdf.ts";
import { ILIOPSOAS_SEAT_VERTEBRAE, seatIliopsoasOnSpine, windingNumber, type PsoasSeatReport } from "./psoas-seat.ts";
import { applyDisplayVerticalRemap } from "./vertical-remap.ts";

const here = dirname(fileURLToPath(import.meta.url));
const publicDir = join(here, "../../public");
const ab = (b: Buffer) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
const json = <T>(rel: string) => JSON.parse(readFileSync(join(publicDir, rel), "utf8")) as T;
const mm = (m: number) => (m * 1000).toFixed(1);

type Mesh = { pos: Float32Array; idx: ArrayLike<number>; verts: number };
function normals(pos: Float32Array, idx: ArrayLike<number>): Float32Array {
  const n = new Float32Array(pos.length);
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t]! * 3, b = idx[t + 1]! * 3, c = idx[t + 2]! * 3;
    const ux = pos[b]! - pos[a]!, uy = pos[b + 1]! - pos[a + 1]!, uz = pos[b + 2]! - pos[a + 2]!;
    const vx = pos[c]! - pos[a]!, vy = pos[c + 1]! - pos[a + 1]!, vz = pos[c + 2]! - pos[a + 2]!;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const k of [a, b, c]) { n[k] += nx; n[k + 1] += ny; n[k + 2] += nz; }
  }
  // Outward normals: flip a mesh wound clockwise (negative signed volume).
  let vol = 0;
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t]! * 3, b = idx[t + 1]! * 3, c = idx[t + 2]! * 3;
    vol += pos[a]! * (pos[b + 1]! * pos[c + 2]! - pos[b + 2]! * pos[c + 1]!) - pos[a + 1]! * (pos[b]! * pos[c + 2]! - pos[b + 2]! * pos[c]!) + pos[a + 2]! * (pos[b]! * pos[c + 1]! - pos[b + 1]! * pos[c]!);
  }
  if (vol < 0) for (let i = 0; i < n.length; i++) n[i] = -n[i]!;
  return n;
}
/** Inside by the closest-point normal; only trusted near the surface (a far point can see a back face). */
const NEAR_M = 0.01;
/** Signed distance; a negative (inside) answer is confirmed by the winding number, since at the tip of a thin process a point outside can see the closest-point normal turned away. */
const sdfOf = (m: Mesh): ReturnType<typeof makeMeshSdf> => {
  const f = makeMeshSdf(m.pos, m.idx, normals(m.pos, m.idx), 0.005);
  return (x, y, z, r) => { const h = f(x, y, z, r); return h.d < 0 && windingNumber(m.pos, m.idx, [x, y, z]) < 0.5 ? { ...h, d: -h.d } : h; };
};
const bone = (s: SkeletonData, name: string): Mesh => {
  const e = s.catalog.find((b) => b.english === name);
  assert.ok(e, name);
  return { pos: s.positions.slice(e.v0 * 3, (e.v0 + e.verts) * 3), idx: s.indices.subarray(e.i0, e.i0 + e.indices), verts: e.verts };
};
const muscle = (m: MusclesData, id: string): Mesh => {
  const e = m.catalog.find((c) => c.id === id);
  assert.ok(e, id);
  return { pos: m.positions.slice(e.v0 * 3, (e.v0 + e.verts) * 3), idx: m.indices.subarray(e.i0, e.i0 + e.indices), verts: e.verts };
};
const minDist = (m: Mesh, sdf: ReturnType<typeof makeMeshSdf>) => {
  let best = Infinity;
  for (let i = 0; i < m.verts; i++) best = Math.min(best, Math.abs(sdf(m.pos[i * 3]!, m.pos[i * 3 + 1]!, m.pos[i * 3 + 2]!, 12).d));
  return best;
};

let raw: SkeletonData, bones: SkeletonData, packed: MusclesData, before0: MusclesData, out: MusclesData;
const report: PsoasSeatReport = {};
let seatMs = 0;
let kidneys: Mesh[] = [];

before(async () => {
  const skin = parseMakeHumanSkin(readFileSync(join(publicDir, "skin/female-ansur.bin")).buffer);
  raw = parseBodyPartsSkeleton(ab(readFileSync(join(publicDir, "bones/skeleton.bin"))), json<SkeletonMeta>("bones/skeleton.meta.json"));
  packed = await decodeBodyPartsMuscles(ab(readFileSync(join(publicDir, "muscles/muscles.bin"))), json<MusclesMeta>("muscles/muscles.meta.json"));
  const legSeated = seatLegSkeleton(skin, raw, json("bones/fibula-seat.json"), json("muscles/leg-reseat.json"), json("muscles/calf-chain-seat.json"), json("bones/hip-joint-seat.json"));
  const seat = computeSpineSeat(skin, legSeated.skeleton);
  bones = applySpineSeatToSkeleton(legSeated.skeleton, seat);
  before0 = applySpineSeatToMuscles(reseatLegMuscles(packed, legSeated.legs), seat);
  const t0 = performance.now();
  out = seatIliopsoasOnSpine(packed, before0, raw, bones, report);
  seatMs = performance.now() - t0;
  const organs = followLegPipelineOrgans(parseHraOrgans(ab(readFileSync(join(publicDir, "organs/organs.bin"))), json<OrgansMeta>("organs/organs.meta.json")), legSeated.legs);
  applyDisplayVerticalRemap({
    skin,
    skeleton: { positions: bones.positions, catalog: bones.catalog, ymin: bones.ymin, ymax: bones.ymax, kind: "skeleton" },
    meshes: [
      { positions: raw.positions, catalog: raw.catalog, ymin: raw.ymin, ymax: raw.ymax, kind: "skeleton" },
      { positions: packed.positions, catalog: packed.catalog, ymin: packed.ymin, ymax: packed.ymax, kind: "muscles", indices: packed.indices },
      { positions: before0.positions, catalog: before0.catalog, ymin: before0.ymin, ymax: before0.ymax, kind: "muscles", indices: before0.indices },
      { positions: out.positions, catalog: out.catalog, ymin: out.ymin, ymax: out.ymax, kind: "muscles", indices: out.indices, keepInside: true },
      { positions: organs.positions, catalog: organs.catalog, ymin: organs.ymin, ymax: organs.ymax },
    ],
  });
  kidneys = organs.catalog.filter((o) => /^kidney_[lr]$/.test(o.id)).map((o) => ({ pos: organs.positions.slice(o.v0 * 3, (o.v0 + o.verts) * 3), idx: organs.indices.subarray(o.i0, o.i0 + o.indices), verts: o.verts }));
});

describe("psoas major and quadratus lumborum on the seated lumbar spine", () => {
  it("runs once, in well under 3 s", () => {
    assert.ok(seatMs < 3000, `${seatMs.toFixed(0)} ms`);
    for (const id of ["psoas_major_l", "psoas_major_r", "quadratus_lumborum_l", "quadratus_lumborum_r"]) assert.ok(report[id], id);
  });

  it("origins: every official T12–L5 contact (≤ 1.5 mm on the raw meshes) is ≤ 3 mm from the seated vertebra", () => {
    for (const side of ["l", "r"]) {
      const r = muscle(packed, `psoas_major_${side}`), s = muscle(out, `psoas_major_${side}`);
      let levels = 0;
      for (const vb of ILIOPSOAS_SEAT_VERTEBRAE) {
        const rawSdf = sdfOf(bone(raw, vb)), seatSdf = sdfOf(bone(bones, vb));
        let n = 0, worst = 0;
        for (let i = 0; i < r.verts; i++) {
          if (Math.abs(rawSdf(r.pos[i * 3]!, r.pos[i * 3 + 1]!, r.pos[i * 3 + 2]!).d) > 0.0015) continue;
          n++;
          worst = Math.max(worst, Math.abs(seatSdf(s.pos[i * 3]!, s.pos[i * 3 + 1]!, s.pos[i * 3 + 2]!, 12).d));
        }
        if (n) levels++;
        assert.ok(worst <= 0.003, `psoas_major_${side} on ${vb}: ${n} contacts, worst ${mm(worst)} mm`);
      }
      assert.equal(levels, ILIOPSOAS_SEAT_VERTEBRAE.length, `psoas_major_${side} touches every T12–L5 level`);
    }
  });

  it("insertion: the tendon end stays on the seated femur (lesser trochanter) as on the raw meshes", () => {
    for (const [side, sn] of [["l", "left"], ["r", "right"]] as const) {
      const rawD = minDist(muscle(packed, `psoas_major_${side}`), sdfOf(bone(raw, `${sn} femur`)));
      const seatD = minDist(muscle(out, `psoas_major_${side}`), sdfOf(bone(bones, `${sn} femur`)));
      assert.ok(seatD <= Math.max(0.003, rawD + 0.002), `psoas_major_${side} → femur ${mm(rawD)} raw, ${mm(seatD)} mm seated`);
    }
  });

  it("belly anterolateral: in front of the transverse processes at L2–L4, not behind them at L5", () => {
    for (const [side, sg] of [["l", 1], ["r", -1]] as const) {
      const s = muscle(out, `psoas_major_${side}`);
      for (const [vb, min] of [["second lumbar vertebra", 0.003], ["third lumbar vertebra", 0.003], ["fourth lumbar vertebra", 0.003], ["fifth lumbar vertebra", -0.003]] as const) {
        const b = bone(bones, vb);
        let ty = 0, tz = 0, tn = 0;
        for (let i = 0; i < b.verts; i++) if (b.pos[i * 3]! * sg > 0.035) { ty += b.pos[i * 3 + 1]!; tz += b.pos[i * 3 + 2]!; tn++; }
        assert.ok(tn > 5, `${vb} transverse process`);
        ty /= tn; tz /= tn;
        let z = 0, n = 0, xs = 0;
        for (let i = 0; i < s.verts; i++) if (Math.abs(s.pos[i * 3 + 1]! - ty) < 0.006) { z += s.pos[i * 3 + 2]!; xs += s.pos[i * 3]! * sg; n++; }
        assert.ok(n > 10, `psoas slice at ${vb}`);
        // (+z is anterior.) At L5 the world slice tilts with the lordosis; the official
        // BodyParts3D relation there is +0.8…+1.5 mm in the vertebra's own frame.
        assert.ok(z / n - tz >= min, `psoas_major_${side} at ${vb}: belly ${mm(z / n - tz)} mm in front of the transverse process`);
        assert.ok(xs / n > 0.02, `psoas_major_${side} at ${vb}: belly lateral to the body (x ${mm(xs / n)} mm)`);
      }
    }
  });

  it("one piece along the course: no torn or crushed edges against the official mesh", () => {
    for (const id of ["psoas_major_l", "psoas_major_r", "quadratus_lumborum_l", "quadratus_lumborum_r"]) {
      const r = muscle(packed, id), s = muscle(out, id), ratios: number[] = [];
      for (let t = 0; t < r.idx.length; t += 3) for (let k = 0; k < 3; k++) {
        const a = r.idx[t + k]! * 3, b = r.idx[t + ((k + 1) % 3)]! * 3;
        const l0 = Math.hypot(r.pos[a]! - r.pos[b]!, r.pos[a + 1]! - r.pos[b + 1]!, r.pos[a + 2]! - r.pos[b + 2]!);
        if (l0 < 1e-5) continue;
        ratios.push(Math.hypot(s.pos[a]! - s.pos[b]!, s.pos[a + 1]! - s.pos[b + 1]!, s.pos[a + 2]! - s.pos[b + 2]!) / l0);
      }
      ratios.sort((p, q) => p - q);
      const p99 = ratios[Math.floor(ratios.length * 0.99)]!, max = ratios[ratios.length - 1]!;
      assert.ok(p99 <= 2.5 && max <= 6, `${id} edge stretch p99 ${p99.toFixed(2)} max ${max.toFixed(2)}`);
    }
  });

  it("nothing carried into the sacrum, the hip bones or L2–L5 (beyond the official overlap)", () => {
    const check = (id: string, names: string[]) => {
      const r = muscle(packed, id), s = muscle(out, id);
      for (const nm of names) {
        const rs = sdfOf(bone(raw, nm)), ss = sdfOf(bone(bones, nm));
        let bad = 0, deepest = 0;
        for (let i = 0; i < s.verts; i++) {
          const d = ss(s.pos[i * 3]!, s.pos[i * 3 + 1]!, s.pos[i * 3 + 2]!, 4).d;
          if (d >= -0.0005 || d < -NEAR_M) continue;
          if (rs(r.pos[i * 3]!, r.pos[i * 3 + 1]!, r.pos[i * 3 + 2]!, 4).d < 0) continue; // official overlap
          bad++; deepest = Math.min(deepest, d);
        }
        assert.equal(bad, 0, `${id}: ${bad} verts inside ${nm} (deepest ${mm(-deepest)} mm)`);
      }
    };
    for (const [side, sn] of [["l", "left"], ["r", "right"]] as const) {
      check(`psoas_major_${side}`, ["sacrum", `${sn} hip bone`]);
      check(`quadratus_lumborum_${side}`, ["second lumbar vertebra", "third lumbar vertebra", "fourth lumbar vertebra", "fifth lumbar vertebra"]);
    }
  });

  it("quadratus lumborum back on L1, the twelfth rib and the iliac crest, along the transverse-process plane", () => {
    for (const [side, sn, sg] of [["l", "left", 1], ["r", "right", -1]] as const) {
      // Per level L2–L5: the QL lies along the transverse-process tips, between
      // the anterior and middle layers of the thoracolumbar fascia (Gray's), so
      // its slice centroid must sit near the TP plane, not 4–5 cm behind it as
      // before the seat (old: −38…−52 mm behind the TP centroids).
      const q0 = muscle(out, `quadratus_lumborum_${side}`);
      for (const vb of ["second lumbar vertebra", "third lumbar vertebra", "fourth lumbar vertebra", "fifth lumbar vertebra"]) {
        const b = bone(bones, vb);
        let ty = 0, tz = 0, tn = 0;
        for (let i = 0; i < b.verts; i++) if (b.pos[i * 3]! * sg > 0.035) { ty += b.pos[i * 3 + 1]!; tz += b.pos[i * 3 + 2]!; tn++; }
        ty /= tn; tz /= tn;
        let z = 0, n = 0;
        for (let i = 0; i < q0.verts; i++) if (Math.abs(q0.pos[i * 3 + 1]! - ty) < 0.006) { z += q0.pos[i * 3 + 2]!; n++; }
        assert.ok(n > 10, `slice at ${vb}`);
        const rel = z / n - tz;
        assert.ok(rel > -0.025 && rel < 0.015, `quadratus_lumborum_${side} at ${vb}: ${mm(rel)} mm from the TP plane`);
      }
      const before = muscle(before0, `quadratus_lumborum_${side}`), q = muscle(out, `quadratus_lumborum_${side}`);
      const l1 = sdfOf(bone(bones, "first lumbar vertebra")), rib = sdfOf(bone(bones, `${sn} twelfth rib`)), hip = sdfOf(bone(bones, `${sn} hip bone`));
      const [a, b, c] = [minDist(q, l1), minDist(q, rib), minDist(q, hip)];
      assert.ok(a <= 0.003, `quadratus_lumborum_${side} → L1 ${mm(a)} mm (before ${mm(minDist(before, l1))})`);
      assert.ok(b <= 0.01, `quadratus_lumborum_${side} → twelfth rib ${mm(b)} mm (before ${mm(minDist(before, rib))})`);
      // The raw mesh stops 18 mm short of the raw hip bone; it must not end further off.
      const rawC = minDist(muscle(packed, `quadratus_lumborum_${side}`), sdfOf(bone(raw, `${sn} hip bone`)));
      assert.ok(c <= rawC + 0.002, `quadratus_lumborum_${side} → iliac crest ${mm(c)} mm (raw ${mm(rawC)})`);
    }
  });

  it("no psoas or quadratus lumborum vertex inside a kidney", () => {
    assert.equal(kidneys.length, 2, "both kidneys");
    const ks = kidneys.map(sdfOf);
    for (const id of ["psoas_major_l", "psoas_major_r", "quadratus_lumborum_l", "quadratus_lumborum_r"]) {
      const s = muscle(out, id);
      let inside = 0;
      for (let i = 0; i < s.verts; i++) for (const k of ks) { const d = k(s.pos[i * 3]!, s.pos[i * 3 + 1]!, s.pos[i * 3 + 2]!, 4).d; if (d < 0 && d > -NEAR_M) inside++; }
      assert.equal(inside, 0, `${id}: ${inside} verts inside a kidney`);
    }
  });
});
