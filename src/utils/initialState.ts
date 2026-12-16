import {
  ADMIN_INITIAL_SHARES,
  ADMIN_PHANTOM_WALLET,
  BASE_FLOOR_PRICE_USDT,
  COL_LABELS,
  GENESIS_EMPIRES,
  GRID_SIZE,
  TOTAL_PLOT_SUPPLY,
} from '../config/constants';
import { ActivityEvent, AdminLedgerEntry, Plot, PricePoint } from '../types/territory';
import { liquidityAtCurveShares, priceAtCurveShares } from './bondingCurve';

function buildInitialHistory(
  currentPrice: number,
  seedIndex: number
): PricePoint[] {
  const now = Date.now();
  const steps = 18;
  const points: PricePoint[] = [];
  const isDippingChart = seedIndex % 4 === 2;
  let prevClose = Math.max(
    BASE_FLOOR_PRICE_USDT,
    isDippingChart
      ? currentPrice * 1.22
      : currentPrice * (0.58 + (seedIndex % 3) * 0.06)
  );

  for (let i = steps; i >= 0; i--) {
    const progress = (steps - i) / steps;
    let interpolated: number;
    if (isDippingChart) {
      const peakPrice = currentPrice * 1.24;
      const wave = Math.sin(i * 1.3 + seedIndex) * 0.0022;
      interpolated =
        peakPrice - (peakPrice - currentPrice) * Math.pow(progress, 1.15) + wave;
    } else {
      const startPrice = Math.max(
        BASE_FLOOR_PRICE_USDT,
        currentPrice * (0.58 + (seedIndex % 3) * 0.06)
      );
      const wave = Math.sin(i * 1.15 + seedIndex) * 0.0018 * (1 - progress * 0.5);
      interpolated = startPrice + (currentPrice - startPrice) * progress + wave;
    }

    const close = Number(
      (i === 0 ? currentPrice : Math.max(BASE_FLOOR_PRICE_USDT, interpolated)).toFixed(4)
    );
    const open = Number(prevClose.toFixed(4));
    const bodySpread = Math.abs(close - open);
    const wickPad = Math.max(0.0008, bodySpread * 0.65 + ((seedIndex + i) % 3) * 0.0005);
    const high = Number((Math.max(open, close) + wickPad).toFixed(4));
    const low = Number(Math.max(BASE_FLOOR_PRICE_USDT, Math.min(open, close) - wickPad * 0.8).toFixed(4));
    const isBull = close >= open;
    const volumeUsdt = Number((120 + ((seedIndex * 37 + i * 53) % 420) + bodySpread * 8500).toFixed(2));

    let tradeSide: PricePoint['tradeSide'] = undefined;
    if (i === 12 || i === 5 || i === 1) {
      tradeSide = isBull ? 'buy' : 'sell';
    } else if (i === 8) {
      tradeSide = isDippingChart ? 'sell' : 'buy';
    }

    const ts = now - i * 15 * 60 * 1000;
    const d = new Date(ts);
    const label = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    points.push({
      timestamp: ts,
      price: close,
      label,
      open,
      high,
      low,
      close,
      volumeUsdt,
      tradeSide,
    });
    prevClose = close;
  }
  return points;
}

export function createInitialGrid(): Plot[] {
  const plots: Plot[] = [];
  const genesisLookup = new Map(
    GENESIS_EMPIRES.map((g, idx) => [`${g.row}-${g.col}`, { ...g, idx }])
  );

  for (let row = 0; row < GRID_SIZE; row++) {
    for (let col = 0; col < GRID_SIZE; col++) {
      const coord = `${COL_LABELS[col]}${row + 1}`;
      const id = `r${row}-c${col}`;
      const seed = genesisLookup.get(`${row}-${col}`);

      if (seed) {
        const currentPrice = priceAtCurveShares(seed.initialCurveShares);
        const liquidityPoolUsdt = Number(
          (450 + liquidityAtCurveShares(seed.initialCurveShares)).toFixed(2)
        );
        plots.push({
          id,
          coord,
          row,
          col,
          claimed: true,
          isGenesis: true,
          empireId: id,
          empireName: seed.name,
          ticker: seed.ticker,
          color: seed.color,
          iconId: seed.ticker.toLowerCase(),
          ownerWallet: seed.ownerWallet,
          creatorWallet: ADMIN_PHANTOM_WALLET,
          creatorRewardsEarned: 0,
          totalSupply: TOTAL_PLOT_SUPPLY,
          adminFreeShares: ADMIN_INITIAL_SHARES,
          circulatingCurveShares: seed.initialCurveShares,
          currentPrice,
          liquidityPoolUsdt,
          volume24hUsdt: seed.initialVolume24h,
          priceHistory: buildInitialHistory(currentPrice, seed.idx),
          capturedCount: 1,
        });
      } else {
        plots.push({
          id,
          coord,
          row,
          col,
          claimed: false,
          isGenesis: false,
          empireId: null,
          empireName: 'Unclaimed Land',
          ticker: coord,
          color: '#1E293B',
          ownerWallet: '',
          creatorWallet: '',
          creatorRewardsEarned: 0,
          totalSupply: TOTAL_PLOT_SUPPLY,
          adminFreeShares: 0,
          circulatingCurveShares: 0,
          currentPrice: BASE_FLOOR_PRICE_USDT,
          liquidityPoolUsdt: 0,
          volume24hUsdt: 0,
          priceHistory: [],
          capturedCount: 0,
        });
      }
    }
  }

  return plots;
}

export function createInitialActivities(): ActivityEvent[] {
  const now = Date.now();
  return [
    {
      id: 'act-init-1',
      type: 'BUY',
      timestamp: now - 45_000,
      coord: 'D4',
      empireName: 'Bitcoin Citadel',
      ticker: 'BTC',
      color: '#F59E0B',
      usdtAmount: 240,
      sharesAmount: 4210,
      adminFeeUsdt: 1.2,
      creatorRewardUsdt: 1.2,
      poolUsdt: 237.6,
      creatorWallet: ADMIN_PHANTOM_WALLET,
      actorWallet: '7xKp...9mQz',
      summary: 'Bought 4,210 $BTC shares for $240.00 USDT on D4',
    },
    {
      id: 'act-init-2',
      type: 'BUY',
      timestamp: now - 110_000,
      coord: 'E4',
      empireName: 'Solana Republic',
      ticker: 'SOL',
      color: '#10B981',
      usdtAmount: 185,
      sharesAmount: 3425,
      adminFeeUsdt: 0.93,
      creatorRewardUsdt: 0.93,
      poolUsdt: 183.14,
      creatorWallet: ADMIN_PHANTOM_WALLET,
      actorWallet: '4vRn...3pLx',
      summary: 'Bought 3,425 $SOL shares for $185.00 USDT on E4',
    },
    {
      id: 'act-init-3',
      type: 'SELL',
      timestamp: now - 180_000,
      coord: 'G5',
      empireName: 'Moon Base',
      ticker: 'MOON',
      color: '#8B5CF6',
      usdtAmount: 96,
      sharesAmount: 3000,
      adminFeeUsdt: 0.48,
      creatorRewardUsdt: 0.48,
      poolUsdt: 95.04,
      creatorWallet: ADMIN_PHANTOM_WALLET,
      actorWallet: '1dRt...5hNj',
      summary: 'Sold 3,000 $MOON shares for $96.00 USDT on G5',
    },
    {
      id: 'act-init-4',
      type: 'BUY',
      timestamp: now - 260_000,
      coord: 'D5',
      empireName: 'Cyber Jaipur',
      ticker: 'JPR',
      color: '#EC4899',
      usdtAmount: 310,
      sharesAmount: 6965,
      adminFeeUsdt: 1.55,
      creatorRewardUsdt: 1.55,
      poolUsdt: 306.9,
      creatorWallet: ADMIN_PHANTOM_WALLET,
      actorWallet: '8pLm...4xKt',
      summary: 'Bought 6,965 $JPR shares for $310.00 USDT on D5',
    },
  ];
}

export function createInitialAdminLedger(): AdminLedgerEntry[] {
  const now = Date.now();
  return [
    {
      id: 'led-init-1',
      source: 'TX_TAX',
      timestamp: now - 45_000,
      usdtAmount: 1.2,
      plotCoord: 'D4',
      empireName: 'Bitcoin Citadel',
      fromWallet: '7xKp...9mQz',
      routedTo: ADMIN_PHANTOM_WALLET,
    },
    {
      id: 'led-init-2',
      source: 'TX_TAX',
      timestamp: now - 110_000,
      usdtAmount: 0.93,
      plotCoord: 'E4',
      empireName: 'Solana Republic',
      fromWallet: '4vRn...3pLx',
      routedTo: ADMIN_PHANTOM_WALLET,
    },
  ];
}
