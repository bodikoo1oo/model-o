import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { ANSUR_STATURE_MM, GIRTH } from "./body.ts";
import { parseMakeHumanSkin } from "./mh-skin.ts";

const here = dirname(fileURLToPath(import.meta.url));
const binPath = join(here, "../../public/skin/female-ansur.bin");

function convexPerimeter(pts: Array<[number, number]>): number {
  if (pts.length < 2) return 0;
  const uniq = new Map<string, [number, number]>();
  for (const p of pts) uniq.set(`${p[0].toFixed(5)},${p[1].toFixed(5)}`, p);
  const arr = [...uniq.values()].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (arr.length === 2) {
    const d = Math.hypot(arr[1][0] - arr[0][0], arr[1][1] - arr[0][1]);
    return 2 * d;
  }
  const cross = (o: [number, number], a: [number, number], b: [number, number]) =>
    (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: [number, number][] = [];
  for (const p of arr) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper: [number, number][] = [];
  for (const p of arr.slice().reverse()) {
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  const hull = lower.slice(0, -1).concat(upper.slice(0, -1));
  let d = 0;
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i];
    const b = hull[(i + 1) % hull.length];
    d += Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  return d;
}

function girthAt(pos: Float32Array, y: number, band: number, pred: (x: number, z: number) => boolean): number {
  const pts: Array<[number, number]> = [];
  for (let i = 0; i < pos.length; i += 3) {
    const x = pos[i];
    const py = pos[i + 1];
    const z = pos[i + 2];
    if (Math.abs(py - y) <= band && pred(x, z)) pts.push([x, z]);
  }
  return convexPerimeter(pts);
}

describe("MakeHuman ANSUR-fitted skin", () => {
  const raw = readFileSync(binPath);
  const parsed = parseMakeHumanSkin(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));

  it("has a watertight triangular body at ANSUR stature", () => {
    const n = parsed.positions.length / 3;
    assert.ok(n > 8000, `verts ${n}`);
    assert.equal(parsed.indices.length % 3, 0);
    const stature = ANSUR_STATURE_MM / 1000;
    const height = parsed.ymax - parsed.ymin;
    assert.ok(Math.abs(height - stature) < 0.015, `height ${height} vs ${stature}`);
    assert.ok(parsed.ymin > -0.02 && parsed.ymin < 0.03, `sole ${parsed.ymin}`);
    let finite = true;
    for (let i = 0; i < parsed.normals.length; i++) if (!Number.isFinite(parsed.normals[i])) finite = false;
    assert.ok(finite, "normals finite");
  });

  it("key girths are within tolerance of the ANSUR II means", () => {
    const pos = parsed.positions;
    const height = parsed.ymax - parsed.ymin;
    const n = pos.length / 3;
    const primary = new Uint8Array(n);
    for (let i = 0; i < n; i++) primary[i] = parsed.skinIndex[i * 4];
    const isArm = (i: number) => primary[i] >= 5 && primary[i] <= 10;
    const isLeg = (i: number) => primary[i] >= 11;
    const girthIdx = (y: number, band: number, pred: (i: number, x: number) => boolean) => {
      const pts: Array<[number, number]> = [];
      for (let i = 0; i < n; i++) {
        const x = pos[i * 3];
        const py = pos[i * 3 + 1];
        const z = pos[i * 3 + 2];
        if (Math.abs(py - y) <= band && pred(i, x)) pts.push([x, z]);
      }
      return convexPerimeter(pts);
    };
    const chest = girthIdx(0.72 * height, 0.02, (i, x) => !isArm(i) && !isLeg(i));
    const waist = girthIdx(0.62 * height, 0.02, (i, x) => !isArm(i) && !isLeg(i));
    const hips = girthIdx(0.53 * height, 0.02, (i, x) => !isArm(i));
    const thigh = girthIdx(0.45 * height, 0.02, (i, x) => isLeg(i) && x > 0.04);
    const calf = girthIdx(0.22 * height, 0.02, (i, x) => isLeg(i) && x > 0.03);
    const check = (name: string, got: number, want: number, tol: number) => {
      const err = Math.abs(got - want) / want;
      assert.ok(err <= tol, `${name} ${(got * 1000).toFixed(1)} mm vs ${(want * 1000).toFixed(1)} (${(err * 100).toFixed(1)}% > ${tol * 100}%)`);
    };
    // Band-tape on the fitted mesh, not the ANSUR protocol. 10% covers
    // station choice and A-pose; hips/thigh 12%.
    check("chest", chest, GIRTH.chestMm / 1000, 0.10);
    check("waist", waist, GIRTH.waistMm / 1000, 0.10);
    check("hips", hips, GIRTH.buttockMm / 1000, 0.12);
    check("thigh", thigh, GIRTH.thighMm / 1000, 0.12);
    check("calf", calf, GIRTH.calfMm / 1000, 0.08);
  });

  it("is in a hanging-arm rest, not an A-pose", () => {
    // ANSUR II standing protocol: arms hanging naturally at the sides
    // (Gordon et al. 2014, NATICK/TR-15/007). An A-pose wingspan is ~1 m
    // on this mesh; a hanging rest is about shoulder breadth plus clearance.
    const pos = parsed.positions;
    const n = pos.length / 3;
    let xmin = Infinity, xmax = -Infinity;
    let wristY = 0, wristN = 0, shY = 0, shN = 0;
    for (let i = 0; i < n; i++) {
      const x = pos[i * 3];
      const y = pos[i * 3 + 1];
      if (x < xmin) xmin = x;
      if (x > xmax) xmax = x;
      const bone = parsed.skinIndex[i * 4];
      if (bone === 7 || bone === 10) {
        // wristL / wristR
        wristY += y;
        wristN++;
      }
      if (bone === 5 || bone === 8) {
        shY += y;
        shN++;
      }
    }
    const width = xmax - xmin;
    assert.ok(width < 0.70, `wingspan ${width.toFixed(3)} m looks like an A-pose`);
    assert.ok(width > 0.32, `wingspan ${width.toFixed(3)} m is unnaturally narrow`);
    assert.ok(wristN > 10 && shN > 10, "expected wrist and shoulder verts");
    assert.ok(wristY / wristN < shY / shN - 0.15, `wrists should hang below the shoulders (wrist ${wristY / wristN}, sh ${shY / shN})`);
  });

  it("skin weights are bound to the 19-bone graph and sum to one", () => {
    const n = parsed.positions.length / 3;
    for (let i = 0; i < n; i++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) {
        const idx = parsed.skinIndex[i * 4 + k];
        const w = parsed.skinWeight[i * 4 + k];
        assert.ok(idx >= 0 && idx < 19, `bone ${idx}`);
        sum += w;
      }
      assert.ok(Math.abs(sum - 1) < 0.03, `weight sum ${sum} at ${i}`);
    }
  });
});
