import type { MapId } from '../../types';
import { MAPS_BY_ID, MAP_IDS } from './index';

export function isPlayableMapId(id: string): id is MapId {
  return Object.prototype.hasOwnProperty.call(MAPS_BY_ID,id);
}

/** Historical pools can include retired maps, but never unknown or duplicate maps. */
export function validateSeriesMapPool(explicit?: readonly MapId[]): readonly MapId[] {
  if (explicit === undefined) return MAP_IDS;
  if (explicit.length !== 7 || new Set(explicit).size !== 7 || !explicit.every(isPlayableMapId)) {
    throw new Error('A series pool must contain seven distinct playable maps');
  }
  return explicit;
}
