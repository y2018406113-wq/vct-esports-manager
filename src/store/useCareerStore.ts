import { create } from 'zustand';
import { FREE_AGENTS_2026, TEAMS_2026, TEAMS_BY_ID, cloneTeamsMap } from '../data';
import type {
  CareerPhase,
  CareerSaveSnapshot,
  ChampionshipRecord,
  ClubFinanceState,
  HeatmapKillPoint,
  MapScoreRecord,
  MatchHeatmapRecord,
  Player,
  RegionId,
  SaveSlotMeta,
  ScheduleMatch,
  ScrimQuotaState,
  SeasonGroup,
  StandingRow,
  TacticalPlaybook,
  Team,
} from '../types';
import {
  type StorageBackendKind,
  deleteCareerSaveSlot,
  listCareerSaveSlots,
  loadCareerSnapshot,
  saveCareerSnapshot,
} from './storage';
import {
  type RandomFn,
  computeGroupStandings,
  computeRegionStandings,
  generateRegularSeasonSchedule,
  generateTop8PlayoffsBracket,
  isDoubleEliminationBracket,
  propagateBracketWinners,
  simulateSeriesResult,
} from './tournamentEngine';

export interface CareerState {
  activeSlotId: string | null;
  seasonYear: number;
  phase: CareerPhase;
  userTeamId: string | null;
  currentWeek: number;
  teams: Record<string, Team>;
  regularSchedule: ScheduleMatch[];
  playoffsBracket: ScheduleMatch[];
  championTeamId: string | null;
  championshipHistory: ChampionshipRecord[];
  migrationNotice: string | null;

  // Phase 4 & 5 reserved club operation fields
  clubFinance: ClubFinanceState;
  scrimQuota: ScrimQuotaState;
  freeAgents: Player[];
  customPlaybooks: TacticalPlaybook[];
  matchHeatmaps: Record<string, MatchHeatmapRecord>;

  // Persistence state
  saveSlots: SaveSlotMeta[];
  lastSavedAt: string | null;
  storageBackend: StorageBackendKind | null;
}

export interface CareerActions {
  startNewCareer: (teamId: string, slotId?: string) => void;
  startNextSeason: () => void;
  returnToLobby: () => void;
  dismissMigrationNotice: () => void;
  simulateMatch: (matchId: string, rng?: RandomFn) => ScheduleMatch | null;
  recordManualMatchResult: (
    matchId: string,
    mapResults: MapScoreRecord[],
    heatmapPoints?: HeatmapKillPoint[],
  ) => ScheduleMatch | null;
  simulateNextRegularMatch: (rng?: RandomFn) => ScheduleMatch | null;
  simulateNextUserRegularMatch: (rng?: RandomFn) => ScheduleMatch | null;
  simulateRegularRound: (round?: number, rng?: RandomFn) => ScheduleMatch[];
  simulateAllRegularSeason: (rng?: RandomFn) => void;
  simulateNextPlayoffMatch: (rng?: RandomFn) => ScheduleMatch | null;
  simulateCurrentPlayoffRound: (rng?: RandomFn) => ScheduleMatch[];
  simulateAllPlayoffs: (rng?: RandomFn) => void;
  getGroupStandings: (region: RegionId, group: SeasonGroup) => StandingRow[];
  getRegionStandings: (region: RegionId) => StandingRow[];
  saveCurrentCareer: () => Promise<StorageBackendKind | null>;
  loadCareerFromSlot: (slotId: string) => Promise<boolean>;
  refreshSaveSlots: () => Promise<SaveSlotMeta[]>;
  deleteSaveSlot: (slotId: string) => Promise<void>;
  resetStore: () => void;
}

export type CareerStore = CareerState & CareerActions;

function buildInitialClubFinance(initialBalance: number): ClubFinanceState {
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
        note: '2026 VCT 联赛席位与主赞助商启动预算',
      },
    ],
  };
}

function buildInitialScrimQuota(): ScrimQuotaState {
  return {
    remainingThisWeek: 3,
    maxPerWeek: 3,
    history: [],
  };
}

function createInitialState(): CareerState {
  return {
    activeSlotId: null,
    seasonYear: 2026,
    phase: 'LOBBY',
    userTeamId: null,
    currentWeek: 1,
    teams: cloneTeamsMap(TEAMS_2026),
    regularSchedule: [],
    playoffsBracket: [],
    championTeamId: null,
    championshipHistory: [],
    migrationNotice: null,
    clubFinance: buildInitialClubFinance(0),
    scrimQuota: buildInitialScrimQuota(),
    freeAgents: FREE_AGENTS_2026.map((fa) => ({ ...fa, agentPool: [...fa.agentPool] })),
    customPlaybooks: [],
    matchHeatmaps: {},
    saveSlots: [],
    lastSavedAt: null,
    storageBackend: null,
  };
}

function createSnapshotFromState(state: CareerState): CareerSaveSnapshot | null {
  if (!state.activeSlotId) return null;
  return {
    version: 2,
    slotId: state.activeSlotId,
    seasonYear: state.seasonYear,
    phase: state.phase,
    userTeamId: state.userTeamId,
    currentWeek: state.currentWeek,
    teams: state.teams,
    regularSchedule: state.regularSchedule,
    playoffsBracket: state.playoffsBracket,
    championTeamId: state.championTeamId,
    championshipHistory: state.championshipHistory,
    clubFinance: state.clubFinance,
    scrimQuota: state.scrimQuota,
    freeAgents: state.freeAgents,
    customPlaybooks: state.customPlaybooks,
    matchHeatmaps: state.matchHeatmaps,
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

function resolveMatchLoser(match: ScheduleMatch | undefined): string | null {
  if (!match || match.status !== 'COMPLETED' || !match.winnerId) return null;
  if (match.loserId) return match.loserId;
  if (match.teamAId && match.winnerId === match.teamAId) return match.teamBId;
  if (match.teamBId && match.winnerId === match.teamBId) return match.teamAId;
  return null;
}

function resolveUserPlayoffPlacement(
  userTeamId: string | null,
  bracket: ScheduleMatch[],
  championTeamId: string,
): string {
  if (!userTeamId) return '观赛模式';
  if (userTeamId === championTeamId) return '世界冠军 (1st)';

  const gf = bracket.find((m) => m.bracketSlot === 'GF');
  if (resolveMatchLoser(gf) === userTeamId) return '世界亚军 (2nd)';

  const lbF = bracket.find((m) => m.bracketSlot === 'LB_F');
  if (resolveMatchLoser(lbF) === userTeamId) return '世界季军 (3rd)';

  const lbSf = bracket.find((m) => m.bracketSlot === 'LB_SF');
  if (resolveMatchLoser(lbSf) === userTeamId) return '世界四强 (4th)';

  const lbQfLosers = bracket
    .filter((m) => m.bracketSlot === 'LB_QF1' || m.bracketSlot === 'LB_QF2')
    .map(resolveMatchLoser);
  if (lbQfLosers.includes(userTeamId)) return '世界六强 (5-6th)';

  const lbR1Losers = bracket
    .filter((m) => m.bracketSlot === 'LB_R1_1' || m.bracketSlot === 'LB_R1_2')
    .map(resolveMatchLoser);
  if (lbR1Losers.includes(userTeamId)) return '世界八强 (7-8th)';

  return '赛区常规赛';
}

function buildChampionshipRecord(
  state: CareerState,
  propagatedBracket: ScheduleMatch[],
  grandFinal: ScheduleMatch,
  completedAt: string,
): ChampionshipRecord | null {
  const championTeamId = grandFinal.winnerId;
  if (!championTeamId) return null;

  const championTeam = state.teams[championTeamId];
  if (!championTeam) return null;

  const runnerUpTeamId = resolveMatchLoser(grandFinal);
  const lbFinal = propagatedBracket.find((m) => m.bracketSlot === 'LB_F');
  const thirdPlaceTeamId = resolveMatchLoser(lbFinal);
  const lastMap = grandFinal.mapResults[grandFinal.mapResults.length - 1];

  return {
    seasonYear: state.seasonYear,
    championTeamId,
    championName: championTeam.name,
    championShortName: championTeam.shortName,
    runnerUpTeamId,
    thirdPlaceTeamId,
    mvpPlayerId: lastMap?.mvpPlayerId ?? null,
    userTeamId: state.userTeamId,
    userPlacement: resolveUserPlayoffPlacement(
      state.userTeamId,
      propagatedBracket,
      championTeamId,
    ),
    recordedAt: completedAt,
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
  },
): { nextState: Partial<CareerState>; updatedMatch: ScheduleMatch } {
  const completedAt = new Date().toISOString();
  const isRegular = state.regularSchedule.some((m) => m.id === matchId);

  if (isRegular) {
    let updatedMatch: ScheduleMatch | null = null;
    const nextRegular = state.regularSchedule.map((match) => {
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
        mapResults: outcome.mapResults,
        completedAt,
      };
      return updatedMatch;
    });

    if (!updatedMatch) {
      throw new Error(`Match ${matchId} not found in regular schedule`);
    }

    const allRegularDone = nextRegular.every((m) => m.status === 'COMPLETED');
    const nextBracket = allRegularDone
      ? generateTop8PlayoffsBracket(state.teams, nextRegular)
      : state.playoffsBracket;

    return {
      updatedMatch,
      nextState: {
        regularSchedule: nextRegular,
        currentWeek: deriveCurrentWeek(nextRegular),
        playoffsBracket: nextBracket,
        phase: allRegularDone ? 'INTERNATIONAL_PLAYOFFS' : 'REGULAR_SEASON',
      },
    };
  }

  let updatedPlayoffMatch: ScheduleMatch | null = null;
  const nextRawBracket = state.playoffsBracket.map((match) => {
    if (match.id !== matchId) return match;
    const derivedLoserId =
      outcome.loserId ??
      (outcome.winnerId === match.teamAId ? match.teamBId : match.teamAId);
    updatedPlayoffMatch = {
      ...match,
      status: 'COMPLETED',
      teamAMapsWon: outcome.teamAMapsWon,
      teamBMapsWon: outcome.teamBMapsWon,
      winnerId: outcome.winnerId,
      loserId: derivedLoserId,
      mapResults: outcome.mapResults,
      completedAt,
    };
    return updatedPlayoffMatch;
  });

  if (!updatedPlayoffMatch) {
    throw new Error(`Match ${matchId} not found in playoffs bracket`);
  }

  const propagated = propagateBracketWinners(nextRawBracket);
  const grandFinal = propagated.find((m) => m.bracketSlot === 'GF');
  const championTeamId =
    grandFinal?.status === 'COMPLETED' ? grandFinal.winnerId : state.championTeamId;

  let nextHistory = state.championshipHistory;
  if (
    grandFinal?.status === 'COMPLETED' &&
    championTeamId &&
    !state.championshipHistory.some((item) => item.seasonYear === state.seasonYear)
  ) {
    const record = buildChampionshipRecord(state, propagated, grandFinal, completedAt);
    if (record) {
      nextHistory = [...state.championshipHistory, record];
    }
  }

  return {
    updatedMatch: updatedPlayoffMatch,
    nextState: {
      playoffsBracket: propagated,
      championTeamId,
      championshipHistory: nextHistory,
      phase: championTeamId ? 'COMPLETED' : 'INTERNATIONAL_PLAYOFFS',
    },
  };
}

function mergeTeamsWithDefaults(
  savedTeams: Record<string, Team> | undefined,
): Record<string, Team> {
  const baseTeams = cloneTeamsMap(TEAMS_2026);
  if (!savedTeams) return baseTeams;

  for (const [id, savedTeam] of Object.entries(savedTeams)) {
    const fallback = TEAMS_BY_ID[id];
    baseTeams[id] = {
      ...savedTeam,
      group: savedTeam.group ?? fallback?.group ?? 'Alpha',
      mapMastery: { ...(fallback?.mapMastery ?? {}), ...savedTeam.mapMastery },
      roster: savedTeam.roster.map((player) => ({
        ...player,
        agentPool: [...player.agentPool],
      })),
    };
  }
  return baseTeams;
}

function migrateLoadedSnapshot(
  snapshot: CareerSaveSnapshot,
): Partial<CareerState> {
  const mergedTeams = mergeTeamsWithDefaults(snapshot.teams);
  const resolvedUserTeamId =
    snapshot.userTeamId && mergedTeams[snapshot.userTeamId]
      ? snapshot.userTeamId
      : TEAMS_2026[0]!.id;

  const existingHistory: ChampionshipRecord[] = [...(snapshot.championshipHistory ?? [])];
  if (
    snapshot.phase === 'COMPLETED' &&
    snapshot.championTeamId &&
    mergedTeams[snapshot.championTeamId] &&
    !existingHistory.some((r) => r.seasonYear === snapshot.seasonYear)
  ) {
    const champ = mergedTeams[snapshot.championTeamId]!;
    existingHistory.push({
      seasonYear: snapshot.seasonYear,
      championTeamId: champ.id,
      championName: champ.name,
      championShortName: champ.shortName,
      runnerUpTeamId: null,
      thirdPlaceTeamId: null,
      mvpPlayerId: null,
      userTeamId: resolvedUserTeamId,
      userPlacement:
        resolvedUserTeamId === champ.id ? '世界冠军 (1st)' : '历史赛季归档',
      recordedAt: snapshot.updatedAt ?? new Date().toISOString(),
    });
  }

  const savedTeamCount = Object.keys(snapshot.teams ?? {}).length;
  const hasValidRegularSchedule =
    Array.isArray(snapshot.regularSchedule) &&
    snapshot.regularSchedule.length === 120;
  const hasValidPlayoffs =
    snapshot.playoffsBracket.length === 0 ||
    isDoubleEliminationBracket(snapshot.playoffsBracket);

  const needsMigration =
    snapshot.version === 1 ||
    savedTeamCount < 48 ||
    !hasValidRegularSchedule ||
    !hasValidPlayoffs;

  if (needsMigration) {
    const nextYear =
      snapshot.phase === 'COMPLETED'
        ? snapshot.seasonYear + 1
        : snapshot.seasonYear || 2026;
    const freshSchedule = generateRegularSeasonSchedule(mergedTeams);

    return {
      activeSlotId: snapshot.slotId,
      seasonYear: nextYear,
      phase: 'REGULAR_SEASON',
      userTeamId: resolvedUserTeamId,
      currentWeek: 1,
      teams: mergedTeams,
      regularSchedule: freshSchedule,
      playoffsBracket: [],
      championTeamId: null,
      championshipHistory: existingHistory,
      migrationNotice:
        '检测到旧版（16 队或单败淘汰）存档，已自动安全迁移至 48 队 Alpha/Omega 分组与 8 强双败新赛制，俱乐部信息与历史冠军记录已保留。',
      clubFinance:
        snapshot.clubFinance ??
        buildInitialClubFinance(mergedTeams[resolvedUserTeamId]?.budget ?? 600000),
      scrimQuota: snapshot.scrimQuota ?? buildInitialScrimQuota(),
      freeAgents:
        snapshot.freeAgents && snapshot.freeAgents.length > 0
          ? snapshot.freeAgents
          : FREE_AGENTS_2026.map((fa) => ({ ...fa, agentPool: [...fa.agentPool] })),
      customPlaybooks: snapshot.customPlaybooks ?? [],
      matchHeatmaps: snapshot.matchHeatmaps ?? {},
      lastSavedAt: snapshot.updatedAt,
    };
  }

  return {
    activeSlotId: snapshot.slotId,
    seasonYear: snapshot.seasonYear,
    phase: snapshot.phase === 'LOBBY' ? 'REGULAR_SEASON' : snapshot.phase,
    userTeamId: resolvedUserTeamId,
    currentWeek: snapshot.currentWeek,
    teams: mergedTeams,
    regularSchedule: snapshot.regularSchedule,
    playoffsBracket: snapshot.playoffsBracket,
    championTeamId: snapshot.championTeamId,
    championshipHistory: existingHistory,
    migrationNotice: null,
    clubFinance:
      snapshot.clubFinance ??
      buildInitialClubFinance(mergedTeams[resolvedUserTeamId]?.budget ?? 600000),
    scrimQuota: snapshot.scrimQuota ?? buildInitialScrimQuota(),
    freeAgents:
      snapshot.freeAgents ??
      FREE_AGENTS_2026.map((fa) => ({ ...fa, agentPool: [...fa.agentPool] })),
    customPlaybooks: snapshot.customPlaybooks ?? [],
    matchHeatmaps: snapshot.matchHeatmaps ?? {},
    lastSavedAt: snapshot.updatedAt,
  };
}

export const useCareerStore = create<CareerStore>((set, get) => {
  const triggerAutoSave = () => {
    const snapshot = createSnapshotFromState(get());
    if (!snapshot) return;
    void saveCareerSnapshot(snapshot)
      .then(async (backend) => {
        const slots = await listCareerSaveSlots();
        set({
          lastSavedAt: snapshot.updatedAt,
          storageBackend: backend,
          saveSlots: slots,
        });
      })
      .catch(() => {
        // Non-blocking background persistence
      });
  };

  return {
    ...createInitialState(),

    startNewCareer: (teamId, slotId) => {
      const freshTeams = cloneTeamsMap(TEAMS_2026);
      const selectedTeam = freshTeams[teamId];
      if (!selectedTeam) {
        throw new Error(`Unknown teamId: ${teamId}`);
      }

      const regularSchedule = generateRegularSeasonSchedule(freshTeams);
      const resolvedSlotId = slotId ?? `slot-${teamId}-${Date.now()}`;

      set({
        activeSlotId: resolvedSlotId,
        seasonYear: 2026,
        phase: 'REGULAR_SEASON',
        userTeamId: teamId,
        currentWeek: 1,
        teams: freshTeams,
        regularSchedule,
        playoffsBracket: [],
        championTeamId: null,
        championshipHistory: [],
        migrationNotice: null,
        clubFinance: buildInitialClubFinance(selectedTeam.budget),
        scrimQuota: buildInitialScrimQuota(),
        freeAgents: FREE_AGENTS_2026.map((fa) => ({ ...fa, agentPool: [...fa.agentPool] })),
        customPlaybooks: [],
        matchHeatmaps: {},
      });

      triggerAutoSave();
    },

    startNextSeason: () => {
      const state = get();
      if (!state.userTeamId) return;

      const nextSeasonYear = state.seasonYear + 1;
      const regularSchedule = generateRegularSeasonSchedule(state.teams);

      set({
        seasonYear: nextSeasonYear,
        phase: 'REGULAR_SEASON',
        currentWeek: 1,
        regularSchedule,
        playoffsBracket: [],
        championTeamId: null,
        migrationNotice: null,
        scrimQuota: {
          ...state.scrimQuota,
          remainingThisWeek: state.scrimQuota.maxPerWeek,
        },
      });

      triggerAutoSave();
    },

    returnToLobby: () => {
      set({ phase: 'LOBBY' });
    },

    dismissMigrationNotice: () => {
      set({ migrationNotice: null });
    },

    simulateMatch: (matchId, rng = Math.random) => {
      const state = get();
      const target =
        state.regularSchedule.find((m) => m.id === matchId) ??
        state.playoffsBracket.find((m) => m.id === matchId);

      if (!target || target.status === 'COMPLETED') return null;
      if (!target.teamAId || !target.teamBId) return null;

      const teamA = state.teams[target.teamAId];
      const teamB = state.teams[target.teamBId];
      if (!teamA || !teamB) return null;

      const simResult = simulateSeriesResult(teamA, teamB, target.bestOf, rng, {
        upperBracketAdvantageTeamA: Boolean(target.upperBracketAdvantage),
      });
      const { nextState, updatedMatch } = applyCompletedMatchResult(
        state,
        matchId,
        simResult,
      );

      set(nextState);
      triggerAutoSave();
      return updatedMatch;
    },

    recordManualMatchResult: (matchId, mapResults, heatmapPoints) => {
      const state = get();
      const target =
        state.regularSchedule.find((m) => m.id === matchId) ??
        state.playoffsBracket.find((m) => m.id === matchId);

      if (!target || target.status === 'COMPLETED') return null;
      if (!target.teamAId || !target.teamBId) return null;

      const mapsNeeded = Math.ceil(target.bestOf / 2);
      let teamAMapsWon = 0;
      let teamBMapsWon = 0;

      for (const rec of mapResults) {
        if (rec.winnerId === target.teamAId) {
          teamAMapsWon += 1;
        } else if (rec.winnerId === target.teamBId) {
          teamBMapsWon += 1;
        }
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

      const { nextState, updatedMatch } = applyCompletedMatchResult(state, matchId, {
        teamAMapsWon,
        teamBMapsWon,
        winnerId,
        loserId,
        mapResults,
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

      set({
        ...nextState,
        matchHeatmaps: nextHeatmaps,
      });
      triggerAutoSave();
      return updatedMatch;
    },

    simulateNextRegularMatch: (rng = Math.random) => {
      const state = get();
      const pending = state.regularSchedule.find((m) => m.status === 'PENDING');
      if (!pending) return null;
      return get().simulateMatch(pending.id, rng);
    },

    simulateNextUserRegularMatch: (rng = Math.random) => {
      const state = get();
      if (!state.userTeamId) return get().simulateNextRegularMatch(rng);

      const userMatch = state.regularSchedule.find(
        (m) =>
          m.status === 'PENDING' &&
          (m.teamAId === state.userTeamId || m.teamBId === state.userTeamId),
      );
      if (!userMatch) return null;
      return get().simulateMatch(userMatch.id, rng);
    },

    simulateRegularRound: (round, rng = Math.random) => {
      const state = get();
      const targetRound = round ?? state.currentWeek;
      const pendingIds = state.regularSchedule
        .filter((m) => m.round === targetRound && m.status === 'PENDING')
        .map((m) => m.id);

      const completed: ScheduleMatch[] = [];
      for (const id of pendingIds) {
        const res = get().simulateMatch(id, rng);
        if (res) completed.push(res);
      }
      return completed;
    },

    simulateAllRegularSeason: (rng = Math.random) => {
      const pendingIds = get()
        .regularSchedule.filter((m) => m.status === 'PENDING')
        .map((m) => m.id);

      for (const id of pendingIds) {
        get().simulateMatch(id, rng);
      }
    },

    simulateNextPlayoffMatch: (rng = Math.random) => {
      const ready = get()
        .playoffsBracket.filter(
          (m) => m.status === 'PENDING' && m.teamAId !== null && m.teamBId !== null,
        )
        .sort((a, b) => a.round - b.round);
      const nextReady = ready[0];
      if (!nextReady) return null;
      return get().simulateMatch(nextReady.id, rng);
    },

    simulateCurrentPlayoffRound: (rng = Math.random) => {
      const ready = get().playoffsBracket.filter(
        (m) => m.status === 'PENDING' && m.teamAId !== null && m.teamBId !== null,
      );
      if (ready.length === 0) return [];

      const earliestRound = Math.min(...ready.map((m) => m.round));
      const targetIds = ready
        .filter((m) => m.round === earliestRound)
        .map((m) => m.id);

      const completed: ScheduleMatch[] = [];
      for (const id of targetIds) {
        const res = get().simulateMatch(id, rng);
        if (res) completed.push(res);
      }
      return completed;
    },

    simulateAllPlayoffs: (rng = Math.random) => {
      for (const round of [1, 2, 3, 4, 5, 6]) {
        const roundIds = get()
          .playoffsBracket.filter(
            (m) =>
              m.round === round &&
              m.status === 'PENDING' &&
              m.teamAId !== null &&
              m.teamBId !== null,
          )
          .map((m) => m.id);

        for (const id of roundIds) {
          get().simulateMatch(id, rng);
        }
      }
    },

    getGroupStandings: (region, group) => {
      const state = get();
      return computeGroupStandings(region, group, state.teams, state.regularSchedule);
    },

    getRegionStandings: (region) => {
      const state = get();
      return computeRegionStandings(region, state.teams, state.regularSchedule);
    },

    saveCurrentCareer: async () => {
      const snapshot = createSnapshotFromState(get());
      if (!snapshot) return null;
      const backend = await saveCareerSnapshot(snapshot);
      const slots = await listCareerSaveSlots();
      set({
        lastSavedAt: snapshot.updatedAt,
        storageBackend: backend,
        saveSlots: slots,
      });
      return backend;
    },

    loadCareerFromSlot: async (slotId) => {
      const snapshot = await loadCareerSnapshot(slotId);
      if (!snapshot) return false;
      const slots = await listCareerSaveSlots();
      const migrated = migrateLoadedSnapshot(snapshot);

      set({
        ...migrated,
        saveSlots: slots,
      });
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

    resetStore: () => {
      set(createInitialState());
    },
  };
});
