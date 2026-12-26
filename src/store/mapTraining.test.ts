import { practiceTactics } from './tacticalGrowth';
import { expect, it, vi } from 'vitest';
import { MAP_IDS, TEAMS_BY_ID } from '../data';
import { getRecordedMapMastery, getTeamMapMastery } from '../components/lobby/teamMapMastery';
import { chooseAIPickMap } from '../engine/BPEngine';
import type { MapId, MatchPreparation, SerializedLiveMatchState } from '../types';
import { masteryAfterSeries, type MapTrainingRequest } from './scrims';
import { recordMapUse } from './mapMasteryForm';
import { loadCareerSnapshot, saveCareerSnapshot } from './storage';
import { getActiveStageMatches, getScrimPlan, useCareerStore } from './useCareerStore';

const state = useCareerStore.getState;
const own = () => state().teams[state().userTeamId!]!;
function plan() {
  const result = getScrimPlan(state());
  if ('reason' in result) throw Error(result.reason);
  return result;
}
function request(...mapIds: MapId[]): MapTrainingRequest {
  const { team, token, partners } = plan();
  return { token, teamId: team.id, partnerId: partners[0]!.id, mapIds, start: 'defense' };
}

it('spends two existing slots atomically, simulates two full maps and restores exactly this save', async () => {
  const slot = 'train-two';
  state().startNewCareer('xlg', slot);
  const before = structuredClone((await loadCareerSnapshot(slot))!);
  const job = request('haven', 'lotus');
  const random = vi.spyOn(Math, 'random');
  const reports = state().trainMaps(job)!;
  expect(random).not.toHaveBeenCalled();
  random.mockRestore();
  expect(reports).toHaveLength(2);
  expect(reports[0]!.id).not.toBe(reports[1]!.id);
  for (const [i, game] of reports.entries()) {
    expect(game).toMatchObject({ masteryGain: i === 0 ? 1 : .25, mapId: job.mapIds[i], report: { teamId: 'xlg',
      score: { mapId: job.mapIds[i], startingAttackTeamId: job.partnerId } } });
    expect(Math.max(game.report!.score.teamAScore, game.report!.score.teamBScore)).toBeGreaterThanOrEqual(13);
  }
  const initial = before.teams.xlg!;
  const expected = practiceTactics(recordMapUse(initial,new Map([['haven',1],['lotus',.25]]),false),before.seasonYear,2,'defense');
  expect(expected.mapMastery).toMatchObject({haven:69,lotus:96.25});
  expect(await loadCareerSnapshot(slot)).toEqual({
    ...before, teams: { ...before.teams, xlg: expected }, updatedAt: expect.any(String),
    scrimQuota: { ...before.scrimQuota, history: reports, remainingThisWeek: 1 },
  });
  expect(TEAMS_BY_ID.xlg!.mapMastery).toEqual(initial.mapMastery);
  expect(state().trainMaps(job)).toBeNull();
  state().returnToLobby();
  expect(await state().loadCareerFromSlot(slot)).toBe(true);
  expect(own().mapMastery).toEqual(expected.mapMastery);
  expect(state().scrimQuota.history).toEqual(reports);
  expect(state().trainMaps(request('haven', 'bind'))).toBeNull();
  expect(state().trainMaps(request('bind'))).toHaveLength(1);
  expect(state().trainMaps(request('lotus'))).toBeNull();
  expect(state().scrimQuota.remainingThisWeek).toBe(0);
});

it('rejects bad ownership, duplicates, invalid size, non-pool maps, live/prepared matches and stale confirmations', () => {
  state().startNewCareer('xlg', 'train-invalid');
  const job = request('haven');
  const before = state();
  for (const patch of [
    { teamId: 'edg' }, { partnerId: 'xlg' }, { mapIds: [] }, { mapIds: ['haven','haven'] },
    { mapIds: ['haven','ascent'] }, { mapIds: ['haven','lotus','bind'] }, { token: 'expired' },
  ] satisfies Partial<MapTrainingRequest>[]) expect(state().trainMaps({ ...job, ...patch })).toBeNull();
  useCareerStore.setState({ preparation: { matchId: plan().fixture.id } as MatchPreparation });
  expect(state().trainMaps(job)).toBeNull();
  useCareerStore.setState({ preparation: undefined, activeLiveMatch: { matchId: plan().fixture.id } as SerializedLiveMatchState });
  expect(state().trainMaps(job)).toBeNull();
  useCareerStore.setState({ activeLiveMatch: null, phase: 'COMPLETED' });
  expect(state().trainMaps(job)).toBeNull();
  expect(state().teams).toBe(before.teams);
  expect(state().scrimQuota).toBe(before.scrimQuota);
  state().startNewCareer('xlg', 'train-invalid');
  expect(state().trainMaps(job)).toBeNull();
});

it('shares scouting quota, keeps legacy logs intact and caps fractional gains without charging a full map twice', async () => {
  const slot = 'train-cap';
  state().startNewCareer('xlg',slot);
  const saved = structuredClone((await loadCareerSnapshot(slot))!);
  const legacy = { id: 'old', week: 1, opponentTeamId: 'edg', mapId: 'haven' as const, masteryGain: 0, completedAt: saved.updatedAt };
  saved.teams.xlg!.mapMastery.haven = 99.8;
  saved.scrimQuota = { remainingThisWeek: 3, maxPerWeek: 4, history: [legacy] };
  await saveCareerSnapshot(saved);
  expect(await state().loadCareerFromSlot(slot)).toBe(true);
  const old = request('haven');
  const scout = state().playScrim({ ...old, mapId: 'bind' })!;
  expect(state().trainMaps(old)).toBeNull();
  expect(state().trainMaps(request('haven'))![0]!.masteryGain).toBe(0.2);
  expect(own().mapMastery.haven).toBe(100);
  state().simulateCurrentStage();
  expect(state().scrimQuota.remainingThisWeek).toBe(4);
  expect(state().scrimQuota.history.slice(0,2)).toEqual([legacy, scout]);
  expect(own().mapMastery.haven).toBe(100);
  state().startNextSeason();
  expect(own().mapMastery.haven).toBe(97.76);
  expect(state().seasonReview?.mapPoolReset).toBe(true);
  expect(state().trainMaps(request('lotus','haven'))).toHaveLength(2);
  expect(state().scrimQuota.remainingThisWeek).toBe(2);
});

it.each([[2024, 'icebox'], [2026, 'breeze']] as const)('allows %i training on %s without inventing annual results', async (year, id) => {
  const slot = 'hist-' + year + ':training';
  state().startNewCareer('hist-' + year + ':edg', slot);
  const before = own().mapMastery[id]!;
  const annualBefore = structuredClone(getRecordedMapMastery(own().id, id));
  expect(state().trainMaps(request(id))).toHaveLength(1);
  await state().saveCurrentCareer();
  expect(await state().loadCareerFromSlot(slot)).toBe(true);
  expect(own().mapMastery[id]).toBe(before + 1);
  expect(getRecordedMapMastery(own().id, id)).toEqual(annualBefore);
});

it.each([2024, 2025, 2026])('uses only %i active tactical maps; annual scores and their sample sizes cannot change', async year => {
  const slot = 'hist-' + year + ':training';
  state().startNewCareer('hist-' + year + ':edg', slot);
  const mapId = year === 2024 ? 'ascent' : 'split';
  const sample = structuredClone(getRecordedMapMastery(own().id, mapId));
  const original = own().mapMastery[mapId]!;
  const display = () => getTeamMapMastery(own(), state());
  const annualBefore = display();
  if (year === 2025) expect(state().trainMaps(request(mapId, 'breeze'))).toBeNull();
  expect(state().trainMaps(request(mapId, 'summit'))).toBeNull();
  expect(state().scrimQuota.remainingThisWeek).toBe(3);
  expect(state().trainMaps(request(mapId))).toHaveLength(1);
  expect(own().mapMastery[mapId]).toBe(original + 1);
  expect(display()).toEqual(annualBefore);
  expect(getRecordedMapMastery(own().id, mapId)).toEqual(sample);
  await state().saveCurrentCareer();
  expect(await state().loadCareerFromSlot(slot)).toBe(true);
  expect(own().mapMastery[mapId]).toBe(original + 1);
  expect(state().scrimQuota.remainingThisWeek).toBe(2);
});

it('repeats training and official fixtures without advancing global RNG, using the trained values for BP', () => {
  const run = () => {
    state().startNewCareer('xlg', 'training-seed');
    const team = own();
    const opponent = { ...state().teams.edg!, mapMastery: { ...team.mapMastery, bind: 80, lotus: 80 } };
    const maps: MapId[] = ['bind','lotus'];
    const pick = () => chooseAIPickMap(own(), opponent, maps).mapId;
    useCareerStore.setState({ teams: { ...state().teams, xlg: { ...team, mapMastery: { ...team.mapMastery, bind: 85, lotus: 85 } } } });
    expect(pick()).toBe('bind');
    const games = state().trainMaps(request('lotus','haven'))!;
    expect(pick()).toBe('lotus');
    state().simulateCurrentRound();
    return { reports: games.map(g => g.report), official: state().simulateNextUserMatch()!.mapResults, mastery: own().mapMastery };
  };
  expect(run()).toEqual(run());
});

it('refreshes for a completed tournament round but not a bye, and keeps each map log unique', () => {
  state().startNewCareer('xlg','training-round');
  const first = state().trainMaps(request('lotus'))![0]!;
  state().simulateCurrentRound();
  expect(state().scrimQuota.remainingThisWeek).toBe(2);
  const closure = request('bind');
  state().simulateNextUserMatch();
  expect(state().scrimQuota.remainingThisWeek).toBe(3);
  expect(state().trainMaps(closure)).toBeNull();
  const next = state().trainMaps(request('lotus'))![0]!;
  expect(first.id).not.toBe(next.id);
  expect(state().scrimQuota.history).toEqual([first, next]);
});

it('settles map gains once on either path, but only recorded bans exempt an unplayed map', async () => {
  const slot = 'training-growth';
  state().startNewCareer('xlg', slot);
  const fixture = getActiveStageMatches(state()).find(m => m.teamAId && m.teamBId)!;
  const a = fixture.teamAId!, b = fixture.teamBId!;
  const seedTeams = state().teams;
  const completed = state().simulateMatch(fixture.id)!;
  const simulated = state().teams;
  for (const teamId of [a,b]) {
    for (const id of MAP_IDS) {
      const score = completed.mapResults.find(r => r.mapId === id);
      const before = seedTeams[teamId]!.mapMastery[id]!;
      const base = score ? (score.winnerId === teamId ? 0.2 : 0.1) : 0;
      const gain = Math.round(base * (before<80 ? 1 : before<90 ? .5 : .25) * 100)/100;
      expect(simulated[teamId]!.mapMastery[id]).toBeCloseTo(seedTeams[teamId]!.mapMastery[id] + gain);
    }
  }
  expect(state().simulateMatch(fixture.id)).toBeNull();
  expect(state().teams).toBe(simulated);
  expect(masteryAfterSeries(seedTeams, { ...completed, historicalMapPoolId: null })).toBe(seedTeams);
  const mastery = (teams:typeof seedTeams) => Object.fromEntries(Object.entries(teams).map(([id,t])=>[id,t.mapMastery]));
  expect(mastery(masteryAfterSeries(seedTeams, { ...completed, mapResults: completed.mapResults.concat(completed.mapResults) }))).toEqual(mastery(simulated));
  for (const id of [a,b]) {
    if (id === state().userTeamId) {
      expect(simulated[id]!.aiClub).toBeUndefined();
    } else {
      expect(simulated[id]!.aiClub?.played).toBe(seedTeams[id]!.aiClub!.played+1);
      expect(simulated[id]!.aiClub?.wins).toBe(seedTeams[id]!.aiClub!.wins+Number(completed.winnerId===id));
    }
  }
  // Manual score entry has no veto evidence, unlike a simulated or saved live BP.
  const noBanEvidence=masteryAfterSeries(seedTeams,{...completed,bansBySide:undefined});
  const expectedManual={...simulated};
  for(const id of [a,b]) expectedManual[id]={...simulated[id]!,mapMasteryBlock:noBanEvidence[id]!.mapMasteryBlock,
    mapMasteryIdle:noBanEvidence[id]!.mapMasteryIdle};
  expect(mastery(expectedManual)).toEqual(mastery(simulated));
  expect(expectedManual).not.toEqual(simulated);
  state().startNewCareer('xlg',slot);
  expect(state().recordManualMatchResult(fixture.id, completed.mapResults)).toBeTruthy();
  expect(state().teams).toEqual(expectedManual);
  expect(state().recordManualMatchResult(fixture.id, completed.mapResults)).toBeNull();
  await state().saveCurrentCareer();
  expect(await state().loadCareerFromSlot(slot)).toBe(true);
  expect(state().teams).toEqual(expectedManual);
  expect(state().scrimQuota.remainingThisWeek).toBe(3);
});
