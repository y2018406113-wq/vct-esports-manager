import { describe, it, expect } from 'vitest';
import { createChampionsSeoul2024State } from '../../store/tournamentEngine';
import { useCareerStore } from '../../store/useCareerStore';
import { loadCareerSnapshot } from '../../store/storage';
import { historicalStartData } from './historicalSeasons';

const store = () => useCareerStore.getState();
const eid = (x:string) => 'hist-2024:'+x;
const seeded = () => {
  let n = 73;
  return () => {n=(Math.imul(n,1664525)+1013904223)>>>0;return n/2**32};
};
describe('Seoul as a historical invitation in the same career',()=>{
  it('uses the sixteen actual seeds, all eight opening series and no real-world results',()=>{
    const teams = Object.fromEntries(historicalStartData(eid('edg'))!.teams.map(t => [t.id, t]));
    const ch = createChampionsSeoul2024State(teams)!;
    expect(ch.qualifiers).toHaveLength(16);
    expect(ch.qualifiers.filter(q=>q.method==='CHAMPIONSHIP_POINTS').map(q=>q.teamId).sort()).toEqual(['blg','talon','sen','fut'].map(eid).sort());
    expect(ch.gslMatches).toHaveLength(20);
    expect(ch.gslMatches.filter(m=>m.round===1).map(m=>[m.teamAId,m.teamBId])).toEqual([
      ['fnc','blg'],['drx','kru'],['gen','sen'],['fpx','th'],['lev','talon'],['vit','te'],['edg','fut'],['g2','prx']
    ].map(xs=>xs.map(eid)));
    expect(ch.gslMatches.every(m=>m.status==='PENDING'&&!m.winnerId)).toBe(true);
    expect(createChampionsSeoul2024State({...teams,[eid('edg')]:undefined!})).toBeNull();
  });
  it('carries a 2024 EDG save from regular Stage 2 to simulated Worlds and back, keeping classic unchanged', async ()=>{
    store().resetStore();
    store().startNewCareer('edg','worlds-classic-control');
    await store().saveCurrentCareer();
    const classic=structuredClone(await loadCareerSnapshot('worlds-classic-control'));
    const slot=eid('worlds-e2e');
    store().startNewCareer(eid('edg'),slot);
    expect(store().proceedHistoricalChampions()).toBe(false);
    const rng=seeded();
    store().simulateAllRegularSeason(rng);
    expect(store().proceedHistoricalStage2()).toBe(true);
    expect(store().proceedHistoricalChampions()).toBe(false);
    store().simulateAllRegularSeason(rng);
    const regular=structuredClone(store().stage2Regular);
    await store().saveCurrentCareer();
    store().returnToLobby();
    expect(await store().loadCareerFromSlot(slot)).toBe(true);
    expect(store().proceedHistoricalChampions()).toBe(true);
    const opening=store().getNextUserMatch();
    expect(opening).toMatchObject({teamAId:eid('edg'),teamBId:eid('fut'),bestOf:3});
    expect(store().simulateNextUserMatch(rng)?.status).toBe('COMPLETED');
    await store().saveCurrentCareer();
    store().returnToLobby();
    expect(await store().loadCareerFromSlot(slot)).toBe(true);
    expect(store().phase).toBe('CHAMPIONS_SHANGHAI');
    expect(store().championsShanghai?.gslMatches.find(m=>m.id===opening?.id)?.status).toBe('COMPLETED');
    store().simulateCurrentStage(rng);
    expect(store().phase).toBe('COMPLETED');
    expect(store().championsShanghai?.gslMatches).toHaveLength(20);
    expect(store().championsShanghai?.playoffMatches).toHaveLength(14);
    expect(store().championsShanghai?.playoffMatches.find(m=>m.bracketSlot==='GF')).toMatchObject({bestOf:5,status:'COMPLETED'});
    expect(store().championTeamId).toMatch(/^hist-2024:/);
    expect(store().stage2Regular).toEqual(regular);
    await store().saveCurrentCareer();
    const champion = store().championTeamId;
    store().returnToLobby();
    expect(await store().loadCareerFromSlot(slot)).toBe(true);
    expect(store()).toMatchObject({phase:'COMPLETED',championTeamId:champion});
    expect(await loadCareerSnapshot('worlds-classic-control')).toEqual(classic);
  },25000);
});
