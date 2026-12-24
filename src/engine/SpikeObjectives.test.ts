import { describe, expect, it } from 'vitest';
import { MAPS_BY_ID } from '../data';
import type { LivePlayerState, Point2D, TacticalMapData, TeamSide } from '../types';
import { checkLineOfSight, distance } from './Navigation';
import { FIXED_DT } from './SimulationLoop';
import { TacticalAI } from './TacticalAI';
import { UtilitySystem } from './UtilitySystem';

const haven = MAPS_BY_ID.haven;
const siteA = haven.siteZones.find(s => s.site === 'A')!;
const siteB = haven.siteZones.find(s => s.site === 'B')!;
function actor(id: string, teamSide: TeamSide, position: Point2D): LivePlayerState {
  return { playerId: id, handle: id, teamSide, alive: true, position: { ...position },
    hp: 100, armor: 50, credits: 0, kills: 0, deaths: 0, assists: 0, weaponId: 'vandal', hasSpike: false,
    agentId: 'jett', ultPoints: 0, maxUltPoints: 8, facingRad: 0, microCommand: 'AUTO',
    utilityCharges: { C: 0, Q: 0, E: 0 } };
}

function frameSetup(players: LivePlayerState[], map = haven) {
  const ai = new TacticalAI(), utilities = new UtilitySystem();
  const plan = ai.initRound({ map, players, rosterById: {}, attackingSide: 'A', roundNumber: 8, rng: () => 0,
    overrideTargets: { targetSite: 'A', secondarySite: 'B', defaultDurationSec: 12 } });
  const step = (at: number, remaining: number, planted: Point2D | null = null) => ai.step({
    map, players, attackingSide: 'A', utilities, dt: FIXED_DT, roundTimeSec: at,
    phaseTimeRemainingSec: remaining, spikePlanted: planted !== null, spikeTimerSec: planted ? remaining : 0,
    spikePosition: planted, spikeSite: planted ? 'A' : null, tacticalMarkers: [],
  });
  return { ai, utilities, plan, step };
}

const spike = { x: 500, y: 500 };
const wallMap: TacticalMapData = { ...haven, walkableGrid: undefined, collisionPolygons: [{
  id: 'spike-wall-fixture', label: 'box', kind: 'box', blocksSight: true, blocksVision: true, blocksBullets: true,
  points: [{ x: 494, y: 455 }, { x: 498, y: 455 }, { x: 498, y: 545 }, { x: 494, y: 545 }],
}] };

describe('爆能器实现的残局优先级', () => {
  it('持包人在安全的 B 点时，不为了原定 A 点放弃可完成的下包', () => {
    const carrier = actor('c', 'A', siteB.plantPoint);
    const guard = actor('g', 'B', haven.defenderSpawn);
    const { step, ai } = frameSetup([carrier, guard]);
    carrier.hasSpike = true;
    let planted;
    for (let t = 0; t <= 240 && !planted; t++) {
      const result = step(88 + t * FIXED_DT, 12 - t * FIXED_DT);
      if (t === 0) expect(ai.isPlayerBusyWithSpike('c')).toBe(true);
      planted = result.spikePlantedNow;
    }
    expect(planted?.site).toBe('B');
  });

  it('已经开始的有效下包不会被普通转点重置，且安装者停在原位', () => {
    const carrier = actor('c', 'A', siteA.plantPoint);
    const guard = actor('g', 'B', haven.defenderSpawn);
    const { plan, ai, step } = frameSetup([carrier, guard]);
    carrier.hasSpike = true;
    plan.executeStartSec = 4;
    for (let t = 0; t < 60; t++) step(88 + t * FIXED_DT, 12 - t * FIXED_DT);
    expect(ai.isPlayerBusyWithSpike('c')).toBe(true);
    plan.targetSite = 'B';
    expect(ai.getSnapshotState(false, null, null).plantingProgress).toBeCloseTo(0.25);
    let landed;
    for (let t = 60; t <= 240 && !landed; t++) landed = step(88 + t * FIXED_DT, 12 - t * FIXED_DT).spikePlantedNow;
    expect(landed?.site).toBe('A');
    expect(distance(carrier.position, siteA.plantPoint)).toBeCloseTo(0, 8);
  });

  it('掉包不会隔墙拾取，选择实走可达且近的存活队员', () => {
    const original = actor('dead', 'A', spike);
    const blocked = actor('wall', 'A', { x: 490, y: 500 });
    const open = actor('open', 'A', { x: 527, y: 500 });
    const guard = actor('g', 'B', { x: 900, y: 900 });
    const { step } = frameSetup([original, blocked, open, guard], wallMap);
    blocked.hasSpike = open.hasSpike = false;
    original.hasSpike = true; original.alive = false;
    expect(checkLineOfSight(wallMap, blocked.position, spike)).toBe('wall');
    step(80, 20);
    expect(blocked.hasSpike).toBe(false);
    expect(open.hasSpike).toBe(true);
  });

  it('安全的掉包在拾取范围外时，先走到包边拾起再执行战术', () => {
    const original = actor('dead', 'A', spike);
    const open = actor('open', 'A', { x: 558, y: 500 });
    const guard = actor('g', 'B', { x: 900, y: 900 });
    const { step } = frameSetup([original, open, guard], wallMap);
    open.hasSpike = false;
    original.hasSpike = true; original.alive = false;
    step(80, 20);
    expect(open.intentLabel).toContain('拾取掉落爆能器');
    for (let t = 1; t < 50 && !open.hasSpike; t++) step(80 + t * FIXED_DT, 20 - t * FIXED_DT);
    expect(open.hasSpike).toBe(true);
    expect(distance(open.position, spike)).toBeLessThanOrEqual(28);
  });

  it('时间不足时不会把满拆冒充半拆，也不会把隔墙直线距离当路线', () => {
    const dead = actor('dead', 'A', { x: 900, y: 900 });
    const def = actor('d', 'B', { x: 490, y: 500 });
    const { step } = frameSetup([dead, def], wallMap);
    dead.alive = false;
    let done;
    for (let t = 0; t < 3 * 60 && !done; t++) done = step(60 + t * FIXED_DT, 3 - t * FIXED_DT, spike).spikeDefusedNow;
    expect(done).toBeUndefined();
    expect(def.ultPoints).toBe(0);
  });

  it('最后一名进攻方倒下后，选能及时走到包边的人，而不是隔墙更近的人', () => {
    const dead = actor('dead', 'A', { x: 900, y: 900 });
    const blocked = actor('wall', 'B', { x: 490, y: 500 });
    const open = actor('open', 'B', { x: 542, y: 500 });
    const { step, ai } = frameSetup([dead, blocked, open], wallMap);
    dead.alive = false;
    let done;
    for (let t = 0; t < 8 * 60 && !done; t++) done = step(60 + t * FIXED_DT, 8 - t * FIXED_DT, spike).spikeDefusedNow;
    expect(done?.defuserId).toBe('open');
    expect(ai.getSnapshotState(true, 'A', spike).defuseProgress).toBe(1);
  });
});

describe('safe site objective priority', () => {
  it('plants early on the cleared alternate site and escorts rather than continuing the old A plan', () => {
    const carrier = actor('carrier', 'A', siteB.plantPoint);
    const escort = actor('escort', 'A', siteB.defaultPostPlantPositions[0]!);
    const guard = actor('guard', 'B', haven.defenderSpawn);
    const {step, ai} = frameSetup([carrier, escort, guard]);
    carrier.hasSpike = true;
    let landed;
    for (let t=0; t<=245 && !landed; t++) {
      landed = step(15 + t*FIXED_DT, 85 - t*FIXED_DT).spikePlantedNow;
      if (t===0) {
        expect(ai.isPlayerBusyWithSpike(carrier.playerId)).toBe(true);
        expect(escort.intentLabel).toContain('掩护下包');
      }
    }
    expect(landed?.site).toBe('B');
    expect(distance(carrier.position,siteB.plantPoint)).toBeLessThan(8);
  });

  it('does not let a near visible defender cancel survival decisions just for an already clear objective', () => {
    const carrier = actor('carrier', 'A', siteA.plantPoint);
    const guard = actor('guard', 'B', haven.defenderSpawn);
    const {step, ai} = frameSetup([carrier, guard]);
    carrier.hasSpike = true;
    step(15,85);
    expect(ai.isPlayerBusyWithSpike(carrier.playerId)).toBe(true);
    guard.position = {...carrier.position};
    const next=step(15+FIXED_DT,85-FIXED_DT);
    expect(next.spikePlantedNow).toBeUndefined();
    expect(ai.isPlayerBusyWithSpike(carrier.playerId)).toBe(false);
  });
});
