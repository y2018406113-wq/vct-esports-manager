import type { HoloFocus, HoloFrame } from './projection';
import type { TacticalMapData } from '../../../types';

export function createHoloStage(
  host: HTMLDivElement, labelLayer: HTMLDivElement, map: TacticalMapData,
  onUnavailable: () => void, onFocusChange?: (focus: HoloFocus) => void,
): { update: (frame: HoloFrame) => void; focus: (site: HoloFocus) => void; dispose: () => void };
