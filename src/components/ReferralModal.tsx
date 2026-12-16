import React, { useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { X, Copy, Check, Share2, Users } from 'lucide-react';
import { REFERRAL_COMMISSION_PCT } from '../config/constants';
import { ReferralState } from '../types/territory';
import { formatUsdt } from '../utils/bondingCurve';

interface ReferralModalProps {
  isOpen: boolean;
  onClose: () => void;
  referral: ReferralState;
  onApplyReferrerCode: (code: string) => void;
  onSimulateReferredTrade: () => void;
}

export const ReferralModal: React.FC<ReferralModalProps> = ({
  isOpen,
  onClose,
  referral,
  onApplyReferrerCode,
  onSimulateReferredTrade,
}) => {
  const [copied, setCopied] = useState(false);
  const [refInput, setRefInput] = useState(referral.appliedReferrerCode ?? '');

  if (!isOpen) return null;

  const baseUrl =
    typeof window !== 'undefined' ? window.location.origin : 'https://territoryx.app';
  const shareUrl = `${baseUrl}/?ref=${referral.myCode}`;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(true);
    }
  };

  const handleApply = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = refInput.trim().toUpperCase();
    if (!cleaned || cleaned === referral.myCode) return;
    onApplyReferrerCode(cleaned);
  };

  return (
    <AnimatePresence>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Refer and Earn USDT"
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
          className="relative w-full max-w-md rounded-2xl bg-[#1a1b22] border border-[#2f3241] p-5 shadow-[0_24px_80px_rgba(0,0,0,0.85)] max-h-[90vh] overflow-y-auto"
        >
          <div className="flex items-start justify-between gap-3 mb-4">
            <div>
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-lg bg-[#4ade80]/15 border border-[#4ade80]/40 flex items-center justify-center">
                  <Share2 className="w-4 h-4 text-[#4ade80]" />
                </div>
                <h2 className="font-display text-lg font-bold text-white">
                  Refer &amp; Earn 0.5% USDT
                </h2>
              </div>
              <p className="text-xs text-slate-400 mt-1">
                Share your link to earn {(REFERRAL_COMMISSION_PCT * 100).toFixed(1)}% USDT commission from referred traders.
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close referral modal"
              className="min-h-[38px] min-w-[38px] rounded-xl bg-[#252732] hover:bg-[#2f3241] border border-[#323646] text-slate-300 flex items-center justify-center shrink-0 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="rounded-xl bg-[#15161b] border border-[#2a2c38] p-3.5 mb-4">
            <div className="text-xs text-slate-400 mb-1.5">Your Unique Referral Link</div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                readOnly
                value={shareUrl}
                className="flex-1 h-10 rounded-xl bg-[#1c1e26] border border-[#2a2c38] px-3 font-mono text-xs text-slate-200 focus:outline-none"
              />
              <button
                type="button"
                onClick={handleCopy}
                className="min-h-[40px] px-3.5 rounded-xl bg-[#4ade80] text-[#15161b] font-extrabold text-xs flex items-center gap-1.5 shrink-0 hover:brightness-110 transition-all"
              >
                {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2.5 mb-4 text-xs">
            <div className="rounded-xl bg-[#15161b] border border-[#2a2c38] p-3">
              <div className="text-slate-400">Traders</div>
              <div className="mt-1 font-mono font-bold text-white text-base tabular-nums">
                {referral.referredTradersCount}
              </div>
            </div>
            <div className="rounded-xl bg-[#15161b] border border-[#2a2c38] p-3">
              <div className="text-slate-400">Ref Volume</div>
              <div className="mt-1 font-mono font-bold text-slate-200 text-base tabular-nums">
                {formatUsdt(referral.referredVolumeUsdt, 0)}
              </div>
            </div>
            <div className="rounded-xl bg-[#15161b] border border-[#2a2c38] p-3">
              <div className="text-slate-400">0.5% Earned</div>
              <div className="mt-1 font-mono font-bold text-[#4ade80] text-base tabular-nums">
                {formatUsdt(referral.commissionEarnedUsdt)}
              </div>
            </div>
          </div>

          <div className="rounded-xl bg-[#15161b] border border-[#2a2c38] p-3.5 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-medium text-slate-200">
                <Users className="w-4 h-4 text-[#facc15]" />
                <span>Test Referred Commission</span>
              </div>
              <button
                type="button"
                onClick={onSimulateReferredTrade}
                className="min-h-[34px] px-3 rounded-lg bg-[#facc15]/15 hover:bg-[#facc15]/25 border border-[#facc15]/40 text-[#facc15] text-xs font-bold transition-colors"
              >
                Simulate $200 Ref Trade
              </button>
            </div>

            <form onSubmit={handleApply} className="pt-2.5 border-t border-[#2a2c38]">
              <label htmlFor="apply-ref-code" className="block text-[11px] text-slate-400 mb-1.5">
                {referral.appliedReferrerCode
                  ? `Active Referrer Code: ${referral.appliedReferrerCode}`
                  : 'Enter referral code to link your trades:'}
              </label>
              <div className="flex gap-2">
                <input
                  id="apply-ref-code"
                  type="text"
                  value={refInput}
                  onChange={(e) => setRefInput(e.target.value)}
                  placeholder="e.g., TERR88X"
                  className="flex-1 h-9 rounded-xl bg-[#1c1e26] border border-[#2a2c38] px-3 font-mono text-xs text-white uppercase focus:border-[#4ade80] focus:outline-none"
                />
                <button
                  type="submit"
                  className="min-h-[36px] px-3.5 rounded-xl bg-[#252732] hover:bg-[#2f3241] border border-[#323646] text-xs font-bold text-white transition-colors"
                >
                  Apply
                </button>
              </div>
            </form>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
};
