/**
 * Limb muscle architecture for the catalog and physics panel.
 * Lengths and PCSA only — no path coordinates (none were in the research dump).
 *
 * Lower limb belly length and optimal fibre length: Charles 2019 PLoS One
 * (DP32L02), MRI+DTI, women n=5, age 23–35, right limb, mean (SD).
 * Lower limb PCSA and pennation: Ward 2009, cadaver, mixed 9 men / 12 women,
 * age 83±9, sexes pooled (gaps_registry / DP3M01). Lm/Lf from Ward are used
 * only when Charles has no row for that muscle, and are flagged mixed.
 *
 * Upper limb: MRI muscle volumes only, Vidt 2012 (UL1_src15), women n=8,
 * mean age 74.4 y, stature 161.9 cm. Female-only PCSA and fibre lengths were
 * not tabulated in the dump, so those fields stay empty.
 *
 * No specific tension was applied to invent F0.
 */

export type LimbRegion = "lower" | "upper";

export type LimbMuscle = {
  id: string;
  label: string;
  region: LimbRegion;
  /** Anatomical / belly length, mm. */
  lengthMm?: number;
  lengthSdMm?: number;
  /** Optimal fibre length, mm. */
  loptMm?: number;
  loptSdMm?: number;
  pcsaCm2?: number;
  pennDeg?: number;
  /** MRI volume, ml (numerically cm³). */
  volumeMl?: number;
  volumeSdMl?: number;
  lengthSource?: string;
  loptSource?: string;
  pcsaSource?: string;
  volumeSource?: string;
  sex: "F" | "mixed";
  note: string;
};

const WARD = "Ward 2009, труп, 9Ч/12Ж, вік 83±9, статі зведені";
const CHARLES = "Charles 2019, МРТ+DTI, жінки n=5, 23–35 р., права нога";
const VIDT = "Vidt 2012, МРТ, жінки n=8, 74.4 р., зріст 161.9 см";

export const LIMB_MUSCLES: LimbMuscle[] = [
  { id: "adductor_magnus", label: "Привідний великий", region: "lower", lengthMm: 304, lengthSdMm: 36, lengthSource: CHARLES, loptMm: 202, loptSdMm: 80, loptSource: CHARLES, pcsaCm2: 20.5, pennDeg: 15.5, pcsaSource: WARD, sex: "F", note: "довжина й Lopt — жінки, Charles 2019 · PCSA й пір’я — Ward, змішана стать, n=17" },
  { id: "adductor_longus", label: "Привідний довгий", region: "lower", lengthMm: 204, lengthSdMm: 20, lengthSource: CHARLES, loptMm: 110, loptSdMm: 43, loptSource: CHARLES, pcsaCm2: 6.5, pennDeg: 7.1, pcsaSource: WARD, sex: "F", note: "довжина й Lopt — жінки, Charles 2019 · PCSA й пір’я — Ward, змішана стать, n=20" },
  { id: "adductor_brevis", label: "Привідний короткий", region: "lower", lengthMm: 153, lengthSdMm: 42, lengthSource: CHARLES, loptMm: 69, loptSdMm: 26, loptSource: CHARLES, pcsaCm2: 5.0, pennDeg: 6.1, pcsaSource: WARD, sex: "F", note: "довжина й Lopt — жінки, Charles 2019 · PCSA й пір’я — Ward, змішана стать, n=19" },
  { id: "gracilis", label: "Ніжний", region: "lower", lengthMm: 327, lengthSdMm: 30, lengthSource: CHARLES, loptMm: 129, loptSdMm: 40, loptSource: CHARLES, pcsaCm2: 2.2, pennDeg: 8.2, pcsaSource: WARD, sex: "F", note: "довжина й Lopt — жінки, Charles 2019 · PCSA й пір’я — Ward, змішана стать, n=19" },
  { id: "semimembranosus", label: "Напівперетинчастий", region: "lower", lengthMm: 249, lengthSdMm: 19, lengthSource: CHARLES, loptMm: 144, loptSdMm: 38, loptSource: CHARLES, pcsaCm2: 18.4, pennDeg: 15.1, pcsaSource: WARD, sex: "F", note: "довжина й Lopt — жінки, Charles 2019 · PCSA й пір’я — Ward, змішана стать, n=19" },
  { id: "semitendinosus", label: "Напівсухожилковий", region: "lower", lengthMm: 312, lengthSdMm: 33, lengthSource: CHARLES, loptMm: 193, loptSdMm: 47, loptSource: CHARLES, pcsaCm2: 4.8, pennDeg: 12.9, pcsaSource: WARD, sex: "F", note: "довжина й Lopt — жінки, Charles 2019 · PCSA й пір’я — Ward, змішана стать, n=19" },
  { id: "biceps_femoris_lh", label: "Двоголовий стегна, довга", region: "lower", lengthMm: 255, lengthSdMm: 32, lengthSource: CHARLES, loptMm: 206, loptSdMm: 39, loptSource: CHARLES, pcsaCm2: 11.3, pennDeg: 11.6, pcsaSource: WARD, sex: "F", note: "довжина й Lopt — жінки, Charles 2019 · PCSA й пір’я — Ward, змішана стать, n=18" },
  { id: "biceps_femoris_sh", label: "Двоголовий стегна, коротка", region: "lower", lengthMm: 260, lengthSdMm: 37, lengthSource: CHARLES, loptMm: 126, loptSdMm: 38, loptSource: CHARLES, pcsaCm2: 5.1, pennDeg: 12.3, pcsaSource: WARD, sex: "F", note: "довжина й Lopt — жінки, Charles 2019 · PCSA й пір’я — Ward, змішана стать, n=19" },
  { id: "popliteus", label: "Підколінний", region: "lower", lengthMm: 92, lengthSdMm: 24, lengthSource: CHARLES, loptMm: 74, loptSdMm: 17, loptSource: CHARLES, sex: "F", note: "довжина й Lopt — жінки, Charles 2019" },
  { id: "sartorius", label: "Кравецький", region: "lower", lengthMm: 465, lengthSdMm: 41, lengthSource: CHARLES, loptMm: 387, loptSdMm: 15, loptSource: CHARLES, pcsaCm2: 1.9, pennDeg: 1.3, pcsaSource: WARD, sex: "F", note: "довжина й Lopt — жінки, Charles 2019 · PCSA й пір’я — Ward, змішана стать, n=20" },
  { id: "rectus_femoris", label: "Прямий стегна", region: "lower", lengthMm: 298, lengthSdMm: 13, lengthSource: CHARLES, loptMm: 144, loptSdMm: 55, loptSource: CHARLES, pcsaCm2: 13.5, pennDeg: 13.9, pcsaSource: WARD, sex: "F", note: "довжина й Lopt — жінки, Charles 2019 · PCSA й пір’я — Ward, змішана стать, n=21" },
  { id: "vastus_lateralis", label: "Широкий бічний", region: "lower", lengthMm: 326, lengthSdMm: 23, lengthSource: CHARLES, loptMm: 202, loptSdMm: 49, loptSource: CHARLES, pcsaCm2: 35.1, pennDeg: 18.4, pcsaSource: WARD, sex: "F", note: "довжина й Lopt — жінки, Charles 2019 · PCSA й пір’я — Ward, змішана стать, n=19" },
  { id: "vastus_medialis", label: "Широкий присередній", region: "lower", lengthMm: 327, lengthSdMm: 12, lengthSource: CHARLES, loptMm: 165, loptSdMm: 42, loptSource: CHARLES, pcsaCm2: 20.6, pennDeg: 29.6, pcsaSource: WARD, sex: "F", note: "довжина й Lopt — жінки, Charles 2019 · PCSA й пір’я — Ward, змішана стать, n=19" },
  { id: "vastus_intermedius", label: "Широкий проміжний", region: "lower", lengthMm: 340, lengthSdMm: 19, lengthSource: CHARLES, loptMm: 187, loptSdMm: 47, loptSource: CHARLES, pcsaCm2: 16.7, pennDeg: 4.5, pcsaSource: WARD, sex: "F", note: "довжина й Lopt — жінки, Charles 2019 · PCSA й пір’я — Ward, змішана стать, n=20" },
  { id: "tibialis_anterior", label: "Передній великогомілковий", region: "lower", lengthMm: 268, lengthSdMm: 21, lengthSource: CHARLES, loptMm: 129, loptSdMm: 41, loptSource: CHARLES, pcsaCm2: 10.9, pennDeg: 9.6, pcsaSource: WARD, sex: "F", note: "довжина й Lopt — жінки, Charles 2019 · PCSA й пір’я — Ward, змішана стать, n=21" },
  { id: "extensor_digitorum_longus", label: "Довгий розгинач пальців", region: "lower", lengthMm: 329, lengthSdMm: 18, lengthSource: CHARLES, loptMm: 133, loptSdMm: 20, loptSource: CHARLES, pcsaCm2: 5.6, pennDeg: 10.8, pcsaSource: WARD, sex: "F", note: "довжина й Lopt — жінки, Charles 2019 · PCSA й пір’я — Ward, змішана стать, n=21" },
  { id: "extensor_hallucis_longus", label: "Довгий розгинач великого пальця", region: "lower", lengthMm: 230, lengthSdMm: 36, lengthSource: CHARLES, loptMm: 107, loptSdMm: 38, loptSource: CHARLES, pcsaCm2: 2.7, pennDeg: 9.4, pcsaSource: WARD, sex: "F", note: "довжина й Lopt — жінки, Charles 2019 · PCSA й пір’я — Ward, змішана стать, n=21" },
  { id: "gastrocnemius_medial", label: "Литковий присередній", region: "lower", lengthMm: 240, lengthSdMm: 18, lengthSource: CHARLES, loptMm: 99, loptSdMm: 27, loptSource: CHARLES, pcsaCm2: 21.1, pennDeg: 9.9, pcsaSource: WARD, sex: "F", note: "довжина й Lopt — жінки, Charles 2019 · PCSA й пір’я — Ward, змішана стать, n=20" },
  { id: "gastrocnemius_lateral", label: "Литковий бічний", region: "lower", lengthMm: 225, lengthSdMm: 48, lengthSource: CHARLES, loptMm: 107, loptSdMm: 36, loptSource: CHARLES, pcsaCm2: 9.7, pennDeg: 12.0, pcsaSource: WARD, sex: "F", note: "довжина й Lopt — жінки, Charles 2019 · PCSA й пір’я — Ward, змішана стать, n=20" },
  { id: "soleus", label: "Камбалоподібний", region: "lower", lengthMm: 331, lengthSdMm: 28, lengthSource: CHARLES, loptMm: 157, loptSdMm: 39, loptSource: CHARLES, pcsaCm2: 51.8, pennDeg: 28.3, pcsaSource: WARD, sex: "F", note: "довжина й Lopt — жінки, Charles 2019 · PCSA й пір’я — Ward, змішана стать, n=19" },
  { id: "psoas", label: "Поперековий", region: "lower", lengthMm: 242.5, lengthSource: WARD, loptMm: 116.9, loptSource: WARD, pcsaCm2: 7.7, pennDeg: 10.6, pcsaSource: WARD, sex: "mixed", note: "довжина Lm і Lf — Ward, змішана стать, n=19 · PCSA й пір’я — Ward, змішана стать, n=19" },
  { id: "iliacus", label: "Клубовий", region: "lower", lengthMm: 206.1, lengthSource: WARD, loptMm: 106.6, loptSource: WARD, pcsaCm2: 9.9, pennDeg: 14.3, pcsaSource: WARD, sex: "mixed", note: "довжина Lm і Lf — Ward, змішана стать, n=21 · PCSA й пір’я — Ward, змішана стать, n=21" },
  { id: "gluteus_maximus", label: "Великий сідничний", region: "lower", lengthMm: 269.5, lengthSource: WARD, loptMm: 156.9, loptSource: WARD, pcsaCm2: 33.4, pennDeg: 21.9, pcsaSource: WARD, sex: "mixed", note: "довжина Lm і Lf — Ward, змішана стать, n=18 · PCSA й пір’я — Ward, змішана стать, n=18" },
  { id: "gluteus_medius", label: "Середній сідничний", region: "lower", lengthMm: 199.9, lengthSource: WARD, loptMm: 73.3, loptSource: WARD, pcsaCm2: 33.8, pennDeg: 20.5, pcsaSource: WARD, sex: "mixed", note: "довжина Lm і Lf — Ward, змішана стать, n=16 · PCSA й пір’я — Ward, змішана стать, n=16" },
  { id: "peroneus_longus", label: "Довгий малогомілковий", region: "lower", lengthMm: 270.8, lengthSource: WARD, loptMm: 50.8, loptSource: WARD, pcsaCm2: 10.4, pennDeg: 14.1, pcsaSource: WARD, sex: "mixed", note: "довжина Lm і Lf — Ward, змішана стать, n=19 · PCSA й пір’я — Ward, змішана стать, n=19" },
  { id: "peroneus_brevis", label: "Короткий малогомілковий", region: "lower", lengthMm: 237.5, lengthSource: WARD, loptMm: 45.4, loptSource: WARD, pcsaCm2: 4.9, pennDeg: 11.5, pcsaSource: WARD, sex: "mixed", note: "довжина Lm і Lf — Ward, змішана стать, n=20 · PCSA й пір’я — Ward, змішана стать, n=20" },
  { id: "flexor_hallucis_longus", label: "Довгий згинач великого пальця", region: "lower", lengthMm: 268.8, lengthSource: WARD, loptMm: 52.7, loptSource: WARD, pcsaCm2: 6.9, pennDeg: 16.9, pcsaSource: WARD, sex: "mixed", note: "довжина Lm і Lf — Ward, змішана стать, n=19 · PCSA й пір’я — Ward, змішана стать, n=19" },
  { id: "flexor_digitorum_longus", label: "Довгий згинач пальців", region: "lower", lengthMm: 273.3, lengthSource: WARD, loptMm: 44.6, loptSource: WARD, pcsaCm2: 4.4, pennDeg: 13.6, pcsaSource: WARD, sex: "mixed", note: "довжина Lm і Lf — Ward, змішана стать, n=19 · PCSA й пір’я — Ward, змішана стать, n=19" },
  { id: "tibialis_posterior", label: "Задній великогомілковий", region: "lower", lengthMm: 310.3, lengthSource: WARD, loptMm: 37.8, loptSource: WARD, pcsaCm2: 14.4, pennDeg: 13.7, pcsaSource: WARD, sex: "mixed", note: "довжина Lm і Lf — Ward, змішана стать, n=20 · PCSA й пір’я — Ward, змішана стать, n=20" },

  // Upper limb: volumes only (no female PCSA / fibre length in the dump).
  { id: "deltoid", label: "Дельтоподібний", region: "upper", volumeMl: 243.2, volumeSdMl: 47.2, volumeSource: VIDT, sex: "F", note: "Лише об’єм МРТ; PCSA й довжина волокна в жіночій вибірці не зведені" },
  { id: "infraspinatus", label: "Підостьовий", region: "upper", volumeMl: 80.7, volumeSdMl: 11.5, volumeSource: VIDT, sex: "F", note: "Лише об’єм МРТ; PCSA й довжина волокна в жіночій вибірці не зведені" },
  { id: "subscapularis", label: "Підлопатковий", region: "upper", volumeMl: 77.8, volumeSdMl: 16.1, volumeSource: VIDT, sex: "F", note: "Лише об’єм МРТ; PCSA й довжина волокна в жіночій вибірці не зведені" },
  { id: "supraspinatus", label: "Надостьовий", region: "upper", volumeMl: 29.5, volumeSdMl: 6.3, volumeSource: VIDT, sex: "F", note: "Лише об’єм МРТ; PCSA й довжина волокна в жіночій вибірці не зведені" },
  { id: "teres_minor", label: "Малий круглий", region: "upper", volumeMl: 18.1, volumeSdMl: 4.3, volumeSource: VIDT, sex: "F", note: "Лише об’єм МРТ; PCSA й довжина волокна в жіночій вибірці не зведені" },
  { id: "teres_major", label: "Великий круглий", region: "upper", volumeMl: 26.8, volumeSdMl: 7.4, volumeSource: VIDT, sex: "F", note: "Лише об’єм МРТ; PCSA й довжина волокна в жіночій вибірці не зведені" },
  { id: "pectoralis_major", label: "Великий грудний", region: "upper", volumeMl: 129.5, volumeSdMl: 37.5, volumeSource: VIDT, sex: "F", note: "Лише об’єм МРТ; PCSA й довжина волокна в жіночій вибірці не зведені" },
  { id: "latissimus_dorsi", label: "Найширший спини", region: "upper", volumeMl: 197.1, volumeSource: VIDT, sex: "F", note: "Лише об’єм МРТ; PCSA й довжина волокна в жіночій вибірці не зведені" },
  { id: "coracobrachialis", label: "Дзьобо-плечовий", region: "upper", volumeMl: 11.2, volumeSource: VIDT, sex: "F", note: "Лише об’єм МРТ; PCSA й довжина волокна в жіночій вибірці не зведені" },
  { id: "biceps_brachii", label: "Двоголовий плеча", region: "upper", volumeMl: 97.9, volumeSdMl: 16.5, volumeSource: VIDT, sex: "F", note: "Лише об’єм МРТ; PCSA й довжина волокна в жіночій вибірці не зведені" },
  { id: "brachialis", label: "Плечовий", region: "upper", volumeMl: 78.9, volumeSdMl: 19.0, volumeSource: VIDT, sex: "F", note: "Лише об’єм МРТ; PCSA й довжина волокна в жіночій вибірці не зведені" },
  { id: "brachioradialis", label: "Плечопроменевий", region: "upper", volumeMl: 26.1, volumeSdMl: 6.8, volumeSource: VIDT, sex: "F", note: "Лише об’єм МРТ; PCSA й довжина волокна в жіночій вибірці не зведені" },
  { id: "triceps_brachii", label: "Триголовий плеча", region: "upper", volumeMl: 222.4, volumeSdMl: 34.6, volumeSource: VIDT, sex: "F", note: "Лише об’єм МРТ; PCSA й довжина волокна в жіночій вибірці не зведені" },
  { id: "anconeus", label: "Ліктьовий", region: "upper", volumeMl: 4.7, volumeSource: VIDT, sex: "F", note: "Лише об’єм МРТ; PCSA й довжина волокна в жіночій вибірці не зведені" },
  { id: "supinator", label: "Супінатор", region: "upper", volumeMl: 14.0, volumeSource: VIDT, sex: "F", note: "Лише об’єм МРТ; PCSA й довжина волокна в жіночій вибірці не зведені" },
  { id: "pronator_teres", label: "Круглий пронатор", region: "upper", volumeMl: 20.4, volumeSource: VIDT, sex: "F", note: "Лише об’єм МРТ; PCSA й довжина волокна в жіночій вибірці не зведені" },
  { id: "pronator_quadratus", label: "Квадратний пронатор", region: "upper", volumeMl: 4.3, volumeSource: VIDT, sex: "F", note: "Лише об’єм МРТ; PCSA й довжина волокна в жіночій вибірці не зведені" },
  { id: "fcr", label: "Променевий згинач зап’ястка", region: "upper", volumeMl: 34.1, volumeSource: VIDT, sex: "F", note: "Лише об’єм МРТ; PCSA й довжина волокна в жіночій вибірці не зведені" },
  { id: "fcu", label: "Ліктьовий згинач зап’ястка", region: "upper", volumeMl: 27.8, volumeSource: VIDT, sex: "F", note: "Лише об’єм МРТ; PCSA й довжина волокна в жіночій вибірці не зведені" },
  { id: "ecrl_ecrb", label: "Променеві розгиначі зап’ястка (ECRL+ECRB)", region: "upper", volumeMl: 38.1, volumeSource: VIDT, sex: "F", note: "Лише об’єм МРТ; PCSA й довжина волокна в жіночій вибірці не зведені" },
];

