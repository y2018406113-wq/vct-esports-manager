import type { Club } from './club'
import { darkMatter, darkMatters, hasDarkMatter, ownedDarkMatters } from './development'
import { sbcTargetBlockedReason, spareCopies } from './legacy'
import { byGrade, cards, pool, type Card, type Grade, type Pack } from './pool'

export const QUICK_SELL_VALUE: Record<Grade, number> = {
  R: 60,
  SR: 160,
  SSR: 480,
  S: 1400,
}

export interface ShopPackOffer {
  pack: Pack
  price: number
  tag: string
  highlight?: boolean
}

export const SHOP_PACKS: readonly ShopPackOffer[] = [
  { pack: 'basic', price: 350, tag: '入门补强' },
  { pack: 'league', price: 900, tag: '进阶抽卡' },
  { pack: 'gold', price: 2400, tag: '保底 SSR · 0.15% 巅峰' },
  { pack: 'elite', price: 4800, tag: '保底 88+ · 0.5% 巅峰' },
  { pack: 'darkMatter', price: 6500, tag: '1.2% 暗物质黑卡 · 0.5% 巅峰', highlight: true },
  { pack: 'legend', price: 8800, tag: '高概率 S · 0.5% 巅峰' },
] as const

export const SHOP_PRICE_BY_PACK: Partial<Record<Pack, number>> = Object.fromEntries(
  SHOP_PACKS.map(item => [item.pack, item.price]),
)

export const MARKET_REFRESH_COST = 150
export const MARKET_AUTO_REFRESH_MATCHES = 2
export const MAX_CONSIGNMENTS = 5
export const MARKET_LISTING_COUNT = 9

export type MarketTrend = 'bargain' | 'fair' | 'hot'

export interface MarketListing {
  listingId: string
  cardId: string
  basePrice: number
  price: number
  trend: MarketTrend
  sold?: boolean
}

export interface ConsignmentItem {
  id: string
  cardId: string
  quickSellPrice: number
  askPrice: number
  listedAtPlayed: number
  settleMatches: 1 | 2
}

export interface MarketSoldEntry {
  cardId: string
  price: number
  atPlayed: number
}

export interface MarketState {
  seed: number
  refreshedAtPlayed: number
  listings: MarketListing[]
  consignments: ConsignmentItem[]
  lastSoldLog?: MarketSoldEntry[]
}

function seededRng(seed: number) {
  let s = (seed || 1) >>> 0
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s / 4294967296
  }
}

export function marketBasePrice(cardId: string): number {
  const dm = darkMatter(cardId)
  if (dm) return dm.ovr >= 99 ? 26000 : 24000
  const card = cards[cardId]
  if (!card) return 0
  if (card.grade === 'R') return 140 + Math.max(0, card.ovr - 74) * 16
  if (card.grade === 'SR') return 420 + Math.max(0, card.ovr - 80) * 36
  if (card.grade === 'SSR') return 1500 + Math.max(0, card.ovr - 88) * 110
  return 4800 + Math.max(0, card.ovr - 90) * 500
}

export function classifyTrend(multiplier: number): MarketTrend {
  if (multiplier <= 0.92) return 'bargain'
  if (multiplier <= 1.07) return 'fair'
  return 'hot'
}

export function generateMarketListings(seed: number, played: number): MarketListing[] {
  const rng = seededRng(seed ^ Math.imul(played + 17, 2654435761))
  const chosen = new Set<string>()
  const listings: MarketListing[] = []

  const pickOne = (source: readonly { id: string }[]) => {
    const candidates = source.filter(item => !chosen.has(item.id))
    if (!candidates.length) return null
    const picked = candidates[Math.floor(rng() * candidates.length)]!
    chosen.add(picked.id)
    return picked.id
  }

  const slots: (() => string | null)[] = [
    // Wildcard top slot: 6% ultra-rare Dark Matter dream listing, 34% S, 60% SSR
    () => {
      const r = rng()
      if (r < 0.06) return pickOne(darkMatters)
      if (r < 0.40) return pickOne(byGrade.S)
      return pickOne(byGrade.SSR)
    },
    () => pickOne(byGrade.S),
    () => pickOne(byGrade.S),
    () => pickOne(byGrade.SSR),
    () => pickOne(byGrade.SSR),
    () => pickOne(byGrade.SR),
    () => pickOne(byGrade.SR),
    () => pickOne(byGrade.R),
    () => pickOne(byGrade.R),
  ]

  slots.forEach((picker, idx) => {
    const cardId = picker()
    if (!cardId) return
    const basePrice = marketBasePrice(cardId)
    const isDm = Boolean(darkMatter(cardId))
    const mult = isDm ? 0.92 + rng() * 0.16 : 0.8 + rng() * 0.4
    const raw = Math.round((basePrice * mult) / 10) * 10
    const price = isDm ? Math.min(28000, Math.max(22000, raw)) : Math.max(80, raw)
    listings.push({
      listingId: `mkt-${seed}-${played}-${idx}`,
      cardId,
      basePrice,
      price,
      trend: classifyTrend(price / basePrice),
    })
  })

  return listings
}

export function ensureMarket(c: Club): MarketState {
  if (c.market && Array.isArray(c.market.listings) && c.market.listings.length > 0) {
    return {
      ...c.market,
      consignments: Array.isArray(c.market.consignments) ? c.market.consignments : [],
    }
  }
  const played = c.played ?? 0
  const seed = ((c.revision + 1) * 7919 + played * 131 + 20261227) >>> 0
  return {
    seed,
    refreshedAtPlayed: played,
    listings: generateMarketListings(seed, played),
    consignments: [],
  }
}

export function canBuyShopPack(c: Club, pack: Pack): string {
  if (c.result) return '请先完成当前开包结算'
  const price = SHOP_PRICE_BY_PACK[pack]
  if (!price) return '该卡包暂不在商店出售'
  if ((c.coins ?? 0) < price) return '电竞币不足（需 ' + price + ' VC）'
  return ''
}

export function buyShopPack(c: Club, pack: Pack): Club {
  if (canBuyShopPack(c, pack)) return c
  const price = SHOP_PRICE_BY_PACK[pack]!
  return {
    ...c,
    coins: (c.coins ?? 0) - price,
    stock: {
      ...c.stock,
      [pack]: (c.stock[pack] || 0) + 1,
    },
  }
}

export function canQuickSell(c: Club, cardId: string, qty = 1): string {
  if (c.result) return '请先完成当前开包结算'
  if (!Number.isInteger(qty) || qty < 1) return '回收数量无效'
  const card = cards[cardId]
  if (!card) return '仅支持回收基础 96 卡多余副本'
  if (spareCopies(c, cardId) < qty) return cardId + ' 受末张/锁定/首发/试阵备份/杯赛/战役/寄售保护或多余副本不足'
  return ''
}

export function quickSellCard(c: Club, cardId: string, qty = 1): Club {
  if (canQuickSell(c, cardId, qty)) return c
  const card = cards[cardId]!
  const gain = QUICK_SELL_VALUE[card.grade] * qty
  return {
    ...c,
    coins: (c.coins ?? 0) + gain,
    owned: {
      ...c.owned,
      [cardId]: c.owned[cardId]! - qty,
    },
  }
}

export function canRefreshMarket(c: Club): string {
  if (c.result) return '请先完成当前开包结算'
  if ((c.coins ?? 0) < MARKET_REFRESH_COST) return '电竞币不足（手动刷新需 ' + MARKET_REFRESH_COST + ' VC）'
  return ''
}

export function refreshMarket(c: Club, nextSeed?: number): Club {
  if (canRefreshMarket(c)) return c
  const prev = ensureMarket(c)
  const played = c.played ?? 0
  const seed = (nextSeed ?? (Math.imul(prev.seed, 1664525) + 1013904223)) >>> 0
  return {
    ...c,
    coins: (c.coins ?? 0) - MARKET_REFRESH_COST,
    market: {
      ...prev,
      seed,
      refreshedAtPlayed: played,
      listings: generateMarketListings(seed, played),
    },
  }
}

export function canBuyMarketListing(c: Club, listingId: string): string {
  if (c.result) return '请先完成当前开包结算'
  const market = ensureMarket(c)
  const item = market.listings.find(x => x.listingId === listingId)
  if (!item) return '挂单不存在或已下架'
  if (item.sold) return '该挂单已成交'
  const sbcReason = sbcTargetBlockedReason(c, item.cardId)
  if (sbcReason) return sbcReason
  if (darkMatter(item.cardId) && hasDarkMatter(c, item.cardId)) {
    return '已收藏该暗物质黑卡，无需重复购买'
  }
  if ((c.coins ?? 0) < item.price) return '电竞币不足（需 ' + item.price + ' VC）'
  return ''
}

export function buyMarketListing(c: Club, listingId: string): Club {
  if (canBuyMarketListing(c, listingId)) return c
  const market = ensureMarket(c)
  const item = market.listings.find(x => x.listingId === listingId)!
  const nextListings = market.listings.map(x => (x.listingId === listingId ? { ...x, sold: true } : x))
  if (darkMatter(item.cardId)) {
    return {
      ...c,
      coins: (c.coins ?? 0) - item.price,
      darkOwned: [...ownedDarkMatters(c), item.cardId],
      market: { ...market, listings: nextListings },
    }
  }
  return {
    ...c,
    coins: (c.coins ?? 0) - item.price,
    owned: {
      ...c.owned,
      [item.cardId]: (c.owned[item.cardId] || 0) + 1,
    },
    market: { ...market, listings: nextListings },
  }
}

export function canListConsignment(c: Club, cardId: string): string {
  if (c.result) return '请先完成当前开包结算'
  const market = ensureMarket(c)
  if (market.consignments.length >= MAX_CONSIGNMENTS) {
    return '最多同时挂牌寄售 ' + MAX_CONSIGNMENTS + ' 张卡牌'
  }
  const card = cards[cardId]
  if (!card) return '仅支持寄售基础 96 卡多余副本'
  if (spareCopies(c, cardId) < 1) {
    return cardId + ' 受末张/锁定/首发/试阵备份/杯赛/战役/寄售保护或无多余副本'
  }
  return ''
}

export function listConsignment(c: Club, cardId: string, random = Math.random): Club {
  if (canListConsignment(c, cardId)) return c
  const market = ensureMarket(c)
  const card = cards[cardId]!
  const quickSellPrice = QUICK_SELL_VALUE[card.grade]
  const premium = 1.18 + random() * 0.17
  const askPrice = Math.round((quickSellPrice * premium) / 5) * 5
  const settleMatches: 1 | 2 = random() < 0.5 ? 1 : 2
  const item: ConsignmentItem = {
    id: `csg-${c.revision}-${market.consignments.length}-${Math.floor(random() * 1e6)}`,
    cardId,
    quickSellPrice,
    askPrice,
    listedAtPlayed: c.played ?? 0,
    settleMatches,
  }
  return {
    ...c,
    market: {
      ...market,
      consignments: [...market.consignments, item],
    },
  }
}

export function cancelConsignment(c: Club, consignmentId: string): Club {
  if (c.result || !c.market) return c
  const exists = c.market.consignments.some(x => x.id === consignmentId)
  if (!exists) return c
  return {
    ...c,
    market: {
      ...c.market,
      consignments: c.market.consignments.filter(x => x.id !== consignmentId),
    },
  }
}

/**
 * Called right after any real Cup or Campaign match settles.
 * 1) Auto-settles mature consignments (1–2 matches after listing) at 118%–135% quick-sell premium.
 * 2) Auto-refreshes market listings every 2 completed matches.
 */
export function settleMarketAfterMatch(c: Club): Club {
  const prev = ensureMarket(c)
  const played = c.played ?? 0
  let coins = c.coins ?? 0
  const owned = { ...c.owned }
  const remaining: ConsignmentItem[] = []
  const newlySold: MarketSoldEntry[] = []

  for (const item of prev.consignments) {
    if (played - item.listedAtPlayed >= item.settleMatches) {
      // Final safety check: never consume the last collection copy
      if ((owned[item.cardId] || 0) >= 2) {
        owned[item.cardId] = owned[item.cardId]! - 1
        coins += item.askPrice
        newlySold.push({ cardId: item.cardId, price: item.askPrice, atPlayed: played })
      }
      // If somehow < 2 copies remain, cancel silently without losing the card
    } else {
      remaining.push(item)
    }
  }

  let nextSeed = prev.seed
  let refreshedAtPlayed = prev.refreshedAtPlayed
  let listings = prev.listings
  if (played - prev.refreshedAtPlayed >= MARKET_AUTO_REFRESH_MATCHES) {
    nextSeed = (Math.imul(prev.seed, 1664525) + 1013904223 + played) >>> 0
    refreshedAtPlayed = played
    listings = generateMarketListings(nextSeed, played)
  }

  const lastSoldLog = newlySold.length
    ? [...(prev.lastSoldLog ?? []), ...newlySold].slice(-8)
    : prev.lastSoldLog

  return {
    ...c,
    coins,
    owned,
    market: {
      seed: nextSeed,
      refreshedAtPlayed,
      listings,
      consignments: remaining,
      ...(lastSoldLog ? { lastSoldLog } : {}),
    },
  }
}

export function sellableSpares(c: Club): { card: Card; spares: number; quickPrice: number }[] {
  return pool
    .map(card => ({
      card,
      spares: spareCopies(c, card.id),
      quickPrice: QUICK_SELL_VALUE[card.grade],
    }))
    .filter(row => row.spares > 0)
    .sort((a, b) => b.quickPrice - a.quickPrice || b.card.ovr - a.card.ovr)
}
