import { resolveVctMapPool, type MapPoolResolution, type OfficialMapId, type PoolScope } from '../data/eras/vctMapPools';
import type { HistoricalYear, MapId, RegionId, ScheduleMatch } from '../types';

type Fixture = Pick<ScheduleMatch, 'id' | 'tournamentId' | 'stage' | 'region'> & Partial<Pick<ScheduleMatch,'round'>>;

const regions: Record<RegionId, PoolScope['region']> = {
  CN: 'cn', EMEA: 'emea', Pacific: 'pacific', Americas: 'americas',
};

/** These stage IDs are engine slots, NOT host cities: in 2024 they mean Madrid, Shanghai and Seoul. */
export function scopeForHistoricalFixture(year: HistoricalYear, fixture: Fixture): PoolScope | null {
  if (!fixture.id.startsWith('hist-' + year + ':')) return null;
  const regional = fixture.region && regions[fixture.region];
  switch (fixture.tournamentId) {
    case 'KICKOFF':
      return regional && fixture.stage === 'KICKOFF' ? { year, region: regional, event: 'kickoff' } : null;
    case 'STAGE_1_REGULAR': case 'STAGE_2_REGULAR':
      return regional && fixture.stage === 'REGULAR_SEASON'
        ? { year, region: regional, event: fixture.tournamentId === 'STAGE_1_REGULAR' ? 'stage-1' : 'stage-2', phase: 'regular' } : null;
    case 'STAGE_1_PLAYOFFS': case 'STAGE_2_PLAYOFFS':
      return regional && fixture.stage === 'STAGE_PLAYOFFS'
        ? { year, region: regional, event: fixture.tournamentId === 'STAGE_1_PLAYOFFS' ? 'stage-1' : 'stage-2', phase: 'playoffs' } : null;
    case 'MASTERS_SANTIAGO': case 'MASTERS_LONDON':
      return (fixture.stage === 'MASTERS_SWISS' || fixture.stage === 'MASTERS_PLAYOFFS')
        ? { year, region: 'global', event: fixture.tournamentId === 'MASTERS_SANTIAGO' ? 'masters-1' : 'masters-2' } : null;
    case 'CHAMPIONS_SHANGHAI':
      return fixture.stage === 'CHAMPIONS_GSL' || fixture.stage === 'CHAMPIONS_PLAYOFFS'
        ? { year, region: 'global', event: 'champions' } : null;
    default: return null;
  }
}

export interface HistoricalMatchPoolSnapshot {
  readonly schema: 1;
  readonly fixtureId: string;
  readonly scope: Readonly<PoolScope> | null;
  readonly official: {
    readonly id: string;
    readonly maps: readonly OfficialMapId[];
    readonly competitionPatch: string | null;
  } | null;
}
export type MatchPoolCheck =
  | { kind: 'preview' }
  | { kind: 'ready'; maps: readonly MapId[]; approximate?: true }
  | { kind: 'blocked'; reason: 'unverified' | 'invalid-snapshot' | 'missing-maps'; missing?: readonly OfficialMapId[] };

type Lookup = (scope: PoolScope) => MapPoolResolution;

const early2024 = ['ascent','bind','breeze','icebox','lotus','split','sunset'] as const;
const mid2024 = ['ascent','bind','haven','icebox','lotus','split','sunset'] as const;
const late2024 = ['abyss','ascent','bind','haven','icebox','lotus','sunset'] as const;

/** An era-compatible forecast, never an official regional ruleset. */
export function periodPool2024(fixture: Fixture): MatchPoolCheck {
  const scope = scopeForHistoricalFixture(2024,fixture);
  if (!scope) return {kind:'blocked',reason:'unverified'};
  const maps = scope.event === 'champions' || (scope.event==='stage-2' && scope.phase==='playoffs')
    ? late2024 : scope.event==='stage-2' && (fixture.round ?? 1) > 1 ? mid2024 : early2024;
  return {kind:'ready',maps,approximate:true};
}

export function captureHistoricalMatchPool(year: HistoricalYear, fixture: Fixture, lookup: Lookup = resolveVctMapPool): HistoricalMatchPoolSnapshot {
  const scope = scopeForHistoricalFixture(year, fixture);
  const result = scope && lookup(scope);
  const official = result && result.status !== 'unverified' ? Object.freeze({
    id: result.pool.id, maps: Object.freeze([...result.pool.maps]), competitionPatch: result.pool.competitionPatch ?? null,
  }) : null;
  return Object.freeze({ schema: 1, fixtureId: fixture.id, scope: scope ? Object.freeze(scope) : null, official });
}

function sameScope(a: PoolScope | null, b: PoolScope | null): boolean {
  return a === null || b === null ? a === b : a.year === b.year && a.region === b.region && a.event === b.event &&
    a.phase === b.phase && a.patch === b.patch;
}

/** A saved snapshot never silently switches revisions or substitutes a modern map. */
export function readHistoricalMatchPool(year: HistoricalYear, fixture: Fixture, value: unknown, lookup: Lookup = resolveVctMapPool): MatchPoolCheck {
  const bad = { kind: 'blocked', reason: 'invalid-snapshot' } as const;
  if (!value || typeof value !== 'object') return bad;
  const saved = value as Partial<HistoricalMatchPoolSnapshot>;
  const scope = scopeForHistoricalFixture(year, fixture);
  if (saved.schema !== 1 || saved.fixtureId !== fixture.id || saved.scope === undefined || !sameScope(scope, saved.scope)) return bad;
  if (saved.official === null) return { kind: 'blocked', reason: 'unverified' };
  const official = saved.official;
  if (!scope || !official || !Array.isArray(official.maps)) return bad;
  const result = lookup(scope);
  if (result.status === 'unverified' || official.id !== result.pool.id ||
    official.competitionPatch !== (result.pool.competitionPatch ?? null) || official.maps.length !== 7 ||
    !result.pool.maps.every((map, i) => official.maps[i] === map)) return bad;
  if (result.status === 'missing-maps') return { kind: 'blocked', reason: 'missing-maps', missing: Object.freeze([...result.missing]) };
  return { kind: 'ready', maps: Object.freeze([...result.playable]) };
}

export function fitsStrictMapOrder(pool: MatchPoolCheck, maps: readonly MapId[] | undefined, bestOf: 3 | 5, full: boolean): boolean {
  if (pool.kind === 'preview') return true;
  return pool.kind === 'ready' && Array.isArray(maps) && (full ? maps.length === bestOf : maps.length >= Math.ceil(bestOf / 2) && maps.length <= bestOf)
    && new Set(maps).size === maps.length && maps.every(m => pool.maps.includes(m));
}
