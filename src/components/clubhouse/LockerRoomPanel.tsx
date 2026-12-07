import { useMemo } from 'react';
import { Users } from 'lucide-react';
import type { Bo3ProgressState, MapScoreRecord, Team } from '../../types';
import type { SeriesPlayerTotals } from '../../engine';
import {
  findMatchById,
  isPlayoffOrInternationalMatch,
  useCareerStore,
} from '../../store';
import {
  applyMoraleAfterMatch,
  pickTopLockerRoomChanges,
  type MoraleMatchPerformance,
  type MoraleRosterMember,
} from '../../store/moraleSystem';

interface LockerRoomPanelProps {
  matchId: string;
  teamA: Team;
  teamB: Team;
  bo3: Bo3ProgressState;
  mapScoreRecords: MapScoreRecord[];
  seriesTotals: SeriesPlayerTotals[];
  isCareerMatch: boolean;
}

function buildRoster(team: Team): MoraleRosterMember[] {
  return team.roster.map((player) => ({
    id: player.id,
    handle: player.handle,
    rating: player.rating,
    traits: player.traits ?? [],
  }));
}

/**
 * 赛后总结中的「更衣室动态」。
 *
 * 展示的是本场结算的**预览**：使用与生涯 store 落账完全相同的纯函数
 * applyMoraleAfterMatch 计算，因此与确认赛果后的实际变化一致。
 */
export function LockerRoomPanel({
  matchId,
  teamA,
  teamB,
  bo3,
  mapScoreRecords,
  seriesTotals,
  isCareerMatch,
}: LockerRoomPanelProps) {
  const userTeamId = useCareerStore((s) => s.userTeamId);
  const clubhouse = useCareerStore((s) => s.clubhouse);
  const careerTeams = useCareerStore((s) => s.teams);

  const topChanges = useMemo(() => {
    if (!isCareerMatch || !userTeamId) return [];
    if (teamA.id !== userTeamId && teamB.id !== userTeamId) return [];

    const team = careerTeams[userTeamId];
    if (!team) return [];

    const state = useCareerStore.getState();
    const scheduleMatch = matchId ? findMatchById(state, matchId) : null;
    const winnerId =
      bo3.teamAMapsWon >= bo3.teamBMapsWon ? teamA.id : teamB.id;

    const performances: MoraleMatchPerformance[] = seriesTotals.map((row) => ({
      playerId: row.playerId,
      kills: row.kills,
      deaths: row.deaths,
    }));

    const rounds = mapScoreRecords.reduce(
      (sum, rec) => sum + (rec.teamAScore ?? 0) + (rec.teamBScore ?? 0),
      0,
    );

    const { report } = applyMoraleAfterMatch(clubhouse, {
      matchId: matchId || 'preview',
      teamId: userTeamId,
      roster: buildRoster(team),
      playedPlayerIds: team.roster.map((p) => p.id),
      won: winnerId === userTeamId,
      isPlayoffOrInternational: scheduleMatch
        ? isPlayoffOrInternationalMatch(scheduleMatch)
        : false,
      wentToDecider: mapScoreRecords.length >= bo3.bestOf,
      hadOvertime: mapScoreRecords.some((rec) => Boolean(rec.overtimeScore)),
      rounds,
      performances,
    });

    return pickTopLockerRoomChanges(report, 3);
  }, [
    isCareerMatch,
    userTeamId,
    teamA,
    teamB,
    careerTeams,
    clubhouse,
    matchId,
    bo3,
    mapScoreRecords,
    seriesTotals,
  ]);

  if (topChanges.length === 0) return null;

  return (
    <div className="mt-5 rounded-xl border border-white/10 bg-black/30 p-4">
      <div className="mb-2.5 flex items-center gap-2 text-xs font-bold tracking-wider text-slate-300 uppercase">
        <Users className="h-4 w-4 text-[#00E5CC]" />
        <span>更衣室动态</span>
      </div>
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
        {topChanges.map((change) => {
          const positive = change.moraleDelta + change.formDelta >= 0;
          return (
            <div
              key={change.playerId}
              className={`rounded-lg border px-3 py-2.5 ${
                positive
                  ? 'border-emerald-400/30 bg-emerald-500/10'
                  : 'border-rose-400/30 bg-rose-500/10'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-black text-white">{change.handle}</span>
                <span
                  className={`font-mono text-[11px] font-bold tabular-nums ${
                    positive ? 'text-emerald-300' : 'text-rose-300'
                  }`}
                >
                  士气 {change.moraleDelta > 0 ? '+' : ''}
                  {change.moraleDelta} · 状态 {change.formDelta > 0 ? '+' : ''}
                  {change.formDelta}
                </span>
              </div>
              <ul className="mt-1.5 space-y-0.5 text-[11px] leading-snug text-slate-300">
                {change.reasons.map((reason, idx) => (
                  <li key={`${change.playerId}-reason-${idx}`}>· {reason}</li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>
    </div>
  );
}
