/**
 * Dump decoded packed muscle positions (muscles.bin, meshopt) for the
 * given ids as JSON, for offline builders that need the packed vertex
 * order (scripts/build-calf-chain-seat.py --packed).
 *   node --experimental-strip-types scripts/dump-packed-muscles.ts OUT.json id1 id2 ...
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { decodeBodyPartsMuscles, type MusclesMeta } from "../src/model/bp3d-muscles.ts";

const pub = join(import.meta.dirname, "../public");
const [out, ...ids] = process.argv.slice(2);
const b = readFileSync(join(pub, "muscles/muscles.bin"));
const meta = JSON.parse(readFileSync(join(pub, "muscles/muscles.meta.json"), "utf8")) as MusclesMeta;
const m = await decodeBodyPartsMuscles(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, meta);
const res: Record<string, number[]> = {};
for (const e of m.catalog) {
  if (ids.length && !ids.includes(e.id)) continue;
  res[e.id] = Array.from(m.positions.subarray(e.v0 * 3, (e.v0 + e.verts) * 3));
}
writeFileSync(out!, JSON.stringify(res));
console.log(`wrote ${Object.keys(res).length} muscles to ${out}`);
