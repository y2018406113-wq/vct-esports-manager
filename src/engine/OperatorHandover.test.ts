import { describe, expect, it } from 'vitest';
import { MAPS_BY_ID, TEAMS_BY_ID } from '../data';
import type { CoachOrder, LivePlayerState, Player } from '../types';
import { defaultOpening, loadoutFrom, makeCoachBoard, quoteTeam, validateOpening } from './CoachControl';
import { KILL_CREDIT_REWARD, executeTeamBuyPhase, getWeaponCost } from './EconomyManager';
import { MatchSimulator } from './SimulationLoop';

function player(playerId: string, agentId = 'sova', state: Partial<LivePlayerState> = {}): LivePlayerState {
  return {
    playerId, agentId, handle: playerId, teamSide: 'A', alive: true, hp: 100, armor: 50,
    credits: 5000, weaponId: 'vandal', sidearmId: 'classic', kills: 0, deaths: 0, assists: 0,
    hasSpike: false, ultPoints: 0, maxUltPoints: 8, position: { x: 500, y: 725 },
    facingRad: 0, microCommand: 'AUTO', ...state,
  };
}

function profile(id: string, aim = 80, op = false): Player {
  return { ...TEAMS_BY_ID.xlg!.roster[0]!, id, aim, traits: op ? ['operator_ace'] : [] };
}

function buy(players: LivePlayerState[], roster: Record<string, Player>, roundNumber = 8) {
  return executeTeamBuyPhase({
    players, rosterById: roster, side: players[0]!.teamSide, roundNumber,
    ownScore: 4, oppScore: 3, lossStreak: 0, wonPreviousRound: true,
    overrideOrder: 'FULL_BUY', rng: () => 0,
  });
}

function ledger(players: LivePlayerState[]) {
  for (const p of players) {
    const d = p.buyDetail!;
    expect(d.startingCredits).toBe(d.creditsRemaining + d.creditsSpent);
    expect(d.creditsRemaining).toBe(p.credits);
    expect(d.creditsSpent).toBe(d.weaponSpent + d.armorSpent + d.utilitySpent);
  }
  expect(KILL_CREDIT_REWARD).toBe(200);
}

const ops = (players: LivePlayerState[]) => players.filter(p => p.weaponId === 'operator').map(p => p.playerId);
const manual = (p: LivePlayerState, payer?: string): CoachOrder => ({
  playerId: p.playerId, agentId: p.agentId,
  buy: { ...loadoutFrom(), primaryWeaponId: 'operator', ...(payer && { primaryPayerId: payer }) },
});

describe('Operator opening inventory and buy quota', () => {
  it('a survivor in Controller swaps their physical OP to the best qualified sniper for an actual kept Vandal, at no weapon cost', () => {
    const players = [
      player('controller', 'omen', { weaponId: 'operator', sidearmId: 'ghost' }),
      player('main', 'jett', { sidearmId: 'sheriff' }), player('other', 'chamber', { weaponId: 'phantom' }),
    ];
    const roster = { main: profile('main', 96, true), other: profile('other', 93, true) };
    const { players: after } = buy(players, roster);
    expect(after.map(p => [p.weaponId, p.sidearmId, p.buyDetail?.weaponSpent])).toEqual([
      ['vandal', 'ghost', 0], ['operator', 'sheriff', 0], ['phantom', 'classic', 0],
    ]);
    expect(ops(players)).toEqual(['controller']); // the old checkpoint isn't mutated
    ledger(after);
  });

  it('a respawned sniper receives the saved gun, not their lost rifle; an affordable normal team purchase settles just once', () => {
    const players = [
      player('controller', 'omen', { weaponId: 'operator', credits: 100, armor: 0 }),
      player('main', 'jett', { weaponId: 'phantom', alive: false }),
      player('payer', 'sova', { credits: 8500 }),
    ];
    const roster = { main: profile('main', 95, true) };
    const rich = buy(players, roster);
    const [donor, sniper, payer] = rich.players;
    expect(sniper).toMatchObject({ weaponId: 'operator', buyDetail: { weaponSpent: 0 } });
    expect(donor).toMatchObject({ weaponId: 'phantom', buyDetail: { weaponSpent: 0, primaryPayerId: 'payer' } });
    expect(payer?.buyDetail?.weaponSpent).toBe(getWeaponCost('phantom'));
    expect(rich.economy.totalSpent).toBe(rich.players.reduce((n,p) => n + p.buyDetail!.creditsSpent, 0));
    ledger(rich.players);
    const poor = buy(players.map(p => ({ ...p, credits: 100 })), roster).players;
    expect(poor[0]).toMatchObject({ weaponId: 'classic', buyDetail: { weaponSpent: 0 } });
    expect(poor[1]?.weaponId).toBe('operator');
    expect(ops(poor)).toEqual(['main']);
    ledger(poor);
  });

  it('keeps the established main, and does not force a swap to a low-aim non-specialist', () => {
    const held = player('main', 'jett', { weaponId: 'operator' });
    const support = player('support', 'omen');
    expect(ops(buy([held,support], { main: profile('main', 95, true) }).players)).toEqual(['main']);
    const ordinary = player('unqualified', 'sova');
    expect(ops(buy([{ ...held, agentId:'omen' },ordinary], {}).players)).toEqual(['main']);
  });

  it('a low-aim drafted Jett does not claim a teammate’s saved gun, but keeps the existing affordable buy option', () => {
    const donor = player('controller','omen',{ weaponId:'operator' });
    const jett = player('jett','jett',{ credits:8500 });
    const roster = { jett:profile('jett',82) };
    expect(ops(buy([donor,jett],roster).players)).toEqual(['controller']);
    const bought = buy([{ ...donor,weaponId:'vandal' }, { ...jett,weaponId:'classic' }],roster).players;
    expect(ops(bought)).toEqual(['jett']);
    expect(bought[1]?.buyDetail?.weaponSpent).toBe(4700);
  });

  it('keeps the ready-weapon-ult loan fallback if no qualified user can swap, but does not re-share a completed swap', () => {
    const controller = player('budget','omen',{ weaponId:'classic',credits:100,armor:0 });
    const chamber = player('ability','chamber',{ weaponId:'operator',ultPoints:8 });
    const cheap = buy([chamber,controller],{}).players;
    expect(ops(cheap)).toEqual(['budget']);
    expect(cheap[1]?.buyDetail?.weaponSpent).toBe(0);
    const jett = player('main','jett');
    const swap = buy([chamber,controller,jett],{ main:profile('main',95,true) }).players;
    expect(ops(swap)).toEqual(['main']);
    expect(swap[0]).toMatchObject({ weaponId:'vandal',buyDetail:{ weaponSpent:0 } });
    expect(swap[1]).toMatchObject({ weaponId:'phantom',buyDetail:{ primaryPayerId:'main',weaponSpent:0 } });
    expect(swap[2]?.buyDetail?.weaponSpent).toBe(getWeaponCost('phantom')); // Confirm no OP purchase fee.
    ledger(swap);
  });

  it('single Operator normally, two only on the two elite actual owners; Chamber ult and other snipers are not OPs', () => {
    const jett = player('jett', 'jett', { weaponId: 'classic', armor: 0, credits: 8500 });
    const chamber = player('chamber', 'chamber', { weaponId: 'classic', armor: 0, credits: 8500 });
    const ordinary = { jett: profile('jett', 91, true), chamber: profile('chamber', 90, true) };
    const elite = { jett: profile('jett', 94, true), chamber: profile('chamber', 93, true) };
    expect(ops(buy([jett,chamber], ordinary).players)).toEqual(['jett']);
    const doubled = buy([jett,chamber], elite).players;
    expect(ops(doubled)).toEqual(['jett','chamber']);
    expect(doubled.map(p => p.buyDetail?.weaponSpent)).toEqual([4700,4700]);
    ledger(doubled);
    const ult = { ...chamber, ultPoints: 8, weaponId: 'outlaw' };
    const after = buy([ult, jett, player('rifle','sova',{ weaponId: 'warden' })], ordinary).players;
    expect(ops(after)).toEqual(['jett']);
    expect(after[0]?.weaponId).toBe('outlaw');
    expect(after[2]?.weaponId).toBe('warden');
  });

  it('counts saved stock first, and leaves a legacy over-cap inventory physically and financially intact', () => {
    const legacy = ['left','right','old'].map(id => player(id, 'omen', { weaponId:'operator' }));
    const fourth = player('jett','jett',{ credits:8500 });
    const fifth = player('another','sova',{ credits:9000 });
    const roster = { jett: profile('jett', 96, true) };
    const stock = [...legacy,fourth,fifth];
    const result = buy(stock, roster).players;
    // The most proficient teammate may still receive one by swapping;
    // all three real Operators survive and no credit is paid for them.
    expect(ops(result)).toEqual(['right','old','jett']);
    expect(result.map(p=>p.buyDetail!.weaponSpent)).toEqual([0,0,0,0,0]);
    const map=MAPS_BY_ID.haven!;
    const board=makeCoachBoard(map,true,8,stock,roster,defaultOpening(result),[]);
    expect(board.operators).toMatchObject({ cap:1, saved:['right','old','jett'] });
    expect(quoteTeam(board,[manual(fifth)])).toBeNull();
    expect([...quoteTeam(board,[])!.values()].filter(d=>d.primaryWeaponId==='operator')).toHaveLength(3);
    ledger(result);
  });

  it('death prevents carrying; the two pistol halves and overtime reset prior stock on either side', () => {
    const players = [
      player('dead', 'omen', { teamSide:'B', weaponId:'operator', alive:false }),
      player('main', 'jett', { teamSide:'B', weaponId:'vandal' }),
    ];
    const roster={ main: profile('main', 96, true) };
    expect(ops(buy(players,roster).players)).toEqual([]);
    players[0]!.alive=true;
    for(const [round,credits] of [[1,800],[13,800],[25,5000]] as const) {
      const after=buy(players,roster,round).players;
      expect(after.map(p=>p.buyDetail?.startingCredits)).toEqual([credits,credits]);
      expect(ops(after)).toEqual([]);
      ledger(after);
    }
  });

  it('manual first purchase displaces AI with an exactly priced fallback; unqualified second purchases and gifts cannot bypass it', () => {
    const players = [
      player('rich-jett','jett',{ credits:9000, weaponId:'classic' }),
      player('manual','sova',{ credits:6500, armor:0, weaponId:'classic' }), player('poor','omen',{ credits:100, armor:0, weaponId:'classic' }),
    ];
    const roster={ 'rich-jett':profile('rich-jett',95,true) };
    const auto=buy(players,roster).players;
    expect(ops(auto)).toEqual(['rich-jett']);
    expect(auto[2]?.buyDetail?.primaryPayerId).toBe('rich-jett');
    const map=MAPS_BY_ID.haven!;
    const board=makeCoachBoard(map,true,8,players,roster,defaultOpening(auto),[]);
    const one=quoteTeam(board,[manual(players[1]!)])!;
    expect(one.get('manual')).toMatchObject({ primaryWeaponId:'operator', weaponSpent:4700 });
    expect(one.get('rich-jett')!.primaryWeaponId).not.toBe('operator');
    expect(one.get('poor')).toMatchObject({ primaryPayerId:'rich-jett', weaponSpent:0 });
    const fallback=auto[0]!.buyDetail!.operatorFallback!;
    expect(one.get('rich-jett')!.creditsRemaining).toBe(fallback.creditsRemaining-getWeaponCost('phantom'));
    expect(quoteTeam(board,[manual(players[1]!),manual(players[2]!,'rich-jett')])).toBeNull();
  });

  it('rejects a queued paid Operator when saved stock already fills cap, without dropping legal pose or other order', () => {
    const players = [
      player('saved','jett',{ weaponId:'operator' }), player('other','sova',{ credits:9000 }),
      player('third','omen',{ credits:8500 }),
    ];
    const roster={ saved:profile('saved',96,true) };
    const map=MAPS_BY_ID.haven!;
    const board=makeCoachBoard(map,true,8,players,roster,undefined,[]);
    const order={ ...manual(players[1]!,'third'), pose:board.players[1]!.autoPose };
    const other={ playerId:'third', agentId:'omen',buy: { ...loadoutFrom(),primaryWeaponId:'phantom' } };
    expect(validateOpening(map,board,[order,other])).toBeNull();
    const res=validateOpening(map,board,[order,other],true)!;
    expect(res.skipped).toEqual(['other 冥驹名额']);
    expect(res.orders).toEqual([{ playerId:'other',agentId:'sova',pose:order.pose },other]);
    expect(res.quotes.get('saved')?.primaryWeaponId).toBe('operator');
    expect(res.quotes.get('third')?.weaponSpent).toBe(2900);
  });

  it('manual dual allocation succeeds only for two genuine elite owners, including an existing saved OP', () => {
    const players = [player('saved','jett',{ weaponId:'operator', credits:9000 }),
      player('special','chamber',{ credits:9000 }), player('regular','sova',{ credits:9000 })];
    const roster = { saved:profile('saved',95,true),special:profile('special',92,true) };
    const board=makeCoachBoard(MAPS_BY_ID.haven!,true,8,players,roster,undefined,[]);
    expect(board.operators).toMatchObject({cap:2,saved:['saved']});
    const quotes = quoteTeam(board,[manual(players[1]!)])!;
    expect(quotes.get('saved')).toMatchObject({ weaponSpent:0,primaryWeaponId:'operator' });
    expect(quotes.get('special')).toMatchObject({ weaponSpent:4700,primaryWeaponId:'operator' });
    expect(quoteTeam(board,[manual(players[2]!)])).toBeNull();
  });

  it('real B-side buy / coach | save restore repeats the same free exchange, not a second payment', () => {
    const xlg=TEAMS_BY_ID.xlg!;
    const sim=new MatchSimulator({ matchId:'op-stock-restore',teamA:TEAMS_BY_ID.edg!,teamB:xlg,controlledSide:'B',
      bestOf:3,mapOrder:['haven','bind','lotus'],initialScore:{roundNumber:8,teamARounds:4,teamBRounds:3} });
    const saved=sim.exportSessionState(false)!;
    const main=saved.preBuyBaselineB.find(p=>p.handle==='ZmjjKK')!;
    expect(main).toBeTruthy();
    const donor=saved.preBuyBaselineB.find(p=>p.playerId!==main.playerId)!;
    for(const p of saved.preBuyBaselineB) Object.assign(p,{
      alive:true, armor:50, credits:5000, ultPoints:0, sidearmId:'classic',
      agentId:p===main?'jett':p===donor?'omen':'sova',weaponId:p===donor?'operator':'vandal',
    });
    const live=MatchSimulator.restore(JSON.parse(JSON.stringify(saved)));
    expect(live.setCoachBuyOrder('B','FULL_BUY')).toBe(true);
    const board=live.getCoachBoard()!;
    expect(board.players.find(p=>p.playerId===main.playerId)?.stock.weaponId).toBe('operator');
    expect(board.players.find(p=>p.playerId===donor.playerId)?.stock.weaponId).toBe('vandal');
    expect(live.setCoachPlan({ ...board, orders:[] })).toBe(true);
    const first=live.getSnapshot().playersById;
    const replay=MatchSimulator.restore(JSON.parse(JSON.stringify(live.exportSessionState(false))));
    expect(replay.setCoachBuyOrder('B','FULL_BUY')).toBe(true);
    const twice=replay.getSnapshot().playersById;
    for(const p of [main,donor]) {
      expect(first[p.playerId]!.buyDetail).toEqual(twice[p.playerId]!.buyDetail);
      expect(twice[p.playerId]!.buyDetail?.weaponSpent).toBe(0);
    }
  });
});
