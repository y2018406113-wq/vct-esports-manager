export interface LiveAuctionListing {
  id: string
  cardId: string
  price: number
  sellerName: string
  isMine: boolean
  createdAt: number
  expiresAt: number
}

export interface LivePendingClaim {
  listingId: string
  cardId: string
  grossPrice: number
  netCoins: number
  soldAt: number
}

export interface LiveExpiredListing {
  id: string
  cardId: string
  price: number
  expiresAt: number
}

export interface LiveMarketSnapshot {
  ok: boolean
  serverTime: number
  taxRate: number
  maxListingsPerSeller: number
  activeCount: number
  listings: LiveAuctionListing[]
  pendingClaims: LivePendingClaim[]
  expiredListings: LiveExpiredListing[]
}

export interface StoredSellerToken {
  token: string
  cardId: string
  price: number
}

const SELLER_ID_KEY = 'vct_ut_market_seller_id'
const SELLER_NAME_KEY = 'vct_ut_market_seller_name'
const TOKENS_KEY = 'vct_ut_market_tokens'

export function marketApiBase(
  loc: Pick<Location, 'hostname' | 'port' | 'protocol'> | undefined =
    typeof location !== 'undefined' ? location : undefined,
): string | null {
  if (!loc) return null
  const host = (loc.hostname || '').toLowerCase()
  if (!host) return null
  if (host.endsWith('.tcloudbaseapp.com') || host.endsWith('.github.io')) return null
  if (host === '127.0.0.1' || host === 'localhost') {
    // The local static preview builds have no auction service.
    if (loc.port === '4312' || loc.port === '4313' || loc.port === '4314') return null
    if (loc.port === '4308' || loc.port === '4309') return 'http://' + host + ':8808'
    if (loc.port === '4306' || loc.port === '4307') return 'http://' + host + ':8806'
    if (loc.port === '4304' || loc.port === '4305') return `http://${host}:8804`
    if (loc.port === '4303') return `http://${host}:8803`
    if (loc.port === '4302') return `http://${host}:8802`
    if (loc.port === '4301') return `http://${host}:8801`
    if (loc.port === '4300') return `http://${host}:8800`
    if (loc.port === '4299') return `http://${host}:8799`
    if (loc.port === '5173') return `http://${host}:8787`
    return ''
  }
  return host === 'djmgr.cn' || host === 'www.djmgr.cn' ? '' : null
}

export function getOrCreateSellerId(
  store: Storage | undefined = typeof localStorage !== 'undefined' ? localStorage : undefined,
): string {
  if (!store) return 'mgr_ephemeral01'
  try {
    const existing = store.getItem(SELLER_ID_KEY)
    if (existing && /^[a-zA-Z0-9_-]{4,64}$/.test(existing)) return existing
    const rand =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
        : Math.random().toString(36).slice(2) + Date.now().toString(36)
    const created = 'mgr_' + rand.slice(0, 16)
    store.setItem(SELLER_ID_KEY, created)
    return created
  } catch {
    return 'mgr_ephemeral01'
  }
}

export function getSellerName(
  sellerId: string,
  store: Storage | undefined = typeof localStorage !== 'undefined' ? localStorage : undefined,
): string {
  if (!store) return '传奇经理-' + sellerId.slice(-4).toUpperCase()
  try {
    const saved = (store.getItem(SELLER_NAME_KEY) || '').trim()
    if (saved) return saved.slice(0, 24)
  } catch {
    // ignore storage errors
  }
  return '传奇经理-' + sellerId.slice(-4).toUpperCase()
}

export function saveSellerName(
  name: string,
  store: Storage | undefined = typeof localStorage !== 'undefined' ? localStorage : undefined,
): string {
  const clean = name.trim().slice(0, 24)
  if (!store) return clean
  try {
    if (clean) store.setItem(SELLER_NAME_KEY, clean)
    else store.removeItem(SELLER_NAME_KEY)
  } catch {
    // ignore storage errors
  }
  return clean
}

export function readSellerTokens(
  store: Storage | undefined = typeof localStorage !== 'undefined' ? localStorage : undefined,
): Record<string, StoredSellerToken> {
  if (!store) return {}
  try {
    const parsed = JSON.parse(store.getItem(TOKENS_KEY) || '{}')
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

export function saveSellerToken(
  listingId: string,
  entry: StoredSellerToken,
  store: Storage | undefined = typeof localStorage !== 'undefined' ? localStorage : undefined,
) {
  if (!store) return
  try {
    const map = readSellerTokens(store)
    map[listingId] = entry
    store.setItem(TOKENS_KEY, JSON.stringify(map))
  } catch {
    // ignore
  }
}

export function removeSellerTokens(
  listingIds: string[],
  store: Storage | undefined = typeof localStorage !== 'undefined' ? localStorage : undefined,
) {
  if (!listingIds.length || !store) return
  try {
    const map = readSellerTokens(store)
    for (const id of listingIds) delete map[id]
    store.setItem(TOKENS_KEY, JSON.stringify(map))
  } catch {
    // ignore
  }
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<{ ok: boolean; status: number; data: T & { error?: string; message?: string } }> {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null
  const timer = controller ? window.setTimeout(() => controller.abort(), 5000) : 0
  try {
    const res = await fetch(url, {
      ...init,
      headers: {
        ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
        ...(init?.headers ?? {}),
      },
      signal: controller?.signal,
    })
    const text = await res.text()
    const parsed = text ? JSON.parse(text) : {}
    return { ok: res.ok && parsed?.ok !== false, status: res.status, data: parsed }
  } finally {
    if (timer) window.clearTimeout(timer)
  }
}

export async function fetchLiveListings(
  base: string,
  sellerId: string,
): Promise<LiveMarketSnapshot | null> {
  try {
    const res = await requestJson<LiveMarketSnapshot>(
      `${base}/api/market/listings?sellerId=${encodeURIComponent(sellerId)}`,
    )
    if (!res.ok || !Array.isArray(res.data?.listings) || !Array.isArray(res.data.pendingClaims) || !Array.isArray(res.data.expiredListings)) return null
    return res.data
  } catch {
    return null
  }
}

export async function postLiveList(
  base: string,
  payload: { sellerId: string; sellerName: string; cardId: string; price: number },
) {
  return requestJson<{
    ok: boolean
    listingId: string
    sellerToken: string
    minPrice: number
    maxPrice: number
    netProceeds: number
    listing: LiveAuctionListing
  }>(`${base}/api/market/list`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export async function postLiveBuy(base: string, payload: { buyerId: string; listingId: string }) {
  return requestJson<{
    ok: boolean
    listingId: string
    cardId: string
    price: number
    netCoins: number
    sellerName: string
  }>(`${base}/api/market/buy`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export async function postLiveCancel(
  base: string,
  payload: { sellerId: string; sellerToken: string; listingId: string },
) {
  return requestJson<{ ok: boolean; listingId: string; cardId: string }>(`${base}/api/market/cancel`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export async function postLiveClaim(
  base: string,
  payload: { sellerId: string; claims: { listingId: string; sellerToken: string }[] },
) {
  return requestJson<{
    ok: boolean
    claimedCoins: number
    claimedIds: string[]
    alreadyClaimed?: boolean
    remainingClaims: number
  }>(`${base}/api/market/claim`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}
