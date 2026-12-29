import archiveUrl from './changelogArchive.json?url';

export const APP_VERSION = 'v7.0.0';

export interface ChangelogRelease {
  version: string;
  title: string;
  note?: string;
  entries: readonly { title: string; description: string }[];
}

// Update APP_VERSION and LATEST_CHANGELOG on release; move the old latest to
// changelogArchive.json, updating ARCHIVE_COUNT. History must stay lazy.
export const LATEST_CHANGELOG: ChangelogRelease = {version:APP_VERSION,title:'V7.0 直播间重塑、双路线 BP 与长线生涯跃迁',note:'2026-12-29',entries:[
    {title:'直播间与双端交互重塑',description:'桌面与手机首屏完整展示大尺寸方形球场不裁切，地图下常驻 5 人 + 攻防快捷执教条（点微操不滚走球场），首屏体积瘦身超 28 KB。新增进化预览实名二次确认、「续算本图·留统计 / 0:0 重算」防误触、开屏直达主生涯、2027 单入口训练、手机固定底栏与可切列榜单、46px 财务轻条及 2026 年奖同年直达。'},
    {title:'双路线 BP、导播高光与 3 回合复盘',description:'BP 升级为「A · 稳健封锁 vs B · 主动换图」双路线纯副本推演；2D/2.5D 强化首杀金线、爆头冲击波、补枪连锁、多杀合牌、残局降噪与非打断式 0.5×「回看转折」；赛后复盘完整对照暂停前 3 局 vs 执行 N/3 回合，支持一键保存套路或标为下周约练重点。'},
    {title:'长线生涯玩法全面升级',description:'常规赛按钮减负并新增「推进到下一件要我决定的事」智能停点拦截；上线更衣室出场约定（承诺 3 场首发 / 维持主力 / 二队过渡 / 秘书托管）、真实交锋驱动的宿敌剧本与 4 种命运头条，以及可随时跳过的「赛季颁奖荣誉夜」。'},
  ]};

export const ARCHIVE_COUNT = 53;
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
