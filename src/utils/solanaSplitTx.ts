import { Buffer } from 'buffer';
import type { Blockhash, PublicKey, Transaction } from '@solana/web3.js';
import {
  ADMIN_FEE_PCT,
  CREATOR_REWARD_PCT,
  getAdminWallet,
  LIQUIDITY_POOL_VAULT_WALLET,
  MIN_SOL_FOR_GAS,
  SOLANA_DEVNET_RPCS,
  SOLANA_RPC_TIMEOUT_MS,
  SOLANA_USDC_DECIMALS,
  SOLANA_USDC_MINT,
} from '../config/constants';
import { decodeBase58, encodeBase58 } from './embeddedWallet';
import { fetchSolanaMainnetBalances } from './solanaBalance';

export interface AtomicUsdtSplitResult {
  txSignature: string;
  adminFeeUsdt: number;
  creatorRewardUsdt: number;
  poolUsdt: number;
  adminWallet: string;
  creatorWallet: string;
  poolVaultWallet: string;
  onChainSubmitted: boolean;
}

const MEMO_PROGRAM_ID = 'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr';

export const SOLANA_MAINNET_RPCS = SOLANA_DEVNET_RPCS;

export function isTransientRpcError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err ?? '')).toLowerCase();
  return (
    msg.includes('429') ||
    msg.includes('too many requests') ||
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('timeout') ||
    msg.includes('timed out') ||
    msg.includes('aborted') ||
    msg.includes('503') ||
    msg.includes('502') ||
    msg.includes('504')
  );
}

/** Retries transient Solana RPC calls up to `retries` times (default: 2 retries, 600ms delay). */
export async function withRpcRetry<T>(
  operation: (attempt: number) => Promise<T>,
  options?: {
    retries?: number;
    delayMs?: number;
    shouldRetry?: (err: unknown) => boolean;
  }
): Promise<T> {
  const retries = options?.retries ?? 2;
  const delayMs = options?.delayMs ?? 600;
  const shouldRetry = options?.shouldRetry ?? (() => true);
  let lastErr: unknown = null;

  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await operation(attempt);
    } catch (err) {
      lastErr = err;
      if (attempt >= retries || !shouldRetry(err)) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  throw lastErr ?? new Error('Solana RPC request failed.');
}

export type PrivySignAndSendFn = (txBytes: Uint8Array) => Promise<{ signature: Uint8Array }>;

function ensureBufferPolyfill(): void {
  const g = globalThis as typeof globalThis & { Buffer?: typeof Buffer };
  if (!g.Buffer) {
    g.Buffer = Buffer;
  }
}

export function formatSolanaTxError(err: unknown): string {
  const errObj = err as {
    message?: string;
    logs?: string[];
    transactionLogs?: string[];
    cause?: { message?: string; logs?: string[] };
  } | null;

  const baseMsg =
    err instanceof Error
      ? err.message
      : typeof errObj?.message === 'string'
        ? errObj.message
        : String(err ?? '');

  const logs = Array.isArray(errObj?.logs)
    ? errObj.logs
    : Array.isArray(errObj?.transactionLogs)
      ? errObj.transactionLogs
      : Array.isArray(errObj?.cause?.logs)
        ? errObj.cause.logs
        : [];

  const anchorErrorLog = logs.find((line) =>
    /error|anchorerror|custom program error|panicked|failed/i.test(line)
  );
  const causeMsg =
    errObj?.cause?.message && errObj.cause.message !== baseMsg
      ? ` (${errObj.cause.message})`
      : '';
  const combined = `${baseMsg}${causeMsg}${anchorErrorLog ? ` | ${anchorErrorLog}` : ''}`.trim();
  const lower = combined.toLowerCase();

  if (lower.includes('user rejected') || lower.includes('cancelled') || lower.includes('canceled')) {
    return 'Transaction rejected in wallet. No changes were saved.';
  }
  return combined || 'Solana transaction failed before confirmation. No changes were saved.';
}

/**
 * Strictly confirms a Solana transaction signature on-chain (`connection.confirmTransaction`)
 * before any database mutation is permitted. Throws if rejected, errored, or unconfirmed.
 */
export async function confirmSolanaTransactionOnChain(params: {
  signature: string;
  blockhash?: string | Blockhash;
  lastValidBlockHeight?: number | bigint;
  rpcUrl?: string;
}): Promise<void> {
  const { signature, blockhash, lastValidBlockHeight, rpcUrl } = params;
  if (!signature || signature.length < 32) {
    throw new Error('Missing Solana transaction signature.');
  }

  ensureBufferPolyfill();
  const { Connection } = await import('@solana/web3.js');
  const endpoints = rpcUrl
    ? [rpcUrl, ...SOLANA_MAINNET_RPCS.filter((u) => u !== rpcUrl)]
    : SOLANA_MAINNET_RPCS;

  let lastErr: unknown = null;

  for (const endpoint of endpoints) {
    try {
      const connection = new Connection(endpoint, 'confirmed');
      const confirmPromise =
        blockhash && (typeof lastValidBlockHeight === 'number' || typeof lastValidBlockHeight === 'bigint')
          ? connection.confirmTransaction(
              {
                signature,
                blockhash: blockhash as Blockhash,
                lastValidBlockHeight,
              },
              'confirmed'
            )
          : connection.confirmTransaction(signature, 'confirmed');

      const result = await Promise.race([
        confirmPromise,
        new Promise<never>((_, reject) =>
          setTimeout(
            () => reject(new Error(`Confirmation timed out after ${Math.round(SOLANA_RPC_TIMEOUT_MS / 1000)}s`)),
            SOLANA_RPC_TIMEOUT_MS
          )
        ),
      ]);

      if (result.value?.err) {
        throw new Error(`On-chain execution failed: ${JSON.stringify(result.value.err)}`);
      }
      return;
    } catch (err) {
      lastErr = err;
      const errMsg = err instanceof Error ? err.message : String(err);
      // If the transaction itself failed on-chain or expired, fail immediately without masking
      if (
        errMsg.includes('On-chain execution failed') ||
        errMsg.toLowerCase().includes('block height exceeded')
      ) {
        throw err;
      }

      // Fast HTTP status verification (6s cap) if WebSocket confirmation timed out
      try {
        const connection = new Connection(endpoint, 'confirmed');
        const deadline = Date.now() + SOLANA_RPC_TIMEOUT_MS;
        while (Date.now() < deadline) {
          const statusRes = await connection.getSignatureStatuses([signature], {
            searchTransactionHistory: true,
          });
          const status = statusRes.value?.[0];
          if (status) {
            if (status.err) {
              throw new Error(`On-chain execution failed: ${JSON.stringify(status.err)}`);
            }
            if (
              status.confirmationStatus === 'confirmed' ||
              status.confirmationStatus === 'finalized'
            ) {
              return;
            }
          }
          await new Promise((r) => setTimeout(r, 500));
        }
      } catch (pollErr) {
        lastErr = pollErr;
        const pollMsg = pollErr instanceof Error ? pollErr.message : String(pollErr);
        if (pollMsg.includes('On-chain execution failed')) {
          throw pollErr;
        }
      }
    }
  }

  throw new Error(
    lastErr instanceof Error
      ? `Solana confirmation failed: ${lastErr.message}`
      : 'Solana transaction could not be confirmed on-chain.'
  );
}

/**
 * Verifies live Solana Devnet SOL gas (>= 0.002 SOL) and USDC balance before signing any trade/withdraw.
 */
export async function verifyOnChainTradeBalances(params: {
  walletAddress: string;
  requiredUsdc?: number;
  requiredSolTotal?: number;
  fallbackSol?: number;
  fallbackUsdc?: number;
}): Promise<{ solBalance: number; usdcBalance: number }> {
  const {
    walletAddress,
    requiredUsdc = 0,
    requiredSolTotal = MIN_SOL_FOR_GAS,
    fallbackSol = 0,
    fallbackUsdc = 0,
  } = params;

  const live = await fetchSolanaMainnetBalances(walletAddress);
  const solBalance = live.syncedFromRpc ? live.solBalance : fallbackSol;
  const usdcBalance = live.syncedFromRpc ? live.usdcBalance : fallbackUsdc;

  if (solBalance < MIN_SOL_FOR_GAS) {
    throw new Error(
      `Insufficient SOL for gas fees (${solBalance.toFixed(4)} SOL). Deposit at least ${MIN_SOL_FOR_GAS} SOL on Solana first.`
    );
  }
  if (requiredSolTotal > MIN_SOL_FOR_GAS && solBalance < requiredSolTotal) {
    throw new Error(
      `Insufficient SOL (${solBalance.toFixed(4)} SOL). Keep at least ${MIN_SOL_FOR_GAS} SOL reserved for gas fees.`
    );
  }
  if (requiredUsdc > 0 && usdcBalance + 1e-6 < requiredUsdc) {
    throw new Error(
      `Insufficient SPL-USDC balance (${usdcBalance.toFixed(2)} USDC available, ${requiredUsdc.toFixed(2)} USDC required).`
    );
  }

  return { solBalance, usdcBalance };
}

async function signBroadcastAndConfirmLegacyTx(params: {
  walletAddress: string;
  embeddedSecretKey?: string;
  privySignAndSend?: PrivySignAndSendFn;
  buildTx: (ctx: {
    payerPubkey: PublicKey;
    blockhash: Blockhash;
  }) => Promise<Transaction> | Transaction;
}): Promise<string> {
  const { walletAddress, embeddedSecretKey, privySignAndSend, buildTx } = params;
  ensureBufferPolyfill();
  const { Connection, Keypair, PublicKey: PublicKeyClass } = await import('@solana/web3.js');
  const payerPubkey = new PublicKeyClass(walletAddress);

  let blockhashInfo: { blockhash: Blockhash; lastValidBlockHeight: number | bigint } | null = null;
  let activeRpc = SOLANA_MAINNET_RPCS[0];
  let lastBhErr: unknown = null;

  try {
    const fetched = await withRpcRetry(
      async () => {
        for (const rpcUrl of SOLANA_MAINNET_RPCS) {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), SOLANA_RPC_TIMEOUT_MS);
          try {
            const res = await fetch(rpcUrl, {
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
                  rpcUrl,
                  info: {
                    blockhash: bh as Blockhash,
                    lastValidBlockHeight: BigInt(lvbh),
                  },
                };
              }
              if (json.error?.message) lastBhErr = new Error(json.error.message);
            } else {
              lastBhErr = new Error(`HTTP ${res.status}`);
            }
          } catch (err) {
            lastBhErr = err;
          } finally {
            clearTimeout(timer);
          }
        }
        throw lastBhErr ?? new Error('No response from Helius Devnet RPC');
      },
      { retries: 2, delayMs: 600 }
    );
    activeRpc = fetched.rpcUrl;
    blockhashInfo = fetched.info;
  } catch (err) {
    lastBhErr = err;
  }

  if (!blockhashInfo) {
    const detail = lastBhErr instanceof Error ? ` (${lastBhErr.message})` : '';
    throw new Error(`Unable to reach Solana Devnet RPC for recent blockhash${detail}.`);
  }

  const tx = await buildTx({ payerPubkey, blockhash: blockhashInfo.blockhash });
  tx.feePayer = payerPubkey;
  tx.recentBlockhash = blockhashInfo.blockhash;

  // 1) Primary path: Sign & broadcast with the user's Privy Embedded Solana Wallet
  if (privySignAndSend) {
    const unsignedBytes = await tx.serialize({
      requireAllSignatures: false,
      verifySignatures: false,
    });
    const { signature } = await privySignAndSend(unsignedBytes);
    const sigBase58 = encodeBase58(signature);
    if (!sigBase58) {
      throw new Error('Wallet did not return a Solana transaction signature.');
    }
    await confirmSolanaTransactionOnChain({
      signature: sigBase58,
      blockhash: blockhashInfo.blockhash,
      lastValidBlockHeight: blockhashInfo.lastValidBlockHeight,
      rpcUrl: activeRpc,
    });
    return sigBase58;
  }

  // 2) Fallback path: Sign with matching local Ed25519 Keypair and confirm on-chain
  if (embeddedSecretKey) {
    const secretBytes = decodeBase58(embeddedSecretKey);
    if (secretBytes.length !== 64) {
      throw new Error('Embedded Solana wallet keypair is invalid.');
    }
    const signer = await Keypair.fromSecretKey(secretBytes);
    if (signer.publicKey.toBase58() !== walletAddress) {
      throw new Error(
        'Privy embedded Solana wallet signer is still initializing. Please retry in a moment.'
      );
    }

    await tx.sign(signer);
    const rawBytes = await tx.serialize();

    let lastErr: unknown = null;
    for (const rpcUrl of SOLANA_MAINNET_RPCS) {
      try {
        const connection = new Connection(rpcUrl, 'confirmed');
        const sig = await withRpcRetry(
          () =>
            connection.sendRawTransaction(rawBytes, {
              skipPreflight: false,
              preflightCommitment: 'confirmed',
              maxRetries: 3n,
            }),
          { retries: 2, delayMs: 600, shouldRetry: isTransientRpcError }
        );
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

  throw new Error('No Solana wallet signer available for this session.');
}

/**
 * Synchronous split calculation for previewing Buy/Sell breakdowns before submission.
 */
export function computeAtomicSplitPreview(params: {
  creatorWallet: string;
  adminWallet?: string;
  totalUsdt: number;
}): AtomicUsdtSplitResult {
  const totalUsdt = Math.max(0, Number(params.totalUsdt) || 0);
  const adminFeeUsdt = Number((totalUsdt * ADMIN_FEE_PCT).toFixed(6));
  const creatorRewardUsdt = Number((totalUsdt * CREATOR_REWARD_PCT).toFixed(6));
  const poolUsdt = Number(Math.max(0, totalUsdt - adminFeeUsdt - creatorRewardUsdt).toFixed(6));

  return {
    txSignature: '',
    adminFeeUsdt,
    creatorRewardUsdt,
    poolUsdt,
    adminWallet: params.adminWallet || getAdminWallet(),
    creatorWallet: params.creatorWallet || getAdminWallet(),
    poolVaultWallet: LIQUIDITY_POOL_VAULT_WALLET || getAdminWallet(),
    onChainSubmitted: false,
  };
}

/**
 * Executes and confirms an atomic Solana Mainnet SPL-USDC Buy split transfer:
 *   1) 0.7% USDC -> Admin's in-app Privy Solana wallet
 *   2) 0.3% USDC -> Coin's creator_wallet
 *   3) 99.0% USDC -> Bonding Curve Pool Vault
 * Strictly confirms signature via `connection.confirmTransaction` before returning.
 */
export async function executeVerifiedBuySplitTx(params: {
  walletAddress: string;
  embeddedSecretKey?: string;
  privySignAndSend?: PrivySignAndSendFn;
  creatorWallet: string;
  adminWallet?: string;
  totalUsdc: number;
  fallbackSol?: number;
  fallbackUsdc?: number;
  creatorFeePct?: number;
  adminFeePct?: number;
}): Promise<AtomicUsdtSplitResult> {
  const totalUsdc = Math.max(0, Number(params.totalUsdc) || 0);
  if (totalUsdc <= 0) {
    throw new Error('Trade amount must be greater than $0.00 USDC.');
  }

  await verifyOnChainTradeBalances({
    walletAddress: params.walletAddress,
    requiredUsdc: totalUsdc,
    requiredSolTotal: MIN_SOL_FOR_GAS,
    fallbackSol: params.fallbackSol,
    fallbackUsdc: params.fallbackUsdc,
  });

  const effectiveCreatorPct = params.creatorFeePct ?? CREATOR_REWARD_PCT;
  const effectiveAdminPct = params.adminFeePct ?? ADMIN_FEE_PCT;
  const adminFeeUsdt = Number((totalUsdc * effectiveAdminPct).toFixed(6));
  const creatorRewardUsdt = Number((totalUsdc * effectiveCreatorPct).toFixed(6));
  const poolUsdt = Number(Math.max(0, totalUsdc - adminFeeUsdt - creatorRewardUsdt).toFixed(6));

  const dynamicAdminWallet = params.adminWallet || getAdminWallet() || params.walletAddress;
  const resolvedAdmin = dynamicAdminWallet;
  const resolvedCreator = params.creatorWallet || dynamicAdminWallet;
  const resolvedPoolVault = LIQUIDITY_POOL_VAULT_WALLET || dynamicAdminWallet;

  ensureBufferPolyfill();
  const [{ PublicKey: PublicKeyClass, Transaction: TransactionClass }, splToken] = await Promise.all([
    import('@solana/web3.js'),
    import('@solana/spl-token'),
  ]);

  const requirePublicKey = (address: string | undefined | null, label: string): PublicKey => {
    const trimmed = (address ?? '').trim();
    if (trimmed.length < 32) {
      throw new Error(`Invalid ${label} Solana address.`);
    }
    try {
      return new PublicKeyClass(trimmed);
    } catch {
      throw new Error(`Invalid ${label} Solana address.`);
    }
  };

  const usdcMint = new PublicKeyClass(SOLANA_USDC_MINT);
  const adminPubkey = requirePublicKey(resolvedAdmin, 'admin');
  const creatorPubkey = requirePublicKey(resolvedCreator, 'creator');
  const poolPubkey = requirePublicKey(resolvedPoolVault, 'program');

  const scale = 10 ** SOLANA_USDC_DECIMALS;
  const totalUnits = BigInt(Math.max(0, Math.round(totalUsdc * scale)));
  const adminUnits = BigInt(Math.max(0, Math.round(totalUsdc * effectiveAdminPct * scale)));
  const creatorUnits = BigInt(Math.max(0, Math.round(totalUsdc * effectiveCreatorPct * scale)));
  const poolUnits =
    totalUnits > adminUnits + creatorUnits ? totalUnits - adminUnits - creatorUnits : 0n;

  const txSignature = await signBroadcastAndConfirmLegacyTx({
    walletAddress: params.walletAddress,
    embeddedSecretKey: params.embeddedSecretKey,
    privySignAndSend: params.privySignAndSend,
    buildTx: ({ payerPubkey, blockhash }) => {
      const tx = new TransactionClass({
        feePayer: payerPubkey,
        recentBlockhash: blockhash,
      });

      const payerAta = splToken.getAssociatedTokenAddressSync(usdcMint, payerPubkey);
      const transfersByOwner = new Map<string, { owner: PublicKey; units: bigint }>();
      const addLeg = (owner: PublicKey, units: bigint) => {
        if (units <= 0n) return;
        // Skip self-transfers (e.g., creator buying their own Empire)
        if (owner.equals(payerPubkey)) return;
        const key = owner.toBase58();
        const prev = transfersByOwner.get(key);
        transfersByOwner.set(key, { owner, units: (prev?.units ?? 0n) + units });
      };

      addLeg(adminPubkey, adminUnits);
      addLeg(creatorPubkey, creatorUnits);
      addLeg(poolPubkey, poolUnits);

      if (transfersByOwner.size === 0) {
        // Pure self-trade verification memo when buyer IS pool vault/admin/creator
        tx.add({
          keys: [{ pubkey: payerPubkey, isSigner: true, isWritable: false }],
          programId: new PublicKeyClass(MEMO_PROGRAM_ID),
          data: Buffer.from(`TerritoryX:BUY:${totalUsdc.toFixed(4)}USDC`, 'utf8'),
        });
        return tx;
      }

      for (const { owner, units } of transfersByOwner.values()) {
        const destAta = splToken.getAssociatedTokenAddressSync(usdcMint, owner);
        tx.add(
          splToken.createAssociatedTokenAccountIdempotentInstruction(
            payerPubkey,
            destAta,
            owner,
            usdcMint
          )
        );
        tx.add(splToken.createTransferInstruction(payerAta, destAta, payerPubkey, units));
      }

      return tx;
    },
  });

  return {
    txSignature,
    adminFeeUsdt,
    creatorRewardUsdt,
    poolUsdt,
    adminWallet: adminPubkey.toBase58(),
    creatorWallet: creatorPubkey.toBase58(),
    poolVaultWallet: poolPubkey.toBase58(),
    onChainSubmitted: true,
  };
}

/**
 * Executes and confirms an on-chain Solana Mainnet Sell authorization transaction
 * via Memo instruction signed by the seller's wallet and strictly confirmed via
 * `connection.confirmTransaction` before updating Supabase.
 */
export async function executeVerifiedSellSettlementTx(params: {
  walletAddress: string;
  embeddedSecretKey?: string;
  privySignAndSend?: PrivySignAndSendFn;
  ticker: string;
  sharesToSell: number;
  netPayoutUsdc: number;
  fallbackSol?: number;
  fallbackUsdc?: number;
}): Promise<{ txSignature: string; onChainSubmitted: boolean }> {
  await verifyOnChainTradeBalances({
    walletAddress: params.walletAddress,
    requiredUsdc: 0,
    requiredSolTotal: MIN_SOL_FOR_GAS,
    fallbackSol: params.fallbackSol,
    fallbackUsdc: params.fallbackUsdc,
  });

  ensureBufferPolyfill();
  const { PublicKey: PublicKeyClass, Transaction: TransactionClass } = await import(
    '@solana/web3.js'
  );

  const memoText = `TerritoryX:SELL:${params.ticker}:${Math.round(params.sharesToSell)}:${params.netPayoutUsdc.toFixed(4)}USDC`;

  const txSignature = await signBroadcastAndConfirmLegacyTx({
    walletAddress: params.walletAddress,
    embeddedSecretKey: params.embeddedSecretKey,
    privySignAndSend: params.privySignAndSend,
    buildTx: ({ payerPubkey, blockhash }) => {
      const tx = new TransactionClass({
        feePayer: payerPubkey,
        recentBlockhash: blockhash,
      });
      tx.add({
        keys: [{ pubkey: payerPubkey, isSigner: true, isWritable: false }],
        programId: new PublicKeyClass(MEMO_PROGRAM_ID),
        data: Buffer.from(memoText, 'utf8'),
      });
      return tx;
    },
  });

  return { txSignature, onChainSubmitted: true };
}

/**
 * Executes and confirms an on-chain Solana Mainnet SPL-USDC withdrawal transfer
 * and verifies `connection.confirmTransaction` before resolving.
 */
export async function executeVerifiedWithdrawUsdcTx(params: {
  walletAddress: string;
  destinationAddress: string;
  amountUsdc: number;
  embeddedSecretKey?: string;
  privySignAndSend?: PrivySignAndSendFn;
  fallbackSol?: number;
  fallbackUsdc?: number;
}): Promise<{ txSignature: string }> {
  const { walletAddress, destinationAddress, amountUsdc } = params;
  if (!destinationAddress || destinationAddress.trim().length < 32) {
    throw new Error('Enter a valid destination Solana wallet address.');
  }
  if (!Number.isFinite(amountUsdc) || amountUsdc <= 0) {
    throw new Error('Enter a valid USDC withdrawal amount.');
  }

  ensureBufferPolyfill();
  const [{ PublicKey: PublicKeyClass, Transaction: TransactionClass }, splToken] =
    await Promise.all([import('@solana/web3.js'), import('@solana/spl-token')]);

  let destPubkey: PublicKey;
  try {
    destPubkey = new PublicKeyClass(destinationAddress.trim());
  } catch {
    throw new Error('Invalid destination Solana wallet address.');
  }

  await verifyOnChainTradeBalances({
    walletAddress,
    requiredUsdc: amountUsdc,
    requiredSolTotal: MIN_SOL_FOR_GAS,
    fallbackSol: params.fallbackSol,
    fallbackUsdc: params.fallbackUsdc,
  });

  const usdcMint = new PublicKeyClass(SOLANA_USDC_MINT);
  const transferUnits = BigInt(Math.max(1, Math.round(amountUsdc * 10 ** SOLANA_USDC_DECIMALS)));

  const txSignature = await signBroadcastAndConfirmLegacyTx({
    walletAddress,
    embeddedSecretKey: params.embeddedSecretKey,
    privySignAndSend: params.privySignAndSend,
    buildTx: ({ payerPubkey, blockhash }) => {
      const tx = new TransactionClass({
        feePayer: payerPubkey,
        recentBlockhash: blockhash,
      });
      const payerAta = splToken.getAssociatedTokenAddressSync(usdcMint, payerPubkey);
      const destAta = splToken.getAssociatedTokenAddressSync(usdcMint, destPubkey);
      tx.add(
        splToken.createAssociatedTokenAccountIdempotentInstruction(
          payerPubkey,
          destAta,
          destPubkey,
          usdcMint
        )
      );
      tx.add(splToken.createTransferInstruction(payerAta, destAta, payerPubkey, transferUnits));
      return tx;
    },
  });

  return { txSignature };
}

/**
 * Executes and confirms an on-chain native SOL transfer (SystemProgram.transfer)
 * signed strictly by the user's/Admin's built-in Privy Solana wallet.
 */
export async function executeVerifiedWithdrawSolTx(params: {
  walletAddress: string;
  destinationAddress: string;
  amountSol: number;
  embeddedSecretKey?: string;
  privySignAndSend?: PrivySignAndSendFn;
  fallbackSol?: number;
  fallbackUsdc?: number;
}): Promise<{ txSignature: string }> {
  const { walletAddress, destinationAddress, amountSol } = params;
  if (!destinationAddress || destinationAddress.trim().length < 32) {
    throw new Error('Enter a valid destination Solana wallet address.');
  }
  if (!Number.isFinite(amountSol) || amountSol <= 0) {
    throw new Error('Enter a valid SOL withdrawal amount.');
  }

  ensureBufferPolyfill();
  const {
    PublicKey: PublicKeyClass,
    SystemProgram,
    Transaction: TransactionClass,
  } = await import('@solana/web3.js');

  let destPubkey: PublicKey;
  try {
    destPubkey = new PublicKeyClass(destinationAddress.trim());
  } catch {
    throw new Error('Invalid destination Solana wallet address.');
  }

  const lamports = BigInt(Math.max(1, Math.round(amountSol * 1_000_000_000)));
  const feeReserveSol = 0.00001;

  await verifyOnChainTradeBalances({
    walletAddress,
    requiredUsdc: 0,
    requiredSolTotal: amountSol + feeReserveSol,
    fallbackSol: params.fallbackSol,
    fallbackUsdc: params.fallbackUsdc,
  });

  const txSignature = await signBroadcastAndConfirmLegacyTx({
    walletAddress,
    embeddedSecretKey: params.embeddedSecretKey,
    privySignAndSend: params.privySignAndSend,
    buildTx: ({ payerPubkey, blockhash }) => {
      const tx = new TransactionClass({
        feePayer: payerPubkey,
        recentBlockhash: blockhash,
      });
      tx.add(
        SystemProgram.transfer({
          fromPubkey: payerPubkey,
          toPubkey: destPubkey,
          lamports,
        })
      );
      return tx;
    },
  });

  return { txSignature };
}
