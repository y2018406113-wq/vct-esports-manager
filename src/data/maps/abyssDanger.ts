import type { CollisionPolygon, LedgeJumpLink, MapWalkableGrid, Point2D } from '../../types';

// The small, offset island shown by Riot's B Danger callout. Keep both
// airborne gaps: only sandstone/steel actually underfoot is added to the floor.
export const ABYSS_DANGER_FLOOR = [
  [532, 908, 580, 916],
  [524, 916, 588, 972],
  [532, 972, 584, 976],
] as const;

export const ABYSS_DANGER_JUMPS: readonly LedgeJumpLink[] = [
  { from: { x: 612, y: 946 }, to: { x: 580, y: 946 }, durationSec: 0.4 },
  { from: { x: 496, y: 946 }, to: { x: 532, y: 946 }, durationSec: 0.45 },
];

export const onAbyssDanger = (p: Point2D): boolean => ABYSS_DANGER_FLOOR.some(
  ([x0, y0, x1, y1]) => p.x >= x0 && p.x < x1 && p.y >= y0 && p.y < y1,
);

/** There is no rock in these two open-air crossing lanes; sight, not walking. */
export const inAbyssDangerAir = (x: number, y: number): boolean =>
  y >= 940 && y < 952 && ((x >= 508 && x < 524) || (x >= 588 && x < 604));

export function addAbyssDangerFloor(grid: MapWalkableGrid): MapWalkableGrid {
  const bytes = Uint8Array.from(atob(grid.floorBitsBase64), c => c.charCodeAt(0));
  const n = grid.resolution;
  for (const [x0, y0, x1, y1] of ABYSS_DANGER_FLOOR) {
    for (let y = y0 * n / 1000; y < y1 * n / 1000; y++) {
      for (let x = x0 * n / 1000; x < x1 * n / 1000; x++) {
        const i = y * n + x;
        bytes[i >> 3] = bytes[i >> 3]! | (1 << (i & 7));
      }
    }
  }
  return { resolution: n, floorBitsBase64: btoa(String.fromCharCode(...bytes)) };
}

/** Exclude the new deck and its two 12-unit jump lanes from the old coarse void blocker. */
export function cutAbyssDangerVoids(walls: CollisionPolygon[]): CollisionPolygon[] {
  return walls.flatMap(wall => {
    if (wall.id !== 'abyss-void-14') return [wall];
    // Convex patches keep the true floor/void classification on each lip.
    return [
      [508, 888, 604, 908], [508, 976, 604, 996],
      [508, 908, 532, 916], [508, 916, 524, 940],
      [508, 952, 524, 972], [508, 972, 532, 976],
      [580, 908, 604, 916], [588, 916, 604, 940],
      [588, 952, 604, 972], [584, 972, 604, 976],
    ].map(([x0, y0, x1, y1], i) => ({
      ...wall,
      id: i ? 'abyss-void-14-cut-' + i : wall.id,
      points: [{ x: x0!, y: y0! }, { x: x1!, y: y0! }, { x: x1!, y: y1! }, { x: x0!, y: y1! }],
    }));
  });
}
