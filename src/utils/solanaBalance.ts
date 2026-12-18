import {
  SOLANA_RPC_URL,
  SOLANA_USDC_DECIMALS,
  SOLANA_USDC_MINT,
} from '../config/constants';

const FALLBACK_RPCS = [
  SOLANA_RPC_URL,
  'https://solana-rpc.publicnode.com',
  'https://rpc.ankr.com/solana',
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
 * Queries real Solana Mainnet SPL-USDC (EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v)
 * and native SOL balances for the given wallet address via JSON-RPC.
 * Strictly returns 0 if unfunded or no ATA exists yet.
 */
export async function fetchSolanaMainnetBalances(
  ownerAddress: string | null | undefined
): Promise<SolanaWalletBalancesResult> {
  const addr = (ownerAddress ?? '').trim();
  if (!addr || addr.length < 32) {
    return { balance: 0, usdcBalance: 0, solBalance: 0, syncedFromRpc: false };
  }

  const usdcBody = JSON.stringify({
    jsonrpc: '2.0',
    id: 1,
    method: 'getTokenAccountsByOwner',
    params: [
      addr,
      { mint: SOLANA_USDC_MINT },
      { encoding: 'jsonParsed', commitment: 'confirmed' },
    ],
  });

  const solBody = JSON.stringify({
    jsonrpc: '2.0',
    id: 2,
    method: 'getBalance',
    params: [addr, { commitment: 'confirmed' }],
  });

  for (const rpcUrl of FALLBACK_RPCS) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 6000);

      const [usdcRes, solRes] = await Promise.all([
        fetch(rpcUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: usdcBody,
          signal: controller.signal,
        }),
        fetch(rpcUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: solBody,
          signal: controller.signal,
        }),
      ]);

      clearTimeout(timer);

      if (!usdcRes.ok || !solRes.ok) continue;

      const usdcJson = (await usdcRes.json()) as {
        result?: { value?: JsonRpcParsedTokenAccount[] };
        error?: unknown;
      };
      const solJson = (await solRes.json()) as {
        result?: { value?: number };
        error?: unknown;
      };

      if (usdcJson.error || !usdcJson.result || solJson.error || !solJson.result) {
        continue;
      }

      const accounts = usdcJson.result.value ?? [];
      let totalUsdc = 0;
      for (const acc of accounts) {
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

      const lamports = Number(solJson.result.value ?? 0);
      const totalSol = Number.isFinite(lamports) ? Math.max(0, lamports / 1_000_000_000) : 0;
      const cleanUsdc = Number(Math.max(0, totalUsdc).toFixed(4));
      const cleanSol = Number(totalSol.toFixed(6));

      return {
        balance: cleanUsdc,
        usdcBalance: cleanUsdc,
        solBalance: cleanSol,
        syncedFromRpc: true,
      };
    } catch {
      // Try next RPC endpoint
    }
  }

  return { balance: 0, usdcBalance: 0, solBalance: 0, syncedFromRpc: false };
}

export async function fetchSolanaMainnetUsdtBalance(
  ownerAddress: string | null | undefined
): Promise<SolanaWalletBalancesResult> {
  return fetchSolanaMainnetBalances(ownerAddress);
}
