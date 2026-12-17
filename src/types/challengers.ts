import type { MapId, RegionId, Team } from './vct';
import type { ScheduleMatch } from './career';
import type { MatchReport, ReportTeam } from './report';

export type ChallengersStage = 'regular' | 'playoffs' | 'ascension';
export type ChallengersPhase = ChallengersStage | 'complete';

export interface ChallengersEntry {
  team: Team;
  kind: 'independent' | 'academy' | 'grassroots';
  /** A Tier 1 affiliate can compete for the regional title but never the VCT seat. */
  parentClubId?: string;
}

export interface ChallengersFixture extends ScheduleMatch {
  year: number;
  region: RegionId;
  tierStage: ChallengersStage;
  /** SF1/SF2 are retained for V3.5–3.6 saves with a single-elimination bracket in flight. */
  tierSlot?: 'SF1' | 'SF2' | 'U1' | 'U2' | 'UF' | 'L1' | 'LF' | 'GF';
}

export interface ChallengersStanding {
  teamId: string;
  rank: number;
  played: number;
  wins: number;
  losses: number;
  headToHeadWins: number;
  mapDiff: number;
  roundDiff: number;
}

export interface ChallengersLeague {
  year: number;
  region: RegionId;
  mapPool: MapId[];
  entries: Record<string, ChallengersEntry>;
  fixtures: ChallengersFixture[];
  reports: Record<string, MatchReport>;
  phase: ChallengersPhase;
  championId?: string;
  ascensionQualifierIds?: string[];
  ascensionWinnerId?: string;
}

export interface ChallengersArchive {
  year: number;
  regions: Record<RegionId, {
    played: number;
    standings: ChallengersStanding[];
    champion?: ReportTeam;
    ascensionWinner?: ReportTeam;
  }>;
}

export interface ChallengersState {
  schema: 1;
  year: number;
  regions: Record<RegionId, ChallengersLeague>;
  /** Short summaries only. The current year retains every genuine match report. */
  history: ChallengersArchive[];
}
