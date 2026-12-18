import type { Player, Team } from '../types';
import { createSeededRng } from '../engine/SeededRng';
import births from './playerBirthYears2026.json';
import { publishedBirth } from './playerBiographies';

type Review = readonly [ovrCap: number, potCap: number];
/** Reviewed opening ratings for the career game, not an edit to the frozen V2.3 source or historical evidence. */
export const PROSPECT_2026_CAPS: Readonly<Record<string, Review>> = {
  'xlg-zeus': [86, 96], 'tyl-splash': [85, 95], 'ns-xross': [83, 94],
  'sen-canezerra': [85, 95], 'g2-sato': [87, 96], 'lev-neon': [87, 96],
  'lev-erde': [86, 95], 'lev-lukxo': [87, 95], 'loud-tkzin': [86, 94],
  '100t-timotino': [87, 96], 'vit-sayonara': [84, 94], 'tl-wayne': [86, 94],
  'tl-gsr': [85, 95], 'tl-kachoww': [84, 94], 'bbl-lar0k': [86, 95],
  'bbl-loita': [86, 95], 'm8-kozzy': [83, 94], 'gs-zeask': [85, 95], 'mmm-tr0ma': [87, 95],
};
const classicByVlr = new Map(births.map(p => [p.vlr, p.id]));
const skillKeys = ['aim', 'gameSense', 'clutch', 'utility', 'composure'] as const;
export const prospectStableId = (p: Player) => p.id.split(':p:').at(-1)!;
function reviewId(p: Player) {
  const key = prospectStableId(p);
  return key.startsWith('vlr-') ? classicByVlr.get(key) ?? key : key;
}

export function calibrateOpeningProspect(p: Player, year: number): Player {
  if (year !== 2026 || p.customProfile) return p;
  const id = reviewId(p), cap = Object.prototype.hasOwnProperty.call(PROSPECT_2026_CAPS, id) ? PROSPECT_2026_CAPS[id] : undefined;
  if (!cap) return p;
  const birth = publishedBirth(p);
  const birthYear = p.development?.birthYear ?? birth?.year;
  if (birthYear == null || year - birthYear > 19) return p;
  const oldPotential = p.development?.potential ?? Math.min(99, p.rating + 8 + Math.floor(createSeededRng('profile/' + prospectStableId(p))() * 9));
  const [ratingCap, peakCap] = cap;
  const rating = Math.min(p.rating, ratingCap);
  const potential = Math.max(rating, Math.min(oldPotential, peakCap));
  // Secondary skills, not age or role, carry most of a graded OVR reduction.
  const correction = Math.ceil((p.rating - rating) * 0.62);
  const develop = { birthYear, potential, simulatedAge: p.development?.simulatedAge ?? false };
  if (id === 'vit-sayonara') {
    return { ...p, rating,
      aim: Math.min(p.aim, 89), gameSense: Math.min(p.gameSense, 82), clutch: Math.min(p.clutch, 81),
      utility: Math.min(p.utility, 79), composure: Math.min(p.composure, 83),
      iglReading: Math.min(p.iglReading ?? 76, 76), iglCalling: Math.min(p.iglCalling ?? 75, 75),
      ...(p.marketValue === p.rating * 1800 ? { marketValue: rating * 1800 } : {}),
      development: develop,
    };
  }
  return { ...p, rating,
    aim: p.aim - Math.ceil(correction * 0.45),
    gameSense: p.gameSense - correction, clutch: p.clutch - correction,
    utility: p.utility - Math.ceil(correction * 0.55), composure: p.composure - correction,
    ...(p.marketValue === p.rating * 1800 ? { marketValue: rating * 1800 } : {}),
    development: develop,
  };
}
export function calibrateOpeningTeam(team: Team, year: number): Team {
  return year === 2026 ? { ...team,
    roster: team.roster.map(p => calibrateOpeningProspect(p, year)),
    ...(team.reserves ? { reserves: team.reserves.map(p => calibrateOpeningProspect(p, year)) } : {}),
  } : team;
}
/** Only apply the opening policy to an untouched published face; workshop/evolved values are not retroactively nerfed. */
export function migrateOpeningProspect(p: Player, basis: Player | undefined, year: number) {
  if (!basis || p.customProfile || p.development?.editorGrowth || reviewId(p) !== reviewId(basis) || p.rating !== basis.rating ||
      !skillKeys.every(k => p[k] === basis[k]) ||
      p.iglCalling !== basis.iglCalling || p.iglReading !== basis.iglReading) return p;
  return calibrateOpeningProspect(p, year);
}
