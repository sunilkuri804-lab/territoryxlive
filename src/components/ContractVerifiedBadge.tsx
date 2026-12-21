import React from 'react';
import { ExternalLink, ShieldCheck } from 'lucide-react';
import {
  PROGRAM_ID,
  PROGRAM_SHORT,
  getDevnetSolscanUrl,
} from '../lib/territoryContract';

interface ContractVerifiedBadgeProps {
  compact?: boolean;
  className?: string;
}

export const ContractVerifiedBadge: React.FC<ContractVerifiedBadgeProps> = ({
  compact = false,
  className = '',
}) => {
  return (
    <a
      href={getDevnetSolscanUrl('account', PROGRAM_ID)}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(e) => e.stopPropagation()}
      title={`Verified Solana Devnet Smart Contract: ${PROGRAM_ID}`}
      className={`inline-flex items-center gap-1 rounded-lg border border-[#4ade80]/35 bg-[#4ade80]/10 hover:bg-[#4ade80]/15 text-[#4ade80] font-mono transition-colors ${
        compact ? 'px-1.5 py-0.5 text-[9px] leading-tight' : 'px-2.5 py-1.5 text-[11px]'
      } font-bold ${className}`}
    >
      <ShieldCheck className={compact ? 'w-2.5 h-2.5 shrink-0' : 'w-3.5 h-3.5 shrink-0'} />
      <span className="truncate">
        Verified Smart Contract: {PROGRAM_SHORT} (100% Locked Pool)
      </span>
      <ExternalLink className={compact ? 'w-2.5 h-2.5 shrink-0 opacity-75' : 'w-3 h-3 shrink-0 opacity-80'} />
    </a>
  );
};
