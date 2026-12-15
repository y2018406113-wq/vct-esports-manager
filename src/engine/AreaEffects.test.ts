import { describe, expect, it } from 'vitest';
import { AGENTS_BY_ID, MAPS_BY_ID, TEAMS_BY_ID } from '../data';
import type { CollisionPolygon, LivePlayerState, TacticalMapData, TeamSide } from '../types';
import { nearbyHazards, objectiveCovered } from './AreaEffects';
import { distance, isSegmentWalkable } from './Navigation';
import { createSeededRng } from './SeededRng';
import { FIXED_DT, MatchSimulator } from './SimulationLoop';
import { TacticalAI } from './TacticalAI';
import { UtilitySystem } from './UtilitySystem';

const open: TacticalMapData = { ...MAPS_BY_ID.abyss, walkableGrid: undefined, collisionPolygons: [] };
const at = { x: 500, y: 500 };

function wall(x: number, y: number, w: number, h: number): CollisionPolygon {
  return { id: x + ':' + y, label: 'wall', kind: 'wall', blocksSight: true, blocksVision: true,
    blocksBullets: true, blocksMovement: true, points: [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }] };
}
function player(id: string, side: TeamSide, agentId = 'jett'): LivePlayerState {
  return { playerId: id, teamSide: side, handle: id, alive: true, agentId, kills: 0, deaths: 0, assists: 0,
    hp: 100, armor: 0, weaponId: 'classic', credits: 0, microCommand: 'AUTO', facingRad: 0,
    position: { ...at }, hasSpike: false, ultPoints: 0, maxUltPoints: 8 };
}

function scene(agent: string, count = 3, side: TeamSide = 'B', map = open) {
  const caster = player('owner', side === 'B' ? 'A' : 'B', agent);
  caster.position.x -= 120;
  const squad = Array.from({ length: count }, (_, i) => player('runner' + i, side));
  const players = [caster, ...squad];
  const ai = new TacticalAI();
  ai.initRound({ map, players, rosterById: {}, roundNumber: 8, attackingSide: 'A', rng: createSeededRng(991) });
  const util = new UtilitySystem();
  const ab = AGENTS_BY_ID[agent]!.abilities.find(a => a.utilityType === 'molly')!;
  const cast = (center = at, delaySec?: number) => {
    caster.utilityCharges = { [ab.slot]: 1 };
    expect(util.queueAbilityCast({ caster, slot: ab.slot, targetPos: center, delaySec })).toBe(true);
    return util.pendingCasts.at(-1)!;
  };
  const move = (tick: number) => ai.step({
    players, utilities: util, dt: FIXED_DT, map, roundTimeSec: 13 + tick * FIXED_DT, phaseTimeRemainingSec: 85,
    attackingSide: 'A', tacticalMarkers: [], spikeSite: null, spikePosition: null, spikePlanted: false, spikeTimerSec: 45,
  });
  return { caster, players, squad, util, cast, move, tick: (dt: number) => util.tick(dt, map, players) };
}

describe('Phase 3 · 有预警、按实际暴露量结算的范围技能', () => {
  it.each([['raze', 84, 0.48], ['sova', 68, 0.35]] as const)('%s 单次落点伤害、同心衰减、无后续假火池', (agent, max, wait) => {
    const { cast, tick, squad, caster, util } = scene(agent, 5);
    const { radius, totalDelaySec } = cast(at, 0.01);
    expect(totalDelaySec).toBe(wait);
    squad[1]!.position.x += radius / 2;
    squad[2]!.position.x += radius * 0.99;
    squad[3]!.position.x += radius;
    tick(wait - 0.01);
    expect(squad.every(p => p.hp === 100)).toBe(true);
    tick(0.01);
    const damage = squad.map(p => 100 - p.hp);
    expect(damage[0]).toBe(max);
    expect(damage[1]).toBeGreaterThan(damage[2]!);
    expect(damage[1]).toBeLessThan(max);
    expect(damage[2]).toBeGreaterThan(0);
    expect(damage[3]).toBe(0);
    expect(damage[4]).toBe(max);
    expect(caster.damageDealt).toBeCloseTo(damage.reduce((a, b) => a + b));
    expect(util.activeUtilities.some(u => u.utilityType === 'molly')).toBe(false);
    for (let i = 0; i < 60; i++) tick(0.1);
    expect(squad.map(p => 100 - p.hp)).toEqual(damage);
    expect(squad.every(p => p.hp > 0)).toBe(true);
  });

  it('过量伤害不虚增 ACS，不覆盖首个致命来源，也不误伤队友', () => {
    const { cast, tick, squad, caster, util } = scene('sova', 1);
    const low = squad[0]!;
    caster.position = { ...at };
    low.armor = 10;
    low.hp = 5;
    const first = cast();
    cast();
    tick(0.5);
    expect([low.hp, low.armor, caster.hp, caster.damageDealt]).toEqual([0, 0, 100, 15]);
    expect(util.lastUtilityDamageByVictim.get(low.playerId)?.utilityId).toBe(first.id);
  });

  it('已部署持续区可即时触发，重投必须预警；爆炸类与火池不会被零延时绕过', () => {
    for (const agent of ['killjoy', 'viper']) {
      const { cast, tick, squad } = scene(agent, 1);
      expect(cast(at, 0).totalDelaySec).toBe(0);
      tick(FIXED_DT);
      expect(squad[0]!.hp).toBeCloseTo(100 - 38 * FIXED_DT);
      expect(cast().totalDelaySec).toBeGreaterThan(0);
    }
    for (const agent of ['raze', 'sova', 'brimstone']) {
      expect(scene(agent, 1).cast(at, 0).totalDelaySec).toBeGreaterThan(0);
    }
  });

  it('持续区仅结算真实暴露时间，分帧等价，边缘低伤；碎片四次脉冲有上限', () => {
    const exposure = (steps: number[]) => {
      const { cast, tick, squad } = scene('brimstone', 2);
      squad[1]!.position.y += cast().radius * .75;
      for (const step of steps) tick(step);
      return squad.map(p => 100 - p.hp);
    };
    const [center, edge] = exposure([1.45]);
    expect(center).toBeCloseTo(32);
    expect(edge).toBeGreaterThan(0);
    expect(edge).toBeLessThan(center!);
    const fine = exposure(Array(87).fill(FIXED_DT));
    expect(fine[0]).toBeCloseTo(center!);
    expect(fine[1]).toBeCloseTo(edge!);
    const { cast, tick, squad } = scene('kayo', 1);
    cast();
    tick(.51);
    expect(squad[0]!.hp).toBe(77);
    tick(5);
    expect(squad[0]!.hp).toBe(8);
  });

  it.each(['raze', 'sova', 'brimstone'])('%s 双方都立即分散，出持续区后不反复送回去', agent => {
    for (const side of ['A', 'B'] as const) {
      const { cast, move, squad, tick } = scene(agent, 5, side);
      const hazard = cast();
      move(0);
      expect(squad.every(p => distance(at, p.position) > 0 && p.intentLabel?.includes('落点'))).toBe(true);
      const frames = Math.ceil(hazard.totalDelaySec / FIXED_DT);
      for (let f = 1; f < frames; f++) { tick(FIXED_DT); move(f); }
      for (const p of squad) {
        expect(distance(p.position, at)).toBeGreaterThan(hazard.radius * .45);
        for (const q of squad) if (p !== q) expect(distance(p.position, q.position)).toBeGreaterThan(12);
      }
      tick(FIXED_DT);
      expect(squad.every(p => p.hp > 50)).toBe(true);
      if (agent === 'brimstone') {
        for (let f = frames; f < 100; f++) { move(f); tick(FIXED_DT); }
        expect(squad.every(p => distance(p.position, at) > hazard.radius && p.hp > 90)).toBe(true);
      }
    }
  });

  it('烟内可听近处落点，隔实体墙不透视也不穿墙扣血；超前命令不泄露未落地预警', () => {
    const map = { ...open, collisionPolygons: [wall(508, 410, 10, 180)] };
    const { squad, util, cast, tick } = scene('sova', 2, 'B', map);
    squad[1]!.position.x += 25;
    const shot = cast(at, 1.5);
    expect(nearbyHazards(squad[0]!, map, util)).toHaveLength(0);
    tick(1.2);
    util.activeUtilities.push({ id: 'smoke', ownerPlayerId: 'owner', agentId: 'omen', utilityType: 'smoke',
      position: at, radius: 20, totalSec: 4, remainingSec: 4 });
    expect(nearbyHazards(squad[0]!, map, util)[0]?.id).toBe(shot.id);
    expect(nearbyHazards(squad[1]!, map, util)).toHaveLength(0);
    tick(0.31);
    expect(squad.map(p => p.hp)).toEqual([32, 100]);
  });

  it('窄通道遇两个重叠落点，不穿墙、不奔向另一处中心，也不无视教练手动定点', () => {
    const map = { ...open, collisionPolygons: [wall(400, 482, 200, 10), wall(400, 508, 200, 10)] };
    const { cast, tick, move, squad } = scene('brimstone', 2, 'B', map);
    const [runner, manual] = [squad[0]!, squad[1]!];
    manual.microCommand = 'HOLD_ANGLE';
    const one = cast();
    const two = cast({ x: 523, y: 500 });
    for (let i = 0; i < 64; i++) {
      const before = { ...runner.position };
      move(i);
      expect(isSegmentWalkable(map, before, runner.position, 1)).toBe(true);
      expect(distance(runner.position, before)).toBeLessThan(2);
      tick(FIXED_DT);
    }
    expect(runner.position.x).toBeLessThan(at.x - one.radius);
    expect(distance(runner.position, two.targetPos)).toBeGreaterThan(two.radius);
    expect(manual.position).toEqual(at);
    expect(manual.hp).toBeLessThan(runner.hp);
  });

  it('看见真实抱团只消耗一次，预警期间五名 AI 首帧散开，隔墙或单人不触发', () => {
    const fight = (count: number, map = open) => {
      const { caster, squad, move, util } = scene('sova', count, 'B', map);
      caster.utilityCharges = { Q: 2 };
      move(0);
      return { caster, squad, util };
    };
    const { caster, squad, util } = fight(5);
    expect(util.pendingCasts.filter(c => c.abilityId === 'sova-shockbolt')).toHaveLength(1);
    expect(caster.utilityCharges?.Q).toBe(1);
    expect(squad.every(p => distance(p.position, at) > 0 && p.intentLabel?.includes('雷击箭'))).toBe(true);
    expect(fight(1).caster.utilityCharges?.Q).toBe(2);
    expect(fight(2).caster.utilityCharges?.Q).toBe(1);
    expect(fight(5, { ...open, collisionPolygons: [wall(445, 410, 10, 180)] }).caster.utilityCharges?.Q).toBe(2);
  });

  it('猎枭回防只在看到争夺信息后放一箭，不把 Q 当闪光逐帧连发', () => {
    const def = player('defender', 'B', 'sova');
    const ai = new TacticalAI(), utilities = new UtilitySystem();
    const zone = open.siteZones.find(z => z.site === 'A')!;
    def.position = { ...zone.plantPoint, x: zone.plantPoint.x + 62 };
    def.utilityCharges = { Q: 2 };
    ai.initRound({ map: open, players: [def], rosterById: {}, attackingSide: 'A', roundNumber: 8, rng: createSeededRng(44) });
    const step = (t: number) => ai.step({ dt: FIXED_DT, roundTimeSec: t, phaseTimeRemainingSec: 30, map: open,
      utilities, tacticalMarkers: [], players: [def], attackingSide: 'A', spikePlanted: true,
      spikePosition: zone.plantPoint, spikeSite: 'A', spikeTimerSec: 35 });
    step(30);
    expect(utilities.pendingCasts).toHaveLength(0);
    ai.recordKnownEnemy('B', 'enemy', zone.center, 30);
    for (let i = 1; i < 10; i++) step(30 + i * FIXED_DT);
    expect(utilities.pendingCasts).toHaveLength(1);
    expect(utilities.pendingCasts[0]).toMatchObject({ abilityId: 'sova-shockbolt', label: '雷击箭' });
    expect(def.utilityCharges.Q).toBe(1);
  });

  it('半拆后遇落点立即脱离，进度仅保留 50%，不会移动拆包', () => {
    const def = player('defender', 'B'), caster = player('owner', 'A', 'raze');
    const ai = new TacticalAI(), utilities = new UtilitySystem();
    const spike = open.siteZones.find(z => z.site === 'A')!.plantPoint;
    def.position = { ...spike };
    ai.initRound({ map: open, players: [def], rosterById: {}, attackingSide: 'A', roundNumber: 8, rng: createSeededRng(44) });
    const step = (frame: number) => ai.step({ dt: FIXED_DT, roundTimeSec: 20 + frame * FIXED_DT, phaseTimeRemainingSec: 30,
      map: open, utilities, tacticalMarkers: [], players: [def], attackingSide: 'A', spikePlanted: true,
      spikePosition: spike, spikeSite: 'A', spikeTimerSec: 35 - frame * FIXED_DT });
    const state = () => ai.getSnapshotState(true, 'A', spike);
    for (let i = 0; i < 235; i++) step(i);
    expect(state().defuseProgress).toBeGreaterThan(.5);
    caster.utilityCharges = { E: 1 };
    utilities.queueAbilityCast({ caster, slot: 'E', targetPos: spike });
    step(235);
    expect(distance(spike, def.position)).toBeGreaterThan(0);
    expect(state()).toMatchObject({ defuseProgress: .5, defusingPlayerId: null, spikeHalfDefused: true });
  });

  it('己方控场道具覆盖时延后拉出，敌方、圈外和已消散时不误判', () => {
    const { caster, squad, util, cast, tick } = scene('sova', 1);
    cast();
    expect(objectiveCovered(util, caster, at)).toBe(true);
    expect(objectiveCovered(util, squad[0]!, at)).toBe(false);
    expect(objectiveCovered(util, caster, { x: 100, y: 100 })).toBe(false);
    tick(.35);
    expect(objectiveCovered(util, caster, at)).toBe(true);
    tick(.33);
    expect(objectiveCovered(util, caster, at)).toBe(false);
  });

  it('正式直播快照包含 2D/2.5D 和回放共用的逐帧预警，落地后移除', () => {
    const sim = new MatchSimulator({ matchId: 'warn', seed: 72, teamA: TEAMS_BY_ID.xlg!, teamB: TEAMS_BY_ID.edg!,
      bestOf: 3, mapOrder: ['abyss', 'bind', 'lotus'] });
    sim.skipBuyPhase();
    const live = sim as unknown as { utilitySystem: UtilitySystem; players: LivePlayerState[] };
    const p = live.players[0]!;
    p.agentId = 'sova';
    p.utilityCharges = { Q: 1 };
    live.utilitySystem.queueAbilityCast({ caster: p, targetPos: p.position, slot: 'Q' });
    const warning = () => sim.getSnapshot().presentation?.warnings.find(w => w.abilityId === 'sova-shockbolt');
    expect(warning()?.totalSec).toBe(.35);
    for (let i = 0; i < 12; i++) sim.stepFixedTick();
    expect(warning()?.remainingSec).toBeCloseTo(.15);
    for (let i = 0; i < 12; i++) sim.stepFixedTick();
    expect(warning()).toBeUndefined();
  });
});
