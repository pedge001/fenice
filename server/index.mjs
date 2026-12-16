import { createBoard } from './circuit.mjs'
import http from 'node:http'
import { createReadStream, existsSync, statSync } from 'node:fs'
import { extname, join, normalize, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { attachWebSocket } from './ws.mjs'
import { RoomHub } from '../src/net/rooms.ts'
import { TICK_DT } from '../src/net/types.ts'

const root = join(fileURLToPath(new URL('.', import.meta.url)), '..', 'dist')
const port = Number(process.env.PORT) || 3000

const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.glb': 'model/gltf-binary',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
}

function send(res, filePath, cache) {
  const ext = extname(filePath)
  res.writeHead(200, {
    'content-type': types[ext] ?? 'application/octet-stream',
    'cache-control': cache,
  })
  createReadStream(filePath).pipe(res)
}

/**
 * One process: static client, GET /health, and the room WebSocket on /ws.
 * Join codes and flyer poses live in memory on this process.
 */
export function createFeniceServer() {
  const hub = new RoomHub()
  const trials = createBoard()
  /** @type {Map<object, string>} */
  const sockets = new Map()

  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost')
    if (url.pathname.startsWith('/api/trials/')) return trials(req, res, url.pathname.slice(12))
    if (url.pathname === '/health') {
      res.writeHead(200, {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'no-store',
      })
      res.end(JSON.stringify({ ok: true, service: 'fenice' }))
      return
    }

    let pathname
    try {
      pathname = decodeURIComponent(url.pathname)
    } catch {
      res.writeHead(400).end('Invalid path')
      return
    }
    if (pathname.endsWith('/')) pathname += 'index.html'
    const file = normalize(join(root, pathname))
    if (!file.startsWith(root + sep) && file !== root) {
      res.writeHead(403).end('Forbidden')
      return
    }

    if (existsSync(file) && statSync(file).isFile()) {
      const hashed = /-[A-Za-z0-9_-]{8}\.(?:js|css|woff2?)$/.test(file)
      const cache = extname(file) === '.html' || !hashed ? 'no-cache' : 'public, max-age=31536000, immutable'
      send(res, file, cache)
      return
    }

    if (pathname.startsWith('/assets/')) {
      res.writeHead(404).end('Missing asset')
      return
    }
    const index = join(root, 'index.html')
    if (existsSync(index)) {
      send(res, index, 'no-cache')
      return
    }
    res.writeHead(404).end('Not found')
  })

  server.on('clientError', (_err, socket) => {
    socket.destroy()
  })

  function sendRoom(code) {
    const seats = hub.seats(code)
    const level = hub.aiLevel(code)
    if (!seats || !level) return
    const payload = JSON.stringify({ t: 'room', code, seats, level })
    for (const [conn, id] of sockets) {
      if (hub.codeOf(id) === code) conn.send(payload)
    }
  }

  attachWebSocket(server, '/ws', (conn) => {
    let playerId = ''

    conn.onMessage = (raw) => {
      let msg
      try {
        msg = JSON.parse(raw)
      } catch {
        return
      }
      if (!msg || typeof msg !== 'object') return

      if (msg.t === 'create') {
        const result = hub.create(playerId || undefined)
        if (!result.ok) {
          conn.send(JSON.stringify({ t: 'error', reason: result.reason }))
          return
        }
        playerId = result.room.playerId
        sockets.set(conn, playerId)
        conn.send(JSON.stringify({ t: 'welcome', ...result.room }))
        return
      }

      if (msg.t === 'join') {
        const result = hub.join(String(msg.code ?? ''), playerId || undefined)
        if (!result.ok) {
          conn.send(JSON.stringify({ t: 'error', reason: result.reason }))
          return
        }
        playerId = result.room.playerId
        sockets.set(conn, playerId)
        conn.send(JSON.stringify({ t: 'welcome', ...result.room }))
        sendRoom(result.room.code)
        return
      }

      if (!playerId) return

      if (msg.t === 'pick') {
        const result = hub.pick(playerId, msg.team, msg.role)
        if (!result.ok) {
          conn.send(JSON.stringify({ t: 'error', reason: result.reason }))
          return
        }
        const mine = result.seats.find((seat) => seat.id === playerId)
        if (mine) conn.send(JSON.stringify({ t: 'seat', seat: mine.seat, team: mine.team, role: mine.role }))
        sendRoom(result.code)
        return
      }

      if (msg.t === 'level') {
        const result = hub.setLevel(playerId, msg.level)
        if (!result.ok) {
          conn.send(JSON.stringify({ t: 'error', reason: result.reason }))
          return
        }
        sendRoom(result.code)
        return
      }

      if (msg.t === 'start' || msg.t === 'rematch') {
        const result = msg.t === 'start' ? hub.start(playerId) : hub.rematch(playerId)
        if (!result.ok) {
          conn.send(JSON.stringify({ t: 'error', reason: result.reason }))
          return
        }
        sendRoom(result.code)
        return
      }

      if (msg.t === 'input') {
        hub.pushInput(playerId, msg)
        return
      }

      if (msg.t === 'leave') {
        const left = hub.leave(playerId)
        sockets.delete(conn)
        playerId = ''
        conn.send(JSON.stringify({ t: 'left' }))
        if (left && left.seats.length > 0) sendRoom(left.code)
      }
    }

    conn.onClose = () => {
      if (!playerId) return
      const left = hub.leave(playerId)
      sockets.delete(conn)
      playerId = ''
      if (left && left.seats.length > 0) sendRoom(left.code)
    }
  })

  const timer = setInterval(() => {
    for (const state of hub.tick()) {
      const payload = JSON.stringify({
        t: 'state',
        tick: state.tick,
        riders: state.riders,
        match: state.match,
      })
      for (const [conn, id] of sockets) {
        if (hub.codeOf(id) === state.code) conn.send(payload)
      }
    }
  }, TICK_DT * 1000)
  timer.unref?.()

  server.on('close', () => clearInterval(timer))
  return server
}

function runningAsMain() {
  if (!process.argv[1]) return false
  return import.meta.url === pathToFileURL(process.argv[1]).href
}

if (runningAsMain()) {
  const server = createFeniceServer()
  server.listen(port, () => {
    console.log(`Fenice listening on ${port}`)
  })
}
