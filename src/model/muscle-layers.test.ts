import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { muscleDissectionLayer, isSuperficialDissection, isDefaultMuscleVisible } from "./muscle-layers.ts";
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
      "sternohyoid_r",
      "sternothyroid_l",
      "thyrohyoid_r",
      "omohyoid_l",
      "frontalis_l",
      "orbicularis_oris",
      "masseter_l",
      "temporalis_r",
      "gluteus_maximus_l",
      "gluteus_medius_r",
      "rectus_femoris_l",
      "gastrocnemius_medial_l",
      "calcaneal_tendon_l",
    ]) {
      assert.equal(muscleDissectionLayer(id), "superficial", id);
    }
  });

  it("parks platysma, intercostals and other deep sheets out of the default view", () => {
    for (const id of [
      "platysma_l",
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

  it("shows extraocular in the default muscle view so the orbits are not empty", () => {
    assert.equal(muscleDissectionLayer("extraocular_l"), "deep");
    assert.equal(isSuperficialDissection("extraocular_r", "extraocular"), false);
    assert.equal(isDefaultMuscleVisible("extraocular_l", "extraocular"), true);
    assert.equal(isDefaultMuscleVisible("extraocular_r"), true);
    assert.equal(muscleDissectionLayer("popliteus_l"), "deep");
    assert.equal(muscleDissectionLayer("plantaris_l"), "deep");
    assert.equal(isDefaultMuscleVisible("popliteus_l"), true);
    assert.equal(isDefaultMuscleVisible("plantaris_r", "plantaris"), true);
    assert.equal(isDefaultMuscleVisible("platysma_l"), false);
    assert.equal(isDefaultMuscleVisible("vastus_intermedius_l"), false);
    assert.equal(isDefaultMuscleVisible("tibialis_posterior_r"), false);
    assert.ok(isDefaultMuscleVisible("lumbricals_of_hand_l", "lumbricals_of_hand"));
    assert.ok(isDefaultMuscleVisible("dorsal_interossei_of_hand_r", "dorsal_interossei_of_hand"));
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
