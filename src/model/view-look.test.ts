import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  FAT_INNER_ID_RE,
  GHOST,
  NATURAL_LAYERS,
  VIEW_PRESETS,
  fresnelAlpha,
  matchPreset,
  presetLayers,
  viewLook,
} from "./view-look.ts";
import type { Layers } from "./store.ts";

const here = dirname(fileURLToPath(import.meta.url));
const L = (on: Partial<Layers>): Layers => ({ ...presetLayers("body"), skin: false, ...on });

describe("view look: one coherent body, inner layers via toggles", () => {
  it("first view is the natural body: opaque skin, nothing under it drawn", () => {
    const look = viewLook(NATURAL_LAYERS);
    assert.equal(look.skin, "opaque");
    assert.equal(look.fat, "hidden");
    assert.equal(look.hideBonesUnderOpaqueSkin, true);
    const on = (Object.keys(NATURAL_LAYERS) as (keyof Layers)[]).filter((k) => NATURAL_LAYERS[k]);
    assert.deepEqual(on, ["skin"]);
  });

  it("store default layers are the natural body and migrate old saves once (rev 4)", () => {
    const src = readFileSync(join(here, "store.ts"), "utf8");
    const block = src.slice(src.indexOf("export const DEFAULT_LAYERS"), src.indexOf("};", src.indexOf("export const DEFAULT_LAYERS")));
    for (const k of ["envelope", "bones", "muscles", "organs", "fat", "cartilage", "com", "links", "ligaments"]) {
      assert.match(block, new RegExp(`${k}: false`), `${k} must be off by default`);
    }
    assert.match(block, /skin: true/);
    assert.match(src, /layersRev: 4/);
    assert.match(src, /layersRev \?\? 0\) < 4\) Object\.assign\(layers, DEFAULT_LAYERS\)/);
  });

  it("an outer layer over any visible inner layer becomes a ghost, never a half-opaque sheet", () => {
    for (const inner of ["fat", "muscles", "bones", "organs", "cartilage", "envelope", "com"] as const) {
      assert.equal(viewLook(L({ skin: true, [inner]: true })).skin, "ghost", `skin over ${inner}`);
    }
    for (const inner of ["muscles", "bones", "organs", "cartilage"] as const) {
      assert.equal(viewLook(L({ fat: true, [inner]: true })).fat, "ghost", `fat over ${inner}`);
    }
    assert.equal(viewLook(L({ fat: true })).fat, "opaque");
    assert.equal(viewLook(L({ skin: true, fat: true })).fat, "opaque");
    assert.equal(viewLook(L({ muscles: true })).skin, "hidden");
  });

  it("bone-colour cranium is hidden unless bones or muscles are on", () => {
    assert.equal(viewLook(L({ fat: true })).hideBonesUnderOpaqueSkin, true);
    assert.equal(viewLook(L({ skin: true, muscles: true })).hideBonesUnderOpaqueSkin, false);
    assert.equal(viewLook(L({ bones: true })).hideBonesUnderOpaqueSkin, false);
  });

  it("presets are distinct, round-trip through matchPreset, and each isolates a clean stack", () => {
    const seen = new Set<string>();
    for (const p of VIEW_PRESETS) {
      const layers = presetLayers(p.id);
      const key = JSON.stringify(layers);
      assert.ok(!seen.has(key), `duplicate preset ${p.id}`);
      seen.add(key);
      assert.equal(matchPreset(layers), p.id);
      const look = viewLook(layers);
      // never two see-through sheets with nothing inside them
      if (look.skin === "ghost") assert.ok(layers.fat || layers.muscles || layers.bones || layers.organs || layers.cartilage);
    }
    assert.equal(matchPreset(L({ skin: true, links: true })), null);
    assert.equal(new Set(VIEW_PRESETS.map((p) => p.uk)).size, VIEW_PRESETS.length);
    // preset labels must not collide with the layer toggle labels
    for (const p of VIEW_PRESETS) assert.ok(!["Оболонка", "Кістки", "М'язи", "Хрящі", "Органи", "Жир і молочні залози"].includes(p.uk));
  });

  it("ghost is clear face-on and visible at the silhouette", () => {
    for (const g of Object.values(GHOST)) {
      assert.ok(fresnelAlpha(1, g) <= 0.12, "face-on alpha stays low");
      assert.ok(fresnelAlpha(0, g) >= 0.5, "grazing alpha keeps the outline");
      assert.ok(fresnelAlpha(0.5, g) < fresnelAlpha(0.2, g));
    }
  });

  it("only glands and Cooper ligaments count as inner breast tissue", () => {
    for (const id of ["mammary_l", "mammary_r", "suspensory_ligament_breast_l", "suspensory_ligament_breast_r"]) assert.ok(FAT_INNER_ID_RE.test(id));
    for (const id of ["breast_fat_l", "subcutaneous_abdominal_fat", "derived_subcutaneous_fat"]) assert.ok(!FAT_INNER_ID_RE.test(id));
  });
});
