import { describe, it, before } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseMakeHumanSkin, type MakeHumanSkinData } from "./mh-skin.ts";
import { parseHraOrgans, type OrgansData, type OrgansMeta } from "./hra-organs.ts";
import { BREAST_TISSUE_ID_RE, CREASE_DEG, HUANG_BREAST_SKIN_M, armPinMask, breastTissuePoints, foldedFaces, wrapSkinOverOfficialBreast } from "./breast-envelope.ts";
import { GIRTH } from "./body.ts";

const here = dirname(fileURLToPath(import.meta.url));
const ab = (p: string) => {
  const b = readFileSync(join(here, p));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
};

/** Independent check: signed distance of p to the nearest skin vertex along that vertex normal (+ = outside). */
function outsideStats(skin: MakeHumanSkinData, pts: Float32Array) {
  const C = 0.01;
  const grid = new Map<string, number[]>();
  const n = skin.positions.length / 3;
  for (let i = 0; i < n; i++) {
    const k = `${Math.floor(skin.positions[i * 3]! / C)},${Math.floor(skin.positions[i * 3 + 1]! / C)},${Math.floor(skin.positions[i * 3 + 2]! / C)}`;
    (grid.get(k) ?? grid.set(k, []).get(k)!).push(i);
  }
  let out = 0, max = 0, thin = 0;
  for (let j = 0; j < pts.length / 3; j++) {
    const x = pts[j * 3]!, y = pts[j * 3 + 1]!, z = pts[j * 3 + 2]!;
    let best = -1, bd = Infinity;
    const cx = Math.floor(x / C), cy = Math.floor(y / C), cz = Math.floor(z / C);
    for (let r = 1; r <= 4 && best < 0; r++)
      for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) for (let c = -r; c <= r; c++)
        for (const i of grid.get(`${cx + a},${cy + b},${cz + c}`) ?? []) {
          const d = (skin.positions[i * 3]! - x) ** 2 + (skin.positions[i * 3 + 1]! - y) ** 2 + (skin.positions[i * 3 + 2]! - z) ** 2;
          if (d < bd) { bd = d; best = i; }
        }
    if (best < 0) continue;
    const d =
      (x - skin.positions[best * 3]!) * skin.normals[best * 3]! +
      (y - skin.positions[best * 3 + 1]!) * skin.normals[best * 3 + 1]! +
      (z - skin.positions[best * 3 + 2]!) * skin.normals[best * 3 + 2]!;
    if (d > 0) out++;
    if (d > -HUANG_BREAST_SKIN_M + 0.0003) thin++;
    max = Math.max(max, d);
  }
  const N = pts.length / 3;
  return { outFrac: out / N, thinFrac: thin / N, maxMm: max * 1000 };
}

function chestGirth(pos: Float32Array, y: number): number {
  const pts: [number, number][] = [];
  for (let i = 0; i < pos.length / 3; i++) {
    if (Math.abs(pos[i * 3 + 1]! - y) > 0.008 || Math.abs(pos[i * 3]!) > 0.19) continue;
    pts.push([pos[i * 3]!, pos[i * 3 + 2]!]);
  }
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: number[], a: number[], b: number[]) => (a[0]! - o[0]!) * (b[1]! - o[1]!) - (a[1]! - o[1]!) * (b[0]! - o[0]!);
  const half = (list: [number, number][]) => {
    const h: [number, number][] = [];
    for (const p of list) {
      while (h.length >= 2 && cross(h[h.length - 2]!, h[h.length - 1]!, p) <= 0) h.pop();
      h.push(p);
    }
    return h;
  };
  const hull = half(pts).slice(0, -1).concat(half([...pts].reverse()).slice(0, -1));
  let per = 0;
  for (let i = 0; i < hull.length; i++) per += Math.hypot(hull[(i + 1) % hull.length]![0] - hull[i]![0], hull[(i + 1) % hull.length]![1] - hull[i]![1]);
  return per;
}

describe("breast skin envelope over official HRA breast tissue", () => {
  let skin: MakeHumanSkinData;
  let fat: OrgansData;
  let wrapped: ReturnType<typeof wrapSkinOverOfficialBreast>;
  let tissue: Float32Array;
  before(() => {
    skin = parseMakeHumanSkin(ab("../../public/skin/female-ansur.bin"));
    fat = parseHraOrgans(ab("../../public/fat/fat.bin"), JSON.parse(readFileSync(join(here, "../../public/fat/fat.meta.json"), "utf8")) as OrgansMeta);
    tissue = breastTissuePoints(fat);
    wrapped = wrapSkinOverOfficialBreast(skin, fat);
  });

  it("uses only the official breast fat, glands and Cooper ligaments", () => {
    const ids = fat.catalog.filter((o) => BREAST_TISSUE_ID_RE.test(o.id)).map((o) => o.id).sort();
    assert.deepEqual(ids, ["breast_fat_l", "breast_fat_r", "mammary_l", "mammary_r", "suspensory_ligament_breast_l", "suspensory_ligament_breast_r"]);
    assert.equal(HUANG_BREAST_SKIN_M, 0.00145);
  });

  it("before: official breast fat poked through the skin (the pasted-on look)", () => {
    const s = outsideStats(skin, tissue);
    console.log(`raw MH skin: ${(s.outFrac * 100).toFixed(1)} % of breast tissue outside, max ${s.maxMm.toFixed(1)} mm`);
    assert.ok(s.outFrac > 0.1);
  });

  it("after: tissue is inside the skin, ≥ Huang 1.45 mm under it almost everywhere", () => {
    const s = outsideStats(wrapped.skin, tissue);
    console.log(`wrapped: ${(s.outFrac * 100).toFixed(2)} % outside, ${(s.thinFrac * 100).toFixed(2)} % under 1.15 mm, max ${s.maxMm.toFixed(2)} mm; lift max ${wrapped.stats.maxLiftMm.toFixed(1)} mm over ${wrapped.stats.movedVerts} verts`);
    // Residual: a few vertices on the steep under-curve, where MH chest
    // edges are 26–30 mm and the nearest skin vertex is a poor proxy for
    // the surface (measured 0.33 %, max 3.7 mm).
    assert.ok(s.outFrac < 0.005, `outside ${s.outFrac}`);
    assert.ok(s.thinFrac < 0.012, `thin ${s.thinFrac}`);
    assert.ok(s.maxMm < 4.0);
  });

  it("moves only the chest, by at most the measured protrusion + skin, and smoothly", () => {
    // Each pass lifts by at most what it measured (protrusion + Huang skin):
    // the first on the MakeHuman skin (measured 16.2 mm incl. the one-ring
    // charge; raw nearest-vertex protrusion 14.4 + 1.45), the second the
    // residual on the lifted surface; the summed lift is the measured total.
    const [first, ...rest] = wrapped.stats.passNeedMm;
    console.log(`pass needs ${wrapped.stats.passNeedMm.map((v) => v.toFixed(1)).join(" + ")} mm`);
    assert.ok(first! < 17, `first-pass need ${first}`);
    const bound = wrapped.stats.passNeedMm.reduce((a, b) => a + b, 0);
    assert.ok(wrapped.stats.maxLiftMm <= bound + 0.05 && rest.every((v) => v < 8), `lift ${wrapped.stats.maxLiftMm} vs measured ${wrapped.stats.passNeedMm}`);
    const n = skin.positions.length / 3;
    const arm = armPinMask(skin);
    for (let i = 0; i < n; i++) if (arm[i]) assert.equal(wrapped.lift[i], 0, `arm vertex ${i} lifted`);
    for (let i = 0; i < n; i++) {
      if (wrapped.lift[i]! < 1e-5) {
        for (let k = 0; k < 3; k++) assert.equal(wrapped.skin.positions[i * 3 + k], skin.positions[i * 3 + k]);
        continue;
      }
      const y = skin.positions[i * 3 + 1]!, z = skin.positions[i * 3 + 2]!, x = Math.abs(skin.positions[i * 3]!);
      // Official breast tissue reaches up under the clavicle and back into the axilla (axillary tail).
      assert.ok(y > 1.0 && y < 1.48 && x < 0.2 && z > -0.06, `lift outside the chest at vertex ${i} (${x.toFixed(3)},${y.toFixed(3)},${z.toFixed(3)})`);
    }
    // Smoothness as slope: lift change per metre of edge (MH chest edges are 10–30 mm).
    let worst = 0, worstShort = 0;
    const P = skin.positions;
    for (let t = 0; t < skin.indices.length; t += 3) {
      const tri = [skin.indices[t]!, skin.indices[t + 1]!, skin.indices[t + 2]!];
      for (let k = 0; k < 3; k++) {
        const a = tri[k]!, b = tri[(k + 1) % 3]!;
        const e = Math.hypot(P[a * 3]! - P[b * 3]!, P[a * 3 + 1]! - P[b * 3 + 1]!, P[a * 3 + 2]! - P[b * 3 + 2]!);
        const dl = Math.abs(wrapped.lift[a]! - wrapped.lift[b]!);
        if (e >= 0.003) worst = Math.max(worst, dl / e);
        else worstShort = Math.max(worstShort, dl);
      }
    }
    console.log(`max lift slope ${worst.toFixed(3)} on edges ≥ 3 mm; max step ${(worstShort * 1000).toFixed(2)} mm on the dense areola edges`);
    assert.ok(worst < 0.4, `slope ${worst}`);
    assert.ok(worstShort < 0.0008, `areola step ${worstShort}`);
  });

  it("adds at most 1.5 % to the tape chest girth (official volume, not a bigger bust)", () => {
    let best0 = 0, best1 = 0;
    for (let y = 1.15; y <= 1.28; y += 0.005) {
      best0 = Math.max(best0, chestGirth(skin.positions, y));
      best1 = Math.max(best1, chestGirth(wrapped.skin.positions, y));
    }
    // Slice hull incl. the arm-side vertices, so absolute values exceed ANSUR chest (946.9 mm); compare relative.
    console.log(`max chest slice girth ${(best0 * 1000).toFixed(0)} → ${(best1 * 1000).toFixed(0)} mm (ANSUR chest ${GIRTH.chestMm})`);
    assert.ok(best1 >= best0 - 1e-6);
    assert.ok((best1 - best0) / best0 < 0.015);
  });

  it("inframammary fold: no folded face (was 8, the dark jagged cut), none creased past CREASE_DEG", () => {
    const st = wrapped.stats.foldedFaces;
    console.log(`  folded faces ${st[0]} -> ${st[1]}, patch ${wrapped.stats.foldPatch} verts`);
    assert.ok(st[0] > 0);
    assert.equal(st[1], 0);
    assert.equal(foldedFaces(skin.positions, wrapped.skin.positions, wrapped.skin.indices).length, 0);
    const P = wrapped.skin.positions, I = wrapped.skin.indices, N = wrapped.skin.normals;
    let creased = 0;
    for (let f = 0; f < I.length; f += 3) {
      const a = I[f]! * 3, b = I[f + 1]! * 3, c = I[f + 2]! * 3;
      const ux = P[b]! - P[a]!, uy = P[b + 1]! - P[a + 1]!, uz = P[b + 2]! - P[a + 2]!, vx = P[c]! - P[a]!, vy = P[c + 1]! - P[a + 1]!, vz = P[c + 2]! - P[a + 2]!;
      let fx = uy * vz - uz * vy, fy = uz * vx - ux * vz, fz = ux * vy - uy * vx;
      const l = Math.hypot(fx, fy, fz) || 1; fx /= l; fy /= l; fz /= l;
      // The fold band under the breasts (the axillary MakeHuman creases at y 1.25 are not this).
      if (wrapped.lift[I[f]!]! < 1e-5 || P[a + 1]! > 1.16) continue;
      if ([a, b, c].some((k) => fx * N[k]! + fy * N[k + 1]! + fz * N[k + 2]! < Math.cos((CREASE_DEG * Math.PI) / 180))) creased++;
    }
    console.log(`  creased faces in the fold band: ${creased}`);
    assert.equal(creased, 0);
  });

  it("the fold untangle keeps the bust volume (< 2 % of what the lift added; the folded faces had counted twice)", () => {
    const vol = (Q: Float32Array, J: ArrayLike<number>) => { let v = 0; for (let f = 0; f < J.length; f += 3) { const a = J[f]! * 3, b = J[f + 1]! * 3, c = J[f + 2]! * 3; v += (Q[a]! * (Q[b + 1]! * Q[c + 2]! - Q[b + 2]! * Q[c + 1]!) - Q[a + 1]! * (Q[b]! * Q[c + 2]! - Q[b + 2]! * Q[c]!) + Q[a + 2]! * (Q[b]! * Q[c + 1]! - Q[b + 1]! * Q[c]!)) / 6; } return v; };
    const added = vol(wrapped.skin.positions, wrapped.skin.indices) - vol(skin.positions, skin.indices) - wrapped.stats.foldVolumeM3;
    console.log(`  lift added ${(added * 1e6).toFixed(0)} mL, fold untangle ${(wrapped.stats.foldVolumeM3 * 1e6).toFixed(1)} mL`);
    assert.ok(added > 0);
    assert.ok(Math.abs(wrapped.stats.foldVolumeM3) < 0.02 * added);
  });

  it("does not modify the input and keeps unit normals", () => {
    const again = parseMakeHumanSkin(ab("../../public/skin/female-ansur.bin"));
    assert.deepEqual(Array.from(skin.positions.subarray(0, 300)), Array.from(again.positions.subarray(0, 300)));
    for (let i = 0; i < wrapped.skin.normals.length; i += 3) {
      const l = Math.hypot(wrapped.skin.normals[i]!, wrapped.skin.normals[i + 1]!, wrapped.skin.normals[i + 2]!);
      assert.ok(Math.abs(l - 1) < 1e-3);
    }
  });
});
