import type { PlayerLibrary } from '../store/playerEditor';
import type { GrassrootsCareer } from '../store/grassroots';
import type { ChallengersState } from './challengers';
import type { LeagueNewsItem } from '../store/leagueNews';
import type { PlayerHonorBook } from './honors';
import type { TransferBook } from './transfer';
import type { YouthAcademyState } from '../store/youthAcademy';
import type { HistoricalMatchPoolSnapshot } from '../store/historicalMatchPool';
import type { MapId, Player, Point2D, RegionId, SeasonGroup, SiteId, Team } from './vct';
import type { ClubhouseState } from './morale';
import type { MapReportStats, MatchReport } from './report';
import type {
  ActiveTimeoutBuffState,
  Bo3ProgressState,
  CoachBuyOrder,
  CoachDefault,
  CoachPlan,
  CombatAwards,
  CombatPlayerTotals,
  CommentaryEntry,
  KillFeedEvent,
  LivePlayerState,
  MatchMapDraftConfig, MapLineupOverrides, MapParticipants,
  MicroCommandType,
  RoundHistoryEntry,
  RoundRecoveryCheckpoint,
  SimSpeed,
  TacticalMarker,
  TacticalStance,
  TeamEconomyState,
  TeamSide,
  TeamTacticCommand,
  WhiteboardOrder,
  WhiteboardPlan,
} from './match';

// Archived starting editions are fixed; a dynasty may continue into simulated years.
export type HistoricalYear = number;

export interface HistoricalPlayoffHonor {
  year: HistoricalYear;
  stage: 1 | 2;
  region: RegionId;
  teamId: string;
  teamShortName: string;
}

export interface HistoricalCareerMeta {
  year: HistoricalYear;
  editionVersion: string;
  format?: 'cups-2027';
  region: RegionId;
  dynasty?: { openingYear: HistoricalYear; offseason: boolean };
  playoffHonors?: HistoricalPlayoffHonor[];
}

export type CareerPhase =
  | 'LOBBY'
  | 'CHALLENGERS'
  | 'KICKOFF'
  | 'MASTERS_SANTIAGO'
  | 'STAGE_1_REGULAR'
  | 'STAGE_1_PLAYOFFS'
  | 'MASTERS_LONDON'
  | 'STAGE_2_REGULAR'
  | 'STAGE_2_PLAYOFFS'
  | 'CHAMPIONS_SHANGHAI'
  | 'COMPLETED'
  | 'OFFSEASON'
  | 'REGULAR_SEASON'
  | 'INTERNATIONAL_PLAYOFFS';

export type TournamentStageId =
  | 'KICKOFF'
  | 'MASTERS_SANTIAGO'
  | 'STAGE_1_REGULAR'
  | 'STAGE_1_PLAYOFFS'
  | 'MASTERS_LONDON'
  | 'STAGE_2_REGULAR'
  | 'STAGE_2_PLAYOFFS'
  | 'CHAMPIONS_SHANGHAI';

export type BracketSlotId =
  | 'UB_R1_1'
  | 'UB_R1_2'
  | 'UB_R1_3'
  | 'UB_R1_4'
  | 'UB_QF1'
  | 'UB_QF2'
  | 'UB_QF3'
  | 'UB_QF4'
  | 'UB_SF1'
  | 'UB_SF2'
  | 'UB_F'
  | 'MB_F'
  | 'LB_R1_1'
  | 'LB_R1_2'
  | 'LB_R1_3'
  | 'LB_R1_4'
  | 'LB_R2_1'
  | 'LB_R2_2'
  | 'LB_QF1'
  | 'LB_QF2'
  | 'LB_SF'
  | 'LB_F'
  | 'GF'
  | 'GSL_OP1'
  | 'GSL_OP2'
  | 'GSL_WIN'
  | 'GSL_ELIM'
  | 'GSL_DEC';

export type BracketSide = 'UPPER' | 'MIDDLE' | 'LOWER' | 'FINAL' | 'SWISS' | 'GSL';

export interface BracketFeed {
  matchId: string;
  result: 'winner' | 'loser';
}

/** 赛前安排及能由实况回合记录核实的教练笔记，旧档和纯比分模拟可缺省。 */
export interface CoachMapNote {
  calls?: {
    start: number;
    attacking: boolean;
    evidence: string;
    suggested: string;
    selected: string;
    delegated?: boolean;
    interrupted?: number;
    before: number;
  }[];
  observations?: {
    round: number;
    attack: boolean;
    won: boolean;
    first?: TeamSide;
    plant?: boolean;
    retake?: boolean;
    defuse?: boolean;
    skipped?: boolean;
    missing?: boolean;
    command: TeamTacticCommand;
    roles?: PlaybookRoleAssignment[];
    board?: WhiteboardOrder[];
  }[];
  coachTags?: string[];
  mapId: MapId;
  side: TeamSide;
  pickedBy?: TeamSide | 'DECIDER';
  opening?: TeamTacticCommand;
  orders: {
    round: number;
    attackingSide: TeamSide;
    command: TeamTacticCommand;
    won?: boolean;
  }[];
  pivot?: {
    start: number;
    end: number;
    before: [number, number];
    after: [number, number];
    last: RoundHistoryEntry;
  };
}

export interface MapScoreRecord {
  review?: import('./report').MatchReviewTrace;
  /** Exact active lineup only, never the unplayed remainder of a veto. */
  trainingAgents?: Record<string,string>;
  /** One map's unrounded player totals, present only when recorded by a simulator. */
  reportStats?: MapReportStats;
  /** Only simulators pin this; plans for unplayed maps are not evidence. */
  participants?: MapParticipants;
  mapId: MapId;
  teamAScore: number;
  teamBScore: number;
  winnerId: string;
  mvpPlayerId: string;
  playerTotals?: CombatPlayerTotals[];
  combatAwards?: CombatAwards;
  startingAttackTeamId?: string;
  half1Score?: { teamA: number; teamB: number };
  half2Score?: { teamA: number; teamB: number };
  overtimeScore?: { teamA: number; teamB: number };
  attackerRoundsWon?: number;
  defenderRoundsWon?: number;
  coachNote?: CoachMapNote;
}

export type MatchStageKind =
  | 'KICKOFF'
  | 'MASTERS_SWISS'
  | 'MASTERS_PLAYOFFS'
  | 'REGULAR_SEASON'
  | 'STAGE_PLAYOFFS'
  | 'CHAMPIONS_GSL'
  | 'CHAMPIONS_PLAYOFFS'
  | 'PLAYOFFS';

export type SeriesMapBans = Partial<Record<TeamSide,MapId[]>>;

export interface ScheduleMatch {
  skirmish?: import('../engine/Skirmish').SkirmishResult;
  /** Ban owner, not the side receiving protection. Never inferred from unplayed maps. */
  bansBySide?: SeriesMapBans;
  id: string;
  stage: MatchStageKind;
  tournamentId?: TournamentStageId;
  region?: RegionId;
  group?: SeasonGroup;
  gslGroup?: 'A' | 'B' | 'C' | 'D';
  swissPool?: string;
  round: number;
  bracketSlot?: BracketSlotId;
  bracketSide?: BracketSide;
  bracketFeeds?: [BracketFeed | null, BracketFeed | null];
  upperBracketAdvantage?: boolean;
  bestOf: 3 | 5;
  teamAId: string | null;
  teamBId: string | null;
  teamASeedLabel?: string;
  teamBSeedLabel?: string;
  status: 'PENDING' | 'COMPLETED';
  teamAMapsWon: number;
  teamBMapsWon: number;
  winnerId: string | null;
  loserId?: string | null;
  mapResults: MapScoreRecord[];
  completedAt?: string;
  originalFixture?: { sourceId: string; sourceUrl: string; date?: string };
  /** A null binding records anonymous scores. Older results omit the binding. */
  historicalMapPoolId?: string | null;
}

export interface SwissTeamRecord {
  teamId: string;
  region: RegionId;
  seed: 1 | 2 | 3;
  wins: number;
  losses: number;
  status: 'ACTIVE' | 'QUALIFIED' | 'ELIMINATED';
  opponentsPlayed: string[];
}

export interface MastersTournamentState {
  id: 'MASTERS_SANTIAGO' | 'MASTERS_LONDON';
  nameZh: string;
  format2024?: 'MADRID' | 'SHANGHAI';
  historicalYear?: HistoricalYear;
  topSeeds: Array<{ teamId: string; region: RegionId }>;
  swissRecords: Record<string, SwissTeamRecord>;
  swissMatches: ScheduleMatch[];
  playoffMatches: ScheduleMatch[];
  championTeamId: string | null;
}

export type ChampionsQualificationMethod = 'STAGE_2_DIRECT' | 'CHAMPIONSHIP_POINTS';

export interface ChampionsQualifierEntry {
  teamId: string;
  region: RegionId;
  seed: 1 | 2 | 3 | 4;
  method: ChampionsQualificationMethod;
  totalPoints: number;
}

export interface ChampionsTournamentState {
  circuit2024?: true;
  historicalYear?: HistoricalYear;
  qualifiers: ChampionsQualifierEntry[];
  gslGroups: Record<'A' | 'B' | 'C' | 'D', string[]>;
  gslMatches: ScheduleMatch[];
  playoffMatches: ScheduleMatch[];
  championTeamId: string | null;
}

export interface ChampionshipPointsRow {
  teamId: string;
  region: RegionId;
  rank: number;
  kickoff: number;
  mastersSantiago: number;
  stage1Regular: number;
  stage1Playoffs: number;
  mastersLondon: number;
  stage2Regular: number;
  stage2Playoffs: number;
  totalPoints: number;
  seriesWins: number;
  seriesLosses: number;
  mapDiff: number;
  roundDiff: number;
  qualificationStatus:
    | 'STAGE_2_DIRECT'
    | 'POINTS_QUALIFIED'
    | 'IN_POINTS_RACE'
    | 'ELIMINATED';
}

export interface StandingRow {
  teamId: string;
  region: RegionId;
  group: SeasonGroup;
  rank: number;
  played: number;
  wins: number;
  losses: number;
  mapsWon: number;
  mapsLost: number;
  mapDiff: number;
  roundsWon: number;
  roundsLost: number;
  roundDiff: number;
  qualified: boolean;
}

export interface ChampionshipRecord {
  format2027?: true;
  seasonYear: number;
  championTeamId: string;
  championName: string;
  championShortName: string;
  runnerUpTeamId: string | null;
  thirdPlaceTeamId: string | null;
  mvpPlayerId: string | null;
  userTeamId: string | null;
  userPlacement: string;
  kickoffChampions?: Partial<Record<RegionId, string | null>>;
  mastersSantiagoChampionId?: string | null;
  stage1Champions?: Partial<Record<RegionId, string | null>>;
  mastersLondonChampionId?: string | null;
  stage2Champions?: Partial<Record<RegionId, string | null>>;
  userSeasonTrophies?: string[];
  finalPoints?: (ChampionshipPointsRow & { teamName: string; shortName: string })[];
  invitationReplay?: true;
  recordedAt: string;
}

export type FinanceEntryKind =
  | 'regularWin' | 'placement' | 'regionalTitle' | 'mastersTitle' | 'championsTitle'
  | 'sponsorBase' | 'sponsorBonus' | 'sponsorPenalty' | 'crisisRescue'
  | 'leagueShare' | 'sponsorShare' | 'sale' | 'purchase' | 'salary'
  | 'escrow' | 'escrowRefund' | 'escrowPaid' | 'squadSalary' | 'upkeep' | 'luxuryTax';

export interface FinancePart {
  kind: FinanceEntryKind;
  amount: number;
  note: string;
}

export interface FinanceEntry {
  id: string;
  date: string;
  category: 'SPONSOR' | 'PRIZE' | 'TRANSFER' | 'SALARY' | 'UPKEEP' | 'SCRIM';
  amount: number;
  note: string;
  kind?: FinanceEntryKind;
  seasonYear?: number;
  matchId?: string;
  /** 仅最近 64 笔且与真实余额对账成功时保留。 */
  balanceBefore?: number;
  /** A single signed transfer receipt remains atomic; its displayed lines sum to amount. */
  parts?: FinancePart[];
}

export interface ClubFinanceState {
  balance: number;
  prizeMoneyEarned: number;
  weeklyUpkeep: number;
  ledger: FinanceEntry[];
}

export interface ScrimRecord {
  id: string;
  week: number;
  opponentTeamId: string;
  mapId: MapId;
  masteryGain: number;
  completedAt: string;
  /** Older saves only recorded the quota entry. The managed team is always side A. */
  report?: {
    teamId: string;
    seasonYear: number;
    phase: CareerPhase;
    fixtureId: string;
    lineup: string[];
    score: MapScoreRecord;
  };
}

export interface CoreMapCare {
  core:MapId[];
  auto:boolean;
  last?:{mapId:MapId;year:number;week:number;points:1;gain:number};
}
export interface ScrimQuotaState {
  lab?: import('../store/scrimLab').LabReport[];
  coreCare?:CoreMapCare;
  remainingThisWeek: number;
  maxPerWeek: number;
  history: ScrimRecord[];
}

export type PlaybookPaceStyle =
  | 'FAST_EXEC'
  | 'DEFAULT_SPLIT'
  | 'FAKE_SLOW'
  | 'AGGRO_CONTROL';

export interface PlaybookRoleAssignment {
  slotIndex: number;
  playerId?: string;
  handle?: string;
  microCommand: MicroCommandType;
}

export interface TacticalPlaybook {
  id: string;
  name: string;
  mapId: MapId;
  side: 'Attack' | 'Defense';
  targetSite?: SiteId;
  teamTactic?: TeamTacticCommand;
  paceStyle?: PlaybookPaceStyle;
  roleAssignments?: PlaybookRoleAssignment[];
  description: string;
  waypoints: Point2D[];
  preferredAgents: string[];
  createdAt?: string;
  whiteboard?: WhiteboardOrder[];
}

export interface HeatmapKillPoint {
  mapId: MapId;
  roundNumber: number;
  killerId: string;
  victimId: string;
  killerPosition: Point2D;
  victimPosition: Point2D;
  weaponId: string;
  headshot: boolean;
}

export interface MatchHeatmapRecord {
  matchId: string;
  recordedAt: string;
  points: HeatmapKillPoint[];
}

/** A frozen read of completed international appearances for this lineup. */
export interface InternationalExperience {
  event: 'masters' | 'champions';
  appearances: Readonly<Record<string, number>>;
}

export interface SerializedLiveMatchState {
  version: 1;
  bansBySide?: SeriesMapBans;
  /** Persistence scope for the career and season, or for a standalone preview. */
  scope?: string;
  matchId: string;
  historicalMapPool?: HistoricalMatchPoolSnapshot;
  internationalExperience?: InternationalExperience;
  isCareerMatch: boolean;
  teamAId: string;
  teamBId: string;
  teamA: Team;
  teamB: Team;
  bestOf: 1 | 3 | 5;
  controlledSide: TeamSide;
  isHighStakesMatch: boolean;
  buyPhaseDurationSec: number;
  roundEndDurationSec: number;
  mapDrafts?: MatchMapDraftConfig[];
  /** Buy substream namespace. Older v1 snapshots use matchId. */
  seedKey?: string;
  prngState: number;
  bo3: Bo3ProgressState;
  mapScoreRecords: MapScoreRecord[];
  coachNotes?: CoachMapNote[];
  initialAttackingSide: TeamSide;
  roundNumber: number;
  teamARounds: number;
  teamBRounds: number;
  attackingSide: TeamSide;
  lossStreakA: number;
  lossStreakB: number;
  lastRoundWinner: TeamSide | null;
  roundHistory: RoundHistoryEntry[];
  weaponRecovery?: RoundRecoveryCheckpoint;
  killFeed: KillFeedEvent[];
  commentaryFeed: CommentaryEntry[];
  heatmapPoints: HeatmapKillPoint[];
  priorMapsTotals: CombatPlayerTotals[];
  players: LivePlayerState[];
  preBuyBaselineA: LivePlayerState[];
  preBuyBaselineB: LivePlayerState[];
  coachOpening?: { defaults: CoachDefault[]; plan: CoachPlan };
  queuedOpening?: CoachPlan;
  whiteboard?: WhiteboardPlan;
  queuedWhiteboard?: WhiteboardPlan;
  whiteboardTimeoutForNext?: true;
  teamAEconomy: TeamEconomyState;
  teamBEconomy: TeamEconomyState;
  coachBuyOrderA: CoachBuyOrder;
  coachBuyOrderB: CoachBuyOrder;
  nextRoundBuyOrderA: CoachBuyOrder;
  nextRoundBuyOrderB: CoachBuyOrder;
  coachOverrides?: Partial<Record<TeamSide, boolean>>;
  teamTacticA: TeamTacticCommand;
  teamTacticB: TeamTacticCommand;
  tacticalMarkers: TacticalMarker[];
  timeoutsLeftA: number;
  timeoutsLeftB: number;
  timeoutBuffStateA: ActiveTimeoutBuffState | null;
  timeoutBuffStateB: ActiveTimeoutBuffState | null;
  streakyStates: Record<string, 'hot' | 'cold' | 'normal'>;
  playerAgentFitBonus: Record<string, number>;
  pistolSeedA: number;
  pistolSeedB: number;
  /** 赛后待确认的复盘不携带战术计划，尤其是纯比分完赛。 */
  targetSite?: SiteId;
  secondarySite?: SiteId;
  defaultDurationSec?: number;
  /** 夹中战术本和普通爆弹共用 EXECUTE 指令，旧断点不含此项。 */
  splitThroughMid?: boolean;
  awaitingConfirmation?: boolean;
  pendingTimeoutTeam?: TeamSide;
  pendingOrderRound?: number;
  autoCoachTimeout?: boolean;
  timeoutPreviewWasPaused?: boolean;
  paused?: boolean;
  simSpeed?: SimSpeed;
  uidCounter: number;
  totalClockSec: number;
  phaseTimerSec: number;
  buyPhaseTotalSec: number;
  pendingAdvanceAfterRoundEnd?: boolean;
  updatedAt: string;
}

export interface SaveSlotMeta {
  slotId: string;
  teamId: string;
  teamShortName: string;
  seasonYear: number;
  phase: CareerPhase;
  updatedAt: string;
  championTeamId: string | null;
  summaryLabel: string;
  historical?: HistoricalCareerMeta;
}

/** 备战断点只记录选择；阵容、规则、地图数据仍以当前赛程为准。 */
export interface MatchPreparation {
  scope: string;
  matchId: string;
  signature: string;
  /** 双败 BO5 胜者组选图顺序；旧档不存在。 */
  bo5FirstPick?: TeamSide;
  actions: { mapId?: MapId; stance?: TacticalStance }[];
  undoSteps: number[];
  activeMap: number;
  drafts: Record<number, MapLineupOverrides & { teamAAgents: Record<string, string>; teamBAgents: Record<string, string> }>;
  openings: Partial<Record<MapId, TeamTacticCommand>>;
}

export interface CareerSaveSnapshot {
  careerDifficulty?: import('../data/careerDifficulty').CareerDifficulty;
  regenIds?: string[];
  coachOffice?: import('../store/coachOffice').CoachOffice;
  grassroots?: GrassrootsCareer;
  challengers?: ChallengersState;
  seasonReview?: import('../store/playerDevelopment').SeasonReview;
  playerHonors?: PlayerHonorBook;
  chronicleMarks?: import('../store/chronicleFacts').ChronicleMarks;
  transferMarket?: TransferBook;
  /** Strict fixture bindings only. Absent in all classic and pre-feature preview slots. */
  historicalMapPools?: Record<string, HistoricalMatchPoolSnapshot>;
  version: 1 | 2 | 3 | 4;
  /** Classic roster baseline, independent of the save format and historical editions. */
  classicRatingsVersion?: 'v2.3';
  rosterVersion?: 'v2.7';
  historical?: HistoricalCareerMeta;
  slotId: string;
  /** Changes when a new career replaces the contents of the same slot. */
  careerId?: string;
  seasonYear: number;
  phase: CareerPhase;
  userTeamId: string | null;
  currentWeek: number;
  teams: Record<string, Team>;
  /** Optional overlay; the roster above remains readable by classic v3 and historical v4 loaders. */
  playerPatches?: PlayerLibrary;
  kickoffBrackets?: Record<RegionId, ScheduleMatch[]>;
  mastersSantiago?: MastersTournamentState | null;
  stage1Regular?: ScheduleMatch[];
  stage1Playoffs?: Record<RegionId, ScheduleMatch[]>;
  mastersLondon?: MastersTournamentState | null;
  stage2TeamsGroupOverrides?: Record<string, SeasonGroup>;
  stage2Regular?: ScheduleMatch[];
  stage2Playoffs?: Record<RegionId, ScheduleMatch[]>;
  championsShanghai?: ChampionsTournamentState | null;
  regularSchedule: ScheduleMatch[];
  playoffsBracket: ScheduleMatch[];
  championTeamId: string | null;
  championshipHistory?: ChampionshipRecord[];
  clubFinance: ClubFinanceState;
  youthAcademy?: YouthAcademyState;
  scrimQuota: ScrimQuotaState;
  freeAgents: Player[];
  customPlaybooks: TacticalPlaybook[];
  matchHeatmaps: Record<string, MatchHeatmapRecord>;
  /** Optional for existing v1–v4 saves; these reports are scoped to this career. */
  matchReports?: Record<string, MatchReport>;
  /** Optional local news sidecar for pre-V3.3 saves. */
  leagueNews?: LeagueNewsItem[];
  activeLiveMatch?: SerializedLiveMatchState | null;
  activeChallengersMatch?: import('../store/challengersLive').ActiveChallengersMatch;
  preparation?: MatchPreparation;
  /**
   * 选手士气 + 队内化学反应（更衣室）。
   * 可选字段：老存档没有该字段时由 normalizeClubhouseState 默认初始化。
   */
  clubhouse?: ClubhouseState;
  updatedAt: string;
}
