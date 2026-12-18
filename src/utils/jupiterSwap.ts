import { Buffer } from 'buffer';
import {
  MIN_SOL_FOR_GAS,
  SOLANA_RPC_URL,
  SOLANA_SOL_DECIMALS,
  SOLANA_SOL_MINT,
  SOLANA_USDC_DECIMALS,
  SOLANA_USDC_MINT,
} from '../config/constants';
import { decodeBase58, encodeBase58 } from './embeddedWallet';
import {
  confirmSolanaTransactionOnChain,
  verifyOnChainTradeBalances,
} from './solanaSplitTx';

const JUPITER_QUOTE_API = 'https://lite-api.jup.ag/swap/v1/quote';
const JUPITER_SWAP_API = 'https://lite-api.jup.ag/swap/v1/swap';

const SWAP_BROADCAST_RPCS = [
  SOLANA_RPC_URL,
  'https://solana-rpc.publicnode.com',
  'https://rpc.ankr.com/solana',
].filter((v, i, arr) => Boolean(v) && arr.indexOf(v) === i);

export type SwapDirection = 'SOL_TO_USDC' | 'USDC_TO_SOL';

export interface JupiterQuoteResponse {
  inputMint: string;
  inAmount: string;
  outputMint: string;
  outAmount: string;
  otherAmountThreshold?: string;
  swapMode?: string;
  slippageBps?: number;
  priceImpactPct?: string;
  routePlan?: Array<{ swapInfo?: { label?: string } }>;
  [key: string]: unknown;
}

export interface SwapQuotePreview {
  quote: JupiterQuoteResponse;
  direction: SwapDirection;
  inAmountUi: number;
  outAmountUi: number;
  rate: number;
  priceImpactPct: number;
  routeLabels: string[];
}

function ensureBufferPolyfill(): void {
  const g = globalThis as typeof globalThis & { Buffer?: typeof Buffer };
  if (!g.Buffer) {
    g.Buffer = Buffer;
  }
}

function decodeBase64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

export async function fetchJupiterQuote(params: {
  direction: SwapDirection;
  amount: number;
  slippageBps?: number;
  signal?: AbortSignal;
}): Promise<SwapQuotePreview> {
  const { direction, amount, slippageBps = 50, signal } = params;
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error('Enter a valid swap amount.');
  }

  const isSolToUsdc = direction === 'SOL_TO_USDC';
  const inputMint = isSolToUsdc ? SOLANA_SOL_MINT : SOLANA_USDC_MINT;
  const outputMint = isSolToUsdc ? SOLANA_USDC_MINT : SOLANA_SOL_MINT;
  const inDecimals = isSolToUsdc ? SOLANA_SOL_DECIMALS : SOLANA_USDC_DECIMALS;
  const outDecimals = isSolToUsdc ? SOLANA_USDC_DECIMALS : SOLANA_SOL_DECIMALS;

  const atomicIn = Math.floor(amount * Math.pow(10, inDecimals));
  if (atomicIn <= 0) {
    throw new Error('Amount is too small to quote.');
  }

  const url = new URL(JUPITER_QUOTE_API);
  url.searchParams.set('inputMint', inputMint);
  url.searchParams.set('outputMint', outputMint);
  url.searchParams.set('amount', String(atomicIn));
  url.searchParams.set('slippageBps', String(slippageBps));
  url.searchParams.set('restrictIntermediateTokens', 'true');

  const res = await fetch(url.toString(), { method: 'GET', signal });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(errText || `Jupiter quote unavailable (${res.status}).`);
  }

  const quote = (await res.json()) as JupiterQuoteResponse;
  if (!quote?.outAmount) {
    throw new Error('No liquidity route returned by Jupiter.');
  }

  const outAmountUi = Number(quote.outAmount) / Math.pow(10, outDecimals);
  const rate = amount > 0 ? outAmountUi / amount : 0;
  const priceImpactPct = Math.abs(Number(quote.priceImpactPct || 0)) * 100;
  const routeLabels = Array.from(
    new Set(
      (quote.routePlan ?? [])
        .map((step) => step.swapInfo?.label)
        .filter((lbl): lbl is string => Boolean(lbl))
    )
  ).slice(0, 3);

  return {
    quote,
    direction,
    inAmountUi: amount,
    outAmountUi,
    rate,
    priceImpactPct,
    routeLabels,
  };
}

export async function fetchSolToUsdcSpotRate(signal?: AbortSignal): Promise<number | null> {
  try {
    const preview = await fetchJupiterQuote({
      direction: 'SOL_TO_USDC',
      amount: 0.1,
      slippageBps: 50,
      signal,
    });
    return preview.rate > 0 ? preview.rate : null;
  } catch {
    return null;
  }
}

export async function buildJupiterSwapTransaction(params: {
  quoteResponse: JupiterQuoteResponse;
  userPublicKey: string;
}): Promise<{ txBytes: Uint8Array; lastValidBlockHeight?: number }> {
  const res = await fetch(JUPITER_SWAP_API, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      quoteResponse: params.quoteResponse,
      userPublicKey: params.userPublicKey,
      wrapAndUnwrapSol: true,
      dynamicComputeUnitLimit: true,
      prioritizationFeeLamports: 'auto',
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(errText || `Failed to build swap transaction (${res.status}).`);
  }

  const data = (await res.json()) as {
    swapTransaction?: string;
    lastValidBlockHeight?: number;
    error?: string;
  };
  if (!data?.swapTransaction) {
    throw new Error(data?.error || 'Jupiter swap endpoint did not return a transaction.');
  }

  return {
    txBytes: decodeBase64ToBytes(data.swapTransaction),
    lastValidBlockHeight: data.lastValidBlockHeight,
  };
}

export async function executeJupiterSwap(params: {
  direction: SwapDirection;
  inAmountUi: number;
  quoteResponse: JupiterQuoteResponse;
  walletAddress: string;
  embeddedSecretKey?: string;
  privySignAndSend?: (txBytes: Uint8Array) => Promise<{ signature: Uint8Array }>;
  fallbackSol?: number;
  fallbackUsdc?: number;
}): Promise<{ txSignature: string }> {
  const {
    direction,
    inAmountUi,
    quoteResponse,
    walletAddress,
    embeddedSecretKey,
    privySignAndSend,
    fallbackSol,
    fallbackUsdc,
  } = params;
  if (!walletAddress || walletAddress.length < 32) {
    throw new Error('Connect a valid Solana wallet first.');
  }

  // Strictly verify SOL gas (>= 0.002 SOL) and swap input balance on-chain BEFORE building/signing
  await verifyOnChainTradeBalances({
    walletAddress,
    requiredUsdc: direction === 'USDC_TO_SOL' ? inAmountUi : 0,
    requiredSolTotal:
      direction === 'SOL_TO_USDC' ? inAmountUi + MIN_SOL_FOR_GAS : MIN_SOL_FOR_GAS,
    fallbackSol,
    fallbackUsdc,
  });

  const { txBytes } = await buildJupiterSwapTransaction({
    quoteResponse,
    userPublicKey: walletAddress,
  });

  ensureBufferPolyfill();
  const { Connection, Keypair, VersionedTransaction } = await import('@solana/web3.js');
  const vtx = VersionedTransaction.deserialize(txBytes);
  const blockhash = vtx.message.recentBlockhash;

  // 1) Primary path: Sign & broadcast with the user's Privy Embedded Solana Wallet, then confirm on-chain
  if (privySignAndSend) {
    const { signature } = await privySignAndSend(txBytes);
    const sigBase58 = encodeBase58(signature);
    if (!sigBase58) {
      throw new Error('Wallet did not return a transaction signature.');
    }
    await confirmSolanaTransactionOnChain({
      signature: sigBase58,
      blockhash,
    });
    return { txSignature: sigBase58 };
  }

  // 2) Embedded local Ed25519 Keypair fallback (when session uses local keypair matching walletAddress)
  if (embeddedSecretKey) {
    const secretBytes = decodeBase58(embeddedSecretKey);
    if (secretBytes.length !== 64) {
      throw new Error('Embedded wallet keypair is invalid for transaction signing.');
    }
    const keypair = await Keypair.fromSecretKey(secretBytes);
    if (keypair.publicKey.toBase58() !== walletAddress) {
      throw new Error(
        'Privy embedded Solana wallet signer is initializing. Please refresh or sign in again to approve swap.'
      );
    }

    await vtx.sign([keypair]);
    const serialized = vtx.serialize();

    let lastError = 'Solana RPC broadcast failed.';
    for (const rpcUrl of SWAP_BROADCAST_RPCS) {
      try {
        const connection = new Connection(rpcUrl, 'confirmed');
        const sig = await connection.sendRawTransaction(serialized, {
          skipPreflight: false,
          maxRetries: 3n,
        });
        await confirmSolanaTransactionOnChain({
          signature: sig,
          blockhash,
          rpcUrl,
        });
        return { txSignature: sig };
      } catch (err) {
        lastError = err instanceof Error ? err.message : String(err);
        if (lastError.includes('On-chain execution failed')) {
          throw err;
        }
      }
    }
    throw new Error(lastError);
  }

  throw new Error('No Solana wallet signer available for this session.');
}
