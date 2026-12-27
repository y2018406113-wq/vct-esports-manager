import type { CoachBuyOrder, TeamTacticCommand, TimeoutBuffType, TeamSide } from '../../types'
import type { SimulationSnapshot, SimAudioCue } from '../../engine/SimulationLoop'
import type { BPVetoSessionState } from '../../engine/BPEngine'
import { cards } from '../pool'
import { POOL_VERSION } from '../version'

export const DUEL_PROTOCOL_VERSION = 2
export function validateEnvelope(m: unknown): Record<string, unknown> {
  if (!m || Array.isArray(m) || typeof m !== 'object') throw Error('协议版本不匹配，请刷新双方客户端')
  const msg = m as Record<string, unknown>
  if (msg.v !== DUEL_PROTOCOL_VERSION) throw Error('协议版本不匹配，请刷新双方客户端')
  if (msg.poolVersion !== POOL_VERSION) throw Error('Card pool version mismatch; refresh both clients')
  return msg
}
export type Side = TeamSide
export type VisionMode = 'observer'
export type TimeoutPeriod = 'H1' | 'H2' | 'OT'
export type Rules = { bestOf: 1 | 3; fair: boolean; bpSeconds: 15 | 30; vision?: VisionMode }
export const sides = ['A', 'B'] as const
export const other = (side: Side): Side => (side === 'A' ? 'B' : 'A')
export const buys: CoachBuyOrder[] = ['AUTO', 'FULL_BUY', 'FORCE_BUY', 'HALF_BUY', 'ECO']
export const tactics: TeamTacticCommand[] = ['DEFAULT', 'EXECUTE_A', 'EXECUTE_B', 'EXECUTE_C', 'FAKE_ROTATE', 'AGGRO_INFO', 'SAVE']
export const buffs: TimeoutBuffType[] = ['CLUTCH_COMPOSURE', 'ANTI_ECO_PROTOCOL', 'UTILITY_SYNC', 'PISTOL_EXECUTE_BOOST']
export const emotes = ['暂停稳一手', '这也能翻？', '好枪！', '再来一分', '稳住，能赢', 'GGWP'] as const
export const rentals = {
  fair: ['Biank', 'Karon', 'Less', 'FengF', 'leaf'],
  peak: ['23洛杉矶Demon1', '24马德里TenZ', '23洛杉矶Boostio', '23洛杉矶C0M', 'MaKo'],
} as const
export const average = (ids: readonly string[]) => ids.reduce((n, id) => n + (cards[id]?.ovr ?? 0), 0) / 5
export function lineupIssue(ids: unknown, fair: boolean): string {
  if (!Array.isArray(ids) || ids.length !== 5 || !ids.every(id => typeof id === 'string' && Object.prototype.hasOwnProperty.call(cards, id))) return '必须选择五张合法卡牌'
  if (new Set(ids.map(id => cards[id]!.name.toLowerCase())).size !== 5) return '同一选手的不同版本不能同时上场'
  if (fair && (average(ids) > 84 || ids.filter(id => cards[id]!.grade === 'S').length > 1)) return '公平房首发均评≤84，且最多1张S卡'
  return ''
}
export function validRules(v: unknown): v is Rules {
  if (!v || typeof v !== 'object') return false
  const r = v as Rules
  return (r.bestOf === 1 || r.bestOf === 3) && typeof r.fair === 'boolean' && (r.bpSeconds === 15 || r.bpSeconds === 30) && (r.vision === undefined || r.vision === 'observer')
}
export type Intent = { buy: CoachBuyOrder; tactic: TeamTacticCommand; buff: TimeoutBuffType }
export const defaultIntent = (): Intent => ({ buy: 'AUTO', tactic: 'DEFAULT', buff: 'CLUTCH_COMPOSURE' })
export function validIntent(v: unknown): v is Intent {
  if (!v || typeof v !== 'object') return false
  const i = v as Intent
  return buys.includes(i.buy) && tactics.includes(i.tactic) && buffs.includes(i.buff)
}
export type RevealedSideTactic = { buy: CoachBuyOrder; tactic: TeamTacticCommand; buff?: TimeoutBuffType }
export type RevealedTactics = {
  mapIndex: number
  roundNumber: number
  timeoutSides: Side[]
  A: RevealedSideTactic
  B: RevealedSideTactic
}
export type Stage = 'LOBBY' | 'BP' | 'BUY' | 'LIVE' | 'TIMEOUT' | 'FINISHED'
export type Seat = { name: string; lineup: string[]; rental?: 'fair' | 'peak'; connected: boolean; ai: boolean; ready: boolean; speed: 1 | 2; rematch: boolean }
export type RoundReceipt = { map: number; round: number; winner: Side; score: [number, number]; economy: unknown; stats: unknown }
export type WireFrame = Omit<SimulationSnapshot, 'map' | 'teamA' | 'teamB' | 'playersById'> & {
  mapId: SimulationSnapshot['map']['id']
  cues: SimAudioCue[]
  seq: number
  vision: VisionMode
  lastKnown?: { id: string; x: number; y: number; remaining: number }[]
}
export type RoomState = {
  code: string
  matchId: string
  protocolVersion: number
  stage: Stage
  rules: Rules
  seats: Record<Side, Seat | null>
  deadline: number
  now: number
  commandEpoch: number
  vision: VisionMode
  bp?: Pick<BPVetoSessionState, 'steps' | 'currentStepIndex' | 'availableMaps' | 'deciderPool' | 'pickedMaps' | 'vetoLog' | 'completed'>
  teams?: Pick<SimulationSnapshot, 'teamA' | 'teamB'>
  versions: Record<string, string>
  bonds: Record<Side, string[]>
  timeouts: Record<Side, number>
  timeoutMax: 1 | 2
  timeoutPeriod: TimeoutPeriod
  timeoutSides: Side[]
  timeoutSide?: Side
  queuedTimeouts: Record<Side, boolean>
  opponentReady: boolean
  revealedTactics?: RevealedTactics
  speed: 1 | 2
  disconnected?: { side: Side; deadline: number }
  result?: { winner: Side; forfeit: boolean; score: [number, number]; rounds: RoundReceipt[]; digest: string }
  intent: Intent
  side: Side
}
export type WireState = Omit<RoomState, 'teams' | 'versions' | 'bonds'> & Partial<Pick<RoomState, 'teams' | 'versions' | 'bonds'>>
export type ServerMessage =
  | { type: 'WELCOME'; code: string; side: Side; token: string; poolVersion: string; protocolVersion: number }
  | { type: 'STATE'; state: WireState }
  | { type: 'FRAME'; frame: WireFrame }
  | { type: 'FRAME_DELTA'; base: number; seq: number; delta: import('./codec').Patch }
  | { type: 'EMOTE'; side: Side; text: string }
  | { type: 'ERROR'; message: string }
  | { type: 'PONG' }
