import { createClient, SupabaseClient } from '@supabase/supabase-js';
import {
  ADMIN_PHANTOM_WALLET,
  PRIVY_APP_ID,
  SUPABASE_ANON_KEY,
  SUPABASE_URL,
} from '../config/constants';
import { CreatorRewardEntry, Plot, WalletState } from '../types/territory';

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
 * Syncs Supabase Auth session (24h persistent) when VITE_SUPABASE_URL & VITE_SUPABASE_ANON_KEY
 * are configured. Returns restored user email / metadata if an active Supabase session exists.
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

export async function signInSupabaseEmailOrRecord(
  email: string,
  wallet: WalletState
): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  try {
    await client.auth.signInWithOtp({
      email,
      options: {
        data: {
          solana_wallet: wallet.address,
          privy_app_id: PRIVY_APP_ID || undefined,
        },
      },
    });
  } catch {
    // Non-blocking: local 24h persistent session remains active
  }
}

export async function signInSupabaseGoogle(): Promise<boolean> {
  const client = getSupabaseClient();
  if (!client) return false;
  try {
    const { error } = await client.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: typeof window !== 'undefined' ? window.location.origin : undefined,
      },
    });
    return !error;
  } catch {
    return false;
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

export interface SupabaseEmpireRecord {
  id: string;
  coord: string;
  empire_name: string;
  ticker: string;
  creator_wallet: string;
  creator_rewards_earned: number;
  liquidity_pool_usdt: number;
  current_price: number;
  pool_configured: boolean;
}

/**
 * Permanently persists a newly minted or updated Empire (including creator_wallet)
 * into the Supabase `empires` table when configured.
 */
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
        creator_wallet: plot.isGenesis
          ? ADMIN_PHANTOM_WALLET
          : plot.creatorWallet || plot.ownerWallet || ADMIN_PHANTOM_WALLET,
        creator_rewards_earned: plot.creatorRewardsEarned ?? 0,
        total_supply: plot.totalSupply,
        admin_free_shares: plot.adminFreeShares,
        pool_share_pct: plot.poolSharePct ?? 98,
        creator_kept_pct: plot.creatorKeptPct ?? 0,
        liquidity_pool_usdt: plot.liquidityPoolUsdt,
        current_price: plot.currentPrice,
        pool_configured: plot.poolConfigured !== false,
        is_genesis: plot.isGenesis,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'id' }
    );
  } catch {
    // Safe fallback when Supabase table is not provisioned yet
  }
}

/**
 * Seeds all 15 Genesis Empires into Supabase `empires` with creator_wallet = ADMIN_PHANTOM_WALLET.
 */
export async function seedGenesisEmpiresInSupabase(plots: Plot[]): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  const genesisRows = plots
    .filter((p) => p.claimed && p.isGenesis)
    .map((p) => ({
      id: p.empireId || p.id,
      coord: p.coord,
      empire_name: p.empireName,
      ticker: p.ticker,
      color: p.color,
      logo_url: p.logoUrl ?? null,
      creator_wallet: ADMIN_PHANTOM_WALLET,
      creator_rewards_earned: p.creatorRewardsEarned ?? 0,
      total_supply: p.totalSupply,
      admin_free_shares: p.adminFreeShares,
      pool_share_pct: p.poolSharePct ?? 98,
      creator_kept_pct: p.creatorKeptPct ?? 0,
      liquidity_pool_usdt: p.liquidityPoolUsdt,
      current_price: p.currentPrice,
      pool_configured: true,
      is_genesis: true,
    }));

  if (genesisRows.length === 0) return;
  try {
    await client.from('empires').upsert(genesisRows, {
      onConflict: 'id',
      ignoreDuplicates: true,
    });
  } catch {
    // Safe fallback
  }
}

export async function fetchEmpiresFromSupabase(): Promise<SupabaseEmpireRecord[] | null> {
  const client = getSupabaseClient();
  if (!client) return null;
  try {
    const { data, error } = await client
      .from('empires')
      .select(
        'id, coord, empire_name, ticker, creator_wallet, creator_rewards_earned, liquidity_pool_usdt, current_price, pool_configured'
      );
    if (error || !Array.isArray(data)) return null;
    return data.map((row) => ({
      id: String(row.id),
      coord: String(row.coord),
      empire_name: String(row.empire_name),
      ticker: String(row.ticker),
      creator_wallet: String(row.creator_wallet || ADMIN_PHANTOM_WALLET),
      creator_rewards_earned: Number(row.creator_rewards_earned || 0),
      liquidity_pool_usdt: Number(row.liquidity_pool_usdt || 0),
      current_price: Number(row.current_price || 0.02),
      pool_configured: Boolean(row.pool_configured),
    }));
  } catch {
    return null;
  }
}

export async function recordCreatorRewardInSupabase(
  entry: CreatorRewardEntry,
  updatedCreatorRewardsTotal: number,
  updatedLiquidityPoolUsdt: number,
  updatedCurrentPrice: number
): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  try {
    await client.from('creator_reward_txs').insert({
      id: entry.id,
      empire_id: entry.empireId,
      trade_type: entry.tradeType,
      trade_usdt_amount: entry.tradeUsdtAmount,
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
        updated_at: new Date().toISOString(),
      })
      .eq('id', entry.empireId);
  } catch {
    // Non-blocking local persistence remains intact
  }
}
