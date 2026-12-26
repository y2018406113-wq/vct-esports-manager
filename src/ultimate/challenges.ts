import type { Club } from './club'
import { activeBonds } from './club'
import { canEnterTour, type Tour } from './cup'
import { edition, held, ownedPeaks, pinnacle, trained } from './development'
import { cnIssue } from './eligibility'
import { pool, regions, type Card } from './pool'

export type ThemeChallengeId = 'cn_pride' | 'duelist_heaven' | 'underdog' | 'youth_storm' | 'four_regions'

export interface TrialBackup {
  squad: string[]
  challengeId: ThemeChallengeId
  tour: Tour
}

export interface ThemeChallengeDef {
  id: ThemeChallengeId
  name: string
  tag: string
  summary: string
  rule: string
  minTour?: Tour
}

export const THEME_CHALLENGES: readonly ThemeChallengeDef[] = [
  {
    id: 'cn_pride',
    name: '国产之光',
    tag: 'CN GLORY',
    summary: '首发至少 3 名 CN 赛区选手，并赢下本届至少 1 场系列赛',
    rule: 'CN 选手 ≥ 3',
  },
  {
    id: 'duelist_heaven',
    name: '枪男天堂',
    tag: 'DUELIST STORM',
    summary: '首发含至少 2 名决斗位选手，以高强度进攻拿下系列赛胜利',
    rule: '决斗位 ≥ 2',
  },
  {
    id: 'underdog',
    name: '以下克上',
    tag: 'GIANT SLAYER',
    summary: '首发均评 ≤ 88，在东京大师赛及以上击败强敌',
    rule: '均评 ≤ 88 · 东京及以上',
    minTour: 'tokyo',
  },
  {
    id: 'youth_storm',
    name: '青春风暴',
    tag: 'YOUTH STORM',
    summary: '首发至少包含 3 张 R/SR 品质选手并赢下系列赛',
    rule: 'R/SR 品质 ≥ 3',
  },
  {
    id: 'four_regions',
    name: '四海同盟',
    tag: 'GLOBAL ALLIANCE',
    summary: '首发同时涵盖 CN / AMERICAS / EMEA / PACIFIC 四大赛区各至少 1 人',
    rule: '四大赛区全覆盖',
  },
] as const

export const THEME_BY_ID: Record<ThemeChallengeId, ThemeChallengeDef> = Object.fromEntries(
  THEME_CHALLENGES.map(item => [item.id, item]),
) as Record<ThemeChallengeId, ThemeChallengeDef>

export function avgBaseOvr(ids: string[]): number {
  return ids.reduce((sum, id) => sum + (edition(id)?.ovr || 0), 0) / 5
}

export function avgTrainedOvr(c: Club, ids: string[]): number {
  return ids.reduce((sum, id) => sum + (trained(id, c.training)?.ovr || 0), 0) / 5
}

export function isValidLineup(ids: string[], tour?: Tour): boolean {
  if (ids.length !== 5) return false
  const resolved = ids.map(id => edition(id))
  if (resolved.some(p => !p)) return false
  if (new Set(resolved.map(p => p!.name)).size !== 5) return false
  if (ids.filter(id => !!pinnacle(id)).length > 1) return false
  if (tour === 'cn' && cnIssue(ids)) return false
  return true
}

export function matchesThemeLineup(c: Club, id: ThemeChallengeId, lineup: string[], tour?: Tour): boolean {
  if (!isValidLineup(lineup, tour)) return false
  const cardsList = lineup.map(cid => edition(cid)!)
  if (id === 'cn_pride') {
    return cardsList.filter(p => p.region === 'CN').length >= 3
  }
  if (id === 'duelist_heaven') {
    return cardsList.filter(p => p.role === '决斗').length >= 2
  }
  if (id === 'underdog') {
    if (tour === 'cn') return false
    return avgTrainedOvr(c, lineup) <= 88 && avgBaseOvr(lineup) <= 88
  }
  if (id === 'youth_storm') {
    return cardsList.filter(p => p.grade === 'R' || p.grade === 'SR').length >= 3
  }
  if (id === 'four_regions') {
    return new Set(cardsList.map(p => p.region)).size === 4
  }
  return false
}

export function earnedThemeStamps(c: Club, lineup: string[], tour: Tour, won: boolean): ThemeChallengeId[] {
  if (!won) return []
  return THEME_CHALLENGES
    .filter(ch => {
      if (ch.minTour === 'tokyo' && tour === 'cn') return false
      return matchesThemeLineup(c, ch.id, lineup, tour)
    })
    .map(ch => ch.id)
}

interface Candidate {
  id: string
  card: Card
  trainedOvr: number
  isPeak: boolean
}

function heldCandidatesByPlayer(c: Club): Candidate[][] {
  const byName = new Map<string, Candidate[]>()
  const push = (id: string) => {
    const card = edition(id)
    if (!card) return
    const trainedOvr = trained(id, c.training).ovr
    const list = byName.get(card.name) || []
    list.push({ id, card, trainedOvr, isPeak: !!pinnacle(id) })
    byName.set(card.name, list)
  }
  for (const p of pool) {
    if ((c.owned[p.id] || 0) > 0) push(p.id)
  }
  for (const pid of ownedPeaks(c)) {
    push(pid)
  }
  // Keep deterministic order: highest trainedOvr first within each player group
  return [...byName.values()].map(group =>
    group.sort((a, b) => b.trainedOvr - a.trainedOvr || b.card.ovr - a.card.ovr || a.id.localeCompare(b.id)),
  )
}

/**
 * Finds the strongest legal 5-player trial squad for a given theme challenge and tour.
 * Respects: distinct players, held cards, max 1 peak card, CN tour constraints (avg<=84 & S<=1), and theme rule.
 */
export function buildThemeSquad(c: Club, challengeId: ThemeChallengeId, tour: Tour): string[] | null {
  if (challengeId === 'underdog' && tour === 'cn') return null
  const groups = heldCandidatesByPlayer(c)
  if (groups.length < 5) return null

  const needCnCap = tour === 'cn'
  const needUnderdog = challengeId === 'underdog'
  const maxBaseSum = needCnCap ? 420 : needUnderdog ? 440 : 9999
  const maxTrainedSum = needUnderdog ? 440 : 9999

  // For each player group, keep candidates that are non-dominated for the current theme/tour constraints.
  // Since almost all players have 1 card (and at most 2-3 versions), keeping all versions per player is tiny.
  // Order groups so theme-qualifying players come first, then by best/lowest OVR depending on cap.
  const qualifies = (cand: Candidate): boolean => {
    if (challengeId === 'cn_pride') return cand.card.region === 'CN'
    if (challengeId === 'duelist_heaven') return cand.card.role === '决斗'
    if (challengeId === 'youth_storm') return cand.card.grade === 'R' || cand.card.grade === 'SR'
    return true
  }

  // Sort groups to find strong valid solutions immediately for branch-and-bound pruning.
  const orderedGroups = groups.slice().sort((a, b) => {
    const qa = a.some(qualifies) ? 1 : 0
    const qb = b.some(qualifies) ? 1 : 0
    if (qa !== qb && challengeId !== 'four_regions' && !needUnderdog) return qb - qa
    const ovrA = needCnCap || needUnderdog ? Math.min(...a.map(x => x.trainedOvr)) : Math.max(...a.map(x => x.trainedOvr))
    const ovrB = needCnCap || needUnderdog ? Math.min(...b.map(x => x.trainedOvr)) : Math.max(...b.map(x => x.trainedOvr))
    return needCnCap || needUnderdog ? ovrA - ovrB : ovrB - ovrA
  })

  // Precompute suffix upper/lower bounds for fast exact branch-and-bound.
  const n = orderedGroups.length
  const groupMinBase = orderedGroups.map(g => Math.min(...g.map(x => x.card.ovr)))
  const groupMinTrained = orderedGroups.map(g => Math.min(...g.map(x => x.trainedOvr)))
  const groupMaxTrained = orderedGroups.map(g => Math.max(...g.map(x => x.trainedOvr)))
  const groupCanCn = orderedGroups.map(g => g.some(x => x.card.region === 'CN') ? 1 : 0)
  const groupCanDuel = orderedGroups.map(g => g.some(x => x.card.role === '决斗') ? 1 : 0)
  const groupCanYouth = orderedGroups.map(g => g.some(x => x.card.grade === 'R' || x.card.grade === 'SR') ? 1 : 0)
  const groupRegionMask = orderedGroups.map(g => {
    let m = 0
    for (const x of g) m |= 1 << regions.indexOf(x.card.region)
    return m
  })

  // Suffix bounds
  const sufMinBase: number[][] = Array.from({ length: n + 1 }, () => [0, 0, 0, 0, 0, 0])
  const sufMinTrained: number[][] = Array.from({ length: n + 1 }, () => [0, 0, 0, 0, 0, 0])
  const sufMaxTrained: number[][] = Array.from({ length: n + 1 }, () => [0, 0, 0, 0, 0, 0])
  const sufCn = new Array<number>(n + 1).fill(0)
  const sufDuel = new Array<number>(n + 1).fill(0)
  const sufYouth = new Array<number>(n + 1).fill(0)
  const sufRegions = new Array<number>(n + 1).fill(0)

  const minBases: number[] = []
  const minTraineds: number[] = []
  const maxTraineds: number[] = []
  for (let i = n - 1; i >= 0; i--) {
    minBases.push(groupMinBase[i]!)
    minBases.sort((a, b) => a - b)
    if (minBases.length > 5) minBases.length = 5

    minTraineds.push(groupMinTrained[i]!)
    minTraineds.sort((a, b) => a - b)
    if (minTraineds.length > 5) minTraineds.length = 5

    maxTraineds.push(groupMaxTrained[i]!)
    maxTraineds.sort((a, b) => b - a)
    if (maxTraineds.length > 5) maxTraineds.length = 5

    let s1 = 0, s2 = 0, s3 = 0
    for (let k = 1; k <= 5; k++) {
      s1 += minBases[k - 1] ?? 999
      s2 += minTraineds[k - 1] ?? 999
      s3 += maxTraineds[k - 1] ?? 0
      sufMinBase[i]![k] = s1
      sufMinTrained[i]![k] = s2
      sufMaxTrained[i]![k] = s3
    }
    sufCn[i] = sufCn[i + 1]! + groupCanCn[i]!
    sufDuel[i] = sufDuel[i + 1]! + groupCanDuel[i]!
    sufYouth[i] = sufYouth[i + 1]! + groupCanYouth[i]!
    sufRegions[i] = sufRegions[i + 1]! | groupRegionMask[i]!
  }

  let bestScore = -1
  let bestIds: string[] | null = null
  const picked: Candidate[] = []
  let visits = 0
  const MAX_VISITS = 80000

  function dfs(
    idx: number,
    baseSum: number,
    trainedSum: number,
    sCount: number,
    peakCount: number,
    cnCount: number,
    duelCount: number,
    youthCount: number,
    regionMask: number,
  ) {
    if (visits > MAX_VISITS) return
    visits++
    const left = 5 - picked.length
    if (left === 0) {
      if (challengeId === 'cn_pride' && cnCount < 3) return
      if (challengeId === 'duelist_heaven' && duelCount < 2) return
      if (challengeId === 'youth_storm' && youthCount < 3) return
      if (challengeId === 'four_regions' && regionMask !== 15) return
      const roleBonus = new Set(picked.map(p => p.card.role)).size
      const score = trainedSum * 10 + roleBonus
      if (score > bestScore) {
        bestScore = score
        bestIds = picked.map(p => p.id)
      }
      return
    }
    if (n - idx < left) return
    if (baseSum + sufMinBase[idx]![left]! > maxBaseSum) return
    if (trainedSum + sufMinTrained[idx]![left]! > maxTrainedSum) return
    if (bestScore >= 0 && (trainedSum + sufMaxTrained[idx]![left]!) * 10 + 4 <= bestScore) return
    if (challengeId === 'cn_pride' && cnCount + sufCn[idx]! < 3) return
    if (challengeId === 'duelist_heaven' && duelCount + sufDuel[idx]! < 2) return
    if (challengeId === 'youth_storm' && youthCount + sufYouth[idx]! < 3) return
    if (challengeId === 'four_regions' && (regionMask | sufRegions[idx]!) !== 15) return

    const group = orderedGroups[idx]!
    // Pick a candidate from this group
    for (const cand of group) {
      const nextPeak = peakCount + (cand.isPeak ? 1 : 0)
      if (nextPeak > 1) continue
      const nextS = sCount + (cand.card.grade === 'S' ? 1 : 0)
      if (needCnCap && nextS > 1) continue
      const nextBase = baseSum + cand.card.ovr
      if (nextBase > maxBaseSum) continue
      const nextTrained = trainedSum + cand.trainedOvr
      if (nextTrained > maxTrainedSum) continue

      picked.push(cand)
      dfs(
        idx + 1,
        nextBase,
        nextTrained,
        nextS,
        nextPeak,
        cnCount + (cand.card.region === 'CN' ? 1 : 0),
        duelCount + (cand.card.role === '决斗' ? 1 : 0),
        youthCount + (cand.card.grade === 'R' || cand.card.grade === 'SR' ? 1 : 0),
        regionMask | (1 << regions.indexOf(cand.card.region)),
      )
      picked.pop()
    }
    // Or skip this player group
    dfs(idx + 1, baseSum, trainedSum, sCount, peakCount, cnCount, duelCount, youthCount, regionMask)
  }

  dfs(0, 0, 0, 0, 0, 0, 0, 0, 0)
  return bestIds
}

export interface EvaluatedThemeChallenge {
  def: ThemeChallengeDef
  playable: boolean
  squad: string[] | null
  gap: string
  completedCount: number
  needsTourSwitch?: Tour
}

export function evaluateThemeChallenges(c: Club, tour: Tour): EvaluatedThemeChallenge[] {
  const groups = heldCandidatesByPlayer(c)
  const uniquePlayers = groups.length
  const cnPlayers = groups.filter(g => g.some(x => x.card.region === 'CN')).length
  const duelPlayers = groups.filter(g => g.some(x => x.card.role === '决斗')).length
  const youthPlayers = groups.filter(g => g.some(x => x.card.grade === 'R' || x.card.grade === 'SR')).length
  const heldRegions = new Set(groups.flatMap(g => g.map(x => x.card.region)))

  return THEME_CHALLENGES.map(def => {
    const completedCount = Object.values(c.legacy ?? {}).filter(item => item.stamps?.includes(def.id)).length
    if (def.minTour === 'tokyo' && tour === 'cn') {
      const tokyoOpen = canEnterTour(c, 'tokyo')
      const tokyoSquad = tokyoOpen ? buildThemeSquad(c, def.id, 'tokyo') : null
      return {
        def,
        playable: false,
        squad: tokyoSquad,
        gap: tokyoOpen
          ? tokyoSquad
            ? '需切换至东京大师赛及以上挑战'
            : '暂无均评 ≤ 88 的 5 人合规阵容'
          : '需先解锁东京大师赛后开放',
        completedCount,
        needsTourSwitch: tokyoOpen && tokyoSquad ? 'tokyo' : undefined,
      }
    }

    const squad = buildThemeSquad(c, def.id, tour)
    if (squad) {
      return { def, playable: true, squad, gap: '', completedCount }
    }

    let gap = '暂无合规 5 人解'
    if (uniquePlayers < 5) {
      gap = '还需至少 ' + (5 - uniquePlayers) + ' 名不同选手'
    } else if (def.id === 'cn_pride' && cnPlayers < 3) {
      gap = '当前仅持 ' + cnPlayers + ' 名 CN 选手，还缺 ' + (3 - cnPlayers) + ' 名'
    } else if (def.id === 'duelist_heaven' && duelPlayers < 2) {
      gap = '当前仅持 ' + duelPlayers + ' 名决斗选手，还缺 ' + (2 - duelPlayers) + ' 名'
    } else if (def.id === 'youth_storm' && youthPlayers < 3) {
      gap = '当前仅持 ' + youthPlayers + ' 名 R/SR 选手，还缺 ' + (3 - youthPlayers) + ' 名'
    } else if (def.id === 'four_regions') {
      const missing = regions.filter(r => !heldRegions.has(r))
      if (missing.length) gap = '缺少赛区：' + missing.join(' / ')
      else if (tour === 'cn') gap = '现有四赛区组合超出 CN 均评 ≤ 84 / S ≤ 1 上限'
    } else if (def.id === 'underdog') {
      gap = '持卡组合均评高于 88，暂无法组成低评奇袭阵'
    } else if (tour === 'cn') {
      gap = '满足主题的组合超出 CN 均评 ≤ 84 / S ≤ 1 上限'
    }
    return { def, playable: false, squad: null, gap, completedCount }
  })
}

/**
 * Starts a theme trial by auto-filling the legal 5-player trial lineup and
 * durably backing up the player's original starting 5 in `c.trialBackup`.
 * Switching between theme trials before entering a cup preserves the ORIGINAL backup.
 */
export function startThemeTrial(c: Club, challengeId: ThemeChallengeId, tour: Tour): Club {
  if (c.cup?.status === 'active' || c.result) return c
  if (challengeId === 'underdog' && tour === 'cn') return c
  const squad = buildThemeSquad(c, challengeId, tour)
  if (!squad) return c
  const originalSquad = c.trialBackup ? c.trialBackup.squad.slice(0, 5) : c.squad.slice(0, 5)
  while (originalSquad.length < 5) originalSquad.push('')
  return {
    ...c,
    squad,
    earned: [...new Set([...c.earned, ...activeBonds(squad)])],
    trialBackup: {
      squad: originalSquad,
      challengeId,
      tour,
    },
  }
}

/**
 * Reliably restores the original 5-player squad from `c.trialBackup` and clears the backup.
 * Validates each slot safely in case any card became unavailable.
 */
export function restoreTrialSquad(c: Club): Club {
  if (!c.trialBackup) return c
  const restored: string[] = []
  const seenNames = new Set<string>()
  let peakUsed = false
  for (let i = 0; i < 5; i++) {
    const id = c.trialBackup.squad[i] || ''
    if (!id) {
      restored.push('')
      continue
    }
    const card = edition(id)
    const isPk = !!pinnacle(id)
    if (!card || !held(c, id) || seenNames.has(card.name) || (isPk && peakUsed)) {
      restored.push('')
      continue
    }
    seenNames.add(card.name)
    if (isPk) peakUsed = true
    restored.push(id)
  }
  return {
    ...c,
    squad: restored,
    trialBackup: undefined,
  }
}
