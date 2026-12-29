import { AREA_AIM_SETTLE_SEC, escapeLane, nearbyHazards, objectiveCovered, openLane, splitStepThreatened,
  type AreaAimState } from './AreaEffects';
import { PlayerMicro, type DetourInput, type PaceInput } from './PlayerMicro';
import { committedDirection, MovementWatch, MOVEMENT_COMMIT_SEC } from './MovementIntent';
import { createSeededRng } from './SeededRng';
import { OffAngleRound } from './OffAngle';
import { AGENTS_BY_ID, WEAPONS_BY_ID } from '../data';
import { EXTENDED_PLANS } from '../data/extendedAgents';
import { armedUltimate, PRO_KITS, shouldUseWeaponUlt, ultFor } from './ProAbilities';
import { diagnose } from './CoachTimeout';
import { desperateSave, EXECUTE, readyForExecute, RETAKE, RetakeClock } from './UtilityChoreographer';
import { OPENING_HOLD_SEC } from './CoachControl';
import { chooseGuard, DEFUSE_DURATION_SEC, DEFUSE_RADIUS, DefuseDuel, isolateAngle } from './PostPlant';
import { MAP_UNITS_TO_METERS } from './CombatResolver';
import {
  ACE_SUPPORT_START, ACE_SUPPORT_FLASH, ACE_SUPPORT_LANE,
  PISTOL_ECO_STACK_START, PISTOL_ECO_STACK_READY, ABYSS_EDGE_ROUTE,
  aceSupportGroup, canYieldAceShot, aceSupportLane, choosePistolEcoStack, separateEcoHold, ecoStackAtPosts,
  canTakeAbyssEdge, findAbyssEdge, stepAbyssEdge, type AceSupport, type EcoStackHold, type AbyssEdge,
} from './RoundSpecials';
import { smokeEdgeHold } from './SmokePhysics';
import { respondToPlant, type PlantResponse } from './PlantResponse';
import { spikeWalk } from './SpikeObjectives';
import { holdRange, weaponHold } from './WeaponIdentity';
import {
  resolveWhiteboardOrder, WB_MAP_MARGIN, WHITEBOARD_HOLD_SEC, whiteboardMarkInRange,
  type ResolvedBoardOrder,
} from './TacticalWhiteboard';
import { attackSmokeSpots } from '../data/maps/smokes';
import type {
  AttackCallId,
  BuyTier,
  CoachOrder,
  DefenseCallId,
  DroppedWeapon,
  LivePlayerState,
  MicroStyle,
  Player,
  Point2D,
  SiteId,
  RoundHistoryEntry,
  RoundStrategyHistory,
  TacticalAdjustment,
  TacticalRead,
  SmokeSpot,
  TacticalMapData,
  TacticalMarker,
  TacticalPhase,
  TacticalPlaybook,
  TeamSide,
  TeamTacticCommand,
  TelestratorRoute,
  WhiteboardPlan,
} from '../types';
import { getWeaponCost, HIGH_VALUE_WEAPONS, isChamberAgent, isKeyBuyRound } from './EconomyManager';
import { getTacticExecutionMultiplier, type TeamIglStats } from './IglModifiers';
import { IglRound } from './IglCalls';
import { attackOpen, defenseOpen, leadDuties } from './ScriptPlanner';
import { openingChoices, midChoices, postChoices, defOpening, defMid, defPost, type TacticScript } from '../data/tacticScripts';
import { attackCalls, CALL_LABELS, chooseCall, defenseCalls, defensiveLanes, recentTacticalReads,
  type RoundCall } from './StrategicCalls';
import { planSplit, splitSetup, splitGates, selectAttackSite, splitContact, splitPace } from './SplitExecute';
import { canDefault, midfieldControlPoint, planControl, stageControl, weakSide, type DefaultControl } from './DefaultControl';
import {
  checkLineOfSight,
  distance,
  findNearestWalkablePoint,
  findPath,
  getLedgeJump,
  routeThrough,
  isPointWalkable,
  isSegmentWalkable,
  pointInPolygon,
  segmentToSegmentDistance,
} from './Navigation';
import {
  getTraitMoveSpeedMultiplier,
  hasTrait,
} from './TraitModifiers';
import {
  POST_PLANT_CALIBRATION,
  getMapTacticalCalibration,
} from './SimulationCalibration';
import type { UtilitySystem } from './UtilitySystem';

export const BASE_MOVE_SPEED = 62; // map units / sec (~5.4m/s)
export const PLANT_DURATION_SEC = 4.0;
const PLANT_RADIUS = 26;
const SPIKE_PICKUP_RADIUS = 28;
const LATE_PLANT_SEC = 15;
const STUCK_PLANT_SEC = 25;
const SPIKE_RUN_SPEED = 1.08;
const OPENING_SCOUT_SEC = 3.2;
// Keep initial cover during the economy call; rotate as a group after deployment.
const PISTOL_ECO_STACK_COMMIT_SEC = 2.2;
export { DEFUSE_DURATION_SEC, HALF_DEFUSE_SEC } from './PostPlant';

export type AttackerTacticalRole =
  | 'ENTRY'
  | 'SUPPORT'
  | 'CONTROLLER'
  | 'INITIATOR'
  | 'LURK';

export interface KnownEnemyInfo {
  playerId: string;
  position: Point2D;
  lastSeenRoundSec: number;
}

interface ActorMovementState {
  evacuation?: string;
  areaDisplacedAt?: number;
  motionWatch: MovementWatch;
  pressureCommitment?: { until: number; kind: string; threat: Point2D; label: string; recovering: boolean };
  breakout?: { until: number; kind: string; path: Point2D[]; index: number; goal: Point2D };
  nextBreakoutAttempt?: number;
  rawGoal: Point2D;
  goal: Point2D;
  waypoints: Point2D[];
  waypointIndex: number;
  isMoving: boolean;
  watchTarget: Point2D;
  speedMultiplier: number;
  speedBoostTimer: number;
  repathCooldownSec: number;
}

interface SpikeTrip {
  actor: LivePlayerState;
  target: Point2D;
  path: Point2D[];
  arrival: number;
  site?: SiteId;
}

interface BoardExecution extends ResolvedBoardOrder {
  reached: number;
  heldSec: number;
  nextCastSec: number;
}

/** 哨位单摸三段状态机：A 静步控边架枪 → B 主动推进拦截回防 → C 深层绕后 */
export type SentinelLurkPhase = 'A_CONTROL' | 'B_INTERCEPT' | 'C_FLANK';

export interface RoundPlan {
  roundNumber: number;
  teamAScore: number;
  teamBScore: number;
  targetSite: SiteId;
  secondarySite: SiteId;
  defaultDurationSec: number;
  attackingMastery: number;
  defendingMastery: number;
  attackingStyleRating: number;
  defendingStyleRating: number;
  executeStartSec: number | null;
  splitThroughMid: boolean;
  splitMainCount?: number;
  executeSmokeAttempted: boolean;
  executeSmokesThrown: boolean;
  retakeSmokeThrown: boolean;
  retakeAreaThrown: boolean;
  executeFlashThrown: boolean;
  executeEntryLaunched: boolean;
  executeTradeLaunched: boolean;
  earlyReconThrown: boolean;
  sentinelTrapsPlaced: boolean;
  defenseCounterUtilThrown: boolean;
  attackerRoles: Map<string, AttackerTacticalRole>;
  defenderAssignedSites: Map<string, SiteId | 'Mid'>;
  postPlantAssignments: Map<string, { position: Point2D; watchPoint: Point2D }>;
  retakeAssignments: Map<
    string,
    { staging: Point2D; entry: Point2D; arrivedAtStagingSec: number | null; authoredCover?: boolean }
  >;
  teamTactics: Record<TeamSide, TeamTacticCommand>;
  fakeStartSec: number | null;
  fakeUtilityThrown: boolean;
  baited?: number;
  paceMultiplierBySide: Record<TeamSide, number>;
  knownEnemiesByTeam: Record<TeamSide, Map<string, KnownEnemyInfo>>;
  defuseTapAlert: DefuseDuel['alert'];
  fakeDefuseState: DefuseDuel;
}

export interface TacticalRoundStateSnapshot {
  tacticalPhase: TacticalPhase;
  targetSite: SiteId;
  plantingProgress: number;
  plantingPlayerId: string | null;
  defuseProgress: number;
  defusingPlayerId: string | null;
  isFakeDefuse: boolean;
  spikeHalfDefused: boolean;
  defuseCue?: DefuseDuel['cue'];
  spikePlanted: boolean;
  spikeSite: SiteId | null;
  spikePosition: Point2D | null;
  droppedSpikePosition: Point2D | null;
}

export interface TacticalEventOutput {
  spikePlantedNow?: { site: SiteId; position: Point2D; planterId: string };
  spikeDefusedNow?: { defuserId: string };
  defuseStarted?: boolean;
  fakeDefuseTriggered?: { defuserId: string; defuserHandle: string };
  aceFireSupport?: AceSupport;
  abyssFall?: { actorId: string };
  commentaryMessages: Array<{
    text: string;
    category: 'TACTIC' | 'UTILITY' | 'SPIKE';
    importance: 'normal' | 'highlight';
    pressurePlay?: { playerId: string; label: string };
  }>;
}

function getSiteZone(map: TacticalMapData, site: SiteId) {
  return (
    map.siteZones.find((s) => s.site === site) ?? map.siteZones[0]!
  );
}

// 点位只依赖静态地图。按地图对象隔离，避免每次技能决策重新筛选、排序导航节点。
const approachCache = new WeakMap<TacticalMapData, Map<string, Point2D>>();
const holdCache = new WeakMap<TacticalMapData, Map<string, { position: Point2D; watch: Point2D }>>();

type RetakeRoute = TacticalMapData['retakeNodes'][number];
type StaticRoutes = {
  navNodes: TacticalMapData['navNodes'];
  retakeNodes: TacticalMapData['retakeNodes'];
  spawn: Point2D;
  mid: TacticalMapData['navNodes'][number] | undefined;
  firstMid: TacticalMapData['navNodes'][number] | undefined;
  setups: Record<SiteId, ReturnType<typeof splitSetup>>;
  nearby: Record<SiteId, RetakeRoute[]>;
  far: Record<SiteId, RetakeRoute | undefined>;
};
const routeCache = new WeakMap<TacticalMapData, StaticRoutes>();

function staticRoutes(map: TacticalMapData): StaticRoutes {
  let cached = routeCache.get(map);
  if (cached?.navNodes === map.navNodes && cached.retakeNodes === map.retakeNodes && cached.spawn === map.attackerSpawn) return cached;
  const mids = map.navNodes.filter(n => n.zone === 'Mid');
  const nearby: StaticRoutes['nearby'] = { A: [], B: [], C: [] };
  for (const node of map.retakeNodes) nearby[node.targetSite].push(node);
  const farFor = (site: SiteId) => [...nearby[site]].sort((a, b) =>
    distance(b.stagingPosition, map.attackerSpawn) - distance(a.stagingPosition, map.attackerSpawn))[0];
  cached = { navNodes: map.navNodes, retakeNodes: map.retakeNodes, spawn: map.attackerSpawn,
    mid: mids[Math.floor(mids.length / 2)] ?? mids[0], firstMid: mids[0],
    setups: { A: splitSetup(map, 'A'), B: splitSetup(map, 'B'), C: splitSetup(map, 'C') },
    nearby, far: { A: farFor('A'), B: farFor('B'), C: farFor('C') } };
  routeCache.set(map, cached);
  return cached;
}

function findSiteApproachNode(map: TacticalMapData, site: SiteId, preferDeep = false): Point2D {
  let cache = approachCache.get(map);
  if (!cache) approachCache.set(map, cache = new Map());
  const key = preferDeep ? site + ':deep' : site;
  const point = cache.get(key);
  if (point) return point;
  const selected = selectSiteApproachNode(map, site, preferDeep);
  cache.set(key, selected);
  return selected;
}

function selectSiteApproachNode(
  map: TacticalMapData,
  site: SiteId,
  preferDeep = false,
): Point2D {
  const siteNodes = map.navNodes.filter((n) => n.zone === site);
  const siteZone = getSiteZone(map, site);

  const candidates = siteNodes.filter((n) =>
    preferDeep
      ? (n.id.includes('choke') ||
          n.id.includes('front') ||
          n.id.includes('short') ||
          n.id.includes('main') ||
          n.id.includes('door')) &&
        !n.id.includes('entry') &&
        !n.id.includes('lobby')
      : n.id.includes('lobby') || n.id.includes('entry') || n.id.includes('main'),
  );
  if (candidates.length > 0) {
    // Pick choke nearest site when preferDeep, or staging lobby farthest from site
    const sorted = [...candidates].sort((a, b) =>
      preferDeep
        ? distance(a.position, siteZone.center) - distance(b.position, siteZone.center)
        : distance(b.position, siteZone.center) - distance(a.position, siteZone.center),
    );
    return sorted[0]!.position;
  }

  // Fallback to node closest to site but on attacker side
  const sorted = [...siteNodes].sort(
    (a, b) =>
      distance(a.position, map.attackerSpawn) -
      distance(b.position, map.attackerSpawn),
  );
  return sorted[0]?.position ?? siteZone.center;
}

function findDefenderHoldSpot(map: TacticalMapData, site: SiteId | 'Mid', slotIndex: number) {
  let cache = holdCache.get(map);
  if (!cache) holdCache.set(map, cache = new Map());
  const key = site + slotIndex;
  const point = cache.get(key);
  if (point) return point;
  const selected = selectDefenderHoldSpot(map, site, slotIndex);
  cache.set(key, selected);
  return selected;
}

function selectDefenderHoldSpot(
  map: TacticalMapData,
  site: SiteId | 'Mid',
  slotIndex: number,
): { position: Point2D; watch: Point2D } {
  if (site === 'Mid') {
    const midNodes = map.navNodes.filter((n) => n.zone === 'Mid');
    // Fracture's west arm is on the attacker's outer ring, not a Mid Top.
    // Hold the rotation hub between sites, looking towards the western link.
    if (map.spawnZones.attack.secondSpawn) {
      const hub = midNodes.find(n => n.id === 'mid-courtyard');
      const west = midNodes.find(n => n.id === 'mid-west');
      if (hub && west) return { position: hub.position, watch: west.position };
    }
    const chosen =
      midNodes.find((n) => n.id.includes('market') || n.id === 'garage-door' || n.id.includes('window') || n.id.includes('pizza')) ??
      midNodes.find((n) => n.id.includes('top') || n.id === 'garage') ??
      midNodes[0];
    const midWatch =
      midNodes.find((n) => n.id.includes('bottom') || n.id.includes('courtyard') || n.id.includes('doors'))?.position ??
      map.attackerSpawn;
    if (chosen) {
      return {
        position: chosen.position,
        watch: midWatch,
      };
    }
  }

  const targetSite: SiteId = site === 'Mid' ? map.sites[0]! : site;
  const siteZone = getSiteZone(map, targetSite);
  const placed = siteZone.defenseHoldPositions;
  if (placed?.length) return placed[slotIndex % placed.length]!;
  const retakeForSite = map.retakeNodes.filter((r) => r.targetSite === targetSite);
  const siteNodes = map.navNodes.filter((n) => n.zone === targetSite);

  const backHold = siteNodes.filter(
    (n) =>
      n.id.includes('heaven') ||
      n.id.includes('back') ||
      n.id.includes('ct') ||
      n.id.includes('stairs') ||
      n.id.includes('site') ||
      n.id.includes('tree'),
  );

  const choke = findSiteApproachNode(map, targetSite, true);
  const preferDeepBackAnchor = getMapTacticalCalibration(map.id).preferBackHoldAnchor;
  if (slotIndex % 2 === 0 && retakeForSite.length > 0 && !preferDeepBackAnchor) {
    const ret = retakeForSite[Math.floor(slotIndex / 2) % retakeForSite.length]!;
    const preferOnSiteCover =
      map.sites.length >= 3 &&
      targetSite === 'B' &&
      !map.navNodes.some((n) => n.zone === 'Mid');
    const pos =
      !preferOnSiteCover && checkLineOfSight(map, ret.entryPosition, siteZone.plantPoint) === 'clear'
        ? ret.entryPosition
        : siteZone.center;
    return {
      position: pos,
      watch: choke,
    };
  }

  const node = backHold[slotIndex % Math.max(1, backHold.length)] ?? siteNodes[0];
  return {
    position: node?.position ?? siteZone.center,
    watch: choke,
  };
}

export class TacticalAI {
  private callers: Partial<Record<TeamSide, IglRound>> = {};

  public getIglCall(side: TeamSide, attacking: boolean): string | undefined {
    const igl = this.callers[side];
    if (!igl) return;
    const name = igl.stats.iglPlayer!.handle;
    const action = igl.message || igl.opening(attacking, this.plan.targetSite);
    return '👑 ' + name + (igl.out ? ' 已出局 · 队友接续：' : ' 呼叫 · ') + action;
  }

  private callSeed = '';
  private attackScript?: TacticScript;
  private defenseScript?: TacticScript;
  private strategyAttack?: RoundCall<AttackCallId>;
  private strategyDefense?: RoundCall<DefenseCallId>;
  private adjustment?: TacticalAdjustment;
  private firstSeenAt?: number;
  private resetUntil = 0;
  private rotateLosses: { side: TeamSide; point: Point2D; at: number }[] = [];
  private rotateReadAt: number | undefined;
  private rotateSampleAt = 0;
  private midRotate?: { from:SiteId; to:SiteId; at:number; reason:'重防'|'烟墙堵点'|'受阻掉人'; guard?:string; hold?:Point2D; route:Point2D; depart:Set<string>; released?:boolean };
  private retake = new RetakeClock();
  private flank?: { at: Point2D; id?: string; until: number };
  private saveRoll = new Map<string,boolean>();
  private nextRead = 0;
  private roundReads: Partial<Record<TeamSide, TacticalRead>> = {};
  private control?: DefaultControl;
  private split?: ReturnType<typeof planSplit>;
  private recentAttacks: RoundHistoryEntry[] = [];
  private openingRead = false;
  private firstBlood?: { side: TeamSide; origin: Point2D };
  private counterFlashUsed = false;
  private plan!: RoundPlan;
  private nextPersonalCast = new Map<string, number>();
  private nextProDecision = new Map<string, number>();
  private anchors = new Map<string, Point2D>();
  private withdrawUntil = new Map<string, number>();
  private pressureReports = new Map<string, number>();
  private roundStartKills = new Map<string, number>();
  private movements: Map<string, ActorMovementState> = new Map();
  private evacuations = 0;
  private readonly frameAttackers: LivePlayerState[] = [];
  private readonly frameDefenders: LivePlayerState[] = [];
  private whiteboardPlayers = new Map<string, BoardExecution>();
  private syncUntil = new Map<number,number>();
  private whiteboardStarted = false;
  private whiteboardAttack?: { target?: TacticalMapData['siteZones'][number] };
  private spikePlantProgress = 0;
  private plantResponse?: PlantResponse;
  private nextPlantCheck = 0;
  private plantingPlayerId: string | null = null;
  private plantingSite?: SiteId;
  private whiteboardPlantPoint?: Point2D;
  // A clear site is an objective, not another transient combat target.
  private securePlant?: {
    carrierId: string; site: SiteId; point: Point2D;
    guards: Map<string, { position: Point2D; watchPoint: Point2D }>;
  };
  private spikeTrips: Record<'plant' | 'recover' | 'defuse', SpikeTrip | undefined> = {
    plant: undefined, recover: undefined, defuse: undefined,
  };
  private spikeRetry = { plant: 0, recover: 0, defuse: 0 };
  private defuse = new DefuseDuel();
  private micro!: PlayerMicro;
  private clutchCuts = new Map<string, { nextCheck: number; goal: Point2D | null }>();
  private droppedSpikePosition: Point2D | null = null;
  private currentTacticalPhase: TacticalPhase = 'DEFAULT';
  private rosterCacheById: Record<string, Player> = {};
  private screenFlash = false;
  private beatStart?: number;
  private rush = false;
  private openingBase?: { site: SiteId; lanes: Map<string, SiteId | 'Mid'>; split: boolean };
  private shots = new Map<SiteId, number>();
  private followers = new Map<string, string>();
  private bait = new Set<string>();
  private baitSite?: SiteId;
  private decoyFlash = false;
  private baitUntil = 0;
  private checkedPressureAt = 0;
  private retakeSmokeCheckedAt = 0;
  private retakeAreaCheckedAt = 0;
  private execSmokeRetryAt = 0;
  private decoyPlayerId?: string;
  private playerSaveFlags: Set<string> = new Set();
  private sentinelLurkPhases = new Map<string, SentinelLurkPhase>();
  private sentinelLurkTrapDone = new Set<string>();
  private roundStartKillsAll = new Map<string, number>();
  private roundStartDamageDealt = new Map<string, number>();
  readonly offAngles = new OffAngleRound();
  private aceAnnounced = false;
  private aceWindow?: { until: number; lane?: { actor: LivePlayerState; goal: Point2D } };
  private pistolStack?: { site: 'A' | 'B'; posts: Map<string, EcoStackHold>; assembled: boolean };
  private abyssSelected?: boolean;
  private abyssRoute?: { actorId: string; edge: AbyssEdge; crossing: boolean };
  private abyssRouteAnnounced = false;

  public initRound(params: {
    map: TacticalMapData;
    players: LivePlayerState[];
    rosterById: Record<string, Player>;
    attackScript?: TacticScript;
    defenseScript?: TacticScript;
    matchStyles?: ReadonlyMap<string, Readonly<MicroStyle>>;
    attackingSide: TeamSide;
    roundNumber: number;
    recentAttacks?: RoundHistoryEntry[];
    attackingMastery?: number;
    defendingMastery?: number;
    attackingStyleRating?: number;
    defendingStyleRating?: number;
    captains?: Record<TeamSide, TeamIglStats>;
    callSeed?: string;
    teamAScore?: number;
    teamBScore?: number;
    rng?: () => number;
    overrideTargets?: {
      targetSite: SiteId;
      secondarySite: SiteId;
      defaultDurationSec: number;
    };
  }): RoundPlan {
    const {
      map,
      players,
      rosterById,
      attackingSide,
      roundNumber,
      teamAScore = 0,
      teamBScore = 0,
      attackingMastery = 80,
      defendingMastery = 80,
      attackingStyleRating = 82,
      defendingStyleRating = 82,
      rng = createSeededRng(`plan:${map.id}:${attackingSide}:${roundNumber}`),
      overrideTargets,
    } = params;
    this.control = undefined;
    this.recentAttacks = params.recentAttacks ?? [];
    this.callSeed = params.callSeed ?? 'tactics';
    this.offAngles.resetRound(this.callSeed, map, roundNumber);
    this.attackScript = params.attackScript;
    this.defenseScript = params.defenseScript;
    this.strategyAttack = undefined;
    this.strategyDefense = undefined;
    this.adjustment = undefined;
    this.firstSeenAt = undefined;
    this.resetUntil = 0;
    this.rotateLosses.length = 0;
    this.rotateSampleAt = 0;
    this.rotateReadAt = undefined;
    this.midRotate = undefined;
    this.retake = new RetakeClock();
    this.flank = undefined;
    this.saveRoll.clear();
    this.nextRead = 0;
    this.roundReads = {};
    this.split = undefined;
    this.openingRead = false;
    this.firstBlood = undefined;
    this.counterFlashUsed = false;
    this.aceAnnounced = false;
    this.aceWindow = undefined;
    this.pistolStack = undefined;
    this.abyssSelected = undefined;
    this.abyssRoute = undefined;
    this.abyssRouteAnnounced = false;
    this.callers = {};
    for (const side of ['A', 'B'] as const) {
      const stats = params.captains?.[side];
      if (stats?.iglPlayer) this.callers[side] = new IglRound(stats);
    }
    this.movements.clear();
    this.evacuations = 0;
    this.whiteboardPlayers.clear();
    this.syncUntil.clear();
    this.whiteboardStarted = false;
    this.whiteboardAttack = undefined;
    this.nextPersonalCast.clear();
    this.nextProDecision.clear();
    this.anchors.clear();
    this.withdrawUntil.clear();
    this.pressureReports.clear();
    this.roundStartKills.clear();
    for (const p of players) {
      if (p.agentId === 'reyna') this.roundStartKills.set(p.playerId, p.kills);
      // Missing and undefined timers are equivalent here. Keep the live
      // actor's shape once a utility has added the field.
      if (p.utilityHaste !== undefined) p.utilityHaste = undefined;
      if (p.utilitySlow !== undefined) p.utilitySlow = undefined;
    }
    this.cancelPlant();
    this.spikeTrips.plant = this.spikeTrips.recover = this.spikeTrips.defuse = undefined;
    this.spikeRetry = { plant: 0, recover: 0, defuse: 0 };
    this.defuse = new DefuseDuel();
    this.clutchCuts.clear();
    this.droppedSpikePosition = null;
    this.currentTacticalPhase = 'DEFAULT';
    this.rosterCacheById = rosterById;
    this.micro = new PlayerMicro(rosterById, params.matchStyles);
    this.rush = false;
    this.beatStart = undefined;
    this.screenFlash = false;
    this.openingBase = undefined;
    this.followers.clear();
    this.shots.clear();
    this.bait.clear();
    this.decoyFlash = false;
    this.baitSite = undefined;
    this.baitUntil = this.checkedPressureAt = 0;
    this.retakeSmokeCheckedAt = this.retakeAreaCheckedAt = this.execSmokeRetryAt = 0;
    this.decoyPlayerId = undefined;
    this.playerSaveFlags.clear();
    this.sentinelLurkPhases.clear();
    this.sentinelLurkTrapDone.clear();
    this.roundStartKillsAll.clear();
    this.roundStartDamageDealt.clear();
    for (const p of players) {
      this.roundStartKillsAll.set(p.playerId, p.kills ?? 0);
      this.roundStartDamageDealt.set(p.playerId, p.damageDealt ?? 0);
    }

    const sites = map.sites;
    const mapCal = getMapTacticalCalibration(map.id);
    // 断点已有完整选点，重复抽签会把后续交战随机流错开一位。
    const siteIdx = overrideTargets ? 0 : selectAttackSite(sites, this.recentAttacks, rng(), mapCal.openingSiteWeights);
    const targetSite = overrideTargets?.targetSite ?? sites[siteIdx] ?? 'A';
    const secondarySite =
      overrideTargets?.secondarySite ?? sites[(siteIdx + 1) % sites.length] ?? 'B';

    const attackers = players.filter((p) => p.teamSide === attackingSide);
    const defenders = players.filter((p) => p.teamSide !== attackingSide);

    // Assign attacker roles intelligently
    const attackerRoles = new Map<string, AttackerTacticalRole>();
    const remainingAtk = [...attackers];

    const pickBest = (pred: (p: LivePlayerState) => boolean): LivePlayerState | undefined => {
      const idx = remainingAtk.findIndex(pred);
      if (idx === -1) return undefined;
      return remainingAtk.splice(idx, 1)[0];
    };

    const controller = pickBest(
      (p) => AGENTS_BY_ID[p.agentId]?.role === 'Controller',
    );
    if (controller) attackerRoles.set(controller.playerId, 'CONTROLLER');

    const initiator = pickBest(
      (p) => AGENTS_BY_ID[p.agentId]?.role === 'Initiator',
    );
    if (initiator) attackerRoles.set(initiator.playerId, 'INITIATOR');

    // Entry duelist (entry_aggro trait + highest aim Duelist)
    remainingAtk.sort((a, b) => {
      const pa = rosterById[a.playerId];
      const pb = rosterById[b.playerId];
      const scoreA = (pa?.aim ?? 80) + (hasTrait(pa, 'entry_aggro') ? 8 : 0);
      const scoreB = (pb?.aim ?? 80) + (hasTrait(pb, 'entry_aggro') ? 8 : 0);
      return scoreB - scoreA;
    });
    const entry =
      pickBest((p) => AGENTS_BY_ID[p.agentId]?.role === 'Duelist') ??
      remainingAtk.shift();
    if (entry) attackerRoles.set(entry.playerId, 'ENTRY');

    // Explicit orders stay first. A high flank tendency can earn the free lane
    // among the available players, never displacing the controller, scout or entry.
    const lurker =
      pickBest((p) => p.microCommand === 'LURK') ??
      pickBest((p) => (this.micro.style(p)?.lurk ?? 0) >= 85) ??
      pickBest((p) => hasTrait(rosterById[p.playerId], 'lurker')) ??
      pickBest((p) => AGENTS_BY_ID[p.agentId]?.role === 'Sentinel') ??
      remainingAtk.pop();
    if (lurker) attackerRoles.set(lurker.playerId, 'LURK');

    // Support / Refrag trader
    for (const p of remainingAtk) {
      attackerRoles.set(p.playerId, 'SUPPORT');
    }

    if (params.attackScript) leadDuties(attackerRoles, params.attackScript);

    // Ensure non-entry, non-lurk carries Spike safely with the pack
    for (const p of attackers) {
      p.hasSpike = false;
    }
    // On a 2-1-2 split with a remote initiator, carry behind the entry
    // instead of committing the package to the isolated second route.
    const carrier =
      (sites.length > 2 || splitSetup(map, targetSite)
        ? attackers.find(p => attackerRoles.get(p.playerId) === 'SUPPORT') : undefined) ??
      attackers.find((p) => attackerRoles.get(p.playerId) === 'INITIATOR') ??
      attackers.find((p) => attackerRoles.get(p.playerId) === 'CONTROLLER') ??
      attackers.find((p) => attackerRoles.get(p.playerId) === 'SUPPORT') ??
      attackers[0];
    if (carrier) carrier.hasSpike = true;

    // Assign defender initial sites (2-1-2 on 3-site Haven/Lotus so B isn't left empty!)
    const defenderAssignedSites = new Map<string, SiteId | 'Mid'>();
    const hasMid = map.navNodes.some((n) => n.zone === 'Mid');
    const siteAssignments: Array<SiteId | 'Mid'> =
      sites.length >= 3
        ? [sites[0]!, sites[0]!, sites[1]!, sites[2]!, sites[2]!]
        : [sites[0]!, sites[0]!, hasMid ? 'Mid' : sites[1]!, sites[1]!, sites[1]!];

    defenders.forEach((d, idx) => {
      defenderAssignedSites.set(d.playerId, siteAssignments[idx % siteAssignments.length]!);
    });

    const defaultDurationSec =
      overrideTargets?.defaultDurationSec ??
      Math.max(
        4.5,
        7.2 +
          mapCal.defaultDurationBiasSec +
          rng() * 3.5 -
          ((attackingMastery - 80) * 0.04 + (map.attackWinBias - 0.5) * 6),
      );

    this.plan = {
      roundNumber,
      teamAScore,
      teamBScore,
      targetSite,
      secondarySite,
      defaultDurationSec,
      attackingMastery,
      defendingMastery,
      attackingStyleRating,
      defendingStyleRating,
      executeStartSec: null,
      splitThroughMid: false,
      executeSmokeAttempted: false,
      executeSmokesThrown: false,
      retakeSmokeThrown: false,
      retakeAreaThrown: false,
      executeFlashThrown: false,
      executeEntryLaunched: false,
      executeTradeLaunched: false,
      earlyReconThrown: false,
      sentinelTrapsPlaced: false,
      defenseCounterUtilThrown: false,
      attackerRoles,
      defenderAssignedSites,
      postPlantAssignments: new Map(),
      retakeAssignments: new Map(),
      teamTactics: {
        A: 'DEFAULT',
        B: 'DEFAULT',
      },
      fakeStartSec: null,
      fakeUtilityThrown: false,
      paceMultiplierBySide: {
        A: 1.0,
        B: 1.0,
      },
      knownEnemiesByTeam: {
        A: new Map(),
        B: new Map(),
      },
      defuseTapAlert: this.defuse.alert,
      fakeDefuseState: this.defuse,
    };

    for (const p of players) {
      this.movements.set(p.playerId, {
        motionWatch: new MovementWatch(),
        rawGoal: { ...p.position },
        goal: { ...p.position },
        waypoints: [{ ...p.position }],
        waypointIndex: 0,
        isMoving: false,
        watchTarget:
          p.teamSide === attackingSide
            ? getSiteZone(map, targetSite).plantPoint
            : map.attackerSpawn,
        speedMultiplier: 1,
        speedBoostTimer: 0,
        repathCooldownSec: 0,
      });
    }

    return this.plan;
  }

  public stageAttackers(map: TacticalMapData, attackers: LivePlayerState[], side: TeamSide) {
    if (this.attackScript?.opening === 'rush') return;
    const control = planControl(map, attackers, this.plan.attackerRoles, this.plan.targetSite,
      this.callers[side], findSiteApproachNode, this.attackScript?.opening === 'mid');
    if (control) return stageControl(control, map.buyBarriers.attackPrepSpots ?? []);
  }

  public getStrategyHistory(): RoundStrategyHistory | undefined {
    const attack = this.strategyAttack?.id;
    const defense = this.strategyDefense?.id;
    const { A, B } = this.roundReads;
    if (!attack && !defense && !this.adjustment && !A && !B) return;
    return { ...(attack && { attack }), ...(defense && { defense }), ...(this.adjustment && { adjustment: this.adjustment }),
      ...((A || B) && { reads: { ...(A && { A }), ...(B && { B }) } }) };
  }

  private observeOpening(map: TacticalMapData, time: number, attackers: LivePlayerState[], defenders: LivePlayerState[],
    attacking: TeamSide, defending: TeamSide) {
    if (time < this.nextRead || time > 16) return;
    this.nextRead = time + 0.9;
    const capture = (side: TeamSide, opponents: LivePlayerState[]) => {
      const counts: Partial<Record<SiteId, number>> = {};
      for (const report of this.plan.knownEnemiesByTeam[side].values()) {
        if (time - report.lastSeenRoundSec > 2.4 || !opponents.some(p => p.playerId === report.playerId)) continue;
        let site: SiteId | undefined, nearest = 190;
        for (const area of map.siteZones) {
          const gap = distance(area.center, report.position);
          if (gap < nearest) { site = area.site; nearest = gap; }
        }
        if (site) counts[site] = (counts[site] ?? 0) + 1;
      }
      let best = this.roundReads[side];
      for (const site of map.sites) {
        const count = counts[site] ?? 0;
        if (count >= 2 && count > (best?.count ?? 0)) best = { site, count, at: Math.round(time * 10) / 10 };
      }
      if (best) this.roundReads[side] = best;
    };
    capture(attacking, defenders);
    capture(defending, attackers);
  }

  public getPlan(): RoundPlan {
    return this.plan;
  }

  public setTeamTactic(
    side: TeamSide,
    tactic: TeamTacticCommand,
    map: TacticalMapData,
    players: LivePlayerState[],
    attackingSide: TeamSide,
    roundTimeSec: number,
    spikePlanted: boolean,
    iglCalling = 80,
  ): void {
    // 关键局（第12/24回合、赛点、加时）教练保枪指令同样被否决，改为默认打法
    if (
      tactic === 'SAVE' &&
      this.plan &&
      isKeyBuyRound({
        roundNumber: this.plan.roundNumber,
        ownScore: this.plan.teamAScore,
        oppScore: this.plan.teamBScore,
      })
    ) {
      tactic = 'DEFAULT';
    }
    if (this.plan.teamTactics[side] === 'SAVE' && tactic !== 'SAVE') {
      for (const p of players) if (p.teamSide === side) this.playerSaveFlags.delete(p.playerId);
    }
    this.plan.teamTactics[side] = tactic;
    const isAttacking = side === attackingSide;
    const siteMatch =
      tactic === 'EXECUTE_A'
        ? 'A'
        : tactic === 'EXECUTE_B'
          ? 'B'
          : tactic === 'EXECUTE_C'
            ? (map.sites.includes('C') ? 'C' : map.sites[0]!)
            : null;

    const callingExecMult = getTacticExecutionMultiplier(iglCalling, tactic);
    if (tactic === 'AGGRO_INFO') {
      this.plan.paceMultiplierBySide[side] = (isAttacking ? 1.05 : 1.1) * callingExecMult;
    } else if (tactic === 'FAKE_ROTATE') {
      this.plan.paceMultiplierBySide[side] = 1.06 * callingExecMult;
    } else {
      this.plan.paceMultiplierBySide[side] = callingExecMult;
    }

    if (isAttacking && !spikePlanted) {
      this.plan.splitThroughMid = false;
      this.split = undefined;
      if (siteMatch && map.sites.includes(siteMatch)) {
        const oldTarget = this.plan.targetSite;
        this.plan.targetSite = siteMatch;
        this.plan.secondarySite =
          map.sites.find((s) => s !== siteMatch) ?? oldTarget;
        if (oldTarget !== siteMatch) {
          this.plan.splitMainCount = undefined;
          this.plan.executeSmokeAttempted = false;
          this.plan.executeSmokesThrown = false;
          this.plan.executeFlashThrown = false;
          this.plan.executeEntryLaunched = false;
          this.plan.executeTradeLaunched = false;
        }
        this.plan.fakeStartSec = null;
        this.beatStart = undefined;
        // Solo calls have no teammates to stage with.
        this.plan.executeStartSec = players.filter(p => p.teamSide === side && p.alive).length === 1 ? roundTimeSec : null;
        this.currentTacticalPhase = 'EXECUTE';
      } else if (tactic === 'FAKE_ROTATE') {
        this.plan.fakeStartSec = roundTimeSec;
        this.plan.fakeUtilityThrown = false;
        this.plan.executeStartSec = null;
        this.currentTacticalPhase = 'DEFAULT';
      }
    } else if (!isAttacking && !spikePlanted) {
      const defenders = players.filter((p) => p.teamSide === side);
      if (siteMatch && map.sites.includes(siteMatch)) {
        const otherSite = map.sites.find((s) => s !== siteMatch) ?? siteMatch;
        defenders.forEach((d, idx) => {
          this.plan.defenderAssignedSites.set(
            d.playerId,
            idx === defenders.length - 1 ? otherSite : siteMatch,
          );
        });
      } else if (tactic === 'DEFAULT') {
        const hasMid = map.navNodes.some((n) => n.zone === 'Mid');
        const siteAssignments: Array<SiteId | 'Mid'> =
          map.sites.length >= 3
            ? [map.sites[0]!, map.sites[0]!, map.sites[1]!, map.sites[2]!, map.sites[2]!]
            : [map.sites[0]!, map.sites[0]!, hasMid ? 'Mid' : map.sites[1]!, map.sites[1]!, map.sites[1]!];
        defenders.forEach((d, idx) => {
          this.plan.defenderAssignedSites.set(
            d.playerId,
            siteAssignments[idx % siteAssignments.length]!,
          );
        });
      }
    }
  }

  public hearShot(map: TacticalMapData, pos: Point2D, now: number) {
    const nearest = map.siteZones.reduce((a,b) => distance(a.center,pos) < distance(b.center,pos) ? a : b);
    if (distance(nearest.center,pos) < 285) this.shots.set(nearest.site, now);
  }

  public setFormation(orders: readonly CoachOrder[], attacking: boolean, map: TacticalMapData) {
    const p = this.plan;
    const base = this.openingBase ??= { site: p.targetSite, lanes: new Map(p.defenderAssignedSites), split: p.splitThroughMid };
    if (attacking) {
      const rush = orders.find(o => o.pose?.rush)?.pose?.lane;
      this.rush = !!rush;
      p.targetSite = rush && rush !== 'Mid' ? rush : base.site;
      p.secondarySite = map.sites.find(s => s !== p.targetSite) ?? p.targetSite;
      p.splitThroughMid = !rush && (base.split || orders.some(o => o.pose?.lane === 'Mid'));
    } else {
      p.defenderAssignedSites = new Map(base.lanes);
      for (const o of orders) if (o.pose?.lane) p.defenderAssignedSites.set(o.playerId,o.pose.lane);
    }
  }

  public applyPlaybook(
    side: TeamSide,
    playbook: TacticalPlaybook,
    map: TacticalMapData,
    players: LivePlayerState[],
    attackingSide: TeamSide,
    roundTimeSec: number,
    spikePlanted: boolean,
    iglCalling = 80,
  ): void {
    const derivedTactic: TeamTacticCommand =
      playbook.teamTactic ??
      (playbook.targetSite === 'C'
        ? 'EXECUTE_C'
        : playbook.targetSite === 'B'
          ? 'EXECUTE_B'
          : playbook.targetSite === 'A'
            ? 'EXECUTE_A'
            : 'DEFAULT');

    this.setTeamTactic(
      side,
      derivedTactic,
      map,
      players,
      attackingSide,
      roundTimeSec,
      spikePlanted,
      iglCalling,
    );

    const execMult = getTacticExecutionMultiplier(iglCalling, derivedTactic);
    if (side === attackingSide && !spikePlanted) {
      this.plan.splitThroughMid = playbook.paceStyle === 'DEFAULT_SPLIT';
    }
    if (playbook.paceStyle === 'FAST_EXEC') {
      this.plan.paceMultiplierBySide[side] = 1.12 * execMult;
    } else if (playbook.paceStyle === 'AGGRO_CONTROL') {
      this.plan.paceMultiplierBySide[side] = 1.1 * execMult;
    } else if (playbook.paceStyle === 'FAKE_SLOW') {
      this.plan.paceMultiplierBySide[side] = 0.96 * execMult;
      if (side === attackingSide && !spikePlanted) {
        this.plan.fakeStartSec = roundTimeSec;
        this.plan.fakeUtilityThrown = false;
      }
    }

    const sidePlayers = players.filter((p) => p.teamSide === side);
    for (const assign of playbook.roleAssignments ?? []) {
      const target =
        (assign.playerId
          ? sidePlayers.find((p) => p.playerId === assign.playerId)
          : undefined) ?? sidePlayers[assign.slotIndex];
      if (target) {
        target.microCommand = assign.microCommand;
      }
    }
  }

  public syncPositionsToCurrent(players: LivePlayerState[]): void {
    for (const p of players) {
      const existing = this.movements.get(p.playerId);
      if (existing) {
        existing.rawGoal = { ...p.position };
        existing.goal = { ...p.position };
        existing.waypoints = [{ ...p.position }];
        existing.waypointIndex = 0;
        existing.isMoving = false;
        existing.repathCooldownSec = 0;
        if (existing.evacuation) this.evacuations--;
        existing.evacuation = undefined;
        existing.pressureCommitment = undefined;
        existing.breakout = undefined;
      }
    }
  }

  public isPlayerMoving(playerId: string): boolean {
    return this.movements.get(playerId)?.isMoving ?? false;
  }

  public getAreaAimState(playerId: string, now: number): AreaAimState | undefined {
    const last = this.movements.get(playerId)?.areaDisplacedAt;
    if (last === now) return 'running';
    if (last !== undefined && now - last < AREA_AIM_SETTLE_SEC) return 'settling';
  }

  public isPlayerLurking(playerId: string): boolean {
    return (
      this.plan.attackerRoles.get(playerId) === 'LURK' ||
      hasTrait(this.rosterCacheById[playerId], 'lurker')
    );
  }

  public isPlayerSaving(playerId: string): boolean {
    return this.playerSaveFlags.has(playerId);
  }

  public getSentinelLurkPhase(playerId: string): SentinelLurkPhase | undefined {
    return this.sentinelLurkPhases.get(playerId);
  }

  private isKeyRoundPlan(): boolean {
    return isKeyBuyRound({
      roundNumber: this.plan.roundNumber,
      ownScore: this.plan.teamAScore,
      oppScore: this.plan.teamBScore,
    });
  }

  private isSentinel(role: string | undefined, agentId: string): boolean {
    void role;
    return AGENTS_BY_ID[agentId]?.role === 'Sentinel';
  }

  /**
   * 哨位单摸三段状态机（仅用游戏内可得信息：已知敌人位置/主攻点交火/击杀/下包，
   * 以及地图可通行路网选点，不读取未被侦测的敌人真实坐标）。
   * A：开局静步控边、接近咽喉架枪防前压并放信息/防守技能；
   * B：另一点主攻交火、击杀、下包或侦测到敌人转点回防时立即主动推进至拦截点；
   * C：敌人大部已回防包点后深层绕后，避免远点挂机。
   */
  private resolveSentinelLurk(ctx: {
    map: TacticalMapData;
    lurker: LivePlayerState;
    attackers: LivePlayerState[];
    attackingSide: TeamSide;
    spikePlanted: boolean;
    spikeSite: SiteId | null;
    spikePosition: Point2D | null;
    spikeTimerSec: number;
    roundTimeSec: number;
  }): { phase: SentinelLurkPhase; goal: Point2D; watch: Point2D; speed: number; label: string } {
    const { map, lurker, attackingSide, spikePlanted, spikeSite, spikePosition, spikeTimerSec, roundTimeSec } = ctx;
    const targetSite = this.plan.targetSite;
    const secondarySite = this.plan.secondarySite;
    const targetZone = getSiteZone(map, targetSite);
    const secondaryZone = getSiteZone(map, secondarySite);
    const interceptSite: SiteId = spikeSite ?? targetSite;
    const interceptZone = getSiteZone(map, interceptSite);
    const retakes = map.retakeNodes.filter((r) => r.targetSite === interceptSite);
    const deepStaging = [...retakes].sort(
      (a, b) => distance(b.stagingPosition, interceptZone.center) - distance(a.stagingPosition, interceptZone.center),
    )[0];

    const known = Array.from(this.plan.knownEnemiesByTeam[attackingSide].values()).filter(
      (i) => roundTimeSec - i.lastSeenRoundSec < 7,
    );
    const mainContact = known.some((i) => distance(i.position, targetZone.center) < 280);
    const enemyRotating = known.some((i) =>
      retakes.some(
        (r) => distance(i.position, r.stagingPosition) < 230 || distance(i.position, r.entryPosition) < 230,
      ),
    );
    const teammateKillDelta = ctx.attackers
      .filter((a) => a.playerId !== lurker.playerId)
      .reduce(
        (sum, a) =>
          sum + Math.max(0, (a.kills ?? 0) - (this.roundStartKillsAll.get(a.playerId) ?? a.kills ?? 0)),
        0,
      );
    const knownNearSpike = spikePosition
      ? known.filter((i) => distance(i.position, spikePosition) < 330).length
      : 0;
    // 另一点主攻交火（独立触发）：爆弹已开始且有队友在本回合造成过伤害、且该队友在主攻点附近。
    // 不依赖「已知敌位置记录」——枪线命中本身就是游戏内可得信息。
    const firefightContact =
      (this.plan.executeStartSec !== null || this.plan.teamTactics[ctx.attackingSide].startsWith('EXECUTE_')) &&
      ctx.attackers.some(
        (a) =>
          a.playerId !== lurker.playerId &&
          distance(a.position, targetZone.center) < 380 &&
          (a.damageDealt ?? 0) >
            (this.roundStartDamageDealt.get(a.playerId) ?? a.damageDealt ?? 0),
      );

    let phase = this.sentinelLurkPhases.get(lurker.playerId) ?? 'A_CONTROL';
    // B 仅由游戏内情报触发（主攻点交火/击杀/下包/侦测转点），不做无情报兜底离场
    if (
      phase === 'A_CONTROL' &&
      (mainContact || enemyRotating || teammateKillDelta > 0 || spikePlanted || firefightContact)
    ) {
      phase = 'B_INTERCEPT';
    }
    // C 须敌人大部已回防（包点附近已知敌人 >=2）且下包晚段才深层绕后
    if (
      phase === 'B_INTERCEPT' &&
      spikePlanted &&
      knownNearSpike >= 2 &&
      spikeTimerSec < 26
    ) {
      phase = 'C_FLANK';
    }
    this.sentinelLurkPhases.set(lurker.playerId, phase);

    // Icebox's high opposite wing is separated from Tube by a full defended
    // site. Stage the forward screen on the authored second approach rather
    // than asking a single sentinel to cut a route across the open site.
    const iceboxWing = map.id === 'icebox' && !spikePlanted
      ? interceptZone.attackApproaches?.[1] : undefined;
    if (phase === 'A_CONTROL') {
      // A段只控边路前置区（lobby），不直插深咽喉：避免开局穿中路直视lane与出生点对枪
      return {
        phase,
        goal: iceboxWing?.lobby ?? findSiteApproachNode(map, secondarySite, false),
        watch: secondaryZone.center,
        speed: 0.88,
        label: `单摸A·静步控边架枪(${secondarySite})`,
      };
    }
    if (phase === 'B_INTERCEPT') {
      // 拦截点取回防必经的入口中离单摸者最近者：既堵回防路径，又不脱离包点太远
      const nearestEntry = [...retakes].sort(
        (a, b) => distance(a.entryPosition, lurker.position) - distance(b.entryPosition, lurker.position),
      )[0];
      return {
        phase,
        goal: iceboxWing?.choke ?? nearestEntry?.entryPosition ?? deepStaging?.stagingPosition ?? findSiteApproachNode(map, interceptSite, true),
        watch: spikePosition ?? interceptZone.center,
        speed: 1.1,
        label: `单摸B·主动推进拦截回防(${interceptSite})`,
      };
    }
    const deepFlank = [...retakes].sort(
      (a, b) =>
        distance(b.stagingPosition, spikePosition ?? interceptZone.center) -
        distance(a.stagingPosition, spikePosition ?? interceptZone.center),
    )[0];
    return {
      phase,
      goal: deepFlank?.stagingPosition ?? secondaryZone.center,
      watch: spikePosition ?? interceptZone.center,
      speed: 1.04,
      label: `单摸C·深层绕后(${interceptSite})`,
    };
  }

  private trySentinelLurkTrap(
    utilities: UtilitySystem,
    lurker: LivePlayerState,
    phase: SentinelLurkPhase,
    goal: Point2D,
  ): void {
    if (phase !== 'A_CONTROL' || this.sentinelLurkTrapDone.has(lurker.playerId)) return;
    if (distance(lurker.position, goal) > 48) return;
    const agent = AGENTS_BY_ID[lurker.agentId];
    if (!agent) return;
    for (const slot of ['Q', 'C'] as const) {
      const ab = agent.abilities.find((a) => a.slot === slot);
      if (ab?.utilityType !== 'trap') continue;
      if (
        utilities.queueAbilityCast({ caster: lurker, slot, targetPos: goal, label: ab.nameZh })
      ) {
        this.sentinelLurkTrapDone.add(lurker.playerId);
        return;
      }
    }
  }

  private cancelPlant() {
    this.plantResponse = undefined;
    this.nextPlantCheck = 0;
    this.plantingPlayerId = null;
    this.plantingSite = undefined;
    this.whiteboardPlantPoint = undefined;
    this.securePlant = undefined;
    this.spikePlantProgress = 0;
  }

  private advancePlant(player: LivePlayerState, site: SiteId, point: Point2D, map: TacticalMapData, dt: number,
    output: TacticalEventOutput) {
    player.aiState = 'PLANTING';
    player.intentLabel = `正在 ${site} 包点安装爆能器`;
    this.plantingPlayerId = player.playerId;
    this.plantingSite = site;
    this.spikePlantProgress += dt;
    if (this.spikePlantProgress >= PLANT_DURATION_SEC) {
      output.spikePlantedNow = { site, position: { ...point }, planterId: player.playerId };
      player.hasSpike = false;
      player.ultPoints = Math.min(player.maxUltPoints, player.ultPoints + 1);
      this.cancelPlant();
    }
    this.advancePlayerMovement(dt, map, player);
  }

  private planSpikeTrip(kind: keyof TacticalAI['spikeRetry'], map: TacticalMapData, actors: readonly LivePlayerState[],
    targets: readonly { position: Point2D; site?: SiteId }[], radius: number, now: number, available: number, dt: number) {
    const prior = this.spikeTrips[kind];
    if (prior && actors.includes(prior.actor) && now <= prior.arrival + 0.6 &&
        targets.some(t => t.position === prior.target)) return prior;
    this.spikeTrips[kind] = undefined;
    if (now < this.spikeRetry[kind] || available < 0) return;
    this.spikeRetry[kind] = now + 0.5;
    let best: SpikeTrip | undefined;
    for (const actor of actors) {
      const speed = BASE_MOVE_SPEED * SPIKE_RUN_SPEED * getTraitMoveSpeedMultiplier(
        this.rosterCacheById[actor.playerId], actor.weaponId, false);
      for (const target of targets) {
        const time = Math.max(0, distance(actor.position, target.position) - radius) / speed;
        if (time > available || (best && now + time >= best.arrival)) continue;
        const walk = spikeWalk(map, actor.position, target.position, radius);
        if (!walk) continue;
        const travel = walk.length / speed + (walk.path.length - 1) * dt
          + Math.min(actor.blindTimer ?? 0, 1) * 0.45 + Math.min(actor.utilitySlow ?? 0, 1) * 0.45;
        if (travel <= available && (!best || now + travel < best.arrival)) {
          best = { actor, target: target.position, site: target.site, path: walk.path, arrival: now + travel };
        }
      }
    }
    this.spikeTrips[kind] = best;
    return best;
  }

  private followSpikeTrip(trip: SpikeTrip, map: TacticalMapData, utilities: UtilitySystem, dt: number) {
    const actor = trip.actor;
    const move = this.movements.get(actor.playerId);
    if (!move) return;
    if (move.waypoints !== trip.path) {
      move.goal = move.rawGoal = trip.path.at(-1)!;
      move.waypoints = trip.path;
      move.waypointIndex = 1;
      move.repathCooldownSec = 0;
    }
    move.watchTarget = trip.target;
    move.speedMultiplier = SPIKE_RUN_SPEED;
    const next = move.waypoints[move.waypointIndex];
    if (next && utilities.activeUtilities.some(u => u.utilityType === 'wall' && u.remainingSec > 0 && u.endPosition &&
        (u.agentId === 'sage' || u.agentId === 'deadlock') &&
        segmentToSegmentDistance(actor.position, next, u.position, u.endPosition) <= u.radius + 1)) {
      move.speedMultiplier = 0;
    }
    this.advancePlayerMovement(dt, map, actor);
  }

  public isPlayerBusyWithSpike(playerId: string): boolean {
    return this.plantingPlayerId === playerId || this.defuse.operatorId === playerId;
  }

  public onDefuserKilled(playerId: string, now: number) {
    if (this.defuse.defuserId === playerId) this.defuse.interrupt(now);
  }

  public recordFirstBlood(killer: LivePlayerState, victim?: LivePlayerState, now?: number) {
    if (!this.firstBlood) {
      this.firstSeenAt = now;
      if (victim && now !== undefined) this.micro.firstLoss(victim, now);
    }
    this.firstBlood ??= { side: killer.teamSide, origin: { ...killer.position } };
  }

  public recordRotationLoss(victim: LivePlayerState, now: number) {
    this.rotateLosses.push({side:victim.teamSide,point:{...victim.position},at:now});
  }

  public recordKnownEnemy(
    observingSide: TeamSide,
    enemyId: string,
    pos: Point2D,
    roundSec: number,
  ): void {
    const known = this.plan.knownEnemiesByTeam[observingSide];
    const previous = known.get(enemyId);
    if (previous) {
      previous.lastSeenRoundSec = roundSec;
      // Multiple allies can refresh a report in the same tick. Keep the
      // old coordinate object unless it actually needs replacing.
      if (previous.position.x !== pos.x || previous.position.y !== pos.y) previous.position = { ...pos };
      return;
    }
    known.set(enemyId, {
      playerId: enemyId,
      position: { ...pos },
      lastSeenRoundSec: roundSec,
    });
  }

  public isEnemyKnownRecently(
    observingSide: TeamSide,
    enemyId: string,
    roundSec: number,
    maxAgeSec = 1.9,
  ): boolean {
    const info = this.plan.knownEnemiesByTeam[observingSide].get(enemyId);
    if (!info) return false;
    return roundSec - info.lastSeenRoundSec <= maxAgeSec;
  }

  public getSnapshotState(
    spikePlanted: boolean,
    spikeSite: SiteId | null,
    spikePosition: Point2D | null,
  ): TacticalRoundStateSnapshot {
    return {
      tacticalPhase: this.currentTacticalPhase,
      targetSite: this.plan.targetSite,
      plantingProgress: Math.min(1, this.spikePlantProgress / PLANT_DURATION_SEC),
      plantingPlayerId: this.plantingPlayerId,
      defuseProgress: this.defuse.progressSec / DEFUSE_DURATION_SEC,
      defusingPlayerId: this.defuse.operatorId,
      isFakeDefuse: this.defuse.isFake,
      spikeHalfDefused: this.defuse.half,
      defuseCue: this.defuse.cue,
      spikePlanted,
      spikeSite,
      spikePosition,
      droppedSpikePosition: this.droppedSpikePosition,
    };
  }

  private splitThroughMid(map: TacticalMapData, attackingSide: TeamSide, markers: TacticalMarker[]): boolean {
    if (this.plan.splitThroughMid || this.plan.teamTactics[attackingSide] === 'AGGRO_INFO') return true;
    // 路网的自动转角 wp-* 也可能标成 Mid，不能当成教练点名的中路。
    return markers.some(m => (m.teamSide ?? 'A') === attackingSide &&
      map.navNodes.some(n => n.zone === 'Mid' && !n.id.startsWith('wp-') && !n.id.startsWith('atk-') &&
        distance(n.position, m.position) < 55));
  }

  public intentKey(now: number) {
    const r = this.retake;
    const fakeActive = this.plan.fakeStartSec !== null && this.plan.executeStartSec === null;
    return [this.strategyAttack?.id,this.strategyDefense?.id,this.midRotate?.to,this.plan.secondarySite,
      fakeActive,r.count,r.need,r.push,this.plan.retakeSmokeThrown,this.plan.baited,
      this.beatStart !== undefined && now - this.beatStart < 2.5,this.plan.executeEntryLaunched].join('/');
  }

  public outcomes(side: TeamSide, attack: TeamSide, won: boolean) {
    const tags: string[] = [];
    const plan = this.plan;
    if (side === attack && plan.baited) tags.push('假打诱骗成功');
    if (side !== attack && plan.teamTactics[side] === 'EXECUTE_' + plan.targetSite) tags.push('教练重防命中');
    if (side !== attack && won && this.retake.push !== undefined && this.retake.need >= 2)
      tags.push('同步回防拿下');
    return tags;
  }

  public buildTelestratorRoutes(
    map: TacticalMapData,
    attackingSide: TeamSide,
    spikePlanted: boolean,
    spikeSite: SiteId | null,
    tacticalMarkers: TacticalMarker[] = [],
    players: LivePlayerState[] = [],
    now = 0,
  ): TelestratorRoute[] {
    const routes: TelestratorRoute[] = [];
    const activeSite = spikeSite ?? this.plan.targetSite;
    const siteZone = getSiteZone(map, activeSite);

    if (!spikePlanted) {
      const fake = this.plan.fakeStartSec !== null && this.plan.executeStartSec === null;
      const origin = this.midRotate ? findSiteApproachNode(map,this.midRotate.from,false) : map.attackerSpawn;
      const mainPath = findPath(map, origin, siteZone.plantPoint, {
        margin: 2,
        snapToWalkable: true,
      });
      if (mainPath.length >= 2) {
        routes.push({
          id: 'tel-atk-execute',
          label: `${activeSite} 区爆弹路线`,
          kind: 'push',
          color: '#FF4655',
          points: mainPath,
        });
      }
      const secondSpawn = map.spawnZones.attack.secondSpawn;
      const lurkApproach = secondSpawn ? siteZone.plantPoint : findSiteApproachNode(map, this.plan.secondarySite, false);
      const lurkPath = findPath(map, secondSpawn?.center ?? map.attackerSpawn, lurkApproach, {
        margin: 2,
        snapToWalkable: true,
      });
      if (fake) {
        const decoy = getSiteZone(map,this.plan.secondarySite);
        routes.push({id:'tel-decoy',label:'佯攻 ' + decoy.site,kind:'decoy',color:'#ffd34e',
          points:findPath(map,map.attackerSpawn,decoy.center,{margin:2,snapToWalkable:true})});
      } else if (lurkPath.length >= 2) {
        routes.push({
          id: 'tel-atk-lurk',
          label: secondSpawn ? `${activeSite} 北翼夹击` : `${this.plan.secondarySite} 断后牵制`,
          kind: 'split',
          color: '#FACC15',
          points: lurkPath,
        });
      }

      const lobbyPos = findSiteApproachNode(map, activeSite, false);
      const smokes = attackSmokeSpots(map, activeSite, this.splitThroughMid(map, attackingSide, tacticalMarkers));
      if (this.beatStart !== undefined && now - this.beatStart < 2.5) {
        routes.push({id:'tel-beats',kind:'beats',color:'#ffda78',label:'①烟  ②闪  ③突',
          points:[smokes[0]?.position ?? lobbyPos,siteZone.center,findSiteApproachNode(map,activeSite,true)]});
      }
      smokes.forEach((s, i) => {
        routes.push({
          id: `tel-smk-${i}`,
          label: s.nameZh,
          kind: 'smoke_arc',
          color: '#38BDF8',
          points: [lobbyPos, s.position],
        });
      });
    } else {
      const retakes = map.retakeNodes.filter((r) => r.targetSite === activeSite);
      const clock = this.retake;
      const stage = this.plan.retakeAssignments.values().next().value?.staging ?? retakes[0]?.stagingPosition;
      if (stage && clock.need >= 2) routes.push({id:'tel-rally',kind:'rally',color:'#43ebd7',
        label: clock.push !== undefined ? '同步拉出' : '集结中 ' + clock.count + '/' + clock.need +
          (this.plan.retakeSmokeThrown ? ' · 等闪反清' : ' · 等烟反清'),points:[stage,siteZone.plantPoint]});
      retakes.forEach((r, idx) => {
        const stops = [map.defenderSpawn, r.stagingPosition, r.entryPosition, siteZone.plantPoint];
        const points = siteZone.attackApproaches ? routeThrough(map, ...stops) : stops;
        if (points.length < 2) return;
        routes.push({
          id: `tel-retake-${idx}`,
          label: r.calloutZh,
          kind: 'retake',
          color: '#00E5CC',
          points,
        });
      });
    }

    for (const marker of tacticalMarkers) {
      const markerSide = marker.teamSide ?? 'A';
      if (marker.targetPlayerId === 'TEAM') {
        const sidePlayers = players.filter((p) => p.alive && p.teamSide === markerSide);
        const anchor = sidePlayers[0];
        if (anchor) {
          const pPath = findPath(map, anchor.position, marker.position, {
            margin: 2,
            snapToWalkable: true,
          });
          if (pPath.length >= 2) {
            routes.push({
              id: `tel-mk-${marker.id}`,
              label: marker.label,
              kind: 'split',
              color: '#00E5CC',
              points: pPath,
            });
          }
        }
      } else {
        const targetPlayer = players.find(
          (p) => p.alive && p.playerId === marker.targetPlayerId,
        );
        if (targetPlayer) {
          const pPath = findPath(map, targetPlayer.position, marker.position, {
            margin: 2,
            snapToWalkable: true,
          });
          if (pPath.length >= 2) {
            routes.push({
              id: `tel-mk-${marker.id}`,
              label: marker.label,
              kind: 'split',
              color: '#FACC15',
              points: pPath,
            });
          }
        }
      }
    }

    return routes;
  }

  /** 找一段连通的退路，优先能切掉来敌视线的位置。只用已见敌人或公开的落点。 */
  private escapePoint(map: TacticalMapData, origin: Point2D, threat: Point2D): Point2D | null {
    const away = Math.atan2(origin.y - threat.y, origin.x - threat.x);
    let fallback: Point2D | null = null;
    for (const step of [86, 56, 30]) {
      for (const angle of [0, 0.85, -0.85, 1.55, -1.55]) {
        const pos = { x: origin.x + Math.cos(away + angle) * step, y: origin.y + Math.sin(away + angle) * step };
        if (!isSegmentWalkable(map, origin, pos, 1)) continue;
        if (checkLineOfSight(map, threat, pos) === 'wall') return pos;
        fallback ??= pos;
      }
    }
    return fallback;
  }

  /** 在下一位选手结算前返回，未命中也要撤；不可利用未命中的结果决定是否交技能。 */
  public afterOpeningShot(map: TacticalMapData, p: LivePlayerState, target: Point2D,
    utilities: UtilitySystem, now: number): string | undefined {
    if (PRO_KITS[p.agentId]?.core !== 'escape' || !utilities.canCastAbility(p, 'E') ||
        p.microCommand === 'HOLD_ANGLE' || this.isPlayerBusyWithSpike(p.playerId)) return;
    if (p.agentId === 'jett' && !armedUltimate(p) && p.weaponId !== 'operator' &&
        p.microCommand !== 'AGGRESSIVE_PEEK') return;
    const dest = p.agentId === 'chamber' ? this.anchors.get(p.playerId) : this.escapePoint(map, p.position, target);
    if (!dest || distance(p.position, dest) > 145 || !isPointWalkable(map, dest, 1)) return;
    if (p.agentId === 'jett' && !isSegmentWalkable(map, p.position, dest, 1)) return;
    p.utilityCharges!.E = p.utilityCharges!.E! - 1;
    this.anchors.delete(p.playerId);
    this.withdrawUntil.set(p.playerId, now + 0.65);
    p.position = { ...dest };
    this.syncPositionsToCurrent([p]);
    p.intentLabel = p.agentId === 'jett' ? '逐风撤身' : '瞬影转移，撤回锚点';
    return p.intentLabel;
  }

  private evadeArea(p: LivePlayerState, allies: LivePlayerState[], util: UtilitySystem, map: TacticalMapData,
    dt: number, now: number, manual: boolean, urgent: boolean, output?: TacticalEventOutput): boolean {
    const move = this.movements.get(p.playerId);
    if (!move) return false;
    const zones = manual || p.microCommand !== 'AUTO' || urgent ? [] : nearbyHazards(p, map, util);
    if (!zones.some(z => distance(p.position, z.center) < z.radius + (move.evacuation ? 10 : 0))) {
      if (move.evacuation) {
        this.syncPositionsToCurrent([p]);
        move.waypoints = [];
      }
      return false;
    }
    const key = zones.map(z => z.id).join(':');
    const wide = output && (this.micro.style(p)?.discipline ?? 0) >= 78;
    const clear = zones.every(z => distance(p.position, z.center) >= z.radius + (wide ? 8 : 4));
    if (move.evacuation && clear) {
      // Stay on the safe lip rather than oscillating back onto the same active zone.
      move.isMoving = false;
      p.holdingAngle = !this.getAreaAimState(p.playerId, now);
      p.intentLabel = '避开危险区 · 等待消散';
      return true;
    }
    if (key !== move.evacuation || move.waypointIndex >= move.waypoints.length ||
        !openLane(map, p.position, move.goal, util.activeUtilities)) {
      const dest = escapeLane(map, p, allies, zones, util.activeUtilities, id => {
        const m = this.movements.get(id);
        return m?.evacuation ? m.goal : undefined;
      });
      if (!dest) return false;
      if (this.plantingPlayerId === p.playerId) this.cancelPlant();
      if (this.defuse.defuserId === p.playerId) this.defuse.interrupt(now);
      if (!move.evacuation) this.evacuations++;
      move.evacuation = key;
      move.rawGoal = move.goal = dest;
      move.waypoints = [dest];
      move.waypointIndex = 0;
      move.speedMultiplier = 1;
      move.repathCooldownSec = 0;
      move.pressureCommitment = undefined;
      move.breakout = undefined;
    }
    p.aiState = 'DEFAULT';
    p.intentLabel = zones[0]!.label;
    // The final movement tick still counts as a sprint. Merely hearing a warning,
    // or waiting outside its radius, is not a loss of weapon readiness.
    const from = p.position;
    this.advancePlayerMovement(dt, map, p);
    if (distance(from, p.position) > 1e-6) {
      move.areaDisplacedAt = now;
      move.isMoving = true;
      if (wide) this.micro.report(output, p, 'area', '避开落点，往外多让一步');
    }
    if (this.getAreaAimState(p.playerId, now)) p.holdingAngle = false;
    return true;
  }

  private evadePressure(p: LivePlayerState, enemies: LivePlayerState[], utilities: UtilitySystem,
    map: TacticalMapData, dt: number, now: number, canRetreat: boolean, output: TacticalEventOutput,
    canKeepCourse = true): boolean {
    if (this.isPlayerBusyWithSpike(p.playerId)) return false;
    if (now < (this.withdrawUntil.get(p.playerId) ?? 0)) return true;
    if (this.withdrawUntil.size) this.withdrawUntil.delete(p.playerId);
    const move = this.movements.get(p.playerId);
    if (!move) return false;
    if (!canRetreat || p.microCommand !== 'AUTO' || (p.blindTimer ?? 0) > 0) {
      move.pressureCommitment = undefined;
      return false;
    }
    const blast = utilities.pendingCasts.length === 0 ? undefined : utilities.pendingCasts.find(c => c.utilityType === 'blast' && c.ownerSide !== p.teamSide &&
      distance(c.targetPos, p.position) < c.radius && checkLineOfSight(map, c.targetPos, p.position) === 'clear');
    const neon = enemies.find(e => e.agentId === 'neon' && armedUltimate(e) &&
      distance(e.position, p.position) < 158 &&
      checkLineOfSight(map, p.position, e.position, utilities.activeUtilities) === 'clear');
    const kind = blast?.id ?? neon?.playerId;
    let commitment = committedDirection(move.pressureCommitment, now, kind);
    const next = move.waypoints[move.waypointIndex];
    // At a wall lip the direct contact can disappear for one tick. Finish
    // the retreat only when the actor has actually been wavering, not when
    // normal pressure ends and it's safe to resume the objective at once.
    const blocked = commitment && next && !openLane(map, p.position, next, utilities.activeUtilities);
    if (blocked) commitment = undefined;
    const threat = blast?.targetPos ?? neon?.position;
    const wavering = !threat && move.motionWatch.isWavering(now);
    if (!threat && (!commitment || !canKeepCourse || !(commitment.recovering || wavering))) {
      move.pressureCommitment = undefined;
      return false;
    }
    const label = blast ? '撤离晚安焰火落点' : '拉开距离，避让超限脉冲';
    if (!commitment && threat && kind) {
      const prior = move.pressureCommitment;
      const reroute = blocked || !next || prior?.kind !== kind;
      const dest = reroute ? this.escapePoint(map, p.position, threat) : move.goal;
      if (!dest) {
        move.pressureCommitment = undefined;
        return false;
      }
      if (reroute) {
        this.syncPositionsToCurrent([p]);
        this.setGoal(map, p, dest, threat, 1.15);
      }
      move.pressureCommitment = commitment = {
        kind, until: now + (move.motionWatch.stuck ? 1.08 : MOVEMENT_COMMIT_SEC), threat, label, recovering: move.motionWatch.stuck,
      };
      const source = blast?.ownerPlayerId ?? neon!.playerId;
      if ((this.pressureReports.get(source) ?? 0) <= now) {
        this.pressureReports.set(source, now + 4);
        output.commentaryMessages.push({
          text: p.handle + ' ' + label, category: 'TACTIC', importance: 'highlight',
          pressurePlay: { playerId: source, label: blast ? '晚安焰火清角' : '超限脉冲突破' },
        });
      }
    }
    if (!commitment) return false;
    if ((move.motionWatch.stuck || wavering) && !commitment.recovering) {
      commitment.recovering = true;
      commitment.until = now + 1.08;
    }
    if (move.motionWatch.stuck) move.motionWatch.reset(p.position, now);
    const watch = threat ?? commitment.threat;
    p.intentLabel = commitment.recovering ? '脱离往返 · ' + commitment.label : commitment.label;
    p.facingRad = Math.atan2(watch.y - p.position.y, watch.x - p.position.x);
    this.advancePlayerMovement(dt, map, p, true);
    return true;
  }

  /** Only reached after urgent utility, explicit coaching and visible duels
   * have had first refusal. Prefer the existing tactical route; take a local
   * walkable exit only if that route itself cannot clear the oscillation. */
  private breakMovementLoop(
    map: TacticalMapData, p: LivePlayerState, utilities: UtilitySystem, now: number,
    desired: Point2D, kind: string, label: string, stopAtHazard: boolean,
  ): boolean {
    const move = this.movements.get(p.playerId)!;
    const saved = committedDirection(move.breakout, now, kind);
    const usable = (q: Point2D) =>
      openLane(map, p.position, q, utilities.activeUtilities) &&
      (!stopAtHazard || !splitStepThreatened(p, map, utilities, q, 26));
    if (saved && saved.path[saved.index] && usable(saved.path[saved.index]!)) {
      move.waypoints = saved.path;
      move.waypointIndex = saved.index;
      move.goal = move.rawGoal = saved.goal;
    } else {
      move.breakout = undefined;
      if (!move.motionWatch.stuck || now < (move.nextBreakoutAttempt ?? 0)) return false;
      move.nextBreakoutAttempt = now + MOVEMENT_COMMIT_SEC;
      let path = move.waypoints, index = move.waypointIndex;
      let goal = move.goal;
      const hasRunningCourse = (candidate: readonly Point2D[], at: number) =>
        candidate[at] && usable(candidate[at]!);
      if (distance(desired, goal) > 14 || distance(p.position, goal) < 28 || !hasRunningCourse(path, index)) {
        goal = desired;
        path = distance(p.position, desired) >= 28
          ? findPath(map, p.position, desired, { margin: 1, snapToWalkable: true })
          : [];
        index = 1;
        if (!hasRunningCourse(path, index)) {
          // A nearby nav anchor is a fallback, not a new tactical objective.
          // Tie-breaking uses the authored nav order, never a random draw.
          let best: Point2D | undefined, bestScore = Infinity;
          for (const node of map.navNodes) {
            const gap = distance(p.position, node.position);
            const score = distance(node.position, desired) + 0.15 * gap;
            if (gap >= 28 && gap <= 125 && score < bestScore && usable(node.position)) {
              best = node.position;
              bestScore = score;
            }
          }
          if (!best) return false;
          goal = best;
          path = [p.position, best];
        }
      }
      move.breakout = { until: now + MOVEMENT_COMMIT_SEC, kind, path, index, goal };
      move.goal = move.rawGoal = goal;
      move.waypoints = path;
      move.waypointIndex = index;
      move.motionWatch.reset(p.position, now);
    }
    p.intentLabel = '脱离往返 · ' + label;
    return true;
  }

  private holdOffAngle(map: TacticalMapData, p: LivePlayerState, position: Point2D, watch: Point2D,
    now: number, dt: number, postPlant = false): boolean {
    const plan = this.offAngles.place(map, p, { position, watch }, now, postPlant);
    if (!plan) return false;
    p.intentLabel = '非常规点位 · 掩体侧翼静候';
    this.setGoal(map, p, plan.position, plan.watch, 0.94);
    this.advancePlayerMovement(dt, map, p);
    if (!this.isPlayerMoving(p.playerId)) this.offAngles.arm(p);
    return true;
  }

  private setGoal(
    map: TacticalMapData,
    player: LivePlayerState,
    rawGoal: Point2D,
    watchTarget: Point2D,
    speedMultiplier = 1,
  ): void {
    const move = this.movements.get(player.playerId);
    if (!move) return;

    move.watchTarget = watchTarget;
    move.speedMultiplier = speedMultiplier;

    // 原地架枪不能被旧路径的重算冷却拖着走。个人标点仍按正常路径执行。
    if (player.microCommand === 'HOLD_ANGLE' && rawGoal === player.position) {
      move.waypoints.length = 0;
      move.waypointIndex = 0;
      move.repathCooldownSec = 0;
      return;
    }

    if (
      move.waypoints.length >= 2 &&
      Math.abs(move.rawGoal.x - rawGoal.x) < 2 &&
      Math.abs(move.rawGoal.y - rawGoal.y) < 2
    ) {
      return;
    }

    // The existing route cannot be replaced until the cooldown expires.
    if (move.waypoints.length && move.repathCooldownSec > 0) return;

    const safeGoal = isPointWalkable(map, rawGoal, 2)
      ? rawGoal
      : findNearestWalkablePoint(map, rawGoal, 2) ?? player.position;

    const distChanged = distance(move.goal, safeGoal) > 14;
    const needsPath =
      move.waypoints.length === 0 ||
      (distChanged && move.repathCooldownSec <= 0);

    if (needsPath) {
      let path = findPath(map, player.position, safeGoal, {
        margin: 2,
        snapToWalkable: true,
      });
      if (path.length === 0) {
        path = findPath(map, player.position, safeGoal, {
          margin: 0,
          snapToWalkable: true,
        });
      }
      move.rawGoal = { ...rawGoal };
      move.goal = { ...safeGoal };
      if (path.length >= 2) {
        move.waypoints = path;
        move.waypointIndex = 1;
      } else {
        // Stay safely at current walkable position rather than walking through walls
        move.waypoints = [{ ...player.position }];
        move.waypointIndex = 1;
      }
      move.repathCooldownSec = 0.65;
    }
  }

  /** A committed jump is not steered midair. Combat and utility effects still use the live position. */
  private advanceLedgeJump(dt: number, p: LivePlayerState): boolean {
    const leap = p.ledgeJump;
    if (!leap) return false;
    const progress = Math.min(1, leap.progress + dt / leap.durationSec);
    const landed = progress >= 1 - 1e-9;
    const move = this.movements.get(p.playerId);
    if (move) {
      move.isMoving = true;
      if (landed) {
        move.waypointIndex += 1;
        move.repathCooldownSec = 0;
      }
    }
    p.holdingAngle = false;
    p.intentLabel = 'B Danger · 跃过断台';
    p.facingRad = Math.atan2(leap.to.y - leap.from.y, leap.to.x - leap.from.x);
    p.position = landed ? { ...leap.to } : {
      x: leap.from.x + (leap.to.x - leap.from.x) * progress,
      y: leap.from.y + (leap.to.y - leap.from.y) * progress,
    };
    p.ledgeJump = landed ? undefined : { ...leap, progress };
    return true;
  }

  private advancePlayerMovement(
    dt: number,
    map: TacticalMapData,
    player: LivePlayerState,
    preserveFacing = false,
    pauseForCombatTarget: Point2D | null = null,
  ): void {
    const move = this.movements.get(player.playerId);
    if (!move || !player.alive) {
      if (move) move.isMoving = false;
      return;
    }

    if (move.repathCooldownSec > 0) {
      move.repathCooldownSec = Math.max(0, move.repathCooldownSec - dt);
    }
    if (move.speedBoostTimer > 0) {
      move.speedBoostTimer = Math.max(0, move.speedBoostTimer - dt);
    }

    if (this.isPlayerBusyWithSpike(player.playerId)) {
      move.isMoving = false;
      player.holdingAngle = true;
      return;
    }

    // Counter-strafe / stutter-step: stop moving during clear mid-range gunfights to avoid perpetual run-and-gun nerf
    const overdrive = player.agentId === 'neon' && Boolean(armedUltimate(player));
    if (pauseForCombatTarget && !overdrive) {
      move.isMoving = false;
      player.holdingAngle = move.waypointIndex >= move.waypoints.length;
      if (!preserveFacing) {
        player.facingRad = Math.atan2(
          pauseForCombatTarget.y - player.position.y,
          pauseForCombatTarget.x - player.position.x,
        );
      }
      return;
    }

    if (move.speedMultiplier === 0 || move.waypointIndex >= move.waypoints.length) {
      move.isMoving = false;
      player.holdingAngle = true;
      if (!preserveFacing) {
        const targetAngle = Math.atan2(
          move.watchTarget.y - player.position.y,
          move.watchTarget.x - player.position.x,
        );
        player.facingRad = targetAngle;
      }
      return;
    }

    const wp = move.waypoints[move.waypointIndex]!;
    const leap = map.ledgeJumps && getLedgeJump(map, player.position, wp);
    if (leap) {
      player.ledgeJump = { ...leap, progress: 0 };
      this.advanceLedgeJump(dt, player);
      return;
    }
    const dx = wp.x - player.position.x;
    const dy = wp.y - player.position.y;
    const dist = Math.hypot(dx, dy);

    const boost = overdrive ? 1.85 : move.speedBoostTimer > 0 ? 1.75 : 1.0;
    const flashSlow = (player.blindTimer ?? 0) > 0 ? 0.55 : 1.0;
    const traitSpeed = getTraitMoveSpeedMultiplier(
      this.rosterCacheById[player.playerId],
      player.weaponId,
      player.aiState === 'SAVE',
    );
    const zoneSpeed = (player.utilitySlow ?? 0) > 0 ? 0.55 : (player.utilityHaste ?? 0) > 0 ? 1.25 : 1;
    const mobility = player.weaponId === 'marshal' && !player.disarmedSec && !armedUltimate(player) ? 1.04 : 1;
    const stepDist = BASE_MOVE_SPEED * move.speedMultiplier * boost * flashSlow * traitSpeed * dt * zoneSpeed * mobility;

    if (dist <= stepDist || dist < 1.8) {
      if (isPointWalkable(map, wp, 1)) {
        player.position = { ...wp };
      }
      move.waypointIndex += 1;
      move.isMoving = move.waypointIndex < move.waypoints.length;
      player.holdingAngle = !move.isMoving;
      if (!preserveFacing && dist > 0.5) {
        player.facingRad = Math.atan2(dy, dx);
      }
    } else {
      const nextPos: Point2D = {
        x: player.position.x + (dx / dist) * stepDist,
        y: player.position.y + (dy / dist) * stepDist,
      };
      if (isPointWalkable(map, nextPos, 1)) {
        player.position = nextPos;
      } else {
        const snapped = findNearestWalkablePoint(map, nextPos, 2);
        if (snapped) {
          player.position = snapped;
        }
        if (move.repathCooldownSec <= 0) {
          move.repathCooldownSec = 0.5;
          const fresh = findPath(map, player.position, move.goal, {
            margin: 1,
            snapToWalkable: true,
          });
          if (fresh.length >= 2) {
            move.waypoints = fresh;
            move.waypointIndex = 1;
          } else {
            move.waypoints = [{ ...player.position }];
            move.waypointIndex = 1;
          }
        }
      }
      move.isMoving = true;
      player.holdingAngle = false;
      if (!preserveFacing) {
        player.facingRad = Math.atan2(dy, dx);
      }
    }
  }

  private releaseWhiteboard(p: LivePlayerState, utility: UtilitySystem): void {
    this.whiteboardPlayers.delete(p.playerId);
    utility.reserveWhiteboardSlots(p.playerId, []);
    this.syncPositionsToCurrent([p]);
  }

  private followWhiteboard(
    map: TacticalMapData, p: LivePlayerState, utilities: UtilitySystem, threat: Point2D | null,
    dt: number, now: number, output: TacticalEventOutput,
  ): boolean {
    const work = this.whiteboardPlayers.get(p.playerId);
    const move = this.movements.get(p.playerId);
    if (!work || !move) return false;

    p.aiState = 'DEFAULT';
    const stop = (label: string, watch?: Point2D) => {
      p.intentLabel = label;
      p.holdingAngle = true;
      move.isMoving = false;
      if (watch) p.facingRad = Math.atan2(watch.y - p.position.y, watch.x - p.position.x);
      return true;
    };
    // No waypoint or charge is consumed while an opponent is in direct sight.
    if (threat) return stop('画板遇敌 · 停步自卫', threat);

    const { route, watch } = work.order;
    if (route[work.reached] && distance(p.position, route[work.reached]!) < 0.01) {
      work.reached += 1;
      output.commentaryMessages.push({
        text: p.handle + ' · 按画板到达第 ' + work.reached + ' 段',
        category: 'TACTIC', importance: 'normal',
      });
    }
    const syncIndex = work.order.sync?.indexOf(work.reached) ?? -1;
    if (syncIndex >= 0) {
      if (!this.syncUntil.has(syncIndex)) this.syncUntil.set(syncIndex,now + 3.5);
      if (now < this.syncUntil.get(syncIndex)!) {
        for (const partner of this.whiteboardPlayers.values()) {
          const node = partner.order.sync?.[syncIndex];
          if (node && partner.reached < node) return stop('同步等待 · 第 ' + work.reached + ' 段');
        }
      }
    }
    const ready = work.marks.findIndex(mark => mark.after <= work.reached);
    if (ready >= 0) {
      if (p.silencedTimer || p.blindTimer || now < work.nextCastSec) return stop('画板道具 · 等待释放');
      const mark = work.marks.splice(ready, 1)[0]!;
      utilities.reserveWhiteboardSlots(p.playerId, work.marks.map(m => m.slot));
      const inRange = whiteboardMarkInRange(mark, p.position);
      const label = '画板 · ' + mark.ability.nameZh + (mark.anchor ? ' / ' + mark.anchor.name : '');
      if (!inRange || !utilities.queueAbilityCast({
        caster: p, slot: mark.slot, targetPos: mark.target, overrideRadius: mark.anchor?.radius,
        label, fromWhiteboard: true,
      })) {
        output.commentaryMessages.push({
          text: p.handle + ' · ' + mark.ability.nameZh + (inRange ? '库存不足，跳过画板标记' : '落点超距，跳过画板标记'),
          category: 'UTILITY', importance: 'normal',
        });
      }
      work.nextCastSec = now + Math.max(0.2, mark.ability.castTimeSec);
      return stop('画板道具 · ' + mark.ability.nameZh);
    }

    const end = route.at(-1);
    const returningToWatch = !!(watch && end && work.reached === route.length && distance(p.position, end) >= .01);
    const legIndex = returningToWatch ? work.reached - 1 : work.reached;
    const goal = route[legIndex];
    if (goal) {
      if (distance(move.goal, goal) > 0.001 || move.waypointIndex >= move.waypoints.length) {
        const prepared = work.legs[legIndex]!;
        const leg = distance(prepared[0]!, p.position) < 0.001
          ? prepared : findPath(map, p.position, goal, { margin: WB_MAP_MARGIN });
        if (leg.length < 2) {
          output.commentaryMessages.push({
            text: p.handle + ' · 当前站位无法接回画板路线，交还 AI',
            category: 'TACTIC', importance: 'normal',
          });
          this.releaseWhiteboard(p, utilities);
          return false;
        }
        move.goal = move.rawGoal = goal;
        move.waypoints = leg;
        move.waypointIndex = 1;
      }
      const next = move.waypoints[move.waypointIndex]!;
      if (utilities.activeUtilities.some(u => u.utilityType === 'wall' && u.endPosition && u.remainingSec > 0 &&
          (u.agentId === 'sage' || u.agentId === 'deadlock') &&
          segmentToSegmentDistance(p.position, next, u.position, u.endPosition) <= u.radius + WB_MAP_MARGIN))
        return stop('画板受阻 · 等待屏障消失');
      p.intentLabel = returningToWatch ? '画板自卫后 · 返回终点' : '执行画板路线 ' + (work.reached + 1) + '/' + route.length;
      move.watchTarget = goal;
      move.speedMultiplier = 1;
      this.advancePlayerMovement(dt, map, p);
      return true;
    }
    if (watch && distance(p.position, watch) >= 0.01 && work.heldSec < WHITEBOARD_HOLD_SEC) {
      work.heldSec += dt;
      return stop('画板终点 · 扇区架枪', watch);
    }
    this.releaseWhiteboard(p, utilities);
    return false;
  }

  private cutCrossfire(
    player: LivePlayerState, opponents: LivePlayerState[], map: TacticalMapData,
    utilities: UtilitySystem, now: number, dt: number, output?: TacticalEventOutput,
  ): boolean {
    // If repeated little clutch peeks aren't making progress, commit to the
    // round objective below instead. Incoming danger and firing still resolve.
    const movement = this.movements.get(player.playerId);
    if (movement?.motionWatch.stuck || committedDirection(movement?.breakout, now)) return false;
    const skill = this.rosterCacheById[player.playerId];
    const iq = output && this.micro.style(player)?.clutchIQ;
    if (opponents.length < 2 || opponents.length > 3 || (player.blindTimer ?? 0) > 0 ||
        !skill || (iq === undefined ? skill.clutch < 86 && !hasTrait(skill, 'clutch_master') : iq < 76)) return false;
    let cut = this.clutchCuts.get(player.playerId);
    if (!cut || now >= cut.nextCheck) {
      const goal = isolateAngle(map, player.position, opponents, utilities.activeUtilities);
      cut = { goal, nextCheck: now + (goal ? distance(player.position, goal) / BASE_MOVE_SPEED : 0.3) };
      this.clutchCuts.set(player.playerId, cut);
      if (goal) {
        // A prior path cooldown must not delay the short sidestep.
        const move = this.movements.get(player.playerId);
        if (move) move.waypoints.length = 0;
        this.setGoal(map, player, goal, goal, 1.04);
      }
    }
    if (!cut.goal || distance(player.position, cut.goal) < 2) return false;
    player.aiState = 'CLUTCH';
    player.intentLabel = '借掩体切角 · 拆成单挑';
    if (output) this.micro.report(output, player, 'clutch', player.intentLabel);
    this.advancePlayerMovement(dt, map, player);
    return true;
  }

  // Keep agent-specific casts independent of the routing loop. No actor moves until all casts are queued.
  private stepPersonalUtility(
    params: Parameters<TacticalAI['step']>[0],
    attackers: LivePlayerState[],
    defenders: LivePlayerState[],
    defendingSide: TeamSide,
    siteZone: ReturnType<typeof getSiteZone>,
    approachChoke: Point2D,
    redirected: (p: LivePlayerState) => boolean,
    output: TacticalEventOutput,
  ): void {
    const { players, map, utilities, attackingSide, roundTimeSec, spikePosition, spikePlanted } = params;
    // Ultimate & Defensive Utility triggers
    for (const p of players) {
      const kit = PRO_KITS[p.agentId];
      const ownAttack = p.teamSide === attackingSide;
      const friends = ownAttack ? attackers : defenders;
      const others = ownAttack ? defenders : attackers;
      const clear = (target: LivePlayerState, range: number) => distance(p.position, target.position) <= range &&
        checkLineOfSight(map, p.position, target.position, utilities.activeUtilities) === 'clear';
      const useUlt = (targetPos: Point2D, targetPlayerId?: string, radius?: number, delaySec?: number) => {
        if (!utilities.queueAbilityCast({ caster: p, slot: 'X', targetPos, targetPlayerId, overrideRadius: radius,
          delaySec })) return false;
        output.commentaryMessages.push({
          text: p.handle + ' · ' + AGENTS_BY_ID[p.agentId]!.nameZh + ' 开启「' + ultFor(p.agentId)!.nameZh + '」',
          category: 'UTILITY', importance: 'highlight',
        });
        return true;
      };
      if (!p.alive) {
        if (kit?.trigger === 'ownDeath' && friends.length && others.length && utilities.canCastAbility(p, 'X')) {
          useUlt(p.position, p.playerId, 32, 0.65);
        }
        continue;
      }
      if (!kit || p.silencedTimer || this.isPlayerBusyWithSpike(p.playerId)) continue;
      if (kit.trigger === 'round' && shouldUseWeaponUlt(p, params.openingOrders) &&
          utilities.canCastAbility(p, 'X')) useUlt(p.position);

      // 开枪前布好尚勃勒锚点。原锚超距时重新选择；不按射击命中结果临时造点。
      if (p.agentId === 'chamber' && utilities.canCastAbility(p, 'E')) {
        const anchor = this.anchors.get(p.playerId);
        if (!anchor || distance(p.position, anchor) > 130 || distance(p.position, anchor) < 20) {
          const threat = others.find(o => !p.blindTimer && clear(o, 400))?.position ??
            (ownAttack ? map.defenderSpawn : map.attackerSpawn);
          const exit = this.escapePoint(map, p.position, threat);
          if (exit) this.anchors.set(p.playerId, exit);
        }
      }

      const role = AGENTS_BY_ID[p.agentId]?.role;
      const reserve = ownAttack && !spikePlanted && !this.plan.executeFlashThrown &&
        (role === 'Controller' || role === 'Initiator');
      if (roundTimeSec >= 2.2 && !redirected(p) && !p.blindTimer &&
          roundTimeSec >= (this.nextProDecision.get(p.playerId) ?? 0)) {
        this.nextProDecision.set(p.playerId, roundTimeSec + 0.18);
        const contact = utilities.canCastAbility(p, 'E') || utilities.canCastAbility(p, 'X')
          ? others.find(o => clear(o, 245)) : undefined;
        const executing = this.plan.executeStartSec !== null && (ownAttack ||
          this.plan.executeSmokesThrown || this.plan.knownEnemiesByTeam[p.teamSide].size > 0);
        const objective = spikePosition ?? (executing && distance(p.position, siteZone.center) < 255 ? siteZone.center : null);
        if (utilities.canCastAbility(p, 'X')) {
          if (kit.trigger === 'down') {
            const fallen = players.filter(a => a.teamSide === p.teamSide && !a.alive && clear(a, 150))
              .sort((a, b) => distance(p.position, a.position) - distance(p.position, b.position))[0];
            if (fallen && others.length && useUlt(fallen.position, fallen.playerId, 32, 0.65)) continue;
          } else if (kit.trigger === 'enemyDown') {
            const fallen = players.find(a => a.teamSide !== p.teamSide && !a.alive && clear(a, 135));
            if (fallen && others.length && useUlt(fallen.position)) continue;
          } else if (kit.trigger === 'fight' || kit.trigger === 'objective') {
            const aim = contact?.position ?? objective;
            if (kit.effect === 'blast') {
              // 未见人时只清已进入视野的包点入口，不读取角落中未被看见的防守者。
              const corner = contact?.position ?? (objective ? approachChoke : undefined);
              if (corner && distance(p.position, corner) < 345 &&
                checkLineOfSight(map, p.position, corner, utilities.activeUtilities) === 'clear' &&
                useUlt(corner, undefined, 72, 0.52)) continue;
            } else if (aim && (kit.effect !== 'duel' || contact)) {
              const target = kit.effect === 'warp' ? (objective ?? null) :
                kit.effect === 'mist' ? p.position : aim;
              const radius = kit.effect === 'seize' ? 64 : kit.effect === 'stun' || kit.effect === 'decay' ||
                kit.effect === 'jam' || kit.effect === 'hinder' ? 115 : undefined;
              if (target && useUlt(target, contact?.playerId, radius)) continue;
            }
          }
        }

        // Mark a visible stack once; never pre-cast at a hidden opponent. Spare the second charge for the objective.
        if (!spikePlanted && p.microCommand === 'AUTO' && !this.whiteboardPlayers.has(p.playerId) &&
            roundTimeSec >= (this.nextPersonalCast.get(p.playerId) ?? 0)) {
          const area = AGENTS_BY_ID[p.agentId]?.abilities.find(a =>
            a.utilityType === 'molly' && (a.slot === 'C' || a.slot === 'Q') &&
            p.utilityCharges?.[a.slot] === a.charges && utilities.canCastAbility(p, a.slot));
          if (area) {
            const visible = others.filter(o => clear(o, Math.min(245, area.rangeMeters / MAP_UNITS_TO_METERS)));
            const cluster = visible.find(o => visible.filter(n =>
              distance(o.position, n.position) * MAP_UNITS_TO_METERS < area.radiusMeters).length >= 2);
            if (cluster && !utilities.pendingCasts.some(c => c.ownerSide === p.teamSide && c.utilityType === 'molly' &&
              distance(c.targetPos, cluster.position) < c.radius) &&
              utilities.queueAbilityCast({ caster: p, slot: area.slot, targetPos: cluster.position })) {
              this.nextPersonalCast.set(p.playerId, roundTimeSec + 1.2);
              output.commentaryMessages.push({ text: p.handle + ' · ' + area.nameZh + ' 逼散抱团',
                category: 'UTILITY', importance: 'normal' });
              continue;
            }
          }
        }

        const reservedE = reserve && AGENTS_BY_ID[p.agentId]?.abilities.some(a => a.slot==='E' &&
          ['smoke','flash','recon'].includes(a.utilityType));
        if (!reservedE && utilities.canCastAbility(p, 'E') && !armedUltimate(p)) {
          let target: Point2D | undefined;
          let ally: LivePlayerState | undefined;
          if (kit.core === 'heal') {
            // 交火刚停，优先治疗可见残血队友；没有合适对象才自疗。
            ally = friends.filter(a => a !== p && a.hp > 0 && a.hp <= 75 && !a.damageRecoverySec && clear(a, 230))
              .sort((a, b) => a.hp - b.hp)[0] ?? (p.hp <= 75 && !p.damageRecoverySec ? p : undefined);
            target = ally?.position;
          } else if (kit.core === 'trap') {
            if (contact || objective) target = p.position;
          } else if (kit.core === 'self' || kit.core === 'sprint') {
            if (contact || objective) target = p.position;
          } else if (kit.core === 'intel' || kit.core === 'contact') {
            target = contact?.position ?? objective ?? undefined;
          } else if (kit.core === 'screen' && contact && !objective) {
            target = contact.position;
          }
          if (target && utilities.queueAbilityCast({ caster: p, slot: 'E', targetPos: target,
            targetPlayerId: ally?.playerId })) {
            const sig = AGENTS_BY_ID[p.agentId]!.abilities.find(a => a.slot === 'E')!;
            if (kit.core !== 'heal') output.commentaryMessages.push({
              text: p.handle + ' · ' + sig.nameZh, category: 'UTILITY', importance: 'normal',
            });
            this.nextPersonalCast.set(p.playerId, roundTimeSec + 1.2);
            continue;
          }
        }
      }

      // Manager-mode actions for the expanded roster. Target a visible contact or
      // the announced objective only; the AI must not inspect hidden positions.
      const plan = EXTENDED_PLANS[p.agentId];
      if (plan && roundTimeSec >= 1.2 && !redirected(p) &&
          roundTimeSec >= (this.nextPersonalCast.get(p.playerId) ?? 0)) {
        const cast = (slot: 'C' | 'Q' | 'E', targetPos: Point2D) => {
          if (!utilities.queueAbilityCast({ caster: p, slot, targetPos })) return false;
          this.nextPersonalCast.set(p.playerId, roundTimeSec + 3);
          output.commentaryMessages.push({
            text: `${p.handle} · ${AGENTS_BY_ID[p.agentId]!.nameZh} 施放${plan.kit[slot][1]}`,
            category: 'UTILITY', importance: 'normal',
          });
          return true;
        };
        const healSlot = 'C';
        if (p.agentId === 'miks' && utilities.canCastAbility(p, healSlot)) {
          const ally = friends.filter(a => a.hp <= 75 && distance(p.position, a.position) < 235 &&
            checkLineOfSight(map, p.position, a.position, utilities.activeUtilities) === 'clear')
            .sort((a, b) => a.hp - b.hp)[0];
          if (ally && cast(healSlot, ally.position)) continue;
        }
        if (p.agentId === 'reyna' && p.kills > (this.roundStartKills.get(p.playerId) ?? p.kills)) {
          this.roundStartKills.set(p.playerId, p.kills);
          if (cast(p.hp < 75 ? 'Q' : 'E', p.position)) continue;
        }
        const slot = p.agentId === 'deadlock' || p.agentId === 'veto' ? 'E' :
          p.agentId === 'tejo' ? ownAttack && !this.plan.earlyReconThrown ? 'C' : 'E' :
          p.agentId === 'waylay' ? 'C' :
          p.agentId === 'sage' || AGENTS_BY_ID[p.agentId]?.role === 'Duelist' ? plan.defaultSlot : undefined;
        // An unavailable cast cannot use a target. Skip the LOS sweep, but
        // keep the original target/slot ordering whenever a cast is possible.
        if (slot && (utilities.canCastAbility(p, slot) ||
            (p.agentId === 'waylay' && utilities.canCastAbility(p, 'E')))) {
          const enemy = (p.blindTimer ?? 0) > 0 ? undefined : others.find(o =>
            distance(p.position, o.position) < 245 &&
            checkLineOfSight(map, p.position, o.position, utilities.activeUtilities) === 'clear');
          const objective = this.plan.executeStartSec !== null && distance(p.position, siteZone.center) < 230;
          const pos = enemy?.position ?? (objective ? approachChoke : undefined);
          if (pos) {
            if (p.agentId === 'waylay') {
              if (!cast('C', pos)) cast('E', p.position);
            } else cast(slot, pos);
          }
        }
      }

      // 尚勃勒猎头手枪：有充能子弹且敌人进入直视射程时实际开火（UtilitySystem 投射物真实结算伤害）
      if (
        isChamberAgent(p.agentId) && !armedUltimate(p) && utilities.canCastAbility(p, 'Q') &&
        !redirected(p) &&
        roundTimeSec >= (this.nextPersonalCast.get(p.playerId) ?? 0)
      ) {
        const enemies = p.teamSide === attackingSide ? defenders : attackers;
        const hhTarget = enemies.find(
          (o) =>
            o.alive &&
            (o.blindTimer ?? 0) <= 0 &&
            distance(p.position, o.position) <= 260 &&
            checkLineOfSight(map, p.position, o.position, utilities.activeUtilities) === 'clear',
        );
        if (
          hhTarget &&
          utilities.queueAbilityCast({
            caster: p,
            slot: 'Q',
            targetPos: hhTarget.position,
            label: '猎头手枪',
          })
        ) {
          this.nextPersonalCast.set(p.playerId, roundTimeSec + 1.6);
          output.commentaryMessages.push({
            text: `${p.handle} · 尚勃勒猎头手枪抽打 ${hhTarget.handle}`,
            category: 'UTILITY',
            importance: 'normal',
          });
        }
      }

      // Killjoy Lockdown during Execute or Post-Plant or Retake
      if (
        p.agentId === 'killjoy' &&
        utilities.canCastAbility(p, 'X') &&
        ((p.teamSide === attackingSide && spikePlanted) ||
          (p.teamSide === defendingSide && spikePlanted && defenders.length >= 2) ||
          (p.teamSide === attackingSide && this.plan.executeStartSec !== null))
      ) {
        if (
          utilities.queueAbilityCast({
            caster: p,
            slot: 'X',
            targetPos: p.position,
            delaySec: 0.3,
            label: '聚光陷阱',
          })
        ) {
          output.commentaryMessages.push({
            text: `${p.handle} 拍下奇乐大招「聚光陷阱」，强行逼退包点区域！`,
            category: 'UTILITY',
            importance: 'highlight',
          });
        }
      }

      // KAY/O NULL/cmd Ult on Execute or Retake
      if (
        p.agentId === 'kayo' &&
        utilities.canCastAbility(p, 'X') &&
        ((p.teamSide === attackingSide && this.plan.executeStartSec !== null) ||
          (p.teamSide === defendingSide && spikePlanted))
      ) {
        if (
          utilities.queueAbilityCast({
            caster: p,
            slot: 'X',
            targetPos: siteZone.center,
            delaySec: 0.25,
            label: '无效/命令过载脉冲',
          })
        ) {
          output.commentaryMessages.push({
            text: `${p.handle} 开启「无效/命令」过载脉冲！`,
            category: 'UTILITY',
            importance: 'highlight',
          });
        }
      }

      // Sova Hunter's Fury when enemies revealed or defusing or enemy Lockdown active
      if (p.agentId === 'sova' && utilities.canCastAbility(p, 'X')) {
        const revealedEnemy = players.find(
          (e) => e.alive && e.teamSide !== p.teamSide && (e.revealedTimer ?? 0) > 0,
        );
        const enemyLockdown = utilities.activeUtilities.find(
          (u) => u.utilityType === 'lockdown' && u.ownerSide !== p.teamSide,
        );
        const tapTarget = p.teamSide === attackingSide && this.defuse.heard(p.playerId, roundTimeSec)
          ? spikePosition : null;
        const beamTarget =
          enemyLockdown?.position ??
          tapTarget ??
          revealedEnemy?.position;

        if (beamTarget) {
          const ang = Math.atan2(
            beamTarget.y - p.position.y,
            beamTarget.x - p.position.x,
          );
          if (
            utilities.queueAbilityCast({
              caster: p,
              slot: 'X',
              targetPos: beamTarget,
              endPos: {
                x: p.position.x + Math.cos(ang) * 760,
                y: p.position.y + Math.sin(ang) * 760,
              },
              delaySec: 0.25,
              label: '狂猎之怒',
            })
          ) {
            output.commentaryMessages.push({
              text: `${p.handle} 拔弓施放「狂猎之怒」贯穿光束精准轰击！`,
              category: 'UTILITY',
              importance: 'highlight',
            });
          }
        }
      }

      // Post-plant Molly on defuser!
      if (
        p.teamSide === attackingSide &&
        spikePlanted &&
        spikePosition &&
        this.defuse.heard(p.playerId, roundTimeSec)
      ) {
        const agent = AGENTS_BY_ID[p.agentId];
        const mollyAb = agent?.abilities.find((a) => a.utilityType === 'molly');
        if (mollyAb && utilities.canCastAbility(p, mollyAb.slot) &&
            roundTimeSec >= (this.nextPersonalCast.get(p.playerId) ?? 0)) {
          utilities.queueAbilityCast({
            caster: p,
            slot: mollyAb.slot,
            targetPos: spikePosition,
            delaySec: 0.35,
            label: mollyAb.nameZh,
          });
          this.nextPersonalCast.set(p.playerId, this.defuse.alert.expiresAtSec);
          output.commentaryMessages.push({
            text: `${p.handle} 投掷 ${mollyAb.nameZh} 覆盖爆能器拖延拆包时间！`,
            category: 'UTILITY',
            importance: 'highlight',
          });
        }
      }
    }
  }

  /** The opening read builds routes and tactics once per round. Keep this cold
   * setup separate from the per-tick movement and contact hot path. */
  private readOpening(
    params: Parameters<TacticalAI['step']>[0],
    attackers: LivePlayerState[], defenders: LivePlayerState[],
    autonomous: boolean, freeDefense: boolean, defAutonomous: boolean,
    atkCall: IglRound | undefined, defCall: IglRound | undefined,
    atkScript: TacticScript | undefined, defScript: TacticScript | undefined,
    output: TacticalEventOutput,
  ): void {
    const { map, spikePlanted, attackingSide, roundTimeSec } = params;
    const defendingSide = attackingSide === 'A' ? 'B' : 'A';
    this.openingRead = true;
    if (!spikePlanted && this.plan.executeStartSec === null) {
      const hasMid = map.navNodes.some(n => n.zone === 'Mid' && !n.id.startsWith('wp-'));
      const support = (ally: LivePlayerState[]) => ally.some(p => {
        const role = AGENTS_BY_ID[p.agentId]?.role;
        return role === 'Controller' || role === 'Initiator';
      });
      const round = this.plan.roundNumber;
      const input = {
        tiers: { A: params.buyTier?.A ?? 'Full', B: params.buyTier?.B ?? 'Full' } as Record<TeamSide, BuyTier>,
        sites: map.sites, target: this.plan.targetSite,
        canSplit: canDefault(attackers) && !!midfieldControlPoint(map) && !!splitGates(map, this.plan.targetSite),
        threeLanes: map.sites.length >= 3 || hasMid, attackSupport: support(attackers), defenseSupport: support(defenders),
        attackRead: recentTacticalReads(this.recentAttacks, attackingSide, attackingSide, round),
        defenseRead: recentTacticalReads(this.recentAttacks, defendingSide, attackingSide, round),
        attackingSide, round,
      };
      const roll = (side: TeamSide) => createSeededRng(JSON.stringify([this.callSeed, 'strategic', map.id, round, side]))();
      const announce = (igl: IglRound, text: string) => output.commentaryMessages.push({
        text: igl.stats.iglPlayer!.handle + ' 呼叫 · ' + text, category: 'TACTIC', importance: 'normal',
      });
      if (autonomous && atkCall && attackers.length === 5 && this.plan.executeStartSec === null) {
        const decoy = params.fakeWeak ? diagnose(this.recentAttacks,attackingSide,true).hot ?? this.plan.targetSite : undefined;
        const call: RoundCall<AttackCallId> = decoy
          ? {id:'fake',decoy,site:map.sites.find(s=>s!==decoy) ?? this.plan.secondarySite}
          : params.utilitySyncBuffTeam === attackingSide ? {id:'split',site:this.plan.targetSite}
          : atkScript && atkScript.opening !== 'auto'
          ? { id: attackOpen[atkScript.opening], site: this.plan.targetSite }
          : chooseCall(attackCalls(input, atkCall.stats), roll(attackingSide));
        this.strategyAttack = call;
        if (call.id !== 'spread') {
          if (call.site !== this.plan.targetSite || call.decoy) {
            this.plan.secondarySite = call.decoy ?? this.plan.targetSite;
            this.plan.targetSite = call.site;
          }
          if (call.id === 'fake') this.plan.fakeStartSec = roundTimeSec;
          announce(atkCall, CALL_LABELS[call.id] + (call.decoy ? ' ' + call.decoy + ' → ' : ' · ') + call.site + ' 区');
        }
      }
      const stack = params.defenderLostPistol && choosePistolEcoStack({
        round, lostPistol: true, tier: params.buyTier?.[defendingSide],
        autonomous: defAutonomous && (!this.defenseScript || this.defenseScript.opening === 'auto'),
        activeDefenders: defenders.length, sites: map.sites,
      }, createSeededRng(JSON.stringify([this.callSeed, 'pistol-eco-stack', map.id, round, defendingSide])));
      if (stack) {
        const posts = new Map<string, EcoStackHold>();
        const assigned: EcoStackHold[] = [];
        for (let i = 0; i < stack.count; i++) {
          const p = defenders[i]!;
          const chosen = separateEcoHold(map, findDefenderHoldSpot(map, stack.site, i), assigned);
          posts.set(p.playerId, chosen);
          assigned.push(chosen);
        }
        this.pistolStack = { site: stack.site, posts, assembled: false };
        if (defCall) defCall.message = `手枪失利 · ${stack.count} 人埋伏 ${stack.site} 区`;
        output.commentaryMessages.push({ text: `${PISTOL_ECO_STACK_START} · ${stack.count} 人 Stack ${stack.site} 区`,
          category: 'TACTIC', importance: 'highlight' });
      } else if (freeDefense && defCall && defenders.length === 5) {
        const picked = chooseCall(defenseCalls(input, defCall.stats), roll(defendingSide));
        const hot = params.hotDefense ? diagnose(this.recentAttacks,defendingSide,false).hot ?? picked.site : undefined;
        const call: RoundCall<DefenseCallId> = hot
          ? {id:input.threeLanes ? 'shade' : 'stack',site:hot}
          : params.retakeDisciplineBuffTeam === defendingSide ? {id:'retake',site:picked.site}
          : defScript && defScript.opening !== 'auto'
          ? { id: defenseOpen[defScript.opening], site: picked.site } : picked;
        if (defScript?.opening === 'mid' && hasMid) {
          const middle = defenders.find(p => defScript.duties[p.playerId] === 'entry') ?? defenders[2]!;
          this.plan.defenderAssignedSites.set(middle.playerId, 'Mid');
        }
        this.strategyDefense = call;
        if (call.id === 'ambush') for (const d of defenders) this.plan.defenderAssignedSites.set(d.playerId,call.site);
        const lanes = call.id === 'shade' || call.id === 'stack' ? defensiveLanes(call.id, call.site, map.sites, hasMid) : undefined;
        if (lanes) defenders.forEach((p, i) => this.plan.defenderAssignedSites.set(p.playerId, lanes[i]!));
        if (call.id !== 'cover') announce(defCall, CALL_LABELS[call.id] + ' · ' + call.site + ' 区');
      }
    }
    if (autonomous && !spikePlanted && this.plan.executeStartSec === null &&
        atkScript?.opening !== 'rush' && this.strategyAttack?.id !== 'fake' && this.strategyAttack?.id !== 'eco') {
      this.control = planControl(map, attackers, this.plan.attackerRoles, this.plan.targetSite, atkCall,
        findSiteApproachNode, this.strategyAttack?.id === 'split');
      // Only short routes need to hold outside. On long routes the scout call arrives en route.
      if (this.control) for (const p of attackers) {
        const lane = this.control.orders.get(p.playerId);
        if (lane && !lane.stagedRoute && lane.zone !== 'Mid' && distance(p.position, lane.goal) < BASE_MOVE_SPEED * OPENING_SCOUT_SEC) {
          lane.staging = findSiteApproachNode(map, lane.zone, false);
        }
      }
      if (this.control && (!this.strategyAttack || this.strategyAttack.id === 'spread')) output.commentaryMessages.push({
        text: (atkCall?.stats.iglPlayer?.handle ?? '进攻方') + ' 呼叫 ' + this.control.shape + ' 默认控图，分线探查前点',
        category: 'TACTIC', importance: 'normal',
      });
    }
  }

  public step(params: {
    dt: number;
    map: TacticalMapData;
    players: LivePlayerState[];
    attackingSide: TeamSide;
    roundTimeSec: number;
    phaseTimeRemainingSec: number;
    spikePlanted: boolean;
    spikeSite: SiteId | null;
    spikePosition: Point2D | null;
    spikeTimerSec: number;
    droppedWeapons?: readonly DroppedWeapon[];
    buyTier?: Partial<Record<TeamSide, BuyTier>>;
    utilities: UtilitySystem;
    tacticalMarkers: TacticalMarker[];
    coachOverrides?: Partial<Record<TeamSide, boolean>>;
    openingOrders?: readonly CoachOrder[];
    aceCandidateId?: string;
    defenderLostPistol?: boolean;
    whiteboard?: WhiteboardPlan;
    controlledSide?: TeamSide;
    fakeWeak?: boolean;
    hotDefense?: boolean;
    calmAttack?: boolean;
    calmDefense?: boolean;
    utilitySyncBuffTeam?: TeamSide | null;
    retakeDisciplineBuffTeam?: TeamSide | null;
  }): TacticalEventOutput {
    const {
      dt,
      map,
      players,
      attackingSide,
      roundTimeSec,
      phaseTimeRemainingSec,
      spikePlanted,
      spikeSite,
      spikePosition,
      spikeTimerSec,
      utilities,
      tacticalMarkers,
      utilitySyncBuffTeam = null,
      retakeDisciplineBuffTeam = null,
    } = params;

    const output: TacticalEventOutput = { commentaryMessages: [] };
    const defendingSide: TeamSide = attackingSide === 'A' ? 'B' : 'A';
    const attackers = this.frameAttackers, defenders = this.frameDefenders;
    attackers.length = defenders.length = 0;
    let atkCall = this.callers[attackingSide], defCall = this.callers[defendingSide];
    const atkCaptain = atkCall?.stats.iglPlayer?.id, defCaptain = defCall?.stats.iglPlayer?.id;
    let atkCaptainAlive = false, defCaptainAlive = false;
    for (const p of players) {
      if (!p.alive) continue;
      if (p.teamSide === attackingSide) {
        attackers.push(p);
        if (p.playerId === atkCaptain) atkCaptainAlive = true;
      } else if (p.teamSide === defendingSide) {
        defenders.push(p);
        if (p.playerId === defCaptain) defCaptainAlive = true;
      }
    }

    // Track the captain even while the coach owns this round.
    atkCall?.update(atkCaptainAlive, roundTimeSec);
    defCall?.update(defCaptainAlive, roundTimeSec);
    const { whiteboard, controlledSide } = params;
    const whiteboardSide = whiteboard?.orders.length ? controlledSide : undefined;
    const atkAutonomous = !params.coachOverrides?.[attackingSide] && this.plan.teamTactics[attackingSide] === 'DEFAULT' &&
      whiteboardSide !== attackingSide;
    const defAutonomous = !params.coachOverrides?.[defendingSide] && this.plan.teamTactics[defendingSide] === 'DEFAULT' &&
      whiteboardSide !== defendingSide;
    const directed = this.plan.teamTactics[attackingSide].startsWith('EXECUTE_') || this.rush;
    if (!atkAutonomous && !directed) atkCall = undefined;
    if (!defAutonomous) defCall = undefined;
    const freeDefense = !!defCall &&
      !tacticalMarkers.some(m => (m.teamSide ?? 'A') === defendingSide);
    if (!spikePlanted && (atkCall || defCall)) this.observeOpening(map, roundTimeSec, attackers, defenders, attackingSide, defendingSide);
    // 明确改令时先解除交互占用，再决定这一帧的动作。安装不能继承进度，拆除保留半程。
    const defTeamTactic = this.plan.teamTactics[defendingSide];
    const redirected = (p: LivePlayerState) =>
      this.plan.teamTactics[p.teamSide] === 'SAVE' ||
      p.microCommand === 'HOLD_ANGLE' || p.microCommand === 'FALL_BACK' ||
      tacticalMarkers.some(m => m.targetPlayerId === p.playerId && (m.teamSide ?? 'A') === p.teamSide);
    const openingOrders = params.openingOrders;
    const canChoose = (p: LivePlayerState) => {
      if (p.microCommand !== 'AUTO' || !(p.teamSide === attackingSide ? atkAutonomous : defAutonomous)) return false;
      for (const m of tacticalMarkers) if ((m.teamSide ?? 'A') === p.teamSide &&
        (m.targetPlayerId === 'TEAM' || m.targetPlayerId === p.playerId)) return false;
      if (openingOrders) for (const o of openingOrders) if (o.playerId === p.playerId && o.pose) return false;
      return true;
    };
    if (this.offAngles.hasPlans) this.offAngles.refresh(roundTimeSec, spikePlanted,
      p => canChoose(p) && !p.hasSpike && !p.duelAgainst && !this.isPlayerBusyWithSpike(p.playerId),
      (side, id) => this.isEnemyKnownRecently(side, id, roundTimeSec));
    if (whiteboard && !this.whiteboardStarted) {
      this.whiteboardStarted = true;
      if (controlledSide && whiteboard.mapId === map.id && whiteboard.roundNumber === this.plan.roundNumber &&
          whiteboard.attacking === (controlledSide === attackingSide) && Array.isArray(whiteboard.orders)) {
        for (const p of players) {
          if (!p.alive || p.teamSide !== controlledSide) continue;
          const order = whiteboard.orders.find(o => o?.playerId === p.playerId);
          if (!order) continue;
          const plan = resolveWhiteboardOrder(map, whiteboard.attacking, p, order, false);
          if (typeof plan === 'string') {
            output.commentaryMessages.push({
              text: p.handle + ' · 未执行画板：' + plan, category: 'TACTIC', importance: 'normal',
            });
            continue;
          }
          this.whiteboardPlayers.set(p.playerId, { ...plan, reached: 0, heldSec: 0, nextCastSec: 0 });
          utilities.reserveWhiteboardSlots(p.playerId, plan.marks.map(mark => mark.slot));
        }
        if (whiteboard.attacking && this.whiteboardPlayers.size) {
          const carrier = attackers.find(p => p.hasSpike);
          const targets = new Set<TacticalMapData['siteZones'][number]>();
          let carrierTarget: TacticalMapData['siteZones'][number] | undefined;
          for (const [id, work] of this.whiteboardPlayers) {
            // The last plant-zone waypoint is the objective; earlier sites can be fakes.
            for (let i = work.order.route.length - 1; i >= 0; i--) {
              const zone = map.siteZones.find(s => pointInPolygon(work.order.route[i]!, s.plantPolygon));
              if (!zone) continue;
              targets.add(zone);
              if (id === carrier?.playerId) carrierTarget = zone;
              break;
            }
          }
          this.whiteboardAttack = { target: carrierTarget ?? (targets.size === 1 ? targets.values().next().value : undefined) };
        }
      }
    }
    if (this.whiteboardPlayers.size) for (const p of players) {
      if (this.whiteboardPlayers.has(p.playerId) && (!p.alive || spikePlanted || phaseTimeRemainingSec < 15 ||
          redirected(p) || this.isPlayerBusyWithSpike(p.playerId))) this.releaseWhiteboard(p, utilities);
    }
    const hasPaintedOrders = this.whiteboardPlayers.size > 0;
    // The channel belongs to one living operator. A pickup cannot inherit its progress.
    if (this.plantingPlayerId && !attackers.some(p =>
      p.playerId === this.plantingPlayerId && p.hasSpike && !redirected(p))) {
      this.cancelPlant();
    }
    const retakers = spikePosition ? defenders.filter(d => !redirected(d)) : undefined;
    const castSmoke = (spot: SmokeSpot, onlyCaster?: LivePlayerState, label?: string) => {
      const attack = spot.side === 'Attack';
      const side = attack ? attackingSide : defendingSide;
      if (tacticalMarkers.some(m => (m.teamSide ?? 'A') === side &&
          distance(m.position, spot.position) <= spot.radius)) return;
      const allies = attack ? attackers : defenders;
      const casters = (onlyCaster ? [onlyCaster] : allies)
        .filter(p => !redirected(p) && !this.isPlayerBusyWithSpike(p.playerId));
      const target = spot.targetSite === 'Mid' ? this.plan.targetSite : spot.targetSite;
      return utilities.queueControllerSmoke({
        map, spot, allies, casters, label, objective: spikePosition ?? getSiteZone(map, target).plantPoint,
      });
    };
    // Elect once before anyone moves; never transfer fractional progress to a faster teammate.
    const canTouch = (p: LivePlayerState, target: Point2D, radius: number) =>
      distance(p.position, target) <= radius &&
      checkLineOfSight(map, p.position, target, utilities.activeUtilities) !== 'wall';
    const canReachSpike = (p: LivePlayerState) => spikePosition && canTouch(p, spikePosition, DEFUSE_RADIUS);
    const owner = this.defuse.defuserId ? retakers?.find(p => p.playerId === this.defuse.defuserId && canReachSpike(p)) : undefined;
    if (this.defuse.defuserId && !owner) this.defuse.interrupt(roundTimeSec);
    if (!owner && retakers && spikePosition) retakers.sort((a, b) =>
      distance(a.position, spikePosition) - distance(b.position, spikePosition));
    const clearWindow = spikePlanted && spikePosition && attackers.length === 0 &&
      !!retakers?.length && spikeTimerSec + dt >= this.defuse.neededSec;
    if (!clearWindow && this.spikeTrips.defuse) this.spikeTrips.defuse = undefined;
    let rescue: SpikeTrip | undefined;
    const clearDefuser = clearWindow ? owner ?? retakers!.find(canReachSpike) ??
      (rescue = this.planSpikeTrip('defuse', map, retakers!, [{ position: spikePosition }], DEFUSE_RADIUS,
        roundTimeSec, spikeTimerSec - this.defuse.neededSec, dt))?.actor : undefined;
    const legacyPoint = owner ?? retakers?.find(canReachSpike) ?? retakers?.[0];
    // A healthy in-range interaction or already viable approach needs no special override.
    const emergencyDefuse = clearDefuser && (clearDefuser !== legacyPoint ||
      spikeTimerSec - this.defuse.neededSec <= Math.max(0, (rescue?.arrival ?? roundTimeSec) - roundTimeSec) + 1);
    const point = clearDefuser ?? legacyPoint;
    const alert = this.defuse.alert;
    if (roundTimeSec >= alert.expiresAtSec) alert.active = false;
    const responder = alert.active && alert.listeners.find(id =>
      attackers.some(p => p.playerId === id && !redirected(p)));

    // Track dropped Spike if carrier died pre-plant
    if (!spikePlanted) {
      const carrier = attackers.find((p) => p.hasSpike);
      if (!carrier) {
        const deadCarrier = players.find(
          (p) => p.teamSide === attackingSide && !p.alive && p.hasSpike,
        );
        if (deadCarrier) {
          deadCarrier.hasSpike = false;
          this.droppedSpikePosition = { ...deadCarrier.position };
        }
        if (this.droppedSpikePosition) {
          const dropped = this.droppedSpikePosition;
          let nearest: LivePlayerState | undefined, near = Infinity;
          for (const atk of attackers) {
            const gap = distance(atk.position, dropped);
            if (gap >= near || !canTouch(atk, dropped, SPIKE_PICKUP_RADIUS)) continue;
            nearest = atk; near = gap;
          }
          if (nearest) {
            nearest.hasSpike = true;
            this.droppedSpikePosition = null;
            this.spikeTrips.recover = undefined;
          }
        }
      }
    }

    const freeRoutes = !(whiteboard?.orders.length && controlledSide === attackingSide) &&
      !tacticalMarkers.some(m => (m.teamSide ?? 'A') === attackingSide);
    const autonomous = freeRoutes && this.plan.teamTactics[attackingSide] === 'DEFAULT' &&
      !params.coachOverrides?.[attackingSide];
    // A live intervention always outranks a saved script for this round.
    const atkScript = autonomous && !params.fakeWeak && utilitySyncBuffTeam !== attackingSide ? this.attackScript : undefined;
    const defScript = freeDefense && !params.hotDefense && retakeDisciplineBuffTeam !== defendingSide ? this.defenseScript : undefined;
    if (!autonomous) this.control = undefined;
    if (!this.openingRead) this.readOpening(params, attackers, defenders, autonomous, freeDefense,
      defAutonomous, atkCall, defCall, atkScript, defScript, output);
    let control = this.control;
    const atkStyle = autonomous ? (this.adjustment === 'reset' ? 'spread' : this.strategyAttack?.id) : undefined;
    const defStyle = defScript?.mid === 'burst' && this.plan.executeStartSec !== null
      ? 'cover' : freeDefense ? this.strategyDefense?.id : undefined;
    const fakeCall = atkStyle === 'fake' && this.adjustment !== 'pivot' && this.adjustment !== 'reset';
    const baseExecuteAt = this.plan.defaultDurationSec + (atkCall?.openingOffset ?? 0) + (control ? 3 : 0) +
      (atkScript?.mid === 'burst' ? -2 : atkScript?.mid === 'contact' ? 3 : atkScript?.mid === 'rotate' ? 1.5 : 0);
    const executeAt = utilitySyncBuffTeam === attackingSide && autonomous ? Math.max(5.2, baseExecuteAt - 0.8) : atkStyle === 'eco' ? 2.9 + atkCall!.commandDelay :
      atkStyle === 'execute' ? Math.max(5, baseExecuteAt - 2.5) :
        atkStyle === 'quiet' ? baseExecuteAt + 1.25 : baseExecuteAt;

    // =========================================================================
    // 1. Determine Macro Tactical Phase (DEFAULT -> EXECUTE -> POST_PLANT / RETAKE -> SAVE / CLUTCH)
    // =========================================================================
    const isClutch =
      (attackers.length === 1 && defenders.length >= 1) ||
      (defenders.length === 1 && attackers.length >= 1);

    // Once per round, re-read the site after a genuine failed approach. Never
    // read live opponent positions unless a carrier is actually able to see them.
    if ((autonomous || directed) && atkCall && !atkCall.rotated && !this.midRotate && !spikePlanted &&
        phaseTimeRemainingSec >= 25 && attackers.length >= 3 && defenders.length > 1 && map.sites.length > 1 &&
        this.plan.executeStartSec !== null && roundTimeSec >= this.plan.executeStartSec + 0.65 &&
        roundTimeSec >= this.rotateSampleAt && !this.plantingPlayerId && !this.droppedSpikePosition) {
      this.rotateSampleAt = roundTimeSec + 0.22;
      const from = this.plan.targetSite;
      const target = getSiteZone(map, from);
      const carrier = attackers.find(a=>a.hasSpike);
      const known = this.plan.knownEnemiesByTeam[attackingSide];
      const approach = findSiteApproachNode(map, from, true);
      const fallback = findSiteApproachNode(map, from, false);
      const fresh = atkCall.freshIntelSec;
      let pressure=0;
      for (const info of known.values()) if (roundTimeSec-info.lastSeenRoundSec < fresh &&
          defenders.some(d=>d.playerId===info.playerId) && distance(info.position,target.center)<190) pressure++;
      const smoked = utilities.activeUtilities.filter(u=>u.ownerSide===defendingSide && u.remainingSec>1.4 &&
        (u.utilityType==='smoke' || u.utilityType==='wall') &&
        (distance(u.position,approach)<u.radius+58 || distance(u.position,target.center)<u.radius+65)).length;
      const losses = this.rotateLosses.filter(r=>r.side===attackingSide && roundTimeSec-r.at<5.5 &&
        r.at>=this.plan.executeStartSec!-3 &&
        (distance(r.point,target.center)<215 || distance(r.point,approach)<135)).length;
      const near = attackers.some(a=>distance(a.position,approach)<150 || distance(a.position,target.center)<215);
      const clearing = carrier && pointInPolygon(carrier.position,target.plantPolygon) && pressure===0 && losses===0 && smoked<2;
      const confidence = pressure>=3 || smoked>=2 || losses>=2 || (losses===1 && (pressure>=2 || smoked>0));
      const safe = carrier && carrier.hp>24 && !carrier.duelAgainst && !carrier.blindTimer &&
        !this.getAreaAimState(carrier.playerId,roundTimeSec) && !this.movements.get(carrier.playerId)?.evacuation;
      if (near && confidence && safe && !clearing) {
        this.rotateReadAt ??= roundTimeSec;
        const delay = 0.52 + atkCall.reactionDelay + Math.max(0,1.1-0.95*atkCall.read);
        if (roundTimeSec-this.rotateReadAt>=delay) {
          const contacts = [...known.values()].filter(i=>roundTimeSec-i.lastSeenRoundSec<fresh &&
            defenders.some(d=>d.playerId===i.playerId));
          // If pushed into the old entry, pull the pack through its lobby first
          // rather than pathfinding straight through the defenders' anchor.
          const depart = new Set(attackers.filter(a=>distance(a.position,approach)<115 &&
            distance(a.position,target.center)<distance(a.position,fallback)).map(a=>a.playerId));
          const pivotStart = depart.has(carrier.playerId) ? fallback : carrier.position;
          const choice = map.siteZones.filter(zone=>zone.site!==from).flatMap(zone=>{
            const staging=findSiteApproachNode(map,zone.site,false);
            const onto=contacts.filter(i=>distance(i.position,zone.center)<170).length;
            if(onto>=2) return [];
            const route=findPath(map,pivotStart,staging,{margin:1,snapToWalkable:true});
            if(route.length<2 && distance(staging,pivotStart)>24) return [];
            let travel=distance(carrier.position,pivotStart)+distance(staging,zone.plantPoint);
            for(let i=1;i<route.length;i++) travel+=distance(route[i-1]!,route[i]!);
            const eta=travel/(BASE_MOVE_SPEED*.89);
            // Unknown central sites on three-site maps are exposed to both
            // retake lanes; look for an outside execute unless a scout owns mid.
            if (map.sites.length===3 && zone.site===map.sites[1] &&
                !attackers.some(a=>a!==carrier && distance(a.position,zone.center)<112 && !a.duelAgainst)) return [];
            if(eta>16 || eta+7>=phaseTimeRemainingSec) return [];
            return [{to:zone.site,staging,score:eta + 7*onto -
              (zone.site===this.plan.secondarySite ? 1.1 : 0)}];
          }).sort((a,b)=>a.score-b.score)[0];
          if (choice) {
            const {to,staging}=choice;
            const guard = attackers.length===5 && phaseTimeRemainingSec>=37 && pressure>=3
              ? attackers.find(a=>a!==carrier && this.plan.attackerRoles.get(a.playerId)==='LURK' &&
                !a.duelAgainst && distance(a.position,fallback)<95) : undefined;
            const reason = pressure>=3 ? '重防' : smoked>=2 ? '烟墙堵点' : '受阻掉人';
            this.midRotate = {from,to,at:roundTimeSec,reason,route:staging,depart,
              ...(guard ? {guard:guard.playerId,hold:{...guard.position}} : {})};
            this.plan.targetSite = to;
            this.plan.secondarySite = from;
            this.plan.fakeStartSec = null;
            atkCall.rotated = true;
            this.adjustment = 'pivot';
            this.split = undefined;
            control = this.control = undefined;
            this.resetUntil = 0;
            this.plan.executeStartSec = roundTimeSec;
            this.plan.executeSmokesThrown = false;
            this.plan.executeFlashThrown = false;
            this.plan.executeEntryLaunched = false;
            this.plan.executeTradeLaunched = false;
            output.commentaryMessages.push({
              text: atkCall.stats.iglPlayer!.handle+' 呼叫 · 临场转点 '+from+' → '+to+' 区 · '+
                reason+(guard?' · 留一人短暂断后':''),
              category:'TACTIC',importance:'highlight',
            });
          }
          this.rotateReadAt = undefined;
        }
      } else this.rotateReadAt = undefined;
    }
    const committed = autonomous && !spikePlanted ? this.midRotate : undefined;
    if (committed && !committed.released) {
      const carrier=attackers.find(p=>p.hasSpike);
      const ready=carrier && distance(carrier.position,committed.route)<72 &&
        attackers.some(p=>p!==carrier && distance(p.position,committed.route)<125);
      if (ready || roundTimeSec-committed.at>=8 || phaseTimeRemainingSec<15) {
        committed.released=true;
        this.plan.executeStartSec=roundTimeSec;
      }
    }
    const rotate = committed && !committed.released ? committed : undefined;

    if (!spikePlanted) {
      const atkTactic = this.plan.teamTactics[attackingSide];
      // Untimed observations from the original API are already delivered reports.
      // Live kills carry their actual tick so the caller's reaction delay is paid once.
      const firstAge = this.firstSeenAt === undefined ? undefined : roundTimeSec - this.firstSeenAt;
      const readFirst = this.firstBlood && !!atkCall && autonomous && !this.adjustment &&
        (firstAge === undefined || (firstAge >= atkCall.reactionDelay && firstAge < 3)) &&
        roundTimeSec < executeAt + 1.4 && phaseTimeRemainingSec > 24 &&
        attackers.length >= 3 && !this.droppedSpikePosition && !this.plantingPlayerId && !this.plan.executeEntryLaunched;
      if (readFirst && this.firstBlood?.side !== attackingSide && attackers.length < defenders.length) {
        this.adjustment = 'reset';
        this.resetUntil = roundTimeSec + 1.5;
        this.plan.fakeStartSec = null;
        this.plan.executeStartSec = null;
        this.split = undefined;
        if (control) control.regroup = undefined;
        output.commentaryMessages.push({
          text: atkCall!.stats.iglPlayer!.handle + ' 呼叫 · ' + CALL_LABELS.reset,
          category: 'TACTIC', importance: 'highlight',
        });
      }
      if ((atkTactic === 'FAKE_ROTATE' || (fakeCall && this.adjustment !== 'reset')) && this.plan.fakeStartSec !== null) {
        const fakeElapsed = roundTimeSec - this.plan.fakeStartSec;
        if (!this.decoyPlayerId || !attackers.some(a => a.playerId === this.decoyPlayerId && !a.hasSpike)) {
          const decoyCand =
            attackers.find(p => !p.hasSpike && !redirected(p) && this.plan.attackerRoles.get(p.playerId) === 'LURK') ??
            attackers.find(p => !p.hasSpike && !redirected(p) && this.plan.attackerRoles.get(p.playerId) === 'SUPPORT' && AGENTS_BY_ID[p.agentId]?.role !== 'Controller') ??
            attackers.find(p => !p.hasSpike && !redirected(p) && this.plan.attackerRoles.get(p.playerId) !== 'ENTRY');
          this.decoyPlayerId = decoyCand?.playerId;
        }
        if (!this.plan.fakeUtilityThrown && fakeElapsed >= 0.3) {
          this.plan.fakeUtilityThrown = true;
          const [spot] = utilities.selectSmokePositions(map, 'Attack', this.plan.secondarySite, 1);
          const smoker = spot && castSmoke(spot, undefined, `假打诱敌烟 · ${spot.nameZh}`);
          output.commentaryMessages.push({
            text: `进攻方在 ${this.plan.secondarySite} 区佯攻${smoker ? '交烟' : ''}吸引轮转，主力伺机转点 ${this.plan.targetSite}！`,
            category: 'TACTIC',
            importance: 'highlight',
          });
        }
        if (fakeElapsed >= 1.25 && !this.decoyFlash) {
          this.decoyFlash = true;
          this.shots.set(this.plan.secondarySite, roundTimeSec);
          const scout = attackers.find(p => p.playerId === this.decoyPlayerId && utilities.flashSlot(p)) ??
            attackers.find(p => !p.hasSpike && !redirected(p) && AGENTS_BY_ID[p.agentId]?.role === 'Initiator');
          const slot = scout && utilities.flashSlot(scout);
          if (slot && scout && (scout.utilityCharges?.[slot] ?? 0) > 1)
            utilities.queueAbilityCast({ caster: scout, slot, targetPos: getSiteZone(map,this.plan.secondarySite).center,
              delaySec: .15, label: '佯攻掩护闪' });
        }
        if (fakeElapsed >= 1.9 && fakeElapsed < 2.1) {
          this.shots.set(this.plan.secondarySite, roundTimeSec);
        }
        if (fakeElapsed >= 3.2 && this.plan.executeStartSec === null) {
          this.plan.executeStartSec = roundTimeSec;
          this.currentTacticalPhase = 'EXECUTE';
          output.commentaryMessages.push({
            text: `假打完成！进攻方全速转点向 ${this.plan.targetSite} 区发起正式爆弹！`,
            category: 'TACTIC',
            importance: 'highlight',
          });
        }
      }

      // Check if attackers should transition DEFAULT -> EXECUTE
      if (this.plan.executeStartSec === null) {
        const intelZone = getSiteZone(map, this.plan.targetSite);
        const freshFor = atkCall && autonomous ? atkCall.freshIntelSec : 8;
        let confirmedOnTarget = 0;
        for (const info of this.plan.knownEnemiesByTeam[attackingSide].values()) {
          if (roundTimeSec - info.lastSeenRoundSec < freshFor && distance(info.position, intelZone.center) < 190 &&
              (!atkCall || defenders.some(p => p.playerId === info.playerId))) confirmedOnTarget++;
        }

        // Pro IGL rotate if defenders stack target site during Default (unless coach explicitly locked a site)
        const coachLockedSite =
          atkTactic === 'EXECUTE_A' ||
          atkTactic === 'EXECUTE_B' ||
          atkTactic === 'EXECUTE_C';
        const rotate = directed && atkCall && !atkCall.rotated && phaseTimeRemainingSec > 27
          ? confirmedOnTarget >= 3 || (attackers.length <= 3 && attackers.length < defenders.length && confirmedOnTarget >= 2)
          : atkCall && autonomous
          ? confirmedOnTarget >= 3 && map.sites.length > 1 && phaseTimeRemainingSec > 27 &&
            (atkScript?.mid === 'rotate' ? !atkCall.rotated : atkCall.shouldRotate(confirmedOnTarget, executeAt - roundTimeSec))
          : autonomous && confirmedOnTarget >= 3 && roundTimeSec < executeAt - 2;
        const openingPick = this.firstBlood?.side === attackingSide ? this.firstBlood.origin : undefined;
        const picked = !!readFirst && !!openingPick && attackers.length > defenders.length;
        if (rotate && atkCall && (autonomous || directed)) {
          const prev = this.plan.targetSite;
          const next = weakSide(map, defenders, this.plan.knownEnemiesByTeam[attackingSide],
            roundTimeSec, this.plan.secondarySite, undefined, prev, freshFor);
          this.plan.targetSite = next;
          this.plan.secondarySite = prev;
          this.plan.fakeStartSec = null;
          atkCall.rotated = true;
          this.adjustment = 'pivot';
          if (control) control.regroup = { at: roundTimeSec, reason: CALL_LABELS.pivot + ' · ' + next + ' 区' };
          output.commentaryMessages.push({
            text: atkCall.stats.iglPlayer!.handle + ' 呼叫 · 确认 ' + prev + ' 区 3 人以上，避开重防，转点 ' + next + ' 区',
            category: 'TACTIC', importance: 'highlight',
          });
        } else if (picked && !control?.regroup) {
          this.adjustment = 'pick';
          const prev = this.plan.targetSite;
          if (control) {
            const next = weakSide(map, defenders, this.plan.knownEnemiesByTeam[attackingSide],
              roundTimeSec, prev, openingPick, undefined, freshFor);
            this.plan.targetSite = next;
            if (next !== prev) this.plan.secondarySite = prev;
            control.regroup = { at: roundTimeSec, reason: CALL_LABELS.pick + ' · ' + next + ' 区' };
          } else {
            this.plan.fakeStartSec = null;
            this.plan.executeStartSec = roundTimeSec;
          }
          output.commentaryMessages.push({
            text: atkCall!.stats.iglPlayer!.handle + ' 呼叫 · 拿下首杀，' +
              (prev === this.plan.targetSite ? '集结' : '转点') + '提速 ' + this.plan.targetSite + ' 区',
            category: 'TACTIC', importance: 'highlight',
          });
        } else if (!atkCall && control && !control.regroup && (rotate || openingPick)) {
          const prev = this.plan.targetSite;
          const next = weakSide(map, defenders, this.plan.knownEnemiesByTeam[attackingSide],
            roundTimeSec, rotate ? this.plan.secondarySite : prev, openingPick);
          if (next !== prev) {
            this.plan.targetSite = next;
            this.plan.secondarySite = prev;
          }
          const reason = (rotate ? '避开重防' : '拿下首杀') +
            (prev === next ? '，集结提速 ' : '，转点提速 ') + next + ' 区';
          control.regroup = { at: roundTimeSec, reason };
          output.commentaryMessages.push({ text: reason, category: 'TACTIC', importance: 'highlight' });
        } else if (!control && !coachLockedSite && rotate) {
          if (atkCall) atkCall.rotated = true;
          const prev = this.plan.targetSite;
          this.plan.targetSite = this.plan.secondarySite;
          this.plan.secondarySite = prev;
          output.commentaryMessages.push({
            text: `侦测到 ${prev} 区重兵把守，进攻方果断转点进攻 ${this.plan.targetSite} 区！`,
            category: 'TACTIC',
            importance: 'highlight',
          });
        }

        const gate = findSiteApproachNode(map, this.plan.targetSite, true);
        const staged = readyForExecute(attackers, gate, intelZone.center, roundTimeSec);
        const shouldExecute = (!directed || staged) &&
          atkTactic !== 'FAKE_ROTATE' && (!fakeCall || this.plan.fakeStartSec === null) &&
          atkTactic !== 'SAVE' && this.plan.executeStartSec === null && (!autonomous || roundTimeSec >= this.resetUntil) &&
          (directed || roundTimeSec >= executeAt ||
            (control?.regroup && roundTimeSec - control.regroup.at >= 1.5 - 0.3 * (atkCall?.sync ?? 0)) ||
            phaseTimeRemainingSec <= 42 ||
            (attackers.length >= 3 && defenders.length <= 3 && roundTimeSec >= 6));

        if (shouldExecute) {
          this.plan.executeStartSec = roundTimeSec;
          this.currentTacticalPhase = 'EXECUTE';
          output.commentaryMessages.push({
            text: `Default 控图结束，进攻方集结发起 ${this.plan.targetSite} 区战术爆弹！`,
            category: 'TACTIC',
            importance: 'highlight',
          });
        } else if (this.plan.executeStartSec === null) {
          this.currentTacticalPhase = atkTactic === 'SAVE' ? 'SAVE' : 'DEFAULT';
        }
      } else {
        this.currentTacticalPhase = 'EXECUTE';
      }
    } else {
      this.currentTacticalPhase = isClutch ? 'CLUTCH' : 'POST_PLANT';
    }

    // Resolve all movement and utility goals against the new site on the very same tick.
    const activeTargetSite = spikeSite ?? this.plan.targetSite;
    const siteZone = getSiteZone(map, activeTargetSite);
    const approachLobby = findSiteApproachNode(map, activeTargetSite, false);
    const approachChoke = findSiteApproachNode(map, activeTargetSite, true);
    const executeOrder = this.plan.teamTactics[attackingSide];
    const fromBarrier = directed && this.plan.executeStartSec === null;
    const canSplit = !rotate && !this.rush && !spikePlanted && (fromBarrier || this.plan.executeStartSec !== null) && freeRoutes && atkStyle !== 'eco' &&
      executeOrder !== 'SAVE' && !this.droppedSpikePosition && phaseTimeRemainingSec > 15 && attackers.length >= 3;
    if (canSplit && !this.split && attackers.length >= 4 && !this.plan.executeEntryLaunched) {
      let previous: RoundHistoryEntry | undefined;
      for (let i = this.recentAttacks.length - 1; i >= 0; i--) {
        const row = this.recentAttacks[i]!;
        if (row.attackSite === activeTargetSite && row.splitMainCount) { previous = row; break; }
      }
      const wingHeavy = this.plan.splitThroughMid || atkStyle === 'split' || (previous ? previous.splitMainCount === 3 :
        atkCall?.style === 'patient' || (atkCall?.style !== 'tempo' && this.plan.roundNumber % 2 === 0));
      this.split = planSplit(map, activeTargetSite, attackers, this.plan.attackerRoles, wingHeavy, BASE_MOVE_SPEED, fromBarrier);
      if (this.split) {
        this.plan.splitMainCount = this.split.main;
        output.commentaryMessages.push({ text: this.split.label, category: 'TACTIC', importance: 'normal' });
      }
    }
    const splitPlan = this.split?.site === activeTargetSite ? this.split : undefined;
    const assault = canSplit ? splitPlan : undefined;
    if (atkCall) {
      if (spikePlanted) atkCall.message = activeTargetSite + ' 区交叉站位，守住包点';
      else if (rotate) atkCall.message = '临场转点 · '+rotate.from+' → '+rotate.to+' 区';
      else if (control?.regroup && roundTimeSec - control.regroup.at < 3) atkCall.message = control.regroup.reason;
      else if (splitPlan?.mode === 'recover') atkCall.message = splitPlan.objectiveContact
        ? '包区已有接触，沿现有角度补枪 · ' + activeTargetSite + ' 区'
        : '另一路未同步，沿可用角度跟进 · ' + activeTargetSite + ' 区';
      else if (assault) atkCall.message = assault.label;
      else if (this.plan.executeStartSec !== null) atkCall.message = '同步爆弹，跟进补枪 · ' + activeTargetSite + ' 区';
      else if (this.adjustment === 'reset' && roundTimeSec < this.resetUntil) atkCall.message = CALL_LABELS.reset;
      else if (atkCall.rotated) atkCall.message = '避开重防，转点 ' + activeTargetSite + ' 区';
      else if (atkStyle && atkStyle !== 'spread') atkCall.message = CALL_LABELS[atkStyle] + ' · ' + activeTargetSite + ' 区';
      else if (control) atkCall.message = control.shape + ' 默认控图，分线探查前点';
    }
    if (defCall && spikePlanted) defCall.message = (defStyle === 'retake' ? '烟闪起手，集合回防 ' : '集合回防 ') + activeTargetSite + ' 区';
    else if (defCall && defStyle && defStyle !== 'cover') defCall.message = CALL_LABELS[defStyle] + ' · ' + this.strategyDefense!.site + ' 区';
    else if (defCall?.style === 'tempo' && roundTimeSec >= 4) defCall.message = '收回前点，交叉补防';

    if (atkCall && atkScript && (spikePlanted || (!atkCall.rotated && this.adjustment !== 'reset'))) {
      const choice = spikePlanted ? atkScript.post : this.plan.executeStartSec !== null ? atkScript.mid : atkScript.opening;
      if (choice !== 'auto') {
        const label = spikePlanted ? postChoices[atkScript.post] :
          this.plan.executeStartSec !== null ? midChoices[atkScript.mid] : openingChoices[atkScript.opening];
        atkCall.message = '剧本 · ' + label + ' · ' + activeTargetSite + ' 区';
      }
    }
    if (defCall && defScript) {
      const choice = spikePlanted ? defScript.post : this.plan.executeStartSec !== null ? defScript.mid : defScript.opening;
      if (choice !== 'auto') {
        const label = spikePlanted ? defPost[defScript.post] :
          this.plan.executeStartSec !== null ? defMid[defScript.mid] : defOpening[defScript.opening];
        defCall.message = '剧本 · ' + label + (spikePlanted ? ' · ' + activeTargetSite + ' 区' : '');
      }
    }

    // Check SAVE conditions —— 关键局/残局禁止主动保枪，唯一例外：物理时间绝不够下包/拆包
    const keyRound = this.isKeyRoundPlan();
    const minDefTimeNeeded = this.defuse.neededSec;
    let minDefDistance = 0;
    if (spikePosition && defenders.length > 0) {
      let closest = Infinity;
      for (const def of defenders) closest = Math.min(closest, distance(def.position, spikePosition));
      minDefDistance = Math.max(0, closest - DEFUSE_RADIUS);
    }
    // Every consumer that uses the estimate is either a key round or a clutch
    // (including the 1v4+ save case).
    const spikeCarrierAlive = !spikePlanted && (keyRound || isClutch) ? attackers.find(p => p.hasSpike) : undefined;
    const canPlantPhysically =
      !!spikeCarrierAlive &&
      phaseTimeRemainingSec >=
        PLANT_DURATION_SEC +
          distance(spikeCarrierAlive.position, siteZone.plantPoint) / BASE_MOVE_SPEED;
    const canDefusePhysically =
      spikePlanted &&
      spikePosition !== null &&
      defenders.length > 0 &&
      spikeTimerSec >= minDefTimeNeeded + minDefDistance / BASE_MOVE_SPEED;
    const saveAttack = !spikePlanted && phaseTimeRemainingSec < 38 && desperateSave(attackers.length,defenders.length,keyRound);
    const saveDefense = spikePlanted && desperateSave(defenders.length,attackers.length,keyRound);
    const shouldKeep = (p: LivePlayerState) => {
      if (!HIGH_VALUE_WEAPONS.has(p.weaponId)) return false;
      if (!this.saveRoll.has(p.playerId)) {
        const roll = createSeededRng(JSON.stringify([this.callSeed,this.plan.roundNumber,p.teamSide,'save']))();
        this.saveRoll.set(p.playerId,roll < (p.weaponId === 'operator' ? .8 : .67));
      }
      return this.saveRoll.get(p.playerId);
    };
    const attackerSaveBanned = !saveAttack && (keyRound || isClutch) && canPlantPhysically;
    const defenderSaveBanned = !saveDefense && (keyRound || isClutch) && canDefusePhysically;

    const defenderSavingCondition =
      spikePlanted &&
      spikePosition !== null &&
      !canDefusePhysically &&
      ((defenders.length === 1 && attackers.length >= 3) ||
        spikeTimerSec < minDefTimeNeeded + minDefDistance / BASE_MOVE_SPEED - 0.8 + (defCall?.saveMargin ?? 0));

    const attackerSavingCondition =
      !spikePlanted &&
      attackers.length === 1 &&
      defenders.length >= 4 &&
      phaseTimeRemainingSec < 16 + (atkCall?.saveMargin ?? 0) &&
      !canPlantPhysically;

    // =========================================================================
    // 2. Utility Choreography (Default Recon, Sentinel Traps, Synced Execute)
    // =========================================================================
    if (!this.plan.sentinelTrapsPlaced && roundTimeSec >= 1.2) {
      this.plan.sentinelTrapsPlaced = true;
      for (const p of attackers) {
        if (p.microCommand === 'LURK' || this.plan.attackerRoles.get(p.playerId) === 'LURK' ||
            AGENTS_BY_ID[p.agentId]?.role !== 'Sentinel' || redirected(p)) continue;
        const slot = AGENTS_BY_ID[p.agentId]?.abilities.find(a => a.slot !== 'X' && a.utilityType === 'trap' &&
          utilities.canCastAbility(p,a.slot))?.slot;
        if (slot && utilities.queueAbilityCast({caster:p,slot,targetPos:p.position,label:'后路警戒'})) {
          this.flank = {at:{...p.position},until:0};
          break;
        }
      }
      if (params.hotDefense && this.strategyDefense) {
        const scout = defenders.find(d=>utilities.flashSlot(d) && !redirected(d));
        if (scout) utilities.queueAbilityCast({caster:scout,slot:utilities.flashSlot(scout)!,
          targetPos:findSiteApproachNode(map,this.strategyDefense.site,true),label:'热点前压反清'});
      }
      for (const def of defenders) {
        if (AGENTS_BY_ID[def.agentId]?.role !== 'Sentinel' || def.agentId === 'sage') continue;
        const assigned = defAutonomous && roundTimeSec >= PISTOL_ECO_STACK_COMMIT_SEC && this.pistolStack?.posts.has(def.playerId) ? this.pistolStack.site :
          this.plan.defenderAssignedSites.get(def.playerId) ?? 'A';
        const siteToTrap: SiteId = assigned === 'Mid' ? map.sites[0]! : assigned;
        const trapPos = findSiteApproachNode(map, siteToTrap, true);
        utilities.queueAbilityCast({
          caster: def,
          // 尚勃勒 Q 是猎头子弹（武器）非陷阱，防守陷阱改用 C 贵宾限行，避免白耗子弹
          slot: isChamberAgent(def.agentId) ? 'C' : 'Q',
          targetPos: trapPos,
          delaySec: 0.25,
          label: '防线陷阱部署',
        });
      }
    }

    if (!this.plan.earlyReconThrown && roundTimeSec >= OPENING_SCOUT_SEC) {
      this.plan.earlyReconThrown = true;
      if (!spikePlanted && this.plan.executeStartSec === null &&
          this.plan.teamTactics[attackingSide] === 'AGGRO_INFO') {
        const [mid] = utilities.selectSmokePositions(map, 'Attack', 'Mid', 1);
        if (mid) castSmoke(mid);
      }
      const reconCaster =
        attackers.find((p) => p.agentId === 'sova' || p.agentId === 'fade') ??
        attackers.find((p) => AGENTS_BY_ID[p.agentId]?.role === 'Initiator');
      const reconSlot = reconCaster?.agentId === 'tejo' ? 'C' : 'E';
      if (atkStyle !== 'quiet' && reconCaster && ((reconCaster.utilityCharges?.[reconSlot] ?? 0)>1 ||
          utilities.flashSlot(reconCaster)) && AGENTS_BY_ID[reconCaster.agentId]?.abilities
          .some(a => a.slot === reconSlot && a.utilityType !== 'flash') && utilities.canCastAbility(reconCaster, reconSlot)) {
        const midNode = map.navNodes.find((n) => n.zone === 'Mid');
        const scanPos = midNode?.position ?? approachChoke;
        utilities.queueAbilityCast({
          caster: reconCaster,
          slot: reconSlot,
          targetPos: scanPos,
          delaySec: 0.35,
          label: '开局侦察搜点',
        });
        output.commentaryMessages.push({
          text: `${reconCaster.handle} 交出早期侦察技能探测防线分布`,
          category: 'UTILITY',
          importance: 'normal',
        });
      }
    }

    const atkEdge = Math.max(
      -0.22,
      Math.min(
        0.25,
        ((this.plan.attackingMastery - 80) * 0.6 +
          (this.plan.attackingStyleRating - 82) * 0.4 +
          (map.attackWinBias - 0.5) * 18) /
          100,
      ),
    );
    const syncSpeed = utilitySyncBuffTeam === attackingSide ? 0.1 : 0;
    const flashDelay = Math.max(0.35, EXECUTE.flash - syncSpeed);
    const response = .12 * (1 - (atkCall?.sync ?? 0));
    const entryDelay = EXECUTE.entry - syncSpeed + response;
    const tradeDelay = EXECUTE.trade - syncSpeed + response * 2;
    const atkPaceMult = (this.plan.paceMultiplierBySide[attackingSide] ?? 1.0) * (params.fakeWeak ? 1.06 : 1.0);
    const atkExecSpeedBoost = atkPaceMult;
    const defRetakeSpeedBoost =
      (retakeDisciplineBuffTeam === defendingSide ? 1.12 : 1.0) *
      (spikePlanted ? POST_PLANT_CALIBRATION.retakeMoveSpeedMult / 1.12 : 1.0);

    const knownAtTarget: KnownEnemyInfo[] = [];
    for (const k of this.plan.knownEnemiesByTeam[defendingSide].values()) {
      if (roundTimeSec - k.lastSeenRoundSec < 7 && distance(k.position, siteZone.center) < 260) knownAtTarget.push(k);
    }

    if (!rotate && !spikePlanted && this.plan.executeStartSec !== null) {
      if (this.beatStart === undefined && (attackers.length === 1 ||
          readyForExecute(attackers,approachChoke,siteZone.center,roundTimeSec) ||
          attackers.some(a => distance(a.position,siteZone.center)<55 || pointInPolygon(a.position,siteZone.plantPolygon))))
        this.beatStart = this.plan.executeStartSec === roundTimeSec || roundTimeSec < 7
          ? this.plan.executeStartSec : roundTimeSec;
      const execElapsed = this.beatStart === undefined ? -1 : roundTimeSec - this.beatStart;
      const attackerNearSite = attackers.some(
        (a) => distance(a.position, siteZone.center) < 250,
      );

      const contact = assault && !this.plan.executeEntryLaunched
        ? splitContact(assault, roundTimeSec, execElapsed, (p, order) => {
          const move = this.movements.get(p.playerId);
          const interrupted = !move || !!move.evacuation || !!this.getAreaAimState(p.playerId, roundTimeSec) ||
            (p.blindTimer ?? 0) > 0.35 || (this.withdrawUntil.get(p.playerId) ?? 0) > roundTimeSec ||
            this.isPlayerBusyWithSpike(p.playerId);
          let remaining: number | undefined = order.passed ? Infinity : undefined;
          if (!order.passed && move && distance(move.rawGoal, order.gate) < 2) {
            const next = move.waypoints[move.waypointIndex];
            remaining = next ? distance(p.position, next) : Infinity;
            for (let i = move.waypointIndex + 1; i < move.waypoints.length; i++) {
              remaining += distance(move.waypoints[i - 1]!, move.waypoints[i]!);
            }
          }
          const slow = (p.blindTimer ?? 0) > 0 || (p.utilitySlow ?? 0) > 0 ? 0.55 : 1;
          const speed = BASE_MOVE_SPEED * atkExecSpeedBoost * slow *
            getTraitMoveSpeedMultiplier(this.rosterCacheById[p.playerId], p.weaponId, false);
          return { distance: remaining, speed, interrupted };
        }) : undefined;
      // A scout already standing in the legal plant area has made contact.
      // The others can follow on actual available angles rather than wait for
      // a second route to stage, but this must not be reported as a dual entry.
      // An exposed scout can need support even while dodging. This is not
      // gate readiness: their own movement still disperses, and cannot open two lanes.
      const objectiveScout = contact && attackers.find(p => pointInPolygon(p.position, siteZone.plantPolygon));
      if (assault && objectiveScout && nearbyHazards(objectiveScout, map, utilities)
        .some(hazard => distance(objectiveScout.position, hazard.center) < hazard.radius)) {
        assault.recentObjectiveContact = { actor: objectiveScout, at: roundTimeSec };
      }
      const lastObjectiveContact = assault?.recentObjectiveContact;
      // The first entrant can briefly dodge outside the site while the cover
      // utility resolves. Their contact still warrants support, not a two-lane call.
      const objectiveContact = !!contact && (!!objectiveScout || !!lastObjectiveContact?.actor.alive &&
        distance(lastObjectiveContact.actor.position, siteZone.plantPoint) <= 115 &&
        roundTimeSec - lastObjectiveContact.at <= 2);
      // If a staged lane can relieve a wing already fighting at the objective,
      // do not wait until the carrier dies. Use the team's recent real report
      // and clear local sight rather than guessing enemy positions.
      const wingContact = !!contact?.lanes.some(l => l.readyId) &&
        Array.from(this.plan.knownEnemiesByTeam[attackingSide].values()).some(k =>
          roundTimeSec - k.lastSeenRoundSec < 0.6 && pointInPolygon(k.position, siteZone.boundsPolygon) &&
          attackers.some(p => !(p.blindTimer ?? 0) && distance(p.position, k.position) <= 215 &&
            checkLineOfSight(map, p.position, k.position, utilities.activeUtilities) === 'clear'));
      const releaseMode: 'two-lane' | 'recover' | undefined = contact?.mode === 'two-lane' ? 'two-lane' :
        objectiveContact || wingContact ? 'recover' : contact?.mode;

      // Coach calls and restored execute plans retain the established opening
      // smokes. Use the two real arrivals to time the subsequent flash/entry.
      if (!this.plan.executeSmokeAttempted && execElapsed >= 0 && roundTimeSec >= this.execSmokeRetryAt) {
        this.plan.executeSmokeAttempted = true;
        const split = this.splitThroughMid(map, attackingSide, tacticalMarkers);
        const spots = utilities.selectSmokePositions(map, 'Attack', this.plan.targetSite, 2,
          split ? 'split' : 'standard');
        const thrown: string[] = [];
        for (const spot of spots) {
          const smoker = castSmoke(spot);
          if (!smoker) continue;
          if (spot.targetSite === this.plan.targetSite) this.plan.executeSmokesThrown = true;
          if (splitPlan) {
            const cast = utilities.pendingCasts.at(-1)!;
            splitPlan.smokeReady = Math.max(splitPlan.smokeReady, roundTimeSec + cast.remainingDelaySec + dt);
          }
          thrown.push(`${smoker.handle} · ${spot.nameZh}`);
        }
        if (!thrown.length && execElapsed < 1.5 && attackers.some(a =>
            AGENTS_BY_ID[a.agentId]?.abilities.some(ab => ab.utilityType === 'smoke' && utilities.canCastAbility(a, ab.slot)))) {
          this.plan.executeSmokeAttempted = false;
          this.execSmokeRetryAt = roundTimeSec + 0.3;
        }
        if (thrown.length) {
          output.commentaryMessages.push({
            text: `进攻方封烟：${thrown.join(' + ')}`,
            category: 'UTILITY',
            importance: 'highlight',
          });
        }
      }

      // Initiator Flash & KAY/O Suppress: time to choke arrival or fallback delay
      if (
        !this.plan.executeFlashThrown &&
        execElapsed >= flashDelay
      ) {
        this.plan.executeFlashThrown = true;
        const scoutSlot = (p: LivePlayerState) => AGENTS_BY_ID[p.agentId]?.abilities.find(a =>
          a.slot !== 'X' && a.utilityType === 'recon' && utilities.canCastAbility(p, a.slot))?.slot;
        const flasher =
          attackers.find(p => this.plan.attackerRoles.get(p.playerId) === 'INITIATOR' && utilities.flashSlot(p)) ??
          attackers.find(p => !redirected(p) && utilities.flashSlot(p)) ??
          attackers.find(p => !redirected(p) && scoutSlot(p));
        if (flasher) {
          const flashSlot = utilities.flashSlot(flasher);
          // If KAY/O, throw ZERO/point knife first to silence Sentinel traps & Killjoy Lockdown
          if (flasher.agentId === 'kayo' && utilities.canCastAbility(flasher, 'E')) {
            utilities.queueAbilityCast({
              caster: flasher,
              slot: 'E',
              targetPos: siteZone.center,
              delaySec: 0.2,
              label: '零点/侦察沉默飞刀',
            });
            output.commentaryMessages.push({
              text: `${flasher.handle} 投出零点侦察刀覆盖 ${this.plan.targetSite} 包点沉默防守技能！`,
              category: 'UTILITY',
              importance: 'highlight',
            });
          }
          const slot = flashSlot ?? scoutSlot(flasher);
          // Both may be called on the same tick when there is immediate
          // contact. Preserve actual landing order, without discarding a valid flash.
          const flight = Math.max(0.2, (splitPlan?.smokeReady ?? 0) - roundTimeSec + dt);
          if (slot && utilities.queueAbilityCast({
            caster: flasher,
            slot,
            targetPos: Array.from(this.plan.knownEnemiesByTeam[attackingSide].values()).find(k =>
              roundTimeSec - k.lastSeenRoundSec < 2 && distance(k.position,siteZone.center)<130)?.position ??
              map.postPlantSpots.find(s => s.site === activeTargetSite)?.position ?? siteZone.center,
            delaySec: flight,
            label: flashSlot ? '进点爆弹闪光' : '进点侦察',
          })) {
            // Cover settles on a fixed tick. Wait for the cast to resolve before the first step.
            if (splitPlan) splitPlan.coverReady = roundTimeSec + utilities.pendingCasts.at(-1)!.remainingDelaySec + dt;
            output.commentaryMessages.push({
              text: flasher.handle + (this.plan.executeSmokesThrown ? ' 紧随烟雾' : ' ') +
                '交出同步' + (flashSlot ? '闪光' : '侦察') + '掩护突破！',
              category: 'UTILITY',
              importance: 'normal',
            });
          }
        }
        // Any team KAY/O (even if role flex) throws suppress if available
        const kayo = attackers.find(
          (p) => p.agentId === 'kayo' && p.playerId !== flasher?.playerId,
        );
        if (kayo && utilities.canCastAbility(kayo, 'E')) {
          utilities.queueAbilityCast({
            caster: kayo,
            slot: 'E',
            targetPos: siteZone.center,
            delaySec: 0.2,
            label: '零点/侦察沉默飞刀',
          });
        }
      }

      // Entry Duelist pops mobility and bursts in
      if (
        !this.plan.executeEntryLaunched &&
        execElapsed >= entryDelay &&
        (!splitPlan || (this.plan.executeFlashThrown &&
          roundTimeSec >= Math.max(splitPlan.coverReady, splitPlan.smokeReady))) &&
        (assault ? releaseMode !== undefined : attackerNearSite || execElapsed >= 1.5)
      ) {
        this.plan.executeEntryLaunched = true;
        if (splitPlan) {
          splitPlan.release = roundTimeSec;
          splitPlan.mode = releaseMode ?? 'recover';
          splitPlan.objectiveContact = objectiveContact && splitPlan.mode === 'recover';
          output.commentaryMessages.push({
            text: splitPlan.mode === 'two-lane' ? activeTargetSite + ' 区两路到位，同步接敌' :
              splitPlan.objectiveContact ? activeTargetSite + ' 区已有队员进点，沿现有角度补枪' :
                wingContact ? activeTargetSite + ' 区侧翼已经交火，近翼补枪' :
                  activeTargetSite + ' 区另路未到位，先沿可用角度推进',
            category: 'TACTIC', importance: 'normal',
          });
        }
        const entry = attackers.find(
          (p) => this.plan.attackerRoles.get(p.playerId) === 'ENTRY',
        );
        if (entry) {
          const move = this.movements.get(entry.playerId);
          if (move && (entry.silencedTimer ?? 0) <= 0) {
            // A long dash is only safe with backup in position.
            const supported = attackers.some(p => p !== entry &&
              this.plan.attackerRoles.get(p.playerId) === 'SUPPORT' && distance(entry.position, p.position) <= EXECUTE.leash);
            move.speedBoostTimer = assault ? 0.2 : supported ? .85 : 0;
          }
          output.commentaryMessages.push({
            text: `${entry.handle} 开启突进率先撕开 ${this.plan.targetSite} 区防线！`,
            category: 'TACTIC',
            importance: 'highlight',
          });
        }
      }

      // Trade / Support follows tightly
      if (!this.plan.executeTradeLaunched && execElapsed >= tradeDelay &&
          (!splitPlan || roundTimeSec - splitPlan.release >= tradeDelay - entryDelay)) {
        this.plan.executeTradeLaunched = true;
      }

      // 只根据已报点的敌人或进攻方落在该包点的烟作出反应，不透视敌方站位。
      if (
        defStyle !== 'retake' && !this.plan.defenseCounterUtilThrown &&
        (knownAtTarget.length || (execElapsed >= (defScript?.mid === 'burst' ? 0.3 : 0.85) && this.plan.executeSmokesThrown))
      ) {
        this.plan.defenseCounterUtilThrown = true;
        const spots = utilities.selectSmokePositions(map, 'Defense', this.plan.targetSite);
        if (knownAtTarget.length && spots.length > 1) {
          const gap = (s: SmokeSpot) => Math.min(...knownAtTarget.map(k => distance(k.position, s.position)));
          spots.sort((a, b) => gap(a) - gap(b));
        }
        const stocked = defenders.find(d => AGENTS_BY_ID[d.agentId]?.abilities.some(a =>
          a.utilityType==='smoke' && (d.utilityCharges?.[a.slot] ?? 0) >= 2));
        // Save the last smoke for retake unless two contacts confirm the hit.
        if (stocked || knownAtTarget.length >= 2 || defenders.length === 1)
          for (const spot of spots) if (castSmoke(spot,stocked)) break;
      }
      if (defStyle !== 'retake' && !this.counterFlashUsed && execElapsed <= 8 && knownAtTarget.length) {
        // Only a recent report in this sector can trigger the response, not private enemy positions.
        const contact = knownAtTarget.find(k => roundTimeSec - k.lastSeenRoundSec < 0.6);
        if (contact) for (const caster of defenders) {
          if (redirected(caster) || caster.blindTimer || distance(caster.position, contact.position) > 195) continue;
          const slot = utilities.flashSlot(caster);
          if (slot && (caster.utilityCharges?.[slot] ?? 0) === 1 && distance(caster.position,contact.position)>105) continue;
          if (slot && utilities.queueAbilityCast({
            caster, slot, targetPos: contact.position, delaySec: 0.25, label: '防守反清闪',
          })) {
            this.counterFlashUsed = true;
            output.commentaryMessages.push({
              text: caster.handle + ' 根据报点交出反清闪！', category: 'UTILITY', importance: 'normal',
            });
            break;
          }
        }
      }
    }

    // Helper: pick closest clear-LOS visible enemy for counter-strafe duel pause
    const findClearDuelTarget = (
      actor: LivePlayerState,
      opponents: LivePlayerState[],
      maxRange = 320,
      openingDefense = false,
    ): Point2D | null => {
      if ((!openingDefense && roundTimeSec < 2.2) || (actor.blindTimer ?? 0) > 0) return null;
      let best: Point2D | null = null, bestDist = Infinity;
      for (const opp of opponents) {
        if (!opp.alive) continue;
        if (openingDefense && ((actor.duelAgainst && actor.duelAgainst !== opp.playerId) ||
            (opp.duelAgainst && opp.duelAgainst !== actor.playerId))) continue;
        const d = distance(actor.position, opp.position);
        if (d > maxRange || (best && d >= bestDist)) continue;
        if (
          checkLineOfSight(map, actor.position, opp.position, utilities.activeUtilities) ===
          'clear'
        ) {
          best = opp.position;
          bestDist = d;
        }
      }
      return best;
    };
    const whiteboardThreat = (actor: LivePlayerState, opponents: LivePlayerState[]) => {
      const weaponId = actor.disarmedSec ? actor.sidearmId ?? 'classic' : actor.weaponId;
      const meters = (armedUltimate(actor) ? ultFor(actor.agentId)?.rangeMeters : WEAPONS_BY_ID[weaponId]?.effectiveRangeMeters) ?? 0;
      return findClearDuelTarget(actor, opponents, Math.max(320, meters / MAP_UNITS_TO_METERS), true);
    };

    // =========================================================================
    // 3. Attacker Behavior (Default / Execute / Plant / Post-Plant / Save)
    // =========================================================================
    const ace = params.aceCandidateId ? aceSupportGroup(params.aceCandidateId, attackers, defenders) : undefined;
    if (ace && !this.aceAnnounced && canChoose(ace.lead)) {
      this.aceAnnounced = true;
      output.commentaryMessages.push({
        text: `${ACE_SUPPORT_START} · ${ace.lead.handle} 单回合四杀，队友准备拉开枪线支援！`,
        category: 'TACTIC', importance: 'highlight',
      });
    }
    if (ace && canChoose(ace.lead) && ace.lead.hp >= 55 && !ace.lead.blindTimer && !ace.lead.disarmedSec &&
        !ace.lead.damageRecoverySec && !this.isPlayerBusyWithSpike(ace.lead.playerId) &&
        (spikePlanted ? spikeTimerSec > 16 && !this.defuse.defuserId :
          phaseTimeRemainingSec > 15 && !this.droppedSpikePosition) &&
        distance(ace.lead.position, ace.opponent.position) <= holdRange(ace.lead, 210) &&
        checkLineOfSight(map, ace.lead.position, ace.opponent.position, utilities.activeUtilities) === 'clear') {
      if (!this.aceWindow) {
        const allies = ace.lead.teamSide === attackingSide ? attackers : defenders;
        this.aceWindow = { until: roundTimeSec + 1.25 };
        let flashed = false;
        for (const helper of allies) {
          if (!canChoose(helper) || !canYieldAceShot(helper, ace) || this.isPlayerBusyWithSpike(helper.playerId) ||
              this.movements.get(helper.playerId)?.evacuation) continue;
          if (!flashed && !ace.opponent.blindTimer && distance(helper.position, ace.opponent.position) <= 185 &&
              !utilities.pendingCasts.some(c => c.ownerPlayerId === helper.playerId) &&
              checkLineOfSight(map, helper.position, ace.opponent.position, utilities.activeUtilities) === 'clear') {
            const slot = utilities.flashSlot(helper);
            if (slot && utilities.queueAbilityCast({
              caster: helper, slot, targetPos: ace.opponent.position, delaySec: 0.24, label: ACE_SUPPORT_FLASH,
            })) {
              this.nextPersonalCast.set(helper.playerId, roundTimeSec + 1);
              flashed = true;
              continue;
            }
          }
          if (!this.aceWindow.lane) {
            const goal = aceSupportLane(map, helper, ace, utilities.activeUtilities);
            if (goal) this.aceWindow.lane = { actor: helper, goal };
          }
        }
      }
      if (roundTimeSec <= this.aceWindow.until) output.aceFireSupport = ace;
    }
    this.stepPersonalUtility(params, attackers, defenders, defendingSide, siteZone, approachChoke, redirected, output);
    // Read the hazard queue after casts: opponents can react on the first visible warning tick.
    const areaActive = utilities.pendingCasts.some(c => c.utilityType === 'molly') ||
      utilities.activeUtilities.some(u => u.utilityType === 'molly');
    const dodge = (areaActive || this.evacuations > 0) ? (p: LivePlayerState, allies: LivePlayerState[], urgent: boolean) =>
      (areaActive || this.movements.get(p.playerId)?.evacuation) &&
      this.evadeArea(p, allies, utilities, map, dt, roundTimeSec,
        tacticalMarkers.some(m => (m.teamSide ?? 'A') === p.teamSide &&
          (m.targetPlayerId === 'TEAM' || m.targetPlayerId === p.playerId)), urgent, canChoose(p) ? output : undefined) : undefined;
    const moveAceSupport = output.aceFireSupport && ((p: LivePlayerState) => {
      const support = output.aceFireSupport, lane = this.aceWindow?.lane;
      if (!support || lane?.actor !== p || !canChoose(p) || !canYieldAceShot(p, support) ||
          this.isPlayerBusyWithSpike(p.playerId) ||
          checkLineOfSight(map, p.position, lane.goal, utilities.activeUtilities) === 'wall') return false;
      const move = this.movements.get(p.playerId)!;
      const watch = support.opponent.position;
      move.goal = move.rawGoal = lane.goal;
      move.watchTarget = watch;
      move.waypoints = [lane.goal];
      move.waypointIndex = distance(p.position, lane.goal) < 1.8 ? 1 : 0;
      move.speedMultiplier = 0.94;
      move.repathCooldownSec = 0;
      p.aiState = 'TRADE';
      p.intentLabel = ACE_SUPPORT_LANE;
      p.facingRad = Math.atan2(watch.y - p.position.y, watch.x - p.position.x);
      this.advancePlayerMovement(dt, map, p, true);
      move.waypoints.length = 0;
      return true;
    });
    // A live reset / regroup takes precedence over a short personal side step.
    const regrouping = roundTimeSec < this.resetUntil || (!!control?.regroup && this.plan.executeStartSec === null);
    const packRoute = regrouping || (this.plan.executeStartSec === null && (fakeCall || atkStyle === 'eco' || atkStyle === 'quiet'));
    // Reuse query objects across the actors in this tick; the micro layer only reads them synchronously.
    let detourQuery: DetourInput | undefined, paceQuery: PaceInput | undefined;
    let detourEnemies: LivePlayerState[];
    const detour = (p: LivePlayerState, allies: LivePlayerState[], enemies: LivePlayerState[]) => {
      if (spikePlanted || phaseTimeRemainingSec < 15 || p.hasSpike || !canChoose(p) ||
          this.isPlayerBusyWithSpike(p.playerId) || (p.teamSide === attackingSide &&
            (regrouping || this.droppedSpikePosition || assault?.orders.has(p.playerId)))) return false;
      const query = detourQuery ??= { actor: p, allies, now: roundTimeSec, map, util: utilities,
        drops: params.droppedWeapons, inDuel: () => !!findClearDuelTarget(detourQuery!.actor, detourEnemies) };
      query.actor = p;
      query.allies = allies;
      query.tier = params.buyTier?.[p.teamSide];
      detourEnemies = enemies;
      const action = this.micro.detour(query);
      if (!action) return false;
      const move = this.movements.get(p.playerId)!;
      move.goal = move.rawGoal = move.watchTarget = action.goal;
      move.waypoints = [action.goal];
      move.waypointIndex = 0;
      move.repathCooldownSec = 0;
      move.speedMultiplier = 1;
      p.intentLabel = action.label;
      p.aiState = action.trade ? 'TRADE' : 'DEFAULT';
      this.advancePlayerMovement(dt, map, p);
      // Re-route from the real end of the detour, even after a manual takeover.
      move.waypoints.length = 0;
      this.micro.report(output, p, action.scene, action.label);
      return true;
    };
    const advance = (p: LivePlayerState, allies: LivePlayerState[], opponents: number, target: Point2D | null,
      rotating = false) => {
      const move = this.movements.get(p.playerId)!;
      const urgent = p.aiState !== 'SAVE' && p.teamSide === attackingSide && !spikePlanted &&
        phaseTimeRemainingSec <= STUCK_PLANT_SEC;
      const objective = urgent ? p.hasSpike ? siteZone.plantPoint : this.droppedSpikePosition ?? siteZone.center : move.goal;
      const kind = p.aiState === 'SAVE' ? 'save' : urgent ? 'late' : spikePlanted ? 'post' : 'default';
      const stabilized = (move.breakout || move.motionWatch.stuck) && !target && move.speedMultiplier > 0 &&
        canChoose(p) && !this.isPlayerBusyWithSpike(p.playerId) &&
        this.breakMovementLoop(map, p, utilities, roundTimeSec, objective, kind,
          urgent ? p.hasSpike ? '确认路径，赶赴包点下包' : '单向推进，清出下包路线' :
            p.aiState === 'SAVE' ? '稳住退路，撤退保枪' : spikePlanted ? '沿安全路径接近战术位置' : '确认通道，稳定推进',
          areaActive);
      if (!stabilized) move.breakout = undefined;
      const next = move.waypoints[move.waypointIndex];
      if (!stabilized && p.aiState !== 'SAVE' && !target && next && move.speedMultiplier > 0 && canChoose(p) &&
          !this.isPlayerBusyWithSpike(p.playerId) &&
          !spikePlanted && phaseTimeRemainingSec > 15 && !this.droppedSpikePosition &&
          !(p.teamSide === attackingSide && assault?.orders.has(p.playerId))) {
        const phase = this.sentinelLurkPhases.get(p.playerId);
        const flank = !packRoute && p.teamSide === attackingSide && this.plan.attackerRoles.get(p.playerId) === 'LURK' &&
          (phase === 'A_CONTROL' || (!phase && this.plan.executeStartSec === null));
        const pushingWithPack = p.teamSide === attackingSide && (packRoute ||
          (this.plan.executeStartSec !== null && !phase && (p.aiState === 'ENTRY' || p.aiState === 'EXECUTE' || p.aiState === 'TRADE')));
        const query = paceQuery ??= { actor: p, allies, opponents, now: roundTimeSec, map, util: utilities, next,
          flank, intercept: false, coordinating: false, opening: false };
        query.actor = p;
        query.allies = allies;
        query.opponents = opponents;
        query.next = next;
        query.flank = flank;
        query.intercept = !packRoute && phase === 'B_INTERCEPT';
        query.coordinating = rotating || pushingWithPack;
        query.opening = this.plan.executeStartSec === null && !this.firstBlood &&
          (p.teamSide === attackingSide ? !packRoute : defStyle !== 'ambush' && defStyle !== 'retake');
        const pace = this.micro.pace(query);
        if (pace) {
          move.speedMultiplier *= pace.factor;
          this.micro.report(output, p, pace.scene, pace.label);
        }
      }
      this.advancePlayerMovement(dt, map, p, false, target);
      if (stabilized && move.breakout) move.breakout.index = move.waypointIndex;
    };
    const pressureActive = this.withdrawUntil.size > 0 ||
      utilities.pendingCasts.some(c => c.utilityType === 'blast') ||
      players.some(p => p.agentId === 'neon' && armedUltimate(p));
    const routes = staticRoutes(map);
    const midNode = routes.mid;
    const atkTeamTactic = this.plan.teamTactics[attackingSide];
    const delayPostPlant = spikePlanted && (atkScript?.post === 'cross' ||
      ((!atkScript || atkScript.post === 'auto') && attackers.length < defenders.length));
    const retreatToCover = delayPostPlant && (atkScript?.post === 'cross' || attackers.length <= 2);
    const setup = !control && autonomous && this.plan.executeStartSec === null
      ? routes.setups[activeTargetSite] : undefined;
    const entry = attackers.find(p => this.plan.attackerRoles.get(p.playerId) === 'ENTRY');
    const trader = attackers.find(p => this.plan.attackerRoles.get(p.playerId) === 'SUPPORT');
    // Only known map lanes; the script never gets hidden player coordinates. Keep a guard at the objective.
    const guardFlank = spikePlanted && attackers.length >= 2 && atkScript?.post === 'flank'
      ? attackers.find(p => this.plan.attackerRoles.get(p.playerId) === 'LURK') ?? attackers.at(-1) : undefined;
    const flankRetake = spikePlanted && defenders.length >= 2 && defScript?.post === 'flank'
      ? defenders.find(p => p !== point && defScript.duties[p.playerId] === 'lurk') ?? defenders.find(p => p !== point)
      : undefined;

    const resolveRefragPosition = (actor: LivePlayerState, allies: LivePlayerState[], objective: Point2D): Point2D | null => {
      const candidates = allies.filter(
        (al) =>
          al.alive &&
          al.playerId !== actor.playerId &&
          al.microCommand !== 'REFRAG' &&
          al.microCommand !== 'LURK' &&
          al.microCommand !== 'FALL_BACK' &&
          al.microCommand !== 'HOLD_ANGLE' &&
          this.plan.attackerRoles.get(al.playerId) !== 'LURK',
      );
      if (candidates.length === 0) return null;
      candidates.sort((a, b) => {
        const aEntry = a.aiState === 'ENTRY' || a.microCommand === 'AGGRESSIVE_PEEK' ? -90 : 0;
        const bEntry = b.aiState === 'ENTRY' || b.microCommand === 'AGGRESSIVE_PEEK' ? -90 : 0;
        return (distance(a.position, objective) + aEntry) - (distance(b.position, objective) + bEntry);
      });
      const id = this.followers.get(actor.playerId);
      const leader = id ? candidates.find(p => p.playerId === id) : candidates[0];
      if (!leader || leader.microCommand === 'FALL_BACK' || leader.holdingAngle ||
          distance(leader.position,objective) < 120 || distance(leader.position,actor.position) > 240) return null;
      this.followers.set(actor.playerId,leader.playerId);
      const dx = leader.position.x - objective.x;
      const dy = leader.position.y - objective.y;
      const len = Math.max(1, Math.hypot(dx, dy));
      const trailRaw = {
        x: leader.position.x + (dx / len) * 46,
        y: leader.position.y + (dy / len) * 46,
      };
      return isPointWalkable(map, trailRaw, 2)
        ? trailRaw
        : findNearestWalkablePoint(map, trailRaw, 2) ?? leader.position;
    };

    // 开局短暂锁站位与朝向；交火仍由对战系统结算，显式微操可提前接管。
    if (this.flank && !spikePlanted && !this.flank.id && roundTimeSec < 65) {
      const rear = this.flank.at;
      for (const intel of this.plan.knownEnemiesByTeam[attackingSide].values()) {
        if (roundTimeSec - intel.lastSeenRoundSec > .5 || distance(intel.position,rear)>110) continue;
        const guard = attackers.filter(a => !a.hasSpike && a.microCommand === 'AUTO' && !redirected(a))
          .sort((a,b) => distance(a.position,rear)-distance(b.position,rear))[0];
        if (guard) {
          this.flank.id = guard.playerId;
          this.flank.until = roundTimeSec + 3;
          output.commentaryMessages.push({text:'后路预警 · ' + guard.handle + ' 回头架枪',category:'TACTIC',importance:'highlight'});
        }
        break;
      }
    }
    const holdingOpening = (p: LivePlayerState) => {
      if (!params.openingOrders || roundTimeSec > OPENING_HOLD_SEC || p.microCommand !== 'AUTO' || redirected(p)) return false;
      const pose = params.openingOrders.find(o => o.playerId === p.playerId)?.pose;
      if (!pose || pose.lane) return false;
      p.holdingAngle = true;
      p.facingRad = pose.facingRad;
      p.intentLabel = '教练布置 · 开局架枪';
      return true;
    };

    const latePlant = phaseTimeRemainingSec <= LATE_PLANT_SEC;
    const paintedSite = this.whiteboardAttack &&
      (atkTeamTactic.startsWith('EXECUTE_') ? siteZone : this.whiteboardAttack.target);
    const plantThreat = (actor: LivePlayerState) => defenders.some(d => {
      if ((d.blindTimer ?? 0) > 0) return false;
      const gap = distance(d.position, actor.position);
      if (gap >= 112) return false;
      // A guard behind a solid wall or on the far side of a smoke cannot
      // cancel the channel. Same-smoke contact is already handled by sight.
      return checkLineOfSight(map, actor.position, d.position, utilities.activeUtilities) === 'clear';
    });
    const attackThreat = (actor: LivePlayerState, objective: Point2D) => defenders.some(d => {
      if ((d.blindTimer ?? 0) > 0) return false;
      const gap = distance(d.position, actor.position);
      return (gap < 112 || distance(d.position, objective) < 70) &&
        checkLineOfSight(map, actor.position, d.position, utilities.activeUtilities) === 'clear';
    });
    const dropped = !spikePlanted ? this.droppedSpikePosition : null;
    const nearestDrop = dropped && attackers.length ? attackers.reduce((a, b) =>
      distance(a.position, dropped) <= distance(b.position, dropped) ? a : b) : undefined;
    const dropMove = nearestDrop && this.movements.get(nearestDrop.playerId);
    const pickupBlocked = dropped && nearestDrop && ((distance(nearestDrop.position, dropped) <= SPIKE_PICKUP_RADIUS &&
      !canTouch(nearestDrop, dropped, SPIKE_PICKUP_RADIUS)) || (dropMove && distance(dropMove.rawGoal, dropped) < 2 &&
      dropMove.waypointIndex >= dropMove.waypoints.length));
    // Leave the ordinary carrier + cover pairing in place until the old route is actually blocked.
    const recover = dropped && nearestDrop && (latePlant || pickupBlocked || this.whiteboardPlayers.has(nearestDrop.playerId)) &&
      phaseTimeRemainingSec > PLANT_DURATION_SEC && atkTeamTactic !== 'SAVE'
      ? roundTimeSec < this.spikeRetry.recover ? this.spikeTrips.recover : this.planSpikeTrip('recover', map,
        attackers.filter(a => distance(a.position, dropped) <= 180 && !redirected(a) && !attackThreat(a, dropped)),
        [{ position: dropped }], SPIKE_PICKUP_RADIUS, roundTimeSec, phaseTimeRemainingSec - PLANT_DURATION_SEC, dt)
      : undefined;
    // A carrier already on a cleared site must not be sent back through an
    // old rotate, execute gate, or distant duel. Keep one immutable point.
    const carrier = !spikePlanted ? attackers.find(p => p.hasSpike) : undefined;
    const directThreatAt = (point: Point2D) => defenders.some(d =>
      distance(d.position, point) < 180 &&
      checkLineOfSight(map, point, d.position, utilities.activeUtilities) === 'clear');
    const zoneSafe = (zone: TacticalMapData['siteZones'][number], actor: LivePlayerState) =>
      !defenders.some(d => pointInPolygon(d.position, zone.plantPolygon)) &&
      !directThreatAt(actor.position) && !directThreatAt(zone.plantPoint);
    if (this.securePlant && (!carrier || carrier.playerId !== this.securePlant.carrierId ||
        redirected(carrier) || plantThreat(carrier) ||
        (!this.plantingPlayerId && directThreatAt(this.securePlant.point)))) {
      this.cancelPlant();
    }
    if (carrier && !this.securePlant && !redirected(carrier) && defenders.length &&
        !carrier.ledgeJump && phaseTimeRemainingSec + dt >= PLANT_DURATION_SEC - this.spikePlantProgress) {
      const zone = map.siteZones.find(z => pointInPolygon(carrier.position, z.plantPolygon) &&
        isPointWalkable(map, carrier.position, 1) && zoneSafe(z, carrier));
      const move = this.movements.get(carrier.playerId);
      const leaving = zone && move && distance(move.rawGoal, zone.plantPoint) > 100 &&
        distance(move.rawGoal, zone.plantPoint) > distance(carrier.position, zone.plantPoint) + 55;
      const priority = zone && (zone.site !== activeTargetSite ||
        this.plan.executeStartSec === null || !!rotate || !!leaving || phaseTimeRemainingSec <= 6);
      // Do not replace a normal, already-running correct-site channel. A
      // genuinely stale/alternate objective or the last possible window is
      // the intervention, not every routine plant.
      if (zone && priority && !this.plantingPlayerId && !move?.evacuation) {
        this.securePlant = { carrierId: carrier.playerId, site: zone.site,
          point: { ...carrier.position }, guards: new Map() };
        this.syncPositionsToCurrent([carrier]);
      }
    }
    const securedPlant = this.securePlant;
    const securedZone = securedPlant && getSiteZone(map, securedPlant.site);
    for (const atk of attackers) {
      if (atk.ledgeJump && this.advanceLedgeJump(dt, atk)) continue;
      if (securedPlant && securedZone && !spikePlanted) {
        if (dodge?.(atk, attackers, atk.hasSpike && phaseTimeRemainingSec <= PLANT_DURATION_SEC + .85)) {
          if (atk.playerId === securedPlant.carrierId) this.cancelPlant();
          continue;
        }
        const hasBoard = this.whiteboardPlayers.has(atk.playerId);
        if (atk.playerId === securedPlant.carrierId) {
          if (hasBoard) this.releaseWhiteboard(atk, utilities);
          if (distance(atk.position, securedPlant.point) <= 7 &&
              pointInPolygon(atk.position, securedZone.plantPolygon)) {
            if (!this.plantingPlayerId) this.syncPositionsToCurrent([atk]);
            securedPlant.point = { ...atk.position };
            this.advancePlant(atk, securedZone.site, securedPlant.point, map, dt, output);
          } else {
            atk.aiState = 'EXECUTE';
            atk.intentLabel = '安全下包 · 前往掩体落点';
            this.setGoal(map, atk, securedPlant.point, securedZone.center, SPIKE_RUN_SPEED);
            this.advancePlayerMovement(dt, map, atk);
          }
          continue;
        }
        // Cover the near retake lanes. Do not send the entire group hunting
        // deeper while the carrier has no gun; retain explicit coach orders.
        if (!redirected(atk) && !hasBoard) {
          let guard = securedPlant.guards.get(atk.playerId);
          if (!guard) {
            const local = map.postPlantSpots.filter(s => s.site === securedZone.site &&
              distance(s.position, securedPlant.point) <= 125 && isPointWalkable(map, s.position, 2) &&
              !Array.from(securedPlant.guards.values()).some(g => distance(g.position, s.position) < 24));
            const choices = local.sort((a,b)=>distance(atk.position,a.position)-distance(atk.position,b.position));
            const best = choices[0];
            guard = distance(atk.position,securedPlant.point) <= 125
              ? {position:{...atk.position},watchPoint:best?.watchPoint ?? securedZone.center}
              : best ?? {position:securedZone.plantPoint,watchPoint:securedZone.center};
            securedPlant.guards.set(atk.playerId,guard);
            this.syncPositionsToCurrent([atk]);
          }
          atk.aiState = 'TRADE';
          atk.intentLabel = '掩护下包 · 架住回防口';
          this.setGoal(map, atk, guard.position, guard.watchPoint, distance(atk.position,guard.position)<2?0:.94);
          this.advancePlayerMovement(dt, map, atk, false, findClearDuelTarget(atk,defenders,160));
          continue;
        }
      }
      const hasWhiteboard = hasPaintedOrders && this.whiteboardPlayers.has(atk.playerId);
      if (openingOrders && !hasWhiteboard && holdingOpening(atk)) continue;
      if (dodge?.(atk, attackers, atk.hasSpike && phaseTimeRemainingSec <= PLANT_DURATION_SEC + 0.85)) continue;
      // 从就近入口集结，避免隔着目标点绕到另一侧。
      const lane = siteZone.attackApproaches?.reduce((a, b) =>
        distance(atk.position, a.lobby) <= distance(atk.position, b.lobby) ? a : b,
      );
      const entryChoke = lane?.choke ?? approachChoke;
      const role = this.plan.attackerRoles.get(atk.playerId) ?? 'SUPPORT';
      if ((pressureActive || this.movements.get(atk.playerId)?.pressureCommitment) &&
        this.evadePressure(atk, defenders, utilities, map, dt, roundTimeSec,
        !redirected(atk) && !atk.hasSpike && phaseTimeRemainingSec > 8, output)) continue;
      if (rotate && !this.plantingPlayerId && !this.droppedSpikePosition) {
        const back = findSiteApproachNode(map,rotate.from,false);
        if (distance(atk.position,back)<34) rotate.depart.delete(atk.playerId);
        const guard = rotate.guard===atk.playerId && roundTimeSec-rotate.at<2.2;
        const stage = rotate.depart.has(atk.playerId) ? back : rotate.route;
        if (guard || distance(atk.position,rotate.route)>62 || rotate.depart.has(atk.playerId)) {
          atk.aiState = 'EXECUTE';
          atk.intentLabel = guard ? '原点架枪断后' : '随包转点 · '+rotate.to+' 区';
          this.setGoal(map,atk,guard?rotate.hold!:stage,guard?getSiteZone(map,rotate.from).center:siteZone.center,guard?0:1.10);
          this.advancePlayerMovement(dt,map,atk,false,findClearDuelTarget(atk,defenders,125));
          continue;
        }
      }
      const ordered = !redirected(atk) && !tacticalMarkers.some(m =>
        m.targetPlayerId === 'TEAM' && (m.teamSide ?? 'A') === attackingSide);
      if (!spikePlanted && atk.hasSpike && ordered) {
        const plantAnchor = this.whiteboardPlantPoint;
        const paintedZone = plantAnchor && this.plantingSite ? getSiteZone(map, this.plantingSite) : paintedSite;
        // A legal, safe whiteboard landing beats distant duels and all remaining waypoints.
        if (paintedZone && (!this.plantingPlayerId || plantAnchor) &&
            phaseTimeRemainingSec + dt >= PLANT_DURATION_SEC - this.spikePlantProgress &&
            pointInPolygon(atk.position, paintedZone.plantPolygon) &&
            (plantAnchor ? distance(atk.position, plantAnchor) < 0.01 : isPointWalkable(map, atk.position, 1)) &&
            !plantThreat(atk)) {
          if (!plantAnchor) {
            if (hasWhiteboard) this.releaseWhiteboard(atk, utilities);
            else this.syncPositionsToCurrent([atk]);
          }
          const position = this.whiteboardPlantPoint ??= { ...atk.position };
          this.advancePlant(atk, paintedZone.site, position, map, dt, output);
          continue;
        }
        if (plantAnchor) this.cancelPlant();
        // A normal, already staged execution keeps its existing plant and combat
        // timings. The priority path only takes over an actual stalled or late objective.
        const pinned = this.plantingPlayerId === atk.playerId && this.plantingSite &&
          (this.plantingSite !== activeTargetSite || this.plan.executeStartSec === null)
          ? getSiteZone(map, this.plantingSite) : undefined;
        if (pinned) {
          if (canTouch(atk, pinned.plantPoint, PLANT_RADIUS) && (latePlant || !plantThreat(atk))) {
            if (hasWhiteboard) this.releaseWhiteboard(atk, utilities);
            this.advancePlant(atk, pinned.site, pinned.plantPoint, map, dt, output);
            continue;
          }
          this.cancelPlant();
        }
        const movement = this.movements.get(atk.playerId);
        const timedRecovery = phaseTimeRemainingSec <= STUCK_PLANT_SEC &&
          (movement?.motionWatch.stuck || movement?.breakout?.kind === 'late') && !plantThreat(atk);
        const stalled = movement && distance(movement.rawGoal, siteZone.plantPoint) < 2 &&
          movement.waypointIndex >= movement.waypoints.length;
        const secured = !latePlant && stalled && this.plan.executeEntryLaunched &&
          distance(atk.position, siteZone.plantPoint) <= 70 && !attackThreat(atk, siteZone.plantPoint) &&
          attackers.some(a => a !== atk && pointInPolygon(a.position, siteZone.plantPolygon) &&
            !attackThreat(a, siteZone.plantPoint));
        if ((latePlant || secured || timedRecovery) && phaseTimeRemainingSec + dt >= PLANT_DURATION_SEC) {
          const ready = canTouch(atk, siteZone.plantPoint, PLANT_RADIUS) ? siteZone :
            latePlant || timedRecovery ? map.siteZones.find(s => canTouch(atk, s.plantPoint, PLANT_RADIUS)) : undefined;
          if (ready) {
            if (hasWhiteboard) this.releaseWhiteboard(atk, utilities);
            this.advancePlant(atk, ready.site, ready.plantPoint, map, dt, output);
            continue;
          }
          const targets = [{ position: siteZone.plantPoint, site: siteZone.site }];
          if ((latePlant || timedRecovery) && atkTeamTactic === 'DEFAULT') for (const s of map.siteZones) {
            if (s !== siteZone) targets.push({ position: s.plantPoint, site: s.site });
          }
          const trip = this.planSpikeTrip('plant', map, [atk], targets, PLANT_RADIUS,
            roundTimeSec, phaseTimeRemainingSec - PLANT_DURATION_SEC, dt);
          if (trip) {
            if (hasWhiteboard) this.releaseWhiteboard(atk, utilities);
            atk.aiState = 'EXECUTE';
            atk.intentLabel = `${timedRecovery ? '脱离往返 · 时间告急' : latePlant ? '时间告急' : '包点已清'} · 前往 ${trip.site} 点下包`;
            this.followSpikeTrip(trip, map, utilities, dt);
            continue;
          }
        }
      } else if (this.plantingPlayerId === atk.playerId && atk.hasSpike && !ordered) {
        this.cancelPlant();
      }
      if (dropped && ordered && recover?.actor === atk && !attackThreat(atk, dropped) &&
          (latePlant || pickupBlocked || hasWhiteboard)) {
        if (hasWhiteboard) this.releaseWhiteboard(atk, utilities);
        atk.aiState = 'EXECUTE';
        atk.intentLabel = '安全窗口 · 拾取掉落爆能器';
        if (nearestDrop === atk && !pickupBlocked) {
          this.setGoal(map, atk, dropped, siteZone.center, SPIKE_RUN_SPEED);
          this.advancePlayerMovement(dt, map, atk, false, findClearDuelTarget(atk, defenders));
        } else this.followSpikeTrip(recover, map, utilities, dt);
        continue;
      }
      if (hasWhiteboard && this.followWhiteboard(map, atk, utilities,
        whiteboardThreat(atk, defenders), dt, roundTimeSec, output)) continue;
      if (moveAceSupport?.(atk)) continue;

      // Check coach marker override (personal first, then team marker for player's side)
      const personalMarker = tacticalMarkers.find(
        (m) => m.targetPlayerId === atk.playerId && (m.teamSide ?? 'A') === atk.teamSide,
      );
      const teamMarker = tacticalMarkers.find(
        (m) => m.targetPlayerId === 'TEAM' && (m.teamSide ?? 'A') === atk.teamSide,
      );

      const keepAtk = !spikePlanted && attackers.length === 1 && defenders.length > 0 &&
        phaseTimeRemainingSec < PLANT_DURATION_SEC && !atk.hasSpike && HIGH_VALUE_WEAPONS.has(atk.weaponId) &&
        canChoose(atk) && (this.micro.style(atk)?.discipline ?? 0) >= 75;
      const atkSaveInstinct =
        hasTrait(this.rosterCacheById[atk.playerId], 'save_instinct') &&
        !spikePlanted &&
        attackers.length === 1 &&
        defenders.length >= 3 &&
        phaseTimeRemainingSec < 22 &&
        HIGH_VALUE_WEAPONS.has(atk.weaponId) &&
        !atk.hasSpike &&
        !attackerSaveBanned;

      if (
        (atkTeamTactic === 'SAVE' && !spikePlanted && !attackerSaveBanned) ||
        (attackerSavingCondition && HIGH_VALUE_WEAPONS.has(atk.weaponId) && !atk.hasSpike) ||
        (saveAttack && shouldKeep(atk)) || atkSaveInstinct || keepAtk
      ) {
        if (keepAtk) this.micro.report(output, atk, 'clutch', '时间不够下包，撤退保枪');
        if (atkCall) atkCall.message = '局势不利，保枪撤退';
        atk.aiState = 'SAVE';
        this.playerSaveFlags.add(atk.playerId);
        atk.intentLabel =
          atkTeamTactic === 'SAVE'
            ? '教练指令：全员保枪撤退'
            : atkSaveInstinct
              ? '[特质·保枪意识] 提前稳健退守保枪'
              : '劣势撤退保枪';
        this.setGoal(map, atk, map.attackerSpawn, siteZone.center, 1.04);
        advance(atk, attackers, defenders.length, null);
        continue;
      }

      // MicroCommand overrides（关键局/残局且时间足够下包时，后撤保枪被否决，落回常规打法）
      if (atk.microCommand === 'FALL_BACK' && !attackerSaveBanned) {
        atk.aiState = 'SAVE';
        atk.intentLabel = '教练微操：稳健后撤';
        this.setGoal(map, atk, map.attackerSpawn, siteZone.center, 1.0);
        this.advancePlayerMovement(dt, map, atk);
        continue;
      }
      if (atk.microCommand === 'HOLD_ANGLE') {
        const holdDest = personalMarker?.position ?? atk.position;
        atk.aiState = isClutch ? 'CLUTCH' : 'DEFAULT';
        atk.intentLabel = personalMarker
          ? '教练微操：前往标点稳健架枪'
          : '教练微操：稳健架枪';
        this.setGoal(map, atk, holdDest, siteZone.center, 0.96);
        const holdTarget = findClearDuelTarget(atk, defenders, 260);
        this.advancePlayerMovement(dt, map, atk, false, holdTarget);
        continue;
      }

      if (personalMarker && !this.isPlayerBusyWithSpike(atk.playerId)) {
        atk.aiState = this.plan.executeStartSec !== null ? 'EXECUTE' : 'DEFAULT';
        atk.intentLabel = '执行教练专属打标点';
        this.setGoal(map, atk, personalMarker.position, siteZone.center, 1.04 * atkPaceMult);
        const mkTarget = findClearDuelTarget(atk, defenders, 220);
        this.advancePlayerMovement(dt, map, atk, false, mkTarget);
        continue;
      }

      if (!spikePlanted) {
        if (detour(atk, attackers, defenders)) continue;
        // Recover dropped Spike first with 2 closest attackers so teammates clear & pick it up
        if (this.droppedSpikePosition && !attackers.some((a) => a.hasSpike)) {
          const sortedBySpike = [...attackers].sort(
            (a, b) =>
              distance(a.position, this.droppedSpikePosition!) -
              distance(b.position, this.droppedSpikePosition!),
          );
          if (
            sortedBySpike[0]?.playerId === atk.playerId ||
            sortedBySpike[1]?.playerId === atk.playerId
          ) {
            atk.aiState = 'EXECUTE';
            atk.intentLabel =
              sortedBySpike[0]?.playerId === atk.playerId
                ? '拾取掉落爆能器'
                : '协防掩护夺回爆能器';
            this.setGoal(map, atk, this.droppedSpikePosition, siteZone.center, 1.08);
            const combatTarget = findClearDuelTarget(atk, defenders);
            this.advancePlayerMovement(dt, map, atk, false, combatTarget);
            continue;
          }
        }

        if (this.flank?.id === atk.playerId && this.flank.until > roundTimeSec && !atk.hasSpike) {
          atk.aiState = 'FLANK_CLEAR';
          atk.intentLabel = '断后架枪';
          this.setGoal(map,atk,atk.position,this.flank.at,0);
          this.advancePlayerMovement(dt,map,atk,false,findClearDuelTarget(atk,defenders,240));
          continue;
        }
        // Explicit Single-Player Micro Overrides pre-plant
        if (atk.microCommand === 'LURK' && !atk.hasSpike) {
          const d = this.resolveSentinelLurk({
            map, lurker: atk, attackers, attackingSide, spikePlanted, spikeSite, spikePosition, spikeTimerSec, roundTimeSec,
          });
          atk.aiState = d.phase === 'A_CONTROL' ? 'DEFAULT' : 'EXECUTE';
          atk.intentLabel = `教练微操：${d.label}`;
          if (this.isSentinel(undefined, atk.agentId)) {
            this.trySentinelLurkTrap(utilities, atk, d.phase, d.goal);
          }
          this.setGoal(map, atk, d.goal, d.watch, d.speed);
          const lurkDuel = findClearDuelTarget(atk, defenders, 260);
          this.advancePlayerMovement(dt, map, atk, false, lurkDuel);
          continue;
        }
        if (atk.microCommand === 'REFRAG' && !atk.hasSpike && this.plan.executeStartSec === null) {
          const refragPos = resolveRefragPosition(atk, attackers, siteZone.center);
          if (refragPos) {
            atk.aiState = 'TRADE';
            atk.intentLabel = '教练微操：跟团 Refrag 补枪';
            this.setGoal(map, atk, refragPos, siteZone.center, 1.08 * atkExecSpeedBoost);
            const tradeDuel = findClearDuelTarget(atk, defenders, 210);
            this.advancePlayerMovement(dt, map, atk, false, tradeDuel);
            continue;
          }
        }
        if (atk.microCommand === 'AGGRESSIVE_PEEK' && this.plan.executeStartSec === null) {
          atk.aiState = 'ENTRY';
          atk.intentLabel = `教练微操：前压探点 (${activeTargetSite})`;
          this.setGoal(map, atk, entryChoke, siteZone.center, 1.12 * atkPaceMult);
          const peekDuel = findClearDuelTarget(atk, defenders, 240);
          this.advancePlayerMovement(dt, map, atk, false, peekDuel);
          continue;
        }

        if (teamMarker && role !== 'LURK') {
          atk.aiState = this.plan.executeStartSec !== null ? 'EXECUTE' : 'DEFAULT';
          atk.intentLabel = '响应全队打标集结';
          this.setGoal(map, atk, teamMarker.position, siteZone.center, 1.02 * atkPaceMult);
          const tmDuel = findClearDuelTarget(atk, defenders, 215);
          this.advancePlayerMovement(dt, map, atk, false, tmDuel);
          continue;
        }

        if (this.plan.executeStartSec === null) {
          // PHASE 1: DEFAULT 控图期 (keep Spike carrier safely with the execute pack!)
          atk.aiState = 'DEFAULT';
          const assignment = control?.orders.get(atk.playerId);
          if (params.calmAttack && attackers.length < defenders.length && attackers.length > 1) {
            atk.intentLabel = '稳住阵型 · 抱团补枪';
            this.setGoal(map,atk,approachLobby,siteZone.center,0.94);
          } else if (directed) {
            const order = assault?.orders.get(atk.playerId);
            const lurk = !this.rush && role === 'LURK' && !atk.hasSpike && this.isSentinel(role,atk.agentId)
              ? this.resolveSentinelLurk({map,lurker:atk,attackers,attackingSide,spikePlanted,spikeSite,spikePosition,spikeTimerSec,roundTimeSec}) : undefined;
            if (lurk && lurk.phase !== 'A_CONTROL') {
              atk.intentLabel = lurk.label;
              this.setGoal(map,atk,lurk.goal,lurk.watch,lurk.speed);
            } else {
              atk.intentLabel = (order?.lane ?? activeTargetSite) + (this.rush ? ' · 全速抢点' : ' · 集结等道具');
              const isController = !this.rush && AGENTS_BY_ID[atk.agentId]?.role === 'Controller';
              const dest = isController ? approachLobby : (order?.gate ?? approachChoke);
              const pace = order ? splitPace(atk,order,false,0) : this.rush ? 1.18 : isController ? 0.92 : 1.08;
              this.setGoal(map, atk, dest, siteZone.center, pace * atkPaceMult);
            }
          } else if (autonomous && roundTimeSec < this.resetUntil) {
            atk.intentLabel = '止损补枪线 · 回到安全前点架枪';
            this.setGoal(map, atk, assignment?.staging ?? approachLobby, assignment?.watch ?? siteZone.center, 0.88);
          } else if (atkScript?.opening === 'rush' || (atkScript?.opening === 'info' && role === 'ENTRY')) {
            atk.intentLabel = atkScript.opening === 'rush' ? '抢占前点 · ' + activeTargetSite + ' 区' : '试探前点收集信息';
            this.setGoal(map, atk, atk.hasSpike ? approachLobby : entryChoke, siteZone.center, role === 'ENTRY' ? 1.08 : 1);
          } else if (atkScript?.opening === 'mid' && !control && !atk.hasSpike && (role === 'ENTRY' || role === 'SUPPORT')) {
            const middle = midfieldControlPoint(map) ?? routes.setups[activeTargetSite]?.link;
            atk.intentLabel = middle?.zone === 'Mid' ? '优先控制中路' : '控制连接通道';
            this.setGoal(map, atk, middle?.position ?? approachLobby, siteZone.center, 1.02);
          } else if (atkStyle === 'eco') {
            atk.intentLabel = '经济局抱团 · 近距离补枪';
            this.setGoal(map, atk, entryChoke, siteZone.center, role === 'ENTRY' ? 1.08 : 1.02);
          } else if (control?.regroup) {
            atk.intentLabel = control.regroup.reason;
            this.setGoal(map, atk, entryChoke, siteZone.center, 1.1 * atkPaceMult);
          } else if (assignment && control) {
            atk.intentLabel = (atkStyle === 'quiet' ? '静步接触' : control.shape + ' 默认控图') + ' · ' + assignment.name;
            const lurk = role === 'LURK' && !atk.hasSpike && this.isSentinel(role, atk.agentId)
              ? this.resolveSentinelLurk({ map, lurker: atk, attackers, attackingSide, spikePlanted,
                spikeSite, spikePosition, spikeTimerSec, roundTimeSec }) : undefined;
            if (lurk && lurk.phase !== 'A_CONTROL') {
              atk.aiState = 'EXECUTE';
              atk.intentLabel = lurk.label;
              this.setGoal(map, atk, lurk.goal, lurk.watch, lurk.speed);
            } else {
              const stage = !this.plan.earlyReconThrown && assignment.staging
                ? assignment.staging : assignment.goal;
              // A sentinel screens the unguarded flank before joining a deep split.
              // Leading them onto Mid Top would expose the trap carrier to the
              // defender watching that very node, well before the execute call.
              const screen = assignment.stagedRoute && assignment.zone === 'Mid' ? lurk : undefined;
              const goal = screen?.goal ?? (lurk && !assignment.stagedRoute && assignment.zone !== 'Mid'
                ? findSiteApproachNode(map, assignment.zone, false) : stage);
              this.setGoal(map, atk, goal, screen?.watch ?? assignment.watch, atkStyle === 'quiet' ? 0.77 : lurk?.speed ?? 0.97 * atkPaceMult);
              if (lurk) {
                atk.intentLabel = screen ? control.shape + ' 默认控图 · ' + screen.label
                  : atk.intentLabel + ' · 单摸A静步控边';
                this.trySentinelLurkTrap(utilities, atk, lurk.phase, goal);
              }
            }
          } else if ((atkTeamTactic === 'FAKE_ROTATE' || fakeCall) && this.plan.fakeStartSec !== null && !atk.hasSpike && atk.playerId === this.decoyPlayerId) {
            const fakeSpot = findSiteApproachNode(map, this.plan.secondarySite, false);
            atk.intentLabel = `假打 ${this.plan.secondarySite} 区吸引回防`;
            this.setGoal(map, atk, fakeSpot, getSiteZone(map, this.plan.secondarySite).center, 1.06);
          } else if (atkTeamTactic === 'FAKE_ROTATE' || fakeCall) {
            atk.intentLabel = '静步贴近 ' + activeTargetSite + ' 区';
            this.setGoal(map, atk, approachChoke, siteZone.center, .98);
          } else if (atkTeamTactic === 'AGGRO_INFO') {
            atk.intentLabel = `全队前压抢信息 (${this.plan.targetSite})`;
            const aggroDest =
              role === 'SUPPORT' && midNode && !atk.hasSpike && !lane
                ? midNode.position
                : entryChoke;
            this.setGoal(map, atk, aggroDest, siteZone.center, 1.08 * atkPaceMult);
          } else if (
            (role === 'LURK' || atk.microCommand === 'LURK') &&
            !atk.hasSpike &&
            this.isSentinel(role, atk.agentId)
          ) {
            const d = this.resolveSentinelLurk({
              map, lurker: atk, attackers, attackingSide, spikePlanted, spikeSite, spikePosition, spikeTimerSec, roundTimeSec,
            });
            atk.aiState = d.phase === 'A_CONTROL' ? 'DEFAULT' : 'EXECUTE';
            atk.intentLabel = d.label;
            this.trySentinelLurkTrap(utilities, atk, d.phase, d.goal);
            this.setGoal(map, atk, d.goal, d.watch, d.speed);
          } else if ((role === 'LURK' || atk.microCommand === 'LURK') && !atk.hasSpike) {
            const lurkPos = findSiteApproachNode(map, this.plan.secondarySite, false);
            atk.intentLabel = `边路单摸牵制 (${this.plan.secondarySite})`;
            this.setGoal(map, atk, lurkPos, getSiteZone(map, this.plan.secondarySite).center, 0.9);
          } else if (setup) {
            const anchor = role === 'ENTRY' || role === 'SUPPORT' ? setup.main : setup.wing;
            atk.intentLabel = anchor.calloutZh + ' · 夹击预备';
            this.setGoal(map, atk, anchor.position, siteZone.center, 0.96 * atkPaceMult);
          } else if (role === 'SUPPORT' && !atk.hasSpike && midNode && !lane) {
            const midApproach = routes.firstMid?.position ?? midNode.position;
            atk.intentLabel = '中路默认控信息';
            this.setGoal(map, atk, midApproach, midNode.position, 0.92 * atkPaceMult);
          } else {
            atk.intentLabel = `${this.plan.targetSite} 外围集结推进`;
            this.setGoal(map, atk, lane?.lobby ?? approachLobby, siteZone.center, 0.96 * atkPaceMult);
          }
        } else {
          // PHASE 2: EXECUTE 爆弹期
          const execElapsed = roundTimeSec - this.plan.executeStartSec;
          if (atk.hasSpike) {
            if (distance(atk.position, siteZone.plantPoint) <= PLANT_RADIUS && (!plantThreat(atk) || latePlant)) {
              this.advancePlant(atk, activeTargetSite, siteZone.plantPoint, map, dt, output);
              continue;
            } else if (this.plantingPlayerId === atk.playerId) {
              this.cancelPlant();
            }
          }

          const order = assault?.orders.get(atk.playerId);
          // A real contact still releases the sentinel to intercept a rotation.
          // Free the next slot too: the detached player won't cross this gate.
          const lurk = role === 'LURK' && !atk.hasSpike && this.isSentinel(role, atk.agentId)
            ? this.resolveSentinelLurk({ map, lurker: atk, attackers, attackingSide, spikePlanted,
              spikeSite, spikePosition, spikeTimerSec, roundTimeSec }) : undefined;
          if (lurk && (!order || lurk.phase !== 'A_CONTROL')) {
            if (order) {
              order.passed = true;
              order.detached = true;
            }
            atk.aiState = lurk.phase === 'A_CONTROL' ? 'DEFAULT' : 'EXECUTE';
            atk.intentLabel = lurk.label;
            this.trySentinelLurkTrap(utilities, atk, lurk.phase, lurk.goal);
            this.setGoal(map, atk, lurk.goal, lurk.watch, lurk.speed);
          } else if (order && assault) {
            const elapsed = roundTimeSec - assault.release;
            order.detached = false;
            const following = order.ahead?.alive && !order.aheadOrder?.detached && !order.aheadOrder?.routeBlocked;
            const waiting = !this.plan.executeEntryLaunched || (following && elapsed < order.delay);
            const passed = order.passed;
            const pace = splitPace(atk, order, this.plan.executeEntryLaunched, elapsed);
            const goal = !order.passed ? order.gate : atk.hasSpike ? siteZone.plantPoint : order.finish;
            const move = this.movements.get(atk.playerId)!;
            // A gate transition must not leave the old default path active for its repath cooldown.
            if (passed !== order.passed || execElapsed < dt * 1.5) move.repathCooldownSec = 0;
            // A surviving player that fills an interrupted first slot moves
            // immediately, but isn't a trailer until there is a real lead.
            atk.aiState = waiting ? 'EXECUTE' : role === 'ENTRY' ? 'ENTRY' : following || (elapsed > .15 && (role === 'SUPPORT' || atk.hasSpike)) ? 'TRADE' : 'EXECUTE';
            atk.intentLabel = order.lane + ' · ' + (waiting ? '集结等道具' : role === 'ENTRY' ? '第一身位突破' :
              atk.hasSpike ? '跟进下包' : following ? '错层补枪' : order.ahead ? '补位推进' : '侧翼夹击');
            this.setGoal(map, atk, goal, siteZone.center, pace * atkExecSpeedBoost);
            // Check the next real route segment, not a straight line through a wall.
            // Starting inside is the evacuation branch above, not a wait order.
            const next = move.waypoints[move.waypointIndex];
            order.routeBlocked = !!(areaActive && next &&
              splitStepThreatened(atk, map, utilities, next, BASE_MOVE_SPEED * 0.25));
            if (order.routeBlocked) {
              move.speedMultiplier = 0;
              atk.intentLabel = order.lane + ' · 避开落点，错身等候';
            }
          } else if (role === 'ENTRY' || atk.microCommand === 'AGGRESSIVE_PEEK') {
            if (splitPlan ? this.plan.executeEntryLaunched : execElapsed >= entryDelay) {
              atk.aiState = 'ENTRY';
              atk.intentLabel = `执行 ${activeTargetSite} 区第一身位突破`;
              const goal = atk.hasSpike ? siteZone.plantPoint : siteZone.center;
              this.setGoal(
                map,
                atk,
                goal,
                map.defenderSpawn,
                (1.14 + Math.max(-0.04, atkEdge * 0.14)) * atkExecSpeedBoost,
              );
            } else {
              atk.aiState = 'EXECUTE';
              atk.intentLabel = `全速压向近点准备爆弹`;
              this.setGoal(map, atk, entryChoke, siteZone.center, 1.02 * atkExecSpeedBoost);
            }
          } else if (role === 'SUPPORT') {
            if (splitPlan ? this.plan.executeTradeLaunched : execElapsed >= tradeDelay) {
              atk.aiState = 'TRADE';
              atk.intentLabel = `紧随二号位跟进 Refrag 补枪`;
              const goal = atk.hasSpike ? siteZone.plantPoint : siteZone.center;
              this.setGoal(
                map,
                atk,
                goal,
                map.defenderSpawn,
                (1.08 + Math.max(-0.03, atkEdge * 0.12)) * atkExecSpeedBoost,
              );
            } else {
              atk.aiState = 'EXECUTE';
              atk.intentLabel = `集结抢点准备补枪`;
              this.setGoal(map, atk, entryChoke, siteZone.center, 1.0 * atkExecSpeedBoost);
            }
          } else if (role === 'LURK') {
            if (execElapsed >= 4.2 || defenders.length <= attackers.length) {
              atk.aiState = 'EXECUTE';
              atk.intentLabel = `自由人跟团补枪收割 (${activeTargetSite})`;
              const goal = atk.hasSpike ? siteZone.plantPoint : siteZone.center;
              this.setGoal(map, atk, goal, map.defenderSpawn, 1.02 * atkPaceMult);
            } else {
              atk.aiState = 'DEFAULT';
              atk.intentLabel = `侧翼断后防回防绕后`;
              const lurkTarget =
                midNode?.position ?? findSiteApproachNode(map, this.plan.secondarySite, false);
              this.setGoal(map, atk, lurkTarget, map.defenderSpawn, 0.9);
            }
          } else {
            // Controller / Initiator push onto site after tossing utility so 4-5 players take space
            if (execElapsed >= 1.5) {
              atk.aiState = 'EXECUTE';
              atk.intentLabel = atk.hasSpike
                ? `进点部署爆能器 (${activeTargetSite})`
                : `进点占位建立交叉火力`;
              const goal = atk.hasSpike ? siteZone.plantPoint : siteZone.center;
              this.setGoal(map, atk, goal, map.defenderSpawn, 1.04 * atkExecSpeedBoost);
            } else {
              atk.aiState = 'EXECUTE';
              atk.intentLabel = `推进近点交道具掩护`;
              this.setGoal(map, atk, entryChoke, siteZone.center, 0.98 * atkPaceMult);
            }
          }
        }
      } else {
        // PHASE 3: POST-PLANT 守包期
        atk.aiState = isClutch && attackers.length === 1 ? 'CLUTCH' : 'POST_PLANT';

        // A heard tap is an active objective. The last attacker must answer
        // it; personal angle-cutting cannot keep reassigning the route.
        const heardTap = spikePosition && atk.playerId === responder && this.defuse.heard(atk.playerId, roundTimeSec) &&
          (attackers.length === 1 || !objectiveCovered(utilities, atk, spikePosition));
        // Only the nearby responder waits half a beat; a distant guard or a late clock reacts at once.
        // No reading hidden defuse progress, and no extra time granted to the attackers.
        const delayPeek = spikePosition && heardTap && delayPostPlant && spikeTimerSec > 4.5 &&
          roundTimeSec - alert.reactAtSec < POST_PLANT_CALIBRATION.delayPeekSec &&
          distance(atk.position, spikePosition) <= 100;
        if (!heardTap && attackers.length === 1 &&
            this.cutCrossfire(atk, defenders, map, utilities, roundTimeSec, dt, canChoose(atk) ? output : undefined)) continue;
        if (spikePosition && heardTap && !delayPeek) {
          atk.intentLabel = '听到拆包声，拉出清包点！';
          this.setGoal(map, atk, spikePosition, spikePosition, 1.06);
        } else if (atk === guardFlank ||
            (atkScript?.post === 'hunt' && attackers.length >= 2 && atk === (entry ?? attackers[0]))) {
          const lane = atk === guardFlank ? routes.far[activeTargetSite] : routes.nearby[activeTargetSite][0];
          if (atk === guardFlank && this.offAngles.maySetUp(atk, true) && !alert.active && spikeTimerSec > minDefTimeNeeded + 10 &&
              !atk.duelAgainst && !armedUltimate(atk) && canChoose(atk) && lane &&
              this.holdOffAngle(map, atk, lane.entryPosition, lane.stagingPosition, roundTimeSec, dt, true)) continue;
          atk.intentLabel = atk === guardFlank ? '外围单摸 · 断回防' : '主动抓回防';
          this.setGoal(map, atk, lane?.entryPosition ?? approachChoke, lane?.stagingPosition ?? map.defenderSpawn,
            atk === guardFlank ? .88 : 1.06);
        } else if (
          !retreatToCover && (!atkScript || atkScript.post === 'auto') && role === 'LURK' &&
          this.isSentinel(role, atk.agentId) &&
          !atk.hasSpike
        ) {
          // 包后哨位单摸不回固定守包位：B 拦截回防路径 / C 深层绕后（由状态机按已知信息决定）
          const d = this.resolveSentinelLurk({
            map, lurker: atk, attackers, attackingSide, spikePlanted, spikeSite, spikePosition, spikeTimerSec, roundTimeSec,
          });
          if (attackers.length >= 2 && this.offAngles.maySetUp(atk, true) && !alert.active &&
              spikeTimerSec > minDefTimeNeeded + 10 && !atk.duelAgainst && !armedUltimate(atk) && canChoose(atk) &&
              hasTrait(this.rosterCacheById[atk.playerId], 'lurker') &&
              this.holdOffAngle(map, atk, d.goal, d.watch, roundTimeSec, dt, true)) continue;
          atk.intentLabel = d.label;
          this.setGoal(map, atk, d.goal, d.watch, d.speed);
        } else {
          let assigned = this.plan.postPlantAssignments.get(atk.playerId);
          if (!assigned) {
            assigned = chooseGuard(map, siteZone, spikePosition ?? siteZone.plantPoint, this.plan.postPlantAssignments);
            this.plan.postPlantAssignments.set(atk.playerId, assigned);
          }
          atk.intentLabel = delayPeek ? '听到拆包声 · 借掩体等半拍' :
            delayPostPlant ? '守包拖时间 · 借掩体交叉架枪' : `包后交叉架枪 (${activeTargetSite})`;
          const anchor = retreatToCover || armedUltimate(atk) ? assigned.position : weaponHold(map, atk, assigned, utilities.activeUtilities);
          const dry = smokeEdgeHold(map, atk, anchor, assigned.watchPoint, utilities.activeUtilities);
          this.setGoal(map, atk, dry, assigned.watchPoint, 0.96);
        }
      }

      const atkDuelRange = spikePlanted
        ? 250
        : this.plan.executeStartSec !== null
          ? role === 'ENTRY'
            ? 120
            : 160
          : 215;
      const atkCombatTarget =
        !spikePlanted &&
        atk.hasSpike &&
        distance(atk.position, siteZone.plantPoint) <= 68
          ? null
          : findClearDuelTarget(atk, defenders, atkStyle === 'eco' ? 105 : atkDuelRange);
      // With a partner alive, briefly hold up the front of the pair, not the whole team.
      // Never wait under fire, on a timed plant, or while following a coach's command.
      if (!assault && (autonomous || directed) && !spikePlanted && !atkCombatTarget && entry && trader &&
          (control || this.plan.executeStartSec !== null) && (atk === entry || atk === trader) &&
          !atk.hasSpike && phaseTimeRemainingSec > 15 && !this.droppedSpikePosition) {
        const move = this.movements.get(atk.playerId)!;
        const gap = distance(entry.position, trader.position);
        const following = distance(entry.position, move.goal) < distance(trader.position, move.goal);
        if (atk === trader && following && gap > 55) move.speedMultiplier *= 1.12;
        if (atk === trader && following && gap < 24) move.speedMultiplier *= 0.8;
        if (atk === entry && following && gap > EXECUTE.leash && trader.microCommand === 'AUTO') move.speedMultiplier *= .72;
      }
      if (atkStyle === 'quiet' && !control && this.plan.executeStartSec === null && !spikePlanted) {
        const move = this.movements.get(atk.playerId)!;
        move.speedMultiplier = Math.min(move.speedMultiplier, 0.77);
        atk.intentLabel = '静步接触 · ' + atk.intentLabel;
      }
      if (atkScript && !spikePlanted && !atkCombatTarget && !atk.hasSpike && !this.droppedSpikePosition &&
          !assault && phaseTimeRemainingSec > 15) {
        const duty = atkScript.duties[atk.playerId];
        const move = this.movements.get(atk.playerId)!;
        if (duty) move.speedMultiplier *= duty === 'entry' ? 1.06 : duty === 'lurk' ? .89 : .92;
        if (atkScript.mid === 'contact' && this.plan.executeStartSec !== null && !this.plan.executeEntryLaunched) {
          move.speedMultiplier = Math.min(move.speedMultiplier, .76);
        }
      }
      advance(atk, attackers, defenders.length, atkCombatTarget);
    }

    // =========================================================================
    // 4. Defender Behavior (Hold Site / Info Rotate / Retake Sync / Fake Defuse / Save)
    // =========================================================================
    if (defenderSavingCondition) {
      this.currentTacticalPhase = 'SAVE';
    } else if (spikePlanted) {
      this.currentTacticalPhase = isClutch ? 'CLUTCH' : 'RETAKE';
    }

    const execElapsedPrePlant =
      this.plan.executeStartSec !== null ? roundTimeSec - this.plan.executeStartSec : -1;
    // Only use observable site signals. Short-lived noises and fresh smokes can draw a rotate
    // before a full execute is confirmed. A probing pair keeps its lane on ambiguous contact.
    if (!spikePlanted && roundTimeSec >= this.checkedPressureAt) {
      this.checkedPressureAt = roundTimeSec + .16;
      let best = 1.9, focus: SiteId | undefined;
      for (const zone of map.siteZones) {
        let score = roundTimeSec - (this.shots.get(zone.site) ?? -10) < 2 ? 1 : 0;
        for (const k of this.plan.knownEnemiesByTeam[defendingSide].values())
          if (roundTimeSec - k.lastSeenRoundSec < 2 && distance(k.position,zone.center)<230) score += 1.2;
        for (const u of utilities.activeUtilities) if (u.ownerSide === attackingSide &&
            u.totalSec-u.remainingSec < 2.6 && distance(u.position,zone.center)<175 &&
            ['smoke','flash','recon'].includes(u.utilityType)) score += 2;
        if (score > best) { best = score; focus = zone.site; }
      }
      if (focus && focus === this.baitSite && this.bait.size && best >= 2.5) {
        this.baitUntil = Math.max(this.baitUntil, roundTimeSec + 4.8);
      } else if (focus && focus !== this.baitSite && (!this.baitSite || roundTimeSec >= this.baitUntil || best >= 3.5)) {
        this.baitSite = focus;
        this.baitUntil = roundTimeSec + 5.8;
        this.bait.clear();
        const probe = defStyle === 'probe' || defTeamTactic === 'AGGRO_INFO';
        const count = probe && best < 3.5 ? 0 : best >= 2.8 || defStyle === 'stack' ? 2 : 1;
        const goal = getSiteZone(map,focus).center;
        const helpers = defenders.filter(d => d.microCommand === 'AUTO' && this.plan.defenderAssignedSites.get(d.playerId) !== focus)
          .sort((a,b) => distance(a.position,goal)-distance(b.position,goal));
        for (const d of helpers.slice(0,count)) this.bait.add(d.playerId);
        if (focus === this.plan.secondarySite && this.plan.fakeUtilityThrown && this.bait.size) {
          this.plan.baited = this.bait.size;
          output.commentaryMessages.push({text: '假打 ' + focus + ' 拉走 ' + this.bait.size + ' 名防守，主力切入 ' + activeTargetSite,category:'TACTIC',importance:'highlight'});
        }
      }
    }
    const hasIntel = knownAtTarget.length >= 1 ||
      (this.plan.executeSmokesThrown && execElapsedPrePlant > 0.8);
    const shouldDefendersRotatePrePlant = !spikePlanted && (defScript?.mid === 'rotate' ? hasIntel :
      defCall ? defCall.defend(activeTargetSite, hasIntel && (defScript?.mid !== 'contact' ||
        knownAtTarget.length >= 2 || execElapsedPrePlant > 2), roundTimeSec) : hasIntel);

    const stack = defAutonomous && !spikePlanted && roundTimeSec >= PISTOL_ECO_STACK_COMMIT_SEC && roundTimeSec <= 18 &&
      (!shouldDefendersRotatePrePlant || this.pistolStack?.site === activeTargetSite) ? this.pistolStack : undefined;
    const defPaceMult = this.plan.paceMultiplierBySide[defendingSide] ?? 1.0;
    const probeSite = defStyle === 'probe' ? this.strategyDefense?.site : undefined;
    let probeFirst: LivePlayerState | undefined, probeSecond: LivePlayerState | undefined;
    if (probeSite && roundTimeSec > 1 && roundTimeSec < 5.5 && !hasIntel) for (const d of defenders) {
      if (this.plan.defenderAssignedSites.get(d.playerId) !== probeSite) continue;
      if (!probeFirst) probeFirst = d;
      else { probeSecond = d; break; }
    }

    // Use an actual, live channel, not the attack plan. Do not broadcast coordinates
    // to distant teammates or repeat the same throw throughout the four-second bar.
    const channelSite = !spikePlanted && this.plantingSite;
    const channel = channelSite && this.plantingPlayerId &&
      attackers.some(p => p.playerId === this.plantingPlayerId && p.hasSpike && p.aiState === 'PLANTING');
    if (!channel) {
      this.plantResponse = undefined;
      this.nextPlantCheck = 0;
    } else if (!this.plantResponse && this.spikePlantProgress >= 0.25 && roundTimeSec >= this.nextPlantCheck) {
      this.nextPlantCheck = roundTimeSec + 0.35;
      this.plantResponse = respondToPlant(map, this.whiteboardPlantPoint ?? getSiteZone(map, channelSite).plantPoint, defenders, utilities,
        p => canChoose(p) && !p.blindTimer && !p.duelAgainst && !this.movements.get(p.playerId)?.evacuation &&
          roundTimeSec >= (this.withdrawUntil.get(p.playerId) ?? 0) &&
          roundTimeSec >= (this.nextPersonalCast.get(p.playerId) ?? 0) &&
          !utilities.pendingCasts.some(c => c.ownerPlayerId === p.playerId),
        PLANT_DURATION_SEC - this.spikePlantProgress, BASE_MOVE_SPEED);
    }
    const cue = this.plantResponse;
    // A higher-priority dodge may preempt a cast. Never save it to fire later
    // through a newly built wall or after the actor has moved out of range.
    if (cue?.cast) this.plantResponse = undefined;
    let aSlots = 0, bSlots = 0, cSlots = 0, midSlots = 0;
    if (spikePlanted && spikePosition && defenders.length) {
      let staged = 0;
      for (const d of defenders) {
        const route = this.plan.retakeAssignments.get(d.playerId);
        if (route && distance(d.position,route.staging) <= 32) {
          route.arrivedAtStagingSec ??= roundTimeSec;
          staged++;
        }
      }
      const slack = spikeTimerSec - minDefTimeNeeded - minDefDistance / BASE_MOVE_SPEED - 1.25;
      const retakeWait = retakeDisciplineBuffTeam === defendingSide ? 2.25 : RETAKE.wait;
      this.retake.update(roundTimeSec,staged,defenders.length,slack,retakeWait);
      const clock = this.retake;
      // Screen an exposed rendezvous on the first contact; throttle checks when no controller smoke exists.
      if (!this.plan.retakeSmokeThrown && roundTimeSec >= this.retakeSmokeCheckedAt) {
        this.retakeSmokeCheckedAt = roundTimeSec + 0.35;
        const [spot] = utilities.selectSmokePositions(map,'Defense',activeTargetSite,1,'retake');
        if (spot && castSmoke(spot,undefined,'回防烟 · ' + spot.nameZh)) {
          this.plan.retakeSmokeThrown = true;
          output.commentaryMessages.push({text:'回防烟封住交叉枪线，准备反清',category:'TACTIC',importance:'normal'});
        }
      }
      if (!this.plan.retakeSmokeThrown && defenders.length > 1 && !this.plan.retakeAreaThrown &&
          clock.smoke === undefined && !this.screenFlash) {
        // Without a controller smoke, throw a screening flash/recon while defenders stage.
        const cover = defenders.find(d=>!redirected(d) && !this.isPlayerBusyWithSpike(d.playerId) && utilities.flashSlot(d));
        const slot = cover && utilities.flashSlot(cover);
        if (cover && slot && utilities.queueAbilityCast({caster:cover,slot,
            targetPos:knownAtTarget[0]?.position ?? approachChoke,delaySec:.18,label:'集结掩护闪'}))
          this.screenFlash = true;
      }
      const soloContact = defenders.length === 1 && knownAtTarget.length > 0;
      if ((soloContact || (defenders.length > 1 && clock.smoke !== undefined && roundTimeSec-clock.smoke >= RETAKE.flash)) &&
          !this.plan.retakeAreaThrown && roundTimeSec >= this.retakeAreaCheckedAt) {
        this.retakeAreaCheckedAt = roundTimeSec + 0.35;
        const target = knownAtTarget.find(k => roundTimeSec-k.lastSeenRoundSec < 2)?.position ??
          map.postPlantSpots.find(s=>s.site===activeTargetSite)?.position ?? siteZone.center;
        for (const d of defenders) {
          if (redirected(d) || this.isPlayerBusyWithSpike(d.playerId)) continue;
          const slot = utilities.flashSlot(d) ?? AGENTS_BY_ID[d.agentId]?.abilities.find(a => a.slot !== 'X' &&
            (a.utilityType==='recon' || a.utilityType==='molly') && utilities.canCastAbility(d,a.slot))?.slot;
          if (slot && utilities.queueAbilityCast({caster:d,slot,targetPos:target,delaySec:.18,label:AGENTS_BY_ID[d.agentId]?.abilities.find(a=>a.slot===slot)?.nameZh ?? '回防同步反清'})) {
            this.plan.retakeAreaThrown = true;
            break;
          }
        }
      }
    }

    for (let dIdx = 0; dIdx < defenders.length; dIdx++) {
      const def = defenders[dIdx]!;
      if (def.ledgeJump && this.advanceLedgeJump(dt, def)) continue;
      const hasWhiteboard = hasPaintedOrders && this.whiteboardPlayers.has(def.playerId);
      if (openingOrders && !hasWhiteboard && holdingOpening(def)) continue;
      if (dodge?.(def, defenders, def === point && spikePlanted && spikeTimerSec <= this.defuse.neededSec + 0.85)) continue;
      const priorityDefuse = emergencyDefuse && def === clearDefuser;
      if (priorityDefuse) {
        if (hasWhiteboard) this.releaseWhiteboard(def, utilities);
        this.playerSaveFlags.delete(def.playerId);
      }
      if (!priorityDefuse && (pressureActive || this.movements.get(def.playerId)?.pressureCommitment) &&
        this.evadePressure(def, attackers, utilities, map, dt, roundTimeSec,
        !redirected(def) && (!spikePlanted || spikeTimerSec > 12), output, !(cue?.actor === def && cue.cast))) {
        if (def.playerId === this.defuse.defuserId) this.defuse.interrupt(roundTimeSec);
        continue;
      }
      if (!priorityDefuse && hasWhiteboard && this.followWhiteboard(map, def, utilities,
        whiteboardThreat(def, attackers), dt, roundTimeSec, output)) continue;
      if (!priorityDefuse && moveAceSupport?.(def)) continue;
      if (map.id === 'abyss' && spikePlanted && spikePosition && defenders.length === 1 && attackers.length >= 3 &&
          params.buyTier?.[defendingSide] === 'Eco' && spikeTimerSec < this.defuse.neededSec &&
          this.abyssSelected !== false && !def.ultimateSec && !def.duelAgainst && !def.blindTimer &&
          !def.utilitySlow && WEAPONS_BY_ID[def.weaponId] &&
          canTakeAbyssEdge({
            mapId: map.id, defenderTier: 'Eco', autonomous: canChoose(def), opponents: attackers.length, allies: defenders.length,
            hasObjective: true, defuseActive: !!this.defuse.defuserId, remaining: spikeTimerSec,
            defuseNeeded: this.defuse.neededSec, weaponCost: getWeaponCost(def.weaponId),
            threatened: this.abyssRoute?.actorId === def.playerId || !!findClearDuelTarget(def, attackers, 235),
          })) {
        if (this.abyssSelected === undefined) {
          this.abyssSelected = createSeededRng(JSON.stringify(
            [this.callSeed, 'abyss-eco-edge', this.plan.roundNumber, defendingSide],
          ))() < 0.025;
        }
        if (this.abyssSelected) {
          if (this.abyssRoute?.actorId !== def.playerId) {
            const edge = findAbyssEdge(map, def.position, spikeTimerSec);
            if (edge) this.abyssRoute = { actorId: def.playerId, edge, crossing: false };
          }
          const route = this.abyssRoute;
          if (route?.actorId === def.playerId &&
              !utilities.activeUtilities.some(u => u.utilityType === 'wall' && u.endPosition &&
                (u.agentId === 'sage' || u.agentId === 'deadlock') &&
                segmentToSegmentDistance(def.position, route.edge.outward, u.position, u.endPosition) <= u.radius) &&
              (route.crossing ||
                checkLineOfSight(map, def.position, route.edge.footing, utilities.activeUtilities) !== 'wall')) {
            if (!this.abyssRouteAnnounced) {
              this.abyssRouteAnnounced = true;
              output.commentaryMessages.push({ text: ABYSS_EDGE_ROUTE + ' · ' + def.handle,
                category: 'TACTIC', importance: 'normal' });
            }
            const next = stepAbyssEdge(map, route.edge, def.position, BASE_MOVE_SPEED * 0.9 * dt, route.crossing);
            const previous = def.position;
            def.position = next.position;
            def.facingRad = Math.atan2(next.position.y - previous.y, next.position.x - previous.x);
            route.crossing ||= distance(next.position, route.edge.footing) < 0.01;
            def.aiState = 'CLUTCH';
            def.holdingAngle = false;
            def.intentLabel = ABYSS_EDGE_ROUTE;
            const walk = this.movements.get(def.playerId)!;
            walk.isMoving = true;
            walk.waypoints.length = 0;
            if (next.crossed) output.abyssFall = { actorId: def.playerId };
            continue;
          }
        }
      }
      if (this.abyssRoute?.actorId === def.playerId) this.abyssRoute = undefined;

      const defPersonalMarker = tacticalMarkers.find(
        (m) => m.targetPlayerId === def.playerId && (m.teamSide ?? 'A') === def.teamSide,
      );
      const defTeamMarker = tacticalMarkers.find(
        (m) => m.targetPlayerId === 'TEAM' && (m.teamSide ?? 'A') === def.teamSide,
      );

      const keepDef = spikePlanted && defenders.length === 1 && attackers.length > 0 && !canDefusePhysically &&
        this.defuse.defuserId !== def.playerId && HIGH_VALUE_WEAPONS.has(def.weaponId) &&
        canChoose(def) && (this.micro.style(def)?.discipline ?? 0) >= 75;
      const defSaveInstinct =
        this.defuse.defuserId !== def.playerId &&
        hasTrait(this.rosterCacheById[def.playerId], 'save_instinct') &&
        spikePlanted &&
        spikePosition !== null &&
        HIGH_VALUE_WEAPONS.has(def.weaponId) &&
        !defenderSaveBanned &&
        ((defenders.length <= 2 && attackers.length - defenders.length >= 2) ||
          spikeTimerSec < minDefTimeNeeded + minDefDistance / BASE_MOVE_SPEED + 0.8);

      if (!priorityDefuse && (
        (defTeamTactic === 'SAVE' && !defenderSaveBanned) ||
        (!saveDefense && defenderSavingCondition && HIGH_VALUE_WEAPONS.has(def.weaponId)) ||
        (saveDefense && shouldKeep(def)) || (!saveDefense && (defSaveInstinct || keepDef))
      )) {
        if (keepDef) this.micro.report(output, def, 'clutch', '拆包时间不足，撤退保枪');
        if (this.defuse.defuserId === def.playerId) this.defuse.interrupt(roundTimeSec);
        if (defCall) defCall.message = '放弃回防，保枪撤退';
        def.aiState = 'SAVE';
        this.playerSaveFlags.add(def.playerId);
        def.intentLabel =
          defTeamTactic === 'SAVE'
            ? '教练指令：全员保枪撤退'
            : defSaveInstinct
              ? '[特质·保枪意识] 提前稳健退守保枪'
              : '放弃回防，撤退保枪';
        this.setGoal(map, def, map.defenderSpawn, siteZone.center, 1.08);
        advance(def, defenders, attackers.length, null);
        continue;
      }

      if (!this.isPlayerBusyWithSpike(def.playerId)) {
        if (def.microCommand === 'FALL_BACK' && !defenderSaveBanned) {
          def.aiState = 'SAVE';
          def.intentLabel = '教练微操：稳健后撤';
          this.setGoal(map, def, map.defenderSpawn, siteZone.center, 1.0);
          this.advancePlayerMovement(dt, map, def);
          continue;
        }
        if (def.microCommand === 'HOLD_ANGLE') {
          const holdSpot = defPersonalMarker?.position ?? def.position;
          def.aiState = isClutch ? 'CLUTCH' : 'DEFAULT';
          def.intentLabel = defPersonalMarker
            ? '教练微操：前往标点稳健架枪'
            : '教练微操：稳健架枪卡点';
          this.setGoal(map, def, holdSpot, approachChoke, 0.96);
          const holdTarget = findClearDuelTarget(def, attackers, 320);
          this.advancePlayerMovement(dt, map, def, false, holdTarget);
          continue;
        }
        if (defPersonalMarker) {
          def.aiState = spikePlanted ? 'RETAKE_EXEC' : 'DEFAULT';
          def.intentLabel = '执行教练专属打标点';
          this.setGoal(map, def, defPersonalMarker.position, approachChoke, 1.06 * defPaceMult);
          const mkTarget = findClearDuelTarget(def, attackers, 300);
          this.advancePlayerMovement(dt, map, def, false, mkTarget);
          continue;
        }
      }

      if (!spikePlanted) {
        if (cue?.actor === def && canChoose(def) && !def.blindTimer && !def.duelAgainst) {
          const { anchor, peek, cast } = cue;
          if (cast && utilities.queueAbilityCast({ caster: def, slot: cast.slot, targetPos: anchor })) {
            this.nextPlantCheck = roundTimeSec + PLANT_DURATION_SEC;
            this.nextPersonalCast.set(def.playerId, roundTimeSec + 1.2);
            def.intentLabel = '抓下包 · 道具打断 ' + cast.nameZh;
            output.commentaryMessages.push({ text: def.handle + ' 听到下包，交出' + cast.nameZh + '抢断读条',
              category: 'UTILITY', importance: 'normal' });
            const move = this.movements.get(def.playerId)!;
            move.isMoving = false;
            def.facingRad = Math.atan2(anchor.y - def.position.y, anchor.x - def.position.x);
            continue;
          }
          if (peek && isSegmentWalkable(map, def.position, peek, 1) &&
              checkLineOfSight(map, def.position, peek, utilities.activeUtilities) === 'clear' &&
              checkLineOfSight(map, peek, anchor, utilities.activeUtilities) === 'clear') {
            const move = this.movements.get(def.playerId)!;
            if (move.rawGoal !== peek) {
              output.commentaryMessages.push({ text: def.handle + ' 听到下包，从掩体侧面探身抢 Timing',
                category: 'TACTIC', importance: 'normal' });
            }
            def.aiState = 'ENTRY';
            def.intentLabel = '抓下包 · 掩体侧身前压';
            move.watchTarget = anchor;
            move.rawGoal = move.goal = peek;
            move.waypoints = [peek];
            move.waypointIndex = distance(def.position, peek) < 1 ? 1 : 0;
            move.speedMultiplier = 1;
            move.repathCooldownSec = 0;
            const contact = findClearDuelTarget(def, attackers);
            def.facingRad = Math.atan2(anchor.y - def.position.y, anchor.x - def.position.x);
            this.advancePlayerMovement(dt, map, def, !contact, contact);
            // No leftover peek path when the attempt stops or the coach takes over.
            move.waypoints.length = 0;
            continue;
          }
        }
        const ecoPost = stack?.posts.get(def.playerId);
        if (stack && ecoPost && canChoose(def)) {
          def.aiState = 'DEFAULT';
          def.intentLabel = `Eco 伏击 · ${stack.site} 区分角架枪`;
          this.setGoal(map, def, ecoPost.position, ecoPost.watch, 1.01);
          this.advancePlayerMovement(dt, map, def, false, findClearDuelTarget(def, attackers, 210));
          if (!stack.assembled && ecoStackAtPosts(stack.posts, defenders)) {
            stack.assembled = true;
            output.commentaryMessages.push({ text: `${PISTOL_ECO_STACK_READY} · ${stack.site} 区 ${stack.posts.size} 人`,
              category: 'TACTIC', importance: 'normal' });
          }
          continue;
        }
        if (detour(def, defenders, attackers)) continue;
        const assigned = this.plan.defenderAssignedSites.get(def.playerId) ?? 'A';
        const assignedSiteId: SiteId = assigned === 'Mid' ? map.sites[0]! : assigned;
        const oppositeSiteId: SiteId =
          map.sites.find((s) => s !== assignedSiteId) ?? assignedSiteId;

        const duty = defScript?.duties[def.playerId];
        if (def.microCommand === 'LURK' && !shouldDefendersRotatePrePlant) {
          const safeHold = routes.nearby[assignedSiteId]?.[0]?.stagingPosition ?? findSiteApproachNode(map, assignedSiteId, true);
          def.aiState = 'DEFAULT';
          def.intentLabel = `教练微操：侧翼隐蔽埋伏 (${assignedSiteId})`;
          this.setGoal(map, def, safeHold, findSiteApproachNode(map, assignedSiteId, false), 0.94);
          const defLurkTarget = findClearDuelTarget(def, attackers, 290);
          this.advancePlayerMovement(dt, map, def, false, defLurkTarget);
          continue;
        }
        if (duty === 'lurk' && !hasIntel && roundTimeSec < 7 && !shouldDefendersRotatePrePlant) {
          const flankPos = findSiteApproachNode(map, oppositeSiteId, false);
          def.aiState = 'DEFAULT';
          def.intentLabel = `教练微操：侧翼单摸绕后 (${oppositeSiteId})`;
          this.setGoal(map, def, flankPos, map.attackerSpawn, 0.94);
          const defLurkTarget = findClearDuelTarget(def, attackers, 290);
          this.advancePlayerMovement(dt, map, def, false, defLurkTarget);
          continue;
        }
        if (def.microCommand === 'LURK' && shouldDefendersRotatePrePlant) {
          const flankRear = findSiteApproachNode(map, activeTargetSite, false);
          def.aiState = 'RETAKE_STAGING';
          def.intentLabel = `教练微操：绕后夹击 (${activeTargetSite})`;
          this.setGoal(map, def, flankRear, siteZone.center, 1.08);
          const defFlankTarget = findClearDuelTarget(def, attackers, 290);
          this.advancePlayerMovement(dt, map, def, false, defFlankTarget);
          continue;
        }
        const freePeek = defScript?.opening !== 'hold' && duty !== 'anchor' &&
          def.microCommand === 'AUTO' && PRO_KITS[def.agentId]?.core === 'escape' &&
          utilities.canCastAbility(def, 'E') && (armedUltimate(def) || def.weaponId === 'operator') &&
          !shouldDefendersRotatePrePlant && !defTeamMarker;
        if (def.microCommand === 'AGGRESSIVE_PEEK' || freePeek) {
          const peekPos = findSiteApproachNode(map, assignedSiteId, true);
          def.aiState = 'ENTRY';
          def.intentLabel = freePeek ? `前顶架点，预留撤身 (${assignedSiteId})` : `教练微操：主动前顶探点 (${assignedSiteId})`;
          this.setGoal(map, def, peekPos, map.attackerSpawn, 1.1 * defPaceMult);
          const defPeekTarget = findClearDuelTarget(def, attackers, 320);
          this.advancePlayerMovement(dt, map, def, false, defPeekTarget);
          continue;
        }
        if (def.microCommand === 'REFRAG' && !shouldDefendersRotatePrePlant) {
          const sameSite = defenders.filter(d => this.plan.defenderAssignedSites.get(d.playerId) === assigned);
          const siteChoke = findSiteApproachNode(map, assignedSiteId, true);
          const refragPos = sameSite.length >= 2 ? resolveRefragPosition(def, sameSite, siteChoke) : null;
          if (refragPos) {
            def.aiState = 'TRADE';
            def.intentLabel = '教练微操：跟团 Refrag 补枪';
            this.setGoal(map, def, refragPos, siteChoke, 1.04 * defRetakeSpeedBoost);
            const defTradeTarget = findClearDuelTarget(def, attackers, 300);
            this.advancePlayerMovement(dt, map, def, false, defTradeTarget);
            continue;
          }
        }
        if (defTeamMarker && dIdx < defenders.length - 1) {
          def.aiState = 'RETAKE_STAGING';
          def.intentLabel = '响应全队防线打标集结';
          this.setGoal(map, def, defTeamMarker.position, siteZone.center, 1.06 * defRetakeSpeedBoost);
          const defTmTarget = findClearDuelTarget(def, attackers, 300);
          this.advancePlayerMovement(dt, map, def, false, defTmTarget);
          continue;
        }

        if (this.baitSite && roundTimeSec < this.baitUntil && this.bait.has(def.playerId) &&
            (this.baitSite === activeTargetSite || knownAtTarget.length < 2)) {
          const focus = getSiteZone(map,this.baitSite);
          def.aiState = 'RETAKE_STAGING';
          def.intentLabel = '响应声讯 · 补防 ' + focus.site;
          this.setGoal(map,def,routes.nearby[focus.site][0]?.stagingPosition ?? focus.center,focus.center,1.12);
          advance(def,defenders,attackers.length,findClearDuelTarget(def,attackers,230));
          continue;
        }
        const isLastAnchorOnOppositeSite =
          (duty === 'anchor' || (defScript?.mid !== 'rotate' && dIdx === defenders.length - 1)) && assigned !== this.plan.targetSite;
        let duelRange = 320;
        if (
          shouldDefendersRotatePrePlant &&
          assigned !== this.plan.targetSite &&
          (!isLastAnchorOnOppositeSite || knownAtTarget.length >= 2 || execElapsedPrePlant > 2.4)
        ) {
          def.aiState = 'RETAKE_STAGING';
          if (defCall) defCall.message = '确认来人，协同回防 ' + activeTargetSite + ' 区';
          def.intentLabel = `收到情报，收刀急速回防 ${this.plan.targetSite} 区`;
          const retakeSite = this.plan.targetSite;
          const siteRetakes = routes.nearby[retakeSite];
          const useSafeFarRotate = map.sites.length >= 3 && siteRetakes.length > 1 &&
            distance(def.position, siteZone.center) > 520;
          const retake = useSafeFarRotate ? routes.far[retakeSite] : siteRetakes[dIdx % Math.max(1, siteRetakes.length)];
          const dest =
            retake?.stagingPosition ??
            map.retakeNodes[0]?.stagingPosition ??
            siteZone.center;
          this.setGoal(map, def, dest, siteZone.center, 1.12 * defRetakeSpeedBoost);
        } else if ((defTeamTactic === 'AGGRO_INFO' && dIdx < 2) || (duty !== 'anchor' && defScript?.opening !== 'hold' && (
            def === probeFirst || def === probeSecond ||
            (!hasIntel && roundTimeSec < 4 && (duty === 'entry' || defScript?.opening === 'rush' ||
              (defScript?.opening === 'mid' && assigned === 'Mid') ||
              ((defStyle === 'cover' || !defStyle) && defCall?.style === 'tempo' && dIdx === 0)))))) {
          const aggroSpot =
            assigned === 'Mid' && midNode
              ? midNode.position
              : findSiteApproachNode(map, assignedSiteId, true);
          def.aiState = 'ENTRY';
          def.intentLabel = defCall ? '前点探查收集信息' : `全队前压抢信息 (${assigned})`;
          const trailing = probeSecond === def;
          if (trailing) def.intentLabel = '双人前压 · 架第一身位补枪';
          const destination = trailing ? findDefenderHoldSpot(map, assigned, 0).position : aggroSpot;
          this.setGoal(map, def, destination, map.attackerSpawn, 1.08 * defPaceMult);
        } else {
          def.aiState = 'DEFAULT';
          const siteSlotIdx = assigned === 'A' ? aSlots++ : assigned === 'B' ? bSlots++ :
            assigned === 'C' ? cSlots++ : midSlots++;
          const hold = findDefenderHoldSpot(map, assigned, siteSlotIdx);
          if (this.offAngles.maySetUp(def, false) && roundTimeSec >= 1 && roundTimeSec <= 20 &&
              phaseTimeRemainingSec > 15 && defStyle !== 'retake' &&
              (!shouldDefendersRotatePrePlant ||
                (assigned === activeTargetSite && this.offAngles.hasSetup(def.playerId))) &&
              !def.duelAgainst && !armedUltimate(def) && canChoose(def) &&
              (hasTrait(this.rosterCacheById[def.playerId], 'lurker') || duty === 'lurk' ||
                (defStyle === 'ambush' && assigned === this.strategyDefense?.site)) &&
              this.holdOffAngle(map, def, hold.position, hold.watch, roundTimeSec, dt)) continue;
          def.intentLabel =
            assigned === 'Mid' ? '中路架点控信息' : `防守 ${assigned} 区关键点位`;
          let anchor = hold.position;
          if (!armedUltimate(def)) {
            duelRange = holdRange(def, duelRange);
            anchor = weaponHold(map, def, hold, utilities.activeUtilities);
          }
          if (defStyle === 'ambush' && assigned === this.strategyDefense?.site &&
              (WEAPONS_BY_ID[def.weaponId]?.category === 'Sidearm' || WEAPONS_BY_ID[def.weaponId]?.category === 'Shotgun')) {
            def.intentLabel = '经济局近点伏击 · 等对手进短枪线';
            duelRange = Math.min(duelRange, 130);
          }
          if (retakeDisciplineBuffTeam === defendingSide && assigned !== 'Mid') {
            const safe = routes.nearby[assigned][0]?.stagingPosition;
            if (safe) { anchor = safe; def.intentLabel = '让点保命 · 预留反清'; }
          }
          if (params.calmDefense && defenders.length < attackers.length && defenders.length > 1 &&
              !hasIntel && def !== defenders[0]) anchor = defenders[0]!.position;
          const dry = smokeEdgeHold(map, def, anchor, hold.watch, utilities.activeUtilities);
          this.setGoal(map, def, dry, hold.watch, 0.92);
        }
        const defCombatTarget = findClearDuelTarget(def, attackers, duelRange);
        advance(def, defenders, attackers.length, defCombatTarget, shouldDefendersRotatePrePlant || def === probeFirst || def === probeSecond);
        continue;
      }

      // SPIKE PLANTED: Retake Staging -> Synced Retake -> Fake Defuse / Defuse
      if (spikePosition) {
        // Assign retake staging node
        let retakeInfo = this.plan.retakeAssignments.get(def.playerId);
        if (!retakeInfo) {
          const siteRetakes = routes.nearby[activeTargetSite];
          const useSafeFarRotate = map.sites.length >= 3 && siteRetakes.length > 1 &&
            distance(def.position, siteZone.center) > 520;
          const chosen =
            (useSafeFarRotate
              ? routes.far[activeTargetSite]
              : siteRetakes[Math.floor(dIdx/3) % Math.max(1, siteRetakes.length)]) ??
            map.retakeNodes[0];
          const route = chosen?.postPlantRoute ?? chosen;
          retakeInfo = {
            staging: route?.stagingPosition ?? map.defenderSpawn,
            entry: route?.entryPosition ?? siteZone.center,
            arrivedAtStagingSec: null,
            ...(chosen?.postPlantRoute ? { authoredCover: true } : {}),
          };
          this.plan.retakeAssignments.set(def.playerId, retakeInfo);
        }

        const isPointDef = point?.playerId === def.playerId;

        const readyToPushSite = priorityDefuse || !attackers.length || defScript?.post === 'hunt' || (isPointDef && canReachSpike(def)) || this.retake.push !== undefined;
        if (!readyToPushSite) {
          def.aiState = 'RETAKE_STAGING';
          def.intentLabel = `回防集结等待队友同步 (${activeTargetSite})`;
          this.setGoal(map, def, retakeInfo.staging, spikePosition, 1.12 * defRetakeSpeedBoost);
          const stagingTarget = findClearDuelTarget(def, attackers, 250);
          advance(def, defenders, attackers.length, stagingTarget);
          continue;
        }

        if (priorityDefuse && rescue?.actor === def && !canReachSpike(def) &&
            (def !== legacyPoint || spikeTimerSec - minDefTimeNeeded < 5 || distance(def.position, spikePosition) >= 185)) {
          def.aiState = 'RETAKE_EXEC';
          def.intentLabel = '对手已全灭 · 赶赴爆能器拆包';
          this.followSpikeTrip(rescue, map, utilities, dt);
          continue;
        }
        if (isPointDef && canReachSpike(def)) {
          const exposed = !(def.blindTimer && def.blindTimer > 0) && attackers.some(a =>
            checkLineOfSight(map, def.position, a.position, utilities.activeUtilities) === 'clear');
          const inSmoke = utilities.activeUtilities.some(u => u.utilityType === 'smoke' && u.remainingSec > 0 &&
            distance(def.position, u.position) <= u.radius);
          const engaged = this.defuse.step({
            now: roundTimeSec, dt, clock: spikeTimerSec, spike: spikePosition,
            def, roster: this.rosterCacheById[def.playerId], attackers, allies: defenders.length,
            exposed, inSmoke, disciplined: retakeDisciplineBuffTeam === defendingSide,
            soloIQ: defenders.length === 1 && canChoose(def) ? this.micro.style(def)?.clutchIQ : undefined,
            audibleRadius: 30 / MAP_UNITS_TO_METERS, output,
          });
          if (engaged) {
            // Release the interaction during the bait: stay planted, but able to duel.
            const movement = this.movements.get(def.playerId);
            if (movement) movement.isMoving = false;
            def.holdingAngle = true;
            if (!this.defuse.operatorId) {
              const watch = findClearDuelTarget(def, attackers) ??
                map.postPlantSpots.find(s => s.site === activeTargetSite)?.position ?? approachChoke;
              def.facingRad = Math.atan2(watch.y - def.position.y, watch.x - def.position.x);
            }
            continue;
          }
        }
        if (defenders.length === 1 && spikeTimerSec > minDefTimeNeeded + 1.5 &&
            this.cutCrossfire(def, attackers, map, utilities, roundTimeSec, dt, canChoose(def) ? output : undefined)) continue;

        def.aiState = isClutch && defenders.length === 1 ? 'CLUTCH' : 'RETAKE_EXEC';
        if (isPointDef) {
          def.intentLabel = `突入点内清人拆包 (${activeTargetSite})`;
          const watchDir =
            distance(def.position, spikePosition) > 45 ? approachChoke : spikePosition;
          this.setGoal(map, def, spikePosition, watchDir, 1.04);
        } else {
          // Cover teammate defusing by clearing distributed post-plant angles
          const sitePostPlantSpots = map.postPlantSpots.filter(
            (s) => s.site === activeTargetSite,
          );
          const coverSpot = retakeInfo.authoredCover ? retakeInfo.entry :
            sitePostPlantSpots[dIdx % Math.max(1, sitePostPlantSpots.length)]?.position ?? retakeInfo.entry;
          def.intentLabel = `协同拉出掩护队友拆包`;
          if (def === flankRetake && spikeTimerSec > minDefTimeNeeded + 9 && attackers.length) {
            def.intentLabel = '外围绕后 · 掩护回防';
            this.setGoal(map, def, approachChoke, siteZone.plantPoint, 1);
          } else if (defScript?.post === 'cross') {
            def.intentLabel = '集结交叉掩护拆包';
            this.setGoal(map, def, retakeInfo.entry, coverSpot, 1);
          } else this.setGoal(map, def, coverSpot, siteZone.plantPoint, 1.0);
        }
      }

      const retakeCombatTarget = findClearDuelTarget(def, attackers, 250);
      advance(def, defenders, attackers.length, retakeCombatTarget);
    }
    for (const p of players) {
      if (!p.alive) continue;
      const move = this.movements.get(p.playerId);
      if (!move) continue;
      const holding = p.holdingAngle && !move.isMoving && (move.speedMultiplier === 0 ||
        move.waypointIndex >= move.waypoints.length || p.microCommand === 'HOLD_ANGLE');
      move.motionWatch.observe(p.position, roundTimeSec, holding || this.isPlayerBusyWithSpike(p.playerId));
    }
    return output;
  }
}
