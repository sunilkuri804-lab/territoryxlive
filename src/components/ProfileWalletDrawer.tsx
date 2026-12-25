import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowUpFromLine,
  Check,
  Coins,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  LogOut,
  RefreshCw,
  X,
} from 'lucide-react';
import {
  BASE_FLOOR_PRICE_USDT,
  getAdminWallet,
  MIN_SOL_FOR_GAS,
  SOLANA_USDC_MINT,
  TOTAL_PLOT_SUPPLY,
} from '../config/constants';
import { CreatorRewardEntry, Plot, UserHolding, WalletState } from '../types/territory';
import {
  formatCompactUsdt,
  formatSharePrice,
  formatShares,
  formatUsdt,
  shortenAddress,
} from '../utils/bondingCurve';
import { exportWalletCredentials } from '../utils/embeddedWallet';
import { getWarriorGamerTag } from '../utils/warriorIdentity';
import { EmpireAvatar } from './EmpireAvatar';
import { WarriorAvatar } from './WarriorAvatar';

interface ProfileWalletDrawerProps {
  isOpen: boolean;
  isAdmin: boolean;
  initialTab?: 'held' | 'created';
  initialAction?: 'none' | 'deposit' | 'withdraw' | 'export';
  onClose: () => void;
  wallet: WalletState;
  solUsdPrice?: number | null;
  plots: Plot[];
  holdings: Record<string, UserHolding>;
  creatorRewardLedger: CreatorRewardEntry[];
  onDisconnect: () => void;
  onRefreshBalance: () => Promise<{ balance: number; usdcBalance?: number; solBalance?: number; syncedFromRpc: boolean }>;
  onWithdrawUsdt: (
    toAddress: string,
    amount: number
  ) => Promise<{ ok: boolean; txSignature?: string; error?: string }>;
  onWithdrawSol?: (
    toAddress: string,
    amountSol: number
  ) => Promise<{ ok: boolean; txSignature?: string; error?: string }>;
  onTradeEmpire: (plot: Plot, tab: 'buy' | 'sell') => void;
  onOpenMintModal: () => void;
}

export const ProfileWalletDrawer: React.FC<ProfileWalletDrawerProps> = ({
  isOpen,
  isAdmin,
  initialTab = 'held',
  initialAction = 'none',
  onClose,
  wallet,
  solUsdPrice = null,
  plots,
  holdings,
  creatorRewardLedger,
  onDisconnect,
  onRefreshBalance,
  onWithdrawUsdt,
  onWithdrawSol,
  onTradeEmpire,
  onOpenMintModal,
}) => {
  const [activeAction, setActiveAction] = useState<'none' | 'deposit' | 'withdraw' | 'export'>(
    initialAction
  );
  const [walletTab, setWalletTab] = useState<'held' | 'created'>(initialTab);
  const [copiedAddr, setCopiedAddr] = useState(false);
  const [copiedKey, setCopiedKey] = useState(false);
  const [revealKey, setRevealKey] = useState(false);
  const [exportFormat, setExportFormat] = useState<'phrase' | 'base58'>('phrase');
  const [refreshingBal, setRefreshingBal] = useState(false);

  // Withdraw state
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

  useEffect(() => {
    if (isOpen) {
      setWalletTab(initialTab);
      setActiveAction(initialAction);
      setActionMsg(null);
    }
  }, [isOpen, initialTab, initialAction]);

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

  const activeAdmin = getAdminWallet();
  const createdEmpires = plots.filter((p) => {
    if (!p.claimed || !wallet.address) return false;
    const creatorAddr = p.creatorWallet || p.ownerWallet;
    return (
      creatorAddr === wallet.address ||
      (isAdmin && Boolean(activeAdmin) && creatorAddr === activeAdmin)
    );
  });

  const myCreatorRewards = creatorRewardLedger.filter(
    (entry) =>
      (wallet.address && entry.creatorWallet === wallet.address) ||
      (isAdmin && Boolean(activeAdmin) && entry.creatorWallet === activeAdmin)
  );

  const totalCreatorRewardsEarned = createdEmpires.reduce(
    (sum, emp) => sum + (emp.creatorRewardsEarned ?? 0),
    0
  );
  const hasLiveSolPrice = Boolean(solUsdPrice && solUsdPrice > 0);
  const totalCreatorRewardsSol = hasLiveSolPrice
    ? totalCreatorRewardsEarned / (solUsdPrice as number)
    : 0;
  const maxWithdrawRewardSol = Math.max(0, (wallet.solBalance ?? 0) - MIN_SOL_FOR_GAS);

  const handleClaimRewardsSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onWithdrawSol || claimingRewards) return;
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
    const { balance, solBalance, syncedFromRpc } = await onRefreshBalance();
    setRefreshingBal(false);
    setActionTone(syncedFromRpc ? 'success' : 'error');
    setActionMsg(
      syncedFromRpc
        ? `Solana Devnet synced: ${(solBalance ?? 0).toFixed(4)} SOL · ${formatUsdt(balance)} USDC.`
        : `Solana Devnet RPC temporarily unreachable. Current balance: ${(solBalance ?? 0).toFixed(4)} SOL.`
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
    const currentSol = wallet.solBalance ?? 0;
    if (currentSol < MIN_SOL_FOR_GAS) {
      setActionTone('error');
      setActionMsg(
        `Insufficient SOL for gas fees (${currentSol.toFixed(4)} SOL). Deposit at least ${MIN_SOL_FOR_GAS} SOL on Solana.`
      );
      return;
    }
    if (amt <= 0 || amt > wallet.usdtBalance) {
      setActionTone('error');
      setActionMsg(`Insufficient SPL-USDC balance (${formatUsdt(wallet.usdtBalance)} USDC).`);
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

  const warriorSeed = wallet.address || wallet.email || wallet.displayName || 'territoryx-warrior';

  return (
    <AnimatePresence>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Solana Wallet"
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
          className="relative w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-3xl bg-[#0a0b0e] border border-white/[0.12] shadow-[0_24px_80px_rgba(0,0,0,0.92)] p-5 flex flex-col gap-4"
        >
          {/* Top Bar */}
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <WarriorAvatar
                seed={warriorSeed}
                size={48}
                shape="square"
                interactive
                showShuffleHint
              />
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="font-display font-bold text-sm text-white truncate">
                    {getWarriorGamerTag(warriorSeed)}
                  </span>
                  <span className="px-2 py-0.5 rounded-md bg-[#4ade80]/15 border border-[#4ade80]/40 font-mono text-[10px] font-bold text-[#4ade80] shrink-0">
                    Devnet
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

          {/* Live USDC & SOL Balance Card */}
          <div className="rounded-xl bg-[#000000] border border-white/[0.08] p-4 flex flex-col gap-3.5">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-[11px] font-mono uppercase tracking-wider text-slate-400">
                  Solana Devnet (Testing Mode) · Balance (SOL &amp; USDC)
                </div>
                <div className="mt-1 font-mono text-2xl sm:text-3xl font-extrabold text-white tabular-nums">
                  {(wallet.solBalance ?? 0).toFixed(4)}{' '}
                  <span className="text-sm font-bold text-[#4ade80]">SOL</span>
                </div>
                <div className="mt-1 font-mono text-xs text-slate-300 tabular-nums">
                  USDC Balance:{' '}
                  <span className="font-bold text-white">
                    {formatUsdt(wallet.usdtBalance)} USDC
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={handleRefreshLiveBalance}
                disabled={refreshingBal}
                title="Sync live Solana Devnet SOL & USDC balances"
                className="min-h-[34px] px-2.5 rounded-lg bg-[#1c1e26] hover:bg-[#252834] border border-[#2a2c38] text-[11px] font-mono font-bold text-slate-200 flex items-center gap-1.5"
              >
                <RefreshCw className={`w-3.5 h-3.5 text-[#4ade80] ${refreshingBal ? 'animate-spin' : ''}`} />
                <span>Sync</span>
              </button>
            </div>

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

          {/* Deposit SOL or USDC (Solana Devnet Testing Mode) */}
          {activeAction === 'deposit' && (
            <div className="rounded-xl bg-[#15161b] border border-[#4ade80]/35 p-3.5 flex flex-col gap-2.5 text-xs">
              <div className="font-bold text-[#4ade80]">
                Deposit Solana Devnet (Testing Mode) SOL or USDC
              </div>
              <div className="rounded-xl bg-[#facc15]/10 border border-[#facc15]/40 px-3 py-2 flex items-start gap-2 text-[11px] font-mono text-[#facc15]">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span className="font-bold leading-snug">
                  Send only Solana SPL-USDC or SOL. Do not send ERC20/BEP20
                </span>
              </div>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                SPL-USDC Mint: <span className="font-mono text-slate-200">{shortenAddress(SOLANA_USDC_MINT)}</span>. Keep at least <strong className="text-white">{MIN_SOL_FOR_GAS} SOL</strong> for gas fees, then tap <strong className="text-white">Check Balance</strong>.
              </p>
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
                  className="h-9 px-3 rounded-lg bg-[#252732] hover:bg-[#2f3241] text-white font-semibold shrink-0"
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
                  <span>View on Solscan</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
                <button
                  type="button"
                  onClick={handleRefreshLiveBalance}
                  disabled={refreshingBal}
                  className="h-8 px-3 rounded-lg bg-[#4ade80] text-[#15161b] font-extrabold text-[11px] flex items-center gap-1.5"
                >
                  <RefreshCw className={`w-3 h-3 ${refreshingBal ? 'animate-spin' : ''}`} />
                  <span>{refreshingBal ? 'Checking RPC...' : 'Check Balance'}</span>
                </button>
              </div>
            </div>
          )}

          {activeAction === 'withdraw' && (
            <form
              onSubmit={(e) => void handleWithdrawSubmit(e)}
              className="rounded-xl bg-[#15161b] border border-sky-400/35 p-3.5 flex flex-col gap-2.5 text-xs"
            >
              <div className="font-bold text-sky-300">Withdraw SPL-USDC (Solana)</div>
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
                  min="0.01"
                  step="any"
                  value={withdrawAmt}
                  onChange={(e) => setWithdrawAmt(e.target.value)}
                  placeholder="Amount USDC"
                  className="flex-1 h-10 rounded-xl bg-[#1c1e26] border border-[#2a2c38] px-3 font-mono text-xs text-white focus:border-[#4ade80] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={withdrawing}
                  className={`h-10 px-4 rounded-xl font-extrabold text-xs shrink-0 flex items-center gap-1.5 ${
                    withdrawing
                      ? 'bg-[#4ade80]/60 text-[#15161b] cursor-wait'
                      : 'bg-[#4ade80] text-[#15161b]'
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

          {activeAction === 'export' && (
            <div className="rounded-xl bg-[#facc15]/10 border border-[#facc15]/40 p-3.5 flex flex-col gap-2.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-[#facc15]">
                  Export Private Key (Self-Custody)
                </span>
                {wallet.recoveryPhrase && (
                  <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[#000000] border border-white/[0.08]">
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
                  <div className="rounded-xl bg-[#000000] border border-white/[0.08] p-2.5 font-mono text-[11px] text-slate-200 break-all">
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
                  Private key is unavailable for this session. Log out and sign in again to generate a keypair.
                </p>
              )}
            </div>
          )}

          {actionMsg && (
            <div
              className={`px-3 py-2 rounded-xl border text-xs font-medium flex items-center justify-between gap-2 ${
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

          {/* Two Clean Tabs: Coins Held | Created Coins */}
          <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#000000] border border-white/[0.08]">
            <button
              type="button"
              onClick={() => setWalletTab('held')}
              className={`min-h-[40px] rounded-lg text-xs font-extrabold transition-all ${
                walletTab === 'held'
                  ? 'bg-[#4ade80] text-[#15161b] shadow'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Coins Held ({heldEmpires.length})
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
              Created Coins ({createdEmpires.length})
            </button>
          </div>

          {walletTab === 'held' && (
            <div className="flex flex-col gap-2.5 pb-1">
              {heldEmpires.length === 0 ? (
                <div className="rounded-xl bg-[#000000] border border-white/[0.08] p-5 text-center text-xs text-slate-400">
                  No tokens held yet. Deposit USDC (or SOL &amp; swap) and buy any coin on the live bonding curve.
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
                      className="rounded-xl bg-[#000000] border border-white/[0.08] p-3 flex flex-col gap-2.5"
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
                            <span className="font-display font-bold text-xs sm:text-sm text-white truncate block">
                              {plot.empireName}
                            </span>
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
                    </div>
                  );
                })
              )}
            </div>
          )}

          {walletTab === 'created' && (
            <div className="flex flex-col gap-3 pb-1">
              <div className="rounded-xl bg-[#15161b] border border-[#facc15]/35 p-3.5 flex flex-col gap-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-[#facc15] font-bold">
                      <Coins className="w-3.5 h-3.5 shrink-0" />
                      <span>Creator Rewards (0.3% / Trade)</span>
                    </div>
                    <div className="mt-1 font-mono text-lg font-extrabold text-[#4ade80] tabular-nums">
                      {formatUsdt(totalCreatorRewardsEarned, 4)}{' '}
                      <span className="text-xs font-semibold text-slate-300">
                        ({totalCreatorRewardsSol.toFixed(4)} SOL)
                      </span>
                    </div>
                  </div>
                  <div className="flex flex-col items-end gap-1.5 shrink-0">
                    <span className="px-2 py-0.5 rounded-lg bg-[#4ade80]/15 border border-[#4ade80]/35 font-mono text-[10px] font-bold text-[#4ade80]">
                      {myCreatorRewards.length} payout{myCreatorRewards.length === 1 ? '' : 's'}
                    </span>
                    {onWithdrawSol && (
                      <button
                        type="button"
                        onClick={() => {
                          setShowClaimRewards((prev) => !prev);
                          if (!rewardAmtSol) {
                            const defaultAmt = Math.min(totalCreatorRewardsSol, maxWithdrawRewardSol);
                            if (defaultAmt > 0) setRewardAmtSol(defaultAmt.toFixed(4));
                          }
                        }}
                        className="min-h-[30px] px-2.5 rounded-lg bg-[#facc15] hover:brightness-110 text-black font-mono text-[10px] font-extrabold transition-all active:scale-95"
                      >
                        {showClaimRewards ? 'Close' : 'Claim / Withdraw Rewards'}
                      </button>
                    )}
                  </div>
                </div>

                {showClaimRewards && onWithdrawSol && (
                  <form
                    onSubmit={(e) => void handleClaimRewardsSubmit(e)}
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

              {createdEmpires.length === 0 ? (
                <div className="rounded-xl bg-[#000000] border border-white/[0.08] p-5 text-center flex flex-col items-center gap-3">
                  <p className="text-xs text-slate-400">
                    Launch any Empire with 1 Billion supply for $0 and earn 0.3% Creator Reward in SOL / USD on every Buy &amp; Sell.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenMintModal();
                    }}
                    className="px-4 py-2 rounded-xl bg-[#4ade80] text-[#15161b] font-extrabold text-xs"
                  >
                    + Create Coin ($0)
                  </button>
                </div>
              ) : (
                createdEmpires.map((plot) => (
                  <div
                    key={plot.id}
                    className="rounded-xl bg-[#000000] border border-white/[0.08] p-3.5 flex flex-col gap-2.5"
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
                            ${plot.ticker} · {formatShares(plot.totalSupply || TOTAL_PLOT_SUPPLY)} Supply
                          </div>
                        </div>
                      </div>
                      <span className="px-2 py-0.5 rounded font-mono text-[10px] font-bold bg-[#4ade80]/20 border border-[#4ade80]/40 text-[#4ade80] shrink-0">
                        LIVE CURVE
                      </span>
                    </div>

                    <div className="rounded-lg bg-[#1c1e26] border border-[#2a2c38] px-3 py-2 flex items-center justify-between text-[11px] font-mono">
                      <span className="text-slate-400">0.3% Creator Rewards</span>
                      <span className="font-extrabold text-[#4ade80] tabular-nums">
                        +{formatUsdt(plot.creatorRewardsEarned ?? 0, 4)} USD
                      </span>
                    </div>

                    <div className="flex items-center justify-between font-mono text-[11px] text-slate-300 px-1">
                      <span>MC: {formatCompactUsdt(plot.currentPrice * (plot.totalSupply || TOTAL_PLOT_SUPPLY))}</span>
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
                  </div>
                ))
              )}

              {myCreatorRewards.length > 0 && (
                <div className="rounded-xl bg-[#000000] border border-white/[0.08] overflow-hidden mt-1">
                  <div className="px-3.5 py-2.5 border-b border-[#2a2c38] flex items-center justify-between">
                    <span className="text-xs font-bold text-white">
                      Recent 0.3% Creator Reward Payouts
                    </span>
                    <span className="font-mono text-[10px] text-slate-400">
                      SOL / USD · Solscan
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
                            Trader {shortenAddress(entry.traderWallet)}
                          </div>
                        </div>

                        <div className="flex items-center gap-2.5 shrink-0">
                          <span className="font-mono font-extrabold text-[#4ade80] tabular-nums">
                            +{formatUsdt(entry.rewardUsdt, 4)}
                          </span>
                          <a
                            href={`https://solscan.io/tx/${entry.txSignature}?cluster=devnet`}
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
