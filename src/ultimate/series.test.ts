import { expect,it } from 'vitest'
import { bonds,commit,initial,openPack,read,type Club } from './club'
import { enter,format,order,settle,tours,unlocked,type Tour } from './cup'
import { MAX_XP,edition,trained } from './development'
import { cards,championPool,darkMatterIds,draw,packs,pool } from './pool'
import { MatchSimulator } from '../engine/SimulationLoop'

const readyProgress=()=>({
  played:36,
  training:{Life:{xp:MAX_XP,path:'strike' as const},Biank:{xp:MAX_XP,path:'strike' as const},Karon:{xp:MAX_XP,path:'strike' as const}},
})
function start(tour:Tour){
  const c={...initial(),...readyProgress(),unlocked:4,stock:{},darkOwned:[...darkMatterIds],squad:tour==='cn'?tours.cn.field[0]!.ids:tours[tour].field[2]!.ids,owned:Object.fromEntries(pool.map(p=>[p.id,1]))}
  return enter(c,'test-1',()=>0.5,tour)
}
function end(c:Club,outcomes:string,bestOfOverride?:1|3|5):Parameters<typeof settle>[1]{
  const {id,teamA,teamB}=c.cup!.match
  const bo=bestOfOverride??format(c.cup!.tour??'cn',c.cup!.results.length)
  const poolMaps=['haven','bind','sunset','lotus','abyss'] as const
  const mapOrder=poolMaps.slice(0,bo)
  const wins=outcomes.split('').filter(s=>s==='A').length
  return {matchId:id,teamA,teamB,phase:'MATCH_END',bo3:{bestOf:bo,mapOrder:[...mapOrder],seriesId:id,
    currentMapIndex:outcomes.length-1,mapScores:[],teamAMapsWon:wins,teamBMapsWon:outcomes.length-wins},
    mapScoreRecords:[...outcomes].map((v,i)=>({mapId:mapOrder[i]!,teamAScore:v==='A'?15:13,teamBScore:v==='A'?13:15,
      winnerId:v==='A'?teamA.id:teamB.id,mvpPlayerId:teamA.roster[0]!.id}))}
}
function finals(tour:Tour){
  let c=start(tour)
  for(let i=0;i<2;i++){
    const bo=format(tour,i)
    c=settle(c,end(c,bo===1?'A':'AA'))
  }
  return c
}
it('沿用旧首冠解锁东京，逐级解锁且重打低档不降级',()=>{
  expect(unlocked({...initial(),titles:3})).toBe(1)
  const base={...start('cn'),cup:undefined,unlocked:undefined}
  expect(enter(base,'test-2',Math.random,'tokyo')).toBe(base)
  order.forEach((t,i)=>{
    const c={...finals(t),unlocked:i}
    expect(settle(c,end(c,t==='cn'?'A':'AAA')).unlocked).toBe(Math.min(4,i+1))
  })
})
it.each(['tokyo','la','seoul','world'] as const)('%s 总决赛真 BO5 只按系列记一次，胜奖与冠军另计，败者保留两包',tour=>{
  const c=finals(tour)
  expect(settle(c,{...end(c,'AAA'),phase:'ROUND_END'})).toBe(c)
  expect(()=>settle(c,end(c,'AA',3))).toThrow()
  expect(()=>settle(c,end(c,'AA'))).toThrow()
  expect(()=>settle(c,end(c,'AAAB'))).toThrow()
  for(const line of ['AAA','AABA','ABABA','BABAB','BBAB','BBB']){
    const s=end(c,line)
    const next=settle(JSON.parse(JSON.stringify(c)),s)
    const won=line.endsWith('A')
    expect(next.cup!.status).toBe(won?'won':'out')
    expect(settle(next,s)).toBe(next)
    expect(next.unlocked).toBe(4)
    expect(next.cup!.results[2]!.receipts.map(r=>r.packs)).toEqual(won?[[next.cup!.winPacks[2]!],tours[tour].bonus]:[])
    if(tours[tour].reward)expect(next.stock[tours[tour].reward!]).toBe(won?3:2)
    else expect(next.stock.basic).toBe(won?3:2)
  }
})
it('BO5 双页冲突、终场和撕封写失败可恢复，重载不重抽',()=>{
  let raw=JSON.stringify(finals('la')),reject=true
  const store:Storage={length:1,clear(){},removeItem(){},key:()=>null,getItem:()=>raw,setItem:(_:string,v:string)=>{if(reject)throw Error('quota');raw=v}}
  const c=read(store),s=end(c,'ABABA')
  expect(()=>commit(store,c,settle(c,s))).toThrow('quota')
  expect(read(store)).toEqual(c)
  reject=false
  const paid=commit(store,c,settle(c,s))
  expect(()=>commit(store,c,settle(c,s))).toThrow()
  expect(settle(read(store),s).stock).toEqual({gold:3,laWinner:1})
  reject=true
  expect(()=>commit(store,paid,openPack(paid,'laWinner'))).toThrow()
  expect(read(store)).toEqual(paid)
  reject=false
  const opened=commit(store,paid,openPack(paid,'laWinner'))
  expect(openPack(read(store),'laWinner')).toEqual(opened)
  expect(opened.stock.laWinner).toBe(0)
  expect(opened.result?.ids).toHaveLength(3)
})
it.each(['laWinner','seoulWinner'] as const)('%s 冠军分支边界、穷举权重及十万次实抽',pack=>{
  const la=pack==='laWinner'
  const sRate=packs[pack].s
  const target=(id:string)=>la?id==='23洛杉矶Demon1':bonds[0]!.ids.includes(id)
  let prob=0
  for(const s of [true,false]){
    const t=la?(s?.8:0):s?.9:.8
    const special=championPool(pack,s,0),all=championPool(pack,s,t)
    expect(all).toHaveLength(s?18:22)
    for(const list of [special,all])expect(list.every(c=>c.grade===(s?'S':'SSR'))).toBe(true)
    const rate=(a:typeof all)=>a.filter(c=>target(c.id)).length/a.length
    prob+=(s?sRate:1-sRate)*(t*rate(special)+(1-t)*rate(all))
  }
  let seed=569,hits=0
  for(let i=0;i<100000;i++){
    const id=draw(pack,()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296))[0]!
    if(target(id))hits++
  }
  expect(Math.abs(hits/100000-prob)).toBeLessThan(.005)
})
it.each(['la','seoul'] as const)('%s 真引擎同卡镜像 BO5 换图续播，技能击杀与战报不串队',tour=>{
  const c=finals(tour),m=c.cup!.match
  const ids=Object.keys(m.versions)
  expect(new Set(ids).size).toBe(10)
  expect(new Set(Object.values(m.versions)).size).toBe(5)
  const sides=new Map([...m.teamA.roster,...m.teamB.roster].map(p=>[p.id,p.teamId===m.teamA.id?'A':'B']))
  const expectedXp=tour==='la'?170:220
  for(const p of m.teamA.roster){
    const id=m.versions[p.id]!
    if(cards[id])expect(c.training?.[id]?.xp).toBe(expectedXp)
    expect(p.rating).toBe(trained(id,c.training).ovr)
    expect(p.rating).toBeGreaterThanOrEqual(edition(id)!.ovr)
  }
  const sim=new MatchSimulator({teamA:m.teamA,teamB:m.teamB,matchId:m.id,bestOf:5,mapOrder:['bind','haven','sunset','lotus','abyss'],
    initialScore:{teamARounds:12,teamBRounds:0,roundNumber:13}})
  sim.fastForwardMap()
  const state=sim.exportSessionState(false)!
  expect(state.bo3.currentMapIndex).toBe(1)
  expect(state.bestOf).toBe(5)
  // 第二图也从换边赛点断点开始，完整五图续播与结算
  Object.assign(state,{teamARounds:12,teamBRounds:0,roundNumber:13,attackingSide:'B'})
  const game=MatchSimulator.restore(JSON.parse(JSON.stringify(state)))
  game.skipBuyPhase()
  game.setSimSpeed(4)
  let skills=0,kills=0,bad=false
  for(let i=0;i<1000 && (!skills||!kills);i++)game.step(.1,s=>{
    for(const a of s.activeUtilities){skills++;if(!sides.has(a.ownerPlayerId)||a.ownerSide&&sides.get(a.ownerPlayerId)!==a.ownerSide)bad=true}
    for(const k of s.killFeed){kills++;if(sides.get(k.killerId)!==k.killerSide||sides.get(k.victimId)!==k.victimSide)bad=true}
  })
  expect(skills*kills).toBeGreaterThan(0)
  expect(bad).toBe(false)
  game.fastForwardMatch()
  const report=game.getSnapshot()
  expect(report.seriesTotals.map(p=>p.playerId).sort()).toEqual(ids.sort())
  for(const map of report.mapScoreRecords)expect(map.playerTotals!.every(p=>sides.get(p.playerId)===p.teamSide)).toBe(true)
  expect(settle(c,report).cup!.results.length).toBe(3)
},30000)

it('全明星首冠和重夺都只发一份巅峰精选，重播不重复领奖',()=>{
  let c=start('world')
  for(let run=1;run<=2;run++){
    if(run===2)c=enter(c,'test-2',Math.random,'world')
    for(const result of ['AA','ABA','BAABA']){
      const report=end(c,result)
      c=settle(c,report)
      expect(settle(c,report)).toBe(c)
    }
    expect(c.stock).toEqual({gold:3*run,legend:run})
    expect(c.titles).toBe(run)
  }
})
