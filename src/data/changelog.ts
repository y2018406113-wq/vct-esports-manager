import archiveUrl from './changelogArchive.json?url';

export const APP_VERSION = 'v5.6.2';

export interface ChangelogRelease {
  version: string;
  title: string;
  note?: string;
  entries: readonly { title: string; description: string }[];
}

// Update APP_VERSION and LATEST_CHANGELOG on release; move the old latest to
// changelogArchive.json, updating ARCHIVE_COUNT. History must stay lazy.
export const LATEST_CHANGELOG: ChangelogRelease = {version:APP_VERSION,title:'《传奇典藏》暗物质黑卡稀缺度重校',note:'2026-12-27',entries:[
    {title:'系统货架',description:'暗物质黑卡刷出率降至 0.8%，每批最多 1 张，直购价上调至 88,000–128,000 VC。手动刷新每次 300 VC。'},
    {title:'暗物质卡包',description:'限定包 8,800 VC，黑卡概率 0.35%。豪华包 18,800 VC，黑卡概率 0.85%。卖包回收价同步调整，防止套利。'},
    {title:'定向兑换',description:'持有对应选手基础版后，消耗 250 碎片可兑换暗物质黑卡。比赛期间仍可兑换，旧战报不会误锁。'},
  ]};

export const ARCHIVE_COUNT = 50;
let archiveLoad: Promise<readonly ChangelogRelease[]> | undefined;

// Fetch a versioned data asset, not a module: a failed history request must
// never invoke Vite's global stale-chunk recovery and reload the current career.
export function loadChangelogArchive(): Promise<readonly ChangelogRelease[]> {
  if (!archiveLoad) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    archiveLoad = fetch(archiveUrl, { signal: controller.signal, cache: 'no-cache' })
      .then(response => {
        if (!response.ok) throw new Error('History unavailable');
        return response.json();
      })
      .then((items: unknown) => {
        if (!Array.isArray(items) || items.length !== ARCHIVE_COUNT || !items.every(item =>
          item && typeof item.version === 'string' && typeof item.title === 'string' &&
          Array.isArray(item.entries) && item.entries.every((entry: unknown) =>
            !!entry && typeof (entry as { title?: unknown }).title === 'string' &&
            typeof (entry as { description?: unknown }).description === 'string'))) {
          throw new Error('Invalid history');
        }
        return items as ChangelogRelease[];
      })
      .catch(error => {
        archiveLoad = undefined;
        throw error;
      })
      .finally(() => clearTimeout(timer));
  }
  return archiveLoad;
}
