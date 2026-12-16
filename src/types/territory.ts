export type WalletProviderType = 'privy' | null;

export interface WalletState {
  connected: boolean;
  provider: WalletProviderType;
  address: string | null;
  usdtBalance: number;
  chainLabel: string;
  authMethod?: 'email' | 'google';
  displayName?: string;
  email?: string;
  embeddedSecretKey?: string;
  recoveryPhrase?: string;
  sessionExpiresAt?: number;
}

export interface PricePoint {
  timestamp: number;
  price: number;
  label: string;
  open?: number;
  high?: number;
  low?: number;
  close?: number;
  volumeUsdt?: number;
  tradeSide?: 'buy' | 'sell' | 'raid' | 'mint';
}

export interface Plot {
  id: string; // e.g., "r3-c4"
  coord: string; // e.g., "E4"
  row: number;
  col: number;
  claimed: boolean;
  isGenesis: boolean;
  empireId: string | null;
  empireName: string;
  ticker: string;
  color: string;
  logoUrl?: string;
  iconId?: string;
  ownerWallet: string;
  creatorWallet: string; // Permanently stored Solana address (ADMIN_PHANTOM_WALLET for Genesis)
  creatorRewardsEarned: number; // Cumulative 0.5% SPL-USDT Creator Rewards earned
  totalSupply: number; // 1,000,000 shares
  adminFreeShares: number; // 20,000 shares (2%)
  circulatingCurveShares: number; // shares bought along bonding curve above base
  currentPrice: number; // starts at $0.02 USDT
  liquidityPoolUsdt: number;
  volume24hUsdt: number;
  priceHistory: PricePoint[];
  capturedCount: number;
  lastRaidAt?: number;
  poolConfigured?: boolean;
  poolSharePct?: number; // % of total supply allocated to bonding curve pool
  creatorKeptPct?: number; // % of total supply kept by creator
  initialPriceUsdt?: number; // Starting share price (Initial USDT / Pool Shares)
  lastTradedAt?: number;
  lastTradeSide?: 'buy' | 'sell';
}

export type ActivityType = 'BUY' | 'SELL' | 'MINT' | 'RAID' | 'POOL';

export interface ActivityEvent {
  id: string;
  type: ActivityType;
  timestamp: number;
  empireId?: string;
  coord: string;
  empireName: string;
  ticker: string;
  color: string;
  usdtAmount: number;
  sharesAmount?: number;
  adminFeeUsdt?: number;
  creatorRewardUsdt?: number;
  poolUsdt?: number;
  creatorWallet?: string;
  actorWallet: string;
  txSignature?: string;
  onChainSubmitted?: boolean;
  summary: string;
}

export interface CreatorRewardEntry {
  id: string;
  timestamp: number;
  empireId: string;
  empireName: string;
  ticker: string;
  coord: string;
  tradeType: 'BUY' | 'SELL';
  tradeUsdtAmount: number;
  rewardUsdt: number; // 0.5% Creator Reward
  adminFeeUsdt: number; // 0.5% Admin Fee
  poolUsdt: number; // 99.0% Pool
  creatorWallet: string;
  traderWallet: string;
  txSignature: string;
  onChainSubmitted?: boolean;
}

export interface AdminLedgerEntry {
  id: string;
  source: 'MINT_FEE' | 'TX_TAX';
  timestamp: number;
  usdtAmount: number;
  plotCoord: string;
  empireName: string;
  fromWallet: string;
  routedTo: string;
  txSignature?: string;
}

export interface UserHolding {
  plotId: string;
  shares: number;
  avgEntryPrice: number;
  totalInvestedUsdt: number;
  adminShares?: number;
}

export interface PhantomPayoutEntry {
  id: string;
  timestamp: number;
  kind: 'WITHDRAW_USDT' | 'SELL_SHARES';
  usdtAmount: number;
  sharesSold?: number;
  empireName?: string;
  ticker?: string;
  toAddress: string;
  txSignature: string;
}

export interface RaidOutcome {
  id: string;
  timestamp: number;
  winnerId: string;
  winnerName: string;
  winnerCoord: string;
  winnerColor: string;
  loserId: string;
  loserName: string;
  loserCoord: string;
  absorbedUsdt: number;
  winnerNewPrice: number;
  flippedCoord: string;
}

export interface ReferralState {
  myCode: string;
  appliedReferrerCode: string | null;
  referredTradersCount: number;
  referredVolumeUsdt: number;
  commissionEarnedUsdt: number;
}

export type ActiveTab = 'map' | 'leaderboard' | 'admin';
