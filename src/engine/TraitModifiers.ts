import { createSeededRng } from './SeededRng';
import { TRAIT_CONFIG, TRAIT_DEFINITIONS, resolvePlayerTraits } from '../data/traits';
import type { BuyTier, Player, PlayerAttributes, PlayerTraitId, Team } from '../types/vct';

export type StreakyRollState = 'hot' | 'cold' | 'normal';

export interface TraitCommentaryNotice {
  traitId: PlayerTraitId;
  playerId: string;
  playerHandle: string;
  teamId: string;
  text: string;
}

export interface TraitMatchContext {
  roundNumber: number;
  teamAScore: number;
  teamBScore: number;
  isHighStakesMatch?: boolean;
  streakyState?: StreakyRollState;
}

export function getPlayerTraits(player?: Pick<Player, 'id' | 'role' | 'aim' | 'clutch' | 'utility' | 'agentPool' | 'traits'> & { rating?: number; utPrismatic?: boolean } | null): PlayerTraitId[] {
  if (!player) return [];
  if ("allowInferredTraits" in player && player.allowInferredTraits === false && !player.traits?.length) return [];
  if (Array.isArray(player.traits) && player.traits.length > 0) {
    const limit = player.utPrismatic && (player.rating ?? 0) >= 100 ? 3 : 2;
    return player.traits.slice(0, limit);
  }
  return resolvePlayerTraits(player);
}

export function hasTrait(
  player: (Pick<Player, 'id' | 'role' | 'aim' | 'clutch' | 'utility' | 'agentPool' | 'traits'> & { rating?: number; utPrismatic?: boolean }) | undefined | null,
  traitId: PlayerTraitId,
): boolean {
  const explicit = player?.traits;
  // getPlayerTraits exposes a copy of at most two entries (three for OVR 100+ Prismatic cards); membership needs no copy.
  if (Array.isArray(explicit) && explicit.length > 0) {
    if (explicit[0] === traitId || (explicit.length > 1 && explicit[1] === traitId)) return true;
    return player?.utPrismatic === true && (player.rating ?? 0) >= 100 && explicit.length > 2 && explicit[2] === traitId;
  }
  return getPlayerTraits(player).includes(traitId);
}

function clampStat(val: number, cap = 99): number {
  return Math.max(45, Math.min(cap, Math.round(val)));
}

/**
 * Rolls one per-map streaky state (30% +4 hot, 30% -4 cold, 40% normal) for players
 * carrying `streaky`, returning both lookup states and Chinese broadcast messages.
 */
export function rollMapTraitStates(
  roster: Player[],
  teamId: string,
  rng: () => number,
): {
  states: Record<string, StreakyRollState>;
  commentary: TraitCommentaryNotice[];
} {
  const states: Record<string, StreakyRollState> = {};
  const commentary: TraitCommentaryNotice[] = [];

  for (const player of roster) {
    if (!hasTrait(player, 'streaky')) continue;
    const roll = rng();
    if (roll < TRAIT_CONFIG.streaky.hotChance) {
      states[player.id] = 'hot';
      commentary.push({
        traitId: 'streaky',
        playerId: player.id,
        playerHandle: player.handle,
        teamId,
        text: `[特质·状态飘忽] ${player.handle} 本图手感火热（全分项 +${TRAIT_CONFIG.streaky.hotDelta}）！`,
      });
    } else if (roll < TRAIT_CONFIG.streaky.hotChance + TRAIT_CONFIG.streaky.coldChance) {
      states[player.id] = 'cold';
      commentary.push({
        traitId: 'streaky',
        playerId: player.id,
        playerHandle: player.handle,
        teamId,
        text: `[特质·状态飘忽] ${player.handle} 本图手感冰凉（全分项 ${TRAIT_CONFIG.streaky.coldDelta}），需要团队兜底！`,
      });
    } else {
      states[player.id] = 'normal';
    }
  }

  return { states, commentary };
}

/**
 * Computes effective 5-dimensional attributes taking dynamic match-state traits into account:
 * - `streaky`: map-level +4 / -4 / 0
 * - `slow_starter`: R1-R12 (-2), R13-R24 (+2), R25+ OT (+4)
 * - `big_game`: match point (score >= 12), OT (round >= 25), or playoff/international knockout (+3)
 */
export function getEffectivePlayerAttributes(
  player: Player,
  ctx: TraitMatchContext,
): PlayerAttributes & {
  delta: number;
  activeTraitIds: PlayerTraitId[];
} {
  const traits = getPlayerTraits(player);
  let delta = 0;
  const activeTraitIds: PlayerTraitId[] = [];

  if (traits.includes('streaky')) {
    if (ctx.streakyState === 'hot') {
      delta += TRAIT_CONFIG.streaky.hotDelta;
      activeTraitIds.push('streaky');
    } else if (ctx.streakyState === 'cold') {
      delta += TRAIT_CONFIG.streaky.coldDelta;
      activeTraitIds.push('streaky');
    }
  }

  if (traits.includes('slow_starter')) {
    activeTraitIds.push('slow_starter');
    if (ctx.roundNumber >= 25) {
      delta += TRAIT_CONFIG.slow_starter.overtimeDelta;
    } else if (ctx.roundNumber >= 13) {
      delta += TRAIT_CONFIG.slow_starter.secondHalfDelta;
    } else {
      delta += TRAIT_CONFIG.slow_starter.firstHalfDelta;
    }
  }

  const isKeyRound =
    ctx.teamAScore >= 12 ||
    ctx.teamBScore >= 12 ||
    ctx.roundNumber >= 25 ||
    Boolean(ctx.isHighStakesMatch);
  if (traits.includes('big_game') && isKeyRound) {
    delta += TRAIT_CONFIG.big_game.clutchRoundAttributeBonus;
    activeTraitIds.push('big_game');
  }

  const statCap = player.utPrismatic && player.rating >= 100 ? 102 : 99;
  return {
    aim: clampStat(player.aim + delta, statCap),
    gameSense: clampStat(player.gameSense + delta, statCap),
    clutch: clampStat(player.clutch + delta, statCap),
    utility: clampStat(player.utility + delta, statCap),
    composure: clampStat(player.composure + delta, statCap),
    delta,
    activeTraitIds,
  };
}

/**
 * Determines whether an `operator_ace` player should proactively prioritize buying the Operator
 * during Full Buy rounds without touching any EconomyManager credit constants.
 */
export function shouldTraitBuyOperator(
  player: Player | undefined | null,
  availableCredits: number,
  targetTier: BuyTier,
  rng: () => number = createSeededRng(`operator:${player?.id}:${availableCredits}`),
): boolean {
  if (!player || targetTier !== 'Full') return false;
  if (!hasTrait(player, 'operator_ace')) return false;
  if (availableCredits < TRAIT_CONFIG.operator_ace.minCreditsThreshold) return false;
  return rng() < TRAIT_CONFIG.operator_ace.purchaseProbability;
}

export function getTraitMoveSpeedMultiplier(
  player: Player | undefined | null,
  weaponId: string,
  isSaving: boolean,
): number {
  if (!player) return 1;
  if (isSaving && hasTrait(player, 'save_instinct')) {
    return 1 + TRAIT_CONFIG.save_instinct.saveMoveSpeedBonus;
  }
  if (!isSaving && weaponId === 'operator' && hasTrait(player, 'operator_ace')) {
    return TRAIT_CONFIG.operator_ace.rotateMoveSpeedFactor;
  }
  return 1;
}

export function getTraitFirstContactScore(player: Player | undefined | null): number {
  if (!player) return 1;
  return hasTrait(player, 'entry_aggro')
    ? 1 + TRAIT_CONFIG.entry_aggro.firstContactRateBonus
    : 1;
}

export interface TraitCombatInput {
  shooterProfile?: Player;
  targetProfile?: Player;
  shooterWeaponId: string;
  roundNumber: number;
  teamAScore: number;
  teamBScore: number;
  opponentBuyTier?: BuyTier;
  isHighStakesMatch?: boolean;
  streakyStates?: Record<string, StreakyRollState>;
  isOpeningContact: boolean;
  isClutchSituation: boolean;
  isRefragWindow: boolean;
  isIsolatedLurkerDuel: boolean;
  isTargetExposedLurker: boolean;
  isTargetSaving: boolean;
  rng?: () => number;
}

export interface TraitCombatAdjustment {
  accuracyDelta: number;
  damageMultiplier: number;
  triggeredTraits: PlayerTraitId[];
}

export function computeTraitCombatAdjustments(input: TraitCombatInput): TraitCombatAdjustment {
  let accuracyDelta = 0;
  let damageMultiplier = 1;
  const triggeredTraits: PlayerTraitId[] = [];
  const rng = input.rng ?? createSeededRng(
    `trait:${input.shooterProfile?.id}:${input.targetProfile?.id}:${input.roundNumber}`,
  );

  if (input.shooterProfile) {
    const shooterTraits = getPlayerTraits(input.shooterProfile);
    const eff = getEffectivePlayerAttributes(input.shooterProfile, {
      roundNumber: input.roundNumber,
      teamAScore: input.teamAScore,
      teamBScore: input.teamBScore,
      isHighStakesMatch: input.isHighStakesMatch,
      streakyState: input.streakyStates?.[input.shooterProfile.id],
    });
    if (eff.delta !== 0) {
      // Converts ±2..±4 attribute shift cleanly into ±0.9%..±1.8% combat precision impact
      accuracyDelta += eff.delta * 0.0045;
      for (const tid of eff.activeTraitIds) {
        if (!triggeredTraits.includes(tid)) triggeredTraits.push(tid);
      }
    }

    if (input.isOpeningContact && shooterTraits.includes('entry_aggro')) {
      const varianceSwing = (rng() - 0.5) * TRAIT_CONFIG.entry_aggro.openingVarianceSpread * 0.5;
      accuracyDelta += TRAIT_CONFIG.entry_aggro.openingAccuracyShift + varianceSwing;
      triggeredTraits.push('entry_aggro');
    }

    if (
      input.isOpeningContact &&
      input.shooterWeaponId === 'operator' &&
      shooterTraits.includes('operator_ace')
    ) {
      accuracyDelta += TRAIT_CONFIG.operator_ace.sniperFirstShotAccuracyBonus;
      triggeredTraits.push('operator_ace');
    }

    if (input.isClutchSituation && shooterTraits.includes('clutch_master')) {
      accuracyDelta += TRAIT_CONFIG.clutch_master.clutchAccuracyBonus;
      triggeredTraits.push('clutch_master');
    }

    if (input.isRefragWindow && shooterTraits.includes('refrag_specialist')) {
      accuracyDelta += TRAIT_CONFIG.refrag_specialist.refragHitBonus;
      triggeredTraits.push('refrag_specialist');
    }

    if (input.isIsolatedLurkerDuel && shooterTraits.includes('lurker')) {
      accuracyDelta += TRAIT_CONFIG.lurker.isolatedPickBonus;
      triggeredTraits.push('lurker');
    }

    if (
      (input.opponentBuyTier === 'Eco' || input.opponentBuyTier === 'Half') &&
      shooterTraits.includes('eco_hunter')
    ) {
      accuracyDelta += TRAIT_CONFIG.eco_hunter.antiEcoAccuracyBonus;
      damageMultiplier *= TRAIT_CONFIG.eco_hunter.antiEcoDamageScale;
      triggeredTraits.push('eco_hunter');
    }
  }

  if (input.targetProfile) {
    const targetTraits = getPlayerTraits(input.targetProfile);
    if (input.isTargetExposedLurker && targetTraits.includes('lurker')) {
      accuracyDelta += TRAIT_CONFIG.lurker.caughtFlankPenalty;
    }
    if (input.isTargetSaving && targetTraits.includes('save_instinct')) {
      accuracyDelta -= TRAIT_CONFIG.save_instinct.evadeIncomingAccuracyReduction;
    }
  }

  return {
    accuracyDelta,
    damageMultiplier,
    triggeredTraits,
  };
}

export function formatTraitCommentary(
  traitId: PlayerTraitId,
  handle: string,
  contextNote: string,
): string {
  const def = TRAIT_DEFINITIONS[traitId];
  return `[特质·${def.name}] ${handle} ${contextNote}`;
}

/**
 * Evaluates aggregate team power modifier for quick tournament round resolution,
 * preserving streaky/slow_starter/big_game/clutch/refrag/eco_hunter realism off-stream.
 */
export function computeTournamentRoundTraitDelta(
  team: Team,
  roundNumber: number,
  ownScore: number,
  oppScore: number,
  oppEcoDisadvantaged: boolean,
  isHighStakesMatch: boolean,
  streakyStates: Record<string, StreakyRollState>,
): number {
  if (!team.roster.length) return 0;
  let totalDelta = 0;

  for (const player of team.roster) {
    const eff = getEffectivePlayerAttributes(player, {
      roundNumber,
      teamAScore: ownScore,
      teamBScore: oppScore,
      isHighStakesMatch,
      streakyState: streakyStates[player.id],
    });
    totalDelta += eff.delta * 0.25;

    const traits = getPlayerTraits(player);
    if (traits.includes('clutch_master')) totalDelta += 0.22;
    if (traits.includes('refrag_specialist')) totalDelta += 0.18;
    if (traits.includes('save_instinct')) totalDelta += 0.12;
    if (oppEcoDisadvantaged && traits.includes('eco_hunter')) totalDelta += 0.45;
  }

  return totalDelta / team.roster.length;
}
