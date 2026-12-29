import { evoWin } from './development'
import { activeCampaign } from './campaignState'
import { advance } from './missions'
import type { MatchPreparation, SerializedLiveMatchState, TeamSide } from '../types'
import type { SimulationSnapshot } from '../engine/SimulationLoop'
import { bonds, buildUltimateTeamMatchPayload, type Club } from './club'
import type { Pack } from './pool'
import { cnIssue } from './eligibility'
import { prepareTeam } from './pressure'
import { develop, level as cardLevel, MAX_XP, type Training } from './development'
import { isValidLineup, earnedThemeStamps, restoreTrialSquad } from './challenges'
import { recordSeriesLegacy } from './legacy'
import { applyMapMasteryFromMatch, type ClubMapMastery } from './mapMastery'
import { settleMarketAfterMatch } from './market'
import { buildSide } from './roster'

export const opponents=[
  {name:'新锐',ids:['whzy','Knight','heybay','yosemite','Biank']},
  {name:'先锋',ids:['Life','FengF','Lysoar','Biank','Knight']},
  {name:'星火',ids:['Life','FengF','Lysoar','Biank','24首尔CHICHOO']},
]
export type Tour='cn'|'tokyo'|'la'|'seoul'|'world'
type Tournament={name:string,tag:string,field:typeof opponents,bonus:Pack[],reward?:Pack}
export const stages=['八强赛','半决赛','总决赛']
export const order:Tour[]=['cn','tokyo','la','seoul','world']
export const tours:Record<Tour,Tournament>={
  cn:{name:'CN 挑战杯',tag:'CN CHALLENGE',field:opponents,bonus:['basic','league','league']},
  tokyo:{name:'东京大师赛',tag:'MASTERS TOKYO',bonus:['gold','elite'],field:[
    {name:'疾风',ids:['Wo0t','Karon','trent','leaf','Lakia']},
    {name:'破晓',ids:['Jinggg','Karon','Less','Biank','f0rsakeN']},
    {name:'23 FNC',ids:bonds[2]!.ids},
  ]},
  la:{name:'洛杉矶冠军赛',tag:'LOS ANGELES 23',reward:'gold',bonus:['laWinner'],field:[
    {name:'逆流',ids:['zekken','Karon','Less','Lakia','f0rsakeN']},
    {name:'锋刃',ids:['22雷克雅未克yay','MaKo','24首尔Meteor','23东京Leo','Biank']},
    {name:'23 EG',ids:bonds[1]!.ids},
  ]},
  seoul:{name:'首尔巅峰殿堂',tag:'SEOUL 24',reward:'gold',bonus:['seoulWinner'],field:[
    {name:'无畏',ids:['something','MaKo','nAts','f0rsakeN','Lakia']},
    {name:'银河',ids:['23东京Derke','23东京Boaster','23东京Alfajer','23东京Leo','Biank']},
    {name:'24 EDG',ids:['黑卡·ZmjjKK','24首尔Smoggy','黑卡·CHICHOO','24首尔nobody','24首尔S1Mon']},
  ]},
  world:{name:'世界传奇全明星',tag:'WORLD ALL-STARS',reward:'gold',bonus:['legend'],field:[
    {name:'不朽',ids:['22伊斯坦布尔aspas','23东京Boaster','23东京Chronicle','24首尔nobody','23东京Alfajer']},
    {name:'天穹',ids:['黑卡·TenZ','23东京ZmjjKK','23东京Derke','黑卡·Leo','23洛杉矶Boostio']},
    {name:'暗物质全明星',ids:['黑卡·Demon1','黑卡·ZmjjKK','黑卡·Chronicle','黑卡·Boaster','黑卡·CHICHOO']},
  ]},
}
export const levels:Record<Tour,number[]>={
  cn:[79,83,87],tokyo:[86,89,92],la:[90,93.5,96.5],seoul:[93.5,96,98.5],world:[96,98,98.8],
}
export const tierCleared=(c:Club)=>c.cup?.tour==='seoul' && c.cup.status==='won'?4:c.unlocked??(c.titles?1:0)
export type TourRequirement={label:string,current:number,target:number,ok:boolean}
export function tourRequirements(c:Club,tour:Tour):{unlocked:boolean,items:TourRequirement[]}{
  const cleared=tierCleared(c)
  const played=c.played??0
  const lv3=Object.entries(c.training??{}).filter(([id,t])=>c.owned[id]&&cardLevel(t.xp)>=3).length
  const lv4=Object.entries(c.training??{}).filter(([id,t])=>c.owned[id]&&t.xp>=MAX_XP).length
  const item=(label:string,current:number,target:number):TourRequirement=>({label,current,target,ok:current>=target})
  const items:TourRequirement[]=tour==='cn'?[]
    : tour==='tokyo'?[item('CN 挑战杯 1 冠',cleared>=1?1:0,1)]
    : tour==='la'?[item('东京大师赛 1 冠',cleared>=2?1:0,1),item('累计完赛',played,12)]
    : tour==='seoul'?[item('洛杉矶冠军赛 1 冠',cleared>=3?1:0,1),item('累计完赛',played,24),item('Lv.3 及以上选手',lv3,2)]
    : [item('首尔巅峰殿堂 1 冠',cleared>=4?1:0,1),item('累计完赛',played,36),item('Lv.4 满级选手',lv4,3)]
  return {unlocked:items.every(r=>r.ok),items}
}
export const canEnterTour=(c:Club,tour:Tour)=>tourRequirements(c,tour).unlocked
export function unlocked(c:Club){
  let top=0
  for(let i=1;i<order.length;i++){
    if(canEnterTour(c,order[i]!))top=i
    else break
  }
  return top
}
export function format(tour:Tour,round:number):1|3|5{
  if(tour==='cn')return 1
  if(round===2)return 5
  if(tour==='tokyo')return round===1?3:1
  return 3
}
export function fixture(runId:string,round:number,lineup:string[],tour:Tour='cn',training?:Training,mapMastery?:Partial<ClubMapMastery>){
  const id=runId+'-'+tour+'-'+round
  const enemy=tours[tour].field[round]!
  const home=buildSide(id,'A',lineup,'梦之队',undefined,training)
  const away=buildSide(id,'B',enemy.ids,enemy.name,levels[tour][round])
  prepareTeam(home.team,away.team,tour,round,mapMastery)
  return {id,teamA:home.team,teamB:away.team,versions:{...home.versions,...away.versions},
    firstBan:(parseInt(runId.slice(-1),16)+round)%2?'B' as const:'A' as const}
}
export interface Receipt {
  key:string
  packs:Pack[]
}
export interface Cup {
  tour?:Tour
  runId:string
  lineup:string[]
  status:'active'|'won'|'out'
  match:ReturnType<typeof fixture>
  aired?:Record<string,number>
  preparation?:MatchPreparation
  live?:SerializedLiveMatchState
  winPacks:Pack[]
  results:{id:string,score:string,winner:TeamSide,receipts:Receipt[]}[]
}
export function enter(c:Club, runId:string,random=Math.random,tour:Tour='cn'):Club{
  const payload=buildUltimateTeamMatchPayload(c)
  if(activeCampaign(c) || !canEnterTour(c,tour) || !payload || c.cup?.status==='active' || c.result)return c
  const lineup=payload.lineup.map(p=>p.id)
  if(tour==='cn' && cnIssue(lineup))return c
  // 开赛就固定单胜掉率，断点重播和写入重试不重新抽奖。
  const winPacks=tours[tour].field.map(():Pack=>tours[tour].reward??(random()<.7?'basic':'league'))
  return {...c,unlocked:tierCleared(c),cup:{tour,runId,lineup,winPacks,status:'active',match:fixture(runId,0,lineup,tour,c.training,c.mapMastery),results:[]}}
}

type Final=Pick<SimulationSnapshot,'matchId'|'phase'|'teamA'|'teamB'|'bo3'|'mapScoreRecords'> & {
  seriesTotals?:SimulationSnapshot['seriesTotals']
}
export function abandonCup(c:Club):Club{
  if(!c.cup || c.cup.status!=='active')return restoreTrialSquad(c)
  return restoreTrialSquad({...c,cup:{...c.cup,status:'out',live:undefined,preparation:undefined}})
}
export function validCupLineup(cup:Cup){
  return isValidLineup(cup.lineup,cup.tour??'cn') &&
    cup.match.teamA.roster.length===5 &&
    cup.match.teamA.roster.every((p,i)=>cup.match.versions[p.id]===cup.lineup[i])
}
export function settle(c:Club,s:Final):Club{
  const cup=c.cup
  if(!cup || cup.status!=='active' || cup.match.id!==s.matchId || s.phase!=='MATCH_END')return c
  if(!validCupLineup(cup))throw Error('报名阵容与锁定阵容不符')
  const {teamA,teamB}=cup.match
  const round=cup.results.length
  if(cup.results.some(row=>row.id===s.matchId))return c
  const tour=cup.tour??'cn'
  const bestOf=format(tour,round),needed=Math.ceil(bestOf/2)
  const {bo3, mapScoreRecords:maps}=s
  if(s.teamA.id!==teamA.id || s.teamB.id!==teamB.id || bo3.bestOf!==bestOf ||
    bo3.seriesId!==s.matchId || bo3.mapOrder.length!==bestOf || new Set(bo3.mapOrder).size!==bestOf ||
    maps.length<needed || maps.length>bestOf || bo3.currentMapIndex!==maps.length-1)throw Error('终场记录不完整')
  let a=0,b=0
  maps.forEach(({teamAScore:x,teamBScore:y,winnerId,mapId},i)=>{
    if(a===needed || b===needed || mapId!==bo3.mapOrder[i] ||
      ![x,y].every(n=>Number.isInteger(n)&&n>=0) || Math.max(x,y)!==Math.max(13,Math.min(x,y)+2) ||
      winnerId!==(x>y?teamA:teamB).id)throw Error('地图胜方不一致')
    if(x>y)a++
    else b++
  })
  if(Math.max(a,b)!==needed || a!==bo3.teamAMapsWon || b!==bo3.teamBMapsWon)throw Error('系列胜方不一致')
  const won=a===needed,winner=won?'A':'B'
  const score=bestOf===1?maps[0]!.teamAScore+' : '+maps[0]!.teamBScore:a+' : '+b
  const champion=won && round===opponents.length-1
  const receipts:Receipt[]=[]
  const stock={...c.stock}
  function grant(type:'win'|'title'|'consolation',packs:Pack[]){
    const key=[cup!.runId,s.matchId,type].join('/')
    if(cup!.results.some(row=>row.receipts.some(r=>r.key===key)))throw Error('奖励记录冲突')
    receipts.push({key,packs})
    for(const pack of packs)stock[pack]=(stock[pack]||0)+1
  }
  if(won)grant('win',[cup.winPacks[round]!])
  if(champion)grant('title',tours[tour].bonus)
  const results:Cup['results']=[...cup.results,{id:s.matchId,score,winner,receipts}]
  const growth=develop(c,cup.lineup,won,tour,champion,bestOf)
  const mapMastery=applyMapMasteryFromMatch(c.mapMastery,maps,teamA.id)
  if(!won && (growth.played-growth.wins)%2===0)grant('consolation',['basic'])
  const evolved=won?evoWin({...c,...growth},cup.lineup,tour!=='cn',bestOf,tours[tour].name+' · '+score+' 击败 '+teamB.name):{...c,...growth}
  const next=won && !champion ? fixture(cup.runId,round+1,cup.lineup,tour,evolved.training,mapMastery) : cup.match
  const cleared=champion?Math.max(tierCleared(c),Math.min(order.length-1,order.indexOf(tour)+1)):tierCleared(c)
  const selected=cup.live?.coachNotes?.find(note=>note.pickedBy==='A')?.mapId
  const picks=selected?[...(c.picks||[]),selected].slice(-6):c.picks
  const nextStatus:'active'|'won'|'out'=champion?'won':won?'active':'out'
  const stampsEarned=earnedThemeStamps(c,cup.lineup,tour,won)
  const legacyUpdate=recordSeriesLegacy(c,cup,s,won,champion,score,stampsEarned)
  const worldStarlight=champion&&tour==='world'?4:0
  const settled:Club=settleMarketAfterMatch({...evolved,prismaticShards:(c.prismaticShards??0)+worldStarlight,trophies:champion?{...c.trophies,[tour]:(c.trophies?.[tour]??0)+1}:c.trophies,...legacyUpdate,missions:advance(c,{won,champion}),mapMastery,picks,stock,unlocked:cleared,titles:(c.titles||0)+Number(champion),cup:{
    ...cup,results,aired:undefined,match:next,status:nextStatus,live:undefined,preparation:undefined,
  }})
  return nextStatus==='active'?settled:restoreTrialSquad(settled)
}
