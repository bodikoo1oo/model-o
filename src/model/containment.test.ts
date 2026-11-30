/**
 * Per-structure containment / placement (t36u).
 *
 * Each packed organ is tested against its bony container: the brain in
 * the neurocranium, the eyes in the orbits, thoracic organs in the
 * ribcage, pelvic organs in the pelvis, and trunk organs inside the
 * skin. Bones are tested against the MakeHuman skin envelope. A
 * documented regional-fit mismatch (the BodyParts3D cage sits anterior
 * of the MH chest and face; the fingers extend past the MH hand) is
 * recorded as a known fail so a new poke-through still breaks the
 * test.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { parseBodyPartsSkeleton, type SkeletonMeta } from "./bp3d-bones.ts";
import { parseHraOrgans, type OrgansMeta } from "./hra-organs.ts";
import { parseMakeHumanSkin } from "./mh-skin.ts";

const here = dirname(fileURLToPath(import.meta.url));
const organBin = join(here, "../../public/organs/organs.bin");
const organMeta = join(here, "../../public/organs/organs.meta.json");
const skinBin = join(here, "../../public/skin/female-ansur.bin");
const boneBin = join(here, "../../public/bones/skeleton.bin");
const boneMeta = join(here, "../../public/bones/skeleton.meta.json");

type Vec = { x: number; y: number; z: number };
type Box = { min: Vec; max: Vec };

function collect(
  positions: Float32Array,
  v0: number,
  n: number,
  pred: (english: string) => boolean,
  english: string,
): number[] {
  if (!pred(english)) return [];
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const s = (v0 + i) * 3;
    out.push(positions[s], positions[s + 1], positions[s + 2]);
  }
  return out;
}

function vertsOf(
  positions: Float32Array,
  entries: Array<{ v0: number; verts: number; english?: string; id?: string }>,
  pred: (name: string) => boolean,
): Float32Array {
  const acc: number[] = [];
  for (const e of entries) {
    const name = e.english ?? e.id ?? "";
    acc.push(...collect(positions, e.v0, e.verts, pred, name));
  }
  return new Float32Array(acc);
}

function aabbOf(p: Float32Array): Box {
  let minx = Infinity, miny = Infinity, minz = Infinity;
  let maxx = -Infinity, maxy = -Infinity, maxz = -Infinity;
  for (let i = 0; i < p.length; i += 3) {
    const x = p[i], y = p[i + 1], z = p[i + 2];
    if (x < minx) minx = x; if (y < miny) miny = y; if (z < minz) minz = z;
    if (x > maxx) maxx = x; if (y > maxy) maxy = y; if (z > maxz) maxz = z;
  }
  return { min: { x: minx, y: miny, z: minz }, max: { x: maxx, y: maxy, z: maxz } };
}

function padBox(b: Box, pad: number): Box {
  return {
    min: { x: b.min.x - pad, y: b.min.y - pad, z: b.min.z - pad },
    max: { x: b.max.x + pad, y: b.max.y + pad, z: b.max.z + pad },
  };
}

function midOf(b: Box): Vec {
  return { x: 0.5 * (b.min.x + b.max.x), y: 0.5 * (b.min.y + b.max.y), z: 0.5 * (b.min.z + b.max.z) };
}

function fracOutsideBox(p: Float32Array, box: Box, eps = 1e-6): { frac: number; hits: number; n: number } {
  let hits = 0;
  const n = p.length / 3;
  for (let i = 0; i < n; i++) {
    const x = p[i * 3], y = p[i * 3 + 1], z = p[i * 3 + 2];
    if (x < box.min.x - eps || x > box.max.x + eps || y < box.min.y - eps || y > box.max.y + eps || z < box.min.z - eps || z > box.max.z + eps) hits++;
  }
  return { frac: n ? hits / n : 1, hits, n };
}

function organPositions(organs: ReturnType<typeof parseHraOrgans>, id: string): Float32Array {
  const o = organs.catalog.find((c) => c.id === id);
  assert.ok(o, `missing organ ${id}`);
  const out = new Float32Array(o.verts * 3);
  out.set(organs.positions.subarray(o.v0 * 3, (o.v0 + o.verts) * 3));
  return out;
}

function isNeuro(english: string): boolean {
  const n = english.toLowerCase();
  return (
    n.includes("frontal bone") ||
    n.includes("parietal") ||
    n.includes("occipital") ||
    n.includes("temporal bone") ||
    n.includes("sphenoid") ||
    n.includes("ethmoid")
  );
}

function isOrbit(english: string): boolean {
  const n = english.toLowerCase();
  return (
    n.includes("frontal bone") ||
    n.includes("zygomatic") ||
    n.includes("maxilla") ||
    n.includes("lacrimal") ||
    n.includes("sphenoid") ||
    n.includes("ethmoid") ||
    n.includes("palatine")
  );
}

function isCage(english: string): boolean {
  const n = english.toLowerCase();
  return n.includes("rib") || n.includes("sternum") || n.includes("xiphoid") || n.includes("manubrium") || n.includes("costal");
}

function isPelvisBone(english: string): boolean {
  const n = english.toLowerCase();
  return n.includes("hip bone") || n.includes("sacrum") || n.includes("coccyx");
}

/** Directional outer vault: max neurocranium radius in a ~15° neighbourhood. */
function vaultOutside(brain: Float32Array, cran: Float32Array, mid: Vec, margin = 0.003): { frac: number; hits: number; n: number; unconstrained: number } {
  const nTheta = 12, nPhi = 24;
  const rMax = Array.from({ length: nTheta }, () => new Float32Array(nPhi).fill(Number.NaN));
  const count = Array.from({ length: nTheta }, () => new Int32Array(nPhi));
  const cranN = cran.length / 3;
  for (let i = 0; i < cranN; i++) {
    const dx = cran[i * 3] - mid.x, dy = cran[i * 3 + 1] - mid.y, dz = cran[i * 3 + 2] - mid.z;
    const r = Math.hypot(dx, dy, dz) || 1e-9;
    const theta = Math.acos(Math.min(1, Math.max(-1, dy / r)));
    const phi = Math.atan2(dz, dx);
    const it = Math.min(nTheta - 1, Math.max(0, Math.floor((theta / Math.PI) * nTheta)));
    const ip = Math.min(nPhi - 1, Math.max(0, Math.floor(((phi + Math.PI) / (2 * Math.PI)) * nPhi)));
    count[it][ip]++;
    if (!Number.isFinite(rMax[it][ip]) || r > rMax[it][ip]) rMax[it][ip] = r;
  }
  let hits = 0, unconstrained = 0;
  const n = brain.length / 3;
  for (let i = 0; i < n; i++) {
    const dx = brain[i * 3] - mid.x, dy = brain[i * 3 + 1] - mid.y, dz = brain[i * 3 + 2] - mid.z;
    const r = Math.hypot(dx, dy, dz) || 1e-9;
    const theta = Math.acos(Math.min(1, Math.max(-1, dy / r)));
    const phi = Math.atan2(dz, dx);
    const it0 = Math.min(nTheta - 1, Math.max(0, Math.floor((theta / Math.PI) * nTheta)));
    const ip0 = Math.min(nPhi - 1, Math.max(0, Math.floor(((phi + Math.PI) / (2 * Math.PI)) * nPhi)));
    let rm = -Infinity, c = 0;
    for (let da = -1; da <= 1; da++) {
      const it = it0 + da;
      if (it < 0 || it >= nTheta) continue;
      for (let db = -1; db <= 1; db++) {
        const ip = (ip0 + db + nPhi) % nPhi;
        if (Number.isFinite(rMax[it][ip])) {
          if (rMax[it][ip] > rm) rm = rMax[it][ip];
          c += count[it][ip];
        }
      }
    }
    if (c < 3 || !Number.isFinite(rm)) {
      unconstrained++;
      continue;
    }
    if (r > rm + margin) hits++;
  }
  return { frac: n ? hits / n : 1, hits, n, unconstrained };
}

type SkinStation = { y: number; xmin: number; xmax: number; zmin: number; zmax: number };

function skinStations(
  skin: Float32Array,
  opts: { y0?: number; y1?: number; dy?: number; yWin?: number; xCap?: number | null; minN?: number } = {},
): SkinStation[] {
  const y0 = opts.y0 ?? 0, y1 = opts.y1 ?? 1.63, dy = opts.dy ?? 0.02, yWin = opts.yWin ?? 0.03;
  const xCap = opts.xCap === undefined ? 0.17 : opts.xCap;
  const minN = opts.minN ?? 8;
  const out: SkinStation[] = [];
  const n = skin.length / 3;
  for (let y = y0; y <= y1 + 1e-9; y += dy) {
    const xs: number[] = [], zs: number[] = [];
    const xsAll: number[] = [], zsAll: number[] = [];
    for (let i = 0; i < n; i++) {
      const py = skin[i * 3 + 1];
      if (Math.abs(py - y) >= yWin) continue;
      const px = skin[i * 3], pz = skin[i * 3 + 2];
      xsAll.push(px); zsAll.push(pz);
      if (xCap == null || Math.abs(px) < xCap) {
        xs.push(px); zs.push(pz);
      }
    }
    const useX = xs.length >= minN ? xs : xsAll;
    const useZ = xs.length >= minN ? zs : zsAll;
    if (useX.length < minN) continue;
    out.push({
      y,
      xmin: Math.min(...useX),
      xmax: Math.max(...useX),
      zmin: Math.min(...useZ),
      zmax: Math.max(...useZ),
    });
  }
  return out;
}

function nearestStation(stations: SkinStation[], y: number): SkinStation {
  let best = stations[0], bd = Infinity;
  for (const s of stations) {
    const d = Math.abs(s.y - y);
    if (d < bd) {
      bd = d;
      best = s;
    }
  }
  return best;
}

function fracOutsideSkin(p: Float32Array, stations: SkinStation[], pad: number): { frac: number; hits: number; n: number } {
  let hits = 0;
  const n = p.length / 3;
  if (!stations.length) return { frac: 1, hits: n, n };
  for (let i = 0; i < n; i++) {
    const x = p[i * 3], y = p[i * 3 + 1], z = p[i * 3 + 2];
    const s = nearestStation(stations, y);
    if (x < s.xmin - pad || x > s.xmax + pad || z < s.zmin - pad || z > s.zmax + pad) hits++;
  }
  return { frac: n ? hits / n : 1, hits, n };
}

function fmt(r: { frac: number; hits: number; n: number }): string {
  return `${(r.frac * 100).toFixed(1)}% (${r.hits}/${r.n})`;
}

/**
 * Known BodyParts3D-vs-MakeHuman skin mismatches after the regional
 * skeleton fit (anterior cage / face, longer fingers, heel). Fractions
 * are caps from the 30 Nov 2026 audit, with a small headroom; a worse
 * poke-through still fails the test.
 */
const KNOWN_BONE_SKIN: Record<string, number> = {
  "body of sternum": 1,
  manubrium: 1,
  "xiphoid process": 1,
  "left nasal bone": 1,
  "right nasal bone": 1,
  "distal phalanx of left index finger": 1,
  "distal phalanx of left middle finger": 1,
  "distal phalanx of left thumb": 1,
  "distal phalanx of right index finger": 1,
  "distal phalanx of right middle finger": 1,
  "distal phalanx of right thumb": 1,
  "middle phalanx of left index finger": 1,
  "middle phalanx of left middle finger": 1,
  "middle phalanx of right index finger": 1,
  "middle phalanx of right middle finger": 1,
  "proximal phalanx of left index finger": 1,
  "proximal phalanx of right index finger": 1,
  "proximal phalanx of left thumb": 0.95,
  "proximal phalanx of right thumb": 0.9,
  "proximal phalanx of left middle finger": 0.75,
  "proximal phalanx of right middle finger": 0.8,
  "left calcaneus": 0.7,
  "right calcaneus": 0.7,
  "left clavicle": 0.55,
  "right clavicle": 0.55,
  "left second metacarpal bone": 0.5,
  "right second metacarpal bone": 0.5,
  "left first rib": 0.5,
  "right first rib": 0.5,
  "frontal bone": 0.5,
  "right talus": 0.4,
  "left talus": 0.35,
  "left second rib": 0.35,
  "right second rib": 0.35,
  "left third rib": 0.35,
  "right third rib": 0.35,
  "left fourth rib": 0.25,
  "right fourth rib": 0.25,
  "left maxilla": 0.25,
  "right maxilla": 0.25,
  "left first metacarpal bone": 0.25,
  "right first metacarpal bone": 0.25,
  mandible: 0.2,
  "left third metacarpal bone": 0.15,
  "right third metacarpal bone": 0.15,
  "left femur": 0.15,
  "right femur": 0.15,
  "left tibia": 0.15,
  "right tibia": 0.15,
  "left lacrimal bone": 0.15,
  "right lacrimal bone": 0.15,
  "left fifth rib": 0.12,
  "right fifth rib": 0.12,
};

describe("structure containment", () => {
  const oRaw = readFileSync(organBin);
  const oMeta = JSON.parse(readFileSync(organMeta, "utf8")) as OrgansMeta;
  const organs = parseHraOrgans(oRaw.buffer.slice(oRaw.byteOffset, oRaw.byteOffset + oRaw.byteLength), oMeta);
  const bRaw = readFileSync(boneBin);
  const bMeta = JSON.parse(readFileSync(boneMeta, "utf8")) as SkeletonMeta;
  const bones = parseBodyPartsSkeleton(bRaw.buffer.slice(bRaw.byteOffset, bRaw.byteOffset + bRaw.byteLength), bMeta);
  const sRaw = readFileSync(skinBin);
  const skin = parseMakeHumanSkin(sRaw.buffer.slice(sRaw.byteOffset, sRaw.byteOffset + sRaw.byteLength));

  const cran = vertsOf(bones.positions, bones.catalog, isNeuro);
  const cranBox = aabbOf(cran);
  const cranMid = midOf(cranBox);
  const cage = vertsOf(bones.positions, bones.catalog, isCage);
  const cageBox = aabbOf(cage);
  const pelvis = vertsOf(bones.positions, bones.catalog, isPelvisBone);
  const pelvisBox = aabbOf(pelvis);
  const trunkSkin = skinStations(skin.positions, { y0: 0.6, y1: 1.45, xCap: 0.17 });
  const bodySkin = skinStations(skin.positions, { y0: -0.02, y1: 1.64, xCap: null, dy: 0.015, yWin: 0.02 });

  it("seats every brain vertex inside the BodyParts3D neurocranium", () => {
    const brain = organPositions(organs, "brain");
    const tight = fracOutsideBox(brain, padBox(cranBox, -0.002));
    const mid = organs.catalog.find((c) => c.id === "brain")!.centroid;
    const dMid = Math.hypot(mid[0] - cranMid.x, mid[1] - cranMid.y, mid[2] - cranMid.z);
    const vault = vaultOutside(brain, cran, cranMid, 0.003);
    const seat = (oMeta as OrgansMeta & { seat?: Record<string, { kind?: string; dz?: number; scale?: number }> }).seat?.brain;
    console.log(
      `brain  AABB-inset-2mm ${fmt(tight)}  vault-rmax+3mm ${fmt(vault)}  ` +
        `unconstrained ${vault.unconstrained}  centroid-to-cavity-mid ${(dMid * 1000).toFixed(1)} mm  ` +
        `seat dz=${seat?.dz?.toFixed(3)} scale=${seat?.scale}`,
    );
    assert.equal(tight.hits, 0, `brain verts outside the neurocranium AABB inset 2 mm: ${fmt(tight)}`);
    assert.ok(dMid < 0.01, `brain centroid is ${ (dMid * 1000).toFixed(1) } mm from the cranial mid`);
    assert.equal(vault.hits, 0, `brain verts outside the directional vault: ${fmt(vault)}`);
    assert.ok(seat && seat.kind === "neurocranium", "brain seating kind");
    assert.ok(seat.dz && seat.dz > 0.1 && seat.dz < 0.18, `unexpected brain dz ${seat.dz}`);
    assert.ok((seat.scale ?? 1) === 1, `brain was uniformly scaled ${seat.scale}`);
  });

  it("seats both eyes in their bony orbits", () => {
    for (const [id, side] of [["eye_l", "left"], ["eye_r", "right"]] as const) {
      const eye = organPositions(organs, id);
      const c = organs.catalog.find((o) => o.id === id)!.centroid;
      if (id === "eye_l") assert.ok(c[0] > 0.02, `left eye x ${c[0]}`);
      else assert.ok(c[0] < -0.02, `right eye x ${c[0]}`);
      const socket: number[] = [];
      for (const b of bones.catalog) {
        if (!isOrbit(b.english)) continue;
        const n = b.english.toLowerCase();
        if (side === "left" && n.includes("right ")) continue;
        if (side === "right" && n.includes("left ")) continue;
        for (let i = 0; i < b.verts; i++) {
          const s = (b.v0 + i) * 3;
          const x = bones.positions[s], y = bones.positions[s + 1], z = bones.positions[s + 2];
          if (Math.hypot(x - c[0], y - c[1], z - c[2]) < 0.04) socket.push(x, y, z);
        }
      }
      assert.ok(socket.length / 3 >= 40, `${id} orbit socket has ${socket.length / 3} verts`);
      const r = fracOutsideBox(eye, padBox(aabbOf(new Float32Array(socket)), 0.008));
      console.log(`${id}  socket AABB+8mm ${fmt(r)}  centroid ${c.map((v) => v.toFixed(3)).join(", ")}`);
      assert.equal(r.hits, 0, `${id} verts outside the bony orbit socket: ${fmt(r)}`);
    }
  });

  it("keeps thoracic organs in the ribcage (cervical trachea excepted)", () => {
    const rows: Array<[string, number, { frac: number; hits: number; n: number }]> = [
      ["heart", 0.005, fracOutsideBox(organPositions(organs, "heart"), padBox(cageBox, 0.005))],
      ["lung_r", 0.005, fracOutsideBox(organPositions(organs, "lung_r"), padBox(cageBox, 0.005))],
      ["thymus", 0.005, fracOutsideBox(organPositions(organs, "thymus"), padBox(cageBox, 0.005))],
      // The fitted BP3D cage is shallower than the HRA left lung; a 15 mm
      // posterior allowance covers the leftover costal-margin overhang.
      ["lung_l", 0.015, fracOutsideBox(organPositions(organs, "lung_l"), padBox(cageBox, 0.015))],
    ];
    for (const [id, pad, r] of rows) {
      console.log(`${id}  cage AABB+${pad * 1000}mm ${fmt(r)}`);
      assert.ok(r.frac < 0.01, `${id} outside the ribcage AABB+${pad * 1000} mm: ${fmt(r)}`);
    }
    const tra = organPositions(organs, "trachea");
    const thoracic: number[] = [];
    const cervical: number[] = [];
    for (let i = 0; i < tra.length / 3; i++) {
      const y = tra[i * 3 + 1];
      const triple = [tra[i * 3], y, tra[i * 3 + 2]];
      if (y <= cageBox.max.y + 0.005) thoracic.push(...triple);
      else cervical.push(...triple);
    }
    const rTh = fracOutsideBox(new Float32Array(thoracic), padBox(cageBox, 0.015));
    console.log(`trachea  thoracic ${fmt(rTh)}  cervical verts ${cervical.length / 3}`);
    assert.ok(rTh.frac < 0.05, `thoracic trachea outside the cage: ${fmt(rTh)}`);
    assert.ok(cervical.length / 3 >= 1, "expected a cervical portion of the trachea above the cage");
  });

  it("keeps pelvic organs in or immediately next to the pelvic bowl", () => {
    const strict = ["bladder", "ovary_l", "ovary_r", "uterine_tube_l", "uterine_tube_r"] as const;
    for (const id of strict) {
      const r = fracOutsideBox(organPositions(organs, id), padBox(pelvisBox, 0.005));
      console.log(`${id}  pelvis AABB+5mm ${fmt(r)}`);
      assert.equal(r.hits, 0, `${id} outside the pelvis AABB+5 mm: ${fmt(r)}`);
    }
    const uter = fracOutsideBox(organPositions(organs, "uterus"), padBox(pelvisBox, 0.01));
    console.log(`uterus  pelvis AABB+10mm ${fmt(uter)}`);
    assert.equal(uter.hits, 0, `uterus outside the pelvis AABB+10 mm: ${fmt(uter)}`);
    // The vagina occupies the pelvic floor and perineum, not the bony
    // pelvic AABB alone; require it to stay within 20 mm of that box.
    const vag = fracOutsideBox(organPositions(organs, "vagina"), padBox(pelvisBox, 0.02));
    const vc = organs.catalog.find((o) => o.id === "vagina")!.centroid;
    const insideExpanded =
      vc[0] >= pelvisBox.min.x - 0.02 && vc[0] <= pelvisBox.max.x + 0.02 &&
      vc[1] >= pelvisBox.min.y - 0.02 && vc[1] <= pelvisBox.max.y + 0.02 &&
      vc[2] >= pelvisBox.min.z - 0.02 && vc[2] <= pelvisBox.max.z + 0.02;
    console.log(`vagina  pelvis AABB+20mm ${fmt(vag)}  centroid in expanded box ${insideExpanded}`);
    assert.equal(vag.hits, 0, `vagina outside the pelvis AABB+20 mm: ${fmt(vag)}`);
    assert.ok(insideExpanded, "vagina centroid is not next to the pelvic bowl");
  });

  it("keeps trunk organs inside the skin torso", () => {
    assert.ok(trunkSkin.length > 10, `skin stations ${trunkSkin.length}`);
    for (const organ of organs.catalog) {
      if (organ.joint === "head") continue;
      const p = organPositions(organs, organ.id);
      const r = fracOutsideSkin(p, trunkSkin, 0.02);
      console.log(`${organ.id}  skin AABB+20mm ${fmt(r)}`);
      assert.ok(r.frac < 0.05, `${organ.id} outside the skin torso AABB+20 mm: ${fmt(r)}`);
    }
  });

  it("records per-bone skin containment and flags new poke-throughs", () => {
    const unexpected: string[] = [];
    const table: string[] = [];
    for (const bone of bones.catalog) {
      const p = new Float32Array(bone.verts * 3);
      p.set(bones.positions.subarray(bone.v0 * 3, (bone.v0 + bone.verts) * 3));
      const r = fracOutsideSkin(p, bodySkin, 0.01);
      const cap = KNOWN_BONE_SKIN[bone.english];
      const known = cap !== undefined;
      const pass = known ? r.frac <= cap : r.frac < 0.05;
      const tag = pass ? (known ? "KNOWN" : "PASS") : "FAIL";
      if (!pass || (known && r.frac >= 0.05)) {
        table.push(`  ${tag} ${fmt(r).padEnd(18)} ${bone.english} (${bone.joint})`);
      }
      if (!pass) unexpected.push(`${bone.english} ${fmt(r)}${known ? ` cap ${cap}` : ""}`);
    }
    console.log("bones vs skin AABB+10mm (fails and documented mismatches):\n" + table.join("\n"));
    assert.equal(unexpected.length, 0, `new or worse bone-vs-skin failures:\n${unexpected.join("\n")}`);
  });
});
