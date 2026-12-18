import React, { useMemo, useState } from 'react';
import { Crown, Flame, Medal, Trophy } from 'lucide-react';
import {
  BASE_FLOOR_PRICE_USDT,
  BONDING_CURVE_CAP_SHARES,
  TOTAL_PLOT_SUPPLY,
} from '../config/constants';
import { ActivityEvent, Plot, UserHolding, WalletState } from '../types/territory';
import {
  formatCompactUsdt,
  formatShares,
  formatUsdt,
  shortenAddress,
} from '../utils/bondingCurve';
import { EmpireAvatar } from './EmpireAvatar';

type LeaderboardRange = '1D' | '1W' | '1M' | 'All';

interface TrophyLeaderboardViewProps {
  plots: Plot[];
  activities: ActivityEvent[];
  wallet: WalletState;
  holdings: Record<string, UserHolding>;
  onSelectPlot: (plot: Plot, initialTab?: 'buy' | 'sell') => void;
}

const RANGE_MS: Record<LeaderboardRange, number | null> = {
  '1D': 24 * 60 * 60 * 1000,
  '1W': 7 * 24 * 60 * 60 * 1000,
  '1M': 30 * 24 * 60 * 60 * 1000,
  All: null,
};

function computeWindowGainPct(plot: Plot, windowStart: number | null): number {
  const hist = plot.priceHistory || [];
  if (hist.length === 0) return 0;
  const baselinePoint =
    windowStart !== null
      ? hist.find((pt) => pt.timestamp >= windowStart) ?? hist[0]
      : hist[0];
  const basePrice = baselinePoint?.price || plot.initialPriceUsdt || BASE_FLOOR_PRICE_USDT;
  if (basePrice <= 0) return 0;
  return ((plot.currentPrice - basePrice) / basePrice) * 100;
}

export const TrophyLeaderboardView: React.FC<TrophyLeaderboardViewProps> = ({
  plots,
  activities,
  wallet,
  holdings,
  onSelectPlot,
}) => {
  const [range, setRange] = useState<LeaderboardRange>('1D');

  const { totalArenaPoolUsdt, periodVolumeUsdt, periodTradesCount, rankedStandings } =
    useMemo(() => {
      const now = Date.now();
      const span = RANGE_MS[range];
      const windowStart = span !== null ? now - span : null;

      const unique = new Map<string, Plot>();
      for (const p of plots) {
        if (!p.claimed) continue;
        const key = p.empireId || p.id;
        if (!unique.has(key)) unique.set(key, p);
      }

      const tradesByEmpire = new Map<string, { count: number; volume: number }>();
      let totalVol = 0;
      let totalTrades = 0;

      for (const act of activities) {
        if (act.type !== 'BUY' && act.type !== 'SELL') continue;
        if (windowStart !== null && act.timestamp < windowStart) continue;
        totalVol += act.usdtAmount || 0;
        totalTrades += 1;
        const key = act.empireId || act.ticker || '';
        if (!key) continue;
        const prev = tradesByEmpire.get(key) ?? { count: 0, volume: 0 };
        tradesByEmpire.set(key, {
          count: prev.count + 1,
          volume: prev.volume + (act.usdtAmount || 0),
        });
      }

      let poolSum = 0;
      const rows = Array.from(unique.values()).map((plot) => {
        const key = plot.empireId || plot.id;
        poolSum += plot.liquidityPoolUsdt || 0;
        const totalSupply = plot.totalSupply || TOTAL_PLOT_SUPPLY;
        const marketCap = plot.currentPrice * totalSupply;
        const gainPct = computeWindowGainPct(plot, windowStart);
        const periodStats = tradesByEmpire.get(key) ??
          tradesByEmpire.get(plot.ticker) ?? { count: 0, volume: 0 };
        const curvePct = Math.min(
          100,
          Math.max(0, Math.round((plot.circulatingCurveShares / BONDING_CURVE_CAP_SHARES) * 100))
        );
        return {
          plot,
          key,
          marketCap,
          gainPct,
          periodTrades: periodStats.count,
          periodVolume: periodStats.volume,
          curvePct,
        };
      });

      rows.sort((a, b) => {
        if (b.marketCap !== a.marketCap) return b.marketCap - a.marketCap;
        if (b.periodVolume !== a.periodVolume) return b.periodVolume - a.periodVolume;
        return b.gainPct - a.gainPct;
      });

      return {
        totalArenaPoolUsdt: poolSum,
        periodVolumeUsdt: totalVol,
        periodTradesCount: totalTrades,
        rankedStandings: rows.map((item, idx) => ({ ...item, rank: idx + 1 })),
      };
    }, [plots, activities, range]);

  const userSummary = useMemo(() => {
    const plotByEmpire = new Map<string, Plot>();
    for (const p of plots) {
      if (p.claimed) plotByEmpire.set(p.empireId || p.id, p);
    }

    let heldValue = 0;
    let totalInvested = 0;
    let heldCount = 0;
    for (const [key, h] of Object.entries(holdings)) {
      if (h.shares <= 0.001) continue;
      const p = plotByEmpire.get(key) || plots.find((item) => item.id === h.plotId);
      if (!p) continue;
      heldCount += 1;
      heldValue += h.shares * p.currentPrice;
      totalInvested += h.totalInvestedUsdt || 0;
    }

    const traderVolumes = new Map<string, number>();
    for (const act of activities) {
      if ((act.type !== 'BUY' && act.type !== 'SELL') || !act.actorWallet) continue;
      traderVolumes.set(
        act.actorWallet,
        (traderVolumes.get(act.actorWallet) ?? 0) + (act.usdtAmount || 0)
      );
    }

    const sortedTraders = Array.from(traderVolumes.entries()).sort((a, b) => b[1] - a[1]);
    const idx = wallet.address
      ? sortedTraders.findIndex(([addr]) => addr === wallet.address)
      : -1;
    const myRank = idx >= 0 ? `#${idx + 1}` : heldCount > 0 ? '#1' : 'Unranked';
    const pnlUsdt = heldValue - totalInvested;
    const pnlPct = totalInvested > 0 ? (pnlUsdt / totalInvested) * 100 : 0;

    return {
      myRank,
      totalParticipants: Math.max(sortedTraders.length, heldCount > 0 ? 1 : 0),
      totalEquityUsdt: wallet.usdtBalance + heldValue,
      heldValue,
      heldCount,
      pnlUsdt,
      pnlPct,
    };
  }, [plots, holdings, activities, wallet.address, wallet.usdtBalance]);

  const topThree = rankedStandings.slice(0, 3);

  return (
    <section className="w-full flex flex-col gap-4">
      {/* 1. Top 1D | 1W | 1M | All Pills */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Trophy className="w-5 h-5 text-[#facc15] shrink-0" />
          <h1 className="font-display text-lg sm:text-xl font-extrabold text-white tracking-tight">
            Arena Cup
          </h1>
        </div>

        <div
          role="tablist"
          aria-label="Leaderboard timeframe"
          className="flex items-center gap-1 p-1 rounded-full bg-[#0d0e12] border border-white/[0.08]"
        >
          {(['1D', '1W', '1M', 'All'] as const).map((pill) => {
            const active = range === pill;
            return (
              <button
                key={pill}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setRange(pill)}
                className={`min-h-[32px] px-3 rounded-full font-mono text-xs font-extrabold transition-all whitespace-nowrap ${
                  active
                    ? 'bg-white text-black shadow-sm'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {pill}
              </button>
            );
          })}
        </div>
      </div>

      {/* 2. Bold Green Total Arena Pool Counter */}
      <div className="rounded-3xl bg-[#090a0e] border border-white/[0.08] px-4 py-4 flex flex-col items-center text-center gap-1">
        <span className="font-mono text-[11px] font-bold text-slate-400 uppercase tracking-wider">
          Total Arena Pool
        </span>
        <div className="font-display text-3xl sm:text-4xl font-black text-[#4ade80] tabular-nums tracking-tight">
          {formatUsdt(totalArenaPoolUsdt)} USDC
        </div>
        <div className="font-mono text-[11px] text-slate-400 tabular-nums">
          {range} Volume {formatUsdt(periodVolumeUsdt)} · {periodTradesCount} trades ·{' '}
          {rankedStandings.length} Empires
        </div>
      </div>

      {/* 3. Horizontal #1 #2 #3 Warrior Cartoon Highlight Cards */}
      {topThree.length > 0 && (
        <div className="grid grid-cols-3 gap-2 sm:gap-3">
          {topThree.map((item) => {
            const isFirst = item.rank === 1;
            const isSecond = item.rank === 2;
            const rankRing = isFirst
              ? 'border-[#facc15]/55 bg-gradient-to-b from-[#17140a] to-[#090a0e]'
              : isSecond
                ? 'border-slate-300/30 bg-gradient-to-b from-[#13151c] to-[#090a0e]'
                : 'border-orange-400/35 bg-gradient-to-b from-[#17110d] to-[#090a0e]';
            const rankTextColor = isFirst
              ? 'text-[#facc15]'
              : isSecond
                ? 'text-slate-200'
                : 'text-[#fb923c]';
            const isUp = item.gainPct >= 0;

            return (
              <button
                key={item.key}
                type="button"
                onClick={() => onSelectPlot(item.plot, 'buy')}
                className={`rounded-2xl border p-2.5 sm:p-3 flex flex-col items-center text-center gap-2 transition-all active:scale-[0.98] hover:brightness-110 ${rankRing}`}
              >
                <div className="flex items-center justify-between w-full">
                  <span
                    className={`inline-flex items-center gap-0.5 font-mono text-[11px] font-black ${rankTextColor}`}
                  >
                    {isFirst ? (
                      <Crown className="w-3 h-3 fill-[#facc15]" />
                    ) : (
                      <Medal className="w-3 h-3" />
                    )}
                    <span>#{item.rank}</span>
                  </span>
                  <span
                    className={`px-1.5 py-0.5 rounded font-mono text-[10px] font-extrabold tabular-nums ${
                      isUp
                        ? 'bg-[#4ade80]/15 text-[#4ade80]'
                        : 'bg-[#f87171]/15 text-[#f87171]'
                    }`}
                  >
                    {isUp ? '+' : ''}
                    {item.gainPct.toFixed(1)}%
                  </span>
                </div>

                <EmpireAvatar
                  name={item.plot.empireName}
                  ticker={item.plot.ticker}
                  color={isFirst ? '#facc15' : item.plot.color}
                  logoUrl={item.plot.logoUrl}
                  iconId={item.plot.iconId}
                  size="row54"
                  shape="square"
                />

                <div className="w-full min-w-0">
                  <div className="font-display text-xs sm:text-sm font-extrabold text-white truncate">
                    {item.plot.empireName}
                  </div>
                  <div className="font-mono text-[10px] text-slate-400 truncate">
                    {formatCompactUsdt(item.marketCap)} MC
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* 4. User Rank Card */}
      <div className="rounded-2xl bg-[#0d0e12] border border-[#4ade80]/30 px-3.5 py-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <EmpireAvatar
            name={wallet.displayName || 'Warrior'}
            ticker={wallet.address?.slice(0, 4) || 'YOU'}
            color="#4ade80"
            size="row54"
            shape="square"
          />
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="font-display text-sm font-extrabold text-white truncate">
                {wallet.displayName || 'Your Rank'}
              </span>
              <span className="px-2 py-0.5 rounded-md bg-[#4ade80]/15 text-[#4ade80] font-mono text-[10px] font-extrabold shrink-0">
                {userSummary.myRank}
              </span>
            </div>
            <div className="font-mono text-[11px] text-slate-400 truncate mt-0.5 tabular-nums">
              {shortenAddress(wallet.address)} · {userSummary.heldCount} held ·{' '}
              {formatUsdt(userSummary.totalEquityUsdt)} equity
            </div>
          </div>
        </div>

        <div className="text-right shrink-0">
          <div className="font-display text-sm font-extrabold text-white tabular-nums">
            {userSummary.pnlUsdt >= 0 ? '+' : ''}
            {formatUsdt(userSummary.pnlUsdt)}
          </div>
          <span
            className={`inline-block mt-0.5 px-1.5 py-0.5 rounded font-mono text-[10px] font-extrabold tabular-nums ${
              userSummary.pnlPct >= 0
                ? 'bg-[#4ade80]/15 text-[#4ade80]'
                : 'bg-[#f87171]/15 text-[#f87171]'
            }`}
          >
            {userSummary.pnlPct >= 0 ? '+' : ''}
            {userSummary.pnlPct.toFixed(1)}%
          </span>
        </div>
      </div>

      {/* 5. Standings Leaderboard */}
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between px-1">
          <span className="font-display text-sm font-bold text-white">Standings</span>
          <span className="font-mono text-[11px] text-slate-500">
            Ranked by Market Cap ({range})
          </span>
        </div>

        <div className="flex flex-col gap-1.5">
          {rankedStandings.map((item) => {
            const isUp = item.gainPct >= 0;
            const userHeld = holdings[item.key]?.shares ?? 0;
            return (
              <div
                key={item.key}
                role="button"
                tabIndex={0}
                onClick={() => onSelectPlot(item.plot, 'buy')}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectPlot(item.plot, 'buy');
                  }
                }}
                className="min-h-[68px] px-3 py-2 rounded-2xl bg-[#090a0e] hover:bg-[#111319] border border-white/[0.06] flex items-center gap-3 cursor-pointer transition-colors active:scale-[0.99]"
              >
                <span
                  className={`w-6 text-center font-mono text-xs font-black tabular-nums shrink-0 ${
                    item.rank === 1
                      ? 'text-[#facc15]'
                      : item.rank === 2
                        ? 'text-slate-200'
                        : item.rank === 3
                          ? 'text-[#fb923c]'
                          : 'text-slate-500'
                  }`}
                >
                  {item.rank}
                </span>

                <EmpireAvatar
                  name={item.plot.empireName}
                  ticker={item.plot.ticker}
                  color={item.plot.color}
                  logoUrl={item.plot.logoUrl}
                  iconId={item.plot.iconId}
                  size="row54"
                  shape="square"
                />

                <div className="flex-1 min-w-0 flex flex-col justify-center gap-0.5">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="font-display text-sm sm:text-[15px] font-bold text-white truncate">
                      {item.plot.empireName}
                    </span>
                    {item.rank <= 3 && (
                      <Flame className="w-3.5 h-3.5 text-[#fb923c] fill-[#fb923c] shrink-0" />
                    )}
                  </div>
                  <div className="font-mono text-[11px] text-slate-400 truncate tabular-nums">
                    ${item.plot.ticker} · {item.periodTrades} trades · {item.curvePct}% curve
                    {userHeld > 0.001 && (
                      <span className="text-[#4ade80] font-bold">
                        {' '}
                        · {formatShares(userHeld)}
                      </span>
                    )}
                  </div>
                </div>

                <div className="shrink-0 flex flex-col items-end justify-center gap-1 text-right">
                  <span className="font-display text-sm sm:text-[15px] font-extrabold text-white tabular-nums leading-none">
                    {formatCompactUsdt(item.marketCap)}
                  </span>
                  <span
                    className={`inline-flex items-center px-2 py-0.5 rounded-md font-mono text-[11px] font-extrabold tabular-nums leading-none ${
                      isUp
                        ? 'bg-[#4ade80]/15 text-[#4ade80]'
                        : 'bg-[#f87171]/15 text-[#f87171]'
                    }`}
                  >
                    {isUp ? '+' : ''}
                    {item.gainPct.toFixed(1)}%
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
};
