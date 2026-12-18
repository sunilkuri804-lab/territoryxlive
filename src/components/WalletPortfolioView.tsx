import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowDownToLine,
  ArrowUpRight,
  Check,
  Coins,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  LogOut,
  Plus,
  RefreshCw,
  Send,
} from 'lucide-react';
import {
  ADMIN_PHANTOM_WALLET,
  BASE_FLOOR_PRICE_USDT,
  SOLANA_USDT_MINT,
  TOTAL_PLOT_SUPPLY,
} from '../config/constants';
import {
  ActivityEvent,
  CreatorRewardEntry,
  Plot,
  UserHolding,
  WalletState,
} from '../types/territory';
import {
  formatSharePrice,
  formatShares,
  formatUsdt,
  shortenAddress,
} from '../utils/bondingCurve';
import { exportWalletCredentials } from '../utils/embeddedWallet';
import { EmpireAvatar } from './EmpireAvatar';

type PortfolioTab = 'open' | 'closed' | 'activity' | 'rewards';

interface WalletPortfolioViewProps {
  isAdmin: boolean;
  initialAction?: 'none' | 'deposit' | 'receive';
  wallet: WalletState;
  plots: Plot[];
  holdings: Record<string, UserHolding>;
  activities: ActivityEvent[];
  creatorRewardLedger: CreatorRewardEntry[];
  onDisconnect: () => void;
  onRefreshBalance: () => Promise<{ balance: number; syncedFromRpc: boolean }>;
  onWithdrawUsdt: (toAddress: string, amount: number) => { ok: boolean; error?: string };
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
  plots,
  holdings,
  activities,
  creatorRewardLedger,
  onDisconnect,
  onRefreshBalance,
  onWithdrawUsdt,
  onTradeEmpire,
  onOpenMintModal,
}) => {
  const [activeSubTab, setActiveSubTab] = useState<PortfolioTab>('open');
  const [panelMode, setPanelMode] = useState<'none' | 'deposit' | 'receive' | 'withdraw' | 'export'>(
    initialAction === 'deposit' ? 'deposit' : initialAction === 'receive' ? 'receive' : 'none'
  );
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [copiedAddr, setCopiedAddr] = useState(false);
  const [copiedKey, setCopiedKey] = useState(false);
  const [revealKey, setRevealKey] = useState(false);
  const [exportFormat, setExportFormat] = useState<'phrase' | 'base58'>('phrase');
  const [refreshingBal, setRefreshingBal] = useState(false);
  const [withdrawTo, setWithdrawTo] = useState('');
  const [withdrawAmt, setWithdrawAmt] = useState('');
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const chartSvgRef = useRef<SVGSVGElement | null>(null);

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
    return plots.filter((p) => {
      if (!p.claimed || !wallet.address) return false;
      const creatorAddr = p.creatorWallet || p.ownerWallet;
      return (
        creatorAddr === wallet.address ||
        (isAdmin && creatorAddr === ADMIN_PHANTOM_WALLET)
      );
    });
  }, [plots, wallet.address, isAdmin]);

  const myCreatorRewards = useMemo(() => {
    return creatorRewardLedger.filter(
      (entry) =>
        (wallet.address && entry.creatorWallet === wallet.address) ||
        (isAdmin && entry.creatorWallet === ADMIN_PHANTOM_WALLET)
    );
  }, [creatorRewardLedger, wallet.address, isAdmin]);

  const totalCreatorRewardsEarned = useMemo(
    () => createdEmpires.reduce((sum, emp) => sum + (emp.creatorRewardsEarned ?? 0), 0),
    [createdEmpires]
  );

  const portfolioStats = useMemo(() => {
    let heldValue = 0;
    let totalInvested = 0;
    for (const { holding, plot } of openPositions) {
      heldValue += holding.shares * plot.currentPrice;
      totalInvested += holding.totalInvestedUsdt || 0;
    }
    const unrealizedPnl = heldValue - totalInvested;
    const totalEquity = wallet.usdtBalance + heldValue;
    const pnlPct = totalInvested > 0 ? (unrealizedPnl / totalInvested) * 100 : 0;
    return {
      heldValue,
      totalInvested,
      unrealizedPnl,
      totalEquity,
      pnlPct,
    };
  }, [openPositions, wallet.usdtBalance]);

  // Interactive PnL Line Chart series built strictly from real wallet trades + current holding valuation
  const pnlSeries: PnlPoint[] = useMemo(() => {
    const chrono = [...myActivities]
      .filter((a) => a.type === 'BUY' || a.type === 'SELL')
      .sort((a, b) => a.timestamp - b.timestamp);

    if (chrono.length === 0) {
      const now = Date.now();
      return [
        { timestamp: now - 3_600_000 * 6, label: '6h', pnl: 0 },
        { timestamp: now - 3_600_000 * 4, label: '4h', pnl: 0 },
        { timestamp: now - 3_600_000 * 2, label: '2h', pnl: 0 },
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
        label: dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        pnl: Number((runningCashflow + portfolioStats.heldValue).toFixed(4)),
      });
    }

    return pts;
  }, [myActivities, portfolioStats.heldValue, portfolioStats.unrealizedPnl]);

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
    const { balance, syncedFromRpc } = await onRefreshBalance();
    setRefreshingBal(false);
    setActionMsg(
      syncedFromRpc
        ? `Solana Mainnet SPL-USDT synced: ${formatUsdt(balance)} USDT.`
        : `Solana RPC temporarily unreachable. Current balance: ${formatUsdt(balance)} USDT.`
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

  const handleWithdrawSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setActionMsg(null);
    const amt = parseFloat(withdrawAmt) || 0;
    const res = onWithdrawUsdt(withdrawTo.trim(), amt);
    if (res.ok) {
      setActionMsg(`Sent ${formatUsdt(amt)} USDT to ${shortenAddress(withdrawTo.trim())}.`);
      setWithdrawTo('');
      setWithdrawAmt('');
    } else {
      setActionMsg(res.error ?? 'Withdrawal failed.');
    }
  };

  return (
    <section className="w-full flex flex-col gap-4">
      {/* 1. User Warrior Cartoon Avatar + Address Header */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <EmpireAvatar
            name={wallet.displayName || 'Trader'}
            ticker={wallet.address?.slice(0, 4) || 'SOL'}
            color="#4ade80"
            size="row54"
            shape="square"
          />
          <div className="min-w-0">
            <div className="font-display text-base font-extrabold text-white truncate">
              {wallet.displayName || 'Solana Warrior'}
            </div>
            <button
              type="button"
              onClick={handleCopyAddress}
              className="mt-0.5 flex items-center gap-1.5 font-mono text-xs text-slate-400 hover:text-[#4ade80] transition-colors"
            >
              <span>{shortenAddress(wallet.address)}</span>
              {copiedAddr ? (
                <Check className="w-3.5 h-3.5 text-[#4ade80]" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
            </button>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={handleRefreshLiveBalance}
            disabled={refreshingBal}
            title="Sync Solana SPL-USDT"
            aria-label="Sync Solana SPL-USDT"
            className="w-10 h-10 rounded-full bg-[#111216] hover:bg-[#191b22] border border-white/[0.1] text-slate-300 flex items-center justify-center transition-colors"
          >
            <RefreshCw className={`w-4 h-4 text-[#4ade80] ${refreshingBal ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={() => {
              setRevealKey(false);
              setPanelMode((prev) => (prev === 'export' ? 'none' : 'export'));
            }}
            title="Export Private Key"
            aria-label="Export Private Key"
            className="w-10 h-10 rounded-full bg-[#111216] hover:bg-[#191b22] border border-white/[0.1] text-[#facc15] flex items-center justify-center transition-colors"
          >
            <KeyRound className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onDisconnect}
            title="Log out"
            aria-label="Log out"
            className="w-10 h-10 rounded-full bg-[#111216] hover:bg-[#f87171]/20 border border-white/[0.1] text-slate-300 hover:text-[#f87171] flex items-center justify-center transition-colors"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* 2. Big $0.00 Balance + Interactive PnL Line Chart */}
      <div className="rounded-3xl bg-[#090a0e] border border-white/[0.08] p-4 flex flex-col gap-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="font-mono text-[11px] text-slate-400">
              SPL-USDT Cash + Holdings
            </div>
            <div className="mt-0.5 font-display text-4xl font-black text-white tracking-tight tabular-nums">
              {formatUsdt(wallet.usdtBalance)}
            </div>
            <div className="mt-1 flex items-center gap-2 font-mono text-xs tabular-nums">
              <span className="text-slate-400">
                Shares {formatUsdt(portfolioStats.heldValue)}
              </span>
              <span aria-hidden="true" className="text-slate-600">
                ·
              </span>
              <span
                className={`font-bold ${
                  isPnlPositive ? 'text-[#4ade80]' : 'text-[#f87171]'
                }`}
              >
                {activePoint.pnl >= 0 ? '+' : ''}
                {formatUsdt(activePoint.pnl)} PnL ({activePoint.label})
              </span>
            </div>
          </div>

          <span
            className={`px-2 py-0.5 rounded-md font-mono text-xs font-extrabold tabular-nums ${
              portfolioStats.pnlPct >= 0
                ? 'bg-[#4ade80]/15 text-[#4ade80]'
                : 'bg-[#f87171]/15 text-[#f87171]'
            }`}
          >
            {portfolioStats.pnlPct >= 0 ? '+' : ''}
            {portfolioStats.pnlPct.toFixed(1)}%
          </span>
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
              <stop offset="0%" stopColor={strokeColor} stopOpacity="0.3" />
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

        {/* 3. Side-by-Side Green Deposit & Dark Receive Buttons */}
        <div className="grid grid-cols-2 gap-2.5">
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

      {/* Contextual Deposit / Receive / Withdraw / Export Key Drawer */}
      {panelMode === 'deposit' && (
        <div className="rounded-2xl bg-[#0d0e12] border border-[#4ade80]/35 p-4 flex flex-col gap-2.5 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-display font-bold text-sm text-[#4ade80]">
              Deposit Solana Mainnet SPL-USDT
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
          <p className="text-[11px] text-slate-400 leading-relaxed">
            Send SPL-USDT (Mint:{' '}
            <span className="font-mono text-slate-200">{shortenAddress(SOLANA_USDT_MINT)}</span>)
            to your embedded Solana address below, then tap Check Balance.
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
              href={`https://solscan.io/account/${wallet.address}`}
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
              Receive SOL &amp; SPL-USDT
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
              href={`https://solscan.io/account/${wallet.address}`}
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
          onSubmit={handleWithdrawSubmit}
          className="rounded-2xl bg-[#0d0e12] border border-sky-400/35 p-4 flex flex-col gap-2.5 text-xs"
        >
          <div className="font-display font-bold text-sm text-sky-300">
            Withdraw SPL-USDT (Solana)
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
              placeholder="Amount USDT"
              className="flex-1 h-10 rounded-xl bg-black border border-white/[0.1] px-3 font-mono text-xs text-white focus:border-[#4ade80] focus:outline-none"
            />
            <button
              type="submit"
              className="h-10 px-4 rounded-xl bg-[#4ade80] text-black font-extrabold text-xs shrink-0"
            >
              Send USDT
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
        <div className="px-3.5 py-2.5 rounded-2xl bg-[#4ade80]/15 border border-[#4ade80]/35 text-xs text-[#4ade80] font-medium">
          {actionMsg}
        </div>
      )}

      {/* 4. Open | Closed | Activity | Rewards Tabs */}
      <div className="flex items-center gap-5 border-b border-white/[0.08] overflow-x-auto no-scrollbar">
        {(
          [
            { id: 'open', label: `Open (${openPositions.length})` },
            { id: 'closed', label: `Closed (${closedPositions.length})` },
            { id: 'activity', label: `Activity (${myActivities.length})` },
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
        <div className="flex flex-col gap-2">
          {openPositions.length === 0 ? (
            <div className="rounded-2xl bg-[#090a0e] border border-white/[0.07] p-6 text-center text-xs font-mono text-slate-400">
              No open Empire positions yet. Deposit SPL-USDT and buy shares in the Arena.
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

      {/* Tab Content: Activity */}
      {activeSubTab === 'activity' && (
        <div className="flex flex-col gap-2">
          {myActivities.length === 0 ? (
            <div className="rounded-2xl bg-[#090a0e] border border-white/[0.07] p-6 text-center text-xs font-mono text-slate-400">
              No wallet activity recorded yet.
            </div>
          ) : (
            myActivities.slice(0, 30).map((act) => {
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
                      href={`https://solscan.io/tx/${act.txSignature}`}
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
            })
          )}
        </div>
      )}

      {/* Tab Content: Rewards */}
      {activeSubTab === 'rewards' && (
        <div className="flex flex-col gap-3">
          <div className="rounded-2xl bg-[#0d0e12] border border-[#facc15]/35 p-4 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-[#facc15] font-bold">
                <Coins className="w-3.5 h-3.5 shrink-0" />
                <span>0.3% Creator Rewards Earned</span>
              </div>
              <div className="mt-1 font-display text-2xl font-black text-[#4ade80] tabular-nums">
                {formatUsdt(totalCreatorRewardsEarned, 4)} USDT
              </div>
            </div>
            <button
              type="button"
              onClick={onOpenMintModal}
              className="min-h-[38px] px-3.5 rounded-full bg-[#4ade80] text-black font-display font-extrabold text-xs flex items-center gap-1 shrink-0"
            >
              <Plus className="w-3.5 h-3.5 stroke-[2.8]" />
              <span>Create</span>
            </button>
          </div>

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
                  +{formatUsdt(plot.creatorRewardsEarned ?? 0, 4)} USDT
                </div>
                <div className="font-mono text-[10px] text-slate-500">
                  Pool {formatUsdt(plot.liquidityPoolUsdt)}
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
                  href={`https://solscan.io/tx/${entry.txSignature}`}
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
        </div>
      )}
    </section>
  );
};
