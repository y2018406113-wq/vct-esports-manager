import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { listPlayers, pendingOffers } from '../components/lobby/manager/market';
import type { Player, ScheduleMatch } from '../types';
import type { DepartureRequest } from '../types/transfer';
import { createSeededRng } from '../engine/SeededRng';
import { afterSeriesRequests, requestFor } from './departureRequests';
import { domesticTestRoster } from './residency.fixture';
import { expireSeasonContracts } from './contractMarket';
import { renewalBlock } from './contractRenewal';
import { departureNewsEvents } from './careerNewsEvents';
import { addLeagueNews } from './leagueNews';
import { getPlayerMorale } from './moraleSystem';
import { playerKey } from './playerRegions';
import { getActiveStageMatches, useCareerStore, type CareerStore } from './useCareerStore';
import { clubDemand, contractOf, defaultContract, negotiate, salePlan, transferBook } from './transferEngine';

const get = useCareerStore.getState;
const set = useCareerStore.setState;
const home = () => get().teams.xlg!;
const book = () => get().transferMarket;
const send = (playerId:string,listed:boolean) => get().negotiateTransfer({type:'list',playerId,listed});
function request(p:Player,listed=false,reason:DepartureRequest['reason']='slump'):DepartureRequest {
  return {club:p.teamId,year:get().seasonYear,listed,reason};
}
function fixture(id:number,winner='edg'):ScheduleMatch {
  return {...getActiveStageMatches(get())[0]!,id:'request-'+id,status:'COMPLETED',teamAId:'xlg',teamBId:'edg',winnerId:winner};
}
function run(s:CareerStore,m:ScheduleMatch) {
  const patch = afterSeriesRequests(s,m);
  return {...s,...patch};
}
beforeEach(()=>{get().startNewCareer('xlg','departure-market');});
afterEach(()=>get().resetStore());

describe('transfer requests',()=>{
  it('tracks only official series; repeated losses trigger deterministic requests, listings and one news article per change',()=>{
    const start = get();
    let s=start;
    for (let i=1;i<=24;i++) {
      const m=fixture(i,'xlg');
      const next=run(s,m);
      expect(afterSeriesRequests(s,m)).toEqual(afterSeriesRequests(s,m));
      expect(run(next,m).transferMarket).toEqual(next.transferMarket);
      if(i<6) expect(Object.values(next.transferMarket.requests??{}).some(q=>q.reason==='slump')).toBe(false);
      const stories=departureNewsEvents(s,next);
      const news=addLeagueNews(s.leagueNews,...stories);
      expect(addLeagueNews(news,...stories)).toEqual(news);
      s={...next,leagueNews:news};
    }
    const ai=Object.values(s.transferMarket.requests??{}).filter(q=>q.club==='edg'&&q.reason==='slump');
    expect(ai.some(q=>q.listed)).toBe(true);
    expect(ai.length).toBeLessThanOrEqual(2);
    expect(s.leagueNews.some(n=>n.kind==='transfer-rumor' && n.title.includes('挂牌') && n.teamIds.includes('edg'))).toBe(true);
  });

  it('bench requests can be listed, receive real offers, survive a reload and leave without stale flags',async()=>{
    const p={...home().roster[1]!,id:'xlg:p:backup370',handle:'BACKUP370',rating:89};
    set({teams:{...get().teams,xlg:{...home(),reserves:[p]}},transferMarket:{...book(),
      contracts:{...book().contracts,[playerKey(p)]:defaultContract(p,false)}}});
    for(let i=1;i<=20 && !requestFor(book(),p);i++) {
      set(afterSeriesRequests(get(),fixture(i,'xlg')));
      if(i<4) expect(requestFor(book(),p)).toBeUndefined();
    }
    expect(requestFor(book(),p)).toMatchObject({reason:'bench',listed:false});
    const before=getPlayerMorale(get().clubhouse,p.id).morale;
    set(afterSeriesRequests(get(),fixture(21,'xlg')));
    expect(getPlayerMorale(get().clubhouse,p.id).morale).toBe(before-5);
    expect(send(get().teams.edg!.roster[0]!.id,true).ok).toBe(false);
    expect(send(p.id,true).ok).toBe(true);
    expect(send(p.id,true).ok).toBe(false);
    expect(pendingOffers(get()).some(b=>b.playerId===p.id)).toBe(true);
    set(afterSeriesRequests(get(),fixture(22,'xlg')));
    expect(getPlayerMorale(get().clubhouse,p.id).morale).toBe(before-5);
    const slot=get().activeSlotId!;
    await get().saveCurrentCareer();
    get().returnToLobby();
    expect(await get().loadCareerFromSlot(slot)).toBe(true);
    expect(requestFor(book(),p)?.listed).toBe(true);
    expect(book().pressure?.xlg?.lastFixture).toBe('request-22');
    expect(get().leagueNews.some(n=>n.title.includes('BACKUP370')&&n.title.includes('挂牌'))).toBe(true);
    expect(send(p.id,false).ok).toBe(true);
    expect(requestFor(book(),p)?.listed).toBe(false);
    const deal=Object.values(get().teams).map(t=>salePlan(get(),p.id,t.id)).find(Boolean)!;
    const sold=get().negotiateTransfer({type:'sell',buyerId:deal.buyer.id,playerId:p.id,cash:deal.ceiling,serial:book().serial});
    expect(sold.ok,sold.message).toBe(true);
    expect(book().requests?.[playerKey(p)]).toBeUndefined();
  });

  it('listing a marquee eliminates its cash premium, includes subs in filtered results and keeps contract negotiations',()=>{
    set({teams:{...get().teams,xlg:domesticTestRoster(home())}});
    const team=get().teams.edg!, p=[...team.roster].sort((a,b)=>b.rating-a.rating)[0]!;
    const bench={...p,id:'edg:p:sub370',handle:'SUB370'};
    const offer={type:'start',kind:'cash',targetId:p.id,sellerId:team.id,seat:'bench'} as const;
    const start=negotiate(get(),offer);
    expect(start.ok,start.message).toBe(true);
    const original=start.patch?.transferMarket?.talk;
    expect(original?.premium).toBeGreaterThan(0);
    set({teams:{...get().teams,edg:{...team,reserves:[bench]}},transferMarket:{...book(),requests:{
      [playerKey(p)]:request(p,true),[playerKey(bench)]:request(bench)}}});
    expect(clubDemand(get(),team,p).premium).toBe(0);
    expect(listPlayers(get(),'ALL','ALL','','ALL','listed').map(r=>r.player.id)).toEqual([p.id]);
    expect(listPlayers(get(),'ALL','ALL','','ALL','wants').map(r=>r.player.id)).toContain(bench.id);
    expect(listPlayers(get(),'ALL','ALL','','FREE','wants')).toHaveLength(0);
    expect(get().negotiateTransfer(offer).ok).toBe(true);
    const updated=book().talk!;
    expect(updated.premium).toBe(0);
    expect(updated.asking).toBeLessThan(original!.asking);
    expect(get().negotiateTransfer({type:'club',id:updated.id,cash:updated.asking,bonus:0}).ok).toBe(true);
    expect(book().talk?.stage).toBe('personal');
  });

  it('rolls a refusal only in the final contract year and releases an unwilling AI star at expiry',()=>{
    const edg=get().teams.edg!, p=[...edg.roster].sort((a,b)=>b.rating-a.rating)[0]!, key=playerKey(p);
    const start=get(), contract=contractOf(book(),p);
    const expiring={...start,transferMarket:{...book(),contracts:{...book().contracts,
      [key]:{...contract,years:1,expiresAfter:start.seasonYear}},
      pressure:{edg:{lastFixture:'prior',results:'WWW',bench:{}}}}};
    let refusal:CareerStore|undefined;
    for(let i=0;i<150;i++){
      const s=run(expiring,fixture(i));
      if(requestFor(s.transferMarket,p)?.reason==='expiry'){
        const retained={...expiring,transferMarket:{...expiring.transferMarket,contracts:{
          ...expiring.transferMarket.contracts,[key]:{...contract,expiresAfter:start.seasonYear+1}}}};
        expect(requestFor(run(retained,fixture(i)).transferMarket,p)).toBeUndefined();
        refusal=s;
        break;
      }
    }
    expect(refusal).toBeDefined();
    const end=expireSeasonContracts({...refusal!,phase:'COMPLETED'});
    expect(end.freeAgents?.some(q=>playerKey(q)===key)).toBe(true);
    expect(end.teams?.edg?.roster).toHaveLength(5);
  });

  it('blocks a refused renewal and ignores malformed/departed requests in older saves',()=>{
    const p=home().roster[0]!, key=playerKey(p);
    const c={...contractOf(book(),p),years:1,expiresAfter:get().seasonYear};
    set({transferMarket:{...book(),contracts:{...book().contracts,[key]:c},requests:{[key]:request(p,false,'expiry')}}});
    expect(renewalBlock(get(),home(),p,c)).toContain('拒绝续约');
    expect(transferBook(get(),{...book(),requests:{[key]:{...request(p),club:'edg'}}}).requests).toBeUndefined();
    expect(transferBook(get(),{...book(),requests:undefined,pressure:undefined}).requests).toBeUndefined();
    expect(transferBook(get(),{...book(),requests:{[key]:{...request(p),year:NaN}}}).requests).toBeUndefined();
  });

  it('commits pressure through a real simulated match and never rolls on a mere market visit',()=>{
    const m=getActiveStageMatches(get()).find(x=>x.status==='PENDING'&&x.teamAId&&x.teamBId)!;
    const done=get().simulateMatch(m.id,createSeededRng('market-370'))!;
    expect(done.status).toBe('COMPLETED');
    const pressure=book().pressure!;
    expect(pressure[m.teamAId!]?.lastFixture).toBe(m.id);
    expect(pressure[m.teamBId!]?.lastFixture).toBe(m.id);
    listPlayers(get(),'ALL','ALL','','ALL','wants');
    expect(book().pressure).toBe(pressure);
  });
});
