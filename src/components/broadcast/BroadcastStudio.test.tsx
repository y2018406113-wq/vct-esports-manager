import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MAPS_BY_ID, TEAMS_BY_ID } from '../../data';
import { blendPose, canBlendPose } from '../../engine/BroadcastPresentation';
import { HighlightRecorder, replaySmokeWindows, sampleReplayClip, type HighlightClip } from '../../engine/HighlightRecorder';
import { FIXED_DT, MatchSimulator } from '../../engine/SimulationLoop';
import type { KillFeedEvent, LivePlayerState, TacticalMapData } from '../../types';
import { durationRatio, impactKind, tracerStyle } from '../canvas/BroadcastEffects';
import { BroadcastTrendPanel, addTrendPoint, type TrendPoint } from './BroadcastTrendPanel';
import { KillFeedOverlay } from './KillFeedOverlay';
import { BroadcastHeader } from './BroadcastHeader';

afterEach(() => vi.restoreAllMocks());

function fixture(roundEndDurationSec?: number) {
  let seed = 127493;
  return new MatchSimulator({
    matchId: 'broadcast-isolated', teamA: TEAMS_BY_ID.xlg!, teamB: TEAMS_BY_ID.edg!,
    bestOf: 3, mapOrder: ['ascent', 'lotus', 'bind'], roundEndDurationSec,
    rng: () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296),
  });
}

const wallMap: TacticalMapData = {
  ...MAPS_BY_ID.ascent, walkableGrid: undefined,
  collisionPolygons: [{
    id: 'test-wall', label: '矮墙', kind: 'wall', blocksBullets: true, blocksSight: true, blocksVision: true,
    points: [{ x: 499, y: 470 }, { x: 501, y: 470 }, { x: 501, y: 530 }, { x: 499, y: 530 }],
  }],
};

function pose(x: number, radians: number, alive = true): LivePlayerState {
  return { ...fixture().getSnapshot().players[0]!, alive, position: { x, y: 500 }, facingRad: radians };
}

describe('V2 姿态和真实视觉事件', () => {
  it('places an active clutch after MAP / ROUND inside the live scoreboard', () => {
    const snap = fixture().getSnapshot();
    const hero = snap.players[0]!;
    const render = (active: boolean) => renderToStaticMarkup(<BroadcastHeader
      teamA={snap.teamA} teamB={snap.teamB} map={snap.map} bo3={snap.bo3}
      teamARounds={0} teamBRounds={0} round={{ ...snap.round, clutchState: {
        active, playerId: hero.playerId, playerHandle: hero.handle,
        teamSide: hero.teamSide, enemyCount: 3, vsLabel: '1V3',
      } }} />);
    const html = render(true);
    expect(html).toContain('CLUTCH 1V3');
    expect(html.indexOf('data-testid="live-clutch-status"')).toBeGreaterThan(html.indexOf('data-testid="round-badge"'));
    expect(html.indexOf('data-testid="live-clutch-status"')).toBeLessThan(html.indexOf('mdm-odds'));
    expect(render(false)).not.toContain('data-testid="live-clutch-status"');
  });

  it('角度绕 ±π 的最短弧，拒绝墙内补帧、瞬移、死亡与复活过渡', () => {
    const from = pose(496, Math.PI - 0.1);
    const to = pose(504, -Math.PI + 0.1);
    expect(blendPose(from, to, 0.5).facingRad).toBeCloseTo(Math.PI, 8);
    expect(canBlendPose(from, to, 0.08)).toBe(true);
    expect(canBlendPose(from, to, 0.08, wallMap)).toBe(false);
    expect(canBlendPose(from, to, 0.08, undefined, 0, 1)).toBe(false);
    expect(canBlendPose(from, { ...to, alive: false }, 0.08)).toBe(false);
    expect(canBlendPose({ ...from, alive: false }, to, 0.08)).toBe(false);
    expect(canBlendPose(from, { ...to, deaths: from.deaths + 1 }, 0.08)).toBe(false);
    expect(canBlendPose(from, { ...to, position: { x: 900, y: 850 } }, 0.08)).toBe(false);
  });

  it('画面分类用真实武器和伤害字段，不因击杀或旗标合成爆头', () => {
    expect(tracerStyle('vandal').pattern).toBe('rifle');
    expect(tracerStyle('spectre').pattern).toBe('smg');
    expect(tracerStyle('operator').pattern).toBe('sniper');
    expect(new Set(['jett-bladestorm', 'neon-overdrive', 'chamber-tourdeforce', 'raze-showstopper']
      .map(id => tracerStyle(id).color)).size).toBe(4);
    expect(impactKind({ hit: false, headshot: true })).toBe('none');
    expect(impactKind({ headshot: true })).toBe('none');
    expect(impactKind({ hit: true, headshot: false })).toBe('hit');
    expect(impactKind({ hit: true, headshot: true })).toBe('headshot');
    expect(durationRatio({ remainingSec: 4, totalSec: 16 })).toBe(0.25);
  });

  it('实时和回放 Killfeed 都只显示真实修饰符；不凭雷兹身份猜大招', () => {
    const missInfo: KillFeedEvent = {
      id: 'no-tags', timestampSec: 11, roundNumber: 1, killerId: 'a', killerHandle: 'Alpha',
      killerSide: 'A', killerAgentId: 'raze', victimId: 'b', victimHandle: 'Bravo',
      victimSide: 'B', weaponId: 'projectile', headshot: false, throughSmoke: false,
    };
    const certain: KillFeedEvent = {
      ...missInfo, id: 'tags', weaponId: 'operator', abilityId: 'chamber-tourdeforce',
      headshot: true, throughSmoke: true, isFirstBlood: true,
    };
    for (const replay of [false, true]) {
      const generic = renderToStaticMarkup(<KillFeedOverlay replay={replay} killFeed={[missInfo]} attackingSide="A" />);
      expect(generic).toContain('技能投射');
      for (const fake of ['晚安焰火', 'aria-label="爆头"', 'aria-label="穿烟"', 'aria-label="首杀"']) {
        expect(generic).not.toContain(fake);
      }
      const explicit = renderToStaticMarkup(<KillFeedOverlay replay={replay} killFeed={[certain]} attackingSide="A" />);
      expect(explicit).toContain('孤高狙击');
      expect(explicit).not.toContain('data-weapon-svg="operator"');
      for (const flag of ['爆头', '穿烟', '首杀']) expect(explicit).toContain(`aria-label="${flag}"`);
    }
  });
});

describe('V2 固定步回放流及折叠走势', () => {
  function collect(batch: number, now: number, observed = true) {
    // 只改变观察批次和视觉墙钟。两组都使用真实固定步规则、随机流和经济。
    const wall = vi.spyOn(Date, 'now').mockImplementation(() => now += 330);
    const sim = fixture();
    const recorder = new HighlightRecorder();
    sim.skipBuyPhase();
    const record: Parameters<MatchSimulator['step']>[1] = snap => { recorder.observe(snap); };
    if (observed) recorder.observe(sim.getSnapshot());
    for (let i = 0; i < 6000 && !sim.getSnapshot().lastRoundBanner; i++) {
      sim.step(FIXED_DT * batch, observed ? record : undefined);
    }
    const snap = sim.getSnapshot();
    const score = {
      winner: snap.lastRoundBanner?.winnerSide, reason: snap.lastRoundBanner?.reason,
      players: snap.players.map(p => [p.playerId, p.kills, p.deaths, p.credits, p.ultPoints]),
      kills: snap.killFeed.map(e => [e.id, e.weaponId, e.headshot, e.throughSmoke, e.isFirstBlood]),
    };
    const tape = recorder.getLatestRound();
    wall.mockRestore();
    return { score, tape, checkpoint: sim.exportSessionState(false) };
  }

  it('批次、墙钟和录制开关不改变裁判；同一事件流可逆寻址', () => {
    const plain = collect(2, 1000, false);
    const slow = collect(1, 5000);
    const batched = collect(3, 400000);
    expect(slow.score).toEqual(plain.score);
    expect(batched.score).toEqual(plain.score);
    expect(plain.score.winner).toBeTruthy();
    expect(slow.tape?.type).toBe('FULL_ROUND');
    expect(slow.tape?.allKills.length).toBeGreaterThan(0);
    expect(slow.tape?.effects?.tracers.length).toBeGreaterThan(0);
    expect(slow.tape?.effects).toEqual(batched.tape?.effects);
    expect(slow.tape?.frames).toEqual(batched.tape?.frames);
    expect(slow.checkpoint).toBeTruthy();
    expect(slow.checkpoint).not.toHaveProperty('presentation');
    expect(slow.checkpoint).not.toHaveProperty('effects');
    const clip = slow.tape as HighlightClip;
    const shot = clip.effects!.tracers[0]!;
    const time = shot.createdAtRoundSec!;
    const A = sampleReplayClip(clip, time)!;
    expect(A.tracers.map(t => t.id)).toContain(shot.id);
    expect(sampleReplayClip(clip, time - 0.01)?.tracers.some(t => t.id === shot.id)).toBe(false);
    expect(sampleReplayClip(clip, time + 0.3)?.tracers.some(t => t.id === shot.id)).toBe(false);
    expect(sampleReplayClip(clip, time)).toEqual(A);
  });

  it('跨越真实烟幕生成、到期和回扫，持续时间不会继承上一次位置', () => {
    const sim = fixture();
    const recorder = new HighlightRecorder();
    sim.skipBuyPhase();
    recorder.observe(sim.getSnapshot());
    const omen = sim['players'].find(p => p.agentId === 'omen')!;
    expect(omen).toBeTruthy();
    omen.utilityCharges = { E: 1 };
    expect(sim['utilitySystem'].queueAbilityCast({
      caster: omen, slot: 'E', targetPos: { x: 450, y: 515 }, label: 'isolated-smoke',
      delaySec: 0.35, overrideDurationSec: 1.6,
    })).toBe(true);
    let max = 800;
    while (!recorder.getLatestRound() && max-- > 0) sim.step(0.05, snap => { recorder.observe(snap); });
    const clip = recorder.getLatestRound()!;
    expect(clip).toBeTruthy();
    const first = clip.frames.find(f => f.activeUtilities.some(u => u.label === 'isolated-smoke'))!;
    expect(first.roundElapsedSec).toBeGreaterThanOrEqual(0.35 - 1e-6);
    expect(first.roundElapsedSec).toBeLessThanOrEqual(0.35 + FIXED_DT + 1e-6);
    const at = (t: number) => sampleReplayClip(clip, t)?.activeUtilities.find(u => u.label === 'isolated-smoke');
    const mid = first.roundElapsedSec + 0.61;
    expect(at(first.roundElapsedSec - 0.006)).toBeUndefined();
    expect(at(2.12)).toBeUndefined();
    expect(at(mid)?.remainingSec).toBeCloseTo(0.99 - FIXED_DT, 5);
    expect(at(2.12)).toBeUndefined();
    expect(at(mid)?.remainingSec).toBeCloseTo(0.99 - FIXED_DT, 5);
    expect(at(0.2)).toBeUndefined();
    const smokeBand = replaySmokeWindows(clip.frames).find(w => mid > w.start && mid < w.end);
    expect(smokeBand?.start).toBeCloseTo(first.roundElapsedSec, 6);
    expect(smokeBand?.end).toBeCloseTo(first.roundElapsedSec + 1.6 - FIXED_DT, 6);
  });

  it('零结算停顿也在下一轮开买前收齐真实最后一帧', () => {
    const sim = fixture(0);
    const recorder = new HighlightRecorder();
    sim.skipBuyPhase();
    recorder.observe(sim.getSnapshot());
    for (let i = 0; i < 3000 && !recorder.getLatestRound(); i++) {
      sim.step(0.05, snapshot => { recorder.observe(snapshot); });
    }
    const clip = recorder.getLatestRound()!;
    expect(clip.roundNumber).toBe(1);
    expect(clip.frames.at(-1)?.phase).toBe('ROUND_END');
    const snapshot = sim.getSnapshot();
    expect(snapshot.round.roundNumber).toBe(2);
    expect(clip.allKills.map(k => k.event.id).sort())
      .toEqual(snapshot.killFeed.filter(k => k.roundNumber === 1).map(k => k.id).sort());
  });

  it('经济面板原生折叠，展示实数和未校准声明；走势按秒限量且回转不串线', () => {
    const snapshot = fixture().getSnapshot();
    const markup = renderToStaticMarkup(<BroadcastTrendPanel snapshot={snapshot} />);
    expect(markup).toContain('<details');
    expect(markup).not.toContain('<details open');
    expect(markup).toMatch(/余额.*购买/s);
    expect(markup).toContain('未校准，不决定胜负');
    let list: TrendPoint[] = [];
    for (let sec = 0; sec < 400; sec++) list = addTrendPoint(list, { sec, estimateA: 0.63 });
    expect(list).toHaveLength(160);
    expect(addTrendPoint(list, { sec: 399.2, estimateA: 0.67 })).toBe(list);
    expect(addTrendPoint(list, { sec: 0, estimateA: 0.5 })).toEqual([{ sec: 0, estimateA: 0.5 }]);
  });
});
