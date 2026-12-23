import { afterEach, describe, expect, it, vi } from 'vitest';
import type { HoloFrame } from './projection';
import { createFramePump, PixelBudget, visualKey } from './framePacing';

const snapshot = (): HoloFrame => ({
  map: { id: 'haven' }, roundNumber: 3, roundPhase: 'LIVE_ROUND', roundElapsedSec: 4, paused: true,
  players: [{ playerId: 'p', handle: 'one', position: { x: 12, y: 22 }, hp: 85 }],
} as HoloFrame);

function fakeBrowser() {
  let id = 0;
  const pending = new Map<number, FrameRequestCallback>();
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    pending.set(id, callback);
    return id++; // zero is also a valid request id
  });
  vi.stubGlobal('cancelAnimationFrame', (key: number) => pending.delete(key));
  return { pending, tick() {
    const callbacks = [...pending.values()];
    pending.clear();
    callbacks.forEach(callback => callback(10));
  } };
}

afterEach(() => vi.unstubAllGlobals());

describe('2.5D 沙盘按需绘制', () => {
  it('忽略重复快照；相同时钟下仍能发现位置、视角、烟雾倒数和回放跳转', () => {
    const { pending, tick } = fakeBrowser();
    const draw = vi.fn(() => false);
    const pump = createFramePump(draw);
    pump.setVisible(true);
    pump.update(snapshot());
    tick();
    for (let i = 0; i < 240; i++) pump.update(snapshot());
    expect(pending.size).toBe(0);
    const f = snapshot();
    pump.update({ ...f, povPlayerId: 'p' });
    pump.update({ ...f, positionCuts: { p: 1 } });
    expect(pending.size).toBe(1);
    tick();
    expect(draw).toHaveBeenCalledTimes(2);
    const original = visualKey(f);
    expect(visualKey({ ...f, replayRevision: 2 })).not.toBe(original);
    const u = { id: 'cloud', remainingSec: 4.1 } as NonNullable<HoloFrame['activeUtilities']>[number];
    expect(visualKey({ ...f, activeUtilities: [u] }))
      .not.toBe(visualKey({ ...f, activeUtilities: [{ ...u, remainingSec: 4 }] }));
    f.players[0]!.position.x++;
    expect(visualKey(f)).not.toBe(original);
  });

  it('离屏撤销排队绘制，回屏只消费最新帧；镜头飞行结束即停，卸载后不复活', () => {
    const { pending, tick } = fakeBrowser();
    const draw = vi.fn((_now: number, _f: HoloFrame, _changed: boolean) => false).mockReturnValueOnce(true);
    const pump = createFramePump(draw);
    pump.setVisible(true);
    pump.update(snapshot());
    pump.setVisible(false);
    for (let i = 1; i <= 80; i++) pump.update({ ...snapshot(), roundElapsedSec: i });
    pump.wake();
    expect(pending.size).toBe(0);
    pump.setVisible(true);
    tick();
    expect(draw).toHaveBeenLastCalledWith(10, expect.objectContaining({ roundElapsedSec: 80 }), true);
    expect(pending.size).toBe(1);
    tick();
    expect(draw).toHaveBeenLastCalledWith(10, expect.anything(), false);
    expect(pending.size).toBe(0);
    pump.wake();
    expect(pending.size).toBe(1);
    pump.dispose();
    pump.update(snapshot());
    pump.setVisible(true);
    pump.wake();
    expect(pending.size).toBe(0);
  });

  it('短尖峰和半速播放不降档，持续慢帧分五级降至 1，平稳四秒才缓慢回升', () => {
    const budget = new PixelBudget();
    for (let i = 0; i < 25; i++) {
      budget.sample(48);
      budget.sample(16);
      budget.sample(34, .5);
    }
    expect(budget.ratio(2)).toBe(1.5);
    for (const target of [1.4, 1.3, 1.2, 1.1, 1, 1]) {
      for (let i = 0; i < 16; i++) budget.sample(45);
      expect(budget.ratio(2)).toBeCloseTo(target);
    }
    for (let i = 0; i < 249; i++) budget.sample(16);
    expect(budget.ratio(2)).toBe(1);
    budget.sample(16);
    expect(budget.ratio(2)).toBeCloseTo(1.1);
    expect(budget.ratio(.9)).toBe(.9);
  });

  it('caps mobile pixels, ignores isolated stalls, sheds shadows on sustained sub-20fps, then recovers slowly',()=>{
    const b=new PixelBudget();
    expect(b.ratio(3,true)).toBe(1);
    expect(b.ratio(3,false)).toBeLessThanOrEqual(1.5);
    b.sample(450);
    for(let i=0;i<20;i++)b.sample(16);
    expect(b.quality).toBe(0);
    for(let i=0;i<18;i++)b.sample(60,.5);
    expect(b.quality).toBe(0);
    for(let i=0;i<17;i++)b.sample(60);
    expect(b.quality).toBe(1);
    expect(b.ratio(3,true)).toBe(1);
    for(let i=0;i<17;i++)b.sample(60);
    expect(b.quality).toBe(2);
    expect(b.ratio(3,true)).toBe(1);
    for(let i=0;i<250;i++)b.sample(16);
    expect(b.quality).toBe(2);
    for(let i=0;i<250;i++)b.sample(16);
    expect(b.quality).toBe(1);
    // Pauses and a healthy 30Hz snapshot stream cannot strand an old low tier.
    b.resetSampling();
    for(let i=0;i<250;i++)b.sample(33);
    expect(b.quality).toBe(0);
    for(let i=0;i<600;i++)b.sample(33);
    expect(b.ratio(3,false)).toBe(1.5);
    for(let i=0;i<40;i++)b.sample(60);
    expect(b.quality).toBe(2);
    b.reset();
    expect(b.quality).toBe(0);
    expect(b.ratio(3,false)).toBe(1.5);
  });
});
