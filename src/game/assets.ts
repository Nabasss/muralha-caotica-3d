import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { RegularEnemyType } from './types';

export type ModelKey =
  // Dungeon Remastered (modular castle walls, stairs, banners, props)
  | 'wall'
  | 'wallArched'
  | 'wallArchedWindow'
  | 'wallCorner'
  | 'wallDoorway'
  | 'wallGated'
  | 'wallHalf'
  | 'wallPillar'
  | 'column'
  | 'pillarDecorated'
  | 'barrier'
  | 'barrierColumn'
  | 'barrierCorner'
  | 'floorTileLarge'
  | 'floorDirtLarge'
  | 'stairsWide'
  | 'bannerRed'
  | 'bannerBlue'
  | 'bannerYellow'
  | 'bannerGreen'
  | 'bannerShieldRed'
  | 'bannerShieldBlue'
  | 'torchLit'
  | 'torchMounted'
  | 'barrelDecorated'
  | 'barrelStack'
  | 'cratesStacked'
  | 'boxLarge'
  | 'bench'
  | 'tableWar'
  | 'shelfLarge'
  | 'bottleGreen'
  | 'bottleBrown'
  | 'swordShieldGold'
  | 'chestGold'
  | 'coin'
  | 'coinStackLarge'
  // Medieval Hexagon (towers, buildings, mountains, hills, clouds, props)
  | 'towerABlue'
  | 'towerBBlue'
  | 'castleBlue'
  | 'barracksBlue'
  | 'wellBlue'
  | 'towerARed'
  | 'towerBRed'
  | 'castleRed'
  | 'blacksmithRed'
  | 'towerBYellow'
  | 'archeryRangeGreen'
  | 'bridgeA'
  | 'bridgeB'
  | 'fenceStone'
  | 'fenceWood'
  | 'mountainA'
  | 'mountainB'
  | 'mountainC'
  | 'hillsA'
  | 'hillsB'
  | 'hillsC'
  | 'cloudBig'
  | 'cloudSmall'
  | 'waterlily'
  | 'target'
  | 'weaponRack'
  | 'bucketArrows'
  | 'haybale'
  | 'tent'
  | 'flagRed'
  | 'flagBlue'
  | 'flagYellow'
  | 'flagGreen'
  | 'wheelbarrow'
  // Forest Nature Pack (trees, bushes, rocks, hills)
  | 'tree1'
  | 'tree2'
  | 'tree3'
  | 'tree4'
  | 'tree5'
  | 'bush1'
  | 'bush2'
  | 'bush3'
  | 'rock1'
  | 'rock2'
  | 'rock3'
  | 'rock4'
  | 'hill12'
  | 'hill8'
  // Weapons (5 bows + arrows + NPC weapons)
  | 'bowSkin1'
  | 'bowSkin2'
  | 'bowSkin3'
  | 'bowSkin4'
  | 'bowSkin5'
  | 'arrowA'
  | 'arrowB'
  | 'arrowC'
  | 'halberd'
  | 'swordA'
  | 'hammerA'
  | 'staffC'
  | 'wandB'
  // Extra Props
  | 'anvil'
  | 'grindstone'
  | 'map'
  | 'crossbow2H'
  | 'potionGreen'
  | 'potionBlue'
  | 'potionOrange'
  | 'potionRed'
  | 'quiver'
  | 'cauldron'
  | 'throne'
  | 'bellDecorated'
  | 'dummy'
  | 'crypt'
  | 'archGate'
  | 'shrine'
  | 'benchDecorated'
  | 'lanternStanding'
  | 'rugRed';

export type CharacterKey =
  | 'knight'
  | 'ranger'
  | 'barbarian'
  | 'mage'
  | 'paladin'
  | 'orcRaider'
  | 'tiefling'
  | 'skeletonWarrior'
  | 'necromancer'
  | 'vampire'
  | 'orcBrute'
  | 'blackKnight'
  | 'frostGolem'
  | 'monstrosity';

const MODEL_PATHS: Record<ModelKey, string> = {
  wall: 'models/dungeon/wall.gltf',
  wallArched: 'models/dungeon/wall_arched.gltf',
  wallArchedWindow: 'models/dungeon/wall_archedwindow_open.gltf',
  wallCorner: 'models/dungeon/wall_corner.gltf',
  wallDoorway: 'models/dungeon/wall_doorway.gltf',
  wallGated: 'models/dungeon/wall_gated.gltf',
  wallHalf: 'models/dungeon/wall_half.gltf',
  wallPillar: 'models/dungeon/wall_pillar.gltf',
  column: 'models/dungeon/column.gltf',
  pillarDecorated: 'models/dungeon/pillar_decorated.gltf',
  barrier: 'models/dungeon/barrier.gltf',
  barrierColumn: 'models/dungeon/barrier_column.gltf',
  barrierCorner: 'models/dungeon/barrier_corner.gltf',
  floorTileLarge: 'models/dungeon/floor_tile_large.gltf',
  floorDirtLarge: 'models/dungeon/floor_dirt_large.gltf',
  stairsWide: 'models/dungeon/stairs_wide.gltf',
  bannerRed: 'models/dungeon/banner_patternA_red.gltf',
  bannerBlue: 'models/dungeon/banner_patternA_blue.gltf',
  bannerYellow: 'models/dungeon/banner_patternA_yellow.gltf',
  bannerGreen: 'models/dungeon/banner_patternB_green.gltf',
  bannerShieldRed: 'models/dungeon/banner_shield_red.gltf',
  bannerShieldBlue: 'models/dungeon/banner_shield_blue.gltf',
  torchLit: 'models/dungeon/torch_lit.gltf',
  torchMounted: 'models/dungeon/torch_mounted.gltf',
  barrelDecorated: 'models/dungeon/barrel_large_decorated.gltf',
  barrelStack: 'models/dungeon/barrel_small_stack.gltf',
  cratesStacked: 'models/dungeon/crates_stacked.gltf',
  boxLarge: 'models/dungeon/box_large.gltf',
  bench: 'models/dungeon/bench.gltf',
  tableWar: 'models/dungeon/table_long_tablecloth_decorated_A.gltf',
  shelfLarge: 'models/dungeon/shelf_large.gltf',
  bottleGreen: 'models/dungeon/bottle_A_green.gltf',
  bottleBrown: 'models/dungeon/bottle_B_brown.gltf',
  swordShieldGold: 'models/dungeon/sword_shield_gold.gltf',
  chestGold: 'models/dungeon/chest_gold.gltf',
  coin: 'models/dungeon/coin.gltf',
  coinStackLarge: 'models/dungeon/coin_stack_large.gltf',

  towerABlue: 'models/medieval/building_tower_A_blue.gltf',
  towerBBlue: 'models/medieval/building_tower_B_blue.gltf',
  castleBlue: 'models/medieval/building_castle_blue.gltf',
  barracksBlue: 'models/medieval/building_barracks_blue.gltf',
  wellBlue: 'models/medieval/building_well_blue.gltf',
  towerARed: 'models/medieval/building_tower_A_red.gltf',
  towerBRed: 'models/medieval/building_tower_B_red.gltf',
  castleRed: 'models/medieval/building_castle_red.gltf',
  blacksmithRed: 'models/medieval/building_blacksmith_red.gltf',
  towerBYellow: 'models/medieval/building_tower_B_yellow.gltf',
  archeryRangeGreen: 'models/medieval/building_archeryrange_green.gltf',
  bridgeA: 'models/medieval/building_bridge_A.gltf',
  bridgeB: 'models/medieval/building_bridge_B.gltf',
  fenceStone: 'models/medieval/fence_stone_straight.gltf',
  fenceWood: 'models/medieval/fence_wood_straight.gltf',
  mountainA: 'models/medieval/mountain_A_grass_trees.gltf',
  mountainB: 'models/medieval/mountain_B_grass_trees.gltf',
  mountainC: 'models/medieval/mountain_C_grass_trees.gltf',
  hillsA: 'models/medieval/hills_A_trees.gltf',
  hillsB: 'models/medieval/hills_B_trees.gltf',
  hillsC: 'models/medieval/hills_C_trees.gltf',
  cloudBig: 'models/medieval/cloud_big.gltf',
  cloudSmall: 'models/medieval/cloud_small.gltf',
  waterlily: 'models/medieval/waterlily_A.gltf',
  target: 'models/medieval/target.gltf',
  weaponRack: 'models/medieval/weaponrack.gltf',
  bucketArrows: 'models/medieval/bucket_arrows.gltf',
  haybale: 'models/medieval/haybale.gltf',
  tent: 'models/medieval/tent.gltf',
  flagRed: 'models/medieval/flag_red.gltf',
  flagBlue: 'models/medieval/flag_blue.gltf',
  flagYellow: 'models/medieval/flag_yellow.gltf',
  flagGreen: 'models/medieval/flag_green.gltf',
  wheelbarrow: 'models/medieval/wheelbarrow.gltf',

  tree1: 'models/forest/Tree_1_A_Color1.gltf',
  tree2: 'models/forest/Tree_2_A_Color1.gltf',
  tree3: 'models/forest/Tree_3_A_Color1.gltf',
  tree4: 'models/forest/Tree_4_A_Color1.gltf',
  tree5: 'models/forest/Tree_5_A_Color1.gltf',
  bush1: 'models/forest/Bush_1_A_Color1.gltf',
  bush2: 'models/forest/Bush_2_A_Color1.gltf',
  bush3: 'models/forest/Bush_3_A_Color1.gltf',
  rock1: 'models/forest/Rock_1_A_Color1.gltf',
  rock2: 'models/forest/Rock_2_A_Color1.gltf',
  rock3: 'models/forest/Rock_3_A_Color1.gltf',
  rock4: 'models/forest/Rock_4_A_Color1.gltf',
  hill12: 'models/forest/Hill_12x12x4_Color1.gltf',
  hill8: 'models/forest/Hill_8x8x4_Color1.gltf',

  bowSkin1: 'models/props/adv/bow_withString.gltf',
  bowSkin2: 'models/weapons/bow_A_withString.gltf',
  bowSkin3: 'models/weapons/bow_B_withString.gltf',
  bowSkin4: 'models/weapons/bow_C_withString.gltf',
  bowSkin5: 'models/props/plantbow/PlantWarrior_Bow_withString.gltf',
  arrowA: 'models/weapons/arrow_A.gltf',
  arrowB: 'models/weapons/arrow_B.gltf',
  arrowC: 'models/weapons/arrow_C.gltf',
  halberd: 'models/weapons/halberd.gltf',
  swordA: 'models/weapons/sword_A.gltf',
  hammerA: 'models/weapons/hammer_A.gltf',
  staffC: 'models/weapons/staff_C.gltf',
  wandB: 'models/weapons/wand_B.gltf',

  anvil: 'models/props/tools/anvil.gltf',
  grindstone: 'models/props/tools/grindstone.gltf',
  map: 'models/props/tools/map.gltf',
  crossbow2H: 'models/props/adv/crossbow_2handed.gltf',
  potionGreen: 'models/props/adv/potion_huge_green.gltf',
  potionBlue: 'models/props/adv/potion_huge_blue.gltf',
  potionOrange: 'models/props/adv/potion_huge_orange.gltf',
  potionRed: 'models/props/adv/potion_huge_red.gltf',
  quiver: 'models/props/adv/quiver.gltf',
  cauldron: 'models/props/witch/Cauldron.gltf',
  throne: 'models/props/vampire/Vampire_Throne.gltf',
  bellDecorated: 'models/props/holiday/bell_decorated.gltf',
  dummy: 'models/props/proto/Dummy.glb',
  crypt: 'models/props/halloween/crypt.gltf',
  archGate: 'models/props/halloween/arch_gate.gltf',
  shrine: 'models/props/halloween/shrine.gltf',
  benchDecorated: 'models/props/halloween/bench_decorated.gltf',
  lanternStanding: 'models/props/halloween/lantern_standing.gltf',
  rugRed: 'models/props/furniture/rug_rectangle_A.gltf',
};

const CHARACTER_PATHS: Record<CharacterKey, string> = {
  knight: 'models/characters/Knight.glb',
  ranger: 'models/characters/Ranger.glb',
  barbarian: 'models/characters/Barbarian.glb',
  mage: 'models/characters/Mage.glb',
  paladin: 'models/characters/Paladin.glb',
  orcRaider: 'models/characters/OrcRaider.glb',
  tiefling: 'models/characters/Tiefling.glb',
  skeletonWarrior: 'models/characters/Skeleton_Warrior.glb',
  necromancer: 'models/characters/Necromancer.glb',
  vampire: 'models/characters/Vampire.glb',
  orcBrute: 'models/characters/OrcBrute.glb',
  blackKnight: 'models/characters/BlackKnight.glb',
  frostGolem: 'models/characters/FrostGolem.glb',
  monstrosity: 'models/characters/Monstrosity.glb',
};

const RIG_PATHS = [
  'models/characters/Rig_Medium_General.glb',
  'models/characters/Rig_Medium_MovementBasic.glb',
  'models/characters/Rig_Medium_CombatMelee.glb',
  'models/characters/Rig_Large_General.glb',
  'models/characters/Rig_Large_MovementBasic.glb',
] as const;

export interface InstancedPart {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
}

export interface ArticulatedPartData {
  geometry: THREE.BufferGeometry;
  materials: THREE.Material[];
  pivot: THREE.Vector3;
}

export interface ArticulatedEnemyTemplate {
  torso: ArticulatedPartData;
  armL: ArticulatedPartData;
  armR: ArticulatedPartData;
  legL: ArticulatedPartData;
  legR: ArticulatedPartData;
}

export interface FpsArmData {
  geometry: THREE.BufferGeometry;
  materials: THREE.Material[];
}

export interface FpsArmsTemplate {
  rangerL: FpsArmData;
  rangerR: FpsArmData;
  knightL: FpsArmData;
  knightR: FpsArmData;
}

export interface GameAssets {
  models: Record<ModelKey, THREE.Group>;
  characters: Record<CharacterKey, THREE.Group>;
  mediumAnims: THREE.AnimationClip[];
  largeAnims: THREE.AnimationClip[];
  articulatedEnemies: Record<RegularEnemyType, ArticulatedEnemyTemplate>;
  fpsArms: FpsArmsTemplate;
  coinParts: InstancedPart[];
}

/**
 * Calibrates KayKit materials to match clean, cozy daylight Too Many Lemons shading
 * without black outlines or overly glossy plastic specular highlights.
 */
export function stylizeObject(
  obj: THREE.Object3D,
  opts?: {
    castShadow?: boolean;
    receiveShadow?: boolean;
    roughness?: number;
    metalness?: number;
    tint?: number;
    emissive?: number;
    emissiveIntensity?: number;
    cloneMaterial?: boolean;
    doubleSide?: boolean;
  }
): void {
  const cast = opts?.castShadow ?? true;
  const receive = opts?.receiveShadow ?? true;
  obj.traverse((child) => {
    if ((child as THREE.Mesh).isMesh) {
      const mesh = child as THREE.Mesh;
      mesh.castShadow = cast;
      mesh.receiveShadow = receive;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const nextMats = mats.map((raw) => {
        const m = opts?.cloneMaterial ? raw.clone() : raw;
        if ((m as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
          const sm = m as THREE.MeshStandardMaterial;
          if (opts?.roughness !== undefined) sm.roughness = opts.roughness;
          else sm.roughness = Math.max(0.68, sm.roughness);
          if (opts?.metalness !== undefined) sm.metalness = opts.metalness;
          else sm.metalness = Math.min(0.18, sm.metalness);
          sm.envMapIntensity = 0.55;
          if (opts?.tint !== undefined) sm.color.multiply(new THREE.Color(opts.tint));
          if (opts?.emissive !== undefined) {
            sm.emissive.setHex(opts.emissive);
            sm.emissiveIntensity = opts.emissiveIntensity ?? 0.35;
          }
          if (opts?.doubleSide) sm.side = THREE.DoubleSide;
          if (sm.map) {
            sm.map.colorSpace = THREE.SRGBColorSpace;
          }
        }
        return m;
      });
      mesh.material = Array.isArray(mesh.material) ? nextMats : nextMats[0];
    }
  });
}

/**
 * Clones a loaded static GLTF/GLB template, scales accurately via Box3, and sits its base cleanly on y = 0.
 */
export function instantiateModel(
  template: THREE.Object3D,
  opts?: {
    targetHeight?: number;
    targetWidth?: number;
    scale?: number | [number, number, number];
    tint?: number;
    emissive?: number;
    emissiveIntensity?: number;
    roughness?: number;
    metalness?: number;
    castShadow?: boolean;
    receiveShadow?: boolean;
    cloneMaterial?: boolean;
    doubleSide?: boolean;
    centerXZ?: boolean;
  }
): THREE.Group {
  const wrapper = new THREE.Group();
  const clone = template.clone(true);
  clone.position.set(0, 0, 0);
  clone.rotation.set(0, 0, 0);
  clone.scale.set(1, 1, 1);
  wrapper.add(clone);
  clone.updateMatrixWorld(true);

  const box = new THREE.Box3().setFromObject(clone);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  if (opts?.targetHeight && size.y > 0.0001) {
    clone.scale.setScalar(opts.targetHeight / size.y);
  } else if (opts?.targetWidth && Math.max(size.x, size.z) > 0.0001) {
    clone.scale.setScalar(opts.targetWidth / Math.max(size.x, size.z));
  } else if (opts?.scale !== undefined) {
    if (Array.isArray(opts.scale)) clone.scale.set(opts.scale[0], opts.scale[1], opts.scale[2]);
    else clone.scale.setScalar(opts.scale);
  }

  clone.updateMatrixWorld(true);
  const sBox = new THREE.Box3().setFromObject(clone);
  const sCenter = new THREE.Vector3();
  sBox.getCenter(sCenter);
  clone.position.y -= sBox.min.y;
  if (opts?.centerXZ) {
    clone.position.x -= sCenter.x;
    clone.position.z -= sCenter.z;
  }

  stylizeObject(clone, {
    castShadow: opts?.castShadow,
    receiveShadow: opts?.receiveShadow,
    roughness: opts?.roughness,
    metalness: opts?.metalness,
    tint: opts?.tint,
    emissive: opts?.emissive,
    emissiveIntensity: opts?.emissiveIntensity,
    cloneMaterial: opts?.cloneMaterial ?? Boolean(opts?.tint !== undefined || opts?.emissive !== undefined),
    doubleSide: opts?.doubleSide,
  });
  return wrapper;
}

/**
 * Extracts flattened BufferGeometry + Material pairs in local model space (grounded at y=0)
 * so KayKit modular scenery & trees render via InstancedMesh in 1–2 draw calls!
 */
export function extractInstancedParts(
  template: THREE.Object3D,
  opts?: {
    targetHeight?: number;
    targetWidth?: number;
    scale?: number;
    roughness?: number;
    metalness?: number;
    doubleSide?: boolean;
  }
): InstancedPart[] {
  const clone = template.clone(true);
  clone.position.set(0, 0, 0);
  clone.rotation.set(0, 0, 0);
  clone.scale.set(1, 1, 1);
  clone.updateMatrixWorld(true);

  const box = new THREE.Box3().setFromObject(clone);
  const size = new THREE.Vector3();
  box.getSize(size);
  let s = opts?.scale ?? 1;
  if (opts?.targetHeight && size.y > 0.0001) s = opts.targetHeight / size.y;
  else if (opts?.targetWidth && Math.max(size.x, size.z) > 0.0001) s = opts.targetWidth / Math.max(size.x, size.z);
  clone.scale.setScalar(s);
  clone.updateMatrixWorld(true);

  const sBox = new THREE.Box3().setFromObject(clone);
  clone.position.y -= sBox.min.y;
  clone.updateMatrixWorld(true);

  const byMat = new Map<THREE.Material, THREE.BufferGeometry[]>();
  clone.traverse((child) => {
    if ((child as THREE.Mesh).isMesh) {
      const m = child as THREE.Mesh;
      const mat = Array.isArray(m.material) ? m.material[0] : m.material;
      const g = m.geometry.clone();
      g.applyMatrix4(m.matrixWorld);
      for (const attrName of Object.keys(g.attributes)) {
        if (attrName !== 'position' && attrName !== 'normal' && attrName !== 'uv') {
          g.deleteAttribute(attrName);
        }
      }
      if (!g.getAttribute('uv')) {
        const cnt = g.getAttribute('position').count;
        g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(cnt * 2), 2));
      }
      ensureIndexed(g);
      g.computeVertexNormals();
      const list = byMat.get(mat);
      if (list) list.push(g);
      else byMat.set(mat, [g]);
    }
  });

  const parts: InstancedPart[] = [];
  for (const [rawMat, geos] of byMat.entries()) {
    const merged = geos.length === 1 ? geos[0] : mergeGeometries(geos, false);
    if (geos.length > 1) geos.forEach((g) => g.dispose());
    if (!merged) continue;
    const mat = rawMat.clone();
    if ((mat as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
      const sm = mat as THREE.MeshStandardMaterial;
      sm.roughness = opts?.roughness ?? Math.max(0.72, sm.roughness);
      sm.metalness = opts?.metalness ?? Math.min(0.15, sm.metalness);
      sm.envMapIntensity = 0.55;
      if (opts?.doubleSide) sm.side = THREE.DoubleSide;
      if (sm.map) sm.map.colorSpace = THREE.SRGBColorSpace;
    }
    parts.push({ geometry: merged, material: mat });
  }
  return parts;
}

function ensureIndexed(geo: THREE.BufferGeometry): void {
  if (geo.index) return;
  const count = geo.getAttribute('position').count;
  const arr = count <= 65535 ? new Uint16Array(count) : new Uint32Array(count);
  for (let i = 0; i < count; i++) arr[i] = i;
  geo.setIndex(new THREE.BufferAttribute(arr, 1));
}

/**
 * Finds a clip by exact or preferred name match inside an animation clip list.
 */
export function findAnimClip(clips: THREE.AnimationClip[], names: string[]): THREE.AnimationClip | null {
  for (const n of names) {
    const exact = clips.find((c) => c.name === n);
    if (exact) return exact;
  }
  for (const n of names) {
    const low = n.toLowerCase();
    const partial = clips.find((c) => c.name.toLowerCase().includes(low));
    if (partial) return partial;
  }
  return clips[0] ?? null;
}

function normalizePartGeometry(rawGeo: THREE.BufferGeometry, mesh: THREE.Mesh, vTmp: THREE.Vector3): THREE.BufferGeometry {
  const geo = rawGeo.clone();
  const posAttr = geo.getAttribute('position') as THREE.BufferAttribute;
  if ((mesh as THREE.SkinnedMesh).isSkinnedMesh) {
    const sk = mesh as THREE.SkinnedMesh;
    for (let i = 0; i < posAttr.count; i++) {
      vTmp.fromBufferAttribute(posAttr, i);
      sk.applyBoneTransform(i, vTmp);
      vTmp.applyMatrix4(sk.matrixWorld);
      posAttr.setXYZ(i, vTmp.x, vTmp.y, vTmp.z);
    }
  } else {
    for (let i = 0; i < posAttr.count; i++) {
      vTmp.fromBufferAttribute(posAttr, i);
      vTmp.applyMatrix4(mesh.matrixWorld);
      posAttr.setXYZ(i, vTmp.x, vTmp.y, vTmp.z);
    }
  }
  posAttr.needsUpdate = true;

  for (const attrName of Object.keys(geo.attributes)) {
    if (attrName !== 'position' && attrName !== 'normal' && attrName !== 'uv') {
      geo.deleteAttribute(attrName);
    }
  }
  if (!geo.getAttribute('uv')) {
    const cnt = geo.getAttribute('position').count;
    geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(cnt * 2), 2));
  }
  ensureIndexed(geo);
  geo.computeVertexNormals();
  return geo;
}

function mergeBucketToPart(
  bucket: Map<number, THREE.BufferGeometry[]>,
  allMats: THREE.Material[]
): { geometry: THREE.BufferGeometry; materials: THREE.Material[] } {
  const perMatGeos: THREE.BufferGeometry[] = [];
  const usedMats: THREE.Material[] = [];
  for (let mi = 0; mi < allMats.length; mi++) {
    const list = bucket.get(mi);
    if (!list || list.length === 0) continue;
    const mergedMat = list.length === 1 ? list[0] : mergeGeometries(list, false)!;
    if (list.length > 1) list.forEach((g) => g.dispose());
    perMatGeos.push(mergedMat);
    usedMats.push(allMats[mi]);
  }
  if (perMatGeos.length === 0) {
    return { geometry: new THREE.BufferGeometry(), materials: [allMats[0] ?? new THREE.MeshStandardMaterial()] };
  }
  const geometry = perMatGeos.length === 1 ? perMatGeos[0] : mergeGeometries(perMatGeos, true)!;
  if (perMatGeos.length > 1) perMatGeos.forEach((g) => g.dispose());
  return { geometry, materials: usedMats };
}

function findBoneWorldPos(root: THREE.Object3D, boneName: string, out: THREE.Vector3): boolean {
  const low = boneName.toLowerCase();
  let found: THREE.Object3D | null = null;
  root.traverse((obj) => {
    if (!found && obj.name.toLowerCase() === low) found = obj;
  });
  if (!found) return false;
  (found as THREE.Object3D).getWorldPosition(out);
  return true;
}

/**
 * Extracts 5 articulated InstancedMesh parts (torso, armL, armR, legL, legR) posed in Idle_A (never T-pose!),
 * scaled uniformly to targetHeight, grounded at y=0, with each limb geometry translated so (0,0,0) IS its shoulder/hip joint!
 */
export function extractArticulatedEnemy(
  charTemplate: THREE.Group,
  idleClip: THREE.AnimationClip | null,
  targetHeight: number,
  opts?: {
    tint?: number;
    emissive?: number;
    emissiveIntensity?: number;
    roughness?: number;
    metalness?: number;
  }
): ArticulatedEnemyTemplate {
  const clone = SkeletonUtils.clone(charTemplate) as THREE.Group;
  clone.position.set(0, 0, 0);
  clone.rotation.set(0, 0, 0);
  clone.scale.set(1, 1, 1);

  const mixer = new THREE.AnimationMixer(clone);
  if (idleClip) {
    const action = mixer.clipAction(idleClip);
    action.play();
    action.time = 0;
    mixer.update(0);
  }
  clone.updateMatrixWorld(true);

  const materials: THREE.Material[] = [];
  const matIndex = new Map<THREE.Material, number>();
  clone.traverse((child) => {
    if ((child as THREE.Mesh).isMesh) {
      const m = child as THREE.Mesh;
      if ((m as THREE.SkinnedMesh).isSkinnedMesh) {
        (m as THREE.SkinnedMesh).skeleton.update();
      }
      const raw = Array.isArray(m.material) ? m.material[0] : m.material;
      if (!matIndex.has(raw)) {
        const clonedMat = raw.clone();
        if ((clonedMat as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
          const sm = clonedMat as THREE.MeshStandardMaterial;
          sm.roughness = opts?.roughness ?? 0.72;
          sm.metalness = opts?.metalness ?? 0.08;
          sm.envMapIntensity = 0.55;
          if (opts?.tint !== undefined) sm.color.multiply(new THREE.Color(opts.tint));
          if (opts?.emissive !== undefined) {
            sm.emissive.setHex(opts.emissive);
            sm.emissiveIntensity = opts.emissiveIntensity ?? 0.25;
          }
          if (sm.map) sm.map.colorSpace = THREE.SRGBColorSpace;
        }
        matIndex.set(raw, materials.length);
        materials.push(clonedMat);
      }
    }
  });

  type Slot = 'torso' | 'armL' | 'armR' | 'legL' | 'legR';
  const buckets: Record<Slot, Map<number, THREE.BufferGeometry[]>> = {
    torso: new Map(),
    armL: new Map(),
    armR: new Map(),
    legL: new Map(),
    legR: new Map(),
  };

  const vTmp = new THREE.Vector3();
  clone.traverse((child) => {
    if (!(child as THREE.Mesh).isMesh) return;
    const mesh = child as THREE.Mesh;
    if (!mesh.visible) return;
    const name = mesh.name.toLowerCase();
    let slot: Slot = 'torso';
    if (name.includes('armleft') || name.includes('shoulderleft')) slot = 'armL';
    else if (name.includes('armright') || name.includes('shoulderright')) slot = 'armR';
    else if (name.includes('legleft')) slot = 'legL';
    else if (name.includes('legright')) slot = 'legR';

    const rawMat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    const mIdx = matIndex.get(rawMat) ?? 0;
    const nonIdx = normalizePartGeometry(mesh.geometry, mesh, vTmp);

    const b = buckets[slot];
    const list = b.get(mIdx);
    if (list) list.push(nonIdx);
    else b.set(mIdx, [nonIdx]);
  });

  const partsRaw: Record<Slot, { geometry: THREE.BufferGeometry; materials: THREE.Material[] }> = {
    torso: mergeBucketToPart(buckets.torso, materials),
    armL: mergeBucketToPart(buckets.armL, materials),
    armR: mergeBucketToPart(buckets.armR, materials),
    legL: mergeBucketToPart(buckets.legL, materials),
    legR: mergeBucketToPart(buckets.legR, materials),
  };

  // Compute global bounds across all 5 parts so scaling & grounding align perfectly
  let minY = Infinity;
  let maxY = -Infinity;
  for (const s of ['torso', 'armL', 'armR', 'legL', 'legR'] as Slot[]) {
    partsRaw[s].geometry.computeBoundingBox();
    const bb = partsRaw[s].geometry.boundingBox;
    if (bb && !bb.isEmpty()) {
      minY = Math.min(minY, bb.min.y);
      maxY = Math.max(maxY, bb.max.y);
    }
  }
  const h = Math.max(0.001, maxY - minY);
  const sc = targetHeight / h;

  const pivots: Record<Slot, THREE.Vector3> = {
    torso: new THREE.Vector3(0, 0, 0),
    armL: new THREE.Vector3(0.21, 0.9, 0),
    armR: new THREE.Vector3(-0.21, 0.9, 0),
    legL: new THREE.Vector3(0.16, 0.48, 0),
    legR: new THREE.Vector3(-0.16, 0.48, 0),
  };
  findBoneWorldPos(clone, 'upperarm.l', pivots.armL);
  findBoneWorldPos(clone, 'upperarm.r', pivots.armR);
  findBoneWorldPos(clone, 'upperleg.l', pivots.legL);
  findBoneWorldPos(clone, 'upperleg.r', pivots.legR);

  // Transform all geometries uniformly & localize limbs to their shoulder/hip pivot
  const finalize = (slot: Slot): ArticulatedPartData => {
    const p = partsRaw[slot];
    const piv = pivots[slot].clone();
    p.geometry.translate(0, -minY, 0);
    p.geometry.scale(sc, sc, sc);
    if (slot !== 'torso') {
      piv.y -= minY;
      piv.multiplyScalar(sc);
      p.geometry.translate(-piv.x, -piv.y, -piv.z);
    } else {
      piv.set(0, 0, 0);
    }
    p.geometry.computeBoundingBox();
    p.geometry.computeBoundingSphere();
    return { geometry: p.geometry, materials: p.materials, pivot: piv };
  };

  return {
    torso: finalize('torso'),
    armL: finalize('armL'),
    armR: finalize('armR'),
    legL: finalize('legL'),
    legR: finalize('legR'),
  };
}

/**
 * Extracts a single stylized KayKit FPS arm (in rest T-pose for straight forearm alignment),
 * rotated so the gripping hand sits at local (0,0,0) and the forearm/upperarm extends cleanly back along +Z.
 */
function extractSingleFpsArm(charTemplate: THREE.Group, side: 'L' | 'R', armLength = 0.72): FpsArmData {
  const clone = SkeletonUtils.clone(charTemplate) as THREE.Group;
  clone.position.set(0, 0, 0);
  clone.rotation.set(0, 0, 0);
  clone.scale.set(1, 1, 1);
  clone.updateMatrixWorld(true);

  const shoulderPos = new THREE.Vector3(side === 'L' ? 0.21 : -0.21, 0.9, 0);
  const handPos = new THREE.Vector3(side === 'L' ? 0.56 : -0.56, 0.9, 0);
  findBoneWorldPos(clone, side === 'L' ? 'upperarm.l' : 'upperarm.r', shoulderPos);
  findBoneWorldPos(clone, side === 'L' ? 'hand.l' : 'hand.r', handPos);

  const materials: THREE.Material[] = [];
  const matIndex = new Map<THREE.Material, number>();
  const bucket = new Map<number, THREE.BufferGeometry[]>();
  const vTmp = new THREE.Vector3();
  const matchToken = side === 'L' ? 'armleft' : 'armright';

  clone.traverse((child) => {
    if (!(child as THREE.Mesh).isMesh) return;
    const mesh = child as THREE.Mesh;
    if (!mesh.name.toLowerCase().includes(matchToken)) return;
    if ((mesh as THREE.SkinnedMesh).isSkinnedMesh) {
      (mesh as THREE.SkinnedMesh).skeleton.update();
    }
    const raw = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    if (!matIndex.has(raw)) {
      const clonedMat = raw.clone();
      if ((clonedMat as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
        const sm = clonedMat as THREE.MeshStandardMaterial;
        sm.roughness = 0.62;
        sm.metalness = 0.16;
        sm.envMapIntensity = 0.68;
        if (sm.map) sm.map.colorSpace = THREE.SRGBColorSpace;
      }
      matIndex.set(raw, materials.length);
      materials.push(clonedMat);
    }
    const mIdx = matIndex.get(raw) ?? 0;
    const nonIdx = normalizePartGeometry(mesh.geometry, mesh, vTmp);
    const list = bucket.get(mIdx);
    if (list) list.push(nonIdx);
    else bucket.set(mIdx, [nonIdx]);
  });

  const merged = mergeBucketToPart(bucket, materials);
  merged.geometry.computeBoundingBox();
  const bb = merged.geometry.boundingBox!;
  const sizeX = Math.max(0.1, bb.max.x - bb.min.x);
  const midY = (bb.min.y + bb.max.y) * 0.5;
  const midZ = (bb.min.z + bb.max.z) * 0.5;

  // Left arm runs from shoulder (~minX) to fist (~maxX); Right arm runs from fist (~minX) to shoulder (~maxX).
  const gripX = side === 'L' ? bb.max.x - sizeX * 0.14 : bb.min.x + sizeX * 0.14;
  const backDir = side === 'L' ? new THREE.Vector3(-1, 0, 0) : new THREE.Vector3(1, 0, 0);
  const alignQ = new THREE.Quaternion().setFromUnitVectors(backDir, new THREE.Vector3(0, 0, 1));
  const sc = armLength / sizeX;

  merged.geometry.translate(-gripX, -midY, -midZ);
  merged.geometry.applyQuaternion(alignQ);
  // Slightly slimmer cross-section so stylized KayKit arms frame the bow elegantly without filling the viewport
  merged.geometry.scale(sc * 0.66, sc * 0.66, sc);
  merged.geometry.computeBoundingBox();
  merged.geometry.computeBoundingSphere();

  return merged;
}

function resolveAssetUrl(path: string): string {
  const rawBase = import.meta.env.BASE_URL || './';
  const normalizedBase = rawBase.endsWith('/') ? rawBase : `${rawBase}/`;
  const baseUrl = new URL(normalizedBase, document.baseURI);
  return new URL(path.replace(/^\/+/, ''), baseUrl).href;
}

/**
 * Loads all KayKit CC0 local GLTF/GLB assets, animation rigs, articulated enemy parts, and FPS bow arms.
 */
export async function loadGameAssets(onProgress?: (pct: number) => void): Promise<GameAssets> {
  const loader = new GLTFLoader();
  const modelKeys = Object.keys(MODEL_PATHS) as ModelKey[];
  const charKeys = Object.keys(CHARACTER_PATHS) as CharacterKey[];
  const total = modelKeys.length + charKeys.length + RIG_PATHS.length;
  let done = 0;
  const tick = () => {
    done++;
    onProgress?.(Math.min(100, Math.round((done / total) * 100)));
  };

  const models = {} as Record<ModelKey, THREE.Group>;
  const characters = {} as Record<CharacterKey, THREE.Group>;
  const mediumAnims: THREE.AnimationClip[] = [];
  const largeAnims: THREE.AnimationClip[] = [];

  const loadOne = (url: string) => {
    const resolvedUrl = resolveAssetUrl(url);
    return new Promise<THREE.Group>((resolve, reject) => {
      loader.load(
        resolvedUrl,
        (gltf) => resolve(gltf.scene),
        undefined,
        (err) => reject(new Error(`Failed to load ${resolvedUrl}: ${String(err)}`))
      );
    });
  };

  const loadRig = (url: string) => {
    const resolvedUrl = resolveAssetUrl(url);
    return new Promise<THREE.AnimationClip[]>((resolve, reject) => {
      loader.load(
        resolvedUrl,
        (gltf) => resolve(gltf.animations),
        undefined,
        (err) => reject(new Error(`Failed to load rig ${resolvedUrl}: ${String(err)}`))
      );
    });
  };

  const modelPromises = modelKeys.map(async (key) => {
    models[key] = await loadOne(MODEL_PATHS[key]);
    tick();
  });
  const charPromises = charKeys.map(async (key) => {
    characters[key] = await loadOne(CHARACTER_PATHS[key]);
    tick();
  });
  const rigPromises = RIG_PATHS.map(async (url) => {
    const clips = await loadRig(url);
    if (url.includes('Rig_Large')) largeAnims.push(...clips);
    else mediumAnims.push(...clips);
    tick();
  });

  await Promise.all([...modelPromises, ...charPromises, ...rigPromises]);

  const idleMed = findAnimClip(mediumAnims, ['Idle_A', 'Idle_B', 'Walking_A']);
  const idleLarge = findAnimClip(largeAnims, ['Idle_A', 'Idle_B', 'Walking_A']);

  // Extract 5 articulated InstancedMesh parts per regular clan (torso, armL, armR, legL, legR) in Idle_A!
  const articulatedEnemies: Record<RegularEnemyType, ArticulatedEnemyTemplate> = {
    goblin: extractArticulatedEnemy(characters.orcRaider, idleMed, 1.85, { tint: 0x99f279, roughness: 0.72 }),
    imp: extractArticulatedEnemy(characters.tiefling, idleMed, 1.95, {
      tint: 0xff6e54,
      emissive: 0x701500,
      emissiveIntensity: 0.35,
      roughness: 0.62,
    }),
    skeleton: extractArticulatedEnemy(characters.skeletonWarrior, idleMed, 2.35, { roughness: 0.72 }),
    shaman: extractArticulatedEnemy(characters.necromancer, idleMed, 2.3, {
      tint: 0xd19eff,
      emissive: 0x2f0b59,
      emissiveIntensity: 0.25,
      roughness: 0.7,
    }),
    gargoyle: extractArticulatedEnemy(characters.vampire, idleMed, 2.45, { tint: 0x9b8db8, roughness: 0.76 }),
    orc: extractArticulatedEnemy(characters.orcBrute, idleLarge ?? idleMed, 3.05, { tint: 0xaad975, roughness: 0.74 }),
    knight: extractArticulatedEnemy(characters.blackKnight, idleMed, 2.65, { roughness: 0.38, metalness: 0.55 }),
  };

  // Extract dual stylized FPS arms from real KayKit Ranger (leather) and Knight (armored gauntlets)
  const fpsArms: FpsArmsTemplate = {
    rangerL: extractSingleFpsArm(characters.ranger, 'L', 0.74),
    rangerR: extractSingleFpsArm(characters.ranger, 'R', 0.72),
    knightL: extractSingleFpsArm(characters.knight, 'L', 0.74),
    knightR: extractSingleFpsArm(characters.knight, 'R', 0.72),
  };

  const coinParts = extractInstancedParts(models.coin, {
    targetWidth: 0.74,
    roughness: 0.22,
    metalness: 0.88,
  });

  return { models, characters, mediumAnims, largeAnims, articulatedEnemies, fpsArms, coinParts };
}
