import { afterEach, describe, expect, it, vi } from 'vitest';
import { TEAMS_BY_ID } from '../data';
import { MatchSimulator } from './SimulationLoop';

function match() {
  vi.spyOn(Date, 'now').mockReturnValue(1777777777777);
  vi.spyOn(Math, 'random').mockReturnValue(0.375);
  try {
    return new MatchSimulator({
      matchId: 'assist-paths', teamA: TEAMS_BY_ID.xlg!, teamB: TEAMS_BY_ID.nova!, bestOf: 3,
      mapOrder: ['ascent', 'bind', 'lotus'], buyPhaseDurationSec: .5, roundEndDurationSec: .2,
    });
  } finally {
    vi.restoreAllMocks();
  }
}

describe('比赛日断点与随机流', () => {
  afterEach(() => vi.restoreAllMocks());

  it('购买期与回合内回退的第一步即需对齐，不能只对照终场 PRNG（曾让 nova-ezeir 多 115 伤害）', () => {
    const normal = match();
    for (let i=0; i<3; i++) normal.fastForwardRound();
    const buy = normal.exportResumeState()!;
    expect(buy.roundNumber).toBe(4);
    const restored = MatchSimulator.restore(JSON.parse(JSON.stringify(buy)));
    expect(restored.exportResumeState()!.prngState).toBe(buy.prngState);
    normal.skipBuyPhase();
    for (let i=0; i<120; i++) normal.stepFixedTick();
    const middle = normal.exportResumeState()!;
    const rollback = MatchSimulator.restore(JSON.parse(JSON.stringify(middle)));
    expect(rollback.exportResumeState()!.prngState).toBe(buy.prngState);
    normal.fastForwardRound();
    for (const candidate of [restored, rollback]) {
      candidate.fastForwardRound();
      expect(candidate.exportResumeState()!.prngState).toBe(normal.exportResumeState()!.prngState);
      expect(candidate.getSnapshot().players).toEqual(normal.getSnapshot().players);
      expect(candidate.getSnapshot().round.roundHistory).toEqual(normal.getSnapshot().round.roundHistory);
    }
  });
});
