import { randomBytes, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type { IncomingMessage, ServerResponse } from 'node:http'
import {
  AUCTION_EXPIRE_MS,
  AUCTION_MAX_LISTINGS_PER_SELLER,
  AUCTION_TAX_RATE,
  auctionNetProceeds,
  priceRange,
} from '../../src/ultimate/marketPrice.ts'

export interface StoredListing {
  id: string
  cardId: string
  price: number
  sellerId: string
  sellerName: string
  sellerToken: string
  createdAt: number
  expiresAt: number
  status: 'active' | 'sold' | 'cancelled' | 'expired'
  buyerId?: string
  soldAt?: number
}

export interface StoredPendingClaim {
  listingId: string
  cardId: string
  sellerId: string
  sellerToken: string
  grossPrice: number
  netCoins: number
  buyerId: string
  soldAt: number
}

interface PersistedState {
  version: 1
  listings: StoredListing[]
  pendingClaims: StoredPendingClaim[]
}

export class AuctionError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly extra?: Record<string, unknown>,
  ) {
    super(message)
  }
}

export interface AuctionOptions {
  dataFile?: string
  now?: () => number
  expireMs?: number
}

const VALID_ID = /^[a-zA-Z0-9_-]{4,64}$/

export class AuctionHouse {
  private listings: StoredListing[] = []
  private pendingClaims: StoredPendingClaim[] = []
  private readonly dataFile?: string
  private readonly now: () => number
  private readonly expireMs: number
  private readonly buyingLocks = new Set<string>()
  private readonly rateBuckets = new Map<string, { start: number; count: number }>()

  constructor(options: AuctionOptions = {}) {
    this.dataFile = options.dataFile
    this.now = options.now ?? (() => Date.now())
    this.expireMs = options.expireMs ?? AUCTION_EXPIRE_MS
    this.load()
  }

  private load() {
    if (!this.dataFile || !existsSync(this.dataFile)) return
    try {
      const parsed = JSON.parse(readFileSync(this.dataFile, 'utf8')) as Partial<PersistedState>
      if (Array.isArray(parsed.listings)) this.listings = parsed.listings
      if (Array.isArray(parsed.pendingClaims)) this.pendingClaims = parsed.pendingClaims
      this.sweepExpired()
    } catch {
      // Corrupted file should not crash relay startup; keep clean empty state
      this.listings = []
      this.pendingClaims = []
    }
  }

  private save() {
    if (!this.dataFile) return
    const dir = dirname(this.dataFile)
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
    const tmp = `${this.dataFile}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`
    const payload: PersistedState = {
      version: 1,
      listings: this.listings,
      pendingClaims: this.pendingClaims,
    }
    writeFileSync(tmp, JSON.stringify(payload), 'utf8')
    renameSync(tmp, this.dataFile)
  }

  sweepExpired(): boolean {
    const t = this.now()
    let changed = false
    for (const item of this.listings) {
      if (item.status === 'active' && item.expiresAt <= t) {
        item.status = 'expired'
        changed = true
      }
    }
    // Prune ancient cancelled/sold records (> 14 days) that no longer have pending claims
    const cutoff = t - 14 * 24 * 60 * 60 * 1000
    const before = this.listings.length
    const claimSet = new Set(this.pendingClaims.map(c => c.listingId))
    this.listings = this.listings.filter(item => {
      if (item.status === 'active' || item.status === 'expired') return true
      if (claimSet.has(item.id)) return true
      return (item.soldAt ?? item.createdAt) >= cutoff
    })
    if (this.listings.length !== before) changed = true
    if (changed) this.save()
    return changed
  }

  checkRateLimit(key: string, maxPerMinute = 120): boolean {
    const t = this.now()
    const bucket = this.rateBuckets.get(key) || { start: t, count: 0 }
    if (t - bucket.start > 60_000) {
      bucket.start = t
      bucket.count = 0
    }
    bucket.count += 1
    this.rateBuckets.set(key, bucket)
    return bucket.count <= maxPerMinute
  }

  getListings(sellerId?: string) {
    this.sweepExpired()
    const cleanSeller = typeof sellerId === 'string' && VALID_ID.test(sellerId) ? sellerId : ''
    const active = this.listings
      .filter(item => item.status === 'active')
      .sort((a, b) => b.createdAt - a.createdAt)
      .map(item => ({
        id: item.id,
        cardId: item.cardId,
        price: item.price,
        sellerName: item.sellerName,
        isMine: Boolean(cleanSeller && item.sellerId === cleanSeller),
        createdAt: item.createdAt,
        expiresAt: item.expiresAt,
      }))
    const pendingClaims = cleanSeller
      ? this.pendingClaims
          .filter(c => c.sellerId === cleanSeller)
          .map(c => ({
            listingId: c.listingId,
            cardId: c.cardId,
            grossPrice: c.grossPrice,
            netCoins: c.netCoins,
            soldAt: c.soldAt,
          }))
      : []
    const expiredListings = cleanSeller
      ? this.listings
          .filter(item => item.status === 'expired' && item.sellerId === cleanSeller)
          .map(item => ({
            id: item.id,
            cardId: item.cardId,
            price: item.price,
            expiresAt: item.expiresAt,
          }))
      : []
    return {
      ok: true,
      serverTime: this.now(),
      taxRate: AUCTION_TAX_RATE,
      maxListingsPerSeller: AUCTION_MAX_LISTINGS_PER_SELLER,
      activeCount: active.length,
      listings: active,
      pendingClaims,
      expiredListings,
    }
  }

  list(input: { sellerId?: unknown; sellerName?: unknown; cardId?: unknown; price?: unknown }) {
    this.sweepExpired()
    const sellerId = typeof input.sellerId === 'string' ? input.sellerId.trim() : ''
    if (!VALID_ID.test(sellerId)) throw new AuctionError(400, 'invalid_seller', '卖家标识无效')
    const rawName = typeof input.sellerName === 'string' ? input.sellerName.trim() : ''
    const sellerName = (rawName || '传奇经理-' + sellerId.slice(-4)).slice(0, 24)
    const cardId = typeof input.cardId === 'string' ? input.cardId.trim() : ''
    const range = priceRange(cardId)
    if (!range) throw new AuctionError(400, 'invalid_card', '仅支持挂牌合法的 96 张基础选手卡')
    const price = typeof input.price === 'number' ? input.price : Number(input.price)
    if (!Number.isInteger(price) || price < range.minPrice || price > range.maxPrice) {
      throw new AuctionError(
        400,
        'price_out_of_range',
        `挂牌价须在价格走廊 ${range.minPrice}–${range.maxPrice} VC 之间`,
        { minPrice: range.minPrice, maxPrice: range.maxPrice },
      )
    }
    const mineActive = this.listings.filter(item => item.status === 'active' && item.sellerId === sellerId).length
    if (mineActive >= AUCTION_MAX_LISTINGS_PER_SELLER) {
      throw new AuctionError(
        400,
        'max_listings_reached',
        `每人最多同时挂牌 ${AUCTION_MAX_LISTINGS_PER_SELLER} 张卡牌`,
      )
    }

    const t = this.now()
    const listingId = 'ah-' + randomUUID().slice(0, 12)
    const sellerToken = randomBytes(24).toString('hex')
    const item: StoredListing = {
      id: listingId,
      cardId,
      price,
      sellerId,
      sellerName,
      sellerToken,
      createdAt: t,
      expiresAt: t + this.expireMs,
      status: 'active',
    }
    this.listings.push(item)
    this.save()
    return {
      ok: true,
      listingId,
      sellerToken,
      minPrice: range.minPrice,
      maxPrice: range.maxPrice,
      netProceeds: auctionNetProceeds(price),
      listing: {
        id: item.id,
        cardId: item.cardId,
        price: item.price,
        sellerName: item.sellerName,
        isMine: true,
        createdAt: item.createdAt,
        expiresAt: item.expiresAt,
      },
    }
  }

  buy(input: { buyerId?: unknown; listingId?: unknown }) {
    this.sweepExpired()
    const buyerId = typeof input.buyerId === 'string' ? input.buyerId.trim() : ''
    const listingId = typeof input.listingId === 'string' ? input.listingId.trim() : ''
    if (!VALID_ID.test(buyerId)) throw new AuctionError(400, 'invalid_buyer', '买家标识无效')
    if (!listingId) throw new AuctionError(400, 'invalid_listing', '挂单编号无效')
    if (this.buyingLocks.has(listingId)) {
      throw new AuctionError(409, 'buy_in_progress', '该挂单正在结算中，请稍候')
    }
    this.buyingLocks.add(listingId)
    try {
      const item = this.listings.find(x => x.id === listingId)
      if (!item) throw new AuctionError(404, 'not_found', '挂单不存在')
      if (item.status === 'expired') throw new AuctionError(409, 'expired', '该挂单已过期下架')
      if (item.status !== 'active') {
        throw new AuctionError(409, 'already_sold', '手慢一步！该挂单已被其他玩家拍走或已撤单')
      }
      if (item.sellerId === buyerId) {
        throw new AuctionError(400, 'self_buy_forbidden', '禁止自买自卖自己挂牌的卡牌')
      }
      const t = this.now()
      const netCoins = auctionNetProceeds(item.price)
      item.status = 'sold'
      item.buyerId = buyerId
      item.soldAt = t
      this.pendingClaims.push({
        listingId: item.id,
        cardId: item.cardId,
        sellerId: item.sellerId,
        sellerToken: item.sellerToken,
        grossPrice: item.price,
        netCoins,
        buyerId,
        soldAt: t,
      })
      this.save()
      return {
        ok: true,
        listingId: item.id,
        cardId: item.cardId,
        price: item.price,
        netCoins,
        sellerName: item.sellerName,
      }
    } finally {
      this.buyingLocks.delete(listingId)
    }
  }

  cancel(input: { sellerId?: unknown; sellerToken?: unknown; listingId?: unknown }) {
    this.sweepExpired()
    const sellerId = typeof input.sellerId === 'string' ? input.sellerId.trim() : ''
    const sellerToken = typeof input.sellerToken === 'string' ? input.sellerToken.trim() : ''
    const listingId = typeof input.listingId === 'string' ? input.listingId.trim() : ''
    if (!VALID_ID.test(sellerId) || !sellerToken || !listingId) {
      throw new AuctionError(400, 'invalid_params', '撤单参数不完整')
    }
    const item = this.listings.find(x => x.id === listingId)
    if (!item) throw new AuctionError(404, 'not_found', '挂单不存在')
    if (item.sellerId !== sellerId || item.sellerToken !== sellerToken) {
      throw new AuctionError(403, 'invalid_token', '卖家凭证校验失败，无权撤单')
    }
    if (item.status === 'sold') {
      throw new AuctionError(409, 'already_sold', '该卡牌已成交，请前往领取成交电竞币（扣 10% 交易税）')
    }
    if (item.status === 'cancelled') {
      throw new AuctionError(409, 'already_cancelled', '该挂单已撤销，请勿重复操作')
    }
    // Both 'active' and 'expired' can be cleanly cancelled/reclaimed to return the card
    item.status = 'cancelled'
    this.save()
    return {
      ok: true,
      listingId: item.id,
      cardId: item.cardId,
    }
  }

  claim(input: {
    sellerId?: unknown
    sellerToken?: unknown
    listingId?: unknown
    claims?: unknown
  }) {
    this.sweepExpired()
    const sellerId = typeof input.sellerId === 'string' ? input.sellerId.trim() : ''
    if (!VALID_ID.test(sellerId)) throw new AuctionError(400, 'invalid_seller', '卖家标识无效')

    const requests: { listingId: string; sellerToken: string }[] = []
    if (Array.isArray(input.claims)) {
      for (const row of input.claims) {
        if (row && typeof row === 'object') {
          const r = row as Record<string, unknown>
          if (typeof r.listingId === 'string' && typeof r.sellerToken === 'string') {
            requests.push({ listingId: r.listingId.trim(), sellerToken: r.sellerToken.trim() })
          }
        }
      }
    } else if (typeof input.listingId === 'string' && typeof input.sellerToken === 'string') {
      requests.push({ listingId: input.listingId.trim(), sellerToken: input.sellerToken.trim() })
    }

    if (!requests.length) {
      throw new AuctionError(400, 'invalid_claim', '请提供有效的领款挂单编号与凭证')
    }

    let claimedCoins = 0
    const claimedIds: string[] = []
    const claimedSet = new Set<string>()
    for (const req of requests) {
      if (claimedSet.has(req.listingId)) continue
      const idx = this.pendingClaims.findIndex(c => c.listingId === req.listingId)
      if (idx === -1) continue
      const claim = this.pendingClaims[idx]!
      if (claim.sellerId !== sellerId || claim.sellerToken !== req.sellerToken) {
        throw new AuctionError(403, 'invalid_token', '领款凭证校验失败')
      }
      claimedCoins += claim.netCoins
      claimedIds.push(claim.listingId)
      claimedSet.add(claim.listingId)
    }

    if (claimedIds.length > 0) {
      this.pendingClaims = this.pendingClaims.filter(c => !claimedSet.has(c.listingId))
      this.save()
    }

    return {
      ok: true,
      claimedCoins,
      claimedIds,
      alreadyClaimed: claimedIds.length === 0,
      remainingClaims: this.pendingClaims.filter(c => c.sellerId === sellerId).length,
    }
  }
}

const MAX_BODY_BYTES = 16 * 1024

function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let total = 0
    req.on('data', (chunk: Buffer) => {
      total += chunk.length
      if (total > MAX_BODY_BYTES) {
        reject(new AuctionError(413, 'payload_too_large', '请求体过大'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8').trim()
        const parsed = text ? JSON.parse(text) : {}
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          reject(new AuctionError(400, 'invalid_json', 'JSON 格式无效'))
          return
        }
        resolve(parsed as Record<string, unknown>)
      } catch {
        reject(new AuctionError(400, 'invalid_json', 'JSON 解析失败'))
      }
    })
    req.on('error', () => reject(new AuctionError(400, 'read_error', '请求读取失败')))
  })
}

export async function handleMarketHttp(
  req: IncomingMessage,
  res: ServerResponse,
  auction: AuctionHouse,
  allowedOrigins: Set<string>,
): Promise<boolean> {
  const rawUrl = req.url || ''
  if (!rawUrl.startsWith('/api/market/')) return false

  const origin = typeof req.headers.origin === 'string' ? req.headers.origin : ''
  if (origin && !allowedOrigins.has(origin)) {
    res.writeHead(403, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ ok: false, error: 'forbidden_origin', message: '来源未授权' }))
    return true
  }

  const corsHeaders: Record<string, string> = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...(origin
      ? {
          'Access-Control-Allow-Origin': origin,
          'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type',
          Vary: 'Origin',
        }
      : {}),
  }

  if (req.method === 'OPTIONS') {
    res.writeHead(204, corsHeaders)
    res.end()
    return true
  }

  const ip = req.socket.remoteAddress ?? 'unknown'
  const url = new URL(rawUrl, 'http://127.0.0.1')
  const sendJson = (status: number, data: unknown) => {
    res.writeHead(status, corsHeaders)
    res.end(JSON.stringify(data))
  }

  try {
    if (req.method === 'GET' && url.pathname === '/api/market/listings') {
      const sellerId = url.searchParams.get('sellerId') || undefined
      if (!auction.checkRateLimit(`get:${ip}:${sellerId || 'anon'}`, 180)) {
        throw new AuctionError(429, 'rate_limited', '请求过于频繁，请稍后再试')
      }
      sendJson(200, auction.getListings(sellerId))
      return true
    }

    if (req.method === 'POST') {
      const body = await readJsonBody(req)
      const actor = String(body.sellerId || body.buyerId || 'anon')
      if (!auction.checkRateLimit(`post:${ip}:${actor}`, 90)) {
        throw new AuctionError(429, 'rate_limited', '操作过于频繁，请稍后再试')
      }
      if (url.pathname === '/api/market/list') {
        sendJson(200, auction.list(body))
        return true
      }
      if (url.pathname === '/api/market/buy') {
        sendJson(200, auction.buy(body))
        return true
      }
      if (url.pathname === '/api/market/cancel') {
        sendJson(200, auction.cancel(body))
        return true
      }
      if (url.pathname === '/api/market/claim') {
        sendJson(200, auction.claim(body))
        return true
      }
    }

    sendJson(404, { ok: false, error: 'not_found', message: '接口不存在' })
    return true
  } catch (err) {
    if (err instanceof AuctionError) {
      sendJson(err.status, {
        ok: false,
        error: err.code,
        message: err.message,
        ...(err.extra ?? {}),
      })
      return true
    }
    sendJson(500, { ok: false, error: 'internal_error', message: '拍卖行服务暂时不可用' })
    return true
  }
}
