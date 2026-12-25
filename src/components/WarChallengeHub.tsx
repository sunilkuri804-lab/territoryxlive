import React, { memo, useEffect, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Crown,
  Database,
  Inbox,
  Loader2,
  Swords,
  Trophy,
  X,
} from 'lucide-react';
import {
  formatWarCountdown,
  useGlobalClock,
} from '../context/GlobalClockContext';
import { EmpireWar, WAR_PAGE_SIZE, WarPageResult } from '../types/war';
import { Plot } from '../types/territory';
import { formatUsdt, shortenAddress } from '../utils/bondingCurve';
import { EMPIRE_WARS_SQL_SCHEMA, fetchWarsPage } from '../utils/warService';
import { EmpireAvatar } from './EmpireAvatar';

type WarHubTab = 'active' | 'inbox' | 'champions' | 'history';

interface WarChallengeHubProps {
  wars: EmpireWar[];
  plots?: Plot[];
  connectedWallet: string | null;
  isAdmin?: boolean;
  pendingInboxCount: number;
  onAcceptWar: (warId: string) => void;
  onDeclineWar: (warId: string) => void;
  onSettleWar?: (
    warId: string
  ) => Promise<{ ok: boolean; txSignature?: string; error?: string }> | void;
  onOpenChallengePicker: () => void;
  onOpenEmpireById: (empireId: string) => void;
}

interface WarRowProps {
  war: EmpireWar;
  now: number;
  mode: WarHubTab;
  isAdmin: boolean;
  canRespond: boolean;
  isSettling?: boolean;
  onAccept: (warId: string) => void;
  onDecline: (warId: string) => void;
  onSettle?: (warId: string) => void;
  onOpenEmpire: (empireId: string) => void;
}

const WarBattleRow = memo<WarRowProps>(
  ({
    war,
    now,
    mode,
    isAdmin,
    canRespond,
    isSettling = false,
    onAccept,
    onDecline,
    onSettle,
    onOpenEmpire,
  }) => {
    const totalVol = war.challengerVolume + war.defenderVolume;
    const challengerPct =
      totalVol > 0 ? Math.min(100, Math.max(0, (war.challengerVolume / totalVol) * 100)) : 50;
    const defenderPct = 100 - challengerPct;
    const isChallengerWinner = war.winnerId === war.challengerId;
    const isDefenderWinner = war.winnerId === war.defenderId;
    const isChampionLive =
      (war.status === 'ended' || war.status === 'settled') &&
      Boolean(war.winnerId) &&
      (war.championUntil ?? 0) > now;
    const challengerMcGrowth =
      war.challengerStartMc && war.challengerStartMc > 0 && war.challengerCurrentMc
        ? ((war.challengerCurrentMc - war.challengerStartMc) / war.challengerStartMc) * 100
        : null;
    const defenderMcGrowth =
      war.defenderStartMc && war.defenderStartMc > 0 && war.defenderCurrentMc
        ? ((war.defenderCurrentMc - war.defenderStartMc) / war.defenderStartMc) * 100
        : null;
    const winnerEmpireVol = war.winnerId
      ? war.winnerId === war.challengerId
        ? war.challengerVolume
        : war.defenderVolume
      : Math.max(war.challengerVolume, war.defenderVolume);
    const winnerRewardPreview =
      war.winnerRewardUsdt !== undefined
        ? war.winnerRewardUsdt
        : Number((winnerEmpireVol * 0.005).toFixed(4));
    const canAdminSettle =
      isAdmin &&
      Boolean(onSettle) &&
      war.status === 'ended' &&
      !war.winnerRewardPaid &&
      Boolean(war.winnerId);

    const timerText =
      mode === 'active'
        ? formatWarCountdown(war.endsAt, now)
        : mode === 'champions'
          ? formatWarCountdown(war.championUntil, now)
          : '';

    return (
      <article
        style={{ contentVisibility: 'auto', containIntrinsicSize: '124px' }}
        className={`rounded-2xl bg-[#090a0e] border p-3.5 flex flex-col gap-3 transition-colors ${
          isChampionLive
            ? 'border-[#facc15]/45'
            : mode === 'active'
              ? 'border-[#4ade80]/30'
              : 'border-white/[0.08]'
        }`}
      >
        {/* Top Row: Status + Global-Clock Countdown */}
        <div className="flex items-center justify-between gap-2 text-[11px] font-mono">
          <div className="flex items-center gap-2 min-w-0">
            {mode === 'active' && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#4ade80]/15 text-[#4ade80] font-bold">
                <Swords className="w-3 h-3" />
                <span>LIVE 12H WAR</span>
              </span>
            )}
            {mode === 'inbox' && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#facc15]/15 text-[#facc15] font-bold">
                <Inbox className="w-3 h-3" />
                <span>PENDING INVITE</span>
              </span>
            )}
            {mode === 'champions' && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#facc15]/20 text-[#facc15] font-extrabold">
                <Crown className="w-3 h-3 fill-[#facc15]" />
                <span>War Champion</span>
              </span>
            )}
            {mode === 'history' && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white/[0.06] text-slate-300 font-bold uppercase">
                <Trophy className="w-3 h-3" />
                <span>
                  {war.status === 'settled' || war.winnerRewardPaid
                    ? 'Settled On-Chain'
                    : war.winnerId
                      ? 'Ended · Unsettled'
                      : 'Tie'}
                </span>
              </span>
            )}
          </div>

          {timerText && (
            <span
              className={`font-mono font-extrabold tabular-nums ${
                mode === 'champions' ? 'text-[#facc15]' : 'text-[#4ade80]'
              }`}
            >
              {timerText}
            </span>
          )}
        </div>

        {/* VS Fighters Row */}
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2.5">
          <button
            type="button"
            onClick={() => onOpenEmpire(war.challengerId)}
            className="flex items-center gap-2 min-w-0 text-left hover:opacity-90 transition-opacity"
          >
            <EmpireAvatar
              name={war.challengerName}
              ticker={war.challengerTicker}
              color={war.challengerColor}
              logoUrl={war.challengerLogoUrl}
              size="sm"
              shape="square"
            />
            <div className="min-w-0">
              <div className="flex items-center gap-1">
                {isChallengerWinner && (
                  <Crown className="w-3 h-3 text-[#facc15] fill-[#facc15] shrink-0" />
                )}
                <span className="font-display text-xs sm:text-sm font-bold text-white truncate">
                  {war.challengerName}
                </span>
              </div>
              <div className="font-mono text-[10px] text-slate-400 truncate">
                ${war.challengerTicker} ·{' '}
                <strong className="text-[#4ade80] tabular-nums">
                  {formatUsdt(war.challengerVolume, 2)}
                </strong>
              </div>
            </div>
          </button>

          <span className="px-2 py-0.5 rounded bg-white/[0.06] font-mono text-[10px] font-black text-slate-300">
            VS
          </span>

          <button
            type="button"
            onClick={() => onOpenEmpire(war.defenderId)}
            className="flex items-center justify-end gap-2 min-w-0 text-right hover:opacity-90 transition-opacity"
          >
            <div className="min-w-0">
              <div className="flex items-center justify-end gap-1">
                <span className="font-display text-xs sm:text-sm font-bold text-white truncate">
                  {war.defenderName}
                </span>
                {isDefenderWinner && (
                  <Crown className="w-3 h-3 text-[#facc15] fill-[#facc15] shrink-0" />
                )}
              </div>
              <div className="font-mono text-[10px] text-slate-400 truncate">
                <strong className="text-[#f87171] tabular-nums">
                  {formatUsdt(war.defenderVolume, 2)}
                </strong>{' '}
                · ${war.defenderTicker}
              </div>
            </div>
            <EmpireAvatar
              name={war.defenderName}
              ticker={war.defenderTicker}
              color={war.defenderColor}
              logoUrl={war.defenderLogoUrl}
              size="sm"
              shape="square"
            />
          </button>
        </div>

        {/* Tug-of-War Volume Bar for Active / Ended Battles */}
        {mode !== 'inbox' && (
          <div className="flex flex-col gap-1">
            <div className="h-2.5 w-full rounded-full bg-[#161820] border border-white/[0.06] overflow-hidden flex">
              <div
                className="h-full bg-[#4ade80] transition-all duration-300"
                style={{ width: `${challengerPct}%` }}
              />
              <div
                className="h-full bg-[#f87171] transition-all duration-300"
                style={{ width: `${defenderPct}%` }}
              />
            </div>
            <div className="flex items-center justify-between font-mono text-[10px] text-slate-500">
              <span>
                {challengerPct.toFixed(0)}% vol
                {challengerMcGrowth !== null
                  ? ` · MC ${challengerMcGrowth >= 0 ? '+' : ''}${challengerMcGrowth.toFixed(1)}%`
                  : ''}
              </span>
              <span className="text-[#facc15]/90">
                Vol {formatUsdt(totalVol, 2)} · Prize {formatUsdt(winnerRewardPreview, 4)}
              </span>
              <span>
                {defenderPct.toFixed(0)}% vol
                {defenderMcGrowth !== null
                  ? ` · MC ${defenderMcGrowth >= 0 ? '+' : ''}${defenderMcGrowth.toFixed(1)}%`
                  : ''}
              </span>
            </div>
          </div>
        )}

        {canAdminSettle && (
          <div className="flex items-center justify-between gap-2 pt-1 border-t border-white/[0.06]">
            <span className="font-mono text-[10px] text-[#facc15]">
              0.5% War Reward: {formatUsdt(winnerRewardPreview, 4)}
            </span>
            <button
              type="button"
              disabled={isSettling}
              onClick={() => onSettle?.(war.id)}
              className="min-h-[32px] px-3 rounded-lg bg-[#facc15] hover:brightness-110 disabled:opacity-60 text-black font-extrabold text-[11px] inline-flex items-center gap-1 transition-all active:scale-95"
            >
              {isSettling ? (
                <Loader2 className="w-3 h-3 animate-spin" />
              ) : (
                <Crown className="w-3 h-3" />
              )}
              <span>{isSettling ? 'Settling...' : 'Settle Winner On-Chain'}</span>
            </button>
          </div>
        )}

        {/* Inbox Accept / Decline Controls */}
        {mode === 'inbox' && (
          <div className="flex items-center justify-between gap-2 pt-1 border-t border-white/[0.06]">
            <span className="font-mono text-[10px] text-slate-400 truncate">
              From {shortenAddress(war.challengerCreatorWallet)}
            </span>
            {canRespond ? (
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => onAccept(war.id)}
                  className="min-h-[34px] px-3.5 rounded-lg bg-[#4ade80] hover:brightness-110 text-black font-extrabold text-xs transition-all active:scale-95"
                >
                  Accept War
                </button>
                <button
                  type="button"
                  onClick={() => onDecline(war.id)}
                  className="min-h-[34px] px-3 rounded-lg bg-[#171922] hover:bg-[#f87171]/20 border border-white/[0.1] text-slate-200 font-bold text-xs flex items-center gap-1 transition-all"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>Decline</span>
                </button>
              </div>
            ) : (
              <span className="font-mono text-[10px] text-slate-500">
                Awaiting defender
              </span>
            )}
          </div>
        )}
      </article>
    );
  }
);
WarBattleRow.displayName = 'WarBattleRow';

export const WarChallengeHub: React.FC<WarChallengeHubProps> = ({
  wars,
  plots = [],
  connectedWallet,
  isAdmin = false,
  pendingInboxCount,
  onAcceptWar,
  onDeclineWar,
  onSettleWar,
  onOpenChallengePicker,
  onOpenEmpireById,
}) => {
  const { now } = useGlobalClock();
  const [hubTab, setHubTab] = useState<WarHubTab>('active');
  const [page, setPage] = useState(1);
  const [pageData, setPageData] = useState<WarPageResult>({
    items: [],
    totalCount: 0,
    page: 1,
    pageSize: WAR_PAGE_SIZE,
    totalPages: 1,
    source: 'local',
  });
  const [showSchema, setShowSchema] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);
  const [settlingWarId, setSettlingWarId] = useState<string | null>(null);
  const [settleFeedback, setSettleFeedback] = useState<{
    tone: 'success' | 'error';
    text: string;
  } | null>(null);

  const handleTriggerSettle = async (warId: string) => {
    if (!onSettleWar || settlingWarId) return;
    setSettleFeedback(null);
    setSettlingWarId(warId);
    try {
      const res = await onSettleWar(warId);
      if (res && !res.ok) {
        setSettleFeedback({
          tone: 'error',
          text: res.error || 'On-chain war settlement failed.',
        });
      } else {
        setSettleFeedback({
          tone: 'success',
          text: 'War settled on-chain! 0.5% Victory Reward credited from the winning Empire’s 12H volume.',
        });
      }
    } catch (err) {
      setSettleFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'On-chain war settlement failed.',
      });
    } finally {
      setSettlingWarId(null);
    }
  };

  useEffect(() => {
    setPage(1);
  }, [hubTab]);

  useEffect(() => {
    let cancelled = false;
    const statusParam =
      hubTab === 'active'
        ? 'active'
        : hubTab === 'inbox'
          ? 'pending'
          : hubTab === 'champions'
            ? 'champions'
            : 'ended';

    void fetchWarsPage({ status: statusParam, page, pageSize: WAR_PAGE_SIZE }, wars).then(
      (res) => {
        if (!cancelled) setPageData(res);
      }
    );
    return () => {
      cancelled = true;
    };
  }, [hubTab, page, wars]);

  const handleCopySchema = async () => {
    try {
      await navigator.clipboard.writeText(EMPIRE_WARS_SQL_SCHEMA);
      setCopiedSql(true);
      setTimeout(() => setCopiedSql(false), 1800);
    } catch {
      setCopiedSql(true);
    }
  };

  return (
    <section className="flex flex-col gap-3">
      {/* Header Banner */}
      <div className="rounded-2xl bg-[#0b0c10] border border-white/[0.08] p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <Swords className="w-4 h-4 text-[#facc15]" />
            <h2 className="font-display text-base sm:text-lg font-extrabold text-white">
              1v1 Empire Wars (12H Battles)
            </h2>
            <span className="px-2 py-0.5 rounded bg-[#facc15]/15 border border-[#facc15]/35 font-mono text-[10px] font-bold text-[#facc15]">
              Winner: 0.5% of 12H Vol
            </span>
          </div>
          <p className="text-xs text-slate-400 mt-0.5">
            Winning Empire&apos;s creator earns 0.5% of their Empire&apos;s share trading volume (Buy + Sell) during the 12H war. Standard trade fees stay 1% (0.7% Admin / 0.3% Creator).
          </p>
        </div>

        <div className="flex items-center gap-2">
          {isAdmin && (
            <button
              type="button"
              onClick={() => setShowSchema((prev) => !prev)}
              className="min-h-[38px] px-3 rounded-xl bg-[#151720] hover:bg-[#1e212d] border border-white/[0.08] font-mono text-[11px] font-bold text-slate-300 flex items-center gap-1.5"
            >
              <Database className="w-3.5 h-3.5 text-[#4ade80]" />
              <span className="hidden sm:inline">SQL Indexes</span>
            </button>
          )}
          <button
            type="button"
            onClick={onOpenChallengePicker}
            className="min-h-[38px] px-4 rounded-xl bg-[#facc15] hover:brightness-110 text-black font-display font-extrabold text-xs flex items-center gap-1.5 active:scale-95"
          >
            <Swords className="w-3.5 h-3.5" />
            <span>Challenge Empire</span>
          </button>
        </div>
      </div>

      {/* Optional Copyable Indexed SQL Schema (Admin Only) */}
      {isAdmin && showSchema && (
        <div className="rounded-2xl bg-black border border-[#4ade80]/30 p-3.5 flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[11px] font-bold text-[#4ade80]">
              Supabase Indexed Schema (100,000+ Concurrent Wars)
            </span>
            <button
              type="button"
              onClick={() => void handleCopySchema()}
              className="px-2.5 py-1 rounded-lg bg-[#161922] hover:bg-[#222634] font-mono text-[10px] font-bold text-white inline-flex items-center gap-1"
            >
              {copiedSql ? (
                <Check className="w-3 h-3 text-[#4ade80]" />
              ) : (
                <Copy className="w-3 h-3" />
              )}
              <span>{copiedSql ? 'Copied' : 'Copy SQL'}</span>
            </button>
          </div>
          <pre className="max-h-48 overflow-auto rounded-xl bg-[#0b0d12] border border-white/[0.06] p-3 font-mono text-[10px] text-slate-300 leading-relaxed">
            {EMPIRE_WARS_SQL_SCHEMA}
          </pre>
        </div>
      )}

      {/* Hub Filter Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
        {(
          [
            { id: 'active', label: 'Active Wars', Icon: Swords },
            {
              id: 'inbox',
              label:
                pendingInboxCount > 0 ? `War Inbox (${pendingInboxCount})` : 'War Inbox',
              Icon: Inbox,
            },
            { id: 'champions', label: 'Champions', Icon: Crown },
            { id: 'history', label: 'History', Icon: Trophy },
          ] as const
        ).map(({ id, label, Icon }) => {
          const isActive = hubTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setHubTab(id)}
              className={`min-h-[36px] px-3.5 rounded-full font-mono text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 border transition-all ${
                isActive
                  ? id === 'champions'
                    ? 'bg-[#facc15] border-[#facc15] text-black'
                    : 'bg-[#4ade80] border-[#4ade80] text-black'
                  : 'bg-[#0e1015] border-white/[0.08] text-slate-300 hover:text-white'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{label}</span>
            </button>
          );
        })}
      </div>

      {settleFeedback && (
        <div
          className={`px-3.5 py-2 rounded-xl border font-mono text-[11px] ${
            settleFeedback.tone === 'error'
              ? 'bg-[#f87171]/15 border-[#f87171]/40 text-rose-200'
              : 'bg-[#4ade80]/10 border-[#4ade80]/35 text-[#4ade80]'
          }`}
        >
          {settleFeedback.text}
        </div>
      )}

      {/* Paginated 20-Item Grid */}
      {pageData.items.length === 0 ? (
        <div className="rounded-2xl bg-[#090a0e] border border-white/[0.08] p-8 text-center flex flex-col items-center gap-3">
          <Swords className="w-6 h-6 text-slate-600" />
          <p className="text-xs font-mono text-slate-400 max-w-sm">
            {hubTab === 'inbox'
              ? 'No pending war invites right now. Challenge any Empire to kick off a 12-hour battle!'
              : hubTab === 'champions'
                ? 'No active War Champions yet. Win a 12H battle to unlock the 0.5% creator reward crown!'
                : 'No wars in this category yet.'}
          </p>
          <button
            type="button"
            onClick={onOpenChallengePicker}
            className="px-4 py-2 rounded-full bg-[#facc15] text-black font-display text-xs font-extrabold"
          >
            Start 12H Challenge
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
          {pageData.items.map((war) => {
            const normUser = (connectedWallet || '').trim().toLowerCase();
            const normDefender = (war.defenderCreatorWallet || '').trim().toLowerCase();
            const defenderPlot = plots.find(
              (p) => (p.empireId || p.id) === war.defenderId
            );
            const normPlotCreator = (
              defenderPlot?.creatorWallet ||
              defenderPlot?.ownerWallet ||
              ''
            )
              .trim()
              .toLowerCase();
            const canRespond =
              isAdmin ||
              (Boolean(normUser) &&
                ((Boolean(normDefender) && normDefender === normUser) ||
                  (Boolean(normPlotCreator) && normPlotCreator === normUser)));
            return (
              <WarBattleRow
                key={war.id}
                war={war}
                now={now}
                mode={hubTab}
                isAdmin={isAdmin}
                canRespond={canRespond}
                isSettling={settlingWarId === war.id}
                onAccept={onAcceptWar}
                onDecline={onDeclineWar}
                onSettle={(id) => void handleTriggerSettle(id)}
                onOpenEmpire={onOpenEmpireById}
              />
            );
          })}
        </div>
      )}

      {/* Pagination Bar (20 items per page) */}
      <div className="flex items-center justify-between gap-2 pt-1 font-mono text-[11px] text-slate-400">
        <span>
          Page <strong className="text-white">{pageData.page}</strong> of{' '}
          <strong className="text-white">{pageData.totalPages}</strong> ·{' '}
          {pageData.totalCount} total (20/page)
        </span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="min-h-[34px] px-2.5 rounded-lg bg-[#11131a] border border-white/[0.08] text-slate-200 disabled:opacity-40 inline-flex items-center gap-1"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
            <span>Prev</span>
          </button>
          <button
            type="button"
            disabled={page >= pageData.totalPages}
            onClick={() => setPage((p) => Math.min(pageData.totalPages, p + 1))}
            className="min-h-[34px] px-2.5 rounded-lg bg-[#11131a] border border-white/[0.08] text-slate-200 disabled:opacity-40 inline-flex items-center gap-1"
          >
            <span>Next</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </section>
  );
};
