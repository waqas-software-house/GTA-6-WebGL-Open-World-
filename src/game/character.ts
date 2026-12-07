import * as THREE from 'three';
import { ProceduralTextureSet } from './textures';
import { FacialExpression, VehicleKind, WeaponId } from './types';

export interface CharacterRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  hips: THREE.Group;
  torso: THREE.Group;
  head: THREE.Group;
  faceDetailGroup: THREE.Group;
  leftEyelid: THREE.Mesh;
  rightEyelid: THREE.Mesh;
  leftBrow: THREE.Mesh;
  rightBrow: THREE.Mesh;
  mouth: THREE.Mesh;
  leftShoulder: THREE.Group;
  leftElbow: THREE.Group;
  rightShoulder: THREE.Group;
  rightElbow: THREE.Group;
  leftHip: THREE.Group;
  leftKnee: THREE.Group;
  rightHip: THREE.Group;
  rightKnee: THREE.Group;
  leftFist: THREE.Object3D;
  rightFist: THREE.Object3D;
  weaponMount: THREE.Group;
  contactShadow: THREE.Mesh;
  shirtMat?: THREE.MeshStandardMaterial;
  pantsMat?: THREE.MeshStandardMaterial;
  shadesGroup?: THREE.Group;
}

export interface CharacterAnimState {
  walkPhase: number;
  lastStepSide: number;
  airBlend: number;
  sprintBlend: number;
  landSquash: number;
  crouching: boolean;
  crouchBlend: number;
  punchTimer: number;
  punchDuration: number;
  punchComboIndex: number;
  kickTimer: number;
  kickDuration: number;
  dodgeTimer: number;
  dodgeDuration: number;
  blockBlend: number;
  strikeHitTriggered: boolean;
  equippedWeapon: WeaponId;
  aiming: boolean;
  combatStanceTimer: number;
  aimBlend: number;
  aimPitch: number;
  aimYawOffset: number;
  recoilTimer: number;
  recoilKick: number;
  reloadTimer: number;
  reloadDuration: number;
  swingTimer: number;
  swingDuration: number;
  meleeSwingTimer: number;
  meleeSwingDuration: number;
  blinkTimer: number;
  blinkDuration: number;
  expression: FacialExpression;
}

let sharedGeos: {
  torsoMesh: THREE.LatheGeometry;
  jacketShell: THREE.LatheGeometry;
  upperArm: THREE.LatheGeometry;
  forearm: THREE.LatheGeometry;
  thigh: THREE.LatheGeometry;
  shin: THREE.LatheGeometry;
  headSphere: THREE.SphereGeometry;
  jawContour: THREE.SphereGeometry;
  earGeo: THREE.SphereGeometry;
  deltoidSphere: THREE.SphereGeometry;
  handPalm: THREE.BoxGeometry;
  handFingers: THREE.BoxGeometry;
  handThumb: THREE.CapsuleGeometry;
  sneakerCapsule: THREE.CapsuleGeometry;
  soleCapsule: THREE.CapsuleGeometry;
  toeCap: THREE.SphereGeometry;
  contactShadowGeo: THREE.PlaneGeometry;
} | null = null;

function getSharedCharacterGeos() {
  if (sharedGeos) return sharedGeos;

  // Sculpted anatomical inner torso
  const torsoPts = [
    new THREE.Vector2(0.01, 0),
    new THREE.Vector2(0.155, 0.04),
    new THREE.Vector2(0.145, 0.18),
    new THREE.Vector2(0.175, 0.34),
    new THREE.Vector2(0.195, 0.45),
    new THREE.Vector2(0.12, 0.5),
    new THREE.Vector2(0.01, 0.51),
  ];
  const torsoMesh = new THREE.LatheGeometry(torsoPts, 16);
  torsoMesh.scale(1.15, 1, 0.72);

  // Contoured open-front jacket/shirt shell (leaves V-neck chest open)
  const jacketPts = [
    new THREE.Vector2(0.165, 0.01),
    new THREE.Vector2(0.162, 0.16),
    new THREE.Vector2(0.192, 0.35),
    new THREE.Vector2(0.212, 0.46),
    new THREE.Vector2(0.145, 0.5),
  ];
  const jacketShell = new THREE.LatheGeometry(jacketPts, 16, Math.PI * 0.22, Math.PI * 1.56);
  jacketShell.scale(1.16, 1, 0.76);

  const armPts = [
    new THREE.Vector2(0.044, 0),
    new THREE.Vector2(0.049, -0.09),
    new THREE.Vector2(0.056, -0.18),
    new THREE.Vector2(0.045, -0.27),
  ];
  const upperArm = new THREE.LatheGeometry(armPts, 12);

  const forePts = [
    new THREE.Vector2(0.044, 0),
    new THREE.Vector2(0.047, -0.08),
    new THREE.Vector2(0.036, -0.24),
  ];
  const forearm = new THREE.LatheGeometry(forePts, 12);

  const thighPts = [
    new THREE.Vector2(0.084, 0),
    new THREE.Vector2(0.088, -0.14),
    new THREE.Vector2(0.072, -0.32),
    new THREE.Vector2(0.062, -0.42),
  ];
  const thigh = new THREE.LatheGeometry(thighPts, 12);

  const shinPts = [
    new THREE.Vector2(0.06, 0),
    new THREE.Vector2(0.066, -0.12),
    new THREE.Vector2(0.048, -0.32),
    new THREE.Vector2(0.044, -0.39),
  ];
  const shin = new THREE.LatheGeometry(shinPts, 12);

  const headSphere = new THREE.SphereGeometry(0.114, 18, 16);
  headSphere.scale(0.91, 1.08, 0.99);

  const jawContour = new THREE.SphereGeometry(0.084, 14, 12);
  jawContour.scale(0.84, 1.06, 0.96);

  const earGeo = new THREE.SphereGeometry(0.022, 8, 8);
  earGeo.scale(0.45, 1.32, 0.78);

  const deltoidSphere = new THREE.SphereGeometry(0.066, 12, 10);
  deltoidSphere.scale(0.95, 1.05, 0.95);

  const handPalm = new THREE.BoxGeometry(0.036, 0.068, 0.064);
  const handFingers = new THREE.BoxGeometry(0.032, 0.046, 0.058);
  const handThumb = new THREE.CapsuleGeometry(0.011, 0.028, 4, 6);

  const sneakerCapsule = new THREE.CapsuleGeometry(0.046, 0.115, 6, 8);
  sneakerCapsule.rotateX(Math.PI / 2);

  const soleCapsule = new THREE.CapsuleGeometry(0.049, 0.12, 6, 8);
  soleCapsule.rotateX(Math.PI / 2);
  soleCapsule.scale(1.05, 0.42, 1.03);

  const toeCap = new THREE.SphereGeometry(0.047, 8, 6);
  toeCap.scale(0.96, 0.72, 1.15);

  const contactShadowGeo = new THREE.PlaneGeometry(1.18, 1.18);

  sharedGeos = {
    torsoMesh,
    jacketShell,
    upperArm,
    forearm,
    thigh,
    shin,
    headSphere,
    jawContour,
    earGeo,
    deltoidSphere,
    handPalm,
    handFingers,
    handThumb,
    sneakerCapsule,
    soleCapsule,
    toeCap,
    contactShadowGeo,
  };
  return sharedGeos;
}

const skinMatCache = new Map<string, THREE.MeshStandardMaterial>();
const shirtMatCache = new Map<number, THREE.MeshStandardMaterial>();
const pantsMatCache = new Map<number, THREE.MeshStandardMaterial>();
const hairMatCache = new Map<number, THREE.MeshStandardMaterial>();
const shoeMatCache = new Map<number, THREE.MeshStandardMaterial>();
let sharedStaticCharMats: {
  undershirtMat: THREE.MeshStandardMaterial;
  soleMat: THREE.MeshStandardMaterial;
  beltMat: THREE.MeshStandardMaterial;
  goldMat: THREE.MeshStandardMaterial;
  eyeWhiteMat: THREE.MeshStandardMaterial;
  irisMat: THREE.MeshStandardMaterial;
  corneaMat: THREE.MeshStandardMaterial;
  mouthMat: THREE.MeshStandardMaterial;
  shadeMat: THREE.MeshStandardMaterial;
  holsterMat: THREE.MeshStandardMaterial;
} | null = null;

function getCharacterMaterials(
  textures: ProceduralTextureSet,
  skinHex: number,
  shirtHex: number,
  pantsHex: number,
  hairHex: number,
  shoeHex: number,
  isSoftwareGl: boolean,
) {
  if (!sharedStaticCharMats) {
    sharedStaticCharMats = {
      undershirtMat: new THREE.MeshStandardMaterial({
        color: 0xf1f5f9,
        normalMap: textures.fabricNormal,
        normalScale: new THREE.Vector2(0.35, 0.35),
        roughness: 0.84,
      }),
      soleMat: new THREE.MeshStandardMaterial({ color: 0x09090b, roughness: 0.84 }),
      beltMat: new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.42, metalness: 0.14 }),
      goldMat: new THREE.MeshStandardMaterial({ color: 0xfbbf24, roughness: 0.18, metalness: 0.92 }),
      eyeWhiteMat: new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.14 }),
      irisMat: new THREE.MeshStandardMaterial({ color: 0x261d17, roughness: 0.08 }),
      corneaMat: isSoftwareGl
        ? new THREE.MeshStandardMaterial({
            color: 0xffffff,
            transparent: true,
            opacity: 0.22,
            roughness: 0.04,
            metalness: 0.2,
          })
        : new THREE.MeshPhysicalMaterial({
            color: 0xffffff,
            transparent: true,
            opacity: 0.26,
            roughness: 0.02,
            metalness: 0.08,
            clearcoat: 1.0,
            clearcoatRoughness: 0.02,
          }),
      mouthMat: new THREE.MeshStandardMaterial({ color: 0x82423d, roughness: 0.44 }),
      shadeMat: new THREE.MeshStandardMaterial({
        color: 0x09090b,
        roughness: 0.06,
        metalness: 0.78,
        envMapIntensity: 1.4,
      }),
      holsterMat: new THREE.MeshStandardMaterial({ color: 0x111317, roughness: 0.52, metalness: 0.16 }),
    };
  }

  const skinKey = `${skinHex}_${isSoftwareGl ? 'sw' : 'hw'}`;
  let skinMat = skinMatCache.get(skinKey);
  if (!skinMat) {
    skinMat = isSoftwareGl
      ? new THREE.MeshStandardMaterial({
          color: skinHex,
          map: textures.skinMap,
          normalMap: textures.skinNormal,
          normalScale: new THREE.Vector2(0.35, 0.35),
          roughness: 0.54,
          metalness: 0.02,
        })
      : new THREE.MeshPhysicalMaterial({
          color: skinHex,
          map: textures.skinMap,
          normalMap: textures.skinNormal,
          normalScale: new THREE.Vector2(0.38, 0.38),
          roughness: 0.52,
          metalness: 0.01,
          sheen: 0.24,
          sheenRoughness: 0.65,
          sheenColor: new THREE.Color(0xffb89a),
        });
    skinMatCache.set(skinKey, skinMat);
  }

  let shirtMat = shirtMatCache.get(shirtHex);
  if (!shirtMat) {
    shirtMat = new THREE.MeshStandardMaterial({
      color: shirtHex,
      normalMap: textures.fabricNormal,
      normalScale: new THREE.Vector2(0.5, 0.5),
      roughness: 0.76,
      metalness: 0.05,
      side: THREE.DoubleSide,
    });
    shirtMatCache.set(shirtHex, shirtMat);
  }

  let pantsMat = pantsMatCache.get(pantsHex);
  if (!pantsMat) {
    pantsMat = new THREE.MeshStandardMaterial({
      color: pantsHex,
      normalMap: textures.fabricNormal,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughness: 0.82,
      metalness: 0.04,
    });
    pantsMatCache.set(pantsHex, pantsMat);
  }

  let hairMat = hairMatCache.get(hairHex);
  if (!hairMat) {
    hairMat = new THREE.MeshStandardMaterial({ color: hairHex, roughness: 0.58, metalness: 0.12 });
    hairMatCache.set(hairHex, hairMat);
  }

  let shoeMat = shoeMatCache.get(shoeHex);
  if (!shoeMat) {
    shoeMat = new THREE.MeshStandardMaterial({ color: shoeHex, roughness: 0.34, metalness: 0.16 });
    shoeMatCache.set(shoeHex, shoeMat);
  }

  return {
    ...sharedStaticCharMats,
    skinMat,
    shirtMat,
    pantsMat,
    hairMat,
    shoeMat,
  };
}

export function createCharacterRig(
  textures: ProceduralTextureSet,
  isSoftwareGl: boolean,
  options?: {
    shirtColor?: number;
    pantsColor?: number;
    skinColor?: number;
    hairColor?: number;
    hasSunglasses?: boolean;
    isPolice?: boolean;
    isMilitary?: boolean;
    isMedic?: boolean;
  },
): CharacterRig {
  const geos = getSharedCharacterGeos();
  const shirtHex = options?.isPolice
    ? 0x1e3a8a
    : options?.isMilitary
      ? 0x3f4d36
      : options?.isMedic
        ? 0xf8fafc
        : (options?.shirtColor ?? 0xf43f5e);
  const pantsHex = options?.isPolice
    ? 0x0f172a
    : options?.isMilitary
      ? 0x2d3726
      : options?.isMedic
        ? 0xdc2626
        : (options?.pantsColor ?? 0x1e293b);
  const skinHex = options?.skinColor ?? 0xd89f78;
  const hairHex = options?.hairColor ?? 0x1f1916;
  const shoeHex = options?.isPolice || options?.isMilitary ? 0x09090b : 0xf1f5f9;
  const hasSunglasses = options?.hasSunglasses ?? false;

  const mats = getCharacterMaterials(
    textures,
    skinHex,
    shirtHex,
    pantsHex,
    hairHex,
    shoeHex,
    isSoftwareGl,
  );
  const {
    skinMat,
    shirtMat,
    undershirtMat,
    pantsMat,
    shoeMat,
    soleMat,
    beltMat,
    hairMat,
    goldMat,
    eyeWhiteMat,
    irisMat,
    corneaMat,
    mouthMat,
    shadeMat,
    holsterMat,
  } = mats;

  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const shadowMat = new THREE.MeshBasicMaterial({
    map: textures.contactShadowMap,
    transparent: true,
    opacity: 0.56,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });
  const contactShadow = new THREE.Mesh(geos.contactShadowGeo, shadowMat);
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.y = 0.02;
  root.add(contactShadow);

  // Hips / Pelvis
  const hips = new THREE.Group();
  hips.position.y = 0.92;
  bodyGroup.add(hips);

  const pelvisMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.165, 0.155, 0.18, 12), pantsMat);
  pelvisMesh.scale.set(1.12, 1, 0.75);
  pelvisMesh.castShadow = !isSoftwareGl;
  hips.add(pelvisMesh);

  const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.172, 0.172, 0.045, 14), beltMat);
  belt.scale.set(1.12, 1, 0.76);
  belt.position.y = 0.075;
  hips.add(belt);
  const buckle = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.022, 8), goldMat);
  buckle.rotation.x = Math.PI / 2;
  buckle.position.set(0, 0.075, 0.13);
  hips.add(buckle);

  if (options?.isPolice || options?.isMilitary || !options) {
    const holster = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.12, 0.075), holsterMat);
    holster.position.set(-0.205, 0.02, 0.02);
    hips.add(holster);
  }

  // Torso (Sculpted V-Taper Chest + Contoured Jacket + Collar & Lapels)
  const torso = new THREE.Group();
  torso.position.y = 0.08;
  hips.add(torso);

  const innerTorso = new THREE.Mesh(geos.torsoMesh, undershirtMat);
  const jacket = new THREE.Mesh(geos.jacketShell, shirtMat);
  jacket.castShadow = !isSoftwareGl;
  torso.add(innerTorso, jacket);

  // Sculpted standing neck-collar & open lapels
  const backCollar = new THREE.Mesh(
    new THREE.TorusGeometry(0.095, 0.018, 8, 14, Math.PI * 1.25),
    shirtMat,
  );
  backCollar.rotation.set(Math.PI / 2, 0, Math.PI * 0.88);
  backCollar.position.set(0, 0.495, -0.01);
  torso.add(backCollar);

  const lapelGeo = new THREE.BoxGeometry(0.046, 0.2, 0.022);
  const leftLapel = new THREE.Mesh(lapelGeo, shirtMat);
  leftLapel.position.set(0.075, 0.4, 0.122);
  leftLapel.rotation.set(-0.18, 0.18, -0.22);
  const rightLapel = new THREE.Mesh(lapelGeo, shirtMat);
  rightLapel.position.set(-0.075, 0.4, 0.122);
  rightLapel.rotation.set(-0.18, -0.18, 0.22);
  torso.add(leftLapel, rightLapel);

  if (options?.isPolice) {
    const badge = new THREE.Mesh(new THREE.OctahedronGeometry(0.032, 0), goldMat);
    badge.position.set(0.11, 0.36, 0.135);
    torso.add(badge);
  } else if (options?.isMilitary) {
    const vest = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.28, 0.24), holsterMat);
    vest.position.set(0, 0.29, 0);
    torso.add(vest);
  } else {
    const chain = new THREE.Mesh(new THREE.TorusGeometry(0.088, 0.012, 8, 14), goldMat);
    chain.rotation.x = Math.PI * 0.42;
    chain.position.set(0, 0.44, 0.085);
    torso.add(chain);
  }

  // Sculpted Head & Organic Facial Anatomy (cullable faceDetailGroup past ~22m)
  const head = new THREE.Group();
  head.position.y = 0.52;
  torso.add(head);

  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.054, 0.068, 0.115, 12), skinMat);
  neck.position.y = 0.035;
  head.add(neck);

  const cranium = new THREE.Mesh(geos.headSphere, skinMat);
  cranium.position.y = 0.192;
  cranium.castShadow = !isSoftwareGl;
  head.add(cranium);

  // Sculpted jawline/chin & cheek structure + ears
  const jaw = new THREE.Mesh(geos.jawContour, skinMat);
  jaw.position.set(0, 0.145, 0.032);
  head.add(jaw);
  const earL = new THREE.Mesh(geos.earGeo, skinMat);
  earL.position.set(0.104, 0.188, -0.005);
  const earR = new THREE.Mesh(geos.earGeo, skinMat);
  earR.position.set(-0.104, 0.188, -0.005);
  head.add(earL, earR);

  // Layered Sculpted Hair Swoop + Sideburns
  const hairCrown = new THREE.Mesh(
    new THREE.SphereGeometry(0.119, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.56),
    hairMat,
  );
  hairCrown.scale.set(0.94, 1.06, 1.04);
  hairCrown.position.set(0, 0.208, -0.012);
  const hairFront = new THREE.Mesh(new THREE.SphereGeometry(0.088, 12, 8), hairMat);
  hairFront.scale.set(1.06, 0.36, 0.68);
  hairFront.position.set(0, 0.294, 0.048);
  hairFront.rotation.x = -0.22;
  const hairBack = new THREE.Mesh(new THREE.SphereGeometry(0.098, 12, 8), hairMat);
  hairBack.scale.set(0.9, 0.72, 0.55);
  hairBack.position.set(0, 0.175, -0.072);
  head.add(hairCrown, hairFront, hairBack);

  const faceDetailGroup = new THREE.Group();
  head.add(faceDetailGroup);

  const nose = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.015, 0.048, 8), skinMat);
  nose.position.set(0, 0.184, 0.114);
  nose.rotation.x = -0.24;
  const noseTip = new THREE.Mesh(new THREE.SphereGeometry(0.013, 8, 6), skinMat);
  noseTip.position.set(0, 0.162, 0.121);
  faceDetailGroup.add(nose, noseTip);

  const eyeGeo = new THREE.SphereGeometry(0.015, 10, 8);
  const irisGeo = new THREE.SphereGeometry(0.009, 10, 8);
  const corneaGeo = new THREE.SphereGeometry(0.011, 10, 8);
  const lidGeo = new THREE.SphereGeometry(0.017, 10, 8, 0, Math.PI, 0, Math.PI * 0.55);

  const lEye = new THREE.Mesh(eyeGeo, eyeWhiteMat);
  lEye.position.set(0.039, 0.204, 0.104);
  const lIris = new THREE.Mesh(irisGeo, irisMat);
  lIris.position.set(0.039, 0.204, 0.113);
  const lCornea = new THREE.Mesh(corneaGeo, corneaMat);
  lCornea.position.set(0.039, 0.204, 0.1145);

  const rEye = new THREE.Mesh(eyeGeo, eyeWhiteMat);
  rEye.position.set(-0.039, 0.204, 0.104);
  const rIris = new THREE.Mesh(irisGeo, irisMat);
  rIris.position.set(-0.039, 0.204, 0.113);
  const rCornea = new THREE.Mesh(corneaGeo, corneaMat);
  rCornea.position.set(-0.039, 0.204, 0.1145);

  const leftEyelid = new THREE.Mesh(lidGeo, skinMat);
  leftEyelid.position.set(0.039, 0.213, 0.105);
  leftEyelid.scale.y = 0.18;

  const rightEyelid = new THREE.Mesh(lidGeo, skinMat);
  rightEyelid.position.set(-0.039, 0.213, 0.105);
  rightEyelid.scale.y = 0.18;

  faceDetailGroup.add(lEye, lIris, lCornea, rEye, rIris, rCornea, leftEyelid, rightEyelid);

  const browGeo = new THREE.CapsuleGeometry(0.0045, 0.028, 4, 6);
  browGeo.rotateZ(Math.PI / 2);
  const leftBrow = new THREE.Mesh(browGeo, hairMat);
  leftBrow.position.set(0.041, 0.234, 0.109);
  const rightBrow = new THREE.Mesh(browGeo, hairMat);
  rightBrow.position.set(-0.041, 0.234, 0.109);
  faceDetailGroup.add(leftBrow, rightBrow);

  const mouthGeo = new THREE.CapsuleGeometry(0.0055, 0.03, 4, 6);
  mouthGeo.rotateZ(Math.PI / 2);
  const mouth = new THREE.Mesh(mouthGeo, mouthMat);
  mouth.position.set(0, 0.132, 0.108);
  faceDetailGroup.add(mouth);

  let shadesGroup: THREE.Group | undefined;
  shadesGroup = new THREE.Group();
  const lensGeo = new THREE.CapsuleGeometry(0.014, 0.022, 4, 6);
  lensGeo.rotateZ(Math.PI / 2);
  const sL = new THREE.Mesh(lensGeo, shadeMat);
  sL.position.set(0.04, 0.205, 0.123);
  const sR = new THREE.Mesh(lensGeo, shadeMat);
  sR.position.set(-0.04, 0.205, 0.123);
  const bridge = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.028, 6), goldMat);
  bridge.rotation.z = Math.PI / 2;
  bridge.position.set(0, 0.212, 0.124);
  shadesGroup.add(sL, sR, bridge);
  shadesGroup.visible = hasSunglasses;
  faceDetailGroup.add(shadesGroup);

  // Articulated Arms
  // Character root faces +Z, so when viewed from behind:
  //   screen-RIGHT = -X (anatomical Right arm, side = -1, holds weapons)
  //   screen-LEFT  = +X (anatomical Left arm, side = +1, support grip / wristwatch)
  const buildArm = (side: -1 | 1) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.255, 0.44, 0);
    torso.add(shoulder);

    const deltoid = new THREE.Mesh(geos.deltoidSphere, shirtMat);
    deltoid.position.y = -0.01;
    shoulder.add(deltoid);

    const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.056, 0.145, 10), shirtMat);
    sleeve.position.y = -0.062;
    shoulder.add(sleeve);

    const upperArm = new THREE.Mesh(geos.upperArm, skinMat);
    shoulder.add(upperArm);

    const elbow = new THREE.Group();
    elbow.position.y = -0.27;
    shoulder.add(elbow);

    const forearm = new THREE.Mesh(geos.forearm, skinMat);
    elbow.add(forearm);

    if (side === 1) {
      const watch = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.024, 10), goldMat);
      watch.position.y = -0.208;
      elbow.add(watch);
    }

    // Articulated anatomical hand (palm + fingers + opposable medial thumb)
    const fist = new THREE.Group();
    fist.position.set(0, -0.258, 0.01);
    const palm = new THREE.Mesh(geos.handPalm, skinMat);
    palm.position.set(0, -0.01, 0);
    const fingers = new THREE.Mesh(geos.handFingers, skinMat);
    fingers.position.set(-side * 0.012, -0.036, 0.014);
    fingers.rotation.z = side * 0.32;
    const thumb = new THREE.Mesh(geos.handThumb, skinMat);
    thumb.position.set(-side * 0.022, -0.008, 0.024);
    thumb.rotation.set(0.45, 0, -side * 0.45);
    fist.add(palm, fingers, thumb);
    elbow.add(fist);

    return { shoulder, elbow, fist };
  };

  const rightArm = buildArm(-1); // Anatomical Right arm (-X = screen-RIGHT over-the-shoulder!)
  const leftArm = buildArm(1);   // Anatomical Left arm (+X = screen-LEFT)

  // Weapon grip socket anchored directly inside the right hand palm
  const weaponMount = new THREE.Group();
  weaponMount.position.set(0, -0.258, 0.028);
  rightArm.elbow.add(weaponMount);

  // Articulated Legs
  const buildLeg = (side: -1 | 1) => {
    const hip = new THREE.Group();
    hip.position.set(side * 0.105, -0.04, 0);
    hips.add(hip);

    const thigh = new THREE.Mesh(geos.thigh, pantsMat);
    thigh.castShadow = !isSoftwareGl;
    hip.add(thigh);

    const knee = new THREE.Group();
    knee.position.y = -0.42;
    hip.add(knee);

    const shin = new THREE.Mesh(geos.shin, pantsMat);
    knee.add(shin);

    const sneaker = new THREE.Mesh(geos.sneakerCapsule, shoeMat);
    sneaker.position.set(0, -0.398, 0.04);
    const toe = new THREE.Mesh(geos.toeCap, shoeMat);
    toe.position.set(0, -0.405, 0.112);
    const sole = new THREE.Mesh(geos.soleCapsule, soleMat);
    sole.position.set(0, -0.428, 0.042);
    knee.add(sneaker, toe, sole);

    return { hip, knee };
  };

  const rightLeg = buildLeg(-1);
  const leftLeg = buildLeg(1);

  return {
    root,
    bodyGroup,
    hips,
    torso,
    head,
    faceDetailGroup,
    leftEyelid,
    rightEyelid,
    leftBrow,
    rightBrow,
    mouth,
    leftShoulder: leftArm.shoulder,
    leftElbow: leftArm.elbow,
    rightShoulder: rightArm.shoulder,
    rightElbow: rightArm.elbow,
    leftHip: leftLeg.hip,
    leftKnee: leftLeg.knee,
    rightHip: rightLeg.hip,
    rightKnee: rightLeg.knee,
    leftFist: leftArm.fist,
    rightFist: rightArm.fist,
    weaponMount,
    contactShadow,
    shirtMat,
    pantsMat,
    shadesGroup,
  };
}

export function applyOutfitToRig(
  rig: CharacterRig,
  shirtHex: number,
  pantsHex: number,
  showShades: boolean,
): void {
  if (rig.shirtMat) rig.shirtMat.color.setHex(shirtHex);
  if (rig.pantsMat) rig.pantsMat.color.setHex(pantsHex);
  if (rig.shadesGroup) rig.shadesGroup.visible = showShades;
}

export function updateSeatedCharacterPose(
  rig: CharacterRig,
  kind: VehicleKind,
  steerAngle: number,
  dt: number,
): void {
  const damp = 1 - Math.exp(-16 * dt);
  rig.contactShadow.visible = false;
  const isMoto = kind === 'motorcycle';
  const isHeli = kind === 'helicopter' || kind === 'airplane';
  const hipY = isMoto ? 0.54 : 0.42;

  rig.hips.position.y = THREE.MathUtils.lerp(rig.hips.position.y, hipY, damp);
  rig.bodyGroup.rotation.x = THREE.MathUtils.lerp(rig.bodyGroup.rotation.x, isMoto ? 0.28 : 0, damp);
  rig.bodyGroup.scale.set(1, 1, 1);

  rig.torso.rotation.set(
    THREE.MathUtils.lerp(rig.torso.rotation.x, isMoto ? 0.22 : -0.08, damp),
    THREE.MathUtils.lerp(rig.torso.rotation.y, steerAngle * 0.25, damp),
    0,
  );
  rig.head.rotation.set(0.05, THREE.MathUtils.lerp(rig.head.rotation.y, steerAngle * 0.35, damp), 0);

  // Bent legs sitting on seat / straddling superbike
  rig.leftHip.rotation.set(isMoto ? -0.95 : -1.35, 0, isMoto ? 0.24 : 0.06);
  rig.rightHip.rotation.set(isMoto ? -0.95 : -1.35, 0, isMoto ? -0.24 : -0.06);
  rig.leftKnee.rotation.x = isMoto ? 1.45 : 1.32;
  rig.rightKnee.rotation.x = isMoto ? 1.45 : 1.32;

  // Arms reaching forward to steering wheel / handlebars / cyclic stick
  const reachX = isMoto ? -1.12 : isHeli ? -0.95 : -1.06;
  const elbX = isMoto ? -0.35 : -0.58;
  rig.leftShoulder.rotation.set(reachX - steerAngle * 0.35, 0, isMoto ? -0.22 : -0.1);
  rig.rightShoulder.rotation.set(reachX + steerAngle * 0.35, 0, isMoto ? 0.22 : 0.1);
  rig.leftElbow.rotation.x = elbX;
  rig.rightElbow.rotation.x = elbX;
}

export function createSeatedDriverProxy(
  shirtHex: number,
  hasCap = false,
  hasShades = true,
): THREE.Group {
  const g = new THREE.Group();
  const shirt = new THREE.MeshStandardMaterial({ color: shirtHex, roughness: 0.72 });
  const skin = new THREE.MeshStandardMaterial({ color: 0xdfa783, roughness: 0.56 });
  const hair = new THREE.MeshStandardMaterial({ color: 0x1e1814, roughness: 0.65 });
  const capMat = new THREE.MeshStandardMaterial({ color: 0x1e3a8a, roughness: 0.55 });

  // Sculpted jacket chest + shoulders
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.155, 0.13, 0.42, 10), shirt);
  torso.scale.set(1.15, 1, 0.76);
  torso.position.y = 0.22;
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.088, 0.016, 6, 12), shirt);
  collar.rotation.x = Math.PI / 2;
  collar.position.y = 0.43;
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.062, 0.09, 8), skin);
  neck.position.set(0, 0.46, 0.01);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.108, 12, 10), skin);
  head.scale.set(0.92, 1.08, 0.98);
  head.position.set(0, 0.57, 0.02);
  const jaw = new THREE.Mesh(new THREE.SphereGeometry(0.078, 10, 8), skin);
  jaw.scale.set(0.84, 1.04, 0.94);
  jaw.position.set(0, 0.525, 0.045);

  const capOrHair = new THREE.Mesh(
    new THREE.SphereGeometry(0.114, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.56),
    hasCap ? capMat : hair,
  );
  capOrHair.position.set(0, 0.585, 0.012);
  g.add(torso, collar, neck, head, jaw, capOrHair);

  if (hasCap) {
    const brim = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.015, 0.12), capMat);
    brim.position.set(0, 0.61, 0.125);
    brim.rotation.x = 0.15;
    g.add(brim);
  }

  if (hasShades) {
    const visor = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.016, 0.095, 4, 6),
      new THREE.MeshStandardMaterial({ color: 0x09090b, roughness: 0.08, metalness: 0.72 }),
    );
    visor.rotation.z = Math.PI / 2;
    visor.position.set(0, 0.575, 0.115);
    g.add(visor);
  }

  for (const sx of [-0.18, 0.18]) {
    const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.044, 0.16, 8), shirt);
    sleeve.position.set(sx * 0.92, 0.36, 0.08);
    sleeve.rotation.x = -1.05;
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.03, 0.28, 8), skin);
    arm.position.set(sx * 0.85, 0.28, 0.22);
    arm.rotation.x = -1.25;
    g.add(sleeve, arm);
  }
  return g;
}

export function createAnimState(): CharacterAnimState {
  return {
    walkPhase: 0,
    lastStepSide: 1,
    airBlend: 0,
    sprintBlend: 0,
    landSquash: 0,
    crouching: false,
    crouchBlend: 0,
    punchTimer: 0,
    punchDuration: 0.28,
    punchComboIndex: 0,
    kickTimer: 0,
    kickDuration: 0.42,
    dodgeTimer: 0,
    dodgeDuration: 0.42,
    blockBlend: 0,
    strikeHitTriggered: false,
    equippedWeapon: 'unarmed',
    aiming: false,
    combatStanceTimer: 0,
    aimBlend: 0,
    aimPitch: 0,
    aimYawOffset: 0,
    recoilTimer: 0,
    recoilKick: 0,
    reloadTimer: 0,
    reloadDuration: 1.0,
    swingTimer: 0,
    swingDuration: 0.42,
    meleeSwingTimer: 0,
    meleeSwingDuration: 0.42,
    blinkTimer: 2.5,
    blinkDuration: 0,
    expression: 'neutral',
  };
}

export function updateFacialExpression(
  rig: CharacterRig,
  anim: CharacterAnimState,
  dt: number,
): void {
  anim.blinkTimer -= dt;
  if (anim.blinkTimer <= 0) {
    anim.blinkDuration = 0.14;
    anim.blinkTimer = 2.8 + Math.random() * 2.2;
  }
  let blinkScale = 0.18;
  if (anim.blinkDuration > 0) {
    anim.blinkDuration = Math.max(0, anim.blinkDuration - dt);
    const p = Math.sin((anim.blinkDuration / 0.14) * Math.PI);
    blinkScale = 0.18 + p * 1.1;
  }
  rig.leftEyelid.scale.y = blinkScale;
  rig.rightEyelid.scale.y = blinkScale;

  let browRot = 0;
  let browY = 0.236;
  let mouthScaleY = 1.0;
  let mouthScaleX = 1.0;

  if (anim.expression === 'fierce') {
    browRot = 0.26;
    browY = 0.228;
    mouthScaleX = 1.18;
    mouthScaleY = 1.5;
  } else if (anim.expression === 'focus') {
    browRot = 0.14;
    browY = 0.232;
    mouthScaleX = 0.92;
  } else if (anim.expression === 'shock') {
    browRot = -0.18;
    browY = 0.246;
    mouthScaleY = 2.2;
    mouthScaleX = 0.85;
  }

  const f = 1 - Math.exp(-14 * dt);
  rig.leftBrow.rotation.z = THREE.MathUtils.lerp(rig.leftBrow.rotation.z, browRot, f);
  rig.rightBrow.rotation.z = THREE.MathUtils.lerp(rig.rightBrow.rotation.z, -browRot, f);
  rig.leftBrow.position.y = THREE.MathUtils.lerp(rig.leftBrow.position.y, browY, f);
  rig.rightBrow.position.y = THREE.MathUtils.lerp(rig.rightBrow.position.y, browY, f);
  rig.mouth.scale.x = THREE.MathUtils.lerp(rig.mouth.scale.x, mouthScaleX, f);
  rig.mouth.scale.y = THREE.MathUtils.lerp(rig.mouth.scale.y, mouthScaleY, f);
}

// Pre-allocated scratch math objects for zero-GC 2-bone analytical IK
const _mRSh = new THREE.Matrix4();
const _mRElb = new THREE.Matrix4();
const _mWM = new THREE.Matrix4();
const _mTot = new THREE.Matrix4();
const _targetTorso = new THREE.Vector3();
const _lShPos = new THREE.Vector3(0.255, 0.44, 0);
const _toTarget = new THREE.Vector3();
const _ikDir = new THREE.Vector3();
const _ikPoleHint = new THREE.Vector3(0.54, -0.66, -0.45);
const _ikPoleProj = new THREE.Vector3();
const _ikUpperDir = new THREE.Vector3();
const _ikForeDir = new THREE.Vector3();
const _ikX = new THREE.Vector3();
const _ikY = new THREE.Vector3();
const _ikZ = new THREE.Vector3();
const _mIK = new THREE.Matrix4();
const _qIK = new THREE.Quaternion();
const _tmpQuat = new THREE.Quaternion();
const _tmpScale = new THREE.Vector3(1, 1, 1);
const _elbOff = new THREE.Vector3(0, -0.27, 0);
const _wmOff = new THREE.Vector3(0, -0.258, 0.028);
const _rShOff = new THREE.Vector3(-0.255, 0.44, 0);

function applyLeftArmWeaponIK(
  rig: CharacterRig,
  leftHandLocal: THREE.Vector3,
  ikWeight: number,
  targetElbBlendRate: number,
): void {
  // Compute world/torso-space position of left-hand grip point on right-hand weapon
  _mRSh.compose(_rShOff, rig.rightShoulder.quaternion, _tmpScale);
  _mRElb.compose(_elbOff, rig.rightElbow.quaternion, _tmpScale);
  _mWM.compose(_wmOff, _tmpQuat.identity(), _tmpScale);
  _mTot.multiplyMatrices(_mRSh, _mRElb).multiply(_mWM);
  _targetTorso.copy(leftHandLocal).applyMatrix4(_mTot);

  _toTarget.subVectors(_targetTorso, _lShPos);
  const rawDist = _toTarget.length();
  if (rawDist < 0.001) return;

  const L1 = 0.27;
  const L2 = 0.258;
  const d = THREE.MathUtils.clamp(rawDist, 0.14, L1 + L2 - 0.012);
  _ikDir.copy(_toTarget).divideScalar(rawDist);

  const cosAlpha = THREE.MathUtils.clamp((L1 * L1 + d * d - L2 * L2) / (2 * L1 * d), -1, 1);
  const sinAlpha = Math.sqrt(Math.max(0, 1 - cosAlpha * cosAlpha));

  const cosGamma = THREE.MathUtils.clamp((L1 * L1 + L2 * L2 - d * d) / (2 * L1 * L2), -1, 1);
  const elbowFlex = Math.PI - Math.acos(cosGamma);

  _ikPoleProj.copy(_ikPoleHint).addScaledVector(_ikDir, -_ikPoleHint.dot(_ikDir));
  if (_ikPoleProj.lengthSq() < 1e-6) {
    _ikPoleProj.set(1, 0, 0);
  } else {
    _ikPoleProj.normalize();
  }

  _ikUpperDir.copy(_ikDir).multiplyScalar(cosAlpha).addScaledVector(_ikPoleProj, sinAlpha).normalize();
  _ikY.copy(_ikUpperDir).negate();

  _ikForeDir.copy(_ikDir).multiplyScalar(d).addScaledVector(_ikUpperDir, -L1);
  _ikX.crossVectors(_ikY, _ikForeDir);
  if (_ikX.lengthSq() < 1e-6) {
    _ikX.crossVectors(_ikY, _ikPoleProj);
  }
  _ikX.normalize();
  _ikZ.crossVectors(_ikX, _ikY).normalize();

  _mIK.makeBasis(_ikX, _ikY, _ikZ);
  _qIK.setFromRotationMatrix(_mIK);

  rig.leftShoulder.quaternion.slerp(_qIK, THREE.MathUtils.clamp(ikWeight, 0, 1));
  rig.leftElbow.rotation.x = THREE.MathUtils.lerp(
    rig.leftElbow.rotation.x,
    -elbowFlex,
    THREE.MathUtils.clamp(ikWeight * targetElbBlendRate, 0, 1),
  );
}

export function updateCharacterAnimation(
  rig: CharacterRig,
  anim: CharacterAnimState,
  dt: number,
  elapsed: number,
  horizontalSpeed: number,
  verticalVelocity: number,
  isGrounded: boolean,
  isSprinting: boolean,
  isBlocking: boolean,
  onFootstep?: (sprint: boolean) => void,
  leftHandLocalTarget?: THREE.Vector3,
): void {
  const dampFactor = 1 - Math.exp(-16 * dt);

  if (anim.combatStanceTimer > 0) {
    anim.combatStanceTimer = Math.max(0, anim.combatStanceTimer - dt);
  }

  const hasFirearmForStance =
    anim.equippedWeapon === 'pistol' ||
    anim.equippedWeapon === 'rifle' ||
    anim.equippedWeapon === 'shotgun' ||
    anim.equippedWeapon === 'sniper';
  const targetAim = (anim.aiming || anim.combatStanceTimer > 0) && hasFirearmForStance ? 1 : 0;
  anim.aimBlend = THREE.MathUtils.lerp(anim.aimBlend, targetAim, 1 - Math.exp(-18 * dt));

  if (anim.recoilTimer > 0) {
    anim.recoilTimer = Math.max(0, anim.recoilTimer - dt);
    anim.recoilKick = Math.max(anim.recoilKick, anim.recoilTimer / 0.14);
  }

  if (anim.punchTimer > 0 || anim.kickTimer > 0 || anim.meleeSwingTimer > 0 || anim.swingTimer > 0) {
    anim.expression = 'fierce';
  } else if (isSprinting || isBlocking || anim.aimBlend > 0.3) {
    anim.expression = 'focus';
  } else {
    anim.expression = 'neutral';
  }
  if (rig.faceDetailGroup.visible) {
    updateFacialExpression(rig, anim, dt);
  }

  anim.recoilKick = THREE.MathUtils.lerp(anim.recoilKick, 0, 1 - Math.exp(-18 * dt));
  if (anim.reloadTimer > 0) {
    anim.reloadTimer = Math.max(0, anim.reloadTimer - dt);
  }

  const targetAir = isGrounded ? 0 : 1;
  anim.airBlend = THREE.MathUtils.lerp(anim.airBlend, targetAir, 1 - Math.exp(-16 * dt));

  const targetCrouch = anim.crouching && isGrounded && anim.dodgeTimer <= 0 ? 1 : 0;
  anim.crouchBlend = THREE.MathUtils.lerp(anim.crouchBlend, targetCrouch, 1 - Math.exp(-12 * dt));

  const targetSprint = isSprinting && horizontalSpeed > 5.0 && anim.crouchBlend < 0.3 ? 1 : 0;
  anim.sprintBlend = THREE.MathUtils.lerp(anim.sprintBlend, targetSprint, 1 - Math.exp(-10 * dt));

  anim.blockBlend = THREE.MathUtils.lerp(
    anim.blockBlend,
    isBlocking ? 1 : 0,
    1 - Math.exp(-16 * dt),
  );
  anim.landSquash = THREE.MathUtils.lerp(anim.landSquash, 0, 1 - Math.exp(-15 * dt));

  const speedNorm = THREE.MathUtils.clamp(horizontalSpeed / 8.5, 0, 1.4);
  if (isGrounded && horizontalSpeed > 0.35 && anim.dodgeTimer <= 0) {
    const freq = THREE.MathUtils.lerp(7.5, 13.8, anim.sprintBlend);
    anim.walkPhase += dt * freq * Math.max(0.45, speedNorm);
    const stepSide = Math.sin(anim.walkPhase) >= 0 ? 1 : -1;
    if (stepSide !== anim.lastStepSide) {
      anim.lastStepSide = stepSide;
      if (onFootstep) onFootstep(anim.sprintBlend > 0.5);
    }
  } else {
    anim.walkPhase = THREE.MathUtils.lerp(
      anim.walkPhase,
      Math.round(anim.walkPhase / Math.PI) * Math.PI,
      1 - Math.exp(-8 * dt),
    );
  }

  const moveFactor = THREE.MathUtils.clamp(horizontalSpeed / 4.2, 0, 1) * (1 - anim.airBlend);
  const swingAmp = THREE.MathUtils.lerp(0.55, 0.96, anim.sprintBlend) * moveFactor;

  const s = Math.sin(anim.walkPhase);
  const c = Math.cos(anim.walkPhase);

  let hipY = 0.92 + Math.abs(c) * 0.045 * moveFactor - anim.landSquash * 0.14;
  let torsoRotX =
    0.05 * moveFactor + anim.sprintBlend * 0.25 * moveFactor + anim.landSquash * 0.18;
  let torsoRotY = -s * 0.1 * moveFactor;
  let headRotX = -torsoRotX * 0.45 + Math.sin(elapsed * 2.1) * 0.02;
  const headRotY = Math.sin(elapsed * 0.75) * 0.08 * (1 - moveFactor) * (1 - anim.aimBlend);
  let bodyRotX = 0;

  let lHipX = s * swingAmp;
  let rHipX = -s * swingAmp;
  let lKneeX = Math.max(0, -c) * (0.65 + anim.sprintBlend * 0.45) * moveFactor;
  let rKneeX = Math.max(0, c) * (0.65 + anim.sprintBlend * 0.45) * moveFactor;

  // Arms: Left at +X (outward +0.08), Right at -X (outward -0.08)
  let lShX = -s * swingAmp * 0.85;
  let rShX = s * swingAmp * 0.85;
  let lElbX = -0.25 - anim.sprintBlend * 0.85 * moveFactor - Math.max(0, -s) * 0.35 * moveFactor;
  let rElbX = -0.25 - anim.sprintBlend * 0.85 * moveFactor - Math.max(0, s) * 0.35 * moveFactor;
  let lShZ = 0.08;
  let rShZ = -0.08;

  if (moveFactor < 0.08 && anim.airBlend < 0.1) {
    const breath = Math.sin(elapsed * 2.4);
    hipY += breath * 0.008;
    lShZ = 0.08 + breath * 0.015;
    rShZ = -0.08 - breath * 0.015;
    lElbX = -0.18;
    rElbX = -0.18;
  }

  // Crouch kinematics
  if (anim.crouchBlend > 0.01) {
    const cb = anim.crouchBlend;
    hipY = THREE.MathUtils.lerp(hipY, 0.7 + Math.abs(c) * 0.02 * moveFactor, cb);
    torsoRotX = THREE.MathUtils.lerp(torsoRotX, 0.2 + 0.06 * moveFactor, cb);
    headRotX = THREE.MathUtils.lerp(headRotX, -0.16, cb);
    lHipX = THREE.MathUtils.lerp(lHipX, -0.78 + s * 0.36 * moveFactor, cb);
    rHipX = THREE.MathUtils.lerp(rHipX, -0.78 - s * 0.36 * moveFactor, cb);
    lKneeX = THREE.MathUtils.lerp(lKneeX, 1.36 + Math.max(0, -c) * 0.25 * moveFactor, cb);
    rKneeX = THREE.MathUtils.lerp(rKneeX, 1.36 + Math.max(0, c) * 0.25 * moveFactor, cb);
  }

  const hasFirearm =
    anim.equippedWeapon === 'pistol' ||
    anim.equippedWeapon === 'rifle' ||
    anim.equippedWeapon === 'shotgun' ||
    anim.equippedWeapon === 'sniper';
  const isLongGun =
    anim.equippedWeapon === 'rifle' ||
    anim.equippedWeapon === 'shotgun' ||
    anim.equippedWeapon === 'sniper';

  let ikWeight = 0;

  // Low-ready tactical posture when holding firearm or bat without actively firing/ADS
  if (hasFirearm && anim.aimBlend < 0.25 && anim.reloadTimer <= 0) {
    if (isLongGun) {
      torsoRotY = THREE.MathUtils.lerp(torsoRotY, -0.16, 0.72);
      rShX = THREE.MathUtils.lerp(rShX, -0.58, 0.85);
      rElbX = THREE.MathUtils.lerp(rElbX, -0.82, 0.85);
      rShZ = 0.24; // tilt slightly across torso so barrel sits naturally in front
      lShX = THREE.MathUtils.lerp(lShX, -0.68, 0.75);
      lElbX = THREE.MathUtils.lerp(lElbX, -0.95, 0.75);
      lShZ = -0.26;
      ikWeight = (1 - anim.airBlend) * 0.88;
    } else {
      // Tactical low-ready for 9mm pistol so pistol is held visibly near chest/waist, never buried at thigh
      rShX = THREE.MathUtils.lerp(rShX, -0.64, 0.82);
      rElbX = THREE.MathUtils.lerp(rElbX, -0.92, 0.82);
      rShZ = 0.08;
    }
  } else if (anim.equippedWeapon === 'bat' && anim.swingTimer <= 0) {
    rShX = THREE.MathUtils.lerp(rShX, -0.42, 0.75);
    rElbX = THREE.MathUtils.lerp(rElbX, -0.95, 0.75);
    rShZ = -0.14;
  }

  if (anim.airBlend > 0.02) {
    const rise = THREE.MathUtils.clamp(verticalVelocity / 8, -1, 1);
    const ab = anim.airBlend;
    lHipX = THREE.MathUtils.lerp(lHipX, -0.55 * (rise > 0 ? 1 : 0.4), ab);
    rHipX = THREE.MathUtils.lerp(rHipX, 0.32 * (rise > 0 ? 1 : 0.2), ab);
    lKneeX = THREE.MathUtils.lerp(lKneeX, 0.85, ab);
    rKneeX = THREE.MathUtils.lerp(rKneeX, 0.35, ab);
    lShX = THREE.MathUtils.lerp(lShX, -0.75, ab);
    rShX = THREE.MathUtils.lerp(rShX, -0.55, ab);
    lShZ = THREE.MathUtils.lerp(lShZ, 0.32, ab);
    rShZ = THREE.MathUtils.lerp(rShZ, -0.32, ab);
    torsoRotX = THREE.MathUtils.lerp(torsoRotX, rise > 0 ? -0.08 : 0.16, ab);
  }

  // Firearm Aiming & Firing Stance (synchronized yaw + vertical pitch + recoil)
  if (hasFirearm && anim.aimBlend > 0.02 && anim.reloadTimer <= 0) {
    const ab = anim.aimBlend;
    const pitchBias = THREE.MathUtils.clamp(anim.aimPitch, -0.68, 0.75);
    const recoilUp = anim.recoilKick * 0.38;

    const targetTorsoY = -0.18;
    torsoRotY = THREE.MathUtils.lerp(torsoRotY, targetTorsoY, ab);
    torsoRotX = THREE.MathUtils.lerp(torsoRotX, 0.06 + pitchBias * 0.24 - recoilUp * 0.16, ab);
    headRotX = THREE.MathUtils.lerp(headRotX, -pitchBias * 0.32 - anim.crouchBlend * 0.14, ab);

    // Cancel torsoRotY and apply horizontal parallax convergence so barrel aims directly at crosshair ray
    const targetRightZ = -targetTorsoY + anim.aimYawOffset;

    if (isLongGun) {
      rShX = THREE.MathUtils.lerp(rShX, -1.42 - pitchBias * 0.76 - recoilUp * 0.9, ab);
      rElbX = THREE.MathUtils.lerp(rElbX, -0.2 + recoilUp * 0.35, ab);
      rShZ = THREE.MathUtils.lerp(rShZ, targetRightZ, ab);
      lShX = THREE.MathUtils.lerp(lShX, -1.32 - pitchBias * 0.65 - recoilUp * 0.65, ab);
      lElbX = THREE.MathUtils.lerp(lElbX, -0.68, ab);
      lShZ = THREE.MathUtils.lerp(lShZ, -0.32, ab);
      ikWeight = Math.max(ikWeight, ab);
    } else {
      // Tactical two-hand Weaver pistol grip
      rShX = THREE.MathUtils.lerp(rShX, -1.52 - pitchBias * 0.8 - recoilUp * 1.15, ab);
      rElbX = THREE.MathUtils.lerp(rElbX, -0.06 + recoilUp * 0.32, ab);
      rShZ = THREE.MathUtils.lerp(rShZ, targetRightZ, ab);
      lShX = THREE.MathUtils.lerp(lShX, -1.36 - pitchBias * 0.7 - recoilUp * 0.75, ab);
      lElbX = THREE.MathUtils.lerp(lElbX, -0.58, ab);
      lShZ = THREE.MathUtils.lerp(lShZ, -0.34, ab);
      ikWeight = Math.max(ikWeight, ab);
    }
  }

  // Reloading Animation (magazine swap at chest)
  if (anim.reloadTimer > 0) {
    const p = 1 - anim.reloadTimer / Math.max(0.1, anim.reloadDuration);
    const dip = Math.sin(p * Math.PI);
    torsoRotX = THREE.MathUtils.lerp(torsoRotX, 0.18 * dip, 0.85);
    rShX = THREE.MathUtils.lerp(rShX, -0.82, 0.9);
    rElbX = THREE.MathUtils.lerp(rElbX, -0.95, 0.9);
    rShZ = 0.22;
    lShX = THREE.MathUtils.lerp(lShX, -0.95 - dip * 0.35, 0.9);
    lElbX = THREE.MathUtils.lerp(lElbX, -1.35 + Math.sin(p * Math.PI * 2) * 0.3, 0.9);
    lShZ = -0.35;
    ikWeight = 0;
  }

  if (anim.blockBlend > 0.02) {
    const bb = anim.blockBlend;
    lShX = THREE.MathUtils.lerp(lShX, -1.15, bb);
    rShX = THREE.MathUtils.lerp(rShX, -1.15, bb);
    lElbX = THREE.MathUtils.lerp(lElbX, -1.65, bb);
    rElbX = THREE.MathUtils.lerp(rElbX, -1.65, bb);
    lShZ = THREE.MathUtils.lerp(lShZ, -0.25, bb);
    rShZ = THREE.MathUtils.lerp(rShZ, 0.25, bb);
    torsoRotX = THREE.MathUtils.lerp(torsoRotX, 0.12, bb);
    ikWeight = 0;
  }

  if (anim.dodgeTimer > 0) {
    anim.dodgeTimer = Math.max(0, anim.dodgeTimer - dt);
    const p = 1 - anim.dodgeTimer / anim.dodgeDuration;
    bodyRotX = p * Math.PI * 2;
    hipY = 0.65;
    lHipX = -1.2;
    rHipX = -1.2;
    lKneeX = 1.8;
    rKneeX = 1.8;
    lShX = -1.1;
    rShX = -1.1;
    ikWeight = 0;
  }

  if (anim.swingTimer > 0 || anim.meleeSwingTimer > 0) {
    if (anim.swingTimer > 0) anim.swingTimer = Math.max(0, anim.swingTimer - dt);
    if (anim.meleeSwingTimer > 0) anim.meleeSwingTimer = Math.max(0, anim.meleeSwingTimer - dt);
    const activeTimer = anim.swingTimer > 0 ? anim.swingTimer : anim.meleeSwingTimer;
    const activeDur = anim.swingTimer > 0 ? anim.swingDuration : anim.meleeSwingDuration;
    const p = 1 - activeTimer / Math.max(0.1, activeDur);
    const windup = p < 0.3 ? p / 0.3 : 1;
    const cleave = p < 0.3 ? 0 : Math.sin(((p - 0.3) / 0.7) * Math.PI);
    torsoRotY = THREE.MathUtils.lerp(torsoRotY, -0.65 * windup + 1.45 * cleave, 0.9);
    torsoRotX = THREE.MathUtils.lerp(torsoRotX, 0.22 * cleave, 0.9);
    rShX = THREE.MathUtils.lerp(rShX, -1.65 + cleave * 0.55, 0.92);
    rElbX = THREE.MathUtils.lerp(rElbX, -0.35 + cleave * 0.25, 0.92);
    rShZ = THREE.MathUtils.lerp(rShZ, -0.75 * windup + 1.15 * cleave, 0.92);
    ikWeight = 0;
  }

  if (anim.kickTimer > 0) {
    anim.kickTimer = Math.max(0, anim.kickTimer - dt);
    const p = 1 - anim.kickTimer / anim.kickDuration;
    const thrust = p < 0.4 ? Math.sin((p / 0.4) * Math.PI * 0.5) : 1 - (p - 0.4) / 0.6;
    torsoRotX = THREE.MathUtils.lerp(torsoRotX, -0.32, thrust);
    torsoRotY = THREE.MathUtils.lerp(torsoRotY, 0.55, thrust);
    rHipX = THREE.MathUtils.lerp(rHipX, -1.58, thrust);
    rKneeX = THREE.MathUtils.lerp(rKneeX, 0.05, thrust);
    lShX = THREE.MathUtils.lerp(lShX, -0.8, thrust);
    rShX = THREE.MathUtils.lerp(rShX, 0.4, thrust);
    ikWeight = 0;
  }

  if (anim.punchTimer > 0) {
    anim.punchTimer = Math.max(0, anim.punchTimer - dt);
    const progress = 1 - anim.punchTimer / anim.punchDuration;
    const thrust =
      progress < 0.38
        ? Math.sin((progress / 0.38) * (Math.PI * 0.5))
        : progress < 0.55
          ? 1
          : 1 - (progress - 0.55) / 0.45;

    const isLeft = anim.punchComboIndex % 2 === 0;
    const isPower = anim.punchComboIndex === 2;
    ikWeight = 0;

    if (isLeft) {
      torsoRotY += -0.65 * thrust;
      torsoRotX += 0.18 * thrust;
      lShX = THREE.MathUtils.lerp(lShX, -1.54, thrust);
      lElbX = THREE.MathUtils.lerp(lElbX, -0.08, thrust);
      lShZ = THREE.MathUtils.lerp(lShZ, -0.18, thrust);
      rShX = THREE.MathUtils.lerp(rShX, -0.95, thrust);
      rElbX = THREE.MathUtils.lerp(rElbX, -1.45, thrust);
    } else {
      torsoRotY += (isPower ? 0.88 : 0.65) * thrust;
      torsoRotX += (isPower ? 0.26 : 0.18) * thrust;
      rShX = THREE.MathUtils.lerp(rShX, isPower ? -1.72 : -1.54, thrust);
      rElbX = THREE.MathUtils.lerp(rElbX, isPower ? -0.35 : -0.08, thrust);
      rShZ = THREE.MathUtils.lerp(rShZ, isPower ? 0.35 : 0.18, thrust);
      lShX = THREE.MathUtils.lerp(lShX, -0.95, thrust);
      lElbX = THREE.MathUtils.lerp(lElbX, -1.45, thrust);
    }
  }

  rig.hips.position.y = THREE.MathUtils.lerp(rig.hips.position.y, hipY, dampFactor);
  rig.bodyGroup.rotation.x = bodyRotX;
  rig.bodyGroup.scale.y = 1 - anim.landSquash * 0.14;
  rig.bodyGroup.scale.x = 1 + anim.landSquash * 0.08;
  rig.bodyGroup.scale.z = 1 + anim.landSquash * 0.08;

  const torsoClothRoll = Math.sin(anim.walkPhase) * 0.038 * moveFactor + Math.sin(elapsed * 1.9) * 0.008 * (1 - moveFactor);
  rig.torso.rotation.x = THREE.MathUtils.lerp(rig.torso.rotation.x, torsoRotX, dampFactor);
  rig.torso.rotation.y = THREE.MathUtils.lerp(rig.torso.rotation.y, torsoRotY, dampFactor * 1.45);
  rig.torso.rotation.z = THREE.MathUtils.lerp(rig.torso.rotation.z, torsoClothRoll, dampFactor);
  rig.head.rotation.x = THREE.MathUtils.lerp(rig.head.rotation.x, headRotX, dampFactor);
  rig.head.rotation.y = THREE.MathUtils.lerp(rig.head.rotation.y, headRotY, dampFactor);

  rig.leftHip.rotation.x = THREE.MathUtils.lerp(rig.leftHip.rotation.x, lHipX, dampFactor);
  rig.rightHip.rotation.x = THREE.MathUtils.lerp(rig.rightHip.rotation.x, rHipX, dampFactor);
  rig.leftKnee.rotation.x = THREE.MathUtils.lerp(rig.leftKnee.rotation.x, lKneeX, dampFactor);
  rig.rightKnee.rotation.x = THREE.MathUtils.lerp(rig.rightKnee.rotation.x, rKneeX, dampFactor);

  const armDamp = Math.min(1, dampFactor * 1.45);
  rig.rightShoulder.rotation.set(
    THREE.MathUtils.lerp(rig.rightShoulder.rotation.x, rShX, armDamp),
    0,
    THREE.MathUtils.lerp(rig.rightShoulder.rotation.z, rShZ, armDamp),
  );
  rig.rightElbow.rotation.x = THREE.MathUtils.lerp(rig.rightElbow.rotation.x, rElbX, armDamp);

  rig.leftShoulder.rotation.set(
    THREE.MathUtils.lerp(rig.leftShoulder.rotation.x, lShX, armDamp),
    0,
    THREE.MathUtils.lerp(rig.leftShoulder.rotation.z, lShZ, armDamp),
  );
  rig.leftElbow.rotation.x = THREE.MathUtils.lerp(rig.leftElbow.rotation.x, lElbX, armDamp);

  if (leftHandLocalTarget && ikWeight > 0.02) {
    applyLeftArmWeaponIK(rig, leftHandLocalTarget, ikWeight, armDamp);
  }
}
