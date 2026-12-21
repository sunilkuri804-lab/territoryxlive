import {
  BASE_FLOOR_PRICE_USDT,
  getAdminWallet,
  TOTAL_PLOT_SUPPLY,
} from '../config/constants';
import { ActivityEvent, AdminLedgerEntry, Plot } from '../types/territory';

export const ADMIN_ALLOCATED_PCT = 2; // 2% Admin Share allocation on deployed Anchor contract
export const ADMIN_ALLOCATED_SHARES = 20_000_000; // 20M shares allocated to Admin's in-app Privy wallet
export const SEED_CURVE_SHARE_PCT = 98; // 98% (980M shares) locked in bonding curve pool

interface SeedEmpireTemplate {
  id: string;
  coord: string;
  empireName: string;
  ticker: string;
  color: string;
}

export const INITIAL_15_EMPIRES: SeedEmpireTemplate[] = [
  { id: 'seed-bitcoin-citadel', coord: 'A1', empireName: 'Bitcoin Citadel', ticker: 'BTC', color: '#facc15' },
  { id: 'seed-solana-republic', coord: 'A2', empireName: 'Solana Republic', ticker: 'SOL', color: '#4ade80' },
  { id: 'seed-cyber-jaipur', coord: 'A3', empireName: 'Cyber Jaipur', ticker: 'JAIPUR', color: '#fb923c' },
  { id: 'seed-tokyo-neon', coord: 'A4', empireName: 'Tokyo Neon', ticker: 'TOKYO', color: '#38bdf8' },
  { id: 'seed-mumbai-syndicate', coord: 'A5', empireName: 'Mumbai Syndicate', ticker: 'MUMBAI', color: '#a78bfa' },
  { id: 'seed-jodhpur', coord: 'A6', empireName: 'Jodhpur', ticker: 'JODH', color: '#22d3ee' },
  { id: 'seed-delhi-capital', coord: 'A7', empireName: 'Delhi Capital', ticker: 'DELHI', color: '#f87171' },
  { id: 'seed-aether-dominion', coord: 'A8', empireName: 'Aether Dominion', ticker: 'AETHER', color: '#a3e635' },
  { id: 'seed-valkyrie-peak', coord: 'A9', empireName: 'Valkyrie Peak', ticker: 'VALK', color: '#38bdf8' },
  { id: 'seed-nexus-prime', coord: 'A10', empireName: 'Nexus Prime', ticker: 'NEXUS', color: '#4ade80' },
  { id: 'seed-kronos-vault', coord: 'B1', empireName: 'Kronos Vault', ticker: 'KRONOS', color: '#facc15' },
  { id: 'seed-nova-empire', coord: 'B2', empireName: 'Nova Empire', ticker: 'NOVA', color: '#a78bfa' },
  { id: 'seed-orion-sector', coord: 'B3', empireName: 'Orion Sector', ticker: 'ORION', color: '#22d3ee' },
  { id: 'seed-titan-forge', coord: 'B4', empireName: 'Titan Forge', ticker: 'TITAN', color: '#fb923c' },
  { id: 'seed-apex-dynasty', coord: 'B5', empireName: 'Apex Dynasty', ticker: 'APEX', color: '#f87171' },
];

const ROW_LABELS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'];

export function parseFieldCoord(coord: string): { row: number; col: number } | null {
  const match = /^([A-J])(10|[1-9])$/.exec(coord.trim().toUpperCase());
  if (!match) return null;
  const row = ROW_LABELS.indexOf(match[1]);
  const col = Number(match[2]) - 1;
  if (row < 0 || col < 0 || col > 9) return null;
  return { row, col };
}

export function coordFromPlotIndex(plotIndex: number): {
  coord: string;
  row: number;
  col: number;
} {
  const safeIdx = Math.max(0, Math.min(99, Math.floor(plotIndex)));
  const row = Math.floor(safeIdx / 10);
  const col = safeIdx % 10;
  return {
    coord: `${ROW_LABELS[row]}${col + 1}`,
    row,
    col,
  };
}

export function createSeededEmpires(adminWallet = getAdminWallet()): Plot[] {
  const baseTs = Date.now();
  return INITIAL_15_EMPIRES.map((tpl, index) => {
    const parsed = parseFieldCoord(tpl.coord) ?? {
      row: Math.floor(index / 10),
      col: index % 10,
    };
    const plotIndex = parsed.row * 10 + parsed.col;
    const createdAt = baseTs - (INITIAL_15_EMPIRES.length - index) * 60_000;
    return {
      id: tpl.id,
      coord: tpl.coord,
      plotIndex,
      row: parsed.row,
      col: parsed.col,
      claimed: true,
      isGenesis: true,
      empireId: tpl.id,
      empireName: tpl.empireName,
      ticker: tpl.ticker,
      color: tpl.color,
      ownerWallet: adminWallet,
      creatorWallet: adminWallet,
      creatorRewardsEarned: 0,
      totalSupply: TOTAL_PLOT_SUPPLY,
      adminFreeShares: ADMIN_ALLOCATED_SHARES,
      circulatingCurveShares: 0,
      currentPrice: BASE_FLOOR_PRICE_USDT,
      liquidityPoolUsdt: 0,
      volume24hUsdt: 0,
      priceHistory: [
        {
          timestamp: createdAt,
          price: BASE_FLOOR_PRICE_USDT,
          label: 'Launch',
          open: BASE_FLOOR_PRICE_USDT,
          high: BASE_FLOOR_PRICE_USDT,
          low: BASE_FLOOR_PRICE_USDT,
          close: BASE_FLOOR_PRICE_USDT,
          volumeUsdt: 0,
          tradeSide: 'mint',
        },
      ],
      capturedCount: 1,
      poolConfigured: true,
      poolSharePct: SEED_CURVE_SHARE_PCT,
      creatorKeptPct: ADMIN_ALLOCATED_PCT,
      initialPriceUsdt: BASE_FLOOR_PRICE_USDT,
      createdAt,
      lastTradedAt: createdAt,
    };
  });
}

export function createInitialGrid(useSupabase = false): Plot[] {
  return useSupabase ? [] : [];
}

export function createInitialActivities(): ActivityEvent[] {
  return [];
}

export function createInitialAdminLedger(): AdminLedgerEntry[] {
  return [];
}
