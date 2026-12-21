import { Plot } from '../types/territory';
import {
  CHAMPION_BOOST_DURATION_MS,
  EmpireWar,
  EmpireWarStatus,
  WAR_DURATION_MS,
  WAR_PAGE_SIZE,
  WarPageResult,
  WarQueryOptions,
} from '../types/war';
import { getSupabaseClient } from './supabaseClient';

const WARS_STORAGE_KEY = 'territoryx_empire_wars_v1';
let supabaseTableAvailable: boolean | null = null;

/**
 * Indexed PostgreSQL schema designed for 100,000+ concurrent 1v1 Empire Wars.
 * Run once in Supabase SQL Editor to enable multi-user server-indexed queries.
 */
export const EMPIRE_WARS_SQL_SCHEMA = `CREATE TABLE IF NOT EXISTS public.empire_wars (
  id TEXT PRIMARY KEY,
  challenger_id TEXT NOT NULL,
  challenger_name TEXT NOT NULL,
  challenger_ticker TEXT NOT NULL,
  challenger_color TEXT NOT NULL DEFAULT '#4ade80',
  challenger_logo_url TEXT,
  challenger_creator_wallet TEXT NOT NULL,
  defender_id TEXT NOT NULL,
  defender_name TEXT NOT NULL,
  defender_ticker TEXT NOT NULL,
  defender_color TEXT NOT NULL DEFAULT '#f87171',
  defender_logo_url TEXT,
  defender_creator_wallet TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'active', 'ended', 'declined')),
  challenger_volume DOUBLE PRECISION NOT NULL DEFAULT 0,
  defender_volume DOUBLE PRECISION NOT NULL DEFAULT 0,
  winner_id TEXT,
  starts_at BIGINT,
  ends_at BIGINT,
  champion_until BIGINT,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);

-- Composite and single-column B-tree indexes for 100,000+ concurrent battles
CREATE INDEX IF NOT EXISTS idx_empire_wars_status ON public.empire_wars (status);
CREATE INDEX IF NOT EXISTS idx_empire_wars_challenger ON public.empire_wars (challenger_id);
CREATE INDEX IF NOT EXISTS idx_empire_wars_defender ON public.empire_wars (defender_id);
CREATE INDEX IF NOT EXISTS idx_empire_wars_ends_at ON public.empire_wars (ends_at);
CREATE INDEX IF NOT EXISTS idx_empire_wars_status_ends_at ON public.empire_wars (status, ends_at);
CREATE INDEX IF NOT EXISTS idx_empire_wars_defender_wallet_status ON public.empire_wars (defender_creator_wallet, status);
CREATE INDEX IF NOT EXISTS idx_empire_wars_champion_until ON public.empire_wars (champion_until) WHERE status = 'ended' AND winner_id IS NOT NULL;`;

function mapRowToWar(row: Record<string, unknown>): EmpireWar {
  return {
    id: String(row.id ?? ''),
    challengerId: String(row.challenger_id ?? ''),
    challengerName: String(row.challenger_name ?? ''),
    challengerTicker: String(row.challenger_ticker ?? ''),
    challengerColor: String(row.challenger_color ?? '#4ade80'),
    challengerLogoUrl: row.challenger_logo_url ? String(row.challenger_logo_url) : undefined,
    challengerCreatorWallet: String(row.challenger_creator_wallet ?? ''),
    defenderId: String(row.defender_id ?? ''),
    defenderName: String(row.defender_name ?? ''),
    defenderTicker: String(row.defender_ticker ?? ''),
    defenderColor: String(row.defender_color ?? '#f87171'),
    defenderLogoUrl: row.defender_logo_url ? String(row.defender_logo_url) : undefined,
    defenderCreatorWallet: String(row.defender_creator_wallet ?? ''),
    status: (String(row.status ?? 'pending') as EmpireWarStatus),
    challengerVolume: Number(row.challenger_volume ?? 0),
    defenderVolume: Number(row.defender_volume ?? 0),
    winnerId: row.winner_id ? String(row.winner_id) : null,
    startsAt: row.starts_at != null ? Number(row.starts_at) : null,
    endsAt: row.ends_at != null ? Number(row.ends_at) : null,
    championUntil: row.champion_until != null ? Number(row.champion_until) : null,
    createdAt: Number(row.created_at ?? Date.now()),
    updatedAt: Number(row.updated_at ?? Date.now()),
  };
}

function mapWarToRow(war: EmpireWar): Record<string, unknown> {
  return {
    id: war.id,
    challenger_id: war.challengerId,
    challenger_name: war.challengerName,
    challenger_ticker: war.challengerTicker,
    challenger_color: war.challengerColor,
    challenger_logo_url: war.challengerLogoUrl ?? null,
    challenger_creator_wallet: war.challengerCreatorWallet,
    defender_id: war.defenderId,
    defender_name: war.defenderName,
    defender_ticker: war.defenderTicker,
    defender_color: war.defenderColor,
    defender_logo_url: war.defenderLogoUrl ?? null,
    defender_creator_wallet: war.defenderCreatorWallet,
    status: war.status,
    challenger_volume: war.challengerVolume,
    defender_volume: war.defenderVolume,
    winner_id: war.winnerId,
    starts_at: war.startsAt,
    ends_at: war.endsAt,
    champion_until: war.championUntil,
    created_at: war.createdAt,
    updated_at: war.updatedAt,
  };
}

export function loadLocalWars(): EmpireWar[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(WARS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as EmpireWar[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveLocalWars(wars: EmpireWar[]): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(WARS_STORAGE_KEY, JSON.stringify(wars));
  } catch {
    // ignore storage quota errors
  }
}

/**
 * Pure settlement step: transitions any active war whose `endsAt <= now` into `ended`.
 * Only a strict volume leader becomes the 12H 👑 War Champion (0.5% fee).
 */
export function settleExpiredWarsInList(
  wars: EmpireWar[],
  now = Date.now()
): { updated: EmpireWar[]; changed: EmpireWar[] } {
  const changed: EmpireWar[] = [];
  const updated = wars.map((war) => {
    if (war.status !== 'active' || !war.endsAt || war.endsAt > now) {
      return war;
    }
    let winnerId: string | null = null;
    if (war.challengerVolume > war.defenderVolume) {
      winnerId = war.challengerId;
    } else if (war.defenderVolume > war.challengerVolume) {
      winnerId = war.defenderId;
    }
    const settled: EmpireWar = {
      ...war,
      status: 'ended',
      winnerId,
      championUntil: winnerId ? war.endsAt + CHAMPION_BOOST_DURATION_MS : null,
      updatedAt: now,
    };
    changed.push(settled);
    return settled;
  });
  return { updated, changed };
}

export async function syncWarToBackend(war: EmpireWar): Promise<void> {
  const client = getSupabaseClient();
  if (!client || supabaseTableAvailable === false) return;
  try {
    const { error } = await client
      .from('empire_wars')
      .upsert(mapWarToRow(war), { onConflict: 'id' });
    if (error) {
      if (error.code === '42P01' || error.message.includes('empire_wars')) {
        supabaseTableAvailable = false;
      }
      return;
    }
    supabaseTableAvailable = true;
  } catch {
    // fall back to local cache gracefully
  }
}

/**
 * Indexed & paginated query (20 items/page default) for active wars, pending invites,
 * ended history, and active 12H War Champions.
 */
export async function fetchWarsPage(
  options: WarQueryOptions = {},
  localFallbackList?: EmpireWar[]
): Promise<WarPageResult> {
  const page = Math.max(1, options.page ?? 1);
  const pageSize = Math.min(50, Math.max(1, options.pageSize ?? WAR_PAGE_SIZE));
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;
  const now = Date.now();

  const client = getSupabaseClient();
  if (client && supabaseTableAvailable !== false) {
    try {
      let query = client.from('empire_wars').select('*', { count: 'exact' });

      if (options.status === 'champions') {
        query = query
          .eq('status', 'ended')
          .not('winner_id', 'is', null)
          .gt('champion_until', now)
          .order('champion_until', { ascending: false });
      } else if (options.status) {
        query = query.eq('status', options.status);
        if (options.status === 'active') {
          query = query.order('ends_at', { ascending: true });
        } else {
          query = query.order('created_at', { ascending: false });
        }
      } else {
        query = query.order('updated_at', { ascending: false });
      }

      if (options.defenderWallet) {
        query = query.eq('defender_creator_wallet', options.defenderWallet);
      }
      if (options.empireId) {
        query = query.or(
          `challenger_id.eq.${options.empireId},defender_id.eq.${options.empireId}`
        );
      }

      const { data, count, error } = await query.range(from, to);
      if (!error && Array.isArray(data)) {
        supabaseTableAvailable = true;
        const items = data.map((r) => mapRowToWar(r as Record<string, unknown>));
        const totalCount = typeof count === 'number' ? count : items.length;
        return {
          items,
          totalCount,
          page,
          pageSize,
          totalPages: Math.max(1, Math.ceil(totalCount / pageSize)),
          source: 'supabase',
        };
      }
      if (error && (error.code === '42P01' || error.message.includes('empire_wars'))) {
        supabaseTableAvailable = false;
      }
    } catch {
      // fall through to local indexed slice
    }
  }

  let list = (localFallbackList ?? loadLocalWars()).slice();
  if (options.status === 'champions') {
    list = list
      .filter((w) => w.status === 'ended' && w.winnerId && (w.championUntil ?? 0) > now)
      .sort((a, b) => (b.championUntil ?? 0) - (a.championUntil ?? 0));
  } else if (options.status) {
    list = list.filter((w) => w.status === options.status);
    if (options.status === 'active') {
      list.sort((a, b) => (a.endsAt ?? 0) - (b.endsAt ?? 0));
    } else {
      list.sort((a, b) => b.createdAt - a.createdAt);
    }
  } else {
    list.sort((a, b) => b.updatedAt - a.updatedAt);
  }

  if (options.defenderWallet) {
    list = list.filter((w) => w.defenderCreatorWallet === options.defenderWallet);
  }
  if (options.empireId) {
    list = list.filter(
      (w) => w.challengerId === options.empireId || w.defenderId === options.empireId
    );
  }

  const totalCount = list.length;
  const items = list.slice(from, from + pageSize);
  return {
    items,
    totalCount,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(totalCount / pageSize)),
    source: 'local',
  };
}

/** Loads recent relevant wars (active + pending + active champions + latest ended) for O(1) fee/badge maps. */
export async function fetchRelevantWarsForApp(): Promise<EmpireWar[]> {
  const local = loadLocalWars();
  const client = getSupabaseClient();
  if (!client || supabaseTableAvailable === false) {
    const { updated } = settleExpiredWarsInList(local);
    saveLocalWars(updated);
    return updated;
  }

  try {
    const now = Date.now();
    const { data, error } = await client
      .from('empire_wars')
      .select('*')
      .or(
        `status.eq.active,status.eq.pending,and(status.eq.ended,champion_until.gt.${now})`
      )
      .order('updated_at', { ascending: false })
      .limit(200);

    if (error || !Array.isArray(data)) {
      if (error && (error.code === '42P01' || error.message.includes('empire_wars'))) {
        supabaseTableAvailable = false;
      }
      return local;
    }

    supabaseTableAvailable = true;
    const remoteWars = data.map((r) => mapRowToWar(r as Record<string, unknown>));
    const { updated, changed } = settleExpiredWarsInList(remoteWars, now);
    if (changed.length > 0) {
      await Promise.all(changed.map((w) => syncWarToBackend(w)));
    }
    saveLocalWars(updated);
    return updated;
  } catch {
    return local;
  }
}

export function buildWarChallenge(challenger: Plot, defender: Plot): EmpireWar {
  const now = Date.now();
  const cId = challenger.empireId || challenger.id;
  const dId = defender.empireId || defender.id;
  return {
    id: `war-${now}-${Math.random().toString(36).slice(2, 8)}`,
    challengerId: cId,
    challengerName: challenger.empireName,
    challengerTicker: challenger.ticker,
    challengerColor: challenger.color,
    challengerLogoUrl: challenger.logoUrl,
    challengerCreatorWallet: challenger.creatorWallet || challenger.ownerWallet || '',
    defenderId: dId,
    defenderName: defender.empireName,
    defenderTicker: defender.ticker,
    defenderColor: defender.color,
    defenderLogoUrl: defender.logoUrl,
    defenderCreatorWallet: defender.creatorWallet || defender.ownerWallet || '',
    status: 'pending',
    challengerVolume: 0,
    defenderVolume: 0,
    winnerId: null,
    startsAt: null,
    endsAt: null,
    championUntil: null,
    createdAt: now,
    updatedAt: now,
  };
}

export function activateWar(war: EmpireWar, now = Date.now()): EmpireWar {
  return {
    ...war,
    status: 'active',
    startsAt: now,
    endsAt: now + WAR_DURATION_MS,
    updatedAt: now,
  };
}

export function declineWar(war: EmpireWar, now = Date.now()): EmpireWar {
  return {
    ...war,
    status: 'declined',
    updatedAt: now,
  };
}

export function applyTradeVolumeToWars(
  wars: EmpireWar[],
  empireId: string,
  tradeUsdt: number,
  now = Date.now()
): { updated: EmpireWar[]; touched: EmpireWar[] } {
  const amount = Math.max(0, Number(tradeUsdt) || 0);
  if (amount <= 0) return { updated: wars, touched: [] };

  const touched: EmpireWar[] = [];
  const updated = wars.map((war) => {
    if (war.status !== 'active' || !war.endsAt || war.endsAt <= now) return war;
    if (war.challengerId === empireId) {
      const next: EmpireWar = {
        ...war,
        challengerVolume: Number((war.challengerVolume + amount).toFixed(4)),
        updatedAt: now,
      };
      touched.push(next);
      return next;
    }
    if (war.defenderId === empireId) {
      const next: EmpireWar = {
        ...war,
        defenderVolume: Number((war.defenderVolume + amount).toFixed(4)),
        updatedAt: now,
      };
      touched.push(next);
      return next;
    }
    return war;
  });

  return { updated, touched };
}
