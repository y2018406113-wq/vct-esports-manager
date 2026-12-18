import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { MatchReport, Player } from '../types';
import { contractOf, dealTerms, marqueeRate, planDeal, starInterest, transferBook } from './transferEngine';
import { useCareerStore } from './useCareerStore';
import { playerKey } from './playerRegions';
import { domesticTestRoster } from './residency.fixture';

const get = useCareerStore.getState, set = useCareerStore.setState;
const home = () => get().teams.xlg!;
const target = () => get().teams.prx!.roster.find(p => p.handle === 'Primmie')!;
const send = get().negotiateTransfer;
const talk = () => get().transferMarket.talk!;
const proposal = (p:Player = target()) => ({type:'start',kind:'cash',sellerId:p.teamId,targetId:p.id,seat:'bench'} as const);
function form(wins:number) {
  const s = get(), reports: Record<string,MatchReport> = {};
  for (let i=0;i<8;i++) reports['round'+i] = {
    id:'round'+i, year:s.seasonYear, teamA:home(), teamB:s.teams.prx!,
    score:i<wins?[2,0]:[0,2], maps:[], players:[],
  };
  set({matchReports:reports});
}

beforeEach(() => {
  get().startNewCareer('xlg','v33-transfer');
  set({teams:{...get().teams,xlg:domesticTestRoster(home())}});
});
afterEach(() => get().resetStore());

describe('V3.3 marquee transfer negotiations',()=>{
  it('rejects ordinary fees for a wealthy club star and preserves a real saved release clause',()=>{
    const s=get(), p=target(), c=contractOf(s.transferMarket,p);
    expect(marqueeRate(s.teams.prx!,p)).toBeGreaterThan(.5);
    expect(send(proposal()).ok).toBe(true);
    expect(talk().asking).toBeGreaterThan(2*c.value);
    expect(talk().asking).toBeLessThanOrEqual(c.clause);
    const result=send({type:'club',id:talk().id,cash:c.value,bonus:0});
    expect(result).toMatchObject({ok:false,message:expect.stringContaining('母队非卖品溢价')});
    expect(get().clubFinance).toBe(s.clubFinance);
    const saved={...s.transferMarket,contracts:{...s.transferMarket.contracts,[playerKey(p)]:{...c,clause:220000}}};
    const book=transferBook(s,saved);
    expect(contractOf(book,p).clause).toBe(220000);
  });

  it('welcomes a second starter in any role and only penalizes a third or a real bench seat',()=>{
    const s=get(), p=target(), club=home();
    const terms={...dealTerms(s,p), salary:80_000, promise:'starter'} as const;
    const altRole=p.role==='Controller'?'Initiator':'Controller';
    const rest=club.roster.slice(1).map(player=>({...player,role:altRole as Player['role']}));
    const sameRole=(count:number)=>rest.map((player,i)=>i<count?{...player,role:p.role,rating:78+i}:player);
    const first=starInterest(s,p,{...club,roster:[p,...sameRole(0)]},terms)!;
    const second=starInterest(s,p,{...club,roster:[p,...sameRole(1)]},terms)!;
    const third=starInterest(s,p,{...club,roster:[p,...sameRole(2)]},terms)!;
    const bench=starInterest(s,p,{...club,roster:[{...club.roster[0]!,role:altRole},...sameRole(1)],reserves:[p]},terms)!;
    expect(second).toEqual(first);
    expect(third.score).toBe(second.score-31);
    expect(third.reasons).toContain('队内同位置竞争激烈');
    expect(bench.score).toBeLessThan(second.score);
    expect(bench.reasons).toContain('替补席');
  });

  it('does not let a release payment and huge wages buy a move onto a blocked bench',()=>{
    const s=get(), p=target();
    expect(send({...proposal(),kind:'clause'}).ok).toBe(true);
    expect(talk().stage).toBe('personal');
    const result=send({type:'personal',id:talk().id,...dealTerms(s,p),salary:120000,promise:'rotation'});
    expect(result).toMatchObject({ok:false,message:expect.stringContaining('队内同位置竞争激烈')});
    expect(result.message).toContain('ZmjjKK');
    expect(get().clubFinance).toBe(s.clubFinance);
    expect(get().teams).toBe(s.teams);
  });

  it('re-evaluates the projected five, recent matches and title credentials, and signs only when terms fit',()=>{
    const p=target(), seat={starterId:home().roster[0]!.id};
    const request={...proposal(),seat,kind:'clause'} as const;
    const mine=planDeal(get(),request)!.mine;
    const terms={...dealTerms(get(),p),salary:80000,promise:'core'} as const;
    const neutral=starInterest(get(),p,mine,terms)!;
    expect(neutral.reasons).not.toContain('竞争');
    set({championTeamId:home().id});
    expect(starInterest(get(),p,mine,terms)!.score).toBeGreaterThan(neutral.score);
    set({championTeamId:null});
    form(0);
    expect(send(request).ok).toBe(true);
    expect(send({type:'personal',id:talk().id,...terms}).message).toContain('近期战绩吸引力不足');
    form(7);
    expect(send({type:'personal',id:talk().id,...terms,salary:1}).message).toContain('年薪');
    expect(send({type:'personal',id:talk().id,...terms}).ok).toBe(true);
    expect(home().roster.map(playerKey)).toContain(playerKey(p));
  });
  it('blocks an attempted bench bypass in a bundle before charging either wage',()=>{
    const s=get(), p=target(), teammate=s.teams.prx!.roster[0]!, outgoing=home().roster[3]!;
    const chosen=send({type:'start',kind:'swap',targetId:teammate.id,targetIds:[teammate.id,p.id],
      sellerId:p.teamId,outgoingIds:[outgoing.id]});
    expect(chosen.ok,chosen.message).toBe(true);
    expect(send({type:'club',id:talk().id,cash:talk().asking,bonus:0}).ok).toBe(true);
    const result=send({type:'personal',id:talk().id,...dealTerms(s,teammate)});
    expect(result.message).toContain('Primmie 拒绝加盟');
    expect(get().clubFinance).toBe(s.clubFinance);
    expect(get().teams).toBe(s.teams);
  });
  it('limits recent form to eight series and caps the impact of larger salaries',()=>{
    const p=target(), request=proposal(), mine=planDeal(get(),request)!.mine;
    form(2);
    const s=get(), terms=dealTerms(s,p);
    const before=starInterest(s,p,mine,{...terms,salary:85000})!;
    const older={...s.matchReports.round0!,year:s.seasonYear-1,id:'older'};
    const after=starInterest({...s,matchReports:{...s.matchReports,older}},p,mine,{...terms,salary:850000})!;
    expect(after).toEqual(before);
    expect(before.reasons).toContain('近 8 场 2 胜');
    expect(before.refusal).toContain('近期战绩吸引力不足');
  });
  it('only applies recent settled sponsorship standing to a new contract decision',()=>{
    const s=get(), p=target(), terms=dealTerms(s,p), mine=planDeal(s,proposal())!.mine;
    const base=starInterest(s,p,mine,terms)!;
    const ledger=[...s.clubFinance.ledger,{
      id:'partner:2025:xlg:result',kind:'sponsorPenalty' as const,category:'SPONSOR' as const,
      seasonYear:2025,amount:-4000,note:'上季未达标',date:'2025-12-10',
    }];
    const decision=starInterest({...s,clubFinance:{...s.clubFinance,ledger}},p,mine,terms)!;
    expect(decision.score).toBe(base.score-3);
    expect(decision.reasons).toContain('俱乐部赞助声望 -3');
  });
});
