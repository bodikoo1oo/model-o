/**
 * Front hairline of the MakeHuman CC0 ponytail01 cap (hairline.ts): the
 * lowered cap, its smooth contour, the card ends packed onto it and the
 * strand-broken alpha fade.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseMakeHumanSkin } from "./mh-skin.ts";
import { parseHeadProxies, type HeadProxiesFile } from "./mh-head-proxies.ts";
import { skinFrontBehind, skinRayIndex } from "./spine-seat.ts";
import * as THREE from "three";
import {
  HAIRLINE_MIN_OFFSET_M,
  HAIRLINE_SNAP_MAX_M,
  HAIRLINE_SOFT_M,
  HAIRLINE_THETA_MAX,
  capFrontEdge,
  contourKinkDeg,
  contourPhi,
  hairCards,
  hairlineContour,
  hairlineDepthMaterial,
  hairlineDrop,
  lowerHairFront,
  patchHairlineFade,
  scalpAngles,
  snapCardsToContour,
} from "./hairline.ts";

const here = dirname(fileURLToPath(import.meta.url));
const pub = (rel: string) => join(here, "../../public", rel);
const b = readFileSync(pub("skin/female-ansur.bin"));
const skin = parseMakeHumanSkin(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
const hair = parseHeadProxies(JSON.parse(readFileSync(pub("skin/head/head-proxies.json"), "utf8")) as HeadProxiesFile).find((p) => p.id === "hair")!;
const before = hair.position;
const lowered = lowerHairFront(before, skin);
const contour = hairlineContour(lowered, skin);
const after = snapCardsToContour(lowered, hair.index, skin, contour);
const e0 = capFrontEdge(before), e1 = capFrontEdge(lowered);
/** Height (m) of the contour at the midline. */
const cMidY = contour.centre[1] + 0.1 * Math.sin(contourPhi(contour, 0));

/** Lowest point of every card per contour node, as height over C (m). */
function cardEnds(pos: Float32Array): Map<string, number> {
  const card = hairCards(pos, hair.index), N = contour.phi.length, D = (2 * contour.thetaMax) / (N - 1);
  const out = new Map<string, number>();
  for (let v = 0; v < pos.length / 3; v++) {
    const [t, p, r] = scalpAngles(contour.centre, pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]);
    if (Math.abs(t) > contour.thetaMax || r > 0.13) continue;
    const key = `${card[v]}:${Math.round((t + contour.thetaMax) / D)}`;
    out.set(key, Math.min(out.get(key) ?? Infinity, r * (p - contourPhi(contour, t))));
  }
  return out;
}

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
  it("dense hair (contour + fade) starts ~5–6 cm of forehead arc above the brow ridge (was ~7.3)", () => {
    const BROW = 1.535; // most anterior midline skin point under the eyebrow proxy
    const was = midlineArc(BROW, e0(0) + 0.012);
    const now = midlineArc(BROW, cMidY + HAIRLINE_SOFT_M);
    assert.ok(was > 0.06, `was ${was}`);
    assert.ok(now > 0.045 && now < 0.062, `now ${now}`);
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
  it("the edge contour is smooth: max kink between adjacent segments in the scalp tangent plane ≤ 25°", () => {
    const k = contourKinkDeg(contour);
    assert.ok(k <= 25, `kink ${k}°`);
    assert.equal(contour.phi.length % 2, 1);
    for (let i = 0; i < contour.phi.length; i++) assert.ok(Math.abs(contour.phi[i] - contour.phi[contour.phi.length - 1 - i]) < 1e-9, "symmetric");
  });
  it("the loop runs on past the temples to behind the ear (±120°) with no kink > 25° there either", () => {
    assert.ok(Math.abs(HAIRLINE_THETA_MAX - (120 * Math.PI) / 180) < 1e-9);
    const n = contour.phi.length, D = (2 * contour.thetaMax) / (n - 1);
    // Only the extended zone (|θ| ≥ 74°): temple → in front of the ear → over it → behind it.
    const pts: [number, number][] = [];
    for (let k = 0; k < n; k++) {
      const th = -contour.thetaMax + k * D;
      if (th >= (74 * Math.PI) / 180) pts.push([0.1 * Math.cos(contour.phi[k]) * th, 0.1 * contour.phi[k]]);
    }
    assert.ok(pts.length >= 14, `nodes ${pts.length}`);
    let worst = 0;
    for (let k = 1; k < pts.length - 1; k++) {
      const a1 = Math.atan2(pts[k][1] - pts[k - 1][1], pts[k][0] - pts[k - 1][0]);
      const a2 = Math.atan2(pts[k + 1][1] - pts[k][1], pts[k + 1][0] - pts[k][0]);
      worst = Math.max(worst, (Math.abs(a2 - a1) * 180) / Math.PI);
    }
    assert.ok(worst <= 25, `extended-zone kink ${worst}°`);
  });
  it("temple → sideburn → over the ear → nape: one rounded line, no helmet corner", () => {
    const deg = (d: number) => contourPhi(contour, (d * Math.PI) / 180);
    // Descends from the forehead to the sideburn; may rise only over the ear
    // (85–100°, by < 3°), then descends toward the nape.
    for (let d = 5; d <= 120; d += 5) {
      if (d > 80 && d <= 100) continue;
      assert.ok(deg(d) <= deg(d - 5) + 1e-6, `rises at ${d}°`);
    }
    assert.ok(deg(95) - deg(80) < (3 * Math.PI) / 180, `over-ear rise ${deg(95) - deg(80)}`);
    // Sideburn: the line dips toward the sideburn cards in front of the ear.
    assert.ok(deg(78) < deg(95), `sideburn ${deg(78)} vs ear ${deg(95)}`);
    assert.ok(deg(0) - deg(70) > 0.5, `forehead ${deg(0)} temple ${deg(70)}`);
    // Crosses the ear (θ ≈ 88–107°, skin y 1.47–1.525 m) at its upper part.
    const yEar = contour.centre[1] + 0.1 * Math.sin(deg(95));
    assert.ok(yEar < 1.525 && yEar > 1.47, `ear crossing y ${yEar}`);
    // The temple / sideburn turns (40–90°) are spread out: ≤ 45° of turning
    // over any 3 joints (≈ 17 mm); the helmet corner turned ~60° within 10 mm
    // (int head-q34), and every single joint stays ≤ 25° (kink test).
    const n = contour.phi.length, D = (2 * contour.thetaMax) / (n - 1);
    const pts = Array.from(contour.phi, (ph, k) => [0.1 * Math.cos(ph) * (-contour.thetaMax + k * D), 0.1 * ph]);
    const ang = (k: number) => Math.atan2(pts[k + 1][1] - pts[k][1], pts[k + 1][0] - pts[k][0]);
    let checked = 0;
    for (let k = 0; k + 3 < n - 1; k++) {
      const th = Math.abs(-contour.thetaMax + (k + 2) * D);
      if (th < (40 * Math.PI) / 180 || th > (90 * Math.PI) / 180) continue;
      const turn = (Math.abs(ang(k + 3) - ang(k)) * 180) / Math.PI;
      assert.ok(turn <= 45, `turn ${turn.toFixed(1)}° at node ${k}`);
      checked++;
    }
    assert.ok(checked >= 20, `checked ${checked}`);
    // No step: the per-node rise changes by < 1.5 mm between neighbouring segments.
    for (let i = 2; i < n; i++) {
      const d2 = 0.1 * Math.abs(contour.phi[i] - 2 * contour.phi[i - 1] + contour.phi[i - 2]);
      assert.ok(d2 < 0.0015, `step at ${i}: ${d2}`);
    }
  });
  it("card ends that sat just above the contour are packed onto it (no stepped card outlines in the fade)", () => {
    const was = cardEnds(lowered), now = cardEnds(after);
    const g: number[] = [];
    for (const [key, h] of was) if (h > 0.0005 && h <= HAIRLINE_SNAP_MAX_M && now.has(key)) g.push(now.get(key)!);
    g.sort((a, b) => a - b);
    const p50 = g[g.length >> 1], p90 = g[Math.floor(g.length * 0.9)];
    assert.ok(g.length > 30, `n ${g.length}`);
    assert.ok(p50 < 0.004 && p90 < 0.012, `p50 ${p50} p90 ${p90}`);
  });
  it("fade is ≥ 18 mm wide, starts at the contour and is broken up by the official texture's strands", () => {
    assert.ok(HAIRLINE_SOFT_M >= 0.018, `fade ${HAIRLINE_SOFT_M}`);
    const mat = new THREE.MeshStandardMaterial();
    patchHairlineFade(mat, contour);
    const shader = {
      uniforms: {} as Record<string, { value: unknown }>,
      vertexShader: THREE.ShaderLib.standard.vertexShader,
      fragmentShader: THREE.ShaderLib.standard.fragmentShader,
    };
    mat.onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer);
    assert.match(shader.fragmentShader, new RegExp(`/ ${HAIRLINE_SOFT_M.toFixed(5)}`));
    assert.match(shader.fragmentShader, /sampledDiffuseColor/);
    assert.match(shader.vertexShader, /vHairRest = position/);
    assert.equal((shader.uniforms.uHairPhi.value as number[]).length, contour.phi.length);
    // The whole extended loop fades; at its ends the fade eases out over 0.25 rad (no cliff).
    assert.match(shader.fragmentShader, new RegExp(`smoothstep\\(${(HAIRLINE_THETA_MAX - 0.25).toFixed(5)}, ${HAIRLINE_THETA_MAX.toFixed(5)}`));
  });
  it("the hair shadow uses the same faded alpha (custom depth material)", () => {
    const m = hairlineDepthMaterial(contour);
    assert.ok(m instanceof THREE.MeshDepthMaterial);
    const shader = {
      uniforms: {} as Record<string, { value: unknown }>,
      vertexShader: THREE.ShaderLib.depth.vertexShader,
      fragmentShader: THREE.ShaderLib.depth.fragmentShader,
    };
    m.onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer);
    assert.match(shader.fragmentShader, /diffuseColor\.a \*= mix\(1\.0, keep, side\)/);
    assert.match(shader.vertexShader, /vHairRest = position/);
  });
});
