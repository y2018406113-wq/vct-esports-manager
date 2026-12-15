export const APP_VERSION = 'v2.6.0';

export interface ChangelogRelease {
  version: string;
  title: string;
  note?: string;
  entries: readonly { title: string; description: string }[];
}

// Newest first. Add a release here and update APP_VERSION when publishing it.
export const CHANGELOG: readonly ChangelogRelease[] = [
  {
    version: 'v2.6.0',
    title: '协同夹击、区域避险与选手跟随',
    note: '本次更新继续打磨临场战术和直播观赛。旧存档可继续使用。',
    entries: [
      { title: '多路线夹击', description: '主路和侧路各自集结；按路程安排错峰起步，先用烟闪创造机会，再协同进入包点。' },
      { title: '区域技能伤害与避险', description: '手雷、震击箭和火区按技能处理爆发或持续伤害。选手会根据预警主动避开危险区域、分散站位。' },
      { title: '2.5D 选手跟随视角', description: '从沙盘切到低机位跟随指定选手，阵亡后可接到存活队友。切换观赛视角不会改变比赛进程。' },
    ],
  },
  {
    version: 'v2.5.0',
    title: '比赛可复现、武器分工与临场协同',
    note: '本次更新继续打磨比赛引擎。旧存档可继续使用。',
    entries: [
      { title: '可复现的对局与续档', description: '相同种子、阵容和操作能复现比分、击杀与十人 ACS；新存档会保存比赛随机进度，旧存档仍可续局。' },
      { title: '20 把武器各有打法', description: '不同武器在射程、移速、站定首发和遮挡下各有取舍，架点会参考手里的枪；消音武器只保留音效和伤害，不再画出曳光。' },
      { title: '指挥控图、补枪与背闪', description: '进攻开局按指挥分路控图，有有效信息才就近补枪；闪光会按朝向和选手反应区分全白与背闪减免。' },
    ],
  },
  {
    version: 'v2.4.0',
    title: '比赛引擎与经理体验',
    note: '本次更新调整烟雾对枪、包后博弈、直播间和谈判流程。旧存档可继续使用。',
    entries: [
      { title: '烟雾视野与听声盲扫', description: '同一团烟内只在近距离互见；出烟时提前架枪更有利。听见烟中动静可尝试盲扫，消音枪穿烟不再暴露枪线。' },
      { title: '包后拆除与残局回放', description: '拆包可以中断和接手，半拆进度会保留，真假点拆使用同样的声音。实况和回放都可查看拆除进度。' },
      { title: '转会谈判与自创提示', description: '关掉合同窗口只会暂存进度，之后可继续或主动放弃。自创选手资料有误时会指出具体字段。' },
      { title: '直播间渲染与图外播报', description: '击杀播报移到地图外，可展开或收起。暂停、切后台及回放时不再让实况沙盘持续刷新。' },
    ],
  },
  {
    version: 'v2.3.1',
    title: '赛场修正',
    note: '本次修正买枪、直播间和赛制。旧存档可继续使用。',
    entries: [
      { title: '队友代买与冥驹回收', description: '买枪期可由队友代买武器；合理保枪并回收地上的冥驹，下回合可继续使用。' },
      { title: '手机播报与双败 BO5 双禁图', description: '手机击杀播报不再遮挡地图。双败总决赛由胜者组先禁两图，双方轮选四图，剩余地图用于决胜。' },
      { title: '冠军赛晋级规则', description: '每赛区第二赛段季后赛前三直接晋级，最后一席按其余队伍的全年冠军积分分配。' },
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
