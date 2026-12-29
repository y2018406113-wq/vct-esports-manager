import { HIGH_VALUE_WEAPONS } from './EconomyManager';
import { timeoutNames } from './CoachTimeout';
import { openingRegion } from './OpeningSetup';
import { coachFor, coachVctUtility } from './HeadCoach';
import type { UltimateCastEvent } from '../types';
import { vctTeamUtility } from '../data/vctMapMeta';
import { POST_PLANT_CALIBRATION } from './SimulationCalibration';
import { scriptFor } from '../data/tacticScripts';
import { createSeededRng, roundBuyRng, seedWord, type MatchSeed } from './SeededRng';
import { CORE_AGENT_ROLES, practicedCoreCoverage } from './AgentRoleCoverage';
import { adaptVctLineup, draftAgentsForMap, draftWithMapAgentPreset } from './BPEngine';
import { presetPoolConflicts } from '../data/mapAgentPresets';
import { AGENTS, AGENTS_BY_ID, MAPS_BY_ID, MAP_IDS, WEAPONS_BY_ID } from '../data';
import { defaultFive, hasMapRotation, mapParticipants, resolveMapTeam, sameParticipants, selectedMapPlayers, validMapRotation } from './MapLineups';
import { completeMapProfile, mapForTeams } from '../data/maps/simulationProfiles';
import { playerStyle } from '../data/playerStyle';
import { encodeReviewRound, makeReviewTrace } from './MatchReviewTelemetry';
import { getKillFeedDisplayLabelZh } from '../utils/killFeedLabels';
import { internationalPressureForRound, LAN_OPENING_ROUNDS, validInternationalExperience, type OpeningPressure } from './InternationalPressure';
import type { BroadcastPresentation } from './BroadcastPresentation';
import type { ReplayObservation } from './HighlightRecorder';
import type {
  ActiveTimeoutBuffState,
  ActiveUtilityInstance,
  Bo3ProgressState,
  BuyTier,
  ClutchState,
  CoachBuyOrder,
  CoachPlan,
  CombatPlayerTotals,
  CommentaryEntry,
  DroppedWeapon,
  HeatmapKillPoint,
  InternationalExperience,
  KillFeedEvent,
  LivePlayerState,
  LiveRoundState,
  MapId,
  MapScoreRecord,
  MatchMapDraftConfig,
  MatchPhase,
  MicroCommandType,
  Player,
  PostRoundWeaponPickup,
  Point2D,
  RoundHistoryEntry,
  RoundMedalBadge,
  RoundRecoveryCheckpoint,
  SerializedLiveMatchState,
  SideSwapBannerState,
  SimSpeed,
  SiteId,
  TacticalMapData,
  TacticalMarker,
  TacticalPlaybook,
  TacticalTimeoutState,
  Team,
  TeamEconomyState,
  TeamSide,
  TeamTacticCommand,
  TelestratorRoute,
  TimeoutBuffType,
  WhiteboardPlan,
} from '../types';
import type {
  DamagePopupEvent,
  WeaponTracerEvent,
} from '../components/canvas/TacticalMap';
import { canonicalSavedAgents } from '../data/agentMigration';
import { simulationAgentFit } from './BPEngine';
import { CombatResolver, shouldDropWeapon, type CombatStepContext } from './CombatResolver';
import { tracerless } from './WeaponIdentity';
import { addCombatCounters, addCombatDamage, addCombatKill, addCombatUtilityAssist, chooseCombatAwards,
  initCombatScore, mapCombatAwards } from './CombatScore';
import {
  applyOpening, defaultOpening, makeCoachBoard, validateOpening, type CoachBoard,
} from './CoachControl';
import { allowRecentDamage, DamageAssists } from './DamageAssists';
import {
  KILL_CREDIT_REWARD,
  calculatePostRoundCredits,
  clampCredits,
  executeTeamBuyPhase,
  type ExecuteBuyPhaseParams,
  getPlayerLoadoutValue,
  getRoundStartCredits,
  getWeaponCost,
  teamBuyTotals,
} from './EconomyManager';
import { findNearestWalkablePoint, isPointWalkable } from './Navigation';
import { ABYSS_FALL, type AceSupport } from './RoundSpecials';
import { TacticalAI } from './TacticalAI';
import { iglBuyOrder } from './IglCalls';
import { adaptWhiteboardPlaybook, validateWhiteboard, type WhiteboardState } from './TacticalWhiteboard';
import { areaWarningSec } from './AreaEffects';
import { UtilitySystem } from './UtilitySystem';
import { isWeaponUpgrade, planWeaponRecovery, safeRecoveryRoute, walkIntoPickupRange, WEAPON_RECOVERY_SEC } from './PostRoundWeaponRecovery';
import { armedUltimate, shouldUseWeaponUlt, ultFor } from './ProAbilities';
import {
  getIglModifiersSummary,
  getTeamIglStats,
  getTeamIgl,
  pinTeamIgl,
  type TeamIglStats,
} from './IglModifiers';
import {
  formatTraitCommentary,
  getPlayerTraits,
  hasTrait,
  rollMapTraitStates,
  type StreakyRollState,
} from './TraitModifiers';
import {
  applyMoraleModifiersToPlayer,
  resolveTeamMoraleModifiers,
} from './MoraleModifiers';

export const FIXED_DT = 1 / 60;
export const REGULATION_WIN_ROUNDS = 13;
export const HALF_ROUNDS = 12;
export const ROUND_TIME_SEC = 100;
export const SPIKE_DURATION_SEC = POST_PLANT_CALIBRATION.fuseSec;
export const BUY_PHASE_DURATION_SEC = 10.0;

type ScoreOnlyMap = (mapId: MapId, side: TeamSide, rng: () => number, teamA:Team, teamB:Team) => MapScoreRecord;

function cloneMapScore(score: MapScoreRecord): MapScoreRecord {
  return {
    ...score,
    half1Score: score.half1Score ? { ...score.half1Score } : undefined,
    half2Score: score.half2Score ? { ...score.half2Score } : undefined,
    overtimeScore: score.overtimeScore ? { ...score.overtimeScore } : undefined,
    ...(score.participants ? {participants:{A:[...score.participants.A],B:[...score.participants.B]}} : {}),
    ...(score.playerTotals ? { playerTotals: score.playerTotals.map(p => ({ ...p })) } : {}),
    ...(score.combatAwards ? { combatAwards: { ...score.combatAwards,
      teamMvpPlayerIds: { ...score.combatAwards.teamMvpPlayerIds },
    } } : {}),
  };
}

/** Optional rules for independent exhibitions. No globals or career save dependencies. */
export interface MatchRules {
  contact: (frame: CombatStepContext, series: Bo3ProgressState) => void;
  onBuy: (sim: MatchSimulator, history: readonly RoundHistoryEntry[], attacking: TeamSide) => void;
}

export interface MatchSimulatorOptions {
  rules?: MatchRules;
  neutralMorale?: boolean;
  bansBySide?:import('../types').SeriesMapBans;
  matchId: string;
  teamA: Team;
  teamB: Team;
  bestOf: 1 | 3 | 5;
  mapOrder?: MapId[];
  mapDrafts?: MatchMapDraftConfig[];
  controlledSide?: TeamSide;
  buyPhaseDurationSec?: number;
  roundEndDurationSec?: number;
  isHighStakesMatch?: boolean;
  initialScore?: { teamARounds: number; teamBRounds: number; roundNumber: number };
  /** Persistable, isolated match stream. Defaults to the fixture ID. */
  seed?: MatchSeed;
  /** Legacy test/analysis callbacks control their own cursor. Use seed for portable saves. */
  rng?: () => number;
  restoreState?: SerializedLiveMatchState;
  historicalMapPool?: SerializedLiveMatchState['historicalMapPool'];
  internationalExperience?: InternationalExperience;
  scoreOnlyMap?: ScoreOnlyMap;
}

export type SimAudioCue =
  | { type: 'SHOT'; weaponId: string }
  | { type: 'HEADSHOT' }
  | { type: 'SPIKE_PLANTED' }
  | { type: 'FAKE_DEFUSE' }
  | { type: 'BARRIERS_DOWN' }
  | { type: 'CLUTCH_START' }
  | { type: 'CROWD_CHEER'; intensity: 'normal' | 'huge' }
  | { type: 'ROUND_WIN'; positive: boolean };

export type SeriesPlayerTotals = CombatPlayerTotals;

export interface SimulationSnapshot {
  /** Optional remote view policy; offline simulators never set it. */
  vision?: 'fog' | 'observer';
  matchId: string;
  teamA: Team;
  teamB: Team;
  controlledSide: TeamSide;
  initialAttackingSide: TeamSide;
  map: TacticalMapData;
  phase: MatchPhase;
  simSpeed: SimSpeed;
  paused: boolean;
  povPlayerId: string | null;
  manualPovOverride: boolean;
  coachBuyOrder: CoachBuyOrder;
  nextRoundBuyOrder: CoachBuyOrder;
  teamTactic: TeamTacticCommand;
  iglCall?: string;
  timeout: TacticalTimeoutState;
  tacticalMarkers: TacticalMarker[];
  bo3: Bo3ProgressState;
  round: LiveRoundState;
  teamARounds: number;
  teamBRounds: number;
  players: LivePlayerState[];
  playersById: Record<string, LivePlayerState>;
  activeUtilities: ActiveUtilityInstance[];
  droppedWeapons: DroppedWeapon[];
  killFeed: KillFeedEvent[];
  commentaryFeed: CommentaryEntry[];
  internationalPressure?: readonly OpeningPressure[];
  abilityHighlights?: { playerId: string; label: string }[];
  ultimateCasts?: UltimateCastEvent[];
  tracers: WeaponTracerEvent[];
  damagePopups: DamagePopupEvent[];
  presentation?: BroadcastPresentation;
  telestratorRoutes: TelestratorRoute[];
  lastRoundBanner: {
    coachTags?: string[];
    roundNumber: number;
    winnerSide: TeamSide;
    winnerShortName: string;
    reason: RoundHistoryEntry['reason'];
    badge?: RoundMedalBadge;
    clutchPlayerHandle?: string;
  } | null;
  seriesTotals: SeriesPlayerTotals[];
  mapScoreRecords: MapScoreRecord[];
  heatmapPoints: HeatmapKillPoint[];
}

export function selectTeamAgents(team: Team, mapId?: MapId): Record<string, string> {
  const preset = mapId && draftWithMapAgentPreset(team, mapId);
  if (preset) return preset;
  const coverage = practicedCoreCoverage(team);
  // The same recommendation should be used with or without a BP screen when
  // a flexible role cover is needed. Complete specialist lineups keep their
  // legacy auto-picks; explicit teamA/B agents are overlaid by initMapPlayers.
  if (mapId && coverage) return draftAgentsForMap(team, mapId);
  const usedAgents = new Set<string>();
  const result: Record<string, string> = {};

  const pickForPlayer = (player: Player, preferredRole?: string): string => {
    // 1. Try player's own agentPool matching preferredRole
    for (const candidate of player.agentPool) {
      if (usedAgents.has(candidate)) continue;
      const ag = AGENTS_BY_ID[candidate];
      if (!ag) continue;
      if (!preferredRole || ag.role === preferredRole) {
        usedAgents.add(candidate);
        return candidate;
      }
    }
    // 2. Try any unused from player's pool
    for (const candidate of player.agentPool) {
      if (!usedAgents.has(candidate) && AGENTS_BY_ID[candidate]) {
        usedAgents.add(candidate);
        return candidate;
      }
    }
    // 3. Fallback to any agent matching preferredRole or any unused agent
    const fallback =
      AGENTS.find(
        (a) => !usedAgents.has(a.id) && (!preferredRole || a.role === preferredRole),
      ) ?? AGENTS.find((a) => !usedAgents.has(a.id)) ?? AGENTS[0]!;
    usedAgents.add(fallback.id);
    return fallback.id;
  };

  // A valid secondary agent covers a missing role in an automatic lineup.
  // Existing complete role compositions and explicit per-map drafts stay intact.
  const unassigned = [...team.roster];
  for (const [slot, role] of CORE_AGENT_ROLES.entries()) {
    const idx = coverage ? unassigned.indexOf(coverage[slot]!) : unassigned.findIndex(p => p.role === role);
    if (idx !== -1) {
      const player = unassigned.splice(idx, 1)[0]!;
      result[player.id] = pickForPlayer(player, role);
    }
  }
  for (const player of unassigned) {
    result[player.id] = pickForPlayer(player);
  }

  return mapId ? adaptVctLineup(team,mapId,result) : result;
}

export function pickSeriesMaps(
  teamA: Team,
  teamB: Team,
  bestOf: 1 | 3 | 5,
): MapId[] {
  const byMasteryA = [...MAP_IDS].sort(
    (a, b) => (teamA.mapMastery[b] ?? 75) - (teamA.mapMastery[a] ?? 75),
  );
  const byMasteryB = [...MAP_IDS].sort(
    (a, b) => (teamB.mapMastery[b] ?? 75) - (teamB.mapMastery[a] ?? 75),
  );
  const byBanA = [...MAP_IDS].sort(
    (a, b) => (teamA.mapMastery[a] ?? 75) - (teamA.mapMastery[b] ?? 75),
  );
  const byBanB = [...MAP_IDS].sort(
    (a, b) => (teamB.mapMastery[a] ?? 75) - (teamB.mapMastery[b] ?? 75),
  );

  if (bestOf === 1) return [byMasteryA[0]!];
  if (bestOf === 3) {
    // 7-map pool BO3: Ban A -> Ban B -> Pick A -> Pick B -> Ban A -> Ban B -> remaining 1 map Decider (zero duplicates)
    const banned = new Set<MapId>();
    const ban1A = byBanA[0];
    if (ban1A) banned.add(ban1A);
    const ban1B = byBanB.find((m) => !banned.has(m));
    if (ban1B) banned.add(ban1B);

    const pickA =
      byMasteryA.find((m) => !banned.has(m)) ??
      MAP_IDS.find((m) => !banned.has(m))!;
    const pickB =
      byMasteryB.find((m) => !banned.has(m) && m !== pickA) ??
      MAP_IDS.find((m) => !banned.has(m) && m !== pickA)!;

    const ban2A = byBanA.find((m) => !banned.has(m) && m !== pickA && m !== pickB);
    if (ban2A) banned.add(ban2A);
    const ban2B = byBanB.find((m) => !banned.has(m) && m !== pickA && m !== pickB);
    if (ban2B) banned.add(ban2B);

    const decider =
      MAP_IDS.find((m) => !banned.has(m) && m !== pickA && m !== pickB) ??
      MAP_IDS[0]!;
    return [pickA, pickB, decider];
  }

  // 7-map pool BO5: Ban A -> Ban B (5 left) -> alternate Pick until all 5 maps ordered (zero duplicates)
  const bannedBo5 = new Set<MapId>();
  const bo5BanA = byBanA[0];
  if (bo5BanA) bannedBo5.add(bo5BanA);
  const bo5BanB = byBanB.find((m) => !bannedBo5.has(m));
  if (bo5BanB) bannedBo5.add(bo5BanB);

  const pool: MapId[] = MAP_IDS.filter((m) => !bannedBo5.has(m));
  const pickedBo5: MapId[] = [];
  const takeMap = (ordered: MapId[]): MapId => {
    const pick = ordered.find((m) => pool.includes(m) && !pickedBo5.includes(m));
    if (pick) {
      pickedBo5.push(pick);
      return pick;
    }
    const fallback = pool.find((m) => !pickedBo5.includes(m)) ?? MAP_IDS[0]!;
    pickedBo5.push(fallback);
    return fallback;
  };

  const m1 = takeMap(byMasteryA);
  const m2 = takeMap(byMasteryB);
  const m3 = takeMap(byMasteryA);
  const m4 = takeMap(byMasteryB);
  const decider = pool.find((m) => !pickedBo5.includes(m)) ?? takeMap(byMasteryA);
  return [m1, m2, m3, m4, decider];
}

function roundTeamPower(players: readonly LivePlayerState[]): number {
  let score = 0;
  for (const p of players) {
    const hpFactor = (p.hp + p.armor * 0.65) / 132;
    const gunScore = armedUltimate(p) ? 1.3 : Math.min(1.4, 0.45 + getPlayerLoadoutValue(p) / 4200);
    score += hpFactor * gunScore * 16;
  }
  return score;
}

// Veto receipt is save metadata, not a field on the hot simulation object.
const simulatorVetoReceipts=new WeakMap<MatchSimulator,import('../types').SeriesMapBans>();

export class MatchSimulator {
  public readonly matchId: string;
  private readonly baseTeamA: Team;
  private readonly baseTeamB: Team;
  private mapTeamA: Team;
  private mapTeamB: Team;
  public get teamA() { return this.mapTeamA; }
  public get teamB() { return this.mapTeamB; }
  private readonly seedKey: string;
  private readonly readPrngState: () => number;
  private readonly rng: () => number;
  private readonly buyPhaseDurationSec: number;
  private readonly roundEndDurationSec: number;
  private readonly rosterById: Record<string, Player> = {};
  private readonly matchStyles = new Map<string, ReturnType<typeof playerStyle>>();
  private readonly mapDrafts?: MatchMapDraftConfig[];
  private readonly scoreOnlyMap?: ScoreOnlyMap;
  private readonly historicalMapPool?: SerializedLiveMatchState['historicalMapPool'];
  private readonly controlledSide: TeamSide;

  private readonly utilitySystem = new UtilitySystem((owner, victim, damage) => {
    victim.damageRecoverySec = 1;
    if (owner.teamSide !== victim.teamSide) addCombatDamage(owner, damage);
    this.combatResolver.damageAssists.record(owner, victim, damage, this.roundElapsedSec);
  }, prefix => this.nextId(prefix), (p,name) => {
    const event={id:'ult-'+ ++this.ultBadgeSequence,playerId:p.playerId,handle:p.handle,
      side:p.teamSide,name,position:{...p.position},expiresAt:this.totalClockSec+2.8};
    this.ultBadges=[...this.ultBadges.slice(-9),event];
  });
  private ultBadgeSequence=0;
  private ultBadges:(Omit<UltimateCastEvent,'remainingSec'>&{expiresAt:number})[]=[];
  private get activeUltBadges():UltimateCastEvent[]|undefined {
    if(!this.ultBadges.length)return;
    const now=this.totalClockSec;
    if(this.ultBadges[0]!.expiresAt<=now) this.ultBadges=this.ultBadges.filter(e=>e.expiresAt>now);
    if(this.ultBadges.length) return this.ultBadges.map(({expiresAt,...e})=>({...e,remainingSec:expiresAt-now}));
  }
  private readonly combatResolver: CombatResolver;
  private readonly tacticalAI = new TacticalAI();
  private tacticalFrame?: Parameters<TacticalAI['step']>[0];
  private combatFrame?: CombatStepContext;
  private readonly utilityTickContext: NonNullable<Parameters<UtilitySystem['tick']>[4]>;
  private readonly observeEnemy = (side: TeamSide, id: string, pos: Point2D) =>
    this.tacticalAI.recordKnownEnemy(side, id, pos, this.roundElapsedSec);
  private readonly tacticalBuyTiers: Partial<Record<TeamSide, BuyTier>> = {};
  private readonly tacticalCoachInCharge: Partial<Record<TeamSide, boolean>> = {};

  private phase: MatchPhase = 'BUY_PHASE';
  private phaseBeforeTimeout: MatchPhase = 'LIVE_ROUND';
  private simSpeed: SimSpeed = 1;
  private paused = false;
  private accumulatorSec = 0;

  private bo3: Bo3ProgressState;
  private currentMap: TacticalMapData;
  private roundNumber = 1;
  private teamARounds = 0;
  private teamBRounds = 0;
  private initialAttackingSide: TeamSide = 'A';
  private attackingSide: TeamSide = 'A';
  private phaseTimerSec = 0;
  private buyPhaseTotalSec = 0;
  private roundElapsedSec = 0;
  private acsRoundVerified = true;
  private phaseTimeRemainingSec = ROUND_TIME_SEC;

  private spikePlanted = false;
  private spikeSite: SiteId | null = null;
  private spikePosition: Point2D | null = null;
  private spikeTimerSec: number = SPIKE_DURATION_SEC;

  private lossStreakA = 0;
  private lossStreakB = 0;
  private lastRoundWinner: TeamSide | null = null;
  private roundHistory: RoundHistoryEntry[] = [];
  private teamAEconomy!: TeamEconomyState;
  private teamBEconomy!: TeamEconomyState;
  private coachOpening?: SerializedLiveMatchState['coachOpening'];
  private queuedOpening?: CoachPlan;
  private whiteboard?: WhiteboardPlan;
  private queuedWhiteboard?: WhiteboardPlan;
  private resumedWhiteboardTimeoutForNext = false;
  private preBuyBaselineA: LivePlayerState[] = [];
  private preBuyBaselineB: LivePlayerState[] = [];
  private coachBuyOrderA: CoachBuyOrder = 'AUTO';
  private coachBuyOrderB: CoachBuyOrder = 'AUTO';
  private nextRoundBuyOrderA: CoachBuyOrder = 'AUTO';
  private nextRoundBuyOrderB: CoachBuyOrder = 'AUTO';
  private pistolSeedA = 1;
  private pistolSeedB = 2;
  private coachOverrides: Partial<Record<TeamSide, boolean>> = {};
  private repeatCall?: { side: TeamSide; tactic: TeamTacticCommand; attack: boolean; last: number };
  private teamTacticA: TeamTacticCommand = 'DEFAULT';
  private teamTacticB: TeamTacticCommand = 'DEFAULT';

  private players: LivePlayerState[] = [];
  private readonly aliveA: LivePlayerState[] = [];
  private readonly aliveB: LivePlayerState[] = [];
  private playerAgentFitBonus: Record<string, number> = {};
  private mapUtility:Record<TeamSide,number>={A:0,B:0};
  private compositionRelaySec:Record<TeamSide,number>={A:0,B:0};
  private updateCompositionRelay(){
    const delta=this.mapUtility.A-this.mapUtility.B;
    const wait=(diff:number)=>Math.max(-.026,Math.min(.098,diff*(diff>0?.0105:.0033)));
    this.compositionRelaySec={A:wait(-delta),B:wait(delta)};
  }
  private droppedWeapons: DroppedWeapon[] = [];
  private readonly teamRecoveries = new Map<string, string>();
  private weaponRecovery?: Omit<RoundRecoveryCheckpoint, 'drops' | 'roundSec'>;
  private killFeed: KillFeedEvent[] = [];
  private commentaryFeed: CommentaryEntry[] = [];
  private abilityHighlights: { playerId: string; label: string }[] = [];
  private tracers: WeaponTracerEvent[] = [];
  private damagePopups: DamagePopupEvent[] = [];
  private positionCuts: Record<string, number> = {};
  private heatmapPoints: HeatmapKillPoint[] = [];
  private mapScoreRecords: MapScoreRecord[] = [];
  private tacticalMarkers: TacticalMarker[] = [];

  private priorMapsTotalsById: Map<string, SeriesPlayerTotals> = new Map();
  private killsInCurrentRoundByPlayer: Map<string, number> = new Map();
  private aceCandidateId?: string;
  private firstBloodTakenInRound = false;
  private activeClutch: ClutchState | null = null;
  private clutchWasActiveInRound = false;
  private winProbTeamA = 0.5;
  private povPlayerId: string | null = null;
  private manualPovLocked = false;
  private totalClockSec = 0;
  private lastRoundBanner: SimulationSnapshot['lastRoundBanner'] = null;
  private sideSwapBanner: SideSwapBannerState | null = null;
  private barrierDropBanner: { roundNumber: number; remainingSec: number } | null = null;
  private pendingAudioCues: SimAudioCue[] = [];
  private uidCounter = 0;
  private cachedTelestratorKey = '';
  private cachedTelestratorRoutes: TelestratorRoute[] = [];

  private timeoutsLeftA = 2;
  private timeoutsLeftB = 2;
  private activeTimeoutTeam: TeamSide | null = null;
  // Boolean (including false) = unspent preview. Older pending saves already reserved a timeout.
  private timeoutPreviewWasPaused?: boolean;
  private lastSelectedBuff: TimeoutBuffType | null = null;
  private autoCoachTimeout=false;
  private restoredOrderRound?:number;
  private timeoutBuffStateA: ActiveTimeoutBuffState | null = null;
  private timeoutBuffStateB: ActiveTimeoutBuffState | null = null;
  private isHighStakesMatch = false;
  private streakyStates: Record<string, StreakyRollState> = {};
  private teamAIglStats!: TeamIglStats;
  private teamBIglStats!: TeamIglStats;
  private roundStartCheckpoint: SerializedLiveMatchState | null = null;
  private isCareerMatchFlag = false;
  private readonly internationalExperience?: InternationalExperience;
  private internationalPressure?: ReadonlyMap<string,OpeningPressure>;
  private internationalPressureRows?: readonly OpeningPressure[];

  private readonly rules?: MatchRules;
  constructor(options: MatchSimulatorOptions) {
    this.rules = options.rules;
    this.matchId = options.matchId;
    this.historicalMapPool = options.restoreState?.historicalMapPool ?? options.historicalMapPool;
    // Combat and utility IDs share the checkpointed match sequence, including after a reload.
    this.combatResolver = new CombatResolver(
      new DamageAssists(allowRecentDamage(this.matchId, this.historicalMapPool)), prefix => this.nextId(prefix),
    );
    const matchTeam = (team: Team) => completeMapProfile(
      getTeamIgl(team) || team.designatedIglId || options.restoreState?.isCareerMatch ? pinTeamIgl(team) : team,
    );
    this.mapTeamA = this.baseTeamA = matchTeam(options.teamA);
    this.mapTeamB = this.baseTeamB = matchTeam(options.teamB);
    this.mapDrafts = canonicalSavedAgents(options.mapDrafts);
    const bans=options.restoreState?.bansBySide??options.bansBySide;
    if(bans)simulatorVetoReceipts.set(this,bans);
    if (this.mapDrafts?.some(row=>hasMapRotation(row) && !validMapRotation(this.baseTeamA,this.baseTeamB,row)))
      throw new Error('Invalid registered map lineup');
    const saved = options.restoreState;
    this.autoCoachTimeout=saved?.autoCoachTimeout===true;
    const drafted = this.mapDrafts?.some(hasMapRotation);
    const allPlayers = selectedMapPlayers(this.baseTeamA,this.baseTeamB,this.mapDrafts);
    const experience = saved ? saved.internationalExperience : options.internationalExperience;
    if (experience && validInternationalExperience(experience,allPlayers)) {
      this.internationalExperience = { event:experience.event, appearances:{...experience.appearances} };
    }
    if (options.seed !== undefined && options.rng) throw new Error('Provide seed or rng, not both');
    const owned = options.rng && 'state' in options.rng && typeof options.rng.state === 'function'
      ? options.rng.state() as number : undefined;
    const seed = saved?.seedKey ?? options.seed ?? owned ?? options.matchId;
    this.seedKey = String(seed);
    if (!saved && options.rng && owned === undefined) {
      // Legacy caller-controlled callbacks keep their exact draw order and original
      // replayable buy schedule. A closure is not portable; live games always use seed.
      this.rng = options.rng;
      this.readPrngState = () => 0x13579bdf;
    } else {
      const stream = createSeededRng(saved?.prngState ?? seed);
      this.rng = stream;
      this.readPrngState = stream.state;
    }
    this.utilityTickContext = { roster: this.rosterById, rng: this.rng };
    this.buyPhaseDurationSec = options.buyPhaseDurationSec ?? BUY_PHASE_DURATION_SEC;
    this.roundEndDurationSec = options.roundEndDurationSec ?? 3.0;
    this.scoreOnlyMap = options.scoreOnlyMap;
    this.controlledSide = options.controlledSide ?? 'A';
    this.isHighStakesMatch = Boolean(options.isHighStakesMatch);
    this.teamAIglStats = getTeamIglStats(this.teamA);
    this.teamBIglStats = getTeamIglStats(this.teamB);

    for (const team of [options.teamA, options.teamB]) {
      const participants = drafted ? allPlayers.filter(p=>p.teamId===team.id) : team.roster;
      // 士气 / 状态 / 化学反应只作用于本场运行时副本，绝不写回 Player 基础属性
      const modifiers = options.neutralMorale ? {} : resolveTeamMoraleModifiers({
        matchId: options.matchId,
        teamId: team.id,
        playerIds: participants.map((p) => p.id),
      });
      for (const p of participants) {
        const effective = applyMoraleModifiersToPlayer(p, modifiers[p.id]);
        this.rosterById[p.id] = effective;
        this.matchStyles.set(p.id, playerStyle(effective));
      }
    }

    if (options.restoreState) {
      this.bo3 = {
        ...options.restoreState.bo3,
        mapOrder: [...options.restoreState.bo3.mapOrder],
        mapScores: options.restoreState.bo3.mapScores.map((s) => ({ ...s })),
      };
      const curMapId =
        this.bo3.mapOrder[this.bo3.currentMapIndex] ?? 'abyss';
      this.validateMapOrder(this.bo3.mapOrder);
      this.selectMapLineups();
      if (drafted && saved?.players.length && !sameParticipants(mapParticipants(this.teamA,this.teamB),{
        A:saved.players.filter(p=>p.teamSide==='A').map(p=>p.playerId),
        B:saved.players.filter(p=>p.teamSide==='B').map(p=>p.playerId),
      })) throw new Error('Saved live players do not match the registered map lineup');
      this.currentMap = mapForTeams(MAPS_BY_ID[curMapId], this.teamA, this.teamB);
      // 旧档已打完的比分图不重开，也不生成虚假的场上数据。
      if (options.restoreState.awaitingConfirmation && options.restoreState.players.length === 0) {
        this.currentMap = { ...this.currentMap, scoreOnly: true };
      }
      this.applyRestoredState(options.restoreState);
      const { pendingTimeoutTeam, paused, simSpeed } = options.restoreState;
      this.paused = Boolean(paused);
      if (simSpeed === 0.5 || simSpeed === 1 || simSpeed === 2 || simSpeed === 4) this.simSpeed = simSpeed;
      if ((pendingTimeoutTeam === 'A' || pendingTimeoutTeam === 'B') && this.canAdvance()) {
        this.phaseBeforeTimeout = this.phase;
        this.phase = 'TACTICAL_TIMEOUT';
        this.paused = true;
        this.activeTimeoutTeam = pendingTimeoutTeam;
        const start=options.restoreState.pendingOrderRound;
        if(start===this.roundNumber || start===this.roundNumber+1)this.restoredOrderRound=start;
        this.timeoutPreviewWasPaused = options.restoreState.timeoutPreviewWasPaused;
        this.resumedWhiteboardTimeoutForNext = options.restoreState.whiteboardTimeoutForNext === true;
      }
      return;
    }

    const draftMaps =
      options.mapDrafts && options.mapDrafts.length > 0
        ? options.mapDrafts.map((d) => d.mapId)
        : undefined;
    const mapOrder =
      draftMaps ??
      (options.mapOrder && options.mapOrder.length > 0
        ? options.mapOrder
        : pickSeriesMaps(options.teamA, options.teamB, options.bestOf));

    if (options.bestOf === 1 && mapOrder.length !== 1) throw new Error('BO1 必须且只能选择一张地图');
    this.validateMapOrder(mapOrder);
    this.bo3 = {
      seriesId: options.matchId,
      bestOf: options.bestOf,
      currentMapIndex: 0,
      mapOrder,
      teamAMapsWon: 0,
      teamBMapsWon: 0,
      mapScores: mapOrder.map((mapId) => ({
        mapId,
        teamARounds: 0,
        teamBRounds: 0,
        winnerSide: null,
      })),
    };

    this.selectMapLineups();
    this.currentMap = mapForTeams(MAPS_BY_ID[mapOrder[0] ?? 'abyss'], this.teamA, this.teamB);
    this.teamARounds = options.initialScore?.teamARounds ?? 0;
    this.teamBRounds = options.initialScore?.teamBRounds ?? 0;
    this.startMap(options.initialScore?.roundNumber ?? 1);
  }

  public static restore(saved: SerializedLiveMatchState, scoreOnlyMap?: ScoreOnlyMap, neutralMorale = false, rules?: MatchRules): MatchSimulator {
    saved = canonicalSavedAgents(saved);
    return new MatchSimulator({
      matchId: saved.matchId, neutralMorale, rules,
      teamA: saved.teamA,
      teamB: saved.teamB,
      bestOf: saved.bestOf,
      mapOrder: saved.bo3.mapOrder,
      mapDrafts: saved.mapDrafts,
      controlledSide: saved.controlledSide,
      buyPhaseDurationSec: saved.buyPhaseDurationSec,
      roundEndDurationSec: saved.roundEndDurationSec,
      isHighStakesMatch: saved.isHighStakesMatch,
      restoreState: saved,
      scoreOnlyMap,
    });
  }

  private validateMapOrder(maps: MapId[]): void {
    if (maps.some((id) => !MAPS_BY_ID[id] || (MAPS_BY_ID[id].scoreOnly && !this.scoreOnlyMap))) {
      throw new Error('Cannot render a series with a score-only map');
    }
  }

  private selectMapLineups(): void {
    const draft = this.mapDrafts?.[this.bo3.currentMapIndex];
    const a = resolveMapTeam(this.baseTeamA,draft?.teamALineup);
    const b = resolveMapTeam(this.baseTeamB,draft?.teamBLineup);
    if (a!==this.mapTeamA) {
      this.mapTeamA=a;
      this.teamAIglStats=getTeamIglStats(a);
    }
    if (b!==this.mapTeamB) {
      this.mapTeamB=b;
      this.teamBIglStats=getTeamIglStats(b);
    }
  }

  /** 用户确认放弃当前图的未结算进度。走原混合系列赛的整图比分分支。 */
  public quickSettleMap(index: number): boolean {
    if (!this.scoreOnlyMap || this.bo3.currentMapIndex !== index || this.currentMap.scoreOnly ||
        this.phase === 'MATCH_END' || this.phase === 'TACTICAL_TIMEOUT' || this.hasMapWinner()) return false;
    this.currentMap = { ...this.currentMap, scoreOnly: true };
    this.heatmapPoints = this.heatmapPoints.filter(p => p.mapId !== this.currentMap.id);
    this.roundHistory = [];
    this.repeatCall = undefined;
    this.killFeed = [];
    this.lastRoundBanner = null;
    this.queuedOpening = undefined;
    this.queuedWhiteboard = undefined;
    // setupRound 在开局就记参赛回合，击杀等统计则只在整图打完后累计。
    for (const {playerId} of this.players) {
      const totals=this.priorMapsTotalsById.get(playerId);
      if (!totals || totals.roundsPlayed<=this.roundNumber) this.priorMapsTotalsById.delete(playerId);
      else totals.roundsPlayed-=this.roundNumber;
    }
    this.startMap(1);
    return true;
  }

  private startMap(roundNumber: number): void {
    this.initialAttackingSide = this.mapDrafts?.[this.bo3.currentMapIndex]?.startingAttackSide ?? 'A';
    this.timeoutsLeftA = 2;
    this.timeoutsLeftB = 2;
    this.activeTimeoutTeam = null;
    this.lastSelectedBuff = null;
    this.timeoutBuffStateA = null;
    this.timeoutBuffStateB = null;

    if (this.currentMap.scoreOnly && this.scoreOnlyMap) {
      const score = this.scoreOnlyMap(this.currentMap.id, this.initialAttackingSide, this.rng,this.teamA,this.teamB);
      this.teamARounds = score.teamAScore;
      this.teamBRounds = score.teamBScore;
      // 比分图可能直接结束系列赛。保留已累计的实况统计，不沿用上一图的场上状态。
      this.resetRoundState(score.teamAScore + score.teamBScore);
      this.players = [];
      this.povPlayerId = null;
      this.manualPovLocked = false;
      this.tracers = [];
      this.damagePopups = [];
      this.sideSwapBanner = null;
      this.barrierDropBanner = null;
      this.phaseTimeRemainingSec = 0;
      this.buyPhaseTotalSec = 0;
      this.addCommentary(`${this.currentMap.nameZh}比分模拟 ${score.teamAScore} : ${score.teamBScore}`, 'ROUND');
      this.recordMapScore(score);
      this.advanceSeries();
      return;
    }
    this.initMapPlayers();
    this.setupRound(roundNumber);
  }

  private nextId(prefix: string): string {
    this.uidCounter += 1;
    return `${prefix}-${this.uidCounter}`;
  }

  private addCommentary(
    text: string,
    category: CommentaryEntry['category'],
    importance: CommentaryEntry['importance'] = 'normal',
  ): void {
    this.commentaryFeed = [
      {
        id: this.nextId('comm'),
        timestampSec: Number(this.roundElapsedSec.toFixed(1)),
        roundNumber: this.roundNumber,
        text,
        category,
        importance,
      },
      ...this.commentaryFeed,
    ].slice(0, 40);
  }

  private initMapPlayers(): void {
    const draft = this.mapDrafts?.[this.bo3.currentMapIndex];
    const presetA = draftWithMapAgentPreset(this.teamA, this.currentMap.id, draft?.teamAAgents);
    const presetB = draftWithMapAgentPreset(this.teamB, this.currentMap.id, draft?.teamBAgents);
    const agentsA = presetA ?? { ...selectTeamAgents(this.teamA, this.currentMap.id), ...draft?.teamAAgents };
    const agentsB = presetB ?? { ...selectTeamAgents(this.teamB, this.currentMap.id), ...draft?.teamBAgents };

    this.mapUtility={A:coachVctUtility(this.teamA,vctTeamUtility(Object.values(agentsA),this.currentMap.id)),
      B:coachVctUtility(this.teamB,vctTeamUtility(Object.values(agentsB),this.currentMap.id))};
    this.updateCompositionRelay();
    this.playerAgentFitBonus = {};
    this.streakyStates = {};

    for (const [team, preset] of [[this.teamA, presetA], [this.teamB, presetB]] as const) {
      if (!preset) continue;
      const unmet = presetPoolConflicts(team, this.currentMap.id, preset);
      if (unmet.length) this.addCommentary(team.shortName + ' · ' + unmet.map(p => p.handle).join('、') +
        ' 的熟练英雄已被占用，使用本场临时补位，原预设不变。', 'TACTIC');
    }

    const rollA = rollMapTraitStates(this.teamA.roster, this.teamA.id, this.rng);
    const rollB = rollMapTraitStates(this.teamB.roster, this.teamB.id, this.rng);
    this.streakyStates = { ...rollA.states, ...rollB.states };
    for (const notice of [...rollA.commentary, ...rollB.commentary]) {
      this.addCommentary(notice.text, 'TACTIC', 'highlight');
    }

    const buildTeamPlayers = (
      team: Team,
      side: TeamSide,
      agentMap: Record<string, string>,
    ): LivePlayerState[] => {
      const hasCustomDraft = Boolean(
        side === 'A' ? presetA ?? draft?.teamAAgents : presetB ?? draft?.teamBAgents,
      );
      return team.roster.map((p, idx) => {
        const agentId = agentMap[p.id] ?? 'jett';
        this.playerAgentFitBonus[p.id] = hasCustomDraft
          ? simulationAgentFit(p, agentId, this.currentMap.id)
          : 0;
        const ultPts =
          AGENTS_BY_ID[agentId]?.abilities.find((a) => a.slot === 'X')
            ?.ultPoints ?? 8;

        const existingTotals = this.priorMapsTotalsById.get(p.id);
        if (!existingTotals) {
          this.priorMapsTotalsById.set(p.id, {
            playerId: p.id,
            handle: p.handle,
            teamSide: side,
            agentId,
            kills: 0,
            deaths: 0,
            assists: 0,
            damageDealt: 0,
            firstKills: 0,
            clutchesWon: 0,
            roundsPlayed: 0,
          });
        } else {
          existingTotals.agentId = agentId;
        }

        const spawn =
          side === this.initialAttackingSide
            ? this.currentMap.spawnZones.attack.defaultPositions[idx] ??
              this.currentMap.attackerSpawn
            : this.currentMap.spawnZones.defense.defaultPositions[idx] ??
              this.currentMap.defenderSpawn;

        return {
          playerId: p.id,
          handle: p.handle,
          teamSide: side,
          agentId,
          hp: 100,
          armor: 0,
          credits: 800,
          alive: true,
          kills: 0,
          deaths: 0,
          assists: 0,
          weaponId: 'classic',
          hasSpike: false,
          ultPoints: 0,
          maxUltPoints: ultPts,
          position: { ...spawn },
          facingRad: side === this.initialAttackingSide ? -Math.PI / 2 : Math.PI / 2,
          microCommand: 'AUTO',
          damageDealt: 0,
          firstKills: 0,
          clutchesWon: 0,
        };
      });
    };

    this.players = [
      ...buildTeamPlayers(this.teamA, 'A', agentsA),
      ...buildTeamPlayers(this.teamB, 'B', agentsB),
    ];
    this.players.forEach(initCombatScore);
    this.povPlayerId = this.players[0]?.playerId ?? null;
  }

  private computeAttackingSideForRound(roundNumber: number): TeamSide {
    const opposite: TeamSide = this.initialAttackingSide === 'A' ? 'B' : 'A';
    if (roundNumber <= HALF_ROUNDS) {
      return this.initialAttackingSide;
    }
    if (roundNumber <= HALF_ROUNDS * 2) {
      return opposite;
    }
    // Overtime: alternate every round (R25 = initialAtk, R26 = opp, ...)
    return (roundNumber - 25) % 2 === 0 ? this.initialAttackingSide : opposite;
  }

  private resetRoundState(roundNumber: number): void {
    this.coachOpening = undefined;
    this.whiteboard = undefined;
    this.roundNumber = roundNumber;
    this.attackingSide = this.computeAttackingSideForRound(roundNumber);
    this.roundElapsedSec = 0;
    this.acsRoundVerified = true;
    this.phaseTimeRemainingSec = ROUND_TIME_SEC;
    this.spikePlanted = false;
    this.spikeSite = null;
    this.spikePosition = null;
    this.spikeTimerSec = SPIKE_DURATION_SEC;
    this.droppedWeapons = [];
    this.teamRecoveries.clear();
    this.tacticalMarkers = [];
    this.firstBloodTakenInRound = false;
    this.activeClutch = null;
    this.clutchWasActiveInRound = false;
    this.killsInCurrentRoundByPlayer.clear();
    this.aceCandidateId = undefined;
    this.abilityHighlights = [];
    this.ultBadges = [];
    this.tracers = [];
    this.damagePopups = [];
    this.positionCuts = {};
    this.utilitySystem.resetRound();
    this.combatResolver.resetRound();
    if (this.currentMap.ledgeJumps) for (const p of this.players) delete p.ledgeJump;

    this.coachOverrides = {};
    this.teamTacticA = 'DEFAULT';
    this.teamTacticB = 'DEFAULT';
  }

  private script(side: TeamSide, attackers = this.attackingSide) {
    return scriptFor(side === 'A' ? this.teamA : this.teamB, this.currentMap.id,
      side === attackers ? 'attack' : 'defense');
  }

  private executeBuy(params: ExecuteBuyPhaseParams) {
    const script = this.script(params.side);
    const stats = params.side === 'A' ? this.teamAIglStats : this.teamBIglStats;
    // Both baselines are frozen before either team buys; do not expose opponent guns,
    // armor, quotes or purchase outcomes. The coach's explicit order wins.
    const opponent = params.side === 'A' ? 'B' : 'A';
    const opening = opponent === 'A' ? this.preBuyBaselineA : this.preBuyBaselineB;
    const round = params.roundNumber;
    const seed = params.side === 'A' ? this.pistolSeedA : this.pistolSeedB;
    const publicOpponentOpening = (params.overrideOrder ?? 'AUTO') === 'AUTO' && opening.length
      ? {
        averageCredits: opening.reduce((sum,p)=>sum+getRoundStartCredits(round,p.credits),0)/opening.length,
        wonPistolAndConversion: (round===3 || round===15) && this.lastRoundWinner===opponent &&
          this.roundHistory.some(r=>r.roundNumber===round-2 && r.winnerSide===opponent),
        roll: roundBuyRng(seed ^ 0x503d214b,round)(),
      } : undefined;
    return executeTeamBuyPhase({ ...params, mapId:this.currentMap.id, attacking:params.side===this.attackingSide,
      preferredSniper: script?.sniper, overrideOrder: iglBuyOrder(stats, params, script?.risk), publicOpponentOpening });
  }

  // Manual plans belong to this round only; queued timeout orders activate at the next setup.
  private coachInCharge(side: TeamSide): boolean {
    if (this.coachOverrides[side] || (side === 'A' ? this.teamTacticA : this.teamTacticB) !== 'DEFAULT') return true;
    if (side === this.controlledSide) {
      if (this.whiteboard?.orders.length) return true;
      if (this.coachOpening) for (const order of this.coachOpening.plan.orders) if (order.pose) return true;
    }
    for (const m of this.tacticalMarkers) if ((m.teamSide ?? 'A') === side) return true;
    return false;
  }

  private currentIglCall(): string | undefined {
    if (this.phase !== 'BUY_PHASE' && this.phase !== 'LIVE_ROUND' && this.phase !== 'POST_PLANT') return;
    const side = this.controlledSide;
    if (this.coachInCharge(side)) return '教练接管 · 本回合执行手动战术，下回合交回指挥';
    const call = this.tacticalAI.getIglCall(side, side === this.attackingSide);
    if (!call || this.phase !== 'BUY_PHASE') return call;
    const manual = (side === 'A' ? this.coachBuyOrderA : this.coachBuyOrderB) !== 'AUTO';
    if (manual || this.coachOpening?.plan.orders.some(o => o.buy)) return call + ' · 教练指定配装';
    const strategy = (side === 'A' ? this.teamAEconomy : this.teamBEconomy).buyStrategy;
    return call + (strategy === 'FORCE_BUY' ? ' · 本局强起' : strategy === 'HALF_BUY' ? ' · 经济半起' : '');
  }

  /** Both consumers read the same player and marker state in this tick. */
  private refreshTacticalCoachFlags(): void {
    const flags = this.tacticalCoachInCharge;
    flags.A = this.coachOverrides.A || this.teamTacticA !== 'DEFAULT';
    flags.B = this.coachOverrides.B || this.teamTacticB !== 'DEFAULT';
    if (!flags[this.controlledSide] &&
        (this.whiteboard?.orders.length || this.coachOpening?.plan.orders.some(o => o.pose))) flags[this.controlledSide] = true;
    const markers=this.tacticalMarkers;
    for(let i=0;i<markers.length;i++)flags[markers[i]!.teamSide??'A']=true;
  }

  private refreshInternationalPressure(): void {
    if (!this.internationalExperience) return;
    const rows = internationalPressureForRound(this.internationalExperience,[...this.teamA.roster,...this.teamB.roster],
      this.bo3.currentMapIndex,this.roundNumber);
    this.internationalPressureRows = rows.length ? rows : undefined;
    this.internationalPressure = rows.length ? new Map(rows.map(row=>[row.playerId,row])) : undefined;
  }

  private setupRound(roundNumber: number): void {
    this.resetRoundState(roundNumber);
    this.refreshInternationalPressure();
    if (roundNumber === 1 && this.internationalPressureRows) {
      const label = this.internationalExperience?.event === 'masters' ? '大师赛' : '全球冠军赛';
      const names = (kind:OpeningPressure['kind']) => this.internationalPressureRows!
        .filter(row=>row.kind === kind).map(row=>row.handle).join('、');
      const nervous = names('nerves'), composed = names('composed');
      if (nervous) this.addCommentary(label + '新人紧张 · ' + nervous +
        '，首图前 ' + LAN_OPENING_ROUNDS + ' 回合瞄准与接敌反应略受影响，随后恢复。','TACTIC','highlight');
      if (composed) this.addCommentary(label + '大场面稳住 · ' + composed +
        '，开局接敌稍快，不受新人紧张影响。','TACTIC');
    }
    this.coachBuyOrderA = this.nextRoundBuyOrderA;
    this.coachBuyOrderB = this.nextRoundBuyOrderB;
    this.nextRoundBuyOrderA = 'AUTO';
    this.nextRoundBuyOrderB = 'AUTO';
    // Reversible side streams branch from this exact cursor, never from UI timing.
    const state = this.readPrngState();
    this.pistolSeedA = (state ^ seedWord(`${this.seedKey}:${this.currentMap.id}:A:${roundNumber}`)) >>> 0;
    this.pistolSeedB = (state ^ seedWord(`${this.seedKey}:${this.currentMap.id}:B:${roundNumber}`)) >>> 0;

    // Halftime & OT resets (loss streak & VCT timeout quota)
    if (roundNumber === 1 || roundNumber === 13 || roundNumber >= 25) {
      this.lossStreakA = 0;
      this.lossStreakB = 0;
      if (roundNumber === 13) {
        this.lastRoundWinner = null;
        this.timeoutsLeftA = 2;
        this.timeoutsLeftB = 2;
      } else if (roundNumber === 25) {
        this.timeoutsLeftA += 1;
        this.timeoutsLeftB += 1;
      }
    }

    // Reset per-round micro orders to AUTO at round start
    for (const p of this.players) {
      p.microCommand = 'AUTO';
    }

    // Run Economy & Buy Phase (preserve pre-buy baselines so coach can re-buy during BUY_PHASE)
    const teamAPlayers = this.players.filter((p) => p.teamSide === 'A');
    const teamBPlayers = this.players.filter((p) => p.teamSide === 'B');
    this.preBuyBaselineA = teamAPlayers.map((p) => ({
      ...p,
      position: { ...p.position },
      utilityCharges: p.utilityCharges ? { ...p.utilityCharges } : undefined,
    }));
    this.preBuyBaselineB = teamBPlayers.map((p) => ({
      ...p,
      position: { ...p.position },
      utilityCharges: p.utilityCharges ? { ...p.utilityCharges } : undefined,
    }));

    const buyA = this.executeBuy({
      players: teamAPlayers,
      rosterById: this.rosterById,
      side: 'A',
      roundNumber,
      ownScore: this.teamARounds,
      oppScore: this.teamBRounds,
      lossStreak: this.lossStreakA,
      wonPreviousRound: this.lastRoundWinner === 'A',
      overrideOrder: this.coachBuyOrderA,
      rng: roundBuyRng(this.pistolSeedA, roundNumber),
    });
    const buyB = this.executeBuy({
      players: teamBPlayers,
      rosterById: this.rosterById,
      side: 'B',
      roundNumber,
      ownScore: this.teamBRounds,
      oppScore: this.teamARounds,
      lossStreak: this.lossStreakB,
      wonPreviousRound: this.lastRoundWinner === 'B',
      overrideOrder: this.coachBuyOrderB,
      rng: roundBuyRng(this.pistolSeedB, roundNumber),
    });

    this.teamAEconomy = buyA.economy;
    this.teamBEconomy = buyB.economy;

    if (this.lossStreakA >= 3 && this.teamAIglStats.iglPlayer) {
      const adaptPct = Math.round(
        getIglModifiersSummary(this.teamAIglStats).midGameAdaptation * 100,
      );
      this.addCommentary(
        `[指挥调整] ${this.teamA.shortName} 指挥 ${this.teamAIglStats.iglPlayer.handle} 连败后读懂对手习惯，开启中局反制 (${adaptPct >= 0 ? '+' : ''}${adaptPct}%)！`,
        'TACTIC',
        'highlight',
      );
    }
    if (this.lossStreakB >= 3 && this.teamBIglStats.iglPlayer) {
      const adaptPct = Math.round(
        getIglModifiersSummary(this.teamBIglStats).midGameAdaptation * 100,
      );
      this.addCommentary(
        `[指挥调整] ${this.teamB.shortName} 指挥 ${this.teamBIglStats.iglPlayer.handle} 连败后读懂对手习惯，开启中局反制 (${adaptPct >= 0 ? '+' : ''}${adaptPct}%)！`,
        'TACTIC',
        'highlight',
      );
    }
    if (roundNumber === 13 || roundNumber === 25) {
      for (const pl of [...this.teamA.roster, ...this.teamB.roster]) {
        if (hasTrait(pl, 'slow_starter')) {
          this.addCommentary(
            formatTraitCommentary(
              'slow_starter',
              pl.handle,
              roundNumber === 25 ? '加时赛状态彻底拉满 (+4)！' : '进入下半场越打越稳 (+2)！',
            ),
            'ROUND',
            'normal',
          );
        }
      }
    }
    if (this.teamARounds >= 12 || this.teamBRounds >= 12 || roundNumber === 25) {
      for (const pl of [...this.teamA.roster, ...this.teamB.roster]) {
        if (hasTrait(pl, 'big_game')) {
          this.addCommentary(
            formatTraitCommentary('big_game', pl.handle, '迎来关键局大心脏加持（全分项 +3）！'),
            'ROUND',
            'highlight',
          );
        }
      }
    }

    const merged = [...buyA.players, ...buyB.players];
    this.players = merged;
    this.barrierDropBanner = null;

    const atkTeam = this.attackingSide === 'A' ? this.teamA : this.teamB;
    const defTeam = this.attackingSide === 'A' ? this.teamB : this.teamA;

    const plan = this.tacticalAI.initRound({
      map: this.currentMap,
      players: this.players,
      rosterById: this.rosterById,
      matchStyles: this.matchStyles,
      attackingSide: this.attackingSide,
      roundNumber,
      teamAScore: this.teamARounds,
      teamBScore: this.teamBRounds,
      attackingMastery: atkTeam.mapMastery[this.currentMap.id] ?? 80,
      defendingMastery: defTeam.mapMastery[this.currentMap.id] ?? 80,
      attackScript: scriptFor(atkTeam, this.currentMap.id, 'attack'),
      defenseScript: scriptFor(defTeam, this.currentMap.id, 'defense'),
      attackingStyleRating: atkTeam.attackRating + this.mapUtility[this.attackingSide] - this.mapUtility[this.attackingSide==='A'?'B':'A'],
      defendingStyleRating: defTeam.defenseRating + this.mapUtility[this.attackingSide==='A'?'B':'A'] - this.mapUtility[this.attackingSide],
      recentAttacks: this.roundHistory.filter(r => r.attackingSide === this.attackingSide),
      captains: { A: this.teamAIglStats, B: this.teamBIglStats },
      callSeed: this.seedKey,
      rng: this.rng,
    });

    // Place attackers & defenders behind their respective Buy Barriers at authentic prep spots
    const atkSpots = this.currentMap.buyBarriers.attackPrepSpots ?? [];
    const defSpots = this.currentMap.buyBarriers.defensePrepSpots ?? [];
    const staging = this.tacticalAI.stageAttackers(this.currentMap, this.players.filter(p =>
      p.teamSide === this.attackingSide), this.attackingSide);
    const usedAtkSpots = new Set<string>();
    const usedDefSpots = new Set<string>();
    const hasAtkMidSpot = atkSpots.some((s) => s.zone === 'Mid');
    let atkFallbackIdx = 0;
    let defFallbackIdx = 0;

    for (const p of this.players) {
      const isAtk = p.teamSide === this.attackingSide;
      if (isAtk) {
        const role = plan.attackerRoles.get(p.playerId) ?? 'SUPPORT';
        const preferredZone =
          role === 'LURK'
            ? plan.secondarySite
            : role === 'SUPPORT' && hasAtkMidSpot
              ? 'Mid'
              : plan.targetSite;
        const chosenSpot = staging?.get(p.playerId) ??
          atkSpots.find((s) => s.zone === preferredZone && !usedAtkSpots.has(s.id)) ??
          atkSpots.find((s) => s.zone === plan.targetSite && !usedAtkSpots.has(s.id)) ??
          atkSpots.find((s) => !usedAtkSpots.has(s.id));

        if (chosenSpot) {
          usedAtkSpots.add(chosenSpot.id);
          p.position = { ...chosenSpot.position };
          p.facingRad = chosenSpot.facingRad;
        } else {
          const fallback =
            this.currentMap.buyBarriers.attackPrepPositions[atkFallbackIdx] ??
            this.currentMap.spawnZones.attack.defaultPositions[atkFallbackIdx] ??
            this.currentMap.attackerSpawn;
          p.position = { ...fallback };
          p.facingRad = -Math.PI / 2;
        }
        atkFallbackIdx += 1;
        p.aiState = undefined;
        p.intentLabel = '备战购买 · 屏障后待命';
      } else {
        const assignedZone = plan.defenderAssignedSites.get(p.playerId) ?? this.currentMap.sites[0]!;
        const chosenSpot =
          defSpots.find((s) => s.zone === assignedZone && !usedDefSpots.has(s.id)) ??
          defSpots.find((s) => !usedDefSpots.has(s.id));

        if (chosenSpot) {
          usedDefSpots.add(chosenSpot.id);
          p.position = { ...chosenSpot.position };
          p.facingRad = chosenSpot.facingRad;
        } else {
          const fallback =
            this.currentMap.buyBarriers.defensePrepPositions[defFallbackIdx] ??
            this.currentMap.spawnZones.defense.defaultPositions[defFallbackIdx] ??
            this.currentMap.defenderSpawn;
          p.position = { ...fallback };
          p.facingRad = Math.PI / 2;
        }
        defFallbackIdx += 1;
        p.aiState = undefined;
        p.intentLabel =
          assignedZone === 'Mid'
            ? '备战购买 · 中路屏障后布防'
            : `备战购买 · ${assignedZone} 区屏障后布防`;
      }

      // Actual buy-phase staging, including AI, must remain in the closed side region.
      const legalPose = openingRegion(this.currentMap,isAtk).snap(p.position);
      if (legalPose) p.position = legalPose;
      const st = this.priorMapsTotalsById.get(p.playerId);
      if (st) st.roundsPlayed += 1;
    }

    const repeat = this.repeatCall;
    if (repeat && roundNumber <= repeat.last && repeat.attack === (this.attackingSide === repeat.side)) {
      this.setTeamTactic(repeat.side, repeat.tactic, repeat.last-roundNumber+1);
    } else this.repeatCall = undefined;
    const queued = this.queuedOpening;
    this.queuedOpening = undefined;
    if (queued?.mapId === this.currentMap.id && queued.roundNumber === roundNumber &&
        queued.attacking === (this.attackingSide === this.controlledSide)) {
      this.updateOpening(queued, true);
    }
    const whiteboard = this.queuedWhiteboard;
    this.queuedWhiteboard = undefined;
    if (whiteboard?.mapId === this.currentMap.id && whiteboard.roundNumber === roundNumber &&
        whiteboard.attacking === (this.attackingSide === this.controlledSide)) this.whiteboard = whiteboard;
    this.tacticalAI.syncPositionsToCurrent(this.players);

    // Reset baseline live win probability based on map side bias & team mastery/style
    this.winProbTeamA = this.computeBaselineWinProbA();
    if (roundNumber === 13) {
      const h1A = this.roundHistory.filter((r) => r.roundNumber <= 12 && r.winnerSide === 'A').length;
      const h1B = this.roundHistory.filter((r) => r.roundNumber <= 12 && r.winnerSide === 'B').length;
      this.sideSwapBanner = {
        kind: 'HALFTIME',
        roundNumber: 13,
        half1ScoreA: h1A,
        half1ScoreB: h1B,
        newAttackingShortName: atkTeam.shortName,
        newDefendingShortName: defTeam.shortName,
      };
      this.addCommentary(
        `【HALFTIME · 攻防互换 / SIDE SWAP】上半场战罢 (${h1A} : ${h1B})！第 13 回合起 ${atkTeam.shortName} 转攻、${defTeam.shortName} 转守，双方经济重置 800 手枪局、大招清零！`,
        'ROUND',
        'highlight',
      );
    } else if (roundNumber === 25) {
      this.sideSwapBanner = {
        kind: 'OVERTIME',
        roundNumber: 25,
        half1ScoreA: this.teamARounds,
        half1ScoreB: this.teamBRounds,
        newAttackingShortName: atkTeam.shortName,
        newDefendingShortName: defTeam.shortName,
      };
      this.addCommentary(
        `【OVERTIME 加时赛】12-12 战平进入加时！全员固定 $5000 经济，每回合严格攻防互换（本局 ${atkTeam.shortName} 先攻）！`,
        'ROUND',
        'highlight',
      );
    } else {
      this.sideSwapBanner = null;
    }

    const roundLabel =
      roundNumber === 1
        ? '上半场手枪局'
        : roundNumber === 13
          ? '攻防互换下半场手枪局'
          : roundNumber >= 25
            ? `加时赛第 ${roundNumber - 24} 局`
            : `第 ${roundNumber} 回合`;
    this.addCommentary(
      `[${roundLabel}] ${atkTeam.shortName} 进攻 ${this.currentMap.nameZh}，战术意向指向 ${plan.targetSite} 区。`,
      'TACTIC',
      roundNumber === 1 || roundNumber === 13 || roundNumber >= 25 ? 'highlight' : 'normal',
    );

    if (this.buyPhaseDurationSec > 0) {
      this.phase = 'BUY_PHASE';
      this.buyPhaseTotalSec = this.buyPhaseDurationSec;
      this.phaseTimerSec = this.buyPhaseDurationSec;
    } else {
      this.phase = 'LIVE_ROUND';
      this.buyPhaseTotalSec = 0;
      this.phaseTimerSec = 0;
      this.announceCounterBuys();
    }
    this.captureRoundStartCheckpoint();
  }

  public setSimSpeed(speed: SimSpeed): void {
    this.simSpeed = speed;
  }

  public setPaused(paused: boolean): void {
    if (this.phase === 'TACTICAL_TIMEOUT') return;
    this.paused = paused;
  }

  public setPovPlayer(playerId: string | null, isManual = true): void {
    if (isManual) {
      if (playerId !== null) {
        this.povPlayerId = playerId;
      }
      this.manualPovLocked = playerId !== null;
    } else {
      if (playerId !== null) {
        this.povPlayerId = playerId;
      }
      this.manualPovLocked = false;
    }
  }

  public setPlayerMicroCommand(playerId: string, command: MicroCommandType): void {
    const p = this.players.find((pl) => pl.playerId === playerId);
    if (p) {
      p.microCommand = command;
    }
    const base =
      this.preBuyBaselineA.find((pl) => pl.playerId === playerId) ??
      this.preBuyBaselineB.find((pl) => pl.playerId === playerId);
    if (base) {
      base.microCommand = command;
    }
  }

  /** 战斗已经开始后的暂停只能操作下一回合，不可改活局坐标或余额。 */
  public getCoachBoard(forWhiteboard = false): CoachBoard | null {
    if (this.currentMap.scoreOnly || this.hasMapWinner()) return null;
    const timeout = this.phase === 'TACTICAL_TIMEOUT' && this.activeTimeoutTeam === this.controlledSide;
    if (this.phase !== 'BUY_PHASE' && !timeout) return null;
    const next = timeout && (this.phaseBeforeTimeout !== 'BUY_PHASE' || this.orderRound()>this.roundNumber ||
      (forWhiteboard && this.resumedWhiteboardTimeoutForNext));
    if (next) {
      const round = this.roundNumber + 1;
      return makeCoachBoard(this.currentMap, this.computeAttackingSideForRound(round) === this.controlledSide,
        round, this.players.filter(p => p.teamSide === this.controlledSide), this.rosterById, undefined,
        this.queuedOpening?.orders ?? [], this.phaseBeforeTimeout !== 'ROUND_END',
        this.script(this.controlledSide, this.computeAttackingSideForRound(round))?.sniper);
    }
    const defaults = this.coachOpening?.defaults ??
      defaultOpening(this.players.filter(p => p.teamSide === this.controlledSide));
    return makeCoachBoard(this.currentMap, this.attackingSide === this.controlledSide, this.roundNumber,
      this.controlledSide === 'A' ? this.preBuyBaselineA : this.preBuyBaselineB,
      this.rosterById, structuredClone(defaults), this.coachOpening?.plan.orders ?? [], false,
      this.script(this.controlledSide)?.sniper);
  }

  public setCoachPlan(plan: CoachPlan): boolean {
    const board = this.getCoachBoard();
    if (!board || plan.mapId !== board.mapId || plan.roundNumber !== board.roundNumber ||
        plan.attacking !== board.attacking) return false;
    if (board.next) {
      const valid = validateOpening(this.currentMap, board, plan.orders);
      if (!valid) return false;
      this.queuedOpening = valid.orders.length ? {
        mapId: board.mapId, roundNumber: board.roundNumber, attacking: board.attacking, orders: valid.orders,
      } : undefined;
      return true;
    }
    if (!this.updateOpening(plan)) return false;
    this.tacticalAI.syncPositionsToCurrent(this.players);
    this.cachedTelestratorKey = '';
    this.winProbTeamA = this.computeBaselineWinProbA();
    this.captureRoundStartCheckpoint();
    return true;
  }

  public getWhiteboard(): WhiteboardState | null {
    const coach = this.getCoachBoard(true);
    if (!coach) return null;
    const { mapId, attacking, roundNumber, next } = coach;
    const active = next ? this.queuedWhiteboard : this.whiteboard;
    const orders = active?.mapId === mapId && active.roundNumber === roundNumber &&
      active.attacking === attacking ? structuredClone(active.orders) : [];
    return { mapId, attacking, roundNumber, next, orders, players: coach.players.map(row => {
      const live = this.players.find(p => p.playerId === row.playerId)!;
      const pose = coach.orders.find(o => o.playerId === row.playerId)?.pose ?? row.autoPose;
      return {
        playerId: row.playerId, agentId: row.agentId, handle: row.handle,
        position: { ...(next ? pose.position : live.position) },
        utilityCharges: next ? undefined : { ...live.utilityCharges },
      };
    }) };
  }

  public setWhiteboard(plan: WhiteboardPlan): string | null {
    const board = this.getWhiteboard();
    if (!board || plan.mapId !== board.mapId || plan.roundNumber !== board.roundNumber ||
        plan.attacking !== board.attacking) return '只能布置当前买枪回合，或我方暂停显示的下一回合。';
    const error = validateWhiteboard(this.currentMap, board, plan.orders);
    if (error) return error;
    const { mapId, roundNumber, attacking, orders } = plan;
    const accepted = orders.length ? structuredClone({ mapId, roundNumber, attacking, orders }) : undefined;
    if (board.next) this.queuedWhiteboard = accepted;
    else {
      this.whiteboard = accepted;
      this.captureRoundStartCheckpoint();
    }
    return null;
  }

  private updateOpening(plan: CoachPlan, fromQueue = false): boolean {
    const players = this.players.filter(p => p.teamSide === this.controlledSide);
    const defaults = this.coachOpening?.defaults ?? defaultOpening(players);
    const board = makeCoachBoard(this.currentMap, this.attackingSide === this.controlledSide, this.roundNumber,
      this.controlledSide === 'A' ? this.preBuyBaselineA : this.preBuyBaselineB, this.rosterById, defaults, [], false,
      this.script(this.controlledSide)?.sniper);
    const valid = validateOpening(this.currentMap, board, plan.orders, fromQueue);
    if (!valid) return false;
    if (valid.skipped.length) {
      this.addCommentary('下回合预案不符合实际预算或站位，改用自动：' + valid.skipped.join('、'), 'TACTIC');
    }
    applyOpening(players, defaults, valid.orders, valid.quotes);
    this.tacticalAI.setFormation(valid.orders, board.attacking, this.currentMap);
    this.coachOpening = valid.orders.length ? {
      defaults,
      plan: { mapId: board.mapId, roundNumber: board.roundNumber, attacking: board.attacking, orders: valid.orders },
    } : undefined;
    Object.assign(this.controlledSide === 'A' ? this.teamAEconomy : this.teamBEconomy, teamBuyTotals(players));
    return true;
  }

  public setCoachBuyOrder(
    side: TeamSide,
    order: CoachBuyOrder,
    applyNextRoundIfLive = true,
  ): boolean {
    const team = side === 'A' ? this.teamA : this.teamB;
    const labelMap: Record<CoachBuyOrder, string> = {
      AUTO: '自动 AUTO',
      FULL_BUY: '全起 FULL BUY',
      FORCE_BUY: '强起 FORCE BUY',
      HALF_BUY: '半起 SEMI',
      ECO: '存钱 ECO',
    };

    if (this.phase === 'BUY_PHASE') {
      const baseline = side === 'A' ? this.preBuyBaselineA : this.preBuyBaselineB;
      if (baseline.length === 0) return false;
      const seedForSide = side === 'A' ? this.pistolSeedA : this.pistolSeedB;
      const rebuy = this.executeBuy({
        players: baseline.map((p) => ({
          ...p,
          position: { ...p.position },
          utilityCharges: p.utilityCharges ? { ...p.utilityCharges } : undefined,
        })),
        rosterById: this.rosterById,
        side,
        roundNumber: this.roundNumber,
        ownScore: side === 'A' ? this.teamARounds : this.teamBRounds,
        oppScore: side === 'A' ? this.teamBRounds : this.teamARounds,
        lossStreak: side === 'A' ? this.lossStreakA : this.lossStreakB,
        wonPreviousRound: this.lastRoundWinner === side,
        overrideOrder: order,
        rng: roundBuyRng(seedForSide, this.roundNumber),
      });

      // 团队改购改变了代买人的余款；不可让自动方案挤掉已提交的手动单。
      if (side === this.controlledSide && this.coachOpening?.plan.orders.some(o => o.buy?.primaryPayerId)) {
        const board = makeCoachBoard(this.currentMap, this.attackingSide === side,
          this.roundNumber, baseline, this.rosterById, defaultOpening(rebuy.players), [], false, this.script(side)?.sniper);
        if (!validateOpening(this.currentMap, board, this.coachOpening.plan.orders)) return false;
      }
      if (side === 'A') this.coachBuyOrderA = order;
      else this.coachBuyOrderB = order;
      if (side === 'A') this.teamAEconomy = rebuy.economy;
      else this.teamBEconomy = rebuy.economy;

      const updatedMap = new Map(rebuy.players.map((p) => [p.playerId, p]));
      this.players = this.players.map((cur) => {
        const nextP = updatedMap.get(cur.playerId);
        if (!nextP) return cur;
        return {
          ...nextP,
          position: { ...cur.position },
          facingRad: cur.facingRad,
          microCommand: cur.microCommand,
          aiState: cur.aiState,
          intentLabel: cur.intentLabel,
          hasSpike: cur.hasSpike,
        };
      });
      if (side === this.controlledSide && this.coachOpening) {
        // 团队改购只更新自动方案；手动名单及其开局姿态优先。
        for (const ai of this.coachOpening.defaults) {
          ai.buyDetail = updatedMap.get(ai.playerId)!.buyDetail!;
        }
        this.updateOpening(this.coachOpening.plan);
      }
      this.winProbTeamA = this.computeBaselineWinProbA();
      this.addCommentary(
        `教练经济指令生效：${team.shortName} 本回合即时调整为【${labelMap[order]}】！`,
        'TACTIC',
        'highlight',
      );
      this.captureRoundStartCheckpoint();
      return true;
    }

    if (applyNextRoundIfLive) {
      if (side === 'A') this.nextRoundBuyOrderA = order;
      else this.nextRoundBuyOrderB = order;
      this.addCommentary(
        `教练已预设 ${team.shortName} 下回合经济策略：【${labelMap[order]}】`,
        'TACTIC',
        'normal',
      );
      return true;
    }
    return false;
  }

  public setTeamTactic(side: TeamSide, tactic: TeamTacticCommand, rounds = 1): void {
    if (rounds > 1 && tactic !== 'DEFAULT') {
      this.repeatCall = {side,tactic,attack:side===this.attackingSide,last:this.roundNumber+Math.min(3,rounds)-1};
    } else if (this.repeatCall?.side === side) this.repeatCall = undefined;
    this.coachOverrides[side] = true;
    if (side === 'A') this.teamTacticA = tactic;
    else this.teamTacticB = tactic;
    const callingStat =
      side === 'A' ? this.teamAIglStats.calling : this.teamBIglStats.calling;
    this.tacticalAI.setTeamTactic(
      side,
      tactic,
      this.currentMap,
      this.players,
      this.attackingSide,
      this.roundElapsedSec,
      this.spikePlanted,
      callingStat,
    );
    this.cachedTelestratorKey = '';
    const team = side === 'A' ? this.teamA : this.teamB;
    const names: Record<TeamTacticCommand, string> = {
      DEFAULT: '默认控图 Default',
      EXECUTE_A: 'A 区烟闪爆弹 Execute A',
      EXECUTE_B: 'B 区烟闪爆弹 Execute B',
      EXECUTE_C: 'C 区烟闪爆弹 Execute C',
      FAKE_ROTATE: '假打转点 Fake & Rotate',
      AGGRO_INFO: '前压抢信息 Aggro Info',
      SAVE: '保枪存经济 Save',
    };
    this.addCommentary(
      `🎙️ ${team.shortName} 教练下达全队战术：【${names[tactic]}】！`,
      'TACTIC',
      'highlight',
    );
    if (this.phase === 'BUY_PHASE') {
      this.captureRoundStartCheckpoint();
    }
  }

  public applyPlaybook(side: TeamSide, playbook: TacticalPlaybook): string | null {
    if (playbook.whiteboard) {
      const board = side === this.controlledSide ? this.getWhiteboard() : null;
      if (!board) return '画板战术只能在买枪期或我方战术暂停套用。';
      const preset = adaptWhiteboardPlaybook(playbook, board);
      if (!preset) return '这套画板战术与本图、攻守或当前阵容不符。';
      const error = this.setWhiteboard({ ...board, orders: preset.orders });
      if (error) return error;
      this.addCommentary('套用画板「' + playbook.name + '」' +
        (preset.skipped.length ? ' · 已略过' + preset.skipped.join('、') : ''), 'TACTIC');
      return null;
    }
    const resolvedTactic: TeamTacticCommand =
      playbook.teamTactic ??
      (playbook.targetSite === 'C'
        ? 'EXECUTE_C'
        : playbook.targetSite === 'B'
          ? 'EXECUTE_B'
          : playbook.targetSite === 'A'
            ? 'EXECUTE_A'
            : 'DEFAULT');

    this.coachOverrides[side] = true;
    if (side === 'A') this.teamTacticA = resolvedTactic;
    else this.teamTacticB = resolvedTactic;

    const callingStat =
      side === 'A' ? this.teamAIglStats.calling : this.teamBIglStats.calling;
    this.tacticalAI.applyPlaybook(
      side,
      playbook,
      this.currentMap,
      this.players,
      this.attackingSide,
      this.roundElapsedSec,
      this.spikePlanted,
      callingStat,
    );
    for (const p of this.players.filter((pl) => pl.teamSide === side)) {
      const base =
        this.preBuyBaselineA.find((b) => b.playerId === p.playerId) ??
        this.preBuyBaselineB.find((b) => b.playerId === p.playerId);
      if (base) base.microCommand = p.microCommand;
    }
    this.cachedTelestratorKey = '';
    const team = side === 'A' ? this.teamA : this.teamB;
    this.addCommentary(
      `📋 ${team.shortName} 调用绝活战术本：【${playbook.name}】！`,
      'TACTIC',
      'highlight',
    );
    if (this.phase === 'BUY_PHASE') {
      this.captureRoundStartCheckpoint();
    }
    return null;
  }

  public addTacticalMarker(marker: TacticalMarker): void {
    const snapped = findNearestWalkablePoint(this.currentMap, marker.position, 2) ?? marker.position;
    const side = marker.teamSide ?? this.controlledSide;
    const sanitized: TacticalMarker = {
      ...marker,
      teamSide: side,
      position: snapped,
    };
    this.tacticalMarkers = [
      ...this.tacticalMarkers.filter(
        (m) =>
          !(
            m.targetPlayerId === sanitized.targetPlayerId &&
            (m.teamSide ?? 'A') === side
          ),
      ),
      sanitized,
    ];
    if (sanitized.targetPlayerId === 'TEAM' && side === this.attackingSide && !this.spikePlanted) {
      const nearestSite = [...this.currentMap.siteZones].sort(
        (a, b) =>
          Math.hypot(a.center.x - snapped.x, a.center.y - snapped.y) -
          Math.hypot(b.center.x - snapped.x, b.center.y - snapped.y),
      )[0];
      if (
        nearestSite &&
        Math.hypot(nearestSite.center.x - snapped.x, nearestSite.center.y - snapped.y) < 165
      ) {
        this.tacticalAI.getPlan().targetSite = nearestSite.site;
      }
    }
    this.cachedTelestratorKey = '';
    if (this.phase === 'BUY_PHASE') {
      this.captureRoundStartCheckpoint();
    }
  }

  public clearTacticalMarkers(side?: TeamSide): void {
    if (!side) {
      this.tacticalMarkers = [];
    } else {
      this.tacticalMarkers = this.tacticalMarkers.filter(
        (m) => (m.teamSide ?? 'A') !== side,
      );
    }
    this.cachedTelestratorKey = '';
    if (this.phase === 'BUY_PHASE') {
      this.captureRoundStartCheckpoint();
    }
  }

  /** Preview freezes the same phase as a timeout, without spending or announcing it. */
  public setAutoCoachTimeout(enabled:boolean) { this.autoCoachTimeout=enabled; }
  private coachTimeoutAfterLosses() {
    if(!this.autoCoachTimeout||this.roundHistory.length<3)return;
    const side=this.controlledSide, team=side==='A'?this.teamA:this.teamB;
    const coach=coachFor(team);
    const opponent=side==='A'?'B':'A';
    // A fresh three-round loss streak, not every subsequent loss in the same run.
    const recent=this.roundHistory.slice(-4);
    if(!coach||!recent.slice(-3).every(r=>r.winnerSide===opponent)||(recent.length===4&&recent[0]?.winnerSide===opponent))return;
    const active=side==='A'?this.timeoutBuffStateA:this.timeoutBuffStateB;
    if(active||!this.requestTacticalTimeout(side))return;
    const tempo=coach.style==='体系'||coach.style==='应变';
    this.applyTimeoutBuff(side, !tempo?'CLUTCH_COMPOSURE':
      side===this.attackingSide?'UTILITY_SYNC':'PISTOL_EXECUTE_BOOST', true);
    this.addCommentary('主教练 '+coach.name+' · 连丢三分，自动暂停调整。','TACTIC','highlight');
  }

  public previewTacticalTimeout(side: TeamSide): boolean {
    if (this.phase === 'MATCH_END' || this.phase === 'TACTICAL_TIMEOUT') {
      return false;
    }
    const left = side === 'A' ? this.timeoutsLeftA : this.timeoutsLeftB;
    if (left <= 0 || (side==='A'?this.timeoutBuffStateA:this.timeoutBuffStateB) ||
        (this.phase==='ROUND_END' && this.hasMapWinner())) return false;

    this.timeoutPreviewWasPaused = this.paused;
    this.phaseBeforeTimeout = this.phase;
    this.phase = 'TACTICAL_TIMEOUT';
    this.paused = true;
    this.activeTimeoutTeam = side;
    return true;
  }

  /** Confirmed requests (including legacy replay callers) reserve their turn immediately. */
  public requestTacticalTimeout(side: TeamSide): boolean {
    if (!this.previewTacticalTimeout(side)) return false;
    this.spendTimeout(side);
    return true;
  }

  private spendTimeout(side: TeamSide) {
    if (side === 'A') this.timeoutsLeftA -= 1;
    else this.timeoutsLeftB -= 1;
    this.timeoutPreviewWasPaused = undefined;
    const team = side === 'A' ? this.teamA : this.teamB;
    this.addCommentary(
      `⏸️ ${team.shortName} 请求了战术暂停！（剩余 ${side === 'A' ? this.timeoutsLeftA : this.timeoutsLeftB} 次）`,
      'TACTIC',
      'highlight',
    );
  }

  public cancelTacticalTimeout(side: TeamSide): boolean {
    if (this.phase !== 'TACTICAL_TIMEOUT' || this.activeTimeoutTeam !== side) return false;
    // An old session may already have reserved this turn before the player saw the cards.
    if (this.timeoutPreviewWasPaused === undefined) {
      if (side === 'A') this.timeoutsLeftA += 1;
      else this.timeoutsLeftB += 1;
    }
    this.leaveTimeout(this.timeoutPreviewWasPaused ?? false);
    return true;
  }

  private leaveTimeout(paused: boolean) {
    this.phase = this.phaseBeforeTimeout;
    this.paused = paused;
    this.activeTimeoutTeam = null;
    this.timeoutPreviewWasPaused = undefined;
    this.resumedWhiteboardTimeoutForNext = false;
    this.restoredOrderRound=undefined;
  }

  private orderRound() {
    if(this.restoredOrderRound)return this.restoredOrderRound;
    const opening = this.phaseBeforeTimeout==='BUY_PHASE' ||
      (this.phaseBeforeTimeout==='LIVE_ROUND' && this.roundElapsedSec===0);
    return this.roundNumber + Number(!opening || this.resumedWhiteboardTimeoutForNext);
  }

  private runningOrder(side: TeamSide) {
    const state = side==='A' ? this.timeoutBuffStateA : this.timeoutBuffStateB;
    if (!state || (state.startsAt ?? 0)>this.roundNumber) return null;
    return state.buff;
  }

  public applyTimeoutBuff(side: TeamSide, buff: TimeoutBuffType, delegated=false): void {
    if (this.phase !== 'TACTICAL_TIMEOUT' || this.activeTimeoutTeam !== side) return;
    const buffLabels = timeoutNames;
    if (!Object.prototype.hasOwnProperty.call(buffLabels, buff)) return;
    if (this.timeoutPreviewWasPaused !== undefined) {
      if ((side === 'A' ? this.timeoutsLeftA : this.timeoutsLeftB) <= 0) return;
      this.spendTimeout(side);
    }
    const buffObj: ActiveTimeoutBuffState = {
      buff,
      remainingRounds: 3,
      startsAt: this.orderRound(),
      duringRound:this.orderRound()>this.roundNumber && this.phaseBeforeTimeout!=='ROUND_END',
      delegated,
    };
    if (side === 'A') {
      this.timeoutBuffStateA = buffObj;
    } else {
      this.timeoutBuffStateB = buffObj;
    }
    this.lastSelectedBuff = buff;

    this.leaveTimeout(false);

    const team = side === 'A' ? this.teamA : this.teamB;
    this.addCommentary(
      `🔥 ${team.shortName} 战术暂停布置完成：【${buffLabels[buff]}】，未来 ${buffObj.remainingRounds} 回合强力生效！`,
      'TACTIC',
      'highlight',
    );
    if (this.phaseBeforeTimeout === 'BUY_PHASE') {
      this.captureRoundStartCheckpoint();
    }
  }

  /** Authoritative friend-duel helper: applies a validated 3-round timeout buff during BUY_PHASE without touching career timeout state. */
  public applyExternalTimeoutBuff(side: TeamSide, buff: TimeoutBuffType): boolean {
    if (this.phase !== 'BUY_PHASE') return false;
    const buffLabels = timeoutNames;
    if (!Object.prototype.hasOwnProperty.call(buffLabels, buff)) return false;
    const buffObj: ActiveTimeoutBuffState = {
      buff,
      remainingRounds: 3,
      startsAt: this.roundNumber,
      duringRound: false,
      delegated: false,
    };
    if (side === 'A') {
      this.timeoutBuffStateA = buffObj;
    } else {
      this.timeoutBuffStateB = buffObj;
    }
    this.lastSelectedBuff = buff;
    const team = side === 'A' ? this.teamA : this.teamB;
    this.addCommentary(
      `🔥 ${team.shortName} 战术暂停布置完成：【${buffLabels[buff]}】，未来 ${buffObj.remainingRounds} 回合强力生效！`,
      'TACTIC',
      'highlight',
    );
    this.captureRoundStartCheckpoint();
    return true;
  }

  public consumeAudioCues(): SimAudioCue[] {
    if (this.pendingAudioCues.length === 0) return [];
    const copy = [...this.pendingAudioCues];
    this.pendingAudioCues = [];
    return copy;
  }

  // 普通暂停仍允许手动快进，战术暂停必须等请求方确认。
  private canAdvance(): boolean {
    return this.phase !== 'MATCH_END' && this.phase !== 'TACTICAL_TIMEOUT';
  }

  public step(realDeltaSec: number, observeRoundTick?: (observation: ReplayObservation) => void): void {
    if (this.paused || !this.canAdvance()) return;
    const clampedDelta = Math.min(0.1, Math.max(0, realDeltaSec));
    this.accumulatorSec += clampedDelta * this.simSpeed;

    let ticks = 0;
    const maxTicksPerStep = 32;
    while (this.accumulatorSec >= FIXED_DT && ticks < maxTicksPerStep) {
      const wasLive = this.phase === 'LIVE_ROUND' || this.phase === 'POST_PLANT';
      this.stepFixedTick(FIXED_DT, observeRoundTick);
      if (observeRoundTick && !this.currentMap.scoreOnly && (wasLive || this.phase === 'LIVE_ROUND')) {
        // 同一个浏览器帧可能走多次固定步。逐步收事件，不能靠墙钟或最后一个画面猜。
        observeRoundTick(this.readReplayObservation());
      }
      this.accumulatorSec -= FIXED_DT;
      ticks += 1;
      if (!this.canAdvance()) {
        this.accumulatorSec = 0;
        break;
      }
      // Publish the round result before a later sweep tick can amend its weapon ledger.
      // Keep residual time so recovery still runs on the same fixed ticks at all render speeds.
      if (wasLive && this.phase === 'ROUND_END' && this.weaponRecovery) break;
    }
  }

  private announceCounterBuys(): void {
    for (const economy of [this.teamAEconomy,this.teamBEconomy]) {
      const buy = economy.counterBuy;
      if (!buy) continue;
      const actual = this.players.find(p => p.teamSide === economy.side && p.weaponId === buy.weaponId &&
        p.buyDetail?.counterBuy === buy.window);
      // A final coaching purchase can replace an earlier automatic quote.
      economy.counterBuy = {...buy,purchased:actual?.playerId};
      if (!actual) continue;
      this.addCommentary(`[经济反制] ${actual.handle} ${buy.weaponId==='marshal'
        ? '手枪局获胜后起飞将，卡无甲远点。'
        : buy.window==='bonus' ? '预判对手奖励局，起莽侠压半甲。'
        : '根据开局经济预判轻甲，起莽侠压制。'}`, 'TACTIC', 'highlight');
    }
  }

  private finishBuyPhase(): void {
    this.announceCounterBuys();
    this.phase = 'LIVE_ROUND';
    this.phaseTimerSec = 0;
    this.barrierDropBanner = {
      roundNumber: this.roundNumber,
      remainingSec: 2.0,
    };
    this.pendingAudioCues.push({ type: 'BARRIERS_DOWN' });
    this.addCommentary(
      `第 ${this.roundNumber} 回合买枪备战结束，屏障降下！双方正式推进控图！`,
      'ROUND',
      'normal',
    );
    for (const player of this.players) {
      const payer = player.buyDetail?.primaryPayerId;
      const primary = player.buyDetail?.primaryWeaponId;
      if (payer && primary) {
        const donor = this.players.find(p => p.teamSide === player.teamSide && p.playerId === payer);
        if (donor) this.addCommentary(donor.handle + ' 为 ' + player.handle + ' 发枪 · ' +
          WEAPONS_BY_ID[primary]!.nameZh + ' $' + getWeaponCost(primary), 'TACTIC');
      }
      if (!shouldUseWeaponUlt(player, this.coachOpening?.plan.orders) ||
          !this.utilitySystem.queueAbilityCast({ caster: player, slot: 'X', targetPos: player.position })) continue;
      this.addCommentary(player.handle + ' 省下主武器预算，启用「' + ultFor(player.agentId)!.nameZh + '」',
        'UTILITY', 'highlight');
    }
  }

  public skipBuyPhase(): void {
    if (this.phase !== 'BUY_PHASE') return;
    this.finishBuyPhase();
  }

  /** 显式快进沿用固定步长。到达结算或离开结算时立即交还控制，供直播间在换图前读取战报。 */
  public stepFastForwardSlice(budgetMs: number): void {
    if (!this.canAdvance()) return;
    const start = performance.now();
    const phase = this.phase;
    const budget=Math.max(0,Math.min(24,Number.isFinite(budgetMs)?budgetMs:8));
    // Keep yielding even if the wall clock stalls. Never change the fixed dt.
    for(let steps=0;steps<240;steps++){
      this.stepFixedTick(FIXED_DT);
      if(this.phase!==phase || performance.now()-start>=budget)break;
    }
  }

  public fastForwardRound(): void {
    const startMapIdx = this.bo3.currentMapIndex;
    const startRound = this.roundNumber;
    let guard = 0;

    while (
      guard < 25000 &&
      this.canAdvance() &&
      this.bo3.currentMapIndex === startMapIdx &&
      (this.roundNumber === startRound || this.phase === 'ROUND_END')
    ) {
      this.stepFixedTick(FIXED_DT);
      guard += 1;
      if (this.roundNumber > startRound && this.phase !== 'ROUND_END') {
        break;
      }
    }
  }

  public fastForwardMap(): void {
    const startMapIdx = this.bo3.currentMapIndex;
    let guard = 0;

    while (
      guard < 500000 &&
      this.canAdvance() &&
      this.bo3.currentMapIndex === startMapIdx
    ) {
      this.stepFixedTick(FIXED_DT);
      guard += 1;
    }
  }

  public fastForwardMatch(): void {
    let guard = 0;
    while (guard < 2500000 && this.canAdvance()) {
      this.stepFixedTick(FIXED_DT);
      guard += 1;
    }
  }

  private markAbility(playerId: string, label: string): void {
    if (!this.abilityHighlights.some(e => e.playerId === playerId && e.label === label)) {
      this.abilityHighlights.push({ playerId, label });
    }
  }

  private cutPlayerPose(playerId: string): void {
    this.positionCuts[playerId] = (this.positionCuts[playerId] ?? 0) + 1;
  }

  private returnBeforeDeath(p: LivePlayerState): boolean {
    if (!this.utilitySystem.returnToMark(p)) return false;
    this.combatResolver.damageAssists.settle(p, undefined, this.players, this.roundElapsedSec);
    this.utilitySystem.utilityAssists.settle(p, undefined, this.players, []);
    this.tacticalAI.syncPositionsToCurrent([p]);
    this.cutPlayerPose(p.playerId);
    this.addCommentary(p.handle + ' · 再战返回标记，保住性命', 'UTILITY', 'highlight');
    this.markAbility(p.playerId, '再战回归');
    return true;
  }

  private scoreKill(killer: LivePlayerState, victim: LivePlayerState, enemyAlive: number,
    firstBlood: boolean, damageAssists: string[], verified = true): void {
    if (verified) {
      if (firstBlood) this.tacticalAI.recordFirstBlood(killer, victim, this.roundElapsedSec);
      if (victim.teamSide===this.attackingSide && !this.spikePlanted)
        this.tacticalAI.recordRotationLoss(victim, this.roundElapsedSec);
    }
    const kills = (this.killsInCurrentRoundByPlayer.get(killer.playerId) ?? 0) + 1;
    this.killsInCurrentRoundByPlayer.set(killer.playerId, kills);
    if (verified && kills === 4) this.aceCandidateId = killer.playerId;
    else if (this.aceCandidateId === killer.playerId) this.aceCandidateId = undefined;
    if (firstBlood && victim.acsPoints !== undefined) victim.firstDeaths = (victim.firstDeaths ?? 0) + 1;
    if (verified) addCombatKill(killer, enemyAlive, kills);
    else this.acsRoundVerified = false;
    for (const helper of this.utilitySystem.utilityAssists.settle(victim, verified ? killer : undefined,
      this.players, damageAssists)) addCombatUtilityAssist(helper);
  }

  private handleUtilityKills(): void {
    for (const p of this.players) {
      if (!p.alive || p.hp > 0 || this.returnBeforeDeath(p)) continue;

      const enemyAlive = this.players.filter(row => row.teamSide === p.teamSide && row.alive).length;
      p.alive = false;
      p.hp = 0;
      p.deaths += 1;
      p.ultPoints = Math.min(p.maxUltPoints, p.ultPoints + 1);

      const src = this.utilitySystem.lastUtilityDamageByVictim.get(p.playerId);
      const killer =
        (src && this.players.find((k) => k.playerId === src.ownerPlayerId)) ??
        this.players.find((k) => k.teamSide !== p.teamSide && k.alive) ??
        this.players.find((k) => k.teamSide !== p.teamSide);

      // 无法核实来源时保留旧事件，但不据此推算 ACS 或助攻。
      const verified = Boolean(killer && killer.playerId === src?.ownerPlayerId && killer.teamSide !== p.teamSide);
      const damageAssists = this.combatResolver.damageAssists.settle(
        p, verified ? killer : undefined, this.players, this.roundElapsedSec,
      );
      if (killer) {
        killer.kills += 1;
        killer.credits = clampCredits(killer.credits + KILL_CREDIT_REWARD);
        killer.ultPoints = Math.min(killer.maxUltPoints, killer.ultPoints + 1);
        const isFirstBlood = !this.firstBloodTakenInRound;
        this.scoreKill(killer, p, enemyAlive, isFirstBlood, damageAssists, verified);
        if (isFirstBlood) {
          this.firstBloodTakenInRound = true;
          killer.firstKills = (killer.firstKills ?? 0) + 1;
        }
        this.combatResolver.recordExternalDeath({
          victimId: p.playerId,
          victimSide: p.teamSide,
          killerId: killer.playerId,
          killerSide: killer.teamSide,
          position: { ...p.position },
          timeSec: this.roundElapsedSec,
        });

        const killEvent: KillFeedEvent = {
          id: this.nextId('ukill'),
          roundNumber: this.roundNumber,
          timestampSec: Number(this.roundElapsedSec.toFixed(1)),
          killerId: killer.playerId,
          killerHandle: killer.handle,
          killerSide: killer.teamSide,
          victimId: p.playerId,
          victimHandle: p.handle,
          victimSide: p.teamSide,
          weaponId: src?.abilityId ?? src?.utilityId ?? killer.weaponId,
          abilityId: src?.abilityId,
          abilityNameZh: src?.abilityNameZh,
          headshot: false,
          throughSmoke: false,
          killerAgentId: killer.agentId,
          victimAgentId: p.agentId,
          isFirstBlood,
          killPosition: { ...killer.position },
          victimPosition: { ...p.position },
        };
        this.killFeed = [killEvent, ...this.killFeed].slice(0, 14);
        const skill = src?.abilityNameZh ?? '技能';
        this.addCommentary(killer.handle + ' 使用 ' + skill + ' 击杀 ' + p.handle, 'KILL', 'highlight');
        if (src?.abilityId && src.abilityId === ultFor(killer.agentId)?.id) {
          this.markAbility(killer.playerId, skill + '击杀');
        }
        this.heatmapPoints.push({
          mapId: this.currentMap.id,
          roundNumber: this.roundNumber,
          killerId: killer.playerId,
          victimId: p.playerId,
          killerPosition: { ...killer.position },
          victimPosition: { ...p.position },
          weaponId: killEvent.weaponId,
          headshot: false,
        });
      }

      if (shouldDropWeapon(p.weaponId)) {
        this.droppedWeapons.push({
          id: this.nextId('drop'),
          ownerSide: p.teamSide,
          weaponId: p.weaponId,
          position: { ...p.position },
          droppedAtRound: this.roundNumber,
        });
      }
    }
  }

  private resolveAbyssFall(actorId: string): void {
    const victim = this.players.find(p => p.playerId === actorId);
    if (this.currentMap.id !== 'abyss' || !victim?.alive || victim.teamSide === this.attackingSide ||
        isPointWalkable(this.currentMap, victim.position)) return;
    // Movement crossed the authored edge. There is no killer, damage source, bounty or ACS award.
    victim.alive = false;
    victim.hp = 0;
    victim.deaths += 1;
    this.addCommentary(`${ABYSS_FALL} · ${victim.handle}（环境淘汰，无选手击杀）`, 'ROUND', 'highlight');
  }

  private collectAlivePlayers(): void {
    this.aliveA.length = 0;
    this.aliveB.length = 0;
    for (const p of this.players) {
      if (!p.alive) continue;
      if (p.teamSide === 'A') this.aliveA.push(p);
      else if (p.teamSide === 'B') this.aliveB.push(p);
    }
  }

  private updateClutchAndPov(aliveA: LivePlayerState[], aliveB: LivePlayerState[]): void {
    let nextClutch: ClutchState | null = null;
    if (aliveA.length === 1 && aliveB.length >= 1) {
      const lone = aliveA[0]!;
      nextClutch = {
        active: true,
        playerId: lone.playerId,
        playerHandle: lone.handle,
        teamSide: 'A',
        enemyCount: aliveB.length,
        vsLabel: `1v${aliveB.length}`,
      };
    } else if (aliveB.length === 1 && aliveA.length >= 1) {
      const lone = aliveB[0]!;
      nextClutch = {
        active: true,
        playerId: lone.playerId,
        playerHandle: lone.handle,
        teamSide: 'B',
        enemyCount: aliveA.length,
        vsLabel: `1v${aliveA.length}`,
      };
    }

    if (nextClutch && (!this.activeClutch || this.activeClutch.playerId !== nextClutch.playerId)) {
      this.clutchWasActiveInRound = true;
      this.pendingAudioCues.push({ type: 'CLUTCH_START' });
      this.addCommentary(
        `${nextClutch.vsLabel} 残局时刻！全队希望落在了 ${nextClutch.playerHandle} 身上！`,
        'CLUTCH',
        'highlight',
      );
      // Auto-lock Director POV onto the Clutch hero unless user manually locked POV
      if (!this.manualPovLocked) {
        this.povPlayerId = nextClutch.playerId;
      }
    }
    this.activeClutch = nextClutch;

    // Auto-Director POV selection when not manually locked
    if (!this.manualPovLocked) {
      if (this.activeClutch) {
        this.povPlayerId = this.activeClutch.playerId;
      } else {
        const currentPov = this.players.find((p) => p.playerId === this.povPlayerId);
        if (!currentPov || !currentPov.alive) {
          const bestAlive = [...this.players]
            .filter((p) => p.alive)
            .sort((a, b) => {
              const scoreA =
                (a.aiState === 'ENTRY' || a.aiState === 'DEFUSING' || a.aiState === 'PLANTING' ? 50 : 0) +
                (a.hasSpike ? 20 : 0) +
                a.kills * 8 +
                (this.rosterById[a.playerId]?.aim ?? 80) * 0.2;
              const scoreB =
                (b.aiState === 'ENTRY' || b.aiState === 'DEFUSING' || b.aiState === 'PLANTING' ? 50 : 0) +
                (b.hasSpike ? 20 : 0) +
                b.kills * 8 +
                (this.rosterById[b.playerId]?.aim ?? 80) * 0.2;
              return scoreB - scoreA;
            })[0];
          if (bestAlive) {
            this.povPlayerId = bestAlive.playerId;
          }
        }
      }
    }
  }

  private computeBaselineWinProbA(): number {
    const avgOvrA =
      this.teamA.roster.reduce((sum, p) => sum + p.rating, 0) /
      Math.max(1, this.teamA.roster.length);
    const avgOvrB =
      this.teamB.roster.reduce((sum, p) => sum + p.rating, 0) /
      Math.max(1, this.teamB.roster.length);
    const iglEdgeA =
      (this.teamAIglStats.reading +
        this.teamAIglStats.calling -
        (this.teamBIglStats.reading + this.teamBIglStats.calling)) *
      0.008;
    const masteryA = this.teamA.mapMastery[this.currentMap.id] ?? 80;
    const masteryB = this.teamB.mapMastery[this.currentMap.id] ?? 80;
    const styleA =
      this.attackingSide === 'A' ? this.teamA.attackRating : this.teamA.defenseRating;
    const styleB =
      this.attackingSide === 'B' ? this.teamB.attackRating : this.teamB.defenseRating;

    const mapSideEdgeA =
      this.attackingSide === 'A'
        ? this.currentMap.attackWinBias - 0.5
        : this.currentMap.defenseWinBias - 0.5;
    const scoreMomentum = (this.teamARounds - this.teamBRounds) * 0.025;
    const logit =
      mapSideEdgeA * 4 +
      (avgOvrA - avgOvrB) * 0.045 +
      iglEdgeA +
      (masteryA - masteryB) * 0.024 +
      (styleA - styleB) * 0.018 +
      scoreMomentum;
    return Math.max(0.22, Math.min(0.78, 1 / (1 + Math.exp(-logit))));
  }

  private updateWinProbability(aliveA: LivePlayerState[], aliveB: LivePlayerState[]): void {
    let scoreA = roundTeamPower(aliveA);
    let scoreB = roundTeamPower(aliveB);

    // Map side bias & mastery baseline
    const masteryA = this.teamA.mapMastery[this.currentMap.id] ?? 80;
    const masteryB = this.teamB.mapMastery[this.currentMap.id] ?? 80;
    const styleA =
      this.attackingSide === 'A' ? this.teamA.attackRating : this.teamA.defenseRating;
    const styleB =
      this.attackingSide === 'B' ? this.teamB.attackRating : this.teamB.defenseRating;
    const mapEdgeA =
      (this.attackingSide === 'A'
        ? this.currentMap.attackWinBias - 0.5
        : this.currentMap.defenseWinBias - 0.5) * 40;

    scoreA += mapEdgeA + (masteryA - masteryB) * 0.16 + (styleA - styleB) * 0.12;

    if (this.spikePlanted) {
      const urgency = this.spikeTimerSec < 12 ? 26 : 14;
      if (this.attackingSide === 'A') scoreA += urgency;
      else scoreB += urgency;
    }

    const diff = scoreA - scoreB;
    const rawProbA = 1 / (1 + Math.exp(-diff * 0.085));
    const clamped = Math.max(0.03, Math.min(0.97, rawProbA));
    this.winProbTeamA = this.winProbTeamA * 0.88 + clamped * 0.12;
  }

  // These private frame inputs are consumed synchronously, never retained by either engine.
  private stepTacticalFrame(dt: number) {
    this.tacticalBuyTiers.A = this.teamAEconomy.buyTier;
    this.tacticalBuyTiers.B = this.teamBEconomy.buyTier;
    this.refreshTacticalCoachFlags();
    const frame: Parameters<TacticalAI['step']>[0] = this.tacticalFrame ??= {
      dt, map: this.currentMap, players: this.players, attackingSide: this.attackingSide,
      roundTimeSec: this.roundElapsedSec, phaseTimeRemainingSec: this.phaseTimeRemainingSec,
      spikePlanted: this.spikePlanted, spikeSite: this.spikeSite, spikePosition: this.spikePosition,
      spikeTimerSec: this.spikeTimerSec, tacticalMarkers: this.tacticalMarkers,
      utilities: this.utilitySystem, buyTier: this.tacticalBuyTiers, coachOverrides: this.tacticalCoachInCharge,
    };
    frame.dt = dt;
    frame.map = this.currentMap;
    frame.players = this.players;
    frame.attackingSide = this.attackingSide;
    frame.roundTimeSec = this.roundElapsedSec;
    frame.phaseTimeRemainingSec = this.phaseTimeRemainingSec;
    frame.spikePlanted = this.spikePlanted;
    frame.spikeSite = this.spikeSite;
    frame.spikePosition = this.spikePosition;
    frame.spikeTimerSec = this.spikeTimerSec;
    frame.droppedWeapons = this.droppedWeapons;
    frame.tacticalMarkers = this.tacticalMarkers;
    frame.openingOrders = this.coachOpening?.plan.orders;
    frame.aceCandidateId = this.acsRoundVerified ? this.aceCandidateId : undefined;
    frame.defenderLostPistol = (this.roundNumber === 2 || this.roundNumber === 14) &&
      this.lastRoundWinner === this.attackingSide;
    frame.whiteboard = this.whiteboard;
    frame.controlledSide = this.whiteboard ? this.controlledSide : undefined;
    const defense = this.attackingSide==='A'?'B':'A';
    frame.fakeWeak = this.runningOrder(this.attackingSide)==='FAKE_WEAK';
    frame.hotDefense = this.runningOrder(defense)==='ANTI_ECO_PROTOCOL';
    frame.calmAttack = this.runningOrder(this.attackingSide)==='CLUTCH_COMPOSURE';
    frame.calmDefense = this.runningOrder(defense)==='CLUTCH_COMPOSURE';
    frame.utilitySyncBuffTeam = this.runningOrder(this.attackingSide)==='UTILITY_SYNC' ? this.attackingSide : null;
    frame.retakeDisciplineBuffTeam = this.runningOrder(defense)==='PISTOL_EXECUTE_BOOST' ? defense : null;
    return this.tacticalAI.step(frame);
  }

  public getOffAngleStats() { return { ...this.tacticalAI.offAngles.stats }; }

  private stepCombatFrame(dt: number, aceSupport?: AceSupport) {
    const frame: CombatStepContext = this.combatFrame ??= {
      map: this.currentMap, players: this.players, rosterById: this.rosterById,
      activeUtilities: this.utilitySystem.activeUtilities, droppedWeapons: this.droppedWeapons,
      roundNumber: this.roundNumber, roundTimeSec: this.roundElapsedSec,
      firstBloodTaken: this.firstBloodTakenInRound, rng: this.rng,
      onFatal: p => this.returnBeforeDeath(p),
      onKill: (killer, victim, alive, first, assists) => this.scoreKill(killer, victim, alive, first, assists),
      onShot: (p, target) => {
        const label = this.tacticalAI.afterOpeningShot(this.currentMap, p, target, this.utilitySystem, this.roundElapsedSec);
        if (!label) return;
        this.cutPlayerPose(p.playerId);
        this.addCommentary(p.handle + ' 打完第一枪，' + label, 'UTILITY', 'highlight');
        this.markAbility(p.playerId, label);
      },
      isPlayerMoving: pid => this.tacticalAI.isPlayerMoving(pid),
      offAngles: this.tacticalAI.offAngles,
      areaAimState: pid => this.tacticalAI.getAreaAimState(pid, this.roundElapsedSec),
      isPlayerPlantingOrDefusing: pid => this.tacticalAI.isPlayerBusyWithSpike(pid),
      isPlayerLurking: pid => this.tacticalAI.isPlayerLurking(pid),
      isPlayerSaving: pid => this.tacticalAI.isPlayerSaving(pid),
      lastKnownPoint: (side, id) => this.tacticalAI.getPlan().knownEnemiesByTeam[side].get(id)?.position,
      isEnemyKnownBySide: (side, id, maxAgeSec) =>
        this.tacticalAI.isEnemyKnownRecently(side, id, this.roundElapsedSec, maxAgeSec),
    };
    frame.map = this.currentMap;
    frame.players = this.players;
    frame.activeUtilities = this.utilitySystem.activeUtilities;
    frame.droppedWeapons = this.droppedWeapons;
    frame.roundNumber = this.roundNumber;
    frame.roundTimeSec = this.roundElapsedSec;
    frame.firstBloodTaken = this.firstBloodTakenInRound;
    frame.clutchPlayerId = this.activeClutch?.playerId ?? null;
    frame.timeoutBuffTeamA = this.runningOrder('A');
    frame.timeoutBuffTeamB = this.runningOrder('B');
    frame.playerAgentFitBonus = this.playerAgentFitBonus;
    frame.attackingSide = this.attackingSide;
    frame.teamAMastery = this.teamA.mapMastery[this.currentMap.id] ?? 80;
    frame.teamBMastery = this.teamB.mapMastery[this.currentMap.id] ?? 80;
    frame.teamAStyleRating = this.attackingSide === 'A' ? this.teamA.attackRating : this.teamA.defenseRating;
    frame.teamBStyleRating = this.attackingSide === 'B' ? this.teamB.attackRating : this.teamB.defenseRating;
    frame.teamAScore = this.teamARounds;
    frame.teamBScore = this.teamBRounds;
    frame.teamABuyTier = this.teamAEconomy?.buyTier;
    frame.teamBBuyTier = this.teamBEconomy?.buyTier;
    frame.teamALossStreak = frame.timeoutBuffTeamA === 'CLUTCH_COMPOSURE' ? 0 : this.lossStreakA;
    frame.teamBLossStreak = frame.timeoutBuffTeamB === 'CLUTCH_COMPOSURE' ? 0 : this.lossStreakB;
    frame.isHighStakesMatch = this.isHighStakesMatch;
    frame.streakyStates = this.streakyStates;
    frame.teamAIglStats = this.teamAIglStats;
    frame.teamBIglStats = this.teamBIglStats;
    frame.teamATactic = this.teamTacticA;
    frame.teamBTactic = this.teamTacticB;
    frame.spikePlanted = this.spikePlanted;
    frame.internationalPressure = this.internationalPressure;
    frame.compositionRelaySec = this.compositionRelaySec;
    frame.aceSupport = aceSupport;
    this.rules?.contact(frame, this.bo3);
    return this.combatResolver.step(dt, frame, this.observeEnemy);
  }

  public stepFixedTick(dt = FIXED_DT, onInstantRoundEnd?: (observation: ReplayObservation) => void): void {
    if (!this.canAdvance() || !Number.isFinite(dt) || dt<=0) return;
    // A bad imported or live clock must not pin a phase forever. Resolve it
    // exactly once through the ordinary deadline/settlement paths.
    if(!Number.isFinite(this.roundElapsedSec)) this.roundElapsedSec=0;
    if(!Number.isFinite(this.totalClockSec)) this.totalClockSec=0;
    this.totalClockSec += dt;

    // Prune visual tracers & popups
    // Both renderers use createdAtRoundSec. Keep the replay queue independent of wall time.
    const nowMs = this.totalClockSec * 1000;
    // 事件按时间追加。队首尚未过期时不要在每个仿真步重建整条视觉队列。
    if (this.tracers[0] && nowMs - this.tracers[0].createdAtMs >= 400) {
      this.tracers = this.tracers.filter((t) => nowMs - t.createdAtMs < 400);
    }
    if (this.damagePopups[0] && nowMs - this.damagePopups[0].createdAtMs >= 1500) {
      this.damagePopups = this.damagePopups.filter(
        (d) => nowMs - d.createdAtMs < 1500,
      );
    }

    if (this.phase === 'BUY_PHASE') {
      this.phaseTimerSec = Number.isFinite(this.phaseTimerSec) ? Math.max(0, this.phaseTimerSec - dt) : 0;
      if (this.phaseTimerSec <= 0) {
        this.finishBuyPhase();
      }
      return;
    }

    if (this.phase === 'ROUND_END') {
      if(this.weaponRecovery && !Number.isFinite(this.weaponRecovery.remainingSec)) this.weaponRecovery=undefined;
      if(!Number.isFinite(this.phaseTimerSec)) this.phaseTimerSec=0;
      const walkSec = Math.min(dt, this.weaponRecovery?.remainingSec ?? 0);
      this.roundElapsedSec += walkSec;
      if (walkSec > 0) this.stepWeaponRecovery(walkSec);
      this.phaseTimerSec -= dt;
      if (this.phaseTimerSec <= (this.weaponRecovery ? 1e-8 : 0)) {
        this.advanceAfterRoundEnd();
      }
      return;
    }

    // Active round tick (LIVE_ROUND or POST_PLANT)
    this.roundElapsedSec += dt;
    if (this.sideSwapBanner && this.roundElapsedSec >= 2.6) {
      this.sideSwapBanner = null;
    }
    if (this.barrierDropBanner) {
      this.barrierDropBanner.remainingSec -= dt;
      if (this.barrierDropBanner.remainingSec <= 0) {
        this.barrierDropBanner = null;
      }
    }

    if (this.spikePlanted) {
      this.spikeTimerSec = Number.isFinite(this.spikeTimerSec) ? Math.max(0, this.spikeTimerSec - dt) : 0;
      if (this.spikeTimerSec <= 0) {
        this.finishRound(this.attackingSide, 'SPIKE_DETONATED', onInstantRoundEnd);
        return;
      }
    } else {
      this.phaseTimeRemainingSec = Number.isFinite(this.phaseTimeRemainingSec) ? Math.max(0, this.phaseTimeRemainingSec - dt) : 0;
      if (this.phaseTimeRemainingSec <= 0) {
        const defendingSide: TeamSide = this.attackingSide === 'A' ? 'B' : 'A';
        this.finishRound(defendingSide, 'TIME_EXPIRED', onInstantRoundEnd);
        return;
      }
    }

    // 1. Utility System Tick
    const utilEvents = this.utilitySystem.tick(dt, this.currentMap, this.players, this.observeEnemy, this.utilityTickContext);

    for (const ue of utilEvents) {
      const owner = this.players.find(p => p.playerId === ue.ownerPlayerId);
      if (owner && (ue.kind === 'HEALED' || ue.kind === 'REVIVED' || ue.kind === 'RELOCATED' ||
          (ue.kind === 'ULT_CAST' && ue.affectedCount > 0))) {
        if (ue.kind === 'RELOCATED') {
          this.tacticalAI.syncPositionsToCurrent([owner]);
          this.cutPlayerPose(owner.playerId);
        }
        if (ue.kind === 'REVIVED') {
          this.markAbility(owner.playerId, ue.label);
          this.collectAlivePlayers();
          this.updateClutchAndPov(this.aliveA, this.aliveB);
        }
        this.addCommentary(owner.handle + ' · ' + ue.label, 'UTILITY', ue.kind === 'HEALED' ? 'normal' : 'highlight');
      } else if (ue.kind === 'LOCKDOWN_CANCELLED') {
        this.addCommentary(
          `反制名场面！${ue.label}！`,
          'UTILITY',
          'highlight',
        );
      } else if (ue.kind === 'SUPPRESS_HIT' && ue.affectedCount > 0) {
        this.addCommentary(
          `${ue.agentId === 'veto' ? '禁灭技能拦截' : 'KAY/O 沉默脉冲'}命中 ${ue.affectedCount} 名敌方特工！`,
          'UTILITY',
          'highlight',
        );
      }
      if (ue.kind === 'FLASH_POPPED' && ue.affectedCount > 0) {
        const turned = ue.turnedCount ?? 0;
        this.addCommentary((owner?.handle ?? '') + ' · ' + ue.label + '：全白 ' +
          (ue.affectedCount - turned) + ' 人，背闪减免 ' + turned + ' 人', 'UTILITY');
      }
      if (owner && ue.label.startsWith('画板 · ')) {
        this.addCommentary(owner.handle + ' · ' + ue.label.slice(5) + '已生效' +
          (ue.kind === 'SMOKE_DEPLOYED' ? '' : '（影响 ' + ue.affectedCount + ' 人）'), 'UTILITY');
      }
    }
    this.handleUtilityKills();

    // 2. Tactical AI Movement, Utility Decisions, Plant/Defuse/Fake-Defuse
    const aiOut = this.stepTacticalFrame(dt);

    for (const msg of aiOut.commentaryMessages) {
      this.addCommentary(msg.text, msg.category, msg.importance);
      if (msg.pressurePlay) this.markAbility(msg.pressurePlay.playerId, msg.pressurePlay.label);
    }

    // Same audio cue for real and fake taps; keep the existing audio consumer API.
    if (aiOut.defuseStarted) {
      this.pendingAudioCues.push({ type: 'FAKE_DEFUSE' });
    }

    if (aiOut.spikePlantedNow && !this.spikePlanted) {
      this.spikePlanted = true;
      this.spikeSite = aiOut.spikePlantedNow.site;
      this.spikePosition = { ...aiOut.spikePlantedNow.position };
      this.spikeTimerSec = SPIKE_DURATION_SEC;
      this.phase = 'POST_PLANT';
      this.pendingAudioCues.push({ type: 'SPIKE_PLANTED' });
      this.addCommentary(
        `爆能器已在 ${this.spikeSite} 包点成功部署！${SPIKE_DURATION_SEC} 秒倒计时启动！`,
        'SPIKE',
        'highlight',
      );
    }

    if (aiOut.spikeDefusedNow) {
      const defendingSide: TeamSide = this.attackingSide === 'A' ? 'B' : 'A';
      this.addCommentary(
        `惊心动魄！拆包完成，爆能器成功解除！`,
        'SPIKE',
        'highlight',
      );
      this.finishRound(defendingSide, 'SPIKE_DEFUSED', onInstantRoundEnd);
      return;
    }

    if (aiOut.abyssFall) this.resolveAbyssFall(aiOut.abyssFall.actorId);

    // 3. Dropped Weapon Auto-Pickup
    this.pickupWeapons();

    // 4. Combat Resolution (strict Wall LOS, Holding Angle, Refrag, Smoke/Flash penalties, Side Bias, Mastery)
    // Both sides finish the opening barrier transition before live gunfire.
    const combatOut = this.roundElapsedSec <= 2 && this.players.every(p=>!p.duelAgainst) && !this.whiteboard ? {shots:[],kills:[]} : this.stepCombatFrame(dt, aiOut.aceFireSupport);
    const ambushMoments = this.tacticalAI.offAngles.drain();
    if (ambushMoments) for (const m of ambushMoments) {
      this.addCommentary(m.text, m.kill ? 'KILL' : 'TACTIC', m.kill ? 'highlight' : 'normal');
    }

    for (const shot of combatOut.shots) {
      if (shot.shooterSide === this.attackingSide && !tracerless(shot.weaponId))
        this.tacticalAI.hearShot(this.currentMap, shot.from, this.roundElapsedSec);
      this.pendingAudioCues.push({ type: 'SHOT', weaponId: shot.weaponId });
      if (shot.hit && shot.headshot) {
        this.pendingAudioCues.push({ type: 'HEADSHOT' });
      }
      // 2D、全息与回放共用此事件源；即使双方已互见，消音装备也只留音效与伤害。
      if (!shot.hideTracer && !tracerless(shot.weaponId)) this.tracers.push({
        id: shot.id,
        from: shot.from,
        to: shot.to,
        color: shot.shooterSide === this.attackingSide ? '#FF4655' : '#00E5CC',
        weaponId: shot.weaponId,
        hit: shot.hit,
        headshot: shot.headshot,
        createdAtMs: nowMs,
        createdAtRoundSec: this.roundElapsedSec,
        durationMs: 220,
      });
      if (shot.hit && shot.damage > 0) {
        this.damagePopups.push({
          id: `pop-${shot.id}`,
          position: shot.to,
          amount: shot.damage,
          headshot: shot.headshot,
          createdAtMs: nowMs,
          createdAtRoundSec: this.roundElapsedSec,
          durationMs: 1100,
        });
      }
    }

    for (const kill of combatOut.kills) {
      const ev = kill.event;
      this.tacticalAI.onDefuserKilled(ev.victimId, this.roundElapsedSec);
      if (ev.isFirstBlood) {
        this.firstBloodTakenInRound = true;
      }
      this.killFeed = [ev, ...this.killFeed].slice(0, 14);
      this.heatmapPoints.push({
        mapId: this.currentMap.id,
        roundNumber: this.roundNumber,
        killerId: ev.killerId,
        victimId: ev.victimId,
        killerPosition: ev.killPosition ?? kill.killerPosition,
        victimPosition: ev.victimPosition ?? kill.victimPosition,
        weaponId: ev.weaponId,
        headshot: ev.headshot,
      });

      const rKills = this.killsInCurrentRoundByPlayer.get(ev.killerId) ?? 1;
      if (ev.abilityNameZh) this.markAbility(ev.killerId, ev.abilityNameZh + '击杀');

      const weaponName = getKillFeedDisplayLabelZh(
        ev.weaponId,
        ev.killerAgentId,
        ev.abilityId,
        ev.abilityNameZh,
      );
      const tags: string[] = [];
      if (ev.headshot) tags.push('爆头');
      if (ev.throughSmoke) tags.push('穿烟');
      if (ev.whileFlashed) tags.push('盲杀');
      if (ev.isRefrag) tags.push('瞬间补枪 Refrag');
      else if (ev.isFirstBlood) tags.push('首杀');

      const tagStr = tags.length > 0 ? ` (${tags.join('·')})` : '';
      this.addCommentary(
        `${ev.killerHandle} 使用 ${weaponName} 击杀 ${ev.victimHandle}${tagStr}`,
        'KILL',
        ev.abilityId || ev.isFirstBlood || ev.isRefrag || ev.throughSmoke || rKills >= 3
          ? 'highlight'
          : 'normal',
      );

      if (kill.triggeredTraits && kill.triggeredTraits.length > 0) {
        const killerAliveCount = this.players.filter(
          (p) => p.alive && p.teamSide === ev.killerSide,
        ).length;
        const killerTraits = getPlayerTraits(this.rosterById[ev.killerId]);
        if (ev.isFirstBlood && kill.triggeredTraits.includes('entry_aggro')) {
          this.addCommentary(
            formatTraitCommentary('entry_aggro', ev.killerHandle, `干拉抢点拿下首杀（击杀 ${ev.victimHandle}）！`),
            'KILL',
            'highlight',
          );
        } else if (ev.weaponId === 'operator' && kill.triggeredTraits.includes('operator_ace')) {
          this.addCommentary(
            formatTraitCommentary('operator_ace', ev.killerHandle, `冥驹架点精准抽掉 ${ev.victimHandle}！`),
            'KILL',
            'highlight',
          );
        } else if (kill.triggeredTraits.includes('clutch_master') && killerAliveCount === 1) {
          this.addCommentary(
            formatTraitCommentary('clutch_master', ev.killerHandle, `残局冷静锁定并击败 ${ev.victimHandle}！`),
            'CLUTCH',
            'highlight',
          );
        } else if (ev.isRefrag && kill.triggeredTraits.includes('refrag_specialist')) {
          this.addCommentary(
            formatTraitCommentary('refrag_specialist', ev.killerHandle, `秒补枪完成击杀 ${ev.victimHandle}！`),
            'KILL',
            'normal',
          );
        } else if (kill.triggeredTraits.includes('lurker') || killerTraits.includes('lurker')) {
          if (kill.triggeredTraits.includes('lurker')) {
            this.addCommentary(
              formatTraitCommentary('lurker', ev.killerHandle, `单走绕后偷袭抓死 ${ev.victimHandle}！`),
              'KILL',
              'highlight',
            );
          }
        } else if (kill.triggeredTraits.includes('eco_hunter')) {
          this.addCommentary(
            formatTraitCommentary('eco_hunter', ev.killerHandle, `高效收割劣势枪械对手 ${ev.victimHandle}！`),
            'KILL',
            'normal',
          );
        }
      }

      if (rKills === 3) {
        this.pendingAudioCues.push({ type: 'CROWD_CHEER', intensity: 'normal' });
      } else if (rKills >= 4) {
        this.pendingAudioCues.push({ type: 'CROWD_CHEER', intensity: 'huge' });
        if (rKills === 5) {
          this.addCommentary(
            `ACE！！${ev.killerHandle} 单回合完成五杀灭队！！`,
            'KILL',
            'highlight',
          );
        }
      }
    }

    // 5. Check Elimination Round End
    this.collectAlivePlayers();
    const aliveA = this.aliveA, aliveB = this.aliveB;

    if (aliveA.length === 0 || aliveB.length === 0) {
      if (this.spikePlanted) {
        // If defenders all died while spike planted -> attackers win immediately
        if (aliveB.length === 0 && this.attackingSide === 'A') {
          this.finishRound('A', 'ELIMINATION', onInstantRoundEnd);
          return;
        }
        if (aliveA.length === 0 && this.attackingSide === 'B') {
          this.finishRound('B', 'ELIMINATION', onInstantRoundEnd);
          return;
        }
        // If attackers all died while spike planted, defenders still must defuse unless zero alive
        if (
          (this.attackingSide === 'A' && aliveA.length === 0 && aliveB.length === 0) ||
          (this.attackingSide === 'B' && aliveB.length === 0 && aliveA.length === 0)
        ) {
          this.finishRound(this.attackingSide, 'SPIKE_DETONATED', onInstantRoundEnd);
          return;
        }
      } else {
        const winnerSide: TeamSide = aliveA.length > 0 ? 'A' : 'B';
        this.finishRound(winnerSide, 'ELIMINATION', onInstantRoundEnd);
        return;
      }
    }

    this.updateClutchAndPov(aliveA, aliveB);
    this.updateWinProbability(aliveA, aliveB);
  }

  private pickupWeapons(): void {
    if (!this.droppedWeapons.length) return;
    const pickups = this.combatResolver.processWeaponPickups(
      this.players, this.droppedWeapons, id => this.tacticalAI.isPlayerBusyWithSpike(id),
      { map: this.currentMap, utilities: this.utilitySystem.activeUtilities },
    );
    for (const { playerId, pickedWeaponId, teammate } of pickups) {
      const player = this.players.find(p => p.playerId === playerId)!;
      if (teammate && getWeaponCost(pickedWeaponId) >= 2900) this.teamRecoveries.set(playerId, pickedWeaponId);
      this.addCommentary(player.handle + ' 顺手捡起地面掉落的 ' +
        (WEAPONS_BY_ID[pickedWeaponId]?.nameZh ?? pickedWeaponId) + ' 完成换枪！', 'TACTIC');
    }
  }

  private stepWeaponRecovery(dt: number): void {
    const window = this.weaponRecovery;
    if (!window) return;
    window.remainingSec = Math.max(0, window.remainingSec - dt);
    if (!window.orders.length) return;
    const pickups: PostRoundWeaponPickup[] = [];
    const labels: string[] = [];
    let updatedA = false, updatedB = false;
    for (let i = 0; i < window.orders.length;) {
      const order = window.orders[i]!;
      const p = this.players.find(actor => actor.playerId === order.playerId);
      const index = this.droppedWeapons.findIndex(drop => drop.id === order.dropId);
      if (!p?.alive || index < 0) {
        window.orders.splice(i, 1);
        continue;
      }
      const drop = this.droppedWeapons[index]!;
      if (!walkIntoPickupRange(p, drop, dt)) {
        i += 1;
        continue;
      }
      const previousWeaponId = p.weaponId;
      this.combatResolver.pickUpDrop(p, this.droppedWeapons, index);
      window.orders.splice(i, 1);
      const gun = WEAPONS_BY_ID[drop.weaponId]!.nameZh;
      const source = !drop.ownerSide ? '地面' : drop.ownerSide === p.teamSide ? '队友' : '对手';
      const line = p.handle + ' 黄金捡枪 · ' + source + '的' + gun +
        (drop.weaponId === 'operator' ? ' · 保狙成功' : ' · 带入下一回合');
      p.holdingAngle = true;
      p.intentLabel = '黄金捡枪 · 已拾取' + gun;
      labels.push(line);
      this.addCommentary(line, 'TACTIC', 'highlight');
      pickups.push({ ...order, side: p.teamSide, weaponId: drop.weaponId, previousWeaponId, sourceSide: drop.ownerSide });
      if (p.teamSide === 'A') updatedA = true;
      else updatedB = true;
    }
    if (!pickups.length) return;
    const entry = this.roundHistory.at(-1)!;
    this.roundHistory = [...this.roundHistory.slice(0, -1), {
      ...entry, postRoundPickups: [...(entry.postRoundPickups ?? []), ...pickups],
      savedWeapons: [...(entry.savedWeapons ?? []), ...labels],
    }];
    const value = (side: TeamSide) => this.players.reduce(
      (sum, p) => sum + (p.alive && p.teamSide === side ? getPlayerLoadoutValue(p) : 0), 0,
    );
    if (updatedA) this.teamAEconomy.equipmentValue = value('A');
    if (updatedB) this.teamBEconomy.equipmentValue = value('B');
  }

  private finishRound(
    winnerSide: TeamSide,
    reason: RoundHistoryEntry['reason'],
    onInstantRoundEnd?: (observation: ReplayObservation) => void,
  ): void {
    this.combatResolver.damageAssists.clear();
    // Land survivors on the nearest of the two legal lips before the post-round recovery/checkpoint.
    if (this.currentMap.ledgeJumps) for (const p of this.players) {
      if (!p.alive || !p.ledgeJump) continue;
      p.position = { ...(p.ledgeJump.progress < 0.5 ? p.ledgeJump.from : p.ledgeJump.to) };
      delete p.ledgeJump;
    }
    if (winnerSide === 'A') {
      this.teamARounds += 1;
      this.lossStreakA = 0;
      this.lossStreakB = Math.min(3, this.lossStreakB + 1);
    } else {
      this.teamBRounds += 1;
      this.lossStreakB = 0;
      this.lossStreakA = Math.min(3, this.lossStreakA + 1);
    }
    this.lastRoundWinner = winnerSide;

    // Hand in previously saved guns and only begin a sweep when equipment carries.
    this.weaponRecovery = undefined;
    const savedWeapons: string[] = [];
    if (this.roundNumber !== HALF_ROUNDS && this.roundNumber < 24 && !this.hasMapWinner()) {
      if (this.droppedWeapons.length) {
        const unsafeSpike = this.spikePlanted && reason !== 'SPIKE_DEFUSED' ? this.spikePosition ?? undefined : undefined;
        const orders = planWeaponRecovery({
          map: this.currentMap, players: this.players, unsafeSpike, utilities: this.utilitySystem.activeUtilities,
          pending: this.utilitySystem.pendingCasts,
        }, this.droppedWeapons, this.rosterById,
        { A: this.script('A')?.sniper, B: this.script('B')?.sniper },
        id => this.tacticalAI.isPlayerBusyWithSpike(id));
        if (orders.length) this.weaponRecovery = { remainingSec: WEAPON_RECOVERY_SEC, orders, unsafeSpike };
      }
      for (const p of this.players) {
        if (!p.alive || this.teamRecoveries.get(p.playerId) !== p.weaponId ||
            this.weaponRecovery?.orders.some(order => order.playerId === p.playerId)) continue;
        const label = p.weaponId === 'operator' ? '保狙' : '保枪';
        const line = p.handle + ' 拾取队友的' + WEAPONS_BY_ID[p.weaponId]!.nameZh + ' · ' + label + '成功';
        savedWeapons.push(line);
        this.addCommentary(line, 'TACTIC', 'highlight');
      }
    }

    // Award post-round credits to every player (kills were already rewarded mid-round)
    for (const p of this.players) {
      if (this.acsRoundVerified && p.acsPoints !== undefined) p.acsRounds = (p.acsRounds ?? 0) + 1;
      const won = p.teamSide === winnerSide;
      const lossStreakAfter = p.teamSide === 'A' ? this.lossStreakA : this.lossStreakB;
      p.credits = calculatePostRoundCredits({
        currentCredits: p.credits,
        wonRound: won,
        survived: p.alive,
        lossStreakAfterRound: lossStreakAfter,
        spikePlanted: this.spikePlanted,
        isAttacking: p.teamSide === this.attackingSide,
        killsInRound: 0,
      });
    }

    // Determine round badge (ACE / CLUTCH / FLAWLESS / THRIFTY)
    const winnerPlayers = this.players.filter((p) => p.teamSide === winnerSide);
    const loserBuy =
      winnerSide === 'A' ? this.teamBEconomy.buyTier : this.teamAEconomy.buyTier;
    const winnerBuy =
      winnerSide === 'A' ? this.teamAEconomy.buyTier : this.teamBEconomy.buyTier;

    let badge: RoundMedalBadge | undefined;
    let clutchHandle: string | undefined;

    const acePlayer = winnerPlayers.find(
      (p) => (this.killsInCurrentRoundByPlayer.get(p.playerId) ?? 0) >= 5,
    );
    if (acePlayer) {
      badge = 'ACE';
    } else if (
      this.clutchWasActiveInRound &&
      this.activeClutch &&
      this.activeClutch.teamSide === winnerSide
    ) {
      badge = 'CLUTCH';
      clutchHandle = this.activeClutch.playerHandle;
      const clutchWinner = winnerPlayers.find(
        (p) => p.playerId === this.activeClutch?.playerId,
      );
      if (clutchWinner) {
        clutchWinner.clutchesWon = (clutchWinner.clutchesWon ?? 0) + 1;
      }
      this.pendingAudioCues.push({ type: 'CROWD_CHEER', intensity: 'huge' });
    } else if (winnerPlayers.every((p) => p.alive) &&
        !this.killFeed.some(e => e.roundNumber === this.roundNumber && e.victimSide === winnerSide)) {
      badge = 'FLAWLESS';
    } else if (
      (winnerBuy === 'Eco' || winnerBuy === 'Half') &&
      loserBuy === 'Full'
    ) {
      badge = 'THRIFTY';
      this.pendingAudioCues.push({ type: 'CROWD_CHEER', intensity: 'normal' });
    }

    // Compute round-level totals safely (priorMapsTotalsById is rolled forward when map ends)
    const strategy = this.tacticalAI.getStrategyHistory();
    const reviewRow = encodeReviewRound({
      number:this.roundNumber,winner:winnerSide,attack:this.attackingSide,
      tiers:[this.teamAEconomy.buyTier,this.teamBEconomy.buyTier],
      equipment:[this.teamAEconomy.equipmentValue,this.teamBEconomy.equipmentValue],
      orders: (['A','B'] as const).flatMap(side=>{
        const state=side==='A'?this.timeoutBuffStateA:this.timeoutBuffStateB;
        if(!state?.startsAt || state.startsAt!==this.roundNumber+Number(!!state.duringRound))return [];
        return [{side,buff:state.buff,delegated:!!state.delegated,duringRound:state.duringRound}];
      }),
      kills:[...this.killFeed].reverse(),
    },this.players.map(p=>[p.playerId,p.teamSide]));
    const ours = this.controlledSide;
    const tags = this.tacticalAI.outcomes(ours,this.attackingSide,winnerSide===ours);
    if (winnerSide===ours && this.runningOrder(ours) && this.roundHistory.length &&
        this.roundHistory.at(-1)?.winnerSide!==ours) tags.push('暂停止血成功');
    if (this.players.some(p=>p.teamSide===ours && p.alive && p.aiState==='SAVE' && HIGH_VALUE_WEAPONS.has(p.weaponId)))
      tags.push('保枪成功');
    const entry: RoundHistoryEntry = {
      ...(tags.length && {coachTags:tags}),
      roundNumber: this.roundNumber,
      winnerSide,
      reason,
      reviewRow,
      teamABuyTier: this.teamAEconomy.buyTier,
      teamBBuyTier: this.teamBEconomy.buyTier,
      attackingSide: this.attackingSide,
      attackSite: this.tacticalAI.getPlan().targetSite,
      splitMainCount: this.tacticalAI.getPlan().splitMainCount,
      ...(strategy && { strategy }),
      badge,
      clutchPlayerHandle: clutchHandle,
      ...(savedWeapons.length && { savedWeapons }),
    };
    this.roundHistory = [...this.roundHistory, entry];

    const winnerTeam = winnerSide === 'A' ? this.teamA : this.teamB;
    this.lastRoundBanner = {
      ...(tags.length && {coachTags:tags}),
      roundNumber: this.roundNumber,
      winnerSide,
      winnerShortName: winnerTeam.shortName,
      reason,
      badge,
      clutchPlayerHandle: clutchHandle,
    };

    // Update current map progress inside bo3
    const currentScoreSlot = this.bo3.mapScores[this.bo3.currentMapIndex];
    if (currentScoreSlot) {
      currentScoreSlot.teamARounds = this.teamARounds;
      currentScoreSlot.teamBRounds = this.teamBRounds;
    }

    this.pendingAudioCues.push({
      type: 'ROUND_WIN',
      positive: winnerSide === 'A',
    });

    const reasonZh =
      reason === 'ELIMINATION'
        ? '全歼敌方'
        : reason === 'SPIKE_DETONATED'
          ? '爆能器引爆'
          : reason === 'SPIKE_DEFUSED'
            ? '爆能器拆除'
            : '时间耗尽';
    this.addCommentary(
      `第 ${this.roundNumber} 回合结束！${winnerTeam.shortName} 凭借${reasonZh}拿下本分 (${this.teamARounds} : ${this.teamBRounds})${badge ? ` [${badge}]` : ''}`,
      'ROUND',
      'highlight',
    );

    if (this.roundEndDurationSec > 0 || this.weaponRecovery) {
      this.phase = 'ROUND_END';
      this.phaseTimerSec = Math.max(this.roundEndDurationSec, this.weaponRecovery?.remainingSec ?? 0);
      this.stepWeaponRecovery(0); // In-range actors need not walk before taking the gun.
    } else {
      // 某些对局配置没有赛后停顿；换图或开买前先交出真实的最后一帧。
      onInstantRoundEnd?.({ ...this.readReplayObservation(), phase: 'ROUND_END' });
      this.advanceAfterRoundEnd();
    }
  }

  private hasMapWinner(): TeamSide | null {
    const maxR = Math.max(this.teamARounds, this.teamBRounds);
    const diff = Math.abs(this.teamARounds - this.teamBRounds);
    // Regulation: first to 13 (unless 12-12 OT where win-by-2 applies)
    if (this.teamARounds <= 12 && this.teamBRounds <= 12) {
      return null;
    }
    if (maxR >= REGULATION_WIN_ROUNDS && diff >= 2) {
      return this.teamARounds > this.teamBRounds ? 'A' : 'B';
    }
    // In regulation (neither team reached 13 until now, e.g. 13-11, 13-10...):
    if (maxR === REGULATION_WIN_ROUNDS && Math.min(this.teamARounds, this.teamBRounds) < 12) {
      return this.teamARounds > this.teamBRounds ? 'A' : 'B';
    }
    return null;
  }

  private decrementTimeoutBuffsAtRoundEnd(): void {
    const tickSide = (
      state: ActiveTimeoutBuffState | null,
      team: Team,
    ): ActiveTimeoutBuffState | null => {
      if (!state) return null;
      if (state.startsAt && state.startsAt>this.roundNumber) return state;
      if (state.skipNextRoundDecrement) {
        return { ...state, skipNextRoundDecrement: false };
      }
      const nextRemaining = state.remainingRounds - 1;
      if (nextRemaining <= 0) {
        this.addCommentary(
          `${team.shortName} 战术暂停增益已自然结束。`,
          'TACTIC',
          'normal',
        );
        return null;
      }
      return { ...state, remainingRounds: nextRemaining };
    };

    this.timeoutBuffStateA = tickSide(this.timeoutBuffStateA, this.teamA);
    this.timeoutBuffStateB = tickSide(this.timeoutBuffStateB, this.teamB);
  }

  private advanceAfterRoundEnd(): void {
    this.lastRoundBanner = null;
    this.weaponRecovery = undefined;
    const mapWinner = this.hasMapWinner();

    if (!mapWinner) {
      this.decrementTimeoutBuffsAtRoundEnd();
      this.setupRound(this.roundNumber + 1);
      this.coachTimeoutAfterLosses();
      this.rules?.onBuy(this, this.roundHistory, this.attackingSide);
      return;
    }

    this.timeoutBuffStateA = this.timeoutBuffStateB = null;
    this.lastSelectedBuff = null;
    const mapRounds = this.teamARounds + this.teamBRounds;
    const roundsPlayed = this.roundHistory.length;
    const playerTotals = this.players.map(p => addCombatCounters<CombatPlayerTotals>({
      playerId: p.playerId, teamSide: p.teamSide, handle: p.handle, agentId: p.agentId,
      kills: p.kills, deaths: p.deaths, assists: p.assists, roundsPlayed,
      damageDealt: this.mapDamage(p, mapRounds),
      firstKills: p.firstKills ?? 0, clutchesWon: p.clutchesWon ?? 0,
    }, p));
    // A fixture entering on a non-zero score did not observe the earlier rounds.
    const combatAwards = roundsPlayed === mapRounds ? chooseCombatAwards(playerTotals, mapWinner) : null;

    const half1A = this.roundHistory.filter((r) => r.roundNumber <= 12 && r.winnerSide === 'A').length;
    const half1B = this.roundHistory.filter((r) => r.roundNumber <= 12 && r.winnerSide === 'B').length;
    const half2A = this.roundHistory.filter(
      (r) => r.roundNumber >= 13 && r.roundNumber <= 24 && r.winnerSide === 'A',
    ).length;
    const half2B = this.roundHistory.filter(
      (r) => r.roundNumber >= 13 && r.roundNumber <= 24 && r.winnerSide === 'B',
    ).length;
    const otA = this.roundHistory.filter((r) => r.roundNumber >= 25 && r.winnerSide === 'A').length;
    const otB = this.roundHistory.filter((r) => r.roundNumber >= 25 && r.winnerSide === 'B').length;
    const attackerRoundsWon = this.roundHistory.filter(
      (r) => r.winnerSide === r.attackingSide,
    ).length;
    const defenderRoundsWon = this.roundHistory.length - attackerRoundsWon;

    this.recordMapScore({
      mapId: this.currentMap.id,
      teamAScore: this.teamARounds,
      teamBScore: this.teamBRounds,
      winnerId: mapWinner === 'A' ? this.teamA.id : this.teamB.id,
      mvpPlayerId: combatAwards?.mvpPlayerId ?? '',
      playerTotals,
      review: makeReviewTrace(this.players.map(p=>[p.playerId,p.teamSide]),this.roundHistory.map(r=>r.reviewRow??'')),
      ...(combatAwards ? { combatAwards } : {}),
      startingAttackTeamId:
        this.initialAttackingSide === 'A' ? this.teamA.id : this.teamB.id,
      half1Score: { teamA: half1A, teamB: half1B },
      half2Score: { teamA: half2A, teamB: half2B },
      ...(otA + otB > 0 ? { overtimeScore: { teamA: otA, teamB: otB } } : {}),
      attackerRoundsWon,
      defenderRoundsWon,
    });

    // Roll current map stats into priorMapsTotalsById before transitioning to next map or MATCH_END
    for (const p of this.players) {
      const prev = this.priorMapsTotalsById.get(p.playerId);
      if (prev) {
        prev.kills += p.kills;
        prev.deaths += p.deaths;
        prev.assists += p.assists;
        prev.damageDealt += this.mapDamage(p, mapRounds);
        prev.firstKills += p.firstKills ?? 0;
        prev.clutchesWon += p.clutchesWon ?? 0;
        addCombatCounters(prev, p);
      }
    }

    this.advanceSeries();
  }

  private mapDamage(p: LivePlayerState, roundsPlayed: number): number {
    // Old checkpoints keep established statistics but never pretend they have exact ACS telemetry.
    return p.acsRounds === roundsPlayed && p.acsDamageDealt !== undefined
      ? p.acsDamageDealt : Math.round(p.damageDealt ?? 0);
  }

  private recordMapScore(score: MapScoreRecord): void {
    const winner = score.winnerId === this.teamA.id ? 'A' : 'B';
    const slot = this.bo3.mapScores[this.bo3.currentMapIndex];
    if (slot) {
      slot.teamARounds = score.teamAScore;
      slot.teamBRounds = score.teamBScore;
      slot.winnerSide = winner;
    }
    this.bo3.teamAMapsWon += Number(winner === 'A');
    this.bo3.teamBMapsWon += Number(winner === 'B');
    const planned=this.mapDrafts?.[this.bo3.currentMapIndex];
    const changed = hasMapRotation(planned) && (defaultFive(this.teamA).some((id,i)=>id!==this.baseTeamA.roster[i]?.id)
      || defaultFive(this.teamB).some((id,i)=>id!==this.baseTeamB.roster[i]?.id));
    this.mapScoreRecords.push(changed
      ? {...score,participants:mapParticipants(this.teamA,this.teamB)} : score);
  }

  private advanceSeries(): void {
    const mapsNeeded = Math.ceil(this.bo3.bestOf / 2);
    if (
      this.bo3.teamAMapsWon >= mapsNeeded ||
      this.bo3.teamBMapsWon >= mapsNeeded ||
      this.bo3.currentMapIndex + 1 >= this.bo3.mapOrder.length
    ) {
      this.phase = 'MATCH_END';
      const seriesWinner =
        this.bo3.teamAMapsWon >= this.bo3.teamBMapsWon ? this.teamA : this.teamB;
      this.addCommentary(
        `全场比赛结束！${seriesWinner.name} 以 ${this.bo3.teamAMapsWon} : ${this.bo3.teamBMapsWon} 赢得本场 BO${this.bo3.bestOf} 胜利！`,
        'ROUND',
        'highlight',
      );
      return;
    }

    // Advance to next map in series
    this.bo3.currentMapIndex += 1;
    this.selectMapLineups();
    const nextMapId = this.bo3.mapOrder[this.bo3.currentMapIndex] ?? 'abyss';
    this.currentMap = mapForTeams(MAPS_BY_ID[nextMapId], this.teamA, this.teamB);
    this.teamARounds = 0;
    this.teamBRounds = 0;
    this.roundHistory = [];
    this.killFeed = [];
    this.lossStreakA = 0;
    this.lossStreakB = 0;
    this.lastRoundWinner = null;
    this.startMap(1);
  }

  /** Only a visible opponent plant is eligible for training-ground scouting. */
  public scrimPlantObservation(): {round:number;site:SiteId}|undefined {
    if(this.phase==='ROUND_END'&&this.attackingSide==='B'&&this.spikeSite)
      return {round:this.roundNumber,site:this.spikeSite};
  }

  public getSeriesMapResults(): MapScoreRecord[] {
    return [...this.mapScoreRecords];
  }

  private clonePlayerList(list: LivePlayerState[]): LivePlayerState[] {
    return list.map((p) => ({
      ...p,
      assists: p.assists ?? 0,
      position: { ...p.position },
      utilityCharges: p.utilityCharges ? { ...p.utilityCharges } : undefined,
      buyDetail: p.buyDetail
        ? {
            ...p.buyDetail,
            utilityPurchased: { ...p.buyDetail.utilityPurchased },
            utilityTotalCharges: { ...p.buyDetail.utilityTotalCharges },
          }
        : undefined,
    }));
  }

  private buildSerializedState(
    isCareerMatch = this.isCareerMatchFlag,
    pendingAdvanceAfterRoundEnd = false,
  ): SerializedLiveMatchState {
    const plan = this.phase === 'MATCH_END' ? undefined : this.tacticalAI.getPlan();
    return {
      version: 1,
      matchId: this.matchId,
      ...(this.historicalMapPool && { historicalMapPool: this.historicalMapPool }),
      ...(this.internationalExperience && { internationalExperience: this.internationalExperience }),
      isCareerMatch,
      teamAId: this.teamA.id,
      teamBId: this.teamB.id,
      // Keep the series registration, not whichever five played the current map.
      teamA: this.baseTeamA,
      teamB: this.baseTeamB,
      bestOf: this.bo3.bestOf,
      controlledSide: this.controlledSide,
      isHighStakesMatch: this.isHighStakesMatch,
      buyPhaseDurationSec: this.buyPhaseDurationSec,
      roundEndDurationSec: this.roundEndDurationSec,
      mapDrafts: this.mapDrafts,
      ...(simulatorVetoReceipts.has(this)?{bansBySide:simulatorVetoReceipts.get(this)}:{}),
      seedKey: this.seedKey,
      prngState: this.readPrngState(),
      bo3: {
        ...this.bo3,
        mapOrder: [...this.bo3.mapOrder],
        mapScores: this.bo3.mapScores.map((s) => ({ ...s })),
      },
      mapScoreRecords: this.mapScoreRecords.map(cloneMapScore),
      initialAttackingSide: this.initialAttackingSide,
      roundNumber: this.roundNumber,
      teamARounds: this.teamARounds,
      teamBRounds: this.teamBRounds,
      attackingSide: this.attackingSide,
      lossStreakA: this.lossStreakA,
      lossStreakB: this.lossStreakB,
      lastRoundWinner: this.lastRoundWinner,
      roundHistory: [...this.roundHistory],
      ...(pendingAdvanceAfterRoundEnd && this.weaponRecovery?.orders.length ? {
        weaponRecovery: {
          ...structuredClone(this.weaponRecovery), roundSec: this.roundElapsedSec,
          drops: this.droppedWeapons.map(d => ({ ...d, position: { ...d.position } })),
        },
      } : {}),
      killFeed: [...this.killFeed],
      commentaryFeed: [...this.commentaryFeed],
      heatmapPoints: [...this.heatmapPoints],
      priorMapsTotals: Array.from(this.priorMapsTotalsById.values()).map((t) => ({
        ...t,
      })),
      players: this.clonePlayerList(this.players),
      preBuyBaselineA: this.clonePlayerList(this.preBuyBaselineA),
      preBuyBaselineB: this.clonePlayerList(this.preBuyBaselineB),
      ...(this.coachOpening ? { coachOpening: structuredClone(this.coachOpening) } : {}),
      ...(this.queuedOpening ? { queuedOpening: structuredClone(this.queuedOpening) } : {}),
      ...(this.whiteboard ? { whiteboard: structuredClone(this.whiteboard) } : {}),
      ...(this.queuedWhiteboard ? { queuedWhiteboard: structuredClone(this.queuedWhiteboard) } : {}),
      teamAEconomy: { ...this.teamAEconomy },
      teamBEconomy: { ...this.teamBEconomy },
      coachBuyOrderA: this.coachBuyOrderA,
      coachBuyOrderB: this.coachBuyOrderB,
      nextRoundBuyOrderA: this.nextRoundBuyOrderA,
      nextRoundBuyOrderB: this.nextRoundBuyOrderB,
      coachOverrides: { ...this.coachOverrides },
      teamTacticA: this.teamTacticA,
      teamTacticB: this.teamTacticB,
      tacticalMarkers: this.tacticalMarkers.map((m) => ({
        ...m,
        position: { ...m.position },
      })),
      autoCoachTimeout:this.autoCoachTimeout,
      timeoutsLeftA: this.timeoutsLeftA,
      timeoutsLeftB: this.timeoutsLeftB,
      timeoutBuffStateA: this.timeoutBuffStateA
        ? { ...this.timeoutBuffStateA }
        : null,
      timeoutBuffStateB: this.timeoutBuffStateB
        ? { ...this.timeoutBuffStateB }
        : null,
      streakyStates: { ...this.streakyStates },
      playerAgentFitBonus: { ...this.playerAgentFitBonus },
      pistolSeedA: this.pistolSeedA,
      pistolSeedB: this.pistolSeedB,
      ...(plan ? {
        targetSite: plan.targetSite,
        secondarySite: plan.secondarySite,
        defaultDurationSec: plan.defaultDurationSec,
        ...(plan.splitThroughMid ? { splitThroughMid: true } : {}),
      } : {}),
      uidCounter: this.uidCounter,
      totalClockSec: this.totalClockSec,
      phaseTimerSec: this.phaseTimerSec,
      buyPhaseTotalSec: this.buyPhaseTotalSec,
      pendingAdvanceAfterRoundEnd,
      updatedAt: new Date().toISOString(),
    };
  }

  private captureRoundStartCheckpoint(): void {
    this.roundStartCheckpoint = this.buildSerializedState(this.isCareerMatchFlag, false);
  }

  public setCareerMatchFlag(isCareerMatch: boolean): void {
    this.isCareerMatchFlag = isCareerMatch;
    if (this.roundStartCheckpoint) {
      this.roundStartCheckpoint.isCareerMatch = isCareerMatch;
    }
  }

  public exportResumeState(
    isCareerMatch = this.isCareerMatchFlag,
  ): SerializedLiveMatchState | null {
    this.isCareerMatchFlag = isCareerMatch;
    if (this.phase === 'MATCH_END') return null;
    if (this.phase === 'BUY_PHASE') {
      return this.buildSerializedState(isCareerMatch, false);
    }
    if (this.phase === 'ROUND_END') {
      return this.buildSerializedState(isCareerMatch, true);
    }
    if (this.roundStartCheckpoint) {
      return {
        ...this.roundStartCheckpoint,
        autoCoachTimeout:this.autoCoachTimeout,
        timeoutsLeftA:this.timeoutsLeftA, timeoutsLeftB:this.timeoutsLeftB,
        timeoutBuffStateA:this.timeoutBuffStateA, timeoutBuffStateB:this.timeoutBuffStateB,
        queuedOpening: this.queuedOpening ? structuredClone(this.queuedOpening) : undefined,
        queuedWhiteboard: this.queuedWhiteboard ? structuredClone(this.queuedWhiteboard) : undefined,
        isCareerMatch,
        updatedAt: new Date().toISOString(),
      };
    }
    return this.buildSerializedState(isCareerMatch, false);
  }

  /** 直播间另存操作状态。局内仍回到该回合准备期，已扣的暂停和赛后待确认结果不可回滚。 */
  public exportSessionState(isCareerMatch: boolean): SerializedLiveMatchState | null {
    if (this.phase === 'MATCH_END') return isCareerMatch
      ? { ...this.buildSerializedState(true), awaitingConfirmation: true }
      : null;
    const phase = this.activeTimeoutTeam ? this.phaseBeforeTimeout : this.phase;
    const base = this.activeTimeoutTeam && (phase === 'BUY_PHASE' || phase === 'ROUND_END')
      ? this.buildSerializedState(isCareerMatch, phase === 'ROUND_END')
      : this.exportResumeState(isCareerMatch)!;
    return {
      ...base, paused: this.paused, simSpeed: this.simSpeed,
      autoCoachTimeout:this.autoCoachTimeout,
      timeoutsLeftA: this.timeoutsLeftA,
      timeoutsLeftB: this.timeoutsLeftB,
      timeoutBuffStateA: this.timeoutBuffStateA ? { ...this.timeoutBuffStateA } : null,
      timeoutBuffStateB: this.timeoutBuffStateB ? { ...this.timeoutBuffStateB } : null,
      ...(this.activeTimeoutTeam ? { pendingTimeoutTeam: this.activeTimeoutTeam, pendingOrderRound:this.orderRound() } : {}),
      ...(this.timeoutPreviewWasPaused !== undefined ? { timeoutPreviewWasPaused: this.timeoutPreviewWasPaused } : {}),
      ...(this.activeTimeoutTeam === this.controlledSide &&
        (phase !== 'BUY_PHASE' || this.resumedWhiteboardTimeoutForNext) ? { whiteboardTimeoutForNext: true } : {}),
    };
  }

  private applyRestoredState(saved: SerializedLiveMatchState): void {
    this.isCareerMatchFlag = saved.isCareerMatch;
    this.initialAttackingSide = saved.initialAttackingSide;
    this.roundNumber = saved.roundNumber;
    this.refreshInternationalPressure();
    this.teamARounds = saved.teamARounds;
    this.teamBRounds = saved.teamBRounds;
    this.attackingSide = saved.attackingSide;
    this.lossStreakA = saved.lossStreakA;
    this.lossStreakB = saved.lossStreakB;
    this.lastRoundWinner = saved.lastRoundWinner;
    this.roundHistory = [...saved.roundHistory ?? []];
    this.killFeed = [...saved.killFeed ?? []];
    this.commentaryFeed = [...saved.commentaryFeed ?? []];
    this.heatmapPoints = [...saved.heatmapPoints ?? []];
    this.mapScoreRecords = saved.mapScoreRecords.map(record => {
      const score = cloneMapScore(record);
      if (!score.playerTotals && !score.combatAwards) return score;
      const awards = mapCombatAwards(score);
      return { ...score, mvpPlayerId: awards?.mvpPlayerId ?? '', combatAwards: awards ?? undefined };
    });
    this.priorMapsTotalsById.clear();
    for (const row of saved.priorMapsTotals) {
      this.priorMapsTotalsById.set(row.playerId, { ...row, assists: row.assists ?? 0 });
    }
    this.players = this.clonePlayerList(saved.players);
    this.players.forEach(initCombatScore);
    this.preBuyBaselineA = this.clonePlayerList(saved.preBuyBaselineA);
    this.preBuyBaselineB = this.clonePlayerList(saved.preBuyBaselineB);
    this.preBuyBaselineA.forEach(initCombatScore);
    this.preBuyBaselineB.forEach(initCombatScore);
    this.coachOpening = saved.coachOpening ? structuredClone(saved.coachOpening) : undefined;
    this.queuedOpening = saved.queuedOpening ? structuredClone(saved.queuedOpening) : undefined;
    this.whiteboard = saved.whiteboard ? structuredClone(saved.whiteboard) : undefined;
    this.queuedWhiteboard = saved.queuedWhiteboard ? structuredClone(saved.queuedWhiteboard) : undefined;
    this.teamAEconomy = { ...saved.teamAEconomy };
    this.teamBEconomy = { ...saved.teamBEconomy };
    this.coachBuyOrderA = saved.coachBuyOrderA;
    this.coachBuyOrderB = saved.coachBuyOrderB;
    this.nextRoundBuyOrderA = saved.nextRoundBuyOrderA;
    this.nextRoundBuyOrderB = saved.nextRoundBuyOrderB;
    this.coachOverrides = { ...saved.coachOverrides };
    this.teamTacticA = saved.teamTacticA;
    this.teamTacticB = saved.teamTacticB;
    this.tacticalMarkers = (saved.tacticalMarkers ?? []).map((m) => ({
      ...m,
      position: { ...m.position },
    }));
    this.timeoutsLeftA = saved.timeoutsLeftA ?? 2;
    this.timeoutsLeftB = saved.timeoutsLeftB ?? 2;
    this.timeoutBuffStateA = saved.timeoutBuffStateA
      ? { ...saved.timeoutBuffStateA }
      : null;
    this.timeoutBuffStateB = saved.timeoutBuffStateB
      ? { ...saved.timeoutBuffStateB }
      : null;
    this.streakyStates = { ...saved.streakyStates };
    this.playerAgentFitBonus = { ...saved.playerAgentFitBonus };
    const active = this.players;
    this.mapUtility={A:coachVctUtility(this.teamA,vctTeamUtility(active.filter(p=>p.teamSide==='A').map(p=>p.agentId),this.currentMap.id)),
      B:coachVctUtility(this.teamB,vctTeamUtility(active.filter(p=>p.teamSide==='B').map(p=>p.agentId),this.currentMap.id))};
    this.updateCompositionRelay();
    this.pistolSeedA = saved.pistolSeedA;
    this.pistolSeedB = saved.pistolSeedB;
    this.uidCounter = saved.uidCounter;
    this.totalClockSec = saved.totalClockSec;
    this.povPlayerId = this.players[0]?.playerId ?? null;

    if (saved.awaitingConfirmation) {
      this.phase = 'MATCH_END';
      return;
    }
    if (saved.pendingAdvanceAfterRoundEnd) {
      const recovery = saved.weaponRecovery;
      const entry = this.roundHistory.at(-1);
      if (recovery && entry?.roundNumber === saved.roundNumber && !this.hasMapWinner()) {
        const { drops, roundSec, remainingSec, unsafeSpike, orders } = structuredClone(recovery);
        const usedPlayers = new Set<string>(), usedDrops = new Set<string>();
        const legal = orders.filter(order => {
          const p = this.players.find(actor => actor.playerId === order.playerId);
          const drop = drops.find(d => d.id === order.dropId && d.droppedAtRound === this.roundNumber);
          if (!p || !drop || !isWeaponUpgrade(p.weaponId, drop.weaponId) ||
              usedPlayers.has(p.playerId) || usedDrops.has(drop.id) ||
              // Opponents may have moved along their own reservations since the whistle.
              !safeRecoveryRoute(p, drop, { map: this.currentMap, players: [], unsafeSpike })) return false;
          usedPlayers.add(p.playerId);
          usedDrops.add(drop.id);
          return true;
        });
        if (legal.length) {
          this.weaponRecovery = { remainingSec, orders: legal, unsafeSpike };
          this.roundElapsedSec = roundSec;
          this.droppedWeapons = drops;
          this.lastRoundBanner = {
            roundNumber: entry.roundNumber, winnerSide: entry.winnerSide,
            winnerShortName: (entry.winnerSide === 'A' ? this.teamA : this.teamB).shortName,
            reason: entry.reason, badge: entry.badge, clutchPlayerHandle: entry.clutchPlayerHandle,
          };
          this.phase = 'ROUND_END';
          this.phaseTimerSec = Math.max(saved.phaseTimerSec, remainingSec);
          return;
        }
      }
      if (saved.pendingTimeoutTeam) {
        this.phase = 'ROUND_END';
        this.phaseTimerSec = saved.phaseTimerSec;
      } else {
        this.advanceAfterRoundEnd();
      }
      return;
    }

    this.roundElapsedSec = 0;
    this.phaseTimeRemainingSec = ROUND_TIME_SEC;
    this.spikePlanted = false;
    this.spikeSite = null;
    this.spikePosition = null;
    this.spikeTimerSec = SPIKE_DURATION_SEC;
    this.droppedWeapons = [];
    this.firstBloodTakenInRound = false;
    this.activeClutch = null;
    this.clutchWasActiveInRound = false;
    this.killsInCurrentRoundByPlayer.clear();
    this.aceCandidateId = undefined;
    this.utilitySystem.resetRound();
    this.combatResolver.resetRound();

    const atkTeam = this.attackingSide === 'A' ? this.teamA : this.teamB;
    const defTeam = this.attackingSide === 'A' ? this.teamB : this.teamA;
    this.tacticalAI.initRound({
      map: this.currentMap,
      players: this.players,
      rosterById: this.rosterById,
      matchStyles: this.matchStyles,
      attackingSide: this.attackingSide,
      roundNumber: this.roundNumber,
      teamAScore: this.teamARounds,
      teamBScore: this.teamBRounds,
      attackingMastery: atkTeam.mapMastery[this.currentMap.id] ?? 80,
      defendingMastery: defTeam.mapMastery[this.currentMap.id] ?? 80,
      attackScript: scriptFor(atkTeam, this.currentMap.id, 'attack'),
      defenseScript: scriptFor(defTeam, this.currentMap.id, 'defense'),
      attackingStyleRating: atkTeam.attackRating + this.mapUtility[this.attackingSide] - this.mapUtility[this.attackingSide==='A'?'B':'A'],
      defendingStyleRating: defTeam.defenseRating + this.mapUtility[this.attackingSide==='A'?'B':'A'] - this.mapUtility[this.attackingSide],
      recentAttacks: this.roundHistory.filter(r => r.attackingSide === this.attackingSide),
      captains: { A: this.teamAIglStats, B: this.teamBIglStats },
      callSeed: this.seedKey,
      rng: this.rng,
      overrideTargets: saved.targetSite && saved.secondarySite && saved.defaultDurationSec !== undefined ? {
        targetSite: saved.targetSite,
        secondarySite: saved.secondarySite,
        defaultDurationSec: saved.defaultDurationSec,
      } : undefined,
    });
    if (this.teamTacticA !== 'DEFAULT') {
      this.tacticalAI.setTeamTactic(
        'A',
        this.teamTacticA,
        this.currentMap,
        this.players,
        this.attackingSide,
        0,
        false,
        this.teamAIglStats.calling,
      );
    }
    if (this.teamTacticB !== 'DEFAULT') {
      this.tacticalAI.setTeamTactic(
        'B',
        this.teamTacticB,
        this.currentMap,
        this.players,
        this.attackingSide,
        0,
        false,
        this.teamBIglStats.calling,
      );
    }
    if (this.coachOpening) this.tacticalAI.setFormation(this.coachOpening.plan.orders,
      this.controlledSide === this.attackingSide, this.currentMap);
    this.tacticalAI.getPlan().splitThroughMid = saved.splitThroughMid === true;
    this.tacticalAI.syncPositionsToCurrent(this.players);
    this.winProbTeamA = this.computeBaselineWinProbA();

    if (this.buyPhaseDurationSec > 0) {
      this.phase = 'BUY_PHASE';
      this.buyPhaseTotalSec = saved.buyPhaseTotalSec || this.buyPhaseDurationSec;
      this.phaseTimerSec =
        saved.phaseTimerSec > 0.2 ? saved.phaseTimerSec : this.buyPhaseDurationSec;
    } else {
      this.phase = 'LIVE_ROUND';
      this.buyPhaseTotalSec = 0;
      this.phaseTimerSec = 0;
      this.announceCounterBuys();
    }
    this.captureRoundStartCheckpoint();
  }

  private readPresentation(): BroadcastPresentation {
    const warnings: ActiveUtilityInstance[] = [];
    for (const cast of this.utilitySystem.pendingCasts) {
      if (cast.utilityType !== 'blast' && cast.utilityType !== 'molly') continue;
      const windowSec = cast.utilityType === 'molly' ? areaWarningSec(cast.abilityId) : cast.totalDelaySec;
      if (cast.remainingDelaySec > windowSec) continue;
      warnings.push({
        id: 'warning-' + cast.id, ownerSide: cast.ownerSide, ownerPlayerId: cast.ownerPlayerId,
        agentId: cast.agentId, utilityType: 'blast-warning', position: cast.targetPos,
        abilityId: cast.abilityId, label: cast.label, radius: cast.radius, remainingSec: cast.remainingDelaySec, totalSec: windowSec,
      });
    }
    return { roundSec: this.roundElapsedSec, positionCuts: { ...this.positionCuts }, warnings };
  }

  /** 仅在有观战观察器时读。观察器同步复制所需字段，不接管仿真或时钟。 */
  private readReplayObservation(): ReplayObservation {
    const ai = this.tacticalAI.getPlan()
      ? this.tacticalAI.getSnapshotState(this.spikePlanted, this.spikeSite, this.spikePosition)
      : undefined;
    return {
      matchId: this.matchId, map: this.currentMap, teamA: this.teamA, teamB: this.teamB,
      phase: this.phase, bo3: this.bo3, teamARounds: this.teamARounds, teamBRounds: this.teamBRounds,
      round: {
        roundNumber: this.roundNumber, half: this.roundNumber <= 12 ? 1 : this.roundNumber <= 24 ? 2 : 'OT',
        attackingSide: this.attackingSide, phaseTimeRemainingSec: this.phaseTimeRemainingSec,
        roundElapsedSec: this.roundElapsedSec, roundHistory: this.roundHistory,
        spikePlanted: this.spikePlanted, spikePosition: this.spikePosition, spikeTimerSec: this.spikeTimerSec,
        defuseProgress: ai?.defuseProgress, isFakeDefuse: ai?.isFakeDefuse, clutchState: this.activeClutch,
        defusingPlayerId: ai?.defusingPlayerId, defuseCue: ai?.defuseCue,
      },
      players: this.players, activeUtilities: this.utilitySystem.activeUtilities,
      droppedWeapons: this.droppedWeapons, killFeed: this.killFeed,
      abilityHighlights: this.abilityHighlights, lastRoundBanner: this.lastRoundBanner,
      tracers: this.tracers, damagePopups: this.damagePopups, presentation: this.readPresentation(),
    };
  }

  public getSnapshot(): SimulationSnapshot {
    const playersById: Record<string, LivePlayerState> = {};
    const clonedPlayers = this.players.map((p) => {
      const copy: LivePlayerState = {
        ...p,
        position: { ...p.position },
        utilityCharges: p.utilityCharges ? { ...p.utilityCharges } : undefined,
        buyDetail: p.buyDetail
          ? {
              ...p.buyDetail,
              utilityPurchased: { ...p.buyDetail.utilityPurchased },
              utilityTotalCharges: { ...p.buyDetail.utilityTotalCharges },
            }
          : undefined,
      };
      playersById[copy.playerId] = copy;
      return copy;
    });

    // 仅比分地图没有战术计划；读入回合结束检查点也可能直接完赛。
    const aiSnap = !this.currentMap.scoreOnly && this.tacticalAI.getPlan()
      ? this.tacticalAI.getSnapshotState(this.spikePlanted, this.spikeSite, this.spikePosition)
      : undefined;

    const half: LiveRoundState['half'] =
      this.roundNumber <= 12 ? 1 : this.roundNumber <= 24 ? 2 : 'OT';

    const seriesTotals: SeriesPlayerTotals[] = Array.from(
      this.priorMapsTotalsById.values(),
    ).map((prev) => {
      if (this.phase === 'MATCH_END') {
        return { ...prev };
      }
      const cur = playersById[prev.playerId];
      if (!cur) return { ...prev };
      return addCombatCounters({
        ...prev,
        kills: prev.kills + cur.kills,
        deaths: prev.deaths + cur.deaths,
        assists: prev.assists + cur.assists,
        damageDealt: prev.damageDealt + this.mapDamage(cur, this.roundHistory.length),
        firstKills: prev.firstKills + (cur.firstKills ?? 0),
        clutchesWon: prev.clutchesWon + (cur.clutchesWon ?? 0),
      }, cur);
    });

    const telKey = (aiSnap ? this.tacticalAI.intentKey(this.roundElapsedSec) : "") + `${this.currentMap.id}:${this.roundNumber}:${this.attackingSide}:${this.spikePlanted}:${aiSnap?.targetSite}:${this.spikeSite ?? ''}:${this.teamTacticA}:${this.teamTacticB}:${this.tacticalMarkers.map((m) => m.id).join(',')}`;
    if (telKey !== this.cachedTelestratorKey) {
      this.cachedTelestratorKey = telKey;
      this.cachedTelestratorRoutes = !aiSnap ? [] : this.tacticalAI.buildTelestratorRoutes(
        this.currentMap,
        this.attackingSide,
        this.spikePlanted,
        this.spikeSite,
        this.tacticalMarkers,
        this.players,
        this.roundElapsedSec,
      );
    }

    const controlledBuyOrder =
      this.controlledSide === 'A' ? this.coachBuyOrderA : this.coachBuyOrderB;
    const controlledNextBuyOrder =
      this.controlledSide === 'A'
        ? this.nextRoundBuyOrderA
        : this.nextRoundBuyOrderB;
    const controlledTactic =
      this.controlledSide === 'A' ? this.teamTacticA : this.teamTacticB;

    return {
      matchId: this.matchId,
      teamA: this.teamA,
      teamB: this.teamB,
      controlledSide: this.controlledSide,
      initialAttackingSide: this.initialAttackingSide,
      map: this.currentMap,
      phase: this.phase,
      simSpeed: this.simSpeed,
      paused: this.paused,
      povPlayerId: this.povPlayerId,
      manualPovOverride: this.manualPovLocked,
      coachBuyOrder: controlledBuyOrder,
      nextRoundBuyOrder: controlledNextBuyOrder,
      teamTactic: controlledTactic,
      iglCall: aiSnap ? this.currentIglCall() : undefined,
      ...(aiSnap && this.phase !== 'MATCH_END' && this.internationalPressureRows
        ? { internationalPressure: this.internationalPressureRows } : {}),
      timeout: {
        teamATimeoutsLeft: this.timeoutsLeftA,
        teamBTimeoutsLeft: this.timeoutsLeftB,
        activeTimeoutTeam: this.activeTimeoutTeam,
        selectedBuff: this.lastSelectedBuff,
        unavailable: !!(this.controlledSide==='A'?this.timeoutBuffStateA:this.timeoutBuffStateB) ||
          (this.phase==='ROUND_END' && !!this.hasMapWinner()),
        ...(this.activeTimeoutTeam && {orderRound:this.orderRound(),orderAttack:this.computeAttackingSideForRound(this.orderRound())}),
        remainingPauseSec: 0,
        teamABuff: this.timeoutBuffStateA ? { ...this.timeoutBuffStateA } : null,
        teamBBuff: this.timeoutBuffStateB ? { ...this.timeoutBuffStateB } : null,
      },
      tacticalMarkers: this.tacticalMarkers.map((m) => ({
        ...m,
        position: { ...m.position },
      })),
      bo3: {
        ...this.bo3,
        mapOrder: [...this.bo3.mapOrder],
        mapScores: this.bo3.mapScores.map((s) => ({ ...s })),
      },
      round: {
        roundNumber: this.roundNumber,
        half,
        attackingSide: this.attackingSide,
        phaseTimeRemainingSec: Number(this.phaseTimeRemainingSec.toFixed(1)),
        roundElapsedSec: Number(this.roundElapsedSec.toFixed(2)),
        spikePlanted: this.spikePlanted,
        spikeSite: this.spikeSite,
        spikePosition: this.spikePosition ? { ...this.spikePosition } : null,
        spikeTimerSec: Number(this.spikeTimerSec.toFixed(1)),
        winProbabilityTeamA: Number(this.winProbTeamA.toFixed(3)),
        roundHistory: [...this.roundHistory],
        tacticalPhase: this.phase === 'BUY_PHASE' ? 'BUY' : aiSnap?.tacticalPhase,
        targetSite: aiSnap?.targetSite ?? null,
        plantingProgress: aiSnap?.plantingProgress,
        plantingPlayerId: aiSnap?.plantingPlayerId,
        defuseProgress: aiSnap?.defuseProgress,
        defusingPlayerId: aiSnap?.defusingPlayerId,
        isFakeDefuse: aiSnap?.isFakeDefuse,
        spikeHalfDefused: aiSnap?.spikeHalfDefused,
        defuseCue: aiSnap?.defuseCue,
        teamAEconomy: this.currentMap.scoreOnly ? undefined : { ...this.teamAEconomy },
        teamBEconomy: this.currentMap.scoreOnly ? undefined : { ...this.teamBEconomy },
        clutchState: this.activeClutch ? { ...this.activeClutch } : null,
        sideSwapBanner: this.sideSwapBanner ? { ...this.sideSwapBanner } : null,
        buyPhaseRemainingSec:
          this.phase === 'BUY_PHASE' ? Number(this.phaseTimerSec.toFixed(2)) : 0,
        buyPhaseTotalSec: this.buyPhaseTotalSec,
        weaponRecoveryRemainingSec: this.weaponRecovery?.remainingSec,
        barrierDropBanner: this.barrierDropBanner
          ? {
              roundNumber: this.barrierDropBanner.roundNumber,
              remainingSec: Number(this.barrierDropBanner.remainingSec.toFixed(2)),
            }
          : null,
      },
      teamARounds: this.teamARounds,
      teamBRounds: this.teamBRounds,
      players: clonedPlayers,
      playersById,
      activeUtilities: this.utilitySystem.activeUtilities.map((u) => ({
        ...u,
        position: { ...u.position },
      })),
      droppedWeapons: this.droppedWeapons.map((d) => ({
        ...d,
        position: { ...d.position },
      })),
      killFeed: [...this.killFeed],
      commentaryFeed: [...this.commentaryFeed],
      abilityHighlights: this.abilityHighlights.map(e => ({ ...e })),
      ultimateCasts: this.activeUltBadges,
      tracers: [...this.tracers],
      damagePopups: [...this.damagePopups],
      presentation: this.readPresentation(),
      telestratorRoutes: this.cachedTelestratorRoutes,
      lastRoundBanner: this.lastRoundBanner ? { ...this.lastRoundBanner } : null,
      seriesTotals,
      mapScoreRecords: [...this.mapScoreRecords],
      heatmapPoints: [...this.heatmapPoints],
    };
  }
}

export function runHeadlessMap(
  teamA: Team,
  teamB: Team,
  mapId: MapId = 'abyss',
  rng?: () => number,
): SimulationSnapshot {
  const sim = new MatchSimulator({
    matchId: `headless-${mapId}`,
    teamA,
    teamB,
    bestOf: 3,
    mapOrder: [mapId, 'bind', 'haven'],
    buyPhaseDurationSec: 0,
    roundEndDurationSec: 0,
    rng,
  });
  sim.fastForwardMap();
  return sim.getSnapshot();
}
