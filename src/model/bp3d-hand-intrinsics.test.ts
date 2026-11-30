import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseBp3dHandIntrinsics, HAND_INTRINSIC_STEMS } from "./bp3d-hand-intrinsics.ts";
import { isSuperficialDissection } from "./muscle-layers.ts";
import type { OrgansMeta } from "./hra-organs.ts";

const here = dirname(fileURLToPath(import.meta.url));
const binPath = join(here, "../../public/muscles/hand-intrinsics.bin");
const metaPath = join(here, "../../public/muscles/hand-intrinsics.meta.json");

describe("BodyParts3D hand intrinsic sidecar", () => {
  it("packs official lumbricals and interossei without rebuilding MUS2", () => {
    assert.ok(existsSync(binPath) && existsSync(metaPath));
    const meta = JSON.parse(readFileSync(metaPath, "utf8")) as OrgansMeta;
    assert.equal(meta.license, "CC-BY-4.0");
    const buf = readFileSync(binPath);
    const data = parseBp3dHandIntrinsics(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), meta);
    assert.equal(data.catalog.length, 6);
    for (const stem of HAND_INTRINSIC_STEMS) {
      const l = data.catalog.find((o) => o.id === `${stem}_l`);
      const r = data.catalog.find((o) => o.id === `${stem}_r`);
      assert.ok(l && r, `missing ${stem}`);
      assert.ok(l.centroid[0] > 0.10, `${stem}_l should be on the person's left (+X)`);
      assert.ok(r.centroid[0] < -0.10, `${stem}_r should be on the person's right (−X)`);
      assert.equal(l.joint, "wristL");
      assert.equal(r.joint, "wristR");
      assert.ok(isSuperficialDissection(`${stem}_l`, stem));
    }
    const lumR = data.catalog.find((o) => o.id === "lumbricals_of_hand_r")!;
    assert.equal(lumR.verts, 3008);
  });
});
