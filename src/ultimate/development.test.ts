import { expect,it } from 'vitest'
import { initial,read,commit,openPack,place,placeIssue,buildUltimateTeamMatchPayload,solve,stageOf,submit,available,type Club } from './club'
import { cardCap,develop,fuse,GRADE_CAP,level,MAX_XP,milestones,ownedPeaks,peakFusionTiers,peaks,pinnacle,redeem,specialize,trained } from './development'
import { cards,draw,packKeys,pool } from './pool'
import { ultimateRating } from './ratings'
import { buildSide } from './roster'
import { lineupIssue,rentals } from './duel/model'
import { tactics } from './pressure'
import { enter,fixture } from './cup'
import { ECONOMY_VERSION, POOL_VERSION } from './version'

const squad=['Life','Biank','Karon','Less','leaf']
const mastered=(ids:string[])=>Object.fromEntries(ids.map(id=>[id,{xp:MAX_XP,path:'strike' as const}]))
const ready=(masters=['23洛杉矶Demon1','22伊斯坦布尔aspas','24首尔ZmjjKK','Life','Biank']):Club=>({
  ...initial(),
  played:60,wins:35,awayWins:20,laPlusWins:15,shards:180,
  training:mastered(masters),
  owned:Object.fromEntries(pool.map(p=>[p.id,2])),
  squad,
})

it('旧版精确迁移，不由历史奖杯、重复卡和荣誉补发成长或巅峰，旧峰无损迁入 peaksOwned',()=>{
  const oldV1={...ready(),titles:100,earned:['首尔之巅'],poolVersion:'ut-beta-20261227-v1',economyVersion:1}
  let raw=JSON.stringify(oldV1)
  const store={getItem:()=>raw,setItem:(_:string,v:string)=>{raw=v}} as unknown as Storage
  const c=read(store)
  expect(c).toMatchObject({poolVersion:POOL_VERSION,economyVersion:ECONOMY_VERSION,trainingVersion:3,played:0,wins:0,awayWins:0,laPlusWins:0,shards:0,training:{},titles:100,peaksOwned:[],peaksFused:[],prismaticOwned:[],prismaticShards:0})
  expect(c.peak).toBeUndefined()
  expect(c.owned).toEqual(oldV1.owned)
  expect(fuse(c,peaks[0]!.id)).toBe(c)
  commit(store,c,{...c,muted:true})
  expect(read(store)).toMatchObject({revision:1,played:0,earned:oldV1.earned})

  // Beta 2.1/2.2 save with peak -> migrates to peaksOwned & peaksFused
  const oldV2={...initial(),trainingVersion:2 as const,peak:peaks[0]!.id,peaksOwned:undefined,peaksFused:undefined,
    training:{'24首尔Smoggy':{xp:600,path:'strike' as const}},owned:{'24首尔Smoggy':1}}
  let raw2=JSON.stringify(oldV2)
  const store2={getItem:()=>raw2,setItem:(_:string,v:string)=>{raw2=v}} as unknown as Storage
  const m2=read(store2)
  expect(m2.trainingVersion).toBe(3)
  expect(m2.peaksOwned).toEqual([peaks[0]!.id])
  expect(m2.peaksFused).toEqual([peaks[0]!.id])
  expect(m2.training!['24首尔Smoggy']!.xp).toBe(MAX_XP)
})

it('三个 98 均按五维加权，复用本人照片，普通 60 卡池与联机排除巅峰，且支持金/精选包极低概率直出与重复补偿',()=>{
  for(const p of peaks){
    expect(ultimateRating(p)).toBe(98)
    expect(p.ovr).toBe(98)
    expect(cards[p.image.slice(4)]!.name).toBe(p.name)
    expect(cards[p.id]).toBeUndefined()
    expect(available(ready(),stageOf(ready(),'clutch')!,p.id)).toBe(0)
    for(const fair of [true,false])expect(lineupIssue([p.id,...rentals.fair.slice(1)],fair)).toBeTruthy()
    expect(place(ready(),0,p.id).squad).toEqual(squad)
    const c=place(fuse(ready(),p.id),0,p.id)
    expect(Object.keys(c.owned)).toHaveLength(96)
    expect(place(c,1,p.image.slice(4))).toBe(c)
    expect(buildUltimateTeamMatchPayload(c)!.lineup[0]!.ovr).toBe(98)
    expect(enter({...c,unlocked:1},'r1',Math.random,'tokyo').cup!.match.teamA.roster[0]).toMatchObject({rating:98,traits:p.traits})
  }
  // basic/league strictly 0% peak; gold/elite/legend direct-pull peak works & duplicate peak compensates +120 shards + 1 elite
  for(const pack of packKeys)for(let i=0;i<500;i++){
    const ids=draw(pack,()=>i/500)
    if(pack==='basic'||pack==='league')expect(ids.every(id=>!!cards[id]&&!pinnacle(id))).toBe(true)
    if(['basic','league','gold'].includes(pack))expect(ids.every(id=>pinnacle(id)||cards[id]!.ovr<95&&!peaks.some(p=>p.image==='art:'+id))).toBe(true)
  }
  const baseClub={...initial(),stock:{gold:2,elite:2},gifts:{},shards:10}
  const pulled=openPack(baseClub,'gold',()=>0.0001)
  expect(pinnacle(pulled.result!.ids[0]!)).toBeTruthy()
  expect(ownedPeaks(pulled)).toHaveLength(1)
  expect(Object.values(pulled.owned).reduce((a,b)=>a+b,0)).toBe(2) // only the 2 filler cards enter 60-card owned
  const dupPulled=openPack({...pulled,result:undefined},'elite',()=>0.0001)
  expect(dupPulled.result!.duplicates[0]).toBe(true)
  expect(dupPulled.result!.peakCompensation).toEqual({id:pulled.result!.ids[0],shards:120,elitePacks:1})
  expect(dupPulled.shards).toBe(130)
  expect(dupPulled.stock.elite).toBe(2) // spent 1, gained 1 compensation
})

it('巅峰融合严格校验满级母卡、1→2→3 递进门槛、防重融、以及单人多巅峰上阵与同名互斥',()=>{
  const base=ready(['Life','Biank','Karon'])
  // No mother card owned -> rejected
  const noMother={...base,owned:{...base.owned,'23洛杉矶Demon1':0}}
  expect(fuse(noMother,'巅峰Demon1')).toBe(noMother)
  // Mother card owned but not Lv.4 -> rejected
  const lowMother={...base,training:{...base.training,'23洛杉矶Demon1':{xp:1200,path:'strike' as const}}}
  expect(fuse(lowMother,'巅峰Demon1')).toBe(lowMother)
  // Mother card Lv.4 but unspecialized -> rejected
  const unspecMother={...base,training:{...base.training,'23洛杉矶Demon1':{xp:MAX_XP}}}
  expect(fuse(unspecMother,'巅峰Demon1')).toBe(unspecMother)

  // Tier 1 fusion succeeds and keeps mother card
  const c1=ready(['23洛杉矶Demon1','Life','Biank'])
  const f1=fuse(c1,'巅峰Demon1')
  expect(f1.peaksOwned).toEqual(['巅峰Demon1'])
  expect(f1.peaksFused).toEqual(['巅峰Demon1'])
  expect(f1.shards).toBe(0)
  expect(f1.owned['23洛杉矶Demon1']).toBe(2)
  // Cannot re-fuse same peak
  expect(fuse({...f1,played:200,wins:120,laPlusWins:65,shards:500},'巅峰Demon1')).toBeTypeOf('object')
  expect(fuse({...f1,played:200,wins:120,laPlusWins:65,shards:500},'巅峰Demon1').peaksFused).toEqual(['巅峰Demon1'])

  // Tier 2 requires 120/70/35/8/260 + mother card Lv.4
  const eightMasters=pool.slice(0,6).map(p=>p.id).concat(['23洛杉矶Demon1','22伊斯坦布尔aspas'])
  const shortT2={...f1,played:119,wins:70,laPlusWins:35,shards:260,training:mastered(eightMasters)}
  expect(fuse(shortT2,'巅峰aspas')).toBe(shortT2)
  const f2=fuse({...shortT2,played:120},'巅峰aspas')
  expect(f2.peaksOwned).toEqual(['巅峰Demon1','巅峰aspas'])
  expect(f2.peaksFused).toEqual(['巅峰Demon1','巅峰aspas'])
  expect(f2.shards).toBe(0)

  // Tier 3 requires 200/120/65/15/360 + mother card Lv.4
  const fifteenMasters=[...new Set(['23洛杉矶Demon1','22伊斯坦布尔aspas','24首尔ZmjjKK',...pool.map(p=>p.id)])].slice(0,15)
  const t3Ready={...f2,played:200,wins:120,laPlusWins:65,shards:peakFusionTiers[2].shards,training:mastered(fifteenMasters)}
  const f3=fuse(t3Ready,'巅峰ZmjjKK')
  expect(f3.peaksOwned).toEqual(['巅峰Demon1','巅峰aspas','巅峰ZmjjKK'])
  expect(f3.peaksFused).toEqual(['巅峰Demon1','巅峰aspas','巅峰ZmjjKK'])
  expect(f3.shards).toBe(0)

  // Single-player allows multiple Peak cards for distinct players, while strictly blocking same-player versions
  const withOne=place(f3,0,'巅峰Demon1')
  expect(withOne.squad[0]).toBe('巅峰Demon1')
  expect(placeIssue(withOne,1,'巅峰aspas')).toBe('')
  const withTwo=place(withOne,1,'巅峰aspas')
  expect(withTwo.squad.slice(0,2)).toEqual(['巅峰Demon1','巅峰aspas'])
  expect(placeIssue(withTwo,2,'23洛杉矶Demon1')).toContain('同一选手只能上场一个版本')
  expect(buildUltimateTeamMatchPayload({...withTwo,squad:['巅峰Demon1','巅峰aspas','Karon','Less','leaf']})).not.toBeNull()
  expect(buildUltimateTeamMatchPayload({...withTwo,squad:['巅峰Demon1','23洛杉矶Demon1','Karon','Less','leaf']})).toBeNull()
  expect(redeem(f3)).toBe(f3)
  expect(redeem({...f3,shards:30})).toMatchObject({shards:0,stock:{elite:1}})
})

it('分稀有度封顶含 Alfajer/Leo 保护，不挪用 IGL，也不影响联机基础卡',()=>{
  expect(cardCap(cards['23东京Alfajer']!)).toBe(97)
  expect(cardCap(cards['23东京Leo']!)).toBe(96)
  for(const p of pool)for(const path of ['strike','support'] as const){
    const n=trained(p.id,{[p.id]:{xp:MAX_XP,path}})
    const cap=cardCap(p)
    expect(n.ovr).toBe(ultimateRating(n))
    expect(n.ovr).toBeLessThanOrEqual(cap)
    expect(n.ovr).toBeGreaterThanOrEqual(p.ovr)
    if(p.grade==='R')expect(n.ovr).toBeLessThanOrEqual(GRADE_CAP.R)
    if(p.grade==='SR')expect(n.ovr).toBeLessThanOrEqual(GRADE_CAP.SR)
    if(p.grade==='S')expect(n.ovr).toBeLessThanOrEqual(GRADE_CAP.S)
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

it('替补不涨，阶梯经验与碎片按杯赛分档，重复加速 +30/份封顶 240，专精一次且只在二级开放',()=>{
  const c={...initial(),squad,owned:{Life:2,Biank:1,MaKo:5}}
  // CN loss: +12 XP, +1 shard; Life gets +30 dup boost -> 42 XP
  const n={...c,...develop(c,squad,false,'cn',false)}
  expect(n.training.Life).toMatchObject({xp:42,boost:30})
  expect(n.training.Biank?.xp).toBe(12)
  expect(n.training.MaKo).toBeUndefined()
  expect(n.shards).toBe(1)
  expect(specialize(n,'Life','strike')).toBe(n)
  // World wins + dup boost up to 240 -> reaches Lv.2 (450)
  let m:Club={...n,owned:{Life:15,Biank:1}}
  m={...m,...develop(m,squad,true,'world',false)} // +140 + 210 boost = 350 -> 392
  expect(m.training!.Life).toMatchObject({xp:392,boost:240})
  expect(m.laPlusWins).toBe(1)
  expect(m.shards).toBe(5)
  m={...m,...develop(m,squad,true,'tokyo',true)} // +65 -> 457 (Lv.2!), shards +2+3=5 -> 10
  expect(level(m.training!.Life!.xp)).toBe(2)
  expect(milestones[1]).toBe(450)
  expect(m.shards).toBe(10)
  const chosen=specialize(m,'Life','strike')
  expect(specialize(chosen,'Life','support')).toBe(chosen)
})

it('四条 SBC 校验长线完赛门槛与多余副本，最后一张不可绕过',()=>{
  for(const q of ['cycle','clutch','demon','king'] as const){
    const c={...ready(),played:45,squad:[]}
    const ids=solve(c,stageOf(c,q)!)
    expect(ids.length).toBeGreaterThan(0)
    const locked={...c,played:0}
    expect(submit(locked,q,0,ids)).toBe(locked)
    const one={...c,owned:{...c.owned,[ids[0]!]:1}}
    expect(submit(one,q,0,ids,undefined,true)).toBe(one)
    expect(submit(c,q,0,ids).progress[q]).toBe(1)
  }
})

it('杯赛本职适配：东京仅我方，首尔/全明星 AI 高阶卡对称适配（S +2% / 巅峰黑卡 +5% / 幻彩 +8%），且不污染原表',()=>{
  const mTokyo=fixture('r1',0,[peaks[0]!.id,'24首尔Smoggy','Karon','Less','Biank'],'tokyo')
  const rulesTokyo=tactics('tokyo',0,undefined,mTokyo)
  const ids=mTokyo.teamA.roster.map(p=>p.id)
  const aiTokyo=mTokyo.teamB.roster[0]!.id
  const original={[ids[0]!]:.025,[ids[1]!]:0,[aiTokyo]:.025}
  const testTokyo=(agent:string)=>{
    const frame={players:[{playerId:ids[0],agentId:agent},{playerId:ids[1],agentId:'omen'},{playerId:aiTokyo,agentId:'jett'}],
      playerAgentFitBonus:original,teamBStyleRating:92} as unknown as Parameters<typeof rulesTokyo.contact>[0]
    rulesTokyo.contact(frame,{} as Parameters<typeof rulesTokyo.contact>[1])
    expect(frame.playerAgentFitBonus?.[ids[1]!]).toBe(.02)
    expect(frame.playerAgentFitBonus?.[aiTokyo]).toBe(.025)
    return frame.playerAgentFitBonus?.[ids[0]!]
  }
  expect(testTokyo('jett')).toBeCloseTo(.075)
  expect(testTokyo('omen')).toBe(.025)
  expect(original[ids[0]!]).toBe(.025)

  // 旧存档的原始报名阵容可能没有英雄池，不能因适配加成中断整场。
  const legacy=structuredClone(mTokyo)
  Reflect.deleteProperty(legacy.teamA.roster[0]!, 'agentPool')
  const oldFrame={players:[{playerId:ids[0],agentId:'jett'}],playerAgentFitBonus:original,teamBStyleRating:92} as unknown as Parameters<typeof rulesTokyo.contact>[0]
  tactics('tokyo',0,undefined,legacy).contact(oldFrame,{} as Parameters<typeof rulesTokyo.contact>[1])
  expect(oldFrame.playerAgentFitBonus?.[ids[0]!]).toBe(.025)

  // World finals: AI Dark Matter gets symmetric +5%, boss special +2, and isHighStakesMatch = true
  const mWorld=fixture('r2',2,[peaks[0]!.id,'24首尔Smoggy','Karon','Less','Biank'],'world')
  const rulesWorld=tactics('world',2,undefined,mWorld)
  const aiBoss=mWorld.teamB.roster[0]!
  const frameW={players:[{playerId:aiBoss.id,agentId:'jett'}],
    playerAgentFitBonus:{[aiBoss.id]:.025},teamAScore:5,teamBScore:5,teamBStyleRating:98} as unknown as Parameters<typeof rulesWorld.contact>[0]
  rulesWorld.contact(frameW,{currentMapIndex:0} as Parameters<typeof rulesWorld.contact>[1])
  expect(frameW.playerAgentFitBonus?.[aiBoss.id]).toBeCloseTo(.075)
  expect(frameW.teamBStyleRating).toBe(100)
  expect(frameW.isHighStakesMatch).toBe(true)
})
