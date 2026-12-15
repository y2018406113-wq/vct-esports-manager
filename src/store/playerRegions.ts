import { historicalEdition, parseHistoricalYear, SEASON_YEARS } from '../data/eras/historicalSeasons';
import { REGION_IDS } from '../data/regions';
import { contractedPlayers, TEAMS_2026 } from '../data/teams2026';
import type { HistoricalYear, Player, RegionId, Team } from '../types';

export const MAX_IMPORTS = 2;
export const playerKey = (player: Player) => player.id.split(':p:').at(-1) ?? player.id;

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

export function isImport(player: Player, team: Team) {
  const region = playerRegion(player);
  return region !== undefined && region !== team.region;
}

export function importCount(team: Team) {
  return team.roster.filter(player => isImport(player, team)).length;
}
