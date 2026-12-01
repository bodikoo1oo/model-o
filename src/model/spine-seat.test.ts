/**
 * Spine seat (spine-seat.ts): C5–T6 posterior display seat inside the
 * MakeHuman skin, larynx kept behind the throat skin, trachea pitched
 * into the neck. Replaces the head-neck-display todo "C5–T2 vertebral
 * bodies and the larynx sit behind the MakeHuman throat skin".
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseMakeHumanSkin } from "./mh-skin.ts";
import { parseBodyPartsSkeleton } from "./bp3d-bones.ts";
import { parseBp3dCartilage } from "./bp3d-cartilage.ts";
import { followLaryngealCartilage, type HeadFollow } from "./head-follow.ts";
import { parseNeckAirway, type NeckAirwayFile } from "./neck-airway.ts";
import {
  SPINE_SEAT_POSTERIOR_M,
  applySpineSeatToSkeleton,
  capLarynxInsideSkin,
  computeSpineSeat,
  lateralWeight,
  seatTracheaOnSpine,
  skinFrontBehind,
  skinRayIndex,
  spineDzAt,
  spineSeatZ,
  throatProtrusion,
  LARYNX_IDS,
} from "./spine-seat.ts";

const here = dirname(fileURLToPath(import.meta.url));
const pub = (rel: string) => join(here, "../../public", rel);
const buf = (rel: string) => {
  const b = readFileSync(pub(rel));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
};
const json = (rel: string) => JSON.parse(readFileSync(pub(rel), "utf8"));
const skin = parseMakeHumanSkin(buf("skin/female-ansur.bin"));
const bones = parseBodyPartsSkeleton(buf("bones/skeleton.bin"), json("bones/skeleton.meta.json"));
const seat = computeSpineSeat(skin, bones);
const seated = applySpineSeatToSkeleton(bones, seat);
const follow = json("bones/head-follow.json") as HeadFollow;
const cartilage = parseBp3dCartilage(buf("cartilage/laryngeal.bin"), json("cartilage/laryngeal.meta.json"));
const ix = skinRayIndex(skin, 0.05, 1.0, 1.56);
const st = (name: string) => seat.stations.find((s) => s.name === name)!;

function midlineFront(sk: typeof bones, name: string): { y: number; z: number } {
  const b = sk.catalog.find((c) => c.english === name)!;
  let z = -Infinity, y = 0;
  for (let i = 0; i < b.verts; i++) {
    const s = (b.v0 + i) * 3;
    if (Math.abs(sk.positions[s]) > 0.012) continue;
    if (sk.positions[s + 2] > z) { z = sk.positions[s + 2]; y = sk.positions[s + 1]; }
  }
  return { y, z };
}

describe("spine seat stations", () => {
  it("C5–T6 move 25–45 mm posterior; atlas/axis carry only the C2–C3 fade; T7–L5 on the chain (spine-chain.test.ts)", () => {
    for (const n of ["fifth cervical vertebra", "sixth cervical vertebra", "seventh cervical vertebra", "first thoracic vertebra",
      "second thoracic vertebra", "third thoracic vertebra", "fourth thoracic vertebra", "fifth thoracic vertebra", "sixth thoracic vertebra"]) {
      const dz = st(n).dz;
      assert.ok(dz <= -0.025 && dz >= -0.045, `${n} dz ${(dz * 1000).toFixed(1)} mm`);
    }
    // C1/C2 ride with the skull but take 1/3 and 2/3 of the C2–C3 posterior
    // body-line step (fadeCraniocervicalStep), never more than 3 mm.
    const a1 = st("atlas").dz, a2 = st("axis").dz;
    assert.ok(a1 <= 0 && a1 >= -0.003 && a2 <= a1 && a2 >= -0.003, `atlas ${(a1 * 1000).toFixed(2)} axis ${(a2 * 1000).toFixed(2)} mm`);
    assert.ok(Math.abs(a2 - 2 * a1) < 1e-9, "fade spread in thirds");
    assert.equal(st("sacral base").dz, 0, "field fades to zero on the sacrum");
    // Tapers are monotone toward both ends.
    const up = ["axis", "third cervical vertebra", "fourth cervical vertebra", "fifth cervical vertebra"].map((n) => st(n).dz);
    for (let i = 1; i < up.length; i++) assert.ok(up[i] <= up[i - 1] + 1e-9, "skull taper monotone");
    // Below T6 the chain carries the column further back toward the sacrum.
    const down = ["sixth thoracic vertebra", "eighth thoracic vertebra", "tenth thoracic vertebra", "twelfth thoracic vertebra", "third lumbar vertebra", "fifth lumbar vertebra"].map((n) => st(n).dz);
    for (let i = 1; i < down.length; i++) assert.ok(down[i] <= down[i - 1] + 0.002, "chain dz deepens toward L5");
  });
  it("posterior soft tissue over the C6–T5 spinous tips ≈ cited 9.5 mm (Little et al. 2019), never less than 7 mm", () => {
    for (const n of ["sixth cervical vertebra", "seventh cervical vertebra", "first thoracic vertebra", "second thoracic vertebra", "fourth thoracic vertebra", "fifth thoracic vertebra"]) {
      const s = st(n);
      const before = s.spin - s.skinBack;
      const after = s.spin + s.dz - s.skinBack;
      assert.ok(before > 0.03, `${n} started deep (${(before * 1000).toFixed(0)} mm)`);
      assert.ok(after >= 0.007 && after <= SPINE_SEAT_POSTERIOR_M + 0.004, `${n} spinous tip ${(after * 1000).toFixed(1)} mm under the skin`);
    }
  });
});

describe("throat surface vs displayed cervical column (was the todo)", () => {
  it("C5–T2 vertebral body fronts sit ≥ 15 mm behind the throat skin", () => {
    for (const n of ["fifth cervical vertebra", "sixth cervical vertebra", "seventh cervical vertebra", "first thoracic vertebra", "second thoracic vertebra"]) {
      const before = midlineFront(bones, n);
      const after = midlineFront(seated, n);
      const skinZ = skinFrontBehind(ix, 0.0013, after.y).front!;
      assert.ok(after.z < skinZ - 0.015, `${n} body front ${after.z.toFixed(3)} vs throat skin ${skinZ.toFixed(3)} (before ${before.z.toFixed(3)})`);
    }
  });
  it("larynx sits inside the throat skin within the 1 mm thyroid-prominence residual and in front of C4–C6", () => {
    const followed = followLaryngealCartilage(cartilage, seated, follow, skin);
    const before = throatProtrusion(ix, followed.positions, followed.catalog.filter((c) => LARYNX_IDS.includes(c.id)), 2);
    const cap = capLarynxInsideSkin(followed, skin, seat);
    assert.ok(before > 0.01, `seated larynx started ${(before * 1000).toFixed(1)} mm out of the skin`);
    // Residual: male-sized BP3D thyroid cartilage in the thin MH female neck;
    // the floor (0.5 mm in front of the seated bodies) wins over the skin.
    assert.ok(cap.protrusion <= 0.001, `larynx protrusion ${(cap.protrusion * 1000).toFixed(1)} mm`);
    for (const o of cap.data.catalog.filter((c) => LARYNX_IDS.includes(c.id))) {
      for (let i = 0; i < o.verts; i += 3) {
        const s = (o.v0 + i) * 3;
        if (Math.abs(cap.data.positions[s]) > 0.012) continue;
        const y = cap.data.positions[s + 1];
        const f = Math.round((y - seat.y0) / seat.step);
        if (f <= 0 || f >= seat.front.length - 1) continue;
        assert.ok(cap.data.positions[s + 2] >= seat.front[f] + spineDzAt(seat, y) - 0.0015, `${o.id} behind the body front at y ${y.toFixed(3)}`);
      }
    }
  });
  it("trachea pitched on the cricoid stays inside the throat skin and in front of the bodies", () => {
    const followed = followLaryngealCartilage(cartilage, seated, follow, skin);
    const cap = capLarynxInsideSkin(followed, skin, seat);
    const airway = parseNeckAirway(json("organs/neck-airway.json") as NeckAirwayFile);
    const t = seatTracheaOnSpine(airway, cap.data, skin, seat);
    assert.ok(t.worstFrontM <= 0, `trachea front ${(t.worstFrontM * 1000).toFixed(1)} mm vs skin`);
    assert.ok(t.worstBackGapM >= 0.0005, `trachea back gap ${(t.worstBackGapM * 1000).toFixed(1)} mm`);
    assert.ok(t.pitchDeg >= 0 && t.pitchDeg <= 20, `pitch ${t.pitchDeg}°`);
  });
});

describe("spine seat field", () => {
  it("is monotone in z (no folds), identity outside the skin and away from the column", () => {
    for (let y = 1.12; y <= 1.47; y += 0.01) {
      for (const x of [0, 0.03, 0.08, 0.12, 0.2]) {
        let prev = -Infinity;
        for (let z = -0.12; z <= 0.2; z += 0.002) {
          const z2 = spineSeatZ(seat, x, y, z);
          assert.ok(z2 >= prev - 1e-7, `fold at x ${x} y ${y.toFixed(2)} z ${z.toFixed(3)}`);
          prev = z2;
        }
        assert.equal(spineSeatZ(seat, x, y, 0.25), 0.25);
        assert.equal(spineSeatZ(seat, x, y, -0.2), -0.2);
      }
    }
    assert.equal(lateralWeight(0.2), 0);
    assert.equal(lateralWeight(0.02), 1);
    assert.equal(spineSeatZ(seat, 0, 1.6, 0.05), 0.05); // skull
    assert.equal(spineSeatZ(seat, 0, 0.85, 0.05), 0.05); // pelvis below the sacral base
  });
  it("ribs stay on their vertebrae and the sternum barely moves", () => {
    const near = (sk: typeof bones, rib: string, vert: string) => {
      const r = sk.catalog.find((c) => c.english === rib)!;
      const v = sk.catalog.find((c) => c.english === vert)!;
      let best = Infinity;
      for (let i = 0; i < r.verts; i += 2) {
        const a = (r.v0 + i) * 3;
        for (let j = 0; j < v.verts; j += 2) {
          const b = (v.v0 + j) * 3;
          best = Math.min(best, Math.hypot(sk.positions[a] - sk.positions[b], sk.positions[a + 1] - sk.positions[b + 1], sk.positions[a + 2] - sk.positions[b + 2]));
        }
      }
      return best;
    };
    for (const [rib, vert] of [["left first rib", "first thoracic vertebra"], ["right third rib", "third thoracic vertebra"], ["left fifth rib", "fifth thoracic vertebra"],
      ["right eighth rib", "eighth thoracic vertebra"], ["left eleventh rib", "eleventh thoracic vertebra"]]) {
      const before = near(bones, rib, vert), after = near(seated, rib, vert);
      assert.ok(after <= before + 0.004, `${rib}–${vert} ${(before * 1000).toFixed(1)} → ${(after * 1000).toFixed(1)} mm`);
    }
    for (const n of ["body of sternum", "manubrium"]) {
      const b = bones.catalog.find((c) => c.english === n)!;
      const dz = seated.positions[b.v0 * 3 + 2] - bones.positions[b.v0 * 3 + 2];
      assert.ok(Math.abs(dz) < 0.012, `${n} moved ${(dz * 1000).toFixed(1)} mm`);
    }
    const skull = bones.catalog.find((c) => c.joint === "head")!;
    assert.equal(seated.positions[skull.v0 * 3 + 2], bones.positions[skull.v0 * 3 + 2]);
  });
});
