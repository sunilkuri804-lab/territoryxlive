import React, { useMemo, useState } from 'react';
import { Crown, Search } from 'lucide-react';
import {
  BONDING_CURVE_CAP_SHARES,
  GRADUATION_MC_USDT,
  TOTAL_PLOT_SUPPLY,
} from '../config/constants';
import { ActivityEvent, Plot, UserHolding, WalletState } from '../types/territory';
import {
  formatCompactUsdt,
  formatShares,
  shortenAddress,
} from '../utils/bondingCurve';
import { EmpireAvatar } from './EmpireAvatar';

type ArenaFilter = 'bump' | 'top' | 'new' | 'portfolio';

interface WarMapProps {
  plots: Plot[];
  activities: ActivityEvent[];
  selectedPlotId: string | null;
  onSelectPlot: (plot: Plot, initialTab?: 'buy' | 'sell') => void;
  onOpenMintPicker: () => void;
  recentTradeFlash: { empireKey: string; side: 'buy' | 'sell'; nonce: number } | null;
  wallet: WalletState;
  holdings: Record<string, UserHolding>;
}

function getGainPct(plot: Plot): number {
  const hist = plot.priceHistory;
  if (!hist || hist.length < 2) return 0;
  const first = hist[0].price;
  const latest = hist[hist.length - 1].price;
  if (first <= 0) return 0;
  return ((latest - first) / first) * 100;
}

export const WarMap: React.FC<WarMapProps> = ({
  plots,
  activities,
  selectedPlotId,
  onSelectPlot,
  onOpenMintPicker,
  recentTradeFlash,
  wallet,
  holdings,
}) => {
  const [filter, setFilter] = useState<ArenaFilter>('bump');
  const [searchQuery, setSearchQuery] = useState('');

  // Count real trades per Empire from live activity ledger
  const tradesCountByEmpire = useMemo(() => {
    const counts = new Map<string, number>();
    for (const act of activities) {
      if (act.type !== 'BUY' && act.type !== 'SELL') continue;
      const key = act.empireId || act.ticker || '';
      if (!key) continue;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return counts;
  }, [activities]);

  const empireCards = useMemo(() => {
    const unique = new Map<string, Plot>();
    for (const p of plots) {
      if (!p.claimed) continue;
      const key = p.empireId || p.id;
      if (!unique.has(key)) unique.set(key, p);
    }

    return Array.from(unique.values())
      .map((plot) => {
        const key = plot.empireId || plot.id;
        const changePct = getGainPct(plot);
        const totalSupply = plot.totalSupply || TOTAL_PLOT_SUPPLY;
        const marketCap = plot.currentPrice * totalSupply;
        const bondingPct = Math.min(
          100,
          Math.max(
            0,
            Math.round((plot.circulatingCurveShares / BONDING_CURVE_CAP_SHARES) * 100)
          )
        );
        const tradesCount =
          tradesCountByEmpire.get(key) ?? tradesCountByEmpire.get(plot.ticker) ?? 0;
        return {
          plot,
          key,
          changePct,
          marketCap,
          bondingPct,
          tradesCount,
        };
      })
      .sort((a, b) => b.marketCap - a.marketCap)
      .map((item, idx) => ({ ...item, rank: idx + 1 }));
  }, [plots, tradesCountByEmpire]);

  // Top #1 Empire by Market Cap = 👑 KING OF THE EMPIRE Spotlight
  const kingEmpire = empireCards[0] ?? null;

  // Pump.fun Sort & Search
  const filteredCards = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    let list = empireCards;

    if (q) {
      list = list.filter(
        (c) =>
          c.plot.empireName.toLowerCase().includes(q) ||
          c.plot.ticker.toLowerCase().includes(q) ||
          (c.plot.creatorWallet || '').toLowerCase().includes(q)
      );
    }

    if (filter === 'top') {
      return list;
    }
    if (filter === 'new') {
      return [...list].sort(
        (a, b) => (b.plot.createdAt ?? 0) - (a.plot.createdAt ?? 0)
      );
    }
    if (filter === 'portfolio') {
      return list.filter((c) => {
        const isCreator =
          wallet.address &&
          (c.plot.creatorWallet === wallet.address || c.plot.ownerWallet === wallet.address);
        const hasShares = (holdings[c.key]?.shares ?? 0) > 0.001;
        return Boolean(isCreator || hasShares);
      });
    }

    // Default Pump.fun 'bump' order: latest real trade bumps Empire card to the top
    return [...list].sort((a, b) => {
      const aTime = a.plot.lastTradedAt ?? a.plot.createdAt ?? 0;
      const bTime = b.plot.lastTradedAt ?? b.plot.createdAt ?? 0;
      if (aTime !== bTime) return bTime - aTime;
      return a.rank - b.rank;
    });
  }, [empireCards, filter, searchQuery, wallet.address, holdings]);

  return (
    <section className="w-full flex flex-col gap-6">
      {/* CENTERED PROMINENT [+ Create Empire] CTA */}
      <div className="flex flex-col items-center justify-center pt-1 gap-2">
        <button
          type="button"
          onClick={onOpenMintPicker}
          className="px-6 py-2.5 rounded-xl bg-[#4ade80] hover:brightness-110 text-[#15161b] font-display text-lg sm:text-xl font-black tracking-tight shadow-[0_0_28px_rgba(74,222,128,0.35)] transition-all active:scale-95 cursor-pointer"
        >
          [+ Create Empire]
        </button>
        <span className="font-mono text-[11px] text-slate-400">
          $0 Creation Fee · 1B Fixed Supply · 0.3% Creator Reward on every trade
        </span>
      </div>

      {/* TOP SPOTLIGHT: 👑 KING OF THE EMPIRE */}
      <div className="w-full max-w-xl mx-auto flex flex-col items-center gap-2.5">
        <div className="flex items-center gap-2 font-display text-base sm:text-lg font-black text-[#facc15] tracking-tight">
          <Crown className="w-5 h-5 fill-[#facc15] text-[#facc15]" />
          <span>KING OF THE EMPIRE</span>
        </div>

        {kingEmpire ? (
          <div
            role="button"
            tabIndex={0}
            onClick={() => onSelectPlot(kingEmpire.plot, 'buy')}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onSelectPlot(kingEmpire.plot, 'buy');
              }
            }}
            className="w-full rounded-2xl bg-[#1c1e26] border-2 border-[#facc15]/80 hover:border-[#facc15] shadow-[0_0_32px_rgba(250,204,21,0.16)] p-4 flex items-stretch gap-4 cursor-pointer transition-all hover:-translate-y-0.5"
          >
            {/* Large Square Logo */}
            <div className="w-24 h-24 sm:w-28 sm:h-28 rounded-xl overflow-hidden shrink-0 border border-[#facc15]/60 bg-[#15161b] flex items-center justify-center">
              <EmpireAvatar
                name={kingEmpire.plot.empireName}
                ticker={kingEmpire.plot.ticker}
                color="#facc15"
                logoUrl={kingEmpire.plot.logoUrl}
                iconId={kingEmpire.plot.iconId}
                size="full"
                shape="square"
              />
            </div>

            {/* Details */}
            <div className="flex-1 min-w-0 flex flex-col justify-between gap-1.5">
              <div className="text-xs font-mono text-sky-300 truncate">
                Created by{' '}
                <span className="font-semibold">
                  {shortenAddress(kingEmpire.plot.creatorWallet || kingEmpire.plot.ownerWallet)}
                </span>{' '}
                <span className="text-[#facc15]">· 0.3% Creator Reward</span>
              </div>

              <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 font-mono text-xs tabular-nums">
                <span className="text-[#4ade80] font-extrabold">
                  market cap: {formatCompactUsdt(kingEmpire.marketCap)}
                </span>
                <span className="text-slate-400">
                  trades: {kingEmpire.tradesCount}
                </span>
              </div>

              <div className="font-display text-base sm:text-lg font-extrabold text-white truncate">
                {kingEmpire.plot.empireName}{' '}
                <span className="font-mono text-xs font-bold text-slate-400">
                  [{kingEmpire.plot.ticker}]
                </span>
              </div>

              {/* Glowing Progress Bar */}
              <div>
                <div className="flex justify-between font-mono text-[10px] text-slate-400 mb-1 tabular-nums">
                  <span>bonding curve · {formatCompactUsdt(GRADUATION_MC_USDT)} goal</span>
                  <span className="text-[#facc15] font-bold">{kingEmpire.bondingPct}%</span>
                </div>
                <div className="h-2.5 rounded-full bg-[#15161b] border border-[#2a2c38] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#facc15] to-[#4ade80] shadow-[0_0_12px_rgba(74,222,128,0.5)] transition-all duration-300"
                    style={{ width: `${Math.max(4, kingEmpire.bondingPct)}%` }}
                  />
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="w-full rounded-2xl bg-[#1c1e26] border border-[#2a2c38] p-5 text-center flex flex-col items-center gap-2">
            <p className="text-xs sm:text-sm text-slate-300">
              No Empires launched yet. Click <span className="text-[#4ade80] font-bold">[+ Create Empire]</span> to claim the{' '}
              <span className="text-[#facc15] font-bold">KING OF THE EMPIRE</span> crown for $0!
            </p>
            <span className="font-mono text-[11px] text-slate-400">
              1,000,000,000 fixed supply · Automatic bonding curve · 0.3% Creator Reward on every trade
            </span>
          </div>
        )}
      </div>

      {/* SEARCH + SORT CONTROLS */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1 border-t border-[#2a2c38]">
        {/* Search Input */}
        <form
          onSubmit={(e) => e.preventDefault()}
          className="flex items-center gap-2 w-full sm:max-w-sm"
        >
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="search for empire or ticker"
              className="w-full h-10 rounded-xl bg-[#1c1e26] border border-[#2a2c38] focus:border-[#4ade80] focus:outline-none pl-9 pr-3 text-xs sm:text-sm text-white placeholder:text-slate-500"
            />
          </div>
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="h-10 px-3 rounded-xl bg-[#1c1e26] border border-[#2a2c38] text-xs font-mono text-slate-300 hover:text-white"
            >
              clear
            </button>
          )}
        </form>

        {/* Sort Tabs */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
          {(
            [
              { id: 'bump', label: 'sort: bump order' },
              { id: 'top', label: 'market cap' },
              { id: 'new', label: 'creation time' },
              { id: 'portfolio', label: 'my empires' },
            ] as const
          ).map((tab) => {
            const active = filter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`min-h-[38px] px-3 py-1.5 rounded-xl font-mono text-xs font-bold whitespace-nowrap shrink-0 transition-all active:scale-95 ${
                  active
                    ? 'bg-[#4ade80] text-[#15161b]'
                    : 'bg-[#1c1e26] hover:bg-[#252833] border border-[#2a2c38] text-slate-300'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Empty Search / Filter State */}
      {empireCards.length > 0 && filteredCards.length === 0 && (
        <div className="rounded-2xl bg-[#1c1e26] border border-[#2a2c38] p-8 text-center flex flex-col items-center gap-3">
          <p className="text-xs sm:text-sm text-slate-300 font-mono">
            No Empires match your current filter.
          </p>
          <button
            type="button"
            onClick={() => {
              setFilter('bump');
              setSearchQuery('');
            }}
            className="px-4 py-2 rounded-xl bg-[#4ade80] text-[#15161b] text-xs font-extrabold"
          >
            reset filters
          </button>
        </div>
      )}

      {/* PUMP.FUN HORIZONTAL EMPIRE CARDS GRID */}
      {filteredCards.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
          {filteredCards.map(
            ({ plot, key, changePct, marketCap, bondingPct, tradesCount }) => {
              const isPumping = changePct >= 0;
              const isSelected = selectedPlotId === plot.id;
              const userHolding = holdings[key]?.shares ?? 0;

              const tradeFlashSide =
                recentTradeFlash && recentTradeFlash.empireKey === key
                  ? recentTradeFlash.side
                  : null;

              const shakeAnimClass =
                tradeFlashSide === 'buy'
                  ? 'animate-pump-buy border-[#4ade80] shadow-[0_0_24px_rgba(74,222,128,0.45)]'
                  : tradeFlashSide === 'sell'
                    ? 'animate-pump-sell border-[#f87171] shadow-[0_0_24px_rgba(248,113,113,0.45)]'
                    : isSelected
                      ? 'border-[#4ade80]'
                      : 'border-[#2a2c38] hover:border-[#4ade80]/60';

              return (
                <div
                  key={`${plot.id}-${tradeFlashSide ? recentTradeFlash?.nonce : 'base'}`}
                  role="button"
                  tabIndex={0}
                  onClick={() => onSelectPlot(plot, 'buy')}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onSelectPlot(plot, 'buy');
                    }
                  }}
                  className={`group rounded-2xl bg-[#1c1e26] border p-3.5 flex items-stretch gap-3.5 cursor-pointer transition-all hover:-translate-y-0.5 ${shakeAnimClass}`}
                >
                  {/* LEFT: Large Square Empire Image */}
                  <div className="w-24 h-24 sm:w-28 sm:h-28 rounded-xl overflow-hidden shrink-0 bg-[#15161b] flex items-center justify-center">
                    <EmpireAvatar
                      name={plot.empireName}
                      ticker={plot.ticker}
                      color={plot.color}
                      logoUrl={plot.logoUrl}
                      iconId={plot.iconId}
                      size="full"
                      shape="square"
                    />
                  </div>

                  {/* RIGHT: Signature Pump.fun Empire Metadata & Curve Progress */}
                  <div className="flex-1 min-w-0 flex flex-col justify-between gap-1.5">
                    <div className="text-[11px] font-mono text-sky-300 truncate">
                      Created by{' '}
                      <span className="font-semibold">
                        {shortenAddress(plot.creatorWallet || plot.ownerWallet)}
                      </span>{' '}
                      <span className="text-slate-400">· Plot {plot.coord}</span>
                    </div>

                    <div className="flex items-center justify-between gap-2 font-mono text-xs tabular-nums">
                      <span className="text-[#4ade80] font-extrabold truncate">
                        market cap: {formatCompactUsdt(marketCap)}
                      </span>
                      <span className="text-slate-400 shrink-0">
                        trades: {tradesCount}
                      </span>
                    </div>

                    <div className="flex items-baseline justify-between gap-2 min-w-0">
                      <h3 className="font-display font-extrabold text-sm sm:text-base text-white truncate group-hover:text-[#4ade80] transition-colors">
                        {plot.empireName}{' '}
                        <span className="font-mono text-xs font-bold text-slate-400">
                          [{plot.ticker}]
                        </span>
                      </h3>
                      <span
                        className={`font-mono text-[11px] font-bold tabular-nums shrink-0 ${
                          isPumping ? 'text-[#4ade80]' : 'text-[#f87171]'
                        }`}
                      >
                        {isPumping ? '+' : ''}
                        {changePct.toFixed(1)}%
                      </span>
                    </div>

                    {/* Green Bonding Curve Progress Bar */}
                    <div>
                      <div className="flex items-center justify-between font-mono text-[10px] text-slate-400 mb-1 tabular-nums">
                        <span>0.3% creator reward</span>
                        <span className="text-[#4ade80] font-bold">
                          {bondingPct}%
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-[#15161b] border border-[#2a2c38] overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[#4ade80] transition-all duration-300"
                          style={{ width: `${Math.max(3, bondingPct)}%` }}
                        />
                      </div>
                    </div>

                    {userHolding > 0.001 && (
                      <div className="font-mono text-[10px] text-[#4ade80] truncate tabular-nums">
                        you hold {formatShares(userHolding)} ${plot.ticker}
                      </div>
                    )}
                  </div>
                </div>
              );
            }
          )}
        </div>
      )}
    </section>
  );
};
