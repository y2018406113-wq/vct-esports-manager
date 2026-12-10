import { describe, expect, it, vi } from 'vitest';
import { resolveVctMapPool, type MapPoolResolution, type PoolScope } from '../data/eras/vctMapPools';
import * as officialRegistry from '../data/eras/vctMapPools';
import { MatchSimulator } from '../engine/SimulationLoop';
import type { MapId, ScheduleMatch } from '../types';
import { captureHistoricalMatchPool, fitsStrictMapOrder, readHistoricalMatchPool, scopeForHistoricalFixture } from './historicalMatchPool';
import { matchPoolForCareer, useCareerStore } from './useCareerStore';
import { loadCareerSnapshot } from './storage';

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
    expect(scopeForHistoricalFixture(2026,{...regional,region:undefined})).toBeNull();
    expect(scopeForHistoricalFixture(2026,{...regional,tournamentId:'STAGE_2_PLAYOFFS'})).toBeNull();
  });
  it('persists all seven official names, including Icebox as a score-only map after JSON reload', () => {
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
      s.saveActiveLiveMatch(live,slot);
      expect(useCareerStore.getState().activeLiveMatch?.bo3.mapOrder).toEqual(['ascent','bind','lotus']);
      const bad=structuredClone(live);
      bad.bo3.mapOrder[0]='summit';
      s.saveActiveLiveMatch(bad,slot);
      expect(useCareerStore.getState().activeLiveMatch?.bo3.mapOrder[0]).toBe('ascent');
      await s.saveCurrentCareer();
      s.startNewCareer('hist-2025:wolves','hist-2025:test-only-playable-control');
      expect(await s.loadCareerFromSlot(slot)).toBe(true);
      expect(useCareerStore.getState().activeLiveMatch?.bo3.mapOrder).toEqual(['ascent','bind','lotus']);
      expect(pool.kind==='ready' && pool.maps).not.toContain('summit');
      const outcome=s.simulateMatch(m.id,()=>0.65)!;
      expect(outcome.mapResults.length).toBeGreaterThanOrEqual(2);
      expect(outcome.mapResults.every(r=>pool.kind==='ready' && pool.maps.includes(r.mapId))).toBe(true);
    } finally {stub.mockRestore();}
  });
  it('persists one explicit fixture binding across real store save/load, sims on the locked pool and leaves preview fixtures alone',async()=>{
    const testSlot='hist-2025:test-pool-persistence';
    const s=useCareerStore.getState();
    startRegularSeason('hist-2025:fnc',testSlot);
    const m=s.getNextUserMatch()!;
    expect(m.region).toBe('EMEA');
    expect(matchPoolForCareer(useCareerStore.getState(),m.id)).toEqual({kind:'preview'});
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
    expect(matchPoolForCareer(useCareerStore.getState(),other.id)).toEqual({kind:'preview'});
    expect(s.simulateMatch(other.id,()=>0.3)).toBeTruthy();
    const next=s.getNextUserMatch()!;
    expect(s.pinHistoricalMatchPool(next.id)).toMatchObject({kind:'ready'});
    expect(s.simulateMatch(next.id,()=>0.3)).toBeTruthy();
    s.startNewCareer('edg','test-pool-classic');
    expect(useCareerStore.getState().historicalMapPools).toEqual({});
    expect(s.pinHistoricalMatchPool(m.id).kind).toBe('blocked');
  });
  it('never persists a pin that resolves blocked, and heals a poisoned saved snapshot back to preview',async()=>{
    const testSlot='hist-2025:test-pool-heal';
    const s=useCareerStore.getState();
    // Pacific stage-1 2025 has no verified pool: pinning must report blocked
    // yet leave the fixture on the playable preview pool.
    startRegularSeason('hist-2025:prx',testSlot);
    const m=s.getNextUserMatch()!;
    expect(m.region).toBe('Pacific');
    expect(s.pinHistoricalMatchPool(m.id)).toEqual({kind:'blocked',reason:'unverified'});
    expect(useCareerStore.getState().historicalMapPools[m.id]).toBeUndefined();
    expect(matchPoolForCareer(useCareerStore.getState(),m.id)).toEqual({kind:'preview'});
    expect(s.simulateMatch(m.id,()=>0.3)).toBeTruthy();
    // A save written by the old build may already carry a poisoned snapshot
    // (official: null). Loading it must heal back to preview, not stay blocked.
    startRegularSeason('hist-2025:fnc',testSlot);
    const f=s.getNextUserMatch()!;
    const poisoned=captureHistoricalMatchPool(2025,f,()=>({status:'unverified',scope:scopeForHistoricalFixture(2025,f)!}));
    expect(poisoned.official).toBeNull();
    useCareerStore.setState({historicalMapPools:{[f.id]:poisoned}});
    expect(readHistoricalMatchPool(2025,f,poisoned)).toEqual({kind:'blocked',reason:'unverified'});
    expect(matchPoolForCareer(useCareerStore.getState(),f.id)).toEqual({kind:'preview'});
    expect(s.simulateMatch(f.id,()=>0.3)).toBeTruthy();
    await s.saveCurrentCareer();
    s.startNewCareer('hist-2025:wolves','hist-2025:test-pool-heal-other');
    expect(await s.loadCareerFromSlot(testSlot)).toBe(true);
    expect(useCareerStore.getState().historicalMapPools[f.id]).toEqual(poisoned);
    expect(matchPoolForCareer(useCareerStore.getState(),f.id)).toEqual({kind:'preview'});
    const fresh=useCareerStore.getState().getNextUserMatch()!;
    expect(s.simulateMatch(fresh.id,()=>0.3)).toBeTruthy();
  });
});
