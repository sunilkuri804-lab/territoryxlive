// Environment configuration (Vite client env vars)
export const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL || '';
export const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY || '';
export const PRIVY_APP_ID = import.meta.env.VITE_PRIVY_APP_ID || '';

// Strict Admin-Only Access Control Identities
export const ADMIN_EMAIL = 'sunilkuri804@gmail.com';

// Locked Admin Phantom Wallet Address for fee & supply routing
export const ADMIN_PHANTOM_WALLET =
  import.meta.env.VITE_ADMIN_WALLET || 'FC5EpkBBoS85atoLLERYoTZFEP7ofk9PuwceCc1s1kQS';

// Solana Mainnet SPL-USDT Configuration
export const SOLANA_RPC_URL =
  import.meta.env.VITE_SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com';
export const SOLANA_USDT_MINT = 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB';
export const SOLANA_USDT_DECIMALS = 6;
export const LIQUIDITY_POOL_VAULT_WALLET =
  import.meta.env.VITE_LIQUIDITY_POOL_VAULT || ADMIN_PHANTOM_WALLET;

export function isAdminIdentity(
  email?: string | null,
  walletAddress?: string | null
): boolean {
  const normalizedEmail = (email ?? '').trim().toLowerCase();
  if (normalizedEmail === ADMIN_EMAIL.toLowerCase()) {
    return true;
  }
  const normalizedWallet = (walletAddress ?? '').trim();
  return Boolean(
    normalizedWallet &&
      (normalizedWallet === 'FC5EpkBBoS85atoLLERYoTZFEP7ofk9PuwceCc1s1kQS' ||
        normalizedWallet === ADMIN_PHANTOM_WALLET)
  );
}

// Unchangeable Protocol Fee & Supply Rules
export const TOTAL_PLOT_SUPPLY = 1_000_000;
export const MINT_FEE_USDT = 5.0;
export const ADMIN_INITIAL_SHARE_PCT = 0.02; // 2%
export const ADMIN_INITIAL_SHARES = TOTAL_PLOT_SUPPLY * ADMIN_INITIAL_SHARE_PCT; // 20,000 shares
export const TOTAL_TRADE_FEE_PCT = 0.01; // 1.0% Total Trade Fee
export const ADMIN_FEE_PCT = 0.005; // 0.5% Admin Fee -> ADMIN_PHANTOM_WALLET
export const CREATOR_REWARD_PCT = 0.005; // 0.5% Creator Reward -> Empire creator_wallet
export const POOL_NET_PCT = 0.99; // 99.0% Liquidity Pool
export const TX_TAX_PCT = ADMIN_FEE_PCT; // 0.5% Admin fee alias
export const REFERRAL_COMMISSION_PCT = 0.005; // 0.5% referral simulator bonus

// Bonding Curve Parameters
export const BASE_FLOOR_PRICE_USDT = 0.02;
export const CURVE_STEP_PRICE_USDT = 0.005;
export const CURVE_STEP_SHARES = 1_000;
export const CURVE_SLOPE = CURVE_STEP_PRICE_USDT / CURVE_STEP_SHARES; // $0.000005 per share

// Raid Interval (12 hours in seconds)
export const RAID_INTERVAL_SECONDS = 12 * 60 * 60;
export const RAID_ABSORB_PCT = 0.10; // 10% of loser's USDT liquidity pool

export const GRID_SIZE = 10;
export const COL_LABELS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'];

export const EMPIRE_COLOR_PALETTE = [
  { name: 'Emerald', hex: '#10B981' },
  { name: 'Amber', hex: '#F59E0B' },
  { name: 'Sky', hex: '#0EA5E9' },
  { name: 'Rose', hex: '#F43F5E' },
  { name: 'Violet', hex: '#8B5CF6' },
  { name: 'Cyan', hex: '#06B6D4' },
  { name: 'Orange', hex: '#F97316' },
  { name: 'Lime', hex: '#84CC16' },
];

export interface GenesisSeed {
  row: number;
  col: number;
  name: string;
  ticker: string;
  color: string;
  initialCurveShares: number;
  initialVolume24h: number;
  ownerWallet: string;
}

// 15 central Genesis Empires clustered across rows 3–6, cols 2–7
// All 15 Genesis Empires set creator_wallet = ADMIN_PHANTOM_WALLET
export const GENESIS_EMPIRES: GenesisSeed[] = [
  {
    row: 3,
    col: 3,
    name: 'Bitcoin Citadel',
    ticker: 'BTC',
    color: '#F59E0B',
    initialCurveShares: 7400,
    initialVolume24h: 18420,
    ownerWallet: ADMIN_PHANTOM_WALLET,
  },
  {
    row: 3,
    col: 4,
    name: 'Solana Republic',
    ticker: 'SOL',
    color: '#10B981',
    initialCurveShares: 6800,
    initialVolume24h: 16250,
    ownerWallet: ADMIN_PHANTOM_WALLET,
  },
  {
    row: 3,
    col: 5,
    name: 'Dubai Oasis',
    ticker: 'DXB',
    color: '#0EA5E9',
    initialCurveShares: 4200,
    initialVolume24h: 9840,
    ownerWallet: ADMIN_PHANTOM_WALLET,
  },
  {
    row: 3,
    col: 6,
    name: 'Tokyo Neon',
    ticker: 'TKY',
    color: '#F43F5E',
    initialCurveShares: 5100,
    initialVolume24h: 11900,
    ownerWallet: ADMIN_PHANTOM_WALLET,
  },
  {
    row: 4,
    col: 2,
    name: 'Mars Colony',
    ticker: 'MARS',
    color: '#F97316',
    initialCurveShares: 3100,
    initialVolume24h: 6420,
    ownerWallet: ADMIN_PHANTOM_WALLET,
  },
  {
    row: 4,
    col: 3,
    name: 'Cyber Jaipur',
    ticker: 'JPR',
    color: '#EC4899',
    initialCurveShares: 4900,
    initialVolume24h: 12180,
    ownerWallet: ADMIN_PHANTOM_WALLET,
  },
  {
    row: 4,
    col: 4,
    name: 'Alpha Vault',
    ticker: 'ALPH',
    color: '#06B6D4',
    initialCurveShares: 6200,
    initialVolume24h: 14750,
    ownerWallet: ADMIN_PHANTOM_WALLET,
  },
  {
    row: 4,
    col: 5,
    name: 'Bull Kingdom',
    ticker: 'BULL',
    color: '#84CC16',
    initialCurveShares: 5600,
    initialVolume24h: 13600,
    ownerWallet: ADMIN_PHANTOM_WALLET,
  },
  {
    row: 4,
    col: 6,
    name: 'Moon Base',
    ticker: 'MOON',
    color: '#8B5CF6',
    initialCurveShares: 2400,
    initialVolume24h: 5340,
    ownerWallet: ADMIN_PHANTOM_WALLET,
  },
  {
    row: 5,
    col: 2,
    name: 'Whale Island',
    ticker: 'WHAL',
    color: '#3B82F6',
    initialCurveShares: 4600,
    initialVolume24h: 10900,
    ownerWallet: ADMIN_PHANTOM_WALLET,
  },
  {
    row: 5,
    col: 3,
    name: 'Diamond Peak',
    ticker: 'DMND',
    color: '#14B8A6',
    initialCurveShares: 3800,
    initialVolume24h: 8290,
    ownerWallet: ADMIN_PHANTOM_WALLET,
  },
  {
    row: 5,
    col: 4,
    name: 'Dragon Realm',
    ticker: 'DRGN',
    color: '#EF4444',
    initialCurveShares: 5300,
    initialVolume24h: 12840,
    ownerWallet: ADMIN_PHANTOM_WALLET,
  },
  {
    row: 5,
    col: 5,
    name: 'Titan Fort',
    ticker: 'TITN',
    color: '#6366F1',
    initialCurveShares: 2900,
    initialVolume24h: 5980,
    ownerWallet: ADMIN_PHANTOM_WALLET,
  },
  {
    row: 5,
    col: 6,
    name: 'Nova City',
    ticker: 'NOVA',
    color: '#A855F7',
    initialCurveShares: 3400,
    initialVolume24h: 7450,
    ownerWallet: ADMIN_PHANTOM_WALLET,
  },
  {
    row: 6,
    col: 4,
    name: 'Gold Haven',
    ticker: 'GOLD',
    color: '#EAB308',
    initialCurveShares: 4400,
    initialVolume24h: 9510,
    ownerWallet: ADMIN_PHANTOM_WALLET,
  },
];
