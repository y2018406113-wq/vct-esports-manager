import type { MatchReport, Player, ScrimRecord, Team } from '../types';
import { metric } from './matchReports';

export const validAcademyPotential = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 86 && value <= 95;

/** Tourneys and practice earn XP only when committed by the career. No match RNG. */
export function awardCustomAcademy(p: Player, year: number, xp: number, rollover = false): Player {
  const info = p.customProfile, stats = info?.academy;
  // Club academy players use the native youth progression, not both XP systems.
  if ('youth' in p || !info || !stats || !validAcademyPotential(stats.potential) || !Number.isFinite(xp) || xp <= 0 || p.rating >= stats.potential) return p;
  const startRating = stats.year === year ? stats.startRating : p.rating;
  const points = Math.max(0, Math.min(99, stats.points)) + Math.floor(xp);
  // Immediate development is three steps per season at most. Genuine seasonal
  // participation may pay two more; neither path can overspend the hard POT.
  const step = Math.max(0, Math.min(stats.potential - p.rating, startRating + (rollover ? 5 : 3) - p.rating, Math.floor(points / 100)));
  const rating = p.rating + step;
  const bounded = (value: number) => Math.min(99, value + step);
  return { ...p, rating, ...(step ? { aim: bounded(p.aim), gameSense: bounded(p.gameSense), utility: bounded(p.utility),
    clutch: bounded(p.clutch), composure: bounded(p.composure), marketValue: (p.marketValue ?? p.rating * 1800) + step * 1800 } : {}),
    customProfile: { ...info, academy: { ...stats, year, startRating,
      points: rating >= stats.potential ? 0 : Math.min(99, points - step * 100) } } };
}

function trainTeam(team: Team, year: number, experience: (p: Player) => number) {
  const roster = team.roster.map(p => p.customProfile?.academy ? awardCustomAcademy(p, year, experience(p)) : p);
  return roster.every((p, i) => p === team.roster[i]) ? team : { ...team, roster };
}

export function customAcademyAfterPractice(team: Team, year: number, records: ScrimRecord[]) {
  return trainTeam(team, year, p => 25 * records.filter(record => record.report?.lineup.includes(p.id)).length);
}

export function customAcademyAfterSeries(teams: Record<string, Team>, report?: MatchReport) {
  if (!report || report.scoreOnly) return teams;
  let result = teams;
  for (const id of [report.teamA.id, report.teamB.id]) {
    const team = teams[id];
    if (!team) continue;
    const improved = trainTeam(team, report.year, p => {
      const row = report.players.find(player => player[0] === p.id && player[3] > 0);
      if (!row) return 0;
      const points = metric(row, 'acsPoints');
      const realAcs = points !== undefined && report.maps.every(m => m[3] === 'live') ? points / row[3] : 0;
      return 40 + (realAcs >= 240 ? 25 : realAcs >= 200 ? 10 : 0);
    });
    if (improved !== team) {
      if (result === teams) result = { ...teams };
      result[id] = improved;
    }
  }
  return result;
}
