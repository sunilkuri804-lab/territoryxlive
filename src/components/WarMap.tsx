import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Crown,
  Heart,
  Plus,
  Search,
  Sparkles,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import {
  ADMIN_PHANTOM_WALLET,
  BONDING_CURVE_CAP_SHARES,
  GRADUATION_MC_USDT,
  TOTAL_PLOT_SUPPLY,
} from '../config/constants';
import { ActivityEvent, Plot, UserHolding, WalletState } from '../types/territory';
import {
  formatCompactUsdt,
  formatSharePrice,
  formatShares,
  formatUsdt,
  shortenAddress,
} from '../utils/bondingCurve';
import { EmpireAvatar } from './EmpireAvatar';

type SocialSubTab = 'arena' | 'following' | 'top';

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

const LIKES_STORAGE_KEY = 'territoryx_liked_empires_v1';
const FOLLOWS_STORAGE_KEY = 'territoryx_followed_creators_v1';

function getGainPct(plot: Plot): number {
  const hist = plot.priceHistory;
  if (!hist || hist.length < 2) return 0;
  const first = hist[0].price;
  const latest = hist[hist.length - 1].price;
  if (first <= 0) return 0;
  return ((latest - first) / first) * 100;
}

function formatSocialTimeAgo(timestamp?: number): string {
  if (!timestamp) return 'now';
  const sec = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (sec < 30) return 'now';
  if (sec < 60) return `${sec}s`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h`;
  return `${Math.floor(hr / 24)}d`;
}

function loadStringArray(key: string): string[] {
  try {
    const raw = localStorage.getItem(key);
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
  onSelectPlot,
  onOpenMintPicker,
  recentTradeFlash,
  wallet,
  holdings,
}) => {
  const [activeSubTab, setActiveSubTab] = useState<SocialSubTab>('arena');
  const [searchQuery, setSearchQuery] = useState('');
  const [likedIds, setLikedIds] = useState<string[]>(() => loadStringArray(LIKES_STORAGE_KEY));
  const [followedCreators, setFollowedCreators] = useState<string[]>(() =>
    loadStringArray(FOLLOWS_STORAGE_KEY)
  );

  useEffect(() => {
    try {
      localStorage.setItem(LIKES_STORAGE_KEY, JSON.stringify(likedIds));
    } catch {
      // ignore
    }
  }, [likedIds]);

  useEffect(() => {
    try {
      localStorage.setItem(FOLLOWS_STORAGE_KEY, JSON.stringify(followedCreators));
    } catch {
      // ignore
    }
  }, [followedCreators]);

  const likedSet = useMemo(() => new Set(likedIds), [likedIds]);
  const followedSet = useMemo(() => new Set(followedCreators), [followedCreators]);

  const toggleLike = (empireKey: string) => {
    setLikedIds((prev) =>
      prev.includes(empireKey) ? prev.filter((id) => id !== empireKey) : [...prev, empireKey]
    );
  };

  const toggleFollow = (creatorWallet: string) => {
    if (!creatorWallet) return;
    setFollowedCreators((prev) =>
      prev.includes(creatorWallet)
        ? prev.filter((w) => w !== creatorWallet)
        : [...prev, creatorWallet]
    );
  };

  // Real trades count & latest real trade summary per Empire
  const { tradesCountByEmpire, latestTradeByEmpire } = useMemo(() => {
    const counts = new Map<string, number>();
    const latest = new Map<string, ActivityEvent>();
    for (const act of activities) {
      if (act.type !== 'BUY' && act.type !== 'SELL') continue;
      const key = act.empireId || act.ticker || '';
      if (!key) continue;
      counts.set(key, (counts.get(key) ?? 0) + 1);
      if (!latest.has(key)) {
        latest.set(key, act);
      }
    }
    return { tradesCountByEmpire: counts, latestTradeByEmpire: latest };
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
        const latestTrade =
          latestTradeByEmpire.get(key) ?? latestTradeByEmpire.get(plot.ticker) ?? null;
        return {
          plot,
          key,
          changePct,
          marketCap,
          bondingPct,
          tradesCount,
          latestTrade,
        };
      })
      .sort((a, b) => b.marketCap - a.marketCap)
      .map((item, idx) => ({ ...item, rank: idx + 1 }));
  }, [plots, tradesCountByEmpire, latestTradeByEmpire]);

  // #1 King of the Empire spotlight
  const kingEmpire = empireCards[0] ?? null;

  // Filter & Sort by Sub-Tab + Search
  const filteredCards = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    let list = empireCards;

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
  }, [empireCards, activeSubTab, searchQuery, followedSet, wallet.address, holdings]);

  return (
    <section className="w-full flex flex-col gap-5">
      {/* CLEAN UNDERLINE SUB-TABS: Arena | Following | Top Empires + Search */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/[0.08]">
        <div className="flex items-center gap-6 overflow-x-auto no-scrollbar">
          {(
            [
              { id: 'arena', label: 'Arena' },
              { id: 'following', label: 'Following' },
              { id: 'top', label: 'Top Empires' },
            ] as const
          ).map((tab) => {
            const active = activeSubTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveSubTab(tab.id)}
                className={`relative pb-3 pt-1 font-display text-sm sm:text-base font-bold whitespace-nowrap transition-colors ${
                  active ? 'text-white' : 'text-slate-500 hover:text-slate-300'
                }`}
              >
                <span>{tab.label}</span>
                {active && (
                  <span className="absolute left-0 right-0 bottom-0 h-[2.5px] rounded-full bg-[#4ade80] shadow-[0_0_12px_rgba(74,222,128,0.8)]" />
                )}
              </button>
            );
          })}
        </div>

        {/* Sleek Search Bar */}
        <div className="pb-2.5 sm:pb-2 w-full sm:w-64">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search empire or $ticker..."
              className="w-full h-9 rounded-full bg-[#0d0e12] border border-white/[0.08] focus:border-[#4ade80]/70 focus:outline-none pl-8 pr-8 text-xs text-white placeholder:text-slate-500"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* SPOTLIGHT & LAUNCH PROMO CARD: 👑 KING OF THE EMPIRE + [+ Create Empire] */}
      <div className="grid grid-cols-1 lg:grid-cols-[1.5fr_0.9fr] gap-3.5">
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
            className="rounded-3xl bg-[#0d0e12] border border-[#facc15]/40 hover:border-[#facc15]/80 p-4 flex items-center gap-3.5 cursor-pointer transition-all hover:bg-[#111319] shadow-[0_0_32px_rgba(250,204,21,0.08)]"
          >
            <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl overflow-hidden shrink-0 border border-[#facc15]/50 bg-black">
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

            <div className="flex-1 min-w-0 flex flex-col gap-1">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-extrabold tracking-wider text-[#facc15]">
                  <Crown className="w-3.5 h-3.5 fill-[#facc15]" />
                  <span>KING OF THE EMPIRE</span>
                </span>
                <span className="px-2 py-0.5 rounded-full bg-[#4ade80]/15 border border-[#4ade80]/30 font-mono text-[11px] font-extrabold text-[#4ade80] tabular-nums">
                  $MC {formatCompactUsdt(kingEmpire.marketCap)}
                </span>
              </div>

              <div className="flex items-baseline gap-2 truncate">
                <span className="font-display text-base sm:text-lg font-extrabold text-white truncate">
                  {kingEmpire.plot.empireName}
                </span>
                <span className="font-mono text-xs font-bold text-slate-400">
                  ${kingEmpire.plot.ticker}
                </span>
              </div>

              <div className="flex items-center gap-3 font-mono text-[11px] text-slate-400 tabular-nums">
                <span>
                  by {shortenAddress(kingEmpire.plot.creatorWallet || kingEmpire.plot.ownerWallet)}
                </span>
                <span>·</span>
                <span>{kingEmpire.tradesCount} trades</span>
              </div>

              <div className="mt-1 h-1.5 w-full rounded-full bg-black border border-white/[0.06] overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#facc15] to-[#4ade80]"
                  style={{ width: `${Math.max(4, kingEmpire.bondingPct)}%` }}
                />
              </div>
            </div>
          </div>
        ) : (
          <div className="rounded-3xl bg-[#0d0e12] border border-white/[0.08] p-4 flex items-center justify-center text-xs font-mono text-slate-400">
            No Empires launched yet. Be the first King of the Empire!
          </div>
        )}

        {/* [+ Create Empire] Promo CTA Card */}
        <div className="rounded-3xl bg-gradient-to-br from-[#0f1712] via-[#0b0d0e] to-[#0a0b0e] border border-[#4ade80]/30 p-4 flex flex-col justify-between gap-3">
          <div>
            <div className="flex items-center gap-1.5 font-mono text-[10px] font-extrabold text-[#4ade80] uppercase tracking-wider">
              <Sparkles className="w-3.5 h-3.5" />
              <span>$0 Fair Launch · 1B Supply</span>
            </div>
            <h2 className="font-display text-base sm:text-lg font-extrabold text-white mt-1 leading-snug">
              Launch your own Empire &amp; earn 0.3% on every trade
            </h2>
          </div>

          <button
            type="button"
            onClick={onOpenMintPicker}
            className="w-full min-h-[42px] px-4 rounded-full bg-[#4ade80] hover:brightness-110 text-black font-display font-extrabold text-sm flex items-center justify-center gap-1.5 shadow-[0_0_24px_rgba(74,222,128,0.28)] transition-all active:scale-95"
          >
            <Plus className="w-4 h-4 stroke-[2.8]" />
            <span>[+ Create Empire]</span>
          </button>
        </div>
      </div>

      {/* Empty Following / Search State */}
      {filteredCards.length === 0 && (
        <div className="rounded-3xl bg-[#0d0e12] border border-white/[0.08] p-8 text-center flex flex-col items-center gap-3">
          <p className="text-xs sm:text-sm text-slate-400 font-mono max-w-md">
            {activeSubTab === 'following'
              ? 'You are not following any Empire creators yet. Tap Follow on any card in the Arena or buy an Empire to track it here.'
              : 'No Empires match your search.'}
          </p>
          <button
            type="button"
            onClick={() => {
              setActiveSubTab('arena');
              setSearchQuery('');
            }}
            className="px-5 py-2 rounded-full bg-white text-black font-display text-xs font-extrabold"
          >
            Explore Arena
          </button>
        </div>
      )}

      {/* SOCIAL-TRADING FEED POSTS (X / Pump.fun Mobile App Style) */}
      {filteredCards.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
          {filteredCards.map(
            ({ plot, key, rank, changePct, marketCap, bondingPct, tradesCount, latestTrade }) => {
              const isPumping = changePct >= 0;
              const isSelected = selectedPlotId === plot.id;
              const creatorWallet = plot.creatorWallet || plot.ownerWallet || ADMIN_PHANTOM_WALLET;
              const isGenesisAdminCreator = creatorWallet === ADMIN_PHANTOM_WALLET;
              const creatorHandle = isGenesisAdminCreator
                ? '@TerritoryX'
                : `@${creatorWallet.slice(0, 4)}..${creatorWallet.slice(-4)}`;
              const postTime = formatSocialTimeAgo(plot.lastTradedAt ?? plot.createdAt);
              const isLiked = likedSet.has(key);
              const likeCount = (tradesCount > 0 ? Math.min(9, tradesCount) : 0) + (isLiked ? 1 : 0);
              const isFollowing = followedSet.has(creatorWallet);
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
                      ? 'border-[#4ade80]/70'
                      : 'border-white/[0.08] hover:border-white/[0.16]';

              const pitchCopy = latestTrade
                ? `${latestTrade.type === 'BUY' ? '🟢 Buy' : '🔴 Sell'}: ${latestTrade.summary} · Bonding curve ${bondingPct}% filled.`
                : `Live on the 1B bonding curve · Plot ${plot.coord} · Creators earn 0.3% SPL-USDT on every trade.`;

              return (
                <article
                  key={`${plot.id}-${tradeFlashSide ? recentTradeFlash?.nonce : 'base'}`}
                  className={`rounded-3xl bg-[#0a0b0e] border p-4 flex flex-col gap-3 transition-all ${shakeAnimClass}`}
                >
                  {/* 1. Social Header: Creator Avatar + Handle + Timestamp + Follow Toggle */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <button
                        type="button"
                        onClick={() => onSelectPlot(plot, 'buy')}
                        className="w-9 h-9 rounded-full overflow-hidden border border-white/[0.12] bg-black shrink-0"
                      >
                        <EmpireAvatar
                          name={plot.empireName}
                          ticker={plot.ticker}
                          color={plot.color}
                          logoUrl={plot.logoUrl}
                          iconId={plot.iconId}
                          size="full"
                          shape="circle"
                        />
                      </button>

                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-display text-xs sm:text-sm font-bold text-white truncate">
                            {creatorHandle}
                          </span>
                          {rank === 1 && (
                            <Crown className="w-3.5 h-3.5 text-[#facc15] fill-[#facc15] shrink-0" />
                          )}
                          <span className="font-mono text-[11px] text-slate-500">
                            · {postTime}
                          </span>
                        </div>
                        <div className="font-mono text-[10px] text-slate-500">
                          Rank #{rank} · Plot {plot.coord}
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => toggleFollow(creatorWallet)}
                      className={`min-h-[32px] px-3 rounded-full font-mono text-[11px] font-bold flex items-center gap-1 transition-all active:scale-95 shrink-0 ${
                        isFollowing
                          ? 'bg-white/10 text-white border border-white/20'
                          : 'bg-white text-black hover:bg-slate-200'
                      }`}
                    >
                      {isFollowing ? (
                        <>
                          <UserCheck className="w-3 h-3" />
                          <span>Following</span>
                        </>
                      ) : (
                        <>
                          <UserPlus className="w-3 h-3" />
                          <span>Follow</span>
                        </>
                      )}
                    </button>
                  </div>

                  {/* 2. Social Callout Copy */}
                  <p className="text-xs sm:text-[13px] text-slate-300 leading-relaxed">
                    {pitchCopy}
                  </p>

                  {/* 3. Embedded Rounded Dark Empire Market Cap Card (Tap -> Full-Screen Trade Page) */}
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => onSelectPlot(plot, 'buy')}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onSelectPlot(plot, 'buy');
                      }
                    }}
                    className="rounded-2xl bg-[#111216] hover:bg-[#16181e] border border-white/[0.08] p-3 flex items-center gap-3 cursor-pointer transition-colors"
                  >
                    <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-xl overflow-hidden shrink-0 bg-black border border-white/[0.08]">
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

                    <div className="flex-1 min-w-0 flex flex-col gap-1">
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0 flex items-baseline gap-1.5">
                          <h3 className="font-display font-extrabold text-sm sm:text-base text-white truncate">
                            {plot.empireName}
                          </h3>
                          <span className="font-mono text-[11px] font-bold text-slate-400 shrink-0">
                            ${plot.ticker}
                          </span>
                        </div>

                        {/* Crisp $MC Badge */}
                        <span className="px-2 py-0.5 rounded-full bg-[#4ade80]/15 border border-[#4ade80]/30 font-mono text-[11px] font-extrabold text-[#4ade80] tabular-nums shrink-0">
                          $MC {formatCompactUsdt(marketCap)}
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-2 font-mono text-xs tabular-nums">
                        <span className="text-white font-bold">
                          {formatSharePrice(plot.currentPrice)}
                        </span>
                        <span
                          className={`font-bold ${
                            isPumping ? 'text-[#4ade80]' : 'text-[#f87171]'
                          }`}
                        >
                          {isPumping ? '+' : ''}
                          {changePct.toFixed(1)}%
                        </span>
                      </div>

                      {/* Thin Bonding Curve Progress Bar */}
                      <div className="flex items-center gap-2 mt-0.5">
                        <div className="flex-1 h-1.5 rounded-full bg-black overflow-hidden">
                          <div
                            className="h-full rounded-full bg-[#4ade80] transition-all duration-300"
                            style={{ width: `${Math.max(3, bondingPct)}%` }}
                          />
                        </div>
                        <span className="font-mono text-[10px] text-slate-400 tabular-nums">
                          {bondingPct}%
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* 4. Bottom Engagement Bar */}
                  <div className="flex items-center justify-between gap-2 pt-0.5">
                    <div className="flex items-center gap-4 font-mono text-xs text-slate-400">
                      <button
                        type="button"
                        onClick={() => toggleLike(key)}
                        aria-label={`Like ${plot.empireName}`}
                        className={`min-h-[34px] flex items-center gap-1.5 transition-colors ${
                          isLiked ? 'text-[#f87171]' : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        <Heart className={`w-4 h-4 ${isLiked ? 'fill-[#f87171]' : ''}`} />
                        <span className="tabular-nums">{likeCount}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => onSelectPlot(plot, 'buy')}
                        className="min-h-[34px] flex items-center gap-1.5 text-slate-400 hover:text-white transition-colors"
                      >
                        <Activity className="w-3.5 h-3.5 text-[#4ade80]" />
                        <span className="tabular-nums">{tradesCount}</span>
                      </button>

                      <span className="hidden sm:inline text-[11px] text-slate-500 tabular-nums">
                        Pool {formatUsdt(plot.liquidityPoolUsdt)}
                      </span>

                      {userHolding > 0.001 && (
                        <span className="text-[11px] font-bold text-[#4ade80] tabular-nums">
                          You: {formatShares(userHolding)}
                        </span>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => onSelectPlot(plot, 'buy')}
                      className="min-h-[34px] px-4 rounded-full bg-[#4ade80] hover:brightness-110 text-black font-display font-extrabold text-xs transition-all active:scale-95 shrink-0"
                    >
                      Buy
                    </button>
                  </div>
                </article>
              );
            }
          )}
        </div>
      )}

      {/* Subtle graduation footer note */}
      <div className="text-center font-mono text-[11px] text-slate-600 pt-1">
        0.3% Creator Reward on every Buy &amp; Sell · Curve graduates at{' '}
        {formatCompactUsdt(GRADUATION_MC_USDT)} MC
      </div>
    </section>
  );
};
