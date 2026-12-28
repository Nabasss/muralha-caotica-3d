import * as THREE from 'three';
import { SoundEngine } from './audio';
import {
  CLAN_ORDER,
  CLANS,
  createDefaultClans,
  DEMON_WEAKNESS_CYCLE,
  getClanUpgradeCost,
  getScaledEnemyGold,
  getScaledEnemyHp,
  REGULAR_CLANS,
} from './clans';
import { ELEMENT_ORDER, ELEMENTS, lookupCombo } from './elements';
import {
  createContactShadowMesh,
  createDemonKingRig,
  createEnemyBatches,
  createTrollRig,
  type EnemyBatchMeshes,
  type PinataRig,
} from './enemies';
import {
  CLASS_META,
  clearSave,
  createDefaultUpgrades,
  getUpgradeCost,
  isClassComplete,
  loadSave,
  MAPA_META,
  persistSave,
  UPGRADES,
} from './upgrades';
import { loadGameAssets, type GameAssets } from './assets';
import { VfxManager } from './vfx';
import { createArrowProjectileMesh, createBowViewmodel, type BowViewmodelRig } from './weapons';
import {
  buildWorld,
  COURT_MAX_X,
  COURT_MAX_Z,
  COURT_MIN_X,
  COURT_MIN_Z,
  FOUNTAIN_COLLISION_RADIUS,
  FOUNTAIN_POS,
  getBridgeHalfWidth,
  getGroundHeight,
  getWalkableFloorHeight,
  PIT_MAX_X,
  PIT_MAX_Z,
  PIT_MIN_X,
  PIT_MIN_Z,
  STATION_ORDER,
  STATION_POSITIONS,
  WALL_MIN_Z,
  WALL_TOP_Y,
  type WorldRefs,
} from './world';
import type {
  ActivePinataHud,
  AllyMode,
  ClanId,
  ClanState,
  ComboDefinition,
  ElementType,
  EnemyInstance,
  FieldZone,
  GamePhase,
  HudSnapshot,
  Projectile,
  RegularEnemyType,
  StationId,
  UpgradeLevels,
} from './types';

const EYE_HEIGHT = 2.05;
const TARGET_CROWD = 120;

export class CastleDefenseEngine {
  private canvas: HTMLCanvasElement;
  private floatingLayer: HTMLElement;
  private onHud: (snap: HudSnapshot) => void;
  private hitmarkerCb?: (isStrong: boolean) => void;

  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private viewmodelScene: THREE.Scene;
  private viewmodelCamera: THREE.PerspectiveCamera;
  private assets: GameAssets | null = null;
  private isReady = false;
  private world!: WorldRefs;
  private bow!: BowViewmodelRig;
  private enemyBatches!: Record<RegularEnemyType, EnemyBatchMeshes>;
  private contactShadows!: THREE.InstancedMesh;
  private trollRig!: PinataRig;
  private demonRig!: PinataRig;
  private vfx!: VfxManager;
  private sound = new SoundEngine();

  private phase: GamePhase = 'title';
  private activeStation: StationId | null = null;
  private rafId = 0;
  private lastTime = 0;
  private elapsed = 0;
  private hudEmitTimer = 0;
  private autosaveTimer = 0;

  // Player state (moves freely 360° across rampart, ramps, and courtyard!)
  private playerX = 0;
  private playerFeetY = WALL_TOP_Y;
  private playerZ = 2.8;
  private playerVelY = 0;
  private playerYaw = 0; // 0 looks toward enemy bridge (-Z), PI looks toward courtyard (+Z)
  private playerPitch = -0.22;
  private swayX = 0;
  private swayY = 0;
  private isGrounded = true;

  // Input
  private keys = new Set<string>();
  private pointerLocked = false;
  private isRightDragging = false;
  private lastMouseX = 0;
  private lastMouseY = 0;
  private mouseDownLeft = false;
  private charge01 = 0;
  private holdTimer = 0;
  private shootCooldown = 0;
  private recoil = 0;
  private screenShake = 0;

  // Cozy economy & 6-station progression (5 upgrade NPCs + War Map table)
  private gold = 0;
  private totalGoldEarned = 0;
  private totalDefeated = 0;
  private demonDefeatedCount = 0;
  private upgrades: UpgradeLevels = createDefaultUpgrades();
  private clans: Record<ClanId, ClanState> = createDefaultClans();
  private allyMode: AllyMode = 'prepare';
  private activeElement: ElementType = 'physical';
  private bestComboHits = 0;
  private enemiesLaunched = 0;
  private runElapsed = 0;
  private showCombos = true;
  private interactionPrompt: string | null = null;
  private nearbyStationId: StationId | null = null;
  private nearbyStationKind: 'station' | 'ballista' | null = null;

  private comboBanner: HudSnapshot['comboBanner'] = null;
  private comboBannerTimer = 0;
  private comboBannerCounter = 0;
  private warBanner: HudSnapshot['warBanner'] = null;
  private warBannerTimer = 0;
  private warBannerCounter = 0;

  private coinStreak = 0;
  private coinStreakTimer = 0;
  private hasSave = false;

  // Lightweight ?admin=1 inspection mode state (inert when absent)
  private adminInspectActive = false;
  private crowdPaused = false;
  private adminFrameHook: ((dt: number) => void) | null = null;
  private savedFogNear = 118;
  private savedFogFar = 295;

  // Entities
  private nextId = 1;
  private enemies: EnemyInstance[] = [];
  private projectiles: Projectile[] = [];
  private zones: FieldZone[] = [];
  private refillTimer = 0;
  private trollRespawnTimer = 32;
  private demonRespawnTimer = 42;
  private spatialGrid = new Map<number, EnemyInstance[]>();

  // Demon King rotating weakness
  private demonWeakIndex = 0;
  private demonAuraTimer = 14;

  // Reused math objects (zero per-frame GC churn for 225×5 articulated instances!)
  private bodyMat = new THREE.Matrix4();
  private limbLocalMat = new THREE.Matrix4();
  private limbWorldMat = new THREE.Matrix4();
  private tmpPos = new THREE.Vector3();
  private tmpQuat = new THREE.Quaternion();
  private tmpScale = new THREE.Vector3();
  private tmpEuler = new THREE.Euler();
  private limbQuat = new THREE.Quaternion();
  private limbEuler = new THREE.Euler();
  private unitScale = new THREE.Vector3(1, 1, 1);
  private tmpColor = new THREE.Color();
  private rayOrigin = new THREE.Vector3();
  private rayDir = new THREE.Vector3();
  private aimPoint = new THREE.Vector3();
  private muzzlePos = new THREE.Vector3();
  private arcPoints: THREE.Vector3[] = [];
  private impactPos = new THREE.Vector3();

  constructor(
    canvas: HTMLCanvasElement,
    floatingLayer: HTMLElement,
    onHud: (snap: HudSnapshot) => void,
    onHitmarker?: (isStrong: boolean) => void,
    onLoadProgress?: (pct: number, ready: boolean, error?: string) => void
  ) {
    this.canvas = canvas;
    this.floatingLayer = floatingLayer;
    this.onHud = onHud;
    this.hitmarkerCb = onHitmarker;

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.04;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xc4e8ff);
    this.camera = new THREE.PerspectiveCamera(68, window.innerWidth / window.innerHeight, 0.1, 420);
    this.scene.add(this.camera);

    // Dedicated FPS viewmodel scene & camera so dual arms + bow NEVER clip the stone parapet!
    this.viewmodelScene = new THREE.Scene();
    this.viewmodelCamera = new THREE.PerspectiveCamera(56, window.innerWidth / window.innerHeight, 0.05, 16);
    this.viewmodelScene.add(this.viewmodelCamera);
    const vmHemi = new THREE.HemisphereLight(0xbce4ff, 0x8d829c, 1.15);
    const vmSun = new THREE.DirectionalLight(0xfff4d6, 1.9);
    vmSun.position.set(2.5, 4.0, 2.2);
    this.viewmodelScene.add(vmHemi, vmSun);

    this.hasSave = loadSave() !== null;
    this.bindEvents();
    this.lastTime = performance.now();
    this.emitHud();

    void loadGameAssets((pct) => onLoadProgress?.(pct, false))
      .then((assets) => {
        this.assets = assets;
        this.world = buildWorld(this.scene, assets);
        this.bow = createBowViewmodel(this.viewmodelCamera, assets);
        this.enemyBatches = createEnemyBatches(this.scene, assets);
        this.contactShadows = createContactShadowMesh(this.scene, 260);
        this.trollRig = createTrollRig(this.scene, assets);
        this.demonRig = createDemonKingRig(this.scene, assets);
        this.vfx = new VfxManager(this.scene, this.camera, this.floatingLayer, assets.coinParts);
        this.isReady = true;
        this.seedTitleShowcaseCrowd();
        onLoadProgress?.(100, true);
        this.emitHud();
        this.lastTime = performance.now();
        this.loop(this.lastTime);
      })
      .catch((err) => {
        console.error(err);
        onLoadProgress?.(0, false, err instanceof Error ? err.message : String(err));
      });
  }

  private fillInitialBridgeCrowd(): void {
    const active = this.getActiveRegularClans();
    if (active.length === 0) return;

    const pickActive = (): ClanId => {
      const totalW = active.reduce((s, id) => s + 0.7 + this.clans[id].level * 0.55, 0);
      let r = Math.random() * totalW;
      for (const id of active) {
        r -= 0.7 + this.clans[id].level * 0.55;
        if (r <= 0) return id;
      }
      return active[0];
    };

    // Pack the full stone bridge (z = -3.6 .. -74.5) in staggered rows (~92 enemies, edge-to-edge!)
    let rowIdx = 0;
    for (let z = -3.6; z >= -74.5; z -= 4.4) {
      const stagger = rowIdx % 2 === 0 ? -1.1 : 1.1;
      for (let x = -10.5; x <= 10.5; x += 4.0) {
        const jx = THREE.MathUtils.clamp(x + stagger + (Math.random() - 0.5) * 1.1, PIT_MIN_X + 1.2, PIT_MAX_X - 1.2);
        const jz = THREE.MathUtils.clamp(z + (Math.random() - 0.5) * 1.2, PIT_MIN_Z + 1.2, PIT_MAX_Z - 0.8);
        const cid = pickActive();
        const rType = cid as RegularEnemyType;
        const cnt = this.enemies.filter((e) => e.alive && e.clanId === cid).length;
        if (cnt >= this.enemyBatches[rType].maxCount - 1) continue;
        this.spawnClanEnemy(cid, jx, jz);
      }
      rowIdx++;
    }

    // Feed 28 enemies descending the amphitheater funnel trails (z = -80 .. -108) for zero empty gaps!
    for (let i = 0; i < 28; i++) {
      const cid = pickActive();
      const def = CLANS[cid];
      const t = Math.random();
      const fx = THREE.MathUtils.lerp(def.campX * 0.16, def.campX, t) + (Math.random() - 0.5) * 4.8;
      const fz = THREE.MathUtils.lerp(-80.0, Math.max(-108, def.campZ + 4), t);
      const rType = cid as RegularEnemyType;
      const cnt = this.enemies.filter((e) => e.alive && e.clanId === cid).length;
      if (cnt >= this.enemyBatches[rType].maxCount - 1) continue;
      this.spawnClanEnemy(cid, fx, fz);
    }

    if (this.clans.troll.level > 0 && this.clans.troll.enabled) {
      this.spawnClanEnemy('troll', CLANS.troll.campX, CLANS.troll.campZ + 8);
    }
    if (this.clans.demon.level > 0 && this.clans.demon.enabled) {
      this.spawnClanEnemy('demon', CLANS.demon.campX, CLANS.demon.campZ + 10);
    }
  }

  private seedTitleShowcaseCrowd(): void {
    this.clearEntities();
    this.clans = createDefaultClans();
    this.fillInitialBridgeCrowd();
    this.bow.root.visible = false;
    this.vfx.updateAimIndicator([], null, 'physical', 1, false);
  }

  private clearEntities(): void {
    this.enemies.length = 0;
    this.trollRig.group.visible = false;
    this.demonRig.group.visible = false;
    for (const p of this.projectiles) this.scene.remove(p.mesh);
    this.projectiles.length = 0;
    for (const z of this.zones) this.scene.remove(z.group);
    this.zones.length = 0;
    for (const t of Object.keys(this.enemyBatches) as RegularEnemyType[]) {
      const b = this.enemyBatches[t];
      b.torso.count = 0;
      b.armL.count = 0;
      b.armR.count = 0;
      b.legL.count = 0;
      b.legR.count = 0;
      b.count = 0;
    }
    if (this.contactShadows) this.contactShadows.count = 0;
  }

  public startNewGame(): void {
    if (!this.isReady) return;
    this.sound.unlock();
    clearSave();
    this.hasSave = false;
    this.gold = 0;
    this.totalGoldEarned = 0;
    this.totalDefeated = 0;
    this.demonDefeatedCount = 0;
    this.upgrades = createDefaultUpgrades();
    this.clans = createDefaultClans();
    this.allyMode = 'prepare';
    this.activeElement = 'physical';
    this.bestComboHits = 0;
    this.enemiesLaunched = 0;
    this.runElapsed = 0;

    this.resetPlayerAndScene();
    this.fillInitialBridgeCrowd();
    this.phase = 'playing';
    this.activeStation = null;
    this.emitHud();
    this.tryRequestPointerLock();
  }

  public continueSavedGame(): void {
    if (!this.isReady) return;
    this.sound.unlock();
    const s = loadSave();
    if (!s) {
      this.startNewGame();
      return;
    }
    this.gold = s.gold;
    this.totalGoldEarned = s.totalGoldEarned;
    this.totalDefeated = s.totalDefeated;
    this.demonDefeatedCount = s.demonDefeatedCount;
    this.upgrades = { ...createDefaultUpgrades(), ...s.upgrades };
    this.clans = { ...createDefaultClans(), ...s.clans };
    // Ensure at least 1 clan stays active
    if (this.getActiveClanCount() === 0) {
      this.clans.goblin.level = Math.max(1, this.clans.goblin.level);
      this.clans.goblin.enabled = true;
    }
    this.allyMode = s.allyMode ?? 'prepare';
    this.activeElement = this.isElementUnlocked(s.activeElement) ? s.activeElement : 'physical';
    this.bestComboHits = s.bestComboHits;
    this.enemiesLaunched = s.enemiesLaunched;
    this.runElapsed = s.elapsedSeconds;

    this.resetPlayerAndScene();
    this.fillInitialBridgeCrowd();
    this.phase = 'playing';
    this.activeStation = null;
    this.emitHud();
    this.tryRequestPointerLock();
  }

  public resumeSandbox(): void {
    this.phase = 'playing';
    this.activeStation = null;
    this.emitHud();
  }

  private resetPlayerAndScene(): void {
    this.clearEntities();
    this.playerX = 0;
    this.playerFeetY = WALL_TOP_Y;
    this.playerZ = 2.8;
    this.playerVelY = 0;
    this.playerYaw = 0;
    this.playerPitch = -0.22;
    this.isGrounded = true;
    this.bow.root.visible = true;
    this.bow.setElement(this.activeElement);
    this.bow.setSkin(this.upgrades.bowEvolution);
    this.world.setAutomations(this.upgrades.allyArchers, this.upgrades.castleBallista);
  }

  public isElementUnlocked(el: ElementType): boolean {
    if (el === 'physical') return true;
    if (el === 'fire') return this.upgrades.elFire >= 1;
    if (el === 'poison') return this.upgrades.elPoison >= 1;
    if (el === 'water') return this.upgrades.elWater >= 1;
    return this.upgrades.elWind >= 1;
  }

  private getElementLevel(el: ElementType): number {
    if (el === 'physical') return 1;
    if (el === 'fire') return this.upgrades.elFire;
    if (el === 'poison') return this.upgrades.elPoison;
    if (el === 'water') return this.upgrades.elWater;
    return this.upgrades.elWind;
  }

  public openStationModal(stationId: StationId): void {
    if (this.phase !== 'playing') return;
    this.phase = 'npc';
    this.activeStation = stationId;
    this.mouseDownLeft = false;
    this.charge01 = 0;
    this.vfx.updateAimIndicator([], null, this.activeElement, 1, false);
    if (document.pointerLockElement === this.canvas) document.exitPointerLock?.();
    this.emitHud();
  }

  public closeNpcModal(): void {
    if (this.phase === 'npc' || this.phase === 'celebration') {
      this.phase = 'playing';
      this.activeStation = null;
      this.emitHud();
    }
  }

  public buyUpgrade(id: keyof UpgradeLevels): boolean {
    this.sound.unlock();
    const def = UPGRADES.find((u) => u.id === id);
    if (!def) return false;
    const lv = this.upgrades[id];
    if (lv >= 5) return false;
    const cost = getUpgradeCost(def, lv);
    if (this.gold < cost) return false;

    this.gold -= cost;
    this.upgrades[id] = lv + 1;

    if (id === 'bowEvolution') {
      this.bow.setSkin(this.upgrades.bowEvolution);
    }

    if (lv === 0) {
      if (id === 'elFire') this.setElement('fire');
      if (id === 'elPoison') this.setElement('poison');
      if (id === 'elWater') this.setElement('water');
      if (id === 'elWind') this.setElement('wind');
    }

    this.world.setAutomations(this.upgrades.allyArchers, this.upgrades.castleBallista);
    this.sound.playUpgradeAnvil();
    this.saveGame();
    this.emitHud();
    return true;
  }

  public buyOrDeclareClan(clanId: ClanId): boolean {
    this.sound.unlock();
    const st = this.clans[clanId];
    if (st.level >= 5) return false;
    const cost = getClanUpgradeCost(clanId, st.level);
    if (this.gold < cost) return false;

    const wasUndeclared = st.level === 0;
    this.gold -= cost;
    st.level += 1;
    st.enabled = true;

    const def = CLANS[clanId];
    if (wasUndeclared) {
      this.sound.playWarHorn();
      this.warBanner = {
        title: 'GUERRA DECLARADA!',
        sub: `${def.icon} ${def.name} marchando para a ponte!`,
        colorHex: def.regionColor,
        key: ++this.warBannerCounter,
      };
      this.warBannerTimer = 3.6;

      if (clanId === 'troll' || clanId === 'demon') {
        if (!this.enemies.some((e) => e.alive && e.clanId === clanId)) {
          this.spawnClanEnemy(clanId, def.campX, def.campZ + 6);
        }
      } else {
        // Immediately convert ~40% of the rear regular queue (z < -50) so the new clan advances right away!
        const rear = this.enemies.filter((e) => e.alive && !e.isBossPinata && e.state === 'marching' && e.z < -50);
        const convertCount = Math.max(8, Math.round(rear.length * 0.4));
        const rType = clanId as RegularEnemyType;
        for (let i = 0; i < Math.min(convertCount, rear.length); i++) {
          const old = rear[rear.length - 1 - i];
          const ofNew = this.enemies.filter((e) => e.alive && e.clanId === clanId).length;
          if (ofNew >= this.enemyBatches[rType].maxCount - 2) break;
          old.clanId = clanId;
          old.maxHp = getScaledEnemyHp(def, st.level) * (old.isGolden ? 1.35 : 1) * (old.isGiant ? 1.8 : 1);
          old.hp = old.maxHp;
          old.goldValue =
            getScaledEnemyGold(def, st.level) *
            (old.isGolden ? this.getGoldenMult() : 1) *
            (old.isGiant ? this.getGiantMult() : 1);
          old.hasShield = clanId === 'skeleton';
          old.isFlying = Boolean(def.isFlying);
          old.armorCorroded = false;
        }
      }
    } else {
      this.sound.playUpgradeAnvil();
    }

    this.saveGame();
    this.emitHud();
    return true;
  }

  /**
   * Temporary Truce toggle (keeps existing bridge enemies until killed; pauses new trail spawns).
   * LOCK: refuses to pause if only 1 active clan remains!
   */
  public toggleClan(clanId: ClanId): boolean {
    const state = this.clans[clanId];
    if (state.level <= 0) return false;
    if (state.enabled && this.getActiveClanCount() <= 1) {
      return false;
    }
    state.enabled = !state.enabled;
    this.sound.playHit(state.enabled);
    this.saveGame();
    this.emitHud();
    return true;
  }

  public setAllyMode(mode: AllyMode): void {
    this.allyMode = mode;
    this.sound.playHit(true);
    this.saveGame();
    this.emitHud();
  }

  public setElement(el: ElementType): void {
    if (!this.isElementUnlocked(el)) return;
    this.activeElement = el;
    this.bow.setElement(el);
    this.emitHud();
  }

  public cycleElement(dir = 1): void {
    const unlocked = ELEMENT_ORDER.filter((e) => this.isElementUnlocked(e));
    if (unlocked.length <= 1) return;
    const idx = unlocked.indexOf(this.activeElement);
    this.setElement(unlocked[(idx + dir + unlocked.length) % unlocked.length]);
  }

  public toggleMute(): void {
    this.sound.toggleMute();
    this.emitHud();
  }

  public toggleCombos(): void {
    this.showCombos = !this.showCombos;
    this.emitHud();
  }

  public tryRequestPointerLock(): void {
    try {
      const p = this.canvas.requestPointerLock?.();
      if (p && typeof (p as unknown as Promise<void>).catch === 'function') {
        (p as unknown as Promise<void>).catch(() => {
          // fallback right-drag / arrows remain active
        });
      }
    } catch {
      // ignore
    }
  }

  private computeAffordableByStation(): Record<StationId, boolean> {
    const res: Record<StationId, boolean> = {
      personagem: false,
      arco: false,
      elemental: false,
      muralha: false,
      rei: false,
      mapa: false,
    };
    for (const def of UPGRADES) {
      const lv = this.upgrades[def.id];
      if (lv < 5 && this.gold >= getUpgradeCost(def, lv)) {
        res[def.classId] = true;
      }
    }
    for (const cid of CLAN_ORDER) {
      const st = this.clans[cid];
      if (st.level < 5 && this.gold >= getClanUpgradeCost(cid, st.level)) {
        res.mapa = true;
        break;
      }
    }
    return res;
  }

  private computeCompletedByStation(): Record<StationId, boolean> {
    return {
      personagem: isClassComplete('personagem', this.upgrades, this.clans),
      arco: isClassComplete('arco', this.upgrades, this.clans),
      elemental: isClassComplete('elemental', this.upgrades, this.clans),
      muralha: isClassComplete('muralha', this.upgrades, this.clans),
      rei: isClassComplete('rei', this.upgrades, this.clans),
      mapa: isClassComplete('mapa', this.upgrades, this.clans),
    };
  }

  private getActiveRegularClans(): ClanId[] {
    return REGULAR_CLANS.filter((id) => this.clans[id].level > 0 && this.clans[id].enabled);
  }

  private getActiveClanCount(): number {
    return CLAN_ORDER.filter((id) => this.clans[id].level > 0 && this.clans[id].enabled).length;
  }

  private getGoldenMult(): number {
    return isClassComplete('rei', this.upgrades) ? 7 : 5;
  }

  private getGiantMult(): number {
    return isClassComplete('rei', this.upgrades) ? 4 : 3;
  }

  private getCritChance(): number {
    return Math.min(0.55, 0.05 + this.upgrades.critArrow * 0.1);
  }

  private getCritMult(): number {
    return isClassComplete('personagem', this.upgrades) ? 2.5 : 2.0;
  }

  private getBowSpeedAndGravity(): { speed: number; gravity: number } {
    const rangeMult = 1 + this.upgrades.bowRange * 0.15;
    return {
      speed: 58 * rangeMult,
      gravity: Math.max(6.2, 16.5 / Math.pow(1.12, this.upgrades.bowRange)),
    };
  }

  private getGlobalDamageMult(el: ElementType): number {
    const charMult = 1 + this.upgrades.baseDamage * 0.2;
    const bowMult = 1 + this.upgrades.bowEvolution * 0.3;
    const bowComplete = isClassComplete('arco', this.upgrades) ? 1.25 : 1.0;
    const elLv = this.getElementLevel(el);
    const elMult = el === 'physical' ? 1.0 : 1 + Math.max(0, elLv - 1) * 0.25;
    return charMult * bowMult * bowComplete * elMult;
  }

  private getGlobalGoldMult(): number {
    const fortuneMult = 1 + this.upgrades.fortune * 0.15;
    const royalMult = 1 + this.upgrades.royalBounty * 0.15;
    const supremeMult = isClassComplete('mapa', this.upgrades, this.clans) ? 1.75 : 1.0;
    return fortuneMult * royalMult * supremeMult;
  }

  private getElementAreaMult(): number {
    return 1 + this.upgrades.elAreaDuration * 0.15;
  }

  private bindEvents(): void {
    window.addEventListener('resize', this.onResize);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('mousemove', this.onMouseMove);
    window.addEventListener('mouseup', this.onMouseUp);
    document.addEventListener('pointerlockchange', this.onPointerLockChange);
    this.canvas.addEventListener('mousedown', this.onMouseDown);
    this.canvas.addEventListener('contextmenu', this.onContextMenu);
    this.canvas.addEventListener('wheel', this.onWheel, { passive: true });
  }

  public dispose(): void {
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('mousemove', this.onMouseMove);
    window.removeEventListener('mouseup', this.onMouseUp);
    document.removeEventListener('pointerlockchange', this.onPointerLockChange);
    this.canvas.removeEventListener('mousedown', this.onMouseDown);
    this.canvas.removeEventListener('contextmenu', this.onContextMenu);
    this.canvas.removeEventListener('wheel', this.onWheel);
    this.renderer.dispose();
  }

  private onResize = (): void => {
    const aspect = window.innerWidth / window.innerHeight;
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
    this.viewmodelCamera.aspect = aspect;
    this.viewmodelCamera.updateProjectionMatrix();
    this.renderer.setSize(window.innerWidth, window.innerHeight);
  };

  private onContextMenu = (e: MouseEvent): void => {
    e.preventDefault();
  };

  private onPointerLockChange = (): void => {
    this.pointerLocked = document.pointerLockElement === this.canvas;
    this.emitHud();
  };

  private isTextInputFocused(): boolean {
    const el = document.activeElement;
    return (
      el instanceof HTMLInputElement ||
      el instanceof HTMLTextAreaElement ||
      el?.getAttribute('contenteditable') === 'true'
    );
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if (this.isTextInputFocused() || this.adminInspectActive) return;
    this.sound.unlock();
    const code = e.code;
    this.keys.add(code);

    if (code === 'KeyM') {
      this.toggleMute();
      return;
    }
    if (code === 'KeyC') {
      this.toggleCombos();
      return;
    }
    if (this.phase === 'title') return;

    if (code === 'Escape' && this.phase === 'npc') {
      this.closeNpcModal();
      return;
    }
    // NOTE: NO F / G / B shortcuts for upgrades or War Table! Player walks to NPCs in the courtyard!
    if (this.phase !== 'playing') return;

    if (code === 'Digit1') this.setElement('physical');
    else if (code === 'Digit2') this.setElement('fire');
    else if (code === 'Digit3') this.setElement('poison');
    else if (code === 'Digit4') this.setElement('wind');
    else if (code === 'Digit5') this.setElement('water');
    else if (code === 'KeyQ') this.cycleElement(1);
    else if (code === 'KeyE') this.handleInteract();
    else if (code === 'Space' && this.isGrounded) {
      this.playerVelY = 8.0;
      this.isGrounded = false;
    }
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private onMouseDown = (e: MouseEvent): void => {
    if (this.phase !== 'playing' || this.adminInspectActive) return;
    this.sound.unlock();

    if (e.button === 2) {
      this.isRightDragging = true;
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;
      return;
    }
    if (e.button === 0) {
      if (this.nearbyStationKind === 'station' && this.nearbyStationId) {
        this.openStationModal(this.nearbyStationId);
        return;
      }
      if (!this.pointerLocked) this.tryRequestPointerLock();
      this.mouseDownLeft = true;
      this.holdTimer = 0;
    }
  };

  private onMouseUp = (e: MouseEvent): void => {
    if (this.adminInspectActive) {
      this.mouseDownLeft = false;
      this.isRightDragging = false;
      return;
    }
    if (e.button === 2) this.isRightDragging = false;
    if (e.button === 0) {
      if (this.phase === 'playing' && this.mouseDownLeft && this.shootCooldown <= 0 && this.isAimingValley()) {
        this.fireBowArrow(Math.max(0.25, this.charge01));
      }
      this.mouseDownLeft = false;
      this.charge01 = 0;
      this.holdTimer = 0;
    }
  };

  private onMouseMove = (e: MouseEvent): void => {
    if (this.phase !== 'playing' || this.adminInspectActive) return;
    const sens = 0.0024;
    // Full 360° yaw rotation so player can freely turn around to view the courtyard!
    if (this.pointerLocked) {
      this.playerYaw -= e.movementX * sens;
      this.playerPitch -= e.movementY * sens;
      this.swayX = THREE.MathUtils.clamp(-e.movementX * 0.04, -1, 1);
      this.swayY = THREE.MathUtils.clamp(e.movementY * 0.04, -1, 1);
    } else if (this.isRightDragging) {
      const dx = e.clientX - this.lastMouseX;
      const dy = e.clientY - this.lastMouseY;
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;
      this.playerYaw -= dx * sens * 1.6;
      this.playerPitch -= dy * sens * 1.6;
      this.swayX = THREE.MathUtils.clamp(-dx * 0.05, -1, 1);
      this.swayY = THREE.MathUtils.clamp(dy * 0.05, -1, 1);
    }
    this.playerPitch = THREE.MathUtils.clamp(this.playerPitch, -1.05, 0.72);
  };

  private onWheel = (e: WheelEvent): void => {
    if (this.phase !== 'playing' || this.adminInspectActive) return;
    this.cycleElement(e.deltaY > 0 ? 1 : -1);
  };

  private handleInteract(): void {
    if (this.nearbyStationKind === 'station' && this.nearbyStationId) {
      this.openStationModal(this.nearbyStationId);
    } else if (this.nearbyStationKind === 'ballista' && this.world.ballista.active) {
      this.world.ballista.overdriveTimer = 10.0;
      this.sound.playUpgradeAnvil();
      this.vfx.spawnBurst(this.world.ballista.x, this.world.ballista.y + 0.5, this.world.ballista.z, 0xffd43b, 14, 7, 10, 0.8, 0.55);
    }
  }

  private isAimingValley(): boolean {
    this.camera.getWorldDirection(this.rayDir);
    return this.playerZ <= 7.5 && this.rayDir.z < -0.15;
  }

  private computeAimVelocity(charge01: number): { origin: THREE.Vector3; vel: THREE.Vector3; gravity: number } {
    this.camera.getWorldPosition(this.rayOrigin);
    this.camera.getWorldDirection(this.rayDir);
    let bestT = 135;

    for (let t = 6; t < bestT; t += 2.0) {
      const px = this.rayOrigin.x + this.rayDir.x * t;
      const py = this.rayOrigin.y + this.rayDir.y * t;
      const pz = this.rayOrigin.z + this.rayDir.z * t;
      if (pz < -1 && py <= getGroundHeight(px, pz) + 0.2) {
        bestT = t;
        break;
      }
    }
    this.aimPoint.copy(this.rayOrigin).addScaledVector(this.rayDir, bestT);
    this.bow.getMuzzleWorldPos(this.muzzlePos, this.camera);

    const { speed: baseSpeed, gravity } = this.getBowSpeedAndGravity();
    const speed = baseSpeed * (0.9 + charge01 * 0.28);
    const dir = this.aimPoint.clone().sub(this.muzzlePos).normalize();
    const vel = dir.multiplyScalar(speed);
    vel.y += 1.2;
    return { origin: this.muzzlePos, vel, gravity };
  }

  private simulateAimArc(): void {
    if (this.phase !== 'playing' || !this.isAimingValley()) {
      this.vfx.updateAimIndicator([], null, this.activeElement, 1, false);
      return;
    }
    const { origin, vel, gravity } = this.computeAimVelocity(this.charge01);
    this.arcPoints.length = 0;
    let hit: THREE.Vector3 | null = null;
    const stepDt = 0.055;

    for (let i = 0; i < 28; i++) {
      const t = i * stepDt;
      const x = origin.x + vel.x * t;
      const y = origin.y + vel.y * t - 0.5 * gravity * t * t;
      const z = origin.z + vel.z * t;
      const gy = getGroundHeight(x, z);
      if (z < -1 && y <= gy + 0.05) {
        this.impactPos.set(x, gy, z);
        this.arcPoints.push(this.impactPos.clone());
        hit = this.impactPos;
        break;
      }
      this.arcPoints.push(new THREE.Vector3(x, y, z));
    }

    const elCfg = ELEMENTS[this.activeElement];
    const r = this.activeElement === 'physical' ? 0.9 : elCfg.baseRadius * this.getElementAreaMult();
    this.vfx.updateAimIndicator(this.arcPoints, hit, this.activeElement, r, true);
  }

  private fireBowArrow(charge01: number): void {
    if (this.shootCooldown > 0) return;

    const elCfg = ELEMENTS[this.activeElement];
    const atkRate = 1 + this.upgrades.attackSpeed * 0.12;
    const { origin, vel, gravity } = this.computeAimVelocity(charge01);
    const isCrit = Math.random() < this.getCritChance();
    const chargeMaxMult = 0.3 + this.upgrades.chargedShot * 0.24; // up to +150% at 5/5!
    const chargeBonus = 1 + charge01 * chargeMaxMult;
    const baseDmg = elCfg.directDamage * this.getGlobalDamageMult(this.activeElement) * chargeBonus;
    const goldenTrail = isClassComplete('arco', this.upgrades);

    this.shootCooldown = 0.36 / atkRate;
    this.recoil = 0.9;
    this.sound.playBowRelease(charge01);

    const mesh = createArrowProjectileMesh(this.assets!, this.activeElement, isCrit, goldenTrail);
    mesh.position.copy(origin);
    mesh.lookAt(origin.clone().add(vel));
    this.scene.add(mesh);

    this.projectiles.push({
      id: this.nextId++,
      source: 'player',
      element: this.activeElement,
      isCrit,
      chargeBonus,
      lootPct: this.upgrades.lootArrow * 0.06,
      x: origin.x,
      y: origin.y,
      z: origin.z,
      vx: vel.x,
      vy: vel.y,
      vz: vel.z,
      damage: baseDmg,
      aoeRadius: elCfg.baseRadius * this.getElementAreaMult(),
      gravity,
      age: 0,
      maxAge: 4.5,
      mesh,
      alive: true,
    });
  }

  private spawnClanEnemy(clanId: ClanId, x: number, z: number): EnemyInstance {
    const def = CLANS[clanId];
    const lv = Math.max(1, this.clans[clanId].level);
    const isGolden = !def.isPinata && Math.random() < this.upgrades.goldenChance * 0.02;
    const isGiant = !def.isPinata && Math.random() < this.upgrades.giantChance * 0.02;

    const maxHp = getScaledEnemyHp(def, lv) * (isGolden ? 1.35 : 1) * (isGiant ? 1.8 : 1);
    const goldValue =
      getScaledEnemyGold(def, lv) *
      (isGolden ? this.getGoldenMult() : 1) *
      (isGiant ? this.getGiantMult() : 1);
    const flying = Boolean(def.isFlying);
    const baseY = getGroundHeight(x, z);

    const en: EnemyInstance = {
      id: this.nextId++,
      clanId,
      isBossPinata: Boolean(def.isPinata),
      isGolden,
      isGiant,
      state: 'marching',
      x,
      y: flying ? baseY + 5.8 + Math.random() * 1.8 : baseY,
      z,
      vx: 0,
      vy: 0,
      vz: 0,
      rotX: 0,
      rotY: 0,
      rotZ: 0,
      angVx: 0,
      angVy: 0,
      angVz: 0,
      squash: 0,
      squashVel: 0,
      moveSpeed01: z < -78 ? 0.9 : 0.25,
      fidgetSeed: Math.random() * Math.PI * 2,
      tiltZ: 0,
      tiltVelZ: 0,
      armBumpL: 0,
      armBumpR: 0,
      armBumpDelayL: 0,
      armBumpDelayR: 0,
      trailStartX: x,
      hp: maxHp,
      maxHp,
      goldValue,
      baseScale: (isGiant ? 1.85 : 1.06 + Math.random() * 0.14) * (isGolden ? 1.12 : 1.0),
      animPhase: Math.random() * Math.PI * 2,
      hitFlash: 0,
      bounces: 0,
      deadTimer: 0,
      wallBonkCooldown: 0,
      lootCooldown: 0,
      lootedGold: 0,
      burnTimer: 0,
      burnDps: 0,
      poisonTimer: 0,
      poisonDps: 0,
      wetTimer: 0,
      stunTimer: 0,
      hasShield: clanId === 'skeleton',
      isFlying: flying,
      groundedTimer: 0,
      armorCorroded: false,
      lastHitCrit: false,
      vortexId: -1,
      vortexAngle: Math.random() * Math.PI * 2,
      vortexRadius: 2 + Math.random() * 2.5,
      vortexHeight: 0.2,
      alive: true,
      launchedCounted: false,
    };
    this.enemies.push(en);
    if (clanId === 'troll') this.trollRig.group.visible = true;
    if (clanId === 'demon') {
      this.demonWeakIndex = 0;
      this.demonAuraTimer = 14;
      this.demonRig.setAuraColor?.(DEMON_WEAKNESS_CYCLE[0]);
      this.demonRig.group.visible = true;
    }
    return en;
  }

  /**
   * Feeds new enemies continuously from behind their physical horizon camp crests/gates (ZERO pop-in!).
   */
  private spawnFromActiveCamp(): void {
    const active = this.getActiveRegularClans();
    if (active.length === 0) return;

    const totalWeight = active.reduce((sum, id) => sum + 0.65 + this.clans[id].level * 0.55, 0);
    let pick = Math.random() * totalWeight;
    let chosen: ClanId = active[0];
    for (const id of active) {
      pick -= 0.65 + this.clans[id].level * 0.55;
      if (pick <= 0) {
        chosen = id;
        break;
      }
    }

    const rType = chosen as RegularEnemyType;
    const activeOfType = this.enemies.filter((e) => e.alive && e.clanId === chosen).length;
    if (activeOfType >= this.enemyBatches[rType].maxCount - 2) return;

    const def = CLANS[chosen];
    const x = def.campX + (Math.random() - 0.5) * 9.0;
    const z = def.campZ - 2.0 + Math.random() * 6.0;
    this.spawnClanEnemy(chosen, x, z);
  }

  private applySquash(en: EnemyInstance, amount: number): void {
    en.squashVel += amount;
  }

  private applyImpulse(
    en: EnemyInstance,
    vx: number,
    vy: number,
    vz: number,
    isFatal = false,
    isWind = false
  ): void {
    const def = CLANS[en.clanId];
    let mass = def.mass * (en.isGiant ? 2.1 : 1.0);
    if (en.clanId === 'skeleton' && !en.hasShield) mass = 0.52;
    const scale = (isWind && def.windKnockbackMult ? def.windKnockbackMult : 1.0) / Math.sqrt(mass);

    en.vx += vx * scale;
    en.vy = Math.max(en.vy, vy * scale);
    en.vz += vz * scale;
    en.angVx = (Math.random() - 0.5) * 14;
    en.angVy = (Math.random() - 0.5) * 14;
    en.angVz = (Math.random() - 0.5) * 14;
    this.applySquash(en, -4.5);

    // Crowd domino nudge: nearby neighbors tilt and raise bumped arm with a short comedic delay!
    if (vy * scale > 3.5 || Math.hypot(vx, vz) * scale > 6) {
      en.armBumpL = Math.max(en.armBumpL, 0.9);
      en.armBumpR = Math.max(en.armBumpR, 0.9);
      for (let i = 0; i < this.enemies.length; i++) {
        const o = this.enemies[i];
        if (!o.alive || o.isBossPinata || o.id === en.id || o.state !== 'marching') continue;
        const dx = o.x - en.x;
        const dz = o.z - en.z;
        const d = Math.hypot(dx, dz);
        if (d > 0.1 && d < 5.5) {
          const strength = (1 - d / 5.5);
          o.tiltVelZ += (dx >= 0 ? -1 : 1) * strength * 4.2;
          if (dx >= 0) o.armBumpDelayR = 0.04 + (1 - strength) * 0.08;
          else o.armBumpDelayL = 0.04 + (1 - strength) * 0.08;
        }
      }
    }

    if (isFatal) {
      en.state = 'dead_pop';
      en.deadTimer = 0;
      en.bounces = 0;
    } else if (!en.isBossPinata && vy * scale > 4.0) {
      en.state = 'airborne';
      en.bounces = 0;
    }
    if (!en.launchedCounted && (vy * scale > 5 || Math.hypot(vx, vz) * scale > 7)) {
      en.launchedCounted = true;
      this.enemiesLaunched++;
    }
  }

  private damageEnemy(
    en: EnemyInstance,
    rawDmg: number,
    el: ElementType,
    isCombo = false,
    isCrit = false,
    lootPct = 0
  ): void {
    if (!en.alive || en.state === 'dead_pop') return;
    const def = CLANS[en.clanId];

    if (def.immune?.includes(el) && !isCombo) {
      this.vfx.spawnFloatingText(en.x, en.y + 0.4, en.z, 'IMUNE', 'immune');
      return;
    }

    let mult = 1.0;
    let isWeak = false;
    let isResist = false;
    const weakBonus = isClassComplete('elemental', this.upgrades) ? 2.5 : def.weaknessMult;

    if (en.clanId === 'demon') {
      const currentWeak = DEMON_WEAKNESS_CYCLE[this.demonWeakIndex];
      if (isCombo || el === currentWeak) {
        mult = 2.5;
        isWeak = true;
      } else {
        mult = 0.5;
        isResist = true;
      }
    } else if (en.clanId === 'troll') {
      if (isCombo) {
        mult = def.comboWeaknessMult ?? 2.5;
        isWeak = true;
      } else {
        mult = 0.5;
        isResist = true;
      }
    } else {
      if (isCombo && def.comboWeaknessMult) {
        mult = def.comboWeaknessMult;
        isWeak = true;
      } else if (def.weakness.includes(el)) {
        mult = el === 'water' && en.clanId === 'imp' ? 2.5 : weakBonus;
        isWeak = true;
      } else if (def.resists?.includes(el)) {
        if (en.clanId === 'skeleton' && el === 'physical' && !en.hasShield) {
          mult = 1.0;
        } else if (en.clanId === 'knight' && en.armorCorroded) {
          mult = 1.0;
        } else {
          mult = 0.5;
          isResist = true;
        }
      }
    }

    if (isCrit) mult *= this.getCritMult();

    if (en.clanId === 'skeleton' && en.hasShield && el === 'wind') {
      en.hasShield = false;
      this.sound.playShieldBreak();
      this.vfx.spawnBurst(en.x, en.y + 1.2, en.z, 0xd4a373, 10, 7, 15, 0.7, 0.45);
      this.vfx.spawnFloatingText(en.x, en.y + 1.4, en.z, 'ESCUDO QUEBRADO!', 'weak');
    }
    if (en.clanId === 'gargoyle' && en.isFlying && el === 'wind') {
      en.isFlying = false;
      en.groundedTimer = 7.0;
      en.vy = -10;
      this.vfx.spawnFloatingText(en.x, en.y + 1.2, en.z, 'DERRUBADA!', 'weak');
    }
    if (en.clanId === 'knight' && !en.armorCorroded && el === 'poison') {
      en.armorCorroded = true;
      this.vfx.spawnFloatingText(en.x, en.y + 1.4, en.z, 'CORROÍDO!', 'weak');
    }

    if (lootPct > 0 && en.lootCooldown <= 0) {
      const cap = en.goldValue * (en.isBossPinata ? 2 : 1);
      if (en.lootedGold < cap) {
        const gain = Math.max(1, Math.round(en.goldValue * lootPct * (isCrit ? 2 : 1)));
        const actual = Math.min(gain, cap - en.lootedGold);
        en.lootedGold += actual;
        en.lootCooldown = 0.4;
        this.gold += actual;
        this.totalGoldEarned += actual;
        this.sound.playLootPop();
        this.vfx.spawnCoinBurst(en.x, en.y, en.z, isCrit ? 4 : 1);
      }
    }

    const dealt = Math.max(1, Math.round(rawDmg * mult));
    en.hp -= dealt;
    en.hitFlash = 1.0;
    en.lastHitCrit = isCrit;
    this.applySquash(en, isCrit ? 7.5 : 4.2);

    if (el === 'fire' && !def.immune?.includes('fire')) {
      en.burnTimer = 3.0;
      en.burnDps = Math.max(en.burnDps, 5 * this.getGlobalDamageMult('fire'));
    } else if (el === 'poison') {
      en.poisonTimer = 4.0;
      en.poisonDps = Math.max(en.poisonDps, 12);
    } else if (el === 'water') {
      en.wetTimer = 4.0;
    }

    if (isCrit) {
      this.sound.playCrit();
      this.vfx.spawnBurst(en.x, en.y + 1.2, en.z, 0xffe84a, 6, 6.5, 10, 0.7, 0.4);
      this.vfx.spawnFloatingText(en.x, en.y + 0.8, en.z, `⚡ ${dealt}!`, 'crit');
    } else if (isCombo || isWeak || en.isBossPinata || Math.random() < 0.45) {
      const variant = isCombo ? 'combo' : isWeak ? 'weak' : isResist ? 'resist' : 'normal';
      this.vfx.spawnFloatingText(en.x, en.y + 0.35, en.z, isWeak ? `${dealt}!` : `${dealt}`, variant);
    }

    this.hitmarkerCb?.(isWeak || isCombo || isCrit);
    if (!isCrit) this.sound.playHit(isWeak || isCombo);

    if (en.hp <= 0) {
      this.killEnemy(en, isCombo);
    }
  }

  private killEnemy(en: EnemyInstance, byCombo = false): void {
    if (!en.alive || en.state === 'dead_pop') return;
    this.totalDefeated++;

    let mult = this.getGlobalGoldMult();
    if (byCombo) {
      const comboGoldBonus = 0.3 + this.upgrades.elReactionBonus * 0.15;
      mult *= 1 + comboGoldBonus;
    }

    let nearShaman = false;
    for (const other of this.enemies) {
      if (other.alive && other.state !== 'dead_pop' && other.clanId === 'shaman' && other.id !== en.id) {
        if (Math.hypot(other.x - en.x, other.z - en.z) <= 10.0) {
          nearShaman = true;
          break;
        }
      }
    }
    if (nearShaman) mult *= 1.6;

    const gained = Math.max(1, Math.round(en.goldValue * mult));
    this.gold += gained;
    this.totalGoldEarned += gained;

    if (en.isGolden) {
      this.sound.playGoldenKill();
      this.vfx.spawnBurst(en.x, en.y + 1.4, en.z, 0xffe84a, 20, 12, 12, 1.2, 0.8);
      this.vfx.spawnCoinBurst(en.x, en.y, en.z, 8);
      this.vfx.spawnFloatingText(en.x, en.y + 1.9, en.z, `✨ +${gained} 🪙`, 'gold');
    } else if (en.lastHitCrit && isClassComplete('personagem', this.upgrades)) {
      this.vfx.spawnCoinBurst(en.x, en.y, en.z, 5);
      this.vfx.spawnFloatingText(en.x, en.y + 1.3, en.z, `+${gained}🪙`, 'gold');
    } else if (en.isBossPinata) {
      this.sound.playCelebrationFanfare();
      this.vfx.spawnShockwave(en.x, en.y, en.z, 0xffd43b, 20, 1.0, true);
      this.vfx.spawnCoinBurst(en.x, en.y + 3, en.z, 12);
      en.alive = false;
      if (en.clanId === 'troll') this.trollRig.group.visible = false;
      if (en.clanId === 'demon') {
        this.demonRig.group.visible = false;
        this.demonDefeatedCount++;
        this.phase = 'celebration';
        if (document.pointerLockElement === this.canvas) document.exitPointerLock?.();
      }
      this.saveGame();
      this.emitHud();
      return;
    } else {
      this.coinStreak++;
      this.coinStreakTimer = 1.1;
      this.sound.playCoin(this.coinStreak);
      this.vfx.spawnCoinBurst(en.x, en.y, en.z, byCombo ? 3 : 2);
      if (byCombo || nearShaman || Math.random() < 0.4) {
        this.vfx.spawnFloatingText(en.x, en.y + 1.1, en.z, `+${gained}🪙`, 'gold');
      }
    }

    en.state = 'dead_pop';
    en.deadTimer = 0;
    en.bounces = 0;
    if (en.vy < 4) {
      this.applyImpulse(en, (Math.random() - 0.5) * 9, 9 + Math.random() * 6, -5 - Math.random() * 7, true);
    }
  }

  private createFieldZone(
    el: ElementType,
    x: number,
    z: number,
    radius: number,
    power: number,
    comboId?: ComboDefinition['id'],
    durationOverride?: number,
    movesDownValley = false,
    isCrit = false
  ): FieldZone {
    const y = getGroundHeight(x, z);
    const vis = this.vfx.createFieldZoneVisual(el, radius, comboId);
    vis.group.position.set(x, y, z);

    const zone: FieldZone = {
      id: this.nextId++,
      element: el,
      comboId,
      isCrit,
      x,
      y,
      z,
      vx: 0,
      vz: movesDownValley ? -9.5 : 0,
      radius,
      height: comboId === 'maelstrom' || comboId === 'firenado' ? 13 : 3.5,
      age: 0,
      duration: durationOverride ?? ELEMENTS[el].zoneDuration + this.upgrades.elAreaDuration,
      power,
      tickTimer: 0.15,
      group: vis.group,
      ringMesh: vis.ringMesh,
      spinParts: vis.spinParts,
      alive: true,
      detonated: false,
    };
    this.zones.push(zone);
    return zone;
  }

  private handleElementalImpact(
    el: ElementType,
    x: number,
    y: number,
    z: number,
    damage: number,
    aoeRadius: number,
    directTarget: EnemyInstance | null,
    isCrit: boolean,
    lootPct: number,
    allowComboDetonate = true
  ): void {
    const elCfg = ELEMENTS[el];

    let triggeredCombo = false;
    if (allowComboDetonate && el !== 'physical') {
      for (let i = this.zones.length - 1; i >= 0; i--) {
        const zObj = this.zones[i];
        if (!zObj.alive || zObj.comboId || zObj.detonated) continue;
        const dist = Math.hypot(x - zObj.x, z - zObj.z);
        if (dist <= zObj.radius + Math.max(2.2, aoeRadius * 0.72)) {
          const combo = lookupCombo(el, zObj.element);
          if (combo) {
            triggeredCombo = true;
            this.triggerCombo(combo, zObj.x, zObj.z, zObj, isCrit || zObj.isCrit);
            break;
          }
        }
      }
    }

    this.vfx.spawnBurst(x, Math.max(y, getGroundHeight(x, z)) + 0.4, z, elCfg.color, 9, 8, 14, 0.9, 0.48);
    this.sound.playElementImpact(el);

    if (el === 'physical') {
      if (directTarget) {
        this.damageEnemy(directTarget, damage, 'physical', false, isCrit, lootPct);
        this.applyImpulse(directTarget, 0, 3.2, -4.8);
      }
      return;
    }

    for (let i = 0; i < this.enemies.length; i++) {
      const en = this.enemies[i];
      if (!en.alive || en.state === 'dead_pop') continue;
      if (en.isFlying && el !== 'wind' && en !== directTarget) continue;
      const d = Math.hypot(en.x - x, en.z - z);
      if (d <= aoeRadius + CLANS[en.clanId].radius || en === directTarget) {
        this.damageEnemy(en, damage, el, false, isCrit, en === directTarget ? lootPct : 0);
        if (el === 'wind' && !en.isBossPinata) {
          this.applyImpulse(en, (en.x - x) * 1.6, 10.5, -13.0, en.hp <= 0, true);
        }
      }
    }

    if (!triggeredCombo && elCfg.zoneDuration > 0 && this.zones.length < 20) {
      const r = elCfg.baseRadius * this.getElementAreaMult();
      const dur = elCfg.zoneDuration + this.upgrades.elAreaDuration;
      this.createFieldZone(el, x, z, r, 1.0, undefined, dur, false, isCrit);
    }
  }

  private triggerCombo(
    combo: ComboDefinition,
    cx: number,
    cz: number,
    consumedZone: FieldZone,
    isCrit: boolean,
    chainDepth = 0
  ): void {
    consumedZone.detonated = true;
    consumedZone.alive = false;
    this.scene.remove(consumedZone.group);

    const cy = getGroundHeight(cx, cz);
    const rMult = this.getElementAreaMult();
    const radius = combo.radius * rMult;
    const baseDmg = combo.damage * (1 + this.upgrades.elReactionBonus * 0.25);
    let hitCount = 0;

    this.sound.playCombo(combo.id);
    this.screenShake = Math.min(1.0, this.screenShake + (combo.id === 'toxic_blast' ? 0.52 : 0.28));

    if (isClassComplete('elemental', this.upgrades)) {
      this.vfx.spawnCoinBurst(cx, cy + 1.0, cz, 5);
    }

    if (combo.id === 'toxic_blast') {
      this.vfx.spawnShockwave(cx, cy, cz, isCrit ? 0xffe84a : 0xb8ff1a, radius, 0.72, true);
      this.vfx.spawnShockwave(cx, cy, cz, 0xff5a1f, radius * 1.18, 0.58, false);
      this.vfx.spawnBurst(cx, cy + 1.5, cz, 0xb8ff1a, 28, 17, 12, 1.6, 0.85);
      this.vfx.spawnBurst(cx, cy + 1.5, cz, 0xff6b1a, 20, 14, 10, 1.4, 0.75);

      for (const en of this.enemies) {
        if (!en.alive || en.state === 'dead_pop') continue;
        const dist = Math.hypot(en.x - cx, en.z - cz);
        if (dist <= radius + CLANS[en.clanId].radius) {
          hitCount++;
          this.damageEnemy(en, baseDmg, 'poison', true, isCrit);
          const nx = (en.x - cx) / (dist || 1);
          const nz = (en.z - cz) / (dist || 1);
          this.applyImpulse(en, nx * combo.launchOut, combo.launchUp + Math.random() * 6, nz * combo.launchOut, en.hp <= 0);
        }
      }

      if (chainDepth < 4 && combo.chainDetonateElement) {
        for (let i = this.zones.length - 1; i >= 0; i--) {
          const other = this.zones[i];
          if (!other.alive || other.detonated || other.comboId) continue;
          if (other.element === combo.chainDetonateElement) {
            if (Math.hypot(other.x - cx, other.z - cz) <= radius + other.radius) {
              this.triggerCombo(combo, other.x, other.z, other, isCrit, chainDepth + 1);
            }
          }
        }
      }
    } else if (combo.id === 'maelstrom' || combo.id === 'firenado') {
      this.createFieldZone(
        combo.id === 'maelstrom' ? 'water' : 'fire',
        cx,
        cz,
        radius,
        baseDmg,
        combo.id,
        combo.duration + this.upgrades.elAreaDuration * 0.5,
        Boolean(combo.movesDownValley),
        isCrit
      );
      this.vfx.spawnShockwave(cx, cy, cz, isCrit ? 0xffe84a : combo.color, radius, 0.65, false);
      hitCount = this.enemies.filter((e) => e.alive && Math.hypot(e.x - cx, e.z - cz) <= radius).length;
    } else if (combo.id === 'steam_burst') {
      this.vfx.spawnShockwave(cx, cy, cz, isCrit ? 0xffe84a : 0xe8f7ff, radius, 0.7, true);
      this.vfx.spawnBurst(cx, cy + 1.2, cz, 0xffffff, 22, 11, -2, 1.7, 0.9);
      for (const en of this.enemies) {
        if (!en.alive || en.state === 'dead_pop') continue;
        const dist = Math.hypot(en.x - cx, en.z - cz);
        if (dist <= radius + CLANS[en.clanId].radius) {
          hitCount++;
          en.stunTimer = 2.0;
          this.damageEnemy(en, baseDmg, 'water', true, isCrit);
          this.applyImpulse(en, ((en.x - cx) / (dist || 1)) * 11, 9, -12, en.hp <= 0);
        }
      }
    }

    if (hitCount > this.bestComboHits) this.bestComboHits = hitCount;
    this.comboBanner = {
      name: isCrit ? `CRÍTICO! ${combo.name}!` : `${combo.name}!`,
      icon: isCrit ? '⚡' : combo.icon,
      colorHex: isCrit ? '#ffe84a' : combo.colorHex,
      hits: hitCount,
      isCrit,
      key: ++this.comboBannerCounter,
    };
    this.comboBannerTimer = 2.2;
    this.vfx.spawnFloatingText(
      cx,
      cy + 3.8,
      cz,
      isCrit ? `⚡ CRÍTICO ${combo.name}!` : `${combo.icon} ${combo.name}!`,
      isCrit ? 'crit' : 'combo'
    );
  }

  private updateAlliesAndBallista(dt: number): void {
    const alive = this.enemies.filter((e) => e.alive && e.state !== 'dead_pop');
    if (alive.length === 0) return;

    const wallCompleteBonus = isClassComplete('muralha', this.upgrades) ? 1.25 : 1.0;
    const allySpd = (1 + this.upgrades.allySpeed * 0.15) * wallCompleteBonus;
    const allyDmg = 18 * (1 + this.upgrades.allyDamage * 0.3);

    // 1. Allied Archers (1..5) with Treino Elemental & Preparar/Detonar mode!
    const allyEls: ElementType[] = ['physical'];
    if (this.upgrades.allyElemental >= 2) allyEls.push('fire');
    if (this.upgrades.allyElemental >= 3) allyEls.push('poison');
    if (this.upgrades.allyElemental >= 4) allyEls.push('water');
    if (this.upgrades.allyElemental >= 5) allyEls.push('wind');

    this.world.archerRigs.forEach((rig, idx) => {
      if (!rig.active) return;
      rig.cooldown -= dt;
      if (rig.cooldown > 0) return;
      const target = alive[idx % alive.length];
      rig.body.lookAt(target.x, rig.y, target.z);
      rig.cooldown = 1.6 / allySpd;

      const el = allyEls[idx % allyEls.length];
      const origin = new THREE.Vector3(rig.x, rig.y + 0.5, rig.z - 0.3);
      const aim = new THREE.Vector3(target.x, target.y + 1.0, target.z);
      const dir = aim.sub(origin).normalize();
      const mesh = createArrowProjectileMesh(this.assets!, el, false, false);
      mesh.position.copy(origin);
      mesh.lookAt(origin.clone().add(dir));
      this.scene.add(mesh);

      this.projectiles.push({
        id: this.nextId++,
        source: 'ally',
        element: el,
        isCrit: false,
        chargeBonus: 1,
        lootPct: 0,
        x: origin.x,
        y: origin.y,
        z: origin.z,
        vx: dir.x * 64,
        vy: dir.y * 64 + 2.2,
        vz: dir.z * 64,
        damage: allyDmg * (this.upgrades.allyElemental >= 1 ? 1.2 : 1.0),
        aoeRadius: ELEMENTS[el].baseRadius * 0.9,
        gravity: 13,
        age: 0,
        maxAge: 3.5,
        mesh,
        alive: true,
      });
    });

    // 2. Centered Interactive Wall Ballista
    const b = this.world.ballista;
    if (b.active) {
      b.cooldown -= dt;
      if (b.cooldown <= 0) {
        const best = alive.reduce((acc, cur) => (cur.z > acc.z ? cur : acc), alive[0]);
        b.turret.lookAt(best.x, b.y, best.z);
        b.turret.rotation.y += Math.PI;
        b.cooldown = (b.overdriveTimer > 0 ? 0.36 : 1.15) / wallCompleteBonus;
        b.recoil = 1.0;

        const origin = new THREE.Vector3(b.x, b.y + 0.25, b.z - 0.8);
        const dir = new THREE.Vector3(best.x, best.y + 1.1, best.z).sub(origin).normalize();
        const mesh = createArrowProjectileMesh(this.assets!, 'physical', false, true, true);
        mesh.scale.setScalar(1.65);
        mesh.position.copy(origin);
        mesh.lookAt(origin.clone().add(dir));
        this.scene.add(mesh);

        this.projectiles.push({
          id: this.nextId++,
          source: 'ballista',
          element: 'physical',
          isCrit: false,
          chargeBonus: 1,
          lootPct: 0,
          x: origin.x,
          y: origin.y,
          z: origin.z,
          vx: dir.x * 78,
          vy: dir.y * 78 + 1.8,
          vz: dir.z * 78,
          damage: 45 * (1 + this.upgrades.castleBallista * 0.35),
          aoeRadius: 2.0,
          gravity: 10,
          age: 0,
          maxAge: 3.5,
          mesh,
          alive: true,
        });
      }
    }
  }

  private updatePlayer(dt: number): void {
    const keyTurn = 2.0;
    if (this.keys.has('ArrowLeft')) this.playerYaw += keyTurn * dt;
    if (this.keys.has('ArrowRight')) this.playerYaw -= keyTurn * dt;
    if (this.keys.has('ArrowUp')) this.playerPitch += keyTurn * 0.7 * dt;
    if (this.keys.has('ArrowDown')) this.playerPitch -= keyTurn * 0.7 * dt;
    this.playerPitch = THREE.MathUtils.clamp(this.playerPitch, -1.05, 0.72);

    let moveFwd = 0;
    let moveRight = 0;
    if (this.keys.has('KeyW')) moveFwd += 1;
    if (this.keys.has('KeyS')) moveFwd -= 1;
    if (this.keys.has('KeyD')) moveRight += 1;
    if (this.keys.has('KeyA')) moveRight -= 1;

    const moving = moveFwd !== 0 || moveRight !== 0;
    const baseSpeed = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') ? 11.4 : 7.8;
    const speed = baseSpeed * (1 + this.upgrades.moveSpeed * 0.12);

    if (moving) {
      const len = Math.hypot(moveFwd, moveRight);
      moveFwd /= len;
      moveRight /= len;
      const sin = Math.sin(this.playerYaw);
      const cos = Math.cos(this.playerYaw);
      let nextX = this.playerX + (-sin * moveFwd + cos * moveRight) * speed * dt;
      let nextZ = this.playerZ + (-cos * moveFwd - sin * moveRight) * speed * dt;

      // Clamp to castle + courtyard outer footprint
      nextX = THREE.MathUtils.clamp(nextX, COURT_MIN_X, COURT_MAX_X);
      nextZ = THREE.MathUtils.clamp(nextZ, WALL_MIN_Z, COURT_MAX_Z);

      // Solid rear face of main wall when down in courtyard (use left/right wide ramps!)
      if (this.playerFeetY < 7.6 && Math.abs(nextX) < 11.4 && nextZ < COURT_MIN_Z) {
        nextZ = COURT_MIN_Z;
      }
      // Keep inside parapet when on wall deck
      if (nextZ < 5.6 && this.playerFeetY >= 7.6) {
        nextX = THREE.MathUtils.clamp(nextX, -15.6, 15.6);
      }
      // Smooth circular collision around Central Fountain basin in the courtyard
      if (this.playerFeetY < 3.0) {
        const fdx = nextX - FOUNTAIN_POS.x;
        const fdz = nextZ - FOUNTAIN_POS.z;
        const fdist = Math.hypot(fdx, fdz);
        if (fdist < FOUNTAIN_COLLISION_RADIUS) {
          const nx = fdist > 0.001 ? fdx / fdist : 1;
          const nz = fdist > 0.001 ? fdz / fdist : 0;
          nextX = FOUNTAIN_POS.x + nx * FOUNTAIN_COLLISION_RADIUS;
          nextZ = FOUNTAIN_POS.z + nz * FOUNTAIN_COLLISION_RADIUS;
        }
      }
      this.playerX = nextX;
      this.playerZ = nextZ;
    }

    // Unified Rampart / Ramps / Courtyard / Throne Steps floor elevation & jump gravity
    const floorY = getWalkableFloorHeight(this.playerX, this.playerZ, this.playerFeetY);
    if (!this.isGrounded || this.playerFeetY > floorY + 0.18) {
      this.playerVelY -= 22 * dt;
      this.playerFeetY += this.playerVelY * dt;
      if (this.playerFeetY <= floorY) {
        this.playerFeetY = floorY;
        this.playerVelY = 0;
        this.isGrounded = true;
      } else {
        this.isGrounded = false;
      }
    } else {
      this.playerFeetY = floorY;
      this.playerVelY = 0;
      this.isGrounded = true;
    }

    const shakeX = this.screenShake > 0 ? (Math.random() - 0.5) * this.screenShake * 0.55 : 0;
    const shakeY = this.screenShake > 0 ? (Math.random() - 0.5) * this.screenShake * 0.55 : 0;
    this.screenShake = Math.max(0, this.screenShake - dt * 2.8);

    this.camera.position.set(this.playerX + shakeX, this.playerFeetY + EYE_HEIGHT + shakeY, this.playerZ);
    this.camera.rotation.order = 'YXZ';
    this.camera.rotation.y = this.playerYaw;
    this.camera.rotation.x = this.playerPitch;
    this.camera.rotation.z = 0;

    this.shootCooldown = Math.max(0, this.shootCooldown - dt);
    this.recoil = Math.max(0, this.recoil - dt * 6.5);
    this.swayX = THREE.MathUtils.lerp(this.swayX, 0, Math.min(1, dt * 10));
    this.swayY = THREE.MathUtils.lerp(this.swayY, 0, Math.min(1, dt * 10));

    // Only show bow draw & shoot toward the enemy bridge
    const aimingValley = this.isAimingValley();
    this.bow.root.visible = aimingValley || this.playerZ < 7.0;
    if (this.mouseDownLeft && aimingValley) {
      const chargeSpeed = 2.2 * (1 + this.upgrades.attackSpeed * 0.12);
      this.charge01 = Math.min(1, this.charge01 + dt * chargeSpeed);
      this.holdTimer += dt;
      if (this.upgrades.chargedShot === 0 && this.shootCooldown <= 0 && this.holdTimer > 0.24) {
        this.fireBowArrow(0.65);
        this.charge01 = 0.15;
        this.holdTimer = 0;
      }
    }

    this.bow.update(
      dt,
      this.elapsed,
      this.charge01,
      this.recoil,
      moving ? 1 : 0,
      this.swayX,
      this.swayY,
      this.activeElement,
      this.getElementLevel(this.activeElement)
    );
    this.simulateAimArc();

    // Physical Station Proximity Prompts (6 independent courtyard stations + Ballista on rampart)
    this.interactionPrompt = null;
    this.nearbyStationId = null;
    this.nearbyStationKind = null;

    if (this.playerFeetY >= 6.5) {
      if (
        this.world.ballista.active &&
        Math.hypot(this.playerX - this.world.ballista.x, this.playerZ - this.world.ballista.z) < 3.4
      ) {
        this.nearbyStationKind = 'ballista';
        this.interactionPrompt =
          this.world.ballista.overdriveTimer > 0
            ? `Balista Turbinada (${this.world.ballista.overdriveTimer.toFixed(1)}s)`
            : '[E] Turbinar Balista (3x Cadência - 10s)';
      }
    } else {
      let bestDist = Infinity;
      let bestId: StationId | null = null;
      for (const sid of STATION_ORDER) {
        const pos = STATION_POSITIONS[sid];
        const maxR = sid === 'rei' || sid === 'mapa' ? 3.9 : 4.8;
        const dist = Math.hypot(this.playerX - pos.x, this.playerZ - pos.z);
        if (dist < maxR && dist < bestDist) {
          bestDist = dist;
          bestId = sid;
        }
      }
      if (bestId) {
        this.nearbyStationKind = 'station';
        this.nearbyStationId = bestId;
        if (bestId === 'mapa') {
          this.interactionPrompt = `[E] Abrir ${MAPA_META.npcName} — ${MAPA_META.name}`;
        } else {
          const m = CLASS_META[bestId];
          this.interactionPrompt = `[E] Falar com ${m.npcName} — ${m.name}`;
        }
      }
    }
  }

  private updateZones(dt: number): void {
    for (let i = this.zones.length - 1; i >= 0; i--) {
      const z = this.zones[i];
      if (!z.alive) {
        this.scene.remove(z.group);
        this.zones.splice(i, 1);
        continue;
      }
      z.age += dt;
      if (z.age >= z.duration) {
        if (z.comboId === 'maelstrom' || z.comboId === 'firenado') {
          for (const en of this.enemies) {
            if (en.vortexId === z.id) {
              en.vortexId = -1;
              if (en.alive && en.state === 'vortex') {
                const a = Math.random() * Math.PI * 2;
                this.applyImpulse(en, Math.cos(a) * 16, 14 + Math.random() * 6, Math.sin(a) * 16, false, true);
              }
            }
          }
        }
        this.scene.remove(z.group);
        this.zones.splice(i, 1);
        continue;
      }

      if (z.vz !== 0) {
        z.z = Math.max(PIT_MIN_Z + 3, z.z + z.vz * dt);
        z.y = getGroundHeight(z.x, z.z);
        z.group.position.set(z.x, z.y, z.z);
      }

      for (let k = 0; k < z.spinParts.length; k++) {
        const part = z.spinParts[k];
        if (z.comboId === 'maelstrom' || z.comboId === 'firenado') {
          part.rotation.z += dt * (4.5 + k * 0.8);
          part.rotation.y += dt * 3.8;
        } else if (z.element === 'poison') {
          part.position.y += Math.sin(this.elapsed * 2.5 + k) * dt * 0.25;
        } else if (z.element === 'wind') {
          part.rotation.z += dt * 5.0;
        } else if (z.element === 'fire') {
          part.scale.y = 0.8 + Math.sin(this.elapsed * 16 + k) * 0.3;
        }
      }

      if (z.ringMesh) {
        (z.ringMesh.material as THREE.MeshBasicMaterial).opacity =
          Math.min(1, (z.duration - z.age) / 0.8) * 0.82;
      }

      z.tickTimer -= dt;
      if (z.tickTimer <= 0) {
        z.tickTimer = 0.5;
        for (const en of this.enemies) {
          if (!en.alive || en.state === 'dead_pop') continue;
          if (en.isFlying && !z.comboId) continue;
          const dist = Math.hypot(en.x - z.x, en.z - z.z);
          if (dist <= z.radius) {
            if (z.comboId === 'maelstrom' || z.comboId === 'firenado') {
              if (!en.isBossPinata && en.state !== 'vortex') {
                en.state = 'vortex';
                en.vortexId = z.id;
                en.vortexRadius = Math.max(1.2, dist * 0.65);
                en.vortexHeight = Math.max(0.5, en.y - z.y);
              }
              this.damageEnemy(en, z.power * 0.5, z.comboId === 'firenado' ? 'fire' : 'water', true, z.isCrit);
            } else if (z.element === 'poison') {
              this.damageEnemy(en, 6, 'poison', false, z.isCrit);
            } else if (z.element === 'water') {
              en.wetTimer = 4.0;
            }
          }
        }
      }
    }
  }

  private updateProjectiles(dt: number): void {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      if (!p.alive) {
        this.scene.remove(p.mesh);
        this.projectiles.splice(i, 1);
        continue;
      }
      p.age += dt;
      if (p.age >= p.maxAge) {
        p.alive = false;
        continue;
      }

      p.vy -= p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.mesh.position.set(p.x, p.y, p.z);
      p.mesh.lookAt(p.x + p.vx, p.y + p.vy, p.z + p.vz);

      if ((p.element !== 'physical' || p.isCrit) && Math.random() < 0.35) {
        this.vfx.spawnBurst(p.x, p.y, p.z, p.isCrit ? 0xffe84a : ELEMENTS[p.element].color, 1, 1.2, 2, 0.38, 0.2);
      }

      const allowCombo = p.source !== 'ally' || this.allyMode === 'detonate';
      const groundY = getGroundHeight(p.x, p.z);
      if (p.y <= groundY + 0.15) {
        this.handleElementalImpact(p.element, p.x, groundY, p.z, p.damage, p.aoeRadius, null, p.isCrit, p.lootPct, allowCombo);
        p.alive = false;
        continue;
      }

      for (let j = 0; j < this.enemies.length; j++) {
        const en = this.enemies[j];
        if (!en.alive || en.state === 'dead_pop') continue;
        const def = CLANS[en.clanId];
        const hitR = def.radius * (en.isGiant ? 1.65 : 1.0) + 0.65;
        const hitH = def.height * (en.isGiant ? 1.75 : 1.0);
        if (p.y >= en.y - 0.5 && p.y <= en.y + hitH + 0.6) {
          if (Math.hypot(p.x - en.x, p.z - en.z) <= hitR) {
            this.handleElementalImpact(p.element, p.x, p.y, p.z, p.damage, p.aoeRadius, en, p.isCrit, p.lootPct, allowCombo);
            p.alive = false;
            break;
          }
        }
      }
    }
  }

  private buildSpatialHash(): void {
    this.spatialGrid.clear();
    const cell = 2.6;
    for (let i = 0; i < this.enemies.length; i++) {
      const en = this.enemies[i];
      if (!en.alive || en.isBossPinata || en.state !== 'marching') continue;
      const cx = Math.floor(en.x / cell);
      const cz = Math.floor(en.z / cell);
      const key = (cx + 100) * 1000 + (cz + 100);
      let bucket = this.spatialGrid.get(key);
      if (!bucket) {
        bucket = [];
        this.spatialGrid.set(key, bucket);
      }
      bucket.push(en);
    }
  }

  private setLimbMatrix(
    mesh: THREE.InstancedMesh,
    idx: number,
    pivot: THREE.Vector3,
    rotX: number,
    rotY: number,
    rotZ: number
  ): void {
    this.limbEuler.set(rotX, rotY, rotZ);
    this.limbQuat.setFromEuler(this.limbEuler);
    this.limbLocalMat.compose(pivot, this.limbQuat, this.unitScale);
    this.limbWorldMat.multiplyMatrices(this.bodyMat, this.limbLocalMat);
    mesh.setMatrixAt(idx, this.limbWorldMat);
  }

  private updateEnemies(dt: number, titleMode: boolean): void {
    this.buildSpatialHash();
    const cell = 2.6;

    const demon = this.enemies.find((e) => e.alive && e.clanId === 'demon');
    if (demon && !titleMode) {
      this.demonAuraTimer -= dt;
      if (this.demonAuraTimer <= 0) {
        this.demonAuraTimer = 14;
        this.demonWeakIndex = (this.demonWeakIndex + 1) % DEMON_WEAKNESS_CYCLE.length;
        const nextEl = DEMON_WEAKNESS_CYCLE[this.demonWeakIndex];
        this.demonRig.setAuraColor?.(nextEl);
        this.vfx.spawnFloatingText(demon.x, demon.y + 11.2, demon.z, `AURA: ${ELEMENTS[nextEl].icon}`, 'combo');
      }
      if (this.demonRig.auraRing) this.demonRig.auraRing.rotation.z += dt * 2.2;
    }

    if (this.trollRig.group.visible) this.trollRig.mixer.update(dt);
    if (this.demonRig.group.visible) this.demonRig.mixer.update(dt);

    for (const t of Object.keys(this.enemyBatches) as RegularEnemyType[]) {
      this.enemyBatches[t].count = 0;
    }
    let shadowCount = 0;

    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const en = this.enemies[i];
      const def = CLANS[en.clanId];

      // Spring physics for squash & stretch, lateral bump tilt, and delayed arm bump recoil
      const squashAcc = -85 * en.squash - 11 * en.squashVel;
      en.squashVel += squashAcc * dt;
      en.squash = THREE.MathUtils.clamp(en.squash + en.squashVel * dt, -0.45, 0.52);

      const tiltAcc = -52 * en.tiltZ - 8.5 * en.tiltVelZ;
      en.tiltVelZ += tiltAcc * dt;
      en.tiltZ = THREE.MathUtils.clamp(en.tiltZ + en.tiltVelZ * dt, -0.5, 0.5);

      if (en.armBumpDelayL > 0) {
        en.armBumpDelayL -= dt;
        if (en.armBumpDelayL <= 0) en.armBumpL = Math.max(en.armBumpL, 0.95);
      }
      if (en.armBumpDelayR > 0) {
        en.armBumpDelayR -= dt;
        if (en.armBumpDelayR <= 0) en.armBumpR = Math.max(en.armBumpR, 0.95);
      }
      en.armBumpL = Math.max(0, en.armBumpL - dt * 3.1);
      en.armBumpR = Math.max(0, en.armBumpR - dt * 3.1);

      if (!titleMode && en.alive && en.state !== 'dead_pop') {
        if (en.lootCooldown > 0) en.lootCooldown -= dt;
        if (en.burnTimer > 0) {
          en.burnTimer -= dt;
          if (Math.random() < dt * 1.4) this.damageEnemy(en, en.burnDps * 0.7, 'fire');
        }
        if (en.poisonTimer > 0) {
          en.poisonTimer -= dt;
          if (Math.random() < dt * 1.4) this.damageEnemy(en, en.poisonDps * 0.7, 'poison');
        }
        if (en.wetTimer > 0) en.wetTimer -= dt;
        if (en.stunTimer > 0) en.stunTimer -= dt;
        if (en.wallBonkCooldown > 0) en.wallBonkCooldown -= dt;
        if (en.clanId === 'gargoyle' && !en.isFlying) {
          en.groundedTimer -= dt;
          if (en.groundedTimer <= 0) en.isFlying = true;
        }
        if (en.isGolden && Math.random() < dt * 3.0) {
          this.vfx.spawnBurst(en.x, en.y + 1.2, en.z, 0xffe84a, 1, 2.2, 2, 0.42, 0.35);
        }
      }

      if (en.hitFlash > 0) en.hitFlash = Math.max(0, en.hitFlash - dt * 5);

      if (en.state === 'dead_pop') {
        en.deadTimer += dt;
        en.vy -= 28 * dt;
        en.x += en.vx * dt;
        en.y += en.vy * dt;
        en.z += en.vz * dt;
        en.rotX += en.angVx * dt;
        en.rotY += en.angVy * dt;
        en.rotZ += en.angVz * dt;
        const gy = getGroundHeight(en.x, en.z);
        if (en.y <= gy) {
          en.y = gy;
          if (en.bounces < 2 && Math.abs(en.vy) > 4.2) {
            en.vy = -en.vy * 0.48;
            en.vx *= 0.65;
            en.vz *= 0.65;
            en.bounces++;
            this.applySquash(en, 8.5);
            this.sound.playRagdollBounce();
          } else {
            en.vy = 0;
            en.vx *= 0.8;
            en.vz *= 0.8;
          }
        }
        if (en.deadTimer > 1.2) {
          en.alive = false;
          this.enemies.splice(i, 1);
          continue;
        }
      } else if (en.state === 'vortex') {
        const z = this.zones.find((zo) => zo.id === en.vortexId && zo.alive);
        if (!z) {
          en.state = 'airborne';
          en.vortexId = -1;
          en.vy = 11 + Math.random() * 5;
        } else {
          en.vortexAngle += dt * 7.2;
          en.vortexHeight = Math.min(z.height * 0.88, en.vortexHeight + dt * 3.4);
          en.vortexRadius = THREE.MathUtils.lerp(en.vortexRadius, 1.4 + (en.vortexHeight / z.height) * 3.6, dt * 3);
          en.x = z.x + Math.cos(en.vortexAngle) * en.vortexRadius;
          en.z = z.z + Math.sin(en.vortexAngle) * en.vortexRadius;
          en.y = z.y + en.vortexHeight;
          en.rotX += dt * 6;
          en.rotY += dt * 11;
          en.rotZ += dt * 4;
        }
      } else if (en.state === 'airborne') {
        en.vy -= 26 * dt;
        const hw = getBridgeHalfWidth(en.z);
        en.x = THREE.MathUtils.clamp(en.x + en.vx * dt, -hw, hw);
        en.y += en.vy * dt;
        en.z = Math.min(PIT_MAX_Z, en.z + en.vz * dt);
        en.rotX += en.angVx * dt;
        en.rotY += en.angVy * dt;
        en.rotZ += en.angVz * dt;
        const gy = getGroundHeight(en.x, en.z);
        if (en.y <= gy) {
          en.y = gy;
          if (en.bounces < 1 && Math.abs(en.vy) > 5.2) {
            en.vy = -en.vy * 0.45;
            en.vx *= 0.6;
            en.vz *= 0.6;
            en.bounces++;
            this.applySquash(en, 9.0);
            this.sound.playRagdollBounce();
          } else {
            en.vy = 0;
            en.vx = 0;
            en.vz = 0;
            en.rotX = 0;
            en.rotZ = 0;
            en.state = 'marching';
            this.applySquash(en, 6.0);
          }
        }
      } else {
        const slowFactor = en.wetTimer > 0 ? 0.7 : 1.0;
        const stunFactor = en.stunTimer > 0 ? 0.08 : 1.0;
        const maxSpd = def.speed * slowFactor * stunFactor * (titleMode ? 0.45 : 1.0);
        let frontBlock = 0;

        // Spatial-hash queue blocking + gentle lateral separation + independent arm bumping!
        if (!en.isBossPinata && !en.isFlying) {
          const cx = Math.floor(en.x / cell);
          const cz = Math.floor(en.z / cell);
          for (let ox = -1; ox <= 1; ox++) {
            for (let oz = -1; oz <= 1; oz++) {
              const bucket = this.spatialGrid.get((cx + ox + 100) * 1000 + (cz + oz + 100));
              if (!bucket) continue;
              for (let k = 0; k < bucket.length; k++) {
                const o = bucket[k];
                if (o.id === en.id || o.isFlying) continue;
                const dx = en.x - o.x;
                const dz = en.z - o.z;
                const minD = (def.radius + CLANS[o.clanId].radius) * 1.12;
                const dist = Math.hypot(dx, dz);
                if (dist > 0.001 && dist < minD * 1.25) {
                  // Ahead in queue (o.z > en.z): stop smoothly instead of running in place like a robot!
                  if (o.z > en.z && Math.abs(dx) < minD * 0.92 && o.z - en.z < minD * 1.25) {
                    const b = THREE.MathUtils.clamp(1 - (o.z - en.z) / (minD * 1.25), 0, 1);
                    if (b > frontBlock) frontBlock = b;
                  }
                  if (dist < minD) {
                    const push = (minD - dist) * 0.16;
                    en.x += (dx / dist) * push;
                    en.z += (dz / dist) * push * 0.6;
                    // Comedic shoulder/arm bump reaction on lateral contact!
                    if (Math.abs(dx) > Math.abs(dz) * 0.4 && Math.random() < dt * 8.0) {
                      en.tiltVelZ += (dx >= 0 ? -1 : 1) * 1.35;
                      if (dx >= 0 && en.armBumpDelayR <= 0 && en.armBumpR < 0.25) en.armBumpDelayR = 0.05;
                      else if (dx < 0 && en.armBumpDelayL <= 0 && en.armBumpL < 0.25) en.armBumpDelayL = 0.05;
                    }
                  }
                }
              }
            }
          }
        }

        const wallZ = en.isBossPinata ? -6.2 : PIT_MAX_Z;
        if (en.z >= wallZ - 0.8) frontBlock = Math.max(frontBlock, 0.88);
        const speedMul = Math.max(0, 1 - frontBlock * 1.12);
        const actualSpd = maxSpd * speedMul;

        // Smooth velocity transition driving limb stride vs restless queue fidget!
        const targetRatio = def.speed > 0.1 ? THREE.MathUtils.clamp(actualSpd / def.speed, 0, 1) : 0;
        en.moveSpeed01 = THREE.MathUtils.lerp(en.moveSpeed01, targetRatio, Math.min(1, dt * 7.5));

        en.z += actualSpd * dt;

        // Amphitheater converging funnel steering (z < -78 -> steer smoothly toward the stone bridge arch!)
        let desiredRotY = 0;
        if (en.z < -78.0) {
          const laneTargetX = THREE.MathUtils.clamp(def.campX * 0.16, -10.5, 10.5);
          const toLaneX = laneTargetX - en.x;
          const steerX = Math.sign(toLaneX) * Math.min(Math.abs(toLaneX), actualSpd * 0.65 * dt);
          en.x += steerX;
          desiredRotY = Math.atan2(toLaneX, Math.max(4, -77 - en.z));
        } else {
          en.x += Math.sin(this.elapsed * 0.75 + en.fidgetSeed) * dt * 0.45 * en.moveSpeed01;
          desiredRotY = Math.sin(this.elapsed * 1.2 + en.fidgetSeed) * 0.14;
        }

        const hw = getBridgeHalfWidth(en.z) - 0.7;
        en.x = THREE.MathUtils.clamp(en.x, -hw, hw);

        if (en.z >= wallZ) {
          en.z = wallZ;
          if (en.wallBonkCooldown <= 0) {
            en.wallBonkCooldown = 1.05 + Math.random() * 0.6;
            if (!en.isBossPinata && !en.isFlying) {
              en.armBumpL = 0.85;
              en.armBumpR = 0.85;
              en.tiltVelZ += (Math.random() - 0.5) * 3.0;
              if (Math.random() < 0.35) {
                en.vx = (Math.random() - 0.5) * 3.8;
                en.vy = 2.8 + Math.random() * 2.1;
                en.vz = -(3.4 + Math.random() * 3.2);
                en.state = 'airborne';
                en.bounces = 0;
                this.applySquash(en, 6.5);
              }
            }
            if (!titleMode) {
              this.sound.playWallBonk();
              if (en.clanId === 'imp') {
                this.vfx.spawnBurst(en.x, en.y + 1.0, en.z + 0.4, 0xffae00, 5, 4.5, 10, 0.55, 0.3);
              }
            }
          }
        }

        en.y = en.isFlying
          ? THREE.MathUtils.lerp(en.y, getGroundHeight(en.x, en.z) + 6.2 + Math.sin(this.elapsed * 3 + en.id) * 0.9, dt * 3)
          : getGroundHeight(en.x, en.z);

        en.animPhase += dt * (en.moveSpeed01 * def.speed * 2.25 + (1 - en.moveSpeed01) * 1.4);
        en.rotY = THREE.MathUtils.lerp(en.rotY, desiredRotY, Math.min(1, dt * 5));
        en.rotX = en.moveSpeed01 * 0.08;
        en.rotZ = en.tiltZ + Math.sin(this.elapsed * 2.1 + en.fidgetSeed) * 0.045 * (1 - en.moveSpeed01);
      }

      if (en.clanId === 'troll') {
        this.trollRig.group.position.set(en.x, en.y + Math.abs(Math.sin(en.animPhase)) * 0.25 * en.moveSpeed01, en.z);
        this.trollRig.group.rotation.set(en.rotX, en.rotY, en.rotZ);
      } else if (en.clanId === 'demon') {
        this.demonRig.group.position.set(en.x, en.y + Math.abs(Math.sin(en.animPhase)) * 0.32 * en.moveSpeed01, en.z);
        this.demonRig.group.rotation.set(en.rotX, en.rotY, en.rotZ);
      } else {
        const rType = en.clanId as RegularEnemyType;
        const batch = this.enemyBatches[rType];
        const idx = batch.count;
        if (idx < batch.maxCount) {
          const isMoving = en.state === 'marching' && en.moveSpeed01 > 0.22;
          const isRagdoll = en.state === 'airborne' || en.state === 'dead_pop' || en.state === 'vortex';
          const stride = Math.sin(en.animPhase);
          const fidget = Math.sin(this.elapsed * 2.9 + en.fidgetSeed);
          const fidget2 = Math.cos(this.elapsed * 2.2 + en.fidgetSeed * 1.7);

          const bounceY =
            en.state === 'marching' && !en.isFlying
              ? isMoving
                ? Math.abs(stride) * 0.22 * en.moveSpeed01
                : Math.abs(fidget) * 0.05
              : 0;
          const shrink = en.state === 'dead_pop' ? Math.max(0.01, 1 - Math.max(0, en.deadTimer - 0.72) / 0.48) : 1;
          const s = en.baseScale * shrink;
          const sx = s * (1 + en.squash * 0.32);
          const sy = Math.max(0.15, s * (1 - en.squash * 0.38));

          this.tmpPos.set(en.x, en.y + bounceY, en.z);
          this.tmpEuler.set(en.rotX, en.rotY, en.rotZ);
          this.tmpQuat.setFromEuler(this.tmpEuler);
          this.tmpScale.set(sx, sy, sx);
          this.bodyMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);

          // Limb kinematics: fluid stride vs desynchronized restless queue fidget vs flailing ragdoll + arm bumps!
          let lLegX = 0;
          let rLegX = 0;
          let lArmX = 0;
          let rArmX = 0;
          let lArmZ = en.armBumpL * 0.85;
          let rArmZ = -en.armBumpR * 0.85;

          if (isRagdoll) {
            const flail = Math.sin(this.elapsed * 18 + en.fidgetSeed);
            lLegX = flail * 0.85;
            rLegX = -flail * 0.85;
            lArmX = -1.1 + flail * 0.65;
            rArmX = -1.1 - flail * 0.65;
            lArmZ = 0.7 + flail * 0.3;
            rArmZ = -0.7 - flail * 0.3;
          } else if (isMoving) {
            lLegX = stride * 0.74 * en.moveSpeed01;
            rLegX = -stride * 0.74 * en.moveSpeed01;
            lArmX = -stride * 0.62 * en.moveSpeed01 - en.armBumpL * 0.4;
            rArmX = stride * 0.62 * en.moveSpeed01 - en.armBumpR * 0.4;
          } else {
            // Jammed in crowd: restless desynchronized waiting motion (NO T-pose, NO running in place!)
            lLegX = fidget * 0.12;
            rLegX = -fidget * 0.12;
            lArmX = -0.18 + fidget2 * 0.24 - en.armBumpL * 0.55;
            rArmX = -0.16 - fidget * 0.22 - en.armBumpR * 0.55;
            lArmZ += 0.08 + Math.max(0, fidget) * 0.14;
            rArmZ -= 0.08 + Math.max(0, -fidget2) * 0.14;
          }

          batch.torso.setMatrixAt(idx, this.bodyMat);
          this.setLimbMatrix(batch.armL, idx, batch.pivotArmL, lArmX, 0, lArmZ);
          this.setLimbMatrix(batch.armR, idx, batch.pivotArmR, rArmX, 0, rArmZ);
          this.setLimbMatrix(batch.legL, idx, batch.pivotLegL, lLegX, 0, 0);
          this.setLimbMatrix(batch.legR, idx, batch.pivotLegR, rLegX, 0, 0);

          if (en.hitFlash > 0.25) {
            this.tmpColor.setRGB(1.85, 1.85, 1.85);
          } else if (en.isGolden) {
            const glow = 1.15 + Math.sin(this.elapsed * 12 + en.id) * 0.2;
            this.tmpColor.setRGB(glow * 1.4, glow * 1.18, 0.28);
          } else if (en.burnTimer > 0) {
            this.tmpColor.setHex(0xffae80);
          } else if (en.poisonTimer > 0) {
            this.tmpColor.setHex(0xb8ff8f);
          } else if (en.wetTimer > 0) {
            this.tmpColor.setHex(0x98d4ff);
          } else {
            this.tmpColor.setHex(0xffffff);
          }
          batch.torso.setColorAt(idx, this.tmpColor);
          batch.armL.setColorAt(idx, this.tmpColor);
          batch.armR.setColorAt(idx, this.tmpColor);
          batch.legL.setColorAt(idx, this.tmpColor);
          batch.legR.setColorAt(idx, this.tmpColor);
          batch.count++;

          if (!en.isFlying && en.state === 'marching' && shadowCount < 260) {
            const shScale = en.baseScale * def.radius * 1.35;
            this.tmpPos.set(en.x, en.y + 0.05, en.z);
            this.tmpQuat.identity();
            this.tmpScale.set(shScale, 1, shScale);
            this.limbWorldMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
            this.contactShadows.setMatrixAt(shadowCount, this.limbWorldMat);
            shadowCount++;
          }
        }
      }
    }

    this.contactShadows.count = shadowCount;
    this.contactShadows.instanceMatrix.needsUpdate = true;

    for (const t of Object.keys(this.enemyBatches) as RegularEnemyType[]) {
      const b = this.enemyBatches[t];
      const parts = [b.torso, b.armL, b.armR, b.legL, b.legR];
      for (const m of parts) {
        m.count = b.count;
        m.instanceMatrix.needsUpdate = true;
        if (m.instanceColor) m.instanceColor.needsUpdate = true;
      }
    }
  }

  private saveGame(): void {
    persistSave({
      version: 5,
      gold: this.gold,
      totalGoldEarned: this.totalGoldEarned,
      totalDefeated: this.totalDefeated,
      demonDefeatedCount: this.demonDefeatedCount,
      upgrades: { ...this.upgrades },
      clans: JSON.parse(JSON.stringify(this.clans)) as Record<ClanId, ClanState>,
      allyMode: this.allyMode,
      activeElement: this.activeElement,
      bestComboHits: this.bestComboHits,
      enemiesLaunched: this.enemiesLaunched,
      elapsedSeconds: this.runElapsed,
    });
    this.hasSave = true;
  }

  private emitHud(): void {
    const activeWarCount = this.getActiveClanCount();
    const declaredCount = CLAN_ORDER.filter((id) => this.clans[id].level > 0).length;
    const gpm = this.runElapsed > 3 ? Math.round((this.totalGoldEarned / this.runElapsed) * 60) : 0;
    const kpm = this.runElapsed > 3 ? Math.round((this.totalDefeated / this.runElapsed) * 60) : 0;

    const affordable = this.computeAffordableByStation();
    const completed = this.computeCompletedByStation();
    const affordableStationCount = Object.values(affordable).filter(Boolean).length;
    const completedClassesCount = Object.values(completed).filter(Boolean).length;

    let activePinata: ActivePinataHud | null = null;
    const demon = this.enemies.find((e) => e.alive && e.clanId === 'demon');
    const troll = this.enemies.find((e) => e.alive && e.clanId === 'troll');
    if (demon) {
      activePinata = {
        clanId: 'demon',
        name: 'REI DEMÔNIO',
        hp: Math.max(0, demon.hp),
        maxHp: demon.maxHp,
        weakness: DEMON_WEAKNESS_CYCLE[this.demonWeakIndex],
      };
    } else if (troll) {
      activePinata = {
        clanId: 'troll',
        name: 'TROLL DE CERCO',
        hp: Math.max(0, troll.hp),
        maxHp: troll.maxHp,
        weakness: null,
      };
    }

    this.onHud({
      phase: this.phase,
      gold: this.gold,
      totalGoldEarned: this.totalGoldEarned,
      goldPerMin: gpm,
      killsPerMin: kpm,
      activeMonsterCount: this.enemies.filter((e) => e.alive && e.state !== 'dead_pop').length,
      totalDefeated: this.totalDefeated,
      activeWarCount,
      declaredCount,
      clans: JSON.parse(JSON.stringify(this.clans)) as Record<ClanId, ClanState>,
      allyMode: this.allyMode,
      demonDefeatedCount: this.demonDefeatedCount,
      activePinata,
      activeElement: this.activeElement,
      upgrades: { ...this.upgrades },
      elapsedSeconds: this.runElapsed,
      bestComboHits: this.bestComboHits,
      enemiesLaunched: this.enemiesLaunched,
      charge01: this.charge01,
      pointerLocked: this.pointerLocked,
      muted: this.sound.muted,
      showCombos: this.showCombos,
      interactionPrompt: this.interactionPrompt,
      comboBanner: this.comboBannerTimer > 0 ? this.comboBanner : null,
      warBanner: this.warBannerTimer > 0 ? this.warBanner : null,
      hasSave: this.hasSave,
      activeStation: this.activeStation,
      affordableStationCount,
      completedClassesCount,
      kingBonusActive: completed.rei,
      supremeDecreeActive: completed.mapa,
    });
  }

  // =========================================================================
  // Lightweight ?admin=1 Inspection Bridge (inert unless AdminInspector runs)
  // =========================================================================
  public getScene(): THREE.Scene {
    return this.scene;
  }

  public getCamera(): THREE.PerspectiveCamera {
    return this.camera;
  }

  public getCanvas(): HTMLCanvasElement {
    return this.canvas;
  }

  public getPlayerPose(): { x: number; y: number; z: number; yaw: number; pitch: number } {
    return {
      x: this.playerX,
      y: this.playerFeetY + EYE_HEIGHT,
      z: this.playerZ,
      yaw: this.playerYaw,
      pitch: this.playerPitch,
    };
  }

  public getPhase(): GamePhase {
    return this.phase;
  }

  public getGold(): number {
    return this.gold;
  }

  public setAdminFrameHook(fn: ((dt: number) => void) | null): void {
    this.adminFrameHook = fn;
  }

  public isAdminInspectActive(): boolean {
    return this.adminInspectActive;
  }

  public setAdminInspectActive(active: boolean): void {
    if (active === this.adminInspectActive) return;
    this.adminInspectActive = active;

    if (active) {
      if (this.phase === 'npc') {
        this.closeNpcModal();
      }
      if (document.pointerLockElement === this.canvas) {
        document.exitPointerLock?.();
      }
      this.keys.clear();
      this.mouseDownLeft = false;
      this.isRightDragging = false;
      this.charge01 = 0;
      this.holdTimer = 0;
      if (this.bow) this.bow.root.visible = false;
      this.vfx?.updateAimIndicator([], null, this.activeElement, 1, false);
      this.camera.far = 720;
      this.camera.updateProjectionMatrix();
      if (this.scene.fog instanceof THREE.Fog) {
        this.savedFogNear = this.scene.fog.near;
        this.savedFogFar = this.scene.fog.far;
        this.scene.fog.near = 230;
        this.scene.fog.far = 540;
      }
    } else {
      this.camera.far = 420;
      this.camera.updateProjectionMatrix();
      if (this.scene.fog instanceof THREE.Fog) {
        this.scene.fog.near = this.savedFogNear;
        this.scene.fog.far = this.savedFogFar;
      }
      this.camera.position.set(this.playerX, this.playerFeetY + EYE_HEIGHT, this.playerZ);
      this.camera.rotation.order = 'YXZ';
      this.camera.rotation.set(this.playerPitch, this.playerYaw, 0);
      if (this.bow) {
        this.bow.root.visible = this.isAimingValley() || this.playerZ < 7.0;
      }
    }
    this.emitHud();
  }

  public isCrowdPaused(): boolean {
    return this.crowdPaused;
  }

  public setCrowdPaused(paused: boolean): void {
    this.crowdPaused = paused;
  }

  public addTestGold(amount: number): void {
    this.gold += amount;
    this.totalGoldEarned += amount;
    this.saveGame();
    this.emitHud();
  }

  private renderFrame(): void {
    this.renderer.autoClear = true;
    this.renderer.render(this.scene, this.camera);
    if (this.bow.root.visible) {
      this.renderer.autoClear = false;
      this.renderer.clearDepth();
      this.renderer.render(this.viewmodelScene, this.viewmodelCamera);
      this.renderer.autoClear = true;
    }
  }

  private loop = (now: number): void => {
    this.rafId = requestAnimationFrame(this.loop);
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
    this.lastTime = now;
    this.elapsed += dt;

    const affordable = this.computeAffordableByStation();
    const completed = this.computeCompletedByStation();

    if (this.phase === 'title') {
      const focusX = this.adminInspectActive ? this.camera.position.x : Math.sin(Math.sin(this.elapsed * 0.14) * 0.3) * 26;
      const focusZ = this.adminInspectActive ? this.camera.position.z : 14 - Math.cos(Math.sin(this.elapsed * 0.14) * 0.3) * 7;
      if (!this.adminInspectActive) {
        this.camera.position.set(focusX, 21.5, focusZ);
        this.camera.lookAt(0, 4.5, -48);
      }
      this.world.update(dt, this.elapsed, this.clans, affordable, completed, focusX, focusZ);
      if (!this.crowdPaused) {
        this.updateEnemies(dt, true);
      }
      this.vfx.update(dt, this.elapsed, 0, 10, 0, 1);
      if (this.adminFrameHook) this.adminFrameHook(dt);
      this.renderFrame();
      return;
    }

    if (this.phase === 'playing') {
      if (!this.crowdPaused) {
        this.runElapsed += dt;
        if (this.coinStreakTimer > 0) {
          this.coinStreakTimer -= dt;
          if (this.coinStreakTimer <= 0) this.coinStreak = 0;
        }
        if (this.comboBannerTimer > 0) {
          this.comboBannerTimer -= dt;
          if (this.comboBannerTimer <= 0) this.comboBanner = null;
        }
        if (this.warBannerTimer > 0) {
          this.warBannerTimer -= dt;
          if (this.warBannerTimer <= 0) this.warBanner = null;
        }

        // Continuous rear camp refills (NO waves, NO timers — keeps bridge & funnel endlessly packed!)
        const activeReg = this.getActiveRegularClans();
        const aliveCount = this.enemies.filter((e) => e.alive && !e.isBossPinata && e.state !== 'dead_pop').length;
        if (activeReg.length > 0 && aliveCount < TARGET_CROWD) {
          this.refillTimer -= dt;
          const deficit = TARGET_CROWD - aliveCount;
          const interval = deficit > 30 ? 0.08 : 0.18;
          if (this.refillTimer <= 0) {
            this.refillTimer = interval;
            this.spawnFromActiveCamp();
          }
        }

        // Bosses march continuously from their horizon camp gates once decreed & enabled (NO Bell!)
        if (this.clans.troll.level > 0 && this.clans.troll.enabled) {
          if (!this.enemies.some((e) => e.alive && e.clanId === 'troll')) {
            this.trollRespawnTimer -= dt;
            if (this.trollRespawnTimer <= 0) {
              this.trollRespawnTimer = 32;
              this.spawnClanEnemy('troll', CLANS.troll.campX, CLANS.troll.campZ + 6);
            }
          }
        }
        if (this.clans.demon.level > 0 && this.clans.demon.enabled) {
          if (!this.enemies.some((e) => e.alive && e.clanId === 'demon')) {
            this.demonRespawnTimer -= dt;
            if (this.demonRespawnTimer <= 0) {
              this.demonRespawnTimer = 42;
              this.spawnClanEnemy('demon', CLANS.demon.campX, CLANS.demon.campZ + 8);
            }
          }
        }

        this.updateAlliesAndBallista(dt);
        this.updateZones(dt);
        this.updateProjectiles(dt);
        this.updateEnemies(dt, false);
        const magMult = 1 + this.upgrades.coinMagnet * 0.35;
        this.vfx.update(dt, this.elapsed, this.playerX, this.playerFeetY + EYE_HEIGHT, this.playerZ, magMult);
      }

      if (!this.adminInspectActive) {
        this.updatePlayer(dt);
      }

      const lookX = this.adminInspectActive ? this.camera.position.x : this.playerX;
      const lookZ = this.adminInspectActive ? this.camera.position.z : this.playerZ;
      this.world.update(dt, this.elapsed, this.clans, affordable, completed, lookX, lookZ);

      this.autosaveTimer += dt;
      if (this.autosaveTimer >= 8) {
        this.autosaveTimer = 0;
        this.saveGame();
      }
    } else {
      const lookX = this.adminInspectActive ? this.camera.position.x : this.playerX;
      const lookZ = this.adminInspectActive ? this.camera.position.z : this.playerZ;
      this.world.update(dt, this.elapsed, this.clans, affordable, completed, lookX, lookZ);
      this.vfx.update(dt, this.elapsed, this.playerX, this.playerFeetY + EYE_HEIGHT, this.playerZ, 1);
    }

    this.hudEmitTimer += dt;
    if (this.hudEmitTimer >= 0.08) {
      this.hudEmitTimer = 0;
      this.emitHud();
    }

    if (this.adminFrameHook) this.adminFrameHook(dt);
    this.renderFrame();
  };
}
