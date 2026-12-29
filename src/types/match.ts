import type { BuyTier, MapId, Point2D, SiteId } from './vct';

export type MatchPhase =
  | 'PRE_MATCH_BP'
  | 'BUY_PHASE'
  | 'LIVE_ROUND'
  | 'POST_PLANT'
  | 'ROUND_END'
  | 'TACTICAL_TIMEOUT'
  | 'MATCH_END';

export type TeamSide = 'A' | 'B';

export interface CombatCounters {
  /** Sum before dividing, and the number of completed rounds with verified events. */
  acsPoints?: number;
  acsRounds?: number;
  nonDamageAssists?: number;
  shotHits?: number;
  headshotHits?: number;
  firstDeaths?: number;
}

export interface CombatPlayerTotals extends CombatCounters {
  playerId: string;
  handle: string;
  teamSide: TeamSide;
  agentId: string;
  kills: number;
  deaths: number;
  assists: number;
  damageDealt: number;
  firstKills: number;
  clutchesWon: number;
  roundsPlayed: number;
}

export interface CombatAwards {
  mvpPlayerId: string;
  svpPlayerId?: string;
  teamMvpPlayerIds: Partial<Record<TeamSide, string>>;
}
export type TacticalStance = 'ATTACK' | 'DEFEND';
export type MicroCommandType =
  | 'AUTO'
  | 'LURK'
  | 'AGGRESSIVE_PEEK'
  | 'HOLD_ANGLE'
  | 'REFRAG'
  | 'FALL_BACK';

export type CoachBuyOrder =
  | 'AUTO'
  | 'FULL_BUY'
  | 'FORCE_BUY'
  | 'HALF_BUY'
  | 'ECO';

export type TeamTacticCommand =
  | 'DEFAULT'
  | 'EXECUTE_A'
  | 'EXECUTE_B'
  | 'EXECUTE_C'
  | 'FAKE_ROTATE'
  | 'AGGRO_INFO'
  | 'SAVE';

export interface MapLineupOverrides {
  /** Ordered first-team seats chosen for this map. Absent means the default five. */
  teamALineup?: string[];
  teamBLineup?: string[];
}

export type MapParticipants = Record<TeamSide, readonly string[]>;

export interface MatchMapDraftConfig extends MapLineupOverrides {
  mapId: MapId;
  startingAttackSide: TeamSide;
  teamAAgents?: Record<string, string>;
  teamBAgents?: Record<string, string>;
}

export type SimSpeed = 0.5 | 1 | 2 | 4;

export type TacticalPhase =
  | 'BUY'
  | 'DEFAULT'
  | 'EXECUTE'
  | 'POST_PLANT'
  | 'RETAKE'
  | 'CLUTCH'
  | 'SAVE';

export type BuyStrategy =
  | 'PISTOL'
  | 'ECO'
  | 'HALF_BUY'
  | 'FORCE_BUY'
  | 'FULL_BUY'
  | 'BONUS'
  | 'OVERTIME';

export type BuyTagLabel =
  | 'PISTOL'
  | 'ECO'
  | 'SEMI'
  | 'FORCE BUY'
  | 'BONUS'
  | 'FULL BUY';

export type ArmorTier = 'NONE' | 'LIGHT' | 'HEAVY';

export type CoachLoadout = Pick<PlayerBuyDetail,
  'primaryWeaponId' | 'primaryPayerId' | 'sidearmId' | 'armorTier' | 'utilityPurchased'> & { keepArmor?: boolean };
export interface CoachPose { position: Point2D; facingRad: number; lane?: SiteId | 'Mid'; rush?: boolean }
export interface CoachOrder {
  playerId: string;
  agentId: string;
  buy?: CoachLoadout;
  pose?: CoachPose;
}
export interface CoachPlan {
  mapId: MapId;
  roundNumber: number;
  attacking: boolean;
  orders: CoachOrder[];
}
export interface CoachDefault extends CoachPose {
  playerId: string;
  buyDetail: PlayerBuyDetail;
  intentLabel?: string;
}

export type WhiteboardSlot = 'C' | 'Q' | 'E';
export type WhiteboardUtility = 'smoke' | 'flash' | 'recon';
export interface WhiteboardMark {
  slot: WhiteboardSlot;
  point: Point2D;
  snap: boolean;
  after: number;
}
export interface WhiteboardOrder {
  playerId: string;
  agentId: string;
  route: Point2D[];
  sync?: number[];
  marks: WhiteboardMark[];
  watch?: Point2D;
}
export interface WhiteboardPlan {
  mapId: MapId;
  roundNumber: number;
  attacking: boolean;
  orders: WhiteboardOrder[];
}

export interface CounterBuyRecord {
  /** Inferred from pre-buy public team cash and past scores, never opponent loadouts. */
  window: 'pistol' | 'light-armor' | 'bonus';
  weaponId: 'marshal' | 'outlaw';
  purchased?: string;
}

export interface PlayerBuyDetail {
  /** Actual self-paid counter purchase, absent on retained/manual/gifted weapons. */
  counterBuy?: CounterBuyRecord['window'];
  startingCredits: number;
  primaryWeaponId: string | null;
  /** 未指定时由持有人自付。自动发枪保留未获代买的报价，供教练撤销或改购。 */
  primaryPayerId?: string;
  autoBuyFallback?: PlayerBuyDetail;
  /** Ordinary AI loadout if a manual Operator acquisition uses this available slot. */
  operatorFallback?: PlayerBuyDetail;
  sidearmId: string;
  armorTier: ArmorTier;
  armorAmount: number;
  utilityPurchased: Record<'C' | 'Q' | 'E', number>;
  utilityTotalCharges: Record<'C' | 'Q' | 'E', number>;
  weaponSpent: number;
  armorSpent: number;
  utilitySpent: number;
  creditsSpent: number;
  creditsRemaining: number;
}

export interface TeamEconomyState {
  side: TeamSide;
  /** Present only when this team had a legal automatic counter-buy opportunity. */
  counterBuy?: CounterBuyRecord;
  totalCredits: number;
  avgCredits: number;
  totalSpent: number;
  equipmentValue: number;
  buyStrategy: BuyStrategy;
  buyLabel: BuyTagLabel;
  buyTier: BuyTier;
  lossStreak: number;
  lossBonusTier: 1900 | 2400 | 2900;
  nextLossBonusTier: 1900 | 2400 | 2900;
}

export interface DroppedWeapon {
  id: string;
  weaponId: string;
  position: Point2D;
  droppedAtRound: number;
  ownerSide?: TeamSide;
}

export interface RoundRecoveryOrder {
  playerId: string;
  dropId: string;
}

export interface PostRoundWeaponPickup extends RoundRecoveryOrder {
  side: TeamSide;
  weaponId: string;
  previousWeaponId: string;
  sourceSide?: TeamSide;
}

/** Mid-window checkpoint; older saves intentionally have no such section. */
export interface RoundRecoveryCheckpoint {
  remainingSec: number;
  roundSec: number;
  orders: RoundRecoveryOrder[];
  drops: DroppedWeapon[];
  unsafeSpike?: Point2D;
}

export interface ClutchState {
  active: boolean;
  playerId: string;
  playerHandle: string;
  teamSide: TeamSide;
  enemyCount: number;
  vsLabel: string;
}

export type RoundMedalBadge =
  | 'FLAWLESS'
  | 'CLUTCH'
  | 'THRIFTY'
  | 'ACE'
  | 'TEAM_ACE';

export interface CommentaryEntry {
  id: string;
  timestampSec: number;
  roundNumber: number;
  text: string;
  category: 'TACTIC' | 'UTILITY' | 'KILL' | 'CLUTCH' | 'SPIKE' | 'ROUND';
  importance: 'normal' | 'highlight';
}

export interface Bo3MapScore {
  mapId: MapId;
  teamARounds: number;
  teamBRounds: number;
  winnerSide: TeamSide | null;
}

export interface Bo3ProgressState {
  seriesId: string | null;
  bestOf: 1 | 3 | 5;
  currentMapIndex: number;
  mapOrder: MapId[];
  teamAMapsWon: number;
  teamBMapsWon: number;
  mapScores: Bo3MapScore[];
}

export type AttackCallId = 'spread' | 'quiet' | 'execute' | 'split' | 'fake' | 'eco';
export type DefenseCallId = 'cover' | 'shade' | 'stack' | 'probe' | 'retake' | 'ambush';
export type TacticalAdjustment = 'pick' | 'reset' | 'pivot';

export interface TacticalRead {
  site: SiteId;
  count: number;
  at: number;
}

export interface RoundStrategyHistory {
  attack?: AttackCallId;
  defense?: DefenseCallId;
  adjustment?: TacticalAdjustment;
  reads?: Partial<Record<TeamSide, TacticalRead>>;
}

export interface RoundHistoryEntry {
  /** Compact review sample captured before round equipment and kill feed change. */
  reviewRow?: string;
  coachTags?: string[];
  roundNumber: number;
  winnerSide: TeamSide;
  reason: 'ELIMINATION' | 'SPIKE_DETONATED' | 'SPIKE_DEFUSED' | 'TIME_EXPIRED';
  teamABuyTier: BuyTier;
  teamBBuyTier: BuyTier;
  attackingSide?: TeamSide;
  /** Absent in earlier saves. Only same-map attack calls inform the next default. */
  attackSite?: SiteId;
  splitMainCount?: number;
  /** Only same-map, same-half observations made by the actual team are carried forward. */
  strategy?: RoundStrategyHistory;
  badge?: RoundMedalBadge;
  clutchPlayerHandle?: string;
  savedWeapons?: string[];
  postRoundPickups?: PostRoundWeaponPickup[];
}

export interface SideSwapBannerState {
  kind: 'HALFTIME' | 'OVERTIME';
  roundNumber: number;
  half1ScoreA: number;
  half1ScoreB: number;
  newAttackingShortName: string;
  newDefendingShortName: string;
}

export interface DefuseCue {
  readonly atSec: number;
  readonly playerId: string;
  readonly handle: string;
  readonly label: string;
}

export interface LiveRoundState {
  roundNumber: number;
  half: 1 | 2 | 'OT';
  attackingSide: TeamSide;
  phaseTimeRemainingSec: number;
  roundElapsedSec?: number;
  spikePlanted: boolean;
  spikeSite: SiteId | null;
  spikePosition: Point2D | null;
  spikeTimerSec: number;
  winProbabilityTeamA: number;
  roundHistory: RoundHistoryEntry[];
  tacticalPhase?: TacticalPhase;
  targetSite?: SiteId | null;
  plantingProgress?: number;
  plantingPlayerId?: string | null;
  defuseProgress?: number;
  defusingPlayerId?: string | null;
  isFakeDefuse?: boolean;
  spikeHalfDefused?: boolean;
  defuseCue?: DefuseCue;
  teamAEconomy?: TeamEconomyState;
  teamBEconomy?: TeamEconomyState;
  clutchState?: ClutchState | null;
  sideSwapBanner?: SideSwapBannerState | null;
  buyPhaseRemainingSec?: number;
  buyPhaseTotalSec?: number;
  weaponRecoveryRemainingSec?: number;
  barrierDropBanner?: {
    roundNumber: number;
    remainingSec: number;
  } | null;
}

export type PlayerAIState =
  | 'DEFAULT'
  | 'EXECUTE'
  | 'ENTRY'
  | 'TRADE'
  | 'PLANTING'
  | 'POST_PLANT'
  | 'FLANK_CLEAR'
  | 'RETAKE_STAGING'
  | 'RETAKE_EXEC'
  | 'FAKE_DEFUSE'
  | 'DEFUSING'
  | 'SAVE'
  | 'CLUTCH';

export interface LivePlayerState extends CombatCounters {
  playerId: string;
  handle: string;
  teamSide: TeamSide;
  agentId: string;
  hp: number;
  armor: number;
  credits: number;
  alive: boolean;
  kills: number;
  deaths: number;
  assists: number;
  weaponId: string;
  hasSpike: boolean;
  ultPoints: number;
  maxUltPoints: number;
  position: Point2D;
  facingRad: number;
  microCommand: MicroCommandType;
  maxArmor?: number;
  sidearmId?: string;
  utilityCharges?: Record<string, number>;
  buyDetail?: PlayerBuyDetail;
  blindTimer?: number;
  utilitySlow?: number;
  utilityHaste?: number;
  /** 回合内临时效果；不是购买装备，不能掉落、转交或跨回合保留。 */
  ultimateSec?: number;
  ultimateAmmo?: number;
  disarmedSec?: number;
  focusShieldSec?: number;
  duelAgainst?: string;
  damageRecoverySec?: number;
  revealedTimer?: number;
  silencedTimer?: number;
  intentLabel?: string;
  aiState?: PlayerAIState;
  damageDealt?: number;
  /** Actual removed HP + armor. Legacy engine display can include overkill. */
  acsDamageDealt?: number;
  firstKills?: number;
  clutchesWon?: number;
  holdingAngle?: boolean;
  /** Live Abyss only. The actor's position is the current horizontal point on this sanctioned jump. */
  ledgeJump?: { from: Point2D; to: Point2D; durationSec: number; progress: number };
}

export interface ActiveUtilityInstance {
  abilityId?: string;
  id: string;
  ownerPlayerId: string;
  agentId: string;
  utilityType: string;
  position: Point2D;
  endPosition?: Point2D;
  angleRad?: number;
  radius: number;
  remainingSec: number;
  totalSec: number;
  ownerSide?: TeamSide;
  windupSec?: number;
  label?: string;
}

export interface UltimateCastEvent {
  id: string;
  playerId: string;
  handle: string;
  side: TeamSide;
  name: string;
  position: Point2D;
  /** Time in simulated seconds; advances only when the match advances. */
  remainingSec: number;
}

export interface KillFeedEvent {
  id: string;
  roundNumber: number;
  timestampSec: number;
  killerId: string;
  killerHandle: string;
  killerSide: TeamSide;
  victimId: string;
  victimHandle: string;
  victimSide: TeamSide;
  weaponId: string;
  abilityId?: string;
  abilityNameZh?: string;
  headshot: boolean;
  throughSmoke: boolean;
  killerAgentId?: string;
  victimAgentId?: string;
  isFirstBlood?: boolean;
  isRefrag?: boolean;
  whileFlashed?: boolean;
  killPosition?: Point2D;
  victimPosition?: Point2D;
}

export type TimeoutBuffType =
  | 'FAKE_WEAK'
  | 'ANTI_ECO_PROTOCOL'
  | 'PISTOL_EXECUTE_BOOST'
  | 'CLUTCH_COMPOSURE'
  | 'UTILITY_SYNC';

export interface ActiveTimeoutBuffState {
  buff: TimeoutBuffType;
  remainingRounds: number;
  skipNextRoundDecrement?: boolean;
  startsAt?: number;
  duringRound?: boolean;
  delegated?: boolean;
}

export interface TacticalTimeoutState {
  teamATimeoutsLeft: number;
  teamBTimeoutsLeft: number;
  activeTimeoutTeam: TeamSide | null;
  orderRound?: number;
  orderAttack?: TeamSide;
  unavailable?: boolean;
  selectedBuff: TimeoutBuffType | null;
  remainingPauseSec: number;
  teamABuff?: ActiveTimeoutBuffState | null;
  teamBBuff?: ActiveTimeoutBuffState | null;
}

export interface TacticalMarker {
  id: string;
  teamSide?: TeamSide;
  targetPlayerId: string | 'TEAM';
  position: Point2D;
  label: string;
  createdAtMs: number;
}

export interface TelestratorRoute {
  id: string;
  label?: string;
  kind: 'push' | 'smoke_arc' | 'split' | 'retake' | 'decoy' | 'beats' | 'rally';
  color?: string;
  points: Point2D[];
}

