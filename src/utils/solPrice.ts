import { useEffect, useState } from 'react';
import { fetchSolToUsdcSpotRate } from './jupiterSwap';

const CACHE_TTL_MS = 30_000;
const STORAGE_KEY = 'territory_last_sol_usd_price';
export const DEFAULT_SOL_USD_PRICE = 85;

let cachedPrice: number = readCachedPrice() ?? DEFAULT_SOL_USD_PRICE;
let cachedAt = 0;
let inFlightPromise: Promise<number> | null = null;

function readCachedPrice(): number | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = Number(window.localStorage.getItem(STORAGE_KEY));
      if (Number.isFinite(raw) && raw > 0) return raw;
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

function saveCachedPrice(price: number): void {
  if (!Number.isFinite(price) || price <= 0) return;
  cachedPrice = price;
  cachedAt = Date.now();
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(STORAGE_KEY, String(price));
    }
  } catch {
    // ignore storage errors
  }
}

async function fetchCoinbaseSolUsd(signal?: AbortSignal): Promise<number | null> {
  const res = await fetch('https://api.coinbase.com/v2/prices/SOL-USD/spot', { signal });
  if (!res.ok) return null;
  const json = (await res.json()) as { data?: { amount?: string } };
  const val = Number(json?.data?.amount);
  return Number.isFinite(val) && val > 0 ? val : null;
}

async function fetchCoinGeckoSolUsd(signal?: AbortSignal): Promise<number | null> {
  const res = await fetch(
    'https://api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=usd',
    { signal }
  );
  if (!res.ok) return null;
  const json = (await res.json()) as { solana?: { usd?: number } };
  const val = Number(json?.solana?.usd);
  return Number.isFinite(val) && val > 0 ? val : null;
}

/**
 * Fetches live SOL/USD price with a 30-second SWR cache and in-flight deduplication.
 * Order: Coinbase spot -> CoinGecko -> Jupiter SOL/USDC quote -> cached/default ($85).
 */
export async function fetchLiveSolUsdPrice(forceRefresh = false): Promise<number> {
  const now = Date.now();
  if (!forceRefresh && cachedAt > 0 && cachedPrice > 0 && now - cachedAt < CACHE_TTL_MS) {
    return cachedPrice;
  }
  if (inFlightPromise) return inFlightPromise;

  inFlightPromise = (async () => {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      try {
        const cb = await fetchCoinbaseSolUsd(controller.signal).catch(() => null);
        if (cb) {
          saveCachedPrice(cb);
          return cb;
        }
        const cg = await fetchCoinGeckoSolUsd(controller.signal).catch(() => null);
        if (cg) {
          saveCachedPrice(cg);
          return cg;
        }
        const jup = await fetchSolToUsdcSpotRate(controller.signal).catch(() => null);
        if (jup && jup > 0) {
          saveCachedPrice(jup);
          return jup;
        }
      } finally {
        clearTimeout(timer);
      }
    } catch {
      // fall through to cached/default value
    } finally {
      inFlightPromise = null;
    }
    return cachedPrice > 0 ? cachedPrice : DEFAULT_SOL_USD_PRICE;
  })();

  return inFlightPromise;
}

export function useSolUsdPrice(): number {
  const [price, setPrice] = useState<number>(() =>
    cachedPrice > 0 ? cachedPrice : DEFAULT_SOL_USD_PRICE
  );

  useEffect(() => {
    let active = true;
    void fetchLiveSolUsdPrice().then((live) => {
      if (active) setPrice(live > 0 ? live : DEFAULT_SOL_USD_PRICE);
    });
    const interval = window.setInterval(() => {
      void fetchLiveSolUsdPrice(true).then((live) => {
        if (active) setPrice(live > 0 ? live : DEFAULT_SOL_USD_PRICE);
      });
    }, CACHE_TTL_MS);

    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, []);

  return price > 0 ? price : DEFAULT_SOL_USD_PRICE;
}
