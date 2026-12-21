import React, { useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  Loader2,
  RefreshCw,
  Send,
  AlertTriangle,
} from 'lucide-react';
import { MIN_SOL_FOR_GAS } from '../config/constants';
import { getDevnetSolscanUrl } from '../lib/territoryContract';
import { formatUsdt, shortenAddress } from '../utils/bondingCurve';

interface AdminWithdrawFormProps {
  walletAddress: string;
  solBalance: number;
  usdcBalance: number;
  onRefreshBalance?: () => Promise<{
    balance: number;
    usdcBalance?: number;
    solBalance?: number;
    syncedFromRpc: boolean;
  }>;
  onSendSol?: (
    toAddress: string,
    amountSol: number
  ) => Promise<{ ok: boolean; txSignature?: string; error?: string }>;
  onSendUsdc?: (
    toAddress: string,
    amountUsdc: number
  ) => Promise<{ ok: boolean; txSignature?: string; error?: string }>;
  compact?: boolean;
}

export const AdminWithdrawForm: React.FC<AdminWithdrawFormProps> = ({
  walletAddress,
  solBalance,
  usdcBalance,
  onRefreshBalance,
  onSendSol,
  onSendUsdc,
  compact = false,
}) => {
  const [asset, setAsset] = useState<'SOL' | 'USDC'>('SOL');
  const [toAddress, setToAddress] = useState('');
  const [amountStr, setAmountStr] = useState('');
  const [sending, setSending] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [statusTone, setStatusTone] = useState<'success' | 'error' | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [txSignature, setTxSignature] = useState<string | null>(null);

  const handleRefresh = async () => {
    if (!onRefreshBalance || refreshing) return;
    setRefreshing(true);
    try {
      await onRefreshBalance();
    } finally {
      setRefreshing(false);
    }
  };

  const handleMax = () => {
    setStatusMsg(null);
    if (asset === 'SOL') {
      const maxSol = Math.max(0, solBalance - 0.00002);
      setAmountStr(maxSol > 0 ? maxSol.toFixed(6).replace(/\.?0+$/, '') : '0');
    } else {
      setAmountStr(usdcBalance > 0 ? usdcBalance.toFixed(4).replace(/\.?0+$/, '') : '0');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (sending) return;
    setStatusMsg(null);
    setTxSignature(null);

    const dest = toAddress.trim();
    const amount = parseFloat(amountStr) || 0;

    if (!dest || dest.length < 32) {
      setStatusTone('error');
      setStatusMsg('Enter a valid destination Solana wallet address.');
      return;
    }
    if (amount <= 0) {
      setStatusTone('error');
      setStatusMsg(`Enter a valid ${asset} amount greater than 0.`);
      return;
    }

    if (asset === 'SOL') {
      if (!onSendSol) {
        setStatusTone('error');
        setStatusMsg('SOL transfer handler is unavailable.');
        return;
      }
      if (amount > solBalance) {
        setStatusTone('error');
        setStatusMsg(`Insufficient SOL balance (${solBalance.toFixed(4)} SOL).`);
        return;
      }
      setSending(true);
      const res = await onSendSol(dest, amount);
      setSending(false);
      if (res.ok) {
        setStatusTone('success');
        setTxSignature(res.txSignature ?? null);
        setStatusMsg(`Sent ${amount} SOL to ${shortenAddress(dest)}.`);
        setAmountStr('');
      } else {
        setStatusTone('error');
        setStatusMsg(res.error || 'SOL transfer failed.');
      }
      return;
    }

    if (!onSendUsdc) {
      setStatusTone('error');
      setStatusMsg('USDC transfer handler is unavailable.');
      return;
    }
    if (solBalance < MIN_SOL_FOR_GAS) {
      setStatusTone('error');
      setStatusMsg(`Need at least ${MIN_SOL_FOR_GAS} SOL for gas fees.`);
      return;
    }
    if (amount > usdcBalance) {
      setStatusTone('error');
      setStatusMsg(`Insufficient USDC balance (${formatUsdt(usdcBalance)} USDC).`);
      return;
    }

    setSending(true);
    const res = await onSendUsdc(dest, amount);
    setSending(false);
    if (res.ok) {
      setStatusTone('success');
      setTxSignature(res.txSignature ?? null);
      setStatusMsg(`Sent ${formatUsdt(amount)} USDC to ${shortenAddress(dest)}.`);
      setAmountStr('');
    } else {
      setStatusTone('error');
      setStatusMsg(res.error || 'USDC transfer failed.');
    }
  };

  return (
    <div
      className={`rounded-2xl bg-black border border-[#4ade80]/30 ${compact ? 'p-3.5' : 'p-4 sm:p-5'} flex flex-col gap-3`}
    >
      {/* Header + Refresh */}
      <div className="flex items-center justify-between gap-2">
        <div>
          <h3 className="text-xs sm:text-sm font-bold text-white flex items-center gap-1.5">
            <Send className="w-3.5 h-3.5 text-[#4ade80]" />
            <span>Withdraw / Send SOL &amp; USDC</span>
          </h3>
          <p className="text-[10px] font-mono text-slate-400">
            From Admin In-App Wallet: {walletAddress ? shortenAddress(walletAddress) : 'Loading...'}
          </p>
        </div>
        {onRefreshBalance && (
          <button
            type="button"
            onClick={() => void handleRefresh()}
            disabled={refreshing}
            className="min-h-[30px] px-2.5 rounded-lg bg-[#151821] hover:bg-[#1f2431] border border-white/[0.1] font-mono text-[10px] font-bold text-slate-200 inline-flex items-center gap-1"
          >
            <RefreshCw className={`w-3 h-3 text-[#4ade80] ${refreshing ? 'animate-spin' : ''}`} />
            <span>Sync</span>
          </button>
        )}
      </div>

      {/* Live SOL & USDC Balances */}
      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-xl bg-[#0d0f14] border border-white/[0.08] px-3 py-2">
          <div className="text-[10px] font-mono uppercase text-slate-400">Live SOL</div>
          <div className="font-mono text-sm sm:text-base font-extrabold text-white tabular-nums">
            {solBalance.toFixed(4)} <span className="text-[10px] text-[#facc15]">SOL</span>
          </div>
        </div>
        <div className="rounded-xl bg-[#0d0f14] border border-white/[0.08] px-3 py-2">
          <div className="text-[10px] font-mono uppercase text-slate-400">Live USDC</div>
          <div className="font-mono text-sm sm:text-base font-extrabold text-[#4ade80] tabular-nums">
            {formatUsdt(usdcBalance, 2)} <span className="text-[10px] text-slate-400">USDC</span>
          </div>
        </div>
      </div>

      {/* Currency Toggle */}
      <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#0d0f14] border border-white/[0.08]">
        {(['SOL', 'USDC'] as const).map((coin) => (
          <button
            key={coin}
            type="button"
            onClick={() => {
              setAsset(coin);
              setStatusMsg(null);
            }}
            className={`min-h-[34px] rounded-lg font-mono text-xs font-extrabold transition-all ${
              asset === coin
                ? coin === 'SOL'
                  ? 'bg-[#facc15] text-black'
                  : 'bg-[#4ade80] text-black'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            Send {coin}
          </button>
        ))}
      </div>

      {/* Form */}
      <form onSubmit={(e) => void handleSubmit(e)} className="flex flex-col gap-2.5">
        <div className="flex flex-col gap-1">
          <label className="font-mono text-[10px] uppercase text-slate-400">
            Destination Solana Wallet Address
          </label>
          <input
            type="text"
            value={toAddress}
            onChange={(e) => setToAddress(e.target.value)}
            placeholder="Enter recipient Solana address..."
            autoComplete="off"
            className="w-full h-10 rounded-xl bg-[#0d0f14] border border-white/[0.1] focus:border-[#4ade80]/70 px-3 font-mono text-xs text-white placeholder:text-slate-500 focus:outline-none"
          />
        </div>

        <div className="flex flex-col gap-1">
          <div className="flex items-center justify-between">
            <label className="font-mono text-[10px] uppercase text-slate-400">
              Amount ({asset})
            </label>
            <button
              type="button"
              onClick={handleMax}
              className="font-mono text-[10px] font-bold text-[#4ade80] hover:underline"
            >
              MAX ({asset === 'SOL' ? solBalance.toFixed(4) : usdcBalance.toFixed(2)})
            </button>
          </div>
          <input
            type="number"
            step="any"
            min="0"
            value={amountStr}
            onChange={(e) => setAmountStr(e.target.value)}
            placeholder={asset === 'SOL' ? '0.05' : '10.00'}
            className="w-full h-10 rounded-xl bg-[#0d0f14] border border-white/[0.1] focus:border-[#4ade80]/70 px-3 font-mono text-xs text-white placeholder:text-slate-500 focus:outline-none tabular-nums"
          />
        </div>

        <button
          type="submit"
          disabled={sending}
          className="w-full min-h-[42px] px-4 rounded-xl bg-[#4ade80] hover:brightness-110 disabled:opacity-60 text-black font-extrabold text-xs sm:text-sm flex items-center justify-center gap-2 transition-all active:scale-[0.99]"
        >
          {sending ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Sending {asset}...</span>
            </>
          ) : (
            <>
              <Send className="w-4 h-4" />
              <span>Send {asset} Now</span>
            </>
          )}
        </button>
      </form>

      {/* Feedback Banner */}
      {statusMsg && (
        <div
          className={`rounded-xl px-3 py-2 text-[11px] font-mono flex items-start gap-2 ${
            statusTone === 'success'
              ? 'bg-[#4ade80]/15 border border-[#4ade80]/40 text-[#4ade80]'
              : 'bg-[#f87171]/15 border border-[#f87171]/40 text-[#f87171]'
          }`}
        >
          {statusTone === 'success' ? (
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          ) : (
            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          )}
          <div className="min-w-0 flex-1">
            <div className="break-words">{statusMsg}</div>
            {txSignature && (
              <a
                href={getDevnetSolscanUrl('tx', txSignature)}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-1 inline-flex items-center gap-1 text-sky-300 hover:underline font-bold"
              >
                <span>View on Solscan</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
