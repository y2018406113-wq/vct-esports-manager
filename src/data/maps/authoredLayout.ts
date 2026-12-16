import { rectPoly, wall } from './helpers';
import type { MapId, Point2D } from '../../types';
import type { ExpansionSiteSpec } from './expansionFactory';

type Rect = [number, number, number, number];

/** These two original 2D diagrams are specified in ten-unit floor modules.
 * Compile the same floor to both the pathfinder bitset and the opaque wall
 * geometry. Adjacent runs get coalesced vertically, never one collider/cell.
 * Cover boxes are separate so half-height cover remains transparent to sight. */
export function floorPlan(id: MapId, rooms: Rect[]) {
  const resolution = 100;
  const bits = new Uint8Array((resolution * resolution) / 8);
  const walls: Rect[] = [];
  for (const [x0, y0, x1, y1] of rooms) {
    for (let y = y0 / 10; y < y1 / 10; y++) for (let x = x0 / 10; x < x1 / 10; x++) {
      const k = y * resolution + x;
      bits[k >> 3] = bits[k >> 3]! | (1 << (k & 7));
    }
  }
  for (let y = 0; y < resolution; y++) {
    let start = 0;
    for (let x = 0; x <= resolution; x++) {
      const k = y * resolution + x;
      if (x < resolution && !(bits[k >> 3]! & (1 << (k & 7)))) continue;
      if (x > start) {
        const last = walls.find(w => w[0] === start * 10 && w[2] === x * 10 && w[3] === y * 10);
        if (last) last[3] += 10;
        else walls.push([start * 10, y * 10, x * 10, y * 10 + 10]);
      }
      start = x + 1;
    }
  }
  return {
    walkableGrid: { resolution, floorBitsBase64: btoa(String.fromCharCode(...bits)) },
    voidWalls: walls.map((r, i) => wall(id + '-void-' + i, 'Structure', '建筑外墙', ...r)),
  };
}

export function routes(...paths: string[]): [string, string][] {
  return paths.flatMap(p => {
    const ids = p.split(' ');
    return ids.slice(1).map((id, i): [string, string] => [ids[i]!, id]);
  });
}

export function startingFive(x: number, y: number) {
  return [{x, y}, {x:x-35, y:y-12}, {x:x+35, y:y-12}, {x:x-16, y:y+21}, {x:x+16, y:y+21}];
}

export function site(
  id: 'A' | 'B', plant: Point2D, bounds: Rect, planting: Rect, hold: Point2D[],
  anchors: Rect[], approaches?: Rect[],
): ExpansionSiteSpec {
  return {
    site: id, nameZh: id + ' 包点', center: plant, plantPoint: plant,
    plantOutline: rectPoly(...planting).map(({x, y}) => [x, y]),
    attackApproaches: approaches?.map(([x, y, cx, cy]) => ({ lobby: {x, y}, choke: {x:cx, y:cy} })),
    defenseHoldPositions: anchors.map(([x, y, tx, ty]) => ({ position: {x, y}, watch: {x:tx, y:ty} })),
    boundsRect: bounds, defaultPostPlantPositions: hold,
  };
}
