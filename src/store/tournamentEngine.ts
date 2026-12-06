import { MAP_IDS, REGION_IDS, getTeamAverageRating } from '../data';
import type {
  BracketSide,
  BracketSlotId,
  MapId,
  MapScoreRecord,
  RegionId,
  ScheduleMatch,
  SeasonGroup,
  StandingRow,
  Team,
} from '../types';

export type RandomFn = () => number;

export const SEASON_GROUPS: SeasonGroup[] = ['Alpha', 'Omega'];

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

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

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

export function generateRegularSeasonSchedule(
  teams: Record<string, Team>,
): ScheduleMatch[] {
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
        .filter((team) => team.group === group)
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
            id: `reg-${region.toLowerCase()}-${group.toLowerCase()}-w${round}-m${matchIdx + 1}`,
            stage: 'REGULAR_SEASON',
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

  // Order chronologically by week (1..5), then region, then group
  return perRegionRounds.sort((a, b) => {
    if (a.round !== b.round) return a.round - b.round;
    const regDiff =
      REGION_IDS.indexOf(a.region ?? 'CN') - REGION_IDS.indexOf(b.region ?? 'CN');
    if (regDiff !== 0) return regDiff;
    if (a.group !== b.group) return a.group === 'Alpha' ? -1 : 1;
    return a.id.localeCompare(b.id);
  });
}

function tallyAndSortStandings(
  region: RegionId,
  group: SeasonGroup,
  groupTeams: Team[],
  completedMatches: ScheduleMatch[],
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
    if (!rowA || !rowB) continue;

    rowA.played += 1;
    rowB.played += 1;

    rowA.mapsWon += match.teamAMapsWon;
    rowA.mapsLost += match.teamBMapsWon;
    rowB.mapsWon += match.teamBMapsWon;
    rowB.mapsLost += match.teamAMapsWon;

    if (match.winnerId === rowA.teamId) {
      rowA.wins += 1;
      rowB.losses += 1;
    } else if (match.winnerId === rowB.teamId) {
      rowB.wins += 1;
      rowA.losses += 1;
    }

    for (const mapRes of match.mapResults) {
      rowA.roundsWon += mapRes.teamAScore;
      rowA.roundsLost += mapRes.teamBScore;
      rowB.roundsWon += mapRes.teamBScore;
      rowB.roundsLost += mapRes.teamAScore;
    }
  }

  const rows = Object.values(rowsById).map((row) => ({
    ...row,
    mapDiff: row.mapsWon - row.mapsLost,
    roundDiff: row.roundsWon - row.roundsLost,
  }));

  rows.sort((a, b) => compareStandingRows(a, b, completedMatches));

  return rows.map((row, idx) => ({
    ...row,
    rank: idx + 1,
    qualified: idx === 0,
  }));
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

export function computeGroupStandings(
  region: RegionId,
  group: SeasonGroup,
  teams: Record<string, Team>,
  regularSchedule: ScheduleMatch[],
): StandingRow[] {
  const groupTeams = Object.values(teams).filter(
    (team) => team.region === region && team.group === group,
  );
  const groupTeamIds = new Set(groupTeams.map((t) => t.id));
  const completedMatches = regularSchedule.filter(
    (m) =>
      m.region === region &&
      m.status === 'COMPLETED' &&
      m.teamAId &&
      m.teamBId &&
      groupTeamIds.has(m.teamAId) &&
      groupTeamIds.has(m.teamBId),
  );

  return tallyAndSortStandings(region, group, groupTeams, completedMatches);
}

export function computeRegionStandings(
  region: RegionId,
  teams: Record<string, Team>,
  regularSchedule: ScheduleMatch[],
): StandingRow[] {
  const alphaRows = computeGroupStandings(region, 'Alpha', teams, regularSchedule);
  const omegaRows = computeGroupStandings(region, 'Omega', teams, regularSchedule);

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

function selectSeriesMaps(
  teamA: Team,
  teamB: Team,
  bestOf: 3 | 5,
  upperBracketAdvantageTeamA = false,
): MapId[] {
  const byTeamAMastery = [...MAP_IDS].sort(
    (m1, m2) => teamA.mapMastery[m2] - teamA.mapMastery[m1],
  );
  const byTeamBMastery = [...MAP_IDS].sort(
    (m1, m2) => teamB.mapMastery[m2] - teamB.mapMastery[m1],
  );
  const byTeamABan = [...MAP_IDS].sort(
    (m1, m2) => teamA.mapMastery[m1] - teamA.mapMastery[m2],
  );
  const byTeamBBan = [...MAP_IDS].sort(
    (m1, m2) => teamB.mapMastery[m1] - teamB.mapMastery[m2],
  );

  if (bestOf === 3) {
    const banned = new Set<MapId>();
    const banA = byTeamABan[0];
    if (banA) banned.add(banA);
    const banB = byTeamBBan.find((m) => !banned.has(m)) ?? byTeamBBan[0];
    if (banB && banned.size < 2) banned.add(banB);

    const remaining = MAP_IDS.filter((m) => !banned.has(m));
    const pickA = byTeamAMastery.find((m) => remaining.includes(m)) ?? remaining[0]!;
    const pickB =
      byTeamBMastery.find((m) => remaining.includes(m) && m !== pickA) ??
      remaining.find((m) => m !== pickA) ??
      pickA;
    const decider = remaining.find((m) => m !== pickA && m !== pickB) ?? MAP_IDS[0]!;
    return [pickA, pickB, decider];
  }

  // BO5 uses 4 unique maps plus a decider
  const picked = new Set<MapId>();
  const map1 = byTeamAMastery[0]!;
  picked.add(map1);

  const map2 =
    (upperBracketAdvantageTeamA
      ? byTeamBMastery.find((m) => !picked.has(m) && m !== byTeamABan[0])
      : undefined) ??
    byTeamBMastery.find((m) => !picked.has(m)) ??
    MAP_IDS[1]!;
  picked.add(map2);

  const map3 = byTeamAMastery.find((m) => !picked.has(m)) ?? MAP_IDS[2]!;
  picked.add(map3);

  const map4 = MAP_IDS.find((m) => !picked.has(m)) ?? MAP_IDS[3]!;
  const decider = upperBracketAdvantageTeamA
    ? (byTeamAMastery[0] ?? MAP_IDS[0]!)
    : (byTeamAMastery[1] ?? MAP_IDS[0]!);

  return [map1, map2, map3, map4, decider];
}

function pickSeriesMvp(team: Team, rng: RandomFn): string {
  const sorted = [...team.roster].sort((a, b) => b.rating - a.rating);
  const roll = rng();
  if (roll < 0.52 && sorted[0]) return sorted[0].id;
  if (roll < 0.8 && sorted[1]) return sorted[1].id;
  return (sorted[2] ?? sorted[0])?.id ?? '';
}

function simulateSingleMapScore(
  teamA: Team,
  teamB: Team,
  mapId: MapId,
  rng: RandomFn,
  upperBracketAdvantageTeamA = false,
): MapScoreRecord {
  const ratingA = getTeamAverageRating(teamA);
  const ratingB = getTeamAverageRating(teamB);
  const masteryA = teamA.mapMastery[mapId];
  const masteryB = teamB.mapMastery[mapId];

  const bpBonus = upperBracketAdvantageTeamA ? 2.0 : 0;
  const powerDiff = (ratingA - ratingB) * 0.65 + (masteryA - masteryB) * 0.35 + bpBonus;
  // Logistic win probability clamped to realistic upset bounds [0.16, 0.84]
  const winProbA = clamp(1 / (1 + Math.exp(-powerDiff / 5.5)), 0.16, 0.84);

  const aWins = rng() < winProbA;
  const winnerTeam = aWins ? teamA : teamB;

  const closeness = clamp(1 - Math.abs(powerDiff) / 14, 0.25, 1.0);
  const otThreshold = 0.18 * closeness;
  const roll = rng();

  let winnerRounds = 13;
  let loserRounds: number;

  if (roll < otThreshold * 0.45) {
    winnerRounds = 15;
    loserRounds = 13;
  } else if (roll < otThreshold) {
    winnerRounds = 14;
    loserRounds = 12;
  } else {
    const expectedLoser = clamp(
      Math.round(7.5 + closeness * 3.2 - Math.abs(powerDiff) * 0.22),
      3,
      11,
    );
    const jitter = Math.floor(rng() * 5) - 2; // -2..+2
    loserRounds = clamp(expectedLoser + jitter, 3, 11);
  }

  return {
    mapId,
    teamAScore: aWins ? winnerRounds : loserRounds,
    teamBScore: aWins ? loserRounds : winnerRounds,
    winnerId: winnerTeam.id,
    mvpPlayerId: pickSeriesMvp(winnerTeam, rng),
  };
}

export function simulateSeriesResult(
  teamA: Team,
  teamB: Team,
  bestOf: 3 | 5,
  rng: RandomFn = Math.random,
  options?: { upperBracketAdvantageTeamA?: boolean },
): {
  teamAMapsWon: number;
  teamBMapsWon: number;
  winnerId: string;
  loserId: string;
  mapResults: MapScoreRecord[];
} {
  const upperBracketAdvantageTeamA = Boolean(options?.upperBracketAdvantageTeamA);
  const mapsToWin = Math.ceil(bestOf / 2);
  const mapPool = selectSeriesMaps(teamA, teamB, bestOf, upperBracketAdvantageTeamA);

  let teamAMapsWon = 0;
  let teamBMapsWon = 0;
  const mapResults: MapScoreRecord[] = [];

  for (let i = 0; i < bestOf; i += 1) {
    if (teamAMapsWon >= mapsToWin || teamBMapsWon >= mapsToWin) break;
    const mapId = mapPool[i] ?? MAP_IDS[i % MAP_IDS.length]!;
    const result = simulateSingleMapScore(
      teamA,
      teamB,
      mapId,
      rng,
      upperBracketAdvantageTeamA,
    );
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
  };
}

function makeBracketMatch(params: {
  slot: BracketSlotId;
  side: BracketSide;
  round: number;
  bestOf: 3 | 5;
  teamAId?: string | null;
  teamBId?: string | null;
  teamASeedLabel: string;
  teamBSeedLabel: string;
  upperBracketAdvantage?: boolean;
}): ScheduleMatch {
  return {
    id: `po-${params.slot.toLowerCase()}`,
    stage: 'PLAYOFFS',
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

export function generateTop8PlayoffsBracket(
  teams: Record<string, Team>,
  regularSchedule: ScheduleMatch[],
): ScheduleMatch[] {
  const alphaChamp = (region: RegionId): string => {
    const row = computeGroupStandings(region, 'Alpha', teams, regularSchedule)[0];
    if (!row) {
      throw new Error(`Missing Alpha #1 seed for region ${region}`);
    }
    return row.teamId;
  };

  const omegaChamp = (region: RegionId): string => {
    const row = computeGroupStandings(region, 'Omega', teams, regularSchedule)[0];
    if (!row) {
      throw new Error(`Missing Omega #1 seed for region ${region}`);
    }
    return row.teamId;
  };

  // Round 1: Upper Bracket Quarterfinals (4 BO3 matches)
  // Cross-region seeding: #1 (Alpha #1) vs cross-region #2 (Omega #1),
  // placing same-region qualifiers on opposite halves of the bracket.
  const ubQfMatches: ScheduleMatch[] = [
    makeBracketMatch({
      slot: 'UB_QF1',
      side: 'UPPER',
      round: 1,
      bestOf: 3,
      teamAId: alphaChamp('CN'),
      teamASeedLabel: 'CN Alpha #1',
      teamBId: omegaChamp('EMEA'),
      teamBSeedLabel: 'EMEA Omega #1',
    }),
    makeBracketMatch({
      slot: 'UB_QF2',
      side: 'UPPER',
      round: 1,
      bestOf: 3,
      teamAId: alphaChamp('Americas'),
      teamASeedLabel: 'AMER Alpha #1',
      teamBId: omegaChamp('Pacific'),
      teamBSeedLabel: 'APAC Omega #1',
    }),
    makeBracketMatch({
      slot: 'UB_QF3',
      side: 'UPPER',
      round: 1,
      bestOf: 3,
      teamAId: alphaChamp('Pacific'),
      teamASeedLabel: 'APAC Alpha #1',
      teamBId: omegaChamp('Americas'),
      teamBSeedLabel: 'AMER Omega #1',
    }),
    makeBracketMatch({
      slot: 'UB_QF4',
      side: 'UPPER',
      round: 1,
      bestOf: 3,
      teamAId: alphaChamp('EMEA'),
      teamASeedLabel: 'EMEA Alpha #1',
      teamBId: omegaChamp('CN'),
      teamBSeedLabel: 'CN Omega #1',
    }),
  ];

  // Round 2: UB Semifinals (2 BO3) + LB Round 1 (2 BO3)
  const round2Matches: ScheduleMatch[] = [
    makeBracketMatch({
      slot: 'UB_SF1',
      side: 'UPPER',
      round: 2,
      bestOf: 3,
      teamASeedLabel: 'UB QF1 胜者',
      teamBSeedLabel: 'UB QF2 胜者',
    }),
    makeBracketMatch({
      slot: 'UB_SF2',
      side: 'UPPER',
      round: 2,
      bestOf: 3,
      teamASeedLabel: 'UB QF3 胜者',
      teamBSeedLabel: 'UB QF4 胜者',
    }),
    makeBracketMatch({
      slot: 'LB_R1_1',
      side: 'LOWER',
      round: 2,
      bestOf: 3,
      teamASeedLabel: 'UB QF1 败者',
      teamBSeedLabel: 'UB QF2 败者',
    }),
    makeBracketMatch({
      slot: 'LB_R1_2',
      side: 'LOWER',
      round: 2,
      bestOf: 3,
      teamASeedLabel: 'UB QF3 败者',
      teamBSeedLabel: 'UB QF4 败者',
    }),
  ];

  // Round 3: UB Final (1 BO3) + LB Quarterfinals (2 BO3, cross-dropped from UB SF)
  const round3Matches: ScheduleMatch[] = [
    makeBracketMatch({
      slot: 'UB_F',
      side: 'UPPER',
      round: 3,
      bestOf: 3,
      teamASeedLabel: 'UB SF1 胜者',
      teamBSeedLabel: 'UB SF2 胜者',
    }),
    makeBracketMatch({
      slot: 'LB_QF1',
      side: 'LOWER',
      round: 3,
      bestOf: 3,
      teamASeedLabel: 'LB R1-1 胜者',
      teamBSeedLabel: 'UB SF2 败者 (交叉落位)',
    }),
    makeBracketMatch({
      slot: 'LB_QF2',
      side: 'LOWER',
      round: 3,
      bestOf: 3,
      teamASeedLabel: 'LB R1-2 胜者',
      teamBSeedLabel: 'UB SF1 败者 (交叉落位)',
    }),
  ];

  // Round 4: LB Semifinal (1 BO3)
  const lbSf = makeBracketMatch({
    slot: 'LB_SF',
    side: 'LOWER',
    round: 4,
    bestOf: 3,
    teamASeedLabel: 'LB QF1 胜者',
    teamBSeedLabel: 'LB QF2 胜者',
  });

  // Round 5: LB Final (1 BO5)
  const lbFinal = makeBracketMatch({
    slot: 'LB_F',
    side: 'LOWER',
    round: 5,
    bestOf: 5,
    teamASeedLabel: 'UB Final 败者',
    teamBSeedLabel: 'LB SF 胜者',
  });

  // Round 6: Grand Final (1 BO5, Upper Bracket Winner has BP Priority Advantage)
  const grandFinal = makeBracketMatch({
    slot: 'GF',
    side: 'FINAL',
    round: 6,
    bestOf: 5,
    teamASeedLabel: 'UB Final 胜者 · BP优先权',
    teamBSeedLabel: 'LB Final 胜者',
    upperBracketAdvantage: true,
  });

  return [
    ...ubQfMatches,
    ...round2Matches,
    ...round3Matches,
    lbSf,
    lbFinal,
    grandFinal,
  ];
}

function getMatchLoserId(match: ScheduleMatch | undefined): string | null {
  if (!match || match.status !== 'COMPLETED' || !match.winnerId) return null;
  if (match.loserId) return match.loserId;
  if (match.teamAId && match.winnerId === match.teamAId) return match.teamBId;
  if (match.teamBId && match.winnerId === match.teamBId) return match.teamAId;
  return null;
}

export function isDoubleEliminationBracket(bracket: ScheduleMatch[]): boolean {
  return (
    bracket.length === 14 &&
    bracket.every((m) => m.bracketSlot !== undefined && DOUBLE_ELIM_SLOTS.has(m.bracketSlot))
  );
}

export function propagateBracketWinners(
  bracket: ScheduleMatch[],
): ScheduleMatch[] {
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

  const ubQf1 = bySlot.get('UB_QF1');
  const ubQf2 = bySlot.get('UB_QF2');
  const ubQf3 = bySlot.get('UB_QF3');
  const ubQf4 = bySlot.get('UB_QF4');
  const ubSf1 = bySlot.get('UB_SF1');
  const ubSf2 = bySlot.get('UB_SF2');
  const ubF = bySlot.get('UB_F');

  const lbR1_1 = bySlot.get('LB_R1_1');
  const lbR1_2 = bySlot.get('LB_R1_2');
  const lbQf1 = bySlot.get('LB_QF1');
  const lbQf2 = bySlot.get('LB_QF2');
  const lbSf = bySlot.get('LB_SF');
  const lbF = bySlot.get('LB_F');
  const gf = bySlot.get('GF');

  // Upper Bracket advancement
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

  // UB QF losers drop into LB R1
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

  // LB QF: LB R1 winners vs cross-dropped UB SF losers (avoids immediate rematch)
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

  // LB SF
  if (lbSf) {
    if (lbQf1?.winnerId) lbSf.teamAId = lbQf1.winnerId;
    if (lbQf2?.winnerId) lbSf.teamBId = lbQf2.winnerId;
  }

  // LB Final: UB Final loser vs LB SF winner
  if (lbF) {
    const ubFLoser = getMatchLoserId(ubF);
    if (ubFLoser) lbF.teamAId = ubFLoser;
    if (lbSf?.winnerId) lbF.teamBId = lbSf.winnerId;
  }

  // Grand Final: UB Final winner (BP Advantage) vs LB Final winner
  if (gf) {
    if (ubF?.winnerId) gf.teamAId = ubF.winnerId;
    if (lbF?.winnerId) gf.teamBId = lbF.winnerId;
  }

  return cloned;
}
