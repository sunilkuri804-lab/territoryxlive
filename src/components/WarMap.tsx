import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Crown, Flame, Plus, Search, Swords, X } from 'lucide-react';
import {
  BONDING_CURVE_CAP_SHARES,
  TOTAL_PLOT_SUPPLY,
} from '../config/constants';
import { useGlobalClock } from '../context/GlobalClockContext';
import { ActivityEvent, Plot, UserHolding, WalletState } from '../types/territory';
import { EmpireWar } from '../types/war';
import { formatCompactUsdt, formatShares } from '../utils/bondingCurve';
import {
  buildActiveChampionsMap,
  buildActiveWarEmpireSet,
} from '../utils/warFeeRules';
import { ContractVerifiedBadge } from './ContractVerifiedBadge';
import { EmpireAvatar } from './EmpireAvatar';
import { LiveTicker } from './LiveTicker';
import { WarChallengeHub } from './WarChallengeHub';
import { WarriorAvatar } from './WarriorAvatar';

export type SocialSubTab = 'arena' | 'wars' | 'following' | 'top';

interface WarMapProps {
  plots: Plot[];
  activities: ActivityEvent[];
  selectedPlotId: string | null;
  activeSubTab: SocialSubTab;
  onChangeSubTab: (tab: SocialSubTab) => void;
  isSearchOpen: boolean;
  onCloseSearch: () => void;
  onSelectPlot: (plot: Plot, initialTab?: 'buy' | 'sell') => void;
  onOpenMintPicker: () => void;
  recentTradeFlash: { empireKey: string; side: 'buy' | 'sell'; nonce: number } | null;
  wallet: WalletState;
  isAdmin?: boolean;
  holdings: Record<string, UserHolding>;
  wars: EmpireWar[];
  pendingInboxCount: number;
  onChallengeEmpire: (defenderPlot: Plot) => void;
  onOpenChallengePicker: () => void;
  onAcceptWar: (warId: string) => void;
  onDeclineWar: (warId: string) => void;
  onSettleWar?: (
    warId: string
  ) => Promise<{ ok: boolean; txSignature?: string; error?: string }> | void;
  onOpenEmpireById: (empireId: string) => void;
}

const FOLLOWS_STORAGE_KEY = 'territoryx_followed_creators_v1';

function getGainPct(plot: Plot): number {
  const hist = plot.priceHistory;
  if (!hist || hist.length < 2) return 0;
  const first = hist[0].price;
  const latest = hist[hist.length - 1].price;
  if (first <= 0) return 0;
  return ((latest - first) / first) * 100;
}

function loadFollowedCreators(): string[] {
  try {
    const raw = localStorage.getItem(FOLLOWS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export const WarMap: React.FC<WarMapProps> = ({
  plots,
  activities,
  selectedPlotId,
  activeSubTab,
  onChangeSubTab,
  isSearchOpen,
  onCloseSearch,
  onSelectPlot,
  onOpenMintPicker,
  recentTradeFlash,
  wallet,
  isAdmin = false,
  holdings,
  wars,
  pendingInboxCount,
  onChallengeEmpire,
  onOpenChallengePicker,
  onAcceptWar,
  onDeclineWar,
  onSettleWar,
  onOpenEmpireById,
}) => {
  const { now } = useGlobalClock();
  const [searchQuery, setSearchQuery] = useState('');
  const [followedCreators, setFollowedCreators] = useState<string[]>(() =>
    loadFollowedCreators()
  );
  const [autoFlashByEmpire, setAutoFlashByEmpire] = useState<
    Record<string, { side: 'buy' | 'sell'; nonce: number }>
  >({});
  const prevPriceSnapRef = useRef<Map<string, { price: number; lastTradedAt: number }>>(
    new Map()
  );
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  // Detect real-time price updates (from both local trades and Supabase Realtime) to trigger smooth green/red price flashes
  useEffect(() => {
    const nextSnap = new Map<string, { price: number; lastTradedAt: number }>();
    const newFlashes: Record<string, { side: 'buy' | 'sell'; nonce: number }> = {};
    const now = Date.now();

    for (const p of plots) {
      if (!p.claimed) continue;
      const key = p.empireId || p.id;
      const lastTs = p.lastTradedAt ?? 0;
      nextSnap.set(key, { price: p.currentPrice, lastTradedAt: lastTs });

      const prev = prevPriceSnapRef.current.get(key);
      if (prev && (p.currentPrice !== prev.price || lastTs !== prev.lastTradedAt)) {
        const side: 'buy' | 'sell' =
          p.currentPrice < prev.price || p.lastTradeSide === 'sell' ? 'sell' : 'buy';
        newFlashes[key] = { side, nonce: now };
      }
    }

    prevPriceSnapRef.current = nextSnap;

    if (Object.keys(newFlashes).length > 0) {
      setAutoFlashByEmpire((curr) => ({ ...curr, ...newFlashes }));
      const timer = setTimeout(() => {
        setAutoFlashByEmpire((curr) => {
          const copy = { ...curr };
          for (const k of Object.keys(newFlashes)) {
            if (copy[k]?.nonce === now) {
              delete copy[k];
            }
          }
          return copy;
        });
      }, 1200);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [plots]);

  useEffect(() => {
    if (isSearchOpen) {
      setFollowedCreators(loadFollowedCreators());
      const t = setTimeout(() => {
        searchInputRef.current?.focus();
      }, 60);
      return () => clearTimeout(t);
    }
    return undefined;
  }, [isSearchOpen]);

  useEffect(() => {
    if (activeSubTab === 'following') {
      setFollowedCreators(loadFollowedCreators());
    }
  }, [activeSubTab]);

  const followedSet = useMemo(() => new Set(followedCreators), [followedCreators]);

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

  const empireRows = useMemo(() => {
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

  const kingEmpire = useMemo(() => {
    if (empireRows.length === 0) return null;
    // Pick the #1 fastest-growing / highest-volume Ruling Empire
    return [...empireRows].sort((a, b) => {
      const scoreA = (a.plot.volume24hUsdt || 0) * 1.5 + a.marketCap * 0.25 + Math.max(0, a.changePct) * 10;
      const scoreB = (b.plot.volume24hUsdt || 0) * 1.5 + b.marketCap * 0.25 + Math.max(0, b.changePct) * 10;
      if (scoreB !== scoreA) return scoreB - scoreA;
      return b.marketCap - a.marketCap;
    })[0];
  }, [empireRows]);
  const activeWarCount = useMemo(
    () => wars.filter((w) => w.status === 'active').length,
    [wars]
  );
  const empireBoostEntries = useMemo(
    () =>
      plots
        .filter((p) => p.claimed)
        .map((p) => ({ empireId: p.empireId || p.id, warBoostUntil: p.warBoostUntil })),
    [plots]
  );
  const activeChampionsMap = useMemo(
    () => buildActiveChampionsMap(wars, now, empireBoostEntries),
    [wars, now, empireBoostEntries]
  );
  const activeWarEmpireSet = useMemo(() => buildActiveWarEmpireSet(wars, now), [wars, now]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    let list = empireRows;

    if (q) {
      list = list.filter(
        (c) =>
          c.plot.empireName.toLowerCase().includes(q) ||
          c.plot.ticker.toLowerCase().includes(q) ||
          c.plot.coord.toLowerCase().includes(q) ||
          (c.plot.creatorWallet || '').toLowerCase().includes(q)
      );
    }

    if (activeSubTab === 'top') {
      return list;
    }

    if (activeSubTab === 'following') {
      return list.filter((c) => {
        const creator = c.plot.creatorWallet || c.plot.ownerWallet || '';
        const isFollowed = followedSet.has(creator);
        const isMine =
          wallet.address &&
          (creator === wallet.address || c.plot.ownerWallet === wallet.address);
        const hasShares = (holdings[c.key]?.shares ?? 0) > 0.001;
        return Boolean(isFollowed || isMine || hasShares);
      });
    }

    // Default 'arena': live bump order (most recently traded/created first)
    return [...list].sort((a, b) => {
      const aTime = a.plot.lastTradedAt ?? a.plot.createdAt ?? 0;
      const bTime = b.plot.lastTradedAt ?? b.plot.createdAt ?? 0;
      if (aTime !== bTime) return bTime - aTime;
      return a.rank - b.rank;
    });
  }, [empireRows, activeSubTab, searchQuery, followedSet, wallet.address, holdings]);

  return (
    <section className="w-full flex flex-col gap-3">
      {/* Auto-Scrolling Live Trade & Battle Alert Ticker at Top of Arena Feed */}
      <LiveTicker events={activities} plots={plots} onSelectPlot={onSelectPlot} />

      {/* Sub-Tabs Row + Compact Create Button */}
      <div className="flex items-center justify-between gap-3 border-b border-white/[0.08]">
        <div className="flex items-center gap-5 overflow-x-auto no-scrollbar">
          {(
            [
              { id: 'arena', label: 'Arena' },
              {
                id: 'wars',
                label: pendingInboxCount > 0 ? `Wars (${pendingInboxCount})` : 'Wars',
              },
              { id: 'following', label: 'Following' },
              { id: 'top', label: 'Top Empires' },
            ] as const
          ).map((tab) => {
            const active = activeSubTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onChangeSubTab(tab.id)}
                className={`relative pb-2.5 pt-1 font-display text-sm sm:text-[15px] font-bold whitespace-nowrap transition-colors ${
                  active ? 'text-white' : 'text-slate-500 hover:text-slate-300'
                }`}
              >
                <span>{tab.label}</span>
                {active && (
                  <span
                    className={`absolute left-0 right-0 bottom-0 h-[2px] rounded-full ${
                      tab.id === 'wars' ? 'bg-[#facc15]' : 'bg-[#4ade80]'
                    }`}
                  />
                )}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={onOpenMintPicker}
          className="mb-1.5 min-h-[34px] px-3.5 rounded-full bg-[#4ade80] hover:brightness-110 text-black font-display font-extrabold text-xs flex items-center gap-1 whitespace-nowrap shrink-0 transition-all active:scale-95"
        >
          <Plus className="w-3.5 h-3.5 stroke-[2.8]" />
          <span>Create</span>
        </button>
      </div>

      {/* Collapsible Search Bar triggered by Bottom-Right Circular Search Button */}
      {(isSearchOpen || searchQuery.trim().length > 0) && (
        <div className="relative">
          <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            ref={searchInputRef}
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search empire name, $ticker, or plot..."
            className="w-full h-11 rounded-2xl bg-[#0d0e12] border border-white/[0.12] focus:border-[#4ade80]/70 focus:outline-none pl-10 pr-10 text-sm text-white placeholder:text-slate-500"
          />
          <button
            type="button"
            onClick={() => {
              setSearchQuery('');
              onCloseSearch();
            }}
            aria-label="Clear and close search"
            className="absolute right-2.5 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full hover:bg-white/10 text-slate-400 hover:text-white flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Dedicated 1v1 Empire Wars Hub (Paginated 20/page, Single Global 1s Clock) */}
      {activeSubTab === 'wars' && (
        <WarChallengeHub
          wars={wars}
          plots={plots}
          connectedWallet={wallet.address}
          isAdmin={isAdmin}
          pendingInboxCount={pendingInboxCount}
          onAcceptWar={onAcceptWar}
          onDeclineWar={onDeclineWar}
          onSettleWar={onSettleWar}
          onOpenChallengePicker={onOpenChallengePicker}
          onOpenEmpireById={onOpenEmpireById}
        />
      )}

      {/* 1v1 Empire War Arena Banner */}
      {activeSubTab === 'arena' && !isSearchOpen && !searchQuery.trim() && (
        <button
          type="button"
          onClick={() => onChangeSubTab('wars')}
          className="w-full rounded-2xl bg-gradient-to-r from-[#1a1408] via-[#12100a] to-[#0a130c] hover:brightness-110 border border-[#facc15]/40 px-3.5 py-2.5 flex items-center justify-between gap-3 text-left transition-all active:scale-[0.99]"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-[#facc15]/20 border border-[#facc15]/45 flex items-center justify-center shrink-0">
              <Swords className="w-4 h-4 text-[#facc15]" />
            </div>
            <div className="min-w-0">
              <div className="font-display text-xs sm:text-sm font-extrabold text-white truncate">
                1v1 Empire War Arena
              </div>
              <div className="font-mono text-[10px] text-slate-300 truncate">
                {activeWarCount > 0
                  ? `${activeWarCount} live 12H market-cap battle${activeWarCount === 1 ? '' : 's'} active`
                  : 'Challenge any rival Empire to a 12-hour market-cap war'}
              </div>
            </div>
          </div>
          <span className="px-2.5 py-1 rounded-full bg-[#facc15] text-black font-mono text-[10px] font-extrabold shrink-0">
            Enter Arena →
          </span>
        </button>
      )}

      {/* Ruling Empire Spotlight (Pump.fun King of the Hill style) */}
      {activeSubTab !== 'wars' && kingEmpire && !isSearchOpen && !searchQuery.trim() && activeSubTab !== 'following' && (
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
          className="p-3.5 rounded-2xl bg-[#0b0c10] hover:bg-[#12141b] border border-[#facc15]/55 animate-king-gold-glow flex flex-col gap-2.5 cursor-pointer transition-colors"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-extrabold uppercase tracking-wider text-[#facc15]">
              <Crown className="w-3.5 h-3.5 text-[#facc15] fill-[#facc15] shrink-0" />
              <span>Ruling Empire</span>
            </span>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-orange-500/20 text-[#fb923c] font-mono text-[10px] font-extrabold leading-none shrink-0">
              <Flame className="w-2.5 h-2.5 fill-[#fb923c]" />
              <span>#1 GROWING</span>
            </span>
          </div>

          <div className="flex items-center gap-3">
            <EmpireAvatar
              name={kingEmpire.plot.empireName}
              ticker={kingEmpire.plot.ticker}
              color="#facc15"
              logoUrl={kingEmpire.plot.logoUrl}
              iconId={kingEmpire.plot.iconId}
              size="row54"
              shape="square"
            />

            <div className="flex-1 min-w-0 flex flex-col justify-center gap-1">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="font-display text-base font-extrabold text-white truncate">
                  {kingEmpire.plot.empireName}
                </span>
                <span className="font-mono text-xs font-bold text-slate-400 shrink-0">
                  ${kingEmpire.plot.ticker}
                </span>
              </div>
              <div className="flex items-center gap-2 font-mono text-[11px] text-slate-300 truncate tabular-nums">
                <WarriorAvatar
                  seed={kingEmpire.plot.creatorWallet || kingEmpire.plot.ownerWallet}
                  size={18}
                  shape="circle"
                />
                <span>24h Vol {formatCompactUsdt(kingEmpire.plot.volume24hUsdt || 0)}</span>
                <span aria-hidden="true">·</span>
                <span>{kingEmpire.tradesCount} trades</span>
              </div>
            </div>

            <div className="shrink-0 flex flex-col items-end justify-center gap-1 text-right">
              <span className="font-display text-base font-extrabold text-white tabular-nums leading-none">
                {formatCompactUsdt(kingEmpire.marketCap)}
              </span>
              <span
                className={`inline-flex items-center px-2 py-0.5 rounded-md font-mono text-[11px] font-extrabold tabular-nums leading-none ${
                  kingEmpire.changePct >= 0
                    ? 'bg-[#4ade80]/15 text-[#4ade80]'
                    : 'bg-[#f87171]/15 text-[#f87171]'
                }`}
              >
                {kingEmpire.changePct >= 0 ? '+' : ''}
                {kingEmpire.changePct.toFixed(1)}%
              </span>
            </div>
          </div>

          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between font-mono text-[10px]">
              <span className="text-slate-400">Bonding Curve Progress</span>
              <span className="font-bold text-[#4ade80] tabular-nums">
                {kingEmpire.bondingPct}%
              </span>
            </div>
            <div className="h-2 w-full rounded-full bg-black border border-white/[0.08] overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-[#facc15] to-[#4ade80] transition-all duration-300"
                style={{ width: `${Math.max(4, kingEmpire.bondingPct)}%` }}
              />
            </div>
          </div>
        </div>
      )}

      {/* Empty Search / Following State */}
      {activeSubTab !== 'wars' && filteredRows.length === 0 && (
        <div className="rounded-2xl bg-[#090a0e] border border-white/[0.07] p-8 text-center flex flex-col items-center gap-3">
          <p className="text-xs sm:text-sm text-slate-400 font-mono max-w-md">
            {activeSubTab === 'following'
              ? 'No followed or held Empires yet. Open any Empire to follow its founder or buy shares.'
              : 'No Empires match your search.'}
          </p>
          <button
            type="button"
            onClick={() => {
              onChangeSubTab('arena');
              setSearchQuery('');
              onCloseSearch();
            }}
            className="px-5 py-2 rounded-full bg-white text-black font-display text-xs font-extrabold"
          >
            Explore Arena
          </button>
        </div>
      )}

      {/* Sleek Mobile Crypto Compact Coin Rows with Smooth Green/Red Price Flash */}
      {activeSubTab !== 'wars' && filteredRows.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-2">
          {filteredRows.map(({ plot, key, rank, changePct, marketCap, bondingPct, tradesCount }) => {
            const isPumping = changePct >= 0;
            const isSelected = selectedPlotId === plot.id;
            const isHot = rank <= 3 || tradesCount > 0 || changePct > 0;
            const isChampion = activeChampionsMap.has(key);
            const isInActiveWar = activeWarEmpireSet.has(key);
            const userHolding = holdings[key]?.shares ?? 0;

            const manualFlash =
              recentTradeFlash && recentTradeFlash.empireKey === key
                ? recentTradeFlash
                : null;
            const autoFlash = autoFlashByEmpire[key] ?? null;
            const activeFlash = manualFlash ?? autoFlash;
            const tradeFlashSide = activeFlash?.side ?? null;

            const flashClass =
              tradeFlashSide === 'buy'
                ? 'animate-pump-buy border-[#4ade80]'
                : tradeFlashSide === 'sell'
                  ? 'animate-pump-sell border-[#f87171]'
                  : isSelected
                    ? 'border-[#4ade80]/70 bg-[#101218]'
                    : isChampion
                      ? 'border-[#facc15]/45 hover:border-[#facc15]/75 hover:bg-[#101218]'
                      : 'border-white/[0.06] hover:border-white/[0.14] hover:bg-[#101218]';

            const mcFlashTextClass =
              tradeFlashSide === 'buy'
                ? 'animate-text-flash-green text-[#4ade80]'
                : tradeFlashSide === 'sell'
                  ? 'animate-text-flash-red text-[#f87171]'
                  : 'text-white';

            return (
              <div
                key={`${plot.id}-${activeFlash ? activeFlash.nonce : 'base'}`}
                role="button"
                tabIndex={0}
                onClick={() => onSelectPlot(plot, 'buy')}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectPlot(plot, 'buy');
                  }
                }}
                style={{ contentVisibility: 'auto', containIntrinsicSize: '96px' }}
                className={`min-h-[82px] px-3 py-2.5 rounded-2xl bg-[#090a0e] border flex flex-col gap-2 cursor-pointer transition-colors active:scale-[0.99] ${flashClass}`}
              >
                <div className="flex items-center gap-3">
                  {/* Left: 54px Warrior Cartoon Avatar */}
                  <EmpireAvatar
                    name={plot.empireName}
                    ticker={plot.ticker}
                    color={plot.color}
                    logoUrl={plot.logoUrl}
                    iconId={plot.iconId}
                    size="row54"
                    shape="square"
                  />

                  {/* Middle: Empire Name + HOT / Champion / Live War Badges */}
                  <div className="flex-1 min-w-0 flex flex-col justify-center gap-0.5">
                    <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                      <h3 className="font-display text-[15px] font-bold text-white truncate">
                        {plot.empireName}
                      </h3>
                      {isChampion && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#facc15]/20 border border-[#facc15]/40 text-[#facc15] font-mono text-[9.5px] font-extrabold leading-none shrink-0">
                          <Crown className="w-2.5 h-2.5 fill-[#facc15]" />
                          <span>🏆 War Champion: +0.5% Fee Boost (12h)</span>
                        </span>
                      )}
                      {isInActiveWar && (
                        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-[#4ade80]/15 text-[#4ade80] font-mono text-[10px] font-extrabold leading-none shrink-0">
                          <Swords className="w-2.5 h-2.5" />
                          <span>WAR</span>
                        </span>
                      )}
                      {isHot && !isChampion && !isInActiveWar && (
                        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-orange-500/20 text-[#fb923c] font-mono text-[10px] font-extrabold leading-none shrink-0">
                          <Flame className="w-2.5 h-2.5 fill-[#fb923c]" />
                          <span>HOT</span>
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 font-mono text-[11px] text-slate-400 truncate tabular-nums">
                      <WarriorAvatar
                        seed={plot.creatorWallet || plot.ownerWallet}
                        size={16}
                        shape="circle"
                      />
                      <span className="text-slate-300 font-semibold">${plot.ticker}</span>
                      <span aria-hidden="true">·</span>
                      <span>Curve {bondingPct}%</span>
                      <span aria-hidden="true">·</span>
                      <span>{tradesCount} trades</span>
                      {userHolding > 0.001 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-[#4ade80] font-bold">
                            You {formatShares(userHolding)}
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Right: Bold White Market Cap + Green Percentage Badge */}
                  <div className="shrink-0 flex flex-col items-end justify-center gap-1 text-right">
                    <span
                      className={`font-display text-[15px] font-extrabold tabular-nums leading-none transition-colors ${mcFlashTextClass}`}
                    >
                      {formatCompactUsdt(marketCap)}
                    </span>
                    <span
                      className={`inline-flex items-center px-2 py-0.5 rounded-md font-mono text-[11px] font-extrabold tabular-nums leading-none transition-all ${
                        tradeFlashSide === 'buy'
                          ? 'bg-[#4ade80] text-black'
                          : tradeFlashSide === 'sell'
                            ? 'bg-[#f87171] text-black'
                            : isPumping
                              ? 'bg-[#4ade80]/15 text-[#4ade80]'
                              : 'bg-[#f87171]/15 text-[#f87171]'
                      }`}
                    >
                      {isPumping ? '+' : ''}
                      {changePct.toFixed(1)}%
                    </span>
                  </div>
                </div>

                {/* Compact Bonding Curve % Progress Bar */}
                <div className="h-1.5 w-full rounded-full bg-black border border-white/[0.06] overflow-hidden">
                  <div
                    className={`h-full transition-all duration-300 ${
                      tradeFlashSide === 'sell' ? 'bg-[#f87171]' : 'bg-[#4ade80]'
                    }`}
                    style={{ width: `${Math.max(2, bondingPct)}%` }}
                  />
                </div>

                {/* Verified Smart Contract + Compact Challenge Action Row on Every Empire Card */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-white/[0.05]">
                  <div className="flex items-center gap-2 min-w-0 flex-wrap">
                    <ContractVerifiedBadge compact />
                    <span className="font-mono text-[10px] text-slate-500">
                      {isChampion ? '👑 0.5% War Winner' : '0.3% Creator Reward'}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onChallengeEmpire(plot);
                    }}
                    className="min-h-[26px] px-2.5 rounded-lg bg-[#facc15]/10 hover:bg-[#facc15]/20 border border-[#facc15]/35 font-mono text-[10px] font-bold text-[#facc15] inline-flex items-center gap-1 transition-colors active:scale-95 shrink-0"
                  >
                    <Swords className="w-3 h-3" />
                    <span>Challenge to 12H War</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Quiet footer note */}
      <div className="text-center font-mono text-[11px] text-slate-600 pt-1">
        0.3% Creator Reward (0.5% War Winner boost) · Verified Smart Contract: Ew2J...FiDa (Devnet Verified)
      </div>
    </section>
  );
};
