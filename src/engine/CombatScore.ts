import type { CombatAwards, CombatCounters, CombatPlayerTotals, LivePlayerState, MapScoreRecord, TeamSide } from '../types';

const KILL_BY_ALIVE = [0, 70, 90, 110, 130, 150] as const;
const MULTIKILL_BONUS = 50;
const UTILITY_ASSIST_BONUS = 25;

export function initCombatScore(player: LivePlayerState): void {
  player.acsPoints ??= 0;
  player.acsRounds ??= 0;
  player.acsDamageDealt ??= 0;
  player.nonDamageAssists ??= 0;
  player.shotHits ??= 0;
  player.headshotHits ??= 0;
  player.firstDeaths ??= 0;
}

export function addCombatDamage(player: LivePlayerState, actualDamage: number): void {
  if (player.acsPoints === undefined || actualDamage <= 0) return;
  player.acsPoints += actualDamage;
  player.acsDamageDealt = (player.acsDamageDealt ?? 0) + actualDamage;
}

/** Shared weighting; quick simulation still uses its own independent estimated events. */
export function killCombatPoints(aliveBeforeKill: number, previousRoundKills: number): number {
  const base = KILL_BY_ALIVE[Math.min(5, Math.max(0, aliveBeforeKill))] ?? 0;
  return base + (previousRoundKills > 0 ? MULTIKILL_BONUS : 0);
}

export function addCombatKill(player: LivePlayerState, aliveBeforeKill: number, roundKills: number): void {
  if (player.acsPoints === undefined) return;
  player.acsPoints += killCombatPoints(aliveBeforeKill, roundKills - 1);
}

export function addCombatUtilityAssist(player: LivePlayerState): void {
  player.assists += 1;
  if (player.acsPoints === undefined) return;
  player.nonDamageAssists = (player.nonDamageAssists ?? 0) + 1;
  player.acsPoints += UTILITY_ASSIST_BONUS;
}

export function addCombatCounters<T extends CombatCounters>(total: T, partial: CombatCounters): T {
  // Don't turn unknown historical numbers into observed zeroes.
  if (partial.acsPoints === undefined) return total;
  total.acsPoints = (total.acsPoints ?? 0) + partial.acsPoints;
  total.acsRounds = (total.acsRounds ?? 0) + (partial.acsRounds ?? 0);
  total.nonDamageAssists = (total.nonDamageAssists ?? 0) + (partial.nonDamageAssists ?? 0);
  total.shotHits = (total.shotHits ?? 0) + (partial.shotHits ?? 0);
  total.headshotHits = (total.headshotHits ?? 0) + (partial.headshotHits ?? 0);
  total.firstDeaths = (total.firstDeaths ?? 0) + (partial.firstDeaths ?? 0);
  return total;
}

type ACSRow = Pick<CombatPlayerTotals, 'roundsPlayed' | 'acsRounds' | 'acsPoints'>;
type RankRow = ACSRow & Pick<CombatPlayerTotals, 'playerId' | 'kills' | 'deaths' | 'damageDealt' | 'firstKills'>;

export function completeACS(player: ACSRow): number | null {
  if (!player.roundsPlayed || player.acsRounds !== player.roundsPlayed ||
      player.acsPoints === undefined || !Number.isFinite(player.acsPoints)) return null;
  return player.acsPoints / player.roundsPlayed;
}

function orderBy(a: number, b: number): number {
  return Math.abs(b - a) <= 1e-8 ? 0 : b - a;
}

export function compareCombatPlayers(a: RankRow, b: RankRow): number {
  return orderBy(completeACS(a) ?? -1, completeACS(b) ?? -1)
    || (b.kills - b.deaths) - (a.kills - a.deaths)
    || orderBy(a.damageDealt / Math.max(1, a.roundsPlayed), b.damageDealt / Math.max(1, b.roundsPlayed))
    || b.firstKills - a.firstKills
    || (a.playerId < b.playerId ? -1 : a.playerId > b.playerId ? 1 : 0);
}

export function chooseCombatAwards(rows: readonly CombatPlayerTotals[], winningSide: TeamSide): CombatAwards | null {
  if (new Set(rows.map(row => row.playerId)).size !== rows.length ||
      rows.some(row => completeACS(row) === null)) return null;
  const ranked = [...rows].sort(compareCombatPlayers);
  const A = ranked.find(row => row.teamSide === 'A');
  const B = ranked.find(row => row.teamSide === 'B');
  if (!A || !B) return null;
  return {
    mvpPlayerId: (winningSide === 'A' ? A : B).playerId,
    svpPlayerId: (winningSide === 'A' ? B : A).playerId,
    teamMvpPlayerIds: { A: A.playerId, B: B.playerId },
  };
}

/** Read observed totals, not a cached trophy ID stored under an older rule. */
export function mapCombatAwards(score: MapScoreRecord): CombatAwards | null {
  const { teamAScore:a, teamBScore:b, playerTotals:players } = score;
  const rounds = a + b;
  if (a === b || !players || players.length !== 10 ||
      players.filter(p => p.teamSide === 'A').length !== 5 ||
      players.filter(p => p.teamSide === 'B').length !== 5 ||
      players.some(p => p.roundsPlayed !== rounds)) return null;
  return chooseCombatAwards(players, a > b ? 'A' : 'B');
}
