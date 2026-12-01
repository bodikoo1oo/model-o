/**
 * Neck girth to the ANSUR II definition and the neck layers under it.
 *
 * Tape: plane through (0, 1.403, 0.03) m perpendicular to the C7–C3 axis
 * (12.7° forward), 5 mm below the laryngeal prominence, the taut tape over
 * the convex hull of the skin section (ANSUR II neckcircumference, Gordon et
 * al. 2014, NATICK/TR-15/007: women 329.79 ± 19.2 mm). The skin field is
 * baked by scripts/mh_neck_girth.py; the superficial neck muscles are held
 * under it by seatNeckMusclesUnderSkin (neck-girth-field.ts).
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { loadMakeHumanSkin, parseMakeHumanSkin, type MakeHumanSkinData } from "./mh-skin.ts";
import { loadHraFat } from "./hra-fat.ts";
import { wrapSkinOverOfficialBreast } from "./breast-envelope.ts";
import { fairHipStep } from "./hip-fairing.ts";
import { softenPelvicNormals } from "./skin-shading.ts";
import { loadBodyPartsSkeleton } from "./bp3d-bones.ts";
import { loadOfficialHandBones, withOfficialHandBones } from "./official-hand-bones.ts";
import { seatLegSkeleton, loadLegSidecars, reseatLegMuscles } from "./leg-seat-pipeline.ts";
import { computeArmChainSeat, applyArmChainSeatToSkeleton } from "./arm-chain-seat.ts";
import { computeFingerSeat, applyFingerSeatToSkeleton } from "./finger-seat.ts";
import { computeSpineSeat, applySpineSeatToSkeleton, applySpineSeatToMuscles, capLarynxInsideSkin } from "./spine-seat.ts";
import { loadHeadFollow, followHeadMuscles, followLaryngealCartilage } from "./head-follow.ts";
import { loadBp3dCartilage } from "./bp3d-cartilage.ts";
import { loadBodyPartsMuscles, type MusclesData } from "./bp3d-muscles.ts";
import {
  NECK_FIELD_SCALE_M, NECK_SHELL_RE, neckCoverWindow, neckFrame, neckSkinRadii, neckTapeGirth,
} from "./neck-girth-field.ts";

const PUB = join(dirname(fileURLToPath(import.meta.url)), "../../public");
const ANSUR_NECK_MM = { mean: 329.79, sd: 19.2 };

describe("neck girth (ANSUR II tape) and the neck layers under the skin", () => {
  const raw = readFileSync(join(PUB, "skin/female-ansur.bin"));
  const shipped = parseMakeHumanSkin(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
  const meta = JSON.parse(readFileSync(join(PUB, "skin/female-ansur.meta.json"), "utf8"));

  it("tape girth on the shipped skin is the ANSUR II female mean ± 1 SD (target 330 ± 10 mm)", () => {
    const g = neckTapeGirth(shipped) * 1000;
    assert.ok(Math.abs(g - ANSUR_NECK_MM.mean) <= ANSUR_NECK_MM.sd, `neck ${g.toFixed(1)} mm vs ${ANSUR_NECK_MM.mean} ± ${ANSUR_NECK_MM.sd}`);
    assert.ok(Math.abs(g - 330) <= 10, `neck ${g.toFixed(1)} mm, target 330 ± 10`);
    assert.ok(Math.abs(g - meta.girths_m.neck * 1000) < 3, `TS tape ${g.toFixed(1)} vs build tape ${(meta.girths_m.neck * 1000).toFixed(1)}`);
  });

  it("the runtime mirror of the field matches the baked scale", () => {
    assert.ok(meta.neck_field, "skin meta has neck_field");
    assert.ok(Math.abs(meta.neck_field.scale_m - NECK_FIELD_SCALE_M) < 5e-5, `${meta.neck_field.scale_m} vs ${NECK_FIELD_SCALE_M}`);
    assert.ok(meta.neck_field.tape_before_m < meta.neck_field.tape_after_m);
  });

  describe("on the display chain (skin, spine seat, larynx cap)", () => {
    const realFetch = globalThis.fetch;
    let skin: MakeHumanSkinData, muscles: MusclesData, protrusion = 0;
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
        const bones0 = applyFingerSeatToSkeleton(chained, computeFingerSeat(skin, chained, arm));
        const packedCart = await loadBp3dCartilage();
        const spineSeat = computeSpineSeat(skin, bones0, packedCart);
        const bones = applySpineSeatToSkeleton(bones0, spineSeat);
        const follow = await loadHeadFollow();
        const legPacked = reseatLegMuscles(await loadBodyPartsMuscles(), legSeated.legs);
        muscles = applySpineSeatToMuscles(followHeadMuscles(legPacked, follow), spineSeat, legPacked);
        protrusion = capLarynxInsideSkin(followLaryngealCartilage(packedCart, bones, follow, skin), skin, spineSeat).protrusion;
      } finally { globalThis.fetch = realFetch; }
    });

    it("larynx (laryngeal prominence) stays ≥ 2 mm inside the throat skin", () => {
      assert.ok(protrusion <= -0.0019, `larynx ${(protrusion * 1000).toFixed(2)} mm past the skin`);
    });

    it("superficial neck muscles sit under the skin with the cited cover, no air gap", () => {
      const R = neckSkinRadii(skin);
      const NTH = 36, T0 = -0.05, DT = 0.005, NT = R.length / NTH;
      const M = new Float32Array(R.length).fill(-1);
      let n = 0, out = 0;
      for (const mu of muscles.catalog) {
        if (!NECK_SHELL_RE.test(mu.id)) continue;
        for (let i = 0; i < mu.verts; i++) {
          const s = (mu.v0 + i) * 3;
          const q = neckFrame(muscles.positions[s], muscles.positions[s + 1], muscles.positions[s + 2]);
          const back = 0.5 * (1 - Math.cos(q.th));
          if (q.t < -0.03 || q.t > 0.015 + back * 0.04 || q.r > 0.1) continue;
          const ii = Math.round((q.t - T0) / DT), jj = Math.min(NTH - 1, Math.floor(((q.th + Math.PI) * NTH) / (2 * Math.PI)));
          const c = ii * NTH + jj;
          if (ii < 0 || ii >= NT || R[c] < 0 || R[c] > 0.07) continue;
          n++;
          if (q.r > R[c] + 0.001) out++;
          if (q.r > M[c]) M[c] = q.r;
        }
      }
      assert.ok(n > 5000, `${n} shell verts in the band`);
      assert.ok(out / n < 0.01, `${out}/${n} shell verts > 1 mm outside the skin`);
      let cells = 0, gaps = 0;
      for (let c = 0; c < R.length; c++) {
        if (M[c] < 0 || R[c] < 0 || R[c] > 0.07) continue;
        const t = T0 + Math.floor(c / NTH) * DT, th = -Math.PI + ((c % NTH) + 0.5) * (2 * Math.PI) / NTH;
        const back = 0.5 * (1 - Math.cos(th));
        if (t < -0.03 || t > 0.015 + back * 0.04) continue;
        cells++;
        if (R[c] - M[c] > neckCoverWindow(t, th)[1] + 0.003) gaps++;
      }
      assert.ok(cells > 200, `${cells} cells`);
      assert.ok(gaps / cells < 0.05, `${gaps}/${cells} cells with skin → muscle > window + 3 mm`);
    });
  });
});
