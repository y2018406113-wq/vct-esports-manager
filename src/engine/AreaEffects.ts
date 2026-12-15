import type { ActiveUtilityInstance, LivePlayerState, Point2D, TacticalMapData } from '../types';
import { checkLineOfSight, distance, isSegmentWalkable, pointToSegmentDistance } from './Navigation';
import type { UtilitySystem } from './UtilitySystem';

// Time to stop and bring the weapon back up after actually sprinting away.
export const AREA_AIM_SETTLE_SEC = 0.20;
export type AreaAimState = 'running' | 'settling';

// Manager tuning: one-shot effects are never converted to the minimum floor duration of a fire pool.
const impacts: Readonly<Record<string, { warning: number; peak: number }>> = {
  'raze-paintshells': { warning: 0.48, peak: 84 },
  'sova-shockbolt': { warning: 0.35, peak: 68 },
};

// Deployed swarm / corrosive trap can be explicitly armed in place without a new flight.
export function triggeredPool(id: string) {
  return id === 'killjoy-nanoswarm' || id === 'viper-snakebite';
}

export function areaWarningSec(id: string) {
  return impacts[id]?.warning ?? (id === 'kayo-fragment' ? 0.5 : 0.45);
}

export function areaImpact(id: string) {
  return impacts[id]?.peak;
}

/** Integrate only time actually inside the active zone. Four discrete FRAG pulses, not a second DoT. */
export function areaDose(id: string, start: number, end: number, duration: number) {
  if (id !== 'kayo-fragment') {
    const dps = triggeredPool(id) || id === 'brimstone-orbitalstrike' ? 38 : 32;
    return (end - start) * dps;
  }
  const pulses = (t: number) => Math.min(4, Math.ceil(4 * t / duration - 1e-8));
  return 23 * (pulses(end) - pulses(start));
}

export function areaFalloff(d: number, radius: number) {
  return d >= radius - 1e-8 ? 0 : 1 - 0.85 * d / radius;
}

interface Hazard {
  center: Point2D;
  radius: number;
  id: string;
  label: string;
}

// Only the landing cue and burning ground are observable, never the thrower's position/trajectory.
// A local cue can be heard through smoke, but a solid partition protects both sides.
export function nearbyHazards(p: LivePlayerState, map: TacticalMapData, util: UtilitySystem) {
  const zones: Hazard[] = [];
  const audible = (center: Point2D, radius: number) =>
    distance(p.position, center) < radius + 60 &&
    checkLineOfSight(map, p.position, center, util.activeUtilities) !== 'wall';
  for (const cast of util.pendingCasts) {
    if (cast.utilityType !== 'molly' || cast.ownerSide === p.teamSide ||
        cast.remainingDelaySec > areaWarningSec(cast.abilityId) || !audible(cast.targetPos, cast.radius)) continue;
    zones.push({ center: cast.targetPos, radius: cast.radius, id: cast.id, label: '避开' + cast.label + '落点' });
  }
  for (const u of util.activeUtilities) {
    if (u.utilityType !== 'molly' || u.ownerSide === p.teamSide || u.remainingSec <= 0 || !audible(u.position, u.radius)) continue;
    zones.push({ center: u.position, radius: u.radius, id: u.id, label: '撤离持续伤害区' });
  }
  return zones;
}

/** Don't queue the next split player into a danger cue they can hear themselves. */
export function splitStepThreatened(p: LivePlayerState, map: TacticalMapData, util: UtilitySystem,
  next: Point2D, lookAhead: number) {
  const span = distance(p.position, next);
  if (span < 1) return false;
  const t = Math.min(1, lookAhead / span);
  const end = {
    x: p.position.x + (next.x - p.position.x) * t,
    y: p.position.y + (next.y - p.position.y) * t,
  };
  return nearbyHazards(p, map, util).some(z => distance(p.position, z.center) >= z.radius &&
    pointToSegmentDistance(z.center, p.position, end) < z.radius);
}

/** Keep the crossfire until a friendly area effect on the objective has landed. */
export function objectiveCovered(util: UtilitySystem, p: LivePlayerState, point: Point2D) {
  return util.pendingCasts.some(c => c.utilityType === 'molly' && c.ownerSide === p.teamSide &&
    distance(c.targetPos, point) < c.radius) || util.activeUtilities.some(u =>
    (u.utilityType === 'molly' || (u.utilityType === 'blast' && u.abilityId)) &&
    u.ownerSide === p.teamSide && distance(u.position, point) < u.radius);
}

export function openLane(map: TacticalMapData, from: Point2D, to: Point2D, active: ActiveUtilityInstance[]) {
  return isSegmentWalkable(map, from, to, 1) && checkLineOfSight(map, from, to, active) !== 'wall';
}

// Reserve divergent exits, never teleport. Shorter legal legs let a trapped player round a corner.
// Re-evaluate when hazards overlap, rather than only fleeing the nearest center.
export function escapeLane(map: TacticalMapData, p: LivePlayerState, allies: LivePlayerState[],
  zones: Hazard[], active: ActiveUtilityInstance[], reserved: (id: string) => Point2D | undefined) {
  const at = p.position;
  const depth = Math.max(...zones.map(z => z.radius - distance(at, z.center)));
  const first = zones.reduce((a, b) =>
    a.radius - distance(at, a.center) >= b.radius - distance(at, b.center) ? a : b);
  // At the exact center the direction is undefined. Fan out by stable lineup order, no RNG draw.
  const angle = distance(at, first.center) < 1
    ? allies.indexOf(p) * 2 * Math.PI / allies.length
    : Math.atan2(at.y - first.center.y, at.x - first.center.x);
  let best: Point2D | undefined;
  let bestScore = -Infinity;
  for (const reach of [depth + 10, (depth + 10) / 2, 5]) {
    for (let i = 0; i < 16; i++) {
      const a = angle + i * Math.PI / 8;
      const to = { x: at.x + reach * Math.cos(a), y: at.y + reach * Math.sin(a) };
      let penalty = 0;
      for (const z of zones) {
        const start = distance(at, z.center);
        const end = distance(to, z.center);
        const closest = pointToSegmentDistance(z.center, at, to);
        // Avoid moving deeper or crossing another telegraph while escaping the first.
        penalty += 5 * Math.max(0, Math.min(start, z.radius) - closest)
          + 3 * Math.max(0, z.radius + 4 - end) - Math.min(8, end - z.radius);
      }
      for (const ally of allies) {
        if (ally === p) continue;
        const gap = distance(to, reserved(ally.playerId) ?? ally.position);
        penalty += 1.5 * Math.max(0, 21 - gap);
      }
      const score = Math.cos(a - angle) - penalty;
      if (score > bestScore && openLane(map, at, to, active)) {
        best = to;
        bestScore = score;
      }
    }
    if (best && zones.every(z => distance(best!, z.center) > z.radius + 4)) break;
  }
  return best;
}
