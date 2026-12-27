import { describe, expect, it } from 'vitest'
import {
  applySbcSwaps,
  available,
  buildUltimateTeamMatchPayload,
  commit,
  initial,
  key,
  place,
  precheckSbc,
  read,
  solve,
  stageOf,
  submit,
  type Club,
} from './club'
import { abandonCup, enter, settle, type Tour } from './cup'
import {
  buildThemeSquad,
  evaluateThemeChallenges,
  matchesThemeLineup,
  restoreTrialSquad,
  startThemeTrial,
  type ThemeChallengeId,
} from './challenges'
import {
  applyFoil,
  canApplyFoil,
  canExchangeCard,
  careerOf,
  EXCHANGE_LIMIT,
  exchangeCard,
  exchangeStatus,
  MAX_HIGHLIGHTS,
  recordSeriesLegacy,
  spareCopies,
} from './legacy'
import { MAX_XP, peaks, trained } from './development'
import { byGrade, cards, pool } from './pool'
import { attributes } from './roster'

const cnLineup = ['Life', 'FengF', 'Lysoar', 'Biank', 'whzy']

function makeStore(c: Club) {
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

function makeFullClub(copies = 2, overrides: Partial<Club> = {}): Club {
  return {
    ...initial(),
    played: 60,
    wins: 40,
    awayWins: 25,
    laPlusWins: 18,
    titles: 4,
    unlocked: 4,
    shards: 200,
    owned: Object.fromEntries(pool.map(p => [p.id, copies])),
    squad: cnLineup.slice(),
    ...overrides,
  }
}

function makeSnapshot(
  c: Club,
  opts: {
    win?: boolean
    bestOf?: 1 | 3
    teamAScore?: number
    teamBScore?: number
    killsBySlot?: number[]
    deathsBySlot?: number[]
    assistsBySlot?: number[]
    acsBySlot?: number[]
    mvpSlot?: number
    svpSlot?: number
  } = {},
): Parameters<typeof settle>[1] {
  const {
    win = true,
    bestOf = 1,
    teamAScore = win ? 13 : 11,
    teamBScore = win ? 11 : 13,
    killsBySlot = [26, 19, 16, 14, 12],
    deathsBySlot = [14, 15, 16, 16, 17],
    assistsBySlot = [5, 7, 9, 10, 6],
    acsBySlot = [295, 232, 198, 175, 160],
    mvpSlot = 0,
    svpSlot = 0,
  } = opts
  const { id, teamA, teamB } = c.cup!.match
  const rounds = teamAScore + teamBScore
  const playerTotals = teamA.roster.map((p, i) => ({
    playerId: p.id,
    handle: p.name,
    teamSide: 'A' as const,
    agentId: 'jett',
    kills: killsBySlot[i]!,
    deaths: deathsBySlot[i]!,
    assists: assistsBySlot[i]!,
    damageDealt: acsBySlot[i]! * rounds,
    firstKills: i === 0 ? 4 : 1,
    clutchesWon: i === 0 ? 1 : 0,
    roundsPlayed: rounds,
    acsPoints: acsBySlot[i]! * rounds,
    acsRounds: rounds,
  }))
  const enemyTotals = teamB.roster.map((p, i) => ({
    playerId: p.id,
    handle: p.name,
    teamSide: 'B' as const,
    agentId: 'omen',
    kills: 15 - i,
    deaths: 16,
    assists: 4,
    damageDealt: 180 * rounds,
    firstKills: 1,
    clutchesWon: 0,
    roundsPlayed: rounds,
    acsPoints: 180 * rounds,
    acsRounds: rounds,
  }))
  const mvpId = win ? teamA.roster[mvpSlot]!.id : teamB.roster[0]!.id
  const svpId = win ? teamB.roster[0]!.id : teamA.roster[svpSlot]!.id
  const maps: ('haven' | 'bind' | 'sunset')[] = bestOf === 1 ? ['haven'] : ['haven', 'bind']
  return {
    matchId: id,
    teamA,
    teamB,
    phase: 'MATCH_END',
    bo3: {
      seriesId: id,
      bestOf,
      currentMapIndex: maps.length - 1,
      mapOrder: bestOf === 1 ? ['haven'] : ['haven', 'bind', 'sunset'],
      mapScores: [],
      teamAMapsWon: win ? (bestOf === 1 ? 1 : 2) : 0,
      teamBMapsWon: win ? 0 : bestOf === 1 ? 1 : 2,
    },
    seriesTotals: [...playerTotals, ...enemyTotals],
    mapScoreRecords: maps.map(mapId => ({
      mapId,
      teamAScore,
      teamBScore,
      winnerId: win ? teamA.id : teamB.id,
      mvpPlayerId: mvpId,
      playerTotals: [...playerTotals, ...enemyTotals],
      combatAwards: {
        mvpPlayerId: mvpId,
        svpPlayerId: svpId,
        teamMvpPlayerIds: { A: teamA.roster[win ? mvpSlot : svpSlot]!.id, B: teamB.roster[0]!.id },
      },
    })),
  }
}

describe('Beta 2.4 我的王牌（翻面履历 · 纯荣誉零数值膨胀）', () => {
  it('完整完赛记录 K/D/A/MVP/SVP/夺冠、代表战严格封顶 ≤ 3、同 matchId 幂等防重复、退赛不计', () => {
    let c = makeFullClub(2, { squad: cnLineup })
    // Snapshot baseline stats before any legacy records
    const beforeTrained = trained('Life', c.training)
    const beforeAttrs = attributes(beforeTrained, [])

    // 1. Play 5 matches across 2 runs (including a 3-round title run + a loss with SVP + 1 extra win)
    c = enter(c, 'run-a1', () => 0.4, 'cn')
    const r0Snap = makeSnapshot(c, { win: true, killsBySlot: [22, 18, 15, 14, 11], acsBySlot: [260, 210, 190, 170, 150], mvpSlot: 0 })
    c = settle(c, r0Snap)
    // Idempotency: settling same snapshot or calling recordSeriesLegacy again does NOT double-count
    expect(settle(c, r0Snap)).toBe(c)
    const dupLegacy = recordSeriesLegacy(c, c.cup!, r0Snap, true, false, '13 : 11', ['cn_pride'])
    expect(dupLegacy.legacy['Life']!.matches).toBe(1)

    // Round 1 win
    c = settle(c, makeSnapshot(c, { win: true, killsBySlot: [28, 16, 15, 13, 12], acsBySlot: [315, 200, 180, 165, 145], mvpSlot: 0 }))
    // Round 2 championship win
    c = settle(c, makeSnapshot(c, { win: true, killsBySlot: [31, 20, 16, 14, 10], acsBySlot: [340, 220, 185, 170, 140], mvpSlot: 0 }))
    expect(c.cup!.status).toBe('won')
    expect(careerOf(c, 'Life')).toMatchObject({
      matches: 3,
      maps: 3,
      kills: 22 + 28 + 31,
      mvps: 3,
      svps: 0,
      titles: 1,
    })

    // 2. Run 2: narrow loss with SVP on Life -> highlights MUST stay capped at <= 3 and include SVP!
    c = enter(c, 'run-a2', () => 0.4, 'tokyo')
    c = settle(c, makeSnapshot(c, {
      win: false,
      teamAScore: 11,
      teamBScore: 13,
      killsBySlot: [33, 14, 12, 11, 9],
      acsBySlot: [355, 180, 160, 150, 130],
      svpSlot: 0,
    }))
    const lifeCareer = careerOf(c, 'Life')
    expect(lifeCareer.matches).toBe(4)
    expect(lifeCareer.svps).toBe(1)
    expect(lifeCareer.highlights.length).toBeLessThanOrEqual(MAX_HIGHLIGHTS)
    expect(lifeCareer.highlights.length).toBe(3)
    expect(lifeCareer.highlights.some(h => h.result === 'loss' && h.badge === 'SVP')).toBe(true)

    // 3. Dropout MUST NOT increment matches, kills, mvps, or highlights
    c = enter(c, 'run-a3', () => 0.4, 'cn')
    const afterAbandon = abandonCup(c)
    expect(careerOf(afterAbandon, 'Life').matches).toBe(4)
    expect(careerOf(afterAbandon, 'Life').kills).toBe(lifeCareer.kills)

    // 4. Zero stat inflation check: legacy records never change OVR or five stats
    // Only compare with same training (remove training XP gain by comparing with original training)
    expect(trained('Life', c.training)).toEqual(trained('Life', afterAbandon.training))
    const pureHonorClub: Club = { ...makeFullClub(2), legacy: afterAbandon.legacy }
    expect(trained('Life', pureHonorClub.training)).toEqual(beforeTrained)
    expect(attributes(trained('Life', pureHonorClub.training), [])).toEqual(beforeAttrs)
    expect(buildUltimateTeamMatchPayload(pureHonorClub)!.lineup[0]!.ovr).toBe(beforeTrained.ovr)
  })
})

describe('Beta 2.4 传奇主题挑战与一键试阵（5 路径 100% 还原原首发 + 纯荣誉刻印）', () => {
  it('5 类主题合规判定与动态构阵，含以下克上需东京及以上校验', () => {
    const c = makeFullClub(2)
    const themes: ThemeChallengeId[] = ['cn_pride', 'duelist_heaven', 'underdog', 'youth_storm', 'four_regions']
    for (const id of themes) {
      const tour: Tour = id === 'underdog' ? 'tokyo' : 'cn'
      const built = buildThemeSquad(c, id, tour)
      expect(built).not.toBeNull()
      expect(built).toHaveLength(5)
      expect(matchesThemeLineup(c, id, built!, tour)).toBe(true)
    }
    // Underdog must be unavailable on CN tour
    expect(buildThemeSquad(c, 'underdog', 'cn')).toBeNull()
    const evalCn = evaluateThemeChallenges(c, 'cn')
    const underdogCn = evalCn.find(x => x.def.id === 'underdog')!
    expect(underdogCn.playable).toBe(false)
    expect(underdogCn.needsTourSwitch).toBe('tokyo')

    // Missing region gap detection
    const cnOnly = makeFullClub(1, {
      owned: Object.fromEntries(pool.filter(p => p.region === 'CN').map(p => [p.id, 1])),
    })
    const fourRegionsEval = evaluateThemeChallenges(cnOnly, 'cn').find(x => x.def.id === 'four_regions')!
    expect(fourRegionsEval.playable).toBe(false)
    expect(fourRegionsEval.gap).toContain('AMERICAS')
  })

  it('一键试阵备份原首发，并在取消/夺冠/淘汰/退赛/刷新重进 5 种路径 100% 还原原阵，且刻印唯一', () => {
    const originalSquad = ['24首尔ZmjjKK', '23洛杉矶Demon1', '23东京Chronicle', '24首尔Smoggy', 'MaKo']
    const base = makeFullClub(2, { squad: originalSquad })

    // Path 1: Manual cancel (including switching theme trials before canceling!)
    const t1 = startThemeTrial(base, 'youth_storm', 'cn')
    expect(t1.trialBackup?.squad).toEqual(originalSquad)
    expect(t1.squad).not.toEqual(originalSquad)
    const t2 = startThemeTrial(t1, 'four_regions', 'cn')
    // Switching trial MUST preserve the ORIGINAL squad backup!
    expect(t2.trialBackup?.squad).toEqual(originalSquad)
    const canceled = restoreTrialSquad(t2)
    expect(canceled.squad).toEqual(originalSquad)
    expect(canceled.trialBackup).toBeUndefined()

    // Path 2: Championship win restores original squad & grants unique honor stamp
    let winRun = startThemeTrial(base, 'cn_pride', 'cn')
    const trialSquad = winRun.squad.slice()
    winRun = enter(winRun, 'trial-win', () => 0.4, 'cn')
    winRun = settle(winRun, makeSnapshot(winRun, { win: true }))
    expect(winRun.cup!.status).toBe('active')
    expect(winRun.trialBackup?.squad).toEqual(originalSquad) // still backed up mid-cup
    winRun = settle(winRun, makeSnapshot(winRun, { win: true }))
    winRun = settle(winRun, makeSnapshot(winRun, { win: true }))
    expect(winRun.cup!.status).toBe('won')
    expect(winRun.squad).toEqual(originalSquad)
    expect(winRun.trialBackup).toBeUndefined()
    // Every starter in the winning trial squad gets unique 'cn_pride' stamp (deduped across 3 wins!)
    for (const id of trialSquad) {
      const stamps = careerOf(winRun, id).stamps
      expect(stamps).toContain('cn_pride')
      expect(stamps.filter(s => s === 'cn_pride')).toHaveLength(1)
    }

    // Path 3: Elimination restores original squad
    let loseRun = startThemeTrial(base, 'duelist_heaven', 'tokyo')
    loseRun = enter(loseRun, 'trial-out', () => 0.4, 'tokyo')
    loseRun = settle(loseRun, makeSnapshot(loseRun, { win: false }))
    expect(loseRun.cup!.status).toBe('out')
    expect(loseRun.squad).toEqual(originalSquad)
    expect(loseRun.trialBackup).toBeUndefined()

    // Path 4: Manual dropout restores original squad
    let dropRun = startThemeTrial(base, 'underdog', 'tokyo')
    dropRun = enter(dropRun, 'trial-drop', () => 0.4, 'tokyo')
    dropRun = abandonCup(dropRun)
    expect(dropRun.cup!.status).toBe('out')
    expect(dropRun.squad).toEqual(originalSquad)
    expect(dropRun.trialBackup).toBeUndefined()

    // Path 5: Refresh & resume from localStorage -> settle restores original squad
    const store = makeStore(base)
    commit(store, read(store), enter(startThemeTrial(base, 'four_regions', 'tokyo'), 'trial-reload', () => 0.4, 'tokyo'))
    const reloaded = read(store)
    expect(reloaded.trialBackup?.squad).toEqual(originalSquad)
    const settledAfterReload = commit(store, reloaded, settle(reloaded, makeSnapshot(reloaded, { win: false })))
    expect(settledAfterReload.squad).toEqual(originalSquad)
    expect(settledAfterReload.trialBackup).toBeUndefined()
    expect(read(store).squad).toEqual(originalSquad)
  })
})

describe('Beta 2.4 SBC 首发冲突智能预检与一键替补解套', () => {
  it('复现先编队再填 SBC 卡死场景：预检精准定位冲突，显式替补解套后成功提交且严守保护红线', () => {
    // Build a club where only 3 spare cards exist for clutch stage 0 (size 3, avg >= 76):
    // FengF (83, owned 2, bench), Lysoar (82, owned 2, bench), Life (85, owned 2, IN SQUAD!)
    // Plus Biank (81, owned 1, bench) as legal substitute!
    const club: Club = {
      ...initial(),
      played: 20,
      owned: {
        Life: 2,
        FengF: 2,
        Lysoar: 2,
        Biank: 1,
        whzy: 1,
        Knight: 1,
        heybay: 1,
        yosemite: 1,
      },
      squad: ['Life', 'whzy', 'Knight', 'heybay', 'yosemite'],
      locked: [],
    }
    const stage = stageOf(club, 'clutch')!
    // Direct solve fails because Life is in active squad
    expect(solve(club, stage)).toEqual([])

    // Two-stage precheck detects exact starter conflict and proposes Biank -> Life swap without mutating club
    const pre = precheckSbc(club, stage)
    expect(pre.status).toBe('resolvable')
    expect(pre.swaps).toEqual([{ slot: 0, outId: 'Life', inId: 'Biank' }])
    expect(club.squad[0]).toBe('Life') // NEVER silently mutated!

    // Explicit swap unlocks Life and lets SBC solve & submit cleanly
    const swapped = applySbcSwaps(club, pre.swaps)
    expect(swapped.squad[0]).toBe('Biank')
    const filled = solve(swapped, stage)
    expect(filled.sort()).toEqual(['FengF', 'Life', 'Lysoar'])
    const submitted = submit(swapped, 'clutch', 0, filled)
    expect(submitted.progress.clutch).toBe(1)
    expect(submitted.owned['Life']).toBe(1) // last copy preserved!

    // Locked card, last-copy card, and trialBackup card are NEVER unlockable by precheck
    const lockedClub = { ...club, locked: ['Life'] }
    expect(precheckSbc(lockedClub, stage).status).toBe('blocked')

    const lastCopyClub = { ...club, owned: { ...club.owned, Life: 1 } }
    expect(precheckSbc(lastCopyClub, stage).status).toBe('blocked')

    const trialProtectedClub: Club = {
      ...club,
      squad: ['Biank', 'whzy', 'Knight', 'heybay', 'yosemite'],
      trialBackup: { squad: ['Life', 'whzy', 'Knight', 'heybay', 'yosemite'], challengeId: 'cn_pride', tour: 'cn' },
    }
    expect(available(trialProtectedClub, stage, 'Life')).toBe(0)
    expect(precheckSbc(trialProtectedClub, stage).status).toBe('blocked')
  })
})

describe('Beta 2.4 / V5.5 传奇兑换（同档 4 换 1）与满图鉴纪念烫印（96/96）', () => {
  it('严格执行 15/18 与 18/22 阀门、禁止跨档、终身各限 2 次、SBC 限定前置、保护规则与幂等', () => {
    const sCards = byGrade.S.map(p => p.id)
    const ssrCards = byGrade.SSR.map(p => p.id)
    // Pick 2 non-SBC-exclusive S cards to leave missing
    const nonSbcS = sCards.filter(id => !['23洛杉矶Demon1', '24首尔ZmjjKK', '24首尔Smoggy', '25曼谷CHICHOO'].includes(id))
    const missingS1 = nonSbcS[0]!
    const missingS2 = nonSbcS[1]!
    const ownedS16 = sCards.filter(id => id !== missingS1 && id !== missingS2)

    // 1. Below gate (14/18 S, 17/22 SSR) -> rejected
    const belowGate: Club = {
      ...initial(),
      owned: {
        ...Object.fromEntries(ownedS16.slice(0, 14).map(id => [id, 5])),
        ...Object.fromEntries(ssrCards.slice(0, 17).map(id => [id, 5])),
      },
      squad: ['', '', '', '', ''],
    }
    expect(exchangeStatus(belowGate, 'S').unlocked).toBe(false)
    expect(exchangeCard(belowGate, 'S', missingS1, Array(4).fill(ownedS16[0]!))).toBe(belowGate)
    expect(exchangeStatus(belowGate, 'SSR').unlocked).toBe(false)
    expect(exchangeCard(belowGate, 'SSR', ssrCards[20]!, Array(4).fill(ssrCards[0]!))).toBe(belowGate)

    // 2. At gate (15/18 S -> using 16/18, 18/22 SSR)
    const offerS = ownedS16[0]!
    const offerSSR = ssrCards[0]!
    const atGate: Club = {
      ...initial(),
      owned: {
        ...Object.fromEntries(ownedS16.map(id => [id, 6])),
        ...Object.fromEntries(ssrCards.slice(0, 18).map(id => [id, 6])),
      },
      squad: ['', '', '', '', ''],
    }
    // Cross-grade sacrifice or cross-grade target rejected
    expect(canExchangeCard(atGate, 'S', missingS1, [offerS, offerS, offerS, offerSSR])).toBeTruthy()
    expect(exchangeCard(atGate, 'S', ssrCards[20]!, Array(4).fill(offerS))).toBe(atGate)

    // Protection checks: last copy, locked, active squad, trialBackup, active cup
    const onlyFour = { ...atGate, owned: { ...atGate.owned, [offerS]: 4 } }
    expect(spareCopies(onlyFour, offerS)).toBe(3)
    expect(exchangeCard(onlyFour, 'S', missingS1, Array(4).fill(offerS))).toBe(onlyFour)

    const lockedOffer = { ...atGate, locked: [offerS] }
    expect(exchangeCard(lockedOffer, 'S', missingS1, Array(4).fill(offerS))).toBe(lockedOffer)

    const squadOffer = place(atGate, 0, offerS)
    expect(exchangeCard(squadOffer, 'S', missingS1, Array(4).fill(offerS))).toBe(squadOffer)

    const trialOffer: Club = {
      ...atGate,
      trialBackup: { squad: [offerS, '', '', '', ''], challengeId: 'cn_pride', tour: 'cn' },
    }
    expect(exchangeCard(trialOffer, 'S', missingS1, Array(4).fill(offerS))).toBe(trialOffer)

    // Exclusive SBC card blocked until SBC is completed
    const missingDemonClub: Club = {
      ...atGate,
      owned: {
        ...Object.fromEntries(sCards.filter(id => id !== '23洛杉矶Demon1' && id !== missingS1).map(id => [id, 6])),
      },
      progress: { cycle: 0, clutch: 0, demon: 2, king: 0 }, // demon incomplete (2/3)
    }
    expect(canExchangeCard(missingDemonClub, 'S', '23洛杉矶Demon1', Array(4).fill(nonSbcS[2]!))).toContain('专属 SBC')
    expect(exchangeCard(missingDemonClub, 'S', '23洛杉矶Demon1', Array(4).fill(nonSbcS[2]!))).toBe(missingDemonClub)
    const demonDoneClub = { ...missingDemonClub, progress: { ...missingDemonClub.progress, demon: 3 } }
    const exchangedDemon = exchangeCard(demonDoneClub, 'S', '23洛杉矶Demon1', Array(4).fill(nonSbcS[2]!))
    expect(exchangedDemon.owned['23洛杉矶Demon1']).toBe(1)

    // 3. Successful S exchanges up to lifetime cap (2) + duplicate/idempotency check
    const store = makeStore(atGate)
    const ex1 = commit(store, read(store), exchangeCard(atGate, 'S', missingS1, Array(4).fill(offerS)))
    expect(ex1.owned[missingS1]).toBe(1)
    expect(ex1.owned[offerS]).toBe(2)
    expect(ex1.exchanges).toEqual({ S: 1, SSR: 0 })
    // Duplicate click on same target is rejected idempotently
    expect(exchangeCard(ex1, 'S', missingS1, Array(4).fill(ownedS16[1]!))).toBe(ex1)
    // Stale concurrent commit throws
    expect(() => commit(store, atGate, ex1)).toThrow()

    const ex2 = exchangeCard(ex1, 'S', missingS2, Array(4).fill(ownedS16[1]!))
    expect(ex2.exchanges!.S).toBe(EXCHANGE_LIMIT)
    // 3rd S exchange rejected even if another card were missing
    const ex3Check = { ...ex2, owned: { ...ex2.owned, [missingS2]: 0 } }
    expect(canExchangeCard(ex3Check, 'S', missingS2, Array(4).fill(ownedS16[2]!))).toContain('终身限')
    expect(exchangeCard(ex3Check, 'S', missingS2, Array(4).fill(ownedS16[2]!))).toBe(ex3Check)

    // SSR has its own independent 2-use lifetime cap
    const ssrEx1 = exchangeCard(ex2, 'SSR', ssrCards[20]!, Array(4).fill(offerSSR))
    expect(ssrEx1.owned[ssrCards[20]!]).toBe(1)
    expect(ssrEx1.exchanges).toEqual({ S: 2, SSR: 1 })
    const ssrEx2 = exchangeCard(ssrEx1, 'SSR', ssrCards[21]!, Array(4).fill(ssrCards[1]!))
    expect(ssrEx2.exchanges).toEqual({ S: 2, SSR: 2 })
  })

  it('满 96/96 图鉴解锁纪念烫印：消耗 1 张同品质多余副本、零属性变化、完整保留战绩与刻印', () => {
    const base = makeFullClub(2, { squad: ['Life', 'FengF', 'Lysoar', 'Biank', 'whzy'] })
    // Give 24首尔ZmjjKK a real match legacy record & stamp
    const withLegacy: Club = {
      ...base,
      legacy: {
        '24首尔ZmjjKK': {
          matches: 5,
          maps: 7,
          kills: 132,
          deaths: 74,
          assists: 25,
          mvps: 3,
          svps: 1,
          titles: 1,
          stamps: ['cn_pride'],
          highlights: [
            {
              id: 'r1/m1',
              tour: 'seoul',
              map: 'haven',
              score: '2 : 1',
              opponent: '24 EDG',
              k: 45,
              d: 26,
              a: 9,
              acs: 312,
              result: 'win',
              badge: 'MVP',
              at: 1700000000000,
            },
          ],
        },
      },
    }

    // 95/96 blocked
    const notFull = { ...withLegacy, owned: { ...withLegacy.owned, yosemite: 0 } }
    expect(canApplyFoil(notFull, '24首尔ZmjjKK', '23东京Derke')).toContain('96/96')
    expect(applyFoil(notFull, '24首尔ZmjjKK', '23东京Derke')).toBe(notFull)

    // Unplayed card blocked
    expect(canApplyFoil(withLegacy, '23东京Derke', '23东京Boaster')).toContain('已出战或夺冠')

    // Wrong grade cost blocked
    expect(canApplyFoil(withLegacy, '24首尔ZmjjKK', 'Life')).toContain('同品质')

    // Protected cost card (locked / last copy / squad) blocked
    const lockedCost = { ...withLegacy, locked: ['23东京Derke'] }
    expect(applyFoil(lockedCost, '24首尔ZmjjKK', '23东京Derke')).toBe(lockedCost)

    // Valid foil on S card
    const beforeCard = trained('24首尔ZmjjKK', withLegacy.training)
    const foiled = applyFoil(withLegacy, '24首尔ZmjjKK', '23东京Derke')
    expect(foiled.owned['23东京Derke']).toBe(1) // spent 1 spare, preserved last copy
    expect(careerOf(foiled, '24首尔ZmjjKK')).toMatchObject({
      foil: true,
      matches: 5,
      kills: 132,
      titles: 1,
      stamps: ['cn_pride'],
    })
    expect(careerOf(foiled, '24首尔ZmjjKK').highlights).toHaveLength(1)
    // Pure visual: zero stat change!
    expect(trained('24首尔ZmjjKK', foiled.training)).toEqual(beforeCard)
    // Idempotent: cannot foil twice
    expect(applyFoil(foiled, '24首尔ZmjjKK', '23东京Boaster')).toBe(foiled)

    // Peak card can also be foiled with 1 spare S copy
    const peakId = peaks[0]!.id
    const withPeak: Club = {
      ...foiled,
      peaksOwned: [peakId],
      legacy: {
        ...foiled.legacy,
        [peakId]: { ...careerOf(foiled, peakId), matches: 1, maps: 1, titles: 1 },
      },
    }
    const peakFoiled = applyFoil(withPeak, peakId, '23东京Boaster')
    expect(careerOf(peakFoiled, peakId).foil).toBe(true)
    expect(trained(peakId, peakFoiled.training).ovr).toBe(98)
  })
})

describe('Beta 2.4 旧档（Beta 2.3）无损兼容', () => {
  it('缺少 legacy/trialBackup/exchanges 字段的 Beta 2.3 存档可无损读取、写入与升级', () => {
    const beta23Raw = {
      schemaVersion: 1,
      poolVersion: 'ut-beta-20261227-v2',
      economyVersion: 2,
      trainingVersion: 3,
      revision: 7,
      played: 30,
      wins: 20,
      awayWins: 10,
      laPlusWins: 5,
      shards: 90,
      titles: 2,
      unlocked: 2,
      stock: { basic: 1, gold: 1 },
      owned: Object.fromEntries(pool.slice(0, 10).map(p => [p.id, 2])),
      training: { '24首尔ZmjjKK': { xp: MAX_XP, path: 'strike' } },
      peaksOwned: ['巅峰Demon1'],
      peaksFused: ['巅峰Demon1'],
      peak: '巅峰Demon1',
      progress: { cycle: 1, clutch: 1, demon: 0, king: 0 },
      locked: [],
      squad: pool.slice(0, 5).map(p => p.id),
      earned: [],
      muted: false,
    }
    const store = makeStore(beta23Raw as unknown as Club)
    const loaded = read(store)
    expect(loaded.revision).toBe(7)
    expect(careerOf(loaded, '24首尔ZmjjKK')).toMatchObject({ matches: 0, kills: 0, stamps: [], highlights: [] })
    expect(exchangeStatus(loaded, 'S').used).toBe(0)
    commit(store, loaded, { ...loaded, muted: true })
    expect(read(store).revision).toBe(8)
    expect(cards['24首尔ZmjjKK']!.ovr).toBe(96)
  })
})
