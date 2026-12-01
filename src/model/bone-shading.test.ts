/**
 * Bone shading normals (bp3d-bones.ts): the decimated official meshes have
 * collapsed thin cortices, where smooth vertex normals cancel and the ribs
 * render black flakes. With creased normals every face corner must face the
 * same side as its triangle (no inward / near-zero normal).
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import * as THREE from "three";
import { toCreasedNormals } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { BONE_CREASE_RAD, parseBodyPartsSkeleton, type SkeletonMeta } from "./bp3d-bones.ts";

const here = dirname(fileURLToPath(import.meta.url));
const pub = join(here, "../../public");
const b = readFileSync(join(pub, "bones/skeleton.bin"));
const sk = parseBodyPartsSkeleton(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, JSON.parse(readFileSync(join(pub, "bones/skeleton.meta.json"), "utf8")) as SkeletonMeta);

function geometryOf(name: string): THREE.BufferGeometry {
  const e = sk.catalog.find((c) => c.english === name)!;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(sk.positions.slice(e.v0 * 3, (e.v0 + e.verts) * 3), 3));
  geo.setIndex(new THREE.BufferAttribute(sk.indices.slice(e.i0, e.i0 + e.indices), 1));
  return geo;
}

/** Share of triangle corners whose shading normal points against (or nearly across) the triangle. */
function badCorners(geo: THREE.BufferGeometry): number {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const p = g.attributes.position!, nrm = g.attributes.normal!;
  let bad = 0;
  const a = new THREE.Vector3(), b2 = new THREE.Vector3(), c = new THREE.Vector3(), f = new THREE.Vector3(), n = new THREE.Vector3();
  for (let t = 0; t < p.count; t += 3) {
    a.fromBufferAttribute(p, t); b2.fromBufferAttribute(p, t + 1); c.fromBufferAttribute(p, t + 2);
    f.subVectors(b2, a).cross(c.clone().sub(a));
    if (f.lengthSq() < 1e-18) continue;
    f.normalize();
    for (let k = 0; k < 3; k++) { n.fromBufferAttribute(nrm, t + k); if (!(n.dot(f) > 0.25)) bad++; }
  }
  return bad / p.count;
}

describe("bone shading normals", () => {
  for (const name of ["right seventh rib", "left fifth rib", "right first rib", "right scapula", "left clavicle", "body of sternum"]) {
    it(`${name}: no corner shaded against its face`, () => {
      const smooth = geometryOf(name);
      smooth.computeVertexNormals();
      const creased = toCreasedNormals(geometryOf(name), BONE_CREASE_RAD);
      const before = badCorners(smooth), after = badCorners(creased);
      if (name.includes("rib") || name.includes("scapula")) assert.ok(before > 0.001, `${name}: smooth normals already clean (${before})`);
      assert.equal(after, 0, `${name}: ${(after * 100).toFixed(2)} % bad corners (smooth normals: ${(before * 100).toFixed(2)} %)`);
    });
  }
});
