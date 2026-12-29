import type { Draft } from './draft'
import { activeCampaign, clearCampaignReport } from './campaignState'
import { advance } from './missions'
import { byGrade, cards, draw, pool, type Pack } from './pool'
import { clubMapMastery, defaultMapMastery, type ClubMapMastery } from './mapMastery'

import {
  DARK_DUP_COINS,
  DARK_DUP_SHARDS,
  darkMatter,
  draftPrice,
  edition,
  fusedPeaks,
  held,
  migrateTraining,
  ownedDarkMatters,
  ownedPeaks,
  ownedPrismatics,
  PEAK_DUP_SHARDS,
  pinnacle,
  prismatic,
  PRISMATIC_DUP_COINS,
  PRISMATIC_DUP_STARLIGHT,
  trained,
  WELCOME_COINS,
  type Training,
} from './development'
import { BETA_KEY, BETA_SCHEMA, POOL_VERSION, ECONOMY_VERSION } from './version'

export const key = BETA_KEY
export const choices = ['24首尔Smoggy','25曼谷CHICHOO']
export type Quest = 'cycle'|'clutch'|'demon'|'king'
export interface Club {
  draft?:Draft
  ticketDay?:string
  tickets?:number
  draftPaidDay?:string
  draftPaidCount?:number
  crowns?:number
  trophies?:Partial<Record<import('./cup').Tour,number>>
  evoTarget?:string
  missions?:import('./missions').Missions
  peak?:string
  peaksOwned?:string[]
  peaksFused?:string[]
  darkOwned?:string[]
  darkShards?:number
  prismaticOwned?:string[]
  prismaticShards?:number
  coins?:number
  mapMastery?:Partial<ClubMapMastery>
  market?:import('./market').MarketState
  campaigns?:import('./campaign').CampaignProgress
  campaignRun?:import('./campaign').CampaignRun
  training?:Training
  trainingVersion?:2|3
  played?:number
  wins?:number
  awayWins?:number
  laPlusWins?:number
  shards?:number
  schemaVersion?:number
  poolVersion?:string
  economyVersion?:number
  cup?:import('./cup').Cup
  gifts?:Partial<Record<Pack,number>>
  picks?:import('../types').MapId[]
  titles?:number
  unlocked?:number
  revision:number
  stock:Partial<Record<Pack,number>>
  owned:Record<string,number>
  progress:Record<Quest,number>
  locked:string[]
  squad:string[]
  earned:string[]
  muted:boolean
  legacy?:import('./legacy').LegacyMap
  legacyRecorded?:string[]
  trialBackup?:import('./challenges').TrialBackup
  exchanges?:{S:number,SSR:number}
  result?:{
    pack:Pack
    ids:string[]
    duplicates:boolean[]
    peakCompensation?:{id:string,shards:number,elitePacks:number}
    darkCompensation?:{id:string,darkShards:number,coins:number}
    prismaticCompensation?:{id:string,starlight:number,coins:number}
    boxAllIds?:string[]
    boxSummary?:{packCount:number,totalCards:number,sPlusCount:number,ssrCount:number,newCount:number}
  }
}
export function initial():Club {
  return {schemaVersion:BETA_SCHEMA,poolVersion:POOL_VERSION,economyVersion:ECONOMY_VERSION,revision:0,stock:{basic:3,league:2},gifts:{basic:3,league:2},owned:{},progress:{cycle:0,clutch:0,demon:0,king:0},
    locked:[], squad:['','','','',''],earned:[],muted:false,trainingVersion:3,peaksOwned:[],peaksFused:[],darkOwned:[],darkShards:0,prismaticOwned:[],prismaticShards:0,coins:WELCOME_COINS,mapMastery:defaultMapMastery(),laPlusWins:0}
}
// 旧版没有预算。保留已选球员、旧选项、临时强化和实况，不给已结束的旧局补发奖励。
function migrateDraft(c:Club & {draftRun?:Draft}){
  const old=c.draft??c.draftRun
  if(!old)return
  c.draft=old
  delete c.draftRun
  if(old.bounty)return
  const d:Draft={...old,bounty:{coins:0,shards:0,gold:0},budget:0,rerolls:2}
  if(old.phase==='pick'){
    d.budget=Math.max(15-old.lineup.reduce((n,id)=>n+draftPrice(id),0),4-old.lineup.length+Math.min(...old.options.map(draftPrice)))
  }
  if(old.phase==='live'||old.phase==='loot')d.contract='steady'
  if(String(old.phase)==='swap')d.phase='loot'
  if(old.phase==='replace')d.legacySlot=(old as Draft & {slot:number}).slot
  c.draft=d
}
export function read(store:Storage):Club {
  const raw=store.getItem(key)
  if(!raw)return initial()
  const club=clearCampaignReport(migrateClub(JSON.parse(raw) as Club))
  migrateDraft(club)
  club.squad=legalSlots(club,club.squad)
  if(club.trialBackup)club.trialBackup.squad=legalSlots(club,club.trialBackup.squad)
  return club
}
function migrateClub(club:Club):Club {
  if(club.schemaVersion===1&&club.poolVersion==='ut-beta-20261227-v1'&&club.economyVersion===1)
    return {...club,poolVersion:POOL_VERSION,economyVersion:ECONOMY_VERSION,
      peak:undefined,peaksOwned:[],peaksFused:[],darkOwned:[],darkShards:0,prismaticOwned:[],prismaticShards:0,coins:WELCOME_COINS,mapMastery:defaultMapMastery(),training:{},trainingVersion:3,played:0,wins:0,awayWins:0,laPlusWins:0,shards:0}
  const normalized=club.schemaVersion===1&&
    (club.poolVersion==='ut-beta-20261227-v2'||club.poolVersion===POOL_VERSION)&&
    (club.economyVersion===2||club.economyVersion===ECONOMY_VERSION)
    ? {...club,poolVersion:POOL_VERSION,economyVersion:ECONOMY_VERSION}
    : club
  if(normalized.schemaVersion!==BETA_SCHEMA||normalized.poolVersion!==POOL_VERSION||normalized.economyVersion!==ECONOMY_VERSION)
    throw Error('Unsupported beta save version')
  const darkOwned=ownedDarkMatters(normalized)
  const darkShards=normalized.darkShards??0
  const prismaticOwned=ownedPrismatics(normalized)
  const prismaticShards=normalized.prismaticShards??0
  const coins=normalized.coins??WELCOME_COINS
  const mapMastery=clubMapMastery(normalized)
  if(normalized.trainingVersion===undefined||normalized.trainingVersion===2){
    const peaksOwned=ownedPeaks(normalized)
    const peaksFused=fusedPeaks(normalized)
    return {
      ...normalized,
      trainingVersion:3,
      training:migrateTraining(normalized.training??{},normalized.trainingVersion),
      peak:peaksOwned[0],
      peaksOwned,
      peaksFused,
      darkOwned,
      darkShards,
      prismaticOwned,
      prismaticShards,
      coins,
      mapMastery,
      laPlusWins:normalized.laPlusWins??0,
    }
  }
  if(normalized.trainingVersion!==3)throw Error('Unsupported training version')
  const peaksOwned=ownedPeaks(normalized)
  const peaksFused=fusedPeaks(normalized)
  if(!normalized.peaksOwned||!normalized.peaksFused||normalized.laPlusWins===undefined||
    normalized.coins===undefined||normalized.darkOwned===undefined||normalized.darkShards===undefined||
    normalized.prismaticOwned===undefined||normalized.prismaticShards===undefined||!normalized.mapMastery){
    return {...normalized,peak:peaksOwned[0],peaksOwned,peaksFused,darkOwned,darkShards,prismaticOwned,prismaticShards,coins,mapMastery,laPlusWins:normalized.laPlusWins??0}
  }
  return normalized
}
// 单次写入包含整包/奖励/消耗。过期的界面操作不得覆盖后续进度。
export function commit(store:Storage, previous:Club, next:Club) {
  if(read(store).revision!==previous.revision) throw Error('进度已更新，请刷新查看')
  const saved={...next,schemaVersion:BETA_SCHEMA,poolVersion:POOL_VERSION,economyVersion:ECONOMY_VERSION,revision:previous.revision+1}
  store.setItem(key,JSON.stringify(clearCampaignReport(saved)))
  return saved
}
function add(owned:Club['owned'], id:string) {
  owned[id]=(owned[id]||0)+1
  return owned[id]!>1
}
// 仅首赠使用新秀池。优先补齐不同选手，普通同档库存和旧档仍按原概率抽取。
function drawRookies(c:Club,random:()=>number){
  const drawn:string[]=[]
  for(const grade of ['SR','R','R']){
    const group=pool.filter(p=>p.ovr>=77 && p.ovr<=82 && p.grade===grade && !drawn.includes(p.id))
    const fresh=group.filter(p=>!c.owned[p.id])
    const list=fresh.length?fresh:group
    drawn.push(list[Math.floor(random()*list.length)]!.id)
  }
  return drawn
}
export function openPack(c:Club,pack:Pack,random=Math.random):Club {
  if(c.result || !c.stock[pack]) return c
  // 同档混存时先拆比赛所得，赛后直接开包也按正常掉率。
  const left=c.gifts?.[pack]===c.stock[pack]?c.gifts?.[pack]:0
  const owned={...c.owned}
  const stock={...c.stock,[pack]:c.stock[pack]!-1}
  let shards=c.shards??0
  let darkShards=c.darkShards??0
  let prismaticShards=c.prismaticShards??0
  let coins=c.coins??0
  const nextPeaks=[...ownedPeaks(c)]
  const nextDark=[...ownedDarkMatters(c)]
  const nextPrism=[...ownedPrismatics(c)]
  let peakCompensation:{id:string,shards:number,elitePacks:number}|undefined
  let darkCompensation:{id:string,darkShards:number,coins:number}|undefined
  let prismaticCompensation:{id:string,starlight:number,coins:number}|undefined
  const credit=(id:string):boolean=>{
    if(prismatic(id)){
      if(nextPrism.includes(id)){
        prismaticShards+=PRISMATIC_DUP_STARLIGHT
        coins+=PRISMATIC_DUP_COINS
        prismaticCompensation={
          id,
          starlight:(prismaticCompensation?.starlight??0)+PRISMATIC_DUP_STARLIGHT,
          coins:(prismaticCompensation?.coins??0)+PRISMATIC_DUP_COINS,
        }
        return true
      }
      nextPrism.push(id)
      return false
    }
    if(darkMatter(id)){
      if(nextDark.includes(id)){
        darkShards+=DARK_DUP_SHARDS
        coins+=DARK_DUP_COINS
        darkCompensation={
          id,
          darkShards:(darkCompensation?.darkShards??0)+DARK_DUP_SHARDS,
          coins:(darkCompensation?.coins??0)+DARK_DUP_COINS,
        }
        return true
      }
      nextDark.push(id)
      return false
    }
    if(pinnacle(id)){
      if(nextPeaks.includes(id)){
        shards+=PEAK_DUP_SHARDS
        stock.elite=(stock.elite??0)+1
        peakCompensation={
          id,
          shards:(peakCompensation?.shards??0)+PEAK_DUP_SHARDS,
          elitePacks:(peakCompensation?.elitePacks??0)+1,
        }
        return true
      }
      nextPeaks.push(id)
      return false
    }
    return add(owned,id)
  }

  let ids:string[]
  let duplicates:boolean[]
  let boxAllIds:string[]|undefined
  let boxSummary:{packCount:number,totalCards:number,sPlusCount:number,ssrCount:number,newCount:number}|undefined

  if(pack==='deluxe_box'){
    // 五连精选礼盒：一次开出 5 包共 15 张卡，保底至少 1 张 S / 至尊巅峰 / 暗物质黑卡
    const batches=[0,1,2,3,4].map(()=>draw('deluxe_box',random))
    const isSPlus=(id:string)=>Boolean(prismatic(id)||darkMatter(id)||pinnacle(id)||cards[id]?.grade==='S')
    if(!batches.some(b=>isSPlus(b[0]!))){
      const guaranteedS=byGrade.S[Math.floor(random()*byGrade.S.length)]!.id
      batches[4]![0]=guaranteedS
    }
    const allIds=batches.flat()
    const allDups=allIds.map(id=>credit(id))
    const rank=(id:string)=>(prismatic(id)?500:darkMatter(id)?400:pinnacle(id)?300:cards[id]?.grade==='S'?200:cards[id]?.grade==='SSR'?100:0)+(edition(id)?.ovr??0)
    const indexed=allIds.map((id,idx)=>({id,dup:allDups[idx]!,score:rank(id)})).sort((a,b)=>b.score-a.score)
    ids=indexed.slice(0,3).map(x=>x.id)
    duplicates=indexed.slice(0,3).map(x=>x.dup)
    boxAllIds=allIds
    boxSummary={
      packCount:5,
      totalCards:allIds.length,
      sPlusCount:allIds.filter(isSPlus).length,
      ssrCount:allIds.filter(id=>cards[id]?.grade==='SSR').length,
      newCount:allDups.filter(d=>!d).length,
    }
  }else{
    ids=left?drawRookies(c,random):draw(pack,random)
    duplicates=ids.map(id=>credit(id))
  }

  return {
    ...c,
    missions:advance(c,{packs:boxSummary?.packCount??1}),
    owned,
    shards,
    darkShards,
    prismaticShards,
    coins,
    peak:nextPeaks[0],
    peaksOwned:nextPeaks,
    peaksFused:fusedPeaks(c),
    darkOwned:nextDark,
    prismaticOwned:nextPrism,
    gifts:left?{...c.gifts,[pack]:left-1}:c.gifts,
    stock,
    result:{
      pack,
      ids,
      duplicates,
      ...(peakCompensation?{peakCompensation}:{}),
      ...(darkCompensation?{darkCompensation}:{}),
      ...(prismaticCompensation?{prismaticCompensation}:{}),
      ...(boxAllIds?{boxAllIds,boxSummary}:{}),
    },
  }
}
export type Stage = { title:string, size:number, avg?:number, cn?:number, american?:boolean, guns?:boolean,
  gold?:boolean, duplicates?:boolean, duel?:number, teams?:number }
export const challenges:Record<Quest,{title:string,reward:string,stages:Stage[]}> = {
  cycle:{title:'重复回收',reward:'国际赛金包 × 1',stages:[
    {title:'再铸鎏金',size:5,duplicates:true}
  ]},
  clutch:{title:'CN 残局大师',reward:'Smoggy / CHICHOO 二选一',stages:[
    {title:'初露锋芒',size:3,avg:76},
    {title:'力挽狂澜',size:3,cn:1,avg:79}
  ]},
  demon:{title:'洛杉矶 Demon1',reward:'23 洛杉矶 · 96 专属包',stages:[
    {title:'美洲新星',size:5,american:true,avg:78},
    {title:'枪男试炼',size:5,guns:true,teams:3},
    {title:'恶魔降临',size:5,avg:84,gold:true}
  ]},
  king:{title:'FMVP ZmjjKK',reward:'24 首尔 · 96 专属包',stages:[
    {title:'CN 核心',size:5,cn:3,avg:78},
    {title:'大狙决斗',size:5,duel:3,teams:3},
    {title:'冠军拼图',size:5,cn:2,avg:84,gold:true}
  ]},
}
export const quests=Object.keys(challenges) as Quest[]
export function requiredGames(c:Club,q:Quest){
  return q==='cycle'?(c.progress.cycle+1)*5:{clutch:15,demon:30,king:45}[q]
}
export function stageOf(c:Club,q:Quest){
  return challenges[q].stages[q==='cycle'?0:c.progress[q]]
}
export function available(c:Club,s:Stage,id:string) {
  const p=cards[id]
  if(!p || c.locked.includes(id) || c.squad.includes(id) || (c.trialBackup?.squad.includes(id)??false) ||
    (c.cup?.status==='active' && c.cup.lineup.includes(id)) ||
    (activeCampaign(c)?.lineup.includes(id)))return 0
  if(s.american && p.region!=='AMERICAS')return 0
  if(s.guns && p.role!=='决斗' && p.role!=='控场')return 0
  if(s.duplicates && (p.ovr>=88 || p.grade==='SSR' || p.grade==='S'))return 0
  const listed=(c.market?.consignments??[]).filter(item=>item.cardId===id).length
  return Math.max(0,(c.owned[id]||0)-1-listed)
}
const count=(ids:string[],id:string)=>ids.filter(v=>v===id).length
export function canPick(c:Club,s:Stage,ids:string[],id:string) {
  if(ids.length>=s.size || count(ids,id)>=available(c,s,id))return false
  const role=cards[id]!.role
  return !s.guns || ids.filter(x=>cards[x]!.role===role).length<(role==='决斗'?3:2)
}
export function checks(c:Club,s:Stage,ids:string[]) {
  const a=ids.map(id=>cards[id]!)
  const avg=a.reduce((v,p)=>v+p.ovr,0)/s.size
  const duel=a.filter(p=>p.role==='决斗').length
  const result:[string,boolean][]=[[ids.length+' / '+s.size+' 张'+(s.duplicates?' R / SR 重复卡':''),
    ids.length===s.size && ids.every(id=>count(ids,id)<=available(c,s,id))]]
  if(s.american)result.push(['全美洲',a.length===5 && a.every(p=>p.region==='AMERICAS')])
  if(s.cn)result.push(['CN ≥ '+s.cn,a.filter(p=>p.region==='CN').length>=s.cn])
  if(s.guns)result.push(['3 决斗 + 2 控场',duel===3 && a.filter(p=>p.role==='控场').length===2])
  if(s.duel)result.push(['决斗 ≥ '+s.duel,duel>=s.duel])
  if(s.teams)result.push(['战队 ≥ '+s.teams,new Set(a.map(p=>p.team)).size>=s.teams])
  if(s.avg)result.push(['均评 ≥ '+s.avg+(a.length===s.size?' · '+avg.toFixed(1):''),avg>=s.avg])
  if(s.gold)result.push(['88+ 金卡 ≥ 1',a.some(p=>p.ovr>=88 && (p.grade==='SSR'||p.grade==='S'))])
  return result
}
export function atRisk(c:Club,ids:string[]){
  return [...new Set(ids)].filter(id=>(cards[id]!.ovr>=88 || cards[id]!.grade==='SSR' || cards[id]!.grade==='S') && count(ids,id)===c.owned[id])
}
// 按实体份数列出代价，只列多余副本，优先保留高分卡。枚举中对相同份数去重并用代价下界剪枝。
export function solve(c:Club,s:Stage) {
  const list=pool.flatMap(p=>{
    const n=available(c,s,p.id)
    return Array.from({length:Math.min(n,s.size)},()=>({
      p, cost:p.ovr+(p.grade==='S'?40:0)
    }))
  }).sort((a,b)=>a.cost-b.cost)
  let best=Infinity, found:string[]=[]
  const ids:string[]=[]
  // 同一张卡可能有大量副本。提前排除缺少必要赛区、位置或金卡的库存。
  if ((s.gold && !list.some(x=>x.p.ovr>=88&&(x.p.grade==='SSR'||x.p.grade==='S'))) ||
      (s.cn && list.filter(x=>x.p.region==='CN').length<s.cn) ||
      (s.duel && list.filter(x=>x.p.role==='决斗').length<s.duel) ||
      (s.teams && new Set(list.map(x=>x.p.team)).size<s.teams)) return []
  const max:number[][]=[]
  let top:number[]=[]
  for(let i=list.length-1;i>=0;i--){
    top=[...top,list[i]!.p.ovr].sort((a,b)=>b-a).slice(0,s.size)
    let sum=0
    max[i]=top.map(v=>sum+=v)
  }
  function search(start:number,cost:number,total:number){
    const left=s.size-ids.length
    if(list.length-start<left || (left && total+max[start]![left-1]!<(s.avg||0)*s.size))return
    if(!left){
      if(cost<best && checks(c,s,ids).every(r=>r[1])){found=ids.slice();best=cost}
      return
    }
    for(let i=start;i<=list.length-left;i++){
      const item=list[i]!
      const minCost=Math.max(item.cost*left, (s.avg||0)*s.size-total)
      if(cost+minCost>=best)break
      if(i>start && list[i-1]!.p===item.p)continue
      if(!canPick(c,s,ids,item.p.id))continue
      ids.push(item.p.id)
      search(i+1,cost+item.cost,total+item.p.ovr)
      ids.pop()
    }
  }
  search(0,0,0)
  return found
}
export function submit(c:Club,q:Quest,step:number,ids:string[],choice?:string,confirmed=false):Club {
  const s=stageOf(c,q)
  if((c.played??0)<requiredGames(c,q) || !s || c.progress[q]!==step || c.result || ids.some(id=>!cards[id]) ||
    !checks(c,s,ids).every(r=>r[1]) || (!confirmed && atRisk(c,ids).length))return c
  const next={...c,owned:{...c.owned},progress:{...c.progress,[q]:step+1},stock:{...c.stock}}
  ids.forEach(id=>{next.owned[id]=next.owned[id]!-1})
  if(q==='cycle' || step+1===challenges[q].stages.length){
    if(q==='clutch'){
      if(!choice || !choices.includes(choice))return c
      add(next.owned,choice)
    }else{
      const pack=q==='cycle'?'gold':q
      next.stock[pack]=(c.stock[pack]||0)+1
    }
  }
  return next
}

const champions=(team:string,event:string)=>pool.filter(p=>p.team===team && p.event===event).map(p=>p.id)
const classicBonds = [
  {name:'首尔之巅',details:'24 EDG 五人',ids:champions('EDG','24首尔')},
  {name:'洛杉矶恶魔',details:'23 EG 五人',ids:champions('EG','23洛杉矶')},
  {name:'双冠银河战舰',details:'23 FNC 五人',ids:champions('FNC','23东京')},
  {name:'残局双神',details:'首尔 Smoggy + 曼谷 CHICHOO',ids:choices},
  {name:'中路禁行区',details:'东京 ZmjjKK + 洛杉矶 Demon1 或 22 yay',ids:['23东京ZmjjKK','23洛杉矶Demon1','22雷克雅未克yay']},
  {name:'五决斗抽象阵',details:'五名决斗首发',ids:[]},
]
export const bonds = [...classicBonds,
  {name:'四大赛区联军',details:'四赛区同场',ids:[]},
  {name:'CN 全华班',details:'五名 CN 赛区',ids:[]},
  {name:'双哨卫铁壁',details:'至少两名哨卫',ids:[]},
  {name:'顶级指挥大脑阵',details:'两名指挥 ≥ 90',ids:[]},
  {name:'EVO 本命领衔',details:'一名破界王牌',ids:[]},
  {name:'暗物质银河战舰',details:'三名暗物质',ids:[]},
  {name:'幻彩神殿',details:'两名幻彩永恒',ids:[]},
  {name:'幻彩四圣',details:'四名幻彩永恒',ids:[]},
]
export function bondProgress(squad:string[],training?:Training){
  const rows=squad.flatMap(id=>edition(id)??[])
  const extra=[
    [new Set(rows.map(p=>p.region)).size,4],
    [rows.filter(p=>p.region==='CN').length,5],
    [rows.filter(p=>p.role==='哨卫').length,2],
    [rows.filter(p=>p.iglCalling>=90).length,2],
    [rows.filter(p=>training?.[p.id]?.evo?.stage===3).length,1],
    [rows.filter(p=>darkMatter(p.id)).length,3],
    [rows.filter(p=>prismatic(p.id)).length,2],
    [rows.filter(p=>prismatic(p.id)).length,4],
  ] as const
  const has=(id:string)=>squad.includes(id)
  const hasSeoulMember=(id:string)=>{
    if(has(id))return true
    const baseName=cards[id]?.name
    return Boolean(baseName && squad.some(s=>(darkMatter(s)||prismatic(s))&&edition(s)?.name===baseName))
  }
  return bonds.map(({ids,name},i)=>{
    const [count,goal]=i>=classicBonds.length?extra[i-classicBonds.length]!:
      !ids.length?[rows.filter(p=>p.role==='决斗').length,5] as const:
      ids.length===3?[Number(has(ids[0]!))+Number(ids.slice(1).some(has)),2] as const:
      name==='首尔之巅'?[ids.filter(hasSeoulMember).length,ids.length] as const:
      [ids.filter(has).length,ids.length] as const
    return {name,count:Math.min(count,goal),goal}
  })
}
export function activeBonds(squad:string[],training?:Training){
  return bondProgress(squad,training).filter(b=>b.count===b.goal).map(b=>b.name)
}
export function placeIssue(c:Club,index:number,id:string):string{
  if(index<0 || index>=5)return '阵容位置无效'
  if(!id)return ''
  if(!held(c,id))return '尚未持有该卡牌'
  if(c.squad.some((v,i)=>i!==index && edition(v)?.name===edition(id)?.name))return '同一选手只能上场一个版本'
  return ''
}
export function legalSlots(c:Club,ids:string[]){
  const squad=['','','','','']
  for(let i=0;i<5;i++){
    const id=ids[i]
    if(id&&!placeIssue({...c,squad},i,id))squad[i]=id
  }
  return squad
}

// 单人杯赛/战役不限幻彩永恒、暗物质黑卡与 98 巅峰数量，按培养后总评降序自动排出最强 5 人（严格同名互斥，同分优先补齐位置）。
export function strongestSquad(c:Club):Club {
  if(c.trialBackup||c.cup?.status==='active'||activeCampaign(c))return c
  const candidates=[
    ...ownedPrismatics(c),
    ...ownedDarkMatters(c),
    ...ownedPeaks(c),
    ...pool.filter(p=>c.owned[p.id]).map(p=>p.id),
  ].map(id=>({
    id,
    card:trained(id,c.training),
    tier:prismatic(id)?3:darkMatter(id)?2:pinnacle(id)?1:0,
  }))
  const byName=new Map<string,typeof candidates[number]>()
  for(const item of candidates){
    const prev=byName.get(item.card.name)
    if(!prev || item.card.ovr>prev.card.ovr || (item.card.ovr===prev.card.ovr && item.tier>prev.tier)){
      byName.set(item.card.name,item)
    }
  }
  const ranked=[...byName.values()].sort((a,b)=>b.card.ovr-a.card.ovr||b.tier-a.tier||a.id.localeCompare(b.id))
  if(ranked.length<5)return c
  const squad:string[]=[]
  const coveredRoles=new Set<string>()
  const remaining=ranked.slice()
  while(squad.length<5 && remaining.length){
    const topOvr=remaining[0]!.card.ovr
    const tied=remaining.filter(x=>x.card.ovr===topOvr)
    const pick=tied.find(x=>!coveredRoles.has(x.card.role)) ?? tied[0]!
    squad.push(pick.id)
    coveredRoles.add(pick.card.role)
    remaining.splice(remaining.indexOf(pick),1)
  }
  if(squad.length!==5)return c
  return {...c,squad,earned:[...new Set([...c.earned,...activeBonds(squad,c.training)])]}
}
export function place(c:Club,index:number,id:string){
  if(placeIssue(c,index,id))return c
  const squad=c.squad.slice()
  squad[index]=id
  return {...c,squad,earned:[...new Set([...c.earned,...activeBonds(squad,c.training)])]}
}
export function buildUltimateTeamMatchPayload(c:Club) {
  if(c.squad.length!==5 || c.squad.some(id=>!held(c,id)) ||
    new Set(c.squad.map(id=>edition(id)!.name)).size!==5)return null
  return Object.freeze({
    lineup:Object.freeze(c.squad.map(id=>Object.freeze({...trained(id,c.training)}))),
    bonds:Object.freeze(activeBonds(c.squad,c.training)),
  })
}

export type SbcBlockerReason = 'cup' | 'trial' | 'locked' | 'squad' | 'last'
export interface SbcBlocker {
  id: string
  owned: number
  reasons: SbcBlockerReason[]
}
export interface SbcSwap {
  slot: number
  outId: string
  inId: string
}
export interface SbcPrecheck {
  status: 'ready' | 'resolvable' | 'blocked'
  ids: string[]
  projectedIds: string[]
  swaps: SbcSwap[]
  blockers: SbcBlocker[]
  note?: string
}

function matchesStageFilter(s: Stage, id: string): boolean {
  const p = cards[id]
  if (!p) return false
  if (s.american && p.region !== 'AMERICAS') return false
  if (s.guns && p.role !== '决斗' && p.role !== '控场') return false
  if (s.duplicates && (p.ovr >= 88 || p.grade === 'SSR' || p.grade === 'S')) return false
  return true
}

function isSquadUnlockableForSbc(c: Club, id: string): boolean {
  if (!id || !cards[id]) return false
  const listed = (c.market?.consignments ?? []).filter(item => item.cardId === id).length
  if ((c.owned[id] || 0) - listed <= 1) return false
  if (c.locked.includes(id)) return false
  if (c.trialBackup?.squad.includes(id)) return false
  if (c.cup?.status === 'active' && c.cup.lineup.includes(id)) return false
  if (activeCampaign(c)?.lineup.includes(id)) return false
  return true
}

/**
 * Two-stage SBC conflict precheck:
 * 1) Try direct solve using immediately available spares.
 * 2) Diagnose blockers (cup / trialBackup / locked / squad / last-copy) and check if
 *    explicitly substituting squad starter(s) with legal club bench players unlocks a full solution.
 * Never mutates club state automatically.
 */
export function precheckSbc(c: Club, s: Stage): SbcPrecheck {
  const direct = solve(c, s)
  if (direct.length === s.size) {
    return { status: 'ready', ids: direct, projectedIds: direct, swaps: [], blockers: [] }
  }

  const blockers: SbcBlocker[] = []
  for (const p of pool) {
    const ownedCount = c.owned[p.id] || 0
    if (ownedCount <= 0 || !matchesStageFilter(s, p.id)) continue
    if (available(c, s, p.id) > 0) continue
    const reasons: SbcBlockerReason[] = []
    if (c.cup?.status === 'active' && c.cup.lineup.includes(p.id)) reasons.push('cup')
    if (c.trialBackup?.squad.includes(p.id)) reasons.push('trial')
    if (c.locked.includes(p.id)) reasons.push('locked')
    if (c.squad.includes(p.id)) reasons.push('squad')
    if (ownedCount <= 1) reasons.push('last')
    if (reasons.length) blockers.push({ id: p.id, owned: ownedCount, reasons })
  }

  const relaxedSquad = c.squad.map(id => (isSquadUnlockableForSbc(c, id) ? '' : id))
  const hasUnlockableStarter = relaxedSquad.some((id, i) => id !== c.squad[i])
  if (!hasUnlockableStarter) {
    return { status: 'blocked', ids: [], projectedIds: [], swaps: [], blockers }
  }

  const relaxedIds = solve({ ...c, squad: relaxedSquad }, s)
  if (relaxedIds.length !== s.size) {
    return { status: 'blocked', ids: [], projectedIds: [], swaps: [], blockers }
  }

  const conflictSlots: { slot: number; outId: string }[] = []
  for (let i = 0; i < c.squad.length; i++) {
    const outId = c.squad[i]
    if (outId && relaxedIds.includes(outId) && isSquadUnlockableForSbc(c, outId)) {
      conflictSlots.push({ slot: i, outId })
    }
  }
  if (!conflictSlots.length) {
    return { status: 'blocked', ids: [], projectedIds: [], swaps: [], blockers }
  }

  const reservedForSbc = new Set(relaxedIds)
  const benchIds = [
    ...pool.filter(p => (c.owned[p.id] || 0) > 0).map(p => p.id),
    ...ownedPrismatics(c),
    ...ownedDarkMatters(c),
    ...ownedPeaks(c),
  ].filter(id => !reservedForSbc.has(id))

  let tempClub: Club = c
  const swaps: SbcSwap[] = []
  for (const { slot, outId } of conflictSlots) {
    const outRole = edition(outId)?.role
    const ranked = benchIds
      .filter(id => id !== outId && !tempClub.squad.includes(id) && placeIssue(tempClub, slot, id) === '')
      .sort((a, b) => {
        const ra = edition(a)?.role === outRole ? 1 : 0
        const rb = edition(b)?.role === outRole ? 1 : 0
        if (ra !== rb) return rb - ra
        return trained(b, c.training).ovr - trained(a, c.training).ovr
      })
    const subId = ranked[0]
    if (!subId) {
      return {
        status: 'blocked',
        ids: [],
        projectedIds: [],
        swaps: [],
        blockers,
        note: '首发中有多余副本，但俱乐部暂无合规替补可替换下场',
      }
    }
    swaps.push({ slot, outId, inId: subId })
    tempClub = place(tempClub, slot, subId)
  }

  if (!checks(tempClub, s, relaxedIds).every(r => r[1])) {
    return { status: 'blocked', ids: [], projectedIds: [], swaps: [], blockers }
  }

  return {
    status: 'resolvable',
    ids: [],
    projectedIds: relaxedIds,
    swaps,
    blockers,
  }
}

export function applySbcSwaps(c: Club, swaps: SbcSwap[]): Club {
  if (!swaps.length || c.result) return c
  let next: Club = c
  for (const { slot, outId, inId } of swaps) {
    if (next.squad[slot] !== outId) return c
    if (!isSquadUnlockableForSbc(next, outId)) return c
    if (placeIssue(next, slot, inId) !== '') return c
    next = place(next, slot, inId)
  }
  return next
}
