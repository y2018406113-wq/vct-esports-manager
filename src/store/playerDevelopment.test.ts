import { afterEach, describe, expect, it, vi } from 'vitest';
import { TEAMS_2026 } from '../data/teams2026';
import { templates } from './customPlayer';
import { retainForTest } from './contractRenewal.fixture';
import type { MatchReport, Player, ScrimRecord } from '../types';
import { playerKey, importCount } from './playerRegions';
import { useCareerStore } from './useCareerStore';
import { loadCareerSnapshot, saveCareerSnapshot } from './storage';
import { ageStage, profile, settleDevelopment } from './playerDevelopment';

const get = useCareerStore.getState;
const home = () => get().teams.xlg!;
const all = () => Object.values(get().teams).flatMap(t => t.roster);
const yearEnd = () => {
  for (let i = 0; i < 12 && get().phase !== 'COMPLETED'; i++) get().simulateCurrentStage();
  expect(get().phase).toBe('COMPLETED');
};
const register = (seat: number, handle: string, age: number) => {
  const result = get().registerCustomPlayer({ draft: {
    ...templates.rookie, handle, age, originRegion: 'CN', nationality: 'CN', agentPool: ['jett'],
    role: 'Duelist', traits: ['clutch_master'],
  } }, { kind: 'starter', outgoingId: home().roster[seat]!.id });
  if (!result.ok) throw Error(result.reason);
  return result.player;
};
afterEach(() => { vi.restoreAllMocks(); get().resetStore(); });

describe('career development', () => {
  it('settles five complete calendars, never leaves an empty lineup and re-opens the actual slot', { timeout: 90_000 }, async () => {
    // Repeatable registrations for the sample; fixtures use the real seeded schedule unmodified.
    const ids = vi.spyOn(globalThis.crypto, 'randomUUID')
      .mockReturnValueOnce('12345678-1111-4444-8888-000000000001')
      .mockReturnValueOnce('12345678-1111-4444-8888-000000000002')
      .mockReturnValueOnce('12345678-1111-4444-8888-000000000003');
    get().startNewCareer('xlg', 'life-five');
    const pristine = JSON.stringify(TEAMS_2026);
    const youngster = register(0, 'Young_P', 17);
    const veteran = register(1, 'Vet_P', 29);
    ids.mockRestore();
    const first = home().roster[2]!;
    expect(get().academyAction({ kind: 'scout', region: 'CN' }).ok).toBe(true);
    const prospect = get().youthAcademy.players[0]!;
    expect(get().academyAction({ kind: 'promote', id: prospect.id, outgoing: first.id }).ok).toBe(true);
    const sample: number[][] = [];
    let retired = 0;
    for (let i = 0; i < 5; ++i) {
      for (const p of [youngster, prospect, veteran]) {
        if (home().roster.some(q => q.id === p.id)) await retainForTest(p.id);
      }
      yearEnd();
      const year = 2026 + i;
      const count = Object.values(get().matchReports).filter(r => r.year === year).length;
      const previous = new Map(all().concat(get().freeAgents).map(p => [playerKey(p), profile(p, year).age]));
      expect(count).toBeGreaterThan(100);
      const history = get().matchReports;
      get().startNextSeason();
      const review = get().seasonReview!;
      expect(review.year).toBe(year);
      expect(get().seasonYear).toBe(year + 1);
      expect(get().championshipHistory).toHaveLength(i + 1);
      expect(get().matchReports).toMatchObject(history);
      const players = all().concat(get().freeAgents, get().youthAcademy.reserves.map(b => b.player));
      expect(new Set(players.map(playerKey)).size).toBe(players.length);
      for (const p of players) {
        const age = profile(p, year + 1).age;
        if (previous.has(playerKey(p))) expect(age).toBe(previous.get(playerKey(p))! + 1);
      }
      expect(Object.values(get().teams).every(t => t.roster.length === 5 && t.roster.every(p => p.teamId === t.id)
        && t.roster.some(p => t.designatedIglId === p.id) && importCount(t) <= 2 && t.budget >= 0)).toBe(true);
      const young = review.players.find(r => r.id === youngster.id)!;
      const grad = review.players.find(r => r.id === prospect.id)!;
      const old = review.players.find(r => r.id === veteran.id);
      expect(young.played).toBeGreaterThan(8);
      expect(young.acs).toBeGreaterThan(0);
      expect(young.after.rating).toBeLessThanOrEqual(young.potential);
      expect(grad.after.rating - grad.before.rating).toBeLessThanOrEqual(5);
      expect(grad.after.rating).toBeLessThanOrEqual(prospect.youth.potential);
      if (!i) {
        expect(young.after.rating - youngster.rating).toBeGreaterThanOrEqual(2);
        expect(grad.before.rating).toBe(prospect.rating);
        expect(review.players.find(r => r.id === first.id)?.played).toBe(0);
      }
      if (old) {
        expect(old.before.aim - old.after.aim).toBeGreaterThanOrEqual(i === 0 ? 1 : 2);
        expect(old.before.aim - old.after.aim).toBeLessThanOrEqual(3);
        expect(old.after.gameSense).toBe(old.before.gameSense);
        expect(old.after.leadership).toBe(old.before.leadership);
      }
      retired += review.retirements;
      sample.push([year, count, young.played, Math.round(young.acs!), young.after.rating, grad.after.rating,
        old?.after.rating ?? 0, old?.after.aim ?? 0, review.retirements]);
      get().startNextSeason();
      expect(get().seasonYear).toBe(year + 1);
      if (i === 2 || i === 4) {
        await get().saveCurrentCareer();
        get().returnToLobby();
        expect(await get().loadCareerFromSlot('life-five')).toBe(true);
        expect(get().seasonReview).toEqual(review);
        expect(home().roster[0]!.rating).toBe(young.after.rating);
      }
    }
    expect(retired).toBeGreaterThan(0);
    expect(JSON.stringify(TEAMS_2026)).toBe(pristine);
    console.info('Year, series, custom starts/ACS/OVR, academy OVR (initial ' + prospect.rating +
      '), veteran OVR/aim, league retirements:', JSON.stringify(sample));
  });

  it('uses recorded evidence, stable identity after a move, weighted ACS, training and diminishing POT', () => {
    get().startNewCareer('xlg', 'life-input');
    // Exercise several fictional birth years without spoofing a documented professional.
    const p = { ...home().roster[0]!, id: 'fixture-development-player' };
    function project(age: number, games: number, acs: number, wins: number, scrims = 0, potential = 98) {
      const prospect: Player = { ...p, rating: 70, development: { birthYear: 2026 - age, potential, simulatedAge: false } };
      const roster = [prospect, ...home().roster.slice(1)];
      const matchReports: Record<string, MatchReport> = {};
      for (let i = 0; i < games; i++) {
        matchReports[i] = { year: 2026, id: 'm' + i, score: i < wins ? [2, 1] : [0, 2], maps: [],
          teamA: home(), teamB: get().teams.edg!,
          players: [['other:p:' + playerKey(p), p.handle, 'A', 40, 10, 18, 7, 5400, 31, 7, 1, 0, acs * 40]] };
      }
      const history = Array.from({ length: scrims }, () =>
        ({ report: { seasonYear: 2026, lineup: [p.id] } } as ScrimRecord));
      return settleDevelopment({ ...get(), teams: { ...get().teams, xlg: { ...home(), roster } },
        matchReports, scrimQuota: { ...get().scrimQuota, history } }).seasonReview.players[0]!;
    }
    const main = project(18, 14, 255, 11);
    expect(main.after.rating).toBe(75);
    expect(project(18, 14, 255, 11, 0, 71).after.rating).toBe(71);
    expect(project(18, 14, 180, 3).after.rating).toBeLessThan(project(18, 14, 180, 11).after.rating);
    expect(project(18, 14, 165, 6).after.rating).toBeLessThan(project(18, 14, 255, 6).after.rating);
    expect(project(18, 0, 0, 0).after.rating).toBe(70);
    expect(project(18, 0, 0, 0, 4).after.rating).toBe(71);
    const prime = project(24, 14, 245, 11);
    expect(prime.after.aim).toBe(prime.before.aim);
    expect(prime.after.leadership).toBe(prime.before.leadership + 1);
    expect([21,22,26,27].map(ageStage)).toEqual(['成长期','巅峰期','巅峰期','衰退期']);
  });

  it('promotes a local trainee before generating rookies and never consumes match entropy', () => {
    get().startNewCareer('xlg', 'life-replace');
    const elder = register(0, 'Retiring', 35);
    const next = register(1, 'Leaving', 35);
    expect(get().academyAction({ kind: 'scout', region: 'CN' }).ok).toBe(true);
    const academy = get().youthAcademy.players[0]!;
    const state = get();
    const random = vi.spyOn(Math, 'random');
    const one = settleDevelopment(state);
    expect(settleDevelopment(state)).toEqual(one);
    expect(random).not.toHaveBeenCalled();
    expect(get()).toBe(state);
    const roster = one.teams.xlg!.roster;
    expect(roster[0]!.id).toBe(academy.id);
    expect(roster[1]!.id).toContain('rookie-2027');
    expect(roster[1]!.agentPool.length).toBeGreaterThan(0);
    expect(roster.some(p => p.id === elder.id || p.id === next.id)).toBe(false);
    expect(one.youthAcademy.players).toHaveLength(0);
    expect(one.seasonReview.retirements).toBe(2);
    expect(one.teams.xlg!.budget).toBe(home().budget);
  });

  it('ages contracted reserves and unsigned veterans without awarding unplayed starts or losing deals', async () => {
    get().startNewCareer('xlg', 'life-bench');
    const empty = get().freeAgents[0]!;
    const reserve = { ...empty, id: 'fixture-developed-reserve', teamId: 'xlg',
      development: { birthYear: 2007, potential: 98, simulatedAge: false } };
    const free = { ...get().freeAgents[1]!, id: 'fixture-unsigned-veteran',
      development: { birthYear: 1996, potential: 97, simulatedAge: false } };
    const state = get();
    useCareerStore.setState({ teams: { ...state.teams, xlg: { ...home(), reserves: [reserve] } },
      freeAgents: [free, ...state.freeAgents.slice(2)] });
    get().startNextSeason();
    const row = get().seasonReview!.players.find(p => p.id === reserve.id)!;
    expect(row).toMatchObject({ place: '替补', age: 20, played: 0, won: 0 });
    expect(row.before).toEqual(row.after);
    const deal = get().transferMarket.contracts[playerKey(reserve)];
    expect(deal?.years).toBeGreaterThan(0);
    expect(get().freeAgents[0]!.aim).toBeLessThanOrEqual(free.aim - 2);
    await get().saveCurrentCareer();
    get().returnToLobby();
    expect(await get().loadCareerFromSlot('life-bench')).toBe(true);
    expect(home().reserves?.[0]?.rating).toBe(reserve.rating);
    expect(get().transferMarket.contracts[playerKey(reserve)]).toEqual(deal);
    expect(profile(get().freeAgents[0]!, 2027).age).toBe(31);
  });

  it('opens an unmodified pre-feature 2024 archive and settles only upon entering the next offseason', { timeout: 20_000 }, async () => {
    const slot = 'hist-2024:edg:career:life';
    get().startNewCareer('hist-2024:edg', slot);
    await get().saveCurrentCareer();
    const saved = (await loadCareerSnapshot(slot))!;
    expect(saved.seasonReview).toBeUndefined();
    await saveCareerSnapshot(saved);
    const first = get().teams['hist-2024:edg']!.roster[0]!;
    get().returnToLobby();
    expect(await get().loadCareerFromSlot(slot)).toBe(true);
    expect(get().seasonReview).toBeUndefined();
    expect(await loadCareerSnapshot(slot)).toEqual(saved);
    yearEnd();
    expect(get().openDynastyOffseason()).toBe(true);
    const review = get().seasonReview!;
    const p = get().teams['hist-2025:edg']!.roster[0]!;
    expect(profile(p, 2025).age).toBe(profile(first, 2024).age + 1);
    expect(review.players[0]!.after.rating).toBe(p.rating);
    expect(get().openDynastyOffseason()).toBe(false);
    get().completeDynastyOffseason();
    expect(get().seasonReview).toEqual(review);
    expect(get().simulateCurrentRound()).toBeDefined();
  });
});
