import './style.css';
import {
  CLAN_ORDER,
  CLANS,
  getClanUpgradeCost,
  getScaledEnemyGold,
  getScaledEnemyHp,
} from './game/clans';
import { ELEMENT_ORDER, ELEMENTS } from './game/elements';
import { AdminInspector, isAdminUrlEnabled } from './game/admin';
import { CastleDefenseEngine } from './game/engine';
import { CLASS_META, getUpgradeCost, isClassComplete, MAPA_META, UPGRADES } from './game/upgrades';
import type { ClanId, HudSnapshot, StationId } from './game/types';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const floatingLayer = document.getElementById('floating-layer') as HTMLElement;

const titleScreen = document.getElementById('title-screen')!;
const btnPlay = document.getElementById('btn-play')!;
const btnContinue = document.getElementById('btn-continue')!;

const hud = document.getElementById('hud')!;
const hudGold = document.getElementById('hud-gold')!;
const hudGpm = document.getElementById('hud-gpm')!;
const hudKpm = document.getElementById('hud-kpm')!;
const hudNpcAlert = document.getElementById('hud-npc-alert')!;
const hudClansWar = document.getElementById('hud-clans-war')!;
const hudClasses = document.getElementById('hud-classes')!;
const hudKills = document.getElementById('hud-kills')!;
const btnMute = document.getElementById('btn-mute')!;
const btnToggleCombos = document.getElementById('btn-toggle-combos')!;
const combosCard = document.getElementById('combos-card')!;

const pinataPanel = document.getElementById('pinata-panel')!;
const pinataName = document.getElementById('pinata-name')!;
const pinataWeak = document.getElementById('pinata-weak')!;
const pinataHpBar = document.getElementById('pinata-hp-bar') as HTMLElement;

const crosshairCharge = document.getElementById('crosshair-charge')!;
const crosshairDot = document.getElementById('crosshair-dot')!;
const hitmarker = document.getElementById('hitmarker')!;
const warBanner = document.getElementById('war-banner')!;
const warBannerTitle = document.getElementById('war-banner-title')!;
const warBannerSub = document.getElementById('war-banner-sub')!;
const comboBanner = document.getElementById('combo-banner')!;
const comboBannerIcon = document.getElementById('combo-banner-icon')!;
const comboBannerName = document.getElementById('combo-banner-name')!;
const comboBannerHits = document.getElementById('combo-banner-hits')!;
const interactPrompt = document.getElementById('interact-prompt')!;
const aimHint = document.getElementById('aim-hint')!;
const elementBar = document.getElementById('element-bar')!;

const npcScreen = document.getElementById('npc-screen')!;
const npcTitle = document.getElementById('npc-title')!;
const npcBonusText = document.getElementById('npc-bonus-text')!;
const npcGold = document.getElementById('npc-gold')!;
const npcCompleteBanner = document.getElementById('npc-complete-banner')!;
const allyModeBar = document.getElementById('ally-mode-bar')!;
const btnModePrepare = document.getElementById('btn-mode-prepare')!;
const btnModeDetonate = document.getElementById('btn-mode-detonate')!;
const npcUpgradesSection = document.getElementById('npc-upgrades-section')!;
const npcUpgradesGrid = document.getElementById('npc-upgrades-grid')!;
const warMapSection = document.getElementById('war-map-section')!;
const warMapPins = document.getElementById('war-map-pins')!;
const warMapCard = document.getElementById('war-map-card')!;
const btnCloseNpc = document.getElementById('btn-close-npc')!;

const celebrationScreen = document.getElementById('celebration-screen')!;
const statTotalGold = document.getElementById('stat-total-gold')!;
const statKills = document.getElementById('stat-kills')!;
const statCombo = document.getElementById('stat-combo')!;
const statLaunch = document.getElementById('stat-launch')!;
const btnKeepPlaying = document.getElementById('btn-keep-playing')!;
const btnRestart = document.getElementById('btn-restart')!;

let hitmarkerTimer = 0;
let lastComboKey = -1;
let lastWarKey = -1;
let selectedMapClan: ClanId = 'goblin';
let lastSnap: HudSnapshot | null = null;
let lastWarMapSig = '';
let lastStationSig = '';
let lastElBarSig = '';

function fmt(n: number): string {
  return Math.floor(n).toLocaleString('pt-BR');
}

function renderPips(level: number): string {
  const isMax = level >= 5;
  let html = '<span class="level-pips">';
  for (let i = 1; i <= 5; i++) {
    html += `<span class="pip${i <= level ? (isMax ? ' maxed' : ' filled') : ''}"></span>`;
  }
  html += '</span>';
  return html;
}

function renderWarMap(snap: HudSnapshot, force = false): void {
  const sig = `${selectedMapClan}|${Math.floor(snap.gold)}|${snap.activeWarCount}|${CLAN_ORDER.map((id) => `${snap.clans[id].level}:${snap.clans[id].enabled ? 1 : 0}`).join(',')}`;
  if (!force && sig === lastWarMapSig) return;
  lastWarMapSig = sig;

  const allMaxed = isClassComplete('mapa', snap.upgrades, snap.clans);
  npcTitle.textContent = `${MAPA_META.npcIcon} ${MAPA_META.npcName} — ${MAPA_META.name}`;
  npcBonusText.textContent = MAPA_META.bonusText;
  npcGold.textContent = fmt(snap.gold);
  npcCompleteBanner.hidden = !allMaxed;
  if (allMaxed) {
    npcCompleteBanner.textContent = '★ DECRETO SUPREMO ATIVO — +75% Ouro Global em todos os abates!';
  }

  warMapPins.innerHTML = '';
  for (const id of CLAN_ORDER) {
    const def = CLANS[id];
    const st = snap.clans[id];
    const isLocked = st.level <= 0;
    const isTruce = st.level > 0 && !st.enabled;
    const isMax = st.level >= 5;
    const cost = getClanUpgradeCost(id, st.level);
    const affordable = !isMax && snap.gold >= cost;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = [
      'map-pin',
      id === selectedMapClan ? 'selected' : '',
      isLocked ? 'locked' : '',
      isTruce ? 'truce' : '',
      isMax ? 'maxed' : '',
      affordable ? 'affordable' : '',
    ]
      .filter(Boolean)
      .join(' ');
    btn.style.left = `${def.mapX}%`;
    btn.style.top = `${def.mapY}%`;

    const badge = isLocked
      ? `🪙 ${fmt(cost)}`
      : isTruce
      ? '🏳️ EM TRÉGUA'
      : isMax
      ? '★ MÁX'
      : `${st.level}/5`;

    const dotCol = isLocked ? '#64748b' : isTruce ? '#f8fafc' : isMax ? '#ffd43b' : def.regionColor;
    btn.innerHTML = `
      <span class="map-pin-dot" style="background:${dotCol}"></span>
      <span class="map-pin-icon">${def.icon}</span>
      <span class="map-pin-label">${def.name.replace('Acampamento ', '').replace('Fortaleza dos ', '').replace('Pináculo das ', '').replace('Aldeia dos ', '').replace('Cripta dos ', '').replace('Cidadela ', '').replace('Ordem de ', '').replace('Fenda das ', '').replace('Clã dos ', '')}</span>
      <span class="map-pin-badge${isTruce ? ' truce-badge' : ''}">${badge}</span>
    `;
    btn.addEventListener('click', () => {
      selectedMapClan = id;
      if (lastSnap) renderWarMap(lastSnap, true);
    });
    warMapPins.appendChild(btn);
  }

  // Selected Region Card
  const def = CLANS[selectedMapClan];
  const st = snap.clans[selectedMapClan];
  const isLocked = st.level <= 0;
  const isTruce = st.level > 0 && !st.enabled;
  const isMax = st.level >= 5;
  const cost = getClanUpgradeCost(selectedMapClan, st.level);
  const canBuy = !isMax && snap.gold >= cost;
  const nextLv = Math.max(1, st.level);
  const scaledGold = getScaledEnemyGold(def, nextLv);
  const scaledHp = getScaledEnemyHp(def, nextLv);
  const isOnlyActive = st.enabled && snap.activeWarCount <= 1;

  warMapCard.innerHTML = `
    <div>
      <div class="clan-stripe" style="background:${isTruce ? '#f4f7fa' : def.regionColor}; margin-bottom:10px"></div>
      <div class="map-card-header">
        <span class="upgrade-icon">${def.icon}</span>
        <div>
          <h3>${def.name}</h3>
          <p><strong>${def.enemyName}</strong> • ${isLocked ? 'Portão fechado (coberto por bruma)' : isTruce ? '🏳️ EM TRÉGUA TEMPORÁRIA' : '⚔️ Em guerra ativa'}</p>
        </div>
      </div>

      <div class="upgrade-meta" style="margin:12px 0">
        ${renderPips(st.level)}
        <span>${isMax ? '<span class="max-stamp">★ MÁX</span>' : `Nível ${st.level}/5`}</span>
      </div>

      <p style="font-size:12.5px; color:#cbd5e1; line-height:1.45; margin-bottom:10px">${def.roleNote}</p>

      <div class="clan-tags" style="margin-bottom:12px">
        <span class="tag-weak">${def.weakLabel}</span>
        ${def.resistLabel ? `<span class="tag-resist">${def.resistLabel}</span>` : ''}
      </div>

      <div class="map-card-stats">
        <div><span>Ouro base</span><strong>🪙 ${fmt(scaledGold)}</strong></div>
        <div><span>HP base</span><strong>❤️ ${fmt(scaledHp)}</strong></div>
        <div><span>Status</span><strong>${isLocked ? 'Bloqueado' : isTruce ? 'Em Trégua' : 'Ativo'}</strong></div>
        <div><span>Na encosta</span><strong>${isLocked || isTruce ? '0' : `${st.level * 16} tropas`}</strong></div>
      </div>
    </div>

    <div class="map-card-actions">
      ${
        isLocked
          ? `<button id="map-btn-buy" class="btn-medieval btn-gold btn-sm" ${canBuy ? '' : 'disabled'}>
              ⚔️ Decretar Guerra (${fmt(cost)} 🪙)
            </button>`
          : isMax
          ? `<button class="btn-medieval btn-lime btn-sm" disabled>✓ CLÃ NO MÁXIMO (5/5)</button>`
          : `<button id="map-btn-buy" class="btn-medieval btn-gold btn-sm" ${canBuy ? '' : 'disabled'}>
              ⬆ Evoluir Clã (${st.level} → ${st.level + 1}) • ${fmt(cost)} 🪙
            </button>`
      }
      ${
        !isLocked
          ? `<button id="map-btn-truce" class="btn-medieval btn-sm ${isTruce ? 'btn-lime' : 'btn-slate'}" ${isOnlyActive ? 'disabled' : ''}>
              ${isTruce ? '⚔️ Retomar Guerra' : '🏳️ Declarar Trégua'}
            </button>`
          : ''
      }
      ${isOnlyActive ? `<div class="truce-warning">Mantenha ao menos 1 clã em guerra</div>` : ''}
    </div>
  `;

  warMapCard.querySelector('#map-btn-buy')?.addEventListener('click', () => {
    engine.buyOrDeclareClan(selectedMapClan);
  });
  warMapCard.querySelector('#map-btn-truce')?.addEventListener('click', () => {
    engine.toggleClan(selectedMapClan);
  });
}

function renderStationModal(snap: HudSnapshot, stationId: StationId): void {
  if (stationId === 'mapa') {
    lastStationSig = '';
    allyModeBar.hidden = true;
    npcUpgradesSection.hidden = true;
    warMapSection.hidden = false;
    renderWarMap(snap);
    return;
  }

  lastWarMapSig = '';
  warMapSection.hidden = true;
  npcUpgradesSection.hidden = false;

  const items = UPGRADES.filter((u) => u.classId === stationId);
  const sig = `${stationId}|${Math.floor(snap.gold)}|${snap.allyMode}|${items.map((u) => snap.upgrades[u.id]).join(',')}`;
  if (sig === lastStationSig) return;
  lastStationSig = sig;

  const meta = CLASS_META[stationId];
  const complete = isClassComplete(stationId, snap.upgrades, snap.clans);

  npcTitle.textContent = `${meta.npcIcon} ${meta.npcName} — ${meta.name}`;
  npcBonusText.textContent = meta.bonusText;
  npcGold.textContent = fmt(snap.gold);
  npcCompleteBanner.hidden = !complete;
  if (complete) {
    npcCompleteBanner.textContent =
      stationId === 'rei'
        ? '★ BÔNUS REAL ATIVO — Dourados 7x ouro e Gigantes 4x ouro!'
        : '★ CLASSE 5/5 COMPLETA — Bônus Permanente Ativo!';
  }

  allyModeBar.hidden = stationId !== 'muralha';
  if (stationId === 'muralha') {
    btnModePrepare.className = `btn-medieval btn-sm ${snap.allyMode === 'prepare' ? 'btn-sky' : 'btn-muted'}`;
    btnModeDetonate.className = `btn-medieval btn-sm ${snap.allyMode === 'detonate' ? 'btn-gold' : 'btn-muted'}`;
  }

  npcUpgradesGrid.innerHTML = '';
  for (const def of items) {
    const lv = snap.upgrades[def.id];
    const maxed = lv >= 5;
    const cost = getUpgradeCost(def, lv);
    const canAfford = !maxed && snap.gold >= cost;

    const card = document.createElement('div');
    card.className = `upgrade-card${maxed ? ' is-maxed' : ''}`;
    card.innerHTML = `
      <div class="upgrade-top">
        <span class="upgrade-icon">${def.icon}</span>
        <div class="upgrade-info">
          <h3>${def.name}</h3>
          <p>${def.description}</p>
        </div>
      </div>
      <div class="upgrade-meta">
        ${renderPips(lv)}
        ${maxed ? '<span class="max-stamp">★ MÁX</span>' : `<span>${lv}/5</span>`}
      </div>
      <button class="btn-medieval btn-sm ${maxed ? 'btn-lime' : 'btn-gold'}" ${canAfford ? '' : 'disabled'}>
        ${maxed ? '✓ COMPLETO' : `🪙 ${fmt(cost)}`}
      </button>
    `;
    card.querySelector('button')!.addEventListener('click', () => engine.buyUpgrade(def.id));
    npcUpgradesGrid.appendChild(card);
  }
}

function renderElementBar(snap: HudSnapshot): void {
  const sig = `${snap.activeElement}|${ELEMENT_ORDER.map((e) => (engine.isElementUnlocked(e) ? 1 : 0)).join('')}`;
  if (sig === lastElBarSig) return;
  lastElBarSig = sig;

  elementBar.innerHTML = '';
  for (const elId of ELEMENT_ORDER) {
    const cfg = ELEMENTS[elId];
    const unlocked = engine.isElementUnlocked(elId);
    const isActive = snap.activeElement === elId;
    const btn = document.createElement('button');
    btn.className = `slot-btn${isActive ? ' active' : ''}${unlocked ? '' : ' locked'}`;
    if (isActive) btn.style.background = cfg.hex;
    btn.title = unlocked ? cfg.description : 'Desbloqueie com o Alquimista no pátio!';
    btn.innerHTML = `
      <span class="slot-key">${cfg.key}</span>
      <span class="slot-icon">${unlocked ? cfg.icon : '🔒'}</span>
      <span class="slot-name">${cfg.shortName}</span>
    `;
    btn.addEventListener('click', () => engine.setElement(elId));
    elementBar.appendChild(btn);
  }
}

function onHud(snap: HudSnapshot): void {
  lastSnap = snap;
  titleScreen.hidden = snap.phase !== 'title';
  hud.hidden = snap.phase !== 'playing' && snap.phase !== 'npc';
  npcScreen.hidden = snap.phase !== 'npc';
  celebrationScreen.hidden = snap.phase !== 'celebration';
  btnContinue.hidden = !snap.hasSave;

  if (snap.phase === 'title') return;

  hudGold.textContent = fmt(snap.gold);
  hudGpm.textContent = `${fmt(snap.goldPerMin)} 🪙/min`;
  hudKpm.textContent = `${fmt(snap.killsPerMin)} abates/min`;

  if (snap.affordableStationCount > 0) {
    hudNpcAlert.hidden = false;
    hudNpcAlert.textContent =
      snap.affordableStationCount === 1
        ? '❗ 1 estação com melhoria no pátio'
        : `❗ ${snap.affordableStationCount} estações com melhoria no pátio`;
  } else {
    hudNpcAlert.hidden = true;
  }

  hudClansWar.textContent = `${snap.activeWarCount}/9`;
  hudClasses.textContent = `${snap.completedClassesCount}/6`;
  hudKills.textContent = fmt(snap.totalDefeated);
  btnMute.textContent = snap.muted ? '🔇' : '🔊';
  combosCard.hidden = !snap.showCombos;

  const elCfg = ELEMENTS[snap.activeElement];
  crosshairDot.setAttribute('fill', elCfg.hex);
  crosshairCharge.setAttribute('stroke', elCfg.hex);
  crosshairCharge.setAttribute('stroke-dashoffset', (119.4 * (1 - snap.charge01)).toFixed(1));

  pinataPanel.hidden = !snap.activePinata;
  if (snap.activePinata) {
    pinataName.textContent = snap.activePinata.clanId === 'demon' ? '👑 REI DEMÔNIO' : '👹 TROLL DE CERCO';
    if (snap.activePinata.weakness) {
      const wCfg = ELEMENTS[snap.activePinata.weakness];
      pinataWeak.textContent = `${wCfg.icon} ${wCfg.shortName} (2.5x)`;
      pinataWeak.style.borderColor = wCfg.hex;
    } else {
      pinataWeak.textContent = '💥 Combos (2.5x)';
      pinataWeak.style.borderColor = '#b8ff1a';
    }
    pinataHpBar.style.width = `${((snap.activePinata.hp / snap.activePinata.maxHp) * 100).toFixed(1)}%`;
  }

  if (snap.warBanner) {
    warBanner.hidden = false;
    warBannerTitle.textContent = snap.warBanner.title;
    warBannerTitle.style.color = snap.warBanner.colorHex;
    warBannerSub.textContent = snap.warBanner.sub;
    if (snap.warBanner.key !== lastWarKey) {
      lastWarKey = snap.warBanner.key;
      warBanner.style.animation = 'none';
      void warBanner.offsetWidth;
      warBanner.style.animation = '';
    }
  } else {
    warBanner.hidden = true;
  }

  if (snap.comboBanner) {
    comboBanner.hidden = false;
    comboBannerIcon.textContent = snap.comboBanner.icon;
    comboBannerName.textContent = snap.comboBanner.name;
    comboBannerName.style.color = snap.comboBanner.colorHex;
    comboBannerHits.textContent =
      snap.comboBanner.hits > 0
        ? `x${snap.comboBanner.hits} inimigos atingidos`
        : 'Detonação elemental!';
    if (snap.comboBanner.key !== lastComboKey) {
      lastComboKey = snap.comboBanner.key;
      comboBanner.style.animation = 'none';
      void comboBanner.offsetWidth;
      comboBanner.style.animation = '';
    }
  } else {
    comboBanner.hidden = true;
  }

  if (snap.interactionPrompt && snap.phase === 'playing') {
    interactPrompt.hidden = false;
    interactPrompt.textContent = snap.interactionPrompt;
  } else {
    interactPrompt.hidden = true;
  }

  aimHint.hidden = snap.phase !== 'playing' || snap.pointerLocked;

  renderElementBar(snap);
  if (snap.phase === 'npc' && snap.activeStation) {
    renderStationModal(snap, snap.activeStation);
  }

  if (snap.phase === 'celebration') {
    statTotalGold.textContent = fmt(snap.totalGoldEarned);
    statKills.textContent = fmt(snap.totalDefeated);
    statCombo.textContent = `x${snap.bestComboHits}`;
    statLaunch.textContent = fmt(snap.enemiesLaunched);
  }
}

function onHitmarker(isStrong: boolean): void {
  hitmarker.classList.add('show');
  hitmarker.classList.toggle('weak', isStrong);
  clearTimeout(hitmarkerTimer);
  hitmarkerTimer = window.setTimeout(() => {
    hitmarker.classList.remove('show', 'weak');
  }, 110);
}

const loadingStatus = document.getElementById('loading-status')!;

function onLoadProgress(pct: number, ready: boolean, error?: string): void {
  if (error) {
    loadingStatus.textContent = `Erro ao carregar modelos: ${error}`;
    loadingStatus.style.color = '#fca5a5';
    return;
  }
  if (!ready) {
    loadingStatus.textContent = `Carregando fortaleza 3D KayKit… ${pct}%`;
    return;
  }
  loadingStatus.hidden = true;
  (btnPlay as HTMLButtonElement).disabled = false;
  (btnContinue as HTMLButtonElement).disabled = false;
}

const engine = new CastleDefenseEngine(canvas, floatingLayer, onHud, onHitmarker, onLoadProgress);

if (isAdminUrlEnabled()) {
  new AdminInspector(engine);
}

btnPlay.addEventListener('click', () => engine.startNewGame());
btnContinue.addEventListener('click', () => engine.continueSavedGame());
btnCloseNpc.addEventListener('click', () => engine.closeNpcModal());
btnModePrepare.addEventListener('click', () => engine.setAllyMode('prepare'));
btnModeDetonate.addEventListener('click', () => engine.setAllyMode('detonate'));
btnMute.addEventListener('click', () => engine.toggleMute());
btnToggleCombos.addEventListener('click', () => engine.toggleCombos());
btnKeepPlaying.addEventListener('click', () => engine.resumeSandbox());
btnRestart.addEventListener('click', () => engine.startNewGame());
