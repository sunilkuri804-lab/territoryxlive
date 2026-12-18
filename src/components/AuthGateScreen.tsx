import React, { useState } from 'react';
import {
  useLoginWithEmail,
  useLoginWithOAuth,
  usePrivy,
} from '@privy-io/react-auth';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  KeyRound,
  Lock,
  Mail,
  ShieldCheck,
} from 'lucide-react';
import {
  isSupabaseConfigured,
  sendSupabaseEmailOtp,
  signInSupabaseGoogle,
  verifySupabaseEmailOtp,
} from '../utils/supabaseClient';

interface AuthGateScreenProps {
  onAuthenticatedViaSupabaseOtp?: (email: string) => void;
}

export const AuthGateScreen: React.FC<AuthGateScreenProps> = ({
  onAuthenticatedViaSupabaseOtp,
}) => {
  const { ready, login } = usePrivy();
  const { sendCode, loginWithCode, state: emailOtpState } = useLoginWithEmail();
  const { initOAuth, loading: oauthLoading } = useLoginWithOAuth();

  const [emailInput, setEmailInput] = useState('');
  const [otpInput, setOtpInput] = useState('');
  const [otpSentTo, setOtpSentTo] = useState<string | null>(null);
  const [otpBackend, setOtpBackend] = useState<'privy' | 'supabase'>('privy');
  const [busyAction, setBusyAction] = useState<'email' | 'otp' | 'google' | 'modal' | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleSendEmailOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMsg(null);
    const trimmed = emailInput.trim();
    if (!trimmed || !trimmed.includes('@') || trimmed.length < 5) {
      setError('Enter a valid email address to receive your OTP code.');
      return;
    }

    setBusyAction('email');
    try {
      await sendCode({ email: trimmed });
      setOtpBackend('privy');
      setOtpSentTo(trimmed);
      setInfoMsg(`6-digit verification code sent to ${trimmed}.`);
    } catch (privyErr) {
      // If Supabase Email OTP is configured, offer seamless fallback
      if (isSupabaseConfigured) {
        const res = await sendSupabaseEmailOtp(trimmed);
        if (res.ok) {
          setOtpBackend('supabase');
          setOtpSentTo(trimmed);
          setInfoMsg(`Verification code sent to ${trimmed}.`);
          setBusyAction(null);
          return;
        }
      }
      setError(
        privyErr instanceof Error
          ? privyErr.message
          : 'Unable to send Email OTP right now. You can also use Continue with Google.'
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleVerifyEmailOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!otpSentTo) return;
    setError(null);
    const code = otpInput.trim();
    if (code.length < 6) {
      setError('Enter the 6-digit OTP code from your email.');
      return;
    }

    setBusyAction('otp');
    try {
      if (otpBackend === 'privy') {
        await loginWithCode({ code });
      } else {
        const verified = await verifySupabaseEmailOtp(otpSentTo, code);
        if (!verified.ok) {
          throw new Error(verified.error || 'Invalid or expired OTP code.');
        }
        onAuthenticatedViaSupabaseOtp?.(otpSentTo);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid or expired verification code.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleGoogleLogin = async () => {
    setError(null);
    setInfoMsg(null);
    setBusyAction('google');
    try {
      const inIframe = typeof window !== 'undefined' && window.self !== window.top;
      if (inIframe && ready) {
        // Inside an iframe, Privy's login modal launches Google OAuth in a popup account chooser
        login({ loginMethods: ['google', 'email'] });
        return;
      }
      await initOAuth({ provider: 'google' });
    } catch (privyErr) {
      if (isSupabaseConfigured) {
        const res = await signInSupabaseGoogle();
        if (res.ok) {
          setBusyAction(null);
          return;
        }
      }
      // Fall back to Privy interactive modal if headless OAuth redirect is blocked
      try {
        login({ loginMethods: ['google', 'email'] });
      } catch {
        setError(
          privyErr instanceof Error
            ? privyErr.message
            : 'Google account selection failed to open.'
        );
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleOpenPrivyModal = () => {
    setError(null);
    setInfoMsg(null);
    try {
      login({ loginMethods: ['google', 'email'] });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not open sign-in modal.');
    }
  };

  const isLoading =
    busyAction !== null ||
    oauthLoading ||
    emailOtpState.status === 'sending-code' ||
    emailOtpState.status === 'submitting-code';

  return (
    <div className="min-h-screen bg-[#000000] cyber-grid-bg text-slate-100 flex flex-col items-center justify-center px-4 py-8">
      <div className="w-full max-w-md rounded-3xl bg-[#0c0d11] border border-white/[0.1] p-6 sm:p-7 shadow-[0_24px_80px_rgba(0,0,0,0.9)] flex flex-col gap-5">
        {/* Brand Header */}
        <div className="flex flex-col items-center text-center gap-2.5">
          <div className="w-12 h-12 rounded-full bg-[#4ade80] flex items-center justify-center shadow-[0_0_24px_rgba(74,222,128,0.4)]">
            <span className="font-display text-xl font-black text-black">TX</span>
          </div>
          <div>
            <h1 className="font-display text-2xl font-extrabold text-white tracking-tight">
              Territory<span className="text-[#4ade80]">X</span>
            </h1>
            <p className="text-xs sm:text-sm text-slate-400 mt-1">
              Sign in with Google or Email OTP to enter the fair-launch social arena
            </p>
          </div>
        </div>

        {/* Auth Lock Notice */}
        <div className="rounded-2xl bg-[#000000] border border-white/[0.08] px-3.5 py-2.5 flex items-center justify-between text-[11px] font-mono">
          <span className="flex items-center gap-1.5 text-slate-300">
            <Lock className="w-3.5 h-3.5 text-[#4ade80] shrink-0" />
            <span>Authentication Required</span>
          </span>
          <span className="text-[#4ade80] font-bold">Starts at $0.00 USDC</span>
        </div>

        {/* Prominent Google Account-Chooser Above Email Login */}
        <div className="flex flex-col gap-2">
          <button
            type="button"
            disabled={isLoading}
            onClick={handleGoogleLogin}
            className="w-full min-h-[50px] px-4 rounded-xl bg-white hover:bg-slate-100 text-slate-950 font-extrabold text-sm flex items-center justify-center gap-2.5 shadow-[0_0_24px_rgba(255,255,255,0.14)] transition-all active:scale-[0.99] disabled:opacity-60"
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
              {busyAction === 'google' || oauthLoading
                ? 'Connecting Google...'
                : 'Continue with Google'}
            </span>
          </button>

          {ready && (
            <button
              type="button"
              onClick={handleOpenPrivyModal}
              className="w-full min-h-[38px] rounded-xl bg-[#15161b] hover:bg-[#252834] border border-[#2a2c38] text-[11px] font-mono font-semibold text-slate-300 hover:text-[#4ade80] transition-colors"
            >
              Open Privy Account Selector
            </button>
          )}
        </div>

        <div className="flex items-center gap-3 text-[11px] font-mono text-slate-500">
          <div className="flex-1 h-px bg-white/[0.08]" />
          <span>OR CONTINUE WITH EMAIL</span>
          <div className="flex-1 h-px bg-white/[0.08]" />
        </div>

        {/* Email OTP Form */}
        {!otpSentTo ? (
          <form onSubmit={handleSendEmailOtp} className="flex flex-col gap-2.5">
            <label htmlFor="auth-email" className="text-xs font-semibold text-slate-300">
              Email OTP Verification
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                id="auth-email"
                type="email"
                value={emailInput}
                onChange={(e) => setEmailInput(e.target.value)}
                placeholder="you@domain.com"
                className="w-full h-12 rounded-2xl bg-[#000000] border border-white/[0.1] focus:border-[#4ade80] focus:outline-none pl-10 pr-28 text-sm text-white"
              />
              <button
                type="submit"
                disabled={isLoading}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 h-9 px-3.5 rounded-xl bg-[#4ade80] hover:brightness-110 text-black font-extrabold text-xs flex items-center gap-1 transition-all disabled:opacity-60"
              >
                <span>{busyAction === 'email' || emailOtpState.status === 'sending-code' ? 'Sending...' : 'Send OTP'}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={handleVerifyEmailOtp} className="flex flex-col gap-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-300">
                Code sent to <strong className="text-white">{otpSentTo}</strong>
              </span>
              <button
                type="button"
                onClick={() => {
                  setOtpSentTo(null);
                  setOtpInput('');
                  setInfoMsg(null);
                  setError(null);
                }}
                className="text-[#4ade80] hover:underline font-semibold"
              >
                Change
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
                placeholder="Enter 6-digit code"
                className="w-full h-12 rounded-2xl bg-[#000000] border border-white/[0.1] focus:border-[#4ade80] focus:outline-none pl-10 pr-28 font-mono text-sm text-white tracking-widest"
              />
              <button
                type="submit"
                disabled={isLoading}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 h-9 px-3.5 rounded-xl bg-[#4ade80] hover:brightness-110 text-black font-extrabold text-xs flex items-center gap-1 transition-all disabled:opacity-60"
              >
                <span>{busyAction === 'otp' || emailOtpState.status === 'submitting-code' ? 'Verifying...' : 'Verify'}</span>
                <CheckCircle2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </form>
        )}

        {infoMsg && (
          <div className="p-3 rounded-xl bg-[#4ade80]/15 border border-[#4ade80]/35 text-xs text-[#4ade80]">
            {infoMsg}
          </div>
        )}

        {error && (
          <div className="p-3 rounded-xl bg-[#f87171]/15 border border-[#f87171]/35 flex items-start gap-2 text-xs text-rose-200">
            <AlertCircle className="w-4 h-4 text-[#f87171] shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <div className="pt-2 border-t border-[#2a2c38] flex items-center justify-center gap-1.5 text-[11px] text-slate-400">
          <ShieldCheck className="w-3.5 h-3.5 text-[#4ade80] shrink-0" />
          <span>Privy Non-Custodial Wallet · 24h Session · Zero Demo Balances</span>
        </div>
      </div>
    </div>
  );
};
