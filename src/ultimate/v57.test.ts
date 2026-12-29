import { expect,it,vi } from 'vitest'
import { activeBonds,bonds,initial,read,type Club } from './club'
import { abandonCup,enter,format,settle } from './cup'
import { enterCampaign,settleCampaign,type FinalSnapshot,type CampaignRun } from './campaign'
import { activateEvo,edition,evoCaps,evoWin,trained } from './development'
import { choose,defeated,draftRules,extract,formatOf,hexes,kickoff,price,previewBonds,recruitable,reroll,settleDraft,spendingLimit,startDraft,vault,type Draft } from './draft'
import { honors,poster } from './Honors'
import { pool } from './pool'
import { quickSellCard } from './market'
import { attributes,buildSide } from './roster'

const squad=['Life','Biank','whzy','Lysoar','FengF']
const club=():Club=>({...initial(),squad,owned:Object.fromEntries(squad.map(id=>[id,2]))})
const reload=(c:Club)=>read({getItem:()=>JSON.stringify(c)} as unknown as Storage)
function final({id,teamA,teamB}:CampaignRun['match'],bestOf:1|3|5,win=true):FinalSnapshot{
  const n=Math.ceil(bestOf/2)
  const mapOrder=(['haven','bind','sunset','lotus','abyss'] as const).slice(0,bestOf)
  return {matchId:id,teamA,teamB,phase:'MATCH_END',bo3:{bestOf,mapOrder,seriesId:id,currentMapIndex:n-1,
    mapScores:[],teamAMapsWon:win?n:0,teamBMapsWon:win?0:n},mapScoreRecords:mapOrder.slice(0,n).map(mapId=>({
      mapId,teamAScore:win?13:6,teamBScore:win?6:13,winnerId:win?teamA.id:teamB.id,mvpPlayerId:teamA.roster[0]!.id,
    }))}
}
function picked(){
  let c=startDraft(club())
  for(let i=0;i<6;i++){
    expect(c.draft!.options).toHaveLength(3)
    expect(choose(c,'无效')).toBe(c)
    c=choose(c,c.draft!.options.find(id=>i===5||price(id)<=spendingLimit(c.draft!))!)
  }
  expect(new Set(c.draft!.lineup.map(id=>edition(id)!.name)).size).toBe(5)
  return c
}
it('自然日、付费及额外票不重复扣减，闪耀轮不发永久卡，每日付费严格上限 3 场',()=>{
  const random=vi.spyOn(Math,'random').mockReturnValue(0)
  try{
    const c=picked()
    expect(c.draft!.lineup[0]).toContain('巅峰')
    expect(startDraft(c)).toBe(c)
    const done:Club={...c,coins:3000,draft:{...c.draft!,phase:'end'}}
    expect(startDraft(done).coins).toBe(0)
    expect(startDraft({...done,tickets:5}).tickets).toBe(4)
    expect(startDraft(done,'明天').coins).toBe(3000)
    // Daily 3 paid limit check
    let paidClub:Club={...c,coins:20000,draft:{...c.draft!,phase:'end'}}
    for(let i=0;i<3;i++){
      paidClub=startDraft(paidClub)
      expect(paidClub.draft!.phase).toBe('pick')
      paidClub={...paidClub,draft:{...paidClub.draft!,phase:'end'}}
    }
    expect(startDraft(paidClub)).toBe(paidClub)
    expect(c.owned).toEqual(club().owned)
  }finally{random.mockRestore()}
})
it('每轮三名新候选、同名互斥、13 币预算保底和 1 次重摇',()=>{
  for(let n=0;n<60;n++){
    let c=startDraft(club())
    for(let i=0;i<5;i++){
      if(n%5===i){
        const before=c.draft!
        c=reload(reroll(c))
        expect(c.draft!.rerolls).toBe(0)
        expect(c.draft!.budget).toBe(before.budget)
        expect(c.draft!.options.some(x=>before.options.includes(x))).toBe(false)
        expect(reroll(c)).toBe(c)
      }
      const d=c.draft!
      expect(new Set([...d.options,...d.lineup].map(x=>edition(x)!.name)).size).toBe(3+i)
      const sorted=d.options.slice().sort((a,b)=>price(b)-price(a))
      const id=sorted.find(x=>price(x)<=spendingLimit(d))!
      expect(id).toBeTruthy()
      if(price(sorted[0]!)>spendingLimit(d))expect(choose(c,sorted[0]!)).toBe(c)
      c=reload(choose(c,id))
      expect(c.draft!.budget).toBe(d.budget-price(id))
    }
    expect(new Set(c.draft!.lineup.map(id=>edition(id)!.role)).size).toBe(4)
    expect(vault(c.draft!).coins).toBe(200+100*c.draft!.budget)
  }
  expect(previewBonds(squad.slice(0,4),squad[4]!)).toContain('✦ 立即激活 CN 全华班')
  expect(previewBonds(['Life'],'MaKo')).toContain('羁绊进度 2/4 四大赛区联军')
})
function play(c:Club,win=true,contract:NonNullable<Draft['contract']>='steady'){
  const live=reload(kickoff(c,contract)),d=live.draft!
  const s=final(d.run!.match,formatOf(d),win)
  expect(()=>settleDraft(live,{...s,mapScoreRecords:[]})).toThrow()
  const out=reload(settleDraft(live,s))
  expect(settleDraft(out,s)).toBe(out)
  return out
}
it('豪赌改变实况熟练与评分（+4/+8），速通严格区分 13∶8、13∶9 及 BO3 2∶1',()=>{
  const c=picked()
  const steady=kickoff(c,'steady').draft!.run!.match.teamB
  const risk=kickoff(c,'risk').draft!.run!.match.teamB
  expect(risk.attackRating).toBe(steady.attackRating+4)
  expect(risk.mapMastery.haven).toBe(steady.mapMastery.haven+8)
  expect(play(c,true,'risk').draft!.bounty).toEqual({coins:400,shards:2,gold:0,league:0})
  expect(play(c,false,'risk').draft!.bounty.coins).toBe(0)
  const live=kickoff(c,'blitz')
  const s=final(live.draft!.run!.match,1)
  for(const y of [8,9]){
    s.mapScoreRecords[0]!.teamBScore=y
    expect(settleDraft(live,s).draft!.bounty.league).toBe(Number(y===8))
  }
  const boss=kickoff({...c,draft:{...c.draft!,wins:4}},'blitz')
  const t=final(boss.draft!.run!.match,3)
  expect(settleDraft(boss,t).draft!.bounty.shards).toBe(1)
  t.mapScoreRecords.push({...t.mapScoreRecords[0]!,mapId:'sunset'})
  Object.assign(t.mapScoreRecords[1]!,{teamAScore:8,teamBScore:13,winnerId:t.teamB.id})
  Object.assign(t.bo3,{teamBMapsWon:1,currentMapIndex:2})
  expect(settleDraft(boss,t).draft!.bounty.league).toBe(0)
})
it('掠夺只能选择被击败的五人，替换前断点、同名互斥及黑市强化',()=>{
  const c=play(picked()),d=c.draft!,ids=defeated(d)
  expect(ids).toHaveLength(5)
  const same={...c,draft:{...d,lineup:ids}}
  for(const id of ids)expect(choose(same,id)).toBe(same)
  const boost=choose(same,'boost')
  expect(choose(boost,ids[0]!).draft!.boosts[ids[0]!]).toBe(3)
  const recruit=ids.find(id=>recruitable(d,id))
  if(recruit){
    const pending=reload(choose(c,recruit))
    expect(pending.draft!.recruit).toBe(recruit)
    expect(choose(pending,d.lineup[2]!).draft!.lineup[2]).toBe(recruit)
  }
})
function through(n:number){
  let c=picked()
  for(let i=0;i<n;i++){
    if(c.draft!.phase==='extract')c=extract(c,'push')
    c=play(c,true,i%2?'risk':'blitz')
    if(i<4){
      c=choose(c,'hex')
      c=reload(choose(c,c.draft!.options[0]!))
    }
  }
  return c
}
it.each([0,1,2,3,4])('%i 胜两败清零累计 VC 与碎片，仅留基础参与包且严格幂等',n=>{
  const c=through(n)
  const out=play(play(extract(c,'push'),false),false)
  expect(out.draft!.phase).toBe('end')
  expect(out.coins).toBe(c.coins!)
  expect(out.darkShards).toBe(0)
  expect(out.prismaticShards).toBe(0)
  const pack='basic'
  expect(out.stock[pack]).toBe((c.stock[pack]??0)+1)
  expect(extract(out,'leave')).toBe(out)
  expect(out.squad).toEqual(squad)
  expect(out.training).toBeUndefined()
})
it.each([3,4])('%i 胜完整撤离，押宝后不可撤回',n=>{
  const c=through(n),out=extract(c,'leave')
  expect(c.draft!.phase).toBe('extract')
  expect(out.coins).toBe(c.coins!+vault(c.draft!).coins)
  expect(out.darkShards).toBe(vault(c.draft!).shards)
  expect(out.stock.league??0).toBe((c.stock.league??0)+(c.draft!.bounty.league??0))
  expect(extract(out,'leave')).toBe(out)
  const push=extract(c,'push')
  expect(extract(push,'leave')).toBe(push)
})
it.each(['legend','elite'] as const)('决战二选一 %s（含 +3 永恒星辉、取消黑卡包）刷新与重复领取',pack=>{
  const c=reload(through(5))
  expect(c.draft!.phase).toBe('crown')
  expect(c.coins).toBe(club().coins)
  expect(c.crowns).toBeUndefined()
  const n=reload(extract(c,pack))
  expect(n.coins).toBe(c.coins!+4200+800+c.draft!.budget*100)
  expect(n.darkShards).toBe(10+4+3)
  expect(n.prismaticShards).toBe(3)
  expect(n.stock.league).toBe((c.stock.league??0)+3)
  expect(n.stock[pack]).toBe(1)
  expect(n.crowns).toBe(1)
  expect(extract(n,'legend')).toBe(n)
  expect(extract(n,'elite')).toBe(n)
})
it('旧 draft 和 draftRun 保留选人、实况及终局，不追发奖励',()=>{
  for(const old of [startDraft(club()),kickoff(picked(),'steady'),play(play(picked(),false),false)]){
    const {budget,bounty,rerolls,receipt,...v1}=old.draft!
    for(const key of ['draft','draftRun']){
      const c=reload({...old,draft:undefined,[key]:v1} as Club)
      expect(c.draft!.lineup).toEqual(v1.lineup)
      expect(c.draft!.run?.match.id).toBe(v1.run?.match.id)
      expect(c.draft!.options).toEqual(v1.options)
      expect(c.coins).toBe(old.coins)
    }
  }
})
it('八种海克斯分别改变出场阵容或战斗帧',()=>{
  const c=picked()
  function side(hex:Draft['hex']){
    return kickoff({...c,draft:{...c.draft!,lineup:squad,hex}},'steady').draft!.run!.match.teamA
  }
  for(const h of Object.keys(hexes) as Draft['hex']){
    if(['残局收割机','铁血指挥','连胜势能','控图窒息'].includes(h)){
      expect(side([h])).not.toEqual(side([]))
    }else{
      const frame={teamAScore:0,teamBScore:12,teamAStyleRating:80}
      draftRules({...c.draft!,hex:[h],lineup:squad},{contact:vi.fn(),onBuy:vi.fn()}).contact(frame as never,{} as never)
      expect(frame.teamAStyleRating).toBeGreaterThan(80)
    }
  }
})
it('旧档激活、末张保护、退赛无进度、战役与杯赛真实结算',()=>{
  let c=activateEvo(reload(club()),'Life')
  expect(activateEvo(c,'Biank')).toBe(c)
  c=quickSellCard(c,'Life')
  expect(quickSellCard(c,'Life')).toBe(c)
  c=abandonCup(enter(c,'quit'))
  expect(c.training!.Life!.evo!.wins).toBe(0)
  c=enterCampaign(c,'ch1-1','stage')
  const s=final(c.campaignRun!.match,1)
  c=settleCampaign(c,s)
  expect(settleCampaign(c,s)).toBe(c)
  c=enter(c,'play')
  for(let i=0;i<3;i++)c=settle(c,final(c.cup!.match,format('cn',i)))
  expect(c.trophies?.cn).toBe(1)
  expect(c.training!.Life!.evo!.moments?.[0]).toContain('击败')
  expect(c.training!.Life!.evo).toMatchObject({stage:1,wins:4})
})
it('逐阶进化、长系列要求、各档突破和联机还原',()=>{
  for(const card of pool){
    const id=card.id
    let c=activateEvo({...club(),owned:{[id]:1}},id)
    if(card.grade==='S'){expect(c.evoTarget).toBeUndefined();continue}
    expect(evoWin(c,[],true,3)).toBe(c)
    for(let i=0;i<5;i++)c=evoWin(c,[id],true,1)
    expect(c.training![id]!.evo!.stage).toBe(2)
    c=evoWin(c,[id],false,3)
    expect(c.evoTarget).toBeUndefined()
    expect(trained(id,c.training).ovr).toBe(Math.max(card.ovr,evoCaps[card.grade]))
    expect(activateEvo(c,id)).toBe(c)
  }
  const t={Life:{xp:500,evo:{stage:3,wins:5,series:true}}}
  const single=buildSide('x','A',squad,'a',undefined,t)
  expect(single.team.roster[0]!.traits).toContain('big_game')
  const pure=buildSide('x','A',squad,'a',undefined,t,true)
  expect(pure.active).toEqual([])
  expect(pure.team.roster[0]!.traits).not.toContain('big_game')
  expect(pure.team.roster[0]!.rating).toBe(edition('Life')!.ovr)
})
it('十四套化学反应均可触发并提供实际属性（含幻彩神殿与幻彩四圣）',()=>{
  const t={Life:{xp:0,evo:{stage:3,wins:5,series:true}}}
  const seen=new Set()
  for(const ids of [...bonds.slice(0,5).map(b=>b.ids),squad,['Life','FengF','whzy','Dep','zekken'],
    ['Life','Less','nAts','MaKo','Biank'],['黑卡·Demon1','黑卡·ZmjjKK','黑卡·Boaster','Life','MaKo'],
    ['彩卡·ZmjjKK','彩卡·Chronicle','彩卡·TenZ','彩卡·Meteor','黑卡·Boaster']]){
    for(const name of activeBonds(ids,t)){
      seen.add(name)
      expect(ids.some(id=>JSON.stringify(attributes(edition(id)!,[name]))!==JSON.stringify(attributes(edition(id)!,[])))).toBe(true)
    }
  }
  expect(seen.size).toBe(14)
})
it('旧总冠无损分列，名片只调用本地绘图',()=>{
  const c={...club(),titles:7,trophies:{world:2},crowns:3}
  expect(honors(c)).toMatchObject({unassigned:5,crowns:3,cups:[0,0,0,0,2]})
  const fillText=vi.fn()
  const context=new Proxy({fillText,createLinearGradient:()=>({addColorStop:vi.fn()})},{get:(o,k)=>Reflect.get(o,k)??vi.fn()})
  const canvas={getContext:()=>context,toDataURL:vi.fn()} as unknown as HTMLCanvasElement
  poster(c,'东海',canvas)
  expect([canvas.width,canvas.height]).toEqual([1200,675])
  expect(fillText.mock.calls.map(r=>r[0])).toEqual(expect.arrayContaining(['东海','djmgr.cn',...squad]))
  expect(canvas.toDataURL).toHaveBeenCalledWith('image/png')
})
