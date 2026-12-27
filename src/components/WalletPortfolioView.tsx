import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowDownToLine,
  ArrowUpDown,
  ArrowUpRight,
  BarChart3,
  Check,
  Coins,
  Copy,
  Crown,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  LogOut,
  Pencil,
  Plus,
  RefreshCw,
  Send,
  Swords,
  Trophy,
  X,
} from 'lucide-react';
import {
  BASE_FLOOR_PRICE_USDT,
  getAdminWallet,
  MIN_SOL_FOR_GAS,
  OFFICIAL_ADMIN_WALLET,
  SOLANA_USDC_MINT,
  TOTAL_PLOT_SUPPLY,
} from '../config/constants';
import {
  ActivityEvent,
  CreatorRewardEntry,
  Plot,
  SupabaseUserHolding,
  UserHolding,
  WalletState,
} from '../types/territory';
import {
  formatCompactUsdt,
  formatSharePrice,
  formatShares,
  formatUsdt,
  shortenAddress,
} from '../utils/bondingCurve';
import { exportWalletCredentials } from '../utils/embeddedWallet';
import {
  fetchJupiterQuote,
  fetchSolToUsdcSpotRate,
  JupiterQuoteResponse,
  SwapDirection,
  SwapQuotePreview,
} from '../utils/jupiterSwap';
import { EmpireWar } from '../types/war';
import { getWinnerEmpireWarVolume } from '../utils/warFeeRules';
import { getWarriorGamerTag } from '../utils/warriorIdentity';
import { EmpireAvatar } from './EmpireAvatar';
import { WarriorAvatar } from './WarriorAvatar';

type PortfolioTab = 'open' | 'closed' | 'activity' | 'rewards';
type PnlTimeframe = '1D' | '1W' | '1M' | 'All';

interface WalletPortfolioViewProps {
  isAdmin: boolean;
  initialAction?: 'none' | 'deposit' | 'receive';
  wallet: WalletState;
  solUsdPrice?: number | null;
  plots: Plot[];
  holdings: Record<string, UserHolding>;
  adminHoldings?: SupabaseUserHolding[];
  activities: ActivityEvent[];
  creatorRewardLedger: CreatorRewardEntry[];
  wars?: EmpireWar[];
  totalAdminFeesUsdt?: number;
  onDisconnect: () => void;
  onRefreshBalance: () => Promise<{
    balance: number;
    usdcBalance?: number;
    solBalance?: number;
    syncedFromRpc: boolean;
  }>;
  onWithdrawUsdt: (
    toAddress: string,
    amount: number
  ) => Promise<{ ok: boolean; txSignature?: string; error?: string }>;
  onWithdrawSol?: (
    toAddress: string,
    amountSol: number
  ) => Promise<{ ok: boolean; txSignature?: string; error?: string }>;
  onExecuteSwap: (params: {
    direction: SwapDirection;
    inAmountUi: number;
    outAmountUi: number;
    quoteResponse: JupiterQuoteResponse;
  }) => Promise<{ ok: boolean; txSignature?: string; error?: string }>;
  onTradeEmpire: (plot: Plot, tab: 'buy' | 'sell') => void;
  onOpenMintModal: () => void;
}

interface PnlPoint {
  timestamp: number;
  label: string;
  pnl: number;
}

export const WalletPortfolioView: React.FC<WalletPortfolioViewProps> = ({
  isAdmin,
  initialAction = 'none',
  wallet,
  solUsdPrice = null,
  plots,
  holdings,
  adminHoldings = [],
  activities,
  creatorRewardLedger,
  wars = [],
  totalAdminFeesUsdt = 0,
  onDisconnect,
  onRefreshBalance,
  onWithdrawUsdt,
  onWithdrawSol,
  onExecuteSwap,
  onTradeEmpire,
  onOpenMintModal,
}) => {
  const [activeSubTab, setActiveSubTab] = useState<PortfolioTab>('open');
  const [timeframe, setTimeframe] = useState<PnlTimeframe>('All');
  const [panelMode, setPanelMode] = useState<'none' | 'deposit' | 'receive' | 'withdraw' | 'export'>(
    initialAction === 'deposit' ? 'deposit' : initialAction === 'receive' ? 'receive' : 'none'
  );
  const [showCalloutStats, setShowCalloutStats] = useState(false);
  const [showSwapCard, setShowSwapCard] = useState(false);
  const [bioText, setBioText] = useState('');
  const [editingBio, setEditingBio] = useState(false);
  const [bioDraft, setBioDraft] = useState('');
  const [followingCount, setFollowingCount] = useState(0);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [copiedAddr, setCopiedAddr] = useState(false);
  const [copiedKey, setCopiedKey] = useState(false);
  const [revealKey, setRevealKey] = useState(false);
  const [exportFormat, setExportFormat] = useState<'phrase' | 'base58'>('phrase');
  const [refreshingBal, setRefreshingBal] = useState(false);
  const [withdrawTo, setWithdrawTo] = useState('');
  const [withdrawAmt, setWithdrawAmt] = useState('');
  const [withdrawing, setWithdrawing] = useState(false);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [actionTone, setActionTone] = useState<'success' | 'error'>('success');
  const [actionTxSig, setActionTxSig] = useState<string | null>(null);
  const [showClaimRewards, setShowClaimRewards] = useState(false);
  const [rewardTo, setRewardTo] = useState('');
  const [rewardAmtSol, setRewardAmtSol] = useState('');
  const [claimingRewards, setClaimingRewards] = useState(false);
  const chartSvgRef = useRef<SVGSVGElement | null>(null);

  const isExclusiveAdmin =
    isAdmin && (wallet.address ?? '').trim() === OFFICIAL_ADMIN_WALLET;

  useEffect(() => {
    if (initialAction === 'deposit' || initialAction === 'receive') {
      setPanelMode(initialAction);
    }
  }, [initialAction]);

  useEffect(() => {
    const addr = (wallet.address ?? '').trim();
    if (!addr || typeof window === 'undefined' || !window.localStorage) {
      setBioText('');
      setFollowingCount(0);
      return;
    }
    try {
      const savedBio = window.localStorage.getItem(`territoryx_bio_v1_${addr}`) || '';
      setBioText(savedBio);
      const rawFollowing = window.localStorage.getItem('territoryx_followed_creators_v1');
      if (rawFollowing) {
        const parsed = JSON.parse(rawFollowing);
        setFollowingCount(Array.isArray(parsed) ? parsed.length : 0);
      }
    } catch {
      // ignore storage errors
    }
  }, [wallet.address]);

  const handleSaveBio = () => {
    const clean = bioDraft.trim().slice(0, 120);
    setBioText(clean);
    setEditingBio(false);
    const addr = (wallet.address ?? '').trim();
    if (addr && typeof window !== 'undefined' && window.localStorage) {
      try {
        window.localStorage.setItem(`territoryx_bio_v1_${addr}`, clean);
      } catch {
        // ignore storage errors
      }
    }
  };

  // Jupiter SOL <-> USDC Swap State
  const [swapDirection, setSwapDirection] = useState<SwapDirection>('SOL_TO_USDC');
  const [swapAmountStr, setSwapAmountStr] = useState('');
  const [spotRate, setSpotRate] = useState<number | null>(null);
  const [quotePreview, setQuotePreview] = useState<SwapQuotePreview | null>(null);
  const [quotingSwap, setQuotingSwap] = useState(false);
  const [swapping, setSwapping] = useState(false);
  const [swapError, setSwapError] = useState<string | null>(null);
  const [swapSuccessSig, setSwapSuccessSig] = useState<string | null>(null);

  const solBalance = wallet.solBalance ?? 0;
  const usdcBalance = wallet.usdtBalance ?? 0;

  useEffect(() => {
    const controller = new AbortController();
    fetchSolToUsdcSpotRate(controller.signal).then((rate) => {
      if (rate && rate > 0) setSpotRate(rate);
    });
    return () => controller.abort();
  }, []);

  const parsedSwapAmount = Math.max(0, parseFloat(swapAmountStr) || 0);

  useEffect(() => {
    if (parsedSwapAmount <= 0) {
      setQuotePreview(null);
      setQuotingSwap(false);
      return;
    }

    const controller = new AbortController();
    setQuotingSwap(true);
    setSwapError(null);

    const timer = window.setTimeout(() => {
      fetchJupiterQuote({
        direction: swapDirection,
        amount: parsedSwapAmount,
        slippageBps: 50,
        signal: controller.signal,
      })
        .then((res) => {
          setQuotePreview(res);
          setQuotingSwap(false);
        })
        .catch((err) => {
          if (controller.signal.aborted) return;
          setQuotePreview(null);
          setQuotingSwap(false);
          setSwapError(
            err instanceof Error ? err.message : 'Unable to fetch Jupiter quote.'
          );
        });
    }, 320);

    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [swapDirection, parsedSwapAmount]);

  const plotByEmpire = useMemo(() => {
    const map = new Map<string, Plot>();
    for (const p of plots) {
      if (p.claimed) map.set(p.empireId || p.id, p);
    }
    return map;
  }, [plots]);

  const openPositions = useMemo(() => {
    return Object.entries(holdings)
      .filter(([, h]) => h.shares > 0.001)
      .map(([key, h]) => {
        const plot = plotByEmpire.get(key) || plots.find((p) => p.id === h.plotId);
        return plot ? { holding: h, plot, key } : null;
      })
      .filter((x): x is { holding: UserHolding; plot: Plot; key: string } => x !== null);
  }, [holdings, plotByEmpire, plots]);

  // Keep unused prop referenced cleanly; Admin 2.0% shares now live directly inside unified `holdings`/`openPositions`.
  void isAdmin;
  void adminHoldings;
  void OFFICIAL_ADMIN_WALLET;

  const myActivities = useMemo(() => {
    if (!wallet.address) return [];
    return activities
      .filter((act) => act.actorWallet === wallet.address)
      .sort((a, b) => b.timestamp - a.timestamp);
  }, [activities, wallet.address]);

  const closedPositions = useMemo(() => {
    const openKeys = new Set(openPositions.map((p) => p.key));
    const stats = new Map<
      string,
      { plot: Plot | undefined; ticker: string; empireName: string; boughtUsdt: number; soldUsdt: number; lastTs: number }
    >();

    for (const act of myActivities) {
      if (act.type !== 'BUY' && act.type !== 'SELL') continue;
      const key = act.empireId || act.ticker;
      if (!key || openKeys.has(key)) continue;
      const existing = stats.get(key) ?? {
        plot: plotByEmpire.get(key),
        ticker: act.ticker,
        empireName: act.empireName,
        boughtUsdt: 0,
        soldUsdt: 0,
        lastTs: act.timestamp,
      };
      if (act.type === 'BUY') existing.boughtUsdt += act.usdtAmount || 0;
      if (act.type === 'SELL') existing.soldUsdt += act.usdtAmount || 0;
      existing.lastTs = Math.max(existing.lastTs, act.timestamp);
      stats.set(key, existing);
    }

    return Array.from(stats.entries()).map(([key, item]) => ({
      key,
      ...item,
      realizedPnl: item.soldUsdt - item.boughtUsdt,
    }));
  }, [myActivities, openPositions, plotByEmpire]);

  const createdEmpires = useMemo(() => {
    const activeAdmin = getAdminWallet();
    return plots.filter((p) => {
      if (!p.claimed || !wallet.address) return false;
      const creatorAddr = p.creatorWallet || p.ownerWallet;
      return (
        creatorAddr === wallet.address ||
        (isAdmin && Boolean(activeAdmin) && creatorAddr === activeAdmin)
      );
    });
  }, [plots, wallet.address, isAdmin]);

  const myCreatorRewards = useMemo(() => {
    const activeAdmin = getAdminWallet();
    return creatorRewardLedger.filter(
      (entry) =>
        (wallet.address && entry.creatorWallet === wallet.address) ||
        (isAdmin && Boolean(activeAdmin) && entry.creatorWallet === activeAdmin)
    );
  }, [creatorRewardLedger, wallet.address, isAdmin]);

  const totalCreatorRewardsEarned = useMemo(
    () => createdEmpires.reduce((sum, emp) => sum + (emp.creatorRewardsEarned ?? 0), 0),
    [createdEmpires]
  );

  const myCreatedEmpireIds = useMemo(
    () => new Set(createdEmpires.map((e) => e.empireId || e.id)),
    [createdEmpires]
  );

  const myWars = useMemo(() => {
    return wars
      .filter(
        (w) =>
          myCreatedEmpireIds.has(w.challengerId) ||
          myCreatedEmpireIds.has(w.defenderId) ||
          (wallet.address &&
            (w.challengerCreatorWallet === wallet.address ||
              w.defenderCreatorWallet === wallet.address))
      )
      .sort((a, b) => (b.endsAt || b.createdAt || 0) - (a.endsAt || a.createdAt || 0));
  }, [wars, myCreatedEmpireIds, wallet.address]);

  const myWonWars = useMemo(() => {
    return myWars.filter((w) => {
      if ((w.status !== 'settled' && w.status !== 'ended') || !w.winnerId) return false;
      return myCreatedEmpireIds.has(w.winnerId);
    });
  }, [myWars, myCreatedEmpireIds]);

  const totalWarVictoryRewardsUsdt = useMemo(() => {
    return myWonWars.reduce((sum, w) => {
      const winnerVol = getWinnerEmpireWarVolume(w);
      return sum + winnerVol * 0.005;
    }, 0);
  }, [myWonWars]);

  const traderFollowersCount = useMemo(() => {
    const uniqueTraders = new Set<string>();
    for (const entry of myCreatorRewards) {
      if (entry.traderWallet && entry.traderWallet !== wallet.address) {
        uniqueTraders.add(entry.traderWallet);
      }
    }
    return uniqueTraders.size;
  }, [myCreatorRewards, wallet.address]);

  const calloutStats = useMemo(() => {
    const totalTrades = myActivities.filter((a) => a.type === 'BUY' || a.type === 'SELL').length;
    const totalVolumeUsdt = myActivities
      .filter((a) => a.type === 'BUY' || a.type === 'SELL')
      .reduce((sum, a) => sum + (a.usdtAmount || 0), 0);
    const closedWins = closedPositions.filter((c) => c.realizedPnl > 0).length;
    const closedLosses = closedPositions.filter((c) => c.realizedPnl < 0).length;
    const totalEvaluated = closedWins + closedLosses;
    const winRatePct = totalEvaluated > 0 ? (closedWins / totalEvaluated) * 100 : 0;
    return {
      totalTrades,
      totalVolumeUsdt,
      closedWins,
      closedLosses,
      winRatePct,
      warsWon: myWonWars.length,
      totalWars: myWars.length,
    };
  }, [myActivities, closedPositions, myWonWars.length, myWars.length]);

  const portfolioStats = useMemo(() => {
    let heldValue = 0;
    let totalInvested = 0;
    for (const { holding, plot } of openPositions) {
      heldValue += holding.shares * plot.currentPrice;
      totalInvested += holding.totalInvestedUsdt || 0;
    }
    const unrealizedPnl = heldValue - totalInvested;
    const effectiveSolRate = solUsdPrice && solUsdPrice > 0 ? solUsdPrice : spotRate ?? 0;
    const solUsdValue = effectiveSolRate > 0 ? solBalance * effectiveSolRate : 0;
    const cashUsdValue = usdcBalance + solUsdValue;
    const totalEquity = cashUsdValue + heldValue;
    const pnlPct = totalInvested > 0 ? (unrealizedPnl / totalInvested) * 100 : 0;
    return {
      heldValue,
      totalInvested,
      unrealizedPnl,
      solUsdValue,
      cashUsdValue,
      totalEquity,
      pnlPct,
    };
  }, [openPositions, usdcBalance, solBalance, solUsdPrice, spotRate]);

  // Interactive PnL Line Chart series filtered by 1D | 1W | 1M | All timeframe pills
  const pnlSeries: PnlPoint[] = useMemo(() => {
    const now = Date.now();
    const cutoff =
      timeframe === '1D'
        ? now - 86_400_000
        : timeframe === '1W'
          ? now - 86_400_000 * 7
          : timeframe === '1M'
            ? now - 86_400_000 * 30
            : 0;

    const chrono = [...myActivities]
      .filter((a) => (a.type === 'BUY' || a.type === 'SELL') && a.timestamp >= cutoff)
      .sort((a, b) => a.timestamp - b.timestamp);

    if (chrono.length === 0) {
      const span =
        timeframe === '1D'
          ? 3_600_000 * 6
          : timeframe === '1W'
            ? 86_400_000 * 2
            : timeframe === '1M'
              ? 86_400_000 * 7
              : 3_600_000 * 6;
      return [
        { timestamp: now - span * 3, label: timeframe === '1D' ? '18h' : 'Start', pnl: 0 },
        { timestamp: now - span * 2, label: timeframe === '1D' ? '12h' : 'Mid', pnl: 0 },
        { timestamp: now - span, label: timeframe === '1D' ? '6h' : 'Prev', pnl: 0 },
        { timestamp: now, label: 'Now', pnl: Number(portfolioStats.unrealizedPnl.toFixed(4)) },
      ];
    }

    let runningCashflow = 0;
    const pts: PnlPoint[] = [
      {
        timestamp: chrono[0].timestamp - 60_000,
        label: 'Start',
        pnl: 0,
      },
    ];

    for (const tr of chrono) {
      runningCashflow += tr.type === 'SELL' ? tr.usdtAmount : -tr.usdtAmount;
      const dt = new Date(tr.timestamp);
      pts.push({
        timestamp: tr.timestamp,
        label:
          timeframe === '1D'
            ? dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
            : dt.toLocaleDateString([], { month: 'short', day: 'numeric' }),
        pnl: Number((runningCashflow + portfolioStats.heldValue).toFixed(4)),
      });
    }

    return pts;
  }, [myActivities, portfolioStats.heldValue, portfolioStats.unrealizedPnl, timeframe]);

  // SVG PnL Chart geometry
  const chartGeom = useMemo(() => {
    const width = 360;
    const height = 104;
    const padX = 8;
    const padY = 12;
    const values = pnlSeries.map((p) => p.pnl);
    const rawMin = Math.min(0, ...values);
    const rawMax = Math.max(0, ...values);
    const spread = Math.max(0.5, rawMax - rawMin);
    const minV = rawMin - spread * 0.15;
    const maxV = rawMax + spread * 0.15;

    const coords = pnlSeries.map((pt, idx) => {
      const x =
        pnlSeries.length === 1
          ? width / 2
          : padX + (idx / (pnlSeries.length - 1)) * (width - padX * 2);
      const y =
        padY + (1 - (pt.pnl - minV) / Math.max(1e-6, maxV - minV)) * (height - padY * 2);
      return { ...pt, x, y, idx };
    });

    const linePath = coords
      .map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
      .join(' ');
    const areaPath = `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${height} L ${coords[0].x.toFixed(1)} ${height} Z`;
    const zeroY = padY + (1 - (0 - minV) / Math.max(1e-6, maxV - minV)) * (height - padY * 2);

    return { width, height, padX, coords, linePath, areaPath, zeroY };
  }, [pnlSeries]);

  const activePoint =
    hoverIdx !== null && chartGeom.coords[hoverIdx]
      ? chartGeom.coords[hoverIdx]
      : chartGeom.coords[chartGeom.coords.length - 1];
  const isPnlPositive = activePoint.pnl >= 0;
  const strokeColor = isPnlPositive ? '#4ade80' : '#f87171';

  const handleScrub = (clientX: number) => {
    const el = chartSvgRef.current;
    if (!el || chartGeom.coords.length === 0) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const idx = Math.round(ratio * (chartGeom.coords.length - 1));
    setHoverIdx(idx);
  };

  const handleCopyAddress = async () => {
    if (!wallet.address) return;
    try {
      await navigator.clipboard.writeText(wallet.address);
      setCopiedAddr(true);
      setTimeout(() => setCopiedAddr(false), 1800);
    } catch {
      setCopiedAddr(true);
    }
  };

  const handleRefreshLiveBalance = async () => {
    setRefreshingBal(true);
    setActionMsg(null);
    setActionTxSig(null);
    const { balance, solBalance: nextSol, syncedFromRpc } = await onRefreshBalance();
    setRefreshingBal(false);
    setActionTone(syncedFromRpc ? 'success' : 'error');
    setActionMsg(
      syncedFromRpc
        ? `Solana Devnet synced: ${(nextSol ?? 0).toFixed(4)} SOL · ${formatUsdt(balance)} USDC.`
        : `Solana Devnet RPC temporarily unreachable. Current balance: ${(nextSol ?? 0).toFixed(4)} SOL.`
    );
  };

  const handleCopyKey = async () => {
    const creds = await exportWalletCredentials(wallet);
    const val =
      exportFormat === 'phrase' && creds.recoveryPhrase
        ? creds.recoveryPhrase
        : creds.secretKeyBase58;
    if (!val) return;
    try {
      await navigator.clipboard.writeText(val);
      setCopiedKey(true);
      setTimeout(() => setCopiedKey(false), 2000);
    } catch {
      setCopiedKey(true);
    }
  };

  const handleWithdrawSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (withdrawing) return;
    setActionMsg(null);
    setActionTxSig(null);
    const amt = parseFloat(withdrawAmt) || 0;
    if (solBalance < MIN_SOL_FOR_GAS) {
      setActionTone('error');
      setActionMsg(
        `Insufficient SOL for gas fees (${solBalance.toFixed(4)} SOL). Deposit at least ${MIN_SOL_FOR_GAS} SOL on Solana.`
      );
      return;
    }
    if (amt <= 0 || amt > usdcBalance) {
      setActionTone('error');
      setActionMsg(`Insufficient SPL-USDC balance (${formatUsdt(usdcBalance)} USDC).`);
      return;
    }

    setWithdrawing(true);
    const res = await onWithdrawUsdt(withdrawTo.trim(), amt);
    setWithdrawing(false);

    if (res.ok) {
      setActionTone('success');
      setActionTxSig(res.txSignature ?? null);
      setActionMsg(`Confirmed & sent ${formatUsdt(amt)} USDC to ${shortenAddress(withdrawTo.trim())}.`);
      setWithdrawTo('');
      setWithdrawAmt('');
    } else {
      setActionTone('error');
      setActionMsg(res.error ?? 'Withdrawal failed or was rejected.');
    }
  };

  const handleFlipSwap = () => {
    setSwapDirection((prev) => (prev === 'SOL_TO_USDC' ? 'USDC_TO_SOL' : 'SOL_TO_USDC'));
    setQuotePreview(null);
    setSwapError(null);
    setSwapSuccessSig(null);
  };

  const handleSetSwapFraction = (fraction: number) => {
    setSwapError(null);
    setSwapSuccessSig(null);
    if (swapDirection === 'SOL_TO_USDC') {
      // Reserve at least 0.002 SOL so network gas remains covered
      const spendable =
        fraction >= 1
          ? Math.max(0, solBalance - MIN_SOL_FOR_GAS)
          : Math.min(solBalance * fraction, Math.max(0, solBalance - MIN_SOL_FOR_GAS));
      setSwapAmountStr(spendable > 0 ? spendable.toFixed(4) : '0');
    } else {
      const spendable = usdcBalance * fraction;
      setSwapAmountStr(spendable > 0 ? spendable.toFixed(2) : '0');
    }
  };

  const handleSwapSubmit = async () => {
    setSwapError(null);
    setSwapSuccessSig(null);
    if (!wallet.connected || !wallet.address) {
      setSwapError('Log in to swap SOL and USDC.');
      return;
    }
    if (parsedSwapAmount <= 0 || !quotePreview) {
      setSwapError('Enter an amount and wait for the Jupiter quote.');
      return;
    }
    if (solBalance < MIN_SOL_FOR_GAS) {
      setSwapError(
        `Insufficient SOL for gas fees (${solBalance.toFixed(4)} SOL). Deposit at least ${MIN_SOL_FOR_GAS} SOL on Solana.`
      );
      return;
    }
    if (swapDirection === 'SOL_TO_USDC' && parsedSwapAmount + MIN_SOL_FOR_GAS > solBalance) {
      setSwapError(
        `Insufficient SOL (${solBalance.toFixed(4)} SOL). Reserve at least ${MIN_SOL_FOR_GAS} SOL for gas fees.`
      );
      return;
    }
    if (swapDirection === 'USDC_TO_SOL' && parsedSwapAmount > usdcBalance) {
      setSwapError(`Insufficient USDC balance (${formatUsdt(usdcBalance)}).`);
      return;
    }

    setSwapping(true);
    const res = await onExecuteSwap({
      direction: swapDirection,
      inAmountUi: parsedSwapAmount,
      outAmountUi: quotePreview.outAmountUi,
      quoteResponse: quotePreview.quote,
    });
    setSwapping(false);

    if (res.ok && res.txSignature) {
      setSwapSuccessSig(res.txSignature);
      setSwapAmountStr('');
      setQuotePreview(null);
    } else {
      setSwapError(res.error || 'Swap failed. Please verify balances and try again.');
    }
  };

  return (
    <section className="w-full flex flex-col gap-4">
      {/* 1. Pump.fun-Style Dark Space/Empire Banner & Overlapping Circular Avatar Header */}
      <div className="rounded-3xl bg-[#07080b] border border-white/[0.08] overflow-hidden">
        <div
          className="relative h-28 w-full px-3.5 pt-3 flex items-start justify-end gap-1.5"
          style={{
            background:
              'radial-gradient(ellipse at 25% 15%, rgba(74,222,128,0.22), transparent 55%), radial-gradient(ellipse at 85% 20%, rgba(56,189,248,0.2), transparent 50%), linear-gradient(180deg, #0b1020 0%, #05060a 100%)',
          }}
        >
          <div className="pointer-events-none absolute inset-0 opacity-25 [background-image:radial-gradient(circle_at_15%_40%,#fff_1px,transparent_1px),radial-gradient(circle_at_45%_25%,#fff_0.8px,transparent_0.8px),radial-gradient(circle_at_75%_65%,#fff_1px,transparent_1px),radial-gradient(circle_at_60%_18%,#4ade80_1px,transparent_1px)] [background-size:90px_70px]" />
          <button
            type="button"
            onClick={handleRefreshLiveBalance}
            disabled={refreshingBal}
            title="Sync Solana Devnet Balance"
            aria-label="Sync Solana Devnet Balance"
            className="relative z-10 w-9 h-9 rounded-full bg-black/60 hover:bg-black/80 border border-white/[0.12] text-slate-200 flex items-center justify-center backdrop-blur-sm transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-[#4ade80] ${refreshingBal ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={() => {
              setRevealKey(false);
              setPanelMode((prev) => (prev === 'export' ? 'none' : 'export'));
            }}
            title="Export Private Key"
            aria-label="Export Private Key"
            className="relative z-10 w-9 h-9 rounded-full bg-black/60 hover:bg-black/80 border border-white/[0.12] text-[#facc15] flex items-center justify-center backdrop-blur-sm transition-colors"
          >
            <KeyRound className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onDisconnect}
            title="Log out"
            aria-label="Log out"
            className="relative z-10 w-9 h-9 rounded-full bg-black/60 hover:bg-[#f87171]/25 border border-white/[0.12] text-slate-200 hover:text-[#f87171] flex items-center justify-center backdrop-blur-sm transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="px-4 pb-4 flex flex-col gap-3">
          {/* Overlapping Circular Avatar + Callout stats Button */}
          <div className="flex items-end justify-between gap-3 -mt-9 relative z-10">
            <div className="rounded-full ring-4 ring-[#07080b] bg-[#07080b] shrink-0">
              <WarriorAvatar
                seed={wallet.address || wallet.email || wallet.displayName || 'territoryx-warrior'}
                size={72}
                shape="circle"
                interactive
                showShuffleHint
              />
            </div>

            <button
              type="button"
              onClick={() => setShowCalloutStats((prev) => !prev)}
              className="h-9 px-3.5 rounded-full bg-[#141720] hover:bg-[#1c202c] border border-white/[0.12] text-white font-display text-xs font-bold flex items-center gap-1.5 transition-colors shrink-0 mb-1"
            >
              <BarChart3 className="w-3.5 h-3.5 text-[#4ade80]" />
              <span>Callout stats</span>
            </button>
          </div>

          {/* Username + Copyable Address + Editable Bio */}
          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-2 min-w-0 flex-wrap">
              <span className="font-display text-xl font-black text-white tracking-tight truncate">
                {wallet.displayName || getWarriorGamerTag(wallet.address || 'warrior')}
              </span>
              {isExclusiveAdmin && (
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#facc15]/15 border border-[#facc15]/40 font-mono text-[10px] font-extrabold text-[#facc15] shrink-0">
                  <Crown className="w-3 h-3 fill-[#facc15]" />
                  <span>Admin</span>
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={handleCopyAddress}
              className="w-fit flex items-center gap-1.5 font-mono text-xs text-slate-400 hover:text-[#4ade80] transition-colors"
            >
              <span>{shortenAddress(wallet.address)}</span>
              {copiedAddr ? (
                <Check className="w-3.5 h-3.5 text-[#4ade80]" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
            </button>

            {editingBio ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleSaveBio();
                }}
                className="mt-1 flex items-center gap-2"
              >
                <input
                  type="text"
                  maxLength={120}
                  autoFocus
                  value={bioDraft}
                  onChange={(e) => setBioDraft(e.target.value)}
                  placeholder="Write your trader bio..."
                  className="flex-1 h-8 rounded-lg bg-[#111319] border border-[#4ade80]/50 px-2.5 text-xs text-white placeholder:text-slate-500 focus:outline-none"
                />
                <button
                  type="submit"
                  className="h-8 px-3 rounded-lg bg-[#4ade80] text-black font-display text-xs font-extrabold"
                >
                  Save
                </button>
              </form>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setBioDraft(bioText);
                  setEditingBio(true);
                }}
                className="mt-0.5 w-fit inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-slate-200 transition-colors text-left"
              >
                <span>{bioText || 'Add bio...'}</span>
                <Pencil className="w-3 h-3 opacity-60 shrink-0" />
              </button>
            )}
          </div>

          {/* Following | Trader followers | Wars Counters */}
          <div className="flex items-center gap-4 pt-1 font-mono text-xs">
            <div className="flex items-baseline gap-1">
              <strong className="text-white font-extrabold tabular-nums">{followingCount}</strong>
              <span className="text-slate-400">Following</span>
            </div>
            <div className="flex items-baseline gap-1">
              <strong className="text-white font-extrabold tabular-nums">{traderFollowersCount}</strong>
              <span className="text-slate-400">Trader followers</span>
            </div>
            <div className="flex items-baseline gap-1">
              <strong className="text-[#facc15] font-extrabold tabular-nums">{myWars.length}</strong>
              <span className="text-slate-400">Wars</span>
            </div>
          </div>

          {/* Expandable Callout Stats Sheet */}
          {showCalloutStats && (
            <div className="mt-1 rounded-2xl bg-[#0e1016] border border-white/[0.1] p-3.5 flex flex-col gap-2.5">
              <div className="flex items-center justify-between">
                <span className="font-display text-xs font-extrabold text-white flex items-center gap-1.5">
                  <BarChart3 className="w-3.5 h-3.5 text-[#4ade80]" />
                  <span>Callout &amp; Trading Stats</span>
                </span>
                <button
                  type="button"
                  onClick={() => setShowCalloutStats(false)}
                  aria-label="Close stats"
                  className="text-slate-400 hover:text-white"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-xs">
                <div className="rounded-xl bg-black border border-white/[0.06] p-2.5">
                  <div className="text-[10px] text-slate-500">Total Trades</div>
                  <div className="mt-0.5 text-sm font-black text-white tabular-nums">
                    {calloutStats.totalTrades}
                  </div>
                </div>
                <div className="rounded-xl bg-black border border-white/[0.06] p-2.5">
                  <div className="text-[10px] text-slate-500">Win Rate</div>
                  <div className="mt-0.5 text-sm font-black text-[#4ade80] tabular-nums">
                    {calloutStats.winRatePct.toFixed(1)}%
                  </div>
                </div>
                <div className="rounded-xl bg-black border border-white/[0.06] p-2.5">
                  <div className="text-[10px] text-slate-500">Volume</div>
                  <div className="mt-0.5 text-sm font-black text-white tabular-nums">
                    {formatCompactUsdt(calloutStats.totalVolumeUsdt)}
                  </div>
                </div>
                <div className="rounded-xl bg-black border border-white/[0.06] p-2.5">
                  <div className="text-[10px] text-slate-500">Wars Won</div>
                  <div className="mt-0.5 text-sm font-black text-[#facc15] tabular-nums">
                    {calloutStats.warsWon}/{calloutStats.totalWars}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* 2. Live Portfolio Value & Interactive PnL Line Chart with 1D | 1W | 1M | All */}
      <div className="rounded-3xl bg-[#090a0e] border border-white/[0.08] p-4 flex flex-col gap-2.5">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="font-display text-3xl sm:text-4xl font-black text-white tracking-tight tabular-nums">
              {formatUsdt(portfolioStats.totalEquity, 2)}
            </div>
            <div className="mt-0.5 flex items-center gap-2 font-mono text-xs tabular-nums flex-wrap">
              <span
                className={`font-extrabold ${
                  isPnlPositive ? 'text-[#4ade80]' : 'text-[#f87171]'
                }`}
              >
                {activePoint.pnl >= 0 ? '+' : ''}
                {formatUsdt(activePoint.pnl, 2)}
              </span>
              <span
                className={`px-1.5 py-0.5 rounded font-mono text-[10px] font-extrabold ${
                  portfolioStats.pnlPct >= 0
                    ? 'bg-[#4ade80]/15 text-[#4ade80]'
                    : 'bg-[#f87171]/15 text-[#f87171]'
                }`}
              >
                {portfolioStats.pnlPct >= 0 ? '+' : ''}
                {portfolioStats.pnlPct.toFixed(1)}%
              </span>
              <span className="text-slate-500 text-[11px]">{activePoint.label}</span>
            </div>
          </div>

          <div className="text-right font-mono text-[11px] text-slate-400 tabular-nums shrink-0">
            <div className="text-white font-bold">{solBalance.toFixed(4)} SOL</div>
            <div>{formatUsdt(portfolioStats.heldValue, 2)} Shares</div>
          </div>
        </div>

        {/* Interactive PnL Line Chart */}
        <svg
          ref={chartSvgRef}
          viewBox={`0 0 ${chartGeom.width} ${chartGeom.height}`}
          className="w-full h-28 touch-none select-none cursor-crosshair overflow-visible"
          onPointerDown={(e) => handleScrub(e.clientX)}
          onPointerMove={(e) => handleScrub(e.clientX)}
          onPointerLeave={() => setHoverIdx(null)}
        >
          <defs>
            <linearGradient id="wallet-pnl-grad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={strokeColor} stopOpacity="0.28" />
              <stop offset="100%" stopColor={strokeColor} stopOpacity="0" />
            </linearGradient>
          </defs>

          <line
            x1={chartGeom.padX}
            y1={chartGeom.zeroY}
            x2={chartGeom.width - chartGeom.padX}
            y2={chartGeom.zeroY}
            stroke="rgba(255,255,255,0.12)"
            strokeDasharray="2 4"
            strokeWidth="1"
          />

          <path d={chartGeom.areaPath} fill="url(#wallet-pnl-grad)" />
          <path
            d={chartGeom.linePath}
            fill="none"
            stroke={strokeColor}
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {activePoint && (
            <g>
              <line
                x1={activePoint.x}
                y1={6}
                x2={activePoint.x}
                y2={chartGeom.height - 4}
                stroke="rgba(255,255,255,0.22)"
                strokeDasharray="2 3"
                strokeWidth="1"
              />
              <circle
                cx={activePoint.x}
                cy={activePoint.y}
                r="4.5"
                fill={strokeColor}
                stroke="#000000"
                strokeWidth="2"
              />
            </g>
          )}
        </svg>

        {/* Timeframe Selector: 1D | 1W | 1M | All */}
        <div className="flex items-center justify-between gap-2 pt-1">
          <div className="flex items-center gap-1.5">
            {(['1D', '1W', '1M', 'All'] as const).map((tf) => {
              const active = timeframe === tf;
              return (
                <button
                  key={tf}
                  type="button"
                  onClick={() => {
                    setTimeframe(tf);
                    setHoverIdx(null);
                  }}
                  className={`px-3 py-1 rounded-lg font-mono text-[11px] font-bold transition-colors ${
                    active
                      ? 'bg-white/[0.12] text-white'
                      : 'text-slate-500 hover:text-slate-300'
                  }`}
                >
                  {tf}
                </button>
              );
            })}
          </div>
          <button
            type="button"
            onClick={() => setShowSwapCard((prev) => !prev)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#14161c] hover:bg-[#1d2029] border border-white/[0.08] font-mono text-[10px] font-bold text-[#4ade80] transition-colors"
          >
            <ArrowUpDown className="w-3 h-3" />
            <span>{showSwapCard ? 'Hide Swap' : 'Swap'}</span>
          </button>
        </div>
      </div>

      {/* Contextual Deposit / Receive / Withdraw / Export Key Drawer */}
      {panelMode === 'deposit' && (
        <div className="rounded-2xl bg-[#0d0e12] border border-[#4ade80]/35 p-4 flex flex-col gap-2.5 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-display font-bold text-sm text-[#4ade80]">
              Deposit Solana Devnet (Testing Mode) SOL or USDC
            </span>
            <button
              type="button"
              onClick={() => setPanelMode('withdraw')}
              className="font-mono text-[11px] text-sky-300 hover:underline flex items-center gap-1"
            >
              <Send className="w-3 h-3" />
              <span>Withdraw</span>
            </button>
          </div>
          <div className="rounded-xl bg-[#facc15]/10 border border-[#facc15]/40 px-3 py-2 flex items-start gap-2 text-[11px] font-mono text-[#facc15]">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span className="font-bold leading-snug">
              Send only Solana SPL-USDC or SOL. Do not send ERC20/BEP20
            </span>
          </div>
          <p className="text-[11px] text-slate-400 leading-relaxed">
            SPL-USDC Mint:{' '}
            <span className="font-mono text-slate-200">{shortenAddress(SOLANA_USDC_MINT)}</span>. Keep at least{' '}
            <strong className="text-white">{MIN_SOL_FOR_GAS} SOL</strong> in your wallet to cover Solana gas fees, then tap Check Balance.
          </p>
          <div className="flex items-center gap-2">
            <input
              type="text"
              readOnly
              value={wallet.address ?? ''}
              className="flex-1 h-10 rounded-xl bg-black border border-white/[0.1] px-3 font-mono text-[11px] text-slate-200 focus:outline-none"
            />
            <button
              type="button"
              onClick={handleCopyAddress}
              className="h-10 px-3.5 rounded-xl bg-white text-black font-bold shrink-0"
            >
              {copiedAddr ? 'Copied' : 'Copy'}
            </button>
          </div>
          <div className="flex items-center justify-between gap-2 pt-1">
            <a
              href={`https://solscan.io/account/${wallet.address}?cluster=devnet`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-mono text-[11px] text-sky-300 hover:underline"
            >
              <span>Solscan</span>
              <ExternalLink className="w-3 h-3" />
            </a>
            <button
              type="button"
              onClick={handleRefreshLiveBalance}
              disabled={refreshingBal}
              className="h-9 px-3.5 rounded-xl bg-[#4ade80] text-black font-extrabold text-[11px] flex items-center gap-1.5"
            >
              <RefreshCw className={`w-3 h-3 ${refreshingBal ? 'animate-spin' : ''}`} />
              <span>{refreshingBal ? 'Checking...' : 'Check Balance'}</span>
            </button>
          </div>
        </div>
      )}

      {panelMode === 'receive' && (
        <div className="rounded-2xl bg-[#0d0e12] border border-white/[0.12] p-4 flex flex-col gap-2.5 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-display font-bold text-sm text-white">
              Receive SOL &amp; USDC
            </span>
            <button
              type="button"
              onClick={() => setPanelMode('withdraw')}
              className="font-mono text-[11px] text-[#4ade80] hover:underline flex items-center gap-1"
            >
              <ArrowUpRight className="w-3 h-3" />
              <span>Send / Withdraw</span>
            </button>
          </div>
          <div className="rounded-xl bg-[#facc15]/10 border border-[#facc15]/40 px-3 py-2 flex items-start gap-2 text-[11px] font-mono text-[#facc15]">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span className="font-bold leading-snug">
              Send only Solana SPL-USDC or SOL. Do not send ERC20/BEP20
            </span>
          </div>
          <div className="rounded-xl bg-black border border-white/[0.08] p-3 font-mono text-xs text-slate-200 break-all">
            {wallet.address}
          </div>
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={handleCopyAddress}
              className="flex-1 h-10 rounded-xl bg-white text-black font-extrabold text-xs flex items-center justify-center gap-1.5"
            >
              {copiedAddr ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedAddr ? 'Address Copied' : 'Copy Address'}</span>
            </button>
            <a
              href={`https://solscan.io/account/${wallet.address}?cluster=devnet`}
              target="_blank"
              rel="noopener noreferrer"
              className="h-10 px-4 rounded-xl bg-[#16181f] border border-white/[0.1] text-slate-200 font-mono text-xs font-bold flex items-center gap-1.5"
            >
              <span>Solscan</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        </div>
      )}

      {panelMode === 'withdraw' && (
        <form
          onSubmit={(e) => void handleWithdrawSubmit(e)}
          className="rounded-2xl bg-[#0d0e12] border border-sky-400/35 p-4 flex flex-col gap-2.5 text-xs"
        >
          <div className="font-display font-bold text-sm text-sky-300">
            Withdraw SPL-USDC (Solana)
          </div>
          <input
            type="text"
            value={withdrawTo}
            onChange={(e) => setWithdrawTo(e.target.value)}
            placeholder="Destination Solana Wallet Address"
            className="h-10 rounded-xl bg-black border border-white/[0.1] px-3 font-mono text-xs text-white focus:border-[#4ade80] focus:outline-none"
          />
          <div className="flex gap-2">
            <input
              type="number"
              min="0.01"
              step="any"
              value={withdrawAmt}
              onChange={(e) => setWithdrawAmt(e.target.value)}
              placeholder="Amount USDC"
              className="flex-1 h-10 rounded-xl bg-black border border-white/[0.1] px-3 font-mono text-xs text-white focus:border-[#4ade80] focus:outline-none"
            />
            <button
              type="submit"
              disabled={withdrawing}
              className={`h-10 px-4 rounded-xl font-extrabold text-xs shrink-0 flex items-center gap-1.5 ${
                withdrawing
                  ? 'bg-[#4ade80]/60 text-black cursor-wait'
                  : 'bg-[#4ade80] text-black'
              }`}
            >
              {withdrawing ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Confirming...</span>
                </>
              ) : (
                <span>Send USDC</span>
              )}
            </button>
          </div>
        </form>
      )}

      {panelMode === 'export' && (
        <div className="rounded-2xl bg-[#facc15]/10 border border-[#facc15]/40 p-4 flex flex-col gap-2.5 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="font-bold text-[#facc15]">Export Private Key</span>
            {wallet.recoveryPhrase && (
              <div className="flex items-center gap-1 p-0.5 rounded-lg bg-black border border-white/[0.08]">
                <button
                  type="button"
                  onClick={() => setExportFormat('phrase')}
                  className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                    exportFormat === 'phrase'
                      ? 'bg-[#facc15] text-black'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  12-Word
                </button>
                <button
                  type="button"
                  onClick={() => setExportFormat('base58')}
                  className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                    exportFormat === 'base58'
                      ? 'bg-[#facc15] text-black'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Base58
                </button>
              </div>
            )}
          </div>
          {wallet.embeddedSecretKey ? (
            <>
              <div className="rounded-xl bg-black border border-white/[0.08] p-2.5 font-mono text-[11px] text-slate-200 break-all">
                {revealKey
                  ? exportFormat === 'phrase' && wallet.recoveryPhrase
                    ? wallet.recoveryPhrase
                    : wallet.embeddedSecretKey
                  : '••••••••••••••••••••••••••••••••••••••••••••••••••••••••••••••••'}
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setRevealKey((r) => !r)}
                  className="flex-1 min-h-[36px] rounded-lg bg-[#1c1e26] text-white font-semibold flex items-center justify-center gap-1.5"
                >
                  {revealKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  <span>{revealKey ? 'Hide' : 'Reveal'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleCopyKey}
                  className="min-h-[36px] px-3.5 rounded-lg bg-[#facc15] text-black font-extrabold flex items-center gap-1"
                >
                  {copiedKey ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedKey ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
            </>
          ) : (
            <p className="text-[11px] text-slate-300">
              Private key unavailable for this session. Sign out and log in again to generate a keypair.
            </p>
          )}
        </div>
      )}

      {actionMsg && (
        <div
          className={`px-3.5 py-2.5 rounded-2xl border text-xs font-medium flex items-center justify-between gap-2 ${
            actionTone === 'error'
              ? 'bg-[#f87171]/15 border-[#f87171]/40 text-rose-200'
              : 'bg-[#4ade80]/15 border-[#4ade80]/35 text-[#4ade80]'
          }`}
        >
          <span>{actionMsg}</span>
          {actionTxSig && actionTone === 'success' && (
            <a
              href={`https://solscan.io/tx/${actionTxSig}?cluster=devnet`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-mono font-bold text-white hover:underline shrink-0"
            >
              <span>Solscan</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          )}
        </div>
      )}

      {/* Built-in Pump.fun-Style SOL ⇄ USDC Swap Card (toggled from Swap pill) */}
      {showSwapCard && (
      <div className="rounded-3xl bg-[#090a0e] border border-white/[0.08] p-4 flex flex-col gap-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="font-display text-sm font-extrabold text-white">
              Swap {swapDirection === 'SOL_TO_USDC' ? 'SOL → USDC' : 'USDC → SOL'}
            </span>
            <span className="px-2 py-0.5 rounded-md bg-white/[0.06] font-mono text-[10px] font-bold text-[#4ade80]">
              Jupiter
            </span>
          </div>
          {spotRate && (
            <span className="font-mono text-[11px] text-slate-400 tabular-nums">
              1 SOL ≈ {formatUsdt(spotRate)} USDC
            </span>
          )}
        </div>

        {/* You Pay Box */}
        <div className="rounded-2xl bg-black border border-white/[0.08] p-3 flex flex-col gap-2">
          <div className="flex items-center justify-between font-mono text-[11px] text-slate-400">
            <span>You Pay</span>
            <span className="tabular-nums">
              Bal:{' '}
              <strong className="text-white">
                {swapDirection === 'SOL_TO_USDC'
                  ? `${solBalance.toFixed(4)} SOL`
                  : `${formatUsdt(usdcBalance)} USDC`}
              </strong>
            </span>
          </div>

          <div className="flex items-center justify-between gap-2.5">
            <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-xl bg-[#111319] border border-white/[0.1] shrink-0">
              {swapDirection === 'SOL_TO_USDC' ? (
                <>
                  <span className="w-5 h-5 rounded-full bg-gradient-to-br from-[#9945FF] to-[#14F195] text-black font-mono text-[9px] font-black flex items-center justify-center">
                    S
                  </span>
                  <span className="font-display text-xs font-extrabold text-white">SOL</span>
                </>
              ) : (
                <>
                  <span className="w-5 h-5 rounded-full bg-[#2775CA] text-white font-mono text-[9px] font-black flex items-center justify-center">
                    $
                  </span>
                  <span className="font-display text-xs font-extrabold text-white">USDC</span>
                </>
              )}
            </div>

            <input
              type="number"
              min="0"
              step="any"
              value={swapAmountStr}
              onChange={(e) => {
                setSwapAmountStr(e.target.value);
                setSwapSuccessSig(null);
              }}
              placeholder="0.00"
              aria-label="Swap input amount"
              className="w-full bg-transparent text-right font-mono text-xl font-black text-white focus:outline-none tabular-nums placeholder:text-slate-600"
            />
          </div>

          <div className="flex items-center justify-end gap-1.5">
            {[
              { label: '25%', f: 0.25 },
              { label: '50%', f: 0.5 },
              { label: 'MAX', f: 1 },
            ].map((chip) => (
              <button
                key={chip.label}
                type="button"
                onClick={() => handleSetSwapFraction(chip.f)}
                className="px-2 py-0.5 rounded-md bg-[#14161c] hover:bg-[#1d2029] border border-white/[0.08] font-mono text-[10px] font-bold text-slate-300 transition-colors"
              >
                {chip.label}
              </button>
            ))}
          </div>
        </div>

        {/* Center Flip Button */}
        <div className="flex justify-center -my-3.5 z-10">
          <button
            type="button"
            onClick={handleFlipSwap}
            aria-label="Flip swap direction between SOL and USDC"
            className="w-9 h-9 rounded-full bg-[#14161c] hover:bg-[#1e212b] border border-white/[0.16] text-[#4ade80] flex items-center justify-center shadow-lg transition-transform active:scale-90"
          >
            <ArrowUpDown className="w-4 h-4" />
          </button>
        </div>

        {/* You Receive Box */}
        <div className="rounded-2xl bg-black border border-white/[0.08] p-3 flex flex-col gap-1.5">
          <div className="flex items-center justify-between font-mono text-[11px] text-slate-400">
            <span>You Receive</span>
            <span className="tabular-nums">
              Bal:{' '}
              <strong className="text-slate-200">
                {swapDirection === 'SOL_TO_USDC'
                  ? `${formatUsdt(usdcBalance)} USDC`
                  : `${solBalance.toFixed(4)} SOL`}
              </strong>
            </span>
          </div>

          <div className="flex items-center justify-between gap-2.5">
            <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-xl bg-[#111319] border border-white/[0.1] shrink-0">
              {swapDirection === 'SOL_TO_USDC' ? (
                <>
                  <span className="w-5 h-5 rounded-full bg-[#2775CA] text-white font-mono text-[9px] font-black flex items-center justify-center">
                    $
                  </span>
                  <span className="font-display text-xs font-extrabold text-white">USDC</span>
                </>
              ) : (
                <>
                  <span className="w-5 h-5 rounded-full bg-gradient-to-br from-[#9945FF] to-[#14F195] text-black font-mono text-[9px] font-black flex items-center justify-center">
                    S
                  </span>
                  <span className="font-display text-xs font-extrabold text-white">SOL</span>
                </>
              )}
            </div>

            <div className="font-mono text-xl font-black text-[#4ade80] tabular-nums truncate">
              {quotingSwap
                ? '...'
                : quotePreview
                  ? swapDirection === 'SOL_TO_USDC'
                    ? quotePreview.outAmountUi.toFixed(2)
                    : quotePreview.outAmountUi.toFixed(5)
                  : '0.00'}
            </div>
          </div>

          {quotePreview && (
            <div className="flex items-center justify-between font-mono text-[10px] text-slate-500 pt-0.5">
              <span className="truncate">
                Route: {quotePreview.routeLabels.join(' · ') || 'Jupiter Best Route'}
              </span>
              <span className="shrink-0 tabular-nums">
                Slippage 0.5% · Impact {quotePreview.priceImpactPct.toFixed(2)}%
              </span>
            </div>
          )}
        </div>

        {swapError && (
          <div className="px-3 py-2 rounded-xl bg-[#f87171]/15 border border-[#f87171]/35 font-mono text-[11px] text-rose-200">
            {swapError}
          </div>
        )}

        {swapSuccessSig && (
          <div className="px-3 py-2 rounded-xl bg-[#4ade80]/15 border border-[#4ade80]/40 font-mono text-[11px] text-[#4ade80] flex items-center justify-between gap-2">
            <span>Swap confirmed on Solana Devnet!</span>
            <a
              href={`https://solscan.io/tx/${swapSuccessSig}?cluster=devnet`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-bold text-white hover:underline shrink-0"
            >
              <span>Solscan</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        )}

        <button
          type="button"
          onClick={handleSwapSubmit}
          disabled={
            swapping ||
            quotingSwap ||
            parsedSwapAmount <= 0 ||
            !quotePreview
          }
          className={`w-full h-12 rounded-2xl font-display font-extrabold text-sm flex items-center justify-center gap-2 transition-all ${
            swapping || quotingSwap || parsedSwapAmount <= 0 || !quotePreview
              ? 'bg-[#14161c] text-slate-500 border border-white/[0.08] cursor-not-allowed'
              : 'bg-[#4ade80] hover:brightness-110 text-black shadow-[0_0_24px_rgba(74,222,128,0.28)] active:scale-[0.98]'
          }`}
        >
          {swapping ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Signing &amp; Swapping...</span>
            </>
          ) : quotingSwap ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Fetching Jupiter Quote...</span>
            </>
          ) : (
            <span>
              {swapDirection === 'SOL_TO_USDC' ? 'Swap SOL → USDC' : 'Swap USDC → SOL'}
            </span>
          )}
        </button>
      </div>
      )}

      {/* 4. Open | Closed | Activity | Rewards Tabs */}
      <div className="flex items-center gap-5 border-b border-white/[0.08] overflow-x-auto no-scrollbar">
        {(
          [
            { id: 'open', label: `Open` },
            { id: 'closed', label: `Closed` },
            { id: 'activity', label: `Activity` },
            { id: 'rewards', label: 'Rewards' },
          ] as const
        ).map((tab) => {
          const active = activeSubTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveSubTab(tab.id)}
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

      {/* Tab Content: Open */}
      {activeSubTab === 'open' && (
        <div className="flex flex-col gap-2.5">
          {/* Balance $XXX.XX Summary Row */}
          <div className="rounded-2xl bg-[#090a0e] border border-white/[0.07] px-3.5 py-3 flex items-center justify-between gap-2">
            <div>
              <div className="font-mono text-[10px] uppercase tracking-wider text-slate-400">
                Balance
              </div>
              <div className="font-display text-lg font-black text-white tabular-nums">
                {formatUsdt(portfolioStats.cashUsdValue, 2)}
              </div>
            </div>
            <div className="text-right font-mono text-[11px] tabular-nums">
              <div className="font-bold text-[#4ade80]">{solBalance.toFixed(4)} SOL</div>
              <div className="text-slate-400">USDC {formatUsdt(usdcBalance, 2)}</div>
            </div>
          </div>

          {openPositions.length === 0 ? (
            <div className="rounded-2xl bg-[#090a0e] border border-white/[0.07] p-6 text-center text-xs font-mono text-slate-400">
              No open Empire positions yet. Deposit SOL and buy shares in the Arena.
            </div>
          ) : (
            openPositions.map(({ holding, plot }) => {
              const valUsdt = holding.shares * plot.currentPrice;
              const pnl = valUsdt - holding.totalInvestedUsdt;
              const pnlPct =
                holding.totalInvestedUsdt > 0
                  ? (pnl / holding.totalInvestedUsdt) * 100
                  : ((plot.currentPrice - BASE_FLOOR_PRICE_USDT) / BASE_FLOOR_PRICE_USDT) * 100;
              const isUp = pnlPct >= 0;

              return (
                <div
                  key={plot.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => onTradeEmpire(plot, 'buy')}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onTradeEmpire(plot, 'buy');
                    }
                  }}
                  className="min-h-[70px] px-3 py-2.5 rounded-2xl bg-[#090a0e] hover:bg-[#111319] border border-white/[0.06] flex items-center gap-3 cursor-pointer transition-colors"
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
                  <div className="flex-1 min-w-0">
                    <div className="font-display text-sm font-bold text-white truncate">
                      {plot.empireName}
                    </div>
                    <div className="font-mono text-[11px] text-slate-400 truncate tabular-nums">
                      {formatShares(holding.shares)} ${plot.ticker} · {formatSharePrice(plot.currentPrice)}
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <div className="font-display text-sm font-extrabold text-white tabular-nums">
                      {formatUsdt(valUsdt)}
                    </div>
                    <span
                      className={`inline-block mt-0.5 px-2 py-0.5 rounded-md font-mono text-[11px] font-extrabold tabular-nums ${
                        isUp
                          ? 'bg-[#4ade80]/15 text-[#4ade80]'
                          : 'bg-[#f87171]/15 text-[#f87171]'
                      }`}
                    >
                      {isUp ? '+' : ''}
                      {pnlPct.toFixed(1)}%
                    </span>
                  </div>
                </div>
              );
            })
          )}

          {/* Prominent Green Deposit & Dark Receive Buttons at Bottom of Open Tab */}
          <div className="grid grid-cols-2 gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => {
                setActionMsg(null);
                setPanelMode((prev) => (prev === 'deposit' ? 'none' : 'deposit'));
              }}
              className="h-12 rounded-2xl bg-[#4ade80] hover:brightness-110 text-black font-display font-extrabold text-sm flex items-center justify-center gap-2 transition-all active:scale-95"
            >
              <ArrowDownToLine className="w-4 h-4 stroke-[2.5]" />
              <span>Deposit</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setActionMsg(null);
                setPanelMode((prev) => (prev === 'receive' ? 'none' : 'receive'));
              }}
              className="h-12 rounded-2xl bg-[#14161c] hover:bg-[#1b1e26] border border-white/[0.12] text-white font-display font-extrabold text-sm flex items-center justify-center gap-2 transition-all active:scale-95"
            >
              <ArrowDownLeft className="w-4 h-4 stroke-[2.4]" />
              <span>Receive</span>
            </button>
          </div>
        </div>
      )}

      {/* Tab Content: Closed */}
      {activeSubTab === 'closed' && (
        <div className="flex flex-col gap-2">
          {closedPositions.length === 0 ? (
            <div className="rounded-2xl bg-[#090a0e] border border-white/[0.07] p-6 text-center text-xs font-mono text-slate-400">
              No closed positions yet. Exited trades appear here once you sell 100% of an Empire position.
            </div>
          ) : (
            closedPositions.map((item) => {
              const isUp = item.realizedPnl >= 0;
              return (
                <div
                  key={item.key}
                  onClick={() => item.plot && onTradeEmpire(item.plot, 'buy')}
                  className="px-3.5 py-3 rounded-2xl bg-[#090a0e] border border-white/[0.06] flex items-center justify-between gap-3 cursor-pointer hover:bg-[#111319]"
                >
                  <div className="min-w-0">
                    <div className="font-display text-sm font-bold text-white truncate">
                      {item.empireName} (${item.ticker})
                    </div>
                    <div className="font-mono text-[11px] text-slate-400 tabular-nums">
                      Bought {formatUsdt(item.boughtUsdt)} · Sold {formatUsdt(item.soldUsdt)}
                    </div>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-md font-mono text-xs font-extrabold tabular-nums shrink-0 ${
                      isUp
                        ? 'bg-[#4ade80]/15 text-[#4ade80]'
                        : 'bg-[#f87171]/15 text-[#f87171]'
                    }`}
                  >
                    {isUp ? '+' : ''}
                    {formatUsdt(item.realizedPnl)}
                  </span>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* Tab Content: Activity (Buy, Sell, Create, & 1v1 War History) */}
      {activeSubTab === 'activity' && (
        <div className="flex flex-col gap-2">
          {myActivities.length === 0 && myWars.length === 0 ? (
            <div className="rounded-2xl bg-[#090a0e] border border-white/[0.07] p-6 text-center text-xs font-mono text-slate-400">
              No wallet or 1v1 War activity recorded yet.
            </div>
          ) : (
            <>
              {myWars.slice(0, 15).map((war) => {
                const isWinner = Boolean(war.winnerId && myCreatedEmpireIds.has(war.winnerId));
                const winnerVol = getWinnerEmpireWarVolume(war);
                const winnerName =
                  war.winnerId === war.challengerId
                    ? war.challengerName
                    : war.winnerId === war.defenderId
                      ? war.defenderName
                      : 'Opponent';
                const isFinished = war.status === 'settled' || war.status === 'ended';
                return (
                  <div
                    key={`war-act-${war.id}`}
                    className="px-3.5 py-3 rounded-2xl bg-[#090a0e] border border-[#facc15]/20 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 font-mono text-xs">
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#facc15]/15 text-[#facc15] text-[10px] font-extrabold uppercase">
                          <Swords className="w-3 h-3" />
                          <span>{war.status}</span>
                        </span>
                        <span className="font-bold text-white truncate">
                          ${war.challengerTicker} vs ${war.defenderTicker}
                        </span>
                      </div>
                      <div className="mt-0.5 font-mono text-[11px] text-slate-400 truncate">
                        {isFinished
                          ? isWinner
                            ? `Won 1v1 War · 0.5% bonus ${formatUsdt(winnerVol * 0.005, 4)}`
                            : `War ${war.status} · Winner: ${winnerName}`
                          : `12H Market Cap Battle in progress`}
                      </div>
                    </div>
                  </div>
                );
              })}
              {myActivities.slice(0, 30).map((act) => {
              const isBuy = act.type === 'BUY';
              const isSell = act.type === 'SELL';
              return (
                <div
                  key={act.id}
                  className="px-3.5 py-3 rounded-2xl bg-[#090a0e] border border-white/[0.06] flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 font-mono text-xs">
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-extrabold ${
                          isBuy
                            ? 'bg-[#4ade80]/15 text-[#4ade80]'
                            : isSell
                              ? 'bg-[#f87171]/15 text-[#f87171]'
                              : 'bg-[#facc15]/15 text-[#facc15]'
                        }`}
                      >
                        {act.type}
                      </span>
                      <span className="font-bold text-white truncate">
                        {act.empireName} (${act.ticker})
                      </span>
                    </div>
                    <div className="mt-0.5 font-mono text-[11px] text-slate-400 truncate">
                      {act.summary}
                    </div>
                  </div>
                  {act.txSignature ? (
                    <a
                      href={`https://solscan.io/tx/${act.txSignature}?cluster=devnet`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#14161c] border border-white/[0.08] font-mono text-[10px] font-bold text-sky-300 shrink-0"
                    >
                      <span>Solscan</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  ) : null}
                </div>
              );
            })}
            </>
          )}
        </div>
      )}

      {/* Tab Content: Rewards */}
      {activeSubTab === 'rewards' && (
        <div className="flex flex-col gap-3">
          {(() => {
            const hasLiveSolPrice = Boolean(solUsdPrice && solUsdPrice > 0);
            const totalRewardsSol = hasLiveSolPrice
              ? totalCreatorRewardsEarned / (solUsdPrice as number)
              : 0;
            const maxWithdrawRewardSol = Math.max(0, (wallet.solBalance ?? 0) - MIN_SOL_FOR_GAS);
            return (
              <div className="rounded-2xl bg-[#0d0e12] border border-[#facc15]/35 p-4 flex flex-col gap-3">
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-[#facc15] font-bold">
                      <Coins className="w-3.5 h-3.5 shrink-0" />
                      <span>0.3% Creator Rewards Earned</span>
                    </div>
                    <div className="mt-1 font-display text-2xl font-black text-[#4ade80] tabular-nums">
                      {formatUsdt(totalCreatorRewardsEarned, 4)}{' '}
                      <span className="font-mono text-sm font-semibold text-slate-300">
                        ({totalRewardsSol.toFixed(4)} SOL)
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {onWithdrawSol && (
                      <button
                        type="button"
                        onClick={() => {
                          setShowClaimRewards((prev) => !prev);
                          if (!rewardAmtSol) {
                            const defaultAmt = Math.min(totalRewardsSol, maxWithdrawRewardSol);
                            if (defaultAmt > 0) setRewardAmtSol(defaultAmt.toFixed(4));
                          }
                        }}
                        className="min-h-[38px] px-3.5 rounded-full bg-[#facc15] hover:brightness-110 text-black font-display font-extrabold text-xs flex items-center gap-1"
                      >
                        {showClaimRewards ? 'Close' : 'Claim / Withdraw Rewards'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={onOpenMintModal}
                      className="min-h-[38px] px-3.5 rounded-full bg-[#4ade80] text-black font-display font-extrabold text-xs flex items-center gap-1"
                    >
                      <Plus className="w-3.5 h-3.5 stroke-[2.8]" />
                      <span>Create</span>
                    </button>
                  </div>
                </div>

                {showClaimRewards && onWithdrawSol && (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (claimingRewards) return;
                      setActionMsg(null);
                      setActionTxSig(null);
                      const to = rewardTo.trim();
                      const amt = parseFloat(rewardAmtSol);
                      if (to.length < 32) {
                        setActionTone('error');
                        setActionMsg('Enter a valid destination Solana wallet address.');
                        return;
                      }
                      if (!Number.isFinite(amt) || amt <= 0) {
                        setActionTone('error');
                        setActionMsg('Enter a valid SOL amount.');
                        return;
                      }
                      setClaimingRewards(true);
                      const res = await onWithdrawSol(to, amt);
                      setClaimingRewards(false);
                      if (!res.ok) {
                        setActionTone('error');
                        setActionMsg(res.error || 'Reward withdrawal failed.');
                        return;
                      }
                      setRewardAmtSol('');
                      setActionTone('success');
                      setActionTxSig(res.txSignature ?? null);
                      setActionMsg(`Sent ${amt.toFixed(4)} SOL rewards to ${shortenAddress(to)}.`);
                    }}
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
                      disabled={claimingRewards}
                      className="h-9 rounded-lg bg-[#4ade80] hover:brightness-110 text-black font-extrabold flex items-center justify-center gap-1.5"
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
                  </form>
                )}
              </div>
            );
          })()}

          {/* 0.5% 1v1 War Victory Rewards */}
          <div className="rounded-2xl bg-[#090a0e] border border-[#4ade80]/25 p-4 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-[#4ade80] font-bold">
                <Trophy className="w-3.5 h-3.5 shrink-0" />
                <span>0.5% 1v1 War Victory Rewards</span>
              </div>
              <div className="mt-1 font-display text-xl font-black text-white tabular-nums">
                {formatUsdt(totalWarVictoryRewardsUsdt, 4)}
              </div>
              <div className="mt-0.5 font-mono text-[10px] text-slate-400">
                {myWonWars.length} battle{myWonWars.length === 1 ? '' : 's'} won · 0.5% of winning Empire&apos;s 12H volume
              </div>
            </div>
          </div>

          {/* Exclusive Admin 0.7% Platform Fees Card (strictly for OFFICIAL_ADMIN_WALLET) */}
          {isExclusiveAdmin && (
            <div className="rounded-2xl bg-[#0d0e12] border border-[#facc15]/40 p-4 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-[#facc15] font-bold">
                  <Crown className="w-3.5 h-3.5 fill-[#facc15] shrink-0" />
                  <span>Admin 0.7% Platform Fees</span>
                </div>
                <div className="mt-1 font-display text-xl font-black text-[#facc15] tabular-nums">
                  {formatUsdt(totalAdminFeesUsdt, 4)}
                  {solUsdPrice && solUsdPrice > 0 && (
                    <span className="ml-2 font-mono text-xs font-semibold text-slate-300">
                      ({(totalAdminFeesUsdt / solUsdPrice).toFixed(4)} SOL)
                    </span>
                  )}
                </div>
                <div className="mt-0.5 font-mono text-[10px] text-slate-400">
                  Routed live on-chain to {shortenAddress(OFFICIAL_ADMIN_WALLET)}
                </div>
              </div>
            </div>
          )}

          {createdEmpires.map((plot) => (
            <div
              key={plot.id}
              onClick={() => onTradeEmpire(plot, 'buy')}
              className="px-3 py-2.5 rounded-2xl bg-[#090a0e] hover:bg-[#111319] border border-white/[0.06] flex items-center justify-between gap-3 cursor-pointer"
            >
              <div className="flex items-center gap-3 min-w-0">
                <EmpireAvatar
                  name={plot.empireName}
                  ticker={plot.ticker}
                  color={plot.color}
                  logoUrl={plot.logoUrl}
                  iconId={plot.iconId}
                  size="row54"
                  shape="square"
                />
                <div className="min-w-0">
                  <div className="font-display text-sm font-bold text-white truncate">
                    {plot.empireName}
                  </div>
                  <div className="font-mono text-[11px] text-slate-400">
                    ${plot.ticker} · {formatShares(plot.totalSupply || TOTAL_PLOT_SUPPLY)} Supply
                  </div>
                </div>
              </div>
              <div className="text-right shrink-0">
                <div className="font-mono text-xs font-extrabold text-[#4ade80] tabular-nums">
                  +{formatUsdt(plot.creatorRewardsEarned ?? 0, 4)}
                </div>
                <div className="font-mono text-[10px] text-slate-500">
                  MC {formatCompactUsdt(plot.currentPrice * (plot.totalSupply || TOTAL_PLOT_SUPPLY))}
                </div>
              </div>
            </div>
          ))}

          {myCreatorRewards.slice(0, 15).map((entry) => (
            <div
              key={entry.id}
              className="px-3.5 py-2.5 rounded-2xl bg-[#090a0e] border border-white/[0.06] flex items-center justify-between gap-2 text-xs"
            >
              <div className="min-w-0">
                <div className="font-mono font-bold text-white truncate">
                  {entry.tradeType} ${entry.ticker} · {formatUsdt(entry.tradeUsdtAmount)}
                </div>
                <div className="font-mono text-[10px] text-slate-500">
                  Trader {shortenAddress(entry.traderWallet)}
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="font-mono font-extrabold text-[#4ade80] tabular-nums">
                  +{formatUsdt(entry.rewardUsdt, 4)}
                </span>
                <a
                  href={`https://solscan.io/tx/${entry.txSignature}?cluster=devnet`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#14161c] border border-white/[0.08] font-mono text-[10px] text-sky-300"
                >
                  <span>Solscan</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            </div>
          ))}
          {/* Prominent Green Deposit & Dark Receive Buttons at Bottom of Rewards Tab */}
          <div className="grid grid-cols-2 gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => {
                setActionMsg(null);
                setPanelMode((prev) => (prev === 'deposit' ? 'none' : 'deposit'));
              }}
              className="h-12 rounded-2xl bg-[#4ade80] hover:brightness-110 text-black font-display font-extrabold text-sm flex items-center justify-center gap-2 transition-all active:scale-95"
            >
              <ArrowDownToLine className="w-4 h-4 stroke-[2.5]" />
              <span>Deposit</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setActionMsg(null);
                setPanelMode((prev) => (prev === 'receive' ? 'none' : 'receive'));
              }}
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
