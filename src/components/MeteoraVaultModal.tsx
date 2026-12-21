import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowDownRight,
  ArrowUpRight,
  Check,
  Copy,
  ExternalLink,
  Loader2,
  RefreshCw,
  Rocket,
  Settings2,
  ShieldCheck,
  Wallet,
  X,
} from 'lucide-react';
import {
  ADMIN_FEE_WALLET,
  METEORA_DBC_PROGRAM_ID,
  METEORA_MIGRATION_TARGET,
  METEORA_TOKEN_DECIMALS,
  METEORA_TOTAL_SUPPLY,
  type MeteoraNetwork,
  type MeteoraPoolProgress,
  type PhantomWalletAdapter,
  type StoredMeteoraPool,
  buyOnCurve,
  connectPhantomWallet,
  createMeteoraConnection,
  createPartnerConfig,
  getPhantomProvider,
  getPoolProgress,
  getSolscanUrl,
  launchEmpireToken,
  loadMeteoraConfigAddress,
  loadMeteoraPoolRecords,
  saveMeteoraConfigAddress,
  saveMeteoraPoolRecord,
  sellOnCurve,
} from '../lib/meteoraDbc';
import { MeteoraVaultBadge } from './MeteoraVaultBadge';

export type MeteoraModalTab = 'launch' | 'trade' | 'config';

interface MeteoraVaultModalProps {
  isOpen: boolean;
  isAdmin?: boolean;
  initialTab?: MeteoraModalTab;
  initialPoolAddress?: string;
  privyWalletAddress?: string | null;
  onClose: () => void;
  onPhantomConnected?: (address: string | null) => void;
}

export const MeteoraVaultModal: React.FC<MeteoraVaultModalProps> = ({
  isOpen,
  isAdmin = false,
  initialTab = 'launch',
  initialPoolAddress = '',
  privyWalletAddress = null,
  onClose,
  onPhantomConnected,
}) => {
  const [network, setNetwork] = useState<MeteoraNetwork>('devnet');
  const [activeTab, setActiveTab] = useState<MeteoraModalTab>(initialTab);
  const [phantom, setPhantom] = useState<PhantomWalletAdapter | null>(null);
  const [phantomAddress, setPhantomAddress] = useState<string | null>(null);

  // Partner Config state
  const [configAddress, setConfigAddress] = useState<string>(() =>
    loadMeteoraConfigAddress('devnet')
  );
  const [configTxSig, setConfigTxSig] = useState<string | null>(null);
  const [copiedConfig, setCopiedConfig] = useState(false);

  // Launch form state
  const [tokenName, setTokenName] = useState('');
  const [tokenSymbol, setTokenSymbol] = useState('');
  const [metadataUri, setMetadataUri] = useState('');
  const [launchedPool, setLaunchedPool] = useState<StoredMeteoraPool | null>(null);
  const [savedPools, setSavedPools] = useState<StoredMeteoraPool[]>([]);

  // Trade & Curve Progress state
  const [poolAddressInput, setPoolAddressInput] = useState(initialPoolAddress);
  const [poolProgress, setPoolProgress] = useState<MeteoraPoolProgress | null>(null);
  const [isLoadingProgress, setIsLoadingProgress] = useState(false);
  const [tradeSide, setTradeSide] = useState<'buy' | 'sell'>('buy');
  const [solAmountStr, setSolAmountStr] = useState('0.1');
  const [tokenAmountStr, setTokenAmountStr] = useState('100000');

  // Status feedback
  const [isBusy, setIsBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [statusTone, setStatusTone] = useState<'success' | 'error'>('success');
  const [lastTxSig, setLastTxSig] = useState<string | null>(null);

  // Strict admin config gating: signing requires 9XEcqn4CfftDGx3DJLdHgPc7KoF9YPUgeQvHaBztCEt2;
  // verified Admin can open the tab to connect/switch their external Phantom wallet.
  const isAdminFeeWallet =
    phantomAddress === ADMIN_FEE_WALLET || privyWalletAddress === ADMIN_FEE_WALLET;
  const canViewAdminConfig = isAdminFeeWallet || isAdmin;

  useEffect(() => {
    if (!isOpen) return;
    setSavedPools(loadMeteoraPoolRecords());
    const existing = getPhantomProvider();
    if (existing?.publicKey) {
      const addr = existing.publicKey.toBase58();
      setPhantom(existing);
      setPhantomAddress(addr);
      onPhantomConnected?.(addr);
    }
    if (initialPoolAddress) {
      setPoolAddressInput(initialPoolAddress);
    }
    if (initialTab === 'config' && !canViewAdminConfig) {
      setActiveTab('launch');
    } else {
      setActiveTab(initialTab);
    }
    setStatusMsg(null);
    setLastTxSig(null);
  }, [isOpen, initialTab, initialPoolAddress, canViewAdminConfig, onPhantomConnected]);

  useEffect(() => {
    setConfigAddress(loadMeteoraConfigAddress(network));
  }, [network]);

  useEffect(() => {
    if (!isOpen || activeTab !== 'trade' || !poolAddressInput.trim()) return;
    if (poolAddressInput.trim().length < 32) return;
    void handleRefreshProgress(poolAddressInput.trim());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, activeTab, network]);

  if (!isOpen) return null;

  const ensurePhantomConnected = async (): Promise<PhantomWalletAdapter> => {
    if (phantom && phantom.publicKey) {
      return phantom;
    }
    const { provider, address } = await connectPhantomWallet();
    setPhantom(provider);
    setPhantomAddress(address);
    onPhantomConnected?.(address);
    return provider;
  };

  const handleConnectPhantomClick = async (forceSwitch = false) => {
    setStatusMsg(null);
    try {
      if (forceSwitch) {
        const existing = phantom ?? getPhantomProvider();
        if (existing && (phantomAddress || existing.publicKey)) {
          try {
            await existing.disconnect?.();
          } catch {
            // ignore disconnect errors and proceed to connect prompt
          }
        }
      }
      const { provider, address } = await connectPhantomWallet();
      setPhantom(provider);
      setPhantomAddress(address);
      onPhantomConnected?.(address);
      setStatusTone('success');
      setStatusMsg(`Connected Phantom: ${address.slice(0, 6)}...${address.slice(-4)}`);
    } catch (err) {
      setStatusTone('error');
      setStatusMsg(err instanceof Error ? err.message : 'Failed to connect Phantom.');
    }
  };

  const handleInitPartnerConfig = async () => {
    setStatusMsg(null);
    setLastTxSig(null);
    setIsBusy(true);
    try {
      const wallet = await ensurePhantomConnected();
      const connection = createMeteoraConnection(network);
      const res = await createPartnerConfig(connection, wallet);
      setConfigAddress(res.configAddress);
      setConfigTxSig(res.txSignature);
      setLastTxSig(res.txSignature);
      saveMeteoraConfigAddress(network, res.configAddress);
      setStatusTone('success');
      setStatusMsg(
        `Partner Config initialized on ${network === 'devnet' ? 'Devnet' : 'Mainnet'}! All liquidity stays 100% locked inside Meteora DBC.`
      );
    } catch (err) {
      setStatusTone('error');
      setStatusMsg(
        err instanceof Error ? err.message : 'Failed to initialize Partner Config.'
      );
    } finally {
      setIsBusy(false);
    }
  };

  const handleLaunchToken = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMsg(null);
    setLastTxSig(null);

    const cleanName = tokenName.trim();
    const cleanSymbol = tokenSymbol.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    const cleanUri = metadataUri.trim();

    if (cleanName.length < 2) {
      setStatusTone('error');
      setStatusMsg('Enter a token name (at least 2 characters).');
      return;
    }
    if (cleanSymbol.length < 2 || cleanSymbol.length > 10) {
      setStatusTone('error');
      setStatusMsg('Enter a ticker symbol (2 to 10 letters/numbers).');
      return;
    }
    if (!configAddress.trim()) {
      setStatusTone('error');
      setStatusMsg(
        'Enter or initialize a Meteora Partner Config Address before launching a token.'
      );
      return;
    }

    setIsBusy(true);
    try {
      const wallet = await ensurePhantomConnected();
      const connection = createMeteoraConnection(network);
      const res = await launchEmpireToken(
        connection,
        wallet,
        configAddress.trim(),
        cleanName,
        cleanSymbol,
        cleanUri
      );
      const record: StoredMeteoraPool = {
        poolAddress: res.poolAddress,
        mintAddress: res.mintAddress,
        configAddress: configAddress.trim(),
        name: cleanName,
        symbol: cleanSymbol,
        uri: cleanUri,
        network,
        creatorWallet: wallet.publicKey!.toBase58(),
        txSignature: res.txSignature,
        createdAt: Date.now(),
      };
      saveMeteoraPoolRecord(record);
      setSavedPools(loadMeteoraPoolRecords());
      setLaunchedPool(record);
      setPoolAddressInput(res.poolAddress);
      setLastTxSig(res.txSignature);
      setStatusTone('success');
      setStatusMsg(`Launched $${cleanSymbol} with locked Meteora bonding curve vault!`);
      void handleRefreshProgress(res.poolAddress);
    } catch (err) {
      setStatusTone('error');
      setStatusMsg(err instanceof Error ? err.message : 'Failed to launch token on Meteora.');
    } finally {
      setIsBusy(false);
    }
  };

  const handleRefreshProgress = async (targetPool?: string) => {
    const addr = (targetPool ?? poolAddressInput).trim();
    if (!addr || addr.length < 32) {
      setStatusTone('error');
      setStatusMsg('Enter a valid Meteora bonding curve pool address.');
      return;
    }
    setIsLoadingProgress(true);
    try {
      const connection = createMeteoraConnection(network);
      const progress = await getPoolProgress(connection, addr);
      setPoolProgress(progress);
      setStatusMsg(null);
    } catch (err) {
      setPoolProgress(null);
      setStatusTone('error');
      setStatusMsg(
        err instanceof Error ? err.message : 'Could not fetch pool progress from Meteora.'
      );
    } finally {
      setIsLoadingProgress(false);
    }
  };

  const handleExecuteVaultTrade = async () => {
    setStatusMsg(null);
    setLastTxSig(null);
    const addr = poolAddressInput.trim();
    if (!addr || addr.length < 32) {
      setStatusTone('error');
      setStatusMsg('Paste or select a valid Meteora pool address first.');
      return;
    }

    setIsBusy(true);
    try {
      const wallet = await ensurePhantomConnected();
      const connection = createMeteoraConnection(network);
      if (tradeSide === 'buy') {
        const solAmt = parseFloat(solAmountStr);
        if (!Number.isFinite(solAmt) || solAmt <= 0) {
          throw new Error('Enter a valid SOL amount to buy.');
        }
        const res = await buyOnCurve(connection, wallet, addr, solAmt);
        setLastTxSig(res.txSignature);
        setStatusTone('success');
        setStatusMsg(
          `Bought ~${res.estimatedTokens.toLocaleString(undefined, {
            maximumFractionDigits: 2,
          })} tokens for ${solAmt} SOL (100% liquidity locked in Meteora Vault).`
        );
      } else {
        const tokenAmt = parseFloat(tokenAmountStr);
        if (!Number.isFinite(tokenAmt) || tokenAmt <= 0) {
          throw new Error('Enter a valid token amount to sell.');
        }
        const res = await sellOnCurve(connection, wallet, addr, tokenAmt);
        setLastTxSig(res.txSignature);
        setStatusTone('success');
        setStatusMsg(
          `Sold ${tokenAmt.toLocaleString()} tokens for ~${res.estimatedSol.toFixed(4)} SOL from Meteora Vault.`
        );
      }
      await handleRefreshProgress(addr);
    } catch (err) {
      setStatusTone('error');
      setStatusMsg(err instanceof Error ? err.message : 'Meteora vault swap failed.');
    } finally {
      setIsBusy(false);
    }
  };

  const handleCopyConfig = async () => {
    if (!configAddress) return;
    try {
      await navigator.clipboard.writeText(configAddress);
      setCopiedConfig(true);
      setTimeout(() => setCopiedConfig(false), 1800);
    } catch {
      setCopiedConfig(true);
    }
  };

  return (
    <AnimatePresence>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Meteora Locked Vault Hub"
        className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4"
      >
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          className="absolute inset-0 bg-black/85 backdrop-blur-md"
        />

        <motion.div
          initial={{ opacity: 0, scale: 0.94, y: 12 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 8 }}
          transition={{ type: 'spring', damping: 28, stiffness: 360 }}
          className="relative w-full max-w-lg rounded-3xl bg-[#0a0b0e] border border-white/[0.12] p-4 sm:p-5 shadow-[0_24px_80px_rgba(0,0,0,0.95)] max-h-[92vh] overflow-y-auto flex flex-col gap-4"
        >
          {/* Header */}
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex flex-col gap-1.5">
              <div className="flex items-center gap-2 flex-wrap">
                <ShieldCheck className="w-4 h-4 text-[#4ade80] shrink-0" />
                <h2 className="font-display text-base sm:text-lg font-bold text-white">
                  Meteora DBC Vault
                </h2>
                <span className="px-2 py-0.5 rounded bg-[#4ade80]/15 border border-[#4ade80]/35 font-mono text-[10px] font-bold text-[#4ade80] uppercase">
                  {network === 'devnet' ? 'Devnet' : 'Mainnet'}
                </span>
              </div>
              <MeteoraVaultBadge network={network} compact />
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close Meteora Vault"
              className="w-9 h-9 rounded-xl bg-[#181a22] hover:bg-[#222530] border border-white/[0.1] text-slate-300 flex items-center justify-center shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Network Switcher + Phantom Wallet Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 p-2 rounded-xl bg-black border border-white/[0.08]">
            <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[#111216] border border-white/[0.08]">
              {(['devnet', 'mainnet-beta'] as const).map((net) => (
                <button
                  key={net}
                  type="button"
                  onClick={() => setNetwork(net)}
                  className={`px-2.5 py-1 rounded-md font-mono text-[10px] font-bold transition-colors ${
                    network === net
                      ? 'bg-[#4ade80] text-black'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {net === 'devnet' ? 'Devnet' : 'Mainnet'}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => void handleConnectPhantomClick()}
              className={`min-h-[32px] px-3 rounded-lg font-mono text-[11px] font-bold flex items-center gap-1.5 transition-all ${
                phantomAddress
                  ? 'bg-[#4ade80]/15 border border-[#4ade80]/40 text-[#4ade80]'
                  : 'bg-white text-black hover:bg-slate-200'
              }`}
            >
              <Wallet className="w-3.5 h-3.5" />
              <span>
                {phantomAddress
                  ? `${phantomAddress.slice(0, 4)}...${phantomAddress.slice(-4)}`
                  : 'Connect Phantom'}
              </span>
            </button>
          </div>

          {/* Sub-Tabs */}
          <div
            className={`grid gap-1.5 p-1 rounded-xl bg-[#111216] border border-white/[0.08] ${
              canViewAdminConfig ? 'grid-cols-3' : 'grid-cols-2'
            }`}
          >
            <button
              type="button"
              onClick={() => {
                setActiveTab('launch');
                setStatusMsg(null);
              }}
              className={`min-h-[38px] rounded-lg font-mono text-xs font-bold flex items-center justify-center gap-1.5 transition-colors ${
                activeTab === 'launch'
                  ? 'bg-[#4ade80] text-black'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Rocket className="w-3.5 h-3.5" />
              <span>Launch</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('trade');
                setStatusMsg(null);
              }}
              className={`min-h-[38px] rounded-lg font-mono text-xs font-bold flex items-center justify-center gap-1.5 transition-colors ${
                activeTab === 'trade'
                  ? 'bg-[#4ade80] text-black'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <ArrowUpRight className="w-3.5 h-3.5" />
              <span>Trade SOL</span>
            </button>
            {canViewAdminConfig && (
              <button
                type="button"
                onClick={() => {
                  setActiveTab('config');
                  setStatusMsg(null);
                }}
                className={`min-h-[38px] rounded-lg font-mono text-xs font-bold flex items-center justify-center gap-1.5 transition-colors ${
                  activeTab === 'config'
                    ? 'bg-[#facc15] text-black'
                    : 'text-[#facc15] hover:bg-[#facc15]/10'
                }`}
              >
                <Settings2 className="w-3.5 h-3.5" />
                <span>Admin Config</span>
              </button>
            )}
          </div>

          {/* LAUNCH TAB */}
          {activeTab === 'launch' && (
            <form onSubmit={(e) => void handleLaunchToken(e)} className="flex flex-col gap-3">
              <div className="rounded-xl bg-black border border-white/[0.08] p-3 font-mono text-[11px] flex flex-col gap-1">
                <div className="flex justify-between">
                  <span className="text-slate-400">Supply / Decimals</span>
                  <span className="text-white font-bold">
                    {METEORA_TOTAL_SUPPLY.toLocaleString()} / {METEORA_TOKEN_DECIMALS}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Migration Target</span>
                  <span className="text-[#4ade80] font-bold">
                    {METEORA_MIGRATION_TARGET} SOL → Locked DAMM v2
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Creator Reward</span>
                  <span className="text-[#facc15] font-bold">0.3% Creator Reward</span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-[1fr_120px] gap-2.5">
                <div>
                  <label className="block text-[11px] font-mono text-slate-300 mb-1">
                    Token Name
                  </label>
                  <input
                    type="text"
                    value={tokenName}
                    onChange={(e) => setTokenName(e.target.value)}
                    placeholder="Cyber Citadel"
                    className="w-full h-11 rounded-xl bg-black border border-white/[0.1] focus:border-[#4ade80] focus:outline-none px-3 text-sm text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-mono text-slate-300 mb-1">
                    Symbol
                  </label>
                  <input
                    type="text"
                    value={tokenSymbol}
                    onChange={(e) => setTokenSymbol(e.target.value.toUpperCase())}
                    placeholder="CITADEL"
                    maxLength={10}
                    className="w-full h-11 rounded-xl bg-black border border-white/[0.1] focus:border-[#4ade80] focus:outline-none px-3 font-mono text-sm text-white uppercase"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-mono text-slate-300 mb-1">
                  Metadata URI (JSON)
                </label>
                <input
                  type="url"
                  value={metadataUri}
                  onChange={(e) => setMetadataUri(e.target.value)}
                  placeholder="https://arweave.net/your-metadata.json"
                  className="w-full h-11 rounded-xl bg-black border border-white/[0.1] focus:border-[#4ade80] focus:outline-none px-3 font-mono text-xs text-white"
                />
              </div>

              <div>
                <label className="block text-[11px] font-mono text-slate-300 mb-1">
                  Partner Config Address ({network})
                </label>
                <input
                  type="text"
                  value={configAddress}
                  onChange={(e) => setConfigAddress(e.target.value)}
                  placeholder="Initialize via Admin Config or paste Config PDA"
                  className="w-full h-10 rounded-xl bg-black border border-white/[0.1] focus:border-[#4ade80] focus:outline-none px-3 font-mono text-xs text-[#4ade80]"
                />
              </div>

              <button
                type="submit"
                disabled={isBusy}
                className="w-full min-h-[46px] rounded-xl bg-[#4ade80] hover:brightness-110 text-black font-extrabold text-sm flex items-center justify-center gap-2 transition-all active:scale-[0.98] disabled:opacity-60"
              >
                {isBusy ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Deploying On-Chain...</span>
                  </>
                ) : (
                  <>
                    <Rocket className="w-4 h-4" />
                    <span>Launch Locked Meteora Pool</span>
                  </>
                )}
              </button>

              {launchedPool && (
                <div className="rounded-xl bg-[#4ade80]/10 border border-[#4ade80]/35 p-3 flex flex-col gap-1.5 font-mono text-[11px]">
                  <div className="text-[#4ade80] font-bold">
                    Launched ${launchedPool.symbol} On-Chain!
                  </div>
                  <div className="text-slate-300 truncate">
                    Pool: <span className="text-white">{launchedPool.poolAddress}</span>
                  </div>
                  <div className="text-slate-300 truncate">
                    Mint: <span className="text-white">{launchedPool.mintAddress}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setPoolAddressInput(launchedPool.poolAddress);
                      setActiveTab('trade');
                    }}
                    className="mt-1 self-start px-3 py-1 rounded-lg bg-[#4ade80] text-black font-bold text-[11px]"
                  >
                    Open Live Bonding Curve →
                  </button>
                </div>
              )}
            </form>
          )}

          {/* TRADE & LIVE CURVE PROGRESS TAB */}
          {activeTab === 'trade' && (
            <div className="flex flex-col gap-3">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[11px] font-mono text-slate-300">
                    Meteora Pool Address
                  </label>
                  <button
                    type="button"
                    onClick={() => void handleRefreshProgress()}
                    disabled={isLoadingProgress}
                    className="inline-flex items-center gap-1 font-mono text-[10px] text-[#4ade80] hover:underline"
                  >
                    <RefreshCw
                      className={`w-3 h-3 ${isLoadingProgress ? 'animate-spin' : ''}`}
                    />
                    <span>Read On-Chain</span>
                  </button>
                </div>
                <input
                  type="text"
                  value={poolAddressInput}
                  onChange={(e) => setPoolAddressInput(e.target.value)}
                  placeholder="Paste Meteora DBC pool address..."
                  className="w-full h-10 rounded-xl bg-black border border-white/[0.1] focus:border-[#4ade80] focus:outline-none px-3 font-mono text-xs text-white"
                />
              </div>

              {savedPools.length > 0 && (
                <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                  {savedPools.slice(0, 6).map((pool) => (
                    <button
                      key={pool.poolAddress}
                      type="button"
                      onClick={() => {
                        setNetwork(pool.network);
                        setPoolAddressInput(pool.poolAddress);
                        void handleRefreshProgress(pool.poolAddress);
                      }}
                      className={`px-2.5 py-1 rounded-lg border font-mono text-[10px] font-bold whitespace-nowrap shrink-0 ${
                        poolAddressInput === pool.poolAddress
                          ? 'bg-[#4ade80]/15 border-[#4ade80] text-[#4ade80]'
                          : 'bg-[#111216] border-white/[0.08] text-slate-300 hover:text-white'
                      }`}
                    >
                      ${pool.symbol} ({pool.network === 'devnet' ? 'Dev' : 'Main'})
                    </button>
                  ))}
                </div>
              )}

              {/* Live On-Chain Bonding Curve Progress Bar */}
              <div className="rounded-xl bg-black border border-white/[0.08] p-3.5 flex flex-col gap-2">
                <div className="flex items-center justify-between font-mono text-xs">
                  <span className="font-bold text-white">Live Bonding Curve Progress</span>
                  <span className="font-bold text-[#4ade80] tabular-nums">
                    {poolProgress ? `${poolProgress.progressPct.toFixed(2)}%` : '0.00%'}
                  </span>
                </div>
                <div className="h-3 w-full rounded-full bg-[#15171e] border border-white/[0.08] overflow-hidden">
                  <div
                    className="h-full bg-[#4ade80] transition-all duration-300"
                    style={{
                      width: `${poolProgress ? Math.max(poolProgress.progressPct > 0 ? 3 : 0, poolProgress.progressPct) : 0}%`,
                    }}
                  />
                </div>
                <div className="flex items-center justify-between font-mono text-[10px] text-slate-400">
                  <span>
                    Locked:{' '}
                    <strong className="text-white tabular-nums">
                      {poolProgress ? poolProgress.lockedSolReserve.toFixed(4) : '0.0000'} SOL
                    </strong>
                  </span>
                  <span>
                    Target:{' '}
                    <strong className="text-white tabular-nums">
                      {poolProgress ? poolProgress.migrationTargetSol : METEORA_MIGRATION_TARGET}{' '}
                      SOL
                    </strong>
                  </span>
                </div>
                {poolProgress?.isMigrated && (
                  <div className="text-[10px] font-mono font-bold text-[#facc15]">
                    Migrated to Meteora DAMM v2 Locked Liquidity Pool!
                  </div>
                )}
              </div>

              {/* Buy / Sell SOL Swap Box */}
              <div className="rounded-xl bg-black border border-white/[0.08] p-3 flex flex-col gap-3">
                <div className="grid grid-cols-2 gap-1.5 p-1 rounded-lg bg-[#111216] border border-white/[0.08]">
                  <button
                    type="button"
                    onClick={() => setTradeSide('buy')}
                    className={`min-h-[36px] rounded-md font-mono text-xs font-extrabold flex items-center justify-center gap-1 ${
                      tradeSide === 'buy'
                        ? 'bg-[#4ade80] text-black'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    <ArrowUpRight className="w-3.5 h-3.5" />
                    <span>Buy (SOL)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setTradeSide('sell')}
                    className={`min-h-[36px] rounded-md font-mono text-xs font-extrabold flex items-center justify-center gap-1 ${
                      tradeSide === 'sell'
                        ? 'bg-[#f87171] text-black'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    <ArrowDownRight className="w-3.5 h-3.5" />
                    <span>Sell (Tokens)</span>
                  </button>
                </div>

                {tradeSide === 'buy' ? (
                  <div>
                    <label className="block text-[11px] font-mono text-slate-400 mb-1">
                      SOL Amount
                    </label>
                    <div className="relative">
                      <input
                        type="number"
                        min="0.001"
                        step="any"
                        value={solAmountStr}
                        onChange={(e) => setSolAmountStr(e.target.value)}
                        className="w-full h-11 rounded-xl bg-[#111216] border border-white/[0.1] focus:border-[#4ade80] focus:outline-none px-3 pr-14 font-mono text-sm font-bold text-white"
                      />
                      <span className="absolute right-3 top-1/2 -translate-y-1/2 font-mono text-xs font-bold text-[#4ade80]">
                        SOL
                      </span>
                    </div>
                    <div className="grid grid-cols-4 gap-1.5 mt-2">
                      {['0.1', '0.5', '1', '5'].map((v) => (
                        <button
                          key={v}
                          type="button"
                          onClick={() => setSolAmountStr(v)}
                          className="min-h-[32px] rounded-lg bg-[#111216] hover:bg-[#1e212b] border border-white/[0.08] font-mono text-[11px] font-bold text-slate-200"
                        >
                          {v} SOL
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div>
                    <label className="block text-[11px] font-mono text-slate-400 mb-1">
                      Token Amount (6 decimals)
                    </label>
                    <input
                      type="number"
                      min="1"
                      step="any"
                      value={tokenAmountStr}
                      onChange={(e) => setTokenAmountStr(e.target.value)}
                      className="w-full h-11 rounded-xl bg-[#111216] border border-white/[0.1] focus:border-[#f87171] focus:outline-none px-3 font-mono text-sm font-bold text-white"
                    />
                  </div>
                )}

                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void handleExecuteVaultTrade()}
                  className={`w-full min-h-[44px] rounded-xl font-extrabold text-sm flex items-center justify-center gap-2 transition-all active:scale-[0.98] disabled:opacity-60 ${
                    tradeSide === 'buy'
                      ? 'bg-[#4ade80] text-black hover:brightness-110'
                      : 'bg-[#f87171] text-black hover:brightness-110'
                  }`}
                >
                  {isBusy ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Confirming on Meteora Vault...</span>
                    </>
                  ) : (
                    <span>
                      {tradeSide === 'buy' ? 'Buy on Meteora Vault' : 'Sell to Meteora Vault'}
                    </span>
                  )}
                </button>
              </div>
            </div>
          )}

          {/* ADMIN CONFIG SETUP TAB (STRICTLY ADMIN / ADMIN_FEE_WALLET) */}
          {activeTab === 'config' && canViewAdminConfig && (
            <div className="flex flex-col gap-3">
              <div className="rounded-xl bg-[#facc15]/10 border border-[#facc15]/35 p-3.5 font-mono text-[11px] flex flex-col gap-1.5">
                <div className="text-[#facc15] font-bold">
                  Meteora Partner Config Parameters
                </div>
                <div className="flex justify-between text-slate-300">
                  <span>Program ID</span>
                  <span className="text-white">
                    {METEORA_DBC_PROGRAM_ID.slice(0, 6)}...{METEORA_DBC_PROGRAM_ID.slice(-5)}
                  </span>
                </div>
                <div className="flex justify-between text-slate-300">
                  <span>Fee Split</span>
                  <span className="text-[#4ade80]">0.7% Admin / 0.3% Creator (0.5%/0.5% War Winner)</span>
                </div>
                <div className="flex justify-between text-slate-300">
                  <span>Fee Receiver</span>
                  <span className="text-white">
                    {ADMIN_FEE_WALLET.slice(0, 6)}...{ADMIN_FEE_WALLET.slice(-6)}
                  </span>
                </div>
                <div className="flex justify-between text-slate-300">
                  <span>Supply / Decimals</span>
                  <span className="text-white">1,000,000,000 / 6 (0% Pre-mine)</span>
                </div>
                <div className="flex justify-between text-slate-300">
                  <span>Migration Target</span>
                  <span className="text-white">85 SOL → 100% Locked DAMM v2</span>
                </div>
              </div>

              {!isAdminFeeWallet && (
                <div className="rounded-xl bg-black border border-[#facc15]/35 p-3 flex flex-col gap-2">
                  <div className="font-mono text-[11px] text-slate-300 leading-relaxed">
                    Connect external Phantom wallet{' '}
                    <strong className="text-[#facc15]">
                      {ADMIN_FEE_WALLET.slice(0, 6)}...{ADMIN_FEE_WALLET.slice(-6)}
                    </strong>{' '}
                    to initialize the Partner Config on {network === 'devnet' ? 'Devnet' : 'Mainnet'}.
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleConnectPhantomClick(Boolean(phantomAddress))}
                    className="w-full min-h-[40px] rounded-xl bg-[#171920] hover:bg-[#1f222c] border border-white/[0.12] text-white font-mono text-xs font-bold flex items-center justify-center gap-2 transition-colors"
                  >
                    <Wallet className="w-3.5 h-3.5 text-[#facc15]" />
                    <span>
                      {phantomAddress
                        ? `Switch Phantom to ${ADMIN_FEE_WALLET.slice(0, 6)}...${ADMIN_FEE_WALLET.slice(-4)}`
                        : `Connect Phantom (${ADMIN_FEE_WALLET.slice(0, 6)}...${ADMIN_FEE_WALLET.slice(-4)})`}
                    </span>
                  </button>
                </div>
              )}

              <button
                type="button"
                disabled={isBusy || !isAdminFeeWallet}
                onClick={() => void handleInitPartnerConfig()}
                className="w-full min-h-[46px] rounded-xl bg-[#facc15] hover:brightness-110 text-black font-extrabold text-sm flex items-center justify-center gap-2 transition-all active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isBusy ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Initializing Partner Config on {network}...</span>
                  </>
                ) : (
                  <>
                    <Settings2 className="w-4 h-4" />
                    <span>
                      Initialize Partner Config ({network === 'devnet' ? 'Devnet' : 'Mainnet'})
                    </span>
                  </>
                )}
              </button>

              {configAddress && (
                <div className="rounded-xl bg-black border border-[#4ade80]/35 p-3 flex flex-col gap-2">
                  <div className="flex items-center justify-between text-[11px] font-mono">
                    <span className="text-[#4ade80] font-bold">
                      Active Config Address ({network})
                    </span>
                    <a
                      href={getSolscanUrl('account', configAddress, network)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-sky-300 hover:underline"
                    >
                      <span>Solscan</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      readOnly
                      value={configAddress}
                      className="flex-1 h-9 rounded-lg bg-[#111216] border border-white/[0.1] px-2.5 font-mono text-[11px] text-white"
                    />
                    <button
                      type="button"
                      onClick={() => void handleCopyConfig()}
                      className="h-9 px-3 rounded-lg bg-[#1a1d26] hover:bg-[#252936] text-white font-mono text-[11px] font-bold inline-flex items-center gap-1"
                    >
                      {copiedConfig ? (
                        <Check className="w-3.5 h-3.5 text-[#4ade80]" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>{copiedConfig ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                  {configTxSig && (
                    <a
                      href={getSolscanUrl('tx', configTxSig, network)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-mono text-[10px] text-sky-300 hover:underline inline-flex items-center gap-1"
                    >
                      <span>Config TX: {configTxSig.slice(0, 12)}...</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Status Feedback */}
          {statusMsg && (
            <div
              className={`px-3 py-2.5 rounded-xl border font-mono text-[11px] flex items-center justify-between gap-2 ${
                statusTone === 'error'
                  ? 'bg-[#f87171]/15 border-[#f87171]/40 text-rose-200'
                  : 'bg-[#4ade80]/10 border-[#4ade80]/35 text-[#4ade80]'
              }`}
            >
              <span className="break-words">{statusMsg}</span>
              {lastTxSig && statusTone === 'success' && (
                <a
                  href={getSolscanUrl('tx', lastTxSig, network)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-bold text-white hover:underline shrink-0"
                >
                  <span>Solscan</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>
          )}
        </motion.div>
      </div>
    </AnimatePresence>
  );
};
