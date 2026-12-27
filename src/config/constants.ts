// Environment configuration (Vite client env vars)
export const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL || '';
export const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY || '';
export const PRIVY_APP_ID =
  import.meta.env.VITE_PRIVY_APP_ID || 'cmxpppzdn00il0gl7dp9vqpf7';

// Strict Admin-Only Access Control Identity
// ONLY this single Solana wallet address can see the Admin Crown or access the Admin Dashboard.
export const OFFICIAL_ADMIN_WALLET = 'Ux5pVkJVC5LV6Xqk48j7F8Siu8kJ3ymbT7hto9PDJAs';
export const ADMIN_EMAIL = 'sunilkuri804@gmail.com';
export const ADMIN_WALLET_STORAGE_KEY = 'territory_admin_wallet';

// Legacy external/old wallets that must be purged and overwritten everywhere
const LEGACY_PURGED_WALLETS = new Set([
  'FC5EpkBBoS85atoLLERYoTZFEP7ofk9PuwceCc1s1kQ5',
  '9XEcqn4CfftDGx3DJLdHgPc7KoF9YPUgeQvHaBztCEt2',
]);

export function isLegacyPurgedWallet(address?: string | null): boolean {
  const trimmed = (address ?? '').trim();
  if (!trimmed) return false;
  return (
    LEGACY_PURGED_WALLETS.has(trimmed) ||
    trimmed.startsWith('FC5EpkBB') ||
    trimmed.endsWith('1s1kQ5') ||
    trimmed.startsWith('9XEcqn4C')
  );
}

function readCachedAdminWallet(): string {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const saved = (window.localStorage.getItem(ADMIN_WALLET_STORAGE_KEY) || '').trim();
      if (saved !== OFFICIAL_ADMIN_WALLET) {
        window.localStorage.setItem(ADMIN_WALLET_STORAGE_KEY, OFFICIAL_ADMIN_WALLET);
      }
    }
  } catch {
    // ignore storage errors
  }
  return OFFICIAL_ADMIN_WALLET;
}

let activeAdminWallet = readCachedAdminWallet();

export function getAdminWallet(): string {
  return OFFICIAL_ADMIN_WALLET;
}

export function setActiveAdminWallet(address: string): void {
  const normalized = (address ?? '').trim();
  if (normalized !== OFFICIAL_ADMIN_WALLET) return;
  activeAdminWallet = OFFICIAL_ADMIN_WALLET;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(ADMIN_WALLET_STORAGE_KEY, OFFICIAL_ADMIN_WALLET);
    }
  } catch {
    // ignore storage errors
  }
}
void activeAdminWallet;

// Live Deployed Custom Anchor Smart Contract on Solana Devnet
export const PROGRAM_ID = 'Ew2JdYNXXiyFfXmhL8yF5W1icYrdrCcS8jWXbwahFiDa';
export const TERRITORY_PROGRAM_SHORT = 'Ew2J...FiDa';
export const PROGRAM_SHORT = TERRITORY_PROGRAM_SHORT;
export const SOLANA_NETWORK = 'devnet' as const;
// Primary dedicated Helius Devnet RPC (with validated VITE_SOLANA_DEV and official Devnet fallback)
const DEFAULT_SOLANA_DEVNET_RPC = 'https://api.devnet.solana.com';
const LIVE_HELIUS_DEVNET_RPC =
  'https://devnet.helius-rpc.com/?api-key=6d537a36-6c95-481e-8d79-228f697d3201';
const ENV_SOLANA_DEV = ((import.meta.env.VITE_SOLANA_DEV as string | undefined) || '').trim();
const VALID_ENV_SOLANA_DEV =
  ENV_SOLANA_DEV.startsWith('https://') && ENV_SOLANA_DEV !== DEFAULT_SOLANA_DEVNET_RPC
    ? ENV_SOLANA_DEV
    : '';

export const SOLANA_RPC_TIMEOUT_MS = 6_000;
export const SOLANA_DEVNET_RPCS = Array.from(
  new Set([LIVE_HELIUS_DEVNET_RPC, VALID_ENV_SOLANA_DEV, DEFAULT_SOLANA_DEVNET_RPC].filter(Boolean))
);
export const SOLANA_DEVNET_RPC_URL = SOLANA_DEVNET_RPCS[0];
export const SOLANA_RPC_URL = SOLANA_DEVNET_RPC_URL;

// Solana Two-Currency Configuration (Devnet USDC & SOL)
export const SOLANA_USDC_MINT = '4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU';
export const SOLANA_USDC_DECIMALS = 6;
export const SOLANA_SOL_MINT = 'So11111111111111111111111111111111111111112';
export const SOLANA_SOL_DECIMALS = 9;
export const MIN_SOL_FOR_GAS = 0.002;
export const BUY_MAX_GAS_RESERVE_SOL = 0.004;
// Internal alias so split-transfer helpers route real Devnet SPL-USDC
export const SOLANA_USDT_MINT = SOLANA_USDC_MINT;
export const SOLANA_USDT_DECIMALS = SOLANA_USDC_DECIMALS;
export const LIQUIDITY_POOL_VAULT_WALLET = PROGRAM_ID;

export function isSafeImageUrl(url?: string | null): boolean {
  const trimmed = (url ?? '').trim();
  if (!trimmed) return true;
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(trimmed)) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function isAdminIdentity(
  _email?: string | null,
  walletAddress?: string | null
): boolean {
  return (walletAddress ?? '').trim() === OFFICIAL_ADMIN_WALLET;
}

// Deployed Anchor Smart Contract Rules (NO SPL Token, NO DEX Graduation)
// Fixed 1,000,000,000 Shares per Empire:
//   - 2% (20,000,000 shares) allocated to Admin's in-app Privy Solana wallet
//   - 98% (980,000,000 shares) locked inside the bonding curve pool PDA
export const TOTAL_PLOT_SUPPLY = 1_000_000_000;
export const ADMIN_INITIAL_SHARE_PCT = 2;
export const ADMIN_INITIAL_SHARES = 20_000_000;
export const BONDING_CURVE_CAP_SHARES = 980_000_000;
export const MINT_FEE_USDT = 0;

// Trade Fee Split (1.0% total, strictly fixed on every Buy & Sell):
//   - Creator: 0.3%
//   - Admin:   0.7%
// 1v1 Empire War Winner Rule (one-time victory reward when 12H war ends):
//   - Winning Empire creator receives 0.5% of the winning Empire's share trading volume (Buy + Sell) during that 12H war window.
export const TOTAL_TRADE_FEE_PCT = 0.01;
export const ADMIN_FEE_PCT = 0.007;
export const CREATOR_REWARD_PCT = 0.003;
export const WAR_WINNER_CREATOR_FEE_PCT = CREATOR_REWARD_PCT;
export const WAR_WINNER_ADMIN_FEE_PCT = ADMIN_FEE_PCT;
export const WAR_BOOST_DURATION_SECONDS = 43_200; // 12 hours (war duration / badge window)
export const POOL_NET_PCT = 0.99;
export const TX_TAX_PCT = ADMIN_FEE_PCT;
export const REFERRAL_COMMISSION_PCT = 0.0;

// Linear Bonding Curve Parameters for 980,000,000 Pool Shares
export const BASE_FLOOR_PRICE_USDT = 0.000004;
export const TARGET_POOL_PRICE_USDT = 0.000069;
export const CURVE_SLOPE =
  (TARGET_POOL_PRICE_USDT - BASE_FLOOR_PRICE_USDT) / BONDING_CURVE_CAP_SHARES;
export const KING_OF_HILL_MC_USDT = 30_000;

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
