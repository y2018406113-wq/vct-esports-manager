import { profileFor } from './ratings'
// 典藏版评分仅用于本地收藏，与生涯的球员库和经济完全隔离。
export const roles = { 决斗: 'DUELIST', 控场: 'CONTROLLER', 先锋: 'INITIATOR', 哨卫: 'SENTINEL' }
export const regions = ['CN', 'AMERICAS', 'EMEA', 'PACIFIC'] as const
export type Region = typeof regions[number]
export type Grade = 'R'|'SR'|'SSR'|'S'
const events = {
  '24首尔':'2024-seoul', '23东京':'2023-tokyo', '23洛杉矶':'2023-losangeles',
  '22伊斯坦布尔':'2022-istanbul', '25曼谷':'2025-bangkok', '24马德里':'2024-madrid',
  '22雷克雅未克':'2022-reykjavik', '24上海':'2024-shanghai', '25多伦多':'2025-toronto',
}
type Row = [string, string, keyof typeof roles, number, string, (keyof typeof events)?]
function roster(region:Region, rows:Row[]) {
  return rows.map(([name, team, role, oldOvr, trait, event]) => ({
    name, team, role, ...profileFor((event || '') + name), trait, event, region,
    id: (event || '') + name,
    grade: (name==='Ethan' && event==='23洛杉矶' ? 'SSR' : oldOvr >= 94 ? 'S' : oldOvr >= 88 ? 'SSR' : oldOvr >= 80 ? 'SR' : 'R') as Grade,
    image: 'art:' + (event || '') + name,
  }))
}
export const pool = [
  ...roster('CN', [
    ['ZmjjKK','EDG','决斗',98,'冠军狙神','24首尔'],
    ['ZmjjKK','EDG','决斗',95,'东京惊雷','23东京'],
    ['Smoggy','EDG','控场',96,'烟中孤胆','24首尔'],
    ['CHICHOO','EDG','哨卫',96,'残局之王','25曼谷'],
    ['nobody','EDG','先锋',94,'破局奇兵','24首尔'],
    ['CHICHOO','EDG','哨卫',92,'铁壁防线','24首尔'],
    ['S1Mon','EDG','先锋',91,'点金闪光','24首尔'],
    ['Life','FPX','决斗',85,'闪电突进'],
    ['FengF','TE','决斗',83,'绝境猎手'],
    ['Lysoar','FPX','控场',82,'烟幕穿行'],
    ['Biank','TE','先锋',81,'破点指挥'],
    ['whzy','BLG','决斗',79,'瞬狙追猎'],
    ['Knight','BLG','先锋',77,'先声夺人'],
    ['heybay','TE','控场',76,'临场应变'],
    ['yosemite','BLG','哨卫',74,'绕后奇袭'],
    ['Rarga','XLG','决斗',94,'破阵烈焰','25多伦多'],
    ['Spring','WOL','控场',90,'狼群脊梁'],
    ['Kai','TE','决斗',89,'锋芒毕露'],
    ['vo0kashu','DRG','哨卫',88,'寒冰堡垒'],
    ['SiuFatBB','WOL','先锋',84,'热血统帅'],
    ['Happywei','XLG','哨卫',82,'稳健防线'],
    ['BerLIN','FPX','控场',79,'奇谋控图'],
    ['rushia','BLG','控场',78,'暗涌封烟'],
    ['AAAAY','FPX','先锋',76,'多面协防'],
  ]),
  ...roster('AMERICAS', [
    ['Demon1','EG','决斗',97,'恶魔降临','23洛杉矶'],
    ['aspas','LOUD','决斗',96,'猎豹出笼','22伊斯坦布尔'],
    ['TenZ','SEN','控场',95,'瞬影无踪','24马德里'],
    ['Boostio','EG','哨卫',94,'冠军大脑','23洛杉矶'],
    ['C0M','EG','先锋',90,'绕后鬼才','23洛杉矶'],
    ['yay','OPTC','决斗',93,'白色死神','22雷克雅未克'],
    ['Jawgemo','EG','控场',91,'双修暴徒','23洛杉矶'],
    ['Ethan','EG','先锋',87,'闪光大师','23洛杉矶'],
    ['zekken','SEN','决斗',86,'爆破尖刀'],
    ['s0m','NRG','控场',83,'残局导演'],
    ['Less','LOUD','哨卫',85,'单点封锁'],
    ['leaf','G2','哨卫',79,'潜伏杀机'],
    ['trent','G2','先锋',78,'致命侦察'],
    ['bang','100T','控场',76,'静默封烟'],
    ['mada','NRG','决斗',75,'先手开道'],
    ['johnqt','SEN','哨卫',94,'马德里统帅','24马德里'],
    ['valyn','G2','控场',91,'冷血司令'],
    ['Sacy','SEN','先锋',90,'双冠老兵'],
    ['Cryocells','100T','决斗',85,'冰锋长狙'],
    ['OXY','C9','决斗',83,'疾风破阵'],
    ['Saadhak','LOUD','先锋',82,'桑巴大脑'],
    ['kiNgg','LEV','控场',79,'安第斯王'],
    ['JonahP','G2','先锋',78,'钢铁拼图'],
    ['tex','LEV','哨卫',77,'冷面守区'],
  ]),
  ...roster('EMEA', [
    ['Derke','FNC','决斗',96,'北境锋刃','23东京'],
    ['Chronicle','FNC','先锋',95,'全能基石','23东京'],
    ['Boaster','FNC','控场',94,'战术指挥','23东京'],
    ['Alfajer','FNC','哨卫',93,'单点堡垒','23东京'],
    ['Leo','FNC','先锋',92,'信息猎人','23东京'],
    ['cNed','NAVI','决斗',86,'一枪定音'],
    ['nAts','TL','哨卫',85,'暗线大师'],
    ['Wo0t','TH','决斗',84,'天才枪手'],
    ['ANGE1','NAVI','控场',80,'临阵变招'],
    ['Keiko','TL','决斗',79,'高速切入'],
    ['Boo','TH','控场',78,'回防统筹'],
    ['Shao','NAVI','先锋',77,'极限反杀'],
    ['benjyfishy','TH','哨卫',76,'致命架点'],
    ['Enzo','TL','先锋',75,'猎场回声'],
    ['Magnum','KC','哨卫',74,'侧翼壁垒'],
    ['MiniBoo','TH','决斗',95,'疾电突袭','24上海'],
    ['RieNs','TH','先锋',91,'苍穹猎鹰'],
    ['SUYGETSU','NAVI','哨卫',90,'冰血残局'],
    ['kaajak','FNC','决斗',89,'新星利刃'],
    ['Sayf','VIT','决斗',85,'独行孤狼'],
    ['trexx','VIT','先锋',82,'精准拆解'],
    ['Zyppan','NAVI','先锋',79,'爆弹节拍'],
    ['Jamppi','TL','哨卫',78,'全能老枪'],
    ['paTiTek','TH','控场',77,'火线救主'],
  ]),
  ...roster('PACIFIC', [
    ['t3xture','GEN','决斗',93,'撕裂防线','24上海'],
    ['Meteor','GEN','哨卫',91,'陨星坠落','24首尔'],
    ['something','PRX','决斗',92,'凌空一击'],
    ['MaKo','DRX','控场',89,'烟中伏击'],
    ['f0rsakeN','PRX','先锋',88,'百变奇兵'],
    ['Jinggg','PRX','决斗',87,'爆弹狂潮'],
    ['Lakia','GEN','先锋',83,'信息先手'],
    ['Karon','GEN','控场',86,'细腻控图'],
    ['BuZz','DRX','决斗',84,'破门先锋'],
    ['d4v41','PRX','先锋',79,'极限配合'],
    ['Zest','DRX','先锋',78,'电光侦察'],
    ['Dep','ZETA','决斗',77,'长枪猎手'],
    ['SugarZ3ro','ZETA','控场',76,'幻烟迷阵'],
    ['Laz','ZETA','哨卫',75,'单人防区'],
    ['mindfreak','PRX','控场',74,'逆转时刻'],
    ['Munchkin','GEN','先锋',94,'上海统帅','24上海'],
    ['stax','T1','先锋',94,'曼谷铁血','25曼谷'],
    ['iZu','T1','决斗',95,'曼谷双枪','25曼谷'],
    ['Primmie','TLN','决斗',90,'泰坦枪王'],
    ['PatMen','PRX','先锋',85,'纸龙新刃'],
    ['Flashback','DRX','哨卫',82,'暗影单带'],
    ['Meiy','DFM','决斗',79,'樱刃疾锋'],
    ['invy','TS','先锋',78,'岛屿脊梁'],
    ['Jemkin','RRQ','决斗',77,'冷冽尖刀'],
  ]),
]
export type Card = typeof pool[number]
export const cards:Record<string,Card> = Object.fromEntries(pool.map(c=>[c.id,c]))
export const peakIds = ['巅峰Demon1', '巅峰aspas', '巅峰ZmjjKK'] as const
export const darkMatterIds = [
  '黑卡·Demon1',
  '黑卡·ZmjjKK',
  '黑卡·aspas',
  '黑卡·Chronicle',
  '黑卡·Boaster',
  '黑卡·CHICHOO',
  '黑卡·TenZ',
  '黑卡·t3xture',
  '黑卡·Leo',
  '黑卡·Meteor',
  '黑卡·Smoggy',
  '黑卡·Munchkin',
] as const
export const prismaticIds = [
  '彩卡·ZmjjKK',
  '彩卡·Chronicle',
  '彩卡·TenZ',
  '彩卡·Meteor',
] as const
export const packs = {
  basic: {name:'青训基础', cup:'CN 挑战杯', info:'保底 SR', prism:0, dark:0, peak:0, s:0.001, gold:0.01},
  league:{name:'联赛常规', cup:'联赛总决赛', info:'保底 SR', prism:0, dark:0, peak:0, s:0.01, gold:0.09},
  gold:{name:'国际赛金包', cup:'东京大师赛', info:'保底 SSR · 含巅峰 0.15%', prism:0, dark:0, peak:0.0015, s:0.035, gold:0.9635},
  elite:{name:'88+ 巅峰精选', cup:'全球邀请赛', info:'保底 88+ · 含巅峰 0.5%', prism:0, dark:0, peak:0.005, s:0.20, gold:0.795},
  la:{name:'23 洛杉矶', cup:'洛杉矶冠军赛', info:'主题 S 优先', prism:0, dark:0, peak:0, s:0.40, gold:0.60, event:'23洛杉矶'},
  seoul:{name:'24 首尔', cup:'首尔冠军赛', info:'主题 S 优先', prism:0, dark:0, peak:0, s:0.40, gold:0.60, event:'24首尔'},
  laWinner:{name:'23 洛杉矶 · 冠军',cup:'',info:'Demon1 22% · S 40%',prism:0,dark:0,peak:0,s:0.40,gold:0.60,event:'23洛杉矶'},
  seoulWinner:{name:'24 首尔 · 冠军',cup:'',info:'首尔 EDG 87.8% · S 40%',prism:0,dark:0,peak:0,s:0.40,gold:0.60,event:'24首尔'},
  demon:{name:'Demon1 专属', cup:'', info:'必出 96 S', prism:0, dark:0, peak:0, s:1, gold:0, target:'23洛杉矶Demon1'},
  legend:{name:'S 级巅峰精选',cup:'',info:'保底 SSR · 含巅峰 0.5%',prism:0,dark:0,peak:0.005,s:0.25,gold:0.745},
  king:{name:'ZmjjKK 专属', cup:'', info:'必出 96 S', prism:0, dark:0, peak:0, s:1, gold:0, target:'24首尔ZmjjKK'},
  darkMatter:{name:'暗物质黑卡限定', cup:'', info:'保底 SSR+ · 黑卡 0.25% · 巅峰 0.5%', prism:0, dark:0.0025, peak:0.005, s:0.22, gold:0.7725},
  cn_pack:{name:'CN 东方锋芒包', cup:'', info:'CN 赛区 80% 强加权 · 保底 SSR+', prism:0, dark:0, peak:0.001, s:0.12, gold:0.879, region:'CN' as Region},
  americas_pack:{name:'AMERICAS 美洲火力包', cup:'', info:'AMERICAS 80% 强加权 · 保底 SSR+', prism:0, dark:0, peak:0.001, s:0.12, gold:0.879, region:'AMERICAS' as Region},
  emea_pack:{name:'EMEA 欧洲战术包', cup:'', info:'EMEA 80% 强加权 · 保底 SSR+', prism:0, dark:0, peak:0.001, s:0.12, gold:0.879, region:'EMEA' as Region},
  pacific_pack:{name:'PACIFIC 太平洋风暴包', cup:'', info:'PACIFIC 80% 强加权 · 保底 SSR+', prism:0, dark:0, peak:0.001, s:0.12, gold:0.879, region:'PACIFIC' as Region},
  duelist_pack:{name:'决斗枪男包', cup:'', info:'决斗位 80% 强加权 · 保底 SSR+', prism:0, dark:0, peak:0.002, s:0.16, gold:0.838, role:'决斗' as keyof typeof roles},
  igl_pack:{name:'顶级指挥战术包', cup:'', info:'高 IGL/控场/先锋 80% 强加权 · 保底 SSR+', prism:0, dark:0, peak:0.002, s:0.16, gold:0.838, iglFocus:true},
  dm_deluxe:{name:'暗物质豪华包', cup:'', info:'保底 SSR+ · 幻彩 0.08% · 黑卡 0.65% · 巅峰 0.8%', prism:0.0008, dark:0.0065, peak:0.008, s:0.34, gold:0.6447},
  deluxe_box:{name:'五连精选礼盒', cup:'', info:'五连精选折扣 · 15 卡必出 S+ · 每包黑卡 0.05%', prism:0, dark:0.0005, peak:0.005, s:0.25, gold:0.7445, bundle:5},
}
export type Pack = keyof typeof packs
export const packKeys = Object.keys(packs) as Pack[]
const groups = (grade:Grade)=>pool.filter(c=>c.grade===grade)
export const byGrade = {R:groups('R'),SR:groups('SR'),SSR:groups('SSR'),S:groups('S')}
// 初阶奖与循环兑换仍有红卡，但冠军核心只进精英、主题与专属包。
const regular=(list:Card[])=>list.filter(p=>p.ovr<95 && !['22伊斯坦布尔aspas','24首尔Smoggy'].includes(p.id))
const early={S:regular(byGrade.S),SSR:regular(byGrade.SSR)}
function themedPoolForPack(pack:Pack, grade:'S'|'SSR'):{pool:Card[], prob:number}|null {
  const p=packs[pack]
  const source=byGrade[grade]
  if('region' in p){
    const sub=source.filter(c=>c.region===p.region)
    return sub.length?{pool:sub, prob:0.8}:null
  }
  if('role' in p){
    const sub=source.filter(c=>c.role===p.role)
    return sub.length?{pool:sub, prob:0.8}:null
  }
  if('iglFocus' in p){
    const sub=source.filter(c=>c.iglCalling>=86 || c.role==='控场' || c.role==='先锋')
    return sub.length?{pool:sub, prob:0.8}:null
  }
  return null
}
export function draw(pack: Pack, random=Math.random) {
  const p = packs[pack]
  const pick = (a:Card[])=>a[Math.floor(random()*a.length)]!.id
  const roll = random()
  const group=pack==='basic'||pack==='league'||pack==='gold'?early:byGrade
  const champion=pack==='laWinner'||pack==='seoulWinner'
  const pickThemed=(grade:'S'|'SSR', base:Card[])=>{
    const themed=themedPoolForPack(pack, grade)
    if(themed && random()<themed.prob)return pick(themed.pool)
    return pick(base)
  }
  const star = p.prism && roll < p.prism
    ? prismaticIds[Math.floor(random()*prismaticIds.length)]!
    : p.dark && roll < p.prism + p.dark
      ? darkMatterIds[Math.floor(random()*darkMatterIds.length)]!
      : p.peak && roll < p.prism + p.dark + p.peak
        ? peakIds[Math.floor(random()*peakIds.length)]!
        : champion ? pick(championPool(pack,roll<p.s,random()))
        : 'target' in p ? p.target
        : roll < p.prism + p.dark + p.peak + p.s
          ? ('event' in p ? pick(random()<0.8 ? byGrade.S.filter(c=>c.event===p.event) : group.S) : pickThemed('S', group.S))
          : roll < p.prism + p.dark + p.peak + p.s + p.gold
            ? pickThemed('SSR', group.SSR)
            : pick(byGrade.SR)
  const extra = ()=>pick(random()<0.65 ? byGrade.R : byGrade.SR)
  return [star, ...[extra(), extra()].sort((a,b)=>cards[b]!.ovr-cards[a]!.ovr)]
}

// 仅冠军库存使用加权池。两种冠军包都按 p.s 分配 S/SSR。
export function championPool(pack:'laWinner'|'seoulWinner',s:boolean,roll:number){
  const all=s?byGrade.S:byGrade.SSR
  if(pack==='laWinner'){
    const demon=cards['23洛杉矶Demon1']!
    return s && roll<.8?[demon,demon,cards['23洛杉矶Boostio']!]:all
  }
  return roll<(s?.9:.8)?all.filter(c=>c.team==='EDG' && c.event==='24首尔'):all
}

export type PackPreviewTier = 'PRISM' | 'DARK' | 'PEAK' | Grade
export interface PackPreviewCard {
  id: string
  featured: boolean
  rate: number
  slot: 'headliner' | 'filler' | 'both'
}
export interface PackPreviewGroup {
  tier: PackPreviewTier
  label: string
  headlinerRate: number
  fillerRate: number
  cards: PackPreviewCard[]
}
export interface PackPreviewData {
  pack: Pack
  rates: {
    prism: number
    dark: number
    peak: number
    S: number
    SSR: number
    SR: number
    fillerSR: number
    fillerR: number
  }
  groups: PackPreviewGroup[]
  allIds: string[]
}

function buildWeightedList(
  baseList: Card[],
  tierRate: number,
  weightedPool: Card[] | null,
  weightedProb: number,
): PackPreviewCard[] {
  const weights = new Map<string, number>()
  const featuredIds = new Set<string>()
  const baseWeight = weightedPool ? (1 - weightedProb) / baseList.length : 1 / baseList.length
  for (const c of baseList) weights.set(c.id, (weights.get(c.id) || 0) + tierRate * baseWeight)
  if (weightedPool && weightedPool.length > 0 && weightedProb > 0) {
    const share = (tierRate * weightedProb) / weightedPool.length
    for (const c of weightedPool) {
      featuredIds.add(c.id)
      weights.set(c.id, (weights.get(c.id) || 0) + share)
    }
  }
  return baseList
    .slice()
    .sort((a, b) => Number(featuredIds.has(b.id)) - Number(featuredIds.has(a.id)) || b.ovr - a.ovr || a.id.localeCompare(b.id))
    .map(c => ({
      id: c.id,
      featured: featuredIds.has(c.id),
      rate: weights.get(c.id) || 0,
      slot: 'headliner' as const,
    }))
}

/**
 * Dynamically derives the exact pack pool, per-tier rates, and featured cards
 * directly from the same `packs` / `early` / `byGrade` / `championPool` / `peakIds` / `darkMatterIds`
 * tables used by `draw()`.
 */
export function packPreview(pack: Pack): PackPreviewData {
  const p = packs[pack]
  const group = pack === 'basic' || pack === 'league' || pack === 'gold' ? early : byGrade
  const srHead = Math.max(0, +(1 - p.prism - p.dark - p.peak - p.s - p.gold).toFixed(6))
  const groups: PackPreviewGroup[] = []

  if (p.prism > 0) {
    groups.push({
      tier: 'PRISM',
      label: 'PRISMATIC ETERNAL · 幻彩永恒（100 OVR 极罕彩蛋）',
      headlinerRate: p.prism,
      fillerRate: 0,
      cards: prismaticIds.map(id => ({ id, featured: true, rate: p.prism / prismaticIds.length, slot: 'headliner' })),
    })
  }

  if (p.dark > 0) {
    groups.push({
      tier: 'DARK',
      label: 'DARK MATTER · 暗物质黑卡（限定直出）',
      headlinerRate: p.dark,
      fillerRate: 0,
      cards: darkMatterIds.map(id => ({ id, featured: true, rate: p.dark / darkMatterIds.length, slot: 'headliner' })),
    })
  }

  if (p.peak > 0) {
    groups.push({
      tier: 'PEAK',
      label: '98 至尊巅峰（彩蛋直出）',
      headlinerRate: p.peak,
      fillerRate: 0,
      cards: peakIds.map(id => ({ id, featured: true, rate: p.peak / peakIds.length, slot: 'headliner' })),
    })
  }

  if (p.s > 0) {
    let sCards: PackPreviewCard[]
    if ('target' in p) {
      sCards = [{ id: p.target, featured: true, rate: p.s, slot: 'headliner' }]
    } else if (pack === 'laWinner') {
      sCards = buildWeightedList(byGrade.S, p.s, championPool('laWinner', true, 0), 0.8)
    } else if (pack === 'seoulWinner') {
      sCards = buildWeightedList(byGrade.S, p.s, championPool('seoulWinner', true, 0), 0.9)
    } else if ('event' in p) {
      sCards = buildWeightedList(byGrade.S, p.s, byGrade.S.filter(c => c.event === p.event), 0.8)
    } else {
      const themed = themedPoolForPack(pack, 'S')
      sCards = themed
        ? buildWeightedList(group.S, p.s, themed.pool, themed.prob)
        : buildWeightedList(group.S, p.s, null, 0)
    }
    groups.push({
      tier: 'S',
      label: 'S 级传奇红卡',
      headlinerRate: p.s,
      fillerRate: 0,
      cards: sCards,
    })
  }

  if (p.gold > 0) {
    let ssrCards: PackPreviewCard[]
    if (pack === 'seoulWinner') {
      ssrCards = buildWeightedList(byGrade.SSR, p.gold, championPool('seoulWinner', false, 0), 0.8)
    } else if (pack === 'laWinner') {
      ssrCards = buildWeightedList(byGrade.SSR, p.gold, null, 0)
    } else {
      const themed = themedPoolForPack(pack, 'SSR')
      ssrCards = themed
        ? buildWeightedList(group.SSR, p.gold, themed.pool, themed.prob)
        : buildWeightedList(group.SSR, p.gold, null, 0)
    }
    groups.push({
      tier: 'SSR',
      label: 'SSR 级大师金卡',
      headlinerRate: p.gold,
      fillerRate: 0,
      cards: ssrCards,
    })
  }

  groups.push({
    tier: 'SR',
    label: srHead > 0 ? 'SR 级精英紫卡（主位 / 副位）' : 'SR 级精英紫卡（其余 2 张副位）',
    headlinerRate: srHead,
    fillerRate: 0.35,
    cards: byGrade.SR
      .slice()
      .sort((a, b) => b.ovr - a.ovr || a.id.localeCompare(b.id))
      .map(c => ({
        id: c.id,
        featured: false,
        rate: srHead / byGrade.SR.length,
        slot: srHead > 0 ? 'both' : 'filler',
      })),
  })

  groups.push({
    tier: 'R',
    label: 'R 级新锐蓝卡（其余 2 张副位）',
    headlinerRate: 0,
    fillerRate: 0.65,
    cards: byGrade.R
      .slice()
      .sort((a, b) => b.ovr - a.ovr || a.id.localeCompare(b.id))
      .map(c => ({
        id: c.id,
        featured: false,
        rate: 0,
        slot: 'filler',
      })),
  })

  const allIds = [...new Set(groups.flatMap(g => g.cards.map(c => c.id)))]
  return {
    pack,
    rates: { prism: p.prism, dark: p.dark, peak: p.peak, S: p.s, SSR: p.gold, SR: srHead, fillerSR: 0.35, fillerR: 0.65 },
    groups,
    allIds,
  }
}
