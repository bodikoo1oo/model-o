/** Dump the packed laryngeal cartilages and laryngeal / infrahyoid muscles
 *  for scripts/build-larynx-intrinsic.py. */
import { readFileSync, writeFileSync } from "node:fs";
const PUB = new URL("../public", import.meta.url).pathname;
globalThis.fetch = (async (u: string | URL) => { const b = readFileSync(PUB + String(u).split("?")[0]); return { ok: true, status: 200, arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), json: async () => JSON.parse(b.toString("utf8")) }; }) as any;
const { loadBp3dCartilage } = await import("../src/model/bp3d-cartilage.ts");
const { loadBodyPartsMuscles } = await import("../src/model/bp3d-muscles.ts");
const C = await loadBp3dCartilage(); const M = await loadBodyPartsMuscles();
const g = (P: Float32Array, o: any) => Array.from(P.subarray(o.v0 * 3, (o.v0 + o.verts) * 3));
const out: any = { cart: {}, mus: {} };
for (const o of C.catalog) out.cart[o.id] = g(C.positions, o);
for (const o of M.catalog) if (/^(thyro_arytenoid|vocalis|lateral_crico|posterior_crico|oblique_aryt|transverse_aryt|aryepi|oblique_part_of_crico|straight_part_of_crico|sternohyoid|sternothyroid|thyrohyoid)/.test(o.id)) out.mus[o.id] = g(M.positions, o);
writeFileSync(process.argv[2] ?? "/tmp/larynx-packed.json", JSON.stringify(out));
