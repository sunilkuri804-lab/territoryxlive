import React, { useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  AlertTriangle,
  Check,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  ShieldCheck,
} from 'lucide-react';
import { WalletState } from '../types/territory';
import { exportWalletCredentials } from '../utils/embeddedWallet';

interface BackupKeyModalProps {
  isOpen: boolean;
  wallet: WalletState;
  onConfirmBackup: () => void;
}

export const BackupKeyModal: React.FC<BackupKeyModalProps> = ({
  isOpen,
  wallet,
  onConfirmBackup,
}) => {
  const [revealed, setRevealed] = useState(false);
  const [keyFormat, setKeyFormat] = useState<'phrase' | 'base58'>('phrase');
  const [copiedAddr, setCopiedAddr] = useState(false);
  const [copiedKey, setCopiedKey] = useState(false);
  const [confirmedSaved, setConfirmedSaved] = useState(false);

  if (!isOpen || !wallet.connected || !wallet.address) return null;

  const activeSecretValue =
    keyFormat === 'phrase' && wallet.recoveryPhrase
      ? wallet.recoveryPhrase
      : wallet.embeddedSecretKey || '';

  const handleCopyAddress = async () => {
    if (!wallet.address) return;
    try {
      await navigator.clipboard.writeText(wallet.address);
    } catch {
      // ignore clipboard errors
    }
    setCopiedAddr(true);
    setTimeout(() => setCopiedAddr(false), 1800);
  };

  const handleCopyKey = async () => {
    const creds = await exportWalletCredentials(wallet);
    const valueToCopy =
      keyFormat === 'phrase' && creds.recoveryPhrase
        ? creds.recoveryPhrase
        : creds.secretKeyBase58;
    if (!valueToCopy) return;
    try {
      await navigator.clipboard.writeText(valueToCopy);
    } catch {
      // ignore clipboard errors
    }
    setCopiedKey(true);
    setTimeout(() => setCopiedKey(false), 2000);
  };

  const handleEnterArena = () => {
    if (!confirmedSaved) return;
    setRevealed(false);
    setConfirmedSaved(false);
    onConfirmBackup();
  };

  return (
    <AnimatePresence>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="New Wallet Created — Backup Private Key"
        className="fixed inset-0 z-[70] flex items-center justify-center p-4"
      >
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="absolute inset-0 bg-black/85 backdrop-blur-md"
        />

        <motion.div
          initial={{ opacity: 0, scale: 0.92, y: 12 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.94, y: 8 }}
          transition={{ type: 'spring', damping: 26, stiffness: 360 }}
          className="relative w-full max-w-md rounded-2xl bg-[#1a1b22] border border-[#facc15]/45 p-5 sm:p-6 shadow-[0_24px_70px_rgba(0,0,0,0.85)] max-h-[92vh] overflow-y-auto flex flex-col gap-4"
        >
          {/* Header */}
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-xl bg-[#facc15]/15 border border-[#facc15]/50 flex items-center justify-center shrink-0">
              <KeyRound className="w-5 h-5 text-[#facc15]" />
            </div>
            <div>
              <h2 className="font-display text-lg sm:text-xl font-extrabold text-white leading-tight">
                New Wallet Created — Backup Private Key
              </h2>
              <p className="text-xs text-slate-400 mt-1">
                Your non-custodial Solana wallet is ready via Privy. Back up your key once before entering the arena.
              </p>
            </div>
          </div>

          {/* New Solana Wallet Address */}
          <div className="rounded-xl bg-[#15161b] border border-[#2a2c38] p-3">
            <div className="flex items-center justify-between text-[11px] text-slate-400 mb-1.5">
              <span>Your New Solana Wallet Address</span>
              <span className="font-mono text-[#4ade80] font-semibold">Solana Embedded</span>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                readOnly
                value={wallet.address}
                className="flex-1 h-9 rounded-lg bg-[#1c1e26] border border-[#2a2c38] px-2.5 font-mono text-[11px] text-white focus:outline-none"
              />
              <button
                type="button"
                onClick={handleCopyAddress}
                className="min-h-[36px] px-3 rounded-lg bg-[#252732] hover:bg-[#2f3241] text-white font-semibold text-xs flex items-center gap-1 shrink-0 transition-colors"
              >
                {copiedAddr ? <Check className="w-3.5 h-3.5 text-[#4ade80]" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedAddr ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
          </div>

          {/* Revealable / Copyable Private Key / 12-Word Recovery Key */}
          <div className="rounded-xl bg-[#15161b] border border-[#2a2c38] p-3.5 flex flex-col gap-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-white">
                Private Key / 12-Word Recovery Key
              </span>
              <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[#1c1e26] border border-[#2a2c38]">
                <button
                  type="button"
                  onClick={() => setKeyFormat('phrase')}
                  className={`px-2 py-0.5 rounded text-[10px] font-bold transition-colors ${
                    keyFormat === 'phrase'
                      ? 'bg-[#4ade80] text-[#15161b]'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  12-Word Phrase
                </button>
                <button
                  type="button"
                  onClick={() => setKeyFormat('base58')}
                  className={`px-2 py-0.5 rounded text-[10px] font-bold transition-colors ${
                    keyFormat === 'base58'
                      ? 'bg-[#4ade80] text-[#15161b]'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Base58 Key
                </button>
              </div>
            </div>

            <div className="rounded-lg bg-[#1c1e26] border border-[#2a2c38] p-3 font-mono text-xs text-slate-100 break-all min-h-[60px] flex items-center">
              {revealed ? (
                <span>{activeSecretValue}</span>
              ) : (
                <span className="text-slate-400 select-none">
                  •••• •••• •••• •••• •••• •••• •••• •••• •••• •••• •••• ••••
                </span>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setRevealed((r) => !r)}
                className="min-h-[40px] rounded-xl bg-[#252732] hover:bg-[#2f3241] text-white font-semibold text-xs flex items-center justify-center gap-1.5 transition-colors"
              >
                {revealed ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                <span>{revealed ? 'Hide Key' : 'Reveal Key'}</span>
              </button>
              <button
                type="button"
                onClick={handleCopyKey}
                className="min-h-[40px] rounded-xl bg-[#facc15] hover:brightness-110 text-[#15161b] font-extrabold text-xs flex items-center justify-center gap-1.5 transition-all active:scale-95"
              >
                {copiedKey ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedKey ? 'Copied!' : 'Copy Key'}</span>
              </button>
            </div>
          </div>

          {/* Warning Box */}
          <div className="rounded-xl bg-[#facc15]/10 border border-[#facc15]/40 p-3 flex items-start gap-2.5 text-xs text-[#facc15]">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span className="font-medium leading-relaxed">
              Save this key safely. Nobody—not even TerritoryX—can recover your funds if lost.
            </span>
          </div>

          {/* Required Confirmation Checkbox */}
          <label className="flex items-center gap-2.5 p-2.5 rounded-xl bg-[#15161b] border border-[#2a2c38] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={confirmedSaved}
              onChange={(e) => setConfirmedSaved(e.target.checked)}
              className="w-4 h-4 accent-[#4ade80] rounded cursor-pointer shrink-0"
            />
            <span className="text-xs font-semibold text-slate-200">
              I have safely saved my Private Key
            </span>
          </label>

          {/* Enter Arena CTA */}
          <button
            type="button"
            disabled={!confirmedSaved}
            onClick={handleEnterArena}
            className={`w-full min-h-[48px] rounded-xl font-extrabold text-sm flex items-center justify-center gap-2 transition-all ${
              confirmedSaved
                ? 'bg-[#4ade80] hover:brightness-110 text-[#15161b] shadow-[0_0_24px_rgba(74,222,128,0.35)] active:scale-[0.98]'
                : 'bg-[#252732] text-slate-500 cursor-not-allowed'
            }`}
          >
            <ShieldCheck className="w-4 h-4" />
            <span>Enter Arena -&gt;</span>
          </button>
        </motion.div>
      </div>
    </AnimatePresence>
  );
};
