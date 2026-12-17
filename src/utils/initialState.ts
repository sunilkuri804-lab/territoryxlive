import { ActivityEvent, AdminLedgerEntry, Plot } from '../types/territory';

// Zero fake/mock initial coins, trades, or ledger entries in production Pump.fun mode.
export function createInitialGrid(): Plot[] {
  return [];
}

export function createInitialActivities(): ActivityEvent[] {
  return [];
}

export function createInitialAdminLedger(): AdminLedgerEntry[] {
  return [];
}
