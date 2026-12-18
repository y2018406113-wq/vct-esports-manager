import type { InternationalExperience, Player } from '../types';
import { hasTrait } from './TraitModifiers';

export const LAN_OPENING_ROUNDS = 4;
const EXPERIENCED = 3;

export interface OpeningPressure {
  playerId: string;
  handle: string;
  appearances: number;
  kind: 'nerves' | 'composed';
  accuracyScale: number;
  reactionSec: number;
}

export function validInternationalExperience(raw: unknown, lineup?: readonly Player[]): raw is InternationalExperience {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  const {event, appearances} = raw as Partial<InternationalExperience>;
  if ((event !== 'masters' && event !== 'champions') || !appearances ||
      typeof appearances !== 'object' || Array.isArray(appearances)) return false;
  const entries = Object.entries(appearances);
  return entries.length > 0 && entries.length <= 14 &&
    entries.every(([id,count])=>/^[\w.:-]{1,240}$/.test(id) && !Object.prototype.hasOwnProperty.call(Object.prototype,id) &&
      Number.isSafeInteger(count) && count >= 0) &&
    (!lineup || (entries.length === lineup.length && lineup.every(p=>Object.prototype.hasOwnProperty.call(appearances,p.id))));
}

/** A short, deterministic contact penalty; no rolls, damage or tactical-order changes. */
export function internationalPressureForRound(
  experience: InternationalExperience, lineup: readonly Player[], mapIndex: number, round: number,
): OpeningPressure[] {
  if (mapIndex !== 0 || round < 1 || round > LAN_OPENING_ROUNDS) return [];
  const time = (LAN_OPENING_ROUNDS - round + 1) / LAN_OPENING_ROUNDS;
  return lineup.flatMap(player => {
    const appearances = experience.appearances[player.id] ?? EXPERIENCED;
    if (appearances >= EXPERIENCED) return [];
    const acclimation = time * (1 - appearances / EXPERIENCED);
    const composed = player.composure >= 88 || hasTrait(player,'big_game');
    const nerves = Math.max(0, Math.min(1, (75 - player.composure) / 19));
    if (!composed && !nerves) return [];
    return [{
      playerId: player.id, handle: player.handle, appearances, kind: composed ? 'composed' : 'nerves',
      accuracyScale: 1 + acclimation * (composed ? 0.012 : -0.036 * nerves),
      reactionSec: acclimation * (composed ? -0.008 : 0.026 * nerves),
    }];
  });
}
