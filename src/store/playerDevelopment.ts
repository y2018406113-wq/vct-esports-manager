import { proRegenId } from '../data/proRegenIds';
import { careerRegenIds } from './regenRegistry';
import { createSeededRng } from '../engine/SeededRng';
import { AGENT_CATALOG } from '../data/agentCatalog';
import { parseHistoricalYear } from '../data/eras/historicalSeasons';
import { publishedBirth } from '../data/playerBiographies';
import { localSimulationNationality, playerResidency, withPlayerResidency } from '../data/residency';
import { CONTRACTED_PLAYERS_2026, FREE_AGENTS_2026 } from '../data/teams2026';
import { awardCustomAcademy } from './customAcademyProgress';
import type { Player, PlayerAttributes, Team } from '../types';
import { metric } from './matchReports';
import { carryEdits, editedSkillLocks, rememberEditedGrowth, type PlayerEdit } from './playerEditor';
import { playerKey } from './playerRegions';
import { clubKey } from './dynasty';
import { balancedProspectRole } from '../data/prospectRoles';
import { generationalPotential } from '../data/generationalProdigy';
import { isYouth, type YouthPlayer } from './youthAcademy';
import type { CareerState } from './useCareerStore';
import { secondTeamAnnualTarget, type SecondTeamAssignment } from './secondTeam';
import { missingCoreRole } from './rosterRoleBalance';

type Stats = PlayerAttributes & { rating: number; leadership: number };
type SeasonLine = {
  id: string; handle: string; age: number; simulatedAge: boolean; potential: number;
  place: '首发' | '替补' | '青训'; before: Stats; after: Stats;
  played: number; won: number; acs?: number; scrims: number;
  secondary?: { played: number; won: number; acs: number; mentoring: number };
  retired?: boolean; successor?: string;
};
export interface SeasonReview {
  mapPoolReset?: boolean;
  year: number;
  team: string;
  players: SeasonLine[];
  retirements: number;
  // Only historical editions can re-introduce an already retired identity.
  retiredKeys: string[];
}

// A save keeps the last annual report, not a stream of UI cards. Keep one
// snapshot per player even if a legacy registration occurred in two lists.
export function normalizeSeasonReview(saved?: SeasonReview | SeasonReview[]): SeasonReview | undefined {
  const reports = Array.isArray(saved) ? saved : [saved];
  let latest: SeasonReview | undefined;
  for (const report of reports) {
    if (report && Number.isInteger(report.year) && Array.isArray(report.players)
        && (!latest || report.year >= latest.year)) latest = report;
  }
  if (!latest) return;
  const players = new Map<string, SeasonLine>();
  const retired = new Set<string>();
  for (const report of reports) {
    if (!report) continue;
    if (Array.isArray(report.retiredKeys)) for (const key of report.retiredKeys) retired.add(key);
    if (report.year !== latest.year || report.team !== latest.team || !Array.isArray(report.players)) continue;
    for (const row of report.players) {
      if (row?.id && row.before && row.after) players.set(row.id, row);
    }
  }
  return { ...latest, players: [...players.values()], retiredKeys: [...retired] };
}

// Preserve the existing full peak through 26; age 27 is the first mechanical decline.
export const ageStage = (age: number) => age <= 21 ? '成长期' : age <= 26 ? '巅峰期' : '衰退期';
const classicProfessionals = new Set([...CONTRACTED_PLAYERS_2026, ...FREE_AGENTS_2026].map(playerKey));

export function rosterAgeYear(state: Pick<CareerState, 'activeSlotId' | 'seasonYear' | 'teams'>, teamId: string): number {
  // A registered club uses the active season; standalone archive previews use their edition.
  return state.activeSlotId && Object.prototype.hasOwnProperty.call(state.teams, teamId)
    ? state.seasonYear : parseHistoricalYear(teamId) ?? state.seasonYear;
}

export function restorePublishedBirth(p: Player): Player {
  // Roster saves hold progression, not a second authoritative biography.
  if (!p.development || isYouth(p)) return p;
  const birth = publishedBirth(p);
  if (!birth || (p.development.birthYear === birth.year && !p.development.simulatedAge)) return p;
  return { ...p, development: { ...p.development, birthYear: birth.year, simulatedAge: false } };
}

// Use the career’s season year (age at season-year end), not the machine date.
// Missing public years remain explicitly simulated, seeded by registration rather than club.
export function profile(p: Player, year: number) {
  const youth = isYouth(p) ? p.youth : undefined;
  const key = playerKey(p);
  const rng = createSeededRng('profile/' + key);
  const publicBirth = publishedBirth(p);
  const stored = p.development;
  const birthYear = p.customProfile?.birthYear ?? youth?.birthYear ??
    publicBirth?.year ?? stored?.birthYear ??
    year - (18 + Math.floor(rng() * 12));
  const age = year - birthYear;
  const inferredPotential = () => Math.min(99, p.rating + (age <= 21 ? 8 + Math.floor(rng() * 9) : age <= 26 ? 3 : 0));
  const customPotential = p.customProfile?.academy?.potential;
  const potential = customPotential ?? youth?.potential ?? stored?.potential ?? inferredPotential();
  // A legacy flag isn't evidence. Game-created players have their own fictional chronology.
  const simulatedAge = !publicBirth && !p.customProfile && !youth &&
    (key.startsWith('vlr-') || classicProfessionals.has(key) || (stored?.simulatedAge ?? true));
  return { age, birthYear, potential: customPotential ?? Math.max(p.rating, potential), simulatedAge };
}

function snapshot(p: Player): Stats {
  const { rating, aim, gameSense, clutch, utility, composure } = p;
  const leadership = Math.round(((p.iglCalling ?? gameSense) + (p.iglReading ?? gameSense)) / 2);
  return { rating, aim, gameSense, clutch, utility, composure, leadership };
}

type Evidence = { played: number; won: number; rounds: number; points: number; scrims: number };
function seasonEvidence(state: CareerState) {
  const stats = new Map<string, Evidence>();
  function lookup(id: string) {
    const key = id.split(':p:').at(-1)!;
    if (!stats.has(key)) stats.set(key, { played: 0, won: 0, rounds: 0, points: 0, scrims: 0 });
    return stats.get(key)!;
  }
  for (const report of Object.values(state.matchReports)) {
    if (report.year !== state.seasonYear || report.scoreOnly) continue;
    for (const row of report.players) {
      if (row[3] <= 0) continue;
      const e = lookup(row[0]);
      e.played++;
      const side = row[2] === 'A' ? 0 : 1;
      if (report.score[side] > report.score[side === 0 ? 1 : 0]) e.won++;
      const points = metric(row, 'acsPoints');
      if (points !== undefined) { e.rounds += row[3]; e.points += points; }
    }
  }
  for (const { report } of state.scrimQuota.history) {
    if (report?.seasonYear === state.seasonYear) for (const id of report.lineup) lookup(id).scrims++;
  }
  return lookup;
}

const bounded = (n: number) => Math.min(99, Math.max(1, n));
function settlePlayer(p: Player, year: number, evidence: Evidence, edit?: PlayerEdit, program?: SecondTeamAssignment) {
  const { age, ...life } = profile(p, year);
  const { played, won, points, rounds, scrims } = evidence;
  const acs = rounds ? points / rounds : undefined;
  const avg = acs ?? 190;
  const winRate = played ? won / played : 0;
  const start = isYouth(p) && p.youth.seasonStart?.year === year ? p.youth.seasonStart : undefined;
  const before = snapshot(p);
  if (start) {
    const { aim, rating, gameSense, clutch, composure, utility } = start;
    Object.assign(before, { aim, rating, gameSense, clutch, composure, utility });
    if (p.iglCalling == null && p.iglReading == null) before.leadership = gameSense;
  }
  const secondary = program?.fixtures.length ? {
    played: program.fixtures.length, won: program.wins, acs: program.rounds ? program.points / program.rounds : 0,
    mentoring: program.mentored,
  } : undefined;
  const rng = createSeededRng('rollover/' + year + '/' + playerKey(p));
  const retirementChance = age < 31 ? 0 : [0.10, 0.20, 0.38, 0.65][age - 31] ?? 1;
  const retired = rng() < retirementChance;
  if (p.customProfile?.academy && !isYouth(p)) {
    const xp = played ? Math.min(180, 36 + played * 12 + scrims * 4) : Math.min(55, scrims * 14);
    let next = awardCustomAcademy(p, year, xp, true);
    if (age < 20 && secondary) {
      const opening = p.customProfile.academy.year === year ? p.customProfile.academy.startRating : p.rating;
      const target = secondTeamAnnualTarget(program,opening,life.potential);
      const extra = Math.max(0,target - next.rating);
      if (extra) next = { ...next, rating:target, aim:bounded(next.aim + extra), gameSense:bounded(next.gameSense + extra),
        clutch:bounded(next.clutch + extra), composure:bounded(next.composure + extra), utility:bounded(next.utility + extra),
        marketValue:target * 1800 };
    }
    return { next, row: { id: p.id, handle: p.handle, simulatedAge: false, age: age + 1, potential: life.potential,
      before, after: snapshot(next), played, won, acs, scrims, retired, ...(secondary?{ secondary }:{}) } };
  }
  let gain = 0, mechanical = 0, sense = 0, support = 0;
  if (age <= 21) {
    const room = Math.max(0, life.potential - before.rating);
    const practice = Math.min(1, scrims * 0.25);
    const full = Math.min(1, played / 12);
    // No free XP for an unused slot. Round-weighted ACS, real appearances
    // and practice affect pace, bounded both by remaining POT and annual cap.
    const earned = Math.round(practice + full * (2 + Math.min(1, room / 10)
      + Math.max(-0.5, Math.min(1.25, (avg - 180) / 55)) + (winRate - 0.35) * 2));
    const paid = p.rating - before.rating;
    gain = Math.max(0, Math.min(5, room, Math.ceil(room * 0.43), earned) - paid);
    if (age < 20) gain = Math.max(gain, secondTeamAnnualTarget(program,before.rating,life.potential) - p.rating);
    const prodigy = isYouth(p) && !!p.youth.prodigy;
    const focus = program?.focus;
    // Gun-first youngsters' weakest skills catch up without overspending the OVR budget.
    mechanical = gain ? (prodigy && focus !== 'mechanics' ? Math.ceil(gain * .55) : gain) : 0;
    sense = gain + (gain && (prodigy || focus === 'reads') ? 1 : 0);
    support = gain + (gain && (prodigy || focus === 'utility') ? 1 : 0);
    if (gain && focus === 'mechanics') mechanical++;
  } else if (age <= 26) {
    const good = played >= 8 && (avg >= 225 || winRate >= 0.62);
    const rough = played >= 8 && avg < 165 && winRate < 0.40;
    sense = good && p.rating < life.potential ? 1 : 0;
    support = rough ? -1 : 0;
    gain = sense + support;
  } else {
    // The engine has one shared mechanical skill (aim / reaction). Never
    // lower sense, clutch or leadership to fake the veteran's rating loss.
    mechanical = age < 30 ? -1 : -(2 + Number(rng() < Math.min(0.9, (age - 29) * 0.20)));
    gain = Math.round(Math.max(1 - p.aim, mechanical) * 0.55);
  }
  // A workshop draft pins only explicitly set skill sliders, not participation or potential.
  // An idle young custom free agent has DOB already; leave the listing intact.
  const unchanged = !gain && !mechanical && !sense && !support;
  let next = p;
  if (edit || !unchanged || age === 21 || (!p.customProfile && !isYouth(p)))
    next = { ...p, development: { ...p.development, ...life } };
  const locks = edit ? editedSkillLocks(p, edit) : [];
  if (!unchanged) {
    const skill = (key: keyof PlayerAttributes, movement: number) => locks.includes(key) ? p[key] : bounded(p[key] + movement);
    const changes = { aim: skill('aim',mechanical), gameSense: skill('gameSense',sense), clutch: skill('clutch',sense),
      utility: skill('utility',support), composure: skill('composure',support),
      ...(p.iglReading != null ? { iglReading: bounded(p.iglReading + sense) } : {}),
      ...(p.iglCalling != null ? { iglCalling: bounded(p.iglCalling + sense) } : {}) };
    const skillMoved = !edit || Object.entries(changes).some(([key, n]) => p[key as keyof Player] !== n);
    // Don't report a numerical OVR change when all relevant underlying skills were pinned.
    if (skillMoved) {
      const rating = Math.min(life.potential, bounded(p.rating + gain));
      next = { ...next, ...changes, rating,
        marketValue: Math.max(0, (p.marketValue ?? p.rating * 1800) + (rating - p.rating) * 1800) };
    }
  }
  if (edit) next = rememberEditedGrowth(next, edit, locks);
  if (isYouth(next) && next.youth.seasonStart) {
    const youth = { ...next.youth };
    delete youth.seasonStart;
    next = { ...next, youth } as YouthPlayer;
  }
  return { next, row: {
    id: p.id, handle: p.handle, simulatedAge: life.simulatedAge, age: age + 1, potential: life.potential,
    before, after: snapshot(next), played, won, acs, scrims, retired, ...(secondary ? { secondary } : {}),
  } };
}


export function rookie(team: Team, role: Player['role'], year: number, seat: number, used=careerRegenIds({teams:{[team.id]:team}})): Player {
  const key = 'rookie-' + year + '-' + clubKey(team.id) + '-' + seat;
  const rng = createSeededRng(key);
  const roll = (n: number) => Math.floor(rng() * n);
  const rating = 68 + roll(8);
  roll(6); // Retain the old stat/agent RNG cursor; the name uses its own stream.
  const name = proRegenId(team.region,key,used).handle;
  const agents = AGENT_CATALOG.filter(a => a.role === (role === 'Flex' ? 'Initiator' : role));
  const first = roll(agents.length);
  const rare=generationalPotential('rookie/'+team.region+'/'+key);
  const birthYear=year-16-roll(4), ordinary=82+roll(14);
  return withPlayerResidency<Player>({
    id: team.id + ':p:' + key, name, handle: name, teamId: team.id, originRegion: team.region,
    nationality: localSimulationNationality[team.region],
    role, rating, traits: [], agentPool: [...agents.slice(first), ...agents.slice(0, first)].slice(0, 3).map(a => a.id),
    aim: rating + 1, utility: rating, composure: rating, gameSense: rating - 1, clutch: rating,
    ...(rare?{generationalProdigy:true as const}:{}),
    marketValue: rating * 1800, development: {
      birthYear, potential: rare??ordinary, simulatedAge: false,
    },
  });
}

/** Two new domestic free agents per region per season, separate from retiree replacements. */
export function draftMarketRookies(teams: Record<string, Team>, year: number, used=careerRegenIds({teams})): Player[] {
  const clubs = Object.values(teams).sort((a,b) => a.id.localeCompare(b.id));
  const regions = [...new Set(clubs.map(t => t.region))];
  return regions.flatMap((region, i) => {
    const club = clubs.find(t => t.region === region)!;
    return [0, 1].map(j => {
      const role=balancedProspectRole('market/'+region,Math.max(0,year-2024)*2+j);
      const p = rookie(club, role, year, 20 + j, used);
      const flex=role==='Flex'?['Initiator','Controller','Sentinel'].map((r,seat)=>{
        const list=AGENT_CATALOG.filter(a=>a.role===r);
        return list[(year+i+j+seat)%list.length]!.id;
      }):undefined;
      return { ...p, ...(flex?{agentPool:flex}:{}), id: `market-prospect-${year}-${region.toLowerCase()}-${j + 1}`,
        teamId: 'free-agent' };
    });
  });
}

export function settleDevelopment(state: CareerState) {
  const evidence = seasonEvidence(state);
  const year = state.seasonYear;
  const review: SeasonReview = {
    year, team: state.teams[state.userTeamId!]!.shortName, players: [], retirements: 0,
    retiredKeys: [...(state.seasonReview?.retiredKeys ?? [])],
  };
  const retiredPlayers: Player[] = [];
  const used=careerRegenIds(state);
  function settle(p: Player, place: SeasonLine['place'], edit = state.playerPatches[p.id]) {
    const plan = state.youthAcademy.secondTeam?.[playerKey(p)];
    const program = plan?.year === year && plan.club === clubKey(p.teamId) && p.teamId === state.userTeamId ? plan : undefined;
    const { next, row } = settlePlayer(p, year, evidence(p.id), edit, program);
    if (p.teamId === state.userTeamId) review.players.push({ ...row, place });
    if (!row.retired) return next;
    review.retirements++;
    retiredPlayers.push(p);
    if (state.historical) review.retiredKeys.push(playerKey(p));
    return null;
  }
  const academy = state.youthAcademy;
  const prospects = academy.players.map(p => settle(p, '青训')).filter((p): p is YouthPlayer => !!p && isYouth(p));
  const reserves = academy.reserves.flatMap(slot => {
    const player = settle(slot.player, '替补', slot.edit);
    return player ? [{ ...slot, player }] : [];
  });
  // Optional reserve lists are independent of the academy's existing bench.
  const teams: Record<string, Team> = {};
  for (const team of Object.values(state.teams)) {
    const bench = team.reserves?.map(p => settle(p, '替补')).filter((p): p is Player => !!p);
    const active = team.roster.map(p=>settle(p,'首发'));
    const filled = active.filter((p):p is Player=>p!==null);
    const roster = active.map((player,seat) => {
      if (player) return player;
      const p = team.roster[seat]!;
      const preferred = team.id === state.userTeamId ? p.role : missingCoreRole(filled) ?? p.role;
      const best = prospects.filter(q => q.teamId === team.id && playerResidency(q) === team.region &&
        (team.id === state.userTeamId || q.role === preferred))
        .sort((a, b) => Number(b.role === preferred) - Number(a.role === preferred) || b.rating - a.rating)[0];
      const successor = best ?? rookie(team, preferred, year + 1, seat + 1, used);
      if (best) prospects.splice(prospects.indexOf(best), 1);
      const line = review.players.find(r => r.id === p.id);
      if (line) line.successor = successor.handle;
      filled.push(successor);
      return successor;
    });
    teams[team.id] = { ...team, roster, ...(bench ? { reserves: bench } : {}) };
  }
  const freeAgents = state.freeAgents.map(p => settle(p, '替补')).filter((p): p is Player => !!p);
  const nextAcademy = { ...academy, players: prospects, reserves, scouted: false, listed: [] };
  delete nextAcademy.secondTeam; // The annual review keeps secondary totals; next season starts empty.
  return { ...carryEdits({ teams, freeAgents }, state.playerPatches), seasonReview: normalizeSeasonReview(review)!, retiredPlayers,
    youthAcademy: nextAcademy };
}
