import { afterEach, expect, it, vi } from 'vitest';
import { TEAMS_BY_ID } from '../data';
import { IglRound } from '../engine/IglCalls';
import { getTeamIglStats } from '../engine/IglModifiers';
import { createSeededRng } from '../engine/SeededRng';
import { MatchSimulator } from '../engine/SimulationLoop';
import { TacticalAI } from '../engine/TacticalAI';
import { carryDynastyRosters } from './dynasty';
import { cohesionAfterPractice, reconcileCohesion } from './lineupCohesion';
import { parseSaveTransfer } from './saveTransfer';
import { loadCareerSnapshot, saveCareerSnapshot } from './storage';
import { simulateSingleMapScore } from './tournamentEngine';
import { getScrimPlan, useCareerStore } from './useCareerStore';

const get = useCareerStore.getState;
const own = () => get().teams[get().userTeamId!]!;
const xlg = TEAMS_BY_ID.xlg!, edg = TEAMS_BY_ID.edg!;

afterEach(() => { vi.restoreAllMocks(); get().resetStore(); });

it('charges just the new pairs on both sides of a transfer and settles each official series and practice once', async () => {
  const slot = 'v330-chemistry';
  get().startNewCareer('xlg', slot);
  expect(own().lineupCohesion).toBe(100);
  expect(get().tradeDynastyStarter(own().roster[0]!.id, 'edg', 'edg-jieni7')).toBe(true);
  expect(own().lineupCohesion).toBe(76);
  expect(get().teams.edg!.lineupCohesion).toBe(76);
  const practice = () => {
    const plan = getScrimPlan(get());
    if ('reason' in plan) throw Error(plan.reason);
    return { token: plan.token, start: 'attack' as const, partnerId: 'edg', teamId: 'xlg' };
  };
  const request = { ...practice(), mapId: 'haven' as const };
  expect(get().playScrim(request)).toBeTruthy();
  expect(get().playScrim(request)).toBeNull();
  expect(own().lineupCohesion).toBe(78);
  expect(get().trainMaps({ ...practice(), mapIds: ['haven', 'lotus'] })).toHaveLength(2);
  expect(own().lineupCohesion).toBe(82);
  get().simulateCurrentRound();
  const series = get().simulateNextUserMatch()!;
  expect(own().lineupCohesion).toBe(86);
  expect(get().simulateMatch(series.id)).toBeNull();
  await get().saveCurrentCareer();
  const saved = structuredClone((await loadCareerSnapshot(slot))!);
  expect((await parseSaveTransfer(JSON.stringify(saved))).teams.xlg!.lineupCohesion).toBe(86);
  saved.teams.xlg!.lineupCohesion = 100;
  await expect(parseSaveTransfer(JSON.stringify(saved))).rejects.toThrow();
  get().returnToLobby();
  expect(await get().loadCareerFromSlot(slot)).toBe(true);
  expect(own().lineupCohesion).toBe(86);
  expect(cohesionAfterPractice(own(), 9).lineupCohesion).toBe(100);
});

it('follows players across bench swaps and year prefixes without double penalties or idle bench gains', () => {
  const reserve = edg.roster[0]!, out = xlg.roster[0]!;
  const signed = reconcileCohesion(xlg, { ...xlg, reserves: [reserve] });
  expect(signed.lineupCohesion).toBe(100);
  const swapped = reconcileCohesion(signed, { ...signed, roster: [reserve, ...xlg.roster.slice(1)], reserves: [out] });
  const trained = cohesionAfterPractice(swapped, 2);
  expect(trained.lineupCohesion).toBe(80);
  const back = reconcileCohesion(trained, { ...trained, roster: [...xlg.roster].reverse(), reserves: [reserve] });
  expect(back.lineupCohesion).toBe(100);
  const returned = reconcileCohesion(cohesionAfterPractice(back, 10), { ...back, roster: swapped.roster, reserves: [out] });
  expect(returned.lineupCohesion).toBe(80);
  const annual = { ...xlg, id: 'hist-2027:xlg' };
  const next = carryDynastyRosters({ xlg: returned }, { [annual.id]: annual }, annual.id);
  expect(next[annual.id]!.lineupCohesion).toBe(80);
});

it('starts a rebuilt five at 40% and restores full execution after six official series worth of practice', () => {
  let team = reconcileCohesion(xlg, { ...xlg, roster: edg.roster });
  for (let i = 0; i < 7; i++) {
    expect(team.lineupCohesion).toBe(40 + i * 10);
    team = cohesionAfterPractice(team, 2);
  }
  expect(team.lineupCohesion).toBe(100);
});

it('delays live calls and reduces quick-map conversion without reranking or changing individual skill', () => {
  const cold = { ...xlg, lineupCohesion: 40 };
  const init = vi.spyOn(TacticalAI.prototype, 'initRound');
  const live = new MatchSimulator({ teamA: cold, teamB: edg, matchId: 'v330-cold', bestOf: 3,
    mapOrder: ['haven', 'bind', 'lotus'], rng: createSeededRng(26) });
  const slow = new IglRound(init.mock.calls[0]![0].captains!.A);
  const ready = new IglRound(getTeamIglStats(xlg));
  expect(live.getSnapshot().teamA.roster).toEqual(xlg.roster);
  expect(slow.stats.calling).toBe(ready.stats.calling);
  expect(slow.sync).toBeLessThan(ready.sync);
  expect(slow.commandDelay - ready.commandDelay).toBeCloseTo(0.4);
  const sample = (team: typeof xlg) => Array.from({ length: 50 }, (_, seed) => {
    const map = simulateSingleMapScore(team, edg, 'haven', createSeededRng(seed));
    return map.teamAScore - map.teamBScore;
  });
  const margin = (values: number[]) => values.reduce((a, b) => a + b, 0);
  const baseline = sample(xlg), low = sample(cold);
  expect(sample({ ...xlg, lineupCohesion: 100 })).toEqual(baseline);
  expect(sample(cold)).toEqual(low);
  expect(margin(low)).toBeLessThan(margin(baseline));
});

it('initializes a 2024 EDG archive that predates cohesion without replacing its starters', async () => {
  const slot = 'hist-2024:edg:career:cohesion';
  get().startNewCareer('hist-2024:edg', slot);
  await get().saveCurrentCareer();
  const old = structuredClone((await loadCareerSnapshot(slot))!);
  for (const t of Object.values(old.teams)) delete t.lineupCohesion;
  await saveCareerSnapshot(old);
  get().returnToLobby();
  expect(await get().loadCareerFromSlot(slot)).toBe(true);
  expect(own().lineupCohesion).toBe(100);
  expect(own().roster.map(p => p.id)).toEqual(old.teams['hist-2024:edg']!.roster.map(p => p.id));
  expect(get().simulateCurrentRound()).toBeDefined();
});
