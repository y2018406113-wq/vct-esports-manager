import archiveUrl from './changelogArchive.json?url';

export const APP_VERSION = 'v5.3.2';

export interface ChangelogRelease {
  version: string;
  title: string;
  note?: string;
  entries: readonly { title: string; description: string }[];
}

// Update APP_VERSION and LATEST_CHANGELOG on release; move the old latest to
// changelogArchive.json, updating ARCHIVE_COUNT. History must stay lazy.
export const LATEST_CHANGELOG: ChangelogRelease = {version:'v5.3.2',title:'职业下包与开局站位升级',entries:[
    {title:'安全下包优先',description:'清空包点后带包人优先下包，队友掩护回防口；残秒立即就近安装，遵守4秒下包时限。'},
    {title:'13图开局站位',description:'校准双方屏障与合法站位区，买枪期或战术暂停可用2D/2.5D拖拽摆位、快捷阵型及半场默认。自动暂停默认关闭，不打断观战。'},
    {title:'观战与生涯体验',description:'简洁/完整观战切换、自动模拟/秒结算、新手引导、合约跳转、球探扣费确认及财务流水；300+ ACS才触发爆发新闻。'},
    {title:'2027档案与玩家社区',description:'修正5CM及12名CN选手档案和编辑持久化，更新玩家微信群二维码与域名迁档引导。'},
  ]};

export const ARCHIVE_COUNT = 44;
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
