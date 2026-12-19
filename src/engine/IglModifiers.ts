import type { TeamTacticCommand } from '../types/match';
import type { BuyTier, Player, Team } from '../types/vct';

export const IGL_BASELINE_STAT = 80;
export const IGL_STEP_FACTOR = 0.0025; // Attenuated (~±1.25% per 5 pts around baseline 80) -> ~8-10pp diff (95 vs 78)

export interface TeamIglStats {
  iglPlayer: Player | null;
  reading: number;
  calling: number;
  /** Unfamiliarity of these five, not a change to the captain's ratings. */
  coordinationGap?: number;
  familiarFive?: boolean;
}

export interface IglModifiersSummary {
  refragBonus: number; // ±8% (reading)
  antiThrowBonus: number; // ±8% (reading, man advantage)
  antiEcoDiscipline: number; // ±8% (reading, full vs eco/half)
  pistolSynergy: number; // ±5% (calling, R1 / R13)
  comebackResilience: number; // +0..+4% (calling, trailing >= 4)
  midGameAdaptation: number; // ±8% (reading, after >= 3 consecutive losses)
  timeoutAmplifier: number; // multiplier on timeout buff strength (calling)
  tacticExecutionFactor: number; // multiplier on Coach Console tactic execution (calling)
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function getTeamIgl(team?: Team | null): Player | null {
  if (!team || !team.roster.length) return null;
  const starters = team.roster.slice(0, 5);
  return starters.find(p => p.id === team.designatedIglId) ?? starters.find(p => p.isIgl) ?? null;
}

/** Only a vacant seat elects a successor. Never re-rank starters on form, edits or a side swap. */
export function pinTeamIgl(team: Team): Team {
  const id = getTeamIgl(team)?.id ?? team.roster[0]?.id;
  return id === team.designatedIglId ? team : { ...team, designatedIglId: id };
}

export function getTeamIglStats(team?: Team | null): TeamIglStats {
  const stats = getIglStats(getTeamIgl(team));
  const cohesion = team?.lineupCohesion ?? 100;
  if (cohesion===100 && team?.roster.length===5) stats.familiarFive=true;
  if (Number.isFinite(cohesion) && cohesion < 100) stats.coordinationGap = Math.min(1, (100 - cohesion) / 60);
  return stats;
}

export function getIglStats(iglPlayer: Player | null): TeamIglStats {
  if (!iglPlayer) {
    return {
      iglPlayer: null,
      reading: IGL_BASELINE_STAT,
      calling: IGL_BASELINE_STAT,
    };
  }
  return {
    iglPlayer,
    reading: clamp(iglPlayer.iglReading ?? iglPlayer.gameSense ?? IGL_BASELINE_STAT, 0, 99),
    calling: clamp(iglPlayer.iglCalling ?? iglPlayer.gameSense ?? IGL_BASELINE_STAT, 0, 99),
  };
}

export function callStyle({ iglPlayer, reading, calling }: TeamIglStats) {
  if (calling - reading >= 4) return 'tempo';
  if (reading - calling >= 4) return 'patient';
  if (iglPlayer?.role === 'Duelist' || iglPlayer?.role === 'Initiator') return 'tempo';
  return iglPlayer?.role === 'Sentinel' ? 'patient' : 'balanced';
}

export function getIglModifiersSummary(stats: Pick<TeamIglStats, 'reading' | 'calling'>): IglModifiersSummary {
  const readingDiff = stats.reading - IGL_BASELINE_STAT;
  const callingDiff = stats.calling - IGL_BASELINE_STAT;

  return {
    refragBonus: clamp(readingDiff * IGL_STEP_FACTOR, -0.08, 0.08),
    antiThrowBonus: clamp(readingDiff * IGL_STEP_FACTOR, -0.08, 0.08),
    antiEcoDiscipline: clamp(readingDiff * IGL_STEP_FACTOR, -0.08, 0.08),
    pistolSynergy: clamp(callingDiff * IGL_STEP_FACTOR, -0.05, 0.05),
    comebackResilience: clamp(callingDiff * IGL_STEP_FACTOR, 0, 0.04),
    midGameAdaptation: clamp(readingDiff * IGL_STEP_FACTOR, -0.08, 0.08),
    timeoutAmplifier: clamp(1 + callingDiff * 0.008, 0.9, 1.13),
    tacticExecutionFactor: clamp(1 + callingDiff * 0.0065, 0.92, 1.12),
  };
}

/**
 * Computes Coach Console tactic effectiveness multiplier scaled by team IGL `calling`.
 * Strong callers turn Default / Fast Execute / Fake Split / Aggressive / Save orders into
 * sharper team timing, utility follow-up, and discipline.
 */
export function getTacticExecutionMultiplier(
  calling: number,
  tactic: TeamTacticCommand,
): number {
  if (tactic === 'DEFAULT') {
    return clamp(1 + (calling - IGL_BASELINE_STAT) * 0.0045, 0.95, 1.08);
  }
  return clamp(1 + (calling - IGL_BASELINE_STAT) * 0.0065, 0.92, 1.12);
}

export interface IglTeamCombatContext {
  shooterPlayerId: string;
  iglStats: TeamIglStats;
  roundNumber: number;
  ownScore: number;
  oppScore: number;
  alliedAlive: number;
  enemyAlive: number;
  ownBuyTier?: BuyTier;
  opponentBuyTier?: BuyTier;
  consecutiveLosses: number;
  isRefragWindow: boolean;
  tactic?: TeamTacticCommand;
}

/**
 * Team-level tactical & discipline modifiers driven strictly by IGL `reading` / `calling`.
 *
 * Design Iron Rule: NEVER grants a personal 1v1 aim/duel buff to the IGL player!
 * - `refragBonus` fires during team trade windows (teammates converting a trade).
 * - `antiThrowBonus`, `antiEcoDiscipline`, `pistolSynergy`, `comebackResilience`, and
 *   `midGameAdaptation` represent unit-wide positioning, protocol, and spacing discipline
 *   (and never fire as an isolated 1v1 dueling bonus for the IGL personally).
 */
export function computeIglTeamCombatBonus(ctx: IglTeamCombatContext): number {
  const mods = getIglModifiersSummary(ctx.iglStats);
  let bonus = ctx.iglStats.familiarFive && (ctx.isRefragWindow || ctx.alliedAlive===1) ? .01 : 0;

  const isShooterIgl = ctx.iglStats.iglPlayer?.id === ctx.shooterPlayerId;

  // 1. Trade/refrag coordination across teammates
  if (ctx.isRefragWindow) {
    bonus += mods.refragBonus;
  }

  // 2. Anti-throw discipline when team holds a clear man advantage (e.g. 5v3, 4v2, 3v1)
  if (ctx.alliedAlive > ctx.enemyAlive && ctx.alliedAlive >= 2) {
    bonus += mods.antiThrowBonus;
  }

  // 3. Anti-eco discipline when armed Full Buy faces Eco / Half Buy
  if (
    ctx.ownBuyTier === 'Full' &&
    (ctx.opponentBuyTier === 'Eco' || ctx.opponentBuyTier === 'Half')
  ) {
    bonus += mods.antiEcoDiscipline;
  }

  // 4. Pistol round coordinated setups (R1 & R13): applies to team execution
  if ((ctx.roundNumber === 1 || ctx.roundNumber === 13) && !isShooterIgl) {
    bonus += mods.pistolSynergy;
  }

  // 5. Comeback resilience when trailing by >= 4 rounds
  if (ctx.oppScore - ctx.ownScore >= 4 && !isShooterIgl) {
    bonus += mods.comebackResilience;
  }

  // 6. Mid-game adaptation after >= 3 consecutive round losses
  if (ctx.consecutiveLosses >= 3 && !isShooterIgl) {
    bonus += mods.midGameAdaptation;
  }

  // Coach Console active tactic follow-through amplification (team-level tactical timing)
  if (ctx.tactic && ctx.tactic !== 'DEFAULT' && !isShooterIgl) {
    const execMult = getTacticExecutionMultiplier(ctx.iglStats.calling, ctx.tactic);
    bonus += (execMult - 1) * 0.06;
  }

  return clamp(bonus, -0.14, 0.14);
}

/**
 * Evaluates team-level round win probability edge contributed by the IGL during fast
 * tournament map resolution (`simulateSingleMapScore`), mirroring all 6 real-time IGL hooks.
 */
export function computeTournamentIglRoundEdge(params: {
  iglStats: TeamIglStats;
  roundNumber: number;
  ownScore: number;
  oppScore: number;
  consecutiveLosses: number;
  isEcoUpsetRiskRound: boolean;
}): number {
  const mods = getIglModifiersSummary(params.iglStats);
  // The familiar core can carry a newcomer on rehearsed plays. A five-way
  // breakdown is rarer, but after three losses even one missed adjustment
  // matters. At most 0.14 edge, scaled to 0.336 logit (~8 points at even odds).
  const gap = params.iglStats.coordinationGap ?? 0;
  let edge = params.iglStats.familiarFive ? .004 : -0.14 * (params.consecutiveLosses >= 3 ? gap : gap ** 5);

  // Baseline refrag + anti-throw macro discipline contributes steady round conversion
  edge += mods.refragBonus * 0.38;
  edge += mods.antiThrowBonus * 0.32;

  if (params.roundNumber === 1 || params.roundNumber === 13) {
    edge += mods.pistolSynergy * 1.1;
  }

  if (params.isEcoUpsetRiskRound) {
    edge += mods.antiEcoDiscipline * 0.85;
  }

  if (params.oppScore - params.ownScore >= 4) {
    edge += mods.comebackResilience * 0.9;
  }

  if (params.consecutiveLosses >= 3) {
    edge += mods.midGameAdaptation * 0.85;
  }

  return edge;
}
