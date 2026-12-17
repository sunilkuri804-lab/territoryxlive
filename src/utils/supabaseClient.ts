import { createClient, SupabaseClient } from '@supabase/supabase-js';
import {
  ADMIN_PHANTOM_WALLET,
  BASE_FLOOR_PRICE_USDT,
  PRIVY_APP_ID,
  SUPABASE_ANON_KEY,
  SUPABASE_URL,
  TOTAL_PLOT_SUPPLY,
} from '../config/constants';
import { ActivityEvent, CreatorRewardEntry, Plot } from '../types/territory';
import { formatShares, formatUsdt } from './bondingCurve';

function isConfiguredEnv(val: string, placeholderPrefix: string): boolean {
  return Boolean(val && val.trim().length > 0 && !val.startsWith(placeholderPrefix));
}

export const isSupabaseConfigured =
  isConfiguredEnv(SUPABASE_URL, 'YOUR_SUPABASE') &&
  isConfiguredEnv(SUPABASE_ANON_KEY, 'YOUR_SUPABASE') &&
  SUPABASE_URL.startsWith('http');

export const isPrivyConfigured = isConfiguredEnv(PRIVY_APP_ID, 'YOUR_PRIVY');

let cachedClient: SupabaseClient | null = null;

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
      error: 'Google login requires VITE_SUPABASE_URL & VITE_SUPABASE_ANON_KEY (with Google provider enabled).',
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

export async function upsertEmpireInSupabase(plot: Plot): Promise<void> {
  const client = getSupabaseClient();
  if (!client || !plot.claimed) return;
  try {
    await client.from('empires').upsert(
      {
        id: plot.empireId || plot.id,
        coord: plot.coord,
        empire_name: plot.empireName,
        ticker: plot.ticker,
        color: plot.color,
        logo_url: plot.logoUrl ?? null,
        creator_wallet: plot.creatorWallet || plot.ownerWallet || ADMIN_PHANTOM_WALLET,
        creator_rewards_earned: plot.creatorRewardsEarned ?? 0,
        total_supply: TOTAL_PLOT_SUPPLY,
        admin_free_shares: 0,
        pool_share_pct: 100,
        creator_kept_pct: 0,
        circulating_curve_shares: plot.circulatingCurveShares ?? 0,
        liquidity_pool_usdt: plot.liquidityPoolUsdt,
        volume_24h_usdt: plot.volume24hUsdt ?? 0,
        current_price: plot.currentPrice,
        pool_configured: true,
        is_genesis: false,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'id' }
    );
  } catch {
    // Safe fallback when Supabase table is not provisioned yet
  }
}

export async function fetchEmpiresFromSupabase(): Promise<Plot[] | null> {
  const client = getSupabaseClient();
  if (!client) return null;
  try {
    const { data, error } = await client
      .from('empires')
      .select(
        'id, coord, empire_name, ticker, color, logo_url, creator_wallet, creator_rewards_earned, total_supply, circulating_curve_shares, liquidity_pool_usdt, volume_24h_usdt, current_price, created_at, updated_at'
      )
      .order('created_at', { ascending: false });

    if (error || !Array.isArray(data)) return null;

    return data.map((row) => {
      const id = String(row.id);
      const price = Number(row.current_price || BASE_FLOOR_PRICE_USDT);
      const createdTs = row.created_at ? new Date(String(row.created_at)).getTime() : Date.now();
      const updatedTs = row.updated_at ? new Date(String(row.updated_at)).getTime() : createdTs;
      return {
        id,
        coord: String(row.coord || `$${String(row.ticker)}`),
        row: 0,
        col: 0,
        claimed: true,
        isGenesis: false,
        empireId: id,
        empireName: String(row.empire_name),
        ticker: String(row.ticker),
        color: String(row.color || '#4ade80'),
        logoUrl: row.logo_url ? String(row.logo_url) : undefined,
        ownerWallet: String(row.creator_wallet || ''),
        creatorWallet: String(row.creator_wallet || ''),
        creatorRewardsEarned: Number(row.creator_rewards_earned || 0),
        totalSupply: Number(row.total_supply || TOTAL_PLOT_SUPPLY),
        adminFreeShares: 0,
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
            high: price,
            low: BASE_FLOOR_PRICE_USDT,
            close: price,
            volumeUsdt: Number(row.liquidity_pool_usdt || 0),
            tradeSide: 'mint',
          },
        ],
        capturedCount: 1,
        poolConfigured: true,
        poolSharePct: 100,
        creatorKeptPct: 0,
        initialPriceUsdt: BASE_FLOOR_PRICE_USDT,
        createdAt: createdTs,
        lastTradedAt: updatedTs,
      };
    });
  } catch {
    return null;
  }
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
      .limit(80);
    if (error || !Array.isArray(data)) return null;

    const plotMap = new Map(plots.map((p) => [p.empireId || p.id, p]));
    const activities: ActivityEvent[] = [];
    const rewards: CreatorRewardEntry[] = [];

    for (const row of data) {
      const empireId = String(row.empire_id);
      const plot = plotMap.get(empireId);
      const ts = row.created_at ? new Date(String(row.created_at)).getTime() : Date.now();
      const tradeType = String(row.trade_type) === 'SELL' ? 'SELL' : 'BUY';
      const usdtAmount = Number(row.trade_usdt_amount || 0);
      const sharesAmount = Number(row.shares_amount || 0);
      const ticker = plot?.ticker || 'COIN';
      const empireName = plot?.empireName || empireId;
      const coord = plot?.coord || `$${ticker}`;

      activities.push({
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
      });

      rewards.push({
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
      });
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
    await client.from('creator_reward_txs').insert({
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
    });

    await client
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
  } catch {
    // Non-blocking
  }
}
