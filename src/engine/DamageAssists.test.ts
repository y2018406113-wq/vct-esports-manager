import { legacyScoreFixture } from './legacyScoreFixture';
import { describe, expect, it, vi } from 'vitest';
import { MAPS_BY_ID, TEAMS_BY_ID } from '../data';
import { captureHistoricalMatchPool } from '../store/historicalMatchPool';
import type { LivePlayerState } from '../types';
import { CombatResolver } from './CombatResolver';
import { allowRecentDamage, DamageAssists } from './DamageAssists';
import { FIXED_DT, MatchSimulator, type MatchSimulatorOptions } from './SimulationLoop';

function match(options: Partial<MatchSimulatorOptions> = {}) {
  return new MatchSimulator({
    matchId: 'assists', teamA: TEAMS_BY_ID.xlg!, teamB: TEAMS_BY_ID.nova!,
    bestOf: 3, mapOrder: ['ascent'], buyPhaseDurationSec: 0, rng: () => 0.99, ...options,
  });
}

describe('同一目标存活期间的伤害助攻', () => {
  it.each([156,157])('同帧两次技能结算按首个实际归零者记击杀（已结算 %i tick）', priorTicks => {
    const sim = match();
    const first = sim['players'][0]!, second = sim['players'][1]!, victim = sim['players'][5]!;
    const players = [first,second,victim];
    first.agentId = 'killjoy';
    second.agentId = 'viper';
    victim.hp = 100;
    victim.armor = 0;
    const util = sim['utilitySystem'];
    const records = vi.spyOn(sim['combatResolver'].damageAssists, 'record');
    for (const [caster,ticks] of [[first,priorTicks],[second,1]] as const) {
      caster.utilityCharges = {C:1};
      expect(util.queueAbilityCast({caster,slot:'C',targetPos:victim.position,delaySec:0})).toBe(true);
      for (let t=0; t<ticks; t++) {
        sim['roundElapsedSec'] += FIXED_DT;
        util.tick(FIXED_DT, MAPS_BY_ID.ascent, players);
        sim['handleUtilityKills']();
      }
    }
    expect(victim.deaths).toBe(1);
    // 面板沿用原版名义伤害；助攻账本只读有效伤害，第二个技能不能在归零后抢归属。
    expect(first.damageDealt).toBeCloseTo((priorTicks + 1) * 38 * FIXED_DT);
    expect(second.damageDealt).toBeCloseTo(38 * FIXED_DT);
    const log = records.mock.calls;
    expect(log.reduce((total, hit) => total + hit[2], 0)).toBeCloseTo(100);
    expect(log.filter(([source]) => source === second)).toHaveLength(priorTicks === 157 ? 0 : 1);
    expect(log.at(-1)?.[2]).toBeCloseTo(100 - 157 * 38 * FIXED_DT);
    records.mockRestore();
    expect(sim['killFeed'][0]?.killerId).toBe(priorTicks===157 ? first.playerId : second.playerId);
    expect([first.kills, first.assists, second.kills, second.assists])
      .toEqual(priorTicks===157 ? [1,0,0,0] : [0,1,1,0]);
  });
  it.each([
    { hits: [[1, 49]], expected: 0 },
    { hits: [[1, 35], [2, 15]], expected: 1 },
    { hits: [[7, 10]], expected: 0 },
    { hits: [[7, 10.01]], expected: 1 },
    { hits: [[7 - FIXED_DT, 11]], expected: 0 },
    { hits: [[6, 35], [9, 5], [10, 5]], expected: 0 },
    { hits: [[7, 6], [9, 5]], expected: 1 },
    { hits: [[8, 45], [9, 5], [10, 15]], expected: 1 },
  ])('击杀时刻为第 10 秒，命中 $hits，助攻 $expected', ({ hits, expected }) => {
    const players = match().getSnapshot().players;
    const helper = players[0]!, killer = players[1]!, victim = players[5]!;
    const ledger = new DamageAssists();
    for (const [time, damage] of hits) ledger.record(helper, victim, damage!, time!);
    ledger.settle(victim, killer, players, 10);
    expect(helper.assists).toBe(expected);
  });

  it('多人助攻按人去重，排除自身、队伤、零伤害、击杀者及其他目标，复活从零开始', () => {
    const players = match().getSnapshot().players;
    const killer = players[0]!, victim = players[5]!, other = players[6]!;
    const ledger = new DamageAssists();
    for (const p of [killer, players[1]!, players[2]!, victim, other]) ledger.record(p, victim, 20, 1);
    ledger.record(players[1]!, victim, 20, 2);
    ledger.record(players[3]!, victim, 0, 2);
    ledger.record(players[4]!, other, 50, 2);
    ledger.settle(victim, killer, players, 2);
    ledger.settle(victim, killer, players, 2);
    ledger.record(players[1]!, victim, 1, 3);
    ledger.settle(victim, killer, players, 3);
    expect(players.map(p => p.assists)).toEqual([0, 1, 1, 0, 0, 0, 0, 0, 0, 0]);
    ledger.settle(other, killer, players, 12);
    expect(players[4]!.assists).toBe(1);
  });

  it('跨回合、不明归属、同队击杀及零血后的伤害不能留下可复用记录', () => {
    const sim = match();
    const players = sim['players'];
    const helper = players[0]!, killer = players[1]!, victim = players[5]!;
    const ledger = sim['combatResolver'].damageAssists;
    ledger.record(helper, victim, 50, 1);
    sim['combatResolver'].resetRound();
    ledger.settle(victim, killer, players, 2);
    for (const source of [undefined, players[6]!, victim]) {
      ledger.record(helper, victim, 50, 1);
      ledger.settle(victim, source, players, 2);
      ledger.settle(victim, killer, players, 3);
    }
    victim.hp = 0;
    ledger.record(helper, victim, 80, 4);
    ledger.settle(victim, killer, players, 4);
    expect(helper.assists).toBe(0);
  });
});

function shot(combat: CombatResolver, players: LivePlayerState[], shooter: LivePlayerState, time: number) {
  return combat.step(0.5, {
    map: MAPS_BY_ID.ascent, players, rosterById: {}, activeUtilities: [], droppedWeapons: [],
    roundNumber: 1, roundTimeSec: time, firstBloodTaken: false,
    isPlayerMoving: () => false, isPlayerPlantingOrDefusing: id => id !== shooter.playerId,
    rng: () => 0.01,
  });
}

function cast(sim: MatchSimulator, caster: LivePlayerState, target: LivePlayerState, agent: 'sova' | 'jett' | 'killjoy') {
  caster.agentId = agent;
  caster.ultPoints = caster.maxUltPoints;
  caster.utilityCharges = { C: 1 };
  caster.position = { x: 815, y: 565 };
  target.position = { x: 895, y: 565 };
  expect(sim['utilitySystem'].queueAbilityCast({
    caster, slot: agent === 'killjoy' ? 'C' : 'X', targetPos: target.position, delaySec: 0,
  })).toBe(true);
}

describe('实际命中与击杀结算', () => {
  it('两名选手先后命中同一敌人，击杀者不拿助攻，已阵亡的队友仍拿助攻', () => {
    const sim = match();
    const players = sim['players'];
    const helper = players[0]!, killer = players[1]!, victim = players[5]!;
    for (const p of players) p.alive = [helper, killer, victim].includes(p);
    helper.position = killer.position = { x: 815, y: 565 };
    helper.weaponId = 'classic';
    killer.weaponId = 'vandal';
    victim.position = { x: 895, y: 565 };
    victim.armor = 50;
    const combat = sim['combatResolver'];
    expect(shot(combat, players, helper, 1).kills).toHaveLength(0);
    expect(helper.damageDealt).toBeGreaterThanOrEqual(50);
    expect(victim.hp).toBeGreaterThan(50);
    helper.alive = false;
    expect(shot(combat, players, killer, 8).kills).toHaveLength(1);
    expect([killer.kills, victim.deaths, killer.assists, helper.assists]).toEqual([1, 1, 0, 1]);
    expect(sim.getSnapshot().playersById[helper.playerId]!.assists).toBe(1);
  });

  it('狂猎之怒命中，另一名选手用技能收尾，主循环只结算一次', () => {
    const sim = match();
    const helper = sim['players'][0]!, killer = sim['players'][1]!, victim = sim['players'][5]!;
    victim.armor = 0;
    cast(sim, helper, victim, 'sova');
    sim.stepFixedTick();
    expect(victim.hp).toBe(20);
    cast(sim, killer, victim, 'jett');
    sim.stepFixedTick();
    sim.stepFixedTick();
    const snap = sim.getSnapshot();
    expect(snap.killFeed.filter(k => k.victimId === victim.playerId)).toMatchObject([
      { killerId: killer.playerId, abilityId: 'jett-bladestorm' },
    ]);
    expect([killer.kills, victim.deaths, killer.assists, helper.assists]).toEqual([1, 1, 0, 1]);
    expect(snap.seriesTotals.find(p => p.playerId === helper.playerId)?.assists).toBe(1);
  });

  it.each([[0, 0], [15, 0], [16, 1]] as const)('纳米蜂群累计 %i 帧后队友击杀，施放者死亡不影响后续伤害', (ticks, expected) => {
    const sim = match();
    const players = sim['players'];
    const helper = players[0]!, killer = players[1]!, victim = players[5]!;
    for (const p of players) p.alive = [helper, killer, victim].includes(p);
    cast(sim, helper, victim, 'killjoy');
    killer.position = helper.position;
    killer.weaponId = 'vandal';
    victim.armor = 0;
    for (let i = 0; i < ticks; i++) {
      sim['utilitySystem'].tick(FIXED_DT, MAPS_BY_ID.ascent, players);
      helper.alive = false;
    }
    expect(100 - victim.hp).toBeCloseTo(38 * FIXED_DT * ticks);
    expect(shot(sim['combatResolver'], players, killer, 1).kills).toHaveLength(1);
    expect(helper.assists).toBe(expected);
  });
});

describe('版本、续播与跨图结算', () => {
  it('已核旧版本只计累计 50，恢复后沿用原口径，未核版本不从年份推断', () => {
    const fixture = { id: 'hist-2026:cn', region: 'CN', stage: 'REGULAR_SEASON', tournamentId: 'STAGE_1_REGULAR' } as const;
    const binding = captureHistoricalMatchPool(2026, fixture);
    expect(binding.official?.competitionPatch).toBe('12.05');
    const sim = match({ matchId: fixture.id, historicalMapPool: binding });
    for (const engine of [sim, MatchSimulator.restore(sim.exportResumeState()!)]) {
      const ledger = engine['combatResolver'].damageAssists;
      const players = engine['players'];
      ledger.record(players[0]!, players[5]!, 49, 1);
      ledger.record(players[1]!, players[5]!, 50, 1);
      ledger.settle(players[5]!, players[2], players, 2);
      expect(players.slice(0, 2).map(p => p.assists)).toEqual([0, 1]);
    }
    const kickoff = { ...fixture, stage: 'KICKOFF', tournamentId: 'KICKOFF' } as const;
    expect(allowRecentDamage(fixture.id, captureHistoricalMatchPool(2026, kickoff))).toBe(true);
    expect(allowRecentDamage(fixture.id, captureHistoricalMatchPool(2026, { ...kickoff, region: 'Pacific' }))).toBe(false);
    const champions = captureHistoricalMatchPool(2026, {
      id: fixture.id, stage: 'CHAMPIONS_GSL', tournamentId: 'CHAMPIONS_SHANGHAI',
    });
    expect(champions.official?.competitionPatch).toBe('13.05');
    expect(allowRecentDamage(fixture.id, champions)).toBe(false);
    expect(allowRecentDamage('other', binding)).toBe(true);
  });

  it('回合中恢复从回合起点重打，旧档无助攻字段时不回填也不重复结算', () => {
    const sim = match();
    const players = sim['players'];
    const ledger = sim['combatResolver'].damageAssists;
    ledger.record(players[0]!, players[5]!, 50, 1);
    ledger.settle(players[5]!, players[1], players, 2);
    expect(players[0]!.assists).toBe(1);
    const checkpoint = structuredClone(sim.exportResumeState()!);
    expect(checkpoint.players[0]!.assists).toBe(0);
    for (const row of [...checkpoint.players, ...checkpoint.priorMapsTotals]) Reflect.deleteProperty(row, 'assists');
    const restored = MatchSimulator.restore(checkpoint);
    expect(restored.getSnapshot().seriesTotals.every(p => p.assists === 0)).toBe(true);
    const current = restored['players'];
    const fresh = restored['combatResolver'].damageAssists;
    fresh.record(current[0]!, current[5]!, 50, 1);
    fresh.settle(current[5]!, current[1], current, 2);
    expect(restored.getSnapshot().seriesTotals[0]!.assists).toBe(1);
  });

  it('两张实况图之间仅比分图不生成助攻，回合末恢复及终场快照只累计一次', () => {
    legacyScoreFixture('icebox');
    const scoreOnlyMap: NonNullable<MatchSimulatorOptions['scoreOnlyMap']> = mapId => ({
      mapId, teamAScore: 5, teamBScore: 13, winnerId: TEAMS_BY_ID.nova!.id,
      mvpPlayerId: TEAMS_BY_ID.nova!.roster[0]!.id,
    });
    let sim = match({ mapOrder: ['ascent', 'icebox', 'lotus'], scoreOnlyMap, roundEndDurationSec: 1 });
    for (const total of [1, 2]) {
      const players = sim['players'];
      const ledger = sim['combatResolver'].damageAssists;
      expect(players[0]!.assists).toBe(0);
      ledger.settle(players[6]!, players[1], players, 1);
      ledger.record(players[0]!, players[5]!, 50, 2);
      ledger.record(players[0]!, players[6]!, 50, 2);
      ledger.settle(players[5]!, players[1], players, 3);
      sim['teamARounds'] = 12;
      sim['finishRound']('A', 'ELIMINATION');
      expect(ledger['byVictim'].size).toBe(0);
      expect(sim.getSnapshot().seriesTotals[0]!.assists).toBe(total);
      sim = MatchSimulator.restore(structuredClone(sim.exportResumeState()!), scoreOnlyMap);
      expect(sim.getSnapshot().seriesTotals[0]!.assists).toBe(total);
    }
    expect(sim.getSeriesMapResults().map(m => m.mapId)).toEqual(['ascent', 'icebox', 'lotus']);
    expect(sim.getSnapshot().phase).toBe('MATCH_END');
    expect(sim.exportResumeState()).toBeNull();
    sim.stepFixedTick();
    expect(sim.getSnapshot().seriesTotals[0]!.assists).toBe(2);
  });

  it('纯比分系列直接结束时没有选手事件和系列数据', () => {
    legacyScoreFixture('icebox', 'breeze');
    const sim = match({
      mapOrder: ['icebox', 'breeze', 'split'],
      scoreOnlyMap: mapId => ({
        mapId, teamAScore: 13, teamBScore: 6, winnerId: TEAMS_BY_ID.xlg!.id,
        mvpPlayerId: TEAMS_BY_ID.xlg!.roster[0]!.id,
      }),
    });
    expect(sim.getSnapshot()).toMatchObject({ phase: 'MATCH_END', players: [], seriesTotals: [], killFeed: [] });
    expect(sim.getSeriesMapResults()).toHaveLength(2);
  });
});
