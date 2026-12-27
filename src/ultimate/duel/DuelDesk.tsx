import { useEffect, useMemo, useRef, useState } from 'react'
import { MatchErrorBoundary } from '../../components/broadcast/MatchErrorBoundary'
import { LiveMatchView, type IndependentSession } from '../../components/broadcast/LiveMatchView'
import { AudioEngine } from '../../engine/AudioEngine'
import { createMatchStore } from '../../store/useMatchStore'
import { chooseCombatAwards, completeACS } from '../../engine/CombatScore'
import { MAPS_BY_ID } from '../../data/maps'
import { cards, pool } from '../pool'
import { read, type Club } from '../club'
import { Portrait } from '../Collectibles'
import {
  DUEL_PROTOCOL_VERSION,
  average,
  buffs,
  buys,
  defaultIntent,
  emotes,
  lineupIssue,
  rentals,
  tactics,
  type Intent,
  type RoomState,
  type Rules,
  type ServerMessage,
  type Side,
  type WireFrame,
} from './model'
import { FrameFeed } from './feed'
import { applyPatch, mergeState } from './codec'
import { FirstVisitFanNotice, FooterFanDisclaimer } from '../../components/lobby/FanWorkDisclaimer'
import './duel.css'

import { POOL_VERSION, BETA_HONORS_KEY as historyKey, BETA_RESUME_KEY as resumeKey } from '../version'

type Resume = { code: string; side: Side; token: string }
function storedResume(): Resume | undefined {
  try {
    const raw = JSON.parse(sessionStorage.getItem(resumeKey) || 'null')
    return raw && /^\d{6}$/.test(raw.code) && typeof raw.token === 'string' ? raw : undefined
  } catch {
    return undefined
  }
}
function getClub(): Club | undefined {
  try {
    return read(localStorage)
  } catch {
    return undefined
  }
}
function relayURL() {
  const local = ['localhost', '127.0.0.1'].includes(location.hostname)
  if (!local) return (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws/duel'
  if (location.port === '4308' || location.port === '4309') return 'ws://' + location.hostname + ':8808/ws/duel'
  if (location.port === '4306' || location.port === '4307') return 'ws://' + location.hostname + ':8806/ws/duel'
  if (location.port === '4304' || location.port === '4305') return 'ws://' + location.hostname + ':8804/ws/duel'
  if (location.port === '4303') return 'ws://' + location.hostname + ':8803/ws/duel'
  if (location.port === '4302') return 'ws://' + location.hostname + ':8802/ws/duel'
  const port =
    location.port === '4301'
      ? ':8801'
      : location.port === '4300'
        ? ':8800'
        : location.port === '4299'
          ? ':8799'
          : location.port === '4298'
            ? ':8798'
            : ':8787'
  return 'ws://' + location.hostname + port + '/ws/duel'
}

type Send = (type: string, fields?: Record<string, unknown>) => void

const labelBuy: Record<string, string> = {
  AUTO: '自动配枪',
  FULL_BUY: '全起 Full Buy',
  FORCE_BUY: '强起 Force',
  HALF_BUY: '半起 Semi',
  ECO: '存钱 Eco',
}
const labelTacticAtk: Record<string, string> = {
  DEFAULT: '默认控图',
  EXECUTE_A: 'A区烟闪爆弹',
  EXECUTE_B: 'B区烟闪爆弹',
  EXECUTE_C: 'C区烟闪爆弹',
  FAKE_ROTATE: '假打转点',
  AGGRO_INFO: '前压抢信息',
  SAVE: '保枪存经济',
}
const labelTacticDef: Record<string, string> = {
  DEFAULT: '常规布防',
  EXECUTE_A: '重防 A 点',
  EXECUTE_B: '重防 B 点',
  EXECUTE_C: '重防 C 点',
  FAKE_ROTATE: '灵活转点',
  AGGRO_INFO: '前压抢信息',
  SAVE: '保枪撤离',
}
const labelBuff: Record<string, string> = {
  CLUTCH_COMPOSURE: '稳住队内心态（残局/抗压↑）',
  ANTI_ECO_PROTOCOL: '复盘对手习惯（架枪/补枪↑）',
  UTILITY_SYNC: '提速爆弹执行（道具/突破↑）',
  PISTOL_EXECUTE_BOOST: '铁血回防纪律（转点/回防↑）',
}
const labelBuffShort: Record<string, string> = {
  CLUTCH_COMPOSURE: '稳住心态',
  ANTI_ECO_PROTOCOL: '复盘对手',
  UTILITY_SYNC: '道具协同',
  PISTOL_EXECUTE_BOOST: '回防纪律',
}
const labelPeriod: Record<string, string> = {
  H1: '上半场',
  H2: '下半场',
  OT: '加时赛',
}
const mapPoolList = ['abyss', 'bind', 'corrode', 'haven', 'lotus', 'summit', 'sunset'] as const

function tacticLabel(code: string, attacking: boolean | undefined) {
  return (attacking === false ? labelTacticDef : labelTacticAtk)[code] || code
}

function Countdown({ state, showBar = false, maxSeconds }: { state: RoomState; showBar?: boolean; maxSeconds?: number }) {
  const [ms, setMs] = useState(() => state.deadline - state.now)
  useEffect(() => {
    const t = performance.now()
    const update = () => setMs(state.deadline - state.now - (performance.now() - t))
    update()
    const id = window.setInterval(update, 100)
    return () => window.clearInterval(id)
  }, [state.deadline, state.now])
  const sec = state.deadline ? Math.max(0, Math.ceil(ms / 1000)) : 0
  const pct = maxSeconds && state.deadline ? Math.max(0, Math.min(100, (ms / (maxSeconds * 1000)) * 100)) : 0
  if (showBar) {
    return (
      <div className="duel-timer-bar" data-testid="duel-timeout-progress">
        <div className="duel-timer-track">
          <span className="duel-timer-fill" style={{ width: pct + '%' }} />
        </div>
        <b className="duel-clock">{state.deadline ? sec + 's' : '—'}</b>
      </div>
    )
  }
  return <b className="duel-clock">{state.deadline ? sec + 's' : '—'}</b>
}

function honor(state: RoomState) {
  if (!state.result) return
  try {
    const list = JSON.parse(localStorage.getItem(historyKey) || '[]') as { id: string; digest: string; winner: Side; score: number[] }[]
    if (!list.some(r => r.id === state.matchId)) {
      localStorage.setItem(
        historyKey,
        JSON.stringify([{ id: state.matchId, ...state.result, rounds: undefined, teams: [state.seats.A?.name, state.seats.B?.name] }, ...list].slice(0, 50)),
      )
    }
  } catch {
    /* purely honorary result never writes collection */
  }
}

function VsCardArray({ side, ids, title, statusText, ready, isSelf }: { side: Side; ids: string[]; title: string; statusText: string; ready: boolean; isSelf: boolean }) {
  const avg = ids.length === 5 ? average(ids).toFixed(1) : '—'
  return (
    <div className={'duel-vs-camp camp-' + side + (ready ? ' is-ready' : '')}>
      <div className="duel-camp-head">
        <div>
          <span className="duel-camp-tag">{side === 'A' ? 'TEAM A · 红方' : 'TEAM B · 青方'}{isSelf ? ' · 我方' : ''}</span>
          <h3>{title}</h3>
        </div>
        <div className="duel-camp-meta">
          <span className={'duel-led ' + (ready ? 'led-ready' : title === '等待好友加入' ? 'led-wait' : 'led-prep')}>{statusText}</span>
          <b>均评 {avg}</b>
        </div>
      </div>
      <div className="duel-vs-cards">
        {Array.from({ length: 5 }, (_, i) => {
          const id = ids[i]
          const card = id ? cards[id] : undefined
          return (
            <div key={i} className={'duel-vs-slot' + (card ? ' filled grade-' + card.grade : ' empty')}>
              {card ? (
                <>
                  <Portrait image={card.image} name={card.name} />
                  <span className="duel-slot-ovr">{card.ovr}</span>
                  <span className="duel-slot-grade">{card.grade}</span>
                  <div className="duel-slot-info">
                    <strong>{card.name}</strong>
                    <small>{card.role} · {card.team}</small>
                  </div>
                </>
              ) : (
                <div className="duel-slot-blank">
                  <span>0{i + 1}</span>
                  <small>待锁定</small>
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

export default function DuelDesk({ exit }: { exit: () => void }) {
  if (/\.(tcloudbaseapp\.com|github\.io)\.?$/i.test(location.hostname)) {
    return <main className="duel-shell duel-studio">
      <FirstVisitFanNotice />
      <section className="duel-stage duel-entry">
        <div className="duel-entry-hero">
          <small>传奇典藏 · 好友实时对决</small>
          <h1>约好友对战，请前往主站</h1>
          <p>当前为纯静态加速镜像，完整支持《传奇典藏》全部单人玩法，包括开包、杯赛、培养、巅峰融合、SBC 和图鉴。</p>
        </div>
        <div className="duel-entry-card">
          <p>实时联机需要主站中继。两站的本地存档各自独立。</p>
          <a className="duel-primary duel-mirror-link" href="https://djmgr.cn/?legends" target="_blank" rel="noopener noreferrer">打开主站 · https://djmgr.cn/?legends</a>
          <button onClick={exit}>返回典藏</button>
        </div>
      </section>
      <FooterFanDisclaimer />
    </main>
  }
  return <LiveDuelDesk exit={exit} />
}

function LiveDuelDesk({ exit }: { exit: () => void }) {
  const [club] = useState(getClub)
  const [resume, setResume] = useState(storedResume)
  const [code, setCode] = useState(() => new URLSearchParams(location.search).get('room') || '')
  const [name, setName] = useState('传奇队')
  const [rules, setRules] = useState<Rules>({ bestOf: 1, fair: false, bpSeconds: 15, vision: 'observer' })
  const [state, setState] = useState<RoomState>()
  const stateRef = useRef<RoomState | undefined>(undefined)
  const previousFrame = useRef<WireFrame | undefined>(undefined)
  const [liveMeta, setLiveMeta] = useState<{ mapId: WireFrame['mapId']; roundNumber: number; attackingSide: Side; mapIndex: number }>()
  const socketRef = useRef<WebSocket | undefined>(undefined)
  const resumeRef = useRef(resume)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!error) return
    const timer = window.setTimeout(() => setError(''), 4000)
    return () => window.clearTimeout(timer)
  }, [error])
  const [connected, setConnected] = useState(false)
  const [frameReady, setFrameReady] = useState('')
  const [final, setFinal] = useState<WireFrame>()
  const [emote, setEmote] = useState('')
  const [flash, setFlash] = useState<{ side: Side; card: string; text: string }>()
  const emoteTimer = useRef<number | undefined>(undefined)
  const flashTimer = useRef<number | undefined>(undefined)
  const lastKill = useRef<string | undefined>(undefined)
  const [feed] = useState(() => new FrameFeed())
  const [lineup, setLineup] = useState<string[]>(() => club?.squad.filter(id => cards[id] && club.owned[id]) ?? [])
  const reconnectTimer = useRef<number | undefined>(undefined)
  const stopped = useRef(false)

  function send(type: string, fields: Record<string, unknown> = {}) {
    const ws = socketRef.current
    const s = stateRef.current
    if (ws?.readyState !== WebSocket.OPEN || !s) {
      setError('连接未就绪')
      return
    }
    setError('')
    ws.send(JSON.stringify({ v: DUEL_PROTOCOL_VERSION, poolVersion: POOL_VERSION, type, room: s.code, match: s.matchId, epoch: s.commandEpoch, ...fields }))
  }

  function connect(request: Record<string, unknown>) {
    if (socketRef.current && (socketRef.current.readyState === WebSocket.CONNECTING || socketRef.current.readyState === WebSocket.OPEN)) return
    setError('')
    const ws = new WebSocket(relayURL())
    let welcomed = false
    socketRef.current = ws
    previousFrame.current = undefined
    ws.onopen = () => {
      if (stopped.current) {
        ws.close()
        return
      }
      setConnected(true)
      ws.send(JSON.stringify({ v: DUEL_PROTOCOL_VERSION, poolVersion: POOL_VERSION, ...request }))
    }
    ws.onmessage = e => {
      if (socketRef.current !== ws) return
      let m: ServerMessage
      try {
        m = JSON.parse(String(e.data))
      } catch {
        return
      }
      if (m.type === 'WELCOME') {
        if (m.poolVersion !== POOL_VERSION || m.protocolVersion !== DUEL_PROTOCOL_VERSION) {
          setError('对决协议或卡池版本不匹配，请刷新双方客户端')
          resumeRef.current = undefined
          setResume(undefined)
          try {
            sessionStorage.removeItem(resumeKey)
          } catch {}
          ws.close()
          return
        }
        welcomed = true
        const info = { token: m.token, code: m.code, side: m.side }
        resumeRef.current = info
        setResume(info)
        setCode(m.code)
        try {
          sessionStorage.setItem(resumeKey, JSON.stringify(info))
          history.replaceState(null, '', '?legends&room=' + m.code)
        } catch {}
      } else if (m.type === 'STATE') {
        const next = mergeState(stateRef.current, m.state)
        if (stateRef.current && next.matchId !== stateRef.current.matchId) {
          previousFrame.current = undefined
          setFrameReady('')
          setLiveMeta(undefined)
          setFinal(undefined)
          window.clearTimeout(emoteTimer.current)
          window.clearTimeout(flashTimer.current)
          setFlash(undefined)
          setEmote('')
          setError('')
        }
        stateRef.current = next
        setState(next)
        if (next.result) honor(next)
      } else if (m.type === 'FRAME' || m.type === 'FRAME_DELTA') {
        const s = stateRef.current
        if (!s) return
        if (m.type === 'FRAME_DELTA' && previousFrame.current?.seq !== m.base) {
          ws.close()
          return
        }
        const frame = m.type === 'FRAME' ? m.frame : (applyPatch(previousFrame.current, m.delta) as WireFrame)
        previousFrame.current = frame
        feed.accept(frame, s)
        setFrameReady(frame.matchId)
        setLiveMeta(prev =>
          prev && prev.mapId === frame.mapId && prev.roundNumber === frame.round.roundNumber && prev.attackingSide === frame.round.attackingSide && prev.mapIndex === frame.bo3.currentMapIndex
            ? prev
            : { mapId: frame.mapId, roundNumber: frame.round.roundNumber, attackingSide: frame.round.attackingSide, mapIndex: frame.bo3.currentMapIndex },
        )
        if (frame.phase === 'MATCH_END') setFinal(frame)
        const k = frame.killFeed[0]
        const id = k && [frame.matchId, frame.bo3.currentMapIndex, k.id].join('/')
        if (k && id !== lastKill.current) {
          lastKill.current = id
          const card = s.versions[k.killerId]
          if (cards[card ?? '']?.grade === 'S') {
            const count = frame.killFeed.filter(x => x.killerId === k.killerId && x.roundNumber === k.roundNumber).length
            if (k.isFirstBlood || count >= 2) {
              setFlash({ side: k.killerSide, card: card!, text: k.isFirstBlood ? '首杀高光' : count + 'K 高光' })
              window.clearTimeout(flashTimer.current)
              flashTimer.current = window.setTimeout(() => setFlash(undefined), 2600)
            }
          }
        }
      } else if (m.type === 'ERROR') {
        setError(m.message)
        if (!welcomed) {
          stateRef.current = undefined
          setState(undefined)
          resumeRef.current = undefined
          setResume(undefined)
          ws.close()
          try {
            sessionStorage.removeItem(resumeKey)
            history.replaceState(null, '', '?legends')
          } catch {}
        }
      } else if (m.type === 'EMOTE') {
        setEmote((m.side === stateRef.current?.side ? '我方' : '对手') + '：' + m.text)
        window.clearTimeout(emoteTimer.current)
        emoteTimer.current = window.setTimeout(() => setEmote(''), 2200)
      }
    }
    ws.onerror = () => setError('无法连接对决服务，检查本地服务是否已启动')
    ws.onclose = () => {
      if (socketRef.current !== ws) return
      setConnected(false)
      socketRef.current = undefined
      if (!stopped.current && resumeRef.current) {
        reconnectTimer.current = window.setTimeout(() => {
          const r = resumeRef.current
          if (r) connect({ type: 'RESUME', code: r.code, token: r.token })
        }, 1000)
      }
    }
  }

  useEffect(() => {
    stopped.current = false
    const r = resumeRef.current
    if (r && (!code || r.code === code)) connect({ type: 'RESUME', code: r.code, token: r.token })
    else if (/^\d{6}$/.test(code)) connect({ type: 'JOIN', code, name })
    const interval = window.setInterval(() => {
      const ws = socketRef.current
      if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ v: DUEL_PROTOCOL_VERSION, poolVersion: POOL_VERSION, type: 'PING' }))
    }, 27000)
    return () => {
      stopped.current = true
      window.clearInterval(interval)
      window.clearTimeout(reconnectTimer.current)
      window.clearTimeout(emoteTimer.current)
      window.clearTimeout(flashTimer.current)
      socketRef.current?.close()
      socketRef.current = undefined
      feed.dispose()
    }
  }, [])

  const leave = () => {
    stopped.current = true
    resumeRef.current = undefined
    setResume(undefined)
    try {
      sessionStorage.removeItem(resumeKey)
    } catch {}
    socketRef.current?.close()
    exit()
  }

  const roomInvite = state ? location.origin + location.pathname + '?legends&room=' + state.code : ''
  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setError('已复制到剪贴板')
    } catch {
      setError('请长按或手动复制上方内容')
    }
  }

  const [intent, setIntent] = useState<Intent>(defaultIntent)
  useEffect(() => {
    if (state) setIntent(state.intent)
  }, [state?.intent.buy, state?.intent.tactic, state?.intent.buff, state?.matchId, state?.commandEpoch])

  function changeIntent(patch: Partial<Intent>) {
    const n = { ...intent, ...patch }
    setIntent(n)
    send('INTENT', { intent: n })
  }

  const seat = state?.seats[state.side]
  const localCards = useMemo(() => pool.filter(p => !!club?.owned[p.id]), [club])
  const report = state?.result
  const currentMap = liveMeta ? MAPS_BY_ID[liveMeta.mapId] : undefined
  const hasSiteC = currentMap ? currentMap.sites.includes('C') : false
  const visibleTactics = useMemo(() => tactics.filter(t => t !== 'EXECUTE_C' || hasSiteC), [hasSiteC])
  const ownAttacking = liveMeta && state ? liveMeta.attackingSide === state.side : undefined

  const timeoutCallersLabel = state
    ? state.timeoutSides.map(s => (s === state.side ? '我方' : '对手') + ' · ' + (state.seats[s]?.name || s + '队')).join(' & ')
    : ''
  const canRequestTimeout = Boolean(
    state &&
      connected &&
      !state.disconnected &&
      state.timeouts[state.side] > 0 &&
      ((state.stage === 'LIVE' && !state.queuedTimeouts[state.side]) ||
        state.stage === 'BUY' ||
        (state.stage === 'TIMEOUT' && !state.timeoutSides.includes(state.side))),
  )
  const timeoutBtnLabel = !state
    ? '请求战术暂停'
    : state.stage === 'LIVE'
      ? state.queuedTimeouts[state.side]
        ? '已预约下回合暂停'
        : state.timeouts[state.side] <= 0
          ? '暂停已用尽 (0/' + state.timeoutMax + ')'
          : '预约下回合暂停 (' + state.timeouts[state.side] + '/' + state.timeoutMax + ')'
      : state.stage === 'TIMEOUT'
        ? state.timeoutSides.includes(state.side)
          ? '本回合暂停进行中'
          : state.timeouts[state.side] <= 0
            ? '暂停已用尽 (0/' + state.timeoutMax + ')'
            : '同步发起我方暂停 (' + state.timeouts[state.side] + '/' + state.timeoutMax + ')'
        : state.timeouts[state.side] <= 0
          ? '暂停已用尽 (0/' + state.timeoutMax + ')'
          : '请求战术暂停 (' + state.timeouts[state.side] + '/' + state.timeoutMax + ')'

  const revealed = state?.revealedTactics
  const showRevealed = Boolean(
    state &&
      revealed &&
      state.stage === 'LIVE' &&
      (!liveMeta || (revealed.mapIndex === liveMeta.mapIndex && revealed.roundNumber === liveMeta.roundNumber)),
  )

  const board = state && (
    <section className="duel-control duel-studio-bar" data-testid="duel-control">
      <div className="duel-studio-top">
        <div className="duel-studio-id">
          <span className="duel-live-dot" />
          <strong>VCT STUDIO · 房间 {state.code}</strong>
          <span className={'duel-side-chip side-' + state.side}>{state.side === 'A' ? 'A队 · 红方' : 'B队 · 青方'}</span>
          <span className="duel-conn-pill">{connected ? 'LIVE 同步 ' + state.speed + 'x' : '重连中…'}</span>
        </div>
        <div className="duel-studio-badges">
          <strong className="duel-badge-observer" data-testid="duel-vision-mode">
            全图 2.5D 转播视角
          </strong>
          <span className="duel-period-tag" data-testid="duel-timeout-period">
            {labelPeriod[state.timeoutPeriod] || state.timeoutPeriod} · 暂停配额 {state.timeoutMax}
          </span>
          <Countdown state={state} />
        </div>
      </div>

      <div className="duel-studio-teams">
        {(['A', 'B'] as const).map(s => (
          <div key={s} className={'duel-mini-team duel-team-' + s}>
            <span className="duel-mini-name">{state.seats[s]?.name}</span>
            <b data-testid={'duel-timeouts-' + s}>
              暂停 {state.timeouts[s]}/{state.timeoutMax}
            </b>
            <span className="duel-quota-dots" aria-hidden="true">
              {Array.from({ length: state.timeoutMax }, (_, idx) => (
                <i key={idx} className={idx < state.timeouts[s] ? 'on' : ''} />
              ))}
            </span>
            {state.queuedTimeouts[s] && (
              <em className="duel-queued-tag" data-testid={'duel-timeout-queued-' + s}>
                已预约下回合暂停
              </em>
            )}
            {state.bonds[s].map(b => (
              <b key={b} className="duel-bond-pill">◆ {b}</b>
            ))}
          </div>
        ))}
      </div>

      <div className="duel-line duel-peak-strip">
        {(['A', 'B'] as const).map(s => (
          <div key={s} className={'duel-team-' + s}>
            {state.seats[s]?.lineup
              .filter(id => cards[id]?.grade === 'S')
              .map(id => (
                <span key={id}>
                  <Portrait image={cards[id]!.image} name={cards[id]!.name} /> S · {cards[id]!.name}
                </span>
              ))}
          </div>
        ))}
      </div>

      {state.stage !== 'FINISHED' && state.disconnected && (
        <div className="duel-alert">
          对手掉线，60秒重连保护中。
          {state.now >= state.disconnected.deadline && state.disconnected.side !== state.side && (
            <>
              <button onClick={() => send('DISCONNECT_DECISION', { action: 'ai' })}>AI 接管完赛</button>
              <button onClick={() => send('DISCONNECT_DECISION', { action: 'win' })}>判定我方获胜</button>
            </>
          )}
        </div>
      )}

      {state.stage === 'TIMEOUT' && (
        <div className="duel-timeout-banner" data-testid="duel-timeout">
          <div className="duel-timeout-head">
            <div className="duel-timeout-title">
              <span className="duel-lock-glow">🔒 暗选保密锁定</span>
              <strong>⏸ VCT 战术暂停窗 · 发起方：{timeoutCallersLabel}</strong>
            </div>
            <span className="duel-opponent-pill" data-testid="duel-opponent-status">
              对手状态：{state.opponentReady ? '已锁定战术 ✓' : '等待调整…'}
            </span>
          </div>
          <Countdown state={state} showBar maxSeconds={30} />
          <p className="duel-blind-note">
            暗选保密：双方指令全程加密互不可见，双方锁定或 30s 倒计时结束后同步揭示并直接开打（回合中无实时微操）。
          </p>
        </div>
      )}

      {state.stage === 'BUY' && (
        <div className="duel-prep-banner" data-testid="duel-buy-panel">
          <div className="duel-prep-head">
            <span className="duel-lock-glow">🔒 备战暗选保密</span>
            <span>双方经济与战术互不可见，锁定或倒计时结束同步揭示</span>
            <strong className="duel-opponent-pill" data-testid="duel-opponent-status">
              对手状态：{state.opponentReady ? '已锁定战术 ✓' : '等待调整…'}
            </strong>
          </div>
          <Countdown state={state} showBar maxSeconds={10} />
        </div>
      )}

      {(state.stage === 'BUY' || state.stage === 'TIMEOUT') && (
        <div className="duel-intents" data-testid="duel-tactic-controls">
          <label>
            经济策略
            <select aria-label="联机经济" disabled={seat?.ready || !connected} value={intent.buy} onChange={e => changeIntent({ buy: e.target.value as Intent['buy'] })}>
              {buys.map(t => (
                <option key={t} value={t}>
                  {labelBuy[t]}
                </option>
              ))}
            </select>
          </label>
          <label>
            战术与站位重心
            <select aria-label="联机战术" disabled={seat?.ready || !connected} value={intent.tactic} onChange={e => changeIntent({ tactic: e.target.value as Intent['tactic'] })}>
              {visibleTactics.map(t => (
                <option key={t} value={t}>
                  {tacticLabel(t, ownAttacking)}
                </option>
              ))}
            </select>
          </label>
          {state.stage === 'TIMEOUT' && state.timeoutSides.includes(state.side) && (
            <label>
              暂停针对重点（3回合）
              <select aria-label="暂停加成" disabled={seat?.ready || !connected} value={intent.buff} onChange={e => changeIntent({ buff: e.target.value as Intent['buff'] })}>
                {buffs.map(t => (
                  <option key={t} value={t}>
                    {labelBuff[t]}
                  </option>
                ))}
              </select>
            </label>
          )}
          <button
            className="duel-primary"
            data-testid="duel-round-ready"
            disabled={seat?.ready || !connected}
            onClick={() => send('ROUND_READY', { intent })}
          >
            {seat?.ready ? '已锁定战术 ✓' : state.stage === 'TIMEOUT' ? '锁定暂停战术' : '锁定本回合战术'}
          </button>
        </div>
      )}

      {showRevealed && revealed && (
        <div className="duel-revealed" data-testid="duel-revealed-tactics">
          <strong>
            R{revealed.roundNumber} 战术同步揭示{revealed.timeoutSides.length ? ' · 暂停增益生效' : ''}
          </strong>
          <span className="duel-team-A">
            A：{labelBuy[revealed.A.buy]} / {tacticLabel(revealed.A.tactic, liveMeta ? liveMeta.attackingSide === 'A' : undefined)}
            {revealed.A.buff ? ' / ' + labelBuffShort[revealed.A.buff] : ''}
          </span>
          <span className="duel-team-B">
            B：{labelBuy[revealed.B.buy]} / {tacticLabel(revealed.B.tactic, liveMeta ? liveMeta.attackingSide === 'B' : undefined)}
            {revealed.B.buff ? ' / ' + labelBuffShort[revealed.B.buff] : ''}
          </span>
        </div>
      )}

      <div className="duel-line duel-action-strip">
        {(state.stage === 'BUY' || state.stage === 'LIVE' || state.stage === 'TIMEOUT') && (
          <button className="duel-timeout-cta" data-testid="duel-timeout-btn" disabled={!canRequestTimeout} onClick={() => send('TIMEOUT')}>
            {timeoutBtnLabel}
          </button>
        )}
        {emotes.map(t => (
          <button key={t} onClick={() => send('EMOTE', { text: t })}>
            {t}
          </button>
        ))}
      </div>
      {emote && <div className="duel-emote-toast" role="status">{emote}</div>}
      {flash && (
        <div className={'duel-flash duel-team-' + flash.side} data-testid="duel-spotlight">
          <Portrait name={cards[flash.card]!.name} image={cards[flash.card]!.image} />
          <strong>
            {flash.side === state.side ? '我方' : '对手'} · {cards[flash.card]!.name}　{flash.text}
          </strong>
        </div>
      )}
      {error && <p role="status">{error}</p>}
    </section>
  )

  const resultFooter = state && report && (
    <div className="duel-report" data-testid="duel-result" data-digest={report.digest}>
      <h3>
        {report.winner} · {state.seats[report.winner]?.name} 获胜 · {report.forfeit ? '判胜' : '纯荣誉赛'}
      </h3>
      <p>
        A · {state.seats.A?.name} {report.score.join(' : ')} B · {state.seats.B?.name} · {report.rounds.length} 回合
      </p>
      <p>不掉卡包、不推进 SBC/杯赛 · {report.digest.slice(0, 12)}</p>
      {final && <Mvp frame={final} state={state} />}
      <button className="duel-primary" data-testid="duel-rematch" disabled={seat?.rematch || !!state.disconnected || !!state.seats.A?.ai || !!state.seats.B?.ai} onClick={() => send('REMATCH')}>
        {state.disconnected || state.seats.A?.ai || state.seats.B?.ai ? '好友离线，暂不可重赛' : seat?.rematch ? '等待好友确认' : '原阵再来一局'}
      </button>
      <button onClick={() => void exportReport(state, final)}>保存战报图片</button>
      <button
        onClick={() =>
          copy(
            'VCT 传奇典藏 · 好友对决 ' +
              state.seats.A?.name +
              ' ' +
              report.score.join(':') +
              ' ' +
              state.seats.B?.name +
              ' · 胜方 ' +
              state.seats[report.winner]?.name +
              ' · ' +
              report.digest.slice(0, 12),
          )
        }
      >
        复制分享战报
      </button>
      <button onClick={leave}>返回典藏</button>
    </div>
  )

  if (
    state?.teams &&
    frameReady === state.matchId &&
    (state.stage === 'BUY' || state.stage === 'LIVE' || state.stage === 'TIMEOUT' || state.stage === 'FINISHED') &&
    !report?.forfeit
  ) {
    return <DuelLive key={state.matchId} state={state} feed={feed} send={send} board={board} footer={resultFooter} leave={leave} />
  }
  if (state?.stage === 'FINISHED') {
    return (
      <main className="duel-shell">
        {resultFooter}
        <FooterFanDisclaimer />
      </main>
    )
  }

  return (
    <main className="duel-shell duel-studio">
      <FirstVisitFanNotice />
      <header className="duel-studio-header">
        <button className="duel-back-btn" onClick={leave}>← 返回典藏</button>
        <div className="duel-brand-title">
          <small>VCT STUDIO 2.0 // LIVE ARENA</small>
          <strong>好友实时对决 · 全图 2.5D 转播演播室</strong>
        </div>
        <span className={'duel-status-chip ' + (connected ? 'online' : '')}>{connected ? '● 演播室已连线' : '○ 待创建/加入'}</span>
      </header>
      {error && (
        <div role="status" className={error==='已复制到剪贴板'?'duel-copy-success':'duel-alert'}>
          {error}
        </div>
      )}
      {!state ? (
        <section className="duel-stage duel-entry" data-testid="duel-entry-stage">
          <div className="duel-entry-hero">
            <small>BROADCAST MATCHMAKING</small>
            <h1>VCT 好友约战演播室</h1>
            <p>基础 60 卡池纯荣誉竞技（禁用培养加成与巅峰卡）· 双方实时 2.5D 全图转播与教练战术博弈</p>
            <div className="duel-feature-pills">
              <span>全图 2.5D 转播视角</span>
              <span>VCT 教练暂停 2+2+1</span>
              <span>备战暗选保密揭示</span>
              <span>蓝紫公平房 ≤84 / 经典战</span>
            </div>
          </div>

          <div className="duel-entry-grid">
            <div className="duel-entry-card">
              <h2>创建约战房间</h2>
              <label>
                战队简称
                <input value={name} maxLength={20} onChange={e => setName(e.target.value)} />
              </label>
              <div className="duel-intents">
                <label>
                  赛制
                  <select aria-label="联机赛制" value={rules.bestOf} onChange={e => setRules({ ...rules, bestOf: Number(e.target.value) as 1 | 3 })}>
                    <option value={1}>BO1 单图决胜</option>
                    <option value={3}>BO3 三图两胜</option>
                  </select>
                </label>
                <label>
                  房规
                  <select aria-label="联机房规" value={rules.fair ? 'fair' : 'peak'} onChange={e => setRules({ ...rules, fair: e.target.value === 'fair' })}>
                    <option value="peak">无限制经典战</option>
                    <option value="fair">蓝紫公平房 ≤84</option>
                  </select>
                </label>
                <label>
                  BP 时长
                  <select aria-label="BP时长" value={rules.bpSeconds} onChange={e => setRules({ ...rules, bpSeconds: Number(e.target.value) as 15 | 30 })}>
                    <option value={15}>15 秒快节奏</option>
                    <option value={30}>30 秒深度博弈</option>
                  </select>
                </label>
              </div>
              <button className="duel-primary duel-full-btn" data-testid="duel-create" disabled={connected} onClick={() => connect({ type: 'CREATE', name, rules })}>
                开启演播室房间 →
              </button>
            </div>

            <div className="duel-entry-card">
              <h2>输入房间号加入</h2>
              <p className="duel-entry-hint">输入好友发来的 6 位数字房间号，或直接打开好友邀请链接自动入席 B 队。</p>
              <label>
                战队简称
                <input value={name} maxLength={20} onChange={e => setName(e.target.value)} />
              </label>
              <label>
                6 位数字房间号
                <input aria-label="6位房间号" placeholder="例如 482910" value={code} maxLength={6} inputMode="numeric" onChange={e => setCode(e.target.value.replace(/\D/g, ''))} />
              </label>
              <button className="duel-primary duel-full-btn" data-testid="duel-join" disabled={connected || !/^\d{6}$/.test(code)} onClick={() => connect({ type: 'JOIN', code, name })}>
                加入演播室对决 →
              </button>
              {resume && (
                <button className="duel-full-btn" onClick={() => connect({ type: 'RESUME', code: resume.code, token: resume.token })}>
                  恢复上次房间 {resume.code}
                </button>
              )}
            </div>
          </div>

          <div className="duel-map-strip">
            <small>本季 7 图轮换池</small>
            <div className="duel-map-chips">
              {mapPoolList.map(id => (
                <div key={id} className="duel-map-chip">
                  <strong>{MAPS_BY_ID[id].nameZh}</strong>
                  <span>{id.toUpperCase()} · {MAPS_BY_ID[id].sites.join('/')} 点</span>
                </div>
              ))}
            </div>
          </div>
        </section>
      ) : state.stage === 'LOBBY' ? (
        <section className="duel-stage duel-lobby-studio" data-testid="duel-vs-stage">
          <div className="duel-vs-topbar">
            <div className="duel-invite-card">
              <small>ROOM CODE · 邀请码</small>
              <div className="duel-invite-row">
                <h1 data-testid="duel-room-code">{state.code}</h1>
                <button className="duel-primary" onClick={() => copy(roomInvite)}>复制邀请链接</button>
              </div>
              <input readOnly value={roomInvite} aria-label="邀请链接" />
            </div>
            <div className="duel-rule-badges">
              <span className="badge-gold">BO{state.rules.bestOf}</span>
              <span className={state.rules.fair ? 'badge-cyan' : 'badge-red'}>{state.rules.fair ? '蓝紫公平房 ≤84' : '无限制经典战'}</span>
              <span className="badge-blue">全图 2.5D 转播</span>
              <span className="badge-slate">VCT 暂停 2+2+1</span>
              <span className="badge-slate">BP {state.rules.bpSeconds}s</span>
            </div>
          </div>

          <div className="duel-vs-arena">
            <VsCardArray
              side="A"
              ids={state.seats.A?.lineup ?? []}
              title={state.seats.A?.name ?? '等待房主'}
              statusText={state.seats.A?.ready ? '● 已就绪' : state.seats.A ? '● 备战布阵中' : '○ 等待加入'}
              ready={Boolean(state.seats.A?.ready)}
              isSelf={state.side === 'A'}
            />
            <div className="duel-vs-emblem" aria-hidden="true">
              <span>VS</span>
              <small>HONOR DUEL</small>
            </div>
            <VsCardArray
              side="B"
              ids={state.seats.B?.lineup ?? []}
              title={state.seats.B?.name ?? '等待好友加入'}
              statusText={state.seats.B?.ready ? '● 已就绪' : state.seats.B ? '● 备战布阵中' : '○ 等待好友'}
              ready={Boolean(state.seats.B?.ready)}
              isSelf={state.side === 'B'}
            />
          </div>

          <div className="duel-lobby-deck">
            <div className="duel-deck-actions">
              <div className="duel-line">
                <button
                  data-testid="duel-rental-fair"
                  onClick={() => {
                    setLineup([...rentals.fair])
                    send('LINEUP', { rental: 'fair' })
                  }}
                >
                  租借 {average(rentals.fair).toFixed(1)} 分蓝紫队
                </button>
                <button
                  data-testid="duel-rental-peak"
                  disabled={state.rules.fair}
                  onClick={() => {
                    setLineup([...rentals.peak])
                    send('LINEUP', { rental: 'peak' })
                  }}
                >
                  租借 {average(rentals.peak).toFixed(1)} 分明星队
                </button>
              </div>
              <div className="duel-line">
                <button disabled={!!lineupIssue(lineup, state.rules.fair)} onClick={() => send('LINEUP', { ids: lineup })}>
                  确认自选阵容 ({lineup.length}/5 · {average(lineup).toFixed(1)})
                </button>
                <button className="duel-primary" data-testid="duel-ready" disabled={!seat?.lineup.length || seat.ready} onClick={() => send('READY')}>
                  {seat?.ready ? '已锁定就绪 ✓' : '准备就绪 · 开打 BP →'}
                </button>
              </div>
            </div>

            <div className="duel-picker-panel">
              <div className="duel-line">
                <strong>
                  自选基础卡首发：{lineup.length}/5 · 均评 {average(lineup).toFixed(1)}（联机禁用培养加成与巅峰卡）
                </strong>
                <button onClick={() => setLineup([])}>清空重选</button>
              </div>
              <div className="duel-roster">
                {lineup.map(id => (
                  <button key={id} className="duel-picked-chip" onClick={() => setLineup(lineup.filter(x => x !== id))}>
                    {cards[id]?.name} {cards[id]?.ovr} ×
                  </button>
                ))}
              </div>
              <div className="duel-roster">
                {localCards.map(p => (
                  <button key={p.id} disabled={lineup.length >= 5 || lineup.some(id => cards[id]?.name === p.name)} onClick={() => setLineup([...lineup, p.id])}>
                    {p.name} {p.ovr} · {p.grade}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="duel-map-strip compact">
            <small>对局地图池 · 双方就绪后进入实时 BP</small>
            <div className="duel-map-chips">
              {mapPoolList.map(id => (
                <div key={id} className="duel-map-chip">
                  <strong>{MAPS_BY_ID[id].nameZh}</strong>
                  <span>{MAPS_BY_ID[id].sites.join('/')} 点</span>
                </div>
              ))}
            </div>
          </div>
        </section>
      ) : state.stage === 'BP' && state.bp ? (
        <BpDesk state={state} send={send} />
      ) : (
        <p>等待比赛快照…</p>
      )}
      {state?.disconnected && (
        <div className="duel-alert">
          等待好友重连…{' '}
          {state.now >= state.disconnected.deadline && state.disconnected.side !== state.side && state.stage === 'BP' && (
            <>
              <button onClick={() => send('DISCONNECT_DECISION', { action: 'ai' })}>AI 接管对手</button>
              <button onClick={() => send('DISCONNECT_DECISION', { action: 'win' })}>判定我方胜利</button>
            </>
          )}
        </div>
      )}
      <FooterFanDisclaimer />
    </main>
  )
}

function BpDesk({ state, send }: { state: RoomState; send: Send }) {
  const bp = state.bp!
  const step = bp.steps[bp.currentStepIndex]
  const mine = step?.actor === state.side
  const maps = step?.kind.startsWith('DECIDER') ? bp.deciderPool : bp.availableMaps
  return (
    <section className="duel-stage duel-bp-studio" data-testid="duel-bp">
      <div className="duel-line duel-bp-head">
        <div>
          <small>LIVE MAP VETO // BO{state.rules.bestOf}</small>
          <h1>实时 BP · {step?.labelZh}</h1>
        </div>
        <Countdown state={state} />
      </div>
      <p className={mine ? 'duel-turn-mine' : 'duel-turn-foe'}>{mine ? '● 轮到我方决策 · 请在倒计时内选择' : '○ 等待对手操作…'} · 全图 2.5D 转播视角</p>
      {step?.kind === 'SIDE' ? (
        <div className="duel-line">
          {(['ATTACK', 'DEFEND'] as const).map(stance => (
            <button className="duel-primary" data-testid={'duel-side-' + stance} key={stance} disabled={!mine} onClick={() => send('BP_ACTION', { step: bp.currentStepIndex, stance })}>
              {stance === 'ATTACK' ? '先攻 ATTACK' : '先守 DEFEND'}
            </button>
          ))}
        </div>
      ) : (
        <div className="duel-maps">
          {maps.map(id => (
            <button className="duel-map-card" data-testid={'duel-map-' + id} key={id} disabled={!mine} onClick={() => send('BP_ACTION', { step: bp.currentStepIndex, mapId: id })}>
              <strong>{MAPS_BY_ID[id].nameZh}</strong>
              <small>{id.toUpperCase()} · {MAPS_BY_ID[id].sites.join('/')} 点</small>
            </button>
          ))}
        </div>
      )}
      <ol className="duel-veto-log">
        {bp.vetoLog.map((log, i) => (
          <li key={i}>{log.reasonZh}</li>
        ))}
      </ol>
    </section>
  )
}

async function exportReport(state: RoomState, frame: WireFrame | undefined) {
  const r = state.result
  if (!r) return
  const cvs = document.createElement('canvas')
  cvs.width = 960
  cvs.height = 540
  const ctx = cvs.getContext('2d')
  if (!ctx) return
  const gradient = ctx.createLinearGradient(0, 0, 960, 540)
  gradient.addColorStop(0, '#19253a')
  gradient.addColorStop(1, '#3a2028')
  ctx.fillStyle = gradient
  ctx.fillRect(0, 0, 960, 540)
  ctx.strokeStyle = '#e4b964'
  ctx.lineWidth = 3
  ctx.strokeRect(20, 20, 920, 500)
  ctx.font = 'bold 25px sans-serif'
  ctx.fillStyle = '#e4b964'
  ctx.fillText('VCT 传奇典藏 // 荣誉对决', 44, 66)
  ctx.font = 'bold 36px sans-serif'
  ctx.fillStyle = '#ffffff'
  ctx.fillText('A · ' + (state.seats.A?.name || '未知'), 44, 126, 345)
  ctx.textAlign = 'right'
  ctx.fillText('B · ' + (state.seats.B?.name || '未知'), 916, 126, 345)
  ctx.textAlign = 'center'
  ctx.font = 'bold 64px sans-serif'
  ctx.fillText(r.score.join(' : '), 480, 198)
  ctx.font = '22px sans-serif'
  ctx.fillText(r.winner + ' · ' + (state.seats[r.winner]?.name || '未知') + ' 获胜 · ' + r.rounds.length + ' 回合', 480, 240, 830)
  ctx.textAlign = 'left'
  const award = frame && chooseCombatAwards(frame.seriesTotals, r.winner)
  const mvp = frame?.seriesTotals.find(p => p.playerId === award?.mvpPlayerId)
  const card = mvp && cards[state.versions[mvp.playerId] || '']
  if (card && mvp) {
    ctx.save()
    ctx.translate(44, 276)
    ctx.fillStyle = '#152232'
    ctx.fillRect(0, 0, 116, 130)
    ctx.strokeStyle = '#e4b964'
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.moveTo(58, 10)
    ctx.lineTo(104, 42)
    ctx.lineTo(96, 97)
    ctx.lineTo(58, 120)
    ctx.lineTo(20, 97)
    ctx.lineTo(12, 42)
    ctx.closePath()
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(12, 42)
    ctx.lineTo(104, 42)
    ctx.lineTo(58, 120)
    ctx.closePath()
    ctx.fillStyle = '#e4b96444'
    ctx.fill()
    ctx.textAlign = 'center'
    ctx.fillStyle = '#fff'
    ctx.font = 'bold 32px sans-serif'
    ctx.fillText(card.name.slice(0, 2).toUpperCase(), 58, 75)
    ctx.restore()
    ctx.fillStyle = '#e4b964'
    ctx.font = 'bold 30px sans-serif'
    ctx.fillText('MVP · ' + card.name, 180, 320, 690)
    ctx.fillStyle = '#fff'
    ctx.font = '26px sans-serif'
    ctx.fillText(`${mvp.kills}/${mvp.deaths}/${mvp.assists}  ·  ACS ${completeACS(mvp)?.toFixed(1) ?? '—'}`, 180, 366, 690)
  }
  ctx.fillStyle = '#e4b964'
  ctx.font = '18px sans-serif'
  ctx.fillText('A 羁绊：' + (state.bonds.A.join(' / ') || '未激活') + '　 B 羁绊：' + (state.bonds.B.join(' / ') || '未激活'), 44, 450, 860)
  ctx.fillStyle = '#b0b8ca'
  ctx.font = '16px monospace'
  ctx.fillText('HONOR ONLY · ' + r.digest.slice(0, 16), 44, 489)
  cvs.toBlob(blob => {
    if (!blob) return
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'duel-' + state.code + '.png'
    a.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }, 'image/png')
}

function Mvp({ frame, state }: { frame: WireFrame; state: RoomState }) {
  const award = chooseCombatAwards(frame.seriesTotals, state.result!.winner)
  const p = frame.seriesTotals.find(x => x.playerId === award?.mvpPlayerId)
  const card = p && cards[state.versions[p.playerId] ?? '']
  if (!card || !p) return null
  return (
    <div className="duel-mvp">
      <Portrait image={card.image} name={card.name} />
      <strong>MVP · {card.name}</strong>
      <b>
        {p.kills}/{p.deaths}/{p.assists} · ACS {completeACS(p)?.toFixed(1) ?? '—'}
      </b>
    </div>
  )
}

function DuelLive({
  state,
  feed,
  send,
  board,
  footer,
  leave,
}: {
  state: RoomState
  feed: FrameFeed
  send: Send
  board: React.ReactNode
  footer: React.ReactNode
  leave: () => void
}) {
  const [session] = useState<IndependentSession>(() => ({
    config: {
      matchId: state.matchId,
      ...state.teams!,
      bestOf: state.rules.bestOf,
      isCareerMatch: false,
      userSide: state.side,
      upperBracketAdvantageTeamA: false,
      bpCompleted: true,
    },
    firstBan: 'A',
    saveDraft: async () => false,
    checkpoint: () => {},
    finish: () => {},
    audio: new AudioEngine({ initialMuted: true }),
    mute: () => {},
    matchStore: createMatchStore(),
    remote: { subscribe: feed.subscribe, voteSpeed: s => send('SPEED_VOTE', { speed: s }) },
  }))
  useEffect(() => () => session.audio.dispose(), [session])
  return (
    <div className="ut-match duel-live">
      <MatchErrorBoundary mode="好友对决" onExit={leave}>
        <LiveMatchView session={session} broadcastSlot={board} resultFooter={footer} onExitToCareer={leave} />
      </MatchErrorBoundary>
    </div>
  )
}
