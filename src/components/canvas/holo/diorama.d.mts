import type { CollisionPolygon, MapId, TacticalMapData } from '../../../types';

type ThemeColor = 'floor' | 'wall' | 'roof' | 'trim' | 'accent' | 'voids' | 'paint' | 'shadow' | 'sky';
export const themes: Readonly<Record<MapId, Readonly<Record<ThemeColor, string>>>>;

export function modelBlock(map: TacticalMapData, poly: CollisionPolygon, index: number, material: unknown,
  shadow: (x: number, z: number, width: number, depth: number, height: number) => void): unknown;
