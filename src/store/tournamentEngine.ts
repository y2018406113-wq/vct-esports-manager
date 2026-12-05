import { MAP_IDS, REGION_IDS, getTeamAverageRating } from '../data';
import type {
  BracketSlotId,
  MapId,
  MapScoreRecord,
  RegionId,
  ScheduleMatch,
  StandingRow,
  Team,
} from '../types';

export type RandomFn = () => number;

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function generateRegularSeasonSchedule(
  teams: Record<string, Team>,
): ScheduleMatch[] {
  const matches: ScheduleMatch[] = [];

  for (const region of REGION_IDS) {
    const regionTeams = Object.values(teams)
      .filter((team) => team.region === region)
      .sort((a, b) => a.id.localeCompare(b.id));

    if (regionTeams.length !== 4) {
      throw new Error(
        `Region ${region} expected 4 teams for round-robin schedule, found ${regionTeams.length}`,
      );
    }

    const [t0, t1, t2, t3] = regionTeams as [Team, Team, Team, Team];
    const pairingsByRound: Array<Array<[Team, Team]>> = [
      [
        [t0, t1],
        [t2, t3],
      ],
      [
        [t0, t2],
        [t1, t3],
      ],
      [
        [t0, t3],
        [t1, t2],
      ],
    ];

    pairingsByRound.forEach((roundPairings, idx) => {
      const round = idx + 1;
      roundPairings.forEach(([teamA, teamB], matchIdx) => {
        matches.push({
          id: `reg-${region.toLowerCase()}-r${round}-m${matchIdx + 1}`,
          stage: 'REGULAR_SEASON',
          region,
          round,
          bestOf: 3,
          teamAId: teamA.id,
          teamBId: teamB.id,
          status: 'PENDING',
          teamAMapsWon: 0,
          teamBMapsWon: 0,
          winnerId: null,
          mapResults: [],
        });
      });
    });
  }

  return matches;
}

export function computeRegionStandings(
  region: RegionId,
  teams: Record<string, Team>,
  regularSchedule: ScheduleMatch[],
): StandingRow[] {
  const regionTeams = Object.values(teams).filter((t) => t.region === region);
  const rowsById: Record<string, StandingRow> = {};

  for (const team of regionTeams) {
    rowsById[team.id] = {
      teamId: team.id,
      region,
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

  const completedRegionMatches = regularSchedule.filter(
    (m) => m.region === region && m.status === 'COMPLETED' && m.teamAId && m.teamBId,
  );

  for (const match of completedRegionMatches) {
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

  rows.sort((a, b) => {
    if (b.wins !== a.wins) return b.wins - a.wins;
    if (b.mapDiff !== a.mapDiff) return b.mapDiff - a.mapDiff;
    if (b.roundDiff !== a.roundDiff) return b.roundDiff - a.roundDiff;
    const h2h = completedRegionMatches.find(
      (m) =>
        (m.teamAId === a.teamId && m.teamBId === b.teamId) ||
        (m.teamAId === b.teamId && m.teamBId === a.teamId),
    );
    if (h2h?.winnerId === a.teamId) return -1;
    if (h2h?.winnerId === b.teamId) return 1;
    if (b.roundsWon !== a.roundsWon) return b.roundsWon - a.roundsWon;
    return a.teamId.localeCompare(b.teamId);
  });

  return rows.map((row, idx) => ({
    ...row,
    rank: idx + 1,
    qualified: idx < 2,
  }));
}

function selectSeriesMaps(teamA: Team, teamB: Team, bestOf: 3 | 5): MapId[] {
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

  // BO5 uses 4 unique maps plus a decider repeat/top-contested map
  const ordered = [
    byTeamAMastery[0]!,
    byTeamBMastery.find((m) => m !== byTeamAMastery[0]) ?? MAP_IDS[1]!,
    byTeamAMastery.find((m) => m !== byTeamAMastery[0] && m !== byTeamBMastery[0]) ?? MAP_IDS[2]!,
  ];
  const fourth = MAP_IDS.find((m) => !ordered.includes(m)) ?? MAP_IDS[3]!;
  const fifth = byTeamAMastery[1] ?? MAP_IDS[0]!;
  return [...ordered, fourth, fifth];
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
): MapScoreRecord {
  const ratingA = getTeamAverageRating(teamA);
  const ratingB = getTeamAverageRating(teamB);
  const masteryA = teamA.mapMastery[mapId];
  const masteryB = teamB.mapMastery[mapId];

  const powerDiff = (ratingA - ratingB) * 0.65 + (masteryA - masteryB) * 0.35;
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
    const expectedLoser = clamp(Math.round(7.5 + closeness * 3.2 - Math.abs(powerDiff) * 0.22), 3, 11);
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
): {
  teamAMapsWon: number;
  teamBMapsWon: number;
  winnerId: string;
  mapResults: MapScoreRecord[];
} {
  const mapsToWin = Math.ceil(bestOf / 2);
  const mapPool = selectSeriesMaps(teamA, teamB, bestOf);

  let teamAMapsWon = 0;
  let teamBMapsWon = 0;
  const mapResults: MapScoreRecord[] = [];

  for (let i = 0; i < bestOf; i += 1) {
    if (teamAMapsWon >= mapsToWin || teamBMapsWon >= mapsToWin) break;
    const mapId = mapPool[i] ?? MAP_IDS[i % MAP_IDS.length]!;
    const result = simulateSingleMapScore(teamA, teamB, mapId, rng);
    mapResults.push(result);
    if (result.winnerId === teamA.id) {
      teamAMapsWon += 1;
    } else {
      teamBMapsWon += 1;
    }
  }

  return {
    teamAMapsWon,
    teamBMapsWon,
    winnerId: teamAMapsWon > teamBMapsWon ? teamA.id : teamB.id,
    mapResults,
  };
}

export function generateTop8PlayoffsBracket(
  teams: Record<string, Team>,
  regularSchedule: ScheduleMatch[],
): ScheduleMatch[] {
  const standingsByRegion: Record<RegionId, StandingRow[]> = {
    CN: computeRegionStandings('CN', teams, regularSchedule),
    Pacific: computeRegionStandings('Pacific', teams, regularSchedule),
    Americas: computeRegionStandings('Americas', teams, regularSchedule),
    EMEA: computeRegionStandings('EMEA', teams, regularSchedule),
  };

  const getSeed = (region: RegionId, seedIndex: 0 | 1): string => {
    const row = standingsByRegion[region][seedIndex];
    if (!row) {
      throw new Error(`Missing #${seedIndex + 1} seed for region ${region}`);
    }
    return row.teamId;
  };

  // Cross-region seeding ensuring same-region #1 and #2 stay on opposite halves
  const qfDefs: Array<{
    slot: BracketSlotId;
    teamAId: string;
    teamASeedLabel: string;
    teamBId: string;
    teamBSeedLabel: string;
  }> = [
    {
      slot: 'QF1',
      teamAId: getSeed('CN', 0),
      teamASeedLabel: 'CN #1',
      teamBId: getSeed('EMEA', 1),
      teamBSeedLabel: 'EMEA #2',
    },
    {
      slot: 'QF2',
      teamAId: getSeed('Americas', 0),
      teamASeedLabel: 'AMER #1',
      teamBId: getSeed('Pacific', 1),
      teamBSeedLabel: 'APAC #2',
    },
    {
      slot: 'QF3',
      teamAId: getSeed('Pacific', 0),
      teamASeedLabel: 'APAC #1',
      teamBId: getSeed('Americas', 1),
      teamBSeedLabel: 'AMER #2',
    },
    {
      slot: 'QF4',
      teamAId: getSeed('EMEA', 0),
      teamASeedLabel: 'EMEA #1',
      teamBId: getSeed('CN', 1),
      teamBSeedLabel: 'CN #2',
    },
  ];

  const qfMatches: ScheduleMatch[] = qfDefs.map((def) => ({
    id: `po-${def.slot.toLowerCase()}`,
    stage: 'PLAYOFFS',
    round: 1,
    bracketSlot: def.slot,
    bestOf: 3,
    teamAId: def.teamAId,
    teamBId: def.teamBId,
    teamASeedLabel: def.teamASeedLabel,
    teamBSeedLabel: def.teamBSeedLabel,
    status: 'PENDING',
    teamAMapsWon: 0,
    teamBMapsWon: 0,
    winnerId: null,
    mapResults: [],
  }));

  const sfMatches: ScheduleMatch[] = [
    {
      id: 'po-sf1',
      stage: 'PLAYOFFS',
      round: 2,
      bracketSlot: 'SF1',
      bestOf: 3,
      teamAId: null,
      teamBId: null,
      teamASeedLabel: 'QF1 胜者',
      teamBSeedLabel: 'QF2 胜者',
      status: 'PENDING',
      teamAMapsWon: 0,
      teamBMapsWon: 0,
      winnerId: null,
      mapResults: [],
    },
    {
      id: 'po-sf2',
      stage: 'PLAYOFFS',
      round: 2,
      bracketSlot: 'SF2',
      bestOf: 3,
      teamAId: null,
      teamBId: null,
      teamASeedLabel: 'QF3 胜者',
      teamBSeedLabel: 'QF4 胜者',
      status: 'PENDING',
      teamAMapsWon: 0,
      teamBMapsWon: 0,
      winnerId: null,
      mapResults: [],
    },
  ];

  const grandFinal: ScheduleMatch = {
    id: 'po-f1',
    stage: 'PLAYOFFS',
    round: 3,
    bracketSlot: 'F1',
    bestOf: 5,
    teamAId: null,
    teamBId: null,
    teamASeedLabel: 'SF1 胜者',
    teamBSeedLabel: 'SF2 胜者',
    status: 'PENDING',
    teamAMapsWon: 0,
    teamBMapsWon: 0,
    winnerId: null,
    mapResults: [],
  };

  return [...qfMatches, ...sfMatches, grandFinal];
}

export function propagateBracketWinners(
  bracket: ScheduleMatch[],
): ScheduleMatch[] {
  const cloned = bracket.map((m) => ({ ...m }));
  const bySlot = new Map<BracketSlotId, ScheduleMatch>();
  for (const m of cloned) {
    if (m.bracketSlot) {
      bySlot.set(m.bracketSlot, m);
    }
  }

  const qf1 = bySlot.get('QF1');
  const qf2 = bySlot.get('QF2');
  const qf3 = bySlot.get('QF3');
  const qf4 = bySlot.get('QF4');
  const sf1 = bySlot.get('SF1');
  const sf2 = bySlot.get('SF2');
  const f1 = bySlot.get('F1');

  if (sf1) {
    if (qf1?.winnerId) sf1.teamAId = qf1.winnerId;
    if (qf2?.winnerId) sf1.teamBId = qf2.winnerId;
  }
  if (sf2) {
    if (qf3?.winnerId) sf2.teamAId = qf3.winnerId;
    if (qf4?.winnerId) sf2.teamBId = qf4.winnerId;
  }
  if (f1) {
    if (sf1?.winnerId) f1.teamAId = sf1.winnerId;
    if (sf2?.winnerId) f1.teamBId = sf2.winnerId;
  }

  return cloned;
}
