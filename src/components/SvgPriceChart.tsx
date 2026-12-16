import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CandlestickChart, TrendingUp } from 'lucide-react';
import { BASE_FLOOR_PRICE_USDT } from '../config/constants';
import { Plot, PricePoint } from '../types/territory';
import { formatSharePrice, formatUsdt } from '../utils/bondingCurve';

type Timeframe = '1m' | '5m' | '15m' | '1H' | 'ALL';
type ChartMode = 'candles' | 'area';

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
}

function formatAxisTime(ts: number, tf: Timeframe): string {
  const d = new Date(ts);
  if (tf === 'ALL') {
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function normalizeHistory(raw: PricePoint[], floorPrice: number): NormalizedCandle[] {
  const out: NormalizedCandle[] = [];
  for (let i = 0; i < raw.length; i++) {
    const pt = raw[i];
    const prevClose = i > 0 ? out[i - 1].close : pt.open ?? pt.price;
    const open = Number((pt.open ?? prevClose).toFixed(6));
    const close = Number((pt.close ?? pt.price).toFixed(6));
    const spread = Math.abs(close - open);
    const wickPad = Math.max(floorPrice * 0.015, spread * 0.28);
    const high = Number((pt.high ?? Math.max(open, close) + wickPad).toFixed(6));
    const low = Number(
      (pt.low ?? Math.max(floorPrice * 0.75, Math.min(open, close) - wickPad * 0.85)).toFixed(6)
    );
    const fallbackVol = Math.max(
      12,
      Math.round(85 + spread * 24000 + ((i * 37) % 140))
    );
    const volumeUsdt = pt.volumeUsdt !== undefined ? pt.volumeUsdt : fallbackVol;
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
  const tickStep = Math.max(1e-7, floorPrice * 0.015);

  if (tf === '1m') {
    // Focus on the most recent action + smooth 1m lead-in candles
    const tail = normalized.slice(-16);
    if (tail.length >= 12) return tail;
    const first = tail[0];
    const needed = 12 - tail.length;
    const lead: NormalizedCandle[] = [];
    let cursor = first.open;
    for (let i = needed; i >= 1; i--) {
      const ts = first.timestamp - i * 60_000;
      const delta = (i % 3 === 0 ? -1 : 1) * tickStep;
      const next = Math.max(floorPrice, Number((cursor + delta).toFixed(6)));
      const o = cursor;
      const c = i === 1 ? first.open : next;
      lead.push({
        timestamp: ts,
        label: new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        open: o,
        high: Number((Math.max(o, c) + tickStep).toFixed(6)),
        low: Number(Math.max(floorPrice, Math.min(o, c) - tickStep * 0.7).toFixed(6)),
        close: c,
        volumeUsdt: 40 + (i * 23) % 90,
        isBull: c >= o,
      });
      cursor = c;
    }
    return [...lead, ...tail];
  }

  if (tf === '5m') {
    return normalized.slice(-18);
  }

  if (tf === '15m') {
    return normalized.slice(-22);
  }

  if (tf === '1H') {
    const base = normalized.slice(-24);
    const first = base[0];
    const earlyA = Math.max(
      floorPrice,
      Number((floorPrice + (first.open - floorPrice) * 0.55).toFixed(6))
    );
    const earlyB = Math.max(
      floorPrice,
      Number((floorPrice + (first.open - floorPrice) * 0.78).toFixed(6))
    );
    const precursor: NormalizedCandle[] = [
      {
        timestamp: first.timestamp - 3 * 3600_000,
        label: '-3h',
        open: floorPrice,
        high: Number((earlyA + tickStep * 1.5).toFixed(6)),
        low: floorPrice,
        close: earlyA,
        volumeUsdt: 185,
        isBull: earlyA >= floorPrice,
      },
      {
        timestamp: first.timestamp - 2 * 3600_000,
        label: '-2h',
        open: earlyA,
        high: Number((Math.max(earlyA, earlyB) + tickStep * 1.8).toFixed(6)),
        low: Number(Math.max(floorPrice, Math.min(earlyA, earlyB) - tickStep).toFixed(6)),
        close: earlyB,
        volumeUsdt: 240,
        isBull: earlyB >= earlyA,
      },
      {
        timestamp: first.timestamp - 3600_000,
        label: '-1h',
        open: earlyB,
        high: Number((Math.max(earlyB, first.open) + tickStep * 1.5).toFixed(6)),
        low: Number(Math.max(floorPrice, Math.min(earlyB, first.open) - tickStep).toFixed(6)),
        close: first.open,
        volumeUsdt: 210,
        isBull: first.open >= earlyB,
      },
    ];
    return [...precursor, ...base];
  }

  // ALL: Mint baseline through full recorded history
  const first = normalized[0];
  const mid1 = Math.max(
    floorPrice,
    Number((floorPrice + (first.open - floorPrice) * 0.32).toFixed(6))
  );
  const mid2 = Math.max(
    floorPrice,
    Number((floorPrice + (first.open - floorPrice) * 0.68).toFixed(6))
  );

  const hasMint = first.tradeSide === 'mint' || first.label === 'Mint';
  if (hasMint) return normalized;

  return [
    {
      timestamp: first.timestamp - 24 * 3600_000,
      label: 'Mint',
      open: floorPrice,
      high: Number((floorPrice + tickStep * 2.5).toFixed(6)),
      low: floorPrice,
      close: mid1,
      volumeUsdt: 120,
      tradeSide: 'mint',
      isBull: true,
    },
    {
      timestamp: first.timestamp - 12 * 3600_000,
      label: '-12h',
      open: mid1,
      high: Number((mid2 + tickStep * 2).toFixed(6)),
      low: Number(Math.max(floorPrice, mid1 - tickStep).toFixed(6)),
      close: mid2,
      volumeUsdt: 260,
      isBull: mid2 >= mid1,
    },
    ...normalized,
  ];
}

export const SvgPriceChart: React.FC<SvgPriceChartProps> = ({ plot, tall = false }) => {
  const [timeframe, setTimeframe] = useState<Timeframe>('15m');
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
      <div className="h-52 flex items-center justify-center rounded-2xl bg-[#15161b] border border-[#2a2c38] text-xs font-mono text-slate-400">
        Awaiting first bonding curve trade
      </div>
    );
  }

  // Geometry constants
  const width = 420;
  const height = 216;
  const padLeft = 8;
  const padRight = 64;
  const padTop = 18;
  const priceHeight = 122;
  const priceBottom = padTop + priceHeight;
  const volTop = 152;
  const volHeight = 36;
  const volBottom = volTop + volHeight;
  const chartW = width - padLeft - padRight;

  // Price bounds
  const lows = candles.map((c) => c.low);
  const highs = candles.map((c) => c.high);
  const rawMin = Math.min(...lows);
  const rawMax = Math.max(...highs);
  const minSpread = Math.max(1e-7, floorPrice * 0.14);
  const spread = Math.max(minSpread, rawMax - rawMin);
  const minP = Math.max(floorPrice * 0.72, rawMin - spread * 0.14);
  const maxP = rawMax + spread * 0.18;

  const priceToY = (p: number) =>
    padTop + (1 - (p - minP) / Math.max(1e-9, maxP - minP)) * priceHeight;

  const maxVol = Math.max(10, ...candles.map((c) => c.volumeUsdt));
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
    <div className="rounded-2xl bg-[#15161b] border border-[#2a2c38] p-3 sm:p-3.5 shadow-inner">
      {/* Chart Header: ● LIVE + Live/Hovered Price + Mode Toggle + Timeframes */}
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
        <div className="flex items-center flex-wrap gap-2">
          {/* Pulsing LIVE indicator */}
          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-[#4ade80]/12 border border-[#4ade80]/35 text-[#4ade80] font-mono text-[10px] font-extrabold tracking-wider">
            <span className="relative flex h-1.5 w-1.5">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#4ade80] opacity-80" />
              <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-[#4ade80]" />
            </span>
            LIVE
          </span>

          <span
            className={`font-mono font-extrabold tabular-nums text-sm transition-colors ${
              liveFlash === 'buy'
                ? 'text-[#4ade80]'
                : liveFlash === 'sell'
                ? 'text-[#f87171]'
                : 'text-white'
            }`}
          >
            {formatSharePrice(activeCandle.close)} USDT
          </span>

          <span
            className={`font-mono text-[11px] font-bold px-1.5 py-0.5 rounded-md ${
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

        {/* Controls: Candlesticks vs Neon Area + Timeframes */}
        <div className="flex items-center gap-1.5 flex-wrap">
          <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-[#1c1e26] border border-[#2a2c38]">
            <button
              type="button"
              onClick={() => setChartMode('candles')}
              title="Candlestick Chart"
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-md font-mono text-[10px] font-bold transition-colors ${
                chartMode === 'candles'
                  ? 'bg-[#4ade80] text-[#15161b]'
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
                  ? 'bg-[#4ade80] text-[#15161b]'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <TrendingUp className="w-3 h-3" />
              <span>Area</span>
            </button>
          </div>

          <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-[#1c1e26] border border-[#2a2c38]">
            {(['1m', '5m', '15m', '1H', 'ALL'] as const).map((tf) => (
              <button
                key={tf}
                type="button"
                onClick={() => {
                  setTimeframe(tf);
                  setHoverIdx(null);
                }}
                className={`px-1.5 sm:px-2 py-1 rounded-md font-mono text-[10px] font-bold transition-colors ${
                  timeframe === tf
                    ? 'bg-white/15 text-[#facc15]'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {tf}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Interactive SVG Canvas + Floating Crosshair Tooltip */}
      <div className="relative w-full">
        {hoveredCandle && (
          <div
            className={`pointer-events-none absolute top-1.5 z-20 rounded-xl bg-[#1c1e26]/95 border px-2.5 py-2 shadow-xl backdrop-blur-md text-[10px] font-mono transition-all ${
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
                      ? 'bg-[#4ade80] text-[#15161b]'
                      : hoveredCandle.tradeSide === 'sell'
                      ? 'bg-[#f87171] text-[#15161b]'
                      : 'bg-[#facc15] text-[#15161b]'
                  }`}
                >
                  {hoveredCandle.tradeSide}
                </span>
              )}
            </div>
            <div className="font-bold text-white text-xs tabular-nums">
              {formatSharePrice(hoveredCandle.close)} USDT
            </div>
            {chartMode === 'candles' && (
              <div className="mt-1 grid grid-cols-2 gap-x-2.5 gap-y-0.5 text-[9px] text-slate-300 tabular-nums">
                <span>O: {hoveredCandle.open.toFixed(4)}</span>
                <span>H: {hoveredCandle.high.toFixed(4)}</span>
                <span>L: {hoveredCandle.low.toFixed(4)}</span>
                <span className={hoveredCandle.isBull ? 'text-[#4ade80]' : 'text-[#f87171]'}>
                  C: {hoveredCandle.close.toFixed(4)}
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
          className={`w-full touch-none select-none cursor-crosshair overflow-visible ${
            tall ? 'h-64 sm:h-80' : 'h-48 sm:h-52'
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
          </defs>

          {/* Subtle horizontal price grid lines + Right Y-Axis price labels */}
          {gridTicks.map((tick, i) => (
            <g key={`grid-${i}`}>
              <line
                x1={padLeft}
                y1={tick.y}
                x2={width - padRight}
                y2={tick.y}
                stroke="#2a2c38"
                strokeDasharray="3 3"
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
            stroke="#2a2c38"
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
                stroke="rgba(250, 204, 21, 0.3)"
                strokeDasharray="4 3"
                strokeWidth="1"
              />
              <text
                x={padLeft + 4}
                y={Math.max(padTop + 9, floorY - 3)}
                fill="rgba(250, 204, 21, 0.7)"
                fontSize="8"
                fontFamily="JetBrains Mono, monospace"
              >
                Floor {formatSharePrice(floorPrice)}
              </text>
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
                const bodyH = Math.max(2.6, Math.abs(c.closeY - c.openY));

                return (
                  <g key={`candle-${c.idx}-${c.timestamp}`}>
                    {/* Real-time pulse glow behind newest candle on Buy/Sell */}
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

                    {/* High / Low Wick */}
                    <line
                      x1={c.x}
                      y1={c.highY}
                      x2={c.x}
                      y2={c.lowY}
                      stroke={color}
                      strokeWidth={isHovered || (isLast && liveFlash) ? 1.8 : 1.25}
                      strokeLinecap="round"
                    />

                    {/* OHLC Body */}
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
              {/* Pulsing Live Tip Dot */}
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
                stroke="#15161b"
                strokeWidth="1.5"
              />
            </g>
          )}

          {/* Plot B (Buy) and S (Sell) Trade Markers right on the chart */}
          {coords.map((c) => {
            if (c.tradeSide !== 'buy' && c.tradeSide !== 'sell') return null;
            const isBuy = c.tradeSide === 'buy';
            const badgeColor = isBuy ? '#4ade80' : '#f87171';
            const rawMarkerY =
              chartMode === 'candles'
                ? isBuy
                  ? c.lowY + 11
                  : c.highY - 11
                : isBuy
                ? c.closeY + 12
                : c.closeY - 12;
            const markerY = Math.max(
              padTop + 7,
              Math.min(priceBottom - 7, rawMarkerY)
            );
            return (
              <g key={`marker-${c.idx}-${c.timestamp}`}>
                <circle
                  cx={c.x}
                  cy={markerY}
                  r="6.2"
                  fill={badgeColor}
                  stroke="#15161b"
                  strokeWidth="1.4"
                />
                <text
                  x={c.x}
                  y={markerY + 3}
                  textAnchor="middle"
                  fill="#15161b"
                  fontSize="8"
                  fontWeight="800"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {isBuy ? 'B' : 'S'}
                </text>
              </g>
            );
          })}

          {/* Horizontal Live Current-Price Dashed Line + Glowing Right Y-Axis Tag */}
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
              width={59}
              height={18}
              rx={4}
              fill={liveTagColor}
              style={{ filter: `drop-shadow(0 0 8px ${liveTagColor}99)` }}
            />
            <text
              x={width - padRight + 31.5}
              y={Math.max(padTop - 8, Math.min(priceBottom - 10, lastCandle.closeY - 9)) + 12}
              textAnchor="middle"
              fill="#15161b"
              fontSize="9"
              fontWeight="800"
              fontFamily="JetBrains Mono, monospace"
            >
              ${lastCandle.close.toFixed(4)}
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
              {/* Hovered price badge on right Y-axis */}
              <rect
                x={width - padRight + 2}
                y={Math.max(padTop - 8, Math.min(priceBottom - 10, hoveredCandle.closeY - 8.5))}
                width={59}
                height={17}
                rx={4}
                fill="#2e3140"
                stroke="#94a3b8"
                strokeWidth="0.8"
              />
              <text
                x={width - padRight + 31.5}
                y={Math.max(padTop - 8, Math.min(priceBottom - 10, hoveredCandle.closeY - 8.5)) + 11.5}
                textAnchor="middle"
                fill="#ffffff"
                fontSize="8.5"
                fontWeight="700"
                fontFamily="JetBrains Mono, monospace"
              >
                ${hoveredCandle.close.toFixed(4)}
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
    </div>
  );
};
