import React from 'react';
import { Swords, ArrowUpRight, ArrowDownRight, Sparkles, Sliders } from 'lucide-react';
import { ActivityEvent } from '../types/territory';

interface LiveTickerProps {
  events: ActivityEvent[];
}

export const LiveTicker: React.FC<LiveTickerProps> = ({ events }) => {
  if (events.length === 0) return null;

  const doubled = [...events, ...events];

  const getFeedBadge = (type: ActivityEvent['type']) => {
    switch (type) {
      case 'BUY':
        return {
          label: 'BUY',
          cls: 'text-[#15161b] bg-[#4ade80] border-[#4ade80]',
          Icon: ArrowUpRight,
        };
      case 'SELL':
        return {
          label: 'SELL',
          cls: 'text-[#15161b] bg-[#f87171] border-[#f87171]',
          Icon: ArrowDownRight,
        };
      case 'MINT':
        return {
          label: 'MINT',
          cls: 'text-[#15161b] bg-[#facc15] border-[#facc15]',
          Icon: Sparkles,
        };
      case 'POOL':
        return {
          label: 'POOL',
          cls: 'text-[#4ade80] bg-[#4ade80]/15 border-[#4ade80]/45',
          Icon: Sliders,
        };
      case 'RAID':
      default:
        return {
          label: 'RAID',
          cls: 'text-[#facc15] bg-[#facc15]/15 border-[#facc15]/45',
          Icon: Swords,
        };
    }
  };

  return (
    <div className="rounded-xl bg-[#1c1e26] border border-[#2a2c38] h-10 flex items-center overflow-hidden">
      <div className="px-3.5 h-full bg-[#15161b] border-r border-[#2a2c38] flex items-center gap-2 shrink-0">
        <Swords className="w-3.5 h-3.5 text-[#4ade80] shrink-0" />
        <span className="font-mono text-[10px] sm:text-[11px] font-extrabold tracking-wider text-[#4ade80] whitespace-nowrap">
          LIVE TRADES
        </span>
      </div>

      <div className="flex-1 overflow-hidden">
        <div className="animate-ticker items-center gap-5 px-4 text-xs">
          {doubled.map((ev, index) => {
            const badge = getFeedBadge(ev.type);
            const Icon = badge.Icon;
            return (
              <div
                key={`${ev.id}-${index}`}
                className="flex items-center gap-2 whitespace-nowrap shrink-0"
              >
                <span
                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border font-mono text-[10px] font-extrabold ${badge.cls}`}
                >
                  <Icon className="w-2.5 h-2.5 shrink-0" />
                  <span>{badge.label}</span>
                </span>
                <span className="text-slate-100 font-medium">{ev.summary}</span>
                <span className="text-[#2f3241] ml-1.5 font-mono" aria-hidden="true">
                  ·
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
