import React from 'react';
import { Crown, Gift, LogIn, Radio } from 'lucide-react';
import { WalletState } from '../types/territory';
import { formatCompactUsdt, formatUsdt, shortenAddress } from '../utils/bondingCurve';

interface HeaderProps {
  globalVolumeUsdt: number;
  wallet: WalletState;
  isAdmin: boolean;
  onOpenLoginModal: () => void;
  onOpenProfileDrawer: () => void;
  onOpenReferralModal: () => void;
  onOpenAdminTreasury: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  globalVolumeUsdt,
  wallet,
  isAdmin,
  onOpenLoginModal,
  onOpenProfileDrawer,
  onOpenReferralModal,
  onOpenAdminTreasury,
}) => {
  const avatarInitials = (wallet.displayName || wallet.address || 'TX')
    .slice(0, 2)
    .toUpperCase();

  return (
    <header className="sticky top-0 z-40 h-14 sm:h-16 bg-[#15161b]/95 backdrop-blur-md border-b border-[#2a2c38]">
      <div className="max-w-[1440px] mx-auto h-full px-3 sm:px-6 flex items-center justify-between gap-2.5">
        {/* Left: Pump.fun Vibrant TerritoryX Brand + Live 24h Volume */}
        <div className="flex items-center gap-3 sm:gap-5 min-w-0">
          <div className="flex items-center gap-2 shrink-0">
            <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-[#4ade80] flex items-center justify-center shadow-[0_0_16px_rgba(74,222,128,0.4)]">
              <span className="font-display text-sm sm:text-base font-black text-[#15161b]">
                TX
              </span>
            </div>
            <span className="font-display text-lg sm:text-xl font-extrabold tracking-tight text-white whitespace-nowrap">
              Territory<span className="text-[#4ade80]">X</span>
            </span>
          </div>

          <div className="hidden md:flex items-center gap-3 px-3 py-1.5 rounded-xl bg-[#1c1e26] border border-[#2a2c38]">
            <div className="flex items-center gap-1.5 text-[#4ade80]">
              <Radio className="w-3.5 h-3.5 shrink-0" />
              <span className="font-mono text-[11px] font-bold tracking-wider whitespace-nowrap">
                LIVE ARENA
              </span>
            </div>
            <span className="h-3.5 w-px bg-[#2a2c38]" aria-hidden="true" />
            <div className="flex items-center gap-1.5 text-xs whitespace-nowrap font-mono tabular-nums">
              <span className="text-slate-400">24h Vol</span>
              <span className="font-bold text-white">
                {formatCompactUsdt(globalVolumeUsdt)} USDT
              </span>
            </div>
          </div>
        </div>

        {/* Right: Refer + Optional Admin + Pump.fun Wallet Trigger */}
        <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
          <div className="md:hidden font-mono text-[10px] text-slate-300 tabular-nums whitespace-nowrap">
            Vol <strong className="text-[#4ade80]">{formatCompactUsdt(globalVolumeUsdt)}</strong>
          </div>

          {isAdmin && (
            <button
              type="button"
              onClick={onOpenAdminTreasury}
              title="Open Admin Treasury"
              className="min-h-[38px] sm:min-h-[40px] px-2.5 sm:px-3 rounded-xl bg-[#facc15]/15 hover:bg-[#facc15]/25 border border-[#facc15]/45 text-xs font-extrabold text-[#facc15] flex items-center gap-1.5 whitespace-nowrap transition-all active:scale-95"
            >
              <Crown className="w-3.5 h-3.5 text-[#facc15] shrink-0" />
              <span>Admin</span>
            </button>
          )}

          <button
            type="button"
            onClick={onOpenReferralModal}
            title="Refer & Earn 0.5% USDT"
            className="min-h-[38px] sm:min-h-[40px] px-2.5 sm:px-3 rounded-xl bg-[#1c1e26] hover:bg-[#252834] border border-[#2a2c38] text-xs font-semibold text-slate-200 flex items-center gap-1.5 whitespace-nowrap transition-all active:scale-95"
          >
            <Gift className="w-3.5 h-3.5 text-[#facc15]" />
            <span className="hidden sm:inline">Refer 0.5%</span>
          </button>

          {wallet.connected ? (
            <button
              type="button"
              onClick={onOpenProfileDrawer}
              className="min-h-[38px] sm:min-h-[40px] pl-1.5 pr-2.5 sm:pr-3 rounded-xl bg-[#1c1e26] hover:bg-[#252834] border border-[#4ade80]/55 flex items-center gap-2 transition-all active:scale-95 shrink-0 shadow-[0_0_16px_rgba(74,222,128,0.16)]"
            >
              <div className="w-6 h-6 rounded-lg bg-[#4ade80] flex items-center justify-center font-display text-[10px] font-black text-[#15161b] shrink-0">
                {avatarInitials}
              </div>
              <div className="flex items-center gap-1.5 sm:gap-2 font-mono text-[11px] sm:text-xs tabular-nums whitespace-nowrap">
                <span className="hidden sm:inline text-slate-200 font-semibold">
                  {shortenAddress(wallet.address)}
                </span>
                <span className="text-[#4ade80] font-extrabold">
                  {formatUsdt(wallet.usdtBalance)} USDT
                </span>
              </div>
            </button>
          ) : (
            <button
              type="button"
              onClick={onOpenLoginModal}
              className="min-h-[38px] sm:min-h-[40px] px-3.5 sm:px-5 rounded-xl bg-[#4ade80] hover:brightness-110 text-[#15161b] font-extrabold text-xs sm:text-sm flex items-center gap-1.5 shadow-[0_0_20px_rgba(74,222,128,0.35)] transition-all active:scale-95 shrink-0"
            >
              <LogIn className="w-4 h-4 stroke-[2.5]" />
              <span>Log in</span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
};
