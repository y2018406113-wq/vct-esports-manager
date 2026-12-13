import { useId, useRef, useState } from 'react';
import {
  Award,
  CheckCircle2,
  Film,
  Flame,
  Play,
  RotateCcw,
  Trophy,
} from 'lucide-react';
import { AGENTS_BY_ID, MAPS_BY_ID } from '../../data';
import {
  formatHighlightBadgeLabel,
  type HighlightClip,
} from '../../engine';
import type { Bo3ProgressState, MapScoreRecord, Team } from '../../types';
import type { SeriesPlayerTotals } from '../../engine';
import { LockerRoomPanel } from '../clubhouse';
import { CoachReview } from '../coach/CoachReview';
import { TeamBadge } from '../lobby/TeamBadge';

interface PostMatchSummaryModalProps {
  teamA: Team;
  teamB: Team;
  bo3: Bo3ProgressState;
  mapScoreRecords: MapScoreRecord[];
  seriesTotals: SeriesPlayerTotals[];
  isCareerMatch: boolean;
  confirmError?: boolean;
  highlights?: HighlightClip[];
  onWatchHighlight?: (clip: HighlightClip) => void;
  onConfirmAndReturn: () => void;
  onRematch?: () => void;
}

export function PostMatchSummaryModal({
  teamA,
  teamB,
  bo3,
  mapScoreRecords,
  seriesTotals,
  isCareerMatch,
  confirmError,
  highlights = [],
  onWatchHighlight,
  onConfirmAndReturn,
  onRematch,
}: PostMatchSummaryModalProps) {
  const [panel, setPanel] = useState<'stats' | 'locker'>('stats');
  const panelId = useId();
  const scrollRef = useRef<HTMLDivElement>(null);
  const selectPanel = (nextPanel: typeof panel) => {
    setPanel(nextPanel);
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  };

  const winnerTeam = bo3.teamAMapsWon >= bo3.teamBMapsWon ? teamA : teamB;
  const winnerSide = bo3.teamAMapsWon >= bo3.teamBMapsWon ? 'A' : 'B';

  const rankedPlayers = [...seriesTotals].sort((a, b) => {
    const scoreA = a.kills * 3 + a.damageDealt * 0.02 - a.deaths * 1.2 + a.clutchesWon * 6;
    const scoreB = b.kills * 3 + b.damageDealt * 0.02 - b.deaths * 1.2 + b.clutchesWon * 6;
    return scoreB - scoreA;
  });

  const mvp =
    rankedPlayers.find((p) => p.teamSide === winnerSide) ?? rankedPlayers[0];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-void/84 p-4">
      <div ref={scrollRef} className="circuit-panel max-h-[90dvh] w-full wrap-anywhere max-w-4xl overflow-y-auto border-t-2 border-t-key px-3 pt-3 sm:px-6 sm:pt-6">
        {/* Series Winner Banner */}
        <div className="vct-inset flex flex-wrap items-center justify-between gap-4 rounded-board p-4 sm:p-5">
          <div className="flex items-center gap-4">
            <TeamBadge team={winnerTeam} size="lg" />
            <div>
              <div className="vct-section-label flex items-center gap-1.5 text-warn">
                <Trophy className="h-3.5 w-3.5" />
                <span>BO{bo3.bestOf} SERIES COMPLETE</span>
              </div>
              <h2 className="vct-display mt-1 text-2xl tracking-wide text-ink sm:text-3xl">
                {winnerTeam.name} 赢得本场系列赛
              </h2>
              <div className="mt-1 flex items-center gap-2 font-mono text-sm font-bold tabular-nums">
                <span className="text-copy">{teamA.shortName}</span>
                <span className="rounded border border-line bg-raised px-2 py-0.5 text-good">
                  {bo3.teamAMapsWon} : {bo3.teamBMapsWon}
                </span>
                <span className="text-copy">{teamB.shortName}</span>
              </div>
            </div>
          </div>
          {mvp && (
            <div className="rounded-board border border-warn/35 border-l-2 border-l-amber-400 bg-warn/[0.08] px-4 py-2.5 text-right">
              <div className="flex items-center justify-end gap-1 font-mono text-[11px] font-black tracking-wider text-warn uppercase">
                <Award className="h-3.5 w-3.5" />
                <span>SERIES MVP</span>
              </div>
              <div className="vct-display mt-0.5 text-xl leading-tight text-ink">
                {mvp.handle}
              </div>
              <div className="mt-0.5 font-mono text-xs text-copy tabular-nums">
                {mvp.kills}/{mvp.deaths}/{mvp.assists} · ADR{' '}
                {Math.round(mvp.damageDealt / Math.max(1, mvp.roundsPlayed))}
              </div>
            </div>
          )}
        </div>

        {isCareerMatch && (
          <div className="mt-4 flex flex-wrap gap-2 border-b border-line pb-2" role="group" aria-label="赛后总结视图">
            <button
              type="button"
              className="circuit-link"
              aria-pressed={panel === 'stats'}
              aria-controls={`${panelId}-stats`}
              onClick={() => selectPanel('stats')}
            >
              比赛数据
            </button>
            <button
              type="button"
              className="circuit-link"
              aria-pressed={panel === 'locker'}
              aria-controls={`${panelId}-locker`}
              onClick={() => selectPanel('locker')}
            >
              赛后休息室
            </button>
          </div>
        )}

        <div id={`${panelId}-stats`} hidden={panel !== 'stats'}>
          {/* Map Breakdown */}
          <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            {mapScoreRecords.map((rec, idx) => {
              const mapMeta = MAPS_BY_ID[rec.mapId];
              const mapWinner = rec.winnerId === teamA.id ? teamA : teamB;
              return (
                <div
                  key={`sum-map-${idx}`}
                  className="vct-inset flex items-center justify-between rounded-board px-3.5 py-2.5"
                >
                  <div>
                    <div className="font-mono text-[11px] text-muted">
                      MAP {idx + 1} · {mapMeta.scoreOnly ? '比分模拟' : mapMeta.sideBiasLabel ?? ''}
                    </div>
                    <div className="vct-display mt-0.5 text-base text-ink">
                      {mapMeta.nameZh}
                    </div>
                    {rec.half1Score && rec.half2Score && (
                      <div className="mt-0.5 font-mono text-[11px] text-muted tabular-nums">
                        半场 {rec.half1Score.teamA}-{rec.half1Score.teamB} / {rec.half2Score.teamA}-{rec.half2Score.teamB}
                        {rec.overtimeScore
                          ? ` · OT ${rec.overtimeScore.teamA}-${rec.overtimeScore.teamB}`
                          : ''}
                      </div>
                    )}
                  </div>
                  <div className="text-right">
                    <div className="vct-display text-xl text-ink tabular-nums">
                      {rec.teamAScore} : {rec.teamBScore}
                    </div>
                    <div className="font-mono text-[11px] font-bold text-good">
                      {mapWinner.shortName} 胜
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
          {mapScoreRecords.some((rec) => MAPS_BY_ID[rec.mapId].scoreOnly) && (
            <p className="mt-2 text-xs text-muted">
              {seriesTotals.length ? '选手交战统计和系列赛最佳选手只统计有战术画面的地图。' : '本场已打地图均为比分模拟，没有选手交战数据或精彩回放。'}
            </p>
          )}
          <CoachReview scores={mapScoreRecords} teamA={teamA} teamB={teamB} />

          {seriesTotals.length > 0 && <>
          {/* Highlight Replays Section */}
          <div
            data-testid="post-match-highlights-section"
            className="mt-4 rounded-board border border-warn/25 bg-gradient-to-r from-panel via-panel to-panel p-3.5"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-mono text-[11px] font-black tracking-wider text-warn uppercase">
                <Film className="h-3.5 w-3.5" />
                <span>本场精彩回放 · HIGHLIGHT REPLAYS</span>
              </div>
              <span className="font-mono text-[11px] text-muted">
                {highlights.length > 0
                  ? `本次直播收录 ${highlights.length} 段 · 快进部分无回放`
                  : '五杀 / 1v2+ 残局'}
              </span>
            </div>

            {highlights.length === 0 ? (
              <div className="mt-2 rounded-board border border-line bg-black/25 px-3 py-2.5 text-xs text-muted">
                本次直播未收录可播放的高光。快进、仅比分和读档前的回合没有回放。
              </div>
            ) : (
              <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
                {highlights.map((clip) => {
                  const mapMeta = MAPS_BY_ID[clip.mapId];
                  const heroTeam = clip.heroSide === 'A' ? teamA : teamB;
                  const heroAgent = AGENTS_BY_ID[clip.heroAgentId];
                  const badgeText = formatHighlightBadgeLabel(
                    clip.type,
                    clip.clutchVsCount,
                  );
                  const isAceType =
                    clip.type === 'ACE' || clip.type === 'ACE_CLUTCH';

                  return (
                    <div
                      key={clip.id}
                      className="flex items-center justify-between gap-3 rounded-board border border-line bg-black/35 px-3.5 py-2.5"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="truncate text-sm font-black text-ink">
                            {clip.heroHandle}
                          </span>
                          <span className="rounded bg-hover px-1.5 py-0.5 font-mono text-[11px] text-copy">
                            {heroTeam.shortName}
                          </span>
                          <span
                            className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[11px] font-black ${
                              isAceType
                                ? 'border-amber-300/60 bg-warn/20 text-warn'
                                : 'border-rose-400/60 bg-rose-500/20 text-rose-200'
                            }`}
                          >
                            {isAceType && <Flame className="h-2.5 w-2.5" />}
                            <span>{badgeText}</span>
                          </span>
                        </div>
                        <div className="mt-1 font-mono text-[11px] text-muted">
                          MAP {clip.mapIndex + 1} · {mapMeta.nameZh} ·{' '}
                          {clip.half === 'OT'
                            ? `OT R${clip.roundNumber}`
                            : `第 ${clip.roundNumber} 回合`}
                          {heroAgent ? ` · ${heroAgent.nameZh}` : ''} ·{' '}
                          {clip.heroKills.length} 击杀
                        </div>
                      </div>

                      {onWatchHighlight && (
                        <button
                          type="button"
                          onClick={() => onWatchHighlight(clip)}
                          data-testid={`watch-highlight-btn-${clip.id}`}
                          className="flex shrink-0 items-center gap-1.5 rounded-board bg-warn px-3 py-1.5 text-xs font-black text-void transition hover:brightness-110"
                        >
                          <Play className="h-3.5 w-3.5 fill-current" />
                          <span>回放</span>
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Full 10-Player Box Score */}
          <div className="vct-inset mt-5">
            <table className="live-table w-full text-left text-xs">
              <thead>
                <tr className="border-b border-line bg-panel font-mono text-[11px] tracking-wider text-muted uppercase">
                  <th className="px-3.5 py-2.5">选手</th>
                  <th className="px-3 py-2.5">战队</th>
                  <th className="px-3 py-2.5">特工</th>
                  <th className="px-3 py-2.5 text-center">K / D / A</th>
                  <th className="px-3 py-2.5 text-center">K/D</th>
                  <th className="px-3 py-2.5 text-center">ADR</th>
                  <th className="px-3 py-2.5 text-center">首杀</th>
                  <th className="px-3 py-2.5 text-center">残局</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {rankedPlayers.map((p) => {
                  const team = p.teamSide === 'A' ? teamA : teamB;
                  const agent = AGENTS_BY_ID[p.agentId];
                  const kd = (p.kills / Math.max(1, p.deaths)).toFixed(2);
                  const adr = Math.round(p.damageDealt / Math.max(1, p.roundsPlayed));
                  const isMvp = mvp?.playerId === p.playerId;

                  return (
                    <tr
                      key={p.playerId}
                      className={
                        isMvp
                          ? 'bg-warn/[0.08] border-l-2 border-warn'
                          : 'transition-colors hover:bg-white/[0.03]'
                      }
                    >
                      <td data-label="选手" className="px-3.5 py-2.5 font-extrabold text-ink">
                        {p.handle}
                        {isMvp && (
                          <span className="ml-1.5 inline-block rounded bg-warn px-1.5 py-0.5 font-mono text-[11px] font-black whitespace-nowrap text-void">
                            MVP
                          </span>
                        )}
                      </td>
                      <td data-label="战队" className="px-3 py-2.5 font-mono text-[11px] text-copy">
                        <span
                          className={`mr-1.5 inline-block h-1.5 w-1.5 rounded-full ${
                            p.teamSide === 'A' ? 'bg-key' : 'bg-good'
                          }`}
                        />
                        {team.shortName}
                      </td>
                      <td data-label="特工" className="px-3 py-2.5 text-copy">
                        {agent?.nameZh ?? p.agentId}
                      </td>
                      <td data-label="K / D / A" className="px-3 py-2.5 text-center font-mono font-bold text-ink tabular-nums">
                        {p.kills} / {p.deaths} / {p.assists}
                      </td>
                      <td data-label="K/D" className="px-3 py-2.5 text-center font-mono font-semibold text-good tabular-nums">
                        {kd}
                      </td>
                      <td data-label="ADR" className="px-3 py-2.5 text-center font-mono font-semibold text-warn tabular-nums">
                        {adr}
                      </td>
                      <td data-label="首杀" className="px-3 py-2.5 text-center font-mono text-copy tabular-nums">
                        {p.firstKills}
                      </td>
                      <td data-label="残局" className="px-3 py-2.5 text-center font-mono text-attack tabular-nums">
                        {p.clutchesWon}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          </>}
        </div>

        {isCareerMatch && (
          <div id={`${panelId}-locker`} hidden={panel !== 'locker'}>
            <LockerRoomPanel
              matchId={bo3.seriesId ?? ''}
              teamA={teamA}
              teamB={teamB}
              bo3={bo3}
              mapScoreRecords={mapScoreRecords}
              seriesTotals={seriesTotals}
              isCareerMatch={isCareerMatch}
            />
            <p className="mt-5 hidden rounded-board border border-line p-4 text-sm text-muted first:block">
              本场暂无休息室动态。
            </p>
          </div>
        )}

        {/* Footer Actions */}
        <div className="sticky bottom-0 z-10 mt-5 flex flex-wrap items-center justify-end gap-3 border-t border-line bg-panel py-2">
          {confirmError && <p role="alert" className="mr-auto text-xs text-warn">赛程或图池已变化，赛果未写入，请返回大厅核对。</p>}
          {onRematch && (
            <button
              type="button"
              onClick={onRematch}
              className="flex items-center gap-1.5 rounded-board border border-rule bg-raised px-4 py-2 text-xs font-bold text-copy transition hover:border-rule hover:bg-hover hover:text-ink"
            >
              <RotateCcw className="h-4 w-4" />
              <span>再战一场</span>
            </button>
          )}
          <button
            type="button"
            onClick={onConfirmAndReturn}
            data-testid="confirm-match-result"
            className="circuit-cta flex min-h-11 items-center justify-center gap-2 px-5 py-2.5 text-sm"
          >
            <CheckCircle2 className="h-4 w-4" />
            <span>
              {isCareerMatch ? '确认赛果并返回赛事中心' : '返回对阵选择 / 赛事中心'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
