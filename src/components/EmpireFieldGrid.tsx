import React, { useMemo, useState } from 'react';
import { ArrowUpRight, Crown, Grid2X2, Plus, User } from 'lucide-react';
import { BONDING_CURVE_CAP_SHARES, TOTAL_PLOT_SUPPLY } from '../config/constants';
import { Plot } from '../types/territory';
import { formatCompactUsdt, formatUsdt, shortenAddress } from '../utils/bondingCurve';
import { EmpireAvatar } from './EmpireAvatar';

interface EmpireFieldGridProps {
  plots: Plot[];
  onOpenTradePage: (plot: Plot) => void;
  onCreateOnPlot: (coord: string, row: number, col: number) => void;
}

const ROW_LABELS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'];

export const EmpireFieldGrid: React.FC<EmpireFieldGridProps> = ({
  plots,
  onOpenTradePage,
  onCreateOnPlot,
}) => {
  const [inspectedCoord, setInspectedCoord] = useState<string | null>(null);

  // Map all 100 coordinates (A1..J10) to created Empires
  const { cellByCoord, topEmpireId, occupiedCount } = useMemo(() => {
    const claimedList = plots.filter((p) => p.claimed);
    let bestId: string | null = null;
    let bestMc = -1;
    for (const emp of claimedList) {
      const mc = emp.currentPrice * (emp.totalSupply || TOTAL_PLOT_SUPPLY);
      if (mc > bestMc) {
        bestMc = mc;
        bestId = emp.empireId || emp.id;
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

    return {
      cellByCoord: map,
      topEmpireId: bestId,
      occupiedCount: map.size,
    };
  }, [plots]);

  const inspectedPlot = inspectedCoord ? cellByCoord.get(inspectedCoord) ?? null : null;

  return (
    <section className="w-full flex flex-col gap-4">
      {/* Header & Legend */}
      <div className="rounded-2xl bg-[#0d0e12] border border-white/[0.08] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Grid2X2 className="w-5 h-5 text-[#4ade80]" />
            <h2 className="font-display text-lg sm:text-xl font-extrabold text-white">
              🗺️ Field (10x10 Empire Ground)
            </h2>
          </div>
          <p className="text-xs text-slate-400 mt-1">
            100 on-chain territory plots. Tap any occupied Empire plot to reveal its founder and open its trading page.
          </p>
        </div>

        <div className="flex items-center gap-3 font-mono text-xs shrink-0">
          <div className="px-3 py-1.5 rounded-xl bg-[#15161b] border border-[#2a2c38] tabular-nums">
            <span className="text-slate-400">Occupied: </span>
            <span className="text-[#4ade80] font-bold">{occupiedCount}/100</span>
          </div>
          <div className="px-3 py-1.5 rounded-xl bg-[#15161b] border border-[#2a2c38] tabular-nums">
            <span className="text-slate-400">Open: </span>
            <span className="text-white font-bold">{100 - occupiedCount}</span>
          </div>
        </div>
      </div>

      {/* Interactive Plot Inspector Strip (Reveals Founder on Tap) */}
      {inspectedPlot ? (
        <div className="rounded-2xl bg-[#1c1e26] border border-[#4ade80]/55 p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-[0_0_24px_rgba(74,222,128,0.14)]">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-12 h-12 rounded-xl overflow-hidden shrink-0 bg-[#15161b]">
              <EmpireAvatar
                name={inspectedPlot.empireName}
                ticker={inspectedPlot.ticker}
                color={inspectedPlot.color}
                logoUrl={inspectedPlot.logoUrl}
                iconId={inspectedPlot.iconId}
                size="full"
                shape="square"
              />
            </div>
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
                  Founder: {shortenAddress(inspectedPlot.creatorWallet || inspectedPlot.ownerWallet)}
                </span>
                <span className="text-[#4ade80] font-bold tabular-nums">
                  MC {formatCompactUsdt(inspectedPlot.currentPrice * (inspectedPlot.totalSupply || TOTAL_PLOT_SUPPLY))}
                </span>
                <span className="text-slate-400 tabular-nums">
                  Pool {formatUsdt(inspectedPlot.liquidityPoolUsdt)}
                </span>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onOpenTradePage(inspectedPlot)}
            className="min-h-[42px] px-4 rounded-xl bg-[#4ade80] hover:brightness-110 text-[#15161b] font-extrabold text-xs flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition-all active:scale-95"
          >
            <span>Open Trading Page</span>
            <ArrowUpRight className="w-4 h-4 stroke-[2.5]" />
          </button>
        </div>
      ) : inspectedCoord ? (
        <div className="rounded-2xl bg-[#0d0e12] border border-white/[0.08] p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="font-mono text-xs text-slate-300">
            Plot <strong className="text-[#4ade80]">{inspectedCoord}</strong> is unclaimed territory. Launch an Empire here for $0 fee!
          </div>
          <button
            type="button"
            onClick={() => {
              const row = ROW_LABELS.indexOf(inspectedCoord[0]);
              const col = Math.max(0, parseInt(inspectedCoord.slice(1), 10) - 1);
              onCreateOnPlot(inspectedCoord, row, col);
            }}
            className="min-h-[40px] px-4 rounded-xl bg-[#4ade80] hover:brightness-110 text-[#15161b] font-extrabold text-xs flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4 stroke-[2.5]" />
            <span>[+ Create Empire on {inspectedCoord}]</span>
          </button>
        </div>
      ) : null}

      {/* 10x10 Grid */}
      <div className="rounded-2xl bg-[#0d0e12] border border-white/[0.08] p-2.5 sm:p-4 overflow-x-auto">
        <div className="min-w-[680px] grid grid-cols-10 gap-1.5 sm:gap-2">
          {ROW_LABELS.map((rowChar, rIdx) =>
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

                return (
                  <button
                    key={coord}
                    type="button"
                    title={`${emp.empireName} ($${emp.ticker}) · Founder: ${shortenAddress(founder)} · MC ${formatCompactUsdt(marketCap)}`}
                    onClick={() => {
                      setInspectedCoord(coord);
                      onOpenTradePage(emp);
                    }}
                    className={`group relative aspect-square rounded-xl bg-[#15161b] border p-1.5 flex flex-col items-center justify-between overflow-hidden transition-all hover:scale-[1.03] active:scale-95 ${
                      isSelected
                        ? 'border-[#4ade80] ring-2 ring-[#4ade80]/50'
                        : isKing
                          ? 'border-[#facc15] shadow-[0_0_14px_rgba(250,204,21,0.28)]'
                          : 'border-[#2f3241] hover:border-[#4ade80]'
                    }`}
                  >
                    <div className="w-full flex items-center justify-between gap-0.5 text-[8px] font-mono leading-none">
                      <span className="text-slate-500">{coord}</span>
                      {isKing ? (
                        <Crown className="w-2.5 h-2.5 text-[#facc15] fill-[#facc15]" />
                      ) : (
                        <span className="text-[#4ade80] font-bold">{bondingPct}%</span>
                      )}
                    </div>

                    <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg overflow-hidden shrink-0">
                      <EmpireAvatar
                        name={emp.empireName}
                        ticker={emp.ticker}
                        color={emp.color}
                        logoUrl={emp.logoUrl}
                        iconId={emp.iconId}
                        size="full"
                        shape="square"
                      />
                    </div>

                    <div className="w-full text-center leading-tight">
                      <div className="font-mono text-[9px] font-extrabold text-white truncate">
                        ${emp.ticker}
                      </div>
                      <div className="font-mono text-[8px] font-bold text-[#4ade80] truncate tabular-nums">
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
                  className={`aspect-square rounded-xl border border-dashed p-1.5 flex flex-col items-center justify-between transition-colors ${
                    isSelected
                      ? 'bg-[#4ade80]/10 border-[#4ade80] text-[#4ade80]'
                      : 'bg-[#15161b]/60 hover:bg-[#222532] border-[#2a2c38] hover:border-[#4ade80]/45 text-slate-600 hover:text-slate-300'
                  }`}
                >
                  <span className="self-start font-mono text-[8px] leading-none">
                    {coord}
                  </span>
                  <Plus className="w-3 h-3 opacity-45" />
                  <span className="font-mono text-[7px] opacity-60">OPEN</span>
                </button>
              );
            })
          )}
        </div>
      </div>
    </section>
  );
};
