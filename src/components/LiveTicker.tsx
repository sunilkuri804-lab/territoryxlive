import React, { useMemo } from 'react';
import { ArrowDownRight, ArrowUpRight, Crown, Sparkles, Swords } from 'lucide-react';
import { TOTAL_PLOT_SUPPLY } from '../config/constants';
import { ActivityEvent, Plot } from '../types/territory';
import { formatCompactUsdt, formatUsdt } from '../utils/bondingCurve';

interface LiveTickerProps {
  events: ActivityEvent[];
  plots: Plot[];
  onSelectPlot?: (plot: Plot, initialTab?: 'buy' | 'sell') => void;
}

interface TickerAlertItem {
  id: string;
  badge: 'BUY' | 'SELL' | 'LAUNCH' | 'KING' | 'ARENA';
  text: string;
  plot?: Plot;
  side?: 'buy' | 'sell';
}

export const LiveTicker: React.FC<LiveTickerProps> = ({
  events,
  plots,
  onSelectPlot,
}) => {
  const alertItems: TickerAlertItem[] = useMemo(() => {
    const plotByKey = new Map<string, Plot>();
    let kingPlot: Plot | null = null;
    let bestMc = -1;
    let occupied = 0;

    for (const p of plots) {
      if (!p.claimed) continue;
      occupied += 1;
      const key = p.empireId || p.id;
      plotByKey.set(key, p);
      if (p.ticker) plotByKey.set(p.ticker, p);
      const mc = p.currentPrice * (p.totalSupply || TOTAL_PLOT_SUPPLY);
      if (mc > bestMc) {
        bestMc = mc;
        kingPlot = p;
      }
    }

    const items: TickerAlertItem[] = [];

    if (kingPlot) {
      items.push({
        id: `king-${kingPlot.id}`,
        badge: 'KING',
        text: `#1 King ${kingPlot.empireName} ($${kingPlot.ticker}) leads Warfield at ${formatCompactUsdt(bestMc)} MC`,
        plot: kingPlot,
        side: 'buy',
      });
    }

    for (const ev of events.slice(0, 14)) {
      const targetPlot =
        (ev.empireId ? plotByKey.get(ev.empireId) : undefined) ||
        plotByKey.get(ev.ticker);
      items.push({
        id: ev.id,
        badge: ev.type === 'BUY' ? 'BUY' : ev.type === 'SELL' ? 'SELL' : 'LAUNCH',
        text: ev.summary || `${ev.empireName} ($${ev.ticker}) ${formatUsdt(ev.usdtAmount)}`,
        plot: targetPlot,
        side: ev.type === 'SELL' ? 'sell' : 'buy',
      });
    }

    if (events.length === 0) {
      items.push({
        id: 'arena-battle-status',
        badge: 'ARENA',
        text: `${occupied}/100 Warfield Plots Active · 0.3% Creator Rewards on every Buy & Sell`,
      });
    }

    return items;
  }, [events, plots]);

  if (alertItems.length === 0) return null;

  const doubled = [...alertItems, ...alertItems];

  const getBadgeStyle = (badge: TickerAlertItem['badge']) => {
    switch (badge) {
      case 'BUY':
        return {
          label: 'BUY',
          cls: 'text-black bg-[#4ade80]',
          Icon: ArrowUpRight,
        };
      case 'SELL':
        return {
          label: 'SELL',
          cls: 'text-black bg-[#f87171]',
          Icon: ArrowDownRight,
        };
      case 'KING':
        return {
          label: 'KING #1',
          cls: 'text-black bg-[#facc15]',
          Icon: Crown,
        };
      case 'LAUNCH':
        return {
          label: 'NEW',
          cls: 'text-black bg-[#facc15]',
          Icon: Sparkles,
        };
      case 'ARENA':
      default:
        return {
          label: 'WARFIELD',
          cls: 'text-[#4ade80] bg-[#4ade80]/15 border border-[#4ade80]/40',
          Icon: Swords,
        };
    }
  };

  return (
    <div
      aria-label="Live Trade and Battle Alerts"
      className="rounded-full bg-[#090a0e] border border-white/[0.08] h-9 flex items-center overflow-hidden"
    >
      <div className="px-3 h-full bg-black border-r border-white/[0.08] flex items-center gap-1.5 shrink-0">
        <span className="relative flex h-2 w-2">
          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#4ade80] opacity-75" />
          <span className="relative inline-flex rounded-full h-2 w-2 bg-[#4ade80]" />
        </span>
        <Swords className="w-3.5 h-3.5 text-[#4ade80] shrink-0" />
        <span className="font-mono text-[10px] font-extrabold tracking-wider text-white whitespace-nowrap">
          LIVE
        </span>
      </div>

      <div className="flex-1 overflow-hidden">
        <div className="animate-ticker items-center gap-5 px-4 text-xs">
          {doubled.map((item, index) => {
            const style = getBadgeStyle(item.badge);
            const Icon = style.Icon;
            return (
              <button
                key={`${item.id}-${index}`}
                type="button"
                disabled={!item.plot || !onSelectPlot}
                onClick={() => {
                  if (item.plot && onSelectPlot) {
                    onSelectPlot(item.plot, item.side ?? 'buy');
                  }
                }}
                className={`flex items-center gap-2 whitespace-nowrap shrink-0 text-left ${
                  item.plot && onSelectPlot
                    ? 'hover:text-[#4ade80] cursor-pointer'
                    : 'cursor-default'
                }`}
              >
                <span
                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded font-mono text-[9px] font-extrabold leading-none ${style.cls}`}
                >
                  <Icon className="w-2.5 h-2.5 shrink-0" />
                  <span>{style.label}</span>
                </span>
                <span className="text-slate-200 font-medium text-[11px] font-mono">
                  {item.text}
                </span>
                <span className="text-white/20 ml-1 font-mono" aria-hidden="true">
                  ·
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
