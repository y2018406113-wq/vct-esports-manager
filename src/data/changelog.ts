export const APP_VERSION = 'v2.8.0';

export interface ChangelogRelease {
  version: string;
  title: string;
  note?: string;
  entries: readonly { title: string; description: string }[];
}

// Newest first. Add a release here and update APP_VERSION when publishing it.
export const CHANGELOG: readonly ChangelogRelease[] = [
  {
    version: 'v2.8.0',
    title: '真实转会窗、选手审计与实战调整',
    note: '旧存档可继续使用，已保存的对局和战报保留。',
    entries: [
      { title: '真实转会窗与名单锁', description: '仅在开放窗口办理转会和名单变更；支持纯现金卖人、多名选手换一人，卖人后不会自动买人补位。' },
      { title: '复核 245 名选手，181 人年龄显著修正', description: '有公开依据的年龄中，181 人与旧模拟年龄相差至少两岁。经典 2026 档的 Zeus 为 18 岁决斗位，可选霓虹；自动 BP 与实战共用职责覆盖，修复漏选烟位。' },
      { title: '自创选手六维与个人攻防进入实战', description: '自创选手可单独调进攻和防守，六维属性与攻防调整随存档保留，在实战中生效。' },
      { title: '保下的冥驹优先交给队内狙击手', description: '保住的冥驹可交给符合条件的主狙，不重复扣钱。每队常规限购一把，只有两名顶级主狙时才可配置两把，不会没收已有的枪。' },
    ],
  },
  {
    version: 'v2.7.0',
    title: '战术引擎 Phase 3 · 王朝养成',
    note: '旧存档可继续使用，已保存的对局和战报保留。',
    entries: [
      { title: '多路夹击、技能避险与选手视角', description: 'Split/Exec 按实际路线同步到口，烟闪掩护两路进点。选手会主动避开手雷、震击箭和火区；2.5D 沙盘可低机位跟随选手，阵亡后切到存活队友。' },
      { title: '跨赛季成长、衰退与退役', description: '年轻选手、青训和自创选手会随训练与比赛成长；老将枪法逐年下滑，意识和指挥仍有价值，也会随年龄自然退役。' },
      { title: '安卓战术地图操作更流畅', description: '优化触屏布置路线、拖动、缩放和放置道具标记；被弹窗盖住的地图不再持续绘制。' },
    ],
  },
  {
    version: 'v2.6.0',
    title: '俱乐部更新：阵容、转会、自创与地图训练',
    note: '本次更新聚焦俱乐部管理。旧存档可继续使用，已开始的比赛和已完成的战报保留。',
    entries: [
      { title: '校准 240 名首发，补回 Less', description: '逐一复核 48 队首发的主位置和英雄池。经典档补回 KRÜ 的 Less，可从替补换入首发。' },
      { title: '全联盟转会与 AI 互换', description: '其余 47 队的 235 名首发均可发起报价，支持跨赛区谈判和球员互换；AI 球队也会主动交易。签约仍需符合外援与阵容规则。' },
      { title: '已登记的自创选手可编辑', description: '从自创选手列表或名单快捷入口编辑现有选手，同一选手、合同和已完成战报不会被重建。' },
      { title: '点名练图，正式赛积累熟练度', description: '每次可指定 1–2 张地图，每图消耗 1 点训练额度并增加 1 点熟练度；正式赛该图胜加 0.2、负加 0.1，熟练度最高 100。' },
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
