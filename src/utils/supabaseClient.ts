import { createClient, RealtimeChannel, SupabaseClient } from '@supabase/supabase-js';
import {
  ADMIN_PHANTOM_WALLET,
  BASE_FLOOR_PRICE_USDT,
  BONDING_CURVE_CAP_SHARES,
  PRIVY_APP_ID,
  SUPABASE_ANON_KEY,
  SUPABASE_URL,
  TOTAL_PLOT_SUPPLY,
} from '../config/constants';
import { ActivityEvent, CreatorRewardEntry, Plot, PricePoint } from '../types/territory';
import {
  formatShares,
  formatUsdt,
  getEffectiveSlope,
  priceAtCurveShares,
} from './bondingCurve';
import { createSeededEmpires, parseFieldCoord } from './initialState';

function isConfiguredEnv(val: string, placeholderPrefix: string): boolean {
  return Boolean(val && val.trim().length > 0 && !val.startsWith(placeholderPrefix));
}

export const isSupabaseConfigured =
  isConfiguredEnv(SUPABASE_URL, 'YOUR_SUPABASE') &&
  isConfiguredEnv(SUPABASE_ANON_KEY, 'YOUR_SUPABASE') &&
  SUPABASE_URL.startsWith('http');

export const isPrivyConfigured = isConfiguredEnv(PRIVY_APP_ID, 'YOUR_PRIVY');

let cachedClient: SupabaseClient | null = null;
let seedingInFlight: Promise<void> | null = null;

export function getSupabaseClient(): SupabaseClient | null {
  if (!isSupabaseConfigured) return null;
  if (!cachedClient) {
    cachedClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    });
  }
  return cachedClient;
}

/**
 * Restores 24h persistent Supabase Auth session when configured.
 */
export async function restoreSupabaseSession(): Promise<{
  email?: string;
  displayName?: string;
  authMethod?: 'email' | 'google';
} | null> {
  const client = getSupabaseClient();
  if (!client) return null;
  try {
    const { data } = await client.auth.getSession();
    const user = data.session?.user;
    if (!user) return null;
    const provider = user.app_metadata?.provider === 'google' ? 'google' : 'email';
    return {
      email: user.email ?? undefined,
      displayName:
        (user.user_metadata?.full_name as string | undefined) ||
        user.email?.split('@')[0] ||
        'Trader',
      authMethod: provider,
    };
  } catch {
    return null;
  }
}

export async function sendSupabaseEmailOtp(
  email: string
): Promise<{ ok: boolean; error?: string }> {
  const client = getSupabaseClient();
  if (!client) {
    return {
      ok: false,
      error: 'Supabase Auth is not configured in environment variables.',
    };
  }
  try {
    const { error } = await client.auth.signInWithOtp({
      email,
      options: {
        shouldCreateUser: true,
        data: {
          privy_app_id: PRIVY_APP_ID || undefined,
        },
      },
    });
    if (error) {
      return { ok: false, error: error.message };
    }
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to send verification code.',
    };
  }
}

export async function verifySupabaseEmailOtp(
  email: string,
  token: string
): Promise<{ ok: boolean; error?: string }> {
  const client = getSupabaseClient();
  if (!client) {
    return { ok: false, error: 'Supabase Auth is not configured.' };
  }
  try {
    const { error } = await client.auth.verifyOtp({
      email,
      token: token.trim(),
      type: 'email',
    });
    if (error) {
      return { ok: false, error: error.message };
    }
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Invalid verification code.',
    };
  }
}

export async function signInSupabaseGoogle(): Promise<{ ok: boolean; error?: string }> {
  const client = getSupabaseClient();
  if (!client) {
    return {
      ok: false,
      error:
        'Google login requires VITE_SUPABASE_URL & VITE_SUPABASE_ANON_KEY (with Google provider enabled).',
    };
  }
  try {
    const { error } = await client.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: typeof window !== 'undefined' ? window.location.origin : undefined,
      },
    });
    if (error) return { ok: false, error: error.message };
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Google OAuth failed.',
    };
  }
}

export async function signOutSupabase(): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  try {
    await client.auth.signOut();
  } catch {
    // ignore
  }
}

const EMPIRES_SELECT_COLUMNS =
  'id, coord, empire_name, ticker, color, logo_url, creator_wallet, creator_rewards_earned, total_supply, admin_free_shares, pool_share_pct, creator_kept_pct, circulating_curve_shares, liquidity_pool_usdt, volume_24h_usdt, current_price, pool_configured, is_genesis, created_at, updated_at';

export function mapSupabaseRowToPlot(row: Record<string, unknown>): Plot {
  const id = String(row.id);
  const ticker = String(row.ticker || 'EMPIRE');
  const coord = String(row.coord || `$${ticker}`);
  const parsedCoord = parseFieldCoord(coord);
  const price = Number(row.current_price || BASE_FLOOR_PRICE_USDT);
  const createdTs = row.created_at
    ? new Date(String(row.created_at)).getTime()
    : Date.now();
  const updatedTs = row.updated_at
    ? new Date(String(row.updated_at)).getTime()
    : createdTs;
  const adminFreeShares = Number(row.admin_free_shares ?? 0);
  const poolSharePct =
    row.pool_share_pct != null
      ? Number(row.pool_share_pct)
      : adminFreeShares > 0
        ? 80
        : 100;
  const creatorKeptPct =
    row.creator_kept_pct != null
      ? Number(row.creator_kept_pct)
      : adminFreeShares > 0
        ? 20
        : 0;

  return {
    id,
    coord,
    row: parsedCoord?.row ?? 0,
    col: parsedCoord?.col ?? 0,
    claimed: true,
    isGenesis: Boolean(row.is_genesis),
    empireId: id,
    empireName: String(row.empire_name || ticker),
    ticker,
    color: String(row.color || '#4ade80'),
    logoUrl: row.logo_url ? String(row.logo_url) : undefined,
    ownerWallet: String(row.creator_wallet || ADMIN_PHANTOM_WALLET),
    creatorWallet: String(row.creator_wallet || ADMIN_PHANTOM_WALLET),
    creatorRewardsEarned: Number(row.creator_rewards_earned || 0),
    totalSupply: Number(row.total_supply || TOTAL_PLOT_SUPPLY),
    adminFreeShares,
    circulatingCurveShares: Number(row.circulating_curve_shares || 0),
    currentPrice: price,
    liquidityPoolUsdt: Number(row.liquidity_pool_usdt || 0),
    volume24hUsdt: Number(row.volume_24h_usdt || 0),
    priceHistory: [
      {
        timestamp: createdTs,
        price: BASE_FLOOR_PRICE_USDT,
        label: 'Launch',
        open: BASE_FLOOR_PRICE_USDT,
        high: Math.max(BASE_FLOOR_PRICE_USDT, price),
        low: BASE_FLOOR_PRICE_USDT,
        close: price,
        volumeUsdt: Number(row.liquidity_pool_usdt || 0),
        tradeSide: 'mint',
      },
    ],
    capturedCount: 1,
    poolConfigured: row.pool_configured !== false,
    poolSharePct,
    creatorKeptPct,
    initialPriceUsdt: BASE_FLOOR_PRICE_USDT,
    createdAt: createdTs,
    lastTradedAt: updatedTs,
  };
}

export function buildPriceHistoryFromTrades(
  plot: Plot,
  activities: ActivityEvent[]
): PricePoint[] {
  const targetId = plot.empireId || plot.id;
  const matching = activities
    .filter(
      (act) =>
        (act.type === 'BUY' || act.type === 'SELL') &&
        (act.empireId === targetId ||
          (act.ticker === plot.ticker && act.coord === plot.coord))
    )
    .slice()
    .sort((a, b) => a.timestamp - b.timestamp);

  if (matching.length === 0) {
    return plot.priceHistory;
  }

  const baseFloor =
    plot.initialPriceUsdt && plot.initialPriceUsdt > 0
      ? plot.initialPriceUsdt
      : BASE_FLOOR_PRICE_USDT;
  const slope = getEffectiveSlope(baseFloor, BONDING_CURVE_CAP_SHARES);
  const startTs = Math.min(plot.createdAt ?? matching[0].timestamp, matching[0].timestamp) - 1000;
  const points: PricePoint[] = [
    {
      timestamp: startTs,
      price: baseFloor,
      label: 'Launch',
      open: baseFloor,
      high: baseFloor,
      low: baseFloor,
      close: baseFloor,
      volumeUsdt: 0,
      tradeSide: 'mint',
    },
  ];

  let runningCurveShares = 0;
  let prevPrice = baseFloor;

  for (const act of matching.slice(-47)) {
    const delta = act.sharesAmount ?? 0;
    runningCurveShares =
      act.type === 'BUY'
        ? runningCurveShares + delta
        : Math.max(0, runningCurveShares - delta);
    const nextPrice = Number(priceAtCurveShares(runningCurveShares, baseFloor, slope).toFixed(8));
    const d = new Date(act.timestamp);
    const label = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    const wickPad = Math.max(1e-8, baseFloor * 0.02);
    points.push({
      timestamp: act.timestamp,
      price: nextPrice,
      label,
      open: prevPrice,
      high: Number((Math.max(prevPrice, nextPrice) + wickPad).toFixed(8)),
      low: Number(Math.max(baseFloor, Math.min(prevPrice, nextPrice) - wickPad * 0.5).toFixed(8)),
      close: nextPrice,
      volumeUsdt: Number((act.usdtAmount || 0).toFixed(2)),
      tradeSide: act.type === 'SELL' ? 'sell' : 'buy',
    });
    prevPrice = nextPrice;
  }

  return points;
}

function serializePlotForSupabase(plot: Plot) {
  return {
    id: plot.empireId || plot.id,
    coord: plot.coord,
    empire_name: plot.empireName,
    ticker: plot.ticker,
    color: plot.color,
    logo_url: plot.logoUrl ?? null,
    creator_wallet: plot.creatorWallet || plot.ownerWallet || ADMIN_PHANTOM_WALLET,
    creator_rewards_earned: plot.creatorRewardsEarned ?? 0,
    total_supply: plot.totalSupply || TOTAL_PLOT_SUPPLY,
    admin_free_shares: plot.adminFreeShares ?? 0,
    pool_share_pct: plot.poolSharePct ?? (plot.adminFreeShares > 0 ? 80 : 100),
    creator_kept_pct: plot.creatorKeptPct ?? (plot.adminFreeShares > 0 ? 20 : 0),
    circulating_curve_shares: plot.circulatingCurveShares ?? 0,
    liquidity_pool_usdt: plot.liquidityPoolUsdt ?? 0,
    volume_24h_usdt: plot.volume24hUsdt ?? 0,
    current_price: plot.currentPrice ?? BASE_FLOOR_PRICE_USDT,
    pool_configured: plot.poolConfigured !== false,
    is_genesis: Boolean(plot.isGenesis),
    updated_at: new Date(plot.lastTradedAt || Date.now()).toISOString(),
  };
}

export async function upsertEmpireInSupabase(plot: Plot): Promise<boolean> {
  const client = getSupabaseClient();
  if (!client || !plot.claimed) return false;
  try {
    const { error } = await client
      .from('empires')
      .upsert(serializePlotForSupabase(plot), { onConflict: 'id' });
    if (error) {
      console.warn('Supabase empires upsert warning:', error.message);
      return false;
    }
    return true;
  } catch (err) {
    console.warn('Supabase empires upsert failed:', err);
    return false;
  }
}

export async function fetchEmpiresFromSupabase(): Promise<Plot[] | null> {
  const client = getSupabaseClient();
  if (!client) return null;
  try {
    const { data, error } = await client
      .from('empires')
      .select(EMPIRES_SELECT_COLUMNS)
      .order('created_at', { ascending: false });

    if (error || !Array.isArray(data)) {
      if (error) {
        console.warn('Supabase empires fetch warning:', error.message);
      }
      return null;
    }

    return data.map((row) => mapSupabaseRowToPlot(row as Record<string, unknown>));
  } catch (err) {
    console.warn('Supabase empires fetch error:', err);
    return null;
  }
}

/**
 * Fetches live Empires from Supabase `empires` table.
 * If the table has fewer than 15 rows, automatically seeds any missing entries from
 * the 15 initial tradeable Empires (1B supply, 20% Admin shares -> VITE_ADMIN_WALLET, $0.00 pool USDT).
 */
export async function ensureSeededEmpiresInSupabase(): Promise<Plot[] | null> {
  const client = getSupabaseClient();
  if (!client) return null;

  const existing = await fetchEmpiresFromSupabase();
  if (!existing) return null;
  if (existing.length >= 15) return existing;

  if (!seedingInFlight) {
    seedingInFlight = (async () => {
      try {
        const existingIds = new Set(existing.map((e) => e.id));
        const existingCoords = new Set(existing.map((e) => e.coord));
        const missingSeeded = createSeededEmpires(ADMIN_PHANTOM_WALLET)
          .filter((p) => !existingIds.has(p.id) && !existingCoords.has(p.coord))
          .map((p) => ({
            ...serializePlotForSupabase(p),
            created_at: new Date(p.createdAt || Date.now()).toISOString(),
          }));

        if (missingSeeded.length > 0) {
          const { error } = await client
            .from('empires')
            .upsert(missingSeeded, { onConflict: 'id', ignoreDuplicates: true });
          if (error) {
            console.warn('Supabase initial seed warning:', error.message);
          }
        }
      } catch (err) {
        console.warn('Supabase initial seed failed:', err);
      } finally {
        seedingInFlight = null;
      }
    })();
  }

  await seedingInFlight;
  const afterSeed = await fetchEmpiresFromSupabase();
  return afterSeed && afterSeed.length > 0 ? afterSeed : createSeededEmpires(ADMIN_PHANTOM_WALLET);
}

export function mapTradeRowToActivityAndReward(
  row: Record<string, unknown>,
  plotMap: Map<string, Plot>
): { activity: ActivityEvent; reward: CreatorRewardEntry } {
  const empireId = String(row.empire_id);
  const plot = plotMap.get(empireId);
  const ts = row.created_at ? new Date(String(row.created_at)).getTime() : Date.now();
  const tradeType = String(row.trade_type) === 'SELL' ? 'SELL' : 'BUY';
  const usdtAmount = Number(row.trade_usdt_amount || 0);
  const sharesAmount = Number(row.shares_amount || 0);
  const ticker = plot?.ticker || 'EMPIRE';
  const empireName = plot?.empireName || empireId;
  const coord = plot?.coord || `$${ticker}`;

  const activity: ActivityEvent = {
    id: String(row.id),
    type: tradeType,
    timestamp: ts,
    empireId,
    coord,
    empireName,
    ticker,
    color: plot?.color || '#4ade80',
    usdtAmount,
    sharesAmount,
    adminFeeUsdt: Number(row.admin_fee_usdt || 0),
    creatorRewardUsdt: Number(row.creator_reward_usdt || 0),
    poolUsdt: Number(row.pool_usdt || 0),
    creatorWallet: String(row.creator_wallet || ''),
    actorWallet: String(row.trader_wallet || ''),
    txSignature: String(row.tx_signature || ''),
    onChainSubmitted: Boolean(row.on_chain_submitted),
    summary:
      tradeType === 'BUY'
        ? `Bought ${formatShares(sharesAmount)} $${ticker} for ${formatUsdt(usdtAmount)}`
        : `Sold ${formatShares(sharesAmount)} $${ticker} for ${formatUsdt(usdtAmount)}`,
  };

  const reward: CreatorRewardEntry = {
    id: String(row.id),
    timestamp: ts,
    empireId,
    empireName,
    ticker,
    coord,
    tradeType,
    tradeUsdtAmount: usdtAmount,
    rewardUsdt: Number(row.creator_reward_usdt || 0),
    adminFeeUsdt: Number(row.admin_fee_usdt || 0),
    poolUsdt: Number(row.pool_usdt || 0),
    creatorWallet: String(row.creator_wallet || ''),
    traderWallet: String(row.trader_wallet || ''),
    txSignature: String(row.tx_signature || ''),
    onChainSubmitted: Boolean(row.on_chain_submitted),
  };

  return { activity, reward };
}

export async function fetchTradeActivitiesFromSupabase(
  plots: Plot[]
): Promise<{ activities: ActivityEvent[]; rewards: CreatorRewardEntry[] } | null> {
  const client = getSupabaseClient();
  if (!client) return null;
  try {
    const { data, error } = await client
      .from('creator_reward_txs')
      .select(
        'id, empire_id, trade_type, trade_usdt_amount, shares_amount, admin_fee_usdt, creator_reward_usdt, pool_usdt, creator_wallet, trader_wallet, tx_signature, on_chain_submitted, created_at'
      )
      .order('created_at', { ascending: false })
      .limit(100);
    if (error || !Array.isArray(data)) return null;

    const plotMap = new Map(plots.map((p) => [p.empireId || p.id, p]));
    const activities: ActivityEvent[] = [];
    const rewards: CreatorRewardEntry[] = [];

    for (const row of data) {
      const mapped = mapTradeRowToActivityAndReward(row as Record<string, unknown>, plotMap);
      activities.push(mapped.activity);
      rewards.push(mapped.reward);
    }

    return { activities, rewards };
  } catch {
    return null;
  }
}

export async function recordCreatorRewardInSupabase(
  entry: CreatorRewardEntry,
  updatedCreatorRewardsTotal: number,
  updatedLiquidityPoolUsdt: number,
  updatedCurrentPrice: number,
  sharesAmount = 0,
  updatedCurveShares = 0,
  updatedVolume24h = 0
): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  try {
    const { error: txErr } = await client.from('creator_reward_txs').upsert(
      {
        id: entry.id,
        empire_id: entry.empireId,
        trade_type: entry.tradeType,
        trade_usdt_amount: entry.tradeUsdtAmount,
        shares_amount: sharesAmount,
        admin_fee_usdt: entry.adminFeeUsdt,
        creator_reward_usdt: entry.rewardUsdt,
        pool_usdt: entry.poolUsdt,
        creator_wallet: entry.creatorWallet,
        trader_wallet: entry.traderWallet,
        tx_signature: entry.txSignature,
        on_chain_submitted: Boolean(entry.onChainSubmitted),
      },
      { onConflict: 'id' }
    );
    if (txErr) {
      console.warn('Supabase trade insert warning:', txErr.message);
    }

    const { error: empErr } = await client
      .from('empires')
      .update({
        creator_rewards_earned: updatedCreatorRewardsTotal,
        liquidity_pool_usdt: updatedLiquidityPoolUsdt,
        current_price: updatedCurrentPrice,
        circulating_curve_shares: updatedCurveShares,
        volume_24h_usdt: updatedVolume24h,
        updated_at: new Date().toISOString(),
      })
      .eq('id', entry.empireId);
    if (empErr) {
      console.warn('Supabase empire update warning:', empErr.message);
    }
  } catch (err) {
    console.warn('Supabase trade sync failed:', err);
  }
}

export function subscribeToSupabaseLiveSync(callbacks: {
  onEmpireUpsert: (plot: Plot) => void;
  onEmpireDelete: (empireId: string) => void;
  onNewTradeRow: (row: Record<string, unknown>) => void;
}): () => void {
  const client = getSupabaseClient();
  if (!client) return () => {};

  const channel: RealtimeChannel = client
    .channel('territoryx-live-arena')
    .on(
      'postgres_changes',
      { event: 'INSERT', schema: 'public', table: 'empires' },
      (payload) => {
        if (payload.new) {
          callbacks.onEmpireUpsert(
            mapSupabaseRowToPlot(payload.new as Record<string, unknown>)
          );
        }
      }
    )
    .on(
      'postgres_changes',
      { event: 'UPDATE', schema: 'public', table: 'empires' },
      (payload) => {
        if (payload.new) {
          callbacks.onEmpireUpsert(
            mapSupabaseRowToPlot(payload.new as Record<string, unknown>)
          );
        }
      }
    )
    .on(
      'postgres_changes',
      { event: 'DELETE', schema: 'public', table: 'empires' },
      (payload) => {
        const oldRow = payload.old as Record<string, unknown> | undefined;
        if (oldRow?.id) {
          callbacks.onEmpireDelete(String(oldRow.id));
        }
      }
    )
    .on(
      'postgres_changes',
      { event: 'INSERT', schema: 'public', table: 'creator_reward_txs' },
      (payload) => {
        if (payload.new) {
          callbacks.onNewTradeRow(payload.new as Record<string, unknown>);
        }
      }
    )
    .subscribe();

  return () => {
    void client.removeChannel(channel);
  };
}
