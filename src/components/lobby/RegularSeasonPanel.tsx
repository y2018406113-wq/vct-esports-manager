import { RivalryEntry } from '../reports/ChronicleEntry';
import { useMemo, useState } from 'react';
import {
  Edit3,
  FastForward,
  Play,
  Radio,
  SkipForward,
  Swords,
  Trophy,
  Zap,
} from 'lucide-react';
import { MAPS_BY_ID, MAP_IDS, REGIONS, REGIONS_BY_ID } from '../../data';
import { getTeamGroupForStage, matchPoolForCareer, useCareerStore } from '../../store';
import { cumulativeStandings2024 } from '../../store/format2024';
import { SavedCoachReview } from '../coach/CoachReview';
import { MatchReportButton } from '../reports/MatchReportDialog';
import type {
  MapId,
  MapScoreRecord,
  RegionId,
  ScheduleMatch,
  SeasonGroup,
  StandingRow,
  Team,
} from '../../types';
import { TeamBadge } from './TeamBadge';
import { useCoachDialog } from './useCoachDialog';

interface RegularSeasonPanelProps {
  stageType?: 'STAGE_1_REGULAR' | 'STAGE_2_REGULAR';
  scheduleOverride?: ScheduleMatch[];
  readOnly?: boolean;
  onInspectTeam: (team: Team) => void;
  onGoToPlayoffs?: () => void;
  historicalSchedule?: boolean;
  onWatchMatch?: (match: ScheduleMatch) => void;
  activeMatchId?: string | null;
}

function ManualResultModal({
  match,
  teamA,
  teamB,
  onClose,
  onSubmit,
}: {
  match: ScheduleMatch;
  teamA: Team;
  teamB: Team;
  onClose: () => void;
  onSubmit: (mapResults: MapScoreRecord[]) => ScheduleMatch | null;
}) {
  const dialog = useCoachDialog();
  const pool = matchPoolForCareer(useCareerStore.getState(), match.id);
  const choices = pool.kind === 'ready' ? pool.maps : MAP_IDS;
  const namedMaps = pool.kind === 'ready' || pool.kind === 'preview';
  const [map1, setMap1] = useState<MapId>(pool.kind === 'ready' ? choices[0]! : 'abyss');
  const [map2, setMap2] = useState<MapId>(pool.kind === 'ready' ? choices[1]! : 'bind');
  const [score1A, setScore1A] = useState(13);
  const [score1B, setScore1B] = useState(8);
  const [score2A, setScore2A] = useState(13);
  const [score2B, setScore2B] = useState(10);
  const [includeMap3, setIncludeMap3] = useState(false);
  const [map3, setMap3] = useState<MapId>(pool.kind === 'ready' ? choices[2]! : 'lotus');
  const [score3A, setScore3A] = useState(13);
  const [score3B, setScore3B] = useState(11);
  const [error, setError] = useState<string | null>(null);

  const handleSave = () => {
    const buildMap = (mapId: MapId, a: number, b: number): MapScoreRecord => {
      if (a === b) {
        throw new Error('单张地图不能平局');
      }
      const winner = a > b ? teamA : teamB;
      return {
        mapId,
        teamAScore: a,
        teamBScore: b,
        winnerId: winner.id,
        mvpPlayerId: winner.roster[0]?.id ?? '',
      };
    };

    try {
      const records = [buildMap(map1, score1A, score1B), buildMap(map2, score2A, score2B)];
      if (includeMap3) {
        records.push(buildMap(map3, score3A, score3B));
      }
      if (!onSubmit(records)) throw new Error('请检查选图和比分是否符合本场赛制');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '录入格式无效');
    }
  };

  return (
    <dialog ref={dialog} onCancel={onClose} aria-labelledby="manual-result-title"
      className="manual-result fixed inset-0 m-auto max-h-[90dvh] w-[min(32rem,94vw)] overflow-y-auto rounded-board border border-rule bg-panel text-ink shadow-2xl backdrop:bg-black/75">
      <div className="p-4">
        <h3 id="manual-result-title" className="text-base font-black text-ink">
          手动录入比赛结果 ({teamA.shortName} vs {teamB.shortName})
        </h3>
        <p className="mt-1 text-xs text-muted">
          BO{match.bestOf} 赛制 · 至少需要一方赢下 {Math.ceil(match.bestOf / 2)} 张地图
        </p>

        <div className="mt-4 space-y-3">
          {/* Map 1 */}
          <div className="manual-result-row grid grid-cols-12 items-center gap-2 rounded border border-line bg-void p-2.5 text-xs">
            {namedMaps ? <select
              aria-label="第 1 张地图" value={map1}
              onChange={(e) => setMap1(e.target.value as MapId)}
              className="col-span-4 rounded border border-rule bg-panel px-2 py-1 text-ink"
            >
              {choices.map((m) => (
                <option key={m} value={m}>
                  {MAPS_BY_ID[m].nameZh}
                </option>
              ))}
            </select> : <span className="col-span-4">图 1</span>}
            <div className="col-span-3 text-right font-bold text-copy">
              {teamA.shortName}
            </div>
            <input
              type="number"
              min={0}
              max={20}
              aria-label={`图 1 ${teamA.shortName} 比分`} value={score1A}
              onChange={(e) => setScore1A(Number(e.target.value))}
              className="col-span-2 rounded border border-rule bg-panel px-2 py-1 text-center font-mono text-ink"
            />
            <input
              type="number"
              min={0}
              max={20}
              aria-label={`图 1 ${teamB.shortName} 比分`} value={score1B}
              onChange={(e) => setScore1B(Number(e.target.value))}
              className="col-span-2 rounded border border-rule bg-panel px-2 py-1 text-center font-mono text-ink"
            />
            <div className="col-span-1 font-bold text-copy">{teamB.shortName}</div>
          </div>

          {/* Map 2 */}
          <div className="manual-result-row grid grid-cols-12 items-center gap-2 rounded border border-line bg-void p-2.5 text-xs">
            {namedMaps ? <select
              aria-label="第 2 张地图" value={map2}
              onChange={(e) => setMap2(e.target.value as MapId)}
              className="col-span-4 rounded border border-rule bg-panel px-2 py-1 text-ink"
            >
              {choices.map((m) => (
                <option key={m} value={m}>
                  {MAPS_BY_ID[m].nameZh}
                </option>
              ))}
            </select> : <span className="col-span-4">图 2</span>}
            <div className="col-span-3 text-right font-bold text-copy">
              {teamA.shortName}
            </div>
            <input
              type="number"
              min={0}
              max={20}
              aria-label={`图 2 ${teamA.shortName} 比分`} value={score2A}
              onChange={(e) => setScore2A(Number(e.target.value))}
              className="col-span-2 rounded border border-rule bg-panel px-2 py-1 text-center font-mono text-ink"
            />
            <input
              type="number"
              min={0}
              max={20}
              aria-label={`图 2 ${teamB.shortName} 比分`} value={score2B}
              onChange={(e) => setScore2B(Number(e.target.value))}
              className="col-span-2 rounded border border-rule bg-panel px-2 py-1 text-center font-mono text-ink"
            />
            <div className="col-span-1 font-bold text-copy">{teamB.shortName}</div>
          </div>

          <label className="flex min-h-11 items-center gap-2 text-xs text-copy">
            <input
              type="checkbox"
              checked={includeMap3}
              onChange={(e) => setIncludeMap3(e.target.checked)}
              className="accent-key"
            />
            <span>打满 3 图（添加决胜图 Map 3）</span>
          </label>

          {includeMap3 && (
            <div className="manual-result-row grid grid-cols-12 items-center gap-2 rounded border border-line bg-void p-2.5 text-xs">
              {namedMaps ? <select
                aria-label="第 3 张地图" value={map3}
                onChange={(e) => setMap3(e.target.value as MapId)}
                className="col-span-4 rounded border border-rule bg-panel px-2 py-1 text-ink"
              >
                {choices.map((m) => (
                  <option key={m} value={m}>
                    {MAPS_BY_ID[m].nameZh}
                  </option>
                ))}
              </select> : <span className="col-span-4">图 3</span>}
              <div className="col-span-3 text-right font-bold text-copy">
                {teamA.shortName}
              </div>
              <input
                type="number"
                min={0}
                max={20}
                aria-label={`图 3 ${teamA.shortName} 比分`} value={score3A}
                onChange={(e) => setScore3A(Number(e.target.value))}
                className="col-span-2 rounded border border-rule bg-panel px-2 py-1 text-center font-mono text-ink"
              />
              <input
                type="number"
                min={0}
                max={20}
                aria-label={`图 3 ${teamB.shortName} 比分`} value={score3B}
                onChange={(e) => setScore3B(Number(e.target.value))}
                className="col-span-2 rounded border border-rule bg-panel px-2 py-1 text-center font-mono text-ink"
              />
              <div className="col-span-1 font-bold text-copy">
                {teamB.shortName}
              </div>
            </div>
          )}

          {error && <p role="alert" className="text-xs font-semibold text-attack">{error}</p>}
        </div>

        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            data-dialog-start onClick={onClose}
            className="rounded-board border border-rule px-3 py-1.5 text-xs text-copy hover:bg-hover"
          >
            取消
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="rounded-board bg-key px-4 py-1.5 text-xs font-bold text-void hover:bg-hot"
          >
            确认录入
          </button>
        </div>
      </div>
    </dialog>
  );
}

function StandingsCard({
  title,
  group,
  rows,
  teams,
  userTeamId,
  isUserGroup,
  description,
  qualificationLabel,
  onInspectTeam,
}: {
  title: string;
  group?: SeasonGroup;
  rows: StandingRow[];
  teams: Record<string, Team>;
  userTeamId: string | null;
  isUserGroup?: boolean;
  description: string;
  qualificationLabel?: string;
  onInspectTeam: (team: Team) => void;
}) {
  return (
    <section
      className={`rounded-board border p-4 transition ${
        isUserGroup
          ? 'border-key/60 bg-panel shadow-lg shadow-key/10'
          : 'border-line bg-panel'
      }`}
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {group && <span
            className={`rounded px-2 py-0.5 font-mono text-xs font-black uppercase ${
              group === 'Alpha'
                ? 'bg-good/15 text-good'
                : 'bg-warn/15 text-warn'
            }`}
          >
            {group} 组
          </span>}
          <h3 className="text-sm font-black text-ink">
            {title}
          </h3>
          {isUserGroup && (
            <span className="rounded bg-key px-1.5 py-0.5 text-[11px] font-bold text-void">
              我队所在小组
            </span>
          )}
        </div>
        <span className="text-[11px] text-muted">
          {description}
        </span>
      </div>

      <div className="min-w-0">
        <table className="data-board standings-board w-full text-left text-xs">
          <thead>
            <tr className="border-b border-line text-[11px] tracking-wider text-muted uppercase">
              <th className="py-2 pr-2">#</th>
              <th className="py-2">战队</th>
              <th className="py-2 text-center">战绩</th>
              <th className="py-2 text-center">净胜图</th>
              <th className="py-2 text-right">小分差</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map((row) => {
              const team = teams[row.teamId];
              if (!team) return null;
              const isUser = team.id === userTeamId;
              const qualified = row.qualified && qualificationLabel;

              return (
                <tr
                  key={row.teamId}
                  onClick={() => onInspectTeam(team)}
                  className={`cursor-pointer transition hover:bg-hover ${
                    isUser ? 'bg-key/12' : qualified ? 'bg-good/5' : ''
                  }`}
                >
                  <td className="py-2.5 pr-2">
                    <span
                      className={`inline-flex h-6 w-6 items-center justify-center rounded font-mono text-xs font-black ${
                        qualified
                          ? 'bg-good/20 text-good ring-1 ring-good/40'
                          : 'bg-raised text-muted'
                      }`}
                    >
                      {row.rank}
                    </span>
                  </td>
                  <td className="py-2.5">
                    <div className="flex items-center gap-2">
                      <TeamBadge team={team} size="sm" />
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5 font-bold text-ink">
                          <button className="standings-team" type="button" aria-label={`查看 ${team.shortName} 阵容`}
                            onClick={e => { e.stopPropagation(); onInspectTeam(team); }}>{team.shortName}</button>
                          {isUser && (
                            <span className="rounded bg-key px-1 py-0.5 text-[11px] text-void">
                              我队
                            </span>
                          )}
                          {qualified && (
                            <span className="rounded bg-good/15 px-1.5 py-0.5 text-[11px] font-bold text-good">
                              {qualificationLabel}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-muted">{team.name}</div>
                      </div>
                    </div>
                  </td>
                  <td className="py-2.5 text-center font-mono font-bold text-ink tabular-nums">
                    {row.wins}W - {row.losses}L
                  </td>
                  <td
                    className={`py-2.5 text-center font-mono font-semibold tabular-nums ${
                      row.mapDiff > 0
                        ? 'text-good'
                        : row.mapDiff < 0
                          ? 'text-attack'
                          : 'text-muted'
                    }`}
                  >
                    {row.mapDiff > 0 ? `+${row.mapDiff}` : row.mapDiff}
                  </td>
                  <td
                    className={`py-2.5 text-right font-mono font-semibold tabular-nums ${
                      row.roundDiff > 0
                        ? 'text-good'
                        : row.roundDiff < 0
                          ? 'text-attack'
                          : 'text-muted'
                    }`}
                  >
                    {row.roundDiff > 0 ? `+${row.roundDiff}` : row.roundDiff}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function RegularSeasonPanel({
  stageType = 'STAGE_1_REGULAR',
  scheduleOverride,
  readOnly = false,
  onInspectTeam,
  onGoToPlayoffs,
  historicalSchedule = false,
  onWatchMatch,
  activeMatchId,
}: RegularSeasonPanelProps) {
  const seasonYear = useCareerStore((s) => s.seasonYear);
  const historical2024 = useCareerStore((s) => s.historical?.year === 2024);
  const userTeamId = useCareerStore((s) => s.userTeamId);
  const teams = useCareerStore((s) => s.teams);
  const stage1Regular = useCareerStore((s) => s.stage1Regular);
  const stage2Regular = useCareerStore((s) => s.stage2Regular);
  const stage2Playoffs = useCareerStore((s) => s.stage2Playoffs);
  const stage2Overrides = useCareerStore((s) => s.stage2TeamsGroupOverrides);
  const storeRegularSchedule = useCareerStore((s) => s.regularSchedule);
  const currentWeek = useCareerStore((s) => s.currentWeek);
  const getGroupStandings = useCareerStore((s) => s.getGroupStandings);
  const simulateMatch = useCareerStore((s) => s.simulateMatch);
  const simulateNextUserRegularMatch = useCareerStore(
    (s) => s.simulateNextUserRegularMatch,
  );
  const simulateRegularRound = useCareerStore((s) => s.simulateRegularRound);
  const skipNonUserRegionMatches = useCareerStore((s) => s.skipNonUserRegionMatches);
  const simulateAllRegularSeason = useCareerStore((s) => s.simulateAllRegularSeason);
  const recordManualMatchResult = useCareerStore((s) => s.recordManualMatchResult);

  const regularSchedule =
    scheduleOverride ??
    (stageType === 'STAGE_2_REGULAR'
      ? stage2Regular
      : stage1Regular.length > 0
        ? stage1Regular
        : storeRegularSchedule);

  const userTeam = userTeamId ? teams[userTeamId] : undefined;
  const userRegion: RegionId = userTeam?.region ?? 'CN';
  const [activeRegion, setActiveRegion] = useState<RegionId>(userRegion);
  const [scheduleScope, setScheduleScope] = useState<'REGION' | 'USER' | 'ALL'>('REGION');
  const [groupFilter, setGroupFilter] = useState<SeasonGroup | 'ALL'>('ALL');
  const [weekFilter, setWeekFilter] = useState<number | 'ALL'>('ALL');
  const [manualMatch, setManualMatch] = useState<ScheduleMatch | null>(null);

  const stageArg = stageType === 'STAGE_2_REGULAR' ? 'STAGE_2' : 'STAGE_1';
  const crossGroup = historical2024 && stageArg === 'STAGE_1';
  const showCumulative = historical2024 && stageArg === 'STAGE_2';
  const regionName = REGIONS_BY_ID[activeRegion].shortName;
  const bracket = stage2Playoffs?.[activeRegion];
  const cumulative = showCumulative ? cumulativeStandings2024(teams, activeRegion, stage1Regular, stage2Regular, bracket) : null;
  const groupDescription = showCumulative ? '每胜 +1 冠军赛积分'
    : `${crossGroup ? '两组共 6 席 · 每组前 3，适用两胜门槛与递补' : '前 4 名晋级赛区季后赛'} · 每胜 +1 冠军赛积分`;
  const qualificationLabel = showCumulative ? undefined : historical2024 ? '已晋级' : '晋级席位';
  const groupTitle = showCumulative ? '当期战绩' : '积分榜';
  const alphaStandings = getGroupStandings(activeRegion, 'Alpha', stageArg);
  const omegaStandings = getGroupStandings(activeRegion, 'Omega', stageArg);
  const userEffectiveGroup = userTeam
    ? getTeamGroupForStage(
        userTeam,
        stageType === 'STAGE_2_REGULAR' ? stage2Overrides : undefined,
      )
    : 'Alpha';

  const completedCount = regularSchedule.filter((m) => m.status === 'COMPLETED').length;
  const totalCount = regularSchedule.length;
  const regionCount = regularSchedule.filter((m) => m.region === activeRegion).length;
  const userCount = regularSchedule.filter((m) => m.teamAId === userTeamId || m.teamBId === userTeamId).length;
  const allRegularDone = totalCount > 0 && completedCount === totalCount;
  const hasOtherRegionPending = regularSchedule.some(
    (m) => m.status === 'PENDING' && m.region !== userRegion,
  );
  const weeks = [...new Set(regularSchedule.map((m) => m.round))].sort((a, b) => a - b);
  const maxWeek = weeks.at(-1) ?? 1;
  const formats = [...new Set(regularSchedule.map((m) => `BO${m.bestOf}`))].join(' / ');
  const stageWeek = useMemo(() => {
    const pending = regularSchedule.filter((m) => m.status === 'PENDING');
    if (pending.length === 0) return maxWeek;
    return Math.min(...pending.map((m) => m.round));
  }, [regularSchedule, maxWeek]);
  const displayWeek = readOnly ? stageWeek : currentWeek;

  const nextUserMatch = useMemo(
    () =>
      userTeamId
        ? regularSchedule.find(
            (m) =>
              m.status === 'PENDING' &&
              (m.teamAId === userTeamId || m.teamBId === userTeamId),
          ) ?? null
        : null,
    [regularSchedule, userTeamId],
  );

  const visibleMatches = useMemo(
    () =>
      regularSchedule.filter((match) => {
        if (scheduleScope === 'REGION' && match.region !== activeRegion) return false;
        if (
          scheduleScope === 'USER' &&
          match.teamAId !== userTeamId &&
          match.teamBId !== userTeamId
        ) {
          return false;
        }
        if (!crossGroup && groupFilter !== 'ALL' && match.group !== groupFilter) return false;
        if (weekFilter !== 'ALL' && match.round !== weekFilter) return false;
        return true;
      }),
    [regularSchedule, scheduleScope, activeRegion, userTeamId, crossGroup, groupFilter, weekFilter],
  );

  const nextUserTeamA =
    nextUserMatch?.teamAId ? teams[nextUserMatch.teamAId] : undefined;
  const nextUserTeamB =
    nextUserMatch?.teamBId ? teams[nextUserMatch.teamBId] : undefined;

  return (
    <div className="regular-desk space-y-4">
      {/* Control Bar */}
      <div className="regular-actions flex flex-wrap items-center justify-between gap-4 rounded-board border border-line bg-panel p-4">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold tracking-wider text-muted uppercase">
              {seasonYear} {stageType === 'STAGE_2_REGULAR' ? '第二赛段 Stage 2' : '第一赛段 Stage 1'} 常规赛 · 第 {displayWeek} / {maxWeek} 周
            </span>
            <span className="rounded bg-hover px-2 py-0.5 font-mono text-xs font-bold text-good tabular-nums">
              {completedCount} / {totalCount} 场已完成
            </span>
          </div>
          <div className="h-1.5 w-72 max-w-full overflow-hidden rounded-full bg-hover">
            <div
              className="h-full rounded-full bg-gradient-to-r from-key to-good transition-all"
              style={{
                width: totalCount > 0 ? `${(completedCount / totalCount) * 100}%` : '0%',
              }}
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!allRegularDone && !readOnly ? (
            <>
              <button
                type="button"
                disabled={!nextUserMatch}
                onClick={() => simulateNextUserRegularMatch()}
                className="flex items-center gap-1.5 rounded-board border border-rule bg-raised px-3.5 py-2 text-xs font-bold text-ink transition hover:bg-hover disabled:cursor-not-allowed disabled:opacity-45"
              >
                <Play className="h-3.5 w-3.5 text-good" />
                <span>
                  {nextUserMatch ? '模拟玩家下一场' : '我队常规赛已打完'}
                </span>
              </button>
              {hasOtherRegionPending && (
                <button
                  type="button"
                  onClick={() => skipNonUserRegionMatches()}
                  className="flex items-center gap-1.5 rounded-board border border-warn/40 bg-warn/15 px-3 py-2 text-xs font-bold text-warn transition hover:bg-warn/25"
                >
                  <Zap className="h-3.5 w-3.5" />
                  <span>跳过非己方赛区</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => simulateRegularRound(displayWeek)}
                className={`flex items-center gap-1.5 rounded-board px-3.5 py-2 text-xs font-bold transition ${nextUserMatch && onWatchMatch ? 'border border-good/40 bg-good/15 text-good hover:bg-good/25' : 'circuit-cta'}`}
              >
                <SkipForward className="h-3.5 w-3.5" />
                <span>推进第 {displayWeek} 周</span>
              </button>
              <button
                type="button"
                onClick={() => simulateAllRegularSeason()}
                className="flex items-center gap-1.5 rounded-board border border-rule bg-raised px-4 py-2 text-xs font-semibold text-copy transition hover:bg-hover"
              >
                <FastForward className="h-3.5 w-3.5" />
                <span>一键完成常规赛</span>
              </button>
            </>
          ) : allRegularDone && onGoToPlayoffs ? (
            <button
              type="button"
              onClick={onGoToPlayoffs}
              className="flex items-center gap-2 rounded-board bg-gradient-to-r from-key to-amber-500 px-4 py-2 text-xs font-black text-ink shadow-lg transition hover:brightness-110"
            >
              <Trophy className="h-4 w-4" />
              <span>常规赛已完赛 · 查看赛区季后赛</span>
            </button>
          ) : null}
        </div>
      </div>

      {/* Highlight User Team's Next Match */}
      {!readOnly && nextUserMatch && nextUserTeamA && nextUserTeamB && (
        <div
          className={`regular-next flex flex-wrap items-center justify-between gap-4 rounded-board border p-4 ${
            activeMatchId === nextUserMatch.id
              ? 'border-good bg-raised'
              : 'border-key/50 bg-gradient-to-r from-panel via-panel to-panel'
          }`}
        >
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-1.5 rounded-control bg-key/20 px-2.5 py-1 text-[11px] font-black text-attack">
              <Swords className="h-3.5 w-3.5" />
              <span>我队下一战 · 第 {nextUserMatch.round} 周</span>
            </div>
            {nextUserMatch.originalFixture && (
              <a href={nextUserMatch.originalFixture.sourceUrl} target="_blank" rel="noopener noreferrer" className="text-xs text-good underline">
                查看原始赛程{nextUserMatch.originalFixture.date ? ` · ${nextUserMatch.originalFixture.date.slice(0,10)}` : ''}
              </a>
            )}
            {nextUserMatch.group && (
              <span className="rounded bg-hover px-2 py-0.5 font-mono text-[11px] font-bold text-good">
                {nextUserMatch.group} 组 · BO{nextUserMatch.bestOf}
              </span>
            )}
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => onInspectTeam(nextUserTeamA)}
                className="flex items-center gap-2 hover:opacity-85"
              >
                <TeamBadge team={nextUserTeamA} size="sm" />
                <span className="text-sm font-black text-ink">
                  {nextUserTeamA.shortName}
                </span>
              </button>
              <span className="font-mono text-xs font-bold text-muted">VS</span>
              <button
                type="button"
                onClick={() => onInspectTeam(nextUserTeamB)}
                className="flex items-center gap-2 hover:opacity-85"
              >
                <span className="text-sm font-black text-ink">
                  {nextUserTeamB.shortName}
                </span>
                <TeamBadge team={nextUserTeamB} size="sm" />
              </button>
            </div>
          </div>

          <div className="regular-watch flex flex-wrap items-center gap-2">
            {userTeam&&<RivalryEntry home={userTeam} foe={nextUserTeamA.id===userTeamId?nextUserTeamB:nextUserTeamA} compact/>}
            {onWatchMatch && (
              <button
                type="button"
                onClick={() => onWatchMatch(nextUserMatch)}
                data-testid={
                  activeMatchId === nextUserMatch.id
                    ? `resume-match-btn-${nextUserMatch.id}`
                    : `watch-match-btn-${nextUserMatch.id}`
                }
                className="circuit-cta inline-flex items-center gap-1.5 px-3 py-1.5 text-sm"
              >
                <Radio className="h-3.5 w-3.5" />
                <span>
                  {activeMatchId === nextUserMatch.id ? '返回观赛' : '进入直播观赛'}
                </span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setManualMatch(nextUserMatch)}
              className="inline-flex items-center gap-1 rounded-board border border-rule bg-raised px-2.5 py-1.5 text-xs font-semibold text-copy hover:bg-hover"
            >
              <Edit3 className="h-3.5 w-3.5" />
              <span>录入</span>
            </button>
            <button
              type="button"
              onClick={() => simulateMatch(nextUserMatch.id)}
              className="inline-flex items-center gap-1 rounded-board border border-rule bg-raised px-3 py-1.5 text-xs font-bold text-copy hover:bg-hover"
            >
              <Play className="h-3.5 w-3.5 fill-current" />
              <span>立即模拟</span>
            </button>
          </div>
        </div>
      )}

      {/* Region Tabs */}
      <div className="flex flex-wrap gap-2">
        {REGIONS.filter((r)=>!historicalSchedule || regularSchedule.some((m)=>m.region===r.id)).map((region) => {
          const active = activeRegion === region.id;
          const isUserReg = region.id === userRegion;
          return (
            <button
              key={region.id}
              type="button"
              aria-pressed={active}
              onClick={() => setActiveRegion(region.id)}
              className={`flex items-center gap-2 rounded-board border px-4 py-2 text-xs font-bold uppercase transition ${
                active
                  ? 'bg-hover text-ink'
                  : 'border-line bg-panel text-muted hover:text-ink'
              }`}
              style={active ? { borderColor: region.themeColor } : undefined}
            >
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: region.themeColor }}
              />
              <span>{region.nameZh}</span>
              {isUserReg && (
                <span className="rounded bg-key/80 px-1.5 py-0.5 text-[11px] text-ink">
                  我队赛区
                </span>
              )}
            </button>
          );
        })}
      </div>

      <p className="text-xs text-muted">分组榜只统计本赛段已完赛的常规赛，不随下方赛程筛选变化。全年胜负见「全年冠军赛积分」。</p>
      {cumulative && <StandingsCard
        title={`${regionName} · 累计晋级榜`}
        rows={cumulative}
        teams={teams}
        userTeamId={userTeamId}
        description={`两赛段常规赛合计，前 6 晋级赛区季后赛 · ${bracket ? '晋级标记按本档签表' : '席位待定'}`}
        qualificationLabel={bracket ? '已晋级' : '当前晋级区'}
        onInspectTeam={onInspectTeam}
      />}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <StandingsCard
          title={`${regionName} · Alpha ${groupTitle}`}
          group="Alpha"
          rows={alphaStandings}
          teams={teams}
          userTeamId={userTeamId}
          isUserGroup={activeRegion === userRegion && userEffectiveGroup === 'Alpha'}
          description={groupDescription}
          qualificationLabel={qualificationLabel}
          onInspectTeam={onInspectTeam}
        />
        <StandingsCard
          title={`${regionName} · Omega ${groupTitle}`}
          group="Omega"
          rows={omegaStandings}
          teams={teams}
          userTeamId={userTeamId}
          isUserGroup={activeRegion === userRegion && userEffectiveGroup === 'Omega'}
          description={groupDescription}
          qualificationLabel={qualificationLabel}
          onInspectTeam={onInspectTeam}
        />
      </div>

      {/* Schedule List */}
      <section className="rounded-board border border-line bg-panel p-4">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-black text-ink">
              常规赛赛程{crossGroup && ' · 跨组单循环'}{historical2024 && !crossGroup && ' · 组内单循环'}
            </h3>
            <p className="text-[11px] text-muted">
              Alpha {alphaStandings.length} 队、Omega {omegaStandings.length} 队 · 当前赛区 {regionCount} 场 · 全部 {totalCount} 场{formats && ` ${formats}`} · 当前显示 {visibleMatches.length} 场
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Scope Filter */}
            <div className="flex gap-1 rounded-board border border-line bg-void p-1">
              {(
                [
                  { id: 'REGION', label: `当前赛区 (${regionCount})` },
                  { id: 'USER', label: `仅看我队 (${userCount})` },
                  { id: 'ALL', label: `全部 (${totalCount})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  aria-pressed={scheduleScope === tab.id}
                  onClick={() => setScheduleScope(tab.id)}
                  className={`rounded px-2.5 py-1 text-[11px] font-bold transition ${
                    scheduleScope === tab.id
                      ? 'bg-key text-void'
                      : 'text-muted hover:text-ink'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* Group Filter */}
            {!crossGroup && <div className="flex gap-1 rounded-board border border-line bg-void p-1">
              {(
                [
                  { id: 'ALL', label: '全组' },
                  { id: 'Alpha', label: 'Alpha' },
                  { id: 'Omega', label: 'Omega' },
                ] as const
              ).map((g) => (
                <button
                  key={g.id}
                  type="button"
                  aria-pressed={groupFilter === g.id}
                  onClick={() => setGroupFilter(g.id)}
                  className={`rounded px-2 py-1 text-[11px] font-bold transition ${
                    groupFilter === g.id
                      ? 'bg-white/15 text-ink'
                      : 'text-muted hover:text-ink'
                  }`}
                >
                  {g.label}
                </button>
              ))}
            </div>}

            {/* Week Filter */}
            <div className="flex gap-1 rounded-board border border-line bg-void p-1">
              <button
                type="button"
                aria-pressed={weekFilter === 'ALL'}
                onClick={() => setWeekFilter('ALL')}
                className={`rounded px-2 py-1 text-[11px] font-bold transition ${
                  weekFilter === 'ALL'
                    ? 'bg-good/20 text-good'
                    : 'text-muted hover:text-ink'
                }`}
              >
                全周
              </button>
              {weeks.map((wk) => (
                <button
                  key={wk}
                  type="button"
                  aria-pressed={weekFilter === wk}
                  onClick={() => setWeekFilter(wk)}
                  className={`rounded px-2 py-1 font-mono text-[11px] font-bold transition ${
                    weekFilter === wk
                      ? 'bg-good/20 text-good'
                      : 'text-muted hover:text-ink'
                  }`}
                >
                  W{wk}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="grid max-h-[560px] grid-cols-1 gap-3 overflow-y-auto pr-1 md:grid-cols-2">
          {visibleMatches.map((match) => {
            const teamA = match.teamAId ? teams[match.teamAId] : undefined;
            const teamB = match.teamBId ? teams[match.teamBId] : undefined;
            if (!teamA || !teamB) return null;

            const regionMeta = match.region ? REGIONS_BY_ID[match.region] : undefined;
            const isUserInvolved =
              teamA.id === userTeamId || teamB.id === userTeamId;
            const isNextUser = !activeMatchId && nextUserMatch?.id === match.id;
            const isActiveLive = activeMatchId === match.id;

            return (
              <div
                key={match.id}
                className={`rounded-board border p-3 transition ${
                  isActiveLive
                    ? 'border-good bg-raised ring-1 ring-good/40'
                    : isNextUser
                      ? 'border-key bg-panel'
                      : isUserInvolved
                        ? 'border-key/45 bg-raised'
                        : 'border-line bg-black/25'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold uppercase">
                    {regionMeta && (
                      <span
                        className="rounded px-1.5 py-0.5"
                        style={{
                          backgroundColor: `${regionMeta.themeColor}22`,
                          color: regionMeta.themeColor,
                        }}
                      >
                        {regionMeta.shortName}
                      </span>
                    )}
                    {match.group && (
                      <span
                        className={`rounded px-1.5 py-0.5 font-mono ${
                          match.group === 'Alpha'
                            ? 'bg-good/12 text-good'
                            : 'bg-warn/12 text-warn'
                        }`}
                      >
                        {match.group}
                      </span>
                    )}
                    <span className="text-muted">第 {match.round} 周</span>
                    <span className="text-muted">· BO{match.bestOf}</span>
                    {isNextUser && (
                      <span className="rounded bg-key px-1.5 py-0.5 text-[11px] text-void">
                        我队下一战
                      </span>
                    )}
                    {isActiveLive && (
                      <span className="rounded bg-good px-1.5 py-0.5 text-[11px] text-void">
                        本场
                      </span>
                    )}
                  </div>

                  {match.status === 'COMPLETED' ? (
                    <MatchReportButton match={match} />
                  ) : readOnly ? (
                    <span className="text-[11px] text-muted">{isActiveLive ? '未结算' : '待赛'}</span>
                  ) : (
                    <div className="flex items-center gap-1.5">
                      {onWatchMatch && (
                        <button
                          type="button"
                          onClick={() => onWatchMatch(match)}
                          data-testid={
                            isActiveLive
                              ? `resume-match-btn-${match.id}`
                              : `watch-match-btn-${match.id}`
                          }
                          className="inline-flex items-center gap-1 rounded bg-good px-2 py-1 text-[11px] font-black text-void hover:brightness-110"
                        >
                          <Radio className="h-3 w-3" />
                          <span>{isActiveLive ? '返回观赛' : '观赛'}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setManualMatch(match)}
                        className="inline-flex items-center gap-1 rounded border border-rule bg-raised px-2 py-1 text-[11px] text-copy hover:bg-hover"
                      >
                        <Edit3 className="h-3 w-3" />
                        <span>录入</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => simulateMatch(match.id)}
                        className="inline-flex items-center gap-1 rounded bg-good/20 px-2.5 py-1 text-[11px] font-bold text-good hover:bg-good/30"
                      >
                        <Play className="h-3 w-3 fill-current" />
                        <span>模拟</span>
                      </button>
                    </div>
                  )}
                </div>

                {/* Teams Scoreline */}
                <div className="mt-2.5 grid grid-cols-11 items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onInspectTeam(teamA)}
                    className="col-span-4 flex items-center gap-2 text-left hover:opacity-85"
                  >
                    <TeamBadge team={teamA} size="sm" />
                    <span
                      className={`wrap-anywhere text-sm font-black ${
                        match.winnerId === teamA.id ? 'text-ink' : 'text-copy'
                      }`}
                    >
                      {teamA.shortName}
                    </span>
                  </button>

                  <div className="col-span-3 text-center font-mono text-base font-black tabular-nums">
                    {match.status === 'COMPLETED' ? (
                      <span className="rounded bg-black/45 px-2.5 py-1 text-ink">
                        {match.teamAMapsWon} : {match.teamBMapsWon}
                      </span>
                    ) : (
                      <span className="text-xs font-bold text-muted">VS</span>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => onInspectTeam(teamB)}
                    className="col-span-4 flex items-center justify-end gap-2 text-right hover:opacity-85"
                  >
                    <span
                      className={`wrap-anywhere text-sm font-black ${
                        match.winnerId === teamB.id ? 'text-ink' : 'text-copy'
                      }`}
                    >
                      {teamB.shortName}
                    </span>
                    <TeamBadge team={teamB} size="sm" />
                  </button>
                </div>

                {/* Map Breakdown */}
                {match.mapResults.length > 0 && (
                  <div className="mt-2.5 flex flex-wrap gap-1.5 border-t border-white/5 pt-2">
                    {match.historicalMapPoolId === null && <span className="text-[11px] text-warn">图池待核 · 比分</span>}
                    {match.historicalMapPoolId === undefined && match.id.startsWith('hist-') &&
                      <span className="text-[11px] text-warn">旧档赛果 · 图池版本未记录</span>}
                    {match.mapResults.map((mr, i) => (
                      <span
                        key={`${match.id}-m${i}`}
                        className="rounded bg-black/35 px-2 py-0.5 font-mono text-[11px] text-copy tabular-nums"
                      >
                        {match.historicalMapPoolId === null ? `图 ${i + 1}` : MAPS_BY_ID[mr.mapId].nameZh} {mr.teamAScore}-{mr.teamBScore}
                      </span>
                    ))}
                    <SavedCoachReview match={match} teamA={teamA} teamB={teamB} />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {manualMatch &&
        manualMatch.teamAId &&
        manualMatch.teamBId &&
        teams[manualMatch.teamAId] &&
        teams[manualMatch.teamBId] && (
          <ManualResultModal
            match={manualMatch}
            teamA={teams[manualMatch.teamAId]!}
            teamB={teams[manualMatch.teamBId]!}
            onClose={() => setManualMatch(null)}
            onSubmit={(records) => recordManualMatchResult(manualMatch.id, records)}
          />
        )}
    </div>
  );
}
