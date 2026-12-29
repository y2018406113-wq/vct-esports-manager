import type { Club } from './club'

export const missions = [
  {id:'match',label:'完成一场杯赛或战役',target:1,reward:'600 VC',coins:600},
  {id:'packs',label:'拆开任意两包',target:2,reward:'500 VC',coins:500},
  {id:'train',label:'完成专精、结业或地图特训',target:1,reward:'常规赛包 ×1',coins:0},
  {id:'wins',label:'赢下五场杯赛或战役',target:5,reward:'2,500 VC · 暗物质碎片 ×3',coins:2500},
  {id:'stages',label:'通关两个不同关卡或夺冠一次',target:2,reward:'国际大师包 ×1 · 暗物质碎片 ×5 · 永恒星辉 ×8',coins:0},
  {id:'trade',label:'购卡、挂牌或快卖一次',target:1,reward:'1,500 VC',coins:1500},
] as const
type Id = typeof missions[number]['id']
export interface Missions {
  day:string
  week:string
  progress:Record<Id,number>
  cleared:string[]
  claimed:Id[]
}

export function currentMissions(c:Club, now=new Date()):Missions {
  const monday=new Date(now)
  monday.setDate(now.getDate()-(now.getDay()+6)%7)
  const day=now.toDateString(), week=monday.toDateString()
  const old=c.missions
  const progress={match:0,packs:0,train:0,wins:0,stages:0,trade:0}
  const claimed:Id[]=[]
  missions.forEach(({id},i)=>{
    if(old && (i<3?old.day===day:old.week===week)){
      progress[id]=old.progress[id]
      if(old.claimed.includes(id))claimed.push(id)
    }
  })
  return {day,week,progress,cleared:old?.week===week?[...old.cleared]:[],claimed}
}

export function advance(c:Club, event:'train'|'trade'|{packs:number}|{won:boolean,stage?:string,champion?:boolean}):Missions {
  const m=currentMissions(c), p=m.progress
  if(typeof event==='string')p[event]=1
  else if('packs' in event)p.packs=Math.min(2,p.packs+event.packs)
  else {
    p.match=1
    if(event.won){
      p.wins=Math.min(5,p.wins+1)
      if(event.stage && !m.cleared.includes(event.stage))m.cleared.push(event.stage)
      p.stages=event.champion?2:Math.max(p.stages,Math.min(2,m.cleared.length))
    }
  }
  return m
}

export function claimable(m:Missions){
  return missions.filter(({id,target})=>m.progress[id]>=target&&!m.claimed.includes(id))
}

export function claimMissions(c:Club, only?:Id):Club {
  const m=currentMissions(c)
  const rewards=claimable(m).filter(({id})=>!only||only===id)
  if(!rewards.length)return c
  const stock={...c.stock}
  let coins=c.coins??0, darkShards=c.darkShards??0, prismaticShards=c.prismaticShards??0
  for(const reward of rewards){
    const {id}=reward
    m.claimed.push(id)
    coins+=reward.coins
    if(id==='train')stock.league=(stock.league??0)+1
    if(id==='wins')darkShards+=3
    if(id==='stages'){stock.gold=(stock.gold??0)+1;darkShards+=5;prismaticShards+=8}
  }
  return {...c,missions:m,stock,coins,darkShards,prismaticShards}
}
