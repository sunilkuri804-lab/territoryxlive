import React from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { X, Rocket } from 'lucide-react';
import { GRADUATION_MC_USDT } from '../config/constants';
import { formatCompactUsdt } from '../utils/bondingCurve';

interface HowItWorksModalProps {
  isOpen: boolean;
  onClose: () => void;
  onStartNewCoin: () => void;
}

export const HowItWorksModal: React.FC<HowItWorksModalProps> = ({
  isOpen,
  onClose,
  onStartNewCoin,
}) => {
  if (!isOpen) return null;

  return (
    <AnimatePresence>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="How TerritoryX Works"
        className="fixed inset-0 z-50 flex items-center justify-center p-4"
      >
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          className="absolute inset-0 bg-black/80 backdrop-blur-md"
        />

        <motion.div
          initial={{ opacity: 0, scale: 0.94, y: 10 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 8 }}
          transition={{ duration: 0.18 }}
          className="relative w-full max-w-md rounded-3xl bg-[#0a0b0e] border border-white/[0.12] p-6 shadow-[0_24px_80px_rgba(0,0,0,0.92)] flex flex-col gap-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-extrabold text-white">
              how it works
            </h2>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close modal"
              className="min-h-[36px] min-w-[36px] rounded-full bg-[#111216] hover:bg-[#1a1c22] border border-white/[0.1] text-slate-300 flex items-center justify-center"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
            TerritoryX prevents rugs by ensuring every Empire launches fairly with{' '}
            <strong className="text-white">1,000,000,000 fixed supply</strong> (80% automatic bonding curve + 20% Admin allocation),{' '}
            <strong className="text-[#4ade80]">$0 creation fee</strong>, and automatic placement on the 10x10 Field.
          </p>

          <ol className="flex flex-col gap-3 text-xs sm:text-sm text-slate-200 font-mono">
            <li className="rounded-2xl bg-[#000000] border border-white/[0.08] p-3">
              <span className="text-[#4ade80] font-bold">step 1:</span> pick an Empire in the Arena or on the 10x10 Field, or click{' '}
              <span className="text-white font-bold">[+ Create Empire]</span> to launch for $0.
            </li>
            <li className="rounded-2xl bg-[#000000] border border-white/[0.08] p-3">
              <span className="text-[#4ade80] font-bold">step 2:</span> buy &amp; sell Shares anytime on the bonding curve with SPL-USDT (1% fee: 0.3% Creator Reward on every trade + 0.7% Admin Fee).
            </li>
            <li className="rounded-2xl bg-[#000000] border border-white/[0.08] p-3">
              <span className="text-[#facc15] font-bold">step 3:</span> lead the board for the{' '}
              <span className="text-[#facc15]">KING OF THE EMPIRE</span> spotlight toward {formatCompactUsdt(GRADUATION_MC_USDT)} market cap.
            </li>
          </ol>

          <button
            type="button"
            onClick={() => {
              onClose();
              onStartNewCoin();
            }}
            className="w-full min-h-[46px] rounded-xl bg-[#4ade80] hover:brightness-110 text-[#15161b] font-extrabold text-sm flex items-center justify-center gap-2 transition-all active:scale-95"
          >
            <Rocket className="w-4 h-4" />
            <span>[+ Create Empire]</span>
          </button>
        </motion.div>
      </div>
    </AnimatePresence>
  );
};
