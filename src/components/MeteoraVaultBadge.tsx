import React from 'react';
import { ExternalLink, ShieldCheck } from 'lucide-react';
import {
  METEORA_DBC_PROGRAM_ID,
  METEORA_PROGRAM_SHORT,
  type MeteoraNetwork,
  getSolscanUrl,
} from '../lib/meteoraDbc';

interface MeteoraVaultBadgeProps {
  network?: MeteoraNetwork;
  compact?: boolean;
  className?: string;
}

export const MeteoraVaultBadge: React.FC<MeteoraVaultBadgeProps> = ({
  network = 'mainnet-beta',
  compact = false,
  className = '',
}) => {
  return (
    <a
      href={getSolscanUrl('account', METEORA_DBC_PROGRAM_ID, network)}
      target="_blank"
      rel="noopener noreferrer"
      title={`Verify Meteora DBC Smart Contract: ${METEORA_DBC_PROGRAM_ID}`}
      className={`inline-flex items-center gap-1.5 rounded-lg border border-[#4ade80]/35 bg-[#4ade80]/10 hover:bg-[#4ade80]/15 text-[#4ade80] font-mono transition-colors ${
        compact ? 'px-2 py-1 text-[10px]' : 'px-2.5 py-1.5 text-[11px]'
      } font-bold ${className}`}
    >
      <ShieldCheck className={compact ? 'w-3 h-3 shrink-0' : 'w-3.5 h-3.5 shrink-0'} />
      <span className="truncate">
        100% Liquidity Locked in Meteora Vault ({METEORA_PROGRAM_SHORT})
      </span>
      <ExternalLink className="w-3 h-3 shrink-0 opacity-80" />
    </a>
  );
};
