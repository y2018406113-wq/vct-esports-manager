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

export interface MapSideBiasSpec {
  mapId: MapId;
  attackWinBias: number;
  defenseWinBias: number;
  label: string;
}

export const MAP_SIDE_BIAS: Record<MapId, MapSideBiasSpec> = {
  ascent: {
    mapId: 'ascent',
    attackWinBias: ASCENT_MAP.attackWinBias,
    defenseWinBias: ASCENT_MAP.defenseWinBias,
    label: ASCENT_MAP.sideBiasLabel ?? '偏防守 DEF +5%',
  },
  bind: {
    mapId: 'bind',
    attackWinBias: BIND_MAP.attackWinBias,
    defenseWinBias: BIND_MAP.defenseWinBias,
    label: BIND_MAP.sideBiasLabel ?? '微偏防守 DEF +2%',
  },
  haven: {
    mapId: 'haven',
    attackWinBias: HAVEN_MAP.attackWinBias,
    defenseWinBias: HAVEN_MAP.defenseWinBias,
    label: HAVEN_MAP.sideBiasLabel ?? '微偏进攻 ATK +2%',
  },
  lotus: {
    mapId: 'lotus',
    attackWinBias: LOTUS_MAP.attackWinBias,
    defenseWinBias: LOTUS_MAP.defenseWinBias,
    label: LOTUS_MAP.sideBiasLabel ?? '偏进攻 ATK +5%',
  },
};

export { ASCENT_MAP, BIND_MAP, HAVEN_MAP, LOTUS_MAP };
