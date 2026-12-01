import { describe, it, before } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseMakeHumanSkin, type MakeHumanSkinData } from "./mh-skin.ts";
import { fairHipStep, hipFairWeight, HIP_FAIR_BAND } from "./hip-fairing.ts";
import { GIRTH, BUTTOCK_HEIGHT_MM } from "./body.ts";

const here = dirname(fileURLToPath(import.meta.url));
const ab = (p: string) => {
  const b = readFileSync(join(here, p));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
};

// Station heights exactly as scripts/build-mh-skin.py computes them
// (Delava segment lengths scaled to ANSUR stature).
const S = 1.62843 / 1.735;
const seg = (mm: number) => (mm * S) / 1000;
const HIP_Y = 0.06275 + seg(432.3) + seg(368.5);
const STATION = {
  waist: HIP_Y + seg(181.5),
  hips: HIP_Y + seg(181.5) * 0.18,
  /** ANSUR II women buttock height (posterior buttock prominence), BUTTOCK_HEIGHT in the script. */
  buttock: BUTTOCK_HEIGHT_MM / 1000,
  thigh: HIP_Y - seg(368.5) * 0.15,
};

function armMask(skin: MakeHumanSkinData) {
  const n = skin.positions.length / 3;
  const m = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    let w = 0;
    for (let k = 0; k < 4; k++) if ([5, 6, 7, 8, 9, 10].includes(skin.skinIndex[i * 4 + k]!)) w += skin.skinWeight[i * 4 + k]!;
    if (w > 0.2) m[i] = 1;
  }
  return m;
}

/** Plane-section segments of the non-arm skin at height y, as [x1,z1,x2,z2]. */
function section(skin: MakeHumanSkinData, arm: Uint8Array, y: number, xSign = 0): number[][] {
  const P = skin.positions, I = skin.indices;
  const out: number[][] = [];
  for (let t = 0; t < I.length; t += 3) {
    const v = [I[t]!, I[t + 1]!, I[t + 2]!];
    if (v.some((q) => arm[q])) continue;
    const p: number[][] = [];
    for (let e = 0; e < 3; e++) {
      const a = v[e]!, c = v[(e + 1) % 3]!;
      const ya = P[a * 3 + 1]!, yc = P[c * 3 + 1]!;
      if ((ya - y) * (yc - y) > 0 || ya === yc) continue;
      const f = (y - ya) / (yc - ya);
      p.push([P[a * 3]! + f * (P[c * 3]! - P[a * 3]!), P[a * 3 + 2]! + f * (P[c * 3 + 2]! - P[a * 3 + 2]!)]);
    }
    if (p.length >= 2 && (!xSign || (p[0]![0]! * xSign > 0 && p[1]![0]! * xSign > 0))) out.push([...p[0]!, ...p[1]!]);
  }
  return out;
}

/** Tape girth: convex hull perimeter of the section (as the build script measures). */
function girth(segs: number[][]): number {
  const pts = segs.flatMap((s) => [[s[0]!, s[1]!], [s[2]!, s[3]!]]).sort((a, b) => a[0]! - b[0]! || a[1]! - b[1]!);
  const cr = (o: number[], a: number[], b: number[]) => (a[0]! - o[0]!) * (b[1]! - o[1]!) - (a[1]! - o[1]!) * (b[0]! - o[0]!);
  const half = (l: number[][]) => {
    const h: number[][] = [];
    for (const q of l) {
      while (h.length >= 2 && cr(h[h.length - 2]!, h[h.length - 1]!, q) <= 0) h.pop();
      h.push(q);
    }
    return h;
  };
  const hull = half(pts).slice(0, -1).concat(half([...pts].reverse()).slice(0, -1));
  let per = 0;
  for (let i = 0; i < hull.length; i++) per += Math.hypot(hull[(i + 1) % hull.length]![0]! - hull[i]![0]!, hull[(i + 1) % hull.length]![1]! - hull[i]![1]!);
  return per;
}

/** Farthest section hit along a horizontal ray from (0, 0.01) at angle th from +z. */
function radius(segs: number[][], th: number): number {
  const dx = Math.sin(th), dz = Math.cos(th), cz = 0.01;
  let best = 0;
  for (const [x1, z1, x2, z2] of segs) {
    const ex = x2! - x1!, ez = z2! - z1!;
    const den = dx * ez - dz * ex;
    if (Math.abs(den) < 1e-12) continue;
    const t = (x1! * ez - (z1! - cz) * ex) / den;
    const u = (x1! * dz - (z1! - cz) * dx) / den;
    if (t > 0 && u >= 0 && u <= 1) best = Math.max(best, t);
  }
  return best;
}

/** Worst radial kink (second difference of r(y) over 1 cm sections), flanks 30–150°, in mm.
 *  A step reads as a kink; a smooth slope (the lumbar curve) does not. */
function worstKink(skin: MakeHumanSkinData, arm: Uint8Array, y0 = 0.875, y1 = 0.955) {
  const ys: number[] = [];
  for (let y = y0; y <= y1 + 1e-9; y += 0.01) ys.push(y);
  const secs = ys.map((y) => section(skin, arm, y));
  let worst = 0;
  for (let deg = 30; deg <= 150; deg += 15) {
    const th = (deg * Math.PI) / 180;
    const r = secs.map((s) => radius(s, th) * 1000);
    for (let i = 1; i < r.length - 1; i++) worst = Math.max(worst, Math.abs(r[i + 1]! - 2 * r[i]! + r[i - 1]!));
  }
  return worst;
}

describe("hip flank fairing", () => {
  let skin: MakeHumanSkinData;
  let faired: ReturnType<typeof fairHipStep>;
  let arm: Uint8Array;
  before(() => {
    skin = parseMakeHumanSkin(ab("../../public/skin/female-ansur.bin"));
    arm = armMask(skin);
    faired = fairHipStep(skin);
  });

  // The rebuilt asset (full-section buttock tape, continuous field weights, no
  // posterior fin clamp; scripts/build-mh-skin.py) has no iliac step any more
  // (was 20.6 mm). The display-time fairing stays as a guard and must keep it so.
  it("has no radial step at the iliac level in the asset or after fairing (r(y) kink < 7 mm)", () => {
    const pre = worstKink(skin, arm);
    const post = worstKink(faired.skin, arm);
    console.log(`iliac kink: asset ${pre.toFixed(1)} mm, faired ${post.toFixed(1)} mm, max fairing move ${(faired.maxMoveM * 1000).toFixed(1)} mm`);
    assert.ok(pre < 7, `asset kink ${pre.toFixed(1)} mm`);
    assert.ok(post < 7, `faired kink ${post.toFixed(1)} mm`);
  });

  it("has no buttock shelf: the r(y) kink from the buttock up through the band stays < 7 mm", () => {
    const k = worstKink(skin, arm, 0.795, 0.965);
    console.log(`buttock-to-waist kink (0.795–0.965 m): ${k.toFixed(1)} mm`);
    assert.ok(k < 7, `buttock / lumbar kink ${k.toFixed(1)} mm`);
  });

  it("tapes the asset buttock at the ANSUR buttock height within 1 % of the ANSUR girth", () => {
    const g = girth(section(skin, arm, STATION.buttock));
    console.log(`buttock tape at ${STATION.buttock.toFixed(3)} m: ${(g * 1000).toFixed(1)} mm vs ANSUR ${GIRTH.buttockMm}`);
    assert.ok(Math.abs(g / (GIRTH.buttockMm / 1000) - 1) < 0.01, `buttock ${(g * 1000).toFixed(1)} mm`);
  });

  it("keeps the fitted ANSUR station girths within 1 %", () => {
    const cases: [string, number, number][] = [
      ["waist", STATION.waist, 0],
      ["hips", STATION.hips, 0],
      ["thighL", STATION.thigh, 1],
      ["thighR", STATION.thigh, -1],
    ];
    for (const [name, y, sign] of cases) {
      const a = girth(section(skin, arm, y, sign));
      const b = girth(section(faired.skin, arm, y, sign));
      assert.ok(Math.abs(b / a - 1) < 0.01, `${name}: ${(a * 1000).toFixed(0)} → ${(b * 1000).toFixed(0)} mm`);
    }
  });

  it("keeps the band's largest girth at or under the ANSUR buttock girth (was 10 % over it)", () => {
    let pre = 0, post = 0;
    for (let y = HIP_FAIR_BAND.y0; y <= HIP_FAIR_BAND.y1; y += 0.005) {
      pre = Math.max(pre, girth(section(skin, arm, y)));
      post = Math.max(post, girth(section(faired.skin, arm, y)));
    }
    const target = GIRTH.buttockMm / 1000;
    // The band (0.855–0.965 m) lies above the buttock height (0.834 m), so its
    // largest girth is the upper buttock and must not exceed the buttock tape.
    assert.ok(pre / target < 1.01, `asset max ${(pre * 1000).toFixed(0)} mm`);
    assert.ok(post / target < 1.01, `faired max ${(post * 1000).toFixed(0)} mm vs ANSUR ${GIRTH.buttockMm}`);
  });

  it("moves nothing outside the band or on the arms, flips no triangle, leaves the input alone", () => {
    const n = skin.positions.length / 3;
    const src = parseMakeHumanSkin(ab("../../public/skin/female-ansur.bin"));
    assert.deepEqual(skin.positions, src.positions);
    for (let i = 0; i < n; i++) {
      const moved = [0, 1, 2].some((k) => faired.skin.positions[i * 3 + k] !== skin.positions[i * 3 + k]);
      if (!moved) continue;
      assert.ok(hipFairWeight(skin.positions[i * 3 + 1]!) > 0, `vertex ${i} outside band moved`);
      assert.equal(arm[i], 0, `arm vertex ${i} moved`);
    }
    const P = skin.positions, Q = faired.skin.positions, I = skin.indices;
    const fn = (X: Float32Array, t: number) => {
      const a = I[t]! * 3, b = I[t + 1]! * 3, c = I[t + 2]! * 3;
      const ux = X[b]! - X[a]!, uy = X[b + 1]! - X[a + 1]!, uz = X[b + 2]! - X[a + 2]!;
      const vx = X[c]! - X[a]!, vy = X[c + 1]! - X[a + 1]!, vz = X[c + 2]! - X[a + 2]!;
      return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    };
    let flipped = 0;
    for (let t = 0; t < I.length; t += 3) {
      const p = fn(P, t), q = fn(Q, t);
      if (p[0]! * q[0]! + p[1]! * q[1]! + p[2]! * q[2]! < 0) flipped++;
    }
    assert.equal(flipped, 0);
    assert.ok(faired.maxMoveM < 0.045, `max move ${(faired.maxMoveM * 1000).toFixed(1)} mm`);
  });
});
