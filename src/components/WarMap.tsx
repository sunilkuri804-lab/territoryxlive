import React, { useMemo, useState } from 'react';
import {
  Crown,
  Flame,
  Plus,
  Rocket,
  ShieldAlert,
  Zap,
} from 'lucide-react';
import { MINT_FEE_USDT, RAID_ABSORB_PCT } from '../config/constants';
import { Plot, RaidOutcome, UserHolding, WalletState } from '../types/territory';
import {
  formatCompactUsdt,
  formatCountdown,
  formatSharePrice,
  formatUsdt,
  shortenAddress,
} from '../utils/bondingCurve';
import { EmpireAvatar } from './EmpireAvatar';
import { MiniSparkline } from './MiniSparkline';

type ArenaFilter = 'all' | 'pumping' | 'raid' | 'new' | 'portfolio';

interface WarMapProps {
  plots: Plot[];
  selectedPlotId: string | null;
  onSelectPlot: (plot: Plot, initialTab?: 'buy' | 'sell') => void;
  onOpenMintPicker: () => void;
  raidCountdownSec: number;
  onSimulateRaid: () => void;
  lastRaid: RaidOutcome | null;
  recentlyFlippedIds: string[];
  recentTradeFlash: { empireKey: string; side: 'buy' | 'sell'; nonce: number } | null;
  wallet: WalletState;
  holdings: Record<string, UserHolding>;
}

function get24hChangePct(plot: Plot): number {
  const hist = plot.priceHistory;
  if (!hist || hist.length < 2) return 0;
  const first = hist[0].price;
  const latest = hist[hist.length - 1].price;
  if (first <= 0) return 0;
  return ((latest - first) / first) * 100;
}

export const WarMap: React.FC<WarMapProps> = ({
  plots,
  selectedPlotId,
  onSelectPlot,
  onOpenMintPicker,
  raidCountdownSec,
  onSimulateRaid,
  lastRaid,
  recentlyFlippedIds,
  recentTradeFlash,
  wallet,
  holdings,
}) => {
  const [filter, setFilter] = useState<ArenaFilter>('all');

  const unclaimedCount = useMemo(
    () => plots.filter((p) => !p.claimed).length,
    [plots]
  );

  // Deduplicate active Empires and compute volume rank
  const empireCards = useMemo(() => {
    const tileCountByEmpire = new Map<string, number>();
    const unique = new Map<string, Plot>();

    for (const p of plots) {
      if (!p.claimed || p.poolConfigured === false) continue;
      const key = p.empireId || p.id;
      tileCountByEmpire.set(key, (tileCountByEmpire.get(key) ?? 0) + 1);
      if (!unique.has(key)) unique.set(key, p);
    }

    return Array.from(unique.values())
      .map((plot) => {
        const key = plot.empireId || plot.id;
        const changePct = get24hChangePct(plot);
        const marketCap = plot.currentPrice * plot.totalSupply;
        // Bonding curve progress benchmark (10,000 curve shares = 100% King tier bonding bar)
        const bondingPct = Math.min(
          100,
          Math.max(8, Math.round((plot.circulatingCurveShares / 10_000) * 100))
        );
        return {
          plot,
          key,
          tiles: tileCountByEmpire.get(key) ?? 1,
          changePct,
          marketCap,
          bondingPct,
        };
      })
      .sort((a, b) => b.plot.volume24hUsdt - a.plot.volume24hUsdt)
      .map((item, idx) => ({ ...item, rank: idx + 1 }));
  }, [plots]);

  // #1 vs #2 Contenders for KING OF THE RAID Spotlight Card
  const topOne = empireCards[0] ?? null;
  const topTwo = empireCards[1] ?? null;
  const totalTopVol = (topOne?.plot.volume24hUsdt ?? 1) + (topTwo?.plot.volume24hUsdt ?? 1);
  const topOnePct = topOne
    ? Math.max(20, Math.min(80, (topOne.plot.volume24hUsdt / totalTopVol) * 100))
    : 50;
  const topTwoPct = 100 - topOnePct;
  const stealAmountUsdt = topTwo ? topTwo.plot.liquidityPoolUsdt * RAID_ABSORB_PCT : 0;

  // Pump.fun Live Bump Feed: most recently traded Empire bumps to the top
  const filteredCards = useMemo(() => {
    if (filter === 'pumping') {
      return [...empireCards]
        .filter((c) => c.changePct >= 0)
        .sort((a, b) => b.changePct - a.changePct);
    }
    if (filter === 'raid') {
      return empireCards.slice(0, 6);
    }
    if (filter === 'new') {
      const community = empireCards.filter((c) => !c.plot.isGenesis);
      return community.length > 0 ? community : empireCards.slice(-6).reverse();
    }
    if (filter === 'portfolio') {
      return empireCards.filter((c) => {
        const isOwner = wallet.address && c.plot.ownerWallet === wallet.address;
        const hasShares = (holdings[c.key]?.shares ?? 0) > 0.001;
        return Boolean(isOwner || hasShares);
      });
    }
    return [...empireCards].sort((a, b) => {
      const aTime = a.plot.lastTradedAt ?? 0;
      const bTime = b.plot.lastTradedAt ?? 0;
      if (aTime !== bTime) return bTime - aTime;
      return a.rank - b.rank;
    });
  }, [empireCards, filter, wallet.address, holdings]);

  return (
    <section className="w-full flex flex-col gap-4">
      {/* TOP "👑 KING OF THE RAID" GOLDEN SPOTLIGHT CARD */}
      {topOne && topTwo && (
        <div className="rounded-2xl bg-[#1c1e26] border-2 border-[#facc15] shadow-[0_0_32px_rgba(250,204,21,0.18)] p-4 sm:p-5 flex flex-col gap-3.5">
          {/* Spotlight Top Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-[#facc15] text-[#15161b] font-display text-xs font-extrabold tracking-wide shadow-[0_0_16px_rgba(250,204,21,0.45)]">
                <Crown className="w-3.5 h-3.5 fill-[#15161b] shrink-0" />
                <span>KING OF THE RAID</span>
              </span>
              <span className="font-mono text-xs font-bold text-[#facc15] tabular-nums">
                12h Raid · {formatCountdown(raidCountdownSec)}
              </span>
            </div>

            <button
              type="button"
              onClick={onSimulateRaid}
              className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-[#facc15] hover:brightness-110 text-[#15161b] font-extrabold text-xs flex items-center gap-1.5 shadow-[0_0_18px_rgba(250,204,21,0.35)] transition-all active:scale-95"
            >
              <Zap className="w-3.5 h-3.5 fill-[#15161b] shrink-0" />
              <span>Simulate Raid</span>
            </button>
          </div>

          {/* King Spotlight Content + Challenger */}
          <div className="grid grid-cols-1 lg:grid-cols-[1.25fr_0.95fr] gap-3 items-stretch">
            {/* #1 King Card */}
            <div className="rounded-xl bg-[#15161b] border border-[#facc15]/40 p-3.5 flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => onSelectPlot(topOne.plot, 'buy')}
                className="flex items-center gap-3.5 text-left min-w-0 group"
              >
                <EmpireAvatar
                  name={topOne.plot.empireName}
                  ticker={topOne.plot.ticker}
                  color="#facc15"
                  logoUrl={topOne.plot.logoUrl}
                  iconId={topOne.plot.iconId}
                  size="xl"
                  shape="square"
                />
                <div className="min-w-0 flex flex-col gap-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-display font-extrabold text-base sm:text-lg text-white group-hover:text-[#facc15] transition-colors truncate">
                      {topOne.plot.empireName}
                    </span>
                    <span className="font-mono text-xs font-bold text-[#4ade80]">
                      ${topOne.plot.ticker}
                    </span>
                  </div>
                  <div className="text-[11px] font-mono text-slate-400 truncate">
                    Created by {shortenAddress(topOne.plot.ownerWallet)} · Tile {topOne.plot.coord}
                  </div>
                  <div className="flex flex-wrap items-center gap-3 font-mono text-xs tabular-nums">
                    <span className="text-[#facc15] font-bold">
                      MC {formatCompactUsdt(topOne.marketCap)}
                    </span>
                    <span className="text-[#4ade80] font-bold">
                      {formatSharePrice(topOne.plot.currentPrice)}
                    </span>
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => onSelectPlot(topOne.plot, 'buy')}
                className="min-h-[42px] px-4 rounded-xl bg-[#4ade80] hover:brightness-110 text-[#15161b] font-extrabold text-xs whitespace-nowrap shrink-0 shadow-[0_0_16px_rgba(74,222,128,0.35)] active:scale-95 transition-all"
              >
                BOOST #1 (BUY)
              </button>
            </div>

            {/* #2 Under Attack Challenger */}
            <div className="rounded-xl bg-[#15161b] border border-[#f87171]/40 p-3.5 flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => onSelectPlot(topTwo.plot, 'buy')}
                className="flex items-center gap-3 text-left min-w-0 group"
              >
                <EmpireAvatar
                  name={topTwo.plot.empireName}
                  ticker={topTwo.plot.ticker}
                  color="#f87171"
                  logoUrl={topTwo.plot.logoUrl}
                  iconId={topTwo.plot.iconId}
                  size="lg"
                  shape="square"
                />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="px-1.5 py-0.5 rounded bg-[#f87171]/20 text-[#f87171] font-mono text-[10px] font-extrabold shrink-0">
                      #2 TARGET
                    </span>
                    <span className="font-display font-bold text-sm text-white truncate group-hover:text-[#f87171] transition-colors">
                      {topTwo.plot.empireName}
                    </span>
                  </div>
                  <div className="mt-1 font-mono text-[11px] text-slate-400 truncate">
                    MC {formatCompactUsdt(topTwo.marketCap)} · Vol {formatCompactUsdt(topTwo.plot.volume24hUsdt)}
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => onSelectPlot(topTwo.plot, 'buy')}
                className="min-h-[38px] px-3 rounded-xl bg-[#f87171] hover:brightness-110 text-[#15161b] font-extrabold text-xs whitespace-nowrap shrink-0 active:scale-95 transition-all"
              >
                DEFEND (BUY)
              </button>
            </div>
          </div>

          {/* Live Battle Progress Bar */}
          <div>
            <div className="relative h-3.5 rounded-full bg-[#15161b] border border-[#2a2c38] overflow-hidden flex">
              <div
                className="h-full transition-all duration-500 relative bg-[#4ade80]"
                style={{ width: `${topOnePct}%` }}
              >
                <div className="absolute inset-0 bg-gradient-to-r from-transparent via-white/40 to-transparent animate-raid-shimmer" />
              </div>
              <div
                className="h-full transition-all duration-500 bg-[#f87171]"
                style={{ width: `${topTwoPct}%` }}
              />
            </div>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-300 font-mono">
              <span>
                <strong className="text-[#4ade80]">{topOne.plot.empireName}</strong> ({topOnePct.toFixed(0)}%) poised to steal{' '}
                <strong className="text-[#facc15]">10% ({formatUsdt(stealAmountUsdt)} USDT)</strong> from #{2}
              </span>
              {lastRaid && (
                <span className="text-[#facc15]">
                  Last Raid: {lastRaid.winnerName} +{formatCompactUsdt(lastRaid.absorbedUsdt)}
                </span>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Quick Filter Pills */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {(
            [
              { id: 'all', label: `🔥 Live Feed (${empireCards.length})` },
              { id: 'pumping', label: '🚀 Pumping' },
              { id: 'raid', label: '⚔️ Raid Leaders' },
              { id: 'new', label: '🆕 New Mints' },
              { id: 'portfolio', label: '👑 My Empires' },
            ] as const
          ).map((tab) => {
            const active = filter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 transition-all active:scale-95 ${
                  active
                    ? 'bg-[#4ade80] text-[#15161b] shadow-[0_0_16px_rgba(74,222,128,0.28)]'
                    : 'bg-[#1c1e26] hover:bg-[#252833] border border-[#2a2c38] text-slate-300'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <span className="hidden sm:inline font-mono text-[11px] text-slate-400">
          Trades bump cards to top · Tap any card to trade
        </span>
      </div>

      {/* Empty state for My Empires */}
      {filteredCards.length === 0 && (
        <div className="glass-panel rounded-2xl p-6 text-center flex flex-col items-center gap-3">
          <p className="text-xs sm:text-sm text-slate-300">
            No empires match this filter yet. Buy shares in any Empire card or mint your own for 5 USDT.
          </p>
          <button
            type="button"
            onClick={() => setFilter('all')}
            className="px-4 py-2 rounded-xl bg-[#4ade80] text-[#15161b] text-xs font-extrabold"
          >
            Show Live Feed
          </button>
        </div>
      )}

      {/* PUMP.FUN STYLE HORIZONTAL EMPIRE CARDS GRID */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
        {filteredCards.map(({ plot, key, tiles, changePct, marketCap, bondingPct, rank }) => {
          const isPumping = changePct >= 0;
          const isSelected = selectedPlotId === plot.id;
          const isFlashed = recentlyFlippedIds.includes(plot.id);
          const userHolding = holdings[key]?.shares ?? 0;
          const isUnderAttack = rank === 2 || lastRaid?.loserId === plot.id;
          const isHot = isPumping && changePct >= 25;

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
                  ? 'border-[#4ade80] shadow-[0_0_22px_rgba(74,222,128,0.28)]'
                  : 'border-[#2a2c38] hover:border-[#3e4254]';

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
              className={`group rounded-2xl bg-[#1c1e26] border p-3.5 flex items-stretch gap-3 cursor-pointer transition-all hover:-translate-y-0.5 ${shakeAnimClass} ${
                isFlashed ? 'animate-raid-flash' : ''
              }`}
            >
              {/* LEFT: Large Square Custom Logo */}
              <div className="flex flex-col items-center justify-between shrink-0 gap-1.5">
                <EmpireAvatar
                  name={plot.empireName}
                  ticker={plot.ticker}
                  color={plot.color}
                  logoUrl={plot.logoUrl}
                  iconId={plot.iconId}
                  size="xl"
                  shape="square"
                />
                <span
                  className={`font-mono text-[10px] font-extrabold px-1.5 py-0.5 rounded ${
                    rank === 1
                      ? 'bg-[#facc15] text-[#15161b]'
                      : rank <= 3
                        ? 'bg-[#4ade80]/20 text-[#4ade80]'
                        : 'bg-[#15161b] text-slate-400'
                  }`}
                >
                  #{rank} · {plot.coord}
                </span>
              </div>

              {/* RIGHT: Name + Ticker, Creator Badge, MC, Bonding Bar, Mini Sparkline, BUY/SELL */}
              <div className="flex-1 min-w-0 flex flex-col justify-between gap-2">
                {/* Title + % Change */}
                <div>
                  <div className="flex items-start justify-between gap-1.5">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <h3 className="font-display font-extrabold text-sm text-white truncate group-hover:text-[#4ade80] transition-colors">
                          {plot.empireName}
                        </h3>
                        <span className="font-mono text-[11px] font-bold text-slate-400 shrink-0">
                          ${plot.ticker}
                        </span>
                      </div>

                      {/* Created by [user] badge + status */}
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] font-mono text-slate-400">
                        <span className="text-sky-300 truncate">
                          Created by {shortenAddress(plot.ownerWallet)}
                        </span>
                        {tiles > 1 && <span className="text-[#facc15]">· {tiles}x</span>}
                      </div>
                    </div>

                    <div className="flex flex-col items-end shrink-0">
                      <span
                        className={`font-mono text-xs font-extrabold tabular-nums ${
                          isPumping ? 'text-[#4ade80]' : 'text-[#f87171]'
                        }`}
                      >
                        {isPumping ? '+' : ''}
                        {changePct.toFixed(1)}%
                      </span>
                      {isUnderAttack ? (
                        <span className="inline-flex items-center gap-0.5 text-[9px] font-mono font-bold text-[#f87171]">
                          <ShieldAlert className="w-2.5 h-2.5" />
                          <span>ATTACKED</span>
                        </span>
                      ) : isHot ? (
                        <span className="inline-flex items-center gap-0.5 text-[9px] font-mono font-bold text-[#facc15]">
                          <Flame className="w-2.5 h-2.5" />
                          <span>HOT</span>
                        </span>
                      ) : null}
                    </div>
                  </div>
                </div>

                {/* Market Cap + Price + Mini Sparkline Row */}
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0 font-mono tabular-nums">
                    <div className="text-[11px] font-extrabold text-[#4ade80] truncate">
                      MC {formatCompactUsdt(marketCap)} USDT
                    </div>
                    <div className="text-[11px] text-slate-300 truncate">
                      {formatSharePrice(plot.currentPrice)} USDT
                    </div>
                  </div>

                  <div className="w-24 sm:w-28 shrink-0 rounded-lg bg-[#15161b] border border-[#2a2c38] px-1 pt-1">
                    <MiniSparkline
                      id={plot.id}
                      points={plot.priceHistory}
                      isPumping={isPumping}
                    />
                  </div>
                </div>

                {/* Glowing Pool Bonding Progress Bar */}
                <div>
                  <div className="flex items-center justify-between font-mono text-[10px] text-slate-400 mb-1">
                    <span>Bonding Pool</span>
                    <span className="text-[#4ade80] font-bold tabular-nums">
                      {bondingPct}% · {formatCompactUsdt(plot.liquidityPoolUsdt)}
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-[#15161b] border border-[#2a2c38] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-[#4ade80] to-emerald-300 shadow-[0_0_10px_rgba(74,222,128,0.5)] transition-all duration-300"
                      style={{ width: `${bondingPct}%` }}
                    />
                  </div>
                </div>

                {userHolding > 0.001 && (
                  <div className="font-mono text-[10px] text-[#4ade80] bg-[#4ade80]/10 border border-[#4ade80]/25 rounded-lg px-2 py-0.5 text-center truncate">
                    Holding {Math.floor(userHolding).toLocaleString()} ${plot.ticker}
                  </div>
                )}

                {/* Crisp BUY & SELL Buttons */}
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectPlot(plot, 'buy');
                    }}
                    className="min-h-[36px] rounded-xl bg-[#4ade80] hover:brightness-110 text-[#15161b] font-extrabold text-xs active:scale-95 transition-all"
                  >
                    BUY
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectPlot(plot, 'sell');
                    }}
                    className="min-h-[36px] rounded-xl bg-[#f87171] hover:brightness-110 text-[#15161b] font-extrabold text-xs active:scale-95 transition-all"
                  >
                    SELL
                  </button>
                </div>
              </div>
            </div>
          );
        })}

        {/* Launch Your Empire (+5 USDT) Card Slot */}
        {unclaimedCount > 0 && (
          <button
            type="button"
            onClick={onOpenMintPicker}
            className="rounded-2xl border-2 border-dashed border-[#facc15]/55 bg-[#1c1e26] hover:border-[#facc15] hover:bg-[#222530] p-4 flex items-center justify-center gap-4 min-h-[175px] active:scale-[0.98] transition-all text-left"
          >
            <div className="w-14 h-14 rounded-xl bg-[#facc15]/15 border border-[#facc15]/50 flex items-center justify-center text-[#facc15] shrink-0">
              <Rocket className="w-6 h-6" />
            </div>
            <div>
              <div className="font-display font-extrabold text-sm text-white">
                Launch Your Empire (+{MINT_FEE_USDT} USDT)
              </div>
              <div className="mt-1 font-mono text-xs text-[#facc15] font-bold">
                {unclaimedCount} Plots Available
              </div>
              <div className="mt-1 text-[11px] text-slate-400">
                Upload logo &amp; configure your Share Pool
              </div>
            </div>
          </button>
        )}
      </div>

      {/* Floating + Mint Empire Action Button */}
      {unclaimedCount > 0 && (
        <button
          type="button"
          onClick={onOpenMintPicker}
          className="fixed bottom-[82px] right-4 z-30 min-h-[44px] px-4 rounded-xl bg-[#4ade80] hover:brightness-110 text-[#15161b] font-extrabold text-xs sm:text-sm flex items-center gap-1.5 shadow-[0_0_24px_rgba(74,222,128,0.4)] active:scale-95 transition-all"
        >
          <Plus className="w-4 h-4 stroke-[2.8]" />
          <span>Mint Empire</span>
        </button>
      )}
    </section>
  );
};
