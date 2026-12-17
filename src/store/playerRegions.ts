import { historicalEdition, parseHistoricalYear, SEASON_YEARS } from '../data/eras/historicalSeasons';
import { REGION_IDS } from '../data/regions';
import { playerResidency } from '../data/residency';
import { contractedPlayers, TEAMS_2026 } from '../data/teams2026';
import type { HistoricalYear, Player, RegionId, Team } from '../types';
import { playerKey } from '../utils/playerKey';

export { playerKey };
export const MAX_IMPORTS = 2;

// A transfer rewrites both teamId and the prefix of id. Only the underlying
// player key and the original edition's registration identify the home league.
function registrations(teams: Team[]) {
  const regions = new Map<string, RegionId>();
  for (const team of teams) {
    for (const player of contractedPlayers(team)) regions.set(playerKey(player), player.originRegion ?? team.region);
  }
  return regions;
}

const classic = registrations(TEAMS_2026);
const editions = new Map(SEASON_YEARS.map(year => [year, registrations(historicalEdition(year).playableTeams)]));

export function playerRegion(player: Player, openingYear?: HistoricalYear): RegionId | undefined {
  if (player.originRegion && REGION_IDS.includes(player.originRegion)) return player.originRegion;
  const id = playerKey(player);
  const season = parseHistoricalYear(player.id);
  if (!season) return classic.get(id);
  // Old dynasties keep players who left the published roster in a later year.
  let lastKnown: RegionId | undefined;
  for (const year of SEASON_YEARS) {
    if (year > season) break;
    const region = editions.get(year)?.get(id);
    if (!region) continue;
    if (year >= (openingYear ?? season)) return region;
    lastKnown = region;
  }
  return lastKnown;
}

// Unmoved classic players resolve directly by id and must stay byte-for-byte
// identical to the base roster (including when editor overrides are reset).
export function restorePlayerRegions(teams: Record<string, Team>, openingYear?: HistoricalYear): Record<string, Team> {
  return Object.fromEntries(Object.entries(teams).map(([id, team]) => [id, {
    ...team,
    roster: team.roster.map(player => player.id.includes(':p:')
      ? { ...player, originRegion: playerRegion(player, openingYear) }
      : player),
  }]));
}

// Unknown residency reserves an import slot; it never becomes domestic by joining a club.
export function isImport(player: Player, team: Team) {
  return playerResidency(player) !== team.region;
}

export function registeredPlayers(team: Team, academy: readonly Player[] = []) {
  const keys = new Set<string>();
  // Old saves can keep the same player's academy sidecar across a change of
  // registration. Prefer the current club copy and count each identity once.
  return [...contractedPlayers(team), ...academy.filter(p => p.teamId === team.id)].filter(p => {
    const key = playerKey(p);
    if (keys.has(key)) return false;
    keys.add(key);
    return true;
  });
}

/** Registered legacy academy substitutes remain eligible; unsigned prospects never enter a map. */
export function seriesTeam(team:Team, academy:readonly Player[] = []):Team {
  const current=team.reserves??[];
  if (!academy.some(p=>p.teamId===team.id)) return team;
  const bench=registeredPlayers(team,academy).slice(team.roster.length);
  return bench.length<=2 && (bench.length!==current.length || bench.some((p,i)=>p!==current[i]))
    ? {...team,reserves:bench} : team;
}

export function importCount(team: Team, academy?: readonly Player[]) {
  return registeredPlayers(team, academy).filter(player => isImport(player, team)).length;
}

export function quotaError(team: Team, count: number, prior = 0) {
  if (count > MAX_IMPORTS && count >= prior)
    return team.shortName + ' 操作后将有 ' + count + ' 名外援（含替补），超过外援上限：每队最多 2 名；超额旧档需先减少外援。';
}

export function residencyError(before: Team | undefined, after: Team, beforeBench: readonly Player[] = [], afterBench = beforeBench) {
  const registered = registeredPlayers(after, afterBench);
  const prior = new Set(before ? registeredPlayers(before, beforeBench).map(playerKey) : []);
  const unknown = registered.find(p => !playerResidency(p) && !prior.has(playerKey(p)));
  if (unknown) return '无法核实 ' + unknown.handle + ' 的国家/地区归属，不能新增注册。';
  return quotaError(after, importCount(after, afterBench), before ? importCount(before, beforeBench) : 0);
}
