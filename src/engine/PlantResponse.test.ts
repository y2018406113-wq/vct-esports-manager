import { describe, expect, it } from 'vitest';
import { MAPS_BY_ID } from '../data';
import type { LivePlayerState, Point2D, TacticalMapData, TeamSide } from '../types';
import { blendPose } from './BroadcastPresentation';
import { checkLineOfSight, distance, isSegmentWalkable } from './Navigation';
import { respondToPlant } from './PlantResponse';
import { FIXED_DT } from './SimulationLoop';
import { BASE_MOVE_SPEED, PLANT_DURATION_SEC, TacticalAI } from './TacticalAI';
import { UtilitySystem } from './UtilitySystem';

const haven = MAPS_BY_ID.haven;
const anchor = haven.siteZones.find(s => s.site === 'A')!.plantPoint;
const offset = (x: number, y = 0) => ({ x: anchor.x + x, y: anchor.y + y });
function player(id: string, side: TeamSide, position: Point2D): LivePlayerState {
  return { playerId: id, handle: id, teamSide: side, alive: true, position,
    hp: 100, armor: 50, credits: 0, kills: 0, deaths: 0, assists: 0, weaponId: 'vandal',
    hasSpike: side === 'A', agentId: side === 'A' ? 'jett' : 'brimstone', ultPoints: 0,
    maxUltPoints: 8, facingRad: 0, microCommand: 'AUTO', utilityCharges: { C: 0, Q: 0, E: 0 } };
}

function scenario(cover: number, gap = 80) {
  const guard = player('guard', 'B', offset(-gap));
  const carrier = player('carrier', 'A', offset(5));
  const players = [carrier, guard];
  const map: TacticalMapData = { ...haven, walkableGrid: undefined,
    siteZones: haven.siteZones.map(s => ({ ...s,
      defenseHoldPositions: [{ position: guard.position, watch: anchor }] })),
    collisionPolygons: cover ? [{ id: 'corner', label: 'wall', kind: 'box',
      blocksSight: true, blocksVision: true, blocksBullets: true,
      points: [offset(-25, -cover), offset(-22, -cover), offset(-22, cover), offset(-25, cover)] }] : [] };
  const ai = new TacticalAI(), utilities = new UtilitySystem();
  const plan = ai.initRound({ map, players, rosterById: {}, attackingSide: 'A', roundNumber: 8, rng: () => 0,
    overrideTargets: { targetSite: 'A', secondarySite: 'B', defaultDurationSec: 12 } });
  plan.executeStartSec = 20;
  plan.executeEntryLaunched = true;
  plan.defenderAssignedSites.set(guard.playerId, 'A');
  let tick = 0;
  const step = () => {
    const time = ++tick * FIXED_DT;
    const result = ai.step({ map, players, attackingSide: 'A', utilities, dt: FIXED_DT,
      roundTimeSec: 30 + time, phaseTimeRemainingSec: 70 - time, spikePlanted: false, spikeTimerSec: 0,
      spikePosition: null, spikeSite: null, tacticalMarkers: [] });
    utilities.tick(FIXED_DT, map, players);
    return result;
  };
  const smoke = () => utilities.activeUtilities.push({ id: 'fog', utilityType: 'smoke', agentId: 'omen',
    ownerPlayerId: 'carrier', position: anchor, radius: 28, remainingSec: 8, totalSec: 8 });
  return { guard, carrier, map, ai, utilities, step, smoke };
}

describe('抢下包 Timing', () => {
  it('读条有反应时间；烟里只能对准公开点位，消耗一次真实技能且迫使对方避让', () => {
    const { ai, guard, carrier, smoke, utilities, step } = scenario(0);
    smoke();
    guard.utilityCharges!.Q = 1;
    const start = carrier.position;
    for (let i = 0; i < 12; i++) step();
    expect(ai.isPlayerBusyWithSpike('carrier')).toBe(true);
    expect(guard.utilityCharges!.Q).toBe(1);
    const messages = [];
    for (let i = 0; i < 10; i++) messages.push(...step().commentaryMessages);
    expect(messages.filter(m => m.text.includes('听到下包'))).toHaveLength(1);
    expect(guard.utilityCharges!.Q).toBe(0);
    expect(utilities.pendingCasts.find(c => c.ownerPlayerId === 'guard')?.targetPos).toEqual(anchor);
    expect(start).not.toEqual(anchor);
    expect(ai.isPlayerBusyWithSpike('carrier')).toBe(false);
    expect(distance(start, carrier.position)).toBeGreaterThan(0);
    expect(ai.getSnapshotState(false, null, null).plantingProgress).toBe(0);
  });

  it('近点沿合法侧身路线离开掩体，看见后停步，不穿墙、不瞬移、不重复播报', () => {
    const { ai, guard, carrier, step, map } = scenario(6, 65);
    expect(checkLineOfSight(map, guard.position, carrier.position)).toBe('wall');
    const start = guard.position;
    let reports = 0;
    for (let i = 0; i < 90; i++) {
      const before = guard.position;
      reports += step().commentaryMessages.filter(m => m.text.includes('听到下包')).length;
      expect(isSegmentWalkable(map, before, guard.position, 1)).toBe(true);
      expect(distance(before, guard.position)).toBeLessThanOrEqual(1.81);
    }
    expect(reports).toBe(1);
    expect(distance(start, guard.position)).toBeGreaterThan(8);
    expect(checkLineOfSight(map, guard.position, carrier.position)).toBe('clear');
    expect(ai.isPlayerBusyWithSpike('carrier')).toBe(false);
  });

  it('不足 45 单位但隔实墙且无合法角度，不能凭距离干扰四秒读条或隔墙放技能', () => {
    const { guard, step } = scenario(90, 36);
    guard.utilityCharges!.Q = 1;
    let landed;
    for (let i = 0; i <= PLANT_DURATION_SEC / FIXED_DT; i++) {
      landed = step().spikePlantedNow;
      if (landed) break;
    }
    expect(landed?.site).toBe('A');
    expect(guard.utilityCharges!.Q).toBe(1);
  });

  it('烟外未见人的近卫不能隔烟打断；烟散后读条受阻，再装从零开始', () => {
    const { ai, guard, carrier, step, smoke, utilities, map } = scenario(0, 36);
    smoke();
    expect(checkLineOfSight(map, guard.position, carrier.position, utilities.activeUtilities)).toBe('smoke');
    for (let i = 0; i < 45; i++) step();
    expect(ai.getSnapshotState(false, null, null).plantingProgress).toBeCloseTo(0.75 / PLANT_DURATION_SEC);
    utilities.activeUtilities.length = 0;
    step();
    expect(ai.isPlayerBusyWithSpike('carrier')).toBe(false);
    smoke();
    step();
    expect(ai.getSnapshotState(false, null, null).plantingProgress).toBeCloseTo(FIXED_DT / PLANT_DURATION_SEC, 6);
  });

  it.each(['far', 'manual', 'flash', 'cancel'])('远点、手动指令、致盲、取消下包时不抢断：%s', mode => {
    const { guard, carrier, step, smoke } = scenario(0, mode === 'far' ? 280 : 80);
    smoke();
    guard.utilityCharges!.Q = 1;
    if (mode === 'manual') guard.microCommand = 'HOLD_ANGLE';
    if (mode === 'flash') guard.blindTimer = 1;
    for (let i = 0; i < 30; i++) {
      if (i === 10 && mode === 'cancel') carrier.microCommand = 'FALL_BACK';
      expect(step().commentaryMessages.some(m => m.text.includes('听到下包'))).toBe(false);
    }
    expect(guard.utilityCharges!.Q).toBe(1);
  });

  it('同一声源只选一名可响应队员；来不及落点则不浪费技能', () => {
    const { map, guard, utilities, smoke } = scenario(0);
    smoke();
    const other = player('other', 'B', offset(-130));
    other.utilityCharges!.Q = guard.utilityCharges!.Q = 1;
    const choose = (left: number) => respondToPlant(map, anchor, [other, guard], utilities, () => true,
      left, BASE_MOVE_SPEED);
    expect(choose(2)?.actor).toBe(guard);
    expect(choose(0.1)).toBeUndefined();
    guard.position = offset(-24);
    expect(choose(2)?.cast).toBeUndefined();
  });

  it('观察层出掩体缓起、到点缓停、连续转点匀速；转身走短弧且不改裁判状态', () => {
    const from = Object.freeze({ ...player('p', 'B', offset(-8)), holdingAngle: true });
    const to = Object.freeze({ ...from, position: anchor, holdingAngle: false, facingRad: Math.PI / 2 });
    expect(blendPose(from, to, 0.5).position).toEqual(offset(-5));
    expect(blendPose(to, from, 0.5).position).toEqual(offset(-5));
    expect(blendPose({ ...from, holdingAngle: false }, to, 0.5).position).toEqual(offset(-4));
    expect(blendPose(from, to, 0.25).facingRad).toBeLessThan(Math.PI / 8);
    expect(blendPose(from, to, 1).position).toEqual(anchor);
    expect(from.position).toEqual(offset(-8));
  });
});
