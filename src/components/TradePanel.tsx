import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Activity,
  ArrowDownRight,
  ArrowLeft,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Crown,
  ExternalLink,
  Flame,
  LogIn,
  ShieldAlert,
  ShieldCheck,
  Users,
  Wallet,
} from 'lucide-react';
import {
  ADMIN_FEE_PCT,
  ADMIN_PHANTOM_WALLET,
  BASE_FLOOR_PRICE_USDT,
  CREATOR_REWARD_PCT,
  POOL_NET_PCT,
  TOTAL_PLOT_SUPPLY,
} from '../config/constants';
import { ActivityEvent, Plot, UserHolding, WalletState } from '../types/territory';
import {
  calculateBuyQuote,
  calculateSellQuote,
  formatCompactUsdt,
  formatSharePrice,
  formatShares,
  formatUsdt,
  getEffectiveSlope,
  shortenAddress,
} from '../utils/bondingCurve';
import { EmpireAvatar } from './EmpireAvatar';
import { SvgPriceChart } from './SvgPriceChart';

interface TradePanelProps {
  plot: Plot | null;
  allEmpires: Plot[];
  activities: ActivityEvent[];
  initialTab?: 'buy' | 'sell';
  onSelectEmpire: (plotId: string) => void;
  onClose: () => void;
  wallet: WalletState;
  holding: UserHolding | undefined;
  adminWallet: string;
  hasActiveReferrer: boolean;
  onBuy: (plotId: string, grossUsdt: number) => void;
  onSell: (plotId: string, shares: number) => void;
  onOpenWalletModal: () => void;
  onOpenProfileDrawer: () => void;
}

interface ModalFloatingPop {
  id: number;
  text: string;
  subtext: string;
  tone: 'buy' | 'sell';
}

interface TradeHistoryRow {
  id: string;
  side: 'BUY' | 'SELL';
  wallet: string;
  usdtAmount: number;
  sharesAmount: number;
  timestamp: number;
  txSignature: string;
}

interface TopHolderRow {
  wallet: string;
  label?: string;
  shares: number;
  pctSupply: number;
  valueUsdt: number;
  isYou?: boolean;
  isAdmin?: boolean;
  isCreator?: boolean;
}

const BASE58_CHARS = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

function deterministicTxSig(seedStr: string): string {
  let hash = 2166136261;
  for (let i = 0; i < seedStr.length; i++) {
    hash ^= seedStr.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  let out = '';
  for (let i = 0; i < 64; i++) {
    hash = Math.imul(hash ^ (i * 31 + 7), 1664525) + 1013904223;
    const idx = Math.abs(hash) % BASE58_CHARS.length;
    out += BASE58_CHARS[idx];
  }
  return out;
}

function formatTimeAgo(timestamp: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (diffSec < 10) return 'Just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return `${Math.floor(diffHr / 24)}d ago`;
}

export const TradePanel: React.FC<TradePanelProps> = ({
  plot,
  allEmpires,
  activities,
  initialTab = 'buy',
  onSelectEmpire,
  onClose,
  wallet,
  holding,
  adminWallet,
  hasActiveReferrer,
  onBuy,
  onSell,
  onOpenWalletModal,
  onOpenProfileDrawer,
}) => {
  const [tradeTab, setTradeTab] = useState<'buy' | 'sell'>(initialTab);
  const [detailTab, setDetailTab] = useState<'trades' | 'holders'>('trades');
  const [buyAmountStr, setBuyAmountStr] = useState<string>('50');
  const [sellSharesStr, setSellSharesStr] = useState<string>('500');
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);
  const [floatingPops, setFloatingPops] = useState<ModalFloatingPop[]>([]);
  const carouselActiveRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    setTradeTab(initialTab);
    setFeedbackMsg(null);
  }, [plot?.id, initialTab]);

  useEffect(() => {
    if (plot?.id && carouselActiveRef.current) {
      carouselActiveRef.current.scrollIntoView({
        behavior: 'smooth',
        inline: 'center',
        block: 'nearest',
      });
    }
  }, [plot?.id]);

  const currentIdx = useMemo(() => {
    if (!plot || allEmpires.length === 0) return -1;
    const key = plot.empireId || plot.id;
    return allEmpires.findIndex((e) => (e.empireId || e.id) === key);
  }, [plot, allEmpires]);

  const handlePrevEmpire = () => {
    if (allEmpires.length <= 1) return;
    const prevIdx = currentIdx <= 0 ? allEmpires.length - 1 : currentIdx - 1;
    onSelectEmpire(allEmpires[prevIdx].id);
  };

  const handleNextEmpire = () => {
    if (allEmpires.length <= 1) return;
    const nextIdx = currentIdx >= allEmpires.length - 1 ? 0 : currentIdx + 1;
    onSelectEmpire(allEmpires[nextIdx].id);
  };

  useEffect(() => {
    if (!plot) return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (e.key === 'Escape') {
        onClose();
        return;
      }
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.key === 'ArrowLeft') handlePrevEmpire();
      if (e.key === 'ArrowRight') handleNextEmpire();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const spawnFloatingPop = (text: string, subtext: string, tone: 'buy' | 'sell') => {
    const id = Date.now() + Math.random();
    setFloatingPops((prev) => [...prev.slice(-3), { id, text, subtext, tone }]);
    setTimeout(() => {
      setFloatingPops((prev) => prev.filter((p) => p.id !== id));
    }, 1500);
  };

  const userShares = holding?.shares ?? 0;
  const buyUsdt = parseFloat(buyAmountStr) || 0;
  const sellShares = parseFloat(sellSharesStr) || 0;

  const buyQuote = useMemo(() => {
    if (!plot) return null;
    const plotSupply = plot.totalSupply || TOTAL_PLOT_SUPPLY;
    const poolPct = plot.poolSharePct ?? 98;
    const poolTotalShares = Math.round((poolPct / 100) * plotSupply);
    const maxAvail = Math.max(0, poolTotalShares - plot.circulatingCurveShares);
    const baseFloor =
      plot.initialPriceUsdt && plot.initialPriceUsdt > 0
        ? plot.initialPriceUsdt
        : BASE_FLOOR_PRICE_USDT;
    const slope = getEffectiveSlope(baseFloor, poolTotalShares);
    return calculateBuyQuote(
      buyUsdt,
      plot.circulatingCurveShares,
      hasActiveReferrer,
      maxAvail,
      baseFloor,
      slope
    );
  }, [plot, buyUsdt, hasActiveReferrer]);

  const sellQuote = useMemo(() => {
    if (!plot) return null;
    const plotSupply = plot.totalSupply || TOTAL_PLOT_SUPPLY;
    const poolPct = plot.poolSharePct ?? 98;
    const poolTotalShares = Math.round((poolPct / 100) * plotSupply);
    const baseFloor =
      plot.initialPriceUsdt && plot.initialPriceUsdt > 0
        ? plot.initialPriceUsdt
        : BASE_FLOOR_PRICE_USDT;
    const slope = getEffectiveSlope(baseFloor, poolTotalShares);
    return calculateSellQuote(
      Math.min(sellShares, userShares),
      plot.circulatingCurveShares,
      plot.liquidityPoolUsdt,
      hasActiveReferrer,
      baseFloor,
      slope
    );
  }, [plot, sellShares, userShares, hasActiveReferrer]);

  // Live Trades (Buy & Sell History) combining real activities + priceHistory points
  const liveTrades: TradeHistoryRow[] = useMemo(() => {
    if (!plot) return [];
    const targetEmpireId = plot.empireId || plot.id;

    const liveRows: TradeHistoryRow[] = activities
      .filter(
        (act) =>
          (act.type === 'BUY' || act.type === 'SELL') &&
          (act.empireId === targetEmpireId ||
            act.ticker === plot.ticker ||
            act.coord === plot.coord)
      )
      .map((act) => {
        const approxShares =
          act.sharesAmount && act.sharesAmount > 0
            ? act.sharesAmount
            : Math.round(act.usdtAmount / Math.max(0.000001, plot.currentPrice));
        return {
          id: act.id,
          side: act.type === 'SELL' ? 'SELL' : 'BUY',
          wallet: act.actorWallet,
          usdtAmount: act.usdtAmount,
          sharesAmount: approxShares,
          timestamp: act.timestamp,
          txSignature: act.txSignature || deterministicTxSig(`${act.id}-${act.timestamp}`),
        };
      });

    const sampleTraders = [
      plot.ownerWallet || '7xKp...9mQz',
      '4vRn...3pLx',
      '9mTw...6cVa',
      '2bJh...8kYs',
      '8pLm...4xKt',
      '3wGz...7yBn',
    ];

    // Derive historical trades from seeded priceHistory markers not already duplicated by live activities
    const historyRows: TradeHistoryRow[] = (plot.priceHistory || [])
      .filter((pt) => pt.tradeSide === 'buy' || pt.tradeSide === 'sell')
      .filter(
        (pt) =>
          !liveRows.some((r) => Math.abs(r.timestamp - pt.timestamp) < 2500)
      )
      .map((pt, idx) => {
        const usdtAmt = pt.volumeUsdt && pt.volumeUsdt > 0 ? pt.volumeUsdt : 145 + idx * 42;
        const unitPrice = Math.max(0.000001, pt.close ?? pt.price);
        const shares = Math.round(usdtAmt / unitPrice);
        return {
          id: `hist-${plot.id}-${pt.timestamp}-${idx}`,
          side: pt.tradeSide === 'sell' ? 'SELL' : 'BUY',
          wallet: sampleTraders[idx % sampleTraders.length],
          usdtAmount: usdtAmt,
          sharesAmount: shares,
          timestamp: pt.timestamp,
          txSignature: deterministicTxSig(`${plot.id}-${pt.timestamp}-${idx}`),
        };
      });

    return [...liveRows, ...historyRows].sort((a, b) => b.timestamp - a.timestamp);
  }, [plot, activities]);

  // Top Holders & Pool Stats calculation
  const poolStats = useMemo(() => {
    if (!plot) {
      return {
        totalSupply: TOTAL_PLOT_SUPPLY,
        poolSharePct: 98,
        creatorKeptPct: 0,
        adminPct: 2,
        poolTotalShares: 980_000,
        creatorKeptShares: 0,
        curveFilledPct: 0,
        holders: [] as TopHolderRow[],
      };
    }

    const plotSupply = plot.totalSupply || TOTAL_PLOT_SUPPLY;
    const adminPct = Number(((plot.adminFreeShares / plotSupply) * 100).toFixed(2));
    const creatorKeptPct = plot.creatorKeptPct ?? 0;
    const poolSharePct = plot.poolSharePct ?? Math.max(50, 98 - creatorKeptPct);
    const poolTotalShares = Math.round((poolSharePct / 100) * plotSupply);
    const creatorKeptShares = Math.round((creatorKeptPct / 100) * plotSupply);
    const curveFilledPct =
      poolTotalShares > 0
        ? Math.min(100, (plot.circulatingCurveShares / poolTotalShares) * 100)
        : 0;

    const holders: TopHolderRow[] = [];

    if (plot.adminFreeShares > 0) {
      holders.push({
        wallet: adminWallet,
        label: 'Admin 2% Reserve',
        shares: plot.adminFreeShares,
        pctSupply: (plot.adminFreeShares / plotSupply) * 100,
        valueUsdt: plot.adminFreeShares * plot.currentPrice,
        isAdmin: true,
      });
    }

    if (creatorKeptShares > 0) {
      holders.push({
        wallet: plot.ownerWallet || 'Creator',
        label: 'Creator Kept',
        shares: creatorKeptShares,
        pctSupply: (creatorKeptShares / plotSupply) * 100,
        valueUsdt: creatorKeptShares * plot.currentPrice,
        isCreator: true,
      });
    }

    const userCurvePortion = Math.min(userShares, plot.circulatingCurveShares);
    if (userShares > 0 && wallet.address) {
      holders.push({
        wallet: wallet.address,
        label: 'You',
        shares: userShares,
        pctSupply: (userShares / plotSupply) * 100,
        valueUsdt: userShares * plot.currentPrice,
        isYou: true,
      });
    }

    const remainingCurveShares = Math.max(0, plot.circulatingCurveShares - userCurvePortion);
    if (remainingCurveShares > 0) {
      const weights = [0.36, 0.27, 0.21, 0.16];
      const peerWallets = [
        plot.ownerWallet || '7xKp...9mQz',
        '4vRn...3pLx',
        '9mTw...6cVa',
        '2bJh...8kYs',
      ];
      weights.forEach((w, idx) => {
        const peerAddr = peerWallets[idx];
        if (wallet.address && peerAddr === wallet.address) return;
        const sh = Math.round(remainingCurveShares * w);
        if (sh <= 0) return;
        holders.push({
          wallet: peerAddr,
          label: idx === 0 ? 'Top Raider' : 'Curve Holder',
          shares: sh,
          pctSupply: (sh / plotSupply) * 100,
          valueUsdt: sh * plot.currentPrice,
        });
      });
    }

    holders.sort((a, b) => b.shares - a.shares);

    return {
      totalSupply: plotSupply,
      poolSharePct,
      creatorKeptPct,
      adminPct,
      poolTotalShares,
      creatorKeptShares,
      curveFilledPct,
      holders,
    };
  }, [plot, adminWallet, userShares, wallet.address]);

  if (!plot || !plot.claimed) return null;

  const resolvedCreatorWallet = plot.isGenesis
    ? ADMIN_PHANTOM_WALLET
    : plot.creatorWallet || plot.ownerWallet || ADMIN_PHANTOM_WALLET;
  const marketCap = plot.currentPrice * plot.totalSupply;
  const baseFloor =
    plot.initialPriceUsdt && plot.initialPriceUsdt > 0
      ? plot.initialPriceUsdt
      : BASE_FLOOR_PRICE_USDT;
  const gainFromFloorPct =
    baseFloor > 0 ? ((plot.currentPrice - baseFloor) / baseFloor) * 100 : 0;
  const rank = currentIdx >= 0 ? currentIdx + 1 : 1;
  const isUnderAttack = rank === 2;
  const isHot = gainFromFloorPct >= 30 || rank <= 3;

  const handleExecuteBuy = () => {
    setFeedbackMsg(null);
    if (!wallet.connected) {
      onOpenWalletModal();
      return;
    }
    if (buyUsdt <= 0) {
      setFeedbackMsg('Enter a valid USDT amount.');
      return;
    }
    if (buyUsdt > wallet.usdtBalance) {
      setFeedbackMsg('Insufficient USDT balance. Deposit USDT in your Wallet.');
      return;
    }
    const received = buyQuote?.sharesReceived ?? 0;
    onBuy(plot.id, buyUsdt);
    spawnFloatingPop(
      `+${formatShares(received)} $${plot.ticker}`,
      `-${formatUsdt(buyUsdt)} USDT`,
      'buy'
    );
    setFeedbackMsg(`Purchased ${formatShares(received)} $${plot.ticker} shares.`);
  };

  const handleExecuteSell = () => {
    setFeedbackMsg(null);
    if (!wallet.connected) {
      onOpenWalletModal();
      return;
    }
    if (sellShares <= 0) {
      setFeedbackMsg('Enter shares to sell.');
      return;
    }
    if (sellShares > userShares) {
      setFeedbackMsg(`You only hold ${formatShares(userShares)} $${plot.ticker}.`);
      return;
    }
    const netUsdt = sellQuote?.netPayoutUsdt ?? 0;
    onSell(plot.id, sellShares);
    spawnFloatingPop(
      `+${formatUsdt(netUsdt)} USDT`,
      `-${formatShares(sellShares)} $${plot.ticker}`,
      'sell'
    );
    setFeedbackMsg(`Sold ${formatShares(sellShares)} $${plot.ticker} shares.`);
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#15161b] cyber-grid-bg text-slate-100 pb-16">
      {/* Sticky Top Header: < Back to Arena + < Prev / Next > + Empire Logo, Name, Ticker & 👑 KING OF THE RAID */}
      <header className="sticky top-0 z-40 bg-[#15161b]/95 backdrop-blur-md border-b border-[#2a2c38]">
        <div className="max-w-6xl mx-auto px-3 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
          {/* Left: Back to Arena + Empire Identity */}
          <div className="flex items-center gap-2.5 sm:gap-3.5 min-w-0">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] px-3 rounded-xl bg-[#1c1e26] hover:bg-[#252834] border border-[#2a2c38] hover:border-[#4ade80]/50 text-xs font-bold text-slate-200 hover:text-[#4ade80] flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-all active:scale-95"
            >
              <ArrowLeft className="w-4 h-4 shrink-0" />
              <span>Back to Arena</span>
            </button>

            <div className="flex items-center gap-2.5 min-w-0">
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
                <div className="flex items-center gap-1.5 flex-wrap">
                  <h1 className="font-display text-sm sm:text-base font-extrabold text-white truncate max-w-[140px] sm:max-w-[240px]">
                    {plot.empireName}
                  </h1>
                  <span className="font-mono text-xs font-bold text-[#4ade80] whitespace-nowrap">
                    ${plot.ticker}
                  </span>
                  {rank === 1 && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#facc15] text-[#15161b] font-mono text-[10px] font-extrabold whitespace-nowrap shrink-0">
                      <Crown className="w-3 h-3 fill-[#15161b]" />
                      <span>KING OF THE RAID</span>
                    </span>
                  )}
                  {isUnderAttack && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#f87171]/20 border border-[#f87171]/40 text-[#f87171] font-mono text-[10px] font-bold whitespace-nowrap shrink-0">
                      <ShieldAlert className="w-3 h-3" />
                      <span>UNDER ATTACK</span>
                    </span>
                  )}
                  {isHot && rank !== 1 && (
                    <span className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#facc15]/15 border border-[#facc15]/40 text-[#facc15] font-mono text-[10px] font-bold whitespace-nowrap shrink-0">
                      <Flame className="w-3 h-3" />
                      <span>HOT</span>
                    </span>
                  )}
                </div>
                <div className="hidden sm:flex items-center gap-2 font-mono text-[10px] text-slate-400">
                  <span>Tile {plot.coord}</span>
                  <span aria-hidden="true">·</span>
                  <span>Creator {shortenAddress(resolvedCreatorWallet)}</span>
                </div>
              </div>
            </div>
          </div>

          {/* Right: < Prev | Next > Quick-Switch + Wallet Trigger */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0 ml-auto">
            <button
              type="button"
              onClick={handlePrevEmpire}
              aria-label="Previous Empire"
              className="min-h-[38px] px-2.5 sm:px-3 rounded-xl bg-[#1c1e26] hover:bg-[#252834] border border-[#2a2c38] hover:border-[#4ade80]/50 text-xs font-bold text-slate-200 hover:text-[#4ade80] flex items-center gap-1 whitespace-nowrap transition-all active:scale-95"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              <span>Prev</span>
            </button>

            <span className="font-mono text-[11px] font-bold text-slate-400 px-1 tabular-nums whitespace-nowrap">
              #{rank}/{allEmpires.length}
            </span>

            <button
              type="button"
              onClick={handleNextEmpire}
              aria-label="Next Empire"
              className="min-h-[38px] px-2.5 sm:px-3 rounded-xl bg-[#1c1e26] hover:bg-[#252834] border border-[#2a2c38] hover:border-[#4ade80]/50 text-xs font-bold text-slate-200 hover:text-[#4ade80] flex items-center gap-1 whitespace-nowrap transition-all active:scale-95"
            >
              <span>Next</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>

            {wallet.connected ? (
              <button
                type="button"
                onClick={onOpenProfileDrawer}
                className="min-h-[38px] px-2.5 sm:px-3 rounded-xl bg-[#1c1e26] hover:bg-[#252834] border border-[#4ade80]/50 font-mono text-xs font-extrabold text-[#4ade80] flex items-center gap-1.5 whitespace-nowrap transition-all active:scale-95"
              >
                <Wallet className="w-3.5 h-3.5 shrink-0" />
                <span>{formatUsdt(wallet.usdtBalance)}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onOpenWalletModal}
                className="min-h-[38px] px-3 rounded-xl bg-[#4ade80] hover:brightness-110 text-[#15161b] font-extrabold text-xs flex items-center gap-1.5 whitespace-nowrap transition-all active:scale-95"
              >
                <LogIn className="w-3.5 h-3.5 stroke-[2.5]" />
                <span>Log in</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Scrollable Pump.fun Coin Detail Container */}
      <main className="w-full max-w-6xl mx-auto px-3 sm:px-6 pt-4 flex flex-col gap-5">
        {/* Quick-Switch Mini-Carousel of Empire Logos */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {allEmpires.map((emp, idx) => {
            const isActive = (emp.empireId || emp.id) === (plot.empireId || plot.id);
            return (
              <button
                key={emp.id}
                ref={isActive ? carouselActiveRef : null}
                type="button"
                onClick={() => onSelectEmpire(emp.id)}
                className={`min-h-[40px] px-2.5 py-1 rounded-xl border flex items-center gap-2 shrink-0 transition-all active:scale-95 ${
                  isActive
                    ? 'bg-[#4ade80]/15 border-[#4ade80] text-white'
                    : 'bg-[#1c1e26] hover:bg-[#252834] border-[#2a2c38] text-slate-300'
                }`}
              >
                <EmpireAvatar
                  name={emp.empireName}
                  ticker={emp.ticker}
                  color={emp.color}
                  logoUrl={emp.logoUrl}
                  iconId={emp.iconId}
                  size="sm"
                  shape="square"
                />
                <span className="font-mono text-[11px] font-bold whitespace-nowrap">
                  #{idx + 1} ${emp.ticker}
                </span>
              </button>
            );
          })}
        </div>

        {/* Creator Rewards Badge Banner */}
        <div className="rounded-xl bg-[#1c1e26] border border-[#facc15]/35 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#facc15]/15 border border-[#facc15]/40 font-mono text-xs font-extrabold text-[#facc15]">
              <span>💰 Creator Earns 0.5% on Every Trade</span>
            </span>
            <span className="font-mono text-[11px] text-slate-400">
              1% Fee Split: 0.5% Admin + 0.5% Creator ({shortenAddress(resolvedCreatorWallet)}) + 99% Pool
            </span>
          </div>
          <div className="font-mono text-xs font-bold text-[#4ade80] tabular-nums">
            Earned: {formatUsdt(plot.creatorRewardsEarned ?? 0, 4)} USDT
          </div>
        </div>

        {/* Empire Banner Summary & Key Metrics Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <div className="rounded-xl bg-[#1c1e26] border border-[#2a2c38] p-3">
            <div className="text-[11px] font-mono text-slate-400">Share Price</div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="font-mono text-base sm:text-lg font-extrabold text-[#4ade80] tabular-nums">
                {formatSharePrice(plot.currentPrice)}
              </span>
              <span className="font-mono text-[11px] font-bold text-[#4ade80] tabular-nums">
                +{gainFromFloorPct.toFixed(1)}%
              </span>
            </div>
          </div>

          <div className="rounded-xl bg-[#1c1e26] border border-[#2a2c38] p-3">
            <div className="text-[11px] font-mono text-slate-400">Market Cap</div>
            <div className="mt-1 font-mono text-base sm:text-lg font-extrabold text-white tabular-nums">
              {formatCompactUsdt(marketCap)}
            </div>
          </div>

          <div className="rounded-xl bg-[#1c1e26] border border-[#2a2c38] p-3">
            <div className="text-[11px] font-mono text-slate-400">Pool Liquidity</div>
            <div className="mt-1 font-mono text-base sm:text-lg font-extrabold text-[#facc15] tabular-nums">
              {formatUsdt(plot.liquidityPoolUsdt)}
            </div>
          </div>

          <div className="rounded-xl bg-[#1c1e26] border border-[#2a2c38] p-3">
            <div className="text-[11px] font-mono text-slate-400">24h Volume</div>
            <div className="mt-1 font-mono text-base sm:text-lg font-extrabold text-white tabular-nums">
              {formatCompactUsdt(plot.volume24hUsdt)}
            </div>
          </div>
        </div>

        {/* TOP SECTION: Full-Width Interactive Candlestick / Area Chart */}
        <section aria-label="Empire Live Price Chart">
          <SvgPriceChart plot={plot} tall />
        </section>

        {/* Followed Immediately by BUY / SELL Trade Panel */}
        <section
          aria-label="Buy and Sell Shares"
          className="relative rounded-2xl bg-[#1c1e26] border border-[#2a2c38] p-4 sm:p-5 flex flex-col gap-4"
        >
          {/* Floating +Shares / +$USDT Pop-up Numbers */}
          <div className="pointer-events-none absolute -top-3 right-3 left-3 z-20 flex flex-col items-center gap-1">
            <AnimatePresence>
              {floatingPops.map((pop) => (
                <motion.div
                  key={pop.id}
                  initial={{ opacity: 0, y: 14, scale: 0.85 }}
                  animate={{ opacity: 1, y: -24, scale: 1.05 }}
                  exit={{ opacity: 0, y: -50, scale: 0.95 }}
                  transition={{ duration: 0.85, ease: 'easeOut' }}
                  className={`px-3 py-1.5 rounded-xl border font-mono text-xs font-extrabold shadow-xl flex items-center gap-2 ${
                    pop.tone === 'buy'
                      ? 'bg-[#4ade80] border-emerald-100 text-[#15161b]'
                      : 'bg-[#f87171] border-red-100 text-[#15161b]'
                  }`}
                >
                  <span>{pop.text}</span>
                  <span className="opacity-75 text-[10px]">{pop.subtext}</span>
                </motion.div>
              ))}
            </AnimatePresence>
          </div>

          {/* Top Bar inside Trade Panel: Share Balance + BUY/SELL Switch */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center justify-between sm:justify-start gap-3 px-3.5 py-2.5 rounded-xl bg-[#15161b] border border-[#2a2c38] text-xs">
              <span className="text-slate-400">Your Share Balance</span>
              <span className="font-mono font-extrabold text-white tabular-nums">
                {formatShares(userShares)} ${plot.ticker} ({formatUsdt(userShares * plot.currentPrice)})
              </span>
            </div>

            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#15161b] border border-[#2a2c38] sm:w-72">
              <button
                type="button"
                onClick={() => {
                  setTradeTab('buy');
                  setFeedbackMsg(null);
                }}
                className={`min-h-[42px] rounded-lg text-sm font-extrabold flex items-center justify-center gap-1.5 transition-all active:scale-95 ${
                  tradeTab === 'buy'
                    ? 'bg-[#4ade80] text-[#15161b] shadow-[0_0_18px_rgba(74,222,128,0.35)]'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <ArrowUpRight className="w-4 h-4 stroke-[2.5]" />
                <span>BUY</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setTradeTab('sell');
                  setFeedbackMsg(null);
                }}
                className={`min-h-[42px] rounded-lg text-sm font-extrabold flex items-center justify-center gap-1.5 transition-all active:scale-95 ${
                  tradeTab === 'sell'
                    ? 'bg-[#f87171] text-[#15161b] shadow-[0_0_18px_rgba(248,113,113,0.35)]'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <ArrowDownRight className="w-4 h-4 stroke-[2.5]" />
                <span>SELL</span>
              </button>
            </div>
          </div>

          {tradeTab === 'buy' && buyQuote && (
            <div className="grid grid-cols-1 lg:grid-cols-[1.15fr_0.85fr] gap-4 items-stretch">
              <div className="flex flex-col justify-between gap-3">
                <div>
                  <div className="flex items-center justify-between text-xs text-slate-400 mb-1.5">
                    <label htmlFor="buy-usdt-input">Buy Amount (USDT)</label>
                    <span className="font-mono tabular-nums text-slate-300">
                      Wallet Bal: {formatUsdt(wallet.usdtBalance)} USDT
                    </span>
                  </div>
                  <div className="relative">
                    <input
                      id="buy-usdt-input"
                      type="number"
                      min="1"
                      step="any"
                      value={buyAmountStr}
                      onChange={(e) => setBuyAmountStr(e.target.value)}
                      className="w-full h-12 rounded-xl bg-[#15161b] border border-[#2a2c38] focus:border-[#4ade80] focus:outline-none px-4 pr-16 font-mono text-base font-bold text-white tabular-nums"
                    />
                    <span className="absolute right-4 top-1/2 -translate-y-1/2 font-mono text-xs font-bold text-[#4ade80]">
                      USDT
                    </span>
                  </div>

                  <div className="grid grid-cols-4 gap-2 mt-2.5">
                    {[
                      { label: '10', val: 10 },
                      { label: '50', val: 50 },
                      { label: '100', val: 100 },
                      { label: 'MAX', val: Math.floor(wallet.usdtBalance) },
                    ].map((chip) => (
                      <button
                        key={chip.label}
                        type="button"
                        onClick={() => setBuyAmountStr(String(Math.max(0, chip.val)))}
                        className="min-h-[38px] rounded-lg bg-[#15161b] hover:bg-[#252834] border border-[#2a2c38] hover:border-[#4ade80]/50 font-mono text-xs font-bold text-slate-200 transition-all active:scale-95"
                      >
                        {chip.label === 'MAX' ? 'MAX' : `${chip.label} USDT`}
                      </button>
                    ))}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleExecuteBuy}
                  className="w-full min-h-[50px] rounded-xl bg-[#4ade80] hover:brightness-110 text-[#15161b] font-extrabold text-sm flex items-center justify-center gap-2 shadow-[0_0_24px_rgba(74,222,128,0.4)] transition-all active:scale-[0.98]"
                >
                  {!wallet.connected ? (
                    <>
                      <Wallet className="w-4 h-4" />
                      <span>Log in to Buy ${plot.ticker}</span>
                    </>
                  ) : (
                    <span>
                      Place Buy · {formatUsdt(buyUsdt)} USDT
                    </span>
                  )}
                </button>
              </div>

              <div className="rounded-xl bg-[#15161b] border border-[#2a2c38] p-3.5 flex flex-col justify-between gap-2 text-xs">
                <div className="flex flex-col gap-2">
                  <div className="flex justify-between">
                    <span className="text-slate-400">Est. Shares Received</span>
                    <span className="font-mono font-bold text-white tabular-nums">
                      {formatShares(buyQuote.sharesReceived)} ${plot.ticker}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">New Curve Price</span>
                    <span className="font-mono text-[#4ade80] tabular-nums">
                      {formatSharePrice(buyQuote.newPrice)} (+{buyQuote.priceImpactPct.toFixed(2)}%)
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">
                      Liquidity Pool ({(POOL_NET_PCT * 100).toFixed(0)}%)
                    </span>
                    <span className="font-mono text-slate-200 tabular-nums">
                      {formatUsdt(buyQuote.netCurveUsdt)} USDT
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">
                      Admin Fee ({(ADMIN_FEE_PCT * 100).toFixed(1)}%)
                    </span>
                    <span className="font-mono text-[#facc15] tabular-nums">
                      {formatUsdt(buyQuote.adminTaxUsdt, 4)} USDT
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">
                      Creator Reward ({(CREATOR_REWARD_PCT * 100).toFixed(1)}%)
                    </span>
                    <span className="font-mono text-[#4ade80] tabular-nums">
                      {formatUsdt(buyQuote.creatorRewardUsdt, 4)} USDT
                    </span>
                  </div>
                  {hasActiveReferrer && (
                    <div className="flex justify-between">
                      <span className="text-slate-400">Referral Bonus (0.5%)</span>
                      <span className="font-mono text-[#4ade80] tabular-nums">
                        {formatUsdt(buyQuote.referralUsdt)} USDT
                      </span>
                    </div>
                  )}
                </div>

                <div className="pt-2 border-t border-[#2a2c38] flex items-center gap-2 text-[11px] text-slate-400">
                  <ShieldCheck className="w-3.5 h-3.5 text-[#4ade80] shrink-0" />
                  <span className="truncate">
                    Atomic SPL-USDT split: 0.5% →{' '}
                    <span className="font-mono text-slate-200">{shortenAddress(adminWallet)}</span> · 0.5% →{' '}
                    <span className="font-mono text-[#4ade80]">{shortenAddress(resolvedCreatorWallet)}</span>
                  </span>
                </div>
              </div>
            </div>
          )}

          {tradeTab === 'sell' && sellQuote && (
            <div className="grid grid-cols-1 lg:grid-cols-[1.15fr_0.85fr] gap-4 items-stretch">
              <div className="flex flex-col justify-between gap-3">
                <div>
                  <div className="flex items-center justify-between text-xs text-slate-400 mb-1.5">
                    <label htmlFor="sell-shares-input">Shares to Sell</label>
                    <span className="font-mono tabular-nums text-slate-300">
                      Held: {formatShares(userShares)} ${plot.ticker}
                    </span>
                  </div>
                  <div className="relative">
                    <input
                      id="sell-shares-input"
                      type="number"
                      min="1"
                      step="any"
                      value={sellSharesStr}
                      onChange={(e) => setSellSharesStr(e.target.value)}
                      className="w-full h-12 rounded-xl bg-[#15161b] border border-[#2a2c38] focus:border-[#f87171] focus:outline-none px-4 pr-20 font-mono text-base font-bold text-white tabular-nums"
                    />
                    <span className="absolute right-4 top-1/2 -translate-y-1/2 font-mono text-xs font-bold text-[#f87171]">
                      ${plot.ticker}
                    </span>
                  </div>

                  <div className="grid grid-cols-4 gap-2 mt-2.5">
                    {[0.25, 0.5, 0.75, 1].map((pct) => (
                      <button
                        key={pct}
                        type="button"
                        onClick={() => setSellSharesStr(String(Math.floor(userShares * pct)))}
                        className="min-h-[38px] rounded-lg bg-[#15161b] hover:bg-[#f87171]/20 border border-[#2a2c38] hover:border-[#f87171]/50 font-mono text-xs font-bold text-slate-200 transition-all active:scale-95"
                      >
                        {pct === 1 ? 'MAX' : `${pct * 100}%`}
                      </button>
                    ))}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleExecuteSell}
                  className="w-full min-h-[50px] rounded-xl bg-[#f87171] hover:brightness-110 text-[#15161b] font-extrabold text-sm flex items-center justify-center gap-2 shadow-[0_0_24px_rgba(248,113,113,0.4)] transition-all active:scale-[0.98]"
                >
                  {!wallet.connected ? (
                    <>
                      <Wallet className="w-4 h-4" />
                      <span>Log in to Sell ${plot.ticker}</span>
                    </>
                  ) : (
                    <span>
                      Place Sell · {formatShares(sellShares)} ${plot.ticker}
                    </span>
                  )}
                </button>
              </div>

              <div className="rounded-xl bg-[#15161b] border border-[#2a2c38] p-3.5 flex flex-col justify-between gap-2 text-xs">
                <div className="flex flex-col gap-2">
                  <div className="flex justify-between">
                    <span className="text-slate-400">Gross Payout</span>
                    <span className="font-mono text-white tabular-nums">
                      {formatUsdt(sellQuote.grossPayoutUsdt)} USDT
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">
                      Admin Fee ({(ADMIN_FEE_PCT * 100).toFixed(1)}%)
                    </span>
                    <span className="font-mono text-[#facc15] tabular-nums">
                      -{formatUsdt(sellQuote.adminTaxUsdt, 4)} USDT
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">
                      Creator Reward ({(CREATOR_REWARD_PCT * 100).toFixed(1)}%)
                    </span>
                    <span className="font-mono text-[#4ade80] tabular-nums">
                      -{formatUsdt(sellQuote.creatorRewardUsdt, 4)} USDT
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Net USDT Received (99%)</span>
                    <span className="font-mono font-bold text-[#4ade80] tabular-nums">
                      {formatUsdt(sellQuote.netPayoutUsdt)} USDT
                    </span>
                  </div>
                </div>

                <div className="pt-2 border-t border-[#2a2c38] flex items-center gap-2 text-[11px] text-slate-400">
                  <ShieldCheck className="w-3.5 h-3.5 text-[#4ade80] shrink-0" />
                  <span className="truncate">
                    Atomic SPL-USDT split: 0.5% →{' '}
                    <span className="font-mono text-slate-200">{shortenAddress(adminWallet)}</span> · 0.5% →{' '}
                    <span className="font-mono text-[#4ade80]">{shortenAddress(resolvedCreatorWallet)}</span>
                  </span>
                </div>
              </div>
            </div>
          )}

          {feedbackMsg && (
            <div className="px-3.5 py-2.5 rounded-xl bg-[#4ade80]/10 border border-[#4ade80]/35 text-xs text-[#4ade80] font-semibold">
              {feedbackMsg}
            </div>
          )}
        </section>

        {/* SCROLL DOWN: Pump.fun Style Live Activity Feed & Pool Transparency Tabs */}
        <section
          aria-label="Live Trades and Pool Transparency"
          className="rounded-2xl bg-[#1c1e26] border border-[#2a2c38] overflow-hidden"
        >
          {/* Clean Two-Tab Switcher */}
          <div className="p-3 sm:p-4 border-b border-[#2a2c38] flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1.5 p-1 rounded-xl bg-[#15161b] border border-[#2a2c38]">
              <button
                type="button"
                onClick={() => setDetailTab('trades')}
                className={`min-h-[40px] px-3.5 sm:px-4 rounded-lg text-xs sm:text-sm font-bold flex items-center gap-2 whitespace-nowrap transition-all ${
                  detailTab === 'trades'
                    ? 'bg-[#4ade80] text-[#15161b]'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <Activity className="w-4 h-4 shrink-0" />
                <span>Live Trades (Buy &amp; Sell History)</span>
              </button>

              <button
                type="button"
                onClick={() => setDetailTab('holders')}
                className={`min-h-[40px] px-3.5 sm:px-4 rounded-lg text-xs sm:text-sm font-bold flex items-center gap-2 whitespace-nowrap transition-all ${
                  detailTab === 'holders'
                    ? 'bg-[#facc15] text-[#15161b]'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <Users className="w-4 h-4 shrink-0" />
                <span>Top Holders &amp; Pool Stats</span>
              </button>
            </div>

            <span className="font-mono text-xs text-slate-400">
              {detailTab === 'trades'
                ? `${liveTrades.length} recent swap${liveTrades.length === 1 ? '' : 's'}`
                : `${poolStats.holders.length} active holders · ${formatShares(poolStats.totalSupply)} supply`}
            </span>
          </div>

          {/* Tab 1: Live Trades (Buy & Sell History) */}
          {detailTab === 'trades' && (
            <div className="overflow-x-auto">
              {liveTrades.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-400">
                  No trades recorded on ${plot.ticker} yet. Place the first Buy above!
                </div>
              ) : (
                <table className="w-full text-left text-xs min-w-[640px]">
                  <thead className="bg-[#15161b] text-slate-400 font-mono text-[11px] border-b border-[#2a2c38]">
                    <tr>
                      <th className="py-3 px-4 font-semibold">User Wallet</th>
                      <th className="py-3 px-3 font-semibold">Type</th>
                      <th className="py-3 px-3 font-semibold text-right">USDT Amount</th>
                      <th className="py-3 px-3 font-semibold text-right">Shares Traded</th>
                      <th className="py-3 px-3 font-semibold text-right">Time Ago</th>
                      <th className="py-3 px-4 font-semibold text-right">Explorer</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#2a2c38]">
                    {liveTrades.map((row) => {
                      const isBuy = row.side === 'BUY';
                      const isMe = wallet.address && row.wallet === wallet.address;
                      return (
                        <tr
                          key={row.id}
                          className="hover:bg-[#22242e]/80 transition-colors"
                        >
                          <td className="py-3 px-4 font-mono text-slate-200 whitespace-nowrap">
                            <span>{shortenAddress(row.wallet)}</span>
                            {isMe && (
                              <span className="ml-2 text-[10px] font-bold text-[#4ade80]">
                                (You)
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap">
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded font-mono text-[11px] font-extrabold ${
                                isBuy
                                  ? 'bg-[#4ade80]/15 text-[#4ade80]'
                                  : 'bg-[#f87171]/15 text-[#f87171]'
                              }`}
                            >
                              {row.side}
                            </span>
                          </td>
                          <td
                            className={`py-3 px-3 text-right font-mono font-bold tabular-nums whitespace-nowrap ${
                              isBuy ? 'text-[#4ade80]' : 'text-[#f87171]'
                            }`}
                          >
                            {formatUsdt(row.usdtAmount)} USDT
                          </td>
                          <td className="py-3 px-3 text-right font-mono text-slate-200 tabular-nums whitespace-nowrap">
                            {formatShares(row.sharesAmount)} ${plot.ticker}
                          </td>
                          <td className="py-3 px-3 text-right font-mono text-slate-400 tabular-nums whitespace-nowrap">
                            {formatTimeAgo(row.timestamp)}
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <a
                              href={`https://solscan.io/tx/${row.txSignature}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 font-mono text-[11px] font-bold text-sky-300 hover:text-sky-200 hover:underline"
                            >
                              <span>Solscan TX</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          )}

          {/* Tab 2: Top Holders & Pool Stats */}
          {detailTab === 'holders' && (
            <div className="p-4 sm:p-5 flex flex-col gap-5">
              {/* Pool Stats & Transparency Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="rounded-xl bg-[#15161b] border border-[#2a2c38] p-3.5">
                  <div className="text-[11px] font-mono text-slate-400">
                    Pool Share % vs Creator Kept %
                  </div>
                  <div className="mt-1.5 flex items-baseline gap-2 font-mono">
                    <span className="text-base sm:text-lg font-extrabold text-[#4ade80] tabular-nums">
                      {poolStats.poolSharePct}% Pool
                    </span>
                    <span className="text-slate-500">/</span>
                    <span className="text-sm font-bold text-sky-300 tabular-nums">
                      {poolStats.creatorKeptPct}% Creator
                    </span>
                  </div>
                  <div className="mt-1 font-mono text-[11px] text-slate-400 tabular-nums">
                    {formatShares(poolStats.poolTotalShares)} curve shares ·{' '}
                    {formatShares(poolStats.creatorKeptShares)} creator
                  </div>
                </div>

                <div className="rounded-xl bg-[#15161b] border border-[#2a2c38] p-3.5">
                  <div className="text-[11px] font-mono text-slate-400">
                    Admin 2% Allocation
                  </div>
                  <div className="mt-1.5 font-mono text-base sm:text-lg font-extrabold text-[#facc15] tabular-nums">
                    {formatShares(plot.adminFreeShares)} shares ({poolStats.adminPct}%)
                  </div>
                  <div className="mt-1 font-mono text-[11px] text-slate-400 truncate">
                    Routed to {shortenAddress(adminWallet)}
                  </div>
                </div>

                <div className="rounded-xl bg-[#15161b] border border-[#2a2c38] p-3.5">
                  <div className="text-[11px] font-mono text-slate-400">
                    Creator Rewards (0.5% / Trade)
                  </div>
                  <div className="mt-1.5 font-mono text-base sm:text-lg font-extrabold text-[#4ade80] tabular-nums">
                    {formatUsdt(plot.creatorRewardsEarned ?? 0, 4)} USDT
                  </div>
                  <div className="mt-1 font-mono text-[11px] text-slate-400 truncate">
                    Routed to {shortenAddress(resolvedCreatorWallet)}
                  </div>
                </div>
              </div>

              {/* Supply Allocation Visual Bar */}
              <div className="rounded-xl bg-[#15161b] border border-[#2a2c38] p-3.5 flex flex-col gap-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
                  <span className="font-bold text-white">
                    {formatShares(poolStats.totalSupply)} Share Supply Transparency
                  </span>
                  <span className="text-slate-400 tabular-nums">
                    Pool {poolStats.poolSharePct}% · Creator {poolStats.creatorKeptPct}% · Admin{' '}
                    {poolStats.adminPct}%
                  </span>
                </div>
                <div className="h-2.5 w-full rounded-full bg-[#252732] overflow-hidden flex">
                  <div
                    className="h-full bg-[#4ade80]"
                    style={{ width: `${poolStats.poolSharePct}%` }}
                  />
                  {poolStats.creatorKeptPct > 0 && (
                    <div
                      className="h-full bg-sky-400"
                      style={{ width: `${poolStats.creatorKeptPct}%` }}
                    />
                  )}
                  {poolStats.adminPct > 0 && (
                    <div
                      className="h-full bg-[#facc15]"
                      style={{ width: `${poolStats.adminPct}%` }}
                    />
                  )}
                </div>
              </div>

              {/* Top Shareholders Leaderboard */}
              <div className="rounded-xl border border-[#2a2c38] overflow-hidden">
                <div className="px-4 py-3 bg-[#15161b] border-b border-[#2a2c38] flex items-center justify-between">
                  <h3 className="text-xs sm:text-sm font-bold text-white">
                    Top Shareholders Leaderboard
                  </h3>
                  <span className="font-mono text-[11px] text-slate-400">
                    ${plot.ticker} Distribution
                  </span>
                </div>

                {poolStats.holders.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-400">
                    No active shareholders yet. Be the first to buy ${plot.ticker}!
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs min-w-[520px]">
                      <thead className="bg-[#15161b]/60 text-slate-400 font-mono text-[11px] border-b border-[#2a2c38]">
                        <tr>
                          <th className="py-2.5 px-4 font-semibold">Rank</th>
                          <th className="py-2.5 px-3 font-semibold">Shareholder Wallet</th>
                          <th className="py-2.5 px-3 font-semibold text-right">Shares Held</th>
                          <th className="py-2.5 px-3 font-semibold text-right">% Supply</th>
                          <th className="py-2.5 px-4 font-semibold text-right">Value (USDT)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#2a2c38]">
                        {poolStats.holders.map((holder, idx) => (
                          <tr
                            key={`${holder.wallet}-${holder.label || idx}`}
                            className="hover:bg-[#22242e]/80 transition-colors"
                          >
                            <td className="py-2.5 px-4 font-mono font-bold text-slate-400 tabular-nums">
                              #{idx + 1}
                            </td>
                            <td className="py-2.5 px-3 font-mono text-slate-200 whitespace-nowrap">
                              <span>{shortenAddress(holder.wallet)}</span>
                              {holder.label && (
                                <span
                                  className={`ml-2 text-[10px] font-bold ${
                                    holder.isAdmin
                                      ? 'text-[#facc15]'
                                      : holder.isYou
                                      ? 'text-[#4ade80]'
                                      : holder.isCreator
                                      ? 'text-sky-300'
                                      : 'text-slate-400'
                                  }`}
                                >
                                  · {holder.label}
                                </span>
                              )}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono font-bold text-white tabular-nums whitespace-nowrap">
                              {formatShares(holder.shares)}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono text-slate-300 tabular-nums whitespace-nowrap">
                              {holder.pctSupply.toFixed(2)}%
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono font-bold text-[#4ade80] tabular-nums whitespace-nowrap">
                              {formatUsdt(holder.valueUsdt)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}
        </section>
      </main>
    </div>
  );
};
