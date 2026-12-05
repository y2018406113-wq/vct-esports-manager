import { useState } from 'react';
import {
  CheckCircle2,
  Edit3,
  FastForward,
  Play,
  SkipForward,
  Trophy,
} from 'lucide-react';
import { MAPS_BY_ID, MAP_IDS, REGIONS, REGIONS_BY_ID } from '../../data';
import { useCareerStore } from '../../store';
import type { MapId, MapScoreRecord, RegionId, ScheduleMatch, Team } from '../../types';
import { TeamBadge } from './TeamBadge';

interface RegularSeasonPanelProps {
  onInspectTeam: (team: Team) => void;
  onGoToPlayoffs: () => void;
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
  onSubmit: (mapResults: MapScoreRecord[]) => void;
}) {
  const [map1, setMap1] = useState<MapId>('ascent');
  const [map2, setMap2] = useState<MapId>('bind');
  const [score1A, setScore1A] = useState(13);
  const [score1B, setScore1B] = useState(8);
  const [score2A, setScore2A] = useState(13);
  const [score2B, setScore2B] = useState(10);
  const [includeMap3, setIncludeMap3] = useState(false);
  const [map3, setMap3] = useState<MapId>('lotus');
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
      onSubmit(records);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '录入格式无效');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-xl border border-white/15 bg-[#0E141D] p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 className="text-base font-black text-white">
          手动录入比赛结果 ({teamA.shortName} vs {teamB.shortName})
        </h3>
        <p className="mt-1 text-xs text-slate-400">
          BO{match.bestOf} 赛制 · 至少需要一方赢下 {Math.ceil(match.bestOf / 2)} 张地图
        </p>

        <div className="mt-4 space-y-3">
          {/* Map 1 */}
          <div className="grid grid-cols-12 items-center gap-2 rounded border border-white/10 bg-black/30 p-2.5 text-xs">
            <select
              value={map1}
              onChange={(e) => setMap1(e.target.value as MapId)}
              className="col-span-4 rounded border border-white/15 bg-[#121A24] px-2 py-1 text-white"
            >
              {MAP_IDS.map((m) => (
                <option key={m} value={m}>
                  {MAPS_BY_ID[m].nameZh}
                </option>
              ))}
            </select>
            <div className="col-span-3 text-right font-bold text-slate-200">
              {teamA.shortName}
            </div>
            <input
              type="number"
              min={0}
              max={20}
              value={score1A}
              onChange={(e) => setScore1A(Number(e.target.value))}
              className="col-span-2 rounded border border-white/15 bg-[#121A24] px-2 py-1 text-center font-mono text-white"
            />
            <input
              type="number"
              min={0}
              max={20}
              value={score1B}
              onChange={(e) => setScore1B(Number(e.target.value))}
              className="col-span-2 rounded border border-white/15 bg-[#121A24] px-2 py-1 text-center font-mono text-white"
            />
            <div className="col-span-1 font-bold text-slate-200">{teamB.shortName}</div>
          </div>

          {/* Map 2 */}
          <div className="grid grid-cols-12 items-center gap-2 rounded border border-white/10 bg-black/30 p-2.5 text-xs">
            <select
              value={map2}
              onChange={(e) => setMap2(e.target.value as MapId)}
              className="col-span-4 rounded border border-white/15 bg-[#121A24] px-2 py-1 text-white"
            >
              {MAP_IDS.map((m) => (
                <option key={m} value={m}>
                  {MAPS_BY_ID[m].nameZh}
                </option>
              ))}
            </select>
            <div className="col-span-3 text-right font-bold text-slate-200">
              {teamA.shortName}
            </div>
            <input
              type="number"
              min={0}
              max={20}
              value={score2A}
              onChange={(e) => setScore2A(Number(e.target.value))}
              className="col-span-2 rounded border border-white/15 bg-[#121A24] px-2 py-1 text-center font-mono text-white"
            />
            <input
              type="number"
              min={0}
              max={20}
              value={score2B}
              onChange={(e) => setScore2B(Number(e.target.value))}
              className="col-span-2 rounded border border-white/15 bg-[#121A24] px-2 py-1 text-center font-mono text-white"
            />
            <div className="col-span-1 font-bold text-slate-200">{teamB.shortName}</div>
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-300">
            <input
              type="checkbox"
              checked={includeMap3}
              onChange={(e) => setIncludeMap3(e.target.checked)}
              className="accent-[#FF4655]"
            />
            <span>打满 3 图（添加决胜图 Map 3）</span>
          </label>

          {includeMap3 && (
            <div className="grid grid-cols-12 items-center gap-2 rounded border border-white/10 bg-black/30 p-2.5 text-xs">
              <select
                value={map3}
                onChange={(e) => setMap3(e.target.value as MapId)}
                className="col-span-4 rounded border border-white/15 bg-[#121A24] px-2 py-1 text-white"
              >
                {MAP_IDS.map((m) => (
                  <option key={m} value={m}>
                    {MAPS_BY_ID[m].nameZh}
                  </option>
                ))}
              </select>
              <div className="col-span-3 text-right font-bold text-slate-200">
                {teamA.shortName}
              </div>
              <input
                type="number"
                min={0}
                max={20}
                value={score3A}
                onChange={(e) => setScore3A(Number(e.target.value))}
                className="col-span-2 rounded border border-white/15 bg-[#121A24] px-2 py-1 text-center font-mono text-white"
              />
              <input
                type="number"
                min={0}
                max={20}
                value={score3B}
                onChange={(e) => setScore3B(Number(e.target.value))}
                className="col-span-2 rounded border border-white/15 bg-[#121A24] px-2 py-1 text-center font-mono text-white"
              />
              <div className="col-span-1 font-bold text-slate-200">
                {teamB.shortName}
              </div>
            </div>
          )}

          {error && <p className="text-xs font-semibold text-rose-400">{error}</p>}
        </div>

        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-white/15 px-3 py-1.5 text-xs text-slate-300 hover:bg-white/5"
          >
            取消
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="rounded-lg bg-[#FF4655] px-4 py-1.5 text-xs font-bold text-white hover:bg-[#ff5c69]"
          >
            确认录入
          </button>
        </div>
      </div>
    </div>
  );
}

export function RegularSeasonPanel({
  onInspectTeam,
  onGoToPlayoffs,
}: RegularSeasonPanelProps) {
  const userTeamId = useCareerStore((s) => s.userTeamId);
  const teams = useCareerStore((s) => s.teams);
  const regularSchedule = useCareerStore((s) => s.regularSchedule);
  const currentWeek = useCareerStore((s) => s.currentWeek);
  const getRegionStandings = useCareerStore((s) => s.getRegionStandings);
  const simulateMatch = useCareerStore((s) => s.simulateMatch);
  const simulateNextRegularMatch = useCareerStore((s) => s.simulateNextRegularMatch);
  const simulateRegularRound = useCareerStore((s) => s.simulateRegularRound);
  const simulateAllRegularSeason = useCareerStore((s) => s.simulateAllRegularSeason);
  const recordManualMatchResult = useCareerStore((s) => s.recordManualMatchResult);

  const userRegion: RegionId =
    (userTeamId && teams[userTeamId]?.region) || 'CN';
  const [activeRegion, setActiveRegion] = useState<RegionId>(userRegion);
  const [scheduleScope, setScheduleScope] = useState<'REGION' | 'ALL' | 'USER'>('REGION');
  const [manualMatch, setManualMatch] = useState<ScheduleMatch | null>(null);

  const standings = getRegionStandings(activeRegion);
  const completedCount = regularSchedule.filter((m) => m.status === 'COMPLETED').length;
  const totalCount = regularSchedule.length;
  const allRegularDone = totalCount > 0 && completedCount === totalCount;

  const visibleMatches = regularSchedule.filter((match) => {
    if (scheduleScope === 'REGION') return match.region === activeRegion;
    if (scheduleScope === 'USER') {
      return match.teamAId === userTeamId || match.teamBId === userTeamId;
    }
    return true;
  });

  return (
    <div className="space-y-6">
      {/* Control Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-white/10 bg-[#10161F] p-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold tracking-wider text-slate-400 uppercase">
              2026 常规赛赛程进度
            </span>
            <span className="rounded bg-white/10 px-2 py-0.5 font-mono text-xs font-bold text-[#00E5CC] tabular-nums">
              {completedCount} / {totalCount} 场已完成
            </span>
          </div>
          <div className="h-1.5 w-64 overflow-hidden rounded-full bg-white/10">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#FF4655] to-[#00E5CC] transition-all"
              style={{
                width: totalCount > 0 ? `${(completedCount / totalCount) * 100}%` : '0%',
              }}
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!allRegularDone ? (
            <>
              <button
                type="button"
                onClick={() => simulateNextRegularMatch()}
                className="flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3.5 py-2 text-xs font-bold text-slate-100 transition hover:bg-white/10"
              >
                <Play className="h-3.5 w-3.5 text-[#00E5CC]" />
                <span>模拟下一场</span>
              </button>
              <button
                type="button"
                onClick={() => simulateRegularRound(currentWeek)}
                className="flex items-center gap-1.5 rounded-lg border border-[#00E5CC]/40 bg-[#00E5CC]/15 px-3.5 py-2 text-xs font-bold text-[#00E5CC] transition hover:bg-[#00E5CC]/25"
              >
                <SkipForward className="h-3.5 w-3.5" />
                <span>模拟第 {currentWeek} 轮</span>
              </button>
              <button
                type="button"
                onClick={() => simulateAllRegularSeason()}
                className="flex items-center gap-1.5 rounded-lg bg-[#FF4655] px-4 py-2 text-xs font-black text-white shadow shadow-[#FF4655]/25 transition hover:bg-[#ff5c69]"
              >
                <FastForward className="h-3.5 w-3.5" />
                <span>一键完赛常规赛</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={onGoToPlayoffs}
              className="flex items-center gap-2 rounded-lg bg-gradient-to-r from-[#FF4655] to-amber-500 px-4 py-2 text-xs font-black text-white shadow-lg transition hover:brightness-110"
            >
              <Trophy className="h-4 w-4" />
              <span>常规赛已完赛 · 进入 8 强世界赛对阵图</span>
            </button>
          )}
        </div>
      </div>

      {/* Region Tabs */}
      <div className="flex flex-wrap gap-2">
        {REGIONS.map((region) => {
          const active = activeRegion === region.id;
          return (
            <button
              key={region.id}
              type="button"
              onClick={() => setActiveRegion(region.id)}
              className={`flex items-center gap-2 rounded-lg border px-4 py-2 text-xs font-bold uppercase transition ${
                active
                  ? 'bg-white/10 text-white'
                  : 'border-white/10 bg-[#10161F] text-slate-400 hover:text-white'
              }`}
              style={active ? { borderColor: region.themeColor } : undefined}
            >
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: region.themeColor }}
              />
              <span>{region.nameZh}</span>
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Standings Table */}
        <section className="rounded-xl border border-white/10 bg-[#10161F] p-4 lg:col-span-5">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-black text-white">
                {REGIONS_BY_ID[activeRegion].nameZh} 积分榜
              </h3>
              <p className="text-[11px] text-slate-400">
                排序规则：胜场 → 净胜图 → 净胜小分（前 2 名晋级世界赛）
              </p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-white/10 text-[10px] tracking-wider text-slate-400 uppercase">
                  <th className="py-2 pr-2">#</th>
                  <th className="py-2">战队</th>
                  <th className="py-2 text-center">战绩</th>
                  <th className="py-2 text-center">净胜图</th>
                  <th className="py-2 text-right">小分差</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {standings.map((row) => {
                  const team = teams[row.teamId];
                  if (!team) return null;
                  const isUser = team.id === userTeamId;

                  return (
                    <tr
                      key={row.teamId}
                      onClick={() => onInspectTeam(team)}
                      className={`cursor-pointer transition hover:bg-white/5 ${
                        isUser ? 'bg-[#FF4655]/10' : ''
                      }`}
                    >
                      <td className="py-3 pr-2">
                        <span
                          className={`inline-flex h-6 w-6 items-center justify-center rounded font-mono text-xs font-black ${
                            row.qualified
                              ? 'bg-[#00E5CC]/20 text-[#00E5CC]'
                              : 'bg-white/5 text-slate-400'
                          }`}
                        >
                          {row.rank}
                        </span>
                      </td>
                      <td className="py-3">
                        <div className="flex items-center gap-2.5">
                          <TeamBadge team={team} size="sm" />
                          <div>
                            <div className="flex items-center gap-1.5 font-bold text-white">
                              <span>{team.shortName}</span>
                              {isUser && (
                                <span className="rounded bg-[#FF4655] px-1 py-0.5 text-[9px] text-white">
                                  YOU
                                </span>
                              )}
                            </div>
                            <div className="text-[10px] text-slate-400">
                              {row.qualified ? '世界赛晋级区' : '常规赛区'}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 text-center font-mono font-bold text-white tabular-nums">
                        {row.wins}W - {row.losses}L
                      </td>
                      <td
                        className={`py-3 text-center font-mono font-semibold tabular-nums ${
                          row.mapDiff > 0
                            ? 'text-[#00E5CC]'
                            : row.mapDiff < 0
                              ? 'text-rose-400'
                              : 'text-slate-400'
                        }`}
                      >
                        {row.mapDiff > 0 ? `+${row.mapDiff}` : row.mapDiff}
                      </td>
                      <td
                        className={`py-3 text-right font-mono font-semibold tabular-nums ${
                          row.roundDiff > 0
                            ? 'text-emerald-400'
                            : row.roundDiff < 0
                              ? 'text-rose-400'
                              : 'text-slate-400'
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

        {/* Schedule List */}
        <section className="rounded-xl border border-white/10 bg-[#10161F] p-4 lg:col-span-7">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-black text-white">赛区赛程对阵表 (BO3)</h3>
            <div className="flex gap-1.5">
              {(
                [
                  { id: 'REGION', label: '当前赛区' },
                  { id: 'USER', label: '仅看我队' },
                  { id: 'ALL', label: '全部 24 场' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setScheduleScope(tab.id)}
                  className={`rounded px-2.5 py-1 text-[11px] font-bold transition ${
                    scheduleScope === tab.id
                      ? 'bg-[#FF4655] text-white'
                      : 'bg-white/5 text-slate-400 hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="max-h-[540px] space-y-2.5 overflow-y-auto pr-1">
            {visibleMatches.map((match) => {
              const teamA = match.teamAId ? teams[match.teamAId] : undefined;
              const teamB = match.teamBId ? teams[match.teamBId] : undefined;
              if (!teamA || !teamB) return null;

              const regionMeta = match.region ? REGIONS_BY_ID[match.region] : undefined;
              const isUserInvolved =
                teamA.id === userTeamId || teamB.id === userTeamId;

              return (
                <div
                  key={match.id}
                  className={`rounded-lg border p-3 transition ${
                    isUserInvolved
                      ? 'border-[#FF4655]/50 bg-[#171E2A]'
                      : 'border-white/10 bg-black/25'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2 text-[10px] font-bold uppercase">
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
                      <span className="text-slate-400">第 {match.round} 轮</span>
                      <span className="text-slate-500">· BO{match.bestOf}</span>
                    </div>

                    {match.status === 'COMPLETED' ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#00E5CC]">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>已完赛</span>
                      </span>
                    ) : (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setManualMatch(match)}
                          className="inline-flex items-center gap-1 rounded border border-white/15 bg-white/5 px-2 py-1 text-[11px] text-slate-300 hover:bg-white/10"
                        >
                          <Edit3 className="h-3 w-3" />
                          <span>录入</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => simulateMatch(match.id)}
                          className="inline-flex items-center gap-1 rounded bg-[#00E5CC]/20 px-2.5 py-1 text-[11px] font-bold text-[#00E5CC] hover:bg-[#00E5CC]/30"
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
                        className={`truncate text-sm font-black ${
                          match.winnerId === teamA.id ? 'text-white' : 'text-slate-300'
                        }`}
                      >
                        {teamA.shortName}
                      </span>
                    </button>

                    <div className="col-span-3 text-center font-mono text-base font-black tabular-nums">
                      {match.status === 'COMPLETED' ? (
                        <span className="rounded bg-black/45 px-2.5 py-1 text-white">
                          {match.teamAMapsWon} : {match.teamBMapsWon}
                        </span>
                      ) : (
                        <span className="text-xs font-bold text-slate-500">VS</span>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => onInspectTeam(teamB)}
                      className="col-span-4 flex items-center justify-end gap-2 text-right hover:opacity-85"
                    >
                      <span
                        className={`truncate text-sm font-black ${
                          match.winnerId === teamB.id ? 'text-white' : 'text-slate-300'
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
                      {match.mapResults.map((mr, i) => (
                        <span
                          key={`${match.id}-m${i}`}
                          className="rounded bg-black/35 px-2 py-0.5 font-mono text-[10px] text-slate-300 tabular-nums"
                        >
                          {MAPS_BY_ID[mr.mapId].nameZh} {mr.teamAScore}-{mr.teamBScore}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      </div>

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
