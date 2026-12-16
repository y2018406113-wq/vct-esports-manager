import { it } from 'vitest';
import { assertBalancedMaps } from './assertBalancedMaps';

it.each(['ascent', 'fracture', 'pearl', 'split', 'breeze', 'icebox'] as const)(
  'extended map balance at 60fps: %s',
  map => { assertBalancedMaps([map]); },
  90_000,
);
