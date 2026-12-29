import { expect,it } from 'vitest'
import { computeAIStepAction,createInitialBPVetoState } from '../engine/BPEngine'
import { MatchSimulator } from '../engine/SimulationLoop'
import { activeBonds,initial,openPack } from './club'
import { enter,fixture,format,levels,order,tierCleared,tourRequirements,tours,unlocked } from './cup'
import { MAX_XP } from './development'
import { cnIssue,fitCN,rating } from './eligibility'
import { darkMatterIds, cards, pool } from './pool'
import { scouting,tactics } from './pressure'

const all=Object.fromEntries(pool.map(p=>[p.id,1]))
const legends=tours.world.field[2]!.ids
const fullProgress=()=>({
  played:36,
  darkOwned:[...darkMatterIds],
  training:{Life:{xp:MAX_XP,path:'strike' as const},Biank:{xp:MAX_XP,path:'strike' as const},Karon:{xp:MAX_XP,path:'strike' as const}},
})
it('五次首赠无论顺序都能组队，任选五名均评在 77–82，常规库存和旧档不降档',()=>{
  let seed=471
  const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
  for(let i=0;i<500;i++){
    let c=initial()
    const list=['basic','basic','basic','league','league'] as const
    for(const k of i%2?list:[...list].reverse()){
      c=openPack(c,k,random)
      expect(c.result!.ids.map(id=>cards[id]!.grade)).toEqual(['SR','R','R'])
      c.result=undefined
    }
    const owned=Object.keys(c.owned).map(id=>cards[id]!)
    expect(owned.every(p=>p.ovr>=77&&p.ovr<=82)).toBe(true)
    expect(new Set(owned.map(p=>p.name)).size).toBeGreaterThanOrEqual(5)
    for(const gifts of [c.gifts,undefined]){
      const next=openPack({...c,gifts,stock:{basic:1}},'basic',()=>0)
      expect(cards[next.result!.ids[0]!]!.grade).toBe('S')
    }
  }
})
it('同档新手包不覆盖比赛所得的正常掉率',()=>{
  const c=initial()
  c.stock.basic=4
  const next=openPack(c,'basic',()=>0)
  expect(cards[next.result!.ids[0]!]!.grade).toBe('S')
  expect(next.gifts!.basic).toBe(3)
  const gift=openPack({...next,result:undefined},'basic',()=>0)
  expect(cards[gift.result!.ids[0]!]!.grade).toBe('SR')
})
it('CN 双重门槛、同人不同版和恰好 84 分，五档解锁台阶与全明星 Boss 重构校验',()=>{
  const club={...initial(),...fullProgress(),squad:legends,owned:all,unlocked:4}
  expect(enter(club,'r1')).toBe(club)
  expect(cnIssue(['24首尔ZmjjKK','23洛杉矶Demon1','yosemite','Magnum','mindfreak'])).toContain('S 卡 2')
  expect(cnIssue(['something','Less','MaKo','Life','Jinggg'])).toContain('超出')
  const squad=fitCN(club)!
  expect(rating(squad)).toBe(84)
  expect(cnIssue(squad)).toBe('')
  expect(new Set(squad.map(id=>cards[id]!.name)).size).toBe(5)
  expect(enter({...club,squad},'r1').cup!.lineup).toEqual(squad)
  expect(fitCN(initial())).toBeUndefined()
  for(const tour of order.slice(1))expect(enter(club,'r1',Math.random,tour).cup!.lineup).toEqual(legends)
  // Verify 5-tier cup unlock gates
  expect(tourRequirements({...initial(),unlocked:2,played:11},'la').unlocked).toBe(false)
  expect(tourRequirements({...initial(),unlocked:2,played:12},'la').unlocked).toBe(true)
  expect(tourRequirements({...initial(),unlocked:3,played:24,owned:all,training:{Life:{xp:1200}}},'seoul').unlocked).toBe(false)
  expect(tourRequirements({...initial(),unlocked:3,played:24,owned:all,training:{Life:{xp:1200},Biank:{xp:1200}}},'seoul').unlocked).toBe(true)
  expect(tourRequirements({...initial(),unlocked:4,played:36,owned:all,training:{Life:{xp:MAX_XP},Biank:{xp:MAX_XP}}},'world').unlocked).toBe(false)
  expect(tourRequirements({...initial(),unlocked:4,played:36,owned:all,training:{Life:{xp:MAX_XP},Biank:{xp:MAX_XP},Karon:{xp:MAX_XP}}},'world').unlocked).toBe(true)
})
it('旧首尔夺冠记录解锁终局，满足培养台阶后重打东京不会回退',()=>{
  const old=enter({...initial(),...fullProgress(),squad:legends,owned:all,unlocked:3},'r1',Math.random,'seoul')
  old.cup!.status='won'
  expect(tierCleared(old)).toBe(4)
  expect(unlocked(old)).toBe(4)
  expect(enter(old,'r2',Math.random,'tokyo').unlocked).toBe(4)
})
it('15 队实际评级、各轮图熟与世界决赛校准、不降级传奇 IGL、AI 正向词条与终局五暗物质全明星',()=>{
  expect(legends).toEqual(['黑卡·Demon1','黑卡·ZmjjKK','黑卡·Chronicle','黑卡·Boaster','黑卡·CHICHOO'])
  const expectedMastery={cn:70,tokyo:79,la:84,seoul:90,world:93}
  for(const tour of order)for(const round of [0,1,2]){
    const m=fixture('r1',round,legends,tour)
    const roster=m.teamB.roster
    expect(roster.reduce((sum,v)=>sum+v.rating,0)/5).toBeCloseTo(levels[tour][round]!,8)
    for(const v of roster){
      expect(Math.max(v.aim,v.gameSense,v.composure,v.utility,v.clutch)).toBeLessThanOrEqual(99)
      expect(v.traits.length).toBeGreaterThan(0)
      expect(v.traits).not.toContain('streaky')
    }
    expect(Object.values(m.teamA.mapMastery).every(v=>v===80)).toBe(true)
    expect(Math.min(...Object.values(m.teamB.mapMastery).slice(0,7))).toBe(tour==='world' && round===2?90:expectedMastery[tour])
    const expectedBo=tour==='cn'?[1,1,1]:tour==='tokyo'?[1,3,5]:[3,3,5]
    expect(format(tour,round)).toBe(expectedBo[round])
  }
  // Legendary IGLs are not downgraded
  const fnc=fixture('r1',2,legends,'tokyo').teamB.roster.find(p=>p.name==='Boaster')!
  expect(fnc.iglCalling).toBe(99)
  const eg=fixture('r1',2,legends,'la').teamB.roster.find(p=>p.name==='Boostio')!
  expect(eg.iglCalling).toBe(98)
  const edg=fixture('r1',2,legends,'seoul').teamB.roster.find(p=>p.name==='nobody')!
  expect(edg.iglCalling).toBe(97)
  expect(['tokyo','la','seoul'].map(id=>activeBonds(tours[id as keyof typeof tours].field[2]!.ids)[0])).toEqual(['双冠银河战舰','洛杉矶恶魔','首尔之巅'])
  expect(legends.every(id=>id.startsWith('黑卡·'))).toBe(true)
})
it('二档起按玩家常选图定向禁图',()=>{
  expect(scouting('cn',['bind','bind'])).toBeUndefined()
  expect(scouting('tokyo',['bind'])).toBeUndefined()
  const {teamA,teamB}=fixture('r1',2,legends,'tokyo')
  const veto=createInitialBPVetoState({teamA,teamB,userSide:'A',bestOf:3,vetoFirstSide:'B'})
  veto.scoutTarget=scouting('tokyo',['bind','lotus','bind'])
  expect(computeAIStepAction(veto).mapId).toBe('bind')
})
it.each(['tokyo','la','seoul','world'] as const)('%s 实际暂停与断点、连败止血只扣一份',tour=>{
  const {teamA,teamB,id}=fixture('r1',2,legends,tour)
  const news:string[]=[]
  const rules=tactics(tour,2,s=>news.push(s))
  const game=new MatchSimulator({teamA,teamB,matchId:id,bestOf:3,mapOrder:['bind','haven','sunset'],rules})
  const before=game.exportSessionState(false)!
  const history=Array(5).fill({winnerSide:'A'})
  for(let i=1;i<=5;i++){
    rules.onBuy(game,history.slice(0,i),'B')
    const trigger=tour==='la'?4:tour==='world'?2:3
    expect(news.length).toBe(tour==='tokyo'||i<trigger?0:1)
  }
  const save=game.exportSessionState(false)!
  expect(save.timeoutsLeftB).toBe(before.timeoutsLeftB-news.length)
  expect(save.timeoutsLeftA).toBe(before.timeoutsLeftA)
  expect(!!save.timeoutBuffStateB).toBe(tour!=='tokyo')
  const resume=MatchSimulator.restore(JSON.parse(JSON.stringify(save)),undefined,true,rules)
  expect(resume.exportSessionState(false)!.timeoutBuffStateB).toEqual(save.timeoutBuffStateB)
})

it('决赛压迫效果只覆盖指定时机，首杀后回落，攻守互换不易主',()=>{
  function power(tour:'la'|'seoul',map:number,changes:Record<string,unknown>,round=2){
    const rules=tactics(tour,round)
    const frame={teamAScore:6,teamBScore:5,teamBStyleRating:95,teamAStyleRating:91,
      players:[{teamSide:'B',playerId:'b'},{teamSide:'A',playerId:'a'}],...changes}
    rules.contact(frame as Parameters<typeof rules.contact>[0],{currentMapIndex:map} as Parameters<typeof rules.contact>[1])
    expect(frame.teamAStyleRating).toBe(91)
    return frame.teamBStyleRating
  }
  expect(power('la',0,{})).toBe(103)
  expect(power('la',0,{firstBloodTaken:true})).toBe(95)
  expect(power('la',0,{},1)).toBe(95)
  expect(power('seoul',0,{clutchPlayerId:'a'})).toBe(95)
  expect(power('seoul',0,{clutchPlayerId:'b'})).toBe(102)
  expect(power('seoul',1,{teamAScore:12})).toBe(102)
  expect(power('seoul',2,{teamBScore:12,clutchPlayerId:'b'})).toBe(102)
})
