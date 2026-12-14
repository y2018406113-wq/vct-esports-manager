import type { ActiveMapId, MapId, TacticalMapData } from '../../types';
import { ABYSS_MAP } from './abyss';
import { ASCENT_MAP } from './ascent';
import { BIND_MAP } from './bind';
import { CORRODE_MAP } from './corrode';
import { HAVEN_MAP } from './haven';
import { LOTUS_MAP } from './lotus';
import { SUMMIT_MAP } from './summit';
import { SUNSET_MAP } from './sunset';
import { FRACTURE_MAP } from './fracture';
import { PEARL_MAP } from './pearl';
import { SPLIT_MAP } from './split';

// Register historical scores under their actual map, never substitute another minimap.
function scoreOnly(id: MapId, name: string, nameZh: string): TacticalMapData {
  return {
    id, name, nameZh, scoreOnly:true, activeInPool:false, coordinateSpace:1000,
    sites:['A','B'], attackWinBias:0.5, defenseWinBias:0.5, assetPath:'',
    defaultAttackStyle:'比分模拟', defaultDefenseStyle:'比分模拟',
    attackerSpawn:{x:0,y:0}, defenderSpawn:{x:0,y:0},
    spawnZones:{attack:{side:'Attack',boundsPolygon:[],defaultPositions:[]},defense:{side:'Defense',boundsPolygon:[],defaultPositions:[]}},
    collisionPolygons:[], navNodes:[], navEdges:[], siteZones:[], smokeSpots:[], retakeNodes:[], postPlantSpots:[],
    buyBarriers:{attack:[],defense:[],attackPrepPositions:[],defensePrepPositions:[],attackPrepSpots:[],defensePrepSpots:[]},
  };
}

export const MAP_COORDINATE_SPACE = 1000 as const;

export const ACTIVE_MAPS: TacticalMapData[] = [
  ABYSS_MAP,
  BIND_MAP,
  CORRODE_MAP,
  HAVEN_MAP,
  LOTUS_MAP,
  SUMMIT_MAP,
  SUNSET_MAP,
];

export const ACTIVE_MAP_IDS: ActiveMapId[] = [
  'abyss',
  'bind',
  'corrode',
  'haven',
  'lotus',
  'summit',
  'sunset',
];

export const RETIRED_MAP_IDS: MapId[] = ['ascent'];

export const ALL_MAPS: TacticalMapData[] = [
  ABYSS_MAP,
  BIND_MAP,
  CORRODE_MAP,
  HAVEN_MAP,
  LOTUS_MAP,
  SUMMIT_MAP,
  SUNSET_MAP,
  ASCENT_MAP,
  FRACTURE_MAP,
  PEARL_MAP,
  SPLIT_MAP,
];

export const ALL_MAP_IDS: MapId[] = [
  'abyss',
  'bind',
  'corrode',
  'haven',
  'lotus',
  'summit',
  'sunset',
  'ascent',
  'fracture',
  'pearl',
  'split',
];

/** Active V26 Act 6 / Patch 13.08 7-map competitive pool */
export const MAPS: TacticalMapData[] = ACTIVE_MAPS;

export const MAP_IDS: ActiveMapId[] = ACTIVE_MAP_IDS;

export const MAPS_BY_ID: Record<MapId, TacticalMapData> = {
  abyss: ABYSS_MAP,
  ascent: ASCENT_MAP,
  bind: BIND_MAP,
  corrode: CORRODE_MAP,
  haven: HAVEN_MAP,
  lotus: LOTUS_MAP,
  summit: SUMMIT_MAP,
  sunset: SUNSET_MAP,
  icebox: scoreOnly('icebox','Icebox','森寒冬港'),
  breeze: scoreOnly('breeze','Breeze','微风岛屿'),
  split: SPLIT_MAP,
  fracture: FRACTURE_MAP,
  pearl: PEARL_MAP,
};

export function hasTacticalLayout(mapId: MapId): boolean {
  return Boolean(MAPS_BY_ID[mapId] && !MAPS_BY_ID[mapId].scoreOnly);
}

export interface MapSideBiasSpec {
  mapId: MapId;
  attackWinBias: number;
  defenseWinBias: number;
  label: string;
}

function layoutBias({ id, attackWinBias, defenseWinBias, sideBiasLabel }: TacticalMapData): MapSideBiasSpec {
  return { mapId: id, attackWinBias, defenseWinBias, label: sideBiasLabel ?? '' };
}

export const MAP_SIDE_BIAS: Record<MapId, MapSideBiasSpec> = {
  icebox: {mapId:'icebox',attackWinBias:0.5,defenseWinBias:0.5,label:'仅比分模拟 · 中性参数'},
  breeze: {mapId:'breeze',attackWinBias:0.5,defenseWinBias:0.5,label:'仅比分模拟 · 中性参数'},
  split: layoutBias(SPLIT_MAP),
  fracture: layoutBias(FRACTURE_MAP),
  pearl: layoutBias(PEARL_MAP),
  abyss: {
    mapId: 'abyss',
    attackWinBias: 0.515,
    defenseWinBias: 0.485,
    label: '微偏进攻 ATK +1.5%',
  },
  ascent: {
    mapId: 'ascent',
    attackWinBias: 0.45,
    defenseWinBias: 0.55,
    label: '已下架 (DEF +5%)',
  },
  bind: {
    mapId: 'bind',
    attackWinBias: 0.48,
    defenseWinBias: 0.52,
    label: '微偏防守 DEF +2%',
  },
  corrode: {
    mapId: 'corrode',
    attackWinBias: 0.5,
    defenseWinBias: 0.5,
    label: '攻防均衡 50/50',
  },
  haven: {
    mapId: 'haven',
    attackWinBias: 0.5,
    defenseWinBias: 0.5,
    label: '攻防均衡 50/50',
  },
  lotus: {
    mapId: 'lotus',
    attackWinBias: 0.505,
    defenseWinBias: 0.495,
    label: '微偏进攻 ATK +0.5%',
  },
  summit: {
    mapId: 'summit',
    attackWinBias: 0.48,
    defenseWinBias: 0.52,
    label: '微偏防守 DEF +2%',
  },
  sunset: {
    mapId: 'sunset',
    attackWinBias: 0.48,
    defenseWinBias: 0.52,
    label: '微偏防守 DEF +2%',
  },
};

export function isMapActiveInPool(mapId: MapId): boolean {
  return MAPS_BY_ID[mapId]?.activeInPool ?? false;
}

export {
  FRACTURE_MAP,
  PEARL_MAP,
  SPLIT_MAP,
  ABYSS_MAP,
  ASCENT_MAP,
  BIND_MAP,
  CORRODE_MAP,
  HAVEN_MAP,
  LOTUS_MAP,
  SUMMIT_MAP,
  SUNSET_MAP,
};
