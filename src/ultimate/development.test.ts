import { expect,it } from 'vitest'
import { initial,read,commit,place,buildUltimateTeamMatchPayload,solve,stageOf,submit,available } from './club'
import { develop, fuse, level, peaks, redeem, specialize, trained } from './development'
import { cards, draw, packKeys, pool } from './pool'
import { ultimateRating } from './ratings'
import { buildSide } from './roster'
import { lineupIssue,rentals } from './duel/model'
import { tactics } from './pressure'
import { enter,fixture } from './cup'
import { POOL_VERSION } from './version'

const squad=['Life','Biank','Karon','Less','leaf']
const ready=()=>({...initial(),played:24,wins:8,awayWins:3,shards:72,training:{Life:{xp:600,path:'strike' as const}},
  owned:Object.fromEntries(pool.map(p=>[p.id,2])),squad})

it('旧版精确迁移，不由历史奖杯、重复卡和荣誉补发成长或巅峰',()=>{
  const old={...ready(),titles:100,earned:['首尔之巅'],poolVersion:'ut-beta-20261227-v1',economyVersion:1}
  let raw=JSON.stringify(old)
  const store={getItem:()=>raw,setItem:(_:string,v:string)=>{raw=v}} as unknown as Storage
  const c=read(store)
  expect(c).toMatchObject({poolVersion:POOL_VERSION,economyVersion:2,played:0,wins:0,awayWins:0,shards:0,training:{},titles:100})
  expect(c.peak).toBeUndefined()
  expect(c.owned).toEqual(old.owned)
  expect(c.squad).toEqual(old.squad)
  expect(raw).toBe(JSON.stringify(old))
  expect(fuse(c,peaks[0]!.id)).toBe(c)
  expect(readAfterCommit()).toMatchObject({revision:1,played:0,earned:old.earned})
  function readAfterCommit(){commit(store,c,{...c,muted:true});return read(store)}
})
it('三个 98 均按五维加权，复用本人照片，所有普通入口与两类联机均排除巅峰',()=>{
  for(const p of peaks){
    expect(ultimateRating(p)).toBe(98)
    expect(p.ovr).toBe(98)
    expect(cards[p.image.slice(4)]!.name).toBe(p.name)
    expect(cards[p.id]).toBeUndefined()
    expect(available(ready(),stageOf(ready(),'clutch')!,p.id)).toBe(0)
    for(const fair of [true,false])expect(lineupIssue([p.id,...rentals.fair.slice(1)],fair)).toBeTruthy()
    expect(place(ready(),0,p.id).squad).toEqual(squad)
    const c=place(fuse(ready(),p.id),0,p.id)
    expect(Object.keys(c.owned)).toHaveLength(60)
    expect(place(c,1,p.image.slice(4))).toBe(c)
    expect(buildUltimateTeamMatchPayload(c)!.lineup[0]!.ovr).toBe(98)
    expect(enter({...c,unlocked:1},'r1',Math.random,'tokyo').cup!.match.teamA.roster[0]).toMatchObject({rating:98,traits:p.traits})
  }
  for(const pack of packKeys)for(let i=0;i<1000;i++){
    const ids=draw(pack,()=>i/1000)
    expect(ids.every(id=>!!cards[id])).toBe(true)
    if(['basic','league','gold'].includes(pack))expect(ids.every(id=>cards[id]!.ovr<95&&!peaks.some(p=>p.image==='art:'+id))).toBe(true)
  }
})
it('一次融合扣费与持有同时落盘，保存失败、过期标签、刷新、跨候选重试不重复发放',()=>{
  let raw=JSON.stringify(ready()),fail=true
  const store={getItem:()=>raw,setItem:(_:string,v:string)=>{if(fail)throw Error('quota');raw=v}} as unknown as Storage
  const c=read(store)
  for(const k of ['played','wins','awayWins','shards','training']){
    const bad={...c,[k]:k==='training'?{}:0}
    expect(fuse(bad,peaks[0]!.id)).toBe(bad)
  }
  expect(fuse(c,'Life')).toBe(c)
  const next=fuse(c,peaks[0]!.id)
  expect(()=>commit(store,c,next)).toThrow('quota')
  expect(read(store)).toEqual(c)
  fail=false
  commit(store,c,next)
  expect(()=>commit(store,c,fuse(c,peaks[1]!.id))).toThrow()
  const n=read(store)
  expect(n).toMatchObject({peak:peaks[0]!.id,shards:0,owned:c.owned})
  for(const p of peaks)expect(fuse(n,p.id)).toBe(n)
  expect(redeem(n)).toBe(n)
  expect(redeem({...n,shards:30})).toMatchObject({shards:0,stock:{elite:1}})
})
it('每档培养都受上限和公式约束，不挪用 IGL，也不影响联机基础卡',()=>{
  for(const p of pool)for(const path of ['strike','support'] as const){
    const n=trained(p.id,{[p.id]:{xp:600,path}})
    expect(n.ovr).toBe(ultimateRating(n))
    expect(n.ovr).toBeLessThanOrEqual(97)
    expect(n.ovr).toBeGreaterThanOrEqual(p.ovr)
    expect(n.iglReading).toBe(p.iglReading)
    expect(n.iglCalling).toBe(p.iglCalling)
    for(const k of ['aim','gameSense','utility','clutch','composure'] as const){
      expect(n[k]).toBeGreaterThanOrEqual(p[k])
      expect(n[k]).toBeLessThanOrEqual(99)
    }
  }
  const c=ready()
  const single=buildSide('r1','A',squad,'UT',undefined,c.training)
  const wire=buildSide('r1','A',squad,'UT')
  expect(single.team.roster[0]!.rating).toBeGreaterThan(wire.team.roster[0]!.rating)
  expect(wire.team.roster[0]!.rating).toBe(cards.Life!.ovr)
  expect(single.team.roster[0]!.traits).toEqual(buildSide('r2','A',squad,'UT').team.roster[0]!.traits)
})
it('替补不涨，重复加速按历史增量封顶，专精一次且只在二级开放',()=>{
  const c={...initial(),squad,owned:{Life:2,Biank:1,MaKo:5}}
  const n={...c,...develop(c,squad,false,false,false)}
  expect(n.training.Life).toMatchObject({xp:140,boost:40})
  expect(n.training.Biank?.xp).toBe(100)
  expect(n.training.MaKo).toBeUndefined()
  expect(specialize(n,'Life','strike')).toBe(n)
  const m={...n,...develop(n,squad,true,true,false)}
  expect(m.training.Life?.xp).toBe(260)
  expect(level(m.training.Life!.xp)).toBe(2)
  const chosen=specialize(m,'Life','strike')
  expect(specialize(chosen,'Life','support')).toBe(chosen)
  const more=develop({...chosen,owned:{Life:20}},squad,false,false,false)
  expect(more.training.Life).toEqual({xp:440,boost:120,path:'strike'})
  expect(more.shards).toBe(7)
})
it('四条 SBC 同时校验实际完赛和多余副本，最后一张不可绕过',()=>{
  for(const q of ['cycle','clutch','demon','king'] as const){
    const c={...ready(),squad:[]}
    const ids=solve(c,stageOf(c,q)!)
    expect(ids.length).toBeGreaterThan(0)
    const locked={...c,played:0}
    expect(submit(locked,q,0,ids)).toBe(locked)
    const one={...c,owned:{...c.owned,[ids[0]!]:1}}
    expect(submit(one,q,0,ids,undefined,true)).toBe(one)
    expect(submit(c,q,0,ids).progress[q]).toBe(1)
  }
})

it('仅杯赛本职适配，巅峰与普通 S 不叠加，不污染原表、跨职或对手',()=>{
  const m=fixture('r1',0,[peaks[0]!.id,'24首尔Smoggy','Karon','Less','Biank'],'tokyo')
  const rules=tactics('tokyo',0,undefined,m)
  const ids=m.teamA.roster.map(p=>p.id)
  const ai=m.teamB.roster[0]!.id
  const original={[ids[0]!]:.025,[ids[1]!]:0,[ai]:.025}
  const test=(agent:string)=>{
    const frame={players:[{playerId:ids[0],agentId:agent},{playerId:ids[1],agentId:'omen'}],
      playerAgentFitBonus:original,teamBStyleRating:92} as unknown as Parameters<typeof rules.contact>[0]
    rules.contact(frame,{} as Parameters<typeof rules.contact>[1])
    expect(frame.playerAgentFitBonus?.[ids[1]!]).toBe(.02)
    expect(frame.playerAgentFitBonus?.[ai]).toBe(.025)
    return frame.playerAgentFitBonus?.[ids[0]!]
  }
  expect(test('jett')).toBeCloseTo(.085)
  expect(test('jett')).toBeCloseTo(.085)
  expect(test('omen')).toBe(.025)
  expect(original[ids[0]!]).toBe(.025)
})
