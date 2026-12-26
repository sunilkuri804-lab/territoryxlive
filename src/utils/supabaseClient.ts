import { createClient, RealtimeChannel, SupabaseClient } from '@supabase/supabase-js';
import {
  ADMIN_EMAIL,
  ADMIN_INITIAL_SHARES,
  BASE_FLOOR_PRICE_USDT,
  BONDING_CURVE_CAP_SHARES,
  getAdminWallet,
  isLegacyPurgedWallet,
  OFFICIAL_ADMIN_WALLET,
  PRIVY_APP_ID,
  setActiveAdminWallet,
  SUPABASE_ANON_KEY,
  SUPABASE_URL,
  TOTAL_PLOT_SUPPLY,
} from '../config/constants';
import {
  ActivityEvent,
  AdminPayoutEntry,
  CreatorRewardEntry,
  EmpireComment,
  Plot,
  PricePoint,
  SupabaseUserHolding,
  UserHolding,
} from '../types/territory';
import {
  formatShares,
  formatUsdt,
  getEffectiveSlope,
  priceAtCurveShares,
} from './bondingCurve';
import {
  ADMIN_ALLOCATED_SHARES,
  coordFromPlotIndex,
  createSeededEmpires,
  parseFieldCoord,
} from './initialState';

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
        queryParams: {
          prompt: 'select_account',
        },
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

const EMPIRES_BASE_COLUMNS =
  'id, coord, empire_name, ticker, color, logo_url, creator_wallet, creator_rewards_earned, total_supply, admin_free_shares, pool_share_pct, creator_kept_pct, circulating_curve_shares, liquidity_pool_usdt, volume_24h_usdt, current_price, pool_configured, is_genesis, created_at, updated_at';

const EMPIRES_SELECT_COLUMNS = `${EMPIRES_BASE_COLUMNS}, plot_index, war_boost_until`;

export function mapSupabaseRowToPlot(row: Record<string, unknown>): Plot {
  const id = String(row.id);
  const ticker = String(row.ticker || 'EMPIRE');
  const rawCoord = String(row.coord || `$${ticker}`);
  const parsedFromCoord = parseFieldCoord(rawCoord);
  const hasNumericPlotIndex =
    row.plot_index !== null &&
    row.plot_index !== undefined &&
    Number.isFinite(Number(row.plot_index));
  const rawPlotIndex = hasNumericPlotIndex ? Number(row.plot_index) : undefined;
  const fromIndex =
    rawPlotIndex !== undefined && rawPlotIndex >= 0 && rawPlotIndex < 100
      ? coordFromPlotIndex(rawPlotIndex)
      : null;

  const coord = parsedFromCoord ? rawCoord.trim().toUpperCase() : fromIndex?.coord ?? rawCoord;
  const finalRow = parsedFromCoord?.row ?? fromIndex?.row ?? 0;
  const finalCol = parsedFromCoord?.col ?? fromIndex?.col ?? 0;
  const plotIndex =
    rawPlotIndex !== undefined && rawPlotIndex >= 0 && rawPlotIndex < 100
      ? rawPlotIndex
      : parsedFromCoord
        ? parsedFromCoord.row * 10 + parsedFromCoord.col
        : undefined;

  const price = Number(row.current_price || BASE_FLOOR_PRICE_USDT);
  const createdTs = row.created_at
    ? new Date(String(row.created_at)).getTime()
    : Date.now();
  const updatedTs = row.updated_at
    ? new Date(String(row.updated_at)).getTime()
    : createdTs;
  const adminFreeShares = Number(row.admin_free_shares ?? ADMIN_INITIAL_SHARES);
  const poolSharePct = Number(row.pool_share_pct ?? 98);
  const creatorKeptPct = Number(row.creator_kept_pct ?? 2);

  return {
    id,
    coord,
    plotIndex,
    row: finalRow,
    col: finalCol,
    claimed: true,
    isGenesis: Boolean(row.is_genesis),
    empireId: id,
    empireName: String(row.empire_name || ticker),
    ticker,
    color: String(row.color || '#4ade80'),
    logoUrl: row.logo_url ? String(row.logo_url) : undefined,
    ownerWallet: (() => {
      const rawCreator = String(row.creator_wallet || '');
      return isLegacyPurgedWallet(rawCreator) || !rawCreator ? getAdminWallet() || '' : rawCreator;
    })(),
    creatorWallet: (() => {
      const rawCreator = String(row.creator_wallet || '');
      return isLegacyPurgedWallet(rawCreator) || !rawCreator ? getAdminWallet() || '' : rawCreator;
    })(),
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
    warBoostUntil:
      row.war_boost_until != null && Number(row.war_boost_until) > 0
        ? Number(row.war_boost_until)
        : undefined,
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

function serializePlotForSupabase(
  plot: Plot,
  includePlotIndex = true,
  includeWarBoost = true
) {
  const parsed = parseFieldCoord(plot.coord);
  const derivedIndex =
    plot.plotIndex !== undefined
      ? plot.plotIndex
      : parsed
        ? parsed.row * 10 + parsed.col
        : plot.row * 10 + plot.col;

  const base: Record<string, unknown> = {
    id: plot.empireId || plot.id,
    coord: plot.coord,
    empire_name: plot.empireName,
    ticker: plot.ticker,
    color: plot.color,
    logo_url: plot.logoUrl ?? null,
    creator_wallet: plot.creatorWallet || plot.ownerWallet || getAdminWallet() || '',
    creator_rewards_earned: plot.creatorRewardsEarned ?? 0,
    total_supply: plot.totalSupply || TOTAL_PLOT_SUPPLY,
    admin_free_shares: plot.adminFreeShares ?? ADMIN_INITIAL_SHARES,
    pool_share_pct: plot.poolSharePct ?? 98,
    creator_kept_pct: plot.creatorKeptPct ?? 2,
    circulating_curve_shares: plot.circulatingCurveShares ?? 0,
    liquidity_pool_usdt: plot.liquidityPoolUsdt ?? 0,
    volume_24h_usdt: plot.volume24hUsdt ?? 0,
    current_price: plot.currentPrice ?? BASE_FLOOR_PRICE_USDT,
    pool_configured: plot.poolConfigured !== false,
    is_genesis: Boolean(plot.isGenesis),
    updated_at: new Date(plot.lastTradedAt || Date.now()).toISOString(),
  };

  if (includePlotIndex) {
    base.plot_index = derivedIndex;
  }
  if (includeWarBoost && plot.warBoostUntil) {
    base.war_boost_until = plot.warBoostUntil;
  }
  return base;
}

export async function upsertEmpireInSupabase(plot: Plot): Promise<boolean> {
  const client = getSupabaseClient();
  if (!client || !plot.claimed) return false;
  try {
    const { error } = await client
      .from('empires')
      .upsert(serializePlotForSupabase(plot, true, true), { onConflict: 'id' });
    if (error) {
      if (error.message.includes('plot_index') || error.message.includes('war_boost_until')) {
        const retry = await client
          .from('empires')
          .upsert(serializePlotForSupabase(plot, !error.message.includes('plot_index'), !error.message.includes('war_boost_until')), {
            onConflict: 'id',
          });
        if (!retry.error) return true;
        const retryBase = await client
          .from('empires')
          .upsert(serializePlotForSupabase(plot, false, false), { onConflict: 'id' });
        if (!retryBase.error) return true;
        console.warn('Supabase empires upsert warning:', retryBase.error.message);
        return false;
      }
      console.warn('Supabase empires upsert warning:', error.message);
      return false;
    }
    return true;
  } catch (err) {
    console.warn('Supabase empires upsert failed:', err);
    return false;
  }
}

export async function updateEmpireWarBoostInSupabase(
  empireId: string,
  warBoostUntilMs: number,
  updatedCreatorRewardsEarned?: number
): Promise<boolean> {
  const client = getSupabaseClient();
  if (!client || !empireId) return false;
  try {
    const payload: Record<string, unknown> = {
      war_boost_until: Math.floor(warBoostUntilMs),
      updated_at: new Date().toISOString(),
    };
    if (typeof updatedCreatorRewardsEarned === 'number' && Number.isFinite(updatedCreatorRewardsEarned)) {
      payload.creator_rewards_earned = Number(updatedCreatorRewardsEarned.toFixed(6));
    }
    let { error } = await client.from('empires').update(payload).eq('id', empireId);
    if (error && error.message.includes('war_boost_until') && payload.creator_rewards_earned !== undefined) {
      const retry = await client
        .from('empires')
        .update({
          creator_rewards_earned: payload.creator_rewards_earned,
          updated_at: payload.updated_at,
        })
        .eq('id', empireId);
      error = retry.error;
    }
    if (error) {
      console.warn('Supabase war_boost_until update warning:', error.message);
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export async function fetchEmpiresFromSupabase(): Promise<Plot[] | null> {
  const client = getSupabaseClient();
  if (!client) return null;
  try {
    let { data, error } = await client
      .from('empires')
      .select(EMPIRES_SELECT_COLUMNS)
      .order('created_at', { ascending: false });

    if (error && (error.message.includes('plot_index') || error.message.includes('war_boost_until'))) {
      const fallback = await client
        .from('empires')
        .select(EMPIRES_BASE_COLUMNS)
        .order('created_at', { ascending: false });
      data = fallback.data as typeof data;
      error = fallback.error;
    }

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
 * Always returns the single strict OFFICIAL_ADMIN_WALLET (`Ux5pVkJVC5LV6Xqk48j7F8Siu8kJ3ymbT7hto9PDJAs`).
 */
export async function fetchAdminWalletFromSupabase(): Promise<string> {
  setActiveAdminWallet(OFFICIAL_ADMIN_WALLET);
  return OFFICIAL_ADMIN_WALLET;
}

/**
 * Registers OFFICIAL_ADMIN_WALLET in Supabase `platform_config`, removes stale zero-cost
 * share grants from non-admin wallets so regular users start at 0 shares until they buy,
 * and purges any remaining legacy FC5E/9XEc creator_wallet entries.
 */
export async function saveAdminWalletToSupabase(adminAddress: string): Promise<void> {
  const normalized = (adminAddress || '').trim();
  if (normalized !== OFFICIAL_ADMIN_WALLET) return;
  setActiveAdminWallet(OFFICIAL_ADMIN_WALLET);
  const client = getSupabaseClient();
  if (!client) return;
  const nowIso = new Date().toISOString();

  // 1. Upsert platform_config.admin_wallet strictly to OFFICIAL_ADMIN_WALLET
  try {
    await client.from('platform_config').upsert(
      {
        key: 'admin_wallet',
        value: OFFICIAL_ADMIN_WALLET,
        updated_at: nowIso,
      },
      { onConflict: 'key' }
    );
  } catch {
    // non-fatal if table does not exist yet
  }

  // 2. Purge stale/duplicate zero-cost share holdings from non-admin accounts
  // so regular users strictly start with 0 shares until they buy.
  try {
    await client
      .from('user_holdings')
      .delete()
      .neq('wallet_address', OFFICIAL_ADMIN_WALLET)
      .lte('total_invested_usdt', 0);
  } catch {
    // non-fatal
  }

  // 3. Overwrite any legacy FC5E/9XEc creator_wallet on existing Empire records
  try {
    await client
      .from('empires')
      .update({
        creator_wallet: OFFICIAL_ADMIN_WALLET,
        updated_at: nowIso,
      })
      .or(
        'creator_wallet.eq.FC5EpkBBoS85atoLLERYoTZFEP7ofk9PuwceCc1s1kQ5,creator_wallet.eq.9XEcqn4CfftDGx3DJLdHgPc7KoF9YPUgeQvHaBztCEt2'
      );
  } catch {
    // non-fatal
  }
}

/**
 * Allocates the deployed smart contract's 2% (20,000,000 shares) Admin share holding
 * STRICTLY to OFFICIAL_ADMIN_WALLET (`Ux5pVkJVC5LV6Xqk48j7F8Siu8kJ3ymbT7hto9PDJAs`).
 */
export async function ensureAdmin2PercentHoldingInSupabase(
  empireId: string,
  ignoreDuplicates = true,
  _targetAdminWallet?: string
): Promise<void> {
  const client = getSupabaseClient();
  if (!client || !empireId) return;
  try {
    await client.from('user_holdings').upsert(
      {
        id: `${OFFICIAL_ADMIN_WALLET}:${empireId}`,
        empire_id: empireId,
        wallet_address: OFFICIAL_ADMIN_WALLET,
        user_email: ADMIN_EMAIL,
        shares: ADMIN_ALLOCATED_SHARES,
        avg_entry_price: BASE_FLOOR_PRICE_USDT,
        total_invested_usdt: 0,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'id', ignoreDuplicates }
    );
  } catch {
    // non-fatal
  }
}

/**
 * Fetches live Empires from Supabase `empires` table.
 * If the table has fewer than 15 rows, automatically seeds any missing entries from
 * the 15 initial tradeable Empires (1B shares: 98% locked pool / 2% Admin).
 */
export async function ensureSeededEmpiresInSupabase(): Promise<Plot[] | null> {
  const client = getSupabaseClient();
  if (!client) return null;

  const existing = await fetchEmpiresFromSupabase();
  if (!existing) return null;

  if (existing.length < 15) {
    if (!seedingInFlight) {
      seedingInFlight = (async () => {
        try {
          const existingIds = new Set(existing.map((e) => e.id));
          const existingCoords = new Set(existing.map((e) => e.coord));
          const seededList = createSeededEmpires(getAdminWallet());
          const missingSeeded = seededList.filter(
            (p) => !existingIds.has(p.id) && !existingCoords.has(p.coord)
          );

          if (missingSeeded.length > 0) {
            const payloadWithIdx = missingSeeded.map((p) => ({
              ...serializePlotForSupabase(p, true),
              created_at: new Date(p.createdAt || Date.now()).toISOString(),
            }));
            const { error } = await client
              .from('empires')
              .upsert(payloadWithIdx, { onConflict: 'id', ignoreDuplicates: true });
            if (error && error.message.includes('plot_index')) {
              const payloadBase = missingSeeded.map((p) => ({
                ...serializePlotForSupabase(p, false),
                created_at: new Date(p.createdAt || Date.now()).toISOString(),
              }));
              await client
                .from('empires')
                .upsert(payloadBase, { onConflict: 'id', ignoreDuplicates: true });
            } else if (error) {
              console.warn('Supabase initial seed warning:', error.message);
            }
          }

          // Deployed Anchor contract allocates 2% (20M shares) to Admin's in-app Privy wallet and locks 98% (980M) in pool PDA.
        } catch (err) {
          console.warn('Supabase initial seed failed:', err);
        } finally {
          seedingInFlight = null;
        }
      })();
    }

    await seedingInFlight;
    const afterSeed = await fetchEmpiresFromSupabase();
    return afterSeed && afterSeed.length > 0 ? afterSeed : existing;
  }

  return existing;
}

function mapSupabaseHoldingRow(row: Record<string, unknown>): SupabaseUserHolding {
  return {
    id: String(row.id),
    empireId: String(row.empire_id),
    walletAddress: String(row.wallet_address),
    userEmail: row.user_email ? String(row.user_email) : undefined,
    shares: Number(row.shares || 0),
    avgEntryPrice: Number(row.avg_entry_price || BASE_FLOOR_PRICE_USDT),
    totalInvestedUsdt: Number(row.total_invested_usdt || 0),
    updatedAt: row.updated_at ? new Date(String(row.updated_at)).getTime() : Date.now(),
  };
}

export async function fetchUserHoldingsFromSupabase(
  walletAddress: string
): Promise<Record<string, UserHolding> | null> {
  const client = getSupabaseClient();
  if (!client || !walletAddress) return null;
  const isOfficialAdmin = walletAddress.trim() === OFFICIAL_ADMIN_WALLET;
  try {
    const { data, error } = await client
      .from('user_holdings')
      .select('id, empire_id, wallet_address, user_email, shares, avg_entry_price, total_invested_usdt, updated_at')
      .eq('wallet_address', walletAddress)
      .order('updated_at', { ascending: false });

    if (error || !Array.isArray(data)) {
      if (error) console.warn('Supabase user_holdings fetch warning:', error.message);
      return null;
    }

    const mapped: Record<string, UserHolding> = {};
    const staleIdsToDelete: string[] = [];

    for (const raw of data) {
      const h = mapSupabaseHoldingRow(raw as Record<string, unknown>);
      // Remove duplicate rows for the same empire (keeping the newest row).
      if (mapped[h.empireId]) {
        if (h.id) staleIdsToDelete.push(h.id);
        continue;
      }
      // For non-admin accounts, exclude and remove stale zero-cost share grants
      // so regular users start with 0 shares until they actually buy.
      if (!isOfficialAdmin && h.totalInvestedUsdt <= 0) {
        if (h.id) staleIdsToDelete.push(h.id);
        continue;
      }
      if (h.shares > 0.0001) {
        mapped[h.empireId] = {
          plotId: h.empireId,
          shares: h.shares,
          avgEntryPrice: h.avgEntryPrice,
          totalInvestedUsdt: h.totalInvestedUsdt,
        };
      }
    }

    if (staleIdsToDelete.length > 0) {
      try {
        await client.from('user_holdings').delete().in('id', staleIdsToDelete);
      } catch {
        // non-fatal cleanup error
      }
    }

    return mapped;
  } catch (err) {
    console.warn('Supabase user_holdings fetch error:', err);
    return null;
  }
}

export async function fetchAdminVaultHoldingsFromSupabase(
  _targetAdminWallet?: string
): Promise<SupabaseUserHolding[]> {
  const client = getSupabaseClient();
  if (!client) return [];
  try {
    const { data, error } = await client
      .from('user_holdings')
      .select('id, empire_id, wallet_address, user_email, shares, avg_entry_price, total_invested_usdt, updated_at')
      .eq('wallet_address', OFFICIAL_ADMIN_WALLET)
      .order('updated_at', { ascending: false });

    if (error || !Array.isArray(data)) {
      if (error) console.warn('Supabase admin holdings fetch warning:', error.message);
      return [];
    }

    const seen = new Set<string>();
    const deduped: SupabaseUserHolding[] = [];
    for (const row of data) {
      const h = mapSupabaseHoldingRow(row as Record<string, unknown>);
      if (h.shares > 0.0001 && !seen.has(h.empireId)) {
        seen.add(h.empireId);
        deduped.push(h);
      }
    }
    return deduped;
  } catch {
    return [];
  }
}

export async function fetchAllHoldingsForEmpireFromSupabase(
  empireId: string
): Promise<SupabaseUserHolding[]> {
  const client = getSupabaseClient();
  if (!client || !empireId) return [];
  try {
    const { data, error } = await client
      .from('user_holdings')
      .select('id, empire_id, wallet_address, user_email, shares, avg_entry_price, total_invested_usdt, updated_at')
      .eq('empire_id', empireId)
      .gt('shares', 0.001)
      .order('shares', { ascending: false });

    if (error || !Array.isArray(data)) return [];
    const seenWallets = new Set<string>();
    const cleaned: SupabaseUserHolding[] = [];
    for (const row of data) {
      const h = mapSupabaseHoldingRow(row as Record<string, unknown>);
      if (h.walletAddress !== OFFICIAL_ADMIN_WALLET && h.totalInvestedUsdt <= 0) {
        continue;
      }
      if (seenWallets.has(h.walletAddress)) continue;
      seenWallets.add(h.walletAddress);
      cleaned.push(h);
    }
    return cleaned;
  } catch {
    return [];
  }
}

export async function upsertUserHoldingInSupabase(params: {
  empireId: string;
  walletAddress: string;
  userEmail?: string;
  shares: number;
  avgEntryPrice: number;
  totalInvestedUsdt: number;
}): Promise<{ ok: boolean; error?: string }> {
  const client = getSupabaseClient();
  if (!client || !params.walletAddress || !params.empireId) {
    return { ok: false, error: 'Database unavailable.' };
  }
  try {
    const { error } = await client.from('user_holdings').upsert(
      {
        id: `${params.walletAddress}:${params.empireId}`,
        empire_id: params.empireId,
        wallet_address: params.walletAddress,
        user_email: params.userEmail ?? null,
        shares: Math.max(0, Number(params.shares.toFixed(4))),
        avg_entry_price: Number(params.avgEntryPrice.toFixed(8)),
        total_invested_usdt: Math.max(0, Number(params.totalInvestedUsdt.toFixed(6))),
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'id' }
    );
    if (error) {
      console.warn('Supabase user_holdings upsert warning:', error.message);
      return { ok: false, error: error.message };
    }
    return { ok: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn('Supabase user_holdings upsert failed:', msg);
    return { ok: false, error: msg };
  }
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

export async function fetchTotalAdminFeesFromSupabase(): Promise<number | null> {
  const client = getSupabaseClient();
  if (!client) return null;
  try {
    const { data, error } = await client
      .from('creator_reward_txs')
      .select('admin_fee_usdt');
    if (error || !Array.isArray(data)) return null;
    const sum = data.reduce((acc, row) => acc + Number(row.admin_fee_usdt || 0), 0);
    return Number(sum.toFixed(6));
  } catch {
    return null;
  }
}

const ADMIN_PAYOUTS_LOCAL_KEY = 'territoryx_admin_payouts_v1';

export async function fetchAdminPayoutsFromSupabase(): Promise<AdminPayoutEntry[]> {
  let localFallback: AdminPayoutEntry[] = [];
  try {
    const raw = localStorage.getItem(ADMIN_PAYOUTS_LOCAL_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) localFallback = parsed as AdminPayoutEntry[];
    }
  } catch {
    // ignore
  }
  const client = getSupabaseClient();
  if (!client) return localFallback;
  try {
    const { data, error } = await client
      .from('admin_payouts')
      .select('id, kind, usdt_amount, sol_amount, label, to_address, tx_signature, created_at')
      .order('created_at', { ascending: false })
      .limit(100);
    if (error || !Array.isArray(data)) {
      return localFallback;
    }
    const remote: AdminPayoutEntry[] = data.map((row) => ({
      id: String(row.id),
      timestamp: row.created_at ? new Date(String(row.created_at)).getTime() : Date.now(),
      kind: row.kind === 'WITHDRAW_USDT' ? 'WITHDRAW_USDT' : 'WITHDRAW_SOL',
      usdtAmount: Number(row.usdt_amount || 0),
      solAmount: row.sol_amount != null ? Number(row.sol_amount) : undefined,
      label: row.label ? String(row.label) : undefined,
      toAddress: String(row.to_address || ''),
      txSignature: String(row.tx_signature || ''),
    }));
    try {
      localStorage.setItem(ADMIN_PAYOUTS_LOCAL_KEY, JSON.stringify(remote));
    } catch {
      // ignore
    }
    return remote;
  } catch {
    return localFallback;
  }
}

export async function recordAdminPayoutInSupabase(entry: AdminPayoutEntry): Promise<boolean> {
  try {
    const raw = localStorage.getItem(ADMIN_PAYOUTS_LOCAL_KEY);
    const existing = raw ? (JSON.parse(raw) as AdminPayoutEntry[]) : [];
    const next = [entry, ...existing.filter((p) => p.id !== entry.id)].slice(0, 100);
    localStorage.setItem(ADMIN_PAYOUTS_LOCAL_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  const client = getSupabaseClient();
  if (!client) return false;
  try {
    const { error } = await client.from('admin_payouts').upsert(
      {
        id: entry.id,
        kind: entry.kind,
        usdt_amount: entry.usdtAmount,
        sol_amount: entry.solAmount ?? 0,
        label: entry.label ?? 'Admin Fee Withdrawal',
        to_address: entry.toAddress,
        tx_signature: entry.txSignature,
        created_at: new Date(entry.timestamp).toISOString(),
      },
      { onConflict: 'id' }
    );
    if (error) {
      console.warn('Supabase admin_payouts insert warning:', error.message);
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

const COMMENT_META_PREFIX = '__TX_META__';
const COMMENT_UPVOTE_PREFIX = '__TX_UPVOTE__:';

function encodeCommentText(comment: EmpireComment): string {
  const meta: { img?: string; reply?: string } = {};
  if (comment.imageUrl) meta.img = comment.imageUrl;
  if (comment.parentId) meta.reply = comment.parentId;
  if (!meta.img && !meta.reply) return comment.text;
  return `${COMMENT_META_PREFIX}${JSON.stringify(meta)}\n${comment.text}`;
}

function decodeCommentRow(row: Record<string, unknown>, fallbackEmpireId = ''): {
  kind: 'comment' | 'upvote';
  comment?: EmpireComment;
  targetCommentId?: string;
  voterWallet?: string;
} {
  const rawText = String(row.text || '');
  const id = String(row.id || '');
  const empireId = String(row.empire_id || fallbackEmpireId);
  const authorWallet = String(row.author_wallet || '');
  const timestamp = Number(row.created_at || Date.now());

  if (rawText.startsWith(COMMENT_UPVOTE_PREFIX)) {
    const targetCommentId = rawText.slice(COMMENT_UPVOTE_PREFIX.length).trim();
    return {
      kind: 'upvote',
      targetCommentId,
      voterWallet: authorWallet,
    };
  }

  let text = rawText;
  let imageUrl: string | undefined;
  let parentId: string | undefined;

  if (rawText.startsWith(COMMENT_META_PREFIX)) {
    const nlIdx = rawText.indexOf('\n');
    if (nlIdx > COMMENT_META_PREFIX.length) {
      const jsonPart = rawText.slice(COMMENT_META_PREFIX.length, nlIdx);
      try {
        const parsed = JSON.parse(jsonPart) as { img?: unknown; reply?: unknown };
        if (typeof parsed.img === 'string' && parsed.img.trim()) {
          imageUrl = parsed.img.trim();
        }
        if (typeof parsed.reply === 'string' && parsed.reply.trim()) {
          parentId = parsed.reply.trim();
        }
        text = rawText.slice(nlIdx + 1);
      } catch {
        // Keep rawText on malformed metadata
      }
    }
  }

  return {
    kind: 'comment',
    comment: {
      id,
      empireId,
      authorWallet,
      text,
      timestamp,
      imageUrl,
      parentId,
      upvotes: 0,
      upvotedBy: [],
    },
  };
}

export async function fetchEmpireCommentsFromSupabase(
  empireId: string
): Promise<EmpireComment[] | null> {
  const client = getSupabaseClient();
  if (!client || !empireId) return null;
  try {
    const { data, error } = await client
      .from('empire_comments')
      .select('id, empire_id, author_wallet, text, created_at')
      .eq('empire_id', empireId)
      .order('created_at', { ascending: false })
      .limit(250);
    if (error || !Array.isArray(data)) return null;

    const comments: EmpireComment[] = [];
    const votesByTarget = new Map<string, Set<string>>();

    for (const rawRow of data) {
      const decoded = decodeCommentRow(rawRow as Record<string, unknown>, empireId);
      if (decoded.kind === 'upvote' && decoded.targetCommentId && decoded.voterWallet) {
        const set = votesByTarget.get(decoded.targetCommentId) ?? new Set<string>();
        set.add(decoded.voterWallet);
        votesByTarget.set(decoded.targetCommentId, set);
      } else if (decoded.kind === 'comment' && decoded.comment) {
        comments.push(decoded.comment);
      }
    }

    return comments.map((c) => {
      const voters = votesByTarget.get(c.id);
      const upvotedBy = voters ? Array.from(voters) : [];
      return {
        ...c,
        upvotes: upvotedBy.length,
        upvotedBy,
      };
    });
  } catch {
    return null;
  }
}

export async function insertEmpireCommentInSupabase(
  comment: EmpireComment
): Promise<boolean> {
  const client = getSupabaseClient();
  if (!client) return false;
  try {
    const { error } = await client.from('empire_comments').upsert(
      {
        id: comment.id,
        empire_id: comment.empireId,
        author_wallet: comment.authorWallet,
        text: encodeCommentText(comment),
        created_at: comment.timestamp,
      },
      { onConflict: 'id' }
    );
    if (error) {
      console.warn('Supabase empire_comments insert warning:', error.message);
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export async function insertEmpireCommentUpvoteInSupabase(params: {
  empireId: string;
  commentId: string;
  voterWallet: string;
  timestamp: number;
}): Promise<boolean> {
  const client = getSupabaseClient();
  if (!client || !params.empireId || !params.commentId || !params.voterWallet) return false;
  const voteId = `up-${params.commentId}-${params.voterWallet.slice(0, 10)}`;
  try {
    const { error } = await client.from('empire_comments').upsert(
      {
        id: voteId,
        empire_id: params.empireId,
        author_wallet: params.voterWallet,
        text: `${COMMENT_UPVOTE_PREFIX}${params.commentId}`,
        created_at: params.timestamp,
      },
      { onConflict: 'id' }
    );
    return !error;
  } catch {
    return false;
  }
}

export async function deleteEmpireCommentUpvoteInSupabase(params: {
  commentId: string;
  voterWallet: string;
}): Promise<boolean> {
  const client = getSupabaseClient();
  if (!client || !params.commentId || !params.voterWallet) return false;
  const voteId = `up-${params.commentId}-${params.voterWallet.slice(0, 10)}`;
  try {
    const { error } = await client.from('empire_comments').delete().eq('id', voteId);
    return !error;
  } catch {
    return false;
  }
}

export function subscribeToEmpireComments(
  empireId: string,
  onNewComment: (comment: EmpireComment) => void,
  onUpvote?: (payload: { targetCommentId: string; voterWallet: string; isDelete?: boolean }) => void
): () => void {
  const client = getSupabaseClient();
  if (!client || !empireId) return () => {};

  const channel: RealtimeChannel = client
    .channel(`territoryx-comments-${empireId}`)
    .on(
      'postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: 'empire_comments',
        filter: `empire_id=eq.${empireId}`,
      },
      (payload) => {
        const row = payload.new as Record<string, unknown> | undefined;
        if (!row?.id) return;
        const decoded = decodeCommentRow(row, empireId);
        if (decoded.kind === 'upvote' && decoded.targetCommentId && decoded.voterWallet) {
          onUpvote?.({
            targetCommentId: decoded.targetCommentId,
            voterWallet: decoded.voterWallet,
          });
          return;
        }
        if (decoded.kind === 'comment' && decoded.comment) {
          onNewComment(decoded.comment);
        }
      }
    )
    .subscribe();

  return () => {
    void client.removeChannel(channel);
  };
}

export function subscribeToSupabaseLiveSync(callbacks: {
  onEmpireUpsert: (plot: Plot) => void;
  onEmpireDelete: (empireId: string) => void;
  onNewTradeRow: (row: Record<string, unknown>) => void;
  onHoldingChange?: (holding: SupabaseUserHolding) => void;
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
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'user_holdings' },
      (payload) => {
        if (payload.new && callbacks.onHoldingChange) {
          callbacks.onHoldingChange(
            mapSupabaseHoldingRow(payload.new as Record<string, unknown>)
          );
        }
      }
    )
    .subscribe();

  return () => {
    void client.removeChannel(channel);
  };
}
