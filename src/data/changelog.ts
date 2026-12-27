import archiveUrl from './changelogArchive.json?url';

export const APP_VERSION = 'v5.6.0';

export interface ChangelogRelease {
  version: string;
  title: string;
  note?: string;
  entries: readonly { title: string; description: string }[];
}

// Update APP_VERSION and LATEST_CHANGELOG on release; move the old latest to
// changelogArchive.json, updating ARCHIVE_COUNT. History must stay lazy.
export const LATEST_CHANGELOG: ChangelogRelease = {version:APP_VERSION,title:'《传奇典藏》V5.6 品质跃迁与拍卖行 2.0',note:'2026-12-27',entries:[
    {title:'原创战术卡面焕新',description:'决斗翼刃、先锋脉冲眼、控场星环、哨卫棱镜，四种位置纹章搭配四大赛区图腾。全套原创矢量卡面区分六档品质，暗物质卡独享星云流光。'},
    {title:'全服拍卖行 2.0',description:'搜选手名，按品质、赛区、位置筛选，或只看图鉴还缺的卡。支持按价格、总评、上架时间排序，新增捡漏与溢价标记。全服和本地寄售有 VC 待领时，转会市场都会亮红点。'},
    {title:'每日三项、每周三项传奇任务',description:'在卡包仓库查看任务。打比赛、拆包、训练特训和市场交易都能推进进度，红点亮起即可一键领取已完成的奖励。'},
    {title:'八项体验修复',description:'修复页面切换时的 Hook 顺序异常、战役与杯赛重叠、战役结算阵容版本逐位校验不严、无关操作刷新首批货架、镜像站误发市场请求、连点重复交易、小屏徽章遮挡和本地寄售漏提醒。'},
  ]};

export const ARCHIVE_COUNT = 48;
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
