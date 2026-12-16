import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Check,
  Coins,
  Copy,
  Droplets,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  LogOut,
  X,
} from 'lucide-react';
import {
  ADMIN_INITIAL_SHARE_PCT,
  ADMIN_PHANTOM_WALLET,
  BASE_FLOOR_PRICE_USDT,
  TOTAL_PLOT_SUPPLY,
} from '../config/constants';
import { CreatorRewardEntry, Plot, UserHolding, WalletState } from '../types/territory';
import {
  formatSharePrice,
  formatShares,
  formatUsdt,
  shortenAddress,
} from '../utils/bondingCurve';
import { exportWalletCredentials } from '../utils/embeddedWallet';
import { EmpireAvatar } from './EmpireAvatar';

interface ProfileWalletDrawerProps {
  isOpen: boolean;
  isAdmin: boolean;
  initialTab?: 'held' | 'created';
  onClose: () => void;
  wallet: WalletState;
  plots: Plot[];
  holdings: Record<string, UserHolding>;
  creatorRewardLedger: CreatorRewardEntry[];
  onDisconnect: () => void;
  onDepositUsdt: (amount: number) => void;
  onWithdrawUsdt: (toAddress: string, amount: number) => { ok: boolean; error?: string };
  onTradeEmpire: (plot: Plot, tab: 'buy' | 'sell') => void;
  onOpenCreatePool: (plotId: string) => void;
  onOpenMintModal: () => void;
}

export const ProfileWalletDrawer: React.FC<ProfileWalletDrawerProps> = ({
  isOpen,
  isAdmin,
  initialTab = 'held',
  onClose,
  wallet,
  plots,
  holdings,
  creatorRewardLedger,
  onDisconnect,
  onDepositUsdt,
  onWithdrawUsdt,
  onTradeEmpire,
  onOpenCreatePool,
  onOpenMintModal,
}) => {
  const [activeAction, setActiveAction] = useState<'none' | 'deposit' | 'withdraw' | 'export'>('none');
  const [walletTab, setWalletTab] = useState<'held' | 'created'>(initialTab);
  const [copiedAddr, setCopiedAddr] = useState(false);
  const [copiedKey, setCopiedKey] = useState(false);
  const [revealKey, setRevealKey] = useState(false);
  const [exportFormat, setExportFormat] = useState<'phrase' | 'base58'>('phrase');

  // Withdraw state
  const [withdrawTo, setWithdrawTo] = useState('');
  const [withdrawAmt, setWithdrawAmt] = useState('100');
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setWalletTab(initialTab);
    }
  }, [isOpen, initialTab]);

  if (!isOpen || !wallet.connected) return null;

  const plotByEmpire = new Map<string, Plot>();
  for (const p of plots) {
    if (p.claimed) plotByEmpire.set(p.empireId || p.id, p);
  }

  const heldEmpires = Object.entries(holdings)
    .filter(([, h]) => h.shares > 0.001)
    .map(([key, h]) => {
      const plot = plotByEmpire.get(key) || plots.find((p) => p.id === h.plotId);
      return plot ? { holding: h, plot } : null;
    })
    .filter((x): x is { holding: UserHolding; plot: Plot } => x !== null);

  const createdEmpires = plots.filter((p) => {
    if (!p.claimed || !wallet.address) return false;
    const creatorAddr = p.isGenesis ? ADMIN_PHANTOM_WALLET : p.creatorWallet || p.ownerWallet;
    return (
      creatorAddr === wallet.address ||
      (isAdmin && creatorAddr === ADMIN_PHANTOM_WALLET)
    );
  });

  const myCreatorRewards = creatorRewardLedger.filter(
    (entry) =>
      (wallet.address && entry.creatorWallet === wallet.address) ||
      (isAdmin && entry.creatorWallet === ADMIN_PHANTOM_WALLET)
  );

  const totalCreatorRewardsEarned = createdEmpires.reduce(
    (sum, emp) => sum + (emp.creatorRewardsEarned ?? 0),
    0
  );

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
    } else {
      setActionMsg(res.error ?? 'Withdrawal failed.');
    }
  };

  const avatarInitials = (wallet.displayName || wallet.address || 'TX')
    .slice(0, 2)
    .toUpperCase();

  return (
    <AnimatePresence>
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Wallet Pop-Up Modal"
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={onClose}
            className="absolute inset-0 bg-black/80 backdrop-blur-md"
          />

          <motion.div
            initial={{ opacity: 0, scale: 0.92, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.94, y: 8 }}
            transition={{ type: 'spring', damping: 28, stiffness: 360 }}
            className="relative w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl bg-[#1a1b22] border border-[#2f3241] shadow-[0_24px_80px_rgba(0,0,0,0.85)] p-5 flex flex-col gap-4"
          >
            {/* Top Bar: Avatar, Address + Copy, Live USDT Balance */}
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-12 h-12 rounded-xl bg-[#4ade80] p-[2px] shrink-0">
                  <div className="w-full h-full rounded-[10px] bg-[#15161b] flex items-center justify-center font-display font-extrabold text-sm text-[#4ade80]">
                    {avatarInitials}
                  </div>
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-display font-bold text-sm text-white truncate">
                      {wallet.displayName || 'TerritoryX Trader'}
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-[#4ade80]/15 border border-[#4ade80]/40 font-mono text-[10px] font-bold text-[#4ade80] shrink-0">
                      Privy
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={handleCopyAddress}
                    className="mt-1 flex items-center gap-1.5 font-mono text-xs text-slate-300 hover:text-[#4ade80] transition-colors"
                  >
                    <span>{shortenAddress(wallet.address)}</span>
                    {copiedAddr ? (
                      <Check className="w-3.5 h-3.5 text-[#4ade80]" />
                    ) : (
                      <Copy className="w-3.5 h-3.5 text-slate-400" />
                    )}
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    onDisconnect();
                    onClose();
                  }}
                  title="Log out"
                  aria-label="Log out"
                  className="min-h-[38px] min-w-[38px] rounded-xl bg-[#252732] hover:bg-[#f87171]/20 border border-[#323646] text-slate-300 hover:text-[#f87171] flex items-center justify-center transition-colors"
                >
                  <LogOut className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close wallet modal"
                  className="min-h-[38px] min-w-[38px] rounded-xl bg-[#252732] hover:bg-[#2f3241] border border-[#323646] text-slate-300 flex items-center justify-center transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Live USDT Balance Card + 3 Action Pills */}
            <div className="rounded-xl bg-[#15161b] border border-[#2a2c38] p-4 flex flex-col gap-3.5">
              <div>
                <div className="text-[11px] font-mono uppercase tracking-wider text-slate-400">
                  Available USDT Balance
                </div>
                <div className="mt-1 font-mono text-2xl sm:text-3xl font-extrabold text-white tabular-nums">
                  {formatUsdt(wallet.usdtBalance)}{' '}
                  <span className="text-sm font-bold text-[#4ade80]">USDT</span>
                </div>
              </div>

              {/* Three Crisp Action Pills: Deposit, Withdraw, Export Private Key */}
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setActionMsg(null);
                    setActiveAction((prev) => (prev === 'deposit' ? 'none' : 'deposit'));
                  }}
                  className={`min-h-[40px] px-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 border transition-all active:scale-95 ${
                    activeAction === 'deposit'
                      ? 'bg-[#4ade80]/20 border-[#4ade80] text-[#4ade80]'
                      : 'bg-[#1c1e26] hover:bg-[#252834] border-[#2a2c38] text-slate-200'
                  }`}
                >
                  <ArrowDownToLine className="w-3.5 h-3.5 shrink-0" />
                  <span>Deposit</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setActionMsg(null);
                    setActiveAction((prev) => (prev === 'withdraw' ? 'none' : 'withdraw'));
                  }}
                  className={`min-h-[40px] px-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 border transition-all active:scale-95 ${
                    activeAction === 'withdraw'
                      ? 'bg-sky-400/20 border-sky-400 text-sky-300'
                      : 'bg-[#1c1e26] hover:bg-[#252834] border-[#2a2c38] text-slate-200'
                  }`}
                >
                  <ArrowUpFromLine className="w-3.5 h-3.5 shrink-0" />
                  <span>Withdraw</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setActionMsg(null);
                    setRevealKey(false);
                    setActiveAction((prev) => (prev === 'export' ? 'none' : 'export'));
                  }}
                  className={`min-h-[40px] px-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1 border transition-all active:scale-95 ${
                    activeAction === 'export'
                      ? 'bg-[#facc15]/20 border-[#facc15] text-[#facc15]'
                      : 'bg-[#1c1e26] hover:bg-[#252834] border-[#2a2c38] text-slate-200'
                  }`}
                >
                  <KeyRound className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">Export Key</span>
                </button>
              </div>
            </div>

            {/* Expandable Action Panels */}
            {activeAction === 'deposit' && (
              <div className="rounded-xl bg-[#15161b] border border-[#4ade80]/35 p-3.5 flex flex-col gap-2.5 text-xs">
                <div className="font-bold text-[#4ade80]">
                  Deposit Solana USDT to Your Address
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={wallet.address ?? ''}
                    className="flex-1 h-9 rounded-lg bg-[#1c1e26] border border-[#2a2c38] px-2.5 font-mono text-[11px] text-slate-200 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleCopyAddress}
                    className="h-9 px-3 rounded-lg bg-[#252732] hover:bg-[#2f3241] text-white font-semibold"
                  >
                    {copiedAddr ? 'Copied' : 'Copy'}
                  </button>
                </div>
                <div className="pt-1 flex items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-400">Instant Demo USDT Top-up:</span>
                  <div className="flex gap-1.5">
                    {[500, 1000].map((amt) => (
                      <button
                        key={amt}
                        type="button"
                        onClick={() => {
                          onDepositUsdt(amt);
                          setActionMsg(`Deposited +$${amt} USDT.`);
                        }}
                        className="px-2.5 py-1 rounded-lg bg-[#4ade80]/20 hover:bg-[#4ade80]/30 border border-[#4ade80]/40 font-mono text-[11px] font-bold text-[#4ade80]"
                      >
                        +${amt}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {activeAction === 'withdraw' && (
              <form
                onSubmit={handleWithdrawSubmit}
                className="rounded-xl bg-[#15161b] border border-sky-400/35 p-3.5 flex flex-col gap-2.5 text-xs"
              >
                <div className="font-bold text-sky-300">Withdraw USDT (Solana)</div>
                <input
                  type="text"
                  value={withdrawTo}
                  onChange={(e) => setWithdrawTo(e.target.value)}
                  placeholder="Destination Solana Wallet Address"
                  className="h-10 rounded-xl bg-[#1c1e26] border border-[#2a2c38] px-3 font-mono text-xs text-white focus:border-[#4ade80] focus:outline-none"
                />
                <div className="flex gap-2">
                  <input
                    type="number"
                    min="1"
                    step="any"
                    value={withdrawAmt}
                    onChange={(e) => setWithdrawAmt(e.target.value)}
                    placeholder="Amount USDT"
                    className="flex-1 h-10 rounded-xl bg-[#1c1e26] border border-[#2a2c38] px-3 font-mono text-xs text-white focus:border-[#4ade80] focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="h-10 px-4 rounded-xl bg-[#4ade80] text-[#15161b] font-extrabold text-xs shrink-0"
                  >
                    Send USDT
                  </button>
                </div>
              </form>
            )}

            {activeAction === 'export' && (
              <div className="rounded-xl bg-[#facc15]/10 border border-[#facc15]/40 p-3.5 flex flex-col gap-2.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-[#facc15]">
                    Export Private Key (Self-Custody)
                  </span>
                  {wallet.recoveryPhrase && (
                    <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[#15161b] border border-[#2a2c38]">
                      <button
                        type="button"
                        onClick={() => setExportFormat('phrase')}
                        className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                          exportFormat === 'phrase'
                            ? 'bg-[#facc15] text-[#15161b]'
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
                            ? 'bg-[#facc15] text-[#15161b]'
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
                    <p className="text-[11px] text-amber-100/80">
                      Save this key safely. Nobody—not even TerritoryX—can recover your funds if lost.
                    </p>
                    <div className="rounded-xl bg-[#15161b] border border-[#2a2c38] p-2.5 font-mono text-[11px] text-slate-200 break-all">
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
                        className="flex-1 min-h-[36px] rounded-lg bg-[#252732] hover:bg-[#2f3241] text-white font-semibold flex items-center justify-center gap-1.5"
                      >
                        {revealKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        <span>{revealKey ? 'Hide Key' : 'Reveal Key'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleCopyKey}
                        className="min-h-[36px] px-3.5 rounded-lg bg-[#facc15] text-[#15161b] font-extrabold flex items-center gap-1"
                      >
                        {copiedKey ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                        <span>{copiedKey ? 'Copied' : 'Copy Key'}</span>
                      </button>
                    </div>
                  </>
                ) : (
                  <p className="text-[11px] text-slate-300">
                    Private key is unavailable for this session. Log out and sign in again to generate a fresh keypair.
                  </p>
                )}
              </div>
            )}

            {actionMsg && (
              <div className="px-3 py-2 rounded-xl bg-[#4ade80]/15 border border-[#4ade80]/35 text-xs text-[#4ade80] font-medium">
                {actionMsg}
              </div>
            )}

            {/* Two Clean Tabs inside Wallet: Empires Held | Created Empires */}
            <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#15161b] border border-[#2a2c38]">
              <button
                type="button"
                onClick={() => setWalletTab('held')}
                className={`min-h-[40px] rounded-lg text-xs font-extrabold transition-all ${
                  walletTab === 'held'
                    ? 'bg-[#4ade80] text-[#15161b] shadow'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                Empires Held ({heldEmpires.length})
              </button>
              <button
                type="button"
                onClick={() => setWalletTab('created')}
                className={`min-h-[40px] rounded-lg text-xs font-extrabold transition-all ${
                  walletTab === 'created'
                    ? 'bg-[#4ade80] text-[#15161b] shadow'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                Created Empires ({createdEmpires.length})
              </button>
            </div>

            {/* Tab 1: Empires Held */}
            {walletTab === 'held' && (
              <div className="flex flex-col gap-2.5 pb-1">
                {heldEmpires.length === 0 ? (
                  <div className="rounded-xl bg-[#15161b] border border-[#2a2c38] p-5 text-center text-xs text-slate-400">
                    No shares held yet. Tap <strong className="text-[#4ade80]">BUY</strong> on any Empire chart card to build your portfolio.
                  </div>
                ) : (
                  heldEmpires.map(({ holding, plot }) => {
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
                        className="rounded-xl bg-[#15161b] border border-[#2a2c38] p-3 flex flex-col gap-2.5"
                      >
                        <div className="flex items-center justify-between gap-2">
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
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span className="font-display font-bold text-xs sm:text-sm text-white truncate">
                                  {plot.empireName}
                                </span>
                                {isAdmin && (holding.adminShares ?? 0) > 0 && (
                                  <span className="px-1.5 py-0.5 rounded bg-[#facc15]/20 border border-[#facc15]/40 font-mono text-[9px] font-extrabold text-[#facc15] shrink-0">
                                    2% ADMIN
                                  </span>
                                )}
                              </div>
                              <div className="font-mono text-[11px] text-slate-400">
                                {formatShares(holding.shares)} ${plot.ticker} · {formatSharePrice(plot.currentPrice)}
                              </div>
                            </div>
                          </div>

                          <div className="text-right font-mono tabular-nums shrink-0">
                            <div className="text-xs sm:text-sm font-bold text-white">
                              {formatUsdt(valUsdt)}
                            </div>
                            <div
                              className={`text-[11px] font-bold ${
                                isUp ? 'text-[#4ade80]' : 'text-[#f87171]'
                              }`}
                            >
                              {isUp ? '+' : ''}
                              {pnlPct.toFixed(1)}%
                            </div>
                          </div>
                        </div>

                        {plot.poolConfigured === false ? (
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              onOpenCreatePool(plot.id);
                            }}
                            className="w-full min-h-[36px] rounded-lg bg-[#facc15]/20 hover:bg-[#facc15]/30 border border-[#facc15]/40 text-[#facc15] font-extrabold text-xs flex items-center justify-center gap-1.5 transition-colors"
                          >
                            <Droplets className="w-3.5 h-3.5" />
                            <span>UNLISTED — Create Liquidity Pool</span>
                          </button>
                        ) : (
                          <div className="grid grid-cols-2 gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                onClose();
                                onTradeEmpire(plot, 'buy');
                              }}
                              className="min-h-[34px] rounded-lg bg-[#4ade80]/20 hover:bg-[#4ade80]/30 border border-[#4ade80]/40 text-[#4ade80] font-extrabold text-xs transition-colors"
                            >
                              Buy
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                onClose();
                                onTradeEmpire(plot, 'sell');
                              }}
                              className="min-h-[34px] rounded-lg bg-[#f87171]/20 hover:bg-[#f87171]/30 border border-[#f87171]/40 text-[#f87171] font-extrabold text-xs transition-colors"
                            >
                              Sell
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            )}

            {/* Tab 2: Created Empires + Creator Rewards + Create Liquidity Pool */}
            {walletTab === 'created' && (
              <div className="flex flex-col gap-3 pb-1">
                {/* Total Creator Rewards Summary Banner */}
                <div className="rounded-xl bg-[#15161b] border border-[#facc15]/35 p-3.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-[#facc15] font-bold">
                      <Coins className="w-3.5 h-3.5 shrink-0" />
                      <span>Creator Rewards Earned (0.5% / Trade)</span>
                    </div>
                    <div className="mt-1 font-mono text-lg font-extrabold text-[#4ade80] tabular-nums">
                      {formatUsdt(totalCreatorRewardsEarned, 4)} USDT
                    </div>
                  </div>
                  <span className="px-2.5 py-1 rounded-lg bg-[#4ade80]/15 border border-[#4ade80]/35 font-mono text-[10px] font-bold text-[#4ade80] shrink-0">
                    {myCreatorRewards.length} payout{myCreatorRewards.length === 1 ? '' : 's'}
                  </span>
                </div>

                {createdEmpires.length === 0 ? (
                  <div className="rounded-xl bg-[#15161b] border border-[#2a2c38] p-5 text-center flex flex-col items-center gap-3">
                    <p className="text-xs text-slate-400">
                      You haven&apos;t minted any Empires yet. Mint an Empire for 5 USDT to receive 98% of its shares in your wallet and earn 0.5% USDT on every trade!
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenMintModal();
                      }}
                      className="px-4 py-2 rounded-xl bg-[#4ade80] text-[#15161b] font-extrabold text-xs"
                    >
                      + Mint Empire (5 USDT)
                    </button>
                  </div>
                ) : (
                  createdEmpires.map((plot) => {
                    const key = plot.empireId || plot.id;
                    const plotSupply = plot.totalSupply || TOTAL_PLOT_SUPPLY;
                    const isPoolLive = plot.poolConfigured !== false;
                    const heldShares =
                      holdings[key]?.shares ??
                      Math.round((1 - ADMIN_INITIAL_SHARE_PCT) * plotSupply);

                    return (
                      <div
                        key={plot.id}
                        className="rounded-xl bg-[#15161b] border border-[#2a2c38] p-3.5 flex flex-col gap-3"
                      >
                        <div className="flex items-center justify-between gap-2">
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
                              <div className="font-display font-bold text-sm text-white truncate">
                                {plot.empireName}
                              </div>
                              <div className="font-mono text-[11px] text-slate-400">
                                ${plot.ticker} · Tile {plot.coord} · {formatShares(plotSupply)} Supply
                              </div>
                            </div>
                          </div>

                          <span
                            className={`px-2 py-0.5 rounded font-mono text-[10px] font-bold shrink-0 ${
                              isPoolLive
                                ? 'bg-[#4ade80]/20 border border-[#4ade80]/40 text-[#4ade80]'
                                : 'bg-[#facc15]/20 border border-[#facc15]/40 text-[#facc15]'
                            }`}
                          >
                            {isPoolLive ? 'LIVE' : 'UNLISTED — Needs Pool'}
                          </span>
                        </div>

                        <div className="rounded-lg bg-[#1c1e26] border border-[#2a2c38] px-3 py-2 flex items-center justify-between text-[11px] font-mono">
                          <span className="text-slate-400">Creator Rewards Earned</span>
                          <span className="font-extrabold text-[#4ade80] tabular-nums">
                            +{formatUsdt(plot.creatorRewardsEarned ?? 0, 4)} USDT
                          </span>
                        </div>

                        {!isPoolLive ? (
                          <div className="rounded-xl bg-[#1c1e26] border border-[#facc15]/30 p-3 flex flex-col gap-2.5">
                            <div className="flex items-center justify-between text-xs font-mono">
                              <span className="text-slate-400">Your Wallet Shares (98%)</span>
                              <span className="font-bold text-[#4ade80] tabular-nums">
                                {formatShares(heldShares)} ${plot.ticker}
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-400">
                              Set your Pool Shares % vs Creator Kept % and deposit initial USDT liquidity to list on the live Arena feed.
                            </p>
                            <button
                              type="button"
                              onClick={() => {
                                onClose();
                                onOpenCreatePool(plot.id);
                              }}
                              className="w-full min-h-[42px] rounded-xl bg-[#4ade80] hover:brightness-110 text-[#15161b] font-extrabold text-xs flex items-center justify-center gap-1.5 shadow-[0_0_18px_rgba(74,222,128,0.28)] transition-all active:scale-95"
                            >
                              <Droplets className="w-4 h-4" />
                              <span>Create Liquidity Pool</span>
                            </button>
                          </div>
                        ) : (
                          <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] text-slate-300 px-1">
                            <span>
                              Pool: {plot.poolSharePct ?? 98}% ({formatUsdt(plot.liquidityPoolUsdt)}) · Kept: {plot.creatorKeptPct ?? 0}%
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                onClose();
                                onTradeEmpire(plot, 'buy');
                              }}
                              className="text-[#4ade80] font-bold hover:underline"
                            >
                              Open Chart →
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}

                {/* Solscan-Verified 0.5% Creator Reward Payout History */}
                {myCreatorRewards.length > 0 && (
                  <div className="rounded-xl bg-[#15161b] border border-[#2a2c38] overflow-hidden mt-1">
                    <div className="px-3.5 py-2.5 border-b border-[#2a2c38] flex items-center justify-between">
                      <span className="text-xs font-bold text-white">
                        Recent 0.5% Creator Reward Payouts
                      </span>
                      <span className="font-mono text-[10px] text-slate-400">
                        SPL-USDT · Solscan
                      </span>
                    </div>
                    <div className="divide-y divide-[#2a2c38] max-h-48 overflow-y-auto">
                      {myCreatorRewards.slice(0, 20).map((entry) => (
                        <div
                          key={entry.id}
                          className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 font-mono">
                              <span
                                className={`px-1.5 py-0.5 rounded text-[10px] font-extrabold ${
                                  entry.tradeType === 'BUY'
                                    ? 'bg-[#4ade80]/15 text-[#4ade80]'
                                    : 'bg-[#f87171]/15 text-[#f87171]'
                                }`}
                              >
                                {entry.tradeType}
                              </span>
                              <span className="font-bold text-white truncate">
                                ${entry.ticker}
                              </span>
                              <span className="text-[10px] text-slate-400">
                                on {formatUsdt(entry.tradeUsdtAmount)}
                              </span>
                            </div>
                            <div className="mt-0.5 font-mono text-[10px] text-slate-500">
                              Trader {shortenAddress(entry.traderWallet)} ·{' '}
                              {new Date(entry.timestamp).toLocaleTimeString([], {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </div>
                          </div>

                          <div className="flex items-center gap-2.5 shrink-0">
                            <span className="font-mono font-extrabold text-[#4ade80] tabular-nums">
                              +{formatUsdt(entry.rewardUsdt, 4)}
                            </span>
                            <a
                              href={`https://solscan.io/tx/${entry.txSignature}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#1c1e26] hover:bg-[#252834] border border-[#2a2c38] font-mono text-[10px] font-bold text-sky-300"
                            >
                              <span>Solscan</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </motion.div>
        </div>
      </AnimatePresence>
    );
  };
