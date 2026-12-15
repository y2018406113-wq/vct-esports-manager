import { describe, expect, it } from 'vitest';
import { MAPS_BY_ID } from '../data';
import type { CollisionPolygon, Point2D, TacticalMapData } from '../types';
import { checkLineOfSight, isPointWalkable, isSegmentWalkable } from './Navigation';

function rect(id: string, left: number, top: number, right: number, bottom: number): CollisionPolygon {
  return { id, label: id, kind: 'wall', blocksSight: true, blocksVision: true, blocksBullets: true,
    points: [{ x: left, y: top }, { x: right, y: top }, { x: right, y: bottom }, { x: left, y: bottom }] };
}
function arena(...collisionPolygons: CollisionPolygon[]): TacticalMapData {
  return { ...MAPS_BY_ID.abyss, walkableGrid: undefined, collisionPolygons };
}

describe('navigation rejects only geometry outside the current query envelope', () => {
  it('keeps glancing contact, clearances exactly at margin, and zero-length edges', () => {
    const map = arena(rect('wall', 500, 480, 510, 520));
    const line = (x: number, margin = 0) => isSegmentWalkable(map, { x, y: 460 }, { x, y: 540 }, margin);
    expect(line(500)).toBe(false);
    const traceNearEdge = (x: number) => isSegmentWalkable(map, { x, y: 495 }, { x, y: 505 });
    expect(traceNearEdge(500 - 5e-10)).toBe(false);
    expect(traceNearEdge(500 - 2e-9)).toBe(true);
    expect(line(495, 5)).toBe(true);
    expect(line(495, 5 + 1e-6)).toBe(false);
    const zero = (x: number, margin: number) => {
      const p = { x, y: 500 };
      return isSegmentWalkable(map, p, p, margin);
    };
    expect(zero(505, 0)).toBe(false);
    expect(zero(495, 5)).toBe(true);
    expect(zero(495, 5 + 1e-6)).toBe(false);
  });

  it('uses the same exact narrow door in both directions and respects live polygon changes', () => {
    const south = rect('south', 500, 504, 525, 960);
    const map = arena(rect('north', 500, 64, 525, 496), south);
    const a = { x: 445, y: 500 };
    const b = { x: 560, y: 500 };
    expect(isSegmentWalkable(map, a, b, 4)).toBe(true);
    expect(isSegmentWalkable(map, b, a, 4)).toBe(true);
    expect(isSegmentWalkable(map, a, b, 4.01)).toBe(false);
    expect(checkLineOfSight(map, a, b)).toBe('clear');
    south.points[0]!.y = south.points[1]!.y = 499;
    expect(isSegmentWalkable(map, a, b)).toBe(false);
    expect(checkLineOfSight(map, a, b)).toBe('wall');
    south.blocksSight = false;
    expect(checkLineOfSight(map, a, b)).toBe('clear');
    expect(isSegmentWalkable(map, a, b)).toBe(false);
  });

  it('agrees with the original axis samples at grid borders and diagonal offsets', () => {
    const res = 32;
    const bytes = Buffer.alloc(res * res / 8, 255);
    const holes = [14 + 16 * res, 15 + 15 * res, 17 + 17 * res];
    for (const hole of holes) bytes[hole >> 3]! &= ~(1 << (hole & 7));
    const base = arena();
    const map = { ...base, walkableGrid: {
      ...MAPS_BY_ID.abyss.walkableGrid!, resolution: res, floorBitsBase64: bytes.toString('base64'),
    } };
    const floor = (x: number, y: number) => {
      const gx = Math.floor(x / map.coordinateSpace * res);
      const gy = Math.floor(y / map.coordinateSpace * res);
      return gx >= 0 && gy >= 0 && gx < res && gy < res && !holes.includes(gy * res + gx);
    };
    const legacy = (p: Point2D, margin: number) => {
      const d = margin * 0.70710678, half = margin * 0.5;
      const offsets = [[0, 0], [margin, 0], [-margin, 0], [0, margin], [0, -margin],
        [d, d], [-d, d], [d, -d], [-d, -d]];
      if (margin > 5) offsets.push([half, 0], [-half, 0], [0, half], [0, -half]);
      return offsets.every(([x, y]) => floor(p.x + x!, p.y + y!));
    };
    for (const margin of [0, 2, 5, 5.0001, 8, 12]) {
      for (const x of [437.499999999, 437.5, 499.999999999, 500, 500.000000001, 531.24999999, 531.25]) {
        for (const y of [468.74, 468.75, 499.999999999, 500, 500.00001, 531.2499, 531.25]) {
          const p = { x, y };
          expect(isPointWalkable(map, p, margin)).toBe(legacy(p, margin));
          expect(isSegmentWalkable(map, p, p, margin)).toBe(legacy(p, margin));
        }
      }
    }
  });
});
