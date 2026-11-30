# Arms & hands display seat: sources

Display-time only. Official BodyParts3D bones/muscles (CC BY 4.0) and the
MakeHuman skin (CC0) are moved rigidly or by smooth fields; no tissue is
added and no mesh is reshaped beyond relaxing build-time clamp spikes.

| Value | Used for | Source |
|---|---|---|
| Radiale–stylion 241.3 mm | forearm axial scale (`ANSUR_RADIALE_STYLION_M`) | ANSUR II women, Gordon et al. 2014 (n = 1986), public parsed table https://mreed.umtri.umich.edu/Anthro/ANSURII/A2parsedWomenTab.txt (mean computed from the table) |
| Palm length 108.7 mm | picks the MH palm region for the hand fit | same table |
| Hand length 181.1 mm | depth of the arm sleeve below the wrist ring | same table |
| Biceps SAT 6.6 mm, triceps SAT 13.6 mm | upper-arm sleeve clearance anterior/side and posterior | Akyer et al. 2014, ultrasound subcutaneous fat thickness |
| Dorsal hand/finger skin 1.7 mm | finger/hand clearance (`FINGER_SKIN_CLEARANCE_M`, `HAND_SKIN_CLEARANCE_M`) | Serup 1984, ultrasound skin thickness |

No cited female forearm subcutaneous-fat value was found, so the forearm
keeps only a 2 mm poke clearance (`FOREARM_POKE_CLEARANCE_M`, a geometry
tolerance, not tissue). Joint centres come from the MH skin's own weight
rings (shoulder/elbow, elbow/wrist), not from a measurement.

Pipeline (src/components/MannequinView.tsx):
1. `relaxHandBoneSpikes` (hand-bone-spikes.ts): undo spikes left by the
   build-time 30 mm per-vertex hand clamp (skeleton.meta regional_fit).
2. `computeArmChainSeat` (arm-chain-seat.ts): lift → humerus onto the MH
   elbow ring → forearm scaled to ANSUR and onto the MH wrist ring → hand
   rotated about the wrist (mirrored twist search); the twist share is
   spread along the forearm soft tissue as pronation.
3. `computeFingerSeat` (finger-seat.ts): per-ray CMC/MCP/PIP/DIP rotations
   into the MH finger skin; the tip may not curl closer to the wrist.
4. Muscles: chain → `applyArmSleeveToMuscles` (per-slice fit of the arm
   pack into the arm skin, continued through the hand) → finger follow →
   the existing `seatMusclesInsideEnvelope`.
