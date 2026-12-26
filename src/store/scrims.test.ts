import { practiceTactics } from './tacticalGrowth';
import { expect, it, vi } from 'vitest';
import { MAP_IDS } from '../data/maps';
import type { SerializedLiveMatchState } from '../types';
import { loadCareerSnapshot, saveCareerSnapshot } from './storage';
import { simulateSeriesResult } from './tournamentEngine';
import { getScrimPlan, useCareerStore } from './useCareerStore';

const career = useCareerStore.getState;
function plan() {
  const current = getScrimPlan(career());
  if ('reason' in current) throw Error(current.reason);
  return current;
}

function request() {
  const { token, partners, maps } = plan();
  return { token, partnerId: partners[0]!.id, mapId: maps[0]!, start: 'attack' as const };
}

function seeded() {
  let seed = 912;
  return () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
}

it('lets XLG prepare during a bye, consumes one quota per confirmation and preserves all official data', async () => {
  const slot = 'scrim-bye';
  career().startNewCareer('xlg', slot);
  expect(career().getNextUserMatch()).toBeNull();
  expect(plan().opponent).toBeUndefined();
  expect(plan().maps).toEqual(MAP_IDS);
  const initial = structuredClone(await loadCareerSnapshot(slot));
  const job = { ...request(), partnerId: 'edg', mapId: 'haven' as const };
  const random = vi.spyOn(Math, 'random');
  const report = career().playScrim(job)?.report;
  expect(random).not.toHaveBeenCalled();
  random.mockRestore();
  expect(report?.score).toMatchObject({ mapId: 'haven', startingAttackTeamId: 'xlg' });
  const { teamAScore, teamBScore, half1Score, half2Score, overtimeScore } = report!.score;
  expect(Math.max(teamAScore, teamBScore)).toBeGreaterThanOrEqual(13);
  expect(half1Score!.teamA + half2Score!.teamA + (overtimeScore?.teamA ?? 0)).toBe(teamAScore);
  expect(half1Score!.teamB + half2Score!.teamB + (overtimeScore?.teamB ?? 0)).toBe(teamBScore);
  expect(career().playScrim(job)).toBeNull();
  const after = await loadCareerSnapshot(slot);
  expect(after?.scrimQuota).toMatchObject({ remainingThisWeek: 2, history: [{ masteryGain: 0, report }] });
  // Ordinary scrims do not award mastery or change results, but count as
  // recent practice for the selected map in the new competition block.
  expect(after).toEqual({ ...initial, updatedAt: after!.updatedAt, scrimQuota: after!.scrimQuota,
    teams: {...initial!.teams, xlg:{...practiceTactics(initial!.teams.xlg!,initial!.seasonYear,1,job.start),
      mapMasteryIdle:{haven:0}, mapMasteryBlock:{official:0,used:['haven']}}} });
  career().returnToLobby();
  expect(await career().loadCareerFromSlot(slot)).toBe(true);
  expect(career().scrimQuota).toEqual(after!.scrimQuota);
  expect(career().playScrim(job)).toBeNull();
  for (let i = 0; i < 2; i++) expect(career().playScrim(request())).toBeTruthy();
  expect(career().playScrim(request())).toBeNull();
  expect(career().scrimQuota.remainingThisWeek).toBe(0);
  career().simulateCurrentRound(seeded());
  expect(plan().opponent).toBeTruthy();
  expect(career().scrimQuota.remainingThisWeek).toBe(0);
  career().simulateCurrentStage(seeded());
  expect(career().phase).toBe('MASTERS_SANTIAGO');
  expect(career().scrimQuota.remainingThisWeek).toBe(3);
});

it('rejects stale, same-team, invalid-map, missing-roster and live requests without spending', () => {
  career().startNewCareer('xlg','scrim-blocks');
  const job = request();
  const initial = career().scrimQuota;
  for (const partnerId of ['xlg', 'unknown', 'hist-2024:edg']) {
    expect(career().playScrim({ ...job, partnerId })).toBeNull();
  }
  expect(career().playScrim({ ...job, mapId: 'ascent' })).toBeNull();
  useCareerStore.setState({ activeLiveMatch: { matchId: plan().fixture.id } as SerializedLiveMatchState });
  expect(career().playScrim(job)).toBeNull();
  useCareerStore.setState({ activeLiveMatch: null });
  const { teams } = career();
  const partner = teams[job.partnerId]!;
  useCareerStore.setState({ teams: { ...teams, [job.partnerId]: { ...partner, roster: [] } } });
  expect(career().playScrim(job)).toBeNull();
  useCareerStore.setState({ teams });
  expect(career().tradeDynastyStarter(teams.xlg!.roster[0]!.id,'edg','edg-stew')).toBe(false);
  expect(career().teams).toBe(teams);
  expect(career().tradeDynastyStarter(teams.xlg!.roster[0]!.id,'edg','edg-jieni7')).toBe(true);
  expect(career().playScrim(job)).toBeNull();
  expect(career().scrimQuota).toBe(initial);
  const stale = request();
  career().startNewCareer('xlg','scrim-blocks');
  expect(career().playScrim(stale)).toBeNull();
  const previous = request();
  career().startNextSeason();
  expect(career().playScrim(previous)).toBeNull();
  expect(career().scrimQuota.remainingThisWeek).toBe(3);
});

it('uses the game week, even if other teams play last, with identical seeded official matches', () => {
  const run = (train: boolean) => {
    const rng = seeded();
    career().startNewCareer('xlg','scrim-pair');
    career().simulateCurrentStage(rng);
    career().simulateCurrentStage(rng);
    expect(career().phase).toBe('STAGE_1_REGULAR');
    const job = request();
    if (train) career().playScrim(job);
    const match = career().simulateNextUserMatch(rng)!;
    expect(career().currentWeek).toBe(1);
    expect(career().scrimQuota.remainingThisWeek).toBe(train ? 2 : 3);
    expect(career().playScrim(job)).toBeNull();
    career().simulateRegularRound(1,rng);
    expect(career().currentWeek).toBe(2);
    expect(career().scrimQuota.remainingThisWeek).toBe(3);
    return { scores: match.mapResults, standings: career().getRegionStandings('CN'), points: career().getChampionshipPointsBoard('CN') };
  };
  expect(run(true)).toEqual(run(false));
});

it('refreshes when a manually recorded match finishes the game week, not on reload', async () => {
  const slot = 'scrim-manual';
  const rng = seeded();
  career().startNewCareer('xlg',slot);
  career().simulateCurrentStage(rng);
  career().simulateCurrentStage(rng);
  const { fixture, team, opponent } = plan();
  expect(career().playScrim(request())).toBeTruthy();
  for (const match of career().stage1Regular.filter(m => m.round === 1 && m.id !== fixture.id)) {
    career().simulateMatch(match.id, rng);
  }
  expect(career().currentWeek).toBe(1);
  expect(career().scrimQuota.remainingThisWeek).toBe(2);
  const teams = career().teams;
  const series = simulateSeriesResult(teams[fixture.teamAId!]!, teams[fixture.teamBId!]!, fixture.bestOf, rng);
  expect(career().recordManualMatchResult(fixture.id, series.mapResults)?.mapResults).toEqual(series.mapResults);
  expect(career().currentWeek).toBe(2);
  expect(career().scrimQuota.remainingThisWeek).toBe(3);
  const old = request();
  expect(career().playScrim({ ...old, partnerId: opponent!.id })).toBeTruthy();
  await career().saveCurrentCareer();
  expect(await career().loadCareerFromSlot(slot)).toBe(true);
  expect(career().scrimQuota.remainingThisWeek).toBe(2);
  expect(career().playScrim(old)).toBeNull();
  expect(career().userTeamId).toBe(team.id);
});

it.each([2024, 2025, 2026])('binds %i practice to the pending fixture and the saved year', async year => {
  const slot = 'hist-' + year + ':scrims';
  career().startNewCareer('hist-' + year + ':edg',slot);
  const expected = year === 2024 ? ['ascent','bind','breeze','icebox','lotus','split','sunset']
    : year === 2025 ? ['abyss','bind','fracture','haven','lotus','pearl','split']
    : ['abyss','bind','breeze','corrode','haven','pearl','split'];
  expect(plan().maps).toEqual(expected);
  expect(plan().partners.every(t => t.id.startsWith('hist-' + year + ':') && t.id !== career().userTeamId)).toBe(true);
  const job = request();
  expect(career().playScrim({ ...job, mapId: 'summit' })).toBeNull();
  expect(career().playScrim({ ...job, partnerId: 'xlg' })).toBeNull();
  const score = career().playScrim({ ...job, mapId: 'split', start: 'defense' })?.report?.score;
  expect(score).toMatchObject({ mapId: 'split', startingAttackTeamId: job.partnerId });
  await career().saveCurrentCareer();
  const quota = career().scrimQuota;
  career().returnToLobby();
  expect(await career().loadCareerFromSlot(slot)).toBe(true);
  expect(career().scrimQuota).toEqual(quota);
  expect(career().historicalMapPools).toEqual({});
  expect(career().scrimQuota.remainingThisWeek).toBe(2);
});

it('preserves a legacy allowance and records without inventing a report, and initializes missing data', async () => {
  const slot = 'older-scrims';
  career().startNewCareer('xlg', slot);
  const saved = (await loadCareerSnapshot(slot))!;
  const history = [{ id: 'legacy', week: 1, opponentTeamId: 'edg', mapId: 'bind' as const, masteryGain: 1, completedAt: saved.updatedAt }];
  await saveCareerSnapshot({ ...saved, scrimQuota: { remainingThisWeek: 1, maxPerWeek: 2, history } });
  expect(await career().loadCareerFromSlot(slot)).toBe(true);
  expect(career().playScrim(request())).toBeTruthy();
  expect(career().scrimQuota.history[0]).toEqual(history[0]);
  expect(career().scrimQuota.remainingThisWeek).toBe(0);
  career().simulateCurrentStage(seeded());
  expect(career().scrimQuota.remainingThisWeek).toBe(2);
  Reflect.deleteProperty(saved, 'scrimQuota');
  await saveCareerSnapshot(saved);
  expect(await career().loadCareerFromSlot(slot)).toBe(true);
  expect(career().scrimQuota).toEqual({ remainingThisWeek: 3, maxPerWeek: 3, history: [] });
  await saveCareerSnapshot({ ...saved, scrimQuota: { maxPerWeek: 3, remainingThisWeek: 0 } as typeof saved.scrimQuota });
  expect(await career().loadCareerFromSlot(slot)).toBe(true);
  expect(career().scrimQuota).toEqual({ remainingThisWeek: 0, maxPerWeek: 3, history: [] });
});

it('rejects unverified fixtures and already started series even without a live checkpoint', () => {
  career().startNewCareer('hist-2026:edg','hist-2026:scrim-missing');
  const job = request();
  const target = plan().fixture;
  const brackets = career().kickoffBrackets!;
  const replace = (patch: Partial<typeof target>) => useCareerStore.setState({
    kickoffBrackets: { ...brackets, CN: brackets.CN.map(m => m.id === target.id ? { ...m, ...patch } : m) },
  });
  replace({ region: undefined });
  expect(getScrimPlan(career())).toEqual({ reason: expect.stringContaining('图池') });
  expect(career().playScrim(job)).toBeNull();
  replace({ teamAMapsWon: 1 });
  expect(career().playScrim(job)).toBeNull();
  expect(career().scrimQuota.remainingThisWeek).toBe(3);
});

it('follows 2024 to 2025 within one save, locking the offseason and changing the practice pool', async () => {
  const slot = 'hist-2024:scrim-dynasty';
  career().startNewCareer('hist-2024:edg',slot);
  const job = request();
  expect(career().playScrim(job)).toBeTruthy();
  const rng = seeded();
  for (let i = 0; i < 8; i++) career().simulateCurrentStage(rng);
  expect(career().phase).toBe('COMPLETED');
  expect(career().playScrim(job)).toBeNull();
  expect(career().openDynastyOffseason()).toBe(true);
  expect(getScrimPlan(career())).toEqual({ reason: expect.stringContaining('休赛期') });
  expect(career().playScrim(job)).toBeNull();
  expect(career().completeDynastyOffseason()).toBe(true);
  expect(career().activeSlotId).toBe(slot);
  expect(career().seasonYear).toBe(2025);
  expect(career().scrimQuota.remainingThisWeek).toBe(3);
  expect(plan().maps).not.toContain('icebox');
  expect(career().playScrim(job)).toBeNull();
  expect(career().playScrim(request())?.report?.teamId).toBe('hist-2025:edg');
  await career().saveCurrentCareer();
  expect(await career().loadCareerFromSlot(slot)).toBe(true);
  expect(career().scrimQuota.remainingThisWeek).toBe(2);
  expect(plan().maps).toContain('pearl');
});
