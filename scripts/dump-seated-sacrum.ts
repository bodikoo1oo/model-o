/**
 * Dump the display-seated sacrum (BodyParts3D FMA16202, CC BY-SA 2.1 JP;
 * fibula + hip-joint seat exactly as MannequinView) for build-mh-skin.py's
 * sacral soft-tissue cover. Usage:
 *   node --experimental-strip-types scripts/dump-seated-sacrum.ts > scripts/sacrum-seated.json
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseMakeHumanSkin } from "../src/model/mh-skin.ts";
import { parseBodyPartsSkeleton } from "../src/model/bp3d-bones.ts";
import { seatLegSkeleton } from "../src/model/leg-seat-pipeline.ts";

const PUB = join(dirname(fileURLToPath(import.meta.url)), "../public/");
const ab = (b: Buffer) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
const J = (p: string) => JSON.parse(readFileSync(PUB + p, "utf8"));
const skin = parseMakeHumanSkin(readFileSync(PUB + "skin/female-ansur.bin").buffer as ArrayBuffer);
const raw = parseBodyPartsSkeleton(ab(readFileSync(PUB + "bones/skeleton.bin")), J("bones/skeleton.meta.json"));
const s = seatLegSkeleton(skin, raw, J("bones/fibula-seat.json"), J("muscles/leg-reseat.json"), J("muscles/calf-chain-seat.json"), J("bones/hip-joint-seat.json"));
const b = s.skeleton.catalog.find((c) => c.english === "sacrum")!;
const pts: number[][] = [];
for (let i = 0; i < b.verts; i++) {
  const k = (b.v0 + i) * 3;
  pts.push([0, 1, 2].map((j) => Math.round(s.skeleton.positions[k + j]! * 1e5) / 1e5));
}
process.stdout.write(JSON.stringify({ source: "BodyParts3D sacrum, display-seated (fibula + hip-joint seat)", units: "m", points: pts }) + "\n");
