import { afterEach, describe, expect, it } from 'vitest';
import { MAP_IDS } from '../data/maps';
import type { MapScoreRecord, ScheduleMatch, Team } from '../types';
import { challengersMapPool, createChallengers, nextChallengersFixture, simulateChallengersFixture } from './challengers';
import { admitGrassroots, buildGrassrootsSquad, buildRetention, finishRetention, grassrootsPremierDecision, GRASSROOTS_OPENING_FUNDS } from './grassroots';
import { playerKey } from './playerRegions';
import { exportSaveJson, parseSaveTransfer } from './saveTransfer';
import { contractOf } from './transferEngine';
import { createSnapshotFromState, getActiveStageMatches, useCareerStore } from './useCareerStore';

const get=useCareerStore.getState;
const config={region:'CN',name:'惊涛训练队',shortName:'TIDE',primaryColor:'#194073',secondaryColor:'#E4A54D'} as const;
const snapshot=()=>createSnapshotFromState(get())!;
const mapResults=(m:ScheduleMatch,winner:string):MapScoreRecord[]=>Array.from({length:Math.ceil(m.bestOf/2)},(_,i)=>({
  mapId:MAP_IDS[i]!,teamAScore:m.teamAId===winner?13:3,teamBScore:m.teamBId===winner?13:3,winnerId:winner,mvpPlayerId:'',
}));
afterEach(()=>get().resetStore());

describe('grassroots save and fictional seat lifecycle',()=>{
  it('opens a branded save with exactly three low-wage locals and two youth starters, then round-trips',async()=>{
    const plan=buildGrassrootsSquad(config)!;
    expect(buildGrassrootsSquad(config)).toEqual(plan);
    expect(plan.origins).toEqual(['低薪自由人','低薪自由人','低薪自由人','本队青训','本队青训']);
    expect(get().startGrassrootsCareer({...config,region:'EMEA'},plan)).toMatchObject({ok:false});
    expect(get().phase).toBe('LOBBY');
    expect(get().startGrassrootsCareer(config,plan)).toMatchObject({ok:true});
    const initial=get(), home=initial.teams[initial.userTeamId!]!;
    expect(initial.phase).toBe('CHALLENGERS');
    expect(home.roster).toBe(plan.team.roster);
    expect(home).toMatchObject({name:config.name,shortName:config.shortName,region:config.region,roster:expect.any(Array)});
    expect(home.roster.every(p=>p.residencyRegion==='CN')).toBe(true);
    expect(home.roster.map(p=>contractOf(initial.transferMarket,p).salary)).toEqual(plan.wages);
    expect(initial.clubFinance.balance).toBe(GRASSROOTS_OPENING_FUNDS);
    expect(initial.kickoffBrackets).toBeNull();
    expect(Object.keys(initial.challengers!.regions)).toHaveLength(4);
    const fixture=nextChallengersFixture(initial.challengers!,home.id)!;
    expect(simulateChallengersFixture(initial.challengers!,fixture.id))
      .toEqual(simulateChallengersFixture(initial.challengers!,fixture.id));
    expect(initial.simulateChallengersFixture(fixture.id)).toMatchObject({ok:true});
    const before=await parseSaveTransfer(await exportSaveJson(snapshot()));
    expect(before.challengers?.regions.CN.reports[fixture.id]?.players).toHaveLength(10);
    await get().saveCurrentCareer();
    expect(await get().loadCareerFromSlot(before.slotId)).toBe(true);
    expect(get().grassroots?.teamId).toBe(home.id);
    expect(get().challengers?.regions.CN.reports[fixture.id]).toBeDefined();
    const current=get(), own=current.teams[home.id]!;
    const upcoming=nextChallengersFixture(current.challengers!,home.id)!;
    useCareerStore.setState({teams:{...current.teams,[home.id]:{...own,roster:own.roster.slice(0,4)}}});
    expect(get().simulateChallengersFixture(upcoming.id).message).toContain('五名合法首发');
    expect(get().prepareChallengersMatch(upcoming.id).message).toContain('五名合法首发');
    expect(get().activeChallengersMatch).toBeUndefined();
    expect(get().challengers?.regions.CN.reports[upcoming.id]).toBeUndefined();
    const ordered = {...own,roster:[...own.roster].reverse()};
    useCareerStore.setState({teams:{...get().teams,[home.id]:ordered}});
    expect(get().prepareChallengersMatch(upcoming.id).ok).toBe(true);
    const resumed=get().activeChallengersMatch!;
    expect((resumed.controlledSide==='A'?resumed.teamA:resumed.teamB).roster.map(playerKey)).toEqual(ordered.roster.map(playerKey));
    const other=createChallengers(initial.seasonYear);
    expect(other.regions.CN.entries[home.id]).toBeUndefined();
  });

  it('qualifies from seeded Challengers playoffs, wins Ascension, and is relegated after a real VCT BO3',async()=>{
    expect(get().startGrassrootsCareer({...config,name:'惊涛训练队1'}).ok).toBe(true);
    // Keep the original seeded promotion fixture on the no-decay path; map-form modes have their own regressions.
    get().setCareerDifficulty('relaxed');
    const user=get().userTeamId!, slot=get().activeSlotId!, founding=get().teams[user]!.roster.map(playerKey);
    for (let i=0;i<20&&get().challengers!.regions.CN.phase!=='complete';i++) {
      const round=get().advanceChallengersRound('CN');
      expect(round.ok,round.message).toBe(true);
    }
    const lower=get().challengers!.regions.CN;
    expect(lower.fixtures.some(m=>m.tierStage==='playoffs'&&(m.teamAId===user||m.teamBId===user))).toBe(true);
    expect(lower.ascensionWinnerId).toBe(user);
    expect(get().advanceGrassrootsSeason().ok).toBe(true);
    const promoted=get();
    expect(promoted.grassroots?.seat).toMatchObject({enteredYear:2027,expiresAfter:2028});
    expect(promoted.phase).toBe('KICKOFF');
    expect(promoted.challengers?.regions.CN.entries[user]).toBeUndefined();
    expect(Object.keys(promoted.teams)).toHaveLength(48);
    expect(promoted.teams[promoted.grassroots!.seat!.displacedTeam.id]).toBeUndefined();
    expect(promoted.teams[user]!.roster.map(playerKey)).toEqual(founding);
    expect(promoted.teams[user]!.roster.map(p=>contractOf(promoted.transferMarket,p).expiresAfter)).toEqual(founding.map(()=>2027));
    expect((await parseSaveTransfer(await exportSaveJson(snapshot()))).slotId).toBe(slot);
    const localRival=Object.values(promoted.teams).find(t=>t.region==='CN'&&t.id!==user)!;
    const firstRegular:ScheduleMatch={id:'seat-evidence',stage:'REGULAR_SEASON',round:1,bestOf:3,region:'CN',
      teamAId:user,teamBId:localRival.id,status:'COMPLETED',teamAMapsWon:2,teamBMapsWon:0,winnerId:user,mapResults:[]};
    const track={...promoted,phase:'COMPLETED' as const,stage1Regular:[firstRegular]};
    expect(grassrootsPremierDecision(track)).toMatchObject({type:'retain',expiresAfter:2028});
    expect(grassrootsPremierDecision({...track,mastersSantiago:{
      id:'MASTERS_SANTIAGO',nameZh:'模拟大师赛',topSeeds:[{teamId:user,region:'CN'}],swissRecords:{},
      swissMatches:[],playoffMatches:[],championTeamId:null,
    }})).toMatchObject({type:'extend',expiresAfter:2029});
    const observed=new Set<string>();
    // Use the real VCT scheduler and accepted match-result route. Synthetic
    // scorecards here force the worst-case all-loss season independent of form.
    for (let i=0;i<750&&get().phase!=='COMPLETED';i++) {
      const state=get();observed.add(state.phase);
      const match=getActiveStageMatches(state).find(m=>m.status==='PENDING'&&m.teamAId&&m.teamBId);
      expect(match,state.phase).toBeDefined();
      const winner=match!.teamAId===user?match!.teamBId!:match!.teamAId!;
      expect(state.recordManualMatchResult(match!.id,mapResults(match!,winner)),match!.id).not.toBeNull();
    }
    expect(get().phase).toBe('COMPLETED');
    expect(observed).toEqual(new Set(['KICKOFF','MASTERS_SANTIAGO','STAGE_1_REGULAR','STAGE_1_PLAYOFFS',
      'MASTERS_LONDON','STAGE_2_REGULAR','STAGE_2_PLAYOFFS','CHAMPIONS_SHANGHAI']));
    expect(get().advanceGrassrootsSeason()).toMatchObject({ok:true});
    const pending=get(), g=pending.grassroots!, home=pending.teams[user]!;
    expect(g.retention?.fixture).toMatchObject({status:'PENDING',bestOf:3,teamAId:user});
    expect(finishRetention(g,home,pending.seasonYear)).toEqual(finishRetention(g,home,pending.seasonYear));
    expect(pending.simulateGrassrootsRetention().ok).toBe(true);
    const played=get().grassroots!.retention!.fixture;
    expect(played.winnerId).not.toBe(user);
    expect(Math.max(played.teamAMapsWon,played.teamBMapsWon)).toBe(2);
    if (process.env.VCT_GRASSROOTS_QA==='1') {
      const series=lower.fixtures.filter(m=>m.teamAId===user||m.teamBId===user);
      console.info('[grassroots QA]',JSON.stringify({
        lowerWins:series.filter(m=>m.winnerId===user).length,lowerPlayed:series.length,
        ascension:series.filter(m=>m.tierStage==='ascension').map(m=>m.teamAId===user?
          [m.teamAMapsWon,m.teamBMapsWon]:[m.teamBMapsWon,m.teamAMapsWon]),
        retentionRival:get().grassroots!.retention!.rival.shortName,
        retentionScore:[played.teamAMapsWon,played.teamBMapsWon],
        maps:played.mapResults.map(m=>[m.mapId,m.teamAScore,m.teamBScore]),
      }));
    }
    expect(get().simulateGrassrootsRetention().ok).toBe(false);
    const guest=g.seat!.displacedTeam;
    expect(get().advanceGrassrootsSeason().ok).toBe(true);
    const relegated=get();
    expect(relegated.grassroots?.tier).toBe('challengers');
    expect(relegated.seasonYear).toBe(2028);
    expect(relegated.userTeamId).toBe(user);
    expect(relegated.activeSlotId).toBe(slot);
    expect(relegated.teams[guest.id]?.id).toBe(guest.id);
    expect(relegated.grassroots?.history.map(x=>x.kind)).toEqual(['ascended','relegated']);
    expect(relegated.teams[user]?.roster).toHaveLength(5);
    expect(relegated.challengers?.regions.CN.entries[user]?.kind).toBe('grassroots');
    expect(relegated.kickoffBrackets).toBeNull();
    const uniques=Object.values(relegated.teams).flatMap((team:Team)=>[...team.roster,...(team.reserves??[])].map(playerKey));
    expect(new Set(uniques).size).toBe(uniques.length);
    expect((await parseSaveTransfer(await exportSaveJson(snapshot()))).grassroots?.tier).toBe('challengers');
  },40_000);

  it('keeps a first-year seat, relegates on failed year-two evaluation, and honors a won BO3',()=>{
    expect(get().startGrassrootsCareer(config).ok).toBe(true);
    const state=get(), user=state.userTeamId!;
    const field=admitGrassroots(state.grassroots!,state.teams,2027)!;
    const home=field.teams[user]!;
    const rivals=Object.values(field.teams).filter(t=>t.region===home.region&&t.id!==user);
    const bottom=rivals.at(-1)!;
    const score=(teamAId:string,teamBId:string,round:number):ScheduleMatch=>({id:'rank:'+round,
      stage:'REGULAR_SEASON',region:'CN',round,bestOf:3,teamAId,teamBId,status:'COMPLETED',
      teamAMapsWon:2,teamBMapsWon:0,winnerId:teamAId,mapResults:[]});
    const stage1Regular=[...rivals.slice(0,6).map((t,i)=>score(t.id,bottom.id,i+1)),
      score(home.id,bottom.id,7),score(rivals[0]!.id,home.id,8)];
    const premier={...state,...field,stage1Regular,seasonYear:2027,phase:'COMPLETED' as const};
    expect(grassrootsPremierDecision(premier)).toMatchObject({type:'retain',expiresAfter:2028});
    expect(grassrootsPremierDecision({...premier,seasonYear:2028})).toMatchObject({
      type:'demote',reason:'两年考核期结束，未达到模拟保级线',
    });
    const retention=buildRetention(2028,home,rivals[0]!);
    const bracket={...premier.grassroots,retention};
    const pool=challengersMapPool(2028);
    const results=mapResults(retention.fixture,home.id).map((m,i)=>({...m,mapId:pool[i]!}));
    const winner=finishRetention(bracket,home,2028,results)!;
    expect(winner.retention?.fixture.winnerId).toBe(home.id);
    expect(grassrootsPremierDecision({...premier,grassroots:winner,seasonYear:2028})).toMatchObject({
      type:'retain',expiresAfter:2029,
    });
  });
});
