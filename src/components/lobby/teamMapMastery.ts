import { MAP_IDS, RETIRED_MAP_IDS, MAPS_BY_ID, REGIONS_BY_ID, getMapMasteryTier, getTeamAverageMapMastery, isMapActiveInPool } from '../../data';
import historicalMastery from '../../data/eras/historical-map-mastery.json';
import { parseHistoricalYear } from '../../data/eras/historicalSeasons';
import { internationalVenue } from '../../data/eras/internationalVenues';
import { isSimulatedDynasty } from '../../store/futureDynasty';
import { historicalChampionsRule, historicalMastersRule } from '../../data/eras/historicalTournamentRules';
import { resolveVctMapPool } from '../../data/eras/vctMapPools';
import { historicalKickoffScope, scopeForHistoricalFixture } from '../../store/historicalMatchPool';
import { getActiveStageMatches, matchPoolForCareer, type CareerState } from '../../store/useCareerStore';
import type { HistoricalYear, MapId, Team } from '../../types';

interface HistoricalMasteryEntry {
  score: number;
  samples: number;
  source: string;
}

const masteryByTeam: Partial<Record<string, Partial<Record<MapId, HistoricalMasteryEntry>>>> = historicalMastery.teams;

/** Read annual samples for a specific fixture's map, independent of the team's own regional pool. */
export function getRecordedMapMastery(teamId: string, mapId: MapId) {
  return masteryByTeam[teamId]?.[mapId];
}

const zeroSampleLabels = {
  banned: '当年一级赛事无完赛样本 · 入池时均被禁用',
  unplayed: '当年一级赛事无完赛样本 · 选出后未开打',
  'outside-pool': '当年参赛场次中该地图未入池',
  'no-samples': '当年一级赛事无完赛样本',
  unverified: '当年一级赛事样本待核',
};
const zeroSamples = historicalMastery.zeroSamples as Partial<Record<string, Partial<Record<MapId, keyof typeof zeroSampleLabels>>>>;

function kickoffPool(year: HistoricalYear, team: Team) {
  const result = resolveVctMapPool(historicalKickoffScope(year, team.region));
  return result.status === 'ready' ? { maps: result.playable, patch: result.pool.competitionPatch } : null;
}

function careerPool(career: CareerState, year: HistoricalYear, team: Team, week: number | undefined, regional: boolean) {
  const fixtures = career.phase === 'COMPLETED' && career.championsShanghai
    ? [...career.championsShanghai.gslMatches, ...career.championsShanghai.playoffMatches]
    : getActiveStageMatches(career);
  const relevant = fixtures.filter(match =>
    (!regional || match.region === team.region) && (week === undefined || match.round === week),
  );
  const teamMatches = relevant.filter(match => match.teamAId === team.id || match.teamBId === team.id);
  const fixture = teamMatches.find(match => match.id === career.activeLiveMatch?.matchId)
    ?? teamMatches.find(match => match.status === 'PENDING') ?? teamMatches[0];
  if (!fixture && career.phase === 'KICKOFF') return kickoffPool(year, team);

  // Without a team fixture, use the pool only when the relevant fixtures agree.
  const pools = (fixture ? [fixture] : relevant).map(match => {
    const pool = matchPoolForCareer(career, match.id);
    if (pool.kind !== 'ready') return null;
    const scope = scopeForHistoricalFixture(year, match);
    const resolved = scope && resolveVctMapPool(scope);
    return {
      maps: pool.maps,
      patch: resolved?.status === 'ready' ? scope?.patch ?? resolved.pool.competitionPatch : undefined,
    };
  });
  const first = pools[0];
  if (!first || !pools.every(pool => pool && first.maps.every(map => pool.maps.includes(map)))) return null;
  return { maps: first.maps, patch: pools.every(pool => pool?.patch === first.patch) ? first.patch : undefined };
}

export function getTeamMapMastery(team: Team, activeCareer?: CareerState) {
  const year = parseHistoricalYear(team.id);
  const career = activeCareer?.historical?.year === year && activeCareer.phase !== 'LOBBY' && !activeCareer.historical.dynasty?.offseason
    ? activeCareer : undefined;
  const projected = (isSimulatedDynasty(activeCareer?.historical) || activeCareer?.historical?.format==='cups-2027') && activeCareer?.historical?.year === year || year===2027&&!activeCareer&&team.transferNotes?.includes('2027');
  const phase = career?.phase ?? 'KICKOFF';
  const masters = phase === 'MASTERS_SANTIAGO' || phase === 'MASTERS_LONDON';
  const champions = phase === 'CHAMPIONS_SHANGHAI' || phase === 'COMPLETED';
  const regional = !masters && !champions;
  const regular = phase === 'STAGE_1_REGULAR' || phase === 'STAGE_2_REGULAR';
  const week = regular ? career?.currentWeek : undefined;
  const region = REGIONS_BY_ID[team.region].shortName;
  const second = phase === 'STAGE_2_REGULAR' || phase === 'STAGE_2_PLAYOFFS';
  const event = masters ? `${projected ? internationalVenue(year!, phase,activeCareer?.historical?.format==='cups-2027').city : historicalMastersRule(year ?? undefined, phase)?.city ?? ''}大师赛`
    : champions ? `${projected ? internationalVenue(year!, 'CHAMPIONS_SHANGHAI',activeCareer?.historical?.format==='cups-2027').city : historicalChampionsRule(year ?? undefined)?.city ?? ''}全球冠军赛`
    : phase === 'KICKOFF' ? `${region} 启点赛`
    : `${region} 第${second ? '二' : '一'}赛段${regular ? `常规赛 · 第 ${week} 周` : '季后赛'}`;

  const pool = year && (career ? careerPool(career, year, team, week, regional) : kickoffPool(year, team));
  const mapIds = projected ? MAP_IDS : year ? (pool ? pool.maps : []) : [...MAP_IDS, ...RETIRED_MAP_IDS];
  const recorded = masteryByTeam[team.id];
  const cards = mapIds.map(id => {
    const entry = getRecordedMapMastery(team.id, id);
    const classicScore = !year || projected ? team.mapMastery[id] : undefined;
    const score = year && !projected ? entry?.score : typeof classicScore === 'number' && Number.isFinite(classicScore) ? classicScore : 75;
    return {
      map: MAPS_BY_ID[id],
      score,
      samples: entry?.samples,
      source: entry?.source,
      emptyReason: year && !projected && !entry ? zeroSampleLabels[zeroSamples[team.id]?.[id] ?? 'unverified'] : undefined,
      tier: score === undefined ? undefined : getMapMasteryTier(score),
      active: Boolean(year) || isMapActiveInPool(id),
    };
  });
  const recordedScores = cards.flatMap(({ score }) => score === undefined ? [] : [score]);
  const average = !year || projected ? getTeamAverageMapMastery(team) : recordedScores.length
    ? Math.round(10 * recordedScores.reduce((sum, score) => sum + score, 0) / recordedScores.length) / 10
    : null;
  return {
    cards,
    average,
    recordedCount: recordedScores.length,
    historical: Boolean(year) && !projected,
    version: recorded ? historicalMastery.version : undefined,
    title: projected ? `${year} ${event} · 模拟图池熟练度` : year ? `${year} ${event} · ${pool ? '地图熟练度' : '历史图池待核'}` : 'V26 Act 6 排位七图熟练度',
    patch: pool ? pool.patch : undefined,
  };
}
