import { bondProgress, type Club } from './club'
import { pool, type Pack } from './pool'
import { draftPrice as price, darkMatters, edition, isSupreme, peaks } from './development'
import { CAMPAIGN_STAGES, buildCampaignFixture, validatedResult, type CampaignRun, type FinalSnapshot } from './campaign'
import type { MatchRules } from '../engine/SimulationLoop'

export const hexes={
  手枪局统御:'每半场首回合战术 +16',
  残局收割机:'全员冷静、残局 +7',
  下狗逆袭:'每名 R / SR 提供全队战术 +3，至少 +2',
  决斗双核:'首杀前战术 +4，双决斗时提升到 +12',
  铁血指挥:'队长指挥、阅读 +12，全员意识 +3',
  连胜势能:'全队五维 +1，每胜再 +1',
  控图窒息:'全员道具 +6，防守评级 +6',
  极限翻盘:'落后时战术 +10，落后 4 分起 +16',
}
type Hex=keyof typeof hexes
export const positions=['决斗','先锋','控场','哨卫','自由']
export const contracts={
  steady:{name:'稳健推进',rule:'正常难度 · 胜利后掠夺或强化',bonus:'保留本档基础奖励'},
  risk:{name:'绝境豪赌',rule:'对手全图熟练度 +6、均评 +3',bonus:'获胜 +600 VC · +4 暗物质碎片'},
  blitz:{name:'速通零封',rule:'单图净胜 ≥5 分，决赛须 2∶0',bonus:'达标 +1 国际赛金包 · +3 暗物质碎片'},
}
export type Contract=keyof typeof contracts
interface Reward {coins:number,shards:number,gold:number,pack:Pack}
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
  bounty:{coins:number,shards:number,gold:number}
  contract?:Contract
  met?:boolean
  recruit?:string
  receipt?:Reward
  legacySlot?:number
}
export const prizes:{coins:number,pack:Pack,shards:number}[]=[
  {coins:400,pack:'basic',shards:0},{coins:800,pack:'league',shards:0},
  {coins:1400,pack:'league',shards:3},{coins:2400,pack:'gold',shards:6},
  {coins:4000,pack:'elite',shards:12},{coins:6500,pack:'darkMatter',shards:20},
]
export function vault(d:Draft,half=false):Reward{
  const base=prizes[d.wins]!
  const divisor=half?2:1
  const savings=d.lineup.length===5?150*d.budget:0
  return {coins:Math.floor((base.coins+d.bounty.coins+savings)/divisor),
    shards:Math.floor((base.shards+d.bounty.shards)/divisor),gold:Math.floor(d.bounty.gold/divisor),pack:base.pack}
}
function pay(c:Club,d:Draft,reward:Reward):Club{
  const stock={...c.stock}
  stock[reward.pack]=(stock[reward.pack]??0)+1
  if(reward.gold)stock.gold=(stock.gold??0)+reward.gold
  return {...c,stock,coins:(c.coins??0)+reward.coins,darkShards:(c.darkShards??0)+reward.shards,
    crowns:(c.crowns??0)+Number(d.wins===5),draft:{...d,phase:'end',receipt:reward,options:[]}}
}
export function extract(c:Club,choice:'leave'|'push'|'darkMatter'|'legend'):Club{
  const d=c.draft
  if(!d)return c
  if(d.phase==='crown'&&d.wins===5&&(choice==='darkMatter'||choice==='legend'))return pay(c,d,{...vault(d),pack:choice})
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
  const high=[...peaks,...darkMatters].filter(p=>!used.has(p.name)&&(missing.includes(p.role)||missing.length<5-d.lineup.length))
  const add=(id:string)=>{choices.push(id);used.add(edition(id)!.name)}
  if(high.length&&Math.random()<(previous.some(isSupreme)?.72:.28))add(draw(high).id)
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
  return draw(CAMPAIGN_STAGES.filter(s=>s.chapter===wins+1)).id
}
export function startDraft(c:Club,day=new Date().toDateString()):Club{
  if(c.draft&&c.draft.phase!=='end')return c
  const free=day!==c.ticketDay, tickets=c.tickets??0
  const cost=free||tickets?0:1500
  if((c.coins??0)<cost)return c
  const draft:Draft={id:'draft-'+crypto.getRandomValues(new Uint32Array(2)).join('-'),budget:15,rerolls:2,bounty:{coins:0,shards:0,gold:0},lineup:[],boosts:{},hex:[],options:[],phase:'pick',wins:0,losses:0,opponent:opponent(0)}
  draft.options=offers(draft)
  return {...c,ticketDay:day,tickets:free?tickets:Math.max(0,tickets-1),coins:(c.coins??0)-cost,draft}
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
export const formatOf=(d:Draft)=>d.wins===4?3:1
export const rival=(d:Draft)=>CAMPAIGN_STAGES.find(s=>s.id===d.opponent)!
export const rivalRating=(d:Draft)=>76+4*d.wins
export function kickoff(c:Club,contract:Contract):Club{
  const d=c.draft
  if(!d||d.phase!=='ready'||!Object.hasOwn(contracts,contract))return c
  const stage=rival(d),runId=d.id+'-'+(d.wins+d.losses)
  const match=buildCampaignFixture(runId,{...stage,enemyOvr:rivalRating(d)+(contract==='risk'?3:0)},d.lineup)
  if(contract==='risk'){
    const mastery=match.teamB.mapMastery
    for(const map of Object.keys(mastery) as (keyof typeof mastery)[])mastery[map]+=6
  }
  const team=match.teamA
  for(const p of team.roster){
    const boost=d.boosts[match.versions[p.id]!]??0
    p.rating=Math.min(99,p.rating+boost)
    for(const stat of ['aim','clutch','composure','utility','gameSense'] as const){
      p[stat]=Math.min(99,p[stat]+boost+(d.hex.includes('连胜势能')?1+d.wins:0))
    }
    if(d.hex.includes('残局收割机')){
      p.clutch=Math.min(99,p.clutch+7)
      p.composure=Math.min(99,p.composure+7)
    }
    if(d.hex.includes('控图窒息'))p.utility=Math.min(99,p.utility+6)
    if(d.hex.includes('铁血指挥')){
      p.gameSense=Math.min(99,p.gameSense+3)
      if(p.isIgl){
        p.iglCalling=Math.min(99,p.iglCalling!+12)
        p.iglReading=Math.min(99,p.iglReading!+12)
      }
    }
  }
  team.name='选秀梦之队'
  team.attackRating=Math.round(team.roster.reduce((s,p)=>s+p.rating,0)/5)
  team.defenseRating=team.attackRating+(d.hex.includes('控图窒息')?6:0)
  return {...c,draft:{...d,phase:'live',contract,met:undefined,run:{runId,stageId:stage.id,lineup:d.lineup,match}}}
}
export function draftRules(d:Draft,rules:MatchRules):MatchRules{
  const rows=d.lineup.map(id=>edition(id)!)
  const cheap=rows.filter(p=>p.grade==='R'||p.grade==='SR').length
  const dual=rows.filter(p=>p.role==='决斗').length>=2
  return {...rules,contact(frame,series){
    rules.contact?.(frame,series)
    const a=frame.teamAScore!,b=frame.teamBScore!
    let boost=0
    if(d.hex.includes('手枪局统御')&&(a+b===0||a+b===12))boost+=16
    if(d.hex.includes('下狗逆袭'))boost+=Math.max(2,cheap*3)
    if(d.hex.includes('决斗双核')&&!frame.firstBloodTaken)boost+=dual?12:4
    if(d.hex.includes('极限翻盘')&&a<b)boost+=b-a>=4?16:10
    frame.teamAStyleRating=Math.min(120,frame.teamAStyleRating!+boost)
  }}
}
export function settleDraft(c:Club,s:FinalSnapshot):Club{
  const d=c.draft,run=d?.run
  if(!d||d.phase!=='live'||!run||s.phase!=='MATCH_END'||s.matchId!==run.match.id)return c
  const {won,score}=validatedResult(run,s,formatOf(d))
  const wins=d.wins+Number(won),losses=d.losses+Number(!won)
  const met=won&&(d.contract!=='blitz'||(formatOf(d)===3?s.bo3.teamBMapsWon===0:
    s.mapScoreRecords[0]!.teamAScore-s.mapScoreRecords[0]!.teamBScore>=5))
  const bounty={...d.bounty}
  if(met&&d.contract==='risk'){bounty.coins+=600;bounty.shards+=4}
  if(met&&d.contract==='blitz'){bounty.gold++;bounty.shards+=3}
  const draft:Draft={...d,wins,losses,met,bounty,phase:wins===5?'crown':won?'loot':'ready',
    opponent:won&&wins<5?opponent(wins):d.opponent,
    run:{...run,live:undefined,preparation:undefined,settled:{won,score,firstClear:false,coins:0,xp:0,darkShards:0}}}
  return losses===2?pay(c,draft,vault(draft,true)):{...c,draft}
}
