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
import { TeamBadge } from '../lobby/TeamBadge';

interface PostMatchSummaryModalProps {
  teamA: Team;
  teamB: Team;
  bo3: Bo3ProgressState;
  mapScoreRecords: MapScoreRecord[];
  seriesTotals: SeriesPlayerTotals[];
  isCareerMatch: boolean;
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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#06090E]/84 p-4 backdrop-blur-md">
      <div ref={scrollRef} className="circuit-panel max-h-[90vh] w-full max-w-4xl overflow-y-auto border-t-2 border-t-[#FF4655] px-5 pt-5 sm:px-6 sm:pt-6">
        {/* Series Winner Banner */}
        <div className="vct-inset flex flex-wrap items-center justify-between gap-4 rounded-xl p-4 sm:p-5">
          <div className="flex items-center gap-4">
            <TeamBadge team={winnerTeam} size="lg" />
            <div>
              <div className="vct-section-label flex items-center gap-1.5 text-amber-300">
                <Trophy className="h-3.5 w-3.5" />
                <span>BO{bo3.bestOf} SERIES COMPLETE</span>
              </div>
              <h2 className="vct-display mt-1 text-2xl tracking-wide text-white sm:text-3xl">
                {winnerTeam.name} 赢得本场系列赛
              </h2>
              <div className="mt-1 flex items-center gap-2 font-mono text-sm font-bold tabular-nums">
                <span className="text-slate-300">{teamA.shortName}</span>
                <span className="rounded border border-white/12 bg-white/[0.06] px-2 py-0.5 text-[#00E5CC]">
                  {bo3.teamAMapsWon} : {bo3.teamBMapsWon}
                </span>
                <span className="text-slate-300">{teamB.shortName}</span>
              </div>
            </div>
          </div>
          {mvp && (
            <div className="rounded-lg border border-amber-400/35 border-l-2 border-l-amber-400 bg-amber-400/[0.08] px-4 py-2.5 text-right">
              <div className="flex items-center justify-end gap-1 font-mono text-[10px] font-black tracking-wider text-amber-300 uppercase">
                <Award className="h-3.5 w-3.5" />
                <span>SERIES MVP</span>
              </div>
              <div className="vct-display mt-0.5 text-xl leading-tight text-white">
                {mvp.handle}
              </div>
              <div className="mt-0.5 font-mono text-xs text-slate-300 tabular-nums">
                {mvp.kills}/{mvp.deaths}/{mvp.assists} · ADR{' '}
                {Math.round(mvp.damageDealt / Math.max(1, mvp.roundsPlayed))}
              </div>
            </div>
          )}
        </div>

        {isCareerMatch && (
          <div className="mt-4 flex flex-wrap gap-2 border-b border-white/10 pb-2" role="group" aria-label="赛后总结视图">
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
                  className="vct-inset flex items-center justify-between rounded-lg px-3.5 py-2.5"
                >
                  <div>
                    <div className="font-mono text-[10px] text-slate-400">
                      MAP {idx + 1} · {mapMeta.scoreOnly ? '比分模拟' : mapMeta.sideBiasLabel ?? ''}
                    </div>
                    <div className="vct-display mt-0.5 text-base text-white">
                      {mapMeta.nameZh}
                    </div>
                    {rec.half1Score && rec.half2Score && (
                      <div className="mt-0.5 font-mono text-[10px] text-slate-400 tabular-nums">
                        半场 {rec.half1Score.teamA}-{rec.half1Score.teamB} / {rec.half2Score.teamA}-{rec.half2Score.teamB}
                        {rec.overtimeScore
                          ? ` · OT ${rec.overtimeScore.teamA}-${rec.overtimeScore.teamB}`
                          : ''}
                      </div>
                    )}
                  </div>
                  <div className="text-right">
                    <div className="vct-display text-xl text-white tabular-nums">
                      {rec.teamAScore} : {rec.teamBScore}
                    </div>
                    <div className="font-mono text-[10px] font-bold text-[#7CEEE0]">
                      {mapWinner.shortName} 胜
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
          {mapScoreRecords.some((rec) => MAPS_BY_ID[rec.mapId].scoreOnly) && <p className="mt-2 text-xs text-slate-400">选手交战统计来自有战术画面的地图。</p>}

          {/* Highlight Replays Section */}
          <div
            data-testid="post-match-highlights-section"
            className="mt-4 rounded-xl border border-amber-400/25 bg-gradient-to-r from-[#17131A] via-[#101622] to-[#0D171D] p-3.5"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-mono text-[11px] font-black tracking-wider text-amber-300 uppercase">
                <Film className="h-3.5 w-3.5" />
                <span>本场精彩回放 · HIGHLIGHT REPLAYS</span>
              </div>
              <span className="font-mono text-[10px] text-slate-400">
                {highlights.length > 0
                  ? `共 ${highlights.length} 个高光回合（仅当前会话可看）`
                  : '五杀 / 1v2+ 残局自动收录'}
              </span>
            </div>

            {highlights.length === 0 ? (
              <div className="mt-2 rounded-lg border border-white/5 bg-black/25 px-3 py-2.5 text-xs text-slate-400">
                本场比赛暂无五杀或 1v多 残局精彩回合。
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
                      className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-black/35 px-3.5 py-2.5"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="truncate text-sm font-black text-white">
                            {clip.heroHandle}
                          </span>
                          <span className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
                            {heroTeam.shortName}
                          </span>
                          <span
                            className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[10px] font-black ${
                              isAceType
                                ? 'border-amber-300/60 bg-amber-400/20 text-amber-200'
                                : 'border-rose-400/60 bg-rose-500/20 text-rose-200'
                            }`}
                          >
                            {isAceType && <Flame className="h-2.5 w-2.5" />}
                            <span>{badgeText}</span>
                          </span>
                        </div>
                        <div className="mt-1 font-mono text-[10px] text-slate-400">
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
                          className="flex shrink-0 items-center gap-1.5 rounded-lg bg-amber-400 px-3 py-1.5 text-xs font-black text-[#080C12] transition hover:brightness-110"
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
          <div className="vct-inset mt-5 overflow-x-auto rounded-xl">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-white/10 bg-[#0D131D] font-mono text-[10px] tracking-wider text-slate-400 uppercase">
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
                          ? 'bg-amber-400/[0.08] shadow-[inset_2px_0_0_#F59E0B]'
                          : 'transition-colors hover:bg-white/[0.03]'
                      }
                    >
                      <td className="px-3.5 py-2.5 font-extrabold text-white">
                        {p.handle}
                        {isMvp && (
                          <span className="ml-1.5 rounded bg-amber-400 px-1.5 py-0.5 font-mono text-[9px] font-black text-[#080C12]">
                            MVP
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-[11px] text-slate-300">
                        <span
                          className={`mr-1.5 inline-block h-1.5 w-1.5 rounded-full ${
                            p.teamSide === 'A' ? 'bg-[#FF4655]' : 'bg-[#00E5CC]'
                          }`}
                        />
                        {team.shortName}
                      </td>
                      <td className="px-3 py-2.5 text-slate-300">
                        {agent?.nameZh ?? p.agentId}
                      </td>
                      <td className="px-3 py-2.5 text-center font-mono font-bold text-white tabular-nums">
                        {p.kills} / {p.deaths} / {p.assists}
                      </td>
                      <td className="px-3 py-2.5 text-center font-mono font-semibold text-[#7CEEE0] tabular-nums">
                        {kd}
                      </td>
                      <td className="px-3 py-2.5 text-center font-mono font-semibold text-amber-300 tabular-nums">
                        {adr}
                      </td>
                      <td className="px-3 py-2.5 text-center font-mono text-slate-200 tabular-nums">
                        {p.firstKills}
                      </td>
                      <td className="px-3 py-2.5 text-center font-mono text-rose-300 tabular-nums">
                        {p.clutchesWon}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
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
            <p className="mt-5 hidden rounded-xl border border-white/10 p-4 text-sm text-slate-400 first:block">
              本场暂无休息室动态。
            </p>
          </div>
        )}

        {/* Footer Actions */}
        <div className="sticky bottom-0 z-10 mt-5 flex flex-wrap items-center justify-end gap-3 border-t border-white/[0.08] bg-[var(--circuit-surface-1)] py-2">
          {onRematch && (
            <button
              type="button"
              onClick={onRematch}
              className="flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/[0.04] px-4 py-2 text-xs font-bold text-slate-200 transition hover:border-white/25 hover:bg-white/[0.08] hover:text-white"
            >
              <RotateCcw className="h-4 w-4" />
              <span>再战一场</span>
            </button>
          )}
          <button
            type="button"
            onClick={onConfirmAndReturn}
            className="flex min-h-11 items-center gap-2 rounded-lg bg-[#00E5CC] px-5 py-2.5 text-xs font-black text-[#080C12] transition hover:bg-[#2CF0DA] active:translate-y-px"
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
