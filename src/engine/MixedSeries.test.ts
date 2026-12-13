import { describe, expect, it } from 'vitest';
import { TEAMS_BY_ID } from '../data';
import { simulateSingleMapScore } from '../store/tournamentEngine';
import type { MapId, TeamSide } from '../types';
import { MatchSimulator } from './SimulationLoop';

const teamA = TEAMS_BY_ID.xlg!;
const teamB = TEAMS_BY_ID.edg!;
const scoreOnlyMap = (id: MapId, side: TeamSide, rng: () => number) =>
  simulateSingleMapScore(teamA, teamB, id, rng, false, { forceStartingAttackSide: side });

function series(order: MapId[], seed: number) {
  return new MatchSimulator({
    matchId: 'mixed-series',
    teamA,
    teamB,
    bestOf: order.length === 5 ? 5 : 3,
    mapDrafts: order.map((mapId) => ({ mapId, startingAttackSide: 'B' })),
    scoreOnlyMap,
    rng: () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296),
  });
}

describe('比分地图与实况地图混合的系列赛', () => {
  it.each([3, 5])('BO%i 双方均可在第一张实况地图前结束系列赛', (bestOf) => {
    const order: MapId[] = bestOf === 3
      ? ['pearl', 'icebox', 'ascent']
      : ['pearl', 'icebox', 'split', 'haven', 'lotus'];
    const needed = Math.ceil(bestOf / 2);
    const winners = new Set<string>();
    for (const seed of [2, 27]) {
      const sim = series(order, seed);
      const results = sim.getSeriesMapResults();
      expect(results.map(r => r.mapId)).toEqual(order.slice(0, needed));
      const last = results[needed - 1]!;
      winners.add(last.winnerId);
      const snap = sim.getSnapshot();
      expect(snap.phase).toBe('MATCH_END');
      expect(snap.bo3.mapOrder).toEqual(order);
      expect(snap.bo3.currentMapIndex).toBe(needed - 1);
      expect(snap.map.id).toBe(last.mapId);
      expect(snap.initialAttackingSide).toBe('B');
      expect([snap.teamARounds, snap.teamBRounds]).toEqual([last.teamAScore, last.teamBScore]);
      expect([snap.bo3.teamAMapsWon, snap.bo3.teamBMapsWon]).toEqual(
        last.winnerId === teamA.id ? [needed, 0] : [0, needed],
      );
      expect(snap.bo3.mapScores[needed]?.winnerSide).toBeNull();
      expect(snap.mapScoreRecords).toEqual(results);
      expect(snap.round.targetSite).toBeNull();
      expect(snap.round.tacticalPhase).toBeUndefined();
      expect(snap.round.teamAEconomy).toBeUndefined();
      expect(snap.players).toEqual([]);
      expect(snap.seriesTotals).toEqual([]);
      expect(snap.telestratorRoutes).toEqual([]);
      expect(snap.heatmapPoints).toEqual([]);
      expect(sim.getSnapshot()).toEqual(snap);
      expect(sim.exportResumeState()).toBeNull();
      expect(sim.exportSessionState(false)).toBeNull();
      const review = sim.exportSessionState(true)!;
      expect(review.awaitingConfirmation).toBe(true);
      expect(review.targetSite).toBeUndefined();
      const resumed = MatchSimulator.restore(JSON.parse(JSON.stringify(review)), () => {
        throw new Error('待确认复盘不应再开赛');
      });
      expect(resumed.getSnapshot()).toMatchObject({
        phase:'MATCH_END', mapScoreRecords: results, seriesTotals: [], players: [], round:{ targetSite:null },
      });
    }
    expect(winners).toEqual(new Set([teamA.id, teamB.id]));
  });

  it('前两图战平后进入原定决胜图，读取旧版检查点不重算已打地图', () => {
    const order: MapId[] = ['pearl', 'icebox', 'ascent'];
    const sim = series(order, 1);
    const before = sim.getSnapshot();
    expect(before.bo3).toMatchObject({ mapOrder: order, currentMapIndex: 2, teamAMapsWon: 1, teamBMapsWon: 1 });
    const saved = sim.exportResumeState(true)!;
    expect(saved.version).toBe(1);
    const restored = MatchSimulator.restore(JSON.parse(JSON.stringify(saved)), scoreOnlyMap);
    const snap = restored.getSnapshot();
    expect(snap.phase).toBe('BUY_PHASE');
    expect(snap.map.id).toBe('ascent');
    expect(snap.round.attackingSide).toBe('B');
    expect(snap.round.targetSite).toBeTruthy();
    expect(snap.players).toHaveLength(10);
    expect(snap.seriesTotals.every(p => p.roundsPlayed === 1)).toBe(true);
    expect(snap.mapScoreRecords).toEqual(before.mapScoreRecords);
    expect(snap.bo3).toEqual(before.bo3);
  });

  it('比分图收尾时保留实况汇总，不沿用上一图的场上数据', () => {
    const sim = series(['lotus', 'icebox', 'split'], 1);
    expect(sim.getSnapshot().players).toHaveLength(10);
    sim.fastForwardMap();
    const snap = sim.getSnapshot();
    expect(snap.phase).toBe('MATCH_END');
    expect(snap.map.scoreOnly).toBe(true);
    const first = snap.mapScoreRecords[0]!;
    expect(snap.seriesTotals).toHaveLength(10);
    expect(snap.seriesTotals.every(p => p.roundsPlayed === first.teamAScore + first.teamBScore)).toBe(true);
    expect(snap.seriesTotals.some(p => p.kills > 0)).toBe(true);
    expect(snap.players).toEqual([]);
    expect(snap.povPlayerId).toBeNull();
    expect(snap.round.targetSite).toBeNull();
    expect(snap.round.teamBEconomy).toBeUndefined();
    expect(snap.telestratorRoutes).toEqual([]);
    expect(snap.activeUtilities).toEqual([]);
    const saved = sim.exportSessionState(true)!;
    expect(saved.targetSite).toBeUndefined();
    const restored = MatchSimulator.restore(JSON.parse(JSON.stringify(saved)), scoreOnlyMap);
    expect(restored.getSnapshot().seriesTotals).toEqual(snap.seriesTotals);
    expect(restored.getSnapshot().mapScoreRecords).toEqual(snap.mapScoreRecords);
    expect(restored.getSnapshot().phase).toBe('MATCH_END');
  });
});
