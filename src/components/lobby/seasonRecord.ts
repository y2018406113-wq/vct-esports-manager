import type { ChampionshipPointsRow, MatchReport } from '../../types';

type Totals = Pick<ChampionshipPointsRow, 'seriesWins' | 'seriesLosses' | 'mapDiff' | 'roundDiff'>;

// Match the season report archive, not the earlier cutoff used for Champions seeding.
// This is display data only: never re-sort the qualification table after Worlds starts.
export function seasonRecords(reports: readonly MatchReport[], year: number) {
  const totals = new Map<string, Totals>();
  const seen = new Set<string>();
  function add(teamId: string, maps: number, rounds: number) {
    const row = totals.get(teamId) ?? { seriesWins: 0, seriesLosses: 0, mapDiff: 0, roundDiff: 0 };
    if (maps > 0) row.seriesWins++;
    else row.seriesLosses++;
    row.mapDiff += maps;
    row.roundDiff += rounds;
    totals.set(teamId, row);
  }
  for (const { year: season, id, teamA, teamB, score, maps } of reports) {
    if (year !== season || seen.has(id) || !teamA.id || !teamB.id || teamA.id === teamB.id) continue;
    const diff = score[0] - score[1];
    if (!diff) continue;
    seen.add(id);
    const rounds = maps.reduce((sum, [, a, b]) => sum + a - b, 0);
    add(teamA.id, diff, rounds);
    add(teamB.id, -diff, -rounds);
  }
  return totals;
}
