import { create } from 'zustand';
import { FREE_AGENTS_2026, TEAMS_2026, cloneTeamsMap } from '../data';
import type {
  CareerPhase,
  CareerSaveSnapshot,
  ClubFinanceState,
  MapScoreRecord,
  MatchHeatmapRecord,
  Player,
  RegionId,
  SaveSlotMeta,
  ScheduleMatch,
  ScrimQuotaState,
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
  computeRegionStandings,
  generateRegularSeasonSchedule,
  generateTop8PlayoffsBracket,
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
  returnToLobby: () => void;
  simulateMatch: (matchId: string, rng?: RandomFn) => ScheduleMatch | null;
  recordManualMatchResult: (
    matchId: string,
    mapResults: MapScoreRecord[],
  ) => ScheduleMatch | null;
  simulateNextRegularMatch: (rng?: RandomFn) => ScheduleMatch | null;
  simulateRegularRound: (round?: number, rng?: RandomFn) => ScheduleMatch[];
  simulateAllRegularSeason: (rng?: RandomFn) => void;
  simulateNextPlayoffMatch: (rng?: RandomFn) => ScheduleMatch | null;
  simulateAllPlayoffs: (rng?: RandomFn) => void;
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
    version: 1,
    slotId: state.activeSlotId,
    seasonYear: state.seasonYear,
    phase: state.phase,
    userTeamId: state.userTeamId,
    currentWeek: state.currentWeek,
    teams: state.teams,
    regularSchedule: state.regularSchedule,
    playoffsBracket: state.playoffsBracket,
    championTeamId: state.championTeamId,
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
  if (pending.length === 0) return 3;
  return Math.min(...pending.map((m) => m.round));
}

function applyCompletedMatchResult(
  state: CareerState,
  matchId: string,
  outcome: {
    teamAMapsWon: number;
    teamBMapsWon: number;
    winnerId: string;
    mapResults: MapScoreRecord[];
  },
): { nextState: Partial<CareerState>; updatedMatch: ScheduleMatch } {
  const completedAt = new Date().toISOString();
  const isRegular = state.regularSchedule.some((m) => m.id === matchId);

  if (isRegular) {
    let updatedMatch: ScheduleMatch | null = null;
    const nextRegular = state.regularSchedule.map((match) => {
      if (match.id !== matchId) return match;
      updatedMatch = {
        ...match,
        status: 'COMPLETED',
        teamAMapsWon: outcome.teamAMapsWon,
        teamBMapsWon: outcome.teamBMapsWon,
        winnerId: outcome.winnerId,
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
    updatedPlayoffMatch = {
      ...match,
      status: 'COMPLETED',
      teamAMapsWon: outcome.teamAMapsWon,
      teamBMapsWon: outcome.teamBMapsWon,
      winnerId: outcome.winnerId,
      mapResults: outcome.mapResults,
      completedAt,
    };
    return updatedPlayoffMatch;
  });

  if (!updatedPlayoffMatch) {
    throw new Error(`Match ${matchId} not found in playoffs bracket`);
  }

  const propagated = propagateBracketWinners(nextRawBracket);
  const grandFinal = propagated.find((m) => m.bracketSlot === 'F1');
  const championTeamId =
    grandFinal?.status === 'COMPLETED' ? grandFinal.winnerId : state.championTeamId;

  return {
    updatedMatch: updatedPlayoffMatch,
    nextState: {
      playoffsBracket: propagated,
      championTeamId,
      phase: championTeamId ? 'COMPLETED' : 'INTERNATIONAL_PLAYOFFS',
    },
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
        clubFinance: buildInitialClubFinance(selectedTeam.budget),
        scrimQuota: buildInitialScrimQuota(),
        freeAgents: FREE_AGENTS_2026.map((fa) => ({ ...fa, agentPool: [...fa.agentPool] })),
        customPlaybooks: [],
        matchHeatmaps: {},
      });

      triggerAutoSave();
    },

    returnToLobby: () => {
      set({ phase: 'LOBBY' });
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

      const simResult = simulateSeriesResult(teamA, teamB, target.bestOf, rng);
      const { nextState, updatedMatch } = applyCompletedMatchResult(
        state,
        matchId,
        simResult,
      );

      set(nextState);
      triggerAutoSave();
      return updatedMatch;
    },

    recordManualMatchResult: (matchId, mapResults) => {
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

      const { nextState, updatedMatch } = applyCompletedMatchResult(state, matchId, {
        teamAMapsWon,
        teamBMapsWon,
        winnerId,
        mapResults,
      });

      set(nextState);
      triggerAutoSave();
      return updatedMatch;
    },

    simulateNextRegularMatch: (rng = Math.random) => {
      const state = get();
      const pending = state.regularSchedule.find((m) => m.status === 'PENDING');
      if (!pending) return null;
      return get().simulateMatch(pending.id, rng);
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
      const nextReady = get().playoffsBracket.find(
        (m) => m.status === 'PENDING' && m.teamAId !== null && m.teamBId !== null,
      );
      if (!nextReady) return null;
      return get().simulateMatch(nextReady.id, rng);
    },

    simulateAllPlayoffs: (rng = Math.random) => {
      // Simulate round by round (QF -> SF -> F1) so downstream slots populate cleanly
      for (const round of [1, 2, 3]) {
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

      set({
        activeSlotId: snapshot.slotId,
        seasonYear: snapshot.seasonYear,
        phase: snapshot.phase === 'LOBBY' ? 'REGULAR_SEASON' : snapshot.phase,
        userTeamId: snapshot.userTeamId,
        currentWeek: snapshot.currentWeek,
        teams: snapshot.teams,
        regularSchedule: snapshot.regularSchedule,
        playoffsBracket: snapshot.playoffsBracket,
        championTeamId: snapshot.championTeamId,
        clubFinance: snapshot.clubFinance,
        scrimQuota: snapshot.scrimQuota,
        freeAgents: snapshot.freeAgents,
        customPlaybooks: snapshot.customPlaybooks,
        matchHeatmaps: snapshot.matchHeatmaps,
        saveSlots: slots,
        lastSavedAt: snapshot.updatedAt,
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
