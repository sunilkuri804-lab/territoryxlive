import React from 'react';
import { ArrowRight, Flame, Trophy, Wallet } from 'lucide-react';
import { BASE_FLOOR_PRICE_USDT } from '../config/constants';
import { Plot, UserHolding, WalletState } from '../types/territory';
import {
  formatCompactUsdt,
  formatSharePrice,
  formatShares,
  formatUsdt,
  shortenAddress,
} from '../utils/bondingCurve';
import { EmpireAvatar } from './EmpireAvatar';

interface LeaderboardViewProps {
  plots: Plot[];
  holdings: Record<string, UserHolding>;
  wallet: WalletState;
  onInspectPlot: (plot: Plot) => void;
  onOpenWalletModal: () => void;
}

export const LeaderboardView: React.FC<LeaderboardViewProps> = ({
  plots,
  holdings,
  wallet,
  onInspectPlot,
  onOpenWalletModal,
}) => {
  // Deduplicate Empires by empireId and rank by 24h Volume
  const rankedEmpires = React.useMemo(() => {
    const empireTileCount = new Map<string, number>();
    const unique = new Map<string, Plot>();

    for (const p of plots) {
      if (!p.claimed || p.poolConfigured === false) continue;
      const key = p.empireId || p.id;
      empireTileCount.set(key, (empireTileCount.get(key) ?? 0) + 1);
      if (!unique.has(key)) {
        unique.set(key, p);
      }
    }

    return Array.from(unique.values())
      .map((plot) => {
        const key = plot.empireId || plot.id;
        const basePrice = plot.initialPriceUsdt ?? BASE_FLOOR_PRICE_USDT;
        return {
          plot,
          tiles: empireTileCount.get(key) ?? 1,
          marketCap: plot.currentPrice * plot.totalSupply,
          gainPct:
            basePrice > 0 ? ((plot.currentPrice - basePrice) / basePrice) * 100 : 0,
        };
      })
      .sort((a, b) => b.plot.volume24hUsdt - a.plot.volume24hUsdt);
  }, [plots]);

  const plotByEmpireId = React.useMemo(() => {
    const map = new Map<string, Plot>();
    for (const p of plots) {
      if (p.claimed && p.poolConfigured !== false) map.set(p.empireId || p.id, p);
    }
    return map;
  }, [plots]);

  const activeHoldings = Object.entries(holdings)
    .filter(([, h]) => h.shares > 0.001)
    .map(([empireKey, holding]) => {
      const plot = plotByEmpireId.get(empireKey) || plots.find((p) => p.id === holding.plotId);
      return plot ? { holding, plot } : null;
    })
    .filter((x): x is { holding: UserHolding; plot: Plot } => x !== null);

  const totalPortfolioUsdt = activeHoldings.reduce(
    (sum, item) => sum + item.holding.shares * item.plot.currentPrice,
    0
  );

  return (
    <div className="flex flex-col gap-5">
      {/* Header Banner */}
      <div className="glass-panel rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-amber-400/25 to-emerald-400/25 border border-amber-400/40 flex items-center justify-center">
              <Trophy className="w-5 h-5 text-amber-300" />
            </div>
            <div>
              <h1 className="font-display text-xl font-bold text-white">
                Empire Leaderboard & Portfolio
              </h1>
              <p className="text-xs text-slate-400">
                Top empires ranked by 24h USDT volume — higher volume wins Territory Raids
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-5 font-mono tabular-nums">
          <div>
            <div className="text-[11px] text-slate-400">Your Holdings</div>
            <div className="text-lg font-bold text-emerald-300">
              {formatUsdt(totalPortfolioUsdt)} USDT
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-400">Wallet Cash</div>
            <div className="text-lg font-bold text-white">
              {formatUsdt(wallet.usdtBalance)} USDT
            </div>
          </div>
        </div>
      </div>

      {/* User Active Positions */}
      <div className="glass-panel rounded-2xl overflow-hidden">
        <div className="p-4 border-b border-white/10 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Wallet className="w-4 h-4 text-[#00F0FF]" />
            <h2 className="text-sm font-bold text-white">Your Active Share Positions</h2>
          </div>
          {!wallet.connected && (
            <button
              type="button"
              onClick={onOpenWalletModal}
              className="px-3 py-1.5 rounded-full bg-gradient-to-r from-[#8B5CF6] to-[#00F0FF] text-slate-950 font-bold text-xs"
            >
              Connect Wallet
            </button>
          )}
        </div>

        {activeHoldings.length === 0 ? (
          <div className="p-5 text-center text-xs text-slate-400">
            You have no active share positions yet. Tap any Empire below or on the War Map to buy shares.
          </div>
        ) : (
          <div className="divide-y divide-white/10">
            {activeHoldings.map(({ holding, plot }) => {
              const currentValue = holding.shares * plot.currentPrice;
              const pnl = currentValue - holding.totalInvestedUsdt;
              const pnlPct =
                holding.totalInvestedUsdt > 0 ? (pnl / holding.totalInvestedUsdt) * 100 : 0;
              return (
                <div
                  key={plot.id}
                  className="p-3.5 sm:px-5 flex flex-wrap items-center justify-between gap-3 hover:bg-white/[0.03]"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <EmpireAvatar
                      name={plot.empireName}
                      ticker={plot.ticker}
                      color={plot.color}
                      logoUrl={plot.logoUrl}
                      iconId={plot.iconId}
                      size="sm"
                      shape="circle"
                    />
                    <div className="min-w-0">
                      <div className="font-semibold text-sm text-white truncate">
                        {plot.empireName}{' '}
                        <span className="font-mono text-xs text-slate-400">${plot.ticker}</span>
                      </div>
                      <div className="font-mono text-[11px] text-slate-400">
                        {formatShares(holding.shares)} shares · {formatSharePrice(plot.currentPrice)}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-4">
                    <div className="text-right font-mono tabular-nums">
                      <div className="text-sm font-bold text-white">
                        {formatUsdt(currentValue)} USDT
                      </div>
                      <div
                        className={`text-[11px] font-semibold ${
                          pnl >= 0 ? 'text-emerald-300' : 'text-rose-400'
                        }`}
                      >
                        {pnl >= 0 ? '+' : ''}
                        {formatUsdt(pnl)} ({pnlPct >= 0 ? '+' : ''}
                        {pnlPct.toFixed(1)}%)
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onInspectPlot(plot)}
                      className="min-h-[36px] px-3 rounded-full bg-white/10 hover:bg-white/20 text-xs font-semibold text-white flex items-center gap-1"
                    >
                      <span>Trade</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Top Empires Leaderboard */}
      <div className="glass-panel rounded-2xl overflow-hidden">
        <div className="p-4 border-b border-white/10 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Flame className="w-4 h-4 text-amber-400" />
            <h2 className="text-sm font-bold text-white">Top Empires Ranking</h2>
          </div>
          <span className="font-mono text-xs text-slate-400">
            {rankedEmpires.length} Active Factions
          </span>
        </div>

        <div className="divide-y divide-white/10">
          {rankedEmpires.map(({ plot, tiles, marketCap, gainPct }, idx) => (
            <button
              key={plot.id}
              type="button"
              onClick={() => onInspectPlot(plot)}
              className="w-full p-3.5 sm:px-5 flex items-center justify-between gap-3 hover:bg-white/[0.04] text-left transition-colors"
            >
              <div className="flex items-center gap-3 min-w-0">
                <span
                  className={`font-mono text-xs font-bold w-6 text-center shrink-0 ${
                    idx < 3 ? 'text-amber-300' : 'text-slate-500'
                  }`}
                >
                  #{idx + 1}
                </span>

                <EmpireAvatar
                  name={plot.empireName}
                  ticker={plot.ticker}
                  color={plot.color}
                  logoUrl={plot.logoUrl}
                  iconId={plot.iconId}
                  size="sm"
                  shape="circle"
                />

                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-sm text-white truncate">
                      {plot.empireName}
                    </span>
                    <span className="font-mono text-[11px] text-slate-400">
                      ${plot.ticker}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-400 font-mono truncate">
                    {tiles} {tiles === 1 ? 'tile' : 'tiles'} · Vol {formatCompactUsdt(plot.volume24hUsdt)} · Owner {shortenAddress(plot.ownerWallet)}
                  </div>
                </div>
              </div>

              <div className="text-right font-mono tabular-nums shrink-0">
                <div className="flex items-center justify-end gap-2">
                  <span className="text-sm font-bold text-[#00F0FF]">
                    {formatSharePrice(plot.currentPrice)}
                  </span>
                  <span className="px-1.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 text-[10px] font-bold">
                    +{gainPct.toFixed(0)}%
                  </span>
                </div>
                <div className="text-[11px] text-slate-400">
                  MC {formatCompactUsdt(marketCap)}
                </div>
              </div>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
