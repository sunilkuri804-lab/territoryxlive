import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  X,
  Rocket,
  ShieldCheck,
  Wallet,
  Upload,
  Link2,
  Trash2,
  Loader2,
} from 'lucide-react';
import {
  BASE_FLOOR_PRICE_USDT,
  BONDING_CURVE_CAP_SHARES,
  CREATOR_REWARD_PCT,
  EMPIRE_COLOR_PALETTE,
  isSafeImageUrl,
  MIN_SOL_FOR_GAS,
  TOTAL_PLOT_SUPPLY,
} from '../config/constants';
import { WalletState } from '../types/territory';
import {
  calculateBuyQuote,
  formatSharePrice,
  formatShares,
  formatUsdt,
} from '../utils/bondingCurve';
import { EmpireAvatar } from './EmpireAvatar';
import { ContractVerifiedBadge } from './ContractVerifiedBadge';

interface MintModalProps {
  isOpen: boolean;
  onClose: () => void;
  wallet: WalletState;
  solUsdPrice: number | null;
  adminWallet: string;
  targetPlot?: { coord: string; row: number; col: number } | null;
  onCreateCoin: (params: {
    name: string;
    ticker: string;
    color: string;
    logoUrl?: string;
    initialBuyUsdt: number;
    targetPlot?: { coord: string; row: number; col: number } | null;
  }) => Promise<{ ok: boolean; txSignature?: string; error?: string }>;
  onOpenWalletModal: () => void;
  onOpenDepositModal: () => void;
}

function resizeImageFileToDataUrl(file: File, maxSize = 192): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file.'));
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = maxSize;
        canvas.height = maxSize;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result));
          return;
        }
        const minSide = Math.min(img.width, img.height);
        const sx = (img.width - minSide) / 2;
        const sy = (img.height - minSide) / 2;
        ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, maxSize, maxSize);
        resolve(canvas.toDataURL('image/webp', 0.85));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export const MintModal: React.FC<MintModalProps> = ({
  isOpen,
  onClose,
  wallet,
  solUsdPrice,
  adminWallet: _adminWallet,
  targetPlot,
  onCreateCoin,
  onOpenWalletModal,
  onOpenDepositModal,
}) => {
  const [name, setName] = useState('');
  const [ticker, setTicker] = useState('');
  const [initialBuyStr, setInitialBuyStr] = useState('0');
  const [color, setColor] = useState(EMPIRE_COLOR_PALETTE[0].hex);
  const [logoUrl, setLogoUrl] = useState('');
  const [imageMode, setImageMode] = useState<'upload' | 'url'>('upload');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) {
      setError(null);
      setIsSubmitting(false);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const solBalance = wallet.solBalance ?? 0;
  const hasLiveSolPrice = Boolean(solUsdPrice && solUsdPrice > 0);
  const solUsdValue = hasLiveSolPrice ? solBalance * (solUsdPrice as number) : 0;
  const parsedInitialBuy = Math.max(0, parseFloat(initialBuyStr) || 0);
  const requiredSolForBuy =
    hasLiveSolPrice && parsedInitialBuy > 0
      ? parsedInitialBuy / (solUsdPrice as number)
      : 0;
  const requiredSolTotal =
    parsedInitialBuy > 0 ? requiredSolForBuy + MIN_SOL_FOR_GAS : 0;
  const hasInsufficientSol =
    parsedInitialBuy > 0 &&
    (solBalance < MIN_SOL_FOR_GAS ||
      (hasLiveSolPrice &&
        (parsedInitialBuy > solUsdValue || solBalance < requiredSolTotal)));

  const previewQuote = calculateBuyQuote(
    parsedInitialBuy,
    0,
    false,
    BONDING_CURVE_CAP_SHARES,
    BASE_FLOOR_PRICE_USDT
  );

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setError(null);
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('Please select a valid image file (PNG, JPG, WEBP, or GIF).');
      return;
    }
    try {
      const dataUrl = await resizeImageFileToDataUrl(file);
      setLogoUrl(dataUrl);
    } catch {
      setError('Could not process that image. Try another photo or paste an image URL.');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setError(null);

    if (!wallet.connected) {
      onOpenWalletModal();
      return;
    }

    const cleanName = name.trim();
    const cleanTicker = ticker.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');

    if (cleanName.length < 2 || cleanName.length > 24) {
      setError('Empire Name must be between 2 and 24 characters.');
      return;
    }
    if (cleanTicker.length < 2 || cleanTicker.length > 6) {
      setError('Ticker must be 2 to 6 alphanumeric characters.');
      return;
    }
    const cleanLogoUrl = logoUrl.trim();
    if (cleanLogoUrl && !isSafeImageUrl(cleanLogoUrl)) {
      setError('Logo URL must use https://, http://, or an uploaded image.');
      return;
    }
    if (parsedInitialBuy > 0) {
      if (solBalance < MIN_SOL_FOR_GAS) {
        setError(
          `At least ${MIN_SOL_FOR_GAS} SOL is required for Solana gas fees (current: ${solBalance.toFixed(
            4
          )} SOL).`
        );
        return;
      }
      if (hasLiveSolPrice && (parsedInitialBuy > solUsdValue || solBalance < requiredSolTotal)) {
        setError(
          `Insufficient SOL balance (${formatUsdt(solUsdValue)} / ${solBalance.toFixed(
            4
          )} SOL available; need ~${requiredSolTotal.toFixed(4)} SOL incl. gas).`
        );
        return;
      }
    }

    setIsSubmitting(true);
    const res = await onCreateCoin({
      name: cleanName,
      ticker: cleanTicker,
      color,
      logoUrl: cleanLogoUrl || undefined,
      initialBuyUsdt: parsedInitialBuy,
      targetPlot: targetPlot ?? null,
    });
    setIsSubmitting(false);

    if (!res.ok) {
      setError(res.error || 'Failed to launch Empire.');
      return;
    }

    setName('');
    setTicker('');
    setInitialBuyStr('0');
    setLogoUrl('');
    onClose();
  };

  const previewName = name.trim() || 'Your Empire Name';
  const previewTicker =
    ticker.trim().toUpperCase().replace(/[^A-Z0-9]/g, '') || 'EMPIRE';

  return (
    <AnimatePresence>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Create Empire"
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
          className="relative w-full max-w-md rounded-3xl bg-[#0a0b0e] border border-white/[0.12] p-5 shadow-[0_24px_80px_rgba(0,0,0,0.92)] max-h-[92vh] overflow-y-auto"
        >
          <div className="flex items-start justify-between gap-3 mb-4">
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <Rocket className="w-4 h-4 text-[#4ade80]" />
                <h2 className="font-display text-lg font-bold text-white">
                  + Create Empire
                </h2>
                <span className="px-2 py-0.5 rounded bg-[#4ade80]/15 border border-[#4ade80]/40 font-mono text-[10px] font-extrabold text-[#4ade80]">
                  $0 LAUNCH
                </span>
                {targetPlot && (
                  <span className="px-2 py-0.5 rounded bg-[#facc15]/15 border border-[#facc15]/40 font-mono text-[10px] font-extrabold text-[#facc15]">
                    PLOT {targetPlot.coord}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                Instant 1,000,000,000 shares on an automatic Bonding Curve · 0.3% Creator Reward on every trade.
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close create empire modal"
              className="min-h-[38px] min-w-[38px] rounded-xl bg-[#252732] hover:bg-[#2f3241] border border-[#323646] text-slate-300 flex items-center justify-center shrink-0 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="mb-3.5 flex flex-col gap-2">
            <ContractVerifiedBadge compact />
            <p className="font-mono text-[10px] text-slate-400">
              Creates your on-chain Empire Bonding Curve directly with your built-in Privy Wallet (no SPL token or external wallet popup).
            </p>
          </div>

          <form onSubmit={handleSubmit} className="flex flex-col gap-3.5">
            {/* Live Preview */}
            <div
              className="rounded-xl bg-[#15161b] border p-3 flex items-center justify-between gap-3"
              style={{
                borderColor: `${color}77`,
              }}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <EmpireAvatar
                  name={previewName}
                  ticker={previewTicker}
                  color={color}
                  logoUrl={logoUrl}
                  size="md"
                  shape="square"
                />
                <div className="min-w-0">
                  <div className="font-display font-bold text-sm text-white truncate">
                    {previewName}
                  </div>
                  <div className="font-mono text-[11px] text-slate-400">
                    ${previewTicker} · 1B Fixed Supply
                  </div>
                </div>
              </div>
              <div className="text-right font-mono text-[11px] shrink-0">
                <div className="text-[#4ade80] font-bold">
                  {formatSharePrice(previewQuote.newPrice)}
                </div>
                <div className="text-slate-400">
                  MC {formatUsdt(previewQuote.newPrice * TOTAL_PLOT_SUPPLY, 0)}
                </div>
              </div>
            </div>

            {/* Empire Name & Ticker */}
            <div className="grid grid-cols-1 sm:grid-cols-[1fr_115px] gap-2.5">
              <div>
                <label htmlFor="coin-name" className="block text-xs font-medium text-slate-300 mb-1">
                  Empire Name
                </label>
                <input
                  id="coin-name"
                  type="text"
                  maxLength={24}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g., Cyber Citadel"
                  className="w-full h-11 rounded-xl bg-[#000000] border border-white/[0.08] focus:border-[#4ade80] focus:outline-none px-3 text-sm text-white"
                />
              </div>

              <div>
                <label htmlFor="coin-ticker" className="block text-xs font-medium text-slate-300 mb-1">
                  Ticker
                </label>
                <input
                  id="coin-ticker"
                  type="text"
                  maxLength={6}
                  value={ticker}
                  onChange={(e) => setTicker(e.target.value.toUpperCase())}
                  placeholder="NOVA"
                  className="w-full h-11 rounded-xl bg-[#000000] border border-white/[0.08] focus:border-[#4ade80] focus:outline-none px-3 font-mono text-sm text-white uppercase"
                />
              </div>
            </div>

            {/* Custom Logo Upload / URL */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-xs font-medium text-slate-300">
                  Custom Logo
                </span>
                <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[#000000] border border-white/[0.08]">
                  <button
                    type="button"
                    onClick={() => setImageMode('upload')}
                    className={`px-2 py-0.5 rounded text-[10px] font-bold transition-colors ${
                      imageMode === 'upload'
                        ? 'bg-[#4ade80] text-[#15161b]'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    Upload File
                  </button>
                  <button
                    type="button"
                    onClick={() => setImageMode('url')}
                    className={`px-2 py-0.5 rounded text-[10px] font-bold transition-colors ${
                      imageMode === 'url'
                        ? 'bg-[#4ade80] text-[#15161b]'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    Image URL
                  </button>
                </div>
              </div>

              {imageMode === 'upload' ? (
                <div className="flex items-center gap-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="flex-1 min-h-[44px] px-3 rounded-xl border border-dashed border-[#4ade80]/50 bg-[#4ade80]/5 hover:bg-[#4ade80]/10 text-xs font-medium text-slate-200 flex items-center justify-center gap-2 transition-colors"
                  >
                    <Upload className="w-4 h-4 text-[#4ade80] shrink-0" />
                    <span>
                      {logoUrl.startsWith('data:')
                        ? 'Logo Selected · Tap to Change'
                        : 'Upload Empire Logo'}
                    </span>
                  </button>
                  {logoUrl && (
                    <button
                      type="button"
                      onClick={() => setLogoUrl('')}
                      aria-label="Remove uploaded logo"
                      className="min-h-[44px] min-w-[44px] rounded-xl bg-[#252732] hover:bg-[#f87171]/20 border border-[#323646] text-slate-300 flex items-center justify-center shrink-0"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              ) : (
                <div className="relative flex items-center gap-2">
                  <div className="relative flex-1">
                    <Link2 className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="url"
                      value={logoUrl}
                      onChange={(e) => setLogoUrl(e.target.value)}
                      placeholder="https://example.com/logo.png"
                      className="w-full h-11 rounded-xl bg-[#000000] border border-white/[0.08] focus:border-[#4ade80] focus:outline-none pl-9 pr-3 text-xs text-white"
                    />
                  </div>
                  {logoUrl && (
                    <button
                      type="button"
                      onClick={() => setLogoUrl('')}
                      aria-label="Clear logo URL"
                      className="min-h-[44px] min-w-[44px] rounded-xl bg-[#252732] hover:bg-[#f87171]/20 border border-[#323646] text-slate-300 flex items-center justify-center shrink-0"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Optional Initial Buy (Paid directly in Native SOL) */}
            <div className="rounded-xl bg-[#000000] border border-white/[0.08] p-3.5 flex flex-col gap-2.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="initial-buy-usd"
                  className="text-xs font-semibold text-white"
                >
                  Choose how much you want to buy first
                </label>
                <span className="font-mono text-[10px] text-slate-400 shrink-0">
                  Optional
                </span>
              </div>

              <div className="relative">
                <input
                  id="initial-buy-usd"
                  type="number"
                  min="0"
                  step="any"
                  value={initialBuyStr}
                  onChange={(e) => setInitialBuyStr(e.target.value)}
                  placeholder="0"
                  className="w-full h-11 rounded-xl bg-[#1c1e26] border border-[#2a2c38] focus:border-[#4ade80] focus:outline-none px-3.5 pr-16 font-mono text-sm font-bold text-white tabular-nums"
                />
                <span className="absolute right-3.5 top-1/2 -translate-y-1/2 font-mono text-xs font-bold text-[#4ade80]">
                  USD
                </span>
              </div>

              {parsedInitialBuy > 0 && hasLiveSolPrice && (
                <div className="flex items-center justify-between font-mono text-[10px] text-slate-400">
                  <span>1 SOL ≈ {formatUsdt(solUsdPrice as number)}</span>
                  <span className="text-sky-300 font-bold tabular-nums">
                    ≈ {requiredSolForBuy.toFixed(4)} SOL
                  </span>
                </div>
              )}

              <div className="grid grid-cols-5 gap-1.5">
                {[0, 1, 5, 10, 20].map((amt) => {
                  const isActive = parsedInitialBuy === amt;
                  return (
                    <button
                      key={amt}
                      type="button"
                      onClick={() => setInitialBuyStr(String(amt))}
                      className={`min-h-[34px] rounded-lg font-mono text-[11px] font-bold border transition-all active:scale-95 ${
                        isActive
                          ? 'bg-[#4ade80] border-[#4ade80] text-[#15161b]'
                          : 'bg-[#1c1e26] hover:bg-[#252834] border-[#2a2c38] text-slate-200'
                      }`}
                    >
                      {amt === 0 ? 'Free' : `$${amt}`}
                    </button>
                  );
                })}
              </div>

              <div className="pt-1 border-t border-[#2a2c38] flex items-center justify-between gap-2 font-mono text-[11px]">
                <span className="text-slate-400 truncate">
                  Wallet:{' '}
                  <strong className="text-white tabular-nums">
                    {hasLiveSolPrice ? formatUsdt(solUsdValue) : '--'}
                  </strong>{' '}
                  <span className="text-slate-300 tabular-nums">
                    ({solBalance.toFixed(4)} SOL)
                  </span>
                  {wallet.connected && hasInsufficientSol && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenDepositModal();
                      }}
                      className="ml-2 text-[#4ade80] underline font-bold"
                    >
                      + Deposit
                    </button>
                  )}
                </span>
                <span className="text-[#4ade80] font-bold tabular-nums shrink-0">
                  {parsedInitialBuy > 0
                    ? `Est. +${formatShares(previewQuote.sharesReceived)} $${previewTicker}`
                    : '0 shares bought'}
                </span>
              </div>
            </div>

            {/* Accent Color */}
            <div>
              <span className="block text-xs font-medium text-slate-300 mb-1.5">
                Card Highlight
              </span>
              <div className="grid grid-cols-8 gap-2">
                {EMPIRE_COLOR_PALETTE.map((swatch) => (
                  <button
                    key={swatch.hex}
                    type="button"
                    onClick={() => setColor(swatch.hex)}
                    aria-label={swatch.name}
                    style={{
                      backgroundColor: swatch.hex,
                      boxShadow: color === swatch.hex ? `0 0 12px ${swatch.hex}` : undefined,
                    }}
                    className={`h-7 rounded-lg transition-transform ${
                      color === swatch.hex
                        ? 'ring-2 ring-white scale-105'
                        : 'opacity-70 hover:opacity-100'
                    }`}
                  />
                ))}
              </div>
            </div>

            {/* Transparent Protocol Rules */}
            <div className="rounded-xl bg-[#000000] border border-white/[0.08] p-3 flex flex-col gap-1 text-[11px] font-mono text-slate-300">
              <div className="flex items-center gap-1.5 font-sans font-semibold text-[#4ade80]">
                <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                <span>Automatic Bonding Curve Rules</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Fixed Supply</span>
                <span className="text-white font-bold">1,000,000,000 ${previewTicker}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Bonding Curve</span>
                <span className="text-[#4ade80] font-bold">98% Curve · 0.3% Creator Rewards</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Launch Cost</span>
                <span className="text-[#4ade80] font-bold">$0.00 (Devnet gas only)</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Creator Reward</span>
                <span className="text-[#facc15] font-bold">
                  {(CREATOR_REWARD_PCT * 100).toFixed(1)}% Creator Reward on every trade
                </span>
              </div>
            </div>

            {error && (
              <div className="px-3 py-2 rounded-xl bg-[#f87171]/15 border border-[#f87171]/35 text-[11px] font-mono text-rose-200 whitespace-pre-wrap break-words max-h-40 overflow-y-auto">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={isSubmitting}
              className={`w-full min-h-[48px] rounded-xl font-extrabold text-sm flex items-center justify-center gap-2 transition-all ${
                isSubmitting
                  ? 'bg-[#4ade80]/60 text-[#15161b] cursor-wait'
                  : 'bg-[#4ade80] hover:brightness-110 text-[#15161b] shadow-[0_0_24px_rgba(74,222,128,0.35)] active:scale-[0.98]'
              }`}
            >
              {!wallet.connected ? (
                <>
                  <Wallet className="w-4 h-4" />
                  <span>Log in to Create Empire</span>
                </>
              ) : isSubmitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>
                    {parsedInitialBuy > 0 ? 'Confirming Buy on Solana...' : 'Launching Empire...'}
                  </span>
                </>
              ) : (
                <span>
                  {parsedInitialBuy > 0
                    ? `Launch & Buy ${formatUsdt(parsedInitialBuy)}${
                        hasLiveSolPrice ? ` (~${requiredSolForBuy.toFixed(4)} SOL)` : ''
                      }`
                    : 'Launch Empire ($0 Free)'}
                </span>
              )}
            </button>
          </form>
        </motion.div>
      </div>
    </AnimatePresence>
  );
};
