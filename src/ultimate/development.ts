import { advance } from './missions'
import type { PlayerAttributes, PlayerTraitId } from '../types'
import type { Club } from './club'
import type { Tour } from './cup'
import { cards, pool, type Card, type Grade } from './pool'
import { ultimateRating } from './ratings'

type Path='strike'|'support'
type Progress={
  evo?:{stage:number,wins:number,series:boolean,moments?:string[]}
  xp:number
  path?:Path
  boost?:number
  legacy?:{lv:number,path?:Path}
  legacyFloor?:PlayerAttributes
  certified?:boolean
}
export type Training=Record<string,Progress>
export const milestones=[150,450,1200,2600]
export const MAX_XP=milestones[milestones.length-1]!
const legacyMilestones=[100,240,420,600]
export const GRADE_CAP:Record<Grade,number>={R:85,SR:90,SSR:95,S:97}
export const cardCap=(base:Card)=>Math.min(97,Math.max(base.ovr+1,GRADE_CAP[base.grade]))
export const level=(xp:number)=>milestones.filter(n=>xp>=n).length
export const paths:Record<Path,string>={strike:'突破',support:'协防'}
export const specialties={
  决斗:['破点先锋','协防读局'],控场:['烟中反击','道具协同'],
  先锋:['跟枪补位','信息协同'],哨卫:['侧翼猎手','守点核心'],
}
export const cupXp:Record<Tour,{win:number,loss:number}>={
  cn:{win:45,loss:12},
  tokyo:{win:65,loss:20},
  la:{win:85,loss:28},
  seoul:{win:110,loss:38},
  world:{win:140,loss:50},
}
export const cupShards:Record<Tour,{win:number,title:number,loss:number}>={
  cn:{win:1,title:2,loss:1},
  tokyo:{win:2,title:3,loss:1},
  la:{win:3,title:4,loss:1},
  seoul:{win:3,title:5,loss:1},
  world:{win:4,title:6,loss:1},
}
export const cupCoins:Record<Tour,{win:number,title:number,loss:number}>={
  cn:{win:180,title:160,loss:60},
  tokyo:{win:280,title:300,loss:90},
  la:{win:420,title:480,loss:130},
  seoul:{win:580,title:680,loss:180},
  world:{win:750,title:950,loss:240},
}
export const WELCOME_COINS=800
export const DUPLICATE_BOOST_STEP=30
export const DUPLICATE_BOOST_CAP=240
export const PEAK_DUP_SHARDS=120
export const DARK_SHARD_COST=400
export const DARK_DUP_SHARDS=200
export const DARK_DUP_COINS=2500
export const PRISMATIC_STARLIGHT_COST=100
export const PRISMATIC_MIN_DARK_MATTERS=6
export const PRISMATIC_DUP_STARLIGHT=35
export const PRISMATIC_DUP_COINS=5000
export const HELL_TRIAL_STAGE_IDS=['ch7-1','ch7-2','ch7-3','ch7-4'] as const
export const peakFusionTiers=[
  {played:60,wins:35,laPlusWins:15,masters:3,shards:180},
  {played:120,wins:70,laPlusWins:35,masters:8,shards:260},
  {played:200,wins:120,laPlusWins:65,masters:15,shards:360},
] as const

function peak(base:string,trait:string,style:string,traits:PlayerTraitId[],stats:PlayerAttributes){
  const p=cards[base]!
  return {...p,id:'巅峰'+p.name,baseId:base,trait,style,traits,...stats,ovr:ultimateRating(stats)}
}
// 独立于普通 96 张。复用本人照片和基础指挥，不进 SBC 或基础图鉴分母；极低概率可由金包/精选包直出。
export const peaks=[
  peak('23洛杉矶Demon1','终局裁决','补枪与残局反应',['refrag_specialist','clutch_master'],
    {aim:99,gameSense:99,clutch:99,utility:91,composure:99}),
  peak('22伊斯坦布尔aspas','猎豹突袭','抢首接触与残局收割全面拉满',['entry_aggro','clutch_master'],
    {aim:99,gameSense:98,clutch:98,utility:95,composure:99}),
  peak('24首尔ZmjjKK','决胜锋芒','抢首接触与极速补枪全面压制',['entry_aggro','refrag_specialist'],
    {aim:99,gameSense:98,clutch:99,utility:94,composure:99}),
]

function darkCard(
  base:string,
  trait:string,
  style:string,
  traits:PlayerTraitId[],
  stats:PlayerAttributes,
  iglOverride?:{iglReading:number,iglCalling:number},
){
  const p=cards[base]!
  const id='黑卡·'+p.name
  return {
    ...p,
    id,
    baseId:base,
    trait,
    style,
    traits,
    ...stats,
    ...(iglOverride??{}),
    image:'dm:'+id,
    ovr:ultimateRating(stats),
  }
}
// 12 张原创「暗物质黑卡（DARK MATTER）」：四大赛区各 3 张，纯黑曜石几何视觉（零实拍照片），不计入 96 卡基础图鉴分母，好友联机禁用。
export const darkMatters=[
  darkCard('23洛杉矶Demon1','暗物质裁决','暗物质决斗核心 · 破点压枪与残局收割双绝',['entry_aggro','clutch_master'],
    {aim:99,gameSense:99,clutch:99,utility:97,composure:99}),
  darkCard('24首尔ZmjjKK','暗物质狙神','暗物质突击王牌 · 极速首杀与无缝补枪统治',['entry_aggro','refrag_specialist'],
    {aim:99,gameSense:99,clutch:99,utility:96,composure:99}),
  darkCard('22伊斯坦布尔aspas','暗物质猎豹','暗物质全图收割 · 极限爆发与终局冷血控场',['entry_aggro','clutch_master'],
    {aim:99,gameSense:99,clutch:99,utility:97,composure:99}),
  darkCard('23东京Chronicle','暗物质基石','暗物质全能先锋 · 道具协同与多杀收割拉满',['refrag_specialist','clutch_master'],
    {aim:97,gameSense:99,clutch:98,utility:99,composure:99}),
  darkCard('23东京Boaster','暗物质统帅','99 顶级暗物质 IGL · 控图指挥与抗压防翻盘顶峰',['clutch_master','refrag_specialist'],
    {aim:96,gameSense:99,clutch:98,utility:99,composure:99},{iglReading:99,iglCalling:99}),
  darkCard('25曼谷CHICHOO','暗物质残局','暗物质铁血哨卫 · 单防断后与残局逆转之王',['lurker','clutch_master'],
    {aim:97,gameSense:99,clutch:99,utility:97,composure:99}),
  darkCard('24马德里TenZ','暗物质瞬影','暗物质灵动控场 · 极速瞬影拉枪与道具协同兼备',['entry_aggro','clutch_master'],
    {aim:99,gameSense:98,clutch:99,utility:99,composure:99}),
  darkCard('24上海t3xture','暗物质裂刃','太平洋暗物质枪王 · 撕裂防线与高频多杀主宰',['entry_aggro','refrag_specialist'],
    {aim:99,gameSense:99,clutch:99,utility:96,composure:99}),
  darkCard('23东京Leo','暗物质天眼','暗物质全图信息神 · 零失误道具支援与残局冰血',['refrag_specialist','clutch_master'],
    {aim:98,gameSense:99,clutch:99,utility:99,composure:99}),
  darkCard('24首尔Meteor','暗物质陨星','暗物质进攻哨王牌 · 单走破局与边路铁壁兼修',['lurker','clutch_master'],
    {aim:98,gameSense:98,clutch:98,utility:96,composure:99}),
  darkCard('24首尔Smoggy','暗物质孤烟','CN 暗物质控场核心 · 烟中残局与稳健补枪双顶峰',['clutch_master','refrag_specialist'],
    {aim:97,gameSense:99,clutch:99,utility:99,composure:98}),
  darkCard('24上海Munchkin','暗物质铁律','99 太平洋暗物质顶指 · 铁血纪律与临场读局大师',['clutch_master','refrag_specialist'],
    {aim:96,gameSense:99,clutch:98,utility:99,composure:99},{iglReading:99,iglCalling:99}),
]

function prismaticCard(
  base:string,
  darkMatterId:string,
  trait:string,
  style:string,
  traits:PlayerTraitId[],
  stats:PlayerAttributes,
  iglOverride?:{iglReading:number,iglCalling:number},
){
  const p=cards[base]!
  const id='彩卡·'+p.name
  return {
    ...p,
    id,
    baseId:base,
    darkMatterId,
    trait,
    style,
    traits,
    ...stats,
    ...(iglOverride??{}),
    image:'pr:'+id,
    ovr:ultimateRating(stats),
  }
}
// 首批 4 张最高稀有度「幻彩永恒 · PRISMATIC」彩卡（四赛区 × 四位置各 1，OVR 100，纯几何全息棱镜，不可交易，好友联机禁用）。
export const prismatics=[
  prismaticCard('24首尔ZmjjKK','黑卡·ZmjjKK','永恒狙神','幻彩永恒 CN 决斗真神 · 极致大狙首杀与关键局统治（永恒光环）',['entry_aggro','clutch_master','big_game'],
    {aim:101,gameSense:100,clutch:101,utility:98,composure:101},{iglReading:86,iglCalling:82}),
  prismaticCard('23东京Chronicle','黑卡·Chronicle','永恒三冠王','幻彩永恒 EMEA 先锋真神 · 三冠全能道具与残局零短板（永恒光环）',['refrag_specialist','clutch_master','big_game'],
    {aim:100,gameSense:101,clutch:100,utility:101,composure:101},{iglReading:90,iglCalling:88}),
  prismaticCard('24马德里TenZ','黑卡·TenZ','永恒瞬影','幻彩永恒 AMERICAS 控场真神 · 瞬影突破与烟幕掌控巅峰（永恒光环）',['entry_aggro','clutch_master','big_game'],
    {aim:100,gameSense:100,clutch:101,utility:100,composure:101},{iglReading:84,iglCalling:81}),
  prismaticCard('24首尔Meteor','黑卡·Meteor','永恒陨星','幻彩永恒 PACIFIC 哨卫真神 · 双冠进攻哨单防与绝境逆转（永恒光环）',['lurker','clutch_master','big_game'],
    {aim:100,gameSense:101,clutch:101,utility:99,composure:101},{iglReading:82,iglCalling:80}),
]
export const pinnacle=(id:string)=>peaks.find(p=>p.id===id)
export const darkMatter=(id:string)=>darkMatters.find(p=>p.id===id)
export const prismatic=(id:string)=>prismatics.find(p=>p.id===id)
export const isPrismatic=(id:string)=>Boolean(prismatic(id))
export const isSupreme=(id:string)=>Boolean(pinnacle(id)||darkMatter(id)||prismatic(id))
export const peakMotherId=(id:string)=>pinnacle(id)?.baseId
export const edition=(id:string):Card|undefined=>cards[id]??pinnacle(id)??darkMatter(id)??prismatic(id)

export const draftPrice=(id:string)=>isSupreme(id)?5:({R:1,SR:2,SSR:3,S:4})[edition(id)!.grade]
export function ownedPeaks(c:Club):string[]{
  const list=c.peaksOwned??(c.peak?[c.peak]:[])
  return [...new Set(list.filter(id=>!!pinnacle(id)))]
}
export function fusedPeaks(c:Club):string[]{
  const list=c.peaksFused??(c.peak?[c.peak]:[])
  return [...new Set(list.filter(id=>!!pinnacle(id)))]
}
export function ownedDarkMatters(c:Club):string[]{
  const list=c.darkOwned??[]
  return [...new Set(list.filter(id=>!!darkMatter(id)))]
}
export function ownedPrismatics(c:Club):string[]{
  const list=c.prismaticOwned??[]
  return [...new Set(list.filter(id=>!!prismatic(id)))]
}
export const hasPeak=(c:Club,id:string)=>ownedPeaks(c).includes(id)
export const hasDarkMatter=(c:Club,id:string)=>ownedDarkMatters(c).includes(id)
export const hasPrismatic=(c:Club,id:string)=>ownedPrismatics(c).includes(id)
export const held=(c:Club,id:string)=>!!(Object.prototype.hasOwnProperty.call(cards,id)&&c.owned[id] || hasPeak(c,id) || hasDarkMatter(c,id) || hasPrismatic(c,id))
export const hasAnyBaseVersion=(c:Club,playerName:string)=>pool.some(p=>p.name===playerName&&(c.owned[p.id]||0)>0)
export const hasClearedHellTrials=(c:Club)=>HELL_TRIAL_STAGE_IDS.every(sid=>(c.campaigns?.cleared??[]).includes(sid))
export function canCraftDarkMatter(c:Club,id:string):string{
  const target=darkMatter(id)
  if(!target)return '未知暗物质黑卡'
  if(c.result)return '请先完成当前开包结算'
  if(hasDarkMatter(c,id))return '已收藏该暗物质黑卡'
  if(!hasAnyBaseVersion(c,target.name))return '需先持有 '+target.name+' 任意基础版卡牌后方可定向兑换'
  if((c.darkShards??0)<DARK_SHARD_COST)return '暗物质碎片不足（需 '+DARK_SHARD_COST+' 碎片）'
  return ''
}
export function craftDarkMatter(c:Club,id:string):Club{
  if(canCraftDarkMatter(c,id))return c
  return {
    ...c,
    darkShards:(c.darkShards??0)-DARK_SHARD_COST,
    darkOwned:[...ownedDarkMatters(c),id],
  }
}
export function prismaticRequirements(c:Club,id:string):[string,number,number][]{
  const target=prismatic(id)
  if(!target)return []
  const dmOwned=ownedDarkMatters(c)
  const hellDone=HELL_TRIAL_STAGE_IDS.filter(sid=>(c.campaigns?.cleared??[]).includes(sid)).length
  return [
    ['持有对应暗物质 '+target.darkMatterId,hasDarkMatter(c,target.darkMatterId)?1:0,1],
    ['累计收藏暗物质黑卡',dmOwned.length,PRISMATIC_MIN_DARK_MATTERS],
    ['通关第 7 章炼狱试炼 BO5',hellDone,HELL_TRIAL_STAGE_IDS.length],
    ['消耗永恒星辉',c.prismaticShards??0,PRISMATIC_STARLIGHT_COST],
  ]
}
export function canCraftPrismatic(c:Club,id:string):string{
  const target=prismatic(id)
  if(!target)return '未知幻彩永恒彩卡'
  if(c.result)return '请先完成当前开包结算'
  if(hasPrismatic(c,id))return '已收藏该幻彩永恒彩卡'
  if(!hasDarkMatter(c,target.darkMatterId))return '需先持有对应暗物质 '+target.darkMatterId
  if(ownedDarkMatters(c).length<PRISMATIC_MIN_DARK_MATTERS)return '需先集齐至少 '+PRISMATIC_MIN_DARK_MATTERS+' 张不同暗物质黑卡（当前 '+ownedDarkMatters(c).length+'/'+PRISMATIC_MIN_DARK_MATTERS+'）'
  if(!hasClearedHellTrials(c))return '需先通关传奇战役第 7 章「炼狱试炼」全部 4 关 BO5'
  if((c.prismaticShards??0)<PRISMATIC_STARLIGHT_COST)return '永恒星辉不足（需 '+PRISMATIC_STARLIGHT_COST+' 枚）'
  return ''
}
export function craftPrismatic(c:Club,id:string):Club{
  if(canCraftPrismatic(c,id))return c
  return {
    ...c,
    prismaticShards:(c.prismaticShards??0)-PRISMATIC_STARLIGHT_COST,
    prismaticOwned:[...ownedPrismatics(c),id],
  }
}
export const isMastered=(c:Club,id:string)=>{
  const t=c.training?.[id]
  return !!(cards[id]&&c.owned[id]&&t&&t.xp>=MAX_XP&&(t.path||t.certified))
}

const stats=['aim','gameSense','utility','clutch','composure'] as const
const growth=(p:Card)=>p.grade==='R'?3:p.grade==='SR'?2:1

function add(next:Card,k:keyof PlayerAttributes,amount:number,cap=97){
  const floor=next[k]
  next[k]=Math.min(99,next[k]+amount)
  while(next[k]>floor&&ultimateRating(next)>cap)next[k]--
}

// 用指定上限计算基础/专精各等级目标属性。
function original(p:Card,lv:number,path?:Path,cap=97):Card{
  const next={...p}
  const factor=growth(p)
  const strike=path==='strike', support=path==='support'
  const bonus=Math.max(0,lv-1)*factor
  const gains:PlayerAttributes={
    aim:lv*factor+(strike?bonus:0),gameSense:lv+(support?bonus:0),
    utility:support?bonus:0,clutch:strike?bonus:0,composure:lv,
  }
  for(const k of stats)add(next,k,gains[k],cap)
  return {...next,ovr:ultimateRating(next)}
}

// Beta 2.1 (v2) 算法，仅用于旧档迁移时精确还原迁移前的已得属性下限。
function progressionV2(p:Card,t:Progress):Card{
  const max=original(p,4,undefined,97)
  if(max.aim>p.aim&&ultimateRating({...max,composure:max.composure+1})>97)max.aim--
  const extra={...max}
  const next=t.legacy?original(p,t.legacy.lv,t.legacy.path,97):{...p}
  const lv=legacyMilestones.filter(n=>t.xp>=n).length,factor=growth(p)
  for(let i=1;i<=lv;i++){
    if(i>=2&&t.path){
      if(t.path==='strike'){
        add(extra,'aim',factor,97)
        add(extra,'clutch',factor,97)
      }else{
        add(extra,'gameSense',factor,97)
        add(extra,'utility',factor,97)
        if(max.gameSense===99&&max.utility===99)add(extra,max.composure<99?'composure':'clutch',factor,97)
      }
    }
    if(t.legacy&&i<=t.legacy.lv)continue
    const common=original(p,i,undefined,97),target=original(p,i,t.path,97)
    for(const k of stats){
      const wanted=Math.min(extra[k],Math.max(target[k],common[k]+extra[k]-max[k]))
      if(wanted>next[k])add(next,k,wanted-next[k],97)
    }
  }
  return {...next,ovr:ultimateRating(next)}
}

function remapLegacyXp(xp:number):number{
  if(xp<=0)return 0
  if(xp>=legacyMilestones[3]!)return MAX_XP
  const oldPts=[0,...legacyMilestones]
  const newPts=[0,...milestones]
  for(let i=0;i<4;i++){
    if(xp<=oldPts[i+1]!){
      const ratio=(xp-oldPts[i]!)/(oldPts[i+1]!-oldPts[i]!)
      return Math.round(newPts[i]!+ratio*(newPts[i+1]!-newPts[i]!))
    }
  }
  return MAX_XP
}

// 先为全部基础等级留足空间，再逐级分配独立专精点。分稀有度封顶且确保 60 卡全路径零回落、零无效专精。
function progression(p:Card,t:Progress):Card{
  const baseCap=cardCap(p)
  const cap=t.legacyFloor?Math.max(baseCap,ultimateRating(t.legacyFloor)):baseCap
  const floorCard:Card=t.legacyFloor
    ? {...p,...t.legacyFloor,ovr:ultimateRating(t.legacyFloor)}
    : t.legacy?original(p,t.legacy.lv,t.legacy.path,cap):{...p}
  const max={...floorCard}
  const fullPlain=original(p,4,undefined,cap)
  for(const k of stats)if(fullPlain[k]>max[k])add(max,k,fullPlain[k]-max[k],cap)
  // 若普通满级已触顶（不以 99 截断，仅测量是否还有最轻量加点权重空间），预留至少 1 点属性空间（绝不低于 floorCard）。
  if(ultimateRating({...max,composure:max.composure+1})>cap ||
     ultimateRating({...max,gameSense:max.gameSense+1})>cap){
    for(const k of ['aim','gameSense','clutch','utility','composure'] as const){
      if(max[k]>floorCard[k]){max[k]--;break}
    }
  }
  const extra={...max}
  const next={...floorCard}
  const lv=level(t.xp),factor=growth(p)
  for(let i=1;i<=lv;i++){
    if(i>=2&&t.path){
      if(t.path==='strike'){
        add(extra,'aim',factor,cap)
        add(extra,'clutch',factor,cap)
        if(max.aim===99&&max.clutch===99)add(extra,max.composure<99?'composure':'gameSense',factor,cap)
      }else{
        add(extra,'gameSense',factor,cap)
        add(extra,'utility',factor,cap)
        // 意识、道具已满的辅助选手练抗压，抗压也满则练残局。
        if(max.gameSense===99&&max.utility===99)add(extra,max.composure<99?'composure':'clutch',factor,cap)
      }
    }
    if(t.legacy&&i<=t.legacy.lv&&!t.legacyFloor)continue
    const common=original(p,i,undefined,cap),target=original(p,i,t.path,cap)
    for(const k of stats){
      const plainTarget=Math.min(max[k],common[k])
      const specTarget=t.path?Math.min(extra[k],Math.max(target[k],plainTarget+extra[k]-max[k])):plainTarget
      if(specTarget>next[k])add(next,k,specTarget-next[k],cap)
    }
  }
  return {...next,ovr:ultimateRating(next)}
}

export function migrateTraining(training:Training,fromVersion?:number):Training{
  const result:Training={}
  for(const [id,t] of Object.entries(training)){
    const p=cards[id]
    if(!p){result[id]=t;continue}
    const oldLv=legacyMilestones.filter(n=>t.xp>=n).length
    const prev=fromVersion===2?progressionV2(p,t):original(p,oldLv,t.path,97)
    const mappedXp=remapLegacyXp(t.xp)
    const migrated:Progress={...t,xp:mappedXp}
    const now=progression(p,migrated)
    if(stats.some(k=>prev[k]>now[k])||prev.ovr>now.ovr){
      migrated.legacy=t.legacy??{lv:oldLv,path:t.path}
      migrated.legacyFloor={
        aim:prev.aim,gameSense:prev.gameSense,utility:prev.utility,clutch:prev.clutch,composure:prev.composure,
      }
    }
    result[id]=migrated
  }
  return result
}

export const evoCaps={R:91,SR:94,SSR:96,S:97}
export function activateEvo(c:Club,id:string):Club{
  if(c.evoTarget||!c.owned[id]||!cards[id]||cards[id].grade==='S'||c.training?.[id]?.evo||c.cup?.status==='active'||(c.campaignRun&&!c.campaignRun.settled))return c
  return {...c,evoTarget:id,training:{...c.training,[id]:{xp:0,...c.training?.[id],evo:{stage:0,wins:0,series:false}}}}
}
// 仅由已核实终场的胜局调用。第 II 阶要求在第 I 阶完成后再赢国际场。
export function evoWin(c:Club,lineup:string[],international:boolean,bestOf:number,result?:string):Club{
  const id=c.evoTarget,t=id&&c.training?.[id]
  if(!id||!t||!t.evo||!lineup.includes(id))return c
  const wins=t.evo.wins+1,series=t.evo.series||bestOf>=3
  const old=t.evo.stage
  const stage=old+Number(old===0?wins>=2:old===1?international:wins>=5&&series)
  const moments=result&&stage>old?[...t.evo.moments??[],result]:t.evo.moments
  return {...c,evoTarget:stage===3?undefined:id,training:{...c.training,[id]:{...t,evo:{stage,wins,series,moments}}}}
}
function evolved(p:Card,t:Progress){
  const stage=t.evo?.stage
  if(!stage)return p
  const cap=Math.max(p.ovr,evoCaps[p.grade])
  const next={...p}
  for(let i=0;i<(stage===1?2:stage===2?4:99)&&ultimateRating(next)<cap;i++){
    for(const k of stats)add(next,k,1,cap)
  }
  return {...next,ovr:ultimateRating(next)}
}
export function trained(id:string,training?:Training):Card{
  const t=training?.[id]
  return t&&cards[id]?evolved(progression(cards[id],t),t):edition(id)!
}
export function preview(id:string,t:Progress,path:Path){
  const current=progression(cards[id]!,t)
  const choice={...t,path,xp:Math.max(t.xp,milestones[1]!)}
  const after=progression(cards[id]!,choice)
  return {after:evolved(after,t),max:evolved(progression(cards[id]!,{...choice,xp:MAX_XP}),t),gain:stats.some(k=>after[k]>current[k])}
}
function canChoose(c:Club,id:string,t?:Progress):t is Progress{
  return !!(t&&cards[id]&&held(c,id)&&level(t.xp)>=2&&!t.path&&!t.certified&&
    !(c.cup?.status==='active'&&c.cup.lineup.includes(id)))
}
export function specialize(c:Club,id:string,path:Path):Club{
  const t=c.training?.[id]
  if(!canChoose(c,id,t)||!Object.prototype.hasOwnProperty.call(paths,path)||!preview(id,t,path).gain)return c
  return {...c,missions:advance(c,'train'),training:{...c.training,[id]:{...t,path}}}
}
export function certify(c:Club,id:string):Club{
  const t=c.training?.[id]
  if(!canChoose(c,id,t)||!(t.legacy||t.legacyFloor)||t.xp<MAX_XP||preview(id,t,'strike').gain||preview(id,t,'support').gain)return c
  return {...c,missions:advance(c,'train'),training:{...c.training,[id]:{...t,certified:true}}}
}
export function matchRewards(tour:Tour,win:boolean,champion:boolean,bestOf:1|3|5=1){
  const xpRate=cupXp[tour]
  const shardRate=cupShards[tour]
  const coinRate=cupCoins[tour]
  const baseXp=win?xpRate.win:xpRate.loss
  const xpGain=win&&bestOf===5?Math.round(baseXp*1.25):baseXp
  const shardGain=(win?shardRate.win:shardRate.loss)+(champion?shardRate.title+(bestOf===5?1:0):0)
  const baseCoins=win?coinRate.win:coinRate.loss
  const winCoins=win&&bestOf===5?Math.round(baseCoins*1.3):baseCoins
  const coinGain=winCoins+(champion?coinRate.title:0)
  return {xpGain,shardGain,coinGain}
}
export function develop(c:Club,lineup:string[],win:boolean,tour:Tour='cn',champion=false,bestOf:1|3|5=1){
  const training={...c.training}
  const {xpGain,shardGain,coinGain}=matchRewards(tour,win,champion,bestOf)
  for(const id of lineup){
    if(!cards[id])continue
    const t=training[id]??{xp:0}
    const boost=Math.max(0,Math.min(DUPLICATE_BOOST_STEP*((c.owned[id]??1)-1),DUPLICATE_BOOST_CAP)-(t.boost??0))
    training[id]={...t,xp:Math.min(MAX_XP,t.xp+xpGain+boost),boost:(t.boost??0)+boost}
  }
  const international=tour!=='cn'
  const laPlus=tour==='la'||tour==='seoul'||tour==='world'
  return {
    training,
    played:(c.played??0)+1,
    wins:(c.wins??0)+Number(win),
    awayWins:(c.awayWins??0)+Number(win&&international),
    laPlusWins:(c.laPlusWins??0)+Number(win&&laPlus),
    shards:(c.shards??0)+shardGain,
    coins:(c.coins??0)+coinGain,
  }
}
export function fusionTier(c:Club){
  const count=fusedPeaks(c).length
  return peakFusionTiers[Math.min(count,peakFusionTiers.length-1)]!
}
export function requirements(c:Club,targetPeakId?:string):[string,number,number][]{
  const tier=fusionTier(c)
  const masters=Object.keys(c.training??{}).filter(id=>isMastered(c,id)).length
  const rows:[string,number,number][]=[
    ['完赛',c.played??0,tier.played],
    ['胜场',c.wins??0,tier.wins],
    ['洛杉矶及以上胜场',c.laPlusWins??0,tier.laPlusWins],
    ['满级专精',masters,tier.masters],
    ['冠军碎片',c.shards??0,tier.shards],
  ]
  if(targetPeakId){
    const mother=peakMotherId(targetPeakId)
    if(mother)rows.push(['母卡 '+mother+' Lv.4 满级专精',isMastered(c,mother)?1:0,1])
  }
  return rows
}
export function fuse(c:Club,id:string):Club{
  const target=pinnacle(id)
  if(!target||hasPeak(c,id)||fusedPeaks(c).includes(id)||fusedPeaks(c).length>=peaks.length)return c
  if(c.result||c.cup?.status==='active')return c
  if(requirements(c,id).some(([,n,total])=>n<total))return c
  const tier=fusionTier(c)
  const nextOwned=[...ownedPeaks(c),id]
  const nextFused=[...fusedPeaks(c),id]
  return {
    ...c,
    peak:nextOwned[0],
    peaksOwned:nextOwned,
    peaksFused:nextFused,
    shards:(c.shards??0)-tier.shards,
  }
}

export function redeem(c:Club):Club{
  if(!ownedPeaks(c).length||(c.shards??0)<30||c.result)return c
  return {...c,shards:c.shards!-30,stock:{...c.stock,elite:(c.stock.elite??0)+1}}
}
