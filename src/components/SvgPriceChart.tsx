import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CandlestickChart, TrendingUp } from 'lucide-react';
import { BASE_FLOOR_PRICE_USDT } from '../config/constants';
import { Plot, PricePoint } from '../types/territory';
import { formatSharePrice, formatUsdt } from '../utils/bondingCurve';

type Timeframe = '1m' | '5m' | '15m' | '1H' | '4H';
type ChartMode = 'candles' | 'area';

export interface ChartTraderBubble {
  id: string;
  side: 'BUY' | 'SELL';
  wallet: string;
  usdtAmount: number;
  timestamp: number;
}

interface NormalizedCandle {
  timestamp: number;
  label: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volumeUsdt: number;
  tradeSide?: 'buy' | 'sell' | 'raid' | 'mint';
  isBull: boolean;
}

interface SvgPriceChartProps {
  plot: Plot;
  tall?: boolean;
  recentTrades?: ChartTraderBubble[];
}

function formatAxisTime(ts: number, tf: Timeframe): string {
  const d = new Date(ts);
  if (tf === '4H') {
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function normalizeHistory(raw: PricePoint[], floorPrice: number): NormalizedCandle[] {
  const out: NormalizedCandle[] = [];
  for (let i = 0; i < raw.length; i++) {
    const pt = raw[i];
    const prevClose = i > 0 ? out[i - 1].close : pt.open ?? pt.price;
    const open = Number((pt.open ?? prevClose).toFixed(8));
    const close = Number((pt.close ?? pt.price).toFixed(8));
    const spread = Math.abs(close - open);
    const wickPad = Math.max(floorPrice * 0.015, spread * 0.28);
    const high = Number((pt.high ?? Math.max(open, close) + wickPad).toFixed(8));
    const low = Number(
      (pt.low ?? Math.max(floorPrice * 0.75, Math.min(open, close) - wickPad * 0.85)).toFixed(8)
    );
    const volumeUsdt = pt.volumeUsdt !== undefined ? pt.volumeUsdt : 0;
    out.push({
      timestamp: pt.timestamp,
      label: pt.label,
      open,
      high: Math.max(high, open, close),
      low: Math.min(low, open, close),
      close,
      volumeUsdt,
      tradeSide: pt.tradeSide,
      isBull: close >= open,
    });
  }
  return out;
}

function buildTimeframeCandles(
  normalized: NormalizedCandle[],
  tf: Timeframe,
  floorPrice: number
): NormalizedCandle[] {
  if (normalized.length === 0) return [];

  const sliceCount =
    tf === '1m' ? 12 : tf === '5m' ? 16 : tf === '15m' ? 20 : tf === '1H' ? 26 : 36;
  const tail = normalized.slice(-sliceCount);
  if (tail.length >= 2) return tail;
  const first = tail[0];
  return [
    {
      timestamp: first.timestamp - 60_000,
      label: 'Open',
      open: floorPrice,
      high: Math.max(floorPrice, first.open),
      low: floorPrice,
      close: first.open,
      volumeUsdt: 0,
      isBull: true,
    },
    first,
  ];
}

export const SvgPriceChart: React.FC<SvgPriceChartProps> = ({
  plot,
  tall = false,
  recentTrades = [],
}) => {
  const [timeframe, setTimeframe] = useState<Timeframe>('1m');
  const [chartMode, setChartMode] = useState<ChartMode>('candles');
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [liveFlash, setLiveFlash] = useState<'buy' | 'sell' | null>(null);

  const svgRef = useRef<SVGSVGElement | null>(null);
  const prevPlotIdRef = useRef<string>(plot.id);
  const prevTradedAtRef = useRef<number | undefined>(plot.lastTradedAt);

  // Trigger real-time candle jump/flash whenever a Buy or Sell happens on the active Empire
  useEffect(() => {
    if (prevPlotIdRef.current !== plot.id) {
      prevPlotIdRef.current = plot.id;
      prevTradedAtRef.current = plot.lastTradedAt;
      setLiveFlash(null);
      setHoverIdx(null);
      return;
    }

    if (plot.lastTradedAt && plot.lastTradedAt !== prevTradedAtRef.current) {
      prevTradedAtRef.current = plot.lastTradedAt;
      const side = plot.lastTradeSide ?? 'buy';
      setLiveFlash(side);
      const timer = setTimeout(() => {
        setLiveFlash(null);
      }, 950);
      return () => clearTimeout(timer);
    }
  }, [plot.id, plot.lastTradedAt, plot.lastTradeSide]);

  const floorPrice =
    plot.initialPriceUsdt && plot.initialPriceUsdt > 0
      ? plot.initialPriceUsdt
      : BASE_FLOOR_PRICE_USDT;

  const candles = useMemo(() => {
    const normalized = normalizeHistory(plot.priceHistory || [], floorPrice);
    return buildTimeframeCandles(normalized, timeframe, floorPrice);
  }, [plot.priceHistory, timeframe, floorPrice]);

  if (candles.length === 0) {
    return (
      <div className="h-[38vh] min-h-[240px] flex items-center justify-center rounded-2xl bg-[#000000] border border-white/[0.08] text-xs font-mono text-slate-400">
        Awaiting first bonding curve trade
      </div>
    );
  }

  // Geometry constants
  const width = 420;
  const height = 224;
  const padLeft = 8;
  const padRight = 66;
  const padTop = 22;
  const priceHeight = 128;
  const priceBottom = padTop + priceHeight;
  const volTop = 160;
  const volHeight = 36;
  const volBottom = volTop + volHeight;
  const chartW = width - padLeft - padRight;

  // Price bounds
  const lows = candles.map((c) => c.low);
  const highs = candles.map((c) => c.high);
  const rawMin = Math.min(...lows);
  const rawMax = Math.max(...highs);
  const minSpread = Math.max(1e-8, floorPrice * 0.14);
  const spread = Math.max(minSpread, rawMax - rawMin);
  const minP = Math.max(floorPrice * 0.72, rawMin - spread * 0.16);
  const maxP = rawMax + spread * 0.2;

  const priceToY = (p: number) =>
    padTop + (1 - (p - minP) / Math.max(1e-12, maxP - minP)) * priceHeight;

  const maxVol = Math.max(1, ...candles.map((c) => c.volumeUsdt));
  const slotW = chartW / Math.max(1, candles.length);
  const candleW = Math.max(4, Math.min(13, slotW * 0.62));

  const coords = candles.map((c, idx) => {
    const x =
      candles.length === 1
        ? padLeft + chartW / 2
        : padLeft + slotW * idx + slotW / 2;
    const openY = priceToY(c.open);
    const closeY = priceToY(c.close);
    const highY = priceToY(c.high);
    const lowY = priceToY(c.low);
    const barH = Math.max(2.5, (c.volumeUsdt / maxVol) * volHeight);
    return {
      ...c,
      idx,
      x,
      openY,
      closeY,
      highY,
      lowY,
      volY: volBottom - barH,
      volH: barH,
    };
  });

  // Highest and lowest candles for ▲ High and ▼ Low markers
  let highestCandle = coords[0];
  let lowestCandle = coords[0];
  for (const c of coords) {
    if (c.high >= highestCandle.high) highestCandle = c;
    if (c.low <= lowestCandle.low) lowestCandle = c;
  }

  // Live trader avatar bubbles mapped onto recent trade candles
  const traderBubbles = (() => {
    const out: Array<{
      key: string;
      x: number;
      y: number;
      isBuy: boolean;
      initials: string;
    }> = [];
    const trades = recentTrades.slice(0, 5);
    if (trades.length > 0) {
      trades.forEach((tr, i) => {
        // Match closest candle by timestamp, or spread across latest candles
        let best = coords[Math.max(0, coords.length - 1 - i)];
        let bestDiff = Infinity;
        for (const c of coords) {
          const diff = Math.abs(c.timestamp - tr.timestamp);
          if (diff < bestDiff) {
            bestDiff = diff;
            best = c;
          }
        }
        const isBuy = tr.side === 'BUY';
        const rawY = isBuy ? best.lowY + 11 : best.highY - 11;
        const clampedY = Math.max(padTop + 8, Math.min(priceBottom - 8, rawY));
        const cleanAddr = tr.wallet.replace(/[^a-zA-Z0-9]/g, '');
        const initials = (cleanAddr.slice(0, 2) || (isBuy ? 'B' : 'S')).toUpperCase();
        out.push({
          key: `bubble-${tr.id}`,
          x: best.x,
          y: clampedY,
          isBuy,
          initials,
        });
      });
      return out;
    }

    // Fallback from candle tradeSide markers
    coords.forEach((c) => {
      if (c.tradeSide !== 'buy' && c.tradeSide !== 'sell') return;
      const isBuy = c.tradeSide === 'buy';
      const rawY = isBuy ? c.lowY + 11 : c.highY - 11;
      const clampedY = Math.max(padTop + 8, Math.min(priceBottom - 8, rawY));
      out.push({
        key: `marker-${c.idx}-${c.timestamp}`,
        x: c.x,
        y: clampedY,
        isBuy,
        initials: isBuy ? 'B' : 'S',
      });
    });
    return out.slice(-5);
  })();

  // Smooth cubic bezier path for Neon Area mode
  const buildSmoothPath = (pts: typeof coords) => {
    if (pts.length === 1) return `M ${pts[0].x} ${pts[0].closeY}`;
    let d = `M ${pts[0].x.toFixed(1)} ${pts[0].closeY.toFixed(1)}`;
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[i];
      const p1 = pts[i + 1];
      const cx = ((p0.x + p1.x) / 2).toFixed(1);
      d += ` C ${cx} ${p0.closeY.toFixed(1)}, ${cx} ${p1.closeY.toFixed(1)}, ${p1.x.toFixed(
        1
      )} ${p1.closeY.toFixed(1)}`;
    }
    return d;
  };

  const linePath = buildSmoothPath(coords);
  const areaPath = `${linePath} L ${coords[coords.length - 1].x.toFixed(
    1
  )} ${priceBottom.toFixed(1)} L ${coords[0].x.toFixed(1)} ${priceBottom.toFixed(1)} Z`;

  const lastCandle = coords[coords.length - 1];
  const hoveredCandle =
    hoverIdx !== null && coords[hoverIdx] ? coords[hoverIdx] : null;
  const activeCandle = hoveredCandle ?? lastCandle;

  const firstPrice = candles[0]?.open || floorPrice;
  const lastPrice = lastCandle.close;
  const changePct = firstPrice > 0 ? ((lastPrice - firstPrice) / firstPrice) * 100 : 0;
  const isPeriodPositive = changePct >= 0;
  const areaStrokeColor = isPeriodPositive ? '#4ade80' : '#f87171';
  const liveTagColor =
    liveFlash === 'buy'
      ? '#4ade80'
      : liveFlash === 'sell'
      ? '#f87171'
      : lastCandle.isBull
      ? '#4ade80'
      : '#f87171';

  const totalPeriodVol = candles.reduce((sum, c) => sum + c.volumeUsdt, 0);

  // Horizontal grid lines (4 ticks)
  const gridTicks = [0, 0.33, 0.67, 1].map((t) => {
    const val = minP + (1 - t) * (maxP - minP);
    const y = padTop + t * priceHeight;
    return { val, y };
  });

  const floorY = priceToY(floorPrice);

  // X-axis labels (start, middle, end)
  const xTickIndices =
    coords.length <= 2
      ? coords.map((_, i) => i)
      : [0, Math.floor((coords.length - 1) / 2), coords.length - 1];

  // Pointer scrubbing handler for both mouse and touch
  const updateHoverFromPointer = (clientX: number) => {
    const el = svgRef.current;
    if (!el || coords.length === 0) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    const svgX = ((clientX - rect.left) / rect.width) * width;
    const clampedX = Math.max(padLeft, Math.min(padLeft + chartW - 0.01, svgX));
    const rawIdx = Math.floor(((clampedX - padLeft) / chartW) * coords.length);
    const idx = Math.max(0, Math.min(coords.length - 1, rawIdx));
    setHoverIdx(idx);
  };

  // Tooltip horizontal alignment (flip to left side when near right edge)
  const hoveredRatio = hoveredCandle ? hoveredCandle.x / width : 0.5;
  const tooltipOnLeft = hoveredRatio > 0.56;

  return (
    <div className="rounded-2xl bg-[#000000] border border-white/[0.08] p-2.5 sm:p-3.5 shadow-inner flex flex-col">
      {/* Top Row: Live Price + Mode Toggle */}
      <div className="flex items-center justify-between gap-2 mb-1.5">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className={`font-mono font-extrabold tabular-nums text-xs sm:text-sm transition-colors truncate ${
              liveFlash === 'buy'
                ? 'text-[#4ade80]'
                : liveFlash === 'sell'
                ? 'text-[#f87171]'
                : 'text-white'
            }`}
          >
            {formatSharePrice(activeCandle.close)} USDC
          </span>

          <span
            className={`font-mono text-[10px] font-bold px-1.5 py-0.5 rounded ${
              isPeriodPositive
                ? 'bg-[#4ade80]/15 text-[#4ade80]'
                : 'bg-[#f87171]/15 text-[#f87171]'
            }`}
          >
            {isPeriodPositive ? '+' : ''}
            {changePct.toFixed(1)}%
          </span>

          <span className="hidden sm:inline font-mono text-[10px] text-slate-400">
            Vol {formatUsdt(hoveredCandle ? hoveredCandle.volumeUsdt : totalPeriodVol, 0)}
          </span>
        </div>

        {/* Candles vs Area Toggle */}
        <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-[#111216] border border-white/[0.08] shrink-0">
          <button
            type="button"
            onClick={() => setChartMode('candles')}
            title="Candlestick Chart"
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-md font-mono text-[10px] font-bold transition-colors ${
              chartMode === 'candles'
                ? 'bg-[#4ade80] text-black'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <CandlestickChart className="w-3 h-3" />
            <span>Candles</span>
          </button>
          <button
            type="button"
            onClick={() => setChartMode('area')}
            title="Neon Area Chart"
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-md font-mono text-[10px] font-bold transition-colors ${
              chartMode === 'area'
                ? 'bg-[#4ade80] text-black'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <TrendingUp className="w-3 h-3" />
            <span>Area</span>
          </button>
        </div>
      </div>

      {/* Interactive Dotted-Grid SVG Canvas (38vh height on detail screen) */}
      <div className="relative w-full">
        {hoveredCandle && (
          <div
            className={`pointer-events-none absolute top-1.5 z-20 rounded-xl bg-[#111216]/95 border px-2.5 py-2 shadow-xl backdrop-blur-md text-[10px] font-mono transition-all ${
              hoveredCandle.isBull ? 'border-[#4ade80]/50' : 'border-[#f87171]/50'
            } ${tooltipOnLeft ? 'left-2' : 'right-16'}`}
          >
            <div className="flex items-center justify-between gap-3 mb-1">
              <span className="text-slate-400">
                {hoveredCandle.label || formatAxisTime(hoveredCandle.timestamp, timeframe)}
              </span>
              {hoveredCandle.tradeSide && (
                <span
                  className={`px-1.5 py-0.5 rounded text-[9px] font-extrabold uppercase ${
                    hoveredCandle.tradeSide === 'buy'
                      ? 'bg-[#4ade80] text-black'
                      : hoveredCandle.tradeSide === 'sell'
                      ? 'bg-[#f87171] text-black'
                      : 'bg-[#facc15] text-black'
                  }`}
                >
                  {hoveredCandle.tradeSide}
                </span>
              )}
            </div>
            <div className="font-bold text-white text-xs tabular-nums">
              {formatSharePrice(hoveredCandle.close)} USDC
            </div>
            {chartMode === 'candles' && (
              <div className="mt-1 grid grid-cols-2 gap-x-2.5 gap-y-0.5 text-[9px] text-slate-300 tabular-nums">
                <span>O: {formatSharePrice(hoveredCandle.open)}</span>
                <span>H: {formatSharePrice(hoveredCandle.high)}</span>
                <span>L: {formatSharePrice(hoveredCandle.low)}</span>
                <span className={hoveredCandle.isBull ? 'text-[#4ade80]' : 'text-[#f87171]'}>
                  C: {formatSharePrice(hoveredCandle.close)}
                </span>
              </div>
            )}
            <div className="mt-1 text-[9px] text-[#facc15] font-semibold tabular-nums">
              Vol: {formatUsdt(hoveredCandle.volumeUsdt, 2)}
            </div>
          </div>
        )}

        <svg
          ref={svgRef}
          viewBox={`0 0 ${width} ${height}`}
          preserveAspectRatio="none"
          className={`w-full touch-none select-none cursor-crosshair overflow-visible ${
            tall ? 'h-[38vh] min-h-[230px] max-h-[370px]' : 'h-48 sm:h-52'
          }`}
          onPointerDown={(e) => updateHoverFromPointer(e.clientX)}
          onPointerMove={(e) => updateHoverFromPointer(e.clientX)}
          onPointerLeave={() => setHoverIdx(null)}
        >
          <defs>
            <linearGradient id={`neon-area-grad-${plot.id}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={areaStrokeColor} stopOpacity="0.42" />
              <stop offset="65%" stopColor={areaStrokeColor} stopOpacity="0.1" />
              <stop offset="100%" stopColor={areaStrokeColor} stopOpacity="0.0" />
            </linearGradient>
            <pattern
              id={`dotted-grid-${plot.id}`}
              width="12"
              height="12"
              patternUnits="userSpaceOnUse"
            >
              <circle cx="2" cy="2" r="0.95" fill="rgba(255,255,255,0.14)" />
            </pattern>
          </defs>

          {/* Pure Black Dotted Matrix Backdrop */}
          <rect
            x={padLeft}
            y={padTop}
            width={chartW}
            height={priceHeight}
            fill={`url(#dotted-grid-${plot.id})`}
          />

          {/* Subtle dotted horizontal price grid lines + Right Y-Axis price labels */}
          {gridTicks.map((tick, i) => (
            <g key={`grid-${i}`}>
              <line
                x1={padLeft}
                y1={tick.y}
                x2={width - padRight}
                y2={tick.y}
                stroke="rgba(255,255,255,0.08)"
                strokeDasharray="1.5 4"
                strokeWidth="0.9"
              />
              <text
                x={width - padRight + 6}
                y={tick.y + 3}
                fill="#64748b"
                fontSize="8"
                fontFamily="JetBrains Mono, monospace"
              >
                {formatSharePrice(tick.val)}
              </text>
            </g>
          ))}

          {/* Volume separator baseline */}
          <line
            x1={padLeft}
            y1={volTop - 4}
            x2={width - padRight}
            y2={volTop - 4}
            stroke="rgba(255,255,255,0.08)"
            strokeWidth="0.8"
          />

          {/* Base Floor Price Reference Line */}
          {floorY >= padTop && floorY <= priceBottom && (
            <g>
              <line
                x1={padLeft}
                y1={floorY}
                x2={width - padRight}
                y2={floorY}
                stroke="rgba(250, 204, 21, 0.28)"
                strokeDasharray="4 3"
                strokeWidth="1"
              />
            </g>
          )}

          {/* Volume Sub-Chart Bars */}
          {coords.map((c) => {
            const isHovered = hoveredCandle?.idx === c.idx;
            const barColor = c.isBull ? '#4ade80' : '#f87171';
            return (
              <rect
                key={`vol-${c.idx}-${c.timestamp}`}
                x={c.x - candleW / 2}
                y={c.volY}
                width={candleW}
                height={c.volH}
                rx={1}
                fill={barColor}
                fillOpacity={isHovered ? 0.9 : 0.34}
              />
            );
          })}

          {/* Chart Series: Candlesticks OR Neon Area */}
          {chartMode === 'candles' ? (
            <g>
              {coords.map((c) => {
                const isLast = c.idx === coords.length - 1;
                const isHovered = hoveredCandle?.idx === c.idx;
                const color =
                  isLast && liveFlash
                    ? liveFlash === 'buy'
                      ? '#4ade80'
                      : '#f87171'
                    : c.isBull
                    ? '#4ade80'
                    : '#f87171';
                const bodyTop = Math.min(c.openY, c.closeY);
                const bodyH = Math.max(2.8, Math.abs(c.closeY - c.openY));

                return (
                  <g key={`candle-${c.idx}-${c.timestamp}`}>
                    {isLast && liveFlash && (
                      <rect
                        x={c.x - candleW / 2 - 4}
                        y={Math.min(c.highY, bodyTop) - 4}
                        width={candleW + 8}
                        height={Math.max(c.lowY - c.highY, bodyH) + 8}
                        rx={4}
                        fill={color}
                        fillOpacity="0.24"
                      >
                        <animate
                          attributeName="fill-opacity"
                          values="0.45;0.08;0.35"
                          dur="0.85s"
                          repeatCount="indefinite"
                        />
                      </rect>
                    )}

                    <line
                      x1={c.x}
                      y1={c.highY}
                      x2={c.x}
                      y2={c.lowY}
                      stroke={color}
                      strokeWidth={isHovered || (isLast && liveFlash) ? 1.8 : 1.25}
                      strokeLinecap="round"
                    />

                    <rect
                      x={c.x - candleW / 2}
                      y={bodyTop}
                      width={candleW}
                      height={bodyH}
                      rx={1.5}
                      fill={color}
                      stroke={isHovered ? '#ffffff' : 'none'}
                      strokeWidth={isHovered ? 1 : 0}
                      style={
                        isLast && liveFlash
                          ? { filter: `drop-shadow(0 0 8px ${color})` }
                          : undefined
                      }
                    />
                  </g>
                );
              })}
            </g>
          ) : (
            <g>
              <path d={areaPath} fill={`url(#neon-area-grad-${plot.id})`} />
              <path
                d={linePath}
                fill="none"
                stroke={areaStrokeColor}
                strokeWidth="2.4"
                strokeLinecap="round"
                style={{ filter: `drop-shadow(0 0 6px ${areaStrokeColor}99)` }}
              />
              <circle
                cx={lastCandle.x}
                cy={lastCandle.closeY}
                r="7"
                fill={liveTagColor}
                fillOpacity="0.28"
              >
                <animate
                  attributeName="r"
                  values="4;10;4"
                  dur="1.6s"
                  repeatCount="indefinite"
                />
                <animate
                  attributeName="fill-opacity"
                  values="0.5;0.05;0.5"
                  dur="1.6s"
                  repeatCount="indefinite"
                />
              </circle>
              <circle
                cx={lastCandle.x}
                cy={lastCandle.closeY}
                r="3.8"
                fill={liveTagColor}
                stroke="#000000"
                strokeWidth="1.5"
              />
            </g>
          )}

          {/* ▲ High and ▼ Low Markers */}
          <g>
            <text
              x={Math.max(padLeft + 34, Math.min(width - padRight - 36, highestCandle.x))}
              y={Math.max(padTop - 7, highestCandle.highY - 5)}
              textAnchor="middle"
              fill="#4ade80"
              fontSize="8"
              fontWeight="700"
              fontFamily="JetBrains Mono, monospace"
            >
              ▲ High {formatSharePrice(highestCandle.high)}
            </text>
            <text
              x={Math.max(padLeft + 34, Math.min(width - padRight - 36, lowestCandle.x))}
              y={Math.min(priceBottom - 2, lowestCandle.lowY + 11)}
              textAnchor="middle"
              fill="#f87171"
              fontSize="8"
              fontWeight="700"
              fontFamily="JetBrains Mono, monospace"
            >
              ▼ Low {formatSharePrice(lowestCandle.low)}
            </text>
          </g>

          {/* Live Trader Warrior Avatar Bubbles */}
          {traderBubbles.map((b) => {
            const bg = b.isBuy ? '#4ade80' : '#f87171';
            const crest = b.isBuy ? '#facc15' : '#fb923c';
            return (
              <g key={b.key} transform={`translate(${b.x}, ${b.y})`}>
                <circle
                  cx="0"
                  cy="0"
                  r="8"
                  fill="#0b0c10"
                  stroke={bg}
                  strokeWidth="1.6"
                />
                {/* Mini Warrior Plume */}
                <path d="M-3 -5C-2 -7.5 2 -7.5 3.5 -5Z" fill={crest} />
                {/* Mini Helmet Dome */}
                <path d="M-4.2 1C-4.2 -3.2 4.2 -3.2 4.2 1L3.6 4.8L0 5.6L-3.6 4.8Z" fill="#cbd5e1" stroke="#090a0d" strokeWidth="0.9" />
                {/* Glowing Visor */}
                <rect x="-2.8" y="-0.6" width="5.6" height="2" rx="0.8" fill="#090a0d" />
                <line x1="-2" y1="0.4" x2="2" y2="0.4" stroke={bg} strokeWidth="1.2" strokeLinecap="round" />
              </g>
            );
          })}

          {/* Horizontal Live Current-Price Dashed Line + Right-Axis Green Price Pill */}
          <g>
            <line
              x1={padLeft}
              y1={lastCandle.closeY}
              x2={width - padRight}
              y2={lastCandle.closeY}
              stroke={liveTagColor}
              strokeDasharray="2 3"
              strokeWidth="1"
              strokeOpacity="0.7"
            />
            <rect
              x={width - padRight + 2}
              y={Math.max(padTop - 8, Math.min(priceBottom - 10, lastCandle.closeY - 9))}
              width={61}
              height={18}
              rx={9}
              fill={liveTagColor}
              style={{ filter: `drop-shadow(0 0 8px ${liveTagColor}99)` }}
            />
            <text
              x={width - padRight + 32.5}
              y={Math.max(padTop - 8, Math.min(priceBottom - 10, lastCandle.closeY - 9)) + 12}
              textAnchor="middle"
              fill="#000000"
              fontSize="8"
              fontWeight="800"
              fontFamily="JetBrains Mono, monospace"
            >
              {formatSharePrice(lastCandle.close)}
            </text>
          </g>

          {/* Interactive Crosshair (Vertical + Horizontal) on Hover/Touch */}
          {hoveredCandle && (
            <g>
              <line
                x1={hoveredCandle.x}
                y1={padTop}
                x2={hoveredCandle.x}
                y2={volBottom}
                stroke="rgba(255,255,255,0.45)"
                strokeWidth="1"
                strokeDasharray="3 3"
              />
              <line
                x1={padLeft}
                y1={hoveredCandle.closeY}
                x2={width - padRight}
                y2={hoveredCandle.closeY}
                stroke="rgba(255,255,255,0.28)"
                strokeWidth="1"
                strokeDasharray="3 3"
              />
              <circle
                cx={hoveredCandle.x}
                cy={hoveredCandle.closeY}
                r="4"
                fill={hoveredCandle.isBull ? '#4ade80' : '#f87171'}
                stroke="#ffffff"
                strokeWidth="1.6"
              />
              <rect
                x={width - padRight + 2}
                y={Math.max(padTop - 8, Math.min(priceBottom - 10, hoveredCandle.closeY - 8.5))}
                width={61}
                height={17}
                rx={8.5}
                fill="#1e2028"
                stroke="#94a3b8"
                strokeWidth="0.8"
              />
              <text
                x={width - padRight + 32.5}
                y={Math.max(padTop - 8, Math.min(priceBottom - 10, hoveredCandle.closeY - 8.5)) + 11.5}
                textAnchor="middle"
                fill="#ffffff"
                fontSize="8"
                fontWeight="700"
                fontFamily="JetBrains Mono, monospace"
              >
                {formatSharePrice(hoveredCandle.close)}
              </text>
            </g>
          )}

          {/* X-Axis Timestamps */}
          {xTickIndices.map((idx) => {
            const c = coords[idx];
            if (!c) return null;
            const anchor =
              idx === 0 ? 'start' : idx === coords.length - 1 ? 'end' : 'middle';
            return (
              <text
                key={`x-${idx}`}
                x={c.x}
                y={height - 6}
                textAnchor={anchor}
                fill="#64748b"
                fontSize="8.5"
                fontFamily="JetBrains Mono, monospace"
              >
                {c.label || formatAxisTime(c.timestamp, timeframe)}
              </text>
            );
          })}
        </svg>
      </div>

      {/* Timeframe Bar: 1m | 5m | 15m | 1H | 4H */}
      <div className="mt-2 pt-2 border-t border-white/[0.06] flex items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          {(['1m', '5m', '15m', '1H', '4H'] as const).map((tf) => {
            const active = timeframe === tf;
            return (
              <button
                key={tf}
                type="button"
                onClick={() => {
                  setTimeframe(tf);
                  setHoverIdx(null);
                }}
                className={`min-h-[30px] px-2.5 rounded-lg font-mono text-[11px] font-bold transition-colors ${
                  active
                    ? 'bg-white text-black'
                    : 'text-slate-400 hover:text-white hover:bg-white/[0.06]'
                }`}
              >
                {tf}
              </button>
            );
          })}
        </div>

        <span className="font-mono text-[10px] text-slate-500">
          Vol {formatUsdt(totalPeriodVol, 0)}
        </span>
      </div>
    </div>
  );
};
