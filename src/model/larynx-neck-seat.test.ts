/**
 * Larynx and neck leftovers after the neck shell seat (ANSUR neck girth):
 *  1. intrinsic laryngeal muscles carried with the thyroid cartilage
 *     (official BP3D relation restored, larynx-intrinsic-seat.ts);
 *  2. platysma on its own subcutaneous seat 1.5 mm under the skin;
 *  3. infrahyoid straps keep their place on the larynx;
 *  4. the C2–C3 posterior body-line step is faded across C1–C3.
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
import { seatLegSkeleton, loadLegSidecars, reseatLegMuscles } from "./leg-seat-pipeline.ts";
import { computeArmChainSeat, applyArmChainSeatToSkeleton } from "./arm-chain-seat.ts";
import { computeFingerSeat, applyFingerSeatToSkeleton } from "./finger-seat.ts";
import {
  computeSpineSeat, applySpineSeatToSkeleton, applySpineSeatToMuscles, applySpineSeatToOrgans, capLarynxInsideSkin,
  bodyBackAtEnd, skinRayIndex, skinFrontBehind, type SpineSeat,
} from "./spine-seat.ts";
import { midSlice } from "./spine-chain.ts";
import { CERVICAL_FAIR_NAMES, CERVICAL_LAMINA_MRI_M } from "./cervical-fairing.ts";
import { loadHeadFollow, followHeadMuscles, followLaryngealCartilage, wrapLarynxWithInfrahyoids, followCervicalEsophagus, INTRINSIC_LARYNX_RE } from "./head-follow.ts";
import { loadBp3dViscera } from "./bp3d-viscera.ts";
import {
  seatPrevertebralNeck, seatCervicalEsophagus, larynxBackSampler, larynxColumnLimit, midlineFront, boneFrontSampler, bodySpans,
  prevertebralThickness, PHARYNX_RE, CONSTRICTOR_RE, LONGUS_RE, PHARYNX_MUCOSA_M,
} from "./pharynx-seat.ts";
import { PREVERTEBRAL_F_M } from "./cervical-fairing.ts";
import {
  hyoidSeat, seatHyoidOnLarynx, followHyoidMuscles, hyoidThyroidRelation, hyoidPts, thyroidPts, hyoidCephalometry,
  HYOID_MUSCLE_RE, HYOID_THYROID_US_M, HYOID_NOTCH_PARK_F_M, HYOID_HORN_GAP_F_M, HYOID_H_ME_F_M, HYOID_C3_H_F_M,
} from "./hyoid-seat.ts";
import { INTRINSIC_LARYNX_SEAT } from "./larynx-intrinsic-seat.ts";
import { loadBp3dCartilage } from "./bp3d-cartilage.ts";
import { loadBodyPartsMuscles, type MusclesData } from "./bp3d-muscles.ts";
import type { OrgansData } from "./hra-organs.ts";
import { PLATYSMA_DEPTH_M, skinDepthSampler } from "./neck-girth-field.ts";
import { computeScapulaSeat, applyScapulaSeatToSkeleton } from "./scapula-seat.ts";
import { seatSternocleidomastoid, scmAttachmentBones, scmEnds, closestBone, SCM_RE } from "./scm-seat.ts";

const PUB = join(dirname(fileURLToPath(import.meta.url)), "../../public");

function each(d: MusclesData | OrgansData, re: RegExp, f: (x: number, y: number, z: number, id: string, i: number) => void) {
  for (const m of d.catalog) {
    if (!re.test(m.id)) continue;
    for (let i = 0; i < m.verts; i++) { const s = (m.v0 + i) * 3; f(d.positions[s], d.positions[s + 1], d.positions[s + 2], m.id, i); }
  }
}

describe("larynx and neck layers after the neck shell seat", () => {
  const realFetch = globalThis.fetch;
  let prevert: MusclesData, bonesHy: SkeletonData, hySeat: ReturnType<typeof hyoidSeat>;
  let skin: MakeHumanSkinData, raw: MusclesData, muscles: MusclesData, wrapped: MusclesData, cart: OrgansData, packedCart: OrgansData, viscera: OrgansData;
  let bones0: SkeletonData, bones: SkeletonData, shown: SkeletonData, seat: SpineSeat, scm: MusclesData;
  before(async () => {
    globalThis.fetch = (async (u: string | URL) => {
      const b = readFileSync(PUB + String(u).split("?")[0]);
      return { ok: true, status: 200, arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), json: async () => JSON.parse(b.toString("utf8")), text: async () => b.toString("utf8") };
    }) as unknown as typeof fetch;
    try {
      const fat = await loadHraFat();
      skin = softenPelvicNormals(fairHipStep(wrapSkinOverOfficialBreast(await loadMakeHumanSkin(), fat).skin).skin);
      const side = await loadLegSidecars();
      const legSeated = seatLegSkeleton(skin, await loadBodyPartsSkeleton(), side.fibula, side.reseat, side.chain, side.hip);
      const withHands = withOfficialHandBones(legSeated.skeleton, await loadOfficialHandBones());
      const arm = computeArmChainSeat(skin, withHands);
      const chained = applyArmChainSeatToSkeleton(withHands, arm);
      bones0 = applyFingerSeatToSkeleton(chained, computeFingerSeat(skin, chained, arm));
      packedCart = await loadBp3dCartilage();
      seat = computeSpineSeat(skin, bones0, packedCart);
      bones = applySpineSeatToSkeleton(bones0, seat);
      const follow = await loadHeadFollow();
      raw = await loadBodyPartsMuscles();
      const legPacked = reseatLegMuscles(raw, legSeated.legs);
      const followed = applySpineSeatToMuscles(followHeadMuscles(legPacked, follow), seat, legPacked);
      cart = capLarynxInsideSkin(followLaryngealCartilage(packedCart, bones, follow, skin), skin, seat).data;
      wrapped = wrapLarynxWithInfrahyoids(followed, cart, raw, packedCart, skin);
      prevert = seatPrevertebralNeck(wrapped, bones, cart);
      hySeat = hyoidSeat(packedCart, cart, bones);
      bonesHy = seatHyoidOnLarynx(bones, hySeat.shift);
      muscles = followHyoidMuscles(prevert, bones, cart, hySeat.shift, hySeat.larynx, raw, undefined, skin);
      viscera = seatCervicalEsophagus(
        applySpineSeatToOrgans(followCervicalEsophagus(await loadBp3dViscera(), follow), seat, (id) => id === "esophagus"),
        bones, muscles, larynxBackSampler(cart),
      ).data;
      shown = applyScapulaSeatToSkeleton(bones, computeScapulaSeat(skin, bones, arm));
      scm = seatSternocleidomastoid(muscles, shown, skin);
    } finally { globalThis.fetch = realFetch; }
  });

  it("intrinsic laryngeal muscles: official relation to the thyroid cartilage restored (ICP < 1 mm), inside the larynx and the skin", () => {
    for (const [id, s] of Object.entries(INTRINSIC_LARYNX_SEAT)) {
      assert.match(id, INTRINSIC_LARYNX_RE);
      assert.ok(s.icp_mean_mm < 0.5 && s.icp_max_mm < 1, `${id} ICP ${s.icp_mean_mm}/${s.icp_max_mm} mm`);
    }
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    each(cart, /^(thyroid_cartilage|cricoid_cartilage|arytenoid_cartilage|epiglottis)/, (x, y, z) => {
      [x, y, z].forEach((v, d) => { lo[d] = Math.min(lo[d], v); hi[d] = Math.max(hi[d], v); });
    });
    const ix = skinRayIndex(skin, 0.05, 1.3, 1.52);
    let n = 0, outBox = 0, outSkin = 0, worst = 0;
    each(muscles, INTRINSIC_LARYNX_RE, (x, y, z, _id, i) => {
      n++;
      if ([x, y, z].some((v, d) => v < lo[d] - 0.003 || v > hi[d] + 0.003)) outBox++;
      if (i % 3) return;
      const h = skinFrontBehind(ix, x + 0.0003, y);
      if (h.front == null || h.back == null) { outSkin++; return; }
      const o = Math.max(z - h.front, h.back - z);
      if (o > 0) { outSkin++; worst = Math.max(worst, o); }
    });
    assert.ok(n > 1000, `intrinsic verts ${n}`);
    assert.equal(outBox, 0, `${outBox}/${n} intrinsic verts outside the cartilage box + 3 mm`);
    assert.equal(outSkin, 0, `${outSkin} intrinsic verts outside the skin (worst ${(worst * 1000).toFixed(1)} mm)`);
  });

  it("platysma sits 1.5 mm under the skin: nothing outside (≥ 0.5 mm), outer face 1.5 ± 0.5 mm, no folds", () => {
    const depth = skinDepthSampler(skin, 1.15, 1.62);
    const d: number[] = [];
    each(muscles, /^platysma(_|$)/, (x, y, z) => { const v = depth(x, y, z); if (v != null) { d.push(v); } });
    assert.ok(d.length > 5000, `platysma sampled ${d.length}`);
    d.sort((a, b) => a - b);
    assert.ok(d[0] >= 0.0005, `shallowest platysma vertex ${(d[0] * 1000).toFixed(2)} mm under the skin`);
    // Outer face = shallowest vertex per 6 mm cell (the sheet keeps its
    // official thickness below that).
    const cells = new Map<string, number>();
    each(muscles, /^platysma(_|$)/, (x, y, z) => {
      const v = depth(x, y, z);
      if (v == null) return;
      const k = `${Math.floor(x / 0.006)},${Math.floor(y / 0.006)},${Math.floor(z / 0.006)}`;
      cells.set(k, Math.min(cells.get(k) ?? Infinity, v));
    });
    const outer = [...cells.values()].sort((a, b) => a - b);
    const med = outer[Math.floor(outer.length / 2)];
    assert.ok(Math.abs(med - PLATYSMA_DEPTH_M) <= 0.0005, `outer face median ${(med * 1000).toFixed(2)} mm vs ${PLATYSMA_DEPTH_M * 1000}`);
    assert.ok(d[d.length - 1] <= PLATYSMA_DEPTH_M + 0.0035 + 0.003, `deepest ${(d[d.length - 1] * 1000).toFixed(1)} mm`);
    // No folds: seated triangles keep the orientation they have in the
    // pack (0 creases there) and neighbouring triangles do not crease
    // (normals opposed across a shared edge). Residual < 1 % of either, at
    // the laryngeal prominence where the skin itself bends sharply.
    let flip = 0, tris = 0, crease = 0, shared = 0;
    for (const m of muscles.catalog) {
      if (!/^platysma(_|$)/.test(m.id)) continue;
      const r = raw.catalog.find((c) => c.id === m.id)!;
      const nrm = (P: Float32Array, v0: number, t: number[]) => {
        const p = t.map((v) => [P[(v0 + v) * 3], P[(v0 + v) * 3 + 1], P[(v0 + v) * 3 + 2]]);
        const u = [0, 1, 2].map((d) => p[1][d] - p[0][d]), w = [0, 1, 2].map((d) => p[2][d] - p[0][d]);
        const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
        const l = Math.hypot(n[0], n[1], n[2]);
        return l > 1e-12 ? n.map((c) => c / l) : null;
      };
      const edgeTri = new Map<string, number[]>();
      const N1: (number[] | null)[] = [];
      for (let k = 0; k < m.indices; k += 3) {
        const t = [muscles.indices[m.i0 + k], muscles.indices[m.i0 + k + 1], muscles.indices[m.i0 + k + 2]];
        const n0 = nrm(raw.positions, r.v0, t), n1 = nrm(muscles.positions, m.v0, t);
        N1.push(n1);
        if (n0 && n1) { tris++; if (n0[0] * n1[0] + n0[1] * n1[1] + n0[2] * n1[2] < 0) flip++; }
        for (let e = 0; e < 3; e++) {
          const key = [t[e], t[(e + 1) % 3]].sort((a, b) => a - b).join(",");
          const v = edgeTri.get(key);
          if (v) v.push(k / 3); else edgeTri.set(key, [k / 3]);
        }
      }
      for (const v of edgeTri.values()) {
        if (v.length !== 2) continue;
        const a = N1[v[0]], b = N1[v[1]];
        if (!a || !b) continue;
        shared++;
        if (a[0] * b[0] + a[1] * b[1] + a[2] * b[2] < 0) crease++;
      }
    }
    assert.ok(tris > 10000 && flip / tris < 0.01, `${flip}/${tris} platysma triangles flipped against the pack`);
    assert.ok(crease / shared < 0.01, `${crease}/${shared} creased platysma edges`);
  });

  it("straps stay on the larynx: sternohyoid medial edge ≤ 5 mm, thyrohyoid ≤ 8 mm from the midline at the thyroid cartilage, no drift vs the pack, in front of it and inside the skin", () => {
    let ty0 = Infinity, ty1 = -Infinity;
    each(cart, /^thyroid_cartilage/, (_x, y) => { ty0 = Math.min(ty0, y); ty1 = Math.max(ty1, y); });
    const mid = (ty0 + ty1) / 2;
    let thyFront = -Infinity;
    each(cart, /^thyroid_cartilage/, (_x, y, z) => { if (Math.abs(y - mid) < 0.002) thyFront = Math.max(thyFront, z); });
    // Sapin: the medial borders of the sternohyoids leave only a narrow,
    // superiorly tapering midline gap (linea alba of the neck); the
    // thyrohyoid covers the thyroid lamina beside it.
    // The sternothyroid lies deep and lateral (insertion on the oblique line
    // of the lamina), so it gets the drift check only.
    const LIMIT: Record<string, number> = { sternohyoid: 0.005, thyrohyoid: 0.008, sternothyroid: Infinity };
    // Medial edge relative to the thyroid midline, in the pack and seated.
    const medial = (mu: MusclesData, ca: OrgansData, re: RegExp) => {
      let a = Infinity, b = -Infinity;
      each(ca, /^thyroid_cartilage/, (_x, y) => { a = Math.min(a, y); b = Math.max(b, y); });
      const m = (a + b) / 2;
      let cx = 0, cn = 0;
      each(ca, /^thyroid_cartilage/, (x, y) => { if (Math.abs(y - m) < 0.002) { cx += x; cn++; } });
      cx /= cn;
      let med = Infinity, front = -Infinity;
      each(mu, re, (x, y, z) => { if (Math.abs(y - m) <= 0.002) { med = Math.min(med, Math.abs(x - cx)); front = Math.max(front, z); } });
      return { med, front };
    };
    for (const side of ["l", "r"]) for (const [m, lim] of Object.entries(LIMIT)) {
      const re = new RegExp(`^${m}_${side}$`);
      const { med, front } = medial(muscles, cart, re);
      const was = medial(raw, packedCart, re).med;
      assert.ok(med <= lim, `${m}_${side} medial edge ${(med * 1000).toFixed(1)} mm from the midline (≤ ${lim * 1000})`);
      assert.ok(Math.abs(med - was) <= 0.002, `${m}_${side} medial edge drifted ${((med - was) * 1000).toFixed(1)} mm vs the pack (${(was * 1000).toFixed(1)})`);
      if (m === "sternohyoid") assert.ok(front >= thyFront, `${m}_${side} front ${(front * 1000).toFixed(1)} vs thyroid ${(thyFront * 1000).toFixed(1)} mm`);
    }
    const ix = skinRayIndex(skin, 0.05, 1.28, 1.47);
    let out = 0, worst = 0;
    each(muscles, /^(sternohyoid|sternothyroid|thyrohyoid)_/, (x, y, z, _id, i) => {
      if (i % 2 || y < 1.29 || y > 1.46) return;
      const f = skinFrontBehind(ix, x + 0.0003, y).front;
      if (f != null && z > f) { out++; worst = Math.max(worst, z - f); }
    });
    assert.equal(out, 0, `${out} strap verts in front of the throat skin (worst ${(worst * 1000).toFixed(1)} mm)`);
  });

  it("C2–T1 posterior body line: no step > 3.5 mm (White & Panjabi), C1–C5 ≤ 1.5 mm; C3/C5/C7 skin → lamina within MRI mean ± 1 SD; C2–C7 lordosis in the cited range", () => {
    const back = (n: string, e: "top" | "bottom") => bodyBackAtEnd(bones, n, e);
    const c2 = back("axis", "bottom"), c3 = back("third cervical vertebra", "top");
    assert.ok(c2 != null && c3 != null);
    assert.ok(Math.abs(c3! - c2!) <= 0.0015, `C2–C3 step ${((c3! - c2!) * 1000).toFixed(1)} mm`);
    const c1 = back("atlas", "bottom"), c2t = back("axis", "top");
    if (c1 != null && c2t != null) assert.ok(Math.abs(c2t - c1) <= 0.0015 + Math.abs(bodyBackAtEnd(bones0, "axis", "top")! - bodyBackAtEnd(bones0, "atlas", "bottom")!), "C1–C2 not worse than the pack");
    const fair = seat.cervical!;
    assert.ok(fair, "cervical fairing solved");
    fair.stepsAfter.forEach((s, k) => {
      const lim = k <= 2 ? 0.0015 : 0.0035;
      assert.ok(Math.abs(s) <= lim, `${CERVICAL_FAIR_NAMES[k]}–${CERVICAL_FAIR_NAMES[k + 1]} step ${(s * 1000).toFixed(1)} mm (was ${(fair.stepsBefore[k] * 1000).toFixed(1)})`);
    });
    assert.ok(fair.lordosisDeg >= 14.48 && fair.lordosisDeg <= 22.63, `C2–C7 posterior-tangent lordosis ${fair.lordosisDeg.toFixed(1)}° vs 18.55 [14.48, 22.63]`);
    for (const q of fair.poses) assert.ok(Math.abs(q.rot) <= (15 * Math.PI) / 180, `${q.name} tilt ${((q.rot * 180) / Math.PI).toFixed(1)}°`);
    const ix = skinRayIndex(skin, 0.06, 1.25, 1.56);
    for (const [n, [mean, sd]] of Object.entries(CERVICAL_LAMINA_MRI_M)) {
      const S = midSlice(bones, n).sort((a, b) => a[1] - b[1]);
      let g = 0, lam = 0;
      for (let i = 1; i < S.length; i++) if (S[i][1] - S[i - 1][1] > g) { g = S[i][1] - S[i - 1][1]; lam = S[i - 1][1]; }
      const yc = S.reduce((a, p) => a + p[0], 0) / S.length;
      const sb = skinFrontBehind(ix, 0.0013, yc).back!;
      assert.ok(Math.abs(lam - sb - mean) <= sd, `${n} skin → lamina ${((lam - sb) * 1000).toFixed(1)} mm vs MRI ${mean * 1000} ± ${sd * 1000}`);
    }
  });

  it("epiglottis in the oropharynx, not the oral cavity: tip at C3, behind the base of the tongue (vallecula) with the aryepiglottic folds", () => {
    // Swiss Dent J 2020 (CBCT review, pharyngocervical region): tip of the
    // epiglottis at C3; the oropharynx (epiglottis, aryepiglottic folds)
    // lies posterior to the oral cavity and the tongue. AAL (U Minnesota):
    // the epiglottis projects behind the base of the tongue, vallecula
    // between them.
    let tip = -Infinity, c3lo = Infinity, c3hi = -Infinity;
    each(cart, /^epiglottis/, (_x, y) => { tip = Math.max(tip, y); });
    for (const b of bones.catalog) {
      if (b.english !== "third cervical vertebra") continue;
      for (let i = 0; i < b.verts; i++) { const y = bones.positions[(b.v0 + i) * 3 + 1]; c3lo = Math.min(c3lo, y); c3hi = Math.max(c3hi, y); }
    }
    assert.ok(tip >= c3lo && tip <= c3hi, `epiglottis tip y ${(tip * 1000).toFixed(1)} vs C3 ${(c3lo * 1000).toFixed(1)}-${(c3hi * 1000).toFixed(1)} mm`);
    // Back of the tongue (genioglossus + hyoglossus, |x| < 15 mm) per 6 mm band.
    const band = (y: number) => Math.floor(y / 0.006);
    const tongueBack = new Map<number, number>();
    each(muscles, /^(genioglossus|hyoglossus)_[lr]$/, (x, y, z) => {
      if (Math.abs(x) >= 0.015) return;
      tongueBack.set(band(y), Math.min(tongueBack.get(band(y)) ?? Infinity, z));
    });
    let n = 0, worst = Infinity;
    const check = (x: number, y: number, z: number) => {
      const tb = tongueBack.get(band(y));
      if (tb == null) return;
      n++;
      worst = Math.min(worst, tb - z);
    };
    each(cart, /^epiglottis/, check);
    each(muscles, /^aryepiglotticus_[lr]$/, check);
    assert.ok(n > 100, `epiglottis/aryepiglottic verts at tongue height ${n}`);
    assert.ok(worst >= 0.005, `closest epiglottis/aryepiglottic vertex ${(worst * 1000).toFixed(1)} mm behind the back of the tongue (vallecula >= 5 mm)`);
  });

  it("SCM: sternal head on the manubrium, clavicular head on the clavicle, end on the mastoid (median ≤ 3 mm), ≤ 1 % > 1 mm outside the skin, no folds", () => {
    const depth = skinDepthSampler(skin, 1.2, 1.62);
    for (const m of scm.catalog) {
      if (!SCM_RE.test(m.id)) continue;
      const side = m.id.endsWith("_l") ? "l" : "r";
      const B = scmAttachmentBones(shown, side);
      const before = muscles.catalog.find((c) => c.id === m.id)!;
      const E = scmEnds(muscles.positions, before.v0, before.verts);
      for (const [name, ids, bone] of [["sternal", E.sternal, B.manubrium], ["clavicular", E.clavicular, B.clavicle], ["mastoid", E.mastoid, B.mastoid]] as const) {
        const d = ids.map((i) => { const s = (m.v0 + i) * 3; return closestBone(bone, scm.positions[s], scm.positions[s + 1], scm.positions[s + 2])?.d ?? 1; }).sort((a, b) => a - b);
        assert.ok(d.length > 100, `${m.id} ${name} band ${d.length}`);
        const med = d[Math.floor(d.length / 2)];
        assert.ok(med <= 0.003, `${m.id} ${name} end ${(med * 1000).toFixed(1)} mm from its bone`);
      }
      let out = 0, n = 0;
      for (let i = 0; i < m.verts; i += 2) {
        const s = (m.v0 + i) * 3, v = depth(scm.positions[s], scm.positions[s + 1], scm.positions[s + 2]);
        if (v == null) continue;
        n++;
        if (v < -0.001) out++;
      }
      assert.ok(n > 2000 && out / n <= 0.01, `${m.id}: ${out}/${n} > 1 mm outside the skin`);
      let flip = 0, tris = 0;
      for (let k = 0; k < m.indices; k += 3) {
        const t = [scm.indices[m.i0 + k], scm.indices[m.i0 + k + 1], scm.indices[m.i0 + k + 2]];
        const nrm = (P: Float32Array, v0: number) => {
          const p = t.map((v) => [P[(v0 + v) * 3], P[(v0 + v) * 3 + 1], P[(v0 + v) * 3 + 2]]);
          const u = [0, 1, 2].map((d) => p[1][d] - p[0][d]), w = [0, 1, 2].map((d) => p[2][d] - p[0][d]);
          return [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
        };
        const a = nrm(muscles.positions, m.v0), b = nrm(scm.positions, m.v0);
        if (Math.hypot(...a) < 1e-12 || Math.hypot(...b) < 1e-12) continue;
        tris++;
        if (a[0] * b[0] + a[1] * b[1] + a[2] * b[2] < 0) flip++;
      }
      assert.ok(flip / tris < 0.005, `${m.id}: ${flip}/${tris} triangles flipped by the seat`);
    }
  });

  it("pharynx in front of C2–C7: 0 pharyngeal vertices behind the body front plane, longus between bone and wall, prevertebral thickness from female CT (PMC7188264 Table 3) where the larynx leaves room", () => {
    const F = midlineFront(bones), bf = boneFrontSampler(bones), spans = bodySpans(bones);
    const span = (n: string) => spans.find((s) => s.name === n)!;
    const yLo = span("seventh cervical vertebra").y0, yHi = span("axis").y1;
    // 1. Nothing pharyngeal behind the front plane of the bodies (|x| < 12 mm,
    //    the body width) nor behind the anterior bone surface under it.
    let n = 0, behindPlane = 0, behindBone = 0, worst = 0;
    each(muscles, PHARYNX_RE, (x, y, z) => {
      if (y < yLo || y > yHi) return;
      n++;
      const f = F.at(y), b = bf(x, y);
      if (Math.abs(x) < 0.012 && f != null && z < f) { behindPlane++; worst = Math.max(worst, f - z); }
      // 0.5 mm: the 1 mm raster of the bone surface.
      if (b != null && z < b - 0.0005) { behindBone++; worst = Math.max(worst, b - z); }
    });
    assert.ok(n > 20000, `pharyngeal verts at C2–C7 ${n}`);
    assert.equal(behindPlane, 0, `${behindPlane} pharyngeal verts behind the C2–C7 front plane (worst ${(worst * 1000).toFixed(1)} mm)`);
    assert.equal(behindBone, 0, `${behindBone} pharyngeal verts behind the anterior bone surface (worst ${(worst * 1000).toFixed(1)} mm)`);
    // Before the seat the wall stood inside the bodies (regression guard).
    let before = 0;
    each(wrapped, CONSTRICTOR_RE, (x, y, z) => { const f = F.at(y); if (Math.abs(x) < 0.012 && y >= yLo && y <= yHi && f != null && z < f) before++; });
    assert.ok(before > 1000, `pack constrictors behind the front plane before the seat: ${before}`);
    // 2. Longus colli / capitis on the bone, the wall in front of it.
    let lIn = 0, lFront = 0, lShared = 0;
    const wo = new Map<string, number>();
    each(muscles, CONSTRICTOR_RE, (x, y, z) => { const k = `${Math.round(x / 0.004)},${Math.round(y * 1000)}`; wo.set(k, Math.min(wo.get(k) ?? Infinity, z)); });
    each(muscles, LONGUS_RE, (x, y, z) => {
      const b = bf(x, y);
      if (b != null && z < b - 0.001) lIn++;
      const o = wo.get(`${Math.round(x / 0.004)},${Math.round(y * 1000)}`);
      if (o != null) { lShared++; if (z > o) lFront++; }
    });
    assert.ok(lShared > 1000, `longus verts under the wall ${lShared}`);
    assert.ok(lIn <= 5, `${lIn} longus verts > 1 mm inside the bone`);
    assert.equal(lFront, 0, `${lFront} longus verts in front of the pharyngeal wall`);
    // 3. Prevertebral thickness (mid-anterior body → closest lumen side of
    //    the wall; C6/C7 the oesophagus anterior face) vs female mean ± SD.
    //    Where the larynx stands closer to the body than mean − SD (C4/C5:
    //    male BP3D larynx under the female throat skin) the wall must fill
    //    the room up to the larynx instead.
    const LB = larynxBackSampler(cart);
    const report: string[] = [];
    for (const name of ["axis", "third cervical vertebra", "fourth cervical vertebra", "fifth cervical vertebra"]) {
      const s = span(name), [mean, sd] = PREVERTEBRAL_F_M[name];
      const t = prevertebralThickness(muscles, bones, s.mid);
      assert.ok(t != null, `${name}: no wall at mid-body`);
      let room = Infinity;
      for (let d = -1.5; d <= 1.5; d += 0.5) { const l = LB(s.mid + d / 1000), f = F.at(s.mid + d / 1000); if (l != null && f != null) room = Math.min(room, l - f); }
      report.push(`${name} ${(t! * 1000).toFixed(1)} (lit ${(mean * 1000).toFixed(1)} ± ${(sd * 1000).toFixed(1)}, room ${Number.isFinite(room) ? (room * 1000).toFixed(1) : "-"})`);
      if (room >= mean - sd) assert.ok(Math.abs(t! - mean) <= sd, report.at(-1));
      else assert.ok(t! >= room - PHARYNX_MUCOSA_M - 0.0015 && t! <= room + 0.001, `larynx-limited: ${report.at(-1)}`);
    }
    const eso = viscera.catalog.find((c) => c.id === "esophagus")!;
    for (const name of ["sixth cervical vertebra", "seventh cervical vertebra"]) {
      const s = span(name), [mean, sd] = PREVERTEBRAL_F_M[name];
      let front = -Infinity, back = Infinity;
      for (let i = 0; i < eso.verts; i++) {
        const k = (eso.v0 + i) * 3;
        if (Math.abs(viscera.positions[k]) > 0.012 || Math.abs(viscera.positions[k + 1] - s.mid) > 0.004) continue;
        front = Math.max(front, viscera.positions[k + 2]); back = Math.min(back, viscera.positions[k + 2]);
      }
      const f = F.at(s.mid)!;
      assert.ok(Number.isFinite(front), `${name}: no oesophagus`);
      assert.ok(back >= f, `${name}: oesophagus back ${((back - f) * 1000).toFixed(1)} mm behind the body front`);
      assert.ok(Math.abs(front - f - mean) <= sd, `${name}: oesophagus anterior face ${((front - f) * 1000).toFixed(1)} mm in front of the body (lit ${(mean * 1000).toFixed(1)} ± ${(sd * 1000).toFixed(1)})`);
    }
    // 4. The posterior wall (|x| < 8 mm) presses into the larynx surface by
    //    ≤ 1.5 mm, ≤ 0.5 % of its verts by > 1 mm (C5: room 1.9 mm, less than
    //    the wall squeezed to 0.3 of its pack thickness plus the material
    //    in front of it at 0.15).
    const lim = larynxColumnLimit(cart);
    let into = 0, wall = 0, deepest = 0;
    each(muscles, CONSTRICTOR_RE, (x, y, z) => {
      if (Math.abs(x) >= 0.008) return;
      const l = lim(x, y);
      if (!Number.isFinite(l)) return;
      wall++;
      if (z > l + 0.001) into++;
      deepest = Math.max(deepest, z - l);
    });
    assert.ok(deepest <= 0.0015 && into <= wall * 0.005, `posterior wall into the larynx: ${into}/${wall} verts > 1 mm, deepest ${(deepest * 1000).toFixed(1)} mm`);
  });

  it("hyoid on the larynx: gap 12.9 ± 4.7 mm (US), H–Me 49.6 ± 5.7 and C3–H 33.0 ± 4.0 mm (cephalometry, women); everything on the hyoid attached, no edge > 3×, nothing outside the skin", () => {
    const pack = hyoidThyroidRelation(hyoidPts(bones0), thyroidPts(packedCart));
    const before = hyoidThyroidRelation(hyoidPts(bones), thyroidPts(cart));
    const r = hyoidThyroidRelation(hyoidPts(bonesHy), thyroidPts(cart));
    const c0 = hyoidCephalometry(seatHyoidOnLarynx(bones, hySeat.larynx)), c = hyoidCephalometry(bonesHy);
    const mm = (v: number) => (v * 1000).toFixed(1);
    const msg = `forward ${mm(hySeat.forward)}; gap ${mm(r.gap)} (US ${mm(HYOID_THYROID_US_M[0])} ± ${mm(HYOID_THYROID_US_M[1])}; Park women ${mm(HYOID_NOTCH_PARK_F_M)}, no SD); H–Me ${mm(c.hMe)} (${mm(HYOID_H_ME_F_M[0])} ± ${mm(HYOID_H_ME_F_M[1])}; thyroid translation only ${mm(c0.hMe)}); C3–H ${mm(c.c3H)} (${mm(HYOID_C3_H_F_M[0])} ± ${mm(HYOID_C3_H_F_M[1])}; ${mm(c0.c3H)}); AP ${mm(r.ap)} (pack ${mm(pack.ap)}, no SD source; before ${mm(before.ap)}); horns ${mm(r.horn[0])}/${mm(r.horn[1])} (CT women ${mm(HYOID_HORN_GAP_F_M[0])} ± ${mm(HYOID_HORN_GAP_F_M[1])})`;
    assert.ok(before.ap > 0.02, `regression guard: hyoid stood ${mm(before.ap)} mm in front of the notch before`);
    assert.ok(Math.abs(r.gap - HYOID_THYROID_US_M[0]) <= HYOID_THYROID_US_M[1], msg);
    assert.ok(Math.abs(c.hMe - HYOID_H_ME_F_M[0]) <= HYOID_H_ME_F_M[1], msg);
    assert.ok(Math.abs(c.c3H - HYOID_C3_H_F_M[0]) <= HYOID_C3_H_F_M[1], msg);
    // The larynx is not moved by the hyoid seat (stays at its skin clearance).
    assert.equal(hySeat.larynx[2], hyoidSeat(packedCart, cart, bones).larynx[2]);
    const hy = hyoidPts(bonesHy);
    const closest = (P: Float32Array, v0: number, n: number, H: number[][]) => {
      let d = Infinity;
      for (let i = 0; i < n; i++) {
        const s = (v0 + i) * 3;
        for (let j = 0; j < H.length; j += 2) d = Math.min(d, Math.hypot(P[s] - H[j][0], P[s + 1] - H[j][1], P[s + 2] - H[j][2]));
      }
      return d;
    };
    const bonePts = (re: RegExp) => {
      const o: number[][] = [];
      for (const b of bones.catalog) {
        if (!re.test(b.english)) continue;
        for (let i = 0; i < b.verts; i += 2) { const s = (b.v0 + i) * 3; o.push([bones.positions[s], bones.positions[s + 1], bones.positions[s + 2]]); }
      }
      return o;
    };
    // Hyoid end: within 3 mm of the seated hyoid or no farther than in the
    // pack (BodyParts3D hyoglossus / stylohyoid / sternohyoid stop 8-14 mm
    // short of the bone); digastric tendon in its sling: pack + 1 mm.
    const rawHy = hyoidPts(bones0);
    for (const m of muscles.catalog) {
      if (!HYOID_MUSCLE_RE.test(m.id)) continue;
      const rm = raw.catalog.find((q) => q.id === m.id)!;
      const d = closest(muscles.positions, m.v0, m.verts, hy), d0 = closest(raw.positions, rm.v0, rm.verts, rawHy);
      if (/^digastric/.test(m.id)) assert.ok(d <= d0 + 0.001, `${m.id}: tendon ${mm(d)} mm from the hyoid (pack ${mm(d0)})`);
      else assert.ok(d <= Math.max(0.003, d0), `${m.id}: ${mm(d)} mm from the hyoid (pack ${mm(d0)})`);
    }
    // Other attachment: closest approach to its bone unchanged (±1 mm).
    const other: [RegExp, RegExp][] = [
      [/^(mylohyoid|geniohyoid|genioglossus|digastric)_/, /^mandible$/],
      [/^sternohyoid_/, /^manubrium$/],
      [/^omohyoid_l/, /^left scapula$/], [/^omohyoid_r/, /^right scapula$/],
      [/^digastric_l|^stylohyoid_l/, /^left temporal bone$/], [/^digastric_r|^stylohyoid_r/, /^right temporal bone$/],
    ];
    for (const [mre, bre] of other) {
      const B = bonePts(bre);
      for (const m of muscles.catalog) {
        if (!mre.test(m.id) || !HYOID_MUSCLE_RE.test(m.id)) continue;
        const a = closest(prevert.positions, m.v0, m.verts, B), b = closest(muscles.positions, m.v0, m.verts, B);
        assert.ok(b <= a + 0.001, `${m.id} → ${bre.source}: ${mm(b)} mm (before the hyoid seat ${mm(a)})`);
      }
    }
    // Stretch (edges ≥ 1 mm in the official pack): no edge > 3×, ≤ 1 % > 2×.
    // Exception, geometric: mylohyoid / geniohyoid. The hyoid ends 21.5 mm
    // farther from the fixed mandible than in the pack (pack H–Me 29 mm vs
    // the source's 49.6), so a fibre of pack length L (24–26 mm, hyoid band
    // → held attachment) has to lengthen by ≥ 1 + 21.5 / L ≈ 1.8–1.9×; and
    // the chain before this seat already stretches them 1.36× (median vs
    // the pack). For them: this seat itself stretches no edge > 2× (vs its
    // input), and no edge > 3× vs the pack.
    for (const m of muscles.catalog) {
      if (!HYOID_MUSCLE_RE.test(m.id)) continue;
      const rm = raw.catalog.find((q) => q.id === m.id)!;
      let n = 0, over = 0, own = 0, worst = 0;
      for (let t = 0; t < m.indices; t += 3) for (let e = 0; e < 3; e++) {
        const a = muscles.indices[m.i0 + t + e], b = muscles.indices[m.i0 + t + ((e + 1) % 3)];
        if (a > b) continue;
        const L = (P: Float32Array, v0: number) => Math.hypot(P[(v0 + a) * 3] - P[(v0 + b) * 3], P[(v0 + a) * 3 + 1] - P[(v0 + b) * 3 + 1], P[(v0 + a) * 3 + 2] - P[(v0 + b) * 3 + 2]);
        const l0 = L(raw.positions, rm.v0);
        if (l0 < 0.001) continue;
        const q = L(muscles.positions, m.v0) / l0;
        n++; if (q > 2) over++; worst = Math.max(worst, q);
        if (L(muscles.positions, m.v0) / L(prevert.positions, m.v0) > 2) own++;
      }
      const what = `${m.id}: ${over}/${n} edges > 2× vs pack, ${own} > 2× from this seat, worst ${worst.toFixed(2)}×`;
      assert.ok(worst <= 3, what);
      if (/^(mylohyoid|geniohyoid)_/.test(m.id)) assert.equal(own, 0, what);
      else assert.ok(over <= n * 0.01, what);
    }
    // Nothing the hyoid seat moved is outside the skin (z rays with both
    // skin hits ≥ 80 mm apart: the MH skin carries the mouth bag, and a ray
    // through the lip slit (y ≈ 1459 mm) hits only the bag, ≤ 58 mm deep
    // (17 such moved verts), while every other ray here is ≥ 84 mm deep).
    const ix = skinRayIndex(skin, 0.06, 1.3, 1.52);
    let out = 0, checked = 0, worstOut = 0;
    const check = (x: number, y: number, z: number) => {
      const h = skinFrontBehind(ix, x + 0.0003, y);
      if (h.front == null || h.back == null || h.front - h.back < 0.08) return;
      checked++;
      if (z > h.front || z < h.back) { out++; worstOut = Math.max(worstOut, z - h.front, h.back - z); }
    };
    for (const p of hy) check(p[0], p[1], p[2]);
    for (const m of muscles.catalog) {
      if (!HYOID_MUSCLE_RE.test(m.id)) continue;
      for (let i = 0; i < m.verts; i++) {
        const s = (m.v0 + i) * 3;
        const moved = Math.hypot(muscles.positions[s] - prevert.positions[s], muscles.positions[s + 1] - prevert.positions[s + 1], muscles.positions[s + 2] - prevert.positions[s + 2]);
        if (moved > 0.0005) check(muscles.positions[s], muscles.positions[s + 1], muscles.positions[s + 2]);
      }
    }
    assert.ok(checked > 1000, `checked ${checked}`);
    assert.equal(out, 0, `${out}/${checked} hyoid / moved hyoid-muscle verts outside the skin (worst ${mm(worstOut)} mm)`);
  });
});
