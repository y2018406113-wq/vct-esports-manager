import { afterEach, expect, it, vi } from 'vitest';
import { isChunkFailure, needsSafeCanvas, preferSafeCanvas } from './MatchErrorBoundary';
import { useCareerStore } from '../../store/useCareerStore';

afterEach(() => vi.unstubAllGlobals());

it('存储属性本身被禁用时仍能进热身赛，并在内存中保持安全视图', () => {
  const denied = () => { throw new DOMException('blocked', 'SecurityError'); };
  for (const key of ['localStorage','sessionStorage']) {
    vi.stubGlobal(key, undefined);
    Object.defineProperty(globalThis, key, { configurable:true, get:denied });
  }
  expect(() => useCareerStore.getState().hydrateStandalonePlaybooks()).not.toThrow();
  preferSafeCanvas();
  expect(needsSafeCanvas()).toBe(true);
});

it('旧分块加载失败提示刷新，业务异常仍保留比赛恢复入口', () => {
  expect(isChunkFailure('Failed to fetch dynamically imported module: /assets/session-old.js')).toBe(true);
  expect(isChunkFailure('Importing a module script failed.')).toBe(true);
  expect(isChunkFailure('ChunkLoadError')).toBe(true);
  expect(isChunkFailure('比赛计时器损坏')).toBe(false);
});
