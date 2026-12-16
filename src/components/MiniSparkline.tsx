import React from 'react';
import { PricePoint } from '../types/territory';

interface MiniSparklineProps {
  id: string;
  points: PricePoint[];
  isPumping: boolean;
}

export const MiniSparkline: React.FC<MiniSparklineProps> = ({
  id,
  points,
  isPumping,
}) => {
  const strokeColor = isPumping ? '#4ade80' : '#f87171';

  if (!points || points.length < 2) {
    return (
      <svg viewBox="0 0 180 56" className="w-full h-14 overflow-visible">
        <line
          x1="4"
          y1="28"
          x2="170"
          y2="28"
          stroke={strokeColor}
          strokeWidth="2"
          strokeDasharray="4 4"
          strokeOpacity="0.6"
        />
        <circle cx="170" cy="28" r="5" fill={strokeColor} fillOpacity="0.3">
          <animate attributeName="r" values="3.5;7.5;3.5" dur="1.6s" repeatCount="indefinite" />
          <animate attributeName="opacity" values="0.7;0.1;0.7" dur="1.6s" repeatCount="indefinite" />
        </circle>
        <circle cx="170" cy="28" r="3" fill={strokeColor} stroke="#15161b" strokeWidth="1.5" />
      </svg>
    );
  }

  const width = 180;
  const height = 56;
  const padLeft = 3;
  const padRight = 8;
  const padY = 7;
  const chartW = width - padLeft - padRight;
  const chartH = height - padY * 2;

  const prices = points.map((p) => p.price);
  const minP = Math.min(...prices);
  const maxP = Math.max(...prices);
  const range = Math.max(0.001, maxP - minP);

  const coords = points.map((pt, i) => {
    const x = padLeft + (i / (points.length - 1)) * chartW;
    const y = padY + (1 - (pt.price - minP) / range) * chartH;
    return { x, y };
  });

  let linePath = `M ${coords[0].x.toFixed(1)} ${coords[0].y.toFixed(1)}`;
  for (let i = 0; i < coords.length - 1; i++) {
    const p0 = coords[i];
    const p1 = coords[i + 1];
    const cx = ((p0.x + p1.x) / 2).toFixed(1);
    linePath += ` C ${cx} ${p0.y.toFixed(1)}, ${cx} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
  }

  const areaPath = `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${height} L ${coords[0].x.toFixed(1)} ${height} Z`;
  const last = coords[coords.length - 1];

  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-14 overflow-visible select-none">
      <defs>
        <linearGradient id={`spark-grad-${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={strokeColor} stopOpacity="0.52" />
          <stop offset="65%" stopColor={strokeColor} stopOpacity="0.14" />
          <stop offset="100%" stopColor={strokeColor} stopOpacity="0.0" />
        </linearGradient>
      </defs>
      <path d={areaPath} fill={`url(#spark-grad-${id})`} />
      <path
        d={linePath}
        fill="none"
        stroke={strokeColor}
        strokeWidth="2.2"
        strokeLinecap="round"
        style={{ filter: `drop-shadow(0 0 6px ${strokeColor}aa)` }}
      />
      {/* Live Pulsing Halo at Tip */}
      <circle cx={last.x} cy={last.y} r="7" fill={strokeColor} fillOpacity="0.35">
        <animate attributeName="r" values="3.5;8.5;3.5" dur="1.5s" repeatCount="indefinite" />
        <animate attributeName="opacity" values="0.75;0.1;0.75" dur="1.5s" repeatCount="indefinite" />
      </circle>
      <circle
        cx={last.x}
        cy={last.y}
        r="3.2"
        fill={strokeColor}
        stroke="#15161b"
        strokeWidth="1.5"
      />
    </svg>
  );
};
