import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { autoCompleteBPVeto, buildAutoMatchDrafts, createInitialBPVetoState } from '../engine/BPEngine'
import { MatchSimulator } from '../engine/SimulationLoop'
import { AceCardModal } from './AceCard'
import { commit, initial, key, read, type Club } from './club'
import { enter, format, order, settle, type Tour } from './cup'
import { cardCap, cupShards, cupXp, darkMatter, GRADE_CAP, matchRewards, MAX_XP, milestones, peaks, pinnacle, preview, prismatic, specialize, trained } from './development'
import { morale } from './events'
import { careerOf, EXCHANGE_GATES, exchangeStatus } from './legacy'
import { PackPoolModal } from './PackPoolModal'
import { byGrade, cards, draw, packKeys, packPreview, pool, regions } from './pool'
import { ultimateRating } from './ratings'
import { POOL_VERSION } from './version'
import portraits from './portraits.json'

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

describe('V5.5 第一弹：96 张基础卡池结构、公式与培养零倒退守卫', () => {
  it('四赛区各 24 张、品质分布 R32/SR24/SSR22/S18、零重复 ID、全部严格匹配 OVR 加权公式且新增 S 卡不倒挂', () => {
    expect(pool).toHaveLength(96)
    expect(new Set(pool.map(p => p.id)).size).toBe(96)
    expect(regions.map(r => pool.filter(p => p.region === r).length)).toEqual([24, 24, 24, 24])
    expect(byGrade.R).toHaveLength(32)
    expect(byGrade.SR).toHaveLength(24)
    expect(byGrade.SSR).toHaveLength(22)
    expect(byGrade.S).toHaveLength(18)

    const newCards = pool.filter(p => !Object.prototype.hasOwnProperty.call(portraits, p.id))
    expect(newCards).toHaveLength(36)
    // All 36 new cards are brand-new player faces (distinct from original 60)
    const legacyNames = new Set(pool.filter(p => Object.prototype.hasOwnProperty.call(portraits, p.id)).map(p => p.name))
    expect(newCards.every(c => !legacyNames.has(c.name))).toBe(true)
    expect(new Set(newCards.map(c => c.name)).size).toBe(36)

    for (const c of pool) {
      expect(c.ovr).toBe(ultimateRating(c))
      expect(c.trait.length).toBeGreaterThanOrEqual(4)
      expect(c.trait.length).toBeLessThanOrEqual(6)
    }

    // All new S cards sit firmly at 94-95 (top powerhouse, zero S/SSR inversion)
    const newS = newCards.filter(c => c.grade === 'S')
    const newSSR = newCards.filter(c => c.grade === 'SSR')
    expect(newS).toHaveLength(6)
    expect(newS.every(c => c.ovr >= 94 && c.ovr <= 96 && !!c.event)).toBe(true)
    expect(newSSR.every(c => c.ovr >= 88 && c.ovr <= 91)).toBe(true)
  })

  it('96 张基础卡 × 5 经验档 × 3 路线全量枚举：0 属性回落、0 无效专精、严格守住分品质封顶', () => {
    const fields = ['aim', 'gameSense', 'clutch', 'utility', 'composure'] as const
    const xpTiers = [0, ...milestones] // 5 XP tiers: 0, 150, 450, 1200, 2600
    const routes = [undefined, 'strike', 'support'] as const
    let combinations = 0
    let drops = 0
    let ineffective = 0

    for (const base of pool) {
      const cap = cardCap(base)
      for (const path of routes) {
        let prev = base
        for (const xp of xpTiers) {
          combinations++
          const effectivePath = xp >= milestones[1]! ? path : undefined
          const cur = trained(base.id, { [base.id]: { xp, path: effectivePath } })
          expect(cur.ovr).toBe(ultimateRating(cur))
          if (cur.ovr > cap || cur.ovr < prev.ovr || fields.some(k => cur[k] > 99 || cur[k] < prev[k])) {
            drops++
          }
          if (base.grade === 'R') expect(cur.ovr).toBeLessThanOrEqual(GRADE_CAP.R)
          if (base.grade === 'SR') expect(cur.ovr).toBeLessThanOrEqual(GRADE_CAP.SR)
          if (base.grade === 'S') expect(cur.ovr).toBeLessThanOrEqual(GRADE_CAP.S)
          prev = cur
        }
      }
      // Verify specialization at Lv.2, Lv.3, Lv.4 always produces distinct, non-empty gains for both paths
      for (const xp of milestones.slice(1)) {
        const club: Club = { ...initial(), owned: { [base.id]: 1 }, training: { [base.id]: { xp } } }
        const plainVec = fields.map(k => trained(base.id, club.training)[k]).join(',')
        const strikeClub = specialize(club, base.id, 'strike')
        const supportClub = specialize(club, base.id, 'support')
        const strikePrev = preview(base.id, club.training![base.id]!, 'strike')
        const supportPrev = preview(base.id, club.training![base.id]!, 'support')
        if (!strikePrev.gain || !supportPrev.gain || strikeClub === club || supportClub === club) ineffective++
        const strikeVec = fields.map(k => trained(base.id, strikeClub.training)[k]).join(',')
        const supportVec = fields.map(k => trained(base.id, supportClub.training)[k]).join(',')
        if (new Set([plainVec, strikeVec, supportVec]).size !== 3) ineffective++
      }
    }

    expect(combinations).toBe(96 * 5 * 3)
    expect(drops).toBe(0)
    expect(ineffective).toBe(0)
  })
})

describe('V5.5 第一弹：卡包卡池预览与真实抽卡 10 万次大样本 100% 一致性校验', () => {
  it.each(packKeys)('%s 卡池预览派生数据与 10 万次 draw() 抽样完全一致（含巅峰直出与主题加权）', pack => {
    const pv = packPreview(pack)
    const headlinerAllowed = new Set<string>()
    const fillerAllowed = new Set<string>()
    for (const g of pv.groups) {
      for (const item of g.cards) {
        if (g.headlinerRate > 0) headlinerAllowed.add(item.id)
        if (g.fillerRate > 0) fillerAllowed.add(item.id)
      }
    }

    const N = 100000
    const rand = seeded(20261227 + packKeys.indexOf(pack) * 97)
    let prismHits = 0
    let darkHits = 0
    let peakHits = 0
    let sHits = 0
    let ssrHits = 0
    let srHeadHits = 0
    const cardHits = new Map<string, number>()

    for (let i = 0; i < N; i++) {
      const [hero, f1, f2] = draw(pack, rand)
      if (!headlinerAllowed.has(hero!)) throw Error(pack + ' drew unlisted headliner: ' + hero)
      if (!fillerAllowed.has(f1!) || !fillerAllowed.has(f2!)) throw Error(pack + ' drew unlisted filler')
      cardHits.set(hero!, (cardHits.get(hero!) || 0) + 1)
      if (prismatic(hero!)) prismHits++
      else if (darkMatter(hero!)) darkHits++
      else if (pinnacle(hero!)) peakHits++
      else if (cards[hero!]!.grade === 'S') sHits++
      else if (cards[hero!]!.grade === 'SSR') ssrHits++
      else if (cards[hero!]!.grade === 'SR') srHeadHits++
    }

    if (pv.rates.prism === 0) expect(prismHits).toBe(0)
    else expect(Math.abs(prismHits / N - pv.rates.prism)).toBeLessThan(0.0008)
    if (pv.rates.dark === 0) expect(darkHits).toBe(0)
    else expect(Math.abs(darkHits / N - pv.rates.dark)).toBeLessThan(0.0015)
    if (pv.rates.peak === 0) expect(peakHits).toBe(0)
    else expect(Math.abs(peakHits / N - pv.rates.peak)).toBeLessThan(0.0009)
    expect(Math.abs(sHits / N - pv.rates.S)).toBeLessThan(0.006)
    expect(Math.abs(ssrHits / N - pv.rates.SSR)).toBeLessThan(0.006)
    expect(Math.abs(srHeadHits / N - pv.rates.SR)).toBeLessThan(0.006)

    // Verify featured cards' empirical rates match derived rates
    for (const g of pv.groups) {
      if (g.tier === 'S' || g.tier === 'SSR') {
        for (const item of g.cards.filter(x => x.featured)) {
          const observed = (cardHits.get(item.id) || 0) / N
          expect(Math.abs(observed - item.rate)).toBeLessThan(0.006)
        }
      }
    }
  })

  it('PackPoolModal 与 AceCardModal 正确展示未点亮计数、巅峰彩蛋、主题加权、红卡特权与顶级 IGL 徽章', () => {
    const club: Club = {
      ...initial(),
      owned: { '24首尔ZmjjKK': 2, '23东京Boaster': 1, Life: 3 },
      peaksOwned: [peaks[0]!.id],
    }
    const goldHtml = renderToStaticMarkup(<PackPoolModal pack="gold" c={club} onInspect={() => {}} onClose={() => {}} />)
    expect(goldHtml).toContain('国际赛金包 · 卡池预览')
    expect(goldHtml).toContain('0.15%')
    expect(goldHtml).toContain('98 至尊巅峰')
    expect(goldHtml).toContain('已持有 ×1')
    expect(goldHtml).toContain('未点亮')

    const seoulWinnerHtml = renderToStaticMarkup(<PackPoolModal pack="seoulWinner" c={club} onInspect={() => {}} onClose={() => {}} />)
    expect(seoulWinnerHtml).toContain('主题加权')
    expect(seoulWinnerHtml).toContain('已持有 ×2')

    // S-card + high-IGL card (Boaster: S + IGL 99) displays BOTH badges
    const boasterHtml = renderToStaticMarkup(<AceCardModal c={club} id="23东京Boaster" onClose={() => {}} />)
    expect(boasterHtml).toContain('S 级特权：杯赛本职特工命中 +2% · 培养上限 97（普通 SSR 上限 95）')
    expect(boasterHtml).toContain('顶级 IGL 指挥（不计入面板总评，实战大幅提升全队战术与胜率）')

    // Pure S-card without high IGL (25多伦多Rarga) shows S privilege only
    const rargaHtml = renderToStaticMarkup(<AceCardModal c={club} id="25多伦多Rarga" onClose={() => {}} />)
    expect(rargaHtml).toContain('S 级特权：杯赛本职特工命中 +2% · 培养上限 97（普通 SSR 上限 95）')
    expect(rargaHtml).not.toContain('顶级 IGL 指挥')

    // High-IGL non-S card (valyn: SSR + IGL 96) shows IGL badge without S privilege
    const valynHtml = renderToStaticMarkup(<AceCardModal c={club} id="valyn" onClose={() => {}} />)
    expect(valynHtml).not.toContain('S 级特权')
    expect(valynHtml).toContain('顶级 IGL 指挥（不计入面板总评，实战大幅提升全队战术与胜率）')
  })
})

describe('V5.5 第一弹：国际大赛真 BO5 总决赛专项验证', () => {
  it('五档杯赛赛制表精准匹配：CN 全 BO1，东京 BO1/BO3/BO5，洛杉矶/首尔/全明星 BO3/BO3/BO5', () => {
    const expected: Record<Tour, [1 | 3 | 5, 1 | 3 | 5, 1 | 3 | 5]> = {
      cn: [1, 1, 1],
      tokyo: [1, 3, 5],
      la: [3, 3, 5],
      seoul: [3, 3, 5],
      world: [3, 3, 5],
    }
    for (const tour of order) {
      expect([format(tour, 0), format(tour, 1), format(tour, 2)]).toEqual(expected[tour])
    }
  })

  it('BO5 7 图 2 Ban 5 Pick 零重复选图、3 胜夺冠结算、中断断点续打、防重复发奖幂等及 +25% 经验 / +1 碎片激励', () => {
    const ready: Club = {
      ...initial(),
      played: 40,
      unlocked: 4,
      stock: {},
      owned: Object.fromEntries(pool.map(p => [p.id, 1])),
      training: {
        Life: { xp: MAX_XP, path: 'strike' },
        Biank: { xp: MAX_XP, path: 'strike' },
        Karon: { xp: MAX_XP, path: 'strike' },
      },
      squad: ['24首尔ZmjjKK', '24首尔Smoggy', '24首尔CHICHOO', '24首尔nobody', '24首尔S1Mon'],
    }
    let c = enter(ready, 'bo5-run-1', () => 0.4, 'seoul')
    const playSeries = (club: Club, outcomes: string): Parameters<typeof settle>[1] => {
      const { id, teamA, teamB } = club.cup!.match
      const bo = format(club.cup!.tour!, club.cup!.results.length)
      const veto = autoCompleteBPVeto(createInitialBPVetoState({ teamA, teamB, bestOf: bo, upperBracketAdvantageTeamA: false }))
      expect(veto.completed).toBe(true)
      const drafts = buildAutoMatchDrafts(veto)
      const mapOrder = drafts.map(d => d.mapId)
      expect(mapOrder).toHaveLength(bo)
      expect(new Set(mapOrder).size).toBe(bo)
      if (bo === 5) {
        expect(veto.bannedMaps).toHaveLength(2)
        expect(veto.pickedMaps).toHaveLength(5)
      }
      const aWins = outcomes.split('').filter(x => x === 'A').length
      return {
        matchId: id,
        teamA,
        teamB,
        phase: 'MATCH_END',
        bo3: {
          seriesId: id,
          bestOf: bo,
          currentMapIndex: outcomes.length - 1,
          mapOrder,
          mapScores: [],
          teamAMapsWon: aWins,
          teamBMapsWon: outcomes.length - aWins,
        },
        mapScoreRecords: [...outcomes].map((w, idx) => ({
          mapId: mapOrder[idx]!,
          teamAScore: w === 'A' ? 13 : 10,
          teamBScore: w === 'A' ? 10 : 13,
          winnerId: w === 'A' ? teamA.id : teamB.id,
          mvpPlayerId: teamA.roster[0]!.id,
        })),
      }
    }

    // QF (BO3) + SF (BO3)
    c = settle(c, playSeries(c, 'AA'))
    c = settle(c, playSeries(c, 'ABA'))
    expect(c.cup!.results).toHaveLength(2)
    expect(format('seoul', c.cup!.results.length)).toBe(5)

    // Grand Final (BO5): run native BP + MatchSimulator checkpoint mid-BO5 (after Map 1) + restore + finish
    const gf = c.cup!.match
    const veto = autoCompleteBPVeto(createInitialBPVetoState({
      teamA: gf.teamA,
      teamB: gf.teamB,
      bestOf: 5,
      upperBracketAdvantageTeamA: false,
    }))
    expect(veto.bannedMaps).toHaveLength(2)
    const drafts = buildAutoMatchDrafts(veto)
    const mapOrder = drafts.map(d => d.mapId)
    expect(mapOrder).toHaveLength(5)
    expect(new Set(mapOrder).size).toBe(5)

    const sim = new MatchSimulator({
      matchId: gf.id,
      teamA: gf.teamA,
      teamB: gf.teamB,
      bestOf: 5,
      mapOrder,
      mapDrafts: drafts,
    })
    sim.fastForwardMap()
    const checkpoint = sim.exportSessionState(false)!
    expect(checkpoint.bestOf).toBe(5)
    expect(checkpoint.bo3.currentMapIndex).toBe(1)

    // Verify BO5 morale triggers on Map 5 decider & 2-map match point
    const snapForMorale = sim.getSnapshot()
    snapForMorale.phase = 'BUY_PHASE'
    snapForMorale.round.roundNumber = 1
    snapForMorale.bo3.currentMapIndex = 4
    expect(morale(snapForMorale, 5)).toBe('决胜图')
    snapForMorale.bo3.currentMapIndex = 3
    snapForMorale.bo3.teamAMapsWon = 2
    snapForMorale.teamARounds = 12
    snapForMorale.teamBRounds = 9
    expect(morale(snapForMorale, 5)).toBe('赛点')

    // Restore from checkpoint and fast-forward to completion
    const restored = MatchSimulator.restore(JSON.parse(JSON.stringify(checkpoint)))
    restored.fastForwardMatch()
    const finalSnap = restored.getSnapshot()
    expect(finalSnap.phase).toBe('MATCH_END')
    expect(Math.max(finalSnap.bo3.teamAMapsWon, finalSnap.bo3.teamBMapsWon)).toBe(3)

    // Also test explicit 3-2 BO5 win reward math (+25% XP, +1 champion shard) and idempotency
    const beforeXp = c.training!['24首尔ZmjjKK']!.xp
    const beforeShards = c.shards!
    const winSnap = playSeries(c, 'ABABA')
    const wonClub = settle(c, winSnap)
    expect(wonClub.cup!.status).toBe('won')
    expect(wonClub.cup!.results[2]!.score).toBe('3 : 2')
    const expectedRewards = matchRewards('seoul', true, true, 5)
    expect(expectedRewards.xpGain).toBe(Math.round(cupXp.seoul.win * 1.25))
    expect(expectedRewards.shardGain).toBe(cupShards.seoul.win + cupShards.seoul.title + 1)
    expect(wonClub.training!['24首尔ZmjjKK']!.xp - beforeXp).toBe(expectedRewards.xpGain)
    expect(wonClub.shards! - beforeShards).toBe(expectedRewards.shardGain)
    // Idempotency: re-settling the exact same BO5 snapshot does nothing
    expect(settle(wonClub, winSnap)).toBe(wonClub)
  }, 30000)
})

describe('V5.5 第一弹：v5.4.0（60 卡池 v2）旧档无损升级至 96 卡池 v3 与新兑换阈值守卫', () => {
  it('60 卡旧档全部权益（持卡/培养/碎片/巅峰/王牌履历/刻印/已烫印卡）100% 保留零丢失，兑换阈值同步至 15/18 与 18/22', () => {
    const legacy60Ids = Object.keys(portraits)
    expect(legacy60Ids).toHaveLength(60)
    const oldSave = {
      schemaVersion: 1,
      poolVersion: 'ut-beta-20261227-v2',
      economyVersion: 2,
      trainingVersion: 3,
      revision: 42,
      played: 85,
      wins: 60,
      awayWins: 40,
      laPlusWins: 25,
      shards: 215,
      titles: 6,
      unlocked: 4,
      stock: { gold: 2, elite: 1 },
      gifts: {},
      owned: Object.fromEntries(legacy60Ids.map(id => [id, 2])),
      training: {
        '24首尔ZmjjKK': { xp: MAX_XP, path: 'strike', boost: 60 },
        '23东京Boaster': { xp: 1200, path: 'support', boost: 30 },
      },
      peak: '巅峰Demon1',
      peaksOwned: ['巅峰Demon1'],
      peaksFused: ['巅峰Demon1'],
      progress: { cycle: 3, clutch: 2, demon: 3, king: 3 },
      locked: ['24首尔ZmjjKK'],
      squad: ['巅峰Demon1', '24首尔ZmjjKK', '24首尔Smoggy', '23东京Boaster', 'MaKo'],
      earned: ['首尔之巅', '残局双神'],
      muted: false,
      exchanges: { S: 1, SSR: 0 },
      legacy: {
        '24首尔ZmjjKK': {
          matches: 22,
          maps: 35,
          kills: 520,
          deaths: 310,
          assists: 98,
          mvps: 14,
          svps: 2,
          titles: 4,
          stamps: ['cn_pride', 'duelist_heaven'],
          foil: true,
          highlights: [],
        },
      },
      legacyRecorded: ['r1/m1'],
    }

    const store = makeStore(oldSave)
    const migrated = read(store)
    expect(migrated.poolVersion).toBe(POOL_VERSION)
    expect(migrated.revision).toBe(42)
    expect(migrated.played).toBe(85)
    expect(migrated.shards).toBe(215)
    expect(migrated.peaksOwned).toEqual(['巅峰Demon1'])
    expect(migrated.owned).toEqual(oldSave.owned)
    expect(migrated.training).toEqual(oldSave.training)
    expect(migrated.squad).toEqual(oldSave.squad)
    expect(migrated.exchanges).toEqual({ S: 1, SSR: 0 })
    // Existing foiled card from 60-card era is 100% preserved!
    expect(careerOf(migrated, '24首尔ZmjjKK')).toMatchObject({
      foil: true,
      matches: 22,
      kills: 520,
      titles: 4,
      stamps: ['cn_pride', 'duelist_heaven'],
    })
    // Exchange gates now follow 15/18 (S) and 18/22 (SSR)
    expect(EXCHANGE_GATES).toEqual({ S: 15, SSR: 18 })
    expect(exchangeStatus(migrated, 'S')).toMatchObject({ ownedCount: 12, totalCount: 18, gate: 15, unlocked: false, used: 1, remaining: 1 })
    expect(exchangeStatus(migrated, 'SSR')).toMatchObject({ ownedCount: 13, totalCount: 22, gate: 18, unlocked: false, used: 0, remaining: 2 })

    // Re-committing persists v3 cleanly
    const saved = commit(store, migrated, { ...migrated, muted: true })
    expect(saved.poolVersion).toBe(POOL_VERSION)
    expect(read(store).muted).toBe(true)
  })
})
