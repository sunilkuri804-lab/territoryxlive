import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { usePrivy } from '@privy-io/react-auth';
import {
  useCreateWallet as usePrivyCreateSolanaWallet,
  useSignTransaction as usePrivySolanaSignTransaction,
  useWallets as usePrivySolanaWallets,
} from '@privy-io/react-auth/solana';
import {
  ADMIN_EMAIL,
  BASE_FLOOR_PRICE_USDT,
  BONDING_CURVE_CAP_SHARES,
  getAdminWallet,
  isLegacyPurgedWallet,
  isSafeImageUrl,
  MIN_SOL_FOR_GAS,
  setActiveAdminWallet,
  TOTAL_PLOT_SUPPLY,
} from './config/constants';
import {
  ActiveTab,
  ActivityEvent,
  AdminLedgerEntry,
  AdminPayoutEntry,
  CreatorRewardEntry,
  Plot,
  SupabaseUserHolding,
  UserHolding,
  WalletState,
} from './types/territory';
import {
  calculateBuyQuote,
  calculateSellQuote,
  formatShares,
  formatUsdt,
  getEffectiveSlope,
  shortenAddress,
} from './utils/bondingCurve';
import {
  clearWalletSession,
  createPrivyEmbeddedWalletAsync,
  decodeBase58,
  hasBackedUpWalletKey,
  loadPersistentWalletSession,
  markWalletKeyBackedUp,
  saveWalletSession,
} from './utils/embeddedWallet';
import {
  fetchSolanaMainnetBalances,
  readCachedSolBalance,
  saveCachedSolBalance,
} from './utils/solanaBalance';
import { fetchLiveSolUsdPrice, useSolUsdPrice } from './utils/solPrice';
import {
  executeJupiterSwap,
  JupiterQuoteResponse,
  SwapDirection,
} from './utils/jupiterSwap';
import {
  executeVerifiedWithdrawSolTx,
  executeVerifiedWithdrawUsdcTx,
  formatSolanaTxError,
  isTransientRpcError,
  PrivySignAndSendFn,
  withRpcRetry,
} from './utils/solanaSplitTx';
import {
  buildPriceHistoryFromTrades,
  ensureAdmin2PercentHoldingInSupabase,
  ensureSeededEmpiresInSupabase,
  fetchAdminPayoutsFromSupabase,
  fetchAdminVaultHoldingsFromSupabase,
  fetchAdminWalletFromSupabase,
  fetchEmpiresFromSupabase,
  fetchTotalAdminFeesFromSupabase,
  fetchTradeActivitiesFromSupabase,
  fetchUserHoldingsFromSupabase,
  isSupabaseConfigured,
  mapTradeRowToActivityAndReward,
  recordAdminPayoutInSupabase,
  recordCreatorRewardInSupabase,
  restoreSupabaseSession,
  saveAdminWalletToSupabase,
  signOutSupabase,
  subscribeToSupabaseLiveSync,
  updateEmpireWarBoostInSupabase,
  upsertEmpireInSupabase,
  upsertUserHoldingInSupabase,
} from './utils/supabaseClient';
import {
  ADMIN_ALLOCATED_PCT,
  ADMIN_ALLOCATED_SHARES,
  createInitialActivities,
  createInitialAdminLedger,
  createInitialGrid,
  SEED_CURVE_SHARE_PCT,
} from './utils/initialState';
import { AuthGateScreen } from './components/AuthGateScreen';
import { Header } from './components/Header';
import { HowItWorksModal } from './components/HowItWorksModal';
import { SocialSubTab, WarMap } from './components/WarMap';
import { TradePanel } from './components/TradePanel';
import { MintModal } from './components/MintModal';
import { WalletModal } from './components/WalletModal';
import { BackupKeyModal } from './components/BackupKeyModal';
import { ProfileWalletDrawer } from './components/ProfileWalletDrawer';
import { AdminVault } from './components/AdminVault';
import { AdminTreasuryModal } from './components/AdminTreasuryModal';
import { EmpireFieldGrid } from './components/EmpireFieldGrid';
import { BottomNavDock } from './components/BottomNavDock';
import { TrophyLeaderboardView } from './components/TrophyLeaderboardView';
import { WalletPortfolioView } from './components/WalletPortfolioView';
import { WarChallengeModal } from './components/WarChallengeModal';
import { useGlobalClock } from './context/GlobalClockContext';
import {
  buySharesOnChain,
  checkDevnetSolBalance,
  createEmpireOnChain,
  deriveEmpireIdU64,
  deriveEmpirePoolPda,
  OFFICIAL_ADMIN_WALLET,
  type PrivySignTransactionFn,
  sellSharesOnChain,
  setWarWinnerOnChain,
  SOLANA_DEVNET_RPCS,
} from './lib/territoryContract';
import { EmpireWar } from './types/war';
import {
  getWinnerEmpireWarVolume,
  resolveEmpireFeeProfile,
} from './utils/warFeeRules';
import {
  activateWar,
  applyTradeVolumeToWars,
  buildWarChallenge,
  declineWar,
  fetchRelevantWarsForApp,
  loadLocalWars,
  saveLocalWars,
  settleExpiredWarsInList,
  syncWarToBackend,
} from './utils/warService';

const FIELD_ROW_LABELS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'];

function getTimeLabel(): string {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('map');
  const [adminWallet, setAdminWallet] = useState<string>(() => getAdminWallet());

  // All Empires, 10x10 Field plots, trades, and share holdings live exclusively in Supabase (zero localStorage)
  const [plots, setPlots] = useState<Plot[]>(() => createInitialGrid(true));
  const [activities, setActivities] = useState<ActivityEvent[]>(() => createInitialActivities());
  const [adminLedger, setAdminLedger] = useState<AdminLedgerEntry[]>(() =>
    createInitialAdminLedger()
  );
  const [creatorRewardLedger, setCreatorRewardLedger] = useState<CreatorRewardEntry[]>([]);
  const [totalTxTaxesUsdt, setTotalTxTaxesUsdt] = useState<number>(0);
  const [withdrawnUsdt, setWithdrawnUsdt] = useState<number>(0);
  const [phantomPayouts, setPhantomPayouts] = useState<AdminPayoutEntry[]>([]);
  const [globalVolumeUsdt, setGlobalVolumeUsdt] = useState<number>(0);
  const [holdings, setHoldings] = useState<Record<string, UserHolding>>({});
  const [adminHoldings, setAdminHoldings] = useState<SupabaseUserHolding[]>([]);
  const holdingsRef = React.useRef<Record<string, UserHolding>>(holdings);
  const tradeInFlightRef = React.useRef<Set<string>>(new Set());
  const settlingWarIdsRef = React.useRef<Set<string>>(new Set());
  useEffect(() => {
    holdingsRef.current = holdings;
  }, [holdings]);

  const [wallet, setWallet] = useState<WalletState>(() => loadPersistentWalletSession());
  const {
    ready: privyReady,
    authenticated: privyAuthenticated,
    user: privyUser,
    logout: privyLogout,
  } = usePrivy();
  const {
    ready: privySolanaWalletsReady,
    wallets: privySolanaWallets,
  } = usePrivySolanaWallets();
  const { createWallet: createPrivySolanaWallet } = usePrivyCreateSolanaWallet();
  const { signTransaction: privySignSolanaTx } = usePrivySolanaSignTransaction();
  const privySolanaWalletsRef = React.useRef(privySolanaWallets);
  const privyUserRef = React.useRef(privyUser);
  const preferredSolanaWalletAddrRef = React.useRef<string | null>(null);
  const creatingSolanaWalletRef = React.useRef(false);
  useEffect(() => {
    privySolanaWalletsRef.current = privySolanaWallets;
  }, [privySolanaWallets]);
  useEffect(() => {
    privyUserRef.current = privyUser;
  }, [privyUser]);
  const solUsdPrice = useSolUsdPrice();

  // Returns all unique Privy embedded Solana wallets from `user.linkedAccounts`,
  // sorted strictly by `walletIndex` ascending so `walletIndex === 0` is always first.
  const getSortedEmbeddedSolanaAccounts = useCallback(
    (
      linkedAccounts?: ReadonlyArray<unknown>
    ): Array<{ address: string; walletIndex: number }> => {
      const seen = new Set<string>();
      const embedded: Array<{ address: string; walletIndex: number }> = [];
      for (const raw of linkedAccounts ?? []) {
        const a = raw as {
          type?: string;
          chainType?: string;
          walletClientType?: string;
          walletIndex?: number | null;
          address?: string;
        };
        if (
          a &&
          a.type === 'wallet' &&
          a.chainType === 'solana' &&
          a.walletClientType === 'privy' &&
          typeof a.address === 'string' &&
          a.address.length >= 32 &&
          !seen.has(a.address)
        ) {
          seen.add(a.address);
          embedded.push({
            address: a.address,
            walletIndex: typeof a.walletIndex === 'number' ? a.walletIndex : 0,
          });
        }
      }
      embedded.sort((a, b) => (a.walletIndex ?? 0) - (b.walletIndex ?? 0));
      return embedded;
    },
    []
  );

  // Returns all unique Privy embedded Solana wallet addresses sorted by `walletIndex` ascending.
  const getLinkedSolanaAddresses = useCallback((): string[] => {
    return getSortedEmbeddedSolanaAccounts(privyUserRef.current?.linkedAccounts).map(
      (acct) => acct.address
    );
  }, [getSortedEmbeddedSolanaAccounts]);

  // Wallet selection priority (for both `useWallets()` and `signTransaction`):
  // 1) ALWAYS OFFICIAL_ADMIN_WALLET (Ux5pVkJVC5LV6Xqk48j7F8Siu8kJ3ymbT7hto9PDJAs) if present
  // 2) First Privy embedded Solana wallet sorted by `walletIndex` ascending (`walletIndex === 0`)
  // 3) Remaining embedded wallets in ascending `walletIndex` order
  // 4) Cached preferred wallet / `wallets[0]`
  const pickPrimarySolanaWallet = useCallback(() => {
    const list = privySolanaWalletsRef.current;
    if (list.length === 0) return undefined;
    const sortedEmbedded = getSortedEmbeddedSolanaAccounts(
      privyUserRef.current?.linkedAccounts
    );
    const adminWalletMatch = list.find((w) => w.address === OFFICIAL_ADMIN_WALLET);
    if (adminWalletMatch) return adminWalletMatch;
    for (const acct of sortedEmbedded) {
      const matched = list.find((w) => w.address === acct.address);
      if (matched) return matched;
    }
    if (preferredSolanaWalletAddrRef.current) {
      const preferredMatch = list.find(
        (w) => w.address === preferredSolanaWalletAddrRef.current
      );
      if (preferredMatch) return preferredMatch;
    }
    return list[0];
  }, [getSortedEmbeddedSolanaAccounts]);

  const getPrivySolanaSignTx = useCallback((): PrivySignTransactionFn | undefined => {
    const activeSolanaWallet = pickPrimarySolanaWallet();
    if (!activeSolanaWallet) return undefined;
    return async (unsignedBytes: Uint8Array) => {
      const { signedTransaction } = await privySignSolanaTx({
        transaction: new Uint8Array(unsignedBytes),
        wallet: activeSolanaWallet,
        chain: 'solana:devnet',
        options: { uiOptions: { showWalletUIs: false } },
      });
      return { signedTransaction };
    };
  }, [pickPrimarySolanaWallet, privySignSolanaTx]);

  // Resolves the user's preferred Privy embedded Solana wallet so Anchor instructions always
  // receive a valid `signTransaction` handler. Prioritizes OFFICIAL_ADMIN_WALLET, then highest
  // SOL balance / first linked Solana wallet. NEVER creates a new wallet if one already exists
  // in `wallets` or `user.linkedAccounts`, and NEVER uses `createAdditional: true`.
  const ensurePrivySolanaSignTx = useCallback(async (): Promise<{
    walletAddress?: string;
    signTx?: PrivySignTransactionFn;
  }> => {
    const linkedAddrs = getLinkedSolanaAddresses();
    const expectedPrimaryAddr = linkedAddrs.includes(OFFICIAL_ADMIN_WALLET)
      ? OFFICIAL_ADMIN_WALLET
      : linkedAddrs[0];
    let targetSolanaWallet = pickPrimarySolanaWallet();

    // If the `walletIndex === 0` (or OFFICIAL_ADMIN_WALLET) embedded wallet is linked in Privy
    // but not hydrated into `useWallets()` yet, wait briefly for that exact wallet object.
    if (
      privyAuthenticated &&
      (!targetSolanaWallet ||
        (expectedPrimaryAddr && targetSolanaWallet.address !== expectedPrimaryAddr))
    ) {
      for (let i = 0; i < 6; i++) {
        await new Promise((r) => setTimeout(r, 200));
        targetSolanaWallet = pickPrimarySolanaWallet();
        if (
          targetSolanaWallet &&
          (!expectedPrimaryAddr || targetSolanaWallet.address === expectedPrimaryAddr)
        ) {
          break;
        }
      }
    }

    const hasExistingSolanaWallet =
      privySolanaWalletsRef.current.length > 0 || linkedAddrs.length > 0;

    if (
      !targetSolanaWallet &&
      !hasExistingSolanaWallet &&
      privyAuthenticated &&
      !creatingSolanaWalletRef.current
    ) {
      creatingSolanaWalletRef.current = true;
      try {
        await createPrivySolanaWallet();
        for (let i = 0; i < 8 && !targetSolanaWallet; i++) {
          await new Promise((r) => setTimeout(r, 200));
          targetSolanaWallet = pickPrimarySolanaWallet();
        }
      } catch {
        // Ignore if wallet already exists or creation unavailable
      } finally {
        creatingSolanaWalletRef.current = false;
      }
    }

    if (!targetSolanaWallet) {
      return {};
    }

    const signTx: PrivySignTransactionFn = async (unsignedBytes: Uint8Array) => {
      const { signedTransaction } = await privySignSolanaTx({
        transaction: new Uint8Array(unsignedBytes),
        wallet: targetSolanaWallet!,
        chain: 'solana:devnet',
        options: { uiOptions: { showWalletUIs: false } },
      });
      return { signedTransaction };
    };

    return {
      walletAddress: targetSolanaWallet.address,
      signTx,
    };
  }, [
    pickPrimarySolanaWallet,
    getLinkedSolanaAddresses,
    privyAuthenticated,
    createPrivySolanaWallet,
    privySignSolanaTx,
  ]);

  const [selectedPlotId, setSelectedPlotId] = useState<string | null>(null);
  const [arenaSubTab, setArenaSubTab] = useState<SocialSubTab>('arena');
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [tradeInitialTab, setTradeInitialTab] = useState<'buy' | 'sell'>('buy');
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [targetFieldPlot, setTargetFieldPlot] = useState<{
    coord: string;
    row: number;
    col: number;
  } | null>(null);
  const [isHowItWorksOpen, setIsHowItWorksOpen] = useState(false);
  const [isLoginModalOpen, setIsLoginModalOpen] = useState(false);
  const [isBackupModalOpen, setIsBackupModalOpen] = useState(false);
  const [isProfileDrawerOpen, setIsProfileDrawerOpen] = useState(false);
  const [profileInitialAction, setProfileInitialAction] = useState<'none' | 'deposit'>('none');
  const [walletPortfolioAction, setWalletPortfolioAction] = useState<'none' | 'deposit' | 'receive'>('none');
  const [isAdminTreasuryModalOpen, setIsAdminTreasuryModalOpen] = useState(false);

  const [recentTradeFlash, setRecentTradeFlash] = useState<{
    empireKey: string;
    side: 'buy' | 'sell';
    nonce: number;
  } | null>(null);
  const [arcadePopups, setArcadePopups] = useState<
    Array<{ id: number; text: string; subtext: string; tone: 'buy' | 'sell' | 'mint' }>
  >([]);

  const spawnArcadePopup = useCallback(
    (text: string, subtext: string, tone: 'buy' | 'sell' | 'mint') => {
      const id = Date.now() + Math.random();
      setArcadePopups((prev) => [...prev.slice(-3), { id, text, subtext, tone }]);
      setTimeout(() => {
        setArcadePopups((prev) => prev.filter((item) => item.id !== id));
      }, 1750);
    },
    []
  );

  // High-scale 1v1 Empire Wars state (single global 1s clock, zero per-war intervals)
  const { now: globalNow } = useGlobalClock();
  const [wars, setWars] = useState<EmpireWar[]>(() => loadLocalWars());
  const [isWarChallengeModalOpen, setIsWarChallengeModalOpen] = useState(false);
  const [challengeTargetDefender, setChallengeTargetDefender] = useState<Plot | null>(null);

  useEffect(() => {
    let active = true;
    void fetchRelevantWarsForApp().then((loaded) => {
      if (active) setWars(loaded);
    });
    return () => {
      active = false;
    };
  }, []);

  // Only grant Admin Crown & Admin Dashboard when the active wallet strictly matches OFFICIAL_ADMIN_WALLET.
  const isAdmin = useMemo(
    () =>
      Boolean(
        wallet.connected &&
          (wallet.address ?? '').trim() === OFFICIAL_ADMIN_WALLET
      ),
    [wallet.connected, wallet.address]
  );

  const warsRef = React.useRef<EmpireWar[]>(wars);
  useEffect(() => {
    warsRef.current = wars;
  }, [wars]);

  // Guarded Admin settlement: executes `set_war_winner()` on Devnet and credits 0.5% of the
  // winning Empire's own 12h war trading volume (Buy + Sell) to the winning creator. Standard fees stay 1%.
  const handleSettleWarOnChain = useCallback(
    async (warId: string): Promise<{ ok: boolean; txSignature?: string; error?: string }> => {
      if (!isAdmin || !wallet.connected || !wallet.address) {
        return { ok: false, error: 'Only the Platform Admin can settle 1v1 wars on-chain.' };
      }
      const adminActorWallet = wallet.address;
      if (settlingWarIdsRef.current.has(warId)) {
        return { ok: false, error: 'Settlement already in progress for this war.' };
      }
      const target = warsRef.current.find((w) => w.id === warId);
      if (!target) {
        return { ok: false, error: 'War not found.' };
      }
      if (target.status === 'settled' || target.winnerRewardPaid) {
        return { ok: false, error: 'This war has already been settled.' };
      }

      const now = Date.now();
      let winnerId = target.winnerId;
      if (!winnerId) {
        if (target.challengerVolume > target.defenderVolume) {
          winnerId = target.challengerId;
        } else if (target.defenderVolume > target.challengerVolume) {
          winnerId = target.defenderId;
        } else {
          const cGrowth = (target.challengerCurrentMc ?? 0) - (target.challengerStartMc ?? 0);
          const dGrowth = (target.defenderCurrentMc ?? 0) - (target.defenderStartMc ?? 0);
          if (cGrowth > dGrowth) winnerId = target.challengerId;
          else if (dGrowth > cGrowth) winnerId = target.defenderId;
        }
      }

      const winnerWarVol = getWinnerEmpireWarVolume(target, winnerId);
      const rewardUsdt = winnerId ? Number((winnerWarVol * 0.005).toFixed(6)) : 0;

      settlingWarIdsRef.current.add(warId);
      try {
        let txSignature: string | undefined;
        let boostUntilMs = now + 12 * 60 * 60 * 1000;

        if (winnerId) {
          const { walletAddress: signerAddress, signTx: privySignTx } =
            await ensurePrivySolanaSignTx();

          const res = await setWarWinnerOnChain({
            empireId: winnerId,
            walletAddress: signerAddress || adminActorWallet,
            embeddedSecretKey: wallet.embeddedSecretKey,
            privySignTransaction: privySignTx,
          });
          txSignature = res.txSignature;
          boostUntilMs = res.warBoostUntilMs;

          const winnerPlot = plotsRef.current.find((p) => (p.empireId || p.id) === winnerId);
          const nextCreatorRewards = Number(
            ((winnerPlot?.creatorRewardsEarned ?? 0) + rewardUsdt).toFixed(6)
          );
          setPlots((prev) =>
            prev.map((p) =>
              (p.empireId || p.id) === winnerId
                ? {
                    ...p,
                    warBoostUntil: boostUntilMs,
                    creatorRewardsEarned: nextCreatorRewards,
                  }
                : p
            )
          );
          await updateEmpireWarBoostInSupabase(winnerId, boostUntilMs, nextCreatorRewards);
        }

        const settledWar: EmpireWar = {
          ...target,
          status: 'settled',
          winnerId: winnerId ?? null,
          winnerRewardUsdt: rewardUsdt,
          winnerRewardPaid: true,
          settledOnChainTx: txSignature,
          championUntil: winnerId ? boostUntilMs : null,
          updatedAt: now,
        };
        setWars((prev) => {
          const next = prev.map((w) => (w.id === warId ? settledWar : w));
          saveLocalWars(next);
          return next;
        });
        await syncWarToBackend(settledWar);

        if (winnerId) {
          const winnerPlot = plotsRef.current.find((p) => (p.empireId || p.id) === winnerId);
          const winnerName =
            winnerId === target.challengerId ? target.challengerName : target.defenderName;
          const winnerTicker =
            winnerId === target.challengerId ? target.challengerTicker : target.defenderTicker;
          const winnerCreatorWallet =
            winnerPlot?.creatorWallet ||
            winnerPlot?.ownerWallet ||
            (winnerId === target.challengerId
              ? target.challengerCreatorWallet
              : target.defenderCreatorWallet) ||
            OFFICIAL_ADMIN_WALLET;

          if (rewardUsdt > 0) {
            const victoryRewardEntry: CreatorRewardEntry = {
              id: `cr-war-${warId}`,
              timestamp: now,
              empireId: winnerId,
              empireName: winnerName,
              ticker: winnerTicker,
              coord: winnerPlot?.coord || 'WAR',
              tradeType: 'BUY',
              tradeUsdtAmount: winnerWarVol,
              rewardUsdt,
              adminFeeUsdt: 0,
              poolUsdt: 0,
              creatorWallet: winnerCreatorWallet,
              traderWallet: adminActorWallet,
              txSignature: txSignature || '',
              onChainSubmitted: Boolean(txSignature),
            };
            setCreatorRewardLedger((prev) =>
              prev.some((r) => r.id === victoryRewardEntry.id)
                ? prev
                : [victoryRewardEntry, ...prev.slice(0, 99)]
            );
          }

          setActivities((prev) => [
            {
              id: `act-war-win-${warId}`,
              type: 'MINT',
              timestamp: now,
              empireId: winnerId,
              coord: winnerPlot?.coord || 'WAR',
              empireName: winnerName,
              ticker: winnerTicker,
              color: winnerPlot?.color || '#facc15',
              usdtAmount: rewardUsdt,
              creatorRewardUsdt: rewardUsdt,
              creatorWallet: winnerCreatorWallet,
              actorWallet: adminActorWallet,
              txSignature: txSignature || '',
              onChainSubmitted: Boolean(txSignature),
              summary: `🏆 ${winnerName} ($${winnerTicker}) won 12H War · +${formatUsdt(
                rewardUsdt,
                4
              )} (0.5% of winning Empire's 12H vol)`,
            },
            ...prev.slice(0, 59),
          ]);

          spawnArcadePopup(
            `🏆 $${winnerTicker} WON`,
            `+${formatUsdt(rewardUsdt, 4)} (0.5% of 12H vol)`,
            'mint'
          );
        }
        return { ok: true, txSignature };
      } catch (err) {
        return { ok: false, error: formatSolanaTxError(err) };
      } finally {
        settlingWarIdsRef.current.delete(warId);
      }
    },
    [
      isAdmin,
      wallet.connected,
      wallet.address,
      wallet.embeddedSecretKey,
      ensurePrivySolanaSignTx,
      spawnArcadePopup,
    ]
  );

  // Settle any expired active 12H wars driven purely by the single global clock.
  // Only the Platform Admin (`isAdmin`) executes `set_war_winner()` on-chain.
  useEffect(() => {
    const hasExpired = wars.some(
      (w) => w.status === 'active' && w.endsAt != null && w.endsAt <= globalNow
    );
    if (!hasExpired) return;
    const { updated, changed } = settleExpiredWarsInList(wars, globalNow);
    if (changed.length > 0) {
      setWars(updated);
      saveLocalWars(updated);
      for (const settled of changed) {
        void syncWarToBackend(settled);
        if (isAdmin && settled.winnerId && !settlingWarIdsRef.current.has(settled.id)) {
          void handleSettleWarOnChain(settled.id);
        }
      }
    }
  }, [globalNow, wars, isAdmin, handleSettleWarOnChain]);

  const pendingInboxCount = useMemo(() => {
    const normUser = (wallet.address || '').trim().toLowerCase();
    return wars.filter((w) => {
      if (w.status !== 'pending') return false;
      if (isAdmin) return true;
      if (!normUser) return false;
      const normDef = (w.defenderCreatorWallet || '').trim().toLowerCase();
      if (normDef && normDef === normUser) return true;
      const defPlot = plots.find((p) => (p.empireId || p.id) === w.defenderId);
      const normPlotCreator = (
        defPlot?.creatorWallet ||
        defPlot?.ownerWallet ||
        ''
      )
        .trim()
        .toLowerCase();
      return Boolean(normPlotCreator && normPlotCreator === normUser);
    }).length;
  }, [wars, plots, isAdmin, wallet.address]);

  const handleOpenChallengeModal = useCallback((defenderPlot: Plot | null = null) => {
    setChallengeTargetDefender(defenderPlot);
    setIsWarChallengeModalOpen(true);
  }, []);

  const handleSendWarChallenge = useCallback(
    (challenger: Plot, defender: Plot): { ok: boolean; error?: string } => {
      const cId = challenger.empireId || challenger.id;
      const dId = defender.empireId || defender.id;
      if (cId === dId) {
        return { ok: false, error: 'Cannot challenge the same Empire.' };
      }
      const alreadyExists = wars.some(
        (w) =>
          (w.status === 'pending' || w.status === 'active') &&
          ((w.challengerId === cId && w.defenderId === dId) ||
            (w.challengerId === dId && w.defenderId === cId))
      );
      if (alreadyExists) {
        return {
          ok: false,
          error: 'An active or pending 12H War already exists between these two Empires.',
        };
      }
      const newWar = buildWarChallenge(challenger, defender);
      const next = [newWar, ...wars];
      setWars(next);
      saveLocalWars(next);
      void syncWarToBackend(newWar);
      spawnArcadePopup(
        `⚔️ $${challenger.ticker} vs $${defender.ticker}`,
        '12H War Invite Sent!',
        'mint'
      );
      return { ok: true };
    },
    [wars, spawnArcadePopup]
  );

  const canRespondToWar = useCallback(
    (war: EmpireWar): boolean => {
      if (isAdmin) return true;
      const normUser = (wallet.address || '').trim().toLowerCase();
      if (!normUser) return false;
      const normDef = (war.defenderCreatorWallet || '').trim().toLowerCase();
      if (normDef && normDef === normUser) return true;
      const defPlot = plots.find((p) => (p.empireId || p.id) === war.defenderId);
      const normPlotCreator = (defPlot?.creatorWallet || defPlot?.ownerWallet || '')
        .trim()
        .toLowerCase();
      return Boolean(normPlotCreator && normPlotCreator === normUser);
    },
    [isAdmin, wallet.address, plots]
  );

  const handleAcceptWar = useCallback(
    (warId: string) => {
      const now = Date.now();
      let activated: EmpireWar | null = null;
      const next = wars.map((w) => {
        if (w.id === warId && w.status === 'pending' && canRespondToWar(w)) {
          const cPlot = plots.find((p) => (p.empireId || p.id) === w.challengerId);
          const dPlot = plots.find((p) => (p.empireId || p.id) === w.defenderId);
          const cMc = cPlot ? cPlot.currentPrice * (cPlot.totalSupply || TOTAL_PLOT_SUPPLY) : undefined;
          const dMc = dPlot ? dPlot.currentPrice * (dPlot.totalSupply || TOTAL_PLOT_SUPPLY) : undefined;
          activated = activateWar(w, now, cMc, dMc);
          return activated;
        }
        return w;
      });
      if (!activated) return;
      setWars(next);
      saveLocalWars(next);
      void syncWarToBackend(activated);
      spawnArcadePopup('⚔️ 12H WAR STARTED!', 'Highest Volume Wins 0.5%', 'buy');
    },
    [wars, plots, canRespondToWar, spawnArcadePopup]
  );

  const handleDeclineWar = useCallback(
    (warId: string) => {
      const now = Date.now();
      let declined: EmpireWar | null = null;
      const next = wars.map((w) => {
        if (w.id === warId && w.status === 'pending' && canRespondToWar(w)) {
          declined = declineWar(w, now);
          return declined;
        }
        return w;
      });
      if (!declined) return;
      setWars(next);
      saveLocalWars(next);
      void syncWarToBackend(declined);
    },
    [wars, canRespondToWar]
  );

  // Sync live Solana Mainnet SPL-USDC & native SOL balances for active wallet
  const refreshWalletBalanceFromRpc = useCallback(async (): Promise<{
    balance: number;
    usdcBalance: number;
    solBalance: number;
    syncedFromRpc: boolean;
  }> => {
    if (!wallet.connected || !wallet.address) {
      return { balance: 0, usdcBalance: 0, solBalance: 0, syncedFromRpc: false };
    }
    const res = await fetchSolanaMainnetBalances(wallet.address);
    if (res.syncedFromRpc) {
      saveCachedSolBalance(wallet.address, res.solBalance);
      setWallet((prev) =>
        prev.connected && prev.address === wallet.address
          ? { ...prev, usdtBalance: res.usdcBalance, solBalance: res.solBalance }
          : prev
      );
    }
    return res;
  }, [wallet.connected, wallet.address]);

  // Persist 24h wallet session
  useEffect(() => {
    saveWalletSession(wallet);
  }, [wallet]);

  // Sync live Solana SPL-USDC & SOL balances when wallet connects (never overwrite with 0 on 429)
  useEffect(() => {
    if (!wallet.connected || !wallet.address) return;
    let active = true;
    const cached = readCachedSolBalance(wallet.address);
    if (cached !== null && cached > 0) {
      setWallet((prev) =>
        prev.connected && prev.address === wallet.address && (prev.solBalance ?? 0) <= 0
          ? { ...prev, solBalance: cached }
          : prev
      );
    }
    fetchSolanaMainnetBalances(wallet.address).then((res) => {
      if (!active || !res.syncedFromRpc) return;
      saveCachedSolBalance(wallet.address, res.solBalance);
      setWallet((prev) =>
        prev.connected && prev.address === wallet.address
          ? { ...prev, usdtBalance: res.usdcBalance, solBalance: res.solBalance }
          : prev
      );
    });
    return () => {
      active = false;
    };
  }, [wallet.connected, wallet.address]);

  // Show one-time Backup Private Key modal on first wallet creation
  useEffect(() => {
    if (wallet.connected && wallet.address && !hasBackedUpWalletKey(wallet.address)) {
      setIsBackupModalOpen(true);
    }
  }, [wallet.connected, wallet.address]);

  // Hydrate authenticated @privy-io/react-auth user & Solana embedded wallet
  useEffect(() => {
    if (!privyReady || !privyAuthenticated || !privyUser || !privySolanaWalletsReady) return;
    let active = true;

    const hydratePrivyUser = async () => {
      const email =
        privyUser.email?.address ||
        privyUser.google?.email ||
        `${privyUser.id.replace(/[^a-zA-Z0-9]/g, '').slice(0, 10)}@privy.local`;
      const method: 'email' | 'google' = privyUser.google ? 'google' : 'email';
      const displayName =
        privyUser.google?.name ||
        email.split('@')[0] ||
        'Trader';

      // Collect all Privy embedded Solana wallets from `user.linkedAccounts`,
      // sorted strictly by `walletIndex` ascending so `walletIndex === 0` is always first.
      const sortedEmbedded = getSortedEmbeddedSolanaAccounts(privyUser.linkedAccounts);
      const embeddedAddresses = sortedEmbedded.map((acct) => acct.address);
      const seenAddrs = new Set<string>(embeddedAddresses);
      const candidateAddresses = [...embeddedAddresses];
      for (const w of privySolanaWallets) {
        if (w.address && w.address.length >= 32 && !seenAddrs.has(w.address)) {
          seenAddrs.add(w.address);
          candidateAddresses.push(w.address);
        }
      }

      // Priority 1: ALWAYS select OFFICIAL_ADMIN_WALLET if present in linked/embedded wallets.
      // Priority 2: Always pick the `walletIndex === 0` (first sorted) Privy embedded Solana wallet.
      // Priority 3: Fallback to highest Devnet SOL balance or `wallets[0]` only if no embedded account exists.
      let privySolAddress: string | undefined;
      if (candidateAddresses.includes(OFFICIAL_ADMIN_WALLET)) {
        privySolAddress = OFFICIAL_ADMIN_WALLET;
      } else if (sortedEmbedded.length > 0) {
        privySolAddress = sortedEmbedded[0].address;
      } else if (candidateAddresses.length > 1) {
        const defaultFirst = privySolanaWallets[0]?.address || candidateAddresses[0];
        try {
          const balances = await Promise.all(
            candidateAddresses.map(async (addr) => ({
              addr,
              sol: await checkDevnetSolBalance(addr),
            }))
          );
          let best = { addr: defaultFirst, sol: 0 };
          for (const entry of balances) {
            if (entry.sol > best.sol) {
              best = entry;
            }
          }
          privySolAddress = best.addr;
        } catch {
          privySolAddress = defaultFirst;
        }
      } else {
        privySolAddress = privySolanaWallets[0]?.address;
      }

      if (privySolAddress) {
        preferredSolanaWalletAddrRef.current = privySolAddress;
      }

      // NEVER create a new wallet if one already exists in `wallets` or `user.linkedAccounts`.
      // NEVER call `createWallet` with `createAdditional: true`.
      const hasExistingSolanaWallet = candidateAddresses.length > 0;

      if (!hasExistingSolanaWallet && !privySolAddress && !creatingSolanaWalletRef.current) {
        creatingSolanaWalletRef.current = true;
        try {
          const created = await createPrivySolanaWallet();
          privySolAddress = created?.wallet?.address || privySolAddress;
          if (privySolAddress) {
            preferredSolanaWalletAddrRef.current = privySolAddress;
          }
        } catch {
          // Wallet may already exist or provisioning is blocked; fall through cleanly
        } finally {
          creatingSolanaWalletRef.current = false;
        }
      }

      if (!active) return;

      const embedded = await createPrivyEmbeddedWalletAsync({
        method,
        email,
        displayName,
        privyUserId: privyUser.id,
        privyWalletAddress: privySolAddress,
      });

      const bal = await fetchSolanaMainnetBalances(embedded.address);
      if (!active) return;
      const cachedSol = readCachedSolBalance(embedded.address);

      setWallet((prev) => {
        const sameWallet =
          prev.connected && prev.address === embedded.address;
        const resolvedSolBalance = bal.syncedFromRpc
          ? bal.solBalance
          : sameWallet && (prev.solBalance ?? 0) > 0
            ? (prev.solBalance ?? 0)
            : cachedSol ?? (sameWallet ? prev.solBalance ?? 0 : 0);
        const resolvedUsdcBalance = bal.syncedFromRpc
          ? bal.usdcBalance
          : sameWallet
            ? prev.usdtBalance
            : 0;
        if (
          sameWallet &&
          prev.email === embedded.email &&
          prev.usdtBalance === resolvedUsdcBalance &&
          (prev.solBalance ?? 0) === resolvedSolBalance
        ) {
          return prev;
        }
        return {
          ...embedded,
          usdtBalance: resolvedUsdcBalance,
          solBalance: resolvedSolBalance,
        };
      });
    };

    void hydratePrivyUser();
    return () => {
      active = false;
    };
  }, [
    privyReady,
    privyAuthenticated,
    privyUser,
    privySolanaWalletsReady,
    privySolanaWallets,
    createPrivySolanaWallet,
    getSortedEmbeddedSolanaAccounts,
  ]);

  // Restore 24h persistent Supabase Auth session (Google OAuth redirect or OTP fallback)
  useEffect(() => {
    let active = true;
    restoreSupabaseSession().then(async (sbUser) => {
      if (!active || !sbUser || !sbUser.email) return;
      const existing = loadPersistentWalletSession();
      if (existing.connected && existing.email === sbUser.email && existing.address) {
        return;
      }
      const created = await createPrivyEmbeddedWalletAsync({
        method: sbUser.authMethod ?? 'email',
        email: sbUser.email,
        displayName: sbUser.displayName,
      });
      const bal = await fetchSolanaMainnetBalances(created.address);
      if (!active) return;
      const cachedSol = readCachedSolBalance(created.address);
      setWallet({
        ...created,
        usdtBalance: bal.syncedFromRpc ? bal.usdcBalance : 0,
        solBalance: bal.syncedFromRpc ? bal.solBalance : cachedSol ?? 0,
      });
    });
    return () => {
      active = false;
    };
  }, []);

  const plotsRef = React.useRef<Plot[]>(plots);
  useEffect(() => {
    plotsRef.current = plots;
  }, [plots]);

  // Strictly keep ADMIN_WALLET bound to OFFICIAL_ADMIN_WALLET when that wallet connects,
  // and purge any legacy FC5E/9XEc addresses from loaded Empire records.
  useEffect(() => {
    const addr = (wallet.address ?? '').trim();
    if (!wallet.connected || addr !== OFFICIAL_ADMIN_WALLET || isLegacyPurgedWallet(addr)) {
      return;
    }

    setActiveAdminWallet(addr);
    setAdminWallet((prev) => (prev === addr ? prev : addr));
    setPlots((prev) => {
      let mutated = false;
      const next = prev.map((p) => {
        if (
          isLegacyPurgedWallet(p.creatorWallet) ||
          isLegacyPurgedWallet(p.ownerWallet) ||
          (!p.creatorWallet && p.claimed)
        ) {
          mutated = true;
          return {
            ...p,
            creatorWallet: addr,
            ownerWallet: addr,
          };
        }
        return p;
      });
      return mutated ? next : prev;
    });
    if (isSupabaseConfigured) {
      void saveAdminWalletToSupabase(addr);
    }
  }, [wallet.connected, wallet.address]);

  // Discover the Admin's registered in-app Privy Solana wallet from Supabase for all users
  useEffect(() => {
    if (!isSupabaseConfigured) return;
    let active = true;
    void fetchAdminWalletFromSupabase().then((remoteAdminAddr) => {
      if (active && remoteAdminAddr && remoteAdminAddr.length >= 32) {
        setAdminWallet((prev) => (prev === remoteAdminAddr ? prev : remoteAdminAddr));
      }
    });
    return () => {
      active = false;
    };
  }, []);

  // Purge any legacy localStorage Empires/plots/holdings key so Supabase is the sole source of truth
  useEffect(() => {
    try {
      localStorage.removeItem('territoryx_pump_prod_v1');
    } catch {
      // ignore
    }
  }, []);

  // Load & sync connected user's share holdings from Supabase;
  // Admin 2% share holdings are fetched STRICTLY only when isAdmin is verified.
  const syncHoldingsFromSupabase = useCallback(async () => {
    if (!isSupabaseConfigured) return;
    if (wallet.connected && wallet.address) {
      const remoteHoldings = await fetchUserHoldingsFromSupabase(wallet.address);
      if (remoteHoldings) {
        const isPlatformAdminWallet = wallet.address === OFFICIAL_ADMIN_WALLET;
        const normalized: Record<string, UserHolding> = {};
        for (const [eid, h] of Object.entries(remoteHoldings)) {
          if (!isPlatformAdminWallet && h.totalInvestedUsdt <= 0) {
            continue;
          }
          if (h.shares > 0.0001) {
            normalized[eid] = h;
          }
        }
        holdingsRef.current = normalized;
        setHoldings(normalized);
      }
    } else {
      holdingsRef.current = {};
      setHoldings({});
    }
    if (isAdmin) {
      const remoteAdminHoldings = await fetchAdminVaultHoldingsFromSupabase(adminWallet);
      setAdminHoldings(remoteAdminHoldings);
    } else {
      setAdminHoldings([]);
    }
  }, [wallet.connected, wallet.address, isAdmin, adminWallet]);

  useEffect(() => {
    void syncHoldingsFromSupabase();
  }, [syncHoldingsFromSupabase]);

  // Live Supabase load, auto-seed (15 initial Empires when <15 rows), Realtime sync & polling fallback
  useEffect(() => {
    if (!isSupabaseConfigured) return;
    let active = true;

    const applyRemoteSnapshot = (
      remoteEmpires: Plot[],
      txData: { activities: ActivityEvent[]; rewards: CreatorRewardEntry[] } | null
    ) => {
      if (!active) return;
      const remoteActivities = txData?.activities ?? [];

      setPlots((prev) => {
        const localMap = new Map(prev.map((p) => [p.empireId || p.id, p]));
        return remoteEmpires.map((rc) => {
          const loc = localMap.get(rc.id);
          const rebuiltHistory = buildPriceHistoryFromTrades(rc, remoteActivities);
          const bestHistory =
            loc && loc.priceHistory.length > rebuiltHistory.length
              ? loc.priceHistory
              : rebuiltHistory;
          return {
            ...rc,
            priceHistory: bestHistory,
            lastTradeSide: loc?.lastTradeSide,
          };
        });
      });

      if (txData) {
        setActivities(txData.activities);
        setCreatorRewardLedger(txData.rewards);
        const sumTaxes = txData.rewards.reduce(
          (acc, r) => acc + Number(r.adminFeeUsdt || 0),
          0
        );
        setTotalTxTaxesUsdt((prev) => Math.max(prev, Number(sumTaxes.toFixed(6))));
        setAdminLedger(
          txData.rewards
            .filter((r) => r.adminFeeUsdt > 0)
            .map((r) => ({
              id: `led-${r.id}`,
              source: 'TX_TAX' as const,
              timestamp: r.timestamp,
              usdtAmount: r.adminFeeUsdt,
              plotCoord: r.coord,
              empireName: r.empireName,
              fromWallet: r.traderWallet,
              routedTo: OFFICIAL_ADMIN_WALLET,
              txSignature: r.txSignature,
            }))
        );
      }
    };

    const hydrateAdminAccounting = async () => {
      const [remoteTotalFees, remotePayouts] = await Promise.all([
        fetchTotalAdminFeesFromSupabase(),
        fetchAdminPayoutsFromSupabase(),
      ]);
      if (!active) return;
      if (remoteTotalFees !== null) {
        setTotalTxTaxesUsdt(remoteTotalFees);
      }
      if (remotePayouts.length > 0) {
        setPhantomPayouts(remotePayouts);
        const totalWithdrawn = remotePayouts.reduce(
          (acc, p) => acc + Number(p.usdtAmount || 0),
          0
        );
        setWithdrawnUsdt(Number(totalWithdrawn.toFixed(4)));
      }
    };

    const initialLoad = async () => {
      const remoteEmpires = await ensureSeededEmpiresInSupabase();
      if (!active || !remoteEmpires) return;
      const txData = await fetchTradeActivitiesFromSupabase(remoteEmpires);
      applyRemoteSnapshot(remoteEmpires, txData);
      await Promise.all([syncHoldingsFromSupabase(), hydrateAdminAccounting()]);
    };

    void initialLoad();

    const unsubscribeRealtime = subscribeToSupabaseLiveSync({
      onEmpireUpsert: (incomingPlot) => {
        if (!active) return;
        setPlots((prev) => {
          const idx = prev.findIndex(
            (p) => (p.empireId || p.id) === (incomingPlot.empireId || incomingPlot.id)
          );
          if (idx === -1) {
            return [incomingPlot, ...prev];
          }
          const existing = prev[idx];
          const updated = [...prev];
          updated[idx] = {
            ...incomingPlot,
            warBoostUntil: incomingPlot.warBoostUntil ?? existing.warBoostUntil,
            priceHistory:
              existing.priceHistory.length > incomingPlot.priceHistory.length
                ? existing.priceHistory
                : incomingPlot.priceHistory,
            lastTradeSide: existing.lastTradeSide,
          };
          return updated;
        });
      },
      onEmpireDelete: (empireId) => {
        if (!active) return;
        setPlots((prev) => prev.filter((p) => (p.empireId || p.id) !== empireId));
      },
      onNewTradeRow: (row) => {
        if (!active) return;
        const plotMap = new Map(plotsRef.current.map((p) => [p.empireId || p.id, p]));
        const { activity, reward } = mapTradeRowToActivityAndReward(row, plotMap);

        setActivities((prev) => {
          if (prev.some((a) => a.id === activity.id)) return prev;
          return [activity, ...prev.slice(0, 99)];
        });
        setCreatorRewardLedger((prev) => {
          if (prev.some((r) => r.id === reward.id)) return prev;
          return [reward, ...prev.slice(0, 99)];
        });
        if (reward.adminFeeUsdt > 0) {
          setAdminLedger((prev) => {
            if (prev.some((l) => l.id === `led-${reward.id}`)) return prev;
            return [
              {
                id: `led-${reward.id}`,
                source: 'TX_TAX',
                timestamp: reward.timestamp,
                usdtAmount: reward.adminFeeUsdt,
                plotCoord: reward.coord,
                empireName: reward.empireName,
                fromWallet: reward.traderWallet,
                routedTo: OFFICIAL_ADMIN_WALLET,
                txSignature: reward.txSignature,
              },
              ...prev,
            ];
          });
          // Re-fetch authoritative sum from Supabase so Realtime never drops or double-counts fees
          void fetchTotalAdminFeesFromSupabase().then((remoteTotal) => {
            if (active && remoteTotal !== null) {
              setTotalTxTaxesUsdt(remoteTotal);
            }
          });
        }

        const key = activity.empireId || '';
        if (key) {
          const side = activity.type === 'SELL' ? 'sell' : 'buy';
          const nonce = activity.timestamp || Date.now();
          setPlots((prev) =>
            prev.map((p) => {
              if ((p.empireId || p.id) !== key) return p;
              const alreadyHasCandle = p.priceHistory.some(
                (pt) => Math.abs(pt.timestamp - nonce) < 1500 && pt.tradeSide === side
              );
              if (alreadyHasCandle) {
                return { ...p, lastTradeSide: side, lastTradedAt: nonce };
              }
              const prevClose =
                p.priceHistory[p.priceHistory.length - 1]?.close ?? p.currentPrice;
              const nextClose = p.currentPrice;
              const baseFloor = p.initialPriceUsdt || BASE_FLOOR_PRICE_USDT;
              const wickPad = Math.max(1e-8, baseFloor * 0.02);
              const d = new Date(nonce);
              const label = `${String(d.getHours()).padStart(2, '0')}:${String(
                d.getMinutes()
              ).padStart(2, '0')}`;
              return {
                ...p,
                lastTradeSide: side,
                lastTradedAt: nonce,
                priceHistory: [
                  ...p.priceHistory.slice(-47),
                  {
                    timestamp: nonce,
                    price: nextClose,
                    label,
                    open: prevClose,
                    high: Number((Math.max(prevClose, nextClose) + wickPad).toFixed(8)),
                    low: Number(
                      Math.max(baseFloor, Math.min(prevClose, nextClose) - wickPad * 0.5).toFixed(8)
                    ),
                    close: nextClose,
                    volumeUsdt: Number((activity.usdtAmount || 0).toFixed(2)),
                    tradeSide: side,
                  },
                ],
              };
            })
          );
          setRecentTradeFlash({ empireKey: key, side, nonce });
          setTimeout(() => {
            setRecentTradeFlash((curr) => (curr?.nonce === nonce ? null : curr));
          }, 900);
        }
      },
      onHoldingChange: (incoming) => {
        if (!active) return;
        if (wallet.address && incoming.walletAddress === wallet.address) {
          const isPlatformAdminWallet = wallet.address === OFFICIAL_ADMIN_WALLET;
          const isStaleNonAdminGrant =
            !isPlatformAdminWallet && incoming.totalInvestedUsdt <= 0;
          const liveShares = Math.max(0, incoming.shares);
          setHoldings((prev) => {
            const next = { ...prev };
            if (isStaleNonAdminGrant || liveShares <= 0.0001) {
              delete next[incoming.empireId];
            } else {
              next[incoming.empireId] = {
                plotId: incoming.empireId,
                shares: liveShares,
                avgEntryPrice: incoming.avgEntryPrice,
                totalInvestedUsdt: incoming.totalInvestedUsdt,
              };
            }
            holdingsRef.current = next;
            return next;
          });
        }
      },
    });

    // Periodic background refresh fallback (every 12s) so all browsers remain synced
    const pollTimer = window.setInterval(async () => {
      const remoteEmpires = await fetchEmpiresFromSupabase();
      if (!active || !remoteEmpires || remoteEmpires.length === 0) return;
      const txData = await fetchTradeActivitiesFromSupabase(remoteEmpires);
      applyRemoteSnapshot(remoteEmpires, txData);
      await syncHoldingsFromSupabase();
    }, 12_000);

    return () => {
      active = false;
      unsubscribeRealtime();
      window.clearInterval(pollTimer);
    };
  }, [syncHoldingsFromSupabase, wallet.address, isAdmin]);

  // Strict Admin-Only Route & State Guard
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

  // Real 1-Step Mobile Back Button Navigation (Browser History Sync)
  const historyInitializedRef = React.useRef(false);
  const isApplyingPopstateRef = React.useRef(false);
  const lastHistoryKeyRef = React.useRef<string>('');
  const prevSelectedPlotIdRef = React.useRef<string | null>(null);

  const navigateBackOneStep = useCallback((fallbackReset: () => void) => {
    if (
      typeof window !== 'undefined' &&
      typeof window.history.state?.depth === 'number' &&
      window.history.state.depth > 0
    ) {
      window.history.back();
      return;
    }
    fallbackReset();
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || !wallet.connected) return;
    const navSnapshot = {
      tab: activeTab,
      selectedPlotId,
      tradeTab: tradeInitialTab,
      isProfileOpen: isProfileDrawerOpen,
      profileAction: profileInitialAction,
      isCreateOpen: isCreateModalOpen,
      isHowItWorksOpen,
      isLoginOpen: isLoginModalOpen,
      isAdminTreasuryOpen: isAdminTreasuryModalOpen,
      isWarChallengeOpen: isWarChallengeModalOpen,
      isSearchOpen,
    };
    const navKey = JSON.stringify(navSnapshot);

    if (!historyInitializedRef.current) {
      window.history.replaceState({ txNav: navSnapshot, depth: 0 }, '');
      historyInitializedRef.current = true;
      lastHistoryKeyRef.current = navKey;
      prevSelectedPlotIdRef.current = selectedPlotId;
      return;
    }

    if (isApplyingPopstateRef.current) {
      isApplyingPopstateRef.current = false;
      lastHistoryKeyRef.current = navKey;
      prevSelectedPlotIdRef.current = selectedPlotId;
      return;
    }

    if (navKey !== lastHistoryKeyRef.current) {
      const currentDepth =
        typeof window.history.state?.depth === 'number' ? window.history.state.depth : 0;
      const switchedEmpireInPlace =
        prevSelectedPlotIdRef.current !== null &&
        selectedPlotId !== null &&
        prevSelectedPlotIdRef.current !== selectedPlotId;

      if (switchedEmpireInPlace) {
        window.history.replaceState({ txNav: navSnapshot, depth: currentDepth }, '');
      } else {
        window.history.pushState({ txNav: navSnapshot, depth: currentDepth + 1 }, '');
      }
      lastHistoryKeyRef.current = navKey;
      prevSelectedPlotIdRef.current = selectedPlotId;
    }
  }, [
    wallet.connected,
    activeTab,
    selectedPlotId,
    tradeInitialTab,
    isProfileDrawerOpen,
    profileInitialAction,
    isCreateModalOpen,
    isHowItWorksOpen,
    isLoginModalOpen,
    isAdminTreasuryModalOpen,
    isWarChallengeModalOpen,
    isSearchOpen,
  ]);

  useEffect(() => {
    const handlePopStateAndGuard = (event?: PopStateEvent) => {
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
          return;
        }
      } catch {
        // ignore URL guard errors
      }

      const nav = event?.state?.txNav as
        | {
            tab?: ActiveTab;
            selectedPlotId?: string | null;
            tradeTab?: 'buy' | 'sell';
            isProfileOpen?: boolean;
            profileAction?: 'none' | 'deposit';
            isCreateOpen?: boolean;
            isHowItWorksOpen?: boolean;
            isLoginOpen?: boolean;
            isAdminTreasuryOpen?: boolean;
            isWarChallengeOpen?: boolean;
            isSearchOpen?: boolean;
          }
        | undefined;

      if (nav) {
        isApplyingPopstateRef.current = true;
        const nextTab = nav.tab === 'admin' && !isAdmin ? 'map' : nav.tab || 'map';
        setActiveTab(nextTab);
        setSelectedPlotId(nav.selectedPlotId ?? null);
        setTradeInitialTab(nav.tradeTab || 'buy');
        setIsProfileDrawerOpen(Boolean(nav.isProfileOpen));
        setProfileInitialAction(nav.profileAction || 'none');
        setIsCreateModalOpen(Boolean(nav.isCreateOpen));
        setIsHowItWorksOpen(Boolean(nav.isHowItWorksOpen));
        setIsLoginModalOpen(Boolean(nav.isLoginOpen));
        setIsAdminTreasuryModalOpen(Boolean(nav.isAdminTreasuryOpen && isAdmin));
        setIsWarChallengeModalOpen(Boolean(nav.isWarChallengeOpen));
        setIsSearchOpen(Boolean(nav.isSearchOpen));
      }
    };

    const onHashChange = () => handlePopStateAndGuard();
    handlePopStateAndGuard();
    window.addEventListener('popstate', handlePopStateAndGuard);
    window.addEventListener('hashchange', onHashChange);
    return () => {
      window.removeEventListener('popstate', handlePopStateAndGuard);
      window.removeEventListener('hashchange', onHashChange);
    };
  }, [isAdmin]);

  const handleSelectPlot = (plot: Plot, initialTab: 'buy' | 'sell' = 'buy') => {
    if (!plot.claimed) return;
    setTradeInitialTab(initialTab);
    setSelectedPlotId(plot.id);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  // Signs via Privy `signTransaction` (chain: 'solana:devnet') and broadcasts directly to Devnet RPC
  const getPrivySolanaSigner = useCallback((): PrivySignAndSendFn | undefined => {
    const signTx = getPrivySolanaSignTx();
    if (!signTx) return undefined;
    return async (txBytes: Uint8Array) => {
      const { signedTransaction } = await signTx(txBytes);
      const { Connection, SendTransactionError } = await import('@solana/web3.js');
      let lastErr: unknown = null;
      for (let i = 0; i < SOLANA_DEVNET_RPCS.length; i++) {
        const connection = new Connection(SOLANA_DEVNET_RPCS[i], 'confirmed');
        try {
          const sig = await withRpcRetry(
            () =>
              connection.sendRawTransaction(signedTransaction, {
                skipPreflight: false,
                preflightCommitment: 'confirmed',
                maxRetries: 3n,
              }),
            { retries: 2, delayMs: 600, shouldRetry: isTransientRpcError }
          );
          return { signature: decodeBase58(sig) };
        } catch (err) {
          lastErr = err;
          const msg = (err instanceof Error ? err.message : String(err ?? '')).toLowerCase();
          const retryable =
            msg.includes('429') ||
            msg.includes('too many requests') ||
            msg.includes('failed to fetch') ||
            msg.includes('networkerror');
          if (retryable && i < SOLANA_DEVNET_RPCS.length - 1) continue;
          if (err instanceof SendTransactionError) {
            let logs: string[] = [];
            try {
              const fetched = await err.getLogs(connection);
              if (Array.isArray(fetched)) logs = fetched;
            } catch {
              logs = Array.isArray(err.logs) ? err.logs : [];
            }
            throw new Error(
              logs.length > 0 ? `${err.message}\nLogs:\n${logs.join('\n')}` : err.message
            );
          }
          throw err;
        }
      }
      throw lastErr ?? new Error('Unable to broadcast transaction to Solana Devnet.');
    };
  }, [getPrivySolanaSignTx]);

  // Instant 1-Step Creation (1B Fixed Supply, $0 Fee, Optional Initial Buy, 10x10 Field Plot)
  const handleCreateCoin = async (params: {
    name: string;
    ticker: string;
    color: string;
    logoUrl?: string;
    initialBuyUsdt: number;
    targetPlot?: { coord: string; row: number; col: number } | null;
  }): Promise<{ ok: boolean; txSignature?: string; error?: string }> => {
    if (!wallet.connected || !wallet.address) {
      return { ok: false, error: 'Log in with Google or Email first.' };
    }
    if (params.logoUrl && !isSafeImageUrl(params.logoUrl)) {
      return { ok: false, error: 'Logo URL must start with https:// or http://.' };
    }

    const initialBuy = Math.max(0, Number(params.initialBuyUsdt) || 0);
    let initialBuySol = 0;
    let activeSolUsdPrice = solUsdPrice;

    if (initialBuy > 0) {
      const currentSol = wallet.solBalance ?? 0;
      if (currentSol < MIN_SOL_FOR_GAS) {
        return {
          ok: false,
          error: `At least ${MIN_SOL_FOR_GAS} SOL is required for Solana gas fees (current: ${currentSol.toFixed(
            4
          )} SOL).`,
        };
      }
      if (!activeSolUsdPrice || activeSolUsdPrice <= 0) {
        activeSolUsdPrice = await fetchLiveSolUsdPrice();
      }
      if (!activeSolUsdPrice || activeSolUsdPrice <= 0) {
        return {
          ok: false,
          error: 'Could not fetch live SOL/USD price. Please try again in a moment.',
        };
      }
      initialBuySol = initialBuy / activeSolUsdPrice;
      const requiredSolTotal = initialBuySol + MIN_SOL_FOR_GAS;
      if (currentSol < requiredSolTotal) {
        return {
          ok: false,
          error: `Insufficient SOL balance (${formatUsdt(
            currentSol * activeSolUsdPrice
          )} / ${currentSol.toFixed(4)} SOL available; need ~${requiredSolTotal.toFixed(
            4
          )} SOL incl. gas).`,
        };
      }
    }

    const usedCoords = new Set(plots.filter((p) => p.claimed).map((p) => p.coord));
    let assignedPlot = params.targetPlot ?? null;
    if (!assignedPlot || usedCoords.has(assignedPlot.coord)) {
      for (let i = 0; i < 100; i++) {
        const r = Math.floor(i / 10);
        const c = i % 10;
        const coord = `${FIELD_ROW_LABELS[r]}${c + 1}`;
        if (!usedCoords.has(coord)) {
          assignedPlot = { coord, row: r, col: c };
          break;
        }
      }
    }
    const finalCoord = assignedPlot?.coord || `$${params.ticker}`;
    const finalRow = assignedPlot?.row ?? 0;
    const finalCol = assignedPlot?.col ?? 0;
    const plotIndex = finalRow * 10 + finalCol;

    const now = Date.now();
    const coinId = `coin-${params.ticker.toLowerCase()}-${now}`;
    const creatorAddress = wallet.address;
    const slope = getEffectiveSlope(BASE_FLOOR_PRICE_USDT, BONDING_CURVE_CAP_SHARES);

    let initialPrice = BASE_FLOOR_PRICE_USDT;
    let initialCurveShares = 0;
    let initialLiquidity = 0;
    let initialCreatorReward = 0;
    let initialAdminFee = 0;
    let creatorTokensBought = 0;
    let confirmedSplitTxSignature: string | undefined;

    let confirmedCreatePda: string | undefined;
    let onChainCreated = false;

    // 1. Execute `create_empire(empire_id)` as its own confirmed transaction on Solana Devnet
    // before sending any initial `buy_shares` transaction.
    const resolvedAdminWallet = OFFICIAL_ADMIN_WALLET;
    const { walletAddress: privyCreateWalletAddr, signTx: privyCreateSignTx } =
      await ensurePrivySolanaSignTx();
    const activeCreatorSignerAddr = privyCreateWalletAddr || creatorAddress;
    try {
      const createdRes = await createEmpireOnChain({
        empireId: coinId,
        walletAddress: activeCreatorSignerAddr,
        adminWallet: resolvedAdminWallet,
        embeddedSecretKey: wallet.embeddedSecretKey,
        privySignTransaction: privyCreateSignTx,
      });
      confirmedCreatePda = createdRes.poolPda;
      onChainCreated = true;
      confirmedSplitTxSignature = createdRes.txSignature;
    } catch (err) {
      return { ok: false, error: formatSolanaTxError(err) };
    }

    const derivedPdaInfo = await deriveEmpirePoolPda(coinId);
    const empireIdU64 = deriveEmpireIdU64(coinId).toString();

    // Persist base Empire immediately after `create_empire` succeeds on-chain
    // so the PDA is never orphaned in Supabase if an optional initial buy fails.
    const baseCoin: Plot = {
      id: coinId,
      coord: finalCoord,
      plotIndex,
      row: finalRow,
      col: finalCol,
      claimed: true,
      isGenesis: false,
      empireId: coinId,
      empireName: params.name,
      ticker: params.ticker,
      color: params.color,
      logoUrl: params.logoUrl,
      ownerWallet: creatorAddress,
      creatorWallet: creatorAddress,
      creatorRewardsEarned: 0,
      totalSupply: TOTAL_PLOT_SUPPLY,
      adminFreeShares: ADMIN_ALLOCATED_SHARES,
      circulatingCurveShares: 0,
      currentPrice: BASE_FLOOR_PRICE_USDT,
      liquidityPoolUsdt: 0,
      volume24hUsdt: 0,
      priceHistory: [
        {
          timestamp: now - 1000,
          price: BASE_FLOOR_PRICE_USDT,
          label: 'Launch',
          open: BASE_FLOOR_PRICE_USDT,
          high: BASE_FLOOR_PRICE_USDT,
          low: BASE_FLOOR_PRICE_USDT,
          close: BASE_FLOOR_PRICE_USDT,
          volumeUsdt: 0,
          tradeSide: 'mint' as const,
        },
      ],
      capturedCount: 1,
      poolConfigured: true,
      poolSharePct: SEED_CURVE_SHARE_PCT,
      creatorKeptPct: ADMIN_ALLOCATED_PCT,
      initialPriceUsdt: BASE_FLOOR_PRICE_USDT,
      createdAt: now,
      lastTradedAt: now,
      poolPda: confirmedCreatePda || derivedPdaInfo.pda,
      empireIdU64,
      onChainCreated,
    };

    setPlots((prev) => [baseCoin, ...prev]);
    const savedEmpireOk = await upsertEmpireInSupabase(baseCoin);
    const platformAdminWallet = OFFICIAL_ADMIN_WALLET;
    if (savedEmpireOk) {
      // Credit 20,000,000 (2%) Admin locked allocation strictly to Platform Admin in Supabase
      await ensureAdmin2PercentHoldingInSupabase(coinId, false, platformAdminWallet);
    }

    if (initialBuy > 0) {
      const quote = calculateBuyQuote(
        initialBuy,
        0,
        false,
        BONDING_CURVE_CAP_SHARES,
        BASE_FLOOR_PRICE_USDT,
        slope
      );
      initialPrice = quote.newPrice;
      initialCurveShares = quote.newCurveShares;
      initialLiquidity = Number(quote.netCurveUsdt.toFixed(4));
      initialCreatorReward = quote.creatorRewardUsdt;
      initialAdminFee = quote.adminTaxUsdt;
      creatorTokensBought = quote.sharesReceived;

      // 2. Convert USD initial buy to Native SOL lamports and call `buy_shares(amount)`
      // on the deployed Anchor contract via the user's built-in Privy wallet.
      const buyLamports = BigInt(Math.max(1, Math.round(initialBuySol * 1_000_000_000)));
      try {
        const buyRes = await buySharesOnChain({
          empireId: coinId,
          amount: buyLamports,
          creatorWallet: activeCreatorSignerAddr,
          adminWallet: resolvedAdminWallet,
          walletAddress: activeCreatorSignerAddr,
          embeddedSecretKey: wallet.embeddedSecretKey,
          privySignTransaction: privyCreateSignTx,
        });
        confirmedSplitTxSignature = buyRes.txSignature;
      } catch (err) {
        return {
          ok: false,
          error: `Empire created on Devnet, but initial buy failed: ${formatSolanaTxError(err)}`,
        };
      }

      // Deduct Native SOL spent only after on-chain confirmation succeeded
      const creatorRewardSol =
        activeSolUsdPrice && activeSolUsdPrice > 0
          ? initialCreatorReward / activeSolUsdPrice
          : 0;
      setWallet((prev) => ({
        ...prev,
        solBalance: Number(
          Math.max(0, (prev.solBalance ?? 0) - initialBuySol + creatorRewardSol).toFixed(6)
        ),
      }));
    }

    const initialHistory = [
      {
        timestamp: now - 1000,
        price: BASE_FLOOR_PRICE_USDT,
        label: 'Launch',
        open: BASE_FLOOR_PRICE_USDT,
        high: initialPrice,
        low: BASE_FLOOR_PRICE_USDT,
        close: initialPrice,
        volumeUsdt: initialBuy,
        tradeSide: 'mint' as const,
      },
      ...(initialBuy > 0
        ? [
            {
              timestamp: now,
              price: initialPrice,
              label: getTimeLabel(),
              open: BASE_FLOOR_PRICE_USDT,
              high: initialPrice,
              low: BASE_FLOOR_PRICE_USDT,
              close: initialPrice,
              volumeUsdt: initialBuy,
              tradeSide: 'buy' as const,
            },
          ]
        : []),
    ];

    const newCoin: Plot = {
      ...baseCoin,
      creatorRewardsEarned: Number(initialCreatorReward.toFixed(6)),
      circulatingCurveShares: initialCurveShares,
      currentPrice: initialPrice,
      liquidityPoolUsdt: initialLiquidity,
      volume24hUsdt: initialBuy,
      priceHistory: initialHistory,
      lastTradeSide: initialBuy > 0 ? 'buy' : undefined,
    };

    setPlots((prev) => prev.map((p) => (p.id === coinId ? newCoin : p)));
    if (initialBuy > 0) {
      await upsertEmpireInSupabase(newCoin);
    }

    // Credit Admin's 2.0% (20,000,000) shares directly into unified `holdings` so Admin
    // can view & sell them anytime alongside any shares bought on launch.
    const isCreatorPlatformAdmin = creatorAddress === platformAdminWallet;
    const totalCreatorHoldingShares =
      (isCreatorPlatformAdmin ? ADMIN_ALLOCATED_SHARES : 0) +
      (initialBuy > 0 && creatorTokensBought > 0 ? creatorTokensBought : 0);

    if (totalCreatorHoldingShares > 0) {
      const avgEntry =
        initialBuy > 0 && creatorTokensBought > 0 ? initialPrice : BASE_FLOOR_PRICE_USDT;
      const unifiedHolding: UserHolding = {
        plotId: coinId,
        shares: totalCreatorHoldingShares,
        avgEntryPrice: avgEntry,
        totalInvestedUsdt: initialBuy > 0 ? initialBuy : 0,
      };
      holdingsRef.current = {
        ...holdingsRef.current,
        [coinId]: unifiedHolding,
      };
      setHoldings((prev) => ({
        ...prev,
        [coinId]: unifiedHolding,
      }));
      if (savedEmpireOk) {
        await upsertUserHoldingInSupabase({
          empireId: coinId,
          walletAddress: creatorAddress,
          userEmail: wallet.email,
          shares: unifiedHolding.shares,
          avgEntryPrice: unifiedHolding.avgEntryPrice,
          totalInvestedUsdt: unifiedHolding.totalInvestedUsdt,
        });
      }
    }

    if (isAdmin) {
      setAdminHoldings((prev) => [
        {
          id: `${platformAdminWallet}:${coinId}`,
          empireId: coinId,
          walletAddress: platformAdminWallet,
          userEmail: ADMIN_EMAIL,
          shares: ADMIN_ALLOCATED_SHARES,
          avgEntryPrice: BASE_FLOOR_PRICE_USDT,
          totalInvestedUsdt: 0,
          updatedAt: now,
        },
        ...prev.filter((h) => h.empireId !== coinId),
      ]);
    }

    if (initialBuy > 0 && creatorTokensBought > 0 && confirmedSplitTxSignature) {

      setTotalTxTaxesUsdt((prev) => Number((prev + initialAdminFee).toFixed(4)));
      setGlobalVolumeUsdt((prev) => Number((prev + initialBuy).toFixed(2)));

      setAdminLedger((prev) => [
        {
          id: `led-init-${now}`,
          source: 'TX_TAX',
          timestamp: now,
          usdtAmount: initialAdminFee,
          plotCoord: finalCoord,
          empireName: params.name,
          fromWallet: creatorAddress,
          routedTo: resolvedAdminWallet,
          txSignature: confirmedSplitTxSignature!,
        },
        ...prev,
      ]);

      const rewardEntry: CreatorRewardEntry = {
        id: `cr-init-${now}`,
        timestamp: now,
        empireId: coinId,
        empireName: params.name,
        ticker: params.ticker,
        coord: finalCoord,
        tradeType: 'BUY',
        tradeUsdtAmount: initialBuy,
        rewardUsdt: initialCreatorReward,
        adminFeeUsdt: initialAdminFee,
        poolUsdt: initialLiquidity,
        creatorWallet: creatorAddress,
        traderWallet: creatorAddress,
        txSignature: confirmedSplitTxSignature,
        onChainSubmitted: true,
      };
      setCreatorRewardLedger((prev) => [rewardEntry, ...prev.slice(0, 99)]);

      setActivities((prev) => [
        {
          id: `act-init-buy-${now}`,
          type: 'BUY',
          timestamp: now,
          empireId: coinId,
          coord: finalCoord,
          empireName: params.name,
          ticker: params.ticker,
          color: params.color,
          usdtAmount: initialBuy,
          sharesAmount: creatorTokensBought,
          adminFeeUsdt: initialAdminFee,
          creatorRewardUsdt: initialCreatorReward,
          poolUsdt: initialLiquidity,
          creatorWallet: creatorAddress,
          actorWallet: creatorAddress,
          txSignature: confirmedSplitTxSignature,
          onChainSubmitted: true,
          summary: `${shortenAddress(creatorAddress)} launched & bought ${formatShares(
            creatorTokensBought
          )} $${params.ticker} for ${formatUsdt(initialBuy)}`,
        },
        ...prev.slice(0, 59),
      ]);

      await recordCreatorRewardInSupabase(
        rewardEntry,
        initialCreatorReward,
        initialLiquidity,
        initialPrice,
        creatorTokensBought,
        initialCurveShares,
        initialBuy
      );

      void refreshWalletBalanceFromRpc();
      spawnArcadePopup(
        `+${formatShares(creatorTokensBought)} $${params.ticker}`,
        `Launched · -${initialBuySol.toFixed(4)} SOL (${formatUsdt(initialBuy)})`,
        'buy'
      );
    } else {
      setActivities((prev) => [
        {
          id: `act-launch-${now}`,
          type: 'MINT',
          timestamp: now,
          empireId: coinId,
          coord: finalCoord,
          empireName: params.name,
          ticker: params.ticker,
          color: params.color,
          usdtAmount: 0,
          creatorWallet: creatorAddress,
          actorWallet: creatorAddress,
          summary: `${shortenAddress(creatorAddress)} launched ${params.name} ($${params.ticker}) on ${finalCoord}`,
        },
        ...prev.slice(0, 59),
      ]);

      spawnArcadePopup(`$${params.ticker} LIVE`, `Plot ${finalCoord} · 1B Supply`, 'mint');
    }

    setTargetFieldPlot(null);
    setActiveTab('map');
    setTradeInitialTab('buy');
    setSelectedPlotId(coinId);
    return { ok: true, txSignature: confirmedSplitTxSignature };
  };

  const handleBuy = async (
    plotId: string,
    grossUsdt: number
  ): Promise<{ ok: boolean; txSignature?: string; error?: string }> => {
    if (!wallet.connected || !wallet.address) {
      return { ok: false, error: 'Log in with Google or Email first.' };
    }
    if (!Number.isFinite(grossUsdt) || grossUsdt <= 0) {
      return { ok: false, error: 'Enter a valid USD trade amount.' };
    }
    const currentSol = wallet.solBalance ?? 0;
    if (currentSol < MIN_SOL_FOR_GAS) {
      return {
        ok: false,
        error: `Insufficient SOL for gas fees (${currentSol.toFixed(
          4
        )} SOL). Deposit at least ${MIN_SOL_FOR_GAS} SOL on Solana.`,
      };
    }
    let activeSolUsdPrice = solUsdPrice;
    if (!activeSolUsdPrice || activeSolUsdPrice <= 0) {
      activeSolUsdPrice = await fetchLiveSolUsdPrice();
    }
    if (!activeSolUsdPrice || activeSolUsdPrice <= 0) {
      return {
        ok: false,
        error: 'Could not fetch live SOL/USD price. Please try again in a moment.',
      };
    }
    const buySolAmount = grossUsdt / activeSolUsdPrice;
    const requiredSolTotal = buySolAmount + MIN_SOL_FOR_GAS;
    if (currentSol < requiredSolTotal) {
      return {
        ok: false,
        error: `Insufficient SOL balance (${formatUsdt(
          currentSol * activeSolUsdPrice
        )} / ${currentSol.toFixed(4)} SOL available; need ~${requiredSolTotal.toFixed(
          4
        )} SOL incl. gas).`,
      };
    }

    const plot = plotsRef.current.find((p) => p.id === plotId);
    if (!plot || !plot.claimed) {
      return { ok: false, error: 'Selected Empire was not found.' };
    }

    const buyEmpireKey = plot.empireId || plot.id;
    if (tradeInFlightRef.current.has(buyEmpireKey)) {
      return { ok: false, error: 'A trade on this Empire is already confirming. Please wait.' };
    }
    tradeInFlightRef.current.add(buyEmpireKey);

    try {
    const maxAvail = Math.max(0, BONDING_CURVE_CAP_SHARES - plot.circulatingCurveShares);
    const baseFloor =
      plot.initialPriceUsdt && plot.initialPriceUsdt > 0
        ? plot.initialPriceUsdt
        : BASE_FLOOR_PRICE_USDT;
    const slope = getEffectiveSlope(baseFloor, BONDING_CURVE_CAP_SHARES);
    const feeProfile = resolveEmpireFeeProfile(
      buyEmpireKey,
      wars,
      Date.now(),
      plot.warBoostUntil
    );
    const quote = calculateBuyQuote(
      grossUsdt,
      plot.circulatingCurveShares,
      false,
      maxAvail,
      baseFloor,
      slope,
      feeProfile.creatorFeePct,
      feeProfile.adminFeePct
    );

    if (quote.sharesReceived <= 0) {
      return { ok: false, error: 'No bonding curve shares available for this amount.' };
    }

    const resolvedAdminWallet = OFFICIAL_ADMIN_WALLET;
    const resolvedCreatorWallet =
      plot.creatorWallet || plot.ownerWallet || resolvedAdminWallet;

    // 1. Execute and strictly confirm `buy_shares(amount)` on our Devnet Anchor contract
    // using the user's built-in Privy Embedded Wallet (strict 1.0% fee: 0.3% Creator / 0.7% Admin).
    const buyLamports = BigInt(Math.max(1, Math.round(buySolAmount * 1_000_000_000)));
    const { walletAddress: privyBuyWalletAddr, signTx: privyBuySignTx } =
      await ensurePrivySolanaSignTx();
    let signedRes;
    try {
      const contractRes = await buySharesOnChain({
        empireId: buyEmpireKey,
        amount: buyLamports,
        creatorWallet: resolvedCreatorWallet,
        adminWallet: resolvedAdminWallet,
        walletAddress: privyBuyWalletAddr || wallet.address,
        embeddedSecretKey: wallet.embeddedSecretKey,
        privySignTransaction: privyBuySignTx,
      });
      signedRes = { txSignature: contractRes.txSignature };
    } catch (err) {
      return { ok: false, error: formatSolanaTxError(err) };
    }

    const now = Date.now();
    const buyKey = plot.empireId || plot.id;
    const newLiquidity = Number((plot.liquidityPoolUsdt + quote.netCurveUsdt).toFixed(4));
    const newVolume = Number((plot.volume24hUsdt + grossUsdt).toFixed(2));
    const newCreatorRewardsTotal = Number(
      ((plot.creatorRewardsEarned ?? 0) + quote.creatorRewardUsdt).toFixed(6)
    );
    const buyOpen = plot.currentPrice;
    const buyClose = Number(quote.newPrice.toFixed(8));
    const wickPad = Math.max(1e-8, baseFloor * 0.02);
    const newHistory = [
      ...plot.priceHistory.slice(-47),
      {
        timestamp: now,
        price: buyClose,
        label: getTimeLabel(),
        open: buyOpen,
        high: Number((Math.max(buyOpen, buyClose) + wickPad).toFixed(8)),
        low: Number(Math.max(baseFloor, Math.min(buyOpen, buyClose) - wickPad * 0.5).toFixed(8)),
        close: buyClose,
        volumeUsdt: Number(grossUsdt.toFixed(2)),
        tradeSide: 'buy' as const,
      },
    ];

    const isSelfCreator =
      wallet.address === resolvedCreatorWallet ||
      (isAdmin && Boolean(resolvedAdminWallet) && resolvedCreatorWallet === resolvedAdminWallet);
    const netWalletDelta = isSelfCreator
      ? -grossUsdt + quote.creatorRewardUsdt
      : -grossUsdt;

    const netSolDelta = netWalletDelta / activeSolUsdPrice;
    setWallet((prev) => ({
      ...prev,
      solBalance: Number(Math.max(0, (prev.solBalance ?? 0) + netSolDelta).toFixed(6)),
    }));

    setPlots((prev) =>
      prev.map((p) =>
        (p.empireId || p.id) === buyKey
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

    const existingHolding = holdingsRef.current[buyKey];
    const prevShares = existingHolding?.shares ?? 0;
    const prevInvested = existingHolding?.totalInvestedUsdt ?? 0;
    const totalShares = prevShares + quote.sharesReceived;
    const totalInvested = prevInvested + grossUsdt;
    const updatedHolding: UserHolding = {
      plotId: plot.id,
      shares: totalShares,
      avgEntryPrice: totalShares > 0 ? totalInvested / totalShares : quote.newPrice,
      totalInvestedUsdt: totalInvested,
    };

    holdingsRef.current = {
      ...holdingsRef.current,
      [buyKey]: updatedHolding,
    };
    setHoldings((prev) => ({
      ...prev,
      [buyKey]: updatedHolding,
    }));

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
        routedTo: resolvedAdminWallet,
        txSignature: signedRes.txSignature,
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
      txSignature: signedRes.txSignature,
      onChainSubmitted: true,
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
        txSignature: signedRes.txSignature,
        onChainSubmitted: true,
        summary: `Bought ${formatShares(quote.sharesReceived)} $${plot.ticker} for ${formatUsdt(
          grossUsdt
        )}`,
      },
      ...prev.slice(0, 59),
    ]);

    // 2. Persist confirmed trade & unified holding to Supabase
    await Promise.all([
      upsertUserHoldingInSupabase({
        empireId: buyKey,
        walletAddress: wallet.address!,
        userEmail: wallet.email,
        shares: updatedHolding.shares,
        avgEntryPrice: updatedHolding.avgEntryPrice,
        totalInvestedUsdt: updatedHolding.totalInvestedUsdt,
      }),
      recordCreatorRewardInSupabase(
        rewardEntry,
        newCreatorRewardsTotal,
        newLiquidity,
        quote.newPrice,
        quote.sharesReceived,
        quote.newCurveShares,
        newVolume
      ),
    ]);

    // Record live 1v1 War trading volume & MC growth
    const buyUpdatedMc = Number(
      (quote.newPrice * (plot.totalSupply || TOTAL_PLOT_SUPPLY)).toFixed(2)
    );
    const { updated: updatedWarsAfterBuy, touched: touchedBuyWars } =
      applyTradeVolumeToWars(warsRef.current, buyKey, grossUsdt, now, buyUpdatedMc);
    if (touchedBuyWars.length > 0) {
      warsRef.current = updatedWarsAfterBuy;
      setWars(updatedWarsAfterBuy);
      saveLocalWars(updatedWarsAfterBuy);
      for (const w of touchedBuyWars) {
        void syncWarToBackend(w);
      }
    }

    void refreshWalletBalanceFromRpc();
    spawnArcadePopup(
      `+${formatShares(quote.sharesReceived)} $${plot.ticker}`,
      `-${buySolAmount.toFixed(4)} SOL (${formatUsdt(grossUsdt)})`,
      'buy'
    );
    return { ok: true, txSignature: signedRes.txSignature };
    } finally {
      tradeInFlightRef.current.delete(buyEmpireKey);
    }
  };

  const handleSell = async (
    plotId: string,
    sharesToSell: number
  ): Promise<{ ok: boolean; txSignature?: string; error?: string }> => {
    const plot = plotsRef.current.find((p) => p.id === plotId);
    if (!plot || !plot.claimed || !wallet.connected || !wallet.address) {
      return { ok: false, error: 'Log in with Google or Email first.' };
    }

    const holdingKey = plot.empireId || plot.id;
    if (tradeInFlightRef.current.has(holdingKey)) {
      return { ok: false, error: 'A trade on this Empire is already confirming. Please wait.' };
    }
    const existing = holdingsRef.current[holdingKey];
    const userOwnedShares = existing?.shares ?? 0;
    if (userOwnedShares <= 0) {
      return { ok: false, error: 'You do not hold any shares of this Empire to sell.' };
    }
    if (!Number.isFinite(sharesToSell) || sharesToSell <= 0 || sharesToSell > userOwnedShares) {
      return { ok: false, error: 'Insufficient share balance to sell.' };
    }
    if ((wallet.solBalance ?? 0) < MIN_SOL_FOR_GAS) {
      return {
        ok: false,
        error: `Insufficient SOL for gas fees (${(wallet.solBalance ?? 0).toFixed(
          4
        )} SOL). Deposit at least ${MIN_SOL_FOR_GAS} SOL on Solana.`,
      };
    }

    tradeInFlightRef.current.add(holdingKey);
    try {
    const baseFloor =
      plot.initialPriceUsdt && plot.initialPriceUsdt > 0
        ? plot.initialPriceUsdt
        : BASE_FLOOR_PRICE_USDT;
    const slope = getEffectiveSlope(baseFloor, BONDING_CURVE_CAP_SHARES);

    const sellFeeProfile = resolveEmpireFeeProfile(
      holdingKey,
      wars,
      Date.now(),
      plot.warBoostUntil
    );
    const quote = calculateSellQuote(
      sharesToSell,
      plot.circulatingCurveShares,
      plot.liquidityPoolUsdt,
      false,
      baseFloor,
      slope,
      sellFeeProfile.creatorFeePct,
      sellFeeProfile.adminFeePct
    );

    // 1. Execute and strictly confirm `sell_shares(amount)` on our Devnet Anchor contract
    // using the user's built-in Privy Embedded Wallet.
    const resolvedAdminWallet = OFFICIAL_ADMIN_WALLET;
    const resolvedCreatorWallet =
      plot.creatorWallet || plot.ownerWallet || resolvedAdminWallet;
    const activeSellSolUsdPrice =
      solUsdPrice && solUsdPrice > 0 ? solUsdPrice : await fetchLiveSolUsdPrice();
    if (!activeSellSolUsdPrice || activeSellSolUsdPrice <= 0) {
      return {
        ok: false,
        error: 'Could not fetch live SOL/USD price. Please try again in a moment.',
      };
    }
    const sellLamports = BigInt(
      Math.max(1, Math.round((quote.grossPayoutUsdt / activeSellSolUsdPrice) * 1_000_000_000))
    );
    const { walletAddress: privySellWalletAddr, signTx: privySellSignTx } =
      await ensurePrivySolanaSignTx();
    let signedRes;
    try {
      const contractRes = await sellSharesOnChain({
        empireId: holdingKey,
        amount: sellLamports,
        creatorWallet: resolvedCreatorWallet,
        adminWallet: resolvedAdminWallet,
        walletAddress: privySellWalletAddr || wallet.address,
        embeddedSecretKey: wallet.embeddedSecretKey,
        privySignTransaction: privySellSignTx,
      });
      signedRes = { txSignature: contractRes.txSignature };
    } catch (err) {
      return { ok: false, error: formatSolanaTxError(err) };
    }

    const now = Date.now();
    const newLiquidity = Number(
      Math.max(0, plot.liquidityPoolUsdt - quote.grossPayoutUsdt).toFixed(4)
    );
    const newVolume = Number((plot.volume24hUsdt + quote.grossPayoutUsdt).toFixed(2));
    const newCreatorRewardsTotal = Number(
      ((plot.creatorRewardsEarned ?? 0) + quote.creatorRewardUsdt).toFixed(6)
    );
    const sellOpen = plot.currentPrice;
    const sellClose = Number(quote.newPrice.toFixed(8));
    const wickPad = Math.max(1e-8, baseFloor * 0.02);
    const newHistory = [
      ...plot.priceHistory.slice(-47),
      {
        timestamp: now,
        price: sellClose,
        label: getTimeLabel(),
        open: sellOpen,
        high: Number((Math.max(sellOpen, sellClose) + wickPad * 0.7).toFixed(8)),
        low: Number(Math.max(baseFloor, Math.min(sellOpen, sellClose) - wickPad).toFixed(8)),
        close: sellClose,
        volumeUsdt: Number(quote.grossPayoutUsdt.toFixed(2)),
        tradeSide: 'sell' as const,
      },
    ];

    const isSelfCreator =
      wallet.address === resolvedCreatorWallet ||
      (isAdmin && Boolean(resolvedAdminWallet) && resolvedCreatorWallet === resolvedAdminWallet);
    const creatorCredit = isSelfCreator ? quote.creatorRewardUsdt : 0;

    const payoutSol =
      (quote.netPayoutUsdt + creatorCredit) / activeSellSolUsdPrice;
    setWallet((prev) => ({
      ...prev,
      solBalance: Number(((prev.solBalance ?? 0) + payoutSol).toFixed(6)),
    }));

    setPlots((prev) =>
      prev.map((p) =>
        (p.empireId || p.id) === holdingKey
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
              lastTradeSide: 'sell',
            }
          : p
      )
    );

    setRecentTradeFlash({ empireKey: holdingKey, side: 'sell', nonce: now });
    setTimeout(() => {
      setRecentTradeFlash((curr) => (curr?.nonce === now ? null : curr));
    }, 900);

    const currentOwnedBeforeSell = holdingsRef.current[holdingKey]?.shares ?? 0;
    const remShares = Math.max(0, currentOwnedBeforeSell - sharesToSell);
    const ratioLeft = currentOwnedBeforeSell > 0 ? remShares / currentOwnedBeforeSell : 0;
    const updatedHolding: UserHolding = {
      plotId: plot.id,
      shares: remShares,
      avgEntryPrice: existing?.avgEntryPrice ?? plot.currentPrice,
      totalInvestedUsdt: Math.max(0, (existing?.totalInvestedUsdt ?? 0) * ratioLeft),
    };
    const nextHoldingsRef = { ...holdingsRef.current };
    if (remShares <= 0.0001) {
      delete nextHoldingsRef[holdingKey];
    } else {
      nextHoldingsRef[holdingKey] = updatedHolding;
    }
    holdingsRef.current = nextHoldingsRef;
    setHoldings((prev) => {
      const next = { ...prev };
      if (remShares <= 0.0001) {
        delete next[holdingKey];
      } else {
        next[holdingKey] = updatedHolding;
      }
      return next;
    });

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
        routedTo: resolvedAdminWallet,
        txSignature: signedRes.txSignature,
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
      txSignature: signedRes.txSignature,
      onChainSubmitted: true,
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
        txSignature: signedRes.txSignature,
        onChainSubmitted: true,
        summary: `Sold ${formatShares(sharesToSell)} $${plot.ticker} for ${formatUsdt(
          quote.netPayoutUsdt
        )}`,
      },
      ...prev.slice(0, 59),
    ]);

    // 2. Persist confirmed sell & exact deducted holding directly to Supabase
    await Promise.all([
      upsertUserHoldingInSupabase({
        empireId: holdingKey,
        walletAddress: wallet.address!,
        userEmail: wallet.email,
        shares: remShares <= 0.0001 ? 0 : updatedHolding.shares,
        avgEntryPrice: updatedHolding.avgEntryPrice,
        totalInvestedUsdt: remShares <= 0.0001 ? 0 : updatedHolding.totalInvestedUsdt,
      }),
      recordCreatorRewardInSupabase(
        rewardEntry,
        newCreatorRewardsTotal,
        newLiquidity,
        quote.newPrice,
        sharesToSell,
        quote.newCurveShares,
        newVolume
      ),
    ]);

    // Record live 1v1 War trading volume & MC growth
    const sellUpdatedMc = Number(
      (quote.newPrice * (plot.totalSupply || TOTAL_PLOT_SUPPLY)).toFixed(2)
    );
    const { updated: updatedWarsAfterSell, touched: touchedSellWars } =
      applyTradeVolumeToWars(warsRef.current, holdingKey, quote.grossPayoutUsdt, now, sellUpdatedMc);
    if (touchedSellWars.length > 0) {
      warsRef.current = updatedWarsAfterSell;
      setWars(updatedWarsAfterSell);
      saveLocalWars(updatedWarsAfterSell);
      for (const w of touchedSellWars) {
        void syncWarToBackend(w);
      }
    }

    void refreshWalletBalanceFromRpc();
    spawnArcadePopup(
      `+${payoutSol.toFixed(4)} SOL (${formatUsdt(quote.netPayoutUsdt)})`,
      `-${formatShares(sharesToSell)} $${plot.ticker}`,
      'sell'
    );
    return { ok: true, txSignature: signedRes.txSignature };
    } finally {
      tradeInFlightRef.current.delete(holdingKey);
    }
  };

  const handleDisconnectWallet = () => {
    clearWalletSession();
    void signOutSupabase();
    void privyLogout();
    historyInitializedRef.current = false;
    setSelectedPlotId(null);
    setActiveTab('map');
    holdingsRef.current = {};
    setHoldings({});
    setAdminHoldings([]);
    setWallet({
      connected: false,
      provider: null,
      address: null,
      usdtBalance: 0,
      solBalance: 0,
      chainLabel: 'Disconnected',
    });
  };

  const handleWithdrawUsdt = async (
    toAddress: string,
    amount: number
  ): Promise<{ ok: boolean; txSignature?: string; error?: string }> => {
    if (!wallet.connected || !wallet.address) {
      return { ok: false, error: 'Connect your wallet first.' };
    }
    if (!toAddress || toAddress.trim().length < 32) {
      return { ok: false, error: 'Enter a valid destination Solana wallet address.' };
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      return { ok: false, error: 'Enter a valid USDC amount.' };
    }
    if ((wallet.solBalance ?? 0) < MIN_SOL_FOR_GAS) {
      return {
        ok: false,
        error: `Insufficient SOL for gas fees (${(wallet.solBalance ?? 0).toFixed(
          4
        )} SOL). Deposit at least ${MIN_SOL_FOR_GAS} SOL on Solana.`,
      };
    }
    if (amount > wallet.usdtBalance) {
      return { ok: false, error: 'Insufficient SPL-USDC balance.' };
    }

    try {
      const { txSignature } = await executeVerifiedWithdrawUsdcTx({
        walletAddress: wallet.address,
        destinationAddress: toAddress.trim(),
        amountUsdc: amount,
        embeddedSecretKey: wallet.embeddedSecretKey,
        privySignAndSend: getPrivySolanaSigner(),
        fallbackSol: wallet.solBalance ?? 0,
        fallbackUsdc: wallet.usdtBalance,
      });

      setWallet((prev) => ({
        ...prev,
        usdtBalance: Number(Math.max(0, prev.usdtBalance - amount).toFixed(4)),
      }));
      void refreshWalletBalanceFromRpc();
      spawnArcadePopup(`-${formatUsdt(amount)} USDC`, `Sent to ${shortenAddress(toAddress)}`, 'sell');
      return { ok: true, txSignature };
    } catch (err) {
      return { ok: false, error: formatSolanaTxError(err) };
    }
  };

  const handleWithdrawSol = async (
    toAddress: string,
    amountSol: number
  ): Promise<{ ok: boolean; txSignature?: string; error?: string }> => {
    if (!wallet.connected || !wallet.address) {
      return { ok: false, error: 'Connect your wallet first.' };
    }
    if (!toAddress || toAddress.trim().length < 32) {
      return { ok: false, error: 'Enter a valid destination Solana wallet address.' };
    }
    if (!Number.isFinite(amountSol) || amountSol <= 0) {
      return { ok: false, error: 'Enter a valid SOL amount.' };
    }
    if (amountSol > (wallet.solBalance ?? 0)) {
      return { ok: false, error: 'Insufficient SOL balance.' };
    }

    try {
      const { walletAddress: privyWithdrawAddr, signTx: privyWithdrawSignTx } =
        await ensurePrivySolanaSignTx();
      const privySignAndSend: PrivySignAndSendFn | undefined = privyWithdrawSignTx
        ? async (txBytes: Uint8Array) => {
            const { signedTransaction } = await privyWithdrawSignTx(txBytes);
            const { Connection, SendTransactionError } = await import('@solana/web3.js');
            let lastErr: unknown = null;
            for (let i = 0; i < SOLANA_DEVNET_RPCS.length; i++) {
              const connection = new Connection(SOLANA_DEVNET_RPCS[i], 'confirmed');
              try {
                const sig = await withRpcRetry(
                  () =>
                    connection.sendRawTransaction(signedTransaction, {
                      skipPreflight: false,
                      preflightCommitment: 'confirmed',
                      maxRetries: 3n,
                    }),
                  { retries: 2, delayMs: 600, shouldRetry: isTransientRpcError }
                );
                return { signature: decodeBase58(sig) };
              } catch (err) {
                lastErr = err;
                const msg = (err instanceof Error ? err.message : String(err ?? '')).toLowerCase();
                const retryable =
                  msg.includes('429') ||
                  msg.includes('too many requests') ||
                  msg.includes('failed to fetch') ||
                  msg.includes('networkerror');
                if (retryable && i < SOLANA_DEVNET_RPCS.length - 1) continue;
                if (err instanceof SendTransactionError) {
                  let logs: string[] = [];
                  try {
                    const fetched = await err.getLogs(connection);
                    if (Array.isArray(fetched)) logs = fetched;
                  } catch {
                    logs = Array.isArray(err.logs) ? err.logs : [];
                  }
                  throw new Error(
                    logs.length > 0 ? `${err.message}\nLogs:\n${logs.join('\n')}` : err.message
                  );
                }
                throw err;
              }
            }
            throw lastErr ?? new Error('Unable to broadcast withdrawal transaction.');
          }
        : getPrivySolanaSigner();

      const { txSignature } = await executeVerifiedWithdrawSolTx({
        walletAddress: privyWithdrawAddr || wallet.address,
        destinationAddress: toAddress.trim(),
        amountSol,
        embeddedSecretKey: wallet.embeddedSecretKey,
        privySignAndSend,
        fallbackSol: wallet.solBalance ?? 0,
        fallbackUsdc: wallet.usdtBalance,
      });

      setWallet((prev) => ({
        ...prev,
        solBalance: Number(Math.max(0, (prev.solBalance ?? 0) - amountSol).toFixed(6)),
      }));
      void refreshWalletBalanceFromRpc();
      spawnArcadePopup(`-${amountSol} SOL`, `Sent to ${shortenAddress(toAddress)}`, 'sell');
      return { ok: true, txSignature };
    } catch (err) {
      return { ok: false, error: formatSolanaTxError(err) };
    }
  };

  const handleExecuteSwap = useCallback(
    async (params: {
      direction: SwapDirection;
      inAmountUi: number;
      outAmountUi: number;
      quoteResponse: JupiterQuoteResponse;
    }): Promise<{ ok: boolean; txSignature?: string; error?: string }> => {
      if (!wallet.connected || !wallet.address) {
        return { ok: false, error: 'Connect your wallet first.' };
      }

      const currentSol = wallet.solBalance ?? 0;
      const currentUsdc = wallet.usdtBalance ?? 0;

      if (currentSol < MIN_SOL_FOR_GAS) {
        return {
          ok: false,
          error: `Insufficient SOL for gas fees (${currentSol.toFixed(
            4
          )} SOL). Deposit at least ${MIN_SOL_FOR_GAS} SOL on Solana.`,
        };
      }

      if (params.direction === 'SOL_TO_USDC') {
        if (params.inAmountUi <= 0 || params.inAmountUi + MIN_SOL_FOR_GAS > currentSol) {
          return {
            ok: false,
            error: `Insufficient SOL (${currentSol.toFixed(
              4
            )} SOL). Keep at least ${MIN_SOL_FOR_GAS} SOL for gas fees.`,
          };
        }
      } else {
        if (params.inAmountUi <= 0 || params.inAmountUi > currentUsdc) {
          return { ok: false, error: 'Insufficient USDC balance for this swap.' };
        }
      }

      try {
        const { txSignature } = await executeJupiterSwap({
          direction: params.direction,
          inAmountUi: params.inAmountUi,
          quoteResponse: params.quoteResponse,
          walletAddress: wallet.address,
          embeddedSecretKey: wallet.embeddedSecretKey,
          privySignAndSend: getPrivySolanaSigner(),
          fallbackSol: currentSol,
          fallbackUsdc: currentUsdc,
        });

        await refreshWalletBalanceFromRpc();
        window.setTimeout(() => {
          void refreshWalletBalanceFromRpc();
        }, 1800);

        const outLabel =
          params.direction === 'SOL_TO_USDC'
            ? `+${params.outAmountUi.toFixed(2)} USDC`
            : `+${params.outAmountUi.toFixed(4)} SOL`;
        const inLabel =
          params.direction === 'SOL_TO_USDC'
            ? `-${params.inAmountUi.toFixed(4)} SOL`
            : `-${params.inAmountUi.toFixed(2)} USDC`;

        spawnArcadePopup(outLabel, `Swapped ${inLabel}`, 'buy');
        return { ok: true, txSignature };
      } catch (err) {
        return {
          ok: false,
          error: formatSolanaTxError(err),
        };
      }
    },
    [
      wallet.connected,
      wallet.address,
      wallet.solBalance,
      wallet.usdtBalance,
      wallet.embeddedSecretKey,
      getPrivySolanaSigner,
      refreshWalletBalanceFromRpc,
      spawnArcadePopup,
    ]
  );

  const handleWithdrawAdminFeesSol = async (
    toAddress: string,
    amountSol: number,
    usdEquivalent: number
  ): Promise<{ ok: boolean; txSignature?: string; error?: string }> => {
    if (!isAdmin) {
      return { ok: false, error: 'Admin access required.' };
    }
    const res = await handleWithdrawSol(toAddress, amountSol);
    if (!res.ok || !res.txSignature) {
      return res;
    }
    const now = Date.now();
    const payoutEntry: AdminPayoutEntry = {
      id: `adm-payout-${now}`,
      timestamp: now,
      kind: 'WITHDRAW_SOL',
      usdtAmount: Number(Math.max(0, usdEquivalent).toFixed(4)),
      solAmount: Number(amountSol.toFixed(6)),
      toAddress: toAddress.trim(),
      txSignature: res.txSignature,
      label: 'Admin Fee Withdrawal (SOL)',
    };
    setPhantomPayouts((prev) => [payoutEntry, ...prev]);
    setWithdrawnUsdt((prev) => Number((prev + payoutEntry.usdtAmount).toFixed(4)));
    void recordAdminPayoutInSupabase(payoutEntry);
    return res;
  };

  const handleResetArena = () => {
    if (!isAdmin) return;
    void (async () => {
      const remoteEmpires = await ensureSeededEmpiresInSupabase();
      if (remoteEmpires) {
        setPlots(remoteEmpires);
        const txData = await fetchTradeActivitiesFromSupabase(remoteEmpires);
        if (txData) {
          setActivities(txData.activities);
          setCreatorRewardLedger(txData.rewards);
        }
      }
      const [remoteTotalFees, remotePayouts] = await Promise.all([
        fetchTotalAdminFeesFromSupabase(),
        fetchAdminPayoutsFromSupabase(),
      ]);
      if (remoteTotalFees !== null) {
        setTotalTxTaxesUsdt(remoteTotalFees);
      }
      setPhantomPayouts(remotePayouts);
      const totalWithdrawn = remotePayouts.reduce(
        (acc, p) => acc + Number(p.usdtAmount || 0),
        0
      );
      setWithdrawnUsdt(Number(totalWithdrawn.toFixed(4)));
      await syncHoldingsFromSupabase();
    })();
  };

  const selectedPlot = useMemo(
    () => plots.find((p) => p.id === selectedPlotId) ?? null,
    [plots, selectedPlotId]
  );

  const rankedEmpires = useMemo(() => {
    const unique = new Map<string, Plot>();
    for (const p of plots) {
      if (p.claimed) {
        const key = p.empireId || p.id;
        if (!unique.has(key)) unique.set(key, p);
      }
    }
    return Array.from(unique.values()).sort(
      (a, b) =>
        b.currentPrice * (b.totalSupply || TOTAL_PLOT_SUPPLY) -
        a.currentPrice * (a.totalSupply || TOTAL_PLOT_SUPPLY)
    );
  }, [plots]);

  const isCoinDetailOpen = Boolean(selectedPlot && selectedPlot.claimed);

  // Strict Auth Gate: Block arena access until authenticated via Privy Email OTP or Google
  if (!wallet.connected) {
    return (
      <AuthGateScreen
        onAuthenticatedViaSupabaseOtp={async (email) => {
          const embedded = await createPrivyEmbeddedWalletAsync({
            method: 'email',
            email,
            displayName: email.split('@')[0],
          });
          const bal = await fetchSolanaMainnetBalances(embedded.address);
          const cachedSol = readCachedSolBalance(embedded.address);
          setWallet({
            ...embedded,
            usdtBalance: bal.syncedFromRpc ? bal.usdcBalance : 0,
            solBalance: bal.syncedFromRpc ? bal.solBalance : cachedSol ?? 0,
          });
        }}
      />
    );
  }

  return (
    <div className="min-h-screen bg-[#000000] cyber-grid-bg text-slate-100">
      <div className="pointer-events-none fixed top-[74px] left-1/2 -translate-x-1/2 z-[60] flex flex-col items-center gap-1.5">
        <AnimatePresence>
          {arcadePopups.map((pop) => (
            <motion.div
              key={pop.id}
              initial={{ opacity: 0, y: 14, scale: 0.85 }}
              animate={{ opacity: 1, y: -12, scale: 1 }}
              exit={{ opacity: 0, y: -38, scale: 0.92 }}
              transition={{ duration: 0.75, ease: 'easeOut' }}
              className={`px-3.5 py-1.5 rounded-full border font-mono text-xs font-extrabold shadow-2xl flex items-center gap-2 whitespace-nowrap ${
                pop.tone === 'buy'
                  ? 'bg-[#4ade80] border-emerald-100 text-black shadow-[0_0_24px_rgba(74,222,128,0.5)]'
                  : pop.tone === 'sell'
                    ? 'bg-[#f87171] border-red-100 text-black shadow-[0_0_24px_rgba(248,113,113,0.5)]'
                    : 'bg-[#facc15] border-yellow-100 text-black shadow-[0_0_24px_rgba(250,204,21,0.5)]'
              }`}
            >
              <span>{pop.text}</span>
              <span className="opacity-80 text-[10px]">{pop.subtext}</span>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>

      {isCoinDetailOpen && selectedPlot ? (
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
          onClose={() => navigateBackOneStep(() => setSelectedPlotId(null))}
          wallet={wallet}
          solUsdPrice={solUsdPrice}
          holding={holdings[selectedPlot.empireId || selectedPlot.id]}
          adminWallet={adminWallet}
          onBuy={handleBuy}
          onSell={handleSell}
          onWithdrawSol={handleWithdrawSol}
          onOpenWalletModal={() => setIsLoginModalOpen(true)}
          onOpenProfileDrawer={(initialAction = 'none') => {
            setProfileInitialAction(initialAction);
            setIsProfileDrawerOpen(true);
          }}
          isAdmin={isAdmin}
          wars={wars}
          onChallengeEmpire={(defender) => handleOpenChallengeModal(defender)}
        />
      ) : (
        <div className="pb-28">
          <Header
            wallet={wallet}
            solUsdPrice={solUsdPrice}
            isAdmin={isAdmin}
            activities={activities}
            plots={plots}
            onSelectPlot={handleSelectPlot}
            onOpenHowItWorks={() => setIsHowItWorksOpen(true)}
            onOpenLoginModal={() => setIsLoginModalOpen(true)}
            onOpenProfileDrawer={(initialAction = 'none') => {
              setProfileInitialAction(initialAction);
              setIsProfileDrawerOpen(true);
            }}
            onOpenAdminTreasury={() => {
              if (isAdmin) setIsAdminTreasuryModalOpen(true);
            }}
          />

          <main className="max-w-6xl mx-auto px-3.5 sm:px-6 pt-3.5 pb-6 flex flex-col gap-5">
            {activeTab === 'map' && (
              <WarMap
                plots={plots}
                activities={activities}
                selectedPlotId={selectedPlotId}
                activeSubTab={arenaSubTab}
                onChangeSubTab={setArenaSubTab}
                isSearchOpen={isSearchOpen}
                onCloseSearch={() => navigateBackOneStep(() => setIsSearchOpen(false))}
                onSelectPlot={handleSelectPlot}
                onOpenMintPicker={() => {
                  setTargetFieldPlot(null);
                  setIsCreateModalOpen(true);
                }}
                recentTradeFlash={recentTradeFlash}
                wallet={wallet}
                isAdmin={isAdmin}
                holdings={holdings}
                wars={wars}
                pendingInboxCount={pendingInboxCount}
                onChallengeEmpire={(defender) => handleOpenChallengeModal(defender)}
                onOpenChallengePicker={() => handleOpenChallengeModal(null)}
                onAcceptWar={handleAcceptWar}
                onDeclineWar={handleDeclineWar}
                onSettleWar={handleSettleWarOnChain}
                onOpenEmpireById={(empireId) => {
                  const target = plots.find((p) => (p.empireId || p.id) === empireId);
                  if (target) handleSelectPlot(target, 'buy');
                }}
              />
            )}

            {activeTab === 'field' && (
              <EmpireFieldGrid
                plots={plots}
                recentTradeFlash={recentTradeFlash}
                onOpenTradePage={(plot) => handleSelectPlot(plot, 'buy')}
                onCreateOnPlot={(coord, row, col) => {
                  setTargetFieldPlot({ coord, row, col });
                  setIsCreateModalOpen(true);
                }}
              />
            )}

            {activeTab === 'trophy' && (
              <TrophyLeaderboardView
                plots={plots}
                activities={activities}
                wallet={wallet}
                holdings={holdings}
                wars={wars}
                solUsdPrice={solUsdPrice}
                onSelectPlot={handleSelectPlot}
                onWithdrawSol={handleWithdrawSol}
                onOpenWalletAction={(action) => {
                  setWalletPortfolioAction(action);
                  handleSelectTab('wallet');
                }}
              />
            )}

            {activeTab === 'wallet' && (
              <WalletPortfolioView
                isAdmin={isAdmin}
                initialAction={walletPortfolioAction}
                wallet={wallet}
                solUsdPrice={solUsdPrice}
                plots={plots}
                holdings={holdings}
                adminHoldings={isAdmin ? adminHoldings : []}
                activities={activities}
                creatorRewardLedger={creatorRewardLedger}
                wars={wars}
                totalAdminFeesUsdt={isAdmin ? totalTxTaxesUsdt : 0}
                onDisconnect={handleDisconnectWallet}
                onRefreshBalance={refreshWalletBalanceFromRpc}
                onWithdrawUsdt={handleWithdrawUsdt}
                onWithdrawSol={handleWithdrawSol}
                onExecuteSwap={handleExecuteSwap}
                onTradeEmpire={(plot, tab) => {
                  setActiveTab('map');
                  handleSelectPlot(plot, tab);
                }}
                onOpenMintModal={() => {
                  setTargetFieldPlot(null);
                  setIsCreateModalOpen(true);
                }}
              />
            )}

            {activeTab === 'admin' && isAdmin && (
              <AdminVault
                plots={plots}
                adminHoldings={adminHoldings}
                adminWallet={OFFICIAL_ADMIN_WALLET}
                solBalance={wallet.solBalance ?? 0}
                usdcBalance={wallet.usdtBalance}
                solUsdPrice={solUsdPrice}
                totalTxTaxesUsdt={totalTxTaxesUsdt}
                withdrawnUsdt={withdrawnUsdt}
                ledger={adminLedger}
                payoutHistory={phantomPayouts}
                onRefreshBalance={refreshWalletBalanceFromRpc}
                onSendSol={handleWithdrawSol}
                onSendUsdc={handleWithdrawUsdt}
                onWithdrawAdminFeesSol={handleWithdrawAdminFeesSol}
                onResetArena={handleResetArena}
                onOpenEmpire={(plot) => {
                  setActiveTab('map');
                  handleSelectPlot(plot, 'buy');
                }}
              />
            )}
          </main>

          <BottomNavDock
            activeTab={activeTab}
            isSearchOpen={isSearchOpen}
            onSelectArena={() => {
              setIsProfileDrawerOpen(false);
              setArenaSubTab('arena');
              handleSelectTab('map');
            }}
            onSelectField={() => {
              setIsProfileDrawerOpen(false);
              handleSelectTab('field');
            }}
            onSelectTrophy={() => {
              setIsProfileDrawerOpen(false);
              handleSelectTab('trophy');
            }}
            onSelectWallet={() => {
              setIsProfileDrawerOpen(false);
              handleSelectTab('wallet');
            }}
            onToggleSearch={() => {
              setIsProfileDrawerOpen(false);
              if (activeTab !== 'map') {
                handleSelectTab('map');
                setIsSearchOpen(true);
              } else {
                setIsSearchOpen((prev) => !prev);
              }
            }}
          />
        </div>
      )}

      <HowItWorksModal
        isOpen={isHowItWorksOpen}
        onClose={() => navigateBackOneStep(() => setIsHowItWorksOpen(false))}
        onStartNewCoin={() => {
          setTargetFieldPlot(null);
          setIsCreateModalOpen(true);
        }}
      />

      <MintModal
        isOpen={isCreateModalOpen}
        onClose={() =>
          navigateBackOneStep(() => {
            setIsCreateModalOpen(false);
            setTargetFieldPlot(null);
          })
        }
        wallet={wallet}
        solUsdPrice={solUsdPrice}
        adminWallet={adminWallet}
        targetPlot={targetFieldPlot}
        onCreateCoin={handleCreateCoin}
        onOpenWalletModal={() => setIsLoginModalOpen(true)}
        onOpenDepositModal={() => {
          setProfileInitialAction('deposit');
          setIsProfileDrawerOpen(true);
        }}
      />

      <WalletModal
        isOpen={isLoginModalOpen}
        onClose={() => navigateBackOneStep(() => setIsLoginModalOpen(false))}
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
        initialTab="held"
        initialAction={profileInitialAction}
        onClose={() =>
          navigateBackOneStep(() => {
            setIsProfileDrawerOpen(false);
            setProfileInitialAction('none');
          })
        }
        wallet={wallet}
        solUsdPrice={solUsdPrice}
        plots={plots}
        holdings={holdings}
        creatorRewardLedger={creatorRewardLedger}
        onDisconnect={handleDisconnectWallet}
        onRefreshBalance={refreshWalletBalanceFromRpc}
        onWithdrawUsdt={handleWithdrawUsdt}
        onWithdrawSol={handleWithdrawSol}
        onTradeEmpire={(plot, tab) => {
          setActiveTab('map');
          handleSelectPlot(plot, tab);
        }}
        onOpenMintModal={() => setIsCreateModalOpen(true)}
      />

      {isAdmin && (
        <AdminTreasuryModal
          isOpen={isAdminTreasuryModalOpen}
          isAdmin={isAdmin}
          onClose={() => navigateBackOneStep(() => setIsAdminTreasuryModalOpen(false))}
          plots={plots}
          adminHoldings={adminHoldings}
          adminWallet={OFFICIAL_ADMIN_WALLET}
          solBalance={wallet.solBalance ?? 0}
          usdcBalance={wallet.usdtBalance}
          solUsdPrice={solUsdPrice}
          totalTxTaxesUsdt={totalTxTaxesUsdt}
          withdrawnUsdt={withdrawnUsdt}
          onRefreshBalance={refreshWalletBalanceFromRpc}
          onSendSol={handleWithdrawSol}
          onSendUsdc={handleWithdrawUsdt}
          onWithdrawAdminFeesSol={handleWithdrawAdminFeesSol}
          onOpenFullAdminVault={() => {
            setIsAdminTreasuryModalOpen(false);
            handleSelectTab('admin');
          }}
        />
      )}

      <WarChallengeModal
        isOpen={isWarChallengeModalOpen}
        targetDefender={challengeTargetDefender}
        allEmpires={rankedEmpires}
        connectedWallet={wallet.address}
        onClose={() => navigateBackOneStep(() => setIsWarChallengeModalOpen(false))}
        onSendChallenge={handleSendWarChallenge}
      />
    </div>
  );
}
