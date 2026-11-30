import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { ANSUR_STATURE_MM } from "./body.ts";
import { SKIN_BONES } from "./body-skin.ts";
import { parseBp3dLineaAlba, seatLineaAlbaOnRectus, lineaAlbaRectusGaps, LINEA_ON_RECTUS_MAX_GAP_M, LINEA_ALBA_COLOR, LINEA_ALBA_PREVIOUS_TENDON_COLOR, LINEA_ALBA_ROUGHNESS, LINEA_ALBA_OPACITY, type LineaAlbaMeta } from "./bp3d-linea-alba.ts";
import { decodeBodyPartsMuscles, type MusclesMeta } from "./bp3d-muscles.ts";
import { parseMakeHumanSkin } from "./mh-skin.ts";
import { parseHraOrgans, type OrgansMeta } from "./hra-organs.ts";
import { seatMusclesInsideEnvelope } from "./muscle-envelope.ts";

const here = dirname(fileURLToPath(import.meta.url));
const binPath = join(here, "../../public/muscles/linea-alba.bin");
const metaPath = join(here, "../../public/muscles/linea-alba.meta.json");
const muscleBin = join(here, "../../public/muscles/muscles.bin");
const muscleMeta = join(here, "../../public/muscles/muscles.meta.json");
const skinBin = join(here, "../../public/skin/female-ansur.bin");

describe("BodyParts3D linea alba", () => {
  const raw = readFileSync(binPath);
  const meta = JSON.parse(readFileSync(metaPath, "utf8")) as LineaAlbaMeta;
  const parsed = parseBp3dLineaAlba(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength), meta);
  const entry = parsed.catalog[0]!;

  it("is an official CC BY 4.0 BodyParts3D sheet (FMA 11336 / FJ1448)", () => {
    assert.equal(meta.license, "CC-BY-4.0");
    assert.match(meta.attribution, /BodyParts3D/);
    assert.match(meta.attribution, /Database Center for Life Science/);
    assert.equal(parsed.catalog.length, 1);
    assert.equal(entry.id, "linea_alba");
    assert.equal(entry.uk, "біла лінія живота");
    assert.equal(entry.latin, "linea alba");
    assert.ok(entry.parts.includes("FJ1448"));
    assert.equal(SKIN_BONES[entry.jointIndex], "lumbar");
    const stature = ANSUR_STATURE_MM / 1000;
    assert.ok(Math.abs(parsed.stature - stature) < 1e-6);
    assert.ok(entry.verts >= 100 && entry.indices >= 100);
  });

  it("does not invent a rectus sheath or separate tendinous intersections", () => {
    assert.ok(meta.missing_in_source?.includes("rectus_sheath"));
    assert.ok(meta.missing_in_source?.includes("tendinous_intersections_as_separate_mesh"));
  });

  it("sits on the midline from the pubic region to the xiphoid and stays inside the skin", () => {
    let cx = 0, xmin = Infinity, xmax = -Infinity, ymin = Infinity, ymax = -Infinity;
    for (let i = 0; i < entry.verts; i++) {
      const x = parsed.positions[(entry.v0 + i) * 3];
      const y = parsed.positions[(entry.v0 + i) * 3 + 1];
      cx += x;
      if (x < xmin) xmin = x;
      if (x > xmax) xmax = x;
      if (y < ymin) ymin = y;
      if (y > ymax) ymax = y;
    }
    cx /= entry.verts;
    assert.ok(Math.abs(cx) < 0.01, `centroid x=${(cx * 1000).toFixed(1)} mm`);
    assert.ok(ymin < 0.85 && ymax > 1.15, `y span ${ymin.toFixed(3)}..${ymax.toFixed(3)} should run pubis to xiphoid`);

    const skinRaw = readFileSync(skinBin);
    const skin = parseMakeHumanSkin(skinRaw.buffer.slice(skinRaw.byteOffset, skinRaw.byteOffset + skinRaw.byteLength));
    const sv = skin.positions;
    const n = sv.length / 3;
    let outside = 0;
    for (let i = 0; i < entry.verts; i++) {
      const x = parsed.positions[(entry.v0 + i) * 3];
      const y = parsed.positions[(entry.v0 + i) * 3 + 1];
      const z = parsed.positions[(entry.v0 + i) * 3 + 2];
      const xs: number[] = [], zs: number[] = [];
      for (let j = 0; j < n; j++) {
        if (Math.abs(sv[j * 3 + 1] - y) < 0.03 && Math.abs(sv[j * 3] - x) < 0.04) {
          xs.push(sv[j * 3]);
          zs.push(sv[j * 3 + 2]);
        }
      }
      if (xs.length < 6) continue;
      const zmin = Math.min(...zs) - 0.02;
      const zmax = Math.max(...zs) + 0.02;
      if (z < zmin || z > zmax) outside++;
    }
    assert.ok(outside / entry.verts < 0.05, `${outside}/${entry.verts} outside local skin`);
  });

  it("has a width at 3 cm above the umbilicus within Beer et al. 2009 female normal range", () => {
    // Beer et al. 2009, Clin. Anat. 22:706–711, n=150 nulliparous women
    // 20–45 y, BMI < 30: mean 13 ± 7 mm at 3 cm above the umbilicus,
    // normal up to 22 mm (90th percentile). Official mesh is not scaled.
    const stations = meta.width_check?.stations;
    assert.ok(stations?.supraumbilical_3cm);
    assert.match(meta.width_check?.citation ?? "", /Beer/);
    assert.match(meta.width_check?.citation ?? "", /2009/);
    const w = stations!.supraumbilical_3cm.width_mm;
    assert.ok(typeof w === "number");
    assert.ok(w! >= 5 && w! <= 22, `supraumbilical width ${w} mm is outside Beer 2009 normal (up to 22 mm)`);
    // Xiphoid and infraumbilical official widths may sit at or just above
    // the 90th percentile of that female sample (TARO is a male source);
    // they must still be a narrow tendinous strip, not a diastasis.
    for (const key of ["xiphoid", "infraumbilical_2cm"] as const) {
      const ww = stations![key].width_mm;
      assert.ok(typeof ww === "number" && ww! >= 5 && ww! <= 25, `${key} width ${ww} mm`);
    }
  });

  it("already matches the packed rectus inter-rectus gap, so the rectus are not pulled", async () => {
    const mraw = readFileSync(muscleBin);
    const mmeta = JSON.parse(readFileSync(muscleMeta, "utf8")) as MusclesMeta;
    const mus = await decodeBodyPartsMuscles(
      mraw.buffer.slice(mraw.byteOffset, mraw.byteOffset + mraw.byteLength),
      mmeta,
    );
    const left = mus.catalog.find((m) => m.id === "rectus_abdominis_l");
    const right = mus.catalog.find((m) => m.id === "rectus_abdominis_r");
    assert.ok(left && right);
    const y = meta.mh_umbilicus_y ?? 1.0;
    const medial = (v0: number, verts: number, side: "l" | "r") => {
      const xs: number[] = [];
      for (let i = 0; i < verts; i++) {
        const yy = mus.positions[(v0 + i) * 3 + 1];
        if (Math.abs(yy - y) > 0.015) continue;
        xs.push(mus.positions[(v0 + i) * 3]);
      }
      assert.ok(xs.length > 20, `rectus ${side} verts at umbilicus`);
      return side === "l" ? Math.min(...xs) : Math.max(...xs);
    };
    const gap = medial(left!.v0, left!.verts, "l") - medial(right!.v0, right!.verts, "r");
    const official = (stationsWidthMm() ?? 16) / 1000;
    function stationsWidthMm() {
      return meta.width_check?.stations?.supraumbilical_3cm?.width_mm
        ?? meta.width_check?.stations?.infraumbilical_2cm?.width_mm;
    }
    // Packed medial gap should already be within a centimetre of the official strip.
    assert.ok(
      Math.abs(gap - official) < 0.012,
      `rectus gap ${(gap * 1000).toFixed(1)} mm vs official linea ${(official * 1000).toFixed(1)} mm`,
    );
  });

  it("lies on the seated rectus surface, not as a detached arc in front of it", async () => {
    const mraw = readFileSync(muscleBin);
    const mmeta = JSON.parse(readFileSync(muscleMeta, "utf8")) as MusclesMeta;
    const mus = await decodeBodyPartsMuscles(
      mraw.buffer.slice(mraw.byteOffset, mraw.byteOffset + mraw.byteLength),
      mmeta,
    );
    const skinRaw = readFileSync(skinBin);
    const skin = parseMakeHumanSkin(skinRaw.buffer.slice(skinRaw.byteOffset, skinRaw.byteOffset + skinRaw.byteLength));
    const fRaw = readFileSync(join(here, "../../public/fat/fat.bin"));
    const fMeta = JSON.parse(readFileSync(join(here, "../../public/fat/fat.meta.json"), "utf8")) as OrgansMeta;
    const fat = parseHraOrgans(fRaw.buffer.slice(fRaw.byteOffset, fRaw.byteOffset + fRaw.byteLength), fMeta);
    const seated = seatMusclesInsideEnvelope(mus, skin, fat).muscles;
    const packedGap = lineaAlbaRectusGaps(parsed, seated);
    assert.ok(packedGap.n > 100, `expected linea verts near rectus, got ${packedGap.n}`);
    // The display-time envelope moves the rectus; the packed strip must
    // be re-seated or it floats centimetres in front (shot 162, 61 mm).
    const seatedLinea = seatLineaAlbaOnRectus(parsed, seated);
    const gap = lineaAlbaRectusGaps(seatedLinea, seated);
    assert.ok(
      gap.maxGapM <= LINEA_ON_RECTUS_MAX_GAP_M + 1e-4,
      `linea–rectus max gap ${(gap.maxGapM * 1000).toFixed(1)} mm exceeds ${(LINEA_ON_RECTUS_MAX_GAP_M * 1000).toFixed(0)} mm (packed was ${(packedGap.maxGapM * 1000).toFixed(1)} mm)`,
    );
  });

  it("paints the official strip as muted fascia, not a bright tendon tape", () => {
    // Paint only — official FMA 11336 / FJ1448 vertices are unchanged.
    assert.equal(entry.verts, 1114);
    const lum = (hex: number) => {
      const r = ((hex >> 16) & 255) / 255;
      const g = ((hex >> 8) & 255) / 255;
      const b = (hex & 255) / 255;
      const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
      return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
    };
    const sat = (hex: number) => {
      const r = ((hex >> 16) & 255) / 255;
      const g = ((hex >> 8) & 255) / 255;
      const b = (hex & 255) / 255;
      const max = Math.max(r, g, b), min = Math.min(r, g, b);
      const l = (max + min) / 2;
      return max === min ? 0 : (max - min) / (1 - Math.abs(2 * l - 1));
    };
    assert.ok(
      lum(LINEA_ALBA_COLOR) < lum(LINEA_ALBA_PREVIOUS_TENDON_COLOR) - 0.08,
      `fascia luminance ${lum(LINEA_ALBA_COLOR).toFixed(3)} is not clearly darker than tendon ${lum(LINEA_ALBA_PREVIOUS_TENDON_COLOR).toFixed(3)}`,
    );
    assert.ok(sat(LINEA_ALBA_COLOR) <= sat(LINEA_ALBA_PREVIOUS_TENDON_COLOR) + 0.05, "fascia should not be more saturated than the old tendon pale");
    assert.ok(LINEA_ALBA_ROUGHNESS >= 0.5, `roughness ${LINEA_ALBA_ROUGHNESS} should be at least muscle-like`);
    assert.ok(LINEA_ALBA_OPACITY < 1 && LINEA_ALBA_OPACITY >= 0.8, `opacity ${LINEA_ALBA_OPACITY} should be slightly translucent, not a hole`);
  });
});
