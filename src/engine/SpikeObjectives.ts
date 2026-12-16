import type { Point2D, TacticalMapData } from '../types';
import { checkLineOfSight, distance, findPath, getPathLength } from './Navigation';

export function spikeInReach(map: TacticalMapData, from: Point2D, target: Point2D, radius: number) {
  return distance(from, target) <= radius && checkLineOfSight(map, from, target) !== 'wall';
}

/** Walk to the legal interaction edge, not the marker center or a point across a wall. */
export function spikeWalk(map: TacticalMapData, from: Point2D, target: Point2D, radius: number) {
  if (spikeInReach(map, from, target, radius)) return { path: [from], length: 0 };
  const path = findPath(map, from, target, { margin: 1, snapToWalkable: true });
  const end = path.at(-1);
  if (path.length < 2 || distance(path[0]!, from) > 3 || !end || !spikeInReach(map, end, target, radius)) return;
  const prev = path[path.length - 2]!;
  const d = distance(prev, end);
  if (d > 0.5) {
    const back = Math.min(Math.max(0, radius - 1 - distance(end, target)), d);
    const edge = { x: end.x + (prev.x - end.x) * back / d, y: end.y + (prev.y - end.y) * back / d };
    if (spikeInReach(map, edge, target, radius)) path[path.length - 1] = edge;
  }
  return { path, length: getPathLength(path) };
}
