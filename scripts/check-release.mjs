// Run against the production build, with real HTTP requests and four WebSocket clients.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createFeniceServer } from '../server/index.mjs'

const server = createFeniceServer()
const clients = []
const timeout = AbortSignal.timeout(10000)

async function receive(socket, accepts) {
  while (true) {
    const [event] = await once(socket, 'message', { signal: timeout })
    const message = JSON.parse(event.data)
    assert.notEqual(message.t, 'error', JSON.stringify(message))
    if (accepts(message)) return message
  }
}

try {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const host = '127.0.0.1:' + server.address().port
  async function get(path, mime) {
    const response = await fetch('http://' + host + path, { signal: timeout })
    assert.equal(response.status, 200, path)
    assert.ok(response.headers.get('content-type')?.includes(mime), path)
    return Buffer.from(await response.arrayBuffer())
  }
  assert.match((await get('/?room=ABCD', 'text/html')).toString(), /solo-play/)
  const worker = (await get('/sw.js', 'javascript')).toString()
  for (const path of ['/assets/hoop.glb', '/assets/quaffle.glb']) {
    assert.ok(worker.includes(path.slice(1)), path + ' missing from offline cache')
    const data = await get(path, 'model/gltf-binary')
    assert.equal(data.toString('ascii', 0, 4), 'glTF')
    assert.equal(data.readUInt32LE(8), data.length)
  }
  console.log('ok  invite page, offline manifest and both production models')

  let code
  for (let seat = 0; seat < 4; seat++) {
    const client = new WebSocket('ws://' + host + '/ws')
    clients.push(client)
    await once(client, 'open', { signal: timeout })
    const welcome = receive(client, msg => msg.t === 'welcome')
    client.send(JSON.stringify(seat ? { t: 'join', code } : { t: 'create' }))
    const joined = await welcome
    assert.equal(joined.seat, seat)
    code = joined.code
  }
  const kickoff = Promise.all(clients.map(client => receive(client, msg => msg.t === 'state' && msg.match)))
  clients[0].send(JSON.stringify({ t: 'start' }))
  const frames = await kickoff
  for (const frame of frames) {
    assert.equal(frame.riders.length, 10)
    assert.deepEqual(frame.riders.map(r => r.id), frames[0].riders.map(r => r.id))
    assert.deepEqual(frame.match.bots, Array.from({length: 10}, (_, i) => i >= 4))
  }
  console.log('ok  all four clients see the same ten riders and six bots')
  const guest = clients.pop()
  const substitution = Promise.all(clients.map(client => receive(client, msg => msg.t === 'state' && msg.match?.bots[3])))
  guest.close()
  for (const frame of await substitution) {
    assert.equal(frame.riders.length, 10)
    assert.equal(frame.match.bots.filter(Boolean).length, 7)
  }
  console.log('ok  all remaining clients see AI take over the disconnected seat')
} finally {
  for (const client of clients) client.close()
  server.close()
  server.closeAllConnections()
}
