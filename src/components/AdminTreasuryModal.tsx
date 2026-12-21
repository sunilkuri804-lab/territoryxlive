import React, { useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Crown,
  Lock,
  Send,
  ShieldCheck,
  ArrowRight,
  X,
  Copy,
  Check,
  Settings2,
  Wallet,
} from 'lucide-react';
import { ADMIN_FEE_WALLET } from '../config/constants';
import { formatUsdt, shortenAddress } from '../utils/bondingCurve';
import { MeteoraVaultBadge } from './MeteoraVaultBadge';

interface AdminTreasuryModalProps {
  isOpen: boolean;
  isAdmin: boolean;
  onClose: () => void;
  adminWallet: string;
  totalTxTaxesUsdt: number;
  withdrawnUsdt: number;
  onWithdrawAllToPhantom: () => void;
  onOpenFullAdminVault: () => void;
  connectedPhantomAddress?: string | null;
  onOpenMeteoraConfig?: () => void;
  onConnectPhantom?: () => void | Promise<void>;
}

export const AdminTreasuryModal: React.FC<AdminTreasuryModalProps> = ({
  isOpen,
  isAdmin,
  onClose,
  adminWallet,
  totalTxTaxesUsdt,
  withdrawnUsdt,
  onWithdrawAllToPhantom,
  onOpenFullAdminVault,
  connectedPhantomAddress = null,
  onOpenMeteoraConfig,
  onConnectPhantom,
}) => {
  const [copied, setCopied] = useState(false);
  const [connectingPhantom, setConnectingPhantom] = useState(false);

  // Strict defense-in-depth: never render Admin Treasury modal unless verified Admin
  if (!isOpen || !isAdmin) return null;

  const officialWallet = ADMIN_FEE_WALLET;
  const displayWallet = adminWallet || officialWallet;
  const isOfficialPhantomConnected =
    connectedPhantomAddress === officialWallet;

  const availableToWithdrawUsdt = Math.max(
    0,
    Number((totalTxTaxesUsdt - withdrawnUsdt).toFixed(4))
  );

  const handleCopyWallet = async () => {
    try {
      await navigator.clipboard.writeText(officialWallet);
    } catch {
      // ignore clipboard errors
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handlePhantomClick = async () => {
    if (!onConnectPhantom) return;
    setConnectingPhantom(true);
    try {
      await onConnectPhantom();
    } finally {
      setConnectingPhantom(false);
    }
  };

  return (
    <AnimatePresence>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Admin Treasury Modal"
        className="fixed inset-0 z-50 flex items-center justify-center p-4"
      >
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onClick={onClose}
          className="absolute inset-0 bg-black/80 backdrop-blur-md"
        />

        <motion.div
          initial={{ opacity: 0, scale: 0.92, y: 10 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.94, y: 8 }}
          transition={{ type: 'spring', damping: 28, stiffness: 360 }}
          className="relative w-full max-w-md rounded-3xl bg-[#0a0b0e] border border-[#facc15]/45 p-5 sm:p-6 shadow-[0_24px_80px_rgba(0,0,0,0.92)] max-h-[90vh] overflow-y-auto flex flex-col gap-4"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-10 h-10 rounded-xl bg-[#facc15]/15 border border-[#facc15]/45 flex items-center justify-center shrink-0">
                <Crown className="w-5 h-5 text-[#facc15]" />
              </div>
              <div>
                <h2 className="font-display text-lg font-bold text-white">
                  Admin Treasury
                </h2>
                <p className="text-[11px] font-mono text-slate-400">
                  Official Fee Wallet · {shortenAddress(officialWallet)}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Admin Treasury modal"
              className="min-h-[38px] min-w-[38px] rounded-full bg-[#171920] hover:bg-[#1f222c] border border-white/[0.1] text-slate-300 flex items-center justify-center shrink-0 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div className="rounded-2xl bg-black border border-white/[0.08] p-3">
              <div className="text-[10px] font-mono uppercase text-slate-400">
                Unclaimed Fee USDC
              </div>
              <div className="mt-1 font-mono text-lg font-extrabold text-[#4ade80] tabular-nums">
                {formatUsdt(availableToWithdrawUsdt, 4)}
              </div>
              <div className="mt-0.5 font-mono text-[10px] text-slate-500">
                Withdrawn: {formatUsdt(withdrawnUsdt, 4)}
              </div>
            </div>

            <div className="rounded-2xl bg-black border border-[#4ade80]/25 p-3">
              <div className="text-[10px] font-mono uppercase text-slate-400">
                Pool Allocation
              </div>
              <div className="mt-1 font-mono text-sm font-extrabold text-[#4ade80] leading-tight">
                0% Pre-mine
              </div>
              <div className="mt-0.5 font-mono text-[10px] text-slate-400 leading-snug">
                100% Locked Meteora Pool
              </div>
            </div>
          </div>

          {/* Official Admin Fee Wallet */}
          <div className="rounded-2xl bg-black border border-white/[0.08] p-3 flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-mono uppercase text-slate-400 flex items-center gap-1.5">
                <Lock className="w-3 h-3 text-[#facc15]" />
                <span>Admin Fee Wallet (Fees Only)</span>
              </span>
              <span className="px-2 py-0.5 rounded bg-[#facc15]/15 text-[#facc15] font-mono text-[10px] font-bold shrink-0">
                0.7% / 0.5%
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[11px] text-[#4ade80] break-all">
                {displayWallet}
              </span>
              <button
                type="button"
                onClick={handleCopyWallet}
                aria-label="Copy official Admin Fee Wallet"
                className="min-h-[30px] px-2.5 rounded-lg bg-[#171920] hover:bg-[#1f222c] border border-white/[0.1] text-white font-mono text-[10px] font-bold flex items-center gap-1 shrink-0"
              >
                {copied ? <Check className="w-3 h-3 text-[#4ade80]" /> : <Copy className="w-3 h-3" />}
                <span>{copied ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
            <p className="text-[10px] font-mono text-slate-400 leading-relaxed">
              Receives <strong className="text-white">0.7%</strong> standard platform fees and{' '}
              <strong className="text-[#facc15]">0.5%</strong> during a 12H War Winner boost. Never holds user liquidity.
            </p>
          </div>

          <MeteoraVaultBadge className="w-full justify-center" />

          {/* External Phantom & Meteora Config Controls */}
          <div className="flex flex-col gap-2">
            {onOpenMeteoraConfig && (
              <button
                type="button"
                onClick={onOpenMeteoraConfig}
                className="w-full min-h-[44px] px-4 rounded-xl bg-[#facc15] hover:brightness-110 text-black font-extrabold text-xs sm:text-sm flex items-center justify-center gap-2 transition-all active:scale-[0.99]"
              >
                <Settings2 className="w-4 h-4 shrink-0" />
                <span>Initialize Partner Config (Devnet/Mainnet)</span>
              </button>
            )}

            {onConnectPhantom && (
              <button
                type="button"
                disabled={connectingPhantom}
                onClick={handlePhantomClick}
                className={`w-full min-h-[42px] px-4 rounded-xl border font-bold text-xs flex items-center justify-center gap-2 transition-all ${
                  isOfficialPhantomConnected
                    ? 'bg-[#4ade80]/15 border-[#4ade80]/40 text-[#4ade80]'
                    : 'bg-[#171920] hover:bg-[#1f222c] border-white/[0.12] text-white'
                }`}
              >
                <Wallet className="w-4 h-4 shrink-0" />
                <span>
                  {connectingPhantom
                    ? 'Connecting Phantom...'
                    : isOfficialPhantomConnected
                    ? `Phantom Ready · ${shortenAddress(officialWallet)} (Switch)`
                    : connectedPhantomAddress
                    ? `Switch Phantom to ${shortenAddress(officialWallet)}`
                    : `Connect Phantom (${shortenAddress(officialWallet)})`}
                </span>
              </button>
            )}

            <button
              type="button"
              disabled={availableToWithdrawUsdt <= 0}
              onClick={onWithdrawAllToPhantom}
              className={`w-full min-h-[44px] px-4 rounded-xl font-extrabold text-xs sm:text-sm flex items-center justify-center gap-2 transition-all ${
                availableToWithdrawUsdt > 0
                  ? 'bg-[#4ade80] hover:brightness-110 text-[#15161b] shadow-[0_0_20px_rgba(74,222,128,0.3)] active:scale-[0.99]'
                  : 'bg-[#171920] text-slate-500 border border-white/[0.08] cursor-not-allowed'
              }`}
            >
              <Send className="w-4 h-4 shrink-0" />
              <span>
                Withdraw to Phantom · {formatUsdt(availableToWithdrawUsdt, 4)}
              </span>
            </button>

            <button
              type="button"
              onClick={onOpenFullAdminVault}
              className="w-full min-h-[42px] px-4 rounded-xl bg-[#171920] hover:bg-[#1f222c] border border-white/[0.1] text-[#facc15] font-bold text-xs flex items-center justify-center gap-2 transition-all"
            >
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>Open Full Admin Vault</span>
              <ArrowRight className="w-3.5 h-3.5 shrink-0" />
            </button>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
};
