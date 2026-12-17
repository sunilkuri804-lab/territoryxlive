import React, { useState } from 'react';

interface EmpireAvatarProps {
  name: string;
  ticker: string;
  color: string;
  logoUrl?: string;
  iconId?: string;
  size?: 'sm' | 'md' | 'lg' | 'xl' | 'full';
  shape?: 'circle' | 'hex' | 'square';
}

function renderGenesisInsignia(iconId: string | undefined, ticker: string, color: string) {
  switch (iconId) {
    case 'btc':
      // Bitcoin Citadel: fortified gate + B crest
      return (
        <svg viewBox="0 0 36 36" className="w-full h-full p-1.5" aria-hidden="true">
          <path d="M8 29V13l4-4 6 3 6-3 4 4v16H8z" fill={`${color}30`} stroke={color} strokeWidth="2" strokeLinejoin="round" />
          <path d="M15 15h4.5a2.2 2.2 0 0 1 0 4.4H15zm0 4.4h5a2.3 2.3 0 0 1 0 4.6H15z" fill="none" stroke="#FFF" strokeWidth="1.8" strokeLinejoin="round" />
          <path d="M17.5 13v13" stroke="#FFF" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      );
    case 'sol':
      // Solana Republic: triple cyber bars
      return (
        <svg viewBox="0 0 36 36" className="w-full h-full p-1.5" aria-hidden="true">
          <polygon points="9,12 24,12 27,9 12,9" fill={color} />
          <polygon points="12,19 27,19 24,16 9,16" fill="#FFFFFF" />
          <polygon points="9,26 24,26 27,23 12,23" fill={color} />
        </svg>
      );
    case 'dxb':
      // Dubai Oasis: sleek spire + sun disc
      return (
        <svg viewBox="0 0 36 36" className="w-full h-full p-1.5" aria-hidden="true">
          <circle cx="24" cy="11" r="4" fill={`${color}55`} stroke={color} strokeWidth="1.6" />
          <path d="M18 5l3 24h-6L18 5z" fill="#FFFFFF" />
          <path d="M9 29h18" stroke={color} strokeWidth="2.2" strokeLinecap="round" />
          <path d="M12 29l2-8h8l2 8" fill="none" stroke={color} strokeWidth="1.8" />
        </svg>
      );
    case 'tky':
      // Tokyo Neon: cyber torii gate
      return (
        <svg viewBox="0 0 36 36" className="w-full h-full p-1.5" aria-hidden="true">
          <path d="M6 10c6 2.5 18 2.5 24 0" stroke={color} strokeWidth="2.8" strokeLinecap="round" fill="none" />
          <path d="M8 15h20" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" />
          <path d="M12 12v17M24 12v17" stroke={color} strokeWidth="2.4" strokeLinecap="round" />
          <circle cx="18" cy="22" r="2.6" fill="#FFFFFF" />
        </svg>
      );
    case 'mars':
      // Mars Colony: ringed red planet + dome
      return (
        <svg viewBox="0 0 36 36" className="w-full h-full p-1.5" aria-hidden="true">
          <circle cx="18" cy="18" r="8" fill={`${color}40`} stroke={color} strokeWidth="2" />
          <ellipse cx="18" cy="19" rx="13" ry="4" transform="rotate(-18 18 19)" fill="none" stroke="#FFFFFF" strokeWidth="1.6" />
          <circle cx="16" cy="15" r="2" fill="#FFFFFF" />
        </svg>
      );
    case 'jpr':
      // Cyber Jaipur: Hawa Mahal crown arches + jewel
      return (
        <svg viewBox="0 0 36 36" className="w-full h-full p-1.5" aria-hidden="true">
          <path d="M8 28V16l5-6 5 5 5-5 5 6v12H8z" fill={`${color}35`} stroke={color} strokeWidth="2" strokeLinejoin="round" />
          <path d="M13 28v-5a2 2 0 0 1 4 0v5M19 28v-5a2 2 0 0 1 4 0v5" fill="none" stroke="#FFFFFF" strokeWidth="1.6" />
          <polygon points="18,7 20,10 18,13 16,10" fill="#FFFFFF" />
        </svg>
      );
    case 'alph':
      // Alpha Vault: hex lock core
      return (
        <svg viewBox="0 0 36 36" className="w-full h-full p-1.5" aria-hidden="true">
          <polygon points="18,6 28,12 28,24 18,30 8,24 8,12" fill={`${color}30`} stroke={color} strokeWidth="2" />
          <path d="M13 24l5-12 5 12M15 20h6" fill="none" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'bull':
      // Bull Kingdom: horned bull crest
      return (
        <svg viewBox="0 0 36 36" className="w-full h-full p-1.5" aria-hidden="true">
          <path d="M7 10c1 6 5 8 11 8s10-2 11-8" fill="none" stroke="#FFFFFF" strokeWidth="2.4" strokeLinecap="round" />
          <path d="M12 17l2 10h8l2-10z" fill={`${color}40`} stroke={color} strokeWidth="2" strokeLinejoin="round" />
          <circle cx="15.5" cy="21" r="1.2" fill="#FFFFFF" />
          <circle cx="20.5" cy="21" r="1.2" fill="#FFFFFF" />
        </svg>
      );
    case 'moon':
      // Moon Base: crescent & rocket
      return (
        <svg viewBox="0 0 36 36" className="w-full h-full p-1.5" aria-hidden="true">
          <path d="M23 9a10 10 0 1 0 4 17 8 8 0 1 1-4-17z" fill={`${color}55`} stroke={color} strokeWidth="1.8" />
          <polygon points="23,11 26,18 23,17 20,18" fill="#FFFFFF" />
        </svg>
      );
    case 'whal':
      // Whale Island: cyber whale tail & wave
      return (
        <svg viewBox="0 0 36 36" className="w-full h-full p-1.5" aria-hidden="true">
          <path d="M18 25V16c-4-4-9-4-10-1 3 1 5 3 10 3s7-2 10-3c-1-3-6-3-10 1" fill={`${color}45`} stroke={color} strokeWidth="2" strokeLinejoin="round" />
          <path d="M8 27c3-2 7-2 10 0s7 2 10 0" fill="none" stroke="#FFFFFF" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      );
    case 'dmnd':
      // Diamond Peak: faceted gem
      return (
        <svg viewBox="0 0 36 36" className="w-full h-full p-1.5" aria-hidden="true">
          <polygon points="11,10 25,10 30,16 18,29 6,16" fill={`${color}35`} stroke={color} strokeWidth="2" strokeLinejoin="round" />
          <path d="M6 16h24M11 10l7 19 7-19" fill="none" stroke="#FFFFFF" strokeWidth="1.5" strokeLinejoin="round" />
        </svg>
      );
    case 'drgn':
      // Dragon Realm: fierce dragon wing/flame
      return (
        <svg viewBox="0 0 36 36" className="w-full h-full p-1.5" aria-hidden="true">
          <path d="M10 27c0-9 5-14 14-17-2 5-1 8 3 10-5 1-7 4-7 8-3-1-6-1-10-1z" fill={`${color}45`} stroke={color} strokeWidth="2" strokeLinejoin="round" />
          <circle cx="20" cy="15" r="1.6" fill="#FFFFFF" />
        </svg>
      );
    case 'titn':
      // Titan Fort: armored bastion
      return (
        <svg viewBox="0 0 36 36" className="w-full h-full p-1.5" aria-hidden="true">
          <path d="M9 10h4v4h3v-4h4v4h3v-4h4v18H9V10z" fill={`${color}35`} stroke={color} strokeWidth="2" strokeLinejoin="round" />
          <path d="M15 28v-7h6v7" fill="none" stroke="#FFFFFF" strokeWidth="1.8" />
        </svg>
      );
    case 'nova':
      // Nova City: 4-point starburst skyline
      return (
        <svg viewBox="0 0 36 36" className="w-full h-full p-1.5" aria-hidden="true">
          <polygon points="18,5 21,15 31,18 21,21 18,31 15,21 5,18 15,15" fill={`${color}45`} stroke={color} strokeWidth="1.8" strokeLinejoin="round" />
          <circle cx="18" cy="18" r="3.2" fill="#FFFFFF" />
        </svg>
      );
    case 'gold':
      // Gold Haven: royal crown & bullion
      return (
        <svg viewBox="0 0 36 36" className="w-full h-full p-1.5" aria-hidden="true">
          <path d="M7 24l2-12 6 5 3-7 3 7 6-5 2 12H7z" fill={`${color}45`} stroke={color} strokeWidth="2" strokeLinejoin="round" />
          <rect x="8" y="26" width="20" height="3" rx="1.5" fill="#FFFFFF" />
        </svg>
      );
    default:
      // Community Empire custom crest fallback with ticker
      return (
        <svg viewBox="0 0 36 36" className="w-full h-full p-1" aria-hidden="true">
          <polygon
            points="18,4 30,11 30,25 18,32 6,25 6,11"
            fill={`${color}28`}
            stroke={color}
            strokeWidth="1.8"
          />
          <text
            x="18"
            y="21"
            textAnchor="middle"
            fill="#FFFFFF"
            fontSize="9.5"
            fontWeight="700"
            fontFamily="JetBrains Mono, monospace"
          >
            {ticker.slice(0, 4)}
          </text>
        </svg>
      );
  }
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
      : size === 'sm'
        ? 'w-8 h-8'
        : size === 'lg'
          ? 'w-14 h-14'
          : size === 'xl'
            ? 'w-20 h-20 sm:w-24 sm:h-24'
            : 'w-10 h-10';

  const shapeClass =
    shape === 'square'
      ? 'rounded-xl'
      : shape === 'hex'
        ? 'rounded-xl'
        : 'rounded-full';
  const showImage = Boolean(logoUrl && logoUrl.trim() && !imgError);

  return (
    <div
      className={`relative ${sizeClass} ${shapeClass} shrink-0 overflow-hidden flex items-center justify-center bg-[#15161b]`}
      style={{
        border: `2px solid ${color}`,
        boxShadow: `0 0 14px ${color}44`,
      }}
    >
      {showImage ? (
        <img
          src={logoUrl}
          alt={`${name} logo`}
          referrerPolicy="no-referrer"
          onError={() => setImgError(true)}
          className="w-full h-full object-cover"
        />
      ) : (
        renderGenesisInsignia(iconId, ticker, color)
      )}
    </div>
  );
};
