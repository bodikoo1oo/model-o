import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const b64Path = join(root, "public/skin/female-ansur.bin.b64");
const binPath = join(root, "public/skin/female-ansur.bin");
if (!existsSync(b64Path)) {
  if (!existsSync(binPath)) {
    console.warn("no MakeHuman skin sidecar or binary at public/skin/");
    process.exit(1);
  }
  process.exit(0);
}
const data = Buffer.from(readFileSync(b64Path, "utf8").replace(/\s+/g, ""), "base64");
if (data.length < 36 || data.subarray(0, 4).toString("ascii") !== "MHS1") {
  console.error("decoded skin is not an MHS1 asset");
  process.exit(1);
}
if (existsSync(binPath) && readFileSync(binPath).equals(data)) process.exit(0);
writeFileSync(binPath, data);
console.log(`decoded MakeHuman skin (${data.length} bytes) → public/skin/female-ansur.bin`);
