import archiveUrl from './changelogArchive.json?url';

export const APP_VERSION = 'v5.4.1';

export interface ChangelogRelease {
  version: string;
  title: string;
  note?: string;
  entries: readonly { title: string; description: string }[];
}

// Update APP_VERSION and LATEST_CHANGELOG on release; move the old latest to
// changelogArchive.json, updating ARCHIVE_COUNT. History must stay lazy.
export const LATEST_CHANGELOG: ChangelogRelease = {version:APP_VERSION,title:'传奇典藏第一弹更新',entries:[
    {title:'卡包「查看卡池」预览',description:'开包前可直接浏览各卡包可出卡池、分档概率与已收集进度，保底与返还一目了然。'},
    {title:'四大国际赛真 BO5 总决赛',description:'东京大师赛、洛杉矶冠军赛、首尔冠军赛与传奇全明星决赛升级为五图三胜 BO5，并支持图间调整。'},
    {title:'基础卡池扩容至 96 张',description:'新增 36 位全新选手面孔，同步扩展基础收藏与纪念门槛，旧档资产自动无损承接。'},
    {title:'S 级红卡特权与顶级 IGL 标识',description:'S 级红卡专属高阶特权与顶级指挥（IGL）直观徽章全面透出，排兵布阵更清晰。'},
  ]};

export const ARCHIVE_COUNT = 46;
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
