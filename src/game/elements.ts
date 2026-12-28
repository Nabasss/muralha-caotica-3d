import type { ComboDefinition, ElementConfig, ElementType } from './types';

export const ELEMENT_ORDER: ElementType[] = ['physical', 'fire', 'poison', 'wind', 'water'];

export const ELEMENTS: Record<ElementType, ElementConfig> = {
  physical: {
    id: 'physical',
    name: 'Comum',
    shortName: 'Comum',
    icon: '🏹',
    color: 0xe6edf7,
    hex: '#d5dfed',
    emissive: 0x8a9cb8,
    accentHex: '#ffffff',
    key: '1',
    directDamage: 20,
    zoneDuration: 0,
    baseRadius: 0.8,
    description: 'Tiro rápido padrão em linha reta.',
  },
  fire: {
    id: 'fire',
    name: 'Fogo',
    shortName: 'Fogo',
    icon: '🔥',
    color: 0xff5a1f,
    hex: '#ff5a1f',
    emissive: 0xff3b00,
    accentHex: '#ffd166',
    key: '2',
    directDamage: 20,
    zoneDuration: 3.5,
    baseRadius: 3.2,
    description: 'Queimadura +5/s (3s) e detona Veneno!',
  },
  poison: {
    id: 'poison',
    name: 'Veneno',
    shortName: 'Veneno',
    icon: '☠️',
    color: 0x6ce825,
    hex: '#6ce825',
    emissive: 0x38b000,
    accentHex: '#d4ff6a',
    key: '3',
    directDamage: 10,
    zoneDuration: 5.0,
    baseRadius: 3.0,
    description: 'Nuvem tóxica (3m): 12/s por 5s. Explode com Fogo!',
  },
  wind: {
    id: 'wind',
    name: 'Vento',
    shortName: 'Vento',
    icon: '🌪️',
    color: 0x62f2f5,
    hex: '#62f2f5',
    emissive: 0x16a8c7,
    accentHex: '#e6ffff',
    key: '4',
    directDamage: 15,
    zoneDuration: 3.5,
    baseRadius: 4.2,
    description: 'Empurrão forte, quebra escudos e derruba gárgulas!',
  },
  water: {
    id: 'water',
    name: 'Água',
    shortName: 'Água',
    icon: '💧',
    color: 0x1e96ff,
    hex: '#1e96ff',
    emissive: 0x005fcc,
    accentHex: '#9be2ff',
    key: '5',
    directDamage: 20,
    zoneDuration: 6.0,
    baseRadius: 3.8,
    description: 'Aplica Molhado (-30% vel. por 4s) e apaga fogo!',
  },
};

export function comboKey(a: ElementType, b: ElementType): string {
  return [a, b].sort().join('+');
}

/**
 * Modular reaction registry — add new pairs (e.g., lightning+water, ice+fire) as single entries.
 */
const COMBO_LIST: ComboDefinition[] = [
  {
    id: 'toxic_blast',
    a: 'fire',
    b: 'poison',
    name: 'EXPLOSÃO TÓXICA',
    shortFormula: '☠️ + 🔥',
    icon: '💥',
    colorHex: '#b8ff1a',
    color: 0xb8ff1a,
    radius: 6.0,
    damage: 120,
    duration: 1.0,
    launchUp: 22,
    launchOut: 19,
    chainDetonateElement: 'poison',
    description: '120 dano em 6m, explode nuvens próximas em cadeia e lança a horda!',
  },
  {
    id: 'maelstrom',
    a: 'water',
    b: 'wind',
    name: 'REDEMOINHO GIGANTE',
    shortFormula: '🌪️ + 💧',
    icon: '🌀',
    colorHex: '#20e3ff',
    color: 0x20e3ff,
    radius: 7.0,
    damage: 35, // per second for 4s
    duration: 4.0,
    launchUp: 18,
    launchOut: 15,
    isVortex: true,
    description: '35/s (4s): puxa inimigos leves em 7m, gira no alto e arremessa!',
  },
  {
    id: 'firenado',
    a: 'fire',
    b: 'wind',
    name: 'TORNADO DE FOGO',
    shortFormula: '🔥 + 🌪️',
    icon: '🔥',
    colorHex: '#ff6f1a',
    color: 0xff6f1a,
    radius: 5.2,
    damage: 45, // per second for 3s
    duration: 3.0,
    launchUp: 16,
    launchOut: 12,
    isVortex: true,
    movesDownValley: true,
    description: '45/s (3s): avança pela horda queimando e lançando tudo!',
  },
  {
    id: 'steam_burst',
    a: 'fire',
    b: 'water',
    name: 'EXPLOSÃO DE VAPOR',
    shortFormula: '🔥 + 💧',
    icon: '♨️',
    colorHex: '#e8f7ff',
    color: 0xe8f7ff,
    radius: 5.0,
    damage: 90,
    duration: 1.4,
    launchUp: 11,
    launchOut: 14,
    description: '90 dano em 5m e atordoa os inimigos por 2s!',
  },
];

export const COMBO_REGISTRY: Record<string, ComboDefinition> = {};
for (const c of COMBO_LIST) {
  COMBO_REGISTRY[comboKey(c.a, c.b)] = c;
}

export const ALL_COMBOS: ComboDefinition[] = COMBO_LIST;

export function lookupCombo(a: ElementType, b: ElementType): ComboDefinition | null {
  if (a === b || a === 'physical' || b === 'physical') return null;
  return COMBO_REGISTRY[comboKey(a, b)] ?? null;
}
