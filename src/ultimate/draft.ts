import type { Club } from './club'
import { pool, type Pack } from './pool'
import { darkMatters, edition, peaks } from './development'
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
export interface Draft {
  id:string
  lineup:string[]
  boosts:Record<string,number>
  hex:Hex[]
  options:string[]
  phase:'pick'|'hex'|'ready'|'live'|'loot'|'boost'|'swap'|'replace'|'end'
  wins:number
  losses:number
  opponent:string
  slot?:number
  run?:CampaignRun
}
export const prizes:{coins:number,pack:Pack,shards:number}[]=[
  {coins:100,pack:'basic',shards:0},{coins:250,pack:'basic',shards:0},
  {coins:600,pack:'league',shards:0},{coins:1200,pack:'gold',shards:0},
  {coins:1450,pack:'gold',shards:1},{coins:1900,pack:'elite',shards:2},
]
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
function offers(d:Draft,slot?:number){
  const old=slot===undefined?undefined:edition(d.lineup[slot]!)!
  const role=old?.role??nextRole(d)
  const available=(p:{name:string})=>!d.lineup.some(id=>edition(id)!.name===p.name)
  const high=[...peaks,...darkMatters].filter(available)
  const normal=pool.filter(p=>available(p)&&(role==='自由'||p.role===role))
  const choices:string[]=[]
  const add=(id:string)=>{
    if(choices.length<3&&!choices.some(x=>edition(x)!.name===edition(id)!.name))choices.push(id)
  }
  if(old){
    const better=[...high,...pool.filter(available)].filter(p=>p.ovr>=88&&p.ovr>old.ovr)
    for(const p of better.filter(p=>p.role===role).sort((a,b)=>b.ovr-a.ovr))add(p.id)
    for(const p of three(better))add(p.id)
    for(const p of [...better,...normal.filter(p=>p.ovr>=88),...high,...pool.filter(available).filter(p=>p.ovr>=88)])add(p.id)
  }else{
    if(high.length&&Math.random()<.28){
      const missing=high.filter(p=>!d.lineup.some(id=>edition(id)!.role===p.role))
      add(draw(missing.length?missing:high).id)
    }
    while(choices.length<3&&normal.length){
      const p=draw(normal)
      add(p.id)
      normal.splice(normal.indexOf(p),1)
    }
  }
  return choices
}
function opponent(wins:number){
  return draw(CAMPAIGN_STAGES.filter(s=>s.chapter===wins+1)).id
}
export function startDraft(c:Club,day=new Date().toDateString()):Club{
  if(c.draft&&c.draft.phase!=='end')return c
  const free=day!==c.ticketDay, tickets=c.tickets??0
  const cost=free||tickets?0:1200
  if((c.coins??0)<cost)return c
  const draft:Draft={id:'draft-'+crypto.getRandomValues(new Uint32Array(2)).join('-'),lineup:[],boosts:{},hex:[],options:[],phase:'pick',wins:0,losses:0,opponent:opponent(0)}
  draft.options=offers(draft)
  return {...c,ticketDay:day,tickets:free?tickets:Math.max(0,tickets-1),coins:(c.coins??0)-cost,draft}
}
export function choose(c:Club,value:string):Club{
  const d=c.draft
  if(!d)return c
  const next=(patch:Partial<Draft>):Club=>({...c,draft:{...d,options:[],...patch}})
  const talent=(lineup=d.lineup)=>next({lineup,phase:'hex',options:three(Object.keys(hexes).filter(h=>!d.hex.includes(h as Hex)))})
  if(d.phase==='loot'){
    if(value==='hex')return talent()
    if(value==='boost'||value==='swap')return next({phase:value,options:d.lineup})
  }
  if(!d.options.includes(value))return c
  switch(d.phase){
    case 'pick':{
      const lineup=[...d.lineup,value]
      if(lineup.length===5)return talent(lineup)
      return next({lineup,options:offers({...d,lineup})})
    }
    case 'hex':return next({phase:'ready',hex:[...d.hex,value as Hex]})
    case 'boost':return next({phase:'ready',boosts:{...d.boosts,[value]:(d.boosts[value]??0)+3}})
    case 'swap':{
      const slot=d.lineup.indexOf(value)
      return next({phase:'replace',slot,options:offers(d,slot)})
    }
    case 'replace':{
      const boosts={...d.boosts}
      delete boosts[d.lineup[d.slot!]!]
      return next({phase:'ready',boosts,lineup:d.lineup.map((id,i)=>i===d.slot?value:id)})
    }
    default:return c
  }
}
export const formatOf=(d:Draft)=>d.wins===4?3:1
export const rival=(d:Draft)=>CAMPAIGN_STAGES.find(s=>s.id===d.opponent)!
export function kickoff(c:Club):Club{
  const d=c.draft
  if(!d||d.phase!=='ready')return c
  const stage=rival(d),runId=d.id+'-'+(d.wins+d.losses)
  const match=buildCampaignFixture(runId,{...stage,enemyOvr:76+4*d.wins},d.lineup)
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
  return {...c,draft:{...d,phase:'live',run:{runId,stageId:stage.id,lineup:d.lineup,match}}}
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
  const end=wins===5||losses===2
  const {coins,pack,shards}=prizes[wins]!
  const draft:Draft={...d,wins,losses,phase:end?'end':won?'loot':'ready',opponent:end?d.opponent:opponent(wins),
    run:{...run,live:undefined,preparation:undefined,settled:{won,score,firstClear:false,coins:end?coins:0,xp:0,darkShards:end?shards:0}}}
  if(!end)return {...c,draft}
  return {...c,draft,coins:(c.coins??0)+coins,stock:{...c.stock,[pack]:(c.stock[pack]??0)+1},
    crowns:(c.crowns??0)+Number(wins===5),darkShards:(c.darkShards??0)+shards}
}
