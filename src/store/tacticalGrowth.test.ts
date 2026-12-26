import { afterEach, expect, it, vi } from 'vitest';
import * as tacticalModule from './tacticalGrowth';
import { TEAMS_2026 } from '../data/teams2026';
import type { ScheduleMatch, Team } from '../types';
import { officialTactics, practiceTactics, growTactics } from './tacticalGrowth';
import { createSnapshotFromState, getActiveStageMatches, getScrimPlan, useCareerStore } from './useCareerStore';
import { autoCorePractice } from './coreMapCare';
import { nextChallengersFixture } from './challengers';
import { carryDynastyRosters } from './dynasty';
import { simulateSeriesResult } from './tournamentEngine';
import { exportSaveJson, parseSaveTransfer } from './saveTransfer';
import { createSeededRng } from '../engine/SeededRng';

const get=useCareerStore.getState;
const low=(team:Team):Team=>({...team,attackRating:75,defenseRating:75,headCoach:null});
const neutral=low(TEAMS_2026[0]!);
const plan=()=>{const p=getScrimPlan(get());if('reason' in p)throw Error(p.reason);return p;};
const scores=(a:string,b:string):ScheduleMatch=>({id:'growth',stage:'REGULAR_SEASON',round:1,bestOf:3,
  teamAId:a,teamBId:b,status:'COMPLETED',teamAMapsWon:2,teamBMapsWon:0,winnerId:a,mapResults:[
    {mapId:'haven',teamAScore:13,teamBScore:8,winnerId:a,mvpPlayerId:'',startingAttackTeamId:a,
      half1Score:{teamA:9,teamB:3},half2Score:{teamA:4,teamB:5}}]});
afterEach(()=>get().resetStore());

it('awards side-specific practice and season allowances without changing players',()=>{
  const first=practiceTactics(neutral,2026,1,'attack');
  expect(first.attackRating).toBeCloseTo(75.1);expect(first.defenseRating).toBeCloseTo(75.04);
  expect(first.roster).toBe(neutral.roster);expect(neutral.tacticalGrowth).toBeUndefined();
  const second=practiceTactics(first,2026,1,'defense');
  expect(second.attackRating).toBeCloseTo(75.14);expect(second.defenseRating).toBeCloseTo(75.14);
  const capped=practiceTactics(second,2026,100,'both');
  expect(capped.attackRating).toBeCloseTo(77.5);expect(capped.defenseRating).toBeCloseTo(77.5);
  expect(practiceTactics(capped,2026,1,'both')).toBe(capped);
  expect(practiceTactics(capped,2027,1,'both').attackRating).toBeCloseTo(77.56);
  const coach=TEAMS_2026.find(t=>t.headCoach)?.headCoach;
  if(coach){const skilled={...neutral,headCoach:{...coach,skills:{...coach.skills,training:99}}};
    expect(practiceTactics(skilled,2026,1,'attack').attackRating).toBeCloseTo(75.115);}
});
it('preserves the title difference and historical high ratings; half evidence is side-specific',()=>{
  const match=scores(neutral.id,'other');
  const first=officialTactics(neutral,2026,match);
  expect(first.attackRating).toBeCloseTo(75.1);expect(first.defenseRating).toBeCloseTo(75.03);
  const opponent=officialTactics({...neutral,id:'other'},2026,match);
  expect(opponent.defenseRating).toBeCloseTo(75.03);expect(opponent.attackRating).toBeGreaterThan(75.03);
  const noHalf={...match,mapResults:match.mapResults.map(m=>({...m,half1Score:undefined,half2Score:undefined}))};
  expect(officialTactics(neutral,2026,noHalf).attackRating).toBeCloseTo(75.03);
  const region=growTactics(first,2026,0,0,.35),masters=growTactics(region,2026,0,0,.75),world=growTactics(masters,2026,0,0,1.25);
  expect(world.attackRating).toBeCloseTo(first.attackRating+1.25);
  expect(growTactics(world,2026,0,0,1.25)).toBe(world);
  expect(growTactics({...neutral,attackRating:91},2026,0,0,1.25).attackRating).toBeCloseTo(91.125);
  expect(practiceTactics({...neutral,attackRating:97,defenseRating:91.99},2026,100,'both')).toMatchObject({attackRating:97,defenseRating:92});
  expect(practiceTactics({...neutral,attackRating:86},2026,1,'attack').attackRating).toBeCloseTo(86.025);
});
it('charges a single modest turnover setback only on the first official match next year',()=>{
  const initial={...neutral,attackRating:88,defenseRating:94};
  const match=scores(initial.id,'other');
  const first=officialTactics(initial,2026,match);
  const changed={...first,roster:first.roster.map((p,i)=>i<3?{...p,id:'new'+i}:p)};
  const next=officialTactics(changed,2027,match);
  expect(next.attackRating).toBeCloseTo(first.attackRating-.25+.025);
  expect(next.defenseRating).toBe(94);
  expect(officialTactics(next,2027,match).attackRating).toBeCloseTo(next.attackRating+.025);
  const lowFirst=officialTactics(neutral,2026,match);
  expect(officialTactics({...lowFirst,roster:changed.roster},2027,match).attackRating).toBeCloseTo(lowFirst.attackRating+.1);
});
it('real training, scrim, core-auto and duplicate checks preserve independent club values',()=>{
  get().startNewCareer('xlg','tactics-training');
  const old=get().teams.xlg!;useCareerStore.setState({teams:{...get().teams,xlg:low(old)}});
  const p=plan(), partnerId=p.partners[0]!.id,mapId=p.maps[0]!;
  const request={teamId:'xlg',token:p.token,partnerId,mapIds:[mapId],start:'attack' as const};
  expect(get().trainMaps(request)).toBeTruthy();expect(get().teams.xlg!.attackRating).toBeCloseTo(75.1);
  expect(get().trainMaps(request)).toBeNull();
  const fresh=plan(),job={token:fresh.token,partnerId:fresh.partners[0]!.id,mapId:fresh.maps[0]!,start:'defense' as const};
  expect(get().playScrim(job)).toBeTruthy();expect(get().teams.xlg!.attackRating).toBeCloseTo(75.14);
  expect(get().playScrim(job)).toBeNull();
  const s=get(),core=plan(),coreMap=core.maps.find(m=>core.team.mapMastery[m]!<100)!;
  const patch=autoCorePractice({...s,scrimQuota:{...s.scrimQuota,coreCare:{core:[coreMap],auto:true}}},core);
  expect(patch.scrimQuota?.remainingThisWeek).toBe(s.scrimQuota.remainingThisWeek-1);
  expect(patch.teams?.xlg?.attackRating).toBeCloseTo(75.20);
});
it('delegated coach training consumes allowance and does not repeat on the same week',()=>{
  get().startNewCareer('xlg','tactics-coach');
  const s=get(),home=s.teams.xlg!;
  useCareerStore.setState({teams:{...s.teams,xlg:{...home,attackRating:75,defenseRating:75}}});
  get().setCoachDuty('training',true);
  const current=get(),trained=current.teams.xlg!;
  expect(current.scrimQuota.remainingThisWeek).toBe(s.scrimQuota.remainingThisWeek-1);
  expect(trained.attackRating).toBeGreaterThan(75);expect(trained.defenseRating).toBeGreaterThan(75);
  get().setCoachDuty('training',true);
  expect(get().teams.xlg!.tacticalGrowth).toEqual(trained.tacticalGrowth);
  expect(get().scrimQuota.remainingThisWeek).toBe(current.scrimQuota.remainingThisWeek);
});
it('quick and recorded match use the same growth path, including both teams, no duplicate award',()=>{
  get().startNewCareer('xlg','tactics-fixture');
  const fixture=getActiveStageMatches(get()).find(m=>m.teamAId&&m.teamBId)!;
  const a=fixture.teamAId!,b=fixture.teamBId!;
  const base=get().teams;useCareerStore.setState({teams:{...base,[a]:low(base[a]!),[b]:low(base[b]!)}});
  const teams=get().teams,result=get().simulateMatch(fixture.id)!;
  expect(result.status).toBe('COMPLETED');
  const actual=[get().teams[a]!,get().teams[b]!].map(t=>[t.attackRating,t.defenseRating,t.tacticalGrowth]);
  expect(actual[0]![0]).toBeGreaterThan(75);expect(actual[1]![1]).toBeGreaterThan(75);
  expect(get().simulateMatch(fixture.id)).toBeNull();
  expect([get().teams[a]!,get().teams[b]!].map(t=>[t.attackRating,t.defenseRating,t.tacticalGrowth])).toEqual(actual);
  get().startNewCareer('xlg','tactics-manual');useCareerStore.setState({teams});
  expect(get().recordManualMatchResult(fixture.id,result.mapResults)).toBeTruthy();
  expect([get().teams[a]!,get().teams[b]!].map(t=>[t.attackRating,t.defenseRating,t.tacticalGrowth])).toEqual(actual);
});
it('legacy snapshot is not marked until actual play and historical dynasty rekeys preserve acquired tactics',async()=>{
  get().startNewCareer('xlg','tactics-old');const old=createSnapshotFromState(get())!;
  expect(old.teams.xlg!.tacticalGrowth).toBeUndefined();
  expect((await parseSaveTransfer(await exportSaveJson(old))).teams.xlg!.tacticalGrowth).toBeUndefined();
  const p=plan();expect(get().playScrim({token:p.token,partnerId:p.partners[0]!.id,mapId:p.maps[0]!,start:'attack'})).toBeTruthy();
  const grown=createSnapshotFromState(get())!;
  expect((await parseSaveTransfer(await exportSaveJson(grown))).teams.xlg).toEqual(grown.teams.xlg);
  const prior=practiceTactics({...neutral,id:'hist-2026:edg'},2026,1,'attack');
  const annual={...neutral,id:'hist-2027:edg',attackRating:86,defenseRating:86};
  const result=carryDynastyRosters({[prior.id]:prior},{[annual.id]:annual},annual.id);
  expect(annual.attackRating).toBe(prior.attackRating);
  expect(annual.tacticalGrowth).toEqual(prior.tacticalGrowth);
  expect(result).toBeTruthy();
});
it('grassroots fixture settlement grows the canonical club and challenger entry exactly once',()=>{
  expect(get().startGrassrootsCareer({region:'CN',name:'Tactic Test',shortName:'TAC',primaryColor:'#123456',secondaryColor:'#654321'}).ok).toBe(true);
  const s=get(),id=s.userTeamId!,fixture=nextChallengersFixture(s.challengers!,id)!;
  const p=plan();expect(get().playScrim({token:p.token,partnerId:p.partners[0]!.id,mapId:p.maps[0]!,start:'attack'})).toBeTruthy();
  const before=get().teams[id]!;
  expect(get().challengers!.regions.CN.entries[id]!.team.tacticalGrowth).toEqual(before.tacticalGrowth);
  expect(before.attackRating.toFixed(1)).toBe('75.1');expect(before.defenseRating.toFixed(1)).toBe('75.0');
  console.log('TACTICAL_GRASSROOTS',JSON.stringify({before:[s.teams[id]!.attackRating,s.teams[id]!.defenseRating],after:[before.attackRating,before.defenseRating],display:[before.attackRating.toFixed(1),before.defenseRating.toFixed(1)]}));
  expect(get().simulateChallengersFixture(fixture.id).ok).toBe(true);
  const home=get().teams[id]!,entry=get().challengers!.regions.CN.entries[id]!.team;
  expect(home.attackRating).toBeGreaterThan(before.attackRating);expect(home.defenseRating).toBeGreaterThan(before.defenseRating);
  expect(home.tacticalGrowth).toEqual(entry.tacticalGrowth);
  expect(get().simulateChallengersFixture(fixture.id).ok).toBe(false);
  expect(get().teams[id]).toBe(home);
});
it('five-year paired fixed-club ecosystem with actual seeded series and AI practice',()=>{
  const baseline=TEAMS_2026.map(t=>({...t}));let growth=baseline.slice();
  const summary=(list:Team[])=>{
    const ratings=list.flatMap(t=>[t.attackRating,t.defenseRating]);
    return {mean:Math.round(ratings.reduce((x,y)=>x+y,0)/ratings.length*100)/100,over90:ratings.filter(v=>v>=90).length/ratings.length,at92:ratings.filter(v=>v===92).length/ratings.length,over92:ratings.filter(v=>v>=92).length/ratings.length,max:Math.max(...ratings)};
  };
  const before=summary(baseline),years=[];
  for(let y=2026;y<=2030;y++){
    for(let week=0;week<18;week++)for(let i=0;i<growth.length;i+=2){
      const j=(i+week*2)%growth.length,k=(j+1)%growth.length;
      const a=growth[j]!,b=growth[k]!,baseA=baseline[j]!,baseB=baseline[k]!;
      const seed=y*100000+week*1000+i;
      simulateSeriesResult(baseA,baseB,3,undefined,{seed});
      const result=simulateSeriesResult(a,b,3,undefined,{seed});
      const fixture={...scores(a.id,b.id),...result};
      growth[j]=officialTactics(a,y,fixture,true);growth[k]=officialTactics(b,y,fixture,true);
    }
    years.push(summary(growth));
  }
  console.log('TACTICAL_ECOLOGY',JSON.stringify({baseline:before,growth:years}));
  expect(years[4]!.mean-before.mean).toBeLessThan(5);
  expect(years[4]!.over90-before.over90).toBeLessThan(.2);
  expect(growth.every((t,i)=>t.attackRating<=Math.max(92,baseline[i]!.attackRating)&&t.defenseRating<=Math.max(92,baseline[i]!.defenseRating))).toBe(true);
},120000);

// The seeded fixture counterfactual above holds rosters fixed. This separate full
// career check allows the real retirement, window, roster and tournament logic.
it('five actual changing-roster seasons remain bounded and carry league development across years',()=>{
  const summary=()=>{const r=Object.values(get().teams).flatMap(t=>[t.attackRating,t.defenseRating]);return {year:get().seasonYear,mean:r.reduce((a,b)=>a+b,0)/r.length,over90:r.filter(v=>v>=90).length/r.length,at92:r.filter(v=>v===92).length/r.length,over92:r.filter(v=>v>=92).length/r.length,max:Math.max(...r),clubs:r.length/2};};
  const run=(slot:string)=>{
    get().startNewCareer('xlg',slot);
    const before=summary(),years=[];
    for(let year=2026;year<=2030;year++){
      expect(get().seasonYear).toBe(year);
      for(let stage=0;stage<14&&get().phase!=='COMPLETED';stage++)get().simulateCurrentStage(createSeededRng('grow-actual-'+year+'-'+stage));
      expect(get().phase).toBe('COMPLETED');years.push(summary());
      const home=get().teams.xlg!;
      if(year!==2030){get().startNextSeason();expect(get().teams.xlg!.attackRating).toBe(home.attackRating);expect(get().teams.xlg!.defenseRating).toBe(home.defenseRating);}
    }
    return {before,years};
  };
  const old=vi.spyOn(tacticalModule,'officialTactics').mockImplementation(team=>team);
  const baseline=run('tactics-old-seasons');old.mockRestore();
  const growth=run('tactics-real-seasons');
  console.log('TACTICAL_REAL_SEASONS',JSON.stringify({baseline,growth}));
  expect(baseline.years.every(y=>y.mean===baseline.before.mean)).toBe(true);
  expect(growth.years[4]!.mean-growth.before.mean).toBeLessThan(5);
  expect(growth.years[4]!.over90).toBeLessThan(1/3);
  expect(growth.years.every(y=>y.max===growth.before.max)).toBe(true);
  const increments=growth.years.map((y,i)=>y.mean-(growth.years[i-1]?.mean??growth.before.mean));
  expect(increments.every((n,i)=>!i||n<increments[i-1]!)).toBe(true);
},120000);

// Controlled equal-training opponent route, not a claim that a grassroots club
// won an actual international tournament. Trophies are tested independently above.
it('three-year low/high/AI controlled same-seed route shows the different development trajectories',()=>{
  const elite=TEAMS_2026.filter(t=>t.attackRating>=85&&t.attackRating<92&&t.defenseRating>=85&&t.defenseRating<92)[0]!;
  get().startGrassrootsCareer({region:'CN',name:'Three Year Test',shortName:'TYT',primaryColor:'#123456',secondaryColor:'#654321'});
  const home=get().teams[get().userTeamId!]!;
  const cases=[['grassroots',home,false],['elite',elite,false],['eliteAI',elite,true]] as const;
  const report=cases.map(([name,initial,ai])=>{
    let t=initial;const years=[];
    for(let year=2026;year<2029;year++){
      let training=[0,0],official=[0,0],wins=0,baseWins=0;
      for(let week=0;week<18;week++){
        if(!ai&&week<12){const next=practiceTactics(t,year,1,week%2?'defense':'attack');training[0]!+=next.attackRating-t.attackRating;training[1]!+=next.defenseRating-t.defenseRating;t=next;}
        const rival=TEAMS_2026.filter(x=>x.id!==initial.id)[week]!;
        const seed=year*100+week;
        const base=simulateSeriesResult(initial,rival,3,undefined,{seed});baseWins+=Number(base.winnerId===initial.id);
        const result=simulateSeriesResult(t,rival,3,undefined,{seed});wins+=Number(result.winnerId===t.id);
        const fixture={...scores(t.id,rival.id),...result};
        const settled=officialTactics(t,year,fixture);official[0]!+=settled.attackRating-t.attackRating;official[1]!+=settled.defenseRating-t.defenseRating;
        const next=ai?practiceTactics(settled,year,2/3,'both'):settled;
        if(ai){training[0]!+=next.attackRating-settled.attackRating;training[1]!+=next.defenseRating-settled.defenseRating;}
        t=next;
      }
      years.push({year,attack:t.attackRating,defense:t.defenseRating,training,official,wins,baseWins,at92:t.attackRating===92||t.defenseRating===92});
    }
    return {name,team:initial.shortName,initial:[initial.attackRating,initial.defenseRating],years};
  });
  console.log('TACTICAL_THREE_YEAR_ROUTE',JSON.stringify(report));
  expect(report[0]!.years[2]!.attack).toBeGreaterThan(77);
  expect(report[0]!.years[2]!.defense).toBeGreaterThan(77);
  expect(report.every(r=>r.years.every(y=>y.attack<=92&&y.defense<=92))).toBe(true);
});

it('real grassroots season training can specialize in attack or defense without extra quota',()=>{
  const run=(start:'attack'|'defense')=>{
    get().resetStore();
    expect(get().startGrassrootsCareer({region:'CN',name:'Side Focus Test',shortName:'SFT',primaryColor:'#123456',secondaryColor:'#654321'}).ok).toBe(true);
    const id=get().userTeamId!;let trained=0,attack=0,defense=0;
    let after12:[number,number]|undefined;
    for(let round=0;round<40&&get().challengers!.regions.CN.phase!=='complete';round++){
      const current=get(),pending=getScrimPlan(current);
      if(trained<12&&!('reason' in pending)&&current.scrimQuota.remainingThisWeek){
        const mapIds=pending.maps.slice(0,Math.min(2,12-trained,current.scrimQuota.remainingThisWeek));
        const before=current.teams[id]!;
        const logs=get().trainMaps({teamId:id,token:pending.token,partnerId:pending.partners[0]!.id,mapIds,start});
        expect(logs?.length).toBe(mapIds.length);
        expect(logs!.every(r=>r.report?.score.startingAttackTeamId===(start==='attack'?id:r.opponentTeamId))).toBe(true);
        const after=get().teams[id]!;
        attack+=after.attackRating-before.attackRating;defense+=after.defenseRating-before.defenseRating;
        expect(get().scrimQuota.remainingThisWeek).toBe(current.scrimQuota.remainingThisWeek-mapIds.length);
        trained+=mapIds.length;
        if(trained===12)after12=[after.attackRating,after.defenseRating];
      }
      expect(get().advanceChallengersRound('CN').ok).toBe(true);
    }
    expect(get().challengers!.regions.CN.phase).toBe('complete');
    expect(trained).toBe(12);
    const home=get().teams[id]!;
    return {trained,training:[attack,defense],after12,final:[home.attackRating,home.defenseRating]};
  };
  const attack=run('attack'),defense=run('defense');
  console.log('TACTICAL_SIDE_FOCUS',JSON.stringify({attack,defense}));
  expect(attack.training[0]!).toBeCloseTo(defense.training[1]!);
  expect(attack.training[1]!).toBeCloseTo(defense.training[0]!);
  expect(attack.final[0]!).toBeGreaterThan(defense.final[0]!);
  expect(attack.final[1]!).toBeLessThan(defense.final[1]!);
},120000);
