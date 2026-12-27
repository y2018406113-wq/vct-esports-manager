import type { PlayerAttributes, PlayerTraitId } from '../types'
import type { Club } from './club'
import type { Tour } from './cup'
import { cards, type Card, type Grade } from './pool'
import { ultimateRating } from './ratings'

type Path='strike'|'support'
type Progress={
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
export const DUPLICATE_BOOST_STEP=30
export const DUPLICATE_BOOST_CAP=240
export const PEAK_DUP_SHARDS=120
export const peakFusionTiers=[
  {played:60,wins:35,laPlusWins:15,masters:3,shards:180},
  {played:120,wins:70,laPlusWins:35,masters:8,shards:260},
  {played:200,wins:120,laPlusWins:65,masters:15,shards:360},
] as const

function peak(base:string,trait:string,style:string,traits:PlayerTraitId[],stats:PlayerAttributes){
  const p=cards[base]!
  return {...p,id:'巅峰'+p.name,baseId:base,trait,style,traits,...stats,ovr:ultimateRating(stats)}
}
// 独立于普通 60 张。复用本人照片和基础指挥，不进 SBC 或 60 卡图鉴分母；极低概率可由金包/精选包直出。
export const peaks=[
  peak('23洛杉矶Demon1','终局裁决','补枪与残局反应',['refrag_specialist','clutch_master'],
    {aim:99,gameSense:99,clutch:99,utility:91,composure:99}),
  peak('22伊斯坦布尔aspas','猎豹突袭','抢首接触与残局收割全面拉满',['entry_aggro','clutch_master'],
    {aim:99,gameSense:98,clutch:98,utility:95,composure:99}),
  peak('24首尔ZmjjKK','决胜锋芒','抢首接触与极速补枪全面压制',['entry_aggro','refrag_specialist'],
    {aim:99,gameSense:98,clutch:99,utility:94,composure:99}),
]
export const pinnacle=(id:string)=>peaks.find(p=>p.id===id)
export const peakMotherId=(id:string)=>pinnacle(id)?.baseId
export const edition=(id:string):Card|undefined=>cards[id]??pinnacle(id)

export function ownedPeaks(c:Club):string[]{
  const list=c.peaksOwned??(c.peak?[c.peak]:[])
  return [...new Set(list.filter(id=>!!pinnacle(id)))]
}
export function fusedPeaks(c:Club):string[]{
  const list=c.peaksFused??(c.peak?[c.peak]:[])
  return [...new Set(list.filter(id=>!!pinnacle(id)))]
}
export const hasPeak=(c:Club,id:string)=>ownedPeaks(c).includes(id)
export const held=(c:Club,id:string)=>!!(Object.prototype.hasOwnProperty.call(cards,id)&&c.owned[id] || hasPeak(c,id))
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

export function trained(id:string,training?:Training):Card{
  const t=training?.[id]
  return t&&cards[id]?progression(cards[id],t):edition(id)!
}
export function preview(id:string,t:Progress,path:Path){
  const current=progression(cards[id]!,t)
  const choice={...t,path,xp:Math.max(t.xp,milestones[1]!)}
  const after=progression(cards[id]!,choice)
  return {after,max:progression(cards[id]!,{...choice,xp:MAX_XP}),gain:stats.some(k=>after[k]>current[k])}
}
function canChoose(c:Club,id:string,t?:Progress):t is Progress{
  return !!(t&&cards[id]&&held(c,id)&&level(t.xp)>=2&&!t.path&&!t.certified&&
    !(c.cup?.status==='active'&&c.cup.lineup.includes(id)))
}
export function specialize(c:Club,id:string,path:Path):Club{
  const t=c.training?.[id]
  if(!canChoose(c,id,t)||!Object.prototype.hasOwnProperty.call(paths,path)||!preview(id,t,path).gain)return c
  return {...c,training:{...c.training,[id]:{...t,path}}}
}
export function certify(c:Club,id:string):Club{
  const t=c.training?.[id]
  if(!canChoose(c,id,t)||!(t.legacy||t.legacyFloor)||t.xp<MAX_XP||preview(id,t,'strike').gain||preview(id,t,'support').gain)return c
  return {...c,training:{...c.training,[id]:{...t,certified:true}}}
}
export function matchRewards(tour:Tour,win:boolean,champion:boolean,bestOf:1|3|5=1){
  const xpRate=cupXp[tour]
  const shardRate=cupShards[tour]
  const baseXp=win?xpRate.win:xpRate.loss
  const xpGain=win&&bestOf===5?Math.round(baseXp*1.25):baseXp
  const shardGain=(win?shardRate.win:shardRate.loss)+(champion?shardRate.title+(bestOf===5?1:0):0)
  return {xpGain,shardGain}
}
export function develop(c:Club,lineup:string[],win:boolean,tour:Tour='cn',champion=false,bestOf:1|3|5=1){
  const training={...c.training}
  const {xpGain,shardGain}=matchRewards(tour,win,champion,bestOf)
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
