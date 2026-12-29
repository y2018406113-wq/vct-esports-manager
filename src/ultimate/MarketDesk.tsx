import { pool, regions, roles } from './pool'
import { Portrait } from './Collectibles'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Coins, RefreshCw, ShoppingBag, Tag, RotateCcw, Sparkles, Check, Lock, Globe, Gavel, Wallet, WifiOff } from 'lucide-react'
import type { Club } from './club'
import { AceCardModal } from './AceCard'
import { darkMatter, edition, held } from './development'
import {
  applyLiveAuctionBuy,
  AUCTION_MAX_LISTINGS_PER_SELLER,
  AUCTION_TAX_RATE,
  auctionNetProceeds,
  buyMarketListing,
  canBuyLiveAuctionCard,
  canBuyMarketListing,
  cancelConsignment,
  canListConsignment,
  canListLiveAuctionCard,
  canQuickSell,
  canRefreshMarket,
  claimLocal,
  classifyTrend,
  marketBasePrice,
  creditLiveAuctionClaim,
  deductForLiveListing,
  ensureMarket,
  listConsignment,
  MARKET_AUTO_REFRESH_MATCHES,
  MARKET_DAILY_REFRESH_LIMIT,
  MARKET_REFRESH_COST,
  MAX_CONSIGNMENTS,
  priceRange,
  quickSellCard,
  refreshMarket,
  refundFromLiveCancel,
  remainingMarketRefreshes,
  sellableSpares,
  marketSellableCopies,
  type MarketTrend,
} from './market'
import {
  fetchLiveListings,
  getOrCreateSellerId,
  getSellerName,
  marketApiBase,
  postLiveBuy,
  postLiveCancel,
  postLiveClaim,
  postLiveList,
  readSellerTokens,
  removeSellerTokens,
  saveSellerName,
  saveSellerToken,
  type LiveMarketSnapshot,
} from './marketApi'

type Props = {
  c: Club
  onPending?: (n:number)=>void
  save: (next: Club) => boolean
  notify: (text: string) => void
}

const trendMeta: Record<MarketTrend, { label: string; cls: string }> = {
  bargain: { label: '低价捡漏', cls: 'bargain' },
  fair: { label: '市价平稳', cls: 'fair' },
  hot: { label: '热门溢价', cls: 'hot' },
}

export function ProceedsBadge({c,live}:{c:Club,live:number}){
  const count=live+(c.market?.pendingLocal?.count??0)
  return count>0?<b className="ut-dot" data-testid="ut-proceeds" aria-label={count+' 笔收益待领'}>{count}</b>:null
}

export function useMarketProceeds(inMarket:boolean){
  const [pending,setPending]=useState(0)
  useEffect(()=>{
    const base=marketApiBase()
    if(inMarket || base===null)return
    let disposed=false, busy=false, offline=false
    async function refresh(){
      if(offline || busy || document.hidden || !navigator.onLine || !Object.keys(readSellerTokens()).length)return
      busy=true
      const snap=await fetchLiveListings(base!,getOrCreateSellerId())
      busy=false
      if(!disposed && snap)setPending(snap.pendingClaims.length)
      offline=!snap
    }
    function resume(){offline=false;void refresh()}
    void refresh()
    const timer=window.setInterval(refresh,12000)
    window.addEventListener('focus',resume)
    window.addEventListener('online',resume)
    return ()=>{
      disposed=true
      window.clearInterval(timer)
      window.removeEventListener('focus',resume)
      window.removeEventListener('online',resume)
    }
  },[inMarket])
  return [pending,setPending] as const
}

export const defaultFilters={name:'',grade:'',region:'',role:'',missing:false,sort:'最新上架'}
export function filterListings<T extends {cardId:string,price:number,createdAt?:number}>(items:T[],c:Club,f:typeof defaultFilters){
  const query=f.name.trim().toLowerCase()
  return items.filter(({cardId})=>{
    const p=edition(cardId)
    return p && p.name.toLowerCase().includes(query) &&
      (!f.grade || f.grade===(darkMatter(cardId)?'暗物质':p.grade)) &&
      (!f.region || f.region===p.region) && (!f.role || f.role===p.role) &&
      (!f.missing || !held(c,cardId))
  }).sort((a,b)=>f.sort==='价格低→高'?a.price-b.price:f.sort==='总评高→低'?
    edition(b.cardId)!.ovr-edition(a.cardId)!.ovr:(b.createdAt??0)-(a.createdAt??0))
}

export function MarketDesk({ c, save, notify, onPending }: Props) {
  const [filters,setFilters]=useState(defaultFilters)
  const apiBase = useMemo(() => marketApiBase(), [])
  const [sellerId] = useState(() => getOrCreateSellerId())
  const [sellerName, setSellerName] = useState(() => getSellerName(sellerId))
  const [liveStatus, setLiveStatus] = useState<'loading' | 'online' | 'offline'>(apiBase === null ? 'offline' : 'loading')
  const [liveData, setLiveData] = useState<LiveMarketSnapshot | null>(null)
  const [busyId, setBusyId] = useState('')
  const [tab, setTab] = useState<'live' | 'buy' | 'sell'>(apiBase === null ? 'buy' : 'live')
  const [inspectId, setInspectId] = useState<string | undefined>()
  const [listCardId, setListCardId] = useState('')
  const [listPrice, setListPrice] = useState(0)

  const market = ensureMarket(c)
  const played = c.played ?? 0
  const matchesUntilRefresh = Math.max(0, MARKET_AUTO_REFRESH_MATCHES - (played - market.refreshedAtPlayed))
  const spares = sellableSpares(c)
  const blocked = pool.filter(card => (c.owned[card.id] ?? 0) >= 2 && !marketSellableCopies(c, card.id))
  const saleInfo = <>
    <p>首发、试阵备份和进行中的比赛共保留 1 张本体，第 2 张起可出售。手动加锁卡、仅剩 1 张的末卡、98 巅峰、暗物质与幻彩永恒唯一藏品均不可交易。</p>
    {blocked.length > 0 && <details>
      <summary>暂不可售的重复卡（{blocked.length} 种）· 查看原因</summary>
      {blocked.map(({ id }) => <p key={id}>{id} · {c.locked.includes(id) ? '已手动加锁' : '余卡已全部在本地寄售中'}</p>)}
    </details>}
  </>
  const coins = c.coins ?? 0

  const refreshLive = useCallback(async () => {
    if (apiBase === null || !navigator.onLine) {
      setLiveStatus('offline')
      setTab(t=>t==='live'?'buy':t)
      return
    }
    const snap = await fetchLiveListings(apiBase, sellerId)
    if (!snap) {
      setLiveStatus('offline')
      setLiveData(null)
      setTab(t=>t==='live'?'buy':t)
      return
    }
    setLiveData(snap)
    onPending?.(snap.pendingClaims.length)
    setLiveStatus('online')
  }, [apiBase, sellerId, onPending])

  useEffect(() => {
    refreshLive()
    window.addEventListener('online',refreshLive)
    return ()=>window.removeEventListener('online',refreshLive)
  }, [refreshLive])

  useEffect(()=>{
    if(liveStatus!=='online'||busyId||!Object.keys(readSellerTokens()).length)return
    const tick=()=>{if(!document.hidden)void refreshLive()}
    const timer=window.setInterval(tick,12000)
    window.addEventListener('focus',tick)
    return ()=>{window.clearInterval(timer);window.removeEventListener('focus',tick)}
  },[liveStatus,busyId,refreshLive,c.revision])

  // Keep selected card & price corridor valid whenever spares change
  const selectedCardId = spares.some(s => s.card.id === listCardId) ? listCardId : spares[0]?.card.id || ''
  const selectedCorridor = selectedCardId ? priceRange(selectedCardId) : null
  const clampedListPrice = selectedCorridor
    ? Math.max(selectedCorridor.minPrice, Math.min(selectedCorridor.maxPrice, listPrice || selectedCorridor.basePrice))
    : 0

  function selectCardToList(cardId: string) {
    setListCardId(cardId)
    const range = priceRange(cardId)
    if (range) setListPrice(range.basePrice)
  }

  function handleSaveSellerName() {
    const saved = saveSellerName(sellerName)
    const finalName = saved || getSellerName(sellerId)
    setSellerName(finalName)
    notify('拍卖行俱乐部昵称已更新为：' + finalName)
  }

  async function handleLiveList() {
    if (busyId || apiBase === null || liveStatus !== 'online' || !selectedCardId || !selectedCorridor) return
    const err = canListLiveAuctionCard(c, selectedCardId)
    if (err) {
      notify(err)
      return
    }
    const price = Math.round(clampedListPrice)
    setBusyId('list')
    try {
      const res = await postLiveList(apiBase, {
        sellerId,
        sellerName: sellerName.trim() || getSellerName(sellerId),
        cardId: selectedCardId,
        price,
      })
      if (!res.ok) {
        notify(res.data?.message || '挂牌失败，请检查价格走廊或挂单上限')
        return
      }
      saveSellerToken(res.data.listingId, {
        token: res.data.sellerToken,
        cardId: selectedCardId,
        price,
      })
      if (save(deductForLiveListing(c, selectedCardId))) {
        notify(
          `已挂牌全服拍卖行：${selectedCardId} · ${price.toLocaleString()} VC（成交后实得 ${res.data.netProceeds.toLocaleString()} VC）`,
        )
      }
      await refreshLive()
    } catch {
      setLiveStatus('offline')
      setTab('buy')
      notify('拍卖行连接中断，已自动切回本地动态行情模式')
    } finally {
      setBusyId('')
    }
  }

  async function handleLiveBuy(listingId: string, cardId: string, price: number) {
    if (busyId || apiBase === null || liveStatus !== 'online') return
    const err = canBuyLiveAuctionCard(c, cardId, price)
    if (err) {
      notify(err)
      return
    }
    setBusyId(listingId)
    try {
      const res = await postLiveBuy(apiBase, { buyerId: sellerId, listingId })
      if (!res.ok) {
        notify(res.data?.message || '购买失败，可能已被其他玩家抢拍')
        await refreshLive()
        return
      }
      if (save(applyLiveAuctionBuy(c, res.data.cardId, res.data.price))) {
        notify(`全服秒拍成功！${res.data.cardId} 已入库（-${res.data.price.toLocaleString()} VC）`)
      }
      await refreshLive()
    } catch {
      setLiveStatus('offline')
      setTab('buy')
      notify('拍卖行连接中断，已自动切回本地动态行情模式')
    } finally {
      setBusyId('')
    }
  }

  async function handleLiveCancel(listingId: string, cardId: string) {
    if (busyId || apiBase === null || liveStatus !== 'online') return
    const tokens = readSellerTokens()
    const entry = tokens[listingId]
    if (!entry?.token) {
      notify('未找到本设备的卖家凭证，无法撤单')
      return
    }
    setBusyId(listingId)
    try {
      const res = await postLiveCancel(apiBase, {
        sellerId,
        sellerToken: entry.token,
        listingId,
      })
      if (!res.ok) {
        if (res.data?.error === 'already_sold') {
          notify('该卡已被玩家拍走！请直接点击「领取成交款」收取税后电竞币')
        } else {
          notify(res.data?.message || '撤单失败')
        }
        await refreshLive()
        return
      }
      removeSellerTokens([listingId])
      if (save(refundFromLiveCancel(c, res.data.cardId || cardId))) {
        notify('已从全服拍卖行撤单取回 ' + (res.data.cardId || cardId) + '（零损耗）')
      }
      await refreshLive()
    } catch {
      setLiveStatus('offline')
      setTab('buy')
      notify('拍卖行连接中断')
    } finally {
      setBusyId('')
    }
  }

  async function handleLiveClaimAll() {
    if (busyId || apiBase === null || liveStatus !== 'online' || !liveData?.pendingClaims.length) return
    const tokens = readSellerTokens()
    const claims = liveData.pendingClaims
      .filter(pc => Boolean(tokens[pc.listingId]?.token))
      .map(pc => ({ listingId: pc.listingId, sellerToken: tokens[pc.listingId]!.token }))
    if (!claims.length) {
      notify('未找到对应的本设备领款凭证')
      return
    }
    setBusyId('claim')
    try {
      const res = await postLiveClaim(apiBase, { sellerId, claims })
      if (!res.ok) {
        notify(res.data?.message || '领款失败')
        return
      }
      removeSellerTokens(res.data.claimedIds || [])
      if (res.data.claimedCoins > 0 && save(creditLiveAuctionClaim(c, res.data.claimedCoins))) {
        notify(`已领取全服拍卖行成交款：+${res.data.claimedCoins.toLocaleString()} VC（已扣 10% 交易税）`)
      } else {
        notify('暂无可领取的成交款')
      }
      await refreshLive()
    } catch {
      setLiveStatus('offline')
      setTab('buy')
      notify('拍卖行连接中断')
    } finally {
      setBusyId('')
    }
  }

  function handleRefresh() {
    const err = canRefreshMarket(c)
    if (err) {
      notify(err)
      return
    }
    if (save(refreshMarket(c))) notify('系统动态货架已刷新（-' + MARKET_REFRESH_COST + ' VC）')
  }

  function handleBuy(listingId: string, cardId: string, price: number) {
    const err = canBuyMarketListing(c, listingId)
    if (err) {
      notify(err)
      return
    }
    if (save(buyMarketListing(c, listingId))) {
      notify('秒拍成功！' + cardId + ' 已入库（-' + price + ' VC）')
    }
  }

  function handleConsign(cardId: string) {
    const err = canListConsignment(c, cardId)
    if (err) {
      notify(err)
      return
    }
    const next = listConsignment(c, cardId)
    const added = next.market?.consignments[next.market.consignments.length - 1]
    if (save(next) && added) {
      notify('已挂牌本地寄售 ' + cardId + ' · 预计 ' + added.settleMatches + ' 场后以 ' + added.askPrice + ' VC 成交')
    }
  }

  function handleQuickSell(cardId: string, price: number) {
    const err = canQuickSell(c, cardId, 1)
    if (err) {
      notify(err)
      return
    }
    if (save(quickSellCard(c, cardId, 1))) {
      notify('快速回收 ' + cardId + ' ×1 · +' + price + ' VC')
    }
  }

  function handleCancel(consignmentId: string, cardId: string) {
    if (save(cancelConsignment(c, consignmentId))) {
      notify('已撤单取回 ' + cardId + '（零损耗）')
    }
  }

  const live=filterListings(liveData?.listings??[],c,filters)
  const shelf=filterListings(market.listings,c,filters)
  const pendingTotal = (liveData?.pendingClaims ?? []).reduce((sum, p) => sum + p.netCoins, 0)
  const myLiveCount = (liveData?.listings ?? []).filter(x => x.isMine).length

  return (
    <section className="ut-market" data-testid="ut-market-desk">
      {busyId && <dialog ref={el=>{if(el && !el.open){
        if(typeof el.showModal==='function')el.showModal()
        else el.setAttribute('open','')
      }}} onCancel={e=>e.preventDefault()} className="ut-trading">正在结算交易…</dialog>}
      <div className="ut-market-head">
        <div>
          <small>TRANSFER MARKET · 全服玩家拍卖行 × 系统动态货架</small>
          <h1>
            转会市场 <em>{coins.toLocaleString()} VC</em>
          </h1>
        </div>
        <div className="ut-market-actions">
          <span className="ut-market-pill">
            <Coins size={14} /> 余额 {coins.toLocaleString()} VC
          </span>
          <span className={'ut-market-pill ' + (liveStatus === 'online' ? 'live-on' : 'live-off')} data-testid="ut-live-market-status">
            {liveStatus === 'online' ? (
              <>
                <Globe size={14} /> 全服拍卖行在线（{liveData?.activeCount ?? 0} 单）
              </>
            ) : (
              <>
                <WifiOff size={14} /> 纯静态本地行情
              </>
            )}
          </span>
          <button
            type="button"
            className="ut-mini-btn"
            data-testid="ut-market-refresh-btn"
            disabled={!!canRefreshMarket(c)}
            title={canRefreshMarket(c)}
            onClick={handleRefresh}
          >
            <RefreshCw size={13} /> 刷新系统货架（{MARKET_REFRESH_COST} VC · 今剩 {remainingMarketRefreshes(c)}/{MARKET_DAILY_REFRESH_LIMIT}）
          </button>
        </div>
      </div>

      {liveStatus === 'offline' && (
        <div className="ut-live-offline-banner" data-testid="ut-live-offline-banner">
          <WifiOff size={15} />
          <span>
            当前为纯静态本地行情模式；前往主站 <b>djmgr.cn</b> 可体验全服真人玩家拍卖行（当前可照常使用系统动态货架、模拟寄售与一键快卖）。
          </span>
        </div>
      )}

      <div className="ut-switch">
        <button type="button" aria-pressed={tab === 'live'} data-testid="ut-market-tab-live" onClick={() => setTab('live')}>
          <Gavel size={14} className="inline mr-1" /> 全服玩家拍卖行（{liveData?.activeCount ?? 0}）
          {pendingTotal > 0 ? ` · 待领 +${pendingTotal}` : ''}
        </button>
        <button type="button" aria-pressed={tab === 'buy'} data-testid="ut-market-tab-buy" onClick={() => setTab('buy')}>
          <ShoppingBag size={14} className="inline mr-1" /> 系统动态货架（{market.listings.filter(x => !x.sold).length}）
        </button>
        <button type="button" aria-pressed={tab === 'sell'} data-testid="ut-market-tab-sell" onClick={() => setTab('sell')}>
          <Tag size={14} className="inline mr-1" /> 一键快卖 / 本地寄售（余卡 {spares.length} 种）
        </button>
      </div>

      {!!market.pendingLocal?.count && <button className="ut-main" data-testid="ut-local-claim" onClick={()=>save(claimLocal(c))}>
        领取本地寄售 {market.pendingLocal.count} 笔 · +{market.pendingLocal.coins} VC
      </button>}
      {tab!=='sell' && <div className="ut-find">
        <input type="search" aria-label="选手名" placeholder="搜索选手名" value={filters.name} onChange={e=>setFilters({...filters,name:e.target.value})}/>
        {([
          ['grade','品质',['R','SR','SSR','S','暗物质']],
          ['region','赛区',regions],
          ['role','位置',Object.keys(roles)],
          ['sort','排序',['最新上架','价格低→高','总评高→低']],
        ] as const).map(([key,label,values])=><select key={key} aria-label={label} value={filters[key]} onChange={e=>setFilters({...filters,[key]:e.target.value})}>
          {key!=='sort'&&<option value="">全部{label}</option>}
          {values.map(v=><option key={v}>{v}</option>)}
        </select>)}
        <button className="ut-mini-btn" aria-pressed={filters.missing} onClick={()=>setFilters({...filters,missing:!filters.missing})}>仅看未点亮图鉴</button>
        <button className="ut-mini-btn" onClick={()=>setFilters(defaultFilters)}>重置</button>
      </div>}
      {tab === 'live' && (
        <div className="ut-live-auction" data-testid="ut-live-auction">
          {liveStatus !== 'online' ? (
            <div className="ut-consign-box">
              <p className="ut-market-note">
                当前未连接到全服拍卖行后端。请切换至「系统动态货架」或「一键快卖 / 本地寄售」正常交易，或访问主站 <b>djmgr.cn</b> 体验跨玩家真人拍卖行！
              </p>
              {apiBase !== null && (
                <button type="button" className="ut-mini-btn" onClick={refreshLive}>
                  <RefreshCw size={13} /> 重试连接全服拍卖行
                </button>
              )}
            </div>
          ) : (
            <>
              <div className="ut-live-bar">
                <div className="ut-live-identity">
                  <label htmlFor="ut-seller-name">俱乐部名：</label>
                  <input
                    id="ut-seller-name"
                    data-testid="ut-seller-name-input"
                    value={sellerName}
                    maxLength={24}
                    onChange={e => setSellerName(e.target.value)}
                  />
                  <button type="button" className="ut-mini-btn" onClick={handleSaveSellerName}>
                    保存昵称
                  </button>
                </div>
                <div className="ut-live-bar-right">
                  <span>我的在售 {myLiveCount}/{AUCTION_MAX_LISTINGS_PER_SELLER} · 成交税 {Math.round(AUCTION_TAX_RATE * 100)}%</span>
                  <button type="button" className="ut-mini-btn" data-testid="ut-live-refresh-btn" onClick={refreshLive}>
                    <RefreshCw size={12} /> 刷新全服挂单
                  </button>
                </div>
              </div>

              {liveData && liveData.pendingClaims.length > 0 && (
                <div className="ut-live-claims" data-testid="ut-live-claims">
                  <div>
                    <strong>
                      <Wallet size={15} /> 您有 {liveData.pendingClaims.length} 笔成交收益待领取：
                      <em>+{pendingTotal.toLocaleString()} VC</em>（已扣 10% 拍卖行税）
                    </strong>
                    <small>
                      {liveData.pendingClaims.map(pc => `${pc.cardId} (+${pc.netCoins} VC)`).join(' · ')}
                    </small>
                  </div>
                  <button
                    type="button"
                    className="ut-main"
                    data-testid="ut-live-claim-btn"
                    disabled={!!busyId}
                    onClick={handleLiveClaimAll}
                  >
                    一键领取 +{pendingTotal.toLocaleString()} VC
                  </button>
                </div>
              )}

              {liveData && liveData.expiredListings.length > 0 && (
                <div className="ut-live-claims expired" data-testid="ut-live-expired">
                  <div>
                    <strong>您有 {liveData.expiredListings.length} 笔挂单已过 48 小时流拍，可无损取回原卡：</strong>
                  </div>
                  <div className="ut-spare-btns">
                    {liveData.expiredListings.map(ex => (
                      <button
                        key={ex.id}
                        type="button"
                        className="ut-mini-btn"
                        disabled={!!busyId}
                        onClick={() => handleLiveCancel(ex.id, ex.cardId)}
                      >
                        <RotateCcw size={12} /> 取回 {ex.cardId}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="ut-live-sell-box" data-testid="ut-live-list-box">
                <div className="ut-consign-head">
                  <strong>
                    <Tag size={15} /> 挂牌多余副本到全服拍卖行
                  </strong>
                  <span>服务端强制校验价格走廊（防 1 VC 倒货与天价洗钱），成交扣 10% 税，48 小时未成交自动退回。</span>
                </div>
                {saleInfo}
                {spares.length > 0 && selectedCorridor ? (
                  <div className="ut-live-list-form">
                    <select
                      aria-label="选择挂牌多余副本"
                      data-testid="ut-live-card-select"
                      value={selectedCardId}
                      onChange={e => selectCardToList(e.target.value)}
                    >
                      {spares.map(({ card, spares: n }) => (
                        <option key={card.id} value={card.id}>
                          [{card.grade} · {card.ovr}] {card.id}（可售余卡 ×{n}）
                        </option>
                      ))}
                    </select>
                    <div className="ut-corridor-box">
                      <div className="ut-corridor-row">
                        <span>
                          价格走廊：<b>{selectedCorridor.minPrice.toLocaleString()}</b> – <b>{selectedCorridor.maxPrice.toLocaleString()} VC</b>
                        </span>
                        <span>
                          预估税后实得（扣 10%）：<em data-testid="ut-live-net-preview">{auctionNetProceeds(clampedListPrice).toLocaleString()} VC</em>
                        </span>
                      </div>
                      <div className="ut-corridor-inputs">
                        <input
                          type="range"
                          min={selectedCorridor.minPrice}
                          max={selectedCorridor.maxPrice}
                          step={10}
                          value={clampedListPrice}
                          onChange={e => setListPrice(Number(e.target.value))}
                        />
                        <input
                          type="number"
                          data-testid="ut-live-price-input"
                          min={selectedCorridor.minPrice}
                          max={selectedCorridor.maxPrice}
                          step={10}
                          value={clampedListPrice}
                          onChange={e => setListPrice(Number(e.target.value))}
                        />
                        <button
                          type="button"
                          className="ut-main"
                          data-testid="ut-live-list-submit"
                          disabled={!!busyId || myLiveCount >= AUCTION_MAX_LISTINGS_PER_SELLER}
                          onClick={handleLiveList}
                        >
                          {myLiveCount >= AUCTION_MAX_LISTINGS_PER_SELLER ? '已达 5 单上限' : '确认挂牌出售'}
                        </button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <p className="ut-ace-empty">暂无可挂牌的多余基础卡副本。</p>
                )}
              </div>

              <div className="ut-market-grid" data-testid="ut-live-listings-grid">
                {live.length > 0 ? (
                  live.map(item => {
                    const base=marketBasePrice(item.cardId)
                    const trend=trendMeta[classifyTrend(item.price/base)]
                    const card = edition(item.cardId)
                    if (!card) return null
                    const ownedCount = c.owned[item.cardId] || 0
                    const buyErr = canBuyLiveAuctionCard(c, item.cardId, item.price)
                    return (
                      <article
                        key={item.id}
                        className={'ut-market-card grade' + card.grade + (item.isMine ? ' is-mine' : '')}
                        data-testid={'ut-live-item-' + item.id}
                      >
                        <button type="button" className="ut-market-card-info" onClick={() => setInspectId(item.cardId)}>
                          <div className="ut-market-card-top">
                            <Portrait name={card.name} image={card.image}/><b className="ut-market-ovr">{card.ovr}</b>
                            <div>
                              <strong>
                                {card.name}
                                {card.event ? <em>{card.event}</em> : null}
                              </strong>
                              <small>
                                {card.region} · {card.role} · {card.team} · {card.grade}
                              </small>
                            </div>
                          </div>
                          <div className="ut-market-tags">
                            <span className={'ut-trend-tag '+trend.cls}>{trend.label} · 基准 {base}</span>
                            <span className={'ut-trend-tag ' + (item.isMine ? 'hot' : 'fair')}>
                              {item.isMine ? '我的挂单' : '卖家：' + item.sellerName}
                            </span>
                            <span className={'ut-trend-tag ' + (ownedCount > 0 ? 'owned' : 'unlit')}>
                              {ownedCount > 0 ? '已持有 ×' + ownedCount : '未点亮'}
                            </span>
                          </div>
                        </button>
                        <div className="ut-market-card-foot">
                          <div className="ut-market-price">
                            <small>{item.isMine ? `成交实得 ${auctionNetProceeds(item.price)} VC` : '真人一口价'}</small>
                            <strong>{item.price.toLocaleString()} VC</strong>
                          </div>
                          {item.isMine ? (
                            <button
                              type="button"
                              className="ut-mini-btn"
                              data-testid={'ut-live-cancel-' + item.id}
                              disabled={!!busyId}
                              onClick={() => handleLiveCancel(item.id, item.cardId)}
                            >
                              <RotateCcw size={12} /> 撤单取回
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="ut-main"
                              data-testid={'ut-live-buy-' + item.id}
                              disabled={!!buyErr || !!busyId}
                              title={buyErr || '全服一口价秒拍'}
                              onClick={() => handleLiveBuy(item.id, item.cardId, item.price)}
                            >
                              {buyErr.includes('专属 SBC') ? (
                                <>
                                  <Lock size={13} /> 需 SBC
                                </>
                              ) : (
                                '一口价秒拍'
                              )}
                            </button>
                          )}
                        </div>
                      </article>
                    )
                  })
                ) : (
                  <p className="ut-ace-empty">
                    没有符合条件的挂单，可重置筛选或切换系统动态货架。
                  </p>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {tab === 'buy' && (
        <>
          <p className="ut-market-note">
            系统动态货架防冷场：每完成 {MARKET_AUTO_REFRESH_MATCHES} 场杯赛/战役自动刷新一批行情（当前再打 {matchesUntilRefresh} 场自动刷新；手动刷新 {MARKET_REFRESH_COST} VC，今日剩余刷新 <b>{remainingMarketRefreshes(c)}/{MARKET_DAILY_REFRESH_LIMIT}</b> 次），围绕基准价 ±20% 浮动。专属 SBC 限定卡须先完成对应 SBC 后方可直购；暗物质黑卡有极罕见机会（0.25%，每批最多 1 张）以 180,000–240,000 VC 刷新上架；幻彩永恒彩卡永不上架！
          </p>
          <div className="ut-market-grid" data-testid="ut-market-shelf">
            {!shelf.length && <p>没有符合条件的卡牌，请调整筛选。</p>}
            {shelf.map(item => {
              const card = edition(item.cardId)
              if (!card) return null
              const isDm = !!darkMatter(item.cardId)
              const owned = held(c, item.cardId)
              const count = isDm ? (owned ? 1 : 0) : c.owned[item.cardId] || 0
              const buyErr = canBuyMarketListing(c, item.listingId)
              const trend = trendMeta[item.trend]
              return (
                <article
                  key={item.listingId}
                  className={'ut-market-card grade' + card.grade + (isDm ? ' is-dark' : '') + (item.sold ? ' sold' : '')}
                  data-testid={'ut-market-item-' + item.cardId}
                >
                  <button type="button" className="ut-market-card-info" onClick={() => setInspectId(item.cardId)}>
                    <div className="ut-market-card-top">
                      <Portrait name={card.name} image={card.image}/><b className="ut-market-ovr">{card.ovr}</b>
                      <div>
                        <strong>
                          {card.name}
                          {isDm ? <em>暗物质</em> : card.event ? <em>{card.event}</em> : null}
                        </strong>
                        <small>
                          {card.region} · {card.role} · {card.team} · {isDm ? 'DARK MATTER' : card.grade}
                        </small>
                      </div>
                    </div>
                    <div className="ut-market-tags">
                      <span className={'ut-trend-tag ' + trend.cls}>{trend.label}</span>
                      {card.iglCalling >= 90 && <span className="ut-trend-tag igl">IGL {card.iglCalling}</span>}
                      <span className={'ut-trend-tag ' + (owned ? 'owned' : 'unlit')}>
                        {owned ? '已持有 ×' + count : '未点亮'}
                      </span>
                    </div>
                  </button>
                  <div className="ut-market-card-foot">
                    <div className="ut-market-price">
                      <small>基准 {item.basePrice.toLocaleString()} VC</small>
                      <strong>{item.price.toLocaleString()} VC</strong>
                    </div>
                    <button
                      type="button"
                      className={item.sold ? 'ut-mini-btn' : 'ut-main'}
                      data-testid={'ut-market-buy-' + item.listingId}
                      disabled={!!buyErr}
                      title={buyErr || '一口价立即购买'}
                      onClick={() => handleBuy(item.listingId, item.cardId, item.price)}
                    >
                      {item.sold ? (
                        <>
                          <Check size={13} /> 已售出
                        </>
                      ) : buyErr.includes('专属 SBC') ? (
                        <>
                          <Lock size={13} /> 需 SBC
                        </>
                      ) : (
                        '一口价秒拍'
                      )}
                    </button>
                  </div>
                </article>
              )
            })}
          </div>
        </>
      )}

      {tab === 'sell' && (
        <div className="ut-market-sell-wrap">
          <div className="ut-consign-box" data-testid="ut-consign-box">
            <div className="ut-consign-head">
              <strong>
                <Sparkles size={15} /> 我的本地模拟寄售（{market.consignments.length} / {MAX_CONSIGNMENTS}）
              </strong>
              <span>完成 1–2 场杯赛/战役后自动由系统俱乐部以 118%–135% 溢价拍走；成交前随时可无损撤单。</span>
            </div>
            {market.consignments.length > 0 ? (
              <div className="ut-consign-list">
                {market.consignments.map(item => {
                  const left = Math.max(0, item.settleMatches - (played - item.listedAtPlayed))
                  return (
                    <div key={item.id} className="ut-consign-row" data-testid={'ut-consign-' + item.cardId}>
                      <div>
                        <b>{item.cardId}</b>
                        <small>
                          快卖基价 {item.quickSellPrice} VC → 寄售溢价 <em>{item.askPrice} VC</em> · 再打 {left} 场成交
                        </small>
                      </div>
                      <button
                        type="button"
                        className="ut-mini-btn"
                        data-testid={'ut-consign-cancel-' + item.id}
                        onClick={() => handleCancel(item.id, item.cardId)}
                      >
                        <RotateCcw size={12} /> 撤单取回
                      </button>
                    </div>
                  )
                })}
              </div>
            ) : (
              <p className="ut-ace-empty">暂无进行中的本地寄售挂单。从下方选择多余副本一键快卖或挂牌寄售！</p>
            )}
            {market.lastSoldLog && market.lastSoldLog.length > 0 && (
              <div className="ut-sold-log">
                <small>最近成交记录：</small>
                {market.lastSoldLog.slice(-4).reverse().map((s, idx) => (
                  <span key={s.cardId + '-' + idx}>
                    {s.cardId} +{s.price} VC
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="ut-spares-box" data-testid="ut-spares-box">
            <strong>可出售多余副本</strong>
            {saleInfo}
            <p className="ut-market-note">
              快速回收保底价：R 60 VC · SR 160 VC · SSR 480 VC · S 1,400 VC；本地寄售赚 118%–135% 溢价，或切到「全服玩家拍卖行」挂牌由真人玩家自由竞购。
            </p>
            {spares.length > 0 ? (
              <div className="ut-spares-grid">
                {spares.map(({ card, spares: count, quickPrice }) => (
                  <div key={card.id} className={'ut-spare-row grade' + card.grade} data-testid={'ut-spare-' + card.id}>
                    <button type="button" className="ut-spare-info" onClick={() => setInspectId(card.id)}>
                      <b>{card.ovr}</b>
                      <div>
                        <strong>{card.id}</strong>
                        <small>
                          {card.grade} · {card.region} · 可售余卡 ×{count}
                        </small>
                      </div>
                    </button>
                    <div className="ut-spare-btns">
                      <button
                        type="button"
                        className="ut-mini-btn"
                        data-testid={'ut-quicksell-' + card.id}
                        onClick={() => handleQuickSell(card.id, quickPrice)}
                      >
                        快卖 +{quickPrice}
                      </button>
                      <button
                        type="button"
                        className="ut-main"
                        data-testid={'ut-list-consign-' + card.id}
                        disabled={!!canListConsignment(c, card.id)}
                        onClick={() => handleConsign(card.id)}
                      >
                        寄售 118–135%
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="ut-ace-empty">暂无可出售的多余副本。</p>
            )}
          </div>
        </div>
      )}

      {inspectId && <AceCardModal c={c} id={inspectId} save={save} notify={notify} onClose={() => setInspectId(undefined)} />}
    </section>
  )
}
