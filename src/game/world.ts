import * as THREE from 'three';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import {
  extractInstancedParts,
  findAnimClip,
  instantiateModel,
  stylizeObject,
  type GameAssets,
  type InstancedPart,
} from './assets';
import { CLAN_ORDER, CLANS } from './clans';
import type { ClanId, ClanState, StationId } from './types';

export const WALL_TOP_Y = 9.0;
export const WALL_MIN_X = -15.6;
export const WALL_MAX_X = 15.6;
export const WALL_MIN_Z = 0.95;
export const WALL_MAX_Z = 5.9;

export const COURT_MIN_X = -17.8;
export const COURT_MAX_X = 17.8;
export const COURT_MIN_Z = 6.5;
export const COURT_MAX_Z = 38.0;

// Stone Bridge bounds where enemies march and bounce harmlessly
export const PIT_MIN_X = -13.4;
export const PIT_MAX_X = 13.4;
export const PIT_MIN_Z = -78.0;
export const PIT_MAX_Z = -2.1;

export const BALLISTA_POS = new THREE.Vector3(3.4, WALL_TOP_Y + 0.05, 1.15);
export const FOUNTAIN_POS = new THREE.Vector3(0, 0, 22.8);
export const FOUNTAIN_COLLISION_RADIUS = 3.25;

// 6 Physical Courtyard Stations (Throne Hall splits O Rei & Mesa do Mapa de Guerra!)
export const STATION_POSITIONS: Record<StationId, THREE.Vector3> = {
  muralha: new THREE.Vector3(-12.2, 0, 19.5),    // Comandante da Guarda (Esquerda-frente)
  personagem: new THREE.Vector3(12.2, 0, 19.5),  // Treinador (Direita-frente)
  arco: new THREE.Vector3(-12.8, 0, 27.5),       // Ferreiro (Esquerda-fundo)
  elemental: new THREE.Vector3(12.8, 0, 27.5),   // Alquimista (Direita-fundo)
  rei: new THREE.Vector3(-2.3, 0.75, 35.6),      // O Rei no trono (Fundo-centro-esq)
  mapa: new THREE.Vector3(2.6, 0.75, 33.4),      // Mesa do Mapa de Guerra (Fundo-centro-dir)
};

export const STATION_ORDER: StationId[] = [
  'muralha',
  'personagem',
  'arco',
  'elemental',
  'rei',
  'mapa',
];

/**
 * Walkable / enemy width half-span: fixed bridge parapet on [-78, -2], smoothly flaring into amphitheater funnel behind -78.
 */
export function getBridgeHalfWidth(z: number): number {
  if (z >= -78.0) return 13.4;
  const t = Math.min(1, (-78.0 - z) / 36.0);
  return 13.4 + t * 44.0;
}

/**
 * Deterministic valley ground elevation:
 * - Courtyard & flat stone bridge deck (y=0) on z >= -78
 * - Elevated stadium/amphitheater hills behind z < -78 so all 9 camps & marching armies overlook the rampart!
 */
export function getGroundHeight(x: number, z: number): number {
  if (z >= -2.0 && Math.abs(x) <= 22.0) return 0;
  if (z >= -78.0 && z < -2.0 && Math.abs(x) <= 15.2) return 0;

  if (z < -78.0) {
    const backT = Math.min(1.18, (-z - 78.0) / 66.0);
    const amphRise = Math.pow(Math.max(0, backT), 1.18) * 23.0;
    const ax = Math.abs(x);
    const sideBowl = Math.pow(Math.min(1, Math.max(0, (ax - 18.0) / 56.0)), 1.35) * 14.0;
    const ripple = Math.sin(x * 0.06 + z * 0.045) * 0.65 * Math.min(1, backT);
    return amphRise + sideBowl * (0.42 + 0.58 * Math.min(1, backT)) + ripple;
  }

  const ax = Math.abs(x);
  if (ax > 24.0) {
    const slope = Math.min(1, (ax - 24.0) / 36.0);
    return -3.2 + slope * 10.5 + Math.sin(x * 0.08 + z * 0.05) * 1.1 * slope;
  }
  if (ax > 15.2) {
    const t = Math.min(1, (ax - 15.2) / 8.8);
    return -3.2 * Math.sin(t * Math.PI * 0.5);
  }
  return 0;
}

/**
 * Unified walkable floor elevation covering Rampart (y=9), Twin Wide Staircase/Ramps (y=9->0),
 * Courtyard Plaza (y=0), and Salao do Trono 3-step Dais (y=0->0.75).
 */
export function getWalkableFloorHeight(x: number, z: number, currentFeetY: number): number {
  if (z <= 5.95 && currentFeetY >= 6.8) {
    return WALL_TOP_Y;
  }
  const onLeftRamp = x >= -16.4 && x <= -11.4;
  const onRightRamp = x >= 11.4 && x <= 16.4;
  if ((onLeftRamp || onRightRamp) && z >= 5.5 && z <= 15.8) {
    const t = THREE.MathUtils.clamp((z - 5.6) / 10.0, 0, 1);
    const rampY = WALL_TOP_Y * (1 - t);
    if (currentFeetY >= rampY - 1.6 || z >= 14.2) {
      return rampY;
    }
  }
  if (Math.abs(x) <= 6.8 && z >= 30.2 && z <= 38.6) {
    if (z >= 31.8) return 0.75;
    const st = THREE.MathUtils.clamp((z - 30.2) / 1.6, 0, 1);
    return st * 0.75;
  }
  return 0;
}

export interface BallistaRig {
  base: THREE.Group;
  turret: THREE.Group;
  boltMesh: THREE.Object3D;
  ringMesh: THREE.Mesh;
  cooldown: number;
  recoil: number;
  overdriveTimer: number;
  active: boolean;
  x: number;
  y: number;
  z: number;
}

export interface AlliedArcherRig {
  group: THREE.Group;
  body: THREE.Group;
  mixer: THREE.AnimationMixer;
  cooldown: number;
  active: boolean;
  x: number;
  y: number;
  z: number;
}

export interface StationRig {
  stationId: StationId;
  pos: THREE.Vector3;
  baseYaw: number;
  currentYaw: number;
  npcGroup: THREE.Group | null;
  mixer: THREE.AnimationMixer | null;
  beaconGroup: THREE.Group;
  festiveRing: THREE.Mesh;
  festiveHalo: THREE.Mesh;
  sparkTimer: number;
}

interface CampRig {
  clanId: ClanId;
  root: THREE.Group;
  structures: THREE.Group;
  structMats: THREE.MeshStandardMaterial[];
  bannerCloth: THREE.Mesh;
  bannerMat: THREE.MeshStandardMaterial;
  mistDome: THREE.Mesh;
  smokePuffs: PuffParticle[];
  baseY: number;
}

interface PuffParticle {
  mesh: THREE.Mesh;
  origin: THREE.Vector3;
  phase: number;
  speed: number;
  height: number;
  driftX: number;
  baseScale: number;
}

interface SparkItem {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
}

interface WaterDrop {
  mesh: THREE.Mesh;
  angle: number;
  phase: number;
}

export interface WorldRefs {
  group: THREE.Group;
  clouds: THREE.Object3D[];
  flags: THREE.Mesh[];
  clanCamps: Record<ClanId, CampRig>;
  tableFlags: Record<ClanId, { cloth: THREE.Mesh; mat: THREE.MeshStandardMaterial }>;
  stations: Record<StationId, StationRig>;
  ballista: BallistaRig;
  archerRigs: AlliedArcherRig[];
  sunLight: THREE.DirectionalLight;
  update: (
    dt: number,
    elapsed: number,
    clans: Record<ClanId, ClanState>,
    affordable: Record<StationId, boolean>,
    completed: Record<StationId, boolean>,
    playerX: number,
    playerZ: number
  ) => void;
  setAutomations: (archerCount: number, ballistaLevel: number) => void;
}

function makeTransform(
  x: number,
  y: number,
  z: number,
  ry = 0,
  sx = 1,
  sy = sx,
  sz = sx,
  rx = 0,
  rz = 0
): THREE.Matrix4 {
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz));
  m.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(sx, sy, sz));
  return m;
}

function placeInstanced(
  parent: THREE.Object3D,
  parts: InstancedPart[],
  matrices: THREE.Matrix4[],
  castShadow = true,
  receiveShadow = true
): THREE.InstancedMesh[] {
  if (matrices.length === 0) return [];
  const meshes: THREE.InstancedMesh[] = [];
  for (const part of parts) {
    const inst = new THREE.InstancedMesh(part.geometry, part.material, matrices.length);
    inst.castShadow = castShadow;
    inst.receiveShadow = receiveShadow;
    for (let i = 0; i < matrices.length; i++) {
      inst.setMatrixAt(i, matrices[i]);
    }
    inst.instanceMatrix.needsUpdate = true;
    parent.add(inst);
    meshes.push(inst);
  }
  return meshes;
}

function attachToBone(charRoot: THREE.Object3D, boneName: string, prop: THREE.Object3D, rotEuler?: [number, number, number]): void {
  let target: THREE.Object3D | null = null;
  charRoot.traverse((n) => {
    if (!target && n.name === boneName) target = n;
  });
  if (target) {
    if (rotEuler) prop.rotation.set(rotEuler[0], rotEuler[1], rotEuler[2]);
    (target as THREE.Object3D).add(prop);
  }
}

function buildExclamationBeacon(): THREE.Group {
  const g = new THREE.Group();
  const goldMat = new THREE.MeshStandardMaterial({
    color: 0xffd84d,
    metalness: 0.72,
    roughness: 0.24,
    emissive: 0xd9910a,
    emissiveIntensity: 0.65,
  });
  const bar = new THREE.Mesh(new THREE.CapsuleGeometry(0.18, 0.72, 4, 8), goldMat);
  bar.position.y = 0.85;
  g.add(bar);
  const dot = new THREE.Mesh(new THREE.SphereGeometry(0.19, 10, 10), goldMat);
  dot.position.y = 0.08;
  g.add(dot);
  return g;
}

function buildStylizedNpc(
  assets: GameAssets,
  charKey: keyof GameAssets['characters'],
  pos: THREE.Vector3,
  baseYaw: number,
  targetHeight: number,
  clipNames: string[],
  opts?: {
    handProp?: THREE.Object3D;
    handBone?: string;
    handRot?: [number, number, number];
    tint?: number;
    addCrown?: boolean;
  }
): { root: THREE.Group; mixer: THREE.AnimationMixer } {
  const wrapper = new THREE.Group();
  wrapper.position.copy(pos);
  wrapper.rotation.y = baseYaw;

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
  stylizeObject(model, {
    roughness: 0.74,
    metalness: 0.1,
    tint: opts?.tint,
    cloneMaterial: opts?.tint !== undefined,
  });

  if (opts?.handProp) {
    // Compensate parent scale so prop renders at comfortable real-world size
    const inv = 1 / sc;
    opts.handProp.scale.multiplyScalar(inv);
    attachToBone(model, opts.handBone ?? 'handslot.r', opts.handProp, opts.handRot);
  }

  if (opts?.addCrown) {
    let headBone: THREE.Object3D | null = null;
    model.traverse((n) => {
      if (!headBone && n.name === 'head') headBone = n;
    });
    if (headBone) {
      const crownMat = new THREE.MeshStandardMaterial({ color: 0xffd24d, metalness: 0.85, roughness: 0.22, emissive: 0x996b00, emissiveIntensity: 0.3 });
      const crown = new THREE.Group();
      const band = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.065, 6, 14), crownMat);
      band.rotation.x = Math.PI / 2;
      crown.add(band);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const tip = new THREE.Mesh(new THREE.ConeGeometry(0.085, 0.24, 4), crownMat);
        tip.position.set(Math.cos(a) * 0.35, 0.14, Math.sin(a) * 0.35);
        crown.add(tip);
      }
      crown.position.set(0, 1.06, 0);
      crown.scale.setScalar(1.0);
      (headBone as THREE.Object3D).add(crown);
    }
  }

  wrapper.add(model);

  const mixer = new THREE.AnimationMixer(model);
  const clip = findAnimClip(assets.mediumAnims, clipNames);
  if (clip) {
    const act = mixer.clipAction(clip);
    act.play();
  }
  return { root: wrapper, mixer };
}

export function buildWorld(scene: THREE.Scene, assets: GameAssets): WorldRefs {
  const group = new THREE.Group();
  group.name = 'Mundo_Castelo';
  scene.add(group);

  // =========================================================================
  // 1. COZY DAYLIGHT SKY, FOG & LIGHTING (Mirror: Too Many Lemons)
  // =========================================================================
  const skyGeo = new THREE.SphereGeometry(340, 28, 18);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      topColor: { value: new THREE.Color(0x2d82e0) },
      midColor: { value: new THREE.Color(0x6bc5ff) },
      horizonColor: { value: new THREE.Color(0xd6f1ff) },
      sunDir: { value: new THREE.Vector3(0.45, 0.62, -0.64).normalize() },
    },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 topColor;
      uniform vec3 midColor;
      uniform vec3 horizonColor;
      uniform vec3 sunDir;
      varying vec3 vDir;
      void main() {
        float h = clamp(vDir.y, 0.0, 1.0);
        vec3 col = mix(horizonColor, midColor, smoothstep(0.0, 0.28, h));
        col = mix(col, topColor, smoothstep(0.24, 0.9, h));
        float sunDot = dot(normalize(vDir), sunDir);
        col = mix(col, vec3(1.0, 0.96, 0.72), smoothstep(0.96, 0.992, sunDot) * 0.5);
        col = mix(col, vec3(1.0, 0.98, 0.85), step(0.993, sunDot));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const skyMesh = new THREE.Mesh(skyGeo, skyMat);
  skyMesh.name = 'SkyDome';
  group.add(skyMesh);

  scene.background = new THREE.Color(0xc4e8ff);
  scene.fog = new THREE.Fog(0xbde4ff, 118, 295);

  const hemi = new THREE.HemisphereLight(0xa3dcff, 0x7b7599, 0.98);
  scene.add(hemi);

  const sunLight = new THREE.DirectionalLight(0xfff4d6, 1.95);
  sunLight.position.set(48, 76, 28);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(1024, 1024);
  sunLight.shadow.camera.near = 10;
  sunLight.shadow.camera.far = 250;
  const d = 80;
  sunLight.shadow.camera.left = -d;
  sunLight.shadow.camera.right = d;
  sunLight.shadow.camera.top = d;
  sunLight.shadow.camera.bottom = -d;
  sunLight.shadow.bias = -0.0004;
  sunLight.shadow.normalBias = 0.06;
  scene.add(sunLight);

  // Localized cozy PointLights ONLY for forge furnace and alchemist cauldron
  const forgeLight = new THREE.PointLight(0xff9442, 18, 16, 1.7);
  forgeLight.position.set(-12.8, 2.4, 28.0);
  scene.add(forgeLight);
  const brewLight = new THREE.PointLight(0x5ef59b, 14, 14, 1.7);
  brewLight.position.set(12.2, 2.0, 26.8);
  scene.add(brewLight);

  // KayKit 3D drifting clouds
  const clouds: THREE.Object3D[] = [];
  for (let i = 0; i < 12; i++) {
    const cloud = instantiateModel(i % 2 === 0 ? assets.models.cloudBig : assets.models.cloudSmall, {
      targetWidth: i % 2 === 0 ? 24 : 15,
      castShadow: false,
      receiveShadow: false,
      roughness: 0.95,
    });
    cloud.position.set(-150 + i * 28, 48 + (i % 4) * 6, -75 + (i % 5) * 28);
    group.add(cloud);
    clouds.push(cloud);
  }

  // Distance helper from point (x,z) to any camp->bridge funnel segment for warm trail tinting
  const distToTrail = (x: number, z: number): number => {
    if (z > -75) return 999;
    let best = 999;
    for (const id of CLAN_ORDER) {
      const c = CLANS[id];
      const ax = c.campX;
      const az = c.campZ;
      const bx = c.campX * 0.16;
      const bz = -79;
      const vx = bx - ax;
      const vz = bz - az;
      const lenSq = vx * vx + vz * vz;
      const t = lenSq > 0.001 ? THREE.MathUtils.clamp(((x - ax) * vx + (z - az) * vz) / lenSq, 0, 1) : 0;
      const px = ax + vx * t;
      const pz = az + vz * t;
      const dist = Math.hypot(x - px, z - pz);
      if (dist < best) best = dist;
    }
    return best;
  };

  // Stylized clean valley + amphitheater terrain (ZERO stretched photographic textures!)
  const terrainGeo = new THREE.PlaneGeometry(300, 340, 48, 56);
  terrainGeo.rotateX(-Math.PI / 2);
  terrainGeo.translate(0, 0, -56);
  const posAttr = terrainGeo.getAttribute('position') as THREE.BufferAttribute;
  const colArr = new Float32Array(posAttr.count * 3);
  const grassLight = new THREE.Color(0x69c74c);
  const grassMid = new THREE.Color(0x52ad3e);
  const earthTone = new THREE.Color(0x4b8f42);
  const trailColor = new THREE.Color(0xcab48c);
  const ridgeTint = new THREE.Color(0x61996e);
  const tmpCol = new THREE.Color();
  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const z = posAttr.getZ(i);
    const y = getGroundHeight(x, z);
    posAttr.setY(i, Math.abs(y) < 0.01 && z >= -78 ? -0.18 : y);
    const blend = (Math.sin(x * 0.08) * Math.cos(z * 0.08) + 1) * 0.5;
    if (y < -1.0) tmpCol.copy(grassMid).lerp(earthTone, 0.5);
    else tmpCol.copy(grassLight).lerp(grassMid, blend);
    if (z < -82 && y > 6) {
      tmpCol.lerp(ridgeTint, Math.min(0.42, (y - 6) / 30));
    }
    const td = distToTrail(x, z);
    if (td < 4.5) {
      tmpCol.lerp(trailColor, (1 - td / 4.5) * 0.85);
    }
    colArr[i * 3] = tmpCol.r;
    colArr[i * 3 + 1] = tmpCol.g;
    colArr[i * 3 + 2] = tmpCol.b;
  }
  terrainGeo.setAttribute('color', new THREE.BufferAttribute(colArr, 3));
  terrainGeo.computeVertexNormals();
  const terrainMesh = new THREE.Mesh(
    terrainGeo,
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0.0 })
  );
  terrainMesh.name = 'Terreno_Anfiteatro';
  terrainMesh.receiveShadow = true;
  group.add(terrainMesh);

  // =========================================================================
  // 2. MODULAR STONE BRIDGE, MONUMENTAL ARCH, TRAILS, MOUNTAINS & TREES (KAYKIT)
  // =========================================================================
  const floorTileParts = extractInstancedParts(assets.models.floorTileLarge, { scale: 1.0, roughness: 0.85 });
  const dirtTileParts = extractInstancedParts(assets.models.floorDirtLarge, { scale: 1.0, roughness: 0.92 });
  const wallParts = extractInstancedParts(assets.models.wall, { scale: 1.0, roughness: 0.82 });
  const wallArchedParts = extractInstancedParts(assets.models.wallArched, { scale: 1.0, roughness: 0.82 });
  const wallWindowParts = extractInstancedParts(assets.models.wallArchedWindow, { scale: 1.0, roughness: 0.82 });
  const wallPillarParts = extractInstancedParts(assets.models.wallPillar, { scale: 1.0, roughness: 0.82 });
  const wallHalfParts = extractInstancedParts(assets.models.wallHalf, { scale: 1.0, roughness: 0.82 });
  const barrierParts = extractInstancedParts(assets.models.barrier, { scale: 1.0, roughness: 0.82 });
  const barrierColParts = extractInstancedParts(assets.models.barrierColumn, { scale: 1.0, roughness: 0.82 });
  const torchLitParts = extractInstancedParts(assets.models.torchLit, { targetHeight: 1.35, roughness: 0.72 });

  // Modular Stone Bridge deck tiles (x = -12..12 step 4, z = -4..-76 step 4)
  const bridgeTiles: THREE.Matrix4[] = [];
  for (let z = -4; z >= -78; z -= 4) {
    for (let x = -12; x <= 12; x += 4) {
      bridgeTiles.push(makeTransform(x, -0.05, z, 0, 1.01, 1.0, 1.01));
    }
  }
  placeInstanced(group, floorTileParts, bridgeTiles, false, true);

  // Decorative bridge side arches / stone skirts along the gorge
  const bridgeSideMatrices: THREE.Matrix4[] = [];
  const bridgeTorchMatrices: THREE.Matrix4[] = [];
  const bridgePillarMatrices: THREE.Matrix4[] = [];
  for (const sx of [-1, 1]) {
    for (let z = -4; z >= -76; z -= 4) {
      bridgeSideMatrices.push(makeTransform(sx * 14.3, -3.2, z, Math.PI / 2, 1.0, 1.05, 1.0));
      bridgePillarMatrices.push(makeTransform(sx * 14.3, 0.0, z, Math.PI / 2, 1.0, 0.9, 1.0));
      if (Math.abs(z) % 16 === 4) {
        bridgeTorchMatrices.push(makeTransform(sx * 14.1, 1.3, z, 0, 1.2));
      }
    }
  }
  placeInstanced(group, wallHalfParts, bridgeSideMatrices, true, true);
  placeInstanced(group, barrierColParts, bridgePillarMatrices, true, true);
  placeInstanced(group, torchLitParts, bridgeTorchMatrices, false, false);

  // Monumental Twin Pillars & Arch framing the Amphitheater Funnel at z = -78 (eliminates abrupt bridge end!)
  const placeProp = (parent: THREE.Object3D, key: keyof GameAssets['models'], x: number, y: number, z: number, h: number, ry = 0) => {
    const obj = instantiateModel(assets.models[key], { targetHeight: h, centerXZ: true });
    obj.position.set(x, y, z);
    obj.rotation.y = ry;
    parent.add(obj);
    return obj;
  };
  for (const sx of [-1, 1]) {
    placeProp(group, 'towerABlue', sx * 15.6, -1.0, -78.5, 22.0, sx * 0.25);
    placeProp(group, 'column', sx * 11.4, -0.2, -78.5, 12.2, 0);
    placeProp(group, 'bannerRed', sx * 13.0, 5.5, -77.1, 4.8, 0);
    placeProp(group, 'torchLit', sx * 10.6, 4.2, -77.4, 2.2, 0);
  }
  placeProp(group, 'archGate', 0, -0.1, -78.5, 13.5, 0).scale.set(2.35, 1.0, 1.4);

  // Converging access trail stones across the amphitheater slopes from all 9 camps toward z = -78
  const trailMats: THREE.Matrix4[] = [];
  for (const id of CLAN_ORDER) {
    const c = CLANS[id];
    const steps = 6;
    for (let s = 1; s < steps; s++) {
      const t = s / steps;
      const tx = THREE.MathUtils.lerp(c.campX, c.campX * 0.16, t);
      const tz = THREE.MathUtils.lerp(c.campZ, -79.0, t);
      const ty = getGroundHeight(tx, tz);
      const ry = Math.atan2(c.campX * 0.16 - c.campX, -79.0 - c.campZ);
      trailMats.push(makeTransform(tx, ty + 0.04, tz, ry, 1.15, 0.55, 1.15));
    }
  }
  placeInstanced(group, dirtTileParts, trailMats, false, true);

  // Stylized flanking bridges
  for (const sx of [-1, 1]) {
    const br = instantiateModel(assets.models.bridgeA, { targetWidth: 9.5, centerXZ: true });
    br.position.set(sx * 16.5, -2.5, -18);
    br.rotation.y = Math.PI / 2;
    group.add(br);
  }

  // Stylized Mountains & Rolling Hills ringing FAR behind the amphitheater so camps stay unobstructed!
  const mountainTemplates = [assets.models.mountainA, assets.models.mountainB, assets.models.mountainC];
  const hillTemplates = [assets.models.hillsA, assets.models.hillsB, assets.models.hillsC];
  for (let i = 0; i < 16; i++) {
    const ang = (i / 16) * Math.PI * 2;
    const dist = 152 + (i % 3) * 20;
    const mx = Math.sin(ang) * dist;
    const mz = -38 + Math.cos(ang) * dist;
    if (Math.abs(mx) < 34 && mz > -128 && mz < 58) continue;
    const mt = instantiateModel(mountainTemplates[i % mountainTemplates.length], {
      targetHeight: 42 + (i % 4) * 11,
      centerXZ: true,
      castShadow: false,
      receiveShadow: true,
    });
    mt.position.set(mx, Math.max(0, getGroundHeight(mx, mz) - 6.0), mz);
    mt.rotation.y = i * 1.1;
    group.add(mt);
  }
  for (let i = 0; i < 14; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const z = -112 + ((i * 15) % 150);
    const x = side * (66 + (i % 3) * 16);
    const hl = instantiateModel(hillTemplates[i % hillTemplates.length], {
      targetHeight: 16 + (i % 3) * 5,
      centerXZ: true,
      castShadow: false,
      receiveShadow: true,
    });
    hl.position.set(x, getGroundHeight(x, z) - 2.0, z);
    hl.rotation.y = i * 0.9;
    group.add(hl);
  }

  // Forest Nature Pack Instanced Trees framing sides & rear rim (kept clear of camp lanes!)
  const treeKeys: Array<keyof GameAssets['models']> = ['tree1', 'tree2', 'tree3', 'tree4', 'tree5'];
  const treeBuckets: THREE.Matrix4[][] = [[], [], [], [], []];
  for (let i = 0; i < 150; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const z = -138 + ((i * 8.3) % 192);
    const x = side * (25.5 + ((i * 14.7) % 52));
    if (z > -2 && z < 48 && Math.abs(x) < 28) continue;
    if (z < -78 && distToTrail(x, z) < 7.5) continue;
    let nearCamp = false;
    for (const cid of CLAN_ORDER) {
      if (Math.hypot(x - CLANS[cid].campX, z - CLANS[cid].campZ) < 11.5) {
        nearCamp = true;
        break;
      }
    }
    if (nearCamp) continue;
    const y = getGroundHeight(x, z);
    const s = 0.95 + ((i * 17) % 100) / 100 * 0.9;
    treeBuckets[i % 5].push(makeTransform(x, y - 0.15, z, (i * 2.39) % (Math.PI * 2), s));
  }
  treeKeys.forEach((tk, idx) => {
    const parts = extractInstancedParts(assets.models[tk], { targetHeight: 7.5, roughness: 0.86 });
    placeInstanced(group, parts, treeBuckets[idx], false, true);
  });

  // Forest Nature Pack Instanced Rocks
  const rockKeys: Array<keyof GameAssets['models']> = ['rock1', 'rock2', 'rock3', 'rock4'];
  const rockBuckets: THREE.Matrix4[][] = [[], [], [], []];
  for (let i = 0; i < 48; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const z = -128 + ((i * 11.4) % 176);
    const x = side * (17.5 + ((i * 10.7) % 32));
    if (z > -1 && z < 46 && Math.abs(x) < 24) continue;
    if (z < -78 && distToTrail(x, z) < 5.5) continue;
    const y = getGroundHeight(x, z);
    const s = 0.8 + ((i * 13) % 100) / 100 * 1.1;
    rockBuckets[i % 4].push(makeTransform(x, y - 0.1, z, i * 1.4, s));
  }
  rockKeys.forEach((rk, idx) => {
    const parts = extractInstancedParts(assets.models[rk], { targetHeight: 2.2, roughness: 0.88 });
    placeInstanced(group, parts, rockBuckets[idx], false, true);
  });

  // =========================================================================
  // 3. ALL 9 PHYSICAL HORIZON CAMPS (Always Visible!) + LAYER-3 SCENIC ARMY
  // =========================================================================
  const clanCamps = {} as Record<ClanId, CampRig>;
  const buildCampRig = (clanId: ClanId, populate: (s: THREE.Group) => void, smokeHeight = 4.6): CampRig => {
    const def = CLANS[clanId];
    const baseY = getGroundHeight(def.campX, def.campZ);
    const root = new THREE.Group();
    root.position.set(def.campX, baseY, def.campZ);

    const structures = new THREE.Group();
    populate(structures);
    root.add(structures);

    // Clone materials on structures so locked camps dim subtly and active ones glow cleanly!
    const structMats: THREE.MeshStandardMaterial[] = [];
    structures.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        const mesh = child as THREE.Mesh;
        const arr = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        const next = arr.map((raw) => {
          const cl = raw.clone();
          if ((cl as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
            structMats.push(cl as THREE.MeshStandardMaterial);
          }
          return cl;
        });
        mesh.material = Array.isArray(mesh.material) ? next : next[0];
      }
    });

    // Tall clan banner pole + reactive cloth (raised in clan color / lowered white in Truce / dim when locked)
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x5c4632, roughness: 0.85 });
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.22, 11.5, 6), poleMat);
    pole.position.set(0, 5.75, 4.2);
    root.add(pole);

    const clothGeo = new THREE.PlaneGeometry(4.4, 2.3, 5, 1);
    clothGeo.translate(2.2, 0, 0);
    const bannerMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(def.regionColor),
      roughness: 0.72,
      side: THREE.DoubleSide,
    });
    const bannerCloth = new THREE.Mesh(clothGeo, bannerMat);
    bannerCloth.position.set(0, 10.2, 4.2);
    root.add(bannerCloth);

    // Soft translucent mist veil over dormant (0/5) camps
    const mistDome = new THREE.Mesh(
      new THREE.IcosahedronGeometry(clanId === 'demon' ? 14.5 : 8.2, 1),
      new THREE.MeshBasicMaterial({
        color: 0xdbeeff,
        transparent: true,
        opacity: 0.34,
        depthWrite: false,
      })
    );
    mistDome.scale.set(1.2, 0.65, 1.1);
    mistDome.position.set(0, 3.2, 0);
    root.add(mistDome);

    // Rising stylized campfire smoke puffs (only visible when active)
    const smokePuffs: PuffParticle[] = [];
    const smCol = clanId === 'imp' || clanId === 'demon' ? 0x614440 : 0xeff5fb;
    const smMat = new THREE.MeshStandardMaterial({
      color: smCol,
      roughness: 0.95,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
    });
    for (let i = 0; i < 3; i++) {
      const m = new THREE.Mesh(new THREE.IcosahedronGeometry(1.1, 1), smMat);
      root.add(m);
      smokePuffs.push({
        mesh: m,
        origin: new THREE.Vector3((i - 1) * 1.4, smokeHeight, 0.5),
        phase: i * 0.33,
        speed: 0.28,
        height: 8.5,
        driftX: 1.8,
        baseScale: clanId === 'demon' ? 1.8 : 1.05,
      });
    }

    group.add(root);
    return { clanId, root, structures, structMats, bannerCloth, bannerMat, mistDome, smokePuffs, baseY };
  };

  clanCamps.goblin = buildCampRig('goblin', (s) => {
    placeProp(s, 'tent', -3.2, 0, -1.2, 5.4, 0.3);
    placeProp(s, 'tent', 2.8, 0, -2.0, 4.8, -0.4);
    placeProp(s, 'archGate', 0, 0, 2.8, 4.6, 0);
  });
  clanCamps.imp = buildCampRig('imp', (s) => {
    placeProp(s, 'rock3', -3.5, 0, -1.2, 6.8, 0.2);
    placeProp(s, 'shrine', 0, 0, -0.6, 6.2, 0.1);
    placeProp(s, 'rock2', 3.4, 0, -1.5, 5.4, -0.3);
  });
  clanCamps.skeleton = buildCampRig('skeleton', (s) => {
    placeProp(s, 'crypt', 0, 0, -2.0, 8.2, 0);
    placeProp(s, 'archGate', 0, 0, 2.6, 5.8, 0);
  });
  clanCamps.shaman = buildCampRig('shaman', (s) => {
    placeProp(s, 'shrine', 0, 0, -1.2, 7.2, 0);
    placeProp(s, 'cauldron', -2.8, 0, 1.8, 2.9, 0);
    placeProp(s, 'tent', 3.2, 0, 0.2, 4.8, -0.4);
  });
  clanCamps.gargoyle = buildCampRig('gargoyle', (s) => {
    placeProp(s, 'towerBYellow', 0, 0, -1.2, 16.5, 0.25);
    placeProp(s, 'rock4', -4.2, 0, 1.2, 6.0, 0.1);
  }, 11.0);
  clanCamps.orc = buildCampRig('orc', (s) => {
    placeProp(s, 'barracksBlue', -2.4, 0, -1.4, 7.8, 0.2);
    placeProp(s, 'tent', 3.4, 0, -0.2, 6.0, -0.25);
  }, 6.2);
  clanCamps.knight = buildCampRig('knight', (s) => {
    placeProp(s, 'castleBlue', 0, 0, -2.2, 16.5, 0.08);
    placeProp(s, 'flagBlue', -5.0, 0, 2.5, 7.8);
  }, 10.0);
  clanCamps.troll = buildCampRig('troll', (s) => {
    placeProp(s, 'towerBRed', 0, 0, -1.8, 15.5, -0.15);
    placeProp(s, 'rock4', 4.6, 0, 0.8, 8.8, 0.3);
  }, 10.0);
  clanCamps.demon = buildCampRig('demon', (s) => {
    placeProp(s, 'castleRed', 0, 0, -3.5, 29.0, 0);
    placeProp(s, 'archGate', 0, 0, 5.2, 11.0, 0);
  }, 14.5);

  // Layer-3 Scenic Hillside Army (ultra-light 2-triangle stylized warrior silhouette billboard, 80 per clan!)
  const SCENIC_PER_CLAN = 80;
  const scenicTotal = CLAN_ORDER.length * SCENIC_PER_CLAN;
  const impCanvas = document.createElement('canvas');
  impCanvas.width = 128;
  impCanvas.height = 192;
  const ictx = impCanvas.getContext('2d')!;
  const bodyGrad = ictx.createLinearGradient(0, 12, 0, 186);
  bodyGrad.addColorStop(0, '#ffffff');
  bodyGrad.addColorStop(0.55, '#e8ecf2');
  bodyGrad.addColorStop(1, '#aeb7c4');
  ictx.fillStyle = bodyGrad;
  // Spear / banner shaft on right
  ictx.fillRect(98, 14, 7, 168);
  ictx.beginPath();
  ictx.moveTo(105, 16);
  ictx.lineTo(124, 34);
  ictx.lineTo(105, 52);
  ictx.closePath();
  ictx.fill();
  // Round shield on left
  ictx.beginPath();
  ictx.ellipse(28, 116, 17, 26, -0.1, 0, Math.PI * 2);
  ictx.fill();
  // Legs
  ictx.beginPath();
  ictx.roundRect(44, 134, 17, 50, 7);
  ictx.roundRect(67, 134, 17, 50, 7);
  ictx.fill();
  // Broad stylized torso & shoulders
  ictx.beginPath();
  ictx.roundRect(34, 72, 60, 70, 20);
  ictx.fill();
  // Helmeted head + crest
  ictx.beginPath();
  ictx.arc(64, 52, 24, 0, Math.PI * 2);
  ictx.fill();
  ictx.beginPath();
  ictx.moveTo(46, 36);
  ictx.lineTo(64, 14);
  ictx.lineTo(82, 36);
  ictx.closePath();
  ictx.fill();

  const scenicTex = new THREE.CanvasTexture(impCanvas);
  scenicTex.colorSpace = THREE.SRGBColorSpace;
  const scenicGeo = new THREE.PlaneGeometry(1.75, 2.7);
  scenicGeo.translate(0, 1.35, 0);
  const scenicMat = new THREE.MeshStandardMaterial({
    map: scenicTex,
    alphaTest: 0.45,
    roughness: 0.85,
    metalness: 0.04,
    side: THREE.DoubleSide,
  });
  const scenicArmyMesh = new THREE.InstancedMesh(scenicGeo, scenicMat, scenicTotal);
  scenicArmyMesh.castShadow = false;
  scenicArmyMesh.receiveShadow = false;
  scenicArmyMesh.frustumCulled = false;
  scenicArmyMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  scenicArmyMesh.count = 0;

  interface ScenicSlot {
    clanId: ClanId;
    clanIdx: number;
    rankInClan: number; // 0..79
    baseX: number;
    baseY: number;
    baseZ: number;
    ry: number;
    scale: number;
    phase: number;
    color: THREE.Color;
  }
  const scenicSlots: ScenicSlot[] = [];
  const tmpColor = new THREE.Color();
  CLAN_ORDER.forEach((cid, ci) => {
    const def = CLANS[cid];
    const col = new THREE.Color(def.regionColor);
    for (let k = 0; k < SCENIC_PER_CLAN; k++) {
      const spreadT = ((k * 17) % 100) / 100;
      const rowT = (k % 10) / 10;
      const sx = def.campX + (spreadT - 0.5) * 18 + Math.sin(k * 2.1) * 2.2;
      const sz = def.campZ + 4.5 + rowT * 18 + (k % 3) * 1.1;
      const bx = THREE.MathUtils.lerp(sx, def.campX * 0.28, rowT * 0.45);
      const bz = Math.min(-80.5, sz);
      const by = getGroundHeight(bx, bz);
      const ry = Math.atan2(-bx, -20 - bz);
      const sc = def.isPinata ? 1.25 : 0.92 + ((k * 7) % 10) * 0.03;
      scenicSlots.push({
        clanId: cid,
        clanIdx: ci,
        rankInClan: k,
        baseX: bx,
        baseY: by,
        baseZ: bz,
        ry,
        scale: sc,
        phase: k * 0.73 + ci * 1.9,
        color: col,
      });
    }
  });
  group.add(scenicArmyMesh);

  // =========================================================================
  // 4. ENCLOSED MODULAR CASTLE, RAMPART, COLORFUL TOWERS & COURTYARD
  // =========================================================================
  const frontWallMats: THREE.Matrix4[] = [];
  const frontArchMats: THREE.Matrix4[] = [];
  const frontPillarMats: THREE.Matrix4[] = [];
  const rampartTiles: THREE.Matrix4[] = [];
  const barrierMats: THREE.Matrix4[] = [];
  const barrierColMats: THREE.Matrix4[] = [];
  const perimWallMats: THREE.Matrix4[] = [];
  const perimWindowMats: THREE.Matrix4[] = [];

  // Front rampart wall (2 stacked courses -> y=0..8, plus trim -> y=9)
  for (let x = -16; x <= 16; x += 4) {
    if (x === 0) {
      // Center gated entrance
      const gate = instantiateModel(assets.models.wallGated, { scale: [1.1, 1.35, 1.2], centerXZ: true });
      gate.position.set(0, 0, 0.3);
      group.add(gate);
      frontWallMats.push(makeTransform(0, 5.0, 0.3, 0, 1.0, 1.0, 1.2));
    } else {
      frontWallMats.push(makeTransform(x, 0.0, 0.3, 0, 1.0, 1.2, 1.2));
      if (Math.abs(x) === 8) frontArchMats.push(makeTransform(x, 4.6, 0.3, 0, 1.0, 1.1, 1.2));
      else frontWallMats.push(makeTransform(x, 4.6, 0.3, 0, 1.0, 1.1, 1.2));
    }
    // Rear face wall (closed beneath rampart, leaving ramp openings on left/right)
    if (Math.abs(x) < 12) {
      perimWallMats.push(makeTransform(x, 0.0, 5.7, 0, 1.0, 1.2, 1.1));
      perimWallMats.push(makeTransform(x, 4.6, 5.7, 0, 1.0, 1.1, 1.1));
    }
    frontPillarMats.push(makeTransform(x + 2, 0.0, 0.3, 0, 1.0, 2.25, 1.2));
    rampartTiles.push(makeTransform(x, WALL_TOP_Y - 0.1, 2.2, 0, 1.0, 1.0, 1.0));
    rampartTiles.push(makeTransform(x, WALL_TOP_Y - 0.1, 4.6, 0, 1.0, 1.0, 0.85));
    barrierMats.push(makeTransform(x, WALL_TOP_Y, 0.45, 0, 1.0, 1.05, 1.1));
    if (Math.abs(x) % 8 === 0) barrierColMats.push(makeTransform(x, WALL_TOP_Y, 0.45, 0, 1.0, 1.05, 1.1));
  }

  // Interior solid fill slab inside rampart so nothing peeks through gaps
  const rampartCore = new THREE.Mesh(
    new THREE.BoxGeometry(34.0, WALL_TOP_Y - 0.15, 5.2),
    new THREE.MeshStandardMaterial({ color: 0x7c7f88, roughness: 0.9, metalness: 0.02 })
  );
  rampartCore.name = 'Muralha_Principal';
  rampartCore.position.set(0, (WALL_TOP_Y - 0.15) * 0.5, 3.0);
  rampartCore.receiveShadow = true;
  rampartCore.castShadow = true;
  group.add(rampartCore);

  // Enclosed Perimeter Courtyard Walls (West, East, Back — modular KayKit!)
  for (const sx of [-1, 1]) {
    for (let z = 8; z <= 38; z += 4) {
      perimWallMats.push(makeTransform(sx * 18.8, 0.0, z, Math.PI / 2, 1.0, 1.1, 1.1));
      if ((z - 8) % 8 === 4) {
        perimWindowMats.push(makeTransform(sx * 18.8, 4.4, z, Math.PI / 2, 1.0, 1.05, 1.1));
      } else {
        perimWallMats.push(makeTransform(sx * 18.8, 4.4, z, Math.PI / 2, 1.0, 1.05, 1.1));
      }
      barrierMats.push(makeTransform(sx * 18.8, 8.6, z, Math.PI / 2, 1.0, 1.0, 1.1));
    }
  }
  for (let x = -16; x <= 16; x += 4) {
    perimWallMats.push(makeTransform(x, 0.0, 40.2, 0, 1.0, 1.15, 1.1));
    if (Math.abs(x) === 8) perimWindowMats.push(makeTransform(x, 4.5, 40.2, 0, 1.0, 1.08, 1.1));
    else perimWallMats.push(makeTransform(x, 4.5, 40.2, 0, 1.0, 1.08, 1.1));
    barrierMats.push(makeTransform(x, 8.8, 40.2, 0, 1.0, 1.0, 1.1));
  }

  placeInstanced(group, wallParts, [...frontWallMats, ...perimWallMats], true, true);
  placeInstanced(group, wallArchedParts, frontArchMats, true, true);
  placeInstanced(group, wallWindowParts, perimWindowMats, true, true);
  placeInstanced(group, wallPillarParts, frontPillarMats, true, true);
  placeInstanced(group, floorTileParts, rampartTiles, false, true);
  placeInstanced(group, barrierParts, barrierMats, true, true);
  placeInstanced(group, barrierColParts, barrierColMats, true, true);

  // Colorful KayKit Towers & Grand Citadel
  placeProp(group, 'towerABlue', -19.2, 0, 2.8, 25.0, 0.35);
  placeProp(group, 'towerABlue', 19.2, 0, 2.8, 25.0, -0.35);
  placeProp(group, 'towerBRed', -19.5, 0, 21.5, 19.5, Math.PI / 2);
  placeProp(group, 'towerBRed', 19.5, 0, 21.5, 19.5, -Math.PI / 2);
  placeProp(group, 'towerARed', -19.2, 0, 40.0, 26.0, 0.2);
  placeProp(group, 'towerARed', 19.2, 0, 40.0, 26.0, -0.2);
  placeProp(group, 'castleBlue', 0, 0, 49.5, 34.0, 0);

  // Waving flags on front towers
  const flags: THREE.Mesh[] = [];
  for (const sx of [-1, 1]) {
    const fGeo = new THREE.PlaneGeometry(3.4, 1.5, 6, 1);
    fGeo.translate(1.7, 0, 0);
    const fMat = new THREE.MeshStandardMaterial({ color: 0xffc933, roughness: 0.72, side: THREE.DoubleSide });
    const flag = new THREE.Mesh(fGeo, fMat);
    flag.position.set(sx * 19.2, 24.4, 2.8);
    group.add(flag);
    flags.push(flag);
  }

  // Banners & wall torches decorating front rampart + courtyard walls
  const bannerWallMats: Array<[keyof GameAssets['models'], number, number, number, number]> = [
    ['bannerBlue', -12, 5.2, -0.4, Math.PI],
    ['bannerRed', -4, 5.2, -0.4, Math.PI],
    ['bannerRed', 4, 5.2, -0.4, Math.PI],
    ['bannerBlue', 12, 5.2, -0.4, Math.PI],
    ['bannerYellow', -18.0, 4.8, 16, Math.PI / 2],
    ['bannerYellow', 18.0, 4.8, 16, -Math.PI / 2],
    ['bannerRed', -18.0, 4.8, 32, Math.PI / 2],
    ['bannerRed', 18.0, 4.8, 32, -Math.PI / 2],
  ];
  for (const [bk, bx, by, bz, ry] of bannerWallMats) {
    const bn = instantiateModel(assets.models[bk], { targetHeight: 3.8, centerXZ: true });
    bn.position.set(bx, by, bz);
    bn.rotation.y = ry;
    group.add(bn);
  }
  const courtTorches: THREE.Matrix4[] = [
    makeTransform(-11, WALL_TOP_Y + 0.9, 0.5),
    makeTransform(11, WALL_TOP_Y + 0.9, 0.5),
    makeTransform(-11.5, 2.4, 15.6),
    makeTransform(11.5, 2.4, 15.6),
    makeTransform(-17.8, 4.6, 22),
    makeTransform(17.8, 4.6, 22),
  ];
  placeInstanced(group, torchLitParts, courtTorches, false, false);

  // Rampart Grandeza & Balista evolution accents
  const grandShieldsGroup = new THREE.Group();
  const grandFestiveGroup = new THREE.Group();
  for (const sx of [-10, -6, 6, 10]) {
    const sh = instantiateModel(assets.models.swordShieldGold, { targetHeight: 2.2, centerXZ: true });
    sh.position.set(sx, 6.2, -0.35);
    sh.rotation.y = Math.PI;
    grandShieldsGroup.add(sh);
  }
  for (const fx of [-14, -7, 7, 14]) {
    const fg = instantiateModel(assets.models.flagYellow, { targetHeight: 4.5, centerXZ: true });
    fg.position.set(fx, WALL_TOP_Y + 0.9, 0.48);
    grandFestiveGroup.add(fg);
  }
  grandShieldsGroup.visible = false;
  grandFestiveGroup.visible = false;
  group.add(grandShieldsGroup, grandFestiveGroup);

  // Two Wide Modular Stone Staircases/Ramps (Wall z=5.6, y=9 → Courtyard z=15.6, y=0)
  for (const side of [-1, 1]) {
    const st = instantiateModel(assets.models.stairsWide, {
      scale: [0.68, WALL_TOP_Y / 5.1, 2.5],
      centerXZ: true,
    });
    st.position.set(side * 13.9, 0, 10.6);
    st.rotation.y = Math.PI; // descends toward +Z courtyard
    group.add(st);
  }

  // Courtyard Cobblestone Walkways & Central Plaza (modular floorTileLarge)
  const courtTileMats: THREE.Matrix4[] = [];
  for (let z = 12; z <= 32; z += 4) {
    courtTileMats.push(makeTransform(0, 0.02, z, 0, 1.15, 1.0, 1.0));
  }
  for (const pz of [19.5, 27.5]) {
    for (let x = -12; x <= 12; x += 4) {
      courtTileMats.push(makeTransform(x, 0.01, pz, 0, 1.0, 1.0, 0.85));
    }
  }
  for (const sx of [-1, 1]) {
    courtTileMats.push(makeTransform(sx * 13.9, 0.02, 16.5, 0, 1.05, 1.0, 1.0));
  }
  placeInstanced(group, floorTileParts, courtTileMats, false, true);

  // Circular stone apron around Central Fountain
  const plazaDisc = new THREE.Mesh(
    new THREE.CylinderGeometry(8.6, 8.8, 0.14, 32),
    new THREE.MeshStandardMaterial({ color: 0xd0c9b8, roughness: 0.86, metalness: 0.02 })
  );
  plazaDisc.name = 'Praca_Central';
  plazaDisc.position.set(FOUNTAIN_POS.x, 0.04, FOUNTAIN_POS.z);
  plazaDisc.receiveShadow = true;
  group.add(plazaDisc);

  // =========================================================================
  // 5. CENTRAL MEDIEVAL FOUNTAIN (KayKit stone rim, animated blue water & coins)
  // =========================================================================
  const fGroup = new THREE.Group();
  fGroup.name = 'Fonte_Central';
  fGroup.position.copy(FOUNTAIN_POS);
  // Octagonal stone basin built from KayKit barrier pieces
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const seg = instantiateModel(assets.models.barrier, {
      scale: [0.62, 0.92, 0.9],
      centerXZ: true,
    });
    seg.position.set(Math.sin(a) * 2.85, 0, Math.cos(a) * 2.85);
    seg.rotation.y = a;
    fGroup.add(seg);
  }
  // Basin floor & central KayKit spire
  const basinFloor = new THREE.Mesh(
    new THREE.CylinderGeometry(2.7, 2.7, 0.22, 16),
    new THREE.MeshStandardMaterial({ color: 0x5c8fa3, roughness: 0.72 })
  );
  basinFloor.position.y = 0.12;
  fGroup.add(basinFloor);
  placeProp(fGroup, 'pillarDecorated', 0, 0, 0, 2.5);
  placeProp(fGroup, 'column', 0, 1.9, 0, 1.25);

  // Vibrant animated blue water + expanding ripple ring + waterlily
  const fWater = new THREE.Mesh(
    new THREE.CylinderGeometry(2.68, 2.68, 0.08, 24),
    new THREE.MeshStandardMaterial({
      color: 0x2ec4f1,
      roughness: 0.15,
      metalness: 0.1,
      emissive: 0x0e6a94,
      emissiveIntensity: 0.28,
      transparent: true,
      opacity: 0.84,
    })
  );
  fWater.position.y = 0.78;
  fGroup.add(fWater);

  const rippleRing = new THREE.Mesh(
    new THREE.RingGeometry(0.65, 0.82, 24),
    new THREE.MeshBasicMaterial({ color: 0xd8f6ff, transparent: true, opacity: 0.65, side: THREE.DoubleSide })
  );
  rippleRing.rotation.x = -Math.PI / 2;
  rippleRing.position.y = 0.83;
  fGroup.add(rippleRing);

  const lily = instantiateModel(assets.models.waterlily, { targetWidth: 0.75, centerXZ: true });
  lily.position.set(1.4, 0.82, 0.9);
  fGroup.add(lily);

  // Gleaming KayKit gold coins inside fountain basin
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const c = instantiateModel(assets.models.coin, { targetWidth: 0.34, centerXZ: true, roughness: 0.2, metalness: 0.88 });
    c.position.set(Math.cos(a) * (1.2 + (i % 2) * 0.65), 0.76, Math.sin(a) * (1.2 + (i % 2) * 0.65));
    fGroup.add(c);
  }
  const waterDrops: WaterDrop[] = [];
  const dropMat = new THREE.MeshBasicMaterial({ color: 0xbaf0ff, transparent: true, opacity: 0.78 });
  for (let s = 0; s < 4; s++) {
    const angle = (s / 4) * Math.PI * 2 + Math.PI / 4;
    for (let k = 0; k < 4; k++) {
      const dm = new THREE.Mesh(new THREE.SphereGeometry(0.09, 6, 6), dropMat);
      fGroup.add(dm);
      waterDrops.push({ mesh: dm, angle, phase: k * 0.25 + s * 0.1 });
    }
  }
  group.add(fGroup);

  // Corner Medieval Props (KayKit, zero walkway obstruction!)
  placeProp(group, 'barrelDecorated', -16.2, 0, 14.5, 1.35);
  placeProp(group, 'barrelStack', -16.4, 0, 34.4, 1.85, 0.4);
  placeProp(group, 'cratesStacked', 16.3, 0, 14.8, 1.9, -0.3);
  placeProp(group, 'cratesStacked', 16.0, 0, 35.0, 1.7, 0.2);
  placeProp(group, 'haybale', 16.4, 0, 23.2, 1.25, 0.5);
  placeProp(group, 'wheelbarrow', -16.2, 0, 23.8, 1.05, 0.9);
  placeProp(group, 'bucketArrows', -7.2, WALL_TOP_Y, 1.2, 1.1);
  placeProp(group, 'bucketArrows', 7.2, WALL_TOP_Y, 1.2, 1.1);

  for (const [bx, bz, ry] of [
    [-5.8, 17.8, Math.PI * 0.25],
    [5.8, 17.8, -Math.PI * 0.25],
    [-5.8, 27.8, Math.PI * 0.75],
    [5.8, 27.8, -Math.PI * 0.75],
  ]) {
    placeProp(group, 'benchDecorated', bx, 0, bz, 0.95, ry);
  }
  // Courtyard decorative shrubs
  const bushParts = extractInstancedParts(assets.models.bush1, { targetHeight: 1.45, roughness: 0.9 });
  placeInstanced(group, bushParts, [
    makeTransform(-7.8, 0, 12.2, 0.4, 1.0),
    makeTransform(7.8, 0, 12.2, 1.2, 0.95),
    makeTransform(-16.2, 0, 24.8, 2.0, 0.9),
    makeTransform(16.2, 0, 24.8, 0.8, 0.95),
    makeTransform(-9.5, 0, 37.8, 1.5, 1.1),
    makeTransform(9.5, 0, 37.8, 2.5, 1.1),
  ], true, true);

  // =========================================================================
  // 6. 6 OPEN-FRONT COURTYARD STATIONS (Throne Hall split: O Rei & Mapa!)
  // =========================================================================
  const puffs: PuffParticle[] = [];
  const anvilSparks: SparkItem[] = [];
  const sparkGeo = new THREE.OctahedronGeometry(0.08, 0);
  const sparkMat = new THREE.MeshBasicMaterial({ color: 0xffd24d });
  for (let i = 0; i < 12; i++) {
    const sm = new THREE.Mesh(sparkGeo, sparkMat);
    sm.visible = false;
    group.add(sm);
    anvilSparks.push({ mesh: sm, vx: 0, vy: 0, vz: 0, life: 0, maxLife: 0.4 });
  }

  const stations = {} as Record<StationId, StationRig>;
  const makeStation = (
    stationId: StationId,
    pos: THREE.Vector3,
    baseYaw: number,
    built: { root: THREE.Group; mixer: THREE.AnimationMixer } | null,
    ringRadius: number,
    beaconHeightOffset = 4.2
  ): StationRig => {
    if (built) group.add(built.root);
    const beaconGroup = buildExclamationBeacon();
    beaconGroup.position.set(pos.x, pos.y + beaconHeightOffset, pos.z);
    beaconGroup.visible = false;
    group.add(beaconGroup);

    const festiveRing = new THREE.Mesh(
      new THREE.RingGeometry(ringRadius - 0.28, ringRadius, 32),
      new THREE.MeshBasicMaterial({ color: 0xffd43b, side: THREE.DoubleSide, transparent: true, opacity: 0.85 })
    );
    festiveRing.rotation.x = -Math.PI / 2;
    festiveRing.position.set(pos.x, pos.y + 0.14, pos.z);
    festiveRing.visible = false;
    group.add(festiveRing);

    const festiveHalo = new THREE.Mesh(
      new THREE.TorusGeometry(stationId === 'mapa' ? 1.45 : 0.95, 0.08, 8, 24),
      new THREE.MeshBasicMaterial({ color: 0xffe066 })
    );
    festiveHalo.rotation.x = Math.PI / 2;
    festiveHalo.position.set(pos.x, pos.y + (stationId === 'mapa' ? 2.55 : 3.05), pos.z);
    festiveHalo.visible = false;
    group.add(festiveHalo);

    const rig: StationRig = {
      stationId,
      pos: pos.clone(),
      baseYaw,
      currentYaw: baseYaw,
      npcGroup: built ? built.root : null,
      mixer: built ? built.mixer : null,
      beaconGroup,
      festiveRing,
      festiveHalo,
      sparkTimer: 0,
    };
    stations[stationId] = rig;
    return rig;
  };

  // --- STATION 1: COMANDANTE DA GUARDA (Left-Front, Classe 4) ---
  {
    const p = STATION_POSITIONS.muralha;
    const area = new THREE.Group();
    area.position.copy(p);
    placeProp(area, 'barracksBlue', -2.7, 0, 0, 4.9, Math.PI / 2);
    placeProp(area, 'weaponRack', -1.8, 0, -2.0, 1.9, Math.PI / 2);
    placeProp(area, 'flagBlue', 1.8, 0, -2.4, 5.6);
    placeProp(area, 'swordShieldGold', -1.6, 0, 2.0, 1.7, Math.PI / 2);
    group.add(area);

    const halberd = instantiateModel(assets.models.halberd, { targetHeight: 2.3, centerXZ: true });
    const npc = buildStylizedNpc(assets, 'knight', p, Math.PI / 2, 2.35, ['Idle_A', 'Idle'], { handProp: halberd });
    makeStation('muralha', p, Math.PI / 2, npc, 3.4);
  }

  // --- STATION 2: TREINADOR (Right-Front, Classe 1) ---
  {
    const p = STATION_POSITIONS.personagem;
    const area = new THREE.Group();
    area.position.copy(p);
    placeProp(area, 'floorDirtLarge', 0, 0.02, 0, 0.22).scale.set(1.65, 1, 1.65);
    for (let i = 0; i < 6; i++) {
      const a = -1.2 + (i / 5) * 2.4;
      placeProp(area, 'fenceWood', Math.cos(a) * 3.7, 0, Math.sin(a) * 3.7, 1.05, -a + Math.PI / 2);
    }
    placeProp(area, 'dummy', 2.0, 0, -1.7, 2.1, -Math.PI / 2);
    placeProp(area, 'dummy', 2.0, 0, 1.7, 2.1, -Math.PI / 2);
    placeProp(area, 'target', 2.8, 0, 0, 2.2, -Math.PI / 2);
    placeProp(area, 'bucketArrows', -1.2, 0, 2.2, 1.1);
    group.add(area);

    const sword = instantiateModel(assets.models.swordA, { targetHeight: 1.4, centerXZ: true });
    const npc = buildStylizedNpc(assets, 'ranger', p, -Math.PI / 2, 2.25, ['Idle_B', 'Idle_A', 'Idle'], { handProp: sword });
    makeStation('personagem', p, -Math.PI / 2, npc, 3.6);
  }

  // --- STATION 3: FERREIRO (Left-Back, Classe 2) ---
  {
    const p = STATION_POSITIONS.arco;
    const area = new THREE.Group();
    area.position.copy(p);
    placeProp(area, 'blacksmithRed', -2.6, 0, 0.4, 5.1, Math.PI / 2);
    placeProp(area, 'anvil', 1.1, 0, -0.35, 1.05, Math.PI / 2);
    placeProp(area, 'grindstone', -1.2, 0, -2.1, 1.35, 0.5);
    placeProp(area, 'weaponRack', -1.1, 0, 2.1, 1.9, Math.PI / 2);
    const glowBall = new THREE.Mesh(
      new THREE.SphereGeometry(0.45, 10, 8),
      new THREE.MeshBasicMaterial({ color: 0xff7b1a })
    );
    glowBall.position.set(-1.7, 1.2, 1.3);
    area.add(glowBall);
    group.add(area);

    const smokeMat = new THREE.MeshStandardMaterial({ color: 0xeef4fa, roughness: 0.95, transparent: true, opacity: 0.72, depthWrite: false });
    for (let i = 0; i < 4; i++) {
      const m = new THREE.Mesh(new THREE.IcosahedronGeometry(0.55, 1), smokeMat);
      group.add(m);
      puffs.push({
        mesh: m,
        origin: new THREE.Vector3(p.x - 2.3, p.y + 5.2, p.z + 0.8),
        phase: i * 0.25,
        speed: 0.42,
        height: 4.5,
        driftX: 1.2,
        baseScale: 0.9,
      });
    }

    const hammer = instantiateModel(assets.models.hammerA, { targetHeight: 1.25, centerXZ: true });
    const npc = buildStylizedNpc(assets, 'barbarian', p, Math.PI / 2, 2.35, ['Melee_1H_Attack_Chop', 'Idle_A'], { handProp: hammer });
    makeStation('arco', p, Math.PI / 2, npc, 3.6);
  }

  // --- STATION 4: ALQUIMISTA (Right-Back, Classe 3 — cauldron forward-left so Mage stays fully visible!) ---
  {
    const p = STATION_POSITIONS.elemental;
    const area = new THREE.Group();
    area.position.copy(p);
    placeProp(area, 'towerBYellow', 3.4, 0, 0.2, 8.2, -Math.PI / 2);
    placeProp(area, 'cauldron', -1.85, 0, 0.55, 1.35);
    const brew = new THREE.Mesh(
      new THREE.CircleGeometry(0.68, 16),
      new THREE.MeshBasicMaterial({ color: 0x5ef59b })
    );
    brew.rotation.x = -Math.PI / 2;
    brew.position.set(-1.85, 1.22, 0.55);
    area.add(brew);
    const shelfObj = instantiateModel(assets.models.shelfLarge, { targetWidth: 2.6, centerXZ: true });
    shelfObj.position.set(1.6, 1.25, -2.05);
    shelfObj.rotation.y = -Math.PI / 2;
    area.add(shelfObj);
    placeProp(area, 'potionGreen', 1.48, 1.82, -2.75, 0.65);
    placeProp(area, 'potionBlue', 1.48, 1.82, -2.25, 0.65);
    placeProp(area, 'potionRed', 1.48, 1.82, -1.75, 0.65);
    placeProp(area, 'potionOrange', 1.48, 1.82, -1.25, 0.65);
    placeProp(area, 'tableWar', 1.55, 0, -2.05, 1.22, -Math.PI / 2);
    group.add(area);

    const vaporCols = [0x6cf58c, 0x5ce1ff, 0xc77dff];
    for (let i = 0; i < 4; i++) {
      const vm = new THREE.Mesh(
        new THREE.IcosahedronGeometry(0.42, 1),
        new THREE.MeshBasicMaterial({ color: vaporCols[i % vaporCols.length], transparent: true, opacity: 0.62, depthWrite: false })
      );
      group.add(vm);
      puffs.push({
        mesh: vm,
        origin: new THREE.Vector3(p.x - 1.85, p.y + 1.35, p.z + 0.55),
        phase: i * 0.25,
        speed: 0.48,
        height: 3.6,
        driftX: -0.35,
        baseScale: 0.75,
      });
    }

    const staff = instantiateModel(assets.models.staffC, { targetHeight: 2.1, centerXZ: true });
    const npc = buildStylizedNpc(assets, 'mage', p, -Math.PI / 2, 2.25, ['Idle_B', 'Idle_A'], { handProp: staff });
    makeStation('elemental', p, -Math.PI / 2, npc, 3.6);
  }

  // --- STATION 5A & 5B: SALÃO DO TRONO SPLIT (O REI + MESA DO MAPA DE GUERRA w/ 9 3D FLAGS!) ---
  const tableFlags = {} as Record<ClanId, { cloth: THREE.Mesh; mat: THREE.MeshStandardMaterial }>;
  {
    const dais = new THREE.Mesh(
      new THREE.BoxGeometry(14.8, 0.75, 8.6),
      new THREE.MeshStandardMaterial({ color: 0xb9b4a8, roughness: 0.85 })
    );
    dais.position.set(0, 0.375, 35.6);
    dais.receiveShadow = true;
    dais.castShadow = true;
    group.add(dais);

    const kSteps = instantiateModel(assets.models.stairsWide, { scale: [1.5, 0.16, 0.45], centerXZ: true });
    kSteps.position.set(0, 0, 30.6);
    kSteps.rotation.y = Math.PI;
    group.add(kSteps);

    const carpet = instantiateModel(assets.models.rugRed, {
      scale: [2.2, 1.0, 4.4],
      centerXZ: true,
      tint: 0xc22026,
      cloneMaterial: true,
    });
    carpet.position.set(0, 0.08, 25.4);
    group.add(carpet);

    for (const cx of [-5.8, 5.8]) {
      for (const cz of [32.4, 38.2]) {
        placeProp(group, 'column', cx, 0.75, cz, 5.8);
      }
    }
    placeProp(group, 'flagRed', -5.1, 0.75, 31.8, 5.8);
    placeProp(group, 'flagRed', 5.1, 0.75, 31.8, 5.8);
    placeProp(group, 'throne', STATION_POSITIONS.rei.x, 0.75, 37.3, 3.4, Math.PI);
    placeProp(group, 'chestGold', -4.7, 0.75, 36.8, 1.25, 0.3);
    placeProp(group, 'coinStackLarge', 4.7, 0.75, 36.8, 1.15);

    // 5A. O REI (Exclusive menu: Recompensa Real, Dourados, Gigantes)
    const scepter = instantiateModel(assets.models.wandB, { targetHeight: 1.45, centerXZ: true });
    const kingNpc = buildStylizedNpc(assets, 'paladin', STATION_POSITIONS.rei, Math.PI, 2.45, ['Idle_A', 'Idle'], {
      handProp: scepter,
      addCrown: true,
    });
    makeStation('rei', STATION_POSITIONS.rei, Math.PI, kingNpc, 2.5, 4.25);

    // 5B. MESA DO MAPA DE GUERRA (Exclusive clickable War Map w/ 9 live miniature 3D flags!)
    const mp = STATION_POSITIONS.mapa;
    const mapGroup = new THREE.Group();
    mapGroup.position.set(mp.x, mp.y, mp.z);
    placeProp(mapGroup, 'tableWar', 0, 0, 0, 1.50, 0);
    const mapScroll = instantiateModel(assets.models.map, { targetWidth: 2.35, centerXZ: true });
    mapScroll.position.set(0, 0.86, 0);
    mapGroup.add(mapScroll);

    const poleMat = new THREE.MeshStandardMaterial({ color: 0x5c4632, roughness: 0.78 });
    const tinyPoleGeo = new THREE.CylinderGeometry(0.022, 0.026, 0.56, 5);
    const tinyClothGeo = new THREE.PlaneGeometry(0.24, 0.14);
    tinyClothGeo.translate(0.12, 0, 0);
    for (const cid of CLAN_ORDER) {
      const def = CLANS[cid];
      const fx = ((def.mapX - 50) / 50) * 0.92;
      const fz = ((def.mapY - 50) / 50) * 0.52;
      const pin = new THREE.Mesh(tinyPoleGeo, poleMat);
      pin.position.set(fx, 1.15, fz);
      mapGroup.add(pin);

      const fMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(def.regionColor),
        roughness: 0.5,
        metalness: 0.15,
        side: THREE.DoubleSide,
      });
      const cloth = new THREE.Mesh(tinyClothGeo, fMat);
      cloth.position.set(fx, 1.33, fz);
      mapGroup.add(cloth);
      tableFlags[cid] = { cloth, mat: fMat };
    }
    group.add(mapGroup);
    makeStation('mapa', mp, Math.PI, null, 2.25, 3.3);
  }

  // --- RAMPART STATION: BALISTA (sleek stone column pedestal) ---
  const bBase = new THREE.Group();
  bBase.position.copy(BALLISTA_POS);
  placeProp(bBase, 'column', 0, 0, 0, 0.85);
  const bRing = new THREE.Mesh(
    new THREE.RingGeometry(1.15, 1.38, 28),
    new THREE.MeshBasicMaterial({ color: 0x38d9ff, side: THREE.DoubleSide, transparent: true, opacity: 0.8 })
  );
  bRing.rotation.x = -Math.PI / 2;
  bRing.position.y = 0.14;
  bRing.visible = false;
  bBase.add(bRing);

  const turret = new THREE.Group();
  turret.position.y = 0.85;
  turret.visible = false;
  const ballistaMesh = instantiateModel(assets.models.crossbow2H, { targetWidth: 2.15, centerXZ: true });
  ballistaMesh.position.y = -0.15;
  turret.add(ballistaMesh);
  const boltMesh = instantiateModel(assets.models.arrowC, { targetWidth: 1.85, centerXZ: true });
  boltMesh.rotation.y = Math.PI;
  boltMesh.position.set(0, 0.25, -0.35);
  turret.add(boltMesh);
  bBase.add(turret);
  group.add(bBase);

  const ballista: BallistaRig = {
    base: bBase,
    turret,
    boltMesh,
    ringMesh: bRing,
    cooldown: 0.6,
    recoil: 0,
    overdriveTimer: 0,
    active: false,
    x: BALLISTA_POS.x,
    y: BALLISTA_POS.y + 1.25,
    z: BALLISTA_POS.z,
  };

  // --- 5 ALLIED ARCHERS (Animated KayKit Rangers on towers & rampart) ---
  const archerRigs: AlliedArcherRig[] = [];
  const archerCoords = [
    { x: -16.2, y: WALL_TOP_Y, z: 1.1 },
    { x: 16.2, y: WALL_TOP_Y, z: 1.1 },
    { x: -11.4, y: WALL_TOP_Y, z: 1.1 },
    { x: 11.4, y: WALL_TOP_Y, z: 1.1 },
    { x: -6.2, y: WALL_TOP_Y, z: 1.1 },
  ];
  archerCoords.forEach((pt, idx) => {
    const bowProp = instantiateModel(assets.models.bowSkin2, { targetWidth: 1.1, centerXZ: true });
    const built = buildStylizedNpc(assets, 'ranger', new THREE.Vector3(pt.x, pt.y, pt.z), Math.PI, 2.05, ['Idle_A', 'Idle'], {
      handProp: bowProp,
      handBone: 'handslot.l',
    });
    built.root.visible = false;
    group.add(built.root);
    archerRigs.push({
      group: built.root,
      body: built.root,
      mixer: built.mixer,
      cooldown: 0.6 + idx * 0.25,
      active: false,
      x: pt.x,
      y: pt.y + 1.1,
      z: pt.z,
    });
  });

  const sDummyMat = new THREE.Matrix4();
  const sDummyPos = new THREE.Vector3();
  const sDummyQuat = new THREE.Quaternion();
  const sDummyScale = new THREE.Vector3();
  const sEuler = new THREE.Euler();
  const dimTint = new THREE.Color(0x7c8a99);
  const truceTint = new THREE.Color(0xb4bcc4);
  const activeTint = new THREE.Color(0xffffff);
  const whiteFlag = new THREE.Color(0xf4f7fa);
  const goldFlag = new THREE.Color(0xffd43b);

  const refs: WorldRefs = {
    group,
    clouds,
    flags,
    clanCamps,
    tableFlags,
    stations,
    ballista,
    archerRigs,
    sunLight,
    update(dt, elapsed, clans, affordable, completed, playerX, playerZ) {
      for (const c of clouds) {
        c.position.x += dt * 1.25;
        if (c.position.x > 165) c.position.x = -165;
      }

      // Fountain ripple & arcing water jets
      const rT = (elapsed * 0.72) % 1;
      rippleRing.scale.setScalar(0.8 + rT * 2.5);
      (rippleRing.material as THREE.MeshBasicMaterial).opacity = (1 - rT) * 0.65;
      for (const drop of waterDrops) {
        const t = (elapsed * 0.95 + drop.phase) % 1;
        const r = 0.2 + t * 1.6;
        const h = 2.6 + Math.sin(t * Math.PI) * 0.9 - t * 1.8;
        drop.mesh.position.set(Math.cos(drop.angle) * r, h, Math.sin(drop.angle) * r);
      }

      // Waving banners on towers
      for (const f of flags) {
        const pos = f.geometry.getAttribute('position') as THREE.BufferAttribute;
        for (let i = 0; i < pos.count; i++) {
          const x = pos.getX(i);
          pos.setZ(i, Math.sin(elapsed * 4.6 + x * 1.6) * 0.24 * (x / 3.4));
        }
        pos.needsUpdate = true;
        const m = f.material as THREE.MeshStandardMaterial;
        m.emissive.setHex(completed.muralha ? 0xffb703 : 0x000000);
        m.emissiveIntensity = completed.muralha ? 0.35 + Math.sin(elapsed * 4.5) * 0.14 : 0;
      }

      // Smoke & cauldron vapor puffs
      for (const pf of puffs) {
        const t = (elapsed * pf.speed + pf.phase) % 1;
        pf.mesh.position.set(
          pf.origin.x + Math.sin(t * 4.5 + pf.phase) * 0.38 + pf.driftX * t,
          pf.origin.y + t * pf.height,
          pf.origin.z + Math.cos(t * 3.8) * 0.25
        );
        const s = pf.baseScale * (0.55 + t * 1.1) * (1 - Math.max(0, (t - 0.72) / 0.28));
        pf.mesh.scale.setScalar(Math.max(0.01, s));
      }

      // Blacksmith anvil sparks
      for (const sp of anvilSparks) {
        if (sp.life <= 0) {
          sp.mesh.visible = false;
          continue;
        }
        sp.life -= dt;
        sp.vy -= 14 * dt;
        sp.mesh.position.x += sp.vx * dt;
        sp.mesh.position.y += sp.vy * dt;
        sp.mesh.position.z += sp.vz * dt;
        sp.mesh.scale.setScalar(Math.max(0.01, sp.life / sp.maxLife));
      }

      // Update Allied Archers animations
      for (const rig of archerRigs) {
        if (rig.active) rig.mixer.update(dt);
      }

      // Update all 6 Courtyard Stations (O Rei & Mesa do Mapa have independent beacons!)
      for (const sid of STATION_ORDER) {
        const st = stations[sid];
        if (st.mixer) st.mixer.update(dt);
        if (st.npcGroup) {
          const dx = playerX - st.pos.x;
          const dz = playerZ - st.pos.z;
          const dist = Math.hypot(dx, dz);
          const nearPlayer = dist < 8.5 && playerZ > 8.0;
          const desiredYaw = nearPlayer ? Math.atan2(dx, dz) : st.baseYaw;
          let diff = desiredYaw - st.currentYaw;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          st.currentYaw += diff * Math.min(1, dt * 5.2);
          st.npcGroup.rotation.y = st.currentYaw;

          if (sid === 'arco' && !nearPlayer) {
            st.sparkTimer -= dt;
            if (st.sparkTimer <= 0) {
              st.sparkTimer = 1.15;
              for (const sp of anvilSparks) {
                sp.mesh.position.set(st.pos.x + 0.9, st.pos.y + 1.0, st.pos.z - 0.25);
                sp.mesh.visible = true;
                sp.vx = (Math.random() - 0.5) * 4.5;
                sp.vy = 2.8 + Math.random() * 3.4;
                sp.vz = (Math.random() - 0.5) * 4.5;
                sp.maxLife = 0.28 + Math.random() * 0.22;
                sp.life = sp.maxLife;
              }
            }
          }
        }

        const canBuy = affordable[sid];
        st.beaconGroup.visible = canBuy;
        if (canBuy) {
          const baseH = sid === 'mapa' ? 3.55 : 4.2;
          st.beaconGroup.position.y = st.pos.y + baseH + Math.sin(elapsed * 4.8 + st.pos.z) * 0.26;
          st.beaconGroup.rotation.y = elapsed * 2.4;
        }
        const isDone = completed[sid];
        st.festiveRing.visible = isDone;
        st.festiveHalo.visible = isDone;
        if (isDone) {
          st.festiveRing.scale.setScalar(1 + Math.sin(elapsed * 4.0) * 0.05);
          st.festiveHalo.rotation.z = elapsed * 1.8;
        }
      }

      // Update all 9 physical horizon camps (always visible: locked mist / active lit / truce white banner!)
      const allNineMaxed = completed.mapa;
      for (const id of CLAN_ORDER) {
        const def = CLANS[id];
        const st = clans[id];
        const camp = clanCamps[id];
        const tFlag = tableFlags[id];
        const isLocked = st.level <= 0;
        const isTruce = st.level > 0 && !st.enabled;

        // Camp structures always visible; grow softly 0.85 -> 1.32 from level 0..5
        const targetSc = isLocked ? 0.86 : 0.92 + st.level * 0.08;
        const nextSc = THREE.MathUtils.lerp(camp.structures.scale.x, targetSc, Math.min(1, dt * 4.5));
        camp.structures.scale.setScalar(nextSc);

        const targetTint = isLocked ? dimTint : isTruce ? truceTint : activeTint;
        for (const sm of camp.structMats) {
          sm.color.lerp(targetTint, Math.min(1, dt * 4.0));
        }

        camp.mistDome.visible = isLocked;
        if (isLocked) {
          camp.mistDome.rotation.y = elapsed * 0.14;
        }

        // Horizon flag cloth wave & height/color state (skip vertex math for locked camps!)
        if (!isLocked) {
          const clothPos = camp.bannerCloth.geometry.getAttribute('position') as THREE.BufferAttribute;
          const waveAmp = isTruce ? 0.14 : 0.36;
          for (let i = 0; i < clothPos.count; i++) {
            const x = clothPos.getX(i);
            clothPos.setZ(i, Math.sin(elapsed * 3.8 + x * 1.1 + camp.baseY) * waveAmp * (x / 4.4));
          }
          clothPos.needsUpdate = true;
          const targetBannerY = isTruce ? 5.6 : 10.2;
          camp.bannerCloth.position.y = THREE.MathUtils.lerp(camp.bannerCloth.position.y, targetBannerY, Math.min(1, dt * 5));
          camp.bannerMat.color.copy(isTruce ? whiteFlag : tmpColor.set(def.regionColor));
        }
        camp.bannerCloth.visible = !isLocked;

        // Camp smoke puffs only when actively at war
        for (const pf of camp.smokePuffs) {
          pf.mesh.visible = !isLocked && !isTruce;
          if (!pf.mesh.visible) continue;
          const t = (elapsed * pf.speed + pf.phase) % 1;
          pf.mesh.position.set(
            pf.origin.x + Math.sin(t * 3.8 + pf.phase) * 0.65 + pf.driftX * t,
            pf.origin.y + t * pf.height,
            pf.origin.z + Math.cos(t * 3.1) * 0.45
          );
          const s = pf.baseScale * (0.55 + t * 1.2) * (1 - Math.max(0, (t - 0.72) / 0.28));
          pf.mesh.scale.setScalar(Math.max(0.01, s));
        }

        // 3D War Map Table miniature flag sync
        tFlag.cloth.visible = !isLocked;
        if (!isLocked) {
          tFlag.cloth.position.y = THREE.MathUtils.lerp(
            tFlag.cloth.position.y,
            isTruce ? 1.12 : 1.33,
            Math.min(1, dt * 6)
          );
          if (allNineMaxed) {
            tFlag.mat.color.copy(goldFlag);
            tFlag.mat.emissive.setHex(0xb37400);
            tFlag.mat.emissiveIntensity = 0.55;
          } else if (isTruce) {
            tFlag.mat.color.copy(whiteFlag);
            tFlag.mat.emissive.setHex(0x000000);
            tFlag.mat.emissiveIntensity = 0;
          } else {
            tFlag.mat.color.set(def.regionColor);
            tFlag.mat.emissive.setHex(0x000000);
            tFlag.mat.emissiveIntensity = 0;
          }
          tFlag.cloth.rotation.y = Math.sin(elapsed * 4.2 + def.mapX) * 0.14;
        }
      }

      // Layer-3 Scenic Hillside Army (compacted active instances only — zero wasted vertices!)
      let activeScenicCount = 0;
      for (let i = 0; i < scenicSlots.length; i++) {
        const slot = scenicSlots[i];
        const st = clans[slot.clanId];
        const activeCap = st.level > 0 && st.enabled ? st.level * 16 : 0;
        if (slot.rankInClan >= activeCap) continue;
        const hop = Math.abs(Math.sin(elapsed * 4.2 + slot.phase)) * 0.28;
        const sway = Math.sin(elapsed * 2.6 + slot.phase * 1.3) * 0.1;
        sDummyPos.set(slot.baseX, slot.baseY + hop, slot.baseZ);
        sEuler.set(0, slot.ry, sway);
        sDummyQuat.setFromEuler(sEuler);
        sDummyScale.setScalar(slot.scale);
        sDummyMat.compose(sDummyPos, sDummyQuat, sDummyScale);
        scenicArmyMesh.setMatrixAt(activeScenicCount, sDummyMat);
        scenicArmyMesh.setColorAt(activeScenicCount, slot.color);
        activeScenicCount++;
      }
      scenicArmyMesh.count = activeScenicCount;
      scenicArmyMesh.instanceMatrix.needsUpdate = true;
      if (scenicArmyMesh.instanceColor) scenicArmyMesh.instanceColor.needsUpdate = true;

      if (ballista.active) {
        ballista.overdriveTimer = Math.max(0, ballista.overdriveTimer - dt);
        (ballista.ringMesh.material as THREE.MeshBasicMaterial).color.setHex(
          ballista.overdriveTimer > 0 ? 0xffd43b : 0x38d9ff
        );
        ballista.recoil = Math.max(0, ballista.recoil - dt * 4);
        ballista.boltMesh.visible = ballista.recoil < 0.25;
        ballistaMesh.position.z = ballista.recoil * 0.25;
      }
    },
    setAutomations(archerCount, ballistaLevel) {
      archerRigs.forEach((r, i) => {
        r.active = i < archerCount;
        r.group.visible = r.active;
      });
      ballista.active = ballistaLevel > 0;
      ballista.turret.visible = ballista.active;
      ballista.ringMesh.visible = ballista.active;
      grandShieldsGroup.visible = ballistaLevel >= 3;
      grandFestiveGroup.visible = ballistaLevel >= 5;
    },
  };

  return refs;
}
