import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cancelledRenewals, projectRenewal, renewalQuote, signRenewal, validContractRenewal } from './contractRenewal';
import { contractOf, salePlan, transferBook } from './transferEngine';
import { playerKey } from './playerRegions';
import { domesticTestRoster } from './residency.fixture';
import { createSnapshotFromState, useCareerStore, type CareerState } from './useCareerStore';
import { exportSaveJson, parseSaveTransfer } from './saveTransfer';
import type { MatchReport } from '../types';

const get=useCareerStore.getState, set=useCareerStore.setState;
const slot='v340-renewal-test';
const player=()=>get().teams.xlg!.roster[0]!;
const request=(s:CareerState, years=2)=>{
  const quote=renewalQuote(s,player().id,years,'starter')!;
  return {playerId:quote.player.id,quoteId:quote.quoteId,years,promise:'starter' as const,salary:quote.floor};
};

beforeEach(()=>{
  get().startNewCareer('xlg',slot);
  const s=get(), team=domesticTestRoster(s.teams.xlg!), p=team.roster[0]!;
  const book=s.transferMarket, key=playerKey(p), c=contractOf(book,p);
  set({teams:{...s.teams,xlg:team},transferMarket:{...book,contracts:{...book.contracts,
    [key]:{...c,years:1,expiresAfter:s.seasonYear,prepaidThrough:0}}}});
});
afterEach(()=>get().resetStore());

describe('binding player renewals',()=>{
  it('pays only the extension while preserving the active wage and unpaid current season; projects at next year',()=>{
    const s=get(), p=player(), original=contractOf(s.transferMarket,p), req=request(s);
    const result=signRenewal(s,req);
    expect(result.ok,result.message).toBe(true);
    const next={...s,...result.patch};
    const c=contractOf(next.transferMarket,p);
    expect(next.clubFinance.balance).toBe(s.clubFinance.balance-req.salary*2);
    expect(next.clubFinance.ledger.at(-1)).toMatchObject({kind:'salary',amount:-req.salary*2});
    expect(c).toMatchObject({salary:original.salary,years:1,prepaidThrough:0,expiresAfter:s.seasonYear+2});
    expect(c.renewal).toMatchObject({clubId:'xlg',startsSeason:s.seasonYear+1,salary:req.salary,years:2});
    expect(validContractRenewal(c.renewal,c.expiresAfter)).toBe(true);
    expect(projectRenewal(c,p.teamId,s.seasonYear)).toBe(c);
    const nextYear={...next,seasonYear:s.seasonYear+1};
    const active=contractOf(transferBook(nextYear,nextYear.transferMarket,true),p);
    expect(active).toMatchObject({salary:req.salary,years:2,prepaidThrough:s.seasonYear+2,expiresAfter:s.seasonYear+2});
    expect(active.renewal).toBeUndefined();
    expect(signRenewal(next,{...req,quoteId:renewalQuote(next,p.id,2)!.quoteId}).message).toContain('已确认续约');
  });

  it('rejects low wages, rotation promises for a star, stale quotes, active fixtures, and unaffordable terms',()=>{
    const state=get(), p=player(), req=request(state);
    const refusal=signRenewal(state,{...req,salary:1});
    expect(refusal).toMatchObject({ok:false,message:expect.stringContaining('年薪至少')});
    expect(refusal.patch).toBeUndefined();
    expect(p.rating).toBeGreaterThanOrEqual(87);
    expect(signRenewal(state,{...req,promise:'rotation',salary:100_000}).message).toContain('不接受轮换');
    expect(signRenewal({...state,careerId:'other-save'},req).message).toContain('名单或合同已变化');
    expect(signRenewal({...state,clubFinance:{...state.clubFinance,balance:0}},req).message).toContain('财政预警');
    expect(signRenewal({...state,clubFinance:{...state.clubFinance,balance:1000}},req).message).toContain('可用资金不足');
    expect(signRenewal({...state,phase:'COMPLETED'},req).message).toContain('已到期');
    expect(signRenewal({...state,preparation:{} as CareerState['preparation']},req).message).toContain('备战或实况');
  });

  it('treats actual recent results, ACS, and rival bids as leverage without inventing any offer',()=>{
    const s=get(), p=player(), partner=s.teams.prx!;
    const neutral=renewalQuote(s,p.id,1)!;
    const report:MatchReport={id:'x',year:s.seasonYear,teamA:s.teams.xlg!,teamB:partner,score:[0,2],
      maps:[['haven',2,13,'quick'],['bind',2,13,'quick']],players:[[p.id,p.handle,'A',30,31,18,5,8000,85,21,3,1,7950]]};
    const losing={...s,matchReports:{x:report}};
    const withPressure={...losing,transferMarket:{...s.transferMarket,inbox:[{
      id:'verified-rival',buyerId:partner.id,playerId:p.id,cash:180_000,expires:s.transferMarket.round+1,
      estimated:false,ceiling:200_000,
    }]}};
    const quote=renewalQuote(withPressure,p.id,1)!;
    expect(quote.notes).toContain('收到 1 份真实挖角报价');
    expect(quote.notes).toContain('近期 ACS 265.0');
    expect(quote.floor).toBeGreaterThan(renewalQuote(losing,p.id,1)!.floor);
    expect(renewalQuote(losing,p.id,1)!.floor).toBeGreaterThan(neutral.floor);
  });

  it('uses the real career action, persists through export/reload, and refunds an unused renewal once on sale',async()=>{
    const before=get(), p=player(), req=request(before,1);
    const ok=await get().renewPlayerContract(req);
    expect(ok.ok,ok.message).toBe(true);
    const renewed=get();
    const imported=await parseSaveTransfer(await exportSaveJson(createSnapshotFromState(renewed)!));
    expect(imported.transferMarket?.contracts[playerKey(p)]?.renewal?.startsSeason).toBe(before.seasonYear+1);
    expect(await get().loadCareerFromSlot(slot)).toBe(true);
    expect(contractOf(get().transferMarket,player()).renewal?.salary).toBe(req.salary);
    const s=get(), candidates=Object.keys(s.teams).map(id=>salePlan(s,player().id,id)).filter(deal=>!!deal);
    const deal=candidates[0]!;
    const cash=deal.ceiling;
    const sold=s.negotiateTransfer({type:'sell',buyerId:deal.buyer.id,playerId:player().id,cash,serial:s.transferMarket.serial});
    expect(sold.ok,sold.message).toBe(true);
    const after=get(), inherited=after.transferMarket.contracts[playerKey(p)]!;
    expect(inherited).toMatchObject({expiresAfter:s.seasonYear,prepaidThrough:0});
    expect(inherited.renewal).toBeUndefined();
    expect(after.clubFinance.balance).toBe(s.clubFinance.balance+cash+req.salary);
    expect(after.clubFinance.ledger.slice(-2).map(row=>row.amount)).toEqual([cash,req.salary]);
    expect(after.clubFinance.ledger.at(-1)?.note).toContain('退回尚未生效');
    expect(cancelledRenewals(s,{...after})).toEqual({});
    expect(cancelledRenewals(after,{teams:after.teams})).toEqual({});
  });
});
