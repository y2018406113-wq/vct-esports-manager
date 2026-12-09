import { historicalStartData, parseHistoricalYear } from '../data/eras/historicalSeasons';
import type { HistoricalYear, Player, Team } from '../types';

export const clubKey = (id: string) => id.replace(/^hist-\d+:/, '');
const playerKey = (player: Player) => player.id.split(':p:').at(-1) ?? player.id;

export function nextDynastySeason(teamId: string) {
  const year = parseHistoricalYear(teamId);
  return year ? historicalStartData(`hist-${year + 1}:${clubKey(teamId)}`) : null;
}

export function moveDynastyPlayer(player: Player, teamId: string): Player {
  return { ...player, teamId, id: `${teamId}:p:${playerKey(player)}` };
}

// Seed league entry/schedules from that year, then apply the save's own roster timeline.
export function carryDynastyRosters(previous: Record<string, Team>, annual: Record<string, Team>, userTeamId: string) {
  const clubs = new Map(Object.values(previous).map((team) => [clubKey(team.id), team]));
  const used = new Set<string>();
  const known = Object.values(annual).flatMap((team) => team.roster);
  const currentRatings = new Map(known.map((player) => [playerKey(player), player]));
  const pool = [...known, ...Object.values(previous).flatMap((team) => team.roster)];
  function add(team: Team, player: Player) {
    const id = playerKey(player);
    if (team.roster.length >= 5 || used.has(id)) return;
    used.add(id);
    team.roster.push(moveDynastyPlayer(currentRatings.get(id) ?? player, team.id));
  }
  const ordered = Object.values(annual).sort((a,b)=>Number(b.id === userTeamId) - Number(a.id === userTeamId));
  for (const team of ordered) {
    const continuing = clubs.get(clubKey(team.id));
    team.roster = [];
    if (continuing) continuing.roster.forEach((player) => add(team, player));
  }
  for (const team of ordered) {
    known.filter((player) => player.teamId === team.id).forEach((player) => add(team, player));
  }
  for (const team of ordered) {
    if (team.roster.length === 5) continue;
    pool.forEach((player) => add(team, player));
  }
  return annual;
}

export function transferFee(target: Player, outgoing: Player) {
  // Two clubs trade starters; the buyer pays a floor plus any increase in simulated value.
  return 20_000 + Math.max(0, Math.round((target.marketValue ?? target.rating * 1800) - (outgoing.marketValue ?? outgoing.rating * 1800)));
}

export function dynastyOpeningYear(meta: { year: HistoricalYear; dynasty?: { openingYear: HistoricalYear } }) {
  return meta.dynasty?.openingYear ?? meta.year;
}
