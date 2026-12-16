import { expect, it } from 'vitest';
import { TEAMS_2026, TEAMS_BY_ID } from '../data';
import { historicalEdition } from '../data/eras/historicalSeasons';
import { captureHistoricalMatchPool } from '../store/historicalMatchPool';
import { createMatchReport, metric, reportCombatAwards } from '../store/matchReports';
import { simulateSeriesResult } from '../store/tournamentEngine';
import { killCombatPoints } from './CombatScore';
import { quickReport } from './reportTelemetry';
import { createSeededRng, fixtureSeed } from './SeededRng';

it('earns every estimated point from contact, eliminations and same-round multi-kills', () => {
  for (let i = 0; i < 64; i++) {
    const report = quickReport(TEAMS_BY_ID.xlg!, TEAMS_BY_ID.edg!, 'contact:' + i);
    report.round(i % 2 ? 'A' : 'B');
    const { players } = report.finish();
    for (const side of [players.slice(0, 5), players.slice(5)]) {
      const kills = side.reduce((n, p) => n + p.kills!, 0);
      const extras = kills - side.filter(p => p.kills).length;
      const base = Array.from({ length: kills }, (_, k) => killCombatPoints(5 - k, 0));
      const bonus = side.reduce((n, p) => n + p.acsPoints! - p.damageDealt!, 0);
      expect(bonus).toBe(base.reduce((sum, n) => sum + n, 0) + extras * 50);
    }
    expect(players.every(p => !('weight' in p) && !('aim' in p))).toBe(true);
  }
});

it('calibrates estimated ACS per BO3, not by clamping individual match or map scores', () => {
  const ordinary: number[] = [], stars: number[] = [], supports: number[] = [];
  const state = { seasonYear: 2026, teams: TEAMS_BY_ID, userTeamId: null };
  // One meeting per regional pairing. Use the report shown in the UI, not the mean of map averages.
  for (const [i, a] of TEAMS_2026.entries()) for (const b of TEAMS_2026.slice(i + 1)) {
    if (a.region !== b.region) continue;
    const id = 'acs:' + a.id + ':' + b.id;
    const seed = fixtureSeed(2026, id, a.id, b.id);
    const result = simulateSeriesResult(a, b, 3, undefined, { seed, reportSeed: seed });
    const report = createMatchReport(state, {
      id, stage: 'REGULAR_SEASON', status: 'COMPLETED', round: 1, bestOf: 3,
      teamAId: a.id, teamBId: b.id, ...result,
    }, result.mapResults)!;
    expect(report.players).toHaveLength(10);
    const lineup = [...a.roster, ...b.roster];
    for (const row of report.players) {
      const player = lineup.find(p => p.id === row[0])!;
      const acs = metric(row, 'acsPoints')! / row[3];
      (player.rating >= 88 ? stars : ordinary).push(acs);
      if (player.role === 'Controller' || player.role === 'Initiator') supports.push(acs);
    }
  }
  const mean = (values: number[]) => values.reduce((sum, x) => sum + x, 0) / values.length;
  expect(ordinary.length + stars.length).toBe(2640);
  expect(mean(ordinary)).toBeGreaterThanOrEqual(175);
  expect(mean(ordinary)).toBeLessThanOrEqual(210);
  expect(mean(supports)).toBeGreaterThanOrEqual(155);
  expect(mean(supports)).toBeLessThanOrEqual(195);
  expect(mean(stars)).toBeGreaterThanOrEqual(200);
  expect(mean(stars)).toBeLessThanOrEqual(265);
  expect(stars.filter(x => x >= 200 && x <= 265).length).toBeGreaterThan(stars.length / 2);
  expect(stars.filter(x => x < 100).length).toBeLessThan(stars.length * 0.01);
  expect(stars.some(x => x < 175) && stars.some(x => x > 300)).toBe(true);
});

it('keeps the historical fixture, score RNG and score-only archives independent of estimates', () => {
  const region = historicalEdition(2024).regions.find(r => r.region === 'CN')!;
  const teams = Object.fromEntries(region.teams.map(t => [t.id, t]));
  const game = region.stage1!.fixtures.find(m => m.teamAId === 'hist-2024:edg')!;
  const a = teams[game.teamAId!]!, b = teams[game.teamBId!]!;
  const seed = fixtureSeed(2024, game.id, a.id, b.id);
  const pool = captureHistoricalMatchPool(2024, game).official!;
  const tracked = createSeededRng(seed), bare = createSeededRng(seed);
  const result = simulateSeriesResult(a, b, game.bestOf, tracked, { mapPool: pool.maps, reportSeed: seed });
  const plain = simulateSeriesResult(a, b, game.bestOf, bare, { mapPool: pool.maps });
  const scoreFacts = ({ mapResults, ...series }: typeof result) => ({
    ...series,
    mapResults: mapResults.map(({ reportStats: _stats, mvpPlayerId: _award, ...score }) => score),
  });
  // Optional scoring evidence may award a medal but never move the schedule, score or RNG.
  expect(scoreFacts(result)).toEqual(scoreFacts(plain));
  expect(plain.mapResults.every(map => map.mvpPlayerId === '')).toBe(true);
  for (const map of result.mapResults) {
    const winnerIds = new Set((map.winnerId === a.id ? a : b).roster.map(player => player.id));
    const players = map.reportStats!.players.filter(player => winnerIds.has(player.playerId));
    expect(players).toHaveLength(5);
    const award = players.find(player => player.playerId === map.mvpPlayerId);
    expect(award).toBeDefined();
    expect(award!.acsPoints! / award!.roundsPlayed)
      .toBe(Math.max(...players.map(player => player.acsPoints! / player.roundsPlayed)));
  }
  expect(tracked.state()).toBe(bare.state());
  const state = { seasonYear: 2024, teams, userTeamId: a.id };
  const match = { ...game, ...plain, historicalMapPoolId: pool.id, status: 'COMPLETED' as const };
  const report = createMatchReport(state, match, result.mapResults)!;
  expect(report.maps.every(m => m[3] === 'quick')).toBe(true);
  expect(report.players.map(p => p[0])).toEqual([...a.roster, ...b.roster].map(p => p.id));
  const archived = createMatchReport(state, match)!;
  expect(archived.players).toHaveLength(0);
  expect(reportCombatAwards(archived)).toBeNull();
});
