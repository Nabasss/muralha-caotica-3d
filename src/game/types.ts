import type * as THREE from 'three';

export type ElementType = 'physical' | 'fire' | 'poison' | 'wind' | 'water';
export type ClanId =
  | 'goblin'
  | 'imp'
  | 'skeleton'
  | 'shaman'
  | 'gargoyle'
  | 'orc'
  | 'knight'
  | 'troll'
  | 'demon';
export type RegularEnemyType =
  | 'goblin'
  | 'imp'
  | 'skeleton'
  | 'shaman'
  | 'gargoyle'
  | 'orc'
  | 'knight';
export type EnemyState = 'marching' | 'vortex' | 'airborne' | 'dead_pop';
export type ComboId = 'toxic_blast' | 'maelstrom' | 'firenado' | 'steam_burst';
export type UpgradeClassId = 'personagem' | 'arco' | 'elemental' | 'muralha' | 'rei';
export type StationId = UpgradeClassId | 'mapa';
export type AllyMode = 'prepare' | 'detonate';
export type GamePhase = 'title' | 'playing' | 'npc' | 'celebration';

export interface ElementConfig {
  id: ElementType;
  name: string;
  shortName: string;
  icon: string;
  color: number;
  hex: string;
  emissive: number;
  accentHex: string;
  key: string;
  directDamage: number;
  zoneDuration: number;
  baseRadius: number;
  description: string;
}

export interface ComboDefinition {
  id: ComboId;
  a: ElementType;
  b: ElementType;
  name: string;
  shortFormula: string;
  icon: string;
  colorHex: string;
  color: number;
  radius: number;
  damage: number;
  duration: number;
  launchUp: number;
  launchOut: number;
  chainDetonateElement?: ElementType;
  isVortex?: boolean;
  movesDownValley?: boolean;
  description: string;
}

export interface ClanDefinition {
  id: ClanId;
  name: string;
  regionColor: string;
  icon: string;
  enemyName: string;
  declareCost: number;
  baseHp: number;
  baseGold: number;
  speed: number;
  radius: number;
  height: number;
  mass: number;
  weakness: ElementType[];
  weaknessMult: number;
  comboWeaknessMult?: number;
  immune?: ElementType[];
  resists?: ElementType[];
  resistsSimpleArrows?: boolean;
  windKnockbackMult?: number;
  isFlying?: boolean;
  isPinata?: boolean;
  roleNote: string;
  weakLabel: string;
  resistLabel?: string;
  campX: number;
  campZ: number;
  mapX: number;
  mapY: number;
}

export interface ClanState {
  level: number; // 0 = undeclared, 1..5 = declared & scaled
  enabled: boolean; // false while level > 0 = Trégua Temporária
}

export interface FieldZone {
  id: number;
  element: ElementType;
  comboId?: ComboId;
  isCrit: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  radius: number;
  height: number;
  age: number;
  duration: number;
  power: number;
  tickTimer: number;
  group: THREE.Group;
  ringMesh?: THREE.Mesh;
  spinParts: THREE.Object3D[];
  alive: boolean;
  detonated: boolean;
}

export interface EnemyInstance {
  id: number;
  clanId: ClanId;
  isBossPinata: boolean;
  isGolden: boolean;
  isGiant: boolean;
  state: EnemyState;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rotX: number;
  rotY: number;
  rotZ: number;
  angVx: number;
  angVy: number;
  angVz: number;
  squash: number;
  squashVel: number;
  // Living crowd kinematics & limb bump state
  moveSpeed01: number;
  fidgetSeed: number;
  tiltZ: number;
  tiltVelZ: number;
  armBumpL: number;
  armBumpR: number;
  armBumpDelayL: number;
  armBumpDelayR: number;
  trailStartX: number;
  hp: number;
  maxHp: number;
  goldValue: number;
  baseScale: number;
  animPhase: number;
  hitFlash: number;
  bounces: number;
  deadTimer: number;
  wallBonkCooldown: number;
  lootCooldown: number;
  lootedGold: number;
  burnTimer: number;
  burnDps: number;
  poisonTimer: number;
  poisonDps: number;
  wetTimer: number;
  stunTimer: number;
  hasShield: boolean;
  isFlying: boolean;
  groundedTimer: number;
  armorCorroded: boolean;
  lastHitCrit: boolean;
  vortexId: number;
  vortexAngle: number;
  vortexRadius: number;
  vortexHeight: number;
  alive: boolean;
  launchedCounted: boolean;
}

export interface Projectile {
  id: number;
  source: 'player' | 'ally' | 'ballista';
  element: ElementType;
  isCrit: boolean;
  chargeBonus: number;
  lootPct: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  damage: number;
  aoeRadius: number;
  gravity: number;
  age: number;
  maxAge: number;
  mesh: THREE.Object3D;
  alive: boolean;
}

export interface UpgradeLevels {
  // Classe 1: Personagem (O Arqueiro / Treinador)
  attackSpeed: number;
  moveSpeed: number;
  baseDamage: number;
  fortune: number;
  coinMagnet: number;
  // Classe 2: Arco (Ferreiro)
  bowEvolution: number;
  bowRange: number;
  critArrow: number;
  lootArrow: number;
  chargedShot: number;
  // Classe 3: Elemental (Alquimista)
  elFire: number;
  elPoison: number;
  elWater: number;
  elWind: number;
  elAreaDuration: number;
  elReactionBonus: number;
  // Classe 4: Muralha & Aliados (Comandante)
  allyArchers: number;
  allyDamage: number;
  allySpeed: number;
  allyElemental: number;
  castleBallista: number;
  // Classe 5: O Rei (Decretos Reais)
  royalBounty: number;
  goldenChance: number;
  giantChance: number;
}

export interface UpgradeDefinition {
  id: keyof UpgradeLevels;
  classId: UpgradeClassId;
  name: string;
  icon: string;
  description: string;
  costs: [number, number, number, number, number];
}

export interface SaveState {
  version: number;
  gold: number;
  totalGoldEarned: number;
  totalDefeated: number;
  demonDefeatedCount: number;
  upgrades: UpgradeLevels;
  clans: Record<ClanId, ClanState>;
  allyMode: AllyMode;
  activeElement: ElementType;
  bestComboHits: number;
  enemiesLaunched: number;
  elapsedSeconds: number;
}

export interface ActivePinataHud {
  clanId: 'troll' | 'demon';
  name: string;
  hp: number;
  maxHp: number;
  weakness: ElementType | null;
}

export interface HudSnapshot {
  phase: GamePhase;
  gold: number;
  totalGoldEarned: number;
  goldPerMin: number;
  killsPerMin: number;
  activeMonsterCount: number;
  totalDefeated: number;
  activeWarCount: number;
  declaredCount: number;
  clans: Record<ClanId, ClanState>;
  allyMode: AllyMode;
  demonDefeatedCount: number;
  activePinata: ActivePinataHud | null;
  activeElement: ElementType;
  upgrades: UpgradeLevels;
  elapsedSeconds: number;
  bestComboHits: number;
  enemiesLaunched: number;
  charge01: number;
  pointerLocked: boolean;
  muted: boolean;
  showCombos: boolean;
  interactionPrompt: string | null;
  comboBanner: {
    name: string;
    icon: string;
    colorHex: string;
    hits: number;
    isCrit: boolean;
    key: number;
  } | null;
  warBanner: {
    title: string;
    sub: string;
    colorHex: string;
    key: number;
  } | null;
  hasSave: boolean;
  activeStation: StationId | null;
  affordableStationCount: number;
  completedClassesCount: number;
  kingBonusActive: boolean;
  supremeDecreeActive: boolean;
}
