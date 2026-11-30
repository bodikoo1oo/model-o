import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { ANSUR_STATURE_MM, BREADTH, CALCANEUS, DELEVA_STATURE_MM, MALLEOLUS_MM, PELVIS_BONE, SEGMENTS, statureScale } from "./body.ts";
import { SKIN_BONES } from "./body-skin.ts";
import { parseBodyPartsSkeleton, type SkeletonMeta } from "./bp3d-bones.ts";
import { parseMakeHumanSkin } from "./mh-skin.ts";

const here = dirname(fileURLToPath(import.meta.url));
const binPath = join(here, "../../public/bones/skeleton.bin");
const metaPath = join(here, "../../public/bones/skeleton.meta.json");

describe("BodyParts3D skeleton asset", () => {
  const raw = readFileSync(binPath);
  const meta = JSON.parse(readFileSync(metaPath, "utf8")) as SkeletonMeta;
  const parsed = parseBodyPartsSkeleton(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength), meta);

  it("is a BPS1 mesh at ANSUR stature with a full catalog", () => {
    assert.equal(meta.license, "CC-BY-4.0");
    assert.match(meta.attribution, /BodyParts3D/);
    assert.ok(parsed.catalog.length >= 200 && parsed.catalog.length <= 220, `bones ${parsed.catalog.length}`);
    assert.equal(parsed.catalog.length, meta.bones);
    const height = parsed.ymax - parsed.ymin;
    const stature = ANSUR_STATURE_MM / 1000;
    assert.ok(Math.abs(height - stature) < 0.015, `height ${height} vs ${stature}`);
    assert.ok(parsed.ymin > -0.02 && parsed.ymin < 0.02, `sole ${parsed.ymin}`);
    assert.ok(parsed.positions.length / 3 > 20000, `verts ${parsed.positions.length / 3}`);
    assert.equal(parsed.indices.length % 3, 0);
    let finite = true;
    for (let i = 0; i < parsed.positions.length; i++) if (!Number.isFinite(parsed.positions[i])) finite = false;
    assert.ok(finite, "positions finite");
  });

  it("maps every bone to a valid MANN-K joint and covers the 19-bone graph", () => {
    const covered = new Set<string>();
    for (const bone of parsed.catalog) {
      assert.ok(bone.uk.trim().length > 0, `missing uk for ${bone.english}`);
      assert.ok(bone.latin.trim().length > 0, `missing latin for ${bone.english}`);
      assert.ok(Number.isInteger(bone.jointIndex) && bone.jointIndex >= 0 && bone.jointIndex < SKIN_BONES.length);
      assert.equal(SKIN_BONES[bone.jointIndex], bone.joint, `${bone.english} joint mismatch`);
      assert.ok(bone.verts >= 3 && bone.indices >= 3, `${bone.english} empty`);
      assert.ok(bone.v0 + bone.verts <= parsed.positions.length / 3);
      assert.ok(bone.i0 + bone.indices <= parsed.indices.length);
      let maxI = 0;
      for (let i = 0; i < bone.indices; i++) {
        const idx = parsed.indices[bone.i0 + i];
        if (idx > maxI) maxI = idx;
      }
      assert.ok(maxI < bone.verts, `${bone.english} local index ${maxI} >= ${bone.verts}`);
      covered.add(bone.joint);
    }
    for (const name of SKIN_BONES) {
      assert.ok(covered.has(name), `no meshes parented to ${name}`);
    }
  });

  it("includes the landmark bones under the expected joints", () => {
    const byEn = new Map(parsed.catalog.map((b) => [b.english, b]));
    const expect: Array<[string, string]> = [
      ["left femur", "hipL"],
      ["right femur", "hipR"],
      ["left humerus", "shoulderL"],
      ["right humerus", "shoulderR"],
      ["left ulna", "elbowL"],
      ["right radius", "elbowR"],
      ["left tibia", "kneeL"],
      ["right patella", "kneeR"],
      ["left talus", "ankleL"],
      ["sacrum", "pelvis"],
      ["left hip bone", "pelvis"],
      ["mandible", "head"],
      ["atlas", "neck"],
      ["axis", "neck"],
      ["body of sternum", "thoracic"],
      ["manubrium", "thoracic"],
      ["xiphoid process", "thoracic"],
      ["fifth lumbar vertebra", "lumbar"],
      ["left scaphoid", "wristL"],
      ["right first metatarsal bone", "ballR"],
    ];
    for (const [english, joint] of expect) {
      const bone = byEn.get(english);
      assert.ok(bone, `missing ${english}`);
      assert.equal(bone!.joint, joint, `${english} -> ${bone!.joint}, expected ${joint}`);
    }
  });

  it("records a measured (not invented) source stature and the ANSUR scale", () => {
    assert.ok(Math.abs(meta.source_stature_m - 1.70675) < 1e-4, `source ${meta.source_stature_m}`);
    const expected = (ANSUR_STATURE_MM / 1000) / meta.source_stature_m;
    assert.ok(Math.abs(meta.scale - expected) < 1e-6, `scale ${meta.scale} vs ${expected}`);
    assert.ok(Math.abs(meta.ansur_stature_m - ANSUR_STATURE_MM / 1000) < 1e-6);
  });
});


function segM(id: (typeof SEGMENTS)[number]["id"]): number {
  const row = SEGMENTS.find((item) => item.id === id)!;
  return (row.lengthMm * statureScale(ANSUR_STATURE_MM)) / 1000;
}

/** Rest-pose joint origins, same construction as MannequinView.tsx. */
function mannkJoints(): Record<string, [number, number, number]> {
  const hipY = MALLEOLUS_MM / 1000 + segM("shank") + segM("thigh");
  const hipX = BREADTH.bicristalMm / 2000;
  const shX = BREADTH.biacromialMm / 2000;
  const shY = hipY + segM("pelvis") + segM("mid") + segM("up") * 0.42;
  const kneeY = hipY - segM("thigh");
  const ankleY = kneeY - segM("shank");
  const elbowY = shY - segM("uarm");
  const wristY = elbowY - segM("farm");
  return {
    hipL: [hipX, hipY, 0],
    hipR: [-hipX, hipY, 0],
    kneeL: [hipX, kneeY, 0],
    kneeR: [-hipX, kneeY, 0],
    ankleL: [hipX, ankleY, 0],
    ankleR: [-hipX, ankleY, 0],
    shoulderL: [shX, shY, 0],
    shoulderR: [-shX, shY, 0],
    elbowL: [shX, elbowY, 0],
    elbowR: [-shX, elbowY, 0],
    wristL: [shX, wristY, 0],
    wristR: [-shX, wristY, 0],
  };
}

function boneVerts(data: ReturnType<typeof parseBodyPartsSkeleton>, english: string): Float32Array {
  const bone = data.catalog.find((b) => b.english === english);
  assert.ok(bone, `missing ${english}`);
  return data.positions.subarray(bone!.v0 * 3, (bone!.v0 + bone!.verts) * 3);
}

function endCentroids(pos: Float32Array, towards: [number, number, number], frac = 0.12): { proximal: [number, number, number]; distal: [number, number, number] } {
  const n = pos.length / 3;
  const c = [0, 0, 0];
  for (let i = 0; i < n; i++) {
    c[0] += pos[i * 3];
    c[1] += pos[i * 3 + 1];
    c[2] += pos[i * 3 + 2];
  }
  c[0] /= n; c[1] /= n; c[2] /= n;
  // covariance → first principal axis (power iteration is enough here)
  const cov = [0, 0, 0, 0, 0, 0]; // xx xy xz yy yz zz
  for (let i = 0; i < n; i++) {
    const x = pos[i * 3] - c[0], y = pos[i * 3 + 1] - c[1], z = pos[i * 3 + 2] - c[2];
    cov[0] += x * x; cov[1] += x * y; cov[2] += x * z;
    cov[3] += y * y; cov[4] += y * z; cov[5] += z * z;
  }
  let ax = 0, ay = 1, az = 0;
  for (let k = 0; k < 12; k++) {
    const nx = cov[0] * ax + cov[1] * ay + cov[2] * az;
    const ny = cov[1] * ax + cov[3] * ay + cov[4] * az;
    const nz = cov[2] * ax + cov[4] * ay + cov[5] * az;
    const L = Math.hypot(nx, ny, nz) || 1;
    ax = nx / L; ay = ny / L; az = nz / L;
  }
  const t: number[] = [];
  for (let i = 0; i < n; i++) {
    t.push((pos[i * 3] - c[0]) * ax + (pos[i * 3 + 1] - c[1]) * ay + (pos[i * 3 + 2] - c[2]) * az);
  }
  const sorted = [...t].sort((a, b) => a - b);
  const loQ = sorted[Math.floor((n - 1) * frac)];
  const hiQ = sorted[Math.ceil((n - 1) * (1 - frac))];
  const lo = [0, 0, 0], hi = [0, 0, 0];
  let nLo = 0, nHi = 0;
  for (let i = 0; i < n; i++) {
    if (t[i] <= loQ) { lo[0] += pos[i * 3]; lo[1] += pos[i * 3 + 1]; lo[2] += pos[i * 3 + 2]; nLo++; }
    if (t[i] >= hiQ) { hi[0] += pos[i * 3]; hi[1] += pos[i * 3 + 1]; hi[2] += pos[i * 3 + 2]; nHi++; }
  }
  for (let k = 0; k < 3; k++) { lo[k] /= nLo || 1; hi[k] /= nHi || 1; }
  const dLo = Math.hypot(lo[0] - towards[0], lo[1] - towards[1], lo[2] - towards[2]);
  const dHi = Math.hypot(hi[0] - towards[0], hi[1] - towards[1], hi[2] - towards[2]);
  const proximal = (dLo <= dHi ? lo : hi) as [number, number, number];
  const distal = (dLo <= dHi ? hi : lo) as [number, number, number];
  return { proximal, distal };
}

function dist(a: [number, number, number], b: [number, number, number]): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

describe("BodyParts3D regional female fit", () => {
  const raw = readFileSync(binPath);
  const meta = JSON.parse(readFileSync(metaPath, "utf8")) as SkeletonMeta;
  const parsed = parseBodyPartsSkeleton(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength), meta);
  const joints = mannkJoints();
  const skinPath = join(here, "../../public/skin/female-ansur.bin");
  const skinRaw = readFileSync(skinPath);
  const skin = parseMakeHumanSkin(skinRaw.buffer.slice(skinRaw.byteOffset, skinRaw.byteOffset + skinRaw.byteLength));

  it("keeps ANSUR stature after the regional fit", () => {
    const height = parsed.ymax - parsed.ymin;
    assert.ok(Math.abs(height - ANSUR_STATURE_MM / 1000) < 0.015, `height ${height}`);
    assert.ok(parsed.ymin > -0.02 && parsed.ymin < 0.02, `sole ${parsed.ymin}`);
    void DELEVA_STATURE_MM;
    void CALCANEUS;
  });

  it("sits long-bone articular ends on the MANN-K joints", () => {
    const pairs: Array<[string, keyof typeof joints, keyof typeof joints]> = [
      ["left femur", "hipL", "kneeL"],
      ["right femur", "hipR", "kneeR"],
      ["left tibia", "kneeL", "ankleL"],
      ["right tibia", "kneeR", "ankleR"],
      ["left humerus", "shoulderL", "elbowL"],
      ["right humerus", "shoulderR", "elbowR"],
      ["left ulna", "elbowL", "wristL"],
      ["right ulna", "elbowR", "wristR"],
      ["left radius", "elbowL", "wristL"],
      ["right radius", "elbowR", "wristR"],
    ];
    for (const [english, ja, jb] of pairs) {
      const ends = endCentroids(boneVerts(parsed, english), joints[ja]);
      const dA = dist(ends.proximal, joints[ja]);
      const dB = dist(ends.distal, joints[jb]);
      assert.ok(dA < 0.02, `${english} proximal ${dA} m from ${ja}`);
      assert.ok(dB < 0.02, `${english} distal ${dB} m from ${jb}`);
    }
  });

  it("matches published female pelvic and thoracic breadths", () => {
    const left = boneVerts(parsed, "left hip bone");
    const right = boneVerts(parsed, "right hip bone");
    const nL = left.length / 3, nR = right.length / 3;
    let lMax = -Infinity, rMin = Infinity, lZ0 = Infinity, lZ1 = -Infinity, lY0 = Infinity, lY1 = -Infinity;
    let rZ0 = Infinity, rZ1 = -Infinity, rY0 = Infinity, rY1 = -Infinity;
    for (let i = 0; i < nL; i++) {
      lMax = Math.max(lMax, left[i * 3]);
      lZ0 = Math.min(lZ0, left[i * 3 + 2]); lZ1 = Math.max(lZ1, left[i * 3 + 2]);
      lY0 = Math.min(lY0, left[i * 3 + 1]); lY1 = Math.max(lY1, left[i * 3 + 1]);
    }
    for (let i = 0; i < nR; i++) {
      rMin = Math.min(rMin, right[i * 3]);
      rZ0 = Math.min(rZ0, right[i * 3 + 2]); rZ1 = Math.max(rZ1, right[i * 3 + 2]);
      rY0 = Math.min(rY0, right[i * 3 + 1]); rY1 = Math.max(rY1, right[i * 3 + 1]);
    }
    const biiliac = (lMax - rMin) * 1000;
    assert.ok(Math.abs(biiliac - BREADTH.bicristalMm) < 3, `bi-iliac ${biiliac} vs ${BREADTH.bicristalMm}`);
    const iliacAp = (((lZ1 - lZ0) + (rZ1 - rZ0)) / 2) * 1000;
    assert.ok(Math.abs(iliacAp - PELVIS_BONE.iliacAp) < 3, `iliac AP ${iliacAp} vs ${PELVIS_BONE.iliacAp}`);
    const innH = (((lY1 - lY0) + (rY1 - rY0)) / 2) * 1000;
    assert.ok(Math.abs(innH - PELVIS_BONE.innominateH) < 3, `innominate H ${innH} vs ${PELVIS_BONE.innominateH}`);
    // After Y/Z seating the ilium should reach behind the mid-coronal plane (into the buttocks), not sit only in front of z=0.
    assert.ok(lZ0 < -0.03 && rZ0 < -0.03, `pelvis too anterior: z ${lZ0}, ${rZ0}`);

    let rMinX = Infinity, rMaxX = -Infinity;
    for (const bone of parsed.catalog) {
      if (!/rib|sternum|manubrium/.test(bone.english)) continue;
      for (let i = 0; i < bone.verts; i++) {
        const x = parsed.positions[(bone.v0 + i) * 3];
        rMinX = Math.min(rMinX, x); rMaxX = Math.max(rMaxX, x);
      }
    }
    const ribX = (rMaxX - rMinX) * 1000;
    assert.ok(Math.abs(ribX - BREADTH.chestMm) < 5, `rib breadth ${ribX} vs chest breadth ${BREADTH.chestMm}`);
  });

  it("stays inside the female skin at the pelvis and ribcage", () => {
    // Hip bones must not exceed the ANSUR soft-tissue hip breadth, and should
    // sit inside the skin's hip x-extent. Ribs should sit inside the chest.
    const left = boneVerts(parsed, "left hip bone");
    let lMax = 0;
    for (let i = 0; i < left.length / 3; i++) lMax = Math.max(lMax, left[i * 3]);
    assert.ok(lMax * 1000 < BREADTH.hipMm / 2 + 5, `iliac ${lMax * 1000} past hip breadth ${BREADTH.hipMm}`);
    const skinX = [];
    for (let i = 0; i < skin.positions.length / 3; i++) {
      const y = skin.positions[i * 3 + 1];
      if (y > 0.75 && y < 0.95) skinX.push(Math.abs(skin.positions[i * 3]));
    }
    const skinHip = Math.max(...skinX);
    assert.ok(lMax < skinHip + 0.01, `iliac ${lMax} outside skin hip ${skinHip}`);
    let ribMax = 0;
    for (const bone of parsed.catalog) {
      if (!/rib|sternum|manubrium/.test(bone.english)) continue;
      for (let i = 0; i < bone.verts; i++) ribMax = Math.max(ribMax, Math.abs(parsed.positions[(bone.v0 + i) * 3]));
    }
    const skinChest = [];
    for (let i = 0; i < skin.positions.length / 3; i++) {
      const y = skin.positions[i * 3 + 1];
      const x = Math.abs(skin.positions[i * 3]);
      if (y > 1.15 && y < 1.30 && x < 0.2) skinChest.push(x);
    }
    const chestWall = Math.max(...skinChest);
    assert.ok(ribMax < chestWall + 0.02, `ribs ${ribMax} outside skin chest ${chestWall}`);
  });
});
