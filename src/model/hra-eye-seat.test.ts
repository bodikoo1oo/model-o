import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ANSUR_IPD_MM } from "./body.ts";
import { parseBodyPartsSkeleton, type SkeletonMeta } from "./bp3d-bones.ts";
import { decodeBodyPartsMuscles, type MusclesMeta } from "./bp3d-muscles.ts";
import { parseHraOrgans, type OrgansMeta } from "./hra-organs.ts";
import { parseMakeHumanSkin } from "./mh-skin.ts";
import {
  aabbOf,
  applyEyeTranslation,
  computeEyeSeats,
  extraocularConeVerts,
  orbitCavityVerts,
  palpebralOpeningXY,
  pointInAabb,
  seatedEyeCentroid,
} from "./hra-eye-seat.ts";

const here = dirname(fileURLToPath(import.meta.url));

function load(binRel: string, metaRel?: string) {
  const buf = readFileSync(join(here, binRel));
  const meta = metaRel ? JSON.parse(readFileSync(join(here, metaRel), "utf8")) : null;
  return { buf: buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), meta };
}

describe("HRA eye seating in BodyParts3D orbits", () => {
  const o = load("../../public/organs/organs.bin", "../../public/organs/organs.meta.json");
  const organs = parseHraOrgans(o.buf, o.meta as OrgansMeta);
  const b = load("../../public/bones/skeleton.bin", "../../public/bones/skeleton.meta.json");
  const bones = parseBodyPartsSkeleton(b.buf, b.meta as SkeletonMeta);
  const sRaw = readFileSync(join(here, "../../public/skin/female-ansur.bin"));
  const skin = parseMakeHumanSkin(sRaw.buffer.slice(sRaw.byteOffset, sRaw.byteOffset + sRaw.byteLength));

  it("cites the ANSUR II female interpupillary breadth and does not invent an IPD", () => {
    assert.equal(ANSUR_IPD_MM, 61.71);
  });

  it("rigidly seats each eyeball centroid inside its orbit and extraocular cone, L/R correct", async () => {
    const m = load("../../public/muscles/muscles.bin", "../../public/muscles/muscles.meta.json");
    const muscles = await decodeBodyPartsMuscles(m.buf, m.meta as MusclesMeta);
    const { seats, ipdMm } = computeEyeSeats(organs, bones, { skin, muscles });
    assert.equal(seats.length, 2);
    const left = seats.find((s) => s.id === "eye_l");
    const right = seats.find((s) => s.id === "eye_r");
    assert.ok(left && right);
    assert.ok(left.targetCentroid[0] > 0.005, `left eye x ${left.targetCentroid[0]}`);
    assert.ok(right.targetCentroid[0] < -0.005, `right eye x ${right.targetCentroid[0]}`);

    // Packed official vertices stay put; the seat is a uniform translation.
    for (const s of seats) {
      const organ = organs.catalog.find((c) => c.id === s.id)!;
      const packed = organs.positions.slice(organ.v0 * 3, (organ.v0 + organ.verts) * 3);
      const seated = packed.slice();
      const one = { ...organ, v0: 0 };
      applyEyeTranslation(seated, one, s.translation);
      const c = seatedEyeCentroid(organ, s.translation);
      for (let k = 0; k < 3; k++) assert.ok(Math.abs(c[k] - s.targetCentroid[k]) < 1e-9);
      for (let i = 0; i < organ.verts; i++) {
        const dx = seated[i * 3] - packed[i * 3];
        const dy = seated[i * 3 + 1] - packed[i * 3 + 1];
        const dz = seated[i * 3 + 2] - packed[i * 3 + 2];
        assert.ok(Math.abs(dx - s.translation[0]) < 1e-6, `vert ${i} dx ${dx} vs ${s.translation[0]}`);
        assert.ok(Math.abs(dy - s.translation[1]) < 1e-6, `vert ${i} dy ${dy} vs ${s.translation[1]}`);
        assert.ok(Math.abs(dz - s.translation[2]) < 1e-6, `vert ${i} dz ${dz} vs ${s.translation[2]}`);
      }
      const side = s.id === "eye_l" ? "left" : "right";
      const cavity = orbitCavityVerts(bones, side);
      const cone = extraocularConeVerts(muscles, side);
      assert.ok(cavity.length / 3 >= 40, `${s.id} orbit cavity too small`);
      assert.ok(cone.length / 3 >= 40, `${s.id} extraocular cone too small`);
      assert.ok(
        pointInAabb(c, aabbOf(cavity), 0.004),
        `${s.id} centroid ${c.map((v) => v.toFixed(3)).join(", ")} outside the orbit bounding region`,
      );
      assert.ok(
        pointInAabb(c, aabbOf(cone), 0.004),
        `${s.id} centroid ${c.map((v) => v.toFixed(3)).join(", ")} not enclosed by the extraocular cone`,
      );
      const hole = palpebralOpeningXY(muscles, side);
      if (hole) {
        const dxy = Math.hypot(c[0] - hole.x, c[1] - hole.y);
        assert.ok(dxy < 0.012, `${s.id} is ${(dxy * 1000).toFixed(1)} mm from the palpebral opening in XY`);
      }
    }

    // Resulting IPD is the official socket spacing, not a forced ANSUR IPD:
    // the BP3D cones and lid openings are centred near ±18 mm and cannot
    // also enclose a 61.71 mm IPD without leaving the sockets.
    assert.ok(ipdMm > 28 && ipdMm < 50, `seated IPD ${ipdMm.toFixed(1)} mm unexpected`);
    assert.ok(Math.abs(ipdMm - ANSUR_IPD_MM) > 8, "seated IPD should not silently equal the ANSUR value that does not fit these orbits");
    // Packed IPD was ~71 mm and too wide / too anterior.
    const packedIpd = Math.hypot(
      left.packedCentroid[0] - right.packedCentroid[0],
      left.packedCentroid[1] - right.packedCentroid[1],
      left.packedCentroid[2] - right.packedCentroid[2],
    ) * 1000;
    assert.ok(packedIpd > 65, `packed IPD ${packedIpd.toFixed(1)} was expected to be the unseated wide value`);
    assert.ok(left.targetCentroid[2] < left.packedCentroid[2] - 0.01, "left eye should move posteriorly into the orbit");
    assert.ok(right.targetCentroid[2] < right.packedCentroid[2] - 0.01, "right eye should move posteriorly into the orbit");
    assert.ok(Math.abs(left.targetCentroid[0]) < Math.abs(left.packedCentroid[0]), "left eye should move medially into the orbit");
    assert.ok(Math.abs(right.targetCentroid[0]) < Math.abs(right.packedCentroid[0]), "right eye should move medially into the orbit");
    console.log(
      `seated IPD ${ipdMm.toFixed(2)} mm (ANSUR II female mean ${ANSUR_IPD_MM} mm does not fit these official sockets); ` +
        `ΔL ${left.translation.map((v) => (v * 1000).toFixed(1) + "mm").join(", ")}  ` +
        `ΔR ${right.translation.map((v) => (v * 1000).toFixed(1) + "mm").join(", ")}`,
    );
  });

  it("does not leave other HRA head organs on the same neurocranium-follow offset", () => {
    const head = organs.catalog.filter((c) => c.joint === "head").map((c) => c.id).sort();
    assert.deepEqual(head, ["brain", "eye_l", "eye_r"]);
  });
});
