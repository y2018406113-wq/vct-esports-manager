import { sanitizeMatchEntryState } from './matchEntry';
import { hasTacticalLayout } from '../data/maps';
import type { MapId, MapScoreRecord, MatchPreparation, SerializedLiveMatchState, Team, TeamSide } from '../types';
import type { ChallengersFixture, ChallengersState } from '../types/challengers';
import { academyTeamId } from './academyChallengers';
import { getChallengersFixture, nextChallengersFixture, recordChallengersResult } from './challengers';
import { playerKey } from './playerRegions';
import type { CareerState } from './useCareerStore';

export interface ActiveChallengersMatch {
  scope: string;
  fixture: ChallengersFixture;
  teamA: Team;
  teamB: Team;
  controlledSide: TeamSide;
  mapPool: MapId[];
  preparation?: MatchPreparation;
  checkpoint?: SerializedLiveMatchState;
}

type Inputs = Pick<CareerState, 'activeSlotId' | 'careerId' | 'seasonYear' | 'userTeamId' | 'challengers' | 'grassroots' | 'careerDifficulty'>;

export const challengersLiveScope = (s: Pick<Inputs, 'activeSlotId' | 'careerId' | 'seasonYear'>, matchId: string) =>
  JSON.stringify(['challengers', s.activeSlotId, s.careerId, s.seasonYear, matchId]);
const five = (t: Team, id: string) => t?.id === id && Array.isArray(t.roster) && t.roster.length === 5 &&
  t.roster.every(p => p?.teamId === id && typeof p.id === 'string' && p.id.length > 0) &&
  new Set(t.roster.map(playerKey)).size === 5;

export function prepareChallengersLive(s: Inputs, matchId: string): ActiveChallengersMatch | undefined {
  if (!s.activeSlotId || !s.userTeamId || s.challengers?.year !== s.seasonYear) return;
  const hit = getChallengersFixture(s.challengers, matchId);
  if (!hit) return;
  const { fixture, league } = hit;
  if (fixture.status !== 'PENDING' || !fixture.teamAId || !fixture.teamBId ||
      fixture.tierStage !== league.phase || !league.mapPool.every(hasTacticalLayout)) return;
  const owned = s.grassroots ? s.grassroots.tier === 'challengers' ? s.userTeamId : undefined : academyTeamId(s.userTeamId);
  if (!owned || !Object.prototype.hasOwnProperty.call(league.entries, owned)) return;
  const club = league.entries[owned]!;
  if (s.grassroots ? club.kind !== 'grassroots' : club.kind !== 'academy' || club.parentClubId !== s.userTeamId) return;
  const next = nextChallengersFixture(s.challengers, owned);
  if (next?.id !== fixture.id || (owned !== fixture.teamAId && owned !== fixture.teamBId)) return;
  const a = league.entries[fixture.teamAId]?.team, b = league.entries[fixture.teamBId]?.team;
  if (!a || !b) return;
  const teamA=sanitizeMatchEntryState(a),teamB=sanitizeMatchEntryState(b);
  if (!five(teamA, fixture.teamAId) || !five(teamB, fixture.teamBId)) return;
  return { scope: challengersLiveScope(s, fixture.id), fixture, teamA, teamB,
    controlledSide: owned === fixture.teamAId ? 'A' : 'B', mapPool: [...league.mapPool] };
}

export function sameChallengersMaps(a: readonly MapScoreRecord[], b: readonly MapScoreRecord[]) {
  return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((map,i) => {
    const other = b[i];
    return !!other && map?.mapId === other.mapId && map.winnerId === other.winnerId &&
      map.teamAScore === other.teamAScore && map.teamBScore === other.teamBScore;
  });
}

export function challengersCheckpointFits(active: ActiveChallengersMatch, saved: SerializedLiveMatchState): boolean {
  const { fixture, teamA, teamB, scope, controlledSide, mapPool } = active;
  const sameFive = (a: Team, b: Team) => five(a, b.id) && a.roster.every((p, i) => p.id === b.roster[i]?.id);
  if (!saved || saved.version !== 1 || saved.isCareerMatch !== true || saved.matchId !== fixture.id ||
      (saved.scope !== undefined && saved.scope !== scope) || saved.historicalMapPool ||
      saved.bestOf !== fixture.bestOf || saved.controlledSide !== controlledSide ||
      saved.teamAId !== teamA.id || saved.teamBId !== teamB.id ||
      !sameFive(saved.teamA, teamA) || !sameFive(saved.teamB, teamB) ||
      !Number.isFinite(Date.parse(saved.updatedAt))) return false;
  const bo3 = saved.bo3, order = bo3?.mapOrder, index = bo3?.currentMapIndex;
  if (!Array.isArray(order) || order.length !== saved.bestOf || new Set(order).size !== order.length ||
      order.some(map => !mapPool.includes(map)) || bo3.seriesId !== fixture.id || bo3.bestOf !== saved.bestOf ||
      !Number.isInteger(index) || index < 0 || index >= order.length || !Array.isArray(saved.players) ||
      !Array.isArray(saved.priorMapsTotals)) return false;
  const ids = new Set([...teamA.roster, ...teamB.roster].map(p => p.id));
  const scores = saved.mapScoreRecords;
  const scoreFinish = saved.awaitingConfirmation && saved.players.length===0 && !scores?.[index]?.playerTotals &&
    scores?.[index]?.reportStats?.source==='quick' && scores[index]?.reportStats?.players?.length===10;
  if (!scoreFinish && (saved.players.length !== 10 || new Set(saved.players.map(p => p?.playerId)).size !== 10 ||
      !saved.players.every(p => ids.has(p?.playerId)))) return false;
  if (!Array.isArray(scores) || scores.length > index + 1 || scores.some((s,i) => s?.mapId !== order[i]) ||
      !Array.isArray(bo3.mapScores) || bo3.mapScores.length !== order.length ||
      bo3.mapScores.some((s,i) => s?.mapId !== order[i])) return false;
  if (!saved.awaitingConfirmation) return true;
  if (scores.length !== index + 1 || saved.pendingAdvanceAfterRoundEnd || saved.pendingTimeoutTeam) return false;
  let a = 0, b = 0;
  const required = Math.ceil(saved.bestOf / 2);
  for (const score of scores) {
    const { teamAScore: x, teamBScore: y, winnerId } = score;
    if (a === required || b === required || !Number.isSafeInteger(x) || !Number.isSafeInteger(y) ||
        x < 0 || y < 0 || x === y || winnerId !== (x > y ? teamA.id : teamB.id)) return false;
    if (x > y) a++; else b++;
  }
  return Math.max(a,b) === required && a === bo3.teamAMapsWon && b === bo3.teamBMapsWon;
}

/** Optional sidecar. A stale or damaged session does not block the career from loading. */
export function restoreChallengersLive(state: Inputs, saved?: ActiveChallengersMatch): ActiveChallengersMatch | undefined {
  if (!saved?.fixture || typeof saved.fixture.id !== 'string') return;
  const current = prepareChallengersLive(state, saved.fixture.id);
  if (!current || saved.scope !== current.scope || saved.controlledSide !== current.controlledSide ||
      saved.fixture.bestOf !== current.fixture.bestOf || !five(saved.teamA, current.teamA.id) ||
      !five(saved.teamB, current.teamB.id) || !Array.isArray(saved.mapPool) ||
      saved.mapPool.length !== current.mapPool.length ||
      saved.mapPool.some((map,i) => map !== current.mapPool[i])) return;
  const session = { ...current, teamA: saved.teamA, teamB: saved.teamB };
  if (saved.checkpoint) {
    if (!challengersCheckpointFits(session, saved.checkpoint)) return;
    return { ...session, checkpoint: saved.checkpoint };
  }
  const draft = saved.preparation;
  return { ...session, ...(draft && draft.matchId === current.fixture.id && draft.scope === current.scope
    ? { preparation: draft } : {}) };
}

export function settleLiveChallengers(state: Inputs, active: ActiveChallengersMatch, submitted: MapScoreRecord[]): ChallengersState | undefined {
  const checkpoint = active.checkpoint;
  if (!state.challengers || !checkpoint?.awaitingConfirmation || !restoreChallengersLive(state, active) ||
      !sameChallengersMaps(checkpoint.mapScoreRecords, submitted)) return;
  const evidence = checkpoint.mapScoreRecords.map((score,i) => {
    const note = submitted[i]?.coachNote;
    return note ? { ...score, coachNote: note } : score;
  });
  const source=evidence.every(m=>m.playerTotals)?'live':evidence.some(m=>m.playerTotals)?'mixed':'quick';
  const next = recordChallengersResult(state.challengers, active.fixture.id, evidence, source,
    { teams: [checkpoint.teamA, checkpoint.teamB], level: state.careerDifficulty, bansBySide:checkpoint.bansBySide });
  return next !== state.challengers ? next : undefined;
}
