import React from 'react';
import { Swords, ArrowUpRight, ArrowDownRight, Sparkles } from 'lucide-react';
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
      default:
        return {
          label: 'LAUNCH',
          cls: 'text-[#15161b] bg-[#facc15] border-[#facc15]',
          Icon: Sparkles,
        };
    }
  };

  return (
    <div className="rounded-full bg-[#0b0c10] border border-white/[0.08] h-9 flex items-center overflow-hidden">
      <div className="px-3.5 h-full bg-[#000000] border-r border-white/[0.08] flex items-center gap-1.5 shrink-0">
        <span className="relative flex h-2 w-2">
          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#4ade80] opacity-75" />
          <span className="relative inline-flex rounded-full h-2 w-2 bg-[#4ade80]" />
        </span>
        <Swords className="w-3 h-3 text-[#4ade80] shrink-0" />
        <span className="font-mono text-[10px] font-extrabold tracking-wider text-[#4ade80] whitespace-nowrap">
          LIVE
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
                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full border font-mono text-[9px] font-extrabold ${badge.cls}`}
                >
                  <Icon className="w-2.5 h-2.5 shrink-0" />
                  <span>{badge.label}</span>
                </span>
                <span className="text-slate-200 font-medium">{ev.summary}</span>
                <span className="text-white/20 ml-1.5 font-mono" aria-hidden="true">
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
