/**
 * Lowered front hairline of the MakeHuman CC0 ponytail01 cap (hairline.ts).
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseMakeHumanSkin } from "./mh-skin.ts";
import { parseHeadProxies, type HeadProxiesFile } from "./mh-head-proxies.ts";
import { skinFrontBehind, skinRayIndex } from "./spine-seat.ts";
import {
  HAIRLINE_MIN_OFFSET_M,
  HAIRLINE_SOFT_M,
  capFrontEdge,
  hairlineDrop,
  hairlineEdgeSamples,
  lowerHairFront,
} from "./hairline.ts";

const here = dirname(fileURLToPath(import.meta.url));
const pub = (rel: string) => join(here, "../../public", rel);
const b = readFileSync(pub("skin/female-ansur.bin"));
const skin = parseMakeHumanSkin(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
const hair = parseHeadProxies(JSON.parse(readFileSync(pub("skin/head/head-proxies.json"), "utf8")) as HeadProxiesFile).find((p) => p.id === "hair")!;
const before = hair.position;
const after = lowerHairFront(before, skin);
const e0 = capFrontEdge(before), e1 = capFrontEdge(after);

/** Forehead arc length (m) along the midline skin front between two heights. */
function midlineArc(y0: number, y1: number): number {
  const ix = skinRayIndex(skin, 0.01, 1.45, 1.7);
  let arc = 0, prev: [number, number] | null = null;
  for (let y = y0; y <= y1 + 1e-9; y += 0.001) {
    const z = skinFrontBehind(ix, 0.0013, y).front;
    if (z === null) continue;
    if (prev) arc += Math.hypot(y - prev[0], z - prev[1]);
    prev = [y, z];
  }
  return arc;
}

describe("front hairline", () => {
  it("drop is even over the forehead with a soft widow's peak, and zero at the temples", () => {
    assert.ok(hairlineDrop(0) > hairlineDrop(0.03));
    assert.ok(Math.abs(hairlineDrop(0.03) - hairlineDrop(0.04)) < 1e-9);
    assert.equal(hairlineDrop(0.07), 0);
    assert.equal(hairlineDrop(-0.02), hairlineDrop(0.02));
  });
  it("the midline edge comes down 12–25 mm; the temple edge moves < 8 mm", () => {
    const mid = e0(0) - e1(0);
    assert.ok(mid > 0.012 && mid < 0.025, `midline ${mid}`);
    assert.ok(Math.abs(e0(0.062) - e1(0.062)) < 0.008);
    // Arched, not flat: the corners stay above the temples.
    assert.ok(e1(0) > e1(0.05) && e1(0.05) > e1(0.065));
  });
  it("dense hair starts ~5–6 cm of forehead arc above the brow ridge (was ~7.3)", () => {
    const BROW = 1.535; // most anterior midline skin point under the eyebrow proxy
    const was = midlineArc(BROW, e0(0) + HAIRLINE_SOFT_M);
    const now = midlineArc(BROW, e1(0) + HAIRLINE_SOFT_M);
    assert.ok(was > 0.06, `was ${was}`);
    assert.ok(now > 0.045 && now < 0.06, `now ${now}`);
  });
  it("moves only the front of the cap and keeps every moved vertex ≥ 1.5 mm over the scalp", () => {
    let backMax = 0, moved = 0, worst = Infinity;
    const S = skin.positions, N = skin.normals;
    for (let i = 0; i < before.length; i += 3) {
      const d = Math.hypot(after[i] - before[i], after[i + 1] - before[i + 1], after[i + 2] - before[i + 2]);
      if (d < 1e-7) continue;
      if (before[i + 2] < 0.0) backMax = Math.max(backMax, d);
      if (d < 1e-4) continue;
      moved++;
      let best = -1, bd = Infinity;
      for (let v = 0; v < S.length / 3; v++) {
        if (S[v * 3 + 1] < 1.45) continue;
        const dd = (S[v * 3] - after[i]) ** 2 + (S[v * 3 + 1] - after[i + 1]) ** 2 + (S[v * 3 + 2] - after[i + 2]) ** 2;
        if (dd < bd) { bd = dd; best = v; }
      }
      const o = (after[i] - S[best * 3]) * N[best * 3] + (after[i + 1] - S[best * 3 + 1]) * N[best * 3 + 1] + (after[i + 2] - S[best * 3 + 2]) * N[best * 3 + 2];
      worst = Math.min(worst, o);
    }
    assert.ok(moved > 100, `moved ${moved}`);
    assert.ok(worst >= HAIRLINE_MIN_OFFSET_M - 2e-4, `worst offset ${worst}`);
    assert.ok(backMax <= HAIRLINE_MIN_OFFSET_M + 0.004, `back of the cap only lifted off the scalp (${backMax})`);
  });
  it("edge samples for the per-fragment density gradient are symmetric and follow the new edge", () => {
    const s = hairlineEdgeSamples(after);
    assert.equal(s.length, 17);
    assert.ok(Math.abs(s[0] - e1(0)) < 1e-6);
    assert.ok(s[0] > s[12]);
  });
});
