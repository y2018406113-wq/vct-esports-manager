import type { CollisionPolygon, TacticalMapData } from '../../../types';

/** May return original array; the result is a rendering projection, not a map override. */
export function visualCollisionPolygons(map: TacticalMapData): readonly CollisionPolygon[];
