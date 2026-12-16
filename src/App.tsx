import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ADMIN_INITIAL_SHARE_PCT,
  ADMIN_PHANTOM_WALLET,
  BASE_FLOOR_PRICE_USDT,
  isAdminIdentity,
  MINT_FEE_USDT,
  RAID_ABSORB_PCT,
  RAID_INTERVAL_SECONDS,
  REFERRAL_COMMISSION_PCT,
  TOTAL_PLOT_SUPPLY,
} from './config/constants';
import {
  ActiveTab,
  ActivityEvent,
  AdminLedgerEntry,
  CreatorRewardEntry,
  PhantomPayoutEntry,
  Plot,
  RaidOutcome,
  ReferralState,
  UserHolding,
  WalletState,
} from './types/territory';
import {
  absorbLiquidityIntoCurve,
  calculateBuyQuote,
  calculateSellQuote,
  formatShares,
  formatUsdt,
  getEffectiveSlope,
  shortenAddress,
} from './utils/bondingCurve';
import {
  clearWalletSession,
  createPrivyEmbeddedWallet,
  generateSolanaTxSignature,
  hasBackedUpWalletKey,
  loadPersistentWalletSession,
  markWalletKeyBackedUp,
  saveWalletSession,
} from './utils/embeddedWallet';
import {
  computeAtomicSplitPreview,
  executeAtomicUsdtSplitTransfer,
} from './utils/solanaSplitTx';
import {
  fetchEmpiresFromSupabase,
  recordCreatorRewardInSupabase,
  restoreSupabaseSession,
  seedGenesisEmpiresInSupabase,
  signOutSupabase,
  upsertEmpireInSupabase,
} from './utils/supabaseClient';
import {
  createInitialActivities,
  createInitialAdminLedger,
  createInitialGrid,
} from './utils/initialState';
import { Header } from './components/Header';
import { WarMap } from './components/WarMap';
import { TradePanel } from './components/TradePanel';
import { MintModal } from './components/MintModal';
import { CreatePoolModal } from './components/CreatePoolModal';
import { WalletModal } from './components/WalletModal';
import { BackupKeyModal } from './components/BackupKeyModal';
import { ProfileWalletDrawer } from './components/ProfileWalletDrawer';
import { AdminVault } from './components/AdminVault';
import { AdminTreasuryModal } from './components/AdminTreasuryModal';
import { LeaderboardView } from './components/LeaderboardView';
import { ReferralModal } from './components/ReferralModal';
import { LiveTicker } from './components/LiveTicker';
import { BottomNavDock } from './components/BottomNavDock';

const STORAGE_KEY = 'territoryx_arena_v2';

interface PersistedState {
  plots: Plot[];
  activities: ActivityEvent[];
  adminLedger: AdminLedgerEntry[];
  creatorRewardLedger: CreatorRewardEntry[];
  totalMintFeesUsdt: number;
  totalTxTaxesUsdt: number;
  withdrawnUsdt: number;
  phantomPayouts: PhantomPayoutEntry[];
  globalVolumeUsdt: number;
  holdings: Record<string, UserHolding>;
  referral: ReferralState;
}

function getTimeLabel(): string {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function generateReferralCode(): string {
  return `TX${Math.random().toString(36).substring(2, 7).toUpperCase()}`;
}

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('map');
  const adminWallet = ADMIN_PHANTOM_WALLET;

  const [plots, setPlots] = useState<Plot[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<PersistedState>;
        if (Array.isArray(parsed.plots) && parsed.plots.length === 100) {
          return parsed.plots.map((p) => ({
            ...p,
            iconId: p.claimed && p.isGenesis && !p.iconId ? p.ticker.toLowerCase() : p.iconId,
            ownerWallet: p.isGenesis ? ADMIN_PHANTOM_WALLET : p.ownerWallet || '',
            creatorWallet: p.isGenesis
              ? ADMIN_PHANTOM_WALLET
              : p.creatorWallet || p.ownerWallet || '',
            creatorRewardsEarned:
              typeof p.creatorRewardsEarned === 'number' ? p.creatorRewardsEarned : 0,
          }));
        }
      }
    } catch {
      // ignore
    }
    return createInitialGrid();
  });

  const [activities, setActivities] = useState<ActivityEvent[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<PersistedState>;
        if (Array.isArray(parsed.activities) && parsed.activities.length > 0) {
          return parsed.activities;
        }
      }
    } catch {
      // ignore
    }
    return createInitialActivities();
  });

  const [adminLedger, setAdminLedger] = useState<AdminLedgerEntry[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<PersistedState>;
        if (Array.isArray(parsed.adminLedger)) return parsed.adminLedger;
      }
    } catch {
      // ignore
    }
    return createInitialAdminLedger();
  });

  const [creatorRewardLedger, setCreatorRewardLedger] = useState<CreatorRewardEntry[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<PersistedState>;
        if (Array.isArray(parsed.creatorRewardLedger)) return parsed.creatorRewardLedger;
      }
    } catch {
      // ignore
    }
    return [];
  });

  const [totalMintFeesUsdt, setTotalMintFeesUsdt] = useState<number>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<PersistedState>;
        if (typeof parsed.totalMintFeesUsdt === 'number') return parsed.totalMintFeesUsdt;
      }
    } catch {
      // ignore
    }
    return 0;
  });

  const [totalTxTaxesUsdt, setTotalTxTaxesUsdt] = useState<number>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<PersistedState>;
        if (typeof parsed.totalTxTaxesUsdt === 'number') return parsed.totalTxTaxesUsdt;
      }
    } catch {
      // ignore
    }
    return 2.13;
  });

  const [withdrawnUsdt, setWithdrawnUsdt] = useState<number>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<PersistedState>;
        if (typeof parsed.withdrawnUsdt === 'number') return parsed.withdrawnUsdt;
      }
    } catch {
      // ignore
    }
    return 0;
  });

  const [phantomPayouts, setPhantomPayouts] = useState<PhantomPayoutEntry[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<PersistedState>;
        if (Array.isArray(parsed.phantomPayouts)) return parsed.phantomPayouts;
      }
    } catch {
      // ignore
    }
    return [];
  });

  const [globalVolumeUsdt, setGlobalVolumeUsdt] = useState<number>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<PersistedState>;
        if (typeof parsed.globalVolumeUsdt === 'number') return parsed.globalVolumeUsdt;
      }
    } catch {
      // ignore
    }
    return createInitialGrid().reduce((acc, p) => acc + p.volume24hUsdt, 0);
  });

  const [holdings, setHoldings] = useState<Record<string, UserHolding>>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<PersistedState>;
        if (parsed.holdings) return parsed.holdings;
      }
    } catch {
      // ignore
    }
    return {};
  });

  const [referral, setReferral] = useState<ReferralState>(() => {
    let base: ReferralState = {
      myCode: generateReferralCode(),
      appliedReferrerCode: null,
      referredTradersCount: 0,
      referredVolumeUsdt: 0,
      commissionEarnedUsdt: 0,
    };
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<PersistedState>;
        if (parsed.referral) base = parsed.referral;
      }
      const params = new URLSearchParams(window.location.search);
      const urlRef = params.get('ref');
      if (urlRef && urlRef.trim() && urlRef.trim().toUpperCase() !== base.myCode) {
        base.appliedReferrerCode = urlRef.trim().toUpperCase();
      }
    } catch {
      // ignore
    }
    return base;
  });

  // Load 24-hour persistent wallet session (Privy embedded Solana)
  const [wallet, setWallet] = useState<WalletState>(() => loadPersistentWalletSession());

  const [selectedPlotId, setSelectedPlotId] = useState<string | null>(null);
  const [tradeInitialTab, setTradeInitialTab] = useState<'buy' | 'sell'>('buy');
  const [mintTargetPlotId, setMintTargetPlotId] = useState<string | null>(null);
  const [createPoolPlotId, setCreatePoolPlotId] = useState<string | null>(null);
  const [isLoginModalOpen, setIsLoginModalOpen] = useState(false);
  const [isBackupModalOpen, setIsBackupModalOpen] = useState(false);
  const [isProfileDrawerOpen, setIsProfileDrawerOpen] = useState(false);
  const [profileInitialTab, setProfileInitialTab] = useState<'held' | 'created'>('held');
  const [isReferralModalOpen, setIsReferralModalOpen] = useState(false);
  const [isAdminTreasuryModalOpen, setIsAdminTreasuryModalOpen] = useState(false);

  const [raidCountdownSec, setRaidCountdownSec] = useState<number>(RAID_INTERVAL_SECONDS);
  const [lastRaid, setLastRaid] = useState<RaidOutcome | null>(null);
  const [recentlyFlippedIds, setRecentlyFlippedIds] = useState<string[]>([]);
  const [recentTradeFlash, setRecentTradeFlash] = useState<{
    empireKey: string;
    side: 'buy' | 'sell';
    nonce: number;
  } | null>(null);
  const [arcadePopups, setArcadePopups] = useState<
    Array<{ id: number; text: string; subtext: string; tone: 'buy' | 'sell' | 'mint' | 'pool' }>
  >([]);

  const spawnArcadePopup = useCallback(
    (text: string, subtext: string, tone: 'buy' | 'sell' | 'mint' | 'pool') => {
      const id = Date.now() + Math.random();
      setArcadePopups((prev) => [...prev.slice(-3), { id, text, subtext, tone }]);
      setTimeout(() => {
        setArcadePopups((prev) => prev.filter((item) => item.id !== id));
      }, 1750);
    },
    []
  );

  // Persist 24h wallet session on every balance/auth update
  useEffect(() => {
    saveWalletSession(wallet);
  }, [wallet]);

  // Show one-time Private Key Backup modal whenever a new embedded wallet is generated
  useEffect(() => {
    if (wallet.connected && wallet.address && !hasBackedUpWalletKey(wallet.address)) {
      setIsBackupModalOpen(true);
    }
  }, [wallet.connected, wallet.address]);

  // Restore Supabase 24h persistent session when env vars are configured
  useEffect(() => {
    let active = true;
    restoreSupabaseSession().then((sbUser) => {
      if (!active || !sbUser) return;
      setWallet((prev) => {
        if (prev.connected && prev.email === sbUser.email) return prev;
        if (prev.connected && sbUser.email) {
          return {
            ...prev,
            email: sbUser.email,
            displayName: sbUser.displayName ?? prev.displayName,
            authMethod: sbUser.authMethod ?? prev.authMethod,
          };
        }
        return createPrivyEmbeddedWallet({
          method: sbUser.authMethod ?? 'email',
          email: sbUser.email ?? 'trader@territoryx.app',
          displayName: sbUser.displayName,
          initialUsdt: 2500,
        });
      });
    });
    return () => {
      active = false;
    };
  }, []);

  // Seed 15 Genesis Empires in Supabase (with creator_wallet = ADMIN_PHANTOM_WALLET) & sync rewards
  useEffect(() => {
    let active = true;
    const syncEmpires = async () => {
      await seedGenesisEmpiresInSupabase(plots);
      const remoteEmpires = await fetchEmpiresFromSupabase();
      if (!active || !remoteEmpires || remoteEmpires.length === 0) return;
      const remoteMap = new Map(remoteEmpires.map((r) => [r.id, r]));
      setPlots((prev) =>
        prev.map((p) => {
          if (!p.claimed) return p;
          const remote = remoteMap.get(p.empireId || p.id);
          if (!remote) return p;
          return {
            ...p,
            creatorWallet: p.isGenesis
              ? ADMIN_PHANTOM_WALLET
              : remote.creator_wallet || p.creatorWallet || p.ownerWallet,
            creatorRewardsEarned: Math.max(
              p.creatorRewardsEarned ?? 0,
              remote.creator_rewards_earned ?? 0
            ),
          };
        })
      );
    };
    void syncEmpires();
    return () => {
      active = false;
    };
    // Run once on initial mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Persist arena state
  useEffect(() => {
    try {
      const payload: PersistedState = {
        plots,
        activities,
        adminLedger,
        creatorRewardLedger,
        totalMintFeesUsdt,
        totalTxTaxesUsdt,
        withdrawnUsdt,
        phantomPayouts,
        globalVolumeUsdt,
        holdings,
        referral,
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // ignore
    }
  }, [
    plots,
    activities,
    adminLedger,
    creatorRewardLedger,
    totalMintFeesUsdt,
    totalTxTaxesUsdt,
    withdrawnUsdt,
    phantomPayouts,
    globalVolumeUsdt,
    holdings,
    referral,
  ]);

  const isAdmin = useMemo(
    () => Boolean(wallet.connected && isAdminIdentity(wallet.email, wallet.address)),
    [wallet.connected, wallet.email, wallet.address]
  );

  // Strictly block non-admin users from accessing Admin Vault route, modal, or URL
  const handleSelectTab = useCallback(
    (tab: ActiveTab) => {
      if (tab === 'admin' && !isAdmin) {
        setIsAdminTreasuryModalOpen(false);
        setActiveTab('map');
        return;
      }
      setActiveTab(tab);
    },
    [isAdmin]
  );

  useEffect(() => {
    if (!isAdmin) {
      if (activeTab === 'admin') {
        setActiveTab('map');
      }
      if (isAdminTreasuryModalOpen) {
        setIsAdminTreasuryModalOpen(false);
      }
    }
  }, [activeTab, isAdmin, isAdminTreasuryModalOpen]);

  useEffect(() => {
    const enforceAdminRouteGuard = () => {
      try {
        const path = window.location.pathname.toLowerCase();
        const hash = window.location.hash.toLowerCase();
        const tabParam = new URLSearchParams(window.location.search).get('tab')?.toLowerCase();
        const wantsAdmin =
          path.includes('/admin') || hash.includes('admin') || tabParam === 'admin';
        if (wantsAdmin) {
          if (isAdmin) {
            setActiveTab('admin');
          } else {
            setIsAdminTreasuryModalOpen(false);
            setActiveTab('map');
            window.history.replaceState(null, '', '/');
          }
        }
      } catch {
        // ignore URL guard errors
      }
    };

    enforceAdminRouteGuard();
    window.addEventListener('popstate', enforceAdminRouteGuard);
    window.addEventListener('hashchange', enforceAdminRouteGuard);
    return () => {
      window.removeEventListener('popstate', enforceAdminRouteGuard);
      window.removeEventListener('hashchange', enforceAdminRouteGuard);
    };
  }, [isAdmin]);

  // Credit all 2% Admin Shares into Admin's main Wallet -> Empires Held view
  const effectiveHoldings = useMemo(() => {
    if (!isAdmin) return holdings;
    const merged: Record<string, UserHolding> = { ...holdings };
    const seen = new Set<string>();
    for (const p of plots) {
      if (!p.claimed || p.adminFreeShares <= 0) continue;
      const key = p.empireId || p.id;
      if (seen.has(key)) continue;
      seen.add(key);
      const existing = merged[key];
      merged[key] = {
        plotId: existing?.plotId ?? p.id,
        shares: (existing?.shares ?? 0) + p.adminFreeShares,
        avgEntryPrice: existing?.avgEntryPrice ?? BASE_FLOOR_PRICE_USDT,
        totalInvestedUsdt: existing?.totalInvestedUsdt ?? 0,
        adminShares: p.adminFreeShares,
      };
    }
    return merged;
  }, [isAdmin, holdings, plots]);

  const triggerRaid = useCallback(() => {
    setPlots((prevPlots) => {
      const uniqueEmpires = new Map<string, Plot>();
      for (const p of prevPlots) {
        if (p.claimed && p.poolConfigured !== false) {
          const key = p.empireId || p.id;
          if (!uniqueEmpires.has(key)) uniqueEmpires.set(key, p);
        }
      }
      const ranked = Array.from(uniqueEmpires.values()).sort(
        (a, b) => b.volume24hUsdt - a.volume24hUsdt
      );
      if (ranked.length < 2) return prevPlots;

      const winner = ranked[0];
      const loser = ranked[1];

      const winnerSupply = winner.totalSupply || TOTAL_PLOT_SUPPLY;
      const winnerPoolShares = Math.round(((winner.poolSharePct ?? 98) / 100) * winnerSupply);
      const winnerFloor =
        winner.initialPriceUsdt && winner.initialPriceUsdt > 0
          ? winner.initialPriceUsdt
          : BASE_FLOOR_PRICE_USDT;
      const winnerSlope = getEffectiveSlope(winnerFloor, winnerPoolShares);

      const loserFloor =
        loser.initialPriceUsdt && loser.initialPriceUsdt > 0
          ? loser.initialPriceUsdt
          : BASE_FLOOR_PRICE_USDT;

      const absorbedUsdt = Math.max(5, loser.liquidityPoolUsdt * RAID_ABSORB_PCT);
      const { newCurveShares, newPrice } = absorbLiquidityIntoCurve(
        absorbedUsdt,
        winner.circulatingCurveShares,
        winnerFloor,
        winnerSlope
      );

      const newWinnerLiquidity = Number((winner.liquidityPoolUsdt + absorbedUsdt).toFixed(2));
      const newLoserLiquidity = Number(
        Math.max(0, loser.liquidityPoolUsdt - absorbedUsdt).toFixed(2)
      );
      const loserDippedPrice = Math.max(
        loserFloor,
        Number((loser.currentPrice * 0.94).toFixed(6))
      );

      const now = Date.now();
      const winnerOpen = winner.currentPrice;
      const winnerClose = Number(newPrice.toFixed(6));
      const winnerPad = Math.max(1e-6, winnerFloor * 0.02);
      const updatedWinnerHistory = [
        ...winner.priceHistory.slice(-47),
        {
          timestamp: now,
          price: winnerClose,
          label: getTimeLabel(),
          open: winnerOpen,
          high: Number((Math.max(winnerOpen, winnerClose) + winnerPad).toFixed(6)),
          low: Number(Math.max(winnerFloor, Math.min(winnerOpen, winnerClose) - winnerPad * 0.5).toFixed(6)),
          close: winnerClose,
          volumeUsdt: Number(absorbedUsdt.toFixed(2)),
          tradeSide: 'raid' as const,
        },
      ];
      const loserOpen = loser.currentPrice;
      const loserPad = Math.max(1e-6, loserFloor * 0.02);
      const updatedLoserHistory = [
        ...loser.priceHistory.slice(-47),
        {
          timestamp: now,
          price: loserDippedPrice,
          label: getTimeLabel(),
          open: loserOpen,
          high: Number((Math.max(loserOpen, loserDippedPrice) + loserPad * 0.5).toFixed(6)),
          low: Number(Math.max(loserFloor, Math.min(loserOpen, loserDippedPrice) - loserPad).toFixed(6)),
          close: loserDippedPrice,
          volumeUsdt: Number(absorbedUsdt.toFixed(2)),
          tradeSide: 'raid' as const,
        },
      ];

      const nextPlots = prevPlots.map((p) => {
        if (p.empireId === winner.empireId) {
          return {
            ...p,
            circulatingCurveShares: newCurveShares,
            currentPrice: newPrice,
            liquidityPoolUsdt: newWinnerLiquidity,
            volume24hUsdt: Number((p.volume24hUsdt + absorbedUsdt).toFixed(2)),
            priceHistory: updatedWinnerHistory,
            capturedCount: p.capturedCount + 1,
            lastRaidAt: now,
          };
        }
        if (p.empireId === loser.empireId) {
          return {
            ...p,
            currentPrice: loserDippedPrice,
            liquidityPoolUsdt: newLoserLiquidity,
            priceHistory: updatedLoserHistory,
            lastRaidAt: now,
          };
        }
        return p;
      });

      const outcome: RaidOutcome = {
        id: `raid-${now}`,
        timestamp: now,
        winnerId: winner.id,
        winnerName: winner.empireName,
        winnerCoord: winner.coord,
        winnerColor: winner.color,
        loserId: loser.id,
        loserName: loser.empireName,
        loserCoord: loser.coord,
        absorbedUsdt,
        winnerNewPrice: newPrice,
        flippedCoord: loser.coord,
      };

      setLastRaid(outcome);
      setRecentlyFlippedIds([winner.id, loser.id]);
      setTimeout(() => setRecentlyFlippedIds([]), 4000);

      setActivities((prev) => [
        {
          id: `act-raid-${now}`,
          type: 'RAID',
          timestamp: now,
          empireId: winner.empireId || winner.id,
          coord: loser.coord,
          empireName: winner.empireName,
          ticker: winner.ticker,
          color: winner.color,
          usdtAmount: absorbedUsdt,
          actorWallet: winner.ownerWallet,
          txSignature: generateSolanaTxSignature(),
          summary: `⚔️ ${winner.empireName} raided ${loser.empireName} & stole ${formatUsdt(
            absorbedUsdt
          )} (10% pool)`,
        },
        ...prev.slice(0, 59),
      ]);

      return nextPlots;
    });

    setRaidCountdownSec(RAID_INTERVAL_SECONDS);
  }, []);

  useEffect(() => {
    const timer = setInterval(() => {
      setRaidCountdownSec((prev) => {
        if (prev <= 1) {
          triggerRaid();
          return RAID_INTERVAL_SECONDS;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [triggerRaid]);

  const handleSelectPlot = (plot: Plot, initialTab: 'buy' | 'sell' = 'buy') => {
    if (!plot.claimed) {
      setMintTargetPlotId(plot.id);
    } else if (plot.poolConfigured === false) {
      if (wallet.address && plot.ownerWallet === wallet.address) {
        setCreatePoolPlotId(plot.id);
      }
    } else {
      setTradeInitialTab(initialTab);
      setSelectedPlotId(plot.id);
      if (typeof window !== 'undefined') {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    }
  };

  const handleOpenMintPicker = () => {
    const firstUnclaimed = plots.find((p) => !p.claimed);
    if (firstUnclaimed) {
      setActiveTab('map');
      setMintTargetPlotId(firstUnclaimed.id);
    }
  };

  const handleMintPlot = (
    plotId: string,
    name: string,
    ticker: string,
    color: string,
    logoUrl?: string,
    customTotalSupply?: number
  ): boolean => {
    if (!wallet.connected || !wallet.address || wallet.usdtBalance < MINT_FEE_USDT) {
      return false;
    }

    const target = plots.find((p) => p.id === plotId);
    if (!target || target.claimed) return false;

    const supply =
      customTotalSupply && customTotalSupply >= 10_000
        ? Math.min(1_000_000_000, Math.floor(customTotalSupply))
        : TOTAL_PLOT_SUPPLY;
    const adminShares = Math.round(supply * ADMIN_INITIAL_SHARE_PCT);
    const creatorTotalShares = Math.max(0, supply - adminShares);
    const now = Date.now();
    const initialHistory = [
      {
        timestamp: now - 1800_000,
        price: BASE_FLOOR_PRICE_USDT,
        label: 'Mint',
        open: BASE_FLOOR_PRICE_USDT,
        high: BASE_FLOOR_PRICE_USDT,
        low: BASE_FLOOR_PRICE_USDT,
        close: BASE_FLOOR_PRICE_USDT,
        volumeUsdt: MINT_FEE_USDT,
        tradeSide: 'mint' as const,
      },
      {
        timestamp: now,
        price: BASE_FLOOR_PRICE_USDT,
        label: getTimeLabel(),
        open: BASE_FLOOR_PRICE_USDT,
        high: BASE_FLOOR_PRICE_USDT,
        low: BASE_FLOOR_PRICE_USDT,
        close: BASE_FLOOR_PRICE_USDT,
        volumeUsdt: 0,
      },
    ];

    setWallet((prev) => ({
      ...prev,
      usdtBalance: Number((prev.usdtBalance - MINT_FEE_USDT).toFixed(2)),
    }));

    const mintedPlotObj: Plot = {
      ...target,
      claimed: true,
      isGenesis: false,
      empireId: target.id,
      empireName: name,
      ticker,
      color,
      logoUrl,
      ownerWallet: wallet.address!,
      creatorWallet: wallet.address!,
      creatorRewardsEarned: 0,
      totalSupply: supply,
      adminFreeShares: adminShares,
      circulatingCurveShares: 0,
      currentPrice: BASE_FLOOR_PRICE_USDT,
      liquidityPoolUsdt: 0,
      volume24hUsdt: MINT_FEE_USDT,
      priceHistory: initialHistory,
      capturedCount: 1,
      poolConfigured: false,
      poolSharePct: 0,
      creatorKeptPct: 98,
    };

    setPlots((prev) => prev.map((p) => (p.id === plotId ? mintedPlotObj : p)));
    void upsertEmpireInSupabase(mintedPlotObj);

    // Deposit all 98% Creator Shares directly into Creator's In-Built Wallet
    setHoldings((prev) => ({
      ...prev,
      [plotId]: {
        plotId,
        shares: creatorTotalShares,
        avgEntryPrice: BASE_FLOOR_PRICE_USDT,
        totalInvestedUsdt: 0,
      },
    }));

    setTotalMintFeesUsdt((prev) => Number((prev + MINT_FEE_USDT).toFixed(2)));
    setGlobalVolumeUsdt((prev) => Number((prev + MINT_FEE_USDT).toFixed(2)));

    setAdminLedger((prev) => [
      {
        id: `led-mint-${now}`,
        source: 'MINT_FEE',
        timestamp: now,
        usdtAmount: MINT_FEE_USDT,
        plotCoord: target.coord,
        empireName: name,
        fromWallet: wallet.address!,
        routedTo: adminWallet,
      },
      ...prev,
    ]);

    setActivities((prev) => [
      {
        id: `act-mint-${now}`,
        type: 'MINT',
        timestamp: now,
        empireId: plotId,
        coord: target.coord,
        empireName: name,
        ticker,
        color,
        usdtAmount: MINT_FEE_USDT,
        sharesAmount: creatorTotalShares,
        creatorWallet: wallet.address!,
        actorWallet: wallet.address!,
        txSignature: generateSolanaTxSignature(),
        summary: `${shortenAddress(wallet.address)} minted ${name} ($${ticker}) — 98% shares deposited to wallet`,
      },
      ...prev.slice(0, 59),
    ]);

    spawnArcadePopup(`+${formatShares(creatorTotalShares)} $${ticker}`, 'Deposited to Wallet (Unlisted)', 'mint');

    return true;
  };

  // Step 2: Deposit USDT & Launch Pool from Creator's In-Built Wallet -> LIVE on Arena Feed
  const handleLaunchLiquidityPool = (
    plotId: string,
    poolSharePct: number,
    initialUsdt: number
  ): { ok: boolean; error?: string } => {
    if (!wallet.connected || !wallet.address) {
      return { ok: false, error: 'Connect your wallet first.' };
    }
    const plot = plots.find((p) => p.id === plotId);
    if (!plot || !plot.claimed) {
      return { ok: false, error: 'Empire not found.' };
    }
    if (plot.poolConfigured !== false) {
      return { ok: false, error: 'Liquidity pool is already live.' };
    }
    if (!Number.isFinite(initialUsdt) || initialUsdt <= 0) {
      return { ok: false, error: 'Enter a valid Initial USDT Liquidity amount.' };
    }
    if (initialUsdt > wallet.usdtBalance) {
      return { ok: false, error: 'Insufficient USDT balance in your In-Built Wallet.' };
    }

    const plotSupply = plot.totalSupply || TOTAL_PLOT_SUPPLY;
    const maxCreatorPct = Math.round((1 - ADMIN_INITIAL_SHARE_PCT) * 100); // 98%
    const clampedPoolPct = Math.max(10, Math.min(maxCreatorPct, poolSharePct));
    const creatorKeptPct = maxCreatorPct - clampedPoolPct;

    const poolShares = Math.round((clampedPoolPct / 100) * plotSupply);
    const creatorKeptShares = Math.max(
      0,
      plotSupply - plot.adminFreeShares - poolShares
    );

    if (poolShares <= 0) {
      return { ok: false, error: 'Pool shares must be greater than zero.' };
    }

    const startingPrice = Number((initialUsdt / poolShares).toFixed(8));
    const now = Date.now();
    const launchPad = Math.max(1e-7, startingPrice * 0.02);

    const launchHistory = [
      {
        timestamp: now - 60_000,
        price: startingPrice,
        label: 'Mint',
        open: startingPrice,
        high: Number((startingPrice + launchPad).toFixed(6)),
        low: startingPrice,
        close: startingPrice,
        volumeUsdt: Number(initialUsdt.toFixed(2)),
        tradeSide: 'mint' as const,
      },
      {
        timestamp: now,
        price: startingPrice,
        label: getTimeLabel(),
        open: startingPrice,
        high: Number((startingPrice + launchPad).toFixed(6)),
        low: startingPrice,
        close: startingPrice,
        volumeUsdt: Number(initialUsdt.toFixed(2)),
        tradeSide: 'buy' as const,
      },
    ];

    setWallet((prev) => ({
      ...prev,
      usdtBalance: Number((prev.usdtBalance - initialUsdt).toFixed(2)),
    }));

    const updatedPoolPlot: Plot = {
      ...plot,
      poolConfigured: true,
      poolSharePct: clampedPoolPct,
      creatorKeptPct,
      liquidityPoolUsdt: Number(initialUsdt.toFixed(2)),
      currentPrice: startingPrice,
      initialPriceUsdt: startingPrice,
      volume24hUsdt: Number((plot.volume24hUsdt + initialUsdt).toFixed(2)),
      priceHistory: launchHistory,
      lastTradedAt: now,
      lastTradeSide: 'buy',
    };

    setPlots((prev) =>
      prev.map((p) => (p.empireId === plot.empireId ? updatedPoolPlot : p))
    );
    void upsertEmpireInSupabase(updatedPoolPlot);

    const key = plot.empireId || plot.id;
    setHoldings((prev) => ({
      ...prev,
      [key]: {
        plotId: plot.id,
        shares: creatorKeptShares,
        avgEntryPrice: startingPrice,
        totalInvestedUsdt: 0,
      },
    }));

    setGlobalVolumeUsdt((prev) => Number((prev + initialUsdt).toFixed(2)));

    setActivities((prev) => [
      {
        id: `act-pool-${now}`,
        type: 'POOL',
        timestamp: now,
        empireId: key,
        coord: plot.coord,
        empireName: plot.empireName,
        ticker: plot.ticker,
        color: plot.color,
        usdtAmount: initialUsdt,
        sharesAmount: poolShares,
        actorWallet: wallet.address!,
        txSignature: generateSolanaTxSignature(),
        summary: `Launched ${clampedPoolPct}% Pool with ${formatUsdt(initialUsdt)} USDT on ${plot.empireName} ($${plot.ticker})`,
      },
      ...prev.slice(0, 59),
    ]);

    spawnArcadePopup(
      `POOL LIVE · ${formatUsdt(initialUsdt)}`,
      `${plot.empireName} ($${plot.ticker})`,
      'pool'
    );

    setCreatePoolPlotId(null);
    setIsProfileDrawerOpen(false);
    setActiveTab('map');
    setTradeInitialTab('buy');
    setSelectedPlotId(plot.id);

    return { ok: true };
  };

  const handleBuy = (plotId: string, grossUsdt: number) => {
    if (!wallet.connected || !wallet.address || grossUsdt <= 0 || grossUsdt > wallet.usdtBalance) {
      return;
    }

    const plot = plots.find((p) => p.id === plotId);
    if (!plot || !plot.claimed || plot.poolConfigured === false) return;

    const plotSupply = plot.totalSupply || TOTAL_PLOT_SUPPLY;
    const poolTotalShares = Math.round(((plot.poolSharePct ?? 98) / 100) * plotSupply);
    const maxAvail = Math.max(0, poolTotalShares - plot.circulatingCurveShares);
    const baseFloor =
      plot.initialPriceUsdt && plot.initialPriceUsdt > 0
        ? plot.initialPriceUsdt
        : BASE_FLOOR_PRICE_USDT;
    const slope = getEffectiveSlope(baseFloor, poolTotalShares);
    const quote = calculateBuyQuote(
      grossUsdt,
      plot.circulatingCurveShares,
      Boolean(referral.appliedReferrerCode),
      maxAvail,
      baseFloor,
      slope
    );

    if (quote.sharesReceived <= 0) return;

    const resolvedCreatorWallet = plot.isGenesis
      ? ADMIN_PHANTOM_WALLET
      : plot.creatorWallet || plot.ownerWallet || ADMIN_PHANTOM_WALLET;

    const splitTx = computeAtomicSplitPreview({
      creatorWallet: resolvedCreatorWallet,
      adminWallet,
      totalUsdt: grossUsdt,
    });

    const now = Date.now();
    const buyKey = plot.empireId || plot.id;
    const newLiquidity = Number((plot.liquidityPoolUsdt + quote.netCurveUsdt).toFixed(2));
    const newVolume = Number((plot.volume24hUsdt + grossUsdt).toFixed(2));
    const newCreatorRewardsTotal = Number(
      ((plot.creatorRewardsEarned ?? 0) + quote.creatorRewardUsdt).toFixed(6)
    );
    const buyOpen = plot.currentPrice;
    const buyClose = Number(quote.newPrice.toFixed(6));
    const wickPad = Math.max(1e-6, baseFloor * 0.02);
    const newHistory = [
      ...plot.priceHistory.slice(-47),
      {
        timestamp: now,
        price: buyClose,
        label: getTimeLabel(),
        open: buyOpen,
        high: Number((Math.max(buyOpen, buyClose) + wickPad).toFixed(6)),
        low: Number(Math.max(baseFloor, Math.min(buyOpen, buyClose) - wickPad * 0.5).toFixed(6)),
        close: buyClose,
        volumeUsdt: Number(grossUsdt.toFixed(2)),
        tradeSide: 'buy' as const,
      },
    ];

    const isSelfCreator =
      wallet.address === resolvedCreatorWallet ||
      (isAdmin && resolvedCreatorWallet === ADMIN_PHANTOM_WALLET);
    const netWalletDelta = isSelfCreator
      ? -grossUsdt + quote.creatorRewardUsdt
      : -grossUsdt;

    setWallet((prev) => ({
      ...prev,
      usdtBalance: Number(Math.max(0, prev.usdtBalance + netWalletDelta).toFixed(4)),
    }));

    setPlots((prev) =>
      prev.map((p) =>
        p.empireId === plot.empireId
          ? {
              ...p,
              creatorWallet: resolvedCreatorWallet,
              creatorRewardsEarned: newCreatorRewardsTotal,
              circulatingCurveShares: quote.newCurveShares,
              currentPrice: quote.newPrice,
              liquidityPoolUsdt: newLiquidity,
              volume24hUsdt: newVolume,
              priceHistory: newHistory,
              lastTradedAt: now,
              lastTradeSide: 'buy',
            }
          : p
      )
    );

    setRecentTradeFlash({ empireKey: buyKey, side: 'buy', nonce: now });
    setTimeout(() => {
      setRecentTradeFlash((curr) => (curr?.nonce === now ? null : curr));
    }, 900);

    setHoldings((prev) => {
      const existing = prev[buyKey];
      const prevShares = existing?.shares ?? 0;
      const prevInvested = existing?.totalInvestedUsdt ?? 0;
      const totalShares = prevShares + quote.sharesReceived;
      const totalInvested = prevInvested + grossUsdt;
      return {
        ...prev,
        [buyKey]: {
          plotId: plot.id,
          shares: totalShares,
          avgEntryPrice: totalShares > 0 ? totalInvested / totalShares : quote.newPrice,
          totalInvestedUsdt: totalInvested,
        },
      };
    });

    setTotalTxTaxesUsdt((prev) => Number((prev + quote.adminTaxUsdt).toFixed(4)));
    setGlobalVolumeUsdt((prev) => Number((prev + grossUsdt).toFixed(2)));

    const adminLedgerId = `led-buy-${now}`;
    setAdminLedger((prev) => [
      {
        id: adminLedgerId,
        source: 'TX_TAX',
        timestamp: now,
        usdtAmount: quote.adminTaxUsdt,
        plotCoord: plot.coord,
        empireName: plot.empireName,
        fromWallet: wallet.address!,
        routedTo: adminWallet,
        txSignature: splitTx.txSignature,
      },
      ...prev,
    ]);

    const rewardEntry: CreatorRewardEntry = {
      id: `cr-buy-${now}`,
      timestamp: now,
      empireId: buyKey,
      empireName: plot.empireName,
      ticker: plot.ticker,
      coord: plot.coord,
      tradeType: 'BUY',
      tradeUsdtAmount: grossUsdt,
      rewardUsdt: quote.creatorRewardUsdt,
      adminFeeUsdt: quote.adminTaxUsdt,
      poolUsdt: quote.netCurveUsdt,
      creatorWallet: resolvedCreatorWallet,
      traderWallet: wallet.address!,
      txSignature: splitTx.txSignature,
      onChainSubmitted: splitTx.onChainSubmitted,
    };

    setCreatorRewardLedger((prev) => [rewardEntry, ...prev.slice(0, 99)]);

    const activityId = `act-buy-${now}`;
    setActivities((prev) => [
      {
        id: activityId,
        type: 'BUY',
        timestamp: now,
        empireId: buyKey,
        coord: plot.coord,
        empireName: plot.empireName,
        ticker: plot.ticker,
        color: plot.color,
        usdtAmount: grossUsdt,
        sharesAmount: quote.sharesReceived,
        adminFeeUsdt: quote.adminTaxUsdt,
        creatorRewardUsdt: quote.creatorRewardUsdt,
        poolUsdt: quote.netCurveUsdt,
        creatorWallet: resolvedCreatorWallet,
        actorWallet: wallet.address!,
        txSignature: splitTx.txSignature,
        onChainSubmitted: splitTx.onChainSubmitted,
        summary: `Bought ${formatShares(quote.sharesReceived)} $${plot.ticker} for ${formatUsdt(
          grossUsdt
        )} on ${plot.coord}`,
      },
      ...prev.slice(0, 59),
    ]);

    void executeAtomicUsdtSplitTransfer({
      payerSecretKeyBase58: wallet.embeddedSecretKey,
      creatorWallet: resolvedCreatorWallet,
      adminWallet,
      totalUsdt: grossUsdt,
      isBuy: true,
    }).then((signedRes) => {
      const signedEntry: CreatorRewardEntry = {
        ...rewardEntry,
        txSignature: signedRes.txSignature,
        onChainSubmitted: signedRes.onChainSubmitted,
      };
      setCreatorRewardLedger((prev) =>
        prev.map((item) => (item.id === rewardEntry.id ? signedEntry : item))
      );
      setActivities((prev) =>
        prev.map((item) =>
          item.id === activityId
            ? {
                ...item,
                txSignature: signedRes.txSignature,
                onChainSubmitted: signedRes.onChainSubmitted,
              }
            : item
        )
      );
      setAdminLedger((prev) =>
        prev.map((item) =>
          item.id === adminLedgerId ? { ...item, txSignature: signedRes.txSignature } : item
        )
      );
      void recordCreatorRewardInSupabase(
        signedEntry,
        newCreatorRewardsTotal,
        newLiquidity,
        quote.newPrice
      );
    });

    spawnArcadePopup(
      `+${formatShares(quote.sharesReceived)} $${plot.ticker}`,
      `-${formatUsdt(grossUsdt)} USDT`,
      'buy'
    );
  };

  const handleSell = (plotId: string, sharesToSell: number) => {
    const plot = plots.find((p) => p.id === plotId);
    if (
      !plot ||
      !plot.claimed ||
      plot.poolConfigured === false ||
      !wallet.connected ||
      !wallet.address
    ) {
      return;
    }

    const holdingKey = plot.empireId || plot.id;
    const existing = holdings[holdingKey];
    const userOwnedShares = existing?.shares ?? 0;
    const adminOwnedShares = isAdmin ? plot.adminFreeShares : 0;
    const totalAvailableShares = userOwnedShares + adminOwnedShares;
    if (sharesToSell <= 0 || sharesToSell > totalAvailableShares) return;

    const sellFromUser = Math.min(userOwnedShares, sharesToSell);
    const sellFromAdmin = Math.max(0, sharesToSell - sellFromUser);

    const plotSupply = plot.totalSupply || TOTAL_PLOT_SUPPLY;
    const poolTotalShares = Math.round(((plot.poolSharePct ?? 98) / 100) * plotSupply);
    const baseFloor =
      plot.initialPriceUsdt && plot.initialPriceUsdt > 0
        ? plot.initialPriceUsdt
        : BASE_FLOOR_PRICE_USDT;
    const slope = getEffectiveSlope(baseFloor, poolTotalShares);

    const quote = calculateSellQuote(
      sharesToSell,
      plot.circulatingCurveShares,
      plot.liquidityPoolUsdt,
      Boolean(referral.appliedReferrerCode),
      baseFloor,
      slope
    );

    const resolvedCreatorWallet = plot.isGenesis
      ? ADMIN_PHANTOM_WALLET
      : plot.creatorWallet || plot.ownerWallet || ADMIN_PHANTOM_WALLET;

    const splitTx = computeAtomicSplitPreview({
      creatorWallet: resolvedCreatorWallet,
      adminWallet,
      totalUsdt: quote.grossPayoutUsdt,
    });

    const now = Date.now();
    const newLiquidity = Number(
      Math.max(0, plot.liquidityPoolUsdt - quote.grossPayoutUsdt).toFixed(2)
    );
    const newVolume = Number((plot.volume24hUsdt + quote.grossPayoutUsdt).toFixed(2));
    const newCreatorRewardsTotal = Number(
      ((plot.creatorRewardsEarned ?? 0) + quote.creatorRewardUsdt).toFixed(6)
    );
    const sellOpen = plot.currentPrice;
    const sellClose = Number(quote.newPrice.toFixed(6));
    const wickPad = Math.max(1e-6, baseFloor * 0.02);
    const newHistory = [
      ...plot.priceHistory.slice(-47),
      {
        timestamp: now,
        price: sellClose,
        label: getTimeLabel(),
        open: sellOpen,
        high: Number((Math.max(sellOpen, sellClose) + wickPad * 0.7).toFixed(6)),
        low: Number(Math.max(baseFloor, Math.min(sellOpen, sellClose) - wickPad).toFixed(6)),
        close: sellClose,
        volumeUsdt: Number(quote.grossPayoutUsdt.toFixed(2)),
        tradeSide: 'sell' as const,
      },
    ];

    const isSelfCreator =
      wallet.address === resolvedCreatorWallet ||
      (isAdmin && resolvedCreatorWallet === ADMIN_PHANTOM_WALLET);
    const creatorCredit = isSelfCreator ? quote.creatorRewardUsdt : 0;

    setWallet((prev) => ({
      ...prev,
      usdtBalance: Number((prev.usdtBalance + quote.netPayoutUsdt + creatorCredit).toFixed(4)),
    }));

    setPlots((prev) =>
      prev.map((p) =>
        p.empireId === plot.empireId
          ? {
              ...p,
              creatorWallet: resolvedCreatorWallet,
              creatorRewardsEarned: newCreatorRewardsTotal,
              adminFreeShares: Math.max(0, p.adminFreeShares - sellFromAdmin),
              circulatingCurveShares: quote.newCurveShares,
              currentPrice: quote.newPrice,
              liquidityPoolUsdt: newLiquidity,
              volume24hUsdt: newVolume,
              priceHistory: newHistory,
              lastTradedAt: now,
              lastTradeSide: 'sell',
            }
          : p
      )
    );

    const sellKey = plot.empireId || plot.id;
    setRecentTradeFlash({ empireKey: sellKey, side: 'sell', nonce: now });
    setTimeout(() => {
      setRecentTradeFlash((curr) => (curr?.nonce === now ? null : curr));
    }, 900);

    if (sellFromUser > 0 && existing) {
      setHoldings((prev) => {
        const remShares = Math.max(0, existing.shares - sellFromUser);
        const ratioLeft = existing.shares > 0 ? remShares / existing.shares : 0;
        return {
          ...prev,
          [holdingKey]: {
            ...existing,
            shares: remShares,
            totalInvestedUsdt: existing.totalInvestedUsdt * ratioLeft,
          },
        };
      });
    }

    setTotalTxTaxesUsdt((prev) => Number((prev + quote.adminTaxUsdt).toFixed(4)));
    setGlobalVolumeUsdt((prev) => Number((prev + quote.grossPayoutUsdt).toFixed(2)));

    const adminLedgerId = `led-sell-${now}`;
    setAdminLedger((prev) => [
      {
        id: adminLedgerId,
        source: 'TX_TAX',
        timestamp: now,
        usdtAmount: quote.adminTaxUsdt,
        plotCoord: plot.coord,
        empireName: plot.empireName,
        fromWallet: wallet.address!,
        routedTo: adminWallet,
        txSignature: splitTx.txSignature,
      },
      ...prev,
    ]);

    const rewardEntry: CreatorRewardEntry = {
      id: `cr-sell-${now}`,
      timestamp: now,
      empireId: holdingKey,
      empireName: plot.empireName,
      ticker: plot.ticker,
      coord: plot.coord,
      tradeType: 'SELL',
      tradeUsdtAmount: quote.grossPayoutUsdt,
      rewardUsdt: quote.creatorRewardUsdt,
      adminFeeUsdt: quote.adminTaxUsdt,
      poolUsdt: quote.netPayoutUsdt,
      creatorWallet: resolvedCreatorWallet,
      traderWallet: wallet.address!,
      txSignature: splitTx.txSignature,
      onChainSubmitted: splitTx.onChainSubmitted,
    };

    setCreatorRewardLedger((prev) => [rewardEntry, ...prev.slice(0, 99)]);

    const activityId = `act-sell-${now}`;
    setActivities((prev) => [
      {
        id: activityId,
        type: 'SELL',
        timestamp: now,
        empireId: holdingKey,
        coord: plot.coord,
        empireName: plot.empireName,
        ticker: plot.ticker,
        color: plot.color,
        usdtAmount: quote.netPayoutUsdt,
        sharesAmount: sharesToSell,
        adminFeeUsdt: quote.adminTaxUsdt,
        creatorRewardUsdt: quote.creatorRewardUsdt,
        poolUsdt: quote.netPayoutUsdt,
        creatorWallet: resolvedCreatorWallet,
        actorWallet: wallet.address!,
        txSignature: splitTx.txSignature,
        onChainSubmitted: splitTx.onChainSubmitted,
        summary: `Sold ${formatShares(sharesToSell)} $${plot.ticker} for ${formatUsdt(
          quote.netPayoutUsdt
        )} on ${plot.coord}`,
      },
      ...prev.slice(0, 59),
    ]);

    void executeAtomicUsdtSplitTransfer({
      payerSecretKeyBase58: wallet.embeddedSecretKey,
      creatorWallet: resolvedCreatorWallet,
      adminWallet,
      totalUsdt: quote.grossPayoutUsdt,
      isBuy: false,
    }).then((signedRes) => {
      const signedEntry: CreatorRewardEntry = {
        ...rewardEntry,
        txSignature: signedRes.txSignature,
        onChainSubmitted: signedRes.onChainSubmitted,
      };
      setCreatorRewardLedger((prev) =>
        prev.map((item) => (item.id === rewardEntry.id ? signedEntry : item))
      );
      setActivities((prev) =>
        prev.map((item) =>
          item.id === activityId
            ? {
                ...item,
                txSignature: signedRes.txSignature,
                onChainSubmitted: signedRes.onChainSubmitted,
              }
            : item
        )
      );
      setAdminLedger((prev) =>
        prev.map((item) =>
          item.id === adminLedgerId ? { ...item, txSignature: signedRes.txSignature } : item
        )
      );
      void recordCreatorRewardInSupabase(
        signedEntry,
        newCreatorRewardsTotal,
        newLiquidity,
        quote.newPrice
      );
    });

    spawnArcadePopup(
      `+${formatUsdt(quote.netPayoutUsdt)} USDT`,
      `-${formatShares(sharesToSell)} $${plot.ticker}`,
      'sell'
    );
  };

  const handleDisconnectWallet = () => {
    clearWalletSession();
    void signOutSupabase();
    setWallet({
      connected: false,
      provider: null,
      address: null,
      usdtBalance: 0,
      chainLabel: 'Disconnected',
    });
  };

  const handleDepositUsdt = (amount: number) => {
    setWallet((prev) => ({
      ...prev,
      usdtBalance: Number((prev.usdtBalance + amount).toFixed(2)),
    }));
  };

  const handleWithdrawUsdt = (toAddress: string, amount: number) => {
    if (!toAddress || toAddress.length < 16) {
      return { ok: false, error: 'Enter a valid destination Solana wallet address.' };
    }
    if (amount <= 0) {
      return { ok: false, error: 'Enter a valid USDT amount.' };
    }
    if (amount > wallet.usdtBalance) {
      return { ok: false, error: 'Insufficient USDT balance.' };
    }
    setWallet((prev) => ({
      ...prev,
      usdtBalance: Number((prev.usdtBalance - amount).toFixed(2)),
    }));
    return { ok: true };
  };

  const handleSimulateReferredTrade = () => {
    const tradeAmount = 200;
    const commission = tradeAmount * REFERRAL_COMMISSION_PCT;
    setReferral((prev) => ({
      ...prev,
      referredTradersCount: prev.referredTradersCount + 1,
      referredVolumeUsdt: prev.referredVolumeUsdt + tradeAmount,
      commissionEarnedUsdt: Number((prev.commissionEarnedUsdt + commission).toFixed(2)),
    }));
    if (wallet.connected) {
      setWallet((prev) => ({
        ...prev,
        usdtBalance: Number((prev.usdtBalance + commission).toFixed(2)),
      }));
    }
  };

  const handleWithdrawAllToPhantom = () => {
    if (!isAdmin) return;
    const available = Math.max(
      0,
      Number((totalMintFeesUsdt + totalTxTaxesUsdt - withdrawnUsdt).toFixed(2))
    );
    if (available <= 0) return;

    const now = Date.now();
    const txSignature = generateSolanaTxSignature();
    setWithdrawnUsdt((prev) => Number((prev + available).toFixed(2)));
    setPhantomPayouts((prev) => [
      {
        id: `ph-withdraw-${now}`,
        timestamp: now,
        kind: 'WITHDRAW_USDT',
        usdtAmount: available,
        toAddress: adminWallet,
        txSignature,
      },
      ...prev,
    ]);
    spawnArcadePopup(
      `+${formatUsdt(available)} PHANTOM`,
      `Sent to ${shortenAddress(adminWallet)}`,
      'buy'
    );
  };

  const handleSellAdminSharesToPhantom = (plotId: string) => {
    if (!isAdmin) return;
    const plot = plots.find((p) => p.id === plotId);
    if (!plot || !plot.claimed || plot.adminFreeShares <= 0 || plot.liquidityPoolUsdt <= 0) {
      return;
    }

    const sharesToSell = plot.adminFreeShares;
    const plotSupply = plot.totalSupply || TOTAL_PLOT_SUPPLY;
    const poolTotalShares = Math.round(((plot.poolSharePct ?? 98) / 100) * plotSupply);
    const baseFloor =
      plot.initialPriceUsdt && plot.initialPriceUsdt > 0
        ? plot.initialPriceUsdt
        : BASE_FLOOR_PRICE_USDT;
    const slope = getEffectiveSlope(baseFloor, poolTotalShares);
    const quote = calculateSellQuote(
      sharesToSell,
      plot.circulatingCurveShares,
      plot.liquidityPoolUsdt,
      false,
      baseFloor,
      slope
    );
    if (quote.grossPayoutUsdt <= 0) return;

    const now = Date.now();
    const txSignature = generateSolanaTxSignature();
    const newLiquidity = Number(
      Math.max(0, plot.liquidityPoolUsdt - quote.grossPayoutUsdt).toFixed(2)
    );
    const newVolume = Number((plot.volume24hUsdt + quote.grossPayoutUsdt).toFixed(2));
    const wickPad = Math.max(1e-6, baseFloor * 0.02);
    const newHistory = [
      ...plot.priceHistory.slice(-47),
      {
        timestamp: now,
        price: Number(quote.newPrice.toFixed(6)),
        label: getTimeLabel(),
        open: plot.currentPrice,
        high: Number((Math.max(plot.currentPrice, quote.newPrice) + wickPad * 0.7).toFixed(6)),
        low: Number(Math.max(baseFloor, Math.min(plot.currentPrice, quote.newPrice) - wickPad).toFixed(6)),
        close: Number(quote.newPrice.toFixed(6)),
        volumeUsdt: Number(quote.grossPayoutUsdt.toFixed(2)),
        tradeSide: 'sell' as const,
      },
    ];

    setPlots((prev) =>
      prev.map((p) =>
        p.empireId === plot.empireId
          ? {
              ...p,
              adminFreeShares: 0,
              circulatingCurveShares: quote.newCurveShares,
              currentPrice: quote.newPrice,
              liquidityPoolUsdt: newLiquidity,
              volume24hUsdt: newVolume,
              priceHistory: newHistory,
              lastTradedAt: now,
              lastTradeSide: 'sell',
            }
          : p
      )
    );

    setGlobalVolumeUsdt((prev) => Number((prev + quote.grossPayoutUsdt).toFixed(2)));
    setPhantomPayouts((prev) => [
      {
        id: `ph-sell-${now}`,
        timestamp: now,
        kind: 'SELL_SHARES',
        usdtAmount: quote.grossPayoutUsdt,
        sharesSold: sharesToSell,
        empireName: plot.empireName,
        ticker: plot.ticker,
        toAddress: adminWallet,
        txSignature,
      },
      ...prev,
    ]);

    setActivities((prev) => [
      {
        id: `act-admin-sell-${now}`,
        type: 'SELL',
        timestamp: now,
        empireId: plot.empireId || plot.id,
        coord: plot.coord,
        empireName: plot.empireName,
        ticker: plot.ticker,
        color: plot.color,
        usdtAmount: quote.grossPayoutUsdt,
        sharesAmount: sharesToSell,
        actorWallet: adminWallet,
        txSignature,
        summary: `Admin liquidated 2% $${plot.ticker} (${formatUsdt(quote.grossPayoutUsdt)}) → Phantom`,
      },
      ...prev.slice(0, 59),
    ]);

    spawnArcadePopup(
      `+${formatUsdt(quote.grossPayoutUsdt)} PHANTOM`,
      `Sold 2% $${plot.ticker}`,
      'sell'
    );
  };

  const handleResetArena = () => {
    if (!isAdmin) return;
    const freshGrid = createInitialGrid();
    setPlots(freshGrid);
    setActivities(createInitialActivities());
    setAdminLedger(createInitialAdminLedger());
    setCreatorRewardLedger([]);
    setTotalMintFeesUsdt(0);
    setTotalTxTaxesUsdt(2.13);
    setWithdrawnUsdt(0);
    setPhantomPayouts([]);
    setGlobalVolumeUsdt(freshGrid.reduce((acc, p) => acc + p.volume24hUsdt, 0));
    setHoldings({});
    setLastRaid(null);
    setSelectedPlotId(null);
    setRaidCountdownSec(RAID_INTERVAL_SECONDS);
  };

  const selectedPlot = useMemo(
    () => plots.find((p) => p.id === selectedPlotId) ?? null,
    [plots, selectedPlotId]
  );

  const mintTargetPlot = useMemo(
    () => plots.find((p) => p.id === mintTargetPlotId) ?? null,
    [plots, mintTargetPlotId]
  );

  const createPoolTargetPlot = useMemo(
    () => plots.find((p) => p.id === createPoolPlotId) ?? null,
    [plots, createPoolPlotId]
  );

  const unclaimedPlots = useMemo(
    () => plots.filter((p) => !p.claimed),
    [plots]
  );

  const rankedEmpires = useMemo(() => {
    const unique = new Map<string, Plot>();
    for (const p of plots) {
      if (p.claimed && p.poolConfigured !== false) {
        const key = p.empireId || p.id;
        if (!unique.has(key)) unique.set(key, p);
      }
    }
    return Array.from(unique.values()).sort((a, b) => b.volume24hUsdt - a.volume24hUsdt);
  }, [plots]);

  const isEmpireDetailOpen = Boolean(
    selectedPlot && selectedPlot.claimed && selectedPlot.poolConfigured !== false
  );

  return (
    <div className="min-h-screen bg-[#15161b] cyber-grid-bg text-slate-100">
      {/* Global Arcade Floating Pop-up Feedback (+Shares / +$USDT) */}
      <div className="pointer-events-none fixed top-[74px] left-1/2 -translate-x-1/2 z-[60] flex flex-col items-center gap-1.5">
        <AnimatePresence>
          {arcadePopups.map((pop) => (
            <motion.div
              key={pop.id}
              initial={{ opacity: 0, y: 14, scale: 0.85 }}
              animate={{ opacity: 1, y: -12, scale: 1 }}
              exit={{ opacity: 0, y: -38, scale: 0.92 }}
              transition={{ duration: 0.75, ease: 'easeOut' }}
              className={`px-3.5 py-1.5 rounded-xl border font-mono text-xs font-extrabold shadow-2xl flex items-center gap-2 whitespace-nowrap ${
                pop.tone === 'buy'
                  ? 'bg-[#4ade80] border-emerald-100 text-[#15161b] shadow-[0_0_24px_rgba(74,222,128,0.5)]'
                  : pop.tone === 'sell'
                    ? 'bg-[#f87171] border-red-100 text-[#15161b] shadow-[0_0_24px_rgba(248,113,113,0.5)]'
                    : pop.tone === 'pool'
                      ? 'bg-[#facc15] border-yellow-100 text-[#15161b] shadow-[0_0_24px_rgba(250,204,21,0.5)]'
                      : 'bg-[#4ade80] border-emerald-100 text-[#15161b] shadow-[0_0_24px_rgba(74,222,128,0.5)]'
              }`}
            >
              <span>{pop.text}</span>
              <span className="opacity-80 text-[10px]">{pop.subtext}</span>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>

      {isEmpireDetailOpen && selectedPlot ? (
        /* Dedicated Full-Screen Scrollable Empire Detail Page */
        <TradePanel
          plot={selectedPlot}
          allEmpires={rankedEmpires}
          activities={activities}
          initialTab={tradeInitialTab}
          onSelectEmpire={(plotId) => {
            setSelectedPlotId(plotId);
            if (typeof window !== 'undefined') {
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }
          }}
          onClose={() => setSelectedPlotId(null)}
          wallet={wallet}
          holding={effectiveHoldings[selectedPlot.empireId || selectedPlot.id]}
          adminWallet={adminWallet}
          hasActiveReferrer={Boolean(referral.appliedReferrerCode)}
          onBuy={handleBuy}
          onSell={handleSell}
          onOpenWalletModal={() => setIsLoginModalOpen(true)}
          onOpenProfileDrawer={() => {
            setProfileInitialTab('held');
            setIsProfileDrawerOpen(true);
          }}
        />
      ) : (
        <div className="pb-28">
          <Header
            globalVolumeUsdt={globalVolumeUsdt}
            wallet={wallet}
            isAdmin={isAdmin}
            onOpenLoginModal={() => setIsLoginModalOpen(true)}
            onOpenProfileDrawer={() => {
              setProfileInitialTab('held');
              setIsProfileDrawerOpen(true);
            }}
            onOpenReferralModal={() => setIsReferralModalOpen(true)}
            onOpenAdminTreasury={() => {
              if (isAdmin) setIsAdminTreasuryModalOpen(true);
            }}
          />

          <main className="max-w-[1440px] mx-auto px-3 sm:px-6 pt-3.5 pb-4 flex flex-col gap-4">
            <LiveTicker events={activities} />

            {activeTab === 'map' && (
              <WarMap
                plots={plots}
                selectedPlotId={selectedPlotId}
                onSelectPlot={handleSelectPlot}
                onOpenMintPicker={handleOpenMintPicker}
                raidCountdownSec={raidCountdownSec}
                onSimulateRaid={triggerRaid}
                lastRaid={lastRaid}
                recentlyFlippedIds={recentlyFlippedIds}
                recentTradeFlash={recentTradeFlash}
                wallet={wallet}
                holdings={effectiveHoldings}
              />
            )}

            {activeTab === 'leaderboard' && (
              <LeaderboardView
                plots={plots}
                holdings={effectiveHoldings}
                wallet={wallet}
                onInspectPlot={(plot) => {
                  setActiveTab('map');
                  handleSelectPlot(plot, 'buy');
                }}
                onOpenWalletModal={() => setIsLoginModalOpen(true)}
              />
            )}

            {activeTab === 'admin' && isAdmin && (
              <AdminVault
                plots={plots}
                adminWallet={adminWallet}
                totalMintFeesUsdt={totalMintFeesUsdt}
                totalTxTaxesUsdt={totalTxTaxesUsdt}
                withdrawnUsdt={withdrawnUsdt}
                ledger={adminLedger}
                phantomPayouts={phantomPayouts}
                onWithdrawAllToPhantom={handleWithdrawAllToPhantom}
                onSellAdminSharesToPhantom={handleSellAdminSharesToPhantom}
                onResetArena={handleResetArena}
              />
            )}
          </main>

          <BottomNavDock
            activeTab={activeTab}
            onSelectTab={handleSelectTab}
            onTriggerCreate={handleOpenMintPicker}
            isAdmin={isAdmin}
          />
        </div>
      )}

      <MintModal
        plot={mintTargetPlot}
        plots={plots}
        unclaimedPlots={unclaimedPlots}
        onSelectPlotId={(id) => setMintTargetPlotId(id)}
        onClose={() => setMintTargetPlotId(null)}
        wallet={wallet}
        adminWallet={adminWallet}
        onMintPlot={handleMintPlot}
        onOpenWalletCreatedEmpires={() => {
          setMintTargetPlotId(null);
          setProfileInitialTab('created');
          setIsProfileDrawerOpen(true);
        }}
        onOpenCreatePoolForPlot={(plotId) => {
          setMintTargetPlotId(null);
          setCreatePoolPlotId(plotId);
        }}
        onOpenWalletModal={() => setIsLoginModalOpen(true)}
      />

      <CreatePoolModal
        plot={createPoolTargetPlot}
        wallet={wallet}
        adminWallet={adminWallet}
        onClose={() => setCreatePoolPlotId(null)}
        onLaunchLiquidityPool={handleLaunchLiquidityPool}
      />

      <WalletModal
        isOpen={isLoginModalOpen}
        onClose={() => setIsLoginModalOpen(false)}
        onConnect={(newWallet) => {
          setWallet(newWallet);
          saveWalletSession(newWallet);
          if (!hasBackedUpWalletKey(newWallet.address)) {
            setIsBackupModalOpen(true);
          }
        }}
      />

      <BackupKeyModal
        isOpen={isBackupModalOpen}
        wallet={wallet}
        onConfirmBackup={() => {
          markWalletKeyBackedUp(wallet.address);
          setIsBackupModalOpen(false);
        }}
      />

      <ProfileWalletDrawer
        isOpen={isProfileDrawerOpen}
        isAdmin={isAdmin}
        initialTab={profileInitialTab}
        onClose={() => setIsProfileDrawerOpen(false)}
        wallet={wallet}
        plots={plots}
        holdings={effectiveHoldings}
        creatorRewardLedger={creatorRewardLedger}
        onDisconnect={handleDisconnectWallet}
        onDepositUsdt={handleDepositUsdt}
        onWithdrawUsdt={handleWithdrawUsdt}
        onTradeEmpire={(plot, tab) => {
          setActiveTab('map');
          handleSelectPlot(plot, tab);
        }}
        onOpenCreatePool={(plotId) => setCreatePoolPlotId(plotId)}
        onOpenMintModal={handleOpenMintPicker}
      />

      <ReferralModal
        isOpen={isReferralModalOpen}
        onClose={() => setIsReferralModalOpen(false)}
        referral={referral}
        onApplyReferrerCode={(code) =>
          setReferral((prev) => ({ ...prev, appliedReferrerCode: code }))
        }
        onSimulateReferredTrade={handleSimulateReferredTrade}
      />

      {isAdmin && (
        <AdminTreasuryModal
          isOpen={isAdminTreasuryModalOpen}
          isAdmin={isAdmin}
          onClose={() => setIsAdminTreasuryModalOpen(false)}
          plots={plots}
          adminWallet={adminWallet}
          totalMintFeesUsdt={totalMintFeesUsdt}
          totalTxTaxesUsdt={totalTxTaxesUsdt}
          withdrawnUsdt={withdrawnUsdt}
          onWithdrawAllToPhantom={handleWithdrawAllToPhantom}
          onOpenFullAdminVault={() => handleSelectTab('admin')}
        />
      )}
    </div>
  );
}
