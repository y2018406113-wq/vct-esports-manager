import { afterEach, describe, expect, it } from 'vitest';
import { TEAMS_BY_ID } from '../data';
import { MatchSimulator } from './SimulationLoop';
import {
  computeMoraleAttributeModifiers,
  setMoraleModifierProvider,
} from './MoraleModifiers';

function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function attributeSnapshot(teamId: string) {
  return TEAMS_BY_ID[teamId]!.roster.map((p) => ({
    id: p.id,
    aim: p.aim,
    gameSense: p.gameSense,
    clutch: p.clutch,
    utility: p.utility,
    composure: p.composure,
    rating: p.rating,
  }));
}

/**
 * 引擎接线守卫（构造期即可验证，不跑整图，避免给既有的临界超时用例增加并发负载）：
 * 1) 生涯层注入的修正来源会被引擎按队伍查询；
 * 2) 修正只写入本场运行时名单，绝不写回 Player 基础属性与快照中的队伍对象。
 */
describe('MatchSimulator 士气修正接线', () => {
  afterEach(() => {
    setMoraleModifierProvider(null);
  });

  it('按队伍查询修正来源，且不写回 Player 基础属性', () => {
    const calls: Array<{ teamId: string; playerIds: string[] }> = [];
    setMoraleModifierProvider(({ teamId, playerIds }) => {
      calls.push({ teamId, playerIds: [...playerIds] });
      if (teamId !== 'xlg') return {};
      const out: Record<string, ReturnType<typeof computeMoraleAttributeModifiers>> = {};
      for (const id of playerIds) {
        out[id] = computeMoraleAttributeModifiers({
          morale: 100,
          form: 10,
          chemistry: 100,
        });
      }
      return out;
    });

    const before = attributeSnapshot('xlg');
    const sim = new MatchSimulator({
      matchId: 'morale-wiring-test',
      teamA: TEAMS_BY_ID.xlg!,
      teamB: TEAMS_BY_ID.te!,
      bestOf: 3,
      mapOrder: ['abyss', 'bind', 'haven'],
      buyPhaseDurationSec: 0,
      roundEndDurationSec: 0,
      rng: createSeededRng(7),
    });

    expect(calls.map((c) => c.teamId).sort()).toEqual(['te', 'xlg']);
    expect(calls.find((c) => c.teamId === 'xlg')?.playerIds).toHaveLength(5);

    // 基础数据与快照中的队伍对象均保持原值（修正只存在于运行时副本）
    expect(attributeSnapshot('xlg')).toEqual(before);
    const snap = sim.getSnapshot();
    expect(
      snap.teamA.roster.map((p) => ({
        id: p.id,
        aim: p.aim,
        gameSense: p.gameSense,
        clutch: p.clutch,
        utility: p.utility,
        composure: p.composure,
        rating: p.rating,
      })),
    ).toEqual(before);
  });
});
