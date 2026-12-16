import {
  ADMIN_FEE_PCT,
  BASE_FLOOR_PRICE_USDT,
  CREATOR_REWARD_PCT,
  CURVE_SLOPE,
  TOTAL_PLOT_SUPPLY,
} from '../config/constants';

export function getEffectiveSlope(
  baseFloorPrice = BASE_FLOOR_PRICE_USDT,
  poolShares = TOTAL_PLOT_SUPPLY * 0.98
): number {
  if (Math.abs(baseFloorPrice - BASE_FLOOR_PRICE_USDT) < 1e-9 && poolShares === TOTAL_PLOT_SUPPLY * 0.98) {
    return CURVE_SLOPE;
  }
  const safePool = Math.max(1_000, poolShares);
  return Math.max(1e-14, baseFloorPrice / (safePool * 0.25));
}

export function priceAtCurveShares(
  curveShares: number,
  baseFloorPrice = BASE_FLOOR_PRICE_USDT,
  slope = CURVE_SLOPE
): number {
  const safeShares = Math.max(0, curveShares);
  return Math.max(baseFloorPrice, baseFloorPrice + slope * safeShares);
}

export function liquidityAtCurveShares(
  curveShares: number,
  baseFloorPrice = BASE_FLOOR_PRICE_USDT,
  slope = CURVE_SLOPE
): number {
  const s = Math.max(0, curveShares);
  return baseFloorPrice * s + 0.5 * slope * s * s;
}

export interface BuyQuote {
  grossUsdt: number;
  adminTaxUsdt: number; // 0.5% Admin Fee
  creatorRewardUsdt: number; // 0.5% Creator Reward
  referralUsdt: number;
  netCurveUsdt: number; // 99.0% Pool
  sharesReceived: number;
  newCurveShares: number;
  oldPrice: number;
  newPrice: number;
  avgFillPrice: number;
  priceImpactPct: number;
}

/**
 * 3-Way Bonding Curve Split on Buy:
 * - 0.5% Admin Fee -> ADMIN_PHANTOM_WALLET
 * - 0.5% Creator Reward -> Empire creator_wallet
 * - 99.0% Liquidity Pool
 */
export function calculateBuyQuote(
  grossUsdt: number,
  currentCurveShares: number,
  _hasActiveReferrer: boolean,
  maxPurchasableShares = TOTAL_PLOT_SUPPLY,
  baseFloorPrice = BASE_FLOOR_PRICE_USDT,
  slope = CURVE_SLOPE
): BuyQuote {
  const safeGross = Math.max(0, grossUsdt);
  const adminTaxUsdt = safeGross * ADMIN_FEE_PCT;
  const creatorRewardUsdt = safeGross * CREATOR_REWARD_PCT;
  const referralUsdt = 0;
  const netCurveUsdt = Math.max(0, safeGross - adminTaxUsdt - creatorRewardUsdt);

  const oldPrice = priceAtCurveShares(currentCurveShares, baseFloorPrice, slope);
  const safeSlope = Math.max(1e-14, slope);
  const discriminant = oldPrice * oldPrice + 2 * safeSlope * netCurveUsdt;
  let sharesReceived = (-oldPrice + Math.sqrt(discriminant)) / safeSlope;
  sharesReceived = Math.min(sharesReceived, Math.max(0, maxPurchasableShares));

  const newCurveShares = currentCurveShares + sharesReceived;
  const newPrice = priceAtCurveShares(newCurveShares, baseFloorPrice, slope);
  const avgFillPrice = sharesReceived > 0 ? netCurveUsdt / sharesReceived : oldPrice;
  const priceImpactPct = oldPrice > 0 ? ((newPrice - oldPrice) / oldPrice) * 100 : 0;

  return {
    grossUsdt: safeGross,
    adminTaxUsdt,
    creatorRewardUsdt,
    referralUsdt,
    netCurveUsdt,
    sharesReceived,
    newCurveShares,
    oldPrice,
    newPrice,
    avgFillPrice,
    priceImpactPct,
  };
}

export interface SellQuote {
  sharesToSell: number;
  grossPayoutUsdt: number;
  adminTaxUsdt: number; // 0.5% Admin Fee
  creatorRewardUsdt: number; // 0.5% Creator Reward
  referralUsdt: number;
  netPayoutUsdt: number; // 99.0% Seller Payout
  newCurveShares: number;
  oldPrice: number;
  newPrice: number;
  priceImpactPct: number;
}

/**
 * 3-Way Bonding Curve Split on Sell:
 * - 0.5% Admin Fee -> ADMIN_PHANTOM_WALLET
 * - 0.5% Creator Reward -> Empire creator_wallet
 * - 99.0% Net Payout from Empire Liquidity Pool
 */
export function calculateSellQuote(
  sharesToSell: number,
  currentCurveShares: number,
  liquidityPoolUsdt: number,
  _hasActiveReferrer: boolean,
  baseFloorPrice = BASE_FLOOR_PRICE_USDT,
  slope = CURVE_SLOPE
): SellQuote {
  const safeShares = Math.max(0, sharesToSell);
  const oldPrice = priceAtCurveShares(currentCurveShares, baseFloorPrice, slope);
  const newCurveShares = Math.max(0, currentCurveShares - safeShares);
  const curvedDelta = currentCurveShares - newCurveShares;
  const floorDelta = Math.max(0, safeShares - curvedDelta);

  const curveIntegralPayout =
    oldPrice * curvedDelta - 0.5 * slope * curvedDelta * curvedDelta;
  const floorPayout = baseFloorPrice * floorDelta;

  let grossPayoutUsdt = Math.max(0, curveIntegralPayout + floorPayout);
  if (liquidityPoolUsdt > 0 && grossPayoutUsdt > liquidityPoolUsdt) {
    grossPayoutUsdt = liquidityPoolUsdt;
  }

  const adminTaxUsdt = grossPayoutUsdt * ADMIN_FEE_PCT;
  const creatorRewardUsdt = grossPayoutUsdt * CREATOR_REWARD_PCT;
  const referralUsdt = 0;
  const netPayoutUsdt = Math.max(0, grossPayoutUsdt - adminTaxUsdt - creatorRewardUsdt);
  const newPrice = priceAtCurveShares(newCurveShares, baseFloorPrice, slope);
  const priceImpactPct = oldPrice > 0 ? ((newPrice - oldPrice) / oldPrice) * 100 : 0;

  return {
    sharesToSell: safeShares,
    grossPayoutUsdt,
    adminTaxUsdt,
    creatorRewardUsdt,
    referralUsdt,
    netPayoutUsdt,
    newCurveShares,
    oldPrice,
    newPrice,
    priceImpactPct,
  };
}

/**
 * Used when a winning plot absorbs 10% of a losing plot's USDT liquidity pool during a Raid.
 * Converts absorbed USDT into upward curve progression, boosting the winner's share price.
 */
export function absorbLiquidityIntoCurve(
  absorbedUsdt: number,
  currentCurveShares: number,
  baseFloorPrice = BASE_FLOOR_PRICE_USDT,
  slope = CURVE_SLOPE
): { newCurveShares: number; newPrice: number } {
  const p0 = priceAtCurveShares(currentCurveShares, baseFloorPrice, slope);
  const safeSlope = Math.max(1e-14, slope);
  const discriminant = p0 * p0 + 2 * safeSlope * Math.max(0, absorbedUsdt);
  const deltaShares = (-p0 + Math.sqrt(discriminant)) / safeSlope;
  const newCurveShares = currentCurveShares + deltaShares;
  return {
    newCurveShares,
    newPrice: priceAtCurveShares(newCurveShares, baseFloorPrice, slope),
  };
}

export function formatUsdt(value: number, decimals = 2): string {
  if (!Number.isFinite(value)) return '$0.00';
  return `$${value.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

export function formatSharePrice(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '$0.0000';
  if (value >= 0.01) return `$${value.toFixed(4)}`;
  if (value >= 0.00001) return `$${value.toFixed(6)}`;
  return `$${value.toExponential(2)}`;
}

export function formatCompactUsdt(value: number): string {
  if (!Number.isFinite(value)) return '$0';
  if (value >= 1_000_000) return `$${(value / 1_000_000).toFixed(2)}M`;
  if (value >= 1_000) return `$${(value / 1_000).toFixed(1)}K`;
  return `$${value.toFixed(0)}`;
}

export function formatShares(shares: number): string {
  if (!Number.isFinite(shares)) return '0';
  return Math.floor(shares).toLocaleString('en-US');
}

export function shortenAddress(addr: string | null): string {
  if (!addr) return '';
  if (addr.length <= 12) return addr;
  return `${addr.slice(0, 4)}...${addr.slice(-4)}`;
}

export function formatCountdown(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}
