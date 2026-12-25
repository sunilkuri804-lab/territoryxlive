import { createClient, RealtimeChannel, SupabaseClient } from '@supabase/supabase-js';
import {
  ADMIN_EMAIL,
  ADMIN_INITIAL_SHARES,
  BASE_FLOOR_PRICE_USDT,
  BONDING_CURVE_CAP_SHARES,
  getAdminWallet,
  isLegacyPurgedWallet,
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
 * Reads the official ADMIN_WALLET (built-in Privy Solana wallet of sunilkuri804@gmail.com)
 * from Supabase `platform_config` (falling back to `user_holdings`), skipping any legacy purged wallets.
 */
export async function fetchAdminWalletFromSupabase(): Promise<string> {
  const cached = getAdminWallet();
  const client = getSupabaseClient();
  if (!client) return cached;
  try {
    const cfgRes = await client
      .from('platform_config')
      .select('value')
      .eq('key', 'admin_wallet')
      .maybeSingle();

    if (!cfgRes.error && cfgRes.data?.value) {
      const addr = String(cfgRes.data.value).trim();
      if (addr.length >= 32 && !isLegacyPurgedWallet(addr)) {
        setActiveAdminWallet(addr);
        return addr;
      }
    }
  } catch {
    // platform_config table may not be migrated yet; fall back to user_holdings
  }

  try {
    const { data, error } = await client
      .from('user_holdings')
      .select('wallet_address, updated_at')
      .eq('user_email', ADMIN_EMAIL)
      .order('updated_at', { ascending: false })
      .limit(5);

    if (!error && Array.isArray(data)) {
      for (const row of data) {
        const addr = String(row.wallet_address || '').trim();
        if (addr.length >= 32 && !isLegacyPurgedWallet(addr)) {
          setActiveAdminWallet(addr);
          return addr;
        }
      }
    }
  } catch {
    // non-fatal
  }
  return cached;
}

/**
 * Registers the Admin's real built-in Privy Solana wallet in Supabase `platform_config`,
 * and purges/overwrites any remaining legacy FC5E...1kQ5 or 9XEc...CEt2 addresses in
 * `user_holdings` and `empires` so all 2% shares and platform fees route to the Admin's in-app wallet.
 */
export async function saveAdminWalletToSupabase(adminAddress: string): Promise<void> {
  const normalized = (adminAddress || '').trim();
  if (normalized.length < 32 || isLegacyPurgedWallet(normalized)) return;
  setActiveAdminWallet(normalized);
  const client = getSupabaseClient();
  if (!client) return;
  const nowIso = new Date().toISOString();

  // 1. Upsert platform_config.admin_wallet
  try {
    await client.from('platform_config').upsert(
      {
        key: 'admin_wallet',
        value: normalized,
        updated_at: nowIso,
      },
      { onConflict: 'key' }
    );
  } catch {
    // non-fatal if table does not exist yet
  }

  // 2. Overwrite legacy wallet entries in user_holdings for Admin
  try {
    await client
      .from('user_holdings')
      .update({
        wallet_address: normalized,
        updated_at: nowIso,
      })
      .eq('user_email', ADMIN_EMAIL)
      .neq('wallet_address', normalized);
  } catch {
    // non-fatal
  }

  // 3. Overwrite any legacy FC5E/9XEc creator_wallet on existing Empire records
  try {
    await client
      .from('empires')
      .update({
        creator_wallet: normalized,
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
 * directly to the Admin's built-in in-app Privy Solana wallet. Hidden from normal users.
 */
export async function ensureAdmin2PercentHoldingInSupabase(
  empireId: string,
  ignoreDuplicates = true,
  targetAdminWallet?: string
): Promise<void> {
  const client = getSupabaseClient();
  const resolvedAdmin = (targetAdminWallet || getAdminWallet() || '').trim();
  if (!client || !empireId || resolvedAdmin.length < 32) return;
  try {
    await client.from('user_holdings').upsert(
      {
        id: `${resolvedAdmin}:${empireId}`,
        empire_id: empireId,
        wallet_address: resolvedAdmin,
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
  try {
    const { data, error } = await client
      .from('user_holdings')
      .select('id, empire_id, wallet_address, user_email, shares, avg_entry_price, total_invested_usdt, updated_at')
      .eq('wallet_address', walletAddress);

    if (error || !Array.isArray(data)) {
      if (error) console.warn('Supabase user_holdings fetch warning:', error.message);
      return null;
    }

    const mapped: Record<string, UserHolding> = {};
    for (const raw of data) {
      const h = mapSupabaseHoldingRow(raw as Record<string, unknown>);
      if (h.shares > 0.0001) {
        mapped[h.empireId] = {
          plotId: h.empireId,
          shares: h.shares,
          avgEntryPrice: h.avgEntryPrice,
          totalInvestedUsdt: h.totalInvestedUsdt,
        };
      }
    }
    return mapped;
  } catch (err) {
    console.warn('Supabase user_holdings fetch error:', err);
    return null;
  }
}

export async function fetchAdminVaultHoldingsFromSupabase(
  targetAdminWallet?: string
): Promise<SupabaseUserHolding[]> {
  const client = getSupabaseClient();
  if (!client) return [];
  const resolvedAdmin = (targetAdminWallet || getAdminWallet() || '').trim();
  try {
    const query = client
      .from('user_holdings')
      .select('id, empire_id, wallet_address, user_email, shares, avg_entry_price, total_invested_usdt, updated_at')
      .order('updated_at', { ascending: false });

    const { data, error } =
      resolvedAdmin.length >= 32
        ? await query.or(`wallet_address.eq.${resolvedAdmin},user_email.eq.${ADMIN_EMAIL}`)
        : await query.eq('user_email', ADMIN_EMAIL);

    if (error || !Array.isArray(data)) {
      if (error) console.warn('Supabase admin holdings fetch warning:', error.message);
      return [];
    }

    return data
      .map((row) => mapSupabaseHoldingRow(row as Record<string, unknown>))
      .filter((h) => h.shares > 0.0001);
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
    return data.map((row) => mapSupabaseHoldingRow(row as Record<string, unknown>));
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
      .limit(100);
    if (error || !Array.isArray(data)) return null;
    return data.map((row) => ({
      id: String(row.id),
      empireId: String(row.empire_id),
      authorWallet: String(row.author_wallet || ''),
      text: String(row.text || ''),
      timestamp: Number(row.created_at || Date.now()),
    }));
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
        text: comment.text,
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

export function subscribeToEmpireComments(
  empireId: string,
  onNewComment: (comment: EmpireComment) => void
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
        onNewComment({
          id: String(row.id),
          empireId: String(row.empire_id || empireId),
          authorWallet: String(row.author_wallet || ''),
          text: String(row.text || ''),
          timestamp: Number(row.created_at || Date.now()),
        });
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
