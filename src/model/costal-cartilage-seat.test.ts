/**
 * Costal cartilages (costal-cartilage-seat.ts + public/cartilage/costal.bin):
 * the official BodyParts3D cartilages 1–7 meet their rib and the sternum on
 * the raw skeleton and keep meeting them on the seated one (gap ≤ 1 mm),
 * without being pushed into the bone or torn.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { parseMakeHumanSkin } from "./mh-skin.ts";
import { parseBodyPartsSkeleton, type SkeletonData, type SkeletonMeta } from "./bp3d-bones.ts";
import { seatLegSkeleton } from "./leg-seat-pipeline.ts";
import { applySpineSeatToSkeleton, computeSpineSeat } from "./spine-seat.ts";
import { parseHraOrgans, type OrgansData, type OrgansMeta } from "./hra-organs.ts";
import { makeMeshSdf } from "./mesh-sdf.ts";
import { concatOrgans, costalHiddenInMuscleView, isCostalCartilageId, seatCostalCartilage, STERNAL_PARTS, type CostalEntry } from "./costal-cartilage-seat.ts";

const here = dirname(fileURLToPath(import.meta.url));
const pub = join(here, "../../public");
const ab = (b: Buffer) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
const json = <T>(rel: string) => JSON.parse(readFileSync(join(pub, rel), "utf8")) as T;
const mm = (m: number) => (m * 1000).toFixed(2);

function normals(pos: Float32Array, idx: ArrayLike<number>): Float32Array {
  const n = new Float32Array(pos.length); let vol = 0;
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t]! * 3, b = idx[t + 1]! * 3, c = idx[t + 2]! * 3;
    const ux = pos[b]! - pos[a]!, uy = pos[b + 1]! - pos[a + 1]!, uz = pos[b + 2]! - pos[a + 2]!, vx = pos[c]! - pos[a]!, vy = pos[c + 1]! - pos[a + 1]!, vz = pos[c + 2]! - pos[a + 2]!;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const k of [a, b, c]) { n[k] += nx; n[k + 1] += ny; n[k + 2] += nz; }
    vol += pos[a]! * (pos[b + 1]! * pos[c + 2]! - pos[b + 2]! * pos[c + 1]!) - pos[a + 1]! * (pos[b]! * pos[c + 2]! - pos[b + 2]! * pos[c]!) + pos[a + 2]! * (pos[b]! * pos[c + 1]! - pos[b + 1]! * pos[c]!);
  }
  if (vol < 0) for (let i = 0; i < n.length; i++) n[i] = -n[i]!;
  return n;
}
const boneSdf = (s: SkeletonData, name: string) => {
  const e = s.catalog.find((b) => b.english === name)!;
  const pos = s.positions.slice(e.v0 * 3, (e.v0 + e.verts) * 3), idx = s.indices.subarray(e.i0, e.i0 + e.indices);
  return makeMeshSdf(pos, idx, normals(pos, idx), 0.004);
};
const verts = (o: OrgansData, e: { v0: number; verts: number }) => o.positions.subarray(e.v0 * 3, (e.v0 + e.verts) * 3);

let raw: SkeletonData, bones: SkeletonData, costal: OrgansData, seated: OrgansData;
before(() => {
  const skin = parseMakeHumanSkin(readFileSync(join(pub, "skin/female-ansur.bin")).buffer);
  raw = parseBodyPartsSkeleton(ab(readFileSync(join(pub, "bones/skeleton.bin"))), json<SkeletonMeta>("bones/skeleton.meta.json"));
  const leg = seatLegSkeleton(skin, raw, json("bones/fibula-seat.json"), json("muscles/leg-reseat.json"), json("muscles/calf-chain-seat.json"), json("bones/hip-joint-seat.json"));
  bones = applySpineSeatToSkeleton(leg.skeleton, computeSpineSeat(skin, leg.skeleton));
  costal = parseHraOrgans(ab(readFileSync(join(pub, "cartilage/costal.bin"))), json<OrgansMeta>("cartilage/costal.meta.json"));
  seated = seatCostalCartilage(costal, raw, bones);
});

describe("costal cartilages 1–7 on the seated ribs and sternum", () => {
  it("14 official meshes (BodyParts3D FMA 7603…7849), each naming its rib", () => {
    assert.equal(costal.catalog.length, 14);
    for (const e of costal.catalog as CostalEntry[]) assert.ok(raw.catalog.some((b) => b.english === e.rib), e.rib);
  });

  it("raw frame: each cartilage touches its rib and the sternum (≤ 0.2 mm)", () => {
    const st = STERNAL_PARTS.map((n) => boneSdf(raw, n));
    for (const e of costal.catalog as CostalEntry[]) {
      const P = verts(costal, e), rib = boneSdf(raw, e.rib);
      let dr = Infinity, ds = Infinity;
      for (let i = 0; i < e.verts; i++) {
        dr = Math.min(dr, Math.abs(rib(P[i * 3]!, P[i * 3 + 1]!, P[i * 3 + 2]!, 6).d));
        for (const s of st) ds = Math.min(ds, Math.abs(s(P[i * 3]!, P[i * 3 + 1]!, P[i * 3 + 2]!, 6).d));
      }
      assert.ok(dr <= 0.0002 && ds <= 0.0002, `${e.id}: rib ${mm(dr)} sternum ${mm(ds)} mm`);
    }
  });

  it("seated: every vertex on the rib end stays on it (gap ≤ 1 mm), on the sternal facet ≤ 1.5 mm", () => {
    const stR = STERNAL_PARTS.map((n) => boneSdf(raw, n)), stS = STERNAL_PARTS.map((n) => boneSdf(bones, n));
    for (const e of costal.catalog as CostalEntry[]) {
      const R = verts(costal, e), S = verts(seated, e), ribR = boneSdf(raw, e.rib), ribS = boneSdf(bones, e.rib);
      let worstRib = 0, worstSt = 0, nRib = 0, nSt = 0;
      for (let i = 0; i < e.verts; i++) {
        const r: [number, number, number] = [R[i * 3]!, R[i * 3 + 1]!, R[i * 3 + 2]!], s: [number, number, number] = [S[i * 3]!, S[i * 3 + 1]!, S[i * 3 + 2]!];
        if (Math.abs(ribR(...r, 6).d) <= 0.0005) { nRib++; worstRib = Math.max(worstRib, Math.abs(ribS(...s, 8).d)); }
        // The sternum is three parts (manubrium, body, xiphoid) seated apart by up to 2 mm: a vertex at a junction counts as on the sternum if it is on any part.
        if (stR.some((f) => Math.abs(f(...r, 6).d) <= 0.0005)) { nSt++; worstSt = Math.max(worstSt, Math.min(...stS.map((f) => Math.abs(f(...s, 8).d)))); }
      }
      assert.ok(nRib > 10 && nSt > 5, `${e.id}: contacts rib ${nRib} sternum ${nSt}`);

      assert.ok(worstRib <= 0.001, `${e.id}: rib contact gap ${mm(worstRib)} mm`);
      // Sternal facets at the manubrium/body and body/xiphoid junctions touch two parts that the
      // seats leave 2 mm apart (manubrium −7.9 mm, body −5.9 mm in z), so ≤ 1.5 mm there.
      assert.ok(worstSt <= 0.0015, `${e.id}: sternal contact gap ${mm(worstSt)} mm`);
    }
  });

  it("seated: stretched no more than its rib end or the rib–sternum span, ≤ 0.5 % folded", () => {
    // The rib field moves the anterior rib ends further back than the sternum
    // (rib 1: −34 mm vs manubrium −8 mm), so a cartilage that joins both must
    // lengthen. Its edges may stretch up to 1.3× (p99) / 2× (max) of that span
    // ratio or of its rib end's own stretch, whichever is larger, and at most 0.5 % of triangles may fold over (normal turned > 90°): those
    // are official sliver triangles at the sternal facet where the rib field
    // pulls the rib end back past the sternum (rib 1: 26 mm), a rib-field issue.
    const stR = STERNAL_PARTS.map((n) => boneSdf(raw, n)), report: string[] = [], bad: string[] = [];
    for (const e of costal.catalog as CostalEntry[]) {
      const R = verts(costal, e), S = verts(seated, e), I = costal.indices.subarray(e.i0, e.i0 + e.indices), ribR = boneSdf(raw, e.rib);
      const cR = [[0, 0, 0, 0], [0, 0, 0, 0]], cS = [[0, 0, 0], [0, 0, 0]];
      for (let i = 0; i < e.verts; i++) {
        const r: [number, number, number] = [R[i * 3]!, R[i * 3 + 1]!, R[i * 3 + 2]!];
        const g = Math.abs(ribR(...r, 6).d) <= 0.0005 ? 0 : stR.some((f) => Math.abs(f(...r, 6).d) <= 0.0005) ? 1 : -1;
        if (g < 0) continue;
        for (let c = 0; c < 3; c++) { cR[g]![c] += r[c]!; cS[g]![c] += S[i * 3 + c]!; }
        cR[g]![3]++;
      }
      const span = (c: number[][], n0: number, n1: number) => Math.hypot(...[0, 1, 2].map((k) => c[0]![k]! / n0 - c[1]![k]! / n1));
      const k = span(cS, cR[0]![3]!, cR[1]![3]!) / span(cR, cR[0]![3]!, cR[1]![3]!);
      const r: number[] = [];
      for (let t = 0; t < I.length; t += 3) for (let q = 0; q < 3; q++) {
        const a = I[t + q]! * 3, b = I[t + ((q + 1) % 3)]! * 3;
        const lr = Math.hypot(R[a]! - R[b]!, R[a + 1]! - R[b + 1]!, R[a + 2]! - R[b + 2]!), ls = Math.hypot(S[a]! - S[b]!, S[a + 1]! - S[b + 1]!, S[a + 2]! - S[b + 2]!);
        if (lr > 0.0005) r.push(ls / lr); // official edges under 0.5 mm are left out (ratio noise)
      }
      r.sort((x, y) => x - y);
      const p99 = r[Math.floor(r.length * 0.99)]!, max = r[r.length - 1]!;
      // The rib end the cartilage continues is itself stretched by the rib field
      // (its edges within 15 mm of the cartilage, ≥ 0.5 mm): up to 1.6–1.9× on ribs 2–5 and 7.
      const be = bones.catalog.find((b) => b.english === e.rib)!, rb: number[] = [];
      const nearC = (v: number) => { for (let j = 0; j < e.verts; j += 3) if (Math.hypot(raw.positions[v * 3]! - R[j * 3]!, raw.positions[v * 3 + 1]! - R[j * 3 + 1]!, raw.positions[v * 3 + 2]! - R[j * 3 + 2]!) < 0.015) return true; return false; };
      for (let t = be.i0; t < be.i0 + be.indices; t += 3) for (let q = 0; q < 3; q++) {
        const a = be.v0 + raw.indices[t + q]!, b = be.v0 + raw.indices[t + ((q + 1) % 3)]!;
        if (!nearC(a)) continue;
        const L = (P: Float32Array) => Math.hypot(P[a * 3]! - P[b * 3]!, P[a * 3 + 1]! - P[b * 3 + 1]!, P[a * 3 + 2]! - P[b * 3 + 2]!);
        if (L(raw.positions) > 0.0005) rb.push(L(bones.positions) / L(raw.positions));
      }
      const ribMax = Math.max(1, ...rb), lim = Math.max(1, k, ribMax);
      // Folded: a triangle whose normal turned more than 90°.
      let folded = 0;
      for (let t = 0; t < I.length; t += 3) {
        const n = (P: Float32Array) => { const a = I[t]! * 3, b = I[t + 1]! * 3, c = I[t + 2]! * 3; const u = [P[b]! - P[a]!, P[b + 1]! - P[a + 1]!, P[b + 2]! - P[a + 2]!], v = [P[c]! - P[a]!, P[c + 1]! - P[a + 1]!, P[c + 2]! - P[a + 2]!]; return [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!]; };
        const nr = n(R), ns = n(S);
        if (nr[0]! * ns[0]! + nr[1]! * ns[1]! + nr[2]! * ns[2]! < 0) folded++;
      }
      const ok = p99 <= 1.3 * lim && max <= 2 * lim && folded <= Math.ceil(I.length / 3 / 200);
      report.push(`${ok ? "ok" : "BAD"} ${e.id}: span ×${k.toFixed(2)}, rib end ×${ribMax.toFixed(2)}, edges p99 ${p99.toFixed(2)} max ${max.toFixed(2)}, folded ${folded}/${I.length / 3}`);
      if (!ok) bad.push(e.id);
    }
    if (process.env.CC_REPORT) console.log(report.join("\n"));
    assert.deepEqual(bad, [], report.join("\n"));
  });

  it("concatOrgans keeps mesh-local indices and offsets", () => {
    const both = concatOrgans(seated, seated);
    assert.equal(both.catalog.length, 28);
    const e = both.catalog[14]!;
    assert.equal(both.positions[e.v0 * 3], seated.positions[0]);
    assert.equal(both.indices[e.i0], seated.indices[0]);
  });

  it("muscle-only view hides them (under pectoralis / intercostals); any view with bones, skin or fat keeps them", () => {
    for (const e of costal.catalog) assert.ok(isCostalCartilageId(e.id), e.id);
    for (const id of ["thyroid_cartilage", "cricoid_cartilage", "epiglottis"]) assert.equal(isCostalCartilageId(id), false, id);
    assert.equal(costalHiddenInMuscleView({ musclesOn: true, bonesOn: false, skinOn: false, fatOn: false }), true);
    for (const o of [{ musclesOn: true, bonesOn: true, skinOn: false, fatOn: false }, { musclesOn: false, bonesOn: true, skinOn: false, fatOn: false }, { musclesOn: true, bonesOn: false, skinOn: true, fatOn: false }, { musclesOn: true, bonesOn: false, skinOn: false, fatOn: true }, { musclesOn: false, bonesOn: false, skinOn: false, fatOn: false }])
      assert.equal(costalHiddenInMuscleView(o), false, JSON.stringify(o));
  });
});
