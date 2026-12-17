import { describe, expect, it } from 'vitest';
import { MAPS_BY_ID } from '../data';
import type { LivePlayerState, Point2D, TacticalMapData, TeamSide } from '../types';
import { committedDirection, MovementWatch, MOVEMENT_COMMIT_SEC } from './MovementIntent';
import { checkLineOfSight, distance, isSegmentWalkable } from './Navigation';
import { FIXED_DT } from './SimulationLoop';
import { TacticalAI } from './TacticalAI';
import { UtilitySystem } from './UtilitySystem';

const haven = MAPS_BY_ID.haven;
function actor(id: string, teamSide: TeamSide, position: Point2D): LivePlayerState {
  return { playerId: id, handle: id, teamSide, alive: true, position: { ...position },
    hp: 100, armor: 50, credits: 0, kills: 0, deaths: 0, assists: 0, weaponId: 'vandal', hasSpike: false,
    agentId: 'jett', ultPoints: 0, maxUltPoints: 8, facingRad: 0, microCommand: 'AUTO',
    utilityCharges: { C: 0, Q: 0, E: 0 } };
}
function fixture(players: LivePlayerState[], map = haven) {
  const ai = new TacticalAI(), utilities = new UtilitySystem();
  const plan = ai.initRound({ map, players, rosterById: {}, attackingSide: 'A', roundNumber: 8, rng: () => 0,
    overrideTargets: { targetSite: 'A', secondarySite: 'B', defaultDurationSec: 95 } });
  const step = (now: number, remaining = 100 - now) => ai.step({
    map, players, attackingSide: 'A', utilities, dt: FIXED_DT, roundTimeSec: now,
    phaseTimeRemainingSec: remaining, spikePlanted: false, spikeTimerSec: 0,
    spikePosition: null, spikeSite: null, tacticalMarkers: [],
  });
  return { ai, utilities, plan, step };
}

const jitter = (watch: MovementWatch, origin: Point2D, start: number, count = 5) => {
  for (let i = 0; i < count; i++) watch.observe({ x: origin.x + i % 2, y: origin.y }, start + i * FIXED_DT);
};

describe('movement intent commitment and deadlock recovery', () => {
  it('requires three reversals within 1.5s with real net movement below 25', () => {
    const watch = new MovementWatch(), origin = { x: 30, y: 40 };
    jitter(watch, origin, 0, 4);
    expect(watch.stuck).toBe(false);
    expect(watch.isWavering(3 * FIXED_DT)).toBe(true);
    watch.observe(origin, 4 * FIXED_DT);
    expect(watch.stuck).toBe(true);
    watch.reset(origin, 1);
    for (let i = 1; i <= 90; i++) watch.observe({ x: origin.x + i * 0.9 + (i >= 80 ? 2 * (i % 2) : 0),
      y: origin.y }, 1 + i * FIXED_DT);
    expect(watch.stuck).toBe(false);
    expect(watch.isWavering(2.5)).toBe(false);
    watch.reset(origin, 3);
    for (let i = 1; i < 18; i++) watch.observe({ x: origin.x + (Math.floor(i / 4) % 2), y: origin.y }, 3 + i * 0.28);
    expect(watch.stuck).toBe(false);
  });

  it('holds, stationary facing changes and ability relocations do not contribute turns', () => {
    const watch = new MovementWatch(), origin = { x: 30, y: 40 };
    jitter(watch, origin, 0, 4);
    watch.observe({ x: 31, y: 40 }, 4 * FIXED_DT, true);
    watch.observe(origin, 5 * FIXED_DT);
    expect(watch.stuck).toBe(false);
    jitter(watch, { x: 90, y: 70 }, 6 * FIXED_DT, 4);
    expect(watch.stuck).toBe(false);
    watch.observe({ x: 91, y: 70 }, 10 * FIXED_DT);
    expect(watch.stuck).toBe(false);
  });

  it('uses simulation time for the 0.6s lock and preempts it immediately for a new cue', () => {
    const prior = { kind: 'neon', until: 10 + MOVEMENT_COMMIT_SEC };
    expect(committedDirection(prior, 10.28)).toBe(prior);
    expect(committedDirection(prior, 10.28, 'blast')).toBeUndefined();
    expect(committedDirection(prior, 10.6)).toBeUndefined();
  });

  it('finishes a wavering retreat after a momentary loss of sight and lets nearby AOE override it', () => {
    const map = { ...haven, walkableGrid: undefined, collisionPolygons: [] };
    const guard = actor('guard', 'B', { x: 415, y: 500 });
    const neon = actor('neon', 'A', { x: 510, y: 500 });
    neon.agentId = 'neon';
    neon.ultimateSec = 10;
    neon.ultimateAmmo = 1;
    const { ai, step, utilities } = fixture([guard, neon], map);
    const watch = ai['movements'].get(guard.playerId)!.motionWatch;
    jitter(watch, guard.position, 11.9, 4);
    step(12);
    expect(guard.intentLabel).toContain('避让超限脉冲');
    const first = guard.position;
    utilities.activeUtilities.push({ id: 'sight-cut', ownerPlayerId: neon.playerId, ownerSide: 'A', agentId: 'omen',
      position: { x: 460, y: 500 }, radius: 25, totalSec: 3, remainingSec: 3, utilityType: 'smoke' });
    expect(checkLineOfSight(map, guard.position, neon.position, utilities.activeUtilities)).toBe('smoke');
    for (let i = 1; i <= 12; i++) step(12 + i * FIXED_DT);
    expect(guard.intentLabel).toContain('避让超限脉冲');
    expect(guard.position.x).toBeLessThan(first.x - 9);
    const center = { x: guard.position.x - 12, y: guard.position.y };
    utilities.activeUtilities.push({ id: 'hazard', ownerPlayerId: neon.playerId, ownerSide: 'A', agentId: 'brimstone',
      position: center, radius: 32, totalSec: 3, remainingSec: 3, utilityType: 'molly' });
    const before = guard.position;
    step(12 + 13 * FIXED_DT);
    expect(guard.intentLabel).toBe('撤离持续伤害区');
    expect(distance(guard.position, center)).toBeGreaterThan(distance(before, center));
    expect(isSegmentWalkable(map, before, guard.position, 1)).toBe(true);
  });

  it('does not hold a one-way retreat after its threat departs in a normal postplant', () => {
    const map = { ...haven, walkableGrid: undefined, collisionPolygons: [] };
    const guard = actor('guard', 'B', { x: 415, y: 500 });
    const neon = actor('neon', 'A', { x: 510, y: 500 });
    neon.agentId = 'neon';
    neon.ultimateSec = 10;
    neon.ultimateAmmo = 1;
    const ai = new TacticalAI(), utilities = new UtilitySystem(), players = [guard, neon];
    ai.initRound({ map, players, rosterById: {}, attackingSide: 'A', roundNumber: 8, rng: () => 0 });
    const spike = { x: 512, y: 600 };
    const step = (now: number) => ai.step({ map, players, utilities, attackingSide: 'A', dt: FIXED_DT,
      phaseTimeRemainingSec: 70, roundTimeSec: now, spikePlanted: true, spikeTimerSec: 20,
      spikePosition: spike, spikeSite: 'A', tacticalMarkers: [] });
    step(12);
    expect(guard.intentLabel).toContain('避让超限脉冲');
    neon.ultimateSec = 0;
    step(12 + FIXED_DT);
    expect(guard.intentLabel).toContain('清人拆包');
  });

  it('a 24-second stuck carrier can finish a legal plant at the current site, not run back to the old call', () => {
    const siteB = haven.siteZones.find(s => s.site === 'B')!;
    const carrier = actor('c', 'A', siteB.plantPoint), defender = actor('d', 'B', haven.defenderSpawn);
    const { ai, step } = fixture([carrier, defender]);
    carrier.hasSpike = true;
    const watch = ai['movements'].get(carrier.playerId)!.motionWatch;
    jitter(watch, carrier.position, 75.9);
    expect(watch.stuck).toBe(true);
    let plant;
    for (let i = 0; i < 245 && !plant; i++) plant = step(76 + i * FIXED_DT).spikePlantedNow;
    expect(plant?.site).toBe('B');
    expect(carrier.position).toEqual(siteB.plantPoint);
  });

  it('the watchdog commits a legal exit and yields to a manual hold without forcing movement', () => {
    const map: TacticalMapData = { ...haven, walkableGrid: undefined, collisionPolygons: [] };
    const atk = actor('atk', 'A', map.attackerSpawn), def = actor('def', 'B', map.defenderSpawn);
    const { ai, step } = fixture([atk, def], map);
    const watch = ai['movements'].get(atk.playerId)!.motionWatch;
    jitter(watch, atk.position, 19.9);
    const start = atk.position;
    step(20);
    expect(atk.intentLabel).toMatch(/^脱离往返 · /);
    expect(distance(atk.position, start)).toBeGreaterThan(0);
    atk.microCommand = 'HOLD_ANGLE';
    const here = atk.position;
    step(20 + FIXED_DT);
    expect(atk.position).toBe(here);
    expect(atk.intentLabel).toContain('教练微操');
  });
});
