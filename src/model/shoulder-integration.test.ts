/**
 * Shoulder girdle on the integrated display chain (the same steps and order
 * as MannequinView): scapula seated on the ribs (Dietrich 2017 band), AC
 * joint closed, glenoid kept on the humeral head, and the pec / deltoid /
 * girdle sheets free of torn or stretched triangles after the envelope.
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
import { computeArmChainSeat, applyArmChainSeatToSkeleton, applyArmChainSeatToMuscles, applyArmSleeveToMuscles, reattachHumeralInsertions, type ArmChainSeat } from "./arm-chain-seat.ts";
import { computeFingerSeat, applyFingerSeatToSkeleton, applyFingerSeatToMuscles } from "./finger-seat.ts";
import { computeSpineSeat, applySpineSeatToSkeleton, applySpineSeatToMuscles, capLarynxInsideSkin } from "./spine-seat.ts";
import { loadHeadFollow, followHeadMuscles, followLaryngealCartilage, wrapLarynxWithInfrahyoids } from "./head-follow.ts";
import { loadBp3dCartilage } from "./bp3d-cartilage.ts";
import { loadBodyPartsMuscles, type MusclesData } from "./bp3d-muscles.ts";
import { seatMusclesInsideEnvelope } from "./muscle-envelope.ts";
import { applyShoulderCapToMuscles, seatedHead } from "./shoulder-cap.ts";
import { smoothGirdleEnvelope } from "./girdle-envelope-smooth.ts";
import { seatSerratusOnRibs, ribPoints } from "./serratus-rib-seat.ts";
import { smoothLumbarSheet } from "./lumbar-sheet-smooth.ts";
import { makeMeshSdf } from "./mesh-sdf.ts";
import { makePointGrid } from "./point-grid.ts";
import { applyDisplayVerticalRemap } from "./vertical-remap.ts";
import {
  computeScapulaSeat, applyScapulaSeatToSkeleton, applyScapulaSeatToMuscles, followWeight, type ScapulaSeat,
  SCAP_RIB_GAP_MIN_M, SCAP_RIB_GAP_MAX_M, SCAP_GLENOID_SHIFT_MAX_M, CLAVICLE_MAX_LEN_M, DIETRICH_SCAP_RIB_MM,
} from "./scapula-seat.ts";

const PUB = join(dirname(fileURLToPath(import.meta.url)), "../../public");
const realFetch = globalThis.fetch;

type Chain = {
  skin: MakeHumanSkinData; arm: ArmChainSeat; seat: ScapulaSeat;
  bonesBefore: SkeletonData; bones: SkeletonData;
  raw: MusclesData; fingered: MusclesData; seated: MusclesData;
  pre: MusclesData; girdled: MusclesData;
};
let C: Chain;

before(async () => {
  globalThis.fetch = (async (u: string | URL) => {
    const b = readFileSync(PUB + String(u).split("?")[0]);
    return { ok: true, status: 200, arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), json: async () => JSON.parse(b.toString("utf8")), text: async () => b.toString("utf8") };
  }) as unknown as typeof fetch;
  try {
    const fat = await loadHraFat();
    const skin = softenPelvicNormals(fairHipStep(wrapSkinOverOfficialBreast(await loadMakeHumanSkin(), fat).skin).skin);
    const side = await loadLegSidecars();
    const legSeated = seatLegSkeleton(skin, await loadBodyPartsSkeleton(), side.fibula, side.reseat, side.chain, side.hip);
    const withHands = withOfficialHandBones(legSeated.skeleton, await loadOfficialHandBones());
    const arm = computeArmChainSeat(skin, withHands);
    const chained = applyArmChainSeatToSkeleton(withHands, arm);
    const fingerSeat = computeFingerSeat(skin, chained, arm);
    const fingeredBones = applyFingerSeatToSkeleton(chained, fingerSeat);
    const spineSeat = computeSpineSeat(skin, fingeredBones);
    const bonesBefore = applySpineSeatToSkeleton(fingeredBones, spineSeat);
    const seat = computeScapulaSeat(skin, bonesBefore, arm);
    const bones = applyScapulaSeatToSkeleton(bonesBefore, seat);
    const headFollow = await loadHeadFollow();
    const raw = await loadBodyPartsMuscles();
    const pre = followHeadMuscles(reseatLegMuscles(raw, legSeated.legs), headFollow);
    const followed = applySpineSeatToMuscles(pre, spineSeat);
    const earlyCart = await loadBp3dCartilage();
    const cart = capLarynxInsideSkin(followLaryngealCartilage(earlyCart, bones, headFollow, skin), skin, spineSeat).data;
    const wrapped = wrapLarynxWithInfrahyoids(followed, cart, raw, earlyCart, skin);
    const sleeved = applyArmSleeveToMuscles(applyShoulderCapToMuscles(applyArmChainSeatToMuscles(wrapped, arm), skin, arm), skin, arm);
    const fingered = applyFingerSeatToMuscles(sleeved, fingerSeat, arm);
    const handSeated = applyScapulaSeatToMuscles(fingered, seat);
    const enveloped = seatMusclesInsideEnvelope(handSeated, skin, fat).muscles;
    finishLegMuscles(handSeated, enveloped, skin, legSeated.legs);
    const girdled = smoothGirdleEnvelope(handSeated, reattachHumeralInsertions(enveloped, wrapped, arm));
    const sacralBase = spineSeat.chain ? spineSeat.stations.find((s) => s.name === "sacral base")?.y ?? NaN : NaN;
    const seated = smoothLumbarSheet(pre, seatSerratusOnRibs(girdled, bones), sacralBase, skin);
    C = { skin, arm, seat, bonesBefore, bones, raw, fingered, seated, pre, girdled };
    applyDisplayVerticalRemap({
      skin: C.skin,
      skeleton: { positions: C.bones.positions, catalog: C.bones.catalog, ymin: C.bones.ymin, ymax: C.bones.ymax, kind: "skeleton" },
      meshes: [
        { positions: C.bonesBefore.positions, catalog: C.bonesBefore.catalog, ymin: C.bonesBefore.ymin, ymax: C.bonesBefore.ymax, kind: "skeleton" },
        { positions: C.raw.positions, catalog: C.raw.catalog, ymin: C.raw.ymin, ymax: C.raw.ymax, kind: "muscles", indices: C.raw.indices },
        { positions: C.fingered.positions, catalog: C.fingered.catalog, ymin: C.fingered.ymin, ymax: C.fingered.ymax, kind: "muscles", indices: C.fingered.indices },
        { positions: C.seated.positions, catalog: C.seated.catalog, ymin: C.seated.ymin, ymax: C.seated.ymax, kind: "muscles", indices: C.seated.indices, keepInside: true },
        { positions: C.pre.positions, catalog: C.pre.catalog, ymin: C.pre.ymin, ymax: C.pre.ymax, kind: "muscles", indices: C.pre.indices },
        { positions: C.girdled.positions, catalog: C.girdled.catalog, ymin: C.girdled.ymin, ymax: C.girdled.ymax, kind: "muscles", indices: C.girdled.indices, keepInside: true },
      ],
    });
  } finally {
    globalThis.fetch = realFetch;
  }
});

const bonePts = (S: SkeletonData, name: string) => {
  const b = S.catalog.find((x) => x.english === name)!;
  const o: number[][] = [];
  for (let i = 0; i < b.verts; i++) o.push([0, 1, 2].map((k) => S.positions[(b.v0 + i) * 3 + k]!));
  return o;
};
/** Inside the closed skin by ray parity along ±z (both rays must agree to call it outside). */
function insideByParity(skin: MakeHumanSkinData, x: number, y: number, z: number) {
  const T = skin.indices, X = skin.positions;
  let a = 0, b = 0;
  for (let t = 0; t < T.length; t += 3) {
    const i = T[t]! * 3, j = T[t + 1]! * 3, k = T[t + 2]! * 3;
    const d = (X[j + 1]! - X[k + 1]!) * (X[i]! - X[k]!) + (X[k]! - X[j]!) * (X[i + 1]! - X[k + 1]!);
    if (Math.abs(d) < 1e-14) continue;
    const l0 = ((X[j + 1]! - X[k + 1]!) * (x - X[k]!) + (X[k]! - X[j]!) * (y - X[k + 1]!)) / d;
    const l1 = ((X[k + 1]! - X[i + 1]!) * (x - X[k]!) + (X[i]! - X[k]!) * (y - X[k + 1]!)) / d;
    const l2 = 1 - l0 - l1;
    if (l0 < 0 || l1 < 0 || l2 < 0) continue;
    if (l0 * X[i + 2]! + l1 * X[j + 2]! + l2 * X[k + 2]! > z) a++; else b++;
  }
  return a % 2 === 1 || b % 2 === 1;
}
function stretch(raw: MusclesData, A: ArrayLike<number>, B: ArrayLike<number>, id: string) {
  const e = raw.catalog.find((m) => m.id === id)!;
  const st: number[] = [];
  for (let t = e.i0; t < e.i0 + e.indices; t += 3) for (const [p, q] of [[0, 1], [1, 2], [2, 0]] as const) {
    const a = (e.v0 + raw.indices[t + p]!) * 3, b = (e.v0 + raw.indices[t + q]!) * 3;
    const l0 = Math.hypot(A[a]! - A[b]!, A[a + 1]! - A[b + 1]!, A[a + 2]! - A[b + 2]!);
    if (l0 < 1e-5) continue;
    st.push(Math.hypot(B[a]! - B[b]!, B[a + 1]! - B[b + 1]!, B[a + 2]! - B[b + 2]!) / l0);
  }
  st.sort((x, y) => x - y);
  return st[Math.floor(0.999 * (st.length - 1))]!;
}

function edgeRatios(A: MusclesData, B: MusclesData, e: MusclesData["catalog"][number]) {
  const r: number[] = [];
  for (let t = e.i0; t < e.i0 + e.indices; t += 3) for (const [p, q] of [[0, 1], [1, 2], [2, 0]] as const) {
    const a = (e.v0 + C.raw.indices[t + p]!) * 3, b = (e.v0 + C.raw.indices[t + q]!) * 3;
    const L = (X: ArrayLike<number>) => Math.hypot(X[a]! - X[b]!, X[a + 1]! - X[b + 1]!, X[a + 2]! - X[b + 2]!);
    const l0 = L(A.positions);
    if (l0 > 1e-4) r.push(L(B.positions) / l0);
  }
  return r.sort((x, y) => x - y);
}

describe("shoulder girdle on the integrated chain", () => {
  it("scapula sits 10–15 mm off the ribs (Dietrich 2017 controls 14.0 / 12.8 mm)", () => {
    assert.deepEqual([...DIETRICH_SCAP_RIB_MM], [14.0, 12.8]);
    for (const side of ["left", "right"] as const) {
      const ribs = makePointGrid(["first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth"].flatMap((r) => bonePts(C.bones, `${side} ${r} rib`)).flat());
      let gap = Infinity;
      for (const p of bonePts(C.bones, `${side} scapula`)) gap = Math.min(gap, ribs.nearest(p[0]!, p[1]!, p[2]!, 0.06));
      assert.ok(gap >= SCAP_RIB_GAP_MIN_M - 0.0002 && gap <= SCAP_RIB_GAP_MAX_M, `${side} scapula–rib gap ${(gap * 1e3).toFixed(1)} mm`);
    }
  });
  it("the scapula stays under the back skin (blade inside; acromion/spine ≤ 4 mm)", () => {
    const sdf = makeMeshSdf(C.skin.positions, C.skin.indices, C.skin.normals, 0.01);
    for (const side of ["left", "right"] as const) {
      const G = C.seat[side].G;
      let worst = 0, n = 0, blade = 0;
      for (const p of bonePts(C.bones, `${side} scapula`)) {
        const d = sdf(p[0]!, p[1]!, p[2]!).d;
        if (!(d > 0) || insideByParity(C.skin, p[0]!, p[1]!, p[2]!)) continue;
        n++; worst = Math.max(worst, d);
        if (p[1]! < G[1] - 0.03) blade++;
      }
      assert.equal(blade, 0, `${side} blade below the spine outside the skin`);
      assert.ok(worst <= 0.004 && n <= 20, `${side} scapula outside skin: ${n} verts, max ${(worst * 1e3).toFixed(1)} mm`);
    }
  });
  it("keeps the glenoid on the humeral head and closes the AC joint", () => {
    for (const side of ["left", "right"] as const) {
      const s = C.seat[side];
      assert.ok(Math.hypot(...s.t) <= SCAP_GLENOID_SHIFT_MAX_M + 1e-9);
      const hs = seatedHead(side === "left" ? C.arm.left : C.arm.right);
      const dist = (S: SkeletonData) => { const g = bonePts(S, `${side} scapula`).filter((p) => Math.hypot(p[0]! - hs.c[0]!, p[1]! - hs.c[1]!, p[2]! - hs.c[2]!) < hs.rh + 0.008); return g.length; };
      assert.ok(dist(C.bones) >= dist(C.bonesBefore) * 0.5, `${side} glenoid lost contact with the humeral head`);
      assert.ok(s.acBefore > 0.04 && s.acAfter <= 0.004, `${side} AC ${(s.acBefore * 1e3).toFixed(1)} → ${(s.acAfter * 1e3).toFixed(1)} mm`);
      assert.ok(s.clavLen <= CLAVICLE_MAX_LEN_M + 1e-9 && s.s >= 1, `${side} clavicle ${(s.clavLen * 1e3).toFixed(1)} mm`);
    }
  });
  it("the clavicle stays under the skin", () => {
    const sdf = makeMeshSdf(C.skin.positions, C.skin.indices, C.skin.normals, 0.01);
    for (const side of ["left", "right"] as const) {
      let worst = 0;
      for (const p of bonePts(C.bones, `${side} clavicle`)) { const d = sdf(p[0]!, p[1]!, p[2]!).d; if (d > worst && !insideByParity(C.skin, p[0]!, p[1]!, p[2]!)) worst = d; }
      assert.ok(worst <= 0.0025, `${side} clavicle ${(worst * 1e3).toFixed(1)} mm outside the skin`);
    }
  });
  it("pec and deltoid have p99.9 edge stretch < 2.5× vs the TARO mesh", () => {
    for (const id of ["pectoralis_major", "deltoid"]) for (const s of ["l", "r"]) {
      const v = stretch(C.raw, C.raw.positions, C.seated.positions, `${id}_${s}`);
      assert.ok(v < 2.5, `${id}_${s} p99.9 stretch ${v.toFixed(2)}`);
    }
  });
  it("the girdle follow + envelope + re-attach add no stretched sheets (p99.9 < 2.5×)", () => {
    // Measured from the finger-seated muscles: the head/spine steps before
    // that are not part of this seat.
    for (const id of ["pectoralis_major", "deltoid", "pectoralis_minor", "serratus_anterior", "subclavius", "trapezius", "latissimus_dorsi"]) for (const s of ["l", "r"]) {
      // The latissimus lumbar smoothing undoes the spine seat's packing over
      // the crest, so it is measured from before the spine seat.
      const from = id === "latissimus_dorsi" ? C.pre : C.fingered;
      const v = stretch(C.raw, from.positions, C.seated.positions, `${id}_${s}`);
      assert.ok(v < 2.5, `${id}_${s} p99.9 stretch ${v.toFixed(2)}`);
    }
  });
  it("the deltoid front stays under the skin near the clavicle", () => {
    const sdf = makeMeshSdf(C.skin.positions, C.skin.indices, C.skin.normals, 0.01);
    for (const s of ["l", "r"]) {
      const e = C.raw.catalog.find((m) => m.id === `deltoid_${s}`)!;
      const X = C.seated.positions;
      let worst = 0;
      for (let i = 0; i < e.verts; i++) {
        const k = (e.v0 + i) * 3;
        if (X[k + 2]! < 0.01) continue; // anterior part only
        const d = sdf(X[k]!, X[k + 1]!, X[k + 2]!).d;
        if (d > worst && !insideByParity(C.skin, X[k]!, X[k + 1]!, X[k + 2]!)) worst = d;
      }
      assert.ok(worst <= 0.001, `deltoid_${s} front ${(worst * 1e3).toFixed(1)} mm outside`);
    }
  });
  it("only the deltoid and pec clavicular head follow, with a smooth taper", () => {
    assert.equal(followWeight(0, 0.12), 1);
    assert.equal(followWeight(0.2, 0.12), 0);
    const e = C.raw.catalog.find((m) => m.id === "serratus_anterior_l")!;
    const a = C.fingered.positions, b = applyScapulaSeatToMuscles(C.fingered, C.seat).positions;
    for (let i = e.v0 * 3; i < (e.v0 + e.verts) * 3; i++) assert.equal(a[i], b[i]);
  });

  it("serratus anterior lies on the seated ribs (deep face ≤ 5 mm, no spikes)", () => {
    for (const s of ["l", "r"] as const) {
      const g = makePointGrid(ribPoints(C.bones, s === "l" ? "left" : "right"));
      const e = C.seated.catalog.find((m) => m.id === `serratus_anterior_${s}`)!;
      const cell = new Map<string, number>();
      const all: number[] = [];
      for (let i = 0; i < e.verts; i++) {
        const k = (e.v0 + i) * 3;
        const p = [C.seated.positions[k]!, C.seated.positions[k + 1]!, C.seated.positions[k + 2]!];
        const d = g.nearest(p[0]!, p[1]!, p[2]!, 0.1);
        all.push(d);
        const ck = p.map((c) => Math.floor(c / 0.01)).join();
        cell.set(ck, Math.min(cell.get(ck) ?? Infinity, d));
      }
      const deep = [...cell.values()].sort((a, b) => a - b);
      all.sort((a, b) => a - b);
      const med = deep[deep.length >> 1]!, p80 = deep[Math.floor(deep.length * 0.8)]!;
      assert.ok(med <= 0.005 && p80 <= 0.005, `${s}: deep-face gap median ${(med * 1000).toFixed(1)} p80 ${(p80 * 1000).toFixed(1)} mm`);
      assert.ok(all[all.length >> 1]! < 0.008, `${s}: all-vertex median ${(all[all.length >> 1]! * 1000).toFixed(1)} mm (was ~17)`);
      const r = edgeRatios(C.girdled, C.seated, e);
      assert.ok(r[r.length - 1]! < 1.5 && r[0]! > 0.4, `${s}: edge ratio vs pre-seat ${r[0]!.toFixed(2)}–${r[r.length - 1]!.toFixed(2)}`);
    }
  });

  it("latissimus lumbar sheet: no packed band over the iliac crest (vertical edge ratio p01 ≥ 0.5)", () => {
    for (const id of ["latissimus_dorsi_l", "latissimus_dorsi_r"]) {
      const e = C.raw.catalog.find((m) => m.id === id)!;
      const rs: number[] = [];
      for (let t = e.i0; t < e.i0 + e.indices; t += 3) for (const [p, q] of [[0, 1], [1, 2], [2, 0]] as const) {
        const a = (e.v0 + C.raw.indices[t + p]!) * 3, b = (e.v0 + C.raw.indices[t + q]!) * 3;
        const ya = C.pre.positions[a + 1]!, yb = C.pre.positions[b + 1]!;
        if (Math.min(ya, yb) < 0.86 || Math.max(ya, yb) > 0.95) continue;
        const dy0 = Math.abs(ya - yb);
        if (dy0 < 0.004) continue;
        rs.push(Math.abs(C.seated.positions[a + 1]! - C.seated.positions[b + 1]!) / dy0);
      }
      rs.sort((x, y) => x - y);
      assert.ok(rs[Math.floor(rs.length * 0.01)]! >= 0.5, `${id}: p01 ${rs[Math.floor(rs.length * 0.01)]!.toFixed(2)} (column ramp gave 0.03)`);
    }
  });
});
