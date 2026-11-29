/**
 * Daily menstrual-cycle hormone means, days −16…+24 relative to the LH peak.
 *
 * Derived from body_research_all.csv table cycle_hormones_daily_long_dp15.csv
 * (the 12 MB research dump is not in this repository).
 *
 * Cohorts: Lausanne (Wunder, CHUV), source Z02; Pfizer normal-cycle
 * (Röblitz 2013), source Z01. 53 subjects in total. Values are the arithmetic
 * mean of available samples that day.
 *
 * Units: oestradiol in pmol/L (rows recorded as pg/mL were converted
 * × 3.671 before averaging — the same conversion that produced the previous
 * 10-day snapshot); progesterone in ng/mL; LH and FSH in IU/L.
 *
 * From about day +12 the Pfizer cohort shows a second LH rise (cycle-length
 * mix) while Lausanne stays mid-luteal. Pooled means after +11 therefore mix
 * two alignments; n is given per hormone so this is visible. No values were
 * interpolated for missing days — every day in this range has samples.
 */

export type HormoneRow = {
  day: number;
  oestr: number;
  prog: number;
  lh: number;
  fsh: number;
  nOestr: number;
  nProg: number;
  nLh: number;
  nFsh: number;
};

export const HORMONE_DAY_MIN = -16;
export const HORMONE_DAY_MAX = 24;

export const HORMONES: HormoneRow[] = [
  { day: -16, oestr: 138.1, prog: 1.08, lh: 6.95, fsh: 5.59, nOestr: 8, nProg: 8, nLh: 9, nFsh: 8 }, // day -16
  { day: -15, oestr: 138.2, prog: 0.78, lh: 5.22, fsh: 6.74, nOestr: 9, nProg: 9, nLh: 9, nFsh: 9 }, // day -15
  { day: -14, oestr: 142.4, prog: 1.11, lh: 6.45, fsh: 6.15, nOestr: 13, nProg: 13, nLh: 13, nFsh: 13 }, // day -14
  { day: -13, oestr: 143.9, prog: 0.85, lh: 6.17, fsh: 7.41, nOestr: 17, nProg: 17, nLh: 17, nFsh: 17 }, // day -13
  { day: -12, oestr: 129.2, prog: 0.97, lh: 5.94, fsh: 6.6, nOestr: 19, nProg: 19, nLh: 19, nFsh: 18 }, // day -12
  { day: -11, oestr: 169.9, prog: 0.73, lh: 5.94, fsh: 7.47, nOestr: 19, nProg: 19, nLh: 19, nFsh: 19 }, // day -11
  { day: -10, oestr: 152.1, prog: 0.83, lh: 6.49, fsh: 7.24, nOestr: 21, nProg: 21, nLh: 21, nFsh: 20 }, // day -10
  { day: -9, oestr: 205.9, prog: 0.7, lh: 6.91, fsh: 7.85, nOestr: 19, nProg: 19, nLh: 19, nFsh: 19 }, // day -9
  { day: -8, oestr: 180.8, prog: 0.79, lh: 6.57, fsh: 7.07, nOestr: 21, nProg: 21, nLh: 21, nFsh: 20 }, // day -8
  { day: -7, oestr: 229.4, prog: 0.67, lh: 6.76, fsh: 6.66, nOestr: 20, nProg: 20, nLh: 20, nFsh: 20 }, // day -7
  { day: -6, oestr: 242.8, prog: 0.77, lh: 7.0, fsh: 6.25, nOestr: 23, nProg: 23, nLh: 23, nFsh: 22 }, // day -6
  { day: -5, oestr: 358.4, prog: 0.71, lh: 6.83, fsh: 6.05, nOestr: 22, nProg: 22, nLh: 22, nFsh: 22 }, // day -5
  { day: -4, oestr: 426.3, prog: 0.73, lh: 7.09, fsh: 5.35, nOestr: 27, nProg: 27, nLh: 27, nFsh: 26 }, // day -4
  { day: -3, oestr: 605.5, prog: 0.77, lh: 7.37, fsh: 5.07, nOestr: 28, nProg: 28, nLh: 28, nFsh: 28 }, // day -3
  { day: -2, oestr: 885.3, prog: 0.76, lh: 9.62, fsh: 4.62, nOestr: 36, nProg: 36, nLh: 36, nFsh: 35 }, // day -2
  { day: -1, oestr: 1195.1, prog: 0.78, lh: 16.39, fsh: 5.72, nOestr: 36, nProg: 36, nLh: 36, nFsh: 36 }, // day -1
  { day: 0, oestr: 953.5, prog: 1.09, lh: 37.77, fsh: 11.39, nOestr: 48, nProg: 48, nLh: 48, nFsh: 47 }, // day 0
  { day: 1, oestr: 354.9, prog: 1.61, lh: 14.13, fsh: 7.65, nOestr: 42, nProg: 42, nLh: 42, nFsh: 41 }, // day +1
  { day: 2, oestr: 347.1, prog: 3.03, lh: 8.77, fsh: 5.98, nOestr: 43, nProg: 43, nLh: 43, nFsh: 42 }, // day +2
  { day: 3, oestr: 433.6, prog: 4.99, lh: 8.41, fsh: 5.75, nOestr: 33, nProg: 33, nLh: 33, nFsh: 32 }, // day +3
  { day: 4, oestr: 500.2, prog: 6.99, lh: 7.62, fsh: 4.98, nOestr: 32, nProg: 32, nLh: 32, nFsh: 32 }, // day +4
  { day: 5, oestr: 508.2, prog: 7.62, lh: 7.88, fsh: 4.97, nOestr: 31, nProg: 31, nLh: 31, nFsh: 30 }, // day +5
  { day: 6, oestr: 543.1, prog: 8.18, lh: 7.39, fsh: 4.34, nOestr: 32, nProg: 32, nLh: 32, nFsh: 32 }, // day +6
  { day: 7, oestr: 558.4, prog: 7.86, lh: 7.37, fsh: 4.37, nOestr: 33, nProg: 33, nLh: 33, nFsh: 32 }, // day +7
  { day: 8, oestr: 586.6, prog: 8.96, lh: 5.89, fsh: 3.67, nOestr: 33, nProg: 33, nLh: 33, nFsh: 33 }, // day +8
  { day: 9, oestr: 611.6, prog: 7.99, lh: 5.87, fsh: 3.55, nOestr: 33, nProg: 33, nLh: 33, nFsh: 32 }, // day +9
  { day: 10, oestr: 646.6, prog: 6.77, lh: 6.32, fsh: 3.09, nOestr: 31, nProg: 31, nLh: 31, nFsh: 31 }, // day +10
  { day: 11, oestr: 664.7, prog: 5.39, lh: 6.87, fsh: 3.21, nOestr: 33, nProg: 33, nLh: 33, nFsh: 32 }, // day +11
  { day: 12, oestr: 649.7, prog: 3.26, lh: 10.94, fsh: 3.98, nOestr: 30, nProg: 30, nLh: 30, nFsh: 30 }, // day +12
  { day: 13, oestr: 498.6, prog: 2.23, lh: 25.72, fsh: 7.24, nOestr: 26, nProg: 26, nLh: 26, nFsh: 25 }, // day +13
  { day: 14, oestr: 322.8, prog: 2.68, lh: 11.81, fsh: 6.16, nOestr: 20, nProg: 20, nLh: 20, nFsh: 20 }, // day +14
  { day: 15, oestr: 292.5, prog: 4.1, lh: 7.98, fsh: 5.7, nOestr: 14, nProg: 14, nLh: 14, nFsh: 13 }, // day +15
  { day: 16, oestr: 398.3, prog: 7.62, lh: 8.4, fsh: 5.02, nOestr: 12, nProg: 12, nLh: 12, nFsh: 12 }, // day +16
  { day: 17, oestr: 502.3, prog: 10.46, lh: 7.35, fsh: 4.26, nOestr: 12, nProg: 12, nLh: 11, nFsh: 12 }, // day +17
  { day: 18, oestr: 517.9, prog: 11.74, lh: 5.89, fsh: 3.68, nOestr: 12, nProg: 12, nLh: 11, nFsh: 12 }, // day +18
  { day: 19, oestr: 607.9, prog: 13.13, lh: 5.48, fsh: 3.23, nOestr: 12, nProg: 12, nLh: 11, nFsh: 12 }, // day +19
  { day: 20, oestr: 673.8, prog: 13.27, lh: 4.87, fsh: 2.87, nOestr: 11, nProg: 11, nLh: 11, nFsh: 11 }, // day +20
  { day: 21, oestr: 662.4, prog: 14.0, lh: 3.58, fsh: 2.62, nOestr: 11, nProg: 11, nLh: 11, nFsh: 11 }, // day +21
  { day: 22, oestr: 679.8, prog: 9.59, lh: 4.21, fsh: 2.5, nOestr: 11, nProg: 11, nLh: 11, nFsh: 11 }, // day +22
  { day: 23, oestr: 683.5, prog: 9.09, lh: 4.47, fsh: 2.39, nOestr: 10, nProg: 10, nLh: 10, nFsh: 10 }, // day +23
  { day: 24, oestr: 575.1, prog: 6.17, lh: 4.02, fsh: 2.62, nOestr: 9, nProg: 9, nLh: 9, nFsh: 9 }, // day +24
];

export function nearestHormone(day: number): HormoneRow {
  return HORMONES.reduce((best, row) =>
    Math.abs(row.day - day) < Math.abs(best.day - day) ? row : best,
  );
}
