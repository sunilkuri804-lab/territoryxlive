import React from 'react';
import { Castle, Search, Sword, Trophy, Wallet, X } from 'lucide-react';
import { ActiveTab } from '../types/territory';

interface BottomNavDockProps {
  activeTab: ActiveTab;
  isSearchOpen: boolean;
  onSelectArena: () => void;
  onSelectField: () => void;
  onSelectTrophy: () => void;
  onSelectWallet: () => void;
  onToggleSearch: () => void;
}

export const BottomNavDock: React.FC<BottomNavDockProps> = ({
  activeTab,
  isSearchOpen,
  onSelectArena,
  onSelectField,
  onSelectTrophy,
  onSelectWallet,
  onToggleSearch,
}) => {
  const navItems = [
    {
      id: 'arena' as const,
      label: 'Arena',
      icon: Sword,
      active: activeTab === 'map',
      onClick: onSelectArena,
    },
    {
      id: 'field' as const,
      label: 'Field',
      icon: Castle,
      active: activeTab === 'field',
      onClick: onSelectField,
    },
    {
      id: 'trophy' as const,
      label: 'Trophy Cup',
      icon: Trophy,
      active: activeTab === 'trophy',
      onClick: onSelectTrophy,
    },
    {
      id: 'wallet' as const,
      label: 'Wallet',
      icon: Wallet,
      active: activeTab === 'wallet',
      onClick: onSelectWallet,
    },
  ];

  return (
    <div className="fixed bottom-4 left-0 right-0 z-40 px-4 pointer-events-none">
      <div className="max-w-md mx-auto flex items-center justify-between gap-3 pointer-events-auto">
        {/* Floating 4-Icon Pill Dock (Sword, Castle, Trophy, Wallet) */}
        <nav
          aria-label="Primary Navigation"
          className="flex-1 h-14 bg-[#111216]/95 backdrop-blur-2xl rounded-full px-1.5 grid grid-cols-4 items-center gap-1 shadow-[0_16px_48px_rgba(0,0,0,0.92)] border border-white/[0.12]"
        >
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                aria-label={item.label}
                title={item.label}
                onClick={item.onClick}
                className={`h-11 rounded-full flex items-center justify-center transition-all active:scale-95 ${
                  item.active
                    ? 'bg-white text-black shadow-[0_4px_16px_rgba(255,255,255,0.18)]'
                    : 'text-slate-400 hover:text-white hover:bg-white/[0.06]'
                }`}
              >
                <Icon className="w-5 h-5 shrink-0" strokeWidth={item.active ? 2.4 : 2} />
              </button>
            );
          })}
        </nav>

        {/* Circular Search Button on Bottom Right */}
        <button
          type="button"
          aria-label={isSearchOpen ? 'Close search' : 'Search Empires'}
          title={isSearchOpen ? 'Close search' : 'Search Empires'}
          onClick={onToggleSearch}
          className={`w-14 h-14 rounded-full backdrop-blur-2xl border flex items-center justify-center shrink-0 shadow-[0_16px_48px_rgba(0,0,0,0.92)] transition-all active:scale-95 ${
            isSearchOpen
              ? 'bg-[#4ade80] border-[#4ade80] text-black'
              : 'bg-[#111216]/95 border-white/[0.12] text-white hover:border-white/30'
          }`}
        >
          {isSearchOpen ? (
            <X className="w-5 h-5 stroke-[2.5]" />
          ) : (
            <Search className="w-5 h-5 stroke-[2.2]" />
          )}
        </button>
      </div>
    </div>
  );
};
