import { afterEach, describe, expect, it, vi } from 'vitest';
import { historicalEdition } from '../data/eras/historicalSeasons';
import { publishedBirth } from '../data/playerBiographies';
import { createSeededRng } from '../engine/SeededRng';
import { MatchSimulator } from '../engine';
import type { Player } from '../types';
import { dateContracts } from './contractMarket';
import { ageStage, profile, restorePublishedBirth, rookie, rosterAgeYear } from './playerDevelopment';
import { playerKey } from './playerRegions';
import { loadCareerSnapshot, saveCareerSnapshot } from './storage';
import { transferBook } from './transferEngine';
import { createSnapshotFromState, liveMatchScope, useCareerStore } from './useCareerStore';

// A documented subset tests the resolver independently of later audit imports.
const evidence = vi.hoisted(() => [
  { vlr: 'vlr-39357', handle: 's0pp', year: 2008, date: '2008-03-24',
    birthSource: 'https://liquipedia.net/valorant/S0pp', ids: ['fa-audit-s0pp', 'xlg-zeus'] },
  { vlr: 'vlr-12793', handle: 'xeus', year: 2004, birthSource: 'https://liquipedia.net/valorant/Xeus' },
  { vlr: 'vlr-15735', handle: 'KROSTALY', year: 2006, date: '2006-02-24',
    birthSource: 'https://liquipedia.net/valorant/KROSTALY' },
  { vlr: 'vlr-5568', handle: 'sociablEE', year: 1996, date: '1996-04-29',
    birthSource: 'https://liquipedia.net/valorant/SociablEE' },
  { vlr: 'vlr-76543210', handle: 'invalid', year: 2008, date: '2008-02-31',
    birthSource: 'https://example.com/unverified' },
]);
vi.mock('../data/playerBirthAuditV341.json', () => ({ default: evidence }));

const career = useCareerStore.getState;
const futId = 'hist-2026:fut';
const fut = historicalEdition(2026).playableTeams.find(t => t.id === futId)!;
const star = (handle: string) => fut.roster.find(p => p.handle === handle)!;
const years = [2024, 2025, 2026, 2027] as const;
afterEach(() => { career().resetStore(); vi.unstubAllGlobals(); });

describe('real ages and safe lifetime migration', () => {
  it('uses fixture-backed FUT evidence, the season year and identification, not player names or wall time', () => {
    for (const [handle, expected] of [['s0pp', [16,17,18,19]], ['xeus', [20,21,22,23]],
      ['KROSTALY', [18,19,20,21]], ['sociablEE', [28,29,30,31]]] as const) {
      const p = star(handle);
      expect(years.map(year => profile(p, year).age)).toEqual(expected);
      expect(profile(p, 2026).simulatedAge).toBe(false);
      expect(publishedBirth(p)?.birthSource).toMatch(/^https:\/\/liquipedia\.net\/valorant\//);
    }
    expect(publishedBirth(star('s0pp'))?.date).toBe('2008-03-24');
    expect(publishedBirth(star('xeus'))?.date).toBeUndefined(); // Conflicting day, verified year.
    expect(ageStage(profile(star('s0pp'),2026).age)).toBe('成长期');
    expect(ageStage(profile(star('sociablEE'),2026).age)).toBe('衰退期');
    expect(publishedBirth({ ...star('s0pp'), id: 'free-agent:p:fa-audit-s0pp' })?.year).toBe(2008);
    expect(publishedBirth({ ...star('s0pp'), id: 'another-s0pp' })).toBeUndefined();
    expect(publishedBirth({ ...star('s0pp'), handle: 'p0ppin' })).toBeUndefined();
    expect(publishedBirth({ ...star('s0pp'), id: 'hist-2028:s:p:vlr-76543210', handle: 'invalid' })).toBeUndefined();
    const realZeus = { ...star('s0pp'), id: 'team:p:xlg-zeus', handle: 'Zeus' };
    expect(publishedBirth(realZeus)?.date).toBe('2008-04-19'); // New aliases cannot steal a known ID.
    const historicAliases = years.slice(0, 3).flatMap(y => historicalEdition(y).playableTeams)
      .flatMap(t => t.roster).filter(p => playerKey(p) === 'vlr-21661');
    expect(historicAliases.some(p=>p.handle==='spike')).toBe(true);
    expect(historicAliases.every(p=>publishedBirth(p))).toBe(true);
  });

  it('advances the roster UI age with the active season even if a legacy team ID keeps its year', () => {
    const current = { activeSlotId: 'historical-career', seasonYear: 2028, teams: { [futId]: fut } };
    expect(profile(star('s0pp'),rosterAgeYear(current,futId)).age).toBe(20);
    expect(profile(star('s0pp'),rosterAgeYear({...current,activeSlotId:null},futId)).age).toBe(18);
    expect(rosterAgeYear(current,'hist-2025:edg')).toBe(2025);
  });

  it('leaves unsupported real records honest and never overrides a user-built identity', () => {
    const base = { ...star('s0pp'), development: { birthYear:1999, simulatedAge:false, potential:95 } };
    const unknown = { ...base, id: 'hist-2026:fut:p:vlr-123456789' };
    expect(restorePublishedBirth(unknown)).toBe(unknown);
    expect(profile(unknown,2026)).toMatchObject({ age:27, simulatedAge:true });
    const custom = { ...base, customProfile: { birthYear:2005 } };
    expect(restorePublishedBirth(custom)).toBe(custom);
    expect(profile(custom,2026)).toMatchObject({ age:21, simulatedAge:false });
  });

  it('repairs starter, reserve and free-agent age after actual load, not the frozen match or contracts', async () => {
    const storage = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem:(k:string)=>storage.get(k)??null, setItem:(k:string,v:string)=>storage.set(k,v),
      removeItem:(k:string)=>storage.delete(k) });
    const slot = futId + ':legacy-born-v341';
    career().startNewCareer(futId,slot);
    const start = career();
    const team = start.teams[futId]!;
    const bogus = (who: Player, simulatedAge: boolean) => ({...who, aim: 98, rating: 91,
      development: {birthYear:1995, simulatedAge, potential:97} });
    const signed = bogus(star('s0pp'),false);
    const reserve = bogus(star('KROSTALY'),true);
    const free = { ...bogus(star('sociablEE'),false), teamId:'free-agent', traits:['save_instinct'] as Player['traits'] };
    const changed = { ...team, roster:team.roster.map((p,i) =>
      p.id===signed.id ? signed : p.id===reserve.id || p.id===free.id ? rookie(team,p.role,2026,31+i) : p),
      reserves:[reserve] };
    const fixture = start.getNextUserMatch()!;
    const pool = start.pinHistoricalMatchPool(fixture.id);
    if (pool.kind !== 'ready') throw Error('No historical pool for the test fixture: ' + fixture.id);
    const live = new MatchSimulator({
      matchId:fixture.id,bestOf:fixture.bestOf, teamA:fixture.teamAId===futId ? changed : start.teams[fixture.teamAId!]!,
      teamB:fixture.teamBId===futId ? changed : start.teams[fixture.teamBId!]!, rng:createSeededRng('age-frozen'),
      mapOrder:pool.maps.slice(0,fixture.bestOf),
    }).exportSessionState(true)!;
    await career().saveCurrentCareer(); // Flush the normal pool autosave before installing the legacy fixture.
    const original = createSnapshotFromState(career())!;
    const teams = {...original.teams,[futId]:changed}, freeAgents = [free,...(original.freeAgents??[])];
    const state = {...career(),teams,freeAgents};
    const book = transferBook(state,original.transferMarket);
    const signedContracts = dateContracts({...state,transferMarket:book});
    await saveCareerSnapshot({ ...original, teams, freeAgents, transferMarket:signedContracts,
      activeLiveMatch:{...live,scope:liveMatchScope(start)} });
    const disk = await loadCareerSnapshot(slot);
    expect(await career().loadCareerFromSlot(slot)).toBe(true);
    const loaded = career();
    const patched = loaded.teams[futId]!;
    const values = [[patched.roster.find(p=>p.id===signed.id),signed,2008],
      [patched.reserves?.find(p=>p.id===reserve.id),reserve,2006], [loaded.freeAgents.find(p=>p.id===free.id),free,1996]] as const;
    for (const [player,before,year] of values)
      expect(player).toMatchObject({...before,development:{ ...before.development, birthYear:year, simulatedAge:false }});
    expect(loaded.transferMarket.contracts).toEqual(disk?.transferMarket?.contracts);
    expect(loaded.activeLiveMatch).toEqual(disk?.activeLiveMatch);
    expect(await loadCareerSnapshot(slot)).toEqual(disk);
    await loaded.saveCurrentCareer();
    expect((await loadCareerSnapshot(slot))?.teams[futId]?.roster.find(p=>p.id===signed.id)?.development?.birthYear).toBe(2008);
  });
});
