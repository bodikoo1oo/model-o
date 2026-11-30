/** Measured drivers for the schematic rig. Placement that is not in the table is marked schematic. */

export const DELEVA_STATURE_MM = 1735;
/** de Leva 1996 female sample mass. Not the mass of this mannequin. */
export const DELEVA_MASS_KG = 61.9;

export type SegId = "head" | "up" | "mid" | "pelvis" | "uarm" | "farm" | "hand" | "thigh" | "shank" | "foot";

export type SegmentRow = {
  id: SegId;
  slot: string;
  label: string;
  lengthMm: number;
  massPct: number;
  /** Percent of length from the proximal end. Head proximal = vertex. Trunk proximal = cranial. */
  comPct: number;
  /** Radii of gyration about the COM, percent of segment length. Not girths. */
  rLong: number;
  rSag: number;
  rTrans: number;
};

export const SEGMENTS: SegmentRow[] = [
  { id: "head", slot: "len_head", label: "Голова", lengthMm: 200.2, massPct: 6.68, comPct: 58.94, rLong: 31.8, rSag: 33.0, rTrans: 35.9 },
  { id: "up", slot: "len_torso_up", label: "Верхній тулуб", lengthMm: 142.5, massPct: 15.45, comPct: 20.77, rLong: 71.8, rSag: 74.6, rTrans: 50.2 },
  { id: "mid", slot: "len_torso_mid", label: "Середній тулуб", lengthMm: 205.3, massPct: 14.65, comPct: 45.12, rLong: 41.5, rSag: 43.3, rTrans: 35.4 },
  { id: "pelvis", slot: "len_pelvis", label: "Таз", lengthMm: 181.5, massPct: 12.47, comPct: 49.2, rLong: 44.4, rSag: 43.3, rTrans: 40.2 },
  { id: "uarm", slot: "len_upper_arm", label: "Плече", lengthMm: 275.1, massPct: 2.55, comPct: 57.54, rLong: 14.8, rSag: 27.8, rTrans: 26.0 },
  { id: "farm", slot: "len_forearm", label: "Передпліччя", lengthMm: 264.3, massPct: 1.38, comPct: 45.59, rLong: 9.4, rSag: 26.1, rTrans: 25.7 },
  { id: "hand", slot: "len_hand", label: "Кисть", lengthMm: 78.0, massPct: 0.56, comPct: 74.74, rLong: 33.5, rSag: 53.1, rTrans: 45.4 },
  { id: "thigh", slot: "len_thigh", label: "Стегно", lengthMm: 368.5, massPct: 14.78, comPct: 36.12, rLong: 16.2, rSag: 36.9, rTrans: 36.4 },
  { id: "shank", slot: "len_shank", label: "Гомілка", lengthMm: 432.3, massPct: 4.81, comPct: 44.16, rLong: 9.3, rSag: 27.1, rTrans: 26.7 },
  { id: "foot", slot: "len_foot", label: "Стопа", lengthMm: 228.3, massPct: 1.29, comPct: 40.14, rLong: 13.9, rSag: 29.9, rTrans: 27.9 },
];

/** Solid-cylinder envelope from longitudinal gyration: k = R / sqrt(2). Derived, not a tape measure. */
export function envelopeRadius(lengthM: number, rLongPct: number): number {
  return lengthM * (rLongPct / 100) * Math.SQRT2;
}

export function statureScale(statureMm: number): number {
  return statureMm > 0 ? statureMm / DELEVA_STATURE_MM : 1;
}

/** ANSUR II women. Absolute mm, not scaled to the de Leva stature. Mean stature of that sample is 1628 mm.
 * biacromial / bideltoid / hip / bicristal / hand / foot / heel: project catalog, n=1985 (DP76A01).
 * chest / waist breadth and depth: public working data, n=1986, same survey (Gordon et al. 2014, NATICK/TR-15/007).
 * Chest depth is a surface (bust-inclusive) depth and is not a bony ribcage AP. */
export const BREADTH = {
  biacromialMm: 365.34,
  bideltoidMm: 450.34,
  hipMm: 353.83,
  bicristalMm: 273.31,
  chestMm: 269.33,
  waistMm: 299.89,
  handMm: 78.15,
  footMm: 92.71,
  heelMm: 67.16,
};
export const DEPTH = {
  chestMm: 247.40,
  waistMm: 213.03,
  /** ANSUR II women, public working data, n=1986, same file as chest/waist
   * depth (Gordon et al. 2014, NATICK/TR-15/007). Surface (soft-tissue)
   * buttocks depth, not a bony pelvis AP. */
  buttockMm: 232.93,
};

/** Tape circumferences, same sample. A circular section uses r = C / 2π. */
export const GIRTH = {
  headMm: 561.09,
  neckMm: 329.79,
  chestMm: 946.89,
  waistMm: 860.94,
  buttockMm: 1021.22,
  thighMm: 616.12,
  thighDistalMm: 400.67,
  calfMm: 373.25,
  ankleMm: 215.73,
  bicepsMm: 305.58,
  forearmMm: 264.08,
  wristMm: 154.79,
};

/** ANSUR II women, n=1985, derived mean of public CSV (DP76A01). */
export const ANSUR_STATURE_MM = 1628.43;
/** Same sample, derived mean body mass (DP76A01). P50 is 66.8 kg. */
export const ANSUR_MASS_KG = 67.75;
/** Defaults for this mannequin: ANSUR II female means, same sample as the girths. */
export const DEFAULT_STATURE_MM = ANSUR_STATURE_MM;
export const DEFAULT_MASS_KG = ANSUR_MASS_KG;
/** stature − cervicale. Head and neck together, not a neck length. */
export const HEAD_NECK_MM = 232.79;
export const PALM_MM = 108.69;
export const FOOT_LENGTH_MM = 246.28;
export const BALL_FOOT_MM = 182.04;
/** Height of the lateral malleolus above the floor. Not a sole thickness. */
export const MALLEOLUS_MM = 62.75;

/** Koh 2024, women, n=34, CT. Bone, not the soft heel. */
export const CALCANEUS = { lengthMm: 66.2, heightMm: 35.4, widthMm: 33.0 };
/** Kawamura 2026, women, n=30. Dorsum above the floor. */
export const DORSAL_ARCH_MM = 54.88;
/** Footprint hallux angle, healthy young women, n=40. */
export const HALLUX_ABD_DEG = 2.79;
/** Stewart 2026 meta-analysis, women. */
export const PATELLA = { widthMm: 39.2, heightMm: 37.48, thickMm: 19.41 };
/** Sanuki 2009, n=300. Areola diameter, nipple diameter, nipple projection. */
export const NAC = { areolaMm: 40, nippleMm: 13, projectionMm: 9 };
/** Straight distance between nipples. n=50. Not a vertical drop from the sternal notch. */
export const INTERNIPPLE_MM = 222;
/** ANSUR II women, public working data, n=1986, same file as chest breadth/depth
 * (Gordon et al. 2014, NATICK/TR-15/007). Chest height is the vertical
 * distance from the standing surface to the right chest (bust) point. */
export const CHEST_HEIGHT_MM = 1171.64;
/** ANSUR II women, public working data, n=1986, same file as DEPTH
 * (Gordon et al. 2014, NATICK/TR-15/007). Vertical distance from the
 * standing surface to the omphalion (waist) and to the posterior
 * buttocks prominence. */
export const WAIST_HEIGHT_OMPHALION_MM = 980.15;
export const BUTTOCK_HEIGHT_MM = 833.74;
/** ANSUR II women, public working data, n=1986, same file as DEPTH
 * (Gordon et al. 2014, NATICK/TR-15/007). Vertical distance from the
 * standing surface to the crotch and to the midpoint of the right
 * patella. Mid-thigh depth in tests uses the midpoint of these two. */
export const CROTCH_HEIGHT_MM = 782.32;
export const KNEE_HEIGHT_MIDPATELLA_MM = 449.05;
/** ANSUR II women, public working data, n=1986, same file as chest
 * breadth/depth (Gordon et al. 2014, NATICK/TR-15/007). The
 * interpupillarybreadth column is stored in tenths of a millimetre;
 * the mean is 61.71 mm (range 51.0–74.5 mm). */
export const ANSUR_IPD_MM = 61.71;
/** ANSUR II women, public working data, n=1986, same file as ANSUR_IPD_MM
 * (Gordon et al. 2014, NATICK/TR-15/007). Living (soft-tissue) means. */
export const ANSUR_HEAD = {
  breadthMm: 147.77,
  bizygomaticBreadthMm: 133.77,
  lengthMm: 189.82,
  mentonSellionMm: 113.10,
  circumferenceMm: 561.12,
  neckCircumferenceMm: 329.80,
  neckCircumferenceBaseMm: 371.16,
  tragionTopOfHeadMm: 126.48,
} as const;
/** Ghorpade 2026, women, n=60. Maximum length and mid-shaft circumference. */
export const CLAVICLE = { lengthMm: 139.12, midGirthMm: 32.45 };
/** Duangto 2020, women, n=114. Mediolateral elbow width. */
export const ELBOW_BREADTH_MM = 53.45;
/** Miyazaki 2026, women, n=20+20. Length and breadth. Upward rotation: Matsumura 2020, n=60, standing. */
export const SCAPULA = { lengthMm: 136.05, breadthMm: 88.68, upRotDeg: 11 };

/** Alam 2014, women, n=16. Bodies only; disc height is not in the table. */
export const LUMBAR: { id: string; h: number; w: number; d: number }[] = [
  { id: "L1", h: 23.9, w: 38.4, d: 27.7 },
  { id: "L2", h: 25.61, w: 39.5, d: 29.6 },
  { id: "L3", h: 27.05, w: 40.88, d: 30 },
  { id: "L4", h: 26.92, w: 43.43, d: 30 },
  { id: "L5", h: 26.72, w: 46.24, d: 31.5 },
];

/** Lee 2012, women, n=19 dry bones. Width is the inferior endplate, depth the upper AP. */
export const CERVICAL: { id: string; h: number; w: number; d: number }[] = [
  { id: "C3", h: 13.9, w: 20.8, d: 14.4 },
  { id: "C4", h: 12.8, w: 21.6, d: 15.1 },
  { id: "C5", h: 12.6, w: 22.9, d: 14.5 },
  { id: "C6", h: 13.1, w: 24.6, d: 15.6 },
  { id: "C7", h: 14.6, w: 27.3, d: 16.1 },
];

/** Grivas 2019, women, n=21. Height only. Width is not in that figure. */
export const THORACIC_LOW: { id: string; h: number }[] = [
  { id: "T9", h: 18.9 },
  { id: "T10", h: 20.3 },
  { id: "T11", h: 21.0 },
  { id: "T12", h: 22.2 },
];

/** Ujaddughe 2025, women, n=140. */
export const FEMUR_CONDYLE_MM = 74.73;
/** Tibial plateau width, women, n=32. */
export const TIBIA_PLATEAU_MM = 68.72;

/**
 * Pelvic pieces, women.
 * Turkish CT n=100 except inletAp, which is Yan 2026 MRI, nulliparous, n=27, height 161 cm.
 */
export const PELVIS_BONE = {
  inletMl: 133.46,
  inletAp: 133,
  sacrumW: 117.88,
  sacrumH: 116.64,
  s1W: 50.64,
  innominateH: 199.68,
  iliacAp: 154.22,
  ischialL: 97.53,
  pubicL: 99.9,
  symphysis: 32.72,
  acetabularH: 48.79,
  acetabularW: 47.45,
  subpubicDeg: 83.38,
};

/** Straight lengths. Attachments are placed so the resting distance matches the length; the points themselves are not from a scan. */
export const KNEE_LIGAMENTS: { id: string; label: string; lengthMm: number; note: string }[] = [
  { id: "ACL", label: "Передня хрестоподібна", lengthMm: 35.8, note: "Cone/Wang, МРТ, n=156, повне розгинання" },
  { id: "PCL", label: "Задня хрестоподібна", lengthMm: 36, note: "Peters 2022, n=1, донор 31 р" },
  { id: "MCL", label: "Медіальна обхідна", lengthMm: 103, note: "Peters 2022, n=1, донор 31 р" },
  { id: "LCL", label: "Латеральна обхідна", lengthMm: 62, note: "Peters 2022, n=1, той самий донор 31 р" },
];

/** Cadaver, n=8. Path direction is not imaged. */
export const ROUND_LIGAMENT_MM = 140;

/**
 * Toe rays. Neck widths: Yammine 2025 radiographs, women, n=240 feet (hallux valgus sample).
 * Phalanges: Indian women, n=27, AP radiograph. Hallux has no middle phalanx.
 * Soft diameter on the shell = foot breadth × neck / sum of necks.
 */
export const FOOT_RAYS: { id: string; neckMm: number; bones: number[]; mtMm: number }[] = [
  { id: "I", neckMm: 12.8, bones: [25.8, 20.8], mtMm: 55.5 },
  { id: "II", neckMm: 7.6, bones: [24.2, 9.3, 6.9], mtMm: 64.6 },
  { id: "III", neckMm: 6.6, bones: [22.6, 7.4, 6.3], mtMm: 62.5 },
  { id: "IV", neckMm: 6.6, bones: [20.9, 5.8, 5.3], mtMm: 63.8 },
  { id: "V", neckMm: 8.0, bones: [19.3, 5.1, 4.4], mtMm: 63.6 },
];

export function circRadiusM(circumferenceMm: number): number {
  return circumferenceMm / (2000 * Math.PI);
}

function ellipseCircMm(a: number, b: number): number {
  const h = ((a - b) / (a + b)) ** 2;
  return Math.PI * (a + b) * (1 + (3 * h) / (10 + Math.sqrt(4 - 3 * h)));
}

/** Other semi-axis (mm) so an ellipse of width `widthMm` matches a tape circumference. */
export function ellipseDepthMm(widthMm: number, circumferenceMm: number): number {
  const a = Math.max(widthMm / 2, 1);
  let lo = 1;
  let hi = Math.max(a, circumferenceMm / 2);
  if (ellipseCircMm(a, a) < circumferenceMm) lo = a;
  for (let i = 0; i < 28; i++) {
    const mid = (lo + hi) / 2;
    if (ellipseCircMm(a, mid) > circumferenceMm) hi = mid;
    else lo = mid;
  }
  return (lo + hi) / 2;
}

/** Bottom of each trunk segment in the trunk_model_spec_v2 Z axis (mm, unscaled). */
export const TRUNK_Z0 = {
  pelvis: -115,
  torso_mid: -115 + 181.5,
  torso_up: -115 + 181.5 + 205.3,
} as const;

export type TrunkSeg = keyof typeof TRUNK_Z0;

export type MusclePoint = { seg: TrunkSeg; ant: number; left: number; up: number };

export type MuscleLine = { id: string; points: MusclePoint[] };

function pt(seg: TrunkSeg, raw: string): MusclePoint {
  const [ant, left, up] = raw.split(";").map(Number);
  return { seg, ant, left, up };
}

/** trunk_model_spec_v2. X anterior, Y left, Z up — read off the coordinates, not a second paper. */
export const MUSCLES: MuscleLine[] = [
  { id: "RA_PU_r", points: [pt("pelvis", "68.1;-16.0;-115.0"), pt("torso_up", "99.6;-51.7;255.0")] },
  { id: "RA_PU_l", points: [pt("pelvis", "68.1;16.0;-115.0"), pt("torso_up", "99.6;51.7;255.0")] },
  { id: "IL_PM_r", points: [pt("pelvis", "-54.4;-66.6;14.8"), pt("torso_mid", "-44.5;-55.5;112.3"), pt("torso_mid", "-49.7;-56.0;124.5")] },
  { id: "IL_PM_l", points: [pt("pelvis", "-54.4;66.6;14.8"), pt("torso_mid", "-44.5;55.5;112.3"), pt("torso_mid", "-49.7;56.0;124.5")] },
  { id: "IL_PU_r", points: [pt("pelvis", "-50.3;-67.2;18.1"), pt("torso_mid", "-76.4;-69.7;134.3"), pt("torso_up", "-110.2;-71.2;220.7"), pt("torso_up", "-107.7;-72.4;246.7")] },
  { id: "IL_PU_l", points: [pt("pelvis", "-50.3;67.2;18.1"), pt("torso_mid", "-76.4;69.7;134.3"), pt("torso_up", "-110.2;71.2;220.7"), pt("torso_up", "-107.7;72.4;246.7")] },
  { id: "LT_MU_r", points: [pt("torso_mid", "-55.9;-5.2;80.7"), pt("torso_mid", "-60.4;-5.7;101.1"), pt("torso_up", "-84.8;-35.9;403.7")] },
  { id: "LT_MU_l", points: [pt("torso_mid", "-55.9;5.2;80.7"), pt("torso_mid", "-60.4;5.7;101.1"), pt("torso_up", "-84.8;35.9;403.7")] },
  { id: "LT_PU_r", points: [pt("pelvis", "-68.2;-4.0;-18.8"), pt("pelvis", "-49.3;-11.8;40.2"), pt("torso_mid", "-56.9;-22.5;100.8"), pt("torso_up", "-108.9;-47.3;267.9")] },
  { id: "LT_PU_l", points: [pt("pelvis", "-68.2;4.0;-18.8"), pt("pelvis", "-49.3;11.8;40.2"), pt("torso_mid", "-56.9;22.5;100.8"), pt("torso_up", "-108.9;47.3;267.9")] },
  { id: "LT_PM_r", points: [pt("pelvis", "-75.5;-45.6;-20.2"), pt("pelvis", "-64.4;-46.7;21.7"), pt("torso_mid", "-43.7;-33.6;91.6"), pt("torso_mid", "-60.2;-36.4;144.4")] },
  { id: "LT_PM_l", points: [pt("pelvis", "-75.5;45.6;-20.2"), pt("pelvis", "-64.4;46.7;21.7"), pt("torso_mid", "-43.7;33.6;91.6"), pt("torso_mid", "-60.2;36.4;144.4")] },
  { id: "QL_PM_r", points: [pt("pelvis", "-18.4;-78.1;36.5"), pt("torso_mid", "-45.1;-39.3;119.4")] },
  { id: "QL_PM_l", points: [pt("pelvis", "-18.4;78.1;36.5"), pt("torso_mid", "-45.1;39.3;119.4")] },
  { id: "MF_PM_r", points: [pt("pelvis", "-59.8;-37.6;2.0"), pt("torso_mid", "-55.9;-4.7;80.1")] },
  { id: "MF_PM_l", points: [pt("pelvis", "-59.8;37.6;2.0"), pt("torso_mid", "-55.9;4.7;80.1")] },
  { id: "EO_PU_r", points: [pt("pelvis", "84.9;-51.0;92.3"), pt("torso_up", "63.8;-140.4;165.1")] },
  { id: "EO_PU_l", points: [pt("pelvis", "84.9;51.0;92.3"), pt("torso_up", "63.8;140.4;165.1")] },
  { id: "EO_PM_r", points: [pt("pelvis", "26.8;-146.5;37.9"), pt("torso_mid", "0.6;-149.5;134.7")] },
  { id: "EO_PM_l", points: [pt("pelvis", "26.8;146.5;37.9"), pt("torso_mid", "0.6;149.5;134.7")] },
  { id: "IO_PU_r", points: [pt("pelvis", "33.2;-132.3;35.8"), pt("torso_up", "57.5;-137.1;145.8")] },
  { id: "IO_PU_l", points: [pt("pelvis", "33.2;132.3;35.8"), pt("torso_up", "57.5;137.1;145.8")] },
  { id: "IO_PM_r", points: [pt("pelvis", "1.9;-97.3;39.9"), pt("torso_mid", "13.9;-126.8;126.3")] },
  { id: "IO_PM_l", points: [pt("pelvis", "1.9;97.3;39.9"), pt("torso_mid", "13.9;126.8;126.3")] },
];

export type OrganSpec = {
  id: string;
  ml: number;
  seg: "head" | "up" | "mid" | "pelvis";
  /** 0 at the bottom of the segment, 1 at the top. Schematic. */
  u: number;
  leftMm: number;
  antMm: number;
};

/** Volumes are measured. Lung figures are sums of TotalSegmentator lobes. Coordinates are a schematic seat, not a scan. */
export const ORGANS: OrganSpec[] = [
  { id: "brain", ml: 1281.3, seg: "head", u: 0.62, leftMm: 0, antMm: 8 },
  { id: "thyroid", ml: 8.2, seg: "up", u: 0.92, leftMm: 0, antMm: 18 },
  { id: "lung_l", ml: 939.8, seg: "up", u: 0.55, leftMm: 55, antMm: 5 },
  { id: "lung_r", ml: 1197.1, seg: "up", u: 0.55, leftMm: -55, antMm: 5 },
  { id: "heart", ml: 591.4, seg: "up", u: 0.28, leftMm: 12, antMm: 35 },
  { id: "liver", ml: 2171.1, seg: "mid", u: 0.55, leftMm: -40, antMm: 20 },
  { id: "spleen", ml: 171.7, seg: "mid", u: 0.62, leftMm: 70, antMm: -10 },
  { id: "kidney_l", ml: 204.7, seg: "mid", u: 0.48, leftMm: 55, antMm: -35 },
  { id: "kidney_r", ml: 154.6, seg: "mid", u: 0.42, leftMm: -55, antMm: -35 },
  { id: "pancreas", ml: 68.9, seg: "mid", u: 0.58, leftMm: 10, antMm: 5 },
  { id: "bladder", ml: 45, seg: "pelvis", u: 0.35, leftMm: 0, antMm: 25 },
  { id: "glute_l", ml: 611.7, seg: "pelvis", u: 0.45, leftMm: 70, antMm: -55 },
  { id: "glute_r", ml: 626.5, seg: "pelvis", u: 0.45, leftMm: -70, antMm: -55 },
];

/** SA white women, dry bone, n=50. Metacarpal then phalanges, mm. Fan across the palm is schematic. */
export const DIGITS: { id: string; bones: number[]; across: number }[] = [
  { id: "I", bones: [42.64, 28.32, 21.07], across: -1 },
  { id: "II", bones: [64.3, 38.37, 22.68, 16.26], across: -0.55 },
  { id: "III", bones: [61.9, 42.34, 27.4, 17.31], across: -0.18 },
  { id: "IV", bones: [54.6, 39.55, 26.11, 17.3], across: 0.18 },
  { id: "V", bones: [51.1, 30.54, 18.68, 15.44], across: 0.55 },
];

export const FOLLICLE_MM: { day: number; mm: number }[] = [
  { day: -11, mm: 7.0 },
  { day: -10, mm: 7.4 },
  { day: -9, mm: 8.0 },
  { day: -8, mm: 8.9 },
  { day: -7, mm: 10.1 },
  { day: -6, mm: 11.2 },
  { day: -5, mm: 12.7 },
  { day: -4, mm: 14.4 },
  { day: -3, mm: 16.1 },
  { day: -2, mm: 17.6 },
  { day: -1, mm: 19.3 },
  { day: 0, mm: 21.5 },
];

export function follicleMm(day: number): number {
  return FOLLICLE_MM.reduce((best, row) => (Math.abs(row.day - day) < Math.abs(best.day - day) ? row : best)).mm;
}

export function breastScale(mensesDay: number): number {
  if (mensesDay <= 5) return 1;
  if (mensesDay >= 13 && mensesDay <= 15) return 0.945;
  if (mensesDay >= 26) return 1.081;
  return 1;
}

export function uterusMl(mensesDay: number): number {
  return mensesDay <= 14 ? 31.4 : 38.3;
}

/** Windows with a stated day range only. Mid 6.30 has no day window in the source. */
export function ovaryMl(mensesDay: number): number {
  if (mensesDay >= 2 && mensesDay <= 5) return 6.43;
  if (mensesDay >= 12 && mensesDay <= 16) return 7.28;
  if (mensesDay >= 20 && mensesDay <= 24) return 7.67;
  return 6.3;
}

export function sphereRadiusM(ml: number): number {
  return Math.cbrt((3 * ml) / (4 * Math.PI)) / 100;
}

/** I = m k² about the segment COM. k = (percent/100) · length. */
export function inertiaAboutCom(lengthM: number, massKg: number, radiusPct: number): number {
  const k = lengthM * (radiusPct / 100);
  return massKg * k * k;
}

export type LevelId = "L3" | "T12" | "J1" | "J2";

/** Vertebral centroids in the same trunk frame as the muscle paths. */
export const LEVELS: { id: LevelId; ant: number; left: number; up: number }[] = [
  { id: "L3", ant: 4.9, left: 0, up: 82.5 },
  { id: "T12", ant: -29.7, left: 0, up: 164.6 },
  { id: "J1", ant: 9.6, left: 0, up: 67 },
  { id: "J2", ant: -47, left: 0, up: 262 },
];

export type MuscleArm = { level: LevelId; flexMm: number; latMm: number };

export type MusclePhys = {
  id: string;
  label: string;
  f0: number;
  lopt: number;
  penn: number;
  arms: MuscleArm[];
};

function arms(rows: [LevelId, number, number][]): MuscleArm[] {
  return rows.map(([level, flexMm, latMm]) => ({ level, flexMm, latMm }));
}

/** Right-side fascicles. F0 and pennation from trunk_model_spec_v2. Moment arms from the level table. */
export const MUSCLE_PHYS: MusclePhys[] = [
  { id: "RA_PU", label: "Прямий живота", f0: 171, lopt: 289.8, penn: 0, arms: arms([["L3", 79.4, 34.8], ["T12", 120.6, 42.6], ["J1", 73.4, 33.3], ["J2", 146, 51.9]]) },
  { id: "IL_PM", label: "Клубово-реберний, низ", f0: 244, lopt: 53.1, penn: 13.8, arms: arms([["L3", -51.8, 58.2], ["J1", -58, 59.9]]) },
  { id: "IL_PU", label: "Клубово-реберний, верх", f0: 95, lopt: 130, penn: 13.8, arms: arms([["L3", -68, 66.9], ["T12", -54.5, 65.4], ["J1", -69.2, 66.5], ["J2", -73.9, 67]]) },
  { id: "LT_MU", label: "Найдовший, верх", f0: 49, lopt: 102.6, penn: 12.6, arms: arms([["L3", -59.7, 5.1], ["T12", -35.6, 12], ["J2", -26.2, 21.6]]) },
  { id: "LT_PU", label: "Найдовший, через тулуб", f0: 227, lopt: 110.5, penn: 12.6, arms: arms([["L3", -58.2, 18.8], ["T12", -44.5, 30.2], ["J1", -60.9, 16.2], ["J2", -56.8, 43.9]]) },
  { id: "LT_PM", label: "Найдовший, низ", f0: 198, lopt: 74.4, penn: 12.6, arms: arms([["L3", -48.4, 33.3], ["J1", -57.2, 36.1]]) },
  { id: "QL_PM", label: "Квадратний попереку", f0: 97, lopt: 63.3, penn: 7.4, arms: arms([["L3", -33.1, 49.2], ["J1", -32.9, 55.5]]) },
  { id: "MF_PM", label: "Багатороздільний", f0: 282, lopt: 73.3, penn: 0, arms: arms([["J1", -60.9, 9.4]]) },
  { id: "EO_PU", label: "Зовнішній косий, верх", f0: 274, lopt: 146, penn: 0, arms: arms([["T12", 58.2, 86.9], ["J1", 51.3, 12.4], ["J2", 51.4, 161.1]]) },
  { id: "EO_PM", label: "Зовнішній косий, низ", f0: 203, lopt: 146, penn: 0, arms: arms([["L3", 9.5, 142.7], ["J1", 9, 142.2]]) },
  { id: "IO_PU", label: "Внутрішній косий, верх", f0: 74, lopt: 78, penn: 0, arms: arms([["L3", 37.7, 131.1], ["J1", 29.7, 130.4], ["J2", 127, 138.7]]) },
  { id: "IO_PM", label: "Внутрішній косий, низ", f0: 122, lopt: 78, penn: 0, arms: arms([["L3", 2.7, 105], ["J1", -3.7, 100]]) },
];

/** Tendon force at optimal length and full activation: F0 · cos(pennation). */
export function tendonForceN(muscle: MusclePhys): number {
  return muscle.f0 * Math.cos((muscle.penn * Math.PI) / 180);
}

/** Flexion moment of one side. Positive = flexor. Not recomputed from the pose. */
export function flexTorqueNm(muscle: MusclePhys, level: LevelId): number | null {
  const arm = muscle.arms.find((item) => item.level === level);
  if (!arm) return null;
  return (tendonForceN(muscle) * arm.flexMm) / 1000;
}

