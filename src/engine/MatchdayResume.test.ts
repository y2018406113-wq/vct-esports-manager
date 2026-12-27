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

  it('旧断点缺少展示记录和暂停次数时仍能续播，不改变已有比分或已用尽的暂停', () => {
    const saved = JSON.parse(JSON.stringify(match().exportSessionState(true)));
    for (const key of ['roundHistory','killFeed','commentaryFeed','heatmapPoints','tacticalMarkers','timeoutsLeftA']) delete saved[key];
    saved.timeoutsLeftB = 0;
    const restored = MatchSimulator.restore(saved);
    const resumed = restored.exportSessionState(true)!;
    expect(resumed).toMatchObject({timeoutsLeftA:2,timeoutsLeftB:0,roundHistory:[],bo3:saved.bo3});
    restored.fastForwardRound();
    expect(restored.getSnapshot().round.roundNumber).toBe(2);
  });

  it.each(['BUY_PHASE','LIVE_ROUND','ROUND_END'])('从 %s 请求战术暂停后重载，保持扣次且必须本人确认', phase => {
    const sim = match();
    if (phase !== 'BUY_PHASE') sim.skipBuyPhase();
    if (phase === 'ROUND_END') {
      for (let i=0; i<20000 && sim.getSnapshot().phase !== 'ROUND_END'; i++) sim.stepFixedTick();
    }
    expect(sim.getSnapshot().phase).toBe(phase);
    expect(sim.requestTacticalTimeout('A')).toBe(true);
    const restore = (game: MatchSimulator) => MatchSimulator.restore(JSON.parse(JSON.stringify(game.exportSessionState(true))));
    const resumed = restore(restore(sim));
    const waiting = resumed.getSnapshot();
    expect(waiting.phase).toBe('TACTICAL_TIMEOUT');
    expect(waiting.timeout).toMatchObject({activeTimeoutTeam:'A',teamATimeoutsLeft:1});
    resumed.stepFastForwardSlice(8);
    resumed.fastForwardMap();
    resumed.applyTimeoutBuff('B', 'ANTI_ECO_PROTOCOL');
    expect(resumed.getSnapshot()).toEqual(waiting);
    resumed.applyTimeoutBuff('A', 'CLUTCH_COMPOSURE');
    expect(resumed.getSnapshot().phase).toBe(phase === 'ROUND_END' ? phase : 'BUY_PHASE');
    const current = restore(resumed).getSnapshot();
    expect(current.timeout.teamATimeoutsLeft).toBe(1);
    expect(current.timeout.teamABuff?.buff).toBe('CLUTCH_COMPOSURE');
  });

  it('整图接管时保留普通暂停与速度；恢复后不自行快进', () => {
    const sim = match();
    sim.setPaused(true);
    sim.setSimSpeed(4);
    const restored = MatchSimulator.restore(sim.exportSessionState(true)!);
    const before = restored.getSnapshot();
    restored.step(.1);
    expect(restored.getSnapshot()).toEqual(before);
    expect(before).toMatchObject({phase:'BUY_PHASE',paused:true,simSpeed:4});
  });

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
