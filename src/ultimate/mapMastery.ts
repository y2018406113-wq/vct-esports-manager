import { advance } from './missions'
import type { ActiveMapId } from '../types'
import { MAPS_BY_ID } from '../data/maps'
import type { Club } from './club'

export const ACTIVE_MAP_POOL: readonly ActiveMapId[] = [
  'abyss',
  'bind',
  'corrode',
  'haven',
  'lotus',
  'summit',
  'sunset',
] as const

export const MAP_MASTERY_DEFAULT = 80
export const MAP_MASTERY_CAP = 92
export const MAP_TRAIN_COST = 600
export const MAP_TRAIN_GAIN = 2
export const MAP_WIN_GAIN = 2
export const MAP_LOSS_GAIN = 0.5

export type ClubMapMastery = Record<ActiveMapId, number>

function clampMastery(v: unknown): number {
  const n = typeof v === 'number' && Number.isFinite(v) ? v : MAP_MASTERY_DEFAULT
  const rounded = Math.round(n * 10) / 10
  return Math.max(MAP_MASTERY_DEFAULT, Math.min(MAP_MASTERY_CAP, rounded))
}

export function defaultMapMastery(): ClubMapMastery {
  return {
    abyss: MAP_MASTERY_DEFAULT,
    bind: MAP_MASTERY_DEFAULT,
    corrode: MAP_MASTERY_DEFAULT,
    haven: MAP_MASTERY_DEFAULT,
    lotus: MAP_MASTERY_DEFAULT,
    summit: MAP_MASTERY_DEFAULT,
    sunset: MAP_MASTERY_DEFAULT,
  }
}

export function clubMapMastery(c?: Pick<Club, 'mapMastery'>): ClubMapMastery {
  const raw = c?.mapMastery
  const next = defaultMapMastery()
  if (!raw) return next
  for (const id of ACTIVE_MAP_POOL) {
    next[id] = clampMastery(raw[id])
  }
  return next
}

export function mapDisplayName(mapId: ActiveMapId): string {
  return MAPS_BY_ID[mapId]?.nameZh || MAPS_BY_ID[mapId]?.name || mapId
}

export function mapMasteryTier(value: number): { label: string; cls: string } {
  if (value >= 90) return { label: '绝活王牌图', cls: 'ace' }
  if (value >= 85) return { label: '熟练强图', cls: 'strong' }
  return { label: '常规熟悉', cls: 'base' }
}

/**
 * Applies post-map mastery growth from completed single-player Cup or Campaign map records.
 * Win: +2, Loss: +0.5, strictly capped at 92.
 */
export function applyMapMasteryFromMatch(
  current: Club['mapMastery'],
  maps: readonly { mapId: string; winnerId: string }[],
  homeTeamId: string,
): ClubMapMastery {
  const next = clubMapMastery({ mapMastery: current })
  for (const rec of maps) {
    if (!ACTIVE_MAP_POOL.includes(rec.mapId as ActiveMapId)) continue
    const id = rec.mapId as ActiveMapId
    const delta = rec.winnerId === homeTeamId ? MAP_WIN_GAIN : MAP_LOSS_GAIN
    next[id] = clampMastery(next[id] + delta)
  }
  return next
}

export function canTrainMap(c: Club, mapId: ActiveMapId): string {
  if (c.result) return '请先完成当前开包结算'
  if (!ACTIVE_MAP_POOL.includes(mapId)) return '非现役 7 图排位池地图'
  const mastery = clubMapMastery(c)
  if (mastery[mapId] >= MAP_MASTERY_CAP) return mapDisplayName(mapId) + ' 熟练度已满 92'
  if ((c.coins ?? 0) < MAP_TRAIN_COST) return '电竞币不足（战术复盘特训需 ' + MAP_TRAIN_COST + ' VC）'
  return ''
}

export function trainMap(c: Club, mapId: ActiveMapId): Club {
  if (canTrainMap(c, mapId)) return c
  const mastery = clubMapMastery(c)
  return {
    ...c,
    missions: advance(c, 'train'),
    coins: (c.coins ?? 0) - MAP_TRAIN_COST,
    mapMastery: {
      ...mastery,
      [mapId]: clampMastery(mastery[mapId] + MAP_TRAIN_GAIN),
    },
  }
}
