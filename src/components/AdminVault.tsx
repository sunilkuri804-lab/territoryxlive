import React, { useState } from 'react';
import {
  ShieldCheck,
  Lock,
  RotateCcw,
  Copy,
  Check,
  ArrowUpRight,
  Send,
  ExternalLink,
} from 'lucide-react';
import {
  ADMIN_PHANTOM_WALLET,
  BASE_FLOOR_PRICE_USDT,
  TOTAL_PLOT_SUPPLY,
} from '../config/constants';
import { AdminLedgerEntry, PhantomPayoutEntry, Plot } from '../types/territory';
import {
  calculateSellQuote,
  formatSharePrice,
  formatShares,
  formatUsdt,
  getEffectiveSlope,
  shortenAddress,
} from '../utils/bondingCurve';
import { EmpireAvatar } from './EmpireAvatar';

interface AdminVaultProps {
  plots: Plot[];
  adminWallet: string;
  totalMintFeesUsdt: number;
  totalTxTaxesUsdt: number;
  withdrawnUsdt: number;
  ledger: AdminLedgerEntry[];
  phantomPayouts: PhantomPayoutEntry[];
  onWithdrawAllToPhantom: () => void;
  onSellAdminSharesToPhantom: (plotId: string) => void;
  onResetArena: () => void;
}

export const AdminVault: React.FC<AdminVaultProps> = ({
  plots,
  adminWallet,
  totalMintFeesUsdt,
  totalTxTaxesUsdt,
  withdrawnUsdt,
  ledger,
  phantomPayouts,
  onWithdrawAllToPhantom,
  onSellAdminSharesToPhantom,
  onResetArena,
}) => {
  const [copied, setCopied] = useState(false);

  const uniqueEmpireHoldings = React.useMemo(() => {
    const map = new Map<string, Plot>();
    for (const plot of plots) {
      if (plot.claimed && plot.adminFreeShares > 0) {
        const key = plot.empireId || plot.id;
        if (!map.has(key)) {
          map.set(key, plot);
        }
      }
    }
    return Array.from(map.values());
  }, [plots]);

  const totalAdminShareValueUsdt = uniqueEmpireHoldings.reduce(
    (sum, p) => sum + p.adminFreeShares * p.currentPrice,
    0
  );
  const totalRevenueUsdt = totalMintFeesUsdt + totalTxTaxesUsdt;
  const availableToWithdrawUsdt = Math.max(
    0,
    Number((totalRevenueUsdt - withdrawnUsdt).toFixed(2))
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
      <div className="rounded-2xl bg-[#1c1e26] border border-[#2a2c38] p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#facc15]/15 border border-[#facc15]/45 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5 text-[#facc15]" />
          </div>
          <div>
            <h1 className="font-display text-xl font-bold text-white">
              Admin Vault &amp; Phantom Payouts
            </h1>
            <p className="text-xs text-slate-400">
              5 USDT Mint Fees, 2% Plot Supply (20,000 shares), and 0.5% Admin Trade Fees locked to Admin Phantom.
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
                : 'bg-[#252732] text-slate-500 border border-[#323646] cursor-not-allowed'
            }`}
          >
            <Send className="w-4 h-4 shrink-0" />
            <span>
              Withdraw All USDT to Phantom ({shortenAddress(adminWallet)}) ·{' '}
              {formatUsdt(availableToWithdrawUsdt)}
            </span>
          </button>

          <button
            type="button"
            onClick={onResetArena}
            className="min-h-[42px] px-3.5 rounded-xl bg-[#252732] hover:bg-[#2f3241] border border-[#323646] text-xs font-semibold text-slate-300 flex items-center gap-1.5 transition-all"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset Arena</span>
          </button>
        </div>
      </div>

      {/* Revenue Metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl bg-[#1c1e26] border border-[#2a2c38] p-4">
          <div className="text-xs text-slate-400">5 USDT Mint Fees</div>
          <div className="mt-1 font-mono text-xl sm:text-2xl font-bold text-[#4ade80] tabular-nums">
            {formatUsdt(totalMintFeesUsdt)}
          </div>
          <div className="mt-1 font-mono text-[11px] text-slate-400">
            {Math.round(totalMintFeesUsdt / 5)} community mints
          </div>
        </div>

        <div className="rounded-2xl bg-[#1c1e26] border border-[#2a2c38] p-4">
          <div className="text-xs text-slate-400">0.5% Admin Fees</div>
          <div className="mt-1 font-mono text-xl sm:text-2xl font-bold text-[#facc15] tabular-nums">
            {formatUsdt(totalTxTaxesUsdt)}
          </div>
          <div className="mt-1 font-mono text-[11px] text-slate-400">
            {ledger.filter((l) => l.source === 'TX_TAX').length} split swaps
          </div>
        </div>

        <div className="rounded-2xl bg-[#1c1e26] border border-[#2a2c38] p-4">
          <div className="text-xs text-slate-400">Unclaimed Vault USDT</div>
          <div className="mt-1 font-mono text-xl sm:text-2xl font-bold text-white tabular-nums">
            {formatUsdt(availableToWithdrawUsdt)}
          </div>
          <div className="mt-1 font-mono text-[11px] text-[#4ade80]">
            Withdrawn: {formatUsdt(withdrawnUsdt)}
          </div>
        </div>

        <div className="rounded-2xl bg-[#1c1e26] border border-[#2a2c38] p-4">
          <div className="text-xs text-slate-400">2% Share Holdings</div>
          <div className="mt-1 font-mono text-xl sm:text-2xl font-bold text-sky-300 tabular-nums">
            {formatUsdt(totalAdminShareValueUsdt)}
          </div>
          <div className="mt-1 font-mono text-[11px] text-slate-400">
            {uniqueEmpireHoldings.length} plots · {formatShares(uniqueEmpireHoldings.reduce((s, p) => s + p.adminFreeShares, 0))} sh
          </div>
        </div>
      </div>

      {/* Locked ADMIN_PHANTOM_WALLET Display */}
      <div className="rounded-2xl bg-[#1c1e26] border border-[#facc15]/35 p-4 sm:p-5 flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Lock className="w-4 h-4 text-[#facc15]" />
            <h2 className="text-sm font-bold text-white">
              Locked ADMIN_PHANTOM_WALLET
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
            className="flex-1 h-11 rounded-xl bg-[#15161b] border border-[#2a2c38] px-3.5 font-mono text-xs sm:text-sm text-[#4ade80] focus:outline-none"
          />
          <button
            type="button"
            onClick={handleCopyAdminWallet}
            className="min-h-[44px] px-5 rounded-xl bg-[#252732] hover:bg-[#2f3241] border border-[#323646] text-white font-semibold text-xs sm:text-sm flex items-center justify-center gap-2 whitespace-nowrap shrink-0 transition-all"
          >
            {copied ? <Check className="w-4 h-4 text-[#4ade80]" /> : <Copy className="w-4 h-4" />}
            <span>{copied ? 'Copied' : 'Copy Address'}</span>
          </button>
        </div>
      </div>

      {/* Holdings & Ledger */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* 2% Free Share Allocations + Direct SELL SHARES -> PHANTOM USDT */}
        <div className="rounded-2xl bg-[#1c1e26] border border-[#2a2c38] overflow-hidden">
          <div className="p-4 border-b border-[#2a2c38] flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-white">2% Free Share Allocations</h2>
              <p className="text-[11px] text-slate-400">
                Liquidate 2% Admin shares straight into Phantom SPL-USDT
              </p>
            </div>
            <span className="font-mono text-xs text-slate-400">
              {uniqueEmpireHoldings.length} Empires
            </span>
          </div>
          <div className="max-h-[380px] overflow-y-auto">
            {uniqueEmpireHoldings.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                All 2% Admin share allocations have been liquidated to Phantom.
              </div>
            ) : (
              <table className="w-full text-left text-xs">
                <thead className="bg-[#15161b] text-slate-400 sticky top-0 z-10">
                  <tr>
                    <th className="py-2.5 px-4 font-medium">Empire</th>
                    <th className="py-2.5 px-2 font-medium text-right">Shares</th>
                    <th className="py-2.5 px-2 font-medium text-right">Pool Out</th>
                    <th className="py-2.5 px-4 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#2a2c38]">
                  {uniqueEmpireHoldings.map((plot) => {
                    const plotSupply = plot.totalSupply || TOTAL_PLOT_SUPPLY;
                    const poolTotalShares = Math.round(((plot.poolSharePct ?? 98) / 100) * plotSupply);
                    const baseFloor =
                      plot.initialPriceUsdt && plot.initialPriceUsdt > 0
                        ? plot.initialPriceUsdt
                        : BASE_FLOOR_PRICE_USDT;
                    const slope = getEffectiveSlope(baseFloor, poolTotalShares);
                    const sellQuote = calculateSellQuote(
                      plot.adminFreeShares,
                      plot.circulatingCurveShares,
                      plot.liquidityPoolUsdt,
                      false,
                      baseFloor,
                      slope
                    );
                    const poolCashOut = plot.liquidityPoolUsdt > 0 ? sellQuote.grossPayoutUsdt : 0;

                    return (
                      <tr key={plot.id} className="hover:bg-[#22242e]">
                        <td className="py-2.5 px-4">
                          <div className="flex items-center gap-2">
                            <EmpireAvatar
                              name={plot.empireName}
                              ticker={plot.ticker}
                              color={plot.color}
                              logoUrl={plot.logoUrl}
                              iconId={plot.iconId}
                              size="sm"
                              shape="square"
                            />
                            <div className="min-w-0">
                              <div className="font-semibold text-slate-100 truncate">
                                {plot.empireName}
                              </div>
                              <div className="font-mono text-[10px] text-slate-400">
                                {plot.coord} · {formatSharePrice(plot.currentPrice)}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums text-slate-300">
                          {formatShares(plot.adminFreeShares)}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums font-bold text-[#4ade80]">
                          {formatUsdt(poolCashOut)}
                        </td>
                        <td className="py-2.5 px-4 text-right">
                          <button
                            type="button"
                            disabled={poolCashOut <= 0}
                            onClick={() => onSellAdminSharesToPhantom(plot.id)}
                            className={`min-h-[32px] px-2.5 rounded-lg font-mono text-[10px] font-extrabold inline-flex items-center gap-1 whitespace-nowrap transition-all ${
                              poolCashOut > 0
                                ? 'bg-[#facc15] hover:brightness-110 text-[#15161b] active:scale-95'
                                : 'bg-[#252732] text-slate-500 cursor-not-allowed'
                            }`}
                          >
                            <span>SELL SHARES -&gt; PHANTOM USDT</span>
                            <ArrowUpRight className="w-3 h-3" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>

        {/* Commission Routing Ledger */}
        <div className="rounded-2xl bg-[#1c1e26] border border-[#2a2c38] overflow-hidden">
          <div className="p-4 border-b border-[#2a2c38] flex items-center justify-between">
            <h2 className="text-sm font-bold text-white">Commission Routing Ledger</h2>
            <span className="font-mono text-xs text-slate-400">{ledger.length} entries</span>
          </div>
          <div className="max-h-[380px] overflow-y-auto divide-y divide-[#2a2c38]">
            {ledger.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                No commissions logged yet.
              </div>
            ) : (
              ledger.slice(0, 30).map((entry) => (
                <div
                  key={entry.id}
                  className="px-4 py-3 flex items-center justify-between gap-3 text-xs hover:bg-[#22242e]"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span
                        className={`font-mono font-bold ${
                          entry.source === 'MINT_FEE' ? 'text-[#4ade80]' : 'text-[#facc15]'
                        }`}
                      >
                        {entry.source === 'MINT_FEE' ? '5 USDT MINT' : '0.5% FEE'}
                      </span>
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
      </div>

      {/* Phantom SPL-USDT Payout History (Solscan Links) */}
      <div className="rounded-2xl bg-[#1c1e26] border border-[#2a2c38] overflow-hidden">
        <div className="p-4 border-b border-[#2a2c38] flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-white">
              Phantom SPL-USDT Payout History
            </h2>
            <p className="text-[11px] text-slate-400">
              Verified transfers directly to {adminWallet}
            </p>
          </div>
          <span className="font-mono text-xs text-[#4ade80]">
            {phantomPayouts.length} tx{phantomPayouts.length === 1 ? '' : 's'}
          </span>
        </div>

        {phantomPayouts.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-400">
            No Phantom withdrawals executed yet. Use <strong className="text-[#4ade80]">Withdraw All USDT to Phantom</strong> or liquidate any 2% share row above to generate a Solscan transaction link.
          </div>
        ) : (
          <div className="divide-y divide-[#2a2c38]">
            {phantomPayouts.map((tx) => (
              <div
                key={tx.id}
                className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs hover:bg-[#22242e]"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span
                      className={`px-2 py-0.5 rounded font-mono text-[10px] font-extrabold ${
                        tx.kind === 'WITHDRAW_USDT'
                          ? 'bg-[#4ade80]/20 border border-[#4ade80]/40 text-[#4ade80]'
                          : 'bg-[#facc15]/20 border border-[#facc15]/40 text-[#facc15]'
                      }`}
                    >
                      {tx.kind === 'WITHDRAW_USDT' ? 'PHANTOM WITHDRAW' : '2% SHARES SOLD'}
                    </span>
                    <span className="font-semibold text-white truncate">
                      {tx.empireName ? `${tx.empireName} ($${tx.ticker})` : 'Protocol Fee Sweep'}
                    </span>
                  </div>
                  <div className="mt-1 font-mono text-[11px] text-slate-400">
                    To {shortenAddress(tx.toAddress)} ·{' '}
                    {new Date(tx.timestamp).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                      second: '2-digit',
                    })}
                    {tx.sharesSold ? ` · ${formatShares(tx.sharesSold)} shares` : ''}
                  </div>
                </div>

                <div className="flex items-center gap-3 shrink-0">
                  <span className="font-mono font-extrabold text-sm text-[#4ade80] tabular-nums">
                    +{formatUsdt(tx.usdtAmount)} USDT
                  </span>
                  <a
                    href={`https://solscan.io/tx/${tx.txSignature}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[32px] px-3 rounded-lg bg-[#252732] hover:bg-[#2f3241] border border-[#323646] font-mono text-[11px] font-bold text-sky-300 inline-flex items-center gap-1.5 transition-colors"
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
