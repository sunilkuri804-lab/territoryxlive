import { ADMIN_FEE_PCT, CREATOR_REWARD_PCT, TOTAL_TRADE_FEE_PCT } from '../config/constants';
import { EmpireWar, EmpireWarFeeProfile } from '../types/war';

export const CHAMPION_CREATOR_FEE_PCT = 0.005; // 0.5% to War Champion for 12H
export const CHAMPION_ADMIN_FEE_PCT = 0.005; // 0.5% to ADMIN_FEE_WALLET when Champion trades
export const WAR_VICTORY_VOLUME_REWARD_PCT = 0.005; // 0.5% of total 12h war trading volume

/**
 * Computes the effective fee split for an Empire at timestamp `now`:
 * - Active 👑 War Champion (`(status === 'ended' || status === 'settled') && winnerId === empireId && championUntil > now`,
 *   OR persisted `empireWarBoostUntil > now` from Supabase `empires.war_boost_until`):
 *     0.5% Creator / 0.5% Admin (1.0% total)
 * - Everyone else (loser, tied, non-war, or expired crown):
 *     0.3% Creator / 0.7% Admin (1.0% total)
 */
export function resolveEmpireFeeProfile(
  empireId: string,
  wars: EmpireWar[],
  now = Date.now(),
  empireWarBoostUntil?: number | null
): EmpireWarFeeProfile {
  let latestChampionUntil =
    empireWarBoostUntil && empireWarBoostUntil > now ? empireWarBoostUntil : 0;
  let championWarId: string | null = latestChampionUntil > now ? 'onchain-boost' : null;

  for (const war of wars) {
    if (
      (war.status === 'ended' || war.status === 'settled') &&
      war.winnerId === empireId &&
      war.championUntil &&
      war.championUntil > now &&
      war.championUntil > latestChampionUntil
    ) {
      latestChampionUntil = war.championUntil;
      championWarId = war.id;
    }
  }

  if (championWarId && latestChampionUntil > now) {
    return {
      isChampion: true,
      creatorFeePct: CHAMPION_CREATOR_FEE_PCT,
      adminFeePct: CHAMPION_ADMIN_FEE_PCT,
      totalFeePct: TOTAL_TRADE_FEE_PCT,
      championUntil: latestChampionUntil,
      championWarId,
    };
  }

  return {
    isChampion: false,
    creatorFeePct: CREATOR_REWARD_PCT,
    adminFeePct: ADMIN_FEE_PCT,
    totalFeePct: TOTAL_TRADE_FEE_PCT,
    championUntil: null,
    championWarId: null,
  };
}

/**
 * Builds an O(1) lookup Map of all currently active War Champions for fast grid/feed rendering.
 */
export function buildActiveChampionsMap(
  wars: EmpireWar[],
  now = Date.now(),
  empireBoostEntries?: Array<{ empireId: string; warBoostUntil?: number | null }>
): Map<string, { warId: string; championUntil: number }> {
  const map = new Map<string, { warId: string; championUntil: number }>();
  if (empireBoostEntries) {
    for (const entry of empireBoostEntries) {
      if (entry.warBoostUntil && entry.warBoostUntil > now) {
        map.set(entry.empireId, {
          warId: 'onchain-boost',
          championUntil: entry.warBoostUntil,
        });
      }
    }
  }
  for (const war of wars) {
    if (
      (war.status === 'ended' || war.status === 'settled') &&
      war.winnerId &&
      war.championUntil &&
      war.championUntil > now
    ) {
      const prev = map.get(war.winnerId);
      if (!prev || war.championUntil > prev.championUntil) {
        map.set(war.winnerId, { warId: war.id, championUntil: war.championUntil });
      }
    }
  }
  return map;
}

/**
 * Builds an O(1) lookup Set of Empire IDs currently engaged in an active 12H war.
 */
export function buildActiveWarEmpireSet(
  wars: EmpireWar[],
  now = Date.now()
): Set<string> {
  const set = new Set<string>();
  for (const war of wars) {
    if (war.status === 'active' && war.endsAt && war.endsAt > now) {
      set.add(war.challengerId);
      set.add(war.defenderId);
    }
  }
  return set;
}
