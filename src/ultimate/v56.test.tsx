import { afterEach, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { initial, openPack, type Club } from './club'
import { Player } from './Collectibles'
import { advance, claimable, claimMissions, currentMissions } from './missions'
import { byGrade, pool, regions, roles } from './pool'
import { darkMatters, peaks, MAX_XP, DUPLICATE_BOOST_CAP, matchRewards } from './development'
import { trainMap } from './mapMastery'
import { defaultFilters, filterListings, ProceedsBadge } from './MarketDesk'
import { quickSellCard, buyMarketListing, ensureMarket, deductForLiveListing, applyLiveAuctionBuy } from './market'
import { marketApiBase } from './marketApi'
import { CAMPAIGN_STAGES } from './campaign'

afterEach(()=>vi.useRealTimers())
it('旧档按本地日期惰性刷新，周日跨周一，周内跨年不重发',()=>{
  vi.useFakeTimers()
  vi.setSystemTime(new Date(2026,11,31,23,59))
  let c:Club=initial()
  expect(claimMissions(c)).toBe(c)
  c=openPack(c,'basic')
  expect(openPack(c,'basic')).toBe(c)
  c=openPack({...c,result:undefined},'league')
  c=trainMap({...c,result:undefined},'bind')
  c=quickSellCard({...c,owned:{Life:2}},'Life')
  for(let i=0;i<5;i++)c={...c,missions:advance(c,{won:true,stage:'s'+i})}
  expect(claimable(currentMissions(c))).toHaveLength(6)
  const paid=claimMissions(claimMissions(c,'train'))
  expect(paid.coins).toBe(c.coins!+5100)
  expect(paid.stock).toMatchObject({league:2,gold:1})
  expect(paid.darkShards).toBe(8)
  expect(claimMissions(paid)).toBe(paid)
  vi.setSystemTime(new Date(2027,0,1))
  expect(currentMissions(paid).claimed).toEqual(['wins','stages','trade'])
  expect(currentMissions(paid).progress).toMatchObject({match:0,packs:0,train:0,wins:5})
  vi.setSystemTime(new Date(2027,0,3,23,59))
  expect(currentMissions(paid).progress.wins).toBe(5)
  vi.setSystemTime(new Date(2027,0,4))
  expect(currentMissions(paid)).toEqual(currentMissions(initial()))
  expect(claimMissions(c)).toBe(c)
})
it('夺冠、失败、礼盒与不同市场行为只累计成功事件',()=>{
  const c={...initial(),coins:50000,owned:{Life:2},stock:{deluxe_box:1}}
  expect(advance(c,{won:false}).progress).toMatchObject({wins:0,match:1})
  expect(advance(c,{won:true,champion:true}).progress.stages).toBe(2)
  expect(openPack(c,'deluxe_box').missions?.progress.packs).toBe(2)
  expect(quickSellCard(c,'Life',2)).toBe(c)
  expect(deductForLiveListing(c,'Life').missions?.progress.trade).toBe(1)
  expect(applyLiveAuctionBuy(c,'Life',200).missions?.progress.trade).toBe(1)
  expect(ensureMarket({...c,revision:99})).toEqual(ensureMarket(c))
  const listing=ensureMarket(c).listings[8]!
  expect(buyMarketListing(c,listing.listingId).missions?.progress.trade).toBe(1)
})
it('四种位置、赛区与六阶几何卡面保持无外链',()=>{
  const all=[...pool,...peaks,...darkMatters]
  expect(new Set(all.map(c=>c.region))).toEqual(new Set(regions))
  expect(new Set(all.map(c=>c.role))).toEqual(new Set(Object.keys(roles)))
  for(const p of all){
    const html=renderToStaticMarkup(<Player id={p.id}/>)
    expect(html).toContain('fill="currentColor"')
    expect(html).toContain('data-role="'+p.role+'"')
    expect(html).toContain('data-region="'+p.region+'"')
    expect(html).not.toMatch(/<img|<image|<source|https?:/)
    if(p.id.startsWith('黑卡'))expect(html).toContain('ut-dark')
    if(p.id.startsWith('巅峰'))expect(html).toContain('ut-peak')
  }
})
it('两种货架多条件交集、未点亮与三种排序不修改源列表',()=>{
  const r=byGrade.R[0]!, s=byGrade.S[0]!, d=darkMatters[0]!
  const items=[s,d,r].map((p,i)=>({cardId:p.id,price:[300,600,100][i]!,createdAt:i}))
  const c={...initial(),owned:{[r.id]:1},darkOwned:[d.id]}
  const list=(opts:Partial<typeof defaultFilters>)=>filterListings(items,c,{...defaultFilters,...opts}).map(x=>x.cardId)
  expect(list({missing:true})).toEqual([s.id])
  expect(list({grade:'暗物质'})).toEqual([d.id])
  expect(list({name:' '+r.name.toUpperCase(),role:r.role,region:r.region,grade:'R'})).toEqual([r.id])
  expect(list({grade:'S'})).toEqual([s.id])
  expect(list({sort:'价格低→高'})).toEqual([r.id,s.id,d.id])
  expect(list({sort:'总评高→低'})).toEqual([d.id,s.id,r.id])
  expect(list({})).toEqual([r.id,d.id,s.id])
  expect(items[0]!.cardId).toBe(s.id)
  expect(marketApiBase({port:'',hostname:'static.example.org',protocol:'https:'})).toBeNull()
  for(const port of ['4306','4307'])expect(marketApiBase({port,hostname:'127.0.0.1',protocol:'http:'})).toBe('http://127.0.0.1:8806')
})
it('收益红点合并本地与全服待领笔数，旧成交日志不会重复计款',()=>{
  const c=initial()
  const market={...ensureMarket(c),lastSoldLog:[{cardId:'Life',price:100,atPlayed:1}]}
  expect(renderToStaticMarkup(<ProceedsBadge c={{...c,market}} live={0}/>)).toBe('')
  expect(renderToStaticMarkup(<ProceedsBadge c={{...c,market:{...market,pendingLocal:{coins:100,count:1}}}} live={2}/>)).toContain('3 笔收益待领')
})
it('每天八场，即使满重复加速、全胜且始终拿最高经验，96 张毕业也超过 31 天',()=>{
  const xp=Math.max(matchRewards('world',true,true,5).xpGain,...CAMPAIGN_STAGES.map(s=>s.replayXp))
  const games=Math.ceil(pool.length*Math.ceil((MAX_XP-DUPLICATE_BOOST_CAP)/xp)/5)
  expect(games).toBeGreaterThan(31*8)
})
