import { describe, expect, it } from 'vitest'
import { DuelRoom } from './authority'
import {
  DUEL_PROTOCOL_VERSION,
  lineupIssue,
  rentals,
  validateEnvelope,
  validRules,
  type RoomState,
  type ServerMessage,
  type Side,
  type WireFrame,
} from './model'
import { POOL_VERSION } from '../version'
import { applyPatch, mergeState } from './codec'

type InitialScore = { teamARounds: number; teamBRounds: number; roundNumber: number }

function room(bestOf: 1 | 3 = 1, fair = false, initialScore?: InitialScore) {
  let id = 0
  let now = 1000
  const messages: Record<Side, ServerMessage[]> = { A: [], B: [] }
  const states: Partial<Record<Side, RoomState>> = {}
  const frameTimes: number[] = []
  const decoded: Partial<Record<Side, WireFrame>> = {}
  const bytes: number[] = []
  const r = new DuelRoom(
    '123456',
    { bestOf, fair, bpSeconds: 15, vision: 'observer' },
    (side, m) => {
      if (side === 'A' && (m.type === 'FRAME' || m.type === 'FRAME_DELTA')) frameTimes.push(now)
      if (m.type === 'STATE') states[side] = mergeState(states[side], m.state)
      if (m.type === 'FRAME') decoded[side] = m.frame
      else if (m.type === 'FRAME_DELTA') {
        expect(decoded[side]?.seq).toBe(m.base)
        decoded[side] = applyPatch(decoded[side], m.delta) as WireFrame
        if (side === 'A') bytes.push(JSON.stringify(m).length)
      }
      messages[side].push(m)
      if (messages[side].length > 80) messages[side].shift()
    },
    () => `match-${++id}`,
    s => s,
    () => 0.2,
    now,
    initialScore,
  )
  r.join('A', 'alpha', 'token-a', now)
  r.join('B', 'beta', 'token-b', now)
  const cmd = (side: Side, type: string, extra: Record<string, unknown> = {}) =>
    r.command(side, { type, epoch: r.commandEpoch, ...extra }, now)
  const advance = (ms: number, steps = 1) => {
    now += ms
    r.tick(now, steps)
  }
  const start = () => {
    for (const side of ['A', 'B'] as const) {
      cmd(side, 'LINEUP', { rental: fair ? 'fair' : 'peak' })
      cmd(side, 'READY')
    }
    for (let i = 0; i < 20 && r.stage === 'BP'; i++) advance(16000)
    expect(r.stage === 'BUY' || r.stage === 'TIMEOUT').toBe(true)
  }
  const finishCurrentRoundToNextPrep = () => {
    for (let i = 0; i < 4000 && r.stage === 'LIVE'; i++) advance(1000, 240)
  }
  return {
    r,
    messages,
    states,
    frameTimes,
    decoded,
    bytes,
    cmd,
    advance,
    start,
    finishCurrentRoundToNextPrep,
    get now() {
      return now
    },
  }
}

describe('authoritative friend duel (Beta 2.2: full 2.5D observer, VCT timeouts, blind reveal)', () => {
  it('validates rentals, duplicate names, fake IDs, fair caps, protocol v2 & poolVersion, and rejects fog rules', () => {
    expect(DUEL_PROTOCOL_VERSION).toBe(2)
    expect(() => validateEnvelope({ v: 1, poolVersion: POOL_VERSION, type: 'PING' })).toThrow('协议版本不匹配')
    expect(() => validateEnvelope({ v: 99, poolVersion: POOL_VERSION, type: 'PING' })).toThrow('协议版本不匹配')
    expect(() => validateEnvelope({ v: 2, poolVersion: 'ut-beta-20261227-v1', type: 'PING' })).toThrow('Card pool version mismatch')
    expect(() => validateEnvelope({ v: 2, poolVersion: 'ut-beta-20261227-v2', type: 'PING' })).toThrow('Card pool version mismatch')
    expect(validateEnvelope({ v: 2, poolVersion: POOL_VERSION, type: 'PING' }).type).toBe('PING')
    expect(lineupIssue(rentals.fair, true)).toBe('')
    expect(lineupIssue(rentals.peak, true)).not.toBe('')
    expect(lineupIssue([...rentals.peak.slice(0, 4), 'made-up'], false)).not.toBe('')
    expect(lineupIssue([...rentals.peak.slice(0, 4), rentals.peak[0]], false)).not.toBe('')
    expect(validRules({ bestOf: 1, fair: false, bpSeconds: 15, vision: 'observer' })).toBe(true)
    expect(validRules({ bestOf: 1, fair: true, bpSeconds: 30 })).toBe(true)
    expect(validRules({ bestOf: 1, fair: false, bpSeconds: 15, vision: 'fog' as never })).toBe(false)
    const { cmd } = room(1, true)
    expect(() => cmd('A', 'LINEUP', { rental: 'peak' })).toThrow()
  })

  it('delivers full 10-player observer broadcast frames to both host and guest with zero fog clipping', () => {
    const x = room()
    x.start()
    expect(x.r.vision).toBe('observer')
    expect(x.decoded.A?.vision).toBe('observer')
    expect(x.decoded.B?.vision).toBe('observer')
    expect(x.decoded.A?.players).toHaveLength(10)
    expect(x.decoded.B?.players).toHaveLength(10)
    expect(x.decoded.A?.players.filter(p => p.teamSide === 'A')).toHaveLength(5)
    expect(x.decoded.A?.players.filter(p => p.teamSide === 'B')).toHaveLength(5)
    expect(x.decoded.A?.round.teamAEconomy).toBeDefined()
    expect(x.decoded.A?.round.teamBEconomy).toBeDefined()
    expect(x.decoded.B?.round.teamAEconomy).toBeDefined()
    expect(x.decoded.B?.round.teamBEconomy).toBeDefined()

    // Advance into live combat and verify both seats share identical 10-player world state
    x.cmd('A', 'ROUND_READY')
    x.cmd('B', 'ROUND_READY')
    expect(x.r.stage).toBe('LIVE')
    for (let i = 0; i < 30; i++) x.advance(100, 6)
    expect(x.decoded.A?.players).toHaveLength(10)
    expect(x.decoded.B?.players).toHaveLength(10)
    expect(x.decoded.A?.players).toEqual(x.decoded.B?.players)
    expect(x.decoded.A?.round.attackingSide).toBe(x.decoded.B?.round.attackingSide)
    expect(x.decoded.A?.lastKnown).toEqual([])
    expect(x.decoded.B?.lastKnown).toEqual([])
  })

  it('enforces VCT timeout quotas: H1=2, H2 strict reset=2 (no carryover), OT strict reset=1, plus anti-cheat & stage guards', () => {
    // Reject timeout in LOBBY and BP
    const x = room()
    expect(() => x.cmd('A', 'TIMEOUT')).toThrow()
    for (const side of ['A', 'B'] as const) {
      x.cmd(side, 'LINEUP', { rental: 'peak' })
      x.cmd(side, 'READY')
    }
    expect(x.r.stage).toBe('BP')
    expect(() => x.cmd('A', 'TIMEOUT')).toThrow()
    for (let i = 0; i < 20 && x.r.stage === 'BP'; i++) x.advance(16000)
    expect(x.r.stage).toBe('BUY')

    // Reject impersonating opponent side
    expect(() => x.cmd('A', 'TIMEOUT', { side: 'B' })).toThrow('无权替对手操作')
    expect(() => x.cmd('B', 'INTENT', { side: 'A', intent: { buy: 'ECO', tactic: 'SAVE', buff: 'CLUTCH_COMPOSURE' } })).toThrow('无权替对手操作')

    // Half 1: quota 2 per side
    expect(x.r.timeoutPeriod).toBe('H1')
    expect(x.r.timeoutMax).toBe(2)
    expect(x.r.timeouts).toEqual({ A: 2, B: 2 })

    // Use A's 1st timeout in R1 BUY; prevent double click/double deduction
    x.cmd('A', 'TIMEOUT')
    expect(x.r.stage).toBe('TIMEOUT')
    expect(x.r.timeouts.A).toBe(1)
    expect(x.r.timeoutSides).toEqual(['A'])
    expect(() => x.cmd('A', 'TIMEOUT')).toThrow('请勿重复扣减')
    expect(x.r.timeouts.A).toBe(1)

    // B also calls timeout in same window -> merged cleanly, each deducted once
    x.cmd('B', 'TIMEOUT')
    expect(x.r.timeoutSides).toEqual(['A', 'B'])
    expect(x.r.timeouts).toEqual({ A: 1, B: 1 })
    expect(() => x.cmd('B', 'TIMEOUT')).toThrow('请勿重复扣减')

    // Lock both -> enters LIVE directly; reject mid-round micro (INTENT / ROUND_READY)
    x.cmd('A', 'ROUND_READY')
    x.cmd('B', 'ROUND_READY')
    expect(x.r.stage).toBe('LIVE')
    expect(() => x.cmd('A', 'INTENT', { intent: { buy: 'ECO', tactic: 'EXECUTE_A', buff: 'UTILITY_SYNC' } })).toThrow()
    expect(() => x.cmd('A', 'ROUND_READY')).toThrow()

    // Queue A's 2nd timeout during R1 LIVE -> does NOT pause mid-round, rejects duplicate queue
    x.cmd('A', 'TIMEOUT')
    expect(x.r.stage).toBe('LIVE')
    expect(x.r.queuedTimeouts.A).toBe(true)
    expect(() => x.cmd('A', 'TIMEOUT')).toThrow('请勿重复申请')

    // Finish R1 -> R2 automatically opens TIMEOUT for A and deducts A to 0
    x.finishCurrentRoundToNextPrep()
    expect(x.r.stage).toBe('TIMEOUT')
    expect(x.r.timeoutSides).toEqual(['A'])
    expect(x.r.timeouts).toEqual({ A: 0, B: 1 })

    // Lock R2 -> LIVE; A now has 0 timeouts left in H1 -> 3rd timeout rejected!
    x.cmd('A', 'ROUND_READY')
    x.cmd('B', 'ROUND_READY')
    expect(x.r.stage).toBe('LIVE')
    expect(() => x.cmd('A', 'TIMEOUT')).toThrow('用完')

    // Half 2 (R12 -> R13): verify strict reset to 2 (no carryover from unused H1 timeouts, and depleted side restored to 2)
    const h2 = room(1, false, { teamARounds: 6, teamBRounds: 5, roundNumber: 12 })
    h2.start()
    expect(h2.r.timeoutPeriod).toBe('H1')
    h2.cmd('A', 'TIMEOUT')
    expect(h2.r.timeouts).toEqual({ A: 1, B: 2 })
    h2.cmd('A', 'ROUND_READY')
    h2.cmd('B', 'ROUND_READY')
    h2.finishCurrentRoundToNextPrep()
    expect(h2.r.sim!.getSnapshot().round.roundNumber).toBe(13)
    expect(h2.r.timeoutPeriod).toBe('H2')
    expect(h2.r.timeoutMax).toBe(2)
    // Both A (was 1) and B (was 2) strictly reset to 2 in H2
    expect(h2.r.timeouts).toEqual({ A: 2, B: 2 })

    // Overtime (R24 -> R25): verify strict reset to 1 (no carryover from H2!) and 2nd OT timeout rejected
    const ot = room(1, false, { teamARounds: 12, teamBRounds: 11, roundNumber: 24 })
    ot.start()
    expect(ot.r.timeoutPeriod).toBe('H2')
    expect(ot.r.timeouts).toEqual({ A: 2, B: 2 })
    // Direct OT start test (12-12, R25)
    const ot25 = room(1, false, { teamARounds: 12, teamBRounds: 12, roundNumber: 25 })
    ot25.start()
    expect(ot25.r.timeoutPeriod).toBe('OT')
    expect(ot25.r.timeoutMax).toBe(1)
    expect(ot25.r.timeouts).toEqual({ A: 1, B: 1 })
    ot25.cmd('A', 'TIMEOUT')
    expect(ot25.r.timeouts.A).toBe(0)
    ot25.cmd('A', 'ROUND_READY')
    ot25.cmd('B', 'ROUND_READY')
    expect(ot25.r.stage).toBe('LIVE')
    expect(() => ot25.cmd('A', 'TIMEOUT')).toThrow('用完')
    // Even if OT continues to R26, quota stays 0 (1 total for OT, not 1 per round)
    ot25.finishCurrentRoundToNextPrep()
    if (ot25.r.stage !== 'FINISHED') {
      expect(ot25.r.timeoutPeriod).toBe('OT')
      expect(ot25.r.timeouts.A).toBe(0)
      expect(() => ot25.cmd('A', 'TIMEOUT')).toThrow('用完')
    }
  })

  it('keeps blind tactical choices strictly secret until reveal, then synchronously applies them to the engine', () => {
    // Advance two identical rooms from R1 to R3 so both sides have real multi-round economy
    const x = room(1, false)
    const baseline = room(1, false)
    x.start()
    baseline.start()
    for (let round = 0; round < 2; round++) {
      x.cmd('A', 'ROUND_READY')
      x.cmd('B', 'ROUND_READY')
      x.finishCurrentRoundToNextPrep()
      baseline.cmd('A', 'ROUND_READY')
      baseline.cmd('B', 'ROUND_READY')
      baseline.finishCurrentRoundToNextPrep()
    }
    const r3 = x.r.sim!.getSnapshot().round.roundNumber
    expect(r3).toBe(3)
    const mapSites = x.r.sim!.getSnapshot().map.sites
    if (!mapSites.includes('C')) {
      expect(() => x.cmd('A', 'INTENT', { intent: { buy: 'AUTO', tactic: 'EXECUTE_C', buff: 'CLUTCH_COMPOSURE' } })).toThrow('无 C 点')
    }

    // Trigger merged timeout so both A and B can pick buy + tactic + buff
    x.cmd('A', 'TIMEOUT')
    x.cmd('B', 'TIMEOUT')
    x.messages.B.length = 0

    // A submits secret choices and locks first
    x.cmd('A', 'INTENT', { intent: { buy: 'ECO', tactic: 'EXECUTE_B', buff: 'ANTI_ECO_PROTOCOL' } })
    // Opponent B receives ZERO messages on A's private INTENT edit
    expect(x.messages.B).toHaveLength(0)

    x.cmd('A', 'ROUND_READY')
    // Locked side cannot tamper after locking
    expect(() => x.cmd('A', 'INTENT', { intent: { buy: 'FULL_BUY', tactic: 'EXECUTE_A', buff: 'UTILITY_SYNC' } })).toThrow('已锁定')

    // Inspect EVERY message B received after A submitted & locked:
    // Must contain opponentReady: true, and ZERO plaintext of A's ECO / EXECUTE_B / ANTI_ECO_PROTOCOL
    const serializedToB = JSON.stringify(x.messages.B)
    expect(x.states.B?.opponentReady).toBe(true)
    expect(x.states.B?.intent).toEqual({ buy: 'AUTO', tactic: 'DEFAULT', buff: 'CLUTCH_COMPOSURE' })
    expect(x.states.B?.revealedTactics?.roundNumber).toBe(2)
    expect(serializedToB).not.toContain('EXECUTE_B')
    expect(serializedToB).not.toContain('ANTI_ECO_PROTOCOL')
    expect(serializedToB).not.toContain('"buy":"ECO"')

    // Now B submits their own secret choices and locks -> simultaneous reveal & engine commit!
    x.cmd('B', 'INTENT', { intent: { buy: 'FORCE_BUY', tactic: 'AGGRO_INFO', buff: 'UTILITY_SYNC' } })
    x.cmd('B', 'ROUND_READY')

    expect(x.r.stage).toBe('LIVE')
    expect(x.states.A?.revealedTactics).toEqual({
      mapIndex: 0,
      roundNumber: 3,
      timeoutSides: ['A', 'B'],
      A: { buy: 'ECO', tactic: 'EXECUTE_B', buff: 'ANTI_ECO_PROTOCOL' },
      B: { buy: 'FORCE_BUY', tactic: 'AGGRO_INFO', buff: 'UTILITY_SYNC' },
    })
    expect(x.states.B?.revealedTactics).toEqual(x.states.A?.revealedTactics)

    // Verify engine truly received BOTH sides' tactics, buys, and 3-round timeout buffs!
    const exported = x.r.sim!.exportSessionState(false)!
    expect(exported.coachBuyOrderA).toBe('ECO')
    expect(exported.coachBuyOrderB).toBe('FORCE_BUY')
    expect(exported.teamTacticA).toBe('EXECUTE_B')
    expect(exported.teamTacticB).toBe('AGGRO_INFO')
    expect(exported.timeoutBuffStateA?.buff).toBe('ANTI_ECO_PROTOCOL')
    expect(exported.timeoutBuffStateA?.remainingRounds).toBe(3)
    expect(exported.timeoutBuffStateB?.buff).toBe('UTILITY_SYNC')
    expect(exported.timeoutBuffStateB?.remainingRounds).toBe(3)

    // Verify real effect vs FULL_BUY + DEFAULT baseline on identical matchId/seed
    baseline.cmd('A', 'INTENT', { intent: { buy: 'FULL_BUY', tactic: 'DEFAULT', buff: 'CLUTCH_COMPOSURE' } })
    baseline.cmd('A', 'ROUND_READY')
    baseline.cmd('B', 'ROUND_READY')
    const baseExport = baseline.r.sim!.exportSessionState(false)!
    expect(baseExport.teamTacticA).toBe('DEFAULT')
    expect(baseExport.coachBuyOrderA).toBe('FULL_BUY')
    expect(x.r.sim!.getSnapshot().round.teamAEconomy!.equipmentValue).toBeLessThan(
      baseline.r.sim!.getSnapshot().round.teamAEconomy!.equipmentValue,
    )
    expect(x.decoded.A?.timeout.teamABuff?.buff).toBe('ANTI_ECO_PROTOCOL')
    expect(x.decoded.B?.timeout.teamBBuff?.buff).toBe('UTILITY_SYNC')
  })

  it('auto-commits defaults on timeout expiry without stalling and merges dual live-queued timeouts', () => {
    const x = room()
    x.start()
    // Neither side submits during BUY -> countdown expires -> starts LIVE cleanly with defaults
    x.advance(11000)
    expect(x.r.stage).toBe('LIVE')
    expect(x.states.A?.revealedTactics?.A).toEqual({ buy: 'AUTO', tactic: 'DEFAULT' })
    expect(x.states.A?.revealedTactics?.B).toEqual({ buy: 'AUTO', tactic: 'DEFAULT' })

    // Both A and B queue timeouts during R1 LIVE
    x.cmd('A', 'TIMEOUT')
    x.cmd('B', 'TIMEOUT')
    expect(x.r.queuedTimeouts).toEqual({ A: true, B: true })
    x.finishCurrentRoundToNextPrep()

    // R2 prep opens as a single merged TIMEOUT window for both, deducting 1 from each
    expect(x.r.stage).toBe('TIMEOUT')
    expect(x.r.timeoutSides).toEqual(['A', 'B'])
    expect(x.r.timeouts).toEqual({ A: 1, B: 1 })

    // Only A edits intent; B does nothing -> countdown expires -> auto-locks and starts LIVE without stalling
    x.cmd('A', 'INTENT', { intent: { buy: 'FORCE_BUY', tactic: 'FAKE_ROTATE', buff: 'CLUTCH_COMPOSURE' } })
    x.advance(31000)
    expect(x.r.stage).toBe('LIVE')
    expect(x.states.A?.revealedTactics?.A).toEqual({ buy: 'FORCE_BUY', tactic: 'FAKE_ROTATE', buff: 'CLUTCH_COMPOSURE' })
    expect(x.states.A?.revealedTactics?.B).toEqual({ buy: 'AUTO', tactic: 'DEFAULT', buff: 'CLUTCH_COMPOSURE' })
  })

  it('keeps normal snapshot cadence with 15ms timer jitter instead of skipping the next five ticks', () => {
    const x = room()
    x.start()
    x.cmd('A', 'ROUND_READY')
    x.cmd('B', 'ROUND_READY')
    const start = x.frameTimes.length
    for (let i = 0; i < 72; i++) x.advance(15, 1)
    const times = x.frameTimes.slice(start)
    expect(times.length).toBeGreaterThanOrEqual(11)
    const gaps = times.slice(1).map((t, i) => t - times[i]!).sort((a, b) => a - b)
    expect(gaps[Math.floor(gaps.length / 2)]).toBeLessThanOrEqual(105)
  })

  it('在截止时间与下一次 tick 之间拒绝迟到的战术、锁定和续暂停指令', () => {
    const x = room()
    x.start()
    for (const stage of ['BUY', 'TIMEOUT']) {
      if (stage === 'TIMEOUT') x.cmd('A', 'TIMEOUT')
      const deadline = x.r.deadline
      for (const type of ['INTENT', 'ROUND_READY', 'TIMEOUT']) {
        expect(() => x.r.command('B', { type, epoch: x.r.commandEpoch }, deadline)).toThrow('窗口已结束')
      }
      expect(x.r.deadline).toBe(deadline)
      expect(x.r.timeouts.B).toBe(2)
      expect(x.r.seats.B?.ready).toBe(false)
    }
  })

  it('拒绝在大厅判胜或在结算后利用掉线改写赛果', () => {
    const lobby = room()
    lobby.r.leave('B', lobby.now)
    lobby.advance(61000)
    expect(() => lobby.cmd('A', 'DISCONNECT_DECISION', { action: 'win' })).toThrow('当前阶段')
    expect(lobby.r.result).toBeUndefined()
    const x = room()
    x.start()
    x.r.leave('B', x.now)
    x.advance(61000)
    x.cmd('A', 'DISCONNECT_DECISION', { action: 'win' })
    const result = x.r.result
    for (const action of ['ai', 'win']) expect(() => x.cmd('A', 'DISCONNECT_DECISION', { action })).toThrow('当前阶段')
    expect(x.r.result).toBe(result)
  })

  it('freezes on disconnect, resumes same match, and exposes decision after sixty seconds', () => {
    const x = room()
    x.start()
    const id = x.r.matchId
    x.r.leave('B', x.now)
    x.advance(1000)
    x.r.resume('B', x.now)
    expect(x.r.matchId).toBe(id)
    expect(x.r.seats.B?.connected).toBe(true)
    x.r.leave('B', x.now)
    x.advance(61000)
    expect(x.r.state('A', x.now).disconnected?.deadline).toBeLessThan(x.now)
    x.cmd('A', 'DISCONNECT_DECISION', { action: 'win' })
    expect(x.r.result?.winner).toBe('A')
    expect(x.r.result?.forfeit).toBe(true)
  })

  it.each([1, 3] as const)('BO%i keeps server-authoritative final snapshots identical and rematches without rewards', bestOf => {
    const x = room(bestOf)
    x.start()
    const id = x.r.matchId
    for (let i = 0; i < 18000 && x.r.stage !== 'FINISHED'; i++) x.advance(1000, 240)
    expect(x.r.stage).toBe('FINISHED')
    expect(x.r.ledger.length).toBeGreaterThanOrEqual(13)
    expect(x.r.result?.rounds).toEqual(x.r.ledger)
    const a = x.messages.A.filter(m => m.type === 'FRAME').pop()
    const b = x.messages.B.filter(m => m.type === 'FRAME').pop()
    expect(a?.type).toBe('FRAME')
    expect(b?.type).toBe('FRAME')
    if (a?.type === 'FRAME' && b?.type === 'FRAME') {
      expect(a.frame.seriesTotals).toEqual(b.frame.seriesTotals)
      expect(a.frame.seriesTotals).toEqual(x.r.sim!.getSnapshot().seriesTotals)
      expect(a.frame.round.roundHistory).toEqual(b.frame.round.roundHistory)
    }
    x.r.intents.A.tactic = 'EXECUTE_B'
    x.cmd('A', 'REMATCH')
    x.cmd('B', 'REMATCH')
    expect(x.r.matchId).not.toBe(id)
    expect(x.r.state('A', x.now).intent.tactic).toBe('DEFAULT')
    expect(x.r.stage).toBe('BP')
  }, 120000)
})
