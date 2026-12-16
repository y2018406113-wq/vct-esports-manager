import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { DealKind, IncomingBid } from '../types/transfer';
import { CRISIS_SIGNING_MAX_SALARY } from './financeCrisis';
import { clubPlayers, contractOf, dealTerms, ensureCrisisFreeAgents, negotiate, salePlan, transferBook } from './transferEngine';
import { domesticTestRoster } from './residency.fixture';
import { playerKey } from './playerRegions';
import { useCareerStore, type CareerState } from './useCareerStore';

const get=useCareerStore.getState;
const scoped=(balance=-4000):CareerState=>{
  const s=get();
  return {...s,clubFinance:{...s.clubFinance,balance}};
};
const withVacancy=(s:CareerState):CareerState=>{
  const t=s.teams.xlg!;
  return {...s,teams:{...s.teams,[t.id]:{...t,roster:t.roster.slice(0,4)}}};
};
beforeEach(()=>{
  get().startNewCareer('xlg','v33-crisis-transfers');
  useCareerStore.setState({teams:{...get().teams,xlg:domesticTestRoster(get().teams.xlg!)}});
});
afterEach(()=>get().resetStore());

describe('insolvency transfer guard',()=>{
  it('freezes all paid mechanisms at zero or debt, even a previously opened personal contract',()=>{
    const healthy=scoped(900_000), target=healthy.teams.prx!.roster[0]!;
    const start={type:'start',targetId:target.id,sellerId:target.teamId} as const;
    for (const balance of [-4000,0]) for (const kind of ['cash','loan','swap','clause'] satisfies DealKind[]) {
      expect(negotiate(scoped(balance),{...start,kind})).toMatchObject({ok:false,message:expect.stringContaining('资金危机')});
    }
    const opened=negotiate(healthy,{...start,kind:'clause'});
    expect(opened.ok,opened.message).toBe(true);
    const before=opened.patch!.transferMarket!.talk!;
    const paused={...scoped(),...opened.patch};
    expect(negotiate(paused,{type:'personal',id:before.id,...dealTerms(healthy,target)})).toMatchObject({
      ok:false,message:expect.stringContaining('资金危机'),
    });
    expect(negotiate(paused,{type:'cancel',id:before.id}).ok).toBe(true);
    expect(negotiate(healthy,{...start,kind:'cash'}).ok).toBe(true);
  });

  it('offers two stable domestic fallbacks only in crisis and never recreates one already signed',()=>{
    expect(ensureCrisisFreeAgents(scoped(1))).toEqual({});
    const s=withVacancy(scoped());
    const a=ensureCrisisFreeAgents(s);
    expect(ensureCrisisFreeAgents(s)).toEqual(a);
    const candidates=a.freeAgents!.filter(p=>p.id.startsWith('crisis-fa-'));
    expect(candidates).toHaveLength(2);
    expect(candidates.every(p=>p.residencyRegion==='CN' && p.rating>=65 && p.rating<=69)).toBe(true);
    expect(ensureCrisisFreeAgents({...s,...a})).toEqual({});
    const used=candidates[0]!;
    const alreadySigned={...s,...a,teams:{...s.teams,xlg:{...s.teams.xlg!,
      roster:[...s.teams.xlg!.roster,{...used,id:'xlg:p:'+used.id,teamId:'xlg'}]}},
      freeAgents:a.freeAgents!.filter(p=>p.id!==used.id)};
    expect(ensureCrisisFreeAgents(alreadySigned)).toEqual({});
  });

  it('signs a legitimate domestic emergency FA for one year without an upfront fee or invented prepayment',()=>{
    const before=withVacancy(scoped()), s={...before,...ensureCrisisFreeAgents(before)};
    const p=s.freeAgents.find(row=>row.id.startsWith('crisis-fa-'))!;
    const star=s.freeAgents.find(row=>!row.id.startsWith('crisis-fa-'))!;
    const opening=(targetId:string)=>negotiate(s,{type:'start',kind:'free',targetId,sellerId:null,seat:'vacancy'});
    expect(opening(star.id).message).toContain('不符合低薪免签条件');
    const free=opening(p.id);
    expect(free.ok,free.message).toBe(true);
    const talking={...s,...free.patch};
    const terms=dealTerms(talking,p);
    const sign=(overrides:Partial<typeof terms>={})=>negotiate(talking,{
      type:'personal',id:talking.transferMarket.talk!.id,...terms,...overrides,
    });
    expect(terms).toMatchObject({years:1});
    expect(terms.salary).toBeLessThanOrEqual(CRISIS_SIGNING_MAX_SALARY);
    expect(sign({years:2}).message).toContain('一年合同');
    expect(sign({salary:6001}).message).toContain('不超过 6,000');
    const signed=sign();
    expect(signed.ok,signed.message).toBe(true);
    expect(signed.message).toContain('签约不扣款');
    const current={...talking,...signed.patch};
    expect(current.teams.xlg!.roster.map(playerKey)).toContain(playerKey(p));
    expect(current.freeAgents.some(row=>row.id===p.id)).toBe(false);
    expect(current.clubFinance).toBe(s.clubFinance);
    expect(contractOf(transferBook(current,current.transferMarket),p)).toMatchObject({
      salary:terms.salary,years:1,prepaidThrough:0,
    });
  });

  it('blocks a zero-cash or revenue-side AI swap, but still permits refusing and straight cash sales',()=>{
    const s=scoped(), home=s.teams.xlg!;
    const offers=Object.values(s.teams).flatMap(buyer=>home.roster.flatMap(p=>{
      const deal=salePlan(s,p.id,buyer.id);
      return deal?[deal]:[];
    }));
    const deal=offers[0]!;
    expect(deal).toBeDefined();
    const bid:IncomingBid={id:'ai-swap-crisis',buyerId:deal.buyer.id,playerId:deal.player.id,
      cash:5_000,expires:2,estimated:false,ceiling:50_000,swapId:clubPlayers(deal.buyer)[0]!.id};
    const withBid={...s,transferMarket:{...s.transferMarket,inbox:[bid]}};
    expect(negotiate(withBid,{type:'reply',id:bid.id,action:'accept',confirmReplacementId:bid.swapId}).message).toContain('暂停买入、互换');
    for (const cash of [0,1000]) expect(negotiate(withBid,{
      type:'reply',id:bid.id,action:'counter',swapId:bid.swapId,cash,
    }).message).toContain('暂停买入、互换');
    expect(negotiate(withBid,{type:'reply',id:bid.id,action:'reject'}).ok).toBe(true);
    const cash=deal.ceiling;
    const sale=negotiate(s,{type:'sell',buyerId:deal.buyer.id,playerId:deal.player.id,cash,serial:s.transferMarket.serial});
    expect(sale.ok,sale.message).toBe(true);
    expect(sale.patch?.clubFinance?.balance).toBe(s.clubFinance.balance+cash);
    expect(sale.patch?.clubFinance?.ledger.at(-1)).toMatchObject({kind:'sale',amount:cash});
    expect(sale.patch?.teams?.xlg?.roster.length).toBe(home.roster.length-1);
  });
});
