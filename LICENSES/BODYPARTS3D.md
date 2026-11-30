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

## Limitations

- Male (TARO) proportions on a female ANSUR-scaled skin: a uniform height
  scale does not equalize segment lengths, pelvic inlet, or shoulder breadth.
  Per-region fitting to published ANSUR / de Leva lengths is future work.
- No separate coccyx mesh is present in this BodyParts3D IS-A extract.
- The two hyoid files in the archive are kept as two meshes, both labelled
  «під'язикова кістка».
- Decimation is a uniform vertex-cluster grid (3.5 mm after scale), not a
  curvature-aware remesh. Normals are computed at load, not stored.
- Ukrainian names use standard anatomical terms; a few rare FMA English
  labels are kept in English with a Ukrainian side prefix.

## References

- Mitsuhashi N. et al. (2009). BodyParts3D: 3D structure database for
  anatomical concepts. *Nucleic Acids Research* 37:D782–D785.
- Gordon C.C. et al. (2014). *2012 Anthropometric Survey of U.S. Army
  Personnel: Methods and Summary Statistics.* NATICK/TR-15/007.
- License page: https://dbarchive.biosciencedbc.jp/en/bodyparts3d/lic.html
