import { currentPlayerSeasonStats, playerSeasonAcsText, seasonMatchArchive } from './seasonPlayerStats';
import { createChallengers } from './challengers';
import { playerKey } from '../utils/playerKey';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TEAMS_BY_ID } from '../data';
import { MatchSimulator } from '../engine/SimulationLoop';
import { chooseCombatAwards, killCombatPoints } from '../engine/CombatScore';
import type { CombatPlayerTotals, MapReportPlayer, MapScoreRecord, MatchReport, ScheduleMatch } from '../types';
import { allMatchReports, createMatchReport, metric, rankPlayers, readMatchReports, reportCombatAwards, reportCompetition,
  reportKey, seasonLeaderboard, seasonTeamLeaderboard } from './matchReports';
import { loadCareerSnapshot, saveCareerSnapshot } from './storage';
import { simulateSeriesResult } from './tournamentEngine';
import { getActiveStageMatches, liveMatchScope, useCareerStore } from './useCareerStore';

const career = useCareerStore.getState;
const seeded = (seed: number) => () => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 4294967296;
};
const teamA = TEAMS_BY_ID.xlg!, teamB = TEAMS_BY_ID.edg!;

function result(id: string, rounds: number, aPoints: number, bPoints: number) {
  const rows: MapReportPlayer[] = [...teamA.roster, ...teamB.roster].map((p, i) => ({
    playerId: p.id, roundsPlayed: rounds, kills: i % 2 ? 0 : 5, deaths: i % 2 ? 0 : 1,
    assists: 2, damageDealt: i % 5 ? 110 : rounds * 100, firstKills: 0, firstDeaths: 0,
    shotHits: 5, headshotHits: 2, acsPoints: i === 0 ? aPoints : i === 5 ? bPoints : 0,
  }));
  const map: MapScoreRecord = {
    mapId: 'haven', teamAScore: rounds - 4, teamBScore: 4, winnerId: teamA.id, mvpPlayerId: teamA.roster[0]!.id,
    reportStats: { source: 'live', players: rows },
  };
  const fixture: ScheduleMatch = {
    id, status: 'COMPLETED', stage: 'KICKOFF', round: 1, bestOf: 3,
    teamAId: teamA.id, teamBId: teamB.id, teamAMapsWon: 2, teamBMapsWon: 0,
    winnerId: teamA.id, mapResults: [map],
  };
  const wrap = () => createMatchReport({ seasonYear: 2026, teams: TEAMS_BY_ID, userTeamId: teamA.id }, fixture, [map])!;
  return { map, fixture, wrap };
}

afterEach(() => {
  vi.unstubAllGlobals();
  career().resetStore();
});

describe('new simulation evidence', () => {
  it('does not advance the score RNG or change match outcomes and binds estimated events to seats and played rounds', () => {
    const without = seeded(99), withStats = seeded(99);
    const plain = simulateSeriesResult(teamA, teamB, 3, without);
    const sidecar = simulateSeriesResult(teamA, teamB, 3, withStats, { reportSeed: 'quick-evidence' });
    const withoutAwards = (score:MapScoreRecord) => {
      const { reportStats: _data, mvpPlayerId: _mvp, ...m } = score;
      return m;
    };
    expect({ ...sidecar, mapResults: sidecar.mapResults.map(withoutAwards) })
      .toEqual({ ...plain, mapResults: plain.mapResults.map(withoutAwards) });
    expect(plain.mapResults.every(m => !m.mvpPlayerId)).toBe(true);
    expect(withStats()).toBe(without());
    expect(simulateSeriesResult(teamA, teamB, 3, seeded(99), { reportSeed: 'quick-evidence' })).toEqual(sidecar);
    for (const map of sidecar.mapResults) {
      const rows = map.reportStats!.players;
      const rounds = map.teamAScore + map.teamBScore;
      expect(map.reportStats?.source).toBe('quick');
      const winnerRows = rows.filter(p => (map.winnerId===teamA.id?teamA:teamB).roster.some(s=>s.id===p.playerId));
      expect(winnerRows.find(p => p.playerId===map.mvpPlayerId)?.acsPoints).toBe(Math.max(...winnerRows.map(p=>p.acsPoints!)));
      expect(rows.map(p => p.playerId)).toEqual([...teamA.roster, ...teamB.roster].map(p => p.id));
      const sum = (key: 'kills' | 'deaths' | 'firstKills' | 'firstDeaths', subset = rows) =>
        subset.reduce((n, p) => n + p[key]!, 0);
      expect(sum('kills', rows.slice(0, 5))).toBe(sum('deaths', rows.slice(5)));
      expect(sum('kills', rows.slice(5))).toBe(sum('deaths', rows.slice(0, 5)));
      expect(sum('firstKills')).toBe(rounds);
      expect(sum('firstDeaths')).toBe(rounds);
      expect(rows.every(p => p.roundsPlayed === rounds && p.deaths! <= rounds &&
        p.headshotHits! <= p.shotHits! && p.acsPoints! >= p.damageDealt!)).toBe(true);
    }
    expect([5, 4, 3, 2, 1].map(n => killCombatPoints(n, 0))).toEqual([150, 130, 110, 90, 70]);
    expect(killCombatPoints(2, 1)).toBe(140);
  });

  it('preserves full live evidence through a saved round and accepts only the stored match confirmation once', { timeout: 35_000 }, async () => {
    const slot = 'report-live-checkpoint';
    career().startNewCareer('xlg', slot);
    career().simulateCurrentRound(seeded(3));
    const state = career(), game = state.getNextUserMatch()!;
    const sim = new MatchSimulator({
      matchId: game.id, teamA: state.teams[game.teamAId!]!, teamB: state.teams[game.teamBId!]!,
      bestOf: game.bestOf, buyPhaseDurationSec: 0, roundEndDurationSec: 0.1, rng: seeded(918),
    });
    sim.fastForwardRound();
    const mid = sim.exportResumeState(true)!;
    expect(mid.roundHistory).toHaveLength(1);
    const scope = liveMatchScope(state);
    career().saveActiveLiveMatch(mid, scope);
    expect(career().activeLiveMatch?.matchId).toBe(game.id);
    await career().saveCurrentCareer();
    career().returnToLobby();
    expect(await career().loadCareerFromSlot(slot)).toBe(true);
    const resumed = MatchSimulator.restore(JSON.parse(JSON.stringify(career().activeLiveMatch!)));
    resumed.fastForwardMatch();
    const end = resumed.exportSessionState(true)!;
    expect(end.awaitingConfirmation).toBe(true);
    const series = resumed.getSnapshot();
    expect(end.mapScoreRecords.length).toBeGreaterThan(1);
    for (const map of end.mapScoreRecords) {
      const rows = map.playerTotals!;
      const points = end.heatmapPoints.filter(e => e.mapId === map.mapId);
      expect(map.reportStats).toBeUndefined(); // No second live telemetry stream.
      expect(rows).toHaveLength(10);
      expect(rows.every(p => p.roundsPlayed === map.teamAScore + map.teamBScore &&
        p.roundsPlayed === p.acsRounds && p.shotHits! >= p.headshotHits!)).toBe(true);
      const mapWinner = map.winnerId === series.teamA.id ? 'A' : 'B';
      expect(map.combatAwards).toEqual(chooseCombatAwards(rows, mapWinner));
      const tally = (key: 'firstKills' | 'firstDeaths') => rows.reduce((n, p) => n + p[key]!, 0);
      expect(tally('firstKills')).toBe(tally('firstDeaths'));
      expect(rows.reduce((n, p) => n + p.kills!, 0)).toBe(points.length);
    }
    career().saveActiveLiveMatch(end, scope);
    expect(career().activeLiveMatch?.awaitingConfirmation).toBe(true);
    const spoof = end.mapScoreRecords.map(m => ({ ...m, playerTotals: undefined, reportStats: undefined }));
    expect(career().recordManualMatchResult(game.id, spoof)?.status).toBe('COMPLETED');
    expect(career().recordManualMatchResult(game.id, end.mapScoreRecords)).toBeNull();
    const report = career().matchReports[reportKey(state.seasonYear, game.id)]!;
    expect(report.players).toHaveLength(10);
    expect(report.maps.every(m => m[3] === 'live')).toBe(true);
    const winner = series.bo3.teamAMapsWon > series.bo3.teamBMapsWon ? 'A' : 'B';
    const awards = reportCombatAwards(report);
    expect(awards).toEqual(chooseCombatAwards(series.seriesTotals, winner));
    expect(awards?.mvpPlayerId).toBeTruthy();
    const board = seasonLeaderboard([report], report.year);
    expect(board.filter(p => p.mvp === 1).map(p => p.id)).toEqual([awards!.mvpPlayerId.split(':p:').at(-1)]);
    for (const row of report.players) {
      const p = series.seriesTotals.find(t => t.playerId === row[0])!;
      expect(row[3]).toBe(p.roundsPlayed);
      for (const key of ['kills', 'deaths', 'assists', 'damageDealt', 'shotHits', 'headshotHits',
        'acsPoints', 'firstKills', 'firstDeaths', 'clutchesWon'] as const) {
        expect(metric(row, key)).toBeCloseTo(p[key]!, 8);
      }
      expect(board.find(item => item.id === p.playerId.split(':p:').at(-1))?.acs)
        .toBeCloseTo(p.acsPoints! / p.roundsPlayed, 8);
    }
    expect(career().activeLiveMatch).toBeNull();
    await career().saveCurrentCareer();
    expect((await loadCareerSnapshot(slot))?.matchReports?.[reportKey(2026, game.id)]).toEqual(report);
  });

  it('does not turn missing old live-checkpoint fields into zeroes', async () => {
    const sim = new MatchSimulator({ matchId: 'legacy-report', teamA, teamB, bestOf: 3,
      initialScore: { teamARounds: 12, teamBRounds: 0, roundNumber: 13 }, rng: seeded(37) });
    const checkpoint = sim.exportResumeState(true)!;
    for (const p of [...checkpoint.players, ...checkpoint.preBuyBaselineA, ...checkpoint.preBuyBaselineB]) {
      for (const key of ['acsDamageDealt', 'acsPoints', 'acsRounds', 'shotHits', 'headshotHits',
        'firstDeaths', 'nonDamageAssists'] as const) delete p[key];
    }
    const restored = MatchSimulator.restore(JSON.parse(JSON.stringify(checkpoint)));
    restored.fastForwardMap();
    const map = restored.getSeriesMapResults()[0]!;
    expect(map.combatAwards).toBeUndefined();
    const { fixture } = result('legacy-report', 20, 0, 0);
    const report = createMatchReport({ seasonYear: 2026, teams: TEAMS_BY_ID, userTeamId: teamA.id },
      { ...fixture, mapResults: [map] }, [map])!;
    expect(report.maps[0]?.[3]).toBe('live');
    expect(report.players).toHaveLength(10);
    expect(report.players.every(p => p[3] < map.teamAScore + map.teamBScore && metric(p, 'kills') !== undefined &&
      metric(p, 'damageDealt') === undefined && metric(p, 'acsPoints') === undefined &&
      metric(p, 'headshotHits') === undefined && metric(p, 'firstDeaths') === undefined)).toBe(true);
    expect(reportCombatAwards(report)).toBeNull();
  });
});

describe('report and leaderboard', () => {
  it('keeps the losing player’s highest ACS but only credits winner MVP; de-duplicates and isolates seasons', () => {
    const one = result('r1', 17, 1700, 8500).wrap();
    const two = result('r2', 29, 5800, 2900).wrap();
    const prior = { ...result('r1', 23, 9200, 4600).wrap(), year: 2025 };
    expect(reportCombatAwards(one)?.mvpPlayerId).toBe(teamA.roster[0]!.id);
    expect(reportCombatAwards(one)?.svpPlayerId).toBe(teamB.roster[0]!.id);
    const data = [one, two, one, prior];
    const before = JSON.stringify(data);
    const table = seasonLeaderboard(data, 2026);
    const a = table.find(p => p.id === teamA.roster[0]!.id)!;
    const b = table.find(p => p.id === teamB.roster[0]!.id)!;
    expect([a.matches, a.rounds, a.acs, a.adr, a.mvp, b.mvp]).toEqual([2, 46, 7500 / 46, 100, 2, 0]);
    expect(JSON.stringify(data)).toBe(before);
    expect(seasonLeaderboard(data, 2025).find(p => p.id === a.id)?.matches).toBe(1);
    expect(rankPlayers(table, 'acs')[0]?.id).toBe(b.id);
  });

  it('reaggregates both leaderboards from the selected seasons and stages without inventing clutch or combat evidence', () => {
    const create = (id: string, marks: Partial<ScheduleMatch>, rounds: number, points: number, clutch?: number) => {
      const { map, fixture } = result(id, rounds, points, 1000);
      Object.assign(map.reportStats!.players[0]!, { firstKills: 2, clutchesWon: clutch });
      if (clutch === undefined) map.reportStats!.source = 'quick';
      return createMatchReport({ seasonYear: 2026, teams: TEAMS_BY_ID, userTeamId: teamA.id }, { ...fixture, ...marks }, [map])!;
    };
    const masters = create('cup1', { stage: 'STAGE_PLAYOFFS', tournamentId: 'MASTERS_LONDON' }, 20, 4200, 3);
    const champions = create('cup2', { stage: 'CHAMPIONS_PLAYOFFS', teamAMapsWon: 1, teamBMapsWon: 2 }, 30, 8400);
    const domestic = create('local', { stage: 'STAGE_PLAYOFFS' }, 21, 1000, 2);
    const legacy = { ...create('ch-po-old-unknown', { stage: 'CHAMPIONS_PLAYOFFS' }, 20, 1200), competition: undefined, players: [] };
    const old = { ...champions, year: 2025 };
    const loaded = readMatchReports(JSON.parse(JSON.stringify({ masters, champions, domestic, legacy, old })));
    expect(Object.values(loaded).map(reportCompetition)).toEqual(['masters', 'champions', 'playoffs', 'league', 'champions']);
    const reports = Object.values(loaded).filter(r => ['masters', 'champions'].includes(reportCompetition(r)));
    const player = (rows: MatchReport[]) => seasonLeaderboard(rows, 2026).find(p => p.id === teamA.roster[0]!.id)!;
    const team = (rows: MatchReport[]) => seasonTeamLeaderboard(rows, 2026).find(r => r.id === teamA.id)!;
    expect(player(reports)).toMatchObject({ matches: 2, wins: 1, winRate: 50, rounds: 50, acs: 252, kd: 5, fk: 4, clutch: 3, clutchRounds: 20 });
    expect(team(reports)).toMatchObject({ matches: 2, wins: 1, winRate: 50, mapRounds: 50, acs: 50.4, kd: 5, fk: 4, clutch: 3, clutchRounds: 20 });
    expect(player([champions])).toMatchObject({ matches: 1, winRate: 0, acs: 280, clutchRounds: 0 });
    expect(player([champions]).clutch).toBeUndefined();
    expect(team([legacy])).toMatchObject({ matches: 1, winRate: 100, mapRounds: 20, kdRounds: 0, acsRounds: 0 });
    expect(team([legacy]).acs).toBeUndefined();
    expect(team([legacy, masters, masters])).toMatchObject({ matches: 2, kdRounds: 100, rounds: 200 });
    expect(seasonTeamLeaderboard([], 2026)).toEqual([]);
  });

  it('recovers the competition from a real retained fixture, not from a guessed legacy ID', () => {
    const { fixture, wrap } = result('odd-report-key', 20, 1600, 2000);
    const saved = { ...wrap(), competition: undefined };
    const field = reportKey(2026, saved.id);
    const state = { ...career(), seasonYear: 2026, matchReports: { [field]: saved }, playoffsBracket: [
      { ...fixture, stage: 'STAGE_PLAYOFFS', tournamentId: 'CHAMPIONS_SHANGHAI' } as ScheduleMatch,
    ] };
    expect(allMatchReports(state)[field]).toEqual({ ...saved, competition: 'champions' });
    expect(state.matchReports[field]).toEqual(saved);
    expect(reportCompetition(allMatchReports({ ...state, playoffsBracket: [] })[field]!)).toBe('league');
  });

  it('credits exactly one tied MVP using K−D, then ADR, then FK, and keeps the losing-side award independent', () => {
    const { map, fixture } = result('tied-acs', 20, 5000, 5500);
    const a = map.reportStats!.players[0]!, peer = map.reportStats!.players[1]!, b = map.reportStats!.players[5]!;
    peer.acsPoints=a.acsPoints;
    const decide = () => {
      const report = createMatchReport({ seasonYear: 2026, teams: TEAMS_BY_ID, userTeamId: teamA.id }, fixture, [map])!;
      const awards = reportCombatAwards(report)!;
      expect(awards.svpPlayerId).toBe(b.playerId);
      expect(seasonLeaderboard([report], 2026).filter(p => p.mvp === 1).map(p => p.id)).toEqual([awards.mvpPlayerId]);
      return awards.mvpPlayerId;
    };
    peer.kills = 8;
    expect(decide()).toBe(peer.playerId);
    peer.kills = a.kills;
    peer.deaths = a.deaths;
    a.damageDealt = 4000;
    expect(decide()).toBe(a.playerId);
    peer.damageDealt = a.damageDealt;
    peer.firstKills = 2;
    expect(decide()).toBe(peer.playerId);
    const incomplete = createMatchReport({ seasonYear: 2026, teams: TEAMS_BY_ID, userTeamId: teamA.id },
      { ...fixture, mapResults: [map, { ...map, reportStats: undefined }] }, [map, { ...map, reportStats: undefined }])!;
    expect(reportCombatAwards(incomplete)).toBeNull();
  });

  it('does not combine incompatible windows, double-count new fields or fill discarded values', () => {
    const { map, fixture } = result('official', 20, 900, 300);
    const id = teamA.roster[0]!.id;
    const player = (playerId: string, teamSide: 'A' | 'B', extra: Partial<CombatPlayerTotals>): CombatPlayerTotals => ({
      playerId, teamSide, roundsPlayed: 20, handle: playerId, agentId: 'jett',
      kills: 0, deaths: 0, assists: 0, damageDealt: 0, firstKills: 0, clutchesWon: 0, ...extra,
    });
    // Retain the duplicate stream in the input on purpose: no field may fall back to it.
    const input = { ...map, playerTotals: [
      player(id, 'A', { kills: 3, damageDealt: 2501, acsPoints: 9000, acsRounds: 6 }),
      player(teamA.roster[1]!.id, 'B', { kills: 997, acsPoints: 800, acsRounds: 20 }),
      player(teamB.roster[0]!.id, 'B', { acsPoints: 1000, acsRounds: 20 }),
      player('not-in-lineup', 'A', { kills: 50 }),
    ] };
    const actual = createMatchReport({ seasonYear: 2026, teams: TEAMS_BY_ID, userTeamId: teamA.id },
      { ...fixture, historicalMapPoolId: null }, [input])!;
    expect(actual.maps[0]![0]).toBeNull();
    expect(actual.players.map(p => p[0])).toEqual([id, teamB.roster[0]!.id]);
    expect(metric(actual.players[0]!, 'acsPoints')).toBeUndefined();
    expect(metric(actual.players[0]!, 'shotHits')).toBeUndefined();
    expect(metric(actual.players[1]!, 'acsPoints')).toBe(1000);
    expect(reportCombatAwards(actual)).toBeNull();
    const table = rankPlayers(seasonLeaderboard([actual], 2026), 'kd');
    expect(table[0]).toMatchObject({ id, kd: Infinity, k: 3, d: 0 });
    expect(table[0]?.adr).toBeUndefined();
    expect(table[0]?.mvp).toBeUndefined();
    expect(table[1]?.kd).toBeUndefined();
  });

  it('recovers known series-only counters from an old live checkpoint without guessing missing metrics', () => {
    const { map, fixture } = result('legacy-live', 20, 900, 300);
    const p = teamA.roster[0]!;
    const report = createMatchReport({ seasonYear: 2026, teams: TEAMS_BY_ID, userTeamId: teamA.id }, fixture,
      [{ ...map, reportStats: undefined }], { teamA, teamB, priorMapsTotals: [{
        playerId: p.id, handle: p.handle, agentId: 'jett', teamSide: 'A',
        roundsPlayed: 20, kills: 12, deaths: 8, assists: 3, damageDealt: 875, firstKills: 2, clutchesWon: 1,
      }] })!;
    expect(report.recoveredLive).toBe(true);
    expect(report.players).toHaveLength(1);
    expect(report.maps[0]?.[3]).toBeUndefined();
    const row = report.players[0]!;
    expect(metric(row, 'kills')).toBe(12);
    expect(metric(row, 'firstKills')).toBe(2);
    expect(metric(row, 'clutchesWon')).toBe(1);
    expect(metric(row, 'firstDeaths')).toBeUndefined();
    expect(metric(row, 'damageDealt')).toBeUndefined();
    expect(metric(row, 'acsPoints')).toBeUndefined();
  });

  it('treats duplicate, invalid and unknown persisted rows safely and keeps the archive independent of filters', () => {
    const report = result('dirty-stats', 28, 700, 600).wrap();
    const duplicate = report.players[0]!;
    const bad = [...report.players[1]!] as MatchReport['players'][number];
    bad[7] = Infinity;
    const loaded = readMatchReports({ bad: { ...report, at: 17, players: [duplicate, duplicate, bad] }, junk: true });
    const clean = loaded[reportKey(2026, report.id)]!;
    expect(clean.players).toHaveLength(1);
    expect(metric(clean.players[0]!, 'damageDealt')).toBeUndefined();
    expect(clean.at).toBeUndefined();
    expect(seasonLeaderboard([clean], 2026)[0]?.adr).toBeUndefined();
  });

  it('coalesces a fast-forwarded full season, retains the final report with no next match, and keeps prior years', async () => {
    const slot = 'report-bg-last';
    const storage = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      setItem: (key: string, value: string) => storage.set(key, value),
      getItem: (key: string) => storage.get(key) ?? null,
      removeItem: (key: string) => storage.delete(key),
    });
    career().startNewCareer('xlg', slot);
    const rand = seeded(42);
    for (let stage = 0; stage < 12 && career().phase !== 'COMPLETED'; stage++) career().simulateCurrentStage(rand);
    expect(career().phase).toBe('COMPLETED');
    expect(career().getNextUserMatch()).toBeNull();
    const reports = Object.values(allMatchReports(career()));
    expect(reports.length).toBeGreaterThan(250);
    expect(reports.every(r => r.players.length === 10 && r.maps.every(m => m[3] === 'quick'))).toBe(true);
    const table = seasonLeaderboard(reports, 2026);
    expect(new Set(reports.map(reportCompetition))).toEqual(new Set(['league', 'playoffs', 'masters', 'champions']));
    expect(table.every(row => row.clutch === undefined)).toBe(true);
    expect(new Set(table.map(p => p.team.region))).toEqual(new Set(['CN', 'Pacific', 'Americas', 'EMEA']));
    const finalId = career().championsShanghai?.playoffMatches.find(m => m.bracketSlot === 'GF')!.id;
    expect(career().matchReports[reportKey(2026, finalId!)]?.players).toHaveLength(10);
    const balance = career().clubFinance;
    expect(await career().saveCurrentCareer()).toBe('localstorage');
    const serialized = storage.get('vct2026_save_' + slot)!;
    expect(serialized.length).toBeLessThan(2_000_000);
    career().returnToLobby();
    expect(await career().loadCareerFromSlot(slot)).toBe(true);
    expect(career().clubFinance).toEqual(balance);
    expect(Object.keys(career().matchReports).length).toBe(reports.length);
    career().startNextSeason();
    expect(career().seasonYear).toBe(2027);
    const next = career().simulateCurrentRound(seeded(42));
    expect(next.length).toBeGreaterThan(0);
    const again = Object.values(allMatchReports(career()));
    expect(seasonLeaderboard(again, 2026)).toEqual(table);
    expect(seasonLeaderboard(again, 2027).every(p => p.matches === 1)).toBe(true);
  });

  it('keeps cloned old scores and untouched cash; manual entries cannot create combat statistics', async () => {
    career().startNewCareer('xlg', 'report-old-origin');
    career().simulateCurrentRound(seeded(19));
    await career().saveCurrentCareer();
    const legacy = structuredClone((await loadCareerSnapshot('report-old-origin'))!);
    legacy.slotId = 'report-old-copy';
    delete legacy.matchReports;
    await saveCareerSnapshot(legacy);
    expect(await career().loadCareerFromSlot(legacy.slotId)).toBe(true);
    expect(career().clubFinance).toEqual(legacy.clubFinance);
    const archive = Object.values(allMatchReports(career()));
    expect(archive.length).toBeGreaterThan(0);
    expect(archive.every(r => r.players.length === 0 && r.scoreOnly === 'legacy')).toBe(true);
    expect(seasonLeaderboard(archive, 2026)).toEqual([]);
    const pending = career().getNextUserMatch()!, tA = career().teams[pending.teamAId!]!, tB = career().teams[pending.teamBId!]!;
    const scores = simulateSeriesResult(tA, tB, pending.bestOf, seeded(61), { reportSeed: 'ignored-manual-evidence' });
    expect(career().recordManualMatchResult(pending.id, scores.mapResults)).not.toBeNull();
    expect(career().matchReports[reportKey(2026, pending.id)]).toMatchObject({ players: [], scoreOnly: 'manual' });
    const next = getActiveStageMatches(career()).find(m => m.status === 'PENDING' && m.teamAId && m.teamBId)!;
    const nextTeams = career().teams;
    const scoreOnly = simulateSeriesResult(nextTeams[next.teamAId!]!, nextTeams[next.teamBId!]!, next.bestOf, seeded(62));
    expect(career().recordManualMatchResult(next.id, scoreOnly.mapResults, [], 'simulated')).not.toBeNull();
    expect(career().matchReports[reportKey(2026, next.id)]).toMatchObject({ players: [], scoreOnly: 'simulated' });
  });
});

describe('current season ACS for player cards', () => {
  it('matches season data across live, quick and Challengers, and resets after rollover', () => {
    const live = result('top-live', 20, 4000, 3200).wrap();
    const quick = result('top-quick', 24, 7200, 3500).wrap();
    quick.maps[0]![3]='quick';
    const tier = result('tier-quick', 18, 4140, 2900).wrap();
    tier.maps[0]![3]='quick';
    const challengers=createChallengers(2026,[]);
    challengers.regions.CN.reports[tier.id]=tier;
    const s={...career(),seasonYear:2026,matchReports:{
      [reportKey(live.year,live.id)]:live,[reportKey(quick.year,quick.id)]:quick,
      [reportKey(tier.year,tier.id)]:{...tier,players:[] as typeof tier.players},
    },challengers};
    const key=playerKey(teamA.roster[0]!);
    const player=currentPlayerSeasonStats(s).get(key);
    const table=seasonLeaderboard(seasonMatchArchive(s),2026).find(row=>row.id===key);
    expect(player?.matches).toBe(3);
    expect(player?.acs).toBeCloseTo((4000+7200+4140)/(20+24+18));
    expect(player?.acs).toBe(table?.acs);
    expect(playerSeasonAcsText(player)).toBe('本季 ACS 247.4');
    expect(playerSeasonAcsText(currentPlayerSeasonStats({...s,seasonYear:2027}).get(key))).toBe('本季 ACS —（未出场）');
  });

  it('distinguishes a recorded zero from missing legacy ACS and from no appearances', () => {
    const report=result('legacy-acs',20,0,3200).wrap();
    const key=playerKey(teamA.roster[0]!);
    const s={...career(),seasonYear:report.year,matchReports:{fixture:report}};
    expect(playerSeasonAcsText(currentPlayerSeasonStats(s).get(key))).toBe('本季 ACS 0.0');
    const missing={...report,players: report.players.filter(p=>p[0]===teamA.roster[0]!.id).map(p=>{
      const row=[...p] as typeof p; row[12]=null; return row;
    })};
    expect(playerSeasonAcsText(currentPlayerSeasonStats({...s,matchReports:{fixture:missing}}).get(key))).toBe('本季 ACS —（无统计）');
  });
});
