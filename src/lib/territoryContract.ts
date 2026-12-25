import { Buffer } from 'buffer';
import type { Blockhash, PublicKey, Transaction } from '@solana/web3.js';
import {
  ADMIN_INITIAL_SHARES as CONFIG_ADMIN_INITIAL_SHARES,
  BONDING_CURVE_CAP_SHARES,
  getAdminWallet,
  MIN_SOL_FOR_GAS,
  PROGRAM_ID as CONFIG_PROGRAM_ID,
  SOLANA_DEVNET_RPC_URL,
  TERRITORY_PROGRAM_SHORT as CONFIG_PROGRAM_SHORT,
  TOTAL_PLOT_SUPPLY,
  WAR_BOOST_DURATION_SECONDS as CONFIG_WAR_BOOST_DURATION_SECONDS,
} from '../config/constants';
import { decodeBase58, encodeBase58 } from '../utils/embeddedWallet';
import { confirmSolanaTransactionOnChain, formatSolanaTxError, type PrivySignAndSendFn } from '../utils/solanaSplitTx';

export const PROGRAM_ID = CONFIG_PROGRAM_ID; // 'Ew2JdYNXXiyFfXnhLByF5W1icYrdrCcS8jWXbwahFiDa'
export const PROGRAM_SHORT = CONFIG_PROGRAM_SHORT; // 'Ew2J...FiDa'
export const SYSTEM_PROGRAM_ID = '11111111111111111111111111111111';
export const OFFICIAL_ADMIN_WALLET = '4rdqPB3nJjpVGhFr3iyrtypXTKcMjShQfptb9Do4hoF1';

export const TOTAL_SHARES = TOTAL_PLOT_SUPPLY; // 1,000,000,000 (NO SPL token created)
export const ADMIN_SHARE_COUNT = CONFIG_ADMIN_INITIAL_SHARES; // 20,000,000 (2%)
export const CURVE_POOL_SHARE_COUNT = BONDING_CURVE_CAP_SHARES; // 980,000,000 (98%)
export const WAR_BOOST_DURATION_SECONDS = CONFIG_WAR_BOOST_DURATION_SECONDS; // 43,200 (12H)

export const SOLANA_DEVNET_RPCS = [
  SOLANA_DEVNET_RPC_URL,
  'https://api.devnet.solana.com',
].filter((v, i, arr) => Boolean(v) && arr.indexOf(v) === i);

export interface EmpirePoolPdaInfo {
  pda: string;
  bump: number;
  empireIdU64: bigint;
  seedBytes: Uint8Array;
}

export interface OnChainEmpirePoolState {
  empireIdU64: bigint;
  poolPda: string;
  existsOnChain: boolean;
  totalShares: number;
  adminShares: number;
  curveShares: number;
  warBoostUntil: number; // unix seconds
  lamports: number;
  fetchedAt: number;
}

export interface ContractTxResult {
  txSignature: string;
  poolPda: string;
  empireIdU64: string;
  programId: string;
}

const pdaCache = new Map<string, EmpirePoolPdaInfo>();
let cachedConfigPda: { pda: string; bump: number } | null = null;
const discriminatorCache = new Map<string, Uint8Array>();

// 5-second stale-while-revalidate RPC cache + in-flight deduplication
const POOL_STATE_CACHE_TTL_MS = 5_000;
const POOL_STATE_STALE_MAX_MS = 60_000;
const poolStateCache = new Map<string, OnChainEmpirePoolState>();
const poolStateInFlight = new Map<string, Promise<OnChainEmpirePoolState>>();

function ensureBufferPolyfill(): void {
  const g = globalThis as typeof globalThis & { Buffer?: typeof Buffer };
  if (!g.Buffer) {
    g.Buffer = Buffer;
  }
}

/** Solscan Explorer URL on Solana Devnet. */
export function getDevnetSolscanUrl(kind: 'tx' | 'account', value: string): string {
  return `https://solscan.io/${kind}/${value}?cluster=devnet`;
}

/**
 * Deterministically converts an Empire ID (numeric or string) into an unsigned 64-bit integer (`u64`).
 * Uses FNV-1a 64-bit hashing for non-numeric string IDs so every Empire maps to a stable PDA seed.
 */
export function deriveEmpireIdU64(empireId: string | number | bigint): bigint {
  if (typeof empireId === 'bigint') {
    return empireId & 0xffffffffffffffffn;
  }
  if (typeof empireId === 'number' && Number.isFinite(empireId) && empireId >= 0) {
    return BigInt(Math.floor(empireId)) & 0xffffffffffffffffn;
  }
  const raw = String(empireId ?? '').trim();
  if (/^\d+$/.test(raw)) {
    try {
      return BigInt(raw) & 0xffffffffffffffffn;
    } catch {
      // fall through to hash
    }
  }
  // FNV-1a 64-bit
  let hash = 0xcbf29ce484222325n;
  const prime = 0x100000001b3n;
  const bytes = new TextEncoder().encode(raw || 'empire');
  for (const byte of bytes) {
    hash ^= BigInt(byte);
    hash = (hash * prime) & 0xffffffffffffffffn;
  }
  // Ensure non-zero u64
  return hash === 0n ? 1n : hash;
}

/** Encodes a `u64` empire ID into an exact 8-byte little-endian Uint8Array. */
export function empireIdToLeBytes(empireIdU64: bigint): Uint8Array {
  const out = new Uint8Array(8);
  const view = new DataView(out.buffer);
  view.setBigUint64(0, empireIdU64 & 0xffffffffffffffffn, true);
  return out;
}

/** Encodes an unsigned 64-bit integer argument as 8-byte little-endian Uint8Array. */
function u64ToLeBytes(value: bigint): Uint8Array {
  const clamped = value < 0n ? 0n : value & 0xffffffffffffffffn;
  const out = new Uint8Array(8);
  const view = new DataView(out.buffer);
  view.setBigUint64(0, clamped, true);
  return out;
}

/**
 * Computes an Anchor 8-byte instruction discriminator:
 * first 8 bytes of SHA-256("global:<instruction_name>").
 */
async function getAnchorDiscriminator(instructionName: string): Promise<Uint8Array> {
  const cached = discriminatorCache.get(instructionName);
  if (cached) return cached;
  const preimage = new TextEncoder().encode(`global:${instructionName}`);
  const digest = await crypto.subtle.digest('SHA-256', preimage);
  const disc = new Uint8Array(digest).slice(0, 8);
  discriminatorCache.set(instructionName, disc);
  return disc;
}

/** Builds instruction data buffer: [8-byte Anchor discriminator][optional args]. */
async function buildAnchorInstructionData(
  instructionName: string,
  argsBytes?: Uint8Array
): Promise<Buffer> {
  ensureBufferPolyfill();
  const disc = await getAnchorDiscriminator(instructionName);
  if (!argsBytes || argsBytes.length === 0) {
    return Buffer.from(disc);
  }
  const combined = new Uint8Array(disc.length + argsBytes.length);
  combined.set(disc, 0);
  combined.set(argsBytes, disc.length);
  return Buffer.from(combined);
}

/**
 * Derives an Empire's locked pool PDA using the exact seed:
 *   ["empire", empire_id.to_le_bytes()]
 * against Program ID `Ew2JdYNXXiyFfXnhLByF5W1icYrdrCcS8jWXbwahFiDa`.
 */
export async function deriveEmpirePoolPda(
  empireId: string | number | bigint
): Promise<EmpirePoolPdaInfo> {
  const empireIdU64 = deriveEmpireIdU64(empireId);
  const key = empireIdU64.toString();
  const cached = pdaCache.get(key);
  if (cached) return cached;

  ensureBufferPolyfill();
  const { PublicKey: PublicKeyClass } = await import('@solana/web3.js');
  const programPubkey = new PublicKeyClass(PROGRAM_ID);
  const seedPrefix = Buffer.from('empire', 'utf8');
  const seedBytes = empireIdToLeBytes(empireIdU64);

  const [pdaPubkey, bump] = await PublicKeyClass.findProgramAddress(
    [seedPrefix, Buffer.from(seedBytes)],
    programPubkey
  );

  const info: EmpirePoolPdaInfo = {
    pda: pdaPubkey.toBase58(),
    bump,
    empireIdU64,
    seedBytes,
  };
  pdaCache.set(key, info);
  return info;
}

/**
 * Derives the global `platform_config` PDA using exact seed `["config"]`
 * against Program ID `Ew2JdYNXXiyFfXnhLByF5W1icYrdrCcS8jWXbwahFiDa`.
 */
export async function derivePlatformConfigPda(): Promise<{ pda: string; bump: number }> {
  if (cachedConfigPda) return cachedConfigPda;
  ensureBufferPolyfill();
  const { PublicKey: PublicKeyClass } = await import('@solana/web3.js');
  const programPubkey = new PublicKeyClass(PROGRAM_ID);
  const [pdaPubkey, bump] = await PublicKeyClass.findProgramAddress(
    [Buffer.from('config', 'utf8')],
    programPubkey
  );
  cachedConfigPda = { pda: pdaPubkey.toBase58(), bump };
  return cachedConfigPda;
}

/** Checks if an account address exists (non-null) on Solana Devnet. */
export async function checkAccountExistsOnDevnet(address: string): Promise<boolean> {
  if (!address || address.length < 32) return false;
  const body = JSON.stringify({
    jsonrpc: '2.0',
    id: 1,
    method: 'getAccountInfo',
    params: [address, { encoding: 'base64', commitment: 'confirmed' }],
  });
  for (const rpcUrl of SOLANA_DEVNET_RPCS) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      const res = await fetch(rpcUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (!res.ok) continue;
      const json = (await res.json()) as { result?: { value?: unknown | null } };
      return Boolean(json.result?.value);
    } catch {
      // try next Devnet RPC
    }
  }
  return false;
}

/** Polls Devnet until a newly created PDA is visible at `confirmed` commitment. */
async function waitForAccountOnDevnet(address: string, timeoutMs = 8000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await checkAccountExistsOnDevnet(address)) {
      return true;
    }
    await new Promise((resolve) => setTimeout(resolve, 650));
  }
  return false;
}

/** Returns cached PDA string synchronously if already derived. */
export function getCachedEmpirePoolPda(empireId: string | number | bigint): string | null {
  const empireIdU64 = deriveEmpireIdU64(empireId);
  return pdaCache.get(empireIdU64.toString())?.pda ?? null;
}

export function invalidateEmpirePoolCache(empireId?: string | number | bigint): void {
  if (empireId === undefined) {
    poolStateCache.clear();
    return;
  }
  const key = deriveEmpireIdU64(empireId).toString();
  poolStateCache.delete(key);
}

/**
 * Fetches on-chain `EmpirePool` PDA state on Solana Devnet with a 5-second SWR cache
 * and in-flight request deduplication so high-concurrency views never rate-limit RPC.
 */
export async function fetchEmpirePoolState(
  empireId: string | number | bigint
): Promise<OnChainEmpirePoolState> {
  const empireIdU64 = deriveEmpireIdU64(empireId);
  const cacheKey = empireIdU64.toString();
  const now = Date.now();
  const cached = poolStateCache.get(cacheKey);

  if (cached && now - cached.fetchedAt < POOL_STATE_CACHE_TTL_MS) {
    return cached;
  }

  const existingInFlight = poolStateInFlight.get(cacheKey);
  if (existingInFlight) {
    return existingInFlight;
  }

  const fetchPromise = (async (): Promise<OnChainEmpirePoolState> => {
    try {
      const pdaInfo = await deriveEmpirePoolPda(empireIdU64);
      const body = JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'getAccountInfo',
        params: [pdaInfo.pda, { encoding: 'base64', commitment: 'confirmed' }],
      });

      let accountLamports = 0;
      let existsOnChain = false;
      let warBoostUntil = 0;

      for (const rpcUrl of SOLANA_DEVNET_RPCS) {
        try {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 5000);
          const res = await fetch(rpcUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body,
            signal: controller.signal,
          });
          clearTimeout(timer);
          if (!res.ok) continue;

          const json = (await res.json()) as {
            result?: {
              value?: {
                lamports?: number;
                data?: [string, string];
              } | null;
            };
          };
          const val = json.result?.value;
          if (val) {
            existsOnChain = true;
            accountLamports = Number(val.lamports ?? 0);
            // Parse trailing war_boost_until i64 if account data is present (best-effort)
            if (Array.isArray(val.data) && val.data[0]) {
              const rawBytes = Uint8Array.from(atob(val.data[0]), (c) => c.charCodeAt(0));
              if (rawBytes.length >= 88) {
                const view = new DataView(rawBytes.buffer, rawBytes.byteOffset, rawBytes.byteLength);
                const candidate = Number(view.getBigInt64(rawBytes.length - 8, true));
                if (Number.isFinite(candidate) && candidate > 1_700_000_000 && candidate < 4_000_000_000) {
                  warBoostUntil = candidate;
                }
              }
            }
          }
          break;
        } catch {
          // try next Devnet RPC
        }
      }

      const fresh: OnChainEmpirePoolState = {
        empireIdU64,
        poolPda: pdaInfo.pda,
        existsOnChain,
        totalShares: TOTAL_SHARES,
        adminShares: ADMIN_SHARE_COUNT,
        curveShares: CURVE_POOL_SHARE_COUNT,
        warBoostUntil,
        lamports: accountLamports,
        fetchedAt: Date.now(),
      };
      poolStateCache.set(cacheKey, fresh);
      return fresh;
    } catch {
      if (cached && Date.now() - cached.fetchedAt < POOL_STATE_STALE_MAX_MS) {
        return cached;
      }
      const pdaInfo = await deriveEmpirePoolPda(empireIdU64);
      return {
        empireIdU64,
        poolPda: pdaInfo.pda,
        existsOnChain: false,
        totalShares: TOTAL_SHARES,
        adminShares: ADMIN_SHARE_COUNT,
        curveShares: CURVE_POOL_SHARE_COUNT,
        warBoostUntil: 0,
        lamports: 0,
        fetchedAt: Date.now(),
      };
    } finally {
      poolStateInFlight.delete(cacheKey);
    }
  })();

  poolStateInFlight.set(cacheKey, fetchPromise);
  return fetchPromise;
}

/**
 * Signs, broadcasts, and strictly confirms an Anchor smart contract transaction on Solana Devnet
 * using ONLY the user's built-in Privy Embedded Solana Wallet (never prompts external Phantom).
 */
async function sendAnchorTxWithPrivy(params: {
  walletAddress: string;
  embeddedSecretKey?: string;
  privySignAndSend?: PrivySignAndSendFn;
  buildTx: (ctx: {
    payerPubkey: PublicKey;
    blockhash: Blockhash;
  }) => Promise<Transaction> | Transaction;
}): Promise<string> {
  const { walletAddress, embeddedSecretKey, privySignAndSend, buildTx } = params;
  if (!walletAddress || walletAddress.trim().length < 32) {
    throw new Error('Log in with your built-in Privy wallet first.');
  }

  ensureBufferPolyfill();
  const { Connection, Keypair, PublicKey: PublicKeyClass } = await import('@solana/web3.js');
  const payerPubkey = new PublicKeyClass(walletAddress.trim());

  let blockhashInfo: { blockhash: Blockhash; lastValidBlockHeight: number | bigint } | null = null;
  let activeRpc = SOLANA_DEVNET_RPCS[0];

  for (const rpcUrl of SOLANA_DEVNET_RPCS) {
    try {
      const conn = new Connection(rpcUrl, 'confirmed');
      blockhashInfo = await conn.getLatestBlockhash('confirmed');
      activeRpc = rpcUrl;
      break;
    } catch {
      // try next RPC
    }
  }

  if (!blockhashInfo) {
    throw new Error('Unable to reach Solana Devnet RPC. Please try again.');
  }

  const tx = await buildTx({ payerPubkey, blockhash: blockhashInfo.blockhash });
  tx.feePayer = payerPubkey;
  tx.recentBlockhash = blockhashInfo.blockhash;

  // Primary path: Built-in Privy Embedded Solana Wallet
  if (privySignAndSend) {
    const unsignedBytes = await tx.serialize({
      requireAllSignatures: false,
      verifySignatures: false,
    });
    const { signature } = await privySignAndSend(unsignedBytes);
    const sigBase58 = encodeBase58(signature);
    if (!sigBase58) {
      throw new Error('Privy wallet did not return a transaction signature.');
    }
    await confirmSolanaTransactionOnChain({
      signature: sigBase58,
      blockhash: blockhashInfo.blockhash,
      lastValidBlockHeight: blockhashInfo.lastValidBlockHeight,
      rpcUrl: activeRpc,
    });
    return sigBase58;
  }

  // Fallback path: Matching local embedded Ed25519 keypair
  if (embeddedSecretKey) {
    const secretBytes = decodeBase58(embeddedSecretKey);
    if (secretBytes.length !== 64) {
      throw new Error('Embedded Solana wallet signer is invalid.');
    }
    const signer = await Keypair.fromSecretKey(secretBytes);
    if (signer.publicKey.toBase58() !== walletAddress.trim()) {
      throw new Error(
        'Privy embedded wallet signer is still initializing. Please retry in a moment.'
      );
    }

    await tx.sign(signer);
    const rawBytes = await tx.serialize();

    let lastErr: unknown = null;
    for (const rpcUrl of SOLANA_DEVNET_RPCS) {
      try {
        const connection = new Connection(rpcUrl, 'confirmed');
        const sig = await connection.sendRawTransaction(rawBytes, {
          skipPreflight: false,
          preflightCommitment: 'confirmed',
          maxRetries: 3n,
        });
        await confirmSolanaTransactionOnChain({
          signature: sig,
          blockhash: blockhashInfo.blockhash,
          lastValidBlockHeight: blockhashInfo.lastValidBlockHeight,
          rpcUrl,
        });
        return sig;
      } catch (err) {
        lastErr = err;
        const msg = err instanceof Error ? err.message : String(err);
        if (
          msg.includes('On-chain execution failed') ||
          msg.toLowerCase().includes('insufficient')
        ) {
          throw err;
        }
      }
    }
    throw new Error(formatSolanaTxError(lastErr));
  }

  throw new Error(
    `No built-in Privy wallet signer available. Ensure at least ${MIN_SOL_FOR_GAS} Devnet SOL for gas.`
  );
}

/**
 * Checks native Devnet SOL balance for gas fees before submitting a contract instruction.
 */
export async function checkDevnetSolBalance(walletAddress: string): Promise<number> {
  if (!walletAddress || walletAddress.trim().length < 32) return 0;
  const body = JSON.stringify({
    jsonrpc: '2.0',
    id: 1,
    method: 'getBalance',
    params: [walletAddress.trim(), { commitment: 'confirmed' }],
  });

  for (const rpcUrl of SOLANA_DEVNET_RPCS) {
    try {
      const res = await fetch(rpcUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
      });
      if (!res.ok) continue;
      const json = (await res.json()) as { result?: { value?: number } };
      const lamports = Number(json.result?.value ?? 0);
      return Number.isFinite(lamports) ? Math.max(0, lamports / 1_000_000_000) : 0;
    } catch {
      // try next endpoint
    }
  }
  return 0;
}

function resolveAdminPubkeyOrThrow(
  PublicKeyClass: typeof PublicKey,
  explicitAdminWallet?: string,
  fallbackWallet?: string
): PublicKey {
  const candidates = [
    explicitAdminWallet,
    getAdminWallet(),
    OFFICIAL_ADMIN_WALLET,
    fallbackWallet,
  ];
  for (const c of candidates) {
    const trimmed = (c || '').trim();
    if (trimmed.length < 32) continue;
    try {
      return new PublicKeyClass(trimmed);
    } catch {
      // try next candidate
    }
  }
  throw new Error(
    'Admin in-app Privy wallet is not ready yet. Please log in with sunilkuri804@gmail.com once to register it.'
  );
}

/**
 * 0) `initialize()`
 * Initializes the global `platform_config` PDA (`seeds: ["config"]`) on Solana Devnet
 * using the Admin wallet (`4rdqPB3nJjpVGhFr3iyrtypXTKcMjShQfptb9Do4hoF1`).
 */
export async function initializePlatformConfigOnChain(params: {
  walletAddress: string;
  adminWallet?: string;
  embeddedSecretKey?: string;
  privySignAndSend?: PrivySignAndSendFn;
}): Promise<{ txSignature: string; configPda: string }> {
  ensureBufferPolyfill();
  const [{ PublicKey: PublicKeyClass, Transaction: TransactionClass }, configPdaInfo, data] =
    await Promise.all([
      import('@solana/web3.js'),
      derivePlatformConfigPda(),
      buildAnchorInstructionData('initialize'),
    ]);

  const adminPubkey = resolveAdminPubkeyOrThrow(
    PublicKeyClass,
    params.adminWallet || OFFICIAL_ADMIN_WALLET,
    params.walletAddress
  );

  const txSignature = await sendAnchorTxWithPrivy({
    walletAddress: params.walletAddress,
    embeddedSecretKey: params.embeddedSecretKey,
    privySignAndSend: params.privySignAndSend,
    buildTx: ({ payerPubkey, blockhash }) => {
      const tx = new TransactionClass({ feePayer: payerPubkey, recentBlockhash: blockhash });
      tx.add({
        programId: new PublicKeyClass(PROGRAM_ID),
        keys: [
          { pubkey: new PublicKeyClass(configPdaInfo.pda), isSigner: false, isWritable: true },
          { pubkey: payerPubkey, isSigner: true, isWritable: true },
          { pubkey: adminPubkey, isSigner: false, isWritable: false },
          { pubkey: new PublicKeyClass(SYSTEM_PROGRAM_ID), isSigner: false, isWritable: false },
        ],
        data,
      });
      return tx;
    },
  });

  await waitForAccountOnDevnet(configPdaInfo.pda);
  return { txSignature, configPda: configPdaInfo.pda };
}

/**
 * Checks if the global `platform_config` PDA (`seeds: ["config"]`) is initialized on Devnet.
 * If missing, sends the `initialize` instruction first and waits for confirmation.
 */
export async function ensurePlatformConfigInitializedOnChain(params: {
  walletAddress: string;
  adminWallet?: string;
  embeddedSecretKey?: string;
  privySignAndSend?: PrivySignAndSendFn;
}): Promise<{ configPda: string; initializedNow: boolean; initTxSignature?: string }> {
  const configPdaInfo = await derivePlatformConfigPda();
  const exists = await checkAccountExistsOnDevnet(configPdaInfo.pda);
  if (exists) {
    return { configPda: configPdaInfo.pda, initializedNow: false };
  }

  const initRes = await initializePlatformConfigOnChain({
    walletAddress: params.walletAddress,
    adminWallet: params.adminWallet || OFFICIAL_ADMIN_WALLET,
    embeddedSecretKey: params.embeddedSecretKey,
    privySignAndSend: params.privySignAndSend,
  });
  return {
    configPda: initRes.configPda,
    initializedNow: true,
    initTxSignature: initRes.txSignature,
  };
}

/**
 * 1) `create_empire(empire_id)`
 * Initializes the on-chain `EmpirePool` PDA (`["empire", empire_id.to_le_bytes()]`)
 * with 1,000,000,000 total shares (NO SPL token created):
 *   - 2% (20,000,000 shares) allocated to Admin's built-in Privy Solana wallet
 *   - 98% (980,000,000 shares) locked in the bonding curve pool
 */
export async function createEmpireOnChain(params: {
  empireId: string | number | bigint;
  walletAddress: string;
  adminWallet?: string;
  embeddedSecretKey?: string;
  privySignAndSend?: PrivySignAndSendFn;
}): Promise<ContractTxResult> {
  // 1) Ensure global `platform_config` PDA (seeds: ["config"]) exists before creating an Empire
  await ensurePlatformConfigInitializedOnChain({
    walletAddress: params.walletAddress,
    adminWallet: params.adminWallet || OFFICIAL_ADMIN_WALLET,
    embeddedSecretKey: params.embeddedSecretKey,
    privySignAndSend: params.privySignAndSend,
  });

  ensureBufferPolyfill();
  const [
    { PublicKey: PublicKeyClass, Transaction: TransactionClass },
    pdaInfo,
    configPdaInfo,
    data,
  ] = await Promise.all([
    import('@solana/web3.js'),
    deriveEmpirePoolPda(params.empireId),
    derivePlatformConfigPda(),
    buildAnchorInstructionData('create_empire', empireIdToLeBytes(deriveEmpireIdU64(params.empireId))),
  ]);

  const adminPubkey = resolveAdminPubkeyOrThrow(
    PublicKeyClass,
    params.adminWallet || OFFICIAL_ADMIN_WALLET,
    params.walletAddress
  );

  // 2) Send `create_empire` as its own standalone confirmed transaction
  const txSignature = await sendAnchorTxWithPrivy({
    walletAddress: params.walletAddress,
    embeddedSecretKey: params.embeddedSecretKey,
    privySignAndSend: params.privySignAndSend,
    buildTx: ({ payerPubkey, blockhash }) => {
      const tx = new TransactionClass({ feePayer: payerPubkey, recentBlockhash: blockhash });
      tx.add({
        programId: new PublicKeyClass(PROGRAM_ID),
        keys: [
          { pubkey: new PublicKeyClass(pdaInfo.pda), isSigner: false, isWritable: true },
          { pubkey: new PublicKeyClass(configPdaInfo.pda), isSigner: false, isWritable: false },
          { pubkey: payerPubkey, isSigner: true, isWritable: true },
          { pubkey: adminPubkey, isSigner: false, isWritable: true },
          { pubkey: new PublicKeyClass(SYSTEM_PROGRAM_ID), isSigner: false, isWritable: false },
        ],
        data,
      });
      return tx;
    },
  });

  // 3) Guarantee the new EmpirePool PDA is visible on Devnet before any subsequent `buy_shares`
  await waitForAccountOnDevnet(pdaInfo.pda);
  invalidateEmpirePoolCache(pdaInfo.empireIdU64);
  return {
    txSignature,
    poolPda: pdaInfo.pda,
    empireIdU64: pdaInfo.empireIdU64.toString(),
    programId: PROGRAM_ID,
  };
}

/**
 * 2) `buy_shares(amount)`
 * Sends an on-chain buy instruction via Privy Embedded Solana Wallet directly to
 * `Ew2JdYNXXiyFfXnhLByF5W1icYrdrCcS8jWXbwahFiDa`.
 * Fee split enforced by contract:
 *   - Normal:     0.3% Creator + 0.7% Admin (in-app Privy wallet)
 *   - War Winner: 0.5% War Winner (12H) + 0.5% Admin (in-app Privy wallet)
 */
export async function buySharesOnChain(params: {
  empireId: string | number | bigint;
  amount: number | bigint;
  creatorWallet: string;
  adminWallet?: string;
  walletAddress: string;
  embeddedSecretKey?: string;
  privySignAndSend?: PrivySignAndSendFn;
}): Promise<ContractTxResult> {
  const safeAmount =
    typeof params.amount === 'bigint'
      ? params.amount
      : BigInt(Math.max(1, Math.floor(params.amount)));

  ensureBufferPolyfill();
  const [{ PublicKey: PublicKeyClass, Transaction: TransactionClass }, pdaInfo, data] =
    await Promise.all([
      import('@solana/web3.js'),
      deriveEmpirePoolPda(params.empireId),
      buildAnchorInstructionData('buy_shares', u64ToLeBytes(safeAmount)),
    ]);

  const adminPubkey = resolveAdminPubkeyOrThrow(
    PublicKeyClass,
    params.adminWallet,
    params.walletAddress
  );

  let creatorPubkey: PublicKey;
  try {
    creatorPubkey = new PublicKeyClass(params.creatorWallet.trim());
  } catch {
    creatorPubkey = adminPubkey;
  }

  const txSignature = await sendAnchorTxWithPrivy({
    walletAddress: params.walletAddress,
    embeddedSecretKey: params.embeddedSecretKey,
    privySignAndSend: params.privySignAndSend,
    buildTx: ({ payerPubkey, blockhash }) => {
      const tx = new TransactionClass({ feePayer: payerPubkey, recentBlockhash: blockhash });
      tx.add({
        programId: new PublicKeyClass(PROGRAM_ID),
        keys: [
          { pubkey: new PublicKeyClass(pdaInfo.pda), isSigner: false, isWritable: true },
          { pubkey: payerPubkey, isSigner: true, isWritable: true },
          { pubkey: creatorPubkey, isSigner: false, isWritable: true },
          { pubkey: adminPubkey, isSigner: false, isWritable: true },
          { pubkey: new PublicKeyClass(SYSTEM_PROGRAM_ID), isSigner: false, isWritable: false },
        ],
        data,
      });
      return tx;
    },
  });

  invalidateEmpirePoolCache(pdaInfo.empireIdU64);
  return {
    txSignature,
    poolPda: pdaInfo.pda,
    empireIdU64: pdaInfo.empireIdU64.toString(),
    programId: PROGRAM_ID,
  };
}

/**
 * 3) `sell_shares(amount)`
 * Sends an on-chain sell instruction via Privy Embedded Solana Wallet directly to
 * `Ew2JdYNXXiyFfXnhLByF5W1icYrdrCcS8jWXbwahFiDa`.
 */
export async function sellSharesOnChain(params: {
  empireId: string | number | bigint;
  amount: number | bigint;
  creatorWallet: string;
  adminWallet?: string;
  walletAddress: string;
  embeddedSecretKey?: string;
  privySignAndSend?: PrivySignAndSendFn;
}): Promise<ContractTxResult> {
  const safeAmount =
    typeof params.amount === 'bigint'
      ? params.amount
      : BigInt(Math.max(1, Math.floor(params.amount)));

  ensureBufferPolyfill();
  const [{ PublicKey: PublicKeyClass, Transaction: TransactionClass }, pdaInfo, data] =
    await Promise.all([
      import('@solana/web3.js'),
      deriveEmpirePoolPda(params.empireId),
      buildAnchorInstructionData('sell_shares', u64ToLeBytes(safeAmount)),
    ]);

  const adminPubkey = resolveAdminPubkeyOrThrow(
    PublicKeyClass,
    params.adminWallet,
    params.walletAddress
  );

  let creatorPubkey: PublicKey;
  try {
    creatorPubkey = new PublicKeyClass(params.creatorWallet.trim());
  } catch {
    creatorPubkey = adminPubkey;
  }

  const txSignature = await sendAnchorTxWithPrivy({
    walletAddress: params.walletAddress,
    embeddedSecretKey: params.embeddedSecretKey,
    privySignAndSend: params.privySignAndSend,
    buildTx: ({ payerPubkey, blockhash }) => {
      const tx = new TransactionClass({ feePayer: payerPubkey, recentBlockhash: blockhash });
      tx.add({
        programId: new PublicKeyClass(PROGRAM_ID),
        keys: [
          { pubkey: new PublicKeyClass(pdaInfo.pda), isSigner: false, isWritable: true },
          { pubkey: payerPubkey, isSigner: true, isWritable: true },
          { pubkey: creatorPubkey, isSigner: false, isWritable: true },
          { pubkey: adminPubkey, isSigner: false, isWritable: true },
          { pubkey: new PublicKeyClass(SYSTEM_PROGRAM_ID), isSigner: false, isWritable: false },
        ],
        data,
      });
      return tx;
    },
  });

  invalidateEmpirePoolCache(pdaInfo.empireIdU64);
  return {
    txSignature,
    poolPda: pdaInfo.pda,
    empireIdU64: pdaInfo.empireIdU64.toString(),
    programId: PROGRAM_ID,
  };
}

/**
 * 4) `set_war_winner()`
 * Calls the on-chain instruction on `Ew2JdYNXXiyFfXnhLByF5W1icYrdrCcS8jWXbwahFiDa`
 * to activate the 12-hour (43,200 seconds) 0.5% fee boost for the winning Empire of a 1v1 War.
 */
export async function setWarWinnerOnChain(params: {
  empireId: string | number | bigint;
  walletAddress: string;
  embeddedSecretKey?: string;
  privySignAndSend?: PrivySignAndSendFn;
}): Promise<ContractTxResult & { warBoostUntilMs: number }> {
  ensureBufferPolyfill();
  const [{ PublicKey: PublicKeyClass, Transaction: TransactionClass }, pdaInfo, data] =
    await Promise.all([
      import('@solana/web3.js'),
      deriveEmpirePoolPda(params.empireId),
      buildAnchorInstructionData('set_war_winner'),
    ]);

  const txSignature = await sendAnchorTxWithPrivy({
    walletAddress: params.walletAddress,
    embeddedSecretKey: params.embeddedSecretKey,
    privySignAndSend: params.privySignAndSend,
    buildTx: ({ payerPubkey, blockhash }) => {
      const tx = new TransactionClass({ feePayer: payerPubkey, recentBlockhash: blockhash });
      tx.add({
        programId: new PublicKeyClass(PROGRAM_ID),
        keys: [
          { pubkey: new PublicKeyClass(pdaInfo.pda), isSigner: false, isWritable: true },
          { pubkey: payerPubkey, isSigner: true, isWritable: true },
        ],
        data,
      });
      return tx;
    },
  });

  invalidateEmpirePoolCache(pdaInfo.empireIdU64);
  return {
    txSignature,
    poolPda: pdaInfo.pda,
    empireIdU64: pdaInfo.empireIdU64.toString(),
    programId: PROGRAM_ID,
    warBoostUntilMs: Date.now() + WAR_BOOST_DURATION_SECONDS * 1000,
  };
}
