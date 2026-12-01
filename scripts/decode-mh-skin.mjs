import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/** A single *.b64 sidecar, or ordered *.b64.part01, .part02, … when the gzip+Base64 is too large for one Git file. */
function readB64Text(b64Path) {
  const dir = dirname(b64Path);
  const prefix = basename(b64Path) + ".part";
  const parts = existsSync(dir)
    ? readdirSync(dir).filter((n) => n.startsWith(prefix)).sort()
    : [];
  const manifestPath = `${b64Path}.manifest`;
  let expected = 0;
  if (existsSync(manifestPath)) {
    try {
      const doc = JSON.parse(readFileSync(manifestPath, "utf8"));
      expected = Number(doc.parts) || 0;
    } catch {
      expected = 0;
    }
  }
  // Prefer a complete part set (manifest lists the count) so a mid-push
  // clone still decodes the previous single sidecar.
  if (expected > 0 && parts.length >= expected) {
    return parts.map((n) => readFileSync(join(dir, n), "utf8")).join("");
  }
  if (existsSync(b64Path)) return readFileSync(b64Path, "utf8");
  if (parts.length) {
    return parts.map((n) => readFileSync(join(dir, n), "utf8")).join("");
  }
  return null;
}

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

function decodeAsset({ b64Path, binPath, magic, label }) {
  const b64Text = readB64Text(b64Path);
  if (b64Text == null) {
    if (!existsSync(binPath)) {
      console.warn(`no ${label} sidecar or binary at ${binPath}`);
      return false;
    }
    return true;
  }
  let data = Buffer.from(b64Text.replace(/\s+/g, ""), "base64");
  if (data.length >= 2 && data[0] === 0x1f && data[1] === 0x8b) {
    data = gunzipSync(data);
  }
  const got = data.subarray(0, 4).toString("ascii");
  const allowed = magic.includes("|") ? magic.split("|") : [magic];
  if (data.length < 36 || !allowed.includes(got)) {
    console.error(`decoded ${label} is not a ${allowed.join("/")} asset (got ${got})`);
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
  magic: "MUS1|MUS2",
  label: "BodyParts3D muscles",
});
const okFat = decodeAsset({
  b64Path: join(root, "public/fat/fat.bin.b64"),
  binPath: join(root, "public/fat/fat.bin"),
  magic: "ORG1",
  label: "HuBMAP HRA fat and mammary",
});
const okViscera = decodeAsset({
  b64Path: join(root, "public/organs/viscera.bin.b64"),
  binPath: join(root, "public/organs/viscera.bin"),
  magic: "ORG1",
  label: "BodyParts3D viscera",
});
const okLinea = decodeAsset({
  b64Path: join(root, "public/muscles/linea-alba.bin.b64"),
  binPath: join(root, "public/muscles/linea-alba.bin"),
  magic: "ORG1",
  label: "BodyParts3D linea alba",
});
const okHands = decodeAsset({
  b64Path: join(root, "public/muscles/hand-intrinsics.bin.b64"),
  binPath: join(root, "public/muscles/hand-intrinsics.bin"),
  magic: "ORG1",
  label: "BodyParts3D hand lumbricals and interossei",
});
const okItb = decodeAsset({
  b64Path: join(root, "public/muscles/iliotibial.bin.b64"),
  binPath: join(root, "public/muscles/iliotibial.bin"),
  magic: "ORG1",
  label: "BodyParts3D iliotibial tracts",
});
const okCartilage = decodeAsset({
  b64Path: join(root, "public/cartilage/laryngeal.bin.b64"),
  binPath: join(root, "public/cartilage/laryngeal.bin"),
  magic: "ORG1",
  label: "BodyParts3D laryngeal cartilages",
});
const okCostal = decodeAsset({
  b64Path: join(root, "public/cartilage/costal.bin.b64"),
  binPath: join(root, "public/cartilage/costal.bin"),
  magic: "ORG1",
  label: "BodyParts3D costal cartilages 1–7",
});
const okHandBones = decodeAsset({
  b64Path: join(root, "public/bones/hand-bones.bin.b64"),
  binPath: join(root, "public/bones/hand-bones.bin"),
  magic: "BPS1",
  label: "BodyParts3D official hand bones",
});
if (!okSkin || !okBones || !okOrgans || !okMuscles || !okFat || !okViscera || !okLinea || !okItb || !okHands || !okCartilage || !okCostal || !okHandBones) process.exit(1);
