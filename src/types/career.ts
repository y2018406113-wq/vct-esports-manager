import type { MapId, Player, Point2D, RegionId, SeasonGroup, Team } from './vct';

export type CareerPhase =
  | 'LOBBY'
  | 'REGULAR_SEASON'
  | 'INTERNATIONAL_PLAYOFFS'
  | 'COMPLETED';

export type BracketSlotId =
  | 'UB_QF1'
  | 'UB_QF2'
  | 'UB_QF3'
  | 'UB_QF4'
  | 'UB_SF1'
  | 'UB_SF2'
  | 'UB_F'
  | 'LB_R1_1'
  | 'LB_R1_2'
  | 'LB_QF1'
  | 'LB_QF2'
  | 'LB_SF'
  | 'LB_F'
  | 'GF';

export type BracketSide = 'UPPER' | 'LOWER' | 'FINAL';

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
  group?: SeasonGroup;
  round: number;
  bracketSlot?: BracketSlotId;
  bracketSide?: BracketSide;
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
  seasonYear: number;
  championTeamId: string;
  championName: string;
  championShortName: string;
  runnerUpTeamId: string | null;
  thirdPlaceTeamId: string | null;
  mvpPlayerId: string | null;
  userTeamId: string | null;
  userPlacement: string;
  recordedAt: string;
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
  version: 1 | 2;
  slotId: string;
  seasonYear: number;
  phase: CareerPhase;
  userTeamId: string | null;
  currentWeek: number;
  teams: Record<string, Team>;
  regularSchedule: ScheduleMatch[];
  playoffsBracket: ScheduleMatch[];
  championTeamId: string | null;
  championshipHistory?: ChampionshipRecord[];
  clubFinance: ClubFinanceState;
  scrimQuota: ScrimQuotaState;
  freeAgents: Player[];
  customPlaybooks: TacticalPlaybook[];
  matchHeatmaps: Record<string, MatchHeatmapRecord>;
  updatedAt: string;
}
