import type { ClanId, ClanState, SaveState, StationId, UpgradeClassId, UpgradeDefinition, UpgradeLevels } from './types';

export const SAVE_KEY = 'muralha_caotica_v5';

export const CLASS_META: Record<
  UpgradeClassId,
  { name: string; npcName: string; npcIcon: string; icon: string; bonusText: string; accent: string }
> = {
  personagem: {
    name: 'Classe 1: Personagem',
    npcName: 'Treinador',
    npcIcon: '🏋️',
    icon: '🧑',
    bonusText: 'Bônus 5/5: Críticos sobem de 2,0x → 2,5x com chuva extra de moedas!',
    accent: '#40c057',
  },
  arco: {
    name: 'Classe 2: Arco',
    npcName: 'Ferreiro',
    npcIcon: '🔨',
    icon: '🏹',
    bonusText: 'Bônus 5/5: Rastro dourado nas flechas e +25% dano final do arco!',
    accent: '#ff7b00',
  },
  elemental: {
    name: 'Classe 3: Elemental',
    npcName: 'Alquimista',
    npcIcon: '🧪',
    icon: '🔥',
    bonusText: 'Bônus 5/5: Fraquezas sobem de 2,0x → 2,5x e combos soltam chuva extra de moedas!',
    accent: '#9b5de5',
  },
  muralha: {
    name: 'Classe 4: Muralha & Aliados',
    npcName: 'Comandante da Guarda',
    npcIcon: '🛡️',
    icon: '🏰',
    bonusText: 'Bônus 5/5: Bandeiras festivas e +25% velocidade permanente para aliados!',
    accent: '#228be6',
  },
  rei: {
    name: 'Decretos Reais',
    npcName: 'O Rei',
    npcIcon: '👑',
    icon: '👑',
    bonusText: 'Bônus 5/5: Dourados sobem de 5x → 7x ouro e Gigantes de 3x → 4x ouro!',
    accent: '#e8c46a',
  },
};

export const MAPA_META = {
  name: 'Os 9 Clãs',
  npcName: 'Mapa de Guerra',
  npcIcon: '🗺️',
  icon: '⚔️',
  bonusText: 'Bônus 5/5: Decreto Supremo — +75% de ouro global em todos os abates!',
  accent: '#e03131',
};

export function createDefaultUpgrades(): UpgradeLevels {
  return {
    attackSpeed: 0,
    moveSpeed: 0,
    baseDamage: 0,
    fortune: 0,
    coinMagnet: 0,
    bowEvolution: 0,
    bowRange: 0,
    critArrow: 0,
    lootArrow: 0,
    chargedShot: 0,
    elFire: 0,
    elPoison: 0,
    elWater: 0,
    elWind: 0,
    elAreaDuration: 0,
    elReactionBonus: 0,
    allyArchers: 0,
    allyDamage: 0,
    allySpeed: 0,
    allyElemental: 0,
    castleBallista: 0,
    royalBounty: 0,
    goldenChance: 0,
    giantChance: 0,
  };
}

export const UPGRADES: UpgradeDefinition[] = [
  // CLASSE 1: PERSONAGEM (Treinador)
  {
    id: 'attackSpeed',
    classId: 'personagem',
    name: 'Velocidade de Ataque',
    icon: '⚡',
    description: '+12%/nv (até +60%) e carrega o Tiro Carregado mais rápido.',
    costs: [15, 45, 130, 380, 1100],
  },
  {
    id: 'moveSpeed',
    classId: 'personagem',
    name: 'Velocidade de Movimento',
    icon: '👟',
    description: '+12%/nv de corrida na muralha e pátio (até +60%).',
    costs: [20, 60, 160, 420, 1000],
  },
  {
    id: 'baseDamage',
    classId: 'personagem',
    name: 'Dano Base',
    icon: '💪',
    description: '+20%/nv dano global em todas as flechas (até +100%).',
    costs: [15, 50, 160, 500, 1500],
  },
  {
    id: 'fortune',
    classId: 'personagem',
    name: 'Fortuna',
    icon: '🍀',
    description: '+15%/nv de ouro em qualquer abate (até +75%).',
    costs: [35, 110, 330, 1000, 3000],
  },
  {
    id: 'coinMagnet',
    classId: 'personagem',
    name: 'Ímã de Moedas',
    icon: '🧲',
    description: 'Aumenta raio e velocidade com que moedas voam até o saldo.',
    costs: [40, 120, 300, 750, 1800],
  },

  // CLASSE 2: ARCO (Ferreiro)
  {
    id: 'bowEvolution',
    classId: 'arco',
    name: 'Evolução do Arco',
    icon: '🏹',
    description: '+30%/nv dano e muda skin 3D + braçadeiras (Couro → Rúnico).',
    costs: [30, 150, 600, 2200, 8000],
  },
  {
    id: 'bowRange',
    classId: 'arco',
    name: 'Alcance (Range)',
    icon: '🎯',
    description: '+15%/nv velocidade da flecha e menos queda por gravidade.',
    costs: [25, 80, 240, 700, 2000],
  },
  {
    id: 'critArrow',
    classId: 'arco',
    name: 'Flecha Crítica',
    icon: '✨',
    description: '+10%/nv chance de crítico (até 50%); propaga para combos e saque!',
    costs: [60, 180, 540, 1600, 4800],
  },
  {
    id: 'lootArrow',
    classId: 'arco',
    name: 'Flecha Saqueadora',
    icon: '💰',
    description: 'Cada acerto arranca moedas (~0,4s trava, teto 1x comum / 2x chefe).',
    costs: [80, 240, 700, 2100, 6000],
  },
  {
    id: 'chargedShot',
    classId: 'arco',
    name: 'Tiro Carregado',
    icon: '🔥',
    description: 'Segurar o clique tensiona para disparo pesado (+30% a +150% dano).',
    costs: [60, 180, 540, 1600, 4500],
  },

  // CLASSE 3: ELEMENTAL (Alquimista)
  {
    id: 'elFire',
    classId: 'elemental',
    name: 'Fogo',
    icon: '🔥',
    description: 'Nv.1 libera; Nv.2–5 dão +25%/nv de dano e ponta mais intensa.',
    costs: [25, 90, 280, 850, 2500],
  },
  {
    id: 'elPoison',
    classId: 'elemental',
    name: 'Veneno (Gás)',
    icon: '☠️',
    description: 'Nv.1 libera; Nv.2–5 dão +25%/nv de dano e nuvem tóxica forte.',
    costs: [50, 160, 480, 1400, 4000],
  },
  {
    id: 'elWater',
    classId: 'elemental',
    name: 'Água (Lentidão)',
    icon: '💧',
    description: 'Nv.1 libera; Nv.2–5 dão +25%/nv de dano e molha melhor.',
    costs: [90, 260, 750, 2100, 5500],
  },
  {
    id: 'elWind',
    classId: 'elemental',
    name: 'Vento (Empurrão)',
    icon: '🌪️',
    description: 'Nv.1 libera; Nv.2–5 dão +25%/nv de dano e quebra escudos.',
    costs: [140, 380, 1000, 2800, 7500],
  },
  {
    id: 'elAreaDuration',
    classId: 'elemental',
    name: 'Área & Duração',
    icon: '🫧',
    description: '+15% raio e +1s de duração nas zonas elementais.',
    costs: [70, 210, 620, 1800, 5000],
  },
  {
    id: 'elReactionBonus',
    classId: 'elemental',
    name: 'Bônus de Reação',
    icon: '💥',
    description: '+25%/nv dano em combos e +15%/nv ouro extra por combo (30%→105%).',
    costs: [85, 260, 780, 2300, 6500],
  },

  // CLASSE 4: MURALHA & ALIADOS (Comandante)
  {
    id: 'allyArchers',
    classId: 'muralha',
    name: 'Arqueiros Aliados',
    icon: '🧝',
    description: 'Posiciona de 1 a 5 arqueiros físicos nas torres da muralha.',
    costs: [80, 240, 700, 2000, 5500],
  },
  {
    id: 'allyDamage',
    classId: 'muralha',
    name: 'Dano dos Aliados',
    icon: '⚔️',
    description: '+30%/nv de dano dos arqueiros aliados (até +150%).',
    costs: [100, 300, 900, 2600, 7000],
  },
  {
    id: 'allySpeed',
    classId: 'muralha',
    name: 'Velocidade dos Aliados',
    icon: '⏱️',
    description: '+15%/nv cadência de disparo dos aliados (até +75%).',
    costs: [110, 320, 950, 2800, 7500],
  },
  {
    id: 'allyElemental',
    classId: 'muralha',
    name: 'Treino Elemental',
    icon: '🌈',
    description: '1: Comum → 2: Fogo → 3: Veneno → 4: Água → 5: Vento (Preparar/Detonar).',
    costs: [200, 600, 1600, 4200, 10000],
  },
  {
    id: 'castleBallista',
    classId: 'muralha',
    name: 'Grandeza & Balista',
    icon: '🏰',
    description: 'Evolui adornos da muralha e fortalece a Balista fixa.',
    costs: [300, 900, 2500, 6500, 15000],
  },

  // CLASSE 5: O REI (Exclusivo — 3 Upgrades Globais)
  {
    id: 'royalBounty',
    classId: 'rei',
    name: 'Recompensa Real',
    icon: '👑',
    description: '+15%/nv ouro global sobre qualquer abate (até +75%).',
    costs: [45, 150, 480, 1500, 4500],
  },
  {
    id: 'goldenChance',
    classId: 'rei',
    name: 'Inimigos Dourados',
    icon: '🌟',
    description: '+2%/nv (até 10%) de virem Dourados (5x ouro; 7x no Bônus do Rei!).',
    costs: [150, 450, 1300, 3800, 10000],
  },
  {
    id: 'giantChance',
    classId: 'rei',
    name: 'Inimigos Gigantes',
    icon: '🗿',
    description: '+2%/nv (até 10%) de virem com dobro do tamanho (3x ouro; 4x no Bônus!).',
    costs: [180, 520, 1500, 4200, 11000],
  },
];

export function isClassComplete(
  stationId: StationId,
  upgrades: UpgradeLevels,
  clans?: Record<ClanId, ClanState>
): boolean {
  if (stationId === 'mapa') {
    return clans ? Object.values(clans).every((c) => c.level >= 5) : false;
  }
  return UPGRADES.filter((u) => u.classId === stationId).every((u) => upgrades[u.id] >= 5);
}

export function getUpgradeCost(def: UpgradeDefinition, currentLevel: number): number {
  if (currentLevel >= 5) return Infinity;
  return def.costs[currentLevel] ?? Infinity;
}

export function loadSave(): SaveState | null {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SaveState;
    if (!parsed || parsed.version !== 5) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function persistSave(state: SaveState): void {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(state));
  } catch {
    // ignore storage errors
  }
}

export function clearSave(): void {
  try {
    localStorage.removeItem(SAVE_KEY);
  } catch {
    // ignore
  }
}
