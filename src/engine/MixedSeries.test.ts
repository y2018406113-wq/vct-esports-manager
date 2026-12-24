import { legacyScoreFixture } from './legacyScoreFixture';
import { beforeEach, afterEach, describe, expect, it } from 'vitest';
import { MAPS_BY_ID, TEAMS_BY_ID } from '../data';
import { simulateSingleMapScore } from '../store/tournamentEngine';
import type { MapId, MapScoreRecord, TeamSide } from '../types';
import { MatchSimulator } from './SimulationLoop';

const teamA = TEAMS_BY_ID.xlg!;
const teamB = TEAMS_BY_ID.edg!;
const pearlLayout = MAPS_BY_ID.pearl;
beforeEach(() => { legacyScoreFixture('breeze', 'icebox'); });
afterEach(() => { MAPS_BY_ID.pearl = pearlLayout; });
const scoreOnlyMap = (id: MapId, side: TeamSide, rng: () => number) =>
  simulateSingleMapScore(teamA, teamB, id, rng, false, { forceStartingAttackSide: side });

// Completion/restore tests need an explicit winner sequence, not the score
// model's outcome for a particular roster rating and RNG seed.
function scriptedScore(winners: Partial<Record<MapId, TeamSide>>) {
  return (mapId: MapId, startingSide: TeamSide): MapScoreRecord => {
    const winner = winners[mapId];
    if (!winner) throw new Error('不应再结算地图：' + mapId);
    const team = winner === 'A' ? teamA : teamB;
    return {
      mapId, teamAScore: winner === 'A' ? 13 : 7, teamBScore: winner === 'B' ? 13 : 7,
      winnerId: team.id, mvpPlayerId: team.roster[0]!.id,
      startingAttackTeamId: startingSide === 'A' ? teamA.id : teamB.id,
    };
  };
}

function series(order: MapId[], seed: number, simulateScore = scoreOnlyMap, headless = false) {
  return new MatchSimulator({
    matchId: 'mixed-series',
    teamA,
    teamB,
    bestOf: order.length === 5 ? 5 : 3,
    mapDrafts: order.map((mapId) => ({ mapId, startingAttackSide: 'B' })),
    scoreOnlyMap: simulateScore,
    ...(headless ? {buyPhaseDurationSec: 0, roundEndDurationSec: 0.1} : {}),
    rng: () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296),
  });
}

describe('比分地图与实况地图混合的系列赛', () => {
  it('秒结算沿用原比分流程，同图不能重复，确认页恢复不补造统计',()=>{
    const sim=series(['ascent','haven','lotus'],42,scriptedScore({ascent:'A',haven:'A'}));
    expect(sim.quickSettleMap(0)).toBe(true);
    const first=sim.getSeriesMapResults()[0];
    expect(sim.quickSettleMap(0)).toBe(false);
    expect(sim.quickSettleMap(1)).toBe(true);
    expect(sim.quickSettleMap(1)).toBe(false);
    const saved=sim.exportSessionState(true)!;
    expect(saved.mapScoreRecords).toHaveLength(2);
    expect(saved.mapScoreRecords[0]).toEqual(first);
    expect(MatchSimulator.restore(saved,scoreOnlyMap).getSnapshot()).toMatchObject({
      phase:'MATCH_END',players:[],seriesTotals:[],heatmapPoints:[],bo3:{teamAMapsWon:2},
    });
  });

  it('旧版深海明珠已按比分结算，升级后重开确认页不重打或补造选手', () => {
    MAPS_BY_ID.pearl = { ...MAPS_BY_ID.icebox, id: 'pearl' };
    const old = series(['icebox', 'pearl', 'haven'], 2, scriptedScore({ icebox: 'A', pearl: 'A' })).exportSessionState(true)!;
    MAPS_BY_ID.pearl = pearlLayout;
    const restored = MatchSimulator.restore(JSON.parse(JSON.stringify(old)), () => {
      throw new Error('已结束的地图不可重算');
    });
    const snap = restored.getSnapshot();
    expect(snap.map).toMatchObject({ id: 'pearl', scoreOnly: true });
    expect(snap.phase).toBe('MATCH_END');
    expect(snap.players).toEqual([]);
    expect(snap.mapScoreRecords).toEqual(old.mapScoreRecords);
    expect(MAPS_BY_ID.pearl.scoreOnly).toBeUndefined();
  });

  it.each([3, 5])('BO%i 双方均可在第一张实况地图前结束系列赛', (bestOf) => {
    // 旧版曾有两张比分图。BO5 复现旧图池中第三张也仅计比分的情形。
    if (bestOf === 5) MAPS_BY_ID.pearl = { ...MAPS_BY_ID.icebox, id: 'pearl' };
    const order: MapId[] = bestOf === 3
      ? ['breeze', 'icebox', 'ascent']
      : ['breeze', 'icebox', 'pearl', 'haven', 'lotus'];
    const needed = Math.ceil(bestOf / 2);
    const winners = new Set<string>();
    for (const winner of ['A', 'B'] as const) {
      const sim = series(order, 2, scriptedScore(Object.fromEntries(order.slice(0, needed).map(id => [id, winner]))));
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
    const order: MapId[] = ['breeze', 'icebox', 'ascent'];
    const sim = series(order, 1, scriptedScore({ breeze: 'A', icebox: 'B' }));
    const before = sim.getSnapshot();
    expect(before.bo3).toMatchObject({ mapOrder: order, currentMapIndex: 2, teamAMapsWon: 1, teamBMapsWon: 1 });
    const saved = sim.exportResumeState(true)!;
    expect(saved.version).toBe(1);
    const restored = MatchSimulator.restore(JSON.parse(JSON.stringify(saved)), () => {
      throw new Error('已完成的前两图不可重算');
    });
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

  it('从第二图实况秒结算只保留第一图的参赛回合、击杀和位置',()=>{
    const sim=series(['lotus','ascent','haven'],1,scoreOnlyMap,true);
    sim.fastForwardMap();
    const first=sim.getSnapshot();
    expect(first.bo3.currentMapIndex).toBe(1);
    sim.fastForwardRound();
    expect(sim.quickSettleMap(1)).toBe(true);
    if(sim.getSnapshot().phase!=='MATCH_END')expect(sim.quickSettleMap(2)).toBe(true);
    const end=sim.getSnapshot();
    expect(end.mapScoreRecords[0]).toEqual(first.mapScoreRecords[0]);
    expect(end.heatmapPoints).toEqual(first.heatmapPoints);
    expect(end.seriesTotals).toHaveLength(10);
    for(const row of end.seriesTotals){
      expect(row.roundsPlayed).toBe(first.mapScoreRecords[0]!.teamAScore+first.mapScoreRecords[0]!.teamBScore);
      expect(row.kills).toBe(first.seriesTotals.find(t=>t.playerId===row.playerId)?.kills);
    }
  });

  it('比分图收尾时保留实况汇总，不沿用上一图的场上数据', () => {
    // This test verifies mixed-series evidence, not the broadcast countdown. Keep live combat at 60 Hz.
    const sim = series(['lotus', 'icebox', 'breeze'], 1, scoreOnlyMap, true);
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
