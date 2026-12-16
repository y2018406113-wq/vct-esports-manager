import { createSeededRng } from '../engine/SeededRng';
import type { Player } from '../types';
import { playerKey } from './playerRegions';

export type TrainingFocus = 'mechanics' | 'reads' | 'utility';
export const TRAINING_FOCUS: Record<TrainingFocus, string> = {
  mechanics: '枪法／反应', reads: '意识／残局', utility: '道具／协同',
};
export const TRAINING_FEE = 9_000;
export const SECOND_TEAM_GAMES = 16;

export interface SecondTeamAssignment {
  club: string;
  year: number;
  active: boolean;
  fixtures: string[];
  wins: number;
  rounds: number;
  points: number;
  mentored: number;
  focus?: TrainingFocus;
}

export function secondTeamStart(club: string, year: number): SecondTeamAssignment {
  return { club, year, active: true, fixtures: [], wins: 0, rounds: 0, points: 0, mentored: 0 };
}

/** Quiet background match estimate: no first-team match/results, budget, or RNG cursor. */
export function recordSecondTeamGame(plan: SecondTeamAssignment, p: Player, fixture: string, mentored: boolean) {
  if (!plan.active || plan.fixtures.includes(fixture) || plan.fixtures.length >= SECOND_TEAM_GAMES) return plan;
  const rng = createSeededRng(JSON.stringify(['academy-two', plan.club, plan.year, playerKey(p), fixture]));
  const won = rng() < Math.max(0.25, Math.min(0.74, 0.42 + (p.rating - 70) * 0.012));
  const rounds = 16 + Math.floor(rng() * 9);
  const acs = Math.round(170 + (p.aim - 70) * 1.3 + (p.gameSense - 70) * 0.55 + (rng() - 0.5) * 45);
  return { ...plan, fixtures: [...plan.fixtures, fixture], wins: plan.wins + Number(won),
    rounds: plan.rounds + rounds, points: plan.points + rounds * acs, mentored: plan.mentored + Number(mentored) };
}

export function secondTeamAnnualTarget(plan: SecondTeamAssignment | undefined, openingRating: number, pot: number): number {
  if (!plan?.fixtures.length) return openingRating;
  const room = Math.max(0, pot - openingRating);
  const full = 4 + Number(room >= 12) + Number(room >= 19) + Number(!!plan.focus) + Number(plan.mentored >= 6);
  return openingRating + Math.min(room, 8, Math.round(full * Math.min(1, plan.fixtures.length / 12)));
}

export function validSecondTeam(plan: SecondTeamAssignment | undefined) {
  return plan && typeof plan.club === 'string' && Number.isSafeInteger(plan.year) && typeof plan.active === 'boolean' &&
    Array.isArray(plan.fixtures) && plan.fixtures.length <= SECOND_TEAM_GAMES &&
    plan.fixtures.every(id => typeof id === 'string' && id.length > 0 && id.length <= 200) &&
    new Set(plan.fixtures).size === plan.fixtures.length && [plan.wins,plan.rounds,plan.points,plan.mentored].every(n=>Number.isSafeInteger(n)&&n>=0) &&
    plan.wins <= plan.fixtures.length && plan.mentored <= plan.fixtures.length &&
    plan.rounds >= 16 * plan.fixtures.length && plan.rounds <= 24 * plan.fixtures.length &&
    plan.points <= 450 * plan.rounds && (!plan.focus || Object.hasOwn(TRAINING_FOCUS, plan.focus));
}
