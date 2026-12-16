import type { ActiveUtilityInstance, LivePlayerState, TacticalMapData } from '../types';
import { isSegmentWalkable } from './Navigation';

/** 只供观战/回放；不参与判定，不进入存档。 */
export interface BroadcastPresentation {
  roundSec: number;
  positionCuts: Readonly<Record<string, number>>;
  warnings: ActiveUtilityInstance[];
}

export interface TimedRoundEffect {
  createdAtMs: number;
  createdAtRoundSec?: number;
  durationMs?: number;
}

export function shortestAngle(from: number, to: number, fraction: number): number {
  const delta = to - from;
  return from + Math.atan2(Math.sin(delta), Math.cos(delta)) * fraction;
}

export function canBlendPose(
  from: LivePlayerState, to: LivePlayerState, span: number, map?: TacticalMapData,
  fromCut = 0, toCut = 0,
): boolean {
  if (from.playerId !== to.playerId || !from.alive || !to.alive || from.deaths !== to.deaths ||
      fromCut !== toCut || span <= 0 || (map && span > 0.25)) return false;
  const dx = to.position.x - from.position.x;
  const dy = to.position.y - from.position.y;
  if (!Number.isFinite(dx) || !Number.isFinite(dy) || Math.hypot(dx, dy) > 4 + span * 250) return false;
  return (dx === 0 && dy === 0) || !map || isSegmentWalkable(map, from.position, to.position);
}

export function blendPose(
  from: LivePlayerState, to: LivePlayerState, fraction: number,
): Pick<LivePlayerState, 'position' | 'facingRad'> {
  // Hermite only on starts/stops. Match the travelling endpoint's linear
  // velocity, ease to zero at cover, and never leave the validated segment.
  const t = fraction;
  const travel = !!from.holdingAngle === !!to.holdingAngle ? t :
    from.holdingAngle ? t * t * (2 - t) : t * (1 + t - t * t);
  const turning = Math.cos(to.facingRad - from.facingRad) < 0.7 && !to.duelAgainst;
  return {
    position: {
      x: from.position.x + (to.position.x - from.position.x) * travel,
      y: from.position.y + (to.position.y - from.position.y) * travel,
    },
    facingRad: shortestAngle(from.facingRad, to.facingRad, turning ? t * t * (3 - 2 * t) : t),
  };
}

export function effectAgeMs(event: TimedRoundEffect, roundSec: number | undefined, nowMs: number): number {
  return roundSec !== undefined && event.createdAtRoundSec !== undefined
    ? (roundSec - event.createdAtRoundSec) * 1000
    : nowMs - event.createdAtMs;
}

/** 时间排序的事件流；拖动进度不取决于上一帧播到哪儿。 */
export function roundEffectsAt<T extends TimedRoundEffect>(
  events: readonly T[], timeSec: number, maxDurationMs: number,
): T[] {
  let lo = 0;
  let hi = events.length;
  const earliest = timeSec - maxDurationMs / 1000;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (events[mid]!.createdAtRoundSec! < earliest) lo = mid + 1;
    else hi = mid;
  }
  const out: T[] = [];
  for (let i = lo; i < events.length; i++) {
    const event = events[i]!;
    const age = effectAgeMs(event, timeSec, 0);
    if (age < 0) break;
    if (age < (event.durationMs ?? maxDurationMs)) out.push(event);
  }
  return out;
}
