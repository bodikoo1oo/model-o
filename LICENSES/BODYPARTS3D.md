# BodyParts3D skeleton

The anatomical bone meshes in `public/bones/` come from BodyParts3D /
Anatomography version 4.0 (99% polygon-reduced IS-A set), published by the
Database Center for Life Science (DBCLS).

## License

BodyParts3D is licensed under Creative Commons Attribution 4.0 International
(CC BY 4.0). The project’s official license page was updated on 27 February
2025 and supersedes the earlier CC BY-SA 2.1 JP wording.

Required attribution (from https://dbarchive.biosciencedbc.jp/en/bodyparts3d/lic.html):

> BodyParts3D, © The Database Center for Life Science licensed under CC
> Attribution 4.0 International

Source archive:

- https://dbarchive.biosciencedbc.jp/data/bodyparts3d/LATEST/isa_BP3D_4.0_obj_99.zip
- Parts lists: `isa_parts_list_e.txt`, `isa_element_parts.txt`,
  `isa_inclusion_relation_list.txt` (same LATEST tree).

The original 136 MB archive is not vendored in this repository. A decimated,
rescaled subset of the bone-organ meshes (FMA 5018 and descendants, plus the
sternum parts FMA 7486–7488, which are missing from that IS-A walk in this
release) is stored as a git-friendly Base64 sidecar:

- `public/bones/skeleton.bin.b64` — committed
- `public/bones/skeleton.bin` — decoded on `npm` prepare / predev / prebuild / pretest
- `public/bones/skeleton.meta.json` — catalog, scale, and per-bone names

## Fit to MANN-K

The reference subject in BodyParts3D is an adult male (TARO MRI). We do **not**
invent a TARO stature. Crown-to-toe height is measured on this mesh’s own AABB
(Z-extent 1706.75 mm) and a uniform scale of `1628.43 / 1706.75` is applied so
that height equals the project’s ANSUR II female mean stature
(`ANSUR_STATURE_MM` in `src/model/body.ts`, Gordon et al. 2014,
NATICK/TR-15/007).

Coordinate mapping (BodyParts3D is millimetres, Z-up, +X = person’s left,
−Y = anterior):

    three.x =  x_mm * scale / 1000
    three.y = (z_mm - z_min) * scale / 1000
    three.z = -y_mm * scale / 1000

This matches MANN-K / Three.js (Y-up, +X left, +Z toes). Each bone is then
parented to the matching joint of the 19-bone graph so it follows pose and gait.

## Regional female fit

After the uniform stature scale, a second pass fits regions to published
*female* lengths and breadths (implemented in `scripts/bp3d_regional_fit.py`).
No value in that pass is invented.

- Pelvis (hip bones + sacrum): bi-iliac width to ANSUR II bicristal breadth
  273.31 mm (project catalog, n=1985); iliac AP and innominate height to the
  project’s `PELVIS_BONE` table (Turkish CT, women, n=100). The pelvis is then
  translated in Y and Z so the acetabula share the hip-joint height and the
  mid-coronal plane. It is *not* spread in X to the hip joints: those joints
  are placed at ±bicristal/2 (stance width in `MannequinView`), which is wider
  than the anatomical inter-acetabular distance. Spreading would push the
  iliac crests past the ANSUR hip breadth (353.83 mm) and out of the skin.
- Ribcage: lateral span to ANSUR II chest breadth 269.33 mm (public working
  data, n=1986, same survey as Gordon et al. 2014). Chest *depth* (247.40 mm)
  includes the bust and is not used as a bony AP target.
- Clavicle: axial length 139.12 mm (Ghorpade 2026, women, n=60), sternal end
  at the manubrium, acromial end toward the shoulder joint.
- Long bones: articular ends are mapped onto the MANN-K joints with an
  *axial* scale that keeps shaft girth. Animation length follows the
  stature-scaled de Leva 1996 female segments (the same chain as the rig).
  Catalog osteology (femur 442.19 mm, tibia 377.7 mm, humerus 282.75 mm, …)
  is kept as a reference; those maxima are longer or shorter than the joint
  span and would leave a distal end drifting past the next joint.
- Feet: sole on the floor, heel-to-toe toward ANSUR II foot length 246.28 mm.
- Soft-tissue seating against the already-fitted MakeHuman skin, after the
  regional fit, using published female margins (implemented in
  `fit_inside_skin`). No margin is invented:
  - Anterior thoracic cage (sternum, manubrium, xiphoid, ribs 1–5) and
    clavicles: 12.98 mm, the CT skin-to-anterior-cortex depth at the
    sternal intraosseous site, 1.5 cm below the sternal notch, women
    n=21, BMI 18.5–25 (Lemon, Kelly, Gappy, Meram & Paxton 2021, Wayne
    State SOM Medical Student Research Symposium,
    https://digitalcommons.wayne.edu/som_srs/70). The same depth is
    used on the parasternal ribs and clavicles; lateral chest soft
    tissue is thicker (breast), so the sternal figure is conservative
    there. Chest *breadth* remains the ANSUR II bony target; chest
    *depth* is still not used, because it includes the bust.
  - Face: De Greef, Claes, Vandermeulen, Mollemans, Suetens & Willems
    2006, *Forensic Sci. Int.* 159S: S126–S146, Table 2a, Caucasian
    women 18–29 y, BMI 20–25, n=149, ultrasound. End of nasal 2.6 mm
    (nasal bones); frontal eminence 3.9 mm and glabella 5.1 mm
    (frontal bone, blended by height); suborbital 9.4 mm (maxilla,
    zygomatic); mental eminence 9.6 mm and beneath chin 5.6 mm
    (mandible). Internal cavity bones (lacrimal, vomer, conchae,
    ethmoid) are not pulled toward the outer face skin.
  - Dorsal hand and fingers: 1.7 mm, skin-to-phalanx distance on the
    extensor middle phalanx of the third finger, 22 healthy women
    (Serup 1984, *Acta Derm. Venereol.* 64: 35–40). Hands are first
    scaled about the wrist to the MakeHuman hand length, then clamped.
  - Standing heel: 9.1 mm, heel-pad thickness under 100% bodyweight,
    women n=18 (Nass, Hennig & van Treek 1999). The unloaded mean in
    that study is 15.2 mm; the figure is in a standing rest pose, so
    the loaded value is the target. The calcaneus is scaled in height
    about the superior talus so its tuberosity sits this far above the
    sole, then clamped.

A complete open-license *female* skeleton was considered (HuBMAP / Visible
Human). The publicly described HuBMAP female skeletal set is incomplete for
this rig (no full skull, rib, arm and foot complement in the extract we
reviewed). Mixing a female pelvis from a second source was deferred so this
release stays on one mesh set and one license; the TARO pelvis is instead
scaled to the published female osteology above.

## Limitations

- The hip joints sit slightly lateral of the acetabula, because the rig uses
  bicristal breadth as stance width. A future change of the 19-bone graph
  (and a rebind of the skin) would be needed to use a published
  inter-acetabular distance.
- Pelvic *inlet* ML (133.46 mm) is not applied as a mesh morph: a robust
  landmark for the linea terminalis is not isolated from the pubic
  symphysis on these meshes, and a uniform X-scale cannot hit both inlet
  and bicristal at once on a male pelvis.
- Male pelvic shape (android inlet, subpubic angle) is only scaled, not
  replaced with a female bone.
- No separate coccyx mesh is present in this BodyParts3D IS-A extract.
- The two hyoid files in the archive are kept as two meshes, both labelled
  «під'язикова кістка».
- Decimation is a uniform vertex-cluster grid (3.5 mm after scale), not a
  curvature-aware remesh. Normals are computed at load, not stored.
- The MakeHuman face has almost no nasal projection (midline skin at
  nasion height is only a few millimetres anterior of the nasion). Nasal
  bones, the anterior maxilla and the chin are seated to that skin minus
  the De Greef margins; they are not given a published “real nose” depth
  that this skin does not have.
- The BodyParts3D posterior costal angle sits near z = +0.003 m (unchanged
  by skin seating). The scapulae and the MakeHuman back skin reach
  z ≈ −0.07 m. Thoracic organs are seated behind the new sternum and, if
  deeper than the sternum-to-skin-back window, scaled in Z about their
  anterior face — an engineering fit, not a published compression.
- Long-bone shafts have no cited shaft-to-skin depth. Only true outsides
  are pulled, with a 2 mm numerical margin and frozen articular ends.
- Ukrainian names use standard anatomical terms; a few rare FMA English
  labels are kept in English with a Ukrainian side prefix.

## References

- Mitsuhashi N. et al. (2009). BodyParts3D: 3D structure database for
  anatomical concepts. *Nucleic Acids Research* 37:D782–D785.
- Gordon C.C. et al. (2014). *2012 Anthropometric Survey of U.S. Army
  Personnel: Methods and Summary Statistics.* NATICK/TR-15/007.
- License page: https://dbarchive.biosciencedbc.jp/en/bodyparts3d/lic.html
- de Leva P. (1996). Adjustments to Zatsiorsky–Seluyanov’s segment inertia parameters. *J Biomech* 29(9):1223–1230.
- Ghorpade et al. (2026), women, n=60: clavicle length (catalog `len_clavicle`).
- Turkish CT, women, n=100: pelvic osteology in `PELVIS_BONE` (`src/model/body.ts`).

## Muscles

The anatomical muscle meshes in `public/muscles/` come from BodyParts3D
and the same CC BY 4.0 license and attribution as the skeleton above.
The majority are from the 4.0 99% IS-A release. Structures that that
release does not include — latissimus dorsi, rectus abdominis,
transversus abdominis, internal oblique, quadratus lumborum, multifidus,
and the muscles of facial expression and mastication — are taken from
the official BodyParts3D 3.0 99% meshes (same database; official URL
https://dbarchive.biosciencedbc.jp/data/bodyparts3d/20110915/BodyParts3D_3.0_obj_99.zip).
The official LSDB notice of 26 November 2026 states that download data
from this system are licensed CC BY 4.0 even where older OBJ headers or
the 3.0 README still mention CC BY-SA 2.1 JP. Z-Anatomy / AnatomyScope
(CC BY-SA 4.0) and third-party mirrors still labelled BY-SA were not
mixed into this pack, so the combined derivative can stay CC BY 4.0.
The official archives are not vendored; a decimated, grouped, and fitted
subset is stored as:

- `public/muscles/muscles.bin.b64` or `public/muscles/muscles.bin.b64.partNN` + `.manifest` — committed (gzip+Base64; split when the sidecar exceeds 7.5 MB)
- `public/muscles/muscles.bin` — decoded on `npm` prepare / predev / prebuild / pretest
- `public/muscles/muscles.meta.json` — catalog, scale, and per-muscle names

Muscle parts (heads of biceps, parts of deltoid, trapezius, and pectoralis
major, and so on) are merged into one selectable muscle per side, except
where `src/model/limb-muscles.ts` already lists the heads separately
(long/short head of biceps femoris; medial/lateral gastrocnemius).

The meshes use the same measured TARO crown-to-toe scale as the skeleton
and then follow the regional female bone fit, including the cited
soft-tissue skin seating of the bones, by a displacement field sampled
from the pre/post bone vertices (de Leva 1996 lengths, ANSUR II
breadths, and the sternal / facial / heel / finger margins documented
above — see `scripts/bp3d_regional_fit.py`). No new measurements are
invented for that warp. After it:

- Charles 2019 (MRI+DTI, women n=5, age 23–35, right limb) belly lengths
  already catalogued in `limb-muscles.ts` are applied along each muscle's
  principal axis when the ratio is plausible.
- Vidt 2012 (MRI, women n=8, mean age 74.4 y, stature 161.9 cm) muscle
  volumes are applied isotropically about the centroid when the mesh is a
  closed volume and the ratio is plausible.

Ward 2009 PCSA is mixed-sex and is not used as a morph: physiological
PCSA is not the geometric cross-section of these surface meshes. Vertices
that still sit outside the MakeHuman skin are pulled back with a 2 mm
numerical clearance (not a cited muscle-to-skin depth): a local
nearest-normal clamp, then geometric caps on local anterior z, posterior
z, and same-side laterality. A y-sliced radial envelope is not used,
because it would drag a glute toward a sparse torso slice or a hanging
hand toward the thigh at the same height.

The 4.0 99% IS-A set does include the calcaneal (Achilles) tendon
(FJ1405 / FJ1405M). It is packed with the muscles and checked at the
calcaneus. The gastrocnemius and soleus bellies still stop short of the
calcaneus because they do not include that tendon; those missing fibres
are not invented here. 3.0 meshes are rigidly aligned into the 4.0 TARO
frame (Kabsch + uniform scale on shared bone centroids, then an
inverse-distance residual) and then follow the same regional female
skin-seated displacement field as the 4.0 muscles. Residual after the
bone alignment is on the order of a centimetre in the trunk and head
(larger in the feet, which are not taken from 3.0). Origins and
insertions that *are* present are checked against conventional textbook
attachments (Gray's Anatomy; Moore, Clinically Oriented Anatomy) — not
measured sites, and no millimetre offsets are invented.

Other facial slips that BodyParts3D 3.0 also lacks a mesh for (for
example a combined occipitofrontalis or the auricular muscles) are not
invented here. Schematic trunk lines for rectus abdominis, internal
oblique, quadratus lumborum and multifidus are no longer kept visible
once the real meshes are packed.

Gait tint uses the conventional on/off windows from Perry, *Gait
Analysis* (1992), on the ipsilateral cycle (right side shifted by half a
cycle). The windows are clinical charts, not measured amplitudes and not
a female-only sample; no muscle force is invented.

## Viscera (stomach and esophagus)

The packed stomach (`FMA 7148` / `FJ2564`) and esophagus (`FMA 7131` /
`FJ2563`) in `public/organs/viscera.bin` come from the same BodyParts3D
4.0 99% IS-A set, licensed CC BY 4.0, with the attribution above. They
are stored as a git-friendly gzip+Base64 sidecar (`viscera.bin.b64`)
and attached into the same organs layer as the HuBMAP HRA set.

The reference is adult male TARO. Placement uses the same crown-to-toe
scale as the skeleton and muscles (bone AABB Z-extent 1706.75 mm →
ANSUR II female mean stature 1628.43 mm, Gordon et al. 2014) and the
same regional female bone-field *rigid* Kabsch, so official sheet shape
is kept. No volume morph is applied: the project catalog has no
published stomach or esophagus volume.

After that rigid, the stomach is translated posteriorly so it sits at
or behind the local MakeHuman skin front minus 8 mm numerical clearance
(the same kind of engineering slack used for the HRA organ and fat
packs; not a published stomach-to-skin depth). The esophagus follows
the seated cardia at its lower end and is pulled at the neck only as
far as that same skin clearance. The official BodyParts3D esophagus is
already behind the official BodyParts3D trachea after the same Kabsch
(centroid 8–17 mm posterior). It is not shifted to sit behind the HRA
trachea or heart: those HRA meshes are substantially more posterior
than their BodyParts3D counterparts and already occupy the anterior–
posterior range of the packed BodyParts3D vertebral bodies, so chasing
them would drive the esophagus through the spine. That inter-atlas
gap is left as a leftover, not papered over.

A thyroid *gland* mesh is not present in the BodyParts3D 4.0 or 3.0
99% sets (only thyroid cartilage `FMA 55099`, thyrohyoid / sternothyroid
/ cricothyroid muscles, thyrohyoid membrane and ligaments, and thyroid
arteries). HuBMAP HRA v1.10 likewise has no thyroid gland. The gland is
not invented here.

## Iliotibial tract

The packed left and right iliotibial tracts (`FMA 58777` / `FJ1423M`,
`FMA 58776` / `FJ1423`) in `public/muscles/iliotibial.bin` come from the
same BodyParts3D 4.0 99% IS-A set, licensed CC BY 4.0, with the
attribution above (built by `scripts/build-bp3d-iliotibial.py`; stored
as a gzip+Base64 sidecar). They are merged into the muscles layer as
hip-parented sheets in a muted fascia tone (as the linea alba).

Placement is the muscles' crown-to-toe scale and bone-field rigid
Kabsch. At display time (`src/model/iliotibial-seat.ts`) each sheet gets
a smooth, height-dependent lateral shift so it keeps the official gaps
measured on the BodyParts3D 4.0 meshes (left side, beyond the femoral
head centre): 3–4 mm lateral of vastus lateralis down the thigh and
≥ 8 mm lateral of the greater trochanter (tract 70–74 mm vs femur
58–62 mm at 10–40 mm below the head). The shift is backed off where the
sheet would come closer to the skin than the cited SAT (skin-to-fascia).
Without the tract the muscle view showed the bare greater trochanter
(`FJ3259`) as a lump below gluteus maximus.

## Linea alba

The packed linea alba (`FMA 11336` / `FJ1448`) in
`public/muscles/linea-alba.bin` comes from the same BodyParts3D 4.0 99%
IS-A set, licensed CC BY 4.0, with the attribution above. It is stored
as a git-friendly gzip+Base64 sidecar and attached into the muscles
layer, with the same pale tendinous material as the calcaneal tendon.

Placement uses the same crown-to-toe scale and regional female
bone-field rigid Kabsch as the muscles, so official strip shape and
width are kept. Vertices that still sit in front of the MakeHuman skin
are capped to the local front minus 2 mm numerical clearance (not a
published fascia-to-skin depth).

The official width is checked against Beer et al. 2009 (*The normal
width of the linea alba in nulliparous women*, Clin. Anat. 22:706–711;
ultrasound, 150 nulliparous women aged 20–45 y, BMI < 30 kg/m²). Mean
widths were 7 ± 5 mm at the xiphoid, 13 ± 7 mm at 3 cm above the
umbilicus and 8 ± 6 mm at 2 cm below the umbilicus; the linea can be
considered “normal” up to 15 mm, 22 mm and 16 mm at those stations
(90th percentiles). The official mesh is not scaled to those means. The
already-packed left and right rectus already meet at about this official
width (~13–16 mm along most of the span); they are not pulled medially.
The dark midline cleft in the wall view was the unfilled gap, not a
wide diastasis.

A named rectus sheath, and separate tendinous-intersection meshes, are
not present in the BodyParts3D 4.0 or 3.0 99% sets (inscriptions are
already part of the official rectus sheets; the xiphoid process is
already packed with the skeleton). Those structures are not invented
here.


## Laryngeal cartilages

The packed laryngeal cartilages in `public/cartilage/laryngeal.bin` come
from the same BodyParts3D 4.0 99% IS-A set, licensed CC BY 4.0, with the
attribution above: thyroid cartilage (`FMA 55099` / `FJ2808`), cricoid
(`FMA 9615` / `FJ2440` and `FJ2769`), arytenoid (`FMA 55109` / `FJ2775`
and `FJ2792`) and epiglottis (`FMA 55130` / `FJ2770`). They are stored
as a git-friendly gzip+Base64 sidecar and attached as the start of a
cartilage layer. Placement is the same crown-to-toe scale and regional
female bone-field rigid Kabsch as the muscles and viscera, with a 2 mm
numerical skin clearance (not a published cartilage-to-skin depth).

A thyroid *gland* mesh is not present in the BodyParts3D 4.0 or 3.0 99%
sets or in HuBMAP HRA v1.10, and is not invented here. The hyoid bone
(`FMA 52749`) is a bone, not cartilage, and is not yet on the packed
skeleton.

## Hand lumbricals and interossei

The official 'set of' hand lumbricals (`FMA 42398` / `42399`, `FJ1510` /
`FJ1510M`), palmar interossei (`FMA 42402` / `42403`, `FJ1511` /
`FJ1511M`) and dorsal interossei (`FMA 42404` / `42405`, `FJ1509` /
`FJ1509M`) exist in the 4.0 99% zip but were not in the packed MUS2
catalog. They are packed as a sidecar (`public/muscles/hand-intrinsics.bin`)
so official-density MUS2 is not rebuilt, and are shown with the default
muscle view. Placement is the same bone-field rigid Kabsch. A torso-style
anteroposterior skin cap is not applied: the hanging hand shares XY with
the hip and that cap would pull the official meshes onto the thigh. The
fingertip laterality cap uses the already-cited Serup 1984 1.7 mm dorsal
middle-phalanx skin thickness (22 women); in this pack it did not need
to move any vertices.

## Trachea as the muscle-view neck fill

The official trachea (`FMA 7394` / `FJ2541`) from the same 4.0 99% zip is
packed as `public/organs/neck-airway.json` by
`scripts/build-bp3d-trachea.py`, with the exact seat already recorded as
`bp3d_trachea_reference` in `viscera.meta.json` (stature scale + bone-field
rigid Kabsch). At runtime it gets one rigid translation that joins its top
ring to the displayed cricoid's bottom ring (`src/model/neck-airway.ts`).
Shape and calibre are unchanged. It is drawn only in muscle-only views
(organs and skin layers off), behind the infrahyoid straps, where the
missing thyroid gland otherwise left a black hole. The HRA trachea in the
organs layer is unchanged.

## Display-time spine seat T6–L5 (int-head)

`src/model/spine-chain.ts` / `spine-seat.ts` reposition the official
BodyParts3D T6–L5 vertebra meshes at display time; each vertebra stays a
rigid copy of its CC BY-SA 2.1 JP mesh (rotation about x plus a sagittal
move, no reshaping). They are stacked from the S1 endplate to the seated
T6 with cited mid-disc heights (Kunkel et al. 2011, Eur Spine J,
PMC3171774; Al-Hadidi et al. 2001, Saudi Med J 22(11):1013) and a lumbar
lordosis target inside the cited female standing range (Youdas et al.
2006; Babol women 57°; Bailey et al. 2016, J Anat), spinous tips at cited
soft-tissue depths (Little et al. 2019, PLOS ONE 14(9):e0222453 — formerly
mis-cited in the code as "Hackett"; Kaydu et al. 2021, Anesth Essays Res
15(1):38). The sacrum position is the int-legs eadde45 pelvis map
(hip-joint-seat.ts: +10 mm, AP ×0.94), recomputed read-only. Ribs and
muscles follow through a fold-free (y, z) field that narrows to the column
below the iliac crest. No intervertebral disc meshes exist in the assets;
discs are gaps.

Intrinsic laryngeal muscles (FMA46570 group: thyroarytenoid, vocalis,
crico-arytenoids, arytenoids, aryepiglottic, cricothyroid parts) are drawn
in the relation to the thyroid cartilage that the BodyParts3D 4.0 source
OBJs have: the packs seat every mesh with its own regional rigid fit, which
rotated these small muscles 5-50 deg off the larynx. The per-muscle rigid
transforms (ICP onto the source, residual < 1 mm) are in
src/model/larynx-intrinsic-seat.ts (scripts/build-larynx-intrinsic.py);
no vertex is invented.
