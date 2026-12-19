import { describe, expect, it, vi } from 'vitest';
import { TEAMS_BY_ID } from '../data';
import { MatchSimulator } from './SimulationLoop';

function createMatch(initialScore?: { roundNumber: number; teamARounds: number; teamBRounds: number }) {
  let seed = 42;
  return new MatchSimulator({
    matchId: 'timeout-choice',
    teamA: TEAMS_BY_ID.xlg!,
    teamB: TEAMS_BY_ID.edg!,
    bestOf: 3,
    mapOrder: ['ascent', 'haven', 'lotus'],
    initialScore,
    rng: () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296),
  });
}

const skips = ['fastForwardRound', 'fastForwardMap', 'fastForwardMatch'] as const;

describe('战术暂停等待确认', () => {
  it.each(skips)('%s 不运行模拟、不清除选择、不重复扣次', (skip) => {
    const sim = createMatch();
    expect(sim.requestTacticalTimeout('A')).toBe(true);
    const pending = sim.getSnapshot();
    expect(pending.timeout.teamATimeoutsLeft).toBe(1);
    const tick = vi.spyOn(sim, 'stepFixedTick').mockImplementation(() => {
      throw new Error('等待选择时不应调用模拟步进');
    });
    sim[skip]();
    sim[skip]();
    expect(tick).not.toHaveBeenCalled();
    tick.mockRestore();
    expect(sim.getSnapshot()).toEqual(pending);
    expect(sim.requestTacticalTimeout('B')).toBe(false);
    sim.applyTimeoutBuff('B', 'UTILITY_SYNC');
    expect(sim.getSnapshot()).toEqual(pending);
    sim.applyTimeoutBuff('A', 'ANTI_ECO_PROTOCOL');
    const confirmed = sim.getSnapshot();
    expect(confirmed.phase).toBe('BUY_PHASE');
    expect(confirmed.paused).toBe(false);
    expect(confirmed.timeout.teamABuff).toMatchObject({ buff: 'ANTI_ECO_PROTOCOL', remainingRounds: 3 });
    sim.applyTimeoutBuff('A', 'UTILITY_SYNC');
    expect(sim.getSnapshot()).toEqual(confirmed);
    const restored = MatchSimulator.restore(sim.exportResumeState()!);
    expect(restored.getSnapshot().timeout.teamABuff).toEqual(confirmed.timeout.teamABuff);
    expect(restored.getSnapshot().timeout.teamATimeoutsLeft).toBe(1);
  });

  it.each(skips)('%s 步进中出现另一方暂停时立即停下', (skip) => {
    const sim = createMatch();
    const tick = vi.spyOn(sim, 'stepFixedTick')
      .mockImplementationOnce(() => { sim.requestTacticalTimeout('B'); })
      .mockImplementation(() => { throw new Error('不应继续空转'); });
    sim[skip]();
    expect(tick).toHaveBeenCalledTimes(1);
    tick.mockRestore();
    expect(sim.getSnapshot().timeout.activeTimeoutTeam).toBe('B');
    sim.applyTimeoutBuff('B', 'UTILITY_SYNC');
    expect(sim.getSnapshot().timeout.teamBBuff?.buff).toBe('UTILITY_SYNC');
    expect(sim.getSnapshot().timeout.teamABuff).toBeNull();
    expect(sim.getSnapshot().phase).toBe('BUY_PHASE');
  });

  it('局中暂停不被普通恢复绕过，确认后从下一回合完整执行三回合', () => {
    const sim = createMatch();
    sim.skipBuyPhase();
    for (let i = 0; i < 150; i++) sim.stepFixedTick();
    expect(sim.requestTacticalTimeout('A')).toBe(true);
    const pending = sim.getSnapshot();
    sim.setPaused(false);
    sim.step(0.1);
    sim.stepFixedTick();
    sim.fastForwardRound();
    expect(sim.getSnapshot()).toEqual(pending);
    sim.applyTimeoutBuff('A', 'CLUTCH_COMPOSURE');
    expect(sim.getSnapshot().phase).toBe('LIVE_ROUND');
    sim.fastForwardRound();
    expect(sim.getSnapshot().round.roundNumber).toBe(2);
    expect(sim.getSnapshot().timeout.teamABuff?.remainingRounds).toBe(3);
  });

  it('半场结算待选时不提前补次数，确认后进入下半场', () => {
    const sim = createMatch({ roundNumber: 12, teamARounds: 5, teamBRounds: 6 });
    sim.skipBuyPhase();
    for (let i = 0; i < 200 && sim.getSnapshot().phase !== 'ROUND_END'; i++) {
      for (let j = 0; j < 60; j++) sim.stepFixedTick();
    }
    expect(sim.getSnapshot().phase).toBe('ROUND_END');
    expect(sim.requestTacticalTimeout('A')).toBe(true);
    sim.fastForwardRound();
    expect(sim.getSnapshot().timeout.teamATimeoutsLeft).toBe(1);
    sim.applyTimeoutBuff('A', 'UTILITY_SYNC');
    expect(sim.getSnapshot().phase).toBe('ROUND_END');
    sim.fastForwardRound();
    expect(sim.getSnapshot().round.roundNumber).toBe(13);
    expect(sim.getSnapshot().timeout.teamATimeoutsLeft).toBe(2);
    expect(sim.getSnapshot().timeout.teamABuff?.remainingRounds).toBe(3);
  });

  it('加时待选时不能跳过，确认后普通暂停仍允许手动快进', () => {
    const sim = createMatch({ roundNumber: 25, teamARounds: 12, teamBRounds: 12 });
    expect(sim.getSnapshot().timeout.teamBTimeoutsLeft).toBe(3);
    expect(sim.requestTacticalTimeout('B')).toBe(true);
    sim.fastForwardRound();
    expect(sim.getSnapshot().phase).toBe('TACTICAL_TIMEOUT');
    sim.applyTimeoutBuff('B', 'PISTOL_EXECUTE_BOOST');
    sim.setPaused(true);
    sim.fastForwardRound();
    const next = sim.getSnapshot();
    expect(next.round.roundNumber).toBe(26);
    expect(next.paused).toBe(true);
    expect(next.timeout.teamBTimeoutsLeft).toBe(2);
    expect(next.timeout.teamBBuff?.remainingRounds).toBe(2);
    sim.setPaused(false);
    expect(sim.getSnapshot().paused).toBe(false);
  });
});
