import { describe, expect, it } from 'vitest';
import { TEAMS_BY_ID } from '../data';
import { MatchSimulator } from './SimulationLoop';

function match() {
  return new MatchSimulator({
    matchId: 'preview-310', teamA: TEAMS_BY_ID.xlg!, teamB: TEAMS_BY_ID.edg!,
    mapOrder: ['bind', 'haven', 'lotus'], bestOf: 3, seed: 735,
  });
}

const restore = (sim: MatchSimulator) =>
  MatchSimulator.restore(JSON.parse(JSON.stringify(sim.exportSessionState(true))));

describe('战术暂停：预览不是确认', () => {
  it.each([true, false])('普通暂停=%s，取消时回到同一个购买期，零费用、零快进', paused => {
    const game = match();
    game.setPaused(paused);
    const before = game.getSnapshot();
    expect(game.previewTacticalTimeout('A')).toBe(true);
    expect(game.previewTacticalTimeout('B')).toBe(false);
    expect(game.getSnapshot().timeout.teamATimeoutsLeft).toBe(2);
    expect(game.cancelTacticalTimeout('B')).toBe(false);
    game.stepFixedTick();
    game.fastForwardRound();
    const saved = restore(restore(game));
    expect(saved.cancelTacticalTimeout('A')).toBe(true);
    expect(saved.getSnapshot()).toMatchObject({ phase: 'BUY_PHASE', paused, timeout: before.timeout });
    expect(game.cancelTacticalTimeout('A')).toBe(true);
    expect(game.cancelTacticalTimeout('A')).toBe(false);
    expect(game.getSnapshot()).toEqual(before);
  });

  it('实况内先冻结再取消，时间、对局状态与暂停次数不变', () => {
    const game = match();
    game.skipBuyPhase();
    game.stepFixedTick();
    const before = game.getSnapshot();
    expect(before.phase).toBe('LIVE_ROUND');
    expect(game.previewTacticalTimeout('B')).toBe(true);
    game.step(0.1);
    game.applyTimeoutBuff('A', 'ANTI_ECO_PROTOCOL');
    expect(game.cancelTacticalTimeout('B')).toBe(true);
    expect(game.getSnapshot()).toEqual(before);
  });

  it('读档后卡片生效才扣一次，连点、不合法选择和跨队调用均不扣', () => {
    let game = match();
    for (const left of [2, 1]) {
      expect(game.previewTacticalTimeout('B')).toBe(true);
      game = restore(game);
      expect(game.getSnapshot().timeout.teamBTimeoutsLeft).toBe(left);
      game.applyTimeoutBuff('A', 'ANTI_ECO_PROTOCOL');
      game.applyTimeoutBuff('B', 'INVALID' as never);
      expect(game.getSnapshot().phase).toBe('TACTICAL_TIMEOUT');
      game.applyTimeoutBuff('B', 'UTILITY_SYNC');
      game.applyTimeoutBuff('B', 'ANTI_ECO_PROTOCOL');
      expect(game.cancelTacticalTimeout('B')).toBe(false);
      expect(game.getSnapshot()).toMatchObject({ phase: 'BUY_PHASE', paused: false,
        timeout: { teamATimeoutsLeft: 2, teamBTimeoutsLeft: left - 1, teamBBuff: { buff: 'UTILITY_SYNC' } } });
      for(const remainingRounds of [3,2,1]){
        expect(game.getSnapshot().timeout.teamBBuff?.remainingRounds).toBe(remainingRounds);
        expect(game.previewTacticalTimeout('B')).toBe(false);
        game.fastForwardRound();
      }
      expect(game.getSnapshot().timeout.teamBBuff).toBeNull();
    }
    expect(game.previewTacticalTimeout('B')).toBe(false);
  });

  it('老存档已预扣：确认不再扣、取消只退一次', () => {
    const old = match();
    old.requestTacticalTimeout('A');
    const proceed = restore(old), cancel = restore(old);
    proceed.applyTimeoutBuff('A', 'CLUTCH_COMPOSURE');
    expect(proceed.getSnapshot().timeout.teamATimeoutsLeft).toBe(1);
    expect(cancel.cancelTacticalTimeout('A')).toBe(true);
    expect(cancel.cancelTacticalTimeout('A')).toBe(false);
    expect(restore(cancel).getSnapshot().timeout.teamATimeoutsLeft).toBe(2);
  });
});
