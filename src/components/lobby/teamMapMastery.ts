import { ALL_MAP_IDS, MAPS_BY_ID, REGIONS_BY_ID, getMapMasteryTier, getTeamAverageMapMastery, isMapActiveInPool } from '../../data';
import { parseHistoricalYear } from '../../data/eras/historicalSeasons';
import { historicalChampionsRule, historicalMastersRule } from '../../data/eras/historicalTournamentRules';
import { resolveVctMapPool } from '../../data/eras/vctMapPools';
import { historicalKickoffScope } from '../../store/historicalMatchPool';
import { getActiveStageMatches, matchPoolForCareer, type CareerState } from '../../store/useCareerStore';
import type { HistoricalYear, Team } from '../../types';

function kickoffMaps(year: HistoricalYear, team: Team) {
  const result = resolveVctMapPool(historicalKickoffScope(year, team.region));
  return result.status === 'ready' ? result.playable : [];
}

function careerMaps(career: CareerState, team: Team, week: number | undefined, regional: boolean) {
  const fixtures = career.phase === 'COMPLETED' && career.championsShanghai
    ? [...career.championsShanghai.gslMatches, ...career.championsShanghai.playoffMatches]
    : getActiveStageMatches(career);
  const relevant = fixtures.filter(match =>
    (!regional || match.region === team.region) && (week === undefined || match.round === week),
  );
  const teamMatches = relevant.filter(match => match.teamAId === team.id || match.teamBId === team.id);
  const fixture = teamMatches.find(match => match.id === career.activeLiveMatch?.matchId)
    ?? teamMatches.find(match => match.status === 'PENDING') ?? teamMatches[0];
  if (fixture) {
    const pool = matchPoolForCareer(career, fixture.id);
    return pool.kind === 'ready' ? pool.maps : [];
  }
  if (career.phase === 'KICKOFF' && career.historical) return kickoffMaps(career.historical.year, team);

  // Without a team fixture, the region and week must agree on a pool.
  const pools = relevant.map(match => matchPoolForCareer(career, match.id));
  const first = pools[0];
  return first?.kind === 'ready' && pools.every(pool =>
    pool.kind === 'ready' && first.maps.every(map => pool.maps.includes(map)),
  ) ? first.maps : [];
}

export function getTeamMapMastery(team: Team, activeCareer?: CareerState) {
  const year = parseHistoricalYear(team.id);
  const career = activeCareer?.historical?.year === year && !activeCareer?.historical?.dynasty?.offseason
    ? activeCareer : undefined;
  const phase = career?.phase ?? 'KICKOFF';
  const masters = phase === 'MASTERS_SANTIAGO' || phase === 'MASTERS_LONDON';
  const champions = phase === 'CHAMPIONS_SHANGHAI' || phase === 'COMPLETED';
  const regional = !masters && !champions;
  const regular = phase === 'STAGE_1_REGULAR' || phase === 'STAGE_2_REGULAR';
  const week = regular ? career?.currentWeek : undefined;
  const region = REGIONS_BY_ID[team.region].shortName;
  const second = phase === 'STAGE_2_REGULAR' || phase === 'STAGE_2_PLAYOFFS';
  const event = masters ? `${historicalMastersRule(year ?? undefined, phase)?.city ?? ''}大师赛`
    : champions ? `${historicalChampionsRule(year ?? undefined)?.city ?? ''}全球冠军赛`
    : phase === 'KICKOFF' ? `${region} 启点赛`
    : `${region} 第${second ? '二' : '一'}赛段${regular ? `常规赛 · 第 ${week} 周` : '季后赛'}`;

  const mapIds = !year ? ALL_MAP_IDS : career ? careerMaps(career, team, week, regional) : kickoffMaps(year, team);
  const cards = mapIds.map(id => {
    const recorded = team.mapMastery[id];
    const score = typeof recorded === 'number' && Number.isFinite(recorded) ? recorded : year ? undefined : 75;
    return {
      map: MAPS_BY_ID[id],
      score,
      tier: score === undefined ? undefined : getMapMasteryTier(score),
      active: Boolean(year) || isMapActiveInPool(id),
    };
  });
  const recordedScores = cards.flatMap(({ score }) => score === undefined ? [] : [score]);
  const average = !year ? getTeamAverageMapMastery(team) : recordedScores.length
    ? Math.round(10 * recordedScores.reduce((sum, score) => sum + score, 0) / recordedScores.length) / 10
    : null;
  return {
    cards,
    average,
    recordedCount: recordedScores.length,
    historical: Boolean(year),
    title: year ? `${year} ${event} · ${cards.length ? '地图熟练度' : '历史图池待核'}` : 'V26 Act 6 排位七图熟练度',
  };
}
