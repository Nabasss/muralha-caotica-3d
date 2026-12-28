import * as THREE from 'three';
import { instantiateModel, type GameAssets } from './assets';
import { ELEMENTS } from './elements';
import type { ElementType } from './types';

export interface BowViewmodelRig {
  root: THREE.Group;
  bowArrowGroup: THREE.Group;
  bowString: THREE.Line;
  setElement: (el: ElementType) => void;
  setSkin: (level: number) => void;
  update: (
    dt: number,
    elapsed: number,
    charge01: number,
    recoil: number,
    walkSpeed01: number,
    swayX: number,
    swayY: number,
    element: ElementType,
    elementLevel?: number
  ) => void;
  getMuzzleWorldPos: (out: THREE.Vector3, mainCamera?: THREE.Camera) => THREE.Vector3;
}

const ARM_SKIN_STYLES: Array<{
  armored: boolean;
  tint: number;
  roughness: number;
  metalness: number;
  emissive: number;
  emissiveIntensity: number;
}> = [
  { armored: false, tint: 0xffffff, roughness: 0.72, metalness: 0.08, emissive: 0x000000, emissiveIntensity: 0 },
  { armored: false, tint: 0xd4c2b2, roughness: 0.56, metalness: 0.24, emissive: 0x000000, emissiveIntensity: 0 },
  { armored: true, tint: 0xdde5ee, roughness: 0.34, metalness: 0.65, emissive: 0x000000, emissiveIntensity: 0 },
  { armored: true, tint: 0xffd766, roughness: 0.26, metalness: 0.78, emissive: 0x3b2600, emissiveIntensity: 0.22 },
  { armored: true, tint: 0xc8f7ff, roughness: 0.24, metalness: 0.64, emissive: 0x167892, emissiveIntensity: 0.42 },
];

function buildFpsArmMesh(
  geo: THREE.BufferGeometry,
  rawMats: THREE.Material[],
  style: (typeof ARM_SKIN_STYLES)[number]
): { mesh: THREE.Mesh; mats: THREE.MeshStandardMaterial[] } {
  const mats: THREE.MeshStandardMaterial[] = [];
  const cloned = rawMats.map((raw) => {
    const m = raw.clone();
    if ((m as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
      const sm = m as THREE.MeshStandardMaterial;
      sm.color.multiply(new THREE.Color(style.tint));
      sm.roughness = style.roughness;
      sm.metalness = style.metalness;
      sm.emissive.setHex(style.emissive);
      sm.emissiveIntensity = style.emissiveIntensity;
      sm.envMapIntensity = 0.72;
      if (sm.map) sm.map.colorSpace = THREE.SRGBColorSpace;
      mats.push(sm);
    }
    return m;
  });
  const mesh = new THREE.Mesh(geo, cloned.length === 1 ? cloned[0] : cloned);
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.frustumCulled = false;
  return { mesh, mats };
}

/**
 * Normalizes any KayKit bow GLTF so its limbs stand vertically along Y,
 * its belly curves forward toward -Z (away from camera), and its height is ~1.18m.
 */
function buildNormalizedBowSkin(template: THREE.Object3D, targetHeight = 1.18, isLegendary = false): THREE.Group {
  const outer = new THREE.Group();
  const model = template.clone(true);
  model.position.set(0, 0, 0);
  model.rotation.set(0, 0, 0);
  model.scale.set(1, 1, 1);

  const rawBox = new THREE.Box3().setFromObject(model);
  const rawSize = new THREE.Vector3();
  rawBox.getSize(rawSize);

  const pivot = new THREE.Group();
  pivot.add(model);

  // Align longest axis vertically along Y
  if (rawSize.z >= rawSize.x && rawSize.z >= rawSize.y) {
    pivot.rotation.x = Math.PI / 2;
  } else if (rawSize.x >= rawSize.y && rawSize.x >= rawSize.z) {
    pivot.rotation.z = Math.PI / 2;
  }
  outer.add(pivot);
  outer.updateMatrixWorld(true);

  // Rotate around Y so the widest curve axis lies along Z and curves toward -Z
  const b1 = new THREE.Box3().setFromObject(outer);
  const s1 = new THREE.Vector3();
  b1.getSize(s1);
  if (s1.x > s1.z) {
    outer.rotation.y = Math.PI / 2;
    outer.updateMatrixWorld(true);
  }
  const b2 = new THREE.Box3().setFromObject(outer);
  const c2 = new THREE.Vector3();
  b2.getCenter(c2);
  if (c2.z > 0.02) {
    outer.rotation.y += Math.PI;
    outer.updateMatrixWorld(true);
  }

  // Scale uniformly to targetHeight and center on grip (origin)
  const finalBox = new THREE.Box3().setFromObject(outer);
  const finalSize = new THREE.Vector3();
  const finalCenter = new THREE.Vector3();
  finalBox.getSize(finalSize);
  finalBox.getCenter(finalCenter);
  const sc = finalSize.y > 0.001 ? targetHeight / finalSize.y : 1;

  const wrapper = new THREE.Group();
  outer.scale.setScalar(sc);
  outer.position.set(-finalCenter.x * sc, -finalCenter.y * sc, -finalCenter.z * sc - 0.14);

  outer.traverse((child) => {
    if ((child as THREE.Mesh).isMesh) {
      const m = child as THREE.Mesh;
      m.castShadow = false;
      m.receiveShadow = false;
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      const next = mats.map((raw) => {
        const cloned = raw.clone();
        if ((cloned as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
          const sm = cloned as THREE.MeshStandardMaterial;
          sm.roughness = isLegendary ? 0.3 : 0.65;
          sm.metalness = isLegendary ? 0.45 : 0.12;
          sm.envMapIntensity = 0.7;
          if (isLegendary) {
            sm.emissive.setHex(0x1b6f8a);
            sm.emissiveIntensity = 0.38;
          }
          if (sm.map) sm.map.colorSpace = THREE.SRGBColorSpace;
        }
        return cloned;
      });
      m.material = Array.isArray(m.material) ? next : next[0];
    }
  });

  wrapper.add(outer);

  if (isLegendary) {
    const runeMat = new THREE.MeshBasicMaterial({ color: 0x62f2f5 });
    const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.055, 0), runeMat);
    gem.position.set(0, 0, -0.28);
    wrapper.add(gem);
  }
  return wrapper;
}

/**
 * First-person evolutionary KayKit Bow viewmodel featuring 5 distinct GLTF skins,
 * both stylized KayKit arms (Ranger leather → Knight armored/gold/runic) gripping the bow
 * and pulling the string/arrow, rendered on a dedicated depth-cleared viewmodelCamera so it NEVER clips the parapet!
 */
export function createBowViewmodel(viewmodelCamera: THREE.PerspectiveCamera, assets: GameAssets): BowViewmodelRig {
  const root = new THREE.Group();
  root.position.set(0.28, -0.32, -0.84);
  root.scale.setScalar(0.74);
  viewmodelCamera.add(root);

  const bowGroup = new THREE.Group();
  const skins: THREE.Group[] = [
    buildNormalizedBowSkin(assets.models.bowSkin1, 1.18, false),
    buildNormalizedBowSkin(assets.models.bowSkin2, 1.22, false),
    buildNormalizedBowSkin(assets.models.bowSkin3, 1.24, false),
    buildNormalizedBowSkin(assets.models.bowSkin4, 1.26, false),
    buildNormalizedBowSkin(assets.models.bowSkin5, 1.28, true),
  ];
  skins.forEach((s, i) => {
    s.visible = i === 0;
    bowGroup.add(s);
  });

  // Dual stylized KayKit FPS arms matched to each bow skin evolution
  const leftArmHolder = new THREE.Group();
  leftArmHolder.position.set(-0.02, -0.04, -0.14);
  leftArmHolder.rotation.set(0.44, -0.88, 0.24);
  bowGroup.add(leftArmHolder);

  const rightArmHolder = new THREE.Group();
  rightArmHolder.position.set(0.03, -0.04, 0.14);
  rightArmHolder.rotation.set(0.42, 0.82, -0.22);
  bowGroup.add(rightArmHolder);

  const leftArmSkins: THREE.Mesh[] = [];
  const rightArmSkins: THREE.Mesh[] = [];
  for (let i = 0; i < ARM_SKIN_STYLES.length; i++) {
    const style = ARM_SKIN_STYLES[i];
    const tplL = style.armored ? assets.fpsArms.knightL : assets.fpsArms.rangerL;
    const tplR = style.armored ? assets.fpsArms.knightR : assets.fpsArms.rangerR;
    const armL = buildFpsArmMesh(tplL.geometry, tplL.materials, style);
    const armR = buildFpsArmMesh(tplR.geometry, tplR.materials, style);
    armL.mesh.scale.setScalar(0.95);
    armR.mesh.scale.setScalar(0.92);
    armL.mesh.visible = i === 0;
    armR.mesh.visible = i === 0;
    leftArmHolder.add(armL.mesh);
    rightArmHolder.add(armR.mesh);
    leftArmSkins.push(armL.mesh);
    rightArmSkins.push(armR.mesh);
  }

  // Dynamic tension string visible while drawing back
  const stringGeo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(0, 0.54, 0.02),
    new THREE.Vector3(0, 0, 0.02),
    new THREE.Vector3(0, -0.54, 0.02),
  ]);
  const bowString = new THREE.Line(
    stringGeo,
    new THREE.LineBasicMaterial({ color: 0xf7eed8, transparent: true, opacity: 0.78 })
  );
  bowString.visible = false;
  bowGroup.add(bowString);

  // Knocked real KayKit arrow rotated PI around Y so arrowhead points STRAIGHT FORWARD (-Z) toward the bridge!
  const bowArrowGroup = new THREE.Group();
  const knockedArrow = instantiateModel(assets.models.arrowA, {
    targetWidth: 0.88,
    centerXZ: true,
    castShadow: false,
    receiveShadow: false,
    roughness: 0.6,
  });
  knockedArrow.rotation.y = Math.PI;
  knockedArrow.position.set(0, -0.02, -0.26);
  bowArrowGroup.add(knockedArrow);

  const tipGroup = new THREE.Group();
  tipGroup.position.set(0, 0.0, -0.68);
  tipGroup.rotation.x = -Math.PI / 2;

  const fireFlame = new THREE.Group();
  const f1 = new THREE.Mesh(
    new THREE.IcosahedronGeometry(0.072, 1),
    new THREE.MeshBasicMaterial({ color: 0xff621a, transparent: true, opacity: 0.9 })
  );
  f1.scale.set(0.85, 1.45, 0.85);
  f1.position.y = 0.04;
  const f2 = new THREE.Mesh(
    new THREE.IcosahedronGeometry(0.046, 0),
    new THREE.MeshBasicMaterial({ color: 0xffe46b })
  );
  f2.position.y = 0.02;
  fireFlame.add(f1, f2);
  tipGroup.add(fireFlame);

  const poisonDrop = new THREE.Mesh(
    new THREE.SphereGeometry(0.068, 10, 10),
    new THREE.MeshBasicMaterial({ color: 0x6ef52f, transparent: true, opacity: 0.88 })
  );
  const drip = new THREE.Mesh(
    new THREE.SphereGeometry(0.024, 6, 6),
    new THREE.MeshBasicMaterial({ color: 0xbfff40 })
  );
  drip.position.set(0.015, -0.08, 0);
  poisonDrop.add(drip);
  tipGroup.add(poisonDrop);

  const windRings = new THREE.Group();
  for (let i = 0; i < 2; i++) {
    const r = new THREE.Mesh(
      new THREE.TorusGeometry(0.082 + i * 0.028, 0.012, 6, 18),
      new THREE.MeshBasicMaterial({ color: 0x8ef9ff, transparent: true, opacity: 0.78 })
    );
    r.rotation.x = Math.PI / 2 + i * 0.7;
    r.rotation.y = i * 1.1;
    windRings.add(r);
  }
  tipGroup.add(windRings);

  const waterBlob = new THREE.Mesh(
    new THREE.IcosahedronGeometry(0.068, 1),
    new THREE.MeshStandardMaterial({
      color: 0x24a0ff,
      emissive: 0x0a64c2,
      emissiveIntensity: 0.65,
      roughness: 0.14,
      transparent: true,
      opacity: 0.86,
    })
  );
  tipGroup.add(waterBlob);

  bowArrowGroup.add(tipGroup);
  bowGroup.add(bowArrowGroup);
  bowGroup.rotation.set(0.02, 0.06, -0.09);
  root.add(bowGroup);

  const muzzleRef = new THREE.Object3D();
  muzzleRef.position.set(0, 0.0, -0.72);
  root.add(muzzleRef);

  const applySkin = (level: number) => {
    const idx = level <= 1 ? 0 : Math.min(4, level - 1);
    skins.forEach((s, i) => {
      s.visible = i === idx;
    });
    leftArmSkins.forEach((a, i) => {
      a.visible = i === idx;
    });
    rightArmSkins.forEach((a, i) => {
      a.visible = i === idx;
    });
  };

  const applyElement = (el: ElementType, elapsed: number, elLevel = 1) => {
    fireFlame.visible = el === 'fire';
    poisonDrop.visible = el === 'poison';
    windRings.visible = el === 'wind';
    waterBlob.visible = el === 'water';

    const lvScale = 0.92 + Math.max(0, elLevel - 1) * 0.11;
    if (el === 'fire') {
      const s = (0.9 + Math.sin(elapsed * 22) * 0.2) * lvScale;
      fireFlame.scale.set(s, (0.9 + Math.cos(elapsed * 28) * 0.22) * lvScale, s);
    } else if (el === 'poison') {
      poisonDrop.scale.setScalar((0.92 + Math.sin(elapsed * 9) * 0.14) * lvScale);
      drip.position.y = -0.04 - ((elapsed * 0.45) % 0.12);
    } else if (el === 'wind') {
      windRings.scale.setScalar(lvScale);
      windRings.rotation.y = elapsed * 8;
      windRings.rotation.z = elapsed * 5;
    } else if (el === 'water') {
      waterBlob.scale.set(
        (1 + Math.sin(elapsed * 8) * 0.12) * lvScale,
        (1 - Math.sin(elapsed * 8) * 0.1) * lvScale,
        (1 + Math.cos(elapsed * 7) * 0.1) * lvScale
      );
    }
  };

  const tmpLocal = new THREE.Vector3();

  return {
    root,
    bowArrowGroup,
    bowString,
    setElement(el: ElementType) {
      applyElement(el, performance.now() * 0.001, 1);
    },
    setSkin(level: number) {
      applySkin(level);
    },
    update(dt, elapsed, charge01, recoil, walkSpeed01, swayX, swayY, element, elementLevel = 1) {
      applyElement(element, elapsed, elementLevel);

      const breatheY = Math.sin(elapsed * 1.9) * 0.006;
      const bobX = Math.sin(elapsed * 8.5) * 0.018 * walkSpeed01;
      const bobY = Math.abs(Math.cos(elapsed * 8.5)) * 0.022 * walkSpeed01;
      const tremorAmt = charge01 > 0.82 ? ((charge01 - 0.82) / 0.18) * 0.0075 : 0;
      const tremX = tremorAmt > 0 ? Math.sin(elapsed * 62) * tremorAmt : 0;
      const tremY = tremorAmt > 0 ? Math.cos(elapsed * 55) * tremorAmt : 0;

      root.position.x = THREE.MathUtils.lerp(
        root.position.x,
        0.28 + bobX + swayX * 0.03 + tremX,
        Math.min(1, dt * 13)
      );
      root.position.y = THREE.MathUtils.lerp(
        root.position.y,
        -0.32 + breatheY + bobY + swayY * 0.026 - recoil * 0.028 + tremY,
        Math.min(1, dt * 13)
      );
      root.position.z = THREE.MathUtils.lerp(
        root.position.z,
        -0.84 + recoil * 0.12 - charge01 * 0.03,
        Math.min(1, dt * 16)
      );

      const pull = charge01 * 0.25;
      bowArrowGroup.position.z = pull;
      bowArrowGroup.position.x = tremX * 0.6;
      bowGroup.rotation.x = 0.02 + charge01 * 0.055;
      bowGroup.rotation.z = -0.09 - charge01 * 0.04;

      // Left arm braces firmly into grip; right arm draws back with arrow nock + release follow-through
      leftArmHolder.position.set(-0.02, -0.04 - charge01 * 0.01, -0.14 - charge01 * 0.015);
      rightArmHolder.position.set(
        0.03 + charge01 * 0.04 + recoil * 0.05 + tremX,
        -0.04 + charge01 * 0.02 + recoil * 0.02 + tremY,
        0.14 + pull + recoil * 0.12
      );
      rightArmHolder.rotation.set(
        0.42 - charge01 * 0.08 + recoil * 0.1,
        0.82 - charge01 * 0.18 + recoil * 0.12,
        -0.22 + recoil * 0.08
      );

      bowString.visible = charge01 > 0.03;
      if (bowString.visible) {
        const sp = bowString.geometry.getAttribute('position') as THREE.BufferAttribute;
        sp.setZ(1, 0.02 + pull);
        sp.needsUpdate = true;
      }
    },
    getMuzzleWorldPos(out: THREE.Vector3, mainCamera?: THREE.Camera) {
      muzzleRef.getWorldPosition(tmpLocal);
      if (mainCamera) {
        viewmodelCamera.worldToLocal(tmpLocal);
        return out.copy(tmpLocal).applyMatrix4(mainCamera.matrixWorld);
      }
      return out.copy(tmpLocal);
    },
  };
}

export function createArrowProjectileMesh(
  assets: GameAssets,
  element: ElementType,
  isCrit = false,
  goldenTrail = false,
  isBallista = false
): THREE.Object3D {
  const cfg = ELEMENTS[element];
  const group = new THREE.Group();
  const key = isBallista ? 'arrowC' : goldenTrail ? 'arrowB' : 'arrowA';
  const arrowObj = instantiateModel(assets.models[key], {
    targetWidth: isBallista ? 2.6 : 1.75,
    centerXZ: true,
    castShadow: false,
    receiveShadow: false,
    emissive: goldenTrail || isCrit ? 0xffb703 : undefined,
    emissiveIntensity: goldenTrail || isCrit ? 0.55 : 0,
  });
  arrowObj.rotation.y = Math.PI;
  group.add(arrowObj);

  if (element !== 'physical' || isCrit || goldenTrail) {
    const tipColor = isCrit ? 0xffe84a : cfg.color;
    const glow = new THREE.Mesh(
      new THREE.SphereGeometry(isCrit ? 0.22 : 0.15, 8, 8),
      new THREE.MeshBasicMaterial({ color: tipColor, transparent: true, opacity: isCrit ? 0.72 : 0.48 })
    );
    glow.position.z = -0.82;
    group.add(glow);
  }

  return group;
}
