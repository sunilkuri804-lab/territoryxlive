import { useEffect, useState } from 'react';
import { fetchSolToUsdcSpotRate } from './jupiterSwap';

const CACHE_TTL_MS = 30_000;
const STORAGE_KEY = 'territory_last_sol_usd_price';

let cachedPrice: number | null = readCachedPrice();
let cachedAt = 0;
let inFlightPromise: Promise<number | null> | null = null;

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
 * Order: Coinbase spot -> CoinGecko -> Jupiter SOL/USDC quote.
 */
export async function fetchLiveSolUsdPrice(forceRefresh = false): Promise<number | null> {
  const now = Date.now();
  if (!forceRefresh && cachedPrice && now - cachedAt < CACHE_TTL_MS) {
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
      // fall through to cached value
    } finally {
      inFlightPromise = null;
    }
    return cachedPrice;
  })();

  return inFlightPromise;
}

export function useSolUsdPrice(): number | null {
  const [price, setPrice] = useState<number | null>(() => cachedPrice);

  useEffect(() => {
    let active = true;
    void fetchLiveSolUsdPrice().then((live) => {
      if (active && live && live > 0) setPrice(live);
    });
    const interval = window.setInterval(() => {
      void fetchLiveSolUsdPrice(true).then((live) => {
        if (active && live && live > 0) setPrice(live);
      });
    }, CACHE_TTL_MS);

    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, []);

  return price;
}
