import archiveUrl from './changelogArchive.json?url';

export const APP_VERSION = 'v5.5.0';

export interface ChangelogRelease {
  version: string;
  title: string;
  note?: string;
  entries: readonly { title: string; description: string }[];
}

// Update APP_VERSION and LATEST_CHANGELOG on release; move the old latest to
// changelogArchive.json, updating ARCHIVE_COUNT. History must stay lazy.
export const LATEST_CHANGELOG: ChangelogRelease = {version:APP_VERSION,title:'《传奇典藏》暗物质季大版本',entries:[
    {title:'VC 经济与 14 档卡包商店',description:'新增电竞币（VC）、赛区/决斗/指挥/暗物质豪华包与五连礼盒，支持重复卡一键快卖与未拆卡包卖包换 VC。'},
    {title:'全服玩家真人拍卖行',description:'主站支持真人挂牌与秒拍，内置价格走廊防砸盘、10% 交易税与并发防重拍；镜像站自动切本地动态行情。'},
    {title:'6 张暗物质黑卡与阵容解禁',description:'新增 6 张 99/98 黑金暗物质卡、Walkout 3.0 与碎片兑换；单人杯赛/战役放开黑卡与巅峰人数限制（同名互斥，好友对决仍禁用）。'},
    {title:'6 章 24 关「VCT 传奇战役」',description:'重走经典 VCT 历程，含第 6 章暗物质试炼与 5 黑卡暗物质全明星 BO5 终极对决。'},
    {title:'俱乐部 7 图地图熟练度',description:'实战与复盘特训双轨提升（80→92）带来真实赛场增益，好友实时对决对称锁定 80。'},
  ]};

export const ARCHIVE_COUNT = 47;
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
