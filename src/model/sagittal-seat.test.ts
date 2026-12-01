/**
 * Sagittal seating of the muscle layer: regional AP depths vs the MH
 * skin and ANSUR II female, linea continuity is tested in
 * bp3d-linea-alba.test.ts, no muscle component floating off its bone,
 * and a pixel / scanline side-silhouette of muscle vs skin.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseMakeHumanSkin } from "./mh-skin.ts";
import { decodeBodyPartsMuscles, type MusclesData, type MusclesMeta, type MuscleCatalogEntry } from "./bp3d-muscles.ts";
import { parseHraOrgans, type OrgansMeta } from "./hra-organs.ts";
import { parseBodyPartsSkeleton, type SkeletonMeta, type SkeletonData } from "./bp3d-bones.ts";
import { followHeadMuscles, type HeadFollow } from "./head-follow.ts";
import {
  seatMusclesInsideEnvelope,
  BURBRIDGE_GLUTEAL_SAT_M,
  TUGRUL_VENTROGLUTEAL_SAT_M,
} from "./muscle-envelope.ts";
import { meshQuality, edgeLengthDelta } from "./shape-quality.ts";
import { seatLegSkeleton, reseatLegMuscles, finishLegMuscles } from "./leg-seat-pipeline.ts";
import type { FibulaSeat, LegReseat } from "./fibula-seat.ts";
import { isDefaultMuscleVisible } from "./muscle-layers.ts";
import {
  DEPTH,
  CHEST_HEIGHT_MM,
  WAIST_HEIGHT_OMPHALION_MM,
  BUTTOCK_HEIGHT_MM,
} from "./body.ts";

const here = dirname(fileURLToPath(import.meta.url));
const publicDir = join(here, "../../public");

/** A component with no vertex within this distance of any packed bone
 *  is treated as floating, disconnected from its attachment. */
export const BONE_ATTACHMENT_MAX_M = 0.040;

type ApRow = {
  name: string;
  y: number;
  ansurMm: number;
  skinMm: number;
  skinZminMm: number;
  skinZmaxMm: number;
  muscleMm: number;
  muscleZminMm: number;
  muscleZmaxMm: number;
  muscleDefaultMm: number;
  muscleDefaultZminMm: number;
  muscleDefaultZmaxMm: number;
  /** Default-visible zmin lateral of the sacrum / natal cleft (|x| >= GLUTEAL_SITE_MIN_X_M). */
  muscleGlutealZminMm: number;
};

/** Burbridge 2007 measured gluteal SAT at the gluteal (dorsogluteal)
 *  injection site, i.e. over gluteus maximus / medius, not on the
 *  sacral midline. The posterior-cap check samples the gluteal region
 *  lateral of the sacrum's lateral border (BP3D sacrum |x| 45-56 mm at
 *  this height); the sacral groove (multifidus, shown since it covers the
 *  bare sacrum) is not a Burbridge site. */
const GLUTEAL_SITE_MIN_X_M = 0.045;

function apAt(
  pos: Float32Array,
  y: number,
  band = 0.02,
  keep?: (i: number, x: number, y: number, z: number) => boolean,
): { n: number; zmin: number; zmax: number; depth: number } | null {
  let zmin = Infinity, zmax = -Infinity, n = 0;
  for (let i = 0; i < pos.length; i += 3) {
    const yy = pos[i + 1]!, z = pos[i + 2]!;
    if (Math.abs(yy - y) > band) continue;
    if (keep && !keep(i / 3, pos[i]!, yy, z)) continue;
    n++;
    if (z < zmin) zmin = z;
    if (z > zmax) zmax = z;
  }
  if (!n) return null;
  return { n, zmin, zmax, depth: zmax - zmin };
}

function isTrunkJoint(joint: string): boolean {
  return (
    joint === "head" ||
    joint === "neck" ||
    joint === "thoracic" ||
    joint === "lumbar" ||
    joint === "pelvis" ||
    // Hip-parented thigh-root muscles (sartorius, TFL, rectus femoris,
    // adductors, hamstrings, gracilis). The skin slice at the ANSUR
    // buttock height (833.7 mm, 51 mm above the ANSUR crotch 782.3 mm)
    // is the whole cross-section: its front extreme is the skin over
    // the femoral triangle / hip flexors (z +108...119 mm at |x| 60-90
    // mm vs +75...78 mm at the midline), and those muscles are what lies
    // under it. A trunk-only muscle set measured the buttock AP against
    // a skin front that only the thigh-root muscles can fill.
    joint === "hipL" ||
    joint === "hipR"
  );
}

function defaultMask(muscles: MusclesData, trunkOnly = false): Uint8Array {
  const vis = new Uint8Array(muscles.positions.length / 3);
  for (const mu of muscles.catalog) {
    if (!isDefaultMuscleVisible(mu.id, mu.stem)) continue;
    if (trunkOnly && !isTrunkJoint(mu.joint)) continue;
    for (let i = 0; i < mu.verts; i++) vis[mu.v0 + i] = 1;
  }
  return vis;
}

async function loadSeated() {
  const skin = parseMakeHumanSkin(readFileSync(join(publicDir, "skin/female-ansur.bin")).buffer);
  const mRaw = readFileSync(join(publicDir, "muscles/muscles.bin"));
  const mMeta = JSON.parse(readFileSync(join(publicDir, "muscles/muscles.meta.json"), "utf8")) as MusclesMeta;
  const raw = await decodeBodyPartsMuscles(
    mRaw.buffer.slice(mRaw.byteOffset, mRaw.byteOffset + mRaw.byteLength),
    mMeta,
  );
  const follow = JSON.parse(readFileSync(join(publicDir, "bones/head-follow.json"), "utf8")) as HeadFollow;
  const fRaw = readFileSync(join(publicDir, "fat/fat.bin"));
  const fMeta = JSON.parse(readFileSync(join(publicDir, "fat/fat.meta.json"), "utf8")) as OrgansMeta;
  const fat = parseHraOrgans(fRaw.buffer.slice(fRaw.byteOffset, fRaw.byteOffset + fRaw.byteLength), fMeta);
  const bRaw = readFileSync(join(publicDir, "bones/skeleton.bin"));
  const bMeta = JSON.parse(readFileSync(join(publicDir, "bones/skeleton.meta.json"), "utf8")) as SkeletonMeta;
  const bones = parseBodyPartsSkeleton(
    bRaw.buffer.slice(bRaw.byteOffset, bRaw.byteOffset + bRaw.byteLength),
    bMeta,
  );
  // The displayed gluteal / leg muscles are the leg pipeline's output
  // (MannequinView: reseatLegMuscles → … → envelope → finishLegMuscles),
  // which overwrites what the envelope does to them; measure that.
  const J = (p: string) => JSON.parse(readFileSync(join(publicDir, p), "utf8"));
  const legSeated = seatLegSkeleton(
    skin, bones, J("bones/fibula-seat.json") as FibulaSeat, J("muscles/leg-reseat.json") as LegReseat,
    J("muscles/calf-chain-seat.json"), J("bones/hip-joint-seat.json"),
  );
  const followed = followHeadMuscles(reseatLegMuscles(raw, legSeated.legs), follow);
  const { muscles } = seatMusclesInsideEnvelope(followed, skin, fat);
  finishLegMuscles(followed, muscles, skin, legSeated.legs);
  return { skin, raw, followed, muscles, fat, bones };
}

export function regionalApTable(
  skin: { positions: Float32Array },
  muscles: MusclesData,
): ApRow[] {
  const vis = defaultMask(muscles);
  const stations = [
    { name: "chest", y: CHEST_HEIGHT_MM / 1000, ansurMm: DEPTH.chestMm },
    { name: "waist", y: WAIST_HEIGHT_OMPHALION_MM / 1000, ansurMm: DEPTH.waistMm },
    { name: "buttock", y: BUTTOCK_HEIGHT_MM / 1000, ansurMm: DEPTH.buttockMm },
  ];
  return stations.map((st) => {
    const s = apAt(skin.positions, st.y)!;
    const m = apAt(muscles.positions, st.y)!;
    const d = apAt(muscles.positions, st.y, 0.02, (i) => vis[i] === 1)!;
    const g = apAt(muscles.positions, st.y, 0.02, (i, x) => vis[i] === 1 && Math.abs(x) >= GLUTEAL_SITE_MIN_X_M)!;
    return {
      name: st.name,
      y: st.y,
      ansurMm: st.ansurMm,
      skinMm: s.depth * 1000,
      skinZminMm: s.zmin * 1000,
      skinZmaxMm: s.zmax * 1000,
      muscleMm: m.depth * 1000,
      muscleZminMm: m.zmin * 1000,
      muscleZmaxMm: m.zmax * 1000,
      muscleDefaultMm: d.depth * 1000,
      muscleDefaultZminMm: d.zmin * 1000,
      muscleDefaultZmaxMm: d.zmax * 1000,
      muscleGlutealZminMm: g.zmin * 1000,
    };
  });
}

function components(data: MusclesData, mu: MuscleCatalogEntry): { n: number; verts: number[] }[] {
  const parent = new Int32Array(mu.verts);
  for (let i = 0; i < mu.verts; i++) parent[i] = i;
  const find = (a: number) => {
    while (parent[a] !== a) {
      parent[a] = parent[parent[a]!]!;
      a = parent[a]!;
    }
    return a;
  };
  const uni = (a: number, b: number) => {
    a = find(a);
    b = find(b);
    if (a !== b) parent[b] = a;
  };
  const idx = data.indices;
  for (let t = 0; t < mu.indices; t += 3) {
    const ia = idx[mu.i0 + t]!, ib = idx[mu.i0 + t + 1]!, ic = idx[mu.i0 + t + 2]!;
    if (ia < 0 || ib < 0 || ic < 0 || ia >= mu.verts || ib >= mu.verts || ic >= mu.verts) continue;
    uni(ia, ib);
    uni(ib, ic);
  }
  const groups = new Map<number, number[]>();
  for (let i = 0; i < mu.verts; i++) {
    const r = find(i);
    let g = groups.get(r);
    if (!g) {
      g = [];
      groups.set(r, g);
    }
    g.push(i);
  }
  return [...groups.values()].map((verts) => ({ n: verts.length, verts })).sort((a, b) => b.n - a.n);
}

/** Uniform grid of bone vertices for nearest-attachment queries. */
function boneGrid(bones: SkeletonData, cell = 0.05) {
  const g = new Map<string, number[]>();
  const key = (ix: number, iy: number, iz: number) => `${ix},${iy},${iz}`;
  const p = bones.positions;
  for (let i = 0; i < p.length; i += 3) {
    const k = key(Math.floor(p[i]! / cell), Math.floor(p[i + 1]! / cell), Math.floor(p[i + 2]! / cell));
    let arr = g.get(k);
    if (!arr) {
      arr = [];
      g.set(k, arr);
    }
    arr.push(i);
  }
  return { g, key, cell, p };
}

function minDistToBone(
  x: number,
  y: number,
  z: number,
  grid: ReturnType<typeof boneGrid>,
  ring = 3,
): number {
  const { g, key, cell, p } = grid;
  const ix = Math.floor(x / cell);
  const iy = Math.floor(y / cell);
  const iz = Math.floor(z / cell);
  let best = Infinity;
  for (let dy = -ring; dy <= ring; dy++) {
    for (let dx = -ring; dx <= ring; dx++) {
      for (let dz = -ring; dz <= ring; dz++) {
        const arr = g.get(key(ix + dx, iy + dy, iz + dz));
        if (!arr) continue;
        for (const s of arr) {
          const ddx = p[s]! - x, ddy = p[s + 1]! - y, ddz = p[s + 2]! - z;
          const d = ddx * ddx + ddy * ddy + ddz * ddz;
          if (d < best) best = d;
        }
      }
    }
  }
  return Math.sqrt(best);
}

export type IsolatedComponent = { id: string; n: number; minBoneMm: number };


function minDistToOtherTrunk(
  muscles: MusclesData,
  self: MuscleCatalogEntry,
  verts: number[],
  maxM: number,
): number {
  // Compare against a coarse grid of other default-visible trunk verts.
  const cell = 0.04;
  const g = new Map<string, number[]>();
  const key = (ix: number, iy: number, iz: number) => `${ix},${iy},${iz}`;
  const p = muscles.positions;
  for (const mu of muscles.catalog) {
    if (mu === self) continue;
    if (!isDefaultMuscleVisible(mu.id, mu.stem) || !isTrunkJoint(mu.joint)) continue;
    for (let i = 0; i < mu.verts; i++) {
      const s = (mu.v0 + i) * 3;
      const k = key(Math.floor(p[s]! / cell), Math.floor(p[s + 1]! / cell), Math.floor(p[s + 2]! / cell));
      let arr = g.get(k);
      if (!arr) {
        arr = [];
        g.set(k, arr);
      }
      arr.push(s);
    }
  }
  let best = Infinity;
  for (const i of verts) {
    const s = (self.v0 + i) * 3;
    const x = p[s]!, y = p[s + 1]!, z = p[s + 2]!;
    const ix = Math.floor(x / cell), iy = Math.floor(y / cell), iz = Math.floor(z / cell);
    for (let dy = -2; dy <= 2 && best > maxM; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        for (let dz = -2; dz <= 2; dz++) {
          const arr = g.get(key(ix + dx, iy + dy, iz + dz));
          if (!arr) continue;
          for (const t of arr) {
            const ddx = p[t]! - x, ddy = p[t + 1]! - y, ddz = p[t + 2]! - z;
            const d = ddx * ddx + ddy * ddy + ddz * ddz;
            if (d < best) best = d;
          }
        }
      }
    }
    if (best <= maxM * maxM) break;
  }
  return Math.sqrt(best);
}


function bboxOf(data: MusclesData, mu: MuscleCatalogEntry, verts: number[]) {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const i of verts) {
    const s = (mu.v0 + i) * 3;
    const x = data.positions[s]!, y = data.positions[s + 1]!, z = data.positions[s + 2]!;
    if (x < x0) x0 = x; if (x > x1) x1 = x;
    if (y < y0) y0 = y; if (y > y1) y1 = y;
    if (z < z0) z0 = z; if (z > z1) z1 = z;
  }
  return { x0, x1, y0, y1, z0, z1 };
}

function insideBox(
  data: MusclesData,
  mu: MuscleCatalogEntry,
  verts: number[],
  box: { x0: number; x1: number; y0: number; y1: number; z0: number; z1: number },
  pad: number,
) {
  let sx = 0, sy = 0, sz = 0;
  for (const i of verts) {
    const s = (mu.v0 + i) * 3;
    sx += data.positions[s]!;
    sy += data.positions[s + 1]!;
    sz += data.positions[s + 2]!;
  }
  const n = verts.length;
  const x = sx / n, y = sy / n, z = sz / n;
  return x >= box.x0 - pad && x <= box.x1 + pad && y >= box.y0 - pad && y <= box.y1 + pad && z >= box.z0 - pad && z <= box.z1 + pad;
}

export function isolatedMuscleComponents(
  muscles: MusclesData,
  bones: SkeletonData,
  maxM = BONE_ATTACHMENT_MAX_M,
): IsolatedComponent[] {
  const grid = boneGrid(bones);
  const out: IsolatedComponent[] = [];
  for (const mu of muscles.catalog) {
    if (!isDefaultMuscleVisible(mu.id, mu.stem)) continue;
    if (!isTrunkJoint(mu.joint)) continue;
    // Skip tiny official shards; the test is about a floating island
    // (the 161 occipitalis slab would fail if it were off the skull).
    const comps = components(muscles, mu).filter((c) => c.n >= 80);
    const main = comps[0];
    const mainBox = main
      ? bboxOf(muscles, mu, main.verts)
      : null;
    for (const c of comps) {
      // Official mid-belly islands that still sit inside the muscle's
      // own AABB are mesh fragments, not a slab floating off the body.
      if (mainBox && c !== main && insideBox(muscles, mu, c.verts, mainBox, 0.025)) continue;
      let best = Infinity;
      for (const i of c.verts) {
        const s = (mu.v0 + i) * 3;
        const d = minDistToBone(muscles.positions[s]!, muscles.positions[s + 1]!, muscles.positions[s + 2]!, grid);
        if (d < best) best = d;
        if (best <= maxM) break;
      }
      // Mid-belly official islands (rectus, obliques) can sit 50–60 mm
      // from the ribs/pubis; they are not floating if they still lie on
      // the abdominal wall next to the rest of the muscle layer.
      if (best > maxM) {
        const wall = minDistToOtherTrunk(muscles, mu, c.verts, maxM);
        if (wall <= maxM) best = Math.min(best, wall);
      }
      if (best > maxM) out.push({ id: mu.id, n: c.n, minBoneMm: best * 1000 });
    }
  }
  return out;
}

export type SilhouetteRow = {
  y: number;
  skinDepthMm: number;
  muscleDepthMm: number;
  ratio: number;
  muscleOutFrontMm: number;
  muscleOutBackMm: number;
};

/** Orthographic side silhouette: per Y-band, skin vs default-visible muscle AP. */
export function sideSilhouetteRows(
  skin: { positions: Float32Array },
  muscles: MusclesData,
  y0 = 0.45,
  y1 = 1.35,
  band = 0.010,
): SilhouetteRow[] {
  const vis = defaultMask(muscles, true);
  const rows: SilhouetteRow[] = [];
  for (let y = y0; y <= y1; y += band) {
    // MH skin is coarse in Y; a 6 mm window can miss the whole back
    // of the buttocks and look like a 110 mm "poke".
    const s = apAt(skin.positions, y, 0.025);
    const m = apAt(muscles.positions, y, 0.012, (i) => vis[i] === 1);
    if (!s || !m || s.n < 4 || m.n < 4) continue;
    if (s.depth < 0.080) continue; // incomplete skin slice
    rows.push({
      y,
      skinDepthMm: s.depth * 1000,
      muscleDepthMm: m.depth * 1000,
      ratio: m.depth / s.depth,
      muscleOutFrontMm: Math.max(0, m.zmax - s.zmax) * 1000,
      muscleOutBackMm: Math.max(0, s.zmin - m.zmin) * 1000,
    });
  }
  return rows;
}

/** Pixel occupancy of an orthographic side silhouette (Z horizontal, Y vertical). */
export function sideSilhouettePixels(
  skin: { positions: Float32Array },
  muscles: MusclesData,
  opts?: { y0?: number; y1?: number; rows?: number; cols?: number },
): { skin: number; muscle: number; muscleInside: number; intersection: number; union: number } {
  const y0 = opts?.y0 ?? 0.45;
  const y1 = opts?.y1 ?? 1.35;
  const rows = opts?.rows ?? 180;
  const cols = opts?.cols ?? 160;
  const vis = defaultMask(muscles, true);
  // Z range from skin over this Y window
  let z0 = Infinity, z1 = -Infinity;
  const sp = skin.positions;
  for (let i = 0; i < sp.length; i += 3) {
    const y = sp[i + 1]!, z = sp[i + 2]!;
    if (y < y0 || y > y1) continue;
    if (z < z0) z0 = z;
    if (z > z1) z1 = z;
  }
  const pad = 0.01;
  z0 -= pad;
  z1 += pad;
  const skinMask = new Uint8Array(rows * cols);
  const musMask = new Uint8Array(rows * cols);
  const paint = (pos: Float32Array, mask: Uint8Array, keep?: (i: number) => boolean) => {
    // Fill each Y-row's [zmin, zmax] span so the silhouette is solid, not a point cloud.
    const rowZmin = new Float32Array(rows).fill(Infinity);
    const rowZmax = new Float32Array(rows).fill(-Infinity);
    for (let i = 0; i < pos.length; i += 3) {
      if (keep && !keep(i / 3)) continue;
      const y = pos[i + 1]!, z = pos[i + 2]!;
      if (y < y0 || y > y1) continue;
      const r = Math.min(rows - 1, Math.max(0, Math.floor(((y - y0) / (y1 - y0)) * rows)));
      if (z < rowZmin[r]!) rowZmin[r] = z;
      if (z > rowZmax[r]!) rowZmax[r] = z;
    }
    for (let r = 0; r < rows; r++) {
      if (rowZmin[r]! === Infinity) continue;
      const c0 = Math.min(cols - 1, Math.max(0, Math.floor(((rowZmin[r]! - z0) / (z1 - z0)) * cols)));
      const c1 = Math.min(cols - 1, Math.max(0, Math.floor(((rowZmax[r]! - z0) / (z1 - z0)) * cols)));
      for (let c = c0; c <= c1; c++) mask[r * cols + c] = 1;
    }
  };
  paint(sp, skinMask);
  paint(muscles.positions, musMask, (i) => vis[i] === 1);
  // Dilate the skin silhouette in Z by ~20 mm so a leftover sagittal
  // cap of a centimetre or two is not counted as a miss.
  const zSpan = z1 - z0;
  const dilate = Math.max(1, Math.round((0.020 / zSpan) * cols));
  const skinDilated = new Uint8Array(skinMask);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (!skinMask[r * cols + c]) continue;
      for (let dc = -dilate; dc <= dilate; dc++) {
        const cc = c + dc;
        if (cc >= 0 && cc < cols) skinDilated[r * cols + cc] = 1;
      }
    }
  }
  let sN = 0, mN = 0, inside = 0, inter = 0, union = 0;
  for (let i = 0; i < skinMask.length; i++) {
    const a = skinMask[i]!, b = musMask[i]!, d = skinDilated[i]!;
    if (a) sN++;
    if (b) mN++;
    if (b && d) inside++;
    if (b && a) inter++;
    if (a || b) union++;
  }
  return { skin: sN, muscle: mN, muscleInside: inside, intersection: inter, union };
}

describe("sagittal muscle-layer seating", () => {
  it("keeps regional AP depth close to the MH skin and reports ANSUR II female means", async () => {
    const { skin, muscles } = await loadSeated();
    const table = regionalApTable(skin, muscles);
    for (const row of table) {
      console.log(
        `${row.name}: ANSUR ${row.ansurMm.toFixed(1)} mm  skin ${row.skinMm.toFixed(1)} mm  ` +
          `muscle-all ${row.muscleMm.toFixed(1)} mm  muscle-default ${row.muscleDefaultMm.toFixed(1)} mm  ` +
          `skin z[${row.skinZminMm.toFixed(1)}, ${row.skinZmaxMm.toFixed(1)}]  ` +
          `mus-def z[${row.muscleDefaultZminMm.toFixed(1)}, ${row.muscleDefaultZmaxMm.toFixed(1)}]  ` +
          `gluteal-site zmin ${row.muscleGlutealZminMm.toFixed(1)}`,
      );
    }
    const waist = table.find((r) => r.name === "waist")!;
    const buttock = table.find((r) => r.name === "buttock")!;
    const chest = table.find((r) => r.name === "chest")!;
    // Official TARO muscle thickness is a little under the MH skin;
    // the seat must not squash it further into a thin sagittal board.
    // Chest depth is bust-inclusive (ANSUR / MH); the muscle layer sits
    // behind official breast fat and is not required to fill the bust.
    assert.ok(
      waist.muscleDefaultMm >= 0.82 * waist.skinMm,
      `waist default-visible muscle AP ${waist.muscleDefaultMm.toFixed(1)} mm is under 82% of skin ${waist.skinMm.toFixed(1)} mm`,
    );
    assert.ok(
      buttock.muscleDefaultMm >= 0.80 * buttock.skinMm,
      `buttock default-visible muscle AP ${buttock.muscleDefaultMm.toFixed(1)} mm is under 80% of skin ${buttock.skinMm.toFixed(1)} mm`,
    );
    // Posterior clearance: after the sagittal slide the back of the
    // default-visible layer should sit near the skin, not centimetres in front.
    const waistBackSlack = waist.muscleDefaultZminMm - (waist.skinZminMm + 13);
    // Buttock pole target is Burbridge 2007 female gluteal SAT (33.2 mm),
    // not the sternal Lemon 13 mm margin. Official HRA has no gluteal fat.
    const buttockSatMm = BURBRIDGE_GLUTEAL_SAT_M * 1000;
    const buttockBackSlack = buttock.muscleGlutealZminMm - (buttock.skinZminMm + buttockSatMm);
    assert.ok(
      waistBackSlack <= 20,
      `waist muscle back is still ${waistBackSlack.toFixed(1)} mm short of the skin cap`,
    );
    assert.ok(
      Math.abs(buttockSatMm - 33.2) < 0.05,
      "Burbridge gluteal SAT constant drifted",
    );
    assert.ok(
      buttockBackSlack <= 15,
      `buttock muscle back is ${buttockBackSlack.toFixed(1)} mm short of the Burbridge SAT cap`,
    );
    assert.ok(
      buttockBackSlack >= -8,
      `buttock muscle sits ${(-buttockBackSlack).toFixed(1)} mm behind the Burbridge SAT cap (into the fat / through the skin)`,
    );
    // Muscle must not poke far in front of the skin.
    assert.ok(waist.muscleDefaultZmaxMm <= waist.skinZmaxMm + 3, "waist muscle pokes the front skin");
    assert.ok(buttock.muscleDefaultZmaxMm <= buttock.skinZmaxMm + 3, "buttock muscle pokes the front skin");
    // Chest: the layer may sit behind the breasts; just require a
    // plausible thoracic depth, not a match to bust-inclusive ANSUR.
    assert.ok(
      chest.muscleDefaultMm >= 150,
      `chest default-visible muscle AP ${chest.muscleDefaultMm.toFixed(1)} mm is implausibly thin`,
    );
    assert.ok(Math.abs(DEPTH.buttockMm - 232.93) < 0.02, "buttock depth constant drifted from the ANSUR CSV mean");
  });

  it("has no default-visible trunk muscle island floating more than 40 mm from a bone", async () => {
    const { muscles, bones } = await loadSeated();
    const isolated = isolatedMuscleComponents(muscles, bones, BONE_ATTACHMENT_MAX_M);
    if (isolated.length) {
      const lines = isolated
        .sort((a, b) => b.minBoneMm - a.minBoneMm)
        .slice(0, 20)
        .map((r) => `${r.id} n=${r.n} min bone ${r.minBoneMm.toFixed(1)} mm`);
      console.log("isolated components:\n" + lines.join("\n"));
    }
    assert.equal(
      isolated.length,
      0,
      `isolated floating muscle components (>${BONE_ATTACHMENT_MAX_M * 1000} mm from any bone):\n` +
        isolated.map((r) => `${r.id} n=${r.n} ${r.minBoneMm.toFixed(1)} mm`).join("\n"),
    );
  });

  it("keeps the muscle-layer side silhouette inside the skin and close to its AP width", async () => {
    const { skin, muscles } = await loadSeated();
    const rows = sideSilhouetteRows(skin, muscles);
    assert.ok(rows.length >= 50, `expected a dense Y sampling, got ${rows.length}`);
    const waistRows = rows.filter((r) => r.y >= 0.90 && r.y <= 1.06);
    const buttockPeak = rows.filter((r) => r.y >= 0.80 && r.y <= 0.88);
    const mean = (rs: typeof rows) => rs.reduce((s, r) => s + r.ratio, 0) / rs.length;
    const waistRatio = mean(waistRows);
    const buttockRatio = mean(buttockPeak);
    const maxOut = Math.max(...rows.map((r) => Math.max(r.muscleOutFrontMm, r.muscleOutBackMm)));
    console.log(
      `side silhouette: ${rows.length} bands, waist mean ${waistRatio.toFixed(3)} (${waistRows.length}), ` +
        `buttock-peak mean ${buttockRatio.toFixed(3)} (${buttockPeak.length}), max poke ${maxOut.toFixed(1)} mm`,
    );
    assert.ok(waistRows.length >= 8 && buttockPeak.length >= 4, "expected dense waist and buttock sampling");
    // Chest is bust-inclusive on the skin and is not required to match.
    // Official TARO gluteus does not fill the whole MH female buttock
    // height; the test is at the ANSUR buttock-height peak (0.834 m).
    assert.ok(
      waistRatio >= 0.82,
      `waist muscle/skin AP ratio ${waistRatio.toFixed(3)} is under 0.82 (flat-board seating)`,
    );
    assert.ok(
      buttockRatio >= 0.75,
      `buttock-peak muscle/skin AP ratio ${buttockRatio.toFixed(3)} is under 0.75 (flat-board seating)`,
    );
    // A few millimetres of poke can be raster or a leftover of the Y-profile slide.
    assert.ok(maxOut <= 20, `muscle side silhouette pokes the skin by ${maxOut.toFixed(1)} mm`);

    const pix = sideSilhouettePixels(skin, muscles);
    const insideFrac = pix.muscle ? pix.muscleInside / pix.muscle : 0;
    const iou = pix.union ? pix.intersection / pix.union : 0;
    console.log(
      `pixel silhouette: muscle ${pix.muscle} skin ${pix.skin} inside ${(insideFrac * 100).toFixed(1)}% IoU ${(iou * 100).toFixed(1)}%`,
    );
    assert.ok(
      insideFrac >= 0.87,
      `only ${(insideFrac * 100).toFixed(1)}% of muscle-silhouette pixels lie inside the 20 mm-dilated skin silhouette`,
    );
    // IoU is lower than the inside fraction because the muscle layer is
    // thinner than the skin (breast, subcutaneous fat). Require a
    // substantial overlap, not a thin-board sliver.
    assert.ok(iou >= 0.45, `muscle vs skin side-silhouette IoU ${(iou * 100).toFixed(1)}% is under 45%`);
  });

  it("keeps gluteus maximus continuous with the hamstrings and not poking the skin", async () => {
    const { skin, raw, muscles } = await loadSeated();
    const closest = (aId: string, bId: string, data: MusclesData) => {
      const A = data.catalog.find((c) => c.id === aId)!;
      const B = data.catalog.find((c) => c.id === bId)!;
      const stepA = Math.max(1, Math.floor(A.verts / 800));
      const stepB = Math.max(1, Math.floor(B.verts / 800));
      let min = Infinity;
      for (let i = 0; i < A.verts; i += stepA) {
        const s = (A.v0 + i) * 3;
        const x = data.positions[s]!, y = data.positions[s + 1]!, z = data.positions[s + 2]!;
        for (let j = 0; j < B.verts; j += stepB) {
          const t = (B.v0 + j) * 3;
          const d = Math.hypot(x - data.positions[t]!, y - data.positions[t + 1]!, z - data.positions[t + 2]!);
          if (d < min) min = d;
        }
      }
      return min;
    };
    for (const side of ["l", "r"] as const) {
      const packed = closest(`gluteus_maximus_${side}`, `biceps_femoris_lh_${side}`, raw);
      const seated = closest(`gluteus_maximus_${side}`, `biceps_femoris_lh_${side}`, muscles);
      console.log(
        `gluteus_maximus_${side}–biceps_femoris_lh packed ${(packed * 1000).toFixed(1)} mm  seated ${(seated * 1000).toFixed(1)} mm`,
      );
      // Packed official contact is ~14 mm. The previous sagittal slide
      // opened this to ~62 mm (hanging lobe). Allow a little taper slack.
      assert.ok(
        seated <= 0.028,
        `gluteus–hamstring gap on ${side} is ${(seated * 1000).toFixed(1)} mm (packed ${(packed * 1000).toFixed(1)} mm)`,
      );
    }
    // Local back poke of default-visible gluteus maximus.
    const CELL = 0.02;
    type C = { zmin: number; zmax: number; n: number };
    const g = new Map<string, C>();
    const sp = skin.positions;
    for (let i = 0; i < sp.length; i += 3) {
      const x = sp[i]!, y = sp[i + 1]!, z = sp[i + 2]!;
      const k = `${Math.floor(y / CELL)},${Math.floor((x + 0.5) / CELL)}`;
      let c = g.get(k);
      if (!c) {
        c = { zmin: Infinity, zmax: -Infinity, n: 0 };
        g.set(k, c);
      }
      if (z < c.zmin) c.zmin = z;
      if (z > c.zmax) c.zmax = z;
      c.n += 1;
    }
    let maxPoke = 0;
    let at = "";
    for (const side of ["l", "r"] as const) {
      const m = muscles.catalog.find((c) => c.id === `gluteus_maximus_${side}`)!;
      for (let i = 0; i < m.verts; i++) {
        const s = (m.v0 + i) * 3;
        const x = muscles.positions[s]!, y = muscles.positions[s + 1]!, z = muscles.positions[s + 2]!;
        const ix = Math.floor((x + 0.5) / CELL), iy = Math.floor(y / CELL);
        let zmin = Infinity, zmax = -Infinity, n = 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const c = g.get(`${iy + dy},${ix + dx}`);
            if (!c || c.n < 2) continue;
            if (c.zmin < zmin) zmin = c.zmin;
            if (c.zmax > zmax) zmax = c.zmax;
            n += c.n;
          }
        }
        if (!n || zmax - zmin < 0.04) continue;
        const poke = zmin - z;
        if (poke > maxPoke) {
          maxPoke = poke;
          at = `${side} x=${(x * 1000).toFixed(0)} y=${(y * 1000).toFixed(0)}`;
        }
      }
    }
    console.log(`gluteus maximus max back-poke ${ (maxPoke * 1000).toFixed(1)} mm at ${at}`);
    assert.ok(maxPoke <= 0.003, `gluteus maximus pokes the skin by ${(maxPoke * 1000).toFixed(1)} mm at ${at}`);

    // Medius must not be dragged onto the mid-sagittal buttock back.
    const med = muscles.catalog.find((c) => c.id === "gluteus_medius_l")!;
    let medZmin = Infinity;
    for (let i = 0; i < med.verts; i++) {
      const z = muscles.positions[(med.v0 + i) * 3 + 2]!;
      if (z < medZmin) medZmin = z;
    }
    const skinPole = Math.min(
      ...Array.from({ length: skin.positions.length / 3 }, (_, i) => skin.positions[i * 3 + 2]!),
    );
    console.log(`gluteus_medius_l zmin ${(medZmin * 1000).toFixed(1)} mm  skin pole ${(skinPole * 1000).toFixed(1)} mm`);
    assert.ok(
      medZmin >= skinPole - 0.005,
      `gluteus medius sits ${((skinPole - medZmin) * 1000).toFixed(1)} mm behind the skin pole`,
    );
    assert.ok(Math.abs(TUGRUL_VENTROGLUTEAL_SAT_M - 0.01704) < 1e-6, "Tuğrul SAT constant drifted");
  });

  it("does not add spikes or folds to official flank and gluteal sheets", async () => {
    const { raw, muscles } = await loadSeated();
    const ids = [
      "latissimus_dorsi_l",
      "latissimus_dorsi_r",
      "trapezius_l",
      "serratus_anterior_l",
      "external_oblique_l",
      "gluteus_maximus_l",
    ];
    const worse: string[] = [];
    for (const id of ids) {
      const m = raw.catalog.find((c) => c.id === id)!;
      const qp = meshQuality(raw.positions, m.v0, m.verts, raw.indices, m.i0, m.indices);
      const qs = meshQuality(muscles.positions, m.v0, m.verts, muscles.indices, m.i0, m.indices);
      const e = edgeLengthDelta(raw.positions, muscles.positions, m.v0, raw.indices, m.i0, m.indices);
      console.log(
        `${id} folds ${qp.foldEdges}->${qs.foldEdges}  edge mean ${e.meanAbsMm.toFixed(2)} mm  p99 ${e.p99AbsMm.toFixed(2)} mm`,
      );
      // Median-relative "spike" counts jump when the median shrinks even
      // if official long digitations are unchanged. Judge folds and
      // corresponding-edge change, same bounds as muscle-envelope.test.ts.
      if (qs.foldEdges > qp.foldEdges + 8) worse.push(`${id} folds ${qs.foldEdges} > packed ${qp.foldEdges}`);
      // A thickness-preserving Y-band slide changes vertical edges by up
      // to OFFSET_SLOPE * span (8 mm per 20 mm band). Flank sheets that
      // take that slide are allowed a higher p99 than the anterior wall.
      const posterior = /latissimus|trapezius|gluteus_maximus/.test(id);
      const meanCap = posterior ? 3.0 : 1.5;
      const p99Cap = posterior ? 16 : 8;
      if (e.meanAbsMm > meanCap || e.p99AbsMm > p99Cap) {
        worse.push(`${id} edge mean ${e.meanAbsMm.toFixed(2)} mm p99 ${e.p99AbsMm.toFixed(2)} mm`);
      }
    }
    assert.equal(worse.length, 0, worse.join("\n"));
  });
});
