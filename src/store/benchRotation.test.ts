import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { autoCompleteBPVeto, buildAutoMatchDrafts, createInitialBPVetoState } from '../engine/BPEngine';
import { packPreparation, preparationKey, restorePreparation } from '../components/bp/preparation';
import { editOf } from './playerEditor';
import { importCount, playerKey } from './playerRegions';
import { domesticTestRoster } from './residency.fixture';
import { AGENTS_BY_ID } from '../data';
import { contractOf, dealTerms, registrationSummary, teamSales } from './transferEngine';
import { transferWindow } from './transferWindow';
import { liveMatchScope, useCareerStore } from './useCareerStore';
import { isYouth, trainingCost } from './youthAcademy';
import type { Player } from '../types';
import type { SigningSeat } from '../types/transfer';

const get = useCareerStore.getState, set = useCareerStore.setState;
const team = () => get().teams[get().userTeamId!]!;
const summary = () => registrationSummary(get(),team());
const send = get().negotiateTransfer;
const scout = () => {
  expect(get().academyAction({kind:'scout',region:'CN'}).ok).toBe(true);
  return get().youthAcademy.players.at(-1)!;
};
async function reload() {
  const slot = get().activeSlotId!;
  await get().saveCurrentCareer();
  get().returnToLobby();
  expect(await get().loadCareerFromSlot(slot)).toBe(true);
}
function startFree(id:string, seat:SigningSeat='bench') {
  return send({type:'start',kind:'free',sellerId:null,targetId:id,seat});
}
function finish(id:string) {
  const talk=get().transferMarket.talk!;
  const player=get().freeAgents.find(p=>p.id===id)!;
  const terms=dealTerms(get(),player,talk.seat);
  const command={type:'personal',id:talk.id,...terms} as const;
  const balance=get().clubFinance.balance;
  expect(send(command).ok).toBe(true);
  expect(send(command).ok).toBe(false);
  expect(get().clubFinance.balance).toBe(balance-terms.salary*terms.years);
}
beforeEach(()=>{
  get().startNewCareer('xlg','v29-bench');
  const t=team();
  set({teams:{...get().teams,[t.id]:domesticTestRoster(t)}});
});
afterEach(()=>get().resetStore());

describe('registered seven',()=>{
  it('distinguishes an empty starting place from a saved bench signing; rotation never charges again',async()=>{
    expect(send({type:'sell',buyerId:'edg',playerId:team().roster[0]!.id,cash:1000,serial:get().transferMarket.serial}).ok).toBe(true);
    const missing=team();
    expect(missing.roster).toHaveLength(4);
    expect(startFree('fa-yay').ok).toBe(true);
    await reload();
    expect(get().transferMarket.talk?.seat).toBe('bench');
    finish('fa-yay');
    expect(team().roster).toEqual(missing.roster);
    expect(summary()).toMatchObject({registered:5,imports:1});
    expect(startFree('fa-vo0kashu','vacancy').ok).toBe(true);
    finish('fa-vo0kashu');
    expect(team().roster[4]?.handle.toLowerCase()).toContain('vo0k');
    const before=summary(), from=before.bench[0]!, out=team().roster[4]!;
    expect(get().closeTransferWindow().ok).toBe(true);
    expect(transferWindow(get()).open).toBe(false);
    const book=get().transferMarket, finance=get().clubFinance;
    expect(get().rotateBench(from.id,out.id).ok).toBe(true);
    expect(get().rotateBench(from.id,out.id).ok).toBe(false);
    expect(get().transferMarket).toBe(book);
    expect(get().clubFinance).toBe(finance);
    expect(summary()).toMatchObject({bench:[out],imports:2,salary:before.salary,benchSalary:contractOf(book,out).salary});
    expect(team().roster[4]).toEqual(from);
    await reload();
    expect(team().roster[4]).toEqual(from);
    expect(summary().salary).toBe(before.salary);
  });

  it('signs straight to a selected seat without releasing anyone, and blocks a third import even with room',()=>{
    const starter=team().roster[2]!;
    expect(startFree('fa-yay',{starterId:starter.id}).ok).toBe(true);
    finish('fa-yay');
    expect(team().roster[2]?.handle.toLowerCase()).toBe('yay');
    expect(summary().bench).toEqual([starter]);
    const s=get(), t=team();
    set({teams:{...s.teams,[t.id]:{...t,reserves:[{...starter,nationality:'NL',originRegion:'CN',residencyRegion:'CN'}]}}});
    const locked=get();
    expect(startFree('fa-marved').message).toContain('3 名外援（含替补）');
    expect(get()).toBe(locked);
    expect(summary()).toMatchObject({registered:6,imports:2});
  });

  it('counts both reserve sources, rejects the eighth signing and keeps the displaced player’s edits',async()=>{
    const p=scout(), starter=team().roster[1]!;
    await get().savePlayerEdit('slot',starter.id,{...editOf(starter),aim:62});
    expect(get().academyAction({kind:'promote',id:p.id,outgoing:starter.id}).ok).toBe(true);
    expect(startFree('fa-yay').ok).toBe(true);finish('fa-yay');
    expect(summary()).toMatchObject({registered:7,imports:1});
    const before=get(), signed=team().reserves![0]!;
    const mirror={...signed,id:'old:p:'+playerKey(signed)};
    const mirrors=[...before.youthAcademy.reserves,{player:mirror}];
    expect(registrationSummary({...before,youthAcademy:{...before.youthAcademy,reserves:mirrors}},team())).toEqual(summary());
    expect(importCount(team(),mirrors.map(slot=>slot.player))).toBe(1);
    expect(startFree('fa-vo0kashu').message).toContain('最多注册 7 人');
    expect(send({type:'start',kind:'cash',targetId:before.teams.edg!.roster[0]!.id,sellerId:'edg'}).ok).toBe(false);
    expect(get()).toBe(before);
    expect(get().rotateBench(starter.id,p.id).ok).toBe(true);
    expect(summary().bench.some(q=>q.id===p.id)).toBe(true);
    expect(get().youthAcademy.players).toHaveLength(0);
    await reload();
    expect(team().roster[1]?.aim).toBe(62);
    expect(get().playerPatches[starter.id]?.aim).toBe(62);
    expect(new Set(teamSales(get(),team()).map(playerKey)).size).toBe(7);
  });

  it('rechecks a pending deal and a direct academy promotion after both bench places fill',()=>{
    const p=scout(), before=team().roster;
    expect(startFree('fa-yay').ok).toBe(true);finish('fa-yay');
    expect(startFree('fa-vo0kashu').ok).toBe(true);
    const talk=get().transferMarket.talk!;
    expect(get().academyAction({kind:'bench',id:p.id}).ok).toBe(true);
    const state=get();
    expect(send({type:'personal',id:talk.id,...dealTerms(state,state.freeAgents.find(q=>q.id==='fa-vo0kashu')!)}).message)
      .toContain('最多注册 7 人');
    expect(get()).toBe(state);
    set({youthAcademy:{...state.youthAcademy,scouted:false}});
    const another=scout(), locked=get();
    expect(locked.academyAction({kind:'bench',id:another.id}).ok).toBe(false);
    expect(locked.academyAction({kind:'promote',id:another.id,outgoing:before[0]!.id}).ok).toBe(false);
    expect(get()).toBe(locked);
    expect(team().roster).toEqual(before);
  });

  it('does not use an emergency call-up to bypass the cap and can repair an old surplus without releasing anyone',()=>{
    const t=team(), s=get();
    const overflow=[0,1,2].map(i=>({...t.roster[i]!,id:'legacy-reserve-'+i,handle:'sub'+i,originRegion:t.region}));
    set({teams:{...s.teams,[t.id]:{...t,roster:t.roster.slice(1),reserves:overflow}}});
    const legacy=get();
    expect(legacy.academyAction({kind:'callup'}).ok).toBe(false);
    expect(get()).toBe(legacy);
    expect(get().academyAction({kind:'restore',id:overflow[0]!.id,outgoing:''}).ok).toBe(true);
    expect(summary()).toMatchObject({registered:7,bench:overflow.slice(1)});
    expect(team().roster[4]?.id).toBe(overflow[0]!.id);
  });

  it('prevents trading for a third import even when both existing imports sit out',()=>{
    // Use two bench-willing imports; this test checks registration, not star willingness.
    set({freeAgents:get().freeAgents.map(p=>p.id==='fa-marved'?{...p,rating:87}:p)});
    for (const id of ['fa-yay','fa-marved']) {
      expect(startFree(id).ok).toBe(true);finish(id);
    }
    const s=get();
    expect(summary().imports).toBe(2);
    expect(s.tradeDynastyStarter(team().roster[0]!.id,'prx',s.teams.prx!.roster[0]!.id)).toBe(false);
    expect(get()).toBe(s);
  });

  it('trains bench prospects on the stipend, settles veteran decline and ages contracts without invented appearances',async()=>{
    const p=scout();
    expect(get().academyAction({kind:'bench',id:p.id}).ok).toBe(true);
    expect(trainingCost(team(),get().youthAcademy)).toBe(p.youth.salary);
    expect(startFree('fa-yay').ok).toBe(true);finish('fa-yay');
    const t=team(), vet=t.reserves![1]!;
    const older:Player={...vet,development:{birthYear:1998,simulatedAge:false,potential:95}};
    set({teams:{...get().teams,[t.id]:{...t,reserves:[p,older]}}});
    const balance=get().clubFinance.balance;
    get().simulateCurrentRound(()=>.48);
    expect(get().simulateNextUserMatch(()=>.48)).toBeTruthy();
    const trained=summary().bench.find(isYouth)!;
    expect(trained.youth.xp).toBe(30);
    expect(get().clubFinance.balance).toBe(balance-p.youth.salary);
    const contract=contractOf(get().transferMarket,vet);
    get().startNextSeason();
    const lines=get().seasonReview!.players.filter(row=>row.place==='替补');
    expect(lines.map(row=>row.played)).toEqual([0,0]);
    expect(summary().bench.find(q=>q.id===vet.id)!.aim).toBeLessThan(vet.aim);
    expect(contractOf(get().transferMarket,vet)).toEqual({...contract,years:contract.years-1});
    await reload();
    expect(summary().bench.map(q=>q.id)).toEqual([p.id,vet.id]);
  });
});

it('rekeys the managed side only, keeps each map and four manual picks, refuses stale sessions and restores a real BP',async()=>{
  const rookie=scout(), outgoing=team().roster[2]!;
  expect(get().academyAction({kind:'bench',id:rookie.id}).ok).toBe(true);
  get().simulateCurrentRound(()=>.5);
  const fixture=get().getNextUserMatch()!;
  const scope=liveMatchScope(get()),matchId=fixture.id;
  const initial=createInitialBPVetoState({teamA:get().teams[fixture.teamAId!]!,teamB:get().teams[fixture.teamBId!]!,
    bestOf:fixture.bestOf, userSide:fixture.teamAId===team().id?'A':'B',upperBracketAdvantageTeamA:!!fixture.upperBracketAdvantage});
  const done=autoCompleteBPVeto(initial), maps=done.pickedMaps.map(e=>e.mapId);
  const drafts=Object.fromEntries(buildAutoMatchDrafts(done).map(({teamAAgents,teamBAgents},i)=>
    [i,{teamAAgents:teamAAgents!,teamBAgents:teamBAgents!}]));
  const side=initial.userSide==='A'?'teamA':'teamB';
  const field=side==='teamA'?'teamAAgents':'teamBAgents';
  const map0=maps[0]!, first=drafts[0]![field];
  const preset=Object.keys(AGENTS_BY_ID).find(id=>!Object.values(first).includes(id) && !rookie.agentPool.includes(id))!;
  const withPreset={...team(),mapAgentPresets:{[map0]:{[playerKey(rookie)]:preset}}};
  set({teams:{...get().teams,[withPreset.id]:withPreset}});
  const key=preparationKey(initial,get().phase,get().currentWeek);
  const saved=packPreparation(scope,matchId,key,done,[initial],drafts,{[maps[1]!]: 'EXECUTE_A'},1);
  set({preparation:saved});
  const session={scope,matchId,initial,maps},state=get();
  expect(state.rotateBench(rookie.id,outgoing.id).ok).toBe(false);
  expect(state.rotateBench(rookie.id,outgoing.id,{...session,scope:'stale'}).ok).toBe(false);
  expect(state.rotateBench(rookie.id,outgoing.id,{...session,maps:maps.slice(1)}).ok).toBe(false);
  expect(get()).toBe(state);
  expect(state.rotateBench(rookie.id,outgoing.id,session).ok).toBe(true);
  expect(get().rotateBench(outgoing.id,rookie.id,session).ok).toBe(false);
  await reload();
  const next={...initial,[side]:team()};
  const restored=restorePreparation(next,scope,matchId,preparationKey(next,get().phase,get().currentWeek),get().preparation)!;
  expect(restored.drafts[0]![field][rookie.id]).toBe(preset);
  expect(restored.activeMap).toBe(1);
  expect(restored.openings).toEqual(saved.openings);
  for (const [i,row] of Object.entries(restored.drafts)) {
    const picks=row[field];
    expect(picks[rookie.id]).toBeTruthy();
    expect(picks[outgoing.id]).toBeUndefined();
    for (const p of team().roster.filter(q=>q.id!==rookie.id)) expect(picks[p.id]).toBe(drafts[Number(i)]![field][p.id]);
    const opp=side==='teamA'?'teamBAgents':'teamAAgents';
    expect(row[opp]).toEqual(drafts[Number(i)]![opp]);
  }
});

it('rejects a starter promise for a bench signing without mutating the career and saves rotation instead', async ()=>{
  const id='fa-yay';
  expect(startFree(id).ok).toBe(true);
  const before=get(), talk=before.transferMarket.talk!, target=before.freeAgents.find(p=>p.id===id)!;
  const terms=dealTerms(before,target,'bench');
  const forged=send({type:'personal',id:talk.id,...terms,promise:'starter'});
  expect(forged).toMatchObject({ok:false,message:expect.stringContaining('定位承诺只能选轮换/替补')});
  expect(get()).toBe(before);
  expect(send({type:'personal',id:talk.id,...terms}).ok).toBe(true);
  await reload();
  expect(team().reserves?.some(p=>playerKey(p)===playerKey(target))).toBe(true);
  expect(contractOf(get().transferMarket,target).promise).toBe('rotation');
});
