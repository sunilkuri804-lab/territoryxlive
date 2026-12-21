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
  Settings2,
} from 'lucide-react';
import {
  ADMIN_EMAIL,
  ADMIN_FEE_WALLET,
  ADMIN_PHANTOM_WALLET,
  TOTAL_PLOT_SUPPLY,
} from '../config/constants';
import {
  AdminLedgerEntry,
  PhantomPayoutEntry,
  Plot,
  SupabaseUserHolding,
} from '../types/territory';
import { formatShares, formatUsdt, shortenAddress } from '../utils/bondingCurve';
import { EmpireAvatar } from './EmpireAvatar';
import { MeteoraVaultBadge } from './MeteoraVaultBadge';

interface AdminVaultProps {
  plots: Plot[];
  adminHoldings: SupabaseUserHolding[];
  adminWallet: string;
  totalTxTaxesUsdt: number;
  withdrawnUsdt: number;
  ledger: AdminLedgerEntry[];
  phantomPayouts: PhantomPayoutEntry[];
  onWithdrawAllToPhantom: () => void;
  onResetArena: () => void;
  onOpenEmpire?: (plot: Plot) => void;
  connectedWalletAddress?: string | null;
  connectedPhantomAddress?: string | null;
  onOpenMeteoraConfig?: () => void;
}

export const AdminVault: React.FC<AdminVaultProps> = ({
  plots,
  adminHoldings,
  adminWallet,
  totalTxTaxesUsdt,
  withdrawnUsdt,
  ledger,
  phantomPayouts,
  onWithdrawAllToPhantom,
  onResetArena,
  onOpenEmpire,
  connectedWalletAddress = null,
  connectedPhantomAddress = null,
  onOpenMeteoraConfig,
}) => {
  const [copied, setCopied] = useState(false);
  const canInitMeteoraConfig =
    connectedWalletAddress === ADMIN_FEE_WALLET ||
    connectedPhantomAddress === ADMIN_FEE_WALLET;

  const availableToWithdrawUsdt = Math.max(
    0,
    Number((totalTxTaxesUsdt - withdrawnUsdt).toFixed(4))
  );

  // Merge Supabase user_holdings rows for Admin with live Empire metadata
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
      walletAddress: string;
      fromSupabaseTable: boolean;
    }> = [];

    for (const p of plots) {
      if (!p.claimed) continue;
      const eid = p.empireId || p.id;
      const remoteH = holdingByEmpire.get(eid);
      const shares = remoteH ? remoteH.shares : p.adminFreeShares ?? 0;
      if (shares <= 0.001) continue;
      const supply = p.totalSupply || TOTAL_PLOT_SUPPLY;
      rows.push({
        empireId: eid,
        plot: p,
        shares,
        pctSupply: (shares / supply) * 100,
        valueUsdt: shares * p.currentPrice,
        walletAddress: remoteH?.walletAddress || adminWallet,
        fromSupabaseTable: Boolean(remoteH),
      });
    }

    // Also include any user_holdings row whose Empire isn't loaded yet
    for (const h of adminHoldings) {
      if (plotById.has(h.empireId) || h.shares <= 0.001) continue;
      rows.push({
        empireId: h.empireId,
        plot: undefined,
        shares: h.shares,
        pctSupply: (h.shares / TOTAL_PLOT_SUPPLY) * 100,
        valueUsdt: h.shares * h.avgEntryPrice,
        walletAddress: h.walletAddress,
        fromSupabaseTable: true,
      });
    }

    return rows.sort((a, b) => b.valueUsdt - a.valueUsdt);
  }, [plots, adminHoldings, adminWallet]);

  const totalAdminShares = useMemo(
    () => adminAllocationRows.reduce((sum, r) => sum + r.shares, 0),
    [adminAllocationRows]
  );
  const totalAdminHoldingsValueUsdt = useMemo(
    () => adminAllocationRows.reduce((sum, r) => sum + r.valueUsdt, 0),
    [adminAllocationRows]
  );

  const handleCopyAdminWallet = async () => {
    try {
      await navigator.clipboard.writeText(adminWallet || ADMIN_PHANTOM_WALLET);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(true);
    }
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
              Admin Vault &amp; 20% Share Holdings
            </h1>
            <p className="text-xs text-slate-400">
              {ADMIN_EMAIL} · 20% (200M shares) per Empire in Supabase <span className="font-mono text-slate-300">user_holdings</span>.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={availableToWithdrawUsdt <= 0}
            onClick={onWithdrawAllToPhantom}
            className={`min-h-[42px] px-4 rounded-xl font-extrabold text-xs sm:text-sm flex items-center gap-2 transition-all ${
              availableToWithdrawUsdt > 0
                ? 'bg-[#4ade80] hover:brightness-110 text-[#15161b] shadow-[0_0_24px_rgba(74,222,128,0.35)] active:scale-95'
                : 'bg-[#171920] text-slate-500 border border-white/[0.08] cursor-not-allowed'
            }`}
          >
            <Send className="w-4 h-4 shrink-0" />
            <span>
              Withdraw to Phantom ({shortenAddress(adminWallet)}) ·{' '}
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

          {canInitMeteoraConfig && onOpenMeteoraConfig && (
            <button
              type="button"
              onClick={onOpenMeteoraConfig}
              className="min-h-[42px] px-4 rounded-xl bg-[#facc15] hover:brightness-110 text-black font-extrabold text-xs sm:text-sm flex items-center gap-1.5 transition-all active:scale-95"
            >
              <Settings2 className="w-4 h-4 shrink-0" />
              <span>Admin Config Setup</span>
            </button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <MeteoraVaultBadge />
        <span className="font-mono text-[11px] text-slate-400">
          Admin Fee Wallet (0.7% fee only): <strong className="text-white">{shortenAddress(ADMIN_FEE_WALLET)}</strong>
        </span>
      </div>

      {/* Revenue & Share Allocation Metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl bg-[#0d0e12] border border-[#facc15]/30 p-4">
          <div className="text-xs text-slate-400">Admin 20% Share Portfolio</div>
          <div className="mt-1 font-mono text-xl sm:text-2xl font-bold text-[#facc15] tabular-nums">
            {formatUsdt(totalAdminHoldingsValueUsdt, 2)}
          </div>
          <div className="mt-1 font-mono text-[11px] text-slate-400 tabular-nums">
            {formatShares(totalAdminShares)} shares across {adminAllocationRows.length} Empires
          </div>
        </div>

        <div className="rounded-2xl bg-[#0d0e12] border border-white/[0.08] p-4">
          <div className="text-xs text-slate-400">Treasury Sweep Volume</div>
          <div className="mt-1 font-mono text-xl sm:text-2xl font-bold text-[#4ade80] tabular-nums">
            {formatUsdt(totalTxTaxesUsdt, 4)}
          </div>
          <div className="mt-1 font-mono text-[11px] text-slate-400">
            {ledger.length} split swap{ledger.length === 1 ? '' : 's'}
          </div>
        </div>

        <div className="rounded-2xl bg-[#0d0e12] border border-white/[0.08] p-4">
          <div className="text-xs text-slate-400">Unclaimed Treasury USDC</div>
          <div className="mt-1 font-mono text-xl sm:text-2xl font-bold text-white tabular-nums">
            {formatUsdt(availableToWithdrawUsdt, 4)}
          </div>
          <div className="mt-1 font-mono text-[11px] text-slate-400">
            Withdrawn: {formatUsdt(withdrawnUsdt, 4)}
          </div>
        </div>

        <div className="rounded-2xl bg-[#0d0e12] border border-white/[0.08] p-4">
          <div className="text-xs text-slate-400">Live Supabase Empires</div>
          <div className="mt-1 font-mono text-xl sm:text-2xl font-bold text-white tabular-nums">
            {plots.filter((p) => p.claimed).length}
          </div>
          <div className="mt-1 font-mono text-[11px] text-slate-400">
            1B Supply · 20% Admin Allocation
          </div>
        </div>
      </div>

      {/* Admin 20% Empire Share Holdings from Supabase `user_holdings` */}
      <div className="rounded-2xl bg-[#0d0e12] border border-[#facc15]/35 overflow-hidden">
        <div className="p-4 border-b border-white/[0.08] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Crown className="w-4 h-4 text-[#facc15]" />
            <div>
              <h2 className="text-sm font-bold text-white">
                Admin 20% Empire Share Allocations (Supabase <span className="font-mono text-[#facc15]">user_holdings</span>)
              </h2>
              <p className="text-[11px] text-slate-400">
                Credited automatically (200,000,000 shares per Empire) to {ADMIN_EMAIL} ({shortenAddress(adminWallet)})
              </p>
            </div>
          </div>
          <span className="px-2.5 py-1 rounded-full bg-[#facc15]/15 border border-[#facc15]/35 font-mono text-[10px] font-bold text-[#facc15]">
            {adminAllocationRows.length} Empire{adminAllocationRows.length === 1 ? '' : 's'}
          </span>
        </div>

        {adminAllocationRows.length === 0 ? (
          <div className="p-6 text-center text-xs font-mono text-slate-500">
            No Admin share allocations found yet. Create or seed an Empire to credit 200,000,000 shares.
          </div>
        ) : (
          <div className="overflow-x-auto max-h-[360px] overflow-y-auto">
            <table className="w-full text-left text-xs min-w-[560px]">
              <thead className="bg-black text-slate-400 font-mono text-[11px] border-b border-white/[0.08] sticky top-0">
                <tr>
                  <th className="py-2.5 px-4 font-semibold">Empire</th>
                  <th className="py-2.5 px-3 font-semibold">Plot</th>
                  <th className="py-2.5 px-3 font-semibold text-right">Admin Shares</th>
                  <th className="py-2.5 px-3 font-semibold text-right">Supply %</th>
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
                              ${p?.ticker || 'EMPIRE'} · {row.fromSupabaseTable ? 'Supabase DB' : 'Synced'}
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

      {/* Locked ADMIN_PHANTOM_WALLET */}
      <div className="rounded-2xl bg-[#0d0e12] border border-white/[0.08] p-4 sm:p-5 flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Lock className="w-4 h-4 text-[#facc15]" />
            <h2 className="text-sm font-bold text-white">
              Locked ADMIN_PHANTOM_WALLET ({ADMIN_EMAIL})
            </h2>
          </div>
          <span className="px-2.5 py-0.5 rounded bg-[#facc15]/15 border border-[#facc15]/35 font-mono text-[11px] font-bold text-[#facc15]">
            PROTOCOL LOCKED
          </span>
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5">
          <input
            type="text"
            readOnly
            value={adminWallet}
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
                      href={`https://solscan.io/tx/${entry.txSignature}`}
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

      {/* Phantom SPL-USDC Payout History */}
      <div className="rounded-2xl bg-[#0d0e12] border border-white/[0.08] overflow-hidden">
        <div className="p-4 border-b border-white/[0.08] flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-white">
              Phantom SPL-USDC Payout History
            </h2>
            <p className="text-[11px] text-slate-400">
              Withdrawals routed to {adminWallet}
            </p>
          </div>
          <span className="font-mono text-xs text-[#4ade80]">
            {phantomPayouts.length} tx{phantomPayouts.length === 1 ? '' : 's'}
          </span>
        </div>

        {phantomPayouts.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-400">
            No Phantom withdrawals executed yet.
          </div>
        ) : (
          <div className="divide-y divide-white/[0.06]">
            {phantomPayouts.map((tx) => (
              <div
                key={tx.id}
                className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs hover:bg-white/[0.03]"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded font-mono text-[10px] font-extrabold bg-[#4ade80]/20 border border-[#4ade80]/40 text-[#4ade80]">
                      PHANTOM WITHDRAW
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
                    href={`https://solscan.io/tx/${tx.txSignature}`}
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
