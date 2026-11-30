import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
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
  let data = Buffer.from(readFileSync(b64Path, "utf8").replace(/\s+/g, ""), "base64");
  if (data.length >= 2 && data[0] === 0x1f && data[1] === 0x8b) {
    data = gunzipSync(data);
  }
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
const okOrgans = decodeAsset({
  b64Path: join(root, "public/organs/organs.bin.b64"),
  binPath: join(root, "public/organs/organs.bin"),
  magic: "ORG1",
  label: "HuBMAP HRA organs",
});
const okMuscles = decodeAsset({
  b64Path: join(root, "public/muscles/muscles.bin.b64"),
  binPath: join(root, "public/muscles/muscles.bin"),
  magic: "MUS1",
  label: "BodyParts3D muscles",
});
if (!okSkin || !okBones || !okOrgans || !okMuscles) process.exit(1);
