import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { ANSUR_STATURE_MM } from "./body.ts";
import { SKIN_BONES } from "./body-skin.ts";
import { parseBodyPartsSkeleton, type SkeletonMeta } from "./bp3d-bones.ts";
import { parseHraOrgans, createOrganMaterial, createOrganHighlightMaterial, inwardFaceFraction, THIN_SHELL_ORGAN_IDS, ORGAN_SHELL_MATERIAL, orientShellFacesOutward, dropInwardShellFaces, type OrgansMeta } from "./hra-organs.ts";
import * as THREE from "three";
import { parseMakeHumanSkin } from "./mh-skin.ts";

const here = dirname(fileURLToPath(import.meta.url));
const organBin = join(here, "../../public/organs/organs.bin");
const organMeta = join(here, "../../public/organs/organs.meta.json");
const skinBin = join(here, "../../public/skin/female-ansur.bin");
const boneBin = join(here, "../../public/bones/skeleton.bin");
const boneMeta = join(here, "../../public/bones/skeleton.meta.json");

const REQUIRED = [
  "brain",
  "heart",
  "lung_l",
  "lung_r",
  "liver",
  "spleen",
  "pancreas",
  "kidney_l",
  "kidney_r",
  "bladder",
  "small_intestine",
  "large_intestine",
  "uterus",
  "ovary_l",
  "ovary_r",
  "vagina",
];

describe("HuBMAP HRA female organs", () => {
  const raw = readFileSync(organBin);
  const meta = JSON.parse(readFileSync(organMeta, "utf8")) as OrgansMeta;
  const parsed = parseHraOrgans(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength), meta);

  it("is an ORG1 mesh at ANSUR stature with attribution and a full catalog", () => {
    assert.equal(meta.license, "CC-BY-4.0");
    assert.match(meta.attribution, /Browne/);
    assert.match(meta.attribution, /Schlehlein/);
    assert.match(meta.attribution, /CC BY 4.0/);
    assert.ok(parsed.catalog.length >= 20 && parsed.catalog.length <= 40, `organs ${parsed.catalog.length}`);
    assert.equal(parsed.catalog.length, meta.organs);
    const stature = ANSUR_STATURE_MM / 1000;
    assert.ok(Math.abs(parsed.stature - stature) < 1e-6, `header stature ${parsed.stature}`);
    assert.ok(parsed.ymin > 0.5 && parsed.ymin < 0.9, `lowest organ y ${parsed.ymin}`);
    assert.ok(parsed.ymax <= stature + 0.01, `organ crown ${parsed.ymax} vs ${stature}`);
    assert.ok(parsed.positions.length / 3 > 10000, `verts ${parsed.positions.length / 3}`);
    assert.equal(parsed.indices.length % 3, 0);
    for (let i = 0; i < parsed.positions.length; i++) {
      assert.ok(Number.isFinite(parsed.positions[i]), "positions finite");
    }
  });

  it("gives every organ a Ukrainian and Latin label and a valid MANN-K joint", () => {
    const ids = new Set(parsed.catalog.map((o) => o.id));
    for (const id of REQUIRED) assert.ok(ids.has(id), `missing ${id}`);
    for (const organ of parsed.catalog) {
      assert.ok(organ.uk.trim().length > 0, `missing uk for ${organ.id}`);
      assert.ok(organ.latin.trim().length > 0, `missing latin for ${organ.id}`);
      assert.ok(Number.isInteger(organ.jointIndex) && organ.jointIndex >= 0 && organ.jointIndex < SKIN_BONES.length);
      assert.equal(SKIN_BONES[organ.jointIndex], organ.joint, `${organ.id} joint mismatch`);
      assert.ok(organ.verts >= 3 && organ.indices >= 3, `${organ.id} empty`);
      assert.ok(organ.v0 + organ.verts <= parsed.positions.length / 3);
      assert.ok(organ.i0 + organ.indices <= parsed.indices.length);
      let maxI = 0;
      for (let i = 0; i < organ.indices; i++) {
        const idx = parsed.indices[organ.i0 + i];
        if (idx > maxI) maxI = idx;
      }
      assert.ok(maxI < organ.verts, `${organ.id} local index ${maxI} >= ${organ.verts}`);
    }
  });

  it("keeps trunk organs inside the skin body cavity", () => {
    // Head organs are tested against the neurocranium and orbits in
    // containment.test.ts: the BP3D vault sits anterior of a mid-coronal
    // envelope centred on z = 0, which is the wrong container for the brain.
    const skinRaw = readFileSync(skinBin);
    const skin = parseMakeHumanSkin(skinRaw.buffer.slice(skinRaw.byteOffset, skinRaw.byteOffset + skinRaw.byteLength));
    const sv = skin.positions;
    const n = sv.length / 3;
    const stations: Array<{ y: number; xmin: number; xmax: number; zmin: number; zmax: number }> = [];
    for (let y = 0.6; y <= 1.45; y += 0.03) {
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
    assert.ok(stations.length > 10, `skin stations ${stations.length}`);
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
      if (organ.joint === "head") continue;
      let outside = 0;
      for (let i = 0; i < organ.verts; i++) {
        const s = (organ.v0 + i) * 3;
        const x = parsed.positions[s], y = parsed.positions[s + 1], z = parsed.positions[s + 2];
        const e = stationAt(y);
        if (x < e.xmin || x > e.xmax || z < e.zmin || z > e.zmax) outside++;
      }
      const frac = outside / organ.verts;
      assert.ok(frac < 0.05, `${organ.id} verts outside the skin torso AABB+20 mm: ${(frac * 100).toFixed(2)}%`);
    }
  });

  it("does not grossly intersect the skeleton", () => {
    const bRaw = readFileSync(boneBin);
    const bMeta = JSON.parse(readFileSync(boneMeta, "utf8")) as SkeletonMeta;
    const bones = parseBodyPartsSkeleton(bRaw.buffer.slice(bRaw.byteOffset, bRaw.byteOffset + bRaw.byteLength), bMeta);
    const cavityJoint = new Set(["pelvis", "head"]);
    const cage = (english: string) => {
      const n = english.toLowerCase();
      return (
        n.includes("rib") || n.includes("sternum") || n.includes("xiphoid") ||
        n.includes("manubrium") || n.includes("costal") || n.includes("vertebra") ||
        n.includes("atlas") || n.includes("axis") || n.includes("disc")
      );
    };
    const boxes = bones.catalog.filter((bone) => !cavityJoint.has(bone.joint) && !cage(bone.english)).map((bone) => {
      let minx = Infinity, miny = Infinity, minz = Infinity;
      let maxx = -Infinity, maxy = -Infinity, maxz = -Infinity;
      for (let i = 0; i < bone.verts; i++) {
        const s = (bone.v0 + i) * 3;
        const x = bones.positions[s], y = bones.positions[s + 1], z = bones.positions[s + 2];
        if (x < minx) minx = x; if (y < miny) miny = y; if (z < minz) minz = z;
        if (x > maxx) maxx = x; if (y > maxy) maxy = y; if (z > maxz) maxz = z;
      }
      // Shrink so contact at a fossa is not counted as "inside".
      const mx = (maxx - minx) * 0.15, my = (maxy - miny) * 0.15, mz = (maxz - minz) * 0.15;
      return {
        joint: bone.joint,
        minx: minx + mx, miny: miny + my, minz: minz + mz,
        maxx: maxx - mx, maxy: maxy - my, maxz: maxz - mz,
      };
    });
    const inside = (x: number, y: number, z: number, skipHead = false) => {
      for (const b of boxes) {
        if (skipHead && b.joint === "head") continue;
        if (x >= b.minx && x <= b.maxx && y >= b.miny && y <= b.maxy && z >= b.minz && z <= b.maxz) return true;
      }
      return false;
    };
    for (const organ of parsed.catalog) {
      const c = organ.centroid;
      // Eyes sit in the bony orbit, the brain in the cranial cavity — that is
      // anatomy, not a gross intersection with a long bone or rib.
      const skipHead = organ.joint === "head";
      assert.ok(!inside(c[0], c[1], c[2], skipHead), `${organ.id} centroid sits inside a bone AABB`);
      let hits = 0;
      for (let i = 0; i < organ.verts; i++) {
        const s = (organ.v0 + i) * 3;
        if (inside(parsed.positions[s], parsed.positions[s + 1], parsed.positions[s + 2], skipHead)) hits++;
      }
      const frac = hits / organ.verts;
      assert.ok(frac < 0.15, `${organ.id} has ${(frac * 100).toFixed(1)}% verts inside bone AABBs`);
    }
  });

  it("treats the heart and intestines as thin official shells and does not drop flipped faces", () => {
    // Packed HRA heart / small intestine / large intestine are hollow
    // walls a few millimetres thick (~30–50% of faces wind toward the
    // centroid). They are not missing-face meshes. FrontSide was
    // dropping flipped outer patches and reading as black speckle
    // (shot 130). The material flags fix that without inventing volume.
    for (const id of THIN_SHELL_ORGAN_IDS) {
      const organ = parsed.catalog.find((o) => o.id === id);
      assert.ok(organ, `missing ${id}`);
      const frac = inwardFaceFraction(
        parsed.positions,
        organ.v0,
        organ.verts,
        parsed.indices,
        organ.i0,
        organ.indices,
      );
      assert.ok(
        frac > 0.20,
        `${id} inward-face fraction ${frac.toFixed(3)} is too low to be a thin shell — check the diagnosis`,
      );
    }
    // Thicker official organs should stay well below that band.
    for (const id of ["liver", "spleen"] as const) {
      const organ = parsed.catalog.find((o) => o.id === id);
      assert.ok(organ, `missing ${id}`);
      const frac = inwardFaceFraction(
        parsed.positions,
        organ.v0,
        organ.verts,
        parsed.indices,
        organ.i0,
        organ.indices,
      );
      assert.ok(frac < 0.15, `${id} inward-face fraction ${frac.toFixed(3)} unexpectedly high`);
    }
    const heart = createOrganMaterial("heart");
    const gut = createOrganMaterial("large_intestine");
    const liver = createOrganMaterial("liver");
    const hi = createOrganHighlightMaterial();
    for (const mat of [heart, gut, liver, hi]) {
      assert.equal(mat.side, THREE.DoubleSide);
      assert.equal(mat.depthWrite, true);
      assert.equal(mat.polygonOffset, true);
      assert.equal(mat.polygonOffsetFactor, ORGAN_SHELL_MATERIAL.polygonOffsetFactor);
      assert.equal(mat.polygonOffsetUnits, ORGAN_SHELL_MATERIAL.polygonOffsetUnits);
      mat.dispose();
    }
    const eye = createOrganMaterial("eye_l");
    assert.equal(eye.side, THREE.FrontSide);
    assert.ok(eye.roughness >= 0.65);
    eye.dispose();
  });

  it("re-orients thin shells and drops the inner wall without moving official vertices", () => {
    for (const id of ["heart", "small_intestine", "large_intestine", "kidney_l", "kidney_r", "bladder", "eye_l", "eye_r"]) {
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
      const before = packed.slice();
      const posBefore = pos.slice();
      orientShellFacesOutward(pos, packed);
      const kept = dropInwardShellFaces(pos, packed);
      assert.deepEqual(Array.from(pos), Array.from(posBefore), `${id} vertices moved`);
      // Packed source is not mutated — we copied first; compare against the live packed buffer via before's source.
      const src = new Uint16Array(organ.indices);
      for (let i = 0; i < organ.indices; i++) src[i] = parsed.indices[organ.i0 + i];
      assert.deepEqual(Array.from(src), Array.from(before), `${id} packed indices mutated`);
      const frac = kept.length / 3 / (organ.indices / 3);
      assert.ok(frac >= 0.35 && frac <= 0.90, `${id} kept ${frac.toFixed(3)} of faces, expected an outer wall`);
      // Global-centroid inward is the right leftover check for compact
      // organs (heart, kidney, bladder). A coiled intestine still has
      // ~30–40% of its *outer* wall pointing at the organ centroid, so
      // that metric is not used there — the keep fraction is.
      if (id !== "small_intestine" && id !== "large_intestine") {
        const keptInward = inwardFaceFraction(pos, 0, organ.verts, kept, 0, kept.length);
        assert.ok(keptInward < 0.20, `${id} kept-wall inward fraction ${keptInward.toFixed(3)} still high`);
      }
    }
    // Official packed inward fractions must stay as measured — the filter is display-only.
    const heart = parsed.catalog.find((o) => o.id === "heart")!;
    const packedFrac = inwardFaceFraction(
      parsed.positions, heart.v0, heart.verts, parsed.indices, heart.i0, heart.indices,
    );
    assert.ok(packedFrac > 0.20, "packed heart inward fraction must remain the official thin-shell measurement");
  });
});
