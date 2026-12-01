/**
 * Spine chain (spine-chain.ts / spine-seat.ts): T6 rotation and T7–L5
 * rigidly seated on a smooth curve from the seated T6 to the sacrum
 * (int-legs eadde45 pelvis map). Measured independently on the seated
 * meshes: disc gaps vs cited heights, L5–S1, lordosis L1–S1, spinous
 * tips under the skin, ribs and muscles following.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseMakeHumanSkin } from "./mh-skin.ts";
import { parseBodyPartsSkeleton, type SkeletonData } from "./bp3d-bones.ts";
import { decodeBodyPartsMuscles } from "./bp3d-muscles.ts";
import {
  INT_LEGS_PELVIS_AP_SCALE,
  INT_LEGS_PELVIS_LIFT_M,
  SPINE_CHAIN_LORDOSIS_RANGE_DEG,
  SPINE_CHAIN_NAMES,
  SPINE_CHAIN_PACKED_S1_Y_M,
  SPINE_CHAIN_TIP_DEPTH_M,
  SPINE_CHAIN_TIP_MIN_M,
  SPINE_DISC_M,
  SPINE_DISC_SD_M,
  bodyFrame,
  intLegsPelvisMap,
  midSlice,
  pelvisApCentre,
  s1Endplate,
  type V2,
} from "./spine-chain.ts";
import { applySpineSeatToMuscles, applySpineSeatToSkeleton, computeSpineSeat, skinFrontBehind, skinRayIndex, spineSeatYZ } from "./spine-seat.ts";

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
const ix = skinRayIndex(skin, 0.1, 0.8, 1.3);
const names = [...SPINE_CHAIN_NAMES];
const mm = (m: number) => (m * 1000).toFixed(1);
const deg = (r: number) => (r * 180) / Math.PI;

/** int-legs eadde45 pelvis seat applied to the hip bones + sacrum. */
function seatPelvis(sk: SkeletonData): SkeletonData {
  const c = pelvisApCentre(sk);
  const pos = sk.positions.slice();
  for (const b of sk.catalog.filter((q) => /^(left hip bone|right hip bone|sacrum)$/.test(q.english))) {
    for (let i = 0; i < b.verts; i++) {
      const k = (b.v0 + i) * 3;
      pos[k + 1] += INT_LEGS_PELVIS_LIFT_M;
      pos[k + 2] = c + (pos[k + 2] - c) * INT_LEGS_PELVIS_AP_SCALE;
    }
  }
  return { ...sk, positions: pos };
}
const mappedSacrum = seatPelvis(bones);
const s1 = s1Endplate(midSlice(mappedSacrum, "sacrum"));

/** Central gap along n between the lower face of U and the upper face of D (midline slice, ±6 mm AP core). */
function coreGap(U: V2[], D: V2[], mid: V2, n: V2, half = 0.006): number {
  const ap: V2 = [-n[1], n[0]];
  const core = (S: V2[]) => S.filter((p) => Math.abs((p[0] - mid[0]) * ap[0] + (p[1] - mid[1]) * ap[1]) < half);
  const along = (p: V2) => (p[0] - mid[0]) * n[0] + (p[1] - mid[1]) * n[1];
  const u = core(U), d = core(D);
  assert.ok(u.length > 3 && d.length > 3, "core slices");
  return Math.min(...u.map(along)) - Math.max(...d.map(along));
}

describe("spine chain T6–L5 onto the sacrum", () => {
  it("solved and joined to the seated T6 (≤ 1 mm)", () => {
    assert.ok(seat.chain, "chain solved");
    assert.ok(seat.chain!.pelvisMapped, "packed sacrum → int-legs pelvis map applied");
    assert.ok(Math.hypot(...seat.chain!.joinResidual) <= 0.001, `join ${seat.chain!.joinResidual.map(mm)}`);
  });
  it("adjacent bodies do not overlap; gaps ≈ cited mid-disc heights (Kunkel 2011, Al-Hadidi 2001) within 2 SD + 0.5 mm", () => {
    const F = names.map((n) => bodyFrame(seated, n));
    for (let k = 0; k + 1 < names.length; k++) {
      const a = (F[k].axis + F[k + 1].axis) / 2;
      const n: V2 = [Math.cos(a), Math.sin(a)];
      const mid: V2 = [(F[k].centre[0] + F[k + 1].centre[0]) / 2, (F[k].centre[1] + F[k + 1].centre[1]) / 2];
      const g = coreGap(midSlice(seated, names[k]), midSlice(seated, names[k + 1]), mid, n);
      assert.ok(g > 0.002, `${names[k]}/${names[k + 1]} overlap or touching: ${mm(g)} mm`);
      assert.ok(Math.abs(g - SPINE_DISC_M[k]) <= 2 * SPINE_DISC_SD_M[k] + 0.0005, `${names[k]} disc ${mm(g)} vs cited ${mm(SPINE_DISC_M[k])} ± ${mm(SPINE_DISC_SD_M[k])}`);
    }
  });
  it("L5–S1 gap > 0 and ≤ the cited L5/S1 disc (12.0 mm) from the int-legs-seated sacrum", () => {
    const n: V2 = [Math.cos(s1.axis), Math.sin(s1.axis)];
    const ap: V2 = [-n[1], n[0]];
    const L5 = midSlice(seated, "fifth lumbar vertebra").filter((p) => Math.abs((p[0] - s1.centre[0]) * ap[0] + (p[1] - s1.centre[1]) * ap[1]) < 0.008);
    assert.ok(L5.length > 5);
    const g = Math.min(...L5.map((p) => (p[0] - s1.centre[0]) * n[0] + (p[1] - s1.centre[1]) * n[1]));
    assert.ok(g > 0.004 && g <= SPINE_DISC_M[11] + 0.0005, `L5–S1 ${mm(g)} mm`);
    // Packed it was far: L5 body ~80 mm anterior / ~50 mm above S1.
    const before = bodyFrame(bones, "fifth lumbar vertebra").centre;
    assert.ok(Math.hypot(before[0] - s1.centre[0], before[1] - s1.centre[1]) > 0.06, "packed L5 was far from S1");
  });
  it("lordosis L1–S1 within the cited female standing range 40–60° (Youdas 2006, Babol, Bailey 2016)", () => {
    const L1 = bodyFrame(seated, "first lumbar vertebra").axis;
    const ll = deg(s1.axis - L1);
    assert.ok(ll >= SPINE_CHAIN_LORDOSIS_RANGE_DEG[0] && ll <= SPINE_CHAIN_LORDOSIS_RANGE_DEG[1], `LL ${ll.toFixed(1)}°`);
    assert.ok(Math.abs(ll - seat.chain!.lordosisDeg) < 3, `measured ${ll.toFixed(1)} vs solver ${seat.chain!.lordosisDeg.toFixed(1)}`);
  });
  it("smooth curve: thoracic kyphosis turns into lumbar lordosis, ≤ 15° between neighbours", () => {
    const ax = names.map((n) => deg(bodyFrame(seated, n).axis));
    for (let k = 1; k < ax.length; k++) assert.ok(Math.abs(ax[k] - ax[k - 1]) <= 15, `${names[k]} ${ax[k - 1].toFixed(1)} → ${ax[k].toFixed(1)}`);
    // Kyphotic (axis tilting forward going down) to T12, lordotic from L2.
    for (let k = 1; k <= 6; k++) assert.ok(ax[k] <= ax[k - 1] + 1, `kyphosis at ${names[k]}`);
    for (let k = 9; k < ax.length; k++) assert.ok(ax[k] >= ax[k - 1] - 1, `lordosis at ${names[k]}`);
  });
  it("no vertebra vertex outside the back skin; spinous tips at the cited depths (Little 2019, Kaydu 2021)", () => {
    for (let k = 1; k < names.length; k++) {
      const b = seated.catalog.find((c) => c.english === names[k])!;
      let tip = Infinity;
      for (let i = 0; i < b.verts; i++) {
        const o = (b.v0 + i) * 3;
        const h = skinFrontBehind(ix, seated.positions[o], seated.positions[o + 1]);
        if (h.back === null) continue;
        const d = seated.positions[o + 2] - h.back;
        assert.ok(d > 0, `${names[k]} vertex ${mm(-d)} mm outside the skin`);
        if (Math.abs(seated.positions[o]) < 0.008) tip = Math.min(tip, d);
      }
      assert.ok(tip >= SPINE_CHAIN_TIP_MIN_M, `${names[k]} tip ${mm(tip)} mm`);
      const cited = SPINE_CHAIN_TIP_DEPTH_M[k - 1];
      if (k <= 4) assert.ok(Math.abs(tip - cited) <= 0.004, `${names[k]} tip ${mm(tip)} vs 9.5 ± 4 mm`);
      else if (k <= 6) assert.ok(tip <= 0.0139 + 0.009, `${names[k]} tip ${mm(tip)} mm`);
      else assert.ok(Math.abs(tip - cited) <= (k === 11 ? 0.015 : 0.009), `${names[k]} tip ${mm(tip)} vs ${mm(cited)} mm (Kaydu SD 9–15)`);
    }
  });
  it("ribs 6–12 stay on their vertebrae", () => {
    const ord = ["sixth", "seventh", "eighth", "ninth", "tenth", "eleventh", "twelfth"];
    const near = (sk: SkeletonData, rib: string, vert: string) => {
      const r = sk.catalog.find((c) => c.english === rib)!, v = sk.catalog.find((c) => c.english === vert)!;
      let best = Infinity;
      for (let i = 0; i < r.verts; i += 2) for (let j = 0; j < v.verts; j += 2) {
        const a = (r.v0 + i) * 3, b = (v.v0 + j) * 3;
        best = Math.min(best, Math.hypot(sk.positions[a] - sk.positions[b], sk.positions[a + 1] - sk.positions[b + 1], sk.positions[a + 2] - sk.positions[b + 2]));
      }
      return best;
    };
    for (const o of ord) for (const side of ["left", "right"]) {
      const d = near(seated, `${side} ${o} rib`, `${o} thoracic vertebra`);
      assert.ok(d <= 0.003, `${side} ${o} rib ${mm(d)} mm from its vertebra`);
    }
  });
  it("an int-legs-seated pelvis is used as is (map not applied twice)", () => {
    assert.ok(Math.abs(s1Endplate(midSlice(bones, "sacrum")).centre[0] - SPINE_CHAIN_PACKED_S1_Y_M) < 0.0005, "packed S1 fingerprint");
    const pre = seatPelvis(bones);
    const seat2 = computeSpineSeat(skin, pre);
    assert.ok(seat2.chain && !seat2.chain.pelvisMapped, "pre-seated pelvis not re-mapped");
    assert.ok(Math.abs(seat2.chain!.s1[0] - seat.chain!.s1[0]) < 0.001 && Math.abs(seat2.chain!.s1[1] - seat.chain!.s1[1]) < 0.001, "same S1 either way");
    // int-legs map helper == the transform above
    const c = pelvisApCentre(bones);
    const p = intLegsPelvisMap(c)([0.9, 0.05]);
    assert.ok(Math.abs(p[0] - 0.91) < 1e-9 && Math.abs(p[1] - (c + (0.05 - c) * 0.94)) < 1e-9);
  });
});

describe("spine chain field (muscles, ribs)", () => {
  it("(y, z) field has no folds inside the skin from the sacrum to T6", () => {
    let worst = Infinity, where = "";
    for (const x of [0.0013, 0.02, 0.05, 0.08, 0.12]) for (let y = 0.87; y <= 1.27; y += 0.004) {
      const h0 = skinFrontBehind(ix, x, y), h1 = skinFrontBehind(ix, x, y + 0.002);
      if (h0.back === null || h1.back === null || h0.front === null || h1.front === null) continue;
      for (let z = Math.max(h0.back, h1.back) + 0.001; z + 0.002 < Math.min(h0.front, h1.front) - 0.001; z += 0.004) {
        const a = spineSeatYZ(seat, x, y, z), bz = spineSeatYZ(seat, x, y, z + 0.002), by = spineSeatYZ(seat, x, y + 0.002, z);
        const J = ((bz[1] - a[1]) * (by[0] - a[0]) - (bz[0] - a[0]) * (by[1] - a[1])) / 4e-6;
        if (J < worst) { worst = J; where = `x ${x} y ${y.toFixed(3)} z ${z.toFixed(3)}`; }
      }
    }
    assert.ok(worst > 0.03, `min Jacobian ${worst.toFixed(3)} at ${where}`);
  });
  it("iliac crest attachments stay: gluteus medius / minimus, iliacus, piriformis move < 8 mm", async () => {
    const mu = await decodeBodyPartsMuscles(buf("muscles/muscles.bin"), json("muscles/muscles.meta.json"));
    const mu2 = applySpineSeatToMuscles(mu, seat);
    for (const c of mu.catalog.filter((q) => /^(gluteus_medius|gluteus_minimus|iliacus|piriformis)_[lr]$/.test(q.id))) {
      let worst = 0;
      for (let i = 0; i < c.verts; i++) {
        const k = (c.v0 + i) * 3;
        worst = Math.max(worst, Math.hypot(mu2.positions[k + 1] - mu.positions[k + 1], mu2.positions[k + 2] - mu.positions[k + 2]));
      }
      assert.ok(worst < 0.008, `${c.id} moved ${mm(worst)} mm`);
    }
  });
  it("erector spinae, multifidus, quadratus lumborum, psoas stay inside the skin and follow the column", async () => {
    const mu = await decodeBodyPartsMuscles(buf("muscles/muscles.bin"), json("muscles/muscles.meta.json"));
    const mu2 = applySpineSeatToMuscles(mu, seat);
    const VERTS = [...names.slice(1), "sacrum"];
    const grid = (s: SkeletonData) => {
      const g = new Map<string, number[]>();
      for (const n of VERTS) {
        const b = s.catalog.find((c) => c.english === n)!;
        for (let i = 0; i < b.verts; i += 2) {
          const k = (b.v0 + i) * 3;
          const key = [0, 1, 2].map((a) => Math.floor(s.positions[k + a] / 0.01)).join(",");
          if (!g.has(key)) g.set(key, []);
          g.get(key)!.push(s.positions[k], s.positions[k + 1], s.positions[k + 2]);
        }
      }
      return g;
    };
    const near = (g: Map<string, number[]>, p: number[]) => {
      let best = Infinity;
      const c = p.map((v) => Math.floor(v / 0.01));
      for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) for (let d = -2; d <= 2; d++) {
        const L = g.get([c[0] + a, c[1] + b, c[2] + d].join(","));
        if (!L) continue;
        for (let i = 0; i < L.length; i += 3) best = Math.min(best, Math.hypot(L[i] - p[0], L[i + 1] - p[1], L[i + 2] - p[2]));
      }
      return best;
    };
    const g1 = grid(seatPelvis(bones)), g2 = grid(seatPelvis(seated));
    for (const id of ["longissimus_thoracis_l", "iliocostalis_lumborum_r", "spinalis_thoracis_l", "multifidus_r", "quadratus_lumborum_l", "psoas_major_r"]) {
      const c = mu.catalog.find((q) => q.id === id)!;
      let n = 0, n1 = 0, n2 = 0;
      for (let i = 0; i < c.verts; i += 3) {
        const k = (c.v0 + i) * 3;
        const p = [mu2.positions[k], mu2.positions[k + 1], mu2.positions[k + 2]];
        if (p[1] < 0.85 || p[1] > 1.28) continue;
        const h = skinFrontBehind(ix, p[0], p[1]);
        if (h.back !== null && Math.abs(p[0]) <= 0.06) assert.ok(p[2] >= h.back, `${id} outside the back skin at y ${p[1].toFixed(3)}`);
        n++;
        if (near(g1, [mu.positions[k], mu.positions[k + 1], mu.positions[k + 2]]) < 0.02) n1++;
        if (near(g2, p) < 0.02) n2++;
      }
      assert.ok(n2 >= n1 - 0.02 * n, `${id} within 20 mm of the column ${n1}/${n} → ${n2}/${n}`);
    }
  });
});
