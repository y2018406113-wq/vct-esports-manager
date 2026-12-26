import type { PlayerAttributes, PlayerTraitId } from '../types'
import type { Club } from './club'
import { cards, type Card } from './pool'
import { ultimateRating } from './ratings'

type Path='strike'|'support'
export type Training=Record<string,{xp:number,path?:Path,boost?:number}>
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
  peak('24首尔ZmjjKK','极限狙击','优先起大狙，狙击首枪与补枪',['operator_ace','refrag_specialist'],
    {aim:99,gameSense:96,clutch:98,utility:95,composure:99}),
]
export const pinnacle=(id:string)=>peaks.find(p=>p.id===id)
export const edition=(id:string):Card|undefined=>cards[id]??pinnacle(id)
export const held=(c:Club,id:string)=>!!(Object.prototype.hasOwnProperty.call(cards,id)&&c.owned[id] || c.peak===id&&pinnacle(id))

export function trained(id:string,training?:Training):Card{
  const p=edition(id)!
  const t=training?.[id]
  if(!t||!cards[id])return p
  const lv=level(t.xp)
  const next={...p}
  const factor=p.grade==='R'?3:p.grade==='SR'?2:1
  const strike=t.path==='strike', support=t.path==='support'
  const bonus=Math.max(0,lv-1)*factor
  const gains:PlayerAttributes={
    aim:lv*factor+(strike?bonus:0),gameSense:lv+(support?bonus:0),
    utility:support?bonus:0,clutch:strike?bonus:0,composure:lv,
  }
  for(const k of Object.keys(gains) as (keyof PlayerAttributes)[]){
    next[k]=Math.min(99,next[k]+gains[k])
    while(ultimateRating(next)>97)next[k]--
  }
  return {...next,ovr:ultimateRating(next)}
}
export function specialize(c:Club,id:string,path:Path):Club{
  const t=c.training?.[id]
  if(!t||!cards[id]||!held(c,id)||level(t.xp)<2||t.path||!Object.prototype.hasOwnProperty.call(paths,path)||
     c.cup?.status==='active'&&c.cup.lineup.includes(id))return c
  return {...c,training:{...c.training,[id]:{...t,path}}}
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
  const masters=Object.entries(c.training??{}).filter(([id,t])=>held(c,id)&&t.xp>=600&&t.path).length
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
