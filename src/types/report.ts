import type { MapId, PlayerRole, RegionId } from './vct';
import type { MapParticipants, TeamSide } from './match';

export type ReportSource = 'live' | 'quick';
export const REPORT_COMPETITIONS = ['league', 'playoffs', 'masters', 'champions'] as const;
export type ReportCompetition = typeof REPORT_COMPETITIONS[number];
export const REPORT_METRICS = [
  'kills', 'deaths', 'assists', 'damageDealt', 'shotHits', 'headshotHits', 'firstKills', 'firstDeaths', 'acsPoints', 'clutchesWon',
] as const;
export type ReportMetric = typeof REPORT_METRICS[number];

export interface MapReportPlayer extends Partial<Record<ReportMetric, number>> {
  playerId: string;
  roundsPlayed: number;
}

export interface MapReportStats {
  source: ReportSource;
  players: MapReportPlayer[];
}

/** Retain exact played rounds rather than rounded averages. Null in a stored row means unrecorded. */
export type ReportPlayer = [
  id: string, handle: string, side: TeamSide, rounds: number,
  ...metrics: Array<number | null | undefined>,
];

export interface ReportTeam {
  id: string;
  shortName: string;
  name: string;
  region?: RegionId;
}

/** Per-map IDs and capped, base64-packed round samples. Missing is unrecorded evidence. */
export type MatchReviewTrace = [actors: Array<[id:string,side:TeamSide]>, rows: string[]];
export interface MatchReport {
  settlement?: { prize:number; points?:number; morale:Array<[handle:string,delta:number]> };
  skirmish?: import('../engine/Skirmish').SkirmishResult;
  story?: import('../store/chronicleFacts').MatchStory;
  review?: Array<MatchReviewTrace | null>;
  id: string;
  year: number;
  at?: string;
  scoreOnly?: 'legacy' | 'manual' | 'simulated';
  /** Official fixture scope; absent when an archived score has no known stage. */
  competition?: ReportCompetition;
  /** Series-only K/D/A evidence from a pre-report live checkpoint. */
  recoveredLive?: true;
  teamA: ReportTeam;
  teamB: ReportTeam;
  userTeamId?: string;
  score: [number, number];
  /** Map id is null for an anonymous historical score. */
  maps: Array<[map: MapId | null, a: number, b: number, source?: ReportSource]>;
  players: ReportPlayer[];
  /** Only present when the recorded series used different registered lineups. */
  mapParticipants?: MapParticipants[];
  /** Recorded with the fixture, never read from a player's later roster. */
  awardRoles?: Array<[playerId: string, role: PlayerRole, rookieAge: boolean]>;
}
