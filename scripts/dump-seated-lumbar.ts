/**
 * Dump the midline spinous processes of the seated L3–L5 (BodyParts3D,
 * CC BY-SA 2.1 JP; spine seat exactly as spine-chain.test.ts) for
 * build-mh-skin.py's lumbar soft-tissue cover. Usage:
 *   node --experimental-strip-types scripts/dump-seated-lumbar.ts > scripts/lumbar-seated.json
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseMakeHumanSkin } from "../src/model/mh-skin.ts";
import { parseBodyPartsSkeleton } from "../src/model/bp3d-bones.ts";
import { applySpineSeatToSkeleton, computeSpineSeat } from "../src/model/spine-seat.ts";

const PUB = join(dirname(fileURLToPath(import.meta.url)), "../public/");
const ab = (b: Buffer) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
const skin = parseMakeHumanSkin(ab(readFileSync(PUB + "skin/female-ansur.bin")));
const raw = parseBodyPartsSkeleton(ab(readFileSync(PUB + "bones/skeleton.bin")), JSON.parse(readFileSync(PUB + "bones/skeleton.meta.json", "utf8")));
const s = applySpineSeatToSkeleton(raw, computeSpineSeat(skin, raw));
const levels: Record<string, number[][]> = {};
for (const [key, name] of [["L3", "third lumbar vertebra"], ["L4", "fourth lumbar vertebra"], ["L5", "fifth lumbar vertebra"]] as const) {
  const b = s.catalog.find((c) => c.english === name)!;
  const pts: number[][] = [];
  let zc = 0;
  for (let i = 0; i < b.verts; i++) zc += s.positions[(b.v0 + i) * 3 + 2]! / b.verts;
  for (let i = 0; i < b.verts; i++) {
    const k = (b.v0 + i) * 3;
    // Midline (|x| < 8 mm, as the test's tip) and behind the centroid: the spinous process.
    if (Math.abs(s.positions[k]!) < 0.008 && s.positions[k + 2]! < zc) pts.push([0, 1, 2].map((j) => Math.round(s.positions[k + j]! * 1e5) / 1e5));
  }
  levels[key] = pts;
}
process.stdout.write(JSON.stringify({ source: "BodyParts3D L3–L5 midline spinous processes, spine-seated (spine-seat.ts)", units: "m", levels }) + "\n");
