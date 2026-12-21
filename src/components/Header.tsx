import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  Bell,
  Crown,
  HelpCircle,
  LogIn,
  Settings2,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { ADMIN_FEE_WALLET } from '../config/constants';
import { ActivityEvent, Plot, WalletState } from '../types/territory';
import { formatUsdt, shortenAddress } from '../utils/bondingCurve';

interface HeaderProps {
  wallet: WalletState;
  isAdmin: boolean;
  activities: ActivityEvent[];
  plots: Plot[];
  onSelectPlot: (plot: Plot, initialTab?: 'buy' | 'sell') => void;
  onOpenHowItWorks: () => void;
  onOpenLoginModal: () => void;
  onOpenProfileDrawer: (initialAction?: 'none' | 'deposit') => void;
  onOpenAdminTreasury: () => void;
  connectedPhantomAddress?: string | null;
  onOpenMeteoraVault?: (tab: 'launch' | 'trade' | 'config') => void;
}

function formatShortTimeAgo(ts: number): string {
  const sec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (sec < 30) return 'now';
  if (sec < 60) return `${sec}s`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h`;
  return `${Math.floor(hr / 24)}d`;
}

export const Header: React.FC<HeaderProps> = ({
  wallet,
  isAdmin,
  activities,
  plots,
  onSelectPlot,
  onOpenHowItWorks,
  onOpenLoginModal,
  onOpenProfileDrawer,
  onOpenAdminTreasury,
  connectedPhantomAddress = null,
  onOpenMeteoraVault,
}) => {
  const showAdminConfigButton =
    wallet.address === ADMIN_FEE_WALLET ||
    connectedPhantomAddress === ADMIN_FEE_WALLET;
  const [notifOpen, setNotifOpen] = useState(false);
  const [lastSeenCount, setLastSeenCount] = useState(0);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  const avatarInitials = (wallet.displayName || wallet.address || 'TX')
    .slice(0, 2)
    .toUpperCase();

  const recentNotifications = activities.slice(0, 12);
  const hasUnread = activities.length > lastSeenCount && activities.length > 0;

  useEffect(() => {
    if (!notifOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [notifOpen]);

  const handleToggleNotifs = () => {
    setNotifOpen((prev) => {
      const next = !prev;
      if (next) {
        setLastSeenCount(activities.length);
      }
      return next;
    });
  };

  return (
    <header className="sticky top-0 z-40 h-16 bg-black/90 backdrop-blur-xl border-b border-white/[0.08]">
      <div className="max-w-6xl mx-auto h-full px-3.5 sm:px-6 flex items-center justify-between gap-3">
        {/* Left: Circular User Avatar + Bold $0.00 Balance */}
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => (wallet.connected ? onOpenProfileDrawer('none') : onOpenLoginModal())}
            aria-label="Open Profile & Wallet"
            className="w-10 h-10 rounded-full bg-gradient-to-br from-[#4ade80] to-emerald-600 p-[2px] shrink-0 active:scale-95 transition-transform"
          >
            <div className="w-full h-full rounded-full bg-[#090a0d] flex items-center justify-center font-display text-xs font-black text-white">
              {avatarInitials}
            </div>
          </button>

          <button
            type="button"
            onClick={() => (wallet.connected ? onOpenProfileDrawer('none') : onOpenLoginModal())}
            className="text-left min-w-0 group"
          >
            <div className="flex items-baseline gap-1.5">
              <span className="font-display text-xl sm:text-2xl font-black tracking-tight text-white tabular-nums group-hover:text-[#4ade80] transition-colors">
                {wallet.connected ? formatUsdt(wallet.usdtBalance) : '$0.00'}
              </span>
              <span className="font-mono text-[10px] font-bold text-[#4ade80]">
                USDC
              </span>
            </div>
            <div className="flex items-center gap-1.5 font-mono text-[10px] text-slate-500 truncate">
              <span className="text-slate-400 font-semibold">TerritoryX</span>
              {wallet.address && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{shortenAddress(wallet.address)}</span>
                </>
              )}
            </div>
          </button>
        </div>

        {/* Right: Admin Config Setup (strictly 9XEcqn...CEt2) + Vault + Admin + Deposit + Bell */}
        <div className="flex items-center gap-2 shrink-0" ref={popoverRef}>
          {showAdminConfigButton && onOpenMeteoraVault && (
            <button
              type="button"
              onClick={() => onOpenMeteoraVault('config')}
              title="Admin Config Setup — Meteora Partner Config"
              className="min-h-[38px] px-3 rounded-full bg-[#facc15] hover:brightness-110 text-black font-display text-xs font-extrabold flex items-center gap-1.5 whitespace-nowrap transition-all active:scale-95"
            >
              <Settings2 className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden md:inline">Admin Config Setup</span>
            </button>
          )}

          {onOpenMeteoraVault && (
            <button
              type="button"
              onClick={() => onOpenMeteoraVault('launch')}
              title="Meteora Locked Vault — Launch & Trade SOL"
              className="min-h-[38px] px-3 rounded-full bg-[#4ade80]/15 hover:bg-[#4ade80]/25 border border-[#4ade80]/40 text-xs font-extrabold text-[#4ade80] flex items-center gap-1.5 whitespace-nowrap transition-all active:scale-95"
            >
              <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">Vault</span>
            </button>
          )}

          {isAdmin && (
            <button
              type="button"
              onClick={onOpenAdminTreasury}
              title="Open Admin Treasury"
              className="min-h-[38px] px-3 rounded-full bg-[#facc15]/15 hover:bg-[#facc15]/25 border border-[#facc15]/45 text-xs font-extrabold text-[#facc15] flex items-center gap-1.5 whitespace-nowrap transition-all active:scale-95"
            >
              <Crown className="w-3.5 h-3.5 text-[#facc15] shrink-0" />
              <span className="hidden sm:inline">Admin</span>
            </button>
          )}

          {wallet.connected ? (
            <button
              type="button"
              onClick={() => onOpenProfileDrawer('deposit')}
              className="min-h-[38px] px-4 sm:px-5 rounded-full bg-white hover:bg-slate-100 text-black font-display font-extrabold text-xs sm:text-sm whitespace-nowrap transition-all active:scale-95 shadow-[0_0_20px_rgba(255,255,255,0.16)]"
            >
              Deposit
            </button>
          ) : (
            <button
              type="button"
              onClick={onOpenLoginModal}
              className="min-h-[38px] px-4 rounded-full bg-white hover:bg-slate-100 text-black font-display font-extrabold text-xs sm:text-sm flex items-center gap-1.5 whitespace-nowrap transition-all active:scale-95"
            >
              <LogIn className="w-3.5 h-3.5 stroke-[2.5]" />
              <span>Log in</span>
            </button>
          )}

          {/* Functional Notification Bell + Activity Popover */}
          <div className="relative">
            <button
              type="button"
              onClick={handleToggleNotifs}
              aria-label="Notifications and Live Alerts"
              className="relative w-10 h-10 rounded-full bg-[#111216] hover:bg-[#1a1c22] border border-white/[0.1] text-slate-200 flex items-center justify-center transition-colors active:scale-95"
            >
              <Bell className="w-4 h-4" />
              {hasUnread && (
                <span className="absolute top-2 right-2.5 w-2 h-2 rounded-full bg-[#4ade80] ring-2 ring-[#111216]" />
              )}
            </button>

            {notifOpen && (
              <div className="absolute right-0 mt-2 w-80 sm:w-96 rounded-2xl bg-[#0d0e12] border border-white/[0.12] shadow-[0_24px_70px_rgba(0,0,0,0.95)] overflow-hidden z-50">
                <div className="px-4 py-3 border-b border-white/[0.08] flex items-center justify-between">
                  <span className="font-display text-sm font-bold text-white">
                    Live Arena Alerts
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setNotifOpen(false);
                        onOpenHowItWorks();
                      }}
                      className="inline-flex items-center gap-1 text-[11px] font-mono text-[#4ade80] hover:underline"
                    >
                      <HelpCircle className="w-3 h-3" />
                      <span>how it works</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setNotifOpen(false)}
                      aria-label="Close alerts"
                      className="w-7 h-7 rounded-full hover:bg-white/10 text-slate-400 flex items-center justify-center"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="max-h-80 overflow-y-auto divide-y divide-white/[0.06]">
                  {recentNotifications.length === 0 ? (
                    <div className="p-6 text-center text-xs font-mono text-slate-500">
                      No recent trades or launches yet.
                    </div>
                  ) : (
                    recentNotifications.map((act) => {
                      const targetPlot = plots.find(
                        (p) =>
                          (p.empireId || p.id) === act.empireId ||
                          (p.ticker === act.ticker && p.coord === act.coord)
                      );
                      const isBuy = act.type === 'BUY';
                      const isSell = act.type === 'SELL';
                      return (
                        <button
                          key={act.id}
                          type="button"
                          onClick={() => {
                            if (targetPlot) {
                              setNotifOpen(false);
                              onSelectPlot(targetPlot, isSell ? 'sell' : 'buy');
                            }
                          }}
                          className="w-full px-4 py-3 text-left hover:bg-white/[0.04] transition-colors flex items-start gap-3"
                        >
                          <div
                            className={`mt-0.5 w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${
                              isBuy
                                ? 'bg-[#4ade80]/15 text-[#4ade80]'
                                : isSell
                                  ? 'bg-[#f87171]/15 text-[#f87171]'
                                  : 'bg-[#facc15]/15 text-[#facc15]'
                            }`}
                          >
                            {isBuy ? (
                              <ArrowUpRight className="w-3.5 h-3.5" />
                            ) : isSell ? (
                              <ArrowDownRight className="w-3.5 h-3.5" />
                            ) : (
                              <Sparkles className="w-3.5 h-3.5" />
                            )}
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-mono text-[11px] font-bold text-white truncate">
                                {act.empireName} (${act.ticker})
                              </span>
                              <span className="font-mono text-[10px] text-slate-500 shrink-0">
                                {formatShortTimeAgo(act.timestamp)}
                              </span>
                            </div>
                            <p className="text-xs text-slate-400 mt-0.5 line-clamp-2">
                              {act.summary}
                            </p>
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  );
};
