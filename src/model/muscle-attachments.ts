/**
 * Conventional textbook origin / insertion bones for packed muscles.
 *
 * These are qualitative attachments from standard myology (Gray's Anatomy;
 * Moore, Clinically Oriented Anatomy). They are not measured sites and no
 * millimetre offsets are invented. They are used only to check that a
 * packed belly comes near the named bones.
 *
 * Each entry is a list of AND-groups; within a group any listed bone name
 * fragment is sufficient (OR). Side is added by the test from the mesh id.
 *
 * The gastrocnemius and soleus bellies still stop short of the calcaneus;
 * the calcaneal (Achilles) tendon is a separate packed mesh and is checked
 * at its insertion. The bellies are checked at their origins only.
 */
export type AttachmentGroup = string[];

export type MuscleAttachment = {
  catalogId: string;
  origins: AttachmentGroup[];
  insertions: AttachmentGroup[];
  source: string;
};

export const TEXTBOOK_ATTACHMENT_SOURCE =
  "Conventional textbook attachments (Gray's Anatomy; Moore, Clinically Oriented Anatomy). Not measured sites; no millimetre offsets are invented.";

export const MUSCLE_ATTACHMENTS: MuscleAttachment[] = [
  { catalogId: "gluteus_maximus", origins: [["hip bone"], ["sacrum"]], insertions: [["femur"]], source: TEXTBOOK_ATTACHMENT_SOURCE },
  { catalogId: "gluteus_medius", origins: [["hip bone"]], insertions: [["femur"]], source: TEXTBOOK_ATTACHMENT_SOURCE },
  { catalogId: "rectus_femoris", origins: [["hip bone"]], insertions: [["patella", "tibia"]], source: TEXTBOOK_ATTACHMENT_SOURCE },
  { catalogId: "vastus_lateralis", origins: [["femur"]], insertions: [["patella", "tibia"]], source: TEXTBOOK_ATTACHMENT_SOURCE },
  { catalogId: "vastus_medialis", origins: [["femur"]], insertions: [["patella", "tibia"]], source: TEXTBOOK_ATTACHMENT_SOURCE },
  { catalogId: "biceps_femoris_lh", origins: [["hip bone"]], insertions: [["fibula"]], source: TEXTBOOK_ATTACHMENT_SOURCE },
  { catalogId: "biceps_femoris_sh", origins: [["femur"]], insertions: [["fibula"]], source: TEXTBOOK_ATTACHMENT_SOURCE },
  // Achilles is packed separately; the bellies still do not include the tendon.
  { catalogId: "gastrocnemius_medial", origins: [["femur"]], insertions: [], source: TEXTBOOK_ATTACHMENT_SOURCE },
  { catalogId: "gastrocnemius_lateral", origins: [["femur"]], insertions: [], source: TEXTBOOK_ATTACHMENT_SOURCE },
  { catalogId: "soleus", origins: [["tibia", "fibula"]], insertions: [], source: TEXTBOOK_ATTACHMENT_SOURCE },
  { catalogId: "calcaneal_tendon", origins: [], insertions: [["calcaneus"]], source: TEXTBOOK_ATTACHMENT_SOURCE },
  { catalogId: "latissimus_dorsi", origins: [["hip bone", "rib", "thoracic vertebra", "scapula"]], insertions: [["humerus"]], source: TEXTBOOK_ATTACHMENT_SOURCE },
  { catalogId: "rectus_abdominis", origins: [["hip bone"]], insertions: [["sternum", "rib"]], source: TEXTBOOK_ATTACHMENT_SOURCE },
  { catalogId: "transversus_abdominis", origins: [["hip bone", "rib"]], insertions: [["hip bone"]], source: TEXTBOOK_ATTACHMENT_SOURCE },
  { catalogId: "internal_oblique", origins: [["hip bone"]], insertions: [["rib", "hip bone"]], source: TEXTBOOK_ATTACHMENT_SOURCE },
  { catalogId: "quadratus_lumborum", origins: [["hip bone"]], insertions: [["rib", "lumbar"]], source: TEXTBOOK_ATTACHMENT_SOURCE },
  { catalogId: "multifidus", origins: [["sacrum", "lumbar", "thoracic vertebra"]], insertions: [["cervical", "thoracic vertebra", "lumbar"]], source: TEXTBOOK_ATTACHMENT_SOURCE },
  { catalogId: "masseter", origins: [["zygomatic"]], insertions: [["mandible"]], source: TEXTBOOK_ATTACHMENT_SOURCE },
  { catalogId: "temporalis", origins: [["temporal"]], insertions: [["mandible"]], source: TEXTBOOK_ATTACHMENT_SOURCE },
  { catalogId: "medial_pterygoid", origins: [["sphenoid", "maxilla", "palatine"]], insertions: [["mandible"]], source: TEXTBOOK_ATTACHMENT_SOURCE },
  { catalogId: "lateral_pterygoid", origins: [["sphenoid"]], insertions: [["mandible"]], source: TEXTBOOK_ATTACHMENT_SOURCE },
  { catalogId: "buccinator", origins: [["maxilla", "mandible"]], insertions: [], source: TEXTBOOK_ATTACHMENT_SOURCE },
  { catalogId: "zygomaticus_major", origins: [["zygomatic"]], insertions: [], source: TEXTBOOK_ATTACHMENT_SOURCE },
  { catalogId: "mentalis", origins: [["mandible"]], insertions: [], source: TEXTBOOK_ATTACHMENT_SOURCE },
  { catalogId: "tibialis_anterior", origins: [["tibia"]], insertions: [["medial cuneiform", "first metatarsal"]], source: TEXTBOOK_ATTACHMENT_SOURCE },
  { catalogId: "deltoid", origins: [["clavicle", "scapula"]], insertions: [["humerus"]], source: TEXTBOOK_ATTACHMENT_SOURCE },
  { catalogId: "biceps_brachii", origins: [["scapula"]], insertions: [["radius"]], source: TEXTBOOK_ATTACHMENT_SOURCE },
  { catalogId: "triceps_brachii", origins: [["scapula", "humerus"]], insertions: [["ulna"]], source: TEXTBOOK_ATTACHMENT_SOURCE },
  { catalogId: "pectoralis_major", origins: [["clavicle"], ["sternum"]], insertions: [["humerus"]], source: TEXTBOOK_ATTACHMENT_SOURCE },
  { catalogId: "trapezius", origins: [["occipital", "cervical", "thoracic vertebra"]], insertions: [["scapula", "clavicle"]], source: TEXTBOOK_ATTACHMENT_SOURCE },
  { catalogId: "sternocleidomastoid", origins: [["sternum", "clavicle"]], insertions: [["temporal"]], source: TEXTBOOK_ATTACHMENT_SOURCE },
  { catalogId: "external_oblique", origins: [["rib"]], insertions: [["hip bone"]], source: TEXTBOOK_ATTACHMENT_SOURCE },
];

/** Engineering cap: 99% meshes often stop short of a thin tendon. */
export const ATTACHMENT_NEAR_M = 0.04;
