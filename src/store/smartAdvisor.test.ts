import { afterEach, expect, it } from 'vitest';
import { advisor, advisorSignings, advisorTopic, mapAdvisor, nextAdvisorMatch, squadRead } from './smartAdvisor';
import { useCareerStore } from './useCareerStore';
import { legalMapLineup, resolveMapTeam } from '../engine/MapLineups';
import { isImport, importCount } from './playerRegions';
import { negotiate } from './transferEngine';
import type { CareerState } from './useCareerStore';
import type { MapScoreRecord, MatchReport, ScheduleMatch } from '../types';

const get=useCareerStore.getState;
const grassroots={region:'CN',name:'潮汐训练社',shortName:'TIDE',primaryColor:'#194073',secondaryColor:'#E4A54D'} as const;
const withCash=(s:CareerState,balance:number)=>({...s,clubFinance:{...s.clubFinance,balance}});
afterEach(()=>get().resetStore());

it('distinguishes a competitive club from low-budget grassroots and traces every recommendation to a signable deal',()=>{
  get().startNewCareer('edg','test-advisor-edg');
  const rich=withCash(get(),1_000_000);
  const suggestions=advisorSignings(rich);
  expect(suggestions.length).toBeGreaterThanOrEqual(2);
  expect(advisor(rich,'market')?.facts?.join('')).toContain('1,000,000');
  for(const q of suggestions){
    const start=negotiate(rich,{type:'start',kind:q.sellerId?'cash':'free',seat:q.seat,targetId:q.player.id,sellerId:q.sellerId});
    expect(start.ok).toBe(true);
    const initial={...rich,...start.patch}, talk=initial.transferMarket.talk!;
    const deal=q.sellerId?negotiate(initial,{type:'club',id:talk.id,cash:q.fee,bonus:0}):start;
    expect(deal.ok).toBe(true);
    const result=negotiate({...initial,...deal.patch},{type:'personal',id:talk.id,...q.terms});
    expect(result.ok,result.message).toBe(true);
    expect(result.patch?.clubFinance?.balance).toBe(rich.clubFinance.balance-q.initial);
    const projected=result.patch!.teams![rich.userTeamId!]!;
    expect(importCount(projected,rich.youthAcademy.reserves.map(r=>r.player))).toBeLessThanOrEqual(2);
  }
  expect(get().transferMarket.talk).toBeFalsy();
  expect(get().clubFinance.balance).not.toBe(rich.clubFinance.balance);
  get().resetStore();
  expect(get().startGrassrootsCareer(grassroots).ok).toBe(true);
  const poor=withCash(get(),1000), next=nextAdvisorMatch(poor);
  expect(next?.challengers).toBe(true);
  expect(next?.opponent.id).not.toBe(poor.userTeamId);
  expect(advisor(poor,'match')?.title).toContain(next!.opponent.shortName);
  expect(advisorSignings(poor)).toHaveLength(0);
  expect(advisor(poor,'finance')?.detail).toContain('不足');
});

it('surfaces a genuine missing smoke role, IGL and five averages; never offers a third import',()=>{
  get().startNewCareer('edg','test-advisor-deficit');
  const s=withCash(get(),1_000_000), team=s.teams[s.userTeamId!]!;
  const altered={...team,lineupCohesion:58,roster:team.roster.map((p,i)=>({...p,role:'Duelist' as const,
    nationality:i<2?'韩国':'中国台湾',residencyRegion:i<2?'Pacific' as const:'CN' as const,
    iglReading:54,iglCalling:56,aim:90}))};
  s.teams={...s.teams,[team.id]:altered};
  const read=squadRead(altered);
  expect(read.igl).toBe(55);
  expect(read.five[0]).toBe(90);
  expect(advisor(s,'squad')?.detail).toContain('控场');
  expect(advisor(s,'squad')?.facts?.join('')).toContain('58%');
  const rows=advisorSignings(s);
  expect(rows.length).toBeGreaterThan(0);
  expect(rows.every(q=>!isImport(q.player,altered))).toBe(true);
  const full={...s,teams:{...s.teams,[team.id]:{...altered,reserves:s.teams.prx!.roster.slice(0,2)}}};
  expect(advisorSignings(full)).toHaveLength(0);
});

it('binds map tips and safe fifth-player plans to the actual opponent and chosen map',()=>{
  get().startGrassrootsCareer(grassroots);
  const {team,opponent}=nextAdvisorMatch(get())!;
  const haven=mapAdvisor(team,opponent,'haven',true), bind=mapAdvisor(team,opponent,'bind',false);
  expect(haven.title).toContain(opponent.shortName);
  expect(haven.title).not.toEqual(bind.title);
  expect(bind.detail).toContain('没有中路');
  if(haven.ids)expect(legalMapLineup(team,haven.ids)).toBe(true);
  expect(resolveMapTeam(team,haven.ids).roster.map(p=>haven.agents[p.id]).filter(Boolean)).toHaveLength(5);
  expect(new Set(Object.values(haven.agents)).size).toBe(5);
  expect(mapAdvisor(team,opponent,'bind',true,false).ids).toBeUndefined();
});

it('reads recorded results and admits when it has no attack or purchase split',()=>{
  get().startNewCareer('edg','test-advisor-review');
  const s=get(), team=s.teams[s.userTeamId!]!, rival=s.teams.prx!;
  expect(advisor(s,'review')?.detail).toContain('完成一场');
  const recent:MatchReport={id:'review',year:s.seasonYear,teamA:team,teamB:rival,score:[0,2],maps:[],players:[]};
  const result=advisor({...s,matchReports:{review:recent}},'review');
  expect(result?.title).toBe('近 1 场 0 胜 1 负');
  expect(result?.facts?.join('')).toContain('不据此归因');
  const map:MapScoreRecord={mapId:'bind',teamAScore:7,teamBScore:13,winnerId:rival.id,mvpPlayerId:'',
    startingAttackTeamId:team.id,half1Score:{teamA:2,teamB:10},half2Score:{teamA:5,teamB:3}};
  const fixture:ScheduleMatch={id:recent.id,teamAId:team.id,teamBId:rival.id,stage:'REGULAR_SEASON',round:1,bestOf:3,
    status:'COMPLETED',teamAMapsWon:0,teamBMapsWon:2,winnerId:rival.id,mapResults:[map,{...map,mapId:'haven'}]};
  const measured=advisor({...s,regularSchedule:[fixture],matchReports:{review:recent}},'review');
  expect(measured?.detail).toContain('进攻回合胜率偏低');
  expect(measured?.facts?.join('')).toContain('进攻 4/24');
});

it('connects free text to real topics without pretending it can answer everything',()=>{
  expect(['我现在最该买谁？','下场怎么打赢对面？','我这队最大短板是什么？','为什么最近老输？',
    '预算怎么管才不破产？','新手下一步该干嘛？','新人合同到期','青训上二队','教练托管','显示器在哪里买']
    .map(advisorTopic)).toEqual(['market','match','squad','review','finance','help','contracts','academy','coach',undefined]);
});
