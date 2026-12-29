import type { AreaAimState } from './AreaEffects';
import type { OffAngleRound } from './OffAngle';
import { createSeededRng } from './SeededRng';
import { WEAPONS_BY_ID } from '../data';
import { aimOnSide } from '../data/playerSideSkills';
import { SmokePhysics } from './SmokePhysics';
import { canYieldAceShot, type AceSupport } from './RoundSpecials';
import { matchupScale, partialCoverScale, tracerless } from './WeaponIdentity';
import { DamageAssists } from './DamageAssists';
import { addCombatDamage } from './CombatScore';
import { armedUltimate, ultFor } from './ProAbilities';
import type {
  ActiveUtilityInstance,
  BuyTier,
  DroppedWeapon,
  KillFeedEvent,
  LivePlayerState,
  Player,
  PlayerTraitId,
  Point2D,
  TacticalMapData,
  TeamSide,
  TeamTacticCommand,
} from '../types';
import {
  HIGH_VALUE_WEAPONS,
  KILL_CREDIT_REWARD,
  WEAPON_TIER_ORDER,
  getWeaponCost,
  clampCredits,
} from './EconomyManager';
import {
  computeIglTeamCombatBonus,
  getIglModifiersSummary,
  type TeamIglStats,
} from './IglModifiers';
import { checkLineOfSight, distance, isSegmentWalkable, segmentToSegmentDistance } from './Navigation';
import {
  DUEL_AND_SNOWBALL_CALIBRATION,
  ECONOMY_TIER_CALIBRATION,
  POST_PLANT_CALIBRATION,
  MAP_UNITS_TO_METERS,
  SMOKE_COMBAT_CALIBRATION,
  getEconomyMatchupHitScale,
  getMapTacticalCalibration,
} from './SimulationCalibration';
import {
  computeTraitCombatAdjustments,
  getEffectivePlayerAttributes,
  hasTrait,
  type StreakyRollState,
} from './TraitModifiers';

export { MAP_UNITS_TO_METERS };
export const REFRAG_WINDOW_SEC: number = DUEL_AND_SNOWBALL_CALIBRATION.refragWindowSec;
export const WEAPON_PICKUP_RANGE = 28;
const QUIET_HEARING_RANGE = 30 / MAP_UNITS_TO_METERS; // 经理模式明区听觉，不能用于隔烟还击
interface PickupContext {
  map: TacticalMapData;
  utilities: ActiveUtilityInstance[];
}

export interface ShotVisualEvent {
  id: string;
  from: Point2D;
  to: Point2D;
  weaponId: string;
  shooterSide: TeamSide;
  shooterId: string;
  headshot: boolean;
  damage: number;
  hit: boolean;
  hideTracer?: boolean;
  suppression?: 'plant' | 'shot';
}

export interface CombatKillRecord {
  event: KillFeedEvent;
  damageDealt: number;
  killerPosition: Point2D;
  victimPosition: Point2D;
  droppedWeapon?: DroppedWeapon;
  triggeredTraits?: PlayerTraitId[];
}

export interface RecentDeathRecord {
  victimId: string;
  victimSide: TeamSide;
  killerId: string;
  killerSide: TeamSide;
  position: Point2D;
  timeSec: number;
}

export interface CombatStepContext {
  aceSupport?: AceSupport;
  map: TacticalMapData;
  players: LivePlayerState[];
  rosterById: Record<string, Player>;
  activeUtilities: ActiveUtilityInstance[];
  droppedWeapons: DroppedWeapon[];
  roundNumber: number;
  roundTimeSec: number;
  firstBloodTaken: boolean;
  isPlayerMoving: (playerId: string) => boolean;
  areaAimState?: (playerId: string) => AreaAimState | undefined;
  internationalPressure?: ReadonlyMap<string, {accuracyScale: number; reactionSec: number}>;
  /** First contact team relay; leaves aiming, damage and individual clutches unchanged. */
  compositionRelaySec?: Readonly<Record<TeamSide, number>>;
  offAngles?: OffAngleRound;
  onShot?: (player: LivePlayerState, target: Point2D) => void;
  onFatal?: (player: LivePlayerState) => boolean;
  onKill?: (killer: LivePlayerState, victim: LivePlayerState, enemyAlive: number,
    firstBlood: boolean, damageAssists: string[]) => void;
  isPlayerPlantingOrDefusing: (playerId: string) => boolean;
  rng?: () => number;
  clutchPlayerId?: string | null;
  timeoutBuffTeamA?: string | null;
  timeoutBuffTeamB?: string | null;
  playerAgentFitBonus?: Record<string, number>;
  attackingSide?: TeamSide;
  teamAMastery?: number;
  teamBMastery?: number;
  teamAStyleRating?: number;
  teamBStyleRating?: number;
  teamAScore?: number;
  teamBScore?: number;
  teamABuyTier?: BuyTier;
  teamBBuyTier?: BuyTier;
  teamALossStreak?: number;
  teamBLossStreak?: number;
  isHighStakesMatch?: boolean;
  streakyStates?: Record<string, StreakyRollState>;
  teamAIglStats?: TeamIglStats;
  teamBIglStats?: TeamIglStats;
  teamATactic?: TeamTacticCommand;
  teamBTactic?: TeamTacticCommand;
  isPlayerLurking?: (playerId: string) => boolean;
  isPlayerSaving?: (playerId: string) => boolean;
  spikePlanted?: boolean;
  lastKnownPoint?: (side: TeamSide, enemyId: string) => Point2D | undefined;
  isEnemyKnownBySide?: (
    side: TeamSide,
    enemyId: string,
    maxAgeSec?: number,
  ) => boolean;
}

type SmokeMode = 'none' | 'blind' | 'info' | 'revealed' | 'return_fire' | 'sound';

export interface CombatModifiersResult {
  hitChance: number;
  headshotChance: number;
  holdingAngleBonus: boolean;
  refragBonus: boolean;
  throughSmoke: boolean;
  whileFlashed: boolean;
}

function normalizeAngle(rad: number): number {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function getDamageForDistance(
  weaponId: string,
  distanceUnits: number,
  region: 'head' | 'body' | 'leg',
): number {
  const weapon = WEAPONS_BY_ID[weaponId] ?? WEAPONS_BY_ID.vandal;
  if (!weapon) return 40;

  const meters = distanceUnits * MAP_UNITS_TO_METERS;
  const band =
    // 30 / 0.085 换算再乘回会成为 30.000000000000004；边界仍归前一档。
    weapon.damageFalloff.find(
      (b) => meters >= b.minMeters && meters <= b.maxMeters + 1e-9,
    ) ?? weapon.damageFalloff[weapon.damageFalloff.length - 1];

  return band ? band[region] : 40;
}

export function computeShotModifiers(params: {
  shooter: LivePlayerState;
  target: LivePlayerState;
  shooterProfile?: Player;
  distanceUnits: number;
  los: 'clear' | 'smoke' | 'wall';
  shooterMoving: boolean;
  areaRunning?: boolean;
  targetMoving: boolean;
  isRefragOpportunity: boolean;
  isClutchPlayer: boolean;
  composureBuff?: boolean;
  replayHabitsBuff?: boolean;
  executeBoostBuff?: boolean;
  retakeDisciplineBuff?: boolean;
  agentFitBonus?: number;
  shooterIsDefender?: boolean;
  mapDefenseBias?: number;
  shooterMapMastery?: number;
  shooterStyleRating?: number;
  timeoutAmplifier?: number;
  traitAccuracyDelta?: number;
  iglAccuracyBonus?: number;
  settledFirstShot?: boolean;
  weaponUltimate?: boolean;
  exitFirstShot?: boolean;
  throughSmokeMode?: SmokeMode;
  ownBuyTier?: BuyTier;
  opponentBuyTier?: BuyTier;
  isPostPlant?: boolean;
  isOutnumbered?: boolean;
  trailingRounds?: number;
  mapId?: string;
}): CombatModifiersResult {
  const {
    shooter,
    target,
    shooterProfile,
    distanceUnits,
    los,
    shooterMoving,
    areaRunning = false,
    targetMoving,
    isRefragOpportunity,
    isClutchPlayer,
    composureBuff = false,
    replayHabitsBuff = false,
    executeBoostBuff = false,
    retakeDisciplineBuff = false,
    agentFitBonus = 0,
    shooterIsDefender,
    mapDefenseBias = 0.5,
    shooterMapMastery = 80,
    shooterStyleRating = 82,
    timeoutAmplifier = 1,
    traitAccuracyDelta = 0,
    iglAccuracyBonus = 0,
    settledFirstShot: firstShot = false,
    throughSmokeMode = los === 'smoke'
      ? (target.revealedTimer ?? 0) > 0
        ? 'revealed'
        : isRefragOpportunity
          ? 'info'
          : 'blind'
      : 'none',
    ownBuyTier,
    opponentBuyTier,
    isPostPlant = false,
    isOutnumbered = false,
    trailingRounds = 0,
    mapId,
  } = params;

  const weapon = WEAPONS_BY_ID[shooter.weaponId] ?? WEAPONS_BY_ID.vandal;
  const aim = aimOnSide(shooterProfile?.aim ?? 82, shooterProfile, shooterIsDefender);
  const composure = shooterProfile?.composure ?? 80;
  const clutchStat = shooterProfile?.clutch ?? 80;

  const meters = distanceUnits * MAP_UNITS_TO_METERS;
  const effectiveRange = weapon?.effectiveRangeMeters ?? 45;
  const rangeFactor =
    meters <= effectiveRange
      ? 1.0
      : Math.max(0.45, 1.0 - (meters - effectiveRange) / 60);

  const moving = shooterMoving || areaRunning;
  const holding = !areaRunning && Boolean(shooter.holdingAngle);
  const settledFirstShot = firstShot && !areaRunning;

  // Base hit probability from aim & weapon type
  let hitChance = (0.34 + (aim - 65) * 0.0085) * rangeFactor;
  if (settledFirstShot && !moving) hitChance += (weapon?.firstShotBonus ?? 0) * rangeFactor;
  if (weapon?.category === 'Sniper') {
    hitChance = moving ? 0.16 : (0.58 + (aim - 70) * 0.009) * rangeFactor;
  }
  if (weapon && !params.weaponUltimate) {
    hitChance *= matchupScale(weapon, meters, moving, holding, settledFirstShot);
  }
  if (weapon?.category === 'Sidearm') {
    hitChance *= ECONOMY_TIER_CALIBRATION.pistolHitScale;
  } else if (weapon?.category === 'SMG') {
    hitChance *= ECONOMY_TIER_CALIBRATION.smgHitScale;
  }

  // A committed evacuation is not the usual close-range counter-strafe.
  // Apply the normal rifle movement cost once; mobile SMGs are still less precise.
  if (areaRunning || (moving && weapon?.category !== 'SMG' && meters > 12)) {
    hitChance *= weapon?.category === 'SMG' ? 0.8 : 0.62;
  }

  let headshotChance =
    (weapon?.baseHeadshotTendency ?? 0.3) * (0.78 + (aim - 70) * 0.009);

  // Holding Angle Advantage: anchored angle-holder watching a swinging/moving target (works evenly on both long Ascent and tight Bind/Lotus corridors)
  const holdingAngleBonus =
    (holding && !target.holdingAngle) ||
    (!moving && targetMoving);
  if (holdingAngleBonus) {
    hitChance *= 1.16;
    headshotChance *= 1.12;
  }

  // Refrag / Trade Bonus: teammate died within 2.2s
  if (isRefragOpportunity) {
    hitChance *= 1.32;
    headshotChance *= 1.18;
  }

  // Clutch & composure stability
  if (isClutchPlayer) {
    const clutchMult = 1 + Math.max(0, (clutchStat - 75) * 0.005);
    hitChance *= clutchMult;
    headshotChance *= 1 + Math.max(0, (composure - 75) * 0.004);
  }
  if (composureBuff) {
    const cBoost = isRefragOpportunity ? .09 : (isClutchPlayer || isOutnumbered) ? .04 : .02;
    hitChance *= 1 + cBoost;
  }
  if (replayHabitsBuff && (holdingAngleBonus || isRefragOpportunity)) {
    hitChance *= 1 + Math.min(.04,.035 * timeoutAmplifier);
  }
  if (executeBoostBuff && shooterIsDefender === false) {
    hitChance *= 1 + Math.min(.04,.035 * timeoutAmplifier);
  }
  if (retakeDisciplineBuff && shooterIsDefender === true) {
    hitChance *= 1 + Math.min(.04,.035 * timeoutAmplifier);
  }
  if (agentFitBonus !== 0) {
    hitChance *= 1 + agentFitBonus;
    headshotChance *= 1 + agentFitBonus * 0.6;
  }
  if (traitAccuracyDelta !== 0 || iglAccuracyBonus !== 0) {
    hitChance *= Math.max(0.75, 1 + traitAccuracyDelta + iglAccuracyBonus);
  }

  // Map side-bias subtle nudge (symmetric across defense-leaning and attack-leaning maps)
  if (shooterIsDefender !== undefined) {
    const defBiasDelta = mapDefenseBias - 0.5;
    const biasScale = 0.85;
    if (shooterIsDefender) {
      hitChance *= 1 + defBiasDelta * biasScale;
    } else {
      hitChance *= 1 - defBiasDelta * biasScale;
    }
  }

  const masteryDelta = (shooterMapMastery - 80) / 100;
  hitChance *= 1 + masteryDelta * 0.45;
  headshotChance *= 1 + masteryDelta * 0.35;

  const styleDelta = (shooterStyleRating - 82) / 100;
  hitChance *= 1 + styleDelta * 0.35;

  hitChance *= getEconomyMatchupHitScale(ownBuyTier, opponentBuyTier);
  if (isOutnumbered) {
    hitChance *= DUEL_AND_SNOWBALL_CALIBRATION.outnumberedHitScale;
  }
  if (trailingRounds > 0) {
    hitChance *=
      1 +
      Math.min(
        DUEL_AND_SNOWBALL_CALIBRATION.maxTrailingFocusBonus,
        trailingRounds * DUEL_AND_SNOWBALL_CALIBRATION.trailingRoundFocusScale,
      );
  }
  if (isPostPlant && shooterIsDefender !== undefined) {
    hitChance *= shooterIsDefender
      ? POST_PLANT_CALIBRATION.retakeDefenderHitScale
      : POST_PLANT_CALIBRATION.postPlantAttackerHitScale;
  }
  if (mapId && shooterIsDefender !== undefined) {
    const mapCal = getMapTacticalCalibration(mapId);
    hitChance *= shooterIsDefender
      ? mapCal.defenderHitScale
      : mapCal.attackerHitScale;
  }

  if (params.exitFirstShot && los === 'clear' && !moving && holding && !shooter.blindTimer) {
    hitChance *= SMOKE_COMBAT_CALIBRATION.exitFirstHitScale;
  }

  const throughSmoke = los === 'smoke';
  if (throughSmoke) {
    if (throughSmokeMode === 'sound') {
      // 声区不是锁定目标。即使高瞄准、架枪和补枪叠加也只按混烟几率结算。
      hitChance = SMOKE_COMBAT_CALIBRATION.soundHitChance;
      headshotChance = SMOKE_COMBAT_CALIBRATION.blindSpamHeadshotChance;
    } else if (throughSmokeMode === 'blind') {
      // Rule 1 (Blind spam): symmetric flat ultra-low chance; ignores aim/angle modifiers
      hitChance = SMOKE_COMBAT_CALIBRATION.blindSpamHitChance;
      headshotChance = SMOKE_COMBAT_CALIBRATION.blindSpamHeadshotChance;
    } else if (throughSmokeMode === 'revealed') {
      hitChance *= SMOKE_COMBAT_CALIBRATION.revealedSmokeHitScale;
      headshotChance *= SMOKE_COMBAT_CALIBRATION.infoSmokeHeadshotScale;
    } else if (throughSmokeMode === 'info') {
      hitChance *= SMOKE_COMBAT_CALIBRATION.infoSmokeHitScale;
      headshotChance *= SMOKE_COMBAT_CALIBRATION.infoSmokeHeadshotScale;
    } else {
      hitChance *= SMOKE_COMBAT_CALIBRATION.returnFireSmokeHitScale;
      headshotChance *= SMOKE_COMBAT_CALIBRATION.infoSmokeHeadshotScale;
    }
  }

  const whileFlashed = (shooter.blindTimer ?? 0) > 0;
  if (whileFlashed) {
    hitChance *= 0.14;
    headshotChance *= 0.25;
  }

  return {
    hitChance: Math.max(0.015, Math.min(0.92, hitChance)),
    headshotChance: Math.max(0.04, Math.min(0.75, headshotChance)),
    holdingAngleBonus: throughSmokeMode === 'blind' || throughSmokeMode === 'sound' ? false : holdingAngleBonus,
    refragBonus: isRefragOpportunity,
    throughSmoke,
    whileFlashed,
  };
}

export function shouldDropWeapon(weaponId: string): boolean {
  if (HIGH_VALUE_WEAPONS.has(weaponId) || weaponId === 'bucky') return true;
  return (WEAPON_TIER_ORDER[weaponId] ?? 0) >= 4;
}

export function getWeaponDisplayShort(weaponId: string): string {
  const map: Record<string, string> = {
    operator: 'OP',
    vandal: 'VAN',
    phantom: 'PHN',
    guardian: 'GRD',
    bulldog: 'BLD',
    odin: 'ODN',
    spectre: 'SPC',
    marshal: 'MRS',
    judge: 'JDG',
    sheriff: 'SHR',
    stinger: 'STG',
    ghost: 'GHS',
    classic: 'CLS',
  };
  return map[weaponId] ?? weaponId.slice(0, 3).toUpperCase();
}

export class CombatResolver {
  constructor(
    readonly damageAssists = new DamageAssists(),
    private readonly matchEventId?: (prefix: string) => string,
  ) {}

  private fireCooldownSec: Map<string, number> = new Map();
  private reactionDelaySec: Map<string, number> = new Map();
  private areaRunners = new Set<string>();
  private recentDeaths: RecentDeathRecord[] = [];
  private smoke = new SmokePhysics();
  private recentGunfire = new Map<string, { at: number; position?: Point2D }>();
  private magazineState = new Map<string, { remaining: number; reloadUntil: number; lastShot: number }>();
  private uidCounter = 0;

  public resetRound(): void {
    this.damageAssists.clear();
    this.fireCooldownSec.clear();
    this.reactionDelaySec.clear();
    this.areaRunners.clear();
    this.recentDeaths = [];
    this.recentGunfire.clear();
    this.smoke.reset();
    this.magazineState.clear();
  }

  private nextId(prefix: string): string {
    if (this.matchEventId) return this.matchEventId(prefix);
    this.uidCounter += 1;
    return `${prefix}-${this.uidCounter}`;
  }

  public isRefragTarget(
    shooterSide: TeamSide,
    targetId: string,
    roundTimeSec: number,
    windowSec = REFRAG_WINDOW_SEC,
    shooterPosition?: Point2D,
  ): boolean {
    if (!this.recentDeaths.length) return false;
    return this.recentDeaths.some(
      (d) =>
        d.victimSide === shooterSide &&
        d.killerId === targetId &&
        d.killerSide !== shooterSide &&
        roundTimeSec >= d.timeSec && roundTimeSec - d.timeSec <= windowSec &&
        (!shooterPosition || distance(shooterPosition, d.position) <= 120),
    );
  }

  public recordExternalDeath(record: RecentDeathRecord): void {
    this.recentDeaths.push(record);
  }

  public processWeaponPickups(
    players: LivePlayerState[],
    droppedWeapons: DroppedWeapon[],
    isBusy: (playerId: string) => boolean,
    context?: PickupContext,
  ) {
    const pickups: Array<{ playerId: string; pickedWeaponId: string; teammate?: boolean }> = [];
    if (!droppedWeapons.length) return pickups;
    // 同时经过冥驹时，让低配队友先选；不改变战斗或阵容的原始迭代顺序。
    const prioritize = droppedWeapons.some(d => d.weaponId === 'operator' && d.ownerSide);
    const eligible = prioritize ? [...players]
      .sort((a, b) => getWeaponCost(a.weaponId) - getWeaponCost(b.weaponId)) : players;
    for (const p of eligible) {
      if (!p.alive || isBusy(p.playerId) || (p.blindTimer ?? 0) > 0) continue;

      const currentTier = WEAPON_TIER_ORDER[p.weaponId] ?? 0;
      let bestIdx = -1;
      let bestTier = currentTier;

      for (let i = 0; i < droppedWeapons.length; i++) {
        const drop = droppedWeapons[i]!;
        const dropTier = WEAPON_TIER_ORDER[drop.weaponId] ?? 0;
        if (dropTier <= bestTier) continue;
        if (distance(p.position, drop.position) > WEAPON_PICKUP_RANGE) continue;
        if (context && !isSegmentWalkable(context.map, p.position, drop.position)) continue;
        if (context?.utilities.some(u => u.utilityType === 'wall' && u.remainingSec > 0 && u.endPosition &&
          (u.agentId === 'sage' || u.agentId === 'deadlock') &&
          segmentToSegmentDistance(p.position, drop.position, u.position, u.endPosition) <= u.radius)) continue;
        bestTier = dropTier;
        bestIdx = i;
      }

      if (bestIdx !== -1) {
        const picked = this.pickUpDrop(p, droppedWeapons, bestIdx);
        pickups.push({ playerId: p.playerId, pickedWeaponId: picked.weaponId, teammate: picked.ownerSide === p.teamSide });
      }
    }

    return pickups;
  }

  /** Only the caller that reached and reserved a real drop may transfer it. */
  public pickUpDrop(p: LivePlayerState, droppedWeapons: DroppedWeapon[], index: number): DroppedWeapon {
    const [picked] = droppedWeapons.splice(index, 1);
    const oldWeapon = p.weaponId;
    p.weaponId = picked!.weaponId;
    if (shouldDropWeapon(oldWeapon)) {
      droppedWeapons.push({
        id: this.nextId('drop'), weaponId: oldWeapon, ownerSide: p.teamSide,
        position: { ...p.position }, droppedAtRound: picked!.droppedAtRound,
      });
    }
    return picked!;
  }

  // 每 tick 都会扫敌；只有发现目标或听到声源才建立接触记录。
  // 将高频视野扫描与低频命中/结算隔离，避免罕见事件反复使整段热循环退优化。
  private acquireContact(
    shooter: LivePlayerState,
    alivePlayers: LivePlayerState[],
    ctx: CombatStepContext,
    refragWindow: number,
    areaAim: AreaAimState | undefined,
    rng: () => number,
    onKnownEnemy?: (observingSide: TeamSide, enemyId: string, pos: Point2D) => void,
  ) {
    // 逐对判断，保留本帧先手淘汰和单挑隔离；无需为每个射手另建一份敌人数组。
    let hasOpponent = false;

    // Find best visible / actionable enemy
    let bestTarget: LivePlayerState | null = null;
    let bestLos: 'clear' | 'smoke' = 'clear';
    let bestSmokeMode: SmokeMode = 'none';
    let bestScore = -Infinity;
    let bestInCone = false;
    let deliberatelyQuiet = false;
    const offAngle = ctx.offAngles?.hasPlans && ctx.offAngles.ready(shooter.playerId) ? ctx.offAngles : undefined;
    let lastContact: Point2D | undefined;
    const armed = armedUltimate(shooter);
    const ability = armed ? ultFor(shooter.agentId) : undefined;
    const equipmentId = armed?.profile ?? (shooter.disarmedSec ? shooter.sidearmId ?? 'classic' : shooter.weaponId);
    const shooterWeapon = WEAPONS_BY_ID[equipmentId] ?? WEAPONS_BY_ID.vandal;
    const canBlindSpam =
      // 架枪者专注守烟边；无真实信息时不靠随机盲扫抢占自己的出烟首发。
      areaAim !== 'running' && !shooter.holdingAngle && shooterWeapon?.category !== 'Sniper' &&
      (this.fireCooldownSec.get(shooter.playerId) ?? 0) <= 0;

    for (const enemy of alivePlayers) {
      if (!enemy.alive || enemy.teamSide === shooter.teamSide ||
          (shooter.duelAgainst && shooter.duelAgainst !== enemy.playerId) ||
          (enemy.duelAgainst && enemy.duelAgainst !== shooter.playerId)) continue;
      hasOpponent = true;
      const dist = distance(shooter.position, enemy.position);
      if (ability && dist > ability.rangeMeters / MAP_UNITS_TO_METERS) continue;
      const angleToEnemy = Math.atan2(
        enemy.position.y - shooter.position.y,
        enemy.position.x - shooter.position.x,
      );
      const angleDiff = Math.abs(normalizeAngle(angleToEnemy - shooter.facingRad));
      const isRevealed = (enemy.revealedTimer ?? 0) > 0;
      const lastShot = this.recentGunfire.get(enemy.playerId);
      // 明视野里仍能听见近处消音射击，只有非消音曳光能留下隔烟回击坐标。
      const recentlyShot = lastShot && (lastShot.position || dist <= QUIET_HEARING_RANGE) &&
        ctx.roundTimeSec - lastShot.at < SMOKE_COMBAT_CALIBRATION.returnFireWindowSec;
      const isRefrag = this.isRefragTarget(
        shooter.teamSide,
        enemy.playerId,
        ctx.roundTimeSec,
        refragWindow, shooter.position,
      );
      const teammateSpotted = isRefrag && Boolean(ctx.isEnemyKnownBySide?.(
        shooter.teamSide, enemy.playerId, SMOKE_COMBAT_CALIBRATION.infoWindowSec,
      ));

      // FOV awareness FIRST before expensive polygon raycast
      if (
        angleDiff > Math.PI * 0.48 &&
        dist > 85 &&
        !isRevealed &&
        !(isRefrag && teammateSpotted) &&
        !recentlyShot
      ) {
        continue;
      }

      const los = checkLineOfSight(
        ctx.map,
        shooter.position,
        enemy.position,
        ctx.activeUtilities,
      );
      if (los === 'wall') continue;

      let smokeMode: SmokeMode = 'none';
      let estimate: Point2D | undefined;
      if (los === 'smoke') {
        if (isRevealed) {
          smokeMode = 'revealed';
        } else if (this.smoke.inside(enemy) || this.smoke.inside(shooter)) {
          // 同烟贴脸走 clear；其余烟内目标不能依靠听声、补枪或旧点位锁定实时坐标。
          continue;
        } else {
          // 隔烟仅能向上一次报点或上一条枪线还击；补枪资格不是透视权限。
          if (isRefrag ? teammateSpotted : ctx.isEnemyKnownBySide?.(
            shooter.teamSide, enemy.playerId, SMOKE_COMBAT_CALIBRATION.infoWindowSec,
          )) estimate = ctx.lastKnownPoint?.(shooter.teamSide, enemy.playerId);
          if (estimate) smokeMode = 'info';
          else if (recentlyShot && lastShot.position && dist <= SMOKE_COMBAT_CALIBRATION.blindSpamMaxDistUnits) {
            estimate = lastShot.position;
            smokeMode = 'return_fire';
          } else if (canBlindSpam && angleDiff <= SMOKE_COMBAT_CALIBRATION.blindSpamAngleRad &&
              dist <= SMOKE_COMBAT_CALIBRATION.blindSpamMaxDistUnits &&
              Math.sin(angleDiff) * dist <= SMOKE_COMBAT_CALIBRATION.soundCellUnits / 2 &&
              rng() < SMOKE_COMBAT_CALIBRATION.blindSpamAttemptChance) {
            // 旧盲扫只沿原准星，不向烟后人转头或画出精确的敌方位置。
            estimate = {
              x: shooter.position.x + Math.cos(shooter.facingRad) * dist,
              y: shooter.position.y + Math.sin(shooter.facingRad) * dist,
            };
            smokeMode = 'blind';
          } else continue;
          if (distance(estimate, enemy.position) > SMOKE_COMBAT_CALIBRATION.soundCellUnits ||
              checkLineOfSight(ctx.map, shooter.position, estimate, ctx.activeUtilities) === 'wall') continue;
        }
      } else if (!this.smoke.inside(enemy) && !this.smoke.inside(shooter)) {
        // 同烟贴脸只在两人间可见，独立侦察技能仍按原规则结算。
        if (!shooter.blindTimer) onKnownEnemy?.(shooter.teamSide, enemy.playerId, enemy.position);
      }

      const clearInCone = !!offAngle && los === 'clear' && angleDiff <= Math.PI * 0.48;
      if (offAngle && clearInCone && offAngle.ignorePassed(shooter, enemy, ctx.roundTimeSec, angleToEnemy, dist) && !isRefrag) {
        deliberatelyQuiet = true;
        continue;
      }
      let score = 1000 - dist;
      if (los === 'clear') score += 500;
      else if (smokeMode === 'revealed') score += 260;
      else if (smokeMode === 'info') score += 180;
      else if (smokeMode === 'return_fire') score += 140;
      else score -= 400; // Blind spam never beats real targets
      // Commit to the confirmed killer first. A trade does not grant sight through smoke or walls.
      if (isRefrag && !shooter.blindTimer && (los === 'clear' || isRevealed)) score += 1200;
      if (isRevealed) score += 120;
      if (angleDiff < 0.35) score += 80;

      if (score > bestScore) {
        bestScore = score;
        bestTarget = enemy;
        bestInCone = clearInCone;
        bestLos = los;
        bestSmokeMode = smokeMode;
        lastContact = estimate;
      }
    }

    const cue = !armed && !bestTarget && !deliberatelyQuiet ? this.smoke.hear(shooter, equipmentId, ctx) : undefined;
    if (!bestTarget && !cue) {
      if (hasOpponent) this.reactionDelaySec.delete(shooter.playerId);
      return;
    }
    if (cue) {
      bestSmokeMode = 'sound';
      bestLos = 'smoke';
    }
    return { bestTarget, bestLos, bestSmokeMode, lastContact, armed, ability, equipmentId, shooterWeapon, cue, bestInCone };
  }

  public step(
    dt: number,
    ctx: CombatStepContext,
    onKnownEnemy?: (
      observingSide: TeamSide,
      enemyId: string,
      pos: Point2D,
    ) => void,
  ): {
    shots: ShotVisualEvent[];
    kills: CombatKillRecord[];
  } {
    const rng = ctx.rng ?? createSeededRng(`combat:${ctx.map.id}:${ctx.roundNumber}:${ctx.roundTimeSec}`);
    const shots: ShotVisualEvent[] = [];
    const kills: CombatKillRecord[] = [];

    // Prune expired death trade windows
    if (this.recentDeaths.length) this.recentDeaths = this.recentDeaths.filter(
      (d) => ctx.roundTimeSec - d.timeSec <= REFRAG_WINDOW_SEC + 1.0,
    );

    // Tick fire cooldowns
    for (const [id, cd] of this.fireCooldownSec.entries()) {
      const next = cd - dt;
      if (next <= 0) this.fireCooldownSec.delete(id);
      else this.fireCooldownSec.set(id, next);
    }

    const alivePlayers = ctx.players.filter((p) => p.alive);
    this.smoke.tick(ctx, alivePlayers);
    let firstBloodAwarded = ctx.firstBloodTaken;

    // Alternate initiative without consuming the shared shot RNG or changing target lookup.
    const reverse = (ctx.roundNumber + Math.round(ctx.roundTimeSec / dt)) % 2 === 1;
    for (let i = 0; i < alivePlayers.length; i++) {
      const shooter = alivePlayers[reverse ? alivePlayers.length - 1 - i : i]!;
      if (!shooter.alive) continue; // Could have died earlier in this tick
      const areaAim = ctx.areaAimState?.(shooter.playerId);
      if (areaAim === 'running') {
        // Forget the pre-evasion hold, but allow imperfect shots if a target
        // remains visible and the gunner actually acquires it during the run.
        if (!this.areaRunners.has(shooter.playerId)) this.reactionDelaySec.delete(shooter.playerId);
        this.areaRunners.add(shooter.playerId);
      } else {
        this.areaRunners.delete(shooter.playerId);
        if (areaAim === 'settling') {
          this.reactionDelaySec.delete(shooter.playerId);
          continue;
        }
      }
      if (ctx.isPlayerPlantingOrDefusing(shooter.playerId)) continue;
      // A full flash breaks tracking and team intel. Partial glimpses retain the existing blinded-shot penalty.
      if ((shooter.blindTimer ?? 0) > 0.35) {
        this.reactionDelaySec.delete(shooter.playerId);
        continue;
      }

      const shooterMastery =
        shooter.teamSide === 'A'
          ? (ctx.teamAMastery ?? 80)
          : (ctx.teamBMastery ?? 80);
      const shooterStyleRating =
        shooter.teamSide === 'A'
          ? (ctx.teamAStyleRating ?? 82)
          : (ctx.teamBStyleRating ?? 82);
      const shooterIsDefender =
        ctx.attackingSide !== undefined
          ? shooter.teamSide !== ctx.attackingSide
          : undefined;
      const caller = shooter.teamSide === 'A' ? ctx.teamAIglStats : ctx.teamBIglStats;
      const refragWindow = Math.max(1.5, Math.min(2.5, REFRAG_WINDOW_SEC +
        (shooterMastery - 80) * 0.01 + ((caller?.calling ?? 80) - 80) * 0.012));

      const contact = this.acquireContact(shooter, alivePlayers, ctx, refragWindow, areaAim, rng, onKnownEnemy);
      if (!contact) continue;
      const { bestLos, bestSmokeMode, lastContact, armed, ability, equipmentId, shooterWeapon, cue } = contact;
      const pressure = armed ? undefined : ctx.internationalPressure?.get(shooter.playerId);
      let { bestTarget } = contact;
      if (ctx.aceSupport && bestTarget === ctx.aceSupport.opponent && bestLos === 'clear' &&
          !ctx.isPlayerPlantingOrDefusing(ctx.aceSupport.lead.playerId) &&
          canYieldAceShot(shooter, ctx.aceSupport)) continue;
      const aimPoint = cue?.area ?? lastContact ?? bestTarget!.position;
      const aimAngle = Math.atan2(aimPoint.y - shooter.position.y, aimPoint.x - shooter.position.x);
      const shooterMoving = areaAim === 'running' || ctx.isPlayerMoving(shooter.playerId);
      const targetMoving = bestTarget ? ctx.isPlayerMoving(bestTarget.playerId) : false;
      const exitFirstShot = areaAim !== 'running' && bestLos === 'clear' && !!bestTarget &&
        this.smoke.hasFirstShot(shooter.playerId, bestTarget.playerId);
      const isRefragOpp = !!bestTarget && !shooter.blindTimer &&
        (bestLos === 'clear' || bestSmokeMode === 'revealed') && this.isRefragTarget(
          shooter.teamSide, bestTarget.playerId, ctx.roundTimeSec, refragWindow, shooter.position,
        );

      const shooterTimeoutBuff =
        shooter.teamSide === 'A' ? ctx.timeoutBuffTeamA : ctx.timeoutBuffTeamB;

      const shooterOwnScore = shooter.teamSide === 'A' ? ctx.teamAScore ?? 0 : ctx.teamBScore ?? 0;
      const shooterOppScore = shooter.teamSide === 'A' ? ctx.teamBScore ?? 0 : ctx.teamAScore ?? 0;
      const shooterIglStats = shooter.teamSide === 'A' ? ctx.teamAIglStats : ctx.teamBIglStats;
      const aliveSameSide: LivePlayerState[] = [], aliveOppSide: LivePlayerState[] = [];
      for (const p of ctx.players) {
        if (!p.alive) continue;
        (p.teamSide === shooter.teamSide ? aliveSameSide : aliveOppSide).push(p);
      }
      const isClutchSituation =
        aliveSameSide.length === 1 && aliveOppSide.length >= 1;
      const isOutnumbered = aliveSameSide.length < aliveOppSide.length;

      // First-sight reaction gate (angle holders & refrag traders react faster, scaled by side bias & mastery)
      if (!this.reactionDelaySec.has(shooter.playerId)) {
        const profile = ctx.rosterById[shooter.playerId];
        const effAttrs = profile
          ? getEffectivePlayerAttributes(profile, {
              roundNumber: ctx.roundNumber,
              teamAScore: ctx.teamAScore ?? 0,
              teamBScore: ctx.teamBScore ?? 0,
              isHighStakesMatch: ctx.isHighStakesMatch,
              streakyState: ctx.streakyStates?.[shooter.playerId],
            })
          : null;
        const aimNorm = (aimOnSide(effAttrs?.aim ?? profile?.aim ?? 80, profile, shooterIsDefender) - 65) / 35;
        let react = 0.24 - aimNorm * 0.1;
        const holdingAngleReact =
          areaAim !== 'running' && ((Boolean(shooter.holdingAngle) && !bestTarget?.holdingAngle) ||
          (!shooterMoving && targetMoving));
        if (holdingAngleReact) react *= 0.71; // Holding angle advantage
        if (exitFirstShot) react *= SMOKE_COMBAT_CALIBRATION.exitReactionScale;
        if (isRefragOpp) react *= 0.6; // Refrag quick-swing
        if (!ctx.firstBloodTaken && !firstBloodAwarded && hasTrait(profile, 'entry_aggro')) {
          react *= 0.9;
        }
        if (isClutchSituation && hasTrait(profile, 'clutch_master')) {
          react *= 0.88;
        }
        if (shooterTimeoutBuff === 'ANTI_ECO_PROTOCOL' && shooterIsDefender === true) {
          react *= .96;
        }
        if (shooterTimeoutBuff === 'PISTOL_EXECUTE_BOOST' && shooterIsDefender === true && ctx.spikePlanted) {
          react *= .96;
        }
        if (shooterTimeoutBuff === 'CLUTCH_COMPOSURE' && (isClutchSituation || isRefragOpp)) {
          react *= .96;
        }
        if ((shooterTimeoutBuff === 'UTILITY_SYNC' || shooterTimeoutBuff === 'FAKE_WEAK') && shooterIsDefender === false) {
          react *= .96;
        }
        if (shooterIsDefender !== undefined) {
          const defBiasDelta = ctx.map.defenseWinBias - 0.5;
          const reactScale = 0.65;
          react *= shooterIsDefender ? 1 - defBiasDelta * reactScale : 1 + defBiasDelta * reactScale;
        }
        if (isOutnumbered) {
          react *= DUEL_AND_SNOWBALL_CALIBRATION.outnumberedReactScale;
        }
        react *= 1 - ((shooterMastery - 80) / 100) * 0.45;
        if (pressure) react += pressure.reactionSec;
        if (!isClutchSituation && (shooterIsDefender!==undefined)) react+=ctx.compositionRelaySec?.[shooter.teamSide]??0;
        if ((shooter.blindTimer ?? 0) > 0) react += 0.25;
        this.reactionDelaySec.set(shooter.playerId, Math.max(0.05, react));
      }

      const reactLeft =
        bestSmokeMode === 'blind' ? 0 : (this.reactionDelaySec.get(shooter.playerId) ?? 0) - dt;
      if (bestSmokeMode !== 'blind') {
        this.reactionDelaySec.set(shooter.playerId, reactLeft);
        if (areaAim !== 'running') shooter.facingRad = aimAngle;
      }
      if (reactLeft > 0) continue;
      if (bestLos === 'clear' && bestTarget && this.smoke.reacquiring(shooter.playerId, bestTarget.playerId)) continue;

      if ((this.fireCooldownSec.get(shooter.playerId) ?? 0) > 0) continue;

      // Weapon fire rate burst pacing (valorant burst cadence ~0.18s-0.35s for rifles, 1.3s for op)
      const weapon = shooterWeapon;
      const ambush = ctx.offAngles && bestTarget && contact.bestInCone && !armed && !shooterMoving && !shooter.blindTimer &&
        !isRefragOpp && ctx.offAngles.ready(shooter.playerId) &&
        (!weapon?.reloadSec || ctx.roundTimeSec >= (this.magazineState.get(shooter.playerId + ':' + equipmentId)?.reloadUntil ?? 0))
        ? ctx.offAngles.beforeShot(shooter, bestTarget, ctx.roundTimeSec, aimAngle,
            distance(shooter.position, bestTarget.position), aliveOppSide.length)
        : undefined;
      if (ambush === 'wait') continue;
      let settledFirstShot = false;
      if (!armed && weapon?.reloadSec) {
        const magId = shooter.playerId + ':' + equipmentId;
        let magazine = this.magazineState.get(magId);
        if (!magazine) {
          magazine = { remaining: weapon.magazineSize, reloadUntil: 0, lastShot: -Infinity };
          this.magazineState.set(magId, magazine);
        }
        if (ctx.roundTimeSec < magazine.reloadUntil) continue;
        if (!magazine.remaining) magazine.remaining = weapon.magazineSize;
        settledFirstShot = ctx.roundTimeSec - magazine.lastShot >= 0.45;
        magazine.lastShot = ctx.roundTimeSec;
        magazine.remaining -= 1;
        if (!magazine.remaining) magazine.reloadUntil = ctx.roundTimeSec + weapon.reloadSec;
      }
      const fireInterval = armed?.interval ?? (
        weapon && (weapon.category === 'Sniper' || weapon.category === 'Shotgun')
          ? 1 / Math.max(0.5, weapon.fireRate)
          : Math.max(0.16, Math.min(0.32, 2.2 / Math.max(4, weapon?.fireRate ?? 10)))
      ) * (shooter.agentId === 'reyna' && shooter.ultimateSec ? 0.8 : 1);
      const effectiveInterval =
        bestLos === 'smoke'
          ? fireInterval * (weapon?.category === 'Heavy' ? 2 : SMOKE_COMBAT_CALIBRATION.smokeFireCooldownScale)
          : fireInterval;
      this.fireCooldownSec.set(shooter.playerId, effectiveInterval);
      this.smoke.consume(shooter.playerId);
      const quiet = !armed && tracerless(equipmentId);
      const concealed = quiet && (bestLos === 'smoke' || this.smoke.inside(shooter));
      // 精确报点与声音走不同通道，消音混烟既不产生曳光，也不触发基于曳光的还击。
      if (this.smoke.inside(shooter)) this.smoke.emit(shooter, ctx.roundTimeSec, 'shot', quiet);
      if (concealed || this.smoke.inside(shooter)) this.recentGunfire.delete(shooter.playerId);
      else if (bestSmokeMode !== 'return_fire') {
        this.recentGunfire.set(shooter.playerId, {
          at: ctx.roundTimeSec, position: quiet ? undefined : { ...shooter.position },
        });
      }

      const shot: ShotVisualEvent = {
        id: this.nextId('shot'), from: { ...shooter.position }, to: { ...aimPoint },
        weaponId: ability?.id ?? equipmentId, shooterSide: shooter.teamSide, shooterId: shooter.playerId,
        headshot: false, damage: 0, hit: false,
      };
      if (concealed) shot.hideTracer = true;
      shots.push(shot);
      if (ctx.offAngles?.hasPlans) ctx.offAngles.fired(shooter, ctx.roundTimeSec);
      if (cue) {
        shot.suppression = cue.kind;
        bestTarget = this.smoke.resolve(cue, ctx, shooter) ?? null;
      }
      if (!bestTarget) {
        // 已扣除射击间隔/弹药；原声区已空则只保留一次未命中，不追踪移动目标。
        ctx.onShot?.(shooter, shot.to);
        continue;
      }

      const distUnits = distance(shooter.position, bestTarget.position);
      const shooterProfile = ctx.rosterById[shooter.playerId];
      const targetProfile = ctx.rosterById[bestTarget.playerId];
      const shooterOwnBuyTier =
        shooter.teamSide === 'A' ? ctx.teamABuyTier : ctx.teamBBuyTier;
      const opponentBuyTier =
        shooter.teamSide === 'A' ? ctx.teamBBuyTier : ctx.teamABuyTier;
      const shooterLossStreak =
        shooter.teamSide === 'A' ? ctx.teamALossStreak ?? 0 : ctx.teamBLossStreak ?? 0;
      const shooterTactic =
        shooter.teamSide === 'A' ? ctx.teamATactic : ctx.teamBTactic;

      const shooterNearTeammate = aliveSameSide.some(
        (ally) =>
          ally.playerId !== shooter.playerId &&
          distance(ally.position, shooter.position) <= 170,
      );
      const targetNearTeammate = aliveOppSide.some(
        (enemy) =>
          enemy.playerId !== bestTarget.playerId &&
          distance(enemy.position, bestTarget.position) <= 170,
      );

      const traitAdj = computeTraitCombatAdjustments({
        shooterProfile,
        targetProfile,
        shooterWeaponId: equipmentId,
        roundNumber: ctx.roundNumber,
        teamAScore: ctx.teamAScore ?? 0,
        teamBScore: ctx.teamBScore ?? 0,
        opponentBuyTier,
        isHighStakesMatch: ctx.isHighStakesMatch,
        streakyStates: ctx.streakyStates,
        isOpeningContact: !ctx.firstBloodTaken && !firstBloodAwarded,
        isClutchSituation,
        isRefragWindow: isRefragOpp,
        isIsolatedLurkerDuel:
          !shooterNearTeammate &&
          (Boolean(ctx.isPlayerLurking?.(shooter.playerId)) || hasTrait(shooterProfile, 'lurker')),
        isTargetExposedLurker:
          !targetNearTeammate &&
          aliveSameSide.length >= 2 &&
          (Boolean(ctx.isPlayerLurking?.(bestTarget.playerId)) || hasTrait(targetProfile, 'lurker')),
        isTargetSaving: Boolean(ctx.isPlayerSaving?.(bestTarget.playerId)),
        rng,
      });

      const iglBonus = shooterIglStats
        ? computeIglTeamCombatBonus({
            shooterPlayerId: shooter.playerId,
            iglStats: shooterIglStats,
            roundNumber: ctx.roundNumber,
            ownScore: shooterOwnScore,
            oppScore: shooterOppScore,
            alliedAlive: aliveSameSide.length,
            enemyAlive: aliveOppSide.length,
            ownBuyTier: shooterOwnBuyTier,
            opponentBuyTier,
            consecutiveLosses: shooterLossStreak,
            isRefragWindow: isRefragOpp,
            tactic: shooterTactic,
          })
        : 0;

      const timeoutAmp = shooterIglStats
        ? getIglModifiersSummary(shooterIglStats).timeoutAmplifier
        : 1;

      const mods = computeShotModifiers({
        shooter: equipmentId === shooter.weaponId ? shooter : { ...shooter, weaponId: equipmentId },
        target: bestTarget,
        shooterProfile,
        distanceUnits: distUnits,
        los: bestLos,
        shooterMoving: armed?.mobile ? false : shooterMoving,
        areaRunning: areaAim === 'running',
        targetMoving,
        isRefragOpportunity: isRefragOpp,
        isClutchPlayer: ctx.clutchPlayerId === shooter.playerId,
        composureBuff: shooterTimeoutBuff === 'CLUTCH_COMPOSURE',
        replayHabitsBuff: shooterTimeoutBuff === 'ANTI_ECO_PROTOCOL',
        executeBoostBuff: shooterTimeoutBuff === 'UTILITY_SYNC' || shooterTimeoutBuff === 'FAKE_WEAK',
        retakeDisciplineBuff: shooterTimeoutBuff === 'PISTOL_EXECUTE_BOOST',
        agentFitBonus: ctx.playerAgentFitBonus?.[shooter.playerId] ?? 0,
        shooterIsDefender,
        mapDefenseBias: ctx.map.defenseWinBias,
        shooterMapMastery: shooterMastery,
        shooterStyleRating,
        timeoutAmplifier: timeoutAmp,
        traitAccuracyDelta: traitAdj.accuracyDelta,
        iglAccuracyBonus: iglBonus,
        settledFirstShot,
        weaponUltimate: !!armed,
        exitFirstShot,
        throughSmokeMode: bestSmokeMode,
        ownBuyTier: shooterOwnBuyTier,
        opponentBuyTier,
        isPostPlant: Boolean(ctx.spikePlanted),
        isOutnumbered,
        trailingRounds: Math.max(0, shooterOppScore - shooterOwnScore),
        mapId: ctx.map.id,
      });

      const cover = !armed && weapon && bestLos === 'clear'
        ? partialCoverScale(ctx.map, shooter.position, bestTarget.position, weapon) : 1;
      const didHit = rng() <= mods.hitChance * cover * (pressure?.accuracyScale ?? 1);
      let isHeadshot = false;
      let rawDamage = 0;

      if (didHit && bestTarget.focusShieldSec) {
        bestTarget.focusShieldSec = 0;
      } else if (didHit) {
        isHeadshot = rng() <= mods.headshotChance;
        const bodyOrLeg = rng() < 0.84 ? 'body' : 'leg';
        const hitRegion = isHeadshot ? 'head' : bodyOrLeg;
        rawDamage = Math.round(
          (armed?.damage[hitRegion] ?? getDamageForDistance(equipmentId, distUnits, hitRegion)) *
            traitAdj.damageMultiplier,
        );

        const absorbed = Math.min(
          bestTarget.armor,
          Math.round(rawDamage * 0.66),
        );
        bestTarget.armor = Math.max(0, bestTarget.armor - absorbed);
        const hpDamage = Math.max(1, rawDamage - absorbed);
        const appliedDmg = Math.min(bestTarget.hp, hpDamage);
        bestTarget.hp = Math.max(0, bestTarget.hp - hpDamage);
        bestTarget.damageRecoverySec = 1;
        shooter.damageDealt = (shooter.damageDealt ?? 0) + appliedDmg + absorbed;
        addCombatDamage(shooter, appliedDmg + absorbed);
        this.damageAssists.record(shooter, bestTarget, appliedDmg + absorbed, ctx.roundTimeSec);
      }

      if (didHit && shooter.acsPoints !== undefined) {
        shooter.shotHits = (shooter.shotHits ?? 0) + 1;
        if (isHeadshot) shooter.headshotHits = (shooter.headshotHits ?? 0) + 1;
      }

      shot.headshot = isHeadshot;
      shot.damage = rawDamage;
      shot.hit = didHit;
      if (ambush === 'rear' && didHit && rawDamage > 0) ctx.offAngles?.hit();

      if (didHit && bestTarget.hp <= 0 && !ctx.onFatal?.(bestTarget)) {
        bestTarget.alive = false;
        bestTarget.hp = 0;
        ctx.offAngles?.kill(shooter, bestTarget, ambush === 'rear', ctx.roundTimeSec);
        bestTarget.deaths += 1;
        shooter.kills += 1;
        const damageAssists = this.damageAssists.settle(bestTarget, shooter, ctx.players, ctx.roundTimeSec);
        shooter.credits = clampCredits(shooter.credits + KILL_CREDIT_REWARD);
        shooter.ultPoints = Math.min(shooter.maxUltPoints, shooter.ultPoints + 1);
        bestTarget.ultPoints = Math.min(
          bestTarget.maxUltPoints,
          bestTarget.ultPoints + 1,
        );

        const isFirstBlood = !firstBloodAwarded;
        if (isFirstBlood) {
          firstBloodAwarded = true;
          shooter.firstKills = (shooter.firstKills ?? 0) + 1;
        }
        ctx.onKill?.(shooter, bestTarget, aliveOppSide.length, isFirstBlood, damageAssists);

        // Record for Refrag window detection
        this.recentDeaths.push({
          victimId: bestTarget.playerId,
          victimSide: bestTarget.teamSide,
          killerId: shooter.playerId,
          killerSide: shooter.teamSide,
          position: { ...bestTarget.position },
          timeSec: ctx.roundTimeSec,
        });

        let droppedWeapon: DroppedWeapon | undefined;
        if (shouldDropWeapon(bestTarget.weaponId)) {
          droppedWeapon = {
            id: this.nextId('drop'),
            weaponId: bestTarget.weaponId,
            ownerSide: bestTarget.teamSide,
            position: { ...bestTarget.position },
            droppedAtRound: ctx.roundNumber,
          };
          ctx.droppedWeapons.push(droppedWeapon);
        }

        const killEvent: KillFeedEvent = {
          id: this.nextId('kill'),
          roundNumber: ctx.roundNumber,
          timestampSec: Number(ctx.roundTimeSec.toFixed(1)),
          killerId: shooter.playerId,
          killerHandle: shooter.handle,
          killerSide: shooter.teamSide,
          victimId: bestTarget.playerId,
          victimHandle: bestTarget.handle,
          victimSide: bestTarget.teamSide,
          weaponId: ability?.id ?? equipmentId,
          abilityId: ability?.id,
          abilityNameZh: ability?.nameZh,
          headshot: isHeadshot,
          throughSmoke: mods.throughSmoke,
          killerAgentId: shooter.agentId,
          victimAgentId: bestTarget.agentId,
          isFirstBlood,
          isRefrag: mods.refragBonus,
          whileFlashed: mods.whileFlashed,
          killPosition: { ...shooter.position },
          victimPosition: { ...bestTarget.position },
        };

        kills.push({
          event: killEvent,
          damageDealt: rawDamage,
          killerPosition: { ...shooter.position },
          victimPosition: { ...bestTarget.position },
          droppedWeapon,
          triggeredTraits: traitAdj.triggeredTraits,
        });
        if (ability && shooter.agentId === 'chamber') {
          ctx.activeUtilities.push({
            id: this.nextId('slow'), ownerPlayerId: shooter.playerId, ownerSide: shooter.teamSide,
            agentId: shooter.agentId, utilityType: 'slow', position: { ...bestTarget.position },
            radius: 48, totalSec: 3.5, remainingSec: 3.5,
          });
        }
        if (ability && shooter.agentId === 'neon') shooter.ultimateSec = ability.durationSec;
        if (shooter.agentId === 'reyna' && shooter.ultimateSec) shooter.hp = Math.min(100, shooter.hp + 30);
      }
      ctx.onShot?.(shooter, shot.to);
      if (ability && shooter.agentId !== 'neon') {
        shooter.ultimateAmmo = !bestTarget.alive && shooter.agentId === 'jett'
          ? ability.charges : Math.max(0, (shooter.ultimateAmmo ?? 0) - 1);
        if (!shooter.ultimateAmmo) shooter.ultimateSec = 0;
      }
    }

    return { shots, kills };
  }
}
