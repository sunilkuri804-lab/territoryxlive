import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Droplets, Rocket, ShieldCheck, Sliders, Wallet, X } from 'lucide-react';
import { ADMIN_INITIAL_SHARE_PCT, TOTAL_PLOT_SUPPLY } from '../config/constants';
import { Plot, WalletState } from '../types/territory';
import {
  formatCompactUsdt,
  formatSharePrice,
  formatShares,
  formatUsdt,
  shortenAddress,
} from '../utils/bondingCurve';
import { EmpireAvatar } from './EmpireAvatar';

interface CreatePoolModalProps {
  plot: Plot | null;
  wallet: WalletState;
  adminWallet: string;
  onClose: () => void;
  onLaunchLiquidityPool: (
    plotId: string,
    poolSharePct: number,
    initialUsdt: number
  ) => { ok: boolean; error?: string };
}

export const CreatePoolModal: React.FC<CreatePoolModalProps> = ({
  plot,
  wallet,
  adminWallet,
  onClose,
  onLaunchLiquidityPool,
}) => {
  const maxCreatorPct = Math.round((1 - ADMIN_INITIAL_SHARE_PCT) * 100); // 98%
  const [poolSharePct, setPoolSharePct] = useState<number>(80);
  const [initialUsdtStr, setInitialUsdtStr] = useState<string>('100');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (plot) {
      setPoolSharePct(80);
      const suggested =
        wallet.usdtBalance >= 100
          ? 100
          : Math.max(10, Math.floor(wallet.usdtBalance * 0.5));
      setInitialUsdtStr(String(suggested));
      setError(null);
    }
  }, [plot?.id, wallet.usdtBalance]);

  if (!plot || !plot.claimed) return null;

  const totalSupply = plot.totalSupply || TOTAL_PLOT_SUPPLY;
  const adminShares =
    plot.adminFreeShares || Math.round(totalSupply * ADMIN_INITIAL_SHARE_PCT);
  const totalCreatorAllocatedShares = Math.max(0, totalSupply - adminShares);

  const clampedPoolPct = Math.max(10, Math.min(maxCreatorPct, poolSharePct));
  const creatorKeptPct = Math.max(0, maxCreatorPct - clampedPoolPct);
  const poolShares = Math.round((clampedPoolPct / 100) * totalSupply);
  const creatorKeptShares = Math.max(0, totalCreatorAllocatedShares - poolShares);

  const initialUsdt = parseFloat(initialUsdtStr) || 0;
  const startingSharePrice = poolShares > 0 && initialUsdt > 0 ? initialUsdt / poolShares : 0;
  const startingMarketCap = startingSharePrice * totalSupply;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!wallet.connected) {
      setError('Log in to your In-Built Wallet to deposit USDT.');
      return;
    }
    if (initialUsdt <= 0) {
      setError('Enter an Initial USDT Liquidity Amount greater than $0.00.');
      return;
    }
    if (initialUsdt > wallet.usdtBalance) {
      setError(
        `Insufficient wallet balance. You have ${formatUsdt(wallet.usdtBalance)} USDT available.`
      );
      return;
    }
    if (poolShares <= 0) {
      setError('Pool Shares must be greater than 0.');
      return;
    }

    const res = onLaunchLiquidityPool(plot.id, clampedPoolPct, initialUsdt);
    if (!res.ok) {
      setError(res.error ?? 'Could not launch liquidity pool.');
    }
  };

  return (
    <AnimatePresence>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Create Liquidity Pool Modal"
        className="fixed inset-0 z-[60] flex items-center justify-center p-4"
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
          className="relative w-full max-w-md rounded-2xl bg-[#1a1b22] border border-[#2f3241] p-5 shadow-[0_24px_80px_rgba(0,0,0,0.85)] max-h-[90vh] overflow-y-auto"
        >
          {/* Header */}
          <div className="flex items-start justify-between gap-3 mb-4">
            <div>
              <div className="flex items-center gap-2">
                <Droplets className="w-4 h-4 text-[#4ade80]" />
                <h2 className="font-display text-lg font-bold text-white">
                  Create Liquidity Pool
                </h2>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                Allocate your wallet shares into the pool and deposit initial USDT liquidity to go LIVE on TerritoryX.
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close create pool modal"
              className="min-h-[38px] min-w-[38px] rounded-xl bg-[#252732] hover:bg-[#2f3241] border border-[#323646] text-slate-300 flex items-center justify-center shrink-0 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <form onSubmit={handleSubmit} className="flex flex-col gap-3.5">
            {/* Empire Banner */}
            <div
              className="rounded-xl bg-[#15161b] border p-3 flex items-center justify-between gap-3"
              style={{
                borderColor: `${plot.color}88`,
                boxShadow: `0 0 20px ${plot.color}20`,
              }}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <EmpireAvatar
                  name={plot.empireName}
                  ticker={plot.ticker}
                  color={plot.color}
                  logoUrl={plot.logoUrl}
                  iconId={plot.iconId}
                  size="md"
                  shape="square"
                />
                <div className="min-w-0">
                  <div className="font-display font-bold text-sm text-white truncate">
                    {plot.empireName}
                  </div>
                  <div className="font-mono text-[11px] text-slate-300">
                    ${plot.ticker} · Tile {plot.coord} · {formatShares(totalSupply)} Supply
                  </div>
                </div>
              </div>
              <span className="px-2 py-0.5 rounded bg-[#facc15]/15 border border-[#facc15]/40 font-mono text-[10px] font-bold text-[#facc15] shrink-0">
                UNLISTED
              </span>
            </div>

            {/* Step 1: Pool Shares % vs Creator Kept Shares % Slider */}
            <div className="rounded-xl bg-[#15161b] border border-[#2a2c38] p-3.5 flex flex-col gap-3">
              <div className="flex items-center justify-between text-xs">
                <span className="flex items-center gap-1.5 font-semibold text-white">
                  <Sliders className="w-3.5 h-3.5 text-[#4ade80]" />
                  <span>1. Pool Shares vs Creator Kept</span>
                </span>
                <span className="font-mono text-[10px] text-[#facc15]">2% Admin Locked</span>
              </div>

              <div className="h-3 rounded-full bg-[#1c1e26] overflow-hidden flex border border-[#2a2c38]">
                <div
                  style={{ width: `${clampedPoolPct}%` }}
                  className="bg-[#4ade80] transition-all"
                  title={`Pool Shares: ${clampedPoolPct}%`}
                />
                <div
                  style={{ width: `${creatorKeptPct}%` }}
                  className="bg-sky-400 transition-all"
                  title={`Creator Kept: ${creatorKeptPct}%`}
                />
                <div
                  style={{ width: '2%' }}
                  className="bg-[#facc15]"
                  title="Admin Locked: 2%"
                />
              </div>

              <div>
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <span className="text-slate-300">Shares Deposited to Pool</span>
                  <span className="font-mono font-bold text-[#4ade80] tabular-nums">
                    {clampedPoolPct}% Pool · {creatorKeptPct}% Kept
                  </span>
                </div>
                <input
                  type="range"
                  min={10}
                  max={maxCreatorPct}
                  step={1}
                  value={clampedPoolPct}
                  onChange={(e) => setPoolSharePct(Number(e.target.value))}
                  aria-label="Pool Shares Percentage"
                  className="w-full accent-[#4ade80] cursor-pointer"
                />
                <div className="flex justify-between font-mono text-[10px] text-slate-400 mt-1">
                  <span>10% Pool (88% Kept)</span>
                  <span>98% Pool (0% Kept)</span>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 font-mono text-[11px]">
                <div className="rounded-lg bg-[#1c1e26] border border-[#4ade80]/30 p-2">
                  <div className="text-[10px] text-slate-400">Pool ({clampedPoolPct}%)</div>
                  <div className="font-bold text-[#4ade80] mt-0.5 tabular-nums truncate">
                    {formatShares(poolShares)}
                  </div>
                </div>
                <div className="rounded-lg bg-[#1c1e26] border border-sky-400/30 p-2">
                  <div className="text-[10px] text-slate-400">Kept ({creatorKeptPct}%)</div>
                  <div className="font-bold text-sky-300 mt-0.5 tabular-nums truncate">
                    {formatShares(creatorKeptShares)}
                  </div>
                </div>
                <div className="rounded-lg bg-[#1c1e26] border border-[#facc15]/30 p-2">
                  <div className="text-[10px] text-slate-400">Admin (2%)</div>
                  <div className="font-bold text-[#facc15] mt-0.5 tabular-nums truncate">
                    {formatShares(adminShares)}
                  </div>
                </div>
              </div>
            </div>

            {/* Step 2: Initial USDT Liquidity Amount */}
            <div className="rounded-xl bg-[#15161b] border border-[#2a2c38] p-3.5 flex flex-col gap-2.5">
              <div className="flex items-center justify-between gap-2 text-xs">
                <label htmlFor="initial-usdt-liquidity" className="font-semibold text-white">
                  2. Initial USDT Liquidity Deposit
                </label>
                <span className="font-mono text-[11px] text-slate-300 flex items-center gap-1 tabular-nums">
                  <Wallet className="w-3 h-3 text-[#4ade80]" />
                  Bal: {formatUsdt(wallet.usdtBalance)}
                </span>
              </div>

              <div className="relative">
                <input
                  id="initial-usdt-liquidity"
                  type="number"
                  min="1"
                  step="any"
                  value={initialUsdtStr}
                  onChange={(e) => setInitialUsdtStr(e.target.value)}
                  placeholder="100"
                  className="w-full h-11 rounded-xl bg-[#1c1e26] border border-[#2a2c38] focus:border-[#4ade80] focus:outline-none px-3.5 pr-16 font-mono text-sm font-bold text-white tabular-nums"
                />
                <span className="absolute right-3.5 top-1/2 -translate-y-1/2 font-mono text-[11px] font-bold text-[#4ade80]">
                  USDT
                </span>
              </div>

              <div className="grid grid-cols-5 gap-1.5">
                {[
                  { label: '$25', val: 25 },
                  { label: '$50', val: 50 },
                  { label: '$100', val: 100 },
                  { label: '$250', val: 250 },
                  { label: 'MAX', val: Math.floor(wallet.usdtBalance) },
                ].map((chip) => (
                  <button
                    key={chip.label}
                    type="button"
                    onClick={() => setInitialUsdtStr(String(Math.max(0, chip.val)))}
                    className="min-h-[34px] rounded-lg bg-[#1c1e26] hover:bg-[#252834] border border-[#2a2c38] hover:border-[#4ade80]/50 font-mono text-[11px] font-bold text-slate-200 transition-all active:scale-95"
                  >
                    {chip.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Step 3: Live Calculated Starting Share Price */}
            <div className="rounded-xl bg-[#4ade80]/10 border border-[#4ade80]/35 p-3.5 flex flex-col gap-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-[#4ade80]">
                  Starting Share Price (Initial USDT ÷ Pool Shares)
                </span>
              </div>
              <div className="flex items-baseline justify-between gap-2">
                <span className="font-mono text-xl font-extrabold text-white tabular-nums">
                  {startingSharePrice > 0 ? formatSharePrice(startingSharePrice) : '$0.0000'}{' '}
                  <span className="text-xs font-bold text-[#4ade80]">USDT</span>
                </span>
                <span className="font-mono text-[11px] text-slate-300 tabular-nums">
                  MC {formatCompactUsdt(startingMarketCap)}
                </span>
              </div>
              <div className="text-[11px] font-mono text-slate-300 flex items-center justify-between pt-1.5 border-t border-[#4ade80]/20">
                <span>
                  {formatUsdt(initialUsdt)} USDT ÷ {formatShares(poolShares)} ${plot.ticker}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-[#15161b] border border-[#2a2c38] text-[11px] text-slate-400">
              <ShieldCheck className="w-3.5 h-3.5 text-[#facc15] shrink-0" />
              <span className="truncate">
                2% Admin reserve · 0.5% Admin + 0.5% Creator on trades ·{' '}
                <span className="font-mono text-slate-200">{shortenAddress(adminWallet)}</span>
              </span>
            </div>

            {error && (
              <div className="px-3 py-2 rounded-xl bg-[#f87171]/15 border border-[#f87171]/35 text-xs text-rose-200">
                {error}
              </div>
            )}

            <button
              type="submit"
              className="w-full min-h-[48px] rounded-xl bg-[#4ade80] hover:brightness-110 text-[#15161b] font-extrabold text-sm flex items-center justify-center gap-2 shadow-[0_0_24px_rgba(74,222,128,0.35)] transition-all active:scale-[0.98]"
            >
              <Rocket className="w-4 h-4" />
              <span>Deposit USDT &amp; Launch Pool</span>
            </button>
          </form>
        </motion.div>
      </div>
    </AnimatePresence>
  );
};
