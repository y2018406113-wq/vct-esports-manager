import type { MapId, TacticalMapData } from '../../types';
import { ASCENT_MAP } from './ascent';
import { BIND_MAP } from './bind';
import { HAVEN_MAP } from './haven';
import { LOTUS_MAP } from './lotus';

export const MAP_COORDINATE_SPACE = 1000 as const;

export const MAPS: TacticalMapData[] = [
  ASCENT_MAP,
  BIND_MAP,
  HAVEN_MAP,
  LOTUS_MAP,
];

export const MAPS_BY_ID: Record<MapId, TacticalMapData> = {
  ascent: ASCENT_MAP,
  bind: BIND_MAP,
  haven: HAVEN_MAP,
  lotus: LOTUS_MAP,
};

export const MAP_IDS: MapId[] = ['ascent', 'bind', 'haven', 'lotus'];

export { ASCENT_MAP, BIND_MAP, HAVEN_MAP, LOTUS_MAP };
