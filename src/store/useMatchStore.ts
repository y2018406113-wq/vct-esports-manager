import { create } from 'zustand';
import type {
  ActiveUtilityInstance,
  Bo3ProgressState,
  CommentaryEntry,
  DroppedWeapon,
  KillFeedEvent,
  LivePlayerState,
  LiveRoundState,
  MapId,
  MatchPhase,
  MicroCommandType,
  Point2D,
  SimSpeed,
  TacticalMarker,
  TacticalTimeoutState,
  TeamSide,
  TimeoutBuffType,
} from '../types';

export interface MatchState {
  matchId: string | null;
  teamAId: string | null;
  teamBId: string | null;
  phase: MatchPhase;
  simSpeed: SimSpeed;
  paused: boolean;
  povPlayerId: string | null;
  bo3: Bo3ProgressState;
  round: LiveRoundState;
  players: Record<string, LivePlayerState>;
  activeUtilities: ActiveUtilityInstance[];
  droppedWeapons: DroppedWeapon[];
  killFeed: KillFeedEvent[];
  commentaryFeed: CommentaryEntry[];
  timeout: TacticalTimeoutState;
  tacticalMarkers: TacticalMarker[];
}

export interface InitMatchSessionPayload {
  matchId: string;
  teamAId: string;
  teamBId: string;
  bestOf: 3 | 5;
  mapOrder: MapId[];
  initialPlayers: LivePlayerState[];
}

export interface MatchTickSnapshot {
  phase?: MatchPhase;
  bo3?: Partial<Bo3ProgressState>;
  round?: Partial<LiveRoundState>;
  players?: Record<string, LivePlayerState>;
  activeUtilities?: ActiveUtilityInstance[];
  droppedWeapons?: DroppedWeapon[];
  newKills?: KillFeedEvent[];
  commentaryFeed?: CommentaryEntry[];
  povPlayerId?: string | null;
}

export interface MatchActions {
  initMatchSession: (payload: InitMatchSessionPayload) => void;
  setMatchPhase: (phase: MatchPhase) => void;
  setPovPlayer: (playerId: string | null) => void;
  setSimSpeed: (speed: SimSpeed) => void;
  togglePause: (paused?: boolean) => void;
  triggerTacticalTimeout: (side: TeamSide, buff: TimeoutBuffType) => boolean;
  resumeFromTimeout: () => void;
  setPlayerMicroCommand: (playerId: string, command: MicroCommandType) => void;
  addTacticalMarker: (
    targetPlayerId: string | 'TEAM',
    position: Point2D,
    label: string,
  ) => void;
  applyTickSnapshot: (snapshot: MatchTickSnapshot) => void;
  resetMatchSession: () => void;
}

export type MatchStore = MatchState & MatchActions;

function createInitialMatchState(): MatchState {
  return {
    matchId: null,
    teamAId: null,
    teamBId: null,
    phase: 'PRE_MATCH_BP',
    simSpeed: 1,
    paused: false,
    povPlayerId: null,
    bo3: {
      seriesId: null,
      bestOf: 3,
      currentMapIndex: 0,
      mapOrder: ['ascent', 'bind', 'haven'],
      teamAMapsWon: 0,
      teamBMapsWon: 0,
      mapScores: [],
    },
    round: {
      roundNumber: 1,
      half: 1,
      attackingSide: 'A',
      phaseTimeRemainingSec: 100,
      spikePlanted: false,
      spikeSite: null,
      spikePosition: null,
      spikeTimerSec: 45,
      winProbabilityTeamA: 0.5,
      roundHistory: [],
      tacticalPhase: 'BUY',
      targetSite: null,
      clutchState: null,
    },
    players: {},
    activeUtilities: [],
    droppedWeapons: [],
    killFeed: [],
    commentaryFeed: [],
    timeout: {
      teamATimeoutsLeft: 2,
      teamBTimeoutsLeft: 2,
      activeTimeoutTeam: null,
      selectedBuff: null,
      remainingPauseSec: 0,
    },
    tacticalMarkers: [],
  };
}

export const useMatchStore = create<MatchStore>((set, get) => ({
  ...createInitialMatchState(),

  initMatchSession: (payload) => {
    const playersMap: Record<string, LivePlayerState> = {};
    for (const p of payload.initialPlayers) {
      playersMap[p.playerId] = p;
    }

    set({
      ...createInitialMatchState(),
      matchId: payload.matchId,
      teamAId: payload.teamAId,
      teamBId: payload.teamBId,
      phase: 'PRE_MATCH_BP',
      povPlayerId: payload.initialPlayers[0]?.playerId ?? null,
      bo3: {
        seriesId: payload.matchId,
        bestOf: payload.bestOf,
        currentMapIndex: 0,
        mapOrder: [...payload.mapOrder],
        teamAMapsWon: 0,
        teamBMapsWon: 0,
        mapScores: payload.mapOrder.map((mapId) => ({
          mapId,
          teamARounds: 0,
          teamBRounds: 0,
          winnerSide: null,
        })),
      },
      players: playersMap,
    });
  },

  setMatchPhase: (phase) => set({ phase }),

  setPovPlayer: (povPlayerId) => set({ povPlayerId }),

  setSimSpeed: (simSpeed) => set({ simSpeed }),

  togglePause: (paused) =>
    set((state) => ({
      paused: typeof paused === 'boolean' ? paused : !state.paused,
    })),

  triggerTacticalTimeout: (side, buff) => {
    const state = get();
    if (side === 'A' && state.timeout.teamATimeoutsLeft <= 0) return false;
    if (side === 'B' && state.timeout.teamBTimeoutsLeft <= 0) return false;

    set({
      phase: 'TACTICAL_TIMEOUT',
      paused: true,
      timeout: {
        teamATimeoutsLeft:
          side === 'A'
            ? state.timeout.teamATimeoutsLeft - 1
            : state.timeout.teamATimeoutsLeft,
        teamBTimeoutsLeft:
          side === 'B'
            ? state.timeout.teamBTimeoutsLeft - 1
            : state.timeout.teamBTimeoutsLeft,
        activeTimeoutTeam: side,
        selectedBuff: buff,
        remainingPauseSec: 60,
      },
    });
    return true;
  },

  resumeFromTimeout: () =>
    set((state) => ({
      phase: state.round.spikePlanted ? 'POST_PLANT' : 'LIVE_ROUND',
      paused: false,
      timeout: {
        ...state.timeout,
        activeTimeoutTeam: null,
        remainingPauseSec: 0,
      },
    })),

  setPlayerMicroCommand: (playerId, command) =>
    set((state) => {
      const target = state.players[playerId];
      if (!target) return state;
      return {
        players: {
          ...state.players,
          [playerId]: {
            ...target,
            microCommand: command,
          },
        },
      };
    }),

  addTacticalMarker: (targetPlayerId, position, label) =>
    set((state) => ({
      tacticalMarkers: [
        ...state.tacticalMarkers.slice(-7),
        {
          id: `marker-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          targetPlayerId,
          position,
          label,
          createdAtMs: Date.now(),
        },
      ],
    })),

  applyTickSnapshot: (snapshot) =>
    set((state) => ({
      phase: snapshot.phase ?? state.phase,
      povPlayerId:
        snapshot.povPlayerId !== undefined ? snapshot.povPlayerId : state.povPlayerId,
      bo3: snapshot.bo3 ? { ...state.bo3, ...snapshot.bo3 } : state.bo3,
      round: snapshot.round ? { ...state.round, ...snapshot.round } : state.round,
      players: snapshot.players ?? state.players,
      activeUtilities: snapshot.activeUtilities ?? state.activeUtilities,
      droppedWeapons: snapshot.droppedWeapons ?? state.droppedWeapons,
      commentaryFeed: snapshot.commentaryFeed ?? state.commentaryFeed,
      killFeed:
        snapshot.newKills && snapshot.newKills.length > 0
          ? [...snapshot.newKills, ...state.killFeed].slice(0, 14)
          : state.killFeed,
    })),

  resetMatchSession: () => set(createInitialMatchState()),
}));
