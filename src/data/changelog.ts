import archiveUrl from './changelogArchive.json?url';

export const APP_VERSION = 'v5.7.0';

export interface ChangelogRelease {
  version: string;
  title: string;
  note?: string;
  entries: readonly { title: string; description: string }[];
}

// Update APP_VERSION and LATEST_CHANGELOG on release; move the old latest to
// changelogArchive.json, updating ARCHIVE_COUNT. History must stay lazy.
export const LATEST_CHANGELOG: ChangelogRelease = {version:APP_VERSION,title:'《传奇典藏》V5.7 独创玩法大版本',note:'2026-12-27',entries:[
    {title:'VCT 掠夺选秀 · 搜打撤豪赌 2.0',description:'每天送 1 张免费门票。用 15 枚选秀币组队，有 2 次重摇机会，选人时实时查看羁绊。王牌闪耀轮可试玩 99 暗物质黑卡或 98 巅峰卡。'},
    {title:'赢下对手，挖走王牌',description:'赛前侦察对手五人阵容，从三份赏金契约中选一份。击败强队，可从对方五人中掠夺 1 名王牌。3 胜、4 胜时，见好就收安全撤离，还是押宝冲锋？'},
    {title:'5 胜封王',description:'带走 6,500 VC、20 暗物质碎片和永久选秀王冠，再从暗物质限定包与 S 级巅峰精选包中任选一包。'},
    {title:'传奇进化实验室（EVO Lab）',description:'免费绑定 R / SR / SSR 本命卡，完成 3 阶段真实赛场里程碑，最高分别升至 91 / 94 / 96。永久点亮 EVO 霓虹棱镜进化镀层与赛场特质。好友实时对决仍只使用基础属性。'},
    {title:'俱乐部化学反应 2.0',description:'12 套战术羁绊一目了然。去图鉴的荣誉陈列室看看你的收藏，还能在本地离线生成并下载 1200×675 的俱乐部战绩名片 PNG。'},
  ]};

export const ARCHIVE_COUNT = 51;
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
