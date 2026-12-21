import React, { useState } from 'react';
import {
  ShieldCheck,
  Lock,
  RefreshCw,
  Copy,
  Check,
  Send,
  ExternalLink,
  Settings2,
  Wallet,
} from 'lucide-react';
import {
  ADMIN_EMAIL,
  ADMIN_FEE_WALLET,
} from '../config/constants';
import {
  AdminLedgerEntry,
  PhantomPayoutEntry,
  Plot,
} from '../types/territory';
import { formatUsdt, shortenAddress } from '../utils/bondingCurve';
import { MeteoraVaultBadge } from './MeteoraVaultBadge';

interface AdminVaultProps {
  plots: Plot[];
  adminWallet: string;
  totalTxTaxesUsdt: number;
  withdrawnUsdt: number;
  ledger: AdminLedgerEntry[];
  phantomPayouts: PhantomPayoutEntry[];
  onWithdrawAllToPhantom: () => void;
  onResetArena: () => void;
  connectedWalletAddress?: string | null;
  connectedPhantomAddress?: string | null;
  onOpenMeteoraConfig?: () => void;
  onConnectPhantom?: () => void | Promise<void>;
}

export const AdminVault: React.FC<AdminVaultProps> = ({
  plots,
  adminWallet,
  totalTxTaxesUsdt,
  withdrawnUsdt,
  ledger,
  phantomPayouts,
  onWithdrawAllToPhantom,
  onResetArena,
  connectedWalletAddress = null,
  connectedPhantomAddress = null,
  onOpenMeteoraConfig,
  onConnectPhantom,
}) => {
  const [copied, setCopied] = useState(false);
  const [connectingPhantom, setConnectingPhantom] = useState(false);

  const officialWallet = ADMIN_FEE_WALLET;
  const displayWallet = adminWallet || officialWallet;
  const isOfficialPhantomConnected =
    connectedPhantomAddress === officialWallet;
  const canInitMeteoraConfig =
    connectedWalletAddress === officialWallet ||
    connectedPhantomAddress === officialWallet;

  const availableToWithdrawUsdt = Math.max(
    0,
    Number((totalTxTaxesUsdt - withdrawnUsdt).toFixed(4))
  );

  const handleCopyAdminWallet = async () => {
    try {
      await navigator.clipboard.writeText(officialWallet);
    } catch {
      // ignore clipboard errors
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handlePhantomClick = async () => {
    if (!onConnectPhantom) return;
    setConnectingPhantom(true);
    try {
      await onConnectPhantom();
    } finally {
      setConnectingPhantom(false);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="rounded-2xl bg-[#0d0e12] border border-white/[0.08] p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#facc15]/15 border border-[#facc15]/45 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5 text-[#facc15]" />
          </div>
          <div>
            <h1 className="font-display text-xl font-bold text-white">
              Admin Vault &amp; Meteora Fee Treasury
            </h1>
            <p className="text-xs text-slate-400">
              {ADMIN_EMAIL} · 0% Pre-mine / 100% Locked Meteora Pool · Platform fees routed only to{' '}
              <span className="font-mono text-slate-200">{shortenAddress(officialWallet)}</span>.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={availableToWithdrawUsdt <= 0}
            onClick={onWithdrawAllToPhantom}
            className={`min-h-[42px] px-4 rounded-xl font-extrabold text-xs sm:text-sm flex items-center gap-2 transition-all ${
              availableToWithdrawUsdt > 0
                ? 'bg-[#4ade80] hover:brightness-110 text-[#15161b] shadow-[0_0_24px_rgba(74,222,128,0.35)] active:scale-95'
                : 'bg-[#171920] text-slate-500 border border-white/[0.08] cursor-not-allowed'
            }`}
          >
            <Send className="w-4 h-4 shrink-0" />
            <span>
              Withdraw to Phantom ({shortenAddress(officialWallet)}) ·{' '}
              {formatUsdt(availableToWithdrawUsdt, 4)}
            </span>
          </button>

          <button
            type="button"
            onClick={onResetArena}
            className="min-h-[42px] px-3.5 rounded-xl bg-[#171920] hover:bg-[#1f222c] border border-white/[0.1] text-xs font-semibold text-slate-300 flex items-center gap-1.5 transition-all"
          >
            <RefreshCw className="w-3.5 h-3.5 text-[#4ade80]" />
            <span>Sync Supabase</span>
          </button>

          {onOpenMeteoraConfig && (
            <button
              type="button"
              onClick={onOpenMeteoraConfig}
              className="min-h-[42px] px-4 rounded-xl bg-[#facc15] hover:brightness-110 text-black font-extrabold text-xs sm:text-sm flex items-center gap-1.5 transition-all active:scale-95"
            >
              <Settings2 className="w-4 h-4 shrink-0" />
              <span>Initialize Partner Config</span>
            </button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <MeteoraVaultBadge />
        <span className="font-mono text-[11px] text-slate-400">
          Official Fee Wallet (0.7% standard · 0.5% War Winner):{' '}
          <strong className="text-white">{shortenAddress(officialWallet)}</strong>
        </span>
      </div>

      {/* Fee Treasury & Pool Metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl bg-[#0d0e12] border border-[#4ade80]/30 p-4">
          <div className="text-xs text-slate-400">Pool Allocation</div>
          <div className="mt-1 font-mono text-xl sm:text-2xl font-bold text-[#4ade80]">
            0% Pre-mine
          </div>
          <div className="mt-1 font-mono text-[11px] text-slate-400">
            100% Locked Meteora Pool
          </div>
        </div>

        <div className="rounded-2xl bg-[#0d0e12] border border-white/[0.08] p-4">
          <div className="text-xs text-slate-400">Platform Fee Rate</div>
          <div className="mt-1 font-mono text-xl sm:text-2xl font-bold text-[#facc15] tabular-nums">
            0.7% / 0.5%
          </div>
          <div className="mt-1 font-mono text-[11px] text-slate-400">
            0.7% standard · 0.5% War Winner boost
          </div>
        </div>

        <div className="rounded-2xl bg-[#0d0e12] border border-white/[0.08] p-4">
          <div className="text-xs text-slate-400">Unclaimed Treasury USDC</div>
          <div className="mt-1 font-mono text-xl sm:text-2xl font-bold text-white tabular-nums">
            {formatUsdt(availableToWithdrawUsdt, 4)}
          </div>
          <div className="mt-1 font-mono text-[11px] text-slate-400">
            Withdrawn: {formatUsdt(withdrawnUsdt, 4)}
          </div>
        </div>

        <div className="rounded-2xl bg-[#0d0e12] border border-white/[0.08] p-4">
          <div className="text-xs text-slate-400">Live Supabase Empires</div>
          <div className="mt-1 font-mono text-xl sm:text-2xl font-bold text-white tabular-nums">
            {plots.filter((p) => p.claimed).length}
          </div>
          <div className="mt-1 font-mono text-[11px] text-slate-400">
            1B Supply · 0% Pre-mine
          </div>
        </div>
      </div>

      {/* Meteora Partner Config & External Phantom Connection */}
      <div className="rounded-2xl bg-[#0d0e12] border border-[#facc15]/35 p-4 sm:p-5 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Settings2 className="w-4 h-4 text-[#facc15]" />
            <div>
              <h2 className="text-sm font-bold text-white">
                Meteora Partner Config &amp; External Phantom Control
              </h2>
              <p className="text-[11px] text-slate-400">
                Initialize the on-chain Partner Config on Devnet or Mainnet using{' '}
                <span className="font-mono text-slate-200">{shortenAddress(officialWallet)}</span>.
              </p>
            </div>
          </div>
          <span
            className={`px-2.5 py-1 rounded-full font-mono text-[10px] font-bold border ${
              canInitMeteoraConfig
                ? 'bg-[#4ade80]/15 border-[#4ade80]/40 text-[#4ade80]'
                : 'bg-[#facc15]/15 border-[#facc15]/35 text-[#facc15]'
            }`}
          >
            {canInitMeteoraConfig ? 'ADMIN WALLET MATCHED' : 'CONNECT ADMIN PHANTOM'}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div className="rounded-xl bg-black border border-white/[0.08] p-3.5 flex flex-col gap-1">
            <span className="text-[10px] font-mono uppercase text-slate-400">
              Standard Trade Split (1.0% Total)
            </span>
            <span className="font-mono font-bold text-white">
              0.7% Admin Fee Wallet · 0.3% Creator Reward
            </span>
          </div>
          <div className="rounded-xl bg-black border border-white/[0.08] p-3.5 flex flex-col gap-1">
            <span className="text-[10px] font-mono uppercase text-slate-400">
              12H War Winner Boost (1.0% Total)
            </span>
            <span className="font-mono font-bold text-[#facc15]">
              0.5% Admin Fee Wallet · 0.5% War Champion
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {onOpenMeteoraConfig && (
            <button
              type="button"
              onClick={onOpenMeteoraConfig}
              className="min-h-[44px] px-5 rounded-xl bg-[#facc15] hover:brightness-110 text-black font-extrabold text-xs sm:text-sm flex items-center justify-center gap-2 transition-all active:scale-95"
            >
              <Settings2 className="w-4 h-4 shrink-0" />
              <span>Initialize Partner Config (Devnet/Mainnet)</span>
            </button>
          )}

          {onConnectPhantom && (
            <button
              type="button"
              disabled={connectingPhantom}
              onClick={handlePhantomClick}
              className={`min-h-[44px] px-5 rounded-xl border font-bold text-xs sm:text-sm flex items-center justify-center gap-2 transition-all ${
                isOfficialPhantomConnected
                  ? 'bg-[#4ade80]/15 border-[#4ade80]/40 text-[#4ade80]'
                  : 'bg-[#171920] hover:bg-[#1f222c] border-white/[0.12] text-white'
              }`}
            >
              <Wallet className="w-4 h-4 shrink-0" />
              <span>
                {connectingPhantom
                  ? 'Connecting Phantom...'
                  : isOfficialPhantomConnected
                  ? `Phantom Connected · ${shortenAddress(officialWallet)} (Switch)`
                  : connectedPhantomAddress
                  ? `Switch Phantom Account (${shortenAddress(connectedPhantomAddress)})`
                  : `Connect Phantom Wallet (${shortenAddress(officialWallet)})`}
              </span>
            </button>
          )}
        </div>
      </div>

      {/* Official Admin Fee Wallet */}
      <div className="rounded-2xl bg-[#0d0e12] border border-white/[0.08] p-4 sm:p-5 flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Lock className="w-4 h-4 text-[#facc15]" />
            <h2 className="text-sm font-bold text-white">
              Official Admin Fee Wallet ({shortenAddress(officialWallet)})
            </h2>
          </div>
          <span className="px-2.5 py-0.5 rounded bg-[#facc15]/15 border border-[#facc15]/35 font-mono text-[11px] font-bold text-[#facc15]">
            FEES ONLY · NEVER LIQUIDITY
          </span>
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5">
          <input
            type="text"
            readOnly
            value={displayWallet}
            className="flex-1 h-11 rounded-xl bg-black border border-white/[0.08] px-3.5 font-mono text-xs sm:text-sm text-[#4ade80] focus:outline-none"
          />
          <button
            type="button"
            onClick={handleCopyAdminWallet}
            className="min-h-[44px] px-5 rounded-xl bg-[#171920] hover:bg-[#1f222c] border border-white/[0.1] text-white font-semibold text-xs sm:text-sm flex items-center justify-center gap-2 whitespace-nowrap shrink-0 transition-all"
          >
            {copied ? <Check className="w-4 h-4 text-[#4ade80]" /> : <Copy className="w-4 h-4" />}
            <span>{copied ? 'Copied' : 'Copy Address'}</span>
          </button>
        </div>
      </div>

      {/* Treasury Ledger */}
      <div className="rounded-2xl bg-[#0d0e12] border border-white/[0.08] overflow-hidden">
        <div className="p-4 border-b border-white/[0.08] flex items-center justify-between">
          <h2 className="text-sm font-bold text-white">Treasury Settlement Ledger</h2>
          <span className="font-mono text-xs text-slate-400">{ledger.length} entries</span>
        </div>
        <div className="max-h-[340px] overflow-y-auto divide-y divide-white/[0.06]">
          {ledger.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">
              No treasury settlements recorded yet.
            </div>
          ) : (
            ledger.slice(0, 40).map((entry) => (
              <div
                key={entry.id}
                className="px-4 py-3 flex items-center justify-between gap-3 text-xs hover:bg-white/[0.03]"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-bold text-[#facc15]">SETTLED</span>
                    <span className="text-slate-200 truncate">{entry.empireName}</span>
                    <span className="font-mono text-slate-500">{entry.plotCoord}</span>
                  </div>
                  <div className="mt-0.5 font-mono text-[11px] text-slate-500 truncate">
                    {shortenAddress(entry.fromWallet)} → {shortenAddress(entry.routedTo)}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="font-mono font-bold text-[#4ade80] tabular-nums">
                    +{formatUsdt(entry.usdtAmount, 4)}
                  </span>
                  {entry.txSignature && (
                    <a
                      href={`https://solscan.io/tx/${entry.txSignature}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-mono text-[10px] font-bold text-sky-300 hover:underline inline-flex items-center gap-0.5"
                    >
                      <span>TX</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Phantom SPL-USDC Payout History */}
      <div className="rounded-2xl bg-[#0d0e12] border border-white/[0.08] overflow-hidden">
        <div className="p-4 border-b border-white/[0.08] flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-white">
              Phantom SPL-USDC Payout History
            </h2>
            <p className="text-[11px] text-slate-400">
              Withdrawals routed to {officialWallet}
            </p>
          </div>
          <span className="font-mono text-xs text-[#4ade80]">
            {phantomPayouts.length} tx{phantomPayouts.length === 1 ? '' : 's'}
          </span>
        </div>

        {phantomPayouts.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-400">
            No Phantom withdrawals executed yet.
          </div>
        ) : (
          <div className="divide-y divide-white/[0.06]">
            {phantomPayouts.map((tx) => (
              <div
                key={tx.id}
                className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs hover:bg-white/[0.03]"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded font-mono text-[10px] font-extrabold bg-[#4ade80]/20 border border-[#4ade80]/40 text-[#4ade80]">
                      PHANTOM WITHDRAW
                    </span>
                    <span className="font-semibold text-white truncate">
                      Treasury USDC Sweep
                    </span>
                  </div>
                  <div className="mt-1 font-mono text-[11px] text-slate-400">
                    To {shortenAddress(tx.toAddress)} ·{' '}
                    {new Date(tx.timestamp).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                      second: '2-digit',
                    })}
                  </div>
                </div>

                <div className="flex items-center gap-3 shrink-0">
                  <span className="font-mono font-extrabold text-sm text-[#4ade80] tabular-nums">
                    +{formatUsdt(tx.usdtAmount, 4)} USDC
                  </span>
                  <a
                    href={`https://solscan.io/tx/${tx.txSignature}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[32px] px-3 rounded-lg bg-[#171920] hover:bg-[#1f222c] border border-white/[0.1] font-mono text-[11px] font-bold text-sky-300 inline-flex items-center gap-1.5 transition-colors"
                  >
                    <span>Solscan</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
