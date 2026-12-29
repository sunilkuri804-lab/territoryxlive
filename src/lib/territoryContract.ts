import { Buffer } from 'buffer';
import type { Blockhash, PublicKey, Transaction } from '@solana/web3.js';
import {
  ADMIN_INITIAL_SHARES as CONFIG_ADMIN_INITIAL_SHARES,
  BONDING_CURVE_CAP_SHARES,
  MIN_SOL_FOR_GAS,
  OFFICIAL_ADMIN_WALLET,
  SOLANA_DEVNET_RPCS as CONFIG_SOLANA_DEVNET_RPCS,
  SOLANA_RPC_TIMEOUT_MS,
  TERRITORY_PROGRAM_SHORT as CONFIG_PROGRAM_SHORT,
  TOTAL_PLOT_SUPPLY,
  WAR_BOOST_DURATION_SECONDS as CONFIG_WAR_BOOST_DURATION_SECONDS,
} from '../config/constants';
import { decodeBase58 } from '../utils/embeddedWallet';
import {
  confirmSolanaTransactionOnChain,
  formatSolanaTxError,
  isTransientRpcError,
  withRpcRetry,
} from '../utils/solanaSplitTx';

export type PrivySignTransactionFn = (
  txBytes: Uint8Array
) => Promise<{ signedTransaction: Uint8Array }>;

export const PROGRAM_ID = 'Ew2JdYNXXiyFfXmhL8yF5W1icYrdrCcS8jWXbwahFiDa';
export const PROGRAM_SHORT = CONFIG_PROGRAM_SHORT; // 'Ew2J...FiDa'
export const SYSTEM_PROGRAM_ID = '11111111111111111111111111111111';
export { OFFICIAL_ADMIN_WALLET };

export const TOTAL_SHARES = TOTAL_PLOT_SUPPLY; // 1,000,000,000 (NO SPL token created)
export const ADMIN_SHARE_COUNT = CONFIG_ADMIN_INITIAL_SHARES; // 20,000,000 (2%)
export const CURVE_POOL_SHARE_COUNT = BONDING_CURVE_CAP_SHARES; // 980,000,000 (98%)
export const WAR_BOOST_DURATION_SECONDS = CONFIG_WAR_BOOST_DURATION_SECONDS; // 43,200 (12H)

export const SOLANA_DEVNET_RPCS = CONFIG_SOLANA_DEVNET_RPCS;

function withRpcTimeout<T>(promise: Promise<T>, label: string, timeoutMs = SOLANA_RPC_TIMEOUT_MS): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`${label} timed out after ${Math.round(timeoutMs / 1000)}s`));
    }, timeoutMs);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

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
 * against Program ID `Ew2JdYNXXiyFfXmhL8yF5W1icYrdrCcS8jWXbwahFiDa`.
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
      return await withRpcRetry(
        async () => {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 5000);
          try {
            const res = await fetch(rpcUrl, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body,
              signal: controller.signal,
            });
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const json = (await res.json()) as { result?: { value?: unknown | null } };
            return Boolean(json.result?.value);
          } finally {
            clearTimeout(timer);
          }
        },
        { retries: 2, delayMs: 600 }
      );
    } catch {
      // ignore after retries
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
 * Signs with Privy's `signTransaction` (never `signAndSendTransaction`),
 * broadcasts directly via `connection.sendRawTransaction` on Solana Devnet
 * (`https://devnet.helius-rpc.com`), and extracts real logs via
 * `err.getLogs(connection)` on `SendTransactionError`.
 */
async function sendAnchorTxWithPrivy(params: {
  walletAddress: string;
  embeddedSecretKey?: string;
  privySignTransaction?: PrivySignTransactionFn;
  buildTx: (ctx: {
    payerPubkey: PublicKey;
    blockhash: Blockhash;
  }) => Promise<Transaction> | Transaction;
}): Promise<string> {
  const {
    walletAddress,
    embeddedSecretKey,
    privySignTransaction,
    buildTx,
  } = params;
  if (!walletAddress || walletAddress.trim().length < 32) {
    throw new Error('Log in with your built-in Privy wallet first.');
  }

  ensureBufferPolyfill();
  const {
    Connection,
    Keypair,
    PublicKey: PublicKeyClass,
    SendTransactionError,
  } = await import('@solana/web3.js');
  const payerPubkey = new PublicKeyClass(walletAddress.trim());
  let activeRpcUrl = SOLANA_DEVNET_RPCS[0];
  let connection = new Connection(activeRpcUrl, 'confirmed');

  let blockhashInfo: { blockhash: Blockhash; lastValidBlockHeight: number | bigint } | null = null;
  let lastBlockhashErr: unknown = null;
  try {
    const fetched = await withRpcRetry(
      async () => {
        for (const candidateUrl of SOLANA_DEVNET_RPCS) {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), SOLANA_RPC_TIMEOUT_MS);
          try {
            const res = await fetch(candidateUrl, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                jsonrpc: '2.0',
                id: 1,
                method: 'getLatestBlockhash',
                params: [{ commitment: 'confirmed' }],
              }),
              signal: controller.signal,
            });
            if (res.ok) {
              const json = (await res.json()) as {
                result?: { value?: { blockhash?: string; lastValidBlockHeight?: number } };
                error?: { message?: string };
              };
              const bh = json.result?.value?.blockhash;
              const lvbh = json.result?.value?.lastValidBlockHeight;
              if (bh && typeof lvbh === 'number') {
                return {
                  candidateUrl,
                  info: {
                    blockhash: bh as Blockhash,
                    lastValidBlockHeight: BigInt(lvbh),
                  },
                };
              }
              if (json.error?.message) lastBlockhashErr = new Error(json.error.message);
            } else {
              lastBlockhashErr = new Error(`HTTP ${res.status}`);
            }
          } catch (err) {
            lastBlockhashErr = err;
          } finally {
            clearTimeout(timer);
          }
        }
        throw lastBlockhashErr ?? new Error('No response from Helius Devnet RPC');
      },
      { retries: 2, delayMs: 600 }
    );
    activeRpcUrl = fetched.candidateUrl;
    connection = new Connection(fetched.candidateUrl, 'confirmed');
    blockhashInfo = fetched.info;
  } catch (err) {
    lastBlockhashErr = err;
  }
  if (!blockhashInfo) {
    const detail =
      lastBlockhashErr instanceof Error ? ` (${lastBlockhashErr.message})` : '';
    throw new Error(`Unable to reach Solana Devnet RPC pool${detail}. Please try again in a moment.`);
  }
  const devnetRpcUrl = activeRpcUrl;

  const tx = await buildTx({ payerPubkey, blockhash: blockhashInfo.blockhash });
  tx.feePayer = payerPubkey;
  tx.recentBlockhash = blockhashInfo.blockhash;

  const safeStringify = (value: unknown): string => {
    const seen = new WeakSet<object>();
    try {
      return JSON.stringify(
        value,
        (_key, v: unknown) => {
          if (typeof v === 'bigint') return v.toString();
          if (v && typeof v === 'object') {
            if (seen.has(v as object)) return '[Circular]';
            seen.add(v as object);
            if (v instanceof Error) {
              const out: Record<string, unknown> = {};
              for (const prop of Object.getOwnPropertyNames(v)) {
                out[prop] = (v as unknown as Record<string, unknown>)[prop];
              }
              return out;
            }
          }
          return v;
        }
      );
    } catch {
      return String(value);
    }
  };

  const formatWithLogs = async (err: unknown): Promise<Error> => {
    const errRecord = (err && typeof err === 'object' ? err : {}) as Record<string, unknown>;
    let fetchedLogs: string[] = [];
    if (err instanceof SendTransactionError) {
      try {
        const res = await err.getLogs(connection);
        if (Array.isArray(res)) fetchedLogs = res;
      } catch {
        fetchedLogs = Array.isArray(err.logs) ? err.logs : [];
      }
    } else if (Array.isArray(errRecord.logs)) {
      fetchedLogs = errRecord.logs.map((l) => String(l));
    } else if (
      errRecord.context &&
      typeof errRecord.context === 'object' &&
      Array.isArray((errRecord.context as Record<string, unknown>).logs)
    ) {
      fetchedLogs = ((errRecord.context as Record<string, unknown>).logs as unknown[]).map((l) =>
        String(l)
      );
    }

    const base =
      err instanceof Error
        ? err.message
        : typeof errRecord.message === 'string'
          ? errRecord.message
          : formatSolanaTxError(err);

    const cause = errRecord.cause;
    const context = errRecord.context;
    const rawSerialized = safeStringify(err);
    const parts: string[] = [base || 'Solana transaction failed.'];
    if (fetchedLogs.length > 0) {
      parts.push(`Logs:\n${fetchedLogs.join('\n')}`);
    } else {
      parts.push('Logs: []');
    }
    if (context !== undefined) {
      parts.push(`Context: ${safeStringify(context)}`);
    }
    if (cause !== undefined) {
      parts.push(`Cause: ${safeStringify(cause)}`);
    }
    if (rawSerialized && rawSerialized !== '{}' && rawSerialized !== '""') {
      parts.push(`Details: ${rawSerialized}`);
    }
    return new Error(parts.join('\n'));
  };

  const isRateLimitOrNetworkErr = (err: unknown): boolean => {
    const msg = (err instanceof Error ? err.message : String(err ?? '')).toLowerCase();
    return (
      msg.includes('429') ||
      msg.includes('too many requests') ||
      msg.includes('failed to fetch') ||
      msg.includes('networkerror') ||
      msg.includes('timeout') ||
      msg.includes('503') ||
      msg.includes('502')
    );
  };

  const sendRawWithFallback = async (rawBytes: Uint8Array): Promise<{ sig: string; usedRpcUrl: string }> => {
    const orderedUrls = [devnetRpcUrl, ...SOLANA_DEVNET_RPCS.filter((u) => u !== devnetRpcUrl)];
    let lastErr: unknown = null;
    for (const url of orderedUrls) {
      try {
        const conn = url === devnetRpcUrl ? connection : new Connection(url, 'confirmed');
        const sig = await withRpcRetry(
          () =>
            withRpcTimeout(
              conn.sendRawTransaction(rawBytes, {
                skipPreflight: false,
                preflightCommitment: 'confirmed',
                maxRetries: 3n,
              }),
              'Devnet sendRawTransaction'
            ),
          { retries: 2, delayMs: 600, shouldRetry: isTransientRpcError }
        );
        return { sig, usedRpcUrl: url };
      } catch (err) {
        lastErr = err;
        if (!isRateLimitOrNetworkErr(err)) throw err;
      }
    }
    throw lastErr ?? new Error('Unable to broadcast transaction to Solana Devnet.');
  };

  // Run Devnet simulation with 6s timeout & 2 automatic retries (600ms delay) before signing
  const runPreflightSimulation = async () => {
    const orderedUrls = [devnetRpcUrl, ...SOLANA_DEVNET_RPCS.filter((u) => u !== devnetRpcUrl)];
    for (let i = 0; i < orderedUrls.length; i++) {
      const url = orderedUrls[i];
      try {
        const conn = url === devnetRpcUrl ? connection : new Connection(url, 'confirmed');
        const sim = await withRpcRetry(
          () => withRpcTimeout(conn.simulateTransaction(tx), 'Devnet simulateTransaction'),
          { retries: 2, delayMs: 600, shouldRetry: isTransientRpcError }
        );
        if (sim.value?.err) {
          const simLogs = Array.isArray(sim.value.logs) ? sim.value.logs : [];
          const parts = [
            `Solana Devnet simulation failed: ${safeStringify(sim.value.err)}`,
            simLogs.length > 0 ? `Logs:\n${simLogs.join('\n')}` : 'Logs: []',
            `Simulation: ${safeStringify(sim.value)}`,
          ];
          throw new Error(parts.join('\n'));
        }
        return;
      } catch (simErr) {
        if (simErr instanceof Error && simErr.message.startsWith('Solana Devnet simulation failed:')) {
          throw simErr;
        }
        if (isRateLimitOrNetworkErr(simErr) && i < orderedUrls.length - 1) {
          continue;
        }
        throw await formatWithLogs(simErr);
      }
    }
  };

  // Primary path: Simulate on Devnet, sign with Privy's `signTransaction` (chain: 'solana:devnet', showWalletUIs: false),
  // then broadcast directly via fast multi-RPC sendRawTransaction.
  if (privySignTransaction) {
    try {
      await runPreflightSimulation();
      const serialized = await tx.serialize({
        requireAllSignatures: false,
        verifySignatures: false,
      });
      const unsignedBytes = new Uint8Array(serialized);
      const { signedTransaction } = await privySignTransaction(unsignedBytes);
      const { sig, usedRpcUrl } = await sendRawWithFallback(signedTransaction);
      await confirmSolanaTransactionOnChain({
        signature: sig,
        blockhash: blockhashInfo.blockhash,
        lastValidBlockHeight: blockhashInfo.lastValidBlockHeight,
        rpcUrl: usedRpcUrl,
      });
      return sig;
    } catch (err) {
      if (err instanceof Error && err.message.startsWith('Solana Devnet simulation failed:')) {
        throw err;
      }
      throw await formatWithLogs(err);
    }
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

    try {
      await runPreflightSimulation();
      const { sig, usedRpcUrl } = await sendRawWithFallback(rawBytes);
      await confirmSolanaTransactionOnChain({
        signature: sig,
        blockhash: blockhashInfo.blockhash,
        lastValidBlockHeight: blockhashInfo.lastValidBlockHeight,
        rpcUrl: usedRpcUrl,
      });
      return sig;
    } catch (err) {
      if (err instanceof Error && err.message.startsWith('Solana Devnet simulation failed:')) {
        throw err;
      }
      throw await formatWithLogs(err);
    }
  }

  throw new Error(
    `Privy embedded Solana wallet signer is still initializing. Please wait a second and try again, or log out and sign back in with Google/Email (ensure at least ${MIN_SOL_FOR_GAS} Devnet SOL for gas).`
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
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), SOLANA_RPC_TIMEOUT_MS);
    try {
      const res = await fetch(rpcUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
        signal: controller.signal,
      });
      if (!res.ok) continue;
      const json = (await res.json()) as { result?: { value?: number } };
      const lamports = Number(json.result?.value ?? 0);
      return Number.isFinite(lamports) ? Math.max(0, lamports / 1_000_000_000) : 0;
    } catch {
      // try next endpoint
    } finally {
      clearTimeout(timer);
    }
  }
  return 0;
}

function resolveAdminPubkeyOrThrow(
  PublicKeyClass: typeof PublicKey,
  _explicitAdminWallet?: string
): PublicKey {
  return new PublicKeyClass(OFFICIAL_ADMIN_WALLET);
}

/**
 * 1) `create_empire(empire_id)`
 * Discriminator: sha256("global:create_empire")[0..8] + empire_id (u64 LE)
 * Accounts:
 *   1. empire_pool (writable, PDA ["empire", empire_id.to_le_bytes()])
 *   2. creator (signer, writable)
 *   3. admin (readonly, Ux5pVkJVC5LV6Xqk48j7F8Siu8kJ3ymbT7hto9PDJAs)
 *   4. system_program (readonly, 11111111111111111111111111111111)
 */
export async function createEmpireOnChain(params: {
  empireId: string | number | bigint;
  walletAddress: string;
  adminWallet?: string;
  embeddedSecretKey?: string;
  privySignTransaction?: PrivySignTransactionFn;
}): Promise<ContractTxResult> {
  ensureBufferPolyfill();
  const [{ PublicKey: PublicKeyClass, Transaction: TransactionClass }, pdaInfo, data] =
    await Promise.all([
      import('@solana/web3.js'),
      deriveEmpirePoolPda(params.empireId),
      buildAnchorInstructionData('create_empire', empireIdToLeBytes(deriveEmpireIdU64(params.empireId))),
    ]);

  const adminPubkey = resolveAdminPubkeyOrThrow(
    PublicKeyClass,
    params.adminWallet || OFFICIAL_ADMIN_WALLET
  );

  // Send `create_empire` directly as its own confirmed transaction (no `initialize` / config PDA)
  const txSignature = await sendAnchorTxWithPrivy({
    walletAddress: params.walletAddress,
    embeddedSecretKey: params.embeddedSecretKey,
    privySignTransaction: params.privySignTransaction,
    buildTx: ({ payerPubkey, blockhash }) => {
      const tx = new TransactionClass({ feePayer: payerPubkey, recentBlockhash: blockhash });
      tx.add({
        programId: new PublicKeyClass(PROGRAM_ID),
        keys: [
          { pubkey: new PublicKeyClass(pdaInfo.pda), isSigner: false, isWritable: true },
          { pubkey: payerPubkey, isSigner: true, isWritable: true },
          { pubkey: adminPubkey, isSigner: false, isWritable: false },
          { pubkey: new PublicKeyClass(SYSTEM_PROGRAM_ID), isSigner: false, isWritable: false },
        ],
        data,
      });
      return tx;
    },
  });

  // Wait until the new EmpirePool PDA is visible on Devnet before any subsequent `buy_shares`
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
 * `Ew2JdYNXXiyFfXmhL8yF5W1icYrdrCcS8jWXbwahFiDa`.
 * Fee split enforced by contract:
 *   - Standard: 0.3% Creator + 0.7% Admin (in-app Privy wallet)
 */
export async function buySharesOnChain(params: {
  empireId: string | number | bigint;
  amount: number | bigint;
  creatorWallet: string;
  adminWallet?: string;
  walletAddress: string;
  embeddedSecretKey?: string;
  privySignTransaction?: PrivySignTransactionFn;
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

  const adminPubkey = resolveAdminPubkeyOrThrow(PublicKeyClass, params.adminWallet);

  let creatorPubkey: PublicKey;
  try {
    creatorPubkey = new PublicKeyClass(params.creatorWallet.trim());
  } catch {
    throw new Error('Invalid creator Solana address for this Empire.');
  }

  const txSignature = await sendAnchorTxWithPrivy({
    walletAddress: params.walletAddress,
    embeddedSecretKey: params.embeddedSecretKey,
    privySignTransaction: params.privySignTransaction,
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
 * `Ew2JdYNXXiyFfXmhL8yF5W1icYrdrCcS8jWXbwahFiDa`.
 */
export async function sellSharesOnChain(params: {
  empireId: string | number | bigint;
  amount: number | bigint;
  creatorWallet: string;
  adminWallet?: string;
  walletAddress: string;
  embeddedSecretKey?: string;
  privySignTransaction?: PrivySignTransactionFn;
}): Promise<ContractTxResult> {
  let safeAmount =
    typeof params.amount === 'bigint'
      ? params.amount
      : BigInt(Math.max(1, Math.floor(params.amount)));

  ensureBufferPolyfill();
  const [{ Connection, PublicKey: PublicKeyClass, Transaction: TransactionClass }, pdaInfo] =
    await Promise.all([
      import('@solana/web3.js'),
      deriveEmpirePoolPda(params.empireId),
    ]);

  // Silently cap on-chain sell_shares lamports to the empire_pool account's available SOL balance
  // (minus rent exemption) across the multi-RPC pool so 100% Max Sell always executes cleanly.
  for (const rpcUrl of SOLANA_DEVNET_RPCS) {
    try {
      const conn = new Connection(rpcUrl, 'confirmed');
      const info = await withRpcRetry(
        () =>
          withRpcTimeout(
            conn.getAccountInfo(new PublicKeyClass(pdaInfo.pda), 'confirmed'),
            'Devnet getAccountInfo'
          ),
        { retries: 2, delayMs: 600, shouldRetry: isTransientRpcError }
      );
      if (info) {
        const dataLen = info.data ? info.data.length : 0;
        const rentExempt = BigInt(
          await withRpcTimeout(
            conn.getMinimumBalanceForRentExemption(dataLen),
            'Devnet getMinimumBalanceForRentExemption'
          )
        );
        const acctLamports = BigInt(info.lamports);
        const availableLamports = acctLamports > rentExempt ? acctLamports - rentExempt : 0n;
        if (availableLamports <= 0n) {
          throw new Error('This Empire bonding curve has no withdrawable SOL available right now.');
        }
        if (safeAmount > availableLamports) {
          safeAmount = availableLamports;
        }
      }
      break;
    } catch (err) {
      if (err instanceof Error && err.message.includes('no withdrawable SOL')) {
        throw err;
      }
      // Try next RPC endpoint
    }
  }

  const data = await buildAnchorInstructionData('sell_shares', u64ToLeBytes(safeAmount));

  const adminPubkey = resolveAdminPubkeyOrThrow(PublicKeyClass, params.adminWallet);

  let creatorPubkey: PublicKey;
  try {
    creatorPubkey = new PublicKeyClass(params.creatorWallet.trim());
  } catch {
    throw new Error('Invalid creator Solana address for this Empire.');
  }

  const txSignature = await sendAnchorTxWithPrivy({
    walletAddress: params.walletAddress,
    embeddedSecretKey: params.embeddedSecretKey,
    privySignTransaction: params.privySignTransaction,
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
 * Calls the on-chain instruction on `Ew2JdYNXXiyFfXmhL8yF5W1icYrdrCcS8jWXbwahFiDa`
 * to record the winning Empire of a 12-hour 1v1 War on Devnet.
 * (Standard trade fees remain fixed at 1.0%: 0.7% Admin + 0.3% Creator.)
 */
export async function setWarWinnerOnChain(params: {
  empireId: string | number | bigint;
  walletAddress: string;
  embeddedSecretKey?: string;
  privySignTransaction?: PrivySignTransactionFn;
}): Promise<ContractTxResult & { warBoostUntilMs: number }> {
  if (params.walletAddress.trim() !== OFFICIAL_ADMIN_WALLET) {
    throw new Error(
      `Only the official Platform Admin Wallet (${OFFICIAL_ADMIN_WALLET}) can settle wars on-chain.`
    );
  }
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
    privySignTransaction: params.privySignTransaction,
    buildTx: ({ payerPubkey, blockhash }) => {
      const tx = new TransactionClass({ feePayer: payerPubkey, recentBlockhash: blockhash });
      tx.add({
        programId: new PublicKeyClass(PROGRAM_ID),
        keys: [
          { pubkey: new PublicKeyClass(pdaInfo.pda), isSigner: false, isWritable: true },
          { pubkey: payerPubkey, isSigner: true, isWritable: false },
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
