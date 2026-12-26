import type { CareerDifficulty } from '../data/careerDifficulty';
import { seasonMapMastery } from './mapMasteryForm';
import { historicalEdition, historicalStartData, parseHistoricalYear } from '../data/eras/historicalSeasons';
import { getTeamIgl } from '../engine/IglModifiers';
import type { HistoricalYear, Player, Team } from '../types';
import { importCount, isImport, MAX_IMPORTS, playerKey, playerRegion, residencyError } from './playerRegions';
import { playerResidency, withPlayerResidency } from '../data/residency';
import { roleFit } from './rosterRoleBalance';
import { reconcileCohesion } from './lineupCohesion';

export const clubKey = (id: string) => id.replace(/^hist-\d+:/, '');

export function nextDynastySeason(teamId: string) {
  const year = parseHistoricalYear(teamId);
  return year && year < 2026 ? historicalStartData(`hist-${year + 1}:${clubKey(teamId)}`) : null;
}

/** Next year's dataset itself, regardless of whether the user's club survived into it. */
export function nextDynastyYearSource(teamId: string) {
  const year = parseHistoricalYear(teamId);
  if (!year || year >= 2026) return null;
  const probe = historicalEdition(year + 1).playableTeams[0];
  return probe ? historicalStartData(probe.id) : null;
}

/** Clubs a departed-club coach can take over for next year (empty when the club continues or no next year exists). */
export function dynastyTakeoverClubs(teamId: string): Team[] {
  if (nextDynastySeason(teamId)) return [];
  const source = nextDynastyYearSource(teamId);
  return source ? [...source.teams] : [];
}

export function moveDynastyPlayer(player: Player, teamId: string): Player {
  return withPlayerResidency({ ...player, originRegion: playerRegion(player), teamId, id: `${teamId}:p:${playerKey(player)}` });
}

// Seed league entry/schedules from that year, then apply the save's own roster timeline.
export function carryDynastyRosters(previous: Record<string, Team>, annual: Record<string, Team>, userTeamId: string,
  unavailable: ReadonlySet<string> = new Set(), academyBench: readonly Player[] = [], level?:CareerDifficulty) {
  const clubs = new Map(Object.values(previous).map((team) => [clubKey(team.id), team]));
  const used = new Set<string>();
  for (const team of Object.values(annual)) {
    const bench = clubs.get(clubKey(team.id))?.reserves;
    if (bench) team.reserves = bench.map(p => moveDynastyPlayer(p, team.id));
    for (const p of team.reserves ?? []) used.add(playerKey(p));
  }
  const known = Object.values(annual).flatMap(team => team.roster).filter(p => !unavailable.has(playerKey(p)));
  const currentRatings = new Map(known.map((player) => [playerKey(player), player]));
  const returning = new Map(Object.values(previous).flatMap(team => team.roster).map(p => [playerKey(p), p]));
  const pool = [...known, ...returning.values()];
  function add(team: Team, player: Player, retained = false) {
    const id = playerKey(player);
    if (team.roster.length >= 5 || used.has(id)) return;
    const registration = returning.get(id) ?? player;
    // Never silently drop a legacy starter. Auto-filled vacancies must obey the cap.
    if (!retained) {
      const bench = academyBench.filter(p => clubKey(p.teamId) === clubKey(team.id)).map(p => ({ ...p, teamId: team.id }));
      if (!playerResidency(registration) || (isImport(registration, team) && importCount(team, bench) >= MAX_IMPORTS)) return;
    }
    used.add(id);
    team.roster.push(moveDynastyPlayer({
      // Continue the career's earned skills rather than resetting from an annual data file.
      ...(registration.development ? registration : currentRatings.get(id) ?? player), originRegion: playerRegion(registration),
    }, team.id));
  }
  const ordered = Object.values(annual).sort((a,b)=>Number(b.id === userTeamId) - Number(a.id === userTeamId));
  for (const team of ordered) {
    const continuing = clubs.get(clubKey(team.id));
    team.roster = [];
    if (continuing) {
      if(level) Object.assign(team,seasonMapMastery(team,level,continuing));
      if(continuing.tacticalGrowth){
        team.attackRating=continuing.attackRating;team.defenseRating=continuing.defenseRating;
        team.tacticalGrowth=continuing.tacticalGrowth;
      }
      continuing.roster.forEach((player) => add(team, player, true));
      if (team.id !== userTeamId && continuing.aiClub) {
        team.budget = continuing.budget;
        team.aiClub = continuing.aiClub;
      }
      if (continuing.mapAgentPresets) team.mapAgentPresets = continuing.mapAgentPresets;
      if (continuing.tacticScripts) team.tacticScripts = continuing.tacticScripts;
      if(continuing.headCoach!==undefined)team.headCoach=continuing.headCoach;
      // Historical season prefixes change. Match the retained person, not the old ID string.
      const leader = getTeamIgl(continuing);
      if (leader) team.designatedIglId = team.roster.find(p => playerKey(p) === playerKey(leader))?.id;
    }
  }
  const fill = (team: Team, candidates: Player[]) => {
    if (team.id === userTeamId) { candidates.forEach(p=>add(team,p)); return; }
    const spare = candidates.filter(p=>!used.has(playerKey(p)));
    while (team.roster.length < 5 && spare.length) {
      // Re-evaluate after every selection; an essential role stops being a gap once filled.
      spare.sort((a,b) => roleFit(team.roster,b.role) - roleFit(team.roster,a.role) || b.rating-a.rating);
      add(team,spare.shift()!);
    }
  };
  for (const team of ordered) fill(team,known.filter(player=>player.teamId===team.id));
  for (const team of ordered) if (team.roster.length < 5) fill(team,pool);
  for (const team of ordered) annual[team.id] = reconcileCohesion(clubs.get(clubKey(team.id)), team);
  return annual;
}

export function transferFee(target: Player, outgoing: Player) {
  // Two clubs trade starters; the buyer pays a floor plus any increase in simulated value.
  return 20_000 + Math.max(0, Math.round((target.marketValue ?? target.rating * 1800) - (outgoing.marketValue ?? outgoing.rating * 1800)));
}

function replaceStarter(team: Team, leaving: Player, joining: Player, academy: readonly Player[]) {
  const incoming = moveDynastyPlayer(joining, team.id);
  const after = { ...team, roster: team.roster.map(p => p.id === leaving.id ? incoming : p) };
  const imports = importCount(team, academy), nextImports = importCount(after, academy);
  const limitError = residencyError(team, after, academy) ?? null;
  return { team, after, incoming, imports, nextImports, limitError };
}

// The picker may inspect a blocked offer. Settlement re-plans against the live
// roster and checks both clubs before it touches the balance or either lineup.
export function planStarterTrade(team: Team, outgoingId: string, partner: Team, targetId: string, academy: readonly Player[] = []) {
  if (team.id === partner.id) return null;
  const outgoing = team.roster.find(p => p.id === outgoingId);
  const target = partner.roster.find(p => p.id === targetId);
  if (!outgoing || !target) return null;
  const home = replaceStarter(team, outgoing, target, academy);
  const away = replaceStarter(partner, target, outgoing, academy);
  return { outgoing, target, home, away, fee: transferFee(target, outgoing), limitError: home.limitError ?? away.limitError };
}

export function dynastyOpeningYear(meta: { year: HistoricalYear; dynasty?: { openingYear: HistoricalYear } }) {
  return meta.dynasty?.openingYear ?? meta.year;
}
