import { captureHistoricalMatchPool, readHistoricalMatchPool } from '../../store/historicalMatchPool';
import { describe, it, expect } from 'vitest';
import { createChampionsSeoul2024State } from '../../store/tournamentEngine';
import { useCareerStore } from '../../store/useCareerStore';
import { loadCareerSnapshot, saveCareerSnapshot } from '../../store/storage';
import { historicalStartData } from './historicalSeasons';

const store = () => useCareerStore.getState();
const eid = (x:string) => 'hist-2024:'+x;
const seeded = () => {
  let n = 73;
  return () => {n=(Math.imul(n,1664525)+1013904223)>>>0;return n/2**32};
};
describe('Seoul career seeding and legacy invitations',()=>{
  it('uses the sixteen actual seeds, all eight opening series and no real-world results',()=>{
    const teams = Object.fromEntries(historicalStartData(eid('edg'))!.teams.map(t => [t.id, t]));
    const ch = createChampionsSeoul2024State(teams)!;
    expect(ch.qualifiers.map(q=>q.teamId)).toEqual([
      'edg','fpx','te','blg','gen','drx','prx','talon','lev','g2','kru','sen','fnc','vit','th','fut'
    ].map(eid));
    expect(ch.qualifiers.filter(q=>q.method==='CHAMPIONSHIP_POINTS').map(q=>q.teamId).sort()).toEqual(['blg','talon','sen','fut'].map(eid).sort());
    expect(ch.gslMatches).toHaveLength(20);
    expect(ch.gslMatches.filter(m=>m.round===1).map(m=>[m.teamAId,m.teamBId])).toEqual([
      ['fnc','blg'],['drx','kru'],['gen','sen'],['fpx','th'],['lev','talon'],['vit','te'],['edg','fut'],['g2','prx']
    ].map(xs=>xs.map(eid)));
    expect(ch.gslMatches.every(m=>m.status==='PENDING'&&!m.winnerId)).toBe(true);
    expect(createChampionsSeoul2024State({...teams,[eid('edg')]:undefined!})).toBeNull();
  });
  it('repairs an unplayed old Seoul draw in memory, but never redraws a started group', async () => {
    const slot = eid('legacy-unopened-draw');
    const rng = seeded();
    store().startNewCareer(eid('edg'), slot);
    for (let stage = 0; stage < 7; stage++) store().simulateCurrentStage(rng);
    await store().saveCurrentCareer();
    const saved = structuredClone((await loadCareerSnapshot(slot))!);
    const fixed = createChampionsSeoul2024State(saved.teams)!;
    // A played final won by the non-invited team must outrank the actual 2024 invite.
    const final = saved.stage2Playoffs!.CN.find(m => m.bracketSlot === 'GF')!;
    const champion = final.winnerId!;
    const swap = (id: string | null) => id === champion ? eid('tec') : id === eid('tec') ? champion : id;
    for (const game of saved.stage2Playoffs!.CN) {
      game.teamAId = swap(game.teamAId);
      game.teamBId = swap(game.teamBId);
      game.winnerId = swap(game.winnerId);
      if (game.loserId) game.loserId = swap(game.loserId);
    }
    saved.championsShanghai = fixed;
    await saveCareerSnapshot(saved);
    store().returnToLobby();
    expect(await store().loadCareerFromSlot(slot)).toBe(true);
    const repaired = structuredClone(store().championsShanghai!);
    expect(repaired.circuit2024).toBe(true);
    expect(repaired.qualifiers.find(q => q.region === 'CN' && q.seed === 1)?.teamId).toBe(eid('tec'));
    expect(repaired.gslGroups.D[0]).toBe(eid('tec'));
    expect(repaired.gslMatches.find(m => m.gslGroup === 'D' && m.bracketSlot === 'GSL_OP1')?.teamAId).toBe(eid('tec'));
    expect((await loadCareerSnapshot(slot))!.championsShanghai).toEqual(fixed);
    store().returnToLobby();
    expect(await store().loadCareerFromSlot(slot)).toBe(true);
    expect(store().championsShanghai).toEqual(repaired);

    useCareerStore.setState({ championsShanghai: structuredClone(fixed) });
    store().simulateCurrentRound(rng);
    const started = structuredClone(store().championsShanghai!);
    expect(started.gslMatches.some(m => m.status === 'COMPLETED')).toBe(true);
    await store().saveCurrentCareer();
    store().returnToLobby();
    expect(await store().loadCareerFromSlot(slot)).toBe(true);
    expect(store().championsShanghai).toEqual(started);
  });

  it('seeds Seoul from the played Stage 2 podium and next points team and restores independent saves', async ()=>{
    store().resetStore();
    store().startNewCareer('edg','worlds-classic-control');
    await store().saveCurrentCareer();
    const classic=structuredClone(await loadCareerSnapshot('worlds-classic-control'));
    const slot=eid('worlds-e2e');
    store().startNewCareer(eid('edg'),slot);
    expect(store().phase).toBe('KICKOFF');
    expect(store().proceedHistoricalChampions()).toBe(false);
    expect(store().proceedHistoricalMasters()).toBe(false);
    const rng=seeded();
    const finish=(from:string,to:string)=>{
      expect(store().phase).toBe(from);
      store().simulateCurrentStage(rng);
      expect(store().phase).toBe(to);
    };
    finish('KICKOFF','MASTERS_SANTIAGO');
    for(const games of Object.values(store().kickoffBrackets!)) expect(games).toHaveLength(19);
    expect(Object.keys(store().mastersSantiago?.swissRecords??{})).toHaveLength(8);
    expect(store().mastersSantiago?.topSeeds).toHaveLength(0);
    expect(store().mastersSantiago?.swissMatches.every(m=>store().teams[m.teamAId!]?.region!==store().teams[m.teamBId!]?.region)).toBe(true);
    await store().saveCurrentCareer();
    store().returnToLobby();
    expect(await store().loadCareerFromSlot(slot)).toBe(true);
    finish('MASTERS_SANTIAGO','STAGE_1_REGULAR');
    expect(store().mastersSantiago?.swissMatches).toHaveLength(10);
    expect(store().mastersSantiago?.playoffMatches).toHaveLength(6);
    finish('STAGE_1_REGULAR','STAGE_1_PLAYOFFS');
    expect(store().stage1Regular).toHaveLength(120);
    for(const games of Object.values(store().stage1Playoffs!)) expect(games).toHaveLength(8);
    finish('STAGE_1_PLAYOFFS','MASTERS_LONDON');
    expect(Object.keys(store().mastersLondon?.swissRecords??{})).toHaveLength(8);
    expect(store().mastersLondon?.topSeeds).toHaveLength(4);
    finish('MASTERS_LONDON','STAGE_2_REGULAR');
    expect(store().mastersLondon?.playoffMatches).toHaveLength(14);
    finish('STAGE_2_REGULAR','STAGE_2_PLAYOFFS');
    expect(store().stage2Regular).toHaveLength(100);
    const cnPlayoff = store().stage2Playoffs!.CN[0]!;
    const cnRegular = store().stage2Regular.find(m=>m.region==='CN')!;
    const pacificPlayoff = store().stage2Playoffs!.Pacific[0]!;
    const officialPool = captureHistoricalMatchPool(2024,cnPlayoff);
    expect(officialPool.official).toMatchObject({id:'2024-cn-stage-2-playoffs-v1',competitionPatch:'9.00'});
    expect(readHistoricalMatchPool(2024,cnPlayoff,JSON.parse(JSON.stringify(officialPool))))
      .toEqual({kind:'ready',maps:['abyss','ascent','bind','haven','icebox','lotus','sunset']});
    expect(captureHistoricalMatchPool(2024,cnRegular).official?.id).toMatch(/^2024-cn-stage-2-regular-w/);
    expect(captureHistoricalMatchPool(2024,cnRegular).official?.maps).not.toContain('abyss');
    expect(captureHistoricalMatchPool(2024,pacificPlayoff).official).toMatchObject({id:'2024-pacific-stage-2-playoffs-v1',competitionPatch:'9.00'});
    expect(store().championsShanghai).toBeNull();
    finish('STAGE_2_PLAYOFFS','CHAMPIONS_SHANGHAI');
    const ch=store().championsShanghai!;
    expect(new Set(ch.qualifiers.map(q=>q.teamId)).size).toBe(16);
    expect(ch.gslMatches).toHaveLength(20);
    for(const region of ['CN','Pacific','Americas','EMEA'] as const) {
      const q=ch.qualifiers.filter(x=>x.region===region);
      expect(q.map(x=>x.method)).toEqual(['STAGE_2_DIRECT','STAGE_2_DIRECT','STAGE_2_DIRECT','CHAMPIONSHIP_POINTS']);
      const points=store().getChampionshipPointsBoard(region);
      const stage2=store().stage2Playoffs![region];
      const gf=stage2.find(m=>m.bracketSlot==='GF')!;
      const lower=stage2.find(m=>m.bracketSlot==='LB_F')!;
      const topThree=[gf.winnerId,gf.loserId,lower.loserId];
      expect(q.map(x=>x.seed)).toEqual([1,2,3,4]);
      expect(q.map(x=>x.teamId)).toEqual([...topThree,points.find(row=>!topThree.includes(row.teamId))?.teamId]);
      expect(points.filter(row=>row.qualificationStatus==='STAGE_2_DIRECT').map(row=>row.teamId)).toEqual(expect.arrayContaining(topThree));
      expect(points.find(row=>row.qualificationStatus==='POINTS_QUALIFIED')?.teamId).toBe(points.find(row=>!topThree.includes(row.teamId))?.teamId);
    }
    for(const group of Object.values(ch.gslGroups)) expect(new Set(group.map(t=>store().teams[t]?.region)).size).toBe(4);
    store().simulateCurrentRound(rng);
    const mid=structuredClone(store().championsShanghai!);
    expect(mid.gslMatches.filter(m=>m.status==='COMPLETED')).toHaveLength(8);
    await store().saveCurrentCareer();
    store().returnToLobby();
    expect(await store().loadCareerFromSlot(slot)).toBe(true);
    expect(store().championsShanghai).toEqual(mid);
    finish('CHAMPIONS_SHANGHAI','COMPLETED');
    expect(store().championsShanghai?.gslMatches).toEqual(expect.arrayContaining(mid.gslMatches.filter(m=>m.status==='COMPLETED')));
    expect(store().championsShanghai?.playoffMatches).toHaveLength(14);
    expect(store().championsShanghai?.playoffMatches.find(m=>m.bracketSlot==='GF')).toMatchObject({bestOf:5,status:'COMPLETED'});
    const historic=store();
    const all=[...Object.values(historic.kickoffBrackets!).flat(),...historic.stage1Regular,...historic.stage2Regular,
      ...Object.values(historic.stage1Playoffs!).flat(),...Object.values(historic.stage2Playoffs!).flat(),
      ...historic.mastersSantiago!.swissMatches,...historic.mastersSantiago!.playoffMatches,
      ...historic.mastersLondon!.swissMatches,...historic.mastersLondon!.playoffMatches,
      ...historic.championsShanghai!.gslMatches,...historic.championsShanghai!.playoffMatches];
    const scored=all.flatMap(m=>m.mapResults.map(r=>r.mapId));
    expect(all.length).toBeGreaterThan(300);
    expect(scored).toContain('icebox');
    expect(scored).not.toContain('summit');
    expect(scored).not.toContain('corrode');
    const seoul=historic.championsShanghai!.playoffMatches.flatMap(m=>m.mapResults.map(r=>r.mapId));
    expect(seoul.every(id=>['abyss','ascent','bind','haven','icebox','lotus','sunset'].includes(id))).toBe(true);
    expect(store().championTeamId).toMatch(/^hist-2024:/);
    expect(store().championshipHistory).toHaveLength(1);
    expect(store().championshipHistory[0]).toMatchObject({seasonYear:2024,championTeamId:store().championTeamId});
    expect(store().championshipHistory[0]?.invitationReplay).toBeFalsy();
    expect(store().championshipHistory[0]?.finalPoints?.some(row=>row.totalPoints>0)).toBe(true);
    await store().saveCurrentCareer();
    const champion=store().championTeamId;
    store().returnToLobby();
    expect(await store().loadCareerFromSlot(slot)).toBe(true);
    expect(store()).toMatchObject({phase:'COMPLETED',championTeamId:champion});
    expect(await loadCareerSnapshot('worlds-classic-control')).toEqual(classic);
  },25000);
});
