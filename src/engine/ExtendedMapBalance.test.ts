import { expect, it } from 'vitest';
import { ACTIVE_MAP_IDS, ALL_MAP_IDS, MAPS_BY_ID } from '../data/maps';
import { assertBalancedMaps } from './assertBalancedMaps';

const extra = ['ascent', 'fracture', 'pearl', 'split', 'breeze', 'icebox'] as const;

it('keeps the seven active and six extra live maps covered without a score-only fallback', () => {
  const covered = [...ACTIVE_MAP_IDS, ...extra];
  expect(new Set(covered).size).toBe(13);
  expect([...ALL_MAP_IDS].sort()).toEqual(covered.sort());
  for (const id of covered) expect(MAPS_BY_ID[id].scoreOnly, id).not.toBe(true);
});

it.each(extra)(
  'extended map balance at 60fps: %s',
  map => { assertBalancedMaps([map]); },
  90_000,
);
