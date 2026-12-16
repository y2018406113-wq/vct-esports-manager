import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { listPlayers } from '../components/lobby/manager/market';
import type { MatchReport, Player, Team } from '../types';
import type { TransferCommand } from '../types/transfer';
import { academyPlayers } from './youthAcademy';
import { templates } from './customPlayer';
import { useCareerStore } from './useCareerStore';
import { loadCareerSnapshot, saveCareerSnapshot } from './storage';
import { importCount, playerKey } from './playerRegions';
import { domesticTestRoster } from './residency.fixture';
import { clubDemand, clubPlayers, marketRegion, reserves, salePlan, teamSales, transferBook } from './transferEngine';
import { runLeagueWindow } from './leagueTransfers';

const get = useCareerStore.getState;
const set = useCareerStore.setState;
const home = () => get().teams.xlg!;
const book = () => get().transferMarket;
const send = (cmd:TransferCommand) => get().negotiateTransfer(cmd);
const has = (team:Team, p:Player) => team.roster.some(x => playerKey(x) === playerKey(p));
function league() {
  const teams = Object.values(get().teams);
  for (const team of teams) {
    expect(team.roster).toHaveLength(5);
    expect(importCount(team)).toBeLessThanOrEqual(2);
    expect(team.budget).toBeGreaterThanOrEqual(0);
    expect(team.roster.every(p => p.teamId === team.id)).toBe(true);
  }
  const ids = [...teams.flatMap(clubPlayers), ...get().freeAgents, ...get().youthAcademy.reserves.map(r => r.player)].map(playerKey);
  expect(new Set(ids).size).toBe(ids.length);
  return ids.sort();
}
function begin(seller: Team, target: Player, kind:'cash'|'swap') {
  const outgoing = home().roster[0]!;
  expect(send({ type:'start', kind, sellerId:seller.id, targetId:target.id, outgoingId:outgoing.id }).ok).toBe(true);
  const t = book().talk!;
  expect(send({type:'club', id:t.id, cash:t.asking, bonus:0}).ok).toBe(true);
  return outgoing;
}
function sign() {
  const t = book().talk!;
  expect(send({type:'personal', id:t.id, salary:40000, years:3, clause:280000, promise:'core',
    confirmReleaseId:t.kind === 'cash' ? t.outgoingId : undefined}).ok).toBe(true);
}
function sale(player: Player, buyer: Team) {
  const deal = salePlan(get(),player.id,buyer.id)!;
  const command = {type:'sell' as const, buyerId:buyer.id, playerId:player.id, cash:deal.ceiling, serial:book().serial,
    };
  return { deal, command };
}
async function reload() {
  const slot = get().activeSlotId!;
  await get().saveCurrentCareer();
  get().returnToLobby();
  expect(await get().loadCareerFromSlot(slot)).toBe(true);
}
beforeEach(() => {
  get().startNewCareer('xlg', 'v27-trade-tests');
  set({ teams: { ...get().teams, xlg: domesticTestRoster(home()) } });
});
afterEach(() => get().resetStore());

describe('league market', () => {
  it('EDG 推销 Jieni7 换 BerLIN：拒绝夹带 Rossy 的残留筹码，读档签约只转出明选的一人', async () => {
    get().startNewCareer('edg', 'v360-single-trade');
    const edg = get().teams.edg!, jdg = get().teams.jdg!;
    const jieni = edg.roster.find(p=>p.handle==='Jieni7')!;
    const rossy = edg.roster.find(p=>p.handle==='Rossy')!;
    const berlin = jdg.roster.find(p=>p.handle==='BerLIN')!;
    const single = {type:'start',kind:'swap',sellerId:jdg.id,targetId:berlin.id,outgoingId:jieni.id} as const;
    expect(send({...single,outgoingIds:[rossy.id,jieni.id]}).ok).toBe(false);
    expect(book().talk).toBeNull();
    expect(send(single).ok).toBe(true);
    const t = book().talk!;
    expect(t.outgoingIds).toEqual([jieni.id]);
    expect(send({type:'club',id:t.id,cash:t.asking,bonus:0}).ok).toBe(true);
    await reload();
    expect(book().talk!.outgoingIds).toEqual([jieni.id]);
    sign();
    await reload();
    const before = clubPlayers(edg).map(playerKey);
    const after = clubPlayers(get().teams.edg!).map(playerKey);
    const bought = clubPlayers(get().teams.jdg!).map(playerKey);
    expect(before.filter(key=>!after.includes(key))).toEqual([playerKey(jieni)]);
    expect(bought.filter(key=>before.includes(key))).toEqual([playerKey(jieni)]);
    expect(after).toContain(playerKey(berlin));
  });
  it('browses every other club by region and allows offers for all starters including captains', () => {
    const s = get(), clubs = Object.values(s.teams).filter(t => t.id !== home().id);
    expect(new Set(clubs.map(t => t.region)).size).toBe(4);
    for (const club of clubs) {
      const listings = listPlayers(s,club.region,'ALL','',club.id);
      expect(listings.map(row => row.player.id).sort()).toEqual(clubPlayers(club).map(p => p.id).sort());
      for (const target of club.roster) {
        expect(send({type:'start', kind:'cash', sellerId:club.id, targetId:target.id, outgoingId:home().roster[0]!.id}).ok).toBe(true);
        expect(send({type:'cancel',id:book().talk!.id}).ok).toBe(true);
      }
    }
    expect(listPlayers(s,'ALL','ALL','','FREE')).toHaveLength(s.freeAgents.length);
  });
  it('uses season performance, contract term and role needs rather than fixed asking prices', () => {
    const team = get().teams.edg!, target = team.roster[1]!, state = get();
    const report:MatchReport = { id:'series', year:state.seasonYear, teamA:team, teamB:home(),
      score:[2,0], maps:[['haven',13,7,'live']], players:[] };
    const strong = clubDemand({...state,matchReports:{series:report}},team,target);
    const weak = clubDemand({...state,matchReports:{series:{...report,score:[0,2]}}},team,target);
    expect(strong.premium).toBeGreaterThan(weak.premium);
    const quote = (years:number) => {
      const b = state.transferMarket, key = playerKey(target);
      set({transferMarket:{...b,contracts:{...b.contracts,[key]:{...b.contracts[key]!, years}}}});
      expect(send({type:'start', kind:'swap', sellerId:team.id, targetId:target.id, outgoingId:home().roster[0]!.id}).ok).toBe(true);
      return book().talk!.asking;
    };
    expect(quote(3)).toBeGreaterThan(quote(1));
  });
  it('quotes a fit discount and honors frozen terms through reload and a cross-region swap', async () => {
    const seller = Object.values(get().teams).find(t => t.region === 'Pacific')!;
    const target = seller.roster[0]!;
    expect(clubDemand(get(),seller,target,target).premium).toBeLessThan(clubDemand(get(),seller,target).premium);
    const leaving = begin(seller,target,'swap'), quote = book().talk;
    await reload();
    expect(book().talk).toEqual(quote);
    sign();
    expect(has(home(),target)).toBe(true);
    expect(has(get().teams[seller.id]!,leaving)).toBe(true);
    league();
  });
  it('contracts and buys a registered reserve without silently adding or dropping starters', async () => {
    const seller = get().teams.edg!, agent = get().freeAgents[0]!;
    const reserve = {...agent, teamId:seller.id, originRegion:marketRegion(agent)};
    const club = { ...domesticTestRoster(seller), reserves: [reserve] };
    const pool = {teams:{...get().teams, [seller.id]:club}, freeAgents:get().freeAgents.slice(1)};
    set({...pool, transferMarket:transferBook(pool)});
    const row = listPlayers(get(),'CN','ALL','',seller.id).find(r => r.player.id === reserve.id);
    expect(row?.bench).toBe(true);
    expect(book().contracts[playerKey(reserve)]?.years).toBeGreaterThan(0);
    begin(club,reserve,'cash'); sign();
    expect(home().reserves?.some(p=>playerKey(p)===playerKey(reserve))).toBe(true);
    expect(get().teams.edg!.roster).toEqual(club.roster);
    expect(reserves(get().teams.edg!)).toEqual([]);
    league();
  });
  it('rejects unaffordable and stale outgoing bids, paying an exact cash credit without auto-buy',async()=>{
    const player=home().roster[0]!,buyer=get().teams.edg!,before=get(),{deal,command}=sale(player,buyer);
    expect(send({...command,cash:command.cash+1}).ok).toBe(false);
    expect(send({...command,serial:command.serial+1}).ok).toBe(false);
    expect(get().clubFinance.balance).toBe(before.clubFinance.balance);
    expect(send(command).ok).toBe(true);
    expect(send(command).ok).toBe(false);
    await reload();
    expect(home().roster).toHaveLength(4);
    expect(get().freeAgents).toEqual(before.freeAgents);
    expect(get().clubFinance.balance).toBe(before.clubFinance.balance+command.cash);
    expect(get().teams.edg!.budget).toBe(buyer.budget-command.cash-deal.salary);
    expect(clubPlayers(get().teams.edg!).some(p=>playerKey(p)===playerKey(player))).toBe(true);
    expect(book().news?.[0]?.kind).toBe('sale');
  });
  it('actively markets a substitute after a youth promotion without changing the five', async () => {
    const seller=get().teams.edg!, target=seller.roster[0]!;
    begin(seller,target,'swap'); sign();
    const player = home().roster.find(p => playerKey(p) === playerKey(target))!;
    const terms=book().contracts[playerKey(player)];
    expect(terms?.salary).toBe(40000);
    expect(get().academyAction({kind:'scout',region:'CN'}).ok).toBe(true);
    const prospect = academyPlayers(get().youthAcademy,home().id)[0]!;
    expect(get().academyAction({kind:'promote',id:prospect.id,outgoing:player.id}).ok).toBe(true);
    await reload();
    expect(book().contracts[playerKey(player)]).toEqual(terms);
    const starters = home().roster, ids = league();
    expect(teamSales(get(),home()).map(p => p.id)).toContain(player.id);
    const {command} = sale(player,get().teams.edg!);
    expect(send(command).ok).toBe(true);
    await reload();
    expect(home().roster).toEqual(starters);
    expect(get().youthAcademy.reserves).toHaveLength(0);
    expect(clubPlayers(get().teams.edg!).some(p=>playerKey(p)===playerKey(player))).toBe(true);
    expect(league()).toEqual(ids);
  });
  it('retains pre-market historical free agents and return options but not classic free-agent seeds', async () => {
    const ordinary = get().freeAgents[0]!;
    get().startNewCareer('hist-2024:edg');
    const id = get().teams[get().userTeamId!]!.roster[0]!.id;
    const draft = { handle:'Dawn', age:18, role:'Flex' as const, originRegion:'CN' as const, nationality:'CN',
      agentPool:['jett','omen'], traits:['big_game' as const], ...templates.star };
    expect(get().registerCustomPlayer({draft},{kind:'starter',outgoingId:id}).ok).toBe(true);
    expect(get().registerCustomPlayer({draft:{...draft,handle:'Dusk'}},{kind:'market'}).ok).toBe(true);
    await get().saveCurrentCareer();
    const legacy=structuredClone((await loadCareerSnapshot(get().activeSlotId!))!);
    legacy.slotId='hist-2024:edg:career:legacyMarket'; delete legacy.transferMarket;
    legacy.freeAgents.push(ordinary);
    await saveCareerSnapshot(legacy);
    expect(await get().loadCareerFromSlot(legacy.slotId)).toBe(true);
    expect(get().freeAgents).toHaveLength(2);
    expect(get().freeAgents.some(p=>p.id===id && !!p.customRelease)).toBe(true);
    expect(get().freeAgents.some(p=>p.handle==='Dusk' && !!p.customProfile)).toBe(true);
    expect((await loadCareerSnapshot(legacy.slotId))?.transferMarket).toBeUndefined();
    league();
  });
  it('loads a pre-window in-flight negotiation without rewriting the slot or repricing', async () => {
    const target = get().teams.edg!.roster[0]!;
    begin(get().teams.edg!,target,'swap');
    await get().saveCurrentCareer();
    const legacy = structuredClone((await loadCareerSnapshot(get().activeSlotId!))!);
    legacy.slotId = 'pre-window-trade';
    const market = legacy.transferMarket!;
    delete market.news; delete market.window;
    const talk = market.talk!;
    talk.asking -= talk.premium!; talk.cash = talk.asking;
    delete talk.targetIds; delete talk.outgoingIds;
    delete talk.premium;
    await saveCareerSnapshot(legacy);
    expect(await get().loadCareerFromSlot(legacy.slotId)).toBe(true);
    expect((await loadCareerSnapshot(legacy.slotId))!.transferMarket!.news).toBeUndefined();
    expect(book().news).toEqual([]); expect(book().talk).toEqual(talk);
    sign();
    expect(has(home(),target)).toBe(true);
  });
});

describe('scheduled AI market', () => {
  it('replays identical seeded swaps and signings and enforces two quiet windows on both parties', () => {
    const ids = league(), s = get(), first = runLeagueWindow(s,'kickoff');
    expect(runLeagueWindow(s,'kickoff')).toEqual(first);
    set(first);
    const initial = book().news!;
    expect(initial.map(n => n.kind).sort()).toEqual(['free','swap']);
    expect(home()).toEqual(s.teams.xlg);
    const spent = Object.values(s.teams).reduce((sum,t) => sum + t.budget - get().teams[t.id]!.budget,0);
    const salaries = Object.values(get().teams).flatMap(t => t.roster.filter(p => !has(s.teams[t.id]!,p)))
      .reduce((n,p) => n + book().contracts[playerKey(p)]!.salary,0);
    expect(spent).toBe(salaries);
    expect(spent).toBeGreaterThan(0);
    for (let i=2;i<=3;i++) {
      set(runLeagueWindow(get(),'round'+i));
      const latest = book().news!.filter(n => n.window === i);
      expect(latest.length).toBeGreaterThan(0);
      for (const n of latest) {
        expect(n.clubs).not.toContain('xlg');
        for (const old of initial) {
          expect(n.players.some(p=>old.players.includes(p))).toBe(false);
          expect(n.clubs.some(c=>old.clubs.includes(c))).toBe(false);
        }
      }
      expect(league()).toEqual(ids);
    }
  });
  it('cannot spend unavailable cash, touch the live user or poach a reserved club', () => {
    const clubs = Object.values(get().teams), target = get().teams.edg!;
    begin(target,target.roster[0]!,'cash');
    const state = get(), result = runLeagueWindow(state,'round');
    expect(result.teams?.edg).toEqual(target);
    const poor = Object.fromEntries(clubs.map(t=>[t.id,{...t,budget:100}]));
    const none = runLeagueWindow({...state,teams:poor},'round');
    expect(none.transferMarket?.news).toEqual([]);
    expect(none.teams).toBeUndefined();
  });
  it('runs at calendar breaks, never mid-stage, and preserves the exact news after reload',async()=>{
    get().simulateCurrentRound(()=>.38);
    expect(book().news).toEqual([]);
    expect(runLeagueWindow(get(),'locked')).toEqual({});
    expect(book().closedWindow).toContain('KICKOFF');
    get().simulateCurrentStage(()=>.38);
    expect(get().phase).toBe('MASTERS_SANTIAGO');
    expect(get().closeTransferWindow().ok).toBe(true);
    expect(book().news?.some(n=>n.kind==='swap')).toBe(true);
    const before=book().news;
    await reload(); expect(book().news).toEqual(before);
    expect(get().closeTransferWindow().ok).toBe(false);
    get().simulateCurrentStage(()=>.38);
    expect(get().phase).toBe('STAGE_1_REGULAR');
    expect(get().closeTransferWindow().ok).toBe(true);
    expect(book().closedWindow).toContain('STAGE_1_REGULAR');
    league();
  });
});
