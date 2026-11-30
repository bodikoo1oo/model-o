import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { ANSUR_STATURE_MM } from "./body.ts";
import { SKIN_BONES } from "./body-skin.ts";
import { parseHraOrgans, FAT_THIN_SHELL_IDS, orientShellFacesOutward, dropInwardShellFaces, type OrgansMeta } from "./hra-organs.ts";
import { parseMakeHumanSkin } from "./mh-skin.ts";

const here = dirname(fileURLToPath(import.meta.url));
const fatBin = join(here, "../../public/fat/fat.bin");
const fatMeta = join(here, "../../public/fat/fat.meta.json");
const skinBin = join(here, "../../public/skin/female-ansur.bin");

const REQUIRED = [
  "subcutaneous_abdominal_fat",
  "mammary_l",
  "mammary_r",
  "breast_fat_l",
  "breast_fat_r",
  "suspensory_ligament_breast_l",
  "suspensory_ligament_breast_r",
] as const;

const PAIRS: [string, string][] = [
  ["mammary_l", "mammary_r"],
  ["breast_fat_l", "breast_fat_r"],
  ["suspensory_ligament_breast_l", "suspensory_ligament_breast_r"],
];

describe("HuBMAP HRA female fat and mammary", () => {
  const raw = readFileSync(fatBin);
  const meta = JSON.parse(readFileSync(fatMeta, "utf8")) as OrgansMeta;
  const parsed = parseHraOrgans(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength), meta);
  const sRaw = readFileSync(skinBin);
  const skin = parseMakeHumanSkin(sRaw.buffer.slice(sRaw.byteOffset, sRaw.byteOffset + sRaw.byteLength));

  it("is an ORG1 pack at ANSUR stature with CC BY 4.0 attribution", () => {
    assert.equal(meta.license, "CC-BY-4.0");
    assert.match(meta.attribution, /Browne/);
    assert.match(meta.attribution, /Schlehlein/);
    assert.match(meta.attribution, /CC BY 4.0/);
    assert.match(meta.attribution, /Visible Human/);
    assert.equal(parsed.catalog.length, 7);
    assert.equal(parsed.catalog.length, meta.organs);
    const stature = ANSUR_STATURE_MM / 1000;
    assert.ok(Math.abs(parsed.stature - stature) < 1e-6, `header stature ${parsed.stature}`);
    assert.equal(parsed.indices.length % 3, 0);
    for (let i = 0; i < parsed.positions.length; i++) {
      assert.ok(Number.isFinite(parsed.positions[i]), "positions finite");
    }
  });

  it("packs the official abdominal fat, mammary, breast fat and Cooper ligaments", () => {
    const ids = new Set(parsed.catalog.map((o) => o.id));
    for (const id of REQUIRED) assert.ok(ids.has(id), `missing ${id}`);
    for (const tissue of parsed.catalog) {
      assert.ok(tissue.uk.trim().length > 0, `missing uk for ${tissue.id}`);
      assert.ok(tissue.latin.trim().length > 0, `missing latin for ${tissue.id}`);
      assert.ok(tissue.ontology.trim().length > 0, `missing ontology for ${tissue.id}`);
      assert.ok(Number.isInteger(tissue.jointIndex) && tissue.jointIndex >= 0 && tissue.jointIndex < SKIN_BONES.length);
      assert.equal(SKIN_BONES[tissue.jointIndex], tissue.joint, `${tissue.id} joint mismatch`);
      assert.ok(tissue.verts >= 3 && tissue.indices >= 3, `${tissue.id} empty`);
      assert.ok(tissue.parts.length >= 1, `${tissue.id} has no official parts`);
      assert.ok(tissue.v0 + tissue.verts <= parsed.positions.length / 3);
      let maxI = 0;
      for (let i = 0; i < tissue.indices; i++) {
        const idx = parsed.indices[tissue.i0 + i];
        if (idx > maxI) maxI = idx;
      }
      assert.ok(maxI < tissue.verts, `${tissue.id} local index ${maxI} >= ${tissue.verts}`);
    }
    assert.ok((meta as { missing_in_source?: string[] }).missing_in_source?.includes("full_body_subcutaneous_fat"));
  });

  it("keeps left/right breast tissues on the labeled side and roughly symmetric", () => {
    for (const [leftId, rightId] of PAIRS) {
      const L = parsed.catalog.find((o) => o.id === leftId)!;
      const R = parsed.catalog.find((o) => o.id === rightId)!;
      assert.ok(L.centroid[0] > 0.04, `${leftId} centroid x=${L.centroid[0]}`);
      assert.ok(R.centroid[0] < -0.04, `${rightId} centroid x=${R.centroid[0]}`);
      const dx = Math.abs(L.centroid[0] + R.centroid[0]);
      assert.ok(dx < 0.01, `${leftId}/${rightId} mid-sagittal offset ${dx * 1000} mm`);
    }
  });

  it("sits under the MakeHuman skin front and above the mid-coronal plane", () => {
    const nSkin = skin.positions.length / 3;
    const frontAt = (y: number, band = 0.03) => {
      let z = -Infinity;
      for (let i = 0; i < nSkin; i++) {
        const py = skin.positions[i * 3 + 1];
        const px = skin.positions[i * 3];
        if (Math.abs(py - y) <= band && Math.abs(px) < 0.17) {
          const pz = skin.positions[i * 3 + 2];
          if (pz > z) z = pz;
        }
      }
      return z;
    };
    for (const tissue of parsed.catalog) {
      let zmax = -Infinity;
      let zmin = Infinity;
      for (let i = 0; i < tissue.verts; i++) {
        const z = parsed.positions[(tissue.v0 + i) * 3 + 2];
        if (z > zmax) zmax = z;
        if (z < zmin) zmin = z;
      }
      const midY = tissue.centroid[1];
      const skinFront = frontAt(midY);
      assert.ok(Number.isFinite(skinFront) && skinFront > 0, `${tissue.id} no skin front at y=${midY}`);
      // 8 mm seat margin plus a 4 mm clamp slack; allow 6 mm of raster/quantize leftover.
      assert.ok(zmax <= skinFront + 0.006, `${tissue.id} zmax ${zmax} pokes skin front ${skinFront}`);
      assert.ok(zmin > 0.04, `${tissue.id} zmin ${zmin} is still behind the mid-coronal plane`);
    }
  });
});

describe("HRA breast fat thin shells", () => {
  it("drops the inner wall of official breast fat without moving vertices", () => {
    const meta = JSON.parse(readFileSync(fatMeta, "utf8")) as OrgansMeta;
    const buf = readFileSync(fatBin);
    const parsed = parseHraOrgans(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), meta);
    for (const id of FAT_THIN_SHELL_IDS) {
      const organ = parsed.catalog.find((o) => o.id === id);
      assert.ok(organ, `missing ${id}`);
      const pos = new Float32Array(organ.verts * 3);
      for (let i = 0; i < organ.verts; i++) {
        const s = (organ.v0 + i) * 3;
        pos[i * 3] = parsed.positions[s];
        pos[i * 3 + 1] = parsed.positions[s + 1];
        pos[i * 3 + 2] = parsed.positions[s + 2];
      }
      const packed = new Uint16Array(organ.indices);
      for (let i = 0; i < organ.indices; i++) packed[i] = parsed.indices[organ.i0 + i];
      const posBefore = pos.slice();
      orientShellFacesOutward(pos, packed);
      const kept = dropInwardShellFaces(pos, packed);
      assert.deepEqual(Array.from(pos), Array.from(posBefore), `${id} vertices moved`);
      const frac = kept.length / 3 / (organ.indices / 3);
      assert.ok(frac >= 0.35 && frac <= 0.95, `${id} kept ${frac.toFixed(3)} of faces`);
    }
  });
});
