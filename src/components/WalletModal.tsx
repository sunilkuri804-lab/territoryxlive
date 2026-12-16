import React, { useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { X, Mail, ShieldCheck, ArrowRight, AlertCircle, Sparkles } from 'lucide-react';
import { WalletState } from '../types/territory';
import { createPrivyEmbeddedWallet } from '../utils/embeddedWallet';
import {
  isPrivyConfigured,
  isSupabaseConfigured,
  signInSupabaseEmailOrRecord,
  signInSupabaseGoogle,
} from '../utils/supabaseClient';

interface WalletModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConnect: (wallet: WalletState) => void;
}

export const WalletModal: React.FC<WalletModalProps> = ({
  isOpen,
  onClose,
  onConnect,
}) => {
  const [emailInput, setEmailInput] = useState('');
  const [loadingOption, setLoadingOption] = useState<'email' | 'google' | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleEmailLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const trimmed = emailInput.trim();
    if (!trimmed || !trimmed.includes('@') || trimmed.length < 5) {
      setError('Enter a valid email address to create your in-built Solana wallet.');
      return;
    }
    setLoadingOption('email');
    const embedded = createPrivyEmbeddedWallet({
      method: 'email',
      email: trimmed,
      displayName: trimmed.split('@')[0],
      initialUsdt: 2500,
    });
    if (isSupabaseConfigured) {
      await signInSupabaseEmailOrRecord(trimmed, embedded);
    }
    setLoadingOption(null);
    onConnect(embedded);
    setEmailInput('');
    onClose();
  };

  const handleGoogleLogin = async () => {
    setError(null);
    setLoadingOption('google');

    const embedded = createPrivyEmbeddedWallet({
      method: 'google',
      email: 'trader@gmail.com',
      displayName: 'Google Trader',
      initialUsdt: 2500,
    });

    if (isSupabaseConfigured) {
      onConnect(embedded);
      const redirected = await signInSupabaseGoogle();
      if (redirected) {
        setLoadingOption(null);
        return;
      }
    }

    setLoadingOption(null);
    onConnect(embedded);
    onClose();
  };

  return (
    <AnimatePresence>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Log in to TerritoryX"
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
          className="relative w-full max-w-md rounded-2xl bg-[#1a1b22] border border-[#2f3241] p-5 sm:p-6 shadow-[0_24px_80px_rgba(0,0,0,0.85)] max-h-[90vh] overflow-y-auto"
        >
          {/* Modal Header */}
          <div className="flex items-start justify-between gap-3 mb-5">
            <div>
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-lg bg-[#4ade80] flex items-center justify-center">
                  <Sparkles className="w-4 h-4 text-[#15161b]" />
                </div>
                <h2 className="font-display text-xl font-bold text-white">Log in to TerritoryX</h2>
              </div>
              <p className="text-xs text-slate-400 mt-1">
                In-built Solana wallet via Privy · 24h persistent Supabase session
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close login modal"
              className="min-h-[40px] min-w-[40px] rounded-xl bg-[#252732] hover:bg-[#2f3241] border border-[#323646] text-slate-300 flex items-center justify-center shrink-0 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* In-Built Wallet Login (Email & Google) */}
          <div className="rounded-2xl bg-[#15161b] border border-[#2a2c38] p-4 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-[#4ade80]">
                In-Built Wallet via Privy
              </span>
              <span className="font-mono text-[10px] text-[#facc15]">
                {isPrivyConfigured && isSupabaseConfigured ? 'Privy + Supabase Active' : '24h Session'}
              </span>
            </div>

            <form onSubmit={handleEmailLogin} className="flex flex-col gap-2">
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
                  value={emailInput}
                  onChange={(e) => setEmailInput(e.target.value)}
                  placeholder="Continue with Email"
                  className="w-full h-11 rounded-xl bg-[#1c1e26] border border-[#2a2c38] focus:border-[#4ade80] focus:outline-none pl-10 pr-24 text-xs sm:text-sm text-white"
                />
                <button
                  type="submit"
                  disabled={loadingOption !== null}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 h-8 px-3 rounded-lg bg-[#4ade80] text-[#15161b] font-extrabold text-xs flex items-center gap-1 hover:brightness-110 transition-all"
                >
                  <span>{loadingOption === 'email' ? '...' : 'Submit'}</span>
                  <ArrowRight className="w-3 h-3" />
                </button>
              </div>
            </form>

            <button
              type="button"
              disabled={loadingOption !== null}
              onClick={handleGoogleLogin}
              className="w-full min-h-[46px] px-4 rounded-xl bg-white hover:bg-slate-100 text-slate-950 font-bold text-sm flex items-center justify-center gap-2.5 transition-all active:scale-[0.99]"
            >
              <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0" aria-hidden="true">
                <path
                  fill="#4285F4"
                  d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                />
                <path
                  fill="#34A853"
                  d="M12 24c3.3 0 6.08-1.09 8.1-2.96l-3.88-3.05c-1.08.72-2.46 1.15-4.22 1.15-3.24 0-5.98-2.19-6.96-5.13H1.03v3.14C3.04 21.14 7.2 24 12 24Z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.04 14.01A7.18 7.18 0 0 1 4.66 12c0-.7.13-1.38.38-2.01V6.85H1.03A11.97 11.97 0 0 0 0 12c0 1.94.46 3.77 1.03 5.15l4.01-3.14Z"
                />
                <path
                  fill="#EA4335"
                  d="M12 4.86c1.8 0 3.41.62 4.68 1.84l3.51-3.51C18.07 1.19 15.3 0 12 0 7.2 0 3.04 2.86 1.03 6.85l4.01 3.14C6.02 7.05 8.76 4.86 12 4.86Z"
                />
              </svg>
              <span>{loadingOption === 'google' ? 'Connecting...' : 'Continue with Google'}</span>
            </button>

            <p className="text-[11px] text-slate-400 text-center">
              Automatically provisions a non-custodial embedded Solana wallet with self-custody key export.
            </p>
          </div>

          {error && (
            <div className="mt-3 p-3 rounded-xl bg-[#f87171]/15 border border-[#f87171]/35 flex items-start gap-2 text-xs text-rose-200">
              <AlertCircle className="w-4 h-4 text-[#f87171] shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div className="mt-4 flex items-center justify-center gap-1.5 text-[11px] text-slate-400">
            <ShieldCheck className="w-3.5 h-3.5 text-[#4ade80] shrink-0" />
            <span>24h persistent session · Self-custody private key export</span>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
};
