import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";
import { fasciaEdgeColors } from "./fascia-edge.ts";
import { parseBp3dIliotibial } from "./bp3d-iliotibial.ts";
import { createMuscleMaterial } from "./bp3d-muscles.ts";
import type { OrgansMeta } from "./hra-organs.ts";

const pub = join(dirname(fileURLToPath(import.meta.url)), "../../public");
const b = readFileSync(join(pub, "muscles/iliotibial.bin"));
const itb = parseBp3dIliotibial(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer,
  JSON.parse(readFileSync(join(pub, "muscles/iliotibial.meta.json"), "utf8")) as OrgansMeta);

describe("iliotibial tract display: muted, translucent fascia with a soft rim", () => {
  it("matte linea-alba-like material, opacity 0.92, vertex colours", () => {
    const m = createMuscleMaterial("iliotibial_tract", "iliotibial_tract_l");
    assert.equal(m.opacity, 0.92); assert.ok(m.transparent && m.vertexColors);
    assert.equal(m.clearcoat, 0); assert.ok(m.roughness >= 0.7);
    // no paler than the linea alba (0x9c766c)
    assert.ok(m.color.getHex() <= 0x9c766c, m.color.getHexString());
  });
  for (const e of itb.catalog) {
    it(`${e.id}: rim fades to the muscle tone, interior keeps the fascia tone`, () => {
      const pos = itb.positions.subarray(e.v0 * 3, (e.v0 + e.verts) * 3);
      const idx = itb.indices.subarray(e.i0, e.i0 + e.indices);
      const { colors, rimVerts } = fasciaEdgeColors(pos, idx, 0x8f675e, 0x8c4a42);
      assert.ok(rimVerts > 100, `${rimVerts} rim verts`);
      let full = 0, edge = 0;
      for (let i = 0; i < e.verts; i++) { const g = colors[i * 3 + 1]!; if (g > 0.999) full++; if (g < 0.8) edge++; }
      assert.ok(full > e.verts * 0.4, `interior ${full}/${e.verts}`);
      assert.ok(edge > 0, "rim tinted");
    });
  }
});
