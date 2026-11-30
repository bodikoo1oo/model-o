import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

function decodeAsset({ b64Path, binPath, magic, label }) {
  if (!existsSync(b64Path)) {
    if (!existsSync(binPath)) {
      console.warn(`no ${label} sidecar or binary at ${binPath}`);
      return false;
    }
    return true;
  }
  const data = Buffer.from(readFileSync(b64Path, "utf8").replace(/\s+/g, ""), "base64");
  if (data.length < 36 || data.subarray(0, 4).toString("ascii") !== magic) {
    console.error(`decoded ${label} is not a ${magic} asset`);
    return false;
  }
  if (existsSync(binPath) && readFileSync(binPath).equals(data)) return true;
  writeFileSync(binPath, data);
  console.log(`decoded ${label} (${data.length} bytes) → ${binPath.replace(root + "/", "")}`);
  return true;
}

const okSkin = decodeAsset({
  b64Path: join(root, "public/skin/female-ansur.bin.b64"),
  binPath: join(root, "public/skin/female-ansur.bin"),
  magic: "MHS1",
  label: "MakeHuman skin",
});
const okBones = decodeAsset({
  b64Path: join(root, "public/bones/skeleton.bin.b64"),
  binPath: join(root, "public/bones/skeleton.bin"),
  magic: "BPS1",
  label: "BodyParts3D skeleton",
});
if (!okSkin || !okBones) process.exit(1);
