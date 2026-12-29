import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { autoCompleteBPVeto, buildAutoMatchDrafts, createInitialBPVetoState } from '../engine/BPEngine'
import { AceCardModal } from './AceCard'
import { clearCampaignReport } from './campaignState'
import { CampaignDesk } from './CampaignDesk'
import {
  abandonCampaign,
  CAMPAIGN_BY_ID,
  CAMPAIGN_CHAPTERS,
  CAMPAIGN_STAGES,
  campaignLineupIssue,
  enterCampaign,
  isStageUnlocked,
  settleCampaign,
} from './campaign'
import {
  available,
  buildUltimateTeamMatchPayload,
  commit,
  initial,
  key,
  openPack,
  place,
  placeIssue,
  read,
  stageOf,
  strongestSquad,
  type Club,
} from './club'
import { isValidLineup } from './challenges'
import { Opening, PhotoMode, Player } from './Collectibles'
import { abandonCup, enter, settle } from './cup'
import {
  canCraftDarkMatter,
  craftDarkMatter,
  cupCoins,
  DARK_DUP_COINS,
  DARK_DUP_SHARDS,
  DARK_SHARD_COST,
  darkMatter,
  darkMatters,
  matchRewards,
  MAX_XP,
  ownedDarkMatters,
  peaks,
  WELCOME_COINS,
} from './development'
import { lineupIssue, rentals } from './duel/model'
import { careerOf, spareCopies } from './legacy'
import {
  buyMarketListing,
  buyShopPack,
  canBuyMarketListing,
  canBuyShopPack,
  cancelConsignment,
  canListConsignment,
  canQuickSell,
  canRefreshMarket,
  deductForLiveListing,
  generateMarketListings,
  marketSellableCopies,
  ensureMarket,
  listConsignment,
  MARKET_DARK_MATTER_RATE,
  MARKET_DARK_PRICE_MAX,
  MARKET_DARK_PRICE_MIN,
  MARKET_REFRESH_COST,
  MAX_CONSIGNMENTS,
  QUICK_SELL_VALUE,
  quickSellCard,
  refreshMarket,
  claimLocal,
  settleMarketAfterMatch,
  SHOP_PACKS,
} from './market'
import { MarketDesk } from './MarketDesk'
import { PackPoolModal } from './PackPoolModal'
import { cards, darkMatterIds, draw, packPreview, pool } from './pool'
import { ultimateRating } from './ratings'

function seeded(seed: number) {
  return () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296)
}

function makeStore(c: unknown) {
  let raw = JSON.stringify(c)
  return {
    length: 1,
    key: () => key,
    clear() {},
    removeItem() {},
    getItem: (k: string) => (k === key ? raw : null),
    setItem: (k: string, v: string) => {
      if (k === key) raw = v
    },
  } as unknown as Storage
}

function fullClub(copies = 2, overrides: Partial<Club> = {}): Club {
  return {
    ...initial(),
    played: 45,
    wins: 32,
    awayWins: 20,
    laPlusWins: 14,
    titles: 4,
    unlocked: 4,
    coins: 15000,
    darkShards: 120,
    owned: Object.fromEntries(pool.map(p => [p.id, copies])),
    squad: ['Life', 'FengF', 'Lysoar', 'Biank', 'whzy'],
    ...overrides,
  }
}

function makeFinal(match: { id: string; teamA: Club['cup'] extends undefined ? never : NonNullable<Club['cup']>['match']['teamA']; teamB: NonNullable<Club['cup']>['match']['teamB'] }, bestOf: 1 | 3 | 5, win = true) {
  const allMaps = ['haven', 'bind', 'sunset', 'lotus', 'abyss'] as const
  const needed = Math.ceil(bestOf / 2)
  const mapOrder = allMaps.slice(0, bestOf)
  const playedMaps = mapOrder.slice(0, needed)
  return {
    matchId: match.id,
    teamA: match.teamA,
    teamB: match.teamB,
    phase: 'MATCH_END' as const,
    bo3: {
      seriesId: match.id,
      bestOf,
      currentMapIndex: playedMaps.length - 1,
      mapOrder: [...mapOrder],
      mapScores: [],
      teamAMapsWon: win ? needed : 0,
      teamBMapsWon: win ? 0 : needed,
    },
    mapScoreRecords: playedMaps.map(mapId => ({
      mapId,
      teamAScore: win ? 13 : 9,
      teamBScore: win ? 9 : 13,
      winnerId: win ? match.teamA.id : match.teamB.id,
      mvpPlayerId: (win ? match.teamA : match.teamB).roster[0]!.id,
    })),
  }
}

describe('V5.5 第二弹：电竞币（VC）全经济闭环与卡包商店', () => {
  it('新档初始 800 VC，v2/v3 旧档无损升级补发 800 VC 且不丢任何权益', () => {
    expect(initial().coins).toBe(WELCOME_COINS)
    const oldV3 = {
      schemaVersion: 1,
      poolVersion: 'ut-beta-20261227-v3',
      economyVersion: 2,
      trainingVersion: 3,
      revision: 12,
      played: 20,
      wins: 14,
      shards: 50,
      stock: { gold: 1 },
      owned: { '24首尔ZmjjKK': 2, Life: 1 },
      progress: { cycle: 1, clutch: 0, demon: 0, king: 0 },
      locked: ['24首尔ZmjjKK'],
      squad: ['24首尔ZmjjKK', 'Life', '', '', ''],
      earned: [],
      muted: false,
    }
    const loaded = read(makeStore(oldV3))
    expect(loaded.coins).toBe(WELCOME_COINS)
    expect(loaded.darkShards).toBe(0)
    expect(loaded.darkOwned).toEqual([])
    expect(loaded.owned).toEqual(oldV3.owned)
    expect(loaded.locked).toEqual(oldV3.locked)
  })

  it('杯赛胜负/BO5 +30%/夺冠发 VC、退赛不计、幂等防重发，商店 6 档买包防负余额', () => {
    expect(matchRewards('seoul', true, true, 5).coinGain).toBe(Math.round(cupCoins.seoul.win * 1.3) + cupCoins.seoul.title)
    expect(matchRewards('cn', false, false, 1).coinGain).toBe(cupCoins.cn.loss)

    // Dropout awards zero VC
    let c = fullClub(2, { coins: 1000 })
    c = enter(c, 'vc-drop', () => 0.4, 'cn')
    expect(abandonCup(c).coins).toBe(1000)

    // Normal win awards VC once (idempotent)
    c = enter(fullClub(2, { coins: 1000 }), 'vc-win', () => 0.4, 'cn')
    const snap = makeFinal(c.cup!.match, 1, true)
    const won = settle(c, snap)
    expect(won.coins).toBe(1000 + cupCoins.cn.win)
    expect(settle(won, snap)).toBe(won)

    // Pack shop: buy all 6 shop packs & reject negative balance
    let rich = fullClub(2, { coins: 100000, stock: {}, gifts: {} })
    for (const offer of SHOP_PACKS) {
      const before = rich.coins!
      rich = buyShopPack(rich, offer.pack)
      expect(rich.coins).toBe(before - offer.price)
      expect(rich.stock[offer.pack]).toBe(1)
    }
    const broke = fullClub(2, { coins: 100 })
    expect(canBuyShopPack(broke, 'basic')).toContain('不足')
    expect(buyShopPack(broke, 'basic')).toBe(broke)
  })

  it('快速回收严格按 R60/SR160/SSR480/S1400 发币，保护末张和锁卡，允许首发与试阵余卡出售', () => {
    const c = fullClub(2, {
      coins: 0,
      locked: ['24首尔ZmjjKK'],
      squad: ['Life', 'FengF', 'Lysoar', 'Biank', 'whzy'],
      trialBackup: { squad: ['Knight', 'heybay', 'yosemite', 'leaf', 'trent'], challengeId: 'cn_pride', tour: 'cn' },
    })
    // Manual locks protect every copy.
    expect(canQuickSell(c, '24首尔ZmjjKK')).toBeTruthy()
    expect(canQuickSell(c, 'Life')).toBe('')
    expect(canQuickSell(c, 'Knight')).toBe('')
    expect(quickSellCard({ ...c, owned: { ...c.owned, Dep: 1 } }, 'Dep')).toEqual({ ...c, owned: { ...c.owned, Dep: 1 } })

    // Unprotected spare cards sell cleanly for exact grade values
    let next = quickSellCard(c, 'Dep', 1) // R = 60
    expect(next.coins).toBe(QUICK_SELL_VALUE.R)
    expect(next.owned.Dep).toBe(1)
    next = quickSellCard(next, 'Karon', 1) // SR = 160
    expect(next.coins).toBe(60 + QUICK_SELL_VALUE.SR)
    next = quickSellCard(next, 'MaKo', 1) // SSR = 480
    expect(next.coins).toBe(60 + 160 + QUICK_SELL_VALUE.SSR)
    next = quickSellCard(next, '23东京Derke', 1) // S = 1400
    expect(next.coins).toBe(60 + 160 + 480 + QUICK_SELL_VALUE.S)
  })
})

describe('V5.5 第二弹：动态行情转会市场（买卡 + 寄售卖卡 + 撤单零损耗）', () => {
  it('动态 9 格货架（±20% 浮动）、一口价秒拍幂等、SBC 限定卡前置拦截、手动/每2场自动刷新', () => {
    const base = fullClub(1, {
      coins: 40000,
      progress: { cycle: 0, clutch: 0, demon: 0, king: 0 },
    })
    const m = ensureMarket(base)
    expect(m.listings).toHaveLength(9)
    for (const item of m.listings) {
      expect(item.price).toBeGreaterThanOrEqual(Math.floor(item.basePrice * 0.78))
      expect(item.price).toBeLessThanOrEqual(Math.ceil(item.basePrice * 1.22))
    }

    // Buy a non-SBC listing idempotently
    const buyable = m.listings.find(x => !canBuyMarketListing({ ...base, market: m }, x.listingId))!
    expect(buyable).toBeDefined()
    const bought = buyMarketListing({ ...base, market: m }, buyable.listingId)
    expect(bought.coins).toBe(base.coins! - buyable.price)
    expect(bought.market!.listings.find(x => x.listingId === buyable.listingId)!.sold).toBe(true)
    // Duplicate click blocked
    expect(buyMarketListing(bought, buyable.listingId)).toBe(bought)

    // SBC exclusive card listing blocked when SBC incomplete
    const sbcClub: Club = {
      ...base,
      market: {
        ...m,
        listings: [
          { listingId: 'test-demon', cardId: '23洛杉矶Demon1', basePrice: 7800, price: 7200, trend: 'bargain' },
          ...m.listings.slice(1),
        ],
      },
    }
    expect(canBuyMarketListing(sbcClub, 'test-demon')).toContain('专属 SBC')
    expect(buyMarketListing(sbcClub, 'test-demon')).toBe(sbcClub)
    const afterSbc = { ...sbcClub, progress: { ...sbcClub.progress, demon: 3 } }
    expect(canBuyMarketListing(afterSbc, 'test-demon')).toBe('')

    // Manual refresh spends 300 VC and changes listings
    expect(MARKET_REFRESH_COST).toBe(300)
    expect(canRefreshMarket({ ...bought, coins: 299 })).toContain('300 VC')
    expect(canRefreshMarket({ ...bought, coins: 300 })).toBe('')
    const refreshed = refreshMarket(bought)
    expect(refreshed.coins).toBe(bought.coins! - 300)
    expect(refreshed.market!.seed).not.toBe(bought.market!.seed)

    // Auto refresh triggers after +2 completed matches
    const afterTwo = settleMarketAfterMatch({ ...refreshed, played: (refreshed.played ?? 0) + 2 })
    expect(afterTwo.market!.refreshedAtPlayed).toBe((refreshed.played ?? 0) + 2)
    expect(afterTwo.market!.seed).not.toBe(refreshed.market!.seed)
  })

  it('暗物质黑卡硬核稀缺方案 A：系统货架刷出率 ≤ 0.6%（基准 0.25%）、每批最多 1 张、标价严格落于 [180,000, 240,000]', () => {
    expect(MARKET_DARK_MATTER_RATE).toBe(0.0025)
    expect(MARKET_DARK_PRICE_MIN).toBe(180000)
    expect(MARKET_DARK_PRICE_MAX).toBe(240000)
    const batches = 10000
    let dmBatches = 0
    let dmSeen = 0
    for (let i = 0; i < batches; i++) {
      const listings = generateMarketListings(10007 + i * 7919, i % 50)
      const dmItems = listings.filter(item => Boolean(darkMatter(item.cardId)))
      expect(dmItems.length).toBeLessThanOrEqual(1)
      if (dmItems.length > 0) {
        dmBatches++
        for (const item of dmItems) {
          dmSeen++
          const dm = darkMatter(item.cardId)!
          expect(item.basePrice).toBe(dm.ovr >= 99 ? 220000 : 195000)
          expect(item.price).toBeGreaterThanOrEqual(180000)
          expect(item.price).toBeLessThanOrEqual(240000)
        }
      }
    }
    expect(dmSeen).toBeGreaterThan(8)
    expect(dmBatches / batches).toBeLessThanOrEqual(0.006)
    expect(dmBatches / batches).toBeGreaterThan(0.0008)
  })

  it('挂牌寄售上限 5 单、118%–135% 溢价、1–2 场自动成交、随时撤单零丢卡、寄售中副本严禁重复消耗', () => {
    const c = fullClub(2, { coins: 1000, played: 10 })
    // List 1 spare copy of Dep (owned=2 -> 1 spare)
    const listed = listConsignment(c, 'Dep', () => 0.4) // settleMatches = 1
    const csg = listed.market!.consignments[0]!
    expect(csg.askPrice).toBeGreaterThanOrEqual(Math.floor(QUICK_SELL_VALUE.R * 1.18))
    expect(csg.askPrice).toBeLessThanOrEqual(Math.ceil(QUICK_SELL_VALUE.R * 1.36))
    // While listed, spareCopies & SBC available & quickSell drop to 0!
    expect(spareCopies(listed, 'Dep')).toBe(0)
    expect(available(listed, stageOf(listed, 'cycle')!, 'Dep')).toBe(0)
    expect(canQuickSell(listed, 'Dep')).toBeTruthy()
    expect(canListConsignment(listed, 'Dep')).toBeTruthy()

    // Cancel returns card 100% losslessly
    const canceled = cancelConsignment(listed, csg.id)
    expect(canceled.owned.Dep).toBe(2)
    expect(spareCopies(canceled, 'Dep')).toBe(1)

    // Max 5 consignments cap
    let five = c
    for (const id of ['Dep', 'Zest', 'Laz', 'mindfreak', 'Karon']) {
      five = listConsignment(five, id, () => 0.1)
    }
    expect(five.market!.consignments).toHaveLength(MAX_CONSIGNMENTS)
    expect(canListConsignment(five, 'MaKo')).toContain('最多同时挂牌寄售')

    // 成交时扣副本，领取时才入账。
    const settled = settleMarketAfterMatch({ ...listed, played: 11 })
    expect(settled.market!.consignments).toHaveLength(0)
    expect(settled.owned.Dep).toBe(1)
    expect(settled.coins).toBe(1000)
    expect(settled.market?.pendingLocal).toEqual({ count: 1, coins: csg.askPrice })
    const paid = claimLocal(settled)
    expect(paid.coins).toBe(1000 + csg.askPrice)
    expect(claimLocal(paid)).toBe(paid)
  })
})

describe('V5.5 第二弹：暗物质黑卡（12 张）、0.25% 统计抽样、400 碎片兑换与单人不限张/同名互斥/PvP 禁用', () => {
  it('12 张暗物质黑卡结构/OVR 公式正确、纯几何零实拍照片、好友联机严格禁用', () => {
    expect(darkMatters).toHaveLength(12)
    expect(darkMatters.map(d => d.id)).toEqual([...darkMatterIds])
    expect(darkMatters.filter(d => d.ovr === 99)).toHaveLength(6)
    expect(darkMatters.filter(d => d.ovr === 98)).toHaveLength(6)
    expect(darkMatter('黑卡·Boaster')!.iglCalling).toBe(99)
    expect(darkMatter('黑卡·Munchkin')!.iglCalling).toBe(99)

    for (const dm of darkMatters) {
      expect(dm.ovr).toBe(ultimateRating(dm))
      expect(dm.image.startsWith('dm:')).toBe(true)
      expect(cards[dm.id]).toBeUndefined()
      // Pure geometric even when PhotoMode is true!
      const html = renderToStaticMarkup(<PhotoMode.Provider value><Player id={dm.id} /></PhotoMode.Provider>)
      expect(html).toContain('data-dark-matter="true"')
      expect(html).not.toMatch(/<img|<source|\/portraits\/|https?:\/\//)
      // Friend Duel strictly rejects all Dark Matter cards in both fair & classic rooms
      expect(lineupIssue([dm.id, ...rentals.fair.slice(1)], true)).toBeTruthy()
      expect(lineupIssue([dm.id, ...rentals.fair.slice(1)], false)).toBeTruthy()
    }
  })

  it('暗物质黑卡限定包 10 万次抽样 0.25% 黑卡 + 0.50% 巅峰直出，重复黑卡自动补 200 碎片 + 2,500 VC', () => {
    const pv = packPreview('darkMatter')
    expect(pv.rates.dark).toBe(0.0025)
    expect(pv.rates.peak).toBe(0.005)
    const rand = seeded(202655)
    let dmHits = 0
    let peakHits = 0
    const N = 100000
    for (let i = 0; i < N; i++) {
      const [hero] = draw('darkMatter', rand)
      if (darkMatter(hero!)) dmHits++
      else if (hero!.startsWith('巅峰')) peakHits++
    }
    expect(Math.abs(dmHits / N - 0.0025)).toBeLessThan(0.001)
    expect(Math.abs(peakHits / N - 0.005)).toBeLessThan(0.0009)

    // Direct pull & duplicate compensation
    const base = { ...initial(), stock: { darkMatter: 2 }, gifts: {}, coins: 100, darkShards: 10 }
    const first = openPack(base, 'darkMatter', () => 0.001)
    expect(darkMatter(first.result!.ids[0]!)).toBeTruthy()
    expect(ownedDarkMatters(first)).toHaveLength(1)
    const dup = openPack({ ...first, result: undefined }, 'darkMatter', () => 0.001)
    expect(dup.result!.duplicates[0]).toBe(true)
    expect(dup.result!.darkCompensation).toEqual({
      id: first.result!.ids[0],
      darkShards: DARK_DUP_SHARDS,
      coins: DARK_DUP_COINS,
    })
    expect(dup.darkShards).toBe(10 + DARK_DUP_SHARDS)
    expect(dup.coins).toBe(100 + DARK_DUP_COINS)
  })

  it('400 暗物质碎片兑换严检 399 拦截与基础卡前置，单人放开多暗物质/巅峰上阵并严守同名互斥', () => {
    expect(DARK_SHARD_COST).toBe(400)
    // Missing base version -> rejected!
    const noBase: Club = { ...initial(), darkShards: DARK_SHARD_COST, owned: {} }
    expect(canCraftDarkMatter(noBase, '黑卡·Boaster')).toContain('任意基础版')
    expect(craftDarkMatter(noBase, '黑卡·Boaster')).toBe(noBase)

    // 399 shards with base version -> strictly rejected!
    const shortShards: Club = { ...initial(), darkShards: 399, owned: { '23东京Boaster': 1 } }
    expect(canCraftDarkMatter(shortShards, '黑卡·Boaster')).toContain('400 碎片')
    expect(craftDarkMatter(shortShards, '黑卡·Boaster')).toBe(shortShards)

    // Owning base version + 250 shards -> succeeds
    const withBase: Club = { ...noBase, owned: { '23东京Boaster': 1 } }
    const crafted = craftDarkMatter(withBase, '黑卡·Boaster')
    expect(crafted.darkShards).toBe(0)
    expect(ownedDarkMatters(crafted)).toEqual(['黑卡·Boaster'])
    // Cannot craft same card twice
    expect(craftDarkMatter({ ...crafted, darkShards: 300 }, '黑卡·Boaster')).toBeTypeOf('object')
    expect(ownedDarkMatters(craftDarkMatter({ ...crafted, darkShards: 300 }, '黑卡·Boaster'))).toEqual(['黑卡·Boaster'])

    // Single-player allows multiple Dark Matter + Peak cards for distinct players, while strictly blocking same-player versions
    const bothClub = fullClub(1, {
      peaksOwned: [peaks[0]!.id, peaks[2]!.id],
      darkOwned: ['黑卡·Boaster', '黑卡·ZmjjKK', '黑卡·Demon1', '黑卡·Chronicle', '黑卡·CHICHOO'],
      squad: ['Life', 'FengF', 'Lysoar', 'Biank', 'whzy'],
    })
    let squadClub = place(bothClub, 0, '黑卡·Boaster')
    expect(squadClub.squad[0]).toBe('黑卡·Boaster')
    // Adding Peak Demon1 in slot 1 is ALLOWED (distinct player)
    expect(placeIssue(squadClub, 1, peaks[0]!.id)).toBe('')
    squadClub = place(squadClub, 1, peaks[0]!.id)
    // Adding Dark Matter ZmjjKK in slot 2 is ALLOWED (distinct player)
    expect(placeIssue(squadClub, 2, '黑卡·ZmjjKK')).toBe('')
    squadClub = place(squadClub, 2, '黑卡·ZmjjKK')
    // Same-player exclusion: Peak ZmjjKK or base/S ZmjjKK is STRICTLY BLOCKED
    expect(placeIssue(squadClub, 3, '巅峰ZmjjKK')).toContain('同一选手只能上场一个版本')
    expect(placeIssue(squadClub, 3, '24首尔ZmjjKK')).toContain('同一选手只能上场一个版本')
    expect(placeIssue(squadClub, 3, '黑卡·Demon1')).toContain('同一选手只能上场一个版本')
    // Valid multi-supreme payload & lineup pass
    expect(buildUltimateTeamMatchPayload(squadClub)).not.toBeNull()
    expect(isValidLineup(squadClub.squad)).toBe(true)
    // Full 5 Dark Matter squad passes
    const fiveDm = ['黑卡·ZmjjKK', '黑卡·Demon1', '黑卡·Chronicle', '黑卡·Boaster', '黑卡·CHICHOO']
    expect(isValidLineup(fiveDm)).toBe(true)
    expect(buildUltimateTeamMatchPayload({ ...bothClub, squad: fiveDm })).not.toBeNull()
    // strongestSquad picks all 5 distinct Dark Matter cards automatically!
    const best = strongestSquad(bothClub)
    expect(best.squad.filter(id => id.startsWith('黑卡·'))).toHaveLength(5)
    expect(new Set(best.squad.map(id => id.replace(/^黑卡·|^巅峰/, ''))).size).toBe(5)
  })
})

describe('V5.5 第二弹：28 关 VCT 传奇与炼狱试炼战役（7 章 × 4 关、构筑规则、首通幂等与 BO5 决战）', () => {
  it('7 大章节 × 4 关 = 28 关结构完整、对手卡有效、逐关解锁与第 6–7 章构筑规则校验', () => {
    expect(CAMPAIGN_CHAPTERS).toHaveLength(7)
    expect(CAMPAIGN_STAGES).toHaveLength(28)
    expect(new Set(CAMPAIGN_STAGES.map(s => s.id)).size).toBe(28)

    for (const s of CAMPAIGN_STAGES) {
      expect(s.enemyIds).toHaveLength(5)
      expect(s.firstClear.coins).toBeGreaterThanOrEqual(500)
      expect(s.firstClear.darkShards).toBeGreaterThanOrEqual(2)
    }

    const fresh = fullClub(1)
    expect(isStageUnlocked(fresh, 'ch1-1')).toBe(true)
    expect(isStageUnlocked(fresh, 'ch1-2')).toBe(false)
    expect(isStageUnlocked(fresh, 'ch6-4')).toBe(false)
    expect(isStageUnlocked(fresh, 'ch7-4')).toBe(false)

    // Chapter 6 & 7 rules: ch6-1 maxAvg<=92, ch6-2 minCn>=2, ch6-3 minS>=2, ch7-1 minRegions>=4, ch7-2 minS>=5
    const highSquad = ['24首尔ZmjjKK', '23洛杉矶Demon1', '23东京Chronicle', '24首尔Smoggy', '25曼谷CHICHOO']
    expect(campaignLineupIssue(highSquad, CAMPAIGN_BY_ID['ch6-1']!)).toContain('≤ 92')
    const noCnSquad = ['23洛杉矶Demon1', '22伊斯坦布尔aspas', '23东京Derke', 'MaKo', 'nAts']
    expect(campaignLineupIssue(noCnSquad, CAMPAIGN_BY_ID['ch6-2']!)).toContain('至少 2 名 CN 赛区选手')
    const lowSquad = ['Life', 'FengF', 'Lysoar', 'Biank', 'whzy']
    expect(campaignLineupIssue(lowSquad, CAMPAIGN_BY_ID['ch6-3']!)).toContain('至少 2 张 S 级及以上')
    expect(campaignLineupIssue(lowSquad, CAMPAIGN_BY_ID['ch7-1']!)).toContain('4 大赛区')
    expect(campaignLineupIssue(lowSquad, CAMPAIGN_BY_ID['ch7-2']!)).toContain('至少 5 张 S 级及以上')
  })

  it('28 关逐关存读档，恢复锁定阵容后每次仅结算一次', () => {
    let c = fullClub()
    for (const stage of CAMPAIGN_STAGES) {
      if (stage.rule?.minRegions) c.squad = ['24首尔ZmjjKK', '23洛杉矶Demon1', '23东京Chronicle', '24上海Munchkin', '24首尔Smoggy']
      else if (stage.rule?.minS) c.squad = ['24首尔ZmjjKK', '23洛杉矶Demon1', '23东京Chronicle', '24上海Munchkin', '25曼谷CHICHOO']
      c = read(makeStore(enterCampaign(c, stage.id, 'recover-' + stage.order)))
      expect(c.campaignRun?.stageId).toBe(stage.id)
      const final = makeFinal(c.campaignRun!.match, stage.bestOf)
      c = read(makeStore(settleCampaign(c, final)))
      expect(c.campaigns?.stars).toBe(stage.order + 1)
      expect(settleCampaign(c, final)).toBe(c)
    }
    expect(c.missions?.progress).toMatchObject({wins:5,stages:2})
    expect(c.prismaticShards).toBe(32)
  })

  it('首通发奖幂等防重领、重玩不重复发首通大礼、第 6-4 暗物质 BO5 决战 7 图 2 Ban 5 Pick 结算正常', () => {
    let c = fullClub(2, { coins: 1000, darkShards: 0, stock: {}, gifts: {} })
    // Clear ch1-1 first time
    c = enterCampaign(c, 'ch1-1', 'cmp-1')
    expect(c.campaignRun?.stageId).toBe('ch1-1')
    const snap1 = makeFinal(c.campaignRun!.match, 1, true)
    expect(enter(c, 'overlap', Math.random, 'cn')).toBe(c)
    const restored = read(makeStore(c))
    expect(restored.campaignRun).toEqual(c.campaignRun)
    restored.campaignRun!.lineup.reverse()
    expect(() => settleCampaign(restored, snap1)).toThrow('阵容')
    const cleared1 = settleCampaign(c, snap1)
    expect(cleared1.missions?.progress).toMatchObject({match:1,wins:1,stages:1})
    expect(cleared1.campaigns?.cleared).toEqual(['ch1-1'])
    expect(cleared1.darkShards).toBe(CAMPAIGN_BY_ID['ch1-1']!.firstClear.darkShards)
    expect(cleared1.coins).toBe(1000 + CAMPAIGN_BY_ID['ch1-1']!.replayCoins + CAMPAIGN_BY_ID['ch1-1']!.firstClear.coins)
    expect(cleared1.stock.basic).toBe(1)
    expect(careerOf(cleared1, 'Life').matches).toBe(1)
    // Idempotent duplicate settle
    expect(settleCampaign(cleared1, snap1)).toBe(cleared1)
    // Unlocks ch1-2!
    expect(isStageUnlocked(cleared1, 'ch1-2')).toBe(true)

    // Replay ch1-1: grants replay coins/XP only, NO duplicate firstClear pack or darkShards!
    const beforeCoins = cleared1.coins!
    const beforeShards = cleared1.darkShards!
    const replayEnter = enterCampaign({ ...cleared1, campaignRun: undefined }, 'ch1-1', 'cmp-2')
    const replayed = settleCampaign(replayEnter, makeFinal(replayEnter.campaignRun!.match, 1, true))
    expect(replayed.missions?.progress).toMatchObject({wins:2,stages:1})
    expect(replayed.darkShards).toBe(beforeShards)
    expect(replayed.stock.basic).toBe(1)
    expect(replayed.coins).toBe(beforeCoins + CAMPAIGN_BY_ID['ch1-1']!.replayCoins)

    // Final stage ch6-4: Dark Matter All-Star BO5!
    const allPrevCleared = CAMPAIGN_STAGES.slice(0, 23).map(s => s.id)
    const endgame = fullClub(2, {
      campaigns: { cleared: allPrevCleared, stars: 23 },
      squad: ['24首尔ZmjjKK', '24首尔Smoggy', '25曼谷CHICHOO', '23东京Boaster', 'MaKo'],
      training: { '24首尔ZmjjKK': { xp: MAX_XP, path: 'strike' } },
      coins: 5000,
      darkShards: 80,
      stock: {},
    })
    const enterFinal = enterCampaign(endgame, 'ch6-4', 'cmp-final')
    expect(enterFinal.campaignRun?.stageId).toBe('ch6-4')
    const m = enterFinal.campaignRun!.match
    const veto = autoCompleteBPVeto(createInitialBPVetoState({ teamA: m.teamA, teamB: m.teamB, bestOf: 5 }))
    expect(veto.bannedMaps).toHaveLength(2)
    expect(new Set(buildAutoMatchDrafts(veto).map(d => d.mapId)).size).toBe(5)
    const wonFinal = settleCampaign(enterFinal, makeFinal(m, 5, true))
    expect(wonFinal.campaigns?.stars).toBe(24)
    expect(wonFinal.darkShards).toBe(80 + 20)
    expect(wonFinal.stock.darkMatter).toBe(1)
    expect(abandonCampaign(wonFinal).campaignRun).toBeUndefined()
  })

  it('Walkout 3.0 黑卡演出、PackPoolModal 黑卡包、MarketDesk、CampaignDesk 与 AceCardModal 正常渲染', () => {
    const club = fullClub(2, {
      darkOwned: ['黑卡·Boaster'],
      result: { pack: 'darkMatter', ids: ['黑卡·Boaster', 'Life', 'whzy'], duplicates: [false, true, true] },
    })
    const walkHtml = renderToStaticMarkup(<Opening pack="darkMatter" club={club} tear={() => {}} finish={() => {}} />)
    expect(walkHtml).toContain('DARK MATTER · 暗物质黑卡 98')
    expect(walkHtml).toContain('walk-dark')

    const poolHtml = renderToStaticMarkup(<PackPoolModal pack="darkMatter" c={club} onInspect={() => {}} onClose={() => {}} />)
    expect(poolHtml).toContain('0.25%')
    expect(poolHtml).not.toContain('1.2%')
    expect(poolHtml).toContain('DARK MATTER')

    const deluxeHtml = renderToStaticMarkup(<PackPoolModal pack="dm_deluxe" c={club} onInspect={() => {}} onClose={() => {}} />)
    expect(deluxeHtml).toContain('0.65%')
    expect(deluxeHtml).toContain('0.08%')
    expect(deluxeHtml).not.toContain('2.5%')

    const aceHtml = renderToStaticMarkup(<AceCardModal c={club} id="黑卡·Boaster" onClose={() => {}} />)
    expect(aceHtml).toContain('暗物质黑卡特权')
    expect(aceHtml).toContain('顶级 IGL 指挥')

    const marketHtml = renderToStaticMarkup(<MarketDesk c={{ ...club, result: undefined }} save={() => true} notify={() => {}} />)
    expect(marketHtml).toContain('转会市场')
    expect(marketHtml).toContain('一口价秒拍')

    const campHtml = renderToStaticMarkup(<CampaignDesk c={{ ...club, result: undefined }} update={() => true} team={() => {}} open={() => {}} notify={() => {}} />)
    expect(campHtml).toContain('传奇战役')
    expect(campHtml).toContain('2023 东京大师赛之路')
  })
})

describe('v5.6.1 战报清理与余卡交易', () => {
  it('战报仅供赛后展示，切页、直接拆包和旧档读入均清除，未完赛仍可续赛', () => {
    const active = enterCampaign(fullClub(), 'ch1-1', 'campaign')
    const done = settleCampaign(active, makeFinal(active.campaignRun!.match, 1))
    expect(clearCampaignReport(active)).toBe(active)
    const store = makeStore(active)
    const report = commit(store, active, done)
    expect(report.campaignRun?.settled?.pack).toBeTruthy()
    expect(JSON.parse(store.getItem(key)!).campaignRun).toBeUndefined()
    expect(read(makeStore(done)).campaignRun).toBeUndefined()
    const left = clearCampaignReport(report)
    expect(left.campaignRun).toBeUndefined()
    expect(left.campaigns).toEqual(done.campaigns)
    const opened = openPack(left, report.campaignRun!.settled!.pack!)
    expect(opened.result).toBeTruthy()
    expect(opened.campaignRun).toBeUndefined()
  })

  it('399 碎片被拒、400+ 碎片在战役、杯赛或旧战报下兑换 Demon1 无比赛误锁且只改变碎片和黑卡收藏', () => {
    const active = enterCampaign(fullClub(), 'ch1-1', 'campaign')
    const done = settleCampaign(active, makeFinal(active.campaignRun!.match, 1))
    const cup = enter(fullClub(), 'cup')
    expect(cup.cup?.status).toBe('active')
    for (const state of [active, done, cup]) {
      const blocked = { ...state, darkShards: 399 }
      expect(canCraftDarkMatter(blocked, '黑卡·Demon1')).toContain('400 碎片')
      expect(craftDarkMatter(blocked, '黑卡·Demon1')).toBe(blocked)

      const c = { ...state, darkShards: 453 }
      const before = structuredClone(c)
      expect(craftDarkMatter(c, '黑卡·Demon1')).toEqual({ ...before, darkShards: 53, darkOwned: ['黑卡·Demon1'] })
    }
  })

  it.each(['24首尔ZmjjKK', '23东京ZmjjKK'])('%s 首发、试阵、杯赛和战役共用本体，锁卡全保护', id => {
    const c = fullClub(2, { squad: [id, 'FengF', 'Lysoar', 'Biank', 'whzy'] })
    const cup = enter(c, 'cup', seeded(1), 'tokyo')
    const active = enterCampaign(c, 'ch1-1', 'campaign')
    expect(cup.cup?.lineup).toContain(id)
    expect(active.campaignRun?.lineup).toContain(id)
    const trial = fullClub(2, { trialBackup: { squad: c.squad, challengeId: 'cn_pride', tour: 'cn' } })
    for (const state of [c, trial, cup, active]) {
      expect(spareCopies(state, id)).toBe(0)
      expect(marketSellableCopies(state, id)).toBe(1)
      const locked = { ...state, locked: [id] }
      const listed = listConsignment(state, id)
      expect(listed.market?.consignments).toHaveLength(1)
      expect(marketSellableCopies({ ...listed, owned: { ...state.owned, [id]: 3 } }, id)).toBe(1)
      for (const sell of [quickSellCard, deductForLiveListing]) {
        expect(sell(locked, id)).toBe(locked)
        expect(sell(listed, id)).toBe(listed)
        const after = sell(state, id)
        expect(after.owned[id]).toBe(1)
        expect(sell(after, id)).toBe(after)
        expect(after.squad).toEqual(state.squad)
        expect(after.trialBackup).toEqual(state.trialBackup)
        expect(after.cup).toEqual(state.cup)
        expect(after.campaignRun).toEqual(state.campaignRun)
      }
    }
  })
})
