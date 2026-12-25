import {
  SOLANA_DEVNET_RPC_URL,
  SOLANA_RPC_URL,
  SOLANA_USDC_DECIMALS,
  SOLANA_USDC_MINT,
} from '../config/constants';

const FALLBACK_RPCS = [
  SOLANA_DEVNET_RPC_URL,
  'https://api.devnet.solana.com',
  SOLANA_RPC_URL,
].filter((v, i, arr) => Boolean(v) && arr.indexOf(v) === i);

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
 * Queries live Solana Devnet native SOL balance (from https://api.devnet.solana.com)
 * and attempts to read SPL-USDC token accounts independently so a missing Mainnet
 * USDC mint on Devnet never discards the live Devnet SOL balance.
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

  for (const rpcUrl of FALLBACK_RPCS) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 7000);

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

      clearTimeout(timer);

      if (!solRes.ok) continue;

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

      return {
        balance: cleanUsdc,
        usdcBalance: cleanUsdc,
        solBalance: cleanSol,
        syncedFromRpc: true,
      };
    } catch {
      // Try next Devnet RPC endpoint
    }
  }

  return { balance: 0, usdcBalance: 0, solBalance: 0, syncedFromRpc: false };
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
