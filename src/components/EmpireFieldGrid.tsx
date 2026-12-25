import React, { useMemo, useState } from 'react';
import { ArrowUpRight, Crown, Plus, Swords, User } from 'lucide-react';
import { BONDING_CURVE_CAP_SHARES, TOTAL_PLOT_SUPPLY } from '../config/constants';
import { Plot } from '../types/territory';
import { formatCompactUsdt, formatUsdt, shortenAddress } from '../utils/bondingCurve';
import { EmpireAvatar } from './EmpireAvatar';

interface EmpireFieldGridProps {
  plots: Plot[];
  recentTradeFlash?: { empireKey: string; side: 'buy' | 'sell'; nonce: number } | null;
  onOpenTradePage: (plot: Plot) => void;
  onCreateOnPlot: (coord: string, row: number, col: number) => void;
}

const ROW_LABELS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'];

export const EmpireFieldGrid: React.FC<EmpireFieldGridProps> = ({
  plots,
  recentTradeFlash,
  onOpenTradePage,
  onCreateOnPlot,
}) => {
  const [inspectedCoord, setInspectedCoord] = useState<string | null>(null);

  // Map all 100 coordinates (A1..J10) to created Empires
  const { cellByCoord, topEmpireId, topEmpirePlot, occupiedCount } = useMemo(() => {
    const claimedList = plots.filter((p) => p.claimed);
    let bestId: string | null = null;
    let bestPlot: Plot | null = null;
    let bestMc = -1;
    for (const emp of claimedList) {
      const mc = emp.currentPrice * (emp.totalSupply || TOTAL_PLOT_SUPPLY);
      if (mc > bestMc) {
        bestMc = mc;
        bestId = emp.empireId || emp.id;
        bestPlot = emp;
      }
    }

    const map = new Map<string, Plot>();
    const usedCoords = new Set<string>();

    // First pass: place Empires using Supabase plot_index (0..99) or valid A1..J10 coordinate
    for (const emp of claimedList) {
      if (
        emp.plotIndex !== undefined &&
        emp.plotIndex >= 0 &&
        emp.plotIndex < 100
      ) {
        const r = Math.floor(emp.plotIndex / 10);
        const c = emp.plotIndex % 10;
        const coordFromIdx = `${ROW_LABELS[r]}${c + 1}`;
        if (!usedCoords.has(coordFromIdx)) {
          map.set(coordFromIdx, { ...emp, row: r, col: c, coord: coordFromIdx });
          usedCoords.add(coordFromIdx);
          continue;
        }
      }
      if (
        emp.row >= 0 &&
        emp.row < 10 &&
        emp.col >= 0 &&
        emp.col < 10 &&
        /^[A-J](10|[1-9])$/.test(emp.coord) &&
        !usedCoords.has(emp.coord)
      ) {
        map.set(emp.coord, emp);
        usedCoords.add(emp.coord);
      }
    }

    // Second pass: deterministically assign remaining Empires to next open plot
    let nextIdx = 0;
    for (const emp of claimedList) {
      const alreadyPlaced = Array.from(map.values()).some(
        (v) => (v.empireId || v.id) === (emp.empireId || emp.id)
      );
      if (alreadyPlaced) continue;
      while (nextIdx < 100) {
        const r = Math.floor(nextIdx / 10);
        const c = nextIdx % 10;
        const coord = `${ROW_LABELS[r]}${c + 1}`;
        nextIdx++;
        if (!usedCoords.has(coord)) {
          map.set(coord, { ...emp, row: r, col: c, coord });
          usedCoords.add(coord);
          break;
        }
      }
    }

    // Sync topEmpirePlot with placed coord
    if (bestId) {
      const placedKing = Array.from(map.values()).find(
        (p) => (p.empireId || p.id) === bestId
      );
      if (placedKing) bestPlot = placedKing;
    }

    return {
      cellByCoord: map,
      topEmpireId: bestId,
      topEmpirePlot: bestPlot,
      occupiedCount: map.size,
    };
  }, [plots]);

  const inspectedPlot = inspectedCoord ? cellByCoord.get(inspectedCoord) ?? null : null;

  return (
    <section className="w-full flex flex-col gap-3.5">
      {/* Header & Territory Counter */}
      <div className="rounded-2xl bg-[#090a0e] border border-white/[0.08] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Swords className="w-5 h-5 text-[#4ade80]" />
            <h2 className="font-display text-lg sm:text-xl font-extrabold text-white">
              10x10 Warfield Territory
            </h2>
          </div>
          <p className="text-xs text-slate-400 mt-1">
            100 live Empire plots. Tap any occupied warrior plot to trade or claim any open slot for $0.
          </p>
        </div>

        <div className="flex items-center gap-2.5 font-mono text-xs shrink-0">
          <div className="px-3 py-1.5 rounded-xl bg-black border border-white/[0.08] tabular-nums">
            <span className="text-slate-400">Active: </span>
            <span className="text-[#4ade80] font-bold">{occupiedCount}/100</span>
          </div>
          <div className="px-3 py-1.5 rounded-xl bg-black border border-white/[0.08] tabular-nums">
            <span className="text-slate-400">Open: </span>
            <span className="text-white font-bold">{100 - occupiedCount}</span>
          </div>
        </div>
      </div>

      {/* #1 King Plot Spotlight or Selected Plot Inspector */}
      {inspectedPlot ? (
        <div className="rounded-2xl bg-[#111319] border border-[#4ade80]/55 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <EmpireAvatar
              name={inspectedPlot.empireName}
              ticker={inspectedPlot.ticker}
              color={inspectedPlot.color}
              logoUrl={inspectedPlot.logoUrl}
              iconId={inspectedPlot.iconId}
              size="row54"
              shape="square"
            />
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-mono text-[11px] font-extrabold text-[#4ade80]">
                  PLOT {inspectedCoord}
                </span>
                <span className="font-display font-extrabold text-sm sm:text-base text-white truncate">
                  {inspectedPlot.empireName} (${inspectedPlot.ticker})
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 font-mono text-[11px] text-slate-300 mt-0.5">
                <span className="flex items-center gap-1 text-sky-300">
                  <User className="w-3 h-3" />
                  {shortenAddress(inspectedPlot.creatorWallet || inspectedPlot.ownerWallet)}
                </span>
                <span className="text-[#4ade80] font-bold tabular-nums">
                  MC {formatCompactUsdt(inspectedPlot.currentPrice * (inspectedPlot.totalSupply || TOTAL_PLOT_SUPPLY))}
                </span>
                <span className="text-slate-400 tabular-nums">
                  Curve {Math.min(100, Math.max(0, ((inspectedPlot.circulatingCurveShares || 0) / 980_000_000) * 100)).toFixed(1)}%
                </span>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onOpenTradePage(inspectedPlot)}
            className="min-h-[42px] px-4 rounded-xl bg-[#4ade80] hover:brightness-110 text-black font-extrabold text-xs flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition-all active:scale-95"
          >
            <span>Open Trading Page</span>
            <ArrowUpRight className="w-4 h-4 stroke-[2.5]" />
          </button>
        </div>
      ) : inspectedCoord ? (
        <div className="rounded-2xl bg-[#090a0e] border border-white/[0.08] p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="font-mono text-xs text-slate-300">
            Plot <strong className="text-[#4ade80]">{inspectedCoord}</strong> is unclaimed territory. Launch an Empire here for $0!
          </div>
          <button
            type="button"
            onClick={() => {
              const row = ROW_LABELS.indexOf(inspectedCoord[0]);
              const col = Math.max(0, parseInt(inspectedCoord.slice(1), 10) - 1);
              onCreateOnPlot(inspectedCoord, row, col);
            }}
            className="min-h-[40px] px-4 rounded-xl bg-[#4ade80] hover:brightness-110 text-black font-extrabold text-xs flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4 stroke-[2.5]" />
            <span>Create Empire on {inspectedCoord}</span>
          </button>
        </div>
      ) : topEmpirePlot ? (
        <div
          role="button"
          tabIndex={0}
          onClick={() => onOpenTradePage(topEmpirePlot)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onOpenTradePage(topEmpirePlot);
            }
          }}
          className="rounded-2xl bg-gradient-to-r from-[#1a1507] via-[#0d0e12] to-[#090a0e] border border-[#facc15]/55 px-3.5 py-2.5 flex items-center justify-between gap-3 cursor-pointer hover:border-[#facc15]"
        >
          <div className="flex items-center gap-3 min-w-0">
            <EmpireAvatar
              name={topEmpirePlot.empireName}
              ticker={topEmpirePlot.ticker}
              color="#facc15"
              logoUrl={topEmpirePlot.logoUrl}
              iconId={topEmpirePlot.iconId}
              size="row54"
              shape="square"
            />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <Crown className="w-3.5 h-3.5 text-[#facc15] fill-[#facc15] shrink-0" />
                <span className="font-mono text-[10px] font-extrabold text-[#facc15] uppercase">
                  #1 Warfield Crown · Plot {topEmpirePlot.coord}
                </span>
              </div>
              <div className="font-display text-sm sm:text-base font-extrabold text-white truncate">
                {topEmpirePlot.empireName} (${topEmpirePlot.ticker})
              </div>
            </div>
          </div>
          <div className="text-right shrink-0">
            <div className="font-display text-sm sm:text-base font-extrabold text-[#facc15] tabular-nums">
              {formatCompactUsdt(
                topEmpirePlot.currentPrice * (topEmpirePlot.totalSupply || TOTAL_PLOT_SUPPLY)
              )}
            </div>
            <div className="font-mono text-[10px] text-slate-400">Market Cap</div>
          </div>
        </div>
      ) : null}

      {/* 10x10 Territory Grid */}
      <div className="rounded-2xl bg-[#090a0e] border border-white/[0.08] p-2.5 sm:p-4 overflow-x-auto">
        <div className="min-w-[680px] grid grid-cols-10 gap-1.5 sm:gap-2">
          {ROW_LABELS.map((rowChar) =>
            Array.from({ length: 10 }, (_, cIdx) => {
              const coord = `${rowChar}${cIdx + 1}`;
              const emp = cellByCoord.get(coord);
              const isSelected = inspectedCoord === coord;

              if (emp) {
                const key = emp.empireId || emp.id;
                const isKing = topEmpireId === key;
                const marketCap = emp.currentPrice * (emp.totalSupply || TOTAL_PLOT_SUPPLY);
                const bondingPct = Math.min(
                  100,
                  Math.round((emp.circulatingCurveShares / BONDING_CURVE_CAP_SHARES) * 100)
                );
                const founder = emp.creatorWallet || emp.ownerWallet;
                const flashSide =
                  recentTradeFlash && recentTradeFlash.empireKey === key
                    ? recentTradeFlash.side
                    : null;

                return (
                  <button
                    key={`${coord}-${flashSide ? recentTradeFlash?.nonce : 'base'}`}
                    type="button"
                    title={`${emp.empireName} ($${emp.ticker}) · Founder: ${shortenAddress(founder)} · MC ${formatCompactUsdt(marketCap)}`}
                    onClick={() => {
                      setInspectedCoord(coord);
                      onOpenTradePage(emp);
                    }}
                    className={`group relative aspect-square rounded-xl p-1 flex flex-col items-center justify-between overflow-hidden transition-transform hover:scale-[1.04] active:scale-95 ${
                      flashSide === 'buy'
                        ? 'animate-price-flash-green border-2 border-[#4ade80] bg-[#0e1611]'
                        : flashSide === 'sell'
                          ? 'animate-price-flash-red border-2 border-[#f87171] bg-[#160e0e]'
                          : isKing
                            ? 'border-2 border-[#facc15] bg-gradient-to-b from-[#211a07] via-[#120f07] to-[#090a0e] animate-king-gold-glow'
                            : isSelected
                              ? 'border-2 border-[#4ade80] bg-[#111514]'
                              : 'border border-white/[0.09] bg-[#101217] hover:border-[#4ade80]/70'
                    }`}
                  >
                    <div className="w-full flex items-center justify-between gap-0.5 text-[8px] font-mono leading-none px-0.5">
                      <span className={isKing ? 'text-[#facc15] font-bold' : 'text-slate-500'}>
                        {coord}
                      </span>
                      {isKing ? (
                        <span className="inline-flex items-center gap-0.5 text-[#facc15] font-black">
                          <Crown className="w-2.5 h-2.5 fill-[#facc15]" />
                          <span>#1</span>
                        </span>
                      ) : (
                        <span className="text-[#4ade80] font-bold">{bondingPct}%</span>
                      )}
                    </div>

                    {/* Warrior Cartoon Avatar */}
                    <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg overflow-hidden shrink-0">
                      <EmpireAvatar
                        name={emp.empireName}
                        ticker={emp.ticker}
                        color={isKing ? '#facc15' : emp.color}
                        logoUrl={emp.logoUrl}
                        iconId={emp.iconId}
                        size="full"
                        shape="square"
                      />
                    </div>

                    <div className="w-full text-center leading-tight px-0.5">
                      <div className="font-display text-[9px] sm:text-[10px] font-black text-white truncate">
                        ${emp.ticker}
                      </div>
                      <div
                        className={`font-mono text-[8px] font-bold truncate tabular-nums ${
                          isKing ? 'text-[#facc15]' : 'text-[#4ade80]'
                        }`}
                      >
                        {formatCompactUsdt(marketCap)}
                      </div>
                    </div>
                  </button>
                );
              }

              return (
                <button
                  key={coord}
                  type="button"
                  onClick={() => setInspectedCoord(coord)}
                  title={`Plot ${coord} (Unclaimed)`}
                  className={`aspect-square rounded-xl border border-dashed p-1 flex flex-col items-center justify-between transition-colors ${
                    isSelected
                      ? 'bg-[#4ade80]/10 border-[#4ade80] text-[#4ade80]'
                      : 'bg-[#050608] hover:bg-[#111319] border-white/[0.08] hover:border-[#4ade80]/45 text-slate-600 hover:text-slate-300'
                  }`}
                >
                  <span className="self-start font-mono text-[8px] leading-none px-0.5">
                    {coord}
                  </span>
                  <Plus className="w-3 h-3 opacity-40" />
                  <span className="font-mono text-[7px] opacity-55">OPEN</span>
                </button>
              );
            })
          )}
        </div>
      </div>
    </section>
  );
};
