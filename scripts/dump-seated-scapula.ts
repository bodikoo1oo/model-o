/**
 * Dump the display-seated scapula points near the skin (BodyParts3D,
 * CC BY-SA 2.1 JP) for build-mh-skin.py's cover over the acromion and the
 * spine of the scapula. Usage:
 *   node --experimental-strip-types scripts/dump-seated-scapula.ts > scripts/scapula-seated.json
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const R = join(HERE, "../src/model/") + "/";
const PUB = join(HERE, "../public");
const realFetch = globalThis.fetch;
globalThis.fetch = (async (u: string | URL) => { const b = readFileSync(PUB + String(u).split("?")[0]); return { ok: true, status: 200, arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), json: async () => JSON.parse(b.toString("utf8")), text: async () => b.toString("utf8") }; }) as any;
const { loadMakeHumanSkin } = await import(R + "mh-skin.ts");
const { loadHraFat } = await import(R + "hra-fat.ts");
const { wrapSkinOverOfficialBreast } = await import(R + "breast-envelope.ts");
const { fairHipStep } = await import(R + "hip-fairing.ts");
const { softenPelvicNormals } = await import(R + "skin-shading.ts");
const { loadBodyPartsSkeleton } = await import(R + "bp3d-bones.ts");
const { loadOfficialHandBones, withOfficialHandBones } = await import(R + "official-hand-bones.ts");
const { seatLegSkeleton, loadLegSidecars } = await import(R + "leg-seat-pipeline.ts");
const { computeArmChainSeat, applyArmChainSeatToSkeleton } = await import(R + "arm-chain-seat.ts");
const { computeFingerSeat, applyFingerSeatToSkeleton } = await import(R + "finger-seat.ts");
const { computeSpineSeat, applySpineSeatToSkeleton } = await import(R + "spine-seat.ts");
const { computeScapulaSeat, applyScapulaSeatToSkeleton } = await import(R + "scapula-seat.ts");
const { makeMeshSdf } = await import(R + "mesh-sdf.ts");
const fat = await loadHraFat();
const skin = softenPelvicNormals(fairHipStep(wrapSkinOverOfficialBreast(await loadMakeHumanSkin(), fat).skin).skin);
const side = await loadLegSidecars();
const legSeated = seatLegSkeleton(skin, await loadBodyPartsSkeleton(), side.fibula, side.reseat, side.chain, side.hip);
const withHands = withOfficialHandBones(legSeated.skeleton, await loadOfficialHandBones());
const arm = computeArmChainSeat(skin, withHands);
const chained = applyArmChainSeatToSkeleton(withHands, arm);
const fingered = applyFingerSeatToSkeleton(chained, computeFingerSeat(skin, chained, arm));
const bonesBefore = applySpineSeatToSkeleton(fingered, computeSpineSeat(skin, fingered));
const seat = computeScapulaSeat(skin, bonesBefore, arm);
const bones = applyScapulaSeatToSkeleton(bonesBefore, seat);
globalThis.fetch = realFetch;
const sdf = makeMeshSdf(skin.positions, skin.indices, skin.normals, 0.01);
const out: Record<string, unknown> = { units: "m", source: "BodyParts3D scapulae, display-seated (leg, arm, finger, spine and scapula seats as shoulder-integration.test.ts); points within 10 mm of the skin" };
for (const s of ["left", "right"] as const) {
  const b = bones.catalog.find((x: { english: string }) => x.english === `${s} scapula`)!;
  const pts: number[][] = [];
  for (let i = 0; i < b.verts; i++) {
    const p = [0, 1, 2].map((k) => bones.positions[(b.v0 + i) * 3 + k]!);
    if (sdf(p[0]!, p[1]!, p[2]!).d > -0.01) pts.push(p.map((v) => Math.round(v * 1e5) / 1e5));
  }
  out[s] = pts;
}
process.stdout.write(JSON.stringify(out) + "\n");
