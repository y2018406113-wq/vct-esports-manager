import type { MapId, Player, Point2D, RegionId, Team } from './vct';

export type CareerPhase =
  | 'LOBBY'
  | 'REGULAR_SEASON'
  | 'INTERNATIONAL_PLAYOFFS'
  | 'COMPLETED';

export type BracketSlotId =
  | 'QF1'
  | 'QF2'
  | 'QF3'
  | 'QF4'
  | 'SF1'
  | 'SF2'
  | 'F1';

export interface MapScoreRecord {
  mapId: MapId;
  teamAScore: number;
  teamBScore: number;
  winnerId: string;
  mvpPlayerId: string;
}

export interface ScheduleMatch {
  id: string;
  stage: 'REGULAR_SEASON' | 'PLAYOFFS';
  region?: RegionId;
  round: number;
  bracketSlot?: BracketSlotId;
  bestOf: 3 | 5;
  teamAId: string | null;
  teamBId: string | null;
  teamASeedLabel?: string;
  teamBSeedLabel?: string;
  status: 'PENDING' | 'COMPLETED';
  teamAMapsWon: number;
  teamBMapsWon: number;
  winnerId: string | null;
  mapResults: MapScoreRecord[];
  completedAt?: string;
}

export interface StandingRow {
  teamId: string;
  region: RegionId;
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

export interface FinanceEntry {
  id: string;
  date: string;
  category: 'SPONSOR' | 'PRIZE' | 'TRANSFER' | 'UPKEEP' | 'SCRIM';
  amount: number;
  note: string;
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
}

export interface ScrimQuotaState {
  remainingThisWeek: number;
  maxPerWeek: number;
  history: ScrimRecord[];
}

export interface TacticalPlaybook {
  id: string;
  name: string;
  mapId: MapId;
  side: 'Attack' | 'Defense';
  description: string;
  waypoints: Point2D[];
  preferredAgents: string[];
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

export interface SaveSlotMeta {
  slotId: string;
  teamId: string;
  teamShortName: string;
  seasonYear: number;
  phase: CareerPhase;
  updatedAt: string;
  championTeamId: string | null;
  summaryLabel: string;
}

export interface CareerSaveSnapshot {
  version: 1;
  slotId: string;
  seasonYear: number;
  phase: CareerPhase;
  userTeamId: string | null;
  currentWeek: number;
  teams: Record<string, Team>;
  regularSchedule: ScheduleMatch[];
  playoffsBracket: ScheduleMatch[];
  championTeamId: string | null;
  clubFinance: ClubFinanceState;
  scrimQuota: ScrimQuotaState;
  freeAgents: Player[];
  customPlaybooks: TacticalPlaybook[];
  matchHeatmaps: Record<string, MatchHeatmapRecord>;
  updatedAt: string;
}
