import { describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { renderToStaticMarkup } from 'react-dom/server'
import { AuctionError, AuctionHouse, handleMarketHttp } from '../../server/duel-relay/auction'
import { EventEmitter } from 'node:events'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { buildUltimateTeamMatchPayload, initial, openPack, place, placeIssue, read, strongestSquad, type Club } from './club'
import { abandonCampaign, CAMPAIGN_BY_ID, campaignLineupIssue, enterCampaign, settleCampaign } from './campaign'
import { abandonCup, enter, fixture, settle } from './cup'
import { darkMatter, edition, pinnacle, prismatic } from './development'
import { lineupIssue as duelLineupIssue } from './duel/model'
import {
  ACTIVE_MAP_POOL,
  applyMapMasteryFromMatch,
  canTrainMap,
  clubMapMastery,
  MAP_MASTERY_CAP,
  MAP_MASTERY_DEFAULT,
  MAP_TRAIN_COST,
  trainMap,
} from './mapMastery'
import {
  AUCTION_MAX_LISTINGS_PER_SELLER,
  auctionNetProceeds,
  buyShopPack,
  canSellPack,
  PACK_SELL_VALUE,
  priceRange,
  sellPack,
  SHOP_PACKS,
  SHOP_PRICE_BY_PACK,
} from './market'
import { marketApiBase } from './marketApi'
import { cards, darkMatterIds, draw, packPreview, packs, peakIds, type Pack } from './pool'
import { buildSide } from './roster'
import { RulesGuide } from './RulesGuide'
import { DuelRoom } from './duel/authority'
import { BETA_SCHEMA, ECONOMY_VERSION, POOL_VERSION } from './version'

function makeRng(seed = 20261227) {
  let s = seed >>> 0
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s / 4294967296
  }
}

function makeClubWithSquad(): Club {
  let c = initial()
  const ids = ['Life', 'FengF', 'Lysoar', 'Biank', 'whzy']
  c = {
    ...c,
    coins: 5000,
    owned: Object.fromEntries(ids.map(id => [id, 3])),
  }
  ids.forEach((id, i) => {
    c = place(c, i, id)
  })
  return c
}

describe('V5.5 Final — Live Player Auction House (server + persistence + rules)', () => {
  it('enforces price corridor, 10% tax, 5-listing cap, anti-self-buy, atomic double-buy lock, token checks, idempotent claim, expiry and atomic restart recovery', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ut-ah-test-'))
    const dataFile = join(dir, '.market-state.json')
    let fakeNow = 1_700_000_000_000
    try {
      const ah = new AuctionHouse({ dataFile, now: () => fakeNow })
      const targetCard = '24首尔Smoggy'
      const range = priceRange(targetCard)!
      expect(range).not.toBeNull()
      expect(range.minPrice).toBeGreaterThanOrEqual(80)
      expect(range.maxPrice).toBeGreaterThan(range.minPrice)

      // 1. Price corridor & card validation
      expect(() => ah.list({ sellerId: 'seller_A', sellerName: 'ClubA', cardId: targetCard, price: 1 })).toThrow(AuctionError)
      expect(() => ah.list({ sellerId: 'seller_A', sellerName: 'ClubA', cardId: targetCard, price: 999999 })).toThrow(AuctionError)
      expect(() => ah.list({ sellerId: 'seller_A', sellerName: 'ClubA', cardId: 'INVALID_CARD', price: 500 })).toThrow(AuctionError)
      expect(() => ah.list({ sellerId: 'seller_A', sellerName: 'ClubA', cardId: darkMatterIds[0], price: 25000 })).toThrow(AuctionError)
      expect(() => ah.list({ sellerId: 'seller_A', sellerName: 'ClubA', cardId: peakIds[0], price: 10000 })).toThrow(AuctionError)

      // 2. Legal listing & 10% tax
      const price = range.minPrice + 15 // odd number to verify Math.floor
      expect(auctionNetProceeds(price)).toBe(Math.floor(price * 0.9))
      const created = ah.list({ sellerId: 'seller_A', sellerName: 'ClubA', cardId: targetCard, price })
      expect(created.ok).toBe(true)
      expect(created.netProceeds).toBe(Math.floor(price * 0.9))

      // 3. Max 5 listings per seller
      const extraIds: { listingId: string; sellerToken: string }[] = []
      for (let i = 0; i < AUCTION_MAX_LISTINGS_PER_SELLER - 1; i++) {
        const res = ah.list({ sellerId: 'seller_A', sellerName: 'ClubA', cardId: targetCard, price: range.basePrice })
        extraIds.push({ listingId: res.listingId, sellerToken: res.sellerToken })
      }
      expect(() => ah.list({ sellerId: 'seller_A', sellerName: 'ClubA', cardId: targetCard, price: range.basePrice })).toThrow('最多同时挂牌 5 张')

      // 4. Wrong token cannot cancel
      expect(() => ah.cancel({ sellerId: 'seller_A', sellerToken: 'wrong-token', listingId: extraIds[0]!.listingId })).toThrow('凭证校验失败')

      // 5. Legal cancel succeeds and frees a slot
      const cancelled = ah.cancel({
        sellerId: 'seller_A',
        sellerToken: extraIds[0]!.sellerToken,
        listingId: extraIds[0]!.listingId,
      })
      expect(cancelled.ok).toBe(true)
      expect(cancelled.cardId).toBe(targetCard)

      // 6. Self-buy forbidden
      expect(() => ah.buy({ buyerId: 'seller_A', listingId: created.listingId })).toThrow('禁止自买自卖')

      // 7. Atomic buy: first succeeds, second concurrent buyer gets already_sold
      const bought = ah.buy({ buyerId: 'buyer_B', listingId: created.listingId })
      expect(bought.ok).toBe(true)
      expect(bought.netCoins).toBe(Math.floor(price * 0.9))
      try {
        ah.buy({ buyerId: 'buyer_C', listingId: created.listingId })
        expect.unreachable('second buyer must fail')
      } catch (err) {
        expect(err).toBeInstanceOf(AuctionError)
        expect((err as AuctionError).code).toBe('already_sold')
      }

      // 8. Cancel after sold returns already_sold (prevents card duping / double award)
      try {
        ah.cancel({ sellerId: 'seller_A', sellerToken: created.sellerToken, listingId: created.listingId })
        expect.unreachable('cancel after sold must fail')
      } catch (err) {
        expect(err).toBeInstanceOf(AuctionError)
        expect((err as AuctionError).code).toBe('already_sold')
      }

      // 9. Restart recovery from atomic JSON file
      const restarted = new AuctionHouse({ dataFile, now: () => fakeNow })
      const snap = restarted.getListings('seller_A')
      expect(snap.pendingClaims.length).toBe(1)
      expect(snap.pendingClaims[0]!.netCoins).toBe(Math.floor(price * 0.9))
      expect(snap.listings.filter(x => x.isMine).length).toBe(3)

      // 10. Wrong token rejected on claim; valid claim pays once and is idempotent
      expect(() =>
        restarted.claim({ sellerId: 'seller_A', listingId: created.listingId, sellerToken: 'bad-token' }),
      ).toThrow('凭证校验失败')

      const claim1 = restarted.claim({
        sellerId: 'seller_A',
        listingId: created.listingId,
        sellerToken: created.sellerToken,
      })
      expect(claim1.claimedCoins).toBe(Math.floor(price * 0.9))
      expect(claim1.alreadyClaimed).toBe(false)

      const claim2 = restarted.claim({
        sellerId: 'seller_A',
        listingId: created.listingId,
        sellerToken: created.sellerToken,
      })
      expect(claim2.claimedCoins).toBe(0)
      expect(claim2.alreadyClaimed).toBe(true)

      // 11. Expiry sweep after 48h hides from buyers and lets seller reclaim cleanly
      fakeNow += 49 * 60 * 60 * 1000
      const afterExp = restarted.getListings('seller_A')
      expect(afterExp.listings.length).toBe(0)
      expect(afterExp.expiredListings.length).toBe(3)
      const reclaim = restarted.cancel({
        sellerId: 'seller_A',
        sellerToken: extraIds[1]!.sellerToken,
        listingId: extraIds[1]!.listingId,
      })
      expect(reclaim.ok).toBe(true)
      expect(reclaim.cardId).toBe(targetCard)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('auto-disables live market on CloudBase & GitHub Pages and maps local 4304/4305 to 8804', async () => {
    expect(marketApiBase({ hostname: 'demo-123.tcloudbaseapp.com', port: '', protocol: 'https:' })).toBeNull()
    expect(marketApiBase({ hostname: 'user.github.io', port: '', protocol: 'https:' })).toBeNull()
    expect(marketApiBase({ hostname: '127.0.0.1', port: '4304', protocol: 'http:' })).toBe('http://127.0.0.1:8804')
    expect(marketApiBase({ hostname: '127.0.0.1', port: '4305', protocol: 'http:' })).toBe('http://127.0.0.1:8804')
    expect(marketApiBase({ hostname: 'djmgr.cn', port: '', protocol: 'https:' })).toBe('')

    // HTTP Origin/CORS enforcement
    const ah = new AuctionHouse()
    const origins = new Set(['http://127.0.0.1:4304', 'http://127.0.0.1:4305'])
    const callHttp = async (method: string, url: string, origin?: string) => {
      const req = Object.assign(new EventEmitter(), {
        method,
        url,
        headers: origin ? { origin } : {},
        socket: { remoteAddress: '127.0.0.1' },
      }) as unknown as IncomingMessage
      let status = 0
      let headers: Record<string, string> = {}
      let body = ''
      const res = {
        writeHead(s: number, h: Record<string, string> = {}) {
          status = s
          headers = h
        },
        end(chunk = '') {
          body += String(chunk)
        },
      } as unknown as ServerResponse
      const handled = await handleMarketHttp(req, res, ah, origins)
      return { handled, status, headers, body }
    }
    const denied = await callHttp('GET', '/api/market/listings', 'https://evil.example')
    expect(denied.handled).toBe(true)
    expect(denied.status).toBe(403)
    const ok = await callHttp('GET', '/api/market/listings?sellerId=mgr_demo1', 'http://127.0.0.1:4304')
    expect(ok.handled).toBe(true)
    expect(ok.status).toBe(200)
    expect(ok.headers['Access-Control-Allow-Origin']).toBe('http://127.0.0.1:4304')
    expect(JSON.parse(ok.body).ok).toBe(true)
  })
})

describe('V5.5 Final — 8 New Packs, Sampling Consistency & Anti-Arbitrage Pack Selling', () => {
  const newPacks: Pack[] = [
    'cn_pack',
    'americas_pack',
    'emea_pack',
    'pacific_pack',
    'duelist_pack',
    'igl_pack',
    'dm_deluxe',
    'deluxe_box',
  ]

  it('registers all 8 new packs in packs, SHOP_PACKS, PACK_SELL_VALUE and packPreview with strict anti-arbitrage pricing', () => {
    for (const p of newPacks) {
      expect(packs[p]).toBeDefined()
      expect(SHOP_PRICE_BY_PACK[p]).toBeGreaterThan(0)
      expect(PACK_SELL_VALUE[p]).toBeGreaterThan(0)
      const prev = packPreview(p)
      expect(prev.allIds.length).toBeGreaterThan(20)
    }
    // Iron law: EVERY buyable pack must sell strictly below shop buy price (no VC arbitrage loop!)
    for (const offer of SHOP_PACKS) {
      const sellVal = PACK_SELL_VALUE[offer.pack]
      expect(sellVal).toBeGreaterThan(0)
      expect(sellVal).toBeLessThan(offer.price)
      expect(sellVal / offer.price).toBeGreaterThanOrEqual(0.54)
      expect(sellVal / offer.price).toBeLessThanOrEqual(0.62)
    }
    // Plan A: Dark Matter pack prices & strict 57%–59% anti-arbitrage sell ratios
    expect(SHOP_PRICE_BY_PACK.darkMatter).toBe(8800)
    expect(SHOP_PRICE_BY_PACK.dm_deluxe).toBe(18800)
    for (const p of ['darkMatter', 'dm_deluxe'] as const) {
      const ratio = PACK_SELL_VALUE[p] / SHOP_PRICE_BY_PACK[p]!
      expect(PACK_SELL_VALUE[p]).toBeLessThan(SHOP_PRICE_BY_PACK[p]!)
      expect(ratio).toBeGreaterThanOrEqual(0.57)
      expect(ratio).toBeLessThanOrEqual(0.59)
    }
  })

  it('matches dm_deluxe 0.08% Prismatic / 0.65% Dark Matter / 0.80% Peak and regional/role pack weighting with packPreview()', () => {
    expect(packPreview('darkMatter').rates.dark).toBe(0.0025)
    expect(packPreview('dm_deluxe').rates.dark).toBe(0.0065)
    expect(packPreview('dm_deluxe').rates.prism).toBe(0.0008)
    expect(packPreview('deluxe_box').rates.dark).toBe(0.0015)
    const rng = makeRng(991122)
    const N = 100_000
    let prismHits = 0
    let darkHits = 0
    let peakHits = 0
    let sHits = 0
    for (let i = 0; i < N; i++) {
      const [star] = draw('dm_deluxe', rng)
      if (prismatic(star!)) prismHits++
      else if (darkMatter(star!)) darkHits++
      else if (pinnacle(star!)) peakHits++
      else if (cards[star!]?.grade === 'S') sHits++
    }
    expect(prismHits / N).toBeGreaterThan(0.0003)
    expect(prismHits / N).toBeLessThan(0.0015)
    expect(darkHits / N).toBeGreaterThan(0.005)
    expect(darkHits / N).toBeLessThan(0.0085)
    expect(peakHits / N).toBeGreaterThan(0.006)
    expect(peakHits / N).toBeLessThan(0.0105)
    expect(sHits / N).toBeGreaterThan(0.32)
    expect(sHits / N).toBeLessThan(0.36)

    // CN regional pack strongly boosts CN headliners (~85% vs 25% baseline)
    let cnHead = 0
    const M = 6000
    for (let i = 0; i < M; i++) {
      const [star] = draw('cn_pack', rng)
      if (cards[star!]?.region === 'CN') cnHead++
    }
    expect(cnHead / M).toBeGreaterThan(0.80)
    const cnPreview = packPreview('cn_pack')
    const cnFeatured = cnPreview.groups.find(g => g.tier === 'S')!.cards.filter(c => c.featured)
    expect(cnFeatured.every(c => cards[c.id]?.region === 'CN')).toBe(true)

    // Duelist pack & IGL pack strong weighting
    let duelistHead = 0
    let iglHead = 0
    for (let i = 0; i < M; i++) {
      const [dStar] = draw('duelist_pack', rng)
      if (cards[dStar!]?.role === '决斗') duelistHead++
      const [iStar] = draw('igl_pack', rng)
      const ic = cards[iStar!]
      if (ic && (ic.iglCalling >= 86 || ic.role === '控场' || ic.role === '先锋')) iglHead++
    }
    expect(duelistHead / M).toBeGreaterThan(0.80)
    expect(iglHead / M).toBeGreaterThan(0.80)
  })

  it('opens deluxe_box as a 5-pack 15-card bundle guaranteeing at least 1 S/Peak/Dark card and blocks negative pack sales', () => {
    let c = initial()
    c = { ...c, coins: 20_000 }
    c = buyShopPack(c, 'deluxe_box')
    expect(c.coins).toBe(20_000 - 10_500)
    expect(c.stock.deluxe_box).toBe(1)

    // Worst-case RNG (0.99 always picks SSR/R) must still trigger guaranteed S+ in deluxe_box!
    const opened = openPack(c, 'deluxe_box', () => 0.99)
    expect(opened.stock.deluxe_box).toBe(0)
    expect(opened.result?.ids.length).toBe(3)
    expect(opened.result?.boxAllIds?.length).toBe(15)
    expect(opened.result?.boxSummary?.packCount).toBe(5)
    expect(opened.result?.boxSummary?.sPlusCount).toBeGreaterThanOrEqual(1)
    const totalOwned = Object.values(opened.owned).reduce((s, n) => s + n, 0) + (opened.peaksOwned?.length ?? 0) + (opened.darkOwned?.length ?? 0)
    expect(totalOwned).toBe(15)

    // Unopened pack selling & anti-negative stock guard
    let seller = initial()
    const beforeCoins = seller.coins!
    const beforeBasic = seller.stock.basic!
    seller = sellPack(seller, 'basic', 1)
    expect(seller.stock.basic).toBe(beforeBasic - 1)
    expect(seller.coins).toBe(beforeCoins + PACK_SELL_VALUE.basic)
    expect(seller.gifts?.basic).toBeLessThanOrEqual(seller.stock.basic!)
    expect(canSellPack(seller, 'dm_deluxe', 1)).toContain('库存不足')
    expect(sellPack(seller, 'dm_deluxe', 1)).toBe(seller)
  })
})

describe('V5.5 Final — Club 7-Map Mastery Progression & Friend Duel 80 Symmetry Lock', () => {
  it('defaults migrated saves to 80, grows +2 win / +0.5 loss capped at 92, trains with 600 VC, applies in single-player, and locks 80 in PvP', () => {
    // 1. Lossless v3 migration adds mapMastery = 80 for all 7 active maps
    const payloadStr = JSON.stringify({
      schemaVersion: BETA_SCHEMA,
      poolVersion: POOL_VERSION,
      economyVersion: ECONOMY_VERSION,
      revision: 4,
      stock: { basic: 1 },
      owned: { '24首尔ZmjjKK': 1 },
      progress: { cycle: 0, clutch: 0, demon: 0, king: 0 },
      locked: [],
      squad: ['', '', '', '', ''],
      earned: [],
      muted: false,
      trainingVersion: 3,
    })
    const store = {
      getItem() {
        return payloadStr
      },
    } as unknown as Storage
    const migrated = read(store)
    for (const m of ACTIVE_MAP_POOL) {
      expect(clubMapMastery(migrated)[m]).toBe(MAP_MASTERY_DEFAULT)
    }

    // 2. Match growth formula (+2 win / +0.5 loss / cap 92)
    const afterMaps = applyMapMasteryFromMatch(
      { bind: 91, haven: 80 },
      [
        { mapId: 'bind', winnerId: 'HOME' },
        { mapId: 'haven', winnerId: 'AWAY' },
      ],
      'HOME',
    )
    expect(afterMaps.bind).toBe(MAP_MASTERY_CAP)
    expect(afterMaps.haven).toBe(80.5)

    // 3. VC Tactical VOD training (+2 for 600 VC, cap 92, blocks insufficient VC)
    let c = makeClubWithSquad()
    c = trainMap(c, 'lotus')
    expect(c.coins).toBe(5000 - MAP_TRAIN_COST)
    expect(clubMapMastery(c).lotus).toBe(82)
    for (let i = 0; i < 6; i++) c = trainMap(c, 'lotus')
    expect(clubMapMastery(c).lotus).toBe(MAP_MASTERY_CAP)
    expect(canTrainMap(c, 'lotus')).toContain('已满 92')

    // 4. Single-player Cup & Campaign fixtures receive club.mapMastery
    const cupFix = fixture('run1', 0, c.squad, 'cn', c.training, c.mapMastery)
    expect(cupFix.teamA.mapMastery.lotus).toBe(MAP_MASTERY_CAP)
    expect(cupFix.teamA.mapMastery.bind).toBe(80)

    const campClub = enterCampaign(c, 'ch1-1', 'camp1')
    expect(campClub.campaignRun?.match.teamA.mapMastery.lotus).toBe(MAP_MASTERY_CAP)
    // Abandoning must NEVER raise mapMastery
    const abandonedCamp = abandonCampaign(campClub)
    expect(clubMapMastery(abandonedCamp).bind).toBe(80)

    // Winning a real Cup match raises mapMastery on played map idempotently
    let cupClub = enter(c, 'cup1', () => 0.1, 'cn')
    const match = cupClub.cup!.match
    const finalSnap = {
      matchId: match.id,
      phase: 'MATCH_END' as const,
      teamA: match.teamA,
      teamB: match.teamB,
      bo3: {
        seriesId: match.id,
        bestOf: 1 as const,
        mapOrder: ['haven'] as ('haven')[],
        currentMapIndex: 0,
        teamAMapsWon: 1,
        teamBMapsWon: 0,
        mapScores: [{ mapId: 'haven' as const, teamARounds: 13, teamBRounds: 7, winnerSide: 'A' as const }],
      },
      mapScoreRecords: [{ mapId: 'haven' as const, teamAScore: 13, teamBScore: 7, winnerId: match.teamA.id, mvpPlayerId: match.teamA.roster[0]!.id }],
    }
    const settled = settle(cupClub, finalSnap)
    expect(clubMapMastery(settled).haven).toBe(82)
    // Idempotent repeat settle must NOT raise mastery again
    const settledTwice = settle(settled, finalSnap)
    expect(clubMapMastery(settledTwice).haven).toBe(82)
    const abandoned = abandonCup(settled)
    expect(clubMapMastery(abandoned).haven).toBe(82)

    // Campaign settle updates played map mastery idempotently (after active cup ends)
    const campRun = enterCampaign(abandoned, 'ch1-1', 'camp2')
    const cm = campRun.campaignRun!.match
    const campFinal = {
      matchId: cm.id,
      phase: 'MATCH_END' as const,
      teamA: cm.teamA,
      teamB: cm.teamB,
      bo3: {
        seriesId: cm.id,
        bestOf: 1 as const,
        mapOrder: ['bind'] as ('bind')[],
        currentMapIndex: 0,
        teamAMapsWon: 1,
        teamBMapsWon: 0,
        mapScores: [{ mapId: 'bind' as const, teamARounds: 13, teamBRounds: 9, winnerSide: 'A' as const }],
      },
      mapScoreRecords: [{ mapId: 'bind' as const, teamAScore: 13, teamBScore: 9, winnerId: cm.teamA.id, mvpPlayerId: cm.teamA.roster[0]!.id }],
    }
    const campSettled = settleCampaign(campRun, campFinal)
    expect(clubMapMastery(campSettled).bind).toBe(82)
    expect(clubMapMastery(settleCampaign(campSettled, campFinal)).bind).toBe(82)

    // 5. Friend Duel PvP strictly locks BOTH sides' 7-map mastery symmetrically to 80
    const sideA = buildSide('duel-pvp', 'A', c.squad, 'PlayerA')
    const sideB = buildSide(
      'duel-pvp',
      'B',
      ['23东京Derke', '23东京Chronicle', '23东京Boaster', '23洛杉矶Demon1', '22伊斯坦布尔aspas'],
      'PlayerB',
    )
    for (const m of ACTIVE_MAP_POOL) {
      expect(sideA.team.mapMastery[m]).toBe(80)
      expect(sideB.team.mapMastery[m]).toBe(80)
    }
    const duelRoom = new DuelRoom(
      '123456',
      { fair: false, bestOf: 1, bpSeconds: 30, vision: 'observer' },
      () => {},
      () => 'uuid-1',
      s => s,
      () => 0.5,
      1000,
    )
    expect(duelRoom.code).toBe('123456')
  })

  it('updates RulesGuide with live auction house, pack selling, 7-map mastery and uncapped single-player supreme rules', () => {
    const html = renderToStaticMarkup(<RulesGuide close={() => {}} />)
    expect(html).toContain('全服真人玩家拍卖行')
    expect(html).toContain('10%')
    expect(html).toContain('俱乐部 7 图熟练度')
    expect(html).toContain('对称 80')
    expect(html).toContain('卖包换 VC')
    expect(html).toContain('不限暗物质黑卡与 98 巅峰上阵数量')
    expect(html).toContain('8,800 VC')
    expect(html).toContain('18,800 VC')
    expect(html).toContain('0.25%')
    expect(html).toContain('0.65%')
    expect(html).toContain('0.08%')
    expect(html).toContain('400 暗物质碎片')
    expect(html).toContain('180,000–240,000 VC')
    expect(html).toContain('300 VC')
    expect(html).toContain('幻彩永恒')
    expect(html).not.toContain('合计最多同时上阵 1 张')
    expect(html).not.toContain('6,500 VC')
    expect(html).not.toContain('11,800 VC')
    expect(html).not.toContain('1.20%')
    expect(html).not.toContain('2.50%')
    expect(html).not.toContain('100 暗物质碎片')
    expect(html).not.toContain('22,000–28,000 VC')
    expect(html).not.toContain('150 VC')
  })

  it('allows full 5-Dark-Matter single-player Cup & Campaign squads and strongestSquad while enforcing same-name exclusion and Friend Duel PvP ban', () => {
    const fiveDm = ['黑卡·ZmjjKK', '黑卡·Demon1', '黑卡·Chronicle', '黑卡·Boaster', '黑卡·CHICHOO']
    let c: Club = {
      ...initial(),
      unlocked: 4,
      played: 60,
      wins: 50,
      owned: { '24首尔ZmjjKK': 2, '23东京ZmjjKK': 1, '23洛杉矶Demon1': 1, Life: 1, FengF: 1 },
      peaksOwned: [...peakIds],
      darkOwned: [...darkMatterIds],
    }

    // Place all 5 Dark Matter cards manually with zero count-cap rejection
    fiveDm.forEach((id, i) => {
      expect(placeIssue(c, i, id)).toBe('')
      c = place(c, i, id)
    })
    expect(c.squad).toEqual(fiveDm)
    expect(buildUltimateTeamMatchPayload(c)).not.toBeNull()

    // Same-player exclusion still strictly blocks every morphology combination
    expect(placeIssue(c, 1, '巅峰ZmjjKK')).toContain('同一选手只能上场一个版本')
    expect(placeIssue(c, 1, '24首尔ZmjjKK')).toContain('同一选手只能上场一个版本')
    expect(placeIssue(c, 1, '23东京ZmjjKK')).toContain('同一选手只能上场一个版本')
    expect(placeIssue(c, 0, '巅峰Demon1')).toContain('同一选手只能上场一个版本')
    expect(placeIssue(c, 0, '23洛杉矶Demon1')).toContain('同一选手只能上场一个版本')

    // Single-player Cup (Tokyo/World) & Campaign (Ch1-1 / Ch6-4) accept 5 Dark Matter squad cleanly
    const cupEntered = enter(c, 'dm5-cup', () => 0.1, 'tokyo')
    expect(cupEntered.cup?.status).toBe('active')
    expect(cupEntered.cup?.lineup).toEqual(fiveDm)

    expect(campaignLineupIssue(fiveDm, CAMPAIGN_BY_ID['ch1-1']!)).toBe('')
    expect(campaignLineupIssue(fiveDm, CAMPAIGN_BY_ID['ch6-4']!)).toBe('')
    const campEntered = enterCampaign(c, 'ch1-1', 'dm5-camp')
    expect(campEntered.campaignRun?.lineup).toEqual(fiveDm)

    // strongestSquad builds a 5-Dark-Matter squad with 5 distinct players
    const auto = strongestSquad({ ...c, squad: ['', '', '', '', ''] })
    expect(auto.squad).toHaveLength(5)
    expect(auto.squad.every(id => Boolean(darkMatter(id)))).toBe(true)
    expect(new Set(auto.squad.map(id => edition(id)!.name)).size).toBe(5)

    // Friend Duel (PvP) STILL strictly bans Dark Matter and 98 Peak cards
    expect(duelLineupIssue(fiveDm, false)).toContain('必须选择五张合法卡牌')
    expect(duelLineupIssue(['巅峰ZmjjKK', 'Life', 'FengF', 'Lysoar', 'Biank'], false)).toContain('必须选择五张合法卡牌')
    expect(duelLineupIssue(['黑卡·ZmjjKK', 'Life', 'FengF', 'Lysoar', 'Biank'], false)).toContain('必须选择五张合法卡牌')
  })
})
