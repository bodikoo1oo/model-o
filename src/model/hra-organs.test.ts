import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { ANSUR_STATURE_MM } from "./body.ts";
import { SKIN_BONES } from "./body-skin.ts";
import { parseBodyPartsSkeleton, type SkeletonMeta } from "./bp3d-bones.ts";
import { parseHraOrgans, type OrgansMeta } from "./hra-organs.ts";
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

  it("keeps organs inside the skin body cavity", () => {
    const skinRaw = readFileSync(skinBin);
    const skin = parseMakeHumanSkin(skinRaw.buffer.slice(skinRaw.byteOffset, skinRaw.byteOffset + skinRaw.byteLength));
    const sv = skin.positions;
    const n = sv.length / 3;
    const stations: Array<{ y: number; hx: number; hz: number }> = [];
    for (let y = 0.6; y <= 1.62; y += 0.03) {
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
        hx: 0.5 * (Math.max(...xs) - Math.min(...xs)) + 0.02,
        hz: 0.5 * (Math.max(...zs) - Math.min(...zs)) + 0.02,
      });
    }
    assert.ok(stations.length > 10, `skin stations ${stations.length}`);
    const envelope = (y: number, axis: "x" | "z") => {
      if (y <= stations[0].y) return axis === "x" ? stations[0].hx : stations[0].hz;
      if (y >= stations[stations.length - 1].y) {
        const last = stations[stations.length - 1];
        return axis === "x" ? last.hx : last.hz;
      }
      for (let i = 1; i < stations.length; i++) {
        if (y <= stations[i].y) {
          const t = (y - stations[i - 1].y) / (stations[i].y - stations[i - 1].y);
          const a = axis === "x" ? stations[i - 1].hx : stations[i - 1].hz;
          const b = axis === "x" ? stations[i].hx : stations[i].hz;
          return a + t * (b - a);
        }
      }
      return 0.2;
    };
    let outside = 0;
    const total = parsed.positions.length / 3;
    for (let i = 0; i < total; i++) {
      const x = parsed.positions[i * 3];
      const y = parsed.positions[i * 3 + 1];
      const z = parsed.positions[i * 3 + 2];
      const hx = Math.max(envelope(y, "x"), 0.03);
      const hz = Math.max(envelope(y, "z"), 0.03);
      if (Math.abs(x) > hx || Math.abs(z) > hz) outside++;
    }
    const frac = outside / total;
    assert.ok(frac < 0.05, `organ verts outside the skin torso envelope: ${(frac * 100).toFixed(2)}%`);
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
});
