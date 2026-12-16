import { describe, expect, it } from 'vitest';
import { MAPS_BY_ID, TEAMS_BY_ID } from '../data';
import type { LivePlayerState, Player, Point2D, TacticalMapData, TeamSide } from '../types';
import { CombatResolver, type CombatStepContext } from './CombatResolver';
import { checkLineOfSight, distance, isSegmentWalkable } from './Navigation';
import { offAngleHold } from './OffAngle';
import { FIXED_DT } from './SimulationLoop';
import { TacticalAI } from './TacticalAI';
import { UtilitySystem } from './UtilitySystem';

const pos = (x: number, y = 530) => ({ x, y });
const anchor = pos(400), watch = pos(630);
const box = (id: string, x: number, y: number, w: number, h: number) => ({
  id, label: id, kind: 'box' as const, blocksSight: true, blocksVision: true, blocksBullets: true,
  points: [pos(x,y), pos(x+w,y), pos(x+w,y+h), pos(x,y+h)],
});
const haven = MAPS_BY_ID.haven;
const map: TacticalMapData = { ...haven, walkableGrid: undefined,
  siteZones: haven.siteZones.map(s => ({ ...s, defenseHoldPositions: [{ position: anchor, watch }] })),
  collisionPolygons: [box('cover', 370, 576, 60, 11)],
};
function player(id: string, side: TeamSide, position: Point2D, agentId: string): LivePlayerState {
  return { playerId: id, handle: id, teamSide: side, alive: true, position, hp: 100, armor: 0, credits: 0,
    kills: 0, deaths: 0, assists: 0, weaponId: 'vandal', hasSpike: false, agentId, ultPoints: 0,
    maxUltPoints: 8, facingRad: 0, microCommand: 'AUTO', utilityCharges: { C: 0, Q: 0, E: 0 } };
}

function scenario(eligible = true) {
  const guard = player('guard', 'B', anchor, 'cypher');
  const front = player('front', 'A', pos(840,740), 'sova');
  const rear = player('rear', 'A', pos(840,790), 'omen');
  const rosterById: Record<string, Player> = { guard: { ...TEAMS_BY_ID.xlg!.roster[0]!,
    id: 'guard', traits: eligible ? ['lurker'] : ['refrag_specialist'] } };
  const players = [front, rear, guard], ai = new TacticalAI(), utilities = new UtilitySystem();
  const init = () => ai.initRound({ map, players, rosterById, attackingSide: 'A', roundNumber: 4,
    callSeed: 'off-angle-fixture-3', rng: () => 0,
    overrideTargets: { targetSite: 'A', secondarySite: 'B', defaultDurationSec: 70 } });
  init();
  let now = 1, ticks = 0;
  const next = () => { now = 1 + ++ticks * FIXED_DT; return now; };
  const tactical = () => {
    ai.step({ map, players, attackingSide: 'A', utilities, dt: FIXED_DT,
      roundTimeSec: next(), phaseTimeRemainingSec: 85, spikePlanted: false, spikeTimerSec: 0,
      spikePosition: null, spikeSite: null, tacticalMarkers: [] });
  };
  for (let i = 0; i < 90 && !ai.offAngles.ready(guard.playerId); i++) {
    const from = guard.position;
    tactical();
    expect(isSegmentWalkable(map, from, guard.position, 1)).toBe(true);
    expect(distance(from, guard.position)).toBeLessThanOrEqual(1.81);
  }
  const spot = { ...guard.position };
  front.position = pos(spot.x + 128, spot.y);
  front.facingRad = 0;
  rear.position = pos(spot.x - 145, spot.y);
  rear.facingRad = Math.PI;
  const combat = new CombatResolver();
  const ctx: CombatStepContext = {
    map, players, rosterById, activeUtilities: utilities.activeUtilities, offAngles: ai.offAngles,
    droppedWeapons: [], roundNumber: 4, roundTimeSec: now, firstBloodTaken: false,
    rng: () => 0, isPlayerMoving: (id) => ai.isPlayerMoving(id),
    isPlayerPlantingOrDefusing: () => false,
    attackingSide: 'A',
  };
  const shoot = () => {
    ctx.roundTimeSec = next();
    return combat.step(FIXED_DT, ctx, (side,id,point) => ai.recordKnownEnemy(side, id, point, now));
  };
  const jumpTo = (second: number) => { ticks = Math.round((second - 1) / FIXED_DT) - 1; };
  return { ai, guard, front, rear, ctx, spot, players, utilities, init, tactical, shoot, jumpTo };
}

describe('非常规点位与开火纪律', () => {
  it('keeps an uncleared defensive off-angle for a late opening contact', () => {
    const { ai, guard, front, rear, jumpTo, tactical } = scenario();
    front.position = pos(840, 740);
    rear.position = pos(840, 790);
    expect(ai.offAngles.ready(guard.playerId)).toBe(true);
    jumpTo(13);
    tactical();
    expect(ai.offAngles.ready(guard.playerId)).toBe(true);
  });
  it('路线必须离开原枪线、可走且贴实体掩体；没有掩体不消费机会', () => {
    const hold = offAngleHold(map, { position: anchor, watch }, 1)!;
    expect(hold.position).not.toEqual(anchor);
    expect(isSegmentWalkable(map, anchor, hold.position, 3)).toBe(true);
    expect(checkLineOfSight(map, hold.position, watch)).toBe('clear');
    expect(offAngleHold({ ...map, collisionPolygons: [] }, { position: anchor, watch }, 1)).toBeUndefined();
    const disabled = scenario(false);
    expect(disabled.ai.offAngles.stats.attempts).toBe(0);
    expect(disabled.guard.intentLabel).not.toContain('非常规点位');
  });

  it('真实移动入位，前排本可开枪但没扣扳机，后排无视野清角时由原战斗系统连杀', () => {
    const { ai, guard, front, rear, spot, shoot } = scenario();
    expect(guard.intentLabel).toContain('非常规点位');
    expect(distance(spot, anchor)).toBeGreaterThan(25);
    expect(ai.offAngles.stats).toMatchObject({ attempts: 1, setups: 1, passes: 0 });
    for (let i = 0; i < 40 && !ai.offAngles.stats.passes; i++) expect(shoot().shots).toHaveLength(0);
    expect(ai.offAngles.stats).toMatchObject({ passes: 1, shots: 0, hits: 0, kills: 0 });
    expect(front.hp).toBe(100);
    // First contact continues round the corner. The physical wall hides the next shot from him.
    front.position = pos(spot.x + 15, spot.y + 102);
    expect(checkLineOfSight(map, spot, front.position)).toBe('wall');
    rear.position = pos(spot.x + 101, spot.y + 12);
    rear.facingRad = 0;
    const victims: string[] = [];
    let firstKillAt = -1;
    for (let i = 0; i < 110 && victims.length < 2; i++) {
      if (firstKillAt >= 0 && i - firstKillAt === 40) {
        front.position = pos(spot.x + 128, spot.y);
        front.facingRad = 0;
      }
      const frame = shoot();
      for (const k of frame.kills) {
        expect(k.event.killerId).toBe('guard');
        victims.push(k.event.victimId);
        if (victims.length === 1) firstKillAt = i;
        expect(frame.shots.some(shot => shot.hit && shot.shooterId === 'guard')).toBe(true);
      }
    }
    expect(victims).toEqual(['rear', 'front']);
    expect(guard.credits).toBe(400);
    expect(ai.offAngles.stats).toMatchObject({ shots: 2, hits: 2, kills: 2, multiKills: 1 });
    expect(ai.offAngles.drain()?.map(e => e.text)).toEqual(expect.arrayContaining([
      'guard · 暂不扣扳机，放过第一身位',
      'guard · 非常规点位连抓背身，完成连杀',
    ]));
  });

  it('背身机会打空也记真实开火，但不计命中或击杀', () => {
    const { ai, ctx, rear, shoot } = scenario();
    rear.alive = false;
    ctx.rng = () => 0.999;
    for (let i = 0; i < 40 && !ai.offAngles.stats.shots; i++) shoot();
    expect(ai.offAngles.stats).toMatchObject({ passes: 0, shots: 1, hits: 0, kills: 0 });
  });

  it('真实侦察箭可令埋伏失效，探测方确实能按原伤害击杀且得到点数', () => {
    const { ai, guard, front, spot, tactical, players, utilities, shoot } = scenario();
    guard.hp = 1;
    front.utilityCharges!.E = 1;
    expect(utilities.queueAbilityCast({ caster: front, slot: 'E', targetPos: spot, delaySec: 0 })).toBe(true);
    const notifications = utilities.tick(FIXED_DT, map, players,
      (side, id, p) => ai.recordKnownEnemy(side, id, p, 1.8));
    expect(notifications).toEqual(expect.arrayContaining([expect.objectContaining({kind: 'RECON_SCAN', affectedCount: 1})]));
    expect(guard.revealedTimer).toBeGreaterThan(0);
    tactical();
    expect(ai.offAngles.ready(guard.playerId)).toBe(false);
    expect(ai.offAngles.stats.scanned).toBe(1);
    front.facingRad = Math.PI;
    guard.facingRad = Math.PI;
    const kills = [];
    for (let i = 0; i < 50 && guard.alive; i++) kills.push(...shoot().kills);
    expect(kills.some(k => k.event.killerId === front.playerId && k.event.victimId === guard.playerId)).toBe(true);
    expect(front.credits).toBe(200);
    expect(ai.offAngles.stats).toMatchObject({ shots: 0, kills: 0, counterKills: 1, passes: 0 });
  });

  it('未交道具但转身主动清角同样终止；墙遮挡不透视，也不会凭隐藏朝向中止', () => {
    const { ai, guard, front, ctx, spot, shoot } = scenario();
    front.facingRad = Math.PI;
    ctx.map = { ...map, collisionPolygons: [...map.collisionPolygons, box('screen', spot.x + 35, spot.y - 35, 4, 70)] };
    for (let i = 0; i < 25; i++) expect(shoot().shots).toHaveLength(0);
    expect(ai.offAngles.stats).toMatchObject({ cleared: 0, passes: 0, shots: 0 });
    expect(ai.offAngles.ready(guard.playerId)).toBe(true);
    ctx.map = map;
    shoot();
    expect(ai.offAngles.ready(guard.playerId)).toBe(false);
    expect(ai.offAngles.stats).toMatchObject({ cleared: 1, passes: 0, shots: 0 });
  });

  it('教练微操立即覆盖，下一回合无残留且统计不清零', () => {
    const { ai, guard, tactical, init } = scenario();
    guard.microCommand = 'HOLD_ANGLE';
    const before = guard.position;
    tactical();
    expect(guard.position).toEqual(before);
    expect(guard.intentLabel).toContain('教练微操');
    expect(ai.offAngles.hasPlans).toBe(false);
    init();
    expect(ai.offAngles.hasPlans).toBe(false);
    expect(ai.offAngles.drain()).toBeUndefined();
    expect(ai.offAngles.stats.attempts).toBe(1);
  });
});
