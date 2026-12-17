import { SOLANA_RPC_URL, SOLANA_USDT_MINT } from '../config/constants';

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

/**
 * Queries real Solana Mainnet SPL-USDT (Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB)
 * balance for the given wallet address via JSON-RPC `getTokenAccountsByOwner`.
 * Strictly returns 0 ($0.00 USDT) if unfunded or no ATA exists yet.
 */
export async function fetchSolanaMainnetUsdtBalance(
  ownerAddress: string | null | undefined
): Promise<{ balance: number; syncedFromRpc: boolean }> {
  const addr = (ownerAddress ?? '').trim();
  if (!addr || addr.length < 32) {
    return { balance: 0, syncedFromRpc: false };
  }

  const body = JSON.stringify({
    jsonrpc: '2.0',
    id: 1,
    method: 'getTokenAccountsByOwner',
    params: [
      addr,
      { mint: SOLANA_USDT_MINT },
      { encoding: 'jsonParsed', commitment: 'confirmed' },
    ],
  });

  for (const rpcUrl of FALLBACK_RPCS) {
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
        result?: { value?: JsonRpcParsedTokenAccount[] };
        error?: unknown;
      };
      if (json.error || !json.result) continue;

      const accounts = json.result.value ?? [];
      let totalUsdt = 0;
      for (const acc of accounts) {
        const tokenAmount = acc.account?.data?.parsed?.info?.tokenAmount;
        if (!tokenAmount) continue;
        if (typeof tokenAmount.uiAmount === 'number') {
          totalUsdt += tokenAmount.uiAmount;
        } else if (tokenAmount.uiAmountString) {
          totalUsdt += Number(tokenAmount.uiAmountString) || 0;
        } else if (tokenAmount.amount) {
          const decimals = tokenAmount.decimals ?? 6;
          totalUsdt += Number(tokenAmount.amount) / Math.pow(10, decimals);
        }
      }

      return {
        balance: Number(Math.max(0, totalUsdt).toFixed(4)),
        syncedFromRpc: true,
      };
    } catch {
      // Try next RPC endpoint
    }
  }

  return { balance: 0, syncedFromRpc: false };
}
