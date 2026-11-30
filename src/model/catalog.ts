import { HORMONES, nearestHormone, type HormoneRow, HORMONE_DAY_MIN, HORMONE_DAY_MAX } from "./hormones-daily.ts";

export { HORMONES, nearestHormone, HORMONE_DAY_MIN, HORMONE_DAY_MAX };
export type { HormoneRow };

export type SlotStatus = "filled" | "partial" | "empty";

export type Slot = {
  id: string;
  group: string;
  label: string;
  unit: string;
  value: string;
  status: SlotStatus;
  source: string;
  note: string;
};

export type JointDef = {
  id: string;
  label: string;
  min: number;
  max: number;
  rest: number;
};

export const JOINTS: JointDef[] = [
  { id: "lumbar_flex", label: "Поперек, згинання", min: -25, max: 60, rest: 0 },
  { id: "lumbar_bend", label: "Поперек, нахил", min: -25, max: 25, rest: 0 },
  { id: "lumbar_rot", label: "Поперек, поворот", min: -10, max: 10, rest: 0 },
  { id: "thoracic_flex", label: "Груди, згинання", min: -25, max: 40, rest: 0 },
  { id: "thoracic_bend", label: "Груди, нахил", min: -30, max: 30, rest: 0 },
  { id: "thoracic_rot", label: "Груди, поворот", min: -35, max: 35, rest: 0 },
  { id: "neck_flex", label: "Шия, згинання", min: -70, max: 50, rest: 0 },
  { id: "neck_bend", label: "Шия, нахил", min: -45, max: 45, rest: 0 },
  { id: "neck_rot", label: "Шия, поворот", min: -75, max: 75, rest: 0 },
  { id: "shoulder_flex_l", label: "Плече Л, згинання", min: -60, max: 172, rest: 0 },
  { id: "shoulder_flex_r", label: "Плече П, згинання", min: -60, max: 172, rest: 0 },
  { id: "shoulder_abd_l", label: "Плече Л, відведення", min: -30, max: 180, rest: 0 },
  { id: "shoulder_abd_r", label: "Плече П, відведення", min: -30, max: 180, rest: 0 },
  { id: "shoulder_rot_l", label: "Плече Л, ротація", min: -90, max: 70, rest: 0 },
  { id: "shoulder_rot_r", label: "Плече П, ротація", min: -90, max: 70, rest: 0 },
  { id: "elbow_flex_l", label: "Лікоть Л", min: -4.7, max: 150, rest: 0 },
  { id: "elbow_flex_r", label: "Лікоть П", min: -4.7, max: 150, rest: 0 },
  { id: "forearm_pro_l", label: "Передпліччя Л, пронація", min: -90.6, max: 82, rest: 0 },
  { id: "forearm_pro_r", label: "Передпліччя П, пронація", min: -90.6, max: 82, rest: 0 },
  { id: "wrist_flex_l", label: "Зап’ясток Л", min: -70, max: 80, rest: 0 },
  { id: "wrist_flex_r", label: "Зап’ясток П", min: -70, max: 80, rest: 0 },
  { id: "wrist_dev_l", label: "Зап’ясток Л, відхилення", min: -30, max: 20, rest: 0 },
  { id: "wrist_dev_r", label: "Зап’ясток П, відхилення", min: -30, max: 20, rest: 0 },
  { id: "hip_flex_l", label: "Стегно Л, згинання", min: -18.1, max: 133.8, rest: 0 },
  { id: "hip_flex_r", label: "Стегно П, згинання", min: -18.1, max: 133.8, rest: 0 },
  { id: "hip_abd_l", label: "Стегно Л, відведення", min: -30, max: 45, rest: 0 },
  { id: "hip_abd_r", label: "Стегно П, відведення", min: -30, max: 45, rest: 0 },
  { id: "hip_rot_l", label: "Стегно Л, ротація", min: -45, max: 45, rest: 0 },
  { id: "hip_rot_r", label: "Стегно П, ротація", min: -45, max: 45, rest: 0 },
  { id: "knee_flex_l", label: "Коліно Л", min: -1.6, max: 141.9, rest: 0 },
  { id: "knee_flex_r", label: "Коліно П", min: -1.6, max: 141.9, rest: 0 },
  { id: "ankle_l", label: "Гомілка Л", min: -62.1, max: 13.8, rest: 0 },
  { id: "ankle_r", label: "Гомілка П", min: -62.1, max: 13.8, rest: 0 },
  { id: "subtalar_l", label: "Підтаранний Л", min: -15, max: 35, rest: 0 },
  { id: "subtalar_r", label: "Підтаранний П", min: -15, max: 35, rest: 0 },
  // Pelvis DOF. Limits are a workspace wide enough for the sourced
  // standing/gait values below, not a measured end-range of motion.
  { id: "pelvis_tilt", label: "Таз, нахил уперед", min: -5, max: 25, rest: 0 },
  { id: "pelvis_obliq", label: "Таз, косозалежність", min: -15, max: 15, rest: 0 },
];

export type BodyState = {
  id: string;
  label: string;
  kind: "pose" | "cycle" | "both";
  note: string;
  pose?: Record<string, number>;
  lhDay?: number;
  mensesDay?: number;
  ovDay?: number;
};

/** Named snapshots. Angles stay inside the joint limits already on the sliders. */
export const STATES: BodyState[] = [
  { id: "neutral", label: "Нейтраль", kind: "both", note: "Усі суглоби в нулі. Цикл: день місячних 2, LH −16, фолікул −11.", pose: {}, lhDay: -16, mensesDay: 2, ovDay: -11 },
  { id: "step", label: "Крок", kind: "pose", note: "Одна нога попереду, руки в протихід.", pose: { hip_flex_l: 32, knee_flex_l: 48, ankle_l: -12, hip_flex_r: -12, shoulder_flex_l: -18, shoulder_flex_r: 22 } },
  { id: "squat", label: "Присід", kind: "pose", note: "Стегна, коліна й гомілки в межах їхніх максимумів.", pose: { hip_flex_l: 78, hip_flex_r: 78, knee_flex_l: 105, knee_flex_r: 105, ankle_l: -22, ankle_r: -22, lumbar_flex: 18, shoulder_flex_l: 35, shoulder_flex_r: 35 } },
  { id: "reach", label: "Руки", kind: "pose", note: "Плечі вперед, лікті майже прямі.", pose: { shoulder_flex_l: 150, shoulder_flex_r: 150, elbow_flex_l: 12, elbow_flex_r: 12 } },
  { id: "fold", label: "Нахил", kind: "pose", note: "Поперек, груди і стегна разом.", pose: { hip_flex_l: 65, hip_flex_r: 65, lumbar_flex: 40, thoracic_flex: 22, knee_flex_l: 12, knee_flex_r: 12 } },
  { id: "menses", label: "Менструація", kind: "cycle", note: "Груди ×1, ендометрій біна 1–6. Поза не чіпається.", lhDay: -16, mensesDay: 2, ovDay: -11 },
  { id: "ovulation", label: "Овуляція", kind: "cycle", note: "LH 0, фолікул день 0, груди ×0.945.", lhDay: 0, mensesDay: 14, ovDay: 0 },
  { id: "luteal", label: "Лютеїн", kind: "cycle", note: "LH +8, місячні 27, груди ×1.081.", lhDay: 8, mensesDay: 27, ovDay: 0 },
  { id: "gait_strike", label: "Хода: опора", kind: "pose", note: "П’ята попереду, задня нога зігнута. Не знятий цикл ходи, лише кути в межах суглобів.", pose: { hip_flex_l: 22, knee_flex_l: 12, ankle_l: -8, hip_flex_r: -8, knee_flex_r: 48, ankle_r: 6, shoulder_flex_l: -12, shoulder_flex_r: 16 } },
  { id: "gait_mid", label: "Хода: середина", kind: "pose", note: "Опорна нога майже пряма, друга в переносі.", pose: { hip_flex_l: 4, knee_flex_l: 8, ankle_l: 6, hip_flex_r: 18, knee_flex_r: 72, ankle_r: -6, shoulder_flex_l: 8, shoulder_flex_r: -10 } },
  { id: "gait_push", label: "Хода: відрив", kind: "pose", note: "Опорна нога позаду, коліно переносу зігнуте.", pose: { hip_flex_l: -16, knee_flex_l: 14, ankle_l: 12, hip_flex_r: 36, knee_flex_r: 88, ankle_r: -4, shoulder_flex_l: 18, shoulder_flex_r: -16 } },
  { id: "gait_swing", label: "Хода: мах", kind: "pose", note: "Передня нога виноситься, коліно високе.", pose: { hip_flex_l: 48, knee_flex_l: 78, ankle_l: -6, hip_flex_r: -10, knee_flex_r: 16, ankle_r: 8, shoulder_flex_l: -16, shoulder_flex_r: 20 } },
];

/** Schematic segment lengths in mm. Marked partial where not taken from a measured row. */
export const SLOTS: Slot[] = [
  { id: "stature_mm", group: "Сегменти", label: "Зріст", unit: "мм", value: "1628.43", status: "filled", source: "ANSUR II, n=1985, mean (DP76A01)", note: "Середнє жіночої вибірки, SD 64.19; P50 1626. Довжини de Leva масштабуються × зріст/1735." },
  { id: "len_head", group: "Сегменти", label: "Голова з шиєю", unit: "мм", value: "200.2", status: "filled", source: "de Leva 1996, S01", note: "Таблиця для 1735 мм." },
  { id: "len_torso_up", group: "Сегменти", label: "Верхній тулуб", unit: "мм", value: "142.5", status: "filled", source: "de Leva 1996, S03", note: "Разом S03+S04+S05 = 529.3 мм тулуба." },
  { id: "len_torso_mid", group: "Сегменти", label: "Середній тулуб", unit: "мм", value: "205.3", status: "filled", source: "de Leva 1996, S04", note: "" },
  { id: "len_pelvis", group: "Сегменти", label: "Таз", unit: "мм", value: "181.5", status: "filled", source: "de Leva 1996, S05", note: "Нижній тулуб." },
  { id: "len_upper_arm", group: "Сегменти", label: "Плече, сегмент", unit: "мм", value: "275.1", status: "filled", source: "de Leva 1996, S06", note: "Між суглобами. Кістка окремо." },
  { id: "len_forearm", group: "Сегменти", label: "Передпліччя, сегмент", unit: "мм", value: "264.3", status: "filled", source: "de Leva 1996, S07", note: "" },
  { id: "len_hand", group: "Сегменти", label: "Кисть, сегмент", unit: "мм", value: "78", status: "filled", source: "de Leva 1996, S08", note: "Коротший за поверхневу довжину кисті." },
  { id: "len_thigh", group: "Сегменти", label: "Стегно, сегмент", unit: "мм", value: "368.5", status: "filled", source: "de Leva 1996, S09", note: "" },
  { id: "len_shank", group: "Сегменти", label: "Гомілка, сегмент", unit: "мм", value: "432.3", status: "filled", source: "de Leva 1996, S10", note: "У джерелі довша за стегно." },
  { id: "len_foot", group: "Сегменти", label: "Стопа, сегмент", unit: "мм", value: "228.3", status: "filled", source: "de Leva 1996, S11", note: "" },
  { id: "width_biacromial", group: "Ширини", label: "Біакроміальна", unit: "мм", value: "365.34", status: "filled", source: "ANSUR II, n=1985", note: "Розстав плечей. Не масштабується під 1735." },
  { id: "width_bideltoid", group: "Ширини", label: "Бідельтоїдна", unit: "мм", value: "450.34", status: "filled", source: "ANSUR II, n=1985", note: "Шапка плеча: (бідельтоїдна − біакроміальна) / 2." },
  { id: "width_hip", group: "Ширини", label: "Ширина стегон", unit: "мм", value: "353.83", status: "filled", source: "ANSUR II, n=1985", note: "Горизонталь. З обхватом сідниць дає еліпс." },
  { id: "width_bicristal", group: "Ширини", label: "Бікристальна", unit: "мм", value: "273.31", status: "filled", source: "ANSUR II, n=1985", note: "Півширини — розстав ніг." },
  { id: "width_chest", group: "Ширини", label: "Груди, ширина", unit: "мм", value: "269.33", status: "filled", source: "ANSUR II, n=1986, public CSV", note: "Поверхня, Gordon et al. 2014. Цілі кісток ребер, не глибина (глибина включає груди)." },
  { id: "width_waist", group: "Ширини", label: "Талія, ширина", unit: "мм", value: "299.89", status: "filled", source: "ANSUR II, n=1986, public CSV", note: "Поверхня. Не масштабується під 1735." },
  { id: "depth_chest", group: "Ширини", label: "Груди, глибина", unit: "мм", value: "247.40", status: "filled", source: "ANSUR II, n=1986, public CSV", note: "Включає груди. Не ціль для перед-зад кісткової грудної клітки." },
  { id: "depth_waist", group: "Ширини", label: "Талія, глибина", unit: "мм", value: "213.03", status: "filled", source: "ANSUR II, n=1986, public CSV", note: "Поверхня." },
  { id: "width_hand", group: "Ширини", label: "Ширина кисті", unit: "мм", value: "78.15", status: "filled", source: "ANSUR II, n=1985", note: "Віяло пальців розкладене на цю ширину." },
  { id: "width_foot", group: "Ширини", label: "Ширина стопи", unit: "мм", value: "92.71", status: "filled", source: "ANSUR II, n=1985", note: "" },
  { id: "width_heel", group: "Ширини", label: "Ширина п’яти", unit: "мм", value: "67.16", status: "filled", source: "ANSUR II, n=1985", note: "" },
  { id: "girth_head", group: "Обхвати", label: "Голова", unit: "мм", value: "561.09", status: "filled", source: "ANSUR II, n=1985", note: "Сфера: діаметр = обхват/π." },
  { id: "girth_neck", group: "Обхвати", label: "Шия", unit: "мм", value: "329.79", status: "filled", source: "ANSUR II, n=1985", note: "Переріз — коло, r = C/2π." },
  { id: "girth_chest", group: "Обхвати", label: "Груди", unit: "мм", value: "946.89", status: "filled", source: "ANSUR II, n=1985", note: "Уже включає груди. Окремі сфери — об’єм Hussain." },
  { id: "girth_waist", group: "Обхвати", label: "Талія", unit: "мм", value: "860.94", status: "filled", source: "ANSUR II, n=1985", note: "Переріз — коло." },
  { id: "girth_buttock", group: "Обхвати", label: "Сідниці", unit: "мм", value: "1021.22", status: "filled", source: "ANSUR II, n=1985", note: "Глибина еліпса підібрана під цей обхват і ширину стегон." },
  { id: "girth_thigh", group: "Обхвати", label: "Стегно", unit: "мм", value: "616.12", status: "filled", source: "ANSUR II, n=1985", note: "Проксимальний переріз." },
  { id: "girth_thigh_distal", group: "Обхвати", label: "Стегно, низ", unit: "мм", value: "400.67", status: "filled", source: "ANSUR II, n=1985", note: "Над коліном." },
  { id: "girth_calf", group: "Обхвати", label: "Литка", unit: "мм", value: "373.25", status: "filled", source: "ANSUR II, n=1985", note: "Станція на гомілці, не рівний конус." },
  { id: "girth_ankle", group: "Обхвати", label: "Кісточка", unit: "мм", value: "215.73", status: "filled", source: "ANSUR II, n=1985", note: "" },
  { id: "girth_biceps", group: "Обхвати", label: "Біцепс, зігнутий", unit: "мм", value: "305.58", status: "filled", source: "ANSUR II, n=1985", note: "Верх плеча. Не розслаблений обхват." },
  { id: "girth_forearm", group: "Обхвати", label: "Передпліччя, зігнуте", unit: "мм", value: "264.08", status: "filled", source: "ANSUR II, n=1985", note: "" },
  { id: "girth_wrist", group: "Обхвати", label: "Зап’ясток", unit: "мм", value: "154.79", status: "filled", source: "ANSUR II, n=1985", note: "Товщина долоні взята звідси — окремої товщини немає." },
  { id: "len_palm", group: "Обхвати", label: "Долоня", unit: "мм", value: "108.69", status: "filled", source: "ANSUR II, n=1985", note: "П’ясткові кістки лишаються під дошкою. Фаланги — зовні." },
  { id: "len_head_neck", group: "Обхвати", label: "Голова з шиєю, поверхня", unit: "мм", value: "232.79", status: "filled", source: "ANSUR II, зріст − cervicale", note: "Довша за сегмент de Leva. Шия = це мінус діаметр сфери голови." },
  { id: "len_foot_surface", group: "Обхвати", label: "Стопа, довжина", unit: "мм", value: "246.28", status: "filled", source: "ANSUR II, n=1985", note: "Ланцюг лишається на сегменті de Leva. Частка пучка — звідси." },
  { id: "len_ball_foot", group: "Обхвати", label: "До пучка", unit: "мм", value: "182.04", status: "filled", source: "ANSUR II, n=1985", note: "" },
  { id: "height_malleolus", group: "Обхвати", label: "Висота кісточки", unit: "мм", value: "62.75", status: "filled", source: "ANSUR II, n=1985", note: "Підошва стоїть на підлозі. Це висота орієнтира, не товщина стопи в пальцях." },
  { id: "height_arch", group: "Обхвати", label: "Висота тилу стопи", unit: "мм", value: "54.88", status: "filled", source: "Kawamura 2026, n=30", note: "Станція посередині довжини. Точне місце склепіння в таблиці не задане." },
  { id: "len_calcaneus", group: "Обхвати", label: "П’яткова, довжина", unit: "мм", value: "66.2", status: "filled", source: "Koh 2024, n=34, КТ", note: "Настільки п’ята виступає позаду кісточки." },
  { id: "height_calcaneus", group: "Обхвати", label: "П’яткова, висота", unit: "мм", value: "35.4", status: "filled", source: "Koh 2024, n=34, КТ", note: "Висота заднього краю стопи." },
  { id: "internipple_mm", group: "Поверхня", label: "Між сосками", unit: "мм", value: "222", status: "filled", source: "n=50", note: "Піввідстані — вбік. 274 мм від яремної вирізки не вертикаль, висоту не задає." },
  { id: "areola_mm", group: "Поверхня", label: "Ареола, діаметр", unit: "мм", value: "40", status: "filled", source: "Sanuki 2009, n=300", note: "" },
  { id: "nipple_mm", group: "Поверхня", label: "Сосок, діаметр", unit: "мм", value: "13", status: "filled", source: "Sanuki 2009, n=300", note: "" },
  { id: "nipple_proj_mm", group: "Поверхня", label: "Сосок, виступ", unit: "мм", value: "9", status: "filled", source: "Sanuki 2009, n=300", note: "" },
  { id: "patella_width", group: "Поверхня", label: "Надколінок, ширина", unit: "мм", value: "39.2", status: "filled", source: "Stewart 2026, метааналіз", note: "" },
  { id: "patella_height", group: "Поверхня", label: "Надколінок, висота", unit: "мм", value: "37.48", status: "filled", source: "Stewart 2026, метааналіз", note: "" },
  { id: "patella_thick", group: "Поверхня", label: "Надколінок, товщина", unit: "мм", value: "19.41", status: "filled", source: "Stewart 2026, метааналіз", note: "Сидить спереду колінного обхвату, не замість нього." },
  { id: "len_clavicle", group: "Поверхня", label: "Ключиця", unit: "мм", value: "139.12", status: "filled", source: "Ghorpade 2026, n=60", note: "Довжина кістки. Не розтягнута до акроміона. Шар «Кістки»." },
  { id: "girth_clavicle", group: "Поверхня", label: "Ключиця, обхват середини", unit: "мм", value: "32.45", status: "filled", source: "Ghorpade 2026, n=60", note: "" },
  { id: "elbow_breadth", group: "Поверхня", label: "Лікоть, ширина", unit: "мм", value: "53.45", status: "filled", source: "Duangto 2020, n=114", note: "Лише вшир. Глибина лишається від обхвату передпліччя." },
  { id: "scapula_length", group: "Поверхня", label: "Лопатка, довжина", unit: "мм", value: "136.05", status: "filled", source: "Miyazaki 2026, n=20+20", note: "Овал на спині, поворот 11° (Matsumura). Товщини в таблиці немає — 16 мм лише щоб було видно." },
  { id: "scapula_breadth", group: "Поверхня", label: "Лопатка, ширина", unit: "мм", value: "88.68", status: "filled", source: "Miyazaki 2026, n=20+20", note: "" },
  { id: "femur_condyle", group: "Таз і коліно", label: "Стегно, виростки", unit: "мм", value: "74.73", status: "filled", source: "Ujaddughe 2025, n=140", note: "Ширина коліна. Глибина від обхвату." },
  { id: "tibia_plateau", group: "Таз і коліно", label: "Плато гомілки", unit: "мм", value: "68.72", status: "filled", source: "n=32", note: "Верх гомілки вшир." },
  { id: "inlet_ml", group: "Таз і коліно", label: "Вхід таза, поперек", unit: "мм", value: "133.46", status: "filled", source: "КТ, n=100", note: "Кільце в шарі «Кістки»." },
  { id: "inlet_ap", group: "Таз і коліно", label: "Вхід таза, перед-зад", unit: "мм", value: "133", status: "filled", source: "Yan 2026, n=27", note: "Інша вибірка, зріст 161 см." },
  { id: "sacrum_w", group: "Таз і коліно", label: "Крижі, ширина", unit: "мм", value: "117.88", status: "filled", source: "КТ, n=100", note: "" },
  { id: "sacrum_h", group: "Таз і коліно", label: "Крижі, висота", unit: "мм", value: "116.64", status: "filled", source: "КТ, n=100", note: "Глибина — ширина S1, 50.6 мм." },
  { id: "innominate_h", group: "Таз і коліно", label: "Безіменна, висота", unit: "мм", value: "199.68", status: "filled", source: "КТ, n=100", note: "Товщина пластини 8 мм у таблиці немає." },
  { id: "iliac_ap", group: "Таз і коліно", label: "Клубова, ASIS–PSIS", unit: "мм", value: "154.22", status: "filled", source: "КТ, n=100", note: "Лише в шарі «Кістки». На шкіру не винесено." },
  { id: "symphysis", group: "Таз і коліно", label: "Симфіз, висота", unit: "мм", value: "32.72", status: "filled", source: "КТ, n=100", note: "Радіус 5 мм не виміряний." },
  { id: "subpubic_deg", group: "Таз і коліно", label: "Підлобковий кут", unit: "°", value: "83.38", status: "filled", source: "КТ, n=100", note: "Гілки по 99.9 мм." },
  { id: "acetabulum", group: "Таз і коліно", label: "Кульшова западина", unit: "мм", value: "48.8×47.5", status: "filled", source: "КТ, n=100", note: "Висота × ширина." },
  { id: "bone_humerus", group: "Кістки", label: "Плечова кістка", unit: "мм", value: "282.75", status: "filled", source: "upper_limb, n=114", note: "Якщо довша за сегмент — вісь укорочено." },
  { id: "bone_radius", group: "Кістки", label: "Променева", unit: "мм", value: "219.44", status: "filled", source: "upper_limb, n=114", note: "" },
  { id: "bone_ulna", group: "Кістки", label: "Ліктьова", unit: "мм", value: "237.04", status: "filled", source: "upper_limb, n=114", note: "" },
  { id: "bone_femur", group: "Кістки", label: "Стегнова", unit: "мм", value: "442.19", status: "filled", source: "lower_limb, n=140", note: "Довша за сегмент de Leva — інші орієнтири." },
  { id: "bone_tibia", group: "Кістки", label: "Великогомілкова", unit: "мм", value: "377.7", status: "filled", source: "lower_limb, n=82", note: "Перкутанна, см у джерелі." },
  { id: "mass_head_pct", group: "Маси", label: "Голова, частка маси", unit: "%", value: "6.68", status: "filled", source: "de Leva 1996", note: "S01" },
  { id: "mass_torso_up_pct", group: "Маси", label: "Верхній тулуб", unit: "%", value: "15.45", status: "filled", source: "de Leva 1996", note: "S03" },
  { id: "mass_torso_mid_pct", group: "Маси", label: "Середній тулуб", unit: "%", value: "14.65", status: "filled", source: "de Leva 1996", note: "S04" },
  { id: "mass_pelvis_pct", group: "Маси", label: "Таз", unit: "%", value: "12.47", status: "filled", source: "de Leva 1996", note: "S05" },
  { id: "mass_thigh_pct", group: "Маси", label: "Стегно (одне)", unit: "%", value: "14.78", status: "filled", source: "de Leva 1996", note: "S09, одне стегно. Парні кінцівки в таблиці вже як одна сторона: 2×(стегно+гомілка+стопа+плече+передпліччя+кисть) + голова + три сегменти тулуба = 100%." },
  { id: "body_mass_kg", group: "Маси", label: "Маса тіла", unit: "кг", value: "67.75", status: "filled", source: "ANSUR II, n=1985, mean (DP76A01)", note: "Середнє тієї самої жіночої вибірки, що й обхвати, SD 10.99; P50 66.8. Частки маси сегментів лишаються de Leva і множаться на цю масу." },
  { id: "breast_ml_menses", group: "Цикл", label: "Груди, менструація", unit: "мл", value: "564", status: "filled", source: "Hussain 1999", note: "Орієнтир; ліва 561, права 567" },
  { id: "breast_scale_ovulation", group: "Цикл", label: "Груди, масштаб на овуляції", unit: "×", value: "0.945", status: "filled", source: "Hussain 1999", note: "Відносно менструації" },
  { id: "breast_scale_premenses", group: "Цикл", label: "Груди, перед місячними", unit: "×", value: "1.081", status: "filled", source: "Hussain 1999", note: "" },
  { id: "breast_daily_ml", group: "Цикл", label: "Груди, поденний ряд", unit: "мл", value: "", status: "empty", source: "", note: "Повних візитів Hussain і PMID 30276455 немає." },
  { id: "uterus_follicular_ml", group: "Цикл", label: "Матка, фолікулярна", unit: "мл", value: "31.4", status: "filled", source: "CSV, 20–29 р.", note: "" },
  { id: "uterus_luteal_ml", group: "Цикл", label: "Матка, лютеїнова", unit: "мл", value: "38.3", status: "filled", source: "CSV, 20–29 р.", note: "" },
  { id: "cl_volume_ml", group: "Цикл", label: "Жовте тіло, об’єм", unit: "мл", value: "", status: "empty", source: "Mercé 1990", note: "Відомий лише день максимуму (+1), не мілілітри." },
  { id: "follicle_max_mm", group: "Цикл", label: "Фолікул, максимум", unit: "мм", value: "21.5", status: "filled", source: "CSV dp71", note: "День 0 = день до овуляції, не пік LH." },
  { id: "skin_mesh", group: "Геометрія", label: "Меш шкіри", unit: "", value: "", status: "empty", source: "", note: "У даних немає вершин." },
  { id: "bone_mesh", group: "Геометрія", label: "Меш кісток", unit: "", value: "", status: "empty", source: "", note: "Каталог B-ID без координат." },
  { id: "muscle_paths", group: "Геометрія", label: "Лінії м’язів тулуба", unit: "", value: "24", status: "filled", source: "trunk_model_spec_v2", note: "Ніг і рук досі немає." },
];



export type EndoBin = { from: number; to: number; median: number; n: number };

export const ENDOMETRIUM: EndoBin[] = [
  { from: 1, to: 6, median: 7.0, n: 13 },
  { from: 7, to: 8, median: 5.4, n: 30 },
  { from: 9, to: 10, median: 5.4, n: 30 },
  { from: 11, to: 12, median: 6.8, n: 39 },
  { from: 13, to: 14, median: 9.2, n: 40 },
  { from: 15, to: 16, median: 8.5, n: 40 },
  { from: 17, to: 18, median: 11.1, n: 33 },
  { from: 19, to: 20, median: 10.1, n: 24 },
  { from: 21, to: 22, median: 11.1, n: 52 },
  { from: 23, to: 24, median: 11.0, n: 27 },
  { from: 25, to: 26, median: 9.2, n: 25 },
  { from: 27, to: 30, median: 9.4, n: 22 },
];

export function endometriumOn(day: number): EndoBin | undefined {
  return ENDOMETRIUM.find((bin) => day >= bin.from && day <= bin.to);
}
