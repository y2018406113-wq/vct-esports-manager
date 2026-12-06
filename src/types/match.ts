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
export type TacticalStance = 'ATTACK' | 'DEFEND';
export type MicroCommandType = 'AUTO' | 'LURK' | 'AGGRESSIVE_PEEK' | 'HOLD_ANGLE' | 'FALL_BACK';

export interface Bo3MapScore {
  mapId: MapId;
  teamARounds: number;
  teamBRounds: number;
  winnerSide: TeamSide | null;
}

export interface Bo3ProgressState {
  seriesId: string | null;
  bestOf: 3 | 5;
  currentMapIndex: number;
  mapOrder: MapId[];
  teamAMapsWon: number;
  teamBMapsWon: number;
  mapScores: Bo3MapScore[];
}

export interface RoundHistoryEntry {
  roundNumber: number;
  winnerSide: TeamSide;
  reason: 'ELIMINATION' | 'SPIKE_DETONATED' | 'SPIKE_DEFUSED' | 'TIME_EXPIRED';
  teamABuyTier: BuyTier;
  teamBBuyTier: BuyTier;
}

export interface LiveRoundState {
  roundNumber: number;
  half: 1 | 2 | 'OT';
  attackingSide: TeamSide;
  phaseTimeRemainingSec: number;
  spikePlanted: boolean;
  spikeSite: SiteId | null;
  spikePosition: Point2D | null;
  spikeTimerSec: number;
  winProbabilityTeamA: number;
  roundHistory: RoundHistoryEntry[];
}

export interface LivePlayerState {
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
}

export interface ActiveUtilityInstance {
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
  headshot: boolean;
  throughSmoke: boolean;
}

export type TimeoutBuffType =
  | 'ANTI_ECO_PROTOCOL'
  | 'PISTOL_EXECUTE_BOOST'
  | 'CLUTCH_COMPOSURE'
  | 'UTILITY_SYNC';

export interface TacticalTimeoutState {
  teamATimeoutsLeft: number;
  teamBTimeoutsLeft: number;
  activeTimeoutTeam: TeamSide | null;
  selectedBuff: TimeoutBuffType | null;
  remainingPauseSec: number;
}

export interface TacticalMarker {
  id: string;
  targetPlayerId: string | 'TEAM';
  position: Point2D;
  label: string;
  createdAtMs: number;
}
