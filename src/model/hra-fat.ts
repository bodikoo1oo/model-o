/**
 * Official HuBMAP HRA female subcutaneous abdominal fat, mammary glands,
 * interlobar breast fat and breast suspensory ligaments (Visible Human
 * Female, CC BY 4.0), stature- and trunk-fitted to the MANN-K figure and
 * parented to the 19-bone graph. Packed from the same v1.10 united GLB
 * as the viscera (LICENSES/HUBMAP-HRA.md). The GLB has no whole-body
 * subcutaneous fat mesh — only abdominal adipose plus the breast tissues.
 */
import * as THREE from "three";
import {
  attachHraOrgans,
  parseHraOrgans,
  type OrgansData,
  type OrgansMeta,
  type RealOrganHandle,
} from "./hra-organs.ts";
import type { SkinJoints } from "./body-skin.ts";

export const HRA_FAT_URL = "/fat/fat.bin";
export const HRA_FAT_META_URL = "/fat/fat.meta.json";

export const FAT_COLORS: Record<string, number> = {
  subcutaneous_abdominal_fat: 0xe6c07a,
  mammary_l: 0xe59aa6,
  mammary_r: 0xe59aa6,
  breast_fat_l: 0xefc99a,
  breast_fat_r: 0xefc99a,
  suspensory_ligament_breast_l: 0xead9c8,
  suspensory_ligament_breast_r: 0xead9c8,
};

let cached: Promise<OrgansData> | null = null;

export function loadHraFat(binUrl = HRA_FAT_URL, metaUrl = HRA_FAT_META_URL): Promise<OrgansData> {
  if (!cached) {
    cached = Promise.all([fetch(binUrl), fetch(metaUrl)]).then(async ([binRes, metaRes]) => {
      if (!binRes.ok) throw new Error(`fat fetch ${binRes.status}`);
      if (!metaRes.ok) throw new Error(`fat meta fetch ${metaRes.status}`);
      const meta = (await metaRes.json()) as OrgansMeta;
      return parseHraOrgans(await binRes.arrayBuffer(), meta);
    });
  }
  return cached;
}

export function attachHraFat(
  joints: SkinJoints,
  data: OrgansData,
  highlight: THREE.Material,
): RealOrganHandle {
  return attachHraOrgans(joints, data, highlight, { layer: "fat", colors: FAT_COLORS, groupName: "hra-fat" });
}

export { parseHraOrgans };
