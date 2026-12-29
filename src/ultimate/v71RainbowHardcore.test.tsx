import { TEAMS_2026 } from '../data'
import { MatchSimulator } from '../engine/SimulationLoop'
import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { getEffectivePlayerAttributes, getPlayerTraits, hasTrait } from '../engine/TraitModifiers'
import type { Player as EnginePlayer } from '../types'
import { Academy } from './Academy'
import { AceCardModal } from './AceCard'
import { campaignLineupIssue, CAMPAIGN_BY_ID, CAMPAIGN_CHAPTERS, CAMPAIGN_STAGES, buildCampaignFixture, enterCampaign, settleCampaign } from './campaign'
import { buildUltimateTeamMatchPayload, initial, openPack, placeIssue, read, strongestSquad, type Club } from './club'
import { Opening, PhotoMode, Player } from './Collectibles'
import { enter, format, levels, settle, tours } from './cup'
import {
  canCraftDarkMatter,
  canCraftPrismatic,
  craftDarkMatter,
  craftPrismatic,
  DARK_SHARD_COST,
  darkMatter,
  darkMatters,
  HELL_TRIAL_STAGE_IDS,
  ownedDarkMatters,
  ownedPrismatics,
  PRISMATIC_DUP_COINS,
  PRISMATIC_DUP_STARLIGHT,
  PRISMATIC_MIN_DARK_MATTERS,
  PRISMATIC_STARLIGHT_COST,
  prismatic,
  prismaticRequirements,
  prismatics,
} from './development'
import {
  canStartDraft,
  DRAFT_BUDGET,
  DRAFT_DAILY_PAID_LIMIT,
  DRAFT_REROLLS,
  DRAFT_TICKET_COST,
  draftPaidRemaining,
  formatOf,
  prizes,
  rivalRating,
  startDraft,
  vault,
} from './draft'
import { lineupIssue } from './duel/model'
import {
  canListLiveAuctionCard,
  canRefreshMarket,
  generateMarketListings,
  MARKET_DAILY_REFRESH_LIMIT,
  MARKET_DARK_MATTER_RATE,
  MARKET_DARK_PRICE_MAX,
  MARKET_DARK_PRICE_MIN,
  refreshMarket,
  remainingMarketRefreshes,
  settleMarketAfterMatch,
} from './market'
import { marketApiBase } from './marketApi'
import { marketBasePrice, priceRange } from './marketPrice'
import { cards, darkMatterIds, packPreview, packs, pool, prismaticIds, regions } from './pool'
import { agentFitBonusForCard, tactics } from './pressure'
import { ultimateRating } from './ratings'
import { buildSide } from './roster'
import { ECONOMY_VERSION, POOL_VERSION } from './version'

function makeClub(overrides: Partial<Club> = {}): Club {
  return {
    ...initial(),
    coins: 500000,
    played: 60,
    wins: 45,
    unlocked: 4,
    owned: Object.fromEntries(pool.map(p => [p.id, 2])),
    ...overrides,
  }
}

it.each([true,false])('a5cb264 固定种子实况对照，生涯模式 %s，逐人击杀和死亡保持一致',career=>{
  const lineup=['黑卡·Demon1','黑卡·ZmjjKK','黑卡·Chronicle','黑卡·Boaster','黑卡·CHICHOO']
  const [teamA,teamB]=career?TEAMS_2026.slice(0,2):[buildSide('legacy','A',lineup,'A').team,buildSide('legacy','B',lineup,'B').team]
  const sim=new MatchSimulator({matchId:'zero-drift',teamA:teamA!,teamB:teamB!,bestOf:1,mapOrder:['bind'],initialScore:{teamARounds:12,teamBRounds:5,roundNumber:18}})
  sim.setCareerMatchFlag(career)
  sim.fastForwardMatch()
  const s=sim.getSnapshot(),m=s.mapScoreRecords[0]!
  expect([m.teamAScore,m.teamBScore]).toEqual([13,5])
  expect(m.playerTotals!.map(t=>t.kills)).toEqual(career?[0,0,1,3,1,0,1,1,0,0]:[2,0,1,2,0,0,0,2,2,0])
  expect(s.seriesTotals.map(t=>t.deaths)).toEqual(career?[0,0,1,0,1,1,1,1,1,1]:[1,1,0,1,1,1,1,1,1,1])
})

describe('V7.1 暗物质扩充（6→12，四赛区 3/3/3/3）与幻彩永恒（4 张 OVR 100）', () => {
  it('12 张暗物质四大赛区严格 3/3/3/3，全部具备母卡且 400 碎片合成门槛生效', () => {
    expect(darkMatters).toHaveLength(12)
    expect(darkMatterIds).toHaveLength(12)
    for (const r of regions) {
      expect(darkMatters.filter(d => d.region === r)).toHaveLength(3)
    }
    for (const dm of darkMatters) {
      expect(cards[dm.baseId]).toBeDefined()
      expect(dm.ovr).toBe(ultimateRating(dm))
    }
    expect(DARK_SHARD_COST).toBe(400)
    const c = makeClub({ darkShards: 399 })
    expect(canCraftDarkMatter(c, '黑卡·t3xture')).toContain('400')
    expect(craftDarkMatter(c, '黑卡·t3xture')).toBe(c)
    const ok = craftDarkMatter({ ...c, darkShards: 400 }, '黑卡·t3xture')
    expect(ownedDarkMatters(ok)).toContain('黑卡·t3xture')
    expect(ok.darkShards).toBe(0)
  })

  it('4 张幻彩永恒四赛区 × 四位置各 1、OVR 100、纯几何零实拍、不可交易、PvP 禁用', () => {
    expect(prismatics).toHaveLength(4)
    expect(prismaticIds).toEqual(['彩卡·ZmjjKK', '彩卡·Chronicle', '彩卡·TenZ', '彩卡·Meteor'])
    expect(new Set(prismatics.map(p => p.region)).size).toBe(4)
    expect(new Set(prismatics.map(p => p.role)).size).toBe(4)

    for (const pr of prismatics) {
      expect(pr.ovr).toBe(100)
      expect(ultimateRating(pr)).toBe(100)
      expect(pr.traits).toHaveLength(3)
      expect(pr.traits).toContain('big_game')
      expect(pr.image).toBe('pr:' + pr.id)
      // Strictly non-tradable & banned from PvP
      expect(priceRange(pr.id)).toBeNull()
      expect(marketBasePrice(pr.id)).toBe(0)
      expect(canListLiveAuctionCard(makeClub({ prismaticOwned: [pr.id] }), pr.id)).toBeTruthy()
      expect(lineupIssue([pr.id, 'Life', 'FengF', 'Lysoar', 'Biank'], false)).toBeTruthy()
      expect(lineupIssue([pr.id, 'Life', 'FengF', 'Lysoar', 'Biank'], true)).toBeTruthy()
      // Pure geometric even with PhotoMode enabled
      const html = renderToStaticMarkup(
        <PhotoMode.Provider value>
          <Player id={pr.id} />
        </PhotoMode.Provider>,
      )
      expect(html).toContain('ut-prismatic')
      expect(html).toContain('data-prismatic="true"')
      expect(html).not.toMatch(/<img|<source|\/portraits\/|https?:\/\//)
    }

    // Never appears in system market listings
    for (let i = 0; i < 5000; i++) {
      const listings = generateMarketListings(1337 + i * 97, i % 20)
      expect(listings.some(l => Boolean(prismatic(l.cardId)))).toBe(false)
    }
  })

  it('roster.ts buildSide 对 OVR 100 彩卡与 target>=99 彻底无 NaN，TraitModifiers 仅对 rating>=100 解禁 102 与 3 词条且普通卡 100% 零漂移', () => {
    const fourPrism = ['彩卡·ZmjjKK', '彩卡·Chronicle', '彩卡·TenZ', '彩卡·Meteor', '黑卡·Boaster']
    // Test both untargeted (player side) and targeted (target=99.0, 99.5, 100.0)
    for (const target of [undefined, 99, 99.5, 100]) {
      const built = buildSide('t-prism', 'A', fourPrism, '幻彩神殿', target)
      for (const p of built.team.roster) {
        expect(Number.isFinite(p.rating)).toBe(true)
        for (const stat of [p.aim, p.gameSense, p.clutch, p.utility, p.composure]) {
          expect(Number.isFinite(stat)).toBe(true)
          expect(stat).toBeGreaterThanOrEqual(80)
          expect(stat).toBeLessThanOrEqual(102)
        }
      }
      // Prismatic card keeps 101+ stats in buildSide
      expect(built.team.roster[0]!.aim).toBeGreaterThanOrEqual(100)
    }

    // TraitModifiers: ordinary <100 player strictly stays capped at 99 & 2 traits (zero drift!)
    const ordinary: EnginePlayer = {
      id: 'career-1',
      teamId: 't1',
      role: 'Duelist',
      name: 'Ordinary',
      handle: 'Ordinary',
      nationality: 'CN',
      rating: 97,
      aim: 98,
      gameSense: 97,
      clutch: 98,
      utility: 95,
      composure: 98,
      traits: ['entry_aggro', 'big_game', 'clutch_master'],
      agentPool: ['jett'],
    }
    expect(getPlayerTraits(ordinary)).toEqual(['entry_aggro', 'big_game'])
    expect(hasTrait(ordinary, 'clutch_master')).toBe(false)
    const ordEff = getEffectivePlayerAttributes(ordinary, { roundNumber: 25, teamAScore: 12, teamBScore: 12, isHighStakesMatch: true })
    expect(ordEff.aim).toBe(99)
    expect(ordEff.clutch).toBe(99)

    // Prismatic rating >= 100 unlocks up to 102 & all 3 traits!
    const prismPlayer: EnginePlayer = {
      ...ordinary,
      id: 'prism-1', utPrismatic: true,
      rating: 100,
      aim: 101,
      clutch: 101,
      composure: 101,
    }
    expect(getPlayerTraits({ ...ordinary, rating: 100 })).toHaveLength(2)
    expect(getPlayerTraits(prismPlayer)).toEqual(['entry_aggro', 'big_game', 'clutch_master'])
    expect(hasTrait(prismPlayer, 'clutch_master')).toBe(true)
    const prismEff = getEffectivePlayerAttributes(prismPlayer, { roundNumber: 25, teamAScore: 12, teamBScore: 12, isHighStakesMatch: true })
    expect(prismEff.aim).toBe(102)
    expect(prismEff.clutch).toBe(102)
    expect(prismEff.composure).toBe(102)
  })

  it('幻彩永恒荣耀铸造严格校验四重前置条件，且豪华包 0.08% 直出与重复补偿正确', () => {
    const baseClub = makeClub({
      darkOwned: ['黑卡·ZmjjKK', '黑卡·Chronicle', '黑卡·TenZ', '黑卡·Meteor', '黑卡·Boaster'], // only 5 < 6
      campaigns: { cleared: [...HELL_TRIAL_STAGE_IDS], stars: 28 },
      prismaticShards: PRISMATIC_STARLIGHT_COST,
    })
    // Fails: < 6 dark matters
    expect(canCraftPrismatic(baseClub, '彩卡·ZmjjKK')).toContain('至少 ' + PRISMATIC_MIN_DARK_MATTERS)
    expect(craftPrismatic(baseClub, '彩卡·ZmjjKK')).toBe(baseClub)

    // Fails: missing corresponding dark matter
    const sixWrongDm = { ...baseClub, darkOwned: ['黑卡·Demon1', '黑卡·aspas', '黑卡·Chronicle', '黑卡·Boaster', '黑卡·CHICHOO', '黑卡·Leo'] }
    expect(canCraftPrismatic(sixWrongDm, '彩卡·ZmjjKK')).toContain('黑卡·ZmjjKK')

    // Fails: missing Chapter 7 clear
    const sixDmNoHell = {
      ...baseClub,
      darkOwned: [...baseClub.darkOwned!, '黑卡·Demon1'],
      campaigns: { cleared: ['ch7-1', 'ch7-2', 'ch7-3'], stars: 27 },
    }
    expect(canCraftPrismatic(sixDmNoHell, '彩卡·ZmjjKK')).toContain('炼狱试炼')

    // Fails: 99 starlight
    const shortStar = { ...baseClub, darkOwned: [...baseClub.darkOwned!, '黑卡·Demon1'], prismaticShards: 99 }
    expect(canCraftPrismatic(shortStar, '彩卡·ZmjjKK')).toContain('100 枚')

    // All 4 satisfied -> crafts cleanly!
    const ready = { ...shortStar, prismaticShards: 120 }
    expect(prismaticRequirements(ready, '彩卡·ZmjjKK').every(([, cur, goal]) => cur >= goal)).toBe(true)
    const crafted = craftPrismatic(ready, '彩卡·ZmjjKK')
    expect(ownedPrismatics(crafted)).toEqual(['彩卡·ZmjjKK'])
    expect(crafted.prismaticShards).toBe(20)

    // Single-player placement & strongestSquad prioritize Prismatic, enforcing same-name exclusion
    const auto = strongestSquad(crafted)
    expect(auto.squad).toContain('彩卡·ZmjjKK')
    expect(placeIssue(auto, 1, '黑卡·ZmjjKK')).toContain('同一选手只能上场一个版本')
    expect(buildUltimateTeamMatchPayload(auto)).not.toBeNull()

    // dm_deluxe 0.08% direct pull & duplicate compensation (+35 starlight + 5000 VC)
    const packClub = makeClub({ stock: { dm_deluxe: 2 }, gifts: {}, coins: 1000, prismaticShards: 10 })
    const p1 = openPack(packClub, 'dm_deluxe', () => 0.0001)
    expect(prismatic(p1.result!.ids[0]!)).toBeTruthy()
    expect(ownedPrismatics(p1)).toHaveLength(1)
    const p2 = openPack({ ...p1, result: undefined }, 'dm_deluxe', () => 0.0001)
    expect(p2.result!.duplicates[0]).toBe(true)
    expect(p2.result!.prismaticCompensation).toEqual({
      id: p1.result!.ids[0],
      starlight: PRISMATIC_DUP_STARLIGHT,
      coins: PRISMATIC_DUP_COINS,
    })
    expect(p2.prismaticShards).toBe(10 + PRISMATIC_DUP_STARLIGHT)
    expect(p2.coins).toBe(1000 + PRISMATIC_DUP_COINS)
  })
})

describe('V7.1 封堵速刷漏洞：选秀 3.0 + 五连 0.05% + 系统货架每日限 5 刷 + 炼狱第 7 章 + 存档迁移', () => {
  it('掠夺选秀参数重校：13 币 / 1 重摇 / 3,000 VC 每日限 3 付费 / AI 84→98 / R4-R5 双 BO3 / 2 败清零 / 5 胜无黑卡包', () => {
    expect(DRAFT_BUDGET).toBe(13)
    expect(DRAFT_REROLLS).toBe(1)
    expect(DRAFT_TICKET_COST).toBe(3000)
    expect(DRAFT_DAILY_PAID_LIMIT).toBe(3)
    expect(prizes[5]!.pack).toBe('legend')
    expect(prizes[5]!.shards).toBe(10)
    expect(prizes[5]!.starlight).toBe(3)

    const day = 'Tue Dec 29 2026'
    let c = makeClub({ coins: 50000, ticketDay: day })
    expect(draftPaidRemaining(c, day)).toBe(3)
    for (let i = 0; i < 3; i++) {
      c = startDraft(c, day)
      expect(c.draft!.budget).toBe(13)
      expect(c.draft!.rerolls).toBe(1)
      // Prismatic must NEVER appear in draft offers
      expect(c.draft!.options.some(id => Boolean(prismatic(id)))).toBe(false)
      c = { ...c, draft: { ...c.draft!, phase: 'end' } }
    }
    expect(draftPaidRemaining(c, day)).toBe(0)
    expect(canStartDraft(c, day)).toContain('3/3')
    expect(startDraft(c, day)).toBe(c)
    // Next day resets
    expect(draftPaidRemaining(c, 'Wed Dec 30 2026')).toBe(3)

    // Rival OVR curve & R4/R5 BO3
    const dBase = startDraft(makeClub(), 'Thu Dec 31 2026').draft!
    expect([0, 1, 2, 3, 4].map(wins => rivalRating({ ...dBase, wins }))).toEqual([84, 88, 92, 95, 98])
    expect([0, 1, 2, 3, 4].map(wins => formatOf({ ...dBase, wins }))).toEqual([1, 1, 1, 3, 3])

    // 2 losses busted -> 0 VC, 0 shards, 0 starlight, keeps base pack
    const busted = vault({ ...dBase, wins: 4, bounty: { coins: 1200, shards: 8, gold: 2, league: 2 } }, true)
    expect(busted).toEqual({ coins: 0, shards: 0, starlight: 0, gold: 0, league: 0, pack: 'basic' })
  })

  it('系统货架每日限手动刷新 5 次，五连精选礼盒 0.05% 黑卡，4313/4314 静态离线兜底', () => {
    expect(MARKET_DAILY_REFRESH_LIMIT).toBe(5)
    expect(MARKET_DARK_MATTER_RATE).toBe(0.0025)
    expect(MARKET_DARK_PRICE_MIN).toBe(180000)
    expect(MARKET_DARK_PRICE_MAX).toBe(240000)
    expect(packs.deluxe_box.dark).toBe(0.0005)
    expect(packPreview('deluxe_box').rates.dark).toBe(0.0005)

    const day = 'Tue Dec 29 2026'
    let c = makeClub({ coins: 10000 })
    for (let i = 0; i < 5; i++) {
      expect(remainingMarketRefreshes(c, day)).toBe(5 - i)
      c = refreshMarket(c, 100 + i, day)
    }
    expect(remainingMarketRefreshes(c, day)).toBe(0)
    expect(canRefreshMarket(c, day)).toContain('5/5')
    expect(refreshMarket(c, 999, day)).toBe(c)
    const after = settleMarketAfterMatch({...c, played: 90})
    expect(remainingMarketRefreshes(after, day)).toBe(0)
    expect(refreshMarket(after, 1001, day)).toBe(after)
    // Next day resets cleanly
    expect(remainingMarketRefreshes(c, 'Wed Dec 30 2026')).toBe(5)

    // 4313 / 4314 static offline fallback
    expect(marketApiBase({ hostname: '127.0.0.1', port: '4313', protocol: 'http:' })).toBeNull()
    expect(marketApiBase({ hostname: '127.0.0.1', port: '4314', protocol: 'http:' })).toBeNull()
  })

  it('三档本职特工命中（+2%/+5%/+8%）与永恒光环、世界全明星 98.8 夺冠 +4 星辉、第 7 章炼狱 BO5 首通 +32 / 重玩 +2 星辉', () => {
    expect(agentFitBonusForCard('24首尔ZmjjKK')).toBe(0.02)
    expect(agentFitBonusForCard('巅峰Demon1')).toBe(0.05)
    expect(agentFitBonusForCard('黑卡·ZmjjKK')).toBe(0.05)
    expect(agentFitBonusForCard('彩卡·ZmjjKK')).toBe(0.08)
    expect(levels.world[2]).toBe(98.8)
    expect(tours.world.field[2]!.ids.every(id => Boolean(darkMatter(id)))).toBe(true)

    // Prismatic Eternal Aura boosts teamAStyleRating by +4 on key rounds
    const ch74 = CAMPAIGN_BY_ID['ch7-4']!
    expect(ch74.enemyOvr).toBe(100)
    expect(campaignLineupIssue([...prismaticIds,'黑卡·Boaster'], ch74)).toBe('')
    const trials = CAMPAIGN_STAGES.filter(s => s.chapter === 7)
    expect(trials.map(s => s.enemyOvr)).toEqual([99,99.3,99.7,100])
    expect(trials.every(s => s.bestOf === 5 && s.replayStarlight === 2)).toBe(true)
    expect(trials.reduce((sum,s) => sum + s.firstClear.prismaticShards!,0)).toBe(32)
    expect(ch74.bestOf).toBe(5)
    const match = buildCampaignFixture('hell-1', ch74, ['彩卡·ZmjjKK', '黑卡·Chronicle', '黑卡·Boaster', '黑卡·Meteor', '黑卡·TenZ'])
    const rules = tactics('world', 2, undefined, match)
    const frame = {
      players: [
        { playerId: match.teamA.roster[0]!.id, agentId: 'jett' },
        { playerId: match.teamB.roster[0]!.id, agentId: 'jett' },
      ],
      playerAgentFitBonus: {},
      teamAScore: 11,
      teamBScore: 10,
      teamAStyleRating: 99,
      teamBStyleRating: 100,
    } as unknown as Parameters<typeof rules.contact>[0]
    rules.contact(frame, { bestOf: 5, currentMapIndex: 0 } as Parameters<typeof rules.contact>[1])
    expect(frame.playerAgentFitBonus![match.teamA.roster[0]!.id]).toBeCloseTo(0.08)
    expect(frame.playerAgentFitBonus![match.teamB.roster[0]!.id]).toBeCloseTo(0.08)
    expect(frame.teamAStyleRating).toBe(103) // +4 Eternal Aura
    expect(frame.teamBStyleRating).toBe(106) // +2 世界决赛风格与 +4 永恒光环
    const campaignFrame = { ...frame, teamBStyleRating: 100 }
    tactics('world', 2, undefined, match, true).contact(campaignFrame, { bestOf: 5, currentMapIndex: 0 } as Parameters<typeof rules.contact>[1])
    expect(campaignFrame.teamBStyleRating).toBe(110) // 战役首领保留 +6 与 +4 永恒光环

    // Chapter 7 replay grants +2 starlight
    const ch7Cleared = makeClub({
      campaigns: { cleared: CAMPAIGN_STAGES.map(s => s.id), stars: 28 },
      darkOwned: [...darkMatterIds],
      squad: ['黑卡·Demon1', '黑卡·ZmjjKK', '黑卡·Chronicle', '黑卡·Boaster', '黑卡·CHICHOO'],
      prismaticShards: 10,
    })
    const entered = enterCampaign(ch7Cleared, 'ch7-4', 'hell-replay')
    const m = entered.campaignRun!.match
    const wonReplay = settleCampaign(entered, {
      matchId: m.id,
      teamA: m.teamA,
      teamB: m.teamB,
      phase: 'MATCH_END',
      bo3: { seriesId: m.id, bestOf: 5, currentMapIndex: 2, mapOrder: ['haven', 'bind', 'sunset', 'lotus', 'abyss'], mapScores: [], teamAMapsWon: 3, teamBMapsWon: 0 },
      mapScoreRecords: (['haven', 'bind', 'sunset'] as const).map(mapId => ({
        mapId,
        teamAScore: 13,
        teamBScore: 10,
        winnerId: m.teamA.id,
        mvpPlayerId: m.teamA.roster[0]!.id,
      })),
    })
    expect(wonReplay.prismaticShards).toBe(12)

    // World cup championship grants +4 starlight
    let wc = enter(makeClub({ training: Object.fromEntries(pool.slice(0,3).map(p=>[p.id,{xp:9999}])), darkOwned: [...darkMatterIds], squad: ['黑卡·Demon1', '黑卡·ZmjjKK', '黑卡·Chronicle', '黑卡·Boaster', '黑卡·CHICHOO'], prismaticShards: 5 }), 'wc-1', () => 0.4, 'world')
    for (let r = 0; r < 3; r++) {
      const cm = wc.cup!.match
      const bo = format('world', r)
      const needed = Math.ceil(bo / 2)
      const maps = (['haven', 'bind', 'sunset', 'lotus', 'abyss'] as const).slice(0, bo)
      wc = settle(wc, {
        matchId: cm.id,
        teamA: cm.teamA,
        teamB: cm.teamB,
        phase: 'MATCH_END',
        bo3: { seriesId: cm.id, bestOf: bo, currentMapIndex: needed - 1, mapOrder: [...maps], mapScores: [], teamAMapsWon: needed, teamBMapsWon: 0 },
        mapScoreRecords: maps.slice(0, needed).map(mapId => ({
          mapId,
          teamAScore: 13,
          teamBScore: 9,
          winnerId: cm.teamA.id,
          mvpPlayerId: cm.teamA.roster[0]!.id,
        })),
      })
    }
    expect(wc.prismaticShards).toBe(9)
    expect(CAMPAIGN_CHAPTERS).toHaveLength(7)
    expect(CAMPAIGN_STAGES).toHaveLength(28)
  })

  it.each(['ut-beta-20261227-v2',POOL_VERSION])('旧池 %s 保留 6 黑卡、24 关、图熟与进化数据', poolVersion => {
    const saved = makeClub({poolVersion, economyVersion:2, darkOwned:darkMatterIds.slice(0,6), darkShards:259,
      campaigns:{cleared:CAMPAIGN_STAGES.slice(0,24).map(s=>s.id),stars:24},
      training:{Life:{xp:600,evo:{stage:2,wins:3,series:true}}}, evoTarget:'Life',
      mapMastery:{...initial().mapMastery!,haven:92}, coins:57482})
    const migrated = read({getItem:()=>JSON.stringify(saved)} as unknown as Storage)
    for(const k of ['coins','training','evoTarget','darkOwned','darkShards','campaigns','mapMastery'] as const)
      expect(migrated[k]).toEqual(saved[k])
    expect(migrated.economyVersion).toBe(3)
    expect(migrated.poolVersion).toBe(POOL_VERSION)
  })

  it('旧档 v2/v3（含 economyVersion=2）无损迁移至 economyVersion=3，保留全部暗物质/碎片/EVO/战役，且 Walkout 4.0 与幻彩神殿正常渲染', () => {
    const oldSave = {
      schemaVersion: 1,
      poolVersion: POOL_VERSION,
      economyVersion: 2,
      trainingVersion: 3,
      revision: 88,
      played: 50,
      wins: 38,
      shards: 120,
      darkShards: 210,
      darkOwned: ['黑卡·Demon1', '黑卡·ZmjjKK'],
      coins: 45000,
      stock: { gold: 2 },
      owned: { '24首尔ZmjjKK': 2, Life: 1 },
      training: { Life: { xp: 600, evo: { stage: 2, wins: 3, series: true } } },
      evoTarget: 'Life',
      campaigns: { cleared: ['ch1-1', 'ch6-4'], stars: 2 },
      progress: { cycle: 1, clutch: 2, demon: 3, king: 3 },
      locked: ['24首尔ZmjjKK'],
      squad: ['黑卡·Demon1', '黑卡·ZmjjKK', 'Life', '', ''],
      earned: ['首尔之巅'],
      muted: false,
    }
    const raw = JSON.stringify(oldSave)
    const migrated = read({ getItem: () => raw } as unknown as Storage)
    expect(migrated.poolVersion).toBe(POOL_VERSION)
    expect(migrated.economyVersion).toBe(ECONOMY_VERSION)
    expect(migrated.darkOwned).toEqual(['黑卡·Demon1', '黑卡·ZmjjKK'])
    expect(migrated.darkShards).toBe(210)
    expect(migrated.evoTarget).toBe('Life')
    expect(migrated.campaigns?.cleared).toEqual(['ch1-1', 'ch6-4'])
    expect(migrated.prismaticOwned).toEqual([])
    expect(migrated.prismaticShards).toBe(0)

    // Render Walkout 4.0 + AceCardModal + Academy Prismatic tab
    const demoClub = makeClub({
      prismaticOwned: ['彩卡·ZmjjKK'],
      result: { pack: 'dm_deluxe', ids: ['彩卡·ZmjjKK', '24首尔ZmjjKK', 'Life'], duplicates: [false, true, true] },
    })
    const walkHtml = renderToStaticMarkup(<Opening pack="dm_deluxe" club={demoClub} tear={() => {}} finish={() => {}} />)
    expect(walkHtml).toContain('walk-prism')
    expect(walkHtml).toContain('PRISMATIC ETERNAL · 幻彩永恒 100')
    expect(walkHtml).toContain('ut-beam-l')
    expect(walkHtml).toContain('ut-shockwave-2')

    const aceHtml = renderToStaticMarkup(<AceCardModal c={{ ...demoClub, result: undefined }} id="彩卡·ZmjjKK" onClose={() => {}} />)
    expect(aceHtml).toContain('幻彩永恒特权')
    expect(aceHtml).toContain('+8%')

    const acadHtml = renderToStaticMarkup(<Academy c={{ ...demoClub, result: undefined }} save={() => true} notify={() => {}} team={() => {}} cup={() => {}} />)
    expect(acadHtml).toContain('幻彩神殿')
    expect(acadHtml).toContain('1/4')
  })
})
