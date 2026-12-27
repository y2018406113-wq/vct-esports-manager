import { useState } from 'react'
import { Coins, RefreshCw, ShoppingBag, Tag, RotateCcw, Sparkles, Check, Lock } from 'lucide-react'
import type { Club } from './club'
import { AceCardModal } from './AceCard'
import { darkMatter, edition, held } from './development'
import {
  buyMarketListing,
  canBuyMarketListing,
  cancelConsignment,
  canListConsignment,
  canQuickSell,
  canRefreshMarket,
  ensureMarket,
  listConsignment,
  MARKET_AUTO_REFRESH_MATCHES,
  MARKET_REFRESH_COST,
  MAX_CONSIGNMENTS,
  quickSellCard,
  refreshMarket,
  sellableSpares,
  type MarketTrend,
} from './market'

type Props = {
  c: Club
  save: (next: Club) => boolean
  notify: (text: string) => void
}

const trendMeta: Record<MarketTrend, { label: string; cls: string }> = {
  bargain: { label: '低价捡漏', cls: 'bargain' },
  fair: { label: '市价平稳', cls: 'fair' },
  hot: { label: '热门溢价', cls: 'hot' },
}

export function MarketDesk({ c, save, notify }: Props) {
  const [tab, setTab] = useState<'buy' | 'sell'>('buy')
  const [inspectId, setInspectId] = useState<string | undefined>()
  const market = ensureMarket(c)
  const played = c.played ?? 0
  const matchesUntilRefresh = Math.max(0, MARKET_AUTO_REFRESH_MATCHES - (played - market.refreshedAtPlayed))
  const spares = sellableSpares(c)
  const coins = c.coins ?? 0

  function handleRefresh() {
    const err = canRefreshMarket(c)
    if (err) {
      notify(err)
      return
    }
    if (save(refreshMarket(c))) notify('转会市场货架已刷新（-' + MARKET_REFRESH_COST + ' VC）')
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
      notify('已挂牌寄售 ' + cardId + ' · 预计 ' + added.settleMatches + ' 场后以 ' + added.askPrice + ' VC 成交')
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

  return (
    <section className="ut-market" data-testid="ut-market-desk">
      <div className="ut-market-head">
        <div>
          <small>TRANSFER MARKET · 动态行情模拟交易行</small>
          <h1>
            转会市场 <em>{coins.toLocaleString()} VC</em>
          </h1>
        </div>
        <div className="ut-market-actions">
          <span className="ut-market-pill">
            <Coins size={14} /> 余额 {coins.toLocaleString()} VC
          </span>
          <span className="ut-market-pill">
            <Tag size={14} /> 寄售 {market.consignments.length}/{MAX_CONSIGNMENTS}
          </span>
          <button
            type="button"
            className="ut-mini-btn"
            data-testid="ut-market-refresh-btn"
            disabled={!!canRefreshMarket(c)}
            onClick={handleRefresh}
          >
            <RefreshCw size={13} /> 立即刷新（{MARKET_REFRESH_COST} VC）
          </button>
        </div>
      </div>

      <div className="ut-switch">
        <button type="button" aria-pressed={tab === 'buy'} data-testid="ut-market-tab-buy" onClick={() => setTab('buy')}>
          <ShoppingBag size={14} className="inline mr-1" /> 动态在售货架（{market.listings.filter(x => !x.sold).length}）
        </button>
        <button type="button" aria-pressed={tab === 'sell'} data-testid="ut-market-tab-sell" onClick={() => setTab('sell')}>
          <Tag size={14} className="inline mr-1" /> 挂牌寄售 / 一键快卖（余卡 {spares.length} 种）
        </button>
      </div>

      {tab === 'buy' ? (
        <>
          <p className="ut-market-note">
            系统每完成 {MARKET_AUTO_REFRESH_MATCHES} 场杯赛/战役自动刷新一批行情（当前再打 {matchesUntilRefresh} 场自动刷新），围绕基准价 ±20% 浮动。专属 SBC 限定卡须先完成对应 SBC 后方可直购；暗物质黑卡有极罕见机会以 22,000–28,000 VC 刷新上架！
          </p>
          <div className="ut-market-grid" data-testid="ut-market-shelf">
            {market.listings.map(item => {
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
                      <b className="ut-market-ovr">{card.ovr}</b>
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
      ) : (
        <div className="ut-market-sell-wrap">
          <div className="ut-consign-box" data-testid="ut-consign-box">
            <div className="ut-consign-head">
              <strong>
                <Sparkles size={15} /> 我的寄售挂单（{market.consignments.length} / {MAX_CONSIGNMENTS}）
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
              <p className="ut-ace-empty">暂无进行中的寄售挂单。从下方选择多余副本挂牌寄售，可多赚 18%–35% 溢价！</p>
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
            <strong>可出售多余副本（严守末张 / 锁卡 / 首发 / 试阵备份 / 杯赛与战役阵容 / 寄售保护）</strong>
            <p className="ut-market-note">
              快速回收保底价：R 60 VC · SR 160 VC · SSR 480 VC · S 1,400 VC；挂牌寄售可赚取 118%–135% 溢价。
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
                          {card.grade} · {card.region} · 可售多余 ×{count}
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
              <p className="ut-ace-empty">暂无可出售的多余副本（末张、锁定、首发、试阵备份、进行中杯赛/战役和已寄售卡均自动受保护）。</p>
            )}
          </div>
        </div>
      )}

      {inspectId && <AceCardModal c={c} id={inspectId} save={save} notify={notify} onClose={() => setInspectId(undefined)} />}
    </section>
  )
}
