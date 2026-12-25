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
  Wallet,
  Loader2,
  AlertTriangle,
  ExternalLink,
} from 'lucide-react';
import { ADMIN_INITIAL_SHARES } from '../config/constants';
import { Plot, SupabaseUserHolding } from '../types/territory';
import { formatShares, formatUsdt, shortenAddress } from '../utils/bondingCurve';
import { getDevnetSolscanUrl } from '../lib/territoryContract';
import { ContractVerifiedBadge } from './ContractVerifiedBadge';
import { AdminWithdrawForm } from './AdminWithdrawForm';

interface AdminTreasuryModalProps {
  isOpen: boolean;
  isAdmin: boolean;
  onClose: () => void;
  plots: Plot[];
  adminHoldings: SupabaseUserHolding[];
  adminWallet: string;
  solBalance: number;
  usdcBalance: number;
  solUsdPrice?: number | null;
  totalTxTaxesUsdt: number;
  withdrawnUsdt: number;
  onRefreshBalance: () => Promise<{
    balance: number;
    usdcBalance?: number;
    solBalance?: number;
    syncedFromRpc: boolean;
  }>;
  onSendSol: (
    toAddress: string,
    amountSol: number
  ) => Promise<{ ok: boolean; txSignature?: string; error?: string }>;
  onSendUsdc: (
    toAddress: string,
    amountUsdc: number
  ) => Promise<{ ok: boolean; txSignature?: string; error?: string }>;
  onWithdrawAllToAdmin: () => void;
  onOpenFullAdminVault: () => void;
}

export const AdminTreasuryModal: React.FC<AdminTreasuryModalProps> = ({
  isOpen,
  isAdmin,
  onClose,
  plots,
  adminHoldings,
  adminWallet,
  solBalance,
  usdcBalance,
  solUsdPrice = null,
  totalTxTaxesUsdt,
  withdrawnUsdt,
  onRefreshBalance,
  onSendSol,
  onSendUsdc,
  onWithdrawAllToAdmin,
  onOpenFullAdminVault,
}) => {
  const PAYOUT_KEY = 'territoryx_admin_payout_phantom_v1';
  const [copied, setCopied] = useState(false);
  const [payoutPhantom, setPayoutPhantom] = useState<string>(() => {
    try {
      return localStorage.getItem(PAYOUT_KEY) || adminWallet || '';
    } catch {
      return adminWallet || '';
    }
  });
  const [feeWithdrawing, setFeeWithdrawing] = useState(false);
  const [feeError, setFeeError] = useState<string | null>(null);
  const [feeSuccessSig, setFeeSuccessSig] = useState<string | null>(null);

  // Strict defense-in-depth: never render Admin Treasury modal unless verified Admin
  if (!isOpen || !isAdmin) return null;

  const displayWallet = adminWallet || '';
  const shortWallet = displayWallet ? shortenAddress(displayWallet) : 'In-App Wallet';
  const availableToWithdrawUsdt = Math.max(
    0,
    Number((totalTxTaxesUsdt - withdrawnUsdt).toFixed(4))
  );
  const totalAdminFeesSol =
    solUsdPrice && solUsdPrice > 0 ? totalTxTaxesUsdt / solUsdPrice : null;
  const availableFeesSol =
    solUsdPrice && solUsdPrice > 0 ? availableToWithdrawUsdt / solUsdPrice : null;
  const maxSendableSol = Math.max(0, solBalance - 0.001);
  const effectiveFeeWithdrawSol =
    availableFeesSol !== null
      ? Math.min(availableFeesSol, maxSendableSol)
      : maxSendableSol;

  const handlePayoutChange = (value: string) => {
    setPayoutPhantom(value);
    setFeeError(null);
    setFeeSuccessSig(null);
    try {
      localStorage.setItem(PAYOUT_KEY, value.trim());
    } catch {
      // ignore storage errors
    }
  };

  const handleWithdrawFees = async () => {
    const dest = payoutPhantom.trim();
    if (!dest) {
      setFeeError('Enter a destination Phantom wallet address.');
      return;
    }
    if (effectiveFeeWithdrawSol <= 0) {
      setFeeError('No available SOL balance to withdraw.');
      return;
    }
    setFeeError(null);
    setFeeSuccessSig(null);
    setFeeWithdrawing(true);
    try {
      const res = await onSendSol(dest, Number(effectiveFeeWithdrawSol.toFixed(6)));
      if (!res.ok) {
        setFeeError(res.error || 'Fee withdrawal failed.');
      } else if (res.txSignature) {
        setFeeSuccessSig(res.txSignature);
      }
    } catch (err) {
      setFeeError(err instanceof Error ? err.message : 'Fee withdrawal failed.');
    } finally {
      setFeeWithdrawing(false);
    }
  };

  const plotMap = new Map(plots.filter((p) => p.claimed).map((p) => [p.empireId || p.id, p]));
  const claimedCount = plots.filter((p) => p.claimed).length;
  const totalAdminShares =
    adminHoldings.length > 0
      ? adminHoldings.reduce((s, h) => s + h.shares, 0)
      : claimedCount * ADMIN_INITIAL_SHARES;
  const totalAdminShareValueUsdt =
    adminHoldings.length > 0
      ? adminHoldings.reduce((s, h) => {
          const p = plotMap.get(h.empireId);
          return s + h.shares * (p?.currentPrice ?? h.avgEntryPrice);
        }, 0)
      : plots
          .filter((p) => p.claimed)
          .reduce((s, p) => s + (p.adminFreeShares || ADMIN_INITIAL_SHARES) * (p.currentPrice || 0), 0);

  const handleCopyWallet = async () => {
    if (!displayWallet) return;
    try {
      await navigator.clipboard.writeText(displayWallet);
    } catch {
      // ignore clipboard errors
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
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
                  Admin In-App Privy Wallet · {shortWallet}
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
                Admin Fees Earned (0.7%)
              </div>
              <div className="mt-1 font-mono text-lg font-extrabold text-[#4ade80] tabular-nums">
                {totalAdminFeesSol !== null ? `${totalAdminFeesSol.toFixed(4)} SOL` : formatUsdt(totalTxTaxesUsdt, 4)}
              </div>
              <div className="mt-0.5 font-mono text-[10px] text-slate-400 tabular-nums">
                {formatUsdt(totalTxTaxesUsdt, 4)} · Avail: {formatUsdt(availableToWithdrawUsdt, 4)}
              </div>
            </div>

            <div className="rounded-2xl bg-black border border-[#facc15]/25 p-3">
              <div className="text-[10px] font-mono uppercase text-slate-400">
                Admin / Platform Allocation (2%)
              </div>
              <div className="mt-1 font-mono text-lg font-extrabold text-[#facc15] tabular-nums">
                {formatUsdt(totalAdminShareValueUsdt, 2)}
              </div>
              <div className="mt-0.5 font-mono text-[10px] text-slate-400 tabular-nums">
                {formatShares(totalAdminShares)} ({claimedCount} Empires · 20.00M each)
              </div>
            </div>
          </div>

          <div className="rounded-2xl bg-black border border-[#4ade80]/25 p-3 flex flex-col gap-2">
            <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase text-slate-400">
              <Wallet className="w-3 h-3 text-[#4ade80]" />
              <span>Payout Phantom Wallet Address</span>
            </div>
            <input
              type="text"
              value={payoutPhantom}
              onChange={(e) => handlePayoutChange(e.target.value)}
              placeholder="Destination Phantom Solana address..."
              className="w-full h-9 rounded-lg bg-[#0d0e12] border border-white/[0.1] px-2.5 font-mono text-[11px] text-white placeholder:text-slate-600 focus:outline-none focus:border-[#4ade80]/55"
            />
            <button
              type="button"
              disabled={feeWithdrawing || effectiveFeeWithdrawSol <= 0 || !payoutPhantom.trim()}
              onClick={handleWithdrawFees}
              className={`w-full min-h-[38px] px-3 rounded-lg font-extrabold text-xs flex items-center justify-center gap-1.5 transition-all ${
                !feeWithdrawing && effectiveFeeWithdrawSol > 0 && payoutPhantom.trim()
                  ? 'bg-[#4ade80] hover:brightness-110 text-[#15161b] active:scale-[0.99]'
                  : 'bg-[#171920] text-slate-500 border border-white/[0.08] cursor-not-allowed'
              }`}
            >
              {feeWithdrawing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              ) : (
                <Send className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>
                {feeWithdrawing
                  ? 'Sending...'
                  : `Withdraw Fees (${effectiveFeeWithdrawSol.toFixed(4)} SOL)`}
              </span>
            </button>
            {feeError && (
              <div className="flex items-start gap-1.5 text-[10px] font-mono text-rose-300">
                <AlertTriangle className="w-3 h-3 shrink-0 mt-0.5" />
                <span className="break-all">{feeError}</span>
              </div>
            )}
            {feeSuccessSig && (
              <a
                href={getDevnetSolscanUrl('tx', feeSuccessSig)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-1 text-[10px] font-mono font-bold text-sky-300 hover:underline"
              >
                <span>Fees Sent · View Solscan Devnet</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            )}
          </div>

          <div className="rounded-2xl bg-black border border-white/[0.08] p-3 flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-mono uppercase text-slate-400 flex items-center gap-1.5">
                <Lock className="w-3 h-3 text-[#facc15]" />
                <span>Admin Wallet (Hidden from users)</span>
              </span>
              <span className="px-2 py-0.5 rounded bg-[#facc15]/15 text-[#facc15] font-mono text-[10px] font-bold shrink-0">
                0.7% / 0.5%
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[11px] text-[#4ade80] break-all">
                {displayWallet || 'Log in with Google/Email to activate wallet'}
              </span>
              <button
                type="button"
                disabled={!displayWallet}
                onClick={handleCopyWallet}
                aria-label="Copy official Admin Wallet"
                className="min-h-[30px] px-2.5 rounded-lg bg-[#171920] hover:bg-[#1f222c] border border-white/[0.1] text-white font-mono text-[10px] font-bold flex items-center gap-1 shrink-0 disabled:opacity-40"
              >
                {copied ? <Check className="w-3 h-3 text-[#4ade80]" /> : <Copy className="w-3 h-3" />}
                <span>{copied ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
            <p className="text-[10px] font-mono text-slate-400 leading-relaxed">
              Receives <strong className="text-white">0.7%</strong> normal platform fee and{' '}
              <strong className="text-[#facc15]">0.5%</strong> while a 12H War Winner boost is active.
            </p>
          </div>

          <AdminWithdrawForm
            walletAddress={displayWallet}
            solBalance={solBalance}
            usdcBalance={usdcBalance}
            onRefreshBalance={onRefreshBalance}
            onSendSol={onSendSol}
            onSendUsdc={onSendUsdc}
            compact
          />

          <ContractVerifiedBadge className="w-full justify-center" />

          <div className="flex flex-col gap-2">
            <button
              type="button"
              disabled={availableToWithdrawUsdt <= 0}
              onClick={onWithdrawAllToAdmin}
              className={`w-full min-h-[44px] px-4 rounded-xl font-extrabold text-xs sm:text-sm flex items-center justify-center gap-2 transition-all ${
                availableToWithdrawUsdt > 0
                  ? 'bg-[#4ade80] hover:brightness-110 text-[#15161b] shadow-[0_0_20px_rgba(74,222,128,0.3)] active:scale-[0.99]'
                  : 'bg-[#171920] text-slate-500 border border-white/[0.08] cursor-not-allowed'
              }`}
            >
              <Send className="w-4 h-4 shrink-0" />
              <span>
                Withdraw to Admin Wallet · {formatUsdt(availableToWithdrawUsdt, 4)}
              </span>
            </button>

            <button
              type="button"
              onClick={onOpenFullAdminVault}
              className="w-full min-h-[42px] px-4 rounded-xl bg-[#171920] hover:bg-[#1f222c] border border-white/[0.1] text-[#facc15] font-bold text-xs flex items-center justify-center gap-2 transition-all"
            >
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>Open Full Admin Vault &amp; 2% Holdings</span>
              <ArrowRight className="w-3.5 h-3.5 shrink-0" />
            </button>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
};
