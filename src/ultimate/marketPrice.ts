import { darkMatter } from './development'
import { cards } from './pool'

export const AUCTION_TAX_RATE = 0.1
export const AUCTION_MAX_LISTINGS_PER_SELLER = 5
export const AUCTION_EXPIRE_MS = 48 * 60 * 60 * 1000

export function marketBasePrice(cardId: string): number {
  const dm = darkMatter(cardId)
  if (dm) return dm.ovr >= 99 ? 220000 : 195000
  const card = cards[cardId]
  if (!card) return 0
  if (card.grade === 'R') return 140 + Math.max(0, card.ovr - 74) * 16
  if (card.grade === 'SR') return 420 + Math.max(0, card.ovr - 80) * 36
  if (card.grade === 'SSR') return 1500 + Math.max(0, card.ovr - 88) * 110
  return 4800 + Math.max(0, card.ovr - 90) * 500
}

export interface PriceCorridor {
  basePrice: number
  minPrice: number
  maxPrice: number
}

/**
 * Shared strict price corridor for live player auction house.
 * Only legal base 96 cards (present in `cards`) are listable by players.
 * Enforces anti-dumping floor (above Quick Sell) and anti-laundering ceiling.
 */
export function priceRange(cardId: string): PriceCorridor | null {
  if (!Object.prototype.hasOwnProperty.call(cards, cardId)) return null
  const basePrice = marketBasePrice(cardId)
  if (!basePrice) return null
  const minPrice = Math.max(80, Math.round((basePrice * 0.65) / 10) * 10)
  const maxPrice = Math.max(minPrice + 40, Math.round((basePrice * 1.8) / 10) * 10)
  return { basePrice, minPrice, maxPrice }
}

export function auctionNetProceeds(grossPrice: number): number {
  if (!Number.isFinite(grossPrice) || grossPrice <= 0) return 0
  return Math.floor(grossPrice * (1 - AUCTION_TAX_RATE))
}
