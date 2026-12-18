import { careerRegenIds } from './regenRegistry';
import { playerResidency } from '../data/residency';
import type { Player, Team } from '../types';
import type { ChallengersEntry, ChallengersState } from '../types/challengers';
import { putChallengersEntry } from './challengers';
import { awardCustomAcademy } from './customAcademyProgress';
import { mapAgentExperience, syncAgentStudyEdit } from './agentStudy';
import { clubKey, moveDynastyPlayer } from './dynasty';
import { reconcileCohesion } from './lineupCohesion';
import { metric } from './matchReports';
import { rookie } from './playerDevelopment';
import { playerKey } from './playerRegions';
import { recordSecondTeamResult, secondTeamStart } from './secondTeam';
import type { CareerState } from './useCareerStore';
import { academyMentor, isYouth, secondTeamCandidates, trainFromChallengers } from './youthAcademy';


export const academyTeamId = (parent: string) => 'academy-' + clubKey(parent);
const roles = ['Duelist', 'Initiator', 'Controller', 'Sentinel', 'Flex'] as const;

/** The B team is a separate league entrant, never a sixth Tier-1 starter.
 * Use eligible signed prospects first; local youth cover only fills vacancies. */
export function academyChallengersEntry(state: CareerState): ChallengersEntry | undefined {
  const home = state.userTeamId ? state.teams[state.userTeamId] : undefined;
  if (!home || !state.activeSlotId || state.grassroots) return;
  const year = state.seasonYear;
  const id = academyTeamId(home.id);
  const club = clubKey(home.id);
  const academy = state.youthAcademy;
  const assignment = (p: Player) => {
    const plan = academy.secondTeam?.[playerKey(p)];
    return plan?.year === year && plan.club === club ? plan : undefined;
  };
  const candidates = secondTeamCandidates(academy, home, year)
    .filter(p => assignment(p)?.active !== false)
    .sort((a, b) => Number(!!assignment(b)?.active) - Number(!!assignment(a)?.active) ||
      b.rating - a.rating || playerKey(a).localeCompare(playerKey(b)));
  let imports = 0;
  const roster: Player[] = [];
  for (const p of candidates) {
    if (roster.length === 5) break;
    if (playerResidency(p) !== home.region) {
      if (imports >= 2) continue;
      imports++;
    }
    roster.push(moveDynastyPlayer(p, id));
  }
  const current = state.challengers?.year === year ? state.challengers.regions[home.region].entries[id]?.team : undefined;
  const team: Team = {
    id, name: home.name + ' · 青训二队', shortName: home.shortName + '.A',
    region: home.region, group: home.group, primaryColor: home.primaryColor, secondaryColor: home.secondaryColor,
    budget: 0, attackRating: 68, defenseRating: 68, roster,
    mapMastery: current?.mapMastery ?? {abyss:68,ascent:68,bind:68,corrode:68,haven:68,lotus:68,summit:68,sunset:68},
  };
  // Keep generated reserves consistently identified per club/season, without
  // charging the club, exposing them in the market, or cloning any starter.
  let used:Set<string>|undefined;
  for (const [i, role] of roles.entries()) {
    if (roster.length === 5) break;
    if (roster.some(p => p.role === role)) continue;
    const coverId = id + ':p:challengers-cover-' + year + '-' + club + '-' + i;
    const existing = current?.roster.find(p=>p.id===coverId);
    if(existing){roster.push(existing);continue;}
    const cover = rookie(team, role, year, i, used??=careerRegenIds(state));
    const past = Object.values(state.challengers?.regions[home.region].reports??{})
      .map(r=>r.players.find(p=>p[0]===coverId)?.[1]).find(Boolean);
    roster.push({ ...cover, id:coverId, ...(past?{handle:past,name:past}:{}), emergencyCallUp: true });
  }
  const average = Math.round(roster.reduce((sum, p) => sum + p.rating, 0) / 5);
  const frozen = current && JSON.stringify(current.roster) === JSON.stringify(roster);
  return { kind: 'academy', parentClubId: home.id, team: frozen ? current
    : reconcileCohesion(current, { ...team, attackRating: average, defenseRating: average }) };
}

export function initializeAcademyChallengers(state: CareerState): ChallengersState | undefined {
  const league = state.challengers;
  if (!league || league.year !== state.seasonYear) return league;
  const academy = academyChallengersEntry(state);
  const existing = academy && league.regions[academy.team.region].entries[academy.team.id];
  return academy && (existing?.team !== academy.team || existing?.parentClubId !== academy.parentClubId)
    ? putChallengersEntry(league, academy) : league;
}

/** Award only newly completed shared fixtures, even when a full matchday is committed.
 * Preserve the frozen match's player IDs, but apply development to those who still belong to us. */
export function awardAcademyChallengers(state: CareerState, settled: ChallengersState): Partial<CareerState> {
  const home = state.userTeamId ? state.teams[state.userTeamId] : undefined;
  const previous = state.challengers;
  if (!home || !previous || settled === previous || settled.year !== state.seasonYear) return {};
  const league = settled.regions[home.region];
  const id = academyTeamId(home.id);
  if (league.entries[id]?.kind !== 'academy' || league.entries[id]?.parentClubId !== home.id) return {};
  const known = new Set(Object.values(previous.regions[home.region].reports).map(report => report.id));
  const played = Object.values(league.reports).filter(report => !known.has(report.id) &&
    (report.teamA.id === id || report.teamB.id === id) && report.year === settled.year);
  if (!played.length) return {};
  const year = state.seasonYear;
  const candidates = new Map(secondTeamCandidates(state.youthAcademy, home, year).map(p => [playerKey(p), p]));
  const original = state.youthAcademy;
  const club = clubKey(home.id);
  const assignments = { ...original.secondTeam };
  if (original.realLeagueYear !== year) for (const [key, plan] of Object.entries(original.secondTeam ?? {})) {
    if (plan.year !== year || plan.source === 'challengers') continue;
    assignments[key] = { ...secondTeamStart(club, year), active: plan.active, focus: plan.focus, source: 'challengers' };
  }
  const updated = new Map<string, Player>();
  let patches=state.playerPatches;
  for (const report of played) {
    const study=mapAgentExperience(league.fixtures.find(m=>m.id===report.id)?.mapResults??[]);
    const side = report.teamA.id === id ? 'A' : 'B';
    const won = side === 'A' ? report.score[0] > report.score[1] : report.score[1] > report.score[0];
    for (const row of report.players) {
      if (row[2] !== side) continue;
      const key = row[0].split(':p:').at(-1)!;
      const p = updated.get(key) ?? candidates.get(key);
      if (!p) continue;
      const plan = assignments[key] ?? secondTeamStart(club, year);
      if (plan.fixtures.includes(report.id)) continue;
      const points = metric(row, 'acsPoints');
      assignments[key] = recordSecondTeamResult(plan, report.id, row[3], points ?? 0,
        won, !!academyMentor(home, p, year));
      if (!assignments[key]!.fixtures.includes(report.id)) continue;
      const earned = isYouth(p) ? trainFromChallengers(p, report, row)
        : awardCustomAcademy(p, year, Math.min(62, 20 + Math.floor((points ?? 0) / Math.max(1, row[3]) / 6)));
      const result=syncAgentStudyEdit(state,earned,study(earned),patches);
      patches=result.patches;updated.set(key,result.player);
    }
  }
  const use = (p: Player): Player => p.teamId === home.id ? updated.get(playerKey(p)) ?? p : p;
  const players = original.players.map(p => {
    const next = use(p);
    return isYouth(next) ? next : p;
  });
  const reserves = original.reserves.map(slot => ({ ...slot, player: use(slot.player) }));
  const bench = home.reserves?.map(use);
  return {
    youthAcademy: { ...original, scouted: false, players, reserves, secondTeam: assignments, realLeagueYear: year },
    ...(patches!==state.playerPatches?{playerPatches:patches}:{}),
    ...(bench?.some((p,i) => p !== home.reserves?.[i])
      ? { teams: { ...state.teams, [home.id]: { ...home, reserves: bench } } } : {}),
  };
}
