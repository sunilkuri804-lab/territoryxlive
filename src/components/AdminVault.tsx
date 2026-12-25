import React, { useMemo, useState } from 'react';
import {
  ShieldCheck,
  Lock,
  RefreshCw,
  Copy,
  Check,
  Send,
  ExternalLink,
  Crown,
  ArrowUpRight,
  Wallet,
  Loader2,
  AlertTriangle,
} from 'lucide-react';
import {
  ADMIN_EMAIL,
  ADMIN_INITIAL_SHARES,
  TOTAL_PLOT_SUPPLY,
} from '../config/constants';
import {
  AdminLedgerEntry,
  AdminPayoutEntry,
  Plot,
  SupabaseUserHolding,
} from '../types/territory';
import { formatShares, formatUsdt, shortenAddress } from '../utils/bondingCurve';
import { getDevnetSolscanUrl } from '../lib/territoryContract';
import { EmpireAvatar } from './EmpireAvatar';
import { ContractVerifiedBadge } from './ContractVerifiedBadge';
import { AdminWithdrawForm } from './AdminWithdrawForm';

interface AdminVaultProps {
  plots: Plot[];
  adminHoldings: SupabaseUserHolding[];
  adminWallet: string;
  solBalance: number;
  usdcBalance: number;
  solUsdPrice?: number | null;
  totalTxTaxesUsdt: number;
  withdrawnUsdt: number;
  ledger: AdminLedgerEntry[];
  payoutHistory: AdminPayoutEntry[];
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
  onResetArena: () => void;
  onOpenEmpire?: (plot: Plot) => void;
}

export const AdminVault: React.FC<AdminVaultProps> = ({
  plots,
  adminHoldings,
  adminWallet,
  solBalance,
  usdcBalance,
  solUsdPrice = null,
  totalTxTaxesUsdt,
  withdrawnUsdt,
  ledger,
  payoutHistory,
  onRefreshBalance,
  onSendSol,
  onSendUsdc,
  onWithdrawAllToAdmin,
  onResetArena,
  onOpenEmpire,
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
  const [savedNotice, setSavedNotice] = useState(false);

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
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 1200);
  };

  const handleWithdrawFeesToPhantom = async () => {
    const dest = payoutPhantom.trim();
    if (!dest) {
      setFeeError('Enter a destination Phantom wallet address.');
      return;
    }
    if (effectiveFeeWithdrawSol <= 0) {
      setFeeError('No available SOL balance to withdraw right now.');
      return;
    }
    setFeeError(null);
    setFeeSuccessSig(null);
    setFeeWithdrawing(true);
    try {
      const amount = Number(effectiveFeeWithdrawSol.toFixed(6));
      const res = await onSendSol(dest, amount);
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

  // Merge Admin 2% share holdings (20,000,000 shares per Empire — strictly Admin-only view)
  const adminAllocationRows = useMemo(() => {
    const plotById = new Map<string, Plot>();
    for (const p of plots) {
      if (p.claimed) plotById.set(p.empireId || p.id, p);
    }

    const holdingByEmpire = new Map<string, SupabaseUserHolding>();
    for (const h of adminHoldings) {
      holdingByEmpire.set(h.empireId, h);
    }

    const rows: Array<{
      empireId: string;
      plot: Plot | undefined;
      shares: number;
      pctSupply: number;
      valueUsdt: number;
      fromSupabaseTable: boolean;
    }> = [];

    for (const p of plots) {
      if (!p.claimed) continue;
      const eid = p.empireId || p.id;
      const remoteH = holdingByEmpire.get(eid);
      const shares = remoteH ? remoteH.shares : p.adminFreeShares || ADMIN_INITIAL_SHARES;
      const supply = p.totalSupply || TOTAL_PLOT_SUPPLY;
      rows.push({
        empireId: eid,
        plot: p,
        shares,
        pctSupply: (shares / supply) * 100,
        valueUsdt: shares * p.currentPrice,
        fromSupabaseTable: Boolean(remoteH),
      });
    }

    for (const h of adminHoldings) {
      if (plotById.has(h.empireId) || h.shares <= 0.001) continue;
      rows.push({
        empireId: h.empireId,
        plot: undefined,
        shares: h.shares,
        pctSupply: (h.shares / TOTAL_PLOT_SUPPLY) * 100,
        valueUsdt: h.shares * h.avgEntryPrice,
        fromSupabaseTable: true,
      });
    }

    return rows.sort((a, b) => b.valueUsdt - a.valueUsdt);
  }, [plots, adminHoldings]);

  const totalAdminShares = useMemo(
    () => adminAllocationRows.reduce((sum, r) => sum + r.shares, 0),
    [adminAllocationRows]
  );
  const totalAdminHoldingsValueUsdt = useMemo(
    () => adminAllocationRows.reduce((sum, r) => sum + r.valueUsdt, 0),
    [adminAllocationRows]
  );

  const handleCopyAdminWallet = async () => {
    if (!displayWallet) return;
    try {
      await navigator.clipboard.writeText(displayWallet);
    } catch {
      // ignore clipboard errors
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="rounded-2xl bg-[#0d0e12] border border-white/[0.08] p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#facc15]/15 border border-[#facc15]/45 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5 text-[#facc15]" />
          </div>
          <div>
            <h1 className="font-display text-xl font-bold text-white">
              Admin Vault &amp; 2% Share Holdings
            </h1>
            <p className="text-xs text-slate-400">
              {ADMIN_EMAIL} · 2% (20M shares) per Empire allocated to{' '}
              <span className="font-mono text-slate-200">{shortWallet}</span> (hidden from normal users).
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={availableToWithdrawUsdt <= 0}
            onClick={onWithdrawAllToAdmin}
            className={`min-h-[42px] px-4 rounded-xl font-extrabold text-xs sm:text-sm flex items-center gap-2 transition-all ${
              availableToWithdrawUsdt > 0
                ? 'bg-[#4ade80] hover:brightness-110 text-[#15161b] shadow-[0_0_24px_rgba(74,222,128,0.35)] active:scale-95'
                : 'bg-[#171920] text-slate-500 border border-white/[0.08] cursor-not-allowed'
            }`}
          >
            <Send className="w-4 h-4 shrink-0" />
            <span>
              Withdraw to Admin Wallet ({shortWallet}) ·{' '}
              {formatUsdt(availableToWithdrawUsdt, 4)}
            </span>
          </button>

          <button
            type="button"
            onClick={onResetArena}
            className="min-h-[42px] px-3.5 rounded-xl bg-[#171920] hover:bg-[#1f222c] border border-white/[0.1] text-xs font-semibold text-slate-300 flex items-center gap-1.5 transition-all"
          >
            <RefreshCw className="w-3.5 h-3.5 text-[#4ade80]" />
            <span>Sync Supabase</span>
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <ContractVerifiedBadge />
        <span className="font-mono text-[11px] text-slate-400">
          Platform Fee Split: <strong className="text-white">0.7% Admin / 0.3% Creator</strong> (0.5%/0.5% War Winner)
        </span>
      </div>

      {/* Revenue & 2% Admin Share Metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl bg-[#0d0e12] border border-[#facc15]/30 p-4">
          <div className="text-xs text-slate-400">Admin 2% Share Portfolio</div>
          <div className="mt-1 font-mono text-xl sm:text-2xl font-bold text-[#facc15] tabular-nums">
            {formatUsdt(totalAdminHoldingsValueUsdt, 2)}
          </div>
          <div className="mt-1 font-mono text-[11px] text-slate-400 tabular-nums">
            {formatShares(totalAdminShares)} shares across {adminAllocationRows.length} Empires
          </div>
        </div>

        <div className="rounded-2xl bg-[#0d0e12] border border-white/[0.08] p-4">
          <div className="text-xs text-slate-400">Total Admin Fees Earned (0.7%)</div>
          <div className="mt-1 font-mono text-xl sm:text-2xl font-bold text-[#4ade80] tabular-nums">
            {totalAdminFeesSol !== null ? `${totalAdminFeesSol.toFixed(4)} SOL` : formatUsdt(totalTxTaxesUsdt, 4)}
          </div>
          <div className="mt-1 font-mono text-[11px] text-slate-400 tabular-nums">
            {formatUsdt(totalTxTaxesUsdt, 4)} USD · 0.5% War Winner boost
          </div>
        </div>

        <div className="rounded-2xl bg-[#0d0e12] border border-white/[0.08] p-4">
          <div className="text-xs text-slate-400">Unclaimed Admin Fees</div>
          <div className="mt-1 font-mono text-xl sm:text-2xl font-bold text-white tabular-nums">
            {formatUsdt(availableToWithdrawUsdt, 4)}
          </div>
          <div className="mt-1 font-mono text-[11px] text-slate-400 tabular-nums">
            {availableFeesSol !== null ? `${availableFeesSol.toFixed(4)} SOL · ` : ''}
            Withdrawn: {formatUsdt(withdrawnUsdt, 4)}
          </div>
        </div>

        <div className="rounded-2xl bg-[#0d0e12] border border-white/[0.08] p-4">
          <div className="text-xs text-slate-400">Live On-Chain Empires</div>
          <div className="mt-1 font-mono text-xl sm:text-2xl font-bold text-white tabular-nums">
            {plots.filter((p) => p.claimed).length}
          </div>
          <div className="mt-1 font-mono text-[11px] text-slate-400">
            1B Shares · 98% Curve / 2% Admin
          </div>
        </div>
      </div>

      {/* Configurable Payout Phantom Wallet & Withdraw Fees */}
      <div className="rounded-2xl bg-[#0d0e12] border border-[#4ade80]/30 p-4 sm:p-5 flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Wallet className="w-4 h-4 text-[#4ade80]" />
            <div>
              <h2 className="text-sm font-bold text-white">
                Payout Phantom Wallet Address (0.7% Fees)
              </h2>
              <p className="text-[11px] text-slate-400">
                Set your destination Phantom address to withdraw earned Admin fees directly on Solana Devnet.
              </p>
            </div>
          </div>
          {savedNotice && (
            <span className="font-mono text-[10px] font-bold text-[#4ade80]">
              Saved
            </span>
          )}
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5">
          <input
            type="text"
            value={payoutPhantom}
            onChange={(e) => handlePayoutChange(e.target.value)}
            placeholder="Paste destination Phantom Solana address..."
            className="flex-1 h-11 rounded-xl bg-black border border-white/[0.1] px-3.5 font-mono text-xs sm:text-sm text-white placeholder:text-slate-600 focus:outline-none focus:border-[#4ade80]/55"
          />
          <button
            type="button"
            disabled={feeWithdrawing || effectiveFeeWithdrawSol <= 0 || !payoutPhantom.trim()}
            onClick={handleWithdrawFeesToPhantom}
            className={`min-h-[44px] px-5 rounded-xl font-extrabold text-xs sm:text-sm flex items-center justify-center gap-2 whitespace-nowrap shrink-0 transition-all ${
              !feeWithdrawing && effectiveFeeWithdrawSol > 0 && payoutPhantom.trim()
                ? 'bg-[#4ade80] hover:brightness-110 text-[#15161b] shadow-[0_0_20px_rgba(74,222,128,0.3)] active:scale-95'
                : 'bg-[#171920] text-slate-500 border border-white/[0.08] cursor-not-allowed'
            }`}
          >
            {feeWithdrawing ? (
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
            ) : (
              <Send className="w-4 h-4 shrink-0" />
            )}
            <span>
              {feeWithdrawing
                ? 'Sending...'
                : `Withdraw Fees (${effectiveFeeWithdrawSol.toFixed(4)} SOL)`}
            </span>
          </button>
        </div>

        {feeError && (
          <div className="rounded-xl bg-rose-500/10 border border-rose-500/35 px-3 py-2 flex items-start gap-2 text-xs font-mono text-rose-300">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span className="break-all">{feeError}</span>
          </div>
        )}

        {feeSuccessSig && (
          <div className="rounded-xl bg-[#4ade80]/10 border border-[#4ade80]/35 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-[#4ade80]">
            <span>Fees sent to {shortenAddress(payoutPhantom.trim())}</span>
            <a
              href={getDevnetSolscanUrl('tx', feeSuccessSig)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-bold text-sky-300 hover:underline"
            >
              <span>View on Solscan Devnet</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        )}
      </div>

      {/* Admin 2% Empire Share Allocations Table */}
      <div className="rounded-2xl bg-[#0d0e12] border border-[#facc15]/35 overflow-hidden">
        <div className="p-4 border-b border-white/[0.08] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Crown className="w-4 h-4 text-[#facc15]" />
            <div>
              <h2 className="text-sm font-bold text-white">
                Admin / Platform Allocation (2%) (20,000,000 / Empire)
              </h2>
              <p className="text-[11px] text-slate-400">
                Strictly visible only to {ADMIN_EMAIL} ({shortWallet}).
              </p>
            </div>
          </div>
          <span className="px-2.5 py-1 rounded-full bg-[#facc15]/15 border border-[#facc15]/35 font-mono text-[10px] font-bold text-[#facc15]">
            {adminAllocationRows.length} Empire{adminAllocationRows.length === 1 ? '' : 's'}
          </span>
        </div>

        {adminAllocationRows.length === 0 ? (
          <div className="p-6 text-center text-xs font-mono text-slate-500">
            No Empires created yet.
          </div>
        ) : (
          <div className="overflow-x-auto max-h-[360px] overflow-y-auto">
            <table className="w-full text-left text-xs min-w-[560px]">
              <thead className="bg-black text-slate-400 font-mono text-[11px] border-b border-white/[0.08] sticky top-0">
                <tr>
                  <th className="py-2.5 px-4 font-semibold">Empire</th>
                  <th className="py-2.5 px-3 font-semibold">Plot</th>
                  <th className="py-2.5 px-3 font-semibold text-right">Admin Shares</th>
                  <th className="py-2.5 px-3 font-semibold text-right">Share %</th>
                  <th className="py-2.5 px-3 font-semibold text-right">Live Value</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {adminAllocationRows.map((row) => {
                  const p = row.plot;
                  return (
                    <tr key={row.empireId} className="hover:bg-white/[0.03] transition-colors">
                      <td className="py-2.5 px-4">
                        <div className="flex items-center gap-2.5 min-w-0">
                          {p && (
                            <EmpireAvatar
                              name={p.empireName}
                              ticker={p.ticker}
                              color={p.color}
                              logoUrl={p.logoUrl}
                              iconId={p.iconId}
                              size="sm"
                              shape="square"
                            />
                          )}
                          <div className="min-w-0">
                            <div className="font-display font-bold text-white truncate">
                              {p ? p.empireName : row.empireId}
                            </div>
                            <div className="font-mono text-[10px] text-slate-400">
                              ${p?.ticker || 'EMPIRE'} · {row.fromSupabaseTable ? 'Synced DB' : 'Contract Rule'}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-2.5 px-3 font-mono text-slate-300 whitespace-nowrap">
                        {p ? p.coord : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-bold text-white tabular-nums whitespace-nowrap">
                        {formatShares(row.shares)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-bold text-[#facc15] tabular-nums whitespace-nowrap">
                        {row.pctSupply.toFixed(1)}%
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-extrabold text-[#4ade80] tabular-nums whitespace-nowrap">
                        {formatUsdt(row.valueUsdt, 2)}
                      </td>
                      <td className="py-2.5 px-4 text-right whitespace-nowrap">
                        {p && onOpenEmpire ? (
                          <button
                            type="button"
                            onClick={() => onOpenEmpire(p)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/10 hover:bg-white/20 text-white font-mono text-[10px] font-bold transition-colors"
                          >
                            <span>Open</span>
                            <ArrowUpRight className="w-3 h-3" />
                          </button>
                        ) : (
                          <span className="text-slate-500 font-mono text-[10px]">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Official Admin Wallet */}
      <div className="rounded-2xl bg-[#0d0e12] border border-white/[0.08] p-4 sm:p-5 flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Lock className="w-4 h-4 text-[#facc15]" />
            <h2 className="text-sm font-bold text-white">
              Admin In-App Privy Wallet ({shortWallet})
            </h2>
          </div>
          <span className="px-2.5 py-0.5 rounded bg-[#facc15]/15 border border-[#facc15]/35 font-mono text-[11px] font-bold text-[#facc15]">
            ADMIN ONLY
          </span>
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5">
          <input
            type="text"
            readOnly
            value={displayWallet}
            className="flex-1 h-11 rounded-xl bg-black border border-white/[0.08] px-3.5 font-mono text-xs sm:text-sm text-[#4ade80] focus:outline-none"
          />
          <button
            type="button"
            onClick={handleCopyAdminWallet}
            className="min-h-[44px] px-5 rounded-xl bg-[#171920] hover:bg-[#1f222c] border border-white/[0.1] text-white font-semibold text-xs sm:text-sm flex items-center justify-center gap-2 whitespace-nowrap shrink-0 transition-all"
          >
            {copied ? <Check className="w-4 h-4 text-[#4ade80]" /> : <Copy className="w-4 h-4" />}
            <span>{copied ? 'Copied' : 'Copy Address'}</span>
          </button>
        </div>

        <AdminWithdrawForm
          walletAddress={displayWallet}
          solBalance={solBalance}
          usdcBalance={usdcBalance}
          onRefreshBalance={onRefreshBalance}
          onSendSol={onSendSol}
          onSendUsdc={onSendUsdc}
        />
      </div>

      {/* Treasury Ledger */}
      <div className="rounded-2xl bg-[#0d0e12] border border-white/[0.08] overflow-hidden">
        <div className="p-4 border-b border-white/[0.08] flex items-center justify-between">
          <h2 className="text-sm font-bold text-white">Treasury Settlement Ledger</h2>
          <span className="font-mono text-xs text-slate-400">{ledger.length} entries</span>
        </div>
        <div className="max-h-[340px] overflow-y-auto divide-y divide-white/[0.06]">
          {ledger.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">
              No treasury settlements recorded yet.
            </div>
          ) : (
            ledger.slice(0, 40).map((entry) => (
              <div
                key={entry.id}
                className="px-4 py-3 flex items-center justify-between gap-3 text-xs hover:bg-white/[0.03]"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-bold text-[#facc15]">SETTLED</span>
                    <span className="text-slate-200 truncate">{entry.empireName}</span>
                    <span className="font-mono text-slate-500">{entry.plotCoord}</span>
                  </div>
                  <div className="mt-0.5 font-mono text-[11px] text-slate-500 truncate">
                    {shortenAddress(entry.fromWallet)} → {shortenAddress(entry.routedTo)}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="font-mono font-bold text-[#4ade80] tabular-nums">
                    +{formatUsdt(entry.usdtAmount, 4)}
                  </span>
                  {entry.txSignature && (
                    <a
                      href={getDevnetSolscanUrl('tx', entry.txSignature)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-mono text-[10px] font-bold text-sky-300 hover:underline inline-flex items-center gap-0.5"
                    >
                      <span>TX</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Admin Payout History */}
      <div className="rounded-2xl bg-[#0d0e12] border border-white/[0.08] overflow-hidden">
        <div className="p-4 border-b border-white/[0.08] flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-white">
              Admin Payout History
            </h2>
            <p className="text-[11px] text-slate-400">
              Withdrawals routed to {displayWallet || 'Admin In-App Privy Wallet'}
            </p>
          </div>
          <span className="font-mono text-xs text-[#4ade80]">
            {payoutHistory.length} tx{payoutHistory.length === 1 ? '' : 's'}
          </span>
        </div>

        {payoutHistory.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-400">
            No withdrawals executed yet.
          </div>
        ) : (
          <div className="divide-y divide-white/[0.06]">
            {payoutHistory.map((tx) => (
              <div
                key={tx.id}
                className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs hover:bg-white/[0.03]"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded font-mono text-[10px] font-extrabold bg-[#4ade80]/20 border border-[#4ade80]/40 text-[#4ade80]">
                      ADMIN WITHDRAW
                    </span>
                    <span className="font-semibold text-white truncate">
                      Treasury USDC Sweep
                    </span>
                  </div>
                  <div className="mt-1 font-mono text-[11px] text-slate-400">
                    To {shortenAddress(tx.toAddress)} ·{' '}
                    {new Date(tx.timestamp).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                      second: '2-digit',
                    })}
                  </div>
                </div>

                <div className="flex items-center gap-3 shrink-0">
                  <span className="font-mono font-extrabold text-sm text-[#4ade80] tabular-nums">
                    +{formatUsdt(tx.usdtAmount, 4)} USDC
                  </span>
                  <a
                    href={getDevnetSolscanUrl('tx', tx.txSignature)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[32px] px-3 rounded-lg bg-[#171920] hover:bg-[#1f222c] border border-white/[0.1] font-mono text-[11px] font-bold text-sky-300 inline-flex items-center gap-1.5 transition-colors"
                  >
                    <span>Solscan</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
