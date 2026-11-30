# HuBMAP Human Reference Atlas — 3D Reference Organs (female)

The meshes in `public/organs/` are a fitted, decimated subset of the
**3D Reference Organ Set for Female, v1.10**, from the HuBMAP Human
Reference Atlas 3D Reference Object Library.

## License

Creative Commons Attribution 4.0 International (CC BY 4.0).
https://creativecommons.org/licenses/by/4.0/

## Required attribution

Browne, Kristen, and Heidi Schlehlein. 2026. *3D Reference Organ Set for
Female, v1.10*. https://doi.org/10.48539/HBM637.DWBM.744. HuBMAP CCF 3D
Reference Object Library, https://humanatlas.io/3d-reference-library.
Licensed under CC BY 4.0.

Overall library: Browne, Kristen, Heidi Schlehlein, Bruce W. Herr II,
Ellen Quardokus, Andreas Bueckle, and Katy Börner. 2026. HuBMAP CCF 3D
Reference Object Library. https://humanatlas.io/3d-reference-library.

The reference organs were created using data from the Visible Human
Dataset, provided by the U.S. National Library of Medicine:

Spitzer, Victor M., and David G. Whitlock. 2002. “The Visible Human
Dataset: The Anatomical Platform for Human Simulation.” *The Anatomical
Record* 253 (2): 49–57.
https://doi.org/10.1002/(SICI)1097-0185(199804)253:2<49::AID-AR8>3.0.CO;2-9.

Official metadata:
https://cdn.humanatlas.io/digital-objects/ref-organ/united-female/v1.10/metadata.json

Official GLB (not vendored in this repository; ≈357 MB):
https://cdn.humanatlas.io/digital-objects/ref-organ/united-female/v1.10/assets/3d-vh-f-united.glb

## What this project does with the meshes

- Internal organs are packed in `public/organs/` (brain, eyes, heart,
  lungs, trachea, thymus, liver, gallbladder, spleen, pancreas,
  kidneys, ureters, bladder, intestines, uterus, ovaries, uterine
  tubes, vagina).
- Official subcutaneous abdominal adipose tissue (UBERON:0014455),
  mammary glands (FMA:57991 / 57987, including mammary lobes),
  interlobar breast fat (FMA:73166 / 73165) and suspensory ligaments
  of the breast (FMA:73119 / 73118) are packed separately in
  `public/fat/`, seated with the same measured-stature scale and
  arm-excluded trunk warp as the viscera, then translated forward so
  each tissue's anterior face meets the MakeHuman skin front minus an
  8 mm containment margin. The official united GLB has no whole-body
  subcutaneous fat mesh. A derived whole-body SAT layer (not atlas
  tissue) now fills the remaining subcutis under cited female SAT
  caps; see LICENSES/DERIVED-SAT.md. Official breast and abdominal
  pieces stay in the fat layer unchanged. Visceral adipose is
  reserved for a later viscera pass.
- Skin, placenta and umbilical structures, blood vasculature,
  bronchial cartilage trees, and the incomplete VHF skeleton (pelvis,
  vertebrae, knees) remain excluded.
- The official united GLB is already Y-up, metres, +X to the person's
  left, +Z anterior — the same convention as MANN-K. The VH_F_skin mesh
  is used to measure crown-to-toe height (1.6578 m in v1.10). That
  measured height is uniformly scaled to the ANSUR II female mean
  stature of 1628.43 mm (Gordon et al. 2014, NATICK/TR-15/007). The
  published Visible Human Female stature is 1.712 m; the organ set is
  not a complete body, so the mesh itself is the scale reference.
- Trunk breadth and depth at each height are then warped to the
  project's already-fitted MakeHuman skin (hanging arms excluded from
  the envelope), so the viscera sit in the same cavity as the ribcage
  and pelvis.
- Where a mesh is a closed volume and a published female organ volume
  already exists in `src/model/body.ts` (TotalSegmentator lobe sums for
  the lungs; cycle CSV, women 20–29 y, for the follicular uterus;
  other organ volumes as recorded in `ORGANS`), the organ is scaled
  isotropically about its centroid to that volume. Open or implausible
  volumes (liver surface patches, ovaries ≈1 ml in the source, the
  45 ml schematic bladder rest value) are left at the trunk-warp size.
- After the volume match, thoracic organs (lungs, heart, thymus,
  trachea) are translated in z into the already-fitted BodyParts3D
  ribcage, remaining behind the sternum at the organ's height and in
  front of the posterior skin. Kidneys, spleen, and pancreas are
  translated to the posterior third of that cage (retroperitoneal /
  subcostal). Liver, gallbladder, and intestines are seated on the
  mid-coronal centre of the skin trunk cavity. The brain is translated
  so its centroid coincides with the BodyParts3D neurocranium AABB
  centre (frontal, parietal, occipital, temporal, sphenoid and ethmoid
  meshes — not the MakeHuman scalp). Vertices that still cross a
  cranial triangle are pulled back along the ray from that centre onto
  the inner surface, minus a 1 mm numerical margin. No published
  calvarial thickness is assumed, and the mesh is not uniformly shrunk
  to the worst cranial-floor hit (that would crush the vault). The
  published female brain volume of 1281.3 ml is kept as the cited
  target and is not used to grow the mesh past the cavity. The eyes
  follow the same rigid translation so the HRA head set stays
  internally consistent and the globes sit in the bony orbits. No new
  measurements are invented for this step: the targets are the
  existing skeleton and skin meshes.
- Vertices of trunk organs that still fall outside the skin torso
  envelope are scaled in toward the mid-sagittal / mid-coronal axis.
  The brain and eyes are not clamped that way: that plane is behind
  the BodyParts3D vault and was leaving the brain outside the skull.
  A vertex-cluster decimation keeps the packed asset small; the binary
  is stored as a git-friendly gzip+base64 sidecar (`organs.bin.b64`).

## Not in this source release

The v1.10 united female set does not include a stomach or an esophagus
mesh. Those two organs are packed separately from BodyParts3D 4.0
(CC BY 4.0); see `LICENSES/BODYPARTS3D.md` and `public/organs/viscera.*`.
There is no thyroid *gland* in this HRA set (only thyroid cartilage,
which is omitted with the other laryngeal cartilages) and none in
BodyParts3D 4.0 or 3.0 either. The gland is not invented here.

## Skeleton

The posed skeleton in this project remains BodyParts3D 4.0 (CC BY 4.0,
male TARO, regionally fitted). See `LICENSES/BODYPARTS3D.md`. The two
sets are both CC BY 4.0 and are attributed separately. A complete
open-license female skeleton was considered earlier and deferred
because the HRA female skeletal extract is incomplete for this rig.
