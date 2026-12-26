import type { PlayerAttributes, PlayerTraitId } from '../types'
import type { Club } from './club'
import { cards, type Card } from './pool'
import { ultimateRating } from './ratings'

type Path='strike'|'support'
type Progress={xp:number,path?:Path,boost?:number,legacy?:{lv:number,path?:Path},certified?:boolean}
export type Training=Record<string,Progress>
export const milestones=[100,240,420,600]
export const level=(xp:number)=>milestones.filter(n=>xp>=n).length
export const paths:Record<Path,string>={strike:'突破',support:'协防'}
export const specialties={
  决斗:['破点先锋','协防读局'],控场:['烟中反击','道具协同'],
  先锋:['跟枪补位','信息协同'],哨卫:['侧翼猎手','守点核心'],
}
function peak(base:string,trait:string,style:string,traits:PlayerTraitId[],stats:PlayerAttributes){
  const p=cards[base]!
  return {...p,id:'巅峰'+p.name,trait,style,traits,...stats,ovr:ultimateRating(stats)}
}
// 独立于普通 60 张。只复用本人照片和基础指挥，不进抽取、租借、SBC 或图鉴分母。
export const peaks=[
  peak('23洛杉矶Demon1','终局裁决','补枪与残局反应',['refrag_specialist','clutch_master'],
    {aim:99,gameSense:99,clutch:99,utility:91,composure:99}),
  peak('22伊斯坦布尔aspas','猎豹突袭','抢首接触，侧翼孤立击杀',['entry_aggro','lurker'],
    {aim:99,gameSense:98,clutch:96,utility:97,composure:99}),
  peak('24首尔ZmjjKK','极限狙击','经济允许时优先起大狙，首杀前持大狙射击与补枪各有加成。单决斗仍可能先入场。',['operator_ace','refrag_specialist'],
    {aim:99,gameSense:96,clutch:98,utility:95,composure:99}),
]
export const pinnacle=(id:string)=>peaks.find(p=>p.id===id)
export const edition=(id:string):Card|undefined=>cards[id]??pinnacle(id)
export const held=(c:Club,id:string)=>!!(Object.prototype.hasOwnProperty.call(cards,id)&&c.owned[id] || c.peak===id&&pinnacle(id))

const stats=['aim','gameSense','utility','clutch','composure'] as const
const growth=(p:Card)=>p.grade==='R'?3:p.grade==='SR'?2:1

// 旧档只保存经验和路线。用旧顺序重建升级当天已取得的属性下限。
function original(p:Card,lv:number,path?:Path):Card{
  const next={...p}
  const factor=growth(p)
  const strike=path==='strike', support=path==='support'
  const bonus=Math.max(0,lv-1)*factor
  const gains:PlayerAttributes={
    aim:lv*factor+(strike?bonus:0),gameSense:lv+(support?bonus:0),
    utility:support?bonus:0,clutch:strike?bonus:0,composure:lv,
  }
  for(const k of stats)add(next,k,gains[k])
  return {...next,ovr:ultimateRating(next)}
}

function add(next:Card,k:keyof PlayerAttributes,amount:number){
  const floor=next[k]
  next[k]=Math.min(99,next[k]+amount)
  while(next[k]>floor&&ultimateRating(next)>97)next[k]--
}

// 先为全部基础等级留足空间，再逐级分配独立专精点。晚选者获得同一条成长曲线。
function progression(p:Card,t:Progress):Card{
  const max=original(p,4)
  // 抗压是权重最小的一维。连一点都容不下时，将最后一点枪法预算留给专精。
  if(max.aim>p.aim&&ultimateRating({...max,composure:max.composure+1})>97)max.aim--
  const extra={...max}
  const next=t.legacy?original(p,t.legacy.lv,t.legacy.path):{...p}
  const lv=level(t.xp),factor=growth(p)
  for(let i=1;i<=lv;i++){
    if(i>=2&&t.path){
      if(t.path==='strike'){
        add(extra,'aim',factor)
        add(extra,'clutch',factor)
      }else{
        add(extra,'gameSense',factor)
        add(extra,'utility',factor)
        // 意识、道具已满的辅助选手练抗压，抗压也满则练残局。
        if(max.gameSense===99&&max.utility===99)add(extra,max.composure<99?'composure':'clutch',factor)
      }
    }
    if(t.legacy&&i<=t.legacy.lv)continue
    // 保留原来的前期增速，但不提前花掉后续等级的预算。
    const common=original(p,i),target=original(p,i,t.path)
    for(const k of stats){
      const wanted=Math.min(extra[k],Math.max(target[k],common[k]+extra[k]-max[k]))
      if(wanted>next[k])add(next,k,wanted-next[k])
    }
  }
  return {...next,ovr:ultimateRating(next)}
}
export function migrateTraining(training:Training):Training{
  const result={...training}
  for(const [id,t] of Object.entries(training)){
    const p=cards[id]
    if(!p)continue
    const lv=level(t.xp),old=original(p,lv,t.path),now=progression(p,t)
    if(stats.some(k=>old[k]>now[k]))result[id]={...t,legacy:{lv,path:t.path}}
  }
  return result
}
export function trained(id:string,training?:Training):Card{
  const t=training?.[id]
  return t&&cards[id]?progression(cards[id],t):edition(id)!
}
export function preview(id:string,t:Progress,path:Path){
  const current=progression(cards[id]!,t)
  const choice={...t,path,xp:Math.max(t.xp,240)}
  const after=progression(cards[id]!,choice)
  return {after,max:progression(cards[id]!,{...choice,xp:600}),gain:stats.some(k=>after[k]>current[k])}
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
  if(!canChoose(c,id,t)||!t.legacy||t.xp<600||preview(id,t,'strike').gain||preview(id,t,'support').gain)return c
  return {...c,training:{...c.training,[id]:{...t,certified:true}}}
}
export function develop(c:Club,lineup:string[],win:boolean,international:boolean,champion:boolean){
  const training={...c.training}
  for(const id of lineup){
    if(!cards[id])continue
    const t=training[id]??{xp:0}
    const boost=Math.max(0,Math.min(40*((c.owned[id]??1)-1),120)-(t.boost??0))
    training[id]={...t,xp:Math.min(600,t.xp+(win?120:100)+boost),boost:(t.boost??0)+boost}
  }
  return {training,played:(c.played??0)+1,wins:(c.wins??0)+Number(win),
    awayWins:(c.awayWins??0)+Number(win&&international),
    shards:(c.shards??0)+(win?3:2)+(champion?4:0)}
}
export function requirements(c:Club):[string,number,number][]{
  const masters=Object.entries(c.training??{}).filter(([id,t])=>held(c,id)&&t.xp>=600&&(t.path||t.certified)).length
  return [['完赛',c.played??0,24],['胜场',c.wins??0,8],['东京及以上胜场',c.awayWins??0,3],
    ['满级专精',masters,1],['冠军碎片',c.shards??0,72]]
}
export function fuse(c:Club,id:string):Club{
  if(c.peak||!pinnacle(id)||c.result||c.cup?.status==='active'||requirements(c).some(([,n,total])=>n<total))return c
  return {...c,peak:id,shards:c.shards!-72}
}

export function redeem(c:Club):Club{
  if(!c.peak||(c.shards??0)<30||c.result)return c
  return {...c,shards:c.shards!-30,stock:{...c.stock,elite:(c.stock.elite??0)+1}}
}
