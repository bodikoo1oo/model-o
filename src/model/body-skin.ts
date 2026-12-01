/**
 * Procedural female body surface for the skin layer.
 *
 * Built from the same ANSUR II girths, breadths and segment lengths that
 * drive the schematic rig. Cross-sections are ellipses (or tapered
 * capsules) sized so a tape around them matches the measured
 * circumference when a breadth is also known; otherwise a circular
 * section of r = C / 2π is used.
 *
 * Shape that is not a measurement is a modelling heuristic and is
 * marked as such: lumbar/cervical curve of the centerline, buttock
 * and breast *placement* relative to the chest/hip section (volumes
 * themselves come from the catalog / NAC and internipple), facial
 * proportions, finger spacing, and the smooth-union radii that hide
 * joints. Those are not invented tape values.
 *
 * The mesh is a single implicit surface (smooth-union of the
 * segments) polygonised in the rest pose, then linear-blend skinned
 * to the existing joint graph so it deforms with the pose.
 */
import * as THREE from "three";
import { DIGITS, FOOT_RAYS } from "./body.ts";

export type BodySkinMeasures = {
  hipY: number;
  len: {
    head: number;
    up: number;
    mid: number;
    pelvis: number;
    uarm: number;
    farm: number;
    hand: number;
    thigh: number;
    shank: number;
    foot: number;
  };
  rHead: number;
  rNeck: number;
  rChest: number;
  rWaist: number;
  rThigh: number;
  rThighLow: number;
  rCalf: number;
  rAnkle: number;
  rBiceps: number;
  rFore: number;
  rWrist: number;
  hipBreadth: number;
  hipDepth: number;
  shoulderX: number;
  hipX: number;
  handW: number;
  footW: number;
  heelW: number;
  palm: number;
  footH: number;
  neckLen: number;
  rShoulder: number;
  bustR: number;
  breastRightR: number;
  nipX: number;
  areolaR: number;
  heelBack: number;
  calcH: number;
  archH: number;
  footLen: number;
  ballAt: number;
  elbowBreadth: number;
  kneeR: number;
  halluxAbdDeg: number;
};

export type SkinJoints = {
  pelvis: THREE.Object3D;
  lumbar: THREE.Object3D;
  thoracic: THREE.Object3D;
  neck: THREE.Object3D;
  head: THREE.Object3D;
  shoulderL: THREE.Object3D;
  elbowL: THREE.Object3D;
  wristL: THREE.Object3D;
  shoulderR: THREE.Object3D;
  elbowR: THREE.Object3D;
  wristR: THREE.Object3D;
  hipL: THREE.Object3D;
  kneeL: THREE.Object3D;
  ankleL: THREE.Object3D;
  ballL: THREE.Object3D;
  hipR: THREE.Object3D;
  kneeR: THREE.Object3D;
  ankleR: THREE.Object3D;
  ballR: THREE.Object3D;
};

export const SKIN_BONES = [
  "pelvis",
  "lumbar",
  "thoracic",
  "neck",
  "head",
  "shoulderL",
  "elbowL",
  "wristL",
  "shoulderR",
  "elbowR",
  "wristR",
  "hipL",
  "kneeL",
  "ankleL",
  "ballL",
  "hipR",
  "kneeR",
  "ankleR",
  "ballR",
] as const;

export type SkinBoneName = (typeof SKIN_BONES)[number];

const EPS = 1e-6;

function smin(a: number, b: number, k: number): number {
  if (k <= 1e-8) return Math.min(a, b);
  const h = Math.min(1, Math.max(0, 0.5 + (0.5 * (b - a)) / k));
  return Math.min(a, b) - k * h * (1 - h);
}

function smax(a: number, b: number, k: number): number {
  return -smin(-a, -b, k);
}

function sdEllipsoid(px: number, py: number, pz: number, rx: number, ry: number, rz: number): number {
  const qx = px / rx;
  const qy = py / ry;
  const qz = pz / rz;
  const q = Math.hypot(qx, qy, qz);
  return (q - 1) * Math.min(rx, ry, rz);
}

function sdSphere(px: number, py: number, pz: number, r: number): number {
  return Math.hypot(px, py, pz) - r;
}

function sdTaperedCapsule(
  px: number,
  py: number,
  pz: number,
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  ra: number,
  rb: number,
): number {
  const abx = bx - ax;
  const aby = by - ay;
  const abz = bz - az;
  const apx = px - ax;
  const apy = py - ay;
  const apz = pz - az;
  const ab2 = abx * abx + aby * aby + abz * abz;
  const t = ab2 > EPS ? Math.min(1, Math.max(0, (apx * abx + apy * aby + apz * abz) / ab2)) : 0;
  const r = ra + (rb - ra) * t;
  const cx = ax + abx * t;
  const cy = ay + aby * t;
  const cz = az + abz * t;
  return Math.hypot(px - cx, py - cy, pz - cz) - r;
}

function sdRoundedBox(px: number, py: number, pz: number, hx: number, hy: number, hz: number, r: number): number {
  const qx = Math.abs(px) - hx + r;
  const qy = Math.abs(py) - hy + r;
  const qz = Math.abs(pz) - hz + r;
  const ox = Math.max(qx, 0);
  const oy = Math.max(qy, 0);
  const oz = Math.max(qz, 0);
  const outside = Math.hypot(ox, oy, oz);
  const inside = Math.min(Math.max(qx, qy, qz), 0);
  return outside + inside - r;
}

function sdEllipse2(x: number, z: number, rx: number, rz: number): number {
  const qx = x / Math.max(rx, EPS);
  const qz = z / Math.max(rz, EPS);
  const q = Math.hypot(qx, qz);
  return (q - 1) * Math.min(rx, rz);
}

type Station = { y: number; rx: number; rz: number; cz: number };

function lerpStation(a: Station, b: Station, t: number): Station {
  return {
    y: a.y + (b.y - a.y) * t,
    rx: a.rx + (b.rx - a.rx) * t,
    rz: a.rz + (b.rz - a.rz) * t,
    cz: a.cz + (b.cz - a.cz) * t,
  };
}

function sampleStations(y: number, stations: Station[]): Station {
  if (y <= stations[0].y) return stations[0];
  const last = stations[stations.length - 1];
  if (y >= last.y) return last;
  for (let i = 0; i < stations.length - 1; i++) {
    if (y <= stations[i + 1].y) {
      const span = stations[i + 1].y - stations[i].y || 1;
      const t = (y - stations[i].y) / span;
      const s = t * t * (3 - 2 * t);
      return lerpStation(stations[i], stations[i + 1], s);
    }
  }
  return last;
}

export type RestLandmarks = {
  shoulderL: THREE.Vector3;
  shoulderR: THREE.Vector3;
  elbowL: THREE.Vector3;
  elbowR: THREE.Vector3;
  wristL: THREE.Vector3;
  wristR: THREE.Vector3;
  hipL: THREE.Vector3;
  hipR: THREE.Vector3;
  kneeL: THREE.Vector3;
  kneeR: THREE.Vector3;
  ankleL: THREE.Vector3;
  ankleR: THREE.Vector3;
  ballL: THREE.Vector3;
  ballR: THREE.Vector3;
  pelvis: THREE.Vector3;
  lumbar: THREE.Vector3;
  thoracic: THREE.Vector3;
  neck: THREE.Vector3;
  head: THREE.Vector3;
  bustL: THREE.Vector3;
  bustR: THREE.Vector3;
};

/** Rest-pose joint centres from the same lengths used by the rig. */
export function restLandmarks(m: BodySkinMeasures): RestLandmarks {
  const yP = m.hipY;
  const yL = yP + m.len.pelvis;
  const yT = yL + m.len.mid;
  const yN = yT + m.len.up;
  const yH = yN + m.neckLen;
  const shY = yT + m.len.up * 0.42;
  const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const shoulderL = v(m.shoulderX, shY, 0);
  const shoulderR = v(-m.shoulderX, shY, 0);
  const elbowL = v(m.shoulderX, shY - m.len.uarm, 0);
  const elbowR = v(-m.shoulderX, shY - m.len.uarm, 0);
  const wristL = v(m.shoulderX, shY - m.len.uarm - m.len.farm, 0);
  const wristR = v(-m.shoulderX, shY - m.len.uarm - m.len.farm, 0);
  const hipL = v(m.hipX, yP, 0);
  const hipR = v(-m.hipX, yP, 0);
  const kneeL = v(m.hipX, yP - m.len.thigh, 0);
  const kneeR = v(-m.hipX, yP - m.len.thigh, 0);
  const ankleL = v(m.hipX, yP - m.len.thigh - m.len.shank, 0);
  const ankleR = v(-m.hipX, yP - m.len.thigh - m.len.shank, 0);
  const ballZ = m.ballAt - m.heelBack;
  const ballL = v(m.hipX, ankleL.y - m.footH * 0.35, ballZ);
  const ballR = v(-m.hipX, ankleR.y - m.footH * 0.35, ballZ);
  const chestFront = Math.sqrt(Math.max(m.rChest * m.rChest - m.nipX * m.nipX, 0.0004));
  return {
    shoulderL,
    shoulderR,
    elbowL,
    elbowR,
    wristL,
    wristR,
    hipL,
    hipR,
    kneeL,
    kneeR,
    ankleL,
    ankleR,
    ballL,
    ballR,
    pelvis: v(0, yP, 0),
    lumbar: v(0, yL, 0),
    thoracic: v(0, yT, 0),
    neck: v(0, yN, 0),
    head: v(0, yH, 0.008),
    bustL: v(m.nipX, shY, chestFront * 0.55),
    bustR: v(-m.nipX, shY, chestFront * 0.55),
  };
}

function torsoStations(m: BodySkinMeasures): Station[] {
  const yP = m.hipY;
  const yL = yP + m.len.pelvis;
  const yT = yL + m.len.mid;
  const yN = yT + m.len.up;
  // Heuristic: a little posterior at the buttocks, a little anterior at
  // the chest. Not a measured spinal curve.
  return [
    { y: yP - 0.02, rx: m.hipBreadth * 0.38, rz: m.hipDepth * 0.62, cz: 0.015 },
    { y: yP + m.len.pelvis * 0.08, rx: m.hipBreadth * 0.46, rz: m.hipDepth * 0.78, cz: -m.hipDepth * 0.04 },
    { y: yP + m.len.pelvis * 0.22, rx: m.hipBreadth * 0.5, rz: m.hipDepth * 0.92, cz: -m.hipDepth * 0.12 },
    { y: yP + m.len.pelvis * 0.42, rx: m.hipBreadth * 0.48, rz: m.hipDepth * 0.88, cz: -m.hipDepth * 0.08 },
    { y: yL, rx: m.rWaist * 0.98, rz: m.rWaist * 0.82, cz: 0.0 },
    { y: yL + m.len.mid * 0.45, rx: m.rWaist * 0.45 + m.rChest * 0.55, rz: m.rWaist * 0.4 + m.rChest * 0.5, cz: 0.012 },
    { y: yT, rx: m.rChest * 1.02, rz: m.rChest * 0.78, cz: 0.018 },
    { y: yT + m.len.up * 0.42, rx: Math.max(m.rChest * 1.04, m.rShoulder * 0.92), rz: m.rChest * 0.72, cz: 0.016 },
    { y: yT + m.len.up * 0.55, rx: m.rShoulder * 0.98, rz: m.rChest * 0.62, cz: 0.004 },
    { y: yN - 0.01, rx: (m.rShoulder + m.rNeck) * 0.42, rz: m.rNeck * 1.15, cz: 0.004 },
    { y: yN + m.neckLen * 0.15, rx: m.rNeck * 1.05, rz: m.rNeck * 1.02, cz: 0.006 },
  ];
}

function sdTorso(px: number, py: number, pz: number, m: BodySkinMeasures, stations: Station[]): number {
  const st = sampleStations(py, stations);
  const below = Math.max(st.y - (m.hipY + m.len.pelvis + m.len.mid + m.len.up + m.neckLen), 0);
  const above = Math.max(py - (m.hipY + m.len.pelvis + m.len.mid + m.len.up + m.neckLen * 0.35), 0);
  // Ellipse in the local xz of this station, plus a soft clamp in y so the
  // loft does not extend as a cylinder past the neck base.
  const e = sdEllipse2(px, pz - st.cz, st.rx, st.rz);
  const yPad = 0.03;
  const yLow = m.hipY - 0.04;
  const yHigh = m.hipY + m.len.pelvis + m.len.mid + m.len.up + m.neckLen * 0.2;
  const yBound = Math.max(yLow - py, py - yHigh) - yPad * 0;
  // Approximate a 3-D surface by taking the ellipse and limiting y with a
  // large blend at the ends only.
  if (py < yLow) return Math.hypot(Math.max(e, 0), yLow - py) + Math.min(e, 0);
  if (py > yHigh) return Math.hypot(Math.max(e, 0), py - yHigh) + Math.min(e, 0);
  void below;
  void above;
  void yBound;
  return e;
}

function sdHead(px: number, py: number, pz: number, m: BodySkinMeasures, head: THREE.Vector3): number {
  // Cranial vault from head girth; height and face are schematic
  // proportions, not a measured head mesh.
  const cx = head.x;
  const cy = head.y + m.rHead * 0.42;
  const cz = head.z;
  const skull = sdEllipsoid(px - cx, py - cy, pz - cz, m.rHead * 0.92, m.rHead * 1.35, m.rHead * 1.05);
  const jaw = sdEllipsoid(px - cx, py - (head.y + m.rHead * 0.02), pz - (cz + m.rHead * 0.12), m.rHead * 0.62, m.rHead * 0.55, m.rHead * 0.7);
  const chin = sdEllipsoid(px - cx, py - (head.y - m.rHead * 0.18), pz - (cz + m.rHead * 0.22), m.rHead * 0.28, m.rHead * 0.22, m.rHead * 0.32);
  const brow = sdEllipsoid(px - cx, py - (head.y + m.rHead * 0.55), pz - (cz + m.rHead * 0.55), m.rHead * 0.7, m.rHead * 0.18, m.rHead * 0.28);
  let d = smin(skull, jaw, 0.025);
  d = smin(d, chin, 0.018);
  d = smin(d, brow, 0.02);
  // Nose: schematic protrusion on the midline.
  const nose = sdEllipsoid(px - cx, py - (head.y + m.rHead * 0.28), pz - (cz + m.rHead * 0.72), m.rHead * 0.12, m.rHead * 0.22, m.rHead * 0.28);
  d = smin(d, nose, 0.012);
  // Eye sockets: shallow subtract, schematic placement.
  const eyeY = head.y + m.rHead * 0.48;
  const eyeZ = cz + m.rHead * 0.55;
  const eyeX = m.rHead * 0.32;
  const eyeR = sdSphere(px - eyeX, py - eyeY, pz - eyeZ, m.rHead * 0.16);
  const eyeL = sdSphere(px + eyeX, py - eyeY, pz - eyeZ, m.rHead * 0.16);
  d = smax(d, -eyeR, 0.012);
  d = smax(d, -eyeL, 0.012);
  return d;
}

function sdNeck(px: number, py: number, pz: number, m: BodySkinMeasures, lm: RestLandmarks): number {
  return sdTaperedCapsule(
    px,
    py,
    pz,
    0,
    lm.neck.y - 0.015,
    0.004,
    0,
    lm.head.y + 0.01,
    0.01,
    m.rNeck * 1.15,
    m.rNeck * 0.92,
  );
}

function sdArm(
  px: number,
  py: number,
  pz: number,
  m: BodySkinMeasures,
  side: 1 | -1,
  sh: THREE.Vector3,
  el: THREE.Vector3,
  wr: THREE.Vector3,
): number {
  const deltoid = sdEllipsoid(px - sh.x, py - sh.y, pz - sh.z, m.rBiceps * 1.35, m.rBiceps * 1.15, m.rBiceps * 1.2);
  const upper = sdTaperedCapsule(px, py, pz, sh.x, sh.y - 0.01, sh.z, el.x, el.y, el.z, m.rBiceps * 1.02, Math.max(m.rFore, m.elbowBreadth / 2));
  const elbow = sdSphere(px - el.x, py - el.y, pz - el.z, Math.max(m.rFore, m.elbowBreadth / 2) * 1.05);
  const fore = sdTaperedCapsule(px, py, pz, el.x, el.y, el.z, wr.x, wr.y, wr.z, Math.max(m.rFore * 0.98, m.elbowBreadth / 2), m.rWrist);
  let d = smin(deltoid, upper, 0.028);
  d = smin(d, elbow, 0.014);
  d = smin(d, fore, 0.014);
  // Palm, hanging along −Y, palmar face toward +Z. Thumb toward the midline.
  const palmCeny = wr.y - m.palm * 0.5;
  const palm = sdRoundedBox(px - wr.x, py - palmCeny, pz - wr.z, m.handW * 0.48, m.palm * 0.52, m.rWrist * 0.55, 0.012);
  d = smin(d, palm, 0.01);
  const fingers = DIGITS;
  const span = m.handW;
  for (const digit of fingers) {
    const isThumb = digit.id === "I";
    const across = isThumb ? -span * 0.42 * side : digit.across * span * 0.72;
    const baseX = wr.x + across;
    const baseY = isThumb ? wr.y - m.palm * 0.28 : wr.y - m.palm + 0.005;
    const baseZ = isThumb ? wr.z + m.rWrist * 0.55 : wr.z + 0.004;
    const bones = isThumb ? digit.bones : digit.bones.slice(1);
    const thick0 = isThumb ? m.handW * 0.09 : m.handW / 11;
    let x = baseX;
    let y = baseY;
    let z = baseZ;
    // Thumb sits slightly across and forward; other fingers hang down.
    const dirX = isThumb ? -side * 0.35 : 0;
    const dirY = isThumb ? -0.85 : -1;
    const dirZ = isThumb ? 0.4 : 0.02;
    const inv = 1 / Math.hypot(dirX, dirY, dirZ);
    const dx = dirX * inv;
    const dy = dirY * inv;
    const dz = dirZ * inv;
    for (let i = 0; i < bones.length; i++) {
      const L = bones[i] / 1000;
      const r0 = thick0 * (1 - i * 0.12);
      const r1 = thick0 * (1 - (i + 1) * 0.12);
      const x2 = x + dx * L;
      const y2 = y + dy * L;
      const z2 = z + dz * L;
      d = smin(d, sdTaperedCapsule(px, py, pz, x, y, z, x2, y2, z2, Math.max(r0, 0.004), Math.max(r1, 0.0035)), 0.005);
      x = x2;
      y = y2;
      z = z2;
    }
  }
  return d;
}

function sdLeg(
  px: number,
  py: number,
  pz: number,
  m: BodySkinMeasures,
  side: 1 | -1,
  hip: THREE.Vector3,
  knee: THREE.Vector3,
  ankle: THREE.Vector3,
  ball: THREE.Vector3,
): number {
  const hipCap = sdEllipsoid(px - hip.x, py - (hip.y - 0.02), pz - hip.z, m.rThigh * 1.12, m.rThigh * 0.85, m.rThigh * 1.05);
  const thigh = sdTaperedCapsule(px, py, pz, hip.x, hip.y + 0.03, hip.z, knee.x, knee.y, knee.z, m.rThigh * 1.05, Math.max(m.rThighLow, m.kneeR));
  const kneeBall = sdEllipsoid(px - knee.x, py - knee.y, pz - (knee.z + 0.012), m.kneeR * 1.15, m.kneeR * 1.05, m.rThighLow * 0.9);
  const shank = sdTaperedCapsule(px, py, pz, knee.x, knee.y, knee.z, ankle.x, ankle.y, ankle.z, Math.max(m.rThighLow, m.kneeR), m.rAnkle);
  // Calf belly, posterior, schematic placement at ~32% down the shank.
  const calfY = knee.y - m.len.shank * 0.32;
  const calf = sdEllipsoid(px - hip.x, py - calfY, pz - (ankle.z - m.rCalf * 0.35), m.rCalf * 0.85, m.rCalf * 1.15, m.rCalf * 0.95);
  let d = smin(hipCap, thigh, 0.03);
  d = smin(d, kneeBall, 0.016);
  d = smin(d, shank, 0.016);
  d = smin(d, calf, 0.02);
  // Foot: heel, arch, ball, toes. Girths/lengths from ANSUR and the
  // calcaneus / arch sources; the union shape is a heuristic.
  const soleY = ankle.y - m.footH;
  const heelZ = ankle.z - m.heelBack;
  const ballZ = ankle.z + (m.ballAt - m.heelBack);
  const toeZ = ankle.z + (m.footLen - m.heelBack);
  const heel = sdEllipsoid(px - ankle.x, py - (soleY + m.calcH * 0.55), pz - heelZ, m.heelW * 0.52, m.calcH * 0.55, m.heelBack * 0.55);
  const mid = sdEllipsoid(
    px - ankle.x,
    py - (soleY + m.archH * 0.45),
    pz - (ankle.z + (m.footLen * 0.35 - m.heelBack)),
    m.footW * 0.32,
    m.archH * 0.48,
    m.footLen * 0.22,
  );
  const ballVol = sdEllipsoid(px - ankle.x, py - (soleY + m.footH * 0.4), pz - ballZ, m.footW * 0.5, m.footH * 0.45, m.footW * 0.28);
  d = smin(d, heel, 0.012);
  d = smin(d, mid, 0.014);
  d = smin(d, ballVol, 0.012);
  // Ankle mound so the shank meets the foot cleanly.
  d = smin(d, sdSphere(px - ankle.x, py - ankle.y, pz - ankle.z, m.rAnkle * 1.05), 0.012);
  const neckSum = FOOT_RAYS.reduce((s, r) => s + r.neckMm, 0);
  let cursor = -m.footW / 2;
  for (const ray of FOOT_RAYS) {
    const dia = (m.footW * ray.neckMm) / neckSum;
    const center = cursor + dia / 2;
    cursor += dia;
    let z = ballZ;
    const y = soleY + dia * 0.45;
    const x0 = ankle.x + center + (ray.id === "I" ? side * 0.004 : 0);
    for (let i = 0; i < ray.bones.length; i++) {
      const L = ray.bones[i] / 1000;
      const r0 = dia * 0.42 * (1 - i * 0.1);
      const r1 = dia * 0.42 * (1 - (i + 1) * 0.1);
      const z2 = z + L;
      d = smin(d, sdTaperedCapsule(px, py, pz, x0, y, z, x0, y, z2, Math.max(r0, 0.004), Math.max(r1, 0.003)), 0.004);
      z = z2;
    }
    void toeZ;
    void ball;
  }
  return d;
}

export function bodySdf(px: number, py: number, pz: number, m: BodySkinMeasures, lm: RestLandmarks, stations: Station[]): number {
  let d = sdTorso(px, py, pz, m, stations);
  d = smin(d, sdNeck(px, py, pz, m, lm), 0.018);
  d = smin(d, sdHead(px, py, pz, m, lm.head), 0.016);
  // Breasts: volumes from the catalog (561 / 567 ml) as ellipsoids,
  // placed on internipple spacing; flattening into the chest is a heuristic.
  const bustY = lm.bustL.y;
  const bustZ = lm.bustL.z + m.bustR * 0.15;
  const breastL = sdEllipsoid(px - m.nipX, py - bustY, pz - bustZ, m.bustR * 1.05, m.bustR * 0.92, m.bustR * 1.15);
  const breastR = sdEllipsoid(px + m.nipX, py - bustY, pz - bustZ, m.breastRightR * 1.05, m.breastRightR * 0.92, m.breastRightR * 1.15);
  d = smin(d, breastL, 0.022);
  d = smin(d, breastR, 0.022);
  // Buttocks: two posterior ellipsoids. Size is a fraction of the
  // measured hip section, placement is schematic.
  const buttY = m.hipY + m.len.pelvis * 0.2;
  const buttZ = -m.hipDepth * 0.55;
  const buttR = m.hipDepth * 0.55;
  const buttL = sdEllipsoid(px - m.hipBreadth * 0.18, py - buttY, pz - buttZ, buttR * 0.95, buttR * 1.05, buttR * 0.9);
  const buttRi = sdEllipsoid(px + m.hipBreadth * 0.18, py - buttY, pz - buttZ, buttR * 0.95, buttR * 1.05, buttR * 0.9);
  d = smin(d, buttL, 0.025);
  d = smin(d, buttRi, 0.025);
  d = smin(d, sdArm(px, py, pz, m, 1, lm.shoulderL, lm.elbowL, lm.wristL), 0.016);
  d = smin(d, sdArm(px, py, pz, m, -1, lm.shoulderR, lm.elbowR, lm.wristR), 0.016);
  d = smin(d, sdLeg(px, py, pz, m, 1, lm.hipL, lm.kneeL, lm.ankleL, lm.ballL), 0.02);
  d = smin(d, sdLeg(px, py, pz, m, -1, lm.hipR, lm.kneeR, lm.ankleR, lm.ballR), 0.02);
  // Perineal bridge: a modelling heuristic so the thigh saddle is not a hole.
  const perineum = sdTaperedCapsule(
    px, py, pz,
    -m.hipX * 0.4, m.hipY - 0.04, 0.02,
     m.hipX * 0.4, m.hipY - 0.04, 0.02,
    0.06, 0.06,
  );
  d = smin(d, perineum, 0.03);
  // Midline adductor volume so the upper thigh gap is not a pit. Heuristic.
  const adductor = sdTaperedCapsule(
    px, py, pz,
    0, m.hipY + 0.02, 0.01,
    0, m.hipY - 0.11, 0.02,
    0.048, 0.032,
  );
  d = smin(d, adductor, 0.03);
  const mons = sdEllipsoid(px, py - (m.hipY - 0.015), pz - 0.045, m.hipX * 0.42, 0.055, 0.05);
  d = smin(d, mons, 0.024);
  return d;
}

type MeshData = {
  positions: Float32Array;
  normals: Float32Array;
  colors: Float32Array;
  indices: Uint32Array;
  skinIndex: Float32Array;
  skinWeight: Float32Array;
  bustIndex: Uint32Array;
  bbox: THREE.Box3;
};


/** Naive surface nets: one vertex per crossing cube, quads on sign-changing edges. */
function polygoniseField(m: BodySkinMeasures, cell = 0.01): { verts: number[] } {
  const lm = restLandmarks(m);
  const stations = torsoStations(m);
  const pad = 0.05;
  const minX = -m.rShoulder - m.rBiceps - pad;
  const maxX = m.rShoulder + m.rBiceps + pad;
  const minY = -0.02;
  const maxY = m.hipY + m.len.pelvis + m.len.mid + m.len.up + m.neckLen + m.rHead * 2.2 + pad;
  const minZ = -m.hipDepth - pad * 1.4;
  const maxZ = Math.max(m.rChest, m.footLen) + pad;
  const nx = Math.max(8, Math.ceil((maxX - minX) / cell));
  const ny = Math.max(8, Math.ceil((maxY - minY) / cell));
  const nz = Math.max(8, Math.ceil((maxZ - minZ) / cell));
  const sx = nx + 1;
  const sy = ny + 1;
  const sz = nz + 1;
  const field = new Float32Array(sx * sy * sz);
  const at = (i: number, j: number, k: number) => (j * sx + i) * sz + k;
  const sdf = (x: number, y: number, z: number) => bodySdf(x, y, z, m, lm, stations);
  for (let j = 0; j < sy; j++) {
    const y = minY + j * cell;
    for (let i = 0; i < sx; i++) {
      const x = minX + i * cell;
      for (let k = 0; k < sz; k++) {
        field[at(i, j, k)] = sdf(x, y, minZ + k * cell);
      }
    }
  }

  const cubeCount = nx * ny * nz;
  const cubeVert = new Int32Array(cubeCount);
  cubeVert.fill(-1);
  const cubeId = (i: number, j: number, k: number) => (j * nx + i) * nz + k;
  const positions: number[] = [];

  const edge = [
    [0, 0, 0, 1, 0, 0],
    [0, 0, 0, 0, 1, 0],
    [0, 0, 0, 0, 0, 1],
    [1, 0, 0, 1, 1, 0],
    [1, 0, 0, 1, 0, 1],
    [0, 1, 0, 1, 1, 0],
    [0, 1, 0, 0, 1, 1],
    [0, 0, 1, 1, 0, 1],
    [0, 0, 1, 0, 1, 1],
    [1, 1, 0, 1, 1, 1],
    [1, 0, 1, 1, 1, 1],
    [0, 1, 1, 1, 1, 1],
  ];

  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      for (let k = 0; k < nz; k++) {
        let nIn = 0;
        let nOut = 0;
        const corners: number[] = [];
        for (let cj = 0; cj <= 1; cj++) {
          for (let ci = 0; ci <= 1; ci++) {
            for (let ck = 0; ck <= 1; ck++) {
              const s = field[at(i + ci, j + cj, k + ck)];
              corners.push(s);
              if (s < 0) nIn++;
              else nOut++;
            }
          }
        }
        if (nIn === 0 || nOut === 0) continue;
        let ax = 0;
        let ay = 0;
        let az = 0;
        let cnt = 0;
        for (const e of edge) {
          const s0 = field[at(i + e[0], j + e[1], k + e[2])];
          const s1 = field[at(i + e[3], j + e[4], k + e[5])];
          if ((s0 < 0) === (s1 < 0)) continue;
          const t = s0 / (s0 - s1);
          const u = Math.min(1, Math.max(0, t));
          ax += minX + (i + e[0] + (e[3] - e[0]) * u) * cell;
          ay += minY + (j + e[1] + (e[4] - e[1]) * u) * cell;
          az += minZ + (k + e[2] + (e[5] - e[2]) * u) * cell;
          cnt++;
        }
        if (!cnt) continue;
        const id = positions.length / 3;
        positions.push(ax / cnt, ay / cnt, az / cnt);
        cubeVert[cubeId(i, j, k)] = id;
      }
    }
  }

  const verts: number[] = [];
  const emitQuad = (a: number, b: number, c: number, d: number, flip: boolean) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (flip) {
      verts.push(
        positions[a * 3], positions[a * 3 + 1], positions[a * 3 + 2],
        positions[d * 3], positions[d * 3 + 1], positions[d * 3 + 2],
        positions[b * 3], positions[b * 3 + 1], positions[b * 3 + 2],
        positions[a * 3], positions[a * 3 + 1], positions[a * 3 + 2],
        positions[c * 3], positions[c * 3 + 1], positions[c * 3 + 2],
        positions[d * 3], positions[d * 3 + 1], positions[d * 3 + 2],
      );
    } else {
      verts.push(
        positions[a * 3], positions[a * 3 + 1], positions[a * 3 + 2],
        positions[b * 3], positions[b * 3 + 1], positions[b * 3 + 2],
        positions[d * 3], positions[d * 3 + 1], positions[d * 3 + 2],
        positions[a * 3], positions[a * 3 + 1], positions[a * 3 + 2],
        positions[d * 3], positions[d * 3 + 1], positions[d * 3 + 2],
        positions[c * 3], positions[c * 3 + 1], positions[c * 3 + 2],
      );
    }
  };

  // For each primal edge with a sign change, emit the quad of the 4 adjacent cubes.
  for (let j = 0; j < sy; j++) {
    for (let i = 0; i < sx; i++) {
      for (let k = 0; k < sz; k++) {
        const s0 = field[at(i, j, k)];
        if (i < nx) {
          const s1 = field[at(i + 1, j, k)];
          if ((s0 < 0) !== (s1 < 0) && j > 0 && k > 0 && j <= ny && k <= nz) {
            emitQuad(
              cubeVert[cubeId(i, j - 1, k - 1)],
              cubeVert[cubeId(i, j, k - 1)],
              cubeVert[cubeId(i, j - 1, k)],
              cubeVert[cubeId(i, j, k)],
              s0 >= 0,
            );
          }
        }
        if (j < ny) {
          const s1 = field[at(i, j + 1, k)];
          if ((s0 < 0) !== (s1 < 0) && i > 0 && k > 0 && i <= nx && k <= nz) {
            emitQuad(
              cubeVert[cubeId(i - 1, j, k - 1)],
              cubeVert[cubeId(i - 1, j, k)],
              cubeVert[cubeId(i, j, k - 1)],
              cubeVert[cubeId(i, j, k)],
              s0 >= 0,
            );
          }
        }
        if (k < nz) {
          const s1 = field[at(i, j, k + 1)];
          if ((s0 < 0) !== (s1 < 0) && i > 0 && j > 0 && i <= nx && j <= ny) {
            emitQuad(
              cubeVert[cubeId(i - 1, j - 1, k)],
              cubeVert[cubeId(i, j - 1, k)],
              cubeVert[cubeId(i - 1, j, k)],
              cubeVert[cubeId(i, j, k)],
              s0 >= 0,
            );
          }
        }
      }
    }
  }
  return { verts };
}

function weldAndIndex(raw: number[], weld = 0.0008): { positions: number[]; indices: number[] } {
  const map = new Map<string, number>();
  const positions: number[] = [];
  const indices: number[] = [];
  const q = 1 / weld;
  const key = (x: number, y: number, z: number) => `${Math.round(x * q)}|${Math.round(y * q)}|${Math.round(z * q)}`;
  for (let i = 0; i < raw.length; i += 3) {
    const x = raw[i];
    const y = raw[i + 1];
    const z = raw[i + 2];
    const k = key(x, y, z);
    let id = map.get(k);
    if (id == null) {
      id = positions.length / 3;
      map.set(k, id);
      positions.push(x, y, z);
    }
    indices.push(id);
  }
  return { positions, indices };
}

function laplacianSmooth(positions: number[], indices: number[], iters: number, lambda: number): void {
  const n = positions.length / 3;
  const nbrs: number[][] = Array.from({ length: n }, () => []);
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i];
    const b = indices[i + 1];
    const c = indices[i + 2];
    nbrs[a].push(b, c);
    nbrs[b].push(a, c);
    nbrs[c].push(a, b);
  }
  const next = new Float32Array(positions.length);
  for (let it = 0; it < iters; it++) {
    for (let i = 0; i < n; i++) {
      const nb = nbrs[i];
      if (nb.length < 2) {
        next[i * 3] = positions[i * 3];
        next[i * 3 + 1] = positions[i * 3 + 1];
        next[i * 3 + 2] = positions[i * 3 + 2];
        continue;
      }
      let sx = 0;
      let sy = 0;
      let sz = 0;
      const seen = new Set<number>();
      for (const j of nb) {
        if (seen.has(j)) continue;
        seen.add(j);
        sx += positions[j * 3];
        sy += positions[j * 3 + 1];
        sz += positions[j * 3 + 2];
      }
      const inv = 1 / seen.size;
      const k = seen.size < 5 ? lambda * 0.35 : lambda;
      next[i * 3] = positions[i * 3] * (1 - k) + sx * inv * k;
      next[i * 3 + 1] = positions[i * 3 + 1] * (1 - k) + sy * inv * k;
      next[i * 3 + 2] = positions[i * 3 + 2] * (1 - k) + sz * inv * k;
    }
    for (let i = 0; i < positions.length; i++) positions[i] = next[i];
  }
}


function orientFacesOutward(
  positions: number[],
  indices: number[],
  sdf: (x: number, y: number, z: number) => number,
  eps = 0.008,
): void {
  for (let i = 0; i < indices.length; i += 3) {
    const ia = indices[i] * 3;
    const ib = indices[i + 1] * 3;
    const ic = indices[i + 2] * 3;
    const ax = positions[ia];
    const ay = positions[ia + 1];
    const az = positions[ia + 2];
    const e1x = positions[ib] - ax;
    const e1y = positions[ib + 1] - ay;
    const e1z = positions[ib + 2] - az;
    const e2x = positions[ic] - ax;
    const e2y = positions[ic + 1] - ay;
    const e2z = positions[ic + 2] - az;
    let nx = e1y * e2z - e1z * e2y;
    let ny = e1z * e2x - e1x * e2z;
    let nz = e1x * e2y - e1y * e2x;
    const L = Math.hypot(nx, ny, nz);
    if (L < 1e-12) continue;
    const inv = eps / L;
    const mx = (ax + positions[ib] + positions[ic]) / 3;
    const my = (ay + positions[ib + 1] + positions[ic + 1]) / 3;
    const mz = (az + positions[ib + 2] + positions[ic + 2]) / 3;
    const sPos = sdf(mx + nx * inv, my + ny * inv, mz + nz * inv);
    const sNeg = sdf(mx - nx * inv, my - ny * inv, mz - nz * inv);
    if (sPos < sNeg) {
      const tmp = indices[i + 1];
      indices[i + 1] = indices[i + 2];
      indices[i + 2] = tmp;
    }
  }
}

function computeNormals(positions: number[], indices: number[]): Float32Array {
  const n = positions.length / 3;
  const normals = new Float32Array(n * 3);
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i] * 3;
    const b = indices[i + 1] * 3;
    const c = indices[i + 2] * 3;
    const e1x = positions[b] - positions[a];
    const e1y = positions[b + 1] - positions[a + 1];
    const e1z = positions[b + 2] - positions[a + 2];
    const e2x = positions[c] - positions[a];
    const e2y = positions[c + 1] - positions[a + 1];
    const e2z = positions[c + 2] - positions[a + 2];
    const nx = e1y * e2z - e1z * e2y;
    const ny = e1z * e2x - e1x * e2z;
    const nz = e1x * e2y - e1y * e2x;
    normals[a] += nx;
    normals[a + 1] += ny;
    normals[a + 2] += nz;
    normals[b] += nx;
    normals[b + 1] += ny;
    normals[b + 2] += nz;
    normals[c] += nx;
    normals[c + 1] += ny;
    normals[c + 2] += nz;
  }
  for (let i = 0; i < n; i++) {
    const x = normals[i * 3];
    const y = normals[i * 3 + 1];
    const z = normals[i * 3 + 2];
    const L = Math.hypot(x, y, z) || 1;
    normals[i * 3] = x / L;
    normals[i * 3 + 1] = y / L;
    normals[i * 3 + 2] = z / L;
  }
  return normals;
}

type BoneSeg = { name: SkinBoneName; ax: number; ay: number; az: number; bx: number; by: number; bz: number; r: number };

function boneSegments(m: BodySkinMeasures, lm: RestLandmarks): BoneSeg[] {
  return [
    { name: "pelvis", ax: 0, ay: lm.pelvis.y, az: 0, bx: 0, by: lm.lumbar.y, bz: 0, r: m.hipBreadth * 0.45 },
    { name: "lumbar", ax: 0, ay: lm.lumbar.y, az: 0, bx: 0, by: lm.thoracic.y, bz: 0, r: m.rWaist * 1.1 },
    { name: "thoracic", ax: 0, ay: lm.thoracic.y, az: 0, bx: 0, by: lm.neck.y, bz: 0, r: m.rShoulder * 0.85 },
    { name: "neck", ax: 0, ay: lm.neck.y, az: 0, bx: 0, by: lm.head.y, bz: 0, r: m.rNeck * 1.4 },
    { name: "head", ax: 0, ay: lm.head.y, az: 0.01, bx: 0, by: lm.head.y + m.rHead * 1.4, bz: 0.01, r: m.rHead * 1.15 },
    { name: "shoulderL", ax: lm.shoulderL.x, ay: lm.shoulderL.y, az: 0, bx: lm.elbowL.x, by: lm.elbowL.y, bz: 0, r: m.rBiceps * 1.6 },
    { name: "elbowL", ax: lm.elbowL.x, ay: lm.elbowL.y, az: 0, bx: lm.wristL.x, by: lm.wristL.y, bz: 0, r: m.rFore * 1.5 },
    { name: "wristL", ax: lm.wristL.x, ay: lm.wristL.y, az: 0, bx: lm.wristL.x, by: lm.wristL.y - m.palm - 0.04, bz: 0.01, r: m.handW * 0.7 },
    { name: "shoulderR", ax: lm.shoulderR.x, ay: lm.shoulderR.y, az: 0, bx: lm.elbowR.x, by: lm.elbowR.y, bz: 0, r: m.rBiceps * 1.6 },
    { name: "elbowR", ax: lm.elbowR.x, ay: lm.elbowR.y, az: 0, bx: lm.wristR.x, by: lm.wristR.y, bz: 0, r: m.rFore * 1.5 },
    { name: "wristR", ax: lm.wristR.x, ay: lm.wristR.y, az: 0, bx: lm.wristR.x, by: lm.wristR.y - m.palm - 0.04, bz: 0.01, r: m.handW * 0.7 },
    { name: "hipL", ax: lm.hipL.x, ay: lm.hipL.y + 0.04, az: 0, bx: lm.kneeL.x, by: lm.kneeL.y, bz: 0, r: m.rThigh * 1.5 },
    { name: "kneeL", ax: lm.kneeL.x, ay: lm.kneeL.y, az: 0, bx: lm.ankleL.x, by: lm.ankleL.y, bz: 0, r: m.rCalf * 1.5 },
    { name: "ankleL", ax: lm.ankleL.x, ay: lm.ankleL.y, az: -m.heelBack, bx: lm.ballL.x, by: lm.ballL.y, bz: lm.ballL.z, r: m.footW * 0.8 },
    { name: "ballL", ax: lm.ballL.x, ay: lm.ballL.y, az: lm.ballL.z, bx: lm.ballL.x, by: lm.ballL.y, bz: lm.ballL.z + 0.07, r: m.footW * 0.55 },
    { name: "hipR", ax: lm.hipR.x, ay: lm.hipR.y + 0.04, az: 0, bx: lm.kneeR.x, by: lm.kneeR.y, bz: 0, r: m.rThigh * 1.5 },
    { name: "kneeR", ax: lm.kneeR.x, ay: lm.kneeR.y, az: 0, bx: lm.ankleR.x, by: lm.ankleR.y, bz: 0, r: m.rCalf * 1.5 },
    { name: "ankleR", ax: lm.ankleR.x, ay: lm.ankleR.y, az: -m.heelBack, bx: lm.ballR.x, by: lm.ballR.y, bz: lm.ballR.z, r: m.footW * 0.8 },
    { name: "ballR", ax: lm.ballR.x, ay: lm.ballR.y, az: lm.ballR.z, bx: lm.ballR.x, by: lm.ballR.y, bz: lm.ballR.z + 0.07, r: m.footW * 0.55 },
  ];
}

function distToSeg(px: number, py: number, pz: number, s: BoneSeg): number {
  const abx = s.bx - s.ax;
  const aby = s.by - s.ay;
  const abz = s.bz - s.az;
  const apx = px - s.ax;
  const apy = py - s.ay;
  const apz = pz - s.az;
  const ab2 = abx * abx + aby * aby + abz * abz;
  const t = ab2 > EPS ? Math.min(1, Math.max(0, (apx * abx + apy * aby + apz * abz) / ab2)) : 0;
  return Math.hypot(px - (s.ax + abx * t), py - (s.ay + aby * t), pz - (s.az + abz * t));
}

function bindWeights(positions: number[], m: BodySkinMeasures, lm: RestLandmarks): { index: Float32Array; weight: Float32Array } {
  const segs = boneSegments(m, lm);
  const n = positions.length / 3;
  const index = new Float32Array(n * 4);
  const weight = new Float32Array(n * 4);
  const names = SKIN_BONES;
  const idOf = (name: SkinBoneName) => names.indexOf(name);
  for (let i = 0; i < n; i++) {
    const px = positions[i * 3];
    const py = positions[i * 3 + 1];
    const pz = positions[i * 3 + 2];
    const scored: { id: number; w: number }[] = [];
    for (const s of segs) {
      const d = distToSeg(px, py, pz, s);
      const w = Math.exp(-((d * d) / (2 * s.r * s.r)));
      if (w > 1e-4) scored.push({ id: idOf(s.name), w });
    }
    scored.sort((a, b) => b.w - a.w);
    const top = scored.slice(0, 4);
    let sum = 0;
    for (const t of top) sum += t.w;
    if (sum <= 0) {
      index[i * 4] = 0;
      weight[i * 4] = 1;
      continue;
    }
    for (let k = 0; k < 4; k++) {
      if (k < top.length) {
        index[i * 4 + k] = top[k].id;
        weight[i * 4 + k] = top[k].w / sum;
      }
    }
  }
  return { index, weight };
}

function vertexColors(positions: number[], m: BodySkinMeasures, lm: RestLandmarks): Float32Array {
  const n = positions.length / 3;
  const colors = new Float32Array(n * 3);
  const lipY = lm.head.y + m.rHead * 0.05;
  const lipZ = lm.head.z + m.rHead * 0.7;
  const eyeY = lm.head.y + m.rHead * 0.48;
  const eyeZ = lm.head.z + m.rHead * 0.55;
  const bustY = lm.bustL.y;
  const bustZ = lm.bustL.z + m.bustR * 0.85;
  for (let i = 0; i < n; i++) {
    const x = positions[i * 3];
    const y = positions[i * 3 + 1];
    const z = positions[i * 3 + 2];
    let r = 1;
    let g = 1;
    let b = 1;
    // Lips, schematic.
    if (Math.abs(x) < m.rHead * 0.22 && Math.abs(y - lipY) < m.rHead * 0.08 && z > lipZ - m.rHead * 0.12) {
      r = 0.92;
      g = 0.62;
      b = 0.6;
    }
    // Eye lids, slightly cooler.
    const dEyeL = Math.hypot(x - m.rHead * 0.32, y - eyeY, z - eyeZ);
    const dEyeR = Math.hypot(x + m.rHead * 0.32, y - eyeY, z - eyeZ);
    if (dEyeL < m.rHead * 0.14 || dEyeR < m.rHead * 0.14) {
      r = 0.88;
      g = 0.78;
      b = 0.76;
    }
    // Areola / nipple tint on the breast front.
    const dBL = Math.hypot(x - m.nipX, y - bustY, z - bustZ);
    const dBR = Math.hypot(x + m.nipX, y - bustY, z - bustZ);
    if (dBL < m.areolaR * 1.6 || dBR < m.areolaR * 1.6) {
      r = 0.78;
      g = 0.55;
      b = 0.5;
    }
    colors[i * 3] = r;
    colors[i * 3 + 1] = g;
    colors[i * 3 + 2] = b;
  }
  return colors;
}

function bustVertices(positions: number[], m: BodySkinMeasures, lm: RestLandmarks): number[] {
  const out: number[] = [];
  const bustY = lm.bustL.y;
  const bustZ = lm.bustL.z;
  const n = positions.length / 3;
  for (let i = 0; i < n; i++) {
    const x = positions[i * 3];
    const y = positions[i * 3 + 1];
    const z = positions[i * 3 + 2];
    const dL = Math.hypot(x - m.nipX, y - bustY, z - bustZ);
    const dR = Math.hypot(x + m.nipX, y - bustY, z - bustZ);
    if (Math.min(dL, dR) < m.bustR * 1.35 && z > 0.02) out.push(i);
  }
  return out;
}

export function buildBodySkinGeometry(m: BodySkinMeasures, cell = 0.01): MeshData {
  const lm = restLandmarks(m);
  const { verts } = polygoniseField(m, cell);
  const welded = weldAndIndex(verts, cell * 0.35);
  laplacianSmooth(welded.positions, welded.indices, 3, 0.35);
  const stations = torsoStations(m);
  orientFacesOutward(welded.positions, welded.indices, (x, y, z) => bodySdf(x, y, z, m, lm, stations), cell * 0.7);
  const normals = computeNormals(welded.positions, welded.indices);
  const colors = vertexColors(welded.positions, m, lm);
  const skin = bindWeights(welded.positions, m, lm);
  const bust = bustVertices(welded.positions, m, lm);
  const positions = new Float32Array(welded.positions);
  const bbox = new THREE.Box3().setFromArray(positions);
  return {
    positions,
    normals,
    colors,
    indices: Uint32Array.from(welded.indices),
    skinIndex: skin.index,
    skinWeight: skin.weight,
    bustIndex: Uint32Array.from(bust),
    bbox,
  };
}

export type BodySkinHandle = {
  mesh: THREE.SkinnedMesh;
  setBreastScale: (scale: number) => void;
  dispose: () => void;
  /** Copy remapped positions/normals into the live mesh (and breast-scale rest). */
  syncFromData?: (data: { positions: Float32Array; normals: Float32Array }) => void;
};

export function createSkinnedBody(
  scene: THREE.Scene,
  joints: SkinJoints,
  measures: BodySkinMeasures,
  material: THREE.Material,
  cell = 0.01,
): BodySkinHandle {
  const data = buildBodySkinGeometry(measures, cell);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(data.positions, 3));
  geo.setAttribute("normal", new THREE.BufferAttribute(data.normals, 3));
  geo.setAttribute("color", new THREE.BufferAttribute(data.colors, 3));
  geo.setAttribute("skinIndex", new THREE.BufferAttribute(data.skinIndex, 4));
  geo.setAttribute("skinWeight", new THREE.BufferAttribute(data.skinWeight, 4));
  geo.setIndex(new THREE.BufferAttribute(data.indices, 1));
  geo.computeBoundingBox();
  geo.computeBoundingSphere();

  const bones: THREE.Bone[] = [];
  for (const name of SKIN_BONES) {
    const bone = new THREE.Bone();
    bone.name = name;
    joints[name].add(bone);
    bones.push(bone);
  }

  const mesh = new THREE.SkinnedMesh(geo, material);
  mesh.name = "body-skin";
  mesh.userData.layer = "skin";
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  mesh.normalizeSkinWeights();
  const skeleton = new THREE.Skeleton(bones);
  scene.add(mesh);
  // Bind after the rest-pose matrix world is current.
  joints.pelvis.updateMatrixWorld(true);
  mesh.updateMatrixWorld(true);
  // Do not pass a bind matrix: SkinnedMesh.bind only computes
  // bone inverseBindMatrices when the second argument is omitted.
  mesh.bind(skeleton);

  const restPos = data.positions.slice();
  const restNrm = data.normals.slice();
  let lastBreast = 1;
  const setBreastScale = (scale: number) => {
    if (Math.abs(scale - lastBreast) < 1e-4) return;
    lastBreast = scale;
    const pos = geo.getAttribute("position") as THREE.BufferAttribute;
    const k = (scale - 1) * 0.9;
    for (let i = 0; i < data.bustIndex.length; i++) {
      const vi = data.bustIndex[i];
      pos.setXYZ(
        vi,
        restPos[vi * 3] + restNrm[vi * 3] * k * 0.02,
        restPos[vi * 3 + 1] + restNrm[vi * 3 + 1] * k * 0.02,
        restPos[vi * 3 + 2] + restNrm[vi * 3 + 2] * k * 0.04,
      );
    }
    pos.needsUpdate = true;
  };

  const dispose = () => {
    scene.remove(mesh);
    geo.dispose();
    for (const bone of bones) bone.parent?.remove(bone);
  };

  return { mesh, setBreastScale, dispose };
}
