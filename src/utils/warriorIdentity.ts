const WARRIOR_PREFIXES = [
  'Iron',
  'Shadow',
  'Cyber',
  'Solar',
  'Apex',
  'Void',
  'Storm',
  'Crimson',
  'Titan',
  'Neon',
  'Obsidian',
  'Gilded',
  'Frost',
  'Valkyr',
  'Phantom',
  'Omega',
];

const WARRIOR_ARCHETYPES = [
  'Spartan',
  'Samurai',
  'Vanguard',
  'Knight',
  'Ronin',
  'Warlord',
  'Shogun',
  'Gladiator',
  'Paladin',
  'Sentinel',
  'Commander',
  'Berserker',
];

function hashSeed(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Deterministically assigns a unique Warrior Gamer Tag from a user's wallet address.
 * Every connected wallet automatically gets a consistent name & tag across the app.
 */
export function getWarriorGamerTag(seed?: string | null): string {
  const clean = (seed || '').trim();
  if (!clean) return 'Unknown Warrior';
  const h = hashSeed(clean);
  const prefix = WARRIOR_PREFIXES[h % WARRIOR_PREFIXES.length];
  const archetype = WARRIOR_ARCHETYPES[(h >>> 4) % WARRIOR_ARCHETYPES.length];
  const num = (h % 900) + 100;
  return `${prefix}${archetype} #${num}`;
}
