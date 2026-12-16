import { onTestFinished } from 'vitest';
import { MAPS_BY_ID } from '../data/maps';
import type { MapId } from '../types';

/** Only for constructing old, already-scored checkpoints. No production map
 * needs to stay unplayable for the tests to cover pre-3.4 saves. */
export function legacyScoreFixture(...ids: MapId[]) {
  const layouts = ids.map(id => MAPS_BY_ID[id]);
  for (const map of layouts) MAPS_BY_ID[map.id] = { ...map, scoreOnly: true };
  const restore = () => { for (const map of layouts) MAPS_BY_ID[map.id] = map; };
  onTestFinished(restore);
  return restore;
}
