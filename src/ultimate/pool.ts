import { profileFor } from './ratings'
// 典藏版评分仅用于本地收藏，与生涯的球员库和经济完全隔离。
export const roles = { 决斗: 'DUELIST', 控场: 'CONTROLLER', 先锋: 'INITIATOR', 哨卫: 'SENTINEL' }
export const regions = ['CN', 'AMERICAS', 'EMEA', 'PACIFIC'] as const
export type Region = typeof regions[number]
export type Grade = 'R'|'SR'|'SSR'|'S'
const events = {
  '24首尔':'2024-seoul', '23东京':'2023-tokyo', '23洛杉矶':'2023-losangeles',
  '22伊斯坦布尔':'2022-istanbul', '25曼谷':'2025-bangkok', '24马德里':'2024-madrid',
  '22雷克雅未克':'2022-reykjavik', '24上海':'2024-shanghai',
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
  ]),
]
export type Card = typeof pool[number]
export const cards:Record<string,Card> = Object.fromEntries(pool.map(c=>[c.id,c]))
export const peakIds = ['巅峰Demon1', '巅峰aspas', '巅峰ZmjjKK'] as const
export const packs = {
  basic: {name:'青训基础', cup:'CN 挑战杯', info:'保底 SR', peak:0, s:0.001, gold:0.01},
  league:{name:'联赛常规', cup:'联赛总决赛', info:'保底 SR', peak:0, s:0.01, gold:0.09},
  gold:{name:'国际赛金包', cup:'东京大师赛', info:'保底 SSR · 含巅峰 0.15%', peak:0.0015, s:0.035, gold:0.9635},
  elite:{name:'88+ 巅峰精选', cup:'全球邀请赛', info:'保底 88+ · 含巅峰 0.5%', peak:0.005, s:0.20, gold:0.795},
  la:{name:'23 洛杉矶', cup:'洛杉矶冠军赛', info:'主题 S 优先', peak:0, s:0.40, gold:0.60, event:'23洛杉矶'},
  seoul:{name:'24 首尔', cup:'首尔冠军赛', info:'主题 S 优先', peak:0, s:0.40, gold:0.60, event:'24首尔'},
  laWinner:{name:'23 洛杉矶 · 冠军',cup:'',info:'Demon1 22% · S 40%',peak:0,s:0.40,gold:0.60,event:'23洛杉矶'},
  seoulWinner:{name:'24 首尔 · 冠军',cup:'',info:'首尔 EDG 87.8% · S 40%',peak:0,s:0.40,gold:0.60,event:'24首尔'},
  demon:{name:'Demon1 专属', cup:'', info:'必出 96 S', peak:0, s:1, gold:0, target:'23洛杉矶Demon1'},
  legend:{name:'S 级巅峰精选',cup:'',info:'保底 SSR · 含巅峰 0.5%',peak:0.005,s:0.25,gold:0.745},
  king:{name:'ZmjjKK 专属', cup:'', info:'必出 96 S', peak:0, s:1, gold:0, target:'24首尔ZmjjKK'},
}
export type Pack = keyof typeof packs
export const packKeys = Object.keys(packs) as Pack[]
const groups = (grade:Grade)=>pool.filter(c=>c.grade===grade)
export const byGrade = {R:groups('R'),SR:groups('SR'),SSR:groups('SSR'),S:groups('S')}
// 初阶奖与循环兑换仍有红卡，但冠军核心只进精英、主题与专属包。
const regular=(list:Card[])=>list.filter(p=>p.ovr<95 && !['22伊斯坦布尔aspas','24首尔Smoggy'].includes(p.id))
const early={S:regular(byGrade.S),SSR:regular(byGrade.SSR)}
export function draw(pack: Pack, random=Math.random) {
  const p = packs[pack]
  const pick = (a:Card[])=>a[Math.floor(random()*a.length)]!.id
  const roll = random()
  const group=pack==='basic'||pack==='league'||pack==='gold'?early:byGrade
  const champion=pack==='laWinner'||pack==='seoulWinner'
  const star = p.peak && roll < p.peak
    ? peakIds[Math.floor(random()*peakIds.length)]!
    : champion ? pick(championPool(pack,roll<p.s,random()))
    : 'target' in p ? p.target
    : roll < p.peak + p.s
      ? pick('event' in p && random()<0.8 ? byGrade.S.filter(c=>c.event===p.event) : group.S)
      : pick(roll<p.peak+p.s+p.gold ? group.SSR : byGrade.SR)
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
