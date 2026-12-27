import archiveUrl from './changelogArchive.json?url';

export const APP_VERSION = 'v5.4.0';

export interface ChangelogRelease {
  version: string;
  title: string;
  note?: string;
  entries: readonly { title: string; description: string }[];
}

// Update APP_VERSION and LATEST_CHANGELOG on release; move the old latest to
// changelogArchive.json, updating ARCHIVE_COUNT. History must stay lazy.
export const LATEST_CHANGELOG: ChangelogRelease = {version:APP_VERSION,title:'大版本更新：全新模式「VCT 传奇典藏」公测上线！',entries:[
    {title:'拆开首赠 5 包',description:'从大厅进入传奇典藏，看 Walkout 登场，选出 5 名不同选手，向五档杯赛发起挑战。'},
    {title:'把首发练成王牌',description:'打杯赛积累经验，选择突破或协防专精。98 至尊巅峰可从金包、精选包直接开出，也能用满级专精母卡融合。'},
    {title:'留下代表战',description:'翻转卡牌查看「我的王牌」，一键试阵迎战主题挑战，用多余卡完成传奇 SBC。'},
    {title:'约好友上主站对决',description:'全图 2.5D 实时转播，VCT 战术暂停暗选交锋。仅用基础卡，禁用培养加成和巅峰卡。'},
  ]};

export const ARCHIVE_COUNT = 45;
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
