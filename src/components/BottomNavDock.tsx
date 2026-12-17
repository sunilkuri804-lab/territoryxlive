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
      activeStyle: 'bg-[#4ade80] text-[#15161b]',
    },
    {
      id: 'create' as const,
      label: 'Create',
      icon: PlusCircle,
      active: false,
      onClick: onTriggerCreate,
      activeStyle: 'bg-[#facc15] text-[#15161b]',
    },
    {
      id: 'field' as const,
      label: 'Field',
      icon: Grid2X2,
      active: activeTab === 'field' && !isWalletOpen,
      onClick: () => onSelectTab('field'),
      activeStyle: 'bg-[#4ade80] text-[#15161b]',
    },
    {
      id: 'wallet' as const,
      label: 'Wallet',
      icon: Wallet,
      active: isWalletOpen,
      onClick: onTriggerWallet,
      activeStyle: 'bg-[#4ade80] text-[#15161b]',
    },
    ...(isAdmin
      ? [
          {
            id: 'admin' as const,
            label: 'Admin',
            icon: ShieldCheck,
            active: activeTab === 'admin' && !isWalletOpen,
            onClick: () => onSelectTab('admin'),
            activeStyle: 'bg-[#facc15] text-[#15161b]',
          },
        ]
      : []),
  ];

  return (
    <nav
      aria-label="Primary Navigation"
      className="fixed bottom-3 left-1/2 -translate-x-1/2 z-40 w-[calc(100%-24px)] max-w-xl"
    >
      <div
        className={`bg-[#1c1e26]/95 backdrop-blur-md rounded-2xl p-1.5 grid gap-1 shadow-[0_16px_45px_rgba(0,0,0,0.75)] border border-[#2f3241] ${
          isAdmin ? 'grid-cols-5' : 'grid-cols-4'
        }`}
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const highlightAdmin = item.id === 'admin' && !item.active;
          return (
            <button
              key={item.id}
              type="button"
              onClick={item.onClick}
              className={`relative min-h-[50px] rounded-xl flex flex-col items-center justify-center gap-1 px-1 transition-all active:scale-95 ${
                item.active
                  ? `${item.activeStyle} font-extrabold`
                  : highlightAdmin
                    ? 'text-[#facc15] hover:bg-[#252834] border border-[#facc15]/40 font-semibold'
                    : 'text-slate-400 hover:text-white hover:bg-[#252834] font-semibold'
              }`}
            >
              <Icon className="w-4 h-4 sm:w-5 sm:h-5 shrink-0" />
              <span className="text-[10px] sm:text-[11px] tracking-tight whitespace-nowrap">
                {item.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};
