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
import { chooseCombatAwards, compareCombatPlayers, completeACS, mapCombatAwards } from '../../engine/CombatScore';
import { LockerRoomPanel } from '../clubhouse';
import { CoachReview } from '../coach/CoachReview';
import { TeamBadge } from '../lobby/TeamBadge';
import { MatchdayDialog } from './MatchdayDialog';

interface PostMatchSummaryModalProps {
  teamA: Team;
  teamB: Team;
  bo3: Bo3ProgressState;
  mapScoreRecords: MapScoreRecord[];
  seriesTotals: SeriesPlayerTotals[];
  isCareerMatch: boolean;
  lowerTier?: boolean;
  confirmError?: boolean;
  onReturnAfterError?: () => void;
  highlights?: HighlightClip[];
  onWatchHighlight?: (clip: HighlightClip) => void;
  onConfirmAndReturn: () => void;
  footer?: import('react').ReactNode;
  onRematch?: () => void;
}

export function PostMatchSummaryModal({
  teamA,
  teamB,
  bo3,
  mapScoreRecords,
  seriesTotals,
  isCareerMatch,
  lowerTier,
  confirmError,
  onReturnAfterError,
  highlights = [],
  onWatchHighlight,
  onConfirmAndReturn,
  onRematch,
  footer,
}: PostMatchSummaryModalProps) {
  const [panel, setPanel] = useState<'stats' | 'locker'>('stats');
  const panelId = useId();
  const [view, setView] = useState<'all' | 'A' | 'B'>('all');
  const [order, setOrder] = useState<'series' | 'kills' | 'assists' | 'adr' | 'firstKills' | 'clutchesWon'>('series');
  const scrollRef = useRef<HTMLDivElement>(null);
  const selectPanel = (nextPanel: typeof panel) => {
    setPanel(nextPanel);
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  };

  const winnerTeam = bo3.teamAMapsWon >= bo3.teamBMapsWon ? teamA : teamB;
  const winnerSide = bo3.teamAMapsWon >= bo3.teamBMapsWon ? 'A' : 'B';

  const perMap = mapScoreRecords.map(mapCombatAwards);
  const completeSeries = perMap.length > 0 && perMap.every(Boolean);
  const awards = completeSeries && bo3.teamAMapsWon !== bo3.teamBMapsWon ? chooseCombatAwards(seriesTotals, winnerSide) : null;
  const rankedPlayers = [...seriesTotals].sort(compareCombatPlayers);
  const mvp = rankedPlayers.find(p => p.playerId === awards?.mvpPlayerId);
  const awardName = (p: SeriesPlayerTotals) => p.playerId === awards?.mvpPlayerId ? 'MVP'
    : p.playerId === awards?.svpPlayerId ? 'SVP' : null;

  // Sorting or filtering the display must not change the series winner or MVP.
  const shownPlayers = rankedPlayers.filter(player => view === 'all' || player.teamSide === view);
  if (order !== 'series') {
    const stat = (player: SeriesPlayerTotals) => order === 'adr'
      ? player.damageDealt / Math.max(1, player.roundsPlayed) : player[order];
    shownPlayers.sort((a, b) => stat(b) - stat(a));
  }

  return (
    <MatchdayDialog label="赛后总结">
      <div className="mdm-result">
        <div ref={scrollRef} className="mdm-result-scroll">
          <div className="mdm-winner">
            <div className="mdm-result-headline">
              <div className="mdm-result-brow">
                <Trophy size={15} /> BO{bo3.bestOf}　系列赛结束
              </div>
              <h2 tabIndex={-1} data-initial-focus={isCareerMatch ? undefined : true}>{winnerTeam.name} 赢得本场系列赛</h2>
              <div className="mdm-result-score">
                <TeamBadge team={teamA} size="sm" />
                <span>{teamA.shortName}</span>
                <b data-winner={winnerSide === 'A'}>{bo3.teamAMapsWon}</b>
                <i>:</i>
                <b data-winner={winnerSide === 'B'}>{bo3.teamBMapsWon}</b>
                <span>{teamB.shortName}</span>
                <TeamBadge team={teamB} size="sm" />
              </div>
            </div>
            {mvp && (
              <div className="mdm-result-mvp" data-testid="series-match-mvp">
                <span><Award size={15} />本场 MVP · 胜方最佳</span>
                <strong>{mvp.handle}</strong>
                <small>ACS {Math.round(completeACS(mvp)!)} · {mvp.kills}/{mvp.deaths}/{mvp.assists}</small>
              </div>
            )}
          </div>

          {isCareerMatch && (
            <div className="mdm-result-nav" role="group" aria-label="赛后总结视图">
              <button
                type="button"
                className="circuit-link"
                data-initial-focus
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
            {isCareerMatch&&<p className="mb-2 text-sm text-copy">{lowerTier?'次级联赛无单场冠军赛积分和士气结算，草根赛季奖金以年终流水为准。':'确认后按赛程结算，俱乐部奖金、积分和士气以战报为准。'}局内 $200 属于对局经济，不计入俱乐部资金。</p>}
            {/* Map Breakdown */}
            <div className="mdm-map-results">
              {mapScoreRecords.map((rec, idx) => {
                const mapMeta = MAPS_BY_ID[rec.mapId];
                const mapWinner = rec.winnerId === teamA.id ? teamA : teamB;
                const mapAward = perMap[idx];
                return (
                  <div
                    key={`sum-map-${idx}`}
                    className="mdm-result-map"
                    data-winner={mapWinner.id === winnerTeam.id}
                  >
                    <div>
                      <div className="font-mono text-[11px] text-muted">
                        MAP {idx + 1} · {rec.reportStats?.source==='quick'?'快算估算 · 无位置数据':!rec.playerTotals ? '仅比分 · 无位置数据' : mapMeta.sideBiasLabel ?? ''}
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
                      {mapAward && (
                        <div className="mt-1 text-xs text-copy" data-testid="map-combat-mvp">
                          MVP {rec.playerTotals?.find(p => p.playerId === mapAward.mvpPlayerId)?.handle}
                          {' · SVP '}{rec.playerTotals?.find(p => p.playerId === mapAward.svpPlayerId)?.handle}
                        </div>
                      )}
                    </div>
                    <div className="text-right">
                      <div className="vct-display text-2xl whitespace-nowrap text-ink tabular-nums">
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
            {mapScoreRecords.some(rec => !rec.playerTotals) && (
              <p className="mt-2 text-xs text-muted">
                {lowerTier?'此处只展示实况统计，确认后次级战报会标出快算估算数据。':seriesTotals.length ? '选手交战统计只包含有战术画面的地图。' : '本场已打地图均为比分模拟，没有选手交战数据或精彩回放。'}
              </p>
            )}
            {seriesTotals.length > 0 && !awards && (
              <p className="mt-2 text-xs text-muted" data-testid="acs-incomplete">没有完整的 ACS 事件，未评选 MVP / SVP。</p>
            )}
            <CoachReview scores={mapScoreRecords} teamA={teamA} teamB={teamB} />

            {seriesTotals.length > 0 && <>
            {/* Highlight Replays Section */}
            <div
              data-testid="post-match-highlights-section"
              className="mdm-highlights"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-bold text-warn">
                  <Film className="h-3.5 w-3.5" />
                  <span>本场精彩回放</span>
                </div>
                <span className="font-mono text-[11px] text-muted">
                  {highlights.length > 0
                    ? `本次直播收录 ${highlights.length} 段 · 快进部分无回放`
                    : '五杀 / 1v2+ 残局'}
                </span>
              </div>

              {highlights.length === 0 ? (
                <div className="mt-1 text-xs leading-relaxed text-muted">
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
                      clip.tags,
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
                            className="flex min-h-11 shrink-0 items-center gap-1.5 rounded-board bg-warn px-3 py-1.5 text-xs font-black text-void transition hover:brightness-110"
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
            <div className="mdm-boxscore-tools" role="group" aria-label="选手数据筛选">
              <div>
                {(['all', 'A', 'B'] as const).map(side => (
                  <button key={side} type="button" onClick={() => setView(side)}
                    aria-pressed={view === side} data-testid={`score-team-${side}`}>
                    {side === 'all' ? '全部选手' : side === 'A' ? teamA.shortName : teamB.shortName}
                  </button>
                ))}
              </div>
              <select aria-label="选手排序" data-testid="score-sort" value={order}
                onChange={event => setOrder(event.currentTarget.value as typeof order)}>
                <option value="series">ACS 优先</option>
                <option value="kills">击杀优先</option>
                <option value="assists">助攻优先</option>
                <option value="adr">ADR 优先</option>
                <option value="firstKills">首杀优先</option>
                <option value="clutchesWon">残局优先</option>
              </select>
            </div>
            <div className="vct-inset">
              <table aria-label="系列赛选手数据" className="mdm-boxscore live-table w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-line bg-panel font-mono text-[11px] tracking-wider text-muted uppercase">
                    <th className="px-3.5 py-2.5">选手</th>
                    <th className="px-3 py-2.5">战队</th>
                    <th className="px-3 py-2.5">特工</th>
                    <th className="px-3 py-2.5 text-center">K / D / A</th>
                    <th className="px-3 py-2.5 text-center">K/D</th>
                    <th className="px-3 py-2.5 text-center">ACS</th>
                    <th className="px-3 py-2.5 text-center">ADR</th>
                    <th className="px-3 py-2.5 text-center">首杀</th>
                    <th className="px-3 py-2.5 text-center">残局</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06]">
                  {shownPlayers.map((p) => {
                    const team = p.teamSide === 'A' ? teamA : teamB;
                    const agent = AGENTS_BY_ID[p.agentId];
                    const kd = (p.kills / Math.max(1, p.deaths)).toFixed(2);
                    const adr = Math.round(p.damageDealt / Math.max(1, p.roundsPlayed));
                    const award = awardName(p);
                    const acs = completeSeries ? completeACS(p) : null;

                    return (
                      <tr
                        key={p.playerId}
                        className={
                          award === 'MVP'
                            ? 'bg-warn/[0.08] border-l-2 border-warn'
                            : 'transition-colors hover:bg-white/[0.03]'
                        }
                      >
                        <td data-label="选手" className="px-3.5 py-2.5 font-extrabold text-ink">
                          {p.handle}
                          {award && (
                            <span data-testid={award === 'MVP' ? 'series-row-mvp' : 'series-row-svp'}
                              className={'ml-1.5 inline-block rounded px-1.5 py-0.5 font-mono text-[11px] font-black whitespace-nowrap ' +
                                (award === 'MVP' ? 'bg-warn text-void' : 'bg-raised text-copy')}>
                              {award}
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
                          {p.kills}/{p.deaths}/{p.assists}
                        </td>
                        <td data-label="K/D" className="px-3 py-2.5 text-center font-mono font-semibold text-good tabular-nums">
                          {kd}
                        </td>
                        <td data-label="ACS" className="px-3 py-2.5 text-center font-mono font-extrabold text-ink tabular-nums">
                          {acs === null ? '—' : Math.round(acs)}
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

        </div>
        <div className="mdm-result-footer">
          {footer ?? <>
          {confirmError && <p role="alert" className="mr-auto text-xs text-warn">赛程或图池已变化，赛果未写入，请返回大厅核对。</p>}
          {confirmError && onReturnAfterError && (
            <button className="circuit-link" type="button" onClick={onReturnAfterError}>返回大厅核对</button>
          )}
          {onRematch && (
            <button
              type="button"
              onClick={onRematch}
              className="flex min-h-11 items-center justify-center gap-1.5 rounded-board border border-rule bg-raised px-4 py-2 text-xs font-bold text-copy transition hover:border-rule hover:bg-hover hover:text-ink"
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
          </>}
        </div>
      </div>
    </MatchdayDialog>
  );
}
