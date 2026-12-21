import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Crown, Swords, X } from 'lucide-react';
import { Plot } from '../types/territory';
import { EmpireAvatar } from './EmpireAvatar';

interface WarChallengeModalProps {
  isOpen: boolean;
  targetDefender: Plot | null;
  allEmpires: Plot[];
  connectedWallet: string | null;
  onClose: () => void;
  onSendChallenge: (challenger: Plot, defender: Plot) => { ok: boolean; error?: string };
}

export const WarChallengeModal: React.FC<WarChallengeModalProps> = ({
  isOpen,
  targetDefender,
  allEmpires,
  connectedWallet,
  onClose,
  onSendChallenge,
}) => {
  const [challengerId, setChallengerId] = useState<string>('');
  const [defenderId, setDefenderId] = useState<string>('');
  const [error, setError] = useState<string | null>(null);

  const myEmpires = useMemo(() => {
    if (!connectedWallet) return [];
    return allEmpires.filter(
      (e) =>
        e.claimed &&
        (e.creatorWallet === connectedWallet || e.ownerWallet === connectedWallet)
    );
  }, [allEmpires, connectedWallet]);

  const challengerCandidates = useMemo(
    () => (myEmpires.length > 0 ? myEmpires : allEmpires.filter((e) => e.claimed)),
    [myEmpires, allEmpires]
  );

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    const defKey = targetDefender ? targetDefender.empireId || targetDefender.id : '';
    setDefenderId(defKey);
    const defaultChallenger = challengerCandidates.find(
      (e) => (e.empireId || e.id) !== defKey
    );
    setChallengerId(defaultChallenger ? defaultChallenger.empireId || defaultChallenger.id : '');
  }, [isOpen, targetDefender, challengerCandidates]);

  if (!isOpen) return null;

  const defenderCandidates = allEmpires.filter(
    (e) => e.claimed && (e.empireId || e.id) !== challengerId
  );

  const selectedChallenger = challengerCandidates.find(
    (e) => (e.empireId || e.id) === challengerId
  );
  const selectedDefender = allEmpires.find(
    (e) => (e.empireId || e.id) === defenderId
  );

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!selectedChallenger || !selectedDefender) {
      setError('Select both a Challenger and a Defender Empire.');
      return;
    }
    if (
      (selectedChallenger.empireId || selectedChallenger.id) ===
      (selectedDefender.empireId || selectedDefender.id)
    ) {
      setError('An Empire cannot challenge itself to a 1v1 war.');
      return;
    }
    const res = onSendChallenge(selectedChallenger, selectedDefender);
    if (!res.ok) {
      setError(res.error || 'Could not send 12H War challenge.');
      return;
    }
    onClose();
  };

  return (
    <AnimatePresence>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Challenge to 12H War"
        className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4"
      >
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          className="absolute inset-0 bg-black/85 backdrop-blur-md"
        />

        <motion.div
          initial={{ opacity: 0, scale: 0.94, y: 12 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 8 }}
          transition={{ type: 'spring', damping: 28, stiffness: 360 }}
          className="relative w-full max-w-md rounded-3xl bg-[#0a0b0e] border border-white/[0.12] p-5 shadow-[0_24px_80px_rgba(0,0,0,0.95)] flex flex-col gap-4"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <Swords className="w-4 h-4 text-[#facc15]" />
                <h2 className="font-display text-lg font-extrabold text-white">
                  Challenge to 12H War
                </h2>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                Invite another Empire to a 12-hour volume battle.
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close challenge modal"
              className="w-9 h-9 rounded-xl bg-[#181a22] hover:bg-[#222530] border border-white/[0.1] text-slate-300 flex items-center justify-center"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="rounded-xl bg-[#facc15]/10 border border-[#facc15]/30 p-3 flex items-start gap-2.5 text-[11px] font-mono">
            <Crown className="w-4 h-4 text-[#facc15] shrink-0 mt-0.5" />
            <div className="text-slate-200 leading-relaxed">
              <strong className="text-[#facc15]">Winner Reward (12H):</strong> The winning
              Empire earns <strong className="text-[#4ade80]">0.5% per buy/sell</strong> for
              12 hours. All other Empires remain at 0.3% creator reward.
            </div>
          </div>

          <form onSubmit={handleSubmit} className="flex flex-col gap-3.5">
            {/* Preview VS Row */}
            {selectedChallenger && selectedDefender && (
              <div className="rounded-2xl bg-black border border-white/[0.08] p-3 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <EmpireAvatar
                    name={selectedChallenger.empireName}
                    ticker={selectedChallenger.ticker}
                    color={selectedChallenger.color}
                    logoUrl={selectedChallenger.logoUrl}
                    iconId={selectedChallenger.iconId}
                    size="sm"
                    shape="square"
                  />
                  <div className="min-w-0">
                    <div className="font-mono text-[11px] font-bold text-white truncate">
                      ${selectedChallenger.ticker}
                    </div>
                    <div className="text-[10px] text-slate-500 truncate">Challenger</div>
                  </div>
                </div>

                <span className="px-2 py-0.5 rounded bg-[#facc15]/15 text-[#facc15] font-mono text-[10px] font-black shrink-0">
                  VS
                </span>

                <div className="flex items-center gap-2 min-w-0 flex-1 justify-end text-right">
                  <div className="min-w-0">
                    <div className="font-mono text-[11px] font-bold text-white truncate">
                      ${selectedDefender.ticker}
                    </div>
                    <div className="text-[10px] text-slate-500 truncate">Defender</div>
                  </div>
                  <EmpireAvatar
                    name={selectedDefender.empireName}
                    ticker={selectedDefender.ticker}
                    color={selectedDefender.color}
                    logoUrl={selectedDefender.logoUrl}
                    iconId={selectedDefender.iconId}
                    size="sm"
                    shape="square"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="block text-[11px] font-mono text-slate-300 mb-1">
                Your Challenger Empire
              </label>
              <select
                value={challengerId}
                onChange={(e) => setChallengerId(e.target.value)}
                className="w-full h-11 rounded-xl bg-black border border-white/[0.12] focus:border-[#4ade80] focus:outline-none px-3 text-sm text-white"
              >
                {challengerCandidates.map((emp) => {
                  const key = emp.empireId || emp.id;
                  return (
                    <option key={key} value={key}>
                      {emp.empireName} (${emp.ticker})
                    </option>
                  );
                })}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-mono text-slate-300 mb-1">
                Opponent Empire to Challenge
              </label>
              <select
                value={defenderId}
                onChange={(e) => setDefenderId(e.target.value)}
                className="w-full h-11 rounded-xl bg-black border border-white/[0.12] focus:border-[#facc15] focus:outline-none px-3 text-sm text-white"
              >
                <option value="">Select an Empire...</option>
                {defenderCandidates.map((emp) => {
                  const key = emp.empireId || emp.id;
                  return (
                    <option key={key} value={key}>
                      {emp.empireName} (${emp.ticker})
                    </option>
                  );
                })}
              </select>
            </div>

            {error && (
              <div className="px-3 py-2 rounded-xl bg-[#f87171]/15 border border-[#f87171]/40 text-xs text-rose-200">
                {error}
              </div>
            )}

            <button
              type="submit"
              className="w-full min-h-[46px] rounded-xl bg-[#facc15] hover:brightness-110 text-black font-extrabold text-sm flex items-center justify-center gap-2 transition-all active:scale-[0.98]"
            >
              <Swords className="w-4 h-4" />
              <span>Send 12H War Challenge</span>
            </button>
          </form>
        </motion.div>
      </div>
    </AnimatePresence>
  );
};
