import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { MatchReport, Player } from '../types';
import { nextChallengersFixture } from './challengers';
import { admitGrassroots, buildGrassrootsSquad, GRASSROOTS_OPENING_FUNDS } from './grassroots';
import { playerKey } from './playerRegions';
import { contractOf, dealTerms, planDeal, salaryRequest, starInterest } from './transferEngine';
import { useCareerStore } from './useCareerStore';

const get = useCareerStore.getState, set = useCareerStore.setState;
const config = {region:'CN',name:'潮汐训练社',shortName:'TIDE',primaryColor:'#194073',secondaryColor:'#E4A54D'} as const;
const home = () => get().teams[get().userTeamId!]!;
const send = get().negotiateTransfer;
function directStarter(p:Player) {
  return { type:'start', sellerId:p.teamId==='free-agent' ? null : p.teamId, targetId:p.id,
    kind:p.teamId==='free-agent' ? 'free':'cash', seat:{starterId:home().roster.find(q=>q.role===p.role)!.id} } as const;
}

beforeEach(() => { expect(get().startGrassrootsCareer(config).ok).toBe(true); });
afterEach(() => get().resetStore());

describe('grassroots recruitment and founding five',()=>{
  it('raises the floor of all five local prospects without changing salary, regional eligibility or the opening purse',()=>{
    for (const region of ['CN','Pacific','Americas','EMEA'] as const) {
      for (let i=0;i<10;i++) {
        const plan=buildGrassrootsSquad({...config,region,name:'新军'+i})!;
        expect(plan.team.budget).toBe(GRASSROOTS_OPENING_FUNDS);
        expect(plan.wages.reduce((n,w)=>n+w,0)).toBe(25_000);
        expect(plan.team.roster).toHaveLength(5);
        plan.team.roster.forEach((p,j)=>{
          expect(p.residencyRegion).toBe(region);
          expect(p.rating).toBeGreaterThanOrEqual(j<3?75:76);
          expect(p.rating).toBeLessThanOrEqual(j<3?77:80);
          expect(p.development!.potential).toBeGreaterThanOrEqual(j<3?80:89);
          expect(p.development!.potential).toBeGreaterThan(p.rating);
        });
      }
    }
  });

  it.each([
    ['nova','qiutiaN',78,180_000],
    ['jdg','Zhe',83,220_000],
  ] as const)('signs %s %s to the actual five and fields the recruit after reload',async(club,handle,ovr,balance)=>{
    const s=get(), p=s.teams[club]!.roster.find(p=>p.handle===handle)!;
    expect(p.rating).toBe(ovr);
    const proposal=directStarter(p);
    const before=home().roster.map(playerKey);
    set({clubFinance:{...s.clubFinance,balance}});
    expect(send(proposal).ok).toBe(true);
    const {id,asking}=get().transferMarket.talk!;
    if (ovr===78) expect(asking).toBeLessThan(contractOf(s.transferMarket,p).value);
    expect(send({type:'club',id,cash:asking,bonus:0}).ok).toBe(true);
    const terms=dealTerms(get(),p);
    expect(send({type:'personal',id,...terms,salary:1}).ok).toBe(false);
    expect(get().clubFinance.balance).toBe(balance);
    expect(send({type:'personal',id,...terms}).ok).toBe(true);
    expect(get().clubFinance.balance).toBe(balance-asking-terms.salary*terms.years);
    expect(home().roster.map(playerKey)).toContain(playerKey(p));
    expect(home().reserves?.map(playerKey)).toContain(proposal.seat.starterId.split(':p:').at(-1));
    expect([...home().roster,...home().reserves!].map(playerKey)).toEqual(expect.arrayContaining(before));
    expect(get().teams[club]!.roster.map(playerKey)).not.toContain(playerKey(p));
    await get().saveCurrentCareer();
    get().returnToLobby();
    expect(await get().loadCareerFromSlot(s.activeSlotId!)).toBe(true);
    const fixture=nextChallengersFixture(get().challengers!,home().id)!;
    expect(get().prepareChallengersMatch(fixture.id).ok).toBe(true);
    const live=get().activeChallengersMatch!;
    expect((live.controlledSide==='A'?live.teamA:live.teamB).roster.map(playerKey)).toContain(playerKey(p));
  });

  it('reduces weak results penalties only with an actual start and a starter promise, and further after promotion',()=>{
    const s=get(), p=s.teams.jdg!.roster.find(p=>p.handle==='Zhe')!;
    const losses:Record<string,MatchReport>={};
    for (let i=0;i<8;i++) losses['loss'+i]={id:'loss'+i,year:s.seasonYear,teamA:home(),teamB:s.teams.jdg!,
      score:[0,2],maps:[],players:[]};
    set({matchReports:losses});
    const terms=dealTerms(get(),p), proposal=directStarter(p);
    const starting=planDeal(get(),proposal)!.mine, bench=planDeal(get(),{...proposal,seat:'bench'})!.mine;
    const lower=salaryRequest(get(),p,terms,starting).minimum;
    expect(lower).toBeLessThan(salaryRequest(get(),p,terms,bench).minimum);
    expect(lower).toBeLessThan(salaryRequest(get(),p,{...terms,promise:'rotation'},starting).minimum);
    const interest=starInterest(get(),p,starting,{...terms,salary:lower})!;
    expect(interest.refusal).toBe('');
    const field=admitGrassroots(s.grassroots!,s.teams,2027)!;
    const promoted={...get(),...field,seasonYear:2027,phase:'KICKOFF' as const,
      matchReports:Object.fromEntries(Object.entries(losses).map(([k,r])=>[k,{...r,year:2027}]))};
    expect(salaryRequest(promoted,p,terms,starting).minimum).toBeLessThan(lower);
    expect(starInterest(promoted,p,starting,{...terms,salary:lower})!.score).toBeGreaterThan(interest.score);
  });

  it('protects established 88+ cores even when the new club can pay any release and salary',()=>{
    const s=get(), p=s.teams.xlg!.roster.find(p=>p.handle==='happywei')!;
    set({clubFinance:{...s.clubFinance,balance:1_000_000}});
    expect(send({...directStarter(p),kind:'clause'}).ok).toBe(true);
    const id=get().transferMarket.talk!.id;
    const reply=send({type:'personal',id,...dealTerms(get(),p),promise:'core',salary:100_000});
    expect(reply.ok).toBe(false);
    expect(reply.message).toContain('核心暂不考虑次级联赛');
    expect(get().clubFinance.balance).toBe(1_000_000);
    expect(home().roster.map(playerKey)).not.toContain(playerKey(p));
  });

  it('allows a VCT reserve to start and protects the top competing free-agent bid',()=>{
    const s=get(), bench=s.teams.kru!.reserves![0]!, free=s.freeAgents.find(p=>p.handle==='cNed')!;
    const proposal=directStarter(bench);
    const regular=planDeal(s,proposal)!.mine;
    expect(starInterest(s,bench,regular,dealTerms(s,bench))!.reasons).toContain('替补转首发');
    expect(send(proposal).ok).toBe(true);
    const offer=get().transferMarket.talk!;
    expect(offer.asking).toBeLessThan(contractOf(s.transferMarket,bench).value);
    expect(send({type:'cancel',id:offer.id}).ok).toBe(true);
    const bid=26_500;
    set({transferMarket:{...s.transferMarket,freeAuctions:[{playerKey:playerKey(free),origin:'edg',bids:[{club:'jdg',salary:bid}]}]}});
    expect(send(directStarter(free)).ok).toBe(true);
    const id=get().transferMarket.talk!.id;
    const terms=dealTerms(get(),free);
    expect(send({type:'personal',id,...terms,salary:bid-1}).ok).toBe(false);
    expect(send({type:'personal',id,...terms,salary:bid}).ok).toBe(true);
    expect(home().roster.map(playerKey)).toContain(playerKey(free));
    expect(get().clubFinance.balance).toBe(GRASSROOTS_OPENING_FUNDS-terms.years*bid);
  });
});
