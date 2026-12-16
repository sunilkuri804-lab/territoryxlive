import React from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Crown, Lock, Send, ShieldCheck, ArrowRight, X } from 'lucide-react';
import { Plot } from '../types/territory';
import { formatShares, formatUsdt, shortenAddress } from '../utils/bondingCurve';

interface AdminTreasuryModalProps {
  isOpen: boolean;
  isAdmin: boolean;
  onClose: () => void;
  plots: Plot[];
  adminWallet: string;
  totalMintFeesUsdt: number;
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
  adminWallet,
  totalMintFeesUsdt,
  totalTxTaxesUsdt,
  withdrawnUsdt,
  onWithdrawAllToPhantom,
  onOpenFullAdminVault,
}) => {
  // Strict defense-in-depth: never render Admin Treasury modal unless verified Admin
  if (!isOpen || !isAdmin) return null;

  const uniqueEmpires = new Map<string, Plot>();
  for (const p of plots) {
    if (p.claimed && p.adminFreeShares > 0) {
      const key = p.empireId || p.id;
      if (!uniqueEmpires.has(key)) uniqueEmpires.set(key, p);
    }
  }
  const holdingsList = Array.from(uniqueEmpires.values());
  const totalSharesHeld = holdingsList.reduce((sum, p) => sum + p.adminFreeShares, 0);
  const totalSharesValue = holdingsList.reduce(
    (sum, p) => sum + p.adminFreeShares * p.currentPrice,
    0
  );

  const totalRevenueUsdt = totalMintFeesUsdt + totalTxTaxesUsdt;
  const availableToWithdrawUsdt = Math.max(
    0,
    Number((totalRevenueUsdt - withdrawnUsdt).toFixed(2))
  );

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
          className="relative w-full max-w-md rounded-2xl bg-[#1a1b22] border border-[#facc15]/45 p-5 sm:p-6 shadow-[0_24px_80px_rgba(0,0,0,0.88)] max-h-[90vh] overflow-y-auto flex flex-col gap-4"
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
              className="min-h-[38px] min-w-[38px] rounded-xl bg-[#252732] hover:bg-[#2f3241] border border-[#323646] text-slate-300 flex items-center justify-center shrink-0 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div className="rounded-xl bg-[#15161b] border border-[#2a2c38] p-3">
              <div className="text-[10px] font-mono uppercase text-slate-400">
                Unclaimed USDT
              </div>
              <div className="mt-1 font-mono text-lg font-extrabold text-[#4ade80] tabular-nums">
                {formatUsdt(availableToWithdrawUsdt)}
              </div>
              <div className="mt-0.5 font-mono text-[10px] text-slate-500">
                Withdrawn: {formatUsdt(withdrawnUsdt)}
              </div>
            </div>

            <div className="rounded-xl bg-[#15161b] border border-[#2a2c38] p-3">
              <div className="text-[10px] font-mono uppercase text-slate-400">
                2% Admin Shares
              </div>
              <div className="mt-1 font-mono text-lg font-extrabold text-[#facc15] tabular-nums">
                {formatUsdt(totalSharesValue)}
              </div>
              <div className="mt-0.5 font-mono text-[10px] text-slate-500">
                {formatShares(totalSharesHeld)} shares ({holdingsList.length} plots)
              </div>
            </div>

            <div className="rounded-xl bg-[#15161b] border border-[#2a2c38] p-3">
              <div className="text-[10px] font-mono uppercase text-slate-400">
                5 USDT Mint Fees
              </div>
              <div className="mt-1 font-mono text-sm font-bold text-white tabular-nums">
                {formatUsdt(totalMintFeesUsdt)}
              </div>
            </div>

            <div className="rounded-xl bg-[#15161b] border border-[#2a2c38] p-3">
              <div className="text-[10px] font-mono uppercase text-slate-400">
                0.5% Admin Fees
              </div>
              <div className="mt-1 font-mono text-sm font-bold text-white tabular-nums">
                {formatUsdt(totalTxTaxesUsdt)}
              </div>
            </div>
          </div>

          <div className="rounded-xl bg-[#15161b] border border-[#2a2c38] p-3 flex items-center justify-between gap-2 text-xs">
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
                  : 'bg-[#252732] text-slate-500 border border-[#323646] cursor-not-allowed'
              }`}
            >
              <Send className="w-4 h-4 shrink-0" />
              <span>
                Withdraw All USDT to Phantom · {formatUsdt(availableToWithdrawUsdt)}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenFullAdminVault();
              }}
              className="w-full min-h-[42px] px-4 rounded-xl bg-[#252732] hover:bg-[#2f3241] border border-[#323646] text-[#facc15] font-bold text-xs flex items-center justify-center gap-2 transition-all"
            >
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>Open Full Admin Vault &amp; Ledger</span>
              <ArrowRight className="w-3.5 h-3.5 shrink-0" />
            </button>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
};
