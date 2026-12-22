import { REGION_IDS } from '../data';
import type { BracketFeed, BracketSide, HistoricalYear, RegionId, ScheduleMatch, Team } from '../types';
import { clubKey } from './dynasty';
import { generateKickoffRegionBracket, makeBracketMatch } from './tournamentEngine';

// Prior Champions fields give the first-round byes in a fresh save.
// https://valorantesports.com/en-SG/valorantesports/news/everything-you-need-to-know-champions-seoul
// https://valorantesports.com/en-US/tournament/113482263742879102/overview
const ARCHIVE_BYES = {
  2025: {
    CN: ['edg', 'fpx', 'te', 'blg'],
    Pacific: ['gen', 'drx', 'prx', 'talon'],
    Americas: ['lev', 'g2', 'kru', 'sen'],
    EMEA: ['fnc', 'vit', 'th', 'fut'],
  },
  2026: {
    CN: ['blg', 'xlg', 'edg', 'drg'],
    Pacific: ['prx', 't1', 'rrq', 'drx'],
    Americas: ['g2', 'sen', 'mibr', 'nrg'],
    EMEA: ['fnc', 'tl', 'th', 'gx'],
  },
} satisfies Record<2025 | 2026, Record<RegionId, string[]>>;

type Source = `S${number}` | `W${number}` | `L${number}`;
type ResolvedSource = string | BracketFeed | null;

// M01–M30 follow Riot's published routing. S/W/L identify seeds, winners and losers.
// https://owcdn.net/img/692f63944aec4.jpg
// https://valorantesports.com/en-gb/news/vct-emea-2026-kickoff-primer
const TRIPLE_ELIMINATION: ReadonlyArray<readonly [BracketSide, number, Source, Source]> = [
  ['UPPER', 1, 'S8', 'S9'], ['UPPER', 1, 'S5', 'S12'],
  ['UPPER', 1, 'S7', 'S10'], ['UPPER', 1, 'S6', 'S11'],
  ['UPPER', 2, 'S1', 'W1'], ['UPPER', 2, 'S4', 'W2'],
  ['UPPER', 2, 'S2', 'W3'], ['UPPER', 2, 'S3', 'W4'],
  ['MIDDLE', 3, 'L1', 'L8'], ['MIDDLE', 3, 'L2', 'L7'],
  ['MIDDLE', 3, 'L3', 'L6'], ['MIDDLE', 3, 'L4', 'L5'],
  ['MIDDLE', 4, 'W9', 'W10'], ['MIDDLE', 4, 'W11', 'W12'],
  ['LOWER', 5, 'L9', 'L10'], ['LOWER', 5, 'L11', 'L12'],
  ['LOWER', 6, 'W15', 'L14'], ['LOWER', 6, 'W16', 'L13'],
  ['UPPER', 4, 'W5', 'W6'], ['UPPER', 4, 'W7', 'W8'],
  ['MIDDLE', 5, 'W13', 'L19'], ['MIDDLE', 5, 'W14', 'L20'],
  ['LOWER', 7, 'W17', 'L21'], ['LOWER', 7, 'W18', 'L22'],
  ['UPPER', 9, 'W19', 'W20'], ['MIDDLE', 8, 'W21', 'W22'],
  ['LOWER', 8, 'W23', 'W24'], ['LOWER', 9, 'W27', 'L26'],
  ['MIDDLE', 10, 'W26', 'L25'], ['LOWER', 11, 'W28', 'L29'],
];

function tripleElimination(region: RegionId, seeds: string[], year = 2026): ScheduleMatch[] {
  const id = (number: number) => `hist-${year}:ko-${region.toLowerCase()}-m${number}`;
  const byes = new Map<Source, ResolvedSource>();
  const resolve = (source: Source): ResolvedSource => {
    if (byes.has(source)) return byes.get(source) ?? null;
    const number = Number(source.slice(1));
    if (source.startsWith('S')) return seeds[number - 1] ?? null;
    return { matchId: id(number), result: source.startsWith('W') ? 'winner' : 'loser' };
  };
  const label = (source: Exclude<ResolvedSource, null>) => typeof source === 'string'
    ? `#${seeds.indexOf(source) + 1} 种子`
    : `M${source.matchId.split('-m').at(-1)} ${source.result === 'winner' ? '胜者' : '败者'}`;

  const routing: typeof TRIPLE_ELIMINATION = year >= 2027
    ? [...TRIPLE_ELIMINATION, ['FINAL', 12, 'W25', 'W29']]
    : TRIPLE_ELIMINATION;
  return routing.flatMap(([side, round, first, second], index) => {
    const number = index + 1;
    const a = resolve(first);
    const b = resolve(second);
    if (!a || !b) {
      byes.set(`W${number}`, a ?? b);
      byes.set(`L${number}`, null);
      return [];
    }
    const slot = number === 25 ? 'UB_F' : number === 29 ? 'MB_F' : number === 30 ? 'LB_F' : number === 31 ? 'GF' : undefined;
    const match = makeBracketMatch({
      idPrefix: id(number), stage: 'KICKOFF', tournamentId: 'KICKOFF', region, side, round,
      bestOf: slot ? 5 : 3,
      teamAId: typeof a === 'string' ? a : null, teamBId: typeof b === 'string' ? b : null,
      teamASeedLabel: label(a), teamBSeedLabel: label(b),
    });
    return [{
      ...match, bracketSlot: slot,
      bracketFeeds: [typeof a === 'string' ? null : a, typeof b === 'string' ? null : b] as ScheduleMatch['bracketFeeds'],
    }];
  });
}

// 22 December draw: exact 2027 CN seed slots, independent of roster strength.
const CN_2027_DRAW = ['jdg', 'tyloo', 'xlg', 'edg', 'drg', 'aq', 'te', 'nova', 'wbg', 'blg', 'ag', 'at'] as const;

/** Future seasons reuse the routing but seed via the preceding Champions field. */
export function kickoff2027(year: number, teams: Record<string, Team>, previousQualifiers: readonly string[] = [], openingDraw = false): Record<RegionId, ScheduleMatch[]> {
  if (year < 2027) throw new Error('2027 Kickoff requires the new format');
  return Object.fromEntries(REGION_IDS.map(region => {
    const field = Object.values(teams).filter(t => t.region === region);
    if (field.length !== 12) throw new Error(`Kickoff ${year} ${region}: expected 12 teams, found ${field.length}`);
    const byClub = new Map(field.map(t => [clubKey(t.id), t.id]));
    const draw = openingDraw && year === 2027 && region === 'CN'
      ? CN_2027_DRAW.map(key => byClub.get(key))
      : [];
    const previous = previousQualifiers.map(key => byClub.get(clubKey(key))).filter((id): id is string => !!id);
    const seeds = draw.length === 12 && draw.every((id): id is string => !!id)
      ? draw
      : [...new Set([...previous, ...field.map(t => t.id).sort()])].slice(0, 12);
    return [region, tripleElimination(region, seeds, year)];
  })) as Record<RegionId, ScheduleMatch[]>;
}

export function historicalKickoff(
  year: HistoricalYear,
  teams: Record<string, Team>,
  previousQualifiers: readonly string[] = [],
): Record<RegionId, ScheduleMatch[]> | null {
  if (year !== 2025 && year !== 2026) return null;
  return Object.fromEntries(REGION_IDS.map((region) => {
    // ULF attended Kickoff but has no usable roster in the archive. Eternal Fire joined for Stage 1.
    const field = Object.values(teams).filter((team) =>
      team.region === region && !(year === 2026 && team.id === 'hist-2026:ef'));
    const available = new Set(field.map((team) => team.id));
    const byes = [...new Set([...previousQualifiers.map(clubKey), ...ARCHIVE_BYES[year][region]]
      .map((club) => `hist-${year}:${club}`).filter((id) => available.has(id)))].slice(0, 4);
    const seeds = [...byes, ...field.map((team) => team.id).filter((id) => !byes.includes(id)).sort()];
    return [region, year === 2026 ? tripleElimination(region, seeds) :
      generateKickoffRegionBracket(region, teams, seeds).map((match) => ({ ...match, id: `hist-${year}:${match.id}` }))];
  })) as Record<RegionId, ScheduleMatch[]>;
}
