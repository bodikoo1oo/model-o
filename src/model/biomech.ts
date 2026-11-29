/**
 * Engine-agnostic rigid-segment biomechanics for MANN-K.
 *
 * No React or Three.js. A 3D world can call `getState(pose)` every frame
 * and `stepGait(t)` to drive the named gait keyframes. Dynamic walking with
 * capture-point foot placement lives in `gait.ts` (`createWalker`).
 *
 * World frame: Y-up, X-forward, Z-to-the-person's-right. SI units (m, kg, N·m).
 * Gravity is (0, −g, 0) with g = 9.80665 m/s² (standard, not a body measurement).
 *
 * The kinematic tree is built from the pelvis. Hip width uses ANSUR II
 * bicristal breadth as a proxy for the inter-hip-centre distance (not a
 * measured acetabular separation). Shoulder width uses biacromial breadth,
 * placed at the cranial end of the upper trunk. Foot support uses ANSUR
 * foot length, ball-of-foot length, foot breadth and heel breadth; the ankle
 * sits Koh 2024 calcaneus length behind the heel end of that foot (bone
 * length, not a soft-tissue heel-to-ankle tape). Pelvic tilt (anterior +)
 * and obliquity (left iliac crest high +) are pose DOFs when present in
 * the pose map; rest is 0 so existing named poses stay unchanged.
 *
 * Gravity torques are the moment about each joint axis of the weight of
 * segments distal to that joint. They complement, and do not replace, the
 * static trunk-muscle table in `body.ts`, which is not pose-dependent.
 */
import {
  ANSUR_MASS_KG,
  ANSUR_STATURE_MM,
  BREADTH,
  CALCANEUS,
  FOOT_LENGTH_MM,
  BALL_FOOT_MM,
  SEGMENTS,
  inertiaAboutCom,
  statureScale,
  type SegId,
} from "./body.ts";
import { JOINTS, STATES } from "./catalog.ts";

export const G = 9.80665;

/** LIPM natural frequency ω0 = √(g / z0). z0 is the standing COM height. */
export function lipmOmega(comHeightM: number): number {
  const z0 = Math.max(comHeightM, 1e-4);
  return Math.sqrt(G / z0);
}

/**
 * Extrapolated COM / capture point in the horizontal plane
 * (Hof 2008, Gait Posture 27:192–198, ξ = x + ẋ/ω0;
 * Pratt et al. 2006 “Capture Point”).
 */
export function capturePointOf(com: Vec3, vel: Vec2, comHeightM: number): Vec2 {
  const w = lipmOmega(comHeightM);
  return { x: com.x + vel.x / w, z: com.z + vel.z / w };
}


export type Vec3 = { x: number; y: number; z: number };
export type Vec2 = { x: number; z: number };
export type PoseMap = Record<string, number>;

export type BiomechOptions = {
  statureMm?: number;
  massKg?: number;
  /** A sole point this close to the floor (m) counts as contact. */
  contactTolM?: number;
  /** Gait cycle duration in seconds for `stepGait`. */
  periodS?: number;
};

export type SegmentState = {
  id: string;
  label: string;
  mass: number;
  com: Vec3;
  inertia: { sag: number; trans: number; long: number };
  proximal: Vec3;
  distal: Vec3;
};

export type JointState = {
  id: string;
  label: string;
  position: Vec3;
  axis: Vec3;
  angleDeg: number;
  /** Gravity moment about the joint axis, N·m. Positive along `axis`. */
  gravityTorqueNm: number;
};

export type SupportState = {
  points: Vec2[];
  polygon: Vec2[];
  contactingFeet: ("L" | "R")[];
  comInside: boolean;
  /** Signed distance of the COM projection to the nearest edge, m. Negative = outside. */
  marginM: number;
};

export type BodySnapshot = {
  segments: SegmentState[];
  joints: JointState[];
  com: Vec3;
  mass: number;
  statureM: number;
  support: SupportState;
  balanced: boolean;
};

const GAIT_PHASES = ["strike", "mid", "push", "swing"] as const;
export type GaitPhase = (typeof GAIT_PHASES)[number];

type Side = "l" | "r";

type Mat3 = [number, number, number, number, number, number, number, number, number];

const I: Mat3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];

function v(x: number, y: number, z: number): Vec3 {
  return { x, y, z };
}
function add(a: Vec3, b: Vec3): Vec3 {
  return v(a.x + b.x, a.y + b.y, a.z + b.z);
}
function sub(a: Vec3, b: Vec3): Vec3 {
  return v(a.x - b.x, a.y - b.y, a.z - b.z);
}
function scale(a: Vec3, s: number): Vec3 {
  return v(a.x * s, a.y * s, a.z * s);
}
function dot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}
function cross(a: Vec3, b: Vec3): Vec3 {
  return v(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
}
function len(a: Vec3): number {
  return Math.hypot(a.x, a.y, a.z);
}
function norm(a: Vec3): Vec3 {
  const n = len(a);
  return n > 1e-12 ? scale(a, 1 / n) : v(0, 0, 0);
}
function mul(m: Mat3, a: Vec3): Vec3 {
  return v(m[0] * a.x + m[1] * a.y + m[2] * a.z, m[3] * a.x + m[4] * a.y + m[5] * a.z, m[6] * a.x + m[7] * a.y + m[8] * a.z);
}
function matMul(a: Mat3, b: Mat3): Mat3 {
  const col = (m: Mat3, i: number): Vec3 => v(m[i], m[i + 3], m[i + 6]);
  const c0 = mul(a, col(b, 0));
  const c1 = mul(a, col(b, 1));
  const c2 = mul(a, col(b, 2));
  return [c0.x, c1.x, c2.x, c0.y, c1.y, c2.y, c0.z, c1.z, c2.z];
}
/** Right-handed rotation about a unit axis, degrees. */
function rodrigues(axis: Vec3, deg: number): Mat3 {
  const u = norm(axis);
  const r = (deg * Math.PI) / 180;
  const c = Math.cos(r);
  const s = Math.sin(r);
  const t = 1 - c;
  const { x, y, z } = u;
  return [
    t * x * x + c,
    t * x * y - s * z,
    t * x * z + s * y,
    t * y * x + s * z,
    t * y * y + c,
    t * y * z - s * x,
    t * z * x - s * y,
    t * z * y + s * x,
    t * z * z + c,
  ];
}
function axisX(m: Mat3): Vec3 {
  return v(m[0], m[3], m[6]);
}
function axisY(m: Mat3): Vec3 {
  return v(m[1], m[4], m[7]);
}
function axisZ(m: Mat3): Vec3 {
  return v(m[2], m[5], m[8]);
}

type Frame = { o: Vec3; r: Mat3 };

function applyRot(f: Frame, rot: Mat3): Frame {
  return { o: f.o, r: matMul(f.r, rot) };
}

function jointAngle(pose: PoseMap, id: string): number {
  const j = JOINTS.find((item) => item.id === id);
  const raw = pose[id];
  const value = Number.isFinite(raw) ? raw : (j?.rest ?? 0);
  if (!j) return value;
  return Math.min(j.max, Math.max(j.min, value));
}

type BuiltSeg = SegmentState & { parentJoint?: string };
type BuiltJoint = JointState & { distalIds: string[] };

function segmentRow(id: SegId) {
  const row = SEGMENTS.find((item) => item.id === id);
  if (!row) throw new Error(`missing segment ${id}`);
  return row;
}

/**
 * comPct is from the proximal end. For trunk and head, proximal = cranial,
 * so the COM is measured from the top; we place those segments caudal-to-cranial
 * and therefore use (1 − comPct/100) from the caudal joint.
 */
function comFromCaudal(length: number, comPctFromProximal: number, proximalIsCranial: boolean): number {
  const fromProximal = (comPctFromProximal / 100) * length;
  return proximalIsCranial ? length - fromProximal : fromProximal;
}

export function restPoseMap(): PoseMap {
  return Object.fromEntries(JOINTS.map((joint) => [joint.id, joint.rest]));
}

export function getState(pose: PoseMap = {}, options: BiomechOptions = {}): BodySnapshot {
  const statureMm = options.statureMm && options.statureMm > 0 ? options.statureMm : ANSUR_STATURE_MM;
  const massKg = options.massKg && options.massKg > 0 ? options.massKg : ANSUR_MASS_KG;
  const contactTol = options.contactTolM ?? 0.02;
  const kScale = statureScale(statureMm);
  const L = (id: SegId) => (segmentRow(id).lengthMm * kScale) / 1000;
  const massOf = (id: SegId) => (segmentRow(id).massPct / 100) * massKg;
  const inertiaOf = (id: SegId, lengthM: number, mass: number) => {
    const row = segmentRow(id);
    return {
      sag: inertiaAboutCom(lengthM, mass, row.rSag),
      trans: inertiaAboutCom(lengthM, mass, row.rTrans),
      long: inertiaAboutCom(lengthM, mass, row.rLong),
    };
  };

  const hipHalf = (BREADTH.bicristalMm * kScale) / 2000;
  const shoulderHalf = (BREADTH.biacromialMm * kScale) / 2000;
  const footLen = (FOOT_LENGTH_MM * kScale) / 1000;
  const ball = (BALL_FOOT_MM * kScale) / 1000;
  const heelBack = (CALCANEUS.lengthMm * kScale) / 1000;
  const footHalf = (BREADTH.footMm * kScale) / 2000;
  const heelHalf = (BREADTH.heelMm * kScale) / 2000;

  const segments: BuiltSeg[] = [];
  const joints: BuiltJoint[] = [];

  const pushSeg = (s: BuiltSeg) => {
    segments.push(s);
  };
  const pushJoint = (j: BuiltJoint) => {
    joints.push(j);
  };

  const lenPelvis = L("pelvis");
  const lenMid = L("mid");
  const lenUp = L("up");
  const lenHead = L("head");
  const lenThigh = L("thigh");
  const lenShank = L("shank");
  const lenUarm = L("uarm");
  const lenFarm = L("farm");
  const lenHand = L("hand");

  // Pelvis: origin at mid-hips, +Y cranial.
  // Anterior tilt (+) rotates about +Z (toward +X). Obliquity (+) is left
  // crest high, a rotation about −X (left is −Z in this frame).
  let pelvis: Frame = { o: v(0, 0, 0), r: I };
  pelvis = applyRot(pelvis, rodrigues(v(0, 0, 1), jointAngle(pose, "pelvis_tilt")));
  pelvis = applyRot(pelvis, rodrigues(v(1, 0, 0), -jointAngle(pose, "pelvis_obliq")));

  const placeTrunk = (
    id: SegId,
    inst: string,
    parent: Frame,
    length: number,
    parentJointId: string | undefined,
  ): Frame => {
    const caudal = parent.o;
    const cranial = add(parent.o, mul(parent.r, v(0, length, 0)));
    const comY = comFromCaudal(length, segmentRow(id).comPct, true);
    const com = add(parent.o, mul(parent.r, v(0, comY, 0)));
    const mass = massOf(id);
    pushSeg({
      id: inst,
      label: segmentRow(id).label,
      mass,
      com,
      inertia: inertiaOf(id, length, mass),
      proximal: cranial,
      distal: caudal,
      parentJoint: parentJointId,
    });
    return { o: cranial, r: parent.r };
  };

  const midBase = placeTrunk("pelvis", "pelvis", pelvis, lenPelvis, undefined);

  // Lumbar: flexion (forward) about −parent Z so +flex tips the trunk toward +X;
  // lateral bend toward the person's right about +X; axial rotation about +Y
  // (positive turns the front toward −Z, the person's left).
  const lumbar = applyRot(
    applyRot(
      applyRot(midBase, rodrigues(v(0, 0, -1), jointAngle(pose, "lumbar_flex"))),
      rodrigues(v(1, 0, 0), jointAngle(pose, "lumbar_bend")),
    ),
    rodrigues(v(0, 1, 0), jointAngle(pose, "lumbar_rot")),
  );
  // Axes recorded in the parent (midBase) orientation, pre-child: use midBase.r
  const ax = (parent: Frame, local: Vec3) => norm(mul(parent.r, local));
  pushJoint({
    id: "lumbar_flex",
    label: "Поперек, згинання",
    position: midBase.o,
    axis: ax(midBase, v(0, 0, -1)),
    angleDeg: jointAngle(pose, "lumbar_flex"),
    gravityTorqueNm: 0,
    distalIds: [],
  });
  pushJoint({
    id: "lumbar_bend",
    label: "Поперек, нахил",
    position: midBase.o,
    axis: ax(midBase, v(1, 0, 0)),
    angleDeg: jointAngle(pose, "lumbar_bend"),
    gravityTorqueNm: 0,
    distalIds: [],
  });
  pushJoint({
    id: "lumbar_rot",
    label: "Поперек, поворот",
    position: midBase.o,
    axis: ax(midBase, v(0, 1, 0)),
    angleDeg: jointAngle(pose, "lumbar_rot"),
    gravityTorqueNm: 0,
    distalIds: [],
  });

  const midTop = placeTrunk("mid", "mid", lumbar, lenMid, "lumbar_flex");

  const thoracic = applyRot(
    applyRot(
      applyRot(midTop, rodrigues(v(0, 0, -1), jointAngle(pose, "thoracic_flex"))),
      rodrigues(v(1, 0, 0), jointAngle(pose, "thoracic_bend")),
    ),
    rodrigues(v(0, 1, 0), jointAngle(pose, "thoracic_rot")),
  );
  for (const [id, label, local] of [
    ["thoracic_flex", "Груди, згинання", v(0, 0, -1)],
    ["thoracic_bend", "Груди, нахил", v(1, 0, 0)],
    ["thoracic_rot", "Груди, поворот", v(0, 1, 0)],
  ] as const) {
    pushJoint({
      id,
      label,
      position: midTop.o,
      axis: ax(midTop, local),
      angleDeg: jointAngle(pose, id),
      gravityTorqueNm: 0,
      distalIds: [],
    });
  }

  const upTop = placeTrunk("up", "up", thoracic, lenUp, "thoracic_flex");

  const neck = applyRot(
    applyRot(
      applyRot(upTop, rodrigues(v(0, 0, -1), jointAngle(pose, "neck_flex"))),
      rodrigues(v(1, 0, 0), jointAngle(pose, "neck_bend")),
    ),
    rodrigues(v(0, 1, 0), jointAngle(pose, "neck_rot")),
  );
  for (const [id, label, local] of [
    ["neck_flex", "Шия, згинання", v(0, 0, -1)],
    ["neck_bend", "Шия, нахил", v(1, 0, 0)],
    ["neck_rot", "Шия, поворот", v(0, 1, 0)],
  ] as const) {
    pushJoint({
      id,
      label,
      position: upTop.o,
      axis: ax(upTop, local),
      angleDeg: jointAngle(pose, id),
      gravityTorqueNm: 0,
      distalIds: [],
    });
  }
  placeTrunk("head", "head", neck, lenHead, "neck_flex");

  const placeLimbChain = (side: Side) => {
    const sign = side === "r" ? 1 : -1;
    const hipPos = add(pelvis.o, mul(pelvis.r, v(0, 0, sign * hipHalf)));
    // Rest: local Y distal (down). Flexion about +Z swings the downward axis toward +X.
    // Abduction: right (+) about −X (toward +Z), left (+) about +X (toward −Z).
    const hip0: Frame = { o: hipPos, r: matMul(pelvis.r, rodrigues(v(1, 0, 0), 180)) };
    const hip = applyRot(
      applyRot(
        applyRot(hip0, rodrigues(v(0, 0, -1), jointAngle(pose, `hip_flex_${side}`))),
        rodrigues(v(-sign, 0, 0), jointAngle(pose, `hip_abd_${side}`)),
      ),
      rodrigues(v(0, 1, 0), jointAngle(pose, `hip_rot_${side}`)),
    );
    const thighDistal = add(hip.o, mul(hip.r, v(0, lenThigh, 0)));
    const thighMass = massOf("thigh");
    const thighCom = add(hip.o, mul(hip.r, v(0, comFromCaudal(lenThigh, segmentRow("thigh").comPct, false), 0)));
    pushSeg({
      id: `thigh_${side}`,
      label: side === "r" ? "Стегно П" : "Стегно Л",
      mass: thighMass,
      com: thighCom,
      inertia: inertiaOf("thigh", lenThigh, thighMass),
      proximal: hip.o,
      distal: thighDistal,
      parentJoint: `hip_flex_${side}`,
    });
    for (const [id, label, local] of [
      [`hip_flex_${side}`, side === "r" ? "Стегно П, згинання" : "Стегно Л, згинання", v(0, 0, -1)],
      [`hip_abd_${side}`, side === "r" ? "Стегно П, відведення" : "Стегно Л, відведення", v(-sign, 0, 0)],
      [`hip_rot_${side}`, side === "r" ? "Стегно П, ротація" : "Стегно Л, ротація", v(0, 1, 0)],
    ] as const) {
      pushJoint({
        id,
        label,
        position: hip0.o,
        axis: ax(hip0, local),
        angleDeg: jointAngle(pose, id),
        gravityTorqueNm: 0,
        distalIds: [],
      });
    }

    // Knee: +flex folds the shank backward (toward −X in rest).
    const knee0: Frame = { o: thighDistal, r: hip.r };
    const knee = applyRot(knee0, rodrigues(v(0, 0, 1), jointAngle(pose, `knee_flex_${side}`)));
    const shankDistal = add(knee.o, mul(knee.r, v(0, lenShank, 0)));
    const shankMass = massOf("shank");
    const shankCom = add(knee.o, mul(knee.r, v(0, comFromCaudal(lenShank, segmentRow("shank").comPct, false), 0)));
    pushSeg({
      id: `shank_${side}`,
      label: side === "r" ? "Гомілка П" : "Гомілка Л",
      mass: shankMass,
      com: shankCom,
      inertia: inertiaOf("shank", lenShank, shankMass),
      proximal: knee.o,
      distal: shankDistal,
      parentJoint: `knee_flex_${side}`,
    });
    pushJoint({
      id: `knee_flex_${side}`,
      label: side === "r" ? "Коліно П" : "Коліно Л",
      position: knee0.o,
      axis: ax(knee0, v(0, 0, 1)),
      angleDeg: jointAngle(pose, `knee_flex_${side}`),
      gravityTorqueNm: 0,
      distalIds: [],
    });

    // Ankle: foot +X toes, +Y dorsum, +Z to the person's right. Rest: foot x = shank x,
    // foot y = −shank y (dorsum is up while the hanging shank y points down). Sole is −footY.
    // +ankle (dorsiflex) rotates about +Z_foot; +subtalar about +X_foot.
    const sx = axisX(knee.r);
    const sy = axisY(knee.r);
    const fx = sx;
    const fy = scale(sy, -1);
    const fz = cross(fx, fy);
    const footRestR: Mat3 = [fx.x, fy.x, fz.x, fx.y, fy.y, fz.y, fx.z, fy.z, fz.z];
    const ankleBase: Frame = { o: shankDistal, r: footRestR };
    // +ankle (dorsiflex) about +Z_foot (person's right in rest if fz world +Z).
    const ankle = applyRot(
      applyRot(ankleBase, rodrigues(v(0, 0, 1), jointAngle(pose, `ankle_${side}`))),
      rodrigues(v(1, 0, 0), jointAngle(pose, `subtalar_${side}`)),
    );
    // Foot COM: de Leva from proximal (ankle). Long axis is +X (heel is −X by heelBack, toes +X).
    // Proximal end of the de Leva foot segment is not trivially the ankle; we place COM
    // along the foot long axis at comPct from the heel? de Leva foot proximal is typically
    // the ankle / heel end. Use comPct from the heel along +X, with the ankle at +heelBack from heel.
    const heel = add(ankle.o, mul(ankle.r, v(-heelBack, 0, 0)));
    const toe = add(heel, mul(ankle.r, v(footLen, 0, 0)));
    const footMass = massOf("foot");
    const footCom = add(heel, mul(ankle.r, v((segmentRow("foot").comPct / 100) * footLen, 0, 0)));
    pushSeg({
      id: `foot_${side}`,
      label: side === "r" ? "Стопа П" : "Стопа Л",
      mass: footMass,
      com: footCom,
      inertia: inertiaOf("foot", footLen, footMass),
      proximal: ankle.o,
      distal: toe,
      parentJoint: `ankle_${side}`,
    });
    pushJoint({
      id: `ankle_${side}`,
      label: side === "r" ? "Гомілка П" : "Гомілка Л",
      position: ankleBase.o,
      axis: ax(ankleBase, v(0, 0, 1)),
      angleDeg: jointAngle(pose, `ankle_${side}`),
      gravityTorqueNm: 0,
      distalIds: [],
    });
    pushJoint({
      id: `subtalar_${side}`,
      label: side === "r" ? "Підтаранний П" : "Підтаранний Л",
      position: ankleBase.o,
      axis: ax(ankleBase, v(1, 0, 0)),
      angleDeg: jointAngle(pose, `subtalar_${side}`),
      gravityTorqueNm: 0,
      distalIds: [],
    });

    const sole: Vec3[] = [
      add(heel, mul(ankle.r, v(0, 0, -heelHalf))),
      add(heel, mul(ankle.r, v(0, 0, heelHalf))),
      add(heel, mul(ankle.r, v(ball, 0, -footHalf))),
      add(heel, mul(ankle.r, v(ball, 0, footHalf))),
      add(heel, mul(ankle.r, v(footLen, 0, -footHalf * 0.6))),
      add(heel, mul(ankle.r, v(footLen, 0, footHalf * 0.6))),
    ];
    return { sole, side };
  };

  // Shoulder / arm. Shoulder JC at cranial end of upper trunk, ± biacromial/2.
  const placeArm = (side: Side) => {
    const sign = side === "r" ? 1 : -1;
    const shPos = add(upTop.o, mul(upTop.r, v(0, 0, sign * shoulderHalf)));
    const sh0: Frame = { o: shPos, r: matMul(upTop.r, rodrigues(v(1, 0, 0), 180)) };
    const shoulder = applyRot(
      applyRot(
        applyRot(sh0, rodrigues(v(0, 0, -1), jointAngle(pose, `shoulder_flex_${side}`))),
        rodrigues(v(-sign, 0, 0), jointAngle(pose, `shoulder_abd_${side}`)),
      ),
      rodrigues(v(0, 1, 0), jointAngle(pose, `shoulder_rot_${side}`)),
    );
    const uarmDistal = add(shoulder.o, mul(shoulder.r, v(0, lenUarm, 0)));
    const uarmMass = massOf("uarm");
    pushSeg({
      id: `uarm_${side}`,
      label: side === "r" ? "Плече П" : "Плече Л",
      mass: uarmMass,
      com: add(shoulder.o, mul(shoulder.r, v(0, comFromCaudal(lenUarm, segmentRow("uarm").comPct, false), 0))),
      inertia: inertiaOf("uarm", lenUarm, uarmMass),
      proximal: shoulder.o,
      distal: uarmDistal,
      parentJoint: `shoulder_flex_${side}`,
    });
    for (const [id, label, local] of [
      [`shoulder_flex_${side}`, side === "r" ? "Плече П, згинання" : "Плече Л, згинання", v(0, 0, -1)],
      [`shoulder_abd_${side}`, side === "r" ? "Плече П, відведення" : "Плече Л, відведення", v(-sign, 0, 0)],
      [`shoulder_rot_${side}`, side === "r" ? "Плече П, ротація" : "Плече Л, ротація", v(0, 1, 0)],
    ] as const) {
      pushJoint({
        id,
        label,
        position: sh0.o,
        axis: ax(sh0, local),
        angleDeg: jointAngle(pose, id),
        gravityTorqueNm: 0,
        distalIds: [],
      });
    }
    // Elbow +flex brings the hand forward (toward +X at rest).
    const el0: Frame = { o: uarmDistal, r: shoulder.r };
    const elbow = applyRot(
      applyRot(el0, rodrigues(v(0, 0, -1), jointAngle(pose, `elbow_flex_${side}`))),
      rodrigues(v(0, 1, 0), jointAngle(pose, `forearm_pro_${side}`)),
    );
    const farmDistal = add(elbow.o, mul(elbow.r, v(0, lenFarm, 0)));
    const farmMass = massOf("farm");
    pushSeg({
      id: `farm_${side}`,
      label: side === "r" ? "Передпліччя П" : "Передпліччя Л",
      mass: farmMass,
      com: add(elbow.o, mul(elbow.r, v(0, comFromCaudal(lenFarm, segmentRow("farm").comPct, false), 0))),
      inertia: inertiaOf("farm", lenFarm, farmMass),
      proximal: elbow.o,
      distal: farmDistal,
      parentJoint: `elbow_flex_${side}`,
    });
    pushJoint({
      id: `elbow_flex_${side}`,
      label: side === "r" ? "Лікоть П" : "Лікоть Л",
      position: el0.o,
      axis: ax(el0, v(0, 0, -1)),
      angleDeg: jointAngle(pose, `elbow_flex_${side}`),
      gravityTorqueNm: 0,
      distalIds: [],
    });
    pushJoint({
      id: `forearm_pro_${side}`,
      label: side === "r" ? "Передпліччя П, пронація" : "Передпліччя Л, пронація",
      position: el0.o,
      axis: ax(el0, v(0, 1, 0)),
      angleDeg: jointAngle(pose, `forearm_pro_${side}`),
      gravityTorqueNm: 0,
      distalIds: [],
    });
    const wr0: Frame = { o: farmDistal, r: elbow.r };
    const wrist = applyRot(
      applyRot(wr0, rodrigues(v(0, 0, -1), jointAngle(pose, `wrist_flex_${side}`))),
      rodrigues(v(1, 0, 0), jointAngle(pose, `wrist_dev_${side}`)),
    );
    const handDistal = add(wrist.o, mul(wrist.r, v(0, lenHand, 0)));
    const handMass = massOf("hand");
    pushSeg({
      id: `hand_${side}`,
      label: side === "r" ? "Кисть П" : "Кисть Л",
      mass: handMass,
      com: add(wrist.o, mul(wrist.r, v(0, comFromCaudal(lenHand, segmentRow("hand").comPct, false), 0))),
      inertia: inertiaOf("hand", lenHand, handMass),
      proximal: wrist.o,
      distal: handDistal,
      parentJoint: `wrist_flex_${side}`,
    });
    pushJoint({
      id: `wrist_flex_${side}`,
      label: side === "r" ? "Зап’ясток П" : "Зап’ясток Л",
      position: wr0.o,
      axis: ax(wr0, v(0, 0, -1)),
      angleDeg: jointAngle(pose, `wrist_flex_${side}`),
      gravityTorqueNm: 0,
      distalIds: [],
    });
    pushJoint({
      id: `wrist_dev_${side}`,
      label: side === "r" ? "Зап’ясток П, відхилення" : "Зап’ясток Л, відхилення",
      position: wr0.o,
      axis: ax(wr0, v(1, 0, 0)),
      angleDeg: jointAngle(pose, `wrist_dev_${side}`),
      gravityTorqueNm: 0,
      distalIds: [],
    });
  };

  const soles: Record<"L" | "R", Vec3[]> = { L: [], R: [] };
  for (const side of ["l", "r"] as const) {
    const result = placeLimbChain(side);
    soles[side === "r" ? "R" : "L"] = result.sole;
    placeArm(side);
  }

  // Ground the figure so the lowest sole point (or any body point if no soles) sits on y=0.
  let minY = Infinity;
  for (const pts of Object.values(soles)) {
    for (const p of pts) minY = Math.min(minY, p.y);
  }
  if (!Number.isFinite(minY)) {
    for (const s of segments) minY = Math.min(minY, s.com.y);
  }
  const lift = (p: Vec3): Vec3 => v(p.x, p.y - minY, p.z);
  for (const s of segments) {
    s.com = lift(s.com);
    s.proximal = lift(s.proximal);
    s.distal = lift(s.distal);
  }
  for (const j of joints) j.position = lift(j.position);
  for (const key of ["L", "R"] as const) {
    soles[key] = soles[key].map(lift);
  }

  // Distal sets for gravity torques: walk from the named parent joint.
  const children: Record<string, string[]> = {};
  for (const s of segments) {
    if (!s.parentJoint) continue;
    (children[s.parentJoint] ??= []).push(s.id);
  }
  // Joints that share a location (flex/bend/rot) should all "own" the same distal segments.
  const trunkBundles: [string, string[]][] = [
    ["lumbar_flex", ["lumbar_flex", "lumbar_bend", "lumbar_rot"]],
    ["thoracic_flex", ["thoracic_flex", "thoracic_bend", "thoracic_rot"]],
    ["neck_flex", ["neck_flex", "neck_bend", "neck_rot"]],
  ];
  const sideBundles = (side: Side): [string, string[]][] => [
    [`hip_flex_${side}`, [`hip_flex_${side}`, `hip_abd_${side}`, `hip_rot_${side}`]],
    [`shoulder_flex_${side}`, [`shoulder_flex_${side}`, `shoulder_abd_${side}`, `shoulder_rot_${side}`]],
    [`elbow_flex_${side}`, [`elbow_flex_${side}`, `forearm_pro_${side}`]],
    [`wrist_flex_${side}`, [`wrist_flex_${side}`, `wrist_dev_${side}`]],
    [`ankle_${side}`, [`ankle_${side}`, `subtalar_${side}`]],
  ];
  const aliases: Record<string, string> = {};
  for (const [primary, group] of [...trunkBundles, ...sideBundles("l"), ...sideBundles("r")]) {
    for (const id of group) aliases[id] = primary;
  }

  const distalCache = new Map<string, string[]>();
  const collectDistal = (primary: string, seen: Set<string>): string[] => {
    if (distalCache.has(primary)) return distalCache.get(primary)!;
    const out: string[] = [];
    const visitJoint = (jid: string) => {
      for (const sid of children[jid] ?? []) {
        if (seen.has(sid)) continue;
        seen.add(sid);
        out.push(sid);
        // continue through joints whose parent segment is this one — we use naming:
        // after thigh_l comes knee_flex_l, etc. Collect every segment farther along
        // the same chain using parentJoint links already stored.
      }
    };
    visitJoint(primary);
    // Also collect segments whose parentJoint aliases to a joint that sits on a
    // just-collected segment (walk until stable).
    let grew = true;
    while (grew) {
      grew = false;
      for (const s of segments) {
        if (seen.has(s.id) || !s.parentJoint) continue;
        // A segment is distal to `primary` if its parent joint is on a collected
        // segment or is the primary (or an alias).
        const parent = joints.find((j) => j.id === s.parentJoint);
        if (!parent) continue;
        const parentIsRoot = aliases[s.parentJoint] === primary || s.parentJoint === primary;
        const parentOnCollected = segments.some(
          (ps) =>
            seen.has(ps.id) &&
            (len(sub(parent.position, ps.distal)) < 1e-9 || len(sub(parent.position, ps.proximal)) < 1e-9),
        );
        if (parentIsRoot || parentOnCollected) {
          seen.add(s.id);
          out.push(s.id);
          grew = true;
        }
      }
    }
    distalCache.set(primary, out);
    return out;
  };

  const segById = new Map(segments.map((s) => [s.id, s]));
  for (const j of joints) {
    const primary = aliases[j.id] ?? j.id;
    const distal = collectDistal(primary, new Set());
    j.distalIds = distal;
    let moment = v(0, 0, 0);
    for (const id of distal) {
      const s = segById.get(id);
      if (!s) continue;
      const r = sub(s.com, j.position);
      const fg = v(0, -s.mass * G, 0);
      moment = add(moment, cross(r, fg));
    }
    j.gravityTorqueNm = dot(moment, j.axis);
  }

  const mass = segments.reduce((sum, s) => sum + s.mass, 0);
  const com = scale(
    segments.reduce((acc, s) => add(acc, scale(s.com, s.mass)), v(0, 0, 0)),
    mass > 0 ? 1 / mass : 0,
  );

  const contactingFeet: ("L" | "R")[] = [];
  const contactPts: Vec3[] = [];
  for (const foot of ["L", "R"] as const) {
    const pts = soles[foot];
    if (pts.some((p) => p.y <= contactTol)) {
      contactingFeet.push(foot);
      for (const p of pts) {
        if (p.y <= contactTol + 0.01) contactPts.push(p);
      }
    }
  }
  const points2 = contactPts.map((p) => ({ x: p.x, z: p.z }));
  const polygon = convexHull(points2);
  const com2 = { x: com.x, z: com.z };
  const inside = polygon.length >= 3 ? pointInPolygon(com2, polygon) : false;
  const margin = polygon.length >= 3 ? signedEdgeDistance(com2, polygon, inside) : 0;
  const support: SupportState = {
    points: points2,
    polygon,
    contactingFeet,
    comInside: inside,
    marginM: margin,
  };

  return {
    segments: segments.map(({ parentJoint: _p, ...s }) => s),
    joints: joints.map(({ distalIds: _d, ...j }) => j),
    com,
    mass,
    statureM: statureMm / 1000,
    support,
    balanced: inside && contactingFeet.length > 0,
  };
}

export function convexHull(points: Vec2[]): Vec2[] {
  const pts = points
    .slice()
    .sort((a, b) => (a.x === b.x ? a.z - b.z : a.x - b.x))
    .filter((p, i, arr) => i === 0 || p.x !== arr[i - 1].x || p.z !== arr[i - 1].z);
  if (pts.length <= 2) return pts;
  const cross2 = (o: Vec2, a: Vec2, b: Vec2) => (a.x - o.x) * (b.z - o.z) - (a.z - o.z) * (b.x - o.x);
  const lower: Vec2[] = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross2(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper: Vec2[] = [];
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i];
    while (upper.length >= 2 && cross2(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  lower.pop();
  upper.pop();
  return lower.concat(upper);
}

export function pointInPolygon(p: Vec2, poly: Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    const intersect = a.z > p.z !== b.z > p.z && p.x < ((b.x - a.x) * (p.z - a.z)) / (b.z - a.z + 1e-15) + a.x;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function signedEdgeDistance(p: Vec2, poly: Vec2[], inside: boolean): number {
  let min = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const d = pointToSegment(p, a, b);
    min = Math.min(min, d);
  }
  if (!Number.isFinite(min)) return 0;
  return inside ? min : -min;
}

function pointToSegment(p: Vec2, a: Vec2, b: Vec2): number {
  const abx = b.x - a.x;
  const abz = b.z - a.z;
  const apx = p.x - a.x;
  const apz = p.z - a.z;
  const ab2 = abx * abx + abz * abz;
  const t = ab2 > 0 ? Math.max(0, Math.min(1, (apx * abx + apz * abz) / ab2)) : 0;
  return Math.hypot(apx - abx * t, apz - abz * t);
}

function gaitKeyframes(): { id: GaitPhase; pose: PoseMap }[] {
  return GAIT_PHASES.map((phase) => {
    const spec = STATES.find((item) => item.id === `gait_${phase}`);
    return { id: phase, pose: { ...restPoseMap(), ...(spec?.pose ?? {}) } };
  });
}

function lerpPose(a: PoseMap, b: PoseMap, t: number): PoseMap {
  const out: PoseMap = { ...restPoseMap() };
  const ids = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const id of ids) {
    const av = a[id] ?? 0;
    const bv = b[id] ?? 0;
    out[id] = av + (bv - av) * t;
  }
  return out;
}

/**
 * Interpolate the four named gait poses over one cycle of `periodS`
 * (default 1.2 s, a typical walking period). The in-app playback can pass
 * a slower period if it wants to match the old 1.2 s-per-phase stepping.
 */
export function stepGait(
  tSeconds: number,
  options: BiomechOptions = {},
): { pose: PoseMap; state: BodySnapshot; phase: GaitPhase; phaseT: number; cycleT: number } {
  const period = options.periodS && options.periodS > 0 ? options.periodS : 1.2;
  const frames = gaitKeyframes();
  const n = frames.length;
  const cycleT = ((tSeconds % period) + period) % period;
  const u = (cycleT / period) * n;
  const i = Math.floor(u) % n;
  const phaseT = u - Math.floor(u);
  const pose = lerpPose(frames[i].pose, frames[(i + 1) % n].pose, phaseT);
  const state = getState(pose, options);
  return { pose, state, phase: frames[i].id, phaseT, cycleT };
}
