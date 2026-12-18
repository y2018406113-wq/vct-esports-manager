import { afterEach, describe, expect, it, vi } from 'vitest';
import { canonicalAgentPool } from '../data/agentCatalog';
import { computeLegacyPlayerRating } from '../data/teams2026';
import { customDraftOf, createdPlayers, templates, type CustomDraft } from './customPlayer';
import { contractOf } from './transferEngine';
import { playerResidency } from '../data/residency';
import { MatchSimulator } from '../engine/SimulationLoop';
import type { MatchPreparation, MatchReport, RegionId } from '../types';
import { metric, reportKey, seasonLeaderboard } from './matchReports';
import { editOf } from './playerEditor';
import { retainForTest } from './contractRenewal.fixture';
import { importCount, playerKey, playerRegion } from './playerRegions';
import { loadCareerSnapshot, saveCareerSnapshot } from './storage';
import { liveMatchScope, useCareerStore } from './useCareerStore';
import {
  SCOUT_FEE, academyAfterSeries, academyBid, academyPlayers, emptyAcademy, isYouth, manageAcademy,
} from './youthAcademy';

const get = useCareerStore.getState;
const own = () => get().teams[get().userTeamId!]!;
const bench = () => get().youthAcademy.reserves;
const registeredBench = () => bench().map(({ player }) => player);
const trainees = () => academyPlayers(get().youthAcademy, own().id);
const alumni = () => own().roster.filter(isYouth);
const act = get().academyAction;
function scout(region: RegionId = 'CN') {
  expect(act({ kind: 'scout', region }).ok).toBe(true);
  return trainees().at(-1)!;
}
function seeded(seed = 432) {
  return () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;
}
function promote(id: string, outgoing = own().roster[0]!.id) {
  expect(act({ kind: 'promote', id, outgoing }).ok).toBe(true);
}
afterEach(() => {
  get().resetStore();
  vi.restoreAllMocks();
});

describe('youth academy', () => {
  it.each(['CN', 'Pacific', 'EMEA', 'Americas'] as const)('scouts %s deterministically; only registered players use an import slot', region => {
    get().startNewCareer('xlg', 'academy-' + region);
    const before = get();
    const random = vi.spyOn(Math, 'random');
    const p = scout(region);
    expect(random).not.toHaveBeenCalled();
    random.mockRestore();
    const replay = manageAcademy(before, { kind: 'scout', region });
    expect(replay.patch?.youthAcademy?.players[0]).toEqual(p);
    expect(own().roster).toBe(before.teams.xlg!.roster);
    expect(playerRegion(p)).toBe('CN');
    expect(p.youth.birthplace).toBe(region);
    expect(playerResidency(p)).toBe(region);
    expect([16, 17, 18]).toContain(get().seasonYear - p.youth.birthYear);
    expect(p.youth.potential).toBeGreaterThan(p.rating);
    expect(p.rating).toBe(computeLegacyPlayerRating(p));
    expect(p.youth.salary).toBeLessThanOrEqual(500);
    expect(canonicalAgentPool(p.agentPool)).toEqual(p.agentPool);
    expect(p.traits).toHaveLength(1);
    expect(get().clubFinance.balance).toBe(before.clubFinance.balance - SCOUT_FEE);
    const after = get();
    expect(act({ kind: 'scout', region }).ok).toBe(false);
    expect(get()).toBe(after);
    expect(importCount(own(), registeredBench())).toBe(2);
    if (region === 'CN') {
      promote(p.id);
      expect(get().clubhouse.players[p.id]).toBeDefined();
      expect(own().roster).toHaveLength(5);
    } else {
      expect(act({ kind: 'promote', id: p.id, outgoing: own().roster[0]!.id }).message).toContain('最多 2 名');
      expect(get()).toBe(after);
    }
    expect(importCount(own(), registeredBench())).toBe(2);
  });

  it('charges and trains once per own series, not a bye, replay, quick ACS estimate or stale submission', () => {
    get().startNewCareer('xlg', 'academy-round');
    const p = scout();
    const balance = get().clubFinance.balance;
    get().simulateCurrentRound(seeded());
    expect(trainees()[0]).toEqual(p);
    expect(get().clubFinance.balance).toBe(balance);
    const match = get().simulateNextUserMatch(seeded(3))!;
    expect(trainees()[0]?.youth.xp).toBe(30);
    expect(get().clubFinance.balance).toBe(balance - p.youth.salary);
    const settled = get();
    expect(get().simulateMatch(match.id)).toBeNull();
    expect(get()).toBe(settled);
    const q = scout('CN');
    promote(q.id);
    expect(get().clubhouse.teams.xlg?.matchesPlayed).toBe(1);
    expect(get().clubhouse.teams.xlg?.rosterIds).toEqual(own().roster.map(p => p.id));
    expect(get().clubhouse.players[own().roster[1]!.id]).toEqual(settled.clubhouse.players[own().roster[1]!.id]);
    const report: MatchReport = {
      id: 'probe', year: 2026, teamA: own(), teamB: get().teams.edg!, score: [2, 0],
      maps: [['haven', 13, 7, 'live'], ['abyss', 13, 7, 'live']],
      players: [[q.id, q.handle, 'A', 40, 14, 23, 8, 7200, 40, 15, 2, 1, 9600]],
    };
    const run = (r: MatchReport) => academyAfterSeries(get(), r).teams!.xlg!.roster.filter(isYouth)[0]!;
    expect(run(report)).toMatchObject({ rating: q.rating + 1, youth: { lastAcs: 240, lastBonus: 60, xp: 0 } });
    const quick = run({ ...report, maps: [['haven', 13, 7, 'quick'], ['abyss', 13, 7, 'quick']] });
    expect(quick.youth).toMatchObject({ xp: 40, lastBonus: 0 });
    expect(quick.youth.lastAcs).toBeUndefined();
    expect(run({ ...report, maps: [['haven', 13, 7, 'live']] }).youth.lastBonus).toBe(0);
    expect(run({ ...report, players: [] }).youth.lastBonus).toBe(0);
    const blocked = { ...get(), clubFinance: { ...get().clubFinance, balance: 10 } };
    expect(academyAfterSeries(blocked, report)).toMatchObject({ youthAcademy: { players: [trainees()[0]], scouted: false } });
    expect(academyAfterSeries(blocked, report).clubFinance).toBeUndefined();
    expect(manageAcademy({ ...blocked, youthAcademy: emptyAcademy() }, { kind: 'scout', region: 'CN' }).patch).toBeUndefined();
    let state = get();
    for (let i = 0; i < 150; i++) state = { ...state, ...academyAfterSeries(state, report) };
    const graduate = state.teams.xlg!.roster.filter(isYouth)[0]!;
    const trainee = state.youthAcademy.players[0]!;
    for (const player of [graduate, trainee]) {
      expect(player.rating).toBe(player.youth.potential);
      expect(player.rating).toBe(computeLegacyPlayerRating(player));
      expect(player.aim).toBeLessThanOrEqual(99);
    }
  });

  it('settles a real series through the frozen five, save/resume, official ACS and the season table', { timeout: 35_000 }, async () => {
    const slot = 'academy-live';
    get().startNewCareer('xlg', slot);
    get().simulateCurrentRound(seeded());
    const p = scout();
    promote(p.id);
    const next = get().getNextUserMatch()!;
    const match = new MatchSimulator({
      matchId: next.id, teamA: get().teams[next.teamAId!]!, teamB: get().teams[next.teamBId!]!,
      bestOf: next.bestOf, buyPhaseDurationSec: 0, roundEndDurationSec: 0.1,
      controlledSide: next.teamAId === own().id ? 'A' : 'B', rng: seeded(918),
    });
    match.fastForwardRound();
    get().saveActiveLiveMatch(match.exportResumeState(true)!, liveMatchScope(get()));
    await get().saveCurrentCareer();
    get().returnToLobby();
    expect(await get().loadCareerFromSlot(slot)).toBe(true);
    expect(alumni()[0]).toMatchObject({ id: p.id, youth: p.youth });
    const reserve = bench()[0]!.player;
    expect(act({ kind: 'restore', id: reserve.id, outgoing: p.id }).ok).toBe(false);
    const resumed = MatchSimulator.restore(get().activeLiveMatch!);
    resumed.fastForwardMatch();
    const end = resumed.exportSessionState(true)!;
    get().saveActiveLiveMatch(end, liveMatchScope(get()));
    expect(get().recordManualMatchResult(next.id, end.mapScoreRecords)?.status).toBe('COMPLETED');
    const report = get().matchReports[reportKey(2026, next.id)]!;
    const row = report.players.find(r => r[0] === p.id)!;
    const acs = metric(row, 'acsPoints')! / row[3];
    expect(report.players).toHaveLength(10);
    expect(alumni()[0]!.youth.lastAcs).toBeCloseTo(acs, 7);
    expect(alumni()[0]!.youth.lastBonus).toBe(acs >= 240 ? 60 : acs >= 200 ? 20 : 0);
    expect(seasonLeaderboard([report], 2026).find(r => r.id === playerKey(p))?.acs).toBeCloseTo(acs, 7);
    expect(get().recordManualMatchResult(next.id, end.mapScoreRecords)).toBeNull();
    expect(act({ kind: 'restore', id: reserve.id, outgoing: p.id }).ok).toBe(true);
    expect(trainees()[0]!.youth.lastAcs).toBeCloseTo(acs, 7);
    expect(get().matchReports[reportKey(2026, next.id)]).toEqual(report);
  });

  it('sells only a listed trainee to a funded club, never spends twice or replaces a starter', async () => {
    get().startNewCareer('xlg', 'academy-sale');
    const p = scout();
    const balance = get().clubFinance.balance;
    expect(academyBid(get(), p)).toBeUndefined();
    expect(act({ kind: 'list', id: p.id }).ok).toBe(true);
    const { team, price } = academyBid(get(), p)!;
    const sale = { kind: 'sell' as const, id: p.id, buyer: team.id, price };
    expect(act({ ...sale, price: price + 1 }).ok).toBe(false);
    expect(act({ ...sale, buyer: 'prx' }).ok).toBe(false);
    expect(act({ kind: 'promote', id: p.id, outgoing: own().roster[0]!.id }).ok).toBe(false);
    expect(act({ kind: 'withdraw', id: p.id }).ok).toBe(true);
    expect(act(sale).ok).toBe(false);
    expect(act({ kind: 'list', id: p.id }).ok).toBe(true);
    expect(act(sale).ok).toBe(true);
    expect(get().teams[team.id]!.roster).toBe(team.roster);
    expect(get().teams[team.id]!.budget).toBe(team.budget - price);
    expect(get().clubFinance.balance).toBe(balance + price);
    expect(get().clubFinance.ledger.at(-1)).toMatchObject({ amount: price, category: 'TRANSFER' });
    const done = get();
    expect(act(sale).ok).toBe(false);
    expect(get()).toBe(done);
    await get().saveCurrentCareer();
    expect(await get().loadCareerFromSlot('academy-sale')).toBe(true);
    expect(trainees()).toHaveLength(0);
    const sold = academyPlayers(get().youthAcademy, team.id)[0]!;
    expect(playerKey(sold)).toEqual(playerKey(p));
    expect(sold.youth).toEqual(p.youth);
    const trained = academyAfterSeries(get(), {
      id: 'buyer', year: 2026, teamA: team, teamB: get().teams.prx!, score: [2, 0], maps: [], players: [],
    });
    expect(trained.youthAcademy?.players[0]?.youth.xp).toBe(30);
    expect(trained.youthAcademy?.scouted).toBe(true);
    expect(trained.clubFinance).toBeUndefined();
    expect(act({ kind: 'promote', id: sold.id, outgoing: own().roster[0]!.id }).ok).toBe(false);
  });

  it('retains player edits on the bench and blocks preparation and a third import', async () => {
    get().startNewCareer('wbg', 'academy-bench');
    const original = own().roster[1]!;
    await get().savePlayerEdit('slot', original.id, { ...editOf(original), aim: 59 });
    const p = scout('CN');
    useCareerStore.setState({ preparation: { matchId: 'in-bp' } as MatchPreparation });
    expect(act({ kind: 'promote', id: p.id, outgoing: original.id }).ok).toBe(false);
    useCareerStore.setState({ preparation: undefined });
    promote(p.id, original.id);
    await get().saveCurrentCareer();
    await get().loadCareerFromSlot('academy-bench');
    expect(act({ kind: 'restore', id: original.id, outgoing: p.id }).ok).toBe(true);
    expect(get().playerPatches[original.id]?.aim).toBe(59);
    expect(own().roster[1]?.aim).toBe(59);
    const sign = (n: number, partner: string) =>
      get().tradeDynastyStarter(own().roster[n]!.id, partner, get().teams[partner]!.roster[0]!.id);
    expect(sign(0, 'prx')).toBe(true);
    expect(sign(2, 'fnc')).toBe(true);
    const foreign = own().roster[0]!;
    promote(p.id, foreign.id);
    const before = get();
    expect(sign(3, 'sen')).toBe(false); // reserve remains registered; no third import
    expect(get()).toBe(before);
    expect(importCount(own())).toBe(1);
    expect(importCount(own(), registeredBench())).toBe(2);
    expect(act({ kind: 'restore', id: foreign.id, outgoing: p.id }).ok).toBe(true);
    expect(importCount(own(), registeredBench())).toBe(2);
  });

  it.each([1, 2] as const)('initializes old v%i saves in memory and preserves the original archive', async version => {
    get().startNewCareer('xlg', 'academy-v' + version);
    await get().saveCurrentCareer();
    const legacy = structuredClone((await loadCareerSnapshot(get().activeSlotId!))!);
    legacy.slotId += '-copy';
    legacy.version = version;
    delete legacy.kickoffBrackets;
    await saveCareerSnapshot(legacy);
    scout();
    expect(await get().loadCareerFromSlot(legacy.slotId)).toBe(true);
    expect(get().youthAcademy).toEqual(emptyAcademy());
    expect(await loadCareerSnapshot(legacy.slotId)).toEqual(legacy);
    expect(get().clubFinance).toEqual(legacy.clubFinance);
  });

  const customDraft = (handle:string):CustomDraft => ({...templates.academy, handle, age:17, potential:90, nationality:'CN',
    developmentMode:'academy',role:'Duelist',originRegion:'CN',agentPool:['jett'],traits:['entry_aggro']});
  it('takes a workshop player through camp, real fixtures, renewal, promotion, rollover and reload', {timeout:30_000}, async () => {
    const slot='hist-2024:edg:career:workshop-camp';
    get().startNewCareer('hist-2024:edg',slot);
    const registration=get().registerCustomPlayer({draft:customDraft('CampPilot')},{kind:'academy'});
    expect(registration.ok).toBe(true);
    const p=trainees()[0]!, key=playerKey(p);
    expect(isYouth(p)).toBe(true);
    expect(p.youth).toMatchObject({potential:90,xp:0,salary:300});
    expect(contractOf(get().transferMarket,p)).toMatchObject({years:1,salary:3600,expiresAfter:2024});
    expect(createdPlayers(get()).find(r=>r.player.id===p.id)?.source).toBe('camp');
    for (let i=0;i<12&&trainees()[0]!.rating===p.rating;i++) get().simulateCurrentRound(seeded(100+i));
    expect(Object.values(get().matchReports).filter(r=>r.teamA.id===own().id||r.teamB.id===own().id).length).toBeGreaterThanOrEqual(4);
    expect(trainees()[0]!.rating).toBe(p.rating+1);
    await retainForTest(p.id);
    promote(p.id);
    expect(trainees()).toHaveLength(0);
    for (let part=0;part<12 && get().phase!=='COMPLETED';part++) get().simulateCurrentStage(seeded(part+12));
    expect(get().openDynastyOffseason()).toBe(true);
    expect(get().seasonYear).toBe(2025);
    await get().saveCurrentCareer();
    expect(await get().loadCareerFromSlot(slot)).toBe(true);
    expect(own().roster.filter(x=>playerKey(x)===key)).toHaveLength(1);
    expect(contractOf(get().transferMarket,own().roster.find(x=>playerKey(x)===key)!)).toMatchObject({expiresAfter:2026});
  });

  it('grows a directly enrolled grassroots prospect through real Challengers rounds', () => {
    expect(get().startGrassrootsCareer({region:'CN',name:'青苗 QA',shortName:'QA',
      primaryColor:'#194073',secondaryColor:'#E4A54D'}).ok).toBe(true);
    expect(get().registerCustomPlayer({draft:customDraft('GrassPilot')},{kind:'academy'}).ok).toBe(true);
    const p=trainees()[0]!;
    for(let i=0;i<4;i++) expect(get().advanceChallengersRound('CN').ok).toBe(true);
    expect(trainees()[0]?.rating).toBeGreaterThan(p.rating);
    expect(own().roster).toHaveLength(5);
  });

  it('moves existing free agents and releases the bench seat without resetting the contract; rejects a seventh intake or a frozen match', async () => {
    get().startNewCareer('xlg','workshop-camp-guard');
    const free=get().registerCustomPlayer({draft:customDraft('DraftBench')},{kind:'market'});
    if (!free.ok) throw Error(free.reason);
    const move=await get().editCustomPlayer(free.player.id,customDraftOf(free.player,get().seasonYear),'academy');
    expect(move.ok).toBe(true);
    const p=trainees()[0]!;
    expect(get().freeAgents.some(x=>playerKey(x)===playerKey(p))).toBe(false);
    expect(act({kind:'bench',id:p.id}).ok).toBe(true);
    const contract=contractOf(get().transferMarket,p);
    expect(act({kind:'demote',id:p.id}).ok).toBe(true);
    expect(contractOf(get().transferMarket,p)).toEqual(contract);
    expect(own().reserves).toHaveLength(0);
    for(let i=0;i<5;i++) expect(get().registerCustomPlayer({draft:customDraft('Slot'+i)},{kind:'academy'}).ok).toBe(true);
    expect(get().registerCustomPlayer({draft:customDraft('Overflow')},{kind:'academy'})).toMatchObject({ok:false,reason:expect.stringContaining('已满')});
    useCareerStore.setState({preparation:{} as MatchPreparation});
    expect(get().registerCustomPlayer({draft:customDraft('Frozen')},{kind:'academy'})).toMatchObject({ok:false,reason:expect.stringContaining('备战')});
  });

  it('ages prospects across a dynasty rollover without cloning the displaced starter', { timeout: 15000 }, async () => {
    const slot = 'hist-2024:edg:career:academy-dynasty';
    get().startNewCareer('hist-2024:edg', slot);
    const p = scout();
    promote(p.id);
    await retainForTest(p.id);
    for (let part = 0; part < 12 && get().phase !== 'COMPLETED'; part++) get().simulateCurrentStage(seeded(part + 3));
    expect(get().openDynastyOffseason()).toBe(true);
    expect(get().seasonYear).toBe(2025);
    const current = alumni()[0]!;
    expect(current.teamId).toBe('hist-2025:edg');
    expect(current.youth.birthYear).toBe(p.youth.birthYear);
    expect(playerKey(current)).toBe(playerKey(p));
    const all = Object.values(get().teams).flatMap(t => t.roster).concat(bench().map(s => s.player)).map(playerKey);
    expect(new Set(all).size).toBe(all.length);
    const sibling = scout('CN');
    expect(playerKey(sibling)).not.toBe(playerKey(p));
    await get().saveCurrentCareer();
    expect(await get().loadCareerFromSlot(slot)).toBe(true);
    expect(alumni()[0]).toEqual(current);
    expect(trainees()[0]).toEqual(sibling);
  });

  it.each(['xlg', 'hist-2024:edg'])('opens an untouched old %s slot empty and isolates the new roster', async teamId => {
    const slot = teamId + ':career:academy-old';
    get().startNewCareer(teamId, slot);
    await get().saveCurrentCareer();
    const old = structuredClone((await loadCareerSnapshot(slot))!);
    expect(old.youthAcademy).toBeUndefined();
    const copy = { ...old, slotId: slot + '-copy' };
    await saveCareerSnapshot(copy);
    scout();
    expect(await get().loadCareerFromSlot(copy.slotId)).toBe(true);
    expect(get().youthAcademy).toEqual(emptyAcademy());
    expect(await loadCareerSnapshot(copy.slotId)).toEqual(copy);
    const p = scout();
    promote(p.id);
    await get().saveCurrentCareer();
    get().returnToLobby();
    expect(get().youthAcademy).toEqual(emptyAcademy());
    expect(await get().loadCareerFromSlot(copy.slotId)).toBe(true);
    expect(alumni()[0]).toEqual(p);
    expect(bench()).toHaveLength(1);
    const saved = get().youthAcademy;
    expect(saved.scouted).toBe(true);
    get().startNewCareer('xlg', 'academy-clean');
    expect(get().youthAcademy).toEqual(emptyAcademy());
  });
});
