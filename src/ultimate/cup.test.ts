import { expect,it } from 'vitest'
import { available,commit,initial,key,openPack,read,stageOf,submit,type Club } from './club'
import { enter,settle } from './cup'
import { fuse,peaks,specialize } from './development'
import { pool } from './pool'

const lineup=['Life','FengF','Lysoar','Biank','whzy']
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

it('只给真实完赛的报名五人记成长，重放、退赛和改首发不转移奖励，两败补一包',()=>{
  const c={...start(),squad:['','','','','']}
  const s=final(c,false)
  expect(settle(c,{...s,phase:'BUY_PHASE'})).toBe(c)
  const out={...c,cup:{...c.cup!,status:'out' as const}}
  expect(settle(out,s)).toBe(out)
  const n=settle(c,s)
  expect(n).toMatchObject({played:1,shards:2,wins:0})
  expect(Object.keys(n.training!)).toEqual(lineup)
  expect(n.training!.Life!.xp).toBe(100)
  expect(settle(n,s)).toBe(n)
  const second=enter({...n,squad:lineup},'ut-test2')
  const lost=settle(second,final(second,false))
  expect(lost).toMatchObject({played:2,shards:4,wins:0,stock:{basic:1}})
  expect(lost.training!.Life!.xp).toBe(200)
})

it('从新档实际拆首赠，合成 24 轮合法 BO1 终场即可达标，不依赖抽中任何指定明星',()=>{
  let c=initial()
  for(const pack of ['basic','basic','basic','league','league'] as const){
    c=openPack(c,pack,()=>.43)
    c.result=undefined
  }
  c.squad=Object.keys(c.owned).slice(0,5)
  const id=peaks[1]!.id
  for(let round=0;round<24;round++){
    if(c.cup?.status!=='active')c=enter(c,'season-'+round.toString(16),()=>.4,round<15?'cn':'tokyo')
    expect(fuse(c,id)).toBe(c)
    // CN 五冠，东京前四届进半决赛后落败，末届首轮负，全部按 BO1 走真实的校验与发奖逻辑。
    c=settle(c,final(c,round<15||round%2===1&&round!==23))
    if(round===2)c=specialize(c,c.squad[0]!,'strike')
  }
  expect(c.played).toBe(24)
  expect(c.shards).toBe(87)
  expect(fuse(c,id).peak).toBe(id)
})
