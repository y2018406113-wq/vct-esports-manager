import { afterEach,describe,expect,it } from 'vitest';
import { TEAMS_BY_ID } from '../data';
import { generationalPotential } from '../data/generationalProdigy';
import type { MapScoreRecord, Player, ScheduleMatch } from '../types';
import { creditAgentStudy, agentStudyValue, mapAgentExperience, studyAfterOfficialSeries } from './agentStudy';
import { draftMarketRookies, profile, rookie } from './playerDevelopment';
import { simulateSeriesResult } from './tournamentEngine';
import { useCareerStore } from './useCareerStore';
import { manageAcademy } from './youthAcademy';
import { templates } from './customPlayer';
import { editOf } from './playerEditor';

const get=useCareerStore.getState;
afterEach(()=>get().resetStore());
const six=['jett','raze','phoenix','neon','sova','omen'];
const base=TEAMS_BY_ID.xlg!.roster[0]!;
const sample=(p:Player,agent:string,mapId:MapScoreRecord['mapId']):MapScoreRecord=>({
  mapId,teamAScore:13,teamBScore:8,winnerId:p.teamId,mvpPlayerId:p.id,trainingAgents:{[p.id]:agent},
});

describe('特工为个人存档进度',()=>{
 it('三次专训掌握；六位满员时保存进度，不偷换；选旧绝活免费替换',async()=>{
   const slot='xlg:career:v432-drills';
   get().startNewCareer('xlg',slot);
   const result=get().registerCustomPlayer({draft:{...templates.academy,handle:'Camp432',nationality:'CN',originRegion:'CN',
     developmentMode:'academy',potential:99,age:17,role:'Duelist',agentPool:six,traits:['entry_aggro']}},{kind:'academy'});
   if(!result.ok)throw Error(result.reason);
   const id=result.player.id;
   expect(get().youthAcademy.players[0]?.youth.potential).toBe(99);
   for(let i=0;i<3;i++)expect(get().trainAgent(id,'veto').ok).toBe(true);
   expect(get().scrimQuota.remainingThisWeek).toBe(0);
   expect(get().youthAcademy.players[0]?.agentPool).toEqual(six);
   expect(get().youthAcademy.players[0]?.agentStudy?.veto).toBe(100);
   expect(get().trainAgent(id,'veto').ok).toBe(false);
   expect(get().trainAgent(id,'veto','jett').ok).toBe(true);
   expect(get().youthAcademy.players[0]?.agentPool).toEqual([...six.slice(1),'veto']);
   await get().saveCurrentCareer();expect(await get().loadCareerFromSlot(slot)).toBe(true);
   expect(get().youthAcademy.players[0]?.agentPool).toContain('veto');
 });

 it('只认实际打完的独立地图，正式五图解锁；匿名比分、友赛及未上场不加',()=>{
   const p={...base,agentPool:['jett']};
   const maps=(['ascent','haven','bind','lotus','split'] as const).map(id=>sample(p,'veto',id));
   expect(agentStudyValue(mapAgentExperience([maps[0]!,maps[0]!])(p),'veto')).toBe(20);
   expect(agentStudyValue(mapAgentExperience(maps.slice(0,4))(p),'veto')).toBe(80);
   expect(mapAgentExperience(maps)(p).agentPool).toEqual(['jett','veto']);
   expect(mapAgentExperience(maps.map(m=>({...m,trainingAgents:{other:'veto'}})))(p)).toBe(p);
   const alternate={...p,agentPool:six,agentStudy:{veto:80}};
   expect(creditAgentStudy(alternate,'veto',20).agentPool).toEqual(six);
 });

 it('实际 BO3 只给用过的特工加进度，没打的决胜图不计',()=>{
   get().startNewCareer('xlg','xlg:career:v432-bo3');
   const s=get(), a=s.teams.xlg!, b=s.teams.edg!, p=a.roster[0]!, agent='veto';
   const known={...p,agentPool:['jett']};
   const home={...a,roster:[known,...a.roster.slice(1)]};
   const r=simulateSeriesResult(home,b,3,undefined,{seed:'v432',reportSeed:'v432',captureTrainingAgents:true,
     mapDrafts:(['haven','lotus','bind'] as const).map(mapId=>({mapId,startingAttackSide:'A',teamAAgents:{[p.id]:agent}}))});
   const fixture={...r,id:'training-evidence',teamAId:a.id,teamBId:b.id,status:'COMPLETED',round:1,bestOf:3,stage:'REGULAR_SEASON'} as ScheduleMatch;
   const state={...s,teams:{...s.teams,[a.id]:home}};
   const official=studyAfterOfficialSeries(state,fixture);
   expect(agentStudyValue(official.teams![a.id]!.roster[0]!,agent)).toBe(r.mapResults.length*20);
   expect(studyAfterOfficialSeries(state,{...fixture,historicalMapPoolId:null})).toEqual({});
 });

 it('已有工坊补丁的首发学到新特工后，补丁不会在读档时抹掉它',async()=>{
   const slot='xlg:career:v432-existing-draft';
   get().startNewCareer('xlg',slot);
   const p=get().teams.xlg!.roster[0]!;
   await get().savePlayerEdit('slot',p.id,{...editOf(p),agentPool:['jett'],aim:p.aim-1});
   for(let i=0;i<3;i++)expect(get().trainAgent(p.id,'veto').ok).toBe(true);
   const before=get().teams.xlg!.roster[0]!;
   expect(before.agentPool).toEqual(['jett','veto']);
   await get().saveCurrentCareer();expect(await get().loadCareerFromSlot(slot)).toBe(true);
   expect(get().teams.xlg!.roster[0]).toMatchObject({agentPool:before.agentPool,aim:before.aim,rating:before.rating});
 });

 it('常规工坊可捏出 OVR 99；数据编辑不能绕过绝活 6 名',()=>{
   get().startNewCareer('xlg','xlg:career:v432-rating');
   const draft={handle:'Custom99',nationality:'CN',age:18,originRegion:'CN',role:'Duelist',traits:['entry_aggro'],
      agentPool:six,aim:99,gameSense:99,utility:99,composure:99,clutch:99,leadership:99} as const;
   const input={...draft,traits:[...draft.traits],agentPool:[...draft.agentPool]};
   expect(get().registerCustomPlayer({draft:input},{kind:'market'})).toMatchObject({ok:true,player:{rating:99}});
   expect(get().registerCustomPlayer({draft:{...input,handle:'CapSeven',agentPool:[...six,'veto']}},{kind:'market'})).toMatchObject({ok:false});
 });
});

it('500 名跨赛季青训与年度新秀稳定复现，极少数达 96–99',()=>{
  get().startNewCareer('xlg','xlg:career:v432-sample');
  const state=get(),club=state.teams.xlg!;
  const generate=()=>Array.from({length:250},(_,n)=>{
    const year=2026+Math.floor(n/10);
    const camp=manageAcademy({...state,seasonYear:year,careerId:'v432-audit:'+n},{kind:'scout',region:club.region});
    const scout=camp.patch!.youthAcademy!.players.at(-1)!;
    const draft=rookie(club,'Duelist',year,50+n);
    return [scout,draft].map(p=>[p.handle,profile(p,year).potential,!!p.generationalProdigy] as const);
  }).flat();
  const samples=generate(),rare=samples.filter(x=>x[2]);
  expect(generate()).toEqual(samples);
  expect(samples).toHaveLength(500);
  expect(rare.length).toBeGreaterThanOrEqual(3);expect(rare.length).toBeLessThanOrEqual(17);
  expect(samples.every(([,potential,marker])=>marker?potential>=96&&potential<=99:potential<=95)).toBe(true);
  expect(draftMarketRookies(state.teams,2029)).toHaveLength(8);
  expect(generationalPotential('stable')).toBe(generationalPotential('stable'));
  console.log('[generational-audit]',rare.length,rare.map(([name,pot])=>name+':'+pot).join(','));
});
