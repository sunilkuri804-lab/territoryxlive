export type WalletProviderType = 'privy' | null;

export interface WalletState {
  connected: boolean;
  provider: WalletProviderType;
  address: string | null;
  usdtBalance: number; // Live SPL-USDC balance
  solBalance?: number; // Live native SOL balance (Devnet gas)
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
  tradeSide?: 'buy' | 'sell' | 'mint';
}

export interface Plot {
  id: string;
  coord: string; // e.g., "A1".."J10"
  plotIndex?: number; // 0..99 slot index on the 10x10 Field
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
  creatorWallet: string; // Permanently stored Solana address
  creatorRewardsEarned: number; // Cumulative 0.3% Creator Rewards + 1v1 War victory rewards earned
  totalSupply: number; // Fixed 1,000,000,000 shares (NO SPL token created)
  adminFreeShares: number; // 20,000,000 (2% allocated to ADMIN_WALLET; hidden from normal users)
  circulatingCurveShares: number; // shares bought along bonding curve (out of 980M pool)
  currentPrice: number; // starts at $0.000004 ($4K MC)
  liquidityPoolUsdt: number;
  volume24hUsdt: number;
  priceHistory: PricePoint[];
  capturedCount: number;
  poolConfigured?: boolean;
  poolSharePct?: number; // 98% locked in bonding curve pool
  creatorKeptPct?: number; // 2% Admin shares
  initialPriceUsdt?: number;
  createdAt?: number;
  lastTradedAt?: number;
  lastTradeSide?: 'buy' | 'sell';
  // Live Anchor Smart Contract fields (Ew2JdYNXXiyFfXmhL8yF5W1icYrdrCcS8jWXbwahFiDa)
  poolPda?: string;
  empireIdU64?: string;
  warBoostUntil?: number; // unix ms when 12H War Champion badge expires
  onChainCreated?: boolean;
}

export type ActivityType = 'BUY' | 'SELL' | 'MINT';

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
  rewardUsdt: number; // 0.3% trade fee (or 0.5% of winning Empire's 12H war volume)
  adminFeeUsdt: number; // 0.7% Admin Fee
  poolUsdt: number; // 99.0% Pool
  creatorWallet: string;
  traderWallet: string;
  txSignature: string;
  onChainSubmitted?: boolean;
}

export interface AdminLedgerEntry {
  id: string;
  source: 'TX_TAX';
  timestamp: number;
  usdtAmount: number; // 0.7% Admin Fee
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
}

export interface SupabaseUserHolding {
  id: string;
  empireId: string;
  walletAddress: string;
  userEmail?: string;
  shares: number;
  avgEntryPrice: number;
  totalInvestedUsdt: number;
  updatedAt: number;
}

export interface HolderBalance {
  wallet: string;
  shares: number;
}

export interface AdminPayoutEntry {
  id: string;
  timestamp: number;
  kind: 'WITHDRAW_SOL' | 'WITHDRAW_USDT';
  usdtAmount: number;
  solAmount?: number;
  label?: string;
  empireName?: string;
  ticker?: string;
  toAddress: string;
  txSignature: string;
}

export interface EmpireComment {
  id: string;
  empireId: string;
  authorWallet: string;
  text: string;
  timestamp: number;
  imageUrl?: string;
  parentId?: string;
  upvotes?: number;
  upvotedBy?: string[];
}

// Backwards-compatible alias
export type PhantomPayoutEntry = AdminPayoutEntry;

export interface ReferralState {
  myCode: string;
  appliedReferrerCode: string | null;
  referredTradersCount: number;
  referredVolumeUsdt: number;
  commissionEarnedUsdt: number;
}

export type ActiveTab = 'map' | 'field' | 'trophy' | 'wallet' | 'admin';
