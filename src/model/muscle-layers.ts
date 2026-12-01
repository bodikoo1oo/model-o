/**
 * Superficial vs deep muscle groups for the default atlas view.
 *
 * The default ("поверхневі") set follows the superficial side of OpenStax
 * CNX Anatomy & Physiology fig. 1105 (CC BY 4.0) — "Major muscles of the
 * body. Right side: superficial; left side: deep" — plus the facial
 * expression and mastication muscles needed for a head close-up. Platysma
 * is anatomically a superficial sheet but is parked with the deep set so
 * it does not flap over the neck and jaw. Extraocular muscles are deep
 * in the orbit anatomically, but they are shown in the default muscle
 * view so the sockets are not empty (HRA eyes are also shown with the
 * muscle layer). Official hand lumbricals and interossei are packed as
 * a sidecar and listed with the superficial set so the fingers are not
 * just long tendons. No tissue is invented: every name is a packed
 * BodyParts3D catalog stem.
 */
export type MuscleDissectionLayer = "superficial" | "deep";

const SUPERFICIAL_STEMS = new Set<string>([
  // Scalp and face (not platysma, not extraocular, not pterygoids).
  "frontalis",
  "occipitalis",
  "orbicularis_oculi",
  "orbicularis_oris",
  "zygomaticus_major",
  "zygomaticus_minor",
  "risorius",
  "depressor_anguli_oris",
  "depressor_labii_inferioris",
  "depressor_septi_nasi",
  "levator_anguli_oris",
  "levator_labii_superioris",
  "levator_labii_superioris_alaeque_nasi",
  "mentalis",
  "nasalis",
  "procerus",
  "corrugator_supercilii",
  "masseter",
  "temporalis",
  // Neck. Infrahyoids are the superficial layer of the anterior
  // cervical triangle once platysma is reflected (platysma is already
  // parked with the deep set). Without them the default side view
  // leaves the larynx hanging in an empty gap in front of SCM.
  "sternocleidomastoid",
  "sternohyoid",
  "sternothyroid",
  "thyrohyoid",
  "omohyoid",
  // Torso wall and shoulder (OpenStax 1105 superficial).
  "pectoralis_major",
  "deltoid",
  "serratus_anterior",
  "rectus_abdominis",
  "external_oblique",
  "trapezius",
  "latissimus_dorsi",
  "teres_major",
  // Arm and superficial forearm (official bellies only).
  "biceps_brachii",
  "triceps_brachii",
  "brachialis",
  "brachioradialis",
  "anconeus",
  "pronator_teres",
  "flexor_carpi_radialis",
  "palmaris_longus",
  "flexor_carpi_ulnaris",
  "flexor_digitorum_superficialis",
  "extensor_carpi_radialis_longus",
  "extensor_carpi_radialis_brevis",
  "extensor_digitorum",
  "extensor_digiti_minimi",
  "extensor_carpi_ulnaris",
  // Thenar / hypothenar outlines.
  "abductor_pollicis_brevis",
  "flexor_pollicis_brevis",
  "superficial_head_of_flexor_pollicis_brevis",
  "opponens_pollicis",
  "abductor_digiti_minimi_of_hand",
  "flexor_digiti_minimi_brevis_of_hand",
  "opponens_digiti_minimi_of_hand",
  "lumbricals_of_hand",
  "palmar_interossei_of_hand",
  "dorsal_interossei_of_hand",
  // Hip, thigh, leg.
  "gluteus_maximus",
  // Anterior and superior fibers are uncovered by maximus in a
  // standard superficial gluteal view (OpenStax CNX fig. 1105).
  "gluteus_medius",
  "tensor_fasciae_latae",
  // Official BP3D fascia lata band over the greater trochanter
  // (Gray's 42e: GM upper fibres and TFL insert into it).
  "iliotibial_tract",
  "rectus_femoris",
  "vastus_lateralis",
  "vastus_medialis",
  "sartorius",
  "gracilis",
  "adductor_longus",
  "pectineus",
  "biceps_femoris_lh",
  "biceps_femoris_sh",
  "semitendinosus",
  "semimembranosus",
  "tibialis_anterior",
  "extensor_digitorum_longus",
  "extensor_hallucis_longus",
  "fibularis_longus",
  "fibularis_brevis",
  "fibularis_tertius",
  "gastrocnemius_medial",
  "gastrocnemius_lateral",
  "soleus",
  "calcaneal_tendon",
  // Dorsum and visible plantar margins of the foot.
  "extensor_digitorum_brevis",
  "extensor_hallucis_brevis",
  "abductor_hallucis",
  "abductor_digiti_minimi_of_foot",
  "flexor_digitorum_brevis",
]);

export function muscleStemKey(id: string, stem?: string): string {
  return (stem ?? id.replace(/_[lr]$/, "")).toLowerCase();
}

/** Atlas-style default view. Platysma and orbital/deep stems return "deep". */
export function muscleDissectionLayer(id: string, stem?: string): MuscleDissectionLayer {
  const key = muscleStemKey(id, stem);
  if (SUPERFICIAL_STEMS.has(key)) return "superficial";
  return "deep";
}

export function isSuperficialDissection(id: string, stem?: string): boolean {
  return muscleDissectionLayer(id, stem) === "superficial";
}

/** Deep anatomically, but shown in the default ("поверхневі") view so
 *  a region is not left empty. Extraocular: orbits. Popliteus and
 *  plantaris: official packed meshes that sit in the popliteal fossa;
 *  without them the muscle-only side view reads as a C-shaped hole
 *  between the thigh and the calf (shots 249 / 327). Pelvic outlet
 *  (external anal sphincter, levator ani parts, coccygeus): the floor
 *  of the cleft between the glutei; without them the muscle-only back
 *  view saw the floor through the perineum. Iliopsoas (iliacus, psoas
 *  major): floor of the femoral triangle, labelled in OpenStax CNX
 *  fig. 1105's anterior view; without it the groin read as black
 *  triangles. Adductor magnus: the posterior thigh strip between
 *  gracilis and the hamstrings under gluteus maximus. Multifidus: its
 *  sacral part fills the dorsal sacral groove between the gluteal
 *  origins (Gray's 42e; BP3D FMA22879); without it the muscle-only back
 *  view showed the bare sacrum between the glutei. All official
 *  packed meshes; they stay classified as deep. */
export const DEFAULT_VIEW_DEEP_STEMS = new Set<string>([
  "extraocular",
  "popliteus",
  "plantaris",
  "external_anal_sphincter",
  "iliococcygeus",
  "pubococcygeus",
  "puborectalis",
  "coccygeus",
  "iliacus",
  "psoas_major",
  "adductor_magnus",
  "multifidus",
]);

export function isDefaultMuscleVisible(id: string, stem?: string): boolean {
  const key = muscleStemKey(id, stem);
  if (DEFAULT_VIEW_DEEP_STEMS.has(key)) return true;
  return isSuperficialDissection(id, stem);
}

export const SUPERFICIAL_DISSECTION_STEMS = SUPERFICIAL_STEMS;
