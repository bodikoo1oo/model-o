/**
 * Encode a MUS1 muscle pack as MUS2 (meshoptimizer vertex + index buffers,
 * 16-bit unorm positions) and split the gzip+Base64 sidecar into .partNN
 * files that stay under the git push_files size limit.
 *
 * Usage:
 *   node scripts/encode-meshopt-muscles.mjs \
 *     --in /tmp/muscles-fullres/muscles.bin \
 *     --meta /tmp/muscles-fullres/muscles.meta.json \
 *     --out public/muscles/muscles.bin
 */
import { mkdirSync, readFileSync, writeFileSync, existsSync, unlinkSync, readdirSync, statSync } from "node:fs";
import { dirname, basename, join, resolve } from "node:path";
import { gzipSync } from "node:zlib";
import { MeshoptEncoder as enc } from "meshoptimizer/encoder";
import { MeshoptDecoder as dec } from "meshoptimizer/decoder";

const PART_LIMIT = 4_000_000;

function arg(name, fallback) {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : fallback;
}

function wrapB64(bytes) {
  const payload = Buffer.from(bytes).toString("base64");
  return payload.replace(/(.{76})/g, "$1\n") + (payload.length % 76 === 0 ? "" : "\n");
}

function writeParts(b64Path, wrapped) {
  const dir = dirname(b64Path);
  const base = basename(b64Path);
  for (const name of readdirSync(dir)) {
    if (name.startsWith(base + ".part")) unlinkSync(join(dir, name));
  }
  const manifest = b64Path + ".manifest";
  const written = [];
  if (wrapped.length <= PART_LIMIT) {
    if (existsSync(manifest)) unlinkSync(manifest);
    writeFileSync(b64Path, wrapped);
    return [b64Path];
  }
  if (existsSync(b64Path)) unlinkSync(b64Path);
  let i = 0;
  let n = 1;
  while (i < wrapped.length) {
    let chunk = wrapped.slice(i, i + PART_LIMIT);
    if (i + PART_LIMIT < wrapped.length) {
      const nl = chunk.lastIndexOf("\n");
      if (nl > 0) chunk = chunk.slice(0, nl + 1);
    }
    const part = join(dir, `${base}.part${String(n).padStart(2, "0")}`);
    writeFileSync(part, chunk);
    written.push(part);
    i += chunk.length;
    n += 1;
  }
  writeFileSync(manifest, JSON.stringify({ parts: written.length, encoding: "meshopt-mus2" }) + "\n");
  return written;
}

await enc.ready;
await dec.ready;

const inPath = resolve(arg("--in", "/tmp/muscles-fullres/muscles.bin"));
const metaPath = resolve(arg("--meta", "/tmp/muscles-fullres/muscles.meta.json"));
const outPath = resolve(arg("--out", "public/muscles/muscles.bin"));

const buf = readFileSync(inPath);
const magic = buf.subarray(0, 4).toString("ascii");
if (magic !== "MUS1") throw new Error(`expected MUS1, got ${magic}`);
const nV = buf.readUInt32LE(4);
const nI = buf.readUInt32LE(8);
const nM = buf.readUInt32LE(12);
const ansur = buf.readFloatLE(16);
const pos = new Float32Array(buf.buffer, buf.byteOffset + 36, nV * 3);
const idx = new Uint16Array(buf.buffer, buf.byteOffset + 36 + nV * 12, nI);
const meta = JSON.parse(readFileSync(metaPath, "utf8"));
if (meta.catalog.length !== nM) throw new Error("catalog / header muscle count mismatch");

const newPos = new Float32Array(nV * 3);
const newIdx = new Uint16Array(nI);
let vOff = 0;
let iOff = 0;
const catalog = [];
for (const c of meta.catalog) {
  const pv = pos.subarray(c.v0 * 3, (c.v0 + c.verts) * 3);
  const pi = new Uint32Array(c.indices);
  for (let k = 0; k < c.indices; k++) pi[k] = idx[c.i0 + k];
  const [remap, unique] = enc.reorderMesh(pi, true, true);
  const used = new Float32Array(unique * 3);
  for (let old = 0; old < c.verts; old++) {
    const neu = remap[old];
    if (neu === 0xffffffff || neu >= unique) continue;
    used[neu * 3] = pv[old * 3];
    used[neu * 3 + 1] = pv[old * 3 + 1];
    used[neu * 3 + 2] = pv[old * 3 + 2];
  }
  newPos.set(used, vOff * 3);
  for (let k = 0; k < c.indices; k++) {
    if (pi[k] > 65534) throw new Error(`${c.id} local index overflow`);
    newIdx[iOff + k] = pi[k];
  }
  catalog.push({ ...c, official_verts: c.verts, official_faces: c.indices / 3, v0: vOff, verts: unique, i0: iOff, indices: c.indices });
  vOff += unique;
  iOff += c.indices;
}

let minx = Infinity, miny = Infinity, minz = Infinity;
let maxx = -Infinity, maxy = -Infinity, maxz = -Infinity;
for (let i = 0; i < vOff; i++) {
  const x = newPos[i * 3], y = newPos[i * 3 + 1], z = newPos[i * 3 + 2];
  if (x < minx) minx = x; if (y < miny) miny = y; if (z < minz) minz = z;
  if (x > maxx) maxx = x; if (y > maxy) maxy = y; if (z > maxz) maxz = z;
}
const sx = maxx - minx || 1, sy = maxy - miny || 1, sz = maxz - minz || 1;
const q = new Uint16Array(vOff * 4);
for (let i = 0; i < vOff; i++) {
  q[i * 4] = Math.max(0, Math.min(65535, Math.round(((newPos[i * 3] - minx) / sx) * 65535)));
  q[i * 4 + 1] = Math.max(0, Math.min(65535, Math.round(((newPos[i * 3 + 1] - miny) / sy) * 65535)));
  q[i * 4 + 2] = Math.max(0, Math.min(65535, Math.round(((newPos[i * 3 + 2] - minz) / sz) * 65535)));
}

const posEnc = enc.encodeVertexBuffer(new Uint8Array(q.buffer, q.byteOffset, vOff * 8), vOff, 8);
const glob = new Uint32Array(iOff);
for (const c of catalog) {
  for (let k = 0; k < c.indices; k++) glob[c.i0 + k] = c.v0 + newIdx[c.i0 + k];
}
const idxEnc = enc.encodeIndexBuffer(new Uint8Array(glob.buffer, glob.byteOffset, glob.byteLength), iOff, 4);

// Verify
const qBack = new Uint8Array(vOff * 8);
dec.decodeVertexBuffer(qBack, vOff, 8, posEnc);
const q16 = new Uint16Array(qBack.buffer, qBack.byteOffset, vOff * 4);
const decodedPos = new Float32Array(vOff * 3);
let sum = 0, maxe = 0;
for (let i = 0; i < vOff; i++) {
  decodedPos[i * 3] = (q16[i * 4] / 65535) * sx + minx;
  decodedPos[i * 3 + 1] = (q16[i * 4 + 1] / 65535) * sy + miny;
  decodedPos[i * 3 + 2] = (q16[i * 4 + 2] / 65535) * sz + minz;
  const e = Math.hypot(decodedPos[i * 3] - newPos[i * 3], decodedPos[i * 3 + 1] - newPos[i * 3 + 1], decodedPos[i * 3 + 2] - newPos[i * 3 + 2]);
  sum += e;
  if (e > maxe) maxe = e;
}
// meshopt may cycle each triangle's vertices; winding and topology stay the same.
const iBack = new Uint8Array(iOff * 4);
dec.decodeIndexBuffer(iBack, iOff, 4, idxEnc);
const gBack = new Uint32Array(iBack.buffer, iBack.byteOffset, iOff);
function triKey(a, b, c) {
  // Canonical rotation that preserves winding (start at the min vertex).
  if (b < a && b < c) return `${b},${c},${a}`;
  if (c < a && c < b) return `${c},${a},${b}`;
  return `${a},${b},${c}`;
}
for (const c of catalog) {
  const src = new Set();
  const dst = new Set();
  for (let k = 0; k < c.indices; k += 3) {
    const i = c.i0 + k;
    src.add(triKey(glob[i], glob[i + 1], glob[i + 2]));
    dst.add(triKey(gBack[i], gBack[i + 1], gBack[i + 2]));
    const loc = [gBack[i] - c.v0, gBack[i + 1] - c.v0, gBack[i + 2] - c.v0];
    if (loc.some((v) => v < 0 || v > 65534 || v >= c.verts)) {
      throw new Error(`local index out of range in ${c.id}: ${loc}`);
    }
  }
  if (src.size !== dst.size) throw new Error(`triangle count changed in ${c.id}`);
  for (const k of src) if (!dst.has(k)) throw new Error(`triangle lost in ${c.id}: ${k}`);
}

const header = Buffer.alloc(64);
header.write("MUS2", 0);
header.writeUInt32LE(vOff, 4);
header.writeUInt32LE(iOff, 8);
header.writeUInt32LE(catalog.length, 12);
header.writeFloatLE(ansur, 16);
header.writeUInt8(1, 20); // posMode: unorm16 stride 8
header.writeUInt8(1, 21); // idxMode: meshopt triangles uint32 global
header.writeUInt8(16, 22); // quant bits
header.writeUInt8(0, 23);
header.writeFloatLE(miny, 24);
header.writeFloatLE(maxy, 28);
header.writeUInt32LE(posEnc.length, 32);
header.writeUInt32LE(idxEnc.length, 36);
header.writeFloatLE(minx, 40);
header.writeFloatLE(miny, 44);
header.writeFloatLE(minz, 48);
header.writeFloatLE(maxx, 52);
header.writeFloatLE(maxy, 56);
header.writeFloatLE(maxz, 60);

const mus2 = Buffer.concat([header, Buffer.from(posEnc), Buffer.from(idxEnc)]);
const gz = gzipSync(mus2, { level: 9 });
const wrapped = wrapB64(gz);

mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, mus2);
const b64Path = outPath + ".b64";
const parts = writeParts(b64Path, wrapped);

// Decoded MUS1 (float, post-reorder/quantize) for quality sidecar + tests of the raw path.
const mus1 = Buffer.alloc(36 + vOff * 12 + iOff * 2);
mus1.write("MUS1", 0);
mus1.writeUInt32LE(vOff, 4);
mus1.writeUInt32LE(iOff, 8);
mus1.writeUInt32LE(catalog.length, 12);
mus1.writeFloatLE(ansur, 16);
mus1.writeFloatLE(miny, 20);
mus1.writeFloatLE(maxy, 24);
mus1.writeFloatLE(minx, 28);
mus1.writeFloatLE(maxx, 32);
Buffer.from(decodedPos.buffer, decodedPos.byteOffset, decodedPos.byteLength).copy(mus1, 36);
const local = new Uint16Array(iOff);
for (const c of catalog) {
  for (let k = 0; k < c.indices; k++) local[c.i0 + k] = newIdx[c.i0 + k];
}
Buffer.from(local.buffer, local.byteOffset, local.byteLength).copy(mus1, 36 + vOff * 12);
const decodedPath = outPath.replace(/\.bin$/, ".decoded.bin");
writeFileSync(decodedPath, mus1);

const report = {
  encoding: "mus2-meshopt-unorm16",
  verts: vOff,
  tris: iOff / 3,
  muscles: catalog.length,
  mus2_bytes: mus2.length,
  gzip_bytes: gz.length,
  b64_bytes: wrapped.length,
  parts: parts.map((p) => basename(p)),
  part_limit: PART_LIMIT,
  pos_enc: posEnc.length,
  idx_enc: idxEnc.length,
  quantize_mean_mm: +(sum / vOff * 1000).toFixed(4),
  quantize_hausdorff_mm: +(maxe * 1000).toFixed(4),
  catalog,
};
writeFileSync(outPath.replace(/\.bin$/, ".meshopt.json"), JSON.stringify(report) + "\n");

for (const p of parts) console.log("part", basename(p), statSync(p).size);
console.log(JSON.stringify({
  verts: vOff,
  tris: iOff / 3,
  mus2: mus2.length,
  gzip: gz.length,
  b64: wrapped.length,
  parts: parts.map((p) => basename(p)),
  quantize_mean_mm: report.quantize_mean_mm,
  quantize_hausdorff_mm: report.quantize_hausdorff_mm,
  decoded: decodedPath,
}, null, 2));
