import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { GTAOPass } from "three/examples/jsm/postprocessing/GTAOPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { DEFAULT_STATURE_MM,
  BALL_FOOT_MM,
  BREADTH,
  CALCANEUS,
  CERVICAL,
  CLAVICLE,
  DORSAL_ARCH_MM,
  ELBOW_BREADTH_MM,
  FEMUR_CONDYLE_MM,
  FOOT_LENGTH_MM,
  FOOT_RAYS,
  GIRTH,
  HALLUX_ABD_DEG,
  HEAD_NECK_MM,
  INTERNIPPLE_MM,
  KNEE_LIGAMENTS,
  LUMBAR,
  NAC,
  PATELLA,
  PELVIS_BONE,
  ROUND_LIGAMENT_MM,
  SCAPULA,
  TIBIA_PLATEAU_MM,
  THORACIC_LOW,
  MALLEOLUS_MM,
  PALM_MM,
  DIGITS,
  LEVELS,
  MUSCLES,
  ORGANS,
  SEGMENTS,
  TRUNK_Z0,
  breastScale,
  circRadiusM,
  ellipseDepthMm,
  envelopeRadius,
  follicleMm,
  ovaryMl,
  sphereRadiusM,
  statureScale,
  uterusMl,
  type TrunkSeg,
} from "@/model/body";
import { endometriumOn } from "@/model/catalog";
import { useModel, numSlot, type Layers } from "@/model/store";
import { createSkinnedBody, type BodySkinHandle } from "@/model/body-skin";
import { createMakeHumanSkin, loadMakeHumanSkin, MH_APOSE_ABD_DEG } from "@/model/mh-skin";
import { attachBodyPartsSkeleton, createBoneMaterial, loadBodyPartsSkeleton, setHighlightedBone, type RealBoneHandle } from "@/model/bp3d-bones";
import { createDepthOccluderMaterial, occluderMode } from "@/model/depth-occluders";
import { attachHraOrgans, createOrganHighlightMaterial, loadHraOrgans, setHighlightedOrgan, type RealOrganHandle } from "@/model/hra-organs";
import { loadBp3dViscera } from "@/model/bp3d-viscera";
import { attachBp3dLineaAlba, loadBp3dLineaAlba, seatLineaAlbaOnRectus } from "@/model/bp3d-linea-alba";
import { attachBp3dCartilage, loadBp3dCartilage } from "@/model/bp3d-cartilage";
import { concatOrgans, COSTAL_POLYGON_OFFSET, isCostalCartilageId, loadCostalCartilage, seatCostalCartilage } from "@/model/costal-cartilage-seat";
import { seatKidneys } from "@/model/kidney-seat";
import { seatRetroperitoneum } from "@/model/retro-organs-seat";
import { seatLatissimusBehindCrest } from "@/model/lat-crest-seat";
import { seatGluteusOnCrest } from "@/model/gluteal-crest-seat";
import { alignRibEndsToSternum, applyWallFieldsToMuscles, fitChestWallInSkin, seatPectoralsOnChestWall, type WallField } from "@/model/chest-wall-seat";
import { attachBp3dHandIntrinsics, loadBp3dHandIntrinsics } from "@/model/bp3d-hand-intrinsics";
import { attachHraFat, loadHraFat } from "@/model/hra-fat";
import { attachDerivedSat, buildDerivedSat } from "@/model/derived-sat";
import { loadBp3dIliotibial, mergeIliotibialTracts } from "@/model/bp3d-iliotibial";
import { attachBodyPartsMuscles, createMuscleHighlightMaterial, loadBodyPartsMuscles, setHighlightedMuscle, tintMusclesByActivation, type RealMuscleHandle } from "@/model/bp3d-muscles";
import { seatMusclesInsideEnvelope } from "@/model/muscle-envelope";
import { applyShoulderCapToMuscles } from "@/model/shoulder-cap";
import { smoothGirdleEnvelope } from "@/model/girdle-envelope-smooth";
import { seatTrapAndInfra } from "@/model/trap-infra-seat";
import { seatDeltoid } from "@/model/deltoid-seat";
import { smoothShoulderContour } from "@/model/shoulder-contour";
import { fairShoulderSeam } from "@/model/shoulder-seam";
import { reattachPecInsertion, seatArmFlexors } from "@/model/arm-flexor-seat";
import { seatSerratusOnRibs } from "@/model/serratus-rib-seat";
import { smoothLumbarSheet } from "@/model/lumbar-sheet-smooth";
import { seatIliopsoasOnSpine } from "@/model/psoas-seat";
import { applyScapulaSeatToMuscles, applyScapulaSeatToSkeleton, computeScapulaSeat, type ScapulaSeat } from "@/model/scapula-seat";
import { computeArmChainSeat, applyArmChainSeatToSkeleton, applyArmChainSeatToMuscles, applyArmChainSeatToOrgans, applyArmSleeveToMuscles, reattachHumeralInsertions, type ArmChainSeat } from "@/model/arm-chain-seat";
import { loadOfficialHandBones, withOfficialHandBones, withOfficialHandIntrinsics } from "@/model/official-hand-bones";
import { computeFingerSeat, applyFingerSeatToSkeleton, applyFingerSeatToMuscles, applyFingerSeatToOrgans, type FingerSeatAll } from "@/model/finger-seat";
import { followCervicalEsophagus, followHeadMuscles, followLaryngealCartilage,
  wrapLarynxWithInfrahyoids, loadHeadFollow, type HeadFollow } from "@/model/head-follow";
import { seatSternocleidomastoid } from "@/model/scm-seat";
import type { MakeHumanSkinData } from "@/model/mh-skin";
import { finishLegMuscles, followLegPipelineOrgans, loadLegSidecars, reseatLegMuscles, seatLegSkeleton, type LegPipeline } from "@/model/leg-seat-pipeline";
import { attachLegSkinBacking, biasLegTendons, buildLegSkinBacking } from "@/model/leg-skin-backing";
import { createLegInteriorOccluderMaterial, isLegInteriorOccluderFma } from "@/model/leg-occluder";
import type { OrgansData } from "@/model/hra-organs";
import { isDefaultMuscleVisible } from "@/model/muscle-layers.ts";
import { bodySkinTextureVisible, createHeadBackdropMaterial, isSternumInteriorFma, createHeadCoat, headBackdropActive, headCoatActive, headCoatClipUniform, headCoatOverlayVisible, headCraniumHiddenByCoat, prepareHeadCoatClip, headProxiesVisible, shadeCoatHairline, type HeadCoatHandle } from "@/model/head-neck-display";
import { hairlineContour, hairlineDepthMaterial, lowerHairFront, patchHairlineFade, snapCardsToContour, type HairlineContour } from "@/model/hairline";
import { attachHeadProxies, loadHeadProxies, type HeadProxyHandle } from "@/model/mh-head-proxies";
import { createSkinTextureOverlay, loadSkinTexture, type SkinTextureOverlay } from "@/model/mh-skin-texture";
import { attachNeckAirway, loadNeckAirway, neckAirwayVisible, type NeckAirwayHandle } from "@/model/neck-airway";
import { larynxBackSampler, seatCervicalEsophagus, seatPrevertebralNeck } from "@/model/pharynx-seat";
import { followHyoidMuscles, hyoidSeat, seatHyoidOnLarynx } from "@/model/hyoid-seat";
import { applySpineSeatToMuscles, applySpineSeatToOrgans, applySpineSeatToSkeleton, capLarynxInsideSkin, computeSpineSeat, seatTracheaOnSpine, type SpineSeat } from "@/model/spine-seat";
import { bareSkinWeights, isFatInnerId, viewLook } from "@/model/view-look.ts";
import { wrapSkinOverOfficialBreast } from "@/model/breast-envelope.ts";
import { softenPelvicNormals } from "@/model/skin-shading.ts";
import { fairHipStep } from "@/model/hip-fairing.ts";
import { applyDisplayVerticalRemap, DISPLAY_MAP_LAST, invMapY, type RemapMesh } from "@/model/vertical-remap.ts";
import { createFloorGrid } from "@/components/floor-grid.ts";
import {
  applySurfaceLook,
  assignFatMaterial,
  createFatMaterial,
  createGhostPair,
  createSkinMaterial,
  excludeGhostsFromGtao,
  setBareSkin,
  setGhostBare,
  setupStudioLook,
} from "@/components/render-look.ts";

const BONE = 0xd7d2c4;
const JOINT = 0xc6f25c;
const MARK = 0xe0a15a;
const MUSCLE = 0x93a08b;
const PLASTER = 0xe7d4c3;

function capsule(length: number, radius: number, color: number, opacity = 1, layer?: keyof Layers) {
  const geo = new THREE.CapsuleGeometry(radius, Math.max(length - radius * 2, 0.01), 5, 10);
  const mat = new THREE.MeshStandardMaterial({
    color,
    roughness: 0.72,
    metalness: 0.04,
    transparent: opacity < 1,
    opacity,
    depthWrite: opacity >= 1,
  });
  const mesh = new THREE.Mesh(geo, mat);
  if (layer) mesh.userData.layer = layer;
  return mesh;
}

function ball(radius: number, color: number, opacity = 1, layer?: keyof Layers) {
  const mesh = new THREE.Mesh(
    new THREE.SphereGeometry(radius, 18, 14),
    new THREE.MeshStandardMaterial({
      color,
      roughness: 0.55,
      metalness: 0.08,
      transparent: opacity < 1,
      opacity,
      depthWrite: opacity >= 1,
    }),
  );
  if (layer) mesh.userData.layer = layer;
  return mesh;
}

function rod(length: number, radius: number) {
  const mesh = new THREE.Mesh(
    new THREE.CylinderGeometry(radius, radius, Math.max(length, 0.004), 6),
    new THREE.MeshStandardMaterial({ color: BONE, roughness: 0.45, metalness: 0.12 }),
  );
  mesh.userData.layer = "bones";
  return mesh;
}

type Station = { y: number; rx: number; rz: number; z?: number };

/** Loft along local Y. Cross-section is an ellipse; z shifts the center. */
function loftGeometry(stations: Station[], segs = 28, caps: "both" | "none" | "bottom" = "both") {
  const geo = new THREE.BufferGeometry();
  const stride = segs;
  const pos: number[] = [];
  const idx: number[] = [];
  for (const s of stations) {
    for (let j = 0; j < segs; j++) {
      const a = (j / segs) * Math.PI * 2;
      pos.push(Math.cos(a) * s.rx, s.y, Math.sin(a) * s.rz + (s.z ?? 0));
    }
  }
  for (let i = 0; i < stations.length - 1; i++) {
    for (let j = 0; j < segs; j++) {
      const j2 = (j + 1) % segs;
      const a = i * stride + j;
      const b = i * stride + j2;
      const c = (i + 1) * stride + j;
      const d = (i + 1) * stride + j2;
      idx.push(a, c, b, b, c, d);
    }
  }
  const s0 = stations[0];
  const sN = stations[stations.length - 1];
  if (caps !== "none") {
    const bottom = pos.length / 3;
    pos.push(0, s0.y, s0.z ?? 0);
    for (let j = 0; j < segs; j++) {
      const j2 = (j + 1) % segs;
      idx.push(bottom, j2, j);
    }
    if (caps === "both") {
      const top = pos.length / 3;
      pos.push(0, sN.y, sN.z ?? 0);
      const ring = (stations.length - 1) * stride;
      for (let j = 0; j < segs; j++) {
        const j2 = (j + 1) % segs;
        idx.push(top, ring + j, ring + j2);
      }
    }
  }
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/** Loft along local Z. Sole sits at y = -floor, top at -floor + height. rx is half-width. */
function loftZ(stations: { z: number; rx: number; h: number }[], floor: number, segs = 18) {
  const geo = new THREE.BufferGeometry();
  const stride = segs;
  const pos: number[] = [];
  const idx: number[] = [];
  for (const s of stations) {
    const h = Math.max(s.h, 0.004);
    const cy = -floor + h / 2;
    for (let j = 0; j < segs; j++) {
      const a = (j / segs) * Math.PI * 2;
      pos.push(Math.cos(a) * s.rx, cy + Math.sin(a) * (h / 2), s.z);
    }
  }
  for (let i = 0; i < stations.length - 1; i++) {
    for (let j = 0; j < segs; j++) {
      const j2 = (j + 1) % segs;
      const a = i * stride + j;
      const b = i * stride + j2;
      const c = (i + 1) * stride + j;
      const d = (i + 1) * stride + j2;
      idx.push(a, b, c, b, d, c);
    }
  }
  const s0 = stations[0];
  const sN = stations[stations.length - 1];
  const bottom = pos.length / 3;
  pos.push(0, -floor + Math.max(s0.h, 0.004) / 2, s0.z);
  const top = pos.length / 3;
  pos.push(0, -floor + Math.max(sN.h, 0.004) / 2, sN.z);
  for (let j = 0; j < segs; j++) {
    const j2 = (j + 1) % segs;
    idx.push(bottom, j, j2);
    const ring = (stations.length - 1) * stride;
    idx.push(top, ring + j2, ring + j);
  }
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

function FigureMark() {
  return (
    <svg viewBox="0 0 200 480" className="absolute inset-0 m-auto h-full w-auto" aria-hidden>
      <g fill="#e7d4c3">
        <ellipse cx="100" cy="46" rx="26" ry="30" />
        <rect x="90" y="74" width="20" height="22" rx="10" />
        <path d="M62 108 Q100 96 138 108 L148 168 Q128 188 100 196 Q72 188 52 168 Z" />
        <path d="M70 190 Q100 176 130 190 L122 248 Q100 262 78 248 Z" />
        <ellipse cx="78" cy="262" rx="18" ry="16" />
        <ellipse cx="122" cy="262" rx="18" ry="16" />
        <path d="M64 268 L58 400 Q70 408 80 400 L86 268 Z" />
        <path d="M136 268 L142 400 Q130 408 120 400 L114 268 Z" />
        <path d="M52 112 L28 118 L22 250 Q34 256 38 246 L46 130 Z" />
        <path d="M148 112 L172 118 L178 250 Q166 256 162 246 L154 130 Z" />
      </g>
    </svg>
  );
}

export function MannequinView() {
  const host = useRef<HTMLCanvasElement>(null);
  const [live, setLive] = useState(false);
  const selectedBone = useModel((s) => s.selectedBone);
  const bonesOn = useModel((s) => s.layers.bones);
  const organsOn = useModel((s) => s.layers.organs);
  const fatOn = useModel((s) => s.layers.fat);
  const cartilageOn = useModel((s) => s.layers.cartilage);
  const selectedOrgan = useModel((s) => s.selectedOrgan);
  const musclesOn = useModel((s) => s.layers.muscles);
  const selectedMuscle = useModel((s) => s.selectedMuscle);

  useEffect(() => {
    const canvas = host.current;
    if (!canvas) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x10140f);
    const camera = new THREE.PerspectiveCamera(34, 1, 0.02, 80);
    camera.position.set(1.5, 0.95, 2.85);

    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    const controls = new OrbitControls(camera, canvas);
    controls.target.set(0, 0.82, 0);
    controls.enablePan = false;
    controls.minDistance = 0.7;
    controls.maxDistance = 16;
    controls.update();

    scene.add(new THREE.HemisphereLight(0xf4f1ec, 0x6a5648, 0.45)); // warm floor bounce: no near-black under the buttocks, breasts, chin
    const key = new THREE.DirectionalLight(0xfff6ee, 1.9);
    key.position.set(1.6, 3.8, 2.8);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.camera.near = 0.5;
    key.shadow.camera.far = 18;
    key.shadow.camera.left = -2.2;
    key.shadow.camera.right = 2.2;
    key.shadow.camera.top = 2.6;
    key.shadow.camera.bottom = -0.5;
    key.shadow.bias = -0.0008;
    key.shadow.normalBias = 0.08;
    key.shadow.intensity = 0.42;
    const keyTarget = new THREE.Object3D();
    keyTarget.position.set(0, 0.85, 0);
    scene.add(keyTarget);
    key.target = keyTarget;
    scene.add(key);
    const fill = new THREE.DirectionalLight(0xe8ecf4, 0.32);
    fill.position.set(-1.4, 1.8, 1.6);
    scene.add(fill);
    const bounce = new THREE.DirectionalLight(0xffe6d2, 0.28);
    bounce.position.set(0.2, 0.35, 2.0);
    scene.add(bounce);
    const rim = new THREE.DirectionalLight(0xdfe6ff, 0.85);
    rim.position.set(-2.4, 2.2, -1.6);
    scene.add(rim);
    // Back key so the dorsal view is not a silhouette (shot a04-back).
    const backKey = new THREE.DirectionalLight(0xfff2ea, 0.7);
    backKey.position.set(1.8, 2.6, -2.4);
    scene.add(backKey);
    // Low back bounce, mirror of `bounce`: the under-buttock and gluteal fold faced no light and read as a brown-black band.
    const backBounce = new THREE.DirectionalLight(0xffe6d2, 0.4);
    backBounce.position.set(-0.2, 0.3, -2.0);
    scene.add(backBounce);
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(40, 40),
      new THREE.MeshStandardMaterial({ color: 0x1a2218, roughness: 0.95, metalness: 0 }),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.002;
    ground.receiveShadow = true;
    scene.add(ground);
    // Anti-aliased, distance-faded grid (GridHelper aliased into floor stripes).
    const floorGrid = createFloorGrid(40);
    scene.add(floorGrid.mesh);
    const shadow = new THREE.Mesh(
      new THREE.CircleGeometry(0.22, 40),
      new THREE.MeshBasicMaterial({ color: 0x060806, transparent: true, opacity: 0.45, depthWrite: false }),
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.001;
    scene.add(shadow);

    const skinMat = createSkinMaterial();
    const skinGhost = createGhostPair("skin");
    const fatMat = createFatMaterial();
    const fatGhost = createGhostPair("fat");
    const disposeStudio = setupStudioLook(renderer, scene);
    const nacMat = new THREE.MeshStandardMaterial({
      color: 0xa68478,
      roughness: 0.48,
      metalness: 0.02,
    });
    const boneMat = new THREE.MeshStandardMaterial({ color: BONE, roughness: 0.45, metalness: 0.12 });
    const depthOccluderMat = createDepthOccluderMaterial();
    const legInteriorMat = createLegInteriorOccluderMaterial();
    const boneBox = (wMm: number, hMm: number, dMm: number) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(wMm / 1000, hMm / 1000, dMm / 1000), boneMat);
      mesh.userData.layer = "bones";
      return mesh;
    };

    const scale = statureScale(numSlot("stature_mm", DEFAULT_STATURE_MM));
    const segM = (slot: string, tableMm: number) => (numSlot(slot, tableMm) * scale) / 1000;
    const boneM = (slot: string, tableMm: number) => numSlot(slot, tableMm) / 1000;
    const mm = (slot: string, tableMm: number) => numSlot(slot, tableMm);
    const row = (id: string) => SEGMENTS.find((item) => item.id === id)!;
    const len = {
      head: segM("len_head", 200.2),
      up: segM("len_torso_up", 142.5),
      mid: segM("len_torso_mid", 205.3),
      pelvis: segM("len_pelvis", 181.5),
      uarm: segM("len_upper_arm", 275.1),
      farm: segM("len_forearm", 264.3),
      hand: segM("len_hand", 78),
      thigh: segM("len_thigh", 368.5),
      shank: segM("len_shank", 432.3),
      foot: segM("len_foot", 228.3),
    };
    const env = (id: keyof typeof len) => envelopeRadius(len[id], row(id).rLong);
    const girth = (slot: string, tableMm: number) => circRadiusM(mm(slot, tableMm));
    const rHead = girth("girth_head", GIRTH.headMm);
    const rNeck = girth("girth_neck", GIRTH.neckMm);
    const rChest = girth("girth_chest", GIRTH.chestMm);
    const rWaist = girth("girth_waist", GIRTH.waistMm);
    const rThigh = girth("girth_thigh", GIRTH.thighMm);
    const rThighLow = girth("girth_thigh_distal", GIRTH.thighDistalMm);
    const rCalf = girth("girth_calf", GIRTH.calfMm);
    const rAnkle = girth("girth_ankle", GIRTH.ankleMm);
    const rBiceps = girth("girth_biceps", GIRTH.bicepsMm);
    const rFore = girth("girth_forearm", GIRTH.forearmMm);
    const rWrist = girth("girth_wrist", GIRTH.wristMm);
    const hipBreadth = mm("width_hip", BREADTH.hipMm) / 1000;
    const hipDepth = ellipseDepthMm(hipBreadth * 1000, mm("girth_buttock", GIRTH.buttockMm)) / 1000;
    const shoulderX = mm("width_biacromial", BREADTH.biacromialMm) / 2000;
    const hipX = mm("width_bicristal", BREADTH.bicristalMm) / 2000;
    const handW = mm("width_hand", BREADTH.handMm) / 1000;
    const footW = mm("width_foot", BREADTH.footMm) / 1000;
    const heelW = mm("width_heel", BREADTH.heelMm) / 1000;
    const palm = mm("len_palm", PALM_MM) / 1000;
    const footH = mm("height_malleolus", MALLEOLUS_MM) / 1000;
    const headNeck = mm("len_head_neck", HEAD_NECK_MM) / 1000;
    const neckLen = Math.max(headNeck - rHead * 2, 0.04);

    const wear = (geo: THREE.BufferGeometry, parent: THREE.Object3D) => {
      const mesh = new THREE.Mesh(geo, skinMat);
      mesh.userData.layer = "skin";
      mesh.castShadow = false;
      parent.add(mesh);
      return mesh;
    };

    const envelope = new THREE.Group();
    const bones = new THREE.Group();
    const organs = new THREE.Group();
    const coms = new THREE.Group();
    const muscleGroup = new THREE.Group();
    scene.add(envelope, bones, organs, coms, muscleGroup);

    const footR = Math.min(env("foot"), footW * 0.5);
    const hipY = footH + len.shank + len.thigh;

    const worldRoot = new THREE.Group();
    scene.add(worldRoot);
    const pelvis = new THREE.Group();
    pelvis.position.y = hipY;
    worldRoot.add(pelvis);
    const pelvisMesh = capsule(len.pelvis, env("pelvis"), BONE, 0.55, "envelope");
    pelvisMesh.position.y = len.pelvis * 0.5;
    envelope.add(pelvisMesh);
    pelvis.attach(pelvisMesh);
    const trunkTop = len.pelvis + len.mid + len.up;
    const yShoulder = len.pelvis + len.mid + len.up * 0.5;
    const rShoulder = mm("width_bideltoid", BREADTH.bideltoidMm) / 2000;

    const comPelvis = ball(0.014, JOINT, 1, "com");
    comPelvis.position.y = len.pelvis * (1 - row("pelvis").comPct / 100);
    coms.add(comPelvis);
    pelvis.attach(comPelvis);

    const lumbar = new THREE.Group();
    lumbar.position.y = len.pelvis;
    pelvis.add(lumbar);
    const mid = capsule(len.mid, env("mid"), BONE, 0.5, "envelope");
    mid.position.y = len.mid * 0.5;
    envelope.add(mid);
    lumbar.add(mid);
    const comMid = ball(0.014, JOINT, 1, "com");
    comMid.position.y = len.mid * (1 - row("mid").comPct / 100);
    coms.add(comMid);
    lumbar.add(comMid);

    const thoracic = new THREE.Group();
    thoracic.position.y = len.mid;
    lumbar.add(thoracic);
    const up = capsule(len.up, env("up"), BONE, 0.48, "envelope");
    up.position.y = len.up * 0.5;
    envelope.add(up);
    thoracic.add(up);
    const comUp = ball(0.014, JOINT, 1, "com");
    comUp.position.y = len.up * (1 - row("up").comPct / 100);
    coms.add(comUp);
    thoracic.add(comUp);

    const neck = new THREE.Group();
    neck.position.y = len.up;
    thoracic.add(neck);
    const headEnvelope = ball(Math.max(env("head"), len.head * 0.28), BONE, 0.5, "envelope");
    headEnvelope.position.y = len.head * 0.42;
    envelope.add(headEnvelope);
    neck.add(headEnvelope);
    const head = new THREE.Group();
    head.position.y = neckLen;
    neck.add(head);
    const comHead = ball(0.012, JOINT, 1, "com");
    comHead.position.y = len.head * (1 - row("head").comPct / 100);
    coms.add(comHead);
    neck.add(comHead);

    const segGroups: Record<TrunkSeg | "head", THREE.Group> = {
      pelvis,
      torso_mid: lumbar,
      torso_up: thoracic,
      head: neck,
    };
    const organHost = { head: neck, up: thoracic, mid: lumbar, pelvis } as const;

    for (const organ of ORGANS) {
      const radius = sphereRadiusM(organ.ml);
      const mesh = ball(Math.max(radius, 0.008), MARK, 0.55, "organs");
      const hostGroup = organHost[organ.seg];
      const height = organ.seg === "head" ? len.head : organ.seg === "up" ? len.up : organ.seg === "mid" ? len.mid : len.pelvis;
      mesh.position.set(organ.leftMm / 1000, height * organ.u, organ.antMm / 1000);
      mesh.userData.base = radius;
      organs.add(mesh);
      hostGroup.attach(mesh);
    }

    const bustR = sphereRadiusM(561);
    const breastRightR = sphereRadiusM(567);
    const nipX = mm("internipple_mm", INTERNIPPLE_MM) / 2000;
    const areolaR = mm("areola_mm", NAC.areolaMm) / 2000;

    const uterus = ball(sphereRadiusM(31.4), MARK, 0.7, "organs");
    uterus.position.set(0, len.pelvis * 0.42, 0.02);
    organs.add(uterus);
    pelvis.add(uterus);
    const lining = new THREE.Mesh(
      new THREE.CylinderGeometry(0.008, 0.008, 0.007, 12),
      new THREE.MeshStandardMaterial({ color: JOINT, roughness: 0.4 }),
    );
    lining.userData.layer = "organs";
    lining.position.set(0, len.pelvis * 0.42, 0.02);
    organs.add(lining);
    pelvis.add(lining);
    const ovaryL = ball(sphereRadiusM(6.43), MARK, 0.85, "organs");
    const ovaryR = ball(sphereRadiusM(6.43), MARK, 0.85, "organs");
    ovaryL.position.set(0.04, len.pelvis * 0.5, 0.01);
    ovaryR.position.set(-0.04, len.pelvis * 0.5, -0.005);
    organs.add(ovaryL, ovaryR);
    pelvis.add(ovaryL, ovaryR);
    const follicle = ball(0.0035, JOINT, 1, "organs");
    follicle.position.set(-0.04, len.pelvis * 0.5, 0.012);
    organs.add(follicle);
    pelvis.add(follicle);

    const placeBone = (measured: number, segment: number, radius = 0.006) => {
      const length = Math.min(measured, segment * 0.98);
      const mesh = rod(length, radius);
      return mesh;
    };

    const arm = (side: 1 | -1, tag: "l" | "r") => {
      const shoulder = new THREE.Group();
      shoulder.position.set(side * shoulderX, len.up * 0.42, 0);
      thoracic.add(shoulder);
      const clavLen = mm("len_clavicle", CLAVICLE.lengthMm) / 1000;
      const clavR = circRadiusM(mm("girth_clavicle", CLAVICLE.midGirthMm));
      const clavFrom = new THREE.Vector3(side * 0.02, len.up * 0.9, 0.012);
      const clavAim = new THREE.Vector3(side * shoulderX, len.up * 0.42, 0).sub(clavFrom);
      clavAim.setLength(clavLen);
      const clav = rod(clavLen, clavR);
      clav.position.copy(clavFrom).addScaledVector(clavAim, 0.5);
      clav.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), clavAim.normalize());
      thoracic.add(clav);
      const scap = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), boneMat);
      scap.userData.layer = "bones";
      scap.scale.set(mm("scapula_breadth", SCAPULA.breadthMm) / 2000, mm("scapula_length", SCAPULA.lengthMm) / 2000, 0.008);
      scap.position.set(side * shoulderX * 0.45, len.up * 0.15, -rChest * 0.55);
      scap.rotation.z = (side * SCAPULA.upRotDeg * Math.PI) / 180;
      thoracic.add(scap);
      shoulder.add(ball(0.018, JOINT, 1, "bones"));
      const upper = capsule(len.uarm, env("uarm"), BONE, 0.55, "envelope");
      upper.position.y = -len.uarm * 0.5;
      envelope.add(upper);
      shoulder.add(upper);
      const rElbow = Math.max(rFore, mm("elbow_breadth", ELBOW_BREADTH_MM) / 2000);
      const humerus = placeBone(boneM("bone_humerus", 282.75), len.uarm);
      humerus.position.y = -len.uarm * 0.5;
      bones.add(humerus);
      shoulder.add(humerus);
      const com = ball(0.01, JOINT, 1, "com");
      com.position.y = -len.uarm * (row("uarm").comPct / 100);
      coms.add(com);
      shoulder.add(com);

      const elbow = new THREE.Group();
      elbow.position.y = -len.uarm;
      shoulder.add(elbow);
      elbow.add(ball(0.016, JOINT, 1, "bones"));
      const fore = capsule(len.farm, env("farm"), BONE, 0.55, "envelope");
      fore.position.y = -len.farm * 0.5;
      envelope.add(fore);
      elbow.add(fore);
      const ulna = placeBone(boneM("bone_ulna", 237.04), len.farm, 0.005);
      ulna.position.set(side * -0.008, -len.farm * 0.45, 0);
      const radiusBone = placeBone(boneM("bone_radius", 219.44), len.farm, 0.005);
      radiusBone.position.set(side * 0.008, -len.farm * 0.42, 0.006);
      bones.add(ulna, radiusBone);
      elbow.add(ulna, radiusBone);

      const pronation = new THREE.Group();
      pronation.position.y = -len.farm;
      elbow.add(pronation);
      const wrist = new THREE.Group();
      pronation.add(wrist);
      wrist.add(ball(rWrist, JOINT, 1, "bones"));
      const handMesh = capsule(len.hand, Math.min(env("hand"), handW * 0.45), BONE, 0.45, "envelope");
      handMesh.position.y = -len.hand * 0.5;
      envelope.add(handMesh);
      wrist.add(handMesh);

      for (const digit of DIGITS) {
        const finger = new THREE.Group();
        const across = digit.id === "I" ? -handW * 0.48 : digit.across * handW * 0.72;
        const forward = digit.id === "I" ? rWrist * 0.55 : 0;
        finger.position.set(across, digit.id === "I" ? -palm * 0.36 : -palm + 0.01, forward);
        if (digit.id === "I") {
          finger.rotation.z = side * 0.28;
          finger.rotation.x = -0.2;
        }
        wrist.add(finger);
        let cursor = 0;
        for (const bone of digit.bones) {
          const length = bone / 1000;
          const piece = rod(length, digit.id === "I" ? 0.005 : 0.004);
          piece.position.y = -(cursor + length * 0.5);
          bones.add(piece);
          finger.add(piece);
          cursor += length;
        }
      }

      return { shoulder, elbow, pronation, wrist };
    };

    const leg = (side: 1 | -1) => {
      const hip = new THREE.Group();
      hip.position.set(side * hipX, 0, 0);
      pelvis.add(hip);
      hip.add(ball(0.02, JOINT, 1, "bones"));
      const thigh = capsule(len.thigh, env("thigh"), BONE, 0.55, "envelope");
      thigh.position.y = -len.thigh * 0.5;
      envelope.add(thigh);
      hip.add(thigh);
      const rKnee = mm("femur_condyle", FEMUR_CONDYLE_MM) / 2000;
      const femur = placeBone(boneM("bone_femur", 442.19), len.thigh, 0.008);
      femur.position.y = -len.thigh * 0.5;
      bones.add(femur);
      hip.add(femur);
      const com = ball(0.012, JOINT, 1, "com");
      com.position.y = -len.thigh * (row("thigh").comPct / 100);
      coms.add(com);
      hip.add(com);

      const knee = new THREE.Group();
      knee.position.y = -len.thigh;
      hip.add(knee);
      knee.add(ball(0.018, JOINT, 1, "bones"));
      const patW = mm("patella_width", PATELLA.widthMm) / 2000;
      const patH = mm("patella_height", PATELLA.heightMm) / 2000;
      const patT = mm("patella_thick", PATELLA.thickMm) / 2000;
      const patella = new THREE.Mesh(new THREE.SphereGeometry(1, 18, 14), boneMat);
      patella.userData.layer = "bones";
      patella.scale.set(patW, patH, patT);
      patella.position.set(0, 0.01, rThighLow - patT + 0.007);
      knee.add(patella);
      bones.add(patella);
      const shank = capsule(len.shank, env("shank"), BONE, 0.55, "envelope");
      shank.position.y = -len.shank * 0.5;
      envelope.add(shank);
      knee.add(shank);
      const tibia = placeBone(boneM("bone_tibia", 377.7), len.shank, 0.007);
      tibia.position.y = -Math.min(boneM("bone_tibia", 377.7), len.shank * 0.98) * 0.5;
      bones.add(tibia);
      knee.add(tibia);

      const ankle = new THREE.Group();
      ankle.position.y = -len.shank;
      knee.add(ankle);
      ankle.add(ball(rAnkle * 0.85, JOINT, 1, "bones"));
      const subtalar = new THREE.Group();
      ankle.add(subtalar);
      const foot = capsule(len.foot, footR, BONE, 0.4, "envelope");
      foot.rotation.x = Math.PI / 2;
      foot.position.set(0, -footR * 0.3, len.foot * 0.28);
      envelope.add(foot);
      subtalar.add(foot);
      const heelBack = mm("len_calcaneus", CALCANEUS.lengthMm) / 1000;
      const calcH = mm("height_calcaneus", CALCANEUS.heightMm) / 1000;
      const archH = mm("height_arch", DORSAL_ARCH_MM) / 1000;
      const footLen = mm("len_foot_surface", FOOT_LENGTH_MM) / 1000;
      const ballAt = Math.min(mm("len_ball_foot", BALL_FOOT_MM) / 1000, footLen - 0.02);
      const neckSum = FOOT_RAYS.reduce((sum, ray) => sum + ray.neckMm, 0);
      const forefoot = new THREE.Group();
      forefoot.position.set(0, -footH * 0.35, ballAt - heelBack);
      subtalar.add(forefoot);
      const calc = new THREE.Mesh(
        new THREE.CapsuleGeometry(CALCANEUS.widthMm / 2000, Math.max(heelBack - CALCANEUS.widthMm / 1000, 0.01), 4, 8),
        new THREE.MeshStandardMaterial({ color: BONE, roughness: 0.45, metalness: 0.12 }),
      );
      calc.userData.layer = "bones";
      calc.rotation.x = Math.PI / 2;
      calc.position.set(0, -footH + calcH * 0.55, -heelBack * 0.45);
      bones.add(calc);
      subtalar.add(calc);

      let toeCursor = -footW / 2;
      for (const ray of FOOT_RAYS) {
        const dia = (footW * ray.neckMm) / neckSum;
        const radius = dia / 2;
        const center = toeCursor + dia / 2;
        toeCursor += dia;
        const toe = new THREE.Group();
        toe.position.set(center, -footH + radius * 0.85, ballAt - heelBack);
        if (ray.id === "I") toe.rotation.y = (side * HALLUX_ABD_DEG * Math.PI) / 180;
        subtalar.add(toe);
        // Skin toes are part of the skinned body; only the metatarsal rod stays on the bone layer.
        const mt = rod(ray.mtMm / 1000, Math.max(ray.neckMm / 2000, 0.003));
        mt.rotation.x = Math.PI / 2;
        mt.position.set(center * 0.55, -footH + calcH * 0.7, ballAt - heelBack - ray.mtMm / 2000);
        subtalar.add(mt);
      }
      const pin = (parent: THREE.Object3D, x: number, y: number, z: number) => {
        const node = new THREE.Object3D();
        node.position.set(x, y, z);
        parent.add(node);
        return node;
      };
      const kneeY = -len.thigh;
      const ligaments = {
        ACL: [
          pin(hip, 0, kneeY + 0.02, -0.008),
          pin(knee, 0, -0.01, 0.011),
        ],
        PCL: [
          pin(hip, 0, kneeY + 0.022, -0.014),
          pin(knee, 0, -0.012, -0.002),
        ],
        MCL: [
          pin(hip, -side * 0.016, kneeY + 0.048, 0),
          pin(knee, -side * 0.01, -0.055, 0.004),
        ],
        LCL: [
          pin(hip, side * 0.014, kneeY + 0.032, 0),
          pin(knee, side * 0.012, -0.03, 0),
        ],
        ATFL: [
          pin(knee, side * 0.012, -len.shank + 0.01, -0.002),
          pin(ankle, side * 0.006, -0.004, 0.008),
        ],
        CFL: [
          pin(knee, side * 0.012, -len.shank + 0.008, 0),
          pin(subtalar, side * 0.006, -0.016, -0.028),
        ],
      };

      return { hip, knee, ankle, subtalar, forefoot, ligaments };
    };

    const l3 = LEVELS.find((level) => level.id === "L3");
    const t12 = LEVELS.find((level) => level.id === "T12");
    if (l3 && t12) {
      const l3y = ((l3.up - TRUNK_Z0.torso_mid) * scale) / 1000;
      const t12y = ((t12.up - TRUNK_Z0.torso_mid) * scale) / 1000;
      const l3z = (l3.ant * scale) / 1000;
      const t12z = (t12.ant * scale) / 1000;
      const slope = (t12z - l3z) / Math.max(t12y - l3y, 0.001);
      const byId = Object.fromEntries(LUMBAR.map((v) => [v.id, v]));
      const centerFromL3 = (id: string) => {
        const order = ["L1", "L2", "L3", "L4", "L5"];
        const i = order.indexOf(id);
        const i3 = 2;
        const step = i > i3 ? 1 : -1;
        let cursor = 0;
        for (let k = i3; k !== i; k += step) {
          const a = byId[order[k]].h / 1000;
          const b = byId[order[k + step]].h / 1000;
          cursor += step * ((a + b) / 2);
        }
        return cursor;
      };
      for (const v of LUMBAR) {
        const body = new THREE.Mesh(
          new THREE.BoxGeometry(v.w / 1000, v.h / 1000, v.d / 1000),
          new THREE.MeshStandardMaterial({ color: BONE, roughness: 0.45, metalness: 0.12 }),
        );
        body.userData.layer = "bones";
        const dy = centerFromL3(v.id);
        body.position.set(0, l3y + dy, l3z + slope * dy);
        lumbar.add(body);
      }
      const l1 = byId.L1;
      let top = l3y + centerFromL3("L1") + l1.h / 2000;
      for (const level of [...THORACIC_LOW].reverse()) {
        const h = level.h / 1000;
        const center = top + h / 2;
        const body = boneBox(l1.w, level.h, l1.d);
        body.position.set(0, center, l3z + slope * (center - l3y));
        lumbar.add(body);
        top += h;
      }
    }

    let neckCursor = 0;
    for (const level of [...CERVICAL].reverse()) {
      const body = boneBox(level.w, level.h, level.d);
      body.position.set(0, neckCursor + level.h / 2000, -rNeck * 0.2);
      neck.add(body);
      neckCursor += level.h / 1000;
    }

    const sacrum = boneBox(mm("sacrum_w", PELVIS_BONE.sacrumW), mm("sacrum_h", PELVIS_BONE.sacrumH), PELVIS_BONE.s1W);
    sacrum.position.set(0, 0.02, -hipDepth * 0.35);
    pelvis.add(sacrum);
    const inlet = new THREE.Mesh(new THREE.TorusGeometry(1, 0.004, 8, 48), boneMat);
    inlet.userData.layer = "bones";
    inlet.rotation.x = Math.PI / 2;
    inlet.scale.set(mm("inlet_ml", PELVIS_BONE.inletMl) / 2000, mm("inlet_ap", PELVIS_BONE.inletAp) / 2000, 1);
    inlet.position.set(0, 0.03, 0.01);
    pelvis.add(inlet);
    const sym = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, mm("symphysis", PELVIS_BONE.symphysis) / 1000, 10), boneMat);
    sym.userData.layer = "bones";
    sym.position.set(0, -0.01, hipDepth * 0.55);
    pelvis.add(sym);
    const ramusLen = PELVIS_BONE.pubicL / 1000;
    const ramusAngle = (mm("subpubic_deg", PELVIS_BONE.subpubicDeg) / 2) * (Math.PI / 180);
    for (const side of [1, -1] as const) {
      const ilium = boneBox(8, mm("innominate_h", PELVIS_BONE.innominateH), mm("iliac_ap", PELVIS_BONE.iliacAp));
      ilium.position.set(side * hipBreadth * 0.32, 0.01, 0);
      pelvis.add(ilium);
      const cup = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), boneMat);
      cup.userData.layer = "bones";
      cup.scale.set(PELVIS_BONE.acetabularW / 2000, PELVIS_BONE.acetabularH / 2000, PELVIS_BONE.acetabularW / 2000);
      cup.position.set(side * hipX, 0, 0);
      pelvis.add(cup);
      const ramus = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, ramusLen, 8), boneMat);
      ramus.userData.layer = "bones";
      ramus.position.set(side * Math.sin(ramusAngle) * ramusLen * 0.5, -0.01 - Math.cos(ramusAngle) * ramusLen * 0.5, hipDepth * 0.5);
      ramus.rotation.z = side * ramusAngle;
      pelvis.add(ramus);
      const ischium = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, PELVIS_BONE.ischialL / 1000, 8), boneMat);
      ischium.userData.layer = "bones";
      ischium.position.set(side * hipX * 0.55, -PELVIS_BONE.ischialL / 2000, -0.01);
      pelvis.add(ischium);
    }

    const leftArm = arm(1, "l");
    const rightArm = arm(-1, "r");
    const leftLeg = leg(1);
    const rightLeg = leg(-1);

    const skinMeasures = {
      hipY,
      len,
      rHead,
      rNeck,
      rChest,
      rWaist,
      rThigh,
      rThighLow,
      rCalf,
      rAnkle,
      rBiceps,
      rFore,
      rWrist,
      hipBreadth,
      hipDepth,
      shoulderX,
      hipX,
      handW,
      footW,
      heelW,
      palm,
      footH,
      neckLen,
      rShoulder,
      bustR,
      breastRightR,
      nipX,
      areolaR,
      heelBack: mm("len_calcaneus", CALCANEUS.lengthMm) / 1000,
      calcH: mm("height_calcaneus", CALCANEUS.heightMm) / 1000,
      archH: mm("height_arch", DORSAL_ARCH_MM) / 1000,
      footLen: mm("len_foot_surface", FOOT_LENGTH_MM) / 1000,
      ballAt: Math.min(mm("len_ball_foot", BALL_FOOT_MM) / 1000, mm("len_foot_surface", FOOT_LENGTH_MM) / 1000 - 0.02),
      elbowBreadth: mm("elbow_breadth", ELBOW_BREADTH_MM) / 1000,
      kneeR: mm("femur_condyle", FEMUR_CONDYLE_MM) / 2000,
      halluxAbdDeg: HALLUX_ABD_DEG,
    };
    // Bind the MakeHuman mesh in its A-pose: the asset is not unfolded to a
    // hanging rest, so the shoulder joints must match that abduction
    // before skeleton.calculateInverses() runs.
    leftArm.shoulder.rotation.z = -THREE.MathUtils.degToRad(MH_APOSE_ABD_DEG);
    rightArm.shoulder.rotation.z = THREE.MathUtils.degToRad(MH_APOSE_ABD_DEG);
    worldRoot.updateMatrixWorld(true);
    const skinJoints = {
      pelvis,
      lumbar,
      thoracic,
      neck,
      head,
      shoulderL: leftArm.shoulder,
      elbowL: leftArm.elbow,
      wristL: leftArm.wrist,
      shoulderR: rightArm.shoulder,
      elbowR: rightArm.elbow,
      wristR: rightArm.wrist,
      hipL: leftLeg.hip,
      kneeL: leftLeg.knee,
      ankleL: leftLeg.ankle,
      ballL: leftLeg.forefoot,
      hipR: rightLeg.hip,
      kneeR: rightLeg.knee,
      ankleR: rightLeg.ankle,
      ballR: rightLeg.forefoot,
    };
    let bodySkin: BodySkinHandle | null = null;
    let skinCancelled = false;
    let realBones: RealBoneHandle | null = null;
    let realOrgans: RealOrganHandle | null = null;
    let hasRealOrgans = false;
    let realFat: RealOrganHandle | null = null;
    let hasRealFat = false;
    const realOrganHi = createOrganHighlightMaterial();
    let realMuscles: RealMuscleHandle | null = null;
    let realLineaAlba: RealOrganHandle | null = null;
    let realHandIntrinsics: RealOrganHandle | null = null;
    let realCartilage: RealOrganHandle | null = null;
    let headCoat: HeadCoatHandle | null = null;
    let bodyTexture: SkinTextureOverlay | null = null;
    let headProxies: HeadProxyHandle | null = null;
    let neckAirway: NeckAirwayHandle | null = null;
    const headBackdropMat = createHeadBackdropMaterial();
    let hasRealMuscles = false;
    const realMuscleHi = createMuscleHighlightMaterial();
    let hasRealSkeleton = false;
    const realBoneMat = createBoneMaterial();
    const realBoneHi = createBoneMaterial();
    realBoneHi.emissive.setHex(0x6a9c32);
    realBoneHi.emissiveIntensity = 0.6;

    scene.traverse((obj) => {
      if (obj.userData.layer === "bones" && !obj.userData.realBone) obj.userData.schematic = true;
      if (obj.userData.layer === "organs" && !obj.userData.realOrgan) obj.userData.schematic = true;
      if (obj.userData.layer === "muscles" && !obj.userData.realMuscle) obj.userData.schematic = true;
    });

    const world = new THREE.Vector3();
    const local = new THREE.Vector3();
    const linkPoint = new THREE.Vector3();
    const linkMat = new THREE.LineBasicMaterial({ color: 0x7dcec4 });
    const linkGroup = new THREE.Group();
    linkGroup.userData.layer = "links";
    scene.add(linkGroup);
    const chains: THREE.Object3D[][] = [
      [pelvis, lumbar, thoracic, neck, head],
      [thoracic, leftArm.shoulder, leftArm.elbow, leftArm.wrist],
      [thoracic, rightArm.shoulder, rightArm.elbow, rightArm.wrist],
      [pelvis, leftLeg.hip, leftLeg.knee, leftLeg.ankle],
      [pelvis, rightLeg.hip, rightLeg.knee, rightLeg.ankle],
    ];
    const linkLines = chains.flatMap((chain) =>
      chain.slice(1).map((node, index) => {
        const positions = new Float32Array(6);
        const geo = new THREE.BufferGeometry();
        geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
        const line = new THREE.Line(geo, linkMat);
        linkGroup.add(line);
        return { a: chain[index], b: node, positions, line };
      }),
    );
    const ligamentMat = new THREE.LineBasicMaterial({ color: 0xe07a5f });
    const ligamentGroup = new THREE.Group();
    ligamentGroup.userData.layer = "ligaments";
    scene.add(ligamentGroup);
    const ligamentLines: { id: string; a: THREE.Object3D; b: THREE.Object3D; positions: Float32Array; line: THREE.Line }[] = [];
    const addLigament = (id: string, a: THREE.Object3D, b: THREE.Object3D) => {
      const positions = new Float32Array(6);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
      const line = new THREE.Line(geo, ligamentMat);
      ligamentGroup.add(line);
      ligamentLines.push({ id, a, b, positions, line });
    };
    for (const spec of [...KNEE_LIGAMENTS, { id: "ATFL" }, { id: "CFL" }]) {
      for (const limb of [leftLeg, rightLeg]) {
        const pair = limb.ligaments[spec.id as keyof typeof limb.ligaments];
        addLigament(spec.id, pair[0], pair[1]);
      }
    }
    for (const side of [1, -1] as const) {
      const start = new THREE.Object3D();
      const end = new THREE.Object3D();
      const dir = new THREE.Vector3(side * 0.75, -0.45, 0.5).normalize().multiplyScalar(ROUND_LIGAMENT_MM / 1000);
      start.position.set(side * 0.02, len.pelvis * 0.42, 0.02);
      end.position.copy(start.position).add(dir);
      pelvis.add(start, end);
      addLigament("round", start, end);
    }
    let ligamentTick = 0;
    const muscleLines = MUSCLES.map((muscle) => {
      const positions = new Float32Array(muscle.points.length * 3);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
      const line = new THREE.Line(
        geo,
        new THREE.LineBasicMaterial({ color: MUSCLE, transparent: true, opacity: 0.9 }),
      );
      line.userData.layer = "muscles";
      line.userData.schematic = true;
      // Real BodyParts3D meshes now exist for RA / QL / IO / MF, so the
      // schematic trunk lines hide with the other lines when that layer is on.
      muscleGroup.add(line);
      return { muscle, positions, line };
    });
    for (const level of LEVELS) {
      // Schematic trunk-level dots (lime). They used to be tagged as
      // ordinary muscles, so they stayed visible — and showed through
      // holes in the abdominal wall — whenever the muscle layer was on,
      // even with the COM toggle off and real BodyParts3D meshes loaded.
      const marker = ball(0.011, JOINT, 1, "muscles");
      marker.userData.schematic = true;
      marker.position.set(
        (level.left * scale) / 1000,
        ((level.up - TRUNK_Z0.torso_mid) * scale) / 1000,
        (level.ant * scale) / 1000,
      );
      lumbar.add(marker);
    }

    const composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    const gtao = new GTAOPass(scene, camera, canvas.clientWidth || 1, canvas.clientHeight || 1);
    gtao.output = GTAOPass.OUTPUT.Default;
    // GTAO's MeshNormalMaterial is FrontSide by default, so inward-wound
    // patches of official thin organ shells leave holes in the AO
    // depth/normal buffer. The stock radius 0.25 m and thickness 1 m
    // then self-occlude 2–6 mm walls and official openings into black
    // pits (shots 01 vs 13 / 24). DoubleSide the G-buffer and cap AO
    // at a few centimetres so contact shadows remain on the figure.
    gtao.normalMaterial.side = THREE.DoubleSide;
    gtao.updateGtaoMaterial({ radius: 0.08, thickness: 0.04 });
    excludeGhostsFromGtao(gtao, scene);
    composer.addPass(gtao);
    composer.addPass(new OutputPass());

    const resize = () => {
      const w = canvas.clientWidth || 1;
      const h = canvas.clientHeight || 1;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(w, h, false);
      composer.setSize(w, h);
      gtao.setSize(w, h);
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);

    let frame = 0;
    let painted = false;
    const loop = () => {
      const state = useModel.getState();
      const pose = state.pose;
      const deg = (id: string) => ((pose[id] ?? 0) * Math.PI) / 180;
      // Biomech X-forward / Z-right maps to Three as x = -z, z = x, yaw = -heading.
      const root = state.worldRoot;
      const threeX = root.active ? -root.z : 0;
      const threeZ = root.active ? root.x : 0;
      worldRoot.position.set(threeX, 0, threeZ);
      worldRoot.rotation.y = root.active ? -root.heading : 0;
      pelvis.rotation.x = -deg("pelvis_tilt");
      pelvis.rotation.z = -deg("pelvis_obliq");
      pelvis.rotation.y = 0;
      lumbar.rotation.x = -deg("lumbar_flex");
      lumbar.rotation.z = deg("lumbar_bend");
      lumbar.rotation.y = deg("lumbar_rot");
      thoracic.rotation.x = -deg("thoracic_flex");
      thoracic.rotation.z = deg("thoracic_bend");
      thoracic.rotation.y = deg("thoracic_rot");
      neck.rotation.x = -deg("neck_flex");
      neck.rotation.z = deg("neck_bend");
      neck.rotation.y = deg("neck_rot");

      const poseArm = (joints: typeof leftArm, tag: "l" | "r", side: 1 | -1) => {
        joints.shoulder.rotation.x = -deg(`shoulder_flex_${tag}`);
        joints.shoulder.rotation.z = -side * deg(`shoulder_abd_${tag}`);
        joints.shoulder.rotation.y = deg(`shoulder_rot_${tag}`);
        joints.elbow.rotation.x = -deg(`elbow_flex_${tag}`);
        joints.pronation.rotation.y = deg(`forearm_pro_${tag}`);
        joints.wrist.rotation.x = -deg(`wrist_flex_${tag}`);
        joints.wrist.rotation.z = deg(`wrist_dev_${tag}`);
      };
      poseArm(leftArm, "l", 1);
      poseArm(rightArm, "r", -1);

      const poseLeg = (joints: typeof leftLeg, tag: "l" | "r", side: 1 | -1) => {
        joints.hip.rotation.x = -deg(`hip_flex_${tag}`);
        joints.hip.rotation.z = -side * deg(`hip_abd_${tag}`);
        joints.hip.rotation.y = deg(`hip_rot_${tag}`);
        joints.knee.rotation.x = deg(`knee_flex_${tag}`);
        joints.ankle.rotation.x = -deg(`ankle_${tag}`);
        joints.subtalar.rotation.z = side * deg(`subtalar_${tag}`);
        // Positive ball_* is MTP dorsiflexion (heuristic roll). Sign matches ankle.
        joints.forefoot.rotation.x = -deg(`ball_${tag}`);
      };
      poseLeg(leftLeg, "l", 1);
      poseLeg(rightLeg, "r", -1);

      const bScale = breastScale(state.mensesDay);
      bodySkin?.setBreastScale(bScale);
      const uScale = Math.cbrt(uterusMl(state.mensesDay) / 31.4);
      uterus.scale.setScalar(uScale);
      const oScale = Math.cbrt(ovaryMl(state.mensesDay) / 6.43);
      ovaryL.scale.setScalar(oScale);
      ovaryR.scale.setScalar(oScale);
      const fR = follicleMm(state.ovDay) / 2000;
      follicle.scale.setScalar(fR / 0.0035);
      const liningMm = endometriumOn(state.mensesDay)?.median ?? 7;
      lining.scale.y = Math.max(liningMm / 7, 0.4);

      const look = viewLook(state.layers);
      // Procedural fallback nipples share the skin look.
      const nacGhost = look.skin === "ghost";
      if (nacMat.transparent !== nacGhost) {
        nacMat.transparent = nacGhost;
        nacMat.needsUpdate = true;
      }
      nacMat.opacity = nacGhost ? 0.25 : 1;
      nacMat.depthWrite = !nacGhost;
      setGhostBare(skinGhost, look.bareSkinGhost);
      if (bodySkin) applySurfaceLook(bodySkin.mesh, look.skin, skinMat, skinGhost, 3);
      const headL = { ...state.layers, internals: look.skin === "ghost" };
      if (bodyTexture) bodyTexture.mesh.visible = bodySkinTextureVisible(look.skin);
      if (headCoat) headCoat.mesh.visible = headCoatOverlayVisible(headL, Boolean(bodyTexture));
      headProxies?.setVisible(headProxiesVisible(headL));
      if (neckAirway) neckAirway.mesh.visible = neckAirwayVisible(headL, headCoatActive(headL));

      scene.traverse((obj) => {
        const layer = obj.userData.layer as keyof Layers | undefined;
        if (!layer) return;
        const hideSchematic =
          (hasRealSkeleton && layer === "bones" && obj.userData.schematic) ||
          (hasRealOrgans && layer === "organs" && obj.userData.schematic) ||
          (hasRealFat && layer === "fat" && obj.userData.schematic) ||
          (hasRealMuscles && layer === "muscles" && obj.userData.schematic && !obj.userData.keepSchematic);
        obj.visible = state.layers[layer] && !hideSchematic;
      });
      muscleGroup.visible = state.layers.muscles;
      if (realFat) {
        for (const mesh of realFat.meshes) {
          const id = (mesh.userData.organ as { id?: string } | undefined)?.id ?? "";
          if (isFatInnerId(id)) {
            // Glands and Cooper ligaments sit inside the breast fat; shown
            // only when the fat is a see-through ghost (else they speckle).
            mesh.visible = Boolean(state.layers.fat) && look.fat === "ghost";
            continue;
          }
          applySurfaceLook(mesh, look.fat, mesh.userData.baseMaterial as THREE.Material, fatGhost, 2);
        }
      }
      coms.visible = state.layers.com;
      if (realMuscles) {
        const showAll = state.muscleDepth === "all";
        const selectedId = state.selectedMuscle?.id ?? null;
        for (const mesh of realMuscles.meshes) {
          const muscle = mesh.userData.muscle as { id?: string; stem?: string } | undefined;
          const id = muscle?.id ?? mesh.name;
          const keep = showAll || isDefaultMuscleVisible(id, muscle?.stem) || id === selectedId;
          mesh.visible = Boolean(state.layers.muscles && keep);
        }
        tintMusclesByActivation(realMuscles.meshes, state.gaitPhase, selectedId);
      }
      headCoatClipUniform.value = headCoat && headCoatActive(headL) ? 1 : 0;
      if (headCoat && headCoatActive(headL)) {
        for (const mesh of realMuscles?.meshes ?? []) {
          if (!mesh.visible) continue;
          if (headCoat.covers(mesh)) mesh.visible = false;
          else prepareHeadCoatClip(mesh, headCoat.axis, bodySkin?.mesh.skeleton);
        }
      }
      if (realLineaAlba) {
        for (const mesh of realLineaAlba.meshes) {
          mesh.visible = Boolean(state.layers.muscles);
        }
      }
      if (realHandIntrinsics) {
        const showAll = state.muscleDepth === "all";
        const selectedId = state.selectedMuscle?.id ?? null;
        for (const mesh of realHandIntrinsics.meshes) {
          const muscle = mesh.userData.muscle as { id?: string; stem?: string } | undefined;
          const id = muscle?.id ?? mesh.name;
          const keep = showAll || isDefaultMuscleVisible(id, muscle?.stem) || id === selectedId;
          mesh.visible = Boolean(state.layers.muscles && keep);
        }
      }
      if (realCartilage) {
        for (const mesh of realCartilage.meshes) {
          mesh.visible = Boolean(state.layers.cartilage) && !(headCoat && headCoatActive(headL) && headCoat.covers(mesh));
        }
      }
      // HRA eyes live on the organs layer; also show them with muscles
      // so the orbits are not empty when the organ toggle is off.
      if (realOrgans && state.layers.muscles) {
        for (const mesh of realOrgans.meshes) {
          const id = mesh.userData.organ?.id as string | undefined;
          if (id === "eye_l" || id === "eye_r") mesh.visible = true;
        }
      }
      // Official cranial vault, sternum and femurs write depth (no color)
      // only in muscle-only views, so the eyes cannot leak through the
      // open cranium from the back (shot 164). When skin or fat is on,
      // a depth-only vault read as a black crown (shot 255): show the
      // official skull in bone colour instead, and skip the femur /
      // sternum occluders so they do not punch black ovals through SAT.
      if (realBones) {
        const musclesOn = Boolean(state.layers.muscles);
        const bonesOn = Boolean(state.layers.bones);
        const skinOn = Boolean(state.layers.skin);
        const fatOn = Boolean(state.layers.fat);
        for (const mesh of realBones.meshes) {
          const fma = (mesh.userData.bone as { fma?: string } | undefined)?.fma;
          const mode = look.hideBonesUnderOpaqueSkin
            ? "off"
            : occluderMode({ musclesOn, bonesOn, skinOn, fatOn, fma });
          const base = mesh.userData.baseMaterial as THREE.Material | undefined;
          const joint = (mesh.userData.bone as { joint?: string } | undefined)?.joint;
          if (headBackdropActive({ muscles: musclesOn, bones: bonesOn, skin: skinOn, fat: fatOn }, joint)) {
            mesh.visible = true;
            mesh.material = headBackdropMat;
            mesh.castShadow = false;
          } else if (mode === "boneColor" && headCraniumHiddenByCoat(headL, joint)) {
            mesh.visible = false;
          } else if (mode === "depth") {
            mesh.visible = true;
            mesh.material = isLegInteriorOccluderFma(fma) || isSternumInteriorFma(fma) ? legInteriorMat : depthOccluderMat;
            mesh.castShadow = false;
          } else if (mode === "boneColor") {
            mesh.visible = true;
            if (base) mesh.material = base;
            mesh.castShadow = false;
          } else if (bonesOn) {
            if (base) mesh.material = base;
            mesh.castShadow = true;
          } else if (base) {
            mesh.material = base;
          }
          // Opaque natural skin: nothing under it is drawn (the bone-colour
          // vault had poked through the scalp, b00/b01 shots).
          if (look.hideBonesUnderOpaqueSkin) mesh.visible = false;
        }
      }

      pelvis.updateMatrixWorld(true);
      for (const item of muscleLines) {
        item.muscle.points.forEach((point, index) => {
          const group = segGroups[point.seg];
          local.set(
            (point.left * scale) / 1000,
            ((point.up - TRUNK_Z0[point.seg]) * scale) / 1000,
            (point.ant * scale) / 1000,
          );
          world.copy(local);
          group.localToWorld(world);
          item.positions[index * 3] = world.x;
          item.positions[index * 3 + 1] = world.y;
          item.positions[index * 3 + 2] = world.z;
        });
        item.line.geometry.attributes.position.needsUpdate = true;
        const code = item.muscle.id.replace(/_[lr]$/, "");
        const mat = item.line.material as THREE.LineBasicMaterial;
        mat.color.setHex(code === state.muscleId ? JOINT : MUSCLE);
      }
      for (const link of linkLines) {
        link.a.getWorldPosition(world);
        link.b.getWorldPosition(linkPoint);
        link.positions[0] = world.x;
        link.positions[1] = world.y;
        link.positions[2] = world.z;
        link.positions[3] = linkPoint.x;
        link.positions[4] = linkPoint.y;
        link.positions[5] = linkPoint.z;
        link.line.geometry.attributes.position.needsUpdate = true;
      }
      const ligamentLive: Record<string, number> = {};
      const ligamentCount: Record<string, number> = {};
      for (const lig of ligamentLines) {
        lig.a.getWorldPosition(world);
        lig.b.getWorldPosition(linkPoint);
        lig.positions[0] = world.x;
        lig.positions[1] = world.y;
        lig.positions[2] = world.z;
        lig.positions[3] = linkPoint.x;
        lig.positions[4] = linkPoint.y;
        lig.positions[5] = linkPoint.z;
        lig.line.geometry.attributes.position.needsUpdate = true;
        const mmLen = world.distanceTo(linkPoint) * 1000;
        ligamentLive[lig.id] = (ligamentLive[lig.id] ?? 0) + mmLen;
        ligamentCount[lig.id] = (ligamentCount[lig.id] ?? 0) + 1;
      }
      if (ligamentTick++ % 8 === 0) {
        for (const id of Object.keys(ligamentLive)) ligamentLive[id] /= ligamentCount[id];
        useModel.setState({ ligamentMm: ligamentLive });
      }

      const follow = new THREE.Vector3(threeX, 0.82, threeZ);
      const delta = follow.clone().sub(controls.target);
      camera.position.add(delta);
      controls.target.copy(follow);
      shadow.position.x = threeX;
      shadow.position.z = threeZ;
      floorGrid.setCenter(threeX, threeZ);
      key.position.set(threeX + 1.6, 3.8, threeZ + 2.8);
      keyTarget.position.set(threeX, 0.85, threeZ);
      fill.position.set(threeX - 1.4, 1.8, threeZ + 1.6);
      rim.position.set(threeX - 2.4, 2.2, threeZ - 1.6);
      backKey.position.set(threeX + 1.8, 2.6, threeZ - 2.4);
      controls.update();
      composer.render();
      if (!painted) {
        painted = true;
        setLive(true);
      }
      frame = requestAnimationFrame(loop);
    };
    const skinMode = useModel.getState().skinMode ?? "makehuman";
    const bootSkin = async () => {
      const skeletonPromise = loadBodyPartsSkeleton();
      const handBonesPromise = loadOfficialHandBones().catch((err) => {
        console.warn("official hand bones failed, keeping the packed hand", err);
        return null;
      });
      let mhSkinData: MakeHumanSkinData | null = null;
      let fatDataForSeat: OrgansData | null = null;
      try {
        if (skinMode === "procedural") {
          if (skinCancelled) return;
          bodySkin = createSkinnedBody(scene, skinJoints, skinMeasures, skinMat, 0.012);
        } else {
          const [rawSkin, breastFat] = await Promise.all([
            loadMakeHumanSkin(),
            loadHraFat().catch(() => null),
          ]);
          if (skinCancelled) return;
          // Skin wraps the official HRA breast tissue (+1.45 mm, Huang 2008)
          // before anything else is seated against it.
          const wrapped = breastFat ? wrapSkinOverOfficialBreast(rawSkin, breastFat).skin : rawSkin;
          // Fair the flank step left by the buttock-girth fit (band-limited,
          // normal-projected Taubin; fitted ANSUR station girths move < 1 %),
          // then soften the pelvic normals.
          const data = softenPelvicNormals(fairHipStep(wrapped).skin);
          mhSkinData = data;
          bodySkin = createMakeHumanSkin(scene, skinJoints, data, skinMat);
          headCoat = createHeadCoat(bodySkin.mesh, skinMat);
          const skinned = bodySkin.mesh;
          loadSkinTexture()
            .then((tex) => {
              if (skinCancelled) return;
              headCoat?.dispose();
              headCoat = createHeadCoat(skinned, skinMat, tex);
              // The whole body carries the same CC0 texture (one skin, no
              // face/body seam); the head coat stays for the coat view.
              bodyTexture = createSkinTextureOverlay(skinned, tex, skinMat, { mask: null, name: "skin-texture" });
              const hair = headProxies?.meshes.find((m) => m.name === "mh-hair");
              shadeCoatHairline(headCoat, skinned, hair);
              shadeCoatHairline(bodyTexture, skinned, hair);
            })
            .catch((err) => console.warn("MakeHuman skin texture failed", err));
          loadHeadProxies()
            .then((proxies) => {
              if (skinCancelled) return;
              // Lower the cap front to a natural hairline (hairline.ts).
              // then one smooth contour with the card ends snapped onto it.
              let contour: HairlineContour | null = null;
              const fitted = proxies.map((p) => {
                if (p.id !== "hair") return p;
                const lowered = lowerHairFront(p.position, data);
                contour = hairlineContour(lowered, data);
                return { ...p, position: snapCardsToContour(lowered, p.index, data, contour) };
              });
              headProxies = attachHeadProxies(skinned, fitted);
              const hair = headProxies.meshes.find((m) => m.name === "mh-hair");
              if (contour) for (const m of headProxies.meshes) if (m.name.startsWith("mh-hair")) {
                patchHairlineFade(m.material as THREE.Material, contour);
                if (m.castShadow) m.customDepthMaterial = hairlineDepthMaterial(contour);
              }
              shadeCoatHairline(headCoat, skinned, hair);
              shadeCoatHairline(bodyTexture, skinned, hair);
            })
            .catch((err) => console.warn("MakeHuman head proxies failed", err));
        }
      } catch (err) {
        console.warn("MakeHuman skin failed, using the procedural fallback", err);
        if (skinCancelled) return;
        bodySkin = createSkinnedBody(scene, skinJoints, skinMeasures, skinMat, 0.012);
      }
      let skeletonData: Awaited<ReturnType<typeof loadBodyPartsSkeleton>> | null = null;
      let spineSeat: SpineSeat | null = null;
      const capLarynx = <T extends Parameters<typeof capLarynxInsideSkin>[0]>(c: T): T =>
        mhSkinData && spineSeat ? (capLarynxInsideSkin(c, mhSkinData, spineSeat).data as T) : c;
      let handSeat: ArmChainSeat | null = null;
      let scapSeat: ScapulaSeat | null = null;
      let chestWall: { costal: OrgansData; fields: WallField[] } | null = null;
      let fingerSeat: FingerSeatAll | null = null;
      let legPipeline: LegPipeline | null = null;
      let hyoidSeated: ReturnType<typeof hyoidSeat> | null = null;
      let bonesBeforeHyoid: Awaited<ReturnType<typeof loadBodyPartsSkeleton>> | null = null;
      try {
        let skel = await skeletonPromise;
        if (mhSkinData) {
          try {
            const side = await loadLegSidecars();
            const legSeated = seatLegSkeleton(mhSkinData, skel, side.fibula, side.reseat, side.chain, side.hip);
            skel = legSeated.skeleton;
            legPipeline = legSeated.legs;
          } catch (err) {
            console.warn("leg seat failed, legs stay packed", err);
          }
        }
        if (mhSkinData) {
          const handBones = await handBonesPromise;
          const withHands = handBones ? withOfficialHandBones(skel, handBones) : skel;
          handSeat = computeArmChainSeat(mhSkinData, withHands);
          const chained = applyArmChainSeatToSkeleton(withHands, handSeat);
          try {
            fingerSeat = computeFingerSeat(mhSkinData, chained, handSeat);
          } catch (err) {
            console.warn("finger seat failed, fingers keep the packed pose", err);
          }
          skeletonData = fingerSeat ? applyFingerSeatToSkeleton(chained, fingerSeat) : chained;
          // Head/neck: the spine seat runs on the arm-seated skeleton.
          // With the packed larynx the C3–C7 fairing leaves room behind it for the pharyngeal wall.
          const packedCartilage = await loadBp3dCartilage().catch(() => null);
          spineSeat = computeSpineSeat(mhSkinData, skeletonData, packedCartilage);
          skeletonData = applySpineSeatToSkeleton(skeletonData, spineSeat);
          // Anterior chest wall: rib ends 1–7 move with the sternum, the wall (and the
          // costal cartilages seated on it) stays inside the skin.
          try {
            const costalRaw = await loadCostalCartilage();
            const rawSkel = await skeletonPromise;
            const aligned = alignRibEndsToSternum(rawSkel, skeletonData, costalRaw);
            const fit = fitChestWallInSkin(aligned, seatCostalCartilage(costalRaw, rawSkel, aligned), mhSkinData);
            skeletonData = fit.bones;
            chestWall = { costal: fit.costal, fields: fit.fields };
          } catch (err) {
            console.warn("chest wall seat failed, ribs stay on the spine seat", err);
          }
          // Scapula onto the (spine-seated) ribs, clavicle to the acromion.
          scapSeat = computeScapulaSeat(mhSkinData, skeletonData, handSeat);
          skeletonData = applyScapulaSeatToSkeleton(skeletonData, scapSeat);
          // Hyoid onto the seated larynx: thyroid translation + forward offset fitted to H–Me / C3–H; its muscles follow below.
          if (packedCartilage) {
            const larynxFollow = await loadHeadFollow().catch(() => null);
            hyoidSeated = hyoidSeat(packedCartilage, capLarynx(followLaryngealCartilage(packedCartilage, skeletonData, larynxFollow, mhSkinData)), skeletonData);
            bonesBeforeHyoid = skeletonData;
            skeletonData = seatHyoidOnLarynx(skeletonData, hyoidSeated.shift);
          }
        } else {
          skeletonData = skel;
        }
        if (!skinCancelled) {
          realBones = attachBodyPartsSkeleton(skinJoints, skeletonData, realBoneMat, realBoneHi);
          hasRealSkeleton = true;
        }
      } catch (err) {
        console.warn("BodyParts3D skeleton failed, keeping schematic bones", err);
      }
      let headFollow: HeadFollow | null = null;
      try {
        headFollow = await loadHeadFollow();
      } catch (err) {
        console.warn("head-follow sidecar failed, muscles stay on the packed field", err);
      }
      let fatDisplay: OrgansData | null = null;
      try {
        const fatData = await loadHraFat();
        if (!skinCancelled) {
          fatDataForSeat = fatData;
          fatDisplay = { ...fatData, positions: fatData.positions.slice() };
          realFat = attachHraFat(skinJoints, fatDisplay, realOrganHi);
          assignFatMaterial(realFat.meshes, fatMat);
          hasRealFat = true;
        }
      } catch (err) {
        console.warn("HuBMAP HRA fat/mammary failed", err);
      }
      let seatedCartilageRest: Awaited<ReturnType<typeof loadBp3dCartilage>> | null = null;
      let seatedCartilageEarly: Awaited<ReturnType<typeof loadBp3dCartilage>> | null = null;
      let followedMuscles: Awaited<ReturnType<typeof loadBodyPartsMuscles>> | null = null;
      let seatedOrgansRef: Awaited<ReturnType<typeof loadHraOrgans>> | null = null;
      let seatedVisceraRef: Awaited<ReturnType<typeof loadBp3dViscera>> | null = null;
      let seatedLineaRef: Awaited<ReturnType<typeof loadBp3dLineaAlba>> | null = null;
      let seatedHandsRef: Awaited<ReturnType<typeof loadBp3dHandIntrinsics>> | null = null;
      let seatedAirwayRef: Awaited<ReturnType<typeof loadNeckAirway>> | null = null;
            try {
        const muscleData = mergeIliotibialTracts(await loadBodyPartsMuscles(), await loadBp3dIliotibial());
        if (!skinCancelled) {
          const legPacked = reseatLegMuscles(muscleData, legPipeline);
          const headFollowed = headFollow ? followHeadMuscles(legPacked, headFollow) : legPacked;
          const followed = spineSeat ? applySpineSeatToMuscles(headFollowed, spineSeat, legPacked) : headFollowed;
          let wrapped = followed;
          let earlyCartilage: Awaited<ReturnType<typeof loadBp3dCartilage>> | null = null;
          let earlySeatedCartilage: Awaited<ReturnType<typeof loadBp3dCartilage>> | null = null;
          try {
            earlyCartilage = await loadBp3dCartilage();
            earlySeatedCartilage = skeletonData
              ? capLarynx(followLaryngealCartilage(earlyCartilage, skeletonData, headFollow, mhSkinData ?? undefined))
              : earlyCartilage;
            wrapped = wrapLarynxWithInfrahyoids(
              followed,
              earlySeatedCartilage,
              muscleData,
              earlyCartilage,
              mhSkinData ?? undefined,
            );
            // Longus colli/capitis on the bodies, pharyngeal wall in front of them (PVST, PMC7188264).
            if (spineSeat && skeletonData) wrapped = seatPrevertebralNeck(wrapped, skeletonData, earlySeatedCartilage);
            // Everything attached to the hyoid after it (smooth field).
            if (hyoidSeated && bonesBeforeHyoid) wrapped = followHyoidMuscles(wrapped, bonesBeforeHyoid, earlySeatedCartilage, hyoidSeated.shift, hyoidSeated.larynx, muscleData, undefined, mhSkinData ?? undefined);
          } catch (err) {
            console.warn("larynx wrap failed, infrahyoids stay on the cervical follow", err);
          }
          const handSeated = handSeat && mhSkinData
            ? (() => {
                const sleeved = applyArmSleeveToMuscles(applyShoulderCapToMuscles(applyArmChainSeatToMuscles(wrapped, handSeat), mhSkinData, handSeat), mhSkinData, handSeat);
                const fingered = fingerSeat ? applyFingerSeatToMuscles(sleeved, fingerSeat, handSeat) : sleeved;
                return scapSeat ? applyScapulaSeatToMuscles(fingered, scapSeat) : fingered;
              })()
            : wrapped;
          const enveloped = mhSkinData
            ? seatMusclesInsideEnvelope(handSeated, mhSkinData, fatDataForSeat).muscles
            : handSeated;
          // Legs overwrite their own verts of the envelope-seated set in
          // place; the arms' humeral insertions re-attach after both.
          if (mhSkinData) finishLegMuscles(handSeated, enveloped, mhSkinData, legPipeline);
          // Shoulder girdle: the envelope column steps and the insertion re-attach
          // become one smooth displacement field (no torn sheets or spikes).
          const girdled = handSeat ? smoothGirdleEnvelope(handSeated, reattachHumeralInsertions(enveloped, wrapped, handSeat)) : enveloped;
          // Serratus anterior back onto the seated ribs (it floated 19–40 mm off).
          const ribSeated = spineSeat && skeletonData ? seatSerratusOnRibs(girdled, skeletonData) : girdled;
          // Latissimus lumbar sheet: spread the L5 drop over the zone above the crest.
          const sacralBase = spineSeat?.chain ? spineSeat.stations.find((s) => s.name === "sacral base")?.y ?? NaN : NaN;
          const sheeted = smoothLumbarSheet(headFollowed, ribSeated, sacralBase, mhSkinData ?? undefined);
          // Psoas major and quadratus lumborum: official meshes carried onto the seated T12–L5, pelvis and femur.
          const iliopsoas = spineSeat && skeletonData ? seatIliopsoasOnSpine(muscleData, sheeted, await skeletonPromise, skeletonData) : sheeted;
          // Latissimus lumbar part back behind the seated posterior iliac crest (was in front of it, over the psoas).
          const latCrest = spineSeat && skeletonData ? seatLatissimusBehindCrest(iliopsoas, skeletonData, mhSkinData ?? undefined) : iliopsoas;
          // Gluteus maximus' upper border up to the seated posterior iliac crest (Gray 1918 origin): no psoas through the gap from behind.
          const latSeated = spineSeat && skeletonData ? seatGluteusOnCrest(latCrest, skeletonData) : latCrest;
          // Sternocleidomastoid heads on the manubrium/clavicle, its end on the mastoid, inside the skin.
          // Intercostals follow the chest wall; pectoralis minor/major in front of ribs, cartilages and sternum.
          const chestSeated = chestWall && skeletonData && mhSkinData
            ? seatPectoralsOnChestWall(applyWallFieldsToMuscles(latSeated, chestWall.fields), skeletonData, chestWall.costal, mhSkinData)
            : latSeated;
          const scmSeated = seatSternocleidomastoid(chestSeated, skeletonData, mhSkinData);
          // Biceps / coracobrachialis origins on the coracoid apex and supraglenoid tubercle, inside the skin;
          // pectoralis major tendon back on the crest of the greater tubercle (Gray 1918).
          // Deltoid straight from the pack onto the seated humerus / scapula / clavicle, official volume kept under the skin.
          const deltoidSeated = skeletonData && mhSkinData ? seatDeltoid(scmSeated, wrapped, await skeletonPromise, skeletonData, mhSkinData) : scmSeated;
          const armFlexed = handSeat && skeletonData && mhSkinData ? reattachPecInsertion(seatArmFlexors(deltoidSeated, wrapped, skeletonData, handSeat, mhSkinData), wrapped, handSeat) : deltoidSeated;
          // Deltoid / trapezius / infraspinatus outer faces evened out under the skin (no angular steps from behind).
          // Trapezius / infraspinatus straight from the pack onto the seated axis and girdle (Gray 1918).
          const sheetSeated = skeletonData && mhSkinData ? seatTrapAndInfra(armFlexed, muscleData, await skeletonPromise, skeletonData, mhSkinData) : armFlexed;
          // Crease at the trapezius / deltoid seam and wrinkles on the front of the deltoid cap, volume kept.
          const shoulderContoured = mhSkinData ? smoothShoulderContour(sheetSeated, mhSkinData) : sheetSeated;
          const seated = mhSkinData ? fairShoulderSeam(shoulderContoured, mhSkinData, undefined, muscleData.positions) : shoulderContoured;
          if (earlySeatedCartilage) seatedCartilageEarly = earlySeatedCartilage;
          followedMuscles = seated;
          realMuscles = attachBodyPartsMuscles(skinJoints, seated, realMuscleHi);
          biasLegTendons(realMuscles.meshes);
          hasRealMuscles = true;
          if (mhSkinData) try {
            const derived = buildDerivedSat({
              skin: mhSkinData,
              muscles: seated,
              bones: skeletonData,
              officialFat: fatDataForSeat,
            });
            const derivedHandle = attachDerivedSat(scene, skinJoints, derived, realOrganHi);
            // Ghost skin fades to a faint rim where no subcutis is drawn under it.
            if (bodySkin) setBareSkin(bodySkin.mesh.geometry, bareSkinWeights(derived.regions, mhSkinData.indices));
            assignFatMaterial(derivedHandle.meshes, fatMat);
            const legBacking = attachLegSkinBacking(scene, skinJoints, buildLegSkinBacking(mhSkinData, derived.cover.map((c) => (c >= 0.5 ? 1 : 0))));
            const derivedDispose = derivedHandle.dispose;
            derivedHandle.dispose = () => {
              derivedDispose();
              legBacking.dispose();
            };
            if (realFat) {
              const prev = realFat.dispose;
              realFat.meshes.push(...derivedHandle.meshes);
              realFat.dispose = () => {
                prev();
                derivedHandle.dispose();
              };
            } else {
              realFat = {
                group: derivedHandle.mesh as unknown as RealOrganHandle["group"],
                meshes: derivedHandle.meshes,
                dispose: derivedHandle.dispose,
              };
            }
            hasRealFat = true;
          } catch (err) {
            console.warn("derived SAT layer failed", err);
          }
        }
      } catch (err) {
        console.warn("BodyParts3D muscles failed, keeping schematic muscle lines", err);
      }
      try {
        const organsData = await loadHraOrgans();
        if (!skinCancelled) {
          const legOrgans = followLegPipelineOrgans(organsData, legPipeline);
          // Kidneys onto the seated psoas / quadratus lumborum bed, poles at T12–L3.
          const seatedOrgans = spineSeat && skeletonData && followedMuscles ? seatRetroperitoneum(seatKidneys(legOrgans, followedMuscles, skeletonData), followedMuscles, skeletonData) : legOrgans;
          seatedOrgansRef = seatedOrgans;
          realOrgans = attachHraOrgans(skinJoints, seatedOrgans, realOrganHi, skeletonData
            ? { eyeSeat: { bones: skeletonData, skin: mhSkinData ?? undefined, muscles: followedMuscles ?? undefined } }
            : {});
          hasRealOrgans = true;
        }
      } catch (err) {
        console.warn("HuBMAP HRA organs failed, keeping schematic organs", err);
      }
      try {
        const visceraData = await loadBp3dViscera();
        if (!skinCancelled) {
          const headViscera = headFollow ? followCervicalEsophagus(visceraData, headFollow) : visceraData;
          const spineViscera = spineSeat ? applySpineSeatToOrgans(headViscera, spineSeat, (id) => id === "esophagus") : headViscera;
          // Cervical oesophagus in front of C6–C7 (PVST), behind the cricoid.
          const seatedViscera = spineSeat && skeletonData && followedMuscles && seatedCartilageEarly
            ? seatCervicalEsophagus(spineViscera, skeletonData, followedMuscles, larynxBackSampler(seatedCartilageEarly)).data
            : spineViscera;
          seatedVisceraRef = seatedViscera;
          const extra = attachHraOrgans(skinJoints, seatedViscera, realOrganHi, {
            groupName: "bp3d-viscera",
          });
          if (realOrgans) {
            realOrgans.meshes.push(...extra.meshes);
            const prev = realOrgans.dispose;
            realOrgans.dispose = () => {
              extra.dispose();
              prev();
            };
          } else {
            realOrgans = extra;
            hasRealOrgans = true;
          }
        }
      } catch (err) {
        console.warn("BodyParts3D viscera failed", err);
      }
      try {
        const lineaData = await loadBp3dLineaAlba();
        if (!skinCancelled) {
          const seatedLinea = followedMuscles ? seatLineaAlbaOnRectus(lineaData, followedMuscles) : lineaData;
          seatedLineaRef = seatedLinea;
          realLineaAlba = attachBp3dLineaAlba(skinJoints, seatedLinea, realMuscleHi);
        }
      } catch (err) {
        console.warn("BodyParts3D linea alba failed", err);
      }
      try {
        const handRaw = await loadBp3dHandIntrinsics();
        const officialHand = await loadOfficialHandBones().catch(() => null);
        const handData = officialHand ? withOfficialHandIntrinsics(handRaw, officialHand) : handRaw;
        if (!skinCancelled) {
          const seatedHands = handSeat
            ? (fingerSeat ? applyFingerSeatToOrgans(applyArmChainSeatToOrgans(handData, handSeat), fingerSeat, handSeat) : applyArmChainSeatToOrgans(handData, handSeat))
            : handData;
          seatedHandsRef = seatedHands;
          realHandIntrinsics = attachBp3dHandIntrinsics(skinJoints, seatedHands, realMuscleHi);
        }
      } catch (err) {
        console.warn("BodyParts3D hand intrinsics failed", err);
      }
      try {
        const cartilageData = await loadBp3dCartilage();
        if (!skinCancelled) {
          const seatedCartilage = skeletonData
            ? capLarynx(followLaryngealCartilage(
                cartilageData,
                skeletonData,
                headFollow,
                mhSkinData ?? undefined,
                followedMuscles ?? undefined,
              ))
            : cartilageData;
          seatedCartilageRest = seatedCartilage;
          // Costal cartilages 1–7 continue their seated rib ends to the seated sternum.
          let costal: OrgansData | null = null;
          try {
            const costalData = await loadCostalCartilage();
            costal = chestWall ? chestWall.costal : skeletonData ? seatCostalCartilage(costalData, await skeletonPromise, skeletonData) : costalData;
          } catch (err) {
            console.warn("BodyParts3D costal cartilage failed", err);
          }
          realCartilage = attachBp3dCartilage(skinJoints, costal ? concatOrgans(seatedCartilage, costal) : seatedCartilage, realMuscleHi);
          // Costal cartilages take a depth bias past the muscle sheets' own polygonOffset.
          const costalMeshes = realCartilage.meshes.filter((m) => isCostalCartilageId(m.name));
          if (costalMeshes.length) {
            const biased = (costalMeshes[0]!.material as THREE.Material).clone();
            biased.polygonOffset = true;
            biased.polygonOffsetFactor = COSTAL_POLYGON_OFFSET.factor;
            biased.polygonOffsetUnits = COSTAL_POLYGON_OFFSET.units;
            for (const m of costalMeshes) { m.material = biased; m.userData.baseMaterial = biased; }
          }
        }
      } catch (err) {
        console.warn("BodyParts3D laryngeal cartilage failed", err);
      }
      try {
        const airway = await loadNeckAirway();
        if (!skinCancelled) {
          if (mhSkinData && spineSeat && seatedCartilageRest) {
            const t = seatTracheaOnSpine(airway, seatedCartilageRest, mhSkinData, spineSeat);
            seatedAirwayRef = t.data;
            neckAirway = attachNeckAirway(skinJoints.neck, t.data);
          } else {
            const cricoid = realCartilage?.meshes.find((m) => m.name === "cricoid_cartilage") ?? null;
            seatedAirwayRef = airway;
            neckAirway = attachNeckAirway(skinJoints.neck, airway, { cricoid });
          }
        }
      } catch (err) {
        console.warn("BodyParts3D neck airway failed", err);
      }
      // Map-last: every seat and the breast wrap ran in the unmapped frame.
      // Apply the shared vertical field once to every displayed mesh, then
      // refresh GPU buffers (attach copies world positions at attach time).
      // Off by default (DISPLAY_MAP_LAST): skip so the display stays the
      // clean abe8ffb look. Tests still call applyDisplayVerticalRemap.
      if (DISPLAY_MAP_LAST && !skinCancelled && mhSkinData) {
        const meshes: RemapMesh[] = [];
        const add = (d: { positions: Float32Array; catalog?: readonly { v0: number; verts: number; english?: string; id?: string; i0?: number; indices?: number }[]; ymin?: number; ymax?: number; indices?: ArrayLike<number> } | null, kind: "muscles" | "generic" = "generic", extra: { cinch?: boolean; keepInside?: boolean } = {}) => {
          if (d) meshes.push({ positions: d.positions, catalog: d.catalog, ymin: d.ymin, ymax: d.ymax, kind, indices: d.indices, cinch: extra.cinch, keepInside: extra.keepInside });
        };
        add(followedMuscles, "muscles", { keepInside: true });
        add(fatDisplay, "generic", { cinch: true });
        add(seatedOrgansRef);
        add(seatedVisceraRef);
        add(seatedLineaRef);
        add(seatedHandsRef);
        add(seatedCartilageRest);
        add(chestWall?.costal ?? null);
        add(seatedAirwayRef);
        applyDisplayVerticalRemap({
          skin: mhSkinData,
          skeleton: skeletonData ? { positions: skeletonData.positions, catalog: skeletonData.catalog, ymin: skeletonData.ymin, ymax: skeletonData.ymax, kind: "skeleton" } : undefined,
          meshes,
        });
        bodySkin?.syncFromData?.(mhSkinData);
        // The textured skin overlay (and head coat) are a second draw
        // copied at load. Without a post-map sync they stay in the
        // unmapped frame and z-fight the remapped skin: hard-edged
        // bands and jagged belly/thigh patches (proportions4b).
        bodyTexture?.sync();
        headCoat?.sync?.();
        if (realBones && skeletonData) {
          realBones.dispose();
          realBones = attachBodyPartsSkeleton(skinJoints, skeletonData, realBoneMat, realBoneHi);
        }
        if (realMuscles && followedMuscles) {
          realMuscles.dispose();
          realMuscles = attachBodyPartsMuscles(skinJoints, followedMuscles, realMuscleHi);
          biasLegTendons(realMuscles.meshes);
        }
        if (realFat && fatDisplay) {
          realFat.dispose();
          realFat = attachHraFat(skinJoints, fatDisplay, realOrganHi);
          assignFatMaterial(realFat.meshes, fatMat);
          hasRealFat = true;
        }
        if (followedMuscles && skeletonData && bodySkin) {
          try {
            const derived = buildDerivedSat({
              skin: mhSkinData,
              muscles: followedMuscles,
              bones: skeletonData,
              officialFat: fatDisplay ?? fatDataForSeat,
              // Skin is already mapped; classify SAT / bare-skin cuts in
              // the unmapped frame so the under-breast and umbilicus caps
              // stay on the same vertices as on abe8ffb, then the sheet
              // sits on the mapped surface.
              regionY: invMapY,
            });
            const derivedHandle = attachDerivedSat(scene, skinJoints, derived, realOrganHi);
            setBareSkin(bodySkin.mesh.geometry, bareSkinWeights(derived.regions, mhSkinData.indices));
            assignFatMaterial(derivedHandle.meshes, fatMat);
            const legBacking = attachLegSkinBacking(scene, skinJoints, buildLegSkinBacking(mhSkinData, derived.cover.map((c) => (c >= 0.5 ? 1 : 0))));
            const derivedDispose = derivedHandle.dispose;
            derivedHandle.dispose = () => { derivedDispose(); legBacking.dispose(); };
            if (realFat) {
              const prev = realFat.dispose;
              realFat.meshes.push(...derivedHandle.meshes);
              realFat.dispose = () => { prev(); derivedHandle.dispose(); };
            } else {
              realFat = {
                group: derivedHandle.meshes[0] as unknown as RealOrganHandle["group"],
                meshes: derivedHandle.meshes,
                dispose: derivedHandle.dispose,
              };
              hasRealFat = true;
            }
          } catch (err) {
            console.warn("derived SAT layer failed", err);
          }
        }
        if (realOrgans && seatedOrgansRef) {
          realOrgans.dispose();
          realOrgans = attachHraOrgans(skinJoints, seatedOrgansRef, realOrganHi, skeletonData
            ? { eyeSeat: { bones: skeletonData, skin: mhSkinData, muscles: followedMuscles ?? undefined } }
            : {});
          if (seatedVisceraRef) {
            const extra = attachHraOrgans(skinJoints, seatedVisceraRef, realOrganHi, { groupName: "bp3d-viscera" });
            realOrgans.meshes.push(...extra.meshes);
            const prev = realOrgans.dispose;
            realOrgans.dispose = () => { extra.dispose(); prev(); };
          }
        }
        if (realLineaAlba && seatedLineaRef) {
          realLineaAlba.dispose();
          realLineaAlba = attachBp3dLineaAlba(skinJoints, seatedLineaRef, realMuscleHi);
        }
        if (realHandIntrinsics && seatedHandsRef) {
          realHandIntrinsics.dispose();
          realHandIntrinsics = attachBp3dHandIntrinsics(skinJoints, seatedHandsRef, realMuscleHi);
        }
        if (realCartilage) {
          realCartilage.dispose();
          const cart = seatedCartilageRest;
          const costal = chestWall?.costal ?? null;
          if (cart) {
            realCartilage = attachBp3dCartilage(skinJoints, costal ? concatOrgans(cart, costal) : cart, realMuscleHi);
            const costalMeshes = realCartilage.meshes.filter((m) => isCostalCartilageId(m.name));
            if (costalMeshes.length) {
              const biased = (costalMeshes[0]!.material as THREE.Material).clone();
              biased.polygonOffset = true;
              biased.polygonOffsetFactor = COSTAL_POLYGON_OFFSET.factor;
              biased.polygonOffsetUnits = COSTAL_POLYGON_OFFSET.units;
              for (const m of costalMeshes) { m.material = biased; m.userData.baseMaterial = biased; }
            }
          }
        }
        if (neckAirway && seatedAirwayRef) {
          neckAirway.dispose();
          neckAirway = attachNeckAirway(skinJoints.neck, seatedAirwayRef);
        }
      }
      if (skinCancelled) {
        bodySkin?.dispose();
        realBones?.dispose();
        realOrgans?.dispose();
        realFat?.dispose();
        realMuscles?.dispose();
        realLineaAlba?.dispose();
        realHandIntrinsics?.dispose();
        realCartilage?.dispose();
        headCoat?.dispose();
        bodyTexture?.dispose();
        headProxies?.dispose();
        neckAirway?.dispose();
        return;
      }
      loop();
    };
    void bootSkin();

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let downX = 0;
    let downY = 0;
    const onPointerDown = (event: PointerEvent) => {
      downX = event.clientX;
      downY = event.clientY;
    };
    const onPointerUp = (event: PointerEvent) => {
      if (Math.hypot(event.clientX - downX, event.clientY - downY) > 5) return;
      const state = useModel.getState();
      const wantBones = Boolean(realBones && state.layers.bones);
      const wantOrgans = Boolean(realOrgans && state.layers.organs);
      const wantFat = Boolean(realFat && state.layers.fat);
      const wantMuscles = Boolean(realMuscles && state.layers.muscles);
      if (!wantBones && !wantOrgans && !wantFat && !wantMuscles) return;
      const rect = canvas.getBoundingClientRect();
      pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const targets: THREE.Object3D[] = [];
      if (wantBones && realBones) targets.push(...realBones.meshes);
      if (wantOrgans && realOrgans) targets.push(...realOrgans.meshes);
      if (wantFat && realFat) targets.push(...realFat.meshes);
      if (wantMuscles && realMuscles) targets.push(...realMuscles.meshes);
      if (wantMuscles && realLineaAlba) targets.push(...realLineaAlba.meshes);
      const hits = raycaster.intersectObjects(targets, false);
      if (hits.length) {
        const obj = hits[0].object;
        if (obj.userData.bone && realBones) {
          const bone = obj.userData.bone;
          setHighlightedBone(realBones.meshes, bone.fj);
          if (realOrgans) setHighlightedOrgan(realOrgans.meshes, null);
          if (realFat) setHighlightedOrgan(realFat.meshes, null);
          if (realMuscles) setHighlightedMuscle(realMuscles.meshes, null);
          state.setSelectedOrgan(null);
          state.setSelectedMuscle(null);
          state.setSelectedBone({
            uk: bone.uk,
            latin: bone.latin,
            english: bone.english,
            fma: bone.fma,
            fj: bone.fj,
            joint: bone.joint,
          });
        } else if (obj.userData.organ && (realOrgans || realFat)) {
          const organ = obj.userData.organ;
          if (realOrgans) setHighlightedOrgan(realOrgans.meshes, organ.id);
          if (realFat) setHighlightedOrgan(realFat.meshes, organ.id);
          if (realBones) setHighlightedBone(realBones.meshes, null);
          if (realMuscles) setHighlightedMuscle(realMuscles.meshes, null);
          state.setSelectedBone(null);
          state.setSelectedMuscle(null);
          state.setSelectedOrgan({
            uk: organ.uk,
            latin: organ.latin,
            english: organ.english,
            ontology: organ.ontology,
            id: organ.id,
            joint: organ.joint,
          });
        } else if (obj.userData.muscle && realMuscles) {
          const muscle = obj.userData.muscle;
          setHighlightedMuscle(realMuscles.meshes, muscle.id);
          if (realBones) setHighlightedBone(realBones.meshes, null);
          if (realOrgans) setHighlightedOrgan(realOrgans.meshes, null);
          if (realFat) setHighlightedOrgan(realFat.meshes, null);
          state.setSelectedBone(null);
          state.setSelectedOrgan(null);
          state.setSelectedMuscle({
            uk: muscle.uk,
            latin: muscle.latin,
            english: muscle.english,
            id: muscle.id,
            catalogId: muscle.catalogId,
            joint: muscle.joint,
          });
        }
      } else {
        if (realBones) setHighlightedBone(realBones.meshes, null);
        if (realOrgans) setHighlightedOrgan(realOrgans.meshes, null);
        if (realFat) setHighlightedOrgan(realFat.meshes, null);
        if (realMuscles) setHighlightedMuscle(realMuscles.meshes, null);
        state.setSelectedBone(null);
        state.setSelectedOrgan(null);
        state.setSelectedMuscle(null);
      }
    };
    canvas.addEventListener("pointerdown", onPointerDown);
    canvas.addEventListener("pointerup", onPointerUp);

    return () => {
      skinCancelled = true;
      cancelAnimationFrame(frame);
      observer.disconnect();
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointerup", onPointerUp);
      bodySkin?.dispose();
      realBones?.dispose();
      realOrgans?.dispose();
      realFat?.dispose();
      realMuscles?.dispose();
      realLineaAlba?.dispose();
      realHandIntrinsics?.dispose();
      realCartilage?.dispose();
      headCoat?.dispose();
      bodyTexture?.dispose();
      headProxies?.dispose();
      neckAirway?.dispose();
      headBackdropMat.dispose();
      realOrganHi.dispose();
      realMuscleHi.dispose();
      controls.dispose();
      skinMat.dispose();
      nacMat.dispose();
      boneMat.dispose();
      realBoneMat.dispose();
      realBoneHi.dispose();
      linkMat.dispose();
      ligamentMat.dispose();
      composer.dispose();
      disposeStudio();
      floorGrid.dispose();
      renderer.dispose();
    };
  }, []);

  return (
    <div className="relative h-full min-h-72 w-full">
      {!live && <FigureMark />}
      <canvas ref={host} className={`absolute inset-0 block h-full w-full ${live ? "opacity-100" : "opacity-0"}`} />
      {live && ((bonesOn && selectedBone) || ((organsOn || fatOn) && selectedOrgan) || (musclesOn && selectedMuscle)) && (
        <div className="pointer-events-none absolute bottom-3 left-3 max-w-[min(100%,20rem)] rounded-md border border-border bg-surface/90 px-3 py-2 shadow-sm">
          <p className="text-sm">{selectedMuscle ? selectedMuscle.uk : selectedOrgan ? selectedOrgan.uk : selectedBone?.uk}</p>
          <p className="font-mono text-xs text-muted">
            {selectedMuscle ? selectedMuscle.latin : selectedOrgan ? selectedOrgan.latin : selectedBone?.latin}
            {selectedOrgan?.ontology
              ? ` · ${selectedOrgan.ontology}`
              : selectedBone?.fma
                ? ` · ${selectedBone.fma}`
                : ""}
          </p>
        </div>
      )}
    </div>
  );
}
