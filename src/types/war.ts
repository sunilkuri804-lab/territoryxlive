export type EmpireWarStatus = 'pending' | 'active' | 'ended' | 'settled' | 'declined';

export const WAR_DURATION_MS = 12 * 60 * 60 * 1000; // 12 hours
export const CHAMPION_BOOST_DURATION_MS = 12 * 60 * 60 * 1000; // 12 hours
export const WAR_PAGE_SIZE = 20;

export interface EmpireWar {
  id: string;
  challengerId: string;
  challengerName: string;
  challengerTicker: string;
  challengerColor: string;
  challengerLogoUrl?: string;
  challengerCreatorWallet: string;
  defenderId: string;
  defenderName: string;
  defenderTicker: string;
  defenderColor: string;
  defenderLogoUrl?: string;
  defenderCreatorWallet: string;
  status: EmpireWarStatus;
  challengerVolume: number;
  defenderVolume: number;
  challengerStartMc?: number;
  defenderStartMc?: number;
  challengerCurrentMc?: number;
  defenderCurrentMc?: number;
  winnerId: string | null;
  winnerRewardUsdt?: number;
  winnerRewardPaid?: boolean;
  settledOnChainTx?: string;
  startsAt: number | null;
  endsAt: number | null;
  championUntil: number | null;
  createdAt: number;
  updatedAt: number;
}

export interface WarQueryOptions {
  status?: EmpireWarStatus | 'champions';
  empireId?: string;
  defenderWallet?: string;
  page?: number;
  pageSize?: number;
}

export interface WarPageResult {
  items: EmpireWar[];
  totalCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
  source: 'supabase' | 'local';
}

export interface EmpireWarFeeProfile {
  isChampion: boolean;
  creatorFeePct: number; // 0.005 for active War Champion, 0.003 otherwise
  adminFeePct: number; // 0.005 for active War Champion, 0.007 otherwise
  totalFeePct: number; // Always 0.01 (1.0%)
  championUntil: number | null;
  championWarId: string | null;
}
