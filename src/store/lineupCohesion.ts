import type { ScheduleMatch, Team } from '../types';
import { playerKey } from '../utils/playerKey';

// An unfamiliar pair starts at 40%; a shared official series earns 10 points,
// a practice map 5. Only the ten pairs on stage count towards team execution.
const NEW_PAIR = 12;
const registeredKeys = (team: Team) => [...team.roster, ...(team.reserves ?? [])].map(playerKey);

function scoreLineup(team: Team, previous?: Team, practice = 0, played?: Set<string>[]): Team {
  const known = previous && new Set(registeredKeys(previous));
  const saved = team.lineupBonds ?? previous?.lineupBonds;
  const bonds: Record<string, number> = {};
  const keys = registeredKeys(team);
  let debt = 0, pairs = 0;
  for (let j = 1; j < keys.length; j++) {
    for (let i = 0; i < j; i++) {
      const a = keys[i]!, b = keys[j]!;
      const pair = JSON.stringify(a < b ? [a, b] : [b, a]);
      const remaining = saved?.[pair];
      let units = known && (!known.has(a) || !known.has(b)) ? NEW_PAIR :
        remaining && Number.isInteger(remaining) && remaining > 0 ? Math.min(NEW_PAIR, remaining) : 0;
      const starting = j < Math.min(5, team.roster.length);
      if (played ? played.some(five=>five.has(a)&&five.has(b)) : starting)
        units = Math.max(0, units - practice);
      if (starting) {
        debt += units;
        pairs++;
      }
      if (units) bonds[pair] = units;
    }
  }
  const lineupCohesion = pairs ? 100 - Math.round(debt * 50 / pairs) / 10 : 100;
  return { ...team, lineupCohesion, ...(saved || Object.keys(bonds).length ? { lineupBonds: bonds } : {}) };
}

// Run after AI starter selection. Stable IDs survive yearly prefixes, roster
// reordering and editing; swapping a substitute back restores the original bonds.
export function reconcileCohesion(previous: Team | undefined, team: Team): Team {
  if (previous && previous.roster === team.roster && previous.reserves === team.reserves) return team;
  return scoreLineup(team, previous);
}

// Called only after import has validated the team's starters and reserves.
export function validStoredCohesion(team: Team): boolean {
  const bonds = team.lineupBonds;
  if (bonds === undefined) return team.lineupCohesion === undefined || team.lineupCohesion === 100;
  if (!bonds || typeof bonds !== 'object' || Array.isArray(bonds) || Object.keys(bonds).length > 21) return false;
  const normalized = scoreLineup(team);
  return normalized.lineupCohesion === team.lineupCohesion &&
    Object.entries(bonds).every(([key, n]) => Object.prototype.hasOwnProperty.call(normalized.lineupBonds!, key) && normalized.lineupBonds![key] === n);
}

export function cohesionAfterPractice(team: Team, maps: number): Team {
  if (!team.lineupBonds || team.lineupCohesion === 100 || !Number.isInteger(maps) || maps < 1) return team;
  return scoreLineup(team, undefined, maps);
}

export function cohesionAfterSeries(teams: Record<string, Team>, match: ScheduleMatch) {
  if (match.status !== 'COMPLETED' || !match.mapResults.length) return teams;
  let next = teams;
  for (const id of [match.teamAId, match.teamBId]) {
    if (!id || !teams[id]) continue;
    const team=teams[id];
    if(!team.lineupBonds || !Object.keys(team.lineupBonds).length) continue;
    const side=id===match.teamAId?'A':'B';
    // Credit a pair once per series, only if it shared at least one played map.
    const played=match.mapResults.map(m=>new Set((m.participants?.[side] ?? team.roster.map(p=>p.id))
      .map(id=>playerKey({id})))).filter(ids=>ids.size===5);
    const trained = scoreLineup(team,undefined,2,played);
    if (trained !== teams[id]) {
      if (next === teams) next = { ...teams };
      next[id] = trained;
    }
  }
  return next;
}
