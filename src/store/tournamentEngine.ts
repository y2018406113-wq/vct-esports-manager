import type { TeamSide } from '../types';
import { coachMapLineup } from '../engine/BPEngine';
import { coachVctUtility } from '../engine/HeadCoach';
import { vctTeamUtility } from '../data/vctMapMeta';
import { draftMapLineup } from '../engine/BPEngine';
import { hasMapRotation, mapParticipants, resolveMapTeam, validMapRotation } from '../engine/MapLineups';
import { quickScript, scriptRoundEdge } from '../engine/ScriptPlanner';
import { createSeededRng } from '../engine/SeededRng';
import { autoCompleteBPVeto, bansFromVeto, createInitialBPVetoState, draftAgentsForMap, simulationAgentFit } from '../engine/BPEngine';
import { encodeReviewRound, makeReviewTrace } from '../engine/MatchReviewTelemetry';
import { quickReport } from '../engine/reportTelemetry';
import { EXTENDED_PLANS, extendedQuickFit } from '../data/extendedAgents';
import { originalDraft } from './playerEditor';
import { validateSeriesMapPool } from '../data/maps/seriesPool';
import { mapForTeams } from '../data/maps/simulationProfiles';
import { historicalMastersRule, POINTS_2025 } from '../data/eras/historicalTournamentRules';
import { advance2024FourTeamBracket, build2024FourTeamBracket, points2024, shuffled } from './format2024';
import {
  MAPS_BY_ID,
  REGION_IDS,
  REGIONS_BY_ID,
  getTeamAverageRating,
} from '../data';
import { computeTournamentIglRoundEdge, getTeamIglStats } from '../engine/IglModifiers';
import { computeTournamentRoundTraitDelta, rollMapTraitStates } from '../engine/TraitModifiers';
import type {
  BracketSide,
  BracketSlotId,
  ChampionsQualifierEntry,
  ChampionsTournamentState,
  ChampionshipPointsRow,
  HistoricalYear,
  MapId,
  MapScoreRecord, MatchMapDraftConfig,
  MastersTournamentState,
  MatchStageKind,
  RegionId,
  ScheduleMatch,
  SeasonGroup,
  StandingRow,
  SwissTeamRecord,
  Team,
  TournamentStageId,
} from '../types';

export type RandomFn = () => number;

export const SEASON_GROUPS: SeasonGroup[] = ['Alpha', 'Omega'];
export const GSL_GROUPS = ['A', 'B', 'C', 'D'] as const;
export type GslGroupId = (typeof GSL_GROUPS)[number];

export const DOUBLE_ELIM_SLOTS: ReadonlySet<BracketSlotId> = new Set<BracketSlotId>([
  'UB_QF1',
  'UB_QF2',
  'UB_QF3',
  'UB_QF4',
  'UB_SF1',
  'UB_SF2',
  'UB_F',
  'LB_R1_1',
  'LB_R1_2',
  'LB_QF1',
  'LB_QF2',
  'LB_SF',
  'LB_F',
  'GF',
]);

export const KICKOFF_12_SLOTS: ReadonlySet<BracketSlotId> = new Set<BracketSlotId>([
  'UB_R1_1',
  'UB_R1_2',
  'UB_R1_3',
  'UB_R1_4',
  'UB_QF1',
  'UB_QF2',
  'UB_QF3',
  'UB_QF4',
  'UB_SF1',
  'UB_SF2',
  'UB_F',
  'LB_R1_1',
  'LB_R1_2',
  'LB_R1_3',
  'LB_R1_4',
  'LB_R2_1',
  'LB_R2_2',
  'LB_QF1',
  'LB_QF2',
  'LB_SF',
  'LB_F',
  'GF',
]);

export const KICKOFF_POINTS = { 1: 4, 2: 3, 3: 2, 4: 1 } as const;
export const MASTERS_SANTIAGO_POINTS = { 1: 6, 2: 4, 3: 3, 4: 2, 5: 1 } as const;
export const STAGE_1_PLAYOFF_POINTS = { 1: 6, 2: 4, 3: 3, 4: 2 } as const;
export const MASTERS_LONDON_POINTS = { 1: 8, 2: 6, 3: 5, 4: 4, 5: 3 } as const;
export const STAGE_2_PLAYOFF_POINTS = { 1: 8, 2: 6, 3: 5, 4: 4 } as const;

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function getMatchLoserId(match: ScheduleMatch | undefined): string | null {
  if (!match || match.status !== 'COMPLETED' || !match.winnerId) return null;
  if (match.loserId) return match.loserId;
  if (match.teamAId && match.winnerId === match.teamAId) return match.teamBId;
  if (match.teamBId && match.winnerId === match.teamBId) return match.teamAId;
  return null;
}

// ============================================================================
// Group Round-Robin Schedule & Standings (Stage 1 / Stage 2)
// ============================================================================

function buildSixTeamRoundRobin(groupTeams: Team[]): Array<Array<[Team, Team]>> {
  const [fixed, ...rest] = groupTeams;
  if (!fixed || rest.length !== 5) {
    throw new Error(`Expected 6 teams for group round-robin, found ${groupTeams.length}`);
  }

  const rotating = [...rest];
  const rounds: Array<Array<[Team, Team]>> = [];

  for (let r = 0; r < 5; r += 1) {
    rounds.push([
      [fixed, rotating[4]!],
      [rotating[0]!, rotating[3]!],
      [rotating[1]!, rotating[2]!],
    ]);
    const last = rotating.pop()!;
    rotating.unshift(last);
  }

  return rounds;
}

export function getTeamGroupForStage(
  team: Team,
  groupOverrides?: Record<string, SeasonGroup>,
): SeasonGroup {
  return groupOverrides?.[team.id] ?? team.group;
}

export function generateRegularSeasonSchedule(
  teams: Record<string, Team>,
  options?: {
    tournamentId?: TournamentStageId;
    idPrefix?: string;
    groupOverrides?: Record<string, SeasonGroup>;
  },
): ScheduleMatch[] {
  const tournamentId = options?.tournamentId ?? 'STAGE_1_REGULAR';
  const idPrefix = options?.idPrefix ?? 'reg';
  const groupOverrides = options?.groupOverrides;
  const perRegionRounds: ScheduleMatch[] = [];

  for (const region of REGION_IDS) {
    const regionTeams = Object.values(teams).filter((team) => team.region === region);
    if (regionTeams.length !== 12) {
      throw new Error(
        `Region ${region} expected 12 teams for Alpha/Omega schedule, found ${regionTeams.length}`,
      );
    }

    for (const group of SEASON_GROUPS) {
      const groupTeams = regionTeams
        .filter((team) => getTeamGroupForStage(team, groupOverrides) === group)
        .sort((a, b) => a.id.localeCompare(b.id));

      if (groupTeams.length !== 6) {
        throw new Error(
          `Region ${region} group ${group} expected 6 teams, found ${groupTeams.length}`,
        );
      }

      const pairingsByRound = buildSixTeamRoundRobin(groupTeams);
      pairingsByRound.forEach((roundPairings, idx) => {
        const round = idx + 1;
        roundPairings.forEach(([teamA, teamB], matchIdx) => {
          perRegionRounds.push({
            id: `${idPrefix}-${region.toLowerCase()}-${group.toLowerCase()}-w${round}-m${matchIdx + 1}`,
            stage: 'REGULAR_SEASON',
            tournamentId,
            region,
            group,
            round,
            bestOf: 3,
            teamAId: teamA.id,
            teamBId: teamB.id,
            status: 'PENDING',
            teamAMapsWon: 0,
            teamBMapsWon: 0,
            winnerId: null,
            loserId: null,
            mapResults: [],
          });
        });
      });
    }
  }

  return perRegionRounds.sort((a, b) => {
    if (a.round !== b.round) return a.round - b.round;
    const regDiff =
      REGION_IDS.indexOf(a.region ?? 'CN') - REGION_IDS.indexOf(b.region ?? 'CN');
    if (regDiff !== 0) return regDiff;
    if (a.group !== b.group) return a.group === 'Alpha' ? -1 : 1;
    return a.id.localeCompare(b.id);
  });
}

function compareStandingRows(
  a: StandingRow,
  b: StandingRow,
  completedMatches: ScheduleMatch[],
): number {
  if (b.wins !== a.wins) return b.wins - a.wins;
  if (b.mapDiff !== a.mapDiff) return b.mapDiff - a.mapDiff;
  if (b.roundDiff !== a.roundDiff) return b.roundDiff - a.roundDiff;
  const h2h = completedMatches.find(
    (m) =>
      (m.teamAId === a.teamId && m.teamBId === b.teamId) ||
      (m.teamAId === b.teamId && m.teamBId === a.teamId),
  );
  if (h2h?.winnerId === a.teamId) return -1;
  if (h2h?.winnerId === b.teamId) return 1;
  if (b.roundsWon !== a.roundsWon) return b.roundsWon - a.roundsWon;
  return a.teamId.localeCompare(b.teamId);
}

function tallyAndSortStandings(
  region: RegionId,
  group: SeasonGroup,
  groupTeams: Team[],
  completedMatches: ScheduleMatch[],
  qualifyCount: number,
  headToHeadFirst = false,
): StandingRow[] {
  const rowsById: Record<string, StandingRow> = {};

  for (const team of groupTeams) {
    rowsById[team.id] = {
      teamId: team.id,
      region,
      group,
      rank: 0,
      played: 0,
      wins: 0,
      losses: 0,
      mapsWon: 0,
      mapsLost: 0,
      mapDiff: 0,
      roundsWon: 0,
      roundsLost: 0,
      roundDiff: 0,
      qualified: false,
    };
  }

  for (const match of completedMatches) {
    const rowA = match.teamAId ? rowsById[match.teamAId] : undefined;
    const rowB = match.teamBId ? rowsById[match.teamBId] : undefined;
    if (!rowA && !rowB) continue;
    let roundsA = 0;
    let roundsB = 0;
    for (const map of match.mapResults) {
      roundsA += map.teamAScore;
      roundsB += map.teamBScore;
    }
    if (rowA) {
      rowA.played += 1;
      rowA.wins += Number(match.winnerId === match.teamAId);
      rowA.losses += Number(match.winnerId === match.teamBId);
      rowA.mapsWon += match.teamAMapsWon;
      rowA.mapsLost += match.teamBMapsWon;
      rowA.roundsWon += roundsA;
      rowA.roundsLost += roundsB;
    }
    if (rowB) {
      rowB.played += 1;
      rowB.wins += Number(match.winnerId === match.teamBId);
      rowB.losses += Number(match.winnerId === match.teamAId);
      rowB.mapsWon += match.teamBMapsWon;
      rowB.mapsLost += match.teamAMapsWon;
      rowB.roundsWon += roundsB;
      rowB.roundsLost += roundsA;
    }
  }

  const rows = Object.values(rowsById).map((row) => ({
    ...row,
    mapDiff: row.mapsWon - row.mapsLost,
    roundDiff: row.roundsWon - row.roundsLost,
  }));

  rows.sort((a, b) => compareStandingRows(a, b, completedMatches));

  // A mini-table avoids a non-transitive pairwise sort in three-way ties.
  const ranked = headToHeadFirst ? [...new Set(rows.map((row) => row.wins))].flatMap((wins) => {
    const tied = rows.filter((row) => row.wins === wins);
    if (tied.length < 2) return tied;
    const ids = new Set(tied.map((row) => row.teamId));
    const miniTable = tallyAndSortStandings(region, group,
      groupTeams.filter((team) => ids.has(team.id)),
      completedMatches.filter((m) => ids.has(m.teamAId ?? '') && ids.has(m.teamBId ?? '')), 0);
    const direct = new Map(miniTable.map((row) => [row.teamId, row]));
    return tied.sort((a, b) => {
      const first = direct.get(a.teamId)!;
      const second = direct.get(b.teamId)!;
      return second.wins - first.wins || second.mapDiff - first.mapDiff ||
        second.roundDiff - first.roundDiff || b.mapDiff - a.mapDiff ||
        b.roundDiff - a.roundDiff || a.teamId.localeCompare(b.teamId);
    });
  }) : rows;

  return ranked.map((row, idx) => ({
    ...row,
    rank: idx + 1,
    qualified: idx < qualifyCount,
  }));
}

export function computeGroupStandings(
  region: RegionId,
  group: SeasonGroup,
  teams: Record<string, Team>,
  regularSchedule: ScheduleMatch[],
  options?: {
    qualifyCount?: number;
    groupOverrides?: Record<string, SeasonGroup>;
    headToHeadFirst?: boolean;
    includeCrossGroup?: boolean;
  },
): StandingRow[] {
  const qualifyCount = options?.qualifyCount ?? 4;
  const groupOverrides = options?.groupOverrides;
  const groupTeams = Object.values(teams).filter(
    (team) =>
      team.region === region && getTeamGroupForStage(team, groupOverrides) === group,
  );
  const groupTeamIds = new Set(groupTeams.map((t) => t.id));
  const completedMatches = regularSchedule.filter(
    (m) =>
      m.region === region &&
      m.status === 'COMPLETED' &&
      m.teamAId &&
      m.teamBId &&
      (options?.includeCrossGroup
        ? groupTeamIds.has(m.teamAId) || groupTeamIds.has(m.teamBId)
        : groupTeamIds.has(m.teamAId) && groupTeamIds.has(m.teamBId)),
  );

  return tallyAndSortStandings(
    region,
    group,
    groupTeams,
    completedMatches,
    qualifyCount,
    options?.headToHeadFirst,
  );
}

export function computeRegionStandings(
  region: RegionId,
  teams: Record<string, Team>,
  regularSchedule: ScheduleMatch[],
  options?: {
    qualifyCountPerGroup?: number;
    groupOverrides?: Record<string, SeasonGroup>;
    headToHeadFirst?: boolean;
    includeCrossGroup?: boolean;
  },
): StandingRow[] {
  const groupOptions = { ...options, qualifyCount: options?.qualifyCountPerGroup ?? 4 };
  const alphaRows = computeGroupStandings(region, 'Alpha', teams, regularSchedule, groupOptions);
  const omegaRows = computeGroupStandings(region, 'Omega', teams, regularSchedule, groupOptions);

  const completedRegionMatches = regularSchedule.filter(
    (m) => m.region === region && m.status === 'COMPLETED' && m.teamAId && m.teamBId,
  );

  const qualifiers = [...alphaRows, ...omegaRows]
    .filter((r) => r.qualified)
    .sort((a, b) => compareStandingRows(a, b, completedRegionMatches));

  const nonQualifiers = [...alphaRows, ...omegaRows]
    .filter((r) => !r.qualified)
    .sort((a, b) => compareStandingRows(a, b, completedRegionMatches));

  return [...qualifiers, ...nonQualifiers].map((row, idx) => ({
    ...row,
    rank: idx + 1,
  }));
}

export function buildStage2GroupOverrides(
  teams: Record<string, Team>,
  stage1Regular: ScheduleMatch[],
): Record<string, SeasonGroup> {
  const overrides: Record<string, SeasonGroup> = {};
  for (const region of REGION_IDS) {
    const ranked = computeRegionStandings(region, teams, stage1Regular, {
      qualifyCountPerGroup: 4,
    });
    // Balanced snake re-draw: [0, 3, 4, 7, 8, 11] -> Alpha, [1, 2, 5, 6, 9, 10] -> Omega
    ranked.forEach((row, idx) => {
      const mod = idx % 4;
      overrides[row.teamId] = mod === 0 || mod === 3 ? 'Alpha' : 'Omega';
    });
  }
  return overrides;
}

// ============================================================================
// Round-by-Round Authentic Map Simulation (Side Bias + Mastery + Attack/Def Style)
// ============================================================================

/** Older four-team events lack the flag. A GF alone is insufficient (2024 Kickoff was single elimination). */
export function hasUpperFinalist(match: ScheduleMatch, stage: readonly ScheduleMatch[]): boolean {
  if (match.bestOf !== 5 || match.bracketSlot !== 'GF') return false;
  return match.upperBracketAdvantage ?? (!!match.teamAId && stage.some(m =>
    m.tournamentId === match.tournamentId && m.region === match.region &&
    m.bracketSlot === 'UB_F' && m.winnerId === match.teamAId));
}

function upperFinalDraft(teamA: Team, teamB: Team, mapPool?: readonly MapId[]) {
  const veto = createInitialBPVetoState({ teamA, teamB, bestOf: 5, mapPool, upperBracketAdvantageTeamA: true });
  return autoCompleteBPVeto(veto);
}

export function selectSeriesMaps(
  teamA: Team,
  teamB: Team,
  bestOf: 3 | 5,
  upperBracketAdvantageTeamA = false,
  mapPool?: readonly MapId[],
  bans?: import('../types').SeriesMapBans,
): MapId[] {
  if (bestOf === 5 && upperBracketAdvantageTeamA) {
    const veto=upperFinalDraft(teamA,teamB,mapPool);
    if(bans)Object.assign(bans,bansFromVeto(veto.vetoLog));
    return veto.pickedMaps.map(draft=>draft.mapId);
  }
  const eligible = validateSeriesMapPool(mapPool);
  const byTeamAMastery = [...eligible].sort(
    (m1, m2) => (teamA.mapMastery[m2] ?? 75) - (teamA.mapMastery[m1] ?? 75),
  );
  const byTeamBMastery = [...eligible].sort(
    (m1, m2) => (teamB.mapMastery[m2] ?? 75) - (teamB.mapMastery[m1] ?? 75),
  );
  const byTeamABan = [...eligible].sort(
    (m1, m2) => (teamA.mapMastery[m1] ?? 75) - (teamA.mapMastery[m2] ?? 75),
  );
  const byTeamBBan = [...eligible].sort(
    (m1, m2) => (teamB.mapMastery[m1] ?? 75) - (teamB.mapMastery[m2] ?? 75),
  );

  if (bestOf === 3) {
    // 7-map pool BO3: Ban A -> Ban B -> Pick A -> Pick B -> Ban A -> Ban B -> remaining 1 map Decider (zero duplicates)
    const banned = new Set<MapId>();
    const ban1A = byTeamABan[0];
    if (ban1A) banned.add(ban1A);
    const ban1B = byTeamBBan.find((m) => !banned.has(m));
    if (ban1B) banned.add(ban1B);

    const pickA =
      byTeamAMastery.find((m) => !banned.has(m)) ??
      eligible.find((m) => !banned.has(m))!;
    const pickB =
      byTeamBMastery.find((m) => !banned.has(m) && m !== pickA) ??
      eligible.find((m) => !banned.has(m) && m !== pickA)!;

    const ban2A = byTeamABan.find((m) => !banned.has(m) && m !== pickA && m !== pickB);
    if (ban2A) banned.add(ban2A);
    const ban2B = byTeamBBan.find((m) => !banned.has(m) && m !== pickA && m !== pickB);
    if (ban2B) banned.add(ban2B);

    const decider =
      eligible.find((m) => !banned.has(m) && m !== pickA && m !== pickB) ??
      eligible[0]!;
    if(bans){
      bans.A=[ban1A,ban2A].filter((m):m is MapId=>!!m);
      bans.B=[ban1B,ban2B].filter((m):m is MapId=>!!m);
    }
    return [pickA, pickB, decider];
  }

  // Regular BO5 (including the lower final): one ban each, four picks, one decider.
  const bannedBo5 = new Set<MapId>();
  const bo5BanA = byTeamABan[0];
  if (bo5BanA) bannedBo5.add(bo5BanA);
  const bo5BanB = byTeamBBan.find((m) => !bannedBo5.has(m));
  if (bo5BanB) bannedBo5.add(bo5BanB);

  const pool: MapId[] = eligible.filter((m) => !bannedBo5.has(m));
  const pickedBo5: MapId[] = [];
  const takeMap = (ordered: MapId[]): MapId => {
    const pick = ordered.find((m) => pool.includes(m) && !pickedBo5.includes(m));
    if (pick) {
      pickedBo5.push(pick);
      return pick;
    }
    const fallback = pool.find((m) => !pickedBo5.includes(m)) ?? eligible[0]!;
    pickedBo5.push(fallback);
    return fallback;
  };

  const map1 = takeMap(byTeamAMastery);
  const map2 = takeMap(byTeamBMastery);
  const map3 = takeMap(byTeamAMastery);
  const map4 = takeMap(byTeamBMastery);
  const decider = pool.find((m) => !pickedBo5.includes(m)) ?? takeMap(byTeamAMastery);

  if(bans){
    if(bo5BanA)bans.A=[bo5BanA];
    if(bo5BanB)bans.B=[bo5BanB];
  }
  return [map1, map2, map3, map4, decider];
}

function hasMapFinished(scoreA: number, scoreB: number): boolean {
  const maxR = Math.max(scoreA, scoreB);
  const minR = Math.min(scoreA, scoreB);
  if (maxR < 13) return false;
  if (maxR === 13 && minR <= 11) return true;
  return maxR - minR >= 2;
}

/** Preserve the original 20-agent model; a map-specific small utility term applies only to a drafted newcomer. */
export function quickMapRating(team: Team, mapId: MapId) {
  const rating = getTeamAverageRating(team);
  const previous = originalDraft(team);
  if (!previous && !team.roster.some(p => p.agentPool.some(id => Object.prototype.hasOwnProperty.call(EXTENDED_PLANS, id)))) return rating;
  const before = previous && draftAgentsForMap(previous, mapId);
  const after = draftAgentsForMap(team, mapId);
  const delta = team.roster.reduce((sum, p, i) => {
    const now = simulationAgentFit(p, after[p.id]!, mapId);
    const then = previous && before ? simulationAgentFit(previous.roster[i]!, before[p.id]!, mapId) : now;
    const active = after[p.id]!;
    const utility = p.agentPool.includes(active) ? extendedQuickFit(active, mapId, p.utility) : 0;
    return sum + p.rating * (now - then + utility);
  }, 0);
  return rating + delta / team.roster.length;
}

const quickVctCache=new WeakMap<Team['roster'],Map<MapId,number>>();
function quickVctUtility(team:Team,map:MapId,explicit?:Record<string,string>){
  if(explicit || team.mapAgentPresets) return coachVctUtility(team,vctTeamUtility(Object.values(explicit??draftMapLineup(team,map)),map));
  let scores=quickVctCache.get(team.roster);
  if(!scores){scores=new Map();quickVctCache.set(team.roster,scores);}
  let result=scores.get(map);
  if(result===undefined){result=vctTeamUtility(Object.values(draftMapLineup(team,map)),map);scores.set(map,result);}
  return coachVctUtility(team,result);
}

export function simulateSingleMapScore(
  teamA: Team,
  teamB: Team,
  mapId: MapId,
  rng: RandomFn = createSeededRng(JSON.stringify([teamA.id, teamB.id, mapId])),
  upperBracketAdvantageTeamA = false,
  options?: { forceStartingAttackSide?: 'A' | 'B'; reportSeed?: string; teamAAgents?:Record<string,string>; teamBAgents?:Record<string,string>; captureTrainingAgents?:boolean },
): MapScoreRecord {
  const mapData = mapForTeams(MAPS_BY_ID[mapId], teamA, teamB);
  const attackA = quickScript(teamA, mapId, 'attack'), defenseA = quickScript(teamA, mapId, 'defense');
  const attackB = quickScript(teamB, mapId, 'attack'), defenseB = quickScript(teamB, mapId, 'defense');
  // A schedule-only result already prices the expected automatic draft into
  // its rating. Apply the relative edge only to a resolved BP/preset so an
  // old scheduled knockout (without saved picks) keeps its deterministic path.
  const hasDraft=Boolean(options?.teamAAgents || options?.teamBAgents ||
    teamA.mapAgentPresets?.[mapId] || teamB.mapAgentPresets?.[mapId]);
  const utilityA = hasDraft ? quickVctUtility(teamA,mapId,options?.teamAAgents) : 0;
  const utilityB = hasDraft ? quickVctUtility(teamB,mapId,options?.teamBAgents) : 0;
  const ratingA = quickMapRating(teamA, mapId);
  const ratingB = quickMapRating(teamB, mapId);
  const masteryA = teamA.mapMastery[mapId] ?? 75;
  const masteryB = teamB.mapMastery[mapId] ?? 75;
  const bpBonusA = upperBracketAdvantageTeamA ? 1.5 : 0;
  const iglStatsA = getTeamIglStats(teamA);
  const iglStatsB = getTeamIglStats(teamB);
  const streakyA = rollMapTraitStates(teamA.roster, teamA.id, rng).states;
  const streakyB = rollMapTraitStates(teamB.roster, teamB.id, rng).states;

  const startingAttackSide: 'A' | 'B' =
    options?.forceStartingAttackSide ?? (rng() < 0.5 ? 'A' : 'B');
  const oppositeSide: 'A' | 'B' = startingAttackSide === 'A' ? 'B' : 'A';

  // Map and lineup side bias, shared with the live simulation.
  const biasLogit = Math.log(
    Math.max(0.1, mapData.attackWinBias) / Math.max(0.1, mapData.defenseWinBias),
  );

  let scoreA = 0;
  let scoreB = 0;
  let half1A = 0;
  let half1B = 0;
  let half2A = 0;
  let half2B = 0;
  let otA = 0;
  let otB = 0;
  let attackerRoundsWon = 0;
  let defenderRoundsWon = 0;
  let prevRoundWinner: 'A' | 'B' | null = null;
  let lossStreakA = 0;
  let lossStreakB = 0;
  let round = 1;
  const reviewRows: string[] | undefined = options?.captureTrainingAgents ? [] : undefined;
  const report = options?.reportSeed ? quickReport(teamA, teamB, options.reportSeed + ':' + mapId) : undefined;

  while (!hasMapFinished(scoreA, scoreB) && round <= 60) {
    if (round === 13 || round === 25) {
      lossStreakA = 0;
      lossStreakB = 0;
    }

    const atkSide: 'A' | 'B' =
      round <= 12
        ? startingAttackSide
        : round <= 24
          ? oppositeSide
          : (round - 25) % 2 === 0
            ? startingAttackSide
            : oppositeSide;

    const atkIsA = atkSide === 'A';
    const traitBonusA = computeTournamentRoundTraitDelta(
      teamA,
      round,
      scoreA,
      scoreB,
      (round === 2 || round === 14) && prevRoundWinner === 'A',
      upperBracketAdvantageTeamA,
      streakyA,
    );
    const traitBonusB = computeTournamentRoundTraitDelta(
      teamB,
      round,
      scoreB,
      scoreA,
      (round === 2 || round === 14) && prevRoundWinner === 'B',
      upperBracketAdvantageTeamA,
      streakyB,
    );

    const iglEdgeA = computeTournamentIglRoundEdge({
      iglStats: iglStatsA,
      roundNumber: round,
      ownScore: scoreA,
      oppScore: scoreB,
      consecutiveLosses: lossStreakA,
      isEcoUpsetRiskRound: (round === 2 || round === 14) && prevRoundWinner === 'A',
    });
    const iglEdgeB = computeTournamentIglRoundEdge({
      iglStats: iglStatsB,
      roundNumber: round,
      ownScore: scoreB,
      oppScore: scoreA,
      consecutiveLosses: lossStreakB,
      isEcoUpsetRiskRound: (round === 2 || round === 14) && prevRoundWinner === 'B',
    });

    const atkPower = atkIsA
      ? ratingA * 0.48 + masteryA * 0.34 + teamA.attackRating * 0.18 + bpBonusA + traitBonusA
      : ratingB * 0.48 + masteryB * 0.34 + teamB.attackRating * 0.18 + traitBonusB;
    const defPower = atkIsA
      ? ratingB * 0.48 + masteryB * 0.34 + teamB.defenseRating * 0.18 + traitBonusB
      : ratingA * 0.48 + masteryA * 0.34 + teamA.defenseRating * 0.18 + bpBonusA + traitBonusA;

    // Slight pistol-round carryover bonus in R2 / R14 (symmetric across both halves)
    let momentumLogit = 0;
    if ((round === 2 || round === 14) && prevRoundWinner) {
      momentumLogit = prevRoundWinner === atkSide ? 0.18 : -0.18;
    }

    const atkIglEdge = atkIsA ? iglEdgeA : iglEdgeB;
    const defIglEdge = atkIsA ? iglEdgeB : iglEdgeA;

    const logit =
      biasLogit +
      (atkPower - defPower) / 15 +
      (atkIsA ? 1 : -1) * (
        scriptRoundEdge(atkIsA ? attackA : defenseA, round, lossStreakA, scoreA, scoreB) -
        scriptRoundEdge(atkIsA ? defenseB : attackB, round, lossStreakB, scoreB, scoreA)
      ) / 15 +
      momentumLogit +
      (atkIglEdge - defIglEdge) * 2.4 + (atkIsA?1:-1)*(utilityA-utilityB)*.031;
    const atkWinProb = clamp(1 / (1 + Math.exp(-logit)), 0.12, 0.88);
    const atkWon = rng() < atkWinProb;

    if (atkWon) {
      attackerRoundsWon += 1;
    } else {
      defenderRoundsWon += 1;
    }

    const roundWinner: 'A' | 'B' = atkWon ? atkSide : atkIsA ? 'B' : 'A';
    prevRoundWinner = roundWinner;
    report?.round(roundWinner);
    reviewRows?.push(encodeReviewRound({number:round,winner:roundWinner,attack:atkSide}));

    if (roundWinner === 'A') {
      scoreA += 1;
      lossStreakA = 0;
      lossStreakB = Math.min(3, lossStreakB + 1);
      if (round <= 12) half1A += 1;
      else if (round <= 24) half2A += 1;
      else otA += 1;
    } else {
      scoreB += 1;
      lossStreakB = 0;
      lossStreakA = Math.min(3, lossStreakA + 1);
      if (round <= 12) half1B += 1;
      else if (round <= 24) half2B += 1;
      else otB += 1;
    }

    round += 1;
  }

  if (scoreA === scoreB) {
    if (rng() < 0.5) {
      scoreA += 1;
      otA += 1;
      report?.round('A');
    } else {
      scoreB += 1;
      otB += 1;
      report?.round('B');
    }
  }

  const aWins = scoreA > scoreB;
  const winnerTeam = aWins ? teamA : teamB;
  // Keep the simulation RNG cursor where the old random award left it.
  // MVP itself now comes from recorded actions, not a draw or base OVR.
  rng();

  return {
    mapId,
    teamAScore: scoreA,
    teamBScore: scoreB,
    winnerId: winnerTeam.id,
    mvpPlayerId: report?.winnerMvp(aWins ? 'A' : 'B') ?? '',
    startingAttackTeamId: startingAttackSide === 'A' ? teamA.id : teamB.id,
    half1Score: { teamA: half1A, teamB: half1B },
    half2Score: { teamA: half2A, teamB: half2B },
    ...(otA + otB > 0 ? { overtimeScore: { teamA: otA, teamB: otB } } : {}),
    attackerRoundsWon,
    defenderRoundsWon,
    ...(report ? { reportStats: report.finish() } : {}),
    ...(reviewRows ? {review:makeReviewTrace([],reviewRows)} : {}),
    ...(options?.captureTrainingAgents ? {trainingAgents:{
      ...(options.teamAAgents??draftMapLineup(teamA,mapId)),
      ...(options.teamBAgents??draftMapLineup(teamB,mapId)),
    }} : {}),
  };
}

export function simulateSeriesResult(
  teamA: Team,
  teamB: Team,
  bestOf: 3 | 5,
  rng?: RandomFn,
  options?: { seed?: number | string; upperBracketAdvantageTeamA?: boolean; doubleBan?: boolean; mapPool?: readonly MapId[]; mapDrafts?: readonly MatchMapDraftConfig[]; reportSeed?: string; coachManagedSide?: TeamSide; captureTrainingAgents?: boolean; bansBySide?: import('../types').SeriesMapBans; vetoFirstSide?: TeamSide },
): {
  teamAMapsWon: number;
  teamBMapsWon: number;
  winnerId: string;
  loserId: string;
  mapResults: MapScoreRecord[];
  bansBySide?: import('../types').SeriesMapBans;
} {
  const seed = options?.seed ?? JSON.stringify([teamA.id, teamB.id, bestOf]);
  const stream = rng ?? createSeededRng(seed);
  const upperBracketAdvantageTeamA = Boolean(options?.upperBracketAdvantageTeamA);
  const mapsToWin = Math.ceil(bestOf / 2);
  const doubleBan=!options?.mapDrafts && bestOf===5 && (options?.doubleBan??upperBracketAdvantageTeamA)
    ? upperFinalDraft(teamA,teamB,options?.mapPool) : undefined;
  const skirmishVeto=!options?.mapDrafts&&options?.vetoFirstSide
    ? autoCompleteBPVeto(createInitialBPVetoState({teamA,teamB,bestOf,mapPool:options.mapPool,vetoFirstSide:options.vetoFirstSide})) : undefined;
  const autoVeto=skirmishVeto??doubleBan;
  const drafts=options?.mapDrafts??autoVeto?.pickedMaps;
  const bans=options?.bansBySide??(autoVeto?bansFromVeto(autoVeto.vetoLog):{});
  const mapPool = drafts?.map(draft => draft.mapId) ??
    selectSeriesMaps(teamA, teamB, bestOf, false, options?.mapPool,bans);
  const allowed = validateSeriesMapPool(options?.mapPool);
  if (mapPool.length !== bestOf || new Set(mapPool).size !== bestOf || mapPool.some(id=>!allowed.includes(id))) {
    throw new Error('Series map order must match the tournament pool and format');
  }

  let teamAMapsWon = 0;
  let teamBMapsWon = 0;
  const mapResults: MapScoreRecord[] = [];

  for (let i = 0; i < bestOf; i += 1) {
    if (teamAMapsWon >= mapsToWin || teamBMapsWon >= mapsToWin) break;
    const mapId = mapPool[i];
    if (!mapId) throw new Error('Series veto did not produce enough maps');
    const delegated=options?.coachManagedSide;
    const recommendation=delegated&&!options?.mapDrafts ? coachMapLineup(delegated==='A'?teamA:teamB,mapId) : undefined;
    const selected=options?.mapDrafts?.[i] ?? (recommendation ? {
      mapId,startingAttackSide:drafts?.[i]?.startingAttackSide??'A',
      ...(delegated==='A'?{teamAAgents:recommendation.agents,teamALineup:recommendation.ids}:
        {teamBAgents:recommendation.agents,teamBLineup:recommendation.ids}),
    }:undefined);
    if (selected && hasMapRotation(selected) && !validMapRotation(teamA,teamB,selected))
      throw new Error('Invalid registered map lineup');
    const a=resolveMapTeam(teamA,selected?.teamALineup), b=resolveMapTeam(teamB,selected?.teamBLineup);
    const score = simulateSingleMapScore(
      a, b, mapId, stream, upperBracketAdvantageTeamA,
      { forceStartingAttackSide: drafts?.[i]?.startingAttackSide ?? undefined, reportSeed: options?.reportSeed, teamAAgents:selected?.teamAAgents, teamBAgents:selected?.teamBAgents, captureTrainingAgents:options?.captureTrainingAgents },
    );
    const result = a!==teamA || b!==teamB ? {...score,participants:mapParticipants(a,b)} : score;
    mapResults.push(result);
    if (result.winnerId === teamA.id) {
      teamAMapsWon += 1;
    } else {
      teamBMapsWon += 1;
    }
  }

  const aWon = teamAMapsWon > teamBMapsWon;
  return {
    teamAMapsWon,
    teamBMapsWon,
    winnerId: aWon ? teamA.id : teamB.id,
    loserId: aWon ? teamB.id : teamA.id,
    mapResults,
    ...(bans.A?.length||bans.B?.length?{bansBySide:bans}:{}),
  };
}

// ============================================================================
// Bracket Builders & Propagation (12-Team Kickoff + 8-Team Double Elimination)
// ============================================================================

export function makeBracketMatch(params: {
  idPrefix: string;
  stage: MatchStageKind;
  tournamentId?: TournamentStageId;
  region?: RegionId;
  gslGroup?: GslGroupId;
  slot?: BracketSlotId;
  side: BracketSide;
  round: number;
  bestOf: 3 | 5;
  teamAId?: string | null;
  teamBId?: string | null;
  teamASeedLabel?: string;
  teamBSeedLabel?: string;
  upperBracketAdvantage?: boolean;
}): ScheduleMatch {
  return {
    id: params.slot ? `${params.idPrefix}-${params.slot.toLowerCase()}` : params.idPrefix,
    stage: params.stage,
    tournamentId: params.tournamentId,
    region: params.region,
    gslGroup: params.gslGroup,
    round: params.round,
    bracketSlot: params.slot,
    bracketSide: params.side,
    upperBracketAdvantage: params.upperBracketAdvantage,
    bestOf: params.bestOf,
    teamAId: params.teamAId ?? null,
    teamBId: params.teamBId ?? null,
    teamASeedLabel: params.teamASeedLabel,
    teamBSeedLabel: params.teamBSeedLabel,
    status: 'PENDING',
    teamAMapsWon: 0,
    teamBMapsWon: 0,
    winnerId: null,
    loserId: null,
    mapResults: [],
  };
}

export interface DoubleElimSeedPairing {
  slot: 'UB_QF1' | 'UB_QF2' | 'UB_QF3' | 'UB_QF4';
  teamAId: string;
  teamASeedLabel: string;
  teamBId: string;
  teamBSeedLabel: string;
}

export function build8TeamDoubleElimBracket(params: {
  idPrefix: string;
  stage: MatchStageKind;
  tournamentId?: TournamentStageId;
  region?: RegionId;
  qfPairings: DoubleElimSeedPairing[];
  // The #1 seed is fixed in each upper semifinal; #4 starts in the lower bracket.
  groupSeeds?: { alphaFirst: string; omegaFirst: string; alphaFourth: string; omegaFourth: string };
}): ScheduleMatch[] {
  const seeds = params.groupSeeds;
  const qfMatches: ScheduleMatch[] = params.qfPairings.map((qf) =>
    makeBracketMatch({
      idPrefix: params.idPrefix,
      stage: params.stage,
      tournamentId: params.tournamentId,
      region: params.region,
      slot: qf.slot,
      side: 'UPPER',
      round: 1,
      bestOf: 3,
      teamAId: qf.teamAId,
      teamASeedLabel: qf.teamASeedLabel,
      teamBId: qf.teamBId,
      teamBSeedLabel: qf.teamBSeedLabel,
    }),
  );

  const common = {
    idPrefix: params.idPrefix,
    stage: params.stage,
    tournamentId: params.tournamentId,
    region: params.region,
  };

  return [
    ...qfMatches,
    makeBracketMatch({
      ...common,
      slot: 'UB_SF1',
      side: 'UPPER',
      round: 2,
      bestOf: 3,
      teamBId: seeds?.omegaFirst,
      teamASeedLabel: 'UB QF1 胜者',
      teamBSeedLabel: seeds ? 'Omega #1' : 'UB QF2 胜者',
    }),
    makeBracketMatch({
      ...common,
      slot: 'UB_SF2',
      side: 'UPPER',
      round: 2,
      bestOf: 3,
      teamBId: seeds?.alphaFirst,
      teamASeedLabel: 'UB QF3 胜者',
      teamBSeedLabel: seeds ? 'Alpha #1' : 'UB QF4 胜者',
    }),
    makeBracketMatch({
      ...common,
      slot: 'LB_R1_1',
      side: 'LOWER',
      round: 2,
      bestOf: 3,
      teamBId: seeds?.alphaFourth,
      teamASeedLabel: 'UB QF1 败者',
      teamBSeedLabel: seeds ? 'Alpha #4' : 'UB QF2 败者',
    }),
    makeBracketMatch({
      ...common,
      slot: 'LB_R1_2',
      side: 'LOWER',
      round: 2,
      bestOf: 3,
      teamBId: seeds?.omegaFourth,
      teamASeedLabel: 'UB QF3 败者',
      teamBSeedLabel: seeds ? 'Omega #4' : 'UB QF4 败者',
    }),
    makeBracketMatch({
      ...common,
      slot: 'UB_F',
      side: 'UPPER',
      round: 3,
      bestOf: 3,
      teamASeedLabel: 'UB SF1 胜者',
      teamBSeedLabel: 'UB SF2 胜者',
    }),
    makeBracketMatch({
      ...common,
      slot: 'LB_QF1',
      side: 'LOWER',
      round: 3,
      bestOf: 3,
      teamASeedLabel: 'LB R1-1 胜者',
      teamBSeedLabel: 'UB SF2 败者 (交叉落位)',
    }),
    makeBracketMatch({
      ...common,
      slot: 'LB_QF2',
      side: 'LOWER',
      round: 3,
      bestOf: 3,
      teamASeedLabel: 'LB R1-2 胜者',
      teamBSeedLabel: 'UB SF1 败者 (交叉落位)',
    }),
    makeBracketMatch({
      ...common,
      slot: 'LB_SF',
      side: 'LOWER',
      round: 4,
      bestOf: 3,
      teamASeedLabel: 'LB QF1 胜者',
      teamBSeedLabel: 'LB QF2 胜者',
    }),
    makeBracketMatch({
      ...common,
      slot: 'LB_F',
      side: 'LOWER',
      round: 5,
      bestOf: 5,
      teamASeedLabel: 'UB Final 败者',
      teamBSeedLabel: 'LB SF 胜者',
    }),
    makeBracketMatch({
      ...common,
      slot: 'GF',
      side: 'FINAL',
      round: 6,
      bestOf: 5,
      teamASeedLabel: 'UB Final 胜者 · BP优先权',
      teamBSeedLabel: 'LB Final 胜者',
      upperBracketAdvantage: true,
    }),
  ];
}

export function isDoubleEliminationBracket(bracket: ScheduleMatch[]): boolean {
  const slots = new Set(bracket.map((m) => m.bracketSlot));
  return (
    slots.size === bracket.length &&
    [...DOUBLE_ELIM_SLOTS].every((slot) =>
      slots.has(slot) || (bracket.length === 12 && (slot === 'UB_QF2' || slot === 'UB_QF4'))) &&
    (bracket.length === 14 || (bracket.length === 12 && !slots.has('UB_QF2') && !slots.has('UB_QF4')))
  );
}

export function regionalPlayoffsComplete(brackets: Record<RegionId, ScheduleMatch[]> | null): boolean {
  if (!brackets) return false;
  const matches = Object.values(brackets).flat();
  return matches.length > 0 && matches.every((m) => m.status === 'COMPLETED');
}

export function isKickoff12Bracket(bracket: ScheduleMatch[]): boolean {
  return (
    bracket.length === 22 &&
    bracket.every((m) => m.bracketSlot !== undefined && KICKOFF_12_SLOTS.has(m.bracketSlot))
  );
}

export function propagateBracketWinners(bracket: ScheduleMatch[]): ScheduleMatch[] {
  if (bracket.some((match) => match.bracketFeeds)) {
    const byId = new Map(bracket.map((match) => [match.id, match]));
    const resolve = (feed: NonNullable<ScheduleMatch['bracketFeeds']>[number], existing: string | null) => {
      if (!feed) return existing;
      const match = byId.get(feed.matchId);
      if (match?.status !== 'COMPLETED') return null;
      return feed.result === 'winner' ? match.winnerId : getMatchLoserId(match);
    };
    return bracket.map((match) => match.status === 'COMPLETED' || !match.bracketFeeds ? match : {
      ...match,
      teamAId: resolve(match.bracketFeeds[0], match.teamAId),
      teamBId: resolve(match.bracketFeeds[1], match.teamBId),
    });
  }

  const cloned = bracket.map((m) => {
    const loserId = getMatchLoserId(m);
    return loserId !== null ? { ...m, loserId } : { ...m };
  });

  const bySlot = new Map<BracketSlotId, ScheduleMatch>();
  for (const m of cloned) {
    if (m.bracketSlot) {
      bySlot.set(m.bracketSlot, m);
    }
  }

  const has12TeamSlots = bySlot.has('UB_R1_1') || bySlot.has('LB_R2_1');

  const ubR1_1 = bySlot.get('UB_R1_1');
  const ubR1_2 = bySlot.get('UB_R1_2');
  const ubR1_3 = bySlot.get('UB_R1_3');
  const ubR1_4 = bySlot.get('UB_R1_4');

  const ubQf1 = bySlot.get('UB_QF1');
  const ubQf2 = bySlot.get('UB_QF2');
  const ubQf3 = bySlot.get('UB_QF3');
  const ubQf4 = bySlot.get('UB_QF4');
  const ubSf1 = bySlot.get('UB_SF1');
  const ubSf2 = bySlot.get('UB_SF2');
  const ubF = bySlot.get('UB_F');

  const lbR1_1 = bySlot.get('LB_R1_1');
  const lbR1_2 = bySlot.get('LB_R1_2');
  const lbR1_3 = bySlot.get('LB_R1_3');
  const lbR1_4 = bySlot.get('LB_R1_4');
  const lbR2_1 = bySlot.get('LB_R2_1');
  const lbR2_2 = bySlot.get('LB_R2_2');
  const lbQf1 = bySlot.get('LB_QF1');
  const lbQf2 = bySlot.get('LB_QF2');
  const lbSf = bySlot.get('LB_SF');
  const lbF = bySlot.get('LB_F');
  const gf = bySlot.get('GF');

  if (has12TeamSlots) {
    if (ubQf1 && ubR1_1?.winnerId) ubQf1.teamBId = ubR1_1.winnerId;
    if (ubQf2 && ubR1_2?.winnerId) ubQf2.teamBId = ubR1_2.winnerId;
    if (ubQf3 && ubR1_3?.winnerId) ubQf3.teamBId = ubR1_3.winnerId;
    if (ubQf4 && ubR1_4?.winnerId) ubQf4.teamBId = ubR1_4.winnerId;
  }

  if (ubSf1) {
    if (ubQf1?.winnerId) ubSf1.teamAId = ubQf1.winnerId;
    if (ubQf2?.winnerId) ubSf1.teamBId = ubQf2.winnerId;
  }
  if (ubSf2) {
    if (ubQf3?.winnerId) ubSf2.teamAId = ubQf3.winnerId;
    if (ubQf4?.winnerId) ubSf2.teamBId = ubQf4.winnerId;
  }
  if (ubF) {
    if (ubSf1?.winnerId) ubF.teamAId = ubSf1.winnerId;
    if (ubSf2?.winnerId) ubF.teamBId = ubSf2.winnerId;
  }

  if (has12TeamSlots) {
    if (lbR1_1) {
      const qfL1 = getMatchLoserId(ubQf1);
      const r1L3 = getMatchLoserId(ubR1_3);
      if (qfL1) lbR1_1.teamAId = qfL1;
      if (r1L3) lbR1_1.teamBId = r1L3;
    }
    if (lbR1_2) {
      const qfL2 = getMatchLoserId(ubQf2);
      const r1L4 = getMatchLoserId(ubR1_4);
      if (qfL2) lbR1_2.teamAId = qfL2;
      if (r1L4) lbR1_2.teamBId = r1L4;
    }
    if (lbR1_3) {
      const qfL3 = getMatchLoserId(ubQf3);
      const r1L1 = getMatchLoserId(ubR1_1);
      if (qfL3) lbR1_3.teamAId = qfL3;
      if (r1L1) lbR1_3.teamBId = r1L1;
    }
    if (lbR1_4) {
      const qfL4 = getMatchLoserId(ubQf4);
      const r1L2 = getMatchLoserId(ubR1_2);
      if (qfL4) lbR1_4.teamAId = qfL4;
      if (r1L2) lbR1_4.teamBId = r1L2;
    }

    if (lbR2_1) {
      if (lbR1_1?.winnerId) lbR2_1.teamAId = lbR1_1.winnerId;
      if (lbR1_2?.winnerId) lbR2_1.teamBId = lbR1_2.winnerId;
    }
    if (lbR2_2) {
      if (lbR1_3?.winnerId) lbR2_2.teamAId = lbR1_3.winnerId;
      if (lbR1_4?.winnerId) lbR2_2.teamBId = lbR1_4.winnerId;
    }

    if (lbQf1) {
      if (lbR2_1?.winnerId) lbQf1.teamAId = lbR2_1.winnerId;
      const drop = getMatchLoserId(ubSf2);
      if (drop) lbQf1.teamBId = drop;
    }
    if (lbQf2) {
      if (lbR2_2?.winnerId) lbQf2.teamAId = lbR2_2.winnerId;
      const drop = getMatchLoserId(ubSf1);
      if (drop) lbQf2.teamBId = drop;
    }
  } else {
    if (lbR1_1) {
      const loser1 = getMatchLoserId(ubQf1);
      const loser2 = getMatchLoserId(ubQf2);
      if (loser1) lbR1_1.teamAId = loser1;
      if (loser2) lbR1_1.teamBId = loser2;
    }
    if (lbR1_2) {
      const loser3 = getMatchLoserId(ubQf3);
      const loser4 = getMatchLoserId(ubQf4);
      if (loser3) lbR1_2.teamAId = loser3;
      if (loser4) lbR1_2.teamBId = loser4;
    }

    if (lbQf1) {
      if (lbR1_1?.winnerId) lbQf1.teamAId = lbR1_1.winnerId;
      const crossDrop = getMatchLoserId(ubSf2);
      if (crossDrop) lbQf1.teamBId = crossDrop;
    }
    if (lbQf2) {
      if (lbR1_2?.winnerId) lbQf2.teamAId = lbR1_2.winnerId;
      const crossDrop = getMatchLoserId(ubSf1);
      if (crossDrop) lbQf2.teamBId = crossDrop;
    }
  }

  if (lbSf) {
    if (lbQf1?.winnerId) lbSf.teamAId = lbQf1.winnerId;
    if (lbQf2?.winnerId) lbSf.teamBId = lbQf2.winnerId;
  }
  if (lbF) {
    const ubFLoser = getMatchLoserId(ubF);
    if (ubFLoser) lbF.teamAId = ubFLoser;
    if (lbSf?.winnerId) lbF.teamBId = lbSf.winnerId;
  }
  if (gf) {
    if (ubF?.winnerId) gf.teamAId = ubF.winnerId;
    if (lbF?.winnerId) gf.teamBId = lbF.winnerId;
  }

  return cloned;
}

// ============================================================================
// Stage 1 (Official Calendar): Regional Kickoff (4 Regions × 12-Team Double Elim)
// ============================================================================

export function generateKickoffRegionBracket(
  region: RegionId,
  teams: Record<string, Team>,
  seedOrder?: readonly string[],
): ScheduleMatch[] {
  const regionTeams = Object.values(teams)
    .filter((t) => t.region === region)
    .sort((a, b) => {
      const ovrDiff = getTeamAverageRating(b) - getTeamAverageRating(a);
      if (ovrDiff !== 0) return ovrDiff;
      const pDiff = (b.isPartner ? 1 : 0) - (a.isPartner ? 1 : 0);
      if (pDiff !== 0) return pDiff;
      return a.id.localeCompare(b.id);
    });

  if (regionTeams.length !== 12) {
    throw new Error(`Region ${region} expected 12 teams for Kickoff, found ${regionTeams.length}`);
  }

  const s = seedOrder ? seedOrder.map((id) => teams[id]!) : regionTeams;
  const regTag = REGIONS_BY_ID[region].shortName;
  const common = {
    idPrefix: `ko-${region.toLowerCase()}`,
    stage: 'KICKOFF' as const,
    tournamentId: 'KICKOFF' as const,
    region,
  };

  return [
    makeBracketMatch({
      ...common,
      slot: 'UB_R1_1',
      side: 'UPPER',
      round: 1,
      bestOf: 3,
      teamAId: s[7]!.id,
      teamASeedLabel: `${regTag} #8 种子`,
      teamBId: s[8]!.id,
      teamBSeedLabel: `${regTag} #9 种子`,
    }),
    makeBracketMatch({
      ...common,
      slot: 'UB_R1_2',
      side: 'UPPER',
      round: 1,
      bestOf: 3,
      teamAId: s[4]!.id,
      teamASeedLabel: `${regTag} #5 种子`,
      teamBId: s[11]!.id,
      teamBSeedLabel: `${regTag} #12 种子`,
    }),
    makeBracketMatch({
      ...common,
      slot: 'UB_R1_3',
      side: 'UPPER',
      round: 1,
      bestOf: 3,
      teamAId: s[6]!.id,
      teamASeedLabel: `${regTag} #7 种子`,
      teamBId: s[9]!.id,
      teamBSeedLabel: `${regTag} #10 种子`,
    }),
    makeBracketMatch({
      ...common,
      slot: 'UB_R1_4',
      side: 'UPPER',
      round: 1,
      bestOf: 3,
      teamAId: s[5]!.id,
      teamASeedLabel: `${regTag} #6 种子`,
      teamBId: s[10]!.id,
      teamBSeedLabel: `${regTag} #11 种子`,
    }),
    makeBracketMatch({
      ...common,
      slot: 'UB_QF1',
      side: 'UPPER',
      round: 2,
      bestOf: 3,
      teamAId: s[0]!.id,
      teamASeedLabel: `${regTag} #1 种子 (轮空)`,
      teamBSeedLabel: 'UB R1-1 胜者',
    }),
    makeBracketMatch({
      ...common,
      slot: 'UB_QF2',
      side: 'UPPER',
      round: 2,
      bestOf: 3,
      teamAId: s[3]!.id,
      teamASeedLabel: `${regTag} #4 种子 (轮空)`,
      teamBSeedLabel: 'UB R1-2 胜者',
    }),
    makeBracketMatch({
      ...common,
      slot: 'UB_QF3',
      side: 'UPPER',
      round: 2,
      bestOf: 3,
      teamAId: s[1]!.id,
      teamASeedLabel: `${regTag} #2 种子 (轮空)`,
      teamBSeedLabel: 'UB R1-3 胜者',
    }),
    makeBracketMatch({
      ...common,
      slot: 'UB_QF4',
      side: 'UPPER',
      round: 2,
      bestOf: 3,
      teamAId: s[2]!.id,
      teamASeedLabel: `${regTag} #3 种子 (轮空)`,
      teamBSeedLabel: 'UB R1-4 胜者',
    }),
    makeBracketMatch({
      ...common,
      slot: 'UB_SF1',
      side: 'UPPER',
      round: 3,
      bestOf: 3,
      teamASeedLabel: 'UB QF1 胜者',
      teamBSeedLabel: 'UB QF2 胜者',
    }),
    makeBracketMatch({
      ...common,
      slot: 'UB_SF2',
      side: 'UPPER',
      round: 3,
      bestOf: 3,
      teamASeedLabel: 'UB QF3 胜者',
      teamBSeedLabel: 'UB QF4 胜者',
    }),
    makeBracketMatch({
      ...common,
      slot: 'LB_R1_1',
      side: 'LOWER',
      round: 3,
      bestOf: 3,
      teamASeedLabel: 'UB QF1 败者',
      teamBSeedLabel: 'UB R1-3 败者',
    }),
    makeBracketMatch({
      ...common,
      slot: 'LB_R1_2',
      side: 'LOWER',
      round: 3,
      bestOf: 3,
      teamASeedLabel: 'UB QF2 败者',
      teamBSeedLabel: 'UB R1-4 败者',
    }),
    makeBracketMatch({
      ...common,
      slot: 'LB_R1_3',
      side: 'LOWER',
      round: 3,
      bestOf: 3,
      teamASeedLabel: 'UB QF3 败者',
      teamBSeedLabel: 'UB R1-1 败者',
    }),
    makeBracketMatch({
      ...common,
      slot: 'LB_R1_4',
      side: 'LOWER',
      round: 3,
      bestOf: 3,
      teamASeedLabel: 'UB QF4 败者',
      teamBSeedLabel: 'UB R1-2 败者',
    }),
    makeBracketMatch({
      ...common,
      slot: 'UB_F',
      side: 'UPPER',
      round: 4,
      bestOf: 3,
      teamASeedLabel: 'UB SF1 胜者',
      teamBSeedLabel: 'UB SF2 胜者',
    }),
    makeBracketMatch({
      ...common,
      slot: 'LB_R2_1',
      side: 'LOWER',
      round: 4,
      bestOf: 3,
      teamASeedLabel: 'LB R1-1 胜者',
      teamBSeedLabel: 'LB R1-2 胜者',
    }),
    makeBracketMatch({
      ...common,
      slot: 'LB_R2_2',
      side: 'LOWER',
      round: 4,
      bestOf: 3,
      teamASeedLabel: 'LB R1-3 胜者',
      teamBSeedLabel: 'LB R1-4 胜者',
    }),
    makeBracketMatch({
      ...common,
      slot: 'LB_QF1',
      side: 'LOWER',
      round: 5,
      bestOf: 3,
      teamASeedLabel: 'LB R2-1 胜者',
      teamBSeedLabel: 'UB SF2 败者',
    }),
    makeBracketMatch({
      ...common,
      slot: 'LB_QF2',
      side: 'LOWER',
      round: 5,
      bestOf: 3,
      teamASeedLabel: 'LB R2-2 胜者',
      teamBSeedLabel: 'UB SF1 败者',
    }),
    makeBracketMatch({
      ...common,
      slot: 'LB_SF',
      side: 'LOWER',
      round: 6,
      bestOf: 3,
      teamASeedLabel: 'LB QF1 胜者',
      teamBSeedLabel: 'LB QF2 胜者',
    }),
    makeBracketMatch({
      ...common,
      slot: 'LB_F',
      side: 'LOWER',
      round: 7,
      bestOf: 5,
      teamASeedLabel: 'UB Final 败者',
      teamBSeedLabel: 'LB SF 胜者',
    }),
    makeBracketMatch({
      ...common,
      slot: 'GF',
      side: 'FINAL',
      round: 8,
      bestOf: 5,
      teamASeedLabel: 'UB Final 胜者 · BP优先权',
      teamBSeedLabel: 'LB Final 胜者',
      upperBracketAdvantage: true,
    }),
  ];
}

export function generateAllKickoffBrackets(
  teams: Record<string, Team>,
): Record<RegionId, ScheduleMatch[]> {
  return {
    CN: generateKickoffRegionBracket('CN', teams),
    Pacific: generateKickoffRegionBracket('Pacific', teams),
    Americas: generateKickoffRegionBracket('Americas', teams),
    EMEA: generateKickoffRegionBracket('EMEA', teams),
  };
}

export function extractBracketTopPlacements(bracket: ScheduleMatch[]): {
  first: string | null;
  second: string | null;
  third: string | null;
  fourth: string | null;
  fifthSixth: string[];
} {
  const bySlot = new Map<BracketSlotId, ScheduleMatch>();
  for (const m of bracket) {
    if (m.bracketSlot) bySlot.set(m.bracketSlot, m);
  }
  const gf = bySlot.get('GF');
  const lbF = bySlot.get('LB_F');
  const lbSf = bySlot.get('LB_SF');
  const middleFinal = bySlot.get('MB_F');
  const lbQf1 = bySlot.get('LB_QF1');
  const lbQf2 = bySlot.get('LB_QF2');

  if (middleFinal) {
    const upperFinal = bySlot.get('UB_F');
    return {
      first: gf ? (gf.status === 'COMPLETED' ? gf.winnerId : null) : (upperFinal?.status === 'COMPLETED' ? upperFinal.winnerId : null),
      second: gf ? getMatchLoserId(gf) : (middleFinal.status === 'COMPLETED' ? middleFinal.winnerId : null),
      third: lbF?.status === 'COMPLETED' ? lbF.winnerId : null,
      fourth: getMatchLoserId(lbF),
      fifthSixth: [],
    };
  }

  const fifthSixth = [getMatchLoserId(lbQf1), getMatchLoserId(lbQf2)].filter(
    (id): id is string => Boolean(id),
  );

  return {
    first: gf?.status === 'COMPLETED' ? gf.winnerId : null,
    second: gf?.status === 'COMPLETED' ? getMatchLoserId(gf) : null,
    third: lbF?.status === 'COMPLETED' ? getMatchLoserId(lbF) : null,
    fourth: lbSf?.status === 'COMPLETED' ? getMatchLoserId(lbSf) : null,
    fifthSixth,
  };
}

// ============================================================================
// Masters Tournaments (Santiago & London: 4 #1 Seeds Bye + 8-Team Swiss -> 8-Team DE)
// ============================================================================

function mastersFixturePrefix(year: number | undefined, id: MastersTournamentState['id'], slug?: string) {
  const suffix = slug ?? (id === 'MASTERS_SANTIAGO' ? 'ms' : 'ml');
  return year ? `hist-${year}:${suffix}` : suffix;
}

export function createMastersTournamentState(params: {
  id: 'MASTERS_SANTIAGO' | 'MASTERS_LONDON';
  nameZh: string;
  qualifiersByRegion: Record<RegionId, [string, string, string]>;
  format2024?: 'SHANGHAI';
  historicalYear?: HistoricalYear;
}): MastersTournamentState {
  const { id, nameZh, qualifiersByRegion } = params;
  const year = params.historicalYear ?? (params.format2024 ? 2024 : undefined);
  const rule = historicalMastersRule(year, id);
  const prefix = mastersFixturePrefix(year, id, rule?.slug);

  const topSeeds = REGION_IDS.map((region) => ({
    teamId: qualifiersByRegion[region][0],
    region,
  }));

  const swissRecords: Record<string, SwissTeamRecord> = {};
  for (const region of REGION_IDS) {
    const [, seed2, seed3] = qualifiersByRegion[region];
    swissRecords[seed2] = {
      teamId: seed2,
      region,
      seed: 2,
      wins: 0,
      losses: 0,
      status: 'ACTIVE',
      opponentsPlayed: [],
    };
    swissRecords[seed3] = {
      teamId: seed3,
      region,
      seed: 3,
      wins: 0,
      losses: 0,
      status: 'ACTIVE',
      opponentsPlayed: [],
    };
  }

  const r1Pairs: Array<[RegionId, RegionId]> = [
    ['CN', 'EMEA'],
    ['Pacific', 'Americas'],
    ['Americas', 'Pacific'],
    ['EMEA', 'CN'],
  ];

  const historicalPool = params.format2024 ? shuffled(Object.values(swissRecords)) : null;
  const swissMatches: ScheduleMatch[] = r1Pairs.map(([regA, regB], idx) => ({
    id: `${prefix}-swiss-r1-m${idx + 1}`,
    stage: 'MASTERS_SWISS',
    tournamentId: id,
    swissPool: '0-0',
    round: 1,
    bracketSide: 'SWISS',
    bestOf: 3,
    teamAId: historicalPool?.[idx*2]?.teamId ?? qualifiersByRegion[regA][1],
    teamBId: historicalPool?.[idx*2+1]?.teamId ?? qualifiersByRegion[regB][2],
    teamASeedLabel: historicalPool ? undefined : `${REGIONS_BY_ID[regA].shortName} #2`,
    teamBSeedLabel: historicalPool ? undefined : `${REGIONS_BY_ID[regB].shortName} #3`,
    status: 'PENDING',
    teamAMapsWon: 0,
    teamBMapsWon: 0,
    winnerId: null,
    loserId: null,
    mapResults: [],
  }));

  return {
    id,
    nameZh,
    ...(params.format2024 ? {format2024:params.format2024} : {}),
    ...(params.historicalYear ? { historicalYear: params.historicalYear } : {}),
    topSeeds,
    swissRecords,
    swissMatches,
    playoffMatches: [],
    championTeamId: null,
  };
}

function pairFourTeamsSwiss(
  poolTeams: SwissTeamRecord[],
): Array<[SwissTeamRecord, SwissTeamRecord]> {
  if (poolTeams.length !== 4) {
    const pairs: Array<[SwissTeamRecord, SwissTeamRecord]> = [];
    for (let i = 0; i + 1 < poolTeams.length; i += 2) {
      pairs.push([poolTeams[i]!, poolTeams[i + 1]!]);
    }
    return pairs;
  }

  const candidateIndices: Array<[[number, number], [number, number]]> = [
    [
      [0, 1],
      [2, 3],
    ],
    [
      [0, 2],
      [1, 3],
    ],
    [
      [0, 3],
      [1, 2],
    ],
  ];

  let bestScore = -Infinity;
  let bestPair = candidateIndices[0]!;

  for (const [p1, p2] of candidateIndices) {
    let score = 0;
    for (const [ia, ib] of [p1, p2]) {
      const a = poolTeams[ia]!;
      const b = poolTeams[ib]!;
      if (a.opponentsPlayed.includes(b.teamId)) score -= 1000;
      if (a.region === b.region) score -= 25;
      if (a.seed !== b.seed) score += 2;
    }
    if (score > bestScore) {
      bestScore = score;
      bestPair = [p1, p2];
    }
  }

  return [
    [poolTeams[bestPair[0][0]]!, poolTeams[bestPair[0][1]]!],
    [poolTeams[bestPair[1][0]]!, poolTeams[bestPair[1][1]]!],
  ];
}

function pairTopSeedsWithSwissQualifiers(
  topSeeds: Array<{ teamId: string; region: RegionId }>,
  swissQualifiers: SwissTeamRecord[],
): Array<{ top: { teamId: string; region: RegionId }; swiss: SwissTeamRecord }> {
  const order: RegionId[] = ['CN', 'Americas', 'Pacific', 'EMEA'];
  const orderedTop = order
    .map((r) => topSeeds.find((t) => t.region === r))
    .filter((t): t is { teamId: string; region: RegionId } => Boolean(t));

  const perms: number[][] = [];
  const gen = (cur: number[]) => {
    if (cur.length === 4) {
      perms.push([...cur]);
      return;
    }
    for (let i = 0; i < 4; i += 1) {
      if (!cur.includes(i)) {
        cur.push(i);
        gen(cur);
        cur.pop();
      }
    }
  };
  gen([]);

  let bestScore = -Infinity;
  let bestPerm = perms[0]!;
  for (const perm of perms) {
    let score = 0;
    for (let i = 0; i < 4; i += 1) {
      const top = orderedTop[i]!;
      const sw = swissQualifiers[perm[i]!]!;
      if (top.region === sw.region) score -= 100;
      if (i % 2 === 0 && sw.losses === 0) score += 2;
    }
    if (score > bestScore) {
      bestScore = score;
      bestPerm = perm;
    }
  }

  return orderedTop.map((top, idx) => ({
    top,
    swiss: swissQualifiers[bestPerm[idx]!]!,
  }));
}

export function advanceMastersTournamentState(
  masters: MastersTournamentState,
): MastersTournamentState {
  const year = masters.historicalYear ?? (masters.format2024 ? 2024 : undefined);
  const rule = historicalMastersRule(year, masters.id);
  const prefix = mastersFixturePrefix(year, masters.id, rule?.slug);
  const fourTeamPlayoffs = masters.topSeeds.length === 0;
  const poolPairs = (pool:SwissTeamRecord[])=>{
    if(!masters.format2024 && !fourTeamPlayoffs) return pairFourTeamsSwiss(pool);
    const sorted=shuffled(pool);
    return Array.from({length:sorted.length/2},(_,i)=>[sorted[i*2]!,sorted[i*2+1]!] as [SwissTeamRecord,SwissTeamRecord]);
  };

  const nextRecords: Record<string, SwissTeamRecord> = {};
  for (const [id, rec] of Object.entries(masters.swissRecords)) {
    nextRecords[id] = {
      ...rec,
      wins: 0,
      losses: 0,
      status: 'ACTIVE',
      opponentsPlayed: [],
    };
  }

  const orderedSwiss = [...masters.swissMatches].sort((a, b) => a.round - b.round);
  for (const m of orderedSwiss) {
    if (m.status !== 'COMPLETED' || !m.winnerId || !m.teamAId || !m.teamBId) continue;
    const loserId = getMatchLoserId(m);
    const recA = nextRecords[m.teamAId];
    const recB = nextRecords[m.teamBId];
    if (recA && recB) {
      if (!recA.opponentsPlayed.includes(m.teamBId)) recA.opponentsPlayed.push(m.teamBId);
      if (!recB.opponentsPlayed.includes(m.teamAId)) recB.opponentsPlayed.push(m.teamAId);
    }
    if (nextRecords[m.winnerId]) {
      nextRecords[m.winnerId]!.wins += 1;
    }
    if (loserId && nextRecords[loserId]) {
      nextRecords[loserId]!.losses += 1;
    }
  }

  for (const rec of Object.values(nextRecords)) {
    rec.status =
      rec.wins >= 2 ? 'QUALIFIED' : rec.losses >= 2 ? 'ELIMINATED' : 'ACTIVE';
  }

  const nextSwissMatches = [...masters.swissMatches];

  const r1Matches = nextSwissMatches.filter((m) => m.round === 1);
  const r2Matches = nextSwissMatches.filter((m) => m.round === 2);
  if (r1Matches.length === 4 && r1Matches.every((m) => m.status === 'COMPLETED') && r2Matches.length === 0) {
    const pool10 = Object.values(nextRecords)
      .filter((r) => r.wins === 1 && r.losses === 0)
      .sort((a, b) => a.teamId.localeCompare(b.teamId));
    const pool01 = Object.values(nextRecords)
      .filter((r) => r.wins === 0 && r.losses === 1)
      .sort((a, b) => a.teamId.localeCompare(b.teamId));

    const pairs10 = poolPairs(pool10);
    const pairs01 = poolPairs(pool01);

    pairs10.forEach(([a, b], idx) => {
      nextSwissMatches.push({
        id: `${prefix}-swiss-r2-hi${idx + 1}`,
        stage: 'MASTERS_SWISS',
        tournamentId: masters.id,
        swissPool: '1-0',
        round: 2,
        bracketSide: 'SWISS',
        bestOf: 3,
        teamAId: a.teamId,
        teamBId: b.teamId,
        teamASeedLabel: `${REGIONS_BY_ID[a.region].shortName} #${a.seed} (1-0)`,
        teamBSeedLabel: `${REGIONS_BY_ID[b.region].shortName} #${b.seed} (1-0)`,
        status: 'PENDING',
        teamAMapsWon: 0,
        teamBMapsWon: 0,
        winnerId: null,
        loserId: null,
        mapResults: [],
      });
    });

    pairs01.forEach(([a, b], idx) => {
      nextSwissMatches.push({
        id: `${prefix}-swiss-r2-lo${idx + 1}`,
        stage: 'MASTERS_SWISS',
        tournamentId: masters.id,
        swissPool: '0-1',
        round: 2,
        bracketSide: 'SWISS',
        bestOf: 3,
        teamAId: a.teamId,
        teamBId: b.teamId,
        teamASeedLabel: `${REGIONS_BY_ID[a.region].shortName} #${a.seed} (0-1)`,
        teamBSeedLabel: `${REGIONS_BY_ID[b.region].shortName} #${b.seed} (0-1)`,
        status: 'PENDING',
        teamAMapsWon: 0,
        teamBMapsWon: 0,
        winnerId: null,
        loserId: null,
        mapResults: [],
      });
    });
  }

  const currentR2 = nextSwissMatches.filter((m) => m.round === 2);
  const r3Matches = nextSwissMatches.filter((m) => m.round === 3);
  if (currentR2.length === 4 && currentR2.every((m) => m.status === 'COMPLETED') && r3Matches.length === 0) {
    const pool11 = Object.values(nextRecords)
      .filter((r) => r.wins === 1 && r.losses === 1)
      .sort((a, b) => a.teamId.localeCompare(b.teamId));

    const pairs11 = poolPairs(pool11);
    pairs11.forEach(([a, b], idx) => {
      nextSwissMatches.push({
        id: `${prefix}-swiss-r3-m${idx + 1}`,
        stage: 'MASTERS_SWISS',
        tournamentId: masters.id,
        swissPool: '1-1',
        round: 3,
        bracketSide: 'SWISS',
        bestOf: 3,
        teamAId: a.teamId,
        teamBId: b.teamId,
        teamASeedLabel: `${REGIONS_BY_ID[a.region].shortName} #${a.seed} (1-1)`,
        teamBSeedLabel: `${REGIONS_BY_ID[b.region].shortName} #${b.seed} (1-1)`,
        status: 'PENDING',
        teamAMapsWon: 0,
        teamBMapsWon: 0,
        winnerId: null,
        loserId: null,
        mapResults: [],
      });
    });
  }

  let nextPlayoffs = masters.playoffMatches;
  const swissQualified = Object.values(nextRecords)
    .filter((r) => r.status === 'QUALIFIED')
    .sort((a, b) => {
      if (a.losses !== b.losses) return a.losses - b.losses;
      return a.teamId.localeCompare(b.teamId);
    });

  if (swissQualified.length === 4 && nextPlayoffs.length === 0 && fourTeamPlayoffs) {
    const [a,b,c,d]=shuffled(swissQualified).map(r=>r.teamId);
    nextPlayoffs=build2024FourTeamBracket('MASTERS_PLAYOFFS',masters.id,`${rule!.slug}-playoffs`,a!,b!,undefined,year).map(m=>
      m.bracketSlot==='UB_SF2'?{...m,teamAId:c!,teamBId:d!}:m);
  } else if (swissQualified.length === 4 && nextPlayoffs.length === 0) {
    const pairings = pairTopSeedsWithSwissQualifiers(masters.topSeeds, swissQualified);
    const qfSlots = ['UB_QF1', 'UB_QF2', 'UB_QF3', 'UB_QF4'] as const;
    nextPlayoffs = build8TeamDoubleElimBracket({
      idPrefix: `${prefix}-po`,
      stage: 'MASTERS_PLAYOFFS',
      tournamentId: masters.id,
      qfPairings: pairings.map((pair, idx) => ({
        slot: qfSlots[idx]!,
        teamAId: pair.top.teamId,
        teamASeedLabel: `${REGIONS_BY_ID[pair.top.region].shortName} #1 (轮空种子)`,
        teamBId: pair.swiss.teamId,
        teamBSeedLabel: `${REGIONS_BY_ID[pair.swiss.region].shortName} #${pair.swiss.seed} (瑞士轮 ${pair.swiss.wins}-${pair.swiss.losses})`,
      })),
    });
  } else if (nextPlayoffs.length > 0) {
    nextPlayoffs = fourTeamPlayoffs ? advance2024FourTeamBracket(nextPlayoffs) : propagateBracketWinners(nextPlayoffs);
  }

  const gf = nextPlayoffs.find((m) => m.bracketSlot === 'GF');
  const championTeamId = gf?.status === 'COMPLETED' ? gf.winnerId : null;

  return {
    ...masters,
    swissRecords: nextRecords,
    swissMatches: nextSwissMatches,
    playoffMatches: nextPlayoffs,
    championTeamId,
  };
}

// ============================================================================
// Stage 1 & Stage 2 Regional Playoffs (4 Regions × 8-Team Double Elimination)
// ============================================================================

export function generateStageRegionalPlayoffs(params: {
  stageId: 'STAGE_1_PLAYOFFS' | 'STAGE_2_PLAYOFFS';
  idPrefix: string;
  teams: Record<string, Team>;
  regularSchedule: ScheduleMatch[];
  groupOverrides?: Record<string, SeasonGroup>;
  historicalYear?: HistoricalYear;
}): Record<RegionId, ScheduleMatch[]> {
  const result = {} as Record<RegionId, ScheduleMatch[]>;

  for (const region of REGION_IDS) {
    if (params.historicalYear && !params.regularSchedule.some((match) => match.region === region)) {
      result[region] = [];
      continue;
    }
    const alpha = computeGroupStandings(region, 'Alpha', params.teams, params.regularSchedule, {
      qualifyCount: 4,
      groupOverrides: params.groupOverrides,
      headToHeadFirst: !!params.historicalYear,
    });
    const omega = computeGroupStandings(region, 'Omega', params.teams, params.regularSchedule, {
      qualifyCount: 4,
      groupOverrides: params.groupOverrides,
      headToHeadFirst: !!params.historicalYear,
    });

    if (alpha.length < 4 || omega.length < 4) {
      throw new Error(`Region ${region} missing top 4 Alpha/Omega teams for playoffs`);
    }

    const qfPairings: DoubleElimSeedPairing[] = [
      {
        slot: 'UB_QF1',
        teamAId: alpha[0]!.teamId,
        teamASeedLabel: 'Alpha #1',
        teamBId: omega[3]!.teamId,
        teamBSeedLabel: 'Omega #4',
      },
      {
        slot: 'UB_QF2',
        teamAId: omega[1]!.teamId,
        teamASeedLabel: 'Omega #2',
        teamBId: alpha[2]!.teamId,
        teamBSeedLabel: 'Alpha #3',
      },
      {
        slot: 'UB_QF3',
        teamAId: omega[0]!.teamId,
        teamASeedLabel: 'Omega #1',
        teamBId: alpha[3]!.teamId,
        teamBSeedLabel: 'Alpha #4',
      },
      {
        slot: 'UB_QF4',
        teamAId: alpha[1]!.teamId,
        teamASeedLabel: 'Alpha #2',
        teamBId: omega[2]!.teamId,
        teamBSeedLabel: 'Omega #3',
      },
    ];

    // 2026 CN Stage 1 used a full upper bracket after extra seeding matches.
    const groupStarts = params.historicalYear === 2025 ||
      (params.historicalYear === 2026 && params.stageId === 'STAGE_1_PLAYOFFS' && region !== 'CN');
    result[region] = build8TeamDoubleElimBracket({
      idPrefix: `${params.idPrefix}-${region.toLowerCase()}`,
      stage: 'STAGE_PLAYOFFS',
      tournamentId: params.stageId,
      region,
      qfPairings: groupStarts ? [
        { ...qfPairings[3]!, slot: 'UB_QF1' },
        { ...qfPairings[1]!, slot: 'UB_QF3' },
      ] : qfPairings,
      groupSeeds: groupStarts ? {
        alphaFirst: alpha[0]!.teamId, omegaFirst: omega[0]!.teamId,
        alphaFourth: alpha[3]!.teamId, omegaFourth: omega[3]!.teamId,
      } : undefined,
    });
  }

  return result;
}

export function generateTop8PlayoffsBracket(
  teams: Record<string, Team>,
  regularSchedule: ScheduleMatch[],
): ScheduleMatch[] {
  const alphaChamp = (region: RegionId): string => {
    const row = computeGroupStandings(region, 'Alpha', teams, regularSchedule, {
      qualifyCount: 1,
    })[0];
    if (!row) throw new Error(`Missing Alpha #1 seed for region ${region}`);
    return row.teamId;
  };
  const omegaChamp = (region: RegionId): string => {
    const row = computeGroupStandings(region, 'Omega', teams, regularSchedule, {
      qualifyCount: 1,
    })[0];
    if (!row) throw new Error(`Missing Omega #1 seed for region ${region}`);
    return row.teamId;
  };

  return build8TeamDoubleElimBracket({
    idPrefix: 'po',
    stage: 'PLAYOFFS',
    qfPairings: [
      {
        slot: 'UB_QF1',
        teamAId: alphaChamp('CN'),
        teamASeedLabel: 'CN Alpha #1',
        teamBId: omegaChamp('EMEA'),
        teamBSeedLabel: 'EMEA Omega #1',
      },
      {
        slot: 'UB_QF2',
        teamAId: alphaChamp('Americas'),
        teamASeedLabel: 'AMER Alpha #1',
        teamBId: omegaChamp('Pacific'),
        teamBSeedLabel: 'APAC Omega #1',
      },
      {
        slot: 'UB_QF3',
        teamAId: alphaChamp('Pacific'),
        teamASeedLabel: 'APAC Alpha #1',
        teamBId: omegaChamp('Americas'),
        teamBSeedLabel: 'AMER Omega #1',
      },
      {
        slot: 'UB_QF4',
        teamAId: alphaChamp('EMEA'),
        teamASeedLabel: 'EMEA Alpha #1',
        teamBId: omegaChamp('CN'),
        teamBSeedLabel: 'CN Omega #1',
      },
    ],
  });
}

// ============================================================================
// Championship Points Board & Tiebreakers
// ============================================================================

export interface PointsComputationInput {
  teams: Record<string, Team>;
  historicalYear?: HistoricalYear;
  format2027?: boolean;
  kickoffBrackets?: Record<RegionId, ScheduleMatch[]>;
  mastersSantiago?: MastersTournamentState | null;
  stage1Regular?: ScheduleMatch[];
  stage1Playoffs?: Record<RegionId, ScheduleMatch[]>;
  mastersLondon?: MastersTournamentState | null;
  stage2Regular?: ScheduleMatch[];
  stage2Playoffs?: Record<RegionId, ScheduleMatch[]>;
  championsShanghai?: ChampionsTournamentState | null;
}

const POINTS_2026 = {
  kickoff: Object.values(KICKOFF_POINTS),
  mastersSantiago: Object.values(MASTERS_SANTIAGO_POINTS),
  stage1Playoffs: Object.values(STAGE_1_PLAYOFF_POINTS),
  mastersLondon: Object.values(MASTERS_LONDON_POINTS),
  stage2Playoffs: Object.values(STAGE_2_PLAYOFF_POINTS),
};

function eventFinish(bracket: ScheduleMatch[], swiss?: Record<string, SwissTeamRecord>): Map<string, number> {
  const finish = new Map<string, number>();
  for (const team of Object.values(swiss ?? {})) finish.set(team.teamId, 20 + team.losses - team.wins);
  for (const match of bracket) {
    const loser = getMatchLoserId(match);
    if (loser && match.bracketSide === 'LOWER') {
      finish.set(loser, Math.min(finish.get(loser) ?? 20, 20 - match.round));
    }
  }
  const p = extractBracketTopPlacements(bracket);
  [p.first, p.second, p.third, p.fourth, ...p.fifthSixth].forEach((teamId, i) => {
    if (teamId) finish.set(teamId, Math.min(i + 1, 5));
  });
  return finish;
}

function rankHistoricalPoints(input: PointsComputationInput, region: RegionId, rows: ChampionshipPointsRow[]) {
  const teams = rows.map((row) => input.teams[row.teamId]!);
  const played = (matches: ScheduleMatch[]) => matches.filter((match) => match.status === 'COMPLETED');
  const regular = played([...(input.stage1Regular ?? []), ...(input.stage2Regular ?? [])]);
  const all = played([...regular, ...(input.kickoffBrackets?.[region] ?? []),
    ...(input.stage1Playoffs?.[region] ?? []), ...(input.stage2Playoffs?.[region] ?? []),
    ...[input.mastersSantiago, input.mastersLondon].flatMap((event) => event ? [...event.swissMatches, ...event.playoffMatches] : [])]);
  const table = (members: Team[], matches: ScheduleMatch[]) => new Map(tallyAndSortStandings(region, 'Alpha', members, matches, 0)
    .map((row) => [row.teamId, row]));
  const season = table(teams, regular);
  const finishes = [
    eventFinish(input.stage2Playoffs?.[region] ?? []),
    eventFinish(input.mastersLondon?.playoffMatches ?? [], input.mastersLondon?.swissRecords),
    eventFinish(input.stage1Playoffs?.[region] ?? []),
    eventFinish(input.mastersSantiago?.playoffMatches ?? [], input.mastersSantiago?.swissRecords),
    eventFinish(input.kickoffBrackets?.[region] ?? []),
  ];
  const stage2 = table(teams, played(input.stage2Regular ?? []));
  const americas = region === 'Americas' && input.historicalYear === 2025;
  const byStats = (a: StandingRow, b: StandingRow) => b.wins - a.wins || b.mapDiff - a.mapDiff || b.roundDiff - a.roundDiff;
  const totals = [...new Set(rows.map((row) => row.totalPoints))].sort((a, b) => b - a);
  return totals.flatMap((points) => {
    const tied = rows.filter((row) => row.totalPoints === points);
    if (tied.length < 2) return tied;
    const members = tied.map((row) => input.teams[row.teamId]!);
    const mini = table(members, all);
    if (americas) {
      const stage2Order = (a: ChampionshipPointsRow, b: ChampionshipPointsRow) =>
        stage2.get(a.teamId)!.rank - stage2.get(b.teamId)!.rank || a.teamId.localeCompare(b.teamId);
      if (tied.length === 2) {
        return tied.sort((a, b) => byStats(mini.get(a.teamId)!, mini.get(b.teamId)!) || stage2Order(a, b));
      }
      const leagueMeetings = table(members, regular);
      if (tied.length === 3) {
        const first = tied.find((row) => {
          const stat = leagueMeetings.get(row.teamId)!;
          return stat.wins >= 2 && stat.losses === 0;
        });
        if (first) {
          const others = tied.filter((row) => row !== first);
          const direct = table(others.map((row) => input.teams[row.teamId]!), all);
          return [first, ...others.sort((a, b) => byStats(direct.get(a.teamId)!, direct.get(b.teamId)!) || stage2Order(a, b))];
        }
      }
      return tied.sort((a, b) => season.get(b.teamId)!.mapDiff - season.get(a.teamId)!.mapDiff ||
        season.get(b.teamId)!.roundDiff - season.get(a.teamId)!.roundDiff || stage2Order(a, b));
    }
    return tied.sort((a, b) => {
      for (const positions of finishes) {
        const placement = (positions.get(a.teamId) ?? 99) - (positions.get(b.teamId) ?? 99);
        if (placement) return placement;
      }
      return byStats(season.get(a.teamId)!, season.get(b.teamId)!) ||
        (tied.length === 2 ? byStats(mini.get(a.teamId)!, mini.get(b.teamId)!) : 0) || a.teamId.localeCompare(b.teamId);
    });
  });
}

function rankChampionshipPoints(
  input: PointsComputationInput,
  regionFilter?: RegionId,
): ChampionshipPointsRow[] {
  if (input.historicalYear === 2024) return points2024(input, regionFilter);
  const values = input.historicalYear === 2025 ? POINTS_2025 : POINTS_2026;
  const rowsById: Record<string, ChampionshipPointsRow> = {};

  for (const team of Object.values(input.teams)) {
    if (regionFilter && team.region !== regionFilter) continue;
    rowsById[team.id] = {
      teamId: team.id,
      region: team.region,
      rank: 0,
      kickoff: 0,
      mastersSantiago: 0,
      stage1Regular: 0,
      stage1Playoffs: 0,
      mastersLondon: 0,
      stage2Regular: 0,
      stage2Playoffs: 0,
      totalPoints: 0,
      seriesWins: 0,
      seriesLosses: 0,
      mapDiff: 0,
      roundDiff: 0,
      qualificationStatus: 'IN_POINTS_RACE',
    };
  }

  const recordMatchStats = (matches: ScheduleMatch[] | undefined) => {
    if (!matches) return;
    for (const m of matches) {
      if (m.status !== 'COMPLETED' || !m.teamAId || !m.teamBId) continue;
      const rowA = rowsById[m.teamAId];
      const rowB = rowsById[m.teamBId];

      let roundsA = 0;
      let roundsB = 0;
      for (const mr of m.mapResults) {
        roundsA += mr.teamAScore;
        roundsB += mr.teamBScore;
      }

      if (rowA) {
        if (m.winnerId === m.teamAId) rowA.seriesWins += 1;
        else rowA.seriesLosses += 1;
        rowA.mapDiff += m.teamAMapsWon - m.teamBMapsWon;
        rowA.roundDiff += roundsA - roundsB;
      }
      if (rowB) {
        if (m.winnerId === m.teamBId) rowB.seriesWins += 1;
        else rowB.seriesLosses += 1;
        rowB.mapDiff += m.teamBMapsWon - m.teamAMapsWon;
        rowB.roundDiff += roundsB - roundsA;
      }
    }
  };

  const award = (bracket: ScheduleMatch[], event: keyof typeof values) => {
    const p = extractBracketTopPlacements(bracket);
    [p.first, p.second, p.third, p.fourth, ...p.fifthSixth].forEach((teamId, i) => {
      const row = teamId && rowsById[teamId];
      if (row) row[event] += values[event][Math.min(i, 4)] ?? 0;
    });
  };

  for (const region of REGION_IDS) {
    const bracket = input.kickoffBrackets?.[region];
    if (!bracket) continue;
    recordMatchStats(bracket);
    award(bracket, 'kickoff');
  }

  if (input.mastersSantiago) {
    recordMatchStats(input.mastersSantiago.swissMatches);
    recordMatchStats(input.mastersSantiago.playoffMatches);
    award(input.mastersSantiago.playoffMatches, 'mastersSantiago');
  }

  if (input.stage1Regular) {
    recordMatchStats(input.stage1Regular);
    for (const m of input.stage1Regular) {
      if (m.status === 'COMPLETED' && m.winnerId && rowsById[m.winnerId]) {
        rowsById[m.winnerId]!.stage1Regular += 1;
      }
    }
  }
  for (const region of REGION_IDS) {
    const bracket = input.stage1Playoffs?.[region];
    if (!bracket) continue;
    recordMatchStats(bracket);
    award(bracket, 'stage1Playoffs');
  }

  if (input.mastersLondon) {
    recordMatchStats(input.mastersLondon.swissMatches);
    recordMatchStats(input.mastersLondon.playoffMatches);
    award(input.mastersLondon.playoffMatches, 'mastersLondon');
  }

  if (input.stage2Regular) {
    recordMatchStats(input.stage2Regular);
    for (const m of input.stage2Regular) {
      if (m.status === 'COMPLETED' && m.winnerId && rowsById[m.winnerId]) {
        rowsById[m.winnerId]!.stage2Regular += 1;
      }
    }
  }
  for (const region of REGION_IDS) {
    const bracket = input.stage2Playoffs?.[region];
    if (!bracket) continue;
    recordMatchStats(bracket);
    award(bracket, 'stage2Playoffs');
  }

  for (const row of Object.values(rowsById)) {
    row.totalPoints =
      row.kickoff +
      row.mastersSantiago +
      row.stage1Regular +
      row.stage1Playoffs +
      row.mastersLondon +
      row.stage2Regular +
      row.stage2Playoffs;
  }

  const comparePoints = (a: ChampionshipPointsRow, b: ChampionshipPointsRow): number => {
    if (b.totalPoints !== a.totalPoints) return b.totalPoints - a.totalPoints;
    const netA = a.seriesWins - a.seriesLosses;
    const netB = b.seriesWins - b.seriesLosses;
    if (netB !== netA) return netB - netA;
    if (b.seriesWins !== a.seriesWins) return b.seriesWins - a.seriesWins;
    if (b.mapDiff !== a.mapDiff) return b.mapDiff - a.mapDiff;
    if (b.roundDiff !== a.roundDiff) return b.roundDiff - a.roundDiff;
    return a.teamId.localeCompare(b.teamId);
  };

  const regionsToEvaluate = regionFilter ? [regionFilter] : REGION_IDS;
  const output: ChampionshipPointsRow[] = [];

  for (const region of regionsToEvaluate) {
    const rows = Object.values(rowsById).filter((r) => r.region === region);
    const regionRows = input.historicalYear ? rankHistoricalPoints(input, region, rows) : rows.sort(comparePoints);

    regionRows.forEach((row, i) => { row.rank = i + 1; });
    output.push(...regionRows);
  }

  return regionFilter ? output : output.sort(input.historicalYear
    ? (a, b) => b.totalPoints - a.totalPoints || a.rank - b.rank
    : comparePoints);
}

// Existing careers retain their 3+1 draw; new 2027-format cups qualify two direct and two on points.
function championsSeeds(
  region: RegionId, bracket: ScheduleMatch[], ranked: ChampionshipPointsRow[], format2027=false,
): ChampionsQualifierEntry[] {
  if (!bracket.length || !bracket.every(m => m.status === 'COMPLETED')) return [];
  const { first, second, third } = extractBracketTopPlacements(bracket);
  if (!first || !second || !third || new Set([first, second, third]).size !== 3) return [];
  const podium = format2027 ? [first, second] : [first, second, third];
  const next = ranked.filter(row => !podium.includes(row.teamId)).slice(0,4-podium.length);
  if (next.length!==4-podium.length || !podium.every(id => ranked.some(r => r.teamId === id))) return [];
  return [...podium, ...next.map(row=>row.teamId)].map((teamId, i) => ({
    teamId, region, seed: (i + 1) as ChampionsQualifierEntry['seed'],
    method: i < podium.length ? 'STAGE_2_DIRECT' : 'CHAMPIONSHIP_POINTS',
    totalPoints: ranked.find(row => row.teamId === teamId)!.totalPoints,
  }));
}

export function computeChampionshipPointsBoard(
  input: PointsComputationInput, regionFilter?: RegionId,
): ChampionshipPointsRow[] {
  const board = rankChampionshipPoints(input, regionFilter);
  for (const region of regionFilter ? [regionFilter] : REGION_IDS) {
    const rows = board.filter(row => row.region === region).sort((a, b) => a.rank - b.rank);
    const bracket = input.stage2Playoffs?.[region] ?? [];
    // Keep a started legacy tournament's actual tickets, not a retroactive redraw.
    const seeds = input.championsShanghai?.qualifiers.filter(q => q.region === region)
      ?? championsSeeds(region, bracket, rows, input.format2027);
    const gf = bracket.find(m => m.bracketSlot === 'GF');
    const third = extractBracketTopPlacements(bracket).third;
    for (const row of rows) {
      if (seeds.length === 4) {
        const ticket = seeds.find(q => q.teamId === row.teamId);
        row.qualificationStatus = !ticket ? 'ELIMINATED'
          : ticket.method === 'STAGE_2_DIRECT' ? 'STAGE_2_DIRECT' : 'POINTS_QUALIFIED';
      } else if ([gf?.teamAId, gf?.teamBId, ...(input.format2027?[]:[third])].includes(row.teamId)) {
        row.qualificationStatus = 'STAGE_2_DIRECT';
      }
    }
  }
  return board;
}

// ============================================================================
// Stage 6: VALORANT Champions Shanghai (16 Teams -> 4×4 GSL -> 8-Team Double Elim)
// ============================================================================

export function createChampionsShanghaiState(
  input: PointsComputationInput,
  unopenedDraw?: ChampionsTournamentState,
): ChampionsTournamentState {
  const qualifiersByRegion = {} as Record<RegionId, ChampionsQualifierEntry[]>;
  const allQualifiers: ChampionsQualifierEntry[] = [];

  for (const region of REGION_IDS) {
    const entries = championsSeeds(region, input.stage2Playoffs?.[region] ?? [], rankChampionshipPoints(input, region), input.format2027);
    if (entries.length !== 4) {
      if (unopenedDraw) return unopenedDraw; // Incomplete legacy playoff data: never discard the original draw.
      throw new Error('Stage 2 podium and points qualifier missing for ' + region);
    }
    qualifiersByRegion[region] = entries;
    allQualifiers.push(...entries);
  }

  if (unopenedDraw) {
    // Keep the original draw of regional seed slots. Reloading must never re-roll opponents.
    const groups = {} as Record<GslGroupId, ChampionsQualifierEntry[]>;
    for (const group of GSL_GROUPS) {
      const ids = unopenedDraw.gslGroups[group];
      if (ids?.length !== 4) return unopenedDraw;
      groups[group] = [];
      for (const id of ids) {
        const slot = unopenedDraw.qualifiers.find(q => q.teamId === id);
        const replacement = slot && qualifiersByRegion[slot.region]?.[slot.seed - 1];
        if (!replacement) return unopenedDraw;
        groups[group].push(replacement);
      }
    }
    if (new Set(Object.values(groups).flat()).size !== 16) return unopenedDraw;
    return input.historicalYear
      ? historicalChampionsState(allQualifiers, input.historicalYear, groups)
      : createChampionsGroupState(allQualifiers, groups);
  }

  if (input.historicalYear) return drawHistoricalChampionsGroups(allQualifiers, input.historicalYear);

  const entryAt = (region: RegionId, seedIdx: number) =>
    qualifiersByRegion[region][seedIdx]!;

  const groupAssignments: Record<GslGroupId, ChampionsQualifierEntry[]> = {
    A: [
      entryAt('CN', 0),
      entryAt('Pacific', 1),
      entryAt('Americas', 2),
      entryAt('EMEA', 3),
    ],
    B: [
      entryAt('Pacific', 0),
      entryAt('Americas', 1),
      entryAt('EMEA', 2),
      entryAt('CN', 3),
    ],
    C: [
      entryAt('Americas', 0),
      entryAt('EMEA', 1),
      entryAt('CN', 2),
      entryAt('Pacific', 3),
    ],
    D: [
      entryAt('EMEA', 0),
      entryAt('CN', 1),
      entryAt('Pacific', 2),
      entryAt('Americas', 3),
    ],
  };

  return createChampionsGroupState(allQualifiers, groupAssignments);
}

function drawHistoricalChampionsGroups(all: ChampionsQualifierEntry[], year: HistoricalYear): ChampionsTournamentState {
  const groups = {} as Record<GslGroupId, ChampionsQualifierEntry[]>;
  const draw = createSeededRng(JSON.stringify(['champions', year, all.map(q => q.teamId)]));
  const regions = shuffled(REGION_IDS, draw), order = shuffled(GSL_GROUPS, draw), offsets = [0, ...shuffled([1, 2, 3], draw)];
  for (const [i, group] of order.entries()) {
    groups[group] = offsets.map((offset, seed) => all.find((q) => q.region === regions[(i + offset) % 4] && q.seed === seed + 1)!);
  }
  return historicalChampionsState(all, year, groups);
}

function historicalChampionsState(
  all: ChampionsQualifierEntry[], year: HistoricalYear, groups: Record<GslGroupId, ChampionsQualifierEntry[]>,
): ChampionsTournamentState {
  return {
    ...createChampionsGroupState(all, groups, 'hist-' + year + ':'), historicalYear: year,
    ...(year === 2024 ? { circuit2024: true } : {}),
  };
}

/**
 * Historical invitation replay: actual Seoul 2024 seeds and first pairings,
 * with game-generated outcomes. Sources: Riot's Champions Seoul overview
 * and https://www.vlr.gg/event/2097/valorant-champions-2024/group-stage.
 * A group's entries play indices (0 vs 3) and (1 vs 2).
 */
export function createChampionsSeoul2024State(teams: Record<string, Team>): ChampionsTournamentState | null {
  const fixed: Record<GslGroupId, readonly string[]> = {
    A: ['fnc', 'drx', 'kru', 'blg'],
    B: ['gen', 'fpx', 'th', 'sen'],
    C: ['lev', 'vit', 'te', 'talon'],
    D: ['edg', 'g2', 'prx', 'fut'],
  };
  const regionSeeds: Record<RegionId, readonly string[]> = {
    CN: ['edg', 'fpx', 'te', 'blg'],
    Pacific: ['gen', 'drx', 'prx', 'talon'],
    Americas: ['lev', 'g2', 'kru', 'sen'],
    EMEA: ['fnc', 'vit', 'th', 'fut'],
  };
  const qualifiers: ChampionsQualifierEntry[] = [];
  for (const region of REGION_IDS) {
    for (const [i, slug] of regionSeeds[region].entries()) {
      const teamId = 'hist-2024:' + slug;
      if (teams[teamId]?.region !== region || teams[teamId]?.roster.length !== 5) return null;
      qualifiers.push({
        teamId, region, seed: (i + 1) as ChampionsQualifierEntry['seed'],
        method: i < 3 ? 'STAGE_2_DIRECT' : 'CHAMPIONSHIP_POINTS', totalPoints: 0,
      });
    }
  }
  const assignments = Object.fromEntries(GSL_GROUPS.map((g) => [
    g, fixed[g].map((slug) => qualifiers.find((q) => q.teamId === 'hist-2024:' + slug)!),
  ])) as Record<GslGroupId, ChampionsQualifierEntry[]>;
  if (new Set(Object.values(assignments).flat().map((q) => q.teamId)).size !== 16) return null;
  return { ...createChampionsGroupState(qualifiers, assignments, 'hist-2024:'), historicalYear: 2024 };
}

function createChampionsGroupState(
  allQualifiers: ChampionsQualifierEntry[],
  groupAssignments: Record<GslGroupId, ChampionsQualifierEntry[]>,
  prefix = '',
): ChampionsTournamentState {
  const gslGroups: Record<GslGroupId, string[]> = {
    A: groupAssignments.A.map((e) => e.teamId),
    B: groupAssignments.B.map((e) => e.teamId),
    C: groupAssignments.C.map((e) => e.teamId),
    D: groupAssignments.D.map((e) => e.teamId),
  };

  const gslMatches: ScheduleMatch[] = [];
  for (const grp of GSL_GROUPS) {
    const entries = groupAssignments[grp];
    const seedLabel = (e: ChampionsQualifierEntry) =>
      `${REGIONS_BY_ID[e.region].shortName} #${e.seed} (${e.method === 'STAGE_2_DIRECT' ? 'Stage 2直通' : '积分晋级'})`;

    const common = {
      idPrefix: `${prefix}ch-gsl-${grp.toLowerCase()}`,
      stage: 'CHAMPIONS_GSL' as const,
      tournamentId: 'CHAMPIONS_SHANGHAI' as const,
      gslGroup: grp,
    };

    gslMatches.push(
      makeBracketMatch({
        ...common,
        slot: 'GSL_OP1',
        side: 'GSL',
        round: 1,
        bestOf: 3,
        teamAId: entries[0]!.teamId,
        teamASeedLabel: seedLabel(entries[0]!),
        teamBId: entries[3]!.teamId,
        teamBSeedLabel: seedLabel(entries[3]!),
      }),
      makeBracketMatch({
        ...common,
        slot: 'GSL_OP2',
        side: 'GSL',
        round: 1,
        bestOf: 3,
        teamAId: entries[1]!.teamId,
        teamASeedLabel: seedLabel(entries[1]!),
        teamBId: entries[2]!.teamId,
        teamBSeedLabel: seedLabel(entries[2]!),
      }),
      makeBracketMatch({
        ...common,
        slot: 'GSL_WIN',
        side: 'GSL',
        round: 2,
        bestOf: 3,
        teamASeedLabel: `组 ${grp} 首战1 胜者`,
        teamBSeedLabel: `组 ${grp} 首战2 胜者`,
      }),
      makeBracketMatch({
        ...common,
        slot: 'GSL_ELIM',
        side: 'GSL',
        round: 2,
        bestOf: 3,
        teamASeedLabel: `组 ${grp} 首战1 败者`,
        teamBSeedLabel: `组 ${grp} 首战2 败者`,
      }),
      makeBracketMatch({
        ...common,
        slot: 'GSL_DEC',
        side: 'GSL',
        round: 3,
        bestOf: 3,
        teamASeedLabel: `组 ${grp} 胜者组 败者`,
        teamBSeedLabel: `组 ${grp} 败者组 胜者`,
      }),
    );
  }

  return {
    qualifiers: allQualifiers,
    gslGroups,
    gslMatches,
    playoffMatches: [],
    championTeamId: null,
  };
}

export function advanceChampionsTournamentState(
  champions: ChampionsTournamentState,
): ChampionsTournamentState {
  const nextGsl = champions.gslMatches.map((m) => {
    const loserId = getMatchLoserId(m);
    return loserId !== null ? { ...m, loserId } : { ...m };
  });

  const groupAdvancers: Partial<Record<GslGroupId, { first: string; second: string }>> = {};

  for (const grp of GSL_GROUPS) {
    const grpMatches = nextGsl.filter((m) => m.gslGroup === grp);
    const op1 = grpMatches.find((m) => m.bracketSlot === 'GSL_OP1');
    const op2 = grpMatches.find((m) => m.bracketSlot === 'GSL_OP2');
    const win = grpMatches.find((m) => m.bracketSlot === 'GSL_WIN');
    const elim = grpMatches.find((m) => m.bracketSlot === 'GSL_ELIM');
    const dec = grpMatches.find((m) => m.bracketSlot === 'GSL_DEC');

    if (win) {
      if (op1?.winnerId) win.teamAId = op1.winnerId;
      if (op2?.winnerId) win.teamBId = op2.winnerId;
    }
    if (elim) {
      const l1 = getMatchLoserId(op1);
      const l2 = getMatchLoserId(op2);
      if (l1) elim.teamAId = l1;
      if (l2) elim.teamBId = l2;
    }
    if (dec) {
      const winLoser = getMatchLoserId(win);
      if (winLoser) dec.teamAId = winLoser;
      if (elim?.winnerId) dec.teamBId = elim.winnerId;
    }

    if (win?.status === 'COMPLETED' && win.winnerId && dec?.status === 'COMPLETED' && dec.winnerId) {
      groupAdvancers[grp] = {
        first: win.winnerId,
        second: dec.winnerId,
      };
    }
  }

  const allGslDone = GSL_GROUPS.every((g) => Boolean(groupAdvancers[g]));
  let nextPlayoffs = champions.playoffMatches;

  const year = champions.historicalYear ?? (champions.gslMatches[0]?.id.startsWith('hist-2024:') ? 2024 : undefined);
  if (allGslDone && nextPlayoffs.length === 0 && year) {
    const firstGroups=shuffled(GSL_GROUPS);
    const seconds=[...shuffled(firstGroups.slice(2)),...shuffled(firstGroups.slice(0,2))];
    const qfSlots=['UB_QF1','UB_QF2','UB_QF3','UB_QF4'] as const;
    nextPlayoffs=build8TeamDoubleElimBracket({idPrefix:`hist-${year}:ch-po`,stage:'CHAMPIONS_PLAYOFFS',tournamentId:'CHAMPIONS_SHANGHAI',
      qfPairings:firstGroups.map((g,i)=>({slot:qfSlots[i]!,teamAId:groupAdvancers[g]!.first,teamASeedLabel:`Group ${g} #1`,
        teamBId:groupAdvancers[seconds[i]!]!.second,teamBSeedLabel:`Group ${seconds[i]} #2`}))});
  } else if (allGslDone && nextPlayoffs.length === 0) {
    nextPlayoffs = build8TeamDoubleElimBracket({
      idPrefix: 'ch-po',
      stage: 'CHAMPIONS_PLAYOFFS',
      tournamentId: 'CHAMPIONS_SHANGHAI',
      qfPairings: [
        {
          slot: 'UB_QF1',
          teamAId: groupAdvancers.A!.first,
          teamASeedLabel: 'Group A #1',
          teamBId: groupAdvancers.B!.second,
          teamBSeedLabel: 'Group B #2',
        },
        {
          slot: 'UB_QF2',
          teamAId: groupAdvancers.C!.first,
          teamASeedLabel: 'Group C #1',
          teamBId: groupAdvancers.D!.second,
          teamBSeedLabel: 'Group D #2',
        },
        {
          slot: 'UB_QF3',
          teamAId: groupAdvancers.B!.first,
          teamASeedLabel: 'Group B #1',
          teamBId: groupAdvancers.A!.second,
          teamBSeedLabel: 'Group A #2',
        },
        {
          slot: 'UB_QF4',
          teamAId: groupAdvancers.D!.first,
          teamASeedLabel: 'Group D #1',
          teamBId: groupAdvancers.C!.second,
          teamBSeedLabel: 'Group C #2',
        },
      ],
    });
  } else if (nextPlayoffs.length > 0) {
    nextPlayoffs = propagateBracketWinners(nextPlayoffs);
  }

  const gf = nextPlayoffs.find((m) => m.bracketSlot === 'GF');
  const championTeamId = gf?.status === 'COMPLETED' ? gf.winnerId : null;

  return {
    ...champions,
    gslMatches: nextGsl,
    playoffMatches: nextPlayoffs,
    championTeamId,
  };
}
