import * as THREE from 'three';
import { ProceduralTextureSet } from './textures';
import { FacialExpression, WeaponId } from './types';

export interface CharacterRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  hips: THREE.Group;
  torso: THREE.Group;
  head: THREE.Group;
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
}

export interface CharacterAnimState {
  walkPhase: number;
  lastStepSide: number;
  airBlend: number;
  sprintBlend: number;
  landSquash: number;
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
  aimBlend: number;
  aimPitch: number;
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
  handSphere: THREE.SphereGeometry;
  sneakerCapsule: THREE.CapsuleGeometry;
  soleCapsule: THREE.CapsuleGeometry;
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

  // Sculpted contoured open-front jacket/shirt shell (leaves V-neck chest open)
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
    new THREE.Vector2(0.042, 0),
    new THREE.Vector2(0.048, -0.09),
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

  const headSphere = new THREE.SphereGeometry(0.118, 18, 16);
  headSphere.scale(0.92, 1.12, 0.98);

  const handSphere = new THREE.SphereGeometry(0.044, 10, 8);
  handSphere.scale(0.84, 1.08, 0.94);

  const sneakerCapsule = new THREE.CapsuleGeometry(0.046, 0.115, 6, 10);
  sneakerCapsule.rotateX(Math.PI / 2);

  const soleCapsule = new THREE.CapsuleGeometry(0.049, 0.12, 6, 10);
  soleCapsule.rotateX(Math.PI / 2);
  soleCapsule.scale(1.05, 0.42, 1.03);

  sharedGeos = {
    torsoMesh,
    jacketShell,
    upperArm,
    forearm,
    thigh,
    shin,
    headSphere,
    handSphere,
    sneakerCapsule,
    soleCapsule,
  };
  return sharedGeos;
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
  const hasSunglasses = options?.hasSunglasses ?? false;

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
  const contactShadow = new THREE.Mesh(new THREE.PlaneGeometry(1.18, 1.18), shadowMat);
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.y = 0.02;
  root.add(contactShadow);

  // Calibrated PBR Skin & Woven Cloth Materials
  const skinMat = new THREE.MeshPhysicalMaterial({
    color: skinHex,
    normalMap: textures.skinNormal,
    normalScale: new THREE.Vector2(0.32, 0.32),
    roughness: 0.52,
    metalness: 0.02,
    sheen: 0.35,
    sheenRoughness: 0.65,
    sheenColor: new THREE.Color(0xffcdb2),
  });
  const shirtMat = new THREE.MeshPhysicalMaterial({
    color: shirtHex,
    normalMap: textures.fabricNormal,
    normalScale: new THREE.Vector2(0.45, 0.45),
    roughness: 0.78,
    metalness: 0.03,
    sheen: 0.42,
    sheenRoughness: 0.68,
    side: THREE.DoubleSide,
  });
  const undershirtMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    normalMap: textures.fabricNormal,
    normalScale: new THREE.Vector2(0.3, 0.3),
    roughness: 0.85,
  });
  const pantsMat = new THREE.MeshStandardMaterial({
    color: pantsHex,
    normalMap: textures.fabricNormal,
    normalScale: new THREE.Vector2(0.4, 0.4),
    roughness: 0.84,
    metalness: 0.04,
  });
  const shoeMat = new THREE.MeshStandardMaterial({
    color: options?.isPolice ? 0x09090b : 0xf1f5f9,
    roughness: 0.36,
    metalness: 0.14,
  });
  const soleMat = new THREE.MeshStandardMaterial({ color: 0x09090b, roughness: 0.82 });
  const hairMat = new THREE.MeshStandardMaterial({ color: hairHex, roughness: 0.66, metalness: 0.08 });
  const goldMat = new THREE.MeshStandardMaterial({ color: 0xfbbf24, roughness: 0.18, metalness: 0.92 });
  const eyeWhiteMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.15 });
  const irisMat = new THREE.MeshStandardMaterial({ color: 0x292524, roughness: 0.1 });
  const mouthMat = new THREE.MeshStandardMaterial({ color: 0x7f3d38, roughness: 0.5 });

  // Hips / Pelvis
  const hips = new THREE.Group();
  hips.position.y = 0.92;
  bodyGroup.add(hips);

  const pelvisMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.165, 0.155, 0.18, 14), pantsMat);
  pelvisMesh.scale.set(1.12, 1, 0.75);
  pelvisMesh.castShadow = !isSoftwareGl;
  hips.add(pelvisMesh);

  const belt = new THREE.Mesh(
    new THREE.CylinderGeometry(0.172, 0.172, 0.045, 16),
    new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.45 }),
  );
  belt.scale.set(1.12, 1, 0.76);
  belt.position.y = 0.075;
  hips.add(belt);
  const buckle = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.022, 8), goldMat);
  buckle.rotation.x = Math.PI / 2;
  buckle.position.set(0, 0.075, 0.13);
  hips.add(buckle);

  // Torso (Sculpted V-Taper Chest + Contoured Cuban Jacket Shell)
  const torso = new THREE.Group();
  torso.position.y = 0.08;
  hips.add(torso);

  const innerTorso = new THREE.Mesh(geos.torsoMesh, undershirtMat);
  innerTorso.castShadow = !isSoftwareGl;
  const jacket = new THREE.Mesh(geos.jacketShell, shirtMat);
  jacket.castShadow = !isSoftwareGl;
  torso.add(innerTorso, jacket);

  if (options?.isPolice) {
    const badge = new THREE.Mesh(new THREE.OctahedronGeometry(0.032, 0), goldMat);
    badge.position.set(-0.12, 0.36, 0.13);
    torso.add(badge);
  } else {
    const chain = new THREE.Mesh(new THREE.TorusGeometry(0.088, 0.012, 8, 18), goldMat);
    chain.rotation.x = Math.PI * 0.42;
    chain.position.set(0, 0.44, 0.085);
    torso.add(chain);
  }

  // Sculpted Head & Organic Facial Anatomy
  const head = new THREE.Group();
  head.position.y = 0.52;
  torso.add(head);

  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.068, 0.11, 12), skinMat);
  neck.position.y = 0.035;
  head.add(neck);

  const cranium = new THREE.Mesh(geos.headSphere, skinMat);
  cranium.position.y = 0.185;
  cranium.castShadow = !isSoftwareGl;
  head.add(cranium);

  // Sculpted nasal bridge
  const nose = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.016, 0.048, 8), skinMat);
  nose.position.set(0, 0.182, 0.112);
  nose.rotation.x = -0.22;
  head.add(nose);

  // Eyes + Curved Spherical Eyelids
  const eyeGeo = new THREE.SphereGeometry(0.015, 10, 8);
  const irisGeo = new THREE.SphereGeometry(0.009, 8, 8);
  const lidGeo = new THREE.SphereGeometry(0.017, 10, 8, 0, Math.PI, 0, Math.PI * 0.55);

  const lEye = new THREE.Mesh(eyeGeo, eyeWhiteMat);
  lEye.position.set(-0.04, 0.205, 0.102);
  const lIris = new THREE.Mesh(irisGeo, irisMat);
  lIris.position.set(-0.04, 0.205, 0.111);

  const rEye = new THREE.Mesh(eyeGeo, eyeWhiteMat);
  rEye.position.set(0.04, 0.205, 0.102);
  const rIris = new THREE.Mesh(irisGeo, irisMat);
  rIris.position.set(0.04, 0.205, 0.111);

  const leftEyelid = new THREE.Mesh(lidGeo, skinMat);
  leftEyelid.position.set(-0.04, 0.214, 0.103);
  leftEyelid.scale.y = 0.18;

  const rightEyelid = new THREE.Mesh(lidGeo, skinMat);
  rightEyelid.position.set(0.04, 0.214, 0.103);
  rightEyelid.scale.y = 0.18;

  head.add(lEye, lIris, rEye, rIris, leftEyelid, rightEyelid);

  // Sculpted Capsule Brows & Lips
  const browGeo = new THREE.CapsuleGeometry(0.005, 0.028, 4, 6);
  browGeo.rotateZ(Math.PI / 2);
  const leftBrow = new THREE.Mesh(browGeo, hairMat);
  leftBrow.position.set(-0.042, 0.236, 0.108);
  const rightBrow = new THREE.Mesh(browGeo, hairMat);
  rightBrow.position.set(0.042, 0.236, 0.108);
  head.add(leftBrow, rightBrow);

  const mouthGeo = new THREE.CapsuleGeometry(0.006, 0.032, 4, 6);
  mouthGeo.rotateZ(Math.PI / 2);
  const mouth = new THREE.Mesh(mouthGeo, mouthMat);
  mouth.position.set(0, 0.132, 0.106);
  head.add(mouth);

  // Layered Sculpted Hair Swoop
  const hairCrown = new THREE.Mesh(
    new THREE.SphereGeometry(0.121, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.56),
    hairMat,
  );
  hairCrown.scale.set(0.95, 1.05, 1.03);
  hairCrown.position.set(0, 0.205, -0.01);
  const hairFront = new THREE.Mesh(new THREE.SphereGeometry(0.088, 12, 8), hairMat);
  hairFront.scale.set(1.05, 0.36, 0.65);
  hairFront.position.set(0, 0.292, 0.048);
  hairFront.rotation.x = -0.2;
  head.add(hairCrown, hairFront);

  if (hasSunglasses) {
    const shadeMat = new THREE.MeshStandardMaterial({ color: 0x09090b, roughness: 0.06, metalness: 0.7 });
    const lensGeo = new THREE.CapsuleGeometry(0.014, 0.022, 4, 8);
    lensGeo.rotateZ(Math.PI / 2);
    const sL = new THREE.Mesh(lensGeo, shadeMat);
    sL.position.set(-0.04, 0.205, 0.123);
    const sR = new THREE.Mesh(lensGeo, shadeMat);
    sR.position.set(0.04, 0.205, 0.123);
    const bridge = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.028, 6), goldMat);
    bridge.rotation.z = Math.PI / 2;
    bridge.position.set(0, 0.212, 0.124);
    head.add(sL, sR, bridge);
  }

  // Articulated Arms
  const buildArm = (side: -1 | 1) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.255, 0.44, 0);
    torso.add(shoulder);

    const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.064, 0.058, 0.15, 12), shirtMat);
    sleeve.position.y = -0.055;
    sleeve.castShadow = !isSoftwareGl;
    shoulder.add(sleeve);

    const upperArm = new THREE.Mesh(geos.upperArm, skinMat);
    upperArm.castShadow = !isSoftwareGl;
    shoulder.add(upperArm);

    const elbow = new THREE.Group();
    elbow.position.y = -0.27;
    shoulder.add(elbow);

    const forearm = new THREE.Mesh(geos.forearm, skinMat);
    forearm.castShadow = !isSoftwareGl;
    elbow.add(forearm);

    if (side === -1) {
      const watch = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.025, 12), goldMat);
      watch.position.y = -0.21;
      elbow.add(watch);
    }

    const fist = new THREE.Mesh(geos.handSphere, skinMat);
    fist.position.y = -0.265;
    fist.castShadow = !isSoftwareGl;
    elbow.add(fist);

    return { shoulder, elbow, fist };
  };

  const leftArm = buildArm(-1);
  const rightArm = buildArm(1);

  // Weapon grip socket anchored right inside the right hand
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
    shin.castShadow = !isSoftwareGl;
    knee.add(shin);

    const sneaker = new THREE.Mesh(geos.sneakerCapsule, shoeMat);
    sneaker.position.set(0, -0.398, 0.04);
    sneaker.castShadow = !isSoftwareGl;
    const sole = new THREE.Mesh(geos.soleCapsule, soleMat);
    sole.position.set(0, -0.428, 0.04);
    knee.add(sneaker, sole);

    return { hip, knee };
  };

  const leftLeg = buildLeg(-1);
  const rightLeg = buildLeg(1);

  return {
    root,
    bodyGroup,
    hips,
    torso,
    head,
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
  };
}

export function createAnimState(): CharacterAnimState {
  return {
    walkPhase: 0,
    lastStepSide: 1,
    airBlend: 0,
    sprintBlend: 0,
    landSquash: 0,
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
    aimBlend: 0,
    aimPitch: 0,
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
  rig.leftBrow.rotation.z = THREE.MathUtils.lerp(rig.leftBrow.rotation.z, -browRot, f);
  rig.rightBrow.rotation.z = THREE.MathUtils.lerp(rig.rightBrow.rotation.z, browRot, f);
  rig.leftBrow.position.y = THREE.MathUtils.lerp(rig.leftBrow.position.y, browY, f);
  rig.rightBrow.position.y = THREE.MathUtils.lerp(rig.rightBrow.position.y, browY, f);
  rig.mouth.scale.x = THREE.MathUtils.lerp(rig.mouth.scale.x, mouthScaleX, f);
  rig.mouth.scale.y = THREE.MathUtils.lerp(rig.mouth.scale.y, mouthScaleY, f);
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
): void {
  const dampFactor = 1 - Math.exp(-15 * dt);

  const hasFirearmForStance =
    anim.equippedWeapon === 'pistol' ||
    anim.equippedWeapon === 'rifle' ||
    anim.equippedWeapon === 'shotgun' ||
    anim.equippedWeapon === 'sniper';
  const targetAim = anim.aiming && hasFirearmForStance ? 1 : 0;
  anim.aimBlend = THREE.MathUtils.lerp(anim.aimBlend, targetAim, 1 - Math.exp(-16 * dt));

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
  updateFacialExpression(rig, anim, dt);

  anim.recoilKick = THREE.MathUtils.lerp(anim.recoilKick, 0, 1 - Math.exp(-18 * dt));
  if (anim.reloadTimer > 0) {
    anim.reloadTimer = Math.max(0, anim.reloadTimer - dt);
  }

  const targetAir = isGrounded ? 0 : 1;
  anim.airBlend = THREE.MathUtils.lerp(anim.airBlend, targetAir, 1 - Math.exp(-16 * dt));

  const targetSprint = isSprinting && horizontalSpeed > 5.0 ? 1 : 0;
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
  let headRotX = -torsoRotX * 0.45 + Math.sin(elapsed * 2.1) * 0.025;
  const headRotY = Math.sin(elapsed * 0.75) * 0.08 * (1 - moveFactor) * (1 - anim.aimBlend);
  let bodyRotX = 0;

  let lHipX = s * swingAmp;
  let rHipX = -s * swingAmp;
  let lKneeX = Math.max(0, -c) * (0.65 + anim.sprintBlend * 0.45) * moveFactor;
  let rKneeX = Math.max(0, c) * (0.65 + anim.sprintBlend * 0.45) * moveFactor;

  let lShX = -s * swingAmp * 0.85;
  let rShX = s * swingAmp * 0.85;
  let lElbX = -0.25 - anim.sprintBlend * 0.85 * moveFactor - Math.max(0, -s) * 0.35 * moveFactor;
  let rElbX = -0.25 - anim.sprintBlend * 0.85 * moveFactor - Math.max(0, s) * 0.35 * moveFactor;
  let lShZ = -0.07;
  let rShZ = 0.07;

  if (moveFactor < 0.08 && anim.airBlend < 0.1) {
    const breath = Math.sin(elapsed * 2.4);
    hipY += breath * 0.008;
    lShZ = -0.08 - breath * 0.015;
    rShZ = 0.08 + breath * 0.015;
    lElbX = -0.18;
    rElbX = -0.18;
  }

  // Natural carry posture for firearms/bat when not actively aiming
  const hasFirearm =
    anim.equippedWeapon === 'pistol' ||
    anim.equippedWeapon === 'rifle' ||
    anim.equippedWeapon === 'shotgun' ||
    anim.equippedWeapon === 'sniper';
  const isLongGun =
    anim.equippedWeapon === 'rifle' ||
    anim.equippedWeapon === 'shotgun' ||
    anim.equippedWeapon === 'sniper';

  if (isLongGun && anim.aimBlend < 0.25 && anim.reloadTimer <= 0) {
    rShX = THREE.MathUtils.lerp(rShX, -0.45, 0.75);
    rElbX = THREE.MathUtils.lerp(rElbX, -0.75, 0.75);
    rShZ = 0.22;
    lShX = THREE.MathUtils.lerp(lShX, -0.58, 0.65);
    lElbX = THREE.MathUtils.lerp(lElbX, -0.92, 0.65);
    lShZ = -0.34;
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
    lShZ = THREE.MathUtils.lerp(lShZ, -0.32, ab);
    rShZ = THREE.MathUtils.lerp(rShZ, 0.32, ab);
    torsoRotX = THREE.MathUtils.lerp(torsoRotX, rise > 0 ? -0.08 : 0.16, ab);
  }

  // Firearm Aiming & Shooting Recoil Kinematics
  if (hasFirearm && anim.aimBlend > 0.02 && anim.reloadTimer <= 0) {
    const ab = anim.aimBlend;
    const pitchBias = THREE.MathUtils.clamp(anim.aimPitch, -0.65, 0.75);
    const recoilUp = anim.recoilKick * 0.42;

    if (isLongGun) {
      // Two-handed tactical rifle / shotgun / sniper hold
      torsoRotY = THREE.MathUtils.lerp(torsoRotY, -0.28, ab);
      torsoRotX = THREE.MathUtils.lerp(torsoRotX, 0.08 + pitchBias * 0.28 - recoilUp * 0.2, ab);
      headRotX = THREE.MathUtils.lerp(headRotX, -pitchBias * 0.35, ab);

      rShX = THREE.MathUtils.lerp(rShX, -1.46 - pitchBias * 0.65 - recoilUp, ab);
      rElbX = THREE.MathUtils.lerp(rElbX, -0.18 + recoilUp * 0.45, ab);
      rShZ = THREE.MathUtils.lerp(rShZ, 0.14, ab);

      lShX = THREE.MathUtils.lerp(lShX, -1.32 - pitchBias * 0.6 - recoilUp * 0.7, ab);
      lElbX = THREE.MathUtils.lerp(lElbX, -0.68, ab);
      lShZ = THREE.MathUtils.lerp(lShZ, -0.36, ab);
    } else {
      // Tactical pistol stance (aim straight down barrel)
      torsoRotY = THREE.MathUtils.lerp(torsoRotY, -0.18, ab);
      torsoRotX = THREE.MathUtils.lerp(torsoRotX, 0.05 + pitchBias * 0.22 - recoilUp * 0.15, ab);
      headRotX = THREE.MathUtils.lerp(headRotX, -pitchBias * 0.3, ab);

      rShX = THREE.MathUtils.lerp(rShX, -1.52 - pitchBias * 0.72 - recoilUp * 1.15, ab);
      rElbX = THREE.MathUtils.lerp(rElbX, -0.05 + recoilUp * 0.35, ab);
      rShZ = THREE.MathUtils.lerp(rShZ, 0.08, ab);

      lShX = THREE.MathUtils.lerp(lShX, -1.34 - pitchBias * 0.62 - recoilUp * 0.7, ab);
      lElbX = THREE.MathUtils.lerp(lElbX, -0.58, ab);
      lShZ = THREE.MathUtils.lerp(lShZ, -0.38, ab);
    }
  }

  // Reloading Animation (magazine swap at chest)
  if (anim.reloadTimer > 0) {
    const p = 1 - anim.reloadTimer / Math.max(0.1, anim.reloadDuration);
    const dip = Math.sin(p * Math.PI);
    torsoRotX = THREE.MathUtils.lerp(torsoRotX, 0.18 * dip, 0.85);
    rShX = THREE.MathUtils.lerp(rShX, -0.82, 0.9);
    rElbX = THREE.MathUtils.lerp(rElbX, -0.95, 0.9);
    rShZ = 0.32;
    lShX = THREE.MathUtils.lerp(lShX, -0.95 - dip * 0.35, 0.9);
    lElbX = THREE.MathUtils.lerp(lElbX, -1.35 + Math.sin(p * Math.PI * 2) * 0.3, 0.9);
    lShZ = -0.35;
  }

  if (anim.blockBlend > 0.02) {
    const bb = anim.blockBlend;
    lShX = THREE.MathUtils.lerp(lShX, -1.15, bb);
    rShX = THREE.MathUtils.lerp(rShX, -1.15, bb);
    lElbX = THREE.MathUtils.lerp(lElbX, -1.65, bb);
    rElbX = THREE.MathUtils.lerp(rElbX, -1.65, bb);
    lShZ = THREE.MathUtils.lerp(lShZ, 0.25, bb);
    rShZ = THREE.MathUtils.lerp(rShZ, -0.25, bb);
    torsoRotX = THREE.MathUtils.lerp(torsoRotX, 0.12, bb);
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
    rShZ = THREE.MathUtils.lerp(rShZ, -0.85 * windup + 1.25 * cleave, 0.92);
  }

  if (anim.kickTimer > 0) {
    anim.kickTimer = Math.max(0, anim.kickTimer - dt);
    const p = 1 - anim.kickTimer / anim.kickDuration;
    const thrust = p < 0.4 ? Math.sin((p / 0.4) * Math.PI * 0.5) : 1 - (p - 0.4) / 0.6;
    torsoRotX = THREE.MathUtils.lerp(torsoRotX, -0.32, thrust);
    torsoRotY = THREE.MathUtils.lerp(torsoRotY, -0.55, thrust);
    rHipX = THREE.MathUtils.lerp(rHipX, -1.58, thrust);
    rKneeX = THREE.MathUtils.lerp(rKneeX, 0.05, thrust);
    lShX = THREE.MathUtils.lerp(lShX, -0.8, thrust);
    rShX = THREE.MathUtils.lerp(rShX, 0.4, thrust);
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

    if (isLeft) {
      torsoRotY += -0.65 * thrust;
      torsoRotX += 0.18 * thrust;
      lShX = THREE.MathUtils.lerp(lShX, -1.54, thrust);
      lElbX = THREE.MathUtils.lerp(lElbX, -0.08, thrust);
      lShZ = THREE.MathUtils.lerp(lShZ, 0.18, thrust);
      rShX = THREE.MathUtils.lerp(rShX, -0.95, thrust);
      rElbX = THREE.MathUtils.lerp(rElbX, -1.45, thrust);
    } else {
      torsoRotY += (isPower ? 0.88 : 0.65) * thrust;
      torsoRotX += (isPower ? 0.26 : 0.18) * thrust;
      rShX = THREE.MathUtils.lerp(rShX, isPower ? -1.72 : -1.54, thrust);
      rElbX = THREE.MathUtils.lerp(rElbX, isPower ? -0.35 : -0.08, thrust);
      rShZ = THREE.MathUtils.lerp(rShZ, isPower ? -0.35 : -0.18, thrust);
      lShX = THREE.MathUtils.lerp(lShX, -0.95, thrust);
      lElbX = THREE.MathUtils.lerp(lElbX, -1.45, thrust);
    }
  }

  rig.hips.position.y = THREE.MathUtils.lerp(rig.hips.position.y, hipY, dampFactor);
  rig.bodyGroup.rotation.x = bodyRotX;
  rig.bodyGroup.scale.y = 1 - anim.landSquash * 0.14;
  rig.bodyGroup.scale.x = 1 + anim.landSquash * 0.08;
  rig.bodyGroup.scale.z = 1 + anim.landSquash * 0.08;

  rig.torso.rotation.x = THREE.MathUtils.lerp(rig.torso.rotation.x, torsoRotX, dampFactor);
  rig.torso.rotation.y = THREE.MathUtils.lerp(rig.torso.rotation.y, torsoRotY, dampFactor * 1.3);
  rig.head.rotation.x = THREE.MathUtils.lerp(rig.head.rotation.x, headRotX, dampFactor);
  rig.head.rotation.y = THREE.MathUtils.lerp(rig.head.rotation.y, headRotY, dampFactor);

  rig.leftHip.rotation.x = THREE.MathUtils.lerp(rig.leftHip.rotation.x, lHipX, dampFactor);
  rig.rightHip.rotation.x = THREE.MathUtils.lerp(rig.rightHip.rotation.x, rHipX, dampFactor);
  rig.leftKnee.rotation.x = THREE.MathUtils.lerp(rig.leftKnee.rotation.x, lKneeX, dampFactor);
  rig.rightKnee.rotation.x = THREE.MathUtils.lerp(rig.rightKnee.rotation.x, rKneeX, dampFactor);

  rig.leftShoulder.rotation.x = THREE.MathUtils.lerp(rig.leftShoulder.rotation.x, lShX, dampFactor * 1.4);
  rig.rightShoulder.rotation.x = THREE.MathUtils.lerp(rig.rightShoulder.rotation.x, rShX, dampFactor * 1.4);
  rig.leftShoulder.rotation.z = THREE.MathUtils.lerp(rig.leftShoulder.rotation.z, lShZ, dampFactor);
  rig.rightShoulder.rotation.z = THREE.MathUtils.lerp(rig.rightShoulder.rotation.z, rShZ, dampFactor);
  rig.leftElbow.rotation.x = THREE.MathUtils.lerp(rig.leftElbow.rotation.x, lElbX, dampFactor * 1.4);
  rig.rightElbow.rotation.x = THREE.MathUtils.lerp(rig.rightElbow.rotation.x, rElbX, dampFactor * 1.4);
}
