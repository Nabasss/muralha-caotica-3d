import * as THREE from 'three';
import type { CastleDefenseEngine } from './engine';

const STORAGE_KEY = 'muralha_caotica_admin_pins_v1';

export interface AdminPin {
  id: number;
  note: string;
  x: number;
  y: number;
  z: number;
  objectName: string;
  camPos: { x: number; y: number; z: number };
  camDir: { x: number; y: number; z: number };
  camYaw: number;
  camPitch: number;
}

interface StoredPins {
  nextId: number;
  pins: AdminPin[];
}

export function isAdminUrlEnabled(): boolean {
  return new URLSearchParams(window.location.search).get('admin') === '1';
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function fmtCoord(n: number): string {
  return round2(n).toFixed(2);
}

function loadStoredPins(): StoredPins {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { nextId: 1, pins: [] };
    const parsed = JSON.parse(raw) as Partial<StoredPins>;
    if (!Array.isArray(parsed.pins)) return { nextId: 1, pins: [] };
    const maxId = parsed.pins.reduce((m, p) => (typeof p.id === 'number' && p.id > m ? p.id : m), 0);
    const nextId = typeof parsed.nextId === 'number' && parsed.nextId > maxId ? parsed.nextId : maxId + 1;
    return { nextId, pins: parsed.pins };
  } catch {
    return { nextId: 1, pins: [] };
  }
}

function saveStoredPins(data: StoredPins): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // ignore storage quota errors
  }
}

function isAreaFallback(x: number, _y: number, z: number): string {
  if (z >= 6.5 && z <= 39.5 && Math.abs(x) <= 20) return 'Pátio';
  if (z >= 0 && z < 6.5 && Math.abs(x) <= 18) return 'Muralha';
  if (z < 0 && z >= -78 && Math.abs(x) <= 16) return 'Ponte';
  return 'Anfiteatro / Cenário';
}

function isVisiblySolid(obj: THREE.Object3D): boolean {
  let cur: THREE.Object3D | null = obj;
  while (cur) {
    if (!cur.visible) return false;
    cur = cur.parent;
  }
  if (!(obj instanceof THREE.Mesh)) return false;
  if (obj.name === 'SkyDome' || obj.name === 'ContactShadows') return false;
  const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
  if (mats.length === 0) return false;
  const hasSolid = mats.some((m) => {
    if (!m) return false;
    if (m.depthWrite === false) return false;
    if (m.transparent && m.opacity < 0.35) return false;
    return true;
  });
  return hasSolid;
}

const SKIP_NAMES = new Set(['', 'Scene', 'Mundo_Castelo', 'Object_0', 'Group']);

function describeHitObject(hit: THREE.Intersection): string {
  let cur: THREE.Object3D | null = hit.object;
  while (cur) {
    const name = (cur.name || '').trim();
    if (name.startsWith('Inimigo_')) {
      return `Inimigo (${name.slice('Inimigo_'.length)})`;
    }
    if (!SKIP_NAMES.has(name) && !/^Object_\d+$/.test(name)) {
      return name;
    }
    cur = cur.parent;
  }
  return isAreaFallback(hit.point.x, hit.point.y, hit.point.z);
}

function copyTextToClipboard(text: string): Promise<boolean> {
  if (navigator.clipboard && window.isSecureContext) {
    return navigator.clipboard
      .writeText(text)
      .then(() => true)
      .catch(() => fallbackCopy(text));
  }
  return Promise.resolve(fallbackCopy(text));
}

function fallbackCopy(text: string): boolean {
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.position = 'fixed';
  ta.style.left = '-9999px';
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  document.body.removeChild(ta);
  return ok;
}

interface PendingPin {
  id: number;
  x: number;
  y: number;
  z: number;
  objectName: string;
  camPos: { x: number; y: number; z: number };
  camDir: { x: number; y: number; z: number };
  camYaw: number;
  camPitch: number;
}

export class AdminInspector {
  private engine: CastleDefenseEngine;
  private active = false;
  private panelCollapsed = false;
  private pinMode = false;
  private hudHidden = false;
  private initializedPose = false;

  // Aerial camera state
  private adminPos = new THREE.Vector3(0, 22, 10);
  private adminYaw = 0;
  private adminPitch = -0.45;
  private adminSpeed = 28;
  private keys = new Set<string>();
  private isDragging = false;
  private dragButton = -1;
  private dragStartX = 0;
  private dragStartY = 0;
  private lastMouseX = 0;
  private lastMouseY = 0;
  private dragMoved = 0;

  // Pins state
  private pins: AdminPin[] = [];
  private nextId = 1;
  private pendingPin: PendingPin | null = null;
  private clearConfirmTimer = 0;
  private clearArmed = false;
  private copyResetTimer = 0;

  // 3D objects
  private pinsGroup = new THREE.Group();
  private pinMeshes = new Map<number, THREE.Group>();
  private previewMarker: THREE.Group | null = null;
  private stemGeo = new THREE.CylinderGeometry(0.14, 0.06, 3.2, 8);
  private headGeo = new THREE.SphereGeometry(0.52, 12, 10);
  private ringGeo = new THREE.RingGeometry(0.45, 0.85, 16);
  private stemMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b });
  private headMat = new THREE.MeshBasicMaterial({ color: 0xff4d4f });
  private ringMat = new THREE.MeshBasicMaterial({ color: 0xffd43b, side: THREE.DoubleSide });
  private previewStemMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.9 });
  private previewHeadMat = new THREE.MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.95 });
  private previewRingMat = new THREE.MeshBasicMaterial({
    color: 0x7dd3fc,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.85,
  });

  // Raycaster & temp vectors
  private raycaster = new THREE.Raycaster();
  private ndc = new THREE.Vector2();
  private projVec = new THREE.Vector3();
  private tmpDir = new THREE.Vector3();
  private tmpLook = new THREE.Vector3();
  private badgeEls = new Map<number, HTMLButtonElement>();
  private lastCoordsText = '';
  private coordsThrottle = 0;
  private elapsed = 0;

  // DOM refs
  private toggleBtn!: HTMLButtonElement;
  private panel!: HTMLDivElement;
  private panelBody!: HTMLDivElement;
  private btnCollapse!: HTMLButtonElement;
  private speedEl!: HTMLSpanElement;
  private coordsEl!: HTMLSpanElement;
  private btnOverview!: HTMLButtonElement;
  private btnReturnPlayer!: HTMLButtonElement;
  private btnPinMode!: HTMLButtonElement;
  private btnToggleHud!: HTMLButtonElement;
  private btnPauseCrowd!: HTMLButtonElement;
  private btnGold1k!: HTMLButtonElement;
  private btnGold25k!: HTMLButtonElement;
  private pinsCountEl!: HTMLSpanElement;
  private btnCopy!: HTMLButtonElement;
  private btnClear!: HTMLButtonElement;
  private pinsListEl!: HTMLDivElement;
  private pinLabelsContainer!: HTMLDivElement;
  private popover!: HTMLDivElement;
  private popoverMeta!: HTMLDivElement;
  private popoverInput!: HTMLInputElement;
  private btnSaveNote!: HTMLButtonElement;
  private btnCancelNote!: HTMLButtonElement;

  constructor(engine: CastleDefenseEngine) {
    this.engine = engine;
    this.ringGeo.rotateX(-Math.PI / 2);

    this.pinsGroup.name = '__AdminPinsGroup__';
    this.pinsGroup.visible = false;
    this.engine.getScene().add(this.pinsGroup);

    const stored = loadStoredPins();
    this.pins = stored.pins;
    this.nextId = stored.nextId;

    this.buildDom();
    for (const pin of this.pins) {
      this.createPinMesh(pin);
    }
    this.renderPinList();
    this.bindEvents();
    this.engine.setAdminFrameHook(this.onFrame);
    this.updateToggleVisual();
  }

  private buildDom(): void {
    // 1. Always-visible discrete bottom-left toggle button (survives hidden game HUD)
    this.toggleBtn = document.createElement('button');
    this.toggleBtn.id = 'admin-toggle-btn';
    this.toggleBtn.type = 'button';
    this.toggleBtn.title = 'Alternar modo de inspeção (F9)';
    this.toggleBtn.addEventListener('click', () => this.toggleActive());
    document.body.appendChild(this.toggleBtn);

    // 2. Projected 3D pin labels overlay
    this.pinLabelsContainer = document.createElement('div');
    this.pinLabelsContainer.id = 'admin-pin-labels';
    this.pinLabelsContainer.hidden = true;
    document.body.appendChild(this.pinLabelsContainer);

    // 3. Compact top-right Admin Panel
    this.panel = document.createElement('div');
    this.panel.id = 'admin-panel';
    this.panel.hidden = true;
    this.panel.innerHTML = `
      <div class="admin-header">
        <div class="admin-title-wrap">
          <span class="admin-title">🛠️ Modo Inspeção <kbd>F9</kbd></span>
          <div class="admin-telemetry">
            <span id="admin-speed">Vel: 28 m/s</span>
            <span id="admin-coords">(0.0, 22.0, 10.0)</span>
          </div>
        </div>
        <button id="admin-btn-collapse" type="button" class="admin-icon-btn" title="Recolher/Expandir painel">▾</button>
      </div>
      <div id="admin-panel-body" class="admin-body">
        <div class="admin-row-2">
          <button id="admin-btn-overview" type="button" class="admin-btn admin-btn-sky">🗺️ Visão Geral do Mapa</button>
          <button id="admin-btn-return" type="button" class="admin-btn admin-btn-muted">🏹 Voltar ao Jogador</button>
        </div>

        <div class="admin-row-2">
          <button id="admin-btn-pin-mode" type="button" class="admin-btn admin-btn-gold">📍 Marcar Ponto</button>
          <button id="admin-btn-hud" type="button" class="admin-btn admin-btn-muted">👁️ Ocultar HUD</button>
        </div>

        <div class="admin-row-2">
          <button id="admin-btn-pause" type="button" class="admin-btn admin-btn-muted">⏸️ Pausar Multidão</button>
          <div class="admin-gold-group">
            <button id="admin-btn-gold-1k" type="button" class="admin-btn admin-btn-amber" title="Adicionar 1.000 de ouro de teste">🪙 +1k</button>
            <button id="admin-btn-gold-25k" type="button" class="admin-btn admin-btn-amber" title="Adicionar 25.000 de ouro de teste">🪙 +25k</button>
          </div>
        </div>

        <div class="admin-hint">
          <code>WASD</code> mover • <code>E</code>/<code>Espaço</code> subir • <code>Q</code>/<code>Shift</code> descer • Arrastar girar • Scroll velocidade
        </div>

        <div class="admin-pins-section">
          <div class="admin-pins-header">
            <span id="admin-pins-count">Pinos (0)</span>
            <div class="admin-pins-actions">
              <button id="admin-btn-copy" type="button" class="admin-btn admin-btn-xs admin-btn-sky">📋 Copiar Relatório</button>
              <button id="admin-btn-clear" type="button" class="admin-btn admin-btn-xs admin-btn-danger">🗑️ Limpar Tudo</button>
            </div>
          </div>
          <div id="admin-pins-list" class="admin-pins-list"></div>
        </div>
      </div>
    `;
    document.body.appendChild(this.panel);

    this.panelBody = this.panel.querySelector('#admin-panel-body') as HTMLDivElement;
    this.btnCollapse = this.panel.querySelector('#admin-btn-collapse') as HTMLButtonElement;
    this.speedEl = this.panel.querySelector('#admin-speed') as HTMLSpanElement;
    this.coordsEl = this.panel.querySelector('#admin-coords') as HTMLSpanElement;
    this.btnOverview = this.panel.querySelector('#admin-btn-overview') as HTMLButtonElement;
    this.btnReturnPlayer = this.panel.querySelector('#admin-btn-return') as HTMLButtonElement;
    this.btnPinMode = this.panel.querySelector('#admin-btn-pin-mode') as HTMLButtonElement;
    this.btnToggleHud = this.panel.querySelector('#admin-btn-hud') as HTMLButtonElement;
    this.btnPauseCrowd = this.panel.querySelector('#admin-btn-pause') as HTMLButtonElement;
    this.btnGold1k = this.panel.querySelector('#admin-btn-gold-1k') as HTMLButtonElement;
    this.btnGold25k = this.panel.querySelector('#admin-btn-gold-25k') as HTMLButtonElement;
    this.pinsCountEl = this.panel.querySelector('#admin-pins-count') as HTMLSpanElement;
    this.btnCopy = this.panel.querySelector('#admin-btn-copy') as HTMLButtonElement;
    this.btnClear = this.panel.querySelector('#admin-btn-clear') as HTMLButtonElement;
    this.pinsListEl = this.panel.querySelector('#admin-pins-list') as HTMLDivElement;

    this.btnCollapse.addEventListener('click', () => {
      this.panelCollapsed = !this.panelCollapsed;
      this.panelBody.hidden = this.panelCollapsed;
      this.btnCollapse.textContent = this.panelCollapsed ? '▸' : '▾';
    });
    this.btnOverview.addEventListener('click', () => this.goToOverview());
    this.btnReturnPlayer.addEventListener('click', () => this.setActive(false));
    this.btnPinMode.addEventListener('click', () => this.setPinMode(!this.pinMode));
    this.btnToggleHud.addEventListener('click', () => this.toggleHudVisibility());
    this.btnPauseCrowd.addEventListener('click', () => this.togglePauseCrowd());
    this.btnGold1k.addEventListener('click', () => this.engine.addTestGold(1000));
    this.btnGold25k.addEventListener('click', () => this.engine.addTestGold(25000));
    this.btnCopy.addEventListener('click', () => void this.copyReport());
    this.btnClear.addEventListener('click', () => this.handleClearClick());

    // 4. Inline annotation popover
    this.popover = document.createElement('div');
    this.popover.id = 'admin-note-popover';
    this.popover.hidden = true;
    this.popover.innerHTML = `
      <div class="admin-popover-title">Novo Pino de Melhoria</div>
      <div id="admin-popover-meta" class="admin-popover-meta"></div>
      <input id="admin-popover-input" type="text" maxlength="200" placeholder="Digite uma anotação curta (ex.: ajustar árvore, iluminar arco)..." />
      <div class="admin-popover-actions">
        <button id="admin-popover-save" type="button" class="admin-btn admin-btn-gold">Salvar [Enter]</button>
        <button id="admin-popover-cancel" type="button" class="admin-btn admin-btn-muted">Cancelar [Esc]</button>
      </div>
    `;
    document.body.appendChild(this.popover);

    this.popoverMeta = this.popover.querySelector('#admin-popover-meta') as HTMLDivElement;
    this.popoverInput = this.popover.querySelector('#admin-popover-input') as HTMLInputElement;
    this.btnSaveNote = this.popover.querySelector('#admin-popover-save') as HTMLButtonElement;
    this.btnCancelNote = this.popover.querySelector('#admin-popover-cancel') as HTMLButtonElement;

    this.btnSaveNote.addEventListener('click', () => this.commitPendingPin());
    this.btnCancelNote.addEventListener('click', () => this.cancelPendingPin());
    this.popoverInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        this.commitPendingPin();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        this.cancelPendingPin();
      }
    });
  }

  private bindEvents(): void {
    const canvas = this.engine.getCanvas();
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('mousemove', this.onMouseMove);
    window.addEventListener('mouseup', this.onMouseUp);
    window.addEventListener('blur', this.onBlur);
    canvas.addEventListener('mousedown', this.onCanvasMouseDown);
    canvas.addEventListener('wheel', this.onCanvasWheel, { passive: false });
  }

  private isInputFocused(): boolean {
    const el = document.activeElement;
    return (
      el instanceof HTMLInputElement ||
      el instanceof HTMLTextAreaElement ||
      el?.getAttribute('contenteditable') === 'true'
    );
  }

  private onBlur = (): void => {
    this.keys.clear();
    this.isDragging = false;
  };

  private onKeyDown = (e: KeyboardEvent): void => {
    if (e.code === 'F9') {
      e.preventDefault();
      if (document.activeElement instanceof HTMLElement && this.isInputFocused()) {
        document.activeElement.blur();
      }
      this.toggleActive();
      return;
    }

    if (!this.active) return;

    if (this.pendingPin) {
      if (e.code === 'Escape') {
        e.preventDefault();
        this.cancelPendingPin();
      }
      return;
    }

    if (this.isInputFocused()) return;

    if (e.code === 'Space') {
      e.preventDefault();
    }
    if (e.code === 'Escape' && this.pinMode) {
      e.preventDefault();
      this.setPinMode(false);
      return;
    }
    this.keys.add(e.code);
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private onCanvasMouseDown = (e: MouseEvent): void => {
    if (!this.active) return;
    if (e.button !== 0 && e.button !== 2) return;
    this.isDragging = true;
    this.dragButton = e.button;
    this.dragStartX = e.clientX;
    this.dragStartY = e.clientY;
    this.lastMouseX = e.clientX;
    this.lastMouseY = e.clientY;
    this.dragMoved = 0;
  };

  private onMouseMove = (e: MouseEvent): void => {
    if (!this.active || !this.isDragging) return;
    const dx = e.clientX - this.lastMouseX;
    const dy = e.clientY - this.lastMouseY;
    this.lastMouseX = e.clientX;
    this.lastMouseY = e.clientY;
    this.dragMoved = Math.max(this.dragMoved, Math.hypot(e.clientX - this.dragStartX, e.clientY - this.dragStartY));

    const sens = 0.0042;
    this.adminYaw -= dx * sens;
    this.adminPitch = THREE.MathUtils.clamp(this.adminPitch - dy * sens, -1.48, 1.35);
  };

  private onMouseUp = (e: MouseEvent): void => {
    if (!this.isDragging) return;
    const wasLeftClick = this.dragButton === 0 && e.button === 0 && this.dragMoved <= 5;
    this.isDragging = false;
    this.dragButton = -1;

    if (this.active && wasLeftClick && this.pinMode) {
      this.pickAndOpenPopover(e.clientX, e.clientY);
    }
  };

  private onCanvasWheel = (e: WheelEvent): void => {
    if (!this.active) return;
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.16 : 1 / 1.16;
    this.adminSpeed = THREE.MathUtils.clamp(this.adminSpeed * factor, 6, 120);
    this.speedEl.textContent = `Vel: ${Math.round(this.adminSpeed)} m/s`;
  };

  public toggleActive(): void {
    this.setActive(!this.active);
  }

  public setActive(next: boolean): void {
    if (next === this.active) return;
    this.active = next;
    this.keys.clear();
    this.isDragging = false;

    if (next) {
      const p = this.engine.getPlayerPose();
      if (!this.initializedPose || this.engine.getPhase() === 'playing') {
        this.adminPos.set(p.x, Math.max(p.y + 10, 14), p.z + 6);
        this.adminYaw = p.yaw;
        this.adminPitch = -0.45;
        this.initializedPose = true;
      }
      this.engine.setAdminInspectActive(true);
      this.applyCameraTransform();
      this.pinsGroup.visible = true;
      this.pinLabelsContainer.hidden = false;
      this.panel.hidden = false;
      document.body.classList.add('admin-inspect-active');
    } else {
      this.cancelPendingPin();
      this.setPinMode(false);
      this.pinsGroup.visible = false;
      this.pinLabelsContainer.hidden = true;
      this.panel.hidden = true;
      document.body.classList.remove('admin-inspect-active');
      this.engine.setAdminInspectActive(false);
    }

    this.updateToggleVisual();
  }

  private setPinMode(enabled: boolean): void {
    this.pinMode = enabled;
    this.btnPinMode.classList.toggle('is-armed', enabled);
    this.btnPinMode.textContent = enabled ? '🎯 Clique no 3D...' : '📍 Marcar Ponto';
    this.engine.getCanvas().style.cursor = enabled ? 'crosshair' : '';
    if (!enabled) {
      this.cancelPendingPin();
    }
  }

  private toggleHudVisibility(): void {
    this.hudHidden = !this.hudHidden;
    document.body.classList.toggle('admin-hud-hidden', this.hudHidden);
    this.btnToggleHud.textContent = this.hudHidden ? '👁️ Exibir HUD' : '👁️ Ocultar HUD';
    this.btnToggleHud.classList.toggle('is-armed', this.hudHidden);
  }

  private togglePauseCrowd(): void {
    const paused = !this.engine.isCrowdPaused();
    this.engine.setCrowdPaused(paused);
    this.btnPauseCrowd.textContent = paused ? '▶️ Retomar Multidão' : '⏸️ Pausar Multidão';
    this.btnPauseCrowd.classList.toggle('is-armed', paused);
    this.updateToggleVisual();
  }

  private updateToggleVisual(): void {
    const paused = this.engine.isCrowdPaused();
    this.toggleBtn.classList.toggle('is-active', this.active);
    this.toggleBtn.textContent = `🛠️ Admin [F9]${paused ? ' ⏸' : ''}`;
  }

  private goToOverview(): void {
    this.adminPos.set(36, 68, 52);
    this.lookAtPoint(0, 2, -26);
    this.applyCameraTransform();
  }

  private teleportToPin(pin: AdminPin): void {
    this.adminPos.set(pin.camPos.x, pin.camPos.y, pin.camPos.z);
    if (
      Math.hypot(pin.x - pin.camPos.x, pin.y - pin.camPos.y, pin.z - pin.camPos.z) > 0.25
    ) {
      this.lookAtPoint(pin.x, pin.y, pin.z);
    } else {
      this.adminYaw = pin.camYaw;
      this.adminPitch = pin.camPitch;
    }
    this.applyCameraTransform();
  }

  private lookAtPoint(tx: number, ty: number, tz: number): void {
    const dx = tx - this.adminPos.x;
    const dy = ty - this.adminPos.y;
    const dz = tz - this.adminPos.z;
    const horiz = Math.hypot(dx, dz);
    this.adminYaw = Math.atan2(-dx, -dz);
    this.adminPitch = THREE.MathUtils.clamp(Math.atan2(dy, Math.max(0.001, horiz)), -1.48, 1.35);
  }

  private applyCameraTransform(): void {
    const cam = this.engine.getCamera();
    cam.position.copy(this.adminPos);
    cam.rotation.order = 'YXZ';
    cam.rotation.y = this.adminYaw;
    cam.rotation.x = this.adminPitch;
    cam.rotation.z = 0;
    cam.updateMatrixWorld();
  }

  private pickAndOpenPopover(clientX: number, clientY: number): void {
    const canvas = this.engine.getCanvas();
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    this.ndc.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1
    );

    const cam = this.engine.getCamera();
    this.raycaster.setFromCamera(this.ndc, cam);

    const roots = this.engine.getScene().children.filter((c) => c !== this.pinsGroup);
    const hits = this.raycaster.intersectObjects(roots, true);
    const solidHit = hits.find((h) => isVisiblySolid(h.object));
    if (!solidHit) return;

    cam.getWorldDirection(this.tmpDir).normalize();
    const objectName = describeHitObject(solidHit);
    this.pendingPin = {
      id: this.nextId,
      x: round2(solidHit.point.x),
      y: round2(solidHit.point.y),
      z: round2(solidHit.point.z),
      objectName,
      camPos: { x: round2(this.adminPos.x), y: round2(this.adminPos.y), z: round2(this.adminPos.z) },
      camDir: { x: round2(this.tmpDir.x), y: round2(this.tmpDir.y), z: round2(this.tmpDir.z) },
      camYaw: round2(this.adminYaw),
      camPitch: round2(this.adminPitch),
    };

    this.clearPreviewMarker();
    this.previewMarker = this.buildMarkerGroup(this.previewStemMat, this.previewHeadMat, this.previewRingMat);
    this.previewMarker.position.set(solidHit.point.x, solidHit.point.y, solidHit.point.z);
    this.pinsGroup.add(this.previewMarker);

    this.popoverMeta.textContent = `#${this.pendingPin.id} • (${fmtCoord(this.pendingPin.x)}, ${fmtCoord(this.pendingPin.y)}, ${fmtCoord(this.pendingPin.z)}) • ${objectName}`;
    this.popoverInput.value = '';
    this.popover.hidden = false;
    window.setTimeout(() => this.popoverInput.focus(), 0);
  }

  private clearPreviewMarker(): void {
    if (this.previewMarker) {
      this.pinsGroup.remove(this.previewMarker);
      this.previewMarker = null;
    }
  }

  private cancelPendingPin(): void {
    this.pendingPin = null;
    this.popover.hidden = true;
    this.clearPreviewMarker();
  }

  private commitPendingPin(): void {
    if (!this.pendingPin) return;
    const note = this.popoverInput.value.trim() || 'Ponto de melhoria';
    const pin: AdminPin = { ...this.pendingPin, note };
    this.nextId += 1;
    this.pins.push(pin);
    saveStoredPins({ nextId: this.nextId, pins: this.pins });
    this.createPinMesh(pin);
    this.cancelPendingPin();
    this.renderPinList();
  }

  private deletePin(id: number): void {
    this.pins = this.pins.filter((p) => p.id !== id);
    const mesh = this.pinMeshes.get(id);
    if (mesh) {
      this.pinsGroup.remove(mesh);
      this.pinMeshes.delete(id);
    }
    const badge = this.badgeEls.get(id);
    if (badge) {
      badge.remove();
      this.badgeEls.delete(id);
    }
    saveStoredPins({ nextId: this.nextId, pins: this.pins });
    this.renderPinList();
  }

  private handleClearClick(): void {
    if (this.pins.length === 0) return;
    if (!this.clearArmed) {
      this.clearArmed = true;
      this.btnClear.textContent = 'Confirmar?';
      window.clearTimeout(this.clearConfirmTimer);
      this.clearConfirmTimer = window.setTimeout(() => {
        this.clearArmed = false;
        this.btnClear.textContent = '🗑️ Limpar Tudo';
      }, 3000);
      return;
    }

    window.clearTimeout(this.clearConfirmTimer);
    this.clearArmed = false;
    this.btnClear.textContent = '🗑️ Limpar Tudo';

    for (const mesh of this.pinMeshes.values()) this.pinsGroup.remove(mesh);
    this.pinMeshes.clear();
    for (const badge of this.badgeEls.values()) badge.remove();
    this.badgeEls.clear();
    this.pins = [];
    this.nextId = 1;
    saveStoredPins({ nextId: this.nextId, pins: this.pins });
    this.renderPinList();
  }

  private async copyReport(): Promise<void> {
    const lines: string[] = [
      '=== RELATÓRIO DE INSPEÇÃO — MURALHA CAÓTICA 3D ===',
      `Total de pinos: ${this.pins.length}`,
      '',
    ];
    if (this.pins.length === 0) {
      lines.push('(Nenhum pino marcado ainda.)');
    } else {
      for (const pin of this.pins) {
        lines.push(`#${pin.id} — ${pin.note}`);
        lines.push(`- Coordenadas: (${fmtCoord(pin.x)}, ${fmtCoord(pin.y)}, ${fmtCoord(pin.z)})`);
        lines.push(`- Objeto: ${pin.objectName}`);
        lines.push(
          `- Câmera: pos (${fmtCoord(pin.camPos.x)}, ${fmtCoord(pin.camPos.y)}, ${fmtCoord(pin.camPos.z)}) | dir (${fmtCoord(pin.camDir.x)}, ${fmtCoord(pin.camDir.y)}, ${fmtCoord(pin.camDir.z)})`
        );
        lines.push('');
      }
    }

    const ok = await copyTextToClipboard(lines.join('\n').trim());
    this.btnCopy.textContent = ok ? '✓ Copiado!' : '✕ Falha';
    window.clearTimeout(this.copyResetTimer);
    this.copyResetTimer = window.setTimeout(() => {
      this.btnCopy.textContent = '📋 Copiar Relatório';
    }, 2000);
  }

  private buildMarkerGroup(
    stemMat: THREE.MeshBasicMaterial,
    headMat: THREE.MeshBasicMaterial,
    ringMat: THREE.MeshBasicMaterial
  ): THREE.Group {
    const g = new THREE.Group();
    const stem = new THREE.Mesh(this.stemGeo, stemMat);
    stem.position.y = 1.6;
    const head = new THREE.Mesh(this.headGeo, headMat);
    head.position.y = 3.3;
    const ring = new THREE.Mesh(this.ringGeo, ringMat);
    ring.position.y = 0.08;
    g.add(stem, head, ring);
    return g;
  }

  private createPinMesh(pin: AdminPin): void {
    const g = this.buildMarkerGroup(this.stemMat, this.headMat, this.ringMat);
    g.name = `AdminPin_${pin.id}`;
    g.position.set(pin.x, pin.y, pin.z);
    this.pinsGroup.add(g);
    this.pinMeshes.set(pin.id, g);

    const badge = document.createElement('button');
    badge.type = 'button';
    badge.className = 'admin-pin-badge';
    badge.textContent = `#${pin.id}`;
    badge.title = `${pin.note} (${pin.objectName})`;
    badge.addEventListener('click', (e) => {
      e.stopPropagation();
      this.teleportToPin(pin);
    });
    this.pinLabelsContainer.appendChild(badge);
    this.badgeEls.set(pin.id, badge);
  }

  private renderPinList(): void {
    this.pinsCountEl.textContent = `Pinos (${this.pins.length})`;
    this.pinsListEl.innerHTML = '';

    if (this.pins.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'admin-empty';
      empty.textContent = 'Ative "Marcar Ponto" e clique em qualquer lugar do mapa.';
      this.pinsListEl.appendChild(empty);
      return;
    }

    for (const pin of this.pins) {
      const row = document.createElement('div');
      row.className = 'admin-pin-item';

      const info = document.createElement('div');
      info.className = 'admin-pin-info';

      const top = document.createElement('div');
      top.className = 'admin-pin-title';
      top.textContent = `#${pin.id} — ${pin.note}`;

      const meta = document.createElement('div');
      meta.className = 'admin-pin-meta';
      meta.textContent = `(${fmtCoord(pin.x)}, ${fmtCoord(pin.y)}, ${fmtCoord(pin.z)}) • ${pin.objectName}`;

      info.append(top, meta);

      const actions = document.createElement('div');
      actions.className = 'admin-pin-item-actions';

      const btnGo = document.createElement('button');
      btnGo.type = 'button';
      btnGo.className = 'admin-btn admin-btn-xs admin-btn-sky';
      btnGo.textContent = 'Ir';
      btnGo.title = 'Teleportar câmera para este pino';
      btnGo.addEventListener('click', () => this.teleportToPin(pin));

      const btnDel = document.createElement('button');
      btnDel.type = 'button';
      btnDel.className = 'admin-btn admin-btn-xs admin-btn-danger';
      btnDel.textContent = '✕';
      btnDel.title = 'Apagar pino';
      btnDel.addEventListener('click', () => this.deletePin(pin.id));

      actions.append(btnGo, btnDel);
      row.append(info, actions);
      this.pinsListEl.appendChild(row);
    }
  }

  private onFrame = (dt: number): void => {
    if (!this.active) return;
    this.elapsed += dt;

    // Flight movement
    let fwd = 0;
    let right = 0;
    let up = 0;
    if (!this.isInputFocused()) {
      if (this.keys.has('KeyW')) fwd += 1;
      if (this.keys.has('KeyS')) fwd -= 1;
      if (this.keys.has('KeyD')) right += 1;
      if (this.keys.has('KeyA')) right -= 1;
      if (this.keys.has('KeyE') || this.keys.has('Space')) up += 1;
      if (this.keys.has('KeyQ') || this.keys.has('ShiftLeft') || this.keys.has('ShiftRight')) up -= 1;
    }

    if (fwd !== 0 || right !== 0 || up !== 0) {
      const len = Math.hypot(fwd, right, up);
      fwd /= len;
      right /= len;
      up /= len;
      const sin = Math.sin(this.adminYaw);
      const cos = Math.cos(this.adminYaw);
      this.adminPos.x += (-sin * fwd + cos * right) * this.adminSpeed * dt;
      this.adminPos.z += (-cos * fwd - sin * right) * this.adminSpeed * dt;
      this.adminPos.y += up * this.adminSpeed * dt;

      this.adminPos.x = THREE.MathUtils.clamp(this.adminPos.x, -185, 185);
      this.adminPos.y = THREE.MathUtils.clamp(this.adminPos.y, 1.5, 145);
      this.adminPos.z = THREE.MathUtils.clamp(this.adminPos.z, -200, 125);
    }

    this.applyCameraTransform();

    // Gentle pulse on temporary preview pin
    if (this.previewMarker) {
      const s = 1 + Math.sin(this.elapsed * 6.5) * 0.14;
      this.previewMarker.scale.set(s, s, s);
    }

    // Update live coordinates display (~12Hz)
    this.coordsThrottle += dt;
    if (this.coordsThrottle >= 0.08) {
      this.coordsThrottle = 0;
      const txt = `(${this.adminPos.x.toFixed(1)}, ${this.adminPos.y.toFixed(1)}, ${this.adminPos.z.toFixed(1)})`;
      if (txt !== this.lastCoordsText) {
        this.lastCoordsText = txt;
        this.coordsEl.textContent = txt;
      }
    }

    // Project visible 3D pin labels onto viewport
    const cam = this.engine.getCamera();
    const w = window.innerWidth;
    const h = window.innerHeight;
    for (const pin of this.pins) {
      const el = this.badgeEls.get(pin.id);
      if (!el) continue;
      this.projVec.set(pin.x, pin.y + 3.9, pin.z);
      // Skip pins behind camera plane
      this.tmpLook.copy(this.projVec).sub(cam.position);
      cam.getWorldDirection(this.tmpDir);
      if (this.tmpLook.dot(this.tmpDir) <= 0.1) {
        el.style.display = 'none';
        continue;
      }
      this.projVec.project(cam);
      if (this.projVec.z < -1 || this.projVec.z > 1) {
        el.style.display = 'none';
        continue;
      }
      const sx = (this.projVec.x * 0.5 + 0.5) * w;
      const sy = (-this.projVec.y * 0.5 + 0.5) * h;
      if (sx < -40 || sx > w + 40 || sy < -40 || sy > h + 40) {
        el.style.display = 'none';
        continue;
      }
      el.style.display = '';
      el.style.transform = `translate(-50%, -100%) translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px)`;
    }
  };
}
