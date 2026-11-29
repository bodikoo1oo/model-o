export type ExtraLigament = {
  id: string;
  label: string;
  joint: "ankle" | "hip" | "shoulder" | "elbow";
  lengthMm: number;
  n: string;
  source: string;
  note: string;
  /** Linear stiffness, if a measured or published model-input value exists. */
  stiffnessNperMm?: number;
  stiffnessSdNperMm?: number;
  stiffnessSource?: string;
  stiffnessNote?: string;
};

export const EXTRA_LIGAMENTS: ExtraLigament[] = [
  {
    id: "ATFL",
    label: "Передня таранно-малогомілкова",
    joint: "ankle",
    lengthMm: 18.57,
    n: "F; n=164 ankles (88 F)",
    source: "Yokoe 2021 Orthop J Sports Med PMC8607488 Table 3 (LL1S11)",
    note: "УЗ без навантаження, SD 1.49, діапазон 15.5–23.1, вік 24.0. Альтернатива: той самий зразок, передня шухляда 20.22 мм (SD 1.70); чоловіки без навантаження 20.41 (n=169); трупні середні по ROM 25.89–28.92 мм, стать не вказана, n=20 (Mok 2026, LL1S39); FE L 32.2 мм, стать n/a (GH20U15).",
    stiffnessNperMm: 14.18,
    stiffnessSdNperMm: 7.93,
    stiffnessSource: "Siegler 1988, via GH20U08 Table 1, n=20",
    stiffnessNote: "Стать у джерелі не вказана. Не FE-вхід, а вимір тканини. Довжина в цій роботі не та, що Yokoe.",
  },
  {
    id: "CFL",
    label: "П'ятково-малогомілкова",
    joint: "ankle",
    lengthMm: 37.1,
    n: "sex=NR; n=20?",
    source: "Mok 2026 J Anat PMC13140658 Table 3 (LL1S39)",
    note: "Жіночої вибірки немає. У CSV діапазон середніх по положеннях стопи 34.65–37.10 мм (тут верхня межа; натягнута в інверсії з тильним згинанням); абс. мін–макс 28.66–44.44. Альтернатива: FE довжина 41.3 мм, стать n/a (GH20U15, пара до ATFL 32.2).",
    stiffnessNperMm: 12.66,
    stiffnessSdNperMm: 4.29,
    stiffnessSource: "Siegler 1988, via GH20U08 Table 1, n=20",
    stiffnessNote: "Стать у джерелі не вказана. Не FE-вхід, а вимір тканини.",
  },
  {
    id: "TNL",
    label: "Великогомілково-човноподібна",
    joint: "ankle",
    lengthMm: 38.57,
    n: "sex=NR; n=7",
    source: "Lim 2025 Cureus PMC12038298 (LL1S12)",
    note: "Жіночої вибірки немає. Бальзамований труп, SD 3.58. Альтернатива: модельна L0 34.5 мм, стать невідома (Saatvedt 2026 Table S3, DP3M09).",
    stiffnessNperMm: 7.4,
    stiffnessSource: "Saatvedt 2026 Table S3 (DP3M09)",
    stiffnessNote: "Вхід моделі, стать невідома. L0 у тій таблиці 34.5 мм, не довжина Lim.",
  },
  {
    id: "TCL",
    label: "Великогомілково-п'яткова",
    joint: "ankle",
    lengthMm: 34.29,
    n: "sex=NR; n=7",
    source: "Lim 2025 Cureus PMC12038298 (LL1S12)",
    note: "Жіночої вибірки немає. SD 6.47. Альтернатива: європейський метааналіз 29.7 мм (згадано в тій самій примітці, n не подано); модельна L0 20.0 мм, стать невідома (DP3M09).",
    stiffnessNperMm: 12.7,
    stiffnessSource: "Saatvedt 2026 Table S3 (DP3M09)",
    stiffnessNote: "Вхід моделі, стать невідома. L0 у тій таблиці 20.0 мм, не довжина Lim.",
  },
  {
    id: "DATTL",
    label: "Передня глибока великогомілково-таранна",
    joint: "ankle",
    lengthMm: 20.29,
    n: "sex=NR; n=7",
    source: "Lim 2025 Cureus PMC12038298 (LL1S12)",
    note: "Жіночої вибірки немає. SD 2.31. Альтернатива: модельна L0 11.6 мм, стать невідома (DP3M09).",
    stiffnessNperMm: 22.0,
    stiffnessSource: "Saatvedt 2026 Table S3 (DP3M09)",
    stiffnessNote: "Вхід моделі, стать невідома. L0 у тій таблиці 11.6 мм, не довжина Lim.",
  },
  {
    id: "DPTTL",
    label: "Задня глибока великогомілково-таранна",
    joint: "ankle",
    lengthMm: 18.71,
    n: "sex=NR; n=7",
    source: "Lim 2025 Cureus PMC12038298 (LL1S12)",
    note: "Жіночої вибірки немає. SD 1.83. Альтернатива: модельна L0 12.2 мм, стать невідома (DP3M09).",
    stiffnessNperMm: 33.0,
    stiffnessSource: "Saatvedt 2026 Table S3 (DP3M09)",
    stiffnessNote: "Вхід моделі, стать невідома. L0 у тій таблиці 12.2 мм, не довжина Lim.",
  },
  {
    id: "SPTTL",
    label: "Задня поверхнева великогомілково-таранна",
    joint: "ankle",
    lengthMm: 30.3,
    n: "sex=unk; n=model",
    source: "Saatvedt 2026 Table S3 (DP3M09)",
    note: "Жіночої чи когортної довжини немає. L0 з примітки до жорсткості 11.4 Н/мм; CSA 36 мм² позначено як припущення. Окремого виміру в Lim 2025 немає.",
    stiffnessNperMm: 11.4,
    stiffnessSource: "Saatvedt 2026 Table S3 (DP3M09)",
    stiffnessNote: "Вхід моделі, стать невідома. L0 30.3 мм, як lengthMm тут.",
  },
  {
    id: "TSL",
    label: "Великогомілково-пружинна",
    joint: "ankle",
    lengthMm: 45.7,
    n: "sex=unk; n=model",
    source: "Saatvedt 2026 Table S3 (DP3M09)",
    note: "Жіночої чи когортної довжини немає. L0 з примітки до жорсткості 7.0 Н/мм; CSA 36 мм² позначено як припущення.",
    stiffnessNperMm: 7.0,
    stiffnessSource: "Saatvedt 2026 Table S3 (DP3M09)",
    stiffnessNote: "Вхід моделі, стать невідома. L0 45.7 мм, як lengthMm тут.",
  },
];
