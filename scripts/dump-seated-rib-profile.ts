/**
 * Dump the lateral profile of the display-seated rib cage (BodyParts3D ribs
 * 1-12, leg / arm / finger / spine seats as dump-seated-scapula.ts) for
 * build-mh-skin.py's trunk tape correction: per 5 mm height band, the most
 * lateral rib point on each side. Usage:
 *   node --experimental-strip-types scripts/dump-seated-rib-profile.ts > scripts/rib-profile-seated.json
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
const fat = await loadHraFat();
const skin = softenPelvicNormals(fairHipStep(wrapSkinOverOfficialBreast(await loadMakeHumanSkin(), fat).skin).skin);
const side = await loadLegSidecars();
const legSeated = seatLegSkeleton(skin, await loadBodyPartsSkeleton(), side.fibula, side.reseat, side.chain, side.hip);
const withHands = withOfficialHandBones(legSeated.skeleton, await loadOfficialHandBones());
const arm = computeArmChainSeat(skin, withHands);
const chained = applyArmChainSeatToSkeleton(withHands, arm);
const fingered = applyFingerSeatToSkeleton(chained, computeFingerSeat(skin, chained, arm));
const bones = applySpineSeatToSkeleton(fingered, computeSpineSeat(skin, fingered));
globalThis.fetch = realFetch;
const Y0 = 0.95, Y1 = 1.35, DY = 0.005;
const nb = Math.round((Y1 - Y0) / DY) + 1;
const left = new Array(nb).fill(0), right = new Array(nb).fill(0);
for (const b of bones.catalog as { english: string; v0: number; verts: number }[]) {
  if (!/^(left|right) (first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh|twelfth) rib$/.test(b.english)) continue;
  for (let i = 0; i < b.verts; i++) {
    const x = bones.positions[(b.v0 + i) * 3]!, y = bones.positions[(b.v0 + i) * 3 + 1]!;
    const k = Math.round((y - Y0) / DY);
    if (k < 0 || k >= nb) continue;
    if (x > 0) left[k] = Math.max(left[k], x);
    else right[k] = Math.max(right[k], -x);
  }
}
const r = (v: number) => Math.round(v * 1e5) / 1e5;
process.stdout.write(JSON.stringify({
  units: "m",
  source: "BodyParts3D ribs 1-12, display-seated (leg, arm, finger and spine seats); most lateral rib point per 5 mm band, 0 = no rib",
  y0: Y0, dy: DY, left: left.map(r), right: right.map(r),
}) + "\n");
