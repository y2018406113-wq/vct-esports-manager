import { expect, it } from 'vitest';
import { ACTIVE_MAP_IDS, MAPS_BY_ID } from '../data';
import type { Point2D, TacticalMapData } from '../types';
import { isPointWalkable, pointInPolygon, pointToSegmentDistance } from './Navigation';

// 不使用包围盒的独立对照；只隔离静态障碍，故意不走地板栅格的提前返回。
function walkable(map: TacticalMapData, p: Point2D, margin: number) {
  if (p.x < margin || p.y < margin || p.x > map.coordinateSpace - margin || p.y > map.coordinateSpace - margin) return false;
  for (const poly of map.collisionPolygons) {
    if (poly.blocksMovement === false) continue;
    if (pointInPolygon(p, poly.points)) return false;
    if (margin && poly.points.some((v, i, vs) => pointToSegmentDistance(p, v, vs[(i + 1) % vs.length]!) < margin)) {
      return false;
    }
  }
  return true;
}

it.each(ACTIVE_MAP_IDS)('%s 静态障碍包围盒不改变边缘、转角和间距判定', id => {
  const map = { ...MAPS_BY_ID[id], walkableGrid: undefined };
  const probes = map.navNodes.map(n => n.position);
  for (const poly of map.collisionPolygons) {
    const anchor = poly.points[0]!;
    for (const dx of [-2.000001, -2, -1.999999, 0, 1.999999, 2, 2.000001]) {
      probes.push({ x: anchor.x + dx, y: anchor.y }, { x: anchor.x, y: anchor.y + dx });
    }
  }
  expect(probes.length).toBeGreaterThan(0);
  for (const margin of [0, 2, 5]) {
    const differences = probes.filter(p => isPointWalkable(map, p, margin) !== walkable(map, p, margin));
    expect(differences).toEqual([]);
  }
});
