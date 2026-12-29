import { bondProgress, type Club } from './club'
import { pool, type Pack } from './pool'
import { draftPrice as price, darkMatters, edition, isSupreme, peaks } from './development'
import { CAMPAIGN_STAGES, buildCampaignFixture, validatedResult, type CampaignRun, type FinalSnapshot } from './campaign'
import type { MatchRules } from '../engine/SimulationLoop'

export const DRAFT_TICKET_COST = 3000
export const DRAFT_DAILY_PAID_LIMIT = 3
export const DRAFT_BUDGET = 13
export const DRAFT_REROLLS = 1

export const hexes={
  手枪局统御:'每半场首回合战术 +10',
  残局收割机:'全员冷静、残局 +5',
  下狗逆袭:'每名 R / SR 提供全队战术 +2，至少 +2',
  决斗双核:'首杀前战术 +3，双决斗时提升到 +8',
  铁血指挥:'队长指挥、阅读 +10，全员意识 +2',
  连胜势能:'全队五维 +1，每 2 胜再 +1（上限 +2）',
  控图窒息:'全员道具 +4，防守评级 +4',
  极限翻盘:'落后时战术 +7，落后 4 分起 +11',
}
type Hex=keyof typeof hexes
export const positions=['决斗','先锋','控场','哨卫','自由']
export const contracts={
  steady:{name:'稳健推进',rule:'正常难度 · 胜利后掠夺或强化',bonus:'保留本档基础奖励'},
  risk:{name:'绝境豪赌',rule:'对手全图熟练度 +8、均评 +4',bonus:'获胜 +400 VC · +2 暗物质碎片'},
  blitz:{name:'速通零封',rule:'单图净胜 ≥5 分，BO3 须 2∶0',bonus:'达标 +1 联赛常规包 · +1 暗物质碎片'},
}
export type Contract=keyof typeof contracts
interface Reward {coins:number,shards:number,starlight:number,gold:number,league:number,pack:Pack}
export interface Draft {
  id:string
  lineup:string[]
  boosts:Record<string,number>
  hex:Hex[]
  options:string[]
  phase:'pick'|'hex'|'ready'|'live'|'loot'|'boost'|'replace'|'extract'|'crown'|'end'
  wins:number
  losses:number
  opponent:string
  run?:CampaignRun
  budget:number
  rerolls:number
  bounty:{coins:number,shards:number,gold:number,league?:number}
  contract?:Contract
  met?:boolean
  recruit?:string
  receipt?:Reward
  legacySlot?:number
}
export const prizes:{coins:number,pack:Pack,shards:number,starlight:number}[]=[
  {coins:200,pack:'basic',shards:0,starlight:0},
  {coins:500,pack:'basic',shards:0,starlight:0},
  {coins:1000,pack:'league',shards:1,starlight:0},
  {coins:1800,pack:'gold',shards:3,starlight:0},
  {coins:2800,pack:'elite',shards:6,starlight:0},
  {coins:4200,pack:'legend',shards:10,starlight:3},
]
export function draftPaidUsed(c:Club,day=new Date().toDateString()):number{
  return c.draftPaidDay===day?(c.draftPaidCount??0):0
}
export function draftPaidRemaining(c:Club,day=new Date().toDateString()):number{
  return Math.max(0,DRAFT_DAILY_PAID_LIMIT-draftPaidUsed(c,day))
}
export function canStartDraft(c:Club,day=new Date().toDateString()):string{
  if(c.draft&&c.draft.phase!=='end')return '当前有进行中的掠夺选秀'
  const free=day!==c.ticketDay, tickets=c.tickets??0
  if(free||tickets>0)return ''
  if(draftPaidRemaining(c,day)<=0)return '今日付费入场已达上限（'+DRAFT_DAILY_PAID_LIMIT+'/'+DRAFT_DAILY_PAID_LIMIT+' 场），明日 0 点重置'
  if((c.coins??0)<DRAFT_TICKET_COST)return '电竞币不足（需 '+DRAFT_TICKET_COST.toLocaleString('en-US')+' VC）'
  return ''
}
export function vault(d:Draft,busted=false):Reward{
  const base=prizes[d.wins]!
  if(busted){
    // 累计两败出局：清零本局全部累计 VC、暗物质碎片、永恒星辉与额外赏金包，仅留基础参与包。
    return {coins:0,shards:0,starlight:0,gold:0,league:0,pack:'basic'}
  }
  const savings=d.lineup.length===5?100*d.budget:0
  return {
    coins:base.coins+d.bounty.coins+savings,
    shards:base.shards+d.bounty.shards,
    starlight:base.starlight,
    gold:d.bounty.gold,
    league:d.bounty.league??0,
    pack:base.pack,
  }
}
function pay(c:Club,d:Draft,reward:Reward):Club{
  const stock={...c.stock}
  stock[reward.pack]=(stock[reward.pack]??0)+1
  if(reward.gold)stock.gold=(stock.gold??0)+reward.gold
  if(reward.league)stock.league=(stock.league??0)+reward.league
  return {
    ...c,
    stock,
    coins:(c.coins??0)+reward.coins,
    darkShards:(c.darkShards??0)+reward.shards,
    prismaticShards:(c.prismaticShards??0)+reward.starlight,
    crowns:(c.crowns??0)+Number(d.wins===5),
    draft:{...d,phase:'end',receipt:reward,options:[]},
  }
}
export function extract(c:Club,choice:'leave'|'push'|'legend'|'elite'):Club{
  const d=c.draft
  if(!d)return c
  if(d.phase==='crown'&&d.wins===5&&(choice==='legend'||choice==='elite'))return pay(c,d,{...vault(d),pack:choice})
  if(d.phase!=='extract'||(d.wins!==3&&d.wins!==4))return c
  if(choice==='leave')return pay(c,d,vault(d))
  if(choice==='push')return {...c,draft:{...d,phase:'ready'}}
  return c
}
function draw<T>(list:readonly T[]){
  return list[Math.floor(Math.random()*list.length)]!
}
function three<T>(list:T[]){
  const result:T[]=[]
  while(result.length<3 && list.length){
    const item=draw(list)
    result.push(item)
    list.splice(list.indexOf(item),1)
  }
  return result
}
export function nextRole(d:Draft){
  return positions.find(role=>!d.lineup.some(id=>edition(id)!.role===role))!
}
export { draftPrice as price } from './development'
export const spendingLimit=(d:Draft)=>d.budget-(4-d.lineup.length)
export function previewBonds(lineup:string[],id:string,remove?:string){
  const before=bondProgress(lineup)
  const after=bondProgress([...lineup.filter(x=>x!==remove),id])
  return after.filter((b,i)=>b.count>before[i]!.count)
    .sort((a,b)=>Number(b.count===b.goal)-Number(a.count===a.goal))
    .map(b=>b.count===b.goal?'✦ 立即激活 '+b.name:'羁绊进度 '+b.count+'/'+b.goal+' '+b.name)
}
function offers(d:Draft,previous:string[]=[]){
  const missing=positions.slice(0,4).filter(r=>!d.lineup.some(id=>edition(id)!.role===r))
  const choices:string[]=[]
  const used=new Set([...previous,...d.lineup].map(id=>edition(id)!.name))
  const normal=pool.filter(p=>!used.has(p.name)&&(!missing.length||p.role===missing[0]))
  // 幻彩永恒彩卡永不进入掠夺选秀池；仅 98 巅峰与暗物质黑卡可作为闪耀候选（首现 14%，闪耀重摇 30%）。
  const high=[...peaks,...darkMatters].filter(p=>!used.has(p.name)&&(missing.includes(p.role)||missing.length<5-d.lineup.length))
  const add=(id:string)=>{choices.push(id);used.add(edition(id)!.name)}
  if(high.length&&Math.random()<(previous.some(isSupreme)?0.30:0.14))add(draw(high).id)
  while(choices.length<3){
    const force=choices.length===2&&!choices.some(id=>price(id)<=spendingLimit(d))
    const eligible=normal.filter(p=>!used.has(p.name)&&(!force||price(p.id)<=spendingLimit(d)))
    add(draw(eligible).id)
  }
  return choices
}
export function reroll(c:Club):Club{
  const d=c.draft
  if(!d||d.phase!=='pick'||d.rerolls<=0)return c
  return {...c,draft:{...d,rerolls:d.rerolls-1,options:offers(d,d.options)}}
}
function opponent(wins:number){
  const chapter=wins<=1?wins+1:wins===2?3:wins===3?5:6
  const list=CAMPAIGN_STAGES.filter(s=>s.chapter===chapter && (wins<4 || s.indexInChapter>=2))
  return draw(list.length?list:CAMPAIGN_STAGES.filter(s=>s.chapter===chapter)).id
}
export function startDraft(c:Club,day=new Date().toDateString()):Club{
  if(canStartDraft(c,day))return c
  const free=day!==c.ticketDay, tickets=c.tickets??0
  const usingPaid=!free&&tickets<=0
  const cost=usingPaid?DRAFT_TICKET_COST:0
  const nextPaidCount=usingPaid?draftPaidUsed(c,day)+1:draftPaidUsed(c,day)
  const draft:Draft={
    id:'draft-'+crypto.getRandomValues(new Uint32Array(2)).join('-'),
    budget:DRAFT_BUDGET,
    rerolls:DRAFT_REROLLS,
    bounty:{coins:0,shards:0,gold:0,league:0},
    lineup:[],
    boosts:{},
    hex:[],
    options:[],
    phase:'pick',
    wins:0,
    losses:0,
    opponent:opponent(0),
  }
  draft.options=offers(draft)
  return {
    ...c,
    ticketDay:day,
    tickets:free?tickets:Math.max(0,tickets-1),
    draftPaidDay:usingPaid?day:c.draftPaidDay,
    draftPaidCount:usingPaid?nextPaidCount:c.draftPaidCount,
    coins:(c.coins??0)-cost,
    draft,
  }
}
export function defeated(d:Draft){
  const m=d.run?.match
  return m?m.teamB.roster.map(p=>m.versions[p.id]!):[]
}
export function recruitable(d:Draft,id:string){
  return !d.lineup.some(x=>edition(x)!.name===edition(id)!.name)
}
export function choose(c:Club,value:string):Club{
  const d=c.draft
  if(!d)return c
  const next=(patch:Partial<Draft>):Club=>({...c,draft:{...d,options:[],...patch}})
  const talent=()=>next({phase:'hex',options:three(Object.keys(hexes).filter(h=>!d.hex.includes(h as Hex)))})
  const advance=(patch:Partial<Draft>)=>next({...patch,phase:d.wins>=3?'extract':'ready',recruit:undefined,legacySlot:undefined})
  if(d.phase==='loot'){
    if(value==='hex')return talent()
    if(value==='boost')return next({phase:'boost',options:d.lineup})
    if(defeated(d).includes(value)&&recruitable(d,value))return next({phase:'replace',recruit:value,options:d.lineup})
    return c
  }
  if((d.phase==='boost'||d.phase==='replace')&&value==='back'&&d.legacySlot===undefined)
    return next({phase:'loot',recruit:undefined})
  if(!d.options.includes(value))return c
  switch(d.phase){
    case 'pick':{
      if(price(value)>spendingLimit(d))return c
      const lineup=[...d.lineup,value],budget=d.budget-price(value)
      if(lineup.length===5)return next({lineup,budget,phase:'hex',options:three(Object.keys(hexes))})
      return next({lineup,budget,options:offers({...d,lineup,budget})})
    }
    case 'hex':return advance({hex:[...d.hex,value as Hex]})
    case 'boost':{
      const boost=Math.min(99-edition(value)!.ovr,(d.boosts[value]??0)+3)
      if(boost<=(d.boosts[value]??0))return c
      return advance({boosts:{...d.boosts,[value]:boost}})
    }
    case 'replace':{
      const old=d.legacySlot===undefined?value:d.lineup[d.legacySlot]!
      const recruit=d.recruit??value
      if(!recruitable(d,recruit))return c
      const boosts={...d.boosts}
      delete boosts[old]
      return advance({boosts,lineup:d.lineup.map(id=>id===old?recruit:id)})
    }
    default:return c
  }
}
export const formatOf=(d:Draft)=>d.wins>=3?3:1
export const rival=(d:Draft)=>CAMPAIGN_STAGES.find(s=>s.id===d.opponent)!
export const rivalRating=(d:Draft)=>[84,88,92,95,98][d.wins]??98
export function kickoff(c:Club,contract:Contract):Club{
  const d=c.draft
  if(!d||d.phase!=='ready'||!Object.prototype.hasOwnProperty.call(contracts,contract))return c
  const stage=rival(d),runId=d.id+'-'+(d.wins+d.losses)
  const baseMastery=[80,83,86,89,92][d.wins]??92
  const match=buildCampaignFixture(runId,{...stage,mapMastery:baseMastery,enemyOvr:rivalRating(d)+(contract==='risk'?4:0)},d.lineup)
  if(contract==='risk'){
    const mastery=match.teamB.mapMastery
    for(const map of Object.keys(mastery) as (keyof typeof mastery)[])mastery[map]+=8
  }
  const team=match.teamA
  // 临时队按胜场磨合，后两轮面对双 BO3 时带入已积累的地图经验。
  for(const map of Object.keys(team.mapMastery) as (keyof typeof team.mapMastery)[])team.mapMastery[map]=80+5*d.wins
  const streakGain=d.hex.includes('连胜势能')?Math.min(2,1+Math.floor(d.wins/2)):0
  for(const p of team.roster){
    const boost=d.boosts[match.versions[p.id]!]??0
    p.rating=Math.min(99,p.rating+boost)
    for(const stat of ['aim','clutch','composure','utility','gameSense'] as const){
      p[stat]=Math.min(99,p[stat]+boost+streakGain+2*d.wins)
    }
    if(d.hex.includes('残局收割机')){
      p.clutch=Math.min(99,p.clutch+5)
      p.composure=Math.min(99,p.composure+5)
    }
    if(d.hex.includes('控图窒息'))p.utility=Math.min(99,p.utility+4)
    if(d.hex.includes('铁血指挥')){
      p.gameSense=Math.min(99,p.gameSense+2)
      if(p.isIgl){
        p.iglCalling=Math.min(99,p.iglCalling!+10)
        p.iglReading=Math.min(99,p.iglReading!+10)
      }
    }
  }
  team.name='选秀梦之队'
  team.attackRating=Math.round(team.roster.reduce((s,p)=>s+p.rating,0)/5)
  team.defenseRating=team.attackRating+(d.hex.includes('控图窒息')?4:0)
  return {...c,draft:{...d,phase:'live',contract,met:undefined,run:{runId,stageId:stage.id,lineup:d.lineup,match}}}
}
export function draftRules(d:Draft,rules:MatchRules):MatchRules{
  const rows=d.lineup.map(id=>edition(id)!)
  const cheap=rows.filter(p=>p.grade==='R'||p.grade==='SR').length
  const dual=rows.filter(p=>p.role==='决斗').length>=2
  const aiHex=d.wins>=4?5:d.wins===3?3:d.wins===2?2:0
  return {...rules,contact(frame,series){
    rules.contact?.(frame,series)
    const a=frame.teamAScore!,b=frame.teamBScore!
    let boost=2*d.hex.length
    if(d.hex.includes('手枪局统御')&&(a+b===0||a+b===12))boost+=10
    if(d.hex.includes('下狗逆袭'))boost+=Math.max(2,cheap*2)
    if(d.hex.includes('决斗双核')&&!frame.firstBloodTaken)boost+=dual?8:3
    if(d.hex.includes('极限翻盘')&&a<b)boost+=b-a>=4?11:7
    frame.teamAStyleRating=Math.min(110,frame.teamAStyleRating!+boost)
    if(aiHex>0)frame.teamBStyleRating=Math.min(110,frame.teamBStyleRating!+aiHex)
  }}
}
export function settleDraft(c:Club,s:FinalSnapshot):Club{
  const d=c.draft,run=d?.run
  if(!d||d.phase!=='live'||!run||s.phase!=='MATCH_END'||s.matchId!==run.match.id)return c
  const {won,score}=validatedResult(run,s,formatOf(d))
  const wins=d.wins+Number(won),losses=d.losses+Number(!won)
  const met=won&&(d.contract!=='blitz'||(formatOf(d)===3?s.bo3.teamBMapsWon===0:
    s.mapScoreRecords[0]!.teamAScore-s.mapScoreRecords[0]!.teamBScore>=5))
  const bounty={...d.bounty,league:d.bounty.league??0}
  if(met&&d.contract==='risk'){bounty.coins+=400;bounty.shards+=2}
  if(met&&d.contract==='blitz'){bounty.league+=1;bounty.shards+=1}
  const draft:Draft={...d,wins,losses,met,bounty,phase:wins===5?'crown':won?'loot':'ready',
    opponent:won&&wins<5?opponent(wins):d.opponent,
    run:{...run,live:undefined,preparation:undefined,settled:{won,score,firstClear:false,coins:0,xp:0,darkShards:0}}}
  return losses===2?pay(c,draft,vault(draft,true)):{...c,draft}
}
