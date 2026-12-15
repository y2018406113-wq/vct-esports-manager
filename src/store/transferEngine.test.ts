import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { MatchReport, ScheduleMatch } from '../types';
import type { DealKind, TransferCommand } from '../types/transfer';
import { FREE_AGENTS_2026 } from '../data';
import { editOf } from './playerEditor';
import { loadCareerSnapshot, saveCareerSnapshot } from './storage';
import { importCount, playerKey, playerRegion } from './playerRegions';
import { useCareerStore } from './useCareerStore';
import { advanceTransfers, bidReplacement, clubStyle, contractOf, marketRegion, salaryRequest } from './transferEngine';
import { reportKey, seasonLeaderboard } from './matchReports';
import { domesticTestRoster } from './residency.fixture';

const get = useCareerStore.getState;
const home = () => get().teams[get().userTeamId!]!;
const book = () => get().transferMarket;
const send = (cmd: TransferCommand) => get().negotiateTransfer(cmd);
const first = (team: string, i = 0) => get().teams[team]!.roster[i]!;
function start(kind: DealKind, sellerId = 'edg', index = 0, other = 0) {
  const leaving = home().roster[index]!;
  const target = kind === 'free' ? get().freeAgents[other]! : first(sellerId, other);
  return send({ type: 'start', kind, sellerId: kind === 'free' ? null : sellerId,
    targetId: target.id, outgoingId: leaving.id });
}
function offer(cash = book().talk!.asking, bonus = 0) {
  return send({ type: 'club', id: book().talk!.id, cash, bonus });
}
function terms(salary = 40000) {
  const t = book().talk!;
  return { type: 'personal', id: t.id, salary, years: 3, clause: 280000, promise: 'core',
    confirmReleaseId: t.kind === 'loan' || t.kind === 'swap' ? undefined : t.outgoingId } as const;
}
function play() {
  let seed = 42;
  const rng = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  for (let i = 0; i < 40; i++) {
    const ready = get().getNextUserMatch();
    if (ready) return get().simulateMatch(ready.id, rng)!;
    const played = get().simulateCurrentRound(rng).find(m => [m.teamAId, m.teamBId].includes(home().id));
    if (played) return played;
  }
  throw new Error('No playable fixture');
}
function league() {
  const teams = Object.values(get().teams);
  expect(teams.every(t => t.roster.length === 5 && t.roster.every(p => p.teamId === t.id) && importCount(t) <= 2)).toBe(true);
  const all = [...teams.flatMap(t => t.roster), ...get().freeAgents].map(playerKey);
  expect(new Set(all).size).toBe(all.length);
}
async function reload() {
  const slot = get().activeSlotId!;
  await get().saveCurrentCareer();
  get().returnToLobby();
  expect(await get().loadCareerFromSlot(slot)).toBe(true);
}
beforeEach(() => {
  get().startNewCareer('xlg', 'fifa-014-unit');
  useCareerStore.setState({ teams: { ...get().teams, xlg: domesticTestRoster(home()) } });
});
afterEach(() => get().resetStore());

describe('two-stage market and contract lifecycle', () => {
  it('seeds the whole league and repairs a pre-feature slot in memory without writing it', async () => {
    await get().saveCurrentCareer();
    const legacy = structuredClone((await loadCareerSnapshot('fifa-014-unit'))!);
    legacy.slotId = 'fifa-legacy-copy';
    delete legacy.transferMarket;
    await saveCareerSnapshot(legacy);
    expect(await get().loadCareerFromSlot(legacy.slotId)).toBe(true);
    expect((await loadCareerSnapshot(legacy.slotId))?.transferMarket).toBeUndefined();
    expect(get().clubFinance).toEqual(legacy.clubFinance);
    expect(Object.keys(book().contracts)).toHaveLength(245); // 240 starters + 1 signed reserve + 4 free agents
    expect(Object.values(book().contracts).filter(c => c.years === 0 && !c.clause)).toHaveLength(4);
    expect(Object.values(book().contracts).every(c => c.value > 0 && c.salary > 0 && c.years >= 0 && c.years <= 3)).toBe(true);
    expect(new Set(Object.values(get().teams).map(clubStyle))).toEqual(new Set(['豪门', '务实', '重建']));
    expect(playerRegion(FREE_AGENTS_2026[0]!)).toBeUndefined();
    expect(marketRegion(FREE_AGENTS_2026[0]!)).toBe('EMEA');
    league();
  });

  it('locks one talk, spends patience, cools down for two managed series and preserves this across reloads', async () => {
    const funds = get().clubFinance;
    expect(start('cash').ok).toBe(true);
    expect(start('swap').ok).toBe(false);
    const wrong = terms();
    expect(send(wrong).ok).toBe(false);
    const price = book().talk!.asking;
    expect(offer(price - 1).ok).toBe(false);
    expect(book().talk?.patience).toBe(2);
    await reload();
    expect(book().talk?.patience).toBe(2);
    expect(offer(price - 1).ok).toBe(false);
    expect(book().talk?.patience).toBe(1);
    expect(offer(price - 1).message).toContain('拍桌');
    expect(book().talk).toBeNull();
    expect(send(wrong).ok).toBe(false);
    expect(start('clause').message).toContain('冷却');
    expect(get().tradeDynastyStarter(first('xlg').id, 'edg', first('edg').id)).toBe(false);
    expect(get().clubFinance).toEqual(funds);
    play();
    expect(start('cash').message).toContain('名单锁定');
    expect(book().cooldowns[playerKey(first('edg'))]!-book().round).toBe(1);
    play();
    expect(book().cooldowns[playerKey(first('edg'))]).toBeUndefined();
    get().simulateCurrentStage(()=>.42);
    expect(start('cash').ok).toBe(true);
    expect(offer(0).message).toContain('拍桌');
  });

  it('atomically settles swap, player edits, multi-year wages and bonus escrow only after personal consent', async () => {
    const a = first('xlg'), b = first('edg');
    await get().savePlayerEdit('slot', b.id, { ...editOf(b), aim: 50 });
    const before = get();
    expect(start('swap').ok).toBe(true);
    const cash = book().talk!.asking - 1000;
    expect(offer(cash, 5000).ok).toBe(true);
    expect(get().teams).toBe(before.teams);
    expect(get().clubFinance).toBe(before.clubFinance);
    expect(offer().ok).toBe(false);
    expect(send(terms(1)).message).toContain('年薪');
    expect(book().talk!.patience).toBe(2);
    await reload();
    const consent = terms();
    expect(send(consent).ok).toBe(true);
    expect(send(consent).ok).toBe(false);
    expect(first('xlg')).toMatchObject({ handle: b.handle, aim: 50 });
    expect(first('edg').handle).toBe(a.handle);
    expect(get().clubFinance.balance).toBe(before.clubFinance.balance - cash - 5000 - 120000);
    expect(get().clubFinance.ledger.filter(e => e.category === 'TRANSFER')).toHaveLength(1);
    const receipt = get().clubFinance.ledger.at(-1)!;
    expect(receipt.parts).toEqual([
      expect.objectContaining({kind:cash>=0?'purchase':'sale',amount:-cash}),
      expect.objectContaining({kind:'salary',amount:-120000}),
      expect.objectContaining({kind:'escrow',amount:-5000}),
    ]);
    expect(receipt.parts?.reduce((sum,line)=>sum+line.amount,0)).toBe(receipt.amount);
    expect(book().bonusReserve).toBe(5000);
    expect(contractOf(book(), first('xlg'))).toMatchObject({ salary: 40000, years: 3, promise: 'core', clause: 280000 });
    const funds = get().clubFinance.balance;
    const won = advanceTransfers({ ...get(), championTeamId: 'xlg', phase: 'COMPLETED' });
    expect(won.clubFinance!.balance).toBe(funds);
    expect(won.teams!.edg!.budget).toBe(get().teams.edg!.budget + 5000);
    expect(won.transferMarket!.bonusReserve).toBe(0);
    get().startNextSeason();
    expect(get().clubFinance.balance).toBe(funds + 5000);
    expect(book().bonusReserve).toBe(0);
    expect(contractOf(book(), first('xlg')).years).toBe(2);
    await reload();
    expect(first('xlg').aim).toBe(50);
    league();
  });

  it.each(['cash','clause'] as const)('buys with %s without releasing either club’s other players', async kind=>{
    const target=first('prx'), existing=home().roster, seedPool=get().freeAgents, balance=get().clubFinance.balance;
    expect(start(kind,'prx').ok).toBe(true);
    const ask=book().talk!.asking;
    if(kind==='cash') expect(offer().ok).toBe(true);
    else expect(ask).toBe(contractOf(book(),target).clause);
    expect(get().clubFinance.balance).toBe(balance);
    expect(send({...terms(),confirmReleaseId:undefined}).ok).toBe(true);
    expect(get().clubFinance.balance).toBe(balance-ask-120000);
    expect(home().roster).toEqual(existing);
    expect(home().reserves?.some(p=>playerKey(p)===playerKey(target))).toBe(true);
    expect(get().teams.prx!.roster).toHaveLength(4);
    expect(get().freeAgents).toEqual(seedPool);
    await reload();
    expect(get().teams.prx!.roster).toHaveLength(4);
    expect(home().roster).toEqual(existing);
    expect(get().closeTransferWindow().ok).toBe(true);
    league();
  });

  it('signs a free agent from outside the region for contract wages only', async()=>{
    const cash=get().clubFinance.balance, existing=home().roster;
    expect(start('free','',0,1).ok).toBe(true);
    expect(book().talk).toMatchObject({stage:'personal',cash:0});
    expect(send({...terms(),confirmReleaseId:undefined}).ok).toBe(true);
    expect(get().clubFinance.balance).toBe(cash-120000);
    await reload();
    expect(home().roster).toEqual(existing);
    expect(home().reserves).toContainEqual(expect.objectContaining({handle:'yay',residencyRegion:'Americas'}));
    expect(get().freeAgents.map(playerKey)).not.toContain('fa-yay');
    league();
  });

  it('honours the simulated club record, residency, playing time and clause in salary expectations', () => {
    const player = first('edg', 1), s = get();
    const initial = { years: 2, promise: 'starter', clause: 200000 } as const;
    const base = salaryRequest(s, player, initial).minimum;
    expect(salaryRequest(s, { ...player, originRegion: 'EMEA' }, initial).minimum).toBe(base);
    expect(salaryRequest(s, { ...player, nationality: 'GB' }, initial).minimum).toBeGreaterThan(base);
    expect(salaryRequest(s, player, { ...initial, promise: 'core' }).minimum).toBeLessThan(base);
    expect(salaryRequest(s, player, { ...initial, promise: 'rotation' }).minimum).toBeGreaterThan(base);
    expect(salaryRequest(s, player, { ...initial, clause: 900000 }).minimum).toBeGreaterThan(base);
    const record: MatchReport = { id: 'manual', year: 2026, teamA: home(), teamB: s.teams.edg!, maps: [], players: [], score: [2, 0] };
    expect(salaryRequest({ ...s, matchReports: { manual: record } }, player, initial).minimum).toBeLessThan(base);
  });

  it('rejects forged amounts, stale or underfunded deals, active fixtures and preparation before changes', () => {
    const initial = get();
    expect(start('cash').ok).toBe(true);
    for (const n of [-1, Infinity, NaN, .5, 9000000]) expect(offer(n).ok).toBe(false);
    expect(book().talk?.patience).toBe(3);
    expect(offer().ok).toBe(true);
    for (const invalid of [{ years: 4 }, { salary: -1 }, { clause: 2 }, { salary: 9900000 }]) {
      expect(send({ ...terms(), ...invalid }).ok).toBe(false);
    }
    const personal = terms();
    useCareerStore.setState({ preparation: { matchId: 'match' } as NonNullable<typeof initial.preparation> });
    expect(send(personal).ok).toBe(false);
    useCareerStore.setState({ preparation: undefined, activeLiveMatch: { matchId: 'match' } as NonNullable<typeof initial.activeLiveMatch> });
    expect(send(personal).ok).toBe(false);
    expect(get().clubFinance).toBe(initial.clubFinance);
    expect(get().teams).toBe(initial.teams);
    get().startNewCareer('xlg', initial.activeSlotId!);
    expect(send(personal).ok).toBe(false);
  });

  it('enforces both clubs’ foreign limits, including free agency, loans and quota changes after a quote', () => {
    for (const i of [0,1]) expect(get().tradeDynastyStarter(first('xlg',i).id, 'prx', first('prx',i).id)).toBe(true);
    for (const kind of ['swap','clause','loan','cash'] as const) expect(start(kind, 'fnc', 2).message).toContain('最多 2 名');
    expect(start('free', '', 2, 1).message).toContain('最多 2 名');
    expect(get().tradeDynastyStarter(first('xlg').id, 'edg', first('edg', 2).id)).toBe(true);
    expect(start('swap', 'prx', 0, 2).message).toContain('PRX');
    expect(start('swap', 'fnc', 0).ok).toBe(true);
    expect(offer().ok).toBe(true);
    const prior = get();
    const changed = { ...home(), roster: home().roster.map((p, i) => i === 4 ? { ...p, nationality: 'AU' } : p) };
    useCareerStore.setState({ teams: { ...prior.teams, xlg: changed } });
    expect(send(terms()).message).toContain('最多 2 名');
    expect(get().clubFinance).toBe(prior.clubFinance);
  });

  it('sends the borrowed pro to actual fixtures, then restores the two exact starter IDs after three managed series', async () => {
    const before = [first('xlg').id, first('prx').id];
    expect(start('loan', 'prx').ok).toBe(true);
    expect(offer().ok).toBe(true);
    expect(send(terms()).ok).toBe(true);
    expect(start('cash').message).toContain('短租');
    expect(get().tradeDynastyStarter(first('xlg').id, 'edg', first('edg').id)).toBe(false);
    const borrowed = first('xlg').id;
    const opening = play();
    expect(get().matchReports[reportKey(2026, opening.id)]?.players.some(p => p[0] === borrowed)).toBe(true);
    await reload();
    expect(book().loan?.due).toBe(3);
    play();
    expect(first('xlg').id).toBe(borrowed);
    play();
    expect(book().loan).toBeNull();
    expect([first('xlg').id, first('prx').id]).toEqual(before);
    league();
  });

  it('returns a late loan even if the final is AI-only, and never changes an unrelated week', () => {
    const before = [first('xlg').id, first('prx').id];
    expect(start('loan', 'prx').ok).toBe(true);
    expect(offer().ok).toBe(true);
    expect(send(terms()).ok).toBe(true);
    const fixture: ScheduleMatch = { id: 'ai-only', stage: 'KICKOFF', round: 9, bestOf: 5,
      teamAId: 'prx', teamBId: 'edg', status: 'COMPLETED', teamAMapsWon: 3, teamBMapsWon: 0,
      winnerId: 'prx', mapResults: [] };
    expect(advanceTransfers(get(), fixture)).toEqual({});
    const patch = advanceTransfers({ ...get(), phase: 'COMPLETED' }, fixture);
    expect(patch.transferMarket).toMatchObject({ round: 0, loan: null });
    expect([patch.teams!.xlg!.roster[0]!.id, patch.teams!.prx!.roster[0]!.id]).toEqual(before);
    get().startNextSeason();
    expect(book().loan).toBeNull();
    expect([first('xlg').id, first('prx').id]).toEqual(before);
    league();
  });

  it('fills AI vacancies without charging the player in an historical slot with no free agents', async()=>{
    get().startNewCareer('hist-2024:edg','hist-2024:edg:career:fifa');
    expect(get().freeAgents).toHaveLength(0);
    const target=Object.values(get().teams).find(t=>t.id!==home().id&&t.region==='CN')!;
    const before=home().roster;
    expect(start('cash',target.id).ok).toBe(true);
    expect(offer().ok).toBe(true);
    expect(send(terms()).ok).toBe(true);
    await reload();
    expect(get().teams[target.id]!.roster).toHaveLength(4);
    expect(home().roster.map(playerKey)).toEqual(before.map(playerKey));
    const cash=get().clubFinance.balance;
    expect(get().closeTransferWindow().ok).toBe(true);
    expect(get().clubFinance.balance).toBe(cash);
    expect(get().teams[target.id]!.roster.some(p=>p.emergencyCallUp)).toBe(true);
    league();
  });
});

describe('active poaching',()=>{
  it('uses real ACS only in a window and supports raising, rejecting and invalidating old offers',async()=>{
    play();
    expect(book().inbox).toHaveLength(0);
    get().simulateCurrentStage(()=>.42);
    const bid=book().inbox[0]!;
    expect(bid.estimated).toBe(true);
    expect(bid.acs).toBe(seasonLeaderboard(Object.values(get().matchReports),2026).find(p=>
      p.id===playerKey(home().roster.find(x=>x.id===bid.playerId)!))?.acs);
    await reload();
    const balance=get().clubFinance.balance;
    expect(send({type:'reply',id:bid.id,action:'counter',cash:0}).ok).toBe(false);
    expect(send({type:'reply',id:bid.id,action:'counter',cash:bid.ceiling+1}).ok).toBe(false);
    expect(send({type:'reply',id:bid.id,action:'counter',cash:bid.cash+1000}).ok).toBe(true);
    const raised=book().inbox[0]!;
    expect(raised.cash).toBe(bid.cash+1000);
    expect(send({type:'reply',id:bid.id,action:'accept'}).ok).toBe(false);
    expect(send({type:'reply',id:raised.id,action:'reject'}).ok).toBe(true);
    expect(get().clubFinance.balance).toBe(balance);
    await reload();
    expect(book().declinedBuyers[raised.buyerId]).toBeGreaterThan(book().round);
    expect(book().inbox.some(b=>b.id===raised.id)).toBe(false);
  });

  it('ACS changes the player pursued; never fabricates old score-only ACS', () => {
    const s = get(), mine = home(), b = s.teams.edg!;
    const match: ScheduleMatch = { id: 'cup', stage: 'KICKOFF', round: 1, bestOf: 3, teamAId: mine.id,
      teamBId: b.id, status: 'COMPLETED', teamAMapsWon: 2, teamBMapsWon: 0, winnerId: mine.id, mapResults: [] };
    const fixture = (top: number) => {
      const report: MatchReport = {
        id: 'cup', year: 2026, teamA: mine, teamB: b, score: [2, 0], maps: [['haven',13,7,'live']],
        players: top < 0 ? [] : mine.roster.map((p,i) => [p.id,p.handle,'A',20,0,0,0,0,0,0,0,0,i === top ? 8800 : 500]),
      };
      return advanceTransfers({ ...s, matchReports: { cup: report } }, match).transferMarket!.inbox[0]!;
    };
    expect(fixture(0).playerId).toBe(first('xlg').id);
    expect(fixture(3).playerId).toBe(first('xlg',3).id);
    expect(fixture(-1).acs).toBeUndefined();
    expect(fixture(0).estimated).toBe(false);
  });

  it.each([false,true])('accepts exactly once, including an explicitly requested exchange=%s', async exchange=>{
    get().simulateCurrentStage(()=>.42);
    let bid=book().inbox[0]!;
    if(exchange){
      const swap=first(bid.buyerId);
      expect(send({type:'reply',id:bid.id,action:'counter',cash:0,swapId:swap.id}).ok).toBe(true);
      bid=book().inbox[0]!;
    }
    const before=get(), expected=bidReplacement(before,bid)!;
    expect(send({type:'reply',id:bid.id,action:'accept'}).message).toContain('核对');
    expect(get().teams).toBe(before.teams);
    const accept={type:'reply',id:bid.id,action:'accept',confirmReplacementId:expected.reviewId} as const;
    expect(send(accept).ok).toBe(true);
    expect(send(accept).ok).toBe(false);
    const buyer=get().teams[bid.buyerId]!;
    expect([...buyer.roster,...buyer.reserves??[]].map(playerKey)).toContain(playerKey(expected.player));
    if(expected.incoming) expect(home().roster.map(playerKey)).toContain(playerKey(expected.incoming));
    expect(home().roster).toHaveLength(exchange?5:4);
    expect(buyer.budget).toBe(before.teams[bid.buyerId]!.budget-bid.cash-expected.salary);
    expect(get().clubFinance.balance).toBe(before.clubFinance.balance+bid.cash);
    expect(get().freeAgents).toEqual(before.freeAgents);
    await reload();
    expect(home().roster).toHaveLength(exchange?5:4);
  });
});
