import { AGENTS } from '../data/agents'
import type { AgentRole, PlayerTraitId, Player, PlayerAttributes, Team, TeamSide } from '../types'
import { activeBonds, bonds } from './club'
import type { Card } from './pool'
import { darkMatter, edition, isSupreme, pinnacle, prismatic, trained, type Training } from './development'

type Stat=keyof PlayerAttributes
const roles:Record<Card['role'],[AgentRole,Stat]>={
  决斗:['Duelist','aim'],控场:['Controller','utility'],先锋:['Initiator','gameSense'],哨卫:['Sentinel','composure'],
}
// 五维已包含签名属性，不再加点。实战打法单独指定。
const traits:Record<Stat,string>={
  aim:'24首尔ZmjjKK 23东京ZmjjKK Life whzy 23洛杉矶Demon1 22伊斯坦布尔aspas 22雷克雅未克yay zekken Less 23东京Derke cNed Wo0t Keiko 24上海t3xture something Jinggg BuZz Dep 25多伦多Rarga Kai Cryocells OXY 24上海MiniBoo kaajak Sayf 25曼谷iZu Primmie Meiy Jemkin',
  gameSense:'24首尔nobody Biank heybay yosemite 23洛杉矶Boostio 23洛杉矶C0M leaf trent 23东京Chronicle 23东京Boaster nAts 23东京Leo ANGE1 Enzo Magnum Lakia Zest Laz SiuFatBB BerLIN 24马德里johnqt valyn Sacy Saadhak kiNgg RieNs trexx 24上海Munchkin 25曼谷stax invy',
  clutch:'24首尔Smoggy 25曼谷CHICHOO FengF s0m Shao mindfreak vo0kashu SUYGETSU Flashback',
  utility:'24首尔S1Mon Lysoar Knight 23洛杉矶Ethan bang MaKo f0rsakeN Karon d4v41 SugarZ3ro Spring rushia AAAAY JonahP Zyppan paTiTek PatMen',
  composure:'24首尔CHICHOO 24马德里TenZ 23洛杉矶Jawgemo mada 23东京Alfajer Boo benjyfishy 24首尔Meteor Happywei tex Jamppi',
}
const stats=Object.keys(traits) as Stat[]
export const signature=new Map(stats.flatMap(stat=>traits[stat].split(' ').map(id=>[id,stat] as const)))
export const boosts:Record<string,[Stat,number]>={
  首尔之巅:['composure',2],洛杉矶恶魔:['aim',2],双冠银河战舰:['utility',2],
  残局双神:['clutch',2],中路禁行区:['gameSense',2],五决斗抽象阵:['aim',1],
  四大赛区联军:['gameSense',2],'CN 全华班':['utility',2],双哨卫铁壁:['composure',2],
  顶级指挥大脑阵:['gameSense',2],'EVO 本命领衔':['clutch',2],暗物质银河战舰:['aim',2],
  幻彩神殿:['clutch',2],幻彩四圣:['composure',2],
}

export function attributes(card:Card,active:string[]):PlayerAttributes{
  const trait=signature.get(card.id)
  if(!trait&&!isSupreme(card.id))throw Error('未配置卡牌词条')
  const bonus:PlayerAttributes={aim:0,gameSense:0,utility:0,clutch:0,composure:0}
  let budget=3
  // 幻彩阵容优先分配神殿羁绊，避免先被跨赛区羁绊占满预算。
  const ordered=active.includes('幻彩神殿')?[...bonds.slice(-2),...bonds.slice(0,-2)]:bonds
  for(const b of ordered){
    if(!active.includes(b.name) || (b.ids.length && !b.ids.includes(card.id)))continue
    const [stat,points]=boosts[b.name]!
    const add=Math.min(budget,Math.max(0,points-bonus[stat]))
    bonus[stat]+=add
    budget-=add
  }
  const statCap=prismatic(card.id)&&card.ovr>=100?102:99
  for(const key of stats){
    // Role/signature identity is already included in the approved five dimensions.
    bonus[key]=Math.min(statCap,card[key]+bonus[key])
  }
  return bonus
}

// 空数组会在引擎里按比赛 ID 和槽位派生特质。典藏出场改用可重复的职业打法。
export function playStyle(card:Card):PlayerTraitId[]{
  const pr=prismatic(card.id)
  if(pr)return pr.traits
  const dm=darkMatter(card.id)
  if(dm)return dm.traits
  const peak=pinnacle(card.id)
  if(peak)return peak.traits
  const main:Record<Card['role'],PlayerTraitId>={决斗:'entry_aggro',先锋:'refrag_specialist',哨卫:'lurker',控场:'clutch_master'}
  const result=[main[card.role]]
  if(card.grade==='S')result.push(card.role==='先锋'||card.role==='哨卫'?'clutch_master':'refrag_specialist')
  return result
}

export function buildSide(fixture:string,side:TeamSide,lineup:string[],name:string,target?:number,training?:Training,pure=false) {
  if(lineup.length!==5 || new Set(lineup.map(id=>edition(id)!.name)).size!==5)throw Error('出场名单无效')
  const teamId=fixture+'-'+side
  if(pure)training=undefined
  const active=pure?[]:activeBonds(lineup,training)
  const versions:Record<string,string>={}
  // 赛事阵容有独立的训练评级。保留个人差异，临近上限时按剩余空间同比分配（安全防除零，仅幻彩解禁至 102）。
  const average=lineup.reduce((n,id)=>n+trained(id,training).ovr,0)/5
  const prismCount=lineup.filter(id=>prismatic(id)).length
  const highTarget=target!==undefined&&(target>=99||average>=99)
  const scaleCeil=highTarget?Math.max(102,target!+1,average+1):99
  const scale=target && target>average && scaleCeil>average?(scaleCeil-target)/(scaleCeil-average):1
  const roster:Player[]=lineup.map((version,i)=>{
    const base=trained(version,training)
    const isPrism=Boolean(prismatic(version))
    const shift=target && prismCount<5 ? prismCount*(target+(100-average)*scale-100)/(5-prismCount) : 0
    const ovr=isPrism?base.ovr:target?target+(base.ovr-average)*scale+shift:base.ovr
    const cardCap=isPrism?102:99
    const card={...base,ovr}
    if(target)for(const key of stats)card[key]=Math.max(1,Math.min(cardCap,ovr+(base[key]-base.ovr)*Math.min(1,scale)))
    const id=teamId+'-'+i
    versions[id]=version
    const role=roles[card.role][0]
    return {
      ...(isPrism?{utPrismatic:true}:{}),id,teamId,role,name:card.name,handle:card.name,nationality:'',rating:card.ovr,
      ...attributes(card,active),traits:(training?.[version]?.evo?.stage??0)>=2?[...playStyle(base),'big_game' as const]:playStyle(base),iglReading:card.iglReading,iglCalling:card.iglCalling,
      agentPool:AGENTS.filter(a=>a.role===role).map(a=>a.id),
    }
  })
  const rating=target??Math.round(roster.reduce((sum,p)=>sum+p.rating,0)/5)
  const captain=roster.reduce((p,q)=>(p.iglReading!+p.iglCalling!)>=(q.iglReading!+q.iglCalling!)?p:q)
  captain.isIgl=true
  const team:Team={
    id:teamId,name,shortName:side==='A'?'UT':name,region:'CN',group:'Alpha',roster,
    designatedIglId:captain.id,
    primaryColor:side==='A'?'#4ddbc9':'#ff586b',secondaryColor:'#1c212e',
    budget:0,attackRating:rating,defenseRating:rating,headCoach:null,
    mapMastery:{abyss:80,bind:80,corrode:80,haven:80,lotus:80,summit:80,sunset:80,ascent:80},
  }
  return {team,versions,active}
}
