import React, { useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  useLoginWithEmail,
  usePrivy,
} from '@privy-io/react-auth';
import {
  X,
  Mail,
  ShieldCheck,
  ArrowRight,
  AlertCircle,
  Sparkles,
  KeyRound,
  CheckCircle2,
} from 'lucide-react';
import { WalletState } from '../types/territory';
import { createPrivyEmbeddedWalletAsync } from '../utils/embeddedWallet';
import { fetchSolanaMainnetUsdtBalance } from '../utils/solanaBalance';
import {
  isSupabaseConfigured,
  sendSupabaseEmailOtp,
  signInSupabaseGoogle,
  verifySupabaseEmailOtp,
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
  const { ready, login } = usePrivy();
  const { sendCode, loginWithCode } = useLoginWithEmail();

  const [emailInput, setEmailInput] = useState('');
  const [otpInput, setOtpInput] = useState('');
  const [otpSentTo, setOtpSentTo] = useState<string | null>(null);
  const [otpBackend, setOtpBackend] = useState<'privy' | 'supabase'>('privy');
  const [loadingOption, setLoadingOption] = useState<'email' | 'otp' | 'google' | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  const finalizeEmbeddedLogin = async (method: 'email' | 'google', email: string) => {
    const embedded = await createPrivyEmbeddedWalletAsync({
      method,
      email,
      displayName: email.split('@')[0],
    });
    const { balance } = await fetchSolanaMainnetUsdtBalance(embedded.address);
    onConnect({
      ...embedded,
      usdtBalance: balance,
    });
    setEmailInput('');
    setOtpInput('');
    setOtpSentTo(null);
    setInfoMsg(null);
    onClose();
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMsg(null);
    const trimmed = emailInput.trim();
    if (!trimmed || !trimmed.includes('@') || trimmed.length < 5) {
      setError('Enter a valid email address to continue.');
      return;
    }

    setLoadingOption('email');
    try {
      await sendCode({ email: trimmed });
      setOtpBackend('privy');
      setOtpSentTo(trimmed);
      setInfoMsg(`6-digit OTP sent to ${trimmed}.`);
    } catch (privyErr) {
      if (isSupabaseConfigured) {
        const res = await sendSupabaseEmailOtp(trimmed);
        if (res.ok) {
          setOtpBackend('supabase');
          setOtpSentTo(trimmed);
          setInfoMsg(`6-digit OTP sent to ${trimmed}.`);
          setLoadingOption(null);
          return;
        }
      }
      setError(
        privyErr instanceof Error
          ? privyErr.message
          : 'Could not send Email OTP. Try Google sign-in.'
      );
    } finally {
      setLoadingOption(null);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!otpSentTo) return;
    setError(null);
    const code = otpInput.trim();
    if (code.length < 6) {
      setError('Enter the 6-digit OTP code sent to your email.');
      return;
    }
    setLoadingOption('otp');
    try {
      if (otpBackend === 'privy') {
        await loginWithCode({ code });
        setOtpSentTo(null);
        setOtpInput('');
        onClose();
      } else {
        const verified = await verifySupabaseEmailOtp(otpSentTo, code);
        if (!verified.ok) {
          throw new Error(verified.error || 'Invalid or expired OTP code.');
        }
        await finalizeEmbeddedLogin('email', otpSentTo);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid or expired OTP code.');
    } finally {
      setLoadingOption(null);
    }
  };

  const handleGoogleLogin = async () => {
    setError(null);
    setInfoMsg(null);
    setLoadingOption('google');
    try {
      if (ready) {
        login({ loginMethods: ['google'] });
        onClose();
        return;
      }
      if (isSupabaseConfigured) {
        const res = await signInSupabaseGoogle();
        if (res.ok) return;
        setError(res.error || 'Google sign-in is unavailable right now.');
        return;
      }
      setError('Authentication is still initializing. Please try again in a moment.');
    } catch (privyErr) {
      if (isSupabaseConfigured) {
        const res = await signInSupabaseGoogle();
        if (res.ok) return;
        setError(
          res.error ||
            (privyErr instanceof Error ? privyErr.message : 'Google OAuth failed.')
        );
        return;
      }
      setError(privyErr instanceof Error ? privyErr.message : 'Google OAuth failed.');
    } finally {
      setLoadingOption(null);
    }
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
          <div className="flex items-start justify-between gap-3 mb-5">
            <div>
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-lg bg-[#4ade80] flex items-center justify-center">
                  <Sparkles className="w-4 h-4 text-[#15161b]" />
                </div>
                <h2 className="font-display text-xl font-bold text-white">
                  Log in to TerritoryX
                </h2>
              </div>
              <p className="text-xs text-slate-400 mt-1">
                Privy Google &amp; Email OTP · Non-custodial Solana wallet ($0.00 starting USDC)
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

          <div className="rounded-2xl bg-[#15161b] border border-[#2a2c38] p-4 flex flex-col gap-3">
            <button
              type="button"
              disabled={loadingOption !== null}
              onClick={handleGoogleLogin}
              className="w-full min-h-[48px] px-4 rounded-xl bg-white hover:bg-slate-100 text-slate-950 font-extrabold text-sm flex items-center justify-center gap-2.5 shadow-[0_0_20px_rgba(255,255,255,0.12)] transition-all active:scale-[0.99]"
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
              <span>
                {loadingOption === 'google'
                  ? 'Connecting Google...'
                  : 'Continue with Google'}
              </span>
            </button>

            <div className="flex items-center gap-2 text-[10px] font-mono text-slate-500">
              <div className="flex-1 h-px bg-[#2a2c38]" />
              <span>OR CONTINUE WITH EMAIL</span>
              <div className="flex-1 h-px bg-[#2a2c38]" />
            </div>

            {!otpSentTo ? (
              <form onSubmit={handleEmailSubmit} className="flex flex-col gap-2">
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="email"
                    value={emailInput}
                    onChange={(e) => setEmailInput(e.target.value)}
                    placeholder="Enter your email address"
                    className="w-full h-11 rounded-xl bg-[#1c1e26] border border-[#2a2c38] focus:border-[#4ade80] focus:outline-none pl-10 pr-28 text-xs sm:text-sm text-white"
                  />
                  <button
                    type="submit"
                    disabled={loadingOption !== null}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 h-8 px-3 rounded-lg bg-[#4ade80] text-[#15161b] font-extrabold text-xs flex items-center gap-1 hover:brightness-110 transition-all"
                  >
                    <span>{loadingOption === 'email' ? '...' : 'Send OTP'}</span>
                    <ArrowRight className="w-3 h-3" />
                  </button>
                </div>
              </form>
            ) : (
              <form onSubmit={handleVerifyOtp} className="flex flex-col gap-2.5">
                <div className="text-[11px] text-slate-300 flex items-center justify-between">
                  <span>OTP for {otpSentTo}</span>
                  <button
                    type="button"
                    onClick={() => {
                      setOtpSentTo(null);
                      setOtpInput('');
                      setInfoMsg(null);
                    }}
                    className="text-[#4ade80] hover:underline font-semibold"
                  >
                    Change email
                  </button>
                </div>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={8}
                    value={otpInput}
                    onChange={(e) => setOtpInput(e.target.value)}
                    placeholder="Enter 6-digit OTP code"
                    className="w-full h-11 rounded-xl bg-[#1c1e26] border border-[#2a2c38] focus:border-[#4ade80] focus:outline-none pl-10 pr-24 font-mono text-sm text-white tracking-widest"
                  />
                  <button
                    type="submit"
                    disabled={loadingOption !== null}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 h-8 px-3 rounded-lg bg-[#4ade80] text-[#15161b] font-extrabold text-xs flex items-center gap-1 hover:brightness-110 transition-all"
                  >
                    <span>{loadingOption === 'otp' ? '...' : 'Verify'}</span>
                    <CheckCircle2 className="w-3 h-3" />
                  </button>
                </div>
              </form>
            )}

            {ready && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  login({ loginMethods: ['google', 'email'] });
                }}
                className="w-full min-h-[38px] rounded-xl bg-[#1c1e26] hover:bg-[#252834] border border-[#2a2c38] text-xs font-mono text-slate-300 hover:text-[#4ade80] transition-colors"
              >
                Open Privy Account Selector
              </button>
            )}
          </div>

          {infoMsg && (
            <div className="mt-3 p-3 rounded-xl bg-[#4ade80]/15 border border-[#4ade80]/35 text-xs text-[#4ade80]">
              {infoMsg}
            </div>
          )}

          {error && (
            <div className="mt-3 p-3 rounded-xl bg-[#f87171]/15 border border-[#f87171]/35 flex items-start gap-2 text-xs text-rose-200">
              <AlertCircle className="w-4 h-4 text-[#f87171] shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div className="mt-4 flex items-center justify-center gap-1.5 text-[11px] text-slate-400">
            <ShieldCheck className="w-3.5 h-3.5 text-[#4ade80] shrink-0" />
            <span>24h persistent session · One-time Private Key backup</span>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
};
