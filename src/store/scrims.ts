import type { CareerDifficulty } from '../data/careerDifficulty';
import { recordMapUse, trainedMasteryGain } from './mapMasteryForm';
import { coachSkill } from '../engine/HeadCoach';
import { createSeededRng } from '../engine/SeededRng';
import { parseHistoricalYear } from '../data/eras/historicalSeasons';
import { ALL_MAP_IDS,hasTacticalLayout, MAP_IDS } from '../data/maps';
import type { MapId, ScheduleMatch, ScrimQuotaState, ScrimRecord, Team } from '../types';
import type { ChallengersLeague } from '../types/challengers';
import type { MatchPoolCheck } from './historicalMatchPool';
import { simulateSingleMapScore } from './tournamentEngine';
import type { CareerState } from './useCareerStore';

export interface ScrimPlan {
  seasonYear: CareerState['seasonYear'];
  phase: CareerState['phase'];
  team: Team;
  opponent?: Team;
  fixture: ScheduleMatch;
  partners: Team[];
  maps: readonly MapId[];
  token: string;
}

export interface ScrimRequest {
  token: string;
  partnerId: string;
  mapId: MapId;
  start: 'attack' | 'defense';
}

export type MapTrainingRequest = Omit<ScrimRequest, 'mapId'> & {
  teamId: string;
  mapIds: readonly MapId[];
};

export function trainingGain(team: Team, mapId: MapId, level: CareerDifficulty = 'standard') {
  return trainedMasteryGain(team, mapId, 1+Math.max(0,coachSkill(team,'training')-72)*.012, level);
}

// Only the official result commit calls this, never a report viewer or a restored save.
// Use tenths so repeated results have stable numeric labels and do not draw match RNG.
export function masteryAfterSeries(teams: CareerState['teams'], match: ScheduleMatch, level: CareerDifficulty = 'standard') {
  const { teamAId, teamBId } = match;
  if (match.status !== 'COMPLETED' || match.historicalMapPoolId === null || !teamAId || !teamBId) return teams;
  const gains = [new Map<MapId,number>(),new Map<MapId,number>()] as const;
  const updated = { ...teams };
  for (const { mapId, winnerId, teamAScore, teamBScore } of match.mapResults) {
    if (gains[0].has(mapId) || !hasTacticalLayout(mapId) || teamAScore === teamBScore ||
        winnerId !== (teamAScore > teamBScore ? teamAId : teamBId)) continue;
    for (const [i,id] of [teamAId, teamBId].entries()) {
      const team = teams[id];
      gains[i]!.set(mapId, team ? trainedMasteryGain(team,mapId,id === winnerId ? .2 : .1,level) : 0);
    }
  }
  if (!gains[0].size) return teams;
  for (const [i,id] of [teamAId, teamBId].entries()) {
    if(!teams[id])continue;
    const rivalBans=match.bansBySide?.[i===0?'B':'A'];
    if(Array.isArray(rivalBans))for(const map of rivalBans)
      if(ALL_MAP_IDS.includes(map)&&hasTacticalLayout(map)&&!gains[i]!.has(map))gains[i]!.set(map,0);
    updated[id] = recordMapUse(teams[id]!,gains[i]!,true,level);
  }
  return updated;
}

export function refreshScrimQuota(quota: ScrimQuotaState): ScrimQuotaState {
  return { ...quota, remainingThisWeek: quota.maxPerWeek };
}

export function prepareScrim(
  state: CareerState, fixture?: ScheduleMatch, pool?: MatchPoolCheck, lowerLeague?: ChallengersLeague,
): ScrimPlan | { reason: string } {
  if (state.historical?.dynasty?.offseason) return { reason: '休赛期暂停约练，新赛季开打后恢复。' };
  if (state.phase === 'COMPLETED') return { reason: '本赛季已结束，训练记录可回看。' };
  if (state.activeLiveMatch || state.activeChallengersMatch) return { reason: '有比赛正在进行，结束后再约练。' };
  if (!state.activeSlotId || !state.userTeamId || !fixture) return { reason: '本阶段暂无我队待赛场次，推进赛程后再查看。' };
  if (fixture.mapResults.length || fixture.teamAMapsWon || fixture.teamBMapsWon) return { reason: '本场比赛已开始，暂不能约练。' };

  const year = state.historical?.year ?? null;
  const eligible = (team?: Team) => team && parseHistoricalYear(team.id) === year
    && team.roster?.length === 5 && team.roster.every(player => Number.isFinite(player.rating))
    && team.mapMastery && Number.isFinite(team.attackRating) && Number.isFinite(team.defenseRating);
  const team = state.teams[state.userTeamId];
  if (!team || !eligible(team) || (year && year !== state.seasonYear)) return { reason: '当季首发资料不完整，无法约练。' };
  if (!lowerLeague && parseHistoricalYear(fixture.id) !== year) return { reason: '对阵年份与当前赛季不符，无法约练。' };
  const opponentId = fixture.teamAId === team.id ? fixture.teamBId : fixture.teamAId;
  const opponent = opponentId ? (lowerLeague?.entries[opponentId]?.team ?? state.teams[opponentId]) : undefined;
  if (opponentId && (!eligible(opponent) || opponentId === team.id)) return { reason: '下一场对阵资料有缺失，暂不能约练。' };
  const maps = lowerLeague?.mapPool ?? (!year ? MAP_IDS : pool?.kind === 'ready' ? pool.maps : null);
  if (!maps) return { reason: '下一场的历史图池尚未核实，暂不开放训练。' };
  const peers=lowerLeague?Object.values(lowerLeague.entries).map(entry=>entry.team):Object.values(state.teams);
  const partners = peers.filter(t => t.id !== team.id && eligible(t));
  if (!partners.length) return { reason: '本赛季暂无首发齐全的陪练队。' };

  // Bind the pending confirmation to the actual career, lineup and unused slot.
  const token = JSON.stringify([state.activeSlotId, state.careerId, state.seasonYear, team.id, state.phase,
    state.currentWeek, fixture.id, opponentId, team.roster.map(p => p.id), state.scrimQuota.remainingThisWeek,
    state.careerDifficulty, maps.map(id => [id, team.mapMastery[id], team.mapMasteryIdle?.[id]])]);
  return { seasonYear: state.seasonYear, phase: state.phase, team, opponent, fixture, partners, maps, token };
}

// Keep practice repeatable without consuming any draws from the official schedule.
export function simulateScrim(
  state: CareerState, plan: ScrimPlan, request: ScrimRequest, offset = 0,
): ScrimRecord | null {
  const { team, fixture, maps, partners } = plan;
  const { token, partnerId, mapId, start } = request;
  const partner = partners.find(t => t.id === partnerId);
  const remaining = state.scrimQuota.remainingThisWeek - offset;
  if (!partner || token !== plan.token || !maps.includes(mapId) || !(remaining > 0)
    || (start !== 'attack' && start !== 'defense')) return null;
  const id = JSON.stringify([state.seasonYear, team.id, state.phase, state.currentWeek, remaining, fixture.id]);
  const score = simulateSingleMapScore(team, partner, mapId, createSeededRng(id + partnerId + mapId), false, {
    forceStartingAttackSide: start === 'attack' ? 'A' : 'B',
  });
  return {
    id, week: state.currentWeek, opponentTeamId: partnerId, mapId, masteryGain: 0, completedAt: new Date().toISOString(),
    report: {
      teamId: team.id, seasonYear: state.seasonYear, phase: state.phase, fixtureId: fixture.id,
      lineup: team.roster.map(p => p.id), score,
    },
  };
}

// Validate the entire selection before scoring. The caller commits both games and the quota together.
export function simulateMapTraining(state: CareerState, plan: ScrimPlan, request: MapTrainingRequest) {
  const { mapIds, teamId, token, partnerId, start } = request;
  const { team } = plan;
  const { remainingThisWeek, maxPerWeek } = state.scrimQuota;
  if (teamId !== state.userTeamId || team.id !== teamId || token !== plan.token ||
      !Array.isArray(mapIds) || mapIds.length < 1 || mapIds.length > 2 || new Set(mapIds).size !== mapIds.length ||
      !Number.isInteger(remainingThisWeek) || remainingThisWeek > maxPerWeek || remainingThisWeek < mapIds.length) return null;

  const gains = new Map<MapId,number>();
  for (const id of request.mapIds) {
    if (!plan.maps.includes(id) || !trainingGain(team, id, state.careerDifficulty)) return null;
  }
  const records: ScrimRecord[] = [];
  for (const mapId of request.mapIds) {
    const game = simulateScrim(state, plan, { token, partnerId, start, mapId }, records.length);
    if (!game) return null;
    const masteryGain = trainingGain(team,mapId,state.careerDifficulty);
    gains.set(mapId,masteryGain);
    records.push({ ...game, masteryGain });
  }
  return { team: recordMapUse(team,gains,false,state.careerDifficulty), records };
}
