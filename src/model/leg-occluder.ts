/**
 * Muscle-only views: the official femurs are depth occluders
 * (depth-occluders.ts) so the far leg does not show through the
 * greater-trochanter gap. Depth-only writes no colour, so wherever the
 * femur itself was the nearest surface the background showed through
 * as a black void — behind the hip under gluteus maximus and at the
 * back of the knee (femoral condyles) in side views.
 *
 * Here the femur occluder is drawn in a deep muscle tone with a small
 * emissive floor (LEG_INTERIOR_EMISSIVE_HEX) so even its unlit side
 * never renders near-black, so those windows read as depth inside the limb.
 * It is the official femur surface, not new tissue; when the bone layer
 * is on the real bone material is used as before. The femurs and the
 * sacrum are affected: the sacrum fills the sacral cleft between the
 * glutei (the floor and the front linea alba showed through it).
 * Cranium and sternum keep their depth-only occluders.
 */
import * as THREE from "three";
import { FEMUR_OCCLUDER_FMA, PELVIS_OCCLUDER_FMA } from "./depth-occluders.ts";

const FEMUR = new Set<string>([...FEMUR_OCCLUDER_FMA, ...PELVIS_OCCLUDER_FMA]);
/** Deep-muscle tone: the muscle rest colour (0x8c4a42) darkened, so it reads as depth, not as a hole. */
export const LEG_INTERIOR_HEX = 0x6b2b23;
/** Emissive floor: keeps the unlit (posterior/inferior) side of the femur at least ~this tone. */
export const LEG_INTERIOR_EMISSIVE_HEX = 0x3a1712;

export function isLegInteriorOccluderFma(fma: string | undefined | null): boolean {
  return Boolean(fma && FEMUR.has(fma));
}

export function createLegInteriorOccluderMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: LEG_INTERIOR_HEX,
    emissive: LEG_INTERIOR_EMISSIVE_HEX,
    roughness: 0.95,
    metalness: 0,
    side: THREE.DoubleSide,
    // behind the muscle sheets that touch it
    polygonOffset: true,
    polygonOffsetFactor: 3,
    polygonOffsetUnits: 6,
  });
}
