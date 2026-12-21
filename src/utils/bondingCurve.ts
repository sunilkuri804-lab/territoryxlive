import {
  ADMIN_FEE_PCT,
  BASE_FLOOR_PRICE_USDT,
  BONDING_CURVE_CAP_SHARES,
  CREATOR_REWARD_PCT,
  CURVE_SLOPE,
  TOTAL_PLOT_SUPPLY,
} from '../config/constants';

export function getEffectiveSlope(
  baseFloorPrice = BASE_FLOOR_PRICE_USDT,
  curveCapShares = BONDING_CURVE_CAP_SHARES
): number {
  if (
    Math.abs(baseFloorPrice - BASE_FLOOR_PRICE_USDT) < 1e-12 &&
    curveCapShares === BONDING_CURVE_CAP_SHARES
  ) {
    return CURVE_SLOPE;
  }
  return Math.max(1e-16, (baseFloorPrice * 16.25) / Math.max(1_000, curveCapShares));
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
  adminTaxUsdt: number; // 0.7% Admin Fee
  creatorRewardUsdt: number; // 0.3% Creator Reward
  netCurveUsdt: number; // 99.0% Bonding Curve Pool
  sharesReceived: number;
  newCurveShares: number;
  oldPrice: number;
  newPrice: number;
  avgFillPrice: number;
  priceImpactPct: number;
}

/**
 * 3-Way Bonding Curve Split on Buy:
 * - Normal:     0.7% Admin Fee -> ADMIN_WALLET, 0.3% Creator Reward -> Creator
 * - War Winner: 0.5% Admin Fee -> ADMIN_WALLET, 0.5% War Winner Reward (12H)
 * - 99.0% Automatic Bonding Curve Pool
 */
export function calculateBuyQuote(
  grossUsdt: number,
  currentCurveShares: number,
  _hasActiveReferrer = false,
  maxPurchasableShares = TOTAL_PLOT_SUPPLY,
  baseFloorPrice = BASE_FLOOR_PRICE_USDT,
  slope = CURVE_SLOPE,
  creatorFeePctOverride?: number,
  adminFeePctOverride?: number
): BuyQuote {
  const safeGross = Math.max(0, grossUsdt);
  const effectiveCreatorPct = creatorFeePctOverride ?? CREATOR_REWARD_PCT;
  const effectiveAdminPct = adminFeePctOverride ?? ADMIN_FEE_PCT;
  const adminTaxUsdt = safeGross * effectiveAdminPct;
  const creatorRewardUsdt = safeGross * effectiveCreatorPct;
  const netCurveUsdt = Math.max(0, safeGross - adminTaxUsdt - creatorRewardUsdt);

  const oldPrice = priceAtCurveShares(currentCurveShares, baseFloorPrice, slope);
  const safeSlope = Math.max(1e-16, slope);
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
  adminTaxUsdt: number; // 0.7% Admin Fee
  creatorRewardUsdt: number; // 0.3% Creator Reward
  netPayoutUsdt: number; // 99.0% Seller Payout
  newCurveShares: number;
  oldPrice: number;
  newPrice: number;
  priceImpactPct: number;
}

/**
 * 3-Way Bonding Curve Split on Sell:
 * - Normal:     0.7% Admin Fee -> ADMIN_WALLET, 0.3% Creator Reward -> Creator
 * - War Winner: 0.5% Admin Fee -> ADMIN_WALLET, 0.5% War Winner Reward (12H)
 * - 99.0% Net Payout to Seller
 */
export function calculateSellQuote(
  sharesToSell: number,
  currentCurveShares: number,
  liquidityPoolUsdt: number,
  _hasActiveReferrer = false,
  baseFloorPrice = BASE_FLOOR_PRICE_USDT,
  slope = CURVE_SLOPE,
  creatorFeePctOverride?: number,
  adminFeePctOverride?: number
): SellQuote {
  const safeShares = Math.max(0, Math.min(sharesToSell, currentCurveShares));
  const oldPrice = priceAtCurveShares(currentCurveShares, baseFloorPrice, slope);
  const newCurveShares = Math.max(0, currentCurveShares - safeShares);
  const curvedDelta = currentCurveShares - newCurveShares;

  const curveIntegralPayout =
    oldPrice * curvedDelta - 0.5 * slope * curvedDelta * curvedDelta;

  let grossPayoutUsdt = Math.max(0, curveIntegralPayout);
  if (liquidityPoolUsdt >= 0 && grossPayoutUsdt > liquidityPoolUsdt) {
    grossPayoutUsdt = liquidityPoolUsdt;
  }

  const effectiveCreatorPct = creatorFeePctOverride ?? CREATOR_REWARD_PCT;
  const effectiveAdminPct = adminFeePctOverride ?? ADMIN_FEE_PCT;
  const adminTaxUsdt = grossPayoutUsdt * effectiveAdminPct;
  const creatorRewardUsdt = grossPayoutUsdt * effectiveCreatorPct;
  const netPayoutUsdt = Math.max(0, grossPayoutUsdt - adminTaxUsdt - creatorRewardUsdt);
  const newPrice = priceAtCurveShares(newCurveShares, baseFloorPrice, slope);
  const priceImpactPct = oldPrice > 0 ? ((newPrice - oldPrice) / oldPrice) * 100 : 0;

  return {
    sharesToSell: safeShares,
    grossPayoutUsdt,
    adminTaxUsdt,
    creatorRewardUsdt,
    netPayoutUsdt,
    newCurveShares,
    oldPrice,
    newPrice,
    priceImpactPct,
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
  if (!Number.isFinite(value) || value <= 0) return '$0.000000';
  if (value >= 1) return `$${value.toFixed(4)}`;
  if (value >= 0.01) return `$${value.toFixed(5)}`;
  if (value >= 0.0001) return `$${value.toFixed(6)}`;
  if (value >= 0.0000001) return `$${value.toFixed(6)}`;
  return `$${value.toExponential(2)}`;
}

export function formatCompactUsdt(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '$0';
  if (value >= 1_000_000) return `$${(value / 1_000_000).toFixed(2)}M`;
  if (value >= 1_000) return `$${(value / 1_000).toFixed(2)}K`;
  if (value >= 1) return `$${value.toFixed(2)}`;
  return `$${value.toFixed(2)}`;
}

export function formatShares(shares: number): string {
  if (!Number.isFinite(shares) || shares <= 0) return '0';
  if (shares >= 1_000_000_000) return `${(shares / 1_000_000_000).toFixed(2)}B`;
  if (shares >= 1_000_000) return `${(shares / 1_000_000).toFixed(2)}M`;
  return Math.floor(shares).toLocaleString('en-US');
}

export function formatFullShares(shares: number): string {
  if (!Number.isFinite(shares) || shares <= 0) return '0';
  return Math.floor(shares).toLocaleString('en-US');
}

export function shortenAddress(addr: string | null): string {
  if (!addr) return '';
  if (addr.length <= 12) return addr;
  return `${addr.slice(0, 4)}...${addr.slice(-4)}`;
}
