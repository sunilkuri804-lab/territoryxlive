import React, { useEffect, useMemo, useState } from 'react';
import { RefreshCw } from 'lucide-react';

const STORAGE_PREFIX = 'territoryx_warrior_variant_';
const VARIANT_EVENT = 'territoryx-warrior-avatar-change';

export type WarriorArchetype = 'spartan' | 'samurai' | 'cyber' | 'viking';

export interface WarriorTraits {
  archetype: WarriorArchetype;
  bgFrom: string;
  bgTo: string;
  bgGlow: string;
  armorPrimary: string;
  armorShadow: string;
  armorTrim: string;
  plumeColor: string;
  visorColor: string;
  skinTone: string;
  shieldColor: string;
  badgeRune: 'bolt' | 'star' | 'blade' | 'ring';
}

const ARCHETYPES: WarriorArchetype[] = ['spartan', 'samurai', 'cyber', 'viking'];

const BG_PALETTES: Array<[string, string, string]> = [
  ['#0f172a', '#064e3b', '#4ade80'],
  ['#1e1b4b', '#4c1d95', '#c084fc'],
  ['#3b0764', '#831843', '#fb7185'],
  ['#0c4a6e', '#1e3a8a', '#38bdf8'],
  ['#451a03', '#7c2d12', '#fb923c'],
  ['#14532d', '#1e293b', '#a3e635'],
  ['#450a0a', '#1c1917', '#f87171'],
  ['#172554', '#083344', '#22d3ee'],
  ['#422006', '#18181b', '#facc15'],
  ['#1e1b4b', '#0f766e', '#2dd4bf'],
];

const ARMOR_PALETTES: Array<[string, string, string]> = [
  ['#cbd5e1', '#475569', '#facc15'], // Steel & Gold
  ['#fbbf24', '#92400e', '#fef08a'], // Royal Bronze
  ['#38bdf8', '#0369a1', '#e0f2fe'], // Cobalt Knight
  ['#ef4444', '#7f1d1d', '#fde047'], // Crimson Warlord
  ['#a855f7', '#581c87', '#67e8f9'], // Neon Ronin
  ['#34d399', '#065f46', '#f0fdf4'], // Jade Vanguard
  ['#fb923c', '#9a3412', '#fef3c7'], // Ember Titan
  ['#e2e8f0', '#334155', '#4ade80'], // Mint Valkyrie
];

const PLUME_COLORS = [
  '#ef4444',
  '#facc15',
  '#4ade80',
  '#38bdf8',
  '#f472b6',
  '#fb923c',
  '#a78bfa',
  '#22d3ee',
];

const VISOR_COLORS = [
  '#4ade80',
  '#38bdf8',
  '#facc15',
  '#fb7185',
  '#22d3ee',
  '#a3e635',
  '#f97316',
  '#e879f9',
];

const SKIN_TONES = ['#f1c27d', '#e0ac69', '#c68642', '#ffdbac', '#8d5524', '#d8a47f'];

function hashSeed(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function getWarriorVariantOffset(seed: string): number {
  const clean = (seed || 'warrior').trim().toLowerCase();
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${clean}`);
      const parsed = Number(raw);
      return Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : 0;
    }
  } catch {
    // ignore storage errors
  }
  return 0;
}

export function shuffleWarriorVariant(seed: string): number {
  const clean = (seed || 'warrior').trim().toLowerCase();
  const next = getWarriorVariantOffset(clean) + 1;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(`${STORAGE_PREFIX}${clean}`, String(next));
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent(VARIANT_EVENT, { detail: { seed: clean, variant: next } })
      );
    }
  } catch {
    // ignore storage errors
  }
  return next;
}

export function deriveWarriorTraits(seed: string, variantOffset = 0): WarriorTraits {
  const h1 = hashSeed(`${seed || 'warrior'}::v${variantOffset}`);
  const h2 = hashSeed(`${seed || 'warrior'}::arm::${variantOffset * 13 + 7}`);
  const h3 = hashSeed(`${seed || 'warrior'}::acc::${variantOffset * 29 + 3}`);

  const archetype = ARCHETYPES[h1 % ARCHETYPES.length];
  const [bgFrom, bgTo, bgGlow] = BG_PALETTES[(h1 >>> 3) % BG_PALETTES.length];
  const [armorPrimary, armorShadow, armorTrim] =
    ARMOR_PALETTES[h2 % ARMOR_PALETTES.length];
  const plumeColor = PLUME_COLORS[(h2 >>> 4) % PLUME_COLORS.length];
  const visorColor = VISOR_COLORS[h3 % VISOR_COLORS.length];
  const skinTone = SKIN_TONES[(h3 >>> 5) % SKIN_TONES.length];
  const shieldColor = PLUME_COLORS[(h3 >>> 8) % PLUME_COLORS.length];
  const runes: WarriorTraits['badgeRune'][] = ['bolt', 'star', 'blade', 'ring'];
  const badgeRune = runes[(h1 >>> 7) % runes.length];

  return {
    archetype,
    bgFrom,
    bgTo,
    bgGlow,
    armorPrimary,
    armorShadow,
    armorTrim,
    plumeColor,
    visorColor,
    skinTone,
    shieldColor,
    badgeRune,
  };
}

export function getWarriorArchetypeLabel(seed: string, variantOffset = 0): string {
  const { archetype } = deriveWarriorTraits(seed, variantOffset);
  if (archetype === 'spartan') return 'Spartan';
  if (archetype === 'samurai') return 'Samurai';
  if (archetype === 'cyber') return 'Cyber-Knight';
  return 'Viking';
}

interface WarriorAvatarProps {
  seed?: string | null;
  size?: number | 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  shape?: 'circle' | 'rounded' | 'square';
  interactive?: boolean;
  showShuffleHint?: boolean;
  className?: string;
  title?: string;
}

const SIZE_MAP: Record<string, number> = {
  xs: 22,
  sm: 28,
  md: 40,
  lg: 48,
  xl: 56,
};

export const WarriorAvatar: React.FC<WarriorAvatarProps> = ({
  seed,
  size = 'md',
  shape = 'circle',
  interactive = false,
  showShuffleHint = false,
  className = '',
  title,
}) => {
  const normalizedSeed = (seed || 'territoryx-warrior').trim().toLowerCase();
  const [variantOffset, setVariantOffset] = useState<number>(() =>
    getWarriorVariantOffset(normalizedSeed)
  );
  const [spinBump, setSpinBump] = useState(false);

  useEffect(() => {
    setVariantOffset(getWarriorVariantOffset(normalizedSeed));
  }, [normalizedSeed]);

  useEffect(() => {
    const onVariantChange = (ev: Event) => {
      const detail = (ev as CustomEvent<{ seed: string; variant: number }>).detail;
      if (detail && detail.seed === normalizedSeed) {
        setVariantOffset(detail.variant);
      }
    };
    window.addEventListener(VARIANT_EVENT, onVariantChange);
    return () => window.removeEventListener(VARIANT_EVENT, onVariantChange);
  }, [normalizedSeed]);

  const traits = useMemo(
    () => deriveWarriorTraits(normalizedSeed, variantOffset),
    [normalizedSeed, variantOffset]
  );

  const px = typeof size === 'number' ? size : SIZE_MAP[size] ?? 40;
  const uid = useMemo(
    () => `w${hashSeed(`${normalizedSeed}_${variantOffset}`).toString(36)}`,
    [normalizedSeed, variantOffset]
  );

  const radiusClass =
    shape === 'circle'
      ? 'rounded-full'
      : shape === 'square'
        ? 'rounded-xl'
        : 'rounded-2xl';

  const handleShuffle = (e: React.MouseEvent) => {
    if (!interactive) return;
    e.stopPropagation();
    shuffleWarriorVariant(normalizedSeed);
    setSpinBump(true);
    setTimeout(() => setSpinBump(false), 320);
  };

  const svg = (
    <svg
      width={px}
      height={px}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`block shrink-0 ${spinBump ? 'scale-95 transition-transform duration-200' : 'transition-transform duration-200'}`}
      role="img"
      aria-label={title || `${traits.archetype} warrior avatar`}
    >
      <defs>
        <linearGradient id={`${uid}_bg`} x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={traits.bgFrom} />
          <stop offset="100%" stopColor={traits.bgTo} />
        </linearGradient>
        <radialGradient id={`${uid}_glow`} cx="50%" cy="42%" r="52%">
          <stop offset="0%" stopColor={traits.bgGlow} stopOpacity="0.48" />
          <stop offset="100%" stopColor={traits.bgGlow} stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${uid}_arm`} x1="16" y1="12" x2="48" y2="56" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={traits.armorPrimary} />
          <stop offset="100%" stopColor={traits.armorShadow} />
        </linearGradient>
      </defs>

      {/* Battle Background */}
      <rect width="64" height="64" fill={`url(#${uid}_bg)`} />
      <circle cx="32" cy="28" r="28" fill={`url(#${uid}_glow)`} />

      {/* Crossed Battle Rays / Diagonal Slash */}
      <path d="M-4 52L22 26M42 38L68 12" stroke={traits.bgGlow} strokeOpacity="0.18" strokeWidth="5" strokeLinecap="round" />

      {/* Mini Shield Accent (back-right) */}
      <g transform="translate(43 32) rotate(12)">
        <path
          d="M0 0L12 2V12C12 18 6 22 6 22C6 22 0 18 0 12V2Z"
          fill={traits.shieldColor}
          stroke="#090a0d"
          strokeWidth="2.2"
          strokeLinejoin="round"
        />
        <path d="M6 3V19M2.5 9H9.5" stroke="#090a0d" strokeOpacity="0.55" strokeWidth="1.8" strokeLinecap="round" />
      </g>

      {/* Mini Blade Hilt Accent (back-left) */}
      <g transform="translate(10 14) rotate(-26)">
        <rect x="2" y="0" width="4" height="24" rx="2" fill="#e2e8f0" stroke="#090a0d" strokeWidth="1.6" />
        <rect x="-2" y="18" width="12" height="3.2" rx="1.5" fill={traits.armorTrim} stroke="#090a0d" strokeWidth="1.4" />
      </g>

      {/* Armored Shoulders / Pauldrons */}
      <path
        d="M11 64C12 49 20 44 32 44C44 44 52 49 53 64Z"
        fill={`url(#${uid}_arm)`}
        stroke="#090a0d"
        strokeWidth="2.5"
        strokeLinejoin="round"
      />
      <path d="M16 49C21 47 26 48 28 53" stroke={traits.armorTrim} strokeWidth="2.2" strokeLinecap="round" />
      <path d="M48 49C43 47 38 48 36 53" stroke={traits.armorTrim} strokeWidth="2.2" strokeLinecap="round" />

      {/* Chest Emblem */}
      {traits.badgeRune === 'bolt' && (
        <path d="M33 49L29 55H32L30.5 60L35.5 53.5H32.5L33 49Z" fill={traits.visorColor} />
      )}
      {traits.badgeRune === 'star' && (
        <circle cx="32" cy="54" r="3.4" fill={traits.armorTrim} stroke="#090a0d" strokeWidth="1.3" />
      )}
      {traits.badgeRune === 'blade' && (
        <path d="M32 48L35 54L32 60L29 54Z" fill={traits.visorColor} stroke="#090a0d" strokeWidth="1.2" />
      )}
      {traits.badgeRune === 'ring' && (
        <circle cx="32" cy="54" r="4" stroke={traits.visorColor} strokeWidth="2.2" />
      )}

      {/* Archetype Helmet & Face */}
      {traits.archetype === 'spartan' && (
        <g>
          {/* Tall Spartan Plume Crest */}
          <path
            d="M23 19C23 7 32 4 42 8C47 10 49 16 46 21L38 19C35 13 30 13 27 19Z"
            fill={traits.plumeColor}
            stroke="#090a0d"
            strokeWidth="2.2"
            strokeLinejoin="round"
          />
          <path d="M31 8C36 8 41 11 43 16" stroke="#ffffff" strokeOpacity="0.45" strokeWidth="2" strokeLinecap="round" />
          {/* Helm Dome */}
          <path
            d="M17 32C17 20 23.5 14 32 14C40.5 14 47 20 47 32L45 45L32 48L19 45Z"
            fill={`url(#${uid}_arm)`}
            stroke="#090a0d"
            strokeWidth="2.5"
            strokeLinejoin="round"
          />
          {/* Classic T-Visor Cutout */}
          <path
            d="M21 29H43V33.5H34.5V43.5H29.5V33.5H21Z"
            fill="#090a0d"
            stroke={traits.armorTrim}
            strokeWidth="1.1"
          />
          {/* Fierce Glowing Eyes */}
          <ellipse cx="26.5" cy="31.2" rx="3" ry="1.6" fill={traits.visorColor} />
          <ellipse cx="37.5" cy="31.2" rx="3" ry="1.6" fill={traits.visorColor} />
          {/* Nose Ridge Highlight */}
          <path d="M32 15V28" stroke={traits.armorTrim} strokeWidth="2.2" strokeLinecap="round" />
        </g>
      )}

      {traits.archetype === 'samurai' && (
        <g>
          {/* Kabuto Gold Crescent Horns */}
          <path
            d="M32 17L21 7C18 11 19 17 24 20Z"
            fill={traits.armorTrim}
            stroke="#090a0d"
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <path
            d="M32 17L43 7C46 11 45 17 40 20Z"
            fill={traits.armorTrim}
            stroke="#090a0d"
            strokeWidth="2"
            strokeLinejoin="round"
          />
          {/* Side Shikoro Flaps */}
          <path d="M13 38L19 25H45L51 38L44 43H20Z" fill={traits.plumeColor} stroke="#090a0d" strokeWidth="2.2" strokeLinejoin="round" />
          {/* Helmet Dome */}
          <path
            d="M17 31C17 20 24 14 32 14C40 14 47 20 47 31L44 43L32 47L20 43Z"
            fill={`url(#${uid}_arm)`}
            stroke="#090a0d"
            strokeWidth="2.5"
          />
          {/* Face Shadow + Eyes */}
          <rect x="21" y="27" width="22" height="9" rx="3" fill="#090a0d" />
          <path d="M23.5 31L29.5 32.5L23.5 33.8Z" fill={traits.visorColor} />
          <path d="M40.5 31L34.5 32.5L40.5 33.8Z" fill={traits.visorColor} />
          {/* Fierce Menpo Mask */}
          <path
            d="M21 37H43L40 44.5H24Z"
            fill={traits.armorShadow}
            stroke="#090a0d"
            strokeWidth="2"
          />
          <path d="M25 40.5H39" stroke={traits.armorTrim} strokeWidth="1.8" strokeLinecap="round" />
          {/* Central Crest Gem */}
          <circle cx="32" cy="19" r="3" fill={traits.visorColor} stroke="#090a0d" strokeWidth="1.5" />
        </g>
      )}

      {traits.archetype === 'cyber' && (
        <g>
          {/* Antenna Fins */}
          <path d="M18 27L14 14L22 21Z" fill={traits.visorColor} stroke="#090a0d" strokeWidth="1.8" strokeLinejoin="round" />
          <path d="M46 27L50 14L42 21Z" fill={traits.visorColor} stroke="#090a0d" strokeWidth="1.8" strokeLinejoin="round" />
          {/* Angular Mecha Helm */}
          <path
            d="M17 30L22 15H42L47 30L43 44L32 48L21 44Z"
            fill={`url(#${uid}_arm)`}
            stroke="#090a0d"
            strokeWidth="2.5"
            strokeLinejoin="round"
          />
          {/* Top Highlight Plate */}
          <path d="M25 16H39L36 22H28Z" fill={traits.armorTrim} stroke="#090a0d" strokeWidth="1.4" />
          {/* Wide Glowing Cyber Visor */}
          <path
            d="M19.5 27.5H44.5L42.5 35.5H21.5Z"
            fill="#090a0d"
            stroke={traits.armorTrim}
            strokeWidth="1.3"
          />
          <path d="M22 31.2H42" stroke={traits.visorColor} strokeWidth="3.6" strokeLinecap="round" />
          <path d="M24 30.2H31" stroke="#ffffff" strokeOpacity="0.7" strokeWidth="1.2" strokeLinecap="round" />
          {/* Respirator Vents */}
          <path d="M27 39.5H37M28.5 42.5H35.5" stroke={traits.visorColor} strokeWidth="1.8" strokeLinecap="round" />
        </g>
      )}

      {traits.archetype === 'viking' && (
        <g>
          {/* Curved Ivory Horns */}
          <path
            d="M19 25C11 23 9 14 14 9C15 15 17 18 22 20Z"
            fill="#f8fafc"
            stroke="#090a0d"
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <path
            d="M45 25C53 23 55 14 50 9C49 15 47 18 42 20Z"
            fill="#f8fafc"
            stroke="#090a0d"
            strokeWidth="2"
            strokeLinejoin="round"
          />
          {/* Face */}
          <circle cx="32" cy="33" r="12" fill={traits.skinTone} stroke="#090a0d" strokeWidth="2.2" />
          {/* Braided Battle Beard */}
          <path
            d="M21 34C21 43 26 49 32 50C38 49 43 43 43 34C39 38 35 39 32 39C29 39 25 38 21 34Z"
            fill={traits.plumeColor}
            stroke="#090a0d"
            strokeWidth="2.2"
            strokeLinejoin="round"
          />
          {/* Iron Helmet Dome */}
          <path
            d="M16 28C16 17.5 23 12 32 12C41 12 48 17.5 48 28Z"
            fill={`url(#${uid}_arm)`}
            stroke="#090a0d"
            strokeWidth="2.5"
            strokeLinejoin="round"
          />
          <rect x="15.5" y="25" width="33" height="5" rx="2.5" fill={traits.armorTrim} stroke="#090a0d" strokeWidth="2" />
          {/* Determined Eyes */}
          <circle cx="26.5" cy="33.5" r="2.1" fill="#090a0d" />
          <circle cx="37.5" cy="33.5" r="2.1" fill="#090a0d" />
          <circle cx="27" cy="32.9" r="0.8" fill={traits.visorColor} />
          <circle cx="38" cy="32.9" r="0.8" fill={traits.visorColor} />
          {/* Nose */}
          <ellipse cx="32" cy="36" rx="2.2" ry="1.6" fill="#090a0d" fillOpacity="0.2" />
        </g>
      )}
    </svg>
  );

  if (interactive) {
    return (
      <button
        type="button"
        onClick={handleShuffle}
        title={title || `Tap to switch warrior (${getWarriorArchetypeLabel(normalizedSeed, variantOffset)})`}
        aria-label={title || 'Tap to switch warrior avatar'}
        className={`relative group inline-flex items-center justify-center overflow-hidden ${radiusClass} ring-2 ring-[#4ade80]/70 hover:ring-[#facc15] bg-[#090a0d] shrink-0 transition-all active:scale-90 ${className}`}
        style={{ width: px, height: px }}
      >
        {svg}
        {showShuffleHint && (
          <span className="absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full bg-[#facc15] border border-black text-black flex items-center justify-center shadow group-hover:rotate-180 transition-transform duration-300">
            <RefreshCw className="w-2.5 h-2.5 stroke-[3]" />
          </span>
        )}
      </button>
    );
  }

  return (
    <span
      className={`inline-flex items-center justify-center overflow-hidden ${radiusClass} ring-1 ring-white/15 bg-[#090a0d] shrink-0 ${className}`}
      style={{ width: px, height: px }}
      title={title || getWarriorArchetypeLabel(normalizedSeed, variantOffset)}
    >
      {svg}
    </span>
  );
};
