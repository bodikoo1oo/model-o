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
   is spread along the forearm soft tissue as pronation. Head fit: the
   87 mm lift (MH elbow ring vs BodyParts3D TARO) pushed the humeral head
   6–7 mm through the MH shoulder skin; a small rotation of the humerus
   about the seated elbow (grid ≤ 8°, L 4.5°, R 6.9°) brings the head to
   ≥ 2 mm inside the skin without letting any shaft point move further
   out. Nothing is invented: the elbow ring stays the MH elbow and the
   bone shape is untouched (rigid). The lift itself remains a display
   compromise between the TARO shoulder (scapula/clavicle) and the MH
   arm (ANSUR II women, Gordon 2014: acromial height 1335.1 mm).
   Muscles and organs get the chain through `capWeight`: full at and
   below the raw humeral head top, fading to zero at the MH shoulder skin
   top (monotone in y), so the deltoid cap moves with the head; within
   4–74 mm of the clavicle the move fades out (`clavicleAnchor`), so the
   deltoid's clavicular/acromial origin stays put. Trunk and neck muscles
   are never moved by the arm seat. `applyShoulderCapToMuscles`
   (shoulder-cap.ts) then compresses the shoulder-joint muscles radially
   toward the seated head (monotone, never inside the head radius) so the
   cap stays inside the MH shoulder skin. Pectoralis major and
   latissimus dorsi: the trunk envelope seat slides them 40–70 mm off the
   humerus; after it, `reattachHumeralInsertions` lets their humeral ends
   follow the humerus (full within 10 mm of the seated bone, fading over
   100 mm). Insertion verts to humerus p50: packed 10–14 mm, envelope
   only 41–66 mm, now 5–6 mm.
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
(Superseded on the integration branch: the femur occluder is now the legs'
dark muscle-tone depth occluder, kept on in muscle views.)

## Shoulder girdle on the integrated chain (int-arms)

Data: BodyParts3D/TARO bones and muscles (CC BY 4.0), MakeHuman skin
(CC0). Nothing is grown or invented; bones move rigidly (the clavicle also
gets one uniform scale inside the cited range), muscles are only displaced.

1. `computeScapulaSeat` (scapula-seat.ts), at display time after the spine
   seat, against the ribs of the skeleton actually shown (so a later rib
   move re-seats it): per side one rotation about the glenoid centre plus
   ≤ 4 mm anterior shift, chosen by grid + pattern search so the closest
   scapula–rib distance is 10–15 mm and the blade stays under the back skin.
   Source for the band: Dietrich TJ, Agten CA, Fürnstahl P, Vlachopoulos L,
   Pfirrmann CWA, AJR 209(1), 2017, PMID 28504571,
   doi:10.2214/AJR.16.17232 — control group
   minimum scapula–rib-cage distance 14.0 ± 9.0 mm (observer 1) /
   12.8 ± 7.5 mm (observer 2).
   The clavicle is rotated about its sternal end to meet the acromial facet
   (3 mm AC joint space) and, where the TARO clavicle (124.5 / 125.6 mm) is
   too short, scaled uniformly, capped at the female mean + 1 SD of King,
   Scheepers & Ikram, Surg Radiol Anat 36 (2014): 145.79 ± 7.95 mm, n = 216.
   Result: gap L 21.7 → 10.2 mm, R 17.8 → 10.0 mm; AC 72.6 / 84.0 → 3.0 mm;
   clavicle 140.5 / 137.9 mm.
2. Muscle follow: measured on the chain, the trunk and cuff muscles already
   lie on the re-seated bones (serratus, rhomboids, levator, trapezius,
   subclavius, SCM gain contact), so only the deltoid and the clavicular
   head of pectoralis major follow, with 120 / 160 mm distance tapers.
3. `smoothGirdleEnvelope` (girdle-envelope-smooth.ts): the muscle envelope
   caps per 20 mm column, so its displacement is piecewise constant and
   tore thin sheets (serratus p99.9 edge stretch 11×, pec minor 12×, lat
   9.6×, trapezius 9.3×; 300–900 flipped triangles in pec/lat from the
   humeral re-attach). The envelope + re-attach displacement of the girdle
   muscles is splatted on a 10 mm grid, Gaussian-blurred (σ 20 mm,
   normalised) and read back. Now every girdle muscle ≤ 1.92× (p99.9) from
   the finger-seated state; pec/deltoid ≤ 2.13× vs the raw TARO mesh.
