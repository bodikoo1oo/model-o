/**
 * Official BodyParts3D 4.0 iliotibial tracts (left FMA58777 / FJ1423M,
 * right FMA58776 / FJ1423; CC BY 4.0, scripts/build-bp3d-iliotibial.py),
 * packed with the same bone-field rigid seat as the muscles.
 *
 * Gluteus maximus (upper fibres) and tensor fasciae latae insert into
 * the tract, which passes over the greater trochanter to the lateral
 * tibial condyle (Gray's Anatomy 42e). It is merged into the muscle data
 * as two hip-parented sheets, so the leg pipeline poses and seats it
 * under the skin like the thigh muscles, and the muscle view no longer
 * shows the bare greater trochanter between gluteus maximus and vastus
 * lateralis.
 */
import type { MusclesData, MuscleCatalogEntry } from "./bp3d-muscles.ts";
import { parseHraOrgans, type OrgansData, type OrgansMeta } from "./hra-organs.ts";

export const BP3D_ITB_URL = "/muscles/iliotibial.bin";
export const BP3D_ITB_META_URL = "/muscles/iliotibial.meta.json";

type ItbCatalogEntry = MuscleCatalogEntry;

let cached: Promise<OrgansData> | null = null;

export function parseBp3dIliotibial(buffer: ArrayBuffer, meta: OrgansMeta): OrgansData {
  return parseHraOrgans(buffer, meta);
}

export function loadBp3dIliotibial(binUrl = BP3D_ITB_URL, metaUrl = BP3D_ITB_META_URL): Promise<OrgansData> {
  if (!cached) {
    cached = Promise.all([fetch(binUrl), fetch(metaUrl)]).then(async ([b, m]) => {
      if (!b.ok) throw new Error(`iliotibial fetch ${b.status}`);
      if (!m.ok) throw new Error(`iliotibial meta fetch ${m.status}`);
      return parseBp3dIliotibial(await b.arrayBuffer(), (await m.json()) as OrgansMeta);
    });
  }
  return cached;
}

/** Appends the tracts to the packed muscle set (catalog entries after the last muscle). */
export function mergeIliotibialTracts(muscles: MusclesData, itb: OrgansData): MusclesData {
  if (muscles.catalog.some((e) => e.stem === "iliotibial_tract")) return muscles;
  const nv = muscles.positions.length / 3;
  const ni = muscles.indices.length;
  const positions = new Float32Array(muscles.positions.length + itb.positions.length);
  positions.set(muscles.positions);
  positions.set(itb.positions, muscles.positions.length);
  const indices = new Uint16Array(ni + itb.indices.length);
  indices.set(muscles.indices);
  indices.set(itb.indices, ni);
  const extra: MuscleCatalogEntry[] = [];
  for (const raw of itb.catalog as unknown as ItbCatalogEntry[]) {
    extra.push({ ...raw, v0: nv + raw.v0, i0: ni + raw.i0 });
  }
  return { ...muscles, positions, indices, catalog: [...muscles.catalog, ...extra] };
}
