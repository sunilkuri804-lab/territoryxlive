import React, { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowDownToLine,
  Coins,
  Crown,
  Flame,
  Loader2,
  Medal,
  Swords,
  Trophy,
} from 'lucide-react';
import {
  BASE_FLOOR_PRICE_USDT,
  BONDING_CURVE_CAP_SHARES,
  MIN_SOL_FOR_GAS,
  TOTAL_PLOT_SUPPLY,
} from '../config/constants';
import { ActivityEvent, Plot, UserHolding, WalletState } from '../types/territory';
import { EmpireWar } from '../types/war';
import {
  formatCompactUsdt,
  formatShares,
  formatUsdt,
  shortenAddress,
} from '../utils/bondingCurve';
import { getWinnerEmpireWarVolume } from '../utils/warFeeRules';
import { getWarriorGamerTag } from '../utils/warriorIdentity';
import { EmpireAvatar } from './EmpireAvatar';
import { WarriorAvatar } from './WarriorAvatar';

type TrophyTab = 'ranking' | 'reward';
type LeaderboardRange = '1D' | '1W' | '1M' | 'All';

interface TrophyLeaderboardViewProps {
  plots: Plot[];
  activities: ActivityEvent[];
  wallet: WalletState;
  holdings: Record<string, UserHolding>;
  wars?: EmpireWar[];
  solUsdPrice?: number | null;
  onSelectPlot: (plot: Plot, initialTab?: 'buy' | 'sell') => void;
  onWithdrawSol?: (
    toAddress: string,
    amountSol: number
  ) => Promise<{ ok: boolean; txSignature?: string; error?: string }>;
  onOpenWalletAction?: (action: 'deposit' | 'receive') => void;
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
  wars = [],
  solUsdPrice = null,
  onSelectPlot,
  onWithdrawSol,
  onOpenWalletAction,
}) => {
  const [activeTab, setActiveTab] = useState<TrophyTab>('ranking');
  const [range, setRange] = useState<LeaderboardRange>('1D');
  const [showClaimForm, setShowClaimForm] = useState(false);
  const [rewardTo, setRewardTo] = useState('');
  const [rewardAmtSol, setRewardAmtSol] = useState('');
  const [claiming, setClaiming] = useState(false);
  const [claimMsg, setClaimMsg] = useState<string | null>(null);
  const [claimTone, setClaimTone] = useState<'success' | 'error'>('success');

  const {
    totalArenaPoolUsdt,
    periodVolumeUsdt,
    periodTradesCount,
    rankedStandings,
    topWarriors,
  } = useMemo(() => {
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
    const volumeByWarrior = new Map<string, { trades: number; volume: number }>();
    let totalVol = 0;
    let totalTrades = 0;

    for (const act of activities) {
      if (act.type !== 'BUY' && act.type !== 'SELL') continue;
      if (windowStart !== null && act.timestamp < windowStart) continue;
      const amt = act.usdtAmount || 0;
      totalVol += amt;
      totalTrades += 1;

      const empKey = act.empireId || act.ticker || '';
      if (empKey) {
        const prev = tradesByEmpire.get(empKey) ?? { count: 0, volume: 0 };
        tradesByEmpire.set(empKey, {
          count: prev.count + 1,
          volume: prev.volume + amt,
        });
      }

      if (act.actorWallet) {
        const prevW = volumeByWarrior.get(act.actorWallet) ?? { trades: 0, volume: 0 };
        volumeByWarrior.set(act.actorWallet, {
          trades: prevW.trades + 1,
          volume: prevW.volume + amt,
        });
      }
    }

    let mcSum = 0;
    const rows = Array.from(unique.values()).map((plot) => {
      const key = plot.empireId || plot.id;
      const totalSupply = plot.totalSupply || TOTAL_PLOT_SUPPLY;
      const marketCap = plot.currentPrice * totalSupply;
      mcSum += marketCap;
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

    const warriors = Array.from(volumeByWarrior.entries())
      .map(([address, stats]) => ({
        address,
        trades: stats.trades,
        volume: stats.volume,
      }))
      .sort((a, b) => b.volume - a.volume)
      .slice(0, 10)
      .map((w, idx) => ({ ...w, rank: idx + 1 }));

    return {
      totalArenaPoolUsdt: mcSum,
      periodVolumeUsdt: totalVol,
      periodTradesCount: totalTrades,
      rankedStandings: rows.map((item, idx) => ({ ...item, rank: idx + 1 })),
      topWarriors: warriors,
    };
  }, [plots, activities, range]);

  const myEarnings = useMemo(() => {
    const addr = (wallet.address ?? '').trim();
    if (!addr) {
      return {
        createdEmpires: [] as Plot[],
        creatorRewardsUsd: 0,
        wonWarsCount: 0,
        warVictoryRewardsUsd: 0,
      };
    }

    const uniqueCreated = new Map<string, Plot>();
    for (const p of plots) {
      if (!p.claimed) continue;
      const creator = (p.creatorWallet || p.ownerWallet || '').trim();
      if (creator === addr) {
        const key = p.empireId || p.id;
        if (!uniqueCreated.has(key)) uniqueCreated.set(key, p);
      }
    }
    const createdEmpires = Array.from(uniqueCreated.values());
    const myCreatedIds = new Set(createdEmpires.map((p) => p.empireId || p.id));

    const creatorRewardsUsd = createdEmpires.reduce(
      (sum, p) => sum + (p.creatorRewardsEarned ?? 0),
      0
    );

    let wonWarsCount = 0;
    let warVictoryRewardsUsd = 0;
    for (const war of wars) {
      if ((war.status === 'settled' || war.status === 'ended') && war.winnerId) {
        if (myCreatedIds.has(war.winnerId)) {
          wonWarsCount += 1;
          warVictoryRewardsUsd += getWinnerEmpireWarVolume(war) * 0.005;
        }
      }
    }

    return {
      createdEmpires,
      creatorRewardsUsd,
      wonWarsCount,
      warVictoryRewardsUsd,
    };
  }, [plots, wars, wallet.address]);

  const hasLiveSolPrice = Boolean(solUsdPrice && solUsdPrice > 0);
  const creatorRewardsSol = hasLiveSolPrice
    ? myEarnings.creatorRewardsUsd / (solUsdPrice as number)
    : 0;
  const warVictoryRewardsSol = hasLiveSolPrice
    ? myEarnings.warVictoryRewardsUsd / (solUsdPrice as number)
    : 0;
  const maxWithdrawRewardSol = Math.max(0, (wallet.solBalance ?? 0) - MIN_SOL_FOR_GAS);
  const topThree = rankedStandings.slice(0, 3);

  const handleWithdrawRewards = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onWithdrawSol || claiming) return;
    setClaimMsg(null);
    const to = rewardTo.trim();
    const amt = parseFloat(rewardAmtSol);
    if (to.length < 32) {
      setClaimTone('error');
      setClaimMsg('Enter a valid Solana wallet address.');
      return;
    }
    if (!Number.isFinite(amt) || amt <= 0) {
      setClaimTone('error');
      setClaimMsg('Enter a valid SOL amount.');
      return;
    }
    setClaiming(true);
    const res = await onWithdrawSol(to, amt);
    setClaiming(false);
    if (!res.ok) {
      setClaimTone('error');
      setClaimMsg(res.error || 'Reward withdrawal failed.');
      return;
    }
    setRewardAmtSol('');
    setClaimTone('success');
    setClaimMsg(`Sent ${amt.toFixed(4)} SOL rewards to ${shortenAddress(to)}.`);
  };

  return (
    <section className="w-full flex flex-col gap-4">
      {/* Strictly 2 Top Tabs: Ranking | Reward */}
      <div
        role="tablist"
        aria-label="Trophy screen tabs"
        className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-[#0d0e12] border border-white/[0.08]"
      >
        {(
          [
            { id: 'ranking', label: 'Ranking', Icon: Trophy },
            { id: 'reward', label: 'Reward', Icon: Coins },
          ] as const
        ).map(({ id, label, Icon }) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(id)}
              className={`min-h-[40px] rounded-xl font-display text-sm font-extrabold flex items-center justify-center gap-1.5 transition-all ${
                active
                  ? 'bg-white text-black shadow-sm'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span>{label}</span>
            </button>
          );
        })}
      </div>

      {/* RANKING TAB */}
      {activeTab === 'ranking' && (
        <>
          <div className="flex items-center justify-between gap-3">
            <div className="font-mono text-xs text-slate-400 tabular-nums">
              MC <strong className="text-[#4ade80]">{formatCompactUsdt(totalArenaPoolUsdt)}</strong> ·{' '}
              {range} Vol {formatCompactUsdt(periodVolumeUsdt)} · {periodTradesCount} trades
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
                    className={`min-h-[28px] px-2.5 rounded-full font-mono text-[11px] font-extrabold transition-all whitespace-nowrap ${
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

          {/* Top #1 #2 #3 Empires Podium */}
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

          {/* Top Empires by Market Cap */}
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between px-1">
              <span className="font-display text-sm font-bold text-white">
                Top Empires
              </span>
              <span className="font-mono text-[11px] text-slate-500">
                By Market Cap ({range})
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
                      #{item.rank}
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

          {/* Top Warriors by Volume */}
          <div className="flex flex-col gap-2 pt-1">
            <div className="flex items-center justify-between px-1">
              <span className="font-display text-sm font-bold text-white">
                Top Warriors
              </span>
              <span className="font-mono text-[11px] text-slate-500">
                By Volume ({range})
              </span>
            </div>

            {topWarriors.length === 0 ? (
              <div className="rounded-2xl bg-[#090a0e] border border-white/[0.06] p-5 text-center font-mono text-xs text-slate-400">
                No trader volume recorded for {range} yet.
              </div>
            ) : (
              <div className="flex flex-col gap-1.5">
                {topWarriors.map((warrior) => {
                  const isMe =
                    Boolean(wallet.address) &&
                    warrior.address.trim() === wallet.address?.trim();
                  return (
                    <div
                      key={warrior.address}
                      className={`min-h-[60px] px-3 py-2 rounded-2xl border flex items-center gap-3 ${
                        isMe
                          ? 'bg-[#0e1410] border-[#4ade80]/40'
                          : 'bg-[#090a0e] border-white/[0.06]'
                      }`}
                    >
                      <span
                        className={`w-6 text-center font-mono text-xs font-black tabular-nums shrink-0 ${
                          warrior.rank === 1
                            ? 'text-[#facc15]'
                            : warrior.rank === 2
                              ? 'text-slate-200'
                              : warrior.rank === 3
                                ? 'text-[#fb923c]'
                                : 'text-slate-500'
                        }`}
                      >
                        #{warrior.rank}
                      </span>

                      <WarriorAvatar seed={warrior.address} size={38} shape="circle" />

                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="font-display text-sm font-bold text-white truncate">
                            {getWarriorGamerTag(warrior.address)}
                          </span>
                          {isMe && (
                            <span className="px-1.5 py-0.5 rounded bg-[#4ade80]/15 text-[#4ade80] font-mono text-[10px] font-bold shrink-0">
                              You
                            </span>
                          )}
                        </div>
                        <div className="font-mono text-[11px] text-slate-400 truncate">
                          {shortenAddress(warrior.address)} · {warrior.trades} trade
                          {warrior.trades === 1 ? '' : 's'}
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <div className="font-display text-sm font-extrabold text-[#4ade80] tabular-nums">
                          {formatUsdt(warrior.volume)}
                        </div>
                        <div className="font-mono text-[10px] text-slate-500">volume</div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </>
      )}

      {/* REWARD TAB (Clean Pump.fun Mobile Profile Style — User Earnings Only) */}
      {activeTab === 'reward' && (
        <div className="flex flex-col gap-3">
          {/* Creator Rewards (0.3%) Row */}
          <div className="rounded-2xl bg-[#090a0e] border border-white/[0.08] p-4 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-11 h-11 rounded-2xl bg-[#facc15]/15 border border-[#facc15]/30 flex items-center justify-center shrink-0">
                  <Coins className="w-5 h-5 text-[#facc15]" />
                </div>
                <div className="min-w-0">
                  <div className="font-display text-sm font-extrabold text-white">
                    Creator rewards (0.3%)
                  </div>
                  <div className="font-mono text-xs text-slate-400 mt-0.5 tabular-nums">
                    {formatUsdt(myEarnings.creatorRewardsUsd, 2)} total earned
                    {hasLiveSolPrice && (
                      <span className="text-[#4ade80]">
                        {' '}
                        · {creatorRewardsSol.toFixed(4)} SOL
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {wallet.connected && onWithdrawSol && (
                <button
                  type="button"
                  onClick={() => {
                    setShowClaimForm((prev) => !prev);
                    setClaimMsg(null);
                    if (!rewardAmtSol) {
                      const def = Math.min(creatorRewardsSol, maxWithdrawRewardSol);
                      if (def > 0) setRewardAmtSol(def.toFixed(4));
                    }
                  }}
                  className="min-h-[34px] px-3 rounded-xl bg-[#4ade80] hover:brightness-110 text-black font-display text-xs font-extrabold shrink-0 transition-all active:scale-95"
                >
                  {showClaimForm ? 'Close' : 'Claim'}
                </button>
              )}
            </div>

            {showClaimForm && wallet.connected && onWithdrawSol && (
              <form
                onSubmit={(e) => void handleWithdrawRewards(e)}
                className="rounded-xl bg-black border border-white/[0.08] p-3 flex flex-col gap-2 font-mono text-xs"
              >
                <input
                  type="text"
                  value={rewardTo}
                  onChange={(e) => setRewardTo(e.target.value)}
                  placeholder="Destination Solana wallet address"
                  className="w-full h-9 rounded-lg bg-[#111216] border border-white/[0.12] px-2.5 text-white placeholder:text-slate-500 focus:border-[#4ade80] focus:outline-none"
                />
                <div className="flex gap-2">
                  <input
                    type="number"
                    min="0.0001"
                    step="any"
                    value={rewardAmtSol}
                    onChange={(e) => setRewardAmtSol(e.target.value)}
                    placeholder="Amount (SOL)"
                    className="flex-1 h-9 rounded-lg bg-[#111216] border border-white/[0.12] px-2.5 text-white placeholder:text-slate-500 focus:border-[#4ade80] focus:outline-none tabular-nums"
                  />
                  <button
                    type="button"
                    onClick={() => setRewardAmtSol(maxWithdrawRewardSol.toFixed(4))}
                    className="h-9 px-3 rounded-lg bg-white/10 hover:bg-white/15 text-slate-200 font-bold"
                  >
                    Max
                  </button>
                </div>
                <button
                  type="submit"
                  disabled={claiming}
                  className="h-9 rounded-lg bg-[#facc15] hover:brightness-110 text-black font-extrabold flex items-center justify-center gap-1.5"
                >
                  {claiming ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Sending SOL...</span>
                    </>
                  ) : (
                    <span>Withdraw SOL Rewards</span>
                  )}
                </button>
                {claimMsg && (
                  <div
                    className={`text-[11px] ${
                      claimTone === 'error' ? 'text-rose-300' : 'text-[#4ade80]'
                    }`}
                  >
                    {claimMsg}
                  </div>
                )}
              </form>
            )}
          </div>

          {/* War Victory Rewards (0.5%) Row */}
          <div className="rounded-2xl bg-[#090a0e] border border-white/[0.08] p-4 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-11 h-11 rounded-2xl bg-[#4ade80]/15 border border-[#4ade80]/30 flex items-center justify-center shrink-0">
                <Swords className="w-5 h-5 text-[#4ade80]" />
              </div>
              <div className="min-w-0">
                <div className="font-display text-sm font-extrabold text-white">
                  War Victory rewards (0.5%)
                </div>
                <div className="font-mono text-xs text-slate-400 mt-0.5 tabular-nums">
                  {formatUsdt(myEarnings.warVictoryRewardsUsd, 2)} total earned
                  {hasLiveSolPrice && warVictoryRewardsSol > 0 && (
                    <span className="text-[#4ade80]">
                      {' '}
                      · {warVictoryRewardsSol.toFixed(4)} SOL
                    </span>
                  )}
                </div>
                <div className="font-mono text-[10px] text-slate-500 mt-0.5">
                  {myEarnings.wonWarsCount} battle{myEarnings.wonWarsCount === 1 ? '' : 's'} won · 0.5% of winning Empire&apos;s 12H volume
                </div>
              </div>
            </div>
          </div>

          {!wallet.connected && (
            <div className="rounded-2xl bg-[#090a0e] border border-white/[0.06] p-4 text-center font-mono text-xs text-slate-400">
              Sign in to view and withdraw your Creator and War Victory rewards.
            </div>
          )}

          {/* Clean Green Deposit & Dark Receive Buttons at Bottom */}
          <div className="grid grid-cols-2 gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => onOpenWalletAction?.('deposit')}
              className="h-12 rounded-2xl bg-[#4ade80] hover:brightness-110 text-black font-display font-extrabold text-sm flex items-center justify-center gap-2 transition-all active:scale-95"
            >
              <ArrowDownToLine className="w-4 h-4 stroke-[2.5]" />
              <span>Deposit</span>
            </button>

            <button
              type="button"
              onClick={() => onOpenWalletAction?.('receive')}
              className="h-12 rounded-2xl bg-[#14161c] hover:bg-[#1b1e26] border border-white/[0.12] text-white font-display font-extrabold text-sm flex items-center justify-center gap-2 transition-all active:scale-95"
            >
              <ArrowDownLeft className="w-4 h-4 stroke-[2.4]" />
              <span>Receive</span>
            </button>
          </div>
        </div>
      )}
    </section>
  );
};
