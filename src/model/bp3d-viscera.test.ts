import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { ANSUR_STATURE_MM } from "./body.ts";
import { SKIN_BONES } from "./body-skin.ts";
import { parseBp3dViscera, type VisceraMeta } from "./bp3d-viscera.ts";
import { parseHraOrgans, type OrgansMeta } from "./hra-organs.ts";
import { parseMakeHumanSkin } from "./mh-skin.ts";

const here = dirname(fileURLToPath(import.meta.url));
const visceraBin = join(here, "../../public/organs/viscera.bin");
const visceraMeta = join(here, "../../public/organs/viscera.meta.json");
const organBin = join(here, "../../public/organs/organs.bin");
const organMeta = join(here, "../../public/organs/organs.meta.json");
const skinBin = join(here, "../../public/skin/female-ansur.bin");

describe("BodyParts3D viscera (stomach and esophagus)", () => {
  const raw = readFileSync(visceraBin);
  const meta = JSON.parse(readFileSync(visceraMeta, "utf8")) as VisceraMeta;
  const parsed = parseBp3dViscera(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength), meta);

  it("is an ORG1 pack at ANSUR stature with CC BY 4.0 BodyParts3D attribution", () => {
    assert.equal(meta.license, "CC-BY-4.0");
    assert.match(meta.attribution, /BodyParts3D/);
    assert.match(meta.attribution, /Database Center for Life Science/);
    assert.match(meta.attribution, /CC Attribution 4.0/);
    const ids = parsed.catalog.map((o) => o.id).sort();
    assert.deepEqual(ids, ["esophagus", "stomach"]);
    const stature = ANSUR_STATURE_MM / 1000;
    assert.ok(Math.abs(parsed.stature - stature) < 1e-6, `header stature ${parsed.stature}`);
    for (const organ of parsed.catalog) {
      assert.ok(organ.uk.trim().length > 0, `missing uk for ${organ.id}`);
      assert.ok(organ.latin.trim().length > 0, `missing latin for ${organ.id}`);
      assert.ok(Number.isInteger(organ.jointIndex) && organ.jointIndex >= 0 && organ.jointIndex < SKIN_BONES.length);
      assert.equal(SKIN_BONES[organ.jointIndex], organ.joint, `${organ.id} joint mismatch`);
      assert.ok(organ.verts >= 3 && organ.indices >= 3, `${organ.id} empty`);
      let maxI = 0;
      for (let i = 0; i < organ.indices; i++) {
        const idx = parsed.indices[organ.i0 + i];
        if (idx > maxI) maxI = idx;
      }
      assert.ok(maxI < organ.verts, `${organ.id} local index ${maxI} >= ${organ.verts}`);
    }
  });

  it("does not invent a thyroid gland that is missing from BodyParts3D and HRA", () => {
    assert.ok(meta.missing_in_source?.includes("thyroid_gland"));
    assert.ok(!parsed.catalog.some((o) => /thyroid/i.test(o.id)));
    assert.match(meta.missing_in_source_note ?? "", /thyroid cartilage/);
  });

  it("places the stomach on the person's left and the esophagus near the midline", () => {
    // In MANN-K / Three.js, +X is the person's left. The pylorus may cross
    // the mid-sagittal plane; laterality is judged on the centroid.
    const st = parsed.catalog.find((o) => o.id === "stomach")!;
    const es = parsed.catalog.find((o) => o.id === "esophagus")!;
    const cx = (o: typeof st) => {
      let s = 0;
      for (let i = 0; i < o.verts; i++) s += parsed.positions[(o.v0 + i) * 3];
      return s / o.verts;
    };
    const stCx = cx(st);
    const esCx = cx(es);
    assert.ok(stCx > 0.015, `stomach centroid x=${(stCx * 1000).toFixed(1)} mm should be on the person's left`);
    assert.ok(Math.abs(esCx) < 0.03, `esophagus centroid x=${(esCx * 1000).toFixed(1)} mm should stay near the midline`);
  });

  it("keeps both organs inside the skin body cavity", () => {
    const skinRaw = readFileSync(skinBin);
    const skin = parseMakeHumanSkin(skinRaw.buffer.slice(skinRaw.byteOffset, skinRaw.byteOffset + skinRaw.byteLength));
    const sv = skin.positions;
    const n = sv.length / 3;
    const stations: Array<{ y: number; xmin: number; xmax: number; zmin: number; zmax: number }> = [];
    for (let y = 0.9; y <= 1.45; y += 0.03) {
      const xs: number[] = [];
      const zs: number[] = [];
      for (let i = 0; i < n; i++) {
        const py = sv[i * 3 + 1];
        const px = sv[i * 3];
        if (Math.abs(py - y) < 0.03 && Math.abs(px) < 0.17) {
          xs.push(px);
          zs.push(sv[i * 3 + 2]);
        }
      }
      if (xs.length < 12) continue;
      stations.push({
        y,
        xmin: Math.min(...xs) - 0.02,
        xmax: Math.max(...xs) + 0.02,
        zmin: Math.min(...zs) - 0.02,
        zmax: Math.max(...zs) + 0.02,
      });
    }
    assert.ok(stations.length > 8, `skin stations ${stations.length}`);
    const stationAt = (y: number) => {
      if (y <= stations[0].y) return stations[0];
      if (y >= stations[stations.length - 1].y) return stations[stations.length - 1];
      for (let i = 1; i < stations.length; i++) {
        if (y <= stations[i].y) {
          const t = (y - stations[i - 1].y) / (stations[i].y - stations[i - 1].y);
          const a = stations[i - 1], b = stations[i];
          return {
            y,
            xmin: a.xmin + t * (b.xmin - a.xmin),
            xmax: a.xmax + t * (b.xmax - a.xmax),
            zmin: a.zmin + t * (b.zmin - a.zmin),
            zmax: a.zmax + t * (b.zmax - a.zmax),
          };
        }
      }
      return stations[stations.length - 1];
    };
    for (const organ of parsed.catalog) {
      let outside = 0;
      for (let i = 0; i < organ.verts; i++) {
        const x = parsed.positions[(organ.v0 + i) * 3];
        const y = parsed.positions[(organ.v0 + i) * 3 + 1];
        const z = parsed.positions[(organ.v0 + i) * 3 + 2];
        const s = stationAt(y);
        if (x < s.xmin || x > s.xmax || z < s.zmin || z > s.zmax) outside++;
      }
      const frac = outside / organ.verts;
      assert.ok(frac < 0.05, `${organ.id} ${outside}/${organ.verts} (${(frac * 100).toFixed(1)}%) outside skin stations`);
    }
  });

  it("keeps the cardia continuous and the esophagus behind the official BP3D trachea", () => {
    const st = parsed.catalog.find((o) => o.id === "stomach")!;
    const es = parsed.catalog.find((o) => o.id === "esophagus")!;
    // Lower 15% of the esophagus vs nearest stomach vertex.
    const ys: number[] = [];
    for (let i = 0; i < es.verts; i++) ys.push(parsed.positions[(es.v0 + i) * 3 + 1]);
    const sorted = [...ys].sort((a, b) => a - b);
    const yCut = sorted[Math.floor(sorted.length * 0.15)]!;
    let gap = Infinity;
    for (let i = 0; i < es.verts; i++) {
      const ey = parsed.positions[(es.v0 + i) * 3 + 1];
      if (ey > yCut) continue;
      const ex = parsed.positions[(es.v0 + i) * 3];
      const ez = parsed.positions[(es.v0 + i) * 3 + 2];
      for (let j = 0; j < st.verts; j++) {
        const dx = parsed.positions[(st.v0 + j) * 3] - ex;
        const dy = parsed.positions[(st.v0 + j) * 3 + 1] - ey;
        const dz = parsed.positions[(st.v0 + j) * 3 + 2] - ez;
        const d = Math.hypot(dx, dy, dz);
        if (d < gap) gap = d;
      }
    }
    assert.ok(gap < 0.005, `cardia gap ${(gap * 1000).toFixed(1)} mm`);

    const ref = meta.bp3d_trachea_reference;
    assert.ok(ref && ref.packed === false);
    assert.equal(ref.fj, "FJ2541");
    assert.ok((ref.bands?.length ?? 0) >= 4, `trachea bands ${ref.bands?.length}`);
    assert.equal(ref.esophagus_posterior_at_every_band, true);
    for (const band of ref.bands) {
      assert.ok(
        band.eso_posterior_mm > 0,
        `eso not behind BP3D trachea at y=${band.y}: ${band.eso_posterior_mm} mm`,
      );
    }
    // The esophagus runs from the cardia into the neck.
    let esYmin = Infinity, esYmax = -Infinity, stYmax = -Infinity;
    for (let i = 0; i < es.verts; i++) {
      const y = parsed.positions[(es.v0 + i) * 3 + 1];
      if (y < esYmin) esYmin = y;
      if (y > esYmax) esYmax = y;
    }
    for (let i = 0; i < st.verts; i++) {
      const y = parsed.positions[(st.v0 + i) * 3 + 1];
      if (y > stYmax) stYmax = y;
    }
    assert.ok(esYmin < stYmax + 0.01, `eso ymin ${esYmin} should meet stomach ymax ${stYmax}`);
    assert.ok(esYmax > 1.35, `eso ymax ${esYmax} should reach the neck`);
  });

  it("does not require a behind-HRA-trachea target that would run through the spine", () => {
    // Sanity: the already-seated HRA trachea is much more posterior than
    // the official BP3D trachea reference — the reason the packer does
    // not chase it.
    const hraRaw = readFileSync(organBin);
    const hraMeta = JSON.parse(readFileSync(organMeta, "utf8")) as OrgansMeta;
    const hra = parseHraOrgans(hraRaw.buffer.slice(hraRaw.byteOffset, hraRaw.byteOffset + hraRaw.byteLength), hraMeta);
    const trachea = hra.catalog.find((o) => o.id === "trachea");
    assert.ok(trachea, "HRA trachea present");
    let zSum = 0;
    for (let i = 0; i < trachea!.verts; i++) zSum += hra.positions[(trachea!.v0 + i) * 3 + 2];
    const hraZ = zSum / trachea!.verts;
    const bp3dZ = meta.bp3d_trachea_reference?.bands?.[0]?.trachea_z_mean;
    assert.ok(typeof bp3dZ === "number");
    assert.ok(
      hraZ < bp3dZ! - 0.03,
      `expected HRA trachea (z=${hraZ.toFixed(3)}) to sit clearly behind BP3D trachea (z=${bp3dZ!.toFixed(3)})`,
    );
    const seat = (meta as VisceraMeta & { seat?: { esophagus?: { dz_vs_hra_trachea_not_applied?: number } } }).seat;
    assert.ok(typeof seat?.esophagus?.dz_vs_hra_trachea_not_applied === "number");
    assert.ok((seat!.esophagus!.dz_vs_hra_trachea_not_applied as number) < -0.04);
  });
});
