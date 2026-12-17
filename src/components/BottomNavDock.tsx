import React from 'react';
import { Flame, Grid2X2, PlusCircle, ShieldCheck, Wallet } from 'lucide-react';
import { ActiveTab } from '../types/territory';

interface BottomNavDockProps {
  activeTab: ActiveTab;
  isWalletOpen: boolean;
  onSelectTab: (tab: ActiveTab) => void;
  onTriggerCreate: () => void;
  onTriggerWallet: () => void;
  isAdmin: boolean;
}

export const BottomNavDock: React.FC<BottomNavDockProps> = ({
  activeTab,
  isWalletOpen,
  onSelectTab,
  onTriggerCreate,
  onTriggerWallet,
  isAdmin,
}) => {
  const navItems = [
    {
      id: 'map' as const,
      label: 'Arena',
      icon: Flame,
      active: activeTab === 'map' && !isWalletOpen,
      onClick: () => onSelectTab('map'),
    },
    {
      id: 'field' as const,
      label: 'Field',
      icon: Grid2X2,
      active: activeTab === 'field' && !isWalletOpen,
      onClick: () => onSelectTab('field'),
    },
    {
      id: 'create' as const,
      label: 'Create',
      icon: PlusCircle,
      active: false,
      isCreate: true,
      onClick: onTriggerCreate,
    },
    {
      id: 'wallet' as const,
      label: 'Wallet',
      icon: Wallet,
      active: isWalletOpen,
      onClick: onTriggerWallet,
    },
    ...(isAdmin
      ? [
          {
            id: 'admin' as const,
            label: 'Admin',
            icon: ShieldCheck,
            active: activeTab === 'admin' && !isWalletOpen,
            isAdminBtn: true,
            onClick: () => onSelectTab('admin'),
          },
        ]
      : []),
  ];

  return (
    <nav
      aria-label="Primary Navigation"
      className="fixed bottom-3.5 left-1/2 -translate-x-1/2 z-40 w-[calc(100%-24px)] max-w-md"
    >
      <div
        className={`bg-[#111217]/90 backdrop-blur-2xl rounded-full p-1.5 grid gap-1 shadow-[0_18px_50px_rgba(0,0,0,0.92)] border border-white/[0.12] ${
          isAdmin ? 'grid-cols-5' : 'grid-cols-4'
        }`}
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const isCreate = 'isCreate' in item && item.isCreate;
          const isAdminBtn = 'isAdminBtn' in item && item.isAdminBtn;

          return (
            <button
              key={item.id}
              type="button"
              onClick={item.onClick}
              className={`min-h-[44px] rounded-full flex flex-col items-center justify-center gap-0.5 px-1 transition-all active:scale-95 ${
                item.active
                  ? isAdminBtn
                    ? 'bg-[#facc15] text-black font-extrabold'
                    : 'bg-white text-black font-extrabold shadow-[0_4px_16px_rgba(255,255,255,0.2)]'
                  : isCreate
                    ? 'text-[#4ade80] hover:bg-white/[0.06] font-bold'
                    : isAdminBtn
                      ? 'text-[#facc15] hover:bg-white/[0.06] font-semibold'
                      : 'text-slate-400 hover:text-white hover:bg-white/[0.06] font-semibold'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span className="text-[10px] tracking-tight leading-none whitespace-nowrap">
                {item.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};
