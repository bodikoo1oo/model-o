# Arms & hands display seat: sources

Display-time only. Official BodyParts3D bones/muscles (CC BY 4.0) and the
MakeHuman skin (CC0) are moved rigidly or by smooth fields; no tissue is
added. Hand bones and hand intrinsics are the official BodyParts3D 4.0
OBJ meshes (isa_BP3D_4.0_obj_99, CC BY 4.0, © DBCLS), placed by one
rigid transform and one uniform scale per hand, then moved rigidly.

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
1. `withOfficialHandBones` / `withOfficialHandIntrinsics`
   (official-hand-bones.ts, built by scripts/build-bp3d-hand-bones.py):
   the packed hand bones (axially squashed ×0.85 and per-vertex clamped
   at build time, which tore the carpus and flattened the digits) are
   replaced by the official OBJ meshes: stature scale, one trimmed ICP of
   the official carpals onto the packed carpals, and one uniform scale
   per hand (L 0.937, R 0.939) so the carpus→middle-fingertip reach equals
   the packed hand, which was fitted to the MH skin hand (skin tip minus
   Serup 1.7 mm). Exact duplicate OBJ vertices are welded and three
   stray single triangles (<1.4 mm off the surface) dropped. The hand
   intrinsics, each packed with its own Kabsch 19–41° off the bones, are
   sent to the same placement (exact rigid recovery, residual 0 mm).
2. `computeArmChainSeat` (arm-chain-seat.ts): lift → humerus onto the MH
   elbow ring → forearm scaled to ANSUR and onto the MH wrist ring → hand
   rotated RIGIDLY about the wrist (no forearm axial scale; mirrored twist
   search, about 90° = mid-prone, as the MH hand hangs side-on); the twist
   is spread along the forearm soft tissue as pronation. Muscles and
   organs get the chain only through a girdle taper: full below the
   acromion band, fading to zero 15 mm above the humeral head over
   0.2 m (monotone in y), so trapezius, levator, neck and pectoral
   attachments and the deltoid's clavicle/acromion origin do not move.
   Trunk and neck muscles are never moved by the arm seat.
3. `computeFingerSeat` (finger-seat.ts): per-ray CMC/MCP/PIP/DIP rotations
   into the MH finger skin; the tip may not curl closer to the wrist.
4. Muscles: chain → `applyArmSleeveToMuscles` (per-slice fit of the arm
   pack into the arm skin, continued through the hand; it starts 0.11 m
   above the elbow ring, below the shoulder cap) → finger follow → the
   existing `seatMusclesInsideEnvelope`.

Muscle view, black hands: the main cause was NaN tangents. The shared
muscle material is anisotropic; computeTangents leaves NaN where the
planar fiber UVs collapse (thin hand tendons), and the hand intrinsics
had no UVs/tangents at all, so those pixels shaded pure black.
`sanitizeFiberTangents` (bp3d-muscles.ts) replaces non-finite tangents
by the fiber axis projected on the tangent plane, and the intrinsics now
get `setFiberAttributes` like every other muscle. Pure-black pixels in
the hand close-up: 28,902 (trunk base) → 456. In addition the femur
depth-only occluder (depth-occluders.ts) is off in muscle views.
