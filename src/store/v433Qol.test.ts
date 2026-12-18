import { afterEach,expect,it } from 'vitest';
import { ALL_MAP_IDS,MAP_IDS } from '../data/maps';
import { PROSPECT_ROLES } from '../data/prospectRoles';
import { createSeededRng } from '../engine/SeededRng';
import { MatchSimulator } from '../engine/SimulationLoop';
import type { MapId, ScheduleMatch, Team } from '../types';
import { autoCorePractice } from './coreMapCare';
import { templates } from './customPlayer';
import { advanceMapMastery,seasonMapMastery } from './mapMasteryForm';
import { draftMarketRookies } from './playerDevelopment';
import { masteryAfterSeries } from './scrims';
import { simulateSeriesResult } from './tournamentEngine';
import { getScrimPlan,useCareerStore } from './useCareerStore';
import { manageAcademy } from './youthAcademy';

const get=useCareerStore.getState;
afterEach(()=>get().resetStore());
const draft={...templates.rookie,handle:'BenchFill',age:18,nationality:'CN',originRegion:'CN' as const,
  role:'Duelist' as const,agentPool:['jett'],traits:['entry_aggro' as const]};

it.each([3,4])('工坊首发 %i 人的空位能直接补上，不释放现有球员',count=>{
  get().startNewCareer('xlg','xlg:career:v433-open-seat'+count);
  const s=get(),home=s.teams.xlg!,old=home.roster.slice(0,count);
  useCareerStore.setState({teams:{...s.teams,xlg:{...home,roster:old}}});
  const add=get().registerCustomPlayer({draft},{kind:'starter',outgoingId:''});
  if(!add.ok)throw Error(add.reason);
  const next=get();
  expect(next.teams.xlg?.roster.map(p=>p.id)).toEqual([...old.map(p=>p.id),add.player.id]);
  expect(next.freeAgents).toEqual(s.freeAgents);
});

it('连续被对手禁掉只刷新计时：不衰减不涨分，己方自禁仍会衰减',()=>{
  get().startNewCareer('xlg','xlg:career:v433-veto');
  const s=get(), a={...s.teams.xlg!,mapMastery:{...s.teams.xlg!.mapMastery,bind:92,lotus:90}},
    b=s.teams.edg!;
  let teams={xlg:a,edg:b};
  const fixture={id:'veto',status:'COMPLETED',teamAId:'xlg',teamBId:'edg',winnerId:'xlg',teamAMapsWon:2,
    teamBMapsWon:0,round:1,bestOf:3,stage:'REGULAR_SEASON',mapResults:[
    {mapId:'haven',teamAScore:13,teamBScore:8,winnerId:'xlg',mvpPlayerId:'x'}],
    bansBySide:{A:['lotus'],B:['bind']}} satisfies ScheduleMatch;
  for(let i=0;i<12;i++)teams=masteryAfterSeries(teams,fixture,'standard') as typeof teams;
  expect(teams.xlg.mapMastery.bind).toBe(92);
  expect(teams.xlg.mapMasteryIdle?.bind).toBe(0);
  expect(teams.xlg.mapMastery.lotus).toBe(87);
  const sim=simulateSeriesResult(a,b,3,undefined,{seed:42});
  expect(sim.bansBySide?.A).toHaveLength(2);expect(sim.bansBySide?.B).toHaveLength(2);
  expect(sim.mapResults.every(m=>!Object.values(sim.bansBySide??{}).flat().includes(m.mapId))).toBe(true);
  const live=new MatchSimulator({matchId:'ban-evidence',bestOf:3,teamA:a,teamB:b,bansBySide:{A:['lotus'],B:['bind']}});
  expect(live.exportResumeState()?.bansBySide).toEqual(fixture.bansBySide);
});

it('勾选五张核心图后按真实赛程自动耗点，持续优先补弱图；保存读档保留',async()=>{
  const slot='xlg:career:v433-core';get().startNewCareer('xlg',slot);
  const s=get(),home=s.teams.xlg!,core=MAP_IDS.slice(0,5);
  useCareerStore.setState({teams:{...s.teams,xlg:{...home,mapMastery:{...home.mapMastery,
    ...Object.fromEntries(core.map(id=>[id,70]))}}}});
  for(const mapId of core)expect(get().configureCoreMapCare({mapId}).ok).toBe(true);
  expect(get().configureCoreMapCare({auto:true}).ok).toBe(true);
  const touched=new Set<MapId>();
  for(let i=0;i<20;i++){
    get().simulateCurrentRound(createSeededRng('v433-focus-'+i));
    const last=get().scrimQuota.coreCare?.last;
    if(last){expect(last.points).toBe(1);expect(core).toContain(last.mapId);touched.add(last.mapId);}
  }
  expect(touched.size).toBe(5);
  await get().saveCurrentCareer();expect(await get().loadCareerFromSlot(slot)).toBe(true);
  expect(get().scrimQuota.coreCare).toMatchObject({core,auto:true});
  const sample=getScrimPlan(get());
  if('reason' in sample)return;
  const spent=autoCorePractice({...get(),scrimQuota:{...get().scrimQuota,remainingThisWeek:0}},sample);
  expect(spent).toEqual({});
});

it('2026→2090 按标准档连续跨季，维护图池但不堆出十三张满熟练度',()=>{
  get().startNewCareer('xlg','xlg:career:v433-2090');
  let t:Team={...get().teams.xlg!,mapMastery:{...get().teams.xlg!.mapMastery,...Object.fromEntries(ALL_MAP_IDS.map(id=>[id,94]))}};
  const core=ALL_MAP_IDS.slice(0,5);
  let first:number[]=[];
  for(let year=2026;year<=2090;year++){
    for(let block=0;block<18;block++){
      // Actual cadence: two official rounds per maintenance block, one core-map booking per round.
      const used=new Map<MapId,number>();
      for(let round=0;round<2;round++){
        const map=core[(2*block+round)%core.length]!;
        const score=t.mapMastery[map]!;
        const gain=Math.min(100-score,score>=90?.25:score>=80?.5:1);
        used.set(map,(used.get(map)??0)+gain);
      }
      t=advanceMapMastery(t,used,'standard');
    }
    const values=ALL_MAP_IDS.map(id=>t.mapMastery[id]!);
    if(year===2026)first=values;
    expect(Math.min(...values)).toBeGreaterThanOrEqual(65);
    expect(values.filter(v=>v===100).length).toBeLessThan(13);
    expect(Math.max(...values)).toBeGreaterThanOrEqual(80);
    if(year!==2090)t=seasonMapMastery(t,'standard');
  }
  console.log('V433_2090',JSON.stringify({season2026:first,season2090:ALL_MAP_IDS.map(id=>t.mapMastery[id])}));
});

it('500 名球探和年度新秀五位置均衡；连续默认球探不重复，定向固定产出',()=>{
  get().startNewCareer('xlg','xlg:career:v433-scouts');
  const s=get(),team=s.teams.xlg!;
  const run=()=>{
    const group=Array.from({length:250},(_,n)=>{
      const st={...s,seasonYear:2026+Math.floor(n/10),youthAcademy:{...s.youthAcademy,serial:n}};
      return manageAcademy(st,{kind:'scout',region:'CN'}).patch!.youthAcademy!.players[0]!;
    });
    const annual=Array.from({length:32},(_,n)=>draftMarketRookies(s.teams,2026+n)).flat().slice(0,250);
    expect(group.every((p,i)=>i===0||p.role!==group[i-1]!.role)).toBe(true);
    return [...group,...annual].map(p=>p.role);
  };
  const sample=run(),counts=Object.fromEntries(PROSPECT_ROLES.map(role=>[role,sample.filter(x=>x===role).length]));
  expect(run()).toEqual(sample);expect(sample).toHaveLength(500);
  for(const n of Object.values(counts)){expect(n).toBeGreaterThanOrEqual(70);expect(n).toBeLessThanOrEqual(130);}
  for(const role of ['Controller','Initiator'] as const){
    const a=manageAcademy(s,{kind:'scout',region:'CN',role}).patch?.youthAcademy?.players[0];
    const b=manageAcademy(s,{kind:'scout',region:'CN',role}).patch?.youthAcademy?.players[0];
    expect(a).toEqual(b);expect(a?.role).toBe(role);expect(a?.teamId).toBe(team.id);
  }
  console.log('V433_ROLE_COUNTS',JSON.stringify(counts));
});
