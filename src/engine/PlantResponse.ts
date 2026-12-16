import { AGENTS_BY_ID } from '../data';
import type { LivePlayerState, Point2D, TacticalMapData } from '../types';
import { areaWarningSec, objectiveCovered } from './AreaEffects';
import { checkLineOfSight, distance, isSegmentWalkable } from './Navigation';
import { MAP_UNITS_TO_METERS } from './SimulationCalibration';
import type { UtilitySystem } from './UtilitySystem';

export interface PlantResponse {
  actor: LivePlayerState;
  anchor: Point2D;
  peek?: Point2D;
  cast?: { slot: 'C' | 'Q' | 'E'; nameZh: string };
}

// Short, walkable step to expose the *site*, not an unseen player's exact position.
// Stop at the first usable angle instead of repeatedly choosing new sides of cover.
function peekFromCover(map: TacticalMapData, origin: Point2D, anchor: Point2D,
  util: UtilitySystem, reach: number) {
  const heading = Math.atan2(anchor.y - origin.y, anchor.x - origin.x);
  for (const stride of [16, 30]) {
    if (stride > reach) break;
    for (const turn of [1, -1, 2, -2]) {
      const angle = heading + turn * Math.PI / 4;
      const step = { x: origin.x + stride * Math.cos(angle), y: origin.y + stride * Math.sin(angle) };
      // A sound can justify slicing out from cover, not charging blind through a smoke.
      if (isSegmentWalkable(map, origin, step, 1) &&
          checkLineOfSight(map, origin, step, util.activeUtilities) === 'clear' &&
          checkLineOfSight(map, step, anchor, util.activeUtilities) === 'clear') return step;
    }
  }
}

/** Only the local installation cue and the map's public plant marker are known.
 * One nearby responder; a solid wall attenuates sound and always blocks the cast. */
export function respondToPlant(map: TacticalMapData, anchor: Point2D, defenders: LivePlayerState[],
  util: UtilitySystem, eligible: (p: LivePlayerState) => boolean, remaining: number, speed: number) {
  let closest = Infinity;
  let choice: PlantResponse | undefined;
  for (const actor of defenders) {
    const dist = distance(actor.position, anchor);
    const meters = dist * MAP_UNITS_TO_METERS;
    if (dist >= closest || meters > 14 || !eligible(actor)) continue;
    const sight = checkLineOfSight(map, actor.position, anchor, util.activeUtilities);
    if (sight === 'wall' && meters > 6) continue;
    if (sight !== 'wall' && !objectiveCovered(util, actor, anchor)) {
      const ability = AGENTS_BY_ID[actor.agentId]?.abilities.find(a =>
        a.slot !== 'X' && a.utilityType === 'molly' && a.rangeMeters >= meters &&
        areaWarningSec(a.id) < remaining && util.canCastAbility(actor, a.slot) &&
        !defenders.some(d => distance(d.position, anchor) * MAP_UNITS_TO_METERS < a.radiusMeters));
      if (ability && ability.slot !== 'X') {
        closest = dist;
        choice = { actor, anchor, cast: { slot: ability.slot, nameZh: ability.nameZh } };
        continue;
      }
    }
    // Already has an open angle: leave it to ordinary sight/reaction/combat rules.
    if (sight === 'clear') continue;
    const peek = peekFromCover(map, actor.position, anchor, util, (remaining - 0.2) * speed);
    if (peek) {
      closest = dist;
      choice = { actor, anchor, peek };
    }
  }
  return choice;
}
