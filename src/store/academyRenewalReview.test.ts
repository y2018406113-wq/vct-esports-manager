import { afterEach, describe, expect, it } from 'vitest';
import { createSeededRng } from '../engine/SeededRng';
import { dateContracts, expireSeasonContracts } from './contractMarket';
import { expiringAcademy, renewalQuote, signAcademyRenewals } from './contractRenewal';
import { playerKey } from './playerRegions';
import { contractOf } from './transferEngine';
import { createSnapshotFromState, useCareerStore } from './useCareerStore';
import { exportSaveJson, parseSaveTransfer } from './saveTransfer';

const get=useCareerStore.getState, set=useCareerStore.setState;
const slot='hist-2024:edg:career:academy-review-401';
afterEach(()=>get().resetStore());

function scout(n:number) {
  for(let i=0;i<n;i++) {
    if(i) set({youthAcademy:{...get().youthAcademy,scouted:false}});
    const result=get().academyAction({kind:'scout',region:'CN'});
    expect(result.ok,result.message).toBe(true);
  }
  return get().youthAcademy.players;
}
function start(n=2) {
  get().startNewCareer('hist-2024:edg',slot);
  return scout(n);
}
const offers=()=>get().youthAcademy.players.map(p=>{
  const q=renewalQuote(get(),p.id,1)!;
  return {playerId:p.id,quoteId:q.quoteId,promise:'starter' as const,years:1,salary:q.floor};
});
function finishYear() {
  for(let i=0;i<12&&get().phase!=='COMPLETED';i++) get().simulateCurrentStage(createSeededRng(202412+i));
  expect(get().phase).toBe('COMPLETED');
}

describe('academy year-end review',()=>{
  it('keeps academy contracts until the real final and rolls signed youth forward while releasing only unsigned youth',async()=>{
    const kids=start();
    const keys=kids.map(playerKey);
    finishYear();
    const ended=get();
    expect(expiringAcademy(ended,ended.teams[ended.userTeamId!]!).map(playerKey)).toEqual(keys);
    expect(ended.freeAgents.some(p=>keys.includes(playerKey(p)))).toBe(false);
    const [request]=offers();
    const signed=await ended.renewPlayerContract(request!);
    expect(signed.ok,signed.message).toBe(true);
    const before=get();
    expect(before.clubFinance.balance).toBe(ended.clubFinance.balance-request!.salary);
    const loaded=await parseSaveTransfer(await exportSaveJson(createSnapshotFromState(before)!));
    expect(loaded.transferMarket?.contracts[keys[0]!]?.renewal?.startsSeason).toBe(2025);
    expect(await get().loadCareerFromSlot(slot)).toBe(true);
    expect(get().openDynastyOffseason()).toBe(true);
    const now=get();
    expect(now.seasonYear).toBe(2025);
    expect(now.seasonReview?.players.filter(p=>p.place==='青训')).toHaveLength(2);
    expect(now.youthAcademy.players.map(playerKey)).toContain(keys[0]);
    expect(now.youthAcademy.players.map(playerKey)).not.toContain(keys[1]);
    expect(now.freeAgents.filter(p=>playerKey(p)===keys[1])).toHaveLength(1);
    expect(contractOf(now.transferMarket,now.youthAcademy.players.find(p=>playerKey(p)===keys[0])!))
      .toMatchObject({salary:request!.salary,expiresAfter:2025,prepaidThrough:2025});
  });

  it('bulk accepts only eligible displayed academy offers, with exact cost and no partial payment on error',async()=>{
    start(3);
    const state=get(), req=offers(), total=req.reduce((n,q)=>n+q.salary,0);
    const broke={...state,clubFinance:{...state.clubFinance,balance:total-1}};
    expect(signAcademyRenewals(broke,req)).not.toHaveProperty('patch');
    expect(signAcademyRenewals(state,[req[0]!,req[0]!])).not.toHaveProperty('patch');
    expect(signAcademyRenewals(state,[req[0]!,{...req[1]!,quoteId:'stale'}])).not.toHaveProperty('patch');
    const real=await get().renewAcademyContracts(req);
    expect(real.ok,real.message).toBe(true);
    expect(get().clubFinance.balance).toBe(state.clubFinance.balance-total);
    expect(await get().loadCareerFromSlot(slot)).toBe(true);
    const reloaded=get();
    expect(reloaded.clubFinance.ledger.filter(a=>a.id.startsWith('renewal:'))).toHaveLength(3);
    expect(reloaded.youthAcademy.players.every(p=>!!contractOf(reloaded.transferMarket,p).renewal)).toBe(true);
    expect((await reloaded.renewAcademyContracts(req)).ok).toBe(false);
    expect(get().clubFinance.balance).toBe(reloaded.clubFinance.balance);
  });

  it('keeps old shelf entries and avoids replacing existing free-market bids during academy release',()=>{
    const [kid]=start(1);
    const s=get(), key=playerKey(kid!), book=structuredClone(s.transferMarket);
    delete book.contracts[key];
    const legacy={...s,transferMarket:book};
    const dated=dateContracts(legacy);
    expect(dated.contracts[key]?.expiresAfter).toBe(s.seasonYear);
    const completed={...legacy,phase:'COMPLETED' as const,transferMarket:{...dated,
      freeAuctions:[{playerKey:'existing-free-agent',origin:'edg',bids:[]}] }};
    expect(renewalQuote(completed,kid!.id)?.blocked).toBe('');
    const patch=expireSeasonContracts(completed,'academy-rollover');
    expect(patch.transferMarket?.freeAuctions?.map(a=>a.playerKey)).toEqual(['existing-free-agent',key]);
    expect(patch.youthAcademy?.players).toHaveLength(0);
  });
});
