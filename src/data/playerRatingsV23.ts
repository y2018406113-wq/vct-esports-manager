import type { PlayerAttributes, PlayerRole } from '../types';
import snapshot from './ratings2026.v23.json';

export const CLASSIC_RATINGS_VERSION = 'v2.3' as const;
export const RATING_DIMENSIONS = ['aim', 'gameSense', 'clutch', 'utility', 'composure'] as const;

interface RatedStarter {
  handle: string;
  stats: PlayerAttributes;
  raw: number; // Scheme B, in hundredths of a point.
  overall: number;
  intlRounds: number;
}

const starters: Readonly<Record<string, RatedStarter>> = snapshot;
const referencePlayers = Object.values(starters);
const weights = {
  Duelist: [50, 17, 11, 12, 10],
  Initiator: [38, 23, 11, 18, 10],
  Controller: [38, 20, 11, 19, 12],
  Sentinel: [38, 22, 15, 15, 10],
  Flex: [38, 21, 13, 16, 12],
  IGL: [38, 23, 14, 12, 13],
} as const;
const bands = [[93, 96, 0.04], [88, 92, 0.176], [81, 87, 0.477], [72, 80, 0.307]] as const;

export function starterRatingV23(id: string): RatedStarter | undefined {
  return Object.prototype.hasOwnProperty.call(starters, id) ? starters[id] : undefined;
}

export function schemeBRaw(attrs: PlayerAttributes & { role: PlayerRole }, isIgl: boolean): number {
  const applied = weights[isIgl ? 'IGL' : attrs.role];
  return RATING_DIMENSIONS.reduce((raw, dim, index) => raw + attrs[dim] * applied[index]!, 0);
}

function nearestEven(value: number): number {
  const floor = Math.floor(value);
  return value - floor === 0.5 && floor % 2 === 0 ? floor : Math.round(value);
}

// Solo edits use the fixed V2.3 reference cohort, replacing just this player's
// own baseline observation. Other players' ratings and the source table never move.
export function projectV23Edit(id: string, attrs: PlayerAttributes & { role: PlayerRole }, isIgl: boolean): number | undefined {
  const source = starterRatingV23(id);
  if (!source) return;
  const raw = schemeBRaw(attrs, isIgl);
  if (raw === source.raw) return source.overall;
  const candidate = { ...source, raw };
  const order = referencePlayers.map(row => row === source ? candidate : row)
    .sort((a, b) => b.raw - a.raw || (a.handle < b.handle ? -1 : a.handle > b.handle ? 1 : 0));
  const counts = bands.map(([, , fraction]) => nearestEven(order.length * fraction));
  counts[2]! += order.length - counts.reduce((sum, count) => sum + count, 0);
  const top = order.filter(row => row.intlRounds >= 100).slice(0, counts[0]);
  const rest = order.filter(row => !top.includes(row));
  const second = counts[1]!;
  const thirdEnd = second + counts[2]!;
  const quotas = [top, rest.slice(0, second), rest.slice(second, thirdEnd), rest.slice(thirdEnd)];
  const bandIndex = quotas.findIndex(group => group.includes(candidate));
  const group = quotas[bandIndex]!;
  const [lo, hi] = bands[bandIndex]!;
  const first = group.findIndex(row => row.raw === raw);
  const tied = group.filter(row => row.raw === raw).length;
  const meanPosition = first + (tied - 1) / 2;
  const uncapped = nearestEven(hi - (meanPosition / Math.max(1, group.length - 1)) * (hi - lo));
  return Math.min(uncapped, source.intlRounds >= 100 ? 96 : source.intlRounds > 0 ? 92 : 90);
}
