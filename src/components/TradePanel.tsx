import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Activity,
  AlertTriangle,
  ArrowDownRight,
  ArrowLeft,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Crown,
  ExternalLink,
  Flame,
  Info,
  Layers,
  Loader2,
  Lock,
  LogIn,
  Megaphone,
  Plus,
  ShieldCheck,
  Unlock,
  UserCheck,
  UserPlus,
  Users,
  Wallet,
} from 'lucide-react';
import {
  ADMIN_PHANTOM_WALLET,
  BASE_FLOOR_PRICE_USDT,
  BONDING_CURVE_CAP_SHARES,
  CREATOR_REWARD_PCT,
  GRADUATION_MC_USDT,
  MIN_SOL_FOR_GAS,
  SOLANA_USDC_MINT,
  TOTAL_PLOT_SUPPLY,
} from '../config/constants';
import {
  ActivityEvent,
  Plot,
  SupabaseUserHolding,
  UserHolding,
  WalletState,
} from '../types/territory';
import {
  calculateBuyQuote,
  calculateSellQuote,
  formatCompactUsdt,
  formatFullShares,
  formatSharePrice,
  formatShares,
  formatUsdt,
  getEffectiveSlope,
  shortenAddress,
} from '../utils/bondingCurve';
import { fetchAllHoldingsForEmpireFromSupabase } from '../utils/supabaseClient';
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
  onBuy: (
    plotId: string,
    grossUsdt: number
  ) => Promise<{ ok: boolean; txSignature?: string; error?: string }>;
  onSell: (
    plotId: string,
    shares: number
  ) => Promise<{ ok: boolean; txSignature?: string; error?: string }>;
  onOpenWalletModal: () => void;
  onOpenProfileDrawer: (initialAction?: 'none' | 'deposit') => void;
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
  isCreator?: boolean;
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
  onBuy,
  onSell,
  onOpenWalletModal,
  onOpenProfileDrawer,
}) => {
  const [tradeTab, setTradeTab] = useState<'buy' | 'sell'>(initialTab);
  const [detailTab, setDetailTab] = useState<'callouts' | 'holders' | 'about' | 'pairs'>(
    'callouts'
  );
  const [buyAmountStr, setBuyAmountStr] = useState<string>('10');
  const [sellSharesStr, setSellSharesStr] = useState<string>('100000');
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);
  const [feedbackTone, setFeedbackTone] = useState<'success' | 'error'>('success');
  const [lastConfirmedSig, setLastConfirmedSig] = useState<string | null>(null);
  const [isSubmittingTrade, setIsSubmittingTrade] = useState(false);
  const [floatingPops, setFloatingPops] = useState<ModalFloatingPop[]>([]);
  const [supabaseHoldings, setSupabaseHoldings] = useState<SupabaseUserHolding[]>([]);
  const [isFollowingCreator, setIsFollowingCreator] = useState(false);
  const carouselActiveRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    setTradeTab(initialTab);
    setFeedbackMsg(null);
    setLastConfirmedSig(null);
  }, [plot?.id, initialTab]);

  useEffect(() => {
    if (!plot) {
      setIsFollowingCreator(false);
      return;
    }
    const creator = plot.creatorWallet || plot.ownerWallet || '';
    try {
      const raw = localStorage.getItem('territoryx_followed_creators_v1');
      const list = raw ? JSON.parse(raw) : [];
      setIsFollowingCreator(Array.isArray(list) && list.includes(creator));
    } catch {
      setIsFollowingCreator(false);
    }
  }, [plot?.id, plot?.creatorWallet, plot?.ownerWallet]);

  useEffect(() => {
    if (!plot) {
      setSupabaseHoldings([]);
      return;
    }
    const targetId = plot.empireId || plot.id;
    let cancelled = false;
    void fetchAllHoldingsForEmpireFromSupabase(targetId).then((rows) => {
      if (!cancelled) {
        setSupabaseHoldings(rows);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [plot?.id, plot?.empireId, plot?.lastTradedAt]);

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
    const baseFloor =
      plot.initialPriceUsdt && plot.initialPriceUsdt > 0
        ? plot.initialPriceUsdt
        : BASE_FLOOR_PRICE_USDT;
    const slope = getEffectiveSlope(baseFloor, BONDING_CURVE_CAP_SHARES);
    const maxAvail = Math.max(0, BONDING_CURVE_CAP_SHARES - plot.circulatingCurveShares);
    return calculateBuyQuote(
      buyUsdt,
      plot.circulatingCurveShares,
      false,
      maxAvail,
      baseFloor,
      slope
    );
  }, [plot, buyUsdt]);

  const sellQuote = useMemo(() => {
    if (!plot) return null;
    const baseFloor =
      plot.initialPriceUsdt && plot.initialPriceUsdt > 0
        ? plot.initialPriceUsdt
        : BASE_FLOOR_PRICE_USDT;
    const slope = getEffectiveSlope(baseFloor, BONDING_CURVE_CAP_SHARES);
    return calculateSellQuote(
      Math.min(sellShares, userShares),
      plot.circulatingCurveShares,
      plot.liquidityPoolUsdt,
      false,
      baseFloor,
      slope
    );
  }, [plot, sellShares, userShares]);

  // Real Live Trades ONLY (zero fake/mock sample traders)
  const liveTrades: TradeHistoryRow[] = useMemo(() => {
    if (!plot) return [];
    const targetId = plot.empireId || plot.id;
    return activities
      .filter(
        (act) =>
          (act.type === 'BUY' || act.type === 'SELL') &&
          (act.empireId === targetId ||
            (act.ticker === plot.ticker && act.coord === plot.coord))
      )
      .map((act) => ({
        id: act.id,
        side: (act.type === 'SELL' ? 'SELL' : 'BUY') as 'BUY' | 'SELL',
        wallet: act.actorWallet,
        usdtAmount: act.usdtAmount,
        sharesAmount: act.sharesAmount ?? 0,
        timestamp: act.timestamp,
        txSignature: act.txSignature || '',
      }))
      .sort((a, b) => b.timestamp - a.timestamp);
  }, [plot, activities]);

  // Real Top Holders & Bonding Curve Stats ONLY (zero fake peerWallets)
  const poolStats = useMemo(() => {
    if (!plot) {
      return {
        totalSupply: TOTAL_PLOT_SUPPLY,
        curveFilledPct: 0,
        remainingCurveShares: BONDING_CURVE_CAP_SHARES,
        holders: [] as TopHolderRow[],
      };
    }

    const totalSupply = plot.totalSupply || TOTAL_PLOT_SUPPLY;
    const curveFilledPct = Math.min(
      100,
      (plot.circulatingCurveShares / BONDING_CURVE_CAP_SHARES) * 100
    );
    const remainingCurveShares = Math.max(
      0,
      BONDING_CURVE_CAP_SHARES - plot.circulatingCurveShares
    );

    const creatorWallet = plot.creatorWallet || plot.ownerWallet || '';
    const balanceByWallet = new Map<string, number>();
    const targetId = plot.empireId || plot.id;

    if (supabaseHoldings.length > 0) {
      // Live balances fetched directly from Supabase `user_holdings`
      for (const h of supabaseHoldings) {
        if (h.walletAddress && h.shares > 0.001) {
          balanceByWallet.set(h.walletAddress, h.shares);
        }
      }
    } else {
      // Fallback aggregation from live trades if remote `user_holdings` has not been queried yet
      const coinTrades = activities
        .filter(
          (act) =>
            (act.type === 'BUY' || act.type === 'SELL') &&
            (act.empireId === targetId ||
              (act.ticker === plot.ticker && act.coord === plot.coord))
        )
        .slice()
        .sort((a, b) => a.timestamp - b.timestamp);

      for (const tr of coinTrades) {
        if (!tr.actorWallet || !tr.sharesAmount) continue;
        const prev = balanceByWallet.get(tr.actorWallet) ?? 0;
        const next =
          tr.type === 'BUY'
            ? prev + tr.sharesAmount
            : Math.max(0, prev - tr.sharesAmount);
        balanceByWallet.set(tr.actorWallet, next);
      }
    }

    // Ensure 20% Admin Share Allocation appears if present on the Empire
    if ((plot.adminFreeShares ?? 0) > 0 && adminWallet && !balanceByWallet.has(adminWallet)) {
      balanceByWallet.set(adminWallet, plot.adminFreeShares);
    }

    // Ensure connected user's immediate post-trade share holding is reflected
    if (wallet.address) {
      if (wallet.address === adminWallet) {
        const adminAlloc = plot.adminFreeShares ?? 0;
        if (userShares + adminAlloc > 0) {
          balanceByWallet.set(wallet.address, Math.max(userShares + adminAlloc, balanceByWallet.get(wallet.address) ?? 0));
        }
      } else if (userShares > 0) {
        balanceByWallet.set(wallet.address, userShares);
      } else if (supabaseHoldings.length === 0) {
        balanceByWallet.delete(wallet.address);
      }
    }

    const holders: TopHolderRow[] = Array.from(balanceByWallet.entries())
      .filter(([, sh]) => sh > 0.001)
      .map(([addr, sh]) => {
        const isYou = Boolean(wallet.address && addr === wallet.address);
        const isAdminAlloc = Boolean(
          (plot.adminFreeShares ?? 0) > 0 && addr === adminWallet
        );
        const isCreator = Boolean(creatorWallet && addr === creatorWallet);
        let label: string | undefined;
        if (isYou && isAdminAlloc) label = 'You · Admin 20%';
        else if (isYou) label = 'You';
        else if (isAdminAlloc) label = 'Admin · 20%';
        else if (isCreator) label = 'Creator';

        return {
          wallet: addr,
          label,
          shares: sh,
          pctSupply: (sh / totalSupply) * 100,
          valueUsdt: sh * plot.currentPrice,
          isYou,
          isCreator,
        };
      })
      .sort((a, b) => b.shares - a.shares);

    return {
      totalSupply,
      curveFilledPct,
      remainingCurveShares,
      holders,
    };
  }, [plot, activities, supabaseHoldings, wallet.address, userShares, adminWallet]);

  if (!plot || !plot.claimed) return null;

  const resolvedCreatorWallet =
    plot.creatorWallet || plot.ownerWallet || ADMIN_PHANTOM_WALLET;
  const marketCap = plot.currentPrice * (plot.totalSupply || TOTAL_PLOT_SUPPLY);
  const baseFloor =
    plot.initialPriceUsdt && plot.initialPriceUsdt > 0
      ? plot.initialPriceUsdt
      : BASE_FLOOR_PRICE_USDT;
  const gainFromFloorPct =
    baseFloor > 0 ? ((plot.currentPrice - baseFloor) / baseFloor) * 100 : 0;
  const rank = currentIdx >= 0 ? currentIdx + 1 : 1;

  const handleExecuteBuy = async () => {
    setFeedbackMsg(null);
    setLastConfirmedSig(null);
    if (!wallet.connected) {
      onOpenWalletModal();
      return;
    }
    if (buyUsdt <= 0) {
      setFeedbackTone('error');
      setFeedbackMsg('Enter a valid USDC amount.');
      return;
    }
    if ((wallet.solBalance ?? 0) < MIN_SOL_FOR_GAS) {
      setFeedbackTone('error');
      setFeedbackMsg(
        `At least ${MIN_SOL_FOR_GAS} SOL is required for Solana gas fees (current: ${(
          wallet.solBalance ?? 0
        ).toFixed(4)} SOL).`
      );
      return;
    }
    if (buyUsdt > wallet.usdtBalance) {
      setFeedbackTone('error');
      setFeedbackMsg('Insufficient SPL-USDC balance. Deposit USDC or swap SOL in Wallet.');
      return;
    }

    const received = buyQuote?.sharesReceived ?? 0;
    setIsSubmittingTrade(true);
    const res = await onBuy(plot.id, buyUsdt);
    setIsSubmittingTrade(false);

    if (!res.ok) {
      setFeedbackTone('error');
      setFeedbackMsg(res.error || 'Solana transaction failed or was rejected.');
      return;
    }

    setFeedbackTone('success');
    setLastConfirmedSig(res.txSignature ?? null);
    spawnFloatingPop(
      `+${formatShares(received)} $${plot.ticker}`,
      `-${formatUsdt(buyUsdt)} USDC`,
      'buy'
    );
    setFeedbackMsg(`Confirmed & bought ${formatFullShares(received)} $${plot.ticker} shares.`);
  };

  const handleExecuteSell = async () => {
    setFeedbackMsg(null);
    setLastConfirmedSig(null);
    if (!wallet.connected) {
      onOpenWalletModal();
      return;
    }
    if (sellShares <= 0) {
      setFeedbackTone('error');
      setFeedbackMsg('Enter share amount to sell.');
      return;
    }
    if (sellShares > userShares) {
      setFeedbackTone('error');
      setFeedbackMsg(`You only hold ${formatFullShares(userShares)} $${plot.ticker} shares.`);
      return;
    }
    if ((wallet.solBalance ?? 0) < MIN_SOL_FOR_GAS) {
      setFeedbackTone('error');
      setFeedbackMsg(
        `At least ${MIN_SOL_FOR_GAS} SOL is required for Solana gas fees (current: ${(
          wallet.solBalance ?? 0
        ).toFixed(4)} SOL).`
      );
      return;
    }

    const netUsdt = sellQuote?.netPayoutUsdt ?? 0;
    setIsSubmittingTrade(true);
    const res = await onSell(plot.id, sellShares);
    setIsSubmittingTrade(false);

    if (!res.ok) {
      setFeedbackTone('error');
      setFeedbackMsg(res.error || 'Solana transaction failed or was rejected.');
      return;
    }

    setFeedbackTone('success');
    setLastConfirmedSig(res.txSignature ?? null);
    spawnFloatingPop(
      `+${formatUsdt(netUsdt)} USDC`,
      `-${formatShares(sellShares)} $${plot.ticker}`,
      'sell'
    );
    setFeedbackMsg(`Confirmed & sold ${formatFullShares(sellShares)} $${plot.ticker} shares.`);
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#000000] cyber-grid-bg text-slate-100 pb-16">
      {/* Sticky Top Header */}
      <header className="sticky top-0 z-40 bg-black/90 backdrop-blur-xl border-b border-white/[0.08]">
        <div className="max-w-6xl mx-auto px-3 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 sm:gap-3.5 min-w-0">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] px-3.5 rounded-full bg-[#111216] hover:bg-[#191b22] border border-white/[0.1] hover:border-[#4ade80]/50 text-xs font-bold text-slate-200 hover:text-[#4ade80] flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-all active:scale-95"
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
                      <span>KING OF THE EMPIRE</span>
                    </span>
                  )}
                  {gainFromFloorPct >= 20 && rank !== 1 && (
                    <span className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#facc15]/15 border border-[#facc15]/40 text-[#facc15] font-mono text-[10px] font-bold whitespace-nowrap shrink-0">
                      <Flame className="w-3 h-3" />
                      <span>HOT</span>
                    </span>
                  )}
                </div>
                <div className="hidden sm:flex items-center gap-2 font-mono text-[10px] text-slate-400">
                  <span>1B Shares</span>
                  {/^[A-J](10|[1-9])$/.test(plot.coord) && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-[#4ade80]">Plot {plot.coord}</span>
                    </>
                  )}
                  <span aria-hidden="true">·</span>
                  <span>Founder {shortenAddress(resolvedCreatorWallet)}</span>
                </div>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0 ml-auto">
            {allEmpires.length > 1 && (
              <>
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
              </>
            )}

            {wallet.connected ? (
              <div className="flex items-center rounded-xl bg-[#1c1e26] border border-[#4ade80]/45 p-0.5">
                <button
                  type="button"
                  onClick={() => onOpenProfileDrawer('none')}
                  className="min-h-[34px] px-2.5 rounded-lg hover:bg-[#252834] font-mono text-xs font-extrabold text-white flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Wallet className="w-3.5 h-3.5 text-[#4ade80] shrink-0" />
                  <span>{formatUsdt(wallet.usdtBalance)} USDC</span>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenProfileDrawer('deposit')}
                  className="min-h-[34px] px-2 rounded-lg bg-[#4ade80] text-[#15161b] font-extrabold text-xs flex items-center gap-1 whitespace-nowrap"
                >
                  <Plus className="w-3 h-3 stroke-[2.8]" />
                  <span className="hidden sm:inline">Deposit</span>
                </button>
              </div>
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

      <main className="w-full max-w-7xl mx-auto px-3 sm:px-6 pt-4 flex flex-col gap-5">
        {allEmpires.length > 1 && (
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            {allEmpires.map((emp, idx) => {
              const isActive = (emp.empireId || emp.id) === (plot.empireId || plot.id);
              return (
                <button
                  key={emp.id}
                  ref={isActive ? carouselActiveRef : null}
                  type="button"
                  onClick={() => onSelectEmpire(emp.id)}
                  className={`min-h-[38px] px-2.5 py-1 rounded-xl border flex items-center gap-2 shrink-0 transition-all active:scale-95 ${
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
        )}

        {/* Pump.fun 2-Column Coin Page Grid (Left: Chart + Trades/Holders, Right: Buy/Sell + Bonding Curve + Coin Info) */}
        <div className="grid grid-cols-1 lg:grid-cols-[1.55fr_0.95fr] gap-5 items-start">
          {/* LEFT COLUMN */}
          <div className="flex flex-col gap-5 min-w-0">
            {/* Compact Pump.fun Stats Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div className="rounded-xl bg-[#0d0e12] border border-white/[0.08] p-3">
                <div className="text-[11px] font-mono text-slate-400">price</div>
                <div className="mt-1 flex items-baseline gap-1.5">
                  <span className="font-mono text-sm sm:text-base font-extrabold text-[#4ade80] tabular-nums">
                    {formatSharePrice(plot.currentPrice)}
                  </span>
                  <span className="font-mono text-[10px] font-bold text-[#4ade80] tabular-nums">
                    +{gainFromFloorPct.toFixed(1)}%
                  </span>
                </div>
              </div>

              <div className="rounded-xl bg-[#0d0e12] border border-white/[0.08] p-3">
                <div className="text-[11px] font-mono text-slate-400">market cap</div>
                <div className="mt-1 font-mono text-sm sm:text-base font-extrabold text-white tabular-nums">
                  {formatCompactUsdt(marketCap)}
                </div>
              </div>

              <div className="rounded-xl bg-[#0d0e12] border border-white/[0.08] p-3">
                <div className="text-[11px] font-mono text-slate-400">liquidity</div>
                <div className="mt-1 font-mono text-sm sm:text-base font-extrabold text-[#facc15] tabular-nums">
                  {formatUsdt(plot.liquidityPoolUsdt)}
                </div>
              </div>

              <div className="rounded-xl bg-[#0d0e12] border border-white/[0.08] p-3">
                <div className="text-[11px] font-mono text-slate-400">volume</div>
                <div className="mt-1 font-mono text-sm sm:text-base font-extrabold text-white tabular-nums">
                  {formatCompactUsdt(plot.volume24hUsdt)}
                </div>
              </div>
            </div>

            {/* Interactive Candlestick / Area Chart */}
            <section aria-label="Live Price Chart">
              <SvgPriceChart plot={plot} tall />
            </section>

            {/* Sub-Tabs: Callouts | Holders | About | Pairs */}
            <section
              aria-label="Empire Details"
              className="rounded-2xl bg-[#0d0e12] border border-white/[0.08] overflow-hidden"
            >
              <div className="px-3 sm:px-4 pt-2.5 border-b border-white/[0.08] flex items-center justify-between gap-3">
                <div className="flex items-center gap-5 overflow-x-auto no-scrollbar">
                  {(
                    [
                      { id: 'callouts', label: `Callouts (${liveTrades.length})`, Icon: Megaphone },
                      { id: 'holders', label: `Holders (${poolStats.holders.length})`, Icon: Users },
                      { id: 'about', label: 'About', Icon: Info },
                      { id: 'pairs', label: 'Pairs', Icon: Layers },
                    ] as const
                  ).map(({ id, label, Icon }) => {
                    const active = detailTab === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setDetailTab(id)}
                        className={`relative pb-2.5 pt-1 font-display text-xs sm:text-sm font-bold flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                          active ? 'text-white' : 'text-slate-500 hover:text-slate-300'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5 shrink-0" />
                        <span>{label}</span>
                        {active && (
                          <span className="absolute left-0 right-0 bottom-0 h-[2px] rounded-full bg-[#4ade80]" />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {detailTab === 'callouts' && (
                <div className="flex flex-col divide-y divide-white/[0.06]">
                  {/* Founder / Holder Callouts Feed */}
                  <div className="p-3.5 sm:p-4 bg-[#090a0e] flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 font-mono text-[11px] font-bold text-[#4ade80]">
                        {userShares > 0.001 || wallet.address === resolvedCreatorWallet ? (
                          <Unlock className="w-3.5 h-3.5 shrink-0" />
                        ) : (
                          <Lock className="w-3.5 h-3.5 text-[#facc15] shrink-0" />
                        )}
                        <span>
                          {userShares > 0.001 || wallet.address === resolvedCreatorWallet
                            ? 'Holders Only Alpha Unlocked'
                            : 'Holders Only Alpha Locked'}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-slate-300 leading-relaxed">
                        {userShares > 0.001 || wallet.address === resolvedCreatorWallet
                          ? `Founder ${shortenAddress(resolvedCreatorWallet)} · Curve ${poolStats.curveFilledPct.toFixed(1)}% filled · Pool liquidity ${formatUsdt(plot.liquidityPoolUsdt)} USDC.`
                          : `Buy any amount of $${plot.ticker} shares to unlock live holder callouts and founder momentum signals.`}
                      </p>
                    </div>
                  </div>

                  <div className="overflow-x-auto">
                    {liveTrades.length === 0 ? (
                      <div className="p-8 text-center text-xs font-mono text-slate-400">
                        No trade callouts on ${plot.ticker} yet. Place the first buy on the right!
                      </div>
                    ) : (
                      <table className="w-full text-left text-xs min-w-[560px]">
                        <thead className="bg-[#15161b] text-slate-400 font-mono text-[11px] border-b border-[#2a2c38]">
                          <tr>
                            <th className="py-3 px-4 font-semibold">account</th>
                            <th className="py-3 px-3 font-semibold">callout</th>
                            <th className="py-3 px-3 font-semibold text-right">USDC</th>
                            <th className="py-3 px-3 font-semibold text-right">{plot.ticker}</th>
                            <th className="py-3 px-3 font-semibold text-right">time</th>
                            <th className="py-3 px-4 font-semibold text-right">tx</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#2a2c38]">
                          {liveTrades.map((row) => {
                            const isBuy = row.side === 'BUY';
                            const isMe = wallet.address && row.wallet === wallet.address;
                            return (
                              <tr key={row.id} className="hover:bg-[#22242e]/80 transition-colors">
                                <td className="py-2.5 px-4 font-mono text-sky-300 whitespace-nowrap">
                                  <span>{shortenAddress(row.wallet)}</span>
                                  {isMe && (
                                    <span className="ml-1.5 text-[10px] font-bold text-[#4ade80]">
                                      (you)
                                    </span>
                                  )}
                                </td>
                                <td className="py-2.5 px-3 whitespace-nowrap">
                                  <span
                                    className={`font-mono text-xs font-extrabold ${
                                      isBuy ? 'text-[#4ade80]' : 'text-[#f87171]'
                                    }`}
                                  >
                                    {isBuy ? 'buy' : 'sell'}
                                  </span>
                                </td>
                                <td className="py-2.5 px-3 text-right font-mono font-bold text-white tabular-nums whitespace-nowrap">
                                  {formatUsdt(row.usdtAmount)}
                                </td>
                                <td className="py-2.5 px-3 text-right font-mono text-slate-200 tabular-nums whitespace-nowrap">
                                  {formatShares(row.sharesAmount)}
                                </td>
                                <td className="py-2.5 px-3 text-right font-mono text-slate-400 tabular-nums whitespace-nowrap">
                                  {formatTimeAgo(row.timestamp)}
                                </td>
                                <td className="py-2.5 px-4 text-right whitespace-nowrap">
                                  {row.txSignature ? (
                                    <a
                                      href={`https://solscan.io/tx/${row.txSignature}`}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex items-center gap-1 font-mono text-[11px] text-slate-300 hover:text-[#4ade80] hover:underline"
                                    >
                                      <span>{row.txSignature.slice(0, 6)}</span>
                                      <ExternalLink className="w-3 h-3" />
                                    </a>
                                  ) : (
                                    <span className="text-slate-500 font-mono text-[11px]">—</span>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    )}
                  </div>
                </div>
              )}

              {detailTab === 'holders' && (
                <div className="overflow-x-auto">
                  {poolStats.holders.length === 0 ? (
                    <div className="p-8 text-center text-xs font-mono text-slate-400">
                      No shareholders yet. 100% of {formatShares(BONDING_CURVE_CAP_SHARES)} curve shares are available.
                    </div>
                  ) : (
                    <table className="w-full text-left text-xs min-w-[480px]">
                      <thead className="bg-[#15161b] text-slate-400 font-mono text-[11px] border-b border-[#2a2c38]">
                        <tr>
                          <th className="py-3 px-4 font-semibold">#</th>
                          <th className="py-3 px-3 font-semibold">shareholder</th>
                          <th className="py-3 px-3 font-semibold text-right">shares</th>
                          <th className="py-3 px-3 font-semibold text-right">percentage</th>
                          <th className="py-3 px-4 font-semibold text-right">value</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#2a2c38]">
                        {poolStats.holders.map((holder, idx) => (
                          <tr
                            key={`${holder.wallet}-${idx}`}
                            className="hover:bg-[#22242e]/80 transition-colors"
                          >
                            <td className="py-2.5 px-4 font-mono text-slate-400 tabular-nums">
                              {idx + 1}
                            </td>
                            <td className="py-2.5 px-3 font-mono text-sky-300 whitespace-nowrap">
                              <span>{shortenAddress(holder.wallet)}</span>
                              {holder.label && (
                                <span
                                  className={`ml-1.5 text-[10px] font-bold ${
                                    holder.isYou ? 'text-[#4ade80]' : 'text-[#facc15]'
                                  }`}
                                >
                                  ({holder.label})
                                </span>
                              )}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono text-white tabular-nums whitespace-nowrap">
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
                  )}
                </div>
              )}

              {detailTab === 'about' && (
                <div className="p-4 flex flex-col gap-3 text-xs font-mono">
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                    <div className="rounded-xl bg-[#090a0e] border border-white/[0.06] p-3">
                      <div className="text-[10px] text-slate-500">Fixed Supply</div>
                      <div className="mt-1 font-bold text-white tabular-nums">
                        1,000,000,000
                      </div>
                    </div>
                    <div className="rounded-xl bg-[#090a0e] border border-white/[0.06] p-3">
                      <div className="text-[10px] text-slate-500">Curve / Admin Split</div>
                      <div className="mt-1 font-bold text-[#4ade80]">
                        {plot.adminFreeShares > 0 ? '80% / 20%' : '100% / 0%'}
                      </div>
                    </div>
                    <div className="rounded-xl bg-[#090a0e] border border-white/[0.06] p-3">
                      <div className="text-[10px] text-slate-500">10x10 Field Plot</div>
                      <div className="mt-1 font-bold text-white">{plot.coord}</div>
                    </div>
                  </div>
                  <div className="rounded-xl bg-[#090a0e] border border-white/[0.06] p-3 flex flex-col gap-1.5">
                    <div className="flex justify-between">
                      <span className="text-slate-400">Founder Wallet</span>
                      <span className="text-sky-300">{shortenAddress(resolvedCreatorWallet)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">Creator Reward</span>
                      <span className="text-[#facc15]">0.3% Creator Reward</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">Graduation Target</span>
                      <span className="text-white">{formatCompactUsdt(GRADUATION_MC_USDT)} MC</span>
                    </div>
                  </div>
                </div>
              )}

              {detailTab === 'pairs' && (
                <div className="p-4 flex flex-col gap-3 text-xs font-mono">
                  <div className="rounded-xl bg-[#090a0e] border border-white/[0.06] p-3.5 flex items-center justify-between gap-3">
                    <div>
                      <div className="font-display text-sm font-extrabold text-white">
                        ${plot.ticker} / SPL-USDC
                      </div>
                      <div className="text-[10px] text-slate-400 mt-0.5">
                        Solana Mainnet Bonding Curve · Mint {shortenAddress(SOLANA_USDC_MINT)}
                      </div>
                    </div>
                    <span className="px-2 py-1 rounded-md bg-[#4ade80]/15 text-[#4ade80] font-bold text-[11px]">
                      ACTIVE
                    </span>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                    <div className="rounded-xl bg-[#090a0e] border border-white/[0.06] p-3">
                      <div className="text-[10px] text-slate-500">Pool Liquidity</div>
                      <div className="mt-1 font-bold text-[#facc15] tabular-nums">
                        {formatUsdt(plot.liquidityPoolUsdt)}
                      </div>
                    </div>
                    <div className="rounded-xl bg-[#090a0e] border border-white/[0.06] p-3">
                      <div className="text-[10px] text-slate-500">24h Volume</div>
                      <div className="mt-1 font-bold text-white tabular-nums">
                        {formatUsdt(plot.volume24hUsdt)}
                      </div>
                    </div>
                    <div className="rounded-xl bg-[#090a0e] border border-white/[0.06] p-3">
                      <div className="text-[10px] text-slate-500">Floor Price</div>
                      <div className="mt-1 font-bold text-slate-300 tabular-nums">
                        {formatSharePrice(baseFloor)}
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </section>
          </div>

          {/* RIGHT SIDEBAR: BUY / SELL SHARES + BONDING CURVE + EMPIRE CARD */}
          <aside className="flex flex-col gap-4 lg:sticky lg:top-20">
            {/* BUY / SELL Shares Box */}
            <section
              aria-label="Buy and Sell Shares"
              className="relative rounded-2xl bg-[#0d0e12] border border-white/[0.08] p-4 flex flex-col gap-3.5"
            >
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

              <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#15161b] border border-[#2a2c38]">
                <button
                  type="button"
                  onClick={() => {
                    setTradeTab('buy');
                    setFeedbackMsg(null);
                  }}
                  className={`min-h-[42px] rounded-lg font-mono text-sm font-extrabold flex items-center justify-center gap-1.5 transition-all active:scale-95 ${
                    tradeTab === 'buy'
                      ? 'bg-[#4ade80] text-[#15161b]'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <ArrowUpRight className="w-4 h-4 stroke-[2.5]" />
                  <span>BUY Shares</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTradeTab('sell');
                    setFeedbackMsg(null);
                  }}
                  className={`min-h-[42px] rounded-lg font-mono text-sm font-extrabold flex items-center justify-center gap-1.5 transition-all active:scale-95 ${
                    tradeTab === 'sell'
                      ? 'bg-[#f87171] text-[#15161b]'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <ArrowDownRight className="w-4 h-4 stroke-[2.5]" />
                  <span>SELL Shares</span>
                </button>
              </div>

              <div className="flex items-center justify-between text-[11px] font-mono text-slate-400 px-1">
                <span>your {plot.ticker} shares</span>
                <span className="text-white font-bold tabular-nums">
                  {formatShares(userShares)} ({formatUsdt(userShares * plot.currentPrice)})
                </span>
              </div>

              {tradeTab === 'buy' && buyQuote && (
                <div className="flex flex-col gap-3">
                  <div>
                    <div className="flex items-center justify-between text-[11px] font-mono text-slate-400 mb-1">
                      <label htmlFor="buy-usdt-input">amount (USDC)</label>
                      <span className="tabular-nums">bal: {formatUsdt(wallet.usdtBalance)}</span>
                    </div>
                    <div className="relative">
                      <input
                        id="buy-usdt-input"
                        type="number"
                        min="0.01"
                        step="any"
                        value={buyAmountStr}
                        onChange={(e) => setBuyAmountStr(e.target.value)}
                        className="w-full h-11 rounded-xl bg-[#15161b] border border-[#2a2c38] focus:border-[#4ade80] focus:outline-none px-3.5 pr-16 font-mono text-sm font-bold text-white tabular-nums"
                      />
                      <span className="absolute right-3.5 top-1/2 -translate-y-1/2 font-mono text-xs font-bold text-[#4ade80]">
                        USDC
                      </span>
                    </div>

                    <div className="grid grid-cols-4 gap-1.5 mt-2">
                      {[
                        { label: 'reset', val: 0 },
                        { label: '$5', val: 5 },
                        { label: '$20', val: 20 },
                        { label: '$50', val: 50 },
                      ].map((chip) => (
                        <button
                          key={chip.label}
                          type="button"
                          onClick={() => setBuyAmountStr(String(chip.val))}
                          className="min-h-[34px] rounded-lg bg-[#15161b] hover:bg-[#252834] border border-[#2a2c38] font-mono text-[11px] font-bold text-slate-200 transition-all active:scale-95"
                        >
                          {chip.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="rounded-xl bg-[#15161b] border border-[#2a2c38] p-3 flex flex-col gap-1.5 font-mono text-[11px]">
                    <div className="flex justify-between">
                      <span className="text-slate-400">you receive</span>
                      <span className="font-bold text-white tabular-nums">
                        {formatShares(buyQuote.sharesReceived)} ${plot.ticker}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">bonding curve pool</span>
                      <span className="text-slate-200 tabular-nums">
                        {formatUsdt(buyQuote.netCurveUsdt)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">
                        {(CREATOR_REWARD_PCT * 100).toFixed(1)}% Creator Reward
                      </span>
                      <span className="text-[#4ade80] tabular-nums">
                        {formatUsdt(buyQuote.creatorRewardUsdt, 4)}
                      </span>
                    </div>
                  </div>

                  {/* Holders only callout unlock card directly above the green Buy button */}
                  {(() => {
                    const isHolderUnlocked =
                      userShares > 0.001 ||
                      Boolean(wallet.address && wallet.address === resolvedCreatorWallet);
                    return (
                      <button
                        type="button"
                        onClick={() => setDetailTab('callouts')}
                        className={`w-full text-left rounded-xl border p-3 flex items-center justify-between gap-3 transition-colors ${
                          isHolderUnlocked
                            ? 'bg-[#4ade80]/10 border-[#4ade80]/35 hover:bg-[#4ade80]/15'
                            : 'bg-[#121318] border-white/[0.1] hover:border-white/[0.2]'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div
                            className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                              isHolderUnlocked
                                ? 'bg-[#4ade80]/20 text-[#4ade80]'
                                : 'bg-[#facc15]/15 text-[#facc15]'
                            }`}
                          >
                            {isHolderUnlocked ? (
                              <Unlock className="w-4 h-4" />
                            ) : (
                              <Lock className="w-4 h-4" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="font-display text-xs font-extrabold text-white truncate">
                              {isHolderUnlocked
                                ? 'Holders only · Callouts unlocked'
                                : 'Holders only'}
                            </div>
                            <div className="font-mono text-[10px] text-slate-400 truncate">
                              {isHolderUnlocked
                                ? `${liveTrades.length} live callouts · View alpha`
                                : `Buy $${plot.ticker} to unlock holder callouts`}
                            </div>
                          </div>
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded font-mono text-[10px] font-bold shrink-0 ${
                            isHolderUnlocked
                              ? 'bg-[#4ade80]/20 text-[#4ade80]'
                              : 'bg-white/[0.08] text-slate-300'
                          }`}
                        >
                          {poolStats.holders.length} holders
                        </span>
                      </button>
                    );
                  })()}

                  <button
                    type="button"
                    onClick={() => void handleExecuteBuy()}
                    disabled={isSubmittingTrade}
                    className={`w-full min-h-[48px] rounded-xl font-extrabold text-sm flex items-center justify-center gap-2 transition-all ${
                      isSubmittingTrade
                        ? 'bg-[#4ade80]/60 text-[#15161b] cursor-wait'
                        : 'bg-[#4ade80] hover:brightness-110 text-[#15161b] shadow-[0_0_24px_rgba(74,222,128,0.35)] active:scale-[0.98]'
                    }`}
                  >
                    {!wallet.connected ? (
                      <>
                        <Wallet className="w-4 h-4" />
                        <span>log in to trade</span>
                      </>
                    ) : isSubmittingTrade ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Confirming on Solana...</span>
                      </>
                    ) : (
                      <span>BUY {plot.ticker} Shares</span>
                    )}
                  </button>
                </div>
              )}

              {tradeTab === 'sell' && sellQuote && (
                <div className="flex flex-col gap-3">
                  <div>
                    <div className="flex items-center justify-between text-[11px] font-mono text-slate-400 mb-1">
                      <label htmlFor="sell-shares-input">shares ({plot.ticker})</label>
                      <span className="tabular-nums">held: {formatShares(userShares)}</span>
                    </div>
                    <div className="relative">
                      <input
                        id="sell-shares-input"
                        type="number"
                        min="1"
                        step="any"
                        value={sellSharesStr}
                        onChange={(e) => setSellSharesStr(e.target.value)}
                        className="w-full h-11 rounded-xl bg-[#15161b] border border-[#2a2c38] focus:border-[#f87171] focus:outline-none px-3.5 pr-16 font-mono text-sm font-bold text-white tabular-nums"
                      />
                      <span className="absolute right-3.5 top-1/2 -translate-y-1/2 font-mono text-xs font-bold text-[#f87171]">
                        ${plot.ticker}
                      </span>
                    </div>

                    <div className="grid grid-cols-4 gap-1.5 mt-2">
                      {[0.25, 0.5, 0.75, 1].map((pct) => (
                        <button
                          key={pct}
                          type="button"
                          onClick={() => setSellSharesStr(String(Math.floor(userShares * pct)))}
                          className="min-h-[34px] rounded-lg bg-[#15161b] hover:bg-[#f87171]/20 border border-[#2a2c38] font-mono text-[11px] font-bold text-slate-200 transition-all active:scale-95"
                        >
                          {pct === 1 ? '100%' : `${pct * 100}%`}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="rounded-xl bg-[#15161b] border border-[#2a2c38] p-3 flex flex-col gap-1.5 font-mono text-[11px]">
                    <div className="flex justify-between">
                      <span className="text-slate-400">you receive</span>
                      <span className="font-bold text-[#4ade80] tabular-nums">
                        {formatUsdt(sellQuote.netPayoutUsdt)} USDC
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">
                        {(CREATOR_REWARD_PCT * 100).toFixed(1)}% Creator Reward
                      </span>
                      <span className="text-[#facc15] tabular-nums">
                        {formatUsdt(sellQuote.creatorRewardUsdt, 4)}
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => void handleExecuteSell()}
                    disabled={isSubmittingTrade}
                    className={`w-full min-h-[48px] rounded-xl font-extrabold text-sm flex items-center justify-center gap-2 transition-all ${
                      isSubmittingTrade
                        ? 'bg-[#f87171]/60 text-[#15161b] cursor-wait'
                        : 'bg-[#f87171] hover:brightness-110 text-[#15161b] shadow-[0_0_24px_rgba(248,113,113,0.35)] active:scale-[0.98]'
                    }`}
                  >
                    {!wallet.connected ? (
                      <>
                        <Wallet className="w-4 h-4" />
                        <span>log in to sell</span>
                      </>
                    ) : isSubmittingTrade ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Confirming on Solana...</span>
                      </>
                    ) : (
                      <span>SELL {plot.ticker} Shares</span>
                    )}
                  </button>
                </div>
              )}

              {wallet.connected && (wallet.solBalance ?? 0) < MIN_SOL_FOR_GAS && (
                <div className="px-3 py-2 rounded-xl bg-[#facc15]/10 border border-[#facc15]/35 font-mono text-[11px] text-[#facc15] flex items-center gap-2">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    Gas check: deposit at least {MIN_SOL_FOR_GAS} SOL on Solana to trade ({(wallet.solBalance ?? 0).toFixed(4)} SOL).
                  </span>
                </div>
              )}

              {feedbackMsg && (
                <div
                  className={`px-3 py-2 rounded-xl border font-mono text-xs flex items-center justify-between gap-2 ${
                    feedbackTone === 'error'
                      ? 'bg-[#f87171]/15 border-[#f87171]/40 text-rose-200'
                      : 'bg-[#4ade80]/10 border-[#4ade80]/35 text-[#4ade80]'
                  }`}
                >
                  <span>{feedbackMsg}</span>
                  {lastConfirmedSig && feedbackTone === 'success' && (
                    <a
                      href={`https://solscan.io/tx/${lastConfirmedSig}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-bold text-white hover:underline shrink-0"
                    >
                      <span>Solscan</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>
              )}
            </section>

            {/* Bonding Curve Progress Card */}
            <div className="rounded-2xl bg-[#0d0e12] border border-white/[0.08] p-4 flex flex-col gap-2.5">
              <div className="flex items-center justify-between font-mono text-xs">
                <span className="font-bold text-white">
                  bonding curve progress: {poolStats.curveFilledPct.toFixed(1)}%
                </span>
              </div>
              <div className="h-3 w-full rounded-full bg-[#15161b] border border-[#2a2c38] overflow-hidden">
                <div
                  className="h-full bg-[#4ade80] transition-all duration-300"
                  style={{ width: `${Math.max(3, poolStats.curveFilledPct)}%` }}
                />
              </div>
              <p className="text-[11px] font-mono text-slate-400 leading-relaxed">
                When market cap reaches {formatCompactUsdt(GRADUATION_MC_USDT)}, all liquidity graduates. Remaining on curve:{' '}
                <span className="text-white">
                  {formatShares(poolStats.remainingCurveShares)} ${plot.ticker}
                </span>
              </p>
            </div>

            {/* Empire Card & 0.3% Creator Reward Badge */}
            <div className="rounded-2xl bg-[#0d0e12] border border-white/[0.08] p-4 flex flex-col gap-3">
              <div className="flex items-start gap-3">
                <div className="w-16 h-16 rounded-xl overflow-hidden shrink-0 bg-[#15161b]">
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
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-display font-extrabold text-sm text-white truncate">
                        {plot.empireName} (${plot.ticker})
                      </div>
                      <div className="font-mono text-[11px] text-sky-300 truncate mt-0.5">
                        founder: {shortenAddress(resolvedCreatorWallet)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        try {
                          const raw = localStorage.getItem('territoryx_followed_creators_v1');
                          const arr: string[] = raw ? JSON.parse(raw) : [];
                          const next = isFollowingCreator
                            ? arr.filter((w) => w !== resolvedCreatorWallet)
                            : Array.from(new Set([...arr, resolvedCreatorWallet]));
                          localStorage.setItem(
                            'territoryx_followed_creators_v1',
                            JSON.stringify(next)
                          );
                          setIsFollowingCreator(!isFollowingCreator);
                        } catch {
                          // ignore
                        }
                      }}
                      className={`min-h-[30px] px-2.5 rounded-full font-mono text-[10px] font-bold flex items-center gap-1 shrink-0 transition-all active:scale-95 ${
                        isFollowingCreator
                          ? 'bg-white/10 text-white border border-white/20'
                          : 'bg-white text-black hover:bg-slate-200'
                      }`}
                    >
                      {isFollowingCreator ? (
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
                  <div className="mt-1.5 inline-flex items-center px-2 py-0.5 rounded bg-[#facc15]/15 border border-[#facc15]/40 font-mono text-[10px] font-bold text-[#facc15]">
                    0.3% Creator Reward on every trade
                  </div>
                </div>
              </div>

              <div className="pt-2.5 border-t border-[#2a2c38] flex items-center justify-between gap-2 text-[10px] font-mono text-slate-400">
                <span className="text-[#facc15] font-bold tabular-nums">
                  Earned: {formatUsdt(plot.creatorRewardsEarned ?? 0, 4)} USDC
                </span>
                <span className="flex items-center gap-1 truncate">
                  <ShieldCheck className="w-3.5 h-3.5 text-[#4ade80] shrink-0" />
                  <span>0.3% Creator Reward</span>
                </span>
              </div>
            </div>
          </aside>
        </div>
      </main>
    </div>
  );
};
