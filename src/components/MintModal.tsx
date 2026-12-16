import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  X,
  Flag,
  ShieldCheck,
  Wallet,
  Upload,
  Link2,
  Trash2,
  CheckCircle2,
  Droplets,
  ArrowRight,
} from 'lucide-react';
import {
  ADMIN_FEE_PCT,
  ADMIN_INITIAL_SHARE_PCT,
  BASE_FLOOR_PRICE_USDT,
  CREATOR_REWARD_PCT,
  EMPIRE_COLOR_PALETTE,
  MINT_FEE_USDT,
  TOTAL_PLOT_SUPPLY,
} from '../config/constants';
import { Plot, WalletState } from '../types/territory';
import { formatShares, formatUsdt, shortenAddress } from '../utils/bondingCurve';
import { EmpireAvatar } from './EmpireAvatar';
import { MiniSparkline } from './MiniSparkline';

interface MintModalProps {
  plot: Plot | null;
  plots: Plot[];
  unclaimedPlots: Plot[];
  onSelectPlotId: (plotId: string) => void;
  onClose: () => void;
  wallet: WalletState;
  adminWallet: string;
  onMintPlot: (
    plotId: string,
    name: string,
    ticker: string,
    color: string,
    logoUrl?: string,
    totalSupply?: number
  ) => boolean;
  onOpenWalletCreatedEmpires: () => void;
  onOpenCreatePoolForPlot: (plotId: string) => void;
  onOpenWalletModal: () => void;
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
  plot,
  plots,
  unclaimedPlots,
  onSelectPlotId,
  onClose,
  wallet,
  adminWallet,
  onMintPlot,
  onOpenWalletCreatedEmpires,
  onOpenCreatePoolForPlot,
  onOpenWalletModal,
}) => {
  const [step, setStep] = useState<1 | 2>(1);
  const [mintedPlotId, setMintedPlotId] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [ticker, setTicker] = useState('');
  const [totalSupplyStr, setTotalSupplyStr] = useState<string>(String(TOTAL_PLOT_SUPPLY));
  const [color, setColor] = useState(EMPIRE_COLOR_PALETTE[0].hex);
  const [logoUrl, setLogoUrl] = useState('');
  const [imageMode, setImageMode] = useState<'upload' | 'url'>('upload');
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setError(null);
  }, [plot?.id]);

  // Reset modal wizard whenever modal closes completely
  useEffect(() => {
    if (!plot) {
      setStep(1);
      setMintedPlotId(null);
      setTotalSupplyStr(String(TOTAL_PLOT_SUPPLY));
      setError(null);
    }
  }, [plot]);

  const activeMintedPlot = mintedPlotId
    ? plots.find((p) => p.id === mintedPlotId && p.claimed) ?? null
    : null;

  const isStep1Visible = step === 1 && plot && !plot.claimed;
  const isStep2Visible = step === 2 && activeMintedPlot !== null;

  if (!isStep1Visible && !isStep2Visible) return null;

  const handleCloseWizard = () => {
    setStep(1);
    setMintedPlotId(null);
    setError(null);
    onClose();
  };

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

  const handleStep1Submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!plot || plot.claimed) return;

    if (!wallet.connected) {
      onOpenWalletModal();
      return;
    }
    const cleanName = name.trim();
    const cleanTicker = ticker.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    const parsedSupply = Math.floor(Number(totalSupplyStr.replace(/,/g, '')) || 0);

    if (cleanName.length < 2 || cleanName.length > 24) {
      setError('Empire Name must be between 2 and 24 characters.');
      return;
    }
    if (cleanTicker.length < 2 || cleanTicker.length > 5) {
      setError('Ticker must be 2 to 5 alphanumeric characters.');
      return;
    }
    if (parsedSupply < 10_000 || parsedSupply > 1_000_000_000) {
      setError('Total Share Supply must be between 10,000 and 1,000,000,000 shares.');
      return;
    }
    if (wallet.usdtBalance < MINT_FEE_USDT) {
      setError(`Insufficient balance. Minting requires ${formatUsdt(MINT_FEE_USDT)} USDT.`);
      return;
    }

    const ok = onMintPlot(
      plot.id,
      cleanName,
      cleanTicker,
      color,
      logoUrl.trim() || undefined,
      parsedSupply
    );
    if (ok) {
      setMintedPlotId(plot.id);
      setStep(2);
      setName('');
      setTicker('');
      setTotalSupplyStr(String(TOTAL_PLOT_SUPPLY));
      setLogoUrl('');
    }
  };

  const previewName = name.trim() || 'Your Empire Name';
  const previewTicker =
    ticker.trim().toUpperCase().replace(/[^A-Z0-9]/g, '') || 'EMP';

  const previewPoints = [
    { timestamp: 1, price: 0.02, label: 'Mint' },
    { timestamp: 2, price: 0.024, label: 'T1' },
    { timestamp: 3, price: 0.028, label: 'T2' },
    { timestamp: 4, price: 0.035, label: 'Now' },
  ];

  const parsedSupplyPreview = Math.floor(Number(totalSupplyStr.replace(/,/g, '')) || 0);
  const effectiveSupply =
    parsedSupplyPreview >= 10_000 ? parsedSupplyPreview : TOTAL_PLOT_SUPPLY;
  const previewAdminShares = Math.round(effectiveSupply * ADMIN_INITIAL_SHARE_PCT);
  const previewCreatorShares = Math.max(0, effectiveSupply - previewAdminShares);

  const mintedTotalSupply = activeMintedPlot?.totalSupply || TOTAL_PLOT_SUPPLY;
  const mintedAdminShares =
    activeMintedPlot?.adminFreeShares ?? Math.round(mintedTotalSupply * ADMIN_INITIAL_SHARE_PCT);
  const mintedCreatorShares = Math.max(0, mintedTotalSupply - mintedAdminShares);

  return (
    <AnimatePresence>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Mint New Empire Modal"
        className="fixed inset-0 z-50 flex items-center justify-center p-4"
      >
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onClick={handleCloseWizard}
          className="absolute inset-0 bg-black/80 backdrop-blur-md"
        />

        <motion.div
          initial={{ opacity: 0, scale: 0.92, y: 10 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.94, y: 8 }}
          transition={{ type: 'spring', damping: 28, stiffness: 360 }}
          className="relative w-full max-w-md rounded-2xl bg-[#1a1b22] border border-[#2f3241] p-5 shadow-[0_24px_80px_rgba(0,0,0,0.85)] max-h-[90vh] overflow-y-auto"
        >
          {/* 2-Step Wizard Progress Header */}
          <div className="flex items-center gap-2 mb-3.5">
            <div
              className="flex-1 flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-[11px] font-bold bg-[#4ade80]/15 border-[#4ade80]/50 text-[#4ade80]"
            >
              {step === 2 ? (
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <span className="w-4 h-4 rounded-full bg-[#4ade80] text-[#15161b] font-mono text-[10px] font-extrabold flex items-center justify-center shrink-0">
                  1
                </span>
              )}
              <span className="truncate">Mint Empire (5 USDT)</span>
            </div>

            <div
              className={`flex-1 flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-[11px] font-bold ${
                step === 2
                  ? 'bg-[#facc15]/15 border-[#facc15]/50 text-[#facc15]'
                  : 'bg-[#15161b] border-[#2a2c38] text-slate-400'
              }`}
            >
              <span
                className={`w-4 h-4 rounded-full font-mono text-[10px] font-extrabold flex items-center justify-center shrink-0 ${
                  step === 2 ? 'bg-[#facc15] text-[#15161b]' : 'bg-[#252732] text-slate-400'
                }`}
              >
                2
              </span>
              <span className="truncate">Wallet Pool Launch</span>
            </div>
          </div>

          {/* STEP 1: MINT EMPIRE */}
          {step === 1 && plot && (
            <>
              <div className="flex items-start justify-between gap-3 mb-4">
                <div>
                  <div className="flex items-center gap-2">
                    <Flag className="w-4 h-4 text-[#4ade80]" />
                    <h2 className="font-display text-lg font-bold text-white">
                      Mint New Empire ({plot.coord})
                    </h2>
                  </div>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Upload your logo, set your Total Share Supply, and pay {formatUsdt(MINT_FEE_USDT)} USDT to receive 98% shares in your wallet.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleCloseWizard}
                  aria-label="Close mint modal"
                  className="min-h-[38px] min-w-[38px] rounded-xl bg-[#252732] hover:bg-[#2f3241] border border-[#323646] text-slate-300 flex items-center justify-center shrink-0 transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleStep1Submit} className="flex flex-col gap-3.5">
                {/* Live Field Card Preview */}
                <div>
                  <div className="text-[11px] font-mono uppercase tracking-wider text-[#4ade80] mb-1.5">
                    Live Field Preview
                  </div>
                  <div
                    className="rounded-xl bg-[#15161b] border p-3 flex flex-col gap-2"
                    style={{
                      borderColor: `${color}88`,
                      boxShadow: `0 0 20px ${color}25`,
                    }}
                  >
                    <div className="flex items-center justify-between gap-2">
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
                          <div className="font-mono text-[11px] text-slate-300">
                            ${previewTicker} · Tile {plot.coord}
                          </div>
                        </div>
                      </div>
                      <span className="px-2 py-0.5 rounded bg-[#4ade80]/20 border border-[#4ade80]/40 font-mono text-[10px] font-bold text-[#4ade80] shrink-0">
                        NEW
                      </span>
                    </div>
                    <div className="rounded-lg bg-[#1c1e26] border border-[#2a2c38] px-2 py-1">
                      <MiniSparkline id="mint-preview" points={previewPoints} isPumping={true} />
                    </div>
                    <div className="flex items-center justify-between font-mono text-[11px] text-slate-300">
                      <span>
                        Floor <strong className="text-white">${BASE_FLOOR_PRICE_USDT} USDT</strong>
                      </span>
                      <span>
                        Supply <strong className="text-[#4ade80]">{formatShares(effectiveSupply)}</strong>
                      </span>
                    </div>
                  </div>
                </div>

                {unclaimedPlots.length > 0 && (
                  <div>
                    <label
                      htmlFor="mint-coord-select"
                      className="block text-xs font-medium text-slate-300 mb-1"
                    >
                      Target Field Coordinate
                    </label>
                    <select
                      id="mint-coord-select"
                      value={plot.id}
                      onChange={(e) => onSelectPlotId(e.target.value)}
                      className="w-full h-10 rounded-xl bg-[#15161b] border border-[#2a2c38] focus:border-[#4ade80] focus:outline-none px-3 font-mono text-xs text-white"
                    >
                      {unclaimedPlots.map((up) => (
                        <option key={up.id} value={up.id} className="bg-[#15161b]">
                          Tile {up.coord} (Row {up.row + 1}, Col {up.col + 1})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {/* Upload Empire Logo / Image Box */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-xs font-medium text-slate-300">
                      Upload Empire Logo / Image
                    </span>
                    <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[#15161b] border border-[#2a2c38]">
                      <button
                        type="button"
                        onClick={() => setImageMode('upload')}
                        className={`px-2 py-0.5 rounded text-[10px] font-bold transition-colors ${
                          imageMode === 'upload'
                            ? 'bg-[#4ade80] text-[#15161b]'
                            : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        Gallery File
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
                        className="flex-1 min-h-[46px] px-3 rounded-xl border border-dashed border-[#4ade80]/50 bg-[#4ade80]/5 hover:bg-[#4ade80]/10 text-xs font-medium text-slate-200 flex items-center justify-center gap-2 transition-colors"
                      >
                        <Upload className="w-4 h-4 text-[#4ade80] shrink-0" />
                        <span>
                          {logoUrl.startsWith('data:')
                            ? 'Logo Uploaded · Tap to Change'
                            : 'Choose Logo from Gallery / Files'}
                        </span>
                      </button>
                      {logoUrl && (
                        <button
                          type="button"
                          onClick={() => setLogoUrl('')}
                          aria-label="Remove uploaded logo"
                          className="min-h-[46px] min-w-[46px] rounded-xl bg-[#252732] hover:bg-[#f87171]/20 border border-[#323646] text-slate-300 hover:text-[#f87171] flex items-center justify-center shrink-0"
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
                          placeholder="https://example.com/empire-logo.png"
                          className="w-full h-11 rounded-xl bg-[#15161b] border border-[#2a2c38] focus:border-[#4ade80] focus:outline-none pl-9 pr-3 text-xs text-white"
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

                <div className="grid grid-cols-1 sm:grid-cols-[1fr_110px] gap-2.5">
                  <div>
                    <label htmlFor="empire-name" className="block text-xs font-medium text-slate-300 mb-1">
                      Empire Name
                    </label>
                    <input
                      id="empire-name"
                      type="text"
                      maxLength={24}
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="e.g., Cyber Mumbai"
                      className="w-full h-11 rounded-xl bg-[#15161b] border border-[#2a2c38] focus:border-[#4ade80] focus:outline-none px-3 text-sm text-white"
                    />
                  </div>

                  <div>
                    <label htmlFor="empire-ticker" className="block text-xs font-medium text-slate-300 mb-1">
                      Ticker
                    </label>
                    <input
                      id="empire-ticker"
                      type="text"
                      maxLength={5}
                      value={ticker}
                      onChange={(e) => setTicker(e.target.value.toUpperCase())}
                      placeholder="MUMB"
                      className="w-full h-11 rounded-xl bg-[#15161b] border border-[#2a2c38] focus:border-[#4ade80] focus:outline-none px-3 font-mono text-sm text-white uppercase"
                    />
                  </div>
                </div>

                {/* Custom Total Share Supply Selector */}
                <div className="rounded-xl bg-[#15161b] border border-[#2a2c38] p-3 flex flex-col gap-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="total-share-supply"
                      className="text-xs font-semibold text-slate-200"
                    >
                      Total Share Supply
                    </label>
                    <span className="font-mono text-[10px] text-slate-400">
                      Min 10K · Max 1B
                    </span>
                  </div>

                  <div className="relative">
                    <input
                      id="total-share-supply"
                      type="number"
                      min={10000}
                      max={1000000000}
                      step={1000}
                      value={totalSupplyStr}
                      onChange={(e) => setTotalSupplyStr(e.target.value)}
                      placeholder="1000000"
                      className="w-full h-11 rounded-xl bg-[#1c1e26] border border-[#2a2c38] focus:border-[#4ade80] focus:outline-none px-3.5 pr-20 font-mono text-sm font-bold text-white tabular-nums"
                    />
                    <span className="absolute right-3.5 top-1/2 -translate-y-1/2 font-mono text-[11px] font-bold text-[#4ade80]">
                      SHARES
                    </span>
                  </div>

                  <div className="grid grid-cols-4 gap-1.5">
                    {[
                      { label: '100K', value: 100_000 },
                      { label: '1M', value: 1_000_000 },
                      { label: '10M', value: 10_000_000 },
                      { label: '100M', value: 100_000_000 },
                    ].map((preset) => {
                      const isActive = parsedSupplyPreview === preset.value;
                      return (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() => setTotalSupplyStr(String(preset.value))}
                          className={`min-h-[36px] rounded-lg font-mono text-xs font-bold border transition-all active:scale-95 ${
                            isActive
                              ? 'bg-[#4ade80] border-[#4ade80] text-[#15161b]'
                              : 'bg-[#1c1e26] hover:bg-[#252834] border-[#2a2c38] text-slate-200'
                          }`}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>

                  {/* Live Dynamic Breakdown: 2% Admin Allocation vs 98% Creator Allocation */}
                  <div className="grid grid-cols-2 gap-2 pt-1 font-mono text-[11px]">
                    <div className="rounded-lg bg-[#1c1e26] border border-[#facc15]/30 p-2">
                      <div className="text-[10px] text-[#facc15] font-bold">
                        2% Admin Allocation
                      </div>
                      <div className="text-white font-extrabold mt-0.5 tabular-nums">
                        {formatShares(previewAdminShares)}
                      </div>
                      <div className="text-[9px] text-slate-400 truncate mt-0.5">
                        {shortenAddress(adminWallet)}
                      </div>
                    </div>

                    <div className="rounded-lg bg-[#1c1e26] border border-[#4ade80]/30 p-2">
                      <div className="text-[10px] text-[#4ade80] font-bold">
                        98% Creator Allocation
                      </div>
                      <div className="text-white font-extrabold mt-0.5 tabular-nums">
                        {formatShares(previewCreatorShares)}
                      </div>
                      <div className="text-[9px] text-slate-400 truncate mt-0.5">
                        Deposited to Your Wallet
                      </div>
                    </div>
                  </div>
                </div>

                <div>
                  <span className="block text-xs font-medium text-slate-300 mb-1.5">
                    Faction Neon Border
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
                          boxShadow: color === swatch.hex ? `0 0 14px ${swatch.hex}` : undefined,
                        }}
                        className={`h-8 rounded-xl transition-transform ${
                          color === swatch.hex
                            ? 'ring-2 ring-white scale-105'
                            : 'opacity-70 hover:opacity-100'
                        }`}
                      />
                    ))}
                  </div>
                </div>

                <div className="rounded-xl bg-[#15161b] border border-[#2a2c38] p-3 flex flex-col gap-1.5 text-xs">
                  <div className="flex items-center gap-1.5 font-semibold text-[#facc15]">
                    <ShieldCheck className="w-4 h-4 shrink-0" />
                    <span>Locked Admin Fee &amp; Supply Rules</span>
                  </div>
                  <div className="flex justify-between gap-2 text-slate-300">
                    <span>1. Mint Fee</span>
                    <span className="font-mono font-semibold text-white">
                      {formatUsdt(MINT_FEE_USDT)} USDT → Admin
                    </span>
                  </div>
                  <div className="flex justify-between gap-2 text-slate-300">
                    <span>2. Initial Supply (2%)</span>
                    <span className="font-mono font-semibold text-white tabular-nums">
                      {formatShares(previewAdminShares)} / {formatShares(effectiveSupply)}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2 text-slate-300">
                    <span>3. Trade Fee (1.0%)</span>
                    <span className="font-mono font-semibold text-white">
                      {(ADMIN_FEE_PCT * 100).toFixed(1)}% Admin + {(CREATOR_REWARD_PCT * 100).toFixed(1)}% Creator
                    </span>
                  </div>
                  <div className="pt-1 border-t border-[#2a2c38] text-[11px] text-slate-400 truncate">
                    Routed to <span className="font-mono text-[#4ade80]">{shortenAddress(adminWallet)}</span>
                  </div>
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
                  {!wallet.connected ? (
                    <>
                      <Wallet className="w-4 h-4" />
                      <span>Log in to Mint Empire</span>
                    </>
                  ) : (
                    <span>Mint Empire ({formatUsdt(MINT_FEE_USDT)} USDT)</span>
                  )}
                </button>
              </form>
            </>
          )}

          {/* STEP 2: 98% SHARES DEPOSITED INTO CREATOR IN-BUILT WALLET */}
          {step === 2 && activeMintedPlot && (
            <div className="flex flex-col gap-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-[#4ade80]" />
                    <h2 className="font-display text-lg font-bold text-white">
                      Empire Minted — Shares Deposited!
                    </h2>
                  </div>
                  <p className="text-xs text-slate-400 mt-0.5">
                    5.00 USDT routed to Admin. All 98% Creator Shares are now inside your In-Built Wallet under <strong className="text-white">Created Empires</strong>.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleCloseWizard}
                  aria-label="Close mint confirmation"
                  className="min-h-[38px] min-w-[38px] rounded-xl bg-[#252732] hover:bg-[#2f3241] border border-[#323646] text-slate-300 flex items-center justify-center shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Minted Empire Banner */}
              <div
                className="rounded-xl bg-[#15161b] border p-3.5 flex items-center justify-between gap-3"
                style={{
                  borderColor: `${activeMintedPlot.color}88`,
                  boxShadow: `0 0 22px ${activeMintedPlot.color}25`,
                }}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <EmpireAvatar
                    name={activeMintedPlot.empireName}
                    ticker={activeMintedPlot.ticker}
                    color={activeMintedPlot.color}
                    logoUrl={activeMintedPlot.logoUrl}
                    iconId={activeMintedPlot.iconId}
                    size="md"
                    shape="square"
                  />
                  <div className="min-w-0">
                    <div className="font-display font-bold text-sm text-white truncate">
                      {activeMintedPlot.empireName}
                    </div>
                    <div className="font-mono text-[11px] text-slate-300">
                      ${activeMintedPlot.ticker} · Tile {activeMintedPlot.coord}
                    </div>
                  </div>
                </div>
                <span className="px-2.5 py-1 rounded bg-[#facc15]/20 border border-[#facc15]/40 font-mono text-[10px] font-bold text-[#facc15] shrink-0">
                  UNLISTED — Needs Pool
                </span>
              </div>

              {/* Supply Deposit Receipt */}
              <div className="rounded-xl bg-[#15161b] border border-[#2a2c38] p-4 flex flex-col gap-3 font-mono text-xs">
                <div className="flex items-center justify-between text-slate-300">
                  <span>Total Supply</span>
                  <span className="font-bold text-white tabular-nums">
                    {formatShares(mintedTotalSupply)} ${activeMintedPlot.ticker}
                  </span>
                </div>
                <div className="flex items-center justify-between text-slate-300">
                  <span>Deposited to Your Wallet (98%)</span>
                  <span className="font-extrabold text-[#4ade80] tabular-nums">
                    +{formatShares(mintedCreatorShares)} ${activeMintedPlot.ticker}
                  </span>
                </div>
                <div className="flex items-center justify-between text-slate-300">
                  <span>Admin Reserve (2%)</span>
                  <span className="font-bold text-[#facc15] tabular-nums">
                    {formatShares(mintedAdminShares)} → {shortenAddress(adminWallet)}
                  </span>
                </div>
                <div className="pt-2 border-t border-[#2a2c38] text-[11px] text-slate-400 font-sans">
                  Next step: Open <strong className="text-white">Created Empires</strong> in your wallet and click <strong className="text-[#4ade80]">Create Liquidity Pool</strong> to deposit USDT and launch on the live Arena feed.
                </div>
              </div>

              <div className="flex flex-col gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const targetId = activeMintedPlot.id;
                    setStep(1);
                    setMintedPlotId(null);
                    onClose();
                    onOpenCreatePoolForPlot(targetId);
                  }}
                  className="w-full min-h-[48px] rounded-xl bg-[#4ade80] hover:brightness-110 text-[#15161b] font-extrabold text-sm flex items-center justify-center gap-2 shadow-[0_0_24px_rgba(74,222,128,0.35)] transition-all active:scale-[0.98]"
                >
                  <Droplets className="w-4 h-4" />
                  <span>Create Liquidity Pool Now</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setStep(1);
                    setMintedPlotId(null);
                    onClose();
                    onOpenWalletCreatedEmpires();
                  }}
                  className="w-full min-h-[42px] rounded-xl bg-[#252732] hover:bg-[#2f3241] border border-[#323646] text-xs font-bold text-white flex items-center justify-center gap-1.5 transition-colors"
                >
                  <Wallet className="w-3.5 h-3.5 text-[#facc15]" />
                  <span>Open Wallet (Created Empires)</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </motion.div>
      </div>
    </AnimatePresence>
  );
};
