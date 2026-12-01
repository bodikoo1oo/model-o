# MakeHuman assets used in MANN-K

The female skin mesh shipped as `public/skin/female-ansur.bin.b64` (decoded to `public/skin/female-ansur.bin` by `scripts/decode-mh-skin.mjs` on install/dev/build/test) is derived
from the MakeHuman community **hm08** base mesh, macro/measure targets, and
default skeleton weights. Those bundled assets were released as
**CC0 1.0 Universal** in September 2020.

CC0 imposes no attribution requirement. This note exists so the
provenance of the file is not lost, and so a later rebuild can check
the same sources.

- Project: https://www.makehumancommunity.org
- Source repository: https://github.com/makehumancommunity/makehuman
- License statement: `LICENSE.md` section C and `LICENSE.ASSETS.md` in that
  repository (full CC0 1.0 text also copied below as fetched).
- Primary legal contact named in the upstream headers: Data Collection AB
  (https://www.datacollection.se). Upstream also names Joel Palmius and
  Jonas Hauquier; earlier target headers name Manuel Bastioni (copyright
  transferred in 2016).

## Upstream revision and hashes

Fetched from `makehumancommunity/makehuman` commit
`a8bc2d54ff0ac92e78ff71431b1023eda42bf482` (master at build time).

| File | SHA-256 |
| --- | --- |
| `makehuman/data/3dobjs/base.obj` | `8e761e6624b8f54536409135d1636da63b32486a90d4897f84e121d144f6fb4c` |
| `makehuman/data/rigs/default_weights.mhw` | `0f3641d651ae3d00ad6b4ccee43142edb109d3bd909d27d9e4139ef1beed8625` |
| `LICENSE.ASSETS.md` | `f6089cba01cb570a24712b41ab8a586ccd3cc5ef53dc266ca50b95c288956d2c` |
| `LICENSE.md` | `edd99571ca62698f78c943fd4fffb159a413c315fa0d4819d3cec5cadaf8b4f1` |

Macro and measure `.target` files applied by `scripts/build-mh-skin.py`
come from the same commit under `makehuman/data/targets/` (also CC0;
each file carries the same September 2020 release header). The empty
`universal-female-young-averagemuscle-averageweight.target` is expected:
average muscle/weight is the baseline after the gender/age/ethnic macros.



## Bind pose and girth fit (this tree)

Girths are matched with a smooth Gaussian RBF of radial scale versus height
(no per-station rings) and a light volume-preserving Taubin fairing
(Taubin 1995, SIGGRAPH). Arms are then reposed from the official hm08
A-pose to a hanging rest by dual-quaternion skinning (Kavan et al. 2008,
ACM ToG 27(4)) of the full 163-bone default MakeHuman rig, hinged at the
glenohumeral joint (`upperarm01`). This follows the ANSUR II standing
protocol — “arms hanging naturally at the sides” — in Gordon et al. 2014,
*2012 Anthropometric Survey of U.S. Army Personnel*, NATICK/TR-15/007.
An 8° abduction / 5° flexion clearance is applied so the hands clear the
trochanter on this mesh; that angle is a geometric clearance, not an ANSUR
measurement.

## What we changed

The rebuild script (not the MakeHuman application) does the following,
all offline:

1. Starts from `base.obj` (helpers included only while applying targets
   and reading joint cubes; the shipped mesh is the `body` group).
2. Applies the standard “universal” young female macro: an equal 1/3
   blend of `african-female-young`, `asian-female-young`, and
   `caucasian-female-young`. No single ethnic target is used alone.
3. Applies official **measure** incr/decr targets so tape girths and
   some segment lengths approach the MANN-K ANSUR II female means, then
   scales the figure so standing height is the ANSUR II mean stature
   1628.43 mm.
4. Linear-blend skins the mesh onto MANN-K’s 19-bone rest pose (arms
   hanging, legs under the bicristal hip centres) using remapped
   `default_weights.mhw` groups. No genital targets are applied; the
   result is a smooth neutral anatomical surface for a scientific
   mannequin.
5. Neck girth (`scripts/mh_neck_girth.py`, after the trunk covers): the
   measure targets leave the neck at 289.7 mm on the ANSUR II tape (plane
   through y 1.403 m perpendicular to the C7–C3 axis, below the laryngeal
   prominence) against the ANSUR II female mean 329.79 ± 19.2 mm (Gordon et
   al. 2014). One smooth radial field on the neck band (fading into the
   shoulders below and toward the jaw/occiput above, `(1 − head weight)²`
   so the face and jaw line stay put) is scaled to the mean (9.6 mm at the
   sides, 0.8× at the back, 0.35× at the throat). Checks: skin → lamina at
   C3/C5/C7 39.7 / 37.1 / 47.0 mm against MRI 38.6 / 44.3 / 48.2 ± 7.6 mm
   (Medicine 2023, PMC10662907) and Han et al. 2003 (RAPM 28:95); lateral
   neck skin → superficial fascia 3.71 ± 0.55 mm, range 2.0–5.0 (Frank,
   Cotofana et al., J Drugs Dermatol 2020) for the muscle cover at runtime.

The derived binary is therefore a combination of CC0 assets and this
project’s measurement fit. Upstream makes no claim on MakeHuman output;
we likewise treat the fitted mesh as CC0.

Do not vendor the 100+ MB targets tree in this repository. To rebuild:

```bash
git clone --depth 1 https://github.com/makehumancommunity/makehuman.git /tmp/makehuman-src
# optional: git checkout a8bc2d54ff0ac92e78ff71431b1023eda42bf482
python3 scripts/build-mh-skin.py --mh-root /tmp/makehuman-src
```

The script refuses to run if `base.obj` or `default_weights.mhw` do not
match the hashes above.

## Full CC0 1.0 text

The following is `LICENSE.ASSETS.md` as fetched from the revision above.

# Creative Commons CC0 1.0 Universal

CREATIVE COMMONS CORPORATION IS NOT A LAW FIRM AND DOES NOT PROVIDE LEGAL SERVICES. DISTRIBUTION OF THIS DOCUMENT DOES NOT CREATE AN ATTORNEY-CLIENT RELATIONSHIP. CREATIVE COMMONS PROVIDES THIS INFORMATION ON AN "AS-IS" BASIS. CREATIVE COMMONS MAKES NO WARRANTIES REGARDING THE USE OF THIS DOCUMENT OR THE INFORMATION OR WORKS PROVIDED HEREUNDER, AND DISCLAIMS LIABILITY FOR DAMAGES RESULTING FROM THE USE OF THIS DOCUMENT OR THE INFORMATION OR WORKS PROVIDED HEREUNDER.

### Statement of Purpose

The laws of most jurisdictions throughout the world automatically confer exclusive Copyright and Related Rights (defined below) upon the creator and subsequent owner(s) (each and all, an "owner") of an original work of authorship and/or a database (each, a "Work").

Certain owners wish to permanently relinquish those rights to a Work for the purpose of contributing to a commons of creative, cultural and scientific works ("Commons") that the public can reliably and without fear of later claims of infringement build upon, modify, incorporate in other works, reuse and redistribute as freely as possible in any form whatsoever and for any purposes, including without limitation commercial purposes. These owners may contribute to the Commons to promote the ideal of a free culture and the further production of creative, cultural and scientific works, or to gain reputation or greater distribution for their Work in part through the use and efforts of others.

For these and/or other purposes and motivations, and without any expectation of additional consideration or compensation, the person associating CC0 with a Work (the "Affirmer"), to the extent that he or she is an owner of Copyright and Related Rights in the Work, voluntarily elects to apply CC0 to the Work and publicly distribute the Work under its terms, with knowledge of his or her Copyright and Related Rights in the Work and the meaning and intended legal effect of CC0 on those rights.

1. __Copyright and Related Rights.__ A Work made available under CC0 may be protected by copyright and related or neighboring rights ("Copyright and Related Rights"). Copyright and Related Rights include, but are not limited to, the following:

    i. the right to reproduce, adapt, distribute, perform, display, communicate, and translate a Work;

    ii. moral rights retained by the original author(s) and/or performer(s);

    iii. publicity and privacy rights pertaining to a person's image or likeness depicted in a Work;

    iv. rights protecting against unfair competition in regards to a Work, subject to the limitations in paragraph 4(a), below;

    v. rights protecting the extraction, dissemination, use and reuse of data in a Work;

    vi. database rights (such as those arising under Directive 96/9/EC of the European Parliament and of the Council of 11 March 1996 on the legal protection of databases, and under any national implementation thereof, including any amended or successor version of such directive); and

    vii. other similar, equivalent or corresponding rights throughout the world based on applicable law or treaty, and any national implementations thereof.

2. __Waiver.__ To the greatest extent permitted by, but not in contravention of, applicable law, Affirmer hereby overtly, fully, permanently, irrevocably and unconditionally waives, abandons, and surrenders all of Affirmer's Copyright and Related Rights and associated claims and causes of action, whether now known or unknown (including existing as well as future claims and causes of action), in the Work (i) in all territories worldwide, (ii) for the maximum duration provided by applicable law or treaty (including future time extensions), (iii) in any current or future medium and for any number of copies, and (iv) for any purpose whatsoever, including without limitation commercial, advertising or promotional purposes (the "Waiver"). Affirmer makes the Waiver for the benefit of each member of the public at large and to the detriment of Affirmer's heirs and successors, fully intending that such Waiver shall not be subject to revocation, rescission, cancellation, termination, or any other legal or equitable action to disrupt the quiet enjoyment of the Work by the public as contemplated by Affirmer's express Statement of Purpose.

3. __Public License Fallback.__ Should any part of the Waiver for any reason be judged legally invalid or ineffective under applicable law, then the Waiver shall be preserved to the maximum extent permitted taking into account Affirmer's express Statement of Purpose. In addition, to the extent the Waiver is so judged Affirmer hereby grants to each affected person a royalty-free, non transferable, non sublicensable, non exclusive, irrevocable and unconditional license to exercise Affirmer's Copyright and Related Rights in the Work (i) in all territories worldwide, (ii) for the maximum duration provided by applicable law or treaty (including future time extensions), (iii) in any current or future medium and for any number of copies, and (iv) for any purpose whatsoever, including without limitation commercial, advertising or promotional purposes (the "License"). The License shall be deemed effective as of the date CC0 was applied by Affirmer to the Work. Should any part of the License for any reason be judged legally invalid or ineffective under applicable law, such partial invalidity or ineffectiveness shall not invalidate the remainder of the License, and in such case Affirmer hereby affirms that he or she will not (i) exercise any of his or her remaining Copyright and Related Rights in the Work or (ii) assert any associated claims and causes of action with respect to the Work, in either case contrary to Affirmer's express Statement of Purpose.

4. __Limitations and Disclaimers.__

    a. No trademark or patent rights held by Affirmer are waived, abandoned, surrendered, licensed or otherwise affected by this document.

    b. Affirmer offers the Work as-is and makes no representations or warranties of any kind concerning the Work, express, implied, statutory or otherwise, including without limitation warranties of title, merchantability, fitness for a particular purpose, non infringement, or the absence of latent or other defects, accuracy, or the present or absence of errors, whether or not discoverable, all to the greatest extent permissible under applicable law.

    c. Affirmer disclaims responsibility for clearing rights of other persons that may apply to the Work or any use thereof, including without limitation any person's Copyright and Related Rights in the Work. Further, Affirmer disclaims responsibility for obtaining any necessary consents, permissions or other rights required for any use of the Work.

    d. Affirmer understands and acknowledges that Creative Commons is not a party to this document and has no duty or obligation with respect to this CC0 or use of the Work.

The hanging-arm bake classifies the torso wall in the *rest* (A-pose)
configuration (distance to the rest arm chain, low arm weight) and holds
those vertices. A posed-chain distance test is not used: the hanging arm
sits next to the waist and would otherwise leave a posterior shelf / peplum.

After the hanging-arm bake, isolated posterior spikes at the iliac lip
(vertices much more posterior than their 1-ring neighbourhood) are snapped
to that neighbourhood, and any remaining back-silhouette outliers in the
upper-gluteal / waist band are pushed in to a Gaussian-faired envelope.
This is a geometric fairing of this mesh, not an ANSUR measurement.

## Head proxies: hair, eyebrows, eyelashes, eyes

`public/skin/head/head-proxies.json` (textures embedded as WebP data
URIs) is built by `scripts/build-mh-head-proxies.py` from the MakeHuman system
asset pack `makehuman_system_assets_cc0.zip`
(https://mirror1.makehuman.net/asset_packs/makehuman_system_assets/makehuman_system_assets_cc0.zip,
SHA-256 `b542127a8e25547c7c29c19f2d1d2adb9a664c80396ecd694095dbc8028a0107`,
the "Standard Asset Pack" MakeHuman II lists in `makehuman2_version.json`).
Every file used carries the upstream header "This asset was explicitly
released as CC0 in september 2020" (Data Collection AB, Joel Palmius,
Jonas Hauquier).

| Proxy | Files | Texture (downsampled, embedded) |
| --- | --- | --- |
| hair | `hair/ponytail01/ponytail01.{mhclo,obj}` | `ponytail01_diffuse.png` → hair 1024² WebP |
| eyebrows | `eyebrows/eyebrow001/eyebrow001.{mhclo,obj}` | `eyebrow001.png` → 256² WebP |
| eyelashes | `eyelashes/eyelashes01/eyelashes01.{mhclo,obj}` | `eyelashes01.png` → 256² WebP |
| eyes | `eyes/low-poly/low-poly.{mhclo,obj}` | `eyes/materials/brownlight_eye.png` → 512² WebP |

Binding is MakeHuman's own `.mhclo` rule on the shipped fitted skin
(barycentric weights on three hm08 vertices plus the x/y/z-scaled offset).
The eye and ponytail proxies reference hm08 *helper* vertices, which are
not in the shipped body; they are carried into the fitted frame by a
least-squares affine on nearby fitted body vertices (eyes: 120 nearest,
0.5 mm RMS; hair helper: all head vertices above y = 1.44 m, 4 mm RMS).
All proxies are skinned rigidly to the skin `head` bone. Textures are only
downsampled (Lanczos); no geometry is added.

## Skin texture (whole body, and the head/neck coat)

`public/skin/mh-skin-texture.json` is built by `scripts/build-mh-skin-texture.py`
from the same CC0 asset pack (`skins/young_caucasian_female/young_lightskinned_female_diffuse.png`,
header "This asset was explicitly released as CC0 in september 2020") and the
hm08 UV layout of `makehuman/data/3dobjs/base.obj` (CC0, same release). The
texture is downsampled to 2048² (Lanczos) and embedded as a WebP data URI;
nothing is painted or fitted. The shipped skin has no UV seams, so the
sidecar lists the hm08 body faces split by (vertex, uv) with a `vmap` back to
the skin vertex. `src/model/mh-skin-texture.ts` draws it as a second pass of
the skin (same vertices, skeleton and bind, and the trunk skin material's own
wrap-light / SSS shader patch):

- Whole body (`mask = null`), whenever the trunk's view look draws the skin
  opaque: one texture over face and body, so there is no face/body seam. The
  map is scaled by the texture's own area-weighted mean colour below the neck
  (`tone_ref_body_linear`, skin y < 1.335 m), so the textured body keeps the
  trunk skin material's mean colour and brightness.
- Head/neck coat (skin + fat view, trunk ghost skin): the head/neck region
  only, scaled by the neck mean (`tone_ref_linear`, y 1.36–1.40 m), fading out
  over a 50 mm band just outside the region, over the fat. Blended after the
  trunk's fat and skin ghosts (renderOrder 3.5) so the fade lies on the fat.

`SKIN_TEXTURE_DETAIL` = 0.7 keeps 70 % of the painted local variation (the rest
mixes toward the mean); the full blotching read mottled at studio light. The
asset pack has no CC0 skin normal map, so no micro-normal is added.

Display-only adjustments (documented, not tissue):

- Iris: the official `brownlight_eye.png` iris texels (HSV saturation ≥ 0.22)
  get saturation × 0.78 and value × 0.66 in `scripts/build-mh-head-proxies.py`;
  it read amber under the ACES studio light. Sclera and pupil are unchanged.
- Eyes: diffuse multiplier `#d8d2cc`, roughness 0.34, env intensity 0.45 so the
  sclera does not glow brighter than the face.
- Hair: MakeHuman draws ponytail01 with alphaToCoverage; without MSAA in the
  post-processed target it is drawn as an opaque core (alpha ≥ 0.55) plus a
  blended fringe (alpha ≥ 0.03) of the official alpha map.
- Hairline shade: the pack has no separate scalp texture and the painted
  stubble lies under the hair cap, so skin within 10 mm of a hair vertex is
  tinted toward `#3b2a20` (42 %) with a 22 mm smoothstep fall-off onto the
  uncovered forehead, temples and nape.
- Front hairline (`src/model/hairline.ts`): the fitted cap's dense hair began
  ≈ 73 mm of forehead arc above the brow ridge with an ≈ 8 mm fringe, a high
  bald-looking edge. Its front rows slide down the scalp (up to 20 mm + a 3 mm
  widow's peak at the midline, even across the forehead, 0 at the temples,
  0 at 55 mm above the edge; each vertex keeps its own height over the skin,
  ≥ 1.5 mm). The cap is many overlapping cards, so the lowered edge read as
  a zigzag of card ends; the visible hairline is now one smooth contour on
  the scalp (lower envelope of the front hair, symmetric, smoothed, 2 mm
  lower; forehead → temples → in front of, over and behind the ear to ±120°,
  one rounded arc past the temple, max kink 10.9°, tested ≤ 25°), with
  the card ends packed onto it by a monotone per-azimuth remap. The official
  strand alpha is multiplied per fragment by a 22 mm fade above that contour,
  broken up by the official diffuse texture's own luminance (strand pattern),
  so strands end at different heights, easing out over the last 0.25 rad of
  the loop; the hair's shadow uses the same alpha; dense hair from ≈ 5–6 cm of forehead
  arc above the brow ridge. No new strands, texels or alpha values. Display
  target, not a measurement. Beauty pass (int-head): the line moves by
  ± 3.5 mm along the scalp with a coarse mip (64 px) of the same official
  diffuse read along one row of the cap wing, and dips up to 5° toward the
  sideburn cards in front of the ear (only as far as those cards reach).
- Face skin (beauty pass): the whole-body CC0 texture keeps 95 % of its
  painted variation on the face (70 % on the body), blended over the neck
  (rest y 1.39–1.46 m), and the face zone is normalized by the texture's own
  neck mean (tone_ref_linear) instead of the body mean, so the painted lips,
  cheeks and nose read warmer without a tone step. Eyes: the eyeball's
  outer surface gets a soft clear coat (0.5, roughness 0.2) for a small cornea glint; the eyelid zone (a smooth ellipse mask around each eye) keeps 0.72 texture detail so the painted lid rims are not pink;
  MH's low-poly eye proxy has no separate cornea mesh. No new textures.

## Display-time changes to the fitted skin (polish-trunk)

The baked asset `public/skin/female-ansur.bin` is unchanged. At load time
`src/components/MannequinView.tsx` applies three derived steps before any
muscle / fat seating reads the skin:

- `src/model/breast-envelope.ts` lifts the bust along its normals so the
  official HuBMAP HRA v1.10 breast tissue (Visible Human Female; CC BY 4.0,
  see LICENSES/HUBMAP-HRA.md) sits ≥ 1.45 mm under the skin — mean breast
  skin thickness, Huang, Boone, Yang, Kwan & Packard 2008, Med Phys
  35(4):1199–1206 (range 0.8–3.0 mm in Willson, Adam & Tucker 1982, Clin
  Radiol 33:691–693). Max lift 14.7 mm; arm skin is pinned.
- `src/model/hip-fairing.ts` fairs the flank step the buttock-girth fit
  left at y ≈ 0.88–0.90 m: a Taubin λ|μ pass (Taubin 1995, SIGGRAPH '95)
  limited to the band 0.855–0.965 m, half normal / half tangential, with a
  fold guard (no flipped or < 30 %-area triangles). 185 vertices move, by
  ≤ 34 mm; the ANSUR station girths (waist, hips station, thighs) change
  < 1 % and the band's largest girth goes from 1125 mm to 1029 mm (ANSUR
  buttock circumference 1021.22 mm). Geometric fairing, not a measurement.
- `src/model/skin-shading.ts` relaxes the normals (not positions) in the
  pelvic band 0.76–1.06 m so the remaining crease reads softer.

The resulting surface remains CC0 MakeHuman geometry plus an attribution-
carrying (CC BY 4.0) shape constraint from HRA.
