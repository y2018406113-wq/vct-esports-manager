import { describe, expect, it } from 'vitest';
import { MAPS_BY_ID, TEAMS_BY_ID } from '../data';
import type { LivePlayerState, TeamSide } from '../types';
import { distance } from './Navigation';
import { FIXED_DT, MatchSimulator } from './SimulationLoop';
import { TacticalAI } from './TacticalAI';
import { UtilitySystem } from './UtilitySystem';

const map = MAPS_BY_ID.abyss;
const a = map.siteZones.find(s => s.site === 'A')!;

function player(id: string, teamSide: TeamSide, agentId = 'jett'): LivePlayerState {
  return {
    playerId: id, handle: id, agentId, teamSide, alive: true, hp: 100, armor: 50,
    credits: 0, kills: 0, deaths: 0, assists: 0, weaponId: 'vandal', hasSpike: false,
    ultPoints: 0, maxUltPoints: 8, facingRad: 0, microCommand: 'AUTO',
    position: { ...(teamSide === 'A' ? map.attackerSpawn : map.defenderSpawn) },
    utilityCharges: { C: 0, Q: 0, E: agentId === 'omen' ? 1 : 0 },
  };
}

function round() {
  const ai = new TacticalAI();
  const utilities = new UtilitySystem();
  const attackers = [player('carrier', 'A'), player('entry', 'A')];
  const defenders = ['omen', 'jett', 'jett', 'jett', 'jett'].map((agent, i) => player('def' + i, 'B', agent));
  const players = [...attackers, ...defenders];
  const plan = ai.initRound({ map, players, rosterById: {}, attackingSide: 'A', roundNumber: 1, rng: () => 0 });
  const step = (time: number, planted = false, clock = 45, tacticalMarkers: Parameters<TacticalAI['step']>[0]['tacticalMarkers'] = []) => ai.step({
    map, players, utilities, attackingSide: 'A', dt: FIXED_DT, roundTimeSec: time,
    phaseTimeRemainingSec: 100 - time, spikePlanted: planted, spikeTimerSec: clock,
    spikePosition: planted ? a.plantPoint : null, spikeSite: planted ? 'A' : null, tacticalMarkers,
  });
  return { ai, utilities, attackers, defenders, players, plan, step };
}

describe('教练指令与交互占用', () => {
  it('防守方下包后听从教练保枪，撤单后恢复回防', () => {
    const { ai, attackers, defenders, players, step } = round();
    attackers.forEach(p => { p.alive = false; });
    defenders[0]!.position = { ...a.plantPoint };
    step(30, true);
    ai.setTeamTactic('B', 'SAVE', map, players, 'A', 30, true);
    step(31, true);
    expect(defenders.every(d => d.aiState === 'SAVE')).toBe(true);
    expect(ai.isPlayerBusyWithSpike(defenders[0]!.playerId)).toBe(false);
    ai.setTeamTactic('B', 'DEFAULT', map, players, 'A', 31, true);
    step(32, true);
    expect(defenders.every(d => !ai.isPlayerSaving(d.playerId))).toBe(true);
  });

  it.each(['HOLD_ANGLE', 'FALL_BACK'] as const)('持包人收到 %s 后立即中断安装，解除命令重新计时', command => {
    const { ai, players, attackers, defenders, step } = round();
    defenders.forEach(p => { p.alive = false; });
    ai.setTeamTactic('A', 'EXECUTE_A', map, players, 'A', 0, false);
    const carrier = attackers.find(p => p.hasSpike)!;
    carrier.position = { ...a.plantPoint };
    for (let i = 0; i < 60; i++) step(20 + i * FIXED_DT);
    expect(ai.isPlayerBusyWithSpike(carrier.playerId)).toBe(true);
    carrier.microCommand = command;
    step(21);
    expect(ai.isPlayerBusyWithSpike(carrier.playerId)).toBe(false);
    expect(ai.getSnapshotState(false, null, null).plantingProgress).toBe(0);
    carrier.microCommand = 'AUTO';
    step(21 + FIXED_DT);
    expect(ai.getSnapshotState(false, null, null).plantingProgress).toBeCloseTo(FIXED_DT / 4);
  });

  it.each([60, 240])('拆包 %i 帧后让原手架枪，其他队员按半拆检查点接替', count => {
    const { ai, attackers, defenders, step } = round();
    attackers.forEach(p => { p.alive = false; });
    const first = defenders[0]!, second = defenders[1]!;
    first.position = { ...a.plantPoint };
    for (let i = 0; i < count; i++) step(30 + i * FIXED_DT, true);
    expect(ai.isPlayerBusyWithSpike(first.playerId)).toBe(true);
    first.microCommand = 'HOLD_ANGLE';
    second.position = { x: a.plantPoint.x + 5, y: a.plantPoint.y };
    step(30 + count * FIXED_DT, true);
    expect(ai.isPlayerBusyWithSpike(first.playerId)).toBe(false);
    expect(ai.isPlayerBusyWithSpike(second.playerId)).toBe(true);
    expect(ai.getSnapshotState(true, 'A', a.plantPoint).defuseProgress).toBe(count === 60 ? 0 : 0.5);
  });

  it('架枪仍能执行个人标点；取消标点后立即原地停住', () => {
    const { defenders, step } = round();
    const guard = defenders[0]!;
    guard.microCommand = 'HOLD_ANGLE';
    const origin = { ...guard.position };
    const marker = { id: 'guard', teamSide: 'B' as const, targetPlayerId: guard.playerId,
      position: a.plantPoint, label: '标点', createdAtMs: 0 };
    for (let i = 0; i < 20; i++) step(i * FIXED_DT, false, 45, [marker]);
    const mid = { ...guard.position };
    expect(distance(mid, origin)).toBeGreaterThan(5);
    for (let i = 20; i < 30; i++) step(i * FIXED_DT);
    expect(guard.position).toEqual(mid);
  });
});

function match(overtime = false) {
  let seed = 123;
  return new MatchSimulator({
    matchId: 'team-decisions', bestOf: 3, mapOrder: ['abyss'],
    teamA: TEAMS_BY_ID.xlg!, teamB: TEAMS_BY_ID.edg!,
    initialScore: overtime ? { teamARounds: 12, teamBRounds: 12, roundNumber: 25 } : undefined,
    rng: () => (seed = Math.imul(seed, 16807) >>> 0) / 4294967296,
  });
}

describe('实况指令', () => {
  it('快速爆弹战术本改变实际行进距离，手动架枪即时停止前进', () => {
    const fast = match(), normal = match();
    fast.applyPlaybook('A', {
      id: 'rush', name: '提速', mapId: 'abyss', side: 'Attack', teamTactic: 'EXECUTE_A',
      paceStyle: 'FAST_EXEC', waypoints: [], description: '', preferredAgents: [],
    });
    normal.setTeamTactic('A', 'EXECUTE_A');
    const start = fast.getSnapshot().players.filter(p => p.teamSide === 'A');
    const moved = (sim: MatchSimulator) => {
      sim.skipBuyPhase();
      for (let i = 0; i < 24; i++) sim.step(FIXED_DT);
      const state = sim.getSnapshot();
      return start.reduce((s, p) => s + distance(p.position, state.playersById[p.playerId]!.position), 0);
    };
    expect(moved(fast)).toBeGreaterThan(moved(normal));
    const mover = start.find(p => distance(p.position, fast.getSnapshot().playersById[p.playerId]!.position) > 5)!;
    const at = fast.getSnapshot().playersById[mover.playerId]!.position;
    fast.setPlayerMicroCommand(mover.playerId, 'HOLD_ANGLE');
    for (let i = 0; i < 18; i++) fast.step(FIXED_DT);
    expect(fast.getSnapshot().playersById[mover.playerId]!.position).toEqual(at);
    fast.setPlayerMicroCommand(mover.playerId, 'AUTO');
    for (let i = 0; i < 10; i++) fast.step(FIXED_DT);
    expect(distance(fast.getSnapshot().playersById[mover.playerId]!.position, at)).toBeGreaterThan(1);
  });

  it('加时换边、战术暂停、普通暂停后逐帧续播与整回合快进一致', () => {
    const live = match(true), skip = match(true);
    for (const sim of [live, skip]) {
      sim.skipBuyPhase();
      for (let i = 0; i < 120; i++) sim.step(FIXED_DT);
      sim.setTeamTactic('B', 'EXECUTE_B');
      expect(sim.requestTacticalTimeout('B')).toBe(true);
      const frozen = sim.getSnapshot();
      sim.step(0.1);
      expect(sim.getSnapshot().players).toEqual(frozen.players);
      sim.applyTimeoutBuff('B', 'UTILITY_SYNC');
    }
    live.setPaused(true);
    live.step(0.1);
    live.setPaused(false);
    skip.fastForwardRound();
    for (let i = 0; i < 2000 && live.getSnapshot().round.roundNumber === 25; i++) live.step(0.1);
    const after = live.getSnapshot();
    expect(after.round.roundNumber).toBe(26);
    expect(after.round.attackingSide).toBe('B');
    expect(after.round.roundHistory).toEqual(skip.getSnapshot().round.roundHistory);
    expect(after.players).toEqual(skip.getSnapshot().players);
    expect(after.heatmapPoints).toEqual(skip.getSnapshot().heatmapPoints);
  });
});
