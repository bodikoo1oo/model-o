import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { describe, it } from "node:test";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseBodyPartsSkeleton, type SkeletonMeta } from "./bp3d-bones.ts";
import { decodeBodyPartsMuscles, type MusclesMeta } from "./bp3d-muscles.ts";
import { parseHraOrgans, type OrgansMeta } from "./hra-organs.ts";
import { meshQuality, qualityFails, sourceAlignFails, MUSCLE_QUALITY, BONE_QUALITY, ORGAN_QUALITY, type MeshQuality } from "./shape-quality.ts";
import { isSuperficialDissection } from "./muscle-layers.ts";

const here = dirname(fileURLToPath(import.meta.url));
const publicDir = join(here, "../../public");

function loadBuf(rel: string): ArrayBuffer {
  const raw = readFileSync(join(publicDir, rel));
  return raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength);
}

function fmt(id: string, q: MeshQuality, fails: string[]): string {
  return `${id}  slivers ${q.sliversLt5deg}/${q.faces}  spikes ${q.spikeEdges}  folds ${q.foldEdges}  deg ${q.degenerate}  min∠ ${q.minAngleDeg.toFixed(1)}°  ${fails.join(", ")}`;
}

describe("packed mesh shape quality", () => {
  it("keeps every packed bone free of folds, spikes and a high sliver fraction", () => {
    const meta = JSON.parse(readFileSync(join(publicDir, "bones/skeleton.meta.json"), "utf8")) as SkeletonMeta;
    const data = parseBodyPartsSkeleton(loadBuf("bones/skeleton.bin"), meta);
    const bad: string[] = [];
    for (const b of data.catalog) {
      const q = meshQuality(data.positions, b.v0, b.verts, data.indices, b.i0, b.indices);
      const fails = qualityFails(q, BONE_QUALITY);
      if (fails.length) bad.push(fmt(b.english, q, fails));
    }
    assert.equal(bad.length, 0, `bones with broken shape:\n${bad.slice(0, 30).join("\n")}`);
  });

  it("keeps every packed organ free of folds, spikes and a high sliver fraction", () => {
    const meta = JSON.parse(readFileSync(join(publicDir, "organs/organs.meta.json"), "utf8")) as OrgansMeta;
    const data = parseHraOrgans(loadBuf("organs/organs.bin"), meta);
    const bad: string[] = [];
    for (const o of data.catalog) {
      const q = meshQuality(data.positions, o.v0, o.verts, data.indices, o.i0, o.indices);
      const fails = qualityFails(q, ORGAN_QUALITY);
      if (fails.length) bad.push(fmt(o.id, q, fails));
    }
    assert.equal(bad.length, 0, `organs with broken shape:\n${bad.join("\n")}`);
  });

  it("keeps every packed muscle free of folds, spikes and a high sliver fraction, and close to its post-warp source after rigid+scale", async () => {
    const meta = JSON.parse(readFileSync(join(publicDir, "muscles/muscles.meta.json"), "utf8")) as MusclesMeta;
    const data = await decodeBodyPartsMuscles(loadBuf("muscles/muscles.bin"), meta);
    const qPath = join(publicDir, "muscles/shape-quality.json");
    const packedSidecar = existsSync(qPath) ? JSON.parse(readFileSync(qPath, "utf8")) as {
      corresponding_sample?: string[];
      per_muscle: Record<string, {
        mean_to_source_mm: number | null;
        hausdorff_to_source_mm: number | null;
        corr_mean_to_source_mm?: number | null;
        corr_hausdorff_to_source_mm?: number | null;
        align_method?: string;
        spike_edges?: number;
        fold_edges?: number;
      }>;
    } : null;
    const badShape: string[] = [];
    const badAlign: string[] = [];
    for (const m of data.catalog) {
      const q = meshQuality(data.positions, m.v0, m.verts, data.indices, m.i0, m.indices);
      const fails = qualityFails(q, MUSCLE_QUALITY);
      if (fails.length) badShape.push(fmt(m.id, q, fails));
      const row = packedSidecar?.per_muscle?.[m.id];
      // Official 99% long edges / intercostal folds are inherited; a pack
      // must not invent extra folds or spikes vs the sidecar snapshot.
      if (row && row.spike_edges != null && q.spikeEdges > row.spike_edges) {
        badShape.push(`${m.id}  new spikes ${q.spikeEdges} > sidecar ${row.spike_edges}`);
      }
      if (row && row.fold_edges != null && q.foldEdges > row.fold_edges) {
        badShape.push(`${m.id}  new folds ${q.foldEdges} > sidecar ${row.fold_edges}`);
      }
      if (row && (row as { degenerate?: number }).degenerate != null && q.degenerate > (row as { degenerate: number }).degenerate) {
        badShape.push(`${m.id}  new degenerates ${q.degenerate} > sidecar ${(row as { degenerate: number }).degenerate}`);
      }
      if (row && (row.align_method === "corresponding" || row.align_method === "corresponding_official_seat" || row.corr_mean_to_source_mm != null)) {
        const aFails = sourceAlignFails({
          meanMm: row.corr_mean_to_source_mm ?? null,
          hausdorffMm: row.corr_hausdorff_to_source_mm ?? null,
        });
        if (aFails.length) badAlign.push(`${m.id}  corr mean ${row.corr_mean_to_source_mm}  haus ${row.corr_hausdorff_to_source_mm}  ${aFails.join(", ")}`);
      }
      const decMean = (row as { decimate_mean_mm?: number } | undefined)?.decimate_mean_mm;
      const decHaus = (row as { decimate_hausdorff_mm?: number } | undefined)?.decimate_hausdorff_mm;
      if (decMean != null && decHaus != null && (decMean > 4 || decHaus > 16)) {
        badAlign.push(`${m.id}  decimate mean ${decMean}  haus ${decHaus}`);
      }
      const officialFaces = (row as { official_faces?: number } | undefined)?.official_faces;
      if (officialFaces != null && officialFaces > 0 && isSuperficialDissection(m.id, m.stem)) {
        const ratio = m.indices / 3 / officialFaces;
        const minRatio = 0.99;
        if (ratio < minRatio) {
          badAlign.push(`${m.id}  face ratio ${ratio.toFixed(3)} (${m.indices / 3}/${officialFaces})`);
        }
      }
      const officialBoundary = (row as { official_boundary?: number } | undefined)?.official_boundary;
      const packedBoundary = (row as { packed_boundary?: number } | undefined)?.packed_boundary;
      if (officialBoundary != null && packedBoundary != null && officialBoundary > 0 && isSuperficialDissection(m.id, m.stem)) {
        if (packedBoundary / officialBoundary < 0.99 || packedBoundary / officialBoundary > 1.01) {
          badAlign.push(`${m.id}  boundary ${packedBoundary} vs official ${officialBoundary}`);
        }
      }
    }
    assert.equal(badShape.length, 0, `muscles with broken shape:\n${badShape.slice(0, 40).join("\n")}`);
    assert.ok(packedSidecar, "public/muscles/shape-quality.json is missing; rebuild the pack");
    const sample = packedSidecar.corresponding_sample ?? Object.keys(packedSidecar.per_muscle).filter((id) => packedSidecar.per_muscle[id].corr_mean_to_source_mm != null);
    assert.ok(sample.length >= 8, "sidecar is missing corresponding-vertex alignment samples; rebuild the pack");
    assert.equal(badAlign.length, 0, `muscles far from their source after rigid+scale:\n${badAlign.slice(0, 40).join("\n")}`);
  });
});
