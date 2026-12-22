import { SIMULATED_DYNASTY } from '../data/eras/historicalSeasons';
import { REGION_IDS } from '../data/regions';
import { TEAMS_2026 } from '../data/teams2026';
import { createSeededRng } from '../engine/SeededRng';
import type { HistoricalCareerMeta, RegionId, ScheduleMatch, SeasonGroup, Team } from '../types';
import { clubKey, moveDynastyPlayer } from './dynasty';
import { kickoff2027 } from './historicalKickoff';
import { generateAllKickoffBrackets, generateRegularSeasonSchedule } from './tournamentEngine';

export function isSimulatedDynasty(history: HistoricalCareerMeta | null | undefined) {
  return history?.editionVersion === SIMULATED_DYNASTY && history.year >= 2027;
}

/** Future careers extend the save, not the unverified real-world 2027 preview. */
export function simulatedDynastySeason(year: number, userTeamId: string, previous: Record<string, Team>, cups2027=false, previousQualifiers:readonly string[]=[]) {
  const blocked = (reason: string) => ({ reason } as const);
  if (!Number.isInteger(year) || year < 2027 || year > 9999) return blocked('该存档年份超出可继续模拟的范围（2027–9999）。');
  const user = previous[userTeamId];
  if (!user) return blocked('模拟赛历找不到当前俱乐部（' + clubKey(userTeamId) + '）。');
  const yearPrefix = 'hist-' + year + ':';
  const teams: Record<string, Team> = {};
  const stage2Groups: Record<string, SeasonGroup> = {};
  for (const region of REGION_IDS) {
    const field = new Map<string, Team>();
    for (const club of Object.values(previous).filter(t => t.region === region)) field.set(clubKey(club.id), club);
    for (const club of TEAMS_2026) {
      if (field.size >= 12) break;
      if (club.region === region && !field.has(club.id)) field.set(club.id, club);
    }
    if (field.size !== 12) return blocked(year + ' 年 ' + region + ' 赛区有 ' + field.size + ' 支可用队伍，赛历需要 12 支。请导出存档反馈。');
    const regional = [...field.entries()].sort(([a], [b]) => a.localeCompare(b));
    const rng = createSeededRng('dynasty-calendar:' + year + ':' + region);
    for (let i = regional.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [regional[i], regional[j]] = [regional[j]!, regional[i]!];
    }
    regional.forEach(([key, club], i) => {
      const id = yearPrefix + key;
      const continuing = previous[club.id] === club;
      teams[id] = {
        ...club, id, group: i < 6 ? 'Alpha' : 'Omega',
        roster: club.roster.map(p => moveDynastyPlayer(p, id)),
        // carryDynastyRosters restores actual contracted reserves by permanent identity.
        reserves: undefined, designatedIglId: undefined,
        mapMastery: { ...club.mapMastery },
        ...(continuing ? {} : { mapAgentPresets: undefined }),
      };
      stage2Groups[id] = i % 2 === 0 ? 'Alpha' : 'Omega';
    });
  }
  const kickoff = generateAllKickoffBrackets(teams);
  const kickoffBrackets = Object.fromEntries(REGION_IDS.map(region => [
    region, kickoff[region].map(match => ({ ...match, id: yearPrefix + match.id })),
  ])) as Record<RegionId, ScheduleMatch[]>;
  return {
    meta: { year, editionVersion: SIMULATED_DYNASTY, region: user.region, ...(cups2027?{format:'cups-2027' as const}:{}) } satisfies HistoricalCareerMeta,
    teams: Object.values(teams), kickoffBrackets:cups2027?kickoff2027(year,teams,previousQualifiers):kickoffBrackets,
    stage1: cups2027?[]:generateRegularSeasonSchedule(teams, { tournamentId: 'STAGE_1_REGULAR', idPrefix: yearPrefix + 's1-reg' }),
    stage2: cups2027?[]:generateRegularSeasonSchedule(teams, { tournamentId: 'STAGE_2_REGULAR', idPrefix: yearPrefix + 's2-reg', groupOverrides: stage2Groups }),
    stage2Groups,
  };
}
