import React from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { X, Rocket } from 'lucide-react';
import { PROGRAM_SHORT } from '../config/constants';
import { ContractVerifiedBadge } from './ContractVerifiedBadge';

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

          <ContractVerifiedBadge compact />

          <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
            Every Empire launches directly on our deployed Solana Devnet smart contract{' '}
            <strong className="text-[#4ade80] font-mono">{PROGRAM_SHORT}</strong> with{' '}
            <strong className="text-white">1,000,000,000 fixed shares</strong> (no SPL token created),{' '}
            <strong className="text-[#4ade80]">$0 launch cost</strong>, and instant trading via your built-in Privy wallet.
          </p>

          <ol className="flex flex-col gap-3 text-xs sm:text-sm text-slate-200 font-mono">
            <li className="rounded-2xl bg-[#000000] border border-white/[0.08] p-3">
              <span className="text-[#4ade80] font-bold">step 1:</span> pick an Empire in the Arena or on the 10x10 Field, or click{' '}
              <span className="text-white font-bold">[+ Create Empire]</span> to initialize its Devnet Bonding Curve.
            </li>
            <li className="rounded-2xl bg-[#000000] border border-white/[0.08] p-3">
              <span className="text-[#4ade80] font-bold">step 2:</span> buy &amp; sell shares directly on-chain with your built-in Privy wallet (0.3% Creator Reward on every trade).
            </li>
            <li className="rounded-2xl bg-[#000000] border border-white/[0.08] p-3">
              <span className="text-[#facc15] font-bold">step 3:</span> challenge rival Empires to a <span className="text-[#facc15]">12H 1v1 War</span> — the winning Empire&apos;s creator earns 0.5% of the winning Empire&apos;s 12-hour share trading volume (Buy + Sell).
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
