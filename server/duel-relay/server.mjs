import { createServer } from 'node:http'
import { randomInt, randomBytes, randomUUID, createHash } from 'node:crypto'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { WebSocketServer, WebSocket } from 'ws'
import { DuelRoom } from '../../src/ultimate/duel/authority.ts'
import { POOL_VERSION } from '../../src/ultimate/version.ts'
import { DUEL_PROTOCOL_VERSION, validateEnvelope, validRules } from '../../src/ultimate/duel/model.ts'
import { AuctionHouse, handleMarketHttp } from './auction.ts'

const port = Number(process.env.DUEL_PORT || 8787)
const localOrigins = new Set([
  'http://127.0.0.1:4202',
  'http://localhost:4202',
  'http://127.0.0.1:4299',
  'http://localhost:4299',
  'http://127.0.0.1:4300',
  'http://localhost:4300',
  'http://127.0.0.1:4302',
  'http://localhost:4302',
  'http://127.0.0.1:4303',
  'http://localhost:4303',
  'http://127.0.0.1:4304',
  'http://localhost:4304',
  'http://127.0.0.1:4305',
  'http://localhost:4305',
  'http://127.0.0.1:4301',
  'http://localhost:4301',
  'http://127.0.0.1:5173',
  'http://localhost:5173',
  ...(process.env.DUEL_ORIGIN || '').split(',').filter(Boolean),
])
const rooms = new Map(), bindings = new Map(), sockets = new Map(), attempts = new Map()
const key = (code, side) => code + ':' + side
const clockRate = Math.max(1, Math.min(100, Number(process.env.DUEL_TEST_CLOCK_RATE) || 1))
if (clockRate !== 1 && process.env.DUEL_LOCAL_TEST !== '1') throw Error('Test clock is restricted to explicit local QA')
const originTime = Date.now(), mono = performance.now(), now = () => originTime + Math.floor((performance.now() - mono) * clockRate)
const defaultMarketFile = resolve(dirname(fileURLToPath(import.meta.url)), '.market-state.json')
const auction = new AuctionHouse({ dataFile: process.env.MARKET_DATA_FILE || defaultMarketFile })
const server = createServer(async (req, res) => {
  if (req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ ok: true, rooms: rooms.size, clockRate, poolVersion: POOL_VERSION, protocolVersion: DUEL_PROTOCOL_VERSION, market: true }))
    return
  }
  if (await handleMarketHttp(req, res, auction, localOrigins)) return
  res.writeHead(404)
  res.end()
})
const wss = new WebSocketServer({ noServer: true, maxPayload: 8192, perMessageDeflate: false })
server.on('upgrade', (req, socket, head) => {
  if (req.url !== '/ws/duel' || !localOrigins.has(req.headers.origin)) {
    socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n')
    socket.destroy()
    return
  }
  if (wss.clients.size >= 80) {
    socket.destroy()
    return
  }
  wss.handleUpgrade(req, socket, head, ws => wss.emit('connection', ws, req))
})
const send = (ws, m) => {
  if (ws?.readyState !== WebSocket.OPEN) return
  if (ws.bufferedAmount > 2 * 1024 * 1024) {
    ws.close(1013, 'slow connection')
    return
  }
  ws.send(JSON.stringify(m))
}
const sha = s => createHash('sha256').update(s).digest('hex')
const random = () => randomInt(0, 0x1000000) / 0x1000000
function bind(ws, room, side) {
  const k = key(room.code, side)
  const prev = sockets.get(k)
  if (prev && prev !== ws) {
    bindings.delete(prev)
    prev.close(1000, 'replaced')
  }
  bindings.set(ws, { room, side })
  sockets.set(k, ws)
}
wss.on('connection', (ws, req) => {
  const ip = req.socket.remoteAddress ?? 'unknown'
  let windowStart = Date.now(), count = 0, lastEmote = 0, lastSeen = Date.now()
  ws.on('pong', () => { lastSeen = Date.now() })
  ws.on('message', (buffer, isBinary) => {
    try {
      if (isBinary) throw Error('仅支持文本消息')
      if (Date.now() - windowStart > 10000) { windowStart = Date.now(); count = 0 }
      if (++count > 100) { ws.close(1008, 'rate limit'); return }
      const m = validateEnvelope(JSON.parse(buffer.toString()))
      lastSeen = Date.now()
      if (m.type === 'PING') { send(ws, { type: 'PONG' }); return }
      const b = bindings.get(ws), t = now()
      if (b) {
        if (m.room !== b.room.code || m.match !== b.room.matchId) throw Error('过期房间指令')
        if (m.type === 'EMOTE') {
          if (t - lastEmote < 1000) throw Error('请稍后发送')
          lastEmote = t
        }
        b.room.command(b.side, m, t)
        return
      }
      const throttled = attempts.get(ip) || { start: Date.now(), n: 0 }
      if (Date.now() - throttled.start > 60000) { throttled.start = Date.now(); throttled.n = 0 }
      if (++throttled.n > 60) { ws.close(1008, 'join rate limit'); return }
      attempts.set(ip, throttled)
      if (m.type === 'CREATE') {
        if (!validRules(m.rules) || rooms.size >= 30) throw Error('房规无效或服务器繁忙')
        let code
        do { code = String(randomInt(100000, 1000000)) } while (rooms.has(code))
        const room = new DuelRoom(code, m.rules, (s, msg) => send(sockets.get(key(code, s)), msg), randomUUID, sha, random, t)
        rooms.set(code, room)
        bind(ws, room, 'A')
        room.join('A', typeof m.name === 'string' ? m.name : '', randomBytes(24).toString('hex'), t)
      } else if (m.type === 'JOIN') {
        const room = rooms.get(m.code)
        if (!room || room.stage !== 'LOBBY' || room.seats.B) throw Error('房间不存在、已满或已开赛')
        bind(ws, room, 'B')
        room.join('B', typeof m.name === 'string' ? m.name : '', randomBytes(24).toString('hex'), t)
      } else if (m.type === 'RESUME') {
        const room = rooms.get(m.code)
        const side = room && ['A', 'B'].find(s => typeof m.token === 'string' && room.tokens[s] === m.token)
        if (!room || !side || room.seats[side]?.ai || (!room.seats[side]?.connected && t - (room.disconnected[side] ?? 0) > 60000)) {
          throw Error('重连令牌无效或超时')
        }
        if (room.seats[side].connected) room.leave(side, t)
        bind(ws, room, side)
        room.resume(side, t)
      } else {
        throw Error('请先创建或加入房间')
      }
    } catch (e) {
      send(ws, { type: 'ERROR', message: String(e.message || e).slice(0, 160) })
    }
  })
  ws.on('close', () => {
    const b = bindings.get(ws)
    if (b) {
      bindings.delete(ws)
      if (sockets.get(key(b.room.code, b.side)) === ws) {
        sockets.delete(key(b.room.code, b.side))
        b.room.leave(b.side, now())
      }
    }
  })
  ws.on('error', () => ws.terminate())
  const heartbeat = setInterval(() => {
    if (Date.now() - lastSeen > 75000) { ws.terminate(); return }
    if (ws.readyState === WebSocket.OPEN) ws.ping()
  }, 27000)
  ws.once('close', () => clearInterval(heartbeat))
})
let last = performance.now(), carry = 0
const tick = setInterval(() => {
  const next = performance.now(), delta = Math.min(250, next - last)
  last = next
  carry += delta * clockRate
  const steps = Math.min(240, Math.floor(carry / (1000 / 60)))
  carry -= steps * 1000 / 60
  const t = now()
  for (const [code, room] of rooms) {
    try {
      if (((room.stage === 'LOBBY' || room.stage === 'FINISHED') && t - room.lastTouched > 30 * 60000) || (!room.seats.A?.connected && !room.seats.B?.connected && t - room.lastTouched > 2 * 60000)) {
        rooms.delete(code)
        for (const s of ['A', 'B']) {
          const ws = sockets.get(key(code, s))
          if (ws) { bindings.delete(ws); sockets.delete(key(code, s)); ws.close(1000, 'room expired') }
        }
        continue
      }
      if (steps > 0) room.tick(t, steps)
    } catch (e) {
      console.error('room simulation stopped', code, String(e.message).slice(0, 200))
      for (const s of ['A', 'B']) send(sockets.get(key(code, s)), { type: 'ERROR', message: '比赛服务异常，房间已关闭' })
      rooms.delete(code)
      for (const s of ['A', 'B']) {
        const ws = sockets.get(key(code, s))
        if (ws) { bindings.delete(ws); sockets.delete(key(code, s)); ws.close(1011, 'room error') }
      }
    }
  }
}, 1000 / 60)
server.listen(port, '127.0.0.1', () => console.log('duel relay listening', port, { clockRate, protocolVersion: DUEL_PROTOCOL_VERSION }))
function stop() {
  clearInterval(tick)
  for (const ws of wss.clients) ws.terminate()
  server.close(() => process.exit(0))
}
process.on('SIGINT', stop)
process.on('SIGTERM', stop)
