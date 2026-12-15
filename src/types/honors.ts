import type { PlayerRole, RegionId } from './vct';
import type { ReportTeam } from './report';

export const HONOR_KINDS = ['champions','masters','regional','fmvp','eventMvp','regionMvp','firstTeam',
  'rookie','map30','matches100','kills1000','grandSlam'] as const;
export type HonorKind = typeof HONOR_KINDS[number];
export type AwardPosition = Exclude<PlayerRole, 'Flex'>;
export interface PlayerHonor {
  id: string;
  kind: HonorKind;
  year: number;
  event: string;
  club: ReportTeam;
  handle: string;
  region?: RegionId;
  position?: AwardPosition;
  acs?: number;
  value?: number;
  matchId?: string;
}
export interface HonorPerson {
  id: string;
  handle: string;
  firstYear: number;
  matches: number;
  kills: number;
  lastClub: ReportTeam;
  awards: PlayerHonor[];
  retirement?: { year: number; club: ReportTeam };
}
export interface PlayerHonorBook {
  version: 1;
  players: Record<string, HonorPerson>;
  closedYears: number[];
}
