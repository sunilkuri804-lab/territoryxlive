import React from 'react';
import { Crown, LogIn, Plus, User } from 'lucide-react';
import { WalletState } from '../types/territory';
import { formatUsdt, shortenAddress } from '../utils/bondingCurve';

interface HeaderProps {
  wallet: WalletState;
  isAdmin: boolean;
  onOpenHowItWorks: () => void;
  onOpenLoginModal: () => void;
  onOpenProfileDrawer: (initialAction?: 'none' | 'deposit') => void;
  onOpenAdminTreasury: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  wallet,
  isAdmin,
  onOpenHowItWorks,
  onOpenLoginModal,
  onOpenProfileDrawer,
  onOpenAdminTreasury,
}) => {
  const avatarInitials = (wallet.displayName || wallet.address || 'TX')
    .slice(0, 2)
    .toUpperCase();

  return (
    <header className="sticky top-0 z-40 h-14 sm:h-16 bg-[#15161b]/95 backdrop-blur-md border-b border-[#2a2c38]">
      <div className="max-w-[1440px] mx-auto h-full px-3 sm:px-6 flex items-center justify-between gap-3">
        {/* Left: Pump.fun TerritoryX Logo + [how it works] */}
        <div className="flex items-center gap-3 sm:gap-5 min-w-0">
          <div className="flex items-center gap-2 shrink-0">
            <div className="w-8 h-8 rounded-lg bg-[#4ade80] flex items-center justify-center shadow-[0_0_16px_rgba(74,222,128,0.35)]">
              <span className="font-display text-sm font-black text-[#15161b]">TX</span>
            </div>
            <span className="font-display text-lg sm:text-xl font-extrabold tracking-tight text-white whitespace-nowrap">
              Territory<span className="text-[#4ade80]">X</span>
            </span>
          </div>

          <button
            type="button"
            onClick={onOpenHowItWorks}
            className="font-mono text-xs sm:text-sm text-slate-300 hover:text-[#4ade80] hover:underline whitespace-nowrap shrink-0 transition-colors cursor-pointer"
          >
            [how it works]
          </button>
        </div>

        {/* Right: Admin-only Button + Balance Pill (+ Deposit) + Profile/Wallet Button */}
        <div className="flex items-center gap-2 shrink-0">
          {isAdmin && (
            <button
              type="button"
              onClick={onOpenAdminTreasury}
              title="Open Admin Treasury"
              className="min-h-[38px] px-2.5 sm:px-3 rounded-xl bg-[#facc15]/15 hover:bg-[#facc15]/25 border border-[#facc15]/45 text-xs font-extrabold text-[#facc15] flex items-center gap-1.5 whitespace-nowrap transition-all active:scale-95"
            >
              <Crown className="w-3.5 h-3.5 text-[#facc15] shrink-0" />
              <span>Admin</span>
            </button>
          )}

          {wallet.connected ? (
            <>
              {/* Real-time Wallet Balance Pill ($0.00 USDT + Deposit) */}
              <div className="flex items-center rounded-xl bg-[#1c1e26] border border-[#4ade80]/45 p-0.5">
                <button
                  type="button"
                  onClick={() => onOpenProfileDrawer('deposit')}
                  className="min-h-[34px] px-2.5 rounded-lg hover:bg-[#252834] font-mono text-xs sm:text-sm font-extrabold text-white tabular-nums whitespace-nowrap transition-colors"
                >
                  {formatUsdt(wallet.usdtBalance)}{' '}
                  <span className="text-[#4ade80] text-[11px]">USDT</span>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenProfileDrawer('deposit')}
                  className="min-h-[34px] px-2.5 sm:px-3 rounded-lg bg-[#4ade80] hover:brightness-110 text-[#15161b] font-extrabold text-xs flex items-center gap-1 whitespace-nowrap transition-all active:scale-95"
                >
                  <Plus className="w-3.5 h-3.5 stroke-[2.8]" />
                  <span>Deposit</span>
                </button>
              </div>

              {/* Profile / Wallet Button */}
              <button
                type="button"
                onClick={() => onOpenProfileDrawer('none')}
                className="min-h-[38px] px-2.5 rounded-xl bg-[#1c1e26] hover:bg-[#252834] border border-[#2a2c38] flex items-center gap-2 whitespace-nowrap transition-colors"
              >
                <div className="w-6 h-6 rounded-md bg-[#4ade80] flex items-center justify-center font-display text-[10px] font-black text-[#15161b] shrink-0">
                  {avatarInitials}
                </div>
                <span className="hidden sm:inline font-mono text-xs font-semibold text-slate-200">
                  {wallet.address ? shortenAddress(wallet.address) : 'Wallet'}
                </span>
                <User className="w-3.5 h-3.5 text-slate-400 sm:hidden" />
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={onOpenLoginModal}
              className="min-h-[38px] px-4 rounded-xl bg-[#4ade80] hover:brightness-110 text-[#15161b] font-extrabold text-xs sm:text-sm flex items-center gap-1.5 whitespace-nowrap transition-all active:scale-95 shrink-0"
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
