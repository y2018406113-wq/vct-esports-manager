import type { MapId } from '../../types';
import { isPlayableMapId } from '../maps/seriesPool';

export type OfficialMapId = MapId | 'breeze' | 'fracture' | 'icebox' | 'pearl' | 'split';
type Year = 2024 | 2025 | 2026 | 2027;
type Event = 'kickoff' | 'stage-1' | 'stage-2' | 'masters-1' | 'masters-2' | 'champions'
  | 'open-1' | 'open-2' | 'play-in-1' | 'play-in-2' | 'cup-1' | 'cup-2';
type Region = 'global' | 'americas' | 'emea' | 'pacific' | 'cn';
export interface PoolScope {
  year: Year;
  event: Event;
  region: Region;
  /** Require an exact phase and/or patch match for split rulebooks. */
  phase?: 'regular' | 'playoffs';
  patch?: string;
}
interface VerifiedPool {
  id: string;
  scope: PoolScope;
  maps: readonly OfficialMapId[];
  competitionPatch?: string;
  source: string;
  corroboratingSource?: string;
  section: string;
}

const pdf = (file: string, folder = 'news_live') => `https://cdn.sanity.io/files/dsfx7636/${folder}/${file}.pdf`;
const global = (year: Year, event: Event): PoolScope => ({ year, event, region: 'global' });

const verifiedPools: readonly VerifiedPool[] = [
  {
    id: '2024-emea-stage-1-v1',
    scope: {year:2024, region:'emea', event:'stage-1'},
    maps: ['ascent','bind','breeze','icebox','lotus','split','sunset'],
    source:'https://liquipedia.net/commons/images/4/40/VCT_2024_EMEA_Official_Competiton_Rulebook.pdf#page=19',
    section:'Riot EMEA Official Competition Ruleset §4.6',
  },
  {
    id: '2024-cn-stage-2-playoffs-v1',
    scope: { year: 2024, region: 'cn', event: 'stage-2', phase: 'playoffs' },
    competitionPatch: '9.00',
    maps: ['abyss', 'ascent', 'bind', 'haven', 'icebox', 'lotus', 'sunset'],
    source: 'https://www.sina.cn/news/detail/5053630288496273.html',
    section: 'Official VCT CN announcement (mirrored): July 16 playoffs, patch and seven maps',
  },
  {
    id: '2024-masters-madrid-v1', scope: global(2024, 'masters-1'),
    maps: ['ascent', 'bind', 'breeze', 'icebox', 'lotus', 'split', 'sunset'],
    source: 'https://www.youtube.com/watch?v=U36AvhtNtmg',
    corroboratingSource: 'https://www.youtube.com/watch?v=BAO_TOeNmDg',
    section: 'Riot Japan official Grand Final and Lower Final map chapters; all seven maps were played',
  },
  {
    id: '2024-masters-shanghai-v1', scope: global(2024, 'masters-2'),
    maps: ['ascent', 'bind', 'breeze', 'icebox', 'lotus', 'split', 'sunset'],
    source: 'https://www.youtube.com/watch?v=8xXQ1UZ8RBU',
    corroboratingSource: 'https://www.youtube.com/watch?v=Sdh0_KFP9mY',
    section: 'Riot Brazil official Grand Final and Swiss Day 5 map chapters; all seven maps were played',
  },
  {
    id: '2024-champions-seoul-v1', scope: global(2024, 'champions'),
    competitionPatch: '9.02',
    maps: ['abyss', 'ascent', 'bind', 'haven', 'icebox', 'lotus', 'sunset'],
    source: pdf('ecf0c2a456ac39779282b3ce00e406053b27f140', 'news'), section: '5. Competitive Patch; 6. Map Pool',
  },
  {
    id: '2025-masters-bangkok-v1', scope: global(2025, 'masters-1'),
    maps: ['abyss', 'bind', 'haven', 'fracture', 'lotus', 'pearl', 'split'],
    source: pdf('853323dba79d0fd4ba37124c59a883406dbedf3c', 'news'), section: '6. Map Pool',
  },
  {
    id: '2025-masters-toronto-v1', scope: global(2025, 'masters-2'),
    maps: ['ascent', 'haven', 'icebox', 'lotus', 'pearl', 'split', 'sunset'],
    source: pdf('8fbec2a81955a1ebd38d9803a2cd53d85aa897ac'), section: '6. Map Pool',
  },
  {
    id: '2025-emea-stage-1-v1', scope: { year: 2025, region: 'emea', event: 'stage-1' },
    maps: ['ascent', 'fracture', 'haven', 'icebox', 'lotus', 'pearl', 'split'],
    source: 'https://valorantesports.com/en-GB/news/vct-emea-stage-1-2025-primer-format-and-key-dates',
    section: 'Map Pool Update (removals/additions); EMEA rules §4.6.6 (regular season)',
  },
  {
    id: '2025-emea-stage-2-v1', scope: { year: 2025, region: 'emea', event: 'stage-2' },
    maps: ['corrode', 'lotus', 'icebox', 'haven', 'bind', 'ascent', 'sunset'],
    source: 'https://valorantesports.com/en-GB/news/vct-emea-stage-2-2025-primer-format-and-key-dates',
    section: 'Patch and Map Pool',
  },
  {
    id: '2025-cn-stage-1-v1', scope: { year: 2025, region: 'cn', event: 'stage-1' },
    maps: ['ascent', 'fracture', 'haven', 'icebox', 'lotus', 'pearl', 'split'],
    source: 'https://vct-reference.com/events/vct-2025-china-stage-1-2359',
    corroboratingSource: 'https://www.vlr.gg/473244/xi-lai-gaming-vs-bilibili-gaming-champions-tour-2025-china-stage-1-gf/?pmt=1',
    section: 'Full event map table (regular season and playoffs, Mar 13 - May 4): all 105 maps fall on exactly these seven - Fracture 20, Lotus 19, Pearl 16, Icebox 15, Haven 14, Split 13, Ascent 8; vlr.gg grand-final veto also lists Ascent as the fifth map',
  },
  {
    id: '2025-cn-stage-2-v1', scope: { year: 2025, region: 'cn', event: 'stage-2' },
    maps: ['corrode', 'lotus', 'icebox', 'haven', 'bind', 'ascent', 'sunset'],
    source: 'https://vct-reference.com/events/vct-2025-china-stage-2-2499',
    section: 'Full event map table (regular season and playoffs, Jul 3 - Aug 24): all 110 maps fall on exactly these seven - Lotus 23, Haven 20, Sunset 17, Ascent 15, Corrode 13, Icebox 11, Bind 11',
  },
  {
    id: '2026-masters-santiago-v1', scope: global(2026, 'masters-1'),
    maps: ['abyss', 'breeze', 'bind', 'corrode', 'haven', 'pearl', 'split'],
    source: pdf('3ea5d7549c28b15fac416c99c39f081f8c8404cf'), section: '6. Map Pool',
  },
  {
    id: '2026-masters-london-v1', scope: global(2026, 'masters-2'),
    maps: ['split', 'fracture', 'haven', 'lotus', 'ascent', 'pearl', 'breeze'],
    source: pdf('80ee8bee3b971385a6c88ed96830cc81f8324ca9'), section: '6. Map Pool',
  },
  {
    id: '2026-champions-shanghai-v1', scope: global(2026, 'champions'),
    maps: ['split', 'summit', 'sunset', 'haven', 'lotus', 'ascent', 'abyss'],
    source: pdf('b476c425bfe9d5235d438ade60674e3e4cac36a9'), section: '7. Map Pool',
  },
  ...(['13.01', '13.02'] as const).map((patch): VerifiedPool => ({
    id: `2026-pacific-stage-2-regular-${patch}-v1`,
    scope: { year: 2026, region: 'pacific', event: 'stage-2', phase: 'regular', patch },
    maps: ['split', 'summit', 'sunset', 'haven', 'lotus', 'ascent', 'breeze'],
    source: pdf('b57954435371bf64437ecf1f7b447f4ae1a65313'), section: '5. Map Pool',
  })),
];

export type MapPoolResolution =
  | { status: 'unverified'; scope: PoolScope }
  | { status: 'missing-maps'; pool: VerifiedPool; missing: readonly OfficialMapId[] }
  | { status: 'ready'; pool: VerifiedPool; playable: readonly MapId[] };

/** No eligible snapshot means the strict historical match cannot start. */
export function resolveVctMapPool(scope: PoolScope): MapPoolResolution {
  // A whole-event record applies to its phases. A split record never supplies
  // rules for an unspecified phase/patch or an adjacent event. An explicit
  // conflicting patch cannot use a whole-event record with a known patch.
  const candidates = verifiedPools.filter(({ scope: v, competitionPatch }) =>
    v.year === scope.year && v.region === scope.region && v.event === scope.event &&
    (v.phase === undefined || v.phase === scope.phase) &&
    (v.patch === undefined || v.patch === scope.patch) &&
    (scope.patch === undefined || competitionPatch === undefined || scope.patch === competitionPatch),
  );
  const specificity = ({ scope: s }: VerifiedPool) => Number(s.phase !== undefined) + Number(s.patch !== undefined);
  candidates.sort((a, b) => specificity(b) - specificity(a));
  const [pool, runnerUp] = candidates;
  if (!pool || (runnerUp && specificity(pool) === specificity(runnerUp))) {
    return { status: 'unverified', scope };
  }
  const unique = new Set(pool.maps);
  if (pool.maps.length !== 7 || unique.size !== 7) throw new Error(`Invalid official map pool: ${pool.id}`);
  const missing = pool.maps.filter((map) => !isPlayableMapId(map));
  if (missing.length) return { status: 'missing-maps', pool, missing };
  return { status: 'ready', pool, playable: pool.maps.filter(isPlayableMapId) };
}
