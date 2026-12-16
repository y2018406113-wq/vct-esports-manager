import { describe, expect, it } from 'vitest';
import { MAPS_BY_ID, TEAMS_BY_ID } from '../data';
import type { LivePlayerState, Player, Point2D, TacticalMapData, TeamSide } from '../types';
import { HighlightRecorder, replayDefuseMoments, sampleReplayClip } from './HighlightRecorder';
import { checkLineOfSight, distance, isPointWalkable } from './Navigation';
import { defaultScript } from '../data/tacticScripts';
import { FIXED_DT, MatchSimulator } from './SimulationLoop';
import { TacticalAI, type TacticalEventOutput } from './TacticalAI';
import { UtilitySystem } from './UtilitySystem';

const ascent = MAPS_BY_ID.ascent;
const spike = ascent.siteZones[0]!.plantPoint;
const hidden = { x: 469, y: 185 };

function actor(id: string, teamSide: TeamSide, position: Point2D): LivePlayerState {
  return {
    playerId: id, teamSide, handle: id, position: { ...position }, facingRad: 0, microCommand: 'AUTO',
    agentId: 'jett', weaponId: 'vandal', hp: 100, armor: 50, credits: 0, hasSpike: false,
    alive: true, kills: 0, deaths: 0, assists: 0, ultPoints: 0, maxUltPoints: 8,
    utilityCharges: { C: 0, Q: 0, E: 0 },
  };
}
function scenario(players: LivePlayerState[], options: {
  map?: TacticalMapData; clock?: number; ratings?: Record<string, number>; cross?: boolean;
} = {}) {
  const map = options.map ?? ascent;
  const ai = new TacticalAI();
  const utilities = new UtilitySystem();
  const rosterById: Record<string, Player> = {};
  for (const [id, skill] of Object.entries(options.ratings ?? {})) {
    rosterById[id] = { ...TEAMS_BY_ID.xlg!.roster[0]!, id, gameSense: skill, clutch: skill, traits: [] };
  }
  const plan = ai.initRound({ players, map, rosterById, attackingSide: 'A', roundNumber: 6, rng: () => 0,
    attackScript: options.cross ? { ...defaultScript, post: 'cross' } : undefined });
  players.forEach(p => { p.hasSpike = false; });
  const state = () => ai.getSnapshotState(true, 'A', spike);
  let tick = 0;
  const step = (frames = 1) => {
    let result: TacticalEventOutput = { commentaryMessages: [] };
    while (frames--) {
      const elapsed = FIXED_DT * tick++;
      result = ai.step({
        dt: FIXED_DT, map, players, attackingSide: 'A', utilities, roundTimeSec: 40 + elapsed,
        phaseTimeRemainingSec: 40, spikePlanted: true, spikeSite: 'A', spikePosition: spike,
        spikeTimerSec: (options.clock ?? 28) - elapsed, tacticalMarkers: [],
      });
    }
    return result;
  };
  return { ai, plan, utilities, state, step };
}

describe('爆能器：操作权、计时与检查点', () => {
  it('210 帧半拆，420 帧满拆；不会在最后一秒误判时间不足而保枪', () => {
    const def = actor('d', 'B', spike);
    def.weaponId = 'operator';
    const { step, state } = scenario([def], { clock: 7.1 });
    step(209);
    expect(state().spikeHalfDefused).toBe(false);
    expect(step().commentaryMessages.map(m => m.text)).toContain('d · 爆能器半拆已存（50%）');
    expect(state().defuseProgress).toBeCloseTo(0.5, 8);
    expect(step(209).spikeDefusedNow).toBeUndefined();
    expect(step().spikeDefusedNow?.defuserId).toBe('d');
    expect(state().defuseProgress).toBe(1);
    expect(def.ultPoints).toBe(1);
  });
  it.each([209, 210, 312])('拆到第 %i 帧阵亡，换人只保留半拆检查点', n => {
    const first = actor('d1', 'B', spike);
    const second = actor('d2', 'B', ascent.defenderSpawn);
    const { state, step } = scenario([first, second]);
    step(n);
    first.alive = false;
    second.position = { ...spike };
    step();
    expect(state().defusingPlayerId).toBe('d2');
    expect(state().defuseProgress).toBe(n >= 210 ? 0.5 : 0);
    expect(step(n >= 210 ? 209 : 419).spikeDefusedNow).toBeUndefined();
    expect(step().spikeDefusedNow?.defuserId).toBe('d2');
  });
  it('同伴靠得更近也无法抢拆或让一帧涨两次进度；离开交互区中断', () => {
    const first = actor('d1', 'B', { ...spike, x: spike.x + 3 });
    const second = actor('d2', 'B', ascent.defenderSpawn);
    const { state, step } = scenario([second, first]);
    step(60);
    second.position = { ...spike };
    step(60);
    expect(state().defusingPlayerId).toBe('d1');
    expect(state().defuseProgress).toBeCloseTo(2 / 7);
    first.position = { ...ascent.defenderSpawn };
    second.alive = false;
    step();
    expect(state().defusingPlayerId).toBeNull();
    expect(state().defuseProgress).toBe(0);
  });
  it('被拉出打断时脱手自卫，失去半拆前的散进度', () => {
    const atk = actor('a', 'A', hidden);
    atk.microCommand = 'HOLD_ANGLE';
    const def = actor('d', 'B', spike);
    const { step, state, ai } = scenario([atk, def], { ratings: { d: 70 } });
    expect(step().fakeDefuseTriggered).toBeUndefined();
    step(80);
    expect(state().defuseProgress).toBeGreaterThan(0);
    atk.position = { ...spike, x: spike.x + 5 };
    step();
    expect(ai.isPlayerBusyWithSpike('d')).toBe(false);
    expect(state().defuseProgress).toBe(0);
  });
});

describe('残局时钟与可观察信息', () => {
  it('只对实际听到的点包响应，假拆持续 0.5–1 秒，松手后可交火且守包方不读心', () => {
    const run = (score: number) => {
      const atk = actor('a', 'A', hidden);
      const def = actor('d', 'B', spike);
      const { ai, step, state, plan } = scenario([atk, def], { ratings: { d: score } });
      expect(step().defuseStarted).toBe(true);
      expect(atk.intentLabel).not.toContain('听到');
      expect(plan.defuseTapAlert.listeners).toEqual(['a']);
      step(15);
      expect(atk.intentLabel).toContain('听到');
      return { atk, def, ai, plan, step, state };
    };
    const bait = run(90);
    const stick = run(70);
    expect(bait.atk.position).toEqual(stick.atk.position);
    expect(bait.state().defuseCue?.label).toBe('假拆诱敌');
    let frames = 16;
    while (frames < 61 && bait.ai.isPlayerBusyWithSpike('d')) { bait.step(); frames++; }
    expect(frames).toBeGreaterThanOrEqual(30);
    expect(frames).toBeLessThanOrEqual(60);
    expect(bait.plan.fakeDefuseState.phase).toBe('BAITING_ANGLE');
    expect(bait.state().defuseProgress).toBe(0);
    expect(bait.ai.isPlayerBusyWithSpike('d')).toBe(false);
    expect(bait.def.holdingAngle).toBe(true);
    expect(bait.ai.isPlayerMoving('d')).toBe(false);
  });
  it.each([false, true])('劣势或拖包剧本（%s）借掩体拖延，听声后仍及时反拉', cross => {
    const cover = Array.from({ length: 24 }, (_, i) => ({
      x: spike.x + Math.cos(i * Math.PI / 12) * 74, y: spike.y + Math.sin(i * Math.PI / 12) * 74,
    })).find(p => isPointWalkable(ascent, p, 4) && checkLineOfSight(ascent, p, spike) === 'wall')!;
    expect(cover).toBeDefined();
    const atk = actor('a', 'A', cover);
    const def = actor('d', 'B', spike);
    const defenders = cross ? [def] : [def, actor('d2', 'B', ascent.defenderSpawn)];
    const { step } = scenario([atk, ...defenders], { cross, clock: 19 });
    expect(step().defuseStarted).toBe(true);
    expect(atk.intentLabel).toContain('守包拖时间');
    step(15);
    expect(atk.intentLabel).toContain('听到拆包声 · 借掩体');
    step(54);
    expect(atk.intentLabel).toContain('拉出清包点');
  });
  it('留人交叉守包；远处听不到的选手后来靠近也不会获得过期声音', () => {
    const near = actor('near', 'A', hidden);
    const far = actor('far', 'A', ascent.attackerSpawn);
    const def = actor('d', 'B', spike);
    const { plan, step } = scenario([near, far, def]);
    expect(distance(far.position, spike)).toBeGreaterThan(355);
    step();
    expect(plan.postPlantAssignments.size).toBe(2);
    const a = plan.postPlantAssignments.get('near')!;
    const b = plan.postPlantAssignments.get('far')!;
    expect(distance(a.position, b.position)).toBeGreaterThan(20);
    expect(plan.defuseTapAlert.listeners).not.toContain('far');
    far.position = { ...hidden };
    step(16);
    expect(far.intentLabel).not.toContain('听到');
    expect(near.intentLabel).toContain('听到');
  });
  it('1v2 安全时先抢半拆，停手清人后仅需再拆 3.5 秒', () => {
    const def = actor('d', 'B', spike);
    const attackers = [actor('a', 'A', hidden), actor('b', 'A', hidden)];
    attackers.forEach(p => { p.microCommand = 'HOLD_ANGLE'; });
    const { step, state, plan, ai } = scenario([...attackers, def]);
    step(210);
    expect(state().defuseCue?.label).toContain('停拆清人');
    expect(plan.fakeDefuseState.phase).toBe('CLEARING_HALF');
    expect(ai.isPlayerBusyWithSpike('d')).toBe(false);
    expect(state().defuseProgress).toBeCloseTo(0.5);
    attackers.forEach(p => { p.alive = false; });
    expect(step(209).spikeDefusedNow).toBeUndefined();
    expect(step().spikeDefusedNow?.defuserId).toBe('d');
  });
  it.each([[24, 26], [100, 7.4]])('烟内 %i HP、剩余 %i 秒选择顶烟强拆而非假拆', (hp, clock) => {
    const def = actor('d', 'B', spike);
    def.hp = hp;
    const { step, state, utilities } = scenario([actor('a', 'A', hidden), def], { clock });
    utilities.activeUtilities.push({ id: 's', ownerPlayerId: 'd', agentId: 'omen', utilityType: 'smoke',
      position: { ...spike }, radius: 65, totalSec: 10, remainingSec: 10 });
    expect(step().fakeDefuseTriggered).toBeUndefined();
    expect(state().defuseCue?.label).toBe('顶烟强拆');
    expect(step(419).spikeDefusedNow?.defuserId).toBe('d');
  });

  it.each([2, 3])('1v%i 高 Clutch 借真实掩体切成单挑，普通选手保持原地交战', count => {
    const map: TacticalMapData = { ...ascent, walkableGrid: undefined, collisionPolygons: [{
      id: 'box', kind: 'box', label: '箱', blocksSight: true, blocksVision: true, blocksBullets: true,
      points: [{ x: 535, y: 459 }, { x: 555, y: 459 }, { x: 555, y: 476 }, { x: 535, y: 476 }],
    }] };
    const run = (rating: number) => {
      const solo = actor('solo', 'A', { x: 500, y: 500 });
      const defenders = [
        actor('left', 'B', { x: 400, y: 500 }), actor('right', 'B', { x: 600, y: 500 }),
        actor('other', 'B', { x: 605, y: 501 }),
      ].slice(0, count);
      defenders.forEach(p => { p.microCommand = 'HOLD_ANGLE'; });
      const { step } = scenario([solo, ...defenders], { map, ratings: { solo: rating } });
      const seen = () => defenders.filter(p => checkLineOfSight(map, solo.position, p.position) === 'clear').length;
      expect(seen()).toBe(count);
      step();
      if (rating > 90) expect(solo.intentLabel).toContain('切角');
      step(46);
      return seen();
    };
    expect(run(95)).toBe(1);
    expect(run(70)).toBe(count);
  });
});

it('直播半拆事件与录像同一帧落点，往回拖动不提前展示，也不随快照变更', () => {
  const sim = new MatchSimulator({
    matchId: 'post-plant-replay', teamA: TEAMS_BY_ID.xlg!, teamB: TEAMS_BY_ID.edg!,
    bestOf: 3, mapOrder: ['abyss', 'haven', 'lotus'], rng: () => 0.42,
  });
  const recorder = new HighlightRecorder();
  const snap = sim.getSnapshot();
  delete snap.presentation;
  snap.phase = 'LIVE_ROUND';
  snap.round.roundElapsedSec = 0;
  recorder.observe(snap);
  snap.phase = 'POST_PLANT';
  snap.round.spikePlanted = true;
  snap.round.roundElapsedSec = 41;
  snap.round.defuseProgress = 0.49;
  recorder.observe(snap);
  snap.round.defuseCue = { atSec: 41 + FIXED_DT, playerId: 'd', handle: 'D', label: '爆能器半拆已存（50%）' };
  snap.round.roundElapsedSec += FIXED_DT;
  snap.round.defuseProgress = 0.5;
  recorder.observe(snap);
  snap.round.roundElapsedSec += FIXED_DT;
  recorder.observe(snap);
  snap.phase = 'ROUND_END';
  snap.round.roundHistory = [{ roundNumber: 1, winnerSide: 'B', reason: 'SPIKE_DEFUSED', teamABuyTier: 'Full', teamBBuyTier: 'Full' }];
  snap.round.roundElapsedSec = 45;
  recorder.observe(snap);
  const clip = recorder.getLatestRound()!;
  const events = replayDefuseMoments(clip.frames);
  expect(events).toHaveLength(1);
  expect(events[0]!.timeSec).toBe(41 + FIXED_DT);
  expect(sampleReplayClip(clip, 41)?.defuseCue).toBeUndefined();
  expect(sampleReplayClip(clip, 41 + FIXED_DT)?.defuseCue?.label).toContain('半拆已存');
  expect(sampleReplayClip(clip, 41 + FIXED_DT)?.defuseCue).not.toBe(snap.round.defuseCue);
});
