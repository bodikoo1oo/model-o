# Derived subcutaneous fat layer

This mesh is **not atlas tissue**. It is generated at attach time
from the already-fitted MakeHuman female skin
(`LICENSES/MAKEHUMAN-ASSETS.md`) and the official BodyParts3D
muscle/bone surfaces plus, where present, official HuBMAP HRA breast
and anterior-abdominal fat (`LICENSES/HUBMAP-HRA.md`).

The official HRA v1.10 united GLB has no whole-body subcutaneous fat
sheet — only abdominal adipose and the breast tissues, which remain
in the fat layer as official meshes. The derived layer fills the
remaining subcutis: the volume between the skin and the outer
muscle, bone, or official-fat surface, offset inward by

    min(cited female SAT thickness for the region,
        local skin-to-obstacle distance − 2 mm clearance).

It is labelled in the UI as «Підшкірний жир (розрахунковий)»
(English: “subcutaneous fat (derived)”) and is toggleable with the
fat layer (default on). Head, hands, feet and the forearm have no
cited cap here and are left empty.

## Cited female SAT caps

| Region | Cap (mm) | Source |
| --- | --- | --- |
| Gluteal (buttock pole) | 33.2 | Burbridge 2007, *Can Assoc Radiol J* 58(2):72–75. Pelvic CT, women n=148. |
| Ventrogluteal (lateral hip) | 17.04 | Tuğrul, Khorshid & Tunçyürek 2020, *J. Human Sciences* 17:900–910. Ultrasound, 75 women. |
| Abdomen (umbilicus) | 24.31 | Kim, Lim, Lee & Kim 2012, *Arch Plast Surg* 39(5):528–533. doi:10.5999/aps.2012.39.5.528. CT, 545 adult women, right umbilicus. |
| Mid-thigh | 15.0 | Akyer, Adıgüzel, Sabir, Akdoğan, Yılmaz & Yonguç 2014, *Anatomy* 8:2–6. doi:10.2399/ana.14.037. Ultrasound, 50 women aged 20–70. |
| Calf | 11.1 | Akyer et al. 2014, as above. |
| Arm, triceps | 13.6 | Akyer et al. 2014, as above. |
| Arm, biceps | 6.6 | Akyer et al. 2014, as above. |
| Back, subscapular | 7.5 | Akyer et al. 2014, as above. |
| Suprailiac (flank) | 14.0 | Akyer et al. 2014, as above. |
| Neck, submandibular | 4.6 | Akyer et al. 2014, as above. |
| Pectoral | 7.5 | Lewandowski, Dychała, Pisula-Lewandowska & Danel 2022, *Int J Environ Res Public Health* 19(23):16230. doi:10.3390/ijerph192316230. Ultrasound, 58 normative-weight women aged 19–24, BMI 21.3. Used only for this chest site (Akyer did not report it). Young lean sample — a conservative cap. |
| Mid-axillary | 8.5 | Lewandowski et al. 2022, as above. |

ANSUR II (Gordon et al. 2014, NATICK/TR-15/007) does not include
skinfolds, so no skinfold/2 estimate is used.

The derived mesh inherits the MakeHuman skin's CC0 vertex topology
and skinning. The generation code is part of MANN-K. No additional
atlas license is claimed for this layer: it must not be presented as
HuBMAP HRA or BodyParts3D tissue.
