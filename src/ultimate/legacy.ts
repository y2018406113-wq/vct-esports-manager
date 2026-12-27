import type { MapId } from '../types'
import type { SimulationSnapshot } from '../engine/SimulationLoop'
import type { Club, Quest } from './club'
import type { Cup, Tour } from './cup'
import { edition, held, isSupreme } from './development'
import { byGrade, cards, pool, type Grade } from './pool'

export const MAX_HIGHLIGHTS = 3
export const MAX_LEGACY_RECORDED = 160
export const EXCHANGE_GATES = { S: 15, SSR: 18 } as const
export const EXCHANGE_COST = 4
export const EXCHANGE_LIMIT = 2
export type ExchangeGrade = keyof typeof EXCHANGE_GATES

// Exclusive SBC reward cards require completing their corresponding SBC before becoming exchange targets.
export const SBC_EXCLUSIVE_GATES: Record<string, { quest: Quest; stages: number; label: string }> = {
  '23洛杉矶Demon1': { quest: 'demon', stages: 3, label: '洛杉矶 Demon1' },
  '24首尔ZmjjKK': { quest: 'king', stages: 3, label: 'FMVP ZmjjKK' },
  '24首尔Smoggy': { quest: 'clutch', stages: 2, label: 'CN 残局大师' },
  '25曼谷CHICHOO': { quest: 'clutch', stages: 2, label: 'CN 残局大师' },
}

export interface CardHighlight {
  id: string
  tour: Tour
  map: MapId
  score: string
  opponent: string
  k: number
  d: number
  a: number
  acs: number
  result: 'win' | 'loss'
  badge?: 'MVP' | 'SVP'
  at: number
}

export interface CardCareer {
  matches: number
  maps: number
  kills: number
  deaths: number
  assists: number
  mvps: number
  svps: number
  titles: number
  stamps: string[]
  foil?: boolean
  highlights: CardHighlight[]
}

export type LegacyMap = Record<string, CardCareer>

export function emptyCareer(): CardCareer {
  return {
    matches: 0,
    maps: 0,
    kills: 0,
    deaths: 0,
    assists: 0,
    mvps: 0,
    svps: 0,
    titles: 0,
    stamps: [],
    highlights: [],
  }
}

export function careerOf(c: Club, id: string): CardCareer {
  const row = c.legacy?.[id]
  if (!row) return emptyCareer()
  return {
    matches: row.matches || 0,
    maps: row.maps || 0,
    kills: row.kills || 0,
    deaths: row.deaths || 0,
    assists: row.assists || 0,
    mvps: row.mvps || 0,
    svps: row.svps || 0,
    titles: row.titles || 0,
    stamps: Array.isArray(row.stamps) ? [...new Set(row.stamps)] : [],
    ...(row.foil ? { foil: true } : {}),
    highlights: Array.isArray(row.highlights) ? row.highlights.slice(0, MAX_HIGHLIGHTS) : [],
  }
}

const tourHighlightWeight: Record<Tour, number> = {
  cn: 0,
  tokyo: 20,
  la: 45,
  seoul: 75,
  world: 110,
}

export function highlightScore(h: CardHighlight): number {
  const badgeBonus = h.badge === 'MVP' ? 120 : h.badge === 'SVP' ? 95 : 0
  const winBonus = h.result === 'win' ? 35 : 0
  const kd = h.k / Math.max(1, h.d)
  return h.acs + h.k * 6 + kd * 25 + badgeBonus + tourHighlightWeight[h.tour] + winBonus
}

function mergeHighlights(existing: CardHighlight[], next: CardHighlight): CardHighlight[] {
  const deduped = existing.filter(item => item.id !== next.id)
  deduped.push(next)
  deduped.sort((a, b) => highlightScore(b) - highlightScore(a) || b.at - a.at)
  return deduped.slice(0, MAX_HIGHLIGHTS)
}

type SettleSnapshot = Pick<SimulationSnapshot, 'matchId' | 'phase' | 'teamA' | 'teamB' | 'bo3' | 'mapScoreRecords'> & {
  seriesTotals?: SimulationSnapshot['seriesTotals']
}

interface PlayerStatLine {
  playerId: string
  kills: number
  deaths: number
  assists: number
  acs: number
  hasData: boolean
}

function collectPlayerLines(s: SettleSnapshot): Map<string, PlayerStatLine> {
  const map = new Map<string, { k: number; d: number; a: number; acsPts: number; acsR: number; dmg: number; rounds: number; hasData: boolean }>()
  const addRow = (row: {
    playerId: string
    kills: number
    deaths: number
    assists: number
    damageDealt: number
    roundsPlayed: number
    acsPoints?: number
    acsRounds?: number
  }) => {
    const cur = map.get(row.playerId) || { k: 0, d: 0, a: 0, acsPts: 0, acsR: 0, dmg: 0, rounds: 0, hasData: false }
    cur.k += row.kills || 0
    cur.d += row.deaths || 0
    cur.a += row.assists || 0
    cur.acsPts += row.acsPoints || 0
    cur.acsR += row.acsRounds || 0
    cur.dmg += row.damageDealt || 0
    cur.rounds += row.roundsPlayed || 0
    cur.hasData = true
    map.set(row.playerId, cur)
  }

  if (s.seriesTotals && s.seriesTotals.length > 0) {
    for (const row of s.seriesTotals) addRow(row)
  } else {
    for (const rec of s.mapScoreRecords) {
      if (!rec.playerTotals) continue
      for (const row of rec.playerTotals) addRow(row)
    }
  }

  const out = new Map<string, PlayerStatLine>()
  map.forEach((v, playerId) => {
    const acs = v.acsR > 0 ? Math.round(v.acsPts / v.acsR) : v.rounds > 0 ? Math.round(v.dmg / v.rounds) : 0
    out.set(playerId, { playerId, kills: v.k, deaths: v.d, assists: v.a, acs, hasData: v.hasData })
  })
  return out
}

function pickSeriesBadges(
  s: SettleSnapshot,
  won: boolean,
  lines: Map<string, PlayerStatLine>,
): { mvpPlayerId?: string; svpPlayerId?: string } {
  const maps = s.mapScoreRecords
  const teamAIds = new Set(s.teamA.roster.map(p => p.id))
  const teamALines = s.teamA.roster
    .map(p => lines.get(p.id))
    .filter((line): line is PlayerStatLine => !!line && line.hasData)

  if (maps.length === 1) {
    const m0 = maps[0]!
    const mvp = m0.combatAwards?.mvpPlayerId || m0.mvpPlayerId
    let svp = m0.combatAwards?.svpPlayerId
    if (!won && (!svp || !teamAIds.has(svp)) && teamALines.length > 0) {
      const top = teamALines.slice().sort((a, b) => b.acs - a.acs || b.kills - a.kills || a.deaths - b.deaths)[0]
      if (top) svp = top.playerId
    }
    return { mvpPlayerId: won && mvp && teamAIds.has(mvp) ? mvp : undefined, svpPlayerId: !won && svp && teamAIds.has(svp) ? svp : undefined }
  }

  // Multi-map BO3: rank teamA players by series ACS / kills if available; else fall back to most map MVPs.
  if (teamALines.length > 0) {
    const top = teamALines.slice().sort((a, b) => b.acs - a.acs || b.kills - a.kills || a.deaths - b.deaths)[0]!
    return won ? { mvpPlayerId: top.playerId } : { svpPlayerId: top.playerId }
  }
  const counts = new Map<string, number>()
  for (const m of maps) {
    const id = m.combatAwards?.mvpPlayerId || m.mvpPlayerId
    if (id && teamAIds.has(id)) counts.set(id, (counts.get(id) || 0) + 1)
  }
  let bestId: string | undefined
  let bestCount = 0
  counts.forEach((n, id) => {
    if (n > bestCount) {
      bestCount = n
      bestId = id
    }
  })
  return won ? { mvpPlayerId: bestId } : { svpPlayerId: bestId }
}

/**
 * Pure, idempotent post-series career writer for "我的王牌" (pure honor, zero stat changes).
 * Deduplicated strictly by `${cup.runId}/${s.matchId}`.
 */
export function recordSeriesLegacy(
  c: Club,
  cup: Cup,
  s: SettleSnapshot,
  won: boolean,
  champion: boolean,
  score: string,
  stampsEarned: string[],
  now = Date.now(),
): { legacy: LegacyMap; legacyRecorded: string[] } {
  const recordKey = cup.runId + '/' + s.matchId
  const recorded = c.legacyRecorded ?? []
  if (recorded.includes(recordKey)) {
    return { legacy: c.legacy ?? {}, legacyRecorded: recorded }
  }

  const nextLegacy: LegacyMap = { ...(c.legacy ?? {}) }
  const lines = collectPlayerLines(s)
  const { mvpPlayerId, svpPlayerId } = pickSeriesBadges(s, won, lines)
  const mapsCount = s.mapScoreRecords.length
  const featureMap = s.mapScoreRecords[mapsCount - 1]!.mapId
  const tour = cup.tour ?? 'cn'
  const opponent = cup.match.teamB.name

  for (const p of cup.match.teamA.roster) {
    const cardId = cup.match.versions[p.id]
    if (!cardId || !edition(cardId)) continue
    const prev = careerOf(c, cardId)
    const stat = lines.get(p.id)
    const k = stat?.kills ?? 0
    const d = stat?.deaths ?? 0
    const a = stat?.assists ?? 0
    const acs = stat?.acs ?? 0
    const isMvp = mvpPlayerId === p.id
    const isSvp = svpPlayerId === p.id
    const badge: 'MVP' | 'SVP' | undefined = isMvp ? 'MVP' : isSvp ? 'SVP' : undefined
    const nextStamps = stampsEarned.length ? [...new Set([...prev.stamps, ...stampsEarned])] : prev.stamps
    const highlight: CardHighlight = {
      id: recordKey,
      tour,
      map: featureMap,
      score,
      opponent,
      k,
      d,
      a,
      acs,
      result: won ? 'win' : 'loss',
      ...(badge ? { badge } : {}),
      at: now,
    }
    nextLegacy[cardId] = {
      matches: prev.matches + 1,
      maps: prev.maps + mapsCount,
      kills: prev.kills + k,
      deaths: prev.deaths + d,
      assists: prev.assists + a,
      mvps: prev.mvps + (isMvp ? 1 : 0),
      svps: prev.svps + (isSvp ? 1 : 0),
      titles: prev.titles + (champion ? 1 : 0),
      stamps: nextStamps,
      ...(prev.foil ? { foil: true } : {}),
      highlights: mergeHighlights(prev.highlights, highlight),
    }
  }

  const nextRecorded = [...recorded, recordKey].slice(-MAX_LEGACY_RECORDED)
  return { legacy: nextLegacy, legacyRecorded: nextRecorded }
}

export type ProtectionReason = 'cup' | 'campaign' | 'trial' | 'locked' | 'squad' | 'consignment' | 'last'

export function protectionReasons(c: Club, id: string): ProtectionReason[] {
  const reasons: ProtectionReason[] = []
  if (c.cup?.status === 'active' && c.cup.lineup.includes(id)) reasons.push('cup')
  if (c.campaignRun && !c.campaignRun.settled && c.campaignRun.lineup.includes(id)) reasons.push('campaign')
  if (c.trialBackup?.squad.includes(id)) reasons.push('trial')
  if (c.locked.includes(id)) reasons.push('locked')
  if (c.squad.includes(id)) reasons.push('squad')
  const listed = (c.market?.consignments ?? []).filter(item => item.cardId === id).length
  if (listed > 0) reasons.push('consignment')
  if ((c.owned[id] || 0) - listed <= 1) reasons.push('last')
  return reasons
}

/**
 * Number of copies of a base card that may be safely sacrificed (for SBC, Legendary Exchange, Commemorative Foil, Quick Sell, or Consignment).
 * Strictly protects: last collection copy, locked cards, active squad, trial backup squad, active cup/campaign lineups, and active consignments.
 */
export function spareCopies(c: Club, id: string): number {
  if (!Object.prototype.hasOwnProperty.call(cards, id)) return 0
  if (c.locked.includes(id)) return 0
  if (c.squad.includes(id)) return 0
  if (c.trialBackup?.squad.includes(id)) return 0
  if (c.cup?.status === 'active' && c.cup.lineup.includes(id)) return 0
  if (c.campaignRun && !c.campaignRun.settled && c.campaignRun.lineup.includes(id)) return 0
  const listed = (c.market?.consignments ?? []).filter(item => item.cardId === id).length
  return Math.max(0, (c.owned[id] || 0) - 1 - listed)
}

export function dexCount(c: Club): number {
  let n = 0
  for (const p of pool) {
    if ((c.owned[p.id] || 0) > 0) n++
  }
  return n
}

export function gradeDexCount(c: Club, grade: Grade): number {
  let n = 0
  for (const p of byGrade[grade]) {
    if ((c.owned[p.id] || 0) > 0) n++
  }
  return n
}

export function exchangeUsed(c: Club, grade: ExchangeGrade): number {
  return c.exchanges?.[grade] ?? 0
}

export function sbcTargetBlockedReason(c: Club, targetId: string): string {
  const gate = SBC_EXCLUSIVE_GATES[targetId]
  if (!gate) return ''
  if ((c.progress[gate.quest] || 0) < gate.stages) {
    return '专属 SBC 限定：需先完成「' + gate.label + '」SBC 后方可兑换'
  }
  return ''
}

export interface ExchangeStatus {
  grade: ExchangeGrade
  ownedCount: number
  totalCount: number
  gate: number
  unlocked: boolean
  used: number
  limit: number
  remaining: number
  availableSpares: number
  missingIds: string[]
  eligibleTargets: string[]
  sbcLockedTargets: { id: string; reason: string }[]
}

export function exchangeStatus(c: Club, grade: ExchangeGrade): ExchangeStatus {
  const list = byGrade[grade]
  const ownedCount = gradeDexCount(c, grade)
  const gate = EXCHANGE_GATES[grade]
  const used = exchangeUsed(c, grade)
  const missingIds = list.filter(p => !(c.owned[p.id] || 0)).map(p => p.id)
  const eligibleTargets: string[] = []
  const sbcLockedTargets: { id: string; reason: string }[] = []
  for (const id of missingIds) {
    const reason = sbcTargetBlockedReason(c, id)
    if (reason) sbcLockedTargets.push({ id, reason })
    else eligibleTargets.push(id)
  }
  const availableSpares = list.reduce((sum, p) => sum + spareCopies(c, p.id), 0)
  return {
    grade,
    ownedCount,
    totalCount: list.length,
    gate,
    unlocked: ownedCount >= gate,
    used,
    limit: EXCHANGE_LIMIT,
    remaining: Math.max(0, EXCHANGE_LIMIT - used),
    availableSpares,
    missingIds,
    eligibleTargets,
    sbcLockedTargets,
  }
}

export function canExchangeCard(
  c: Club,
  grade: ExchangeGrade,
  targetId: string,
  offerIds: string[],
): string {
  if (c.result) return '请先完成当前开包结算'
  if (grade !== 'S' && grade !== 'SSR') return '仅支持 S 级与 SSR 级同档兑换'
  const status = exchangeStatus(c, grade)
  if (!status.unlocked) return grade + ' 级图鉴需点亮至 ' + status.gate + '/' + status.totalCount + ' 方可开启'
  if (status.remaining <= 0) return grade + ' 级传奇兑换终身限 ' + EXCHANGE_LIMIT + ' 次，已达上限'
  const target = cards[targetId]
  if (!target || target.grade !== grade) return '仅允许兑换同品质 ' + grade + ' 级卡牌，禁止跨档'
  if ((c.owned[targetId] || 0) > 0) return '目标卡牌已点亮，仅可兑换未点亮缺卡'
  const sbcReason = sbcTargetBlockedReason(c, targetId)
  if (sbcReason) return sbcReason
  if (offerIds.length !== EXCHANGE_COST) return '需选择恰好 ' + EXCHANGE_COST + ' 张同品质多余副本'
  const counts: Record<string, number> = {}
  for (const id of offerIds) {
    const p = cards[id]
    if (!p || p.grade !== grade) return '献祭材料必须全部为 ' + grade + ' 级同品质卡牌，禁止跨档'
    counts[id] = (counts[id] || 0) + 1
  }
  for (const id of Object.keys(counts)) {
    if (counts[id]! > spareCopies(c, id)) {
      return id + ' 受末张/锁定/首发/试阵备份/杯赛保护或多余副本不足'
    }
  }
  return ''
}

export function exchangeCard(
  c: Club,
  grade: ExchangeGrade,
  targetId: string,
  offerIds: string[],
): Club {
  if (canExchangeCard(c, grade, targetId, offerIds)) return c
  const owned = { ...c.owned }
  for (const id of offerIds) {
    owned[id] = owned[id]! - 1
  }
  owned[targetId] = (owned[targetId] || 0) + 1
  const prevExchanges = c.exchanges ?? { S: 0, SSR: 0 }
  return {
    ...c,
    owned,
    exchanges: {
      S: prevExchanges.S + (grade === 'S' ? 1 : 0),
      SSR: prevExchanges.SSR + (grade === 'SSR' ? 1 : 0),
    },
  }
}

export function isFullDex(c: Club): boolean {
  return dexCount(c) === pool.length
}

export function foilCostGrade(targetId: string): Grade | undefined {
  const card = edition(targetId)
  if (!card) return undefined
  return isSupreme(targetId) ? 'S' : card.grade
}

export function foilEligibleSpares(c: Club, targetId: string): string[] {
  const grade = foilCostGrade(targetId)
  if (!grade) return []
  return byGrade[grade].filter(p => spareCopies(c, p.id) >= 1).map(p => p.id)
}

export function canApplyFoil(c: Club, targetId: string, costCardId: string): string {
  if (c.result) return '请先完成当前开包结算'
  if (!isFullDex(c)) return '需先点亮全部 ' + pool.length + '/' + pool.length + ' 基础图鉴后解锁纪念烫印'
  if (!held(c, targetId)) return '尚未持有目标卡牌'
  const career = careerOf(c, targetId)
  if (career.foil) return '该卡牌已完成纪念烫印'
  if (career.matches <= 0 && career.titles <= 0) return '仅支持为已出战或夺冠的卡牌加装纪念烫印'
  const grade = foilCostGrade(targetId)
  const costCard = cards[costCardId]
  if (!grade || !costCard || costCard.grade !== grade) return '需消耗 1 张同品质（' + (grade || '') + ' 级）多余副本'
  if (spareCopies(c, costCardId) < 1) return costCardId + ' 受末张/锁定/首发/试阵备份/杯赛保护或无多余副本'
  return ''
}

export function applyFoil(c: Club, targetId: string, costCardId: string): Club {
  if (canApplyFoil(c, targetId, costCardId)) return c
  const owned = { ...c.owned, [costCardId]: c.owned[costCardId]! - 1 }
  const prev = careerOf(c, targetId)
  return {
    ...c,
    owned,
    legacy: {
      ...(c.legacy ?? {}),
      [targetId]: {
        ...prev,
        foil: true,
      },
    },
  }
}
