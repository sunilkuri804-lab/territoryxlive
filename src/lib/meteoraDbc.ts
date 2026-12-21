import BN from 'bn.js';
import {
  Connection,
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  Transaction,
  type SendOptions,
  type TransactionSignature,
} from '@solana/web3-v1';
import {
  ActivationType,
  BaseFeeMode,
  CollectFeeMode,
  DYNAMIC_BONDING_CURVE_PROGRAM_ID,
  DynamicBondingCurveClient,
  MigrationFeeOption,
  MigrationOption,
  TokenAuthorityOption,
  TokenDecimal,
  TokenType,
  buildCurve,
  deriveDbcPoolAddress,
  getCurrentPoint,
} from '@meteora-ag/dynamic-bonding-curve-sdk';
import {
  ADMIN_FEE_WALLET as CONFIG_ADMIN_FEE_WALLET,
  METEORA_DBC_PROGRAM_ID as CONFIG_PROGRAM_ID,
  METEORA_DEFAULT_CONFIG_ADDRESS,
  METEORA_DEVNET_RPC_URL,
  METEORA_MIGRATION_TARGET_SOL,
  SOLANA_RPC_URL,
  SOLANA_SOL_MINT,
} from '../config/constants';

const NATIVE_SOL_MINT = new PublicKey(SOLANA_SOL_MINT);

export const METEORA_DBC_PROGRAM_ID =
  CONFIG_PROGRAM_ID || DYNAMIC_BONDING_CURVE_PROGRAM_ID.toBase58();
export const ADMIN_FEE_WALLET = CONFIG_ADMIN_FEE_WALLET;
export const METEORA_PROGRAM_SHORT = `${METEORA_DBC_PROGRAM_ID.slice(
  0,
  6
)}...${METEORA_DBC_PROGRAM_ID.slice(-5)}`;
export const METEORA_TOTAL_SUPPLY = 1_000_000_000;
export const METEORA_TOKEN_DECIMALS = 6;
export const METEORA_MIGRATION_TARGET = METEORA_MIGRATION_TARGET_SOL;

export type MeteoraNetwork = 'devnet' | 'mainnet-beta';

export const METEORA_NETWORK_RPCS: Record<MeteoraNetwork, string> = {
  devnet: METEORA_DEVNET_RPC_URL,
  'mainnet-beta': SOLANA_RPC_URL,
};

export interface PhantomWalletAdapter {
  publicKey: PublicKey | null;
  isPhantom?: boolean;
  isConnected?: boolean;
  connect: (options?: { onlyIfTrusted?: boolean }) => Promise<{ publicKey: { toBase58(): string } }>;
  disconnect?: () => Promise<void>;
  signTransaction: (tx: Transaction) => Promise<Transaction>;
  signAllTransactions?: (txs: Transaction[]) => Promise<Transaction[]>;
  signAndSendTransaction?: (
    tx: Transaction,
    options?: SendOptions
  ) => Promise<{ signature: TransactionSignature }>;
  on?: (event: string, listener: (...args: unknown[]) => void) => void;
  off?: (event: string, listener: (...args: unknown[]) => void) => void;
}

export interface MeteoraPoolProgress {
  poolAddress: string;
  baseMint: string;
  configAddress: string;
  lockedSolReserve: number;
  quoteReserveLamports: string;
  migrationTargetSol: number;
  progressPct: number;
  isMigrated: boolean;
  sqrtPrice: string;
}

export interface StoredMeteoraPool {
  poolAddress: string;
  mintAddress: string;
  configAddress: string;
  name: string;
  symbol: string;
  uri: string;
  network: MeteoraNetwork;
  creatorWallet: string;
  txSignature: string;
  createdAt: number;
}

const CONFIG_STORAGE_KEY = 'territoryx_meteora_partner_config_v1';
const POOLS_STORAGE_KEY = 'territoryx_meteora_pools_v1';

// 5-second stale-while-revalidate RPC cache + in-flight request deduplication
// Prevents Solana RPC rate-limiting under 100,000+ concurrent war views.
export const METEORA_POOL_CACHE_TTL_MS = 5_000;
const METEORA_POOL_STALE_MAX_MS = 60_000;

interface PoolProgressCacheEntry {
  data: MeteoraPoolProgress;
  fetchedAt: number;
}

const poolProgressCache = new Map<string, PoolProgressCacheEntry>();
const poolProgressInFlight = new Map<string, Promise<MeteoraPoolProgress>>();

function buildPoolCacheKey(connection: Connection, poolAddress: string): string {
  return `${connection.rpcEndpoint}::${poolAddress.trim()}`;
}

export function invalidatePoolProgressCache(poolAddress?: string): void {
  if (!poolAddress) {
    poolProgressCache.clear();
    return;
  }
  const needle = `::${poolAddress.trim()}`;
  for (const key of poolProgressCache.keys()) {
    if (key.endsWith(needle)) {
      poolProgressCache.delete(key);
    }
  }
}

/** Creates a v1.x Connection matching Meteora DBC SDK internals. */
export function createMeteoraConnection(network: MeteoraNetwork): Connection {
  return new Connection(METEORA_NETWORK_RPCS[network], 'confirmed');
}

/** Returns the browser Phantom provider if installed. */
export function getPhantomProvider(): PhantomWalletAdapter | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    phantom?: { solana?: PhantomWalletAdapter };
    solana?: PhantomWalletAdapter;
  };
  const provider = w.phantom?.solana ?? w.solana ?? null;
  if (!provider) return null;
  return provider;
}

/** Connects Phantom wallet and normalizes publicKey to Meteora SDK's v1 PublicKey. */
export async function connectPhantomWallet(): Promise<{
  provider: PhantomWalletAdapter;
  address: string;
}> {
  const provider = getPhantomProvider();
  if (!provider) {
    throw new Error(
      'Phantom wallet extension not detected. Install or open Phantom to sign Meteora DBC transactions.'
    );
  }
  const resp = await provider.connect();
  const address = resp.publicKey?.toBase58?.() || provider.publicKey?.toBase58?.();
  if (!address) {
    throw new Error('Could not read wallet address from Phantom.');
  }
  return { provider, address };
}

/** Returns Solscan link for a transaction or account, respecting network cluster. */
export function getSolscanUrl(
  kind: 'tx' | 'account',
  value: string,
  network: MeteoraNetwork = 'mainnet-beta'
): string {
  const cluster = network === 'devnet' ? '?cluster=devnet' : '';
  return `https://solscan.io/${kind}/${value}${cluster}`;
}

export function loadMeteoraConfigAddress(network: MeteoraNetwork): string {
  if (typeof window === 'undefined') return METEORA_DEFAULT_CONFIG_ADDRESS;
  try {
    const raw = localStorage.getItem(CONFIG_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<Record<MeteoraNetwork, string>>;
      const found = parsed[network];
      if (found && found.length >= 32) return found;
    }
  } catch {
    // ignore storage read error
  }
  return network === 'mainnet-beta' ? METEORA_DEFAULT_CONFIG_ADDRESS : '';
}

export function saveMeteoraConfigAddress(
  network: MeteoraNetwork,
  configAddress: string
): void {
  if (typeof window === 'undefined') return;
  try {
    const raw = localStorage.getItem(CONFIG_STORAGE_KEY);
    const parsed: Partial<Record<MeteoraNetwork, string>> = raw
      ? (JSON.parse(raw) as Partial<Record<MeteoraNetwork, string>>)
      : {};
    parsed[network] = configAddress;
    localStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(parsed));
  } catch {
    // ignore storage write error
  }
}

export function loadMeteoraPoolRecords(): StoredMeteoraPool[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(POOLS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as StoredMeteoraPool[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveMeteoraPoolRecord(record: StoredMeteoraPool): void {
  if (typeof window === 'undefined') return;
  try {
    const existing = loadMeteoraPoolRecords().filter(
      (p) => p.poolAddress !== record.poolAddress
    );
    localStorage.setItem(
      POOLS_STORAGE_KEY,
      JSON.stringify([record, ...existing].slice(0, 50))
    );
  } catch {
    // ignore storage write error
  }
}

function getWalletPublicKey(wallet: PhantomWalletAdapter): PublicKey {
  const addr = wallet.publicKey?.toBase58?.();
  if (!addr) {
    throw new Error('Wallet is not connected. Connect Phantom first.');
  }
  return new PublicKey(addr);
}

/**
 * Prepares a v1 Transaction with fresh blockhash, optional extra Keypair signers,
 * signs with the connected Phantom wallet, broadcasts to Solana, and confirms on-chain.
 */
async function signSendAndConfirm(
  connection: Connection,
  wallet: PhantomWalletAdapter,
  tx: Transaction,
  extraSigners: Keypair[] = []
): Promise<string> {
  const payer = getWalletPublicKey(wallet);
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash('confirmed');
  tx.feePayer = payer;
  tx.recentBlockhash = blockhash;

  if (extraSigners.length > 0) {
    tx.partialSign(...extraSigners);
  }

  let signature: string;
  if (wallet.signTransaction) {
    const signedTx = await wallet.signTransaction(tx);
    signature = await connection.sendRawTransaction(signedTx.serialize(), {
      skipPreflight: false,
      preflightCommitment: 'confirmed',
    });
  } else if (wallet.signAndSendTransaction) {
    const res = await wallet.signAndSendTransaction(tx, {
      skipPreflight: false,
      preflightCommitment: 'confirmed',
    });
    signature = res.signature;
  } else {
    throw new Error('Connected wallet does not support signing Solana transactions.');
  }

  const confirmation = await connection.confirmTransaction(
    { signature, blockhash, lastValidBlockHeight },
    'confirmed'
  );
  if (confirmation.value.err) {
    throw new Error(
      `Meteora transaction failed on-chain: ${JSON.stringify(confirmation.value.err)}`
    );
  }
  return signature;
}

/**
 * Registers the TerritoryX Partner Config on Meteora's DBC smart contract:
 * - 1.0% total trading fee (100 bps): 0.3% Creator + 0.7% ADMIN_FEE_WALLET
 * - 1,000,000,000 fixed token supply, 6 decimals, immutable authority
 * - 85 SOL migration target into 100% permanently locked Meteora DAMM v2 pool
 */
export async function createPartnerConfig(
  connection: Connection,
  wallet: PhantomWalletAdapter
): Promise<{ configAddress: string; txSignature: string }> {
  const payer = getWalletPublicKey(wallet);
  const adminFeePubkey = new PublicKey(ADMIN_FEE_WALLET);
  if (payer.toBase58() !== ADMIN_FEE_WALLET) {
    throw new Error(
      `Only the Admin Fee Wallet (${ADMIN_FEE_WALLET}) can initialize the Meteora Partner Config.`
    );
  }

  const client = new DynamicBondingCurveClient(connection, 'confirmed');
  const configKeypair = Keypair.generate();

  const curveConfig = buildCurve({
    token: {
      tokenType: TokenType.SPLToken,
      tokenBaseDecimal: TokenDecimal.SIX,
      tokenQuoteDecimal: TokenDecimal.NINE,
      tokenAuthorityOption: TokenAuthorityOption.Immutable,
      totalTokenSupply: METEORA_TOTAL_SUPPLY,
      leftover: 0,
    },
    fee: {
      baseFeeParams: {
        baseFeeMode: BaseFeeMode.FeeSchedulerLinear,
        feeSchedulerParam: {
          startingFeeBps: 100, // 1.0% total trading fee
          endingFeeBps: 100,
          numberOfPeriod: 0,
          totalDuration: 0,
        },
      },
      dynamicFeeEnabled: false,
      collectFeeMode: CollectFeeMode.QuoteToken,
      creatorTradingFeePercentage: 30, // 30% of 1% = 0.3% Creator, 70% = 0.7% Admin Fee Wallet
      poolCreationFee: 0,
      enableFirstSwapWithMinFee: false,
    },
    migration: {
      migrationOption: MigrationOption.MET_DAMM_V2,
      migrationFeeOption: MigrationFeeOption.FixedBps100,
      migrationFee: {
        feePercentage: 0,
        creatorFeePercentage: 0,
      },
    },
    liquidityDistribution: {
      partnerPermanentLockedLiquidityPercentage: 100,
      partnerLiquidityPercentage: 0,
      creatorPermanentLockedLiquidityPercentage: 0,
      creatorLiquidityPercentage: 0,
    },
    lockedVesting: {
      totalLockedVestingAmount: 0,
      numberOfVestingPeriod: 0,
      cliffUnlockAmount: 0,
      totalVestingDuration: 0,
      cliffDurationFromMigrationTime: 0,
    },
    activationType: ActivationType.Slot,
    percentageSupplyOnMigration: 20,
    migrationQuoteThreshold: METEORA_MIGRATION_TARGET_SOL,
  });

  const tx = await client.partner.createConfig2({
    ...curveConfig,
    config: configKeypair.publicKey,
    feeClaimer: adminFeePubkey,
    leftoverReceiver: adminFeePubkey,
    quoteMint: NATIVE_SOL_MINT,
    payer,
    transferFeeParameters: null,
  });

  const txSignature = await signSendAndConfirm(connection, wallet, tx, [configKeypair]);
  return {
    configAddress: configKeypair.publicKey.toBase58(),
    txSignature,
  };
}

/**
 * Launches a new SPL token + locked Meteora DBC bonding curve pool PDA on-chain.
 * User liquidity is deposited strictly into the smart contract vault PDA.
 */
export async function launchEmpireToken(
  connection: Connection,
  wallet: PhantomWalletAdapter,
  configAddress: string,
  name: string,
  symbol: string,
  uri: string
): Promise<{ mintAddress: string; poolAddress: string; txSignature: string }> {
  const payer = getWalletPublicKey(wallet);
  const trimmedConfig = configAddress.trim();
  if (!trimmedConfig) {
    throw new Error(
      'Meteora Partner Config Address is not set yet. Initialize Partner Config first.'
    );
  }
  const configPubkey = new PublicKey(trimmedConfig);
  const baseMintKeypair = Keypair.generate();

  const client = new DynamicBondingCurveClient(connection, 'confirmed');
  const tx = await client.creator.createPool({
    name: name.trim(),
    symbol: symbol.trim().toUpperCase(),
    uri: uri.trim(),
    payer,
    poolCreator: payer,
    config: configPubkey,
    baseMint: baseMintKeypair.publicKey,
  });

  const poolPubkey = deriveDbcPoolAddress(
    NATIVE_SOL_MINT,
    baseMintKeypair.publicKey,
    configPubkey
  );
  const txSignature = await signSendAndConfirm(connection, wallet, tx, [baseMintKeypair]);

  return {
    mintAddress: baseMintKeypair.publicKey.toBase58(),
    poolAddress: poolPubkey.toBase58(),
    txSignature,
  };
}

/**
 * Buys tokens directly against Meteora's locked bonding curve vault using native SOL.
 */
export async function buyOnCurve(
  connection: Connection,
  wallet: PhantomWalletAdapter,
  poolAddress: string,
  solAmount: number,
  slippageBps = 200
): Promise<{ txSignature: string; minimumAmountOut: string; estimatedTokens: number }> {
  const owner = getWalletPublicKey(wallet);
  if (!Number.isFinite(solAmount) || solAmount <= 0) {
    throw new Error('Enter a valid SOL amount greater than 0.');
  }

  const client = new DynamicBondingCurveClient(connection, 'confirmed');
  const poolPubkey = new PublicKey(poolAddress.trim());
  const virtualPool = await client.state.getPool(poolPubkey);
  if (!virtualPool) {
    throw new Error('Meteora bonding curve pool was not found on this network.');
  }
  const poolConfig = await client.state.getPoolConfig(virtualPool.poolState.config);
  if (!poolConfig) {
    throw new Error('Meteora pool config account was not found on this network.');
  }

  const amountInLamports = new BN(Math.floor(solAmount * LAMPORTS_PER_SOL));
  const currentPoint = await getCurrentPoint(connection, poolConfig.activationType);
  const quote = client.pool.swapQuote({
    virtualPool,
    config: poolConfig,
    swapBaseForQuote: false,
    amountIn: amountInLamports,
    slippageBps,
    hasReferral: false,
    currentPoint,
  });

  const minOut = quote.minimumAmountOut ?? new BN(0);
  const tx = await client.pool.swap({
    owner,
    pool: poolPubkey,
    amountIn: amountInLamports,
    minimumAmountOut: minOut,
    swapBaseForQuote: false,
    referralTokenAccount: null,
  });

  const txSignature = await signSendAndConfirm(connection, wallet, tx);
  invalidatePoolProgressCache(poolAddress);
  const estimatedOutRaw = quote.outputAmount ?? minOut;
  const estimatedTokens = Number(estimatedOutRaw.toString()) / 10 ** METEORA_TOKEN_DECIMALS;

  return {
    txSignature,
    minimumAmountOut: minOut.toString(),
    estimatedTokens,
  };
}

/**
 * Sells tokens directly back into Meteora's locked bonding curve vault for native SOL.
 */
export async function sellOnCurve(
  connection: Connection,
  wallet: PhantomWalletAdapter,
  poolAddress: string,
  tokenAmount: number,
  slippageBps = 200
): Promise<{ txSignature: string; minimumAmountOut: string; estimatedSol: number }> {
  const owner = getWalletPublicKey(wallet);
  if (!Number.isFinite(tokenAmount) || tokenAmount <= 0) {
    throw new Error('Enter a valid token amount greater than 0.');
  }

  const client = new DynamicBondingCurveClient(connection, 'confirmed');
  const poolPubkey = new PublicKey(poolAddress.trim());
  const virtualPool = await client.state.getPool(poolPubkey);
  if (!virtualPool) {
    throw new Error('Meteora bonding curve pool was not found on this network.');
  }
  const poolConfig = await client.state.getPoolConfig(virtualPool.poolState.config);
  if (!poolConfig) {
    throw new Error('Meteora pool config account was not found on this network.');
  }

  const amountInBase = new BN(Math.floor(tokenAmount * 10 ** METEORA_TOKEN_DECIMALS));
  const currentPoint = await getCurrentPoint(connection, poolConfig.activationType);
  const quote = client.pool.swapQuote({
    virtualPool,
    config: poolConfig,
    swapBaseForQuote: true,
    amountIn: amountInBase,
    slippageBps,
    hasReferral: false,
    currentPoint,
  });

  const minOut = quote.minimumAmountOut ?? new BN(0);
  const tx = await client.pool.swap({
    owner,
    pool: poolPubkey,
    amountIn: amountInBase,
    minimumAmountOut: minOut,
    swapBaseForQuote: true,
    referralTokenAccount: null,
  });

  const txSignature = await signSendAndConfirm(connection, wallet, tx);
  invalidatePoolProgressCache(poolAddress);
  const estimatedOutRaw = quote.outputAmount ?? minOut;
  const estimatedSol = Number(estimatedOutRaw.toString()) / LAMPORTS_PER_SOL;

  return {
    txSignature,
    minimumAmountOut: minOut.toString(),
    estimatedSol,
  };
}

async function fetchPoolProgressUncached(
  connection: Connection,
  poolAddress: string
): Promise<MeteoraPoolProgress> {
  const client = new DynamicBondingCurveClient(connection, 'confirmed');
  const poolPubkey = new PublicKey(poolAddress.trim());
  const virtualPool = await client.state.getPool(poolPubkey);
  if (!virtualPool) {
    throw new Error('Meteora bonding curve pool not found on-chain.');
  }
  const state = virtualPool.poolState;
  const poolConfig = await client.state.getPoolConfig(state.config);
  if (!poolConfig) {
    throw new Error('Meteora pool config not found on-chain.');
  }

  const quoteReserve = state.quoteReserve ?? new BN(0);
  const migrationThreshold = poolConfig.migrationQuoteThreshold ?? new BN(85 * LAMPORTS_PER_SOL);
  const lockedSolReserve = Number(quoteReserve.toString()) / LAMPORTS_PER_SOL;
  const migrationTargetSol = Number(migrationThreshold.toString()) / LAMPORTS_PER_SOL;
  const rawProgress =
    migrationTargetSol > 0 ? (lockedSolReserve / migrationTargetSol) * 100 : 0;

  return {
    poolAddress: poolPubkey.toBase58(),
    baseMint: state.baseMint.toBase58(),
    configAddress: state.config.toBase58(),
    lockedSolReserve,
    quoteReserveLamports: quoteReserve.toString(),
    migrationTargetSol,
    progressPct: Math.min(100, Math.max(0, rawProgress)),
    isMigrated: Boolean(state.isMigrated),
    sqrtPrice: state.sqrtPrice?.toString?.() ?? '0',
  };
}

/**
 * Reads live locked SOL reserve and bonding curve progress (0% to 100%)
 * directly from Meteora's on-chain VirtualPool & PoolConfig accounts.
 * Uses a 5-second stale-while-revalidate (SWR) cache with in-flight deduplication
 * so heavy concurrent traffic never rate-limits Solana RPC.
 */
export async function getPoolProgress(
  connection: Connection,
  poolAddress: string,
  options?: { forceRefresh?: boolean }
): Promise<MeteoraPoolProgress> {
  const cleanAddress = poolAddress.trim();
  const cacheKey = buildPoolCacheKey(connection, cleanAddress);
  const now = Date.now();
  const cached = poolProgressCache.get(cacheKey);

  if (!options?.forceRefresh && cached) {
    const ageMs = now - cached.fetchedAt;
    if (ageMs < METEORA_POOL_CACHE_TTL_MS) {
      return cached.data;
    }
    if (ageMs < METEORA_POOL_STALE_MAX_MS) {
      // Return stale value immediately while refreshing in the background
      if (!poolProgressInFlight.has(cacheKey)) {
        const bgFetch = fetchPoolProgressUncached(connection, cleanAddress)
          .then((fresh) => {
            poolProgressCache.set(cacheKey, { data: fresh, fetchedAt: Date.now() });
            return fresh;
          })
          .catch(() => cached.data)
          .finally(() => {
            poolProgressInFlight.delete(cacheKey);
          });
        poolProgressInFlight.set(cacheKey, bgFetch);
      }
      return cached.data;
    }
  }

  const existingInFlight = poolProgressInFlight.get(cacheKey);
  if (existingInFlight) {
    return existingInFlight;
  }

  const request = fetchPoolProgressUncached(connection, cleanAddress)
    .then((fresh) => {
      poolProgressCache.set(cacheKey, { data: fresh, fetchedAt: Date.now() });
      return fresh;
    })
    .finally(() => {
      poolProgressInFlight.delete(cacheKey);
    });

  poolProgressInFlight.set(cacheKey, request);
  return request;
}
