import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseBp3dCartilage, LARYNGEAL_CARTILAGE_IDS, CARTILAGE_COLOR, createCartilageMaterial } from "./bp3d-cartilage.ts";
import type { OrgansMeta } from "./hra-organs.ts";

const here = dirname(fileURLToPath(import.meta.url));
const binPath = join(here, "../../public/cartilage/laryngeal.bin");
const metaPath = join(here, "../../public/cartilage/laryngeal.meta.json");

describe("BodyParts3D laryngeal cartilage pack", () => {
  it("packs official thyroid, cricoid, arytenoid and epiglottis and does not invent a thyroid gland", () => {
    assert.ok(existsSync(binPath) && existsSync(metaPath));
    const meta = JSON.parse(readFileSync(metaPath, "utf8")) as OrgansMeta & { missing_in_source?: string[] };
    assert.equal(meta.license, "CC-BY-4.0");
    assert.ok((meta.missing_in_source ?? []).includes("thyroid_gland"));
    const buf = readFileSync(binPath);
    const data = parseBp3dCartilage(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), meta);
    const ids = data.catalog.map((o) => o.id);
    for (const id of LARYNGEAL_CARTILAGE_IDS) {
      assert.ok(ids.includes(id), `missing ${id}`);
    }
    const thyroid = data.catalog.find((o) => o.id === "thyroid_cartilage")!;
    assert.equal(thyroid.verts, 1360);
    assert.equal(thyroid.joint, "neck");
    const thyroidExtra = thyroid as typeof thyroid & { fma?: string };
    assert.ok(thyroidExtra.fma === "FMA55099" || thyroid.ontology.includes("55099"));
    // Midline neck, anterior, below the mandible / above the sternum.
    const c = thyroid.centroid;
    assert.ok(Math.abs(c[0]) < 0.02, `thyroid not mid-sagittal: x=${c[0]}`);
    assert.ok(c[1] > 1.30 && c[1] < 1.50, `thyroid y ${c[1]} out of neck band`);
    assert.ok(c[2] > 0.04, `thyroid not anterior: z=${c[2]}`);
    const mat = createCartilageMaterial();
    assert.equal(mat.color.getHex(), CARTILAGE_COLOR);
    mat.dispose();
  });
});
