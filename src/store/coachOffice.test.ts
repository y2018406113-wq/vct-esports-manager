import { afterEach, expect, it } from 'vitest';
import { TEAMS_BY_ID } from '../data';
import catalog from '../data/vct-head-coaches.json';
import { coachMapLineup } from '../engine/BPEngine';
import { coachSkill, COACH_MARKET, coachVctUtility, defaultHeadCoach, retiredCoach } from '../engine/HeadCoach';
import { legalMapLineup } from '../engine/MapLineups';
import { MatchSimulator } from '../engine/SimulationLoop';
import type { RoundHistoryEntry } from '../types';
import { secretaryTasks } from '../components/lobby/HeadCoachOffice';
import { addRetiredCoaches, availableCoaches, coachHireBlock, confirmCoachAction, type CoachAction } from './coachOffice';
import { load2027Edition } from '../data/eras/historicalSeasons';
import { playerKey } from '../utils/playerKey';
import { domesticTestRoster } from './residency.fixture';
import { loadCareerSnapshot, saveCareerSnapshot } from './storage';
import { getScrimPlan, useCareerStore } from './useCareerStore';

const get=useCareerStore.getState, set=useCareerStore.setState;
const own=()=>get().teams[get().userTeamId!]!;
afterEach(()=>get().resetStore());

it('initializes a genuine legacy schema without changing its career and allows paid hiring, retirement conversion and vacancy',async()=>{
 const slot='hist-2024:coach-migration';
 get().startNewCareer('hist-2024:edg',slot);
 await get().saveCurrentCareer();
 const legacy=structuredClone((await loadCareerSnapshot(slot))!);
 delete legacy.coachOffice;
 for(const t of Object.values(legacy.teams))delete t.headCoach;
 await saveCareerSnapshot(legacy);
 get().returnToLobby();
 expect(await get().loadCareerFromSlot(slot)).toBe(true);
 expect(Object.values(get().teams).every(t=>t.headCoach!==undefined)).toBe(true);
 expect(own().headCoach).toMatchObject({name:'Muggle',source:'verified',snapshotYear:2024});
 expect(get().coachOffice.enabled).toEqual({bp:false,training:false,academy:false,timeout:false});
 expect(get().coachOffice.guide).toBe(3);
 expect(own().roster.map(p=>p.id)).toEqual(legacy.teams[own().id]!.roster.map(p=>p.id));
 const balance=get().clubFinance.balance;
 const player={...own().roster[0]!,isIgl:true};
 set({coachOffice:addRetiredCoaches(get().coachOffice,[player])});
 const converted=retiredCoach(player);
 expect(availableCoaches(get())).toContainEqual(converted);
 expect(get().hireHeadCoach(converted.id).ok).toBe(true);
 expect(own().headCoach).toEqual(converted);
 expect(get().clubFinance.balance).toBe(balance-converted.fee);
 expect(get().clubFinance.ledger.at(-1)).toMatchObject({amount:-converted.fee,note:expect.stringContaining('主教练签约')});
 expect(get().fireHeadCoach().ok).toBe(true);
 expect(own().headCoach).toBeNull();
 expect(get().clubFinance.balance).toBe(balance-converted.fee);
 await get().saveCurrentCareer();
 get().returnToLobby();
 expect(await get().loadCareerFromSlot(slot)).toBe(true);
 expect(own().headCoach).toBeNull();
});

it('runs genuine club training only once, assigns a youth to the second team, and keeps renewal decisions manual',()=>{
 get().startNewCareer('xlg','coach-delegation');
 const academy=get().academyAction({kind:'scout',region:'CN'});
 expect(academy.ok).toBe(true);
 const youth=get().youthAcademy.players.at(-1)!;
 const terms=structuredClone(get().transferMarket.contracts);
 expect(get().hireHeadCoach(COACH_MARKET[2]!.id).ok).toBe(true);
 const quota=get().scrimQuota.remainingThisWeek, before=get().scrimQuota.history.length;
 get().setCoachDuty('training',true);
 const [newScrim]=get().scrimQuota.history.slice(before);
 expect(newScrim?.report?.teamId).toBe('xlg');
 expect(newScrim!.masteryGain).toBeGreaterThan(1);
 expect(get().scrimQuota.remainingThisWeek).toBe(quota-1);
 expect(get().coachOffice.enabled.academy).toBe(false);
 get().setCoachDuty('academy',true);
 expect(get().youthAcademy.secondTeam?.[playerKey(youth)]?.active).toBe(true);
 expect(get().transferMarket.contracts).toEqual(terms);
 get().setCoachDuty('all',true);
 expect(Object.values(get().coachOffice.enabled).every(Boolean)).toBe(true);
 expect(get().scrimQuota.history).toHaveLength(before+1);
 expect(new Set(secretaryTasks(get()).map(t=>t.id)).size).toBeGreaterThanOrEqual(2);
 get().setSecretary('hide');
 expect(get().coachOffice.hidden).toBe(true);
 get().setSecretary('show');
 get().setSecretary('skip');
 expect(get().coachOffice).toMatchObject({hidden:false,guide:3});
});

it('delegated training can use a grassroots next fixture and authentic Challengers opponents',()=>{
 expect(get().startGrassrootsCareer({name:'Tide Gaming',shortName:'TIDE',region:'CN',primaryColor:'#39cbb5',secondaryColor:'#a5e5fa'}).ok).toBe(true);
 const plan=getScrimPlan(get());
 expect(plan).not.toHaveProperty('reason');
 if('reason' in plan)throw Error(plan.reason);
 expect(plan.fixture).toHaveProperty('tierStage','regular');
 expect(plan.partners.every(p=>!!get().challengers!.regions.CN.entries[p.id])).toBe(true);
 get().setCoachDuty('training',true);
 expect(get().scrimQuota.history.at(-1)?.report?.fixtureId).toBe(plan.fixture.id);
});

it('delegated map BP can use the legal sixth player and current coaching really modifies tactics',()=>{
 const home=domesticTestRoster(TEAMS_BY_ID.edg!);
 const old=home.roster.find(p=>p.id!==home.designatedIglId)!;
 const bench={...old,id:'bench:map-specialist',handle:'specialist',rating:99};
 const team={...home,headCoach:COACH_MARKET[0]!,reserves:[bench]};
 const draft=coachMapLineup(team,'ascent');
 expect(draft.ids).toContain(bench.id);
 expect(legalMapLineup(team,draft.ids!)).toHaveLength(5);
 expect(Object.keys(draft.agents).sort()).toEqual([...draft.ids!].sort());
 expect(coachSkill(team,'bp')).toBe(86);
 expect(coachVctUtility(team,4)).toBeGreaterThan(coachVctUtility(home,4));
});

it('uses one real timeout on a fresh three-round losing streak and applies the rated buff',()=>{
 const sim=new MatchSimulator({teamA:{...TEAMS_BY_ID.edg!,headCoach:COACH_MARKET[1]!},teamB:TEAMS_BY_ID.xlg!,
   matchId:'coach-timeout',bestOf:3,mapOrder:['ascent','bind','haven'],controlledSide:'A'});
 const losses=[{winnerSide:'B'},{winnerSide:'B'},{winnerSide:'B'}] as RoundHistoryEntry[];
 sim['roundHistory']=losses;
 const left=sim['timeoutsLeftA'];
 sim['coachTimeoutAfterLosses']();
 expect(sim['timeoutsLeftA']).toBe(left);
 sim.setAutoCoachTimeout(true);
 sim['coachTimeoutAfterLosses']();
 expect(sim['timeoutsLeftA']).toBe(left-1);
 expect(sim['timeoutBuffStateA']).toMatchObject({remainingRounds:3,buff:'UTILITY_SYNC',delegated:true});
 expect(sim.getSnapshot().commentaryFeed.some(x=>x.text.includes('自动暂停'))).toBe(true);
 sim['roundHistory']=[...losses,{winnerSide:'B'} as RoundHistoryEntry];
 sim['coachTimeoutAfterLosses']();
 expect(sim['timeoutsLeftA']).toBe(left-1);
});

it('binds verified club snapshots by year and never offers an already appointed real coach',()=>{
 const byClub=(code:string,year:number)=>defaultHeadCoach({id:code,shortName:code.toUpperCase()},year);
 expect(byClub('edg',2024)).toMatchObject({name:'Muggle',profileId:29401,snapshotYear:2024,source:'verified'});
 expect(byClub('edg',2026)).toMatchObject({name:'Autumn',profileId:2504});
 expect(byClub('prx',2026)).toMatchObject({name:'alecks',profileId:9804,nationality:'FR'});
 expect(byClub('tec',2025)).toMatchObject({name:'AfteR',nationality:'中国台湾'});
 expect(byClub('fnc',2024).name).toBe('Elmapuddy');
 expect(byClub('fnc',2025).name).toBe('Milan');
 expect(byClub('fnc',2026).name).toBe('ENGH');
 expect(byClub('sen',2025).name).toBe('kaplan');
 expect(byClub('sen',2026).name).toBe('Ewok');
 expect(byClub('edg',2029).source).toBe('default');
 expect(byClub('challengers-cn-xyz',2026).source).toBe('default');
 const known:Record<string,{name:string;country:string}>=catalog.profiles;
 const sizes=Object.values(catalog.seasons).map(clubs=>Object.keys(clubs).length);
 expect(sizes).toEqual([42,45,48]);
 for(const [year,clubs] of Object.entries(catalog.seasons)){
  const rows=Object.values(clubs);
  expect(new Set(rows.map(c=>c.profile)).size).toBe(rows.length);
  for(const binding of rows){
   expect(binding.asOf).toMatch(new RegExp('^'+year+'-[0-9]{2}-[0-9]{2}$'));
   expect(binding.source).toMatch(/^https:\/\//);
   const value=known[String(binding.profile)]?.country;
   expect(value).toBeTruthy();
   expect(value).not.toMatch(/^(?:TW|HK|MO|台湾|香港|澳门|Taiwan|Hong Kong|Macau)$/i);
  }
 }
 get().startNewCareer('hist-2025:fnc','hist-2025:coach-verified-market');
 expect(availableCoaches(get()).some(c=>c.name==='mini'&&c.source==='verified')).toBe(true);
 expect(availableCoaches(get()).some(c=>c.name==='Milan')).toBe(false);
});

it('2027 interim coach can be replaced once, while budget and stale selections give precise errors and preserve finances',async()=>{
 await load2027Edition();const slot='hist-2027:drg:career:coach-v531';get().startNewCareer('hist-2027:drg',slot);
 const original=own().headCoach!,candidate=availableCoaches(get())[0]!,balance=get().clubFinance.balance,ledger=get().clubFinance.ledger.length;
 expect(candidate.id).not.toBe(original.id);
 const quote:CoachAction={kind:'hire',id:candidate.id,name:candidate.name,fee:candidate.fee,slot,teamId:own().id,oldId:original.id};
 set({clubFinance:{...get().clubFinance,balance:candidate.fee-1}});
 expect(coachHireBlock(get(),own(),candidate)).toContain('预算不足');
 expect(confirmCoachAction(get(),quote)).toMatchObject({ok:false,message:'预算不足，无法签约。'});
 expect(own().headCoach).toEqual(original);expect(get().clubFinance.ledger).toHaveLength(ledger);
 set({clubFinance:{...get().clubFinance,balance}});
 expect(confirmCoachAction(get(),{...quote,fee:quote.fee+1}).ok).toBe(false);
 expect(confirmCoachAction(get(),quote).ok).toBe(true);
 expect(own().headCoach?.id).toBe(candidate.id);expect(get().clubFinance.balance).toBe(balance-candidate.fee);
 expect(get().clubFinance.ledger.at(-1)).toMatchObject({amount:-candidate.fee});
 expect(confirmCoachAction(get(),quote)).toMatchObject({ok:false,message:'当前存档或主教练已变化，请重新确认。'});
 expect(get().hireHeadCoach(candidate.id)).toMatchObject({ok:false,message:'该教练已被签约或不在当前市场，请重新选择。'});
 expect(get().clubFinance.ledger).toHaveLength(ledger+1);
 const fixture=get().getNextUserMatch()!;expect(get().prepareLeagueMatch(fixture.id).ok).toBe(true);
 // A prepared draft locks personnel; verify the same blocking condition used by the market.
 const patch={matchId:fixture.id} as NonNullable<ReturnType<typeof get>['preparation']>;
 set({preparation:patch});expect(get().fireHeadCoach().message).toContain('赛前备战');
 set({preparation:undefined});await get().saveCurrentCareer();get().returnToLobby();expect(await get().loadCareerFromSlot(slot)).toBe(true);
 expect(own().headCoach?.id).toBe(candidate.id);expect(get().clubFinance.balance).toBe(balance-candidate.fee);
});
