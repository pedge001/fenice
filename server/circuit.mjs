import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { courses, replay } from '../src/game/circuit.ts'

export function createBoard(file = process.env.FENICE_BOARD_FILE || 'trials.local') {
  let board = {}
  try {
    board = JSON.parse(readFileSync(file, 'utf8'))
  } catch (err) {
    if (err.code !== 'ENOENT') throw err
  }
  return async function trials(req, res, id) {
    const send = (status, data) => {
      res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' })
      res.end(JSON.stringify(data))
    }
    const course = courses.find((c) => c.id === id)
    if (!course) return send(404, {})
    const summary = () => {
      const list = board[id] ?? []
      return { leaders: list.map(({ name, time }) => ({ name, time })), tape: list[0]?.tape }
    }
    if (req.method === 'GET') return send(200, summary())
    if (req.method !== 'POST') return send(405, {})
    if (req.headers['content-type']?.split(';')[0] !== 'application/json') return send(415, {})
    let payload
    try {
      const chunks = []
      let bytes = 0
      for await (const chunk of req) {
        bytes += chunk.length
        if (bytes > 150000) return send(413, {})
        chunks.push(chunk)
      }
      payload = JSON.parse(Buffer.concat(chunks).toString())
    } catch {
      return send(400, {})
    }
    const { name, tape } = payload ?? {}
    if (typeof name !== 'string' || !/^[a-zA-Z0-9_-]{2,14}$/.test(name)) return send(400, {})
    const verified = replay(course, tape)
    if (!verified) return send(422, {})
    const list = board[id] ?? []
    if (list.some((row) => row.time === verified.time && row.name === name)) return send(200, summary())
    if (list.length === 10 && verified.time >= list[9].time) return send(200, summary())
    // Only the course record is replayable. Avoid rewriting nine unused input tapes.
    const next = {
      ...board,
      [id]: [...list, { name, time: verified.time, tape }]
        .sort((a, b) => a.time - b.time)
        .slice(0, 10)
        .map((row, i) => i ? { name: row.name, time: row.time } : row),
    }
    try {
      writeFileSync(file + '.tmp', JSON.stringify(next))
      renameSync(file + '.tmp', file)
      board = next
    } catch {
      return send(503, {})
    }
    send(200, summary())
  }
}
