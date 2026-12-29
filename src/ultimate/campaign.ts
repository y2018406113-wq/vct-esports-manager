import { evoWin } from './development'
import { activeCampaign } from './campaignState'
import { advance } from './missions'
import type { ActiveMapId, MapId, MatchPreparation, SerializedLiveMatchState } from '../types'
import type { SimulationSnapshot } from '../engine/SimulationLoop'
import { buildUltimateTeamMatchPayload, type Club } from './club'
import { isValidLineup, restoreTrialSquad } from './challenges'
import {
  DUPLICATE_BOOST_CAP,
  DUPLICATE_BOOST_STEP,
  edition,
  isSupreme,
  MAX_XP,
  type Training,
} from './development'
import { recordSeriesLegacy } from './legacy'
import { applyMapMasteryFromMatch, clubMapMastery, type ClubMapMastery } from './mapMastery'
import { settleMarketAfterMatch } from './market'
import { cards, type Pack } from './pool'
import { buildSide } from './roster'

export interface CampaignRule {
  label: string
  maxAvg?: number
  minCn?: number
  minS?: number
  minRegions?: number
}

export interface CampaignStage {
  id: string
  chapter: number
  indexInChapter: number
  order: number
  title: string
  subtitle: string
  enemyName: string
  enemyIds: readonly string[]
  enemyOvr: number
  bestOf: 1 | 3 | 5
  mapMastery: number
  focusMaps: readonly MapId[]
  rule?: CampaignRule
  firstClear: {
    coins: number
    darkShards: number
    prismaticShards?: number
    pack?: Pack
  }
  replayCoins: number
  replayXp: number
  replayStarlight?: number
}

export interface CampaignChapter {
  chapter: number
  title: string
  era: string
  summary: string
}

export const CAMPAIGN_CHAPTERS: readonly CampaignChapter[] = [
  { chapter: 1, title: '2023 东京大师赛之路', era: 'MASTERS TOKYO 2023', summary: '从太平洋新锐一路杀到双冠 FNC，重温 2023 东京大师赛巅峰对决。' },
  { chapter: 2, title: '2023 洛杉矶恶魔降临', era: 'CHAMPIONS LA 2023', summary: '穿越美洲与欧洲铁血防线，正面迎战 23 EG 冠军银河。' },
  { chapter: 3, title: '2024 马德里 & 上海风云', era: 'MADRID & SHANGHAI 2024', summary: 'SEN 复辟、TH 青春风暴、G2 钢铁纪律与 GEN 太平洋登顶。' },
  { chapter: 4, title: '2024 首尔 CN 登顶', era: 'CHAMPIONS SEOUL 2024', summary: '见证 CN 赛区历史性夺冠之路，总决赛真 BO5 对决 24 EDG！' },
  { chapter: 5, title: '2025 曼谷 & 多伦多新王', era: 'BANGKOK & TORONTO 2025', summary: '直面 T1 铁血推进、XLG 锐气与 25 国际新王 BO5 终局。' },
  { chapter: 6, title: '暗物质巅峰试炼', era: 'DARK MATTER TRIALS', summary: '终极构筑限制与 5 张暗物质黑卡全明星 BO5 终极决战！' },
  { chapter: 7, title: '炼狱试炼', era: 'HELL TRIALS · PRISMATIC', summary: '直面 OVR 99–100 暗物质与幻彩永恒四真神 BO5 终极考验，赢取永恒星辉并解锁幻彩铸造资格！' },
] as const

export const CAMPAIGN_STAGES: readonly CampaignStage[] = [
  // Chapter 1: 2023 Tokyo
  {
    id: 'ch1-1', chapter: 1, indexInChapter: 0, order: 0,
    title: '初战太平洋', subtitle: '日本赛区先遣阵', enemyName: 'ZETA 联队',
    enemyIds: ['Dep', 'SugarZ3ro', 'Laz', 'Meiy', 'Zest'], enemyOvr: 80, bestOf: 1,
    mapMastery: 72, focusMaps: ['haven', 'bind'],
    firstClear: { coins: 500, darkShards: 2, pack: 'basic' }, replayCoins: 150, replayXp: 45,
  },
  {
    id: 'ch1-2', chapter: 1, indexInChapter: 1, order: 1,
    title: 'PRX 狂暴节奏', subtitle: '双决斗极限提速', enemyName: '23 PRX',
    enemyIds: ['something', 'Jinggg', 'f0rsakeN', 'd4v41', 'mindfreak'], enemyOvr: 84, bestOf: 1,
    mapMastery: 74, focusMaps: ['bind', 'lotus'],
    firstClear: { coins: 650, darkShards: 2, pack: 'league' }, replayCoins: 180, replayXp: 55,
  },
  {
    id: 'ch1-3', chapter: 1, indexInChapter: 2, order: 2,
    title: 'EG 美洲突围', subtitle: '黑马爆发之始', enemyName: '东京 EG',
    enemyIds: ['23洛杉矶Demon1', '23洛杉矶Boostio', '23洛杉矶C0M', '23洛杉矶Jawgemo', '23洛杉矶Ethan'], enemyOvr: 88, bestOf: 1,
    mapMastery: 76, focusMaps: ['corrode', 'haven'],
    firstClear: { coins: 800, darkShards: 3, pack: 'league' }, replayCoins: 220, replayXp: 65,
  },
  {
    id: 'ch1-4', chapter: 1, indexInChapter: 3, order: 3,
    title: '23 FNC 终极决战', subtitle: '双冠银河战舰 BO3', enemyName: '23 FNC',
    enemyIds: ['23东京Derke', '23东京Chronicle', '23东京Boaster', '23东京Alfajer', '23东京Leo'], enemyOvr: 91, bestOf: 3,
    mapMastery: 79, focusMaps: ['lotus', 'haven'],
    firstClear: { coins: 1100, darkShards: 5, pack: 'gold' }, replayCoins: 290, replayXp: 80,
  },

  // Chapter 2: 2023 Los Angeles
  {
    id: 'ch2-1', chapter: 2, indexInChapter: 0, order: 4,
    title: '美洲内战', subtitle: 'LOUD 与 NRG 火力碰撞', enemyName: '美洲劲旅',
    enemyIds: ['22伊斯坦布尔aspas', 'Less', 'Saadhak', 's0m', 'mada'], enemyOvr: 85, bestOf: 1,
    mapMastery: 76, focusMaps: ['bind', 'sunset'],
    firstClear: { coins: 750, darkShards: 3, pack: 'league' }, replayCoins: 210, replayXp: 60,
  },
  {
    id: 'ch2-2', chapter: 2, indexInChapter: 1, order: 5,
    title: '欧洲铁壁', subtitle: 'NAVI 与 TL 控图老将', enemyName: '欧洲联军',
    enemyIds: ['cNed', 'SUYGETSU', 'Shao', 'ANGE1', 'nAts'], enemyOvr: 88, bestOf: 1,
    mapMastery: 78, focusMaps: ['haven', 'abyss'],
    firstClear: { coins: 900, darkShards: 3, pack: 'gold' }, replayCoins: 250, replayXp: 70,
  },
  {
    id: 'ch2-3', chapter: 2, indexInChapter: 2, order: 6,
    title: '败者组逆袭', subtitle: '太平洋王牌 BO3 血战', enemyName: '亚太豪强',
    enemyIds: ['something', 'Jinggg', 'MaKo', 'BuZz', 'f0rsakeN'], enemyOvr: 91, bestOf: 3,
    mapMastery: 80, focusMaps: ['lotus', 'sunset'],
    firstClear: { coins: 1100, darkShards: 4, pack: 'gold' }, replayCoins: 300, replayXp: 85,
  },
  {
    id: 'ch2-4', chapter: 2, indexInChapter: 3, order: 7,
    title: '23 EG 冠军战', subtitle: '洛杉矶恶魔降临 BO3', enemyName: '23 EG 冠军阵',
    enemyIds: ['23洛杉矶Demon1', '23洛杉矶Boostio', '23洛杉矶C0M', '23洛杉矶Jawgemo', '23洛杉矶Ethan'], enemyOvr: 93, bestOf: 3,
    mapMastery: 82, focusMaps: ['bind', 'corrode'],
    firstClear: { coins: 1400, darkShards: 6, pack: 'laWinner' }, replayCoins: 360, replayXp: 95,
  },

  // Chapter 3: 2024 Madrid & Shanghai
  {
    id: 'ch3-1', chapter: 3, indexInChapter: 0, order: 8,
    title: 'SEN 王朝复辟', subtitle: '马德里冠军五虎', enemyName: '24 SEN',
    enemyIds: ['24马德里TenZ', '24马德里johnqt', 'Sacy', 'zekken', 'bang'], enemyOvr: 88, bestOf: 1,
    mapMastery: 79, focusMaps: ['sunset', 'lotus'],
    firstClear: { coins: 900, darkShards: 4, pack: 'gold' }, replayCoins: 260, replayXp: 75,
  },
  {
    id: 'ch3-2', chapter: 3, indexInChapter: 1, order: 9,
    title: 'TH 青春风暴', subtitle: '欧洲新生代狂攻', enemyName: '24 TH',
    enemyIds: ['24上海MiniBoo', 'RieNs', 'Wo0t', 'Boo', 'benjyfishy'], enemyOvr: 90.5, bestOf: 1,
    mapMastery: 80, focusMaps: ['sunset', 'abyss'],
    firstClear: { coins: 1050, darkShards: 4, pack: 'gold' }, replayCoins: 290, replayXp: 80,
  },
  {
    id: 'ch3-3', chapter: 3, indexInChapter: 2, order: 10,
    title: 'G2 钢铁纪律', subtitle: '零失误残局运营 BO3', enemyName: '24 G2',
    enemyIds: ['valyn', 'leaf', 'trent', 'JonahP', 'mada'], enemyOvr: 92.5, bestOf: 3,
    mapMastery: 82, focusMaps: ['haven', 'bind'],
    firstClear: { coins: 1250, darkShards: 5, pack: 'elite' }, replayCoins: 340, replayXp: 95,
  },
  {
    id: 'ch3-4', chapter: 3, indexInChapter: 3, order: 11,
    title: 'GEN 太平洋登顶', subtitle: '上海大师赛新王 BO3', enemyName: '24 GEN',
    enemyIds: ['24上海t3xture', '24上海Munchkin', '24首尔Meteor', 'Karon', 'Lakia'], enemyOvr: 94.5, bestOf: 3,
    mapMastery: 83, focusMaps: ['lotus', 'summit'],
    firstClear: { coins: 1600, darkShards: 7, pack: 'elite' }, replayCoins: 400, replayXp: 105,
  },

  // Chapter 4: 2024 Seoul CN Glory
  {
    id: 'ch4-1', chapter: 4, indexInChapter: 0, order: 12,
    title: '绝境突围', subtitle: 'CN 赛区劲敌合围', enemyName: 'CN 群星',
    enemyIds: ['Life', 'FengF', 'Kai', 'Biank', 'Lysoar'], enemyOvr: 90, bestOf: 1,
    mapMastery: 80, focusMaps: ['haven', 'sunset'],
    firstClear: { coins: 1050, darkShards: 4, pack: 'gold' }, replayCoins: 300, replayXp: 85,
  },
  {
    id: 'ch4-2', chapter: 4, indexInChapter: 1, order: 13,
    title: '复仇强敌', subtitle: '美洲双豪联军 BO3', enemyName: '美洲精锐',
    enemyIds: ['22伊斯坦布尔aspas', '24马德里TenZ', '24马德里johnqt', 'kiNgg', 'tex'], enemyOvr: 92, bestOf: 3,
    mapMastery: 82, focusMaps: ['abyss', 'bind'],
    firstClear: { coins: 1250, darkShards: 5, pack: 'elite' }, replayCoins: 350, replayXp: 95,
  },
  {
    id: 'ch4-3', chapter: 4, indexInChapter: 2, order: 14,
    title: '半决赛血战', subtitle: '欧洲全主力压迫 BO3', enemyName: '欧洲全主力',
    enemyIds: ['24上海MiniBoo', '23东京Chronicle', 'RieNs', '23东京Alfajer', '23东京Boaster'], enemyOvr: 94, bestOf: 3,
    mapMastery: 84, focusMaps: ['sunset', 'lotus'],
    firstClear: { coins: 1500, darkShards: 6, pack: 'elite' }, replayCoins: 410, replayXp: 110,
  },
  {
    id: 'ch4-4', chapter: 4, indexInChapter: 3, order: 15,
    title: '24 EDG 冠军 BO5', subtitle: '首尔之巅五局三胜决战', enemyName: '24 EDG',
    enemyIds: ['24首尔ZmjjKK', '24首尔Smoggy', '24首尔CHICHOO', '24首尔nobody', '24首尔S1Mon'], enemyOvr: 96, bestOf: 5,
    mapMastery: 85, focusMaps: ['sunset', 'abyss'],
    firstClear: { coins: 2000, darkShards: 10, pack: 'seoulWinner' }, replayCoins: 520, replayXp: 135,
  },

  // Chapter 5: 2025 Bangkok & Toronto
  {
    id: 'ch5-1', chapter: 5, indexInChapter: 0, order: 16,
    title: 'T1 铁血推进', subtitle: '曼谷冠军铁血班底', enemyName: '25 T1',
    enemyIds: ['25曼谷iZu', '25曼谷stax', '24首尔Meteor', 'BuZz', 'MaKo'], enemyOvr: 92, bestOf: 1,
    mapMastery: 90, focusMaps: ['corrode', 'haven'],
    firstClear: { coins: 1200, darkShards: 5, pack: 'gold' }, replayCoins: 340, replayXp: 95,
  },
  {
    id: 'ch5-2', chapter: 5, indexInChapter: 1, order: 17,
    title: 'G2 复仇之火', subtitle: '美洲霸主极致运营 BO3', enemyName: '25 G2',
    enemyIds: ['valyn', 'leaf', 'trent', 'JonahP', 'Cryocells'], enemyOvr: 94, bestOf: 3,
    mapMastery: 90, focusMaps: ['bind', 'lotus'],
    firstClear: { coins: 1400, darkShards: 6, pack: 'elite' }, replayCoins: 400, replayXp: 110,
  },
  {
    id: 'ch5-3', chapter: 5, indexInChapter: 2, order: 18,
    title: 'XLG & WOL CN 锐气', subtitle: 'CN 新生代冠军班底 BO3', enemyName: 'CN 新势力',
    enemyIds: ['25多伦多Rarga', 'Spring', 'Happywei', 'SiuFatBB', 'Kai'], enemyOvr: 95.5, bestOf: 3,
    mapMastery: 90, focusMaps: ['summit', 'abyss'],
    firstClear: { coins: 1700, darkShards: 7, pack: 'elite' }, replayCoins: 460, replayXp: 120,
  },
  {
    id: 'ch5-4', chapter: 5, indexInChapter: 3, order: 19,
    title: '25 新王加冕 BO5', subtitle: '曼谷与多伦多冠军合流 BO5', enemyName: '25 新王联队',
    enemyIds: ['25曼谷CHICHOO', '25多伦多Rarga', '25曼谷iZu', '25曼谷stax', 'PatMen'], enemyOvr: 97, bestOf: 5,
    mapMastery: 90, focusMaps: ['summit', 'lotus'],
    firstClear: { coins: 2200, darkShards: 12, pack: 'darkMatter' }, replayCoins: 580, replayXp: 150,
  },

  // Chapter 6: Dark Matter Ultimate Trials (all with challenge rules + DM All-Star BO5 finale)
  {
    id: 'ch6-1', chapter: 6, indexInChapter: 0, order: 20,
    title: '限制级突围', subtitle: '基础均评 ≤ 92 奇袭欧陆精英 BO3', enemyName: '欧洲银河',
    enemyIds: ['23东京Derke', '23东京Chronicle', '23东京Alfajer', '23东京Leo', 'kaajak'], enemyOvr: 95.5, bestOf: 3,
    mapMastery: 90, focusMaps: ['haven', 'lotus'],
    rule: { label: '基础均评 ≤ 92', maxAvg: 92 },
    firstClear: { coins: 1600, darkShards: 8, pack: 'elite' }, replayCoins: 480, replayXp: 130,
  },
  {
    id: 'ch6-2', chapter: 6, indexInChapter: 1, order: 21,
    title: 'CN 荣耀试炼', subtitle: '至少 2 名 CN 选手迎战美洲全明星 BO3', enemyName: '美洲全明星',
    enemyIds: ['23洛杉矶Demon1', '22伊斯坦布尔aspas', '24马德里TenZ', '24马德里johnqt', 'valyn'], enemyOvr: 97, bestOf: 3,
    mapMastery: 91, focusMaps: ['bind', 'sunset'],
    rule: { label: 'CN 选手 ≥ 2', minCn: 2 },
    firstClear: { coins: 1900, darkShards: 10, pack: 'legend' }, replayCoins: 540, replayXp: 140,
  },
  {
    id: 'ch6-3', chapter: 6, indexInChapter: 2, order: 22,
    title: '传奇压迫', subtitle: '至少 2 张 S 级以上王牌迎战巅峰梦之队 BO3', enemyName: '巅峰梦之队',
    enemyIds: ['巅峰Demon1', '黑卡·Smoggy', '黑卡·CHICHOO', '23东京Chronicle', '24首尔nobody'], enemyOvr: 98, bestOf: 3,
    mapMastery: 91, focusMaps: ['abyss', 'summit'],
    rule: { label: 'S 级及以上 ≥ 2', minS: 2 },
    firstClear: { coins: 2100, darkShards: 12, pack: 'darkMatter' }, replayCoins: 600, replayXp: 155,
  },
  {
    id: 'ch6-4', chapter: 6, indexInChapter: 3, order: 23,
    title: '暗物质全明星 BO5', subtitle: '五黑卡终极殿堂五局三胜决战！', enemyName: '暗物质全明星',
    enemyIds: ['黑卡·Demon1', '黑卡·ZmjjKK', '黑卡·Chronicle', '黑卡·Boaster', '黑卡·CHICHOO'], enemyOvr: 98.8, bestOf: 5,
    mapMastery: 92, focusMaps: ['summit', 'sunset'],
    rule: { label: 'S 级及以上 ≥ 2', minS: 2 },
    firstClear: { coins: 2500, darkShards: 20, pack: 'darkMatter' }, replayCoins: 750, replayXp: 185,
  },

  // Chapter 7: Hell Trials (4 ultra-hard BO5 stages vs Dark Matter & Prismatic Gods -> 32 Starlight first clear + 2/win replay)
  {
    id: 'ch7-1', chapter: 7, indexInChapter: 0, order: 24,
    title: '四海炼狱 BO5', subtitle: '四赛区齐聚迎战暗物质全明星 BO5', enemyName: '四海暗物质联军',
    enemyIds: ['黑卡·ZmjjKK', '黑卡·TenZ', '黑卡·Leo', '黑卡·t3xture', '黑卡·Munchkin'], enemyOvr: 99.0, bestOf: 5,
    mapMastery: 93, focusMaps: ['haven', 'lotus'],
    rule: { label: '四大赛区全覆盖', minRegions: 4 },
    firstClear: { coins: 2600, darkShards: 12, prismaticShards: 6, pack: 'elite' }, replayCoins: 760, replayXp: 185, replayStarlight: 2,
  },
  {
    id: 'ch7-2', chapter: 7, indexInChapter: 1, order: 25,
    title: '暗潮铁壁 BO5', subtitle: '全员 S 级以上破阵双黑卡控制体系 BO5', enemyName: '暗物质铁血战舰',
    enemyIds: ['黑卡·Demon1', '黑卡·aspas', '黑卡·Boaster', '黑卡·Smoggy', '黑卡·CHICHOO'], enemyOvr: 99.3, bestOf: 5,
    mapMastery: 93, focusMaps: ['bind', 'sunset'],
    rule: { label: '全员 S 级及以上（5/5）', minS: 5 },
    firstClear: { coins: 2800, darkShards: 14, prismaticShards: 8, pack: 'legend' }, replayCoins: 800, replayXp: 188, replayStarlight: 2,
  },
  {
    id: 'ch7-3', chapter: 7, indexInChapter: 2, order: 26,
    title: '双星幻彩 BO5', subtitle: '直面双幻彩真神与暗物质王牌 BO5', enemyName: '幻彩先遣队',
    enemyIds: ['彩卡·ZmjjKK', '彩卡·Chronicle', '黑卡·Boaster', '黑卡·Meteor', '黑卡·aspas'], enemyOvr: 99.7, bestOf: 5,
    mapMastery: 94, focusMaps: ['abyss', 'summit'],
    rule: { label: '全员 S 级及以上（5/5）', minS: 5 },
    firstClear: { coins: 3000, darkShards: 16, prismaticShards: 8, pack: 'legend' }, replayCoins: 840, replayXp: 190, replayStarlight: 2,
  },
  {
    id: 'ch7-4', chapter: 7, indexInChapter: 3, order: 27,
    title: '幻彩神殿终局 BO5', subtitle: '幻彩狙神 + 四暗物质终极 BO5！', enemyName: '幻彩永恒神殿',
    enemyIds: ['彩卡·ZmjjKK', '黑卡·Chronicle', '黑卡·TenZ', '黑卡·Meteor', '黑卡·t3xture'], enemyOvr: 100.0, bestOf: 5,
    mapMastery: 94, focusMaps: ['summit', 'sunset'],
    rule: { label: '全员 S 级及以上（5/5）', minS: 5 },
    firstClear: { coins: 3500, darkShards: 20, prismaticShards: 10, pack: 'darkMatter' }, replayCoins: 900, replayXp: 195, replayStarlight: 2,
  },
] as const

export const CAMPAIGN_BY_ID: Record<string, CampaignStage> = Object.fromEntries(
  CAMPAIGN_STAGES.map(s => [s.id, s]),
)

export interface CampaignProgress {
  cleared: string[]
  stars: number
}

export interface CampaignRun {
  stageId: string
  runId: string
  lineup: string[]
  match: ReturnType<typeof buildCampaignFixture>
  aired?: Record<string, number>
  preparation?: MatchPreparation
  live?: SerializedLiveMatchState
  settled?: {
    won: boolean
    score: string
    firstClear: boolean
    coins: number
    darkShards: number
    prismaticShards?: number
    xp: number
    pack?: Pack
  }
}

export function campaignCleared(c: Club): string[] {
  return [...new Set((c.campaigns?.cleared ?? []).filter(id => Boolean(CAMPAIGN_BY_ID[id])))]
}

export function isStageUnlocked(c: Club, stageId: string): boolean {
  const stage = CAMPAIGN_BY_ID[stageId]
  if (!stage) return false
  if (stage.order === 0) return true
  const prev = CAMPAIGN_STAGES[stage.order - 1]!
  return campaignCleared(c).includes(prev.id)
}

export function campaignLineupIssue(lineup: string[], stage: CampaignStage): string {
  if (!isValidLineup(lineup)) return '请先在梦之队编队选满 5 名不同选手（同名选手互斥）'
  const resolved = lineup.map(id => edition(id)!)
  const rule = stage.rule
  if (!rule) return ''
  if (rule.maxAvg !== undefined) {
    const avg = resolved.reduce((sum, p) => sum + p.ovr, 0) / 5
    if (avg > rule.maxAvg) return '本关要求基础均评 ≤ ' + rule.maxAvg + '（当前 ' + avg.toFixed(1) + '）'
  }
  if (rule.minCn !== undefined) {
    const cnCount = resolved.filter(p => p.region === 'CN').length
    if (cnCount < rule.minCn) return '本关要求至少 ' + rule.minCn + ' 名 CN 赛区选手（当前 ' + cnCount + '）'
  }
  if (rule.minS !== undefined) {
    const sCount = resolved.filter(p => p.grade === 'S' || isSupreme(p.id)).length
    if (sCount < rule.minS) return '本关要求至少 ' + rule.minS + ' 张 S 级及以上卡牌（当前 ' + sCount + '）'
  }
  if (rule.minRegions !== undefined) {
    const regionCount = new Set(resolved.map(p => p.region)).size
    if (regionCount < rule.minRegions) return '本关要求覆盖至少 ' + rule.minRegions + ' 大赛区（当前 ' + regionCount + '）'
  }
  return ''
}

export function buildCampaignFixture(
  runId: string,
  stage: CampaignStage,
  lineup: string[],
  training?: Training,
  mapMastery?: Partial<ClubMapMastery>,
) {
  const id = runId + '-' + stage.id
  const home = buildSide(id, 'A', lineup, '梦之队', undefined, training)
  const away = buildSide(id, 'B', [...stage.enemyIds], stage.enemyName, stage.enemyOvr)
  const maps: ActiveMapId[] = ['abyss', 'bind', 'corrode', 'haven', 'lotus', 'summit', 'sunset']
  const mastery = clubMapMastery({ mapMastery })
  for (const m of maps) {
    home.team.mapMastery[m] = mastery[m]
    const focusIdx = stage.focusMaps.indexOf(m)
    away.team.mapMastery[m] = stage.mapMastery + (stage.chapter === 7 ? 0 : focusIdx === 0 ? 5 : focusIdx === 1 ? 3 : 0)
  }
  // 炼狱备战仅作用于本场攻防战术，按七张现役地图的训练进度计入。
  if (stage.chapter === 7) {
    const preparation = Math.max(0, Math.floor(maps.reduce((sum, m) => sum + mastery[m], 0) / maps.length) - 82)
    home.team.attackRating += preparation
    home.team.defenseRating += preparation
  }
  const exec = stage.chapter === 7 ? stage.mapMastery : Math.min(99, 74 + stage.chapter * 4)
  for (const p of away.team.roster) {
    p.iglCalling = Math.max(p.iglCalling ?? 0, exec)
    p.iglReading = Math.max(p.iglReading ?? 0, exec)
  }
  return {
    id,
    teamA: home.team,
    teamB: away.team,
    versions: { ...home.versions, ...away.versions },
    firstBan: (parseInt(runId.slice(-1), 16) + stage.order) % 2 ? ('B' as const) : ('A' as const),
  }
}

export function enterCampaign(c: Club, stageId: string, runId: string): Club {
  const stage = CAMPAIGN_BY_ID[stageId]
  if (!stage || !isStageUnlocked(c, stageId)) return c
  if (c.result || c.cup?.status === 'active' || activeCampaign(c)) return c
  const payload = buildUltimateTeamMatchPayload(c)
  if (!payload) return c
  const lineup = payload.lineup.map(p => p.id)
  if (campaignLineupIssue(lineup, stage)) return c
  return {
    ...c,
    campaignRun: {
      stageId,
      runId,
      lineup,
      match: buildCampaignFixture(runId, stage, lineup, c.training, c.mapMastery),
    },
  }
}

export function abandonCampaign(c: Club): Club {
  if (!c.campaignRun) return restoreTrialSquad(c)
  return restoreTrialSquad({ ...c, campaignRun: undefined })
}

export type FinalSnapshot = Pick<SimulationSnapshot, 'matchId' | 'phase' | 'teamA' | 'teamB' | 'bo3' | 'mapScoreRecords'> & {
  seriesTotals?: SimulationSnapshot['seriesTotals']
}

export function settleCampaign(c: Club, s: FinalSnapshot): Club {
  const run = activeCampaign(c)
  if (!run || run.match.id !== s.matchId || s.phase !== 'MATCH_END') return c
  const stage = CAMPAIGN_BY_ID[run.stageId]
  if (!stage) return c
  if (run.match.teamA.roster.length !== 5 || run.match.teamA.roster.some((p,i) => run.match.versions[p.id] !== run.lineup[i]) || campaignLineupIssue(run.lineup, stage)) throw Error('战役报名阵容不合规')
  const {won,score}=validatedResult(run,s,stage.bestOf)
  const bestOf=stage.bestOf
  const {teamA}=run.match
  const maps=s.mapScoreRecords
  const prevCleared = campaignCleared(c)
  const isFirstClear = won && !prevCleared.includes(stage.id)
  const xpGain = won ? stage.replayXp : Math.round(stage.replayXp * 0.35)
  const coinGain = (won ? stage.replayCoins : Math.round(stage.replayCoins * 0.35)) + (isFirstClear ? stage.firstClear.coins : 0)
  const darkShardGain = isFirstClear ? stage.firstClear.darkShards : 0
  const prismaticShardGain = isFirstClear ? (stage.firstClear.prismaticShards ?? 0) : (won ? (stage.replayStarlight ?? 0) : 0)
  const rewardPack = isFirstClear ? stage.firstClear.pack : undefined

  const training = { ...c.training }
  for (const id of run.lineup) {
    if (!cards[id]) continue
    const t = training[id] ?? { xp: 0 }
    const boost = Math.max(
      0,
      Math.min(DUPLICATE_BOOST_STEP * ((c.owned[id] ?? 1) - 1), DUPLICATE_BOOST_CAP) - (t.boost ?? 0),
    )
    training[id] = {
      ...t,
      xp: Math.min(MAX_XP, t.xp + xpGain + boost),
      boost: (t.boost ?? 0) + boost,
    }
  }

  const stock = { ...c.stock }
  if (rewardPack) stock[rewardPack] = (stock[rewardPack] || 0) + 1
  const nextCleared = isFirstClear ? [...prevCleared, stage.id] : prevCleared
  const pseudoTour = stage.chapter <= 1 ? 'tokyo' : stage.chapter === 2 ? 'la' : stage.chapter <= 4 ? 'seoul' : 'world'
  const pseudoCup = {
    tour: pseudoTour as 'tokyo' | 'la' | 'seoul' | 'world',
    runId: run.runId,
    lineup: run.lineup,
    status: won ? ('won' as const) : ('out' as const),
    match: run.match,
    winPacks: [] as Pack[],
    results: [],
  }
  const legacyUpdate = recordSeriesLegacy(c, pseudoCup, s, won, isFirstClear && stage.indexInChapter === 3, score, [])
  const mapMastery = applyMapMasteryFromMatch(c.mapMastery, maps, teamA.id)

  const updated: Club = {
    ...c,
    ...legacyUpdate,
    missions: advance(c, { won, stage: stage.id }),
    mapMastery,
    training,
    stock,
    played: (c.played ?? 0) + 1,
    wins: (c.wins ?? 0) + Number(won),
    coins: (c.coins ?? 0) + coinGain,
    darkShards: (c.darkShards ?? 0) + darkShardGain,
    prismaticShards: (c.prismaticShards ?? 0) + prismaticShardGain,
    campaigns: {
      cleared: nextCleared,
      stars: nextCleared.length,
    },
    campaignRun: {
      ...run,
      live: undefined,
      preparation: undefined,
      aired: undefined,
      settled: {
        won,
        score,
        firstClear: isFirstClear,
        coins: coinGain,
        darkShards: darkShardGain,
        ...(prismaticShardGain ? { prismaticShards: prismaticShardGain } : {}),
        xp: xpGain,
        ...(rewardPack ? { pack: rewardPack } : {}),
      },
    },
  }

  return restoreTrialSquad(settleMarketAfterMatch(won?evoWin(updated,run.lineup,stage.chapter>=3,bestOf,stage.title+' · '+score+' 击败 '+stage.enemyName):updated))
}

export function validatedResult(run:CampaignRun,s:FinalSnapshot,bestOf:1|3|5){
  const { teamA, teamB } = run.match

  const needed = Math.ceil(bestOf / 2)
  const { bo3, mapScoreRecords: maps } = s
  if (
    s.teamA.id !== teamA.id ||
    s.teamB.id !== teamB.id ||
    bo3.bestOf !== bestOf ||
    bo3.seriesId !== s.matchId ||
    bo3.mapOrder.length !== bestOf ||
    new Set(bo3.mapOrder).size !== bestOf ||
    maps.length < needed ||
    maps.length > bestOf ||
    bo3.currentMapIndex !== maps.length - 1
  ) {
    throw Error('战役终场记录不完整')
  }
  let a = 0
  let b = 0
  maps.forEach(({ teamAScore: x, teamBScore: y, winnerId, mapId }, i) => {
    if (
      a === needed ||
      b === needed ||
      mapId !== bo3.mapOrder[i] ||
      ![x, y].every(n => Number.isInteger(n) && n >= 0) ||
      Math.max(x, y) !== Math.max(13, Math.min(x, y) + 2) ||
      winnerId !== (x > y ? teamA : teamB).id
    ) {
      throw Error('战役地图胜方不一致')
    }
    if (x > y) a++
    else b++
  })
  if (Math.max(a, b) !== needed || a !== bo3.teamAMapsWon || b !== bo3.teamBMapsWon) {
    throw Error('战役系列胜方不一致')
  }

  const won = a === needed
  const score = bestOf === 1 ? maps[0]!.teamAScore + ' : ' + maps[0]!.teamBScore : a + ' : ' + b
  return {won,score}
}
