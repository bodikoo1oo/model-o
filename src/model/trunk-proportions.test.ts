/**
 * Trunk proportions of the displayed skin (MakeHuman skin -> official breast
 * wrap -> hip fairing) against ANSUR II women (public working data, n=1986;
 * Gordon et al. 2014, NATICK/TR-15/007) and the natural waist from ANSUR 1988
 * (Gordon et al. 1989), see scripts/build-mh-skin.py.
 * The "cylinder" torso came from the chest tape fitted at y 1.091 m (lower rib
 * cage) instead of the bustpoint height (1.172 m): the lower thorax was blown
 * up to the bust girth and the natural waist was wider than the omphalion.
 */
import { describe, it, before } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseMakeHumanSkin, type MakeHumanSkinData } from "./mh-skin.ts";
import { parseHraOrgans, type OrgansMeta } from "./hra-organs.ts";
import { wrapSkinOverOfficialBreast } from "./breast-envelope.ts";
import { fairHipStep } from "./hip-fairing.ts";
import { applyDisplayVerticalRemap, mapY } from "./vertical-remap.ts";
import { decodeBodyPartsMuscles, type MusclesMeta } from "./bp3d-muscles.ts";

const here = dirname(fileURLToPath(import.meta.url));
const ab = (p: string) => { const b = readFileSync(join(here, p)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); };

/** ANSUR II women: mean, SD (mm). */
const ANSUR = {
  waistcircumference: [860.9, 99.9], waistbreadth: [299.9, 33.0], waistdepth: [213.0, 31.4],
  chestcircumference: [946.9, 82.7], buttockcircumference: [1021.2, 75.9],
} as const;
const OMPHALION_Y = 0.98015, CHEST_Y = 1.17164, BUTTOCK_Y = 0.83374, NATURAL_WAIST_Y = 1.0587;
/** BP3D external oblique 7.9 mm (thickest lateral) + Lemon 2021 skin+subcut 12.98 mm. */
const RIB_FLOOR_M = 0.0079 + 0.01298;

function armMask(s: MakeHumanSkinData) {
  const n = s.positions.length / 3, m = new Uint8Array(n);
  for (let i = 0; i < n; i++) { let w = 0; for (let k = 0; k < 4; k++) if (s.skinIndex[i * 4 + k]! >= 5 && s.skinIndex[i * 4 + k]! <= 10) w += s.skinWeight[i * 4 + k]!; if (w >= 0.25) m[i] = 1; }
  return m;
}
function sectionPts(s: MakeHumanSkinData, arm: Uint8Array, y: number): [number, number][] {
  const P = s.positions, I = s.indices, out: [number, number][] = [];
  for (let t = 0; t < I.length; t += 3) for (let k = 0; k < 3; k++) {
    const a = I[t + k]!, b = I[t + (k + 1) % 3]!;
    if (arm[a] || arm[b]) continue;
    const da = P[a * 3 + 1]! - y, db = P[b * 3 + 1]! - y;
    if (da * db > 0 || da === db) continue;
    const u = da / (da - db);
    out.push([P[a * 3]! + u * (P[b * 3]! - P[a * 3]!), P[a * 3 + 2]! + u * (P[b * 3 + 2]! - P[a * 3 + 2]!)]);
  }
  return out;
}
function hullPerimeter(pts: [number, number][]) {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cr = (o: number[], a: number[], b: number[]) => (a[0]! - o[0]!) * (b[1]! - o[1]!) - (a[1]! - o[1]!) * (b[0]! - o[0]!);
  const lo: [number, number][] = [], up: [number, number][] = [];
  for (const q of p) { while (lo.length >= 2 && cr(lo[lo.length - 2]!, lo[lo.length - 1]!, q) <= 0) lo.pop(); lo.push(q); }
  for (const q of p.reverse()) { while (up.length >= 2 && cr(up[up.length - 2]!, up[up.length - 1]!, q) <= 0) up.pop(); up.push(q); }
  const h = lo.slice(0, -1).concat(up.slice(0, -1));
  let L = 0; for (let i = 0; i < h.length; i++) { const a = h[i]!, b = h[(i + 1) % h.length]!; L += Math.hypot(a[0] - b[0], a[1] - b[1]); }
  return L;
}
const tape = (pts: [number, number][]) => ({
  girth: hullPerimeter(pts) * 1000,
  breadth: (Math.max(...pts.map((p) => p[0])) - Math.min(...pts.map((p) => p[0]))) * 1000,
  depth: (Math.max(...pts.map((p) => p[1])) - Math.min(...pts.map((p) => p[1]))) * 1000,
});
const z = (v: number, [m, sd]: readonly [number, number]) => (v - m) / sd;

describe("trunk proportions vs ANSUR (displayed skin)", () => {
  let skin: MakeHumanSkinData, arm: Uint8Array;
  before(async () => {
    const raw = parseMakeHumanSkin(ab("../../public/skin/female-ansur.bin"));
    const fat = parseHraOrgans(ab("../../public/fat/fat.bin"), JSON.parse(readFileSync(join(here, "../../public/fat/fat.meta.json"), "utf8")) as OrgansMeta);
    skin = fairHipStep(wrapSkinOverOfficialBreast(raw, fat).skin).skin;
    // Official gluteus maximus rides along so the waist x-cinch is
    // floor-limited at Burbridge 2007 SAT 33.2 mm, as in the display pass.
    const muscles = await decodeBodyPartsMuscles(ab("../../public/muscles/muscles.bin"), JSON.parse(readFileSync(join(here, "../../public/muscles/muscles.meta.json"), "utf8")) as MusclesMeta);
    applyDisplayVerticalRemap({
      skin,
      meshes: [
        { positions: fat.positions, catalog: fat.catalog, ymin: fat.ymin, ymax: fat.ymax, cinch: true },
        { positions: muscles.positions, catalog: muscles.catalog, ymin: muscles.ymin, ymax: muscles.ymax, kind: "muscles" },
      ],
    });
    arm = armMask(skin);
  });

  it("omphalion waist girth, breadth and depth within 0.5 SD of ANSUR II", () => {
    const t = tape(sectionPts(skin, arm, OMPHALION_Y));
    console.log(`omphalion: girth ${t.girth.toFixed(1)} (z ${z(t.girth, ANSUR.waistcircumference).toFixed(3)}) breadth ${t.breadth.toFixed(1)} (z ${z(t.breadth, ANSUR.waistbreadth).toFixed(3)}) depth ${t.depth.toFixed(1)} (z ${z(t.depth, ANSUR.waistdepth).toFixed(3)}) mm`);
    assert.ok(Math.abs(z(t.girth, ANSUR.waistcircumference)) < 0.1, `girth ${t.girth}`);
    assert.ok(Math.abs(z(t.breadth, ANSUR.waistbreadth)) < 0.5, `breadth ${t.breadth}`);
    assert.ok(Math.abs(z(t.depth, ANSUR.waistdepth)) < 0.5, `depth ${t.depth}`);
  });

  it("chest at the bustpoint height and buttock girths within 0.5 SD", () => {
    const c = tape(sectionPts(skin, arm, CHEST_Y)).girth, b = tape(sectionPts(skin, arm, BUTTOCK_Y)).girth;
    console.log(`chest@1.172 ${c.toFixed(1)} mm, buttock@0.834 ${b.toFixed(1)} mm`);
    assert.ok(Math.abs(z(c, ANSUR.chestcircumference)) < 0.5);
    assert.ok(Math.abs(z(b, ANSUR.buttockcircumference)) < 0.5);
  });

  it("has a natural waist: narrower than the omphalion, narrowest between 1.00 and 1.10 m (ANSUR 1988 natural waist height 1056.5 ± 51.7 mm)", () => {
    const nw = tape(sectionPts(skin, arm, NATURAL_WAIST_Y)).girth;
    const om = tape(sectionPts(skin, arm, OMPHALION_Y)).girth;
    // ANSUR 1988 women natural / omphalion waist ratio 0.919 ± 0.043; the
    // legacy skin had 1.06 (natural waist 909 mm > omphalion 861 mm).
    console.log(`natural waist ${nw.toFixed(1)} mm, ratio ${(nw / om).toFixed(3)}`);
    assert.ok(nw / om < 1.0, `natural/omphalion ${nw / om}`);
    let best = Infinity, yBest = 0;
    for (let y = 0.93; y <= 1.2; y += 0.005) { const b = tape(sectionPts(skin, arm, y)).breadth; if (b < best) { best = b; yBest = y; } }
    console.log(`narrowest frontal breadth ${best.toFixed(1)} mm at y ${yBest.toFixed(3)}`);
    assert.ok(yBest > 1.0 && yBest < 1.1, `narrowest at ${yBest}`);
  });

  it("cinches the under-breast flanks: mid-flank breadth at 1.105-1.125 m is under 315 mm (was 329 mm)", () => {
    let best = 0, yBest = 0, g130 = 0;
    let mid = 0;
    for (let y = 1.08; y <= 1.14 + 1e-9; y += 0.005) {
      const t = tape(sectionPts(skin, arm, y));
      if (t.breadth > best) { best = t.breadth; yBest = y; }
      if (y >= 1.105 && y <= 1.125) mid = Math.max(mid, t.breadth);
      if (Math.abs(y - 1.13) < 0.003) g130 = t.girth;
    }
    console.log(`under-breast max breadth ${best.toFixed(1)} mm at y ${yBest.toFixed(3)}; mid-flank (1.105-1.125) ${mid.toFixed(1)}; underbust girth ${g130.toFixed(1)} mm`);
    // The side bulge peaked at 329 mm around y 1.12. The fold band (|x| < 12 cm,
    // y above 1.126) is left alone so the official-breast lift and the pec
    // seat stay (need < 17 mm, 0 folded faces). The mid-flank silhouette is
    // what read as the barrels under the breasts.
    assert.ok(mid < 315, `mid-flank breadth ${mid}`);
    assert.ok(g130 < 940, `underbust girth ${g130}`);
  });

  it("keeps the flanks ≥ external oblique + Lemon skin/subcut over the seated rib cage", () => {
    const rib = JSON.parse(readFileSync(join(here, "../../scripts/rib-profile-seated.json"), "utf8")) as { y0: number; dy: number; left: number[]; right: number[] };
    let worst = Infinity;
    for (let k = 0; k < rib.left.length; k++) {
      const yPacked = rib.y0 + k * rib.dy;
      const y = mapY(yPacked);
      if (y < 1.0 || y > 1.16) continue;
      const pts = sectionPts(skin, arm, y);
      const l = Math.max(...pts.map((p) => p[0])), r = Math.max(...pts.map((p) => -p[0]));
      if (rib.left[k]! > 0) worst = Math.min(worst, l - rib.left[k]!);
      if (rib.right[k]! > 0) worst = Math.min(worst, r - rib.right[k]!);
    }
    console.log(`min lateral skin-to-rib ${(worst * 1000).toFixed(1)} mm (floor ${(RIB_FLOOR_M * 1000).toFixed(1)})`);
    assert.ok(worst > RIB_FLOOR_M - 0.002, `lateral cover ${worst}`);
  });
});
