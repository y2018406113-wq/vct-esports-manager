import type { HistoricalCareerMeta, HistoricalYear, RegionId, ScheduleMatch, SeasonGroup, Team } from '../../types';
import { canonicalAgentId } from '../agentCatalog';
import { calibrateEdition2026 } from '../roleCalibration';
import { ACTIVE_MAP_IDS } from '../maps';
import { completeMapProfile } from '../maps/simulationProfiles';
import { REGION_IDS } from '../regions';
import { withPlayerResidency } from '../residency';
import { computeLegacyPlayerRating } from '../teams2026';

export const SEASON_YEARS = [2024, 2025, 2026, 2027] as const;
export type { HistoricalCareerMeta, HistoricalYear } from '../../types';
export type ArchivedSeasonYear = (typeof SEASON_YEARS)[number];
export type CoachingEdition = 'classic' | ArchivedSeasonYear;
export const SIMULATED_DYNASTY = 'dynasty-sim-v1';
export type RegistrationConfidence = 'verified' | 'incomplete' | 'projected';

export interface HistoricalFixtureData {
  sourceId: string;
  a: string;
  b: string;
  week: number;
  date?: string;
  sourceUrl: string;
  bestOf: 3 | 5;
}

export interface HistoricalStageData {
  stage: 1 | 2;
  confidence: 'verified' | 'partial';
  fixtures: HistoricalFixtureData[];
  groupAssignments?: Record<string, SeasonGroup>;
  groups?: Record<string, SeasonGroup>;
  roundRobin?: 'cross-group' | 'within-group';
}

export interface ConfirmedFutureClub {
  id:string;
  name:string;
  qualification?:string;
  sourceUrl?:string;
  announcedRoster?:Array<{handle:string;preseasonProjection?:{basedOnSeason:number;estimateOVR:number}|null}> | null;
  rosterSourceUrls?:string[];
}

export interface HistoricalRegionData {
  region: RegionId;
  registration: RegistrationConfidence;
  teams: Team[];
  stages: HistoricalStageData[];
  expectedTeamCount?: number;
  confirmedClubs?: ConfirmedFutureClub[];
  note?: string;
  sources?: string[];
}

export interface HistoricalSeasonData {
  year: HistoricalYear;
  version: string;
  label: string;
  regions: HistoricalRegionData[];
}

type ReadyStage = { fixtures: ScheduleMatch[]; groups: Record<string, SeasonGroup> };
export type HistoricalRegionStatus = {
  region: RegionId;
  label: string;
  registration: RegistrationConfidence;
  reportedTeamCount: number;
  expectedTeamCount: number | null;
  clubLabels: string[];
  confirmedClubs: ConfirmedFutureClub[];
  teams: Team[];
  reason?: string;
  stage1?: ReadyStage;
  stage2?: ReadyStage;
};
export type HistoricalEditionStatus = {
  year: HistoricalYear;
  version: string | null;
  label: string;
  regions: HistoricalRegionStatus[];
  playableTeams: Team[];
};
type HistoricalTeam = Team & { roster: Array<Team['roster'][number] & { allowInferredTraits: false }> };

const sourceFiles = import.meta.glob<unknown>('./season-*.json', { eager: true, import: 'default' });
const prefix = (year: HistoricalYear, bare: string) => `hist-${year}:${bare}`;
export const isArchivedSeasonYear = (value: number): value is ArchivedSeasonYear => SEASON_YEARS.some((year) => year === value);
const slugIsSafe = (id: string) => /^[a-z0-9][a-z0-9_-]{0,79}$/i.test(id);
const validNumber = (n: number) => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 100;
const isGroup = (g: string) => g === 'Alpha' || g === 'Omega';
const attributes = ['aim', 'gameSense', 'clutch', 'utility', 'composure'] as const;

export function parseHistoricalYear(id: string): HistoricalYear | null {
  const found = /^hist-(\d{4}):/.exec(id);
  const year = Number(found?.[1]);
  return Number.isInteger(year) && year >= 2024 ? year : null;
}

export function hasHistoricalFixtureMatchId(id: string): boolean {
  return parseHistoricalYear(id) !== null;
}

function assert(condition: unknown, reason: string): asserts condition {
  if (!condition) throw new Error(reason);
}

function expectedMembership(year: HistoricalYear, r?: HistoricalRegionData): number | null {
  if (year === 2024) return 11;
  if (year === 2025 || year === 2026) return 12;
  return r && Number.isInteger(r.expectedTeamCount) && r.expectedTeamCount! > 1 ? r.expectedTeamCount! : null;
}

function checkTeam(team: Team, region: RegionId): void {
  assert(team && typeof team.id === 'string' && slugIsSafe(team.id) && team.region === region, '队伍 ID 或赛区不一致');
  assert(typeof team.name === 'string' && team.name.length && typeof team.shortName === 'string' && team.shortName.length, '队名不可用');
  assert(isGroup(team.group) && Number.isFinite(team.budget) && team.budget >= 0, '队伍分组或参数不完整');
  assert(validNumber(team.attackRating) && validNumber(team.defenseRating), '队伍模拟参数未提供');
  assert(team.mapMastery && ACTIVE_MAP_IDS.every((map) => validNumber(team.mapMastery[map])), '通用图池的模拟参数未提供');
  assert(Array.isArray(team.roster) && team.roster.length === 5, '尚未锁定五人首发');
  const ids = new Set<string>();
  for (const p of team.roster) {
    assert(p && typeof p.id === 'string' && p.id && p.teamId === team.id && !ids.has(p.id), '选手 ID、所属或首发有重复');
    ids.add(p.id);
    assert(typeof p.handle === 'string' && p.handle && typeof p.name === 'string' && p.name, '选手身份不完整');
    assert(attributes.every((key) => validNumber(p[key])) && validNumber(p.rating), '有选手缺当年五维值或综合评分');
    assert(['Duelist','Initiator','Controller','Sentinel','Flex'].includes(p.role), '有选手缺当年位置');
    assert(Array.isArray(p.agentPool) && p.agentPool.some(canonicalAgentId), '有选手缺引擎支持的当年特工池');
    assert(Array.isArray(p.traits), '选手特性未声明（未知用空数组）');
  }
}

// Remove the annual percentile uplift only for reviewed opening rows. Keep the
// published skills, archive and prior careers intact; use the workshop's own scale.
const reviewedOpenings = new Map([
  ['hist-2024:nrg:p:vlr-4164', 93],   // s0m: only 10 maps (215 rounds), VLR 2095.
  ['hist-2025:drg:p:vlr-4705', 94],   // Flex1n: Paris 0.85, VLR 2283.
  ['hist-2025:blg:p:vlr-10698', 95],  // nephh: Toronto/Paris 0.93/0.94, VLR 2282/2283.
]);

function reviewedPlayer(player: Team['roster'][number]) {
  if (reviewedOpenings.get(player.id) !== player.rating) return player;
  const rating = computeLegacyPlayerRating(player);
  return { ...player, rating, marketValue: rating * 1800 };
}

function rosterForYear(year: HistoricalYear, team: Team): HistoricalTeam {
  const id = prefix(year, team.id);
  return {
    ...completeMapProfile(team), id,
    roster: team.roster.map((player) => withPlayerResidency({
      ...reviewedPlayer(calibrateEdition2026({
        ...player, teamId: id, id: prefix(year, `${team.id}:p:${player.id}`),
        agentPool: [...new Set(player.agentPool.map(canonicalAgentId).filter((id): id is string => !!id))],
      })),
      traits: [...player.traits], allowInferredTraits: false,
    })),
  };
}

function buildStage(
  year: HistoricalYear, data: HistoricalStageData, teams: Team[], region: RegionId,
): ReadyStage {
  assert(data.confidence === 'verified' && Array.isArray(data.fixtures) && data.fixtures.length > 0, '赛段赛程未完整核对');
  const groups = new Map(teams.map((t) => [t.id, data.groupAssignments?.[t.id] ?? data.groups?.[t.id] ?? t.group]));
  assert([...groups.values()].every(isGroup), '赛段分组无效');
  const groupSizes = [...groups.values()].filter((g) => g === 'Alpha').length;
  const other = teams.length - groupSizes;
  if (year === 2024) assert(Math.min(groupSizes, other) === 5 && Math.max(groupSizes, other) === 6, '2024 应为真实 5+6 小组，不可以假第 12 队补齐');
  const format = year === 2024 ? (data.stage === 1 ? 'cross-group' : 'within-group') : data.roundRobin;
  const expected = format === 'cross-group'
    ? groupSizes * other : format === 'within-group'
      ? (groupSizes * (groupSizes - 1) + other * (other - 1)) / 2 : null;
  if (expected !== null) assert(data.fixtures.length === expected, '真实赛制的已核场数未齐或有多余占位');
  const usedSources = new Set<string>();
  const played = new Set<string>();
  const relation = new Set<string>();
  const fixtures = data.fixtures.map((m): ScheduleMatch => {
    assert(m && typeof m.sourceId === 'string' && slugIsSafe(m.sourceId) && !usedSources.has(m.sourceId), '缺原始比赛 ID 或比赛重复');
    usedSources.add(m.sourceId);
    assert(groups.has(m.a) && groups.has(m.b) && m.a !== m.b, '赛程出现不存在的俱乐部或自赛');
    assert(Number.isInteger(m.week) && m.week >= 1 && m.week <= 40 && (m.bestOf === 3 || m.bestOf === 5), '真实周次或赛制不合法');
    assert(typeof m.sourceUrl === 'string' && /^https:\/\//i.test(m.sourceUrl), '有比赛不带可复查来源');
    assert(m.date == null || (typeof m.date === 'string' && m.date.startsWith(`${year}-`) && Number.isFinite(Date.parse(m.date))), '比赛日期跨年或无效');
    const teamAGroup = groups.get(m.a)!;
    const teamBGroup = groups.get(m.b)!;
    if (format) {
      const pair = [m.a, m.b].sort().join('/');
      assert(!relation.has(pair), '单循环中两队不应重复相遇');
      relation.add(pair);
      assert((format === 'within-group') === (teamAGroup === teamBGroup), '赛程不满足实际赛段的分组对阵规则');
    }
    played.add(m.a); played.add(m.b);
    return {
      id: prefix(year, `s${data.stage}:${region}:${m.sourceId}`),
      region, stage:'REGULAR_SEASON', tournamentId: data.stage === 1 ? 'STAGE_1_REGULAR' : 'STAGE_2_REGULAR',
      group: teamAGroup === teamBGroup ? teamAGroup : undefined,
      bestOf:m.bestOf, round:m.week, teamAId:prefix(year,m.a), teamBId:prefix(year,m.b),
      originalFixture:{sourceId:m.sourceId, sourceUrl:m.sourceUrl, date:m.date},
      status:'PENDING', teamAMapsWon:0, teamBMapsWon:0, winnerId:null, loserId:null, mapResults:[],
    };
  });
  assert(played.size === teams.length, '并非每家实际参赛俱乐部都进入已核赛程');
  // Stable within each supplied week. When sources include dates, keep actual chronology.
  fixtures.sort((a,b)=>a.round-b.round || (a.originalFixture?.date ?? '').localeCompare(b.originalFixture?.date ?? ''));
  return { fixtures, groups: Object.fromEntries([...groups].map(([slug,g]) => [prefix(year,slug),g])) };
}

export function inspectHistoricalEdition(year: HistoricalYear, data?: HistoricalSeasonData): HistoricalEditionStatus {
  const loaded = data?.year === year && typeof data.version === 'string' && data.version.length > 0 && Array.isArray(data.regions) ? data : undefined;
  const regions = REGION_IDS.map((region): HistoricalRegionStatus => {
    const matching = loaded?.regions.filter((r) => r?.region === region) ?? [];
    const raw = matching.length === 1 ? matching[0] : undefined;
    const rawTeams = Array.isArray(raw?.teams) ? raw.teams : [];
    const expected = expectedMembership(year, raw);
    const confirmedClubs = Array.isArray(raw?.confirmedClubs) ? raw.confirmedClubs.filter((c)=>typeof c?.name==='string') : [];
    const common = {
      region, label: raw?.note ?? '',
      registration: raw?.registration === 'verified' ? 'verified' as const : raw?.registration === 'projected' || confirmedClubs.length ? 'projected' as const : 'incomplete' as const,
      reportedTeamCount: rawTeams.length, expectedTeamCount: expected ?? (confirmedClubs.length && year===2027 ? 12 : null), confirmedClubs,
      clubLabels: rawTeams.filter((team) => typeof team?.shortName === 'string').map((team) => team.shortName),
    };
    try {
      assert(raw && loaded, matching.length > 1 ? '赛区重复，禁止开档' : '等待官方赛历、名单与当年数据');
      assert(raw.registration === 'verified', confirmedClubs.length || raw.registration === 'projected' ? '仅为已确认资格与赛前资料；没有 2027 实绩，不可开档' : '参赛名单未核齐');
      assert(expected !== null && rawTeams.length === expected, '实际参赛名单数量未核齐');
      assert(new Set(rawTeams.map((t) => t?.id)).size === rawTeams.length, '俱乐部重复');
      rawTeams.forEach((t) => checkTeam(t, region));
      assert(Array.isArray(raw.stages) && raw.stages.filter((s) => s.stage === 1).length === 1, '缺少唯一、可复核的首个常规赛段');
      const stage1=buildStage(year,raw.stages.find((s)=>s.stage===1)!,rawTeams,region);
      const second=raw.stages.filter((s)=>s.stage===2);
      let stage2:ReadyStage|undefined;
      let reason: string | undefined;
      if(second.length===1) {
        try {stage2=buildStage(year,second[0]!,rawTeams,region);}
        catch(e) {reason=e instanceof Error ? e.message : '第二赛段资料未核齐';}
      } else { reason='第二赛段资料未核齐'; }
      return {...common,teams:rawTeams.map(t=>{const publicTeam=rosterForYear(year,t);return {...publicTeam,group:stage1.groups[publicTeam.id] ?? publicTeam.group};}),stage1,stage2,reason};
    } catch (e) {
      return {...common,teams:[],reason:e instanceof Error ? e.message : '资料不完整'};
    }
  });
  return {year,version:loaded?.version ?? null,label:loaded?.label ?? `${year} 赛季`,regions,playableTeams:regions.flatMap(r=>r.teams)};
}

const statusByYear = new Map(SEASON_YEARS.map((year) => [
  year, inspectHistoricalEdition(year, sourceFiles[`./season-${year}.json`] as HistoricalSeasonData | undefined),
]));
export const historicalEdition = (year: HistoricalYear) => isArchivedSeasonYear(year)
  ? statusByYear.get(year)! : inspectHistoricalEdition(year);

let preload2027: Promise<HistoricalEditionStatus> | undefined;
/** Load only on explicit selection; old saves need no preseason data to restore. */
export function load2027Edition() {
  if (!preload2027) preload2027 = import('./season2027').then(({build2027Edition})=>{
    const edition=build2027Edition(historicalEdition(2026),[historicalEdition(2024),historicalEdition(2025)]);
    statusByYear.set(2027,edition);
    return edition;
  }).catch(error=>{preload2027=undefined;throw error});
  return preload2027;
}

export function historicalStartData(teamId: string) {
  const year = parseHistoricalYear(teamId);
  if (year === null || !isArchivedSeasonYear(year)) return null;
  const edition = historicalEdition(year);
  const picked = edition.regions.find((region) => region.teams.some((team) => team.id === teamId));
  if (!picked?.stage1 || !edition.version) return null;
  const stage1 = edition.regions.flatMap((region) => region.stage1?.fixtures ?? []);
  const stage2 = picked.stage2 ? edition.regions.flatMap((region) => region.stage2?.fixtures ?? []) : [];
  return {
    meta: {year, editionVersion: edition.version, region:picked.region, ...(year===2027?{format:'cups-2027'}:{})} as HistoricalCareerMeta,
    teams: edition.playableTeams,
    stage1, stage2,
    stage2Groups: Object.assign({}, ...edition.regions.map((r) => r.stage2?.groups ?? {})) as Record<string, SeasonGroup>,
  };
}
