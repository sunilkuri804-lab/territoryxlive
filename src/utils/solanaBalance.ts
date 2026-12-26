import {
  SOLANA_DEVNET_RPCS,
  SOLANA_RPC_TIMEOUT_MS,
  SOLANA_USDC_DECIMALS,
  SOLANA_USDC_MINT,
} from '../config/constants';

const FALLBACK_RPCS = SOLANA_DEVNET_RPCS;
const SOL_BALANCE_CACHE_PREFIX = 'territoryx_sol_bal_v1_';

export function readCachedSolBalance(ownerAddress: string | null | undefined): number | null {
  const addr = (ownerAddress ?? '').trim();
  if (!addr || typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(`${SOL_BALANCE_CACHE_PREFIX}${addr}`);
    if (raw === null) return null;
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
  } catch {
    return null;
  }
}

export function saveCachedSolBalance(
  ownerAddress: string | null | undefined,
  solBalance: number
): void {
  const addr = (ownerAddress ?? '').trim();
  if (!addr || !Number.isFinite(solBalance) || solBalance < 0) return;
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(`${SOL_BALANCE_CACHE_PREFIX}${addr}`, String(Number(solBalance.toFixed(6))));
  } catch {
    // ignore storage errors
  }
}

interface JsonRpcParsedTokenAccount {
  account?: {
    data?: {
      parsed?: {
        info?: {
          tokenAmount?: {
            uiAmount?: number | null;
            uiAmountString?: string;
            amount?: string;
            decimals?: number;
          };
        };
      };
    };
  };
}

export interface SolanaWalletBalancesResult {
  balance: number; // Alias for usdcBalance
  usdcBalance: number;
  solBalance: number;
  syncedFromRpc: boolean;
}

/**
 * Queries live Solana Devnet native SOL balance across the fast multi-RPC pool
 * (Helius primary + official Devnet fallback) with automatic retry on 429 rate limits.
 * Caches every valid balance in localStorage so RPC hiccups never reset Bal to 0.0000 SOL.
 */
export async function fetchSolanaDevnetBalances(
  ownerAddress: string | null | undefined
): Promise<SolanaWalletBalancesResult> {
  const addr = (ownerAddress ?? '').trim();
  if (!addr || addr.length < 32) {
    return { balance: 0, usdcBalance: 0, solBalance: 0, syncedFromRpc: false };
  }

  const solBody = JSON.stringify({
    jsonrpc: '2.0',
    id: 1,
    method: 'getBalance',
    params: [addr, { commitment: 'confirmed' }],
  });

  const usdcBody = JSON.stringify({
    jsonrpc: '2.0',
    id: 2,
    method: 'getTokenAccountsByOwner',
    params: [
      addr,
      { mint: SOLANA_USDC_MINT },
      { encoding: 'jsonParsed', commitment: 'confirmed' },
    ],
  });

  for (let attempt = 0; attempt < 2; attempt++) {
    for (const rpcUrl of FALLBACK_RPCS) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), SOLANA_RPC_TIMEOUT_MS);
      try {
        const [solRes, usdcRes] = await Promise.all([
          fetch(rpcUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: solBody,
            signal: controller.signal,
          }),
          fetch(rpcUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: usdcBody,
            signal: controller.signal,
          }).catch(() => null),
        ]);

        if (!solRes.ok) {
          continue;
        }

        const solJson = (await solRes.json()) as {
          result?: { value?: number };
          error?: unknown;
        };

        if (solJson.error || !solJson.result) {
          continue;
        }

        const lamports = Number(solJson.result.value ?? 0);
        const totalSol = Number.isFinite(lamports) ? Math.max(0, lamports / 1_000_000_000) : 0;

        let totalUsdc = 0;
        if (usdcRes && usdcRes.ok) {
          try {
            const usdcJson = (await usdcRes.json()) as {
              result?: { value?: JsonRpcParsedTokenAccount[] };
              error?: unknown;
            };
            if (!usdcJson.error && usdcJson.result?.value) {
              for (const acc of usdcJson.result.value) {
                const tokenAmount = acc.account?.data?.parsed?.info?.tokenAmount;
                if (!tokenAmount) continue;
                if (typeof tokenAmount.uiAmount === 'number') {
                  totalUsdc += tokenAmount.uiAmount;
                } else if (tokenAmount.uiAmountString) {
                  totalUsdc += Number(tokenAmount.uiAmountString) || 0;
                } else if (tokenAmount.amount) {
                  const decimals = tokenAmount.decimals ?? SOLANA_USDC_DECIMALS;
                  totalUsdc += Number(tokenAmount.amount) / Math.pow(10, decimals);
                }
              }
            }
          } catch {
            // Devnet may not host the Mainnet USDC mint; keep totalUsdc = 0 and preserve SOL balance.
          }
        }

        const cleanUsdc = Number(Math.max(0, totalUsdc).toFixed(4));
        const cleanSol = Number(totalSol.toFixed(6));
        saveCachedSolBalance(addr, cleanSol);

        return {
          balance: cleanUsdc,
          usdcBalance: cleanUsdc,
          solBalance: cleanSol,
          syncedFromRpc: true,
        };
      } catch {
        // Try next Devnet RPC endpoint
      } finally {
        clearTimeout(timer);
      }
    }
    if (attempt === 0) {
      await new Promise((r) => setTimeout(r, 250));
    }
  }

  const cachedSol = readCachedSolBalance(addr);
  return {
    balance: 0,
    usdcBalance: 0,
    solBalance: cachedSol ?? 0,
    syncedFromRpc: false,
  };
}

export async function fetchSolanaMainnetBalances(
  ownerAddress: string | null | undefined
): Promise<SolanaWalletBalancesResult> {
  return fetchSolanaDevnetBalances(ownerAddress);
}

export async function fetchSolanaMainnetUsdtBalance(
  ownerAddress: string | null | undefined
): Promise<SolanaWalletBalancesResult> {
  return fetchSolanaDevnetBalances(ownerAddress);
}
