import type { BPVetoSessionState } from '../../engine/BPEngine';
import type { MapId, ScheduleMatch, Team } from '../../types';

// Display precision only. Keep the actual team and veto engine inputs intact.
export function bpRating(value: number) {
  return Math.round(value * 10) / 10;
}

export function simulationMastery(team: Team, map: MapId) {
  const value = team.mapMastery[map];
  return typeof value === 'number' && Number.isFinite(value) ? bpRating(value) : undefined;
}

// 只用本档同阶段、前轮已完成的赛果。历史资料库是年度汇总，不能代替当时的情报。
export function previousRecord(
  games: ScheduleMatch[], fixture: ScheduleMatch | undefined, teamId: string, map: MapId,
) {
  const results = games.filter(game =>
    fixture && game.id !== fixture.id && game.stage === fixture.stage &&
    game.tournamentId === fixture.tournamentId && game.round < fixture.round &&
    game.status === 'COMPLETED' && game.historicalMapPoolId !== null &&
    (!game.id.startsWith('hist-') || game.historicalMapPoolId !== undefined) &&
    (game.teamAId === teamId || game.teamBId === teamId),
  ).flatMap(game => game.mapResults.filter(r =>
    r.mapId === map && (r.winnerId === game.teamAId || r.winnerId === game.teamBId),
  ));
  if (!results.length) return '暂无记录';
  const wins = results.filter(r => r.winnerId === teamId).length;
  return `${wins}胜${results.length - wins}负${results.length < 5 ? ' · 小样本' : ''}`;
}

export function scoutVeto(veto: BPVetoSessionState) {
  const step = veto.steps[veto.currentStepIndex];
  if (veto.completed || !step || step.actor !== veto.userSide || step.kind === 'SIDE') return;
  const banning = step.kind === 'BAN' || step.kind === 'DECIDER_BAN';
  const candidates = step.kind.startsWith('DECIDER') ? veto.deciderPool : veto.availableMaps;
  const us = veto.userSide === 'A' ? veto.teamA : veto.teamB;
  const them = veto.userSide === 'A' ? veto.teamB : veto.teamA;
  const rows = candidates.flatMap(id => {
    const ours = simulationMastery(us, id);
    const theirs = simulationMastery(them, id);
    return ours === undefined || theirs === undefined ? [] : [{ id, ours, theirs, gap: bpRating(ours - theirs) }];
  });
  const sorted = rows.sort((a, b) => banning
    ? a.gap - b.gap || b.theirs - a.theirs
    : b.gap - a.gap || b.ours - a.ours);
  const best = sorted[0];
  if (!best) return;
  const alternative = sorted.slice(1).sort((a, b) => banning ? b.theirs - a.theirs : b.ours - a.ours)[0];
  return { banning, best, alternative, count: rows.length };
}
