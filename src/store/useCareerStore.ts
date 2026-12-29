import { officialTactics, practiceTactics } from './tacticalGrowth';
import { sanitizeMatchEntryState } from './matchEntry';
import { COACH_DUTIES, coachFor, coachSkill, defaultHeadCoach, normalizeHeadCoach, type CoachDuty } from '../engine/HeadCoach';
import { careerRegenIds, readRegenIds, rememberRegenIds } from './regenRegistry';
import { decide, pendingDecision, type DecisionChoice } from './managerDecisions';
import { chooseLockerPromise, pendingLockerPromise, settleLockerAfterSeries, type LockerPromiseChoice } from './lockerPromises';
import { addRetiredCoaches, availableCoaches, coachOfficeDefaults, managedByCoach, normalizeCoachOffice, officeLog, staffEligible, staffBlockReason, coachHireBlock, type CoachOffice } from './coachOffice';
import { secondTeamCandidates } from './youthAcademy';
import { bansFromVeto, createInitialBPVetoState } from '../engine/BPEngine';
import { equalRotationDrafts, registerForMaps, validCheckpointRotations } from '../engine/MapLineups';
import { readChronicleMarks, updateChronicleMarks, type ChronicleAction, type ChronicleMarks } from './chronicleFacts';
import { LAB_KEEP, planLab, savedLabReports, type LabReport, type LabRequest } from './scrimLab';
import { hasRotationDraft, mapPlans, preparationKey, restorePreparation } from './matchPreparation';
import { fixtureSeed } from '../engine/SeededRng';
import { captureHistoricalMatchPool, fitsStrictMapOrder, periodPool2024, readHistoricalMatchPool, type HistoricalMatchPoolSnapshot, type MatchPoolCheck } from './historicalMatchPool';
import { advance2024FourTeamBracket, advanceKickoff2024, isCircuit2024, kickoff2024, make2024Playoffs, makeEightTeamMasters, standings2024 } from './format2024';
import { create } from 'zustand';
import { getTeamIgl, pinTeamIgl } from '../engine/IglModifiers';
import { canonicalSavedAgents } from '../data/agentMigration';
import { makeMapAgentPreset } from '../data/mapAgentPresets';
import { storeScript, type TacticScript, type ScriptSide } from '../data/tacticScripts';
import {
  applyLibrary, baseRoster, carryEdits, changeEdit, libraryOf, readGlobalLibrary, readLibrary, writeGlobalLibrary,
  type EditorScope, type PlayerEdit, type PlayerPatches,
} from './playerEditor';
import {
  masteryAfterSeries, prepareScrim, refreshScrimQuota, simulateMapTraining, simulateScrim,
  type MapTrainingRequest, type ScrimRequest,
} from './scrims';
import { hasTacticalLayout, MAP_IDS, MAPS_BY_ID } from '../data/maps';
import { isPlayableMapId } from '../data/maps/seriesPool';
import { completeMapProfile } from '../data/maps/simulationProfiles';
import { historicalStartData, load2027Edition, parseHistoricalYear, SIMULATED_DYNASTY } from '../data/eras/historicalSeasons';
import { CLASSIC_RATINGS_VERSION } from '../data/playerRatingsV23';
import { addMissingReserve, migrateClassicPlayerV23, migrateClassicPlayerV27 } from '../data/teams2026';
import { calibrateEdition2026 } from '../data/roleCalibration';
import { restorePublishedIdentity } from '../data/playerBiographies';
import { withPlayerResidency } from '../data/residency';
import { internationalVenue, mastersEventName } from '../data/eras/internationalVenues';
import { autoCorePractice,readCoreMapCare,updateCoreMapCare } from './coreMapCare';
import { recordMapUse, seasonMapMasteryTeams } from './mapMasteryForm';
import { carryDynastyRosters, clubKey, dynastyOpeningYear, nextDynastySeason, planStarterTrade } from './dynasty';
import { playerKey, registeredPlayers, restorePlayerRegions, seriesTeam } from './playerRegions';
import { rotatePreparation, type RotationSession } from './benchRotation';
import { advanceTransfers, contractOf, ensureCrisisFreeAgents, negotiate, openWindowOffers, registrationError, transferBook } from './transferEngine';
import { completeAiRosters, runLeagueWindow } from './leagueTransfers';
import { optimizeAiLineup } from './rosterRoleBalance';
import { crossTeamLock, lineupNotice, playableFive, transferWindow } from './transferWindow';
import { isCareerDifficulty, normalizeCareerDifficulty, type CareerDifficulty } from '../data/careerDifficulty';
import { isAiTransferActivity, type AiTransferActivity, type TransferBook, type TransferCommand, type TransferResult } from '../types/transfer';
import { awardAcademyChallengers, initializeAcademyChallengers } from './academyChallengers';
import {
  challengersCheckpointFits, prepareChallengersLive, restoreChallengersLive, settleLiveChallengers,
  type ActiveChallengersMatch,
} from './challengersLive';
import { settleDevelopment, draftMarketRookies, restorePublishedBirth, normalizeSeasonReview, type SeasonReview } from './playerDevelopment';
import { isSimulatedDynasty, simulatedDynastySeason } from './futureDynasty';
import { reconcileCohesion, cohesionAfterSeries, cohesionAfterPractice } from './lineupCohesion';
import { signSeasonSponsor, type SponsorId } from './seasonSponsor';
import { applySeasonRescue, isFinanceCrisis } from './financeCrisis';
import { repairCrisisRoster } from './crisisRoster';
import { admitGrassroots, afterChallengersResult, buildGrassrootsSquad, buildRetention, demoteGrassroots,
  finishRetention, grassrootsEntry, grassrootsNameError, grassrootsPremierDecision, GRASSROOTS_OPENING_FUNDS,
  recordGrassrootsEvent, settleGrassrootsFinance, type GrassrootsCareer, type GrassrootsFoundingSnapshot, type GrassrootsStartInput } from './grassroots';
import { canEnterAscension, challengersStandings, createChallengers, getChallengersFixture, putChallengersEntry,
  simulateChallengersFixture as simulateTier2, simulateChallengersRound, validChallengersState } from './challengers';
import type { ChallengersState } from '../types/challengers';
import { cancelledRenewals, signAcademyRenewals, signRenewal, type RenewalRequest } from './contractRenewal';
import { addLeagueNews, normalizeLeagueNews, type LeagueNewsItem } from './leagueNews';
import { afterSeriesRequests, grassrootsRequests } from './departureRequests';
import { departureNewsEvents, hallNewsEvents, negotiationRumor, reconcileFinalsNews, resultNewsEvents, sponsorNewsEvents, transferNewsEvents, youthNewsEvent } from './careerNewsEvents';
import { readOrInitializeHonors, retireHonoredPlayers, settleMatchHonors } from './playerHonors';
import { customAcademyAfterPractice, customAcademyAfterSeries } from './customAcademyProgress';
import { planAgentStudy, playedAgentEvidence, studyAfterOfficialSeries } from './agentStudy';
import { allMatchReports, metric, readMatchReports, reportKey, reportParticipation, withMatchReport } from './matchReports';
import { matchPrize, settleClubFinance, settleHistoricalBoundary, withReceiptBalances } from './clubFinance';
import { payAiFixture, settleAiPeriod, withAiClub } from './aiClubFinance';
import { dateContracts, expireSeasonContracts } from './contractMarket';
import { calibrateOpeningTeam, calibrateOpeningProspect, migrateOpeningProspect, prospectStableId } from '../data/prospectCalibration';
import { academyAfterSeries, emptyAcademy, manageAcademy, restoreAcademy, type AcademyAction, type YouthAcademyState } from './youthAcademy';
import {
  carryCustomMarket, planCustomEdit, planWorkshopAcademyMove, planRegistration, settleCustomMarket,
  type CustomDraft, type CustomRegistration, type Destination, type RegistrationResult,
} from './customPlayer';
import { historicalKickoff, kickoff2027 } from './historicalKickoff';
import { cup2027 } from './cup2027';
import { playSkirmish, type SkirmishResult } from '../engine/Skirmish';
import {
  FREE_AGENTS_2026,
  REGION_IDS,
  REGIONS_BY_ID,
  TEAMS_2026,
  cloneTeamsMap,
  resolvePlayerTraits,
} from '../data';
import {
  computeMoraleAttributeModifiers,
  setMoraleModifierProvider,
  type MoraleAttributeModifiers,
} from '../engine/MoraleModifiers';
import type {
  CareerPhase,
  CareerSaveSnapshot,
  ChampionshipPointsRow,
  ChampionshipRecord,
  ChampionsTournamentState,
  ClubFinanceState,
  ClubhouseState,
  HeatmapKillPoint,
  HistoricalCareerMeta,
  MapId,
  MapScoreRecord,
  MastersTournamentState,
  MatchHeatmapRecord,
  MatchReport,
  MatchPreparation,
  Player,
  PlayerHonorBook,
  RegionId,
  SaveSlotMeta,
  ScheduleMatch,
  ScrimQuotaState,
  ScrimRecord,
  SeasonGroup,
  SerializedLiveMatchState,
  StandingRow,
  TacticalPlaybook,
  Team,
} from '../types';
import {
  type StorageBackendKind,
  hasLocalStorage,
  deleteCareerSaveSlot,
  listCareerSaveSlots,
  loadCareerSnapshot,
  saveCareerSnapshot,
} from './storage';
import {
  type RandomFn,
  GSL_GROUPS,
  advanceChampionsTournamentState,
  advanceMastersTournamentState,
  buildStage2GroupOverrides,
  computeChampionshipPointsBoard,
  computeGroupStandings,
  computeRegionStandings,
  createChampionsShanghaiState,
  createChampionsSeoul2024State,
  createMastersTournamentState,
  extractBracketTopPlacements,
  generateAllKickoffBrackets,
  generateRegularSeasonSchedule,
  generateStageRegionalPlayoffs,
  getMatchLoserId,
  hasUpperFinalist,
  isDoubleEliminationBracket,
  isKickoff12Bracket,
  propagateBracketWinners,
  regionalPlayoffsComplete,
  simulateSeriesResult,
} from './tournamentEngine';
import {
  applyMoraleAfterMatch,
  celebrateTitle,
  recomputeTeamChemistry,
  getTeamMorale, getPlayerMorale,
  applyWeeklyMoraleRegression,
  createClubhouseForRoster,
  createEmptyClubhouse,
  normalizeClubhouseState,
  resetClubhouseForNewSeason,
  type MoraleMatchPerformance,
  type MoraleRosterMember,
} from './moraleSystem';

export interface CareerState {
  careerDifficulty: CareerDifficulty;
  coachOffice:CoachOffice;
  regenIds?:string[];
  challengers?: ChallengersState;
  grassroots?: GrassrootsCareer;
  leagueNews: LeagueNewsItem[];
  chronicleMarks?:ChronicleMarks;
  seasonReview?: SeasonReview;
  playerHonors?: PlayerHonorBook;
  iglNotice?: string;
  historicalMapPools: Record<string, HistoricalMatchPoolSnapshot>;
  historical: HistoricalCareerMeta | null;
  activeSlotId: string | null;
  careerId: string | null;
  seasonYear: number;
  phase: CareerPhase;
  userTeamId: string | null;
  currentWeek: number;
  teams: Record<string, Team>;
  /** Editing a personal default never changes an existing save. */
  globalPlayerPatches: PlayerPatches;
  playerPatches: PlayerPatches;

  // Official 6-stage VCT 2026 Circuit state
  kickoffBrackets: Record<RegionId, ScheduleMatch[]> | null;
  mastersSantiago: MastersTournamentState | null;
  stage1Regular: ScheduleMatch[];
  stage1Playoffs: Record<RegionId, ScheduleMatch[]> | null;
  mastersLondon: MastersTournamentState | null;
  stage2TeamsGroupOverrides: Record<string, SeasonGroup>;
  stage2Regular: ScheduleMatch[];
  stage2Playoffs: Record<RegionId, ScheduleMatch[]> | null;
  championsShanghai: ChampionsTournamentState | null;

  // Active stage convenience views / legacy fields
  regularSchedule: ScheduleMatch[];
  playoffsBracket: ScheduleMatch[];
  championTeamId: string | null;
  championshipHistory: ChampionshipRecord[];
  migrationNotice: string | null;

  // Club operation fields
  transferMarket: TransferBook;
  clubFinance: ClubFinanceState;
  youthAcademy: YouthAcademyState;
  scrimQuota: ScrimQuotaState;
  freeAgents: Player[];
  customPlaybooks: TacticalPlaybook[];
  matchHeatmaps: Record<string, MatchHeatmapRecord>;
  matchReports: Record<string, MatchReport>;
  activeLiveMatch: SerializedLiveMatchState | null;
  activeChallengersMatch?: ActiveChallengersMatch;
  preparation?: MatchPreparation;
  /** 选手士气 + 队内化学反应（更衣室），随自动存档一起保存 */
  clubhouse: ClubhouseState;

  // Persistence state
  saveSlots: SaveSlotMeta[];
  lastSavedAt: string | null;
  storageBackend: StorageBackendKind | null;
}

export interface CareerActions {
  hireHeadCoach:(id:string)=>TransferResult;
  fireHeadCoach:()=>TransferResult;
  setCoachDuty:(duty:CoachDuty|'all',enabled:boolean)=>void;
  manageDecision:(choice:boolean|DecisionChoice,key?:string)=>void;
  manageLockerPromise:(choice:boolean|LockerPromiseChoice,key?:string)=>void;
  setSecretary:(action:'hide'|'show'|'step'|'skip')=>void;

  startGrassrootsCareer: (config:GrassrootsStartInput, preview?:GrassrootsFoundingSnapshot)=>TransferResult;
  advanceGrassrootsSeason: ()=>TransferResult;
  simulateGrassrootsRetention: ()=>TransferResult;
  simulateChallengersFixture: (fixtureId:string,recoveryScope?:string)=>TransferResult;
  advanceChallengersRound: (region:RegionId)=>TransferResult;
  setCareerDifficulty: (difficulty: CareerDifficulty) => void;
  setAiTransferActivity: (activity: AiTransferActivity) => void;
  negotiateTransfer: (command: TransferCommand) => TransferResult;
  renewPlayerContract: (request: RenewalRequest) => Promise<TransferResult>;
  renewAcademyContracts: (requests: RenewalRequest[], group?: 'academy'|'grassroots') => Promise<TransferResult>;
  closeTransferWindow: () => TransferResult;
  prepareLeagueMatch: (matchId:string) => TransferResult;
  academyAction: (action: AcademyAction) => { ok: boolean; message: string };
  rotateBench: (incomingId:string, outgoingId:string, session?:RotationSession) => TransferResult;
  designateIgl: (playerId: string) => boolean;
  saveTacticScript: (scope: string, teamId: string, mapId: MapId, side: ScriptSide, script: TacticScript | null) => Promise<boolean>;
  saveMapAgentPreset: (scope: string, teamId: string, mapId: MapId, picks: Record<string, string> | null) => Promise<boolean>;
  dismissIglNotice: () => void;
  savePlayerEdit: (scope: EditorScope, id: string, edit: PlayerEdit) => Promise<void>;
  resetPlayerEdit: (scope: EditorScope, id: string) => Promise<void>;
  resetPlayerLibrary: (scope: EditorScope) => Promise<void>;
  exportPlayerLibrary: (scope: EditorScope) => string;
  importPlayerLibrary: (scope: EditorScope, json: string) => Promise<void>;
  playScrim: (request: ScrimRequest) => ScrimRecord | null;
  markChronicle:(action:ChronicleAction)=>{ok:boolean;message:string};
  commitScrimLab: (request:LabRequest,result:LabReport)=>boolean;
  trainMaps: (request: MapTrainingRequest) => ScrimRecord[] | null;
  configureCoreMapCare: (change:{mapId:MapId}|{auto:boolean})=>TransferResult;
  trainAgent: (playerId:string,agent:string,replacement?:string)=>TransferResult;
  /** Persists a verified pool for a pending fixture. Unverified fixtures still accept scores. */
  pinHistoricalMatchPool: (matchId: string) => MatchPoolCheck;
  startNewCareer: (teamId: string, slotId?: string) => void;
  startNextSeason: () => void;
  signSponsor: (id: SponsorId) => boolean;
  fillCrisisLineup: () => TransferResult;
  openDynastyOffseason: (takeoverTeamId?: string, onBlocked?: (message: string) => void) => boolean;
  completeDynastyOffseason: () => boolean;
  editCustomPlayer: (id: string, draft: CustomDraft, destination?: 'academy') => Promise<RegistrationResult>;
  registerCustomPlayer: (input: CustomRegistration, destination: Destination) => RegistrationResult;
  tradeDynastyStarter: (outgoingId: string, partnerId: string, targetId: string) => boolean;
  proceedHistoricalMasters: () => boolean;
  proceedHistoricalChampions: () => boolean;
  returnToLobby: () => void;
  dismissMigrationNotice: () => void;
  simulateMatch: (matchId: string, rng?: RandomFn, prepared?: MatchPreparation, recoveryScope?: string) => ScheduleMatch | null;
  recordManualMatchResult: (
    matchId: string,
    mapResults: MapScoreRecord[],
    heatmapPoints?: HeatmapKillPoint[],
    source?: 'manual' | 'simulated',
  ) => ScheduleMatch | null;

  // Stage-agnostic & fast-forward controls
  getNextUserMatch: () => ScheduleMatch | null;
  lockSkirmish: (matchId:string,selectedId?:string)=>SkirmishResult|null;
  simulateNextUserMatch: (rng?: RandomFn) => ScheduleMatch | null;
  simulateCurrentRound: (rng?: RandomFn) => ScheduleMatch[];
  skipNonUserRegionMatches: (rng?: RandomFn) => ScheduleMatch[];
  simulateCurrentStage: (rng?: RandomFn) => void;

  // Stage-specific / legacy-compatible actions
  simulateNextRegularMatch: (rng?: RandomFn) => ScheduleMatch | null;
  simulateNextUserRegularMatch: (rng?: RandomFn) => ScheduleMatch | null;
  simulateRegularRound: (round?: number, rng?: RandomFn) => ScheduleMatch[];
  simulateAllRegularSeason: (rng?: RandomFn) => void;
  simulateNextPlayoffMatch: (rng?: RandomFn) => ScheduleMatch | null;
  simulateCurrentPlayoffRound: (rng?: RandomFn) => ScheduleMatch[];
  simulateAllPlayoffs: (rng?: RandomFn) => void;

  getGroupStandings: (
    region: RegionId,
    group: SeasonGroup,
    stage?: 'STAGE_1' | 'STAGE_2',
  ) => StandingRow[];
  getRegionStandings: (
    region: RegionId,
    stage?: 'STAGE_1' | 'STAGE_2',
  ) => StandingRow[];
  getChampionshipPointsBoard: (region?: RegionId) => ChampionshipPointsRow[];

  saveCurrentCareer: () => Promise<StorageBackendKind | null>;
  loadCareerFromSlot: (slotId: string) => Promise<boolean>;
  refreshSaveSlots: () => Promise<SaveSlotMeta[]>;
  deleteSaveSlot: (slotId: string) => Promise<void>;
  savePlaybook: (
    playbook: Omit<TacticalPlaybook, 'id'> & { id?: string },
  ) => TacticalPlaybook;
  deletePlaybook: (playbookId: string) => void;
  hydrateStandalonePlaybooks: () => void;
  saveActiveLiveMatch: (live: SerializedLiveMatchState, expectedScope: string) => void;
  savePreparation: (matchId: string, scope: string, draft?: MatchPreparation) => Promise<boolean>;
  clearActiveLiveMatch: (matchId: string, expectedScope: string) => void;
  hydrateActiveLiveMatch: () => SerializedLiveMatchState | null;
  prepareChallengersMatch: (matchId: string) => TransferResult;
  saveChallengersPreparation: (scope: string, draft?: MatchPreparation) => Promise<boolean>;
  saveChallengersCheckpoint: (scope: string, live: SerializedLiveMatchState) => void;
  confirmChallengersResult: (scope: string, scores: MapScoreRecord[]) => boolean;
  resetStore: () => void;
}

export type CareerStore = CareerState & CareerActions;

const initialBudgetNote = (year: number) => year + ' VCT 联赛席位与主赞助商启动预算';

function buildInitialClubFinance(initialBalance: number, openingYear: number): ClubFinanceState {
  return {
    balance: initialBalance,
    prizeMoneyEarned: 0,
    weeklyUpkeep: 28000,
    ledger: [
      {
        id: 'init-sponsor',
        date: new Date().toISOString(),
        category: 'SPONSOR',
        amount: initialBalance,
        note: initialBudgetNote(openingYear),
      },
    ],
  };
}

// Correct only the old built-in label. The opening year's row keeps its original
// amount and date even after the club starts a later season or changes teams.
function restoreHistoricalFinance(saved: ClubFinanceState | undefined, openingYear: number): ClubFinanceState {
  if (!saved) return buildInitialClubFinance(0, openingYear);
  if (openingYear === 2026) return saved;
  const index = saved.ledger.findIndex(row =>
    row.id === 'init-sponsor' && row.category === 'SPONSOR' && row.note === initialBudgetNote(2026));
  if (index < 0) return saved;
  const ledger = [...saved.ledger];
  ledger[index] = { ...ledger[index]!, note: initialBudgetNote(openingYear) };
  return { ...saved, ledger };
}

function buildScrimQuota(saved?: ScrimQuotaState): ScrimQuotaState {
  const maxPerWeek = saved?.maxPerWeek ?? 3;
  return {
    remainingThisWeek: saved?.remainingThisWeek ?? maxPerWeek,
    maxPerWeek,
    history: saved?.history ?? [],
    ...(saved?.lab ? {lab:savedLabReports(saved.lab)} : {}),
    ...(saved?.coreCare?{coreCare:readCoreMapCare(saved.coreCare)}:{}),
  };
}

export function createInitialState(): CareerState {
  return {
    careerDifficulty: 'standard',
    coachOffice:coachOfficeDefaults(), regenIds:undefined,
    grassroots: undefined,
    challengers: undefined,
    leagueNews: [],
    chronicleMarks:undefined,
    seasonReview: undefined,
    playerHonors: undefined,
    historicalMapPools: {},
    historical: null,
    activeSlotId: null,
    careerId: null,
    seasonYear: 2026,
    phase: 'LOBBY',
    userTeamId: null,
    currentWeek: 1,
    teams: cloneTeamsMap(TEAMS_2026),
    globalPlayerPatches: readGlobalLibrary(),
    playerPatches: {},
    kickoffBrackets: null,
    mastersSantiago: null,
    stage1Regular: [],
    stage1Playoffs: null,
    mastersLondon: null,
    stage2TeamsGroupOverrides: {},
    stage2Regular: [],
    stage2Playoffs: null,
    championsShanghai: null,
    regularSchedule: [],
    playoffsBracket: [],
    championTeamId: null,
    championshipHistory: [],
    migrationNotice: null,
    transferMarket: transferBook({ teams: {}, freeAgents: [] }),
    clubFinance: buildInitialClubFinance(0, 2026),
    youthAcademy: emptyAcademy(),
    scrimQuota: buildScrimQuota(),
    freeAgents: FREE_AGENTS_2026.map((fa) => ({
      ...fa,
      agentPool: [...fa.agentPool],
      traits: fa.traits?.length ? [...fa.traits] : resolvePlayerTraits(fa),
    })),
    customPlaybooks: [],
    matchHeatmaps: {},
    matchReports: {},
    activeLiveMatch: null,
    activeChallengersMatch: undefined,
    preparation: undefined,
    clubhouse: createEmptyClubhouse(),
    saveSlots: [],
    lastSavedAt: null,
    storageBackend: null,
  };
}

export function createSnapshotFromState(state: CareerState): CareerSaveSnapshot | null {
  if (!state.activeSlotId) return null;
  return {
    version: state.historical ? 4 : 3,
    rosterVersion: 'v2.7',
    careerDifficulty: normalizeCareerDifficulty(state.careerDifficulty),
    coachOffice:state.coachOffice,
    ...(state.regenIds?.length?{regenIds:state.regenIds}:{}),
    ...(state.grassroots ? {grassroots:state.grassroots} : {}),
    ...(state.challengers ? {challengers:state.challengers} : {}),
    ...(state.leagueNews.length ? { leagueNews: state.leagueNews } : {}),
    ...(state.chronicleMarks ? {chronicleMarks:state.chronicleMarks} : {}),
    ...(state.seasonReview ? { seasonReview: state.seasonReview } : {}),
    ...(state.playerHonors ? {playerHonors:state.playerHonors} : {}),
    ...(state.historical
      ? { historical: state.historical, ...(Object.keys(state.historicalMapPools).length ? { historicalMapPools: state.historicalMapPools } : {}) }
      : { classicRatingsVersion: CLASSIC_RATINGS_VERSION }),
    slotId: state.activeSlotId,
    careerId: state.careerId ?? undefined,
    seasonYear: state.seasonYear,
    phase: state.phase,
    userTeamId: state.userTeamId,
    currentWeek: state.currentWeek,
    ...baseRoster(state),
    ...(Object.keys(state.playerPatches).length ? { playerPatches: libraryOf(state.playerPatches) } : {}),
    kickoffBrackets: state.kickoffBrackets ?? undefined,
    mastersSantiago: state.mastersSantiago,
    stage1Regular: state.stage1Regular,
    stage1Playoffs: state.stage1Playoffs ?? undefined,
    mastersLondon: state.mastersLondon,
    stage2TeamsGroupOverrides: state.stage2TeamsGroupOverrides,
    stage2Regular: state.stage2Regular,
    stage2Playoffs: state.stage2Playoffs ?? undefined,
    championsShanghai: state.championsShanghai,
    regularSchedule: state.regularSchedule,
    playoffsBracket: state.playoffsBracket,
    championTeamId: state.championTeamId,
    championshipHistory: state.championshipHistory,
    transferMarket: state.transferMarket,
    clubFinance: state.clubFinance,
    ...(state.youthAcademy.serial || state.youthAcademy.players.length || state.youthAcademy.reserves.length || state.youthAcademy.secondTeam ? { youthAcademy: state.youthAcademy } : {}),
    scrimQuota: state.scrimQuota,
    customPlaybooks: state.customPlaybooks,
    matchHeatmaps: state.matchHeatmaps,
    ...(Object.keys(state.matchReports).length ? { matchReports: state.matchReports } : {}),
    activeLiveMatch: state.activeLiveMatch?.isCareerMatch ? state.activeLiveMatch : null,
    ...(state.activeChallengersMatch ? { activeChallengersMatch: state.activeChallengersMatch } : {}),
    ...(state.preparation?.scope === liveMatchScope(state) ? { preparation: state.preparation } : {}),
    clubhouse: state.clubhouse,
    updatedAt: new Date().toISOString(),
  };
}

function deriveCurrentWeek(regularSchedule: ScheduleMatch[]): number {
  const pending = regularSchedule.filter((m) => m.status === 'PENDING');
  if (pending.length === 0) {
    return regularSchedule.reduce((max, m) => Math.max(max, m.round), 5);
  }
  return Math.min(...pending.map((m) => m.round));
}

/** 按 id 查找赛程条目（生涯 UI 用于判定赛段类型） */
export function findMatchById(state: CareerState, matchId: string): ScheduleMatch | null {
  if (state.kickoffBrackets) {
    for (const region of REGION_IDS) {
      const found = state.kickoffBrackets[region]?.find((m) => m.id === matchId);
      if (found) return found;
    }
  }
  if (state.mastersSantiago) {
    const sw = state.mastersSantiago.swissMatches.find((m) => m.id === matchId);
    if (sw) return sw;
    const po = state.mastersSantiago.playoffMatches.find((m) => m.id === matchId);
    if (po) return po;
  }
  const s1Reg = state.stage1Regular.find((m) => m.id === matchId);
  if (s1Reg) return s1Reg;

  if (state.stage1Playoffs) {
    for (const region of REGION_IDS) {
      const found = state.stage1Playoffs[region]?.find((m) => m.id === matchId);
      if (found) return found;
    }
  }
  if (state.mastersLondon) {
    const sw = state.mastersLondon.swissMatches.find((m) => m.id === matchId);
    if (sw) return sw;
    const po = state.mastersLondon.playoffMatches.find((m) => m.id === matchId);
    if (po) return po;
  }
  const s2Reg = state.stage2Regular.find((m) => m.id === matchId);
  if (s2Reg) return s2Reg;

  if (state.stage2Playoffs) {
    for (const region of REGION_IDS) {
      const found = state.stage2Playoffs[region]?.find((m) => m.id === matchId);
      if (found) return found;
    }
  }
  if (state.championsShanghai) {
    const gsl = state.championsShanghai.gslMatches.find((m) => m.id === matchId);
    if (gsl) return gsl;
    const po = state.championsShanghai.playoffMatches.find((m) => m.id === matchId);
    if (po) return po;
  }
  return (
    state.regularSchedule.find((m) => m.id === matchId) ??
    state.playoffsBracket.find((m) => m.id === matchId) ??
    null
  );
}

export function getActiveStageMatches(state: CareerState): ScheduleMatch[] {
  if (state.historical?.dynasty?.offseason) return [];
  switch (state.phase) {
    case 'KICKOFF':
      return state.kickoffBrackets
        ? REGION_IDS.flatMap((r) => state.kickoffBrackets![r] ?? [])
        : [];
    case 'MASTERS_SANTIAGO':
      return state.mastersSantiago
        ? [
            ...state.mastersSantiago.swissMatches,
            ...state.mastersSantiago.playoffMatches,
          ]
        : [];
    case 'STAGE_1_REGULAR':
      return state.stage1Regular;
    case 'STAGE_1_PLAYOFFS':
      return state.stage1Playoffs
        ? REGION_IDS.flatMap((r) => state.stage1Playoffs![r] ?? [])
        : [];
    case 'MASTERS_LONDON':
      return state.mastersLondon
        ? [
            ...state.mastersLondon.swissMatches,
            ...state.mastersLondon.playoffMatches,
          ]
        : [];
    case 'STAGE_2_REGULAR':
      return state.stage2Regular;
    case 'STAGE_2_PLAYOFFS':
      return state.stage2Playoffs
        ? REGION_IDS.flatMap((r) => state.stage2Playoffs![r] ?? [])
        : [];
    case 'CHAMPIONS_SHANGHAI':
      return state.championsShanghai
        ? [
            ...state.championsShanghai.gslMatches,
            ...state.championsShanghai.playoffMatches,
          ]
        : [];
    case 'REGULAR_SEASON':
      return state.regularSchedule;
    case 'INTERNATIONAL_PLAYOFFS':
      return state.playoffsBracket;
    default:
      return [];
  }
}

function updateMatchInArray(
  matches: ScheduleMatch[],
  matchId: string,
  outcome: {
    teamAMapsWon: number;
    teamBMapsWon: number;
    winnerId: string;
    loserId?: string;
    mapResults: MapScoreRecord[];
    historicalMapPoolId?: string | null;
    bansBySide?:ScheduleMatch['bansBySide'];
  },
  completedAt: string,
): { list: ScheduleMatch[]; updatedMatch: ScheduleMatch | null } {
  let updatedMatch: ScheduleMatch | null = null;
  const list = matches.map((match) => {
    if (match.id !== matchId) return match;
    const derivedLoserId =
      outcome.loserId ??
      (outcome.winnerId === match.teamAId ? match.teamBId : match.teamAId);
    updatedMatch = {
      ...match,
      status: 'COMPLETED',
      teamAMapsWon: outcome.teamAMapsWon,
      teamBMapsWon: outcome.teamBMapsWon,
      winnerId: outcome.winnerId,
      loserId: derivedLoserId,
      // Compact player data is stored once per fixture, not in every schedule alias.
      mapResults: outcome.mapResults.map(score => {
        const { reportStats: _report, playerTotals: _totals, combatAwards: _awards, review: _review, ...result } = score;
        const trainingAgents=playedAgentEvidence(score);
        return trainingAgents ? {...result,trainingAgents} : result;
      }),
      ...(outcome.bansBySide?{bansBySide:outcome.bansBySide}:{}),
      ...(outcome.historicalMapPoolId !== undefined ? { historicalMapPoolId: outcome.historicalMapPoolId } : {}),
      completedAt,
    };
    return updatedMatch;
  });
  return { list, updatedMatch };
}

function buildMoraleRoster(team: Team, includeBench=false): MoraleRosterMember[] {
  return (includeBench?registerForMaps(team):team.roster).map((player) => ({
    id: player.id,
    handle: player.handle,
    rating: player.rating,
    traits: player.traits ?? [],
  }));
}

/** 季后赛 / 国际赛（Masters、Champions 阶段）判定，用于 big_game 特质联动 */
export function isPlayoffOrInternationalMatch(match: ScheduleMatch): boolean {
  return match.stage !== 'KICKOFF' && match.stage !== 'REGULAR_SEASON';
}

function countSeriesRounds(mapResults: MapScoreRecord[]): number {
  return mapResults.reduce(
    (sum, rec) => sum + (rec.teamAScore ?? 0) + (rec.teamBScore ?? 0),
    0,
  );
}

/** 由热力图击杀点还原每位选手的本场 K/D（实况赛果落账时使用） */
function derivePerformancesFromHeatmap(
  points: HeatmapKillPoint[],
): MoraleMatchPerformance[] {
  const tally = new Map<string, { kills: number; deaths: number }>();
  const touch = (playerId: string) => {
    const entry = tally.get(playerId) ?? { kills: 0, deaths: 0 };
    tally.set(playerId, entry);
    return entry;
  };
  for (const point of points) {
    touch(point.killerId).kills += 1;
    touch(point.victimId).deaths += 1;
  }
  return [...tally.entries()].map(([playerId, v]) => ({
    playerId,
    kills: v.kills,
    deaths: v.deaths,
  }));
}

/** currentWeek 推进（或赛段切换）时触发每周士气回归 */
function computeWeeksAdvanced(
  state: CareerState,
  nextState: Partial<CareerState>,
): number {
  const nextWeek = nextState.currentWeek;
  if (typeof nextWeek === 'number' && nextWeek > state.currentWeek) {
    return nextWeek - state.currentWeek;
  }
  if (nextState.phase !== undefined && nextState.phase !== state.phase) {
    return 1;
  }
  return 0;
}

function quotaAfterMatch(state: CareerState, next: Partial<CareerState>, match: ScheduleMatch) {
  const playedRound = match.stage !== 'REGULAR_SEASON' && state.userTeamId &&
    (match.teamAId === state.userTeamId || match.teamBId === state.userTeamId);
  return playedRound || computeWeeksAdvanced(state, next) ? refreshScrimQuota(state.scrimQuota) : state.scrimQuota;
}

/**
 * 赛后统一结算用户队的士气 / 状态 / 化学反应。
 * 仅在用户队参与的比赛上生效；AI 队伍不纳入本轮范围。
 */
function applyClubhouseAfterMatch(
  state: CareerState,
  nextState: Partial<CareerState>,
  updatedMatch: ScheduleMatch,
  mapResults: MapScoreRecord[],
  performances: MoraleMatchPerformance[],
  report?:MatchReport,
): ClubhouseState {
  const userTeamId = state.userTeamId;
  if (!userTeamId) return state.clubhouse;
  if (updatedMatch.teamAId !== userTeamId && updatedMatch.teamBId !== userTeamId) {
    return state.clubhouse;
  }
  const team = state.teams[userTeamId];
  if (!team) return state.clubhouse;

  const played = report && reportParticipation(report);
  if (played && report) performances = report.players.flatMap(row=>{
    const [playerId,,,rounds] = row, kills = metric(row,'kills'), deaths = metric(row,'deaths');
    return kills!==undefined && deaths!==undefined ? [{playerId,kills,deaths,rounds}] : [];
  });
  const { clubhouse } = applyMoraleAfterMatch(state.clubhouse, {
    matchId: updatedMatch.id,
    teamId: userTeamId,
    roster: buildMoraleRoster(played?seriesTeam(team,state.youthAcademy.reserves.map(r=>r.player)):team,!!played),
    playedPlayerIds: played ? [...played.keys()] : team.roster.map(p=>p.id),
    won: updatedMatch.winnerId === userTeamId,
    isPlayoffOrInternational: isPlayoffOrInternationalMatch(updatedMatch),
    wentToDecider: mapResults.length >= updatedMatch.bestOf,
    hadOvertime: mapResults.some((rec) => Boolean(rec.overtimeScore)),
    rounds: countSeriesRounds(mapResults),
    performances,
  });

  const weeksAdvanced = computeWeeksAdvanced(state, nextState);
  const adjusted = weeksAdvanced > 0 ? applyWeeklyMoraleRegression(clubhouse, weeksAdvanced) : clubhouse;
  const prize = matchPrize({...state,...nextState},updatedMatch,userTeamId) ?? matchPrize(state,updatedMatch,userTeamId);
  if (prize?.kind === 'regionalTitle' || prize?.kind === 'mastersTitle' || prize?.kind === 'championsTitle') {
    const registered = seriesTeam(team,state.youthAcademy.reserves.map(r=>r.player));
    return celebrateTitle(adjusted,state.clubhouse,userTeamId,buildMoraleRoster(registered,true),prize.kind);
  }
  return adjusted;
}

function extractTop3ByRegion(
  brackets: Record<RegionId, ScheduleMatch[]>,
): Record<RegionId, [string, string, string]> {
  const result = {} as Record<RegionId, [string, string, string]>;
  for (const region of REGION_IDS) {
    const p = extractBracketTopPlacements(brackets[region]);
    if (!p.first || !p.second || !p.third) {
      throw new Error(`Region ${region} has incomplete top 3 placements`);
    }
    result[region] = [p.first, p.second, p.third];
  }
  return result;
}

function mastersFromRegionalResults(
  state: CareerState,
  id: MastersTournamentState['id'],
  brackets: Record<RegionId, ScheduleMatch[]>,
): MastersTournamentState {
  const year = state.historical?.year;
  if (id === 'MASTERS_SANTIAGO' && (year === 2024 || year === 2025)) {
    const finalists = Object.fromEntries(REGION_IDS.map((region) => {
      const { first, second } = extractBracketTopPlacements(brackets[region]);
      if (!first || !second) throw new Error(`Region ${region} has incomplete Kickoff finalists`);
      return [region, [first, second]];
    })) as Record<RegionId, [string, string]>;
    return makeEightTeamMasters(finalists, year);
  }
  return createMastersTournamentState({
    id,
    nameZh: mastersEventName(state.seasonYear,id,state.historical?.format==='cups-2027'),
    ...(year === 2024 ? { format2024: 'SHANGHAI' as const } : { historicalYear: year }),
    qualifiersByRegion: extractTop3ByRegion(brackets),
  });
}

function resolveUserChampionsPlacement(
  userTeamId: string | null,
  champions: ChampionsTournamentState,
  championTeamId: string,
): string {
  if (!userTeamId) return '观赛模式';
  if (userTeamId === championTeamId) return '全球总冠军 (1st)';

  const bracket = champions.playoffMatches;
  const gf = bracket.find((m) => m.bracketSlot === 'GF');
  if (getMatchLoserId(gf) === userTeamId) return '全球总决赛亚军 (2nd)';

  const lbF = bracket.find((m) => m.bracketSlot === 'LB_F');
  if (getMatchLoserId(lbF) === userTeamId) return '全球冠军赛季军 (3rd)';

  const lbSf = bracket.find((m) => m.bracketSlot === 'LB_SF');
  if (getMatchLoserId(lbSf) === userTeamId) return '全球冠军赛四强 (4th)';

  const lbQfLosers = bracket
    .filter((m) => m.bracketSlot === 'LB_QF1' || m.bracketSlot === 'LB_QF2')
    .map(getMatchLoserId);
  if (lbQfLosers.includes(userTeamId)) return '全球冠军赛六强 (5-6th)';

  const lbR1Losers = bracket
    .filter((m) => m.bracketSlot === 'LB_R1_1' || m.bracketSlot === 'LB_R1_2')
    .map(getMatchLoserId);
  if (lbR1Losers.includes(userTeamId)) return '全球冠军赛八强 (7-8th)';

  if (champions.qualifiers.some((q) => q.teamId === userTeamId)) {
    return '全球冠军赛十六强 (小组赛)';
  }
  return '赛区联赛参赛队';
}

function championshipPointsInput(state: CareerState, stage2Playoffs = state.stage2Playoffs) {
  return {
    teams: state.teams,
    historicalYear: state.historical?.year,
    format2027: state.historical?.format==='cups-2027',
    kickoffBrackets: state.kickoffBrackets ?? undefined,
    mastersSantiago: state.mastersSantiago,
    stage1Regular: state.stage1Regular,
    stage1Playoffs: state.stage1Playoffs ?? undefined,
    mastersLondon: state.mastersLondon,
    stage2Regular: state.stage2Regular,
    stage2Playoffs: stage2Playoffs ?? undefined,
    championsShanghai: state.championsShanghai,
  };
}

function championsForCareer(state: CareerState, stage2Playoffs: Record<RegionId, ScheduleMatch[]>) {
  return createChampionsShanghaiState(championshipPointsInput(state, stage2Playoffs));
}

// Only upgrade an untouched 015 draw, after both sources of live checkpoints
// have been restored. Do not write to the slot here or change any played series.
function upgradeUnopenedChampions(state: CareerState) {
  const draw = state.championsShanghai;
  if (state.historical?.format==='cups-2027' || state.phase !== 'CHAMPIONS_SHANGHAI' || !draw || state.activeLiveMatch || state.preparation ||
      draw.championTeamId || draw.playoffMatches.length || draw.gslMatches.length !== 20 ||
      !regionalPlayoffsComplete(state.stage2Playoffs)) return;
  const legacy = state.historical?.year === 2024 ? !draw.circuit2024 :
    draw.qualifiers.some(q => q.seed === 3 && q.method === 'CHAMPIONSHIP_POINTS');
  if (!legacy || draw.gslMatches.some(m => m.status !== 'PENDING' || m.winnerId || m.mapResults?.length ||
      state.matchReports[m.id])) return;
  return createChampionsShanghaiState(championshipPointsInput(state), draw);
}

function finalHistoricalPoints(state: CareerState) {
  return computeChampionshipPointsBoard(championshipPointsInput(state)).map((row) => ({
    ...row,
    teamName: state.teams[row.teamId]!.name,
    shortName: state.teams[row.teamId]!.shortName,
  }));
}

function buildSeasonChampionshipRecord(
  state: CareerState,
  champions: ChampionsTournamentState,
  completedAt: string,
): ChampionshipRecord | null {
  const championTeamId = champions.championTeamId;
  if (!championTeamId) return null;

  const championTeam = state.teams[championTeamId];
  if (!championTeam) return null;

  const gf = champions.playoffMatches.find((m) => m.bracketSlot === 'GF');
  const lbF = champions.playoffMatches.find((m) => m.bracketSlot === 'LB_F');
  const runnerUpTeamId = getMatchLoserId(gf);
  const thirdPlaceTeamId = getMatchLoserId(lbF);
  const lastMap = gf?.mapResults[gf.mapResults.length - 1];

  const kickoffChampions: Partial<Record<RegionId, string | null>> = {};
  const stage1Champions: Partial<Record<RegionId, string | null>> = {};
  const stage2Champions: Partial<Record<RegionId, string | null>> = {};
  const userSeasonTrophies: string[] = [];

  for (const region of REGION_IDS) {
    const koWinner = state.kickoffBrackets
      ? extractBracketTopPlacements(state.kickoffBrackets[region]).first
      : null;
    kickoffChampions[region] = koWinner;
    if (koWinner && koWinner === state.userTeamId) {
      userSeasonTrophies.push(`${REGIONS_BY_ID[region].shortName} 启点赛冠军`);
    }

    const s1Winner = state.stage1Playoffs
      ? extractBracketTopPlacements(state.stage1Playoffs[region]).first
      : null;
    stage1Champions[region] = s1Winner;
    if (s1Winner && s1Winner === state.userTeamId) {
      userSeasonTrophies.push(`${REGIONS_BY_ID[region].shortName} ${state.historical?.format==='cups-2027'?'Cup 1':'Stage 1'} 冠军`);
    }

    const s2Winner = state.stage2Playoffs
      ? extractBracketTopPlacements(state.stage2Playoffs[region]).first
      : null;
    stage2Champions[region] = s2Winner;
    if (s2Winner && s2Winner === state.userTeamId) {
      userSeasonTrophies.push(`${REGIONS_BY_ID[region].shortName} ${state.historical?.format==='cups-2027'?'Cup 2':'Stage 2'} 冠军`);
    }
  }

  const santiagoChamp = state.mastersSantiago?.championTeamId ?? null;
  if (santiagoChamp && santiagoChamp === state.userTeamId) {
    const city = internationalVenue(state.seasonYear,'MASTERS_SANTIAGO',state.historical?.format==='cups-2027').city;
    userSeasonTrophies.push(`${city}大师赛冠军`);
  }
  const londonChamp = state.mastersLondon?.championTeamId ?? null;
  if (londonChamp && londonChamp === state.userTeamId) {
    const city = internationalVenue(state.seasonYear,'MASTERS_LONDON',state.historical?.format==='cups-2027').city;
    userSeasonTrophies.push(`${city}大师赛冠军`);
  }
  if (championTeamId === state.userTeamId) {
    userSeasonTrophies.push(`${internationalVenue(state.seasonYear,'CHAMPIONS_SHANGHAI',state.historical?.format==='cups-2027').city}全球冠军赛总冠军`);
  }

  return {
    seasonYear: state.seasonYear,
    ...(state.historical?.format==='cups-2027'?{format2027:true as const}:{}),
    championTeamId,
    championName: championTeam.name,
    championShortName: championTeam.shortName,
    runnerUpTeamId,
    thirdPlaceTeamId,
    mvpPlayerId: lastMap?.mvpPlayerId ?? null,
    userTeamId: state.userTeamId,
    userPlacement: resolveUserChampionsPlacement(
      state.userTeamId,
      champions,
      championTeamId,
    ),
    kickoffChampions,
    mastersSantiagoChampionId: santiagoChamp,
    stage1Champions,
    mastersLondonChampionId: londonChamp,
    stage2Champions,
    userSeasonTrophies,
    ...(state.historical ? { finalPoints: finalHistoricalPoints(state) } : {}),
    ...(state.historical?.year === 2024 && !champions.circuit2024 ? { invitationReplay: true } : {}),
    recordedAt: completedAt,
  };
}

function buildRegionalPlayoffs(
  state: CareerState,
  stageId: 'STAGE_1_PLAYOFFS' | 'STAGE_2_PLAYOFFS',
  regularSchedule: ScheduleMatch[],
) {
  const second = stageId === 'STAGE_2_PLAYOFFS';
  const year = state.historical?.year;
  if (year === 2024) {
    return make2024Playoffs(state.teams, second ? state.stage1Regular : regularSchedule,
      second ? regularSchedule : undefined);
  }
  const idPrefix = second ? 's2-po' : 's1-po';
  return generateStageRegionalPlayoffs({
    stageId,
    idPrefix: year ? `hist-${year}:${idPrefix}` : idPrefix,
    teams: state.teams,
    regularSchedule,
    groupOverrides: second ? state.stage2TeamsGroupOverrides : undefined,
    historicalYear: year,
  });
}

function careerStandings(state: CareerState, region: RegionId, stage?: 'STAGE_1' | 'STAGE_2', group?: SeasonGroup) {
  const second = stage === 'STAGE_2' || (stage === undefined &&
    (state.phase === 'STAGE_2_REGULAR' || state.phase === 'STAGE_2_PLAYOFFS' ||
      state.phase === 'CHAMPIONS_SHANGHAI' || state.phase === 'COMPLETED'));
  if (state.historical?.year === 2024) {
    return standings2024(state.teams, region, second ? state.stage2Regular : state.stage1Regular,
      second ? 'STAGE_2_REGULAR' : 'STAGE_1_REGULAR',
      (second ? state.stage2Playoffs : state.stage1Playoffs)?.[region], group,
      second ? state.stage2TeamsGroupOverrides : undefined);
  }

  const useStage2 = second && state.stage2Regular.length > 0;
  const schedule = useStage2 ? state.stage2Regular
    : state.stage1Regular.length > 0 ? state.stage1Regular : state.regularSchedule;
  const options = { groupOverrides: useStage2 ? state.stage2TeamsGroupOverrides : undefined, headToHeadFirst: !!state.historical };
  return group ? computeGroupStandings(region, group, state.teams, schedule, options)
    : computeRegionStandings(region, state.teams, schedule, options);
}

function recordHistoricalPlayoffChampion(state: CareerState, final: ScheduleMatch, region: RegionId, stage: 1 | 2) {
  const history = state.historical;
  if (!history || final.bracketSlot !== 'GF' || !final.winnerId) return history;
  const playoffHonors = history.playoffHonors ?? [];
  if (playoffHonors.some((honor) => honor.year === history.year && honor.stage === stage && honor.region === region)) return history;
  const team = state.teams[final.winnerId];
  if (!team) return history;
  return {
    ...history,
    playoffHonors: [...playoffHonors, { year: history.year, stage, region, teamId: team.id, teamShortName: team.shortName }],
  };
}

function applyCompletedMatchResult(
  state: CareerState,
  matchId: string,
  outcome: {
    teamAMapsWon: number;
    teamBMapsWon: number;
    winnerId: string;
    loserId?: string;
    mapResults: MapScoreRecord[];
    historicalMapPoolId?: string | null;
    bansBySide?:ScheduleMatch['bansBySide'];
  },
): { nextState: Partial<CareerState>; updatedMatch: ScheduleMatch } {
  const completedAt = new Date().toISOString();
  const userRegion: RegionId =
    (state.userTeamId && state.teams[state.userTeamId]?.region) || 'CN';

  const is2024=isCircuit2024(state.historical);

  // 1. Kickoff Brackets
  if (state.kickoffBrackets) {
    for (const region of REGION_IDS) {
      const bracket = state.kickoffBrackets[region];
      if (!bracket.some((m) => m.id === matchId)) continue;

      const { list, updatedMatch } = updateMatchInArray(
        bracket,
        matchId,
        outcome,
        completedAt,
      );
      if (!updatedMatch) break;

      const propagated = is2024 ? advanceKickoff2024(region,list) : propagateBracketWinners(list);
      const nextKickoff = {
        ...state.kickoffBrackets,
        [region]: propagated,
      };
      const allKickoffDone = REGION_IDS.every((r) =>
        nextKickoff[r].every((m) => m.status === 'COMPLETED') && (!is2024 || nextKickoff[r].some(m=>m.bracketSlot==='GF')),
      );

      if (allKickoffDone) {
        const mastersSantiago = mastersFromRegionalResults(state, 'MASTERS_SANTIAGO', nextKickoff);
        return {
          updatedMatch,
          nextState: {
            kickoffBrackets: nextKickoff,
            mastersSantiago,
            phase: 'MASTERS_SANTIAGO',
            playoffsBracket: [],
          },
        };
      }

      return {
        updatedMatch,
        nextState: {
          kickoffBrackets: nextKickoff,
          playoffsBracket: nextKickoff[userRegion],
        },
      };
    }
  }

  // 2. Masters Santiago
  if (state.mastersSantiago) {
    const ms = state.mastersSantiago;
    const inSwiss = ms.swissMatches.some((m) => m.id === matchId);
    const inPlayoffs = ms.playoffMatches.some((m) => m.id === matchId);
    if (inSwiss || inPlayoffs) {
      const swissUpdate = inSwiss
        ? updateMatchInArray(ms.swissMatches, matchId, outcome, completedAt)
        : { list: ms.swissMatches, updatedMatch: null };
      const poUpdate = inPlayoffs
        ? updateMatchInArray(ms.playoffMatches, matchId, outcome, completedAt)
        : { list: ms.playoffMatches, updatedMatch: null };
      const updatedMatch = swissUpdate.updatedMatch ?? poUpdate.updatedMatch;
      if (!updatedMatch) {
        throw new Error(`Match ${matchId} not found in Masters Santiago`);
      }

      const nextMasters = advanceMastersTournamentState({
        ...ms,
        swissMatches: swissUpdate.list,
        playoffMatches: poUpdate.list,
      });

      if(nextMasters.championTeamId && state.historical?.format==='cups-2027'){
        const stage1Playoffs=cup2027({...state,mastersSantiago:nextMasters},1);
        return {updatedMatch,nextState:{mastersSantiago:nextMasters,stage1Playoffs,
          regularSchedule:[],playoffsBracket:stage1Playoffs[userRegion],currentWeek:1,phase:'STAGE_1_PLAYOFFS'}};
      }
      if (nextMasters.championTeamId && (state.historical || state.stage1Regular.length === 0)) {
        const stage1Regular = state.historical ? state.stage1Regular : generateRegularSeasonSchedule(state.teams, {
          tournamentId: 'STAGE_1_REGULAR',
          idPrefix: 's1-reg',
        });
        return {
          updatedMatch,
          nextState: {
            mastersSantiago: nextMasters,
            stage1Regular,
            regularSchedule: stage1Regular,
            playoffsBracket: [],
            currentWeek: deriveCurrentWeek(stage1Regular),
            phase: 'STAGE_1_REGULAR',
          },
        };
      }

      return {
        updatedMatch,
        nextState: {
          mastersSantiago: nextMasters,
          playoffsBracket: nextMasters.playoffMatches,
        },
      };
    }
  }

  // 3. Stage 1 Regular Season
  if (state.stage1Regular.some((m) => m.id === matchId)) {
    const { list: nextStage1, updatedMatch } = updateMatchInArray(
      state.stage1Regular,
      matchId,
      outcome,
      completedAt,
    );
    if (!updatedMatch) throw new Error(`Match ${matchId} not found in Stage 1 Regular`);

    const allDone = nextStage1.every((m) => m.status === 'COMPLETED');
    if (allDone) {
      const stage1Playoffs = buildRegionalPlayoffs(state, 'STAGE_1_PLAYOFFS', nextStage1);
      return {
        updatedMatch,
        nextState: {
          stage1Regular: nextStage1,
          regularSchedule: nextStage1,
          stage1Playoffs,
          playoffsBracket: stage1Playoffs[userRegion],
          currentWeek: deriveCurrentWeek(nextStage1),
          phase: 'STAGE_1_PLAYOFFS',
        },
      };
    }

    return {
      updatedMatch,
      nextState: {
        stage1Regular: nextStage1,
        regularSchedule: nextStage1,
        currentWeek: deriveCurrentWeek(nextStage1),
      },
    };
  }

  // 4. Stage 1 Regional Playoffs
  if (state.stage1Playoffs) {
    for (const region of REGION_IDS) {
      const bracket = state.stage1Playoffs[region];
      if (!bracket.some((m) => m.id === matchId)) continue;

      const { list, updatedMatch } = updateMatchInArray(
        bracket,
        matchId,
        outcome,
        completedAt,
      );
      if (!updatedMatch) break;

      const propagated = state.historical?.year === 2024 ? advance2024FourTeamBracket(list) : propagateBracketWinners(list);
      const nextS1Playoffs = {
        ...state.stage1Playoffs,
        [region]: propagated,
      };
      const historical = recordHistoricalPlayoffChampion(state, updatedMatch, region, 1);

      if (regionalPlayoffsComplete(nextS1Playoffs)) {
        const mastersLondon = mastersFromRegionalResults(state, 'MASTERS_LONDON', nextS1Playoffs);
        return {
          updatedMatch,
          nextState: {
            stage1Playoffs: nextS1Playoffs,
            historical,
            mastersLondon,
            playoffsBracket: [],
            phase: 'MASTERS_LONDON',
          },
        };
      }

      return {
        updatedMatch,
        nextState: {
          stage1Playoffs: nextS1Playoffs,
          historical,
          playoffsBracket: nextS1Playoffs[userRegion],
        },
      };
    }
  }

  // 5. Masters London
  if (state.mastersLondon) {
    const ml = state.mastersLondon;
    const inSwiss = ml.swissMatches.some((m) => m.id === matchId);
    const inPlayoffs = ml.playoffMatches.some((m) => m.id === matchId);
    if (inSwiss || inPlayoffs) {
      const swissUpdate = inSwiss
        ? updateMatchInArray(ml.swissMatches, matchId, outcome, completedAt)
        : { list: ml.swissMatches, updatedMatch: null };
      const poUpdate = inPlayoffs
        ? updateMatchInArray(ml.playoffMatches, matchId, outcome, completedAt)
        : { list: ml.playoffMatches, updatedMatch: null };
      const updatedMatch = swissUpdate.updatedMatch ?? poUpdate.updatedMatch;
      if (!updatedMatch) {
        throw new Error(`Match ${matchId} not found in Masters London`);
      }

      const nextMasters = advanceMastersTournamentState({
        ...ml,
        swissMatches: swissUpdate.list,
        playoffMatches: poUpdate.list,
      });

      if(nextMasters.championTeamId && state.historical?.format==='cups-2027'){
        const stage2Playoffs=cup2027({...state,mastersLondon:nextMasters},2);
        return {updatedMatch,nextState:{mastersLondon:nextMasters,stage2Playoffs,
          regularSchedule:[],playoffsBracket:stage2Playoffs[userRegion],currentWeek:1,phase:'STAGE_2_PLAYOFFS'}};
      }
      if (nextMasters.championTeamId && (state.historical || state.stage2Regular.length === 0)) {
        const stage2TeamsGroupOverrides = state.historical ? state.stage2TeamsGroupOverrides : buildStage2GroupOverrides(
          state.teams,
          state.stage1Regular,
        );
        const stage2Regular = state.historical ? state.stage2Regular : generateRegularSeasonSchedule(state.teams, {
          tournamentId: 'STAGE_2_REGULAR',
          idPrefix: 's2-reg',
          groupOverrides: stage2TeamsGroupOverrides,
        });
        return {
          updatedMatch,
          nextState: {
            mastersLondon: nextMasters,
            stage2TeamsGroupOverrides,
            stage2Regular,
            regularSchedule: stage2Regular,
            playoffsBracket: [],
            currentWeek: deriveCurrentWeek(stage2Regular),
            phase: 'STAGE_2_REGULAR',
          },
        };
      }

      return {
        updatedMatch,
        nextState: {
          mastersLondon: nextMasters,
          playoffsBracket: nextMasters.playoffMatches,
        },
      };
    }
  }

  // 6. Stage 2 Regular Season
  if (state.stage2Regular.some((m) => m.id === matchId)) {
    const { list: nextStage2, updatedMatch } = updateMatchInArray(
      state.stage2Regular,
      matchId,
      outcome,
      completedAt,
    );
    if (!updatedMatch) throw new Error(`Match ${matchId} not found in Stage 2 Regular`);

    const allDone = nextStage2.every((m) => m.status === 'COMPLETED');
    if (allDone) {
      const stage2Playoffs = (state.historical?.year === 2024 ? state.stage2Playoffs : null)
        ?? buildRegionalPlayoffs(state, 'STAGE_2_PLAYOFFS', nextStage2);
      return {
        updatedMatch,
        nextState: {
          stage2Regular: nextStage2,
          regularSchedule: nextStage2,
          stage2Playoffs,
          playoffsBracket: stage2Playoffs[userRegion],
          currentWeek: deriveCurrentWeek(nextStage2),
          phase: 'STAGE_2_PLAYOFFS',
        },
      };
    }

    return {
      updatedMatch,
      nextState: {
        stage2Regular: nextStage2,
        regularSchedule: nextStage2,
        currentWeek: deriveCurrentWeek(nextStage2),
      },
    };
  }

  // 7. Stage 2 Regional Playoffs
  if (state.stage2Playoffs) {
    for (const region of REGION_IDS) {
      const bracket = state.stage2Playoffs[region];
      if (!bracket.some((m) => m.id === matchId)) continue;

      const { list, updatedMatch } = updateMatchInArray(
        bracket,
        matchId,
        outcome,
        completedAt,
      );
      if (!updatedMatch) break;

      const propagated = state.historical?.year === 2024 ? advance2024FourTeamBracket(list) : propagateBracketWinners(list);
      const nextS2Playoffs = {
        ...state.stage2Playoffs,
        [region]: propagated,
      };
      const historical = recordHistoricalPlayoffChampion(state, updatedMatch, region, 2);

      const championsShanghai = regionalPlayoffsComplete(nextS2Playoffs) ? championsForCareer(state, nextS2Playoffs) : null;
      if (championsShanghai) {
        return {
          updatedMatch,
          nextState: {
            stage2Playoffs: nextS2Playoffs,
            historical,
            championsShanghai,
            playoffsBracket: [],
            phase: 'CHAMPIONS_SHANGHAI',
          },
        };
      }

      return {
        updatedMatch,
        nextState: {
          stage2Playoffs: nextS2Playoffs,
          historical,
          playoffsBracket: nextS2Playoffs[userRegion],
        },
      };
    }
  }

  // 8. Champions Shanghai
  if (state.championsShanghai) {
    const ch = state.championsShanghai;
    const inGsl = ch.gslMatches.some((m) => m.id === matchId);
    const inPlayoffs = ch.playoffMatches.some((m) => m.id === matchId);
    if (inGsl || inPlayoffs) {
      const gslUpdate = inGsl
        ? updateMatchInArray(ch.gslMatches, matchId, outcome, completedAt)
        : { list: ch.gslMatches, updatedMatch: null };
      const poUpdate = inPlayoffs
        ? updateMatchInArray(ch.playoffMatches, matchId, outcome, completedAt)
        : { list: ch.playoffMatches, updatedMatch: null };
      const updatedMatch = gslUpdate.updatedMatch ?? poUpdate.updatedMatch;
      if (!updatedMatch) {
        throw new Error(`Match ${matchId} not found in Champions Shanghai`);
      }

      const nextChampions = advanceChampionsTournamentState({
        ...ch,
        gslMatches: gslUpdate.list,
        playoffMatches: poUpdate.list,
      });

      const championTeamId = nextChampions.championTeamId;
      let nextHistory = state.championshipHistory;
      if (
        championTeamId &&
        !state.championshipHistory.some((item) => item.seasonYear === state.seasonYear)
      ) {
        const record = buildSeasonChampionshipRecord(state, nextChampions, completedAt);
        if (record) {
          nextHistory = [...state.championshipHistory, record];
        }
      }

      return {
        updatedMatch,
        nextState: {
          championsShanghai: nextChampions,
          playoffsBracket: nextChampions.playoffMatches,
          championTeamId,
          championshipHistory: nextHistory,
          phase: championTeamId ? 'COMPLETED' : 'CHAMPIONS_SHANGHAI',
        },
      };
    }
  }

  throw new Error(`Match ${matchId} not found in active tournament state`);
}

function cloneFreeAgents(agents: typeof FREE_AGENTS_2026) {
  return agents.map((fa) => ({
    ...fa,
    agentPool: [...(fa.agentPool ?? [])],
    traits: fa.traits?.length ? [...fa.traits] : resolvePlayerTraits(fa),
  }));
}

function mergeTeamsWithDefaults(
  savedTeams: Record<string, Team> | undefined, flexible = false,
): Record<string, Team> {
  const baseTeams = cloneTeamsMap(TEAMS_2026);
  // Do not resurrect a moved player via club defaults, even in pre-v3 partial slots.
  // An untouched legacy slot receives the missing reserve after all destinations are known.
  if (baseTeams.kru) delete baseTeams.kru.reserves;
  if (!savedTeams) return baseTeams;

  for (const [id, savedTeam] of Object.entries(savedTeams)) {
    const fallback = baseTeams[id];
    if (!fallback) continue;
    baseTeams[id] = {
      ...fallback,
      ...savedTeam,
      group: savedTeam.group ?? fallback.group,
      isPartner: savedTeam.isPartner ?? fallback.isPartner,
      transferNotes: fallback.transferNotes ?? savedTeam.transferNotes,
      attackRating: savedTeam.attackRating ?? fallback.attackRating,
      defenseRating: savedTeam.defenseRating ?? fallback.defenseRating,
      mapMastery: { ...fallback.mapMastery, ...savedTeam.mapMastery },
      roster:
        Array.isArray(savedTeam.roster) && (savedTeam.roster.length === 5 || (flexible && savedTeam.roster.length < 5))
          ? savedTeam.roster.map((player) => {
              const fbPlayer = fallback.roster.find((p) => p.id === player.id);
              return {
                ...player,
                agentPool: [...(Array.isArray(player.agentPool) ? player.agentPool : fbPlayer?.agentPool ?? [])],
                traits:
                  player.traits && player.traits.length > 0
                    ? [...player.traits]
                    : [...(fbPlayer?.traits ?? resolvePlayerTraits(player))],
                isIgl: player.isIgl ?? fbPlayer?.isIgl,
                iglReading: player.iglReading ?? fbPlayer?.iglReading,
                iglCalling: player.iglCalling ?? fbPlayer?.iglCalling,
              };
            })
          : fallback.roster.map((player) => ({
              ...player,
              agentPool: [...player.agentPool],
              traits: [...(player.traits ?? resolvePlayerTraits(player))],
            })),
    };
  }
  return baseTeams;
}

function isValidV3Snapshot(snapshot: CareerSaveSnapshot): boolean {
  if (snapshot.version !== 3) return false;
  if (!snapshot.kickoffBrackets) return false;
  return REGION_IDS.every((r) => isKickoff12Bracket(snapshot.kickoffBrackets![r] ?? []));
}

export function migrateLoadedSnapshot(snapshot: CareerSaveSnapshot): Partial<CareerState> {
  const grassroots = snapshot.grassroots?.teamId===snapshot.userTeamId && snapshot.teams[snapshot.grassroots.teamId]
    ? snapshot.grassroots : undefined;
  // A fictional active field deliberately removes one existing club. Never merge those saved
  // standings against a base table, or a promoted career would load 13 top-flight clubs.
  const mergedTeams = grassroots ? snapshot.teams : mergeTeamsWithDefaults(snapshot.teams, snapshot.transferMarket?.rosterFormat === 'flexible-v1');
  const resolvedUserTeamId =
    snapshot.userTeamId && mergedTeams[snapshot.userTeamId]
      ? snapshot.userTeamId
      : TEAMS_2026[0]!.id;

  const existingHistory: ChampionshipRecord[] = [...(snapshot.championshipHistory ?? [])];
  if (
    snapshot.phase === 'COMPLETED' &&
    snapshot.championTeamId &&
    !existingHistory.some((r) => r.seasonYear === snapshot.seasonYear)
  ) {
    const champ = mergedTeams[snapshot.championTeamId] ?? snapshot.teams?.[snapshot.championTeamId];
    existingHistory.push({
      seasonYear: snapshot.seasonYear,
      championTeamId: snapshot.championTeamId,
      championName: champ?.name ?? snapshot.championTeamId.toUpperCase(),
      championShortName: champ?.shortName ?? snapshot.championTeamId.toUpperCase(),
      runnerUpTeamId: null,
      thirdPlaceTeamId: null,
      mvpPlayerId: null,
      userTeamId: resolvedUserTeamId,
      userPlacement:
        resolvedUserTeamId === snapshot.championTeamId
          ? '世界冠军 (1st)'
          : '历史赛季归档',
      recordedAt: snapshot.updatedAt ?? new Date().toISOString(),
    });
  }

  const savedTeamCount = Object.keys(snapshot.teams ?? {}).length;
  const activeBracketValid =
    snapshot.playoffsBracket.length === 0 ||
    isDoubleEliminationBracket(snapshot.playoffsBracket) ||
    (snapshot.phase === 'KICKOFF' && isKickoff12Bracket(snapshot.playoffsBracket));

  const needsMigration = !grassroots && (
    snapshot.version === 1 ||
    snapshot.version === 2 ||
    !isValidV3Snapshot(snapshot) ||
    savedTeamCount < 48 ||
    !activeBracketValid);

  if (needsMigration) {
    const nextYear =
      snapshot.phase === 'COMPLETED'
        ? snapshot.seasonYear + 1
        : snapshot.seasonYear || 2026;
    const kickoffBrackets = generateAllKickoffBrackets(mergedTeams);

    return {
      activeSlotId: snapshot.slotId,
      seasonYear: nextYear,
      phase: 'KICKOFF',
      userTeamId: resolvedUserTeamId,
      currentWeek: 1,
      teams: mergedTeams,
      kickoffBrackets,
      mastersSantiago: null,
      stage1Regular: [],
      stage1Playoffs: null,
      mastersLondon: null,
      stage2TeamsGroupOverrides: {},
      stage2Regular: [],
      stage2Playoffs: null,
      championsShanghai: null,
      regularSchedule: [],
      playoffsBracket: [],
      championTeamId: null,
      championshipHistory: existingHistory,
      migrationNotice:
        '检测到旧版赛季存档，已自动无缝升级至 VCT 2026 官方六阶段完整赛历（启点赛→圣地亚哥→Stage 1→伦敦→Stage 2→上海冠军赛）与 2026 年底最新转会阵容，历史冠军荣誉与俱乐部资产已保留。',
      clubFinance:
        snapshot.clubFinance ??
        buildInitialClubFinance(mergedTeams[resolvedUserTeamId]?.budget ?? 600000, nextYear),
      scrimQuota: buildScrimQuota(snapshot.scrimQuota),
      freeAgents:
        snapshot.freeAgents && snapshot.freeAgents.length > 0
          ? cloneFreeAgents(snapshot.freeAgents)
          : cloneFreeAgents(FREE_AGENTS_2026),
      customPlaybooks: snapshot.customPlaybooks ?? [],
      matchHeatmaps: snapshot.matchHeatmaps ?? {},
      clubhouse: normalizeClubhouseState(snapshot.clubhouse),
      lastSavedAt: snapshot.updatedAt,
    };
  }

  return {
    activeSlotId: snapshot.slotId,
    grassroots,
    seasonYear: snapshot.seasonYear,
    phase: snapshot.phase === 'LOBBY' ? 'KICKOFF' : snapshot.phase,
    userTeamId: resolvedUserTeamId,
    currentWeek: snapshot.currentWeek,
    teams: mergedTeams,
    kickoffBrackets: snapshot.kickoffBrackets ?? null,
    mastersSantiago: snapshot.mastersSantiago ?? null,
    stage1Regular: snapshot.stage1Regular ?? [],
    stage1Playoffs: snapshot.stage1Playoffs ?? null,
    mastersLondon: snapshot.mastersLondon ?? null,
    stage2TeamsGroupOverrides: snapshot.stage2TeamsGroupOverrides ?? {},
    stage2Regular: snapshot.stage2Regular ?? [],
    stage2Playoffs: snapshot.stage2Playoffs ?? null,
    championsShanghai: snapshot.championsShanghai ?? null,
    regularSchedule: snapshot.regularSchedule ?? [],
    playoffsBracket: snapshot.playoffsBracket ?? [],
    championTeamId: snapshot.championTeamId,
    championshipHistory: existingHistory,
    migrationNotice: null,
    clubFinance:
      snapshot.clubFinance ??
      buildInitialClubFinance(mergedTeams[resolvedUserTeamId]?.budget ?? 600000, snapshot.seasonYear),
    scrimQuota: buildScrimQuota(snapshot.scrimQuota),
    freeAgents:
      snapshot.freeAgents && snapshot.freeAgents.length > 0
        ? cloneFreeAgents(snapshot.freeAgents)
        : cloneFreeAgents(FREE_AGENTS_2026),
    customPlaybooks: snapshot.customPlaybooks ?? [],
    matchHeatmaps: snapshot.matchHeatmaps ?? {},
    clubhouse: normalizeClubhouseState(snapshot.clubhouse),
    lastSavedAt: snapshot.updatedAt,
  };
}

/** Resolve every 2024 fixture, including pending matches in pre-fix saves. */
export function matchPoolForCareer(state: CareerState, matchId: string): MatchPoolCheck {
  if (!state.historical) return { kind: 'preview' };
  const year = state.historical.year;
  const fixture = findMatchById(state, matchId);
  if (!fixture) return { kind: 'blocked', reason: 'invalid-snapshot' };
  if (state.historical.format==='cups-2027' || isSimulatedDynasty(state.historical)) return { kind: 'ready', maps: MAP_IDS };
  const pin = state.historicalMapPools[matchId];
  const bound = readHistoricalMatchPool(year, fixture, pin);
  if (bound.kind === 'ready') return {...bound, poolId: pin?.official?.id};
  // A checkpoint written before automatic pool binding already had its own BP.
  if (state.activeLiveMatch?.matchId === matchId) {
    const livePool = readHistoricalMatchPool(year, fixture, state.activeLiveMatch.historicalMapPool);
    return livePool.kind === 'ready' ? {...livePool, poolId: state.activeLiveMatch.historicalMapPool?.official?.id} : { kind: 'legacy-live' };
  }
  const source = captureHistoricalMatchPool(year, fixture);
  const official = readHistoricalMatchPool(year, fixture, source);
  return official.kind === 'ready' ? {...official, poolId: source.official?.id} : { kind: 'unverified' };
}

export function getScrimPlan(state: CareerState) {
  if (state.grassroots?.tier==='challengers') {
    const league=state.challengers?.regions[state.grassroots.region];
    const fixture=league?.fixtures.find(m=>m.status==='PENDING' &&
      (m.teamAId===state.userTeamId || m.teamBId===state.userTeamId));
    return prepareScrim(state,fixture,undefined,league);
  }
  // A bye still has a fixture and a pool, even before both teams are known.
  const fixture = getActiveStageMatches(state)
    .filter(m => m.status === 'PENDING' && (m.teamAId === state.userTeamId || m.teamBId === state.userTeamId))
    .sort((a, b) => a.round - b.round)[0];
  return prepareScrim(state, fixture, fixture && matchPoolForCareer(state, fixture.id));
}

/** 同一份核验用于首次进场和写断点，不能到读档才切换比赛版本。 */
export function broadcastPool(state: CareerState, matchId: string, isCareerMatch: boolean) {
  if (!isCareerMatch || !state.historical || state.historical.format==='cups-2027' || isSimulatedDynasty(state.historical) ||
      matchPoolForCareer(state, matchId).kind !== 'ready') return;
  const fixture = findMatchById(state, matchId);
  if (!fixture) return;
  const binding = captureHistoricalMatchPool(state.historical.year, fixture);
  return binding.official ? binding : undefined;
}

function replayMatchPreparation(state:CareerState,fixture:ScheduleMatch,draft:MatchPreparation) {
  const a = state.teams[fixture.teamAId??''], b=state.teams[fixture.teamBId??''];
  if (!a || !b || (state.userTeamId!==a.id && state.userTeamId!==b.id)) return;
  const academy=state.youthAcademy.reserves.map(r=>r.player);
  const teamA=seriesTeam(a,academy), teamB=seriesTeam(b,academy);
  const own=state.userTeamId===a.id?a:b;
  if (hasRotationDraft(draft) && registeredPlayers(own,academy).length>7) return;
  const pool=matchPoolForCareer(state,fixture.id);
  if (pool.kind==='blocked') return;
  const flag=!!fixture.upperBracketAdvantage;
  const initial=createInitialBPVetoState({teamA,teamB,bestOf:fixture.bestOf,
    userSide:state.userTeamId===teamA.id?'A':'B', mapPool:pool.kind==='ready'?pool.maps:undefined,
    upperBracketAdvantageTeamA:fixture.skirmish?false:fixture.bestOf===5?hasUpperFinalist(fixture,getActiveStageMatches(state)):flag,
    vetoFirstSide:fixture.skirmish?.winner});
  return restorePreparation(initial,liveMatchScope(state),fixture.id,
    preparationKey({...initial,upperBracketAdvantageTeamA:flag},state.phase,state.currentWeek),draft,flag);
}

function historicalMapResult(pool: MatchPoolCheck): ScheduleMatch['historicalMapPoolId'] {
  if (pool.kind === 'ready') return pool.poolId;
  return pool.kind === 'unverified' || pool.kind === 'legacy-live' ? null : undefined;
}

export function checkpointMatchesFixture(live: SerializedLiveMatchState, fixture: ScheduleMatch): boolean {
  return live.isCareerMatch && fixture.status === 'PENDING' && fixture.id === live.matchId &&
    fixture.teamAId === live.teamAId && fixture.teamBId === live.teamBId && fixture.bestOf === live.bestOf;
}

// A live career fixture stays PENDING in the bracket until its own review is
// confirmed. A simulator, manual scores or another broadcast cannot settle it.
function liveFixture(state: CareerState) {
  return state.activeLiveMatch?.isCareerMatch ? state.activeLiveMatch : null;
}

function sameResults(saved: MapScoreRecord[], submitted: MapScoreRecord[]) {
  return saved.length === submitted.length && saved.every((m, i) => {
    const n = submitted[i];
    return n && m.mapId === n.mapId && m.winnerId === n.winnerId &&
      m.teamAScore === n.teamAScore && m.teamBScore === n.teamBScore;
  });
}

function canReplaceLive(current: SerializedLiveMatchState | null, next: SerializedLiveMatchState) {
  if (!current?.isCareerMatch) return true;
  return next.isCareerMatch && current.matchId === next.matchId && equalRotationDrafts(current.mapDrafts,next.mapDrafts) &&
    (!current.awaitingConfirmation ||
      (next.awaitingConfirmation && sameResults(current.mapScoreRecords, next.mapScoreRecords)));
}

export function checkpointFitsMatch(state: CareerState, live: SerializedLiveMatchState): boolean {
  if (live.version !== 1 || typeof live.matchId !== 'string' || typeof live.isCareerMatch !== 'boolean' ||
      !Number.isFinite(Date.parse(live.updatedAt)) || !live.teamAId || !live.teamBId ||
      live.teamA?.id !== live.teamAId || live.teamB?.id !== live.teamBId ||
      (live.controlledSide !== 'A' && live.controlledSide !== 'B') ||
      (live.bestOf !== 3 && live.bestOf !== 5) || live.bo3?.seriesId !== live.matchId || live.bo3.bestOf !== live.bestOf) return false;

  if (live.isCareerMatch) {
    if (!state.activeSlotId || !getActiveStageMatches(state).some(match => checkpointMatchesFixture(live, match))) return false;
  } else if (state.historical || !live.matchId.startsWith(`exhibition-${live.teamAId}-${live.teamBId}-`)) {
    return false;
  }

  const order = live.bo3.mapOrder;
  const currentMap = live.bo3.currentMapIndex;
  if (!Array.isArray(order) || order.length !== live.bestOf || new Set(order).size !== order.length ||
      !order.every(isPlayableMapId) || !Number.isInteger(currentMap) || currentMap < 0 || currentMap >= order.length ||
      (!live.awaitingConfirmation && !hasTacticalLayout(order[currentMap]!))) return false;
  if (live.awaitingConfirmation) {
    const scores = live.mapScoreRecords;
    if (!live.isCareerMatch || live.pendingTimeoutTeam || live.pendingAdvanceAfterRoundEnd ||
        !Array.isArray(scores) || scores.length !== currentMap + 1) return false;
    let a = 0, b = 0;
    const required = Math.ceil(live.bestOf / 2);
    for (const score of scores) {
      if (!score || a === required || b === required || !Number.isInteger(score.teamAScore) ||
          !Number.isInteger(score.teamBScore) || Math.min(score.teamAScore, score.teamBScore) < 0 ||
          score.teamAScore === score.teamBScore) return false;
      const aWon = score.teamAScore > score.teamBScore;
      if (score.winnerId !== (aWon ? live.teamAId : live.teamBId)) return false;
      if (aWon) a++; else b++;
    }
    if (a !== live.bo3.teamAMapsWon || b !== live.bo3.teamBMapsWon || Math.max(a,b) !== required) return false;
  }
  const pool = matchPoolForCareer(state, live.matchId);
  if (pool.kind === 'unverified' || !fitsStrictMapOrder(pool, order, live.bestOf, true)) return false;
  if ((live.mapDrafts && (!Array.isArray(live.mapDrafts) || live.mapDrafts.length!==order.length ||
       !live.mapDrafts.every((draft,i)=>draft?.mapId===order[i]))) ||
      ![live.mapScoreRecords,live.bo3.mapScores].every(scores=>Array.isArray(scores) &&
        scores.length<=order.length && scores.every((score,i)=>score?.mapId===order[i]))) return false;
  if (!live.mapDrafts?.some(d=>d.teamALineup!==undefined || d.teamBLineup!==undefined)) return validCheckpointRotations(live);
  const a=state.teams[live.teamAId], b=state.teams[live.teamBId];
  if (!a || !b || !live.isCareerMatch || (live.controlledSide==='A'?a.id:b.id)!==state.userTeamId || !Array.isArray(live.players)) return false;
  const bench=state.youthAcademy.reserves.map(r=>r.player);
  if (registeredPlayers(live.controlledSide==='A'?a:b,bench).length>7) return false;
  return validCheckpointRotations(live,{a:seriesTeam(a,bench),b:seriesTeam(b,bench)});
}

export function liveMatchScope(state: Pick<CareerState, 'activeSlotId' | 'careerId' | 'seasonYear'>): string {
  return state.activeSlotId ? JSON.stringify([state.activeSlotId, state.careerId, state.seasonYear]) : 'preview';
}

function activeMatchKey(state: CareerState): string {
  return state.historical && state.activeSlotId
    ? `vct_history_v4_live_${state.activeSlotId}` : 'vct2026_active_live_match_v1';
}

function readCheckpoint(state: CareerState, live: SerializedLiveMatchState | null | undefined, allowLegacy = false) {
  const scope = liveMatchScope(state);
  if (!live || (live.scope !== scope && !(allowLegacy && live.scope === undefined)) ||
      !checkpointFitsMatch({ ...state, activeLiveMatch: live }, live)) return null;
  return canonicalSavedAgents(live.scope === scope ? live : { ...live, scope });
}

function removeStoredCheckpoint(state: CareerState, matchId?: string) {
  try {
    const key = activeMatchKey(state);
    const raw = globalThis.localStorage?.getItem(key);
    const stored = raw ? JSON.parse(raw) as SerializedLiveMatchState : null;
    if (stored?.scope === liveMatchScope(state) && (!matchId || stored.matchId === matchId)) {
      globalThis.localStorage.removeItem(key);
    }
  } catch {
    // The career archive is independent of the local checkpoint.
  }
}

function hasRecordedSeoulField(champions: ChampionsTournamentState, teams: Record<string, Team>): boolean {
  const recorded = createChampionsSeoul2024State(teams);
  return recorded !== null
    && champions.qualifiers.length === recorded.qualifiers.length
    && champions.qualifiers.every((q, i) => q.teamId === recorded.qualifiers[i]?.teamId)
    && GSL_GROUPS.every((group) => {
      const saved = champions.gslGroups?.[group];
      const expected = recorded.gslGroups[group];
      return saved?.length === expected.length && expected.every((id, i) => id === saved[i]);
    });
}

export function restoreHistorical(snapshot: CareerSaveSnapshot): CareerState | null {
  const history = snapshot.historical;
  const offseason = history?.dynasty?.offseason === true;
  // Older dynasty saves used STAGE_1_REGULAR as an offseason placeholder.
  const validPhase = offseason
    ? snapshot.phase === 'OFFSEASON' || snapshot.phase === 'STAGE_1_REGULAR'
    : snapshot.phase !== 'OFFSEASON';
  if (!history || snapshot.version !== 4 || snapshot.seasonYear !== history.year
    || parseHistoricalYear(snapshot.slotId) !== dynastyOpeningYear(history) || !REGION_IDS.includes(history.region)
    || dynastyOpeningYear(history) > history.year || !validPhase
    || !history.editionVersion || (history.year > 2027 && !isSimulatedDynasty(history))
    || (history.editionVersion === SIMULATED_DYNASTY && (!isSimulatedDynasty(history) || !history.dynasty))
    || !snapshot.userTeamId || snapshot.teams[snapshot.userTeamId]?.region !== history.region
    || !Object.keys(snapshot.teams).every((teamId) => parseHistoricalYear(teamId) === history.year)
    ) return null;
  if (snapshot.historicalMapPools !== undefined && (!snapshot.historicalMapPools || typeof snapshot.historicalMapPools !== 'object' || Array.isArray(snapshot.historicalMapPools))) return null;
  if (isCircuit2024(history)) {
    if(!['KICKOFF','MASTERS_SANTIAGO','STAGE_1_REGULAR','STAGE_1_PLAYOFFS','MASTERS_LONDON','STAGE_2_REGULAR','STAGE_2_PLAYOFFS','CHAMPIONS_SHANGHAI','COMPLETED'].includes(snapshot.phase)) return null;
    const first=snapshot.stage1Regular??[], second=snapshot.stage2Regular??[];
    const ch=snapshot.championsShanghai??null;
    const restored:CareerState={
      ...createInitialState(),historicalMapPools:snapshot.historicalMapPools ?? {},historical:history,activeSlotId:snapshot.slotId,seasonYear:history.year,userTeamId:snapshot.userTeamId,
      phase:snapshot.phase,currentWeek:snapshot.currentWeek,teams:snapshot.teams,kickoffBrackets:snapshot.kickoffBrackets??null,
      stage1Regular:first,stage2Regular:second,stage1Playoffs:snapshot.stage1Playoffs??null,stage2Playoffs:snapshot.stage2Playoffs??null,
      mastersSantiago:snapshot.mastersSantiago??null,mastersLondon:snapshot.mastersLondon??null,
      stage2TeamsGroupOverrides:snapshot.stage2TeamsGroupOverrides??{},regularSchedule:snapshot.regularSchedule??[],playoffsBracket:snapshot.playoffsBracket??[],
      championsShanghai:ch,championTeamId:snapshot.championTeamId??null,championshipHistory:snapshot.championshipHistory??[],
      clubFinance:restoreHistoricalFinance(snapshot.clubFinance,dynastyOpeningYear(history)),scrimQuota:buildScrimQuota(snapshot.scrimQuota),
      customPlaybooks:snapshot.customPlaybooks??[],matchHeatmaps:snapshot.matchHeatmaps??{},clubhouse:normalizeClubhouseState(snapshot.clubhouse),
      lastSavedAt:snapshot.updatedAt,
    };
    const live=getActiveStageMatches(restored);
    const active=snapshot.phase==='COMPLETED' ? ch?.gslMatches??[] : live;
    const qualifies=ch?.qualifiers??[];
    const end=snapshot.phase==='COMPLETED'||snapshot.phase==='CHAMPIONS_SHANGHAI';
    if(first.length!==120 || second.length!==100 || !active.length || !restored.kickoffBrackets
      || new Set(active.map(m=>m.id)).size!==active.length
      || [...first,...second,...active].some(m=>parseHistoricalYear(m.id)!==2024 || [m.teamAId,m.teamBId,m.winnerId].some(x=>x!=null&&!snapshot.teams[x]))
      || (end && (!ch || qualifies.length !== 16 || new Set(qualifies.map(q=>q.teamId)).size !== 16
        || REGION_IDS.some(r=>qualifies.filter(q=>q.region===r).length!==4)
        || (!ch.circuit2024 && !hasRecordedSeoulField(ch, snapshot.teams))))
      || (snapshot.phase==='COMPLETED')!==Boolean(ch?.championTeamId)) return null;
    return restored;
  }
  if(!['KICKOFF','MASTERS_SANTIAGO','STAGE_1_REGULAR','STAGE_1_PLAYOFFS','MASTERS_LONDON','STAGE_2_REGULAR','STAGE_2_PLAYOFFS','CHAMPIONS_SHANGHAI','COMPLETED','OFFSEASON'].includes(snapshot.phase)) return null;
  const stage1 = snapshot.stage1Regular ?? [], stage2 = snapshot.stage2Regular ?? [];
  const inChampions = snapshot.phase === 'CHAMPIONS_SHANGHAI' || snapshot.phase === 'COMPLETED';
  const ch = inChampions ? snapshot.championsShanghai ?? null : null;
  const inKickoff = snapshot.phase === 'KICKOFF';
  const inMasters = snapshot.phase === 'MASTERS_SANTIAGO' || snapshot.phase === 'MASTERS_LONDON';
  const first = offseason || inKickoff || inMasters || snapshot.phase === 'STAGE_1_REGULAR' || snapshot.phase === 'STAGE_1_PLAYOFFS';
  const current = first ? stage1 : stage2;
  const kickoffBrackets = snapshot.kickoffBrackets ?? null;
  const stage1Playoffs = snapshot.stage1Playoffs ?? null;
  const stage2Playoffs = snapshot.stage2Playoffs ?? null;
  const mastersSantiago = snapshot.mastersSantiago ?? null;
  const mastersLondon = snapshot.mastersLondon ?? null;
  const playoffMatches = [
    ...[kickoffBrackets, stage1Playoffs, stage2Playoffs].flatMap((brackets) => brackets ? Object.values(brackets).flat() : []),
    ...[mastersSantiago, mastersLondon].flatMap((master) => master ? [...master.swissMatches, ...master.playoffMatches] : []),
  ];
  if ((!current.length && history.format!=='cups-2027') || [...stage1,...stage2].some((m) =>
    parseHistoricalYear(m.id) !== history.year || !m.teamAId || !m.teamBId ||
    !snapshot.teams[m.teamAId] || !snapshot.teams[m.teamBId])) return null;
  if (playoffMatches.some((m) => parseHistoricalYear(m.id) !== history.year ||
    [m.teamAId, m.teamBId, m.winnerId].some((id) => id != null && !snapshot.teams[id]))
    || new Set(playoffMatches.map((m) => m.id)).size !== playoffMatches.length) return null;
  const champsMatches = ch ? [...ch.gslMatches, ...ch.playoffMatches] : [];
  const qualifiedIds = new Set(ch?.qualifiers.map((q) => q.teamId));
  const groupIds = ch ? GSL_GROUPS.flatMap((g) => ch.gslGroups[g] ?? []) : [];
  if (inChampions && (!ch || ch.gslMatches.length !== 20
    || (ch.playoffMatches.length !== 0 && ch.playoffMatches.length !== 14)
    || (history.year === 2024 && !ch.circuit2024 ? !hasRecordedSeoulField(ch, snapshot.teams) : ch.historicalYear !== history.year)
    || ch.qualifiers.length !== 16 || qualifiedIds.size !== 16
    || new Set(groupIds).size !== 16 || groupIds.some((id) => !qualifiedIds.has(id))
    || GSL_GROUPS.some((g) => ch.gslGroups[g]?.length !== 4 || new Set(ch.gslGroups[g].map((id) => snapshot.teams[id]?.region)).size !== 4)
    || champsMatches.some((m)=>parseHistoricalYear(m.id)!==history.year ||
      [m.teamAId,m.teamBId,m.winnerId].some((id)=>id!=null && (!snapshot.teams[id] || !qualifiedIds.has(id))))
    || new Set(champsMatches.map((m)=>m.id)).size!==champsMatches.length
    || (snapshot.phase === 'COMPLETED') !== Boolean(ch.championTeamId))) return null;
  const restored: CareerState = {
    ...createInitialState(),
    historicalMapPools:snapshot.historicalMapPools ?? {}, historical:history, activeSlotId:snapshot.slotId, seasonYear:history.year,
    phase:snapshot.phase, userTeamId:snapshot.userTeamId, currentWeek:snapshot.currentWeek,
    teams:snapshot.teams, stage1Regular:stage1, stage2Regular:stage2,
    kickoffBrackets, mastersSantiago, stage1Playoffs, mastersLondon, stage2Playoffs,
    regularSchedule:inKickoff || snapshot.phase === 'MASTERS_SANTIAGO' ? [] : current,
    stage2TeamsGroupOverrides:snapshot.stage2TeamsGroupOverrides ?? {},
    clubFinance:restoreHistoricalFinance(snapshot.clubFinance,dynastyOpeningYear(history)), scrimQuota:buildScrimQuota(snapshot.scrimQuota),
    freeAgents:[], customPlaybooks:snapshot.customPlaybooks ?? [], matchHeatmaps:snapshot.matchHeatmaps ?? {},
    championsShanghai:ch, playoffsBracket:ch?.playoffMatches ?? snapshot.playoffsBracket ?? [], championTeamId:ch?.championTeamId ?? null,
    championshipHistory: snapshot.championshipHistory ?? [],
    clubhouse:normalizeClubhouseState(snapshot.clubhouse), lastSavedAt:snapshot.updatedAt,
  };
  const playoffPhase = first ? 'STAGE_1_PLAYOFFS' : 'STAGE_2_PLAYOFFS';
  if (history.format!=='cups-2027' && !inChampions && !inKickoff && !inMasters && !history.dynasty?.offseason && current.every((m) => m.status === 'COMPLETED')) {
    const brackets = (first ? stage1Playoffs : stage2Playoffs) ?? buildRegionalPlayoffs(restored, playoffPhase, current);
    if (first) restored.stage1Playoffs = brackets;
    else restored.stage2Playoffs = brackets;
    restored.playoffsBracket = brackets[history.region];
    restored.phase = playoffPhase;
  }
  const liveMatches = getActiveStageMatches(restored);
  if (!inChampions && !history.dynasty?.offseason && !liveMatches.length) return null;
  return restored;
}

// Save/playbook identifiers are metadata, never seeds. HTTP origins may lack randomUUID.
let recordSequence = 0;
function newRecordId() {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${++recordSequence}`;
}

export const useCareerStore = create<CareerStore>((commit, get) => {
  const reconcileAcademyLeague = (state: CareerState, patch: Partial<CareerStore>) => {
    const updated = { ...state, ...patch };
    if (!('activeChallengersMatch' in patch) && (updated.activeSlotId !== state.activeSlotId ||
        updated.careerId !== state.careerId || updated.seasonYear !== state.seasonYear)) {
      patch = { ...patch, activeChallengersMatch: undefined };
    }
    if (updated.challengers && ('challengers' in patch || 'teams' in patch || 'youthAcademy' in patch || 'userTeamId' in patch)) {
      const league = initializeAcademyChallengers(updated);
      if (league && league!==updated.challengers) patch={...patch,challengers:league};
    }
    if (!updated.activeSlotId) return patch;
    if (patch.teams||patch.challengers||patch.freeAgents||patch.youthAcademy||patch.coachOffice) {
      const next={...updated,...patch};
      const previous=state.activeSlotId===next.activeSlotId&&state.careerId===next.careerId ? state : {};
      const regenIds=rememberRegenIds(previous,next);
      if(regenIds!==next.regenIds)patch={...patch,regenIds};
    }
    return patch;
  };
  // Reconcile every lineup write (including sales or a demotion) before subscribers or autosave.
  // Never mutate a source roster, a save on disk, or a frozen live-match snapshot.
  const set = (patch: Partial<CareerStore> | ((s: CareerStore) => Partial<CareerStore>)) => commit(state => {
    const proposed = typeof patch === 'function' ? patch(state) : patch;
    const update = state.activeSlotId && !('activeSlotId' in proposed)
      ? {...proposed,...cancelledRenewals(state,proposed)} : proposed;
    const enteringCrisis = update.clubFinance && isFinanceCrisis(update.clubFinance.balance) &&
      ('activeSlotId' in update || !isFinanceCrisis(state.clubFinance.balance));
    let raw = enteringCrisis ? {...update,...ensureCrisisFreeAgents({...state,...update})} : update;
    if (!('activeSlotId' in raw) && raw.phase && raw.phase!==state.phase && state.activeSlotId) {
      const advancing = {...state,...raw};
      const teams = settleAiPeriod(state,advancing);
      raw = {...raw,teams,...(raw.phase==='COMPLETED' ? expireSeasonContracts({...advancing,teams},'final-whistle') : {})};
    }
    if (state.activeSlotId && raw.challengers && !('activeSlotId' in raw))
      raw = {...raw,...grassrootsRequests(state,raw)};
    if(state.activeSlotId && !('activeSlotId' in raw) && raw.clubFinance && raw.clubFinance!==state.clubFinance)
      raw={...raw,clubFinance:withReceiptBalances(state.clubFinance,raw.clubFinance)};
    const stories = state.activeSlotId && !('activeSlotId' in raw)
      ? [...transferNewsEvents(state, raw), ...sponsorNewsEvents(state, raw), ...hallNewsEvents(state, raw), ...departureNewsEvents(state,raw)] : [];
    const next = stories.length ? { ...raw, leagueNews: addLeagueNews(raw.leagueNews ?? state.leagueNews, ...stories) } : raw;
    const phaseChanged = next.phase !== undefined && next.phase !== state.phase;
    if ((!next.teams || next.teams === state.teams) && !phaseChanged) {
      if (next.youthAcademy && next.youthAcademy !== state.youthAcademy)
        return reconcileAcademyLeague(state,{ ...next,transferMarket:dateContracts({...state,...next},state) });
      return reconcileAcademyLeague(state,next);
    }
    const id = 'userTeamId' in next ? next.userTeamId : state.userTeamId;
    if (!id || next.activeSlotId === null) return reconcileAcademyLeague(state,{ ...next, iglNotice: undefined });
    const sameSave = !('activeSlotId' in next);
    const year = next.seasonYear ?? state.seasonYear;
    const teams = {...(next.teams ?? state.teams)};
    let iglNotice = sameSave ? state.iglNotice : undefined;
    let names:Set<string>|undefined;
    for (const [key, team] of Object.entries(teams)) {
      const previous = sameSave ? state.teams[key] : undefined;
      const lineup = sameSave && key !== id && (phaseChanged || team.roster !== previous?.roster || team.reserves !== previous?.reserves)
        ? optimizeAiLineup(team) : team;
      const priorId = lineup.designatedIglId ?? previous?.designatedIglId;
      const pinned = pinTeamIgl(priorId && !lineup.designatedIglId ? { ...lineup, designatedIglId: priorId } : lineup);
      const bonded = reconcileCohesion(previous, pinned);
      const staffed=bonded.headCoach===undefined ? {...bonded,headCoach:defaultHeadCoach(bonded,year,names??=careerRegenIds(sameSave?{...state,...next,teams}:{...next,teams}))} : bonded;
      teams[key] = key===id ? staffed : withAiClub(staffed,year);
      if (key === id && priorId && priorId !== pinned.designatedIglId) {
        const prior = previous?.roster.find(p => p.id === priorId);
        iglNotice = (prior?.handle ?? '原指挥') + ' 已离开首发，' +
          (getTeamIgl(pinned)?.handle ?? '新队员') + ' 顺位接任指挥。可在「我队阵容」重新指定。';
      }
    }
    const transferMarket = dateContracts({...state,...next,teams},sameSave ? state : undefined);
    return reconcileAcademyLeague(state,{ iglNotice, ...next, teams, transferMarket });
  });

  const pendingHistory = new Map<string, CareerSaveSnapshot>();
  let historyFlushQueued = false;
  let automaticBatchDepth = 0;
  const persistAutoSave = (snapshot: CareerSaveSnapshot) => {
    void saveCareerSnapshot(snapshot, true)
      .then(async (backend) => {
        const slots = await listCareerSaveSlots();
        set({
          ...(get().activeSlotId === snapshot.slotId && get().careerId === snapshot.careerId && get().seasonYear === snapshot.seasonYear
            ? {lastSavedAt:snapshot.updatedAt, storageBackend:backend} : {}),
          saveSlots: slots,
        });
      })
      .catch(() => {
        // Non-blocking background persistence
      });
  };
  const flushAutoSaves = () => {
    const queued = [...pendingHistory.values()];
    pendingHistory.clear();
    queued.forEach(persistAutoSave);
  };
  const withAutosaveBatch = <T>(simulate: () => T): T => {
    automaticBatchDepth++;
    try {
      return simulate();
    } finally {
      // One write for a completed simulation batch, without delaying a classic
      // new slot, a single fixture or a scrim beyond the action's return.
      if (--automaticBatchDepth === 0) flushAutoSaves();
    }
  };
  function runCoachDuties() {
    const s=get(),team=s.userTeamId?s.teams[s.userTeamId]:undefined;
    if(!staffEligible(s,team)||!team||!coachFor(team)||s.phase==='LOBBY'||s.phase==='COMPLETED')return;
    let draft=s;
    let office=s.coachOffice;
    if(managedByCoach(s,'academy')){
      const prospects=secondTeamCandidates(s.youthAcademy,team,s.seasonYear)
        .filter(p=>!s.youthAcademy.secondTeam?.[playerKey(p)]?.active&&!s.youthAcademy.listed.includes(p.id))
        .sort((a,b)=>(b.development?.potential??b.rating)-(a.development?.potential??a.rating)||a.id.localeCompare(b.id)).slice(0,5);
      for(const p of prospects){
        const plan=manageAcademy(draft,{kind:'secondTeam',id:p.id});
        if(plan.patch)draft={...draft,...plan.patch};
      }
      if(draft.youthAcademy!==s.youthAcademy)office=officeLog(office,'青训：已为合资格新人安排二队历练。');
    }
    const trainingKey=[s.seasonYear,s.phase,s.currentWeek,team.id].join(':');
    if(managedByCoach(s,'training')&&office.lastTraining!==trainingKey){
      const plan=getScrimPlan(draft);
      if(!('reason' in plan)){
        const map=[...plan.maps].filter(id=>(plan.team.mapMastery[id]??100)<100)
          .sort((a,b)=>(plan.team.mapMastery[a]??100)-(plan.team.mapMastery[b]??100)||a.localeCompare(b))[0];
        const partner=plan.partners.find(p=>p.id!==plan.opponent?.id)??plan.partners[0];
        const game=map&&partner&&simulateMapTraining(draft,plan,{teamId:team.id,token:plan.token,partnerId:partner.id,mapIds:[map],start:'attack'});
        if(game){
          const coached=cohesionAfterPractice(customAcademyAfterPractice(practiceTactics(game.team,s.seasonYear,game.records.length,'attack'),s.seasonYear,game.records),
            coachSkill(team,'locker')>=83?2:1);
          const quota=draft.scrimQuota;
          draft={...draft,teams:{...draft.teams,[team.id]:coached},
            scrimQuota:{...quota,remainingThisWeek:quota.remainingThisWeek-1,history:[...quota.history,...game.records]}};
          office=officeLog({...office,lastTraining:trainingKey},'赛训：已完成薄弱地图 '+MAPS_BY_ID[map].nameZh+' 的专项训练。');
        }
      }
    }
    if(draft!==s||office!==s.coachOffice)set({
      ...(draft.youthAcademy!==s.youthAcademy?{youthAcademy:draft.youthAcademy}:{}),
      ...(draft.teams!==s.teams?{teams:draft.teams}:{}),
      ...(draft.scrimQuota!==s.scrimQuota?{scrimQuota:draft.scrimQuota}:{}),coachOffice:office,
    });
  }
  const triggerAutoSave = () => {
    runCoachDuties();
    const state=get();
    const home=state.grassroots?.tier==='challengers'&&state.teams[state.grassroots.teamId];
    if(home&&home.tacticalGrowth&&state.challengers&&!state.activeChallengersMatch&&state.challengers.regions[home.region].entries[home.id]?.team.tacticalGrowth!==home.tacticalGrowth){
      set({challengers:putChallengersEntry(state.challengers,grassrootsEntry(home))});
    }
    if(state.coachOffice.decisions?.auto&&!state.activeLiveMatch&&!state.preparation&&!state.activeChallengersMatch){
      for(let i=0;i<2;i++){
        const patch=decide(get(),'team',true);
        if(!patch)break;
        set(patch);
      }
    }
    const snapshot = createSnapshotFromState(get());
    if (!snapshot) return;
    if (!snapshot.historical && !automaticBatchDepth) { persistAutoSave(snapshot); return; }
    pendingHistory.set(snapshot.slotId, snapshot);
    if (!automaticBatchDepth && !historyFlushQueued) {
      historyFlushQueued = true;
      queueMicrotask(() => { historyFlushQueued = false; flushAutoSaves(); });
    }
  };
  const closeWindow = (s:CareerState):Partial<CareerState> => {
    const window=transferWindow(s);
    if(!window.open) return {};
    // No optional reshuffle before the opening Kickoff. Mandatory vacancy fill
    // still happens, and already-prepared 020 fixtures keep their lineups.
    const choices=!s.preparation&&!s.activeLiveMatch&&(s.phase!=='KICKOFF'||window.offseason)
      && !(s.phase==='COMPLETED'&&s.historical);
    const ai=choices?runLeagueWindow(s,window.key):{};
    const bookAtWindow=ai.transferMarket??{...s.transferMarket,window:(s.transferMarket.window??0)+1};
    const available={...s,...ai,transferMarket:bookAtWindow};
    const custom=!choices?{}:settleCustomMarket(available);
    const updated={...available,...custom};
    const fill=completeAiRosters(updated);
    const book=fill.transferMarket??updated.transferMarket;
    return {...ai,...custom,...fill,
      transferMarket:{...book,closedWindow:window.key,talk:null,inbox:[]}};
  };

  function maintainCoreAfterRound(before:CareerState){
    const current=get();
    if(!current.scrimQuota.coreCare?.auto||before.scrimQuota===current.scrimQuota)return;
    const patch=autoCorePractice(current,getScrimPlan(current));
    if(patch.scrimQuota)set(patch);
  }

  // These arrays belong to the current season. A completed GF is an existing
  // title even if the save predates tacticalGrowth. Read only the pre-match
  // schedules: the new GF is not a prior title, and seed finishes aren't titles.
  const priorTacticalTitle = (state:CareerState,id:string) => {
    const region=state.teams[id]?.region;
    const won=(matches:ScheduleMatch[]|undefined)=>matches?.some(m=>m.status==='COMPLETED'&&m.bracketSlot==='GF'&&m.winnerId===id);
    if(won(state.championsShanghai?.playoffMatches))return 1.25;
    if(won(state.mastersSantiago?.playoffMatches)||won(state.mastersLondon?.playoffMatches))return .75;
    return region&&(won(state.kickoffBrackets?.[region])||won(state.stage1Playoffs?.[region])||won(state.stage2Playoffs?.[region]))?.35:0;
  };

  const finishSeries = (state: CareerState, match: ScheduleMatch, next: Partial<CareerState>) => {
    const teams = { ...cohesionAfterSeries(masteryAfterSeries(next.teams ?? state.teams, match,state.careerDifficulty), match) };
    const completed = { ...state, ...next, teams };
    for(const id of [match.teamAId,match.teamBId]){
      if(!id||!teams[id])continue;
      const prize=matchPrize(completed,match,id)??matchPrize(state,match,id);
      const title=prize?.kind==='championsTitle'?1.25:prize?.kind==='mastersTitle'?.75:prize?.kind==='regionalTitle'||(match.stage==='KICKOFF'&&match.bracketSlot==='GF'&&match.winnerId===id)?.35:0;
      teams[id]=officialTactics(teams[id]!,state.seasonYear,match,id!==state.userTeamId,title,title?priorTacticalTitle(state,id):0);
    }
    const honors = settleMatchHonors(state,completed,match,true);
    const report = completed.matchReports[reportKey(state.seasonYear, match.id)];
    const training = academyAfterSeries(completed, report, state.seasonYear);
    const grown = customAcademyAfterSeries(training.teams ?? teams, report);
    const developed = { ...completed, ...training, teams: grown };
    const study=studyAfterOfficialSeries(developed,match);
    const trained={...developed,...study};
    const recorded = { ...next, ...honors, ...training, teams: grown, ...study, ...advanceTransfers(trained, match) };
    const settled = { ...recorded, ...afterSeriesRequests({...state,...recorded},match) };
    const preLocker = { ...state, ...settled };
    const lockerPatch = settleLockerAfterSeries(preLocker, match);
    const updated = lockerPatch ? { ...preLocker, ...lockerPatch } : preLocker;
    const leagueNews = addLeagueNews(state.leagueNews, ...resultNewsEvents(state, { ...settled, ...(lockerPatch ?? {}) }, match, report, getActiveStageMatches(state)));
    const clubFinance=settleClubFinance(state,updated,match);
    const owner=state.userTeamId, room=updated.clubhouse.lastReport;
    if(report && owner && room?.matchId===match.id && room.teamId===owner && room!==state.clubhouse.lastReport){
      const points=(s:CareerState)=>computeChampionshipPointsBoard(championshipPointsInput(s),state.teams[owner]?.region)
        .find(row=>row.teamId===owner)?.totalPoints;
      const before=points(state), after=points(updated);
      // 本场新建的战报尚未提交。只记实际到账及赛后（含周回归）的个人变化。
      report.settlement={
        prize:clubFinance.ledger.slice(state.clubFinance.ledger.length)
          .reduce((n,r)=>n+(r.matchId===match.id&&r.category==='PRIZE'?r.amount:0),0),
        points:before===undefined||after===undefined?undefined:after-before,
        morale:room.changes.flatMap(c=>{
          const current=updated.clubhouse.players[c.playerId];
          return current?[[c.handle,Math.round((current.morale-c.moraleBefore)*10)/10] as [string,number]]:[];
        }),
      };
    }
    set({...settled,...(lockerPatch ?? {}),teams:payAiFixture(updated,match),leagueNews,clubFinance,...(transferWindow(state).key!==transferWindow(updated).key &&
      updated.phase!=='COMPLETED' && transferWindow(updated).open ? {transferMarket:openWindowOffers(updated)} : {})});
    maintainCoreAfterRound(state);
  };
  const hydrateCheckpoint = (legacyHistoricalSlot = false) => {
    const state = get();
    let checkpoint = readCheckpoint(state, state.activeLiveMatch);
    const lastCheckpointAt = checkpoint?.updatedAt ?? state.lastSavedAt;
    try {
      const key = activeMatchKey(state);
      const raw = globalThis.localStorage?.getItem(key);
      const stored = raw ? JSON.parse(raw) as SerializedLiveMatchState : null;
      // Old historical sidecars carry their slot in the key and their year in the fixture ID.
      const legacy = (stored?.isCareerMatch === false && !state.activeSlotId) ||
        (legacyHistoricalSlot && stored?.isCareerMatch === true && parseHistoricalYear(stored.matchId) === state.seasonYear);
      const candidate = readCheckpoint(state, stored, legacy);
      if (candidate && canReplaceLive(checkpoint, candidate) &&
          (!lastCheckpointAt || Date.parse(candidate.updatedAt) > Date.parse(lastCheckpointAt))) {
        checkpoint = candidate;
        if (stored?.scope === undefined) globalThis.localStorage.setItem(key, JSON.stringify(candidate));
      }
    } catch {
      // An unreadable sidecar does not invalidate a checkpoint in the career archive.
    }
    if (checkpoint !== state.activeLiveMatch) set({ activeLiveMatch: checkpoint });
    return checkpoint;
  };

  const libraryFor = (scope: EditorScope) => {
    if (scope === 'global') return get().globalPlayerPatches;
    if (scope !== 'slot' || !get().activeSlotId) throw new Error('请先打开要修改的存档。');
    return get().playerPatches;
  };

  const updateLibrary = async (
    scope: EditorScope,
    change: (patches: PlayerPatches, slot?: CareerState) => PlayerPatches,
  ) => {
    const current = libraryFor(scope);
    if (scope === 'global') {
      const next = change(current);
      writeGlobalLibrary(next);
      set({ globalPlayerPatches: next });
      return;
    }
    const state = get();
    if (state.preparation || state.activeLiveMatch || hydrateCheckpoint()) {
      throw new Error('对局已进入备战或比赛，请先完成本场再修改当前存档。');
    }
    const next = change(current, state); // Validate the entire patch before projecting even one player.
    pendingHistory.delete(state.activeSlotId!);
    set(applyLibrary(baseRoster(state, next), next));
    const backend = await get().saveCurrentCareer();
    if (backend === 'memory' && typeof window !== 'undefined') {
      throw new Error('浏览器存储不可用，当前修改仅在内存生效，请先导出补丁。');
    }
  };

  const blockedByTier2 = (state:CareerState) => state.activeChallengersMatch;
  const moveTier2World = (s:CareerState) => {
    const circuit=s.challengers;
    const home=s.grassroots?.tier==='challengers' && s.teams[s.grassroots.teamId];
    return circuit && home ? putChallengersEntry(circuit,grassrootsEntry(home)) : circuit;
  };
  const grassrootsFive = (s:CareerState,circuit?:ChallengersState) => {
    const g=s.grassroots;
    if (g?.tier!=='challengers') return true;
    const home=s.teams[g.teamId];
    return playableFive(home)&&circuit?.regions[g.region].entries[g.teamId]?.team===home;
  };
  const commitTier2 = (s:CareerState,next:ChallengersState|undefined,original:ChallengersState|undefined,message:string):TransferResult=>{
    if (!next||next===original) return {ok:false,message:'所选次级赛程尚未就绪，或本轮已结算。'};
    set({...awardAcademyChallengers(s,next),...afterChallengersResult(s,next)});
    maintainCoreAfterRound(s);
    triggerAutoSave();
    return {ok:true,message};
  };
  const commitRenewal = async (perform:(s:CareerState)=>ReturnType<typeof signRenewal>):Promise<TransferResult> => {
    const state=get();
    if (state.activeLiveMatch || state.preparation || state.activeChallengersMatch || hydrateCheckpoint())
      return {ok:false,message:'本场备战或实况已开始，赛后可谈续约。'};
    const {ok,message,patch}=perform(state);
    if (!patch) return {ok,message};
    set(patch);
    try {
      const backend=await get().saveCurrentCareer();
      if (backend && (backend!=='memory'||typeof window==='undefined')) return {ok,message};
    } catch { /* Mutation remains valid in the current session; do not claim it is saved. */ }
    return {ok,message:message+' 目前仅保存在此页面，请勿刷新，先重试保存。'};
  };

  const finishGrassrootsYear = (s:CareerState, target:'lower'|'promotion'|'relegation',reason=''):TransferResult => {
    const g=s.grassroots, user=s.userTeamId;
    if (!g||!user||s.seasonYear>=9999 || s.activeLiveMatch || s.preparation || blockedByTier2(s)||hydrateCheckpoint())
      return {ok:false,message:'当前不能结算下一赛季，请先结束正在进行的比赛。'};
    const nextYear=s.seasonYear+1, lower=target!=='relegation';
    const league=s.challengers?.regions[g.region];
    const end=advanceTransfers(s);
    const normalized={...s,...end};
    const evidence=lower&&league?{...normalized,matchReports:{...s.matchReports,...league.reports}}:normalized;
    const {retiredPlayers,...growth}=settleDevelopment(evidence);
    const aged={...normalized,...growth};
    const released=expireSeasonContracts({...aged,phase:'COMPLETED'},lower?'all':'academy-rollover');
    const settled={...aged,...released};
    const field=target==='promotion'?admitGrassroots(g,settled.teams,nextYear):target==='relegation'
      ?demoteGrassroots(g,settled.teams,nextYear,reason):{teams:settled.teams,grassroots:g};
    if (!field || !playableFive(field.teams[user])) return {ok:false,message:'首发或联赛名额不完整，暂不能跨年。'};
    const {grassroots}=field;
    const teams=seasonMapMasteryTeams(field.teams,s.careerDifficulty);
    const home=teams[user]!, region=home.region;
    const names=careerRegenIds({...settled,teams});
    const freeAgents=[...settled.freeAgents,...draftMarketRookies(teams,nextYear,names)];
    const clubFinance=lower?settleGrassrootsFinance({...normalized,clubFinance:settled.clubFinance}):settled.clubFinance;
    const top=grassroots.tier==='vct';
    const kickoffBrackets=top?generateAllKickoffBrackets(teams):null;
    const phase=top?'KICKOFF' as const:'CHALLENGERS' as const;
    set({
      ...end,...growth,...released,teams,freeAgents,grassroots,seasonYear:nextYear,phase,currentWeek:1,
      challengers:createChallengers(nextYear,top?[]:[grassrootsEntry(home)],s.challengers,names,s.careerDifficulty),
      seasonReview:{...growth.seasonReview,mapPoolReset:s.careerDifficulty !== 'relaxed'},
      clubFinance:applySeasonRescue(clubFinance,nextYear,user),transferMarket:transferBook(
        {...settled,teams,freeAgents,seasonYear:nextYear,phase},settled.transferMarket,true),
      kickoffBrackets,mastersSantiago:null,stage1Regular:[],stage1Playoffs:null,mastersLondon:null,
      stage2Regular:[],stage2Playoffs:null,stage2TeamsGroupOverrides:{},championsShanghai:null,
      regularSchedule:[],playoffsBracket:kickoffBrackets?.[region]??[],championTeamId:null,migrationNotice:null,
      activeLiveMatch:null,preparation:undefined,matchHeatmaps:{},historicalMapPools:{},
      playerHonors:retireHonoredPlayers(s.playerHonors,retiredPlayers,s.seasonYear,s.teams),coachOffice:addRetiredCoaches(s.coachOffice,retiredPlayers),matchReports:allMatchReports(s),
      scrimQuota:refreshScrimQuota(s.scrimQuota),clubhouse:resetClubhouseForNewSeason(s.clubhouse),
    });
    triggerAutoSave();
    return {ok:true,message:target==='promotion'?'晋升赛冠军。已进入 '+nextYear+' 年 VCT 启点赛，临时席位有效期两年。':
      target==='relegation'?'已进入 '+nextYear+' 年次级联赛，保留俱乐部与阵容。':'次级赛季已结算，继续冲击下一年晋升赛。'};
  };

  return {
    ...createInitialState(),

    hireHeadCoach:id=>{
      const s=get(),team=s.userTeamId?s.teams[s.userTeamId]:undefined;
      const coach=availableCoaches(s).find(x=>x.id===id);
      const blocked=coachHireBlock(s,team,coach);
      if(blocked||!team||!coach)return {ok:false,message:blocked??'教练已不可签约。'};
      const receipt={id:'coach:'+team.id+':'+newRecordId(),category:'TRANSFER' as const,kind:'salary' as const,
        date:new Date().toISOString(),seasonYear:s.seasonYear,amount:-coach.fee,note:'主教练签约 · '+coach.name};
      set({teams:{...s.teams,[team.id]:{...team,headCoach:coach}},
        clubFinance:{...s.clubFinance,balance:s.clubFinance.balance-coach.fee,ledger:[...s.clubFinance.ledger,receipt]},
        coachOffice:officeLog(s.coachOffice,'主教练 '+coach.name+' 已签约。')});
      triggerAutoSave();return {ok:true,message:coach.name+' 已签约。'};
    },
    fireHeadCoach:()=>{
      const s=get(),team=s.userTeamId?s.teams[s.userTeamId]:undefined;
      const blocked=staffBlockReason(s,team);
      if(blocked||!team||!coachFor(team))return {ok:false,message:blocked??'当前没有可解雇的主教练。'};
      set({teams:{...s.teams,[team.id]:{...team,headCoach:null}},coachOffice:officeLog(s.coachOffice,'主教练席位已空缺；托管暂缓。')});
      triggerAutoSave();return {ok:true,message:'已解雇主教练。'};
    },
    setCoachDuty:(duty,enabled)=>{
      const s=get();if(!s.activeSlotId||typeof enabled!=='boolean'||(duty!=='all'&&!COACH_DUTIES.includes(duty)))return;
      const office=s.coachOffice;
      const map={...office.enabled};
      for(const key of duty==='all'?COACH_DUTIES:[duty])map[key]=enabled;
      set({coachOffice:{...office,enabled:map}});
      triggerAutoSave();
    },
    manageDecision:(choice,key)=>{
      const s=get();
      if(!s.activeSlotId||s.activeLiveMatch||s.preparation||s.activeChallengersMatch)return;
      if(typeof choice==='boolean'){
        const decisions={stage:'',done:0,summary:'',...s.coachOffice.decisions,auto:choice};
        set({coachOffice:{...s.coachOffice,decisions}});
      }else{
        if(!key||s.coachOffice.decisions?.auto||pendingDecision(s)?.key!==key)return;
        const patch=decide(s,choice,false);
        if(!patch)return;
        set(patch);
      }
      triggerAutoSave();
    },
    manageLockerPromise:(choice,key)=>{
      const s=get();
      if(!s.activeSlotId||s.activeLiveMatch||s.preparation||s.activeChallengersMatch)return;
      if(typeof choice==='boolean'){
        const prev=s.coachOffice.locker ?? {version:1 as const,auto:false,history:[],renewalBonus:{},settledMatches:[]};
        set({coachOffice:{...s.coachOffice,locker:{...prev,auto:choice}}});
      }else{
        if(!key||s.coachOffice.locker?.auto||pendingLockerPromise(s)?.key!==key)return;
        const patch=chooseLockerPromise(s,choice,false);
        if(!patch)return;
        set(patch);
      }
      triggerAutoSave();
    },
    setSecretary:action=>{
      const s=get();if(!s.activeSlotId)return;
      const office=s.coachOffice;
      set({coachOffice:action==='hide'||action==='show'?{...office,hidden:action==='hide'}:
        {...office,guide:(action==='skip'?3:Math.min(3,office.guide+1)) as CoachOffice['guide']}});
      triggerAutoSave();
    },

    startGrassrootsCareer:(config,preview)=>{
      const state=get();
      if (state.phase!=='LOBBY'||state.activeLiveMatch||state.preparation||blockedByTier2(state))
        return {ok:false,message:'请从选队大厅创建新的草根存档。'};
      const problem=grassrootsNameError(config);
      if (problem) return {ok:false,message:problem};
      const year=2026;
      if (preview && (preview.team.region!==config.region || preview.team.name!==config.name.trim() ||
          preview.team.shortName!==config.shortName.trim() || preview.team.primaryColor!==config.primaryColor ||
          preview.team.secondaryColor!==config.secondaryColor))
        return {ok:false,message:'首发预览已过期，请确认最新阵容后重试。'};
      const found=preview ?? buildGrassrootsSquad(config,year)!;
      const home=found.team,defaults=createInitialState(),careerId=newRecordId();
      const roster=applyLibrary({teams:cloneTeamsMap(TEAMS_2026.map(t=>calibrateOpeningTeam(t,year))),
        freeAgents:cloneFreeAgents(FREE_AGENTS_2026)},state.globalPlayerPatches);
      const teams={...roster.teams,[home.id]:home};
      const transferMarket=dateContracts({...defaults,...roster,teams,seasonYear:year,phase:'CHALLENGERS',userTeamId:home.id,
        transferMarket:transferBook({...roster,teams,seasonYear:year})});
      for (const [i,p] of home.roster.entries()) {
        const key=playerKey(p), terms=contractOf(transferMarket,p);
        transferMarket.contracts[key]={...terms,salary:found.wages[i]!,years:2,prepaidThrough:0,expiresAfter:year+1};
      }
      set({...defaults,...roster,teams,careerId,activeSlotId:home.id+':career:'+careerId,seasonYear:year,
        phase:'CHALLENGERS',userTeamId:home.id,globalPlayerPatches:state.globalPlayerPatches,saveSlots:state.saveSlots,
        coachOffice:coachOfficeDefaults(0),
        grassroots:{teamId:home.id,region:home.region,tier:'challengers',foundedYear:year,history:[]},
        challengers:createChallengers(year,[grassrootsEntry(home)],undefined,careerRegenIds({...roster,teams})),
        transferMarket:{...transferMarket,aiActivity:state.transferMarket.aiActivity},
        clubFinance:buildInitialClubFinance(GRASSROOTS_OPENING_FUNDS,year),
        clubhouse:createClubhouseForRoster(home.id,buildMoraleRoster(home))});
      triggerAutoSave();
      return {ok:true,message:home.shortName+' 已注册 5 名本土选手，从次级联赛开始征程。'};
    },

    simulateChallengersFixture:(fixtureId,recoveryScope)=>{
      const s=get();
      const circuit=moveTier2World(s);
      const frozen=blockedByTier2(s)?.fixture;
      const match=circuit&&getChallengersFixture(circuit,fixtureId)?.fixture;
      if (s.grassroots?.tier==='challengers' && match &&
          (match.teamAId===s.grassroots.teamId||match.teamBId===s.grassroots.teamId) && !grassrootsFive(s,circuit))
        return {ok:false,message:'草根队需要五名合法首发，请先补齐或核对名单。'};
      const recovering = !!recoveryScope && s.activeChallengersMatch?.scope===recoveryScope && frozen?.id===fixtureId && !s.activeChallengersMatch.checkpoint?.awaitingConfirmation;
      if (recoveryScope && !recovering) return {ok:false,message:'当前次级赛程不能切换快算。'};
      if (!recovering&&frozen&&match&&[frozen.teamAId,frozen.teamBId].some(id=>!!id && (match.teamAId===id||match.teamBId===id)))
        return {ok:false,message:'这支次级队伍还有已冻结的比赛或备战，请先结束。'};
      const result=commitTier2(s,circuit&&simulateTier2(circuit,fixtureId,s.careerDifficulty),circuit,'次级比赛及选手战报已结算。');
      if (result.ok&&recovering) {set({activeChallengersMatch:undefined});triggerAutoSave();}
      return result;
    },
    advanceChallengersRound:region=>{
      const s=get();
      if (blockedByTier2(s)?.fixture.region===region)
        return {ok:false,message:'该赛区有比赛或备战待确认，请先结束。'};
      const circuit=moveTier2World(s);
      if (s.grassroots?.tier==='challengers'&&s.grassroots.region===region && !grassrootsFive(s,circuit))
        return {ok:false,message:'草根队需要五名合法首发，请先补齐或核对名单。'};
      return commitTier2(s,circuit&&simulateChallengersRound(circuit,region,{level:s.careerDifficulty}),circuit,'已完成次级赛程当前轮次。');
    },
    advanceGrassrootsSeason:()=>{
      const s=get(), g=s.grassroots;
      if (!g||!s.activeSlotId) return {ok:false,message:'当前存档不是草根模式。'};
      if (s.activeLiveMatch||s.preparation||blockedByTier2(s))
        return {ok:false,message:'先确认本场比赛，再结算赛季。'};
      if (g.tier==='challengers') {
        const league=s.challengers?.regions[g.region];
        if (league?.phase!=='complete') return {ok:false,message:'先完成本赛区次级赛程与晋升赛。'};
        return finishGrassrootsYear(s,league.ascensionWinnerId===g.teamId?'promotion':'lower');
      }
      if (s.phase!=='COMPLETED') return {ok:false,message:'请先完成当前 VCT 赛季。'};
      if (g.retention?.fixture.status==='PENDING') return {ok:false,message:'先结算保级 BO3。'};
      get().startNextSeason();
      const now=get();
      return now.seasonYear!==s.seasonYear || now.grassroots?.retention!==g.retention
        ? {ok:true,message:now.seasonYear!==s.seasonYear?'席位考核已结算，进入下一赛季。':'保级 BO3 就绪，请先完成这场系列赛。'}
        : {ok:false,message:'当前无法推进，检查参赛阵容或联赛赛程。'};
    },
    simulateGrassrootsRetention:()=>{
      const s=get(),g=s.grassroots,home=g&&s.teams[g.teamId];
      if (!g||!home||s.phase!=='COMPLETED'||s.activeLiveMatch||s.preparation||blockedByTier2(s)||!playableFive(home))
        return {ok:false,message:'目前无法开始保级赛，请检查阵容与待确认比赛。'};
      const played=finishRetention(g,home,s.seasonYear);
      if (!played) return {ok:false,message:'没有可结算的保级赛。'};
      const {fixture:match,rival}=played.retention!;
      const entry=s.challengers?.regions[rival.region].entries[rival.id];
      const circuit=entry&&s.challengers?putChallengersEntry(s.challengers,{...entry,team:officialTactics(entry.team,s.seasonYear,match,true)}):s.challengers;
      set({grassroots:played,challengers:circuit,teams:{...s.teams,[home.id]:officialTactics(home,s.seasonYear,match)}});
      triggerAutoSave();
      return {ok:true,message:played.retention!.fixture.winnerId===home.id?'保级赛赢下，席位保留。':'保级赛落败，下赛季返回次级联赛。'};
    },

    academyAction: action => {
      const state = get();
      if (state.activeLiveMatch || state.preparation || state.activeChallengersMatch || hydrateCheckpoint()) {
        return { ok: false, message: '备战或比赛中，青训操作已锁定。' };
      }
      const saleLock=action.kind==='sell'?crossTeamLock(state):'';
      if (saleLock) return {ok:false,message:saleLock};
      if (state.transferMarket.loan && (action.kind === 'promote' || action.kind === 'restore' || action.kind==='callup' || action.kind==='bench')) {
        return { ok: false, message: '短租到期前锁定阵容。' };
      }
      const { patch, message } = manageAcademy(state, action);
      if (patch) {
        const prospect = action.kind === 'promote' ? state.youthAcademy.players.find(p => p.id === action.id) : undefined;
        const story = prospect && youthNewsEvent(state, prospect);
        set(story ? { ...patch, leagueNews: addLeagueNews(state.leagueNews, story) } : patch);
        triggerAutoSave();
      }
      return { ok: !!patch, message };
    },
    rotateBench: (incomingId, outgoingId, session) => {
      const state = get(), home = state.userTeamId && state.teams[state.userTeamId];
      const fail = (message: string) => ({ ok:false, message });
      if (!state.activeSlotId || !home || state.activeLiveMatch || state.activeChallengersMatch || hydrateCheckpoint())
        return fail('比赛或复盘中不能轮换。');
      if (state.transferMarket.loan) return fail('短租到期前锁定阵容。');
      if (hasRotationDraft(state.preparation)) return fail('已设置本场分图轮换，恢复各图默认五人后才能调整俱乐部首发。');
      if (!outgoingId || !playableFive(home)) return fail('请先补齐五名首发。');
      if (session) {
        const fixture = getActiveStageMatches(state).find(m => m.id === session.matchId);
        const { initial } = session;
        if (session.scope !== liveMatchScope(state) || fixture?.status !== 'PENDING' ||
          fixture.teamAId !== initial.teamA.id || fixture.teamBId !== initial.teamB.id ||
          fixture.bestOf !== initial.bestOf || (initial.userSide === 'A' ? fixture.teamAId : fixture.teamBId) !== home.id ||
          (initial.userSide === 'A' ? initial.teamA : initial.teamB).roster.some((p,i)=>home.roster[i]?.id!==p.id))
          return fail('赛程或名单已变，请重新进入备战。');
      } else if (state.preparation) return fail('请到本场备战中轮换，以同步各图配阵。');

      // A registered swap is legal after the market closes. Only this path may
      // project a change into a saved BP, before either side is committed.
      const {patch,message} = manageAcademy({...state,preparation:undefined},
        {kind:'restore',id:incomingId,outgoing:outgoingId,keepRegistered:true});
      const after = patch?.teams?.[home.id];
      if (!patch || !after) return fail(message);
      if (state.preparation && session) {
        patch.preparation = rotatePreparation(state.preparation,session,state.phase,state.currentWeek,after,incomingId,outgoingId);
        if (!patch.preparation) return fail('备战名单不匹配，未换人。请重新选图后再试。');
      }
      set(patch);
      triggerAutoSave();
      return {ok:true,message};
    },
    designateIgl: (playerId) => {
      const state = get();
      const team = state.userTeamId && state.teams[state.userTeamId];
      if (!team || !state.activeSlotId || state.preparation || state.activeLiveMatch ||
          !team.roster.slice(0, 5).some(p => p.id === playerId) || hydrateCheckpoint()) return false;
      if (team.designatedIglId === playerId) return true;
      set({ teams: { ...state.teams, [team.id]: { ...team, designatedIglId: playerId } }, iglNotice: undefined });
      triggerAutoSave();
      return true;
    },
    dismissIglNotice: () => set({ iglNotice: undefined }),
    saveTacticScript: async (scope, teamId, mapId, side, script) => {
      const state = get();
      const team = state.userTeamId === teamId ? state.teams[teamId] : undefined;
      if (!team || !state.activeSlotId || scope !== liveMatchScope(state) || state.activeLiveMatch ||
          !isPlayableMapId(mapId) || !hasTacticalLayout(mapId) || hydrateCheckpoint() ||
          (side !== 'attack' && side !== 'defense')) return false;
      const saved = script && storeScript(team, script);
      if (script && !saved) return false;
      const scripts = { ...team.tacticScripts };
      const sides = { ...scripts[mapId] };
      if (saved) sides[side] = saved;
      else delete sides[side];
      if (sides.attack || sides.defense) scripts[mapId] = sides;
      else delete scripts[mapId];
      set({ teams: { ...state.teams, [teamId]: { ...team, tacticScripts: Object.keys(scripts).length ? scripts : undefined } } });
      const backend = await get().saveCurrentCareer();
      return backend === 'indexeddb' || backend === 'localstorage';
    },
    saveMapAgentPreset: async (scope, teamId, mapId, picks) => {
      const state = get();
      const team = state.userTeamId === teamId ? state.teams[teamId] : undefined;
      if (!team || !state.activeSlotId || scope !== liveMatchScope(state) || state.activeLiveMatch ||
          !isPlayableMapId(mapId) || !hasTacticalLayout(mapId) || hydrateCheckpoint()) return false;
      const saved = picks && makeMapAgentPreset(team, picks);
      if (picks && !saved) return false;
      const next = { ...team.mapAgentPresets };
      if (saved) next[mapId] = saved;
      else delete next[mapId];
      set({ teams: { ...state.teams, [team.id]: { ...team, mapAgentPresets: Object.keys(next).length ? next : undefined } } });
      const backend = await get().saveCurrentCareer();
      return backend === 'indexeddb' || backend === 'localstorage';
    },

    savePlayerEdit: (scope, id, edit) => updateLibrary(scope, (current, slot) => changeEdit(current, id, edit, slot)),
    resetPlayerEdit: (scope, id) => updateLibrary(scope, (current, slot) => changeEdit(current, id, null, slot)),
    resetPlayerLibrary: scope => updateLibrary(scope, () => ({})),
    exportPlayerLibrary: scope => JSON.stringify(libraryOf(libraryFor(scope))),
    importPlayerLibrary: async (scope, json) => {
      if (typeof json !== 'string') throw new Error('请选择有效的 JSON 文件。');
      if(json.includes('hist-2027:')) await load2027Edition();
      return updateLibrary(scope, (_, slot) => readLibrary(json, slot));
    },

    pinHistoricalMatchPool: (matchId) => {
      const state = get();
      const fixture = getActiveStageMatches(state).find(m => m.id === matchId && m.status === 'PENDING');
      if (!state.historical || !fixture) return { kind: 'blocked', reason: 'invalid-snapshot' };
      const previous = readHistoricalMatchPool(state.historical.year, fixture, state.historicalMapPools[matchId]);
      if (previous.kind === 'ready') return previous;
      // Never reinterpret a legacy checkpoint that has already picked its maps.
      if ((state.activeLiveMatch ?? get().hydrateActiveLiveMatch())?.matchId === matchId) return { kind: 'blocked', reason: 'invalid-snapshot' };
      const saved = captureHistoricalMatchPool(state.historical.year, fixture);
      // Never persist a snapshot that resolves blocked: it would brick the
      // fixture for the rest of the save. Report the outcome, keep preview.
      const outcome = readHistoricalMatchPool(state.historical.year, fixture, saved);
      if (outcome.kind === 'blocked') return outcome;
      set({ historicalMapPools: { ...state.historicalMapPools, [matchId]: saved } });
      triggerAutoSave();
      return matchPoolForCareer(get(), matchId);
    },

    startNewCareer: (teamId, slotId) => {
      const year = parseHistoricalYear(teamId);
      const { globalPlayerPatches, transferMarket: { aiActivity } } = get();
      const marketPreference = isAiTransferActivity(aiActivity) ? { aiActivity } : {};
      const careerId = newRecordId();
      if (year) {
        const source = historicalStartData(teamId);
        const selected = source?.teams.find((t) => t.id === teamId);
        if (!source || !selected) throw new Error('该俱乐部的历史赛段尚不能开档');
        if (slotId && parseHistoricalYear(slotId) !== year) throw new Error('跨年份存档槽不能覆盖');
        const id = slotId ?? `${teamId}:career:${careerId}`;
        const defaults = createInitialState();
        const roster = applyLibrary({ teams: cloneTeamsMap(source.teams.map(t => calibrateOpeningTeam(t,year))), freeAgents: [] }, globalPlayerPatches);
        const { teams } = roster;
        const kickoff = year===2027 ? kickoff2027(year,teams,[],true) : year===2024 ? kickoff2024(teams) : historicalKickoff(year, teams);
        set({
          ...defaults, ...roster, coachOffice:coachOfficeDefaults(0),globalPlayerPatches, saveSlots:get().saveSlots,
          challengers:createChallengers(year,[],undefined,careerRegenIds(roster)),
          transferMarket: { ...transferBook(roster), ...marketPreference },
          historical:year===2024?{...source.meta,editionVersion:source.meta.editionVersion+':circuit-v1'}:source.meta,
          activeSlotId:id, careerId, seasonYear:year, phase:kickoff?'KICKOFF':'STAGE_1_REGULAR',
          userTeamId:teamId, currentWeek:kickoff?1:deriveCurrentWeek(source.stage1),
          regularSchedule:kickoff?[]:source.stage1, stage1Regular:source.stage1,
          kickoffBrackets:kickoff,playoffsBracket:kickoff?.[selected.region]??[],
          stage2Regular:source.stage2, stage2TeamsGroupOverrides:source.stage2Groups,
          clubFinance:buildInitialClubFinance(selected.budget, year),
          clubhouse:createClubhouseForRoster(teamId,buildMoraleRoster(teams[teamId]!)),
        });
        triggerAutoSave();
        return;
      }
      if (slotId && parseHistoricalYear(slotId)) throw new Error('经典模式不能覆盖历史槽');
      const roster = applyLibrary({
        teams: cloneTeamsMap(TEAMS_2026.map(t => calibrateOpeningTeam(t,2026))),
        freeAgents: cloneFreeAgents(FREE_AGENTS_2026.map(p => calibrateOpeningProspect(p,2026))),
      }, globalPlayerPatches);
      const freshTeams = roster.teams;
      const selectedTeam = freshTeams[teamId];
      if (!selectedTeam) {
        throw new Error(`Unknown teamId: ${teamId}`);
      }

      const kickoffBrackets = generateAllKickoffBrackets(freshTeams);
      const resolvedSlotId = slotId ?? `slot-${teamId}-${Date.now()}`;

      set({
        coachOffice:coachOfficeDefaults(0),historicalMapPools: {}, historical: null, seasonReview: undefined, leagueNews: [], chronicleMarks:undefined,
        grassroots:undefined,regenIds:undefined,challengers:createChallengers(2026,[],undefined,careerRegenIds(roster)),
        activeSlotId: resolvedSlotId,
        careerId,
        seasonYear: 2026,
        phase: 'KICKOFF',
        userTeamId: teamId,
        currentWeek: 1,
        ...roster,
        transferMarket: { ...transferBook(roster), ...marketPreference },
        preparation: undefined,
        kickoffBrackets,
        mastersSantiago: null,
        stage1Regular: [],
        stage1Playoffs: null,
        mastersLondon: null,
        stage2TeamsGroupOverrides: {},
        stage2Regular: [],
        stage2Playoffs: null,
        championsShanghai: null,
        regularSchedule: [],
        playoffsBracket: kickoffBrackets[selectedTeam.region],
        championTeamId: null,
        championshipHistory: [],
        migrationNotice: null,
        clubFinance: buildInitialClubFinance(selectedTeam.budget, 2026),
        youthAcademy: emptyAcademy(),
        scrimQuota: buildScrimQuota(),
        customPlaybooks: [],
        matchHeatmaps: {},
        matchReports: {},
        playerHonors: undefined,
        activeLiveMatch: null,
        lastSavedAt: null,
        clubhouse: createClubhouseForRoster(teamId, buildMoraleRoster(selectedTeam)),
      });

      triggerAutoSave();
    },

    proceedHistoricalMasters: () => {
      const state=get();
      if (!state.historical || isCircuit2024(state.historical) || state.phase !== 'STAGE_1_PLAYOFFS'
        || !state.stage1Playoffs || !regionalPlayoffsComplete(state.stage1Playoffs)) return false;
      const mastersLondon = mastersFromRegionalResults(state, 'MASTERS_LONDON', state.stage1Playoffs);
      set({phase:'MASTERS_LONDON', mastersLondon, clubFinance:settleHistoricalBoundary(state,'MASTERS_LONDON'), playoffsBracket:[], activeLiveMatch:null, scrimQuota:refreshScrimQuota(state.scrimQuota)});
      triggerAutoSave();
      return true;
    },

    proceedHistoricalChampions: () => {
      const state = get();
      if (!state.historical || state.phase !== 'STAGE_2_PLAYOFFS' || !state.stage2Playoffs
        || !regionalPlayoffsComplete(state.stage2Playoffs)) return false;
      const champions = championsForCareer(state, state.stage2Playoffs);
      if (!champions) return false;
      set({phase:'CHAMPIONS_SHANGHAI', championsShanghai:champions, clubFinance:settleHistoricalBoundary(state,'CHAMPIONS_SHANGHAI'), playoffsBracket:[], activeLiveMatch:null, scrimQuota:refreshScrimQuota(state.scrimQuota)});
      triggerAutoSave();
      return true;
    },

    openDynastyOffseason: (takeoverTeamId, onBlocked) => {
      const blocked = (message: string) => {
        onBlocked?.(message + ' 当前存档未改动。');
        return false;
      };
      let state = get();
      if (state.activeChallengersMatch) return blocked('还有一场次级联赛或青训比赛未结算，请先结束那场比赛。');
      const history = state.historical;
      const owner = state.userTeamId;
      if (!history || !owner) return blocked('没有可跨年的年度生涯，请先读取生涯存档。');
      if (history.dynasty?.offseason) return blocked('已经进入新赛季休赛期，请从休赛期页面开赛。');
      if (state.phase !== 'COMPLETED') return blocked('本赛季仍有赛事未结算，请先完成赛季。');
      if (state.activeLiveMatch) return blocked('还有一场实况比赛未结算，请先完成比赛。');
      const home = state.teams[owner];
      if (!home) return blocked('当前俱乐部名单不存在（' + clubKey(owner) + '）。');
      const archive = nextDynastySeason(owner);
      const projection = history.year >= 2026 && !archive
        ? simulatedDynastySeason(history.year + 1, owner, state.teams, history.format==='cups-2027',state.championsShanghai?.qualifiers.map(q=>q.teamId)) : null;
      if (projection && 'reason' in projection) return blocked(projection.reason);
      const projected = projection;
      let source = archive ?? projected;
      let userTeamId = source ? `hist-${source.meta.year}:${clubKey(owner)}` : null;
      if (!source) {
        // The user's club left next year's league. Continuing is only possible
        // by taking over a club that exists in next year's dataset; without an
        // explicit pick the save stays untouched instead of failing silently.
        if (!takeoverTeamId || parseHistoricalYear(takeoverTeamId) !== history.year + 1)
          return blocked(home.shortName + ' 不在下一年历史赛历中，请选择下一赛季的接管俱乐部。');
        source = historicalStartData(takeoverTeamId);
        if (!source) return blocked('所选俱乐部没有下一赛季可用赛程，请改选其他俱乐部。');
        userTeamId = takeoverTeamId;
      }
      if (!userTeamId) return blocked('未能确认 ' + home.shortName + ' 的下一赛季席位。');
      const missing = lineupNotice(state);
      if (missing) {
        const repair = repairCrisisRoster(state);
        if (!repair) return blocked(home.shortName + '：' + missing);
        state = { ...state, ...repair };
      }
      const windowPatch=closeWindow(state);
      state = {...state,...windowPatch};
      const {retiredPlayers,...growth} = settleDevelopment(state);
      // Record the season just played before processing the academy departures.
      const released=expireSeasonContracts({...state,...growth},'academy-rollover');
      const settled={...state,...growth,...released};
      const previous = baseRoster(settled);
      const unavailable = new Set([
        ...growth.seasonReview.retiredKeys, ...settled.youthAcademy.reserves.map(s => playerKey(s.player)),
        ...(settled.transferMarket.freeAuctions??[]).map(a=>a.playerKey),
      ]);
      const inherited = carryDynastyRosters(previous.teams,
        cloneTeamsMap(source.teams.map(t => calibrateOpeningTeam(t,source.meta.year))), userTeamId, unavailable,
        settled.youthAcademy.reserves.map(s => s.player),state.careerDifficulty);
      const youthAcademy = restoreAcademy(settled.youthAcademy, inherited, userTeamId, true);
      const inheritedRoster = carryEdits({
        teams: inherited, freeAgents: carryCustomMarket(previous, inherited),
      }, growth.playerPatches);
      const incoming = {
        ...settled, ...inheritedRoster, userTeamId, youthAcademy,
        seasonYear: source.meta.year, phase: 'OFFSEASON' as const,
      };
      // Even a correctly closed old window cannot register seats vacated during rollover.
      const repaired = Object.values(inherited).some(t => t.id !== userTeamId && t.roster.length < 5)
        ? completeAiRosters(incoming) : {};
      const teams = repaired.teams ?? incoming.teams;
      const team = teams[userTeamId];
      if (!team) return blocked('下一赛季未找到 ' + home.shortName + ' 的队伍编号（' + userTeamId + '）。');
      const invalid = Object.values(teams).find(entry => !playableFive(entry));
      if (invalid) return blocked(source.meta.year + ' 年 ' + invalid.region + ' 的 ' + invalid.shortName
        + ' 无法完成五人首发注册（当前 ' + invalid.roster.length + '/5，需五名不同选手）。'
        + (invalid.id === userTeamId ? ' 请先到阵容管理补齐。' : ' 请导出存档并反馈该队名单。'));
      const roster = {
        teams, freeAgents: repaired.freeAgents ?? incoming.freeAgents,
        playerPatches: repaired.playerPatches ?? incoming.playerPatches,
      };
      const names = careerRegenIds({...incoming,...roster});
      if (projected) roster.freeAgents = [...roster.freeAgents, ...draftMarketRookies(teams, source.meta.year, names)];
      const kickoffBrackets = projected?.kickoffBrackets ?? historicalKickoff(source.meta.year, teams, state.championsShanghai?.qualifiers.map((q) => q.teamId));
      const championshipHistory = state.championshipHistory.map((record): ChampionshipRecord =>
        record.seasonYear === state.seasonYear && !record.finalPoints ? {
          ...record, finalPoints: finalHistoricalPoints(state),
          ...(history.year === 2024 && !state.championsShanghai?.circuit2024 ? { invitationReplay: true } : {}),
        } : record);
      set({
        historicalMapPools: {},
        historical: {...source.meta, playoffHonors:history.playoffHonors, dynasty:{openingYear:dynastyOpeningYear(history), offseason:true}},
        challengers:createChallengers(source.meta.year,[],state.challengers,names,state.careerDifficulty),
        seasonYear:source.meta.year, userTeamId, ...roster, phase:'OFFSEASON',
        clubFinance:applySeasonRescue(state.clubFinance,source.meta.year,userTeamId),
        transferMarket: transferBook({ ...roster, youthAcademy, seasonYear:source.meta.year }, repaired.transferMarket ?? settled.transferMarket, true),
        youthAcademy,
        seasonReview: {...growth.seasonReview,mapPoolReset:state.careerDifficulty !== 'relaxed'},
        playerHonors:retireHonoredPlayers(state.playerHonors,retiredPlayers,state.seasonYear,state.teams),coachOffice:addRetiredCoaches(state.coachOffice,retiredPlayers),
        currentWeek:deriveCurrentWeek(source.stage1), stage1Regular:source.stage1,
        stage2Regular:source.stage2, stage2TeamsGroupOverrides:source.stage2Groups,
        regularSchedule:source.stage1, playoffsBracket:[], kickoffBrackets, mastersSantiago:null,
        stage1Playoffs:null, mastersLondon:null, stage2Playoffs:null, championsShanghai:null, championTeamId:null, championshipHistory,
        activeLiveMatch:null, preparation:undefined, matchHeatmaps:{}, matchReports:allMatchReports(state), lastSavedAt:null,
        scrimQuota:refreshScrimQuota(state.scrimQuota),
        clubhouse: (() => {
          const fresh = createClubhouseForRoster(userTeamId,buildMoraleRoster(team,true));
          const previousTeam = state.userTeamId ? state.teams[state.userTeamId] : undefined;
          if (!previousTeam || clubKey(previousTeam.id)!==clubKey(userTeamId)) return fresh;
          const reset = resetClubhouseForNewSeason(state.clubhouse);
          const prior = new Map(Object.keys(reset.players).map(id=>[id.split(':p:').at(-1)!,reset.players[id]!]));
          const nextPlayers = [...team.roster,...team.reserves ?? [],...youthAcademy.players,
            ...youthAcademy.reserves.map(r=>r.player)];
          for (const p of nextPlayers) {
            if (p.teamId!==userTeamId) continue;
            const mood = prior.get(playerKey(p));
            if (mood) fresh.players[p.id] = mood;
          }
          return recomputeTeamChemistry(fresh,userTeamId);
        })(),
      });
      triggerAutoSave();
      return true;
    },

    closeTransferWindow: () => {
      const state=get(), window=transferWindow(state);
      if (!window.open) return {ok:false,message:'当前已锁定名单。'};
      const missing=lineupNotice(state);
      if (missing) return {ok:false,message:missing};
      if (window.offseason) return {ok:false,message:'请从生涯大厅确认进入下赛季。'};
      if (state.preparation||state.activeLiveMatch||hydrateCheckpoint()) return {ok:false,message:'请先完成当前备战或比赛。'};
      set(closeWindow(state)); triggerAutoSave();
      return {ok:true,message:'名单已锁定，下一次开窗：'+window.next+'。'};
    },

    prepareLeagueMatch: matchId => {
      const state=get(), fixture=findMatchById(state,matchId);
      if (!fixture||fixture.status!=='PENDING'||!fixture.teamAId||!fixture.teamBId||state.historical?.dynasty?.offseason)
        return {ok:false,message:'对阵尚未就绪，请返回赛历。'};
      if (state.activeLiveMatch?.isCareerMatch && state.activeLiveMatch.matchId!==matchId)
        return {ok:false,message:'请先完成当前直播。'};
      if (matchPoolForCareer(state,matchId).kind==='blocked')
        return {ok:false,message:'历史图池未核实或地图未实现，暂不能开赛。'};
      const patch=closeWindow(state);
      const teams = {...(patch.teams ?? state.teams)};
      let reseated = false;
      for (const id of new Set([fixture.teamAId,fixture.teamBId,state.userTeamId])) {
        if (!id||!teams[id]) continue;
        const repaired=sanitizeMatchEntryState(teams[id]);
        reseated ||= repaired!==teams[id];
        teams[id]=repaired;
      }
      const missing=lineupNotice({...state,teams});
      if (missing) return {ok:false,message:missing};
      // A resumed broadcast or saved BP has its own frozen five; the next fresh fixture is re-evaluated.
      if (!state.activeLiveMatch && state.preparation?.matchId !== matchId) {
        for (const [id, team] of Object.entries(teams)) {
          if (id === state.userTeamId) continue;
          teams[id] = optimizeAiLineup(team);
          reseated ||= teams[id] !== team;
        }
      }
      if (!playableFive(teams[fixture.teamAId])||!playableFive(teams[fixture.teamBId]))
        return {ok:false,message:'参赛队伍尚未完成五人注册。'};
      if (patch.transferMarket || reseated) { set({...patch, teams}); triggerAutoSave(); }
      return {ok:true,message:''};
    },

    setCareerDifficulty: difficulty => {
      const state = get();
      if (!state.activeSlotId || !isCareerDifficulty(difficulty) || state.careerDifficulty === difficulty) return;
      set({ careerDifficulty: difficulty });
      triggerAutoSave();
    },

    setAiTransferActivity: activity => {
      const { transferMarket } = get();
      if (!isAiTransferActivity(activity) || (transferMarket.aiActivity ?? 'standard') === activity) return;
      set({ transferMarket: { ...transferMarket, aiActivity: activity } });
      triggerAutoSave();
    },

    negotiateTransfer: command => {
      if (!get().activeLiveMatch && get().activeSlotId && hydrateCheckpoint()) {
        return { ok: false, message: '已恢复未结束的直播，请先完成本场。' };
      }
      const state = get();
      const { ok, message, patch } = negotiate(state, command);
      if (patch) {
        const rumor = !ok || (command.type === 'reply' && command.action === 'reject')
          ? negotiationRumor(state, command, message) : undefined;
        set(rumor ? { ...patch, leagueNews: addLeagueNews(state.leagueNews, rumor) } : patch);
        triggerAutoSave();
      }
      return { ok, message };
    },

    renewPlayerContract: request => commitRenewal(s=>signRenewal(s,request)),
    renewAcademyContracts: (requests,group) => commitRenewal(s=>signAcademyRenewals(s,requests,group)),

    editCustomPlayer: async (id, draft, destination) => {
      // Edits change player data, never lineup IDs, a prepared BP sheet or a frozen live snapshot.
      if (!get().activeLiveMatch && get().activeSlotId) hydrateCheckpoint();
      const state = get();
      const plan = destination==='academy' ? planWorkshopAcademyMove(state,id,draft) : planCustomEdit(state, id, draft);
      if (!plan.ok) return plan;
      const book = state.transferMarket;
      const key = playerKey(plan.previous);
      // Freshly created players may still have an implied, rating-dependent contract.
      if (!plan.patch.transferMarket && !Object.prototype.hasOwnProperty.call(book.contracts, key)) {
        plan.patch.transferMarket = { ...book, contracts: { ...book.contracts, [key]: contractOf(book, plan.previous) } };
      }
      set(plan.patch);
      try {
        const saved = await get().saveCurrentCareer();
        if (saved && (saved !== 'memory' || typeof window === 'undefined')) return { ok: true, player: plan.player };
      } catch { /* Show the session-only warning below, never claim a durable write. */ }
      return { ok: false, reason: '本次修改仅在内存生效，请检查浏览器存储空间并重新保存。' };
    },

    registerCustomPlayer: (input, destination) => {
      const state = get();
      if (!state.activeLiveMatch && state.activeSlotId && hydrateCheckpoint()) {
        return { ok: false, reason: '已恢复未结束的直播，请先完成本场。' };
      }
      if (destination.kind==='starter' && isFinanceCrisis(state.clubFinance.balance))
        return {ok:false,reason:'财政预警：暂不能直接签入自创选手。可免费提拔青训或免签合规低薪自由人。'};
      if (destination.kind==='starter' && 'draft' in input && crossTeamLock(state))
        return {ok:false,reason:'名单锁定。可先投入自由市场，再按自由身办理注册。'};
      if (destination.kind === 'starter' && state.transferMarket.loan) {
        return { ok: false, reason: '短租到期前锁定阵容。' };
      }
      const plan = planRegistration(state, input, destination);
      if (!plan.ok) return plan;
      if ('academyPatch' in plan && plan.academyPatch) {
        set(plan.academyPatch);
      } else if ('team' in plan && plan.team) {
        const team = plan.team;
        const error=registrationError(state,team);
        if(error) return {ok:false,reason:error};
        set({
          ...carryEdits({ teams: { ...state.teams, [team.id]: team }, freeAgents: plan.freeAgents }, state.playerPatches),
          ...('transferMarket' in plan && plan.transferMarket ? { transferMarket: plan.transferMarket } : {}),
          clubhouse: destination.kind==='starter'&&!destination.outgoingId
            ? (() => {
              const teamMood=getTeamMorale(state.clubhouse,team.id);
              const fresh=getPlayerMorale(state.clubhouse,plan.player.id);
              return recomputeTeamChemistry({...state.clubhouse,
                players:{...state.clubhouse.players,[plan.player.id]:fresh},
                teams:{...state.clubhouse.teams,[team.id]:{...teamMood,rosterIds:team.roster.map(p=>p.id),
                  lineupKey:'',lineupMatches:0}}},team.id);
            })()
            : createClubhouseForRoster(team.id, buildMoraleRoster(team)),
        });
      } else {
        set({ freeAgents: plan.freeAgents });
      }
      triggerAutoSave();
      return { ok: true, player: plan.player };
    },

    tradeDynastyStarter: (outgoingId, partnerId, targetId) => {
      const state = get();
      if (!state.userTeamId || partnerId === state.userTeamId || crossTeamLock(state) || isFinanceCrisis(state.clubFinance.balance)) return false;
      const book = state.transferMarket;
      if (state.activeLiveMatch || state.preparation || book.talk || book.loan) return false;
      const user = state.teams[state.userTeamId], partner = state.teams[partnerId];
      if (!user || !partner) return false;
      const plan = planStarterTrade(user, outgoingId, partner, targetId, state.youthAcademy.reserves.map(s => s.player));
      if (!plan || plan.limitError || plan.fee > state.clubFinance.balance ||
        registrationError(state,plan.home.after,[plan.outgoing]) ||
        registrationError(state,plan.away.after,[plan.target])) return false;
      if ((book.cooldowns[playerKey(plan.target)] ?? 0) > book.round) return false;
      const { outgoing, target, fee, home: { after: incomingTeam }, away: { after: partnerTeam } } = plan;
      const now = new Date().toISOString();
      set({
        ...carryEdits({
          teams: { ...state.teams, [user.id]: incomingTeam, [partner.id]: {...partnerTeam,budget:partnerTeam.budget+fee} },
          freeAgents: state.freeAgents,
        }, state.playerPatches),
        clubhouse:createClubhouseForRoster(user.id,buildMoraleRoster(incomingTeam)),
        transferMarket: { ...book, inbox: book.inbox.filter(b => b.playerId !== outgoingId && b.buyerId !== partnerId) },
        clubFinance:{...state.clubFinance,balance:state.clubFinance.balance-fee,ledger:[...state.clubFinance.ledger,{
          id:`dynasty-${state.seasonYear}-${state.clubFinance.ledger.length}`,date:now,category:'TRANSFER',kind:'purchase',
          amount:-fee,note:`${partner.shortName}：${outgoing.handle} 换 ${target.handle}`,
        }]},
      });
      triggerAutoSave();
      return true;
    },

    completeDynastyOffseason: () => {
      const before = get();
      const history = before.historical, owner = before.userTeamId;
      if (!history?.dynasty?.offseason || !owner) return false;
      const repair = lineupNotice(before) ? repairCrisisRoster(before) : {};
      if (!repair) return false;
      const state = { ...before, ...repair };
      if (!playableFive(state.teams[owner])) return false;
      const kickoffBrackets = state.kickoffBrackets ?? historicalKickoff(history.year, state.teams);
      set({
        ...repair,
        ...(() => {
          const patch=closeWindow(state);
          return {...patch,transferMarket:{...(patch.transferMarket??state.transferMarket),
            closedWindow:state.seasonYear+':'+(kickoffBrackets?'KICKOFF':'STAGE_1_REGULAR')}};
        })(),
        historical: {...history, dynasty: {...history.dynasty, offseason: false}},
        ...(kickoffBrackets ? {
          kickoffBrackets, phase: 'KICKOFF' as const, regularSchedule: [], currentWeek: 1,
          playoffsBracket: kickoffBrackets[history.region],
        } : { phase: 'STAGE_1_REGULAR' as const }),
      });
      triggerAutoSave();
      return true;
    },

    fillCrisisLineup: () => {
      const state = get();
      if (hydrateCheckpoint() || !lineupNotice(state)) return {ok:false,message:'当前无需补位，或已有比赛在进行。'};
      const repair = repairCrisisRoster(state);
      if (!repair) return {ok:false,message:'暂不能安全补位。请核对阵容名额、挂牌和备战状态。'};
      set(repair);
      triggerAutoSave();
      return {ok:true,message:'已免费补齐五名首发，未购买选手或扣签约费。'};
    },

    signSponsor: id => {
      const clubFinance = signSeasonSponsor(get(), id);
      if (!clubFinance) return false;
      set({ clubFinance });
      triggerAutoSave();
      return true;
    },

    startNextSeason: () => {
      const snapshot = get();
      if (snapshot.activeChallengersMatch) return;
      if (snapshot.historical || !snapshot.userTeamId) return;
      if (snapshot.grassroots?.tier==='challengers') {get().advanceGrassrootsSeason();return;}
      const g=snapshot.grassroots;
      let seat=g;
      if (g?.tier==='vct') {
        if (snapshot.phase!=='COMPLETED'||snapshot.activeLiveMatch||snapshot.preparation||blockedByTier2(snapshot)||hydrateCheckpoint()) return;
        const decision=grassrootsPremierDecision(snapshot);
        if (!decision) return;
        if (decision.type==='retention') {
          if (g.retention) return;
          let circuit=snapshot.challengers??createChallengers(snapshot.seasonYear,[],undefined,careerRegenIds(snapshot));
          // The opponent must come from actual regional Tier 2 results. If its
          // season wasn't watched, advance that region now, not the VCT slate.
          for (let n=0;n<24&&circuit.regions[g.region].phase!=='complete';n++) {
            const progressed=simulateChallengersRound(circuit,g.region,{level:snapshot.careerDifficulty});
            if (progressed===circuit) break;
            circuit=progressed;
          }
          const league=circuit.regions[g.region], winner=league.entries[league.ascensionWinnerId??''];
          const challenger=(canEnterAscension(winner)?winner:challengersStandings(league)
            .map(row=>league.entries[row.teamId]).find(canEnterAscension))?.team;
          const home=snapshot.teams[g.teamId];
          if (!challenger||!home||league.phase!=='complete') return;
          set({challengers:circuit,grassroots:{...g,retention:buildRetention(snapshot.seasonYear,home,challenger)}});
          triggerAutoSave();
          return;
        }
        if (decision.type==='demote') {finishGrassrootsYear(snapshot,'relegation',decision.reason);return;}
        seat=recordGrassrootsEvent({...g,seat:{...g.seat!,expiresAfter:decision.expiresAfter},retention:undefined},
          {year:snapshot.seasonYear,kind:decision.type==='extend'?'extended':'retained',detail:decision.reason});
      }
      const repair = lineupNotice(snapshot) ? (snapshot.phase === 'COMPLETED' ? repairCrisisRoster(snapshot) : null) : {};
      if (!repair) return;
      const filled = {...snapshot,...repair};
      const current = filled.phase==='COMPLETED' ? {...filled,...closeWindow(filled)} : filled;
      // Ignore a duplicate click on a just-opened season. Keep the legacy
      // programmatic first-season transition available to existing saves.
      if (current.seasonReview?.year === current.seasonYear - 1 && current.phase !== 'COMPLETED') return;
      const end = advanceTransfers(current);
      const {retiredPlayers,...growth} = settleDevelopment({ ...current, ...end });
      const graded={ ...current, ...end, ...growth };
      const released=graded.phase==='COMPLETED'?expireSeasonContracts(graded,'academy-rollover'):{};
      const state = { ...graded, ...released, userTeamId: snapshot.userTeamId };

      const nextSeasonYear = state.seasonYear + 1;
      const kickoffBrackets = generateAllKickoffBrackets(state.teams);
      const userRegion = state.teams[state.userTeamId]?.region ?? 'CN';

      const names=careerRegenIds(state);
      const freeAgents = [...state.freeAgents, ...draftMarketRookies(state.teams, nextSeasonYear,names)];
      const transferMarket = transferBook({ ...state, freeAgents, seasonYear:nextSeasonYear }, state.transferMarket, true);
      set({
        ...end,
        ...growth,
        ...released,
        freeAgents,
        ...(current.phase==='COMPLETED' ? {clubFinance:applySeasonRescue(state.clubFinance,nextSeasonYear,state.userTeamId)} : {}),
        transferMarket:current.phase==='COMPLETED'?{...transferMarket,closedWindow:nextSeasonYear+':KICKOFF'}:transferMarket,
        teams:seasonMapMasteryTeams(state.teams,state.careerDifficulty),
        seasonReview:{...growth.seasonReview,mapPoolReset:state.careerDifficulty !== 'relaxed'},
        seasonYear: nextSeasonYear,
        grassroots:seat,
        challengers:createChallengers(nextSeasonYear,[],state.challengers,names,state.careerDifficulty),
        playerHonors:retireHonoredPlayers(current.playerHonors,retiredPlayers,current.seasonYear,current.teams),coachOffice:addRetiredCoaches(current.coachOffice,retiredPlayers),
        matchReports: allMatchReports(state),
        phase: 'KICKOFF',
        currentWeek: 1,
        kickoffBrackets,
        mastersSantiago: null,
        stage1Regular: [],
        stage1Playoffs: null,
        mastersLondon: null,
        stage2TeamsGroupOverrides: {},
        stage2Regular: [],
        stage2Playoffs: null,
        championsShanghai: null,
        regularSchedule: [],
        playoffsBracket: kickoffBrackets[userRegion],
        championTeamId: null,
        migrationNotice: null,
        scrimQuota: refreshScrimQuota(state.scrimQuota),
        activeLiveMatch: null,
        lastSavedAt: null,
        preparation: undefined,
        clubhouse: resetClubhouseForNewSeason(state.clubhouse),
      });

      triggerAutoSave();
    },

    returnToLobby: () => {
      set({
        coachOffice:coachOfficeDefaults(), regenIds:undefined,phase: 'LOBBY', historical: null, activeSlotId: null, careerId: null, activeLiveMatch: null, leagueNews: [], chronicleMarks:undefined,
        grassroots:undefined,challengers:undefined,
        transferMarket: transferBook({ teams: {}, freeAgents: [] }),
        preparation: undefined, lastSavedAt: null, playerPatches: {}, matchReports: {}, seasonReview: undefined, playerHonors:undefined,
        youthAcademy: emptyAcademy(),
        teams: cloneTeamsMap(TEAMS_2026), freeAgents: cloneFreeAgents(FREE_AGENTS_2026),
      });
    },

    dismissMigrationNotice: () => {
      set({ migrationNotice: null });
    },

    trainAgent: (playerId,agent,replacement) => {
      if(hydrateCheckpoint())return {ok:false,message:'有比赛正在进行，结束后再特训。'};
      const outcome=planAgentStudy(get(),playerId,agent,replacement);
      if(!outcome.ok)return outcome;
      set(outcome.patch);triggerAutoSave();return {ok:true,message:outcome.message};
    },

    configureCoreMapCare:change=>{
      const s=get(),result=updateCoreMapCare(s,change);
      if(!result.ok)return result;
      set({scrimQuota:{...s.scrimQuota,coreCare:result.coreCare}});
      triggerAutoSave();return {ok:true,message:result.message};
    },

    trainMaps: (request) => {
      const state = get();
      if (!state.careerId || state.phase === 'LOBBY' || state.preparation || state.activeLiveMatch || hydrateCheckpoint()) return null;
      const plan = getScrimPlan(state);
      if ('reason' in plan) return null;
      const result = simulateMapTraining(state, plan, request);
      if (!result) return null;
      const { team, records } = result;
      const quota = state.scrimQuota;
      set({
        teams: { ...state.teams, [team.id]: cohesionAfterPractice(customAcademyAfterPractice(practiceTactics(team,state.seasonYear,records.length,request.start), state.seasonYear, records), records.length*(coachSkill(team,'locker')>=83?2:1)) },
        scrimQuota: { ...quota, remainingThisWeek: quota.remainingThisWeek - records.length, history: [...quota.history, ...records] },
      });
      triggerAutoSave();
      return records;
    },

    markChronicle:action=>{
      const result=updateChronicleMarks(get(),action);
      if(!result.ok)return result;
      set({chronicleMarks:result.marks});
      triggerAutoSave();
      return {ok:true,message:action.kind==='honor'?'纪念席已更新。':'高光收藏已更新。'};
    },

    commitScrimLab: (request,result) => {
      const state=get(), plan=getScrimPlan(state);
      if('reason' in plan||state.activeLiveMatch||state.activeChallengersMatch) return false;
      const current=planLab(state,plan,request);
      if(!current || savedLabReports([result]).length!==1 ||
         JSON.stringify(result)!==JSON.stringify({...current.header,results:result.results}))return false;
      // The sandbox may debit today's training allowance and store a compact receipt only.
      const quota=state.scrimQuota;
      set({scrimQuota:{...quota,remainingThisWeek:quota.remainingThisWeek-request.arms.length,
        lab:[...savedLabReports(quota.lab),result].slice(-LAB_KEEP)}});
      triggerAutoSave();
      return true;
    },

    playScrim: (request) => {
      const state = get();
      const plan = getScrimPlan(state);
      if ('reason' in plan) return null;
      const record = simulateScrim(state, plan, request);
      if (!record) return null;
      const quota = state.scrimQuota;
      const practiced=recordMapUse(plan.team,new Map([[record.mapId,0]]),false,state.careerDifficulty);
      const team = cohesionAfterPractice(customAcademyAfterPractice(practiceTactics(practiced,state.seasonYear,1,request.start), state.seasonYear, [record]), coachSkill(plan.team,'locker')>=83?2:1);
      set({ ...(team !== plan.team ? { teams: { ...state.teams, [team.id]: team } } : {}), scrimQuota: {
        ...quota, remainingThisWeek: quota.remainingThisWeek - 1, history: [...quota.history, record],
      } });
      triggerAutoSave();
      return record;
    },

    lockSkirmish: (matchId,selectedId)=>{
      const state=get();
      if(state.historical?.format!=='cups-2027'||state.phase!=='KICKOFF'||!state.kickoffBrackets)return null;
      const target=findMatchById(state,matchId);
      if(!target||target.status!=='PENDING'||target.tournamentId!=='KICKOFF'||!target.region||!target.teamAId||!target.teamBId)return null;
      if(target.skirmish)return target.skirmish;
      const a=state.teams[target.teamAId],b=state.teams[target.teamBId];
      if(!a||!b)return null;
      if(selectedId && !(state.userTeamId===a.id?a.roster:state.userTeamId===b.id?b.roster:[]).some(p=>p.id===selectedId))return null;
      const result=playSkirmish(matchId,a,b,state.userTeamId===a.id?selectedId:undefined,state.userTeamId===b.id?selectedId:undefined);
      const bracket=state.kickoffBrackets[target.region].map(m=>m.id===matchId?{...m,skirmish:result}:m);
      set({kickoffBrackets:{...state.kickoffBrackets,[target.region]:bracket},
        ...(target.region===state.teams[state.userTeamId??'']?.region?{playoffsBracket:bracket}:{})});
      triggerAutoSave();return result;
    },
    simulateMatch: (matchId, rng, prepared, recoveryScope) => {
      let state = get();
      const sameLive=liveFixture(state);
      const recovering=!!recoveryScope&&recoveryScope===liveMatchScope(state)&&(!sameLive || sameLive.matchId===matchId&&!sameLive.awaitingConfirmation);
      if ((recoveryScope&&!recovering) || (sameLive?.matchId===matchId&&!recovering)) return null;
      if(state.historical?.dynasty?.offseason) return null;
      if(state.historical&&!getActiveStageMatches(state).some(m=>m.id===matchId)) return null;
      let target = findMatchById(state, matchId);
      if (!target || target.status === 'COMPLETED') return null;
      if (!target.teamAId || !target.teamBId) return null;

      // A score-only fixture between two other clubs never creates a live
      // session. Preserve c1c7502's independent scoreboard progression
      // without closing/opening the market or touching the frozen lineup.
      const live=liveFixture(state);
      if(live&&!recovering){
        if(live.matchId===matchId||target.teamAId===state.userTeamId||target.teamBId===state.userTeamId||
          lineupNotice(state)) return null;
        const a = state.teams[target.teamAId], b = state.teams[target.teamBId];
        if (!a || !b) return null;
        const nextA = optimizeAiLineup(a), nextB = optimizeAiLineup(b);
        if (!playableFive(nextA) || !playableFive(nextB)) return null;
        if (a !== nextA || b !== nextB) {
          set({teams:{...state.teams, [a.id]:nextA, [b.id]:nextB}});
          state = get();
        }
      } else {
        if (!get().prepareLeagueMatch(matchId).ok) return null;
        state=get();
      }
      const teamA = state.teams[target.teamAId];
      const teamB = state.teams[target.teamBId];
      if (!teamA || !teamB) return null;

      if(state.historical?.format==='cups-2027'&&target.tournamentId==='KICKOFF'&&!target.skirmish){
        if(!get().lockSkirmish(matchId))return null;
        state=get();target=findMatchById(state,matchId)!;
      }
      const pool = matchPoolForCareer(state, matchId);
      if (pool.kind === 'blocked') return null;
      const draft=recovering ? undefined : prepared ?? (state.preparation?.matchId===matchId ? state.preparation : undefined);
      const replay=draft && (prepared || hasRotationDraft(draft)) ? replayMatchPreparation(state,target,draft) : undefined;
      const plans=replay && mapPlans(replay.veto,replay.drafts);
      if ((prepared || hasRotationDraft(draft)) && !plans) return null;
      const seed = fixtureSeed(state.seasonYear, target.id, teamA.id, teamB.id);
      const delegate=managedByCoach(state,'bp')&&!state.transferMarket.loan&&!plans;
      const bench=plans||delegate ? state.youthAcademy.reserves.map(r=>r.player) : [];
      const a=seriesTeam(teamA,bench), b=seriesTeam(teamB,bench);
      const simResult = simulateSeriesResult(a, b, target.bestOf, rng, {
        seed,
        mapPool: pool.kind === 'ready' ? pool.maps : state.historical?.year === 2024 && !plans ? periodPool2024(target) : undefined,
        ...(plans&&replay ? {mapDrafts:plans,bansBySide:bansFromVeto(replay.veto.vetoLog)} : {}),
        ...(delegate?{coachManagedSide:a.id===state.userTeamId?'A' as const:'B' as const}:{}),
        upperBracketAdvantageTeamA: !target.skirmish && Boolean(target.upperBracketAdvantage),
        doubleBan: !target.skirmish && target.bracketSlot === 'GF' && hasUpperFinalist(target, getActiveStageMatches(state)),
        vetoFirstSide:target.skirmish?.winner,
        reportSeed: seed,
        captureTrainingAgents:[a.id,b.id].includes(state.userTeamId??''),
      });
      const { nextState, updatedMatch } = applyCompletedMatchResult(
        state,
        matchId,
        { ...simResult, historicalMapPoolId: historicalMapResult(pool) },
      );

      const teams = a===teamA && b===teamB ? state.teams : {...state.teams,[a.id]:a,[b.id]:b};
      const matchReports = withMatchReport({...state,teams}, updatedMatch, simResult.mapResults);
      finishSeries(state, updatedMatch, {
        ...nextState,
        matchReports,
        scrimQuota: quotaAfterMatch(state, nextState, updatedMatch),
        clubhouse: applyClubhouseAfterMatch(
          state,
          nextState,
          updatedMatch,
          simResult.mapResults,
          [],
          matchReports[reportKey(state.seasonYear,matchId)],
        ),
        preparation: state.preparation?.matchId === matchId ? undefined : state.preparation,
        activeLiveMatch:
          state.activeLiveMatch?.matchId === matchId ? null : state.activeLiveMatch,
      });
      if (recovering) removeStoredCheckpoint(state,matchId);
      triggerAutoSave();
      return updatedMatch;
    },

    recordManualMatchResult: (matchId, mapResults, heatmapPoints, source = 'manual') => {
      let state = get();
      const live = liveFixture(state);
      if (live?.matchId === matchId) {
        if (!live.awaitingConfirmation || !sameResults(live.mapScoreRecords, mapResults)) return null;
        // The review can add notes, not recompute MVP, half scores or kills.
        mapResults = live.mapScoreRecords.map((score, i) => {
          const note = mapResults[i]!.coachNote;
          return note ? { ...score, coachNote: note } : score;
        });
        heatmapPoints = live.heatmapPoints;
      }
      if(state.historical?.dynasty?.offseason) return null;
      if(state.historical&&!getActiveStageMatches(state).some(m=>m.id===matchId)) return null;
      let target = findMatchById(state, matchId);
      if (!target || target.status === 'COMPLETED') return null;
      if (!target.teamAId || !target.teamBId) return null;

      const pool = matchPoolForCareer(state, matchId);
      if (!fitsStrictMapOrder(pool, mapResults.map(rec => rec.mapId), target.bestOf, false)) return null;
      const mapsNeeded = Math.ceil(target.bestOf / 2);
      let teamAMapsWon = 0;
      let teamBMapsWon = 0;

      for (const rec of mapResults) {
        if (rec.winnerId === target.teamAId) teamAMapsWon += 1;
        else if (rec.winnerId === target.teamBId) teamBMapsWon += 1;
      }

      if (teamAMapsWon < mapsNeeded && teamBMapsWon < mapsNeeded) {
        throw new Error(
          `Manual result for BO${target.bestOf} requires ${mapsNeeded} map wins`,
        );
      }

      const winnerId =
        teamAMapsWon > teamBMapsWon ? target.teamAId : target.teamBId;
      const loserId =
        winnerId === target.teamAId ? target.teamBId : target.teamAId;

      if (!get().prepareLeagueMatch(matchId).ok) return null;
      state = get();
      if(state.historical?.format==='cups-2027'&&target.tournamentId==='KICKOFF'&&!target.skirmish){
        if(!get().lockSkirmish(matchId))return null;
        state=get();target=findMatchById(state,matchId)!;
      }
      const { nextState, updatedMatch } = applyCompletedMatchResult(state, matchId, {
        teamAMapsWon,
        teamBMapsWon,
        winnerId,
        loserId,
        bansBySide:live?.matchId===matchId?live.bansBySide:undefined,
        mapResults: live?.matchId===matchId ? mapResults : mapResults.map(m=>{const {trainingAgents:_a,playerTotals:_p,review:_review,...score}=m;return score;}),
        historicalMapPoolId: historicalMapResult(pool),
      });

      const nextHeatmaps =
        heatmapPoints && heatmapPoints.length > 0
          ? {
              ...state.matchHeatmaps,
              [matchId]: {
                matchId,
                recordedAt: new Date().toISOString(),
                points: heatmapPoints,
              },
            }
          : state.matchHeatmaps;

      const matchReports = withMatchReport(state, updatedMatch, live?.matchId === matchId ? mapResults : undefined,
        live?.matchId === matchId ? live : undefined, live?.matchId === matchId ? 'simulated' : source);
      finishSeries(state, updatedMatch, {
        ...nextState,
        scrimQuota: quotaAfterMatch(state, nextState, updatedMatch),
        matchHeatmaps: nextHeatmaps,
        matchReports,
        clubhouse: applyClubhouseAfterMatch(
          state,
          nextState,
          updatedMatch,
          mapResults,
          derivePerformancesFromHeatmap(heatmapPoints ?? []),
          matchReports[reportKey(state.seasonYear,matchId)],
        ),
        preparation: state.preparation?.matchId === matchId ? undefined : state.preparation,
        activeLiveMatch:
          state.activeLiveMatch?.matchId === matchId ? null : state.activeLiveMatch,
      });
      triggerAutoSave();
      return updatedMatch;
    },

    getNextUserMatch: () => {
      const state = get();
      if (!state.userTeamId) return null;
      const ready = getActiveStageMatches(state).filter(
        (m) =>
          m.status === 'PENDING' &&
          m.teamAId !== null &&
          m.teamBId !== null &&
          (m.teamAId === state.userTeamId || m.teamBId === state.userTeamId),
      );
      ready.sort((a, b) => a.round - b.round);
      return ready[0] ?? null;
    },

    simulateNextUserMatch: (rng) => {
      const next = get().getNextUserMatch();
      if (!next) return null;
      return get().simulateMatch(next.id, rng);
    },

    simulateCurrentRound: (rng) => withAutosaveBatch(() => {
      const ready = getActiveStageMatches(get()).filter(
        (m) => m.status === 'PENDING' && m.teamAId !== null && m.teamBId !== null,
      );
      if (ready.length === 0) return [];
      const earliestRound = Math.min(...ready.map((m) => m.round));
      const targetIds = ready
        .filter((m) => m.round === earliestRound)
        .map((m) => m.id);
      if (targetIds.includes(liveFixture(get())?.matchId ?? '')) return [];

      const completed: ScheduleMatch[] = [];
      for (const id of targetIds) {
        const res = get().simulateMatch(id, rng);
        if (res) completed.push(res);
      }
      return completed;
    }),

    skipNonUserRegionMatches: (rng) => withAutosaveBatch(() => {
      const state = get();
      const userRegion =
        (state.userTeamId && state.teams[state.userTeamId]?.region) || null;
      if (!userRegion) return [];

      const completed: ScheduleMatch[] = [];
      const startPhase = state.phase;

      let guard = 0;
      while (guard < 40 && get().phase === startPhase) {
        guard += 1;
        const readyOtherRegion = getActiveStageMatches(get()).filter(
          (m) =>
            m.status === 'PENDING' &&
            m.teamAId !== null &&
            m.teamBId !== null &&
            m.region !== undefined &&
            m.region !== userRegion,
        );
        if (readyOtherRegion.length === 0) break;

        const before = completed.length;
        for (const match of readyOtherRegion) {
          const res = get().simulateMatch(match.id, rng);
          if (res) completed.push(res);
        }
        if (before === completed.length) break;
      }

      return completed;
    }),

    simulateCurrentStage: (rng) => withAutosaveBatch(() => {
      if (liveFixture(get())) return;
      const startPhase = get().phase;
      if (startPhase === 'LOBBY' || startPhase === 'COMPLETED') return;

      let guard = 0;
      while (guard < 30 && get().phase === startPhase) {
        guard += 1;
        const ready = getActiveStageMatches(get())
          .filter(
            (m) => m.status === 'PENDING' && m.teamAId !== null && m.teamBId !== null,
          )
          .sort((a, b) => a.round - b.round);

        if (ready.length === 0) break;

        const minRound = ready[0]!.round;
        const roundIds = ready
          .filter((m) => m.round === minRound)
          .map((m) => m.id);

        let advanced = false;
        for (const id of roundIds) {
          if (get().simulateMatch(id, rng)) advanced = true;
        }
        if (!advanced) break;
      }
    }),

    simulateNextRegularMatch: (rng) => {
      const state = get();
      const schedule =
        state.phase === 'STAGE_2_REGULAR' ? state.stage2Regular : state.stage1Regular;
      const pending = schedule.find((m) => m.status === 'PENDING');
      if (!pending) return null;
      return get().simulateMatch(pending.id, rng);
    },

    simulateNextUserRegularMatch: (rng) => {
      const state = get();
      if (!state.userTeamId) return get().simulateNextRegularMatch(rng);
      const schedule =
        state.phase === 'STAGE_2_REGULAR' ? state.stage2Regular : state.stage1Regular;

      const userMatch = schedule.find(
        (m) =>
          m.status === 'PENDING' &&
          (m.teamAId === state.userTeamId || m.teamBId === state.userTeamId),
      );
      if (!userMatch) return null;
      return get().simulateMatch(userMatch.id, rng);
    },

    simulateRegularRound: (round, rng) => withAutosaveBatch(() => {
      const state = get();
      const schedule =
        state.phase === 'STAGE_2_REGULAR' ? state.stage2Regular : state.stage1Regular;
      const targetRound = round ?? state.currentWeek;
      const pendingIds = schedule
        .filter((m) => m.round === targetRound && m.status === 'PENDING')
        .map((m) => m.id);
      if (pendingIds.includes(liveFixture(state)?.matchId ?? '')) return [];

      const completed: ScheduleMatch[] = [];
      for (const id of pendingIds) {
        const res = get().simulateMatch(id, rng);
        if (res) completed.push(res);
      }
      return completed;
    }),

    simulateAllRegularSeason: (rng) => withAutosaveBatch(() => {
      const state = get();
      const schedule =
        state.phase === 'STAGE_2_REGULAR' ? state.stage2Regular : state.stage1Regular;
      const pendingIds = schedule
        .filter((m) => m.status === 'PENDING')
        .map((m) => m.id);
      if (pendingIds.includes(liveFixture(state)?.matchId ?? '')) return;

      for (const id of pendingIds) {
        get().simulateMatch(id, rng);
      }
    }),

    simulateNextPlayoffMatch: (rng) => {
      const ready = getActiveStageMatches(get())
        .filter(
          (m) => m.status === 'PENDING' && m.teamAId !== null && m.teamBId !== null,
        )
        .sort((a, b) => a.round - b.round);
      const nextReady = ready[0];
      if (!nextReady) return null;
      return get().simulateMatch(nextReady.id, rng);
    },

    simulateCurrentPlayoffRound: (rng) => {
      return get().simulateCurrentRound(rng);
    },

    simulateAllPlayoffs: (rng) => {
      get().simulateCurrentStage(rng);
    },

    getGroupStandings: (region, group, stage) => careerStandings(get(), region, stage, group),

    getRegionStandings: (region, stage) => careerStandings(get(), region, stage),

    getChampionshipPointsBoard: (region) => {
      return computeChampionshipPointsBoard(championshipPointsInput(get()), region);
    },

    saveCurrentCareer: async () => {
      const state = get();
      const snapshot = createSnapshotFromState(state);
      if (!snapshot) return null;
      pendingHistory.delete(snapshot.slotId);
      const backend = await saveCareerSnapshot(snapshot);
      const slots = await listCareerSaveSlots();
      set({
        ...(liveMatchScope(get()) === liveMatchScope(state) ? { lastSavedAt: snapshot.updatedAt, storageBackend: backend } : {}),
        saveSlots: slots,
      });
      return backend;
    },

    loadCareerFromSlot: async (slotId) => {
      const saved = await loadCareerSnapshot(slotId);
      if (!saved || saved.slotId !== slotId) return false;
      if(parseHistoricalYear(slotId)===2027 || Array.isArray(saved.playerPatches?.players) && saved.playerPatches.players.some(p=>typeof p?.id==='string' && p.id.startsWith('hist-2027:'))) {
        // The save carries its own roster. The lazy catalogue supplies the edit baseline.
        try { await load2027Edition(); } catch { if(saved.playerPatches?.players.length) return false; }
      }
      const snapshot = { ...saved,
        teams: canonicalSavedAgents(saved.teams),
        freeAgents: canonicalSavedAgents(saved.freeAgents),
        preparation: canonicalSavedAgents(saved.preparation),
        customPlaybooks: canonicalSavedAgents(saved.customPlaybooks),
      };
      const slots = await listCareerSaveSlots();
      const isHistory = snapshot.version === 4 || parseHistoricalYear(slotId) !== null;
      const restored = isHistory ? restoreHistorical(snapshot) : null;
      if (isHistory && !restored) return false;
      const migrated = restored ?? { ...createInitialState(), ...migrateLoadedSnapshot(snapshot) };
      migrated.careerDifficulty = normalizeCareerDifficulty(snapshot.careerDifficulty);
      migrated.regenIds=readRegenIds(snapshot.regenIds);
      const circuit=validChallengersState(snapshot.challengers)?snapshot.challengers:undefined;
      const founded=migrated.grassroots?.tier==='challengers'&&migrated.teams[migrated.grassroots.teamId];
      const normalizedCircuit=circuit && {...circuit,regions:Object.fromEntries(
        Object.entries(circuit.regions).map(([region,league])=>[region,{...league,entries:Object.fromEntries(
          Object.entries(league.entries).map(([id,entry])=>[id,{...entry,team:{...entry.team,
            roster:entry.team.roster.map(withPlayerResidency),
            ...(entry.team.reserves?{reserves:entry.team.reserves.map(withPlayerResidency)}:{})}}]))}]),
      ) as ChallengersState['regions']};
      migrated.matchReports = readMatchReports(snapshot.matchReports);
      migrated.challengers=normalizedCircuit?.year===migrated.seasonYear?normalizedCircuit
        : createChallengers(migrated.seasonYear,founded?[grassrootsEntry(founded)]:[],
          normalizedCircuit && normalizedCircuit.year<migrated.seasonYear ? normalizedCircuit : undefined,
          careerRegenIds({...migrated,challengers:normalizedCircuit,playerHonors:snapshot.playerHonors}));
      migrated.seasonReview = normalizeSeasonReview(snapshot.seasonReview);
      migrated.leagueNews = normalizeLeagueNews(snapshot.leagueNews);
      migrated.chronicleMarks = readChronicleMarks(snapshot.chronicleMarks);
      if (migrated.migrationNotice && migrated.seasonYear !== snapshot.seasonYear) {
        // Older formats can advance to a new season on load. Keep only the verified legacy scorelines.
        migrated.matchReports = allMatchReports({
          ...createInitialState(), ...snapshot, matchReports: migrated.matchReports,
          stage1Regular: snapshot.stage1Regular ?? [], stage2Regular: snapshot.stage2Regular ?? [],
          kickoffBrackets: snapshot.kickoffBrackets ?? null,
          stage1Playoffs: snapshot.stage1Playoffs ?? null, stage2Playoffs: snapshot.stage2Playoffs ?? null,
          mastersSantiago: snapshot.mastersSantiago ?? null, mastersLondon: snapshot.mastersLondon ?? null,
          championsShanghai: snapshot.championsShanghai ?? null,
        });
      }
      migrated.playerHonors = readOrInitializeHonors(snapshot.playerHonors,migrated.matchReports);
      migrated.leagueNews = reconcileFinalsNews(migrated.leagueNews,snapshot.playerHonors,migrated.playerHonors);
      // Upgrade only this opened classic slot in memory, before applying its overlay.
      // The live checkpoint already has frozen team inputs and must resume with them.
      if (!isHistory && snapshot.classicRatingsVersion === undefined) {
        migrated.teams = Object.fromEntries(Object.entries(migrated.teams).map(([id, team]) =>
          [id, { ...team, roster: team.roster.map(migrateClassicPlayerV23) }]));
        migrated.freeAgents = migrated.freeAgents.map(migrateClassicPlayerV23);
      }
      migrated.teams = restorePlayerRegions(migrated.teams, migrated.historical?.dynasty?.openingYear);
      migrated.youthAcademy = restoreAcademy(snapshot.youthAcademy, migrated.teams, migrated.userTeamId);
      if (isHistory) {
        migrated.teams = Object.fromEntries(Object.entries(migrated.teams).map(([id, team]) =>
          [id, completeMapProfile(team)]));
      }
      migrated.globalPlayerPatches = get().globalPlayerPatches;
      // An explicitly empty pool in a new slot must not resurrect a signed player.
      if (snapshot.transferMarket) {
        migrated.freeAgents = Array.isArray(snapshot.freeAgents) ? cloneFreeAgents(snapshot.freeAgents) : [];
      } else if (isHistory) {
        // A pre-market historical save can still own a custom prospect or a re-sign option.
        migrated.freeAgents = cloneFreeAgents(Array.isArray(snapshot.freeAgents)
          ? snapshot.freeAgents.filter(p => p?.customProfile || p?.customRelease) : []);
      }
      // Slot-local only, before custom patches. Live checkpoints and finished reports stay frozen.
      if (!snapshot.rosterVersion) {
        const update = isHistory ? calibrateEdition2026 : migrateClassicPlayerV27;
        migrated.teams = Object.fromEntries(Object.entries(migrated.teams).map(([id, team]) => [id, {
          ...team, roster: team.roster.map(update),
          ...(team.reserves ? { reserves: team.reserves.map(update) } : {}),
        }]));
        migrated.freeAgents = migrated.freeAgents.map(update);
        migrated.youthAcademy.reserves = migrated.youthAcademy.reserves.map(slot => ({ ...slot, player: update(slot.player) }));
        if (!isHistory) addMissingReserve(migrated.teams, [
          ...migrated.freeAgents, ...migrated.youthAcademy.players, ...migrated.youthAcademy.reserves.map(s => s.player),
        ]);
      }

      // Latest public identity facts are slot-local and idempotent. They must also
      // reach v2.7 saves/transferred players; never replace the saved career or match.
      const restoreIdentity = (p: Player) => withPlayerResidency(restorePublishedIdentity(p));
      migrated.teams = Object.fromEntries(Object.entries(migrated.teams).map(([id, team]) => [id, {
        ...team, roster: team.roster.map(restoreIdentity),
        ...(team.reserves ? { reserves: team.reserves.map(restoreIdentity) } : {}),
      }]));
      migrated.freeAgents = migrated.freeAgents.map(restoreIdentity);
      migrated.youthAcademy.players = migrated.youthAcademy.players.map(withPlayerResidency);
      migrated.youthAcademy.reserves = migrated.youthAcademy.reserves
        .map(slot => ({ ...slot, player: restoreIdentity(slot.player) }));
      if (migrated.seasonYear === 2026) {
        const source = migrated.historical && migrated.userTeamId ? historicalStartData(migrated.userTeamId)?.teams : TEAMS_2026;
        const initial = new Map([...(source ?? []).flatMap(t => [...t.roster, ...(t.reserves ?? [])]), ...FREE_AGENTS_2026]
          .map(p => [prospectStableId(p),p]));
        const calibrate = (p: Player) => migrateOpeningProspect(p,initial.get(prospectStableId(p)),2026);
        migrated.teams = Object.fromEntries(Object.entries(migrated.teams).map(([id,team]) => [id, {
          ...team, roster: team.roster.map(calibrate), ...(team.reserves ? { reserves: team.reserves.map(calibrate) } : {}),
        }]));
        migrated.freeAgents = migrated.freeAgents.map(calibrate);
        migrated.youthAcademy.reserves = migrated.youthAcademy.reserves.map(slot => ({ ...slot, player:calibrate(slot.player) }));
      }
      let badOverlay = false;
      if (snapshot.playerPatches) {
        try {
          Object.assign(migrated, applyLibrary(migrated, readLibrary(snapshot.playerPatches, migrated)));
        } catch {
          // The optional overlay is never required to open the untouched roster in this save.
          badOverlay = true;
        }
      }
      // Run after the workshop overlay. Only ages in the live career roster
      // change; never rewrite archived reports or the match input.
      for (const [id, team] of Object.entries(migrated.teams)) {
        const safe=sanitizeMatchEntryState(team);
        migrated.teams[id] = { ...safe, roster: safe.roster.map(restorePublishedBirth),
          ...(safe.reserves ? { reserves: safe.reserves.map(restorePublishedBirth) } : {}) };
      }
      migrated.freeAgents = migrated.freeAgents.map(restorePublishedBirth);
      migrated.youthAcademy.reserves = migrated.youthAcademy.reserves
        .map(slot => ({ ...slot, player: restorePublishedBirth(slot.player) }));
      if (migrated.seasonYear !== snapshot.seasonYear || migrated.userTeamId !== snapshot.userTeamId) {
        migrated.scrimQuota = refreshScrimQuota(migrated.scrimQuota);
      }
      migrated.careerId = snapshot.careerId ?? JSON.stringify([
        'legacy', snapshot.slotId, snapshot.userTeamId, snapshot.seasonYear, snapshot.updatedAt,
      ]);
      migrated.activeChallengersMatch = restoreChallengersLive(migrated, canonicalSavedAgents(snapshot.activeChallengersMatch));
      const archived = snapshot.activeLiveMatch;
      const draft = snapshot.preparation;
      migrated.preparation = !migrated.migrationNotice && draft?.scope === liveMatchScope(migrated) &&
        getActiveStageMatches(migrated).some(game => game.status === 'PENDING' && game.id === draft.matchId)
        ? draft : undefined;
      if (!migrated.migrationNotice && archived?.isCareerMatch) {
        // An old classic archive could already contain another career's spectator match.
        const managedTeam = archived.controlledSide === 'B' ? archived.teamBId : archived.teamAId;
        migrated.activeLiveMatch = readCheckpoint(migrated, archived, isHistory || managedTeam === migrated.userTeamId);
      }

      migrated.coachOffice=normalizeCoachOffice(snapshot.coachOffice);
      const names=careerRegenIds(migrated);
      migrated.teams=Object.fromEntries(Object.entries(migrated.teams).map(([id,t])=>[id,
        {...t,headCoach:t.headCoach===null?null:normalizeHeadCoach(t.headCoach)??defaultHeadCoach(t,migrated.seasonYear,names)}]));
      migrated.transferMarket = transferBook(migrated, snapshot.transferMarket);
      if (migrated.grassroots?.tier==='challengers') migrated.clubFinance=settleGrassrootsFinance(migrated);
      if (migrated.userTeamId && snapshot.phase === 'COMPLETED' && migrated.seasonYear > snapshot.seasonYear) {
        migrated.clubFinance = applySeasonRescue(migrated.clubFinance,migrated.seasonYear,migrated.userTeamId);
        if (lineupNotice(migrated)) Object.assign(migrated,repairCrisisRoster(migrated) ?? {});
      }
      if (badOverlay) migrated.migrationNotice ??= '选手补丁无法读取，已使用存档原始阵容。';
      set({
        ...migrated,
        saveSlots: slots,
      });
      // Closing a tab can save a newer match checkpoint before the full career finishes writing.
      hydrateCheckpoint(isHistory && !snapshot.careerId);
      const upgraded = upgradeUnopenedChampions(get());
      if (upgraded && upgraded !== get().championsShanghai) set({ championsShanghai: upgraded });
      return true;
    },

    refreshSaveSlots: async () => {
      const slots = await listCareerSaveSlots();
      set({ saveSlots: slots });
      return slots;
    },

    deleteSaveSlot: async (slotId) => {
      await deleteCareerSaveSlot(slotId);
      const slots = await listCareerSaveSlots();
      set({ saveSlots: slots });
    },

    savePlaybook: (input) => {
      const id =
        input.id ??
        `pb-${newRecordId()}`;
      const entry: TacticalPlaybook = {
        ...input,
        id,
        createdAt: input.createdAt ?? new Date().toISOString(),
      };
      set((state) => {
        const exists = state.customPlaybooks.some((p) => p.id === id);
        const nextList = exists
          ? state.customPlaybooks.map((p) => (p.id === id ? entry : p))
          : [entry, ...state.customPlaybooks];
        if (!state.activeSlotId && hasLocalStorage()) {
          try {
            globalThis.localStorage.setItem(
              'vct2026_quick_playbooks',
              JSON.stringify(nextList),
            );
          } catch {
            // ignore storage errors
          }
        }
        return { customPlaybooks: nextList };
      });
      triggerAutoSave();
      return entry;
    },

    deletePlaybook: (playbookId) => {
      set((state) => {
        const nextList = state.customPlaybooks.filter((p) => p.id !== playbookId);
        if (!state.activeSlotId && hasLocalStorage()) {
          try {
            globalThis.localStorage.setItem(
              'vct2026_quick_playbooks',
              JSON.stringify(nextList),
            );
          } catch {
            // ignore storage errors
          }
        }
        return { customPlaybooks: nextList };
      });
      triggerAutoSave();
    },

    hydrateStandalonePlaybooks: () => {
      const state = get();
      if (state.activeSlotId || state.customPlaybooks.length > 0) return;
      if (!hasLocalStorage()) return;
      try {
        const raw = globalThis.localStorage.getItem('vct2026_quick_playbooks');
        if (!raw) return;
        const parsed = JSON.parse(raw) as TacticalPlaybook[];
        if (Array.isArray(parsed) && parsed.length > 0) {
          set({ customPlaybooks: parsed });
        }
      } catch {
        // ignore invalid storage payload
      }
    },

    savePreparation: async (matchId, scope, draft) => {
      const state = get();
      if (!state.activeSlotId || scope !== liveMatchScope(state) || liveFixture(state) ||
          (draft && (draft.scope !== scope || draft.matchId !== matchId)) ||
          !getActiveStageMatches(state).some(game => game.status === 'PENDING' && game.id === matchId)) return false;
      if (!draft && state.preparation?.matchId !== matchId) return true;
      if (draft && !get().prepareLeagueMatch(matchId).ok) return false;
      if (draft && hasRotationDraft(draft)) {
        const current=get(), fixture=findMatchById(current,matchId);
        if (!fixture || !replayMatchPreparation(current,fixture,draft)?.veto.completed) return false;
      }
      set({ preparation: draft });
      const backend = await get().saveCurrentCareer();
      return backend === 'indexeddb' || backend === 'localstorage';
    },

    saveActiveLiveMatch: (live, expectedScope) => {
      let state = get();
      const scope = liveMatchScope(state);
      if (expectedScope !== scope || (live.scope !== undefined && live.scope !== scope) ||
          !checkpointFitsMatch(state, live) || !canReplaceLive(state.activeLiveMatch, live)) return;
      if (live.isCareerMatch && !state.activeLiveMatch && !get().prepareLeagueMatch(live.matchId).ok) return;
      state=get();
      const binding = broadcastPool(state, live.matchId, live.isCareerMatch);
      const checkpoint = { ...live, scope, ...(binding?.official ? { historicalMapPool: binding } : {}) };
      set({ activeLiveMatch: checkpoint,
        preparation: live.isCareerMatch && live.matchId === state.preparation?.matchId ? undefined : state.preparation,
        ...(binding?.official ? {
        historicalMapPools: { ...state.historicalMapPools, [live.matchId]: binding },
      } : {}) });
      if (hasLocalStorage()) {
        try {
          globalThis.localStorage.setItem(
            activeMatchKey(state),
            JSON.stringify(checkpoint),
          );
        } catch {
          // ignore storage quota errors
        }
      }
      if (live.isCareerMatch) triggerAutoSave();
    },

    clearActiveLiveMatch: (matchId, expectedScope) => {
      const state = get();
      if (expectedScope !== liveMatchScope(state)) return;
      const current = state.activeLiveMatch;
      if (current && current.matchId !== matchId) return;
      set({ activeLiveMatch: null });
      removeStoredCheckpoint(state, matchId);
      if (current?.isCareerMatch) triggerAutoSave();
    },

    hydrateActiveLiveMatch: () => hydrateCheckpoint(),

    prepareChallengersMatch: matchId => {
      const state = get();
      const active = restoreChallengersLive(state, state.activeChallengersMatch);
      if (active) return active.fixture.id === matchId ? { ok: true, message: '继续次级联赛对局。' }
        : { ok: false, message: '请先完成挂起的次级联赛对局。' };
      const circuit = moveTier2World(state);
      if (!grassrootsFive(state,circuit))
        return {ok:false,message:'草根队需要五名合法首发，请先补齐或核对名单。'};
      const next = prepareChallengersLive({...state,challengers:circuit}, matchId);
      if (!next) return { ok: false, message: '本场不可开赛。请回到次级联赛，选择我队下一场有效赛程。' };
      set({ challengers:circuit, activeChallengersMatch: next });
      triggerAutoSave();
      return { ok: true, message: '已进入次级联赛备战。' };
    },

    saveChallengersPreparation: async (scope, draft) => {
      const active = restoreChallengersLive(get(), get().activeChallengersMatch);
      if (!active || active.scope !== scope || active.checkpoint ||
          (draft && (draft.scope !== scope || draft.matchId !== active.fixture.id))) return false;
      set({ activeChallengersMatch: { ...active, preparation: draft } });
      const backend = await get().saveCurrentCareer();
      return backend === 'indexeddb' || backend === 'localstorage';
    },

    saveChallengersCheckpoint: (scope, live) => {
      const active = restoreChallengersLive(get(), get().activeChallengersMatch);
      if (!active || active.scope !== scope || active.checkpoint?.awaitingConfirmation ||
          !challengersCheckpointFits(active, live)) return;
      set({ activeChallengersMatch: { ...active, preparation: undefined, checkpoint: { ...live, scope } } });
      triggerAutoSave();
    },

    confirmChallengersResult: (scope, scores) => {
      const state = get(), active = state.activeChallengersMatch;
      if (!active || active.scope !== scope) return false;
      const next = settleLiveChallengers(state, active, scores);
      if (!next) return false;
      set({ ...awardAcademyChallengers(state,next), ...afterChallengersResult(state,next),
        challengers: next, activeChallengersMatch: undefined });
      maintainCoreAfterRound(state);
      triggerAutoSave();
      return true;
    },

    resetStore: () => {
      removeStoredCheckpoint(get());
      set(createInitialState());
    },
  };
});

/**
 * 向引擎注入「本场运行时属性修正」来源。
 * 引擎侧只读取修正值，不写回 Player 基础属性；未建立更衣室记录的队伍（如 AI 队）
 * 返回空对象，引擎行为与现状完全一致。
 */
setMoraleModifierProvider(({ teamId, playerIds }) => {
  const state = useCareerStore.getState();
  if (parseHistoricalYear(teamId)) return {};
  const team = state.clubhouse.teams[teamId];
  if (!team) return {};
  const modifiers: Record<string, MoraleAttributeModifiers> = {};
  for (const playerId of playerIds) {
    const player = state.clubhouse.players[playerId];
    if (!player) continue;
    modifiers[playerId] = computeMoraleAttributeModifiers({
      morale: player.morale,
      form: player.form,
      chemistry: team.chemistry,
    });
  }
  return modifiers;
});
