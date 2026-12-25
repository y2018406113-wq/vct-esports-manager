import { expect,it } from 'vitest'
import { available,commit,initial,key,openPack,read,stageOf,submit,type Club } from './club'
import { enter,settle } from './cup'
import { pool } from './pool'

const lineup=['Life','FengF','Lysoar','Biank','24首尔CHICHOO']
function start(){
  return enter({...initial(),stock:{},squad:lineup,owned:Object.fromEntries(pool.map(p=>[p.id,1]))},'ut-test1',()=>.699999)
}
function final(c:Club,win=true):Parameters<typeof settle>[1]{
  const {id,teamA,teamB}=c.cup!.match
  return {
    matchId:id,teamA,teamB,phase:'MATCH_END',
    bo3:{seriesId:id,bestOf:1,currentMapIndex:0,mapOrder:['haven'],mapScores:[],teamAMapsWon:+win,teamBMapsWon:+!win},
    mapScoreRecords:[{mapId:'haven',teamAScore:win?13:9,teamBScore:win?9:13,
      winnerId:win?teamA.id:teamB.id,mvpPlayerId:(win?teamA:teamB).roster[0]!.id}],
  }
}
it('首轮锁卡，调整首发不改变本届，手动与自动 SBC 均不可消耗报名卡',()=>{
  const c={...start(),squad:['','','','','']}
  const stage=stageOf(c,'clutch')!
  expect(available(c,stage,'Life')).toBe(0)
  expect(submit(c,'clutch',0,lineup.slice(0,3),undefined,true)).toBe(c)
  const second=settle(c,final(c))
  expect(second.cup!.match.teamA.roster.map(p=>second.cup!.match.versions[p.id])).toEqual(lineup)
  expect(enter(second,'another')).toBe(second)
})
it('三胜六包逐轮入库、永久首冠标记、奖项键唯一和上一届结果隔离',()=>{
  let c=start()
  const first=final(c)
  for(let round=0;round<3;round++){
    const report=final(c)
    c=settle(c,report)
    expect(c.stock.basic).toBe(round+1)
    expect(c.titles).toBe(Number(round===2))
    expect(settle(c,report)).toBe(c)
    expect(settle(c,first)).toBe(c)
  }
  expect(c.stock).toEqual({basic:3,league:2,gold:1})
  const receipts=c.cup!.results.flatMap(r=>r.receipts)
  expect(new Set(receipts.map(r=>r.key)).size).toBe(4)
  const retry=enter(c,'ut-test2',()=>.7)
  expect(retry.cup!.results).toEqual([])
  expect(retry.titles).toBe(1)
  expect(settle(retry,first)).toBe(retry)
  expect(settle(retry,final(retry)).stock.league).toBe(3)
})
it('未终场、异常比分不发包，淘汰保留前奖，再战从首轮开始',()=>{
  const c=start()
  expect(settle(c,{...final(c),phase:'ROUND_END'})).toBe(c)
  const bad=final(c)
  bad.mapScoreRecords[0]!.teamBScore=12
  expect(()=>settle(c,bad)).toThrow()
  const second=settle(c,final(c))
  const out=settle(second,final(second,false))
  expect(out.cup!.status).toBe('out')
  expect(out.stock).toEqual({basic:1})
  expect(enter(out,'ut-test3').cup!.results).toEqual([])
})
it('终场与撕包分别单写，异常、重复回调和过期标签不多发不丢失',()=>{
  let raw=JSON.stringify(start()),fail=true
  const store:Storage={length:1,key:()=>key,clear(){},removeItem(){},getItem:()=>raw,setItem:(k:string,v:string)=>{
    expect(k).toBe(key)
    if(fail)throw Error('quota')
    raw=v
  }}
  const c=read(store),s=final(c)
  expect(()=>commit(store,c,settle(c,s))).toThrow('quota')
  expect(read(store)).toEqual(c)
  fail=false
  const paid=commit(store,c,settle(c,s))
  expect(settle(read(store),s).stock.basic).toBe(1)
  expect(()=>commit(store,c,settle(c,s))).toThrow()
  fail=true
  expect(()=>commit(store,paid,openPack(paid,'basic'))).toThrow()
  expect(read(store).stock.basic).toBe(1)
  fail=false
  const opened=commit(store,paid,openPack(paid,'basic'))
  expect(read(store).result).toEqual(opened.result)
  expect(opened.stock.basic).toBe(0)
  expect(openPack(opened,'basic')).toBe(opened)
  expect(()=>commit(store,paid,openPack(paid,'basic'))).toThrow()
})
