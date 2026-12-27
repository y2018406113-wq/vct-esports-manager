import { expect,it,vi } from 'vitest'
import { activeBonds,bonds,initial,read,type Club } from './club'
import { abandonCup,enter,format,settle } from './cup'
import { enterCampaign,settleCampaign,type FinalSnapshot,type CampaignRun } from './campaign'
import { activateEvo,edition,evoCaps,evoWin,trained } from './development'
import { choose,draftRules,formatOf,hexes,kickoff,prizes,settleDraft,startDraft,type Draft } from './draft'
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
    c=choose(c,c.draft!.options[0]!)
  }
  expect(new Set(c.draft!.lineup.map(id=>edition(id)!.name)).size).toBe(5)
  return c
}
it('自然日、付费及额外票不重复扣减，闪耀轮不发永久卡',()=>{
  const random=vi.spyOn(Math,'random').mockReturnValue(0)
  try{
    const c=picked()
    expect(c.draft!.lineup[0]).toContain('巅峰')
    expect(startDraft(c)).toBe(c)
    const done:Club={...c,coins:1200,draft:{...c.draft!,phase:'end'}}
    expect(startDraft(done).coins).toBe(0)
    expect(startDraft({...done,tickets:5}).tickets).toBe(4)
    expect(startDraft(done,'明天').coins).toBe(1200)
    expect(c.owned).toEqual(club().owned)
  }finally{random.mockRestore()}
})
it.each([0,1,2,3,4,5])('%i 胜结算、断点、战利品、主阵隔离、重复终场',target=>{
  let c=picked()
  for(let i=0;i<target+(target===5?0:2);i++){
    c=reload(kickoff(c))
    const d=c.draft!,bo=formatOf(d)
    expect(bo).toBe(d.wins===4?3:1)
    const s=final(d.run!.match,bo,i<target)
    expect(()=>settleDraft(c,{...s,mapScoreRecords:[]})).toThrow()
    c=settleDraft(c,s)
    expect(settleDraft(c,s)).toBe(c)
    if(c.draft!.phase==='loot'){
      c=choose(c,['boost','hex','swap','hex'][i]!)
      for(let step=0;step<2&&c.draft!.options.length;step++){
        if((c.draft as Draft).phase==='replace')expect(c.draft!.options).toHaveLength(3)
        c=choose(c,c.draft!.options[0]!)
      }
    }
  }
  expect(c.draft!.phase).toBe('end')
  expect(c.coins).toBe(club().coins!+prizes[target]!.coins)
  expect(c.darkShards).toBe(prizes[target]!.shards)
  expect(c.crowns).toBe(Number(target===5))
  expect(c.squad).toEqual(squad)
  expect(c.training).toBeUndefined()
})
it('八种海克斯分别改变出场阵容或战斗帧',()=>{
  const c=picked()
  function side(hex:Draft['hex']){
    return kickoff({...c,draft:{...c.draft!,lineup:squad,hex}}).draft!.run!.match.teamA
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
it('十二套化学反应均可触发并提供实际属性',()=>{
  const t={Life:{xp:0,evo:{stage:3,wins:5,series:true}}}
  const seen=new Set()
  for(const ids of [...bonds.slice(0,5).map(b=>b.ids),squad,['Life','FengF','whzy','Dep','zekken'],
    ['Life','Less','nAts','MaKo','Biank'],['黑卡·Demon1','黑卡·ZmjjKK','黑卡·Boaster','Life','MaKo']]){
    for(const name of activeBonds(ids,t)){
      seen.add(name)
      expect(ids.some(id=>JSON.stringify(attributes(edition(id)!,[name]))!==JSON.stringify(attributes(edition(id)!,[])))).toBe(true)
    }
  }
  expect(seen.size).toBe(12)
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
