/**
 * Phase-based gait controller with capture-point foot placement.
 *
 * Pure TypeScript, no React or Three. A 3D world can call
 * `const w = createWalker(); w.step(dt, input)` each frame.
 *
 * Balance: linear inverted pendulum (LIPM) for the horizontal COM,
 * with the capture point / extrapolated COM ξ = x + ẋ/ω0,
 * ω0 = √(g / z0) (Hof 2008, Gait Posture 27:192–198;
 * Pratt, Carff, Drakunov, Goswami 2006, Humanoids).
 * Next-foot law (steady walk): plant the swing foot one desired step
 * length ahead of the stance foot, plus (ẋ − v_des)/ω0 so a velocity
 * error is captured (the velocity-offset capture-point law).
 *
 * Spatiotemporal defaults — DP69K11 Table 4 in the research dump:
 * women 21–30 y, n=32, GAITRite, mean height 160.38 cm, Singapore
 * community-dwelling. Lengths scale with stature / 1.6038 m; speed
 * scales as √(stature ratio) so the dimensionless speed is kept
 * (Hof 1996, Gait Posture 4:222–223). Off-habitual step length uses
 * Hof’s s' ∝ √v' dependence, anchored at that measured point
 * (Hof, Geelen, Van den Berg 1983, as quoted in Hof 1996).
 *
 * Stance / swing fractions are those measured percentages, held
 * constant across speed. Joint-angle peaks are Van Criekinge 2023
 * female 18–39 y, overground comfortable speed, n=23, height 1667 mm
 * (DP83X02; figshare 24192489). Peak *timing* inside the cycle uses
 * conventional Perry (1992) phase names and is not a measured
 * time-series from that sample. Arm swing is taken from the named
 * gait poses already in catalog.ts (schematic, not a measured series).
 *
 * Pelvic tilt and obliquity while walking are Winiarski et al. 2019
 * (BioMed Research International, PMC6335661): 20 young active women,
 * preferred walking speed. Timing of the peaks inside the cycle is
 * conventional (left-high in mid left stance), not a measured series
 * from that sample. Standing anterior tilt is DP81W04 (young women
 * 22–34 y, n=12, 13.3°); the two sources are not mixed into one
 * waveform. Gait initiation uses DP78V10 (young mixed-sex n=17)
 * go-cue to APA onset and APA duration; the first step length is not
 * prescribed (it comes from the existing speed-error scale, v starts
 * at 0). Stop lands the current swing and brings the feet together;
 * no measured termination time is used.
 *
 * Not modelled: measured COP path, terrain other than a flat floor.
 * Controller turn-rate limits and stop blend rates are not body
 * measurements.
 */
import {
  ANSUR_MASS_KG,
  ANSUR_STATURE_MM,
  BALL_FOOT_MM,
  BREADTH,
  CALCANEUS,
  FOOT_LENGTH_MM,
  MALLEOLUS_MM,
  SEGMENTS,
  statureScale,
  type SegId,
} from "./body.ts";
import { MH_APOSE_ABD_DEG } from "./mh-skin.ts";
import { JOINTS } from "./catalog.ts";
import {
  capturePointOf,
  convexHull,
  G,
  getState,
  lipmOmega,
  pointInPolygon,
  restPoseMap,
  signedEdgeDistance,
  type BiomechOptions,
  type BodySnapshot,
  type PoseMap,
  type SupportState,
  type Vec2,
  type Vec3,
} from "./biomech.ts";

/** DP69K11 Table 4, women 21–30 y, n=32, mean height 160.38 cm. */
export const HABITUAL_GAIT = {
  speedMps: 1.1381,
  speedSdMps: 0.1766,
  stepLengthM: 0.5967,
  stepLengthSdM: 0.0596,
  cadenceSpm: 114,
  cadenceSdSpm: 12,
  stanceFrac: 0.6098,
  doubleSupportS: 0.24,
  singleSupportS: 0.42,
  strideWidthM: 0.0997,
  strideWidthSdM: 0.0246,
  refStatureM: 1.6038,
  n: 32,
  source: "DP69K11 Table 4, women 21–30 y, n=32, GAITRite, mean height 160.38 cm",
} as const;

/**
 * Van Criekinge 2023, female 18–39 y (mean 27.7, n=23, height 1667 mm,
 * mass 65.3 kg), overground comfortable speed, Plug-in Gait, L/R mean.
 * DP83X02, figshare 24192489. Angles in the same sign convention as
 * this model: hip/knee flexion and ankle dorsiflexion are positive.
 */
export const GAIT_JOINT_PEAKS = {
  hipFlexLateSwingDeg: 33.81,
  hipExtStanceDeg: -10.83,
  kneeFlexLoadingDeg: 20.42,
  kneeFlexSwingDeg: 60.4,
  ankleDfStanceDeg: 12.6,
  anklePfPushDeg: -14.05,
  source: "DP83X02 Van Criekinge 2023, female 18–39 y, n=23, comfortable overground",
} as const;

/** DP81W04, young women 22–34 y, n=12, skin markers (Santos / Fukuchi / Duarte PDS). */
export const STANDING_PELVIC_TILT = {
  deg: 13.3,
  source: "DP81W04, young women 22–34 y, n=12, skin markers, standing anterior pelvic tilt",
} as const;

/**
 * Winiarski et al. 2019, Biomed Res Int, PMC6335661, Table of pelvic
 * motion at preferred walking speed. 20 young physically active women.
 * Mean / Peak+ / Peak− / ROM, degrees. Not mixed with the standing
 * DP81W04 value.
 */
export const GAIT_PELVIS = {
  tiltMean: 6.2,
  tiltPeakPlus: 6.8,
  tiltPeakMinus: 5.4,
  tiltRom: 1.8,
  obliqMean: 0.2,
  obliqPeakPlus: 5.9,
  obliqPeakMinus: -5.4,
  obliqRom: 11.3,
  source: "Winiarski et al. 2019, Biomed Res Int, PMC6335661, n=20 young active women, preferred walking speed",
} as const;

/** DP78V10, young mixed-sex n=17, self-selected gait initiation. */
export const GAIT_INITIATION = {
  apaOnsetS: 0.1822,
  apaDurationS: 0.4849,
  heelLiftS: 0.6671,
  source: "DP78V10, young mixed-sex n=17, self-selected gait initiation, go-cue to APA onset and APA duration",
} as const;

export type WalkerMode = "stand" | "initiate" | "walk" | "stop";

export type WalkerOptions = BiomechOptions & {
  heading?: number;
  /** Controller cap (rad/s) when steering toward `input.direction`. Not a measured value. */
  maxTurnRate?: number;
};

export type WalkerInput = {
  /** Desired speed, m/s. Omit to use the habitual (scaled) speed. 0 stands. */
  speed?: number;
  /** Yaw rate, rad/s. Positive from +X toward +Z (the person's right). */
  turnRate?: number;
  /** Desired walk direction in the world XZ plane. Overrides heading hold. */
  direction?: { x: number; z: number };
};

export type WalkerSnapshot = {
  pose: PoseMap;
  body: BodySnapshot;
  timeS: number;
  /** Left-leg cycle, 0 at left heel strike, 1 at the next. */
  phase: number;
  heading: number;
  com: Vec3;
  comVel: Vec2;
  capturePoint: Vec2;
  supportWorld: SupportState;
  /** ξ is inside the current world support polygon. */
  dynamicallyBalanced: boolean;
  speedMps: number;
  stepLengthM: number;
  cadenceSpm: number;
  periodS: number;
  stanceFeet: ("L" | "R")[];
  footL: Vec2;
  footR: Vec2;
  stepsTaken: number;
  mode: WalkerMode;
};

export type Walker = {
  step(dt: number, input?: WalkerInput): WalkerSnapshot;
  getState(): WalkerSnapshot;
  reset(options?: WalkerOptions): void;
};

const STAND_SPEED = 0.05;

function v2(x: number, z: number): Vec2 {
  return { x, z };
}
function add2(a: Vec2, b: Vec2): Vec2 {
  return v2(a.x + b.x, a.z + b.z);
}
function sub2(a: Vec2, b: Vec2): Vec2 {
  return v2(a.x - b.x, a.z - b.z);
}
function scale2(a: Vec2, s: number): Vec2 {
  return v2(a.x * s, a.z * s);
}
function dot2(a: Vec2, b: Vec2): number {
  return a.x * b.x + a.z * b.z;
}
function len2(a: Vec2): number {
  return Math.hypot(a.x, a.z);
}
function headingVec(h: number): { fwd: Vec2; right: Vec2 } {
  const fwd = v2(Math.cos(h), Math.sin(h));
  const right = v2(-Math.sin(h), Math.cos(h));
  return { fwd, right };
}
function clamp(x: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, x));
}
function wrap01(p: number): number {
  return ((p % 1) + 1) % 1;
}
function wrapPi(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}
function crossed(prev: number, next: number, event: number): boolean {
  if (next >= prev) return prev < event && next >= event;
  return prev < event || next >= event;
}
function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}
function segLenM(id: SegId, statureMm: number): number {
  const row = SEGMENTS.find((item) => item.id === id);
  if (!row) throw new Error(`missing segment ${id}`);
  return (row.lengthMm * statureScale(statureMm)) / 1000;
}
function clampJoint(id: string, value: number): number {
  const j = JOINTS.find((item) => item.id === id);
  if (!j) return value;
  return clamp(value, j.min, j.max);
}

export type ScaledGait = {
  speedMps: number;
  stepLengthM: number;
  cadenceSpm: number;
  periodS: number;
  stanceFrac: number;
  dsFrac: number;
  strideWidthM: number;
  statureM: number;
};

/**
 * Habitual values scaled to `statureMm`, or a speed override with
 * step length following s ∝ √v (Hof), anchored at the scaled habitual point.
 */
export function scaleHabitual(statureMm: number, speedOverride?: number): ScaledGait {
  const r = statureMm / 1000 / HABITUAL_GAIT.refStatureM;
  const rLen = r;
  const rVel = Math.sqrt(Math.max(r, 1e-9));
  const habitSpeed = HABITUAL_GAIT.speedMps * rVel;
  const habitSL = HABITUAL_GAIT.stepLengthM * rLen;
  const speed = speedOverride != null && Number.isFinite(speedOverride) ? Math.max(0, speedOverride) : habitSpeed;
  const stepLengthM =
    habitSpeed > 1e-6 && speed > STAND_SPEED ? habitSL * Math.sqrt(speed / habitSpeed) : habitSL * (speed / Math.max(habitSpeed, 1e-6));
  const cadenceSpm = stepLengthM > 1e-6 ? (speed / stepLengthM) * 60 : 0;
  const period = cadenceSpm > 1e-6 ? 2 / (cadenceSpm / 60) : 1;
  const stanceFrac = HABITUAL_GAIT.stanceFrac;
  const refPeriod = 2 / (HABITUAL_GAIT.cadenceSpm / 60);
  const dsTotalFrac = HABITUAL_GAIT.doubleSupportS / refPeriod;
  return {
    speedMps: speed,
    stepLengthM,
    cadenceSpm,
    periodS: period,
    stanceFrac,
    dsFrac: dsTotalFrac / 2,
    strideWidthM: HABITUAL_GAIT.strideWidthM * rLen,
    statureM: statureMm / 1000,
  };
}

function lipmStep(x: number, v: number, p: number, omega: number, dt: number): { x: number; v: number } {
  const d = x - p;
  const wt = omega * dt;
  const c = Math.cosh(wt);
  const s = Math.sinh(wt);
  return { x: p + d * c + (v / omega) * s, v: d * omega * s + v * c };
}

type FootSide = "L" | "R";

type FootPlant = {
  ankle: Vec2;
  heading: number;
};

function solePoints(plant: FootPlant, statureMm: number): Vec2[] {
  const k = statureScale(statureMm);
  const footLen = (FOOT_LENGTH_MM * k) / 1000;
  const ball = (BALL_FOOT_MM * k) / 1000;
  const heelBack = (CALCANEUS.lengthMm * k) / 1000;
  const footHalf = (BREADTH.footMm * k) / 2000;
  const heelHalf = (BREADTH.heelMm * k) / 2000;
  const { fwd, right } = headingVec(plant.heading);
  const heel = add2(plant.ankle, scale2(fwd, -heelBack));
  const at = (along: number, lat: number): Vec2 => add2(add2(heel, scale2(fwd, along)), scale2(right, lat));
  return [at(0, -heelHalf), at(0, heelHalf), at(ball, -footHalf), at(ball, footHalf), at(footLen, -footHalf * 0.6), at(footLen, footHalf * 0.6)];
}

function midFoot(plant: FootPlant, statureMm: number): Vec2 {
  const k = statureScale(statureMm);
  const footLen = (FOOT_LENGTH_MM * k) / 1000;
  const heelBack = (CALCANEUS.lengthMm * k) / 1000;
  const { fwd } = headingVec(plant.heading);
  const heel = add2(plant.ankle, scale2(fwd, -heelBack));
  return add2(heel, scale2(fwd, footLen * 0.5));
}

function worldSupport(feet: { side: FootSide; plant: FootPlant }[], statureMm: number, com: Vec2): SupportState {
  const points: Vec2[] = [];
  const contactingFeet: FootSide[] = [];
  for (const f of feet) {
    contactingFeet.push(f.side);
    points.push(...solePoints(f.plant, statureMm));
  }
  const polygon = convexHull(points);
  const inside = polygon.length >= 3 ? pointInPolygon(com, polygon) : false;
  const margin = polygon.length >= 3 ? signedEdgeDistance(com, polygon, inside) : 0;
  return { points, polygon, contactingFeet, comInside: inside, marginM: margin };
}

function catalogArmPose(phase: number): PoseMap {
  // Smooth out-of-phase arm swing. Amplitude ~20° is taken from the
  // peaks already stored on the schematic gait_* poses in catalog.ts
  // (16–20°), not a measured arm series. A little abduction and a
  // carrying-flex at the elbow are modelling heuristics so the arms
  // do not glue to the torso.
  const A = 20;
  const abd = MH_APOSE_ABD_DEG + 6 /* hanging rest + a small swing envelope */;
  const elbowRest = 14;
  const elbowSwing = 8;
  const c = Math.cos(2 * Math.PI * wrap01(phase));
  return {
    shoulder_flex_l: -A * c,
    shoulder_flex_r: A * c,
    shoulder_abd_l: abd,
    shoulder_abd_r: abd,
    elbow_flex_l: elbowRest + elbowSwing * 0.5 * (1 - c),
    elbow_flex_r: elbowRest + elbowSwing * 0.5 * (1 + c),
  };
}

/** MTP dorsiflexion (deg) for a heel-to-toe roll. Timing and 28° peak are a controller heuristic, not a measured series. */
function ballRollDeg(psi: number, stanceFrac: number): number {
  const start = Math.max(stanceFrac - 0.2, 0.4);
  if (psi >= start && psi <= stanceFrac) {
    const u = (psi - start) / Math.max(stanceFrac - start, 1e-6);
    return 28 * (u * u * (3 - 2 * u));
  }
  if (psi > stanceFrac && psi < stanceFrac + 0.15) {
    const u = (psi - stanceFrac) / 0.15;
    return 28 * (1 - u);
  }
  return 0;
}

/**
 * Hip / knee / ankle from literature peaks. Phase 0 is heel strike of
 * this leg. Loading-response and mid-swing times use Perry (1992)
 * conventional phase boundaries (10% and 75% of the cycle); the
 * amplitudes themselves are Van Criekinge 2023 (DP83X02).
 */
function swingPattern(psi: number, stanceFrac: number): { hip: number; knee: number; ankle: number } {
  const p = GAIT_JOINT_PEAKS;
  const hip = piecewise(psi, [
    [0.5, p.hipExtStanceDeg],
    [0.9, p.hipFlexLateSwingDeg],
    [1.5, p.hipExtStanceDeg],
  ]);
  const knee = piecewise(psi, [
    [0.1, p.kneeFlexLoadingDeg],
    [stanceFrac, p.kneeFlexLoadingDeg * 0.5],
    [0.75, p.kneeFlexSwingDeg],
    [1.0, p.kneeFlexLoadingDeg * 0.4],
    [1.1, p.kneeFlexLoadingDeg],
  ]);
  const ankle = piecewise(psi, [
    [0.45, p.ankleDfStanceDeg],
    [stanceFrac, p.anklePfPushDeg],
    [0.9, 0],
    [1.45, p.ankleDfStanceDeg],
  ]);
  return { hip, knee, ankle };
}

/** Samples are (phase, value) and may extend past 1; ψ is wrapped to [0, 1). */
function piecewise(psi: number, knots: [number, number][]): number {
  const x = wrap01(psi);
  const pts = knots
    .map(([t, v]) => [t, v] as [number, number])
    .sort((a, b) => a[0] - b[0]);
  // also consider points shifted by −1 so we can interpolate across 0
  const ext: [number, number][] = [...pts.map(([t, v]) => [t - 1, v] as [number, number]), ...pts, ...pts.map(([t, v]) => [t + 1, v] as [number, number])];
  for (let i = 0; i < ext.length - 1; i++) {
    if (x >= ext[i][0] && x <= ext[i + 1][0]) {
      const span = ext[i + 1][0] - ext[i][0] || 1;
      return lerp(ext[i][1], ext[i + 1][1], (x - ext[i][0]) / span);
    }
  }
  return pts[0][1];
}

function ikLeg(
  hip: Vec3,
  ankle: Vec3,
  fwd: Vec2,
  right: Vec2,
  side: FootSide,
  Lth: number,
  Lsh: number,
): { hipFlex: number; hipAbd: number; kneeFlex: number } {
  const dx = ankle.x - hip.x;
  const dy = ankle.y - hip.y;
  const dz = ankle.z - hip.z;
  const down = -dy;
  const sag = dx * fwd.x + dz * fwd.z;
  const lat = dx * right.x + dz * right.z;
  const dist = Math.max(Math.hypot(sag, down, lat), 1e-4);
  const reach = Lth + Lsh - 1e-4;
  const d = clamp(dist, Math.abs(Lth - Lsh) + 1e-4, reach);
  const cosKnee = clamp((Lth * Lth + Lsh * Lsh - d * d) / (2 * Lth * Lsh), -1, 1);
  const kneeFlex = 180 - (Math.acos(cosKnee) * 180) / Math.PI;
  const cosBeta = clamp((Lth * Lth + d * d - Lsh * Lsh) / (2 * Lth * d), -1, 1);
  const beta = Math.acos(cosBeta);
  const hipToAnkle = Math.atan2(sag, Math.max(down, 1e-4));
  const hipFlex = ((hipToAnkle + beta) * 180) / Math.PI;
  // Positive abd is away from the midline. Right foot lateral (+lat) is abd;
  // left foot lateral is toward +right, so −lat is abd.
  const hipAbd = ((Math.atan2(side === "R" ? lat : -lat, Math.max(down, 1e-4)) * 180) / Math.PI);
  return { hipFlex, hipAbd, kneeFlex };
}

function legPhase(cycle: number, side: FootSide): number {
  return wrap01(side === "L" ? cycle : cycle - 0.5);
}
function inStance(psi: number, stanceFrac: number): boolean {
  return psi < stanceFrac;
}

type Internal = {
  options: WalkerOptions;
  timeS: number;
  phase: number;
  heading: number;
  comX: number;
  comZ: number;
  velX: number;
  velZ: number;
  footL: FootPlant;
  footR: FootPlant;
  targetL: FootPlant | null;
  targetR: FootPlant | null;
  liftL: FootPlant | null;
  liftR: FootPlant | null;
  stepsTaken: number;
  mode: WalkerMode;
  initiateT: number;
  /** 0 = standing pelvis/arms, 1 = walking waveform. Controller blend, not measured. */
  gaitBlend: number;
  last: WalkerSnapshot;
};

function stanceSet(phase: number, stanceFrac: number): FootSide[] {
  const out: FootSide[] = [];
  if (inStance(legPhase(phase, "L"), stanceFrac)) out.push("L");
  if (inStance(legPhase(phase, "R"), stanceFrac)) out.push("R");
  return out;
}

function predictLipm(com: Vec2, vel: Vec2, cop: Vec2, omega: number, T: number): { com: Vec2; vel: Vec2; xi: Vec2 } {
  const x = lipmStep(com.x, vel.x, cop.x, omega, Math.max(T, 0));
  const z = lipmStep(com.z, vel.z, cop.z, omega, Math.max(T, 0));
  return {
    com: v2(x.x, z.x),
    vel: v2(x.v, z.v),
    xi: v2(x.x + x.v / omega, z.x + z.v / omega),
  };
}

function timeToHeelStrike(phase: number, side: FootSide, periodS: number): number {
  const hs = side === "L" ? 0 : 0.5;
  const dp = wrap01(hs - phase);
  return (dp < 1e-9 ? 0 : dp) * periodS;
}

/** Time until the opposite foot's toe-off, i.e. the start of single support on `side`. */
function timeToSingleSupport(phase: number, side: FootSide, stanceFrac: number, periodS: number): number {
  const ev = side === "R" ? stanceFrac : wrap01(0.5 + stanceFrac);
  const dp = wrap01(ev - phase);
  return (dp < 1e-9 ? 0 : dp) * periodS;
}

/**
 * Nominal foot (stance + step length, ± half the measured stride width)
 * plus the predicted capture-point error at landing (Hof / Pratt).
 * Prediction uses a constant-COP LIPM over the remaining time to heel strike.
 */
function footTarget(
  stance: FootPlant,
  side: FootSide,
  heading: number,
  gait: ScaledGait,
  com: Vec2,
  vel: Vec2,
  z0: number,
  timeToLandS: number,
  timeToSsS: number,
  cop: Vec2,
  statureMm: number,
): FootPlant {
  const { fwd, right } = headingVec(heading);
  const omega = lipmOmega(z0);
  const pred = predictLipm(com, vel, cop, omega, timeToLandS);
  const vDes = scale2(fwd, gait.speedMps);
  const xiDes = add2(pred.com, scale2(vDes, 1 / omega));
  const err = sub2(pred.xi, xiDes);
  const latSign = side === "R" ? 1 : -1;
  // Shorten the nominal step when we are below the target speed (and
  // lengthen slightly when above) so the next vault can recover energy.
  // The gain and clamps are controller choices, not measured gait data.
  const speedNow = len2(vel);
  const slScale = gait.speedMps > 1e-6 ? clamp(1 + 0.6 * (speedNow / gait.speedMps - 1), 0.75, 1.15) : 1;
  const along = scale2(fwd, gait.stepLengthM * slScale);
  const lateral = scale2(right, latSign * (gait.strideWidthM / 2));
  const fromStance = add2(add2(stance.ankle, along), err);
  const sag = dot2(sub2(fromStance, pred.com), fwd);
  let planted = add2(add2(pred.com, scale2(fwd, sag)), add2(lateral, scale2(right, dot2(err, right))));
  // LIPM viability: orbital energy about the new mid-foot must be able
  // to vault (E = v² − ω² d² ≥ 0). If not, pull the foot back along
  // the heading until E = 0. This is the inverted-pendulum fall
  // condition (Kajita / Hof), not a measured step-length margin.
  // Energy is evaluated at the predicted start of single support, not at
  // heel strike: during double support the trailing foot can still hold
  // the COP, so E may be negative about the new mid-foot at HS without
  // a fall. If E < 0 at toe-off, pull the foot back until E = 0.
  const predSS = predictLipm(com, vel, cop, omega, timeToSsS);
  const mid = midFoot({ ankle: planted, heading }, statureMm);
  const vFwd = dot2(predSS.vel, fwd);
  const d = dot2(sub2(predSS.com, mid), fwd);
  const ev = vFwd * vFwd - omega * omega * d * d;
  if (omega > 0 && ev < 0) {
    const dMax = Math.abs(vFwd) / omega;
    const dClamped = clamp(d, -dMax, dMax);
    const midNew = sub2(predSS.com, scale2(fwd, dClamped));
    planted = add2(planted, sub2(midNew, mid));
  }
  return { ankle: planted, heading };
}

function lerp2(a: Vec2, b: Vec2, t: number): Vec2 {
  return add2(scale2(a, 1 - t), scale2(b, t));
}


function closestOnSegment(p: Vec2, a: Vec2, b: Vec2): Vec2 {
  const abx = b.x - a.x;
  const abz = b.z - a.z;
  const apx = p.x - a.x;
  const apz = p.z - a.z;
  const ab2 = abx * abx + abz * abz;
  const t = ab2 > 0 ? clamp((apx * abx + apz * abz) / ab2, 0, 1) : 0;
  return v2(a.x + abx * t, a.z + abz * t);
}

function clampToPolygon(p: Vec2, poly: Vec2[]): Vec2 {
  if (poly.length === 0) return p;
  if (poly.length === 1) return poly[0];
  if (poly.length === 2) return closestOnSegment(p, poly[0], poly[1]);
  if (pointInPolygon(p, poly)) return p;
  let best = poly[0];
  let bestD = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const q = closestOnSegment(p, poly[i], poly[(i + 1) % poly.length]);
    const d = Math.hypot(p.x - q.x, p.z - q.z);
    if (d < bestD) {
      bestD = d;
      best = q;
    }
  }
  return best;
}

/**
 * Capture-point COP law, clamped to the current support (Englsberger /
 * Hof): unconstrained p = ξ − v_des/ω0 = com + (v − v_des)/ω0, which
 * holds a constant desired velocity when it lies inside the BoS.
 */
function desiredCop(com: Vec2, vel: Vec2, heading: number, speedMps: number, z0: number, poly: Vec2[]): Vec2 {
  const omega = lipmOmega(z0);
  const { fwd } = headingVec(heading);
  const vDes = scale2(fwd, speedMps);
  const unconstrained = add2(com, scale2(sub2(vel, vDes), 1 / omega));
  return clampToPolygon(unconstrained, poly);
}

function currentCop(
  phase: number,
  dsFrac: number,
  stanceFrac: number,
  footL: FootPlant,
  footR: FootPlant,
  statureMm: number,
  com: Vec2,
): Vec2 {
  const stances = stanceSet(phase, stanceFrac);
  if (stances.length === 1) return midFoot(stances[0] === "L" ? footL : footR, statureMm);
  if (stances.length === 0) return com;
  // Linear COP transfer from trailing to leading foot during double support.
  // Schedule only, not a measured COP series.
  const midL = midFoot(footL, statureMm);
  const midR = midFoot(footR, statureMm);
  if (phase < 0.5) {
    return lerp2(midR, midL, clamp(phase / Math.max(dsFrac, 1e-6), 0, 1));
  }
  return lerp2(midL, midR, clamp((phase - 0.5) / Math.max(dsFrac, 1e-6), 0, 1));
}

function pelvisAngles(phase: number, blend: number): { tilt: number; obliq: number } {
  const standTilt = STANDING_PELVIC_TILT.deg;
  const standObliq = 0;
  // Two mild anterior-tilt peaks per cycle (conventional mid-stance timing,
  // not a measured series). Amplitudes are the Winiarski peaks.
  const sTilt = Math.sin(4 * Math.PI * phase);
  const walkTilt =
    sTilt >= 0
      ? GAIT_PELVIS.tiltMean + (GAIT_PELVIS.tiltPeakPlus - GAIT_PELVIS.tiltMean) * sTilt
      : GAIT_PELVIS.tiltMean + (GAIT_PELVIS.tiltMean - GAIT_PELVIS.tiltPeakMinus) * sTilt;
  // Left iliac crest high (+) around mid left stance (~0.30), right-high
  // around mid right stance (~0.80). Conventional timing, Winiarski peaks.
  const sOb = Math.sin(2 * Math.PI * (phase - 0.05));
  const walkObliq =
    sOb >= 0
      ? GAIT_PELVIS.obliqMean + (GAIT_PELVIS.obliqPeakPlus - GAIT_PELVIS.obliqMean) * sOb
      : GAIT_PELVIS.obliqMean + (GAIT_PELVIS.obliqMean - GAIT_PELVIS.obliqPeakMinus) * sOb;
  return {
    tilt: lerp(standTilt, walkTilt, blend),
    obliq: lerp(standObliq, walkObliq, blend),
  };
}

function moveToward(from: Vec2, to: Vec2, maxStep: number): Vec2 {
  const d = sub2(to, from);
  const L = len2(d);
  if (L <= maxStep || L < 1e-9) return to;
  return add2(from, scale2(d, maxStep / L));
}

function standingPlants(com: Vec2, heading: number, strideWidthM: number): { L: FootPlant; R: FootPlant } {
  const { right } = headingVec(heading);
  const lat = strideWidthM / 2;
  return {
    L: { ankle: add2(com, scale2(right, -lat)), heading },
    R: { ankle: add2(com, scale2(right, lat)), heading },
  };
}

function buildPose(
  phase: number,
  gait: ScaledGait,
  heading: number,
  com: Vec2,
  footL: FootPlant,
  footR: FootPlant,
  targetL: FootPlant | null,
  targetR: FootPlant | null,
  liftL: FootPlant | null,
  liftR: FootPlant | null,
  statureMm: number,
  massKg: number,
  z0: number,
  gaitBlend: number,
): { pose: PoseMap; body: BodySnapshot } {
  const k = statureScale(statureMm);
  const Lth = segLenM("thigh", statureMm);
  const Lsh = segLenM("shank", statureMm);
  const hipHalf = (BREADTH.bicristalMm * k) / 2000;
  const malleolus = (MALLEOLUS_MM * k) / 1000;
  const { fwd, right } = headingVec(heading);
  const stanceFrac = gait.stanceFrac;
  const stances = stanceSet(phase, stanceFrac);

  const ankleY = malleolus;
  const plants: Record<FootSide, FootPlant> = { L: footL, R: footR };

  // Swing ankle interpolation (xz only; y from pattern later).
  const swingAnkle = (side: FootSide, lift: FootPlant | null, target: FootPlant | null, psi: number): FootPlant => {
    const start = lift ?? plants[side];
    const end = target ?? plants[side];
    const u = clamp((psi - stanceFrac) / Math.max(1 - stanceFrac, 1e-6), 0, 1);
    // smoothstep, a controller curve, not a measured path
    const s = u * u * (3 - 2 * u);
    return { ankle: add2(scale2(start.ankle, 1 - s), scale2(end.ankle, s)), heading: end.heading };
  };

  const psiL = legPhase(phase, "L");
  const psiR = legPhase(phase, "R");
  if (!stances.includes("L")) plants.L = swingAnkle("L", liftL, targetL, psiL);
  if (!stances.includes("R")) plants.R = swingAnkle("R", liftR, targetR, psiR);

  // Pelvis height: low enough that every stance ankle is reachable.
  const Lleg = Lth + Lsh;
  let pelvisY = z0;
  const hipOf = (side: FootSide, py: number): Vec3 => {
    const lat = side === "R" ? hipHalf : -hipHalf;
    return { x: com.x + right.x * lat, y: py, z: com.z + right.z * lat };
  };
  for (const side of stances) {
    const hipRef = hipOf(side, 0);
    const horiz = Math.hypot(plants[side].ankle.x - hipRef.x, plants[side].ankle.z - hipRef.z);
    const maxY = ankleY + Math.sqrt(Math.max(Lleg * Lleg - horiz * horiz, 0));
    pelvisY = Math.min(pelvisY, maxY - 0.01);
  }
  pelvisY = Math.max(pelvisY, ankleY + 0.2);

  const pose: PoseMap = { ...restPoseMap() };
  const arms = catalogArmPose(phase);
  for (const id of Object.keys(arms)) {
    pose[id] = (arms[id] ?? 0) * gaitBlend;
  }
  const pelv = pelvisAngles(phase, gaitBlend);
  pose.pelvis_tilt = clampJoint("pelvis_tilt", pelv.tilt);
  pose.pelvis_obliq = clampJoint("pelvis_obliq", pelv.obliq);

  const applyLeg = (side: FootSide, psi: number) => {
    const s = side === "L" ? "l" : "r";
    const pattern = swingPattern(psi, stanceFrac);
    const hipP = hipOf(side, pelvisY);
    const planted = stances.includes(side);
    const ankle: Vec3 = { x: plants[side].ankle.x, y: ankleY, z: plants[side].ankle.z };
    if (planted) {
      const ik = ikLeg(hipP, ankle, fwd, right, side, Lth, Lsh);
      pose[`hip_flex_${s}`] = clampJoint(`hip_flex_${s}`, ik.hipFlex);
      pose[`hip_abd_${s}`] = clampJoint(`hip_abd_${s}`, ik.hipAbd);
      pose[`knee_flex_${s}`] = clampJoint(`knee_flex_${s}`, ik.kneeFlex);
      pose[`ankle_${s}`] = clampJoint(`ankle_${s}`, pattern.ankle);
    } else {
      // Late swing: blend pattern toward IK to the landing target so the
      // foot arrives at the capture-point placement.
      const u = clamp((psi - stanceFrac) / Math.max(1 - stanceFrac, 1e-6), 0, 1);
      const ik = ikLeg(hipP, ankle, fwd, right, side, Lth, Lsh);
      const blend = u * u; // commit more toward the end of swing
      pose[`hip_flex_${s}`] = clampJoint(`hip_flex_${s}`, lerp(pattern.hip, ik.hipFlex, blend));
      pose[`hip_abd_${s}`] = clampJoint(`hip_abd_${s}`, lerp(0, ik.hipAbd, blend));
      pose[`knee_flex_${s}`] = clampJoint(`knee_flex_${s}`, lerp(pattern.knee, ik.kneeFlex, blend));
      pose[`ankle_${s}`] = clampJoint(`ankle_${s}`, pattern.ankle);
    }
  };
  applyLeg("L", psiL);
  applyLeg("R", psiR);
  pose.ball_l = ballRollDeg(psiL, stanceFrac);
  pose.ball_r = ballRollDeg(psiR, stanceFrac);

  const body = getState(pose, { statureMm, massKg });
  return { pose, body };
}

function snapshotOf(w: Internal, gait: ScaledGait, statureMm: number, massKg: number, z0: number): WalkerSnapshot {
  const stances = stanceSet(w.phase, gait.stanceFrac);
  const { pose, body } = buildPose(
    w.phase,
    gait,
    w.heading,
    v2(w.comX, w.comZ),
    w.footL,
    w.footR,
    w.targetL,
    w.targetR,
    w.liftL,
    w.liftR,
    statureMm,
    massKg,
    z0,
    w.gaitBlend,
  );
  const com2 = v2(w.comX, w.comZ);
  const vel = v2(w.velX, w.velZ);
  const plants = stances.map((side) => ({ side, plant: side === "L" ? w.footL : w.footR }));
  const supportWorld = worldSupport(plants, statureMm, com2);
  const cp = capturePointOf({ x: w.comX, y: z0, z: w.comZ }, vel, z0);
  const inside = supportWorld.polygon.length >= 3 ? pointInPolygon(cp, supportWorld.polygon) : false;
  // During single stance a planned swing target may already contain ξ.
  let balanced = inside;
  if (!balanced) {
    const swing: FootSide | null = stances.length === 1 ? (stances[0] === "L" ? "R" : "L") : null;
    const target = swing === "L" ? w.targetL : swing === "R" ? w.targetR : null;
    if (swing && target) {
      const upcoming = worldSupport(
        [
          { side: stances[0], plant: stances[0] === "L" ? w.footL : w.footR },
          { side: swing, plant: target },
        ],
        statureMm,
        com2,
      );
      const margin = upcoming.polygon.length >= 3 ? signedEdgeDistance(cp, upcoming.polygon, pointInPolygon(cp, upcoming.polygon)) : -Infinity;
      balanced = margin >= -0.02;
    }
  }
  // Double-support / single-support: also accept a 2 cm toe tolerance (contact grid, not a measured threshold).
  if (!balanced && supportWorld.polygon.length >= 3) {
    balanced = signedEdgeDistance(cp, supportWorld.polygon, inside) >= -0.02;
  }
  return {
    pose,
    body,
    timeS: w.timeS,
    phase: w.phase,
    heading: w.heading,
    com: { x: w.comX, y: body.com.y, z: w.comZ },
    comVel: vel,
    capturePoint: cp,
    supportWorld,
    dynamicallyBalanced: balanced && stances.length > 0,
    speedMps: gait.speedMps,
    stepLengthM: gait.stepLengthM,
    cadenceSpm: gait.cadenceSpm,
    periodS: gait.periodS,
    stanceFeet: stances,
    footL: w.footL.ankle,
    footR: w.footR.ankle,
    stepsTaken: w.stepsTaken,
    mode: w.mode,
  };
}

function placeStandingFeet(gait: ScaledGait, heading: number): { L: FootPlant; R: FootPlant; com: Vec2; vel: Vec2 } {
  const plants = standingPlants(v2(0, 0), heading, gait.strideWidthM);
  return { L: plants.L, R: plants.R, com: v2(0, 0), vel: v2(0, 0) };
}

export function createWalker(options: WalkerOptions = {}): Walker {
  const init = (opts: WalkerOptions): Internal => {
    const statureMm = opts.statureMm && opts.statureMm > 0 ? opts.statureMm : ANSUR_STATURE_MM;
    const massKg = opts.massKg && opts.massKg > 0 ? opts.massKg : ANSUR_MASS_KG;
    const heading = opts.heading ?? 0;
    const gait = scaleHabitual(statureMm);
    const rest = getState(restPoseMap(), { statureMm, massKg });
    const z0 = rest.com.y;
    const planted = placeStandingFeet(gait, heading);
    const w: Internal = {
      options: { ...opts, statureMm, massKg },
      timeS: 0,
      phase: 0,
      heading,
      comX: planted.com.x,
      comZ: planted.com.z,
      velX: planted.vel.x,
      velZ: planted.vel.z,
      footL: planted.L,
      footR: planted.R,
      targetL: null,
      targetR: null,
      liftL: null,
      liftR: null,
      stepsTaken: 0,
      mode: "stand",
      initiateT: 0,
      gaitBlend: 0,
      last: null as unknown as WalkerSnapshot,
    };
    w.last = snapshotOf(w, gait, statureMm, massKg, z0);
    return w;
  };

  let w = init(options);

  const dims = () => {
    const statureMm = w.options.statureMm && w.options.statureMm > 0 ? w.options.statureMm : ANSUR_STATURE_MM;
    const massKg = w.options.massKg && w.options.massKg > 0 ? w.options.massKg : ANSUR_MASS_KG;
    const z0 = getState(restPoseMap(), { statureMm, massKg }).com.y;
    return { statureMm, massKg, z0 };
  };

  const applyLipm = (cop: Vec2, z0: number, hdt: number) => {
    const omega = lipmOmega(z0);
    const nx = lipmStep(w.comX, w.velX, cop.x, omega, hdt);
    const nz = lipmStep(w.comZ, w.velZ, cop.z, omega, hdt);
    w.comX = nx.x;
    w.velX = nx.v;
    w.comZ = nz.x;
    w.velZ = nz.v;
  };

  const startFirstStep = (statureMm: number, z0: number, gait: ScaledGait) => {
    // First swing is the left foot; right is the initial stance. Phase is
    // left toe-off so the existing swing machinery runs from standing.
    w.mode = "walk";
    w.phase = gait.stanceFrac;
    w.liftL = { ...w.footL };
    w.targetR = null;
    w.liftR = null;
    const comNow = v2(w.comX, w.comZ);
    const velNow = v2(w.velX, w.velZ);
    const cop = midFoot(w.footR, statureMm);
    w.targetL = footTarget(
      w.footR,
      "L",
      w.heading,
      gait,
      comNow,
      velNow,
      z0,
      timeToHeelStrike(w.phase, "L", gait.periodS),
      timeToSingleSupport(w.phase, "L", gait.stanceFrac, gait.periodS),
      cop,
      statureMm,
    );
  };

  const finishStop = (statureMm: number, z0: number, gait: ScaledGait, hdt: number) => {
    const comNow = v2(w.comX, w.comZ);
    const velNow = v2(w.velX, w.velZ);
    const omega = lipmOmega(z0);
    // Plant a standing pair under the capture point so p = ξ lies in the
    // BoS and LIPM orbital energy is 0: the COM comes to rest at ξ.
    // Instant relocation is a controller stop, not a measured termination.
    const xi = omega > 1e-6 ? v2(comNow.x + velNow.x / omega, comNow.z + velNow.z / omega) : comNow;
    const stand = standingPlants(xi, w.heading, gait.strideWidthM);
    w.footL = stand.L;
    w.footR = stand.R;
    w.liftL = null;
    w.liftR = null;
    w.targetL = null;
    w.targetR = null;
    w.phase = 0;
    const bos = worldSupport(
      [
        { side: "L", plant: w.footL },
        { side: "R", plant: w.footR },
      ],
      statureMm,
      comNow,
    );
    const cop = desiredCop(comNow, velNow, w.heading, 0, z0, bos.polygon);
    applyLipm(cop, z0, hdt);
    w.gaitBlend = Math.max(0, w.gaitBlend - hdt / 0.5);
    if (len2(v2(w.velX, w.velZ)) < STAND_SPEED) {
      w.mode = "stand";
      w.velX = 0;
      w.velZ = 0;
      const parked = standingPlants(v2(w.comX, w.comZ), w.heading, gait.strideWidthM);
      w.footL = parked.L;
      w.footR = parked.R;
      w.phase = 0;
      w.gaitBlend = 0;
      w.initiateT = 0;
    }
  };

  const api: Walker = {
    reset(opts) {
      w = init({ ...w.options, ...opts });
    },
    getState() {
      return w.last;
    },
    step(dt, input = {}) {
      const { statureMm, massKg, z0 } = dims();
      const hdt = clamp(dt, 0, 0.05);
      const maxTurn = w.options.maxTurnRate ?? Math.PI / 2;
      if (input.direction) {
        const target = Math.atan2(input.direction.z, input.direction.x);
        const err = wrapPi(target - w.heading);
        const cap = maxTurn * hdt;
        w.heading = wrapPi(w.heading + clamp(err, -cap, cap));
      }
      if (input.turnRate != null && Number.isFinite(input.turnRate)) {
        w.heading = wrapPi(w.heading + input.turnRate * hdt);
      }
      const habit = scaleHabitual(statureMm);
      const gait = scaleHabitual(statureMm, input.speed);
      const wantWalk = gait.speedMps >= STAND_SPEED;

      if (!wantWalk) {
        if (w.mode === "initiate") {
          w.mode = "stand";
          w.initiateT = 0;
          w.gaitBlend = 0;
          w.velX = 0;
          w.velZ = 0;
          const mid = scale2(add2(w.footL.ankle, w.footR.ankle), 0.5);
          w.comX = mid.x;
          w.comZ = mid.z;
          w.timeS += hdt;
          w.last = snapshotOf(w, habit, statureMm, massKg, z0);
          return w.last;
        }
        if (w.mode === "walk") w.mode = "stop";
        if (w.mode === "stand") {
          const mid = scale2(add2(w.footL.ankle, w.footR.ankle), 0.5);
          w.comX = lerp(w.comX, mid.x, 0.2);
          w.comZ = lerp(w.comZ, mid.z, 0.2);
          w.velX = 0;
          w.velZ = 0;
          w.gaitBlend = 0;
          w.timeS += hdt;
          w.last = snapshotOf(w, habit, statureMm, massKg, z0);
          return w.last;
        }
        w.timeS += hdt;
        finishStop(statureMm, z0, habit, hdt);
        w.last = snapshotOf(w, habit, statureMm, massKg, z0);
        return w.last;
      }

      if (w.mode === "stand") {
        w.mode = "initiate";
        w.initiateT = 0;
      }
      if (w.mode === "stop") {
        // Speed requested again: if both feet are down, restart from initiate.
        const stancesNow = stanceSet(w.phase, habit.stanceFrac);
        if (stancesNow.length === 2 || w.phase === 0) {
          w.mode = "initiate";
          w.initiateT = 0;
          w.targetL = null;
          w.targetR = null;
          w.liftL = null;
          w.liftR = null;
          w.phase = 0;
        } else {
          w.timeS += hdt;
          finishStop(statureMm, z0, habit, hdt);
          w.last = snapshotOf(w, habit, statureMm, massKg, z0);
          return w.last;
        }
      }

      if (w.mode === "initiate") {
        w.initiateT += hdt;
        w.timeS += hdt;
        // After APA onset, shift the COM over the initial (right) stance
        // mid-foot so single support does not start from a midline fall.
        // The duration is DP78V10; the path is a controller smoothstep,
        // not a measured APA displacement.
        const mid = scale2(add2(midFoot(w.footL, statureMm), midFoot(w.footR, statureMm)), 0.5);
        const stanceMid = midFoot(w.footR, statureMm);
        if (w.initiateT < GAIT_INITIATION.apaOnsetS) {
          w.comX = mid.x;
          w.comZ = mid.z;
          w.velX = 0;
          w.velZ = 0;
        } else {
          const u = clamp((w.initiateT - GAIT_INITIATION.apaOnsetS) / GAIT_INITIATION.apaDurationS, 0, 1);
          const s = u * u * (3 - 2 * u);
          const com = lerp2(mid, stanceMid, s);
          w.comX = com.x;
          w.comZ = com.z;
          w.velX = 0;
          w.velZ = 0;
        }
        w.gaitBlend = clamp((w.initiateT - GAIT_INITIATION.apaOnsetS) / GAIT_INITIATION.apaDurationS, 0, 1);
        if (w.initiateT >= GAIT_INITIATION.heelLiftS) {
          startFirstStep(statureMm, z0, habit);
        }
        w.last = snapshotOf(w, habit, statureMm, massKg, z0);
        return w.last;
      }

      const prev = w.phase;
      w.phase = wrap01(w.phase + hdt / gait.periodS);
      w.timeS += hdt;
      w.gaitBlend = 1;

      const leftTo = gait.stanceFrac;
      const rightHs = 0.5;
      const rightTo = wrap01(0.5 + gait.stanceFrac);
      const comNow = v2(w.comX, w.comZ);
      const velNow = v2(w.velX, w.velZ);

      if (crossed(prev, w.phase, 0) && prev !== 0) {
        w.footL = w.targetL ?? w.footL;
        w.stepsTaken += 1;
        w.liftL = null;
        w.targetL = null;
      }
      if (crossed(prev, w.phase, rightHs)) {
        w.footR = w.targetR ?? w.footR;
        w.stepsTaken += 1;
        w.liftR = null;
        w.targetR = null;
      }
      if (crossed(prev, w.phase, leftTo)) {
        w.liftL = { ...w.footL };
      }
      if (crossed(prev, w.phase, rightTo)) {
        w.liftR = { ...w.footR };
      }

      const stancesNow = stanceSet(w.phase, gait.stanceFrac);
      const stancePlants = stancesNow.map((side) => ({ side, plant: side === "L" ? w.footL : w.footR }));
      const bos = worldSupport(stancePlants, statureMm, comNow);
      const cop = desiredCop(comNow, velNow, w.heading, gait.speedMps, z0, bos.polygon);

      const maybeUpdate = (side: FootSide) => {
        const psi = legPhase(w.phase, side);
        if (inStance(psi, gait.stanceFrac)) return;
        const u = (psi - gait.stanceFrac) / Math.max(1 - gait.stanceFrac, 1e-6);
        if (u > 0.9 && (side === "L" ? w.targetL : w.targetR)) return;
        const stancePlant = side === "L" ? w.footR : w.footL;
        const target = footTarget(
          stancePlant,
          side,
          w.heading,
          gait,
          comNow,
          velNow,
          z0,
          timeToHeelStrike(w.phase, side, gait.periodS),
          timeToSingleSupport(w.phase, side, gait.stanceFrac, gait.periodS),
          cop,
          statureMm,
        );
        if (side === "L") w.targetL = target;
        else w.targetR = target;
      };
      maybeUpdate("L");
      maybeUpdate("R");
      applyLipm(cop, z0, hdt);

      w.last = snapshotOf(w, gait, statureMm, massKg, z0);
      return w.last;
    },
  };
  return api;
}
