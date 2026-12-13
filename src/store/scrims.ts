import { parseHistoricalYear } from '../data/eras/historicalSeasons';
import { MAP_IDS } from '../data/maps';
import type { MapId, ScheduleMatch, ScrimQuotaState, ScrimRecord, Team } from '../types';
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

export function refreshScrimQuota(quota: ScrimQuotaState): ScrimQuotaState {
  return { ...quota, remainingThisWeek: quota.maxPerWeek };
}

export function prepareScrim(
  state: CareerState, fixture?: ScheduleMatch, pool?: MatchPoolCheck,
): ScrimPlan | { reason: string } {
  if (state.historical?.dynasty?.offseason) return { reason: '休赛期暂停约练，新赛季开打后恢复。' };
  if (state.phase === 'COMPLETED') return { reason: '本赛季已结束，训练记录可回看。' };
  if (state.activeLiveMatch) return { reason: '有比赛正在进行，结束后再约练。' };
  if (!state.activeSlotId || !state.userTeamId || !fixture) return { reason: '本阶段暂无我队待赛场次，推进赛程后再查看。' };
  if (fixture.mapResults.length || fixture.teamAMapsWon || fixture.teamBMapsWon) return { reason: '本场比赛已开始，暂不能约练。' };

  const year = state.historical?.year ?? null;
  const eligible = (team?: Team) => team && parseHistoricalYear(team.id) === year
    && team.roster?.length === 5 && team.roster.every(player => Number.isFinite(player.rating))
    && team.mapMastery && Number.isFinite(team.attackRating) && Number.isFinite(team.defenseRating);
  const team = state.teams[state.userTeamId];
  if (!team || !eligible(team) || (year && year !== state.seasonYear)) return { reason: '当季首发资料不完整，无法约练。' };
  if (parseHistoricalYear(fixture.id) !== year) return { reason: '对阵年份与当前赛季不符，无法约练。' };
  const opponentId = fixture.teamAId === team.id ? fixture.teamBId : fixture.teamAId;
  const opponent = opponentId ? state.teams[opponentId] : undefined;
  if (opponentId && (!eligible(opponent) || opponentId === team.id)) return { reason: '下一场对阵资料有缺失，暂不能约练。' };
  const maps = !year ? MAP_IDS : pool?.kind === 'ready' ? pool.maps : null;
  if (!maps) return { reason: '下一场的历史图池尚未核实，暂不开放训练。' };
  const partners = Object.values(state.teams).filter(t => t.id !== team.id && eligible(t));
  if (!partners.length) return { reason: '本赛季暂无首发齐全的陪练队。' };

  // Bind the pending confirmation to the actual career, lineup and unused slot.
  const token = JSON.stringify([state.activeSlotId, state.careerId, state.seasonYear, team.id, state.phase,
    state.currentWeek, fixture.id, opponentId, team.roster.map(p => p.id), state.scrimQuota.remainingThisWeek]);
  return { seasonYear: state.seasonYear, phase: state.phase, team, opponent, fixture, partners, maps, token };
}

// Keep practice repeatable without consuming any draws from the official schedule.
function scrimRandom(key: string) {
  let seed = 0;
  for (let i = 0; i < key.length; i++) seed = (Math.imul(seed, 31) + key.charCodeAt(i)) >>> 0;
  return () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
}

export function simulateScrim(
  state: CareerState, plan: ScrimPlan, request: ScrimRequest,
): ScrimRecord | null {
  const { team, fixture, maps, partners } = plan;
  const { token, partnerId, mapId, start } = request;
  const partner = partners.find(t => t.id === partnerId);
  const remaining = state.scrimQuota.remainingThisWeek;
  if (!partner || token !== plan.token || !maps.includes(mapId) || !(remaining > 0)
    || (start !== 'attack' && start !== 'defense')) return null;
  const id = JSON.stringify([state.seasonYear, team.id, state.phase, state.currentWeek, remaining]);
  const score = simulateSingleMapScore(team, partner, mapId, scrimRandom(id + partnerId + mapId), false, {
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
