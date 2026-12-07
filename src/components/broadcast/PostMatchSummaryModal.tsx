import { Award, CheckCircle2, RotateCcw, Trophy } from 'lucide-react';
import { AGENTS_BY_ID, MAPS_BY_ID } from '../../data';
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
  onConfirmAndReturn,
  onRematch,
}: PostMatchSummaryModalProps) {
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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-md">
      <div className="max-h-[90vh] w-full max-w-4xl overflow-y-auto rounded-2xl border border-white/15 bg-[#0D131D] p-5 shadow-2xl sm:p-6">
        {/* Series Winner Banner */}
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-amber-400/40 bg-gradient-to-r from-[#1E1418] via-[#131924] to-[#0E1E22] p-4">
          <div className="flex items-center gap-4">
            <TeamBadge team={winnerTeam} size="lg" />
            <div>
              <div className="flex items-center gap-1.5 font-mono text-[11px] font-black tracking-widest text-amber-300 uppercase">
                <Trophy className="h-3.5 w-3.5" />
                <span>BO{bo3.bestOf} SERIES COMPLETE</span>
              </div>
              <h2 className="mt-0.5 text-2xl font-black text-white">
                {winnerTeam.name} 赢得本场系列赛！
              </h2>
              <div className="mt-1 font-mono text-sm font-bold text-[#00E5CC]">
                {teamA.shortName} {bo3.teamAMapsWon} : {bo3.teamBMapsWon} {teamB.shortName}
              </div>
            </div>
          </div>

          {mvp && (
            <div className="rounded-xl border border-amber-400/40 bg-amber-400/10 px-4 py-2.5 text-right">
              <div className="flex items-center justify-end gap-1 font-mono text-[10px] font-black text-amber-300 uppercase">
                <Award className="h-3.5 w-3.5" />
                <span>SERIES MVP</span>
              </div>
              <div className="mt-0.5 text-lg font-black text-white">{mvp.handle}</div>
              <div className="font-mono text-xs text-slate-300">
                {mvp.kills}/{mvp.deaths}/{mvp.assists} · ADR{' '}
                {Math.round(mvp.damageDealt / Math.max(1, mvp.roundsPlayed))}
              </div>
            </div>
          )}
        </div>

        {/* Map Breakdown */}
        <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          {mapScoreRecords.map((rec, idx) => {
            const mapMeta = MAPS_BY_ID[rec.mapId];
            const mapWinner = rec.winnerId === teamA.id ? teamA : teamB;
            return (
              <div
                key={`sum-map-${idx}`}
                className="flex items-center justify-between rounded-xl border border-white/10 bg-black/35 px-3.5 py-2.5"
              >
                <div>
                  <div className="font-mono text-[10px] text-slate-400">
                    MAP {idx + 1} · {mapMeta.sideBiasLabel ?? ''}
                  </div>
                  <div className="text-sm font-black text-white">{mapMeta.nameZh}</div>
                  {rec.half1Score && rec.half2Score && (
                    <div className="mt-0.5 font-mono text-[10px] text-slate-400">
                      半场 {rec.half1Score.teamA}-{rec.half1Score.teamB} / {rec.half2Score.teamA}-{rec.half2Score.teamB}
                      {rec.overtimeScore
                        ? ` · OT ${rec.overtimeScore.teamA}-${rec.overtimeScore.teamB}`
                        : ''}
                    </div>
                  )}
                </div>
                <div className="text-right">
                  <div className="font-mono text-base font-black text-white tabular-nums">
                    {rec.teamAScore} : {rec.teamBScore}
                  </div>
                  <div className="text-[10px] font-bold text-[#00E5CC]">
                    {mapWinner.shortName} 胜
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Full 10-Player Box Score */}
        <div className="mt-5 overflow-x-auto rounded-xl border border-white/10 bg-black/30">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-white/10 font-mono text-[10px] text-slate-400 uppercase">
                <th className="px-3 py-2.5">选手</th>
                <th className="px-3 py-2.5">战队</th>
                <th className="px-3 py-2.5">特工</th>
                <th className="px-3 py-2.5 text-center">K / D / A</th>
                <th className="px-3 py-2.5 text-center">K/D</th>
                <th className="px-3 py-2.5 text-center">ADR</th>
                <th className="px-3 py-2.5 text-center">首杀</th>
                <th className="px-3 py-2.5 text-center">残局</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {rankedPlayers.map((p) => {
                const team = p.teamSide === 'A' ? teamA : teamB;
                const agent = AGENTS_BY_ID[p.agentId];
                const kd = (p.kills / Math.max(1, p.deaths)).toFixed(2);
                const adr = Math.round(p.damageDealt / Math.max(1, p.roundsPlayed));
                const isMvp = mvp?.playerId === p.playerId;

                return (
                  <tr
                    key={p.playerId}
                    className={isMvp ? 'bg-amber-400/8' : 'hover:bg-white/5'}
                  >
                    <td className="px-3 py-2 font-black text-white">
                      {p.handle}
                      {isMvp && (
                        <span className="ml-1.5 rounded bg-amber-400 px-1 py-0.5 font-mono text-[9px] text-[#080C12]">
                          MVP
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2 font-mono text-[11px] text-slate-300">
                      {team.shortName}
                    </td>
                    <td className="px-3 py-2 text-slate-300">
                      {agent?.nameZh ?? p.agentId}
                    </td>
                    <td className="px-3 py-2 text-center font-mono font-bold text-white tabular-nums">
                      {p.kills} / {p.deaths} / {p.assists}
                    </td>
                    <td className="px-3 py-2 text-center font-mono text-[#00E5CC] tabular-nums">
                      {kd}
                    </td>
                    <td className="px-3 py-2 text-center font-mono text-amber-300 tabular-nums">
                      {adr}
                    </td>
                    <td className="px-3 py-2 text-center font-mono text-slate-200 tabular-nums">
                      {p.firstKills}
                    </td>
                    <td className="px-3 py-2 text-center font-mono text-rose-300 tabular-nums">
                      {p.clutchesWon}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Locker Room Dynamics */}
        <LockerRoomPanel
          matchId={bo3.seriesId ?? ''}
          teamA={teamA}
          teamB={teamB}
          bo3={bo3}
          mapScoreRecords={mapScoreRecords}
          seriesTotals={seriesTotals}
          isCareerMatch={isCareerMatch}
        />

        {/* Footer Actions */}
        <div className="mt-5 flex flex-wrap items-center justify-end gap-3">
          {onRematch && (
            <button
              type="button"
              onClick={onRematch}
              className="flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-4 py-2.5 text-xs font-bold text-slate-200 hover:bg-white/10"
            >
              <RotateCcw className="h-4 w-4" />
              <span>再战一场</span>
            </button>
          )}
          <button
            type="button"
            onClick={onConfirmAndReturn}
            className="flex items-center gap-2 rounded-xl bg-[#00E5CC] px-5 py-2.5 text-xs font-black text-[#080C12] shadow-lg transition hover:brightness-110"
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
