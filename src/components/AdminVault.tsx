import React, { useState } from 'react';
import {
  ShieldCheck,
  Lock,
  RotateCcw,
  Copy,
  Check,
  Send,
  ExternalLink,
} from 'lucide-react';
import { ADMIN_PHANTOM_WALLET } from '../config/constants';
import { AdminLedgerEntry, PhantomPayoutEntry, Plot } from '../types/territory';
import { formatUsdt, shortenAddress } from '../utils/bondingCurve';

interface AdminVaultProps {
  plots: Plot[];
  adminWallet: string;
  totalTxTaxesUsdt: number;
  withdrawnUsdt: number;
  ledger: AdminLedgerEntry[];
  phantomPayouts: PhantomPayoutEntry[];
  onWithdrawAllToPhantom: () => void;
  onResetArena: () => void;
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
}) => {
  const [copied, setCopied] = useState(false);

  const availableToWithdrawUsdt = Math.max(
    0,
    Number((totalTxTaxesUsdt - withdrawnUsdt).toFixed(4))
  );

  const handleCopyAdminWallet = async () => {
    try {
      await navigator.clipboard.writeText(adminWallet || ADMIN_PHANTOM_WALLET);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(true);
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
              Admin Vault &amp; Phantom Payouts
            </h1>
            <p className="text-xs text-slate-400">
              0.7% Admin Trade Fees from every Buy &amp; Sell routed to Admin Phantom.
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
                : 'bg-[#252732] text-slate-500 border border-[#323646] cursor-not-allowed'
            }`}
          >
            <Send className="w-4 h-4 shrink-0" />
            <span>
              Withdraw to Phantom ({shortenAddress(adminWallet)}) ·{' '}
              {formatUsdt(availableToWithdrawUsdt, 4)}
            </span>
          </button>

          <button
            type="button"
            onClick={onResetArena}
            className="min-h-[42px] px-3.5 rounded-xl bg-[#252732] hover:bg-[#2f3241] border border-[#323646] text-xs font-semibold text-slate-300 flex items-center gap-1.5 transition-all"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Clear Local State</span>
          </button>
        </div>
      </div>

      {/* Revenue Metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="rounded-2xl bg-[#0d0e12] border border-white/[0.08] p-4">
          <div className="text-xs text-slate-400">0.7% Admin Trade Fees</div>
          <div className="mt-1 font-mono text-xl sm:text-2xl font-bold text-[#facc15] tabular-nums">
            {formatUsdt(totalTxTaxesUsdt, 4)}
          </div>
          <div className="mt-1 font-mono text-[11px] text-slate-400">
            {ledger.length} split swap{ledger.length === 1 ? '' : 's'}
          </div>
        </div>

        <div className="rounded-2xl bg-[#0d0e12] border border-white/[0.08] p-4">
          <div className="text-xs text-slate-400">Unclaimed Vault USDT</div>
          <div className="mt-1 font-mono text-xl sm:text-2xl font-bold text-[#4ade80] tabular-nums">
            {formatUsdt(availableToWithdrawUsdt, 4)}
          </div>
          <div className="mt-1 font-mono text-[11px] text-slate-400">
            Withdrawn: {formatUsdt(withdrawnUsdt, 4)}
          </div>
        </div>

        <div className="rounded-2xl bg-[#0d0e12] border border-white/[0.08] p-4">
          <div className="text-xs text-slate-400">Live Launched Coins</div>
          <div className="mt-1 font-mono text-xl sm:text-2xl font-bold text-white tabular-nums">
            {plots.filter((p) => p.claimed).length}
          </div>
          <div className="mt-1 font-mono text-[11px] text-slate-400">
            1B Supply · $0 Mint Fee
          </div>
        </div>
      </div>

      {/* Locked ADMIN_PHANTOM_WALLET */}
      <div className="rounded-2xl bg-[#1c1e26] border border-[#facc15]/35 p-4 sm:p-5 flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Lock className="w-4 h-4 text-[#facc15]" />
            <h2 className="text-sm font-bold text-white">
              Locked ADMIN_PHANTOM_WALLET
            </h2>
          </div>
          <span className="px-2.5 py-0.5 rounded bg-[#facc15]/15 border border-[#facc15]/35 font-mono text-[11px] font-bold text-[#facc15]">
            PROTOCOL LOCKED
          </span>
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5">
          <input
            type="text"
            readOnly
            value={adminWallet}
            className="flex-1 h-11 rounded-xl bg-[#15161b] border border-[#2a2c38] px-3.5 font-mono text-xs sm:text-sm text-[#4ade80] focus:outline-none"
          />
          <button
            type="button"
            onClick={handleCopyAdminWallet}
            className="min-h-[44px] px-5 rounded-xl bg-[#252732] hover:bg-[#2f3241] border border-[#323646] text-white font-semibold text-xs sm:text-sm flex items-center justify-center gap-2 whitespace-nowrap shrink-0 transition-all"
          >
            {copied ? <Check className="w-4 h-4 text-[#4ade80]" /> : <Copy className="w-4 h-4" />}
            <span>{copied ? 'Copied' : 'Copy Address'}</span>
          </button>
        </div>
      </div>

      {/* Fee Ledger */}
      <div className="rounded-2xl bg-[#0d0e12] border border-white/[0.08] overflow-hidden">
        <div className="p-4 border-b border-[#2a2c38] flex items-center justify-between">
          <h2 className="text-sm font-bold text-white">0.7% Admin Fee Ledger</h2>
          <span className="font-mono text-xs text-slate-400">{ledger.length} entries</span>
        </div>
        <div className="max-h-[340px] overflow-y-auto divide-y divide-[#2a2c38]">
          {ledger.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">
              No 0.7% trade fees collected yet.
            </div>
          ) : (
            ledger.slice(0, 40).map((entry) => (
              <div
                key={entry.id}
                className="px-4 py-3 flex items-center justify-between gap-3 text-xs hover:bg-[#22242e]"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-bold text-[#facc15]">0.7% FEE</span>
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

      {/* Phantom SPL-USDT Payout History */}
      <div className="rounded-2xl bg-[#0d0e12] border border-white/[0.08] overflow-hidden">
        <div className="p-4 border-b border-[#2a2c38] flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-white">
              Phantom SPL-USDT Payout History
            </h2>
            <p className="text-[11px] text-slate-400">
              Withdrawals routed to {adminWallet}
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
          <div className="divide-y divide-[#2a2c38]">
            {phantomPayouts.map((tx) => (
              <div
                key={tx.id}
                className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs hover:bg-[#22242e]"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded font-mono text-[10px] font-extrabold bg-[#4ade80]/20 border border-[#4ade80]/40 text-[#4ade80]">
                      PHANTOM WITHDRAW
                    </span>
                    <span className="font-semibold text-white truncate">
                      Protocol 0.7% Fee Sweep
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
                    +{formatUsdt(tx.usdtAmount, 4)} USDT
                  </span>
                  <a
                    href={`https://solscan.io/tx/${tx.txSignature}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[32px] px-3 rounded-lg bg-[#252732] hover:bg-[#2f3241] border border-[#323646] font-mono text-[11px] font-bold text-sky-300 inline-flex items-center gap-1.5 transition-colors"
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
