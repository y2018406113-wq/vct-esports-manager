import {afterEach,beforeEach,describe,expect,it} from 'vitest';
import { useCareerStore } from './useCareerStore';
import { lineupNotice,transferWindow } from './transferWindow';
import { runLeagueWindow } from './leagueTransfers';
import { dealTerms, contractOf, salePlan, clubPlayers } from './transferEngine';
import { importCount, playerKey } from './playerRegions';
import { domesticTestRoster } from './residency.fixture';
import { loadCareerSnapshot,saveCareerSnapshot } from './storage';
import type { Player,ScheduleMatch,Team } from '../types';
import type { TransferCommand } from '../types/transfer';

const get=useCareerStore.getState,set=useCareerStore.setState;
const send=(cmd:TransferCommand)=>get().negotiateTransfer(cmd);
const home=()=>get().teams[get().userTeamId!]!;
const book=()=>get().transferMarket;
const ids=(p:Player[])=>p.map(playerKey);
const all=()=>ids(Object.values(get().teams).flatMap(clubPlayers).concat(get().freeAgents)).sort();
const other=(key:string)=>get().teams[key]!;
function buyerCash(player:Player, buyer:Team) {
  const deal=salePlan(get(),player.id,buyer.id)!;
  const cash=deal.ceiling-100;
  expect(send({type:'sell',serial:book().serial,playerId:player.id,buyerId:buyer.id,cash}).ok).toBe(true);
  return cash;
}
function ask(seller:Team,take:Player[],give:Player[]=[]) {
  const started = send({type:'start',kind:give.length?'swap':'cash',sellerId:seller.id,targetId:take[0]!.id,
    targetIds:take.map(p=>p.id),outgoingIds:give.map(p=>p.id)});
  expect(started.ok, started.message).toBe(true);
  const talk=book().talk!;
  expect(send({type:'club',id:talk.id,cash:talk.asking,bonus:0}).ok).toBe(true);
  return talk;
}
function terms(players:Player[]) {
  return {type:'personal',id:book().talk!.id,...dealTerms(get(),players[0]!),
    extraTerms:Object.fromEntries(players.slice(1).map(p=>[p.id,dealTerms(get(),p)]))} as const;
}
function round() {
  let seed=410;
  return get().simulateCurrentRound(()=>((seed=Math.imul(seed,1664525)+1013904223|0)>>>0)/4294967296);
}
const pending=()=>Object.values(get().kickoffBrackets??{}).flat().find(f=>f.status==='PENDING'&&f.teamAId&&f.teamBId)!;
async function reload() {
  const slot=get().activeSlotId!;
  await get().saveCurrentCareer();
  get().returnToLobby();
  expect(await get().loadCareerFromSlot(slot)).toBe(true);
}
beforeEach(() => {
  get().startNewCareer('xlg', 'v28-window');
  set({ teams: { ...get().teams, xlg: domesticTestRoster(home()) } });
});
afterEach(()=>get().resetStore());

describe('real career market boundaries',()=>{
  it('starts open in week one and uses the first official fixture, not the date or a UI flag',async()=>{
    expect(transferWindow(get())).toMatchObject({open:true,label:'启点赛前',key:'2026:KICKOFF'});
    const before=home().roster;
    expect(round().length).toBeGreaterThan(0);
    expect(transferWindow(get())).toMatchObject({open:false,next:'启点赛结束后'});
    await reload();
    expect(home().roster).toEqual(before);
    expect(transferWindow(get()).open).toBe(false);
    expect(runLeagueWindow(get(),'illegal')).toEqual({});
    expect(send({type:'start',kind:'cash',sellerId:'edg',targetId:other('edg').roster[0]!.id}).message).toContain('名单锁定');
  });
  it('opens around both Masters and stage breaks, but never resets a roster lock at playoffs',()=>{
    const seen:Record<string,boolean>={};
    for(let i=0;i<9&&get().phase!=='COMPLETED';i++){
      const phase=get().phase;
      seen[phase]=transferWindow(get()).open;
      get().simulateCurrentStage(()=>.42);
      expect(get().phase).not.toBe(phase);
    }
    expect(seen).toEqual({ KICKOFF:true,MASTERS_SANTIAGO:true,STAGE_1_REGULAR:true,STAGE_1_PLAYOFFS:false,
      MASTERS_LONDON:true,STAGE_2_REGULAR:true,STAGE_2_PLAYOFFS:false,CHAMPIONS_SHANGHAI:true });
    expect(transferWindow(get())).toMatchObject({open:true,offseason:true});
    get().startNextSeason();
    expect(get().seasonYear).toBe(2027);
    expect(transferWindow(get()).open).toBe(false);
  });
  it('blocks official live, manual result, round, stage, next season and explicit close after a sale producing four',async()=>{
    const initial=get(), player=home().roster[0]!, f=pending(), preserved=all();
    const cash=buyerCash(player,other('edg'));
    expect(get().clubFinance.balance-initial.clubFinance.balance).toBe(cash);
    expect(all()).toEqual(preserved);
    expect(home().roster).toHaveLength(4);
    expect(get().freeAgents).toEqual(initial.freeAgents);
    expect(get().teams.edg!.roster).toHaveLength(5);
    expect(ids(clubPlayers(get().teams.edg!)).sort()).toEqual([...ids(clubPlayers(initial.teams.edg!)), playerKey(player)].sort());
    expect(lineupNotice(get())).toContain('首发仅 4/5');
    expect(get().closeTransferWindow().message).toContain('自由市场');
    expect(get().prepareLeagueMatch(f.id).message).toContain('青训营');
    expect(get().simulateMatch(f.id)).toBeNull();
    expect(round()).toEqual([]);
    get().simulateCurrentStage();
    expect(get().skipNonUserRegionMatches()).toEqual([]);
    get().startNextSeason();
    expect(get().kickoffBrackets).toEqual(initial.kickoffBrackets);
    expect(get().seasonYear).toBe(initial.seasonYear);
    const records=['bind','haven'].map(mapId=>({mapId,winnerId:f.teamAId,teamAScore:13,teamBScore:4}));
    expect(get().recordManualMatchResult(f.id,records as never)).toBeNull();
    expect(await get().savePreparation(f.id,'wrong',undefined)).toBeFalsy();
    await reload();
    expect(home().roster).toHaveLength(4);
    expect(get().clubFinance.balance-initial.clubFinance.balance).toBe(cash);
    expect(book().closedWindow).toBeUndefined();
    const agent=get().freeAgents.find(p=>p.id==='fa-vo0kashu')!;
    expect(send({type:'start',kind:'free',sellerId:null,targetId:agent.id}).ok).toBe(true);
    expect(send(terms([agent])).ok).toBe(true);
    expect(home().roster).toHaveLength(5);
    expect(get().prepareLeagueMatch(f.id).ok).toBe(true);
    expect(get().simulateMatch(f.id)?.status).toBe('COMPLETED');
  });
  it('uses actual old 2024 fixture status to lock an 020 copy and allows only free agent or academy rescue',async()=>{
    get().startNewCareer('hist-2024:edg');
    expect(transferWindow(get()).open).toBe(true);
    round();
    await get().saveCurrentCareer();
    const src=structuredClone((await loadCareerSnapshot(get().activeSlotId!))!);
    src.slotId='hist-2024:edg:career:before-v28';
    delete src.transferMarket!.closedWindow; delete src.transferMarket!.rosterFormat;
    await saveCareerSnapshot(src);
    get().returnToLobby();
    expect(await get().loadCareerFromSlot(src.slotId)).toBe(true);
    expect(transferWindow(get()).open).toBe(false);
    expect(home().roster.find(p=>/zmjjkk/i.test(p.handle))?.rating).toBe(94);
    const partner=Object.values(get().teams).find(t=>t.id!==home().id&&t.region==='CN')!;
    expect(get().tradeDynastyStarter(home().roster[0]!.id,partner.id,partner.roster[0]!.id)).toBe(false);
    expect(get().academyAction({kind:'sell',id:'none',buyer:partner.id,price:10000}).message).toContain('名单锁定');
    const state=get(), old=home();
    set({teams:{...state.teams,[old.id]:{...old,roster:old.roster.slice(0,4)}}});
    expect(get().academyAction({kind:'callup'}).ok).toBe(true);
    expect(home().roster).toHaveLength(5);
    expect(home().roster[4]?.emergencyCallUp).toBe(true);
    expect(get().clubFinance.balance).toBe(state.clubFinance.balance);
    expect((await loadCareerSnapshot(src.slotId))?.historical).toEqual(src.historical);
  });
});

describe('atomic settlement',()=>{
  it('executes 2-for-1 and 1-for-2 with visible positive or negative cash and no lost IDs',async()=>{
    const initial=all(), seller=other('edg'), give=home().roster.slice(0,2), take=seller.roster.slice(0,1);
    const existing=home().roster.slice(2), before=get().clubFinance.balance;
    const quote=ask(seller,take,give), contract=terms(take);
    expect(quote.asking).toBeLessThan(0);
    expect(send(contract).ok).toBe(true);
    expect(send(contract).ok).toBe(false);
    expect(get().clubFinance.balance).toBe(before-quote.asking-contract.salary*contract.years);
    expect(home().roster).toHaveLength(4);
    expect(ids(home().roster)).toEqual(expect.arrayContaining(ids([...existing,...take])));
    expect(clubPlayers(other('edg')).map(playerKey)).toEqual(expect.arrayContaining(ids(give)));
    expect(all()).toEqual(initial);
    await reload();
    expect(home().roster).toHaveLength(4);
    const b=other('blg'), askFor=b.roster.slice(0,2), sendOne=home().roster.filter(p=>playerKey(p)==='xlg-happywei');
    expect(sendOne).toHaveLength(1);
    ask(b,askFor,sendOne);
    const pending=terms(askFor), state=get();
    expect(send({...pending,extraTerms:{[askFor[1]!.id]:{...dealTerms(get(),askFor[1]!),salary:0}}}).ok).toBe(false);
    expect(get().teams).toBe(state.teams);
    expect(get().clubFinance).toBe(state.clubFinance);
    expect(send(pending).ok).toBe(true);
    expect(home().roster).toHaveLength(5);
    expect(get().teams.blg!.roster).toHaveLength(4);
    expect(all()).toEqual(initial);
    expect(contractOf(book(),home().roster.find(p=>playerKey(p)===playerKey(askFor[1]!))!).salary)
      .toBe(pending.extraTerms[askFor[1]!.id]?.salary);
    expect(get().closeTransferWindow().ok).toBe(true);
    expect(Object.values(get().teams).every(t=>t.roster.length===5&&t.budget>=0&&importCount(t)<=2)).toBe(true);
  });
  it('rejects duplicate or over-quota groups even if the overflow would be a reserve',()=>{
    const p=other('prx').roster;
    const h=home(), seller=other('prx'), cmd={type:'start',kind:'swap',sellerId:seller.id,targetId:p[0]!.id,
      targetIds:[p[0]!.id,p[0]!.id],outgoingIds:[h.roster[0]!.id]} as const;
    const before=get();
    expect(send({...cmd,targetIds:[...cmd.targetIds],outgoingIds:[...cmd.outgoingIds]}).ok).toBe(false);
    expect(send({...cmd,targetIds:p.slice(0,3).map(x=>x.id),outgoingIds:[h.roster[0]!.id]}).message).toContain('最多 2 名');
    expect(get().teams).toBe(before.teams);
    expect(get().clubFinance).toBe(before.clubFinance);
    expect(book().talk).toBeNull();
  });
  it('reads a 020 above-cap bench unchanged, rejects a worsening bid, and permits an exact cash sale back to two',async()=>{
    await get().saveCurrentCareer();
    const saved=structuredClone((await loadCareerSnapshot(get().activeSlotId!))!);
    saved.slotId='old-020-extra-imports';
    const original=saved.teams.xlg!;
    const imported=saved.freeAgents.filter(p=>['fa-yay','fa-cned','fa-marved'].includes(p.id));
    original.reserves=imported.map(p=>({...p,id:'xlg:p:'+p.id,teamId:'xlg',
      originRegion:p.id==='fa-cned'?'EMEA':'Americas'}));
    saved.freeAgents=saved.freeAgents.filter(p=>!imported.some(q=>q.id===p.id));
    delete saved.transferMarket!.rosterFormat;
    await saveCareerSnapshot(saved);
    expect(await get().loadCareerFromSlot(saved.slotId)).toBe(true);
    expect(ids(home().reserves!)).toEqual(ids(imported));
    expect((await loadCareerSnapshot(saved.slotId))!.teams.xlg!.reserves).toEqual(original.reserves);
    const target=other('prx').roster[0]!, before=get();
    expect(send({type:'start',kind:'cash',sellerId:'prx',targetId:target.id}).message).toContain('最多 2 名');
    expect(get().teams).toBe(before.teams);
    const cash=buyerCash(home().reserves![0]!,other('sen'));
    expect(home().reserves).toHaveLength(2);
    expect(home().roster).toEqual(before.teams.xlg!.roster);
    expect(get().clubFinance.balance-before.clubFinance.balance).toBe(cash);
  });
  it('previously scheduled overtime does not reopen a competitive phase',()=>{
    const game=pending();
    const completed:ScheduleMatch={...game,status:'COMPLETED',teamAMapsWon:2,teamBMapsWon:1};
    const state=get(), r=game.region!;
    const flags=state.kickoffBrackets!;
    set({currentWeek:1,kickoffBrackets:{...flags,[r]:flags[r].map(f=>f.id===game.id?completed:f)}});
    expect(transferWindow(get()).open).toBe(false);
  });
});
