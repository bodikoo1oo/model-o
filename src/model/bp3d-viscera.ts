/**
 * BodyParts3D stomach and esophagus (CC BY 4.0), stature- and bone-field
 * seated into the MANN-K cavities and attached into the same organs layer
 * as the HuBMAP HRA set. See LICENSES/BODYPARTS3D.md.
 *
 * A thyroid gland mesh is not present in BodyParts3D 4.0/3.0 or in HRA
 * v1.10 and is not invented here.
 */
import { parseHraOrgans, type OrgansData, type OrgansMeta } from "./hra-organs.ts";

export const BP3D_VISCERA_URL = "/organs/viscera.bin";
export const BP3D_VISCERA_META_URL = "/organs/viscera.meta.json";

export type VisceraMeta = OrgansMeta & {
  missing_in_source?: string[];
  missing_in_source_note?: string;
  bp3d_trachea_reference?: {
    fj: string;
    fma: string;
    packed: boolean;
    bands: Array<{
      y: number;
      trachea_z_mean: number;
      trachea_z_min: number;
      eso_z_mean: number;
      eso_z_max: number;
      eso_posterior_mm: number;
    }>;
    esophagus_posterior_at_every_band?: boolean;
  };
};

let cached: Promise<OrgansData> | null = null;

export function parseBp3dViscera(buffer: ArrayBuffer, meta: OrgansMeta): OrgansData {
  return parseHraOrgans(buffer, meta);
}

export function loadBp3dViscera(
  binUrl = BP3D_VISCERA_URL,
  metaUrl = BP3D_VISCERA_META_URL,
): Promise<OrgansData> {
  if (!cached) {
    cached = Promise.all([fetch(binUrl), fetch(metaUrl)]).then(async ([binRes, metaRes]) => {
      if (!binRes.ok) throw new Error(`viscera fetch ${binRes.status}`);
      if (!metaRes.ok) throw new Error(`viscera meta fetch ${metaRes.status}`);
      const meta = (await metaRes.json()) as OrgansMeta;
      return parseBp3dViscera(await binRes.arrayBuffer(), meta);
    });
  }
  return cached;
}
