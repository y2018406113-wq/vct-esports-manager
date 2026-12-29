import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { APP_VERSION, ARCHIVE_COUNT, LATEST_CHANGELOG, loadChangelogArchive } from '../../data/changelog';
import archiveData from '../../data/changelogArchive.json';
import { ChangelogDialog, HistoryEntries, UpdateChangelog } from './UpdateChangelog';
import { CHANGELOG_SEEN_KEY, initialChangelogMode, nextChangelogMode } from './changelogState';

function fakeStorage(initial?: string) {
  const records = new Map([['career-local-sentinel', 'untouched']]);
  if (initial) records.set(CHANGELOG_SEEN_KEY, initial);
  return {
    records,
    getItem: vi.fn((key: string) => records.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => records.set(key, value)),
  };
}

describe('version announcement', () => {
  beforeEach(() => vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(archiveData)))));
  afterEach(() => vi.unstubAllGlobals());

  it('keeps a failed archive local, retries 404/offline, and shares its successful cache', async () => {
    vi.resetModules();
    const { loadChangelogArchive: load } = await import('../../data/changelog');
    const request = vi.fn()
      .mockResolvedValueOnce(new Response('not found', { status: 404 }))
      .mockRejectedValueOnce(new TypeError('offline'))
      .mockResolvedValueOnce(new Response(JSON.stringify(archiveData)));
    vi.stubGlobal('fetch', request);
    expect(request).not.toHaveBeenCalled();
    await expect(load()).rejects.toThrow('History unavailable');
    await expect(load()).rejects.toThrow('offline');
    const pending = load();
    expect(load()).toBe(pending);
    expect(await pending).toEqual(archiveData);
    expect(await load()).toHaveLength(ARCHIVE_COUNT);
    expect(request).toHaveBeenCalledTimes(3);
  });

  it('ends a stalled request and allows a new fetch', async () => {
    vi.resetModules();
    const { loadChangelogArchive: load } = await import('../../data/changelog');
    vi.useFakeTimers();
    try {
      const request = vi.fn()
        .mockImplementationOnce((_url: string, options: RequestInit) => new Promise((_resolve, reject) => {
          options.signal?.addEventListener('abort', () => reject(new Error('timeout')));
        }))
        .mockResolvedValueOnce(new Response(JSON.stringify(archiveData)));
      vi.stubGlobal('fetch', request);
      const rejected = expect(load()).rejects.toThrow('timeout');
      await vi.advanceTimersByTimeAsync(15000);
      await rejected;
      expect(await load()).toHaveLength(ARCHIVE_COUNT);
      expect(request).toHaveBeenCalledTimes(2);
    } finally { vi.useRealTimers(); }
  });

  it('opens automatically only after the first-visit disclaimer is dismissed', () => {
    vi.stubGlobal('window', { localStorage: fakeStorage() });
    expect(renderToStaticMarkup(<UpdateChangelog ready={false}/>)).not.toContain('<dialog');
    const next = renderToStaticMarkup(<UpdateChangelog ready/>);
    expect(next).toContain('《电竞经理》版本更新公告');
    expect(next).toContain('进入游戏');
    expect(next).not.toMatch(/<details[^>]*open/);
  });

  it('shows a newer version, then remembers exactly its version without touching the career', () => {
    const localStorage = fakeStorage('v2.3');
    vi.stubGlobal('window', { localStorage });
    expect(initialChangelogMode()).toBe('auto');
    expect(nextChangelogMode('auto', 'dismiss')).toBeNull();
    expect(localStorage.setItem.mock.calls).toEqual([[CHANGELOG_SEEN_KEY, APP_VERSION]]);
    expect(localStorage.records.get('career-local-sentinel')).toBe('untouched');
    expect(initialChangelogMode()).toBeNull();
    expect(initialChangelogMode('v999.0.0')).toBe('auto');
    expect(renderToStaticMarkup(<UpdateChangelog ready/>)).not.toContain('<dialog');
  });

  it('announces the v7.1.0 full upgrade to players who already viewed v7.0.0', () => {
    const localStorage = fakeStorage('v7.0.0');
    vi.stubGlobal('window', { localStorage });
    expect(initialChangelogMode()).toBe('auto');
    const html = renderToStaticMarkup(<UpdateChangelog ready/>);
    expect(html).toContain('v7.1.0');
    expect(html).toContain('V7.1 传奇典藏 · 幻彩永恒与炼狱试炼');
    for (const label of ['PRISMATIC','OVR 100','幻彩神殿','400 暗物质碎片','0.05%','炼狱试炼']) expect(html).toContain(label);
    expect(ARCHIVE_COUNT).toBe(54);
    for (const label of ['直播间与双端交互重塑', 'A · 稳健封锁 vs B · 主动换图', '回看转折', '推进到下一件要我决定的事', '更衣室出场约定', '赛季颁奖荣誉夜']) expect(JSON.stringify(archiveData[0])).toContain(label);
    expect(archiveData[0]?.version).toBe('v7.0.0');
    nextChangelogMode('auto', 'dismiss');
    expect(initialChangelogMode()).toBeNull();
  });

  it('opens and asynchronously loads the entire version history by hand even if the release was already seen', async () => {
    const localStorage = fakeStorage(APP_VERSION);
    vi.stubGlobal('window', { localStorage });
    const mode = nextChangelogMode(initialChangelogMode(), 'open');
    expect(mode).toBe('manual');
    const active = renderToStaticMarkup(<ChangelogDialog manual={mode === 'manual'} onDismiss={vi.fn()}/>);
    expect(active).toMatch(/<details[^>]*open/);
    expect(active).toContain('正在加载历史公告');
    expect(active).not.toContain('v2.3.1');
    const history=await loadChangelogArchive();
    const loaded=renderToStaticMarkup(<HistoryEntries history={history}/>);
    expect(history).toHaveLength(ARCHIVE_COUNT);
    for (const version of ['v2.3.1', 'v2.3', 'v2.2', 'v2.1', 'v2.0']) expect(loaded).toContain(version);
    expect(nextChangelogMode(mode, 'dismiss')).toBeNull();
    expect(localStorage.setItem).not.toHaveBeenCalled();
  });

  it('falls back to session storage when local storage rejects writes', () => {
    const localStorage = fakeStorage();
    const sessionStorage = fakeStorage();
    localStorage.setItem.mockImplementation(() => { throw new Error('Quota exceeded'); });
    vi.stubGlobal('window', { localStorage, sessionStorage });
    expect(nextChangelogMode(initialChangelogMode(), 'dismiss')).toBeNull();
    expect(sessionStorage.records.get(CHANGELOG_SEEN_KEY)).toBe(APP_VERSION);
    expect(initialChangelogMode()).toBeNull();
  });

  it('works in the current visit even when both browser stores are blocked', () => {
    vi.stubGlobal('window', {
      get localStorage() { throw new Error('Blocked preference'); },
      get sessionStorage() { throw new Error('Blocked session'); },
    });
    expect(initialChangelogMode()).toBe('auto');
    const mode = nextChangelogMode('auto', 'dismiss');
    expect(mode).toBeNull();
    expect(nextChangelogMode(mode, 'open')).toBe('manual');
  });

  it('keeps the app version at the top, historical entries complete, and each version unique', async () => {
    const archive=await loadChangelogArchive();
    expect(archive).toHaveLength(ARCHIVE_COUNT);
    const CHANGELOG=[LATEST_CHANGELOG,...archive];
    const versions = CHANGELOG.map(release => release.version);
    expect(versions[0]).toBe(APP_VERSION);
    expect(new Set(versions).size).toBe(versions.length);
    expect(versions).toEqual(expect.arrayContaining(['v2.3.1', 'v2.3', 'v2.2', 'v2.1', 'v2.0']));
    expect(CHANGELOG.find(release => release.version === 'v2.3.1')?.entries).toHaveLength(3);
  });
});
