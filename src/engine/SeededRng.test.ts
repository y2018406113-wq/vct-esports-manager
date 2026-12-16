import { afterEach, describe, expect, it, vi } from 'vitest';
import { TEAMS_BY_ID } from '../data';
import { makeEightTeamMasters } from '../store/format2024';
import { reportKey } from '../store/matchReports';
import { simulateSeriesResult } from '../store/tournamentEngine';
import { useCareerStore } from '../store/useCareerStore';
import type { KillFeedEvent, RoundHistoryEntry } from '../types';
import { completeACS } from './CombatScore';
import { createSeededRng } from './SeededRng';
import { MatchSimulator, type MatchSimulatorOptions } from './SimulationLoop';

const fixture: MatchSimulatorOptions = {
  matchId: 'rng-bo3', teamA: TEAMS_BY_ID.xlg!, teamB: TEAMS_BY_ID.edg!,
  bestOf: 3, mapOrder: ['haven', 'lotus', 'bind'], buyPhaseDurationSec: 2, roundEndDurationSec: 1,
};

function banGlobalDraws() {
  vi.spyOn(Math, 'random').mockImplementation(() => { throw Error('unseeded match draw'); });
}

function play(seed: number, speed: 2 | 4, mapOrder = fixture.mapOrder) {
  const game = new MatchSimulator({ ...fixture, seed, mapOrder });
  game.setSimSpeed(speed);
  game.setTeamTactic('A', 'EXECUTE_B');
  const outcomes: RoundHistoryEntry[] = [];
  const kills: KillFeedEvent[] = [];
  let snapshot = game.getSnapshot();
  let lastRound = '';
  let lastKill: string | undefined;
  // Observe the real fixed-step live path. Read every change (the feed retains only 14 events).
  for (let frame = 0; frame < 90_000 && snapshot.phase !== 'MATCH_END'; frame++) {
    game.step(speed === 2 ? 0.08 : 0.1, observation => {
      const head = observation.killFeed[0]?.id;
      if (head === lastKill) return;
      const end = observation.killFeed.findIndex(k => k.id === lastKill);
      kills.push(...observation.killFeed.slice(0, end < 0 ? undefined : end).reverse());
      lastKill = head;
    });
    if (speed === 4) game.consumeAudioCues();
    snapshot = game.getSnapshot();
    if (snapshot.phase !== 'ROUND_END') continue;
    const key = snapshot.bo3.currentMapIndex + ':' + snapshot.round.roundNumber;
    if (key !== lastRound) outcomes.push(snapshot.round.roundHistory.at(-1)!);
    lastRound = key;
  }
  expect(snapshot.phase).toBe('MATCH_END');
  const maps = game.getSeriesMapResults();
  const rounds = maps.reduce((n, m) => n + m.teamAScore + m.teamBScore, 0);
  const acs = snapshot.seriesTotals.map(p => ({ id: p.playerId, value: completeACS(p) }));
  expect(maps.length).toBeGreaterThanOrEqual(2);
  expect(outcomes).toHaveLength(rounds);
  expect(kills.length).toBeGreaterThan(rounds);
  expect(new Set(kills.map(k => k.id)).size).toBe(kills.length);
  expect(kills).toHaveLength(snapshot.heatmapPoints.length);
  expect(acs).toHaveLength(10);
  expect(acs.every(p => p.value !== null && p.value > 0)).toBe(true);
  return { rounds, maps, outcomes, kills, acs, heatmap: snapshot.heatmapPoints,
    score: [snapshot.bo3.teamAMapsWon, snapshot.bo3.teamBMapsWon] };
}

describe('deterministic match streams', () => {
  afterEach(() => vi.restoreAllMocks());

  it('repeats an entire live BO3 across frame rates, audio polling and clocks; a different seed changes play', () => {
    banGlobalDraws();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(101);
    const a = play(20261215, 4);
    clock.mockReturnValue(999999);
    const b = play(20261215, 2);
    expect(b).toEqual(a);
    const c = play(20261216, 4);
    expect(c.kills).not.toEqual(a.kills);
    expect(c.acs).not.toEqual(a.acs);
  }, 90_000);

  it.each([
    ['breeze', 'icebox', 'split'], ['ascent', 'split', 'haven'], ['fracture', 'pearl', 'lotus'],
  ] as const)('replays %s / %s as live BO3 maps, including ACS and events', (first, second, decider) => {
    banGlobalDraws();
    const order: MatchSimulatorOptions['mapOrder'] = [first, second, decider];
    const series = play(20261215, 4, order);
    expect(series.maps.slice(0, 2).map(m => m.mapId)).toEqual([first, second]);
    expect(play(20261215, 2, order)).toEqual(series);
  }, 90_000);

  it('resumes the exact cursor and event IDs; reading or advancing another game cannot steal draws', () => {
    banGlobalDraws();
    const game = new MatchSimulator({ ...fixture, seed: 0 });
    for (let i = 0; i < 3; i++) game.fastForwardRound();
    const copy = MatchSimulator.restore(JSON.parse(JSON.stringify(game.exportResumeState())));
    const other = new MatchSimulator({ ...fixture, seed: 'different' });
    for (let i = 0; i < 3; i++) {
      game.fastForwardRound();
      other.fastForwardRound();
      copy.fastForwardRound();
      expect(copy.exportResumeState()!.prngState).toBe(game.exportResumeState()!.prngState);
      const original = game.getSnapshot(), loaded = copy.getSnapshot();
      expect(loaded.killFeed).toEqual(original.killFeed);
      expect(loaded.commentaryFeed).toEqual(original.commentaryFeed);
      expect(loaded.players).toEqual(original.players);
      expect(loaded.round.roundHistory).toEqual(original.round.roundHistory);
    }
  }, 20_000);

  it('handles a zero cursor and deterministically migrates v1 without RNG metadata', () => {
    banGlobalDraws();
    const start = new MatchSimulator(fixture).exportResumeState()!;
    const old = JSON.parse(JSON.stringify(start));
    delete old.seedKey;
    delete old.prngState;
    const cursor = (state: typeof start) => MatchSimulator.restore(state).exportResumeState()!.prngState;
    expect(cursor({ ...old, prngState: 0 })).toBe(0);
    expect(cursor(old)).toBe(createSeededRng(fixture.matchId).state());
    expect(new MatchSimulator(fixture).exportResumeState()!.prngState).toBe(start.prngState);
    const a = createSeededRng(0);
    a();
    const restored = createSeededRng(a.state());
    expect(restored()).toBe(a());
  });

  it('keeps quick score + ten-player reports identical when run singly or through career batch simulation', () => {
    banGlobalDraws();
    const quick = () => simulateSeriesResult(fixture.teamA, fixture.teamB, 3);
    expect(quick()).toEqual(quick());
    const career = useCareerStore.getState;
    const replay = (batch: boolean) => {
      career().startNewCareer('xlg', 'seeded-qa');
      const completed = career().simulateCurrentRound();
      expect(completed.length).toBeGreaterThan(0);
      const next = career().getNextUserMatch()!;
      const result = batch ? career().simulateCurrentRound().find(m => m.id === next.id)
        : career().simulateNextUserMatch();
      expect(result?.id).toBe(next.id);
      const report = career().matchReports[reportKey(career().seasonYear, next.id)]!;
      expect(report.players).toHaveLength(10);
      return { scores: result!.mapResults, players: report.players };
    };
    try {
      const single = replay(false);
      career().resetStore();
      expect(replay(true)).toEqual(single);
    } finally {
      career().resetStore();
    }
  });

  it('draws the same historical opponents without re-seeding each attempt', () => {
    banGlobalDraws();
    const draw = () => makeEightTeamMasters({
      CN: ['a', 'b'], EMEA: ['c', 'd'], Americas: ['e', 'f'], Pacific: ['g', 'h'],
    }, 2024).swissMatches;
    expect(draw()).toHaveLength(4);
    expect(draw()).toEqual(draw());
    const conflicts = new Map([['a', 'b'], ['c', 'd'], ['e', 'f'], ['g', 'h']]);
    expect(draw().every(m => conflicts.get(m.teamAId!) !== m.teamBId)).toBe(true);
  });
});
