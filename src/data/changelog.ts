import archiveUrl from './changelogArchive.json?url';

export const APP_VERSION = 'v7.1.0';

export interface ChangelogRelease {
  version: string;
  title: string;
  note?: string;
  entries: readonly { title: string; description: string }[];
}

// Update APP_VERSION and LATEST_CHANGELOG on release; move the old latest to
// changelogArchive.json, updating ARCHIVE_COUNT. History must stay lazy.
export const LATEST_CHANGELOG: ChangelogRelease = {version:APP_VERSION,title:'V7.1 传奇典藏 · 幻彩永恒与炼狱试炼',note:'2026-12-29',entries:[
    {title:'幻彩永恒 · PRISMATIC｜OVR 100',description:'四赛区、四位置首发彩卡·ZmjjKK、彩卡·Chronicle、彩卡·TenZ、彩卡·Meteor。纯几何全息棱镜流光，Walkout 4.0 全屏三光束裂变与专属音效。自带永恒光环，仅暗物质豪华包 0.08% 直出，或达成四项条件后在幻彩神殿铸造。荣耀绑定，不可交易，好友对决禁用。'},
    {title:'暗物质黑卡扩充至 12 张',description:'新增黑卡·TenZ、黑卡·t3xture、黑卡·Leo、黑卡·Meteor、黑卡·Smoggy、黑卡·Munchkin，补齐太平洋赛区与顶级指挥，四赛区各 3 张。定向兑换上调至 400 暗物质碎片。五连精选礼盒每包黑卡 0.05%，系统货架每日最多手动刷新 5 次。'},
    {title:'掠夺选秀与终局挑战',description:'选秀带 13 币、1 次重摇入场，每次付费 3,000 VC，每日限 3 次。五轮对手从 84 升至 98，末两轮 BO3，封王取消暗物质包，2 败清零本次碎片与 VC。世界传奇全明星决赛双方本职命中均加 5%，再挑战传奇战役第 7 章「炼狱试炼」4 关 BO5，赢取永恒星辉铸造彩卡。'},
  ]};

export const ARCHIVE_COUNT = 54;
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
