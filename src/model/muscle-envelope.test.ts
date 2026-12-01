import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { parseMakeHumanSkin } from "./mh-skin.ts";
import { decodeBodyPartsMuscles, type MusclesMeta } from "./bp3d-muscles.ts";
import { parseHraOrgans, type OrgansMeta } from "./hra-organs.ts";
import { parseBodyPartsSkeleton, type SkeletonMeta } from "./bp3d-bones.ts";
import { isSuperficialDissection, isDefaultMuscleVisible } from "./muscle-layers.ts";
import {
  envelopePokeReport,
  LEMON_STERNUM_SKIN_TO_CORTEX_M,
  BURBRIDGE_GLUTEAL_SAT_M,
  seatMusclesInsideEnvelope,
  KNEE_ATTACHMENT_MAX_M,
} from "./muscle-envelope.ts";
import { meshQuality, edgeLengthDelta } from "./shape-quality.ts";
import { seatLegSkeleton, reseatLegMuscles, finishLegMuscles } from "./leg-seat-pipeline.ts";
import { poseLegPoint, isLegSeatMuscle } from "./leg-pose-seat.ts";
import type { FibulaSeat, LegReseat } from "./fibula-seat.ts";
import { CHEST_HEIGHT_MM, INTERNIPPLE_MM, KNEE_HEIGHT_MIDPATELLA_MM } from "./body.ts";

const here = dirname(fileURLToPath(import.meta.url));
const publicDir = join(here, "../../public");

function loadAll() {
  const skin = parseMakeHumanSkin(readFileSync(join(publicDir, "skin/female-ansur.bin")).buffer);
  const mRaw = readFileSync(join(publicDir, "muscles/muscles.bin"));
  const mMeta = JSON.parse(readFileSync(join(publicDir, "muscles/muscles.meta.json"), "utf8")) as MusclesMeta;
  const fRaw = readFileSync(join(publicDir, "fat/fat.bin"));
  const fMeta = JSON.parse(readFileSync(join(publicDir, "fat/fat.meta.json"), "utf8")) as OrgansMeta;
  const fat = parseHraOrgans(fRaw.buffer.slice(fRaw.byteOffset, fRaw.byteOffset + fRaw.byteLength), fMeta);
  return { skin, mRaw, mMeta, fat };
}

// Elbow/wrist/knee leftovers can be a hanging-pose mismatch between
// official TARO and the MH limbs (hands hang in front of the thighs)
// and are not forced in this pass. Shoulder-parented upper-arm muscles
// (deltoid, biceps, triceps) are included.
const PRIORITY_JOINTS = new Set(["thoracic", "shoulderL", "shoulderR", "lumbar"]);

describe("female skin-minus-fat muscle envelope", () => {
  it("uses the already-cited Lemon 2021 sternal soft-tissue depth as the clearance", () => {
    assert.equal(LEMON_STERNUM_SKIN_TO_CORTEX_M, 0.01298);
  });

  it("cites Burbridge 2007 female gluteal SAT for gluteus maximus", () => {
    assert.equal(BURBRIDGE_GLUTEAL_SAT_M, 0.0332);
  });

  it("keeps superficial trunk, shoulder and upper-arm muscles inside the skin minus the cited subcut margin, and behind official fat", async () => {
    const { skin, mRaw, mMeta, fat } = loadAll();
    const raw = await decodeBodyPartsMuscles(mRaw.buffer.slice(mRaw.byteOffset, mRaw.byteOffset + mRaw.byteLength), mMeta);
    const { muscles, log } = seatMusclesInsideEnvelope(raw, skin, fat);
    assert.ok(log.moved_verts > 0, "expected the official TARO pack to need an envelope seat");
    console.log(
      `envelope seat moved ${log.moved_verts}/${log.considered_verts} verts, max pull ${log.max_pull_mm.toFixed(1)} mm`,
    );
    const rows = envelopePokeReport(muscles, skin, fat, (id, joint) => {
      return isSuperficialDissection(id, undefined) && PRIORITY_JOINTS.has(joint);
    });
    const bad = rows.filter((r) => r.maxMm > 2.0);
    const lines = bad
      .sort((a, b) => b.maxMm - a.maxMm)
      .map((r) => `${r.id} ${r.kind} ${r.maxMm.toFixed(1)} mm n=${r.n}`);
    if (lines.length) console.log("leftover > 2 mm:\n" + lines.join("\n"));
    assert.equal(lines.length, 0, `superficial trunk/shoulder/upper-arm leftover > 2 mm:\n${lines.join("\n")}`);
  });
});

describe("HRA breast complex on the MH bust", () => {
  it("places each breast-fat anterior pole under the MH mound at ANSUR chest height", () => {
    const skin = parseMakeHumanSkin(readFileSync(join(publicDir, "skin/female-ansur.bin")).buffer);
    const fRaw = readFileSync(join(publicDir, "fat/fat.bin"));
    const fMeta = JSON.parse(readFileSync(join(publicDir, "fat/fat.meta.json"), "utf8")) as OrgansMeta;
    const fat = parseHraOrgans(fRaw.buffer.slice(fRaw.byteOffset, fRaw.byteOffset + fRaw.byteLength), fMeta);
    const chestY = CHEST_HEIGHT_MM / 1000;
    for (const side of ["l", "r"] as const) {
      const sign = side === "l" ? 1 : -1;
      const tissue = fat.catalog.find((o) => o.id === `breast_fat_${side}`);
      assert.ok(tissue, `missing breast_fat_${side}`);
      let ant = { x: 0, y: 0, z: -Infinity };
      for (let i = 0; i < tissue!.verts; i++) {
        const s = (tissue!.v0 + i) * 3;
        const z = fat.positions[s + 2];
        if (z > ant.z) ant = { x: fat.positions[s], y: fat.positions[s + 1], z };
      }
      // MH mound peak: anterior-most packed bustIndex vertex on this side
      // (same corresponding surface the packer lands on).
      let mh = { x: 0, y: 0, z: -Infinity };
      for (let b = 0; b < skin.bustIndex.length; b++) {
        const i = skin.bustIndex[b];
        const x = skin.positions[i * 3], y = skin.positions[i * 3 + 1], z = skin.positions[i * 3 + 2];
        if (x * sign <= 0.03) continue;
        if (z > mh.z) mh = { x, y, z };
      }
      assert.ok(mh.z > 0.1, `no MH bust peak on ${side}`);
      const dx = Math.abs(ant.x - mh.x);
      const dy = Math.abs(ant.y - mh.y);
      const dz = mh.z - ant.z; // official fat should sit just under the mound
      console.log(
        `breast_fat_${side} anterior (${ant.x.toFixed(3)},${ant.y.toFixed(3)},${ant.z.toFixed(3)})  ` +
          `MH (${mh.x.toFixed(3)},${mh.y.toFixed(3)},${mh.z.toFixed(3)})  ` +
          `Δxy=${((Math.hypot(dx, dy)) * 1000).toFixed(1)} mm  under=${(dz * 1000).toFixed(1)} mm`,
      );
      assert.ok(Math.hypot(dx, dy) < 0.020, `breast_fat_${side} anterior is ${Math.hypot(dx, dy) * 1000} mm from the MH mound peak in XY`);
      assert.ok(Math.abs(ant.y - chestY) < 0.025, `breast_fat_${side} anterior y ${ant.y} vs ANSUR chest height ${chestY}`);
      assert.ok(dz >= 0 && dz <= 0.012, `breast_fat_${side} should sit 0–12 mm under the MH mound, under=${dz * 1000} mm`);
      // Internipple is a mid-sagittal check, not the landing itself (n=50, not ANSUR).
      assert.ok(ant.x * sign > 0.05, `breast_fat_${side} is not on the labeled side`);
      void INTERNIPPLE_MM;
    }
  });
});

const WALL = /pectoralis_major|rectus_abdominis|external_oblique|internal_oblique|deltoid/;

describe("capped muscle shape vs official packed source", () => {
  it("keeps a rigid or low-frequency seat from smearing official inscriptions and inventing folds", async () => {
    const { skin, mRaw, mMeta, fat } = loadAll();
    const raw = await decodeBodyPartsMuscles(mRaw.buffer.slice(mRaw.byteOffset, mRaw.byteOffset + mRaw.byteLength), mMeta);
    const { muscles } = seatMusclesInsideEnvelope(raw, skin, fat);
    const bad: string[] = [];
    for (const m of raw.catalog) {
      if (!WALL.test(m.id)) continue;
      const q0 = meshQuality(raw.positions, m.v0, m.verts, raw.indices, m.i0, m.indices);
      const q1 = meshQuality(muscles.positions, m.v0, m.verts, muscles.indices, m.i0, m.indices);
      if (q1.degenerate > q0.degenerate) {
        bad.push(`${m.id}  new degenerates ${q1.degenerate} > source ${q0.degenerate}`);
      }
      if (q1.foldEdges > q0.foldEdges + 8) {
        bad.push(`${m.id}  new folds ${q1.foldEdges} > source ${q0.foldEdges}`);
      }
      const e = edgeLengthDelta(raw.positions, muscles.positions, m.v0, raw.indices, m.i0, m.indices);
      // Engineering bounds, not published anatomical tolerances. Official
      // 99% sheets include sub-5 mm slivers whose relative change is
      // noisy; judge the seat in millimetres. A per-vertex Z clamp
      // smeared inscriptions by well more than this.
      if (e.meanAbsMm > 1.5 || e.p99AbsMm > 6) {
        bad.push(
          `${m.id}  edge mean ${e.meanAbsMm.toFixed(2)} mm / ${(e.meanRel * 100).toFixed(2)}%  ` +
            `p99 ${e.p99AbsMm.toFixed(2)} mm / ${(e.p99Rel * 100).toFixed(1)}%`,
        );
      }
      console.log(
        `${m.id}  folds ${q0.foldEdges}->${q1.foldEdges}  deg ${q0.degenerate}->${q1.degenerate}  ` +
          `edge mean ${e.meanAbsMm.toFixed(2)} mm (${(e.meanRel * 100).toFixed(2)}%)  ` +
          `p99 ${e.p99AbsMm.toFixed(2)} mm (${(e.p99Rel * 100).toFixed(1)}%)`,
      );
    }
    assert.equal(bad.length, 0, `capped muscles lost official shape:\n${bad.join("\n")}`);
  });
});

const KNEE_Y = KNEE_HEIGHT_MIDPATELLA_MM / 1000;

function muscleVerts(
  pos: Float32Array,
  catalog: { id: string; v0: number; verts: number }[],
  re: RegExp,
  side: "_l" | "_r",
) {
  const out: { x: number; y: number; z: number }[] = [];
  for (const m of catalog) {
    if (!re.test(m.id) || !m.id.endsWith(side)) continue;
    for (let i = 0; i < m.verts; i++) {
      const s = (m.v0 + i) * 3;
      out.push({ x: pos[s]!, y: pos[s + 1]!, z: pos[s + 2]! });
    }
  }
  return out;
}

function boneVerts(
  bones: ReturnType<typeof parseBodyPartsSkeleton>,
  re: RegExp,
  sideL: boolean,
) {
  const out: { x: number; y: number; z: number }[] = [];
  for (const b of bones.catalog) {
    const name = `${b.english ?? ""} ${b.fma} ${b.joint}`.toLowerCase();
    if (!re.test(name) && !re.test(b.fma ?? "")) continue;
    if (sideL && b.joint.endsWith("R")) continue;
    if (!sideL && b.joint.endsWith("L")) continue;
    for (let i = 0; i < b.verts; i++) {
      const s = (b.v0 + i) * 3;
      out.push({ x: bones.positions[s]!, y: bones.positions[s + 1]!, z: bones.positions[s + 2]! });
    }
  }
  return out;
}

function minDist(
  a: { x: number; y: number; z: number }[],
  b: { x: number; y: number; z: number }[],
  y0: number,
  y1: number,
) {
  const A = a.filter((p) => p.y >= y0 && p.y <= y1);
  const B = b.filter((p) => p.y >= y0 && p.y <= y1);
  let best = Infinity;
  for (const p of A) {
    for (const q of B) {
      const d = Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z);
      if (d < best) best = d;
    }
  }
  return best;
}

describe("knee-crossing muscle attachments", () => {
  it("keeps vasti/quads on the patella, hamstrings on the tibia/fibula, and gastrocnemius on the femur, within KNEE_ATTACHMENT_MAX_M", async () => {
    const { skin, mRaw, mMeta, fat } = loadAll();
    const raw = await decodeBodyPartsMuscles(mRaw.buffer.slice(mRaw.byteOffset, mRaw.byteOffset + mRaw.byteLength), mMeta);
    const { muscles } = seatMusclesInsideEnvelope(raw, skin, fat);
    const bRaw = readFileSync(join(publicDir, "bones/skeleton.bin"));
    const bones = parseBodyPartsSkeleton(
      bRaw.buffer.slice(bRaw.byteOffset, bRaw.byteOffset + bRaw.byteLength),
      JSON.parse(readFileSync(join(publicDir, "bones/skeleton.meta.json"), "utf8")) as SkeletonMeta,
    );

    const quads = muscleVerts(muscles.positions, muscles.catalog, /rectus_femoris|vastus_/, "_l");
    const ham = muscleVerts(muscles.positions, muscles.catalog, /biceps_femoris|semitendinosus|semimembranosus/, "_l");
    const gas = muscleVerts(muscles.positions, muscles.catalog, /gastrocnemius/, "_l");
    const patella = boneVerts(bones, /patella/, true);
    const tibFib = boneVerts(bones, /tibia|fibula/, true);
    const femur = boneVerts(bones, /femur/, true);

    const q2p = minDist(quads, patella, KNEE_Y - 0.05, KNEE_Y + 0.10);
    const h2t = minDist(ham, tibFib, KNEE_Y - 0.07, KNEE_Y + 0.07);
    const g2f = minDist(gas, femur, KNEE_Y - 0.03, KNEE_Y + 0.13);
    const q2g = minDist(quads, gas, KNEE_Y - 0.10, KNEE_Y + 0.13);
    const h2g = minDist(ham, gas, KNEE_Y - 0.10, KNEE_Y + 0.13);

    const rows = [
      `quads-patella ${(q2p * 1000).toFixed(1)} mm`,
      `ham-tibia/fibula ${(h2t * 1000).toFixed(1)} mm`,
      `gastroc-femur ${(g2f * 1000).toFixed(1)} mm`,
      `quads-gastroc neighbor ${(q2g * 1000).toFixed(1)} mm`,
      `ham-gastroc neighbor ${(h2g * 1000).toFixed(1)} mm`,
    ];
    console.log("knee attachments (L): " + rows.join("  "));
    const cap = KNEE_ATTACHMENT_MAX_M;
    assert.ok(q2p <= cap, `quads drifted ${ (q2p * 1000).toFixed(1) } mm from the patella (max ${cap * 1000} mm)`);
    assert.ok(h2t <= cap, `hamstrings drifted ${ (h2t * 1000).toFixed(1) } mm from the tibia/fibula (max ${cap * 1000} mm)`);
    assert.ok(g2f <= cap, `gastrocnemius drifted ${ (g2f * 1000).toFixed(1) } mm from the femur (max ${cap * 1000} mm)`);
    assert.ok(q2g <= cap, `quads-gastroc gap ${ (q2g * 1000).toFixed(1) } mm (max ${cap * 1000} mm)`);
    assert.ok(h2g <= cap, `ham-gastroc gap ${ (h2g * 1000).toFixed(1) } mm (max ${cap * 1000} mm)`);
  });
});

describe("popliteal side silhouette", () => {
  it("does not pull the default-visible posterior envelope at the lower thigh more than 15 mm anterior of packed", async () => {
    const { skin, mRaw, mMeta, fat } = loadAll();
    const packed = await decodeBodyPartsMuscles(mRaw.buffer.slice(mRaw.byteOffset, mRaw.byteOffset + mRaw.byteLength), mMeta);
    // Displayed leg muscles come from the leg pipeline (MannequinView:
    // reseatLegMuscles -> envelope -> finishLegMuscles overwrites the
    // leg-joint verts), so measure that output. The leg seat poses the
    // packed thigh/shank onto the MH legs (poseLegPoint), so "packed" is
    // compared in that same pose: the check is still how far the seat
    // pulls the posterior envelope in, not the pose change itself.
    const bRaw = readFileSync(join(publicDir, "bones/skeleton.bin"));
    const bones = parseBodyPartsSkeleton(
      bRaw.buffer.slice(bRaw.byteOffset, bRaw.byteOffset + bRaw.byteLength),
      JSON.parse(readFileSync(join(publicDir, "bones/skeleton.meta.json"), "utf8")) as SkeletonMeta,
    );
    const J = (p: string) => JSON.parse(readFileSync(join(publicDir, p), "utf8"));
    const legSeated = seatLegSkeleton(
      skin, bones, J("bones/fibula-seat.json") as FibulaSeat, J("muscles/leg-reseat.json") as LegReseat,
      J("muscles/calf-chain-seat.json"), J("bones/hip-joint-seat.json"),
    );
    const reseated = reseatLegMuscles(packed, legSeated.legs);
    const { muscles } = seatMusclesInsideEnvelope(reseated, skin, fat);
    finishLegMuscles(reseated, muscles, skin, legSeated.legs);
    const posedPacked = new Float32Array(reseated.positions);
    for (const m of reseated.catalog) {
      if (!isLegSeatMuscle(m, "L")) continue;
      for (let i = 0; i < m.verts; i++) {
        const o = (m.v0 + i) * 3;
        const r = poseLegPoint(legSeated.legs.seat.L, posedPacked[o]!, posedPacked[o + 1]!, posedPacked[o + 2]!);
        posedPacked[o] = r[0]; posedPacked[o + 1] = r[1]; posedPacked[o + 2] = r[2];
      }
    }
    const raw = { ...reseated, positions: posedPacked };

    const zminOf = (
      pos: Float32Array,
      catalog: typeof raw.catalog,
      y: number,
      band = 0.012,
    ) => {
      let zmin = Infinity, n = 0;
      for (const m of catalog) {
        if (!m.id.endsWith("_l") || !isDefaultMuscleVisible(m.id, m.stem)) continue;
        for (let i = 0; i < m.verts; i++) {
          const s = (m.v0 + i) * 3;
          const x = pos[s]!, yy = pos[s + 1]!, z = pos[s + 2]!;
          if (x < 0.04 || Math.abs(yy - y) > band) continue;
          n++;
          if (z < zmin) zmin = z;
        }
      }
      return { zmin, n };
    };

    const rows: string[] = [];
    for (const y of [0.44, 0.48, 0.52, 0.56]) {
      const p = zminOf(raw.positions, raw.catalog, y);
      const s = zminOf(muscles.positions, muscles.catalog, y);
      assert.ok(p.n > 20 && s.n > 20, `Y=${y} missing samples packed=${p.n} seated=${s.n}`);
      const anteriorMm = (s.zmin - p.zmin) * 1000;
      rows.push(`Y=${(y * 1000).toFixed(0)} packedZmin=${(p.zmin * 1000).toFixed(1)} seatedZmin=${(s.zmin * 1000).toFixed(1)} anteriorShift=${anteriorMm.toFixed(1)} mm`);
      // Positive = seated is more anterior than packed (opens a posterior hole).
      assert.ok(
        anteriorMm <= 0.015 * 1000,
        `lower-thigh posterior envelope receded ${anteriorMm.toFixed(1)} mm anterior of packed at Y=${(y * 1000).toFixed(0)} (max 15 mm): ${rows[rows.length - 1]}`,
      );
    }
    console.log("popliteal posterior envelope (L default-visible):\n" + rows.join("\n"));
  });
});
