/**
 * Head & neck display polish (branch polish-head):
 * - opaque head coat over the official MakeHuman skin in skin + fat views,
 * - MakeHuman CC0 hair / brows / lashes / eyes bound with .mhclo,
 * - neutral official-bone backdrop in muscle views (no black vault "horns"),
 * - official BodyParts3D trachea as the muscle-view neck fill.
 * Plus one honest `todo`: the displayed lower cervical column / larynx sit
 * in front of the MakeHuman throat surface.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as THREE from "three";
import { parseMakeHumanSkin } from "./mh-skin.ts";
import { parseBodyPartsSkeleton } from "./bp3d-bones.ts";
import { ANSUR_IPD_MM } from "./body.ts";
import {
  COAT_HEAD_Y,
  COAT_NECK_BASE_Y,
  headBackdropActive,
  headCoatActive,
  headCoatIndex,
  headCoatMask,
  headCraniumHiddenByCoat,
  headProxiesVisible,
  inHeadCoatRegion,
  neckAxis,
  restCentre,
  restVertexCoatFlags,
} from "./head-neck-display.ts";
import { parseHeadProxies, type HeadProxiesFile } from "./mh-head-proxies.ts";
import { neckAirwayVisible, parseNeckAirway, seatNeckAirway, skinFrontAt, type NeckAirwayFile } from "./neck-airway.ts";

const here = dirname(fileURLToPath(import.meta.url));
const pub = (rel: string) => join(here, "../../public", rel);
const buf = (rel: string) => {
  const b = readFileSync(pub(rel));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
};
const skin = parseMakeHumanSkin(buf("skin/female-ansur.bin"));

const L = (o: Partial<Record<"skin" | "fat" | "muscles" | "bones" | "organs" | "internals", boolean>>) => ({
  skin: false,
  fat: false,
  muscles: false,
  bones: false,
  organs: false,
  internals: false,
  ...o,
});

/** Highest z where the ray (x, y, +∞) → −z meets the skin triangles. */
function rayFrontZ(x: number, y: number): number | null {
  const p = skin.positions;
  const I = skin.indices;
  let best: number | null = null;
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
    const ax = p[a], ay = p[a + 1], bx = p[b], by = p[b + 1], cx = p[c], cy = p[c + 1];
    const d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
    if (Math.abs(d) < 1e-12) continue;
    const w0 = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / d;
    const w1 = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / d;
    const w2 = 1 - w0 - w1;
    if (w0 < 0 || w1 < 0 || w2 < 0) continue;
    const z = w0 * p[a + 2] + w1 * p[b + 2] + w2 * p[c + 2];
    if (best === null || z > best) best = z;
  }
  return best;
}

describe("head/neck layer rules", () => {
  it("coat only when skin is a ghost over the fat coat", () => {
    assert.equal(headCoatActive(L({ skin: true, fat: true, internals: true })), true);
    assert.equal(headCoatActive(L({ skin: true, fat: true, internals: false })), false); // skin already opaque
    assert.equal(headCoatActive(L({ skin: true, muscles: true, internals: true })), false); // X-ray view stays see-through
    assert.equal(headCoatActive(L({ fat: true, internals: true })), false);
  });
  it("hair/brows/lashes/eyes only on an opaque head", () => {
    assert.equal(headProxiesVisible(L({ skin: true })), true);
    assert.equal(headProxiesVisible(L({ skin: true, fat: true, internals: true })), true);
    assert.equal(headProxiesVisible(L({ skin: true, muscles: true, internals: true })), false);
    assert.equal(headProxiesVisible(L({ muscles: true, internals: true })), false);
  });
  it("neutral backdrop for head/neck bones in muscle views without bones or fat", () => {
    assert.equal(headBackdropActive({ muscles: true, bones: false, skin: false, fat: false }, "head"), true);
    assert.equal(headBackdropActive({ muscles: true, bones: false, skin: true, fat: false }, "neck"), true);
    assert.equal(headBackdropActive({ muscles: true, bones: true, skin: false, fat: false }, "head"), false);
    assert.equal(headBackdropActive({ muscles: true, bones: false, skin: true, fat: true }, "head"), false);
    assert.equal(headBackdropActive({ muscles: true, bones: false, skin: false, fat: false }, "thoracic"), false);
  });
  it("cranium is not drawn under the opaque coat, but bones layer always wins", () => {
    assert.equal(headCraniumHiddenByCoat(L({ skin: true, fat: true, internals: true }), "head"), true);
    assert.equal(headCraniumHiddenByCoat(L({ skin: true, fat: true, bones: true, internals: true }), "head"), false);
  });
  it("BP3D trachea fill only in muscle-only views", () => {
    assert.equal(neckAirwayVisible(L({ muscles: true, internals: true }), false), true);
    assert.equal(neckAirwayVisible(L({ muscles: true, organs: true, internals: true }), false), false);
    assert.equal(neckAirwayVisible(L({ muscles: true, skin: true, internals: true }), false), false);
  });
});

describe("head coat on the shipped MakeHuman skin", () => {
  const mask = headCoatMask(skin.positions);
  const index = headCoatIndex(skin.indices, mask);
  const axis = neckAxis(skin.positions);

  it("covers every vertex above the mandible line and the submandibular front", () => {
    const p = skin.positions;
    let head = 0, missed = 0, submand = 0;
    for (let i = 0; i < p.length / 3; i++) {
      const y = p[i * 3 + 1];
      if (y >= COAT_HEAD_Y) {
        head++;
        if (!mask[i]) missed++;
      }
      // under the chin, in front of the neck axis, near the midline
      if (y > 1.40 && y < COAT_HEAD_Y && p[i * 3 + 2] > axis.z && Math.abs(p[i * 3]) < 0.04) {
        submand++;
        assert.equal(mask[i], 1, `submandibular vertex ${i} not in coat`);
      }
    }
    assert.ok(head > 3000, `head verts ${head}`);
    assert.equal(missed, 0);
    assert.ok(submand > 10, `submandibular verts ${submand}`);
  });

  it("leaves the shoulders and trapezius slope to the trunk", () => {
    const p = skin.positions;
    for (let i = 0; i < p.length / 3; i++) {
      const x = p[i * 3], y = p[i * 3 + 1];
      if (y < COAT_NECK_BASE_Y) assert.equal(mask[i], 0);
      if (y < 1.42 && Math.abs(x - axis.x) > 0.08) assert.equal(mask[i], 0, `shoulder vertex ${i} (x ${x.toFixed(3)}, y ${y.toFixed(3)}) in coat`);
    }
  });

  it("is a closed cap: its only new open edges are the neck-base seam", () => {
    const count = (idx: ArrayLike<number>) => {
      const m = new Map<string, number>();
      for (let t = 0; t < idx.length; t += 3) {
        for (const [a, b] of [[idx[t], idx[t + 1]], [idx[t + 1], idx[t + 2]], [idx[t + 2], idx[t]]]) {
          const k = a < b ? `${a},${b}` : `${b},${a}`;
          m.set(k, (m.get(k) ?? 0) + 1);
        }
      }
      return m;
    };
    const full = count(skin.indices);
    const coat = count(index);
    let seam = 0;
    for (const [k, n] of coat) {
      if (n !== 1 || full.get(k) === 1) continue; // open in the full skin too (eye / mouth rims)
      const [a, b] = k.split(",").map(Number);
      const ya = skin.positions[a * 3 + 1], yb = skin.positions[b * 3 + 1];
      assert.ok(Math.max(ya, yb) < COAT_HEAD_Y, `coat hole at y ${ya.toFixed(3)}/${yb.toFixed(3)}`);
      seam++;
    }
    assert.ok(seam > 10, `seam edges ${seam}`);
    assert.ok(index.length / 3 > 6000, `coat tris ${index.length / 3}`);
  });

  it("region test agrees with the mask and rest frame maps joint-local meshes back", () => {
    // A mesh at the larynx, parented to a joint offset by +0.3 m, is in the region.
    const joint = new THREE.Object3D();
    joint.position.set(0, 0.3, 0);
    const bone = new THREE.Bone();
    joint.add(bone);
    joint.updateMatrixWorld(true);
    const skeleton = new THREE.Skeleton([bone]);
    skeleton.calculateInverses(); // bind = joint at +0.3 m
    joint.position.set(0, 0.35, 0.02); // pose moved after bind
    const geo = new THREE.BoxGeometry(0.02, 0.02, 0.02);
    geo.translate(0, 1.41 - 0.3, 0.09); // rest-frame centre (0, 1.41, 0.09)
    const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial());
    joint.add(mesh);
    joint.updateMatrixWorld(true);
    const c = restCentre(mesh, skeleton);
    assert.ok(Math.abs(c.y - 1.41) < 1e-6 && Math.abs(c.z - 0.09) < 1e-6, `rest centre ${c.toArray()}`);
    assert.equal(inHeadCoatRegion(c.x, c.y, c.z, axis), true);
    const flags = restVertexCoatFlags(mesh, axis, skeleton);
    assert.ok(flags.every((f) => f === 1));
    // A shoulder point is not.
    assert.equal(inHeadCoatRegion(0.15, 1.38, 0.0, axis), false);
  });
});

describe("MakeHuman CC0 head proxies", () => {
  const file = JSON.parse(readFileSync(pub("skin/head/head-proxies.json"), "utf8")) as HeadProxiesFile;
  const proxies = parseHeadProxies(file);
  const by = Object.fromEntries(proxies.map((p) => [p.id, p]));

  it("are the four CC0 assets with their textures", () => {
    assert.equal(file.license, "CC0-1.0");
    assert.deepEqual(proxies.map((p) => p.id).sort(), ["eyebrows", "eyelashes", "eyes", "hair"]);
    for (const p of proxies) {
      assert.ok(p.textureUrl?.startsWith("data:image/webp;base64,") || existsSync(pub(`skin/head/${p.texture}`)), p.texture);
      assert.equal(p.position.length / 3, p.uv.length / 2);
      assert.equal(p.skinIndex.length, (p.position.length / 3) * 4);
      let maxI = 0;
      for (const i of p.index) maxI = Math.max(maxI, i);
      assert.ok(maxI < p.position.length / 3);
      for (let i = 0; i < p.skinIndex.length; i += 4) assert.equal(p.skinIndex[i], 4, "rigid on the head bone");
    }
  });

  it("hair sits on the scalp: top within 12 mm above the skin crown, never below the C7 band", () => {
    const h = by.hair.position;
    let ymax = -Infinity, ymin = Infinity;
    for (let i = 1; i < h.length; i += 3) {
      ymax = Math.max(ymax, h[i]);
      ymin = Math.min(ymin, h[i]);
    }
    const crown = skin.ymax;
    assert.ok(ymax >= crown && ymax - crown < 0.012, `hair top ${(ymax - crown) * 1000} mm above crown`);
    assert.ok(ymin > 1.25, `ponytail end ${ymin}`);
  });

  it("eyes sit in the skin eye openings; IPD inside the ANSUR II female range", () => {
    const e = by.eyes.position;
    const side = (s: number) => {
      const c = [0, 0, 0];
      let n = 0;
      for (let i = 0; i < e.length; i += 3) {
        if (Math.sign(e[i]) !== s) continue;
        c[0] += e[i]; c[1] += e[i + 1]; c[2] += e[i + 2]; n++;
      }
      return c.map((v) => v / n);
    };
    const l = side(1), r = side(-1);
    const ipd = Math.hypot(l[0] - r[0], l[1] - r[1], l[2] - r[2]) * 1000;
    // ANSUR II women (n = 1986, Gordon et al. 2014): mean 61.71 mm, SD 3.62 mm,
    // range 51.0–74.5 mm. The MakeHuman eye helpers give ~57 mm (≈ p11).
    assert.ok(ipd > 51.0 && ipd < 74.5, `IPD ${ipd}`);
    assert.ok(Math.abs(ipd - ANSUR_IPD_MM) < 2 * 3.62, `IPD ${ipd.toFixed(1)} vs ${ANSUR_IPD_MM}`);
    // The shipped skin is closed (no eye holes): the eye region is a lid
    // socket. The eyeball must sit in front of the socket floor (visible)
    // and its cornea must not bulge past the lid surface around it.
    const P = skin.positions;
    for (const [c, s] of [[l, 1], [r, -1]] as const) {
      const floor = rayFrontZ(c[0], c[1])!;
      let cornea = -Infinity, back = Infinity;
      for (let i = 0; i < e.length; i += 3) {
        if (Math.sign(e[i]) !== s) continue;
        cornea = Math.max(cornea, e[i + 2]);
        back = Math.min(back, e[i + 2]);
      }
      let lid = -Infinity;
      for (let i = 0; i < P.length; i += 3) {
        if (Math.hypot(P[i] - c[0], P[i + 1] - c[1]) < 0.016) lid = Math.max(lid, P[i + 2]);
      }
      assert.ok(cornea > floor, `cornea ${cornea} behind socket floor ${floor}`);
      assert.ok(cornea < lid + 0.003, `cornea ${((cornea - lid) * 1000).toFixed(1)} mm past the lids`);
      assert.ok(back < lid, "eyeball is not floating in front of the face");
    }
  });

  it("brows and lashes ride on the face: every vertex within 8 mm of a skin vertex", () => {
    const sp = skin.positions;
    const near: number[] = [];
    for (let i = 0; i < sp.length; i += 3) if (sp[i + 1] > 1.49 && sp[i + 1] < 1.56 && sp[i + 2] > 0.08) near.push(i);
    for (const id of ["eyebrows", "eyelashes"] as const) {
      const p = by[id].position;
      let worst = 0;
      for (let i = 0; i < p.length; i += 3) {
        let best = Infinity;
        for (const j of near) best = Math.min(best, Math.hypot(p[i] - sp[j], p[i + 1] - sp[j + 1], p[i + 2] - sp[j + 2]));
        worst = Math.max(worst, best);
      }
      assert.ok(worst < 0.008, `${id} worst ${(worst * 1000).toFixed(1)} mm from skin`);
    }
  });
});

describe("BodyParts3D trachea neck fill", () => {
  const file = JSON.parse(readFileSync(pub("organs/neck-airway.json"), "utf8")) as NeckAirwayFile;
  const airway = parseNeckAirway(file);
  const visc = JSON.parse(readFileSync(pub("organs/viscera.meta.json"), "utf8"));

  it("is the official FMA 7394 mesh under CC BY 4.0 at the viscera reference seat", () => {
    assert.equal(file.license, "CC-BY-4.0");
    assert.equal(file.fma, "FMA7394");
    assert.match(file.attribution, /BodyParts3D/);
    const ref = visc.bp3d_trachea_reference.centroid as number[];
    for (let k = 0; k < 3; k++) assert.ok(Math.abs(file.centroid[k] - ref[k]) < 0.001, `centroid axis ${k}`);
    assert.equal(airway.positions.length / 3, file.verts);
  });

  it("cricoid seat is a rigid translation that joins the trachea top to the cricoid bottom", () => {
    const lar = JSON.parse(readFileSync(pub("cartilage/laryngeal.meta.json"), "utf8"));
    const cric = lar.catalog.find((c: { id: string }) => c.id === "cricoid_cartilage");
    // Synthetic cricoid ring at the packed cricoid bbox bottom.
    const ring: number[] = [];
    const cy = cric.bbox.min[1], cz = (cric.bbox.min[2] + cric.bbox.max[2]) / 2;
    for (let k = 0; k < 16; k++) ring.push(0.009 * Math.cos(k), cy + 0.001, cz + 0.009 * Math.sin(k));
    for (let k = 0; k < 8; k++) ring.push(0, cy + 0.015, cz);
    const { positions, seat } = seatNeckAirway(airway.positions, ring, null);
    let ymax = -Infinity;
    for (let i = 1; i < positions.length; i += 3) ymax = Math.max(ymax, positions[i]);
    assert.ok(Math.abs(ymax - (cy + 0.001)) < 0.004, `trachea top ${ymax} vs cricoid bottom ${cy}`);
    // Rigid: every vertex moved by the same delta.
    for (let i = 0; i < positions.length; i += 3 * 101) {
      for (let k = 0; k < 3; k++) assert.ok(Math.abs(positions[i + k] - airway.positions[i + k] - seat.delta[k]) < 1e-6);
    }
  });

  it("optional skin cap keeps every vertex 2 mm behind the local skin front", () => {
    const { seat } = seatNeckAirway(airway.positions, null, skin.positions);
    assert.ok(seat.capDz <= 0 && Number.isFinite(seat.capDz));
    assert.ok(seat.worstFrontM <= -0.002 + 1e-6, `worst ${seat.worstFrontM}`);
    assert.ok(Number.isFinite(skinFrontAt(skin.positions, 1.37, 0)));
  });
});

describe("throat surface vs displayed cervical column (known leftover)", () => {
  it(
    "C5–T2 vertebral bodies and the larynx sit behind the MakeHuman throat skin",
    { todo: "spine AP seat is ~4–5 cm anterior along C5–T6 (probe b1); needs a whole-spine re-seat with the trunk" },
    () => {
      const sk = parseBodyPartsSkeleton(
        buf("bones/skeleton.bin"),
        JSON.parse(readFileSync(pub("bones/skeleton.meta.json"), "utf8")),
      );
      for (const name of ["seventh cervical vertebra", "first thoracic vertebra"]) {
        const b = sk.catalog.find((c) => c.english === name)!;
        let zmax = -Infinity, yAt = 0;
        for (let i = 0; i < b.verts; i++) {
          const s = (b.v0 + i) * 3;
          if (Math.abs(sk.positions[s]) > 0.012) continue;
          if (sk.positions[s + 2] > zmax) { zmax = sk.positions[s + 2]; yAt = sk.positions[s + 1]; }
        }
        const front = rayFrontZ(0, yAt)!;
        assert.ok(zmax < front, `${name} body front ${zmax.toFixed(3)} vs throat skin ${front.toFixed(3)}`);
      }
    },
  );
});
