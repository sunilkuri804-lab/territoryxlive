import React from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Crown, Lock, Send, ShieldCheck, ArrowRight, X } from 'lucide-react';
import { TOTAL_PLOT_SUPPLY } from '../config/constants';
import { Plot, SupabaseUserHolding } from '../types/territory';
import { formatShares, formatUsdt, shortenAddress } from '../utils/bondingCurve';

interface AdminTreasuryModalProps {
  isOpen: boolean;
  isAdmin: boolean;
  onClose: () => void;
  plots: Plot[];
  adminHoldings: SupabaseUserHolding[];
  adminWallet: string;
  totalTxTaxesUsdt: number;
  withdrawnUsdt: number;
  onWithdrawAllToPhantom: () => void;
  onOpenFullAdminVault: () => void;
}

export const AdminTreasuryModal: React.FC<AdminTreasuryModalProps> = ({
  isOpen,
  isAdmin,
  onClose,
  plots,
  adminHoldings,
  adminWallet,
  totalTxTaxesUsdt,
  withdrawnUsdt,
  onWithdrawAllToPhantom,
  onOpenFullAdminVault,
}) => {
  // Strict defense-in-depth: never render Admin Treasury modal unless verified Admin
  if (!isOpen || !isAdmin) return null;

  const availableToWithdrawUsdt = Math.max(
    0,
    Number((totalTxTaxesUsdt - withdrawnUsdt).toFixed(4))
  );

  const plotMap = new Map(plots.filter((p) => p.claimed).map((p) => [p.empireId || p.id, p]));
  const totalAdminShares =
    adminHoldings.length > 0
      ? adminHoldings.reduce((s, h) => s + h.shares, 0)
      : plots.reduce((s, p) => s + (p.adminFreeShares ?? 0), 0);
  const totalAdminShareValueUsdt =
    adminHoldings.length > 0
      ? adminHoldings.reduce((s, h) => {
          const p = plotMap.get(h.empireId);
          return s + h.shares * (p?.currentPrice ?? h.avgEntryPrice);
        }, 0)
      : plots.reduce(
          (s, p) => s + (p.adminFreeShares ?? 0) * (p.currentPrice || 0),
          0
        );
  const allocatedEmpiresCount =
    adminHoldings.length > 0
      ? adminHoldings.length
      : plots.filter((p) => p.claimed && (p.adminFreeShares ?? 0) > 0).length;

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
                  Locked to {shortenAddress(adminWallet)}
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
                Unclaimed USDC
              </div>
              <div className="mt-1 font-mono text-lg font-extrabold text-[#4ade80] tabular-nums">
                {formatUsdt(availableToWithdrawUsdt, 4)}
              </div>
              <div className="mt-0.5 font-mono text-[10px] text-slate-500">
                Withdrawn: {formatUsdt(withdrawnUsdt, 4)}
              </div>
            </div>

            <div className="rounded-2xl bg-black border border-white/[0.08] p-3">
              <div className="text-[10px] font-mono uppercase text-slate-400">
                20% Admin Shares
              </div>
              <div className="mt-1 font-mono text-lg font-extrabold text-[#facc15] tabular-nums">
                {formatUsdt(totalAdminShareValueUsdt, 2)}
              </div>
              <div className="mt-0.5 font-mono text-[10px] text-slate-500 tabular-nums">
                {formatShares(totalAdminShares)} ({allocatedEmpiresCount} Empires · {(TOTAL_PLOT_SUPPLY * 0.2 / 1_000_000).toFixed(0)}M each)
              </div>
            </div>
          </div>

          <div className="rounded-2xl bg-black border border-white/[0.08] p-3 flex items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 text-slate-300 font-mono truncate">
              <Lock className="w-3.5 h-3.5 text-[#facc15] shrink-0" />
              <span className="truncate">{adminWallet}</span>
            </div>
            <span className="px-2 py-0.5 rounded bg-[#facc15]/15 text-[#facc15] font-mono text-[10px] font-bold shrink-0">
              ADMIN ONLY
            </span>
          </div>

          <div className="flex flex-col gap-2">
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
              onClick={() => {
                onClose();
                onOpenFullAdminVault();
              }}
              className="w-full min-h-[42px] px-4 rounded-xl bg-[#171920] hover:bg-[#1f222c] border border-white/[0.1] text-[#facc15] font-bold text-xs flex items-center justify-center gap-2 transition-all"
            >
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>Open Full Admin Vault &amp; 20% Holdings</span>
              <ArrowRight className="w-3.5 h-3.5 shrink-0" />
            </button>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
};
