import * as THREE from 'three';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { findAnimClip, stylizeObject, type GameAssets } from './assets';
import { ELEMENTS } from './elements';
import type { ElementType, RegularEnemyType } from './types';

export interface EnemyBatchMeshes {
  torso: THREE.InstancedMesh;
  armL: THREE.InstancedMesh;
  armR: THREE.InstancedMesh;
  legL: THREE.InstancedMesh;
  legR: THREE.InstancedMesh;
  pivotArmL: THREE.Vector3;
  pivotArmR: THREE.Vector3;
  pivotLegL: THREE.Vector3;
  pivotLegR: THREE.Vector3;
  count: number;
  maxCount: number;
}

function makePartInstanced(
  geo: THREE.BufferGeometry,
  mats: THREE.Material[],
  maxCount: number,
  white: THREE.Color,
  scene: THREE.Scene,
  name?: string
): THREE.InstancedMesh {
  const matArg = mats.length === 1 ? mats[0] : mats;
  const mesh = new THREE.InstancedMesh(geo, matArg, maxCount);
  if (name) mesh.name = name;
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.count = 0;
  for (let i = 0; i < maxCount; i++) {
    mesh.setColorAt(i, white);
  }
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  scene.add(mesh);
  return mesh;
}

/**
 * Lightweight radial contact shadows drawn beneath grounded crowd enemies
 * instead of rasterizing hundreds of articulated rigs into the directional shadow map!
 */
export function createContactShadowMesh(scene: THREE.Scene, maxCount = 260): THREE.InstancedMesh {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 60);
  grad.addColorStop(0, 'rgba(18, 24, 34, 0.72)');
  grad.addColorStop(0.6, 'rgba(18, 24, 34, 0.34)');
  grad.addColorStop(1, 'rgba(18, 24, 34, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);

  const geo = new THREE.PlaneGeometry(1.9, 1.9);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshBasicMaterial({
    map: tex,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
  });
  const mesh = new THREE.InstancedMesh(geo, mat, maxCount);
  mesh.name = 'ContactShadows';
  mesh.frustumCulled = false;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.count = 0;
  scene.add(mesh);
  return mesh;
}

/**
 * Builds 5 articulated InstancedMesh parts (torso, armL, armR, legL, legR) per regular clan
 * using real KayKit GLB characters so ~225+ stylized monsters stride, fidget, and bump limbs at 60 FPS!
 */
export function createEnemyBatches(
  scene: THREE.Scene,
  assets: GameAssets
): Record<RegularEnemyType, EnemyBatchMeshes> {
  const maxCounts: Record<RegularEnemyType, number> = {
    goblin: 260,
    imp: 180,
    skeleton: 160,
    shaman: 120,
    gargoyle: 130,
    orc: 125,
    knight: 115,
  };

  const batches = {} as Record<RegularEnemyType, EnemyBatchMeshes>;
  const white = new THREE.Color(0xffffff);

  for (const type of Object.keys(maxCounts) as RegularEnemyType[]) {
    const tpl = assets.articulatedEnemies[type];
    const maxCount = maxCounts[type];
    const label = `Inimigo_${type}`;

    batches[type] = {
      torso: makePartInstanced(tpl.torso.geometry, tpl.torso.materials, maxCount, white, scene, label),
      armL: makePartInstanced(tpl.armL.geometry, tpl.armL.materials, maxCount, white, scene, label),
      armR: makePartInstanced(tpl.armR.geometry, tpl.armR.materials, maxCount, white, scene, label),
      legL: makePartInstanced(tpl.legL.geometry, tpl.legL.materials, maxCount, white, scene, label),
      legR: makePartInstanced(tpl.legR.geometry, tpl.legR.materials, maxCount, white, scene, label),
      pivotArmL: tpl.armL.pivot.clone(),
      pivotArmR: tpl.armR.pivot.clone(),
      pivotLegL: tpl.legL.pivot.clone(),
      pivotLegR: tpl.legR.pivot.clone(),
      count: 0,
      maxCount,
    };
  }

  return batches;
}

export interface PinataRig {
  group: THREE.Group;
  mixer: THREE.AnimationMixer;
  auraRing?: THREE.Mesh;
  setAuraColor?: (el: ElementType) => void;
}

function buildBossRig(
  scene: THREE.Scene,
  assets: GameAssets,
  charKey: 'frostGolem' | 'monstrosity',
  targetHeight: number,
  auraRadius: number,
  auraColor: number,
  tint?: number
): PinataRig {
  const group = new THREE.Group();
  group.visible = false;

  const model = SkeletonUtils.clone(assets.characters[charKey]) as THREE.Group;
  model.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(model);
  const size = new THREE.Vector3();
  box.getSize(size);
  const sc = size.y > 0.01 ? targetHeight / size.y : 1;
  model.scale.setScalar(sc);
  model.updateMatrixWorld(true);
  const sBox = new THREE.Box3().setFromObject(model);
  model.position.y -= sBox.min.y;
  stylizeObject(model, { roughness: 0.65, metalness: 0.14, tint, cloneMaterial: tint !== undefined });
  group.add(model);

  const mixer = new THREE.AnimationMixer(model);
  const clip = findAnimClip(assets.largeAnims, ['Walking_A', 'Running_A', 'Idle_A']);
  if (clip) {
    mixer.clipAction(clip).play();
  }

  const auraRing = new THREE.Mesh(
    new THREE.TorusGeometry(auraRadius, auraRadius * 0.06, 10, 32),
    new THREE.MeshBasicMaterial({ color: auraColor })
  );
  auraRing.rotation.x = Math.PI / 2;
  auraRing.position.y = 0.7;
  group.add(auraRing);

  scene.add(group);
  return {
    group,
    mixer,
    auraRing,
    setAuraColor(el: ElementType) {
      (auraRing.material as THREE.MeshBasicMaterial).color.setHex(ELEMENTS[el].color);
    },
  };
}

export function createTrollRig(scene: THREE.Scene, assets: GameAssets): PinataRig {
  return buildBossRig(scene, assets, 'frostGolem', 6.8, 3.3, 0xffd43b, 0xbbe0f5);
}

export function createDemonKingRig(scene: THREE.Scene, assets: GameAssets): PinataRig {
  return buildBossRig(scene, assets, 'monstrosity', 10.6, 5.1, ELEMENTS.water.color, 0xff7062);
}
