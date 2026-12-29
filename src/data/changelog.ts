import archiveUrl from './changelogArchive.json?url';

export const APP_VERSION = 'v6.0.0';

export interface ChangelogRelease {
  version: string;
  title: string;
  note?: string;
  entries: readonly { title: string; description: string }[];
}

// Update APP_VERSION and LATEST_CHANGELOG on release; move the old latest to
// changelogArchive.json, updating ARCHIVE_COUNT. History must stay lazy.
export const LATEST_CHANGELOG: ChangelogRelease = {version:APP_VERSION,title:'60Hz 职业战术与临场执教',note:'2026-12-29',entries:[
    {title:'局内 AI 重构',description:'回防先集结、再烟闪、同步清点。进攻四拍联动，哨卫预警绕后。非关键局 1v4、2v5 懂得保贵枪。丰富战术选择与 Eco 近点伏击，校准七图攻防与同帧公平性。'},
    {title:'教练台与暂停',description:'修复单人微操影响全队、爆弹零秒空烟、开局 Rush 冻结和假打无人诱骗。可选「持续 3 回合 · 换边结束」，防守能重防、前顶。暂停诊断近 5 回合失分热点，5 张卡按攻防改变行为。画板用 Sync 分段同步。'},
    {title:'看懂战局',description:'2D / 2.5D 标出假打脉冲、转点路线、道具节拍连线和回防集结圈，配有战术微标签。左轨看战术进度，右轨看击杀。赛后执教徽章回顾指令影响。'},
  ]};

export const ARCHIVE_COUNT = 52;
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
