import { describe, expect, it } from 'vitest';
import { MAPS_BY_ID, TEAMS_BY_ID } from '../data';
import type { CombatPlayerTotals, LivePlayerState } from '../types';
import { chooseCombatAwards, compareCombatPlayers, completeACS } from './CombatScore';
import { FIXED_DT, MatchSimulator } from './SimulationLoop';

const openMap = MAPS_BY_ID.ascent;
const setup = () => new MatchSimulator({
  matchId: 'test-real-combat-score', teamA: TEAMS_BY_ID.xlg!, teamB: TEAMS_BY_ID.edg!,
  bestOf: 3, mapOrder: ['ascent', 'ascent', 'ascent'], rng: () => .17,
  buyPhaseDurationSec: 0, roundEndDurationSec: .01,
});

function line(sim: MatchSimulator) {
  const players = sim['players'];
  const A = players.filter(p => p.teamSide === 'A');
  const B = players.filter(p => p.teamSide === 'B');
  for (const p of A) Object.assign(p, { position: { x: 815, y: 565 }, facingRad: 0, maxUltPoints: 0, ultPoints: 0 });
  for (const p of B) Object.assign(p, { position: { x: 895, y: 565 }, facingRad: Math.PI, armor: 50, hp: 100 });
  return { A, B, players };
}

function shot(sim: MatchSimulator, shooter: LivePlayerState, time: number, killsAgainst: number[] = []) {
  const players = sim['players'];
  return sim['combatResolver'].step(.6, {
    map: openMap, players, rosterById: {}, activeUtilities: [], droppedWeapons: [], rng: () => .001,
    roundNumber: sim.getSnapshot().round.roundNumber, roundTimeSec: time,
    firstBloodTaken: sim['firstBloodTakenInRound'], isPlayerMoving: () => false,
    isPlayerPlantingOrDefusing: id => id !== shooter.playerId,
    onKill: (killer, victim, alive, first, damageAssists) => {
      killsAgainst.push(alive);
      sim['scoreKill'](killer, victim, alive, first, damageAssists);
      if (first) sim['firstBloodTakenInRound'] = true;
    },
  });
}

function finish(sim: MatchSimulator, winner: 'A' | 'B') {
  sim['finishRound'](winner, 'TIME_EXPIRED');
  sim['advanceAfterRoundEnd']();
}

describe('ACS 真实伤害、击杀与结算', () => {
  it('正常开赛到回合结束，主循环将真实击杀、伤害及首死写入 ACS，不靠测试回调代接', () => {
    const sim = setup();
    sim.fastForwardRound();
    const players = sim.getSnapshot().seriesTotals;
    expect(players.every(p => p.acsRounds === 1)).toBe(true);
    expect(players.reduce((n, p) => n + (p.firstDeaths ?? 0), 0)).toBe(1);
    const killer = players.find(p => p.kills > 0)!;
    expect(killer.damageDealt).toBeGreaterThan(0);
    expect(killer.acsPoints).toBeGreaterThan(killer.damageDealt);
  });

  it('真实连杀按每次仍存活的敌方 5→1 计 +150/+130/+110/+90/+70；过量伤害不计、经济仍 $200', () => {
    const sim = setup();
    const { A, B } = line(sim);
    const shooter = A[0]!;
    shooter.weaponId = 'warden';
    shooter.credits = 1000;
    const preKillCounts: number[] = [];
    const perKillScore = [150, 130, 110, 90, 70];
    let points = 0;
    for (const [i, price] of perKillScore.entries()) {
      expect(shot(sim, shooter, 1 + i, preKillCounts).kills).toHaveLength(1);
      points += 150 + price + (i === 0 ? 0 : 50);
      expect(shooter.acsPoints).toBe(points);
      expect(shooter.credits).toBe(1000 + 200 * (i + 1));
    }
    expect(preKillCounts).toEqual([5, 4, 3, 2, 1]);
    expect(shooter).toMatchObject({ acsDamageDealt: 750, acsPoints: 1500, shotHits: 5, headshotHits: 5, firstKills: 1 });
    expect(B.map(p => p.firstDeaths)).toEqual([1, 0, 0, 0, 0]);
    finish(sim, 'A');
    const again = line(sim).A[0]!;
    again.weaponId = 'warden';
    expect(shot(sim, again, 1).kills).toHaveLength(1);
    expect(again.acsPoints).toBe(1800); // 第二回合首杀不是本地图的第 6 次连杀。
  });

  it('真实闪光/沉默同源去重；伤害与探测兼有只记伤害助攻；实际治疗另计 25', () => {
    const sim = setup();
    const { A, B, players } = line(sim);
    const [killer, flasher, scanner, healer, decoy] = A;
    const victim = B[0]!;
    const util = sim['utilitySystem'];
    Object.assign(killer!, { hp: 60, weaponId: 'warden' });
    Object.assign(flasher!, { agentId: 'kayo', utilityCharges: { Q: 1, E: 1 } });
    Object.assign(scanner!, { agentId: 'sova', utilityCharges: { E: 1 }, weaponId: 'classic' });
    Object.assign(healer!, { agentId: 'sage', utilityCharges: { E: 1 } });
    Object.assign(decoy!, { agentId: 'omen', utilityCharges: { E: 1 } });
    for (const [caster, slot] of [[flasher!, 'Q'], [flasher!, 'E'], [scanner!, 'E'], [decoy!, 'E']] as const) {
      expect(util.queueAbilityCast({ caster, slot, targetPos: victim.position, delaySec: 0 })).toBe(true);
    }
    expect(util.queueAbilityCast({ caster: healer!, slot: 'E', targetPlayerId: killer!.playerId,
      targetPos: killer!.position, delaySec: 0 })).toBe(true);
    util.tick(FIXED_DT, openMap, players);
    expect(victim.blindTimer).toBeGreaterThan(0);
    expect(victim.silencedTimer).toBeGreaterThan(0);
    expect(victim.revealedTimer).toBeGreaterThan(0);
    expect(killer!.hp).toBe(100);
    expect(shot(sim, scanner!, 1).kills).toHaveLength(0);
    expect(shot(sim, killer!, 1.5).kills).toHaveLength(1);
    expect(scanner).toMatchObject({ assists: 1, nonDamageAssists: 0, acsPoints: 78 });
    expect(flasher).toMatchObject({ assists: 1, nonDamageAssists: 1, acsPoints: 25 });
    expect(healer).toMatchObject({ assists: 1, nonDamageAssists: 1, acsPoints: 25 });
    expect(decoy).toMatchObject({ assists: 0, nonDamageAssists: 0, acsPoints: 0 });
    expect(killer).toMatchObject({ assists: 0, acsDamageDealt: 72, acsPoints: 222 });
  });

  it('过期治疗和致盲不计助攻；技能击杀进入实际 ACS，未知伤害源不冒充可信回合', () => {
    const sim = setup();
    const { A, B, players } = line(sim);
    const [killer, flasher, healer] = A;
    const [victim, unknown] = B;
    const util = sim['utilitySystem'];
    Object.assign(killer!, { agentId: 'sova', hp: 50, maxUltPoints: 8, ultPoints: 8 });
    Object.assign(flasher!, { agentId: 'kayo', utilityCharges: { Q: 1 } });
    Object.assign(healer!, { agentId: 'sage', utilityCharges: { E: 1 } });
    util.queueAbilityCast({ caster: flasher!, slot: 'Q', targetPos: victim!.position, delaySec: 0 });
    util.queueAbilityCast({ caster: healer!, slot: 'E', targetPos: killer!.position, targetPlayerId: killer!.playerId, delaySec: 0 });
    util.tick(FIXED_DT, openMap, players);
    util.tick(10.01, openMap, players);
    B.slice(1).forEach((p, i) => { p.position = { x: 355 + i, y: 155 }; });
    Object.assign(victim!, { hp: 20, armor: 5 });
    expect(util.queueAbilityCast({ caster: killer!, slot: 'X', targetPos: victim!.position, delaySec: 0 })).toBe(true);
    util.tick(FIXED_DT, openMap, players);
    sim['handleUtilityKills']();
    expect(killer).toMatchObject({ acsDamageDealt: 25, acsPoints: 175, kills: 1 });
    expect(flasher!.assists).toBe(0);
    expect(healer!.assists).toBe(0);
    unknown!.hp = 0;
    sim['handleUtilityKills']();
    expect(killer!.acsPoints).toBe(175);
    finish(sim, 'A');
    expect(sim.getSnapshot().seriesTotals.find(p => p.playerId === killer!.playerId)?.acsRounds).toBe(0);
  });

  it('真实结算地图输出数据，系列赛分数按 13+19 回合加权，并完整随断点恢复', () => {
    const sim = setup();
    for (let index = 0; index < 2; index++) {
      const count = index === 0 ? 13 : 19;
      for (let r = 0; r < count; r++) {
        if (index === 0 || r < 6) {
          const p = line(sim).A[0]!;
          p.weaponId = 'warden';
          expect(shot(sim, p, 1).kills).toHaveLength(1);
        }
        finish(sim, index === 1 && r < 6 ? 'B' : 'A');
      }
    }
    const snapshot = sim.getSnapshot();
    expect(snapshot.phase).toBe('MATCH_END');
    const totals = snapshot.seriesTotals.find(p => p.playerId === 'xlg-zmjjkk')!;
    expect(totals).toMatchObject({ acsPoints: 5700, acsRounds: 32, roundsPlayed: 32, kills: 19, damageDealt: 2850 });
    expect(completeACS(totals)).toBe(5700 / 32);
    expect(snapshot.mapScoreRecords.map(m => m.playerTotals?.find(p => p.playerId === totals.playerId)?.acsPoints))
      .toEqual([3900, 1800]);
    expect(snapshot.mapScoreRecords.map(m => m.combatAwards?.mvpPlayerId)).toEqual([totals.playerId, totals.playerId]);
    const restored = MatchSimulator.restore(JSON.parse(JSON.stringify(sim.exportSessionState(true))));
    const after = restored.getSnapshot();
    expect(after.seriesTotals).toEqual(snapshot.seriesTotals);
    expect(after.mapScoreRecords).toEqual(snapshot.mapScoreRecords);
  });

  it('旧档缺 ACS 即使还能读取基础 KDA / 击杀摘要也不回填；只记录接下来结算的回合', () => {
    const sim = setup();
    const shooter = line(sim).A[0]!;
    shooter.weaponId = 'warden';
    shot(sim, shooter, 1);
    finish(sim, 'A');
    const old = sim.exportSessionState(false)!;
    for (const p of [...old.players, ...old.preBuyBaselineA, ...old.preBuyBaselineB]) {
      delete p.acsPoints;
      delete p.acsDamageDealt;
      delete p.acsRounds;
      delete p.nonDamageAssists;
      delete p.shotHits;
      delete p.headshotHits;
      delete p.firstDeaths;
    }
    old.buyPhaseDurationSec = 10;
    const restored = MatchSimulator.restore(JSON.parse(JSON.stringify(old)));
    expect(restored.setCoachBuyOrder('A', 'FULL_BUY')).toBe(true);
    restored.skipBuyPhase();
    for (let r = 0; r < 12; r++) finish(restored, 'A');
    const map = restored.getSnapshot().mapScoreRecords[0]!;
    expect(map.playerTotals?.find(p => p.playerId === shooter.playerId)).toMatchObject({
      kills: 1, acsPoints: 0, acsRounds: 12, roundsPlayed: 13,
    });
    expect(map.combatAwards).toBeUndefined();
    expect(map.mvpPlayerId).toBe('');
  });
});

const row = (id: string, teamSide: 'A' | 'B', fields: Partial<CombatPlayerTotals> = {}): CombatPlayerTotals => ({
  playerId: id, handle: id, teamSide, agentId: 'jett', kills: 10, deaths: 5, assists: 0,
  damageDealt: 2000, firstKills: 1, clutchesWon: 0, acsPoints: 3000, acsRounds: 10, roundsPlayed: 10, ...fields,
});

it('败方 ACS 即使全场最高也只拿 SVP；胜方按 ACS → K−D → ADR → FK，再稳定 ID', () => {
  const w = row('winner', 'A', { acsPoints: 3009, kills: 20, damageDealt: 3000, firstKills: 5 });
  const l = row('loser', 'B', { acsPoints: 3010, kills: 11, deaths: 20 });
  expect(chooseCombatAwards([w, l], 'A')).toEqual({
    mvpPlayerId: 'winner', svpPlayerId: 'loser', teamMvpPlayerIds: { A: 'winner', B: 'loser' },
  });
  expect(chooseCombatAwards([w, l], 'B')).toMatchObject({mvpPlayerId:'loser',svpPlayerId:'winner'});
  const sorted = [
    row('K-D', 'A', { kills: 11 }),
    row('ADR', 'A', { damageDealt: 2001 }),
    row('FK', 'A', { firstKills: 2 }),
    row('last', 'B'),
  ];
  expect([...sorted].reverse().sort(compareCombatPlayers)).toEqual(sorted);
  expect(chooseCombatAwards([w, { ...l, acsRounds: 9 }], 'A')).toBeNull();
  expect(chooseCombatAwards([row('zz', 'A'), row('aa', 'A'), row('0', 'B')], 'A')?.mvpPlayerId).toBe('aa');
});
