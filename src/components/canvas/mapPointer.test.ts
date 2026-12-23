import { expect, it, vi } from 'vitest';
import { mapPreview, surfacePoint, tacticalCanvasSize, tacticalDpr } from './mapPointer';

it('手机 Canvas 限制 DPR 而不降低桌面原生分辨率，排除非法尺寸', () => {
  expect(tacticalDpr(3, true)).toBe(2);
  expect(tacticalDpr(1.75, true)).toBe(1.75);
  expect(tacticalDpr(3, false)).toBe(3);
  for (const dpr of [0, NaN, Infinity, -2]) expect(tacticalDpr(dpr, true)).toBe(1);
});

it('触点扣除屏幕偏移后准确投影，坏坐标和拖出画板不写入战术', () => {
  const rect = { left: 100, top: 200, width: 320, height: 320 };
  expect(surfacePoint(rect, 260, 280, 1000)).toEqual({ x: 500, y: 250 });
  expect(surfacePoint({ ...rect, width: 0 }, 260, 280, 1000)).toBeNull();
  expect(surfacePoint(rect, Infinity, 280, 1000)).toBeNull();
  expect(surfacePoint(rect, 90, 280, 1000)).toBeNull();
});

it('高频手势每帧只发布最新点，抽稀 2 CSS px，取消后无待执行帧', () => {
  const publish = vi.fn();
  const frames = new Map<number, FrameRequestCallback>();
  let id = 0;
  const p = mapPreview(publish, cb => { frames.set(id, cb); return id++; }, key => { frames.delete(key); });
  const flush = () => { for (const [key, fn] of frames) { frames.delete(key); fn(0); } };
  for (let x = 0; x < 120; x++) p.queue(x, 2);
  expect(frames.size).toBe(1);
  flush();
  expect(publish.mock.calls).toEqual([[119, 2]]);
  p.queue(120, 2); flush();
  expect(publish).toHaveBeenCalledTimes(1);
  p.queue(121, 2); p.queue(Infinity, 0); flush();
  expect(publish).toHaveBeenLastCalledWith(121, 2);
  p.queue(127, 2); p.stop(); flush();
  expect(publish).toHaveBeenCalledTimes(2);
});

it('never allocates from hidden or invalid layout and caps a high-DPR WebView surface',()=>{
  expect(tacticalCanvasSize(0,390,3,true)).toBeUndefined();
  expect(tacticalCanvasSize(390,NaN,3,true)).toBeUndefined();
  expect(tacticalCanvasSize(364,364,3,true)).toEqual({width:364,height:364,dpr:3});
  expect(tacticalCanvasSize(364.4,363.6,2,true)).toEqual({width:364,height:364,dpr:2});
  expect(tacticalCanvasSize(600,600,2,false)).toEqual({width:600,height:600,dpr:2});
  const wide=tacticalCanvasSize(4000,3000,3,false)!;
  expect(wide.width*wide.dpr).toBeLessThanOrEqual(2048);
  expect(wide.width*wide.height*wide.dpr*wide.dpr).toBeLessThanOrEqual(2_400_000.000001);
});
