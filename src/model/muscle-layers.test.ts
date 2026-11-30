import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { muscleDissectionLayer, isSuperficialDissection } from "./muscle-layers.ts";
import type { MusclesMeta } from "./bp3d-muscles.ts";

const here = dirname(fileURLToPath(import.meta.url));

describe("muscle dissection layers", () => {
  it("keeps OpenStax 1105 superficial wall muscles in the default set", () => {
    for (const id of [
      "rectus_abdominis_l",
      "external_oblique_r",
      "pectoralis_major_l",
      "trapezius_r",
      "latissimus_dorsi_l",
      "deltoid_l",
      "serratus_anterior_r",
      "biceps_brachii_l",
      "triceps_brachii_r",
      "brachioradialis_l",
      "sternocleidomastoid_l",
      "frontalis_l",
      "orbicularis_oris",
      "masseter_l",
      "temporalis_r",
      "gluteus_maximus_l",
      "rectus_femoris_l",
      "gastrocnemius_medial_l",
      "calcaneal_tendon_l",
    ]) {
      assert.equal(muscleDissectionLayer(id), "superficial", id);
    }
  });

  it("parks platysma, extraocular, intercostals and other deep sheets out of the default view", () => {
    for (const id of [
      "platysma_l",
      "extraocular_r",
      "external_intercostal_l",
      "internal_intercostal_r",
      "innermost_intercostal_l",
      "internal_oblique_l",
      "transversus_abdominis_r",
      "diaphragm",
      "multifidus_l",
      "longissimus_thoracis_r",
      "iliocostalis_lumborum_l",
      "rhomboid_major_l",
      "pectoralis_minor_r",
      "lateral_pterygoid_l",
      "medial_pterygoid_r",
      "psoas_major_l",
      "vastus_intermedius_l",
      "tibialis_posterior_r",
      "plantaris_l",
    ]) {
      assert.equal(muscleDissectionLayer(id), "deep", id);
      assert.equal(isSuperficialDissection(id), false, id);
    }
  });

  it("classifies every packed catalog stem as superficial or deep", () => {
    const metaPath = join(here, "../../public/muscles/muscles.meta.json");
    assert.ok(existsSync(metaPath));
    const meta = JSON.parse(readFileSync(metaPath, "utf8")) as MusclesMeta;
    for (const m of meta.catalog) {
      const layer = muscleDissectionLayer(m.id, m.stem);
      assert.ok(layer === "superficial" || layer === "deep", m.id);
    }
    const superN = meta.catalog.filter((m) => isSuperficialDissection(m.id, m.stem)).length;
    const deepN = meta.catalog.length - superN;
    assert.ok(superN > 80, `expected a substantial superficial set, got ${superN}`);
    assert.ok(deepN > 80, `expected a substantial deep set, got ${deepN}`);
  });
});
