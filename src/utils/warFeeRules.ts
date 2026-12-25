import { ADMIN_FEE_PCT, CREATOR_REWARD_PCT, TOTAL_TRADE_FEE_PCT } from '../config/constants';
import { EmpireWar, EmpireWarFeeProfile } from '../types/war';

export const CHAMPION_CREATOR_FEE_PCT = CREATOR_REWARD_PCT; // Standard 0.3% Creator (no extra post-win fee)
export const CHAMPION_ADMIN_FEE_PCT = ADMIN_FEE_PCT; // Standard 0.7% Admin (1.0% total always)
export const WAR_VICTORY_VOLUME_REWARD_PCT = 0.005; // 0.5% of the winning Empire's 12h war share trading volume (Buy + Sell)

/**
 * Returns the winning Empire's own share trading volume (Buy + Sell) during a 12-hour war window.
 */
export function getWinnerEmpireWarVolume(
  war: Pick<EmpireWar, 'challengerId' | 'defenderId' | 'challengerVolume' | 'defenderVolume'>,
  winnerId?: string | null
): number {
  if (!winnerId) return 0;
  if (winnerId === war.challengerId) return Math.max(0, Number(war.challengerVolume || 0));
  if (winnerId === war.defenderId) return Math.max(0, Number(war.defenderVolume || 0));
  return 0;
}

/**
 * Standard trading fees are ALWAYS strictly 1.0% total (0.7% Admin + 0.3% Creator).
 * Winning a 12H War grants a cosmetic Champion badge and a one-time victory reward of
 * 0.5% of the winning Empire's share trading volume during that 12H war — NO post-win fee boost.
 */
export function resolveEmpireFeeProfile(
  empireId: string,
  wars: EmpireWar[],
  now = Date.now(),
  empireWarBoostUntil?: number | null
): EmpireWarFeeProfile {
  let latestChampionUntil =
    empireWarBoostUntil && empireWarBoostUntil > now ? empireWarBoostUntil : 0;
  let championWarId: string | null = latestChampionUntil > now ? 'onchain-champion' : null;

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

  return {
    isChampion: Boolean(championWarId && latestChampionUntil > now),
    creatorFeePct: CREATOR_REWARD_PCT,
    adminFeePct: ADMIN_FEE_PCT,
    totalFeePct: TOTAL_TRADE_FEE_PCT,
    championUntil: latestChampionUntil > now ? latestChampionUntil : null,
    championWarId: latestChampionUntil > now ? championWarId : null,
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
