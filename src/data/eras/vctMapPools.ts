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
  week?: number;
  sourceId?: string;
}
interface VerifiedPool {
  id: string;
  scope: PoolScope;
  maps: readonly OfficialMapId[];
  competitionPatch?: string;
  competitionPatches?: readonly string[];
  weeks?: readonly number[];
  source: string;
  corroboratingSource?: string;
  section: string;
}

const pdf = (file: string, folder = 'news_live') => `https://cdn.sanity.io/files/dsfx7636/${folder}/${file}.pdf`;
const global = (year: Year, event: Event): PoolScope => ({ year, event, region: 'global' });

const early2024 = ['ascent', 'bind', 'breeze', 'icebox', 'lotus', 'split', 'sunset'] as const;
const group2024 = ['ascent', 'bind', 'haven', 'icebox', 'lotus', 'split', 'sunset'] as const;
const playoffs2024 = ['abyss', 'ascent', 'bind', 'haven', 'icebox', 'lotus', 'sunset'] as const;
const kickoff2025 = ['abyss', 'bind', 'fracture', 'haven', 'lotus', 'pearl', 'split'] as const;
const stage12025 = ['ascent', 'fracture', 'haven', 'icebox', 'lotus', 'pearl', 'split'] as const;
const stage22025 = ['ascent', 'bind', 'corrode', 'haven', 'icebox', 'lotus', 'sunset'] as const;
const kickoff2026 = ['abyss', 'bind', 'breeze', 'corrode', 'haven', 'pearl', 'split'] as const;
const group12026 = ['bind', 'breeze', 'fracture', 'haven', 'lotus', 'pearl', 'split'] as const;
const playoffs12026 = ['ascent', 'breeze', 'fracture', 'haven', 'lotus', 'pearl', 'split'] as const;
const group22026 = ['split', 'summit', 'sunset', 'haven', 'lotus', 'ascent', 'breeze'] as const;
const playoffs22026 = ['split', 'summit', 'sunset', 'haven', 'lotus', 'ascent', 'abyss'] as const;

// VLR's series-level veto (including bans and the decider) is available in the public VCT Reference dataset.
// A shared map list is registered once per independently verified region and phase.
function recordedPool(year: Year, region: Exclude<Region, 'global'>, event: Event, eventId: number,
  maps: readonly OfficialMapId[], phase?: PoolScope['phase'], details: Pick<VerifiedPool, 'weeks' | 'competitionPatch' | 'competitionPatches'> = {}): VerifiedPool {
  return {
    id: [year, region, event, phase, details.weeks ? `w${details.weeks.join('-')}` : undefined, 'v1'].filter(Boolean).join('-'),
    scope: { year, region, event, ...(phase ? { phase } : {}) }, maps, ...details,
    source: `https://vct-reference.com/events/vct-${year}-${region === 'cn' ? 'china' : region}-${event}-${eventId}`,
    corroboratingSource: `https://www.vlr.gg/event/matches/${eventId}/`,
    section: 'VLR 完整禁选记录与赛事地图统计',
  };
}

const verifiedPools: readonly VerifiedPool[] = [
  {
    id: '2024-emea-stage-1-v1',
    scope: {year:2024, region:'emea', event:'stage-1'},
    maps: ['ascent','bind','breeze','icebox','lotus','split','sunset'],
    source:'https://liquipedia.net/commons/images/4/40/VCT_2024_EMEA_Official_Competiton_Rulebook.pdf#page=19',
    competitionPatches: ['8.05', '8.07'],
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
    competitionPatch: '8.04',
  },
  {
    id: '2024-masters-shanghai-v1', scope: global(2024, 'masters-2'),
    maps: ['ascent', 'bind', 'breeze', 'icebox', 'lotus', 'split', 'sunset'],
    source: 'https://www.youtube.com/watch?v=8xXQ1UZ8RBU',
    corroboratingSource: 'https://www.youtube.com/watch?v=Sdh0_KFP9mY',
    section: 'Riot Brazil official Grand Final and Swiss Day 5 map chapters; all seven maps were played',
    competitionPatch: '8.09',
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
    source: pdf('853323dba79d0fd4ba37124c59a883406dbedf3c', 'news'), section: '6. Map Pool', competitionPatch: '10.02',
  },
  {
    id: '2025-masters-toronto-v1', scope: global(2025, 'masters-2'),
    maps: ['ascent', 'haven', 'icebox', 'lotus', 'pearl', 'split', 'sunset'],
    source: pdf('8fbec2a81955a1ebd38d9803a2cd53d85aa897ac'), section: '6. Map Pool', competitionPatch: '10.10',
  },
  {
    id: '2025-champions-paris-v1', scope: global(2025, 'champions'),
    maps: ['abyss', 'ascent', 'bind', 'corrode', 'haven', 'lotus', 'sunset'], competitionPatch: '11.05',
    source: 'https://vct-reference.com/events/vct-2025-champions-2283',
    corroboratingSource: 'https://www.vlr.gg/542272/tbd-valorant-champions-2025-gf',
    section: '34 场小组及淘汰赛的完整禁选和比赛版本',
  },
  {
    id: '2025-emea-stage-1-v1', scope: { year: 2025, region: 'emea', event: 'stage-1' },
    maps: ['ascent', 'fracture', 'haven', 'icebox', 'lotus', 'pearl', 'split'],
    source: 'https://valorantesports.com/en-GB/news/vct-emea-stage-1-2025-primer-format-and-key-dates',
    competitionPatches: ['10.05', '10.06', '10.07', '10.08'],
    section: 'Map Pool Update (removals/additions); EMEA rules §4.6.6 (regular season)',
  },
  {
    id: '2025-emea-stage-2-v1', scope: { year: 2025, region: 'emea', event: 'stage-2' },
    maps: ['corrode', 'lotus', 'icebox', 'haven', 'bind', 'ascent', 'sunset'],
    source: 'https://valorantesports.com/en-GB/news/vct-emea-stage-2-2025-primer-format-and-key-dates',
    competitionPatch: '11.00',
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
    source: pdf('3ea5d7549c28b15fac416c99c39f081f8c8404cf'), section: '6. Map Pool', competitionPatch: '12.03',
  },
  {
    id: '2026-masters-london-v1', scope: global(2026, 'masters-2'),
    maps: ['split', 'fracture', 'haven', 'lotus', 'ascent', 'pearl', 'breeze'],
    source: pdf('80ee8bee3b971385a6c88ed96830cc81f8324ca9'), section: '6. Map Pool', competitionPatch: '12.10',
  },
  {
    id: '2026-champions-shanghai-v1', scope: global(2026, 'champions'),
    maps: ['split', 'summit', 'sunset', 'haven', 'lotus', 'ascent', 'abyss'],
    source: pdf('b476c425bfe9d5235d438ade60674e3e4cac36a9'), section: '7. Map Pool', competitionPatch: '13.05',
  },
  ...(['13.01', '13.02'] as const).map((patch): VerifiedPool => ({
    id: `2026-pacific-stage-2-regular-${patch}-v1`,
    scope: { year: 2026, region: 'pacific', event: 'stage-2', phase: 'regular', patch },
    maps: group22026, competitionPatch: patch,
    source: pdf('b57954435371bf64437ecf1f7b447f4ae1a65313'), section: '5. Map Pool',
    corroboratingSource: 'https://www.vlr.gg/698895/detonation-focusme-vs-paper-rex-vct-2026-pacific-stage-2-w2',
  })),
  ...([['americas', 1923], ['pacific', 1924], ['emea', 1925], ['cn', 1926]] as const).map(([region, id]) =>
    recordedPool(2024, region, 'kickoff', id, early2024, undefined, region === 'cn' ? {} : {competitionPatches: ['8.02', '8.03']})),
  recordedPool(2024, 'pacific', 'stage-1', 2002, early2024, undefined, {competitionPatches: ['8.05', '8.07']}),
  recordedPool(2024, 'americas', 'stage-1', 2004, early2024, undefined, {competitionPatches: ['8.05', '8.07']}),
  recordedPool(2024, 'cn', 'stage-1', 2006, early2024),
  ...([['pacific', 2005], ['emea', 2094]] as const).flatMap(([region, id]) => [
    recordedPool(2024, region, 'stage-2', id, early2024, 'regular', {weeks: [1], competitionPatch: '8.10'}),
    recordedPool(2024, region, 'stage-2', id, group2024, 'regular', {weeks: [2], competitionPatch: '8.11'}),
    recordedPool(2024, region, 'stage-2', id, group2024, 'regular', {weeks: [3, 4], competitionPatch: '9.00'}),
    recordedPool(2024, region, 'stage-2', id, playoffs2024, 'playoffs', {competitionPatch: '9.00'}),
  ]),
  recordedPool(2024, 'cn', 'stage-2', 2096, early2024, 'regular', {weeks: [1]}),
  recordedPool(2024, 'cn', 'stage-2', 2096, group2024, 'regular', {weeks: [2, 3, 4]}),
  recordedPool(2024, 'americas', 'stage-2', 2095, group2024, 'regular', {competitionPatches: ['8.11', '9.00']}),
  recordedPool(2024, 'americas', 'stage-2', 2095, playoffs2024, 'playoffs', {competitionPatch: '9.00'}),
  ...([['americas', 2274], ['pacific', 2277], ['emea', 2276], ['cn', 2275]] as const).map(([region, id]) =>
    recordedPool(2025, region, 'kickoff', id, kickoff2025, undefined, region === 'cn' ? {} : {competitionPatches: ['10.00', '10.01']})),
  recordedPool(2025, 'americas', 'stage-1', 2347, stage12025, undefined, {competitionPatches: ['10.05', '10.06', '10.07']}),
  recordedPool(2025, 'pacific', 'stage-1', 2379, stage12025, undefined, {competitionPatches: ['10.05', '10.06', '10.07']}),
  recordedPool(2025, 'americas', 'stage-2', 2501, stage22025, undefined, {competitionPatch: '11.00'}),
  recordedPool(2025, 'pacific', 'stage-2', 2500, stage22025, undefined, {competitionPatch: '11.00'}),
  ...([['americas', 2682], ['pacific', 2683], ['emea', 2684], ['cn', 2685]] as const).map(([region, id]) =>
    recordedPool(2026, region, 'kickoff', id, kickoff2026, undefined, region === 'cn' ? {} : {competitionPatch: '12.00'})),
  ...([['americas', 2860], ['pacific', 2775], ['emea', 2863]] as const).flatMap(([region, id]) => [
    recordedPool(2026, region, 'stage-1', id, group12026, 'regular', {
      competitionPatches: region === 'americas' ? ['12.06'] : ['12.05', '12.06'],
    }),
    recordedPool(2026, region, 'stage-1', id, playoffs12026, 'playoffs', {competitionPatch: '12.08'}),
  ]),
  {
    ...recordedPool(2026, 'cn', 'stage-1', 2864, group12026, 'regular', { competitionPatch: '12.05' }),
    source: 'https://wiki.biligame.com/valorant/VCT/CN/2026/Stage1',
    section: '常规赛比赛版本与图池，34 场禁选和完赛图交叉核对',
  },
  {
    ...recordedPool(2026, 'cn', 'stage-1', 2864, playoffs12026, 'playoffs', { competitionPatch: '12.08' }),
    source: 'https://bbs.hupu.com/638907728.html',
    section: '赛方公告更换 Bind 为 Ascent，14 场完赛图交叉核对',
  },
  ...([['americas', 2977], ['emea', 2976]] as const).map(([region, id]) =>
    recordedPool(2026, region, 'stage-2', id, group22026, 'regular', {competitionPatch: '13.01'})),
  ...([['americas', 2977], ['pacific', 2776], ['emea', 2976]] as const).map(([region, id]) =>
    recordedPool(2026, region, 'stage-2', id, playoffs22026, 'playoffs', {competitionPatch: '13.04'})),
  recordedPool(2026, 'cn', 'stage-2', 2978, group22026),
];

export type MapPoolResolution =
  | { status: 'unverified'; scope: PoolScope }
  | { status: 'missing-maps'; pool: VerifiedPool; missing: readonly OfficialMapId[] }
  | { status: 'ready'; pool: VerifiedPool; playable: readonly MapId[] };

/** Only a matching scope can supply the named veto maps. */
export function resolveVctMapPool(scope: PoolScope): MapPoolResolution {
  // A whole-event record applies to its phases. A split record never supplies
  // rules for an unspecified phase/patch or an adjacent event. An explicit
  // conflicting patch cannot use a whole-event record with a known patch.
  // For 2025 EMEA 511577, the two played maps agree with Riot's published pool.
  // The VLR veto header disagrees with both sources and does not set the pool.
  const candidates = verifiedPools.filter(({ scope: v, competitionPatch, competitionPatches, weeks }) =>
    v.year === scope.year && v.region === scope.region && v.event === scope.event &&
    (v.phase === undefined || v.phase === scope.phase) &&
    (v.patch === undefined || v.patch === scope.patch) &&
    (scope.patch === undefined || scope.patch === competitionPatch || competitionPatches?.includes(scope.patch)) &&
    (!weeks || (scope.week !== undefined ? weeks.includes(scope.week) : scope.patch !== undefined)),
  );
  const specificity = ({ scope: s, weeks }: VerifiedPool) => Number(s.phase !== undefined) + Number(s.patch !== undefined) + Number(weeks !== undefined);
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
