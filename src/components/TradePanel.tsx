import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Crown,
  ExternalLink,
  ImagePlus,
  Info,
  Layers,
  Loader2,
  Lock,
  Megaphone,
  MessageSquareReply,
  Share2,
  ShieldCheck,
  Star,
  Swords,
  ThumbsUp,
  Unlock,
  UserCheck,
  UserPlus,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import {
  BASE_FLOOR_PRICE_USDT,
  BONDING_CURVE_CAP_SHARES,
  BUY_MAX_GAS_RESERVE_SOL,
  CREATOR_REWARD_PCT,
  isSafeImageUrl,
  MIN_SOL_FOR_GAS,
  PROGRAM_ID,
  PROGRAM_SHORT,
  TOTAL_PLOT_SUPPLY,
} from '../config/constants';
import {
  formatWarCountdown,
  useGlobalClock,
} from '../context/GlobalClockContext';
import {
  ActivityEvent,
  EmpireComment,
  Plot,
  SupabaseUserHolding,
  UserHolding,
  WalletState,
} from '../types/territory';
import { EmpireWar } from '../types/war';
import { resolveEmpireFeeProfile } from '../utils/warFeeRules';
import {
  calculateBuyQuote,
  calculateSellQuote,
  formatCompactUsdt,
  formatFullShares,
  formatShares,
  formatUsdt,
  getEffectiveSlope,
  shortenAddress,
} from '../utils/bondingCurve';
import {
  deleteEmpireCommentUpvoteInSupabase,
  fetchAllHoldingsForEmpireFromSupabase,
  fetchEmpireCommentsFromSupabase,
  insertEmpireCommentInSupabase,
  insertEmpireCommentUpvoteInSupabase,
  subscribeToEmpireComments,
} from '../utils/supabaseClient';
import { getWarriorGamerTag } from '../utils/warriorIdentity';
import { EmpireAvatar } from './EmpireAvatar';
import { WarriorAvatar } from './WarriorAvatar';
import { ContractVerifiedBadge } from './ContractVerifiedBadge';
import { SvgPriceChart } from './SvgPriceChart';
import {
  deriveEmpirePoolPda,
  fetchEmpirePoolState,
  getDevnetSolscanUrl,
  type OnChainEmpirePoolState,
} from '../lib/territoryContract';

interface TradePanelProps {
  plot: Plot | null;
  allEmpires: Plot[];
  activities: ActivityEvent[];
  initialTab?: 'buy' | 'sell';
  onSelectEmpire: (plotId: string) => void;
  onClose: () => void;
  wallet: WalletState;
  solUsdPrice: number | null;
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
  onWithdrawSol?: (
    toAddress: string,
    amountSol: number
  ) => Promise<{ ok: boolean; txSignature?: string; error?: string }>;
  onOpenWalletModal: () => void;
  onOpenProfileDrawer: (initialAction?: 'none' | 'deposit') => void;
  isAdmin?: boolean;
  wars?: EmpireWar[];
  onChallengeEmpire?: (defenderPlot: Plot) => void;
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

function formatCompactAge(createdAt?: number): string {
  if (!createdAt) return '1d';
  const diffSec = Math.max(60, Math.floor((Date.now() - createdAt) / 1000));
  if (diffSec < 3600) return `${Math.max(1, Math.floor(diffSec / 60))}m`;
  const diffHr = Math.floor(diffSec / 3600);
  if (diffHr < 24) return `${diffHr}h`;
  return `${Math.floor(diffHr / 24)}d`;
}

export const TradePanel: React.FC<TradePanelProps> = ({
  plot,
  allEmpires,
  activities,
  initialTab = 'buy',
  onSelectEmpire,
  onClose,
  wallet,
  solUsdPrice,
  holding,
  adminWallet,
  onBuy,
  onSell,
  onWithdrawSol,
  onOpenWalletModal,
  onOpenProfileDrawer,
  isAdmin = false,
  wars = [],
  onChallengeEmpire,
}) => {
  const { now: clockNow } = useGlobalClock();
  const [tradeTab, setTradeTab] = useState<'buy' | 'sell'>(initialTab);
  const [detailTab, setDetailTab] = useState<'thread' | 'trades' | 'holders' | 'about'>(
    'trades'
  );
  const [threadComments, setThreadComments] = useState<EmpireComment[]>([]);
  const [threadDraft, setThreadDraft] = useState('');
  const [threadImageUrl, setThreadImageUrl] = useState<string>('');
  const [threadImageError, setThreadImageError] = useState<string | null>(null);
  const [replyingToId, setReplyingToId] = useState<string | null>(null);
  const [replyDraft, setReplyDraft] = useState('');
  const threadFileInputRef = useRef<HTMLInputElement | null>(null);
  const [buyAmountStr, setBuyAmountStr] = useState<string>('5');
  const [sellSharesStr, setSellSharesStr] = useState<string>('100000');
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);
  const [feedbackTone, setFeedbackTone] = useState<'success' | 'error'>('success');
  const [lastConfirmedSig, setLastConfirmedSig] = useState<string | null>(null);
  const [isSubmittingTrade, setIsSubmittingTrade] = useState(false);
  const [floatingPops, setFloatingPops] = useState<ModalFloatingPop[]>([]);
  const [supabaseHoldings, setSupabaseHoldings] = useState<SupabaseUserHolding[]>([]);
  const [isFollowingCreator, setIsFollowingCreator] = useState(false);
  const [isStarred, setIsStarred] = useState(false);
  const [copiedAddr, setCopiedAddr] = useState(false);
  const [copiedShare, setCopiedShare] = useState(false);
  const [showQuickBuySheet, setShowQuickBuySheet] = useState(false);
  const [derivedPoolPda, setDerivedPoolPda] = useState<string | null>(plot?.poolPda || null);
  const [onChainPoolState, setOnChainPoolState] =
    useState<OnChainEmpirePoolState | null>(null);
  const [showClaimRewards, setShowClaimRewards] = useState(false);
  const [rewardToAddress, setRewardToAddress] = useState('');
  const [rewardAmountSol, setRewardAmountSol] = useState('');
  const [claimingRewards, setClaimingRewards] = useState(false);
  const [rewardFeedback, setRewardFeedback] = useState<{
    tone: 'success' | 'error';
    text: string;
    txSig?: string;
  } | null>(null);
  const carouselActiveRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    const eid = plot?.empireId || plot?.id;
    if (!eid) {
      setDerivedPoolPda(null);
      setOnChainPoolState(null);
      setThreadComments([]);
      return;
    }
    try {
      const raw = localStorage.getItem(`territoryx_thread_${eid}`);
      const parsed = raw ? JSON.parse(raw) : [];
      setThreadComments(Array.isArray(parsed) ? parsed : []);
    } catch {
      setThreadComments([]);
    }
    let cancelled = false;
    void fetchEmpireCommentsFromSupabase(eid).then((remote) => {
      if (cancelled || !remote) return;
      setThreadComments((prev) => {
        const merged = new Map<string, EmpireComment>();
        for (const c of prev) {
          merged.set(c.id, { ...c, empireId: c.empireId || eid });
        }
        for (const c of remote) {
          const existing = merged.get(c.id);
          if (existing) {
            const voterSet = new Set([...(existing.upvotedBy || []), ...(c.upvotedBy || [])]);
            merged.set(c.id, {
              ...c,
              upvotedBy: Array.from(voterSet),
              upvotes: voterSet.size,
            });
          } else {
            merged.set(c.id, c);
          }
        }
        const sorted = Array.from(merged.values())
          .sort((a, b) => b.timestamp - a.timestamp)
          .slice(0, 120);
        try {
          localStorage.setItem(`territoryx_thread_${eid}`, JSON.stringify(sorted));
        } catch {
          // ignore storage quota errors
        }
        return sorted;
      });
    });
    const unsubscribeComments = subscribeToEmpireComments(
      eid,
      (incoming) => {
        if (cancelled) return;
        setThreadComments((prev) => {
          if (prev.some((c) => c.id === incoming.id)) return prev;
          const next = [incoming, ...prev].slice(0, 120);
          try {
            localStorage.setItem(`territoryx_thread_${eid}`, JSON.stringify(next));
          } catch {
            // ignore storage quota errors
          }
          return next;
        });
      },
      ({ targetCommentId, voterWallet }) => {
        if (cancelled) return;
        setThreadComments((prev) =>
          prev.map((c) => {
            if (c.id !== targetCommentId) return c;
            const set = new Set(c.upvotedBy || []);
            if (set.has(voterWallet)) return c;
            set.add(voterWallet);
            return { ...c, upvotedBy: Array.from(set), upvotes: set.size };
          })
        );
      }
    );
    void deriveEmpirePoolPda(eid)
      .then((info) => {
        if (!cancelled) setDerivedPoolPda(info.pda);
      })
      .catch(() => {});
    void fetchEmpirePoolState(eid)
      .then((state) => {
        if (!cancelled) setOnChainPoolState(state);
      })
      .catch(() => {
        if (!cancelled) setOnChainPoolState(null);
      });
    return () => {
      cancelled = true;
      unsubscribeComments();
    };
  }, [plot?.empireId, plot?.id, plot?.lastTradedAt]);

  useEffect(() => {
    setTradeTab(initialTab);
    setFeedbackMsg(null);
    setLastConfirmedSig(null);
    setShowQuickBuySheet(false);
  }, [plot?.id, initialTab]);

  useEffect(() => {
    if (!plot) {
      setIsFollowingCreator(false);
      setIsStarred(false);
      return;
    }
    const creator = plot.creatorWallet || plot.ownerWallet || '';
    const empKey = plot.empireId || plot.id;
    try {
      const rawFollow = localStorage.getItem('territoryx_followed_creators_v1');
      const followList = rawFollow ? JSON.parse(rawFollow) : [];
      setIsFollowingCreator(Array.isArray(followList) && followList.includes(creator));

      const rawStar = localStorage.getItem('territoryx_starred_empires_v1');
      const starList = rawStar ? JSON.parse(rawStar) : [];
      setIsStarred(Array.isArray(starList) && starList.includes(empKey));
    } catch {
      setIsFollowingCreator(false);
      setIsStarred(false);
    }
  }, [plot?.id, plot?.empireId, plot?.creatorWallet, plot?.ownerWallet]);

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

  const activeFeeProfile = useMemo(() => {
    if (!plot) {
      return resolveEmpireFeeProfile('', wars, clockNow);
    }
    return resolveEmpireFeeProfile(
      plot.empireId || plot.id,
      wars,
      clockNow,
      plot.warBoostUntil
    );
  }, [plot, wars, clockNow]);

  const activeCreatorPctLabel = `${(activeFeeProfile.creatorFeePct * 100).toFixed(1)}%`;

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
      slope,
      activeFeeProfile.creatorFeePct,
      activeFeeProfile.adminFeePct
    );
  }, [plot, buyUsdt, activeFeeProfile.creatorFeePct, activeFeeProfile.adminFeePct]);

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
      slope,
      activeFeeProfile.creatorFeePct,
      activeFeeProfile.adminFeePct
    );
  }, [plot, sellShares, userShares, activeFeeProfile.creatorFeePct, activeFeeProfile.adminFeePct]);

  // Real Live Trades ONLY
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

  // Real Top Holders & Bonding Curve Stats ONLY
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
      for (const h of supabaseHoldings) {
        if (!h.walletAddress || h.shares <= 0.001) continue;
        // Strict Admin Security: never expose 2% Admin Share holdings to normal users
        if (!isAdmin && h.walletAddress === adminWallet) continue;
        balanceByWallet.set(h.walletAddress, h.shares);
      }
    } else {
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
        if (!isAdmin && tr.actorWallet === adminWallet) continue;
        const prev = balanceByWallet.get(tr.actorWallet) ?? 0;
        const next =
          tr.type === 'BUY'
            ? prev + tr.sharesAmount
            : Math.max(0, prev - tr.sharesAmount);
        balanceByWallet.set(tr.actorWallet, next);
      }
    }

    if (wallet.address) {
      if (userShares > 0.0001) {
        balanceByWallet.set(wallet.address, userShares);
      } else {
        balanceByWallet.delete(wallet.address);
      }
    }

    const holders: TopHolderRow[] = Array.from(balanceByWallet.entries())
      .filter(([addr, sh]) => sh > 0.001 && (isAdmin || addr !== adminWallet))
      .map(([addr, sh]) => {
        const isYou = Boolean(wallet.address && addr === wallet.address);
        const isAdminAlloc = isAdmin && addr === adminWallet;
        const isCreator = Boolean(creatorWallet && addr === creatorWallet);
        let label: string | undefined;
        if (isYou && isAdminAlloc) label = 'You · Admin 2%';
        else if (isYou) label = 'You';
        else if (isAdminAlloc) label = 'Admin · 2%';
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
  }, [plot, activities, supabaseHoldings, wallet.address, userShares, adminWallet, isAdmin]);

  if (!plot || !plot.claimed) return null;

  const resolvedCreatorWallet =
    plot.creatorWallet || plot.ownerWallet || adminWallet || '';
  const marketCap = plot.currentPrice * (plot.totalSupply || TOTAL_PLOT_SUPPLY);
  const baseFloor =
    plot.initialPriceUsdt && plot.initialPriceUsdt > 0
      ? plot.initialPriceUsdt
      : BASE_FLOOR_PRICE_USDT;
  const gainFromFloorPct =
    baseFloor > 0 ? ((plot.currentPrice - baseFloor) / baseFloor) * 100 : 0;
  const isGainPositive = gainFromFloorPct >= 0;
  const ageLabel = formatCompactAge(plot.createdAt);
  const viewCount = Math.max(18, liveTrades.length * 14 + poolStats.holders.length * 9 + 24);
  const solBalance = wallet.solBalance ?? 0;
  const hasLiveSolPrice = Boolean(solUsdPrice && solUsdPrice > 0);
  const solUsdValue = hasLiveSolPrice ? solBalance * (solUsdPrice as number) : 0;
  const maxSpendableUsd = hasLiveSolPrice
    ? Math.max(
        0,
        Number(((solBalance - BUY_MAX_GAS_RESERVE_SOL) * (solUsdPrice as number)).toFixed(2))
      )
    : 0;
  const hasSolBalance = wallet.connected && solBalance >= MIN_SOL_FOR_GAS;
  const earnedCreatorUsd = plot.creatorRewardsEarned ?? 0;
  const earnedCreatorSol = hasLiveSolPrice ? earnedCreatorUsd / (solUsdPrice as number) : 0;
  const maxWithdrawRewardSol = Math.max(0, solBalance - MIN_SOL_FOR_GAS);
  const isCreatorOrAdmin =
    Boolean(wallet.connected && wallet.address) &&
    (wallet.address === resolvedCreatorWallet || isAdmin);
  const canSubmitSell =
    !isSubmittingTrade &&
    (!wallet.connected || (userShares > 0 && sellShares > 0 && sellShares <= userShares));

  const handleToggleStar = () => {
    const empKey = plot.empireId || plot.id;
    try {
      const raw = localStorage.getItem('territoryx_starred_empires_v1');
      const arr: string[] = raw ? JSON.parse(raw) : [];
      const next = isStarred
        ? arr.filter((id) => id !== empKey)
        : Array.from(new Set([...arr, empKey]));
      localStorage.setItem('territoryx_starred_empires_v1', JSON.stringify(next));
      setIsStarred(!isStarred);
    } catch {
      setIsStarred((prev) => !prev);
    }
  };

  const handleCopyAddress = () => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(resolvedCreatorWallet);
      setCopiedAddr(true);
      window.setTimeout(() => setCopiedAddr(false), 1600);
    }
  };

  const handleShareEmpire = async () => {
    const shareUrl =
      typeof window !== 'undefined' ? window.location.href : 'https://territoryx.app';
    const shareTitle = `${plot.empireName} ($${plot.ticker}) on TerritoryX`;
    const shareText = `Check out ${plot.empireName} ($${plot.ticker}) at ${formatCompactUsdt(
      marketCap
    )} MC on TerritoryX.`;

    if (typeof navigator !== 'undefined' && 'share' in navigator) {
      try {
        await navigator.share({ title: shareTitle, text: shareText, url: shareUrl });
        return;
      } catch {
        // user cancelled or unavailable -> copy fallback
      }
    }
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(`${shareText} ${shareUrl}`);
      setCopiedShare(true);
      window.setTimeout(() => setCopiedShare(false), 1600);
    }
  };

  const handleExecuteBuy = async (overrideAmount?: number) => {
    const amountToBuy = overrideAmount !== undefined ? overrideAmount : buyUsdt;
    setFeedbackMsg(null);
    setLastConfirmedSig(null);
    if (!wallet.connected) {
      onOpenWalletModal();
      return;
    }
    if (amountToBuy <= 0) {
      setFeedbackTone('error');
      setFeedbackMsg('Enter a valid USD amount.');
      return;
    }
    if (solBalance < MIN_SOL_FOR_GAS) {
      setFeedbackTone('error');
      setFeedbackMsg(
        `At least ${MIN_SOL_FOR_GAS} SOL is required for Solana gas fees (current: ${solBalance.toFixed(
          4
        )} SOL).`
      );
      return;
    }
    if (hasLiveSolPrice) {
      const requiredSol = amountToBuy / (solUsdPrice as number) + MIN_SOL_FOR_GAS;
      if (amountToBuy > solUsdValue || solBalance < requiredSol) {
        setFeedbackTone('error');
        setFeedbackMsg(
          `Insufficient SOL balance (${formatUsdt(solUsdValue)} / ${solBalance.toFixed(
            4
          )} SOL available; need ~${requiredSol.toFixed(4)} SOL incl. gas).`
        );
        return;
      }
    }

    const slope = getEffectiveSlope(baseFloor, BONDING_CURVE_CAP_SHARES);
    const maxAvail = Math.max(0, BONDING_CURVE_CAP_SHARES - plot.circulatingCurveShares);
    const quote = calculateBuyQuote(
      amountToBuy,
      plot.circulatingCurveShares,
      false,
      maxAvail,
      baseFloor,
      slope,
      activeFeeProfile.creatorFeePct,
      activeFeeProfile.adminFeePct
    );
    const received = quote.sharesReceived;

    setIsSubmittingTrade(true);
    const res = await onBuy(plot.id, amountToBuy);
    setIsSubmittingTrade(false);

    if (!res.ok) {
      setFeedbackTone('error');
      setFeedbackMsg(res.error || 'Solana transaction failed or was rejected.');
      return;
    }

    setFeedbackTone('success');
    setLastConfirmedSig(res.txSignature ?? null);
    setShowQuickBuySheet(false);
    spawnFloatingPop(
      `+${formatShares(received)} $${plot.ticker}`,
      hasLiveSolPrice
        ? `-${(amountToBuy / (solUsdPrice as number)).toFixed(4)} SOL`
        : `-${formatUsdt(amountToBuy)}`,
      'buy'
    );
    setFeedbackMsg(`Confirmed & bought ${formatFullShares(received)} $${plot.ticker} shares.`);
  };

  const handleExecuteSell = async (overrideShares?: number) => {
    const sharesToSell = overrideShares !== undefined ? overrideShares : sellShares;

    setFeedbackMsg(null);
    setLastConfirmedSig(null);
    if (!wallet.connected) {
      onOpenWalletModal();
      return;
    }
    if (userShares <= 0.0001) {
      setFeedbackTone('error');
      setFeedbackMsg(`You don't hold any $${plot.ticker} shares to sell yet.`);
      return;
    }
    if (sharesToSell <= 0) {
      setFeedbackTone('error');
      setFeedbackMsg('Enter share amount to sell.');
      return;
    }
    if (sharesToSell > userShares) {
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

    const slope = getEffectiveSlope(baseFloor, BONDING_CURVE_CAP_SHARES);
    const quote = calculateSellQuote(
      Math.min(sharesToSell, userShares),
      plot.circulatingCurveShares,
      plot.liquidityPoolUsdt,
      false,
      baseFloor,
      slope,
      activeFeeProfile.creatorFeePct,
      activeFeeProfile.adminFeePct
    );
    const netUsdt = quote.netPayoutUsdt;

    setIsSubmittingTrade(true);
    const res = await onSell(plot.id, sharesToSell);
    setIsSubmittingTrade(false);

    if (!res.ok) {
      setFeedbackTone('error');
      setFeedbackMsg(res.error || 'Solana transaction failed or was rejected.');
      return;
    }

    setFeedbackTone('success');
    setLastConfirmedSig(res.txSignature ?? null);
    setSellSharesStr(String(Math.max(0, Math.floor(userShares - sharesToSell))));
    spawnFloatingPop(
      `+${formatUsdt(netUsdt)}`,
      `-${formatShares(sharesToSell)} $${plot.ticker}`,
      'sell'
    );
    setFeedbackMsg(`Confirmed & sold ${formatFullShares(sharesToSell)} $${plot.ticker} shares.`);
  };

  const handleClaimCreatorRewards = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onWithdrawSol || claimingRewards) return;
    setRewardFeedback(null);
    const to = rewardToAddress.trim();
    const amt = parseFloat(rewardAmountSol);
    if (to.length < 32) {
      setRewardFeedback({ tone: 'error', text: 'Enter a valid destination Solana wallet address.' });
      return;
    }
    if (!Number.isFinite(amt) || amt <= 0) {
      setRewardFeedback({ tone: 'error', text: 'Enter a valid SOL amount.' });
      return;
    }
    setClaimingRewards(true);
    const res = await onWithdrawSol(to, amt);
    setClaimingRewards(false);
    if (!res.ok) {
      setRewardFeedback({ tone: 'error', text: res.error || 'Reward withdrawal failed.' });
      return;
    }
    setRewardAmountSol('');
    setRewardFeedback({
      tone: 'success',
      text: `Sent ${amt.toFixed(4)} SOL to ${shortenAddress(to)}.`,
      txSig: res.txSignature,
    });
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#000000] text-slate-100 pb-40">
      {/* Compact Pump.fun Top Bar */}
      <header className="sticky top-0 z-40 bg-black/95 backdrop-blur-xl border-b border-white/[0.08]">
        <div className="max-w-7xl mx-auto px-2.5 sm:px-6 h-12 flex items-center justify-between gap-2">
          {/* Left: < chevron + Empire Ticker + 🌱 age + 👁 views */}
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={onClose}
              aria-label="Go back"
              className="w-9 h-9 rounded-full hover:bg-white/[0.08] text-white flex items-center justify-center shrink-0 transition-colors active:scale-95"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>

            <span className="font-display text-sm sm:text-base font-extrabold text-white tracking-tight whitespace-nowrap truncate">
              ${plot.ticker}
            </span>

            <div className="flex items-center gap-2 text-[11px] font-mono text-slate-400 whitespace-nowrap">
              <span title="Empire Age">🌱 {ageLabel}</span>
              <span aria-hidden="true">·</span>
              <span title="Live Views">👁 {viewCount}</span>
            </div>
          </div>

          {/* Right: Star + Share icons */}
          <div className="flex items-center gap-1.5 shrink-0">
            {allEmpires.length > 1 && (
              <div className="hidden md:flex items-center gap-1 mr-1">
                <button
                  type="button"
                  onClick={handlePrevEmpire}
                  aria-label="Previous Empire"
                  className="w-8 h-8 rounded-lg bg-[#111216] hover:bg-[#1c1e26] border border-white/[0.08] text-slate-300 flex items-center justify-center"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={handleNextEmpire}
                  aria-label="Next Empire"
                  className="w-8 h-8 rounded-lg bg-[#111216] hover:bg-[#1c1e26] border border-white/[0.08] text-slate-300 flex items-center justify-center"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={handleToggleStar}
              aria-label={isStarred ? 'Remove from favorites' : 'Star empire'}
              className="w-9 h-9 rounded-full hover:bg-white/[0.08] text-slate-200 flex items-center justify-center transition-colors active:scale-95"
            >
              <Star
                className={`w-4 h-4 ${
                  isStarred ? 'fill-[#facc15] text-[#facc15]' : 'text-slate-300'
                }`}
              />
            </button>

            <button
              type="button"
              onClick={() => void handleShareEmpire()}
              aria-label="Share empire"
              className="h-9 px-2.5 rounded-full hover:bg-white/[0.08] text-slate-200 flex items-center gap-1 transition-colors active:scale-95"
            >
              {copiedShare ? (
                <>
                  <Check className="w-4 h-4 text-[#4ade80]" />
                  <span className="text-[11px] font-mono text-[#4ade80]">Copied</span>
                </>
              ) : (
                <Share2 className="w-4 h-4 text-slate-300" />
              )}
            </button>
          </div>
        </div>
      </header>

      <main className="w-full max-w-7xl mx-auto px-3 sm:px-6 pt-3 flex flex-col gap-3.5">
        {/* Compact Hero Row: 48x48 Warrior avatar with TX badge + Empire Name + copyable address | Bold $MC + % badge */}
        <section className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="relative w-12 h-12 shrink-0">
              <EmpireAvatar
                name={plot.empireName}
                ticker={plot.ticker}
                color={plot.color}
                logoUrl={plot.logoUrl}
                iconId={plot.iconId}
                size="full"
                shape="square"
              />
              <span className="absolute -bottom-1 -right-1 px-1 py-0.5 rounded bg-[#4ade80] border border-black font-mono text-[8px] font-black text-black leading-none">
                TX
              </span>
            </div>

            <div className="min-w-0">
              <h1 className="font-display text-base sm:text-lg font-extrabold text-white truncate">
                {plot.empireName}
              </h1>
              <button
                type="button"
                onClick={handleCopyAddress}
                className="mt-0.5 inline-flex items-center gap-1.5 font-mono text-[11px] text-slate-400 hover:text-white transition-colors"
              >
                <WarriorAvatar seed={resolvedCreatorWallet} size={16} shape="circle" />
                <span>{shortenAddress(resolvedCreatorWallet)}</span>
                {copiedAddr ? (
                  <Check className="w-3 h-3 text-[#4ade80]" />
                ) : (
                  <Copy className="w-3 h-3 text-slate-500" />
                )}
              </button>
            </div>
          </div>

          <div className="text-right shrink-0">
            <div className="font-mono text-xl sm:text-2xl font-extrabold text-white tabular-nums leading-tight">
              {formatCompactUsdt(marketCap)}
            </div>
            <span
              className={`inline-block mt-0.5 px-1.5 py-0.5 rounded font-mono text-[11px] font-bold tabular-nums ${
                isGainPositive
                  ? 'bg-[#4ade80]/15 text-[#4ade80]'
                  : 'bg-[#f87171]/15 text-[#f87171]'
              }`}
            >
              {isGainPositive ? '+' : ''}
              {gainFromFloorPct.toFixed(2)}%
            </span>
          </div>
        </section>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <ContractVerifiedBadge compact />
          {derivedPoolPda && (
            <a
              href={getDevnetSolscanUrl('account', derivedPoolPda)}
              target="_blank"
              rel="noopener noreferrer"
              className="font-mono text-[10px] text-slate-400 hover:text-sky-300 truncate"
            >
              PDA: {shortenAddress(derivedPoolPda)}
            </a>
          )}
        </div>

        {/* War Champion Banner + Challenge to 12H War Action */}
        <section className="flex flex-wrap items-center justify-between gap-2">
          {activeFeeProfile.isChampion ? (
            <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#facc15]/15 border border-[#facc15]/45 font-mono text-[11px] font-bold text-[#facc15]">
              <Crown className="w-3.5 h-3.5 fill-[#facc15] shrink-0" />
              <span>
                🏆 War Champion (Won 12H War) ·{' '}
                {formatWarCountdown(activeFeeProfile.championUntil, clockNow)}
              </span>
            </div>
          ) : (
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-white/[0.04] border border-white/[0.08] font-mono text-[11px] text-slate-300">
              <span>Standard Reward: {(CREATOR_REWARD_PCT * 100).toFixed(1)}% Creator Reward</span>
            </div>
          )}

          {onChallengeEmpire && (
            <button
              type="button"
              onClick={() => onChallengeEmpire(plot)}
              className="min-h-[34px] px-3.5 rounded-xl bg-[#facc15] hover:brightness-110 text-black font-display text-xs font-extrabold inline-flex items-center gap-1.5 transition-all active:scale-95"
            >
              <Swords className="w-3.5 h-3.5 shrink-0" />
              <span>Challenge to 12H War</span>
            </button>
          )}
        </section>

        {/* Pump.fun 2-Column Layout: Left (38vh Chart + Sub-tabs), Right (Desktop Trade Card + Bonding Curve) */}
        <div className="grid grid-cols-1 lg:grid-cols-[1.55fr_0.95fr] gap-4 items-start">
          {/* LEFT COLUMN: Immediate Chart + Sub-Tabs */}
          <div className="flex flex-col gap-3.5 min-w-0">
            {/* Dotted-Grid Candlestick Chart (38vh height) */}
            <section aria-label="Live Price Chart">
              <SvgPriceChart plot={plot} tall recentTrades={liveTrades} />
            </section>

            {/* Sub-Tabs: Thread | Trades | Holders | About */}
            <section
              aria-label="Empire Details"
              className="rounded-2xl bg-[#0a0b0e] border border-white/[0.08] overflow-hidden"
            >
              <div className="px-3 sm:px-4 pt-2.5 border-b border-white/[0.08] flex items-center justify-between gap-3">
                <div className="flex items-center gap-5 overflow-x-auto no-scrollbar">
                  {(
                    [
                      { id: 'thread', label: `Thread / Callouts (${threadComments.length})`, Icon: Megaphone },
                      { id: 'trades', label: `Trades (${liveTrades.length})`, Icon: Layers },
                      { id: 'holders', label: `Holders (${poolStats.holders.length})`, Icon: Users },
                      { id: 'about', label: 'About', Icon: Info },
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

              {detailTab === 'thread' && (() => {
                const eid = plot.empireId || plot.id;
                const persistThread = (next: EmpireComment[]) => {
                  setThreadComments(next);
                  try {
                    localStorage.setItem(`territoryx_thread_${eid}`, JSON.stringify(next));
                  } catch {
                    // ignore storage quota errors
                  }
                };

                const handlePickImage = (file: File | undefined) => {
                  if (!file) return;
                  if (!file.type.startsWith('image/')) {
                    setThreadImageError('Please select a PNG, JPG, GIF, or WebP image.');
                    return;
                  }
                  setThreadImageError(null);
                  const reader = new FileReader();
                  reader.onload = () => {
                    const img = new Image();
                    img.onload = () => {
                      const maxDim = 640;
                      let w = img.width;
                      let h = img.height;
                      if (w > maxDim || h > maxDim) {
                        const scale = maxDim / Math.max(w, h);
                        w = Math.round(w * scale);
                        h = Math.round(h * scale);
                      }
                      const canvas = document.createElement('canvas');
                      canvas.width = w;
                      canvas.height = h;
                      const ctx = canvas.getContext('2d');
                      if (!ctx) return;
                      ctx.drawImage(img, 0, 0, w, h);
                      const dataUrl = canvas.toDataURL('image/jpeg', 0.72);
                      if (dataUrl.length > 140_000) {
                        setThreadImageError('Image is too large. Please choose a smaller image.');
                        return;
                      }
                      setThreadImageUrl(dataUrl);
                    };
                    img.src = String(reader.result || '');
                  };
                  reader.readAsDataURL(file);
                };

                const handleToggleUpvote = (comment: EmpireComment) => {
                  if (!wallet.connected || !wallet.address) {
                    onOpenWalletModal();
                    return;
                  }
                  const voter = wallet.address;
                  const alreadyVoted = Boolean(comment.upvotedBy?.includes(voter));
                  const next = threadComments.map((c) => {
                    if (c.id !== comment.id) return c;
                    const set = new Set(c.upvotedBy || []);
                    if (alreadyVoted) set.delete(voter);
                    else set.add(voter);
                    return { ...c, upvotedBy: Array.from(set), upvotes: set.size };
                  });
                  persistThread(next);
                  if (alreadyVoted) {
                    void deleteEmpireCommentUpvoteInSupabase({
                      commentId: comment.id,
                      voterWallet: voter,
                    });
                  } else {
                    void insertEmpireCommentUpvoteInSupabase({
                      empireId: eid,
                      commentId: comment.id,
                      voterWallet: voter,
                      timestamp: Date.now(),
                    });
                  }
                };

                const handleSubmitReply = (parentId: string) => {
                  const clean = replyDraft.trim();
                  if (!clean) return;
                  if (!wallet.connected || !wallet.address) {
                    onOpenWalletModal();
                    return;
                  }
                  const newReply: EmpireComment = {
                    id: `rep-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                    empireId: eid,
                    authorWallet: wallet.address,
                    text: clean,
                    timestamp: Date.now(),
                    parentId,
                    upvotes: 0,
                    upvotedBy: [],
                  };
                  const next = [newReply, ...threadComments].slice(0, 120);
                  persistThread(next);
                  setReplyDraft('');
                  setReplyingToId(null);
                  void insertEmpireCommentInSupabase(newReply);
                };

                const topLevelComments = threadComments.filter((c) => !c.parentId);
                const repliesByParent = new Map<string, EmpireComment[]>();
                for (const c of threadComments) {
                  if (!c.parentId) continue;
                  const arr = repliesByParent.get(c.parentId) ?? [];
                  arr.push(c);
                  repliesByParent.set(c.parentId, arr);
                }

                return (
                  <div className="p-3.5 sm:p-4 flex flex-col gap-3">
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const clean = threadDraft.trim();
                        if (!clean && !threadImageUrl) return;
                        if (!wallet.connected || !wallet.address) {
                          onOpenWalletModal();
                          return;
                        }
                        if (threadImageUrl && !isSafeImageUrl(threadImageUrl)) {
                          setThreadImageError('Image URL must be https://, http://, or an uploaded image.');
                          return;
                        }
                        const newComment: EmpireComment = {
                          id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                          empireId: eid,
                          authorWallet: wallet.address,
                          text: clean,
                          timestamp: Date.now(),
                          imageUrl: threadImageUrl || undefined,
                          upvotes: 0,
                          upvotedBy: [],
                        };
                        const next = [newComment, ...threadComments].slice(0, 120);
                        persistThread(next);
                        setThreadDraft('');
                        setThreadImageUrl('');
                        setThreadImageError(null);
                        void insertEmpireCommentInSupabase(newComment);
                      }}
                      className="flex flex-col gap-2"
                    >
                      <div className="flex items-center gap-2">
                        <input
                          ref={threadFileInputRef}
                          type="file"
                          accept="image/png,image/jpeg,image/webp,image/gif"
                          className="hidden"
                          onChange={(e) => {
                            handlePickImage(e.target.files?.[0]);
                            e.target.value = '';
                          }}
                        />
                        <button
                          type="button"
                          onClick={() => threadFileInputRef.current?.click()}
                          title="Attach chart or meme image"
                          aria-label="Attach image"
                          className="h-10 w-10 rounded-xl bg-[#111216] hover:bg-[#1b1e26] border border-white/[0.1] text-slate-300 hover:text-[#4ade80] flex items-center justify-center shrink-0 transition-colors"
                        >
                          <ImagePlus className="w-4 h-4" />
                        </button>
                        <input
                          type="text"
                          maxLength={280}
                          value={threadDraft}
                          onChange={(e) => setThreadDraft(e.target.value)}
                          placeholder={
                            wallet.connected
                              ? `Post a callout or trash-talk for $${plot.ticker}...`
                              : 'Log in to post in the Empire thread...'
                          }
                          className="flex-1 h-10 rounded-xl bg-[#111216] border border-white/[0.1] focus:border-[#4ade80] focus:outline-none px-3 text-xs text-white placeholder:text-slate-500"
                        />
                        <button
                          type="submit"
                          className="h-10 px-4 rounded-xl bg-[#4ade80] hover:brightness-110 text-black font-display font-extrabold text-xs shrink-0 transition-all active:scale-95"
                        >
                          Post
                        </button>
                      </div>

                      {threadImageError && (
                        <div className="font-mono text-[10px] text-[#f87171]">
                          {threadImageError}
                        </div>
                      )}

                      {threadImageUrl && (
                        <div className="relative w-fit rounded-xl overflow-hidden border border-white/[0.12] bg-black">
                          <img
                            src={threadImageUrl}
                            alt="Callout preview"
                            className="max-h-32 w-auto object-cover"
                          />
                          <button
                            type="button"
                            onClick={() => setThreadImageUrl('')}
                            aria-label="Remove attached image"
                            className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-black/80 text-white flex items-center justify-center hover:bg-[#f87171]"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </form>

                    {topLevelComments.length === 0 ? (
                      <div className="py-6 text-center font-mono text-xs text-slate-400">
                        No callouts yet. Drop the first alpha or chart for ${plot.ticker}!
                      </div>
                    ) : (
                      <div className="flex flex-col gap-2.5 max-h-[420px] overflow-y-auto pr-0.5">
                        {topLevelComments.map((msg) => {
                          const hasVoted = Boolean(wallet.address && msg.upvotedBy?.includes(wallet.address));
                          const upvoteCount = msg.upvotes ?? msg.upvotedBy?.length ?? 0;
                          const replies = (repliesByParent.get(msg.id) ?? []).slice().sort((a, b) => a.timestamp - b.timestamp);
                          return (
                            <div
                              key={msg.id}
                              className="rounded-xl bg-[#07080b] border border-white/[0.06] p-3 flex flex-col gap-2"
                            >
                              <div className="flex items-start gap-2.5">
                                <WarriorAvatar seed={msg.authorWallet} size={30} shape="circle" />
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-2 font-mono text-[10px]">
                                    <span className="font-bold text-sky-300">
                                      {getWarriorGamerTag(msg.authorWallet)}
                                    </span>
                                    <span className="text-slate-500">
                                      {formatTimeAgo(msg.timestamp)}
                                    </span>
                                  </div>
                                  {msg.text && (
                                    <p className="mt-1 text-xs text-slate-200 break-words leading-relaxed">
                                      {msg.text}
                                    </p>
                                  )}
                                  {msg.imageUrl && isSafeImageUrl(msg.imageUrl) && (
                                    <img
                                      src={msg.imageUrl}
                                      alt="Empire callout"
                                      className="mt-2 max-h-52 w-auto rounded-lg border border-white/[0.08] object-cover"
                                    />
                                  )}
                                  <div className="mt-2 flex items-center gap-4 font-mono text-[10px]">
                                    <button
                                      type="button"
                                      onClick={() => handleToggleUpvote(msg)}
                                      className={`inline-flex items-center gap-1 transition-colors ${
                                        hasVoted
                                          ? 'text-[#4ade80] font-bold'
                                          : 'text-slate-400 hover:text-white'
                                      }`}
                                    >
                                      <ThumbsUp className="w-3 h-3" />
                                      <span className="tabular-nums">{upvoteCount}</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setReplyingToId((curr) => (curr === msg.id ? null : msg.id))
                                      }
                                      className="inline-flex items-center gap-1 text-slate-400 hover:text-white transition-colors"
                                    >
                                      <MessageSquareReply className="w-3 h-3" />
                                      <span>Reply{replies.length > 0 ? ` (${replies.length})` : ''}</span>
                                    </button>
                                  </div>
                                </div>
                              </div>

                              {replies.length > 0 && (
                                <div className="ml-8 pl-3 border-l border-white/[0.08] flex flex-col gap-2">
                                  {replies.map((rep) => {
                                    const repVoted = Boolean(wallet.address && rep.upvotedBy?.includes(wallet.address));
                                    const repCount = rep.upvotes ?? rep.upvotedBy?.length ?? 0;
                                    return (
                                      <div key={rep.id} className="flex items-start gap-2">
                                        <WarriorAvatar seed={rep.authorWallet} size={22} shape="circle" />
                                        <div className="min-w-0 flex-1">
                                          <div className="flex items-center gap-2 font-mono text-[10px]">
                                            <span className="font-bold text-[#4ade80]">
                                              {getWarriorGamerTag(rep.authorWallet)}
                                            </span>
                                            <span className="text-slate-500">
                                              {formatTimeAgo(rep.timestamp)}
                                            </span>
                                          </div>
                                          <p className="mt-0.5 text-[11px] text-slate-200 break-words leading-relaxed">
                                            {rep.text}
                                          </p>
                                          <button
                                            type="button"
                                            onClick={() => handleToggleUpvote(rep)}
                                            className={`mt-1 inline-flex items-center gap-1 font-mono text-[10px] transition-colors ${
                                              repVoted ? 'text-[#4ade80] font-bold' : 'text-slate-500 hover:text-white'
                                            }`}
                                          >
                                            <ThumbsUp className="w-2.5 h-2.5" />
                                            <span className="tabular-nums">{repCount}</span>
                                          </button>
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>
                              )}

                              {replyingToId === msg.id && (
                                <form
                                  onSubmit={(e) => {
                                    e.preventDefault();
                                    handleSubmitReply(msg.id);
                                  }}
                                  className="ml-8 flex items-center gap-2"
                                >
                                  <input
                                    type="text"
                                    maxLength={240}
                                    autoFocus
                                    value={replyDraft}
                                    onChange={(e) => setReplyDraft(e.target.value)}
                                    placeholder={`Reply to ${getWarriorGamerTag(msg.authorWallet)}...`}
                                    className="flex-1 h-8 rounded-lg bg-[#111216] border border-white/[0.12] focus:border-[#4ade80] focus:outline-none px-2.5 text-[11px] text-white placeholder:text-slate-500"
                                  />
                                  <button
                                    type="submit"
                                    className="h-8 px-3 rounded-lg bg-[#4ade80] text-black font-display font-extrabold text-[11px]"
                                  >
                                    Send
                                  </button>
                                </form>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })()}

              {detailTab === 'trades' && (
                <div className="flex flex-col divide-y divide-white/[0.06]">
                  {/* Holders Only Callouts Card */}
                  <div className="p-3.5 sm:p-4 bg-[#07080b] flex items-start justify-between gap-3">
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
                            : 'Holders Only'}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-slate-300 leading-relaxed">
                        {userShares > 0.001 || wallet.address === resolvedCreatorWallet
                          ? `Founder ${shortenAddress(resolvedCreatorWallet)} · Bonding curve ${poolStats.curveFilledPct.toFixed(1)}% complete · Market cap ${formatCompactUsdt(marketCap)}.`
                          : `Buy any amount of $${plot.ticker} shares to unlock live holder callouts and founder momentum signals.`}
                      </p>
                    </div>
                    <span className="px-2 py-0.5 rounded bg-white/[0.06] font-mono text-[10px] text-slate-300 shrink-0">
                      {poolStats.holders.length} holders
                    </span>
                  </div>

                  <div className="overflow-x-auto">
                    {liveTrades.length === 0 ? (
                      <div className="p-8 text-center text-xs font-mono text-slate-400">
                        No trades on ${plot.ticker} yet. Use Buy below to make the first move!
                      </div>
                    ) : (
                      <table className="w-full text-left text-xs min-w-[520px]">
                        <thead className="bg-[#111216] text-slate-400 font-mono text-[11px] border-b border-white/[0.08]">
                          <tr>
                            <th className="py-2.5 px-4 font-semibold">account</th>
                            <th className="py-2.5 px-3 font-semibold">type</th>
                            <th className="py-2.5 px-3 font-semibold text-right">SOL / USD</th>
                            <th className="py-2.5 px-3 font-semibold text-right">shares</th>
                            <th className="py-2.5 px-3 font-semibold text-right">time</th>
                            <th className="py-2.5 px-4 font-semibold text-right">tx</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-white/[0.06]">
                          {liveTrades.map((row) => {
                            const isBuy = row.side === 'BUY';
                            const isMe = wallet.address && row.wallet === wallet.address;
                            const rowSol =
                              hasLiveSolPrice ? row.usdtAmount / (solUsdPrice as number) : 0;
                            return (
                              <tr key={row.id} className="hover:bg-white/[0.03] transition-colors">
                                <td className="py-2.5 px-4 font-mono text-sky-300 whitespace-nowrap">
                                  <div className="inline-flex items-center gap-2">
                                    <WarriorAvatar seed={row.wallet} size={22} shape="circle" />
                                    <span>{getWarriorGamerTag(row.wallet)}</span>
                                    {isMe && (
                                      <span className="text-[10px] font-bold text-[#4ade80]">
                                        (you)
                                      </span>
                                    )}
                                  </div>
                                </td>
                                <td className="py-2.5 px-3 whitespace-nowrap">
                                  <span
                                    className={`font-mono text-xs font-extrabold ${
                                      isBuy ? 'text-[#4ade80]' : 'text-[#f87171]'
                                    }`}
                                  >
                                    {isBuy ? 'Buy' : 'Sell'}
                                  </span>
                                </td>
                                <td className="py-2.5 px-3 text-right font-mono font-bold text-white tabular-nums whitespace-nowrap">
                                  {hasLiveSolPrice ? `${rowSol.toFixed(4)} SOL` : formatUsdt(row.usdtAmount)}
                                  {hasLiveSolPrice && (
                                    <div className="text-[10px] font-normal text-slate-400">
                                      {formatUsdt(row.usdtAmount)}
                                    </div>
                                  )}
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
                                      href={`https://solscan.io/tx/${row.txSignature}?cluster=devnet`}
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
                    <table className="w-full text-left text-xs min-w-[460px]">
                      <thead className="bg-[#111216] text-slate-400 font-mono text-[11px] border-b border-white/[0.08]">
                        <tr>
                          <th className="py-2.5 px-4 font-semibold">#</th>
                          <th className="py-2.5 px-3 font-semibold">shareholder</th>
                          <th className="py-2.5 px-3 font-semibold text-right">shares</th>
                          <th className="py-2.5 px-3 font-semibold text-right">percentage</th>
                          <th className="py-2.5 px-4 font-semibold text-right">value</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/[0.06]">
                        {poolStats.holders.map((holder, idx) => (
                          <tr
                            key={`${holder.wallet}-${idx}`}
                            className="hover:bg-white/[0.03] transition-colors"
                          >
                            <td className="py-2.5 px-4 font-mono text-slate-400 tabular-nums">
                              {idx + 1}
                            </td>
                            <td className="py-2.5 px-3 font-mono text-sky-300 whitespace-nowrap">
                              <div className="inline-flex items-center gap-2">
                                <WarriorAvatar seed={holder.wallet} size={22} shape="circle" />
                                <span>{getWarriorGamerTag(holder.wallet)}</span>
                                {holder.label && (
                                  <span
                                    className={`text-[10px] font-bold ${
                                      holder.isYou ? 'text-[#4ade80]' : 'text-[#facc15]'
                                    }`}
                                  >
                                    ({holder.label})
                                  </span>
                                )}
                              </div>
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
                    <div className="rounded-xl bg-[#07080b] border border-white/[0.06] p-3">
                      <div className="text-[10px] text-slate-500">Fixed Supply</div>
                      <div className="mt-1 font-bold text-white tabular-nums">
                        1,000,000,000
                      </div>
                    </div>
                    <div className="rounded-xl bg-[#07080b] border border-white/[0.06] p-3">
                      <div className="text-[10px] text-slate-500">Bonding Curve</div>
                      <div className="mt-1 font-bold text-[#4ade80]">
                        {poolStats.curveFilledPct.toFixed(1)}% Progress
                      </div>
                    </div>
                    <div className="rounded-xl bg-[#07080b] border border-white/[0.06] p-3">
                      <div className="text-[10px] text-slate-500">10x10 Field Plot</div>
                      <div className="mt-1 font-bold text-white">{plot.coord}</div>
                    </div>
                  </div>
                  <div className="rounded-xl bg-[#07080b] border border-white/[0.06] p-3 flex flex-col gap-1.5">
                    <div className="flex justify-between">
                      <span className="text-slate-400">Smart Contract</span>
                      <a
                        href={getDevnetSolscanUrl('account', PROGRAM_ID)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[#4ade80] hover:underline"
                      >
                        {PROGRAM_SHORT} (Devnet)
                      </a>
                    </div>
                    {derivedPoolPda && (
                      <div className="flex justify-between gap-2">
                        <span className="text-slate-400">Empire PDA</span>
                        <a
                          href={getDevnetSolscanUrl('account', derivedPoolPda)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-sky-300 hover:underline truncate"
                        >
                          {shortenAddress(derivedPoolPda)}
                        </a>
                      </div>
                    )}
                    <div className="flex justify-between items-center">
                      <span className="text-slate-400">Founder Wallet</span>
                      <span className="inline-flex items-center gap-1.5 text-sky-300">
                        <WarriorAvatar seed={resolvedCreatorWallet} size={18} shape="circle" />
                        <span>{shortenAddress(resolvedCreatorWallet)}</span>
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">Creator Reward</span>
                      <span className="text-[#facc15]">0.3% Creator Reward</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">Asset Type</span>
                      <span className="text-white">Internal Shares (No SPL Token)</span>
                    </div>
                  </div>
                </div>
              )}
            </section>

            {/* Quick Empire Switcher Carousel below sub-tabs */}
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
                      className={`min-h-[36px] px-2.5 py-1 rounded-xl border flex items-center gap-2 shrink-0 transition-all active:scale-95 ${
                        isActive
                          ? 'bg-[#4ade80]/15 border-[#4ade80] text-white'
                          : 'bg-[#0d0e12] hover:bg-[#171922] border-white/[0.08] text-slate-300'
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
          </div>

          {/* RIGHT SIDEBAR: BUY / SELL SHARES + BONDING CURVE + EMPIRE CARD */}
          <aside className="flex flex-col gap-4 lg:sticky lg:top-16">
            {/* BUY / SELL Shares Box */}
            <section
              aria-label="Buy and Sell Shares"
              className="relative rounded-2xl bg-[#0a0b0e] border border-white/[0.08] p-4 flex flex-col gap-3.5"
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

              <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#111216] border border-white/[0.08]">
                <button
                  type="button"
                  onClick={() => {
                    setTradeTab('buy');
                    setFeedbackMsg(null);
                  }}
                  className={`min-h-[40px] rounded-lg font-mono text-sm font-extrabold flex items-center justify-center gap-1.5 transition-all active:scale-95 ${
                    tradeTab === 'buy'
                      ? 'bg-[#4ade80] text-black'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <ArrowUpRight className="w-4 h-4 stroke-[2.5]" />
                  <span>Buy</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTradeTab('sell');
                    setFeedbackMsg(null);
                  }}
                  className={`min-h-[40px] rounded-lg font-mono text-sm font-extrabold flex items-center justify-center gap-1.5 transition-all active:scale-95 ${
                    tradeTab === 'sell'
                      ? 'bg-[#f87171] text-black'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <ArrowDownRight className="w-4 h-4 stroke-[2.5]" />
                  <span>Sell</span>
                </button>
              </div>

              <div className="flex items-center justify-between text-[11px] font-mono text-slate-400 px-1">
                <span>Your Shares</span>
                <span className="text-white font-bold tabular-nums">
                  {formatShares(userShares)} ({formatUsdt(userShares * plot.currentPrice)})
                </span>
              </div>

              {tradeTab === 'buy' && buyQuote && (
                <div className="flex flex-col gap-3">
                  <div>
                    <div className="flex items-center justify-between text-[11px] font-mono text-slate-400 mb-1">
                      <label htmlFor="buy-usdt-input">amount (USD · paid in SOL)</label>
                      <span className="tabular-nums">
                        bal: {hasLiveSolPrice ? formatUsdt(solUsdValue) : '--'} / {solBalance.toFixed(4)} SOL
                      </span>
                    </div>
                    <div className="relative">
                      <input
                        id="buy-usdt-input"
                        type="number"
                        min="0.01"
                        step="any"
                        value={buyAmountStr}
                        onChange={(e) => setBuyAmountStr(e.target.value)}
                        className="w-full h-11 rounded-xl bg-[#111216] border border-white/[0.1] focus:border-[#4ade80] focus:outline-none px-3.5 pr-16 font-mono text-sm font-bold text-white tabular-nums"
                      />
                      <span className="absolute right-3.5 top-1/2 -translate-y-1/2 font-mono text-xs font-bold text-[#4ade80]">
                        USD
                      </span>
                    </div>

                    <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5 mt-2">
                      {[
                        { label: '$1', val: 1 },
                        { label: '$5', val: 5 },
                        { label: '$10', val: 10 },
                        { label: '$25', val: 25 },
                        { label: '$50', val: 50 },
                        {
                          label: 'Max',
                          val: maxSpendableUsd,
                        },
                      ].map((chip) => (
                        <button
                          key={chip.label}
                          type="button"
                          onClick={() => setBuyAmountStr(String(chip.val))}
                          className="min-h-[34px] rounded-lg bg-[#111216] hover:bg-[#1e2028] border border-white/[0.08] font-mono text-[11px] font-bold text-slate-200 transition-all active:scale-95"
                        >
                          {chip.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="rounded-xl bg-[#111216] border border-white/[0.08] p-3 flex flex-col gap-1.5 font-mono text-[11px]">
                    <div className="flex justify-between">
                      <span className="text-slate-400">cost (SOL / USD)</span>
                      <span className="font-bold text-sky-300 tabular-nums">
                        {hasLiveSolPrice
                          ? `${(buyUsdt / (solUsdPrice as number)).toFixed(4)} SOL (${formatUsdt(buyUsdt)})`
                          : formatUsdt(buyUsdt)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">you receive</span>
                      <span className="font-bold text-white tabular-nums">
                        {formatShares(buyQuote.sharesReceived)} ${plot.ticker}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">market cap</span>
                      <span className="text-slate-200 tabular-nums">
                        {formatCompactUsdt(marketCap)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">
                        {activeCreatorPctLabel} Creator Reward
                      </span>
                      <span className="text-[#4ade80] tabular-nums">
                        {formatUsdt(buyQuote.creatorRewardUsdt, 4)}
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => void handleExecuteBuy()}
                    disabled={isSubmittingTrade}
                    className={`w-full min-h-[46px] rounded-xl font-extrabold text-sm flex items-center justify-center gap-2 transition-all ${
                      isSubmittingTrade
                        ? 'bg-[#4ade80]/60 text-black cursor-wait'
                        : 'bg-[#4ade80] hover:brightness-110 text-black shadow-[0_0_24px_rgba(74,222,128,0.3)] active:scale-[0.98]'
                    }`}
                  >
                    {!wallet.connected ? (
                      <>
                        <Wallet className="w-4 h-4" />
                        <span>Log in to trade</span>
                      </>
                    ) : isSubmittingTrade ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Confirming on Solana...</span>
                      </>
                    ) : (
                      <span>Buy ${plot.ticker}</span>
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
                        className="w-full h-11 rounded-xl bg-[#111216] border border-white/[0.1] focus:border-[#f87171] focus:outline-none px-3.5 pr-16 font-mono text-sm font-bold text-white tabular-nums"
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
                          onClick={() =>
                            setSellSharesStr(
                              String(pct === 1 ? userShares : Number((userShares * pct).toFixed(4)))
                            )
                          }
                          className="min-h-[34px] rounded-lg bg-[#111216] hover:bg-[#f87171]/20 border border-white/[0.08] font-mono text-[11px] font-bold text-slate-200 transition-all active:scale-95"
                        >
                          {pct === 1 ? '100% / Max' : `${pct * 100}%`}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="rounded-xl bg-[#111216] border border-white/[0.08] p-3 flex flex-col gap-1.5 font-mono text-[11px]">
                    <div className="flex justify-between">
                      <span className="text-slate-400">you receive</span>
                      <span className="font-bold text-[#4ade80] tabular-nums">
                        {hasLiveSolPrice
                          ? `${(sellQuote.netPayoutUsdt / (solUsdPrice as number)).toFixed(4)} SOL (${formatUsdt(sellQuote.netPayoutUsdt)})`
                          : formatUsdt(sellQuote.netPayoutUsdt)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">
                        {activeCreatorPctLabel} Creator Reward
                      </span>
                      <span className="text-[#facc15] tabular-nums">
                        {formatUsdt(sellQuote.creatorRewardUsdt, 4)}
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => void handleExecuteSell(sellShares)}
                    disabled={!canSubmitSell}
                    className={`w-full min-h-[46px] rounded-xl font-extrabold text-sm flex items-center justify-center gap-2 transition-all ${
                      isSubmittingTrade
                        ? 'bg-[#f87171]/60 text-black cursor-wait'
                        : !canSubmitSell
                          ? 'bg-white/10 text-slate-500 cursor-not-allowed'
                          : 'bg-[#f87171] hover:brightness-110 text-black shadow-[0_0_24px_rgba(248,113,113,0.3)] active:scale-[0.98]'
                    }`}
                  >
                    {!wallet.connected ? (
                      <>
                        <Wallet className="w-4 h-4" />
                        <span>Log in to sell</span>
                      </>
                    ) : isSubmittingTrade ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Confirming on Solana...</span>
                      </>
                    ) : userShares <= 0 ? (
                      <span>No ${plot.ticker} shares held</span>
                    ) : (
                      <span>Sell ${plot.ticker}</span>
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
            </section>

            {/* Clean Pump.fun Bonding Curve Progress Card (No Liquidity/Pool labels) */}
            <div className="rounded-2xl bg-[#0a0b0e] border border-white/[0.08] p-4 flex flex-col gap-3">
              <div className="flex items-center justify-between font-mono text-xs">
                <span className="font-bold text-white">
                  Bonding Curve Progress: {poolStats.curveFilledPct.toFixed(2)}%
                </span>
                <span className="text-[10px] text-[#4ade80]">
                  {onChainPoolState?.existsOnChain ? 'Live on Devnet' : 'Devnet Active'}
                </span>
              </div>
              <div className="h-3 w-full rounded-full bg-[#111216] border border-white/[0.08] overflow-hidden">
                <div
                  className="h-full bg-[#4ade80] transition-all duration-300"
                  style={{
                    width: `${Math.max(3, poolStats.curveFilledPct)}%`,
                  }}
                />
              </div>
              <div className="grid grid-cols-2 gap-2 font-mono text-[11px]">
                <div className="rounded-xl bg-[#111216] border border-white/[0.06] px-3 py-2">
                  <div className="text-[10px] text-slate-500">Market Cap</div>
                  <div className="font-bold text-white tabular-nums">
                    {formatCompactUsdt(marketCap)}
                  </div>
                </div>
                <div className="rounded-xl bg-[#111216] border border-white/[0.06] px-3 py-2">
                  <div className="text-[10px] text-slate-500">Your Shares</div>
                  <div className="font-bold text-[#4ade80] tabular-nums">
                    {formatShares(userShares)}
                  </div>
                </div>
              </div>
              <ContractVerifiedBadge compact />
            </div>

            {/* Empire Creator & 0.3% Creator Rewards Card + Claim / Withdraw */}
            <div className="rounded-2xl bg-[#0a0b0e] border border-white/[0.08] p-4 flex flex-col gap-3">
              <div className="flex items-start gap-3">
                <div className="w-12 h-12 rounded-xl overflow-hidden shrink-0 bg-[#111216]">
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
                </div>
              </div>

              <div className="pt-2.5 border-t border-white/[0.08] flex flex-col gap-2.5">
                <div className="flex items-center justify-between gap-2 font-mono">
                  <div>
                    <div className="text-[10px] text-slate-400">
                      Creator Rewards (0.3% / trade)
                    </div>
                    <div className="text-sm font-extrabold text-[#facc15] tabular-nums">
                      {formatUsdt(earnedCreatorUsd, 4)}{' '}
                      <span className="text-[11px] font-semibold text-[#4ade80]">
                        ({earnedCreatorSol.toFixed(4)} SOL)
                      </span>
                    </div>
                  </div>
                  {isCreatorOrAdmin && onWithdrawSol && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowClaimRewards((prev) => !prev);
                        setRewardFeedback(null);
                        if (!rewardAmountSol) {
                          const defaultAmt = Math.min(earnedCreatorSol, maxWithdrawRewardSol);
                          if (defaultAmt > 0) setRewardAmountSol(defaultAmt.toFixed(4));
                        }
                      }}
                      className="min-h-[32px] px-3 rounded-lg bg-[#4ade80] hover:brightness-110 text-black font-mono text-[10px] font-extrabold shrink-0 transition-all active:scale-95"
                    >
                      {showClaimRewards ? 'Close' : 'Claim / Withdraw Rewards'}
                    </button>
                  )}
                </div>

                {showClaimRewards && isCreatorOrAdmin && onWithdrawSol && (
                  <form
                    onSubmit={(e) => void handleClaimCreatorRewards(e)}
                    className="rounded-xl bg-[#111216] border border-white/[0.08] p-3 flex flex-col gap-2 font-mono text-[11px]"
                  >
                    <input
                      type="text"
                      value={rewardToAddress}
                      onChange={(e) => setRewardToAddress(e.target.value)}
                      placeholder="Destination Solana wallet address"
                      className="w-full h-9 rounded-lg bg-black border border-white/[0.12] px-2.5 text-white placeholder:text-slate-500 focus:border-[#4ade80] focus:outline-none"
                    />
                    <div className="flex gap-2">
                      <input
                        type="number"
                        min="0.0001"
                        step="any"
                        value={rewardAmountSol}
                        onChange={(e) => setRewardAmountSol(e.target.value)}
                        placeholder="SOL amount"
                        className="flex-1 h-9 rounded-lg bg-black border border-white/[0.12] px-2.5 text-white placeholder:text-slate-500 focus:border-[#4ade80] focus:outline-none tabular-nums"
                      />
                      <button
                        type="button"
                        onClick={() => setRewardAmountSol(maxWithdrawRewardSol.toFixed(4))}
                        className="h-9 px-2.5 rounded-lg bg-white/10 hover:bg-white/15 text-slate-200 font-bold"
                      >
                        Max
                      </button>
                    </div>
                    <button
                      type="submit"
                      disabled={claimingRewards}
                      className="h-9 rounded-lg bg-[#facc15] hover:brightness-110 text-black font-extrabold flex items-center justify-center gap-1.5"
                    >
                      {claimingRewards ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span>Sending SOL...</span>
                        </>
                      ) : (
                        <span>Withdraw SOL Rewards</span>
                      )}
                    </button>
                    {rewardFeedback && (
                      <div
                        className={`text-[10px] flex items-center justify-between gap-2 ${
                          rewardFeedback.tone === 'error' ? 'text-rose-300' : 'text-[#4ade80]'
                        }`}
                      >
                        <span className="break-words">{rewardFeedback.text}</span>
                        {rewardFeedback.txSig && (
                          <a
                            href={getDevnetSolscanUrl('tx', rewardFeedback.txSig)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="underline shrink-0"
                          >
                            Solscan
                          </a>
                        )}
                      </div>
                    )}
                  </form>
                )}
              </div>
            </div>
          </aside>
        </div>
      </main>

      {/* ALWAYS-VISIBLE STICKY BOTTOM BAR (Visible Immediately Without Scrolling) */}
      <div className="fixed bottom-0 left-0 right-0 z-50 bg-black/95 backdrop-blur-xl border-t border-gray-900 p-3">
        <div className="max-w-3xl mx-auto flex flex-col gap-2">
          {/* Feedback / Confirmation Status Banner inside Sticky Bar */}
          {feedbackMsg && (
            <div
              className={`px-3 py-1.5 rounded-xl border font-mono text-[11px] flex items-center justify-between gap-2 ${
                feedbackTone === 'error'
                  ? 'bg-[#f87171]/15 border-[#f87171]/40 text-rose-200'
                  : 'bg-[#4ade80]/10 border-[#4ade80]/35 text-[#4ade80]'
              }`}
            >
              <span className="truncate">{feedbackMsg}</span>
              {lastConfirmedSig && feedbackTone === 'success' && (
                <a
                  href={`https://solscan.io/tx/${lastConfirmedSig}?cluster=devnet`}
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

          {/* Optional Quick-Buy Input Row when toggled at $0 balance */}
          {!hasSolBalance && showQuickBuySheet && (
            <div className="flex items-center gap-1.5">
              {[1, 5, 10].map((amt) => (
                <button
                  key={amt}
                  type="button"
                  onClick={() => void handleExecuteBuy(amt)}
                  disabled={isSubmittingTrade}
                  className="flex-1 min-h-[36px] rounded-full bg-[#111216] hover:bg-[#1e2028] border border-white/[0.12] font-mono text-xs font-bold text-white"
                >
                  ${amt}
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  setShowQuickBuySheet(false);
                  if (!wallet.connected) onOpenWalletModal();
                  else onOpenProfileDrawer('deposit');
                }}
                className="px-3.5 min-h-[36px] rounded-full bg-[#4ade80]/15 border border-[#4ade80]/40 font-mono text-xs font-bold text-[#4ade80]"
              >
                Add Funds
              </button>
            </div>
          )}

          {/* Top Info Line: Native SOL Balance + 0.3% Creator Reward */}
          <div className="flex items-center justify-between text-[10px] font-mono px-1">
            <span className="text-slate-400 tabular-nums">
              Bal:{' '}
              <strong className="text-white">
                {hasLiveSolPrice ? formatUsdt(solUsdValue) : '--'}
              </strong>{' '}
              / {solBalance.toFixed(4)} SOL
              {userShares > 0.001 && (
                <span className="text-[#4ade80] ml-2">
                  · Held {formatShares(userShares)} ${plot.ticker}
                </span>
              )}
            </span>
            <span className="text-[#facc15] font-semibold">0.3% Creator Reward</span>
          </div>

          {!hasSolBalance ? (
            /* Unfunded SOL Balance: Full-Width Mint-Green ↓ Deposit Pill + Quick Buy */
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  if (!wallet.connected) onOpenWalletModal();
                  else onOpenProfileDrawer('deposit');
                }}
                className="flex-1 min-h-[46px] rounded-full bg-[#4ade80] hover:brightness-110 text-black font-extrabold text-sm flex items-center justify-center gap-1.5 shadow-[0_0_24px_rgba(74,222,128,0.3)] transition-all active:scale-[0.98]"
              >
                <span>↓ Deposit</span>
              </button>
              <button
                type="button"
                onClick={() => setShowQuickBuySheet((prev) => !prev)}
                className="px-4 min-h-[46px] rounded-full bg-[#15171e] hover:bg-[#1e212b] border border-white/[0.12] text-white font-bold text-xs whitespace-nowrap transition-all active:scale-[0.98]"
              >
                Quick Buy
              </button>
            </div>
          ) : (
            /* Funded Native SOL Balance: Quick Amounts ($1, $5, $10, Max) + Side-by-Side Buy & Sell */
            <div className="flex flex-col gap-2">
              <div className="grid grid-cols-4 gap-1.5">
                {[
                  { label: '$1', val: 1 },
                  { label: '$5', val: 5 },
                  { label: '$10', val: 10 },
                  {
                    label: 'Max',
                    val: maxSpendableUsd,
                  },
                ].map((chip) => {
                  const selected = Math.abs(buyUsdt - chip.val) < 0.001;
                  return (
                    <button
                      key={chip.label}
                      type="button"
                      onClick={() => setBuyAmountStr(String(chip.val))}
                      className={`min-h-[32px] rounded-full font-mono text-xs font-bold transition-all active:scale-95 ${
                        selected
                          ? 'bg-white text-black'
                          : 'bg-[#14161c] hover:bg-[#1d2028] border border-white/[0.08] text-slate-200'
                      }`}
                    >
                      {chip.label}
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={isSubmittingTrade}
                  onClick={() => void handleExecuteBuy(buyUsdt > 0 ? buyUsdt : 1)}
                  className="min-h-[46px] rounded-full bg-[#4ade80] hover:brightness-110 text-black font-extrabold text-sm flex items-center justify-center gap-1.5 shadow-[0_0_20px_rgba(74,222,128,0.28)] transition-all active:scale-[0.98] disabled:opacity-60"
                >
                  {isSubmittingTrade ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <span>Buy ${buyUsdt > 0 ? buyUsdt.toFixed(buyUsdt % 1 === 0 ? 0 : 2) : '1'}</span>
                  )}
                </button>

                <button
                  type="button"
                  disabled={isSubmittingTrade || userShares <= 0}
                  onClick={() => {
                    if (sellShares > 0 && sellShares <= userShares) {
                      void handleExecuteSell(sellShares);
                    } else {
                      setTradeTab('sell');
                      setSellSharesStr(String(userShares));
                      setFeedbackTone('error');
                      setFeedbackMsg('Confirm your share amount to sell.');
                    }
                  }}
                  className="min-h-[46px] rounded-full bg-[#f87171] hover:brightness-110 text-black font-extrabold text-sm flex items-center justify-center gap-1.5 shadow-[0_0_20px_rgba(248,113,113,0.25)] transition-all active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {isSubmittingTrade ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <span>{userShares <= 0 ? 'No Shares' : 'Sell'}</span>
                  )}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
