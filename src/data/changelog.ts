export const APP_VERSION = 'v2.3.1';

export interface ChangelogRelease {
  version: string;
  title: string;
  note?: string;
  entries: readonly { title: string; description: string }[];
}

// Newest first. Add a release here and update APP_VERSION when publishing it.
export const CHANGELOG: readonly ChangelogRelease[] = [
  {
    version: 'v2.3.1',
    title: '赛场修正',
    note: '本公告为 v2.3.1 集成预告，以下修复随该版本合入后生效。',
    entries: [
      { title: '队友代买与冥驹回收', description: '买枪期可由队友代买武器；合理保枪并回收地上的冥驹，下回合可继续使用。' },
      { title: '手机播报与双败 BO5 双禁图', description: '手机击杀播报不再遮挡地图。双败总决赛由胜者组先禁两图，双方轮选四图，剩余地图用于决胜。' },
      { title: '冠军赛晋级与烟内近距交火', description: '每赛区 Stage 2 季后赛前三直接晋级，最后一席按其余队伍的全年冠军积分分配。同烟贴脸且不隔墙时可以交火，远距视线仍受烟雾阻挡。' },
    ],
  },
  {
    version: 'v2.3',
    title: '经理中心',
    entries: [
      { title: '俱乐部与选手双阶段谈判', description: '新增转会市场与 AI 挖角，支持选手互换、免签与短约租借。' },
      { title: '阵容培养', description: '开设青训营、自创选手，并可固定首发指挥，让临场战术沿用同一位 IGL。' },
    ],
  },
  {
    version: 'v2.2',
    title: '武器与数据中心',
    entries: [
      { title: '20 把武器', description: '补齐武器库与教练手动配装。' },
      { title: 'ACS、战报与赛季数据', description: 'MVP 按 ACS 结算；完赛战报可随时回看，选手排行榜随赛季更新。' },
    ],
  },
  {
    version: 'v2.1',
    title: '全息沙盘 Pro',
    entries: [
      { title: '八图一键切换', description: '直播间可在 2D 与 2.5D 全息沙盘间切换，查看各包点机位；无 WebGL 则保留 2D。' },
    ],
  },
  {
    version: 'v2.0',
    title: '演播厅与战术白板',
    entries: [
      { title: '直播与回放', description: '新增枪线、技能特效与实时击杀播报，单回合回放支持自由拖动和变速。' },
      { title: '画战术，进局执行', description: '可规划开局路线、放置烟闪标记并保存成套路，选手在对局中执行。' },
    ],
  },
];
