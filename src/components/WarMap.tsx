import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Crown, Plus, Search, Swords, X } from 'lucide-react';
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
import { getWarriorGamerTag } from '../utils/warriorIdentity';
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
    return [...empireRows].sort((a, b) => {
      const scoreA = (a.plot.volume24hUsdt || 0) * 1.5 + a.marketCap * 0.25 + Math.max(0, a.changePct) * 10;
      const scoreB = (b.plot.volume24hUsdt || 0) * 1.5 + b.marketCap * 0.25 + Math.max(0, b.changePct) * 10;
      if (scoreB !== scoreA) return scoreB - scoreA;
      return b.marketCap - a.marketCap;
    })[0];
  }, [empireRows]);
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
    <section className="w-full flex flex-col gap-3.5">
      {/* Classic 2024 Pump.fun Live Ticker */}
      <LiveTicker events={activities} plots={plots} onSelectPlot={onSelectPlot} />

      {/* Prominent Classic 2024 Pump.fun [ + Start a New Empire ] Button */}
      <div className="flex justify-center pt-0.5">
        <button
          type="button"
          onClick={onOpenMintPicker}
          className="w-full sm:w-auto min-h-[46px] px-7 rounded-xl bg-[#4ade80] hover:brightness-110 text-black font-display text-base font-black tracking-tight flex items-center justify-center gap-2 transition-all active:scale-[0.98]"
        >
          <Plus className="w-5 h-5 stroke-[2.8]" />
          <span>Start a New Empire</span>
        </button>
      </div>

      {/* Minimal Sub-Tabs Row */}
      <div className="flex items-center justify-center sm:justify-start gap-6 border-b border-white/[0.08] overflow-x-auto no-scrollbar">
        {(
          [
            { id: 'arena', label: 'Board' },
            {
              id: 'wars',
              label: pendingInboxCount > 0 ? `Wars (${pendingInboxCount})` : 'Wars',
            },
            { id: 'following', label: 'Following' },
            { id: 'top', label: 'Top' },
          ] as const
        ).map((tab) => {
          const active = activeSubTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onChangeSubTab(tab.id)}
              className={`relative pb-2.5 pt-1 font-display text-sm font-bold whitespace-nowrap transition-colors ${
                active ? 'text-white' : 'text-slate-500 hover:text-slate-300'
              }`}
            >
              <span>{tab.label}</span>
              {active && (
                <span className="absolute left-0 right-0 bottom-0 h-[2px] rounded-full bg-[#4ade80]" />
              )}
            </button>
          );
        })}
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

      {/* Classic 2024 Pump.fun King of the Hill (Top Empire) Card */}
      {activeSubTab !== 'wars' && kingEmpire && !isSearchOpen && !searchQuery.trim() && activeSubTab !== 'following' && (
        <div className="flex flex-col items-center gap-2">
          <div className="inline-flex items-center gap-1.5 font-mono text-xs font-extrabold uppercase tracking-wider text-[#facc15]">
            <Crown className="w-3.5 h-3.5 fill-[#facc15]" />
            <span>King of the Hill</span>
          </div>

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
            className="w-full max-w-md p-3 rounded-xl bg-[#101218] hover:bg-[#151821] border border-white/[0.12] hover:border-[#4ade80]/60 flex items-center gap-3.5 cursor-pointer transition-colors"
          >
            <EmpireAvatar
              name={kingEmpire.plot.empireName}
              ticker={kingEmpire.plot.ticker}
              color={kingEmpire.plot.color}
              logoUrl={kingEmpire.plot.logoUrl}
              iconId={kingEmpire.plot.iconId}
              size="row54"
              shape="square"
            />

            <div className="flex-1 min-w-0 flex flex-col gap-1">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="font-display text-sm font-extrabold text-white truncate">
                  {kingEmpire.plot.empireName}
                </span>
                <span className="font-mono text-xs text-slate-400 shrink-0">
                  (${kingEmpire.plot.ticker})
                </span>
              </div>

              <div className="flex items-center gap-1.5 font-mono text-[11px] text-slate-400 truncate">
                <WarriorAvatar
                  seed={kingEmpire.plot.creatorWallet || kingEmpire.plot.ownerWallet}
                  size={16}
                  shape="circle"
                />
                <span>
                  created by{' '}
                  <span className="text-sky-300 font-semibold">
                    {getWarriorGamerTag(kingEmpire.plot.creatorWallet || kingEmpire.plot.ownerWallet)}
                  </span>
                </span>
              </div>

              <div className="flex items-center justify-between font-mono text-[11px] tabular-nums">
                <span className="text-[#4ade80] font-bold">
                  market cap: {formatCompactUsdt(kingEmpire.marketCap)}
                </span>
                <span className="text-slate-400">{kingEmpire.bondingPct}%</span>
              </div>

              <div className="h-1.5 w-full rounded-full bg-black border border-white/[0.06] overflow-hidden">
                <div
                  className="h-full bg-[#4ade80] transition-all duration-300"
                  style={{ width: `${Math.max(3, kingEmpire.bondingPct)}%` }}
                />
              </div>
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

      {/* Fast Classic 2024 Pump.fun Empire Cards Grid */}
      {activeSubTab !== 'wars' && filteredRows.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {filteredRows.map(({ plot, key, marketCap, bondingPct, tradesCount }) => {
            const isSelected = selectedPlotId === plot.id;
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
                    ? 'border-[#4ade80]/70 bg-[#12151d]'
                    : 'border-white/[0.08] hover:border-white/[0.22] hover:bg-[#11131a]';

            const mcFlashTextClass =
              tradeFlashSide === 'buy'
                ? 'animate-text-flash-green text-[#4ade80]'
                : tradeFlashSide === 'sell'
                  ? 'animate-text-flash-red text-[#f87171]'
                  : 'text-[#4ade80]';

            const creatorAddr = plot.creatorWallet || plot.ownerWallet;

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
                style={{ contentVisibility: 'auto', containIntrinsicSize: '104px' }}
                className={`p-3 rounded-xl bg-[#0c0d12] border flex items-start gap-3 cursor-pointer transition-colors active:scale-[0.99] ${flashClass}`}
              >
                <EmpireAvatar
                  name={plot.empireName}
                  ticker={plot.ticker}
                  color={plot.color}
                  logoUrl={plot.logoUrl}
                  iconId={plot.iconId}
                  size="row54"
                  shape="square"
                />

                <div className="flex-1 min-w-0 flex flex-col gap-1">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <h3 className="font-display text-sm font-bold text-white truncate">
                      {plot.empireName}
                    </h3>
                    <span className="font-mono text-[11px] text-slate-400 shrink-0">
                      (${plot.ticker})
                    </span>
                    {isChampion && (
                      <Crown className="w-3 h-3 text-[#facc15] fill-[#facc15] shrink-0" />
                    )}
                    {isInActiveWar && !isChampion && (
                      <Swords className="w-3 h-3 text-[#4ade80] shrink-0" />
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 font-mono text-[11px] text-slate-400 truncate">
                    <WarriorAvatar seed={creatorAddr} size={15} shape="circle" />
                    <span className="truncate">
                      by <span className="text-sky-300">{getWarriorGamerTag(creatorAddr)}</span>
                    </span>
                    {tradesCount > 0 && <span className="shrink-0">· {tradesCount}t</span>}
                  </div>

                  <div className="flex items-center justify-between gap-2 font-mono text-[11px] tabular-nums">
                    <span className={`font-bold transition-colors ${mcFlashTextClass}`}>
                      MC: {formatCompactUsdt(marketCap)}
                    </span>
                    <span className="text-slate-400 shrink-0">
                      {userHolding > 0.001
                        ? `${formatShares(userHolding)} held`
                        : `${bondingPct}%`}
                    </span>
                  </div>

                  <div className="h-1.5 w-full rounded-full bg-black border border-white/[0.06] overflow-hidden">
                    <div
                      className={`h-full transition-all duration-300 ${
                        tradeFlashSide === 'sell' ? 'bg-[#f87171]' : 'bg-[#4ade80]'
                      }`}
                      style={{ width: `${Math.max(2, bondingPct)}%` }}
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Quiet footer note */}
      <div className="text-center font-mono text-[11px] text-slate-600 pt-1">
        1% Trade Fee (0.7% Admin / 0.3% Creator) · 12H War Winner: 0.5% of winning Empire vol
      </div>
    </section>
  );
};
