/**
 * Map-last surface quality: inner layers must not jump outside the skin,
 * the trunk must not get sharper creases than the unmapped (abe8ffb) wrap,
 * and breast projection must stay within a few millimetres of that wrap.
 *
 * These would have caught c05f162: official breast fat poke-through grew
 * (right 14 → 48 mm) and the crest→jugular compress pancaked the bust.
 */
import { describe, it, before } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseMakeHumanSkin, type MakeHumanSkinData } from "./mh-skin.ts";
import { parseHraOrgans, type OrgansMeta } from "./hra-organs.ts";
import { wrapSkinOverOfficialBreast, BREAST_TISSUE_ID_RE } from "./breast-envelope.ts";
import { fairHipStep } from "./hip-fairing.ts";
import { applyDisplayVerticalRemap, mapY } from "./vertical-remap.ts";
import { decodeBodyPartsMuscles, type MusclesMeta } from "./bp3d-muscles.ts";
import { buildSkinSurfaceIndex, signedSkinDistance } from "./skin-surface-distance.ts";

const here = dirname(fileURLToPath(import.meta.url));
const ab = (p: string) => { const b = readFileSync(join(here, p)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); };

function armKeep(s: MakeHumanSkinData) {
  return (i: number) => {
    let w = 0;
    for (let k = 0; k < 4; k++) {
      const idx = s.skinIndex[i * 4 + k]!;
      if (idx >= 5 && idx <= 10) w += s.skinWeight[i * 4 + k]!;
    }
    return w < 0.25;
  };
}

function trunkDihedralP99(
  pos: Float32Array,
  skin: MakeHumanSkinData,
  y0: number,
  y1: number,
  opts?: { yFrom?: Float32Array; zMax?: number },
) {
  const keep = armKeep(skin);
  const I = skin.indices;
  const yPos = opts?.yFrom ?? pos;
  const edges = new Map<string, number[]>();
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t]!, b = I[t + 1]!, c = I[t + 2]!;
    for (const [i, j] of [[a, b], [b, c], [c, a]] as [number, number][]) {
      const k = Math.min(i, j) + ":" + Math.max(i, j);
      let L = edges.get(k);
      if (!L) edges.set(k, (L = []));
      L.push(t);
    }
  }
  const fn = (t: number) => {
    const a = I[t]! * 3, b = I[t + 1]! * 3, c = I[t + 2]! * 3;
    const ax = pos[a]!, ay = pos[a + 1]!, az = pos[a + 2]!;
    const bx = pos[b]!, by = pos[b + 1]!, bz = pos[b + 2]!;
    const cx = pos[c]!, cy = pos[c + 1]!, cz = pos[c + 2]!;
    const nx = (by - ay) * (cz - az) - (bz - az) * (cy - ay);
    const ny = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
    const nz = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    const l = Math.hypot(nx, ny, nz) || 1;
    return [nx / l, ny / l, nz / l] as const;
  };
  const deg: number[] = [];
  for (const [k, ts] of edges) {
    if (ts.length !== 2) continue;
    const [i, j] = k.split(":").map(Number) as [number, number];
    if (!keep(i) || !keep(j)) continue;
    const y = 0.5 * (yPos[i * 3 + 1]! + yPos[j * 3 + 1]!);
    if (y < y0 || y > y1) continue;
    if (opts?.zMax != null) {
      const z = 0.5 * (yPos[i * 3 + 2]! + yPos[j * 3 + 2]!);
      if (z > opts.zMax) continue;
    }
    const n1 = fn(ts[0]!), n2 = fn(ts[1]!);
    const dot = Math.min(1, Math.max(-1, n1[0] * n2[0] + n1[1] * n2[1] + n1[2] * n2[2]));
    deg.push(Math.acos(dot) * (180 / Math.PI));
  }
  deg.sort((a, b) => a - b);
  const at = (p: number) => deg[Math.min(deg.length - 1, Math.floor((p / 100) * deg.length))] ?? 0;
  return { n: deg.length, p99: at(99), p999: at(99.9), max: deg[deg.length - 1] ?? 0 };
}

function skinBust(pos: Float32Array, skin: MakeHumanSkinData) {
  const keep = armKeep(skin);
  let zmax = -Infinity, yAt = 0;
  const n = pos.length / 3;
  for (let i = 0; i < n; i++) {
    if (!keep(i)) continue;
    const y = pos[i * 3 + 1]!;
    if (y < 1.08 || y > 1.28) continue;
    if (Math.abs(pos[i * 3]!) < 0.02) continue;
    const z = pos[i * 3 + 2]!;
    if (z > zmax) { zmax = z; yAt = y; }
  }
  let sternum = 0, ns = 0;
  for (let i = 0; i < n; i++) {
    if (!keep(i)) continue;
    if (Math.abs(pos[i * 3 + 1]! - yAt) > 0.01) continue;
    if (Math.abs(pos[i * 3]!) < 0.03 && pos[i * 3 + 2]! > 0) { sternum += pos[i * 3 + 2]!; ns++; }
  }
  return { zmax, yAt, protrusion: zmax - (ns ? sternum / ns : 0) };
}

/** Fat verts of the anterior torso whose closest skin hit is local (< 40 mm). */
function fatOutsideMm(pos: Float32Array, catalog: readonly { v0: number; verts: number; id?: string }[], skin: MakeHumanSkinData, idRe: RegExp) {
  const index = buildSkinSurfaceIndex(skin, armKeep(skin));
  let maxD = -Infinity, nOut = 0, n = 0;
  for (const c of catalog) {
    const id = c.id ?? "";
    if (!idRe.test(id)) continue;
    for (let i = c.v0; i < c.v0 + c.verts; i++) {
      const x = pos[i * 3]!, y = pos[i * 3 + 1]!, z = pos[i * 3 + 2]!;
      // Anterior abdomen + bust plate, excluding the axillary tail (y>~1.30)
      // where a far skin hit can look like a 30–40 mm miss.
      if (z < 0.02 || y < 0.92 || y > 1.26 || Math.abs(x) > 0.14) continue;
      const h = signedSkinDistance(index, x, y, z, 4);
      if (!h) continue;
      n++;
      if (h.d > maxD) maxD = h.d;
      if (h.d > 0.0005) nOut++;
    }
  }
  return { n, nOut, maxMm: maxD * 1000 };
}


/** Front (max z) or back (min z) mid-sagittal contour at a station y, from edge–plane hits with |x| ≤ xCap. */
function sagittalZ(pos: Float32Array, skin: MakeHumanSkinData, y: number, front: boolean, xCap = 0.05): number | null {
  const I = skin.indices;
  let best: number | null = null;
  for (let t = 0; t < I.length; t += 3) {
    for (let e = 0; e < 3; e++) {
      const a = I[t + e]!, b = I[t + (e + 1) % 3]!;
      const ya = pos[a * 3 + 1]!, yb = pos[b * 3 + 1]!;
      if ((ya - y) * (yb - y) > 0 || ya === yb) continue;
      const u = (y - ya) / (yb - ya);
      const x = pos[a * 3]! + u * (pos[b * 3]! - pos[a * 3]!);
      if (Math.abs(x) > xCap) continue;
      const z = pos[a * 3 + 2]! + u * (pos[b * 3 + 2]! - pos[a * 3 + 2]!);
      if (best == null || (front ? z > best : z < best)) best = z;
    }
  }
  return best;
}

function sagittalDevMm(before: Float32Array, after: Float32Array, skin: MakeHumanSkinData, y0: number, y1: number) {
  let maxF = 0, maxB = 0, yF = y0, yB = y0, n = 0;
  for (let y = y0; y <= y1 + 1e-9; y += 0.002) {
    const zfB = sagittalZ(before, skin, y, true);
    const zfA = sagittalZ(after, skin, mapY(y), true);
    const zbB = sagittalZ(before, skin, y, false);
    const zbA = sagittalZ(after, skin, mapY(y), false);
    if (zfB != null && zfA != null) {
      const d = Math.abs(zfA - zfB);
      if (d > maxF) { maxF = d; yF = y; }
      n++;
    }
    if (zbB != null && zbA != null) {
      const d = Math.abs(zbA - zbB);
      if (d > maxB) { maxB = d; yB = y; }
    }
  }
  return { maxFrontMm: maxF * 1000, maxBackMm: maxB * 1000, yFront: yF, yBack: yB, n };
}

describe("map-last surface (soft tissue, smoothness, breast)", () => {
  let beforeSkin: MakeHumanSkinData;
  let afterSkin: MakeHumanSkinData;
  let fatBefore: Float32Array;
  let fatAfter: Float32Array;
  let fatCatalog: readonly { v0: number; verts: number; id?: string }[];

  before(async () => {
    const raw = parseMakeHumanSkin(ab("../../public/skin/female-ansur.bin"));
    const fat = parseHraOrgans(ab("../../public/fat/fat.bin"), JSON.parse(readFileSync(join(here, "../../public/fat/fat.meta.json"), "utf8")) as OrgansMeta);
    const wrapped = fairHipStep(wrapSkinOverOfficialBreast(raw, fat).skin).skin;
    fatCatalog = fat.catalog;
    fatBefore = fat.positions.slice();
    beforeSkin = {
      ...wrapped,
      positions: wrapped.positions.slice(),
      normals: wrapped.normals.slice(),
    };
    afterSkin = wrapped;
    fatAfter = fat.positions; // remapped in place with the display fat buffer
    const muscles = await decodeBodyPartsMuscles(ab("../../public/muscles/muscles.bin"), JSON.parse(readFileSync(join(here, "../../public/muscles/muscles.meta.json"), "utf8")) as MusclesMeta);
    applyDisplayVerticalRemap({
      skin: afterSkin,
      meshes: [
        { positions: fatAfter, catalog: fat.catalog, ymin: fat.ymin, ymax: fat.ymax, cinch: true },
        { positions: muscles.positions, catalog: muscles.catalog, ymin: muscles.ymin, ymax: muscles.ymax, kind: "muscles" },
      ],
    });
  });

  it("keeps official fat / breast tissue within 0.5 mm of the skin after map-last (no new poke-through vs the wrap)", () => {
    const bB = fatOutsideMm(fatBefore, fatCatalog, beforeSkin, BREAST_TISSUE_ID_RE);
    const aB = fatOutsideMm(fatAfter, fatCatalog, afterSkin, BREAST_TISSUE_ID_RE);
    const bA = fatOutsideMm(fatBefore, fatCatalog, beforeSkin, /^subcutaneous_abdominal_fat$/);
    const aA = fatOutsideMm(fatAfter, fatCatalog, afterSkin, /^subcutaneous_abdominal_fat$/);
    console.log(`breast tissue plate: before n=${bB.n} out=${bB.nOut} max=${bB.maxMm.toFixed(2)} mm; after n=${aB.n} out=${aB.nOut} max=${aB.maxMm.toFixed(2)} mm`);
    console.log(`abdominal fat plate: before n=${bA.n} out=${bA.nOut} max=${bA.maxMm.toFixed(2)} mm; after n=${aA.n} out=${aA.nOut} max=${aA.maxMm.toFixed(2)} mm`);
    // Official breast / gland / Cooper tissue on the bust plate: 0.5 mm cap.
    // This is what c05f162 broke (right breast fat 14 → 48 mm).
    assert.ok(aB.maxMm <= 0.5, `breast tissue max outside ${aB.maxMm.toFixed(2)} mm > 0.5 mm`);
    // Subcutaneous abdominal fat already has ~1 mm leftovers on the wrap;
    // map-last must not grow them by more than 0.5 mm and must stay < 2 mm.
    assert.ok(aA.maxMm <= Math.max(bA.maxMm, 0) + 0.5, `abdominal fat grew ${bA.maxMm.toFixed(2)} → ${aA.maxMm.toFixed(2)} mm`);
    assert.ok(aA.maxMm <= 2, `abdominal fat max outside ${aA.maxMm.toFixed(2)} mm`);
  });

  it("abdomen–bust dihedral p99 stays within 3° of the unmapped wrap (abe8ffb p99 was 42.8° in y 1.00–1.20)", () => {
    // X is the unmapped-wrap p99 in the band that showed the hard under-breast
    // ridge and abdominal step (not the pre-existing groin crease at y ~0.86).
    // abe8ffb is 42.8°; allow +3° for the raised midriff.
    const b = trunkDihedralP99(beforeSkin.positions, beforeSkin, 1.00, 1.20);
    const a = trunkDihedralP99(afterSkin.positions, afterSkin, 1.00, 1.20);
    console.log(`abdomen-bust dihedral y 1.00-1.20: before p99=${b.p99.toFixed(2)} p999=${b.p999.toFixed(2)}; after p99=${a.p99.toFixed(2)} p999=${a.p999.toFixed(2)}`);
    assert.ok(a.p99 <= b.p99 + 3, `p99 ${a.p99.toFixed(2)}° > before ${b.p99.toFixed(2)}° + 3`);
  });

  it("belly (y 0.90–1.10) and buttock dihedral p99 stay within 3° of the unmapped wrap", () => {
    // Same edges on before/after: select by the mapped (display) y so we
    // compare the stations the side view actually shows, not a shifted band.
    const sel = afterSkin.positions;
    const bBelly = trunkDihedralP99(beforeSkin.positions, beforeSkin, 0.90, 1.10, { yFrom: sel });
    const aBelly = trunkDihedralP99(afterSkin.positions, afterSkin, 0.90, 1.10);
    const bButt = trunkDihedralP99(beforeSkin.positions, beforeSkin, 0.80, 0.96, { yFrom: sel, zMax: -0.02 });
    const aButt = trunkDihedralP99(afterSkin.positions, afterSkin, 0.80, 0.96, { zMax: -0.02 });
    console.log(`belly y 0.90-1.10 dihedral: before p99=${bBelly.p99.toFixed(2)} p999=${bBelly.p999.toFixed(2)} n=${bBelly.n}; after p99=${aBelly.p99.toFixed(2)} p999=${aBelly.p999.toFixed(2)}`);
    console.log(`buttock y 0.80-0.96 z<-0.02 dihedral: before p99=${bButt.p99.toFixed(2)} p999=${bButt.p999.toFixed(2)} n=${bButt.n}; after p99=${aButt.p99.toFixed(2)} p999=${aButt.p999.toFixed(2)}`);
    assert.ok(aBelly.p99 <= bBelly.p99 + 3, `belly p99 ${aBelly.p99.toFixed(2)}° > before ${bBelly.p99.toFixed(2)}° + 3`);
    assert.ok(aButt.p99 <= bButt.p99 + 3, `buttock p99 ${aButt.p99.toFixed(2)}° > before ${bButt.p99.toFixed(2)}° + 3`);
  });

  it("breast projection (bust-point z and nipple protrusion) stays within 3 mm of the unmapped wrap", () => {
    const b = skinBust(beforeSkin.positions, beforeSkin);
    const a = skinBust(afterSkin.positions, afterSkin);
    console.log(`bust: before z=${(b.zmax * 1000).toFixed(2)} prot=${(b.protrusion * 1000).toFixed(2)} y=${b.yAt.toFixed(3)}; after z=${(a.zmax * 1000).toFixed(2)} prot=${(a.protrusion * 1000).toFixed(2)} y=${a.yAt.toFixed(3)}`);
    assert.ok(Math.abs(a.zmax - b.zmax) < 0.003, `zmax Δ ${((a.zmax - b.zmax) * 1000).toFixed(2)} mm`);
    assert.ok(Math.abs(a.protrusion - b.protrusion) < 0.003, `protrusion Δ ${((a.protrusion - b.protrusion) * 1000).toFixed(2)} mm`);
  });

  it("sagittal contour after map tracks the unmapped contour reparameterised by mapY (front and back, y 0.85–1.15)", () => {
    // z_after(mapY(y)) ≈ z_before(y). The cinch is x-only, so a large
    // front error would mean the y-displacement still has a kink, not a
    // z pull. Cap is 4 mm; the number below is measured on this fixture.
    const e = sagittalDevMm(beforeSkin.positions, afterSkin.positions, afterSkin, 0.85, 1.15);
    console.log(`sagittal y 0.85-1.15: front max ${e.maxFrontMm.toFixed(2)} mm at unmapped y=${e.yFront.toFixed(3)}; back max ${e.maxBackMm.toFixed(2)} mm at y=${e.yBack.toFixed(3)} n=${e.n}`);
    assert.ok(e.maxFrontMm <= 4, `front contour Δ ${e.maxFrontMm.toFixed(2)} mm > 4 mm at y ${e.yFront.toFixed(3)}`);
    assert.ok(e.maxBackMm <= 4, `back contour Δ ${e.maxBackMm.toFixed(2)} mm > 4 mm at y ${e.yBack.toFixed(3)}`);
  });

  it("map-last + cinch does not change vertex z (cinch is x-only; smoothed dz stays 0)", () => {
    let maxDz = 0, n = 0;
    const keep = armKeep(afterSkin);
    for (let i = 0; i < beforeSkin.positions.length; i += 3) {
      if (!keep(i / 3)) continue;
      const dz = Math.abs(afterSkin.positions[i + 2]! - beforeSkin.positions[i + 2]!);
      if (dz > maxDz) maxDz = dz;
      n++;
    }
    console.log(`max |Δz| over trunk verts ${ (maxDz * 1000).toFixed(4) } mm n=${n}`);
    assert.ok(maxDz < 1e-6, `cinch/smooth changed z by ${(maxDz * 1000).toFixed(3)} mm`);
  });
});
