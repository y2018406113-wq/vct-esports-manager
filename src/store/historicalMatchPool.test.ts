import { legacyScoreFixture } from '../engine/legacyScoreFixture';
import { describe, expect, it, vi } from 'vitest';
import { resolveVctMapPool, type MapPoolResolution, type PoolScope } from '../data/eras/vctMapPools';
import * as officialRegistry from '../data/eras/vctMapPools';
import { historicalStartData } from '../data/eras/historicalSeasons';
import { MatchSimulator } from '../engine/SimulationLoop';
import type { MapId, ScheduleMatch } from '../types';
import { captureHistoricalMatchPool, fitsStrictMapOrder, readHistoricalMatchPool, scopeForHistoricalFixture } from './historicalMatchPool';
import { liveMatchScope, matchPoolForCareer, useCareerStore } from './useCareerStore';
import { loadCareerSnapshot } from './storage';
import { simulateSingleMapScore } from './tournamentEngine';

const globalFixture = {id:'hist-2024:official-final',stage:'CHAMPIONS_PLAYOFFS',tournamentId:'CHAMPIONS_SHANGHAI'} as const;
const readySyntheticLookup = (scope: PoolScope): MapPoolResolution => {
  const maps: MapId[] = ['ascent','abyss','bind','haven','lotus','sunset','corrode'];
  return { status:'ready', playable:maps, pool:{ id:'test-only-v1', scope, source:'synthetic test fixture', section:'not tournament evidence', maps } };
};

function startRegularSeason(teamId: string, slot: string) {
  const store = useCareerStore.getState();
  store.startNewCareer(teamId, slot);
  store.simulateCurrentStage();
  store.simulateCurrentStage();
  expect(useCareerStore.getState().phase).toBe('STAGE_1_REGULAR');
}

describe('fixture-bound historical map pools', () => {
  it('maps year-relative engine slots to the right global competition, not the modern venue', () => {
    expect(captureHistoricalMatchPool(2024,globalFixture).official?.id).toBe('2024-champions-seoul-v1');
    const masters = {...globalFixture,stage:'MASTERS_SWISS',tournamentId:'MASTERS_SANTIAGO'} as const;
    expect(captureHistoricalMatchPool(2024,masters).official?.id).toBe('2024-masters-madrid-v1');
    expect(captureHistoricalMatchPool(2024,{...masters,tournamentId:'MASTERS_LONDON'}).official?.id).toBe('2024-masters-shanghai-v1');
    expect(scopeForHistoricalFixture(2025,globalFixture)).toBeNull();
    expect(scopeForHistoricalFixture(2024,{...masters,stage:'KICKOFF'})).toBeNull();
  });
  it('does not invent a region, cross phases or guess a competition patch', () => {
    const regional = {id:'hist-2026:pacific',stage:'REGULAR_SEASON',tournamentId:'STAGE_2_REGULAR',region:'Pacific'} as const;
    const scope = scopeForHistoricalFixture(2026,regional);
    expect(scope).toEqual({year:2026,region:'pacific',event:'stage-2',phase:'regular'});
    expect(resolveVctMapPool(scope!).status).toBe('unverified');
    const actual = {...regional, originalFixture: {sourceId: '698895', sourceUrl: 'https://www.vlr.gg/698895/'} };
    expect(scopeForHistoricalFixture(2026, actual)).toMatchObject({patch: '13.01'});
    expect(captureHistoricalMatchPool(2026, actual).official?.id).toBe('2026-pacific-stage-2-regular-13.01-v1');
    expect(scopeForHistoricalFixture(2026,{...regional,region:undefined})).toBeNull();
    expect(scopeForHistoricalFixture(2026,{...regional,tournamentId:'STAGE_2_PLAYOFFS'})).toBeNull();
  });
  it('persists all seven official names, including Icebox after JSON reload', () => {
    const captured = captureHistoricalMatchPool(2024,globalFixture);
    expect(captured.official?.maps).toHaveLength(7);
    expect(captured.official?.competitionPatch).toBe('9.02');
    expect(Object.isFrozen(captured.official?.maps)).toBe(true);
    const restored=JSON.parse(JSON.stringify(captured));
    const result=readHistoricalMatchPool(2024,globalFixture,restored);
    expect(result).toEqual({kind:'ready',maps:['abyss','ascent','bind','haven','icebox','lotus','sunset']});
    expect(fitsStrictMapOrder(result,['ascent','haven','icebox'],3,true)).toBe(true);
    expect(fitsStrictMapOrder(result,['ascent','haven','summit'],3,true)).toBe(false);
    for(const corrupt of [null,{}, {...restored,fixtureId:'wrong'}, {...restored,scope:{...restored.scope,year:2025}},
      {...restored,official:{...restored.official,id:'new-revision'}}, {...restored,official:{...restored.official,competitionPatch:'9.03'}},
      {...restored,official:{...restored.official,maps:['ascent','bind','corrode','haven','lotus','summit','sunset']}}]){
      expect(readHistoricalMatchPool(2024,globalFixture,corrupt)).toEqual({kind:'blocked',reason:'invalid-snapshot'});
    }
  });
  it('uses a locked playable order without borrowing the active pool (synthetic registry only)', () => {
    const saved = JSON.parse(JSON.stringify(captureHistoricalMatchPool(2024,globalFixture,readySyntheticLookup)));
    const result = readHistoricalMatchPool(2024,globalFixture,saved,readySyntheticLookup);
    expect(result.kind).toBe('ready');
    expect(fitsStrictMapOrder(result,['ascent','bind','lotus'],3,true)).toBe(true);
    expect(fitsStrictMapOrder(result,['ascent','bind'],3,false)).toBe(true);
    for(const order of [['ascent','bind'],['ascent','bind','summit'],['ascent','bind','bind']]){
      expect(fitsStrictMapOrder(result,order as MapId[],3,true)).toBe(false);
    }
    expect(readHistoricalMatchPool(2024,globalFixture,saved)).toEqual({kind:'blocked',reason:'invalid-snapshot'});
  });
  it.each([2024, 2025, 2026] as const)('matches every %i regular fixture to its own competition', (year) => {
    const {stage1, stage2} = historicalStartData(`hist-${year}:edg`)!;
    const pendingReview = [...stage1, ...stage2].filter(f => captureHistoricalMatchPool(year, f).official === null);
    expect(pendingReview).toHaveLength(0);
  });
  it('plumbs one synthetic approved pool into the real store simulator and isolates saved checkpoints from corrupt map orders',async()=>{
    const stub=vi.spyOn(officialRegistry,'resolveVctMapPool').mockImplementation(readySyntheticLookup);
    try {
      const s=useCareerStore.getState(), slot='hist-2025:test-only-playable-pool';
      startRegularSeason('hist-2025:fnc',slot);
      const m=s.getNextUserMatch()!, {teams}=useCareerStore.getState();
      const pool=s.pinHistoricalMatchPool(m.id);
      expect(pool.kind).toBe('ready');
      const sim=new MatchSimulator({matchId:m.id,teamA:teams[m.teamAId!]!,teamB:teams[m.teamBId!]!,
        bestOf:m.bestOf,mapOrder:['ascent','bind','lotus']});
      const live=sim.exportResumeState(true)!;
      expect(live).toBeTruthy();
      const scope = liveMatchScope(useCareerStore.getState());
      s.saveActiveLiveMatch(live,scope);
      expect(useCareerStore.getState().activeLiveMatch?.bo3.mapOrder).toEqual(['ascent','bind','lotus']);
      const bad=structuredClone(live);
      bad.bo3.mapOrder[0]='summit';
      s.saveActiveLiveMatch(bad,scope);
      expect(useCareerStore.getState().activeLiveMatch?.bo3.mapOrder[0]).toBe('ascent');
      await s.saveCurrentCareer();
      s.startNewCareer('hist-2025:wolves','hist-2025:test-only-playable-control');
      expect(await s.loadCareerFromSlot(slot)).toBe(true);
      expect(useCareerStore.getState().activeLiveMatch?.bo3.mapOrder).toEqual(['ascent','bind','lotus']);
      expect(pool.kind==='ready' && pool.maps).not.toContain('summit');
      expect(s.simulateMatch(m.id,()=>0.65)).toBeNull();
      expect(useCareerStore.getState().activeLiveMatch?.matchId).toBe(m.id);
      // Only an explicit release of the synthetic checkpoint allows the
      // independent score simulation to exercise the pinned pool below.
      s.clearActiveLiveMatch(m.id,scope);
      const outcome=s.simulateMatch(m.id,()=>0.65)!;
      expect(outcome.mapResults.length).toBeGreaterThanOrEqual(2);
      expect(outcome.mapResults.every(r=>pool.kind==='ready' && pool.maps.includes(r.mapId))).toBe(true);
    } finally {stub.mockRestore();}
  });
  it('matches verified pools before pinning and persists the explicit binding only for its fixture',async()=>{
    const testSlot='hist-2025:test-pool-persistence';
    const s=useCareerStore.getState();
    startRegularSeason('hist-2025:fnc',testSlot);
    const m=s.getNextUserMatch()!;
    expect(m.region).toBe('EMEA');
    expect(matchPoolForCareer(useCareerStore.getState(),m.id)).toMatchObject({kind:'ready', maps:expect.arrayContaining(['fracture','pearl'])});
    expect(useCareerStore.getState().historicalMapPools[m.id]).toBeUndefined();
    // Fracture and Pearl are registered (score-only), so the EMEA stage-1
    // pool now pins ready instead of bricking the fixture as blocked.
    const pinned=s.pinHistoricalMatchPool(m.id);
    expect(pinned.kind).toBe('ready');
    expect(pinned.kind==='ready' && pinned.maps).toEqual(expect.arrayContaining(['fracture','pearl']));
    const a=useCareerStore.getState().historicalMapPools[m.id];
    expect(a?.official?.id).toBe('2025-emea-stage-1-v1');
    expect(s.recordManualMatchResult(m.id,[])).toBeNull();
    expect(s.simulateMatch(m.id,()=>0.3)).toBeTruthy();
    await s.saveCurrentCareer();
    const snapshot=await loadCareerSnapshot(testSlot);
    expect(snapshot?.historicalMapPools?.[m.id]).toEqual(a);
    s.startNewCareer('hist-2025:wolves','hist-2025:test-pool-other');
    expect(useCareerStore.getState().historicalMapPools).toEqual({});
    expect(await s.loadCareerFromSlot(testSlot)).toBe(true);
    expect(matchPoolForCareer(useCareerStore.getState(),m.id)).toMatchObject({kind:'ready'});
    const other=useCareerStore.getState().stage1Regular.find(x=>x.id!==m.id && x.teamAId && x.teamBId) as ScheduleMatch;
    expect(matchPoolForCareer(useCareerStore.getState(),other.id)).toMatchObject({kind:'ready'});
    expect(useCareerStore.getState().historicalMapPools[other.id]).toBeUndefined();
    expect(s.simulateMatch(other.id,()=>0.3)).toBeTruthy();
    const next=s.getNextUserMatch()!;
    expect(s.pinHistoricalMatchPool(next.id)).toMatchObject({kind:'ready'});
    expect(s.simulateMatch(next.id,()=>0.3)).toBeTruthy();
    s.startNewCareer('edg','test-pool-classic');
    expect(useCareerStore.getState().historicalMapPools).toEqual({});
    expect(s.pinHistoricalMatchPool(m.id).kind).toBe('blocked');
  });
  it('keeps unverified games playable and recovers a poisoned pin using only verified evidence',async()=>{
    const testSlot='hist-2026:test-pool-heal';
    const s=useCareerStore.getState();
    startRegularSeason('hist-2026:edg',testSlot);
    const m=s.getNextUserMatch()!;
    expect(m.region).toBe('CN');
    const unresolved = vi.spyOn(officialRegistry, 'resolveVctMapPool')
      .mockReturnValue({ status: 'unverified', scope: scopeForHistoricalFixture(2026, m)! });
    try {
      expect(s.pinHistoricalMatchPool(m.id)).toEqual({kind:'blocked',reason:'unverified'});
      expect(useCareerStore.getState().historicalMapPools[m.id]).toBeUndefined();
      expect(matchPoolForCareer(useCareerStore.getState(),m.id)).toEqual({kind:'unverified'});
      expect(s.simulateMatch(m.id,()=>0.3)).toMatchObject({status:'COMPLETED',historicalMapPoolId:null});
    } finally {
      unresolved.mockRestore();
    }
    const knownSlot='hist-2025:test-pool-heal';
    startRegularSeason('hist-2025:fnc',knownSlot);
    const f=s.getNextUserMatch()!;
    const poisoned=captureHistoricalMatchPool(2025,f,()=>({status:'unverified',scope:scopeForHistoricalFixture(2025,f)!}));
    expect(poisoned.official).toBeNull();
    useCareerStore.setState({historicalMapPools:{[f.id]:poisoned}});
    expect(readHistoricalMatchPool(2025,f,poisoned)).toEqual({kind:'blocked',reason:'unverified'});
    expect(matchPoolForCareer(useCareerStore.getState(),f.id)).toMatchObject({kind:'ready'});
    expect(s.simulateMatch(f.id,()=>0.3)?.mapResults.every(r=>['ascent','fracture','haven','icebox','lotus','pearl','split'].includes(r.mapId))).toBe(true);
    await s.saveCurrentCareer();
    s.startNewCareer('hist-2025:wolves','hist-2025:test-pool-heal-other');
    expect(await s.loadCareerFromSlot(knownSlot)).toBe(true);
    expect(useCareerStore.getState().historicalMapPools[f.id]).toEqual(poisoned);
    expect(matchPoolForCareer(useCareerStore.getState(),f.id)).toMatchObject({kind:'ready'});
    const fresh=useCareerStore.getState().getNextUserMatch()!;
    expect(s.simulateMatch(fresh.id,()=>0.3)).toBeTruthy();
  });

  it('keeps a score-only map and the real next map in a mixed series checkpoint',async()=>{
    const slot = 'hist-2025:mixed-checkpoint';
    startRegularSeason('hist-2025:edg',slot);
    const state = useCareerStore.getState();
    const m = state.getNextUserMatch()!;
    const teamA = state.teams[m.teamAId!]!, teamB = state.teams[m.teamBId!]!;
    const restore = legacyScoreFixture('icebox');
    const scoreOnlyMap = (id: MapId) => simulateSingleMapScore(teamA, teamB, id, () => 0.35);
    const sim = new MatchSimulator({matchId:m.id,teamA,teamB,bestOf:3,mapOrder:['icebox','ascent','lotus'],scoreOnlyMap});
    expect(sim.getSnapshot().map.id).toBe('ascent');
    expect(sim.getSeriesMapResults().map(map=>map.mapId)).toEqual(['icebox']);
    state.saveActiveLiveMatch(sim.exportResumeState(true)!, liveMatchScope(state));
    await state.saveCurrentCareer();
    state.returnToLobby();
    expect(await state.loadCareerFromSlot(slot)).toBe(true);
    const live = useCareerStore.getState().activeLiveMatch!;
    expect(live.historicalMapPool?.official?.id).toBe('2025-cn-stage-1-v1');
    restore();
    const restored = MatchSimulator.restore(live, scoreOnlyMap);
    expect(restored.getSnapshot().map.id).toBe('ascent');
    expect(restored.getSeriesMapResults()).toEqual(sim.getSeriesMapResults());
  });
});
