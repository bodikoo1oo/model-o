/**
 * ANSUR II female head dimensions vs the packed BPS1 skull and the MH skin.
 * Living (caliper/tape) means are from the public working data, n=1986,
 * Gordon et al. 2014, NATICK/TR-15/007. Bony values are expected to sit
 * inside the skin by the cited De Greef 2006 margins; IPD is the
 * lacrimal–zygomatic rim midpoint (official unclamped ≈ 60.7 mm).
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ANSUR_HEAD, ANSUR_IPD_MM, GIRTH } from "./body.ts";
import { parseBodyPartsSkeleton, type SkeletonMeta } from "./bp3d-bones.ts";
import { parseMakeHumanSkin } from "./mh-skin.ts";
import { orbitRimMidX } from "./hra-eye-seat.ts";

const here = dirname(fileURLToPath(import.meta.url));

function vertsNamed(
  positions: Float32Array,
  catalog: { english: string; v0: number; verts: number }[],
  pred: (n: string) => boolean,
): number[] {
  const acc: number[] = [];
  for (const b of catalog) {
    if (!pred(b.english.toLowerCase())) continue;
    for (let i = 0; i < b.verts; i++) {
      const s = (b.v0 + i) * 3;
      acc.push(positions[s], positions[s + 1], positions[s + 2]);
    }
  }
  return acc;
}

function breadth(arr: number[]): number {
  let xmin = Infinity, xmax = -Infinity;
  for (let i = 0; i < arr.length; i += 3) {
    if (arr[i] < xmin) xmin = arr[i];
    if (arr[i] > xmax) xmax = arr[i];
  }
  return (xmax - xmin) * 1000;
}

function midMaxZ(arr: number[], y0: number, y1: number, half = 0.006, zmin = 0.05): [number, number, number] | null {
  let best: [number, number, number] | null = null;
  for (let i = 0; i < arr.length; i += 3) {
    if (Math.abs(arr[i]) > half || arr[i + 1] < y0 || arr[i + 1] > y1 || arr[i + 2] < zmin) continue;
    if (!best || arr[i + 2] > best[2]) best = [arr[i], arr[i + 1], arr[i + 2]];
  }
  return best;
}

function midMinZ(arr: number[], y0: number, y1: number, half = 0.015): [number, number, number] | null {
  let best: [number, number, number] | null = null;
  for (let i = 0; i < arr.length; i += 3) {
    if (Math.abs(arr[i]) > half || arr[i + 1] < y0 || arr[i + 1] > y1) continue;
    if (!best || arr[i + 2] < best[2]) best = [arr[i], arr[i + 1], arr[i + 2]];
  }
  return best;
}

function midMinY(arr: number[], y0: number, y1: number, half = 0.01, zmin = 0.08): [number, number, number] | null {
  let best: [number, number, number] | null = null;
  for (let i = 0; i < arr.length; i += 3) {
    if (Math.abs(arr[i]) > half || arr[i + 1] < y0 || arr[i + 1] > y1 || arr[i + 2] < zmin) continue;
    if (!best || arr[i + 1] < best[1]) best = [arr[i], arr[i + 1], arr[i + 2]];
  }
  return best;
}

/** Convex-hull tape girth of a horizontal vertex band, millimetres. */
function tapeGirthMm(positions: Float32Array, y: number, band = 0.008, pred?: (x: number, yy: number, z: number) => boolean): number {
  const pts: [number, number][] = [];
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i], yy = positions[i + 1], z = positions[i + 2];
    if (Math.abs(yy - y) > band) continue;
    if (pred && !pred(x, yy, z)) continue;
    pts.push([x, z]);
  }
  if (pts.length < 4) return 0;
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: [number, number], a: [number, number], b: [number, number]) =>
    (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: [number, number][] = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper: [number, number][] = [];
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  const hull = lower.slice(0, -1).concat(upper.slice(0, -1));
  if (hull.length < 2) return 0;
  let per = 0;
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i], b = hull[(i + 1) % hull.length];
    per += Math.hypot(a[0] - b[0], a[1] - b[1]);
  }
  return per * 1000;
}

describe("ANSUR II female head dimensions on packed skull and MH skin", () => {
  const raw = readFileSync(join(here, "../../public/bones/skeleton.bin"));
  const meta = JSON.parse(readFileSync(join(here, "../../public/bones/skeleton.meta.json"), "utf8")) as SkeletonMeta;
  const bones = parseBodyPartsSkeleton(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength), meta);
  const sRaw = readFileSync(join(here, "../../public/skin/female-ansur.bin"));
  const skin = parseMakeHumanSkin(sRaw.buffer.slice(sRaw.byteOffset, sRaw.byteOffset + sRaw.byteLength));

  const vault = vertsNamed(bones.positions, bones.catalog, (n) =>
    n.includes("parietal") || n.includes("occipital") || n.includes("frontal bone") || n.includes("temporal bone"));
  const zygomatic = vertsNamed(bones.positions, bones.catalog, (n) => n.includes("zygomatic"));
  const frontal = vertsNamed(bones.positions, bones.catalog, (n) => n.includes("frontal bone"));
  const occipital = vertsNamed(bones.positions, bones.catalog, (n) => n.includes("occipital"));
  const mandible = vertsNamed(bones.positions, bones.catalog, (n) => n.includes("mandible"));
  const nasal = vertsNamed(bones.positions, bones.catalog, (n) => n.includes("nasal bone"));

  // Head breadth: vault above the ears (euryon).
  const euryon: number[] = [];
  for (let i = 0; i < vault.length; i += 3) {
    if (vault[i + 1] >= 1.502) euryon.push(vault[i], vault[i + 1], vault[i + 2]);
  }
  const skullBreadth = breadth(euryon.length ? euryon : vault);
  const skullBizyg = breadth(zygomatic);
  const glabella = midMaxZ(frontal, 1.52, 1.58);
  const opistho = midMinZ(occipital, 1.50, 1.62);
  const skullLength = glabella && opistho ? (glabella[2] - opistho[2]) * 1000 : 0;
  const menton = midMinY(mandible, 1.40, 1.48);
  // Sellion: most posterior point of the *anterior* midline nasal root.
  const sellionPool = nasal.concat(frontal);
  const sellion = midMinZ(
    (() => {
      const acc: number[] = [];
      for (let i = 0; i < sellionPool.length; i += 3) {
        if (Math.abs(sellionPool[i]) > 0.008) continue;
        if (sellionPool[i + 1] < 1.50 || sellionPool[i + 1] > 1.55) continue;
        if (sellionPool[i + 2] < 0.10) continue;
        acc.push(sellionPool[i], sellionPool[i + 1], sellionPool[i + 2]);
      }
      return acc;
    })(),
    1.50,
    1.55,
    0.008,
  );
  const skullMS = menton && sellion ? (sellion[1] - menton[1]) * 1000 : 0;
  const leftX = orbitRimMidX(bones, "left");
  const rightX = orbitRimMidX(bones, "right");
  const skullIpd = leftX != null && rightX != null ? Math.abs(leftX - rightX) * 1000 : 0;

  it("records a whole-head AP seat, not a 0.55× head scale", () => {
    const seat = meta.regional_fit?.head_ap_seat;
    assert.ok(seat, "head_ap_seat missing from skeleton.meta.json");
    assert.ok(seat.dz_mm < -15 && seat.dz_mm > -40, `unexpected head AP seat ${seat.dz_mm} mm`);
  });

  it("keeps the bony vault, bizygomatic breadth, head length and IPD near ANSUR II female means", () => {
    // Vault breadth is a bony euryon-euryon; living head breadth is a few mm larger.
    assert.ok(Math.abs(skullBreadth - ANSUR_HEAD.breadthMm) < 10,
      `skull head breadth ${skullBreadth.toFixed(1)} vs ANSUR ${ANSUR_HEAD.breadthMm}`);
    // Living bizygomatic includes cheek soft tissue (De Greef suborbital 9.4 mm
    // is an anterior depth, not used as a lateral target). Bony zygion-zygion
    // of stature-scaled TARO is ~122 mm.
    assert.ok(skullBizyg > 115 && skullBizyg < ANSUR_HEAD.bizygomaticBreadthMm,
      `skull bizygomatic ${skullBizyg.toFixed(1)} vs ANSUR ${ANSUR_HEAD.bizygomaticBreadthMm}`);
    // Bony glabella-to-opisthocranion plus De Greef glabella 5.1 mm and
    // frontal-eminence 3.9 mm (the cited front/back scalp-adjacent depths)
    // should recover the living head length.
    const livingFromBone = skullLength + 5.1 + 3.9;
    assert.ok(Math.abs(livingFromBone - ANSUR_HEAD.lengthMm) < 10,
      `skull head length ${skullLength.toFixed(1)} + margins ${livingFromBone.toFixed(1)} vs ANSUR ${ANSUR_HEAD.lengthMm}`);
    assert.ok(Math.abs(skullIpd - ANSUR_IPD_MM) < 5,
      `skull rim-mid IPD ${skullIpd.toFixed(1)} vs ANSUR ${ANSUR_IPD_MM}`);
    assert.ok(skullMS > 95 && skullMS < 125,
      `skull menton-sellion ${skullMS.toFixed(1)} vs ANSUR ${ANSUR_HEAD.mentonSellionMm}`);
    console.log(
      `skull  breadth ${skullBreadth.toFixed(1)}  bizygomatic ${skullBizyg.toFixed(1)}  ` +
        `length ${skullLength.toFixed(1)} ( +9.0 mm margins = ${livingFromBone.toFixed(1)} )  ` +
        `menton-sellion ${skullMS.toFixed(1)}  IPD ${skullIpd.toFixed(1)}  ` +
        `ANSUR ${ANSUR_HEAD.breadthMm}/${ANSUR_HEAD.bizygomaticBreadthMm}/${ANSUR_HEAD.lengthMm}/` +
        `${ANSUR_HEAD.mentonSellionMm}/${ANSUR_IPD_MM}`,
    );
  });

  it("keeps the MH skin head length, breadth, mid-face width and neck tape near ANSUR", () => {
    const sp = skin.positions;
    // Head breadth above the pinna (y ≥ 1.54).
    const aboveEar: number[] = [];
    for (let i = 0; i < sp.length; i += 3) {
      if (sp[i + 1] >= 1.54 && sp[i + 1] <= 1.62) aboveEar.push(sp[i], sp[i + 1], sp[i + 2]);
    }
    const skinBreadth = breadth(aboveEar);
    // Zygion band, excluding the pinna (z ≥ 0.06 m).
    const cheek: number[] = [];
    for (let i = 0; i < sp.length; i += 3) {
      if (sp[i + 1] >= 1.47 && sp[i + 1] <= 1.51 && sp[i + 2] >= 0.06) cheek.push(sp[i], sp[i + 1], sp[i + 2]);
    }
    const skinBizyg = breadth(cheek);
    const skinG = midMaxZ(Array.from(sp), 1.53, 1.58, 0.006, 0.08);
    const skinO = midMinZ(Array.from(sp), 1.50, 1.62, 0.015);
    const skinLength = skinG && skinO ? (skinG[2] - skinO[2]) * 1000 : 0;
    // Neck tape just below the packed thyroid cartilage (y = 1.392).
    const neck = tapeGirthMm(sp, 1.392, 0.006, (x, yy) => Math.abs(x) < 0.12 && yy >= 1.33 && yy <= 1.46);
    assert.ok(Math.abs(skinBreadth - ANSUR_HEAD.breadthMm) < 12,
      `skin head breadth ${skinBreadth.toFixed(1)} vs ANSUR ${ANSUR_HEAD.breadthMm}`);
    assert.ok(Math.abs(skinBizyg - ANSUR_HEAD.bizygomaticBreadthMm) < 12,
      `skin bizygomatic ${skinBizyg.toFixed(1)} vs ANSUR ${ANSUR_HEAD.bizygomaticBreadthMm}`);
    assert.ok(Math.abs(skinLength - ANSUR_HEAD.lengthMm) < 10,
      `skin head length ${skinLength.toFixed(1)} vs ANSUR ${ANSUR_HEAD.lengthMm}`);
    assert.ok(Math.abs(neck - GIRTH.neckMm) < 15,
      `skin neck tape ${neck.toFixed(1)} vs ANSUR ${GIRTH.neckMm}`);
    console.log(
      `skin   breadth ${skinBreadth.toFixed(1)}  bizygomatic ${skinBizyg.toFixed(1)}  ` +
        `length ${skinLength.toFixed(1)}  neck ${neck.toFixed(1)}  ` +
        `ANSUR ${ANSUR_HEAD.breadthMm}/${ANSUR_HEAD.bizygomaticBreadthMm}/${ANSUR_HEAD.lengthMm}/${GIRTH.neckMm}`,
    );
  });
});
