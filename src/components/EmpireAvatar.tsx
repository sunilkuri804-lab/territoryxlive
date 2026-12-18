import React, { useState } from 'react';
import warriorKnightBtc from '../assets/images/warrior_knight_btc_1797569415506.jpg';
import warriorCyberSamurai from '../assets/images/warrior_cyber_samurai_1797569418336.jpg';
import warriorValkyrie from '../assets/images/warrior_valkyrie_1797569417281.jpg';
import warriorSpartan from '../assets/images/warrior_spartan_1797569417671.jpg';
import warriorDragonSlayer from '../assets/images/warrior_dragon_slayer_1797569418037.jpg';
import warriorTitanMech from '../assets/images/warrior_titan_mech_1797569419467.jpg';

interface EmpireAvatarProps {
  name: string;
  ticker: string;
  color: string;
  logoUrl?: string;
  iconId?: string;
  size?: 'sm' | 'md' | 'row54' | 'lg' | 'xl' | 'full';
  shape?: 'circle' | 'hex' | 'square';
}

const WARRIOR_AVATAR_LIST = [
  warriorKnightBtc,
  warriorCyberSamurai,
  warriorValkyrie,
  warriorSpartan,
  warriorDragonSlayer,
  warriorTitanMech,
];

function resolveWarriorPortrait(ticker: string, name: string, iconId?: string): string {
  const key = (iconId || ticker || name || '').toUpperCase();
  if (key.includes('BTC') || key.includes('KRONOS') || key.includes('GOLD')) {
    return warriorKnightBtc;
  }
  if (key.includes('SOL') || key.includes('TOKYO') || key.includes('TKY') || key.includes('NEXUS')) {
    return warriorCyberSamurai;
  }
  if (key.includes('VALK') || key.includes('AETHER') || key.includes('NOVA')) {
    return warriorValkyrie;
  }
  if (key.includes('DELHI') || key.includes('MUMBAI') || key.includes('APEX') || key.includes('JAIPUR')) {
    return warriorSpartan;
  }
  if (key.includes('ORION') || key.includes('JODH') || key.includes('DRGN')) {
    return warriorDragonSlayer;
  }
  if (key.includes('TITAN') || key.includes('MARS')) {
    return warriorTitanMech;
  }

  let hash = 0;
  const seed = `${ticker}:${name}`;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return WARRIOR_AVATAR_LIST[hash % WARRIOR_AVATAR_LIST.length];
}

function renderWarriorSvgFallback(ticker: string, color: string) {
  return (
    <svg viewBox="0 0 40 40" className="w-full h-full p-1.5" aria-hidden="true">
      <path
        d="M20 4L31 10V20C31 27.5 26 32.5 20 36C14 32.5 9 27.5 9 20V10L20 4Z"
        fill={`${color}26`}
        stroke={color}
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <path
        d="M14 17L20 14L26 17V22L20 25L14 22V17Z"
        fill="#111216"
        stroke="#FFFFFF"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <text
        x="20"
        y="31"
        textAnchor="middle"
        fill="#FFFFFF"
        fontSize="6.5"
        fontWeight="700"
        fontFamily="JetBrains Mono, monospace"
      >
        {ticker.slice(0, 4)}
      </text>
    </svg>
  );
}

export const EmpireAvatar: React.FC<EmpireAvatarProps> = ({
  name,
  ticker,
  color,
  logoUrl,
  iconId,
  size = 'md',
  shape = 'circle',
}) => {
  const [imgError, setImgError] = useState(false);

  const sizeClass =
    size === 'full'
      ? 'w-full h-full'
      : size === 'row54'
        ? 'w-[54px] h-[54px]'
        : size === 'sm'
          ? 'w-8 h-8'
          : size === 'lg'
            ? 'w-14 h-14'
            : size === 'xl'
              ? 'w-20 h-20 sm:w-24 sm:h-24'
              : 'w-10 h-10';

  const shapeClass =
    shape === 'square' || shape === 'hex'
      ? size === 'row54'
        ? 'rounded-2xl'
        : 'rounded-xl'
      : 'rounded-full';

  const customLogo = Boolean(logoUrl && logoUrl.trim());
  const avatarSrc = customLogo
    ? logoUrl!.trim()
    : resolveWarriorPortrait(ticker, name, iconId);

  return (
    <div
      className={`relative ${sizeClass} ${shapeClass} shrink-0 overflow-hidden flex items-center justify-center bg-[#0f1014]`}
      style={{
        border: `1.5px solid ${color}66`,
      }}
    >
      {!imgError ? (
        <img
          src={avatarSrc}
          alt={`${name} warrior avatar`}
          referrerPolicy="no-referrer"
          onError={() => setImgError(true)}
          className="w-full h-full object-cover"
        />
      ) : (
        renderWarriorSvgFallback(ticker, color)
      )}
    </div>
  );
};
