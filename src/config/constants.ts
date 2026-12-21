// Environment configuration (Vite client env vars)
export const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL || '';
export const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY || '';
export const PRIVY_APP_ID =
  import.meta.env.VITE_PRIVY_APP_ID || 'cmxpppzdn00il0gl7dp9vqpf7';

// Strict Admin-Only Access Control Identities
export const ADMIN_EMAIL = 'sunilkuri804@gmail.com';

// Locked Admin Phantom Wallet Address for 0.7% Admin Fee routing
export const ADMIN_FEE_WALLET = '9XEcqn4CfftDGx3DJLdHgPc7KoF9YPUgeQvHaBztCEt2';
export const ADMIN_PHANTOM_WALLET =
  import.meta.env.VITE_ADMIN_WALLET || ADMIN_FEE_WALLET;

// Official Meteora Dynamic Bonding Curve Smart Contract
export const METEORA_DBC_PROGRAM_ID = 'dbcij3LWUppWqq96dh6gJWwBifmcGfLSB5D4DuSMaqN';
export const METEORA_MIGRATION_TARGET_SOL = 85;
export const METEORA_DEVNET_RPC_URL =
  import.meta.env.VITE_SOLANA_DEVNET_RPC || 'https://api.devnet.solana.com';
export const METEORA_DEFAULT_CONFIG_ADDRESS =
  import.meta.env.VITE_METEORA_CONFIG_ADDRESS || '';

// Solana Mainnet Two-Currency Configuration (USDC & SOL Only)
export const SOLANA_RPC_URL =
  import.meta.env.VITE_SOLANA_RPC ||
  import.meta.env.VITE_SOLANA_RPC_URL ||
  'https://api.mainnet-beta.solana.com';
export const SOLANA_USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
export const SOLANA_USDC_DECIMALS = 6;
export const SOLANA_SOL_MINT = 'So11111111111111111111111111111111111111112';
export const SOLANA_SOL_DECIMALS = 9;
export const MIN_SOL_FOR_GAS = 0.002;
// Internal alias so split-transfer helpers route real SPL-USDC
export const SOLANA_USDT_MINT = SOLANA_USDC_MINT;
export const SOLANA_USDT_DECIMALS = SOLANA_USDC_DECIMALS;
export const LIQUIDITY_POOL_VAULT_WALLET =
  import.meta.env.VITE_LIQUIDITY_POOL_VAULT || METEORA_DBC_PROGRAM_ID;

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
      (normalizedWallet === ADMIN_FEE_WALLET ||
        normalizedWallet === ADMIN_PHANTOM_WALLET ||
        normalizedWallet === 'FC5EpkBBoS85atoLLERYoTZFEP7ofk9PuwceCc1s1kQS')
  );
}

// Production Pump.fun Protocol Rules (Fixed 1B Supply, Zero Mint Fee, 20% Admin Allocation, 1% Split Fee)
export const TOTAL_PLOT_SUPPLY = 1_000_000_000; // Fixed 1 Billion Tokens per Coin
export const BONDING_CURVE_CAP_SHARES = 800_000_000; // 800M curve graduation cap (80% of 1B)
export const MINT_FEE_USDT = 0; // Zero creation fee
export const ADMIN_INITIAL_SHARE_PCT = 20; // 20% Admin share allocation per Empire
export const ADMIN_INITIAL_SHARES = 200_000_000; // 200,000,000 shares credited to Admin in user_holdings

export const TOTAL_TRADE_FEE_PCT = 0.01; // 1.0% Total Trade Fee
export const ADMIN_FEE_PCT = 0.007; // 0.7% Admin Fee -> ADMIN_PHANTOM_WALLET
export const CREATOR_REWARD_PCT = 0.003; // 0.3% Creator Reward -> Coin creator_wallet
export const POOL_NET_PCT = 0.99; // 99.0% Bonding Curve Pool
export const TX_TAX_PCT = ADMIN_FEE_PCT;
export const REFERRAL_COMMISSION_PCT = 0.0;

// Automatic Pump.fun Bonding Curve Parameters for 1,000,000,000 Fixed Supply
// Starts at $0.000004 ($4,000 initial MC) -> reaches ~$69,000 MC ($0.000069) at 800M graduation
export const BASE_FLOOR_PRICE_USDT = 0.000004;
export const GRADUATION_PRICE_USDT = 0.000069;
export const CURVE_SLOPE =
  (GRADUATION_PRICE_USDT - BASE_FLOOR_PRICE_USDT) / BONDING_CURVE_CAP_SHARES; // 8.125e-14
export const KING_OF_HILL_MC_USDT = 30_000;
export const GRADUATION_MC_USDT = 69_000;

export const EMPIRE_COLOR_PALETTE = [
  { name: 'Neon Mint', hex: '#4ade80' },
  { name: 'Gold', hex: '#facc15' },
  { name: 'Sky', hex: '#38bdf8' },
  { name: 'Coral', hex: '#f87171' },
  { name: 'Violet', hex: '#a78bfa' },
  { name: 'Cyan', hex: '#22d3ee' },
  { name: 'Orange', hex: '#fb923c' },
  { name: 'Lime', hex: '#a3e635' },
];
