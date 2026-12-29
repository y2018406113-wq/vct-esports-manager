import { useState } from 'react';
import { AlertCircle, FastForward, Play, ShieldAlert, SkipForward, Sparkles, X } from 'lucide-react';
import { useCareerStore } from '../../store';
import {
  previewSmartAdvance,
  runSmartAdvance,
  runStageFastForward,
  type SmartAdvanceSummary,
} from '../../store/smartAdvance';
import type { StandingRow } from '../../types';

interface SmartAdvanceBarProps {
  readOnly?: boolean;
  displayWeek: number;
  maxWeek: number;
  completedCount: number;
  totalCount: number;
  hasNextUserMatch: boolean;
  hasOtherRegionPending: boolean;
  userStanding?: StandingRow;
  qualifyCutoff?: number;
  standingsGetter?: () => StandingRow[];
  onSimulateNextUser: () => void;
  onSkipOtherRegions: () => void;
  onSimulateWeek: () => void;
  onGoToPlayoffs?: () => void;
}

export function SmartAdvanceBar({
  readOnly = false,
  displayWeek,
  maxWeek,
  completedCount,
  totalCount,
  hasNextUserMatch,
  hasOtherRegionPending,
  userStanding,
  qualifyCutoff = 4,
  standingsGetter,
  onSimulateNextUser,
  onSkipOtherRegions,
  onSimulateWeek,
  onGoToPlayoffs,
}: SmartAdvanceBarProps) {
  const state = useCareerStore();
  const [summary, setSummary] = useState<SmartAdvanceSummary | null>(null);
  const allDone = totalCount > 0 && completedCount === totalCount;
  const preview = previewSmartAdvance(state, { readOnly });

  const riskLabel = userStanding
    ? userStanding.rank <= qualifyCutoff
      ? `当前第 ${userStanding.rank} 名（${userStanding.wins}W-${userStanding.losses}L · 暂居前 ${qualifyCutoff} 晋级区）`
      : `当前第 ${userStanding.rank} 名（${userStanding.wins}W-${userStanding.losses}L · 晋级线告急，需追进前 ${qualifyCutoff}）`
    : undefined;

  const handleSmartAdvance = () => {
    const res = runSmartAdvance(useCareerStore.getState, {
      readOnly,
      allowPastWarning: true,
      stageStandings: standingsGetter,
    });
    setSummary(res);
  };

  const handleStageFast = () => {
    const res = runStageFastForward(useCareerStore.getState, {
      readOnly,
      stageStandings: standingsGetter,
    });
    setSummary(res);
  };

  return (
    <section
      className="regular-actions space-y-3 rounded-board border border-line bg-panel p-4"
      data-testid="smart-advance-bar"
      aria-label="智能推进与赛程控制"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold tracking-wider text-muted uppercase">
              第 {displayWeek} / {maxWeek} 周
            </span>
            <span className="rounded bg-hover px-2 py-0.5 font-mono text-xs font-bold text-good tabular-nums">
              {completedCount} / {totalCount} 场已完成
            </span>
            {riskLabel && (
              <span
                className={`rounded px-2 py-0.5 text-xs font-semibold ${
                  userStanding && userStanding.rank <= qualifyCutoff
                    ? 'bg-good/12 text-good'
                    : 'bg-warn/15 text-warn'
                }`}
                data-testid="qualification-risk-badge"
              >
                {riskLabel}
              </span>
            )}
          </div>
          <div className="h-1.5 w-72 max-w-full overflow-hidden rounded-full bg-hover">
            <div
              className="h-full rounded-full bg-gradient-to-r from-key to-good transition-all"
              style={{ width: totalCount > 0 ? `${(completedCount / totalCount) * 100}%` : '0%' }}
            />
          </div>
          {!allDone && !readOnly && (
            <p className="text-xs text-copy" data-testid="smart-stop-preview">
              <strong className="text-ink">下个停点：{preview.nextStopTitle}</strong> · {preview.nextStopDetail}
              {preview.missedNotice && <span className="text-muted">（{preview.missedNotice}）</span>}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!allDone && !readOnly ? (
            <>
              <button
                type="button"
                data-testid="smart-advance-btn"
                disabled={!preview.canRun}
                onClick={handleSmartAdvance}
                className="circuit-cta inline-flex min-h-11 items-center gap-1.5 px-4 text-xs font-black disabled:cursor-not-allowed disabled:opacity-45"
              >
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                <span>推进到下一件要我决定的事</span>
              </button>
              <button
                type="button"
                disabled={!hasNextUserMatch}
                onClick={onSimulateNextUser}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-board border border-rule bg-raised px-3 text-xs font-bold text-ink transition hover:bg-hover disabled:cursor-not-allowed disabled:opacity-45"
              >
                <Play className="h-3.5 w-3.5 text-good" aria-hidden="true" />
                <span>{hasNextUserMatch ? '逐场 · 模拟我队下场' : '我队常规赛已打完'}</span>
              </button>
              <button
                type="button"
                onClick={onSimulateWeek}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-board border border-good/40 bg-good/12 px-3 text-xs font-bold text-good transition hover:bg-good/20"
              >
                <SkipForward className="h-3.5 w-3.5" aria-hidden="true" />
                <span>逐周 · 推进第 {displayWeek} 周</span>
              </button>
              <button
                type="button"
                data-testid="stage-fast-forward-btn"
                onClick={handleStageFast}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-board border border-rule bg-raised px-3 text-xs font-semibold text-copy transition hover:bg-hover"
              >
                <FastForward className="h-3.5 w-3.5" aria-hidden="true" />
                <span>整段快算</span>
              </button>
              {hasOtherRegionPending && (
                <button
                  type="button"
                  onClick={onSkipOtherRegions}
                  className="inline-flex min-h-11 items-center gap-1 rounded-board border border-warn/35 bg-warn/10 px-2.5 text-xs font-semibold text-warn transition hover:bg-warn/20"
                >
                  <span>跳过他区</span>
                </button>
              )}
            </>
          ) : allDone && onGoToPlayoffs ? (
            <button
              type="button"
              onClick={onGoToPlayoffs}
              className="circuit-cta inline-flex min-h-11 items-center gap-2 px-4 text-xs font-black"
            >
              <span>常规赛已完赛 · 查看赛区季后赛</span>
            </button>
          ) : null}
        </div>
      </div>

      {preview.stopNow && (preview.stopNow.kind === 'opening_lock' || preview.stopNow.kind === 'promise_due' || preview.stopNow.kind === 'contract_due') && !allDone && !readOnly && (
        <div
          role="status"
          data-testid="smart-stop-alert"
          className="flex items-start gap-2 rounded-control border border-warn/40 bg-warn/10 px-3 py-2 text-xs text-warn"
        >
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            <strong>{preview.stopNow.title}：</strong>
            {preview.stopNow.detail}
          </span>
        </div>
      )}

      {summary && (
        <div
          role="status"
          data-testid={summary.mode === 'stage' ? 'stage-fast-summary' : 'smart-advance-summary'}
          className="rounded-control border border-good/40 bg-raised p-3 text-xs text-copy"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-bold text-ink">
              <AlertCircle className="h-4 w-4 text-good" aria-hidden="true" />
              <span>{summary.stopTitle}</span>
              {summary.rankBefore !== undefined && summary.rankAfter !== undefined && (
                <span className="rounded bg-good/15 px-2 py-0.5 font-mono text-good">
                  组内排名 #{summary.rankBefore} → #{summary.rankAfter}
                </span>
              )}
            </div>
            <button
              type="button"
              aria-label="关闭推进摘要"
              onClick={() => setSummary(null)}
              className="inline-flex min-h-8 min-w-8 items-center justify-center rounded text-muted hover:bg-hover hover:text-ink"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <p className="mt-1">{summary.stopDetail}</p>
          {summary.userMatches.length > 0 && (
            <ul className="mt-2 flex flex-wrap gap-1.5">
              {summary.userMatches.map((m) => (
                <li
                  key={m.matchId}
                  className={`rounded border px-2 py-0.5 font-mono ${
                    m.won ? 'border-good/40 bg-good/10 text-good' : 'border-attack/40 bg-attack/10 text-attack'
                  }`}
                >
                  {m.won ? '胜' : '负'} {m.score} vs {m.opponent}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}

/** Compact smart-advance strip for bracket/tournament stages (Kickoff, Playoffs, Masters, Champions). */
export function StageSmartStrip({ readOnly = false }: { readOnly?: boolean }) {
  const state = useCareerStore();
  const [summary, setSummary] = useState<SmartAdvanceSummary | null>(null);
  if (
    readOnly ||
    state.phase === 'LOBBY' ||
    state.phase === 'COMPLETED' ||
    state.phase === 'OFFSEASON' ||
    state.phase === 'STAGE_1_REGULAR' ||
    state.phase === 'STAGE_2_REGULAR' ||
    state.historical?.dynasty?.offseason
  ) {
    return null;
  }
  const preview = previewSmartAdvance(state, { readOnly });
  return (
    <section
      className="circuit-panel flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs"
      data-testid="stage-smart-strip"
      aria-label="赛事智能推进"
    >
      <div className="min-w-0 flex-1 space-y-1">
        <p className="text-copy" data-testid="smart-stop-preview">
          <strong className="text-ink">下个停点：{preview.nextStopTitle}</strong> · {preview.nextStopDetail}
        </p>
        {preview.missedNotice && <p className="text-[11px] text-muted">{preview.missedNotice}</p>}
        {summary && (
          <p role="status" className="text-good" data-testid="smart-advance-summary">
            {summary.stopTitle}：{summary.stopDetail}
          </p>
        )}
      </div>
      <button
        type="button"
        data-testid="smart-advance-btn"
        disabled={!preview.canRun}
        onClick={() => setSummary(runSmartAdvance(useCareerStore.getState, { readOnly, allowPastWarning: true }))}
        className="circuit-cta inline-flex min-h-11 shrink-0 items-center gap-1.5 px-4 text-xs font-black disabled:cursor-not-allowed disabled:opacity-45"
      >
        <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
        <span>推进到下一件要我决定的事</span>
      </button>
    </section>
  );
}
